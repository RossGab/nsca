const assert=require('node:assert/strict');
const {philippineDate,canRelease,releaseDueTasks}=require('./functions/scheduled-task-release');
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
 console.log('PASS: Philippine midnight, future/overdue dates, deleted/completed/finalized exclusions and guarded server writes.');
}test().catch(error=>{console.error(error);process.exitCode=1;});
