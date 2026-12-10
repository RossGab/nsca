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
import java.io.File;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/** Profile-only camera; its temporary input never enters task recovery or task storage. */
public final class DriverProfileCameraActivity extends AppCompatActivity {
    private File input;
    private ProcessCameraProvider provider;
    private ImageCapture capture;
    private PreviewView preview;
    private ImageView review;
    private TextView status;
    private Button shutter, use, retake, cancel;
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
            input=DriverProfilePlugin.profileFile(this,getIntent().getStringExtra("path"));
            buildUi();

            if(input.length()>0) showReview(); else startCamera();
        } catch(Exception error) {
            // Preserve existing profile and task data on failure.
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
        new PendingCameraCapture(this).record(event,"profile",CameraStartup.errorDetails(attempt,error));
    }
    private void startCamera() {
        cameraUi();
        try {
            ListenableFuture<ProcessCameraProvider> future=ProcessCameraProvider.getInstance(this);
            future.addListener(()-> {
                if(destroyed || isFinishing()) return;
                try {
                    provider=future.get();
                    CameraSelector lens=provider.hasCamera(CameraSelector.DEFAULT_FRONT_CAMERA) ? CameraSelector.DEFAULT_FRONT_CAMERA : CameraSelector.DEFAULT_BACK_CAMERA;
                    capture=CameraStartup.bind(provider,this,lens,preview,
                        (attempt,error)->recordCameraError("in_app_camera_configuration_failed",attempt,error));
                    shutter.setEnabled(true); status.setText("Profile photo - Hold steady");
                    new PendingCameraCapture(this).record("in_app_camera_ready","profile");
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
        if(busy) return;
        if(capture==null) { startCamera(); return; }
        busy=true; shutter.setEnabled(false); cancel.setEnabled(false); status.setText("Saving photo…");
        capture.setTargetRotation(preview.getDisplay().getRotation());
        capture.takePicture(new ImageCapture.OutputFileOptions.Builder(input).build(),ContextCompat.getMainExecutor(this),
            new ImageCapture.OnImageSavedCallback() {
                @Override public void onImageSaved(ImageCapture.OutputFileResults result) {
                    busy=false;
                    if(destroyed) return;
                    if(cancelRequested) { cancelCapture(); return; }

                     new PendingCameraCapture(DriverProfileCameraActivity.this).record("in_app_photo_captured","profile"); showReview();
                }
                @Override public void onError(ImageCaptureException error) {
                    busy=false;
                    if(destroyed) return;
                    if(cancelRequested) { cancelCapture(); return; }
                    cancel.setEnabled(true); shutter.setEnabled(true);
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
                    new PendingCameraCapture(DriverProfileCameraActivity.this).record("in_app_photo_preview_ready","profile");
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
            // Return this temporary input to the profile chooser.
            setResult(Activity.RESULT_OK); finish();
        } catch(Exception error) { status.setText("Unable to confirm photo. Please try again."); }
    }
    private void retakePhoto() {
        if(busy) return;
        try {

            if(input.exists() && !input.delete()) throw new Exception("Cannot replace camera input");
            releaseReview(); startCamera();
        } catch(Exception error) { status.setText("Unable to retake photo. Please try again."); }
    }
    private void cancelCapture() {
        if(busy) { cancelRequested=true; return; }
        try { if(input!=null) input.delete(); setResult(Activity.RESULT_CANCELED); finish(); }
        catch(Exception error) { failAndKeep(); }
    }
    private void failAndKeep() {
        // Report profile-only failure without changing the saved profile.
        setResult(Activity.RESULT_FIRST_USER); finish();
    }
    private void stopCamera() { if(provider!=null) provider.unbindAll(); capture=null; }
    private void releaseReview() {
        if(review!=null) review.setImageDrawable(null);
        if(reviewBitmap!=null) { reviewBitmap.recycle(); reviewBitmap=null; }
    }
    @Override protected void onDestroy() {
        destroyed=true; stopCamera(); releaseReview(); worker.shutdown(); super.onDestroy();
    }
}
