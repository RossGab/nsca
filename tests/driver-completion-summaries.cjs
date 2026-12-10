const assert=require('node:assert/strict');
const {project,reconcile,reconcileBatch,GROUPS,LEDGER,emptyCounts,range}=require('../functions/driver-completion-summaries');
class FakeDB {
  constructor() {this.rows=new Map();this.writes=0;}
  collection(name) {return {doc:id=>({path:name+'/'+id})};}
  snapshot(ref) {return {exists:this.rows.has(ref.path),data:()=>structuredClone(this.rows.get(ref.path))};}
  async runTransaction(operation) {
    const writes=[];let writing=false;
    const tx={getAll:async(...refs)=>{assert(!writing,'All transaction reads precede writes');return refs.map(ref=>this.snapshot(ref));},
      set:(ref,value)=>{writing=true;writes.push([ref.path,structuredClone(value)]);},delete:ref=>{writing=true;writes.push([ref.path,null]);}};
    const result=await operation(tx);
    for(const [path,value] of writes) {this.writes++;if(value===null)this.rows.delete(path);else this.rows.set(path,value);}
    return result;
  }
  source(id,value) {if(value===null)this.rows.delete('TASK/'+id);else this.rows.set('TASK/'+id,structuredClone(value));}
  totals() {
    const totals=emptyCounts();
    for(const [key,value] of this.rows) if(key.startsWith(GROUPS+'/')) {
      assert.equal(value.good+value.acceptable+value.late+value.unknown,value.all);
      for(const field of Object.keys(totals)) {assert(value[field]>=0);totals[field]+=value[field];}
    }
    return totals;
  }
}
(async()=> {
  const db=new FakeDB(),base={assignedDate:'2026-12-01',driverId:'driver1',ba:'BA1',jobType:'NOD',status:'COMPLETED',completedAt:'2026-12-03T12:00:00Z'};
  db.source('one',base);assert(await reconcile(db,'one'));assert.equal(db.totals().good,1);
  const writes=db.writes;assert.equal(await reconcile(db,'one'),false);assert.equal(db.writes,writes,'Duplicate deliveries must not write or count again');
  db.source('one',{...base,correctedCompletedAt:{seconds:Date.parse('2026-12-05T00:00:00Z')/1000}});
  await reconcile(db,'one');assert.equal(db.totals().good,0);assert.equal(db.totals().late,1);
  // A delayed event must reconcile the current document, not apply its stale before/after delta.
  db.source('one',{...base,driverId:'driver2',assignedDate:'2026-12-02',ba:'BA2',jobType:'BILLING'});
  await reconcile(db,'one');await reconcile(db,'one');assert.equal(db.totals().all,1);
  const contribution=db.rows.get(LEDGER+'/one');assert.equal(contribution.driverId,'DRIVER2');assert.equal(contribution.date,'2026-12-02');assert.equal(contribution.ba,'BA2');
  db.source('one',{...base,status:'PENDING',workStatus:'fordownload'});await reconcile(db,'one');assert.equal(db.totals().all,0);assert(!db.rows.has(LEDGER+'/one'));
  db.source('one',{...base,completedAt:null});await reconcile(db,'one');assert.equal(db.totals().unknown,1);
  db.source('one',{...base,deleted:true});await reconcile(db,'one');assert.equal(db.totals().all,0);
  db.source('one',base);await reconcile(db,'one');db.source('one',null);await reconcile(db,'one');assert.equal(db.totals().all,0);
  db.source('one',{...base,customerName:'New customer'});await reconcile(db,'one');const group=db.rows.get(LEDGER+'/one').groupId;
  db.source('one',{...base,customerName:'Updated customer',meterNumber:'00123',meter_number:'WRONG'});await reconcile(db,'one');
  assert.equal(db.rows.get(LEDGER+'/one').groupId,group);assert.equal(db.rows.get(LEDGER+'/one').meterNumber,'00123');assert.equal(db.totals().all,1);
  for(const [date,expected] of [['2026-12-01T00:00:00Z','good'],['2026-12-03T16:00:00Z','acceptable'],['2026-12-05T00:00:00Z','late'],['2026-12-10T00:00:00Z','late'],['2026-11-30T00:00:00Z','unknown']]) assert.equal(project('x',{...base,completedAt:date}).category,expected);
  assert.equal(project('x',{...base,assignedDate:'2026-02-30'}),null);
  assert.equal(project('x',{...base,status:'PENDING',workStatus:'completed'}).category,'good');
  assert.equal(project('x',{...base,driverId:'',agentId:'Fallback'}).driverId,'FALLBACK');
  assert.equal(range('2026-11-11','2026-12-10').length,30);
  assert.throws(()=>range('2026-02-30','2026-03-01'));
  const batchDB=new FakeDB(),ids=Array.from({length:50},(_,i)=>'batch'+i);
  for(const id of ids) batchDB.source(id,base);
  assert.equal(await reconcileBatch(batchDB,ids),50);assert.equal(batchDB.totals().all,50);
  assert.equal(batchDB.writes,51,'One group write per batch, plus one ledger per eligible task');
  assert.equal(await reconcileBatch(batchDB,ids),0);assert.equal(batchDB.writes,51);
  for(const id of ids.slice(0,25)) batchDB.source(id,{...base,driverId:'NEW',completedAt:'2026-12-05T00:00:00Z'});
  await reconcileBatch(batchDB,ids);assert.equal(batchDB.totals().all,50);assert.equal(batchDB.totals().late,25);
  const wideDB=new FakeDB(),wideIds=Array.from({length:400},(_,i)=>'wide'+i);
  wideIds.forEach((id,index)=>wideDB.source(id,{...base,driverId:'driver-'+index}));
  await assert.rejects(reconcileBatch(wideDB,wideIds),error=>error.code==='SUMMARY_BATCH_TOO_LARGE');
  assert.equal(wideDB.writes,0,'Oversized batches cannot partially write');
  await reconcileBatch(wideDB,wideIds.slice(0,200));await reconcileBatch(wideDB,wideIds.slice(200));
  assert.equal(wideDB.totals().all,400);
  console.log('PASS: retry idempotence, transaction read ordering, current-state reconciliation, corrections, transfers, BA/job/date changes, reopening, soft/hard deletion, missing dates, canonical meters and Philippine day boundaries.');
})().catch(error=>{console.error(error);process.exitCode=1;});
