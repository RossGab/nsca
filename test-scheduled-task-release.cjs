const assert=require('node:assert/strict');
const {philippineDate,canRelease,releaseDueTasks,releaseChangedTask}=require('./functions/scheduled-task-release');
const task={workStatus:'scheduled',availableOn:'2026-12-19',status:'PENDING'};
assert.equal(philippineDate(new Date('2026-12-18T15:59:59Z')),'2026-12-18');
assert.equal(philippineDate(new Date('2026-12-18T16:00:00Z')),'2026-12-19');
assert(!canRelease(task,'2026-12-18'));assert(canRelease(task,'2026-12-19'));assert(canRelease(task,'2026-12-20'));
for(const change of [{deleted:true},{status:'COMPLETED'},{finalized:true},{workStatus:'pending'},{availableOn:''}]) assert(!canRelease({...task,...change},'2026-12-19'));
async function test(){
 const changes=[];const page={empty:false,size:2,docs:[task,{...task,deleted:true}].map((data,id)=>({id,ref:{id},updateTime:'revision',data:()=>data}))};
 const q={where:()=>q,orderBy:()=>q,limit:()=>q,get:async()=>page};
 const writer={onWriteError:()=>{},update:async(...args)=>{changes.push(args);},close:async()=>{}};
 assert.equal(await releaseDueTasks({collection:()=>q,bulkWriter:()=>writer},()=>123,new Date('2026-12-18T16:00:00Z')),1);
 assert.equal(changes[0][1].workStatus,'fordownload');assert.equal(changes[0][2].lastUpdateTime,'revision');
 const instant=[];let latest={...task};let transactions=0;
 const snapshot={ref:{id:'one'},data:()=>task};
 const db={runTransaction:async fn=>{transactions++;return fn({get:async()=>({exists:true,data:()=>latest}),update:(ref,value)=>{instant.push(value);latest={...latest,...value};}});}};
 const due=new Date('2026-12-18T16:00:00Z');
 assert.equal(await releaseChangedTask(db,snapshot,()=>123,new Date('2026-12-18T15:59:59Z')),false);
 assert.equal(transactions,0); // Future work stays held without a database read.
 assert.equal(await releaseChangedTask(db,snapshot,()=>123,due),true);
 assert.equal(instant[0].workStatus,'fordownload');
 assert.equal(await releaseChangedTask(db,snapshot,()=>123,due),false); // Duplicate event.
 latest={...task,deleted:true};assert.equal(await releaseChangedTask(db,snapshot,()=>123,due),false);
 latest={...task,status:'COMPLETED'};assert.equal(await releaseChangedTask(db,snapshot,()=>123,due),false);
 assert.equal(instant.length,1);
 console.log('PASS: Philippine midnight, future/overdue dates, deleted/completed/finalized exclusions and guarded server writes.');
}test().catch(error=>{console.error(error);process.exitCode=1;});
