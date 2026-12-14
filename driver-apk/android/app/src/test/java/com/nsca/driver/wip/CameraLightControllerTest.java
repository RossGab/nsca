package com.nsca.driver.wip;

import static org.junit.Assert.*;
import org.junit.Test;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.common.util.concurrent.SettableFuture;
import java.util.ArrayList;
import java.util.List;

public class CameraLightControllerTest {
    static class Fake implements CameraLightController.Backend {
        boolean supported=true;
        List<Boolean> calls=new ArrayList<>();
        List<SettableFuture<Void>> requests=new ArrayList<>();
        public boolean available(){return supported;}
        public ListenableFuture<Void> enable(boolean value){
            calls.add(value);SettableFuture<Void> f=SettableFuture.create();requests.add(f);return f;
        }
    }
    static class State implements CameraLightController.Listener {
        boolean available,on,busy;int failures;
        public void changed(boolean a,boolean o,boolean b){available=a;on=o;busy=b;}
    }
    CameraLightController make(Fake f,State s){return new CameraLightController(f,Runnable::run,s,()->s.failures++);}
    @Test public void togglesAndIgnoresRapidTaps(){
        Fake f=new Fake();State s=new State();CameraLightController c=make(f,s);
        c.toggle();c.toggle();assertEquals(1,f.calls.size());assertTrue(s.busy);
        f.requests.get(0).set(null);assertTrue(s.on);assertFalse(s.busy);
        c.toggle();assertFalse(f.calls.get(1));f.requests.get(1).set(null);assertFalse(s.on);
    }
    @Test public void unsupportedCameraNeverRequestsLight(){
        Fake f=new Fake();f.supported=false;State s=new State();CameraLightController c=make(f,s);
        c.toggle();c.close();assertTrue(f.calls.isEmpty());assertFalse(s.available);
    }
    @Test public void failedLightCanBeRetried(){
        Fake f=new Fake();State s=new State();CameraLightController c=make(f,s);
        c.toggle();f.requests.get(0).setException(new IllegalStateException());
        assertEquals(1,s.failures);assertFalse(s.busy);assertFalse(s.on);
        c.toggle();f.requests.get(1).set(null);assertTrue(s.on);
    }
    @Test public void exitIgnoresLateEnableCompletion(){
        Fake f=new Fake();State s=new State();CameraLightController c=make(f,s);
        c.toggle();c.close();assertFalse(f.calls.get(1));
        f.requests.get(0).set(null);assertFalse(s.on);assertFalse(s.busy);assertFalse(s.available);
        c.toggle();assertEquals(2,f.calls.size());
    }
}
