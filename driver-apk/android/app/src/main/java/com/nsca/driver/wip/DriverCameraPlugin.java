package com.nsca.driver.wip;

import android.Manifest;
import android.app.ActivityManager;
import android.os.Build;
import org.json.JSONObject;
import org.json.JSONArray;
import android.app.Activity;
import android.content.Intent;
import android.graphics.*;
import android.media.ExifInterface;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.io.*;
import java.text.SimpleDateFormat;
import java.util.*;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "DriverCamera", permissions = {
    @Permission(alias = "camera", strings = { Manifest.permission.CAMERA })
})
public class DriverCameraPlugin extends Plugin {
    private final AtomicBoolean captureInFlight = new AtomicBoolean(false);
    @PluginMethod public void capture(PluginCall call) {
        if (!captureInFlight.compareAndSet(false, true)) {
            call.reject("The camera is already opening or taking a photo.");
            return;
        }
        try {
            if (getPermissionState("camera") != PermissionState.GRANTED) {
                requestPermissionForAlias("camera", call, "cameraPermission");
            } else launch(call);
        } catch (Exception e) {
            captureInFlight.set(false);
            call.reject("Unable to open the phone camera.", e);
        }
    }
    @PermissionCallback private void cameraPermission(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) launch(call);
        else {
            captureInFlight.set(false);
            call.reject("Allow camera access in Android settings to take a photo.");
        }
    }
    private void launch(PluginCall call) {
        try {
            JSONObject context=new JSONObject(call.getData().toString());
            String taskKey=context.getString("taskKey");
            int index=context.getInt("photoIndex");
            if(index<1 || index>5 || context.optString("driverId").isEmpty()) throw new IOException("Missing capture task reference");
            try(NativeDriverStore store=new NativeDriverStore(getContext())) {
                JSONObject old=store.get("photos",taskKey+"_"+index);
                context.put("previousSha256",old==null ? "" : old.optString("sha256"));
            }
            JSONObject pending=new PendingCameraCapture(getContext()).create(context);
            File file = new File(pending.getString("path"));
            call.getData().put("captureId",pending.getString("captureId"));
            call.getData().put("path", file.getAbsolutePath());
            Intent intent = new Intent(getContext(), DriverCameraActivity.class);
            intent.putExtra("captureId", pending.getString("captureId"));
            startActivityForResult(call, intent, "captured");
        } catch (Exception e) {
            captureInFlight.set(false);
            call.reject("Unable to open the phone camera.", e);
        }
    }
    @ActivityCallback private void captured(PluginCall call, ActivityResult result) {
        try {
            String id=call==null ? null : call.getString("captureId");
            android.content.Context context=null;
            try { context=getContext(); } catch(Exception ignored) {}
            if(context!=null) {
                PendingCameraCapture journal=new PendingCameraCapture(context);
                if(id==null) journal.record("camera_result_without_task_context","");
                if(id!=null && result.getResultCode()==Activity.RESULT_OK) journal.result(id,true);
                else if(id!=null && result.getResultCode()==Activity.RESULT_CANCELED) {
                    try { journal.result(id,false); } catch(FileNotFoundException alreadyCancelled) { /* Activity already discarded it. */ }
                }
            }
            if(call==null) return;
            if(result.getResultCode()!=Activity.RESULT_OK && result.getResultCode()!=Activity.RESULT_CANCELED) {
                call.reject("Camera could not finish. Your photo recovery data has been kept."); return;
            }
            if(result.getResultCode()!=Activity.RESULT_OK) call.resolve(new JSObject().put("cancelled",true));
            else call.resolve(new JSObject().put("path",call.getString("path")).put("captureId",id));
        } catch(Exception error) { if(call!=null) call.reject("Camera result was kept for recovery. Reopen the app to retry.",error); }
        finally { captureInFlight.set(false); }
    }
    private File cameraFile(String path) throws IOException {
        if (path == null) throw new IOException("Missing camera file");
        File file = new File(path).getCanonicalFile();
        boolean approved=file.getParentFile().equals(getContext().getCacheDir().getCanonicalFile()) ||
            file.getParentFile().equals(new File(getContext().getFilesDir(),"pending-camera").getCanonicalFile());
        if (!approved ||
            !file.getName().startsWith("driver-camera-")) throw new IOException("Invalid camera file");
        return file;
    }
    @PluginMethod public void process(PluginCall call) {
        getBridge().execute(() -> {
            File output = null;
            try {
                new PendingCameraCapture(getContext()).record("native_photo_processing_started",call.getString("captureId",""));
                File input = cameraFile(call.getString("path"));
                double lat = call.getDouble("latitude", Double.NaN), lng = call.getDouble("longitude", Double.NaN);
                if (!Double.isFinite(lat) || !Double.isFinite(lng)) throw new IOException("GPS is not ready. Please retry.");
                output = File.createTempFile("driver-camera-", ".jpg", getContext().getCacheDir());
                processImage(input, output, lat, lng, call.getString("takenAt"));
                new PendingCameraCapture(getContext()).record("native_photo_processed",call.getString("captureId",""));
                call.resolve(new JSObject().put("path", output.getAbsolutePath()));
            } catch (Exception | OutOfMemoryError e) {
                if (output != null) output.delete();
                new PendingCameraCapture(getContext()).record("native_photo_processing_failed",call.getString("captureId",""));
                call.reject("Unable to process photo. Please retry: " + e.getMessage());
            }
        });
    }
    @PluginMethod public void release(PluginCall call) {
        try {
            File file=cameraFile(call.getString("path"));
            if(!file.getParentFile().equals(getContext().getCacheDir().getCanonicalFile())) throw new IOException("Original photo is kept until its save is confirmed");
            file.delete(); call.resolve();
        }
        catch (Exception e) { call.reject("Unable to release temporary photo", e); }
    }
    @PluginMethod public void pendingCaptures(PluginCall call) {
        call.resolve(new JSObject().put("captures",new PendingCameraCapture(getContext()).list()));
    }
    @PluginMethod public void acknowledgeCapture(PluginCall call) {
        getBridge().execute(() -> {
            try(NativeDriverStore store=new NativeDriverStore(getContext())) {
                String id=call.getString("captureId");
                PendingCameraCapture journal=new PendingCameraCapture(getContext());
                JSONObject pending=journal.get(id);
                JSONObject photo=store.get("photos",pending.getString("taskKey")+"_"+pending.getInt("photoIndex"));
                if(photo==null || !id.equals(photo.optString("captureRecoveryId"))) throw new IOException("Photo save is not yet confirmed");
                store.photoBytes(photo);
                journal.record("photo_save_confirmed",id);
                journal.remove(id);
                call.resolve();
            } catch(Exception error) { call.reject("Photo recovery acknowledgement pending",error); }
        });
    }
    @PluginMethod public void cleanupSyncedCapture(PluginCall call) {
        getBridge().execute(() -> {
            try(NativeDriverStore store=new NativeDriverStore(getContext())) {
                boolean removed=new PendingCameraCapture(getContext()).cleanupSyncedCapture(store,call.getString("captureId"),call.getString("driverId",""));
                call.resolve(new JSObject().put("status",removed?"removed":"alreadyRemoved"));
            } catch(Exception error) { call.reject("Recovery photo kept: "+error.getMessage(),error); }
        });
    }
    @PluginMethod public void previewCapture(PluginCall call) {
        getBridge().execute(() -> {
            File output=null;
            try {
                JSONObject pending=new PendingCameraCapture(getContext()).get(call.getString("captureId"));
                if(!pending.optString("driverId").trim().equalsIgnoreCase(call.getString("driverId","").trim())) throw new IOException("Photo belongs to another driver");
                output=File.createTempFile("driver-camera-", ".jpg",getContext().getCacheDir());
                processImage(cameraFile(pending.getString("path")),output,0,0,null,false);
                call.resolve(new JSObject().put("path",output.getAbsolutePath()));
            } catch(Exception | OutOfMemoryError error) {
                if(output!=null) output.delete();
                call.reject("Unable to preview photo. The original has been kept.");
            }
        });
    }
    @PluginMethod public void confirmRecovery(PluginCall call) {
        try {
            PendingCameraCapture journal=new PendingCameraCapture(getContext());
            JSONObject pending=journal.get(call.getString("captureId"));
            if(!pending.optString("driverId").trim().equalsIgnoreCase(call.getString("driverId","").trim())) throw new IOException("Photo belongs to a different driver");
            if(cameraFile(pending.getString("path")).length()==0) throw new IOException("The camera did not return a photo file");
            journal.result(pending.getString("captureId"),true);
            journal.record("photo_recovery_confirmed_by_driver",pending.getString("captureId"));
            call.resolve();
        } catch(Exception error) { call.reject("Unable to confirm recovered photo",error); }
    }
    @PluginMethod public void recoverCapture(PluginCall call) {
        getBridge().execute(() -> {
            File output=null;
            PendingCameraCapture journal=new PendingCameraCapture(getContext());
            String id=call.getString("captureId");
            try(NativeDriverStore store=new NativeDriverStore(getContext())) {
                JSONObject pending=journal.get(id);
                if(!pending.optString("driverId").trim().equalsIgnoreCase(call.getString("driverId","").trim()))
                    throw new IOException("Photo belongs to a different driver");
                if(!"confirmed".equals(pending.optString("phase"))) {
                    call.resolve(new JSObject().put("status","unconfirmed")); return;
                }
                String key=pending.getString("taskKey");
                int index=pending.getInt("photoIndex");
                JSONObject old=store.get("photos",key+"_"+index);
                if(old!=null && id.equals(old.optString("captureRecoveryId"))) {
                    store.photoBytes(old); journal.remove(id);
                    call.resolve(new JSObject().put("status","alreadySaved")); return;
                }
                store.checkCaptureRecovery(pending);
                journal.record("recovery_processing_started",id);
                JSONObject gps=pending.getJSONObject("gps");
                output=File.createTempFile("driver-camera-", ".jpg",getContext().getCacheDir());
                processImage(cameraFile(pending.getString("path")),output,gps.getDouble("latitude"),gps.getDouble("longitude"),pending.getString("takenAt"));
                byte[] bytes; try(InputStream input=new FileInputStream(output)) { bytes=PendingCameraCapture.readAll(input); }
                JSONObject photo=new JSONObject().put("id",key+"_"+index).put("taskKey",key).put("photoIndex",index)
                    .put("takenAt",pending.getString("takenAt")).put("gps",gps).put("mime","image/jpeg").put("submitIntent",false);
                store.writePhotoGuarded(photo,bytes,false,pending);
                journal.record("photo_recovered",id);
                journal.remove(id);
                call.resolve(new JSObject().put("status","recovered").put("taskKey",key).put("photoIndex",index));
            } catch(Exception | OutOfMemoryError error) {
                journal.record("recovery_kept_for_retry",id);
                call.resolve(new JSObject().put("status","kept").put("reason",String.valueOf(error.getMessage())));
            } finally { if(output!=null) output.delete(); }
        });
    }
    /** Small local snapshot for the health indicator; never opens the camera or reads photos. */
    @PluginMethod public void health(PluginCall call) {
        getBridge().execute(()-> {
            try {
                ActivityManager manager=(ActivityManager)getContext().getSystemService(android.content.Context.ACTIVITY_SERVICE);
                ActivityManager.MemoryInfo memory=new ActivityManager.MemoryInfo(); manager.getMemoryInfo(memory);
                call.resolve(new JSObject().put("lowMemory",memory.lowMemory).put("availableMemory",memory.availMem)
                    .put("cameraPermission",getPermissionState("camera").toString())
                    .put("cameraEvents",new PendingCameraCapture(getContext()).events())
                    .put("location",DeviceAccessHealth.location(getContext())).put("access",DeviceAccessHealth.folders(getContext())));
            } catch(Exception error) { call.reject("Unable to check camera and memory health",error); }
        });
    }
    @PluginMethod public void diagnostics(PluginCall call) {
        try {
            PendingCameraCapture journal=new PendingCameraCapture(getContext());
            ActivityManager manager=(ActivityManager)getContext().getSystemService(android.content.Context.ACTIVITY_SERVICE);
            ActivityManager.MemoryInfo memory=new ActivityManager.MemoryInfo(); manager.getMemoryInfo(memory);
            JSONArray exits=new JSONArray();
            boolean exitHistoryAvailable=Build.VERSION.SDK_INT>=30;
            try {
            if(Build.VERSION.SDK_INT>=30) {
                for(var exit:manager.getHistoricalProcessExitReasons(getContext().getPackageName(),0,8))
                    exits.put(new JSONObject().put("at",exit.getTimestamp()).put("reason",exit.getReason()).put("importance",exit.getImportance()).put("pssKb",exit.getPss()).put("rssKb",exit.getRss()));
            }
            } catch(Exception | LinkageError unavailable) { exitHistoryAvailable=false; }
            call.resolve(new JSObject().put("model",Build.MODEL).put("sdk",Build.VERSION.SDK_INT)
                .put("lowMemory",memory.lowMemory).put("availableMemory",memory.availMem).put("totalMemory",memory.totalMem)
                .put("exitHistoryAvailable",exitHistoryAvailable).put("maxHeap",Runtime.getRuntime().maxMemory()).put("freeHeap",Runtime.getRuntime().freeMemory())
                .put("cameraEvents",journal.events()).put("pendingCaptures",journal.list()).put("recentProcessExits",exits));
        } catch(Exception error) { call.reject("Unable to export camera diagnostics",error); }
    }
    static void processImage(File input, File output, double lat, double lng, String takenAt) throws Exception {
        processImage(input,output,lat,lng,takenAt,true);
    }
    static void processImage(File input, File output, double lat, double lng, String takenAt, boolean stamped) throws Exception {
        int maxDimension=stamped ? 1920 : 960;
        Bitmap source = null, rotated = null, target = null;
        try {
            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inJustDecodeBounds = true;
            BitmapFactory.decodeFile(input.getPath(), opts);
            if (opts.outWidth <= 0 || opts.outHeight <= 0) throw new IOException("Unreadable photo");
            opts.inSampleSize = 1;
            while (Math.max(opts.outWidth, opts.outHeight) / (opts.inSampleSize * 2) >= maxDimension) opts.inSampleSize *= 2;
            opts.inJustDecodeBounds = false;
            source = BitmapFactory.decodeFile(input.getPath(), opts);
            if (source == null) throw new IOException("Unable to decode photo");
            int orientation = new ExifInterface(input.getPath()).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1);
            Matrix matrix = new Matrix();
            switch (orientation) {
                case 2: matrix.setScale(-1, 1); break;
                case 3: matrix.setRotate(180); break;
                case 4: matrix.setScale(1, -1); break;
                case 5: matrix.setRotate(90); matrix.postScale(-1, 1); break;
                case 6: matrix.setRotate(90); break;
                case 7: matrix.setRotate(270); matrix.postScale(-1, 1); break;
                case 8: matrix.setRotate(270); break;
            }
            rotated = Bitmap.createBitmap(source, 0, 0, source.getWidth(), source.getHeight(), matrix, true);
            if(rotated != source) { source.recycle(); source=null; }
            float scale = Math.min(1f, (float)maxDimension / Math.max(rotated.getWidth(), rotated.getHeight()));
            target = Bitmap.createBitmap(Math.max(1, Math.round(rotated.getWidth()*scale)),
                Math.max(1, Math.round(rotated.getHeight()*scale)), Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(target);
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            canvas.drawBitmap(rotated, null, new Rect(0, 0, target.getWidth(), target.getHeight()), paint);
            if(stamped) {
            String coords = String.format(Locale.US, "%.6f, %.6f", lat, lng);
            SimpleDateFormat parser = new SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US);
            parser.setTimeZone(TimeZone.getTimeZone("UTC"));
            Date date = parser.parse(takenAt);
            SimpleDateFormat format = new SimpleDateFormat("dd/MM/yyyy HH:mm:ss 'PH'", Locale.US);
            format.setTimeZone(TimeZone.getTimeZone("Asia/Manila"));
            String stamp = format.format(date);
            float size = Math.max(12, target.getWidth()/45f), padding = 12;
            paint.setTypeface(Typeface.create(Typeface.DEFAULT, Typeface.BOLD));
            paint.setTextSize(size);
            float boxWidth = Math.max(paint.measureText(coords), paint.measureText(stamp)) + padding*2;
            float y = target.getHeight()-padding;
            paint.setColor(Color.argb(140, 0, 0, 0));
            canvas.drawRect(padding/2, y-size*2-padding*1.5f, padding/2+boxWidth, y, paint);
            paint.setColor(Color.WHITE);
            canvas.drawText(coords, padding, y-size-4, paint);
            canvas.drawText(stamp, padding, y, paint);
            }
            try (FileOutputStream stream = new FileOutputStream(output)) {
                if (!target.compress(Bitmap.CompressFormat.JPEG, 85, stream)) throw new IOException("JPEG encoding failed");
            }
        } finally {
            if (target != null) target.recycle();
            if (rotated != null && rotated != source) rotated.recycle();
            if (source != null) source.recycle();
        }
    }
}
