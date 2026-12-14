package com.nsca.driver.wip;

import com.google.common.util.concurrent.ListenableFuture;
import java.util.concurrent.Executor;

/** A failed/unsupported light never changes the capture pipeline. */
final class CameraLightController {
    interface Backend { boolean available();ListenableFuture<Void> enable(boolean value); }
    interface Listener { void changed(boolean available,boolean enabled,boolean changing); }
    private final Backend backend;private final Executor executor;private final Listener listener;private final Runnable failure;
    private boolean available,on,changing,closed;private int generation;
    CameraLightController(Backend backend,Executor executor,Listener listener,Runnable failure) {
        this.backend=backend;this.executor=executor;this.listener=listener;this.failure=failure;
        try {available=backend.available();}catch(Exception ignored){available=false;}
        publish();
    }
    boolean changing(){return changing;}
    private void publish(){listener.changed(available&&!closed,on,changing);}
    void toggle() {
        if(closed||!available||changing)return;
        boolean target=!on;changing=true;final int token=++generation;publish();
        try {
            ListenableFuture<Void> request=backend.enable(target);
            request.addListener(()->{
                if(closed||token!=generation)return;
                try {request.get();on=target;}
                catch(Exception error){failure.run();}
                finally {changing=false;publish();}
            },executor);
        }catch(Exception error){changing=false;failure.run();publish();}
    }
    void off() {
        ++generation;on=false;changing=false;
        if(available&&!closed)try {backend.enable(false);}catch(Exception ignored){}
        publish();
    }
    void close(){off();closed=true;publish();}
}
