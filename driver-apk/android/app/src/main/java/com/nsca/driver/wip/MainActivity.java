package com.nsca.driver.wip;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(DriverFilesPlugin.class);
        registerPlugin(DriverUpdatesPlugin.class);
        registerPlugin(DriverStoragePlugin.class);
        registerPlugin(DriverExportPlugin.class);
        registerPlugin(DriverCameraPlugin.class);
        registerPlugin(DriverProfilePlugin.class);
        new PendingCameraCapture(this).record("activity_created",savedInstanceState==null ? "fresh" : "restored");
        super.onCreate(savedInstanceState);
        getBridge().getWebView().getSettings().setMediaPlaybackRequiresUserGesture(false);
    }
}
