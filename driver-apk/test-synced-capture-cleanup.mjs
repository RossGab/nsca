import assert from 'node:assert/strict';
import {createSyncedCaptureCleanup,verifiedCaptureProof} from './synced-capture-cleanup.mjs';
import {createCaptureRecovery} from './capture-recovery.mjs';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
const row={captureId:'capture',taskKey:'TASK_ONE',driverId:'DRIVER',photoIndex:2,phase:'confirmed',takenAt:'2026-12-10T14:30:25.699Z',gps:null};
let rows=[row],task={driverId:'DRIVER'},meta=new Map(),removed=0,remote=0,clock=Date.parse('2026-12-13T08:00:00Z');
const camera={pendingCaptures:async()=>({captures:rows}),cleanupSyncedCapture:async()=>{removed++;rows=[];return{status:'removed'};}};
const storage={request:async options=>{
 if(options.operation==='get')return{row:options.store==='tasks'?task:meta.get(options.id)||null};
 assert.equal(options.operation,'write');assert.equal(options.store,'meta');for(const entry of options.rows)meta.set(entry.key,entry);return{};
}};
const common={camera,storage,driverId:()=> 'DRIVER',now:()=>clock};
let cleanup=createSyncedCaptureCleanup(common);
await cleanup.prepare('TASK_ONE');assert.equal(meta.size,1);assert.equal(await cleanup.cleanup(row),false);assert.equal(removed,0);
task=null;assert.equal(await cleanup.cleanup(row),true);assert.equal(removed,1);
rows=[row];meta.clear();cleanup=createSyncedCaptureCleanup({...common,events:()=>[{at:'2026-12-10T14:31:16.823Z',event:'task_deleted',details:{taskId:'TASK_ONE',reason:'verified_sync'}}],verifyRemote:async()=>{remote++;return null;}});
assert.equal(await cleanup.cleanup(row),true);assert.equal(remote,0,'Existing verified sync history needs no new server read');
rows=[row];meta.clear();cleanup=createSyncedCaptureCleanup({...common,events:()=>[{at:'2026-12-10T14:31:16.823Z',event:'task_deleted',details:{taskId:'TASK_ONE',reason:'server_deleted_at_download'}}]});
assert.equal(await cleanup.cleanup(row),false);assert.equal(rows.length,1);
cleanup=createSyncedCaptureCleanup({...common,verifyRemote:async()=>clock-100});assert.equal(await cleanup.cleanup(row),true);
rows=[row];meta.clear();cleanup=createSyncedCaptureCleanup({...common,verifyRemote:async()=>{throw Error('offline')}});assert.equal(await cleanup.cleanup(row),false);assert.equal(rows.length,1);
const good={captureId:row.captureId,taskKey:row.taskKey,driverId:'DRIVER',reason:'verified_sync',verifiedAt:clock};
for(const bad of [{...good,driverId:'OTHER'},{...good,taskKey:'OTHER'},{...good,verifiedAt:0},{...good,verifiedAt:clock+1},{...good,reason:'exported'}])assert.equal(verifiedCaptureProof(row,bad,'DRIVER',clock),false);
let state;
const controller=createCaptureRecovery({camera:{pendingCaptures:async()=>({captures:[row]}),recoverCapture:async()=>{throw Error('Must not reapply an obsolete photo');}},driverId:()=> 'DRIVER',isBusy:()=>false,cleanupVerified:async()=>true,onRecovered:async()=>{},onState:value=>state=value,notify:()=>{throw Error('Must not show an obsolete warning');}});
await controller.run();assert.equal(state.remaining,0);
// Exercise the actual generated server verification function.
const builder=readFileSync(new URL('./prepare-web.mjs',import.meta.url),'utf8');const start=builder.indexOf('async function verifyOldSyncedCapture(row)');const end=builder.indexOf('function retainedPhotoNotices()',start);
let serverTask={status:'COMPLETED',workStatus:'completed',completedBy:'DRIVER',completedAt:'2026-12-10T14:31:16.823Z',photo2Url:'https://example/photo2',photo2TakenAt:'2026-12-10T14:30:58.016Z'},cached=false;
const ctx={navigator:{onLine:true},setTimeout,clearTimeout,storageDiagnostic:{record:()=>{}},fsDoc:()=>null,firestore:{},getDocFromServer:async()=>({exists:()=>true,metadata:{fromCache:cached},data:()=>serverTask})};
vm.createContext(ctx);vm.runInContext(builder.slice(start,end),ctx);assert.equal(await ctx.verifyOldSyncedCapture(row),Date.parse(serverTask.completedAt));
for(const changes of [{status:'PENDING'},{completedBy:'OTHER'},{photo2Url:''},{photo2TakenAt:'2026-12-01T00:00:00Z'},{deleted:true}]){const old=serverTask;serverTask={...old,...changes};assert.equal(await ctx.verifyOldSyncedCapture(row),null);serverTask=old;}
cached=true;assert.equal(await ctx.verifyOldSyncedCapture(row),null);cached=false;ctx.navigator.onLine=false;assert.equal(await ctx.verifyOldSyncedCapture(row),null);
console.log('PASS: durable sync receipts, historical verified sync, no removal for active/unsynced/wrong-owner/newer photos, server-only fallback and cleared recovery state.');
