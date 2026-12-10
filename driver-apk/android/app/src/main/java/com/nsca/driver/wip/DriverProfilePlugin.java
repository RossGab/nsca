package com.nsca.driver.wip;

import android.Manifest;
import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.graphics.*;
import android.media.ExifInterface;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.io.*;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name="DriverProfile",permissions={@Permission(alias="camera",strings={Manifest.permission.CAMERA})})
public class DriverProfilePlugin extends Plugin {
    private final AtomicBoolean selecting=new AtomicBoolean(false);
    @PluginMethod public void choose(PluginCall call) {
        if(!selecting.compareAndSet(false,true)) {call.reject("A profile photo is already opening.");return;}
        try {
            if(Boolean.TRUE.equals(call.getBoolean("camera",false))) {
                if(getPermissionState("camera")!=PermissionState.GRANTED) requestPermissionForAlias("camera",call,"cameraPermission");
                else launchCamera(call);
            } else {
                Intent intent=new Intent(Intent.ACTION_OPEN_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);intent.setType("image/*");
                intent.putExtra(Intent.EXTRA_MIME_TYPES,new String[]{"image/jpeg","image/png","image/webp"});
                startActivityForResult(call,intent,"picked");
            }
        } catch(Exception error) {
            if(!Boolean.TRUE.equals(call.getBoolean("camera",false))) DeviceAccessHealth.record(getContext(),"gallery",false);
            selecting.set(false);call.reject("Unable to choose profile photo.",error);
        }
    }
    @PermissionCallback private void cameraPermission(PluginCall call) {
        if(getPermissionState("camera")==PermissionState.GRANTED) launchCamera(call);
        else {selecting.set(false);call.reject("Allow camera access to take a profile photo.");}
    }
    private void launchCamera(PluginCall call) {
        File input=null;
        try {
            input=File.createTempFile("driver-profile-",".jpg",getContext().getCacheDir());
            call.getData().put("path",input.getAbsolutePath());
            Intent intent=new Intent(getContext(),DriverProfileCameraActivity.class).putExtra("path",input.getAbsolutePath());
            startActivityForResult(call,intent,"captured");
        } catch(Exception error) {if(input!=null) input.delete();selecting.set(false);call.reject("Unable to open profile camera.",error);}
    }
    static File profileFile(Context context,String path) throws IOException {
        if(path==null) throw new IOException("Missing profile input");
        File file=new File(path).getCanonicalFile();
        if(!context.getCacheDir().getCanonicalFile().equals(file.getParentFile()) || !file.getName().startsWith("driver-profile-")) throw new IOException("Invalid profile input");
        return file;
    }
    @ActivityCallback private void captured(PluginCall call,ActivityResult result) {
        if(call==null) {selecting.set(false);return;}
        File file=null;
        try {
            file=profileFile(getContext(),call.getString("path"));
            if(result.getResultCode()!=Activity.RESULT_OK) {
                file.delete(); selecting.set(false);
                if(result.getResultCode()==Activity.RESULT_CANCELED) call.resolve(new JSObject().put("cancelled",true));
                else call.reject("Profile camera could not finish. Your existing photo is unchanged.");
                return;
            }
            process(call,file,null);
        } catch(Exception error) {if(file!=null)file.delete();selecting.set(false);call.reject("Unable to read profile photo.",error);}
    }
    @ActivityCallback private void picked(PluginCall call,ActivityResult result) {
        if(call==null) {selecting.set(false);return;}
        if(result.getResultCode()!=Activity.RESULT_OK || result.getData()==null || result.getData().getData()==null) {
            selecting.set(false);call.resolve(new JSObject().put("cancelled",true));return;
        }
        process(call,null,result.getData().getData());
    }
    private void process(PluginCall call,File input,Uri uri) {
        getBridge().execute(()-> {
            File original=input,output=null;
            try {
                if(uri!=null) {
                    original=File.createTempFile("driver-profile-",".raw",getContext().getCacheDir());
                    try(InputStream stream=getContext().getContentResolver().openInputStream(uri);OutputStream target=new FileOutputStream(original)) {
                        if(stream==null) throw new IOException("Photo is unavailable");
                        byte[] buffer=new byte[8192];long bytes=0;int count;
                        while((count=stream.read(buffer))!=-1) {bytes+=count;if(bytes>10*1024*1024) throw new IOException("Choose a photo smaller than 10 MB");target.write(buffer,0,count);}
                    }
                    DeviceAccessHealth.record(getContext(),"gallery",true);
                }
                output=File.createTempFile("driver-profile-",".jpg",getContext().getCacheDir());
                // Existing bounded native decoding/orientation handling, with no task GPS stamp.
                processProfileImage(original,output);
                call.resolve(new JSObject().put("path",output.getAbsolutePath()));output=null;
            } catch(Exception | OutOfMemoryError error) {
                if(uri!=null && error instanceof IOException) DeviceAccessHealth.record(getContext(),"gallery",false);
                call.reject("Unable to open this profile photo. Please choose a smaller JPG, PNG or WebP photo.");
            } finally {if(original!=null) original.delete();if(output!=null) output.delete();selecting.set(false);}
        });
    }
    static void processProfileImage(File input,File output) throws Exception {
        Bitmap source=null,rotated=null,target=null;
        try {
            BitmapFactory.Options options=new BitmapFactory.Options();options.inJustDecodeBounds=true;
            BitmapFactory.decodeFile(input.getPath(),options);
            if(options.outWidth<=0 || options.outHeight<=0) throw new IOException("Unreadable profile photo");
            options.inSampleSize=1;
            while(Math.max(options.outWidth,options.outHeight)/(options.inSampleSize*2)>=960) options.inSampleSize*=2;
            options.inJustDecodeBounds=false;source=BitmapFactory.decodeFile(input.getPath(),options);
            if(source==null) throw new IOException("Unreadable profile photo");
            int orientation=1;
            // Older Android versions cannot read EXIF from every PNG/WebP container.
            try {orientation=new ExifInterface(input.getPath()).getAttributeInt(ExifInterface.TAG_ORIENTATION,1);} catch(IOException unsupportedMetadata) {}
            Matrix matrix=new Matrix();
            switch(orientation) {
                case 2:matrix.setScale(-1,1);break;case 3:matrix.setRotate(180);break;
                case 4:matrix.setScale(1,-1);break;case 5:matrix.setRotate(90);matrix.postScale(-1,1);break;
                case 6:matrix.setRotate(90);break;case 7:matrix.setRotate(270);matrix.postScale(-1,1);break;
                case 8:matrix.setRotate(270);break;
            }
            rotated=Bitmap.createBitmap(source,0,0,source.getWidth(),source.getHeight(),matrix,true);
            if(rotated!=source) {source.recycle();source=null;}
            float scale=Math.min(1f,960f/Math.max(rotated.getWidth(),rotated.getHeight()));
            target=Bitmap.createScaledBitmap(rotated,Math.max(1,Math.round(rotated.getWidth()*scale)),Math.max(1,Math.round(rotated.getHeight()*scale)),true);
            try(FileOutputStream stream=new FileOutputStream(output)) {
                if(!target.compress(Bitmap.CompressFormat.JPEG,90,stream)) throw new IOException("Cannot prepare profile photo");
            }
        } finally {
            if(target!=null) target.recycle();
            if(rotated!=null && rotated!=target) rotated.recycle();
            if(source!=null && source!=rotated && source!=target) source.recycle();
        }
    }
    @PluginMethod public void release(PluginCall call) {
        try {profileFile(getContext(),call.getString("path")).delete();call.resolve();}
        catch(Exception error) {call.reject("Invalid temporary profile photo.",error);}
    }
}
