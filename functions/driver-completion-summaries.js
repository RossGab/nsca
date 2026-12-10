'use strict';
const crypto=require('node:crypto');
const rules=require('./completion-rules');
const GROUPS='driverDailyCompletionSummaries',LEDGER='driverCompletionContributions',META='driverCompletionSummaryCoverage';
const categories=['good','acceptable','late','unknown'];
const SOURCE_FIELDS=['assignedDate','driverId','agentId','BA','ba','JOBTYPE','jobType','status','workStatus','deleted',
  'correctedCompletedAt','completedAt','CUSTOMERNAME','customerName','ADDRESS','address','meterNumber','METERNUMBER','ACCOUNTNUMBER','accountNumber'];
const upper=value=>String(value||'').trim().toUpperCase();
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
function project(id,task) {
  if(!task || task.deleted===true || !rules.dateKey(task.assignedDate)) return null;
  if(upper(task.status)!=='COMPLETED' && upper(task.workStatus)!=='COMPLETED') return null;
  const driverId=upper(task.driverId||task.agentId)||'UNASSIGNED',ba=upper(task.BA||task.ba),jobType=upper(task.JOBTYPE||task.jobType);
  const date=task.assignedDate,groupId=hash(JSON.stringify([date,driverId,ba,jobType]));
  return {schema:1,taskId:id,groupId,date,driverId,ba,jobType,...rules.rating(task),
    customer:String(task.CUSTOMERNAME||task.customerName||''),address:String(task.ADDRESS||task.address||''),
    meterNumber:String(task.meterNumber??task.METERNUMBER??''),accountNumber:String(task.ACCOUNTNUMBER||task.accountNumber||'')};
}
function same(a,b) {const stable=value=>value ? JSON.stringify(value,Object.keys(value).sort()) : 'null';return stable(a)===stable(b);}
function emptyCounts() {return {all:0,good:0,acceptable:0,late:0,unknown:0};}
// Read the current task, rather than trusting event order. Ledger and totals commit together.
async function reconcileBatch(db,ids) {
  const unique=[...new Set(ids)];if(!unique.length) return 0;
  if(unique.length>400) throw new Error('Reconciliation batches are limited to 400 source tasks.');
  return db.runTransaction(async tx=> {
    const taskRefs=unique.map(id=>db.collection('TASK').doc(id)),ledgerRefs=unique.map(id=>db.collection(LEDGER).doc(id));
    const snapshots=await tx.getAll(...taskRefs,...ledgerRefs),changes=[],deltas=new Map();
    unique.forEach((id,index)=> {
      const source=snapshots[index],previous=snapshots[index+unique.length];
      const next=project(id,source.exists ? source.data() : null),old=previous.exists ? previous.data() : null;
      if(same(old,next)) return;
      changes.push({ref:ledgerRefs[index],old,next});
      for(const [entry,direction] of [[old,-1],[next,1]]) if(entry) {
        const change=deltas.get(entry.groupId)||{entry,counts:emptyCounts()};
        change.counts.all+=direction;change.counts[entry.category]+=direction;deltas.set(entry.groupId,change);
      }
    });
    const changed=[...deltas].filter(([,value])=>Object.values(value.counts).some(Boolean));
    if(changed.length+changes.length>500) {const error=new Error('Summary batch needs splitting.');error.code='SUMMARY_BATCH_TOO_LARGE';throw error;}
    const refs=changed.map(([id])=>db.collection(GROUPS).doc(id));
    const groupSnapshots=refs.length ? await tx.getAll(...refs) : [];
    changed.forEach(([,change],index)=> {
      const previous=groupSnapshots[index].exists ? groupSnapshots[index].data() : {},counts=emptyCounts();
      for(const key of Object.keys(counts)) {
        counts[key]=Number(previous[key]||0)+change.counts[key];
        if(!Number.isSafeInteger(counts[key]) || counts[key]<0) throw new Error('Summary counters are inconsistent; do not publish partial totals.');
      }
      if(categories.reduce((sum,key)=>sum+counts[key],0)!==counts.all) throw new Error('Summary category totals do not match.');
      const {date,driverId,ba,jobType}=change.entry;
      if(counts.all===0) tx.delete(refs[index]);
      else tx.set(refs[index],{schema:1,date,driverId,ba,jobType,...counts,updatedAt:new Date().toISOString()});
    });
    for(const change of changes) {if(change.next) tx.set(change.ref,change.next);else if(change.old) tx.delete(change.ref);}
    return changes.length;
  });
}
async function reconcile(db,id) {return (await reconcileBatch(db,[id]))>0;}
function range(from,to) {
  if(typeof from!=='string'||typeof to!=='string'||!rules.dateKey(from)||!rules.dateKey(to)) throw new Error('Select valid assigned dates.');
  const days=Math.round((Date.parse(to)-Date.parse(from))/86400000)+1;
  if(days<1||days>180) throw new Error('Select between 1 and 180 days.');
  return Array.from({length:days},(_,i)=>new Date(Date.parse(from)+i*86400000).toISOString().slice(0,10));
}
async function readSummaries(db,body,FieldPath) {
  const dates=range(body.from,body.to),cursor=body.cursor;
  let query=db.collection(GROUPS).where('date','>=',body.from).where('date','<=',body.to)
    .orderBy('date').orderBy(FieldPath.documentId()).limit(1000);
  if(cursor) {
    if(!dates.includes(cursor.date)||!/^[a-f0-9]{64}$/.test(cursor.id)) throw new Error('Invalid summary cursor.');
    query=query.startAfter(cursor.date,cursor.id);
  }
  const result=await query.get();
  let coverage,coverageReads=0;
  if(!cursor) {
    const global=await db.collection(META).doc('all').get();coverageReads++;
    const baseline=await db.collection(META).doc('baseline').get();coverageReads++;
    if(global.exists && global.data().ready===true || baseline.exists && baseline.data().ready===true && body.from>=baseline.data().from) coverage={ready:true,missingDates:[]};
    else {
      const states=await db.getAll(...dates.map(date=>db.collection(META).doc(date)));
      coverageReads+=dates.length;
      const missingDates=dates.filter((date,index)=>!states[index].exists||states[index].data().ready!==true);
      coverage={ready:!missingDates.length,missingDates};
    }
  }
  const last=result.docs.at(-1);
  return {rows:result.docs.filter(doc=>doc.data().all>0).map(doc=>({id:doc.id,...doc.data()})),coverage,
    nextCursor:result.size===1000 && last ? {date:last.data().date,id:last.id} : null,
    documentReads:Math.max(1,result.size)+coverageReads,checkedAt:new Date().toISOString()};
}
async function readDetails(db,body,FieldPath) {
  const groups=body.groups;
  if(!Array.isArray(groups)||!groups.length||groups.length>10000||groups.some(id=>!/^[a-f0-9]{64}$/.test(id))) throw new Error('Select a driver summary first.');
  const category=body.category||'all';if(category!=='all'&&!categories.includes(category)) throw new Error('Invalid rating.');
  let index=Number(body.cursor?.index||0),after=String(body.cursor?.after||'');
  if(!Number.isSafeInteger(index)||index<0||index>=groups.length||after.includes('/')||after.length>1500) throw new Error('Invalid task cursor.');
  const tasks=[];let reads=0,queries=0;
  while(index<groups.length && tasks.length<50 && queries<5) {
    let query=db.collection(LEDGER).where('groupId','==',groups[index]);
    if(category!=='all') query=query.where('category','==',category);
    const size=50-tasks.length;query=query.orderBy(FieldPath.documentId()).limit(size);
    if(after) query=query.startAfter(after);
    const result=await query.get();queries++;reads+=Math.max(1,result.size);
    tasks.push(...result.docs.map(doc=>doc.data()));
    if(result.size<size) {index++;after='';}else after=result.docs.at(-1).id;
  }
  return {tasks,nextCursor:index<groups.length ? {index,after} : null,documentReads:reads};
}
module.exports={GROUPS,LEDGER,META,SOURCE_FIELDS,project,same,reconcile,reconcileBatch,readSummaries,readDetails,range,emptyCounts};
