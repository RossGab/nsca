'use strict';
const crypto=require('node:crypto');
const rules=require('./completion-rules');
const dayFormat=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'});
function completedDay(millis) {
  if(!Number.isFinite(millis))return null;
  const parts=Object.fromEntries(dayFormat.formatToParts(new Date(millis)).map(p=>[p.type,p.value]));
  return `${parts.year}-${parts.month}-${parts.day}`;
}
async function searchCompletedTasks(db,body,FieldPath) {
  const term=String(body.term||'').trim(),basis=body.basis||'assigned',field=body.field||'auto';
  if(!term||term.length>200)throw new Error('Enter a task ID, meter, account number or full customer name.');
  if(!['auto','taskId','meter','account','customer'].includes(field)||!['assigned','completed'].includes(basis))throw new Error('Invalid search option.');
  if(!rules.dateKey(body.from)||!rules.dateKey(body.to)||body.from>body.to||(Date.parse(body.to)-Date.parse(body.from))/86400000>=180)throw new Error('Choose a valid date range of up to 180 days.');
  const category=body.category||'all';if(!['all','good','acceptable','late','unknown'].includes(category))throw new Error('Invalid rating.');
  const bas=body.bas||[];if(!Array.isArray(bas)||bas.length>1000||bas.some(x=>typeof x!=='string'||x.length>200))throw new Error('Invalid BA scope.');
  const normalized=value=>String(value||'').trim().toUpperCase();
  const allowed=new Set(bas.map(normalized));
  const matches=task=> {
    const date=basis==='assigned' ? task.date : completedDay(task.completedAtMillis);
    return date && date>=body.from && date<=body.to && (!allowed.size||allowed.has(task.ba)) &&
      (!body.job||task.jobType===normalized(body.job)) && (!body.driver||task.driverId===normalized(body.driver)) &&
      (category==='all'||task.category===category);
  };
  const selected=field==='auto' ? (/^TASK_/i.test(term)?['taskId']:/^[\d\s.-]+$/.test(term)?['meter','account']:['customer']) : [field];
  const values=[...new Set([term,term.toUpperCase()])];
  const fields={taskId:'taskId',meter:'meterNumber',account:'accountNumber',customer:'customer'};
  const jobs=selected.flatMap(kind=>values.map(value=>({field:fields[kind],value})));
  const signature=crypto.createHash('sha256').update(JSON.stringify([jobs,basis,body.from,body.to,[...allowed].sort(),body.job||'',body.driver||'',category])).digest('hex');
  let index=body.cursor?.index??0,after=body.cursor?.after||'';
  if(!Number.isSafeInteger(index)||index<0||index>=jobs.length||typeof after!=='string'||after.includes('/')||after.length>1500||body.cursor&&body.cursor.key!==signature)throw new Error('Search options changed. Start a new search.');
  const tasks=[];let scanned=0,documentReads=0;
  while(index<jobs.length&&scanned<50) {
    const job=jobs[index],size=50-scanned;
    let query=db.collection('driverCompletionContributions').where(job.field,'==',job.value).orderBy(FieldPath.documentId()).limit(size);
    if(after)query=query.startAfter(after);
    const result=await query.get();scanned+=result.size;documentReads+=Math.max(1,result.size);
    for(const doc of result.docs) {const task=doc.data();if(matches(task))tasks.push(task);}
    if(result.size<size){index++;after='';}else after=result.docs.at(-1).id;
  }
  return {tasks:[...new Map(tasks.map(task=>[task.taskId,task])).values()],scanned,documentReads,nextCursor:index<jobs.length?{index,after,key:signature}:null};
}
module.exports={searchCompletedTasks,completedDay};
