package com.nsca.driver.wip;

import android.Manifest;
import android.content.Context;
import android.content.pm.PackageManager;
import android.location.LocationManager;
import androidx.core.content.ContextCompat;
import androidx.core.location.LocationManagerCompat;
import org.json.JSONObject;
import java.io.*;

/** Local checks only: never requests permission, opens a picker, or modifies user files. */
final class DeviceAccessHealth {
    static JSONObject location(Context context) {
        JSONObject result=new JSONObject();
        try {
            boolean fine=ContextCompat.checkSelfPermission(context,Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED;
            boolean coarse=ContextCompat.checkSelfPermission(context,Manifest.permission.ACCESS_COARSE_LOCATION)==PackageManager.PERMISSION_GRANTED;
            LocationManager manager=(LocationManager)context.getSystemService(Context.LOCATION_SERVICE);
            result.put("permission",fine ? "precise" : coarse ? "approximate" : "denied");
            if(manager!=null) result.put("enabled",LocationManagerCompat.isLocationEnabled(manager));
        } catch(Exception ignored) {}
        return result;
    }
    static void probe(File directory) throws IOException {
        if(!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Folder unavailable");
        File temporary=File.createTempFile("nsca-health-",".tmp",directory);
        try {
            try(FileOutputStream output=new FileOutputStream(temporary)) { output.write(73); output.flush(); }
            try(FileInputStream input=new FileInputStream(temporary)) {
                if(input.read()!=73 || input.read()!=-1) throw new IOException("File verification failed");
            }
        } finally {
            if(temporary.exists() && !temporary.delete()) throw new IOException("Test file cleanup failed");
        }
    }
    static JSONObject folders(Context context) throws Exception {
        JSONObject result=new JSONObject(),checks=new JSONObject();
        File[] directories={context.getFilesDir(),new File(context.getFilesDir(),"driver-photos"),
            new File(context.getFilesDir(),"pending-camera"),context.getCacheDir(),new File(context.getFilesDir(),"driver-backups")};
        String[] names={"appData","taskPhotos","cameraRecovery","temporaryPhotos","privateBackups"};
        for(int i=0;i<directories.length;i++) {
            try { probe(directories[i]);checks.put(names[i],true); }
            catch(Exception error) {checks.put(names[i],false);}
        }
        result.put("privateFolders",checks).put("checkedAt",System.currentTimeMillis());
        var prefs=context.getSharedPreferences("driverAccessHealth",0);
        JSONObject external=new JSONObject();
        for(String operation:new String[]{"gallery","automaticExport","manualExport"}) {
            String value=prefs.getString(operation,null);
            if(value!=null) external.put(operation,new JSONObject(value));
        }
        return result.put("external",external);
    }
    static void record(Context context,String operation,boolean success) {
        try {
            JSONObject row=new JSONObject().put("success",success).put("at",System.currentTimeMillis());
            context.getSharedPreferences("driverAccessHealth",0).edit().putString(operation,row.toString()).apply();
        } catch(Exception ignored) {}
    }
}
