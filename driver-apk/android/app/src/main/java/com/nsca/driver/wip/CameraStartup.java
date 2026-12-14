package com.nsca.driver.wip;

import android.util.Size;
import androidx.camera.core.*;
import androidx.camera.core.resolutionselector.*;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.lifecycle.LifecycleOwner;
import org.json.JSONObject;
import java.util.ArrayList;
import java.util.List;

/** Bounded camera configurations: never fall back to unrestricted multi-megapixel output. */
final class CameraStartup {
    interface Attempt<T> { T run(int index) throws Exception; }
    interface Failure { void record(String attempt,Exception error); }
    static final String[] MODES={"standard","compact","wide"};

    static <T> T tryConfigurations(Attempt<T> attempt,Failure failure) throws Exception {
        Exception last=null;
        for(int i=0;i<MODES.length;i++) {
            try { return attempt.run(i); }
            catch(Exception error) { last=error; failure.record(MODES[i],error); }
        }
        throw last;
    }
    static ResolutionSelector resolution(int width,int height,boolean wide) {
        return new ResolutionSelector.Builder()
            .setAspectRatioStrategy(wide ? AspectRatioStrategy.RATIO_16_9_FALLBACK_AUTO_STRATEGY
                                        : AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
            .setResolutionStrategy(new ResolutionStrategy(new Size(width,height),
                ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
            .setResolutionFilter((sizes,rotation)-> {
                List<Size> bounded=new ArrayList<>();
                for(Size size:sizes) if(Math.max(size.getWidth(),size.getHeight())<=1920) bounded.add(size);
                return bounded;
            }).build();
    }
    static ImageCapture bind(ProcessCameraProvider provider,LifecycleOwner owner,CameraSelector lens,
                             PreviewView surface,Failure failure) throws Exception {
        return bindSession(provider,owner,lens,surface,failure).photo;
    }
    static final class Session {
        final ImageCapture photo;final Camera camera;
        Session(ImageCapture photo,Camera camera){this.photo=photo;this.camera=camera;}
    }
    static Session bindSession(ProcessCameraProvider provider,LifecycleOwner owner,CameraSelector lens,
                               PreviewView surface,Failure failure) throws Exception {
        return tryConfigurations(index-> {
            provider.unbindAll();
            boolean wide=index==2;
            int previewWidth=index==1 ? 640 : 1280;
            int previewHeight=index==1 ? 480 : (wide ? 720 : 960);
            int photoWidth=index==1 ? 1280 : (wide ? 1920 : 1600);
            int photoHeight=index==1 ? 960 : (wide ? 1080 : 1200);
            Preview live=new Preview.Builder().setResolutionSelector(resolution(previewWidth,previewHeight,wide)).build();
            live.setSurfaceProvider(surface.getSurfaceProvider());
            ImageCapture photo=new ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
                .setResolutionSelector(resolution(photoWidth,photoHeight,wide)).setJpegQuality(90).build();
            Camera camera=provider.bindToLifecycle(owner,lens,live,photo);
            return new Session(photo,camera);
        },failure);
    }
    static JSONObject errorDetails(String attempt,Throwable error) {
        JSONObject details=new JSONObject();
        try {
            details.put("attempt",attempt);
            // Bound diagnostic size; include wrapped provider errors without photo contents.
            Throwable cause=error;
            for(int i=0;i<4 && cause!=null;i++,cause=cause.getCause()) {
                String message=String.valueOf(cause.getMessage());
                details.put("error"+i,cause.getClass().getName()+": "+message.substring(0,Math.min(600,message.length())));
            }
        } catch(Exception ignored) {}
        return details;
    }
}
