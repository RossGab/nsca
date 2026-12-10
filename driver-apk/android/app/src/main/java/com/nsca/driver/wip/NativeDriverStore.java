package com.nsca.driver.wip;

import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.database.sqlite.SQLiteDatabase;
import android.database.sqlite.SQLiteOpenHelper;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.File;
import java.io.IOException;
import java.io.FileOutputStream;
import java.io.FileInputStream;
import java.io.ByteArrayOutputStream;
import java.security.MessageDigest;
import java.util.UUID;

/** Private SQLite records with immutable photo files. No browser storage dependency. */
public final class NativeDriverStore extends SQLiteOpenHelper {
    private final File photos;
    private final Context context;
    public NativeDriverStore(Context context) {
        super(context, "driver-native.sqlite", null, 1);
        this.context = context;
        photos = new File(context.getFilesDir(), "driver-photos");
    }
    @Override public void onConfigure(SQLiteDatabase db) { db.execSQL("PRAGMA synchronous=FULL"); }
    @Override public void onCreate(SQLiteDatabase db) {
        db.execSQL("CREATE TABLE records (store TEXT NOT NULL, id TEXT NOT NULL, data TEXT NOT NULL, task_key TEXT, PRIMARY KEY(store,id))");
        db.execSQL("CREATE INDEX photo_task ON records(store,task_key)");
    }
    @Override public void onUpgrade(SQLiteDatabase db, int oldVersion, int newVersion) {
        throw new IllegalStateException("Unsupported driver database upgrade");
    }
    private void storeName(String name) {
        if (!name.equals("tasks") && !name.equals("photos") && !name.equals("prefs") && !name.equals("meta")) throw new IllegalArgumentException("Unknown store");
    }
    public synchronized JSONObject get(String store, String id) throws Exception {
        storeName(store);
        try (Cursor cursor = getReadableDatabase().rawQuery("SELECT data FROM records WHERE store=? AND id=?", new String[]{store, id})) {
            return cursor.moveToFirst() ? new JSONObject(cursor.getString(0)) : null;
        }
    }
    public synchronized JSONArray list(String store, String taskKey) throws Exception {
        storeName(store);
        JSONArray result = new JSONArray();
        String where = taskKey == null ? "store=?" : "store=? AND task_key=?";
        String[] args = taskKey == null ? new String[]{store} : new String[]{store, taskKey};
        try (Cursor cursor = getReadableDatabase().query("records", new String[]{"data"}, where, args, null, null, "id")) {
            while (cursor.moveToNext()) result.put(new JSONObject(cursor.getString(0)));
        }
        return result;
    }
    private void put(SQLiteDatabase db, String store, String id, JSONObject data) throws Exception {
        storeName(store);
        if (id.isEmpty()) throw new IllegalArgumentException("Missing record ID");
        ContentValues values = new ContentValues();
        values.put("store", store); values.put("id", id); values.put("data", data.toString());
        if (store.equals("photos")) values.put("task_key", data.getString("taskKey"));
        if (db.insertWithOnConflict("records", null, values, SQLiteDatabase.CONFLICT_REPLACE)==-1) throw new IllegalStateException("Record was not saved");
    }
    public synchronized void write(String store, JSONArray rows, boolean merge, boolean onlyMissing) throws Exception {
        if (store.equals("photos")) throw new IllegalArgumentException("Use photo writer");
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            for (int i=0; i<rows.length(); i++) {
                JSONObject row = rows.getJSONObject(i);
                String id = row.getString(store.equals("tasks") ? "_key" : "key");
                JSONObject old = get(store, id);
                if (onlyMissing && old != null) continue;
                String incomingStatus = row.optString("status", "");
                if (old != null && old.optString("status").equals("LOCAL_COMPLETED") &&
                    (incomingStatus.equals("PENDING") || incomingStatus.equals("CAPTURING") || incomingStatus.equals("READY"))) continue;
                JSONObject next = merge && old != null ? new JSONObject(old.toString()) : new JSONObject();
                for (var keys=row.keys(); keys.hasNext();) { String key=keys.next(); next.put(key,row.get(key)); }
                if (store.equals("tasks") && merge) {
                    long first = old == null ? 0 : old.optLong("localFirstStoredAt",0);
                    next.put("localFirstStoredAt", first > 0 ? first : System.currentTimeMillis());
                }
                put(db, store, id, next);
            }
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }
    public static String digest(byte[] bytes) throws Exception {
        StringBuilder hex = new StringBuilder();
        for (byte value : MessageDigest.getInstance("SHA-256").digest(bytes)) hex.append(String.format("%02x", value & 255));
        return hex.toString();
    }
    private File photoFile(JSONObject row) throws Exception {
        String filename = row.getString("nativeFile");
        if (!filename.matches("[a-f0-9-]+\\.bin")) throw new IllegalArgumentException("Invalid photo filename");
        return new File(photos, filename);
    }
    public synchronized byte[] photoBytes(JSONObject row) throws Exception {
        try (FileInputStream input = new FileInputStream(photoFile(row)); ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            byte[] buffer = new byte[16384]; int count;
            while ((count=input.read(buffer)) != -1) output.write(buffer,0,count);
            byte[] bytes=output.toByteArray();
            if (bytes.length != row.getLong("blobSize") || !digest(bytes).equals(row.getString("sha256"))) throw new IllegalStateException("Saved photo failed integrity check");
            return bytes;
        }
    }
    /** Streams compatible JSON with bounded photo buffers; never loads whole photos. */
    public synchronized void streamExport(java.io.OutputStream output, JSONArray ids, String driver,
            String exportedAt, int partNumber, int totalParts) throws Exception {
        JSONArray tasks = new JSONArray();
        java.util.HashSet<String> unique = new java.util.HashSet<>();
        for (int i=0; i<ids.length(); i++) {
            String id = ids.getString(i);
            JSONObject task = get("tasks", id);
            if (!unique.add(id) || task == null || !task.optString("status").equals("LOCAL_COMPLETED") ||
                task.optBoolean("exported") || !task.optString("driverId").trim().equalsIgnoreCase(driver.trim()))
                throw new IllegalStateException("Task is no longer eligible for export: " + id);
            if (list("photos", id).length()==0) throw new IllegalStateException("Task photos are missing: " + id);
            task.put("exported", true); tasks.put(task);
        }
        JSONObject header = new JSONObject().put("exportedAt",exportedAt).put("driverId",driver)
            .put("partNumber",partNumber).put("totalParts",totalParts).put("totalTasks",tasks.length()).put("tasks",tasks);
        String json = header.toString();
        exportText(output, json.substring(0,json.length()-1) + ",\"photos\":[");
        boolean first = true;
        byte[] buffer = new byte[16384];
        for (int t=0; t<tasks.length(); t++) {
            JSONObject task = tasks.getJSONObject(t);
            JSONArray rows = list("photos",task.getString("_key"));
            for (int p=0; p<rows.length(); p++) {
                JSONObject row = rows.getJSONObject(p);
                if (!first) exportText(output,","); first=false;
                JSONObject meta = new JSONObject().put("id",row.getString("id")).put("taskKey",row.getString("taskKey"))
                    .put("photoIndex",row.getInt("photoIndex")).put("takenAt",row.opt("takenAt"))
                    .put("gps",row.opt("gps")).put("deliveryData",task.optJSONObject("deliveryData") == null ? new JSONObject() : task.getJSONObject("deliveryData"));
                String metadata = meta.toString();
                String mime = row.optString("mime","image/jpeg");
                if (!mime.matches("image/[a-zA-Z0-9.+-]+")) throw new IllegalStateException("Invalid photo type");
                exportText(output,metadata.substring(0,metadata.length()-1)+",\"base64\":\"data:"+mime+";base64,");
                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long bytes=0;
                android.util.Base64OutputStream encoded = new android.util.Base64OutputStream(output,
                    android.util.Base64.NO_WRAP | android.util.Base64.NO_CLOSE);
                try (FileInputStream input = new FileInputStream(photoFile(row))) {
                    int count;
                    while ((count=input.read(buffer))!=-1) { encoded.write(buffer,0,count); digest.update(buffer,0,count); bytes+=count; }
                } finally { encoded.close(); }
                StringBuilder hex=new StringBuilder();
                for (byte value:digest.digest()) hex.append(String.format("%02x",value & 255));
                if (bytes==0 || bytes!=row.getLong("blobSize") || !hex.toString().equals(row.getString("sha256")))
                    throw new IllegalStateException("Photo integrity check failed: "+row.getString("id"));
                exportText(output,"\"}");
            }
        }
        exportText(output,"]}"); output.flush();
    }
    private static void exportText(java.io.OutputStream output, String text) throws Exception {
        output.write(text.getBytes(java.nio.charset.StandardCharsets.UTF_8));
    }
    private void validateCaptureGuard(JSONObject metadata,JSONObject capture,JSONObject old) throws Exception {
        String id=metadata.getString("id");
                    JSONObject task=get("tasks",metadata.getString("taskKey"));
                    String state=task==null ? "" : task.optString("status","PENDING");
                    if(task==null || !task.optString("driverId").trim().equalsIgnoreCase(capture.optString("driverId").trim()) ||
                        task.optBoolean("finalized") || task.optBoolean("exported") || task.optBoolean("deleted") ||
                        !(state.equals("PENDING") || state.equals("CAPTURING") || state.equals("READY")))
                        throw new IOException("Recovery kept aside: this task can no longer be edited by this driver");
                    String fingerprint=old==null ? "" : old.optString("sha256");
                    if(!fingerprint.equals(capture.optString("previousSha256")))
                        throw new IOException("Recovery kept aside: a newer photo is already saved in this slot");
                    if(!id.equals(capture.optString("taskKey")+"_"+capture.optInt("photoIndex")))
                        throw new IOException("Recovery slot does not match the captured task");
    }
    public synchronized void checkCaptureRecovery(JSONObject capture) throws Exception {
        String taskKey=capture.getString("taskKey"), id=taskKey+"_"+capture.getInt("photoIndex");
        validateCaptureGuard(new JSONObject().put("id",id).put("taskKey",taskKey),capture,get("photos",id));
    }
    public synchronized JSONObject writePhoto(JSONObject metadata, byte[] bytes, boolean onlyMissing) throws Exception {
        return writePhotoGuarded(metadata,bytes,onlyMissing,null);
    }
    public synchronized JSONObject writePhotoGuarded(JSONObject metadata, byte[] bytes, boolean onlyMissing, JSONObject capture) throws Exception {
        String id=metadata.getString("id");
        JSONObject old=get("photos",id);
        if (onlyMissing && old != null) { photoBytes(old); return old; }
        if (!photos.isDirectory() && !photos.mkdirs()) throw new IllegalStateException("Cannot create photo folder");
        File file=new File(photos, UUID.randomUUID().toString()+".bin");
        boolean committed=false;
        try {
            try (FileOutputStream output=new FileOutputStream(file)) { output.write(bytes); output.getFD().sync(); }
            JSONObject row=new JSONObject(metadata.toString());
            row.remove("blob"); row.put("nativeFile",file.getName()); row.put("blobSize",bytes.length); row.put("sha256",digest(bytes));
            SQLiteDatabase db=getWritableDatabase();
            db.beginTransaction();
            try {
                if(capture!=null) {
                    old=get("photos",id);
                    validateCaptureGuard(metadata,capture,old);
                    row.put("captureRecoveryId",capture.getString("captureId"));
                }
                put(db,"photos",id,row); db.setTransactionSuccessful();
            }
            finally { db.endTransaction(); }
            committed=true;
            if (old != null) photoFile(old).delete();
            return row;
        } finally { if (!committed) file.delete(); }
    }
    public synchronized void delete(String store, String id) throws Exception {
        storeName(store);
        JSONObject old=get(store,id);
        getWritableDatabase().delete("records","store=? AND id=?",new String[]{store,id});
        if (store.equals("photos") && old != null) photoFile(old).delete();
    }
    public synchronized JSONObject completeTask(String taskKey, String driverId, JSONObject deliveryData) throws Exception {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            JSONObject task = get("tasks", taskKey);
            if (task == null || !task.optString("driverId").trim().equalsIgnoreCase(driverId.trim()))
                throw new IllegalStateException("Saved task was not found for this driver");
            if (task.optString("status").equals("LOCAL_COMPLETED")) {
                db.setTransactionSuccessful();
                return new JSONObject().put("task", task).put("alreadyCompleted", true);
            }
            String status = task.optString("status", "PENDING");
            if (task.optBoolean("finalized") || task.optBoolean("exported") ||
                !(status.equals("PENDING") || status.equals("CAPTURING") || status.equals("READY")))
                throw new IllegalStateException("This task can no longer be submitted");
            JSONArray rows = list("photos", taskKey);
            if (rows.length() == 0) throw new IllegalStateException("Please take at least 1 photo");
            for (int i = 0; i < rows.length(); i++) {
                JSONObject photo = rows.getJSONObject(i);
                if (photo.getLong("blobSize") <= 0) throw new IllegalStateException("A saved photo is empty");
                photoBytes(photo); // Verify the existing file/hash locally; no Base64 bridge transfer.
                photo.put("submitIntent", true);
                put(db, "photos", photo.getString("id"), photo);
            }
            task.put("status", "LOCAL_COMPLETED").put("deliveryData", deliveryData)
                .put("recoveryBackupPending", true);
            put(db, "tasks", taskKey, task);
            db.setTransactionSuccessful();
            return new JSONObject().put("task", task).put("alreadyCompleted", false);
        } finally { db.endTransaction(); }
    }
    public synchronized void saveTaskDraft(String taskKey, JSONObject deliveryData) throws Exception {
        SQLiteDatabase db = getWritableDatabase();
        db.beginTransaction();
        try {
            JSONObject task = get("tasks", taskKey);
            if (task != null && !task.optBoolean("finalized") && !task.optBoolean("exported")) {
                String status = task.optString("status", "PENDING");
                if (status.equals("PENDING") || status.equals("CAPTURING") || status.equals("READY")) {
                    task.put("deliveryData", deliveryData);
                    put(db, "tasks", taskKey, task);
                }
            }
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }
    public synchronized void markBackupDone(String taskKey) throws Exception {
        JSONObject task = get("tasks", taskKey);
        if (task != null) {
            task.put("recoveryBackupPending", false);
            write("tasks", new JSONArray().put(task), true, false);
        }
    }
    public synchronized void submitPhotos(String taskKey) throws Exception {
        SQLiteDatabase db=getWritableDatabase(); db.beginTransaction();
        try {
            JSONArray rows=list("photos",taskKey);
            for (int i=0;i<rows.length();i++) { JSONObject row=rows.getJSONObject(i); row.put("submitIntent",true); put(db,"photos",row.getString("id"),row); }
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }
    public synchronized void prune(JSONArray keys) throws Exception {
        SQLiteDatabase db=getWritableDatabase(); db.beginTransaction();
        try {
            for (int i=0;i<keys.length();i++) {
                String id=keys.getString(i); JSONObject task=get("tasks",id);
                if (task!=null && task.optString("status","PENDING").equals("PENDING") && list("photos",id).length()==0) db.delete("records","store=? AND id=?",new String[]{"tasks",id});
            }
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
    }
    public synchronized JSONArray cleanupExpiredExports(String driverId, long now) throws Exception {
        JSONArray removed=new JSONArray();
        java.util.ArrayList<File> obsolete=new java.util.ArrayList<>();
        SQLiteDatabase db=getWritableDatabase(); db.beginTransaction();
        try {
            java.text.SimpleDateFormat format=new java.text.SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'",java.util.Locale.US);
            format.setTimeZone(java.util.TimeZone.getTimeZone("UTC")); format.setLenient(false);
            JSONArray tasks=list("tasks",null);
            for(int i=0;i<tasks.length();i++) {
                JSONObject task=tasks.getJSONObject(i);
                if(!task.optString("status").equals("LOCAL_COMPLETED") || !task.optBoolean("exported") ||
                    !task.optString("driverId").trim().equalsIgnoreCase(driverId.trim()))continue;
                JSONObject receipt=task.optJSONObject("offlineExport");
                if(receipt!=null && !receipt.optString("id").isEmpty())continue;
                long start=0;
                try { start=format.parse(task.optString("localExportedAt")).getTime(); } catch(Exception ignored) {}
                String key=task.getString("_key");
                if(start<=0) { task.put("localExportedAt",format.format(new java.util.Date(now)));put(db,"tasks",key,task);continue; }
                if(now-start<30L*86400000L)continue;
                JSONArray photos=list("photos",key);
                for(int p=0;p<photos.length();p++)obsolete.add(photoFile(photos.getJSONObject(p)));
                db.delete("records","store=? AND task_key=?",new String[]{"photos",key});
                db.delete("records","store=? AND id=?",new String[]{"tasks",key});
                removed.put(key);
            }
            db.setTransactionSuccessful();
        } finally { db.endTransaction(); }
        // Remove files only after their metadata transaction has committed.
        for(File file:obsolete)file.delete();
        return removed;
    }
    public synchronized int pendingUploads(String driver) throws Exception {
        int pending=0;
        try(Cursor rows=getReadableDatabase().rawQuery("SELECT data FROM records WHERE store=?",new String[]{"tasks"})) {
            while(rows.moveToNext()) {
                JSONObject task=new JSONObject(rows.getString(0));
                if(!driver.trim().isEmpty() && task.optString("driverId").trim().equalsIgnoreCase(driver.trim()) &&
                   task.optString("status").equals("LOCAL_COMPLETED") && !task.optBoolean("exported")) pending++;
            }
        }
        return pending;
    }
    public synchronized JSONObject stats() throws Exception {
        try (Cursor check=getReadableDatabase().rawQuery("PRAGMA quick_check",null)) {
            if (!check.moveToFirst() || !check.getString(0).equals("ok")) throw new IllegalStateException("Native database integrity check failed");
        }
        long photoSize=0;
        JSONArray rows=list("photos",null);
        for (int i=0;i<rows.length();i++) {
            JSONObject row=rows.getJSONObject(i);
            if (!photoFile(row).isFile() || photoFile(row).length()!=row.getLong("blobSize")) throw new IllegalStateException("A saved photo is missing or incomplete");
            photoSize+=row.getLong("blobSize");
        }
        return new JSONObject().put("tasks",list("tasks",null).length()).put("photos",rows.length())
            .put("usage",context.getDatabasePath("driver-native.sqlite").length()+photoSize)
            .put("freeBytes",context.getFilesDir().getUsableSpace()).put("backend","Android SQLite and app files");
    }
    public synchronized void resetMigration() throws Exception {
        JSONObject marker=get("meta","migration-v1");
        if(marker!=null && marker.optBoolean("complete")) throw new IllegalStateException("Native storage is already active");
        getWritableDatabase().delete("records",null,null);
        File[] staged=photos.listFiles();
        if(staged!=null) for(File file:staged) if(file.getName().matches("[a-f0-9-]+\\.bin")) file.delete();
    }
}
