package com.nsca.driver.wip;

import android.content.Context;
import android.util.AtomicFile;
import org.json.JSONObject;
import org.json.JSONArray;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

// Durable, app-private camera inputs. Never depend on the WebView surviving.
public final class PendingCameraCapture {
    private final Context context;
    private final File directory;
    public PendingCameraCapture(Context context) {
        this.context=context.getApplicationContext();
        directory=new File(context.getFilesDir(), "pending-camera");
    }
    private File entry(String id) throws IOException {
        if(id==null || !id.matches("[a-f0-9-]{36}")) throw new IOException("Invalid capture reference");
        return new File(directory,id+".json");
    }
    public JSONObject create(JSONObject data) throws Exception {
        synchronized(PendingCameraCapture.class) {
            if(!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Cannot create photo recovery folder");
            String id=UUID.randomUUID().toString();
            File input=new File(directory,"driver-camera-"+id+".jpg");
            if(!input.createNewFile()) throw new IOException("Cannot reserve camera file");
            JSONObject pending=new JSONObject(data.toString()).put("captureId",id).put("path",input.getCanonicalPath()).put("phase","capturing");
            save(pending);
            context.getSharedPreferences("driverCameraRecovery",0).edit().putString("active",id).commit();
            record("camera_launched",id);
            return pending;
        }
    }
    public String active() { return context.getSharedPreferences("driverCameraRecovery",0).getString("active",null); }
    public JSONObject get(String id) throws Exception {
        synchronized(PendingCameraCapture.class) {
            AtomicFile file=new AtomicFile(entry(id));
            try(InputStream input=file.openRead()) { return new JSONObject(new String(readAll(input),StandardCharsets.UTF_8)); }
        }
    }
    public void save(JSONObject pending) throws Exception {
        synchronized(PendingCameraCapture.class) {
            AtomicFile file=new AtomicFile(entry(pending.getString("captureId")));
            FileOutputStream output=file.startWrite();
            try { output.write(pending.toString().getBytes(StandardCharsets.UTF_8)); file.finishWrite(output); }
            catch(Exception error) { file.failWrite(output); throw error; }
        }
    }
    public void result(String id, boolean confirmed) throws Exception {
        synchronized(PendingCameraCapture.class) {
            JSONObject pending=get(id);
            if(confirmed) { pending.put("phase","confirmed"); save(pending); record("camera_confirmed",id); }
            else { record("camera_cancelled",id); remove(id); }
        }
    }
    public boolean cleanupSyncedCapture(NativeDriverStore store,String id,String driver) throws Exception {
        synchronized(PendingCameraCapture.class) {
            JSONObject pending;
            try { pending=get(id); } catch(FileNotFoundException missing) { return false; }
            driver=driver==null?"":driver.trim();
            JSONObject proof=store.get("meta","verified-sync-capture:"+id);
            String taskKey=pending.getString("taskKey");
            if(driver.isEmpty() || !driver.equalsIgnoreCase(pending.optString("driverId").trim()) || proof==null ||
                !"verified_sync".equals(proof.optString("reason")) || !id.equals(proof.optString("captureId")) ||
                !taskKey.equals(proof.optString("taskKey")) || !driver.equalsIgnoreCase(proof.optString("driverId").trim()))
                throw new IOException("Verified sync receipt is required before removing a recovery photo");
            java.text.SimpleDateFormat format=new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",Locale.US);
            format.setTimeZone(TimeZone.getTimeZone("UTC"));format.setLenient(false);
            java.text.ParsePosition position=new java.text.ParsePosition(0);
            String takenAt=pending.getString("takenAt");Date taken=format.parse(takenAt,position);
            long verified=proof.optLong("verifiedAt",-1);
            if(taken==null || position.getIndex()!=takenAt.length() || verified<taken.getTime() || verified>System.currentTimeMillis())
                throw new IOException("The sync receipt does not cover this captured photo");
            if(store.get("tasks",taskKey)!=null)throw new IOException("Task is still stored on this phone; recovery photo kept");
            remove(id);
            store.delete("meta","verified-sync-capture:"+id);
            record("synced_recovery_photo_removed",id);
            return true;
        }
    }
    public void remove(String id) throws Exception {
        synchronized(PendingCameraCapture.class) {
            JSONObject pending=get(id);
            File input=new File(pending.getString("path")).getCanonicalFile();
            if(!input.getParentFile().equals(directory.getCanonicalFile())) throw new IOException("Invalid pending camera path");
            if(input.exists() && !input.delete()) throw new IOException("Cannot remove saved camera input");
            new AtomicFile(entry(id)).delete();
            if(id.equals(active())) context.getSharedPreferences("driverCameraRecovery",0).edit().remove("active").commit();
        }
    }
    public JSONArray list() {
        synchronized(PendingCameraCapture.class) {
            JSONArray rows=new JSONArray();
            File[] files=directory.listFiles((dir,name)->(name.endsWith(".json") || name.endsWith(".json.bak")));
            if(files==null) return rows;
            Arrays.sort(files,Comparator.comparingLong(File::lastModified));
            Set<String> seen=new HashSet<>();
            for(File file:files) {
                String id=file.getName().replace(".json.bak","").replace(".json","");
                if(!seen.add(id)) continue;
                try { JSONObject row=get(id); row.put("fileBytes",new File(row.getString("path")).length()); rows.put(row); }
                catch(Exception ignored) { record("recovery_journal_unreadable",file.getName()); }
            }
            return rows;
        }
    }
    public void record(String event,String captureId) {
        record(event,captureId,null);
    }
    public void record(String event,String captureId,JSONObject details) {
        synchronized(PendingCameraCapture.class) {
            try {
                var prefs=context.getSharedPreferences("driverCameraEvents",0);
                JSONArray old=new JSONArray(prefs.getString("events","[]")), result=new JSONArray();
                for(int i=Math.max(0,old.length()-149);i<old.length();i++) result.put(old.get(i));
                result.put(new JSONObject().put("at",System.currentTimeMillis()).put("event",event).put("captureId",captureId).put("details",details));
                prefs.edit().putString("events",result.toString()).commit();
            } catch(Exception ignored) {}
        }
    }
    public static byte[] readAll(InputStream input) throws IOException {
        ByteArrayOutputStream output=new ByteArrayOutputStream(); byte[] buffer=new byte[8192]; int count;
        while((count=input.read(buffer))!=-1) {
            if(output.size()+count>20*1024*1024) throw new IOException("Recovery data is too large");
            output.write(buffer,0,count);
        }
        return output.toByteArray();
    }
    public JSONArray events() {
        try { return new JSONArray(context.getSharedPreferences("driverCameraEvents",0).getString("events","[]")); }
        catch(Exception ignored) { return new JSONArray(); }
    }
}
