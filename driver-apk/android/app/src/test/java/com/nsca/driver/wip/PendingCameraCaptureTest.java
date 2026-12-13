package com.nsca.driver.wip;
import android.content.Context;
import org.json.*;
import org.junit.*;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import java.io.*;
import static org.junit.Assert.*;
@RunWith(RobolectricTestRunner.class) @Config(sdk=28)
public class PendingCameraCaptureTest {
    Context context; PendingCameraCapture journal;
    @Before public void setup() throws Exception {
        context=RuntimeEnvironment.getApplication(); journal=new PendingCameraCapture(context);
        JSONArray rows=journal.list();for(int i=0;i<rows.length();i++) journal.remove(rows.getJSONObject(i).getString("captureId"));
    }
    @After public void cleanup() throws Exception { setup(); }
    private JSONObject start() throws Exception {
        return journal.create(new JSONObject().put("taskKey","one").put("photoIndex",1).put("driverId","driver")
          .put("previousSha256","").put("gps",new JSONObject().put("latitude",14).put("longitude",121))
          .put("takenAt","2026-11-30T00:00:00.000Z"));
    }
    @Test public void photoAndConfirmationSurviveJournalRecreation() throws Exception {
        JSONObject pending=start();String id=pending.getString("captureId");
        try(FileOutputStream output=new FileOutputStream(pending.getString("path"))) { output.write(new byte[]{1,2,3}); }
        journal.result(id,true);
        PendingCameraCapture reopened=new PendingCameraCapture(context);
        assertEquals("confirmed",reopened.get(id).getString("phase"));
        assertEquals(3,reopened.list().getJSONObject(0).getLong("fileBytes"));
        assertEquals("one",reopened.get(id).getString("taskKey"));
        assertTrue(new File(pending.getString("path")).exists());
    }
    @Test public void unconfirmedInputIsRetainedAndCancellationRemovesOnlyItsInput() throws Exception {
        JSONObject first=start(),second=start();
        journal.result(second.getString("captureId"),false);
        assertEquals("capturing",journal.get(first.getString("captureId")).getString("phase"));
        assertTrue(new File(first.getString("path")).exists());
        assertFalse(new File(second.getString("path")).exists());
        assertEquals(1,journal.list().length());
    }
    @Test public void rejectsPathTraversal() throws Exception {
        try { journal.get("../driver-native.sqlite");fail(); } catch(IOException expected) {}
    }
    @Test public void diagnosticDetailsSurviveExportAndJournalRecreation() throws Exception {
        journal.record("in_app_camera_configuration_failed","example",
            CameraStartup.errorDetails("compact",new IllegalArgumentException("Unsupported size")));
        JSONArray events=new PendingCameraCapture(context).events();
        JSONObject last=events.getJSONObject(events.length()-1);
        assertEquals("compact",last.getJSONObject("details").getString("attempt"));
        assertTrue(last.getJSONObject("details").getString("error0").contains("Unsupported size"));
    }

    private JSONObject proof(JSONObject row) throws Exception {
        return new JSONObject().put("key","verified-sync-capture:"+row.getString("captureId"))
            .put("captureId",row.getString("captureId")).put("taskKey",row.getString("taskKey"))
            .put("driverId","driver").put("reason","verified_sync").put("verifiedAt",System.currentTimeMillis());
    }
    @Test public void syncedCleanupRequiresProofAndAbsentTask() throws Exception {
        JSONObject row=start();String id=row.getString("captureId");File file=new File(row.getString("path"));
        try(NativeDriverStore store=new NativeDriverStore(context)) {
            try {journal.cleanupSyncedCapture(store,id,"driver");fail();}catch(IOException expected){}assertTrue(file.exists());
            store.write("meta",new JSONArray().put(proof(row)),false,false);
            store.write("tasks",new JSONArray().put(new JSONObject().put("_key","one").put("driverId","driver").put("status","LOCAL_COMPLETED")),false,false);
            try {journal.cleanupSyncedCapture(store,id,"driver");fail();}catch(IOException expected){}assertTrue(file.exists());
            store.delete("tasks","one");
            assertTrue(journal.cleanupSyncedCapture(store,id,"driver"));assertFalse(file.exists());
            assertNull(store.get("meta","verified-sync-capture:"+id));
            assertFalse(journal.cleanupSyncedCapture(store,id,"driver"));
        }
    }
    @Test public void syncedCleanupRejectsWrongOwnerAndOlderReceiptAndKeepsOtherPhotos() throws Exception {
        JSONObject row=start(),other=start();String id=row.getString("captureId");File file=new File(row.getString("path"));
        try(NativeDriverStore store=new NativeDriverStore(context)) {
            store.write("meta",new JSONArray().put(proof(row)),false,false);
            try {journal.cleanupSyncedCapture(store,id,"another-driver");fail();}catch(IOException expected){}assertTrue(file.exists());
            store.write("meta",new JSONArray().put(proof(row).put("verifiedAt",0)),false,false);
            try {journal.cleanupSyncedCapture(store,id,"driver");fail();}catch(IOException expected){}assertTrue(file.exists());
            store.write("meta",new JSONArray().put(proof(row)),false,false);
            assertTrue(journal.cleanupSyncedCapture(store,id,"driver"));
            assertTrue(new File(other.getString("path")).exists());
        }
    }
}
