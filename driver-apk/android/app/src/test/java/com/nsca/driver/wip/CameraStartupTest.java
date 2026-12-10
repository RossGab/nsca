package com.nsca.driver.wip;

import android.util.Size;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import java.util.*;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class) @Config(sdk=28)
public class CameraStartupTest {
    @Test public void usesNextConfigurationAndStopsAfterSuccess() throws Exception {
        List<String> failed=new ArrayList<>(); List<Integer> tried=new ArrayList<>();
        String result=CameraStartup.tryConfigurations(index->{
            tried.add(index);
            if(index==0) throw new IllegalArgumentException("Unsupported combination");
            return "ready";
        },(mode,error)->failed.add(mode));
        assertEquals("ready",result);
        assertEquals(Arrays.asList(0,1),tried);
        assertEquals(Collections.singletonList("standard"),failed);
    }
    @Test public void allFailuresStopAfterThreeAttemptsAndPreserveError() {
        Exception failure=new IllegalStateException("Camera busy"); List<String> failed=new ArrayList<>();
        try {
            CameraStartup.tryConfigurations(index->{ throw failure; },(mode,error)->failed.add(mode));
            fail();
        } catch(Exception actual) { assertSame(failure,actual); }
        assertEquals(Arrays.asList("standard","compact","wide"),failed);
    }
    @Test public void everySelectorKeepsMemoryBoundAndAllowsBothSizeDirections() {
        for(boolean wide:new boolean[]{false,true}) {
            var selector=CameraStartup.resolution(1280,960,wide);
            assertEquals(ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER,
                selector.getResolutionStrategy().getFallbackRule());
            assertEquals(Arrays.asList(new Size(1920,1080),new Size(640,480)),
                selector.getResolutionFilter().filter(Arrays.asList(new Size(4000,3000),
                    new Size(1920,1080),new Size(640,480)),0));
        }
    }
    @Test public void diagnosticsIncludeWrappedCauseAndBoundLongMessages() throws Exception {
        String large=String.join("",Collections.nCopies(2000,"x"));
        var details=CameraStartup.errorDetails("compact",new java.util.concurrent.ExecutionException(
            new IllegalArgumentException(large)));
        assertEquals("compact",details.getString("attempt"));
        assertTrue(details.getString("error1").startsWith("java.lang.IllegalArgumentException:"));
        assertTrue(details.getString("error1").length()<700);
    }
}
