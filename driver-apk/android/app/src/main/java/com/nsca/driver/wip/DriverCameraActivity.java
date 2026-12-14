package com.nsca.driver.wip;

import android.app.Activity;
import android.os.Bundle;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.view.View;
import android.view.Gravity;
import android.widget.*;
import androidx.appcompat.app.AppCompatActivity;
import androidx.activity.OnBackPressedCallback;
import androidx.camera.core.*;
import androidx.camera.core.resolutionselector.*;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;
import com.google.common.util.concurrent.ListenableFuture;
import org.json.JSONObject;
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Camera and confirmation stay in our process; original input survives process death. */
public final class DriverCameraActivity extends AppCompatActivity {
    private PendingCameraCapture journal;
    private JSONObject pending;
    private String captureId;
    private File input;
    private ProcessCameraProvider provider;
    private ImageCapture capture;
    private PreviewView preview;
    private ImageView review;
    private TextView status;
    private Button shutter, use, retake, cancel, light;
    private CameraLightController cameraLight;
    private Bitmap reviewBitmap;
    private final ExecutorService worker=Executors.newSingleThreadExecutor();
    private boolean busy, destroyed, cancelRequested;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        setResult(Activity.RESULT_CANCELED);
        getOnBackPressedDispatcher().addCallback(this,new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { cancelCapture(); }
        });
        try {
            journal=new PendingCameraCapture(this);
            captureId=getIntent().getStringExtra("captureId");
            pending=journal.get(captureId);
            input=new File(pending.getString("path")).getCanonicalFile();
            if(!input.getParentFile().equals(new File(getFilesDir(),"pending-camera").getCanonicalFile()) ||
               !input.getName().equals("driver-camera-"+captureId+".jpg")) throw new Exception("Invalid camera input");
            if("confirmed".equals(pending.optString("phase"))) {
                setResult(Activity.RESULT_OK); finish(); return;
            }
            buildUi();
            journal.record("in_app_camera_opened",captureId);
            if(input.length()>0) showReview(); else startCamera();
        } catch(Exception error) {
            // Do not report cancellation for a failure: the journal must remain recoverable.
            new android.app.AlertDialog.Builder(this).setMessage("Unable to open the camera. Your saved photos are unchanged.")
                .setPositiveButton("Back",(dialog,which)->failAndKeep()).setCancelable(false).show();
        }
    }
    private void buildUi() {
        LinearLayout root=new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL);
        root.setBackgroundColor(Color.BLACK); root.setPadding(12,12,12,12);
        ViewCompat.setOnApplyWindowInsetsListener(root,(view,insets)-> {
            androidx.core.graphics.Insets bars=insets.getInsets(WindowInsetsCompat.Type.systemBars());
            view.setPadding(12+bars.left,12+bars.top,12+bars.right,12+bars.bottom); return insets;
        });
        status=new TextView(this); status.setTextColor(Color.WHITE); status.setTextSize(18);
        root.addView(status);
        light=new Button(this);light.setText("Light off");light.setContentDescription("Camera light off");
        light.setVisibility(View.GONE);light.setMinHeight(CameraCaptureControls.dp(this,44));
        LinearLayout.LayoutParams lightLayout=new LinearLayout.LayoutParams(-2,-2);lightLayout.gravity=Gravity.END;
        root.addView(light,lightLayout);light.setOnClickListener(view->{if(!busy&&cameraLight!=null)cameraLight.toggle();});
        FrameLayout frame=new FrameLayout(this);
        root.addView(frame,new LinearLayout.LayoutParams(-1,0,1));
        preview=new PreviewView(this); preview.setImplementationMode(PreviewView.ImplementationMode.COMPATIBLE);
        frame.addView(preview,new FrameLayout.LayoutParams(-1,-1));
        review=new ImageView(this); review.setScaleType(ImageView.ScaleType.FIT_CENTER);
        frame.addView(review,new FrameLayout.LayoutParams(-1,-1));
        FrameLayout controls=new FrameLayout(this);
        root.addView(controls,new LinearLayout.LayoutParams(-1,CameraCaptureControls.dp(this,104)));
        cancel=CameraCaptureControls.action(this,controls,"Cancel",Gravity.START|Gravity.CENTER_VERTICAL,80,this::cancelCapture);
        shutter=CameraCaptureControls.shutter(this,controls,this::takePhoto);
        retake=CameraCaptureControls.action(this,controls,"Retake",Gravity.CENTER,80,this::retakePhoto);
        use=CameraCaptureControls.action(this,controls,"Use photo",Gravity.END|Gravity.CENTER_VERTICAL,96,this::confirmPhoto);
        setContentView(root); cameraUi();
    }
    private void cameraUi() {
        review.setVisibility(View.GONE); preview.setVisibility(View.VISIBLE);
        use.setVisibility(View.GONE); retake.setVisibility(View.GONE); shutter.setVisibility(View.VISIBLE);
        shutter.setText(""); shutter.setContentDescription("Take photo");
        shutter.setEnabled(false); status.setText("Opening camera…");
    }
    static ResolutionSelector resolution(int width,int height) {
        return CameraStartup.resolution(width,height,false);
    }
    private void recordCameraError(String event,String attempt,Throwable error) {
        new PendingCameraCapture(this).record(event,captureId,CameraStartup.errorDetails(attempt,error));
    }
    private void startCamera() {
        cameraUi();
        try {
            ListenableFuture<ProcessCameraProvider> future=ProcessCameraProvider.getInstance(this);
            future.addListener(()-> {
                if(destroyed || isFinishing()) return;
                try {
                    provider=future.get();
                    CameraSelector lens=CameraSelector.DEFAULT_BACK_CAMERA;
                    CameraStartup.Session session=CameraStartup.bindSession(provider,this,lens,preview,
                        (attempt,error)->recordCameraError("in_app_camera_configuration_failed",attempt,error));
                    capture=session.photo;
                    cameraLight=new CameraLightController(new CameraLightController.Backend() {
                        @Override public boolean available(){return session.camera.getCameraInfo().hasFlashUnit();}
                        @Override public ListenableFuture<Void> enable(boolean enabled){return session.camera.getCameraControl().enableTorch(enabled);}
                    },ContextCompat.getMainExecutor(this),(available,on,changing)->{
                        light.setVisibility(available?View.VISIBLE:View.GONE);light.setEnabled(available&&!busy&&!changing);
                        light.setText(on?"Light on":"Light off");light.setContentDescription(on?"Camera light on":"Camera light off");
                        if(capture!=null&&!busy)shutter.setEnabled(!changing);
                        if(changing) {
                            CameraLightController request=cameraLight;
                            light.postDelayed(()->{
                                if(cameraLight==request && request!=null && request.changing()) {
                                    request.off();
                                    Toast.makeText(this,"Camera light unavailable. You can still take a photo.",Toast.LENGTH_SHORT).show();
                                }
                            },5000);
                        }
                    },()->Toast.makeText(this,"Camera light unavailable. You can still take a photo.",Toast.LENGTH_SHORT).show());
                    shutter.setEnabled(true); status.setText("Photo "+pending.optInt("photoIndex")+" - Hold steady");
                    new PendingCameraCapture(this).record("in_app_camera_ready",captureId);
                } catch(Exception error) { cameraFailed(error); }
            },ContextCompat.getMainExecutor(this));
        } catch(Exception error) { cameraFailed(error); }
    }
    private void cameraFailed(Exception error) {
        stopCamera(); status.setText("Camera unavailable. Tap Retry or Cancel.");
        shutter.setText("Retry"); shutter.setContentDescription("Retry camera"); shutter.setEnabled(true);
        recordCameraError("in_app_camera_open_failed","startup",error);
    }
    private void takePhoto() {
        if(busy || cameraLight!=null&&cameraLight.changing()) return;
        if(capture==null) { startCamera(); return; }
        busy=true; shutter.setEnabled(false); cancel.setEnabled(false); light.setEnabled(false); status.setText("Saving photo…");
        capture.setTargetRotation(preview.getDisplay().getRotation());
        capture.takePicture(new ImageCapture.OutputFileOptions.Builder(input).build(),ContextCompat.getMainExecutor(this),
            new ImageCapture.OnImageSavedCallback() {
                @Override public void onImageSaved(ImageCapture.OutputFileResults result) {
                    busy=false;
                    if(destroyed) return;
                    if(cancelRequested) { cancelCapture(); return; }
                    try { pending.put("phase","review"); journal.save(pending); }
                    catch(Exception error) { failAndKeep(); return; }
                    journal.record("in_app_photo_captured",captureId); showReview();
                }
                @Override public void onError(ImageCaptureException error) {
                    busy=false;
                    if(destroyed) return;
                    if(cancelRequested) { cancelCapture(); return; }
                    cancel.setEnabled(true); shutter.setEnabled(true);light.setEnabled(cameraLight!=null);
                    status.setText("Photo could not be taken. Please try again.");
                    recordCameraError("in_app_photo_capture_failed","capture",error);
                }
            });
    }
    private void showReview() {
        stopCamera(); busy=true; cancel.setEnabled(false); shutter.setVisibility(View.GONE);
        status.setText("Preparing photo…");
        worker.execute(()-> {
            File temporary=null; Bitmap bitmap=null;
            try {
                temporary=File.createTempFile("driver-camera-",".jpg",getCacheDir());
                DriverCameraPlugin.processImage(input,temporary,0,0,null,false);
                bitmap=BitmapFactory.decodeFile(temporary.getAbsolutePath());
                if(bitmap==null) throw new Exception("Unreadable photo");
                final Bitmap ready=bitmap;
                runOnUiThread(()-> {
                    busy=false;
                    if(destroyed) { ready.recycle(); return; }
                    if(cancelRequested) { ready.recycle(); cancelCapture(); return; }
                    reviewBitmap=ready; review.setImageBitmap(ready); review.setVisibility(View.VISIBLE);
                    preview.setVisibility(View.GONE); use.setVisibility(View.VISIBLE); retake.setVisibility(View.VISIBLE);
                    cancel.setEnabled(true); status.setText("Check your photo before saving");
                    journal.record("in_app_photo_preview_ready",captureId);
                });
            } catch(Exception | OutOfMemoryError error) {
                if(bitmap!=null) bitmap.recycle();
                runOnUiThread(()-> {
                    busy=false; if(destroyed) return;
                    cancel.setEnabled(true); retake.setVisibility(View.VISIBLE);
                    status.setText("Unable to show photo. Retake it or Cancel.");
                    recordCameraError("in_app_photo_preview_failed","review",error);
                });
            } finally { if(temporary!=null) temporary.delete(); }
        });
    }
    private void confirmPhoto() {
        if(busy || reviewBitmap==null) return;
        try {
            // Durable confirmation precedes the activity result and subsequent database save.
            journal.result(captureId,true); setResult(Activity.RESULT_OK); finish();
        } catch(Exception error) { status.setText("Unable to confirm photo. Please try again."); }
    }
    private void retakePhoto() {
        if(busy) return;
        try {
            pending.put("phase","capturing"); journal.save(pending);
            if(input.exists() && !input.delete()) throw new Exception("Cannot replace camera input");
            releaseReview(); startCamera();
        } catch(Exception error) { status.setText("Unable to retake photo. Please try again."); }
    }
    private void cancelCapture() {
        if(busy) { cancelRequested=true; return; }
        try { journal.result(captureId,false); setResult(Activity.RESULT_CANCELED); finish(); }
        catch(Exception error) { failAndKeep(); }
    }
    private void failAndKeep() {
        // Distinguish failure from an explicit cancellation; plugin leaves recovery data intact.
        setResult(Activity.RESULT_FIRST_USER); finish();
    }
    private void stopCamera() {
        capture=null;if(cameraLight!=null){cameraLight.close();cameraLight=null;}
        if(light!=null)light.setVisibility(View.GONE);
        if(provider!=null)provider.unbindAll();
    }
    @Override protected void onStop() {
        if(cameraLight!=null)cameraLight.off();
        super.onStop();
    }
    private void releaseReview() {
        if(review!=null) review.setImageDrawable(null);
        if(reviewBitmap!=null) { reviewBitmap.recycle(); reviewBitmap=null; }
    }
    @Override protected void onDestroy() {
        destroyed=true; stopCamera(); releaseReview(); worker.shutdown(); super.onDestroy();
    }
}
