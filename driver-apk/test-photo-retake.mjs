import assert from 'node:assert/strict';
import {installDriverPhotoRetake} from './photo-retake.mjs';
globalThis.window={};let task={status:'READY'},busy=false,reads=0,launches=0,alerts=0;
let resolveRead;
installDriverPhotoRetake({getTask:async()=>{reads++;return resolveRead ? new Promise(resolve=>resolveRead=resolve) : task},isBusy:()=>busy,resolveStatus:task=>task.status,startPhoto:async(index,key)=>{assert.equal(index,1);assert.equal(key,'task');launches++},notify:()=>alerts++});
await window.retakeDriverPhoto(1,'task');assert.equal(reads,1);assert.equal(launches,1);
resolveRead=true;const pending=window.retakeDriverPhoto(1,'task');await window.retakeDriverPhoto(1,'task');assert.equal(reads,2);resolveRead(task);await pending;resolveRead=null;assert.equal(launches,2);
for(const protectedTask of [{status:'LOCAL_COMPLETED'},{status:'COMPLETED'},{status:'READY',finalized:true},{status:'READY',exported:true},{status:'READY',deleted:true},null]){task=protectedTask;await window.retakeDriverPhoto(1,'task')}
assert.equal(launches,2);assert.equal(alerts,6);
busy=true;await window.retakeDriverPhoto(1,'task');assert.equal(launches,2);busy=false;
task={status:'READY'};resolveRead=true;const duringSync=window.retakeDriverPhoto(1,'task');busy=true;resolveRead(task);await duringSync;assert.equal(launches,2);busy=false;resolveRead=null;
await window.retakeDriverPhoto(1,'task');assert.equal(launches,3);
console.log('PASS: APK retake validates one task, rejects double taps and protected tasks, rechecks busy state, and unlocks for retry.');
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const html=readFileSync(new URL('../driver-wip.html',import.meta.url),'utf8');
const processSource=html.slice(html.indexOf('async function processCapturedPhoto('),html.indexOf('  window.submitTask =',html.indexOf('async function processCapturedPhoto(')));
for(const mode of ['cancel','failure','success']){
 const original={id:'task_1',blob:'original'};const other={id:'task_2',blob:'other'};
 const photos=new Map([['task_1',original],['task_2',other]]);const revoked=[];
 const f={CURRENT_TASK:'task',CURRENT_PHOTO_INDEX:1,PHOTO_CAPTURE_BUSY:false,ACTIVE_CAPTURE_TASK:null,
 PHOTO_BUFFER:{task:{1:{previewURL:'old-url'}}},storageDiagnostic:{record(){},flush(){}},
 LAST_KNOWN_GPS:{latitude:14,longitude:121},setPhotoProgress(){},clearCaptureRecovery(){},
 compressImage:async()=>({size:10}),URL:{createObjectURL:()=> 'new-url',revokeObjectURL:url=>revoked.push(url)},
 savePhotoToDB:async row=>{if(mode==='failure')throw Error('disk full');photos.set(row.id,row)},
 setTimeout:fn=>fn(),checkStorageQuota(){},cameraInput:{value:''},applyFiltersOnly(){},requestAnimationFrame(){},window:{},console:{error(){}},alert(){}};
 vm.createContext(f);vm.runInContext(processSource,f);
 await f.processCapturedPhoto(mode==='cancel'?null:{size:100,type:'image/jpeg'});
 assert.equal(photos.get('task_2'),other);assert.equal(photos.size,2);
 if(mode==='success'){assert.notEqual(photos.get('task_1'),original);assert.equal(f.PHOTO_BUFFER.task[1].previewURL,'new-url');assert.ok(revoked.includes('old-url'))}
 else {assert.equal(photos.get('task_1'),original);assert.equal(f.PHOTO_BUFFER.task[1].previewURL,'old-url');assert.ok(!revoked.includes('old-url'))}
}
console.log('PASS: actual capture handler preserves original on cancel/save failure and replaces only the selected slot after success.');
