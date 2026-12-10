package com.nsca.driver.wip;

import android.content.Context;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.RuntimeEnvironment;
import org.robolectric.annotation.Config;
import java.io.*;
import java.util.UUID;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class) @Config(sdk=28)
public class DeviceAccessHealthTest {
    @Test public void writeProbePreservesExistingFilesAndRemovesOnlyItsTestFile() throws Exception {
        Context context=RuntimeEnvironment.getApplication();
        File folder=new File(context.getCacheDir(),"health-test-"+UUID.randomUUID());
        assertTrue(folder.mkdir());
        File existing=new File(folder,"existing-photo.bin");
        try {
            try(FileOutputStream out=new FileOutputStream(existing)) {out.write(42);}
            DeviceAccessHealth.probe(folder);
            assertArrayEquals(new String[]{"existing-photo.bin"},folder.list());
            try(FileInputStream in=new FileInputStream(existing)) {assertEquals(42,in.read());}
            assertThrows(IOException.class,()->DeviceAccessHealth.probe(existing));
            assertTrue(existing.isFile());
        } finally {existing.delete();folder.delete();}
    }
    @Test public void folderResultsAndLatestExternalOutcomeAreReported() throws Exception {
        Context context=RuntimeEnvironment.getApplication();
        DeviceAccessHealth.record(context,"gallery",false);
        assertFalse(DeviceAccessHealth.folders(context).getJSONObject("external").getJSONObject("gallery").getBoolean("success"));
        DeviceAccessHealth.record(context,"gallery",true);
        var report=DeviceAccessHealth.folders(context);
        assertTrue(report.getJSONObject("external").getJSONObject("gallery").getBoolean("success"));
        var folders=report.getJSONObject("privateFolders");
        for(String key:new String[]{"appData","taskPhotos","cameraRecovery","temporaryPhotos","privateBackups"}) assertTrue(key,folders.getBoolean(key));
    }
}
