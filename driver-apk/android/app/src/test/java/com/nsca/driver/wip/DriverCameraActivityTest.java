package com.nsca.driver.wip;

import android.util.Size;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import org.junit.Test;
import org.junit.runner.RunWith;
import org.robolectric.RobolectricTestRunner;
import org.robolectric.annotation.Config;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import static org.junit.Assert.*;

@RunWith(RobolectricTestRunner.class)
@Config(sdk=28)
public class DriverCameraActivityTest {
    @Test public void oversizedCameraOutputsAreNeverSelected() {
        ResolutionSelector selector=DriverCameraActivity.resolution(1600,1200);
        List<Size> bounded=selector.getResolutionFilter().filter(Arrays.asList(
            new Size(8000,6000),new Size(4000,3000),new Size(1600,1200),new Size(640,480)),0);
        assertEquals(Arrays.asList(new Size(1600,1200),new Size(640,480)),bounded);
        assertTrue(selector.getResolutionFilter().filter(Collections.singletonList(new Size(4000,3000)),0).isEmpty());
    }
}
