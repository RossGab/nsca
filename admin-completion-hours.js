// Work only with already-loaded tasks; no additional database reads.
export function completionHours(tasks, from, to, timestampMillis, options={}) {
  if(options.basis==='uploaded') return uploadedHours(tasks,from,to,timestampMillis);
  const dates=[];
  for(let date=new Date(to+'T00:00:00Z'); Number.isFinite(+date) && date.toISOString().slice(0,10)>=from; date.setUTCDate(date.getUTCDate()-1)) {
    dates.push(date.toISOString().slice(0,10));
    if(dates.length>=180) break;
  }
  const groups=dates.slice(0,5).map((date,index)=>({
    from:index===4 ? dates[dates.length-1] : date, to:date,
    label:index===4 && dates.length>5 ? `${date} + older (${dates[dates.length-1]}–${date})` : date,
    counts:Array(24).fill(0)
  }));
  const format=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
  let outside=0, missing=0;
  for(const task of tasks) {
    if(String(task.status||'').trim().toUpperCase()!=='COMPLETED' && String(task.workStatus||'').trim().toLowerCase()!=='completed') continue;
    const millis=timestampMillis(task.correctedCompletedAt || task.completedAt);
    if(!millis || !Number.isFinite(millis)) { missing++; continue; }
    const parts=Object.fromEntries(format.formatToParts(new Date(millis)).map(p=>[p.type,p.value]));
    const date=`${parts.year}-${parts.month}-${parts.day}`;
    const group=groups.find(group=>date>=group.from && date<=group.to);
    if(group) group.counts[Number(parts.hour)%24]++; else outside++;
  }
  return {groups,outside,missing,max:Math.max(0,...groups.flatMap(group=>group.counts))};
}

function uploadedHours(tasks,from,to,timestampMillis) {
  const format=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'});
  const entries=[];let outside=0,missing=0;
  for(const task of tasks) {
    if(task.deleted===true || String(task.status||'').toUpperCase()!=='COMPLETED' && String(task.workStatus||'').toLowerCase()!=='completed') continue;
    const millis=timestampMillis(task.completedAt)||timestampMillis(task.uploadedAt);
    if(!millis||!Number.isFinite(millis)) {missing++;continue;}
    const parts=Object.fromEntries(format.formatToParts(new Date(millis)).map(p=>[p.type,p.value]));
    const uploaded=`${parts.year}-${parts.month}-${parts.day}`;
    if(uploaded<from||uploaded>to) {outside++;continue;}
    const assigned=String(task.assignedDate||'');
    const valid=/^\d{4}-\d{2}-\d{2}$/.test(assigned) && Number.isFinite(Date.parse(assigned+'T00:00:00Z')) && new Date(assigned+'T00:00:00Z').toISOString().slice(0,10)===assigned;
    entries.push({assigned:valid ? assigned : 'unknown',hour:Number(parts.hour)%24});
  }
  const dates=[...new Set(entries.map(x=>x.assigned))].sort((a,b)=>a==='unknown' ? 1 : b==='unknown' ? -1 : b.localeCompare(a));
  const groups=dates.slice(0,5).map((date,index)=>({label:index===4&&dates.length>5 ? 'Older assigned dates' : date==='unknown' ? 'Assigned date not recorded' : 'Assigned '+date,counts:Array(24).fill(0)}));
  const positions=new Map(dates.map((date,index)=>[date,Math.min(index,4)]));
  for(const entry of entries) groups[positions.get(entry.assigned)].counts[entry.hour]++;
  // Display older assignments first and the latest assigned date on the right.
  groups.reverse();
  return {groups,outside,missing,max:Math.max(0,...groups.flatMap(group=>group.counts))};
}
