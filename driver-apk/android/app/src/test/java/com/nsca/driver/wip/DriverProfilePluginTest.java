package com.nsca.driver.wip;

import android.graphics.*;
import android.media.ExifInterface;
import android.content.Context;
import android.util.Size;
import com.getcapacitor.*;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import org.robolectric.annotation.GraphicsMode;
import java.io.*;
import java.util.Collections;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk=28)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
public class DriverProfilePluginTest {
    @Test public void profilePathsCannotReadOrDeleteTaskFiles() throws Exception {
        Context context=RuntimeEnvironment.getApplication();
        File profile=File.createTempFile("driver-profile-",".jpg",context.getCacheDir());
        assertEquals(profile.getCanonicalFile(),DriverProfilePlugin.profileFile(context,profile.getPath()));
        for(File file:new File[]{new File(context.getCacheDir(),"driver-camera-task.jpg"),new File(context.getFilesDir(),"driver-profile-task.jpg")}) {
            try {DriverProfilePlugin.profileFile(context,file.getPath());fail("Task or persistent paths must be rejected");} catch(IOException expected) {}
        }
        profile.delete();
    }
    @Test public void pngSelectionIsBoundedAndDoesNotReceiveTaskStamps() throws Exception {
        Context context=RuntimeEnvironment.getApplication();
        File original=File.createTempFile("driver-profile-",".png",context.getCacheDir());
        File output=File.createTempFile("driver-profile-",".jpg",context.getCacheDir());
        Bitmap bitmap=Bitmap.createBitmap(2048,1024,Bitmap.Config.ARGB_8888);bitmap.eraseColor(Color.GREEN);
        try(FileOutputStream stream=new FileOutputStream(original)) {bitmap.compress(Bitmap.CompressFormat.PNG,100,stream);} bitmap.recycle();
        DriverProfilePlugin.processProfileImage(original,output);
        Bitmap prepared=BitmapFactory.decodeFile(output.getPath());
        assertEquals(960,prepared.getWidth());assertEquals(480,prepared.getHeight());
        assertTrue(Color.green(prepared.getPixel(950,470))>220);prepared.recycle();original.delete();output.delete();
    }
    @Test public void jpegOrientationIsAppliedBeforeCropping() throws Exception {
        Context context=RuntimeEnvironment.getApplication();
        File original=File.createTempFile("driver-profile-",".jpg",context.getCacheDir());
        File output=File.createTempFile("driver-profile-",".jpg",context.getCacheDir());
        Bitmap bitmap=Bitmap.createBitmap(1000,500,Bitmap.Config.ARGB_8888);
        try(FileOutputStream stream=new FileOutputStream(original)) {bitmap.compress(Bitmap.CompressFormat.JPEG,90,stream);} bitmap.recycle();
        ExifInterface exif=new ExifInterface(original.getPath());exif.setAttribute(ExifInterface.TAG_ORIENTATION,"6");exif.saveAttributes();
        DriverProfilePlugin.processProfileImage(original,output);
        Bitmap prepared=BitmapFactory.decodeFile(output.getPath());assertEquals(480,prepared.getWidth());assertEquals(960,prepared.getHeight());prepared.recycle();original.delete();output.delete();
        assertTrue(DriverProfileCameraActivity.resolution(1600,1200).getResolutionFilter().filter(Collections.singletonList(new Size(8000,6000)),0).isEmpty());
    }
    private static class Call extends PluginCall {
        String error;
        Call() {super(null,"DriverProfile","test","choose",new JSObject().put("camera",true));}
        @Override public void reject(String value) {error=value;}
    }
    private static class Permissions extends DriverProfilePlugin {
        int requests;
        @Override public PermissionState getPermissionState(String alias) {return PermissionState.PROMPT;}
        @Override protected void requestPermissionForAlias(String alias,PluginCall call,String callback) {requests++;}
    }
    @Test public void repeatedTapsOpenOnePermissionRequestAndDenialAllowsRetry() throws Exception {
        Permissions plugin=new Permissions();Call original=new Call();plugin.choose(original);
        Call duplicate=new Call();plugin.choose(duplicate);assertNotNull(duplicate.error);assertEquals(1,plugin.requests);
        var callback=DriverProfilePlugin.class.getDeclaredMethod("cameraPermission",PluginCall.class);callback.setAccessible(true);callback.invoke(plugin,original);
        assertNotNull(original.error);plugin.choose(new Call());assertEquals(2,plugin.requests);
    }
}
