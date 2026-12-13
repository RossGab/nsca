import assert from 'node:assert/strict';
import {createCaptureRecovery} from './capture-recovery.mjs';
let rows=[{captureId:'one',driverId:'driver',phase:'confirmed'},{captureId:'other',driverId:'different',phase:'confirmed'}];
let calls=0,rendered=0,busy=false,notices=0,reviewed=0;let resolve;
const camera={pendingCaptures:async()=>({captures:rows}),recoverCapture:async()=>{calls++;if(resolve)await new Promise(done=>resolve=done);return {status:'recovered'}}};
const recovery=createCaptureRecovery({camera,driverId:()=> 'driver',isBusy:()=>busy,onRecovered:async()=>rendered++,onUnconfirmed:()=>reviewed++,notify:()=>notices++});
assert.equal(await recovery.run({startup:true}),true);assert.equal(calls,1);assert.equal(rendered,0);
await recovery.run();assert.equal(rendered,1);
busy=true;await recovery.run();assert.equal(calls,2);busy=false;
resolve=true;const first=recovery.run();const duplicate=recovery.run();assert.equal(first,duplicate);await Promise.resolve();resolve();await first;resolve=null;assert.equal(calls,3);
rows=[{captureId:'pending',driverId:'driver',phase:'capturing',fileBytes:42}];await recovery.run();assert.equal(calls,3);assert.equal(reviewed,1);
rows=[{captureId:'conflict',driverId:'driver',phase:'confirmed'}];camera.recoverCapture=async()=>({status:'kept'});await recovery.run();await recovery.run();assert.equal(notices,1);
camera.pendingCaptures=async()=>{throw Error('storage unavailable')};await recovery.run();assert.equal(notices,2);
console.log('PASS: restart recovery serializes work, separates drivers, retains failed inputs, avoids duplicate notices, and requires review for unconfirmed photos.');

// Diagnostics export is local, contains no image payload, and is blocked while capturing.
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const builder=readFileSync(new URL('./prepare-web.mjs',import.meta.url),'utf8');
const a=builder.indexOf('async function exportDriverDiagnostics()');
const exported=builder.slice(a,builder.indexOf('\n`;',a));
let saved=null;
const ctx={PHOTO_CAPTURE_STARTING:false,PHOTO_CAPTURE_BUSY:false,CURRENT_TASK:null,VERSION:'APK test',Blob,
 storageDiagnostic:{flush(){},events:()=>[{event:'camera_launched'}]},nativeCameraRecovery:{diagnostics:async()=>({recentProcessExits:[{reason:3}]})},
 window:{DriverAppHealthSnapshot:{storageError:'Health check timed out'}},saveNativeFile:async(blob,name)=>{saved={data:JSON.parse(await blob.text()),name}},alert(){}};
vm.createContext(ctx);vm.runInContext(exported,ctx);await ctx.exportDriverDiagnostics();
assert.equal(saved.data.version,'APK test');assert.equal(saved.data.native.recentProcessExits[0].reason,3);
assert.ok(saved.name.startsWith('driver-diagnostics-'));assert.equal(saved.data.photos,undefined);
assert.equal(saved.data.appHealth.storageError,'Health check timed out');assert.equal(ctx.window.DriverExportDiagnostics,ctx.exportDriverDiagnostics);
saved=null;ctx.PHOTO_CAPTURE_STARTING=true;await ctx.exportDriverDiagnostics();assert.equal(saved,null);
console.log('PASS: diagnostic report export is local and bounded to events/device information, without photos.');
