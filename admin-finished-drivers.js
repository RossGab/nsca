// Summarize the selected assigned-date workload using already-loaded task data.
export function finishedDrivers(tasks, {from,to,bas=new Set(),jobTypes=new Set()} = {}) {
  const drivers=new Map();
  for(const task of tasks || []) {
    if(task.deleted === true) continue;
    const date=String(task.assignedDate || '');
    if((from && date<from) || (to && date>to)) continue;
    if(bas.size && !bas.has(task.BA ?? task.ba)) continue;
    if(jobTypes.size && !jobTypes.has(task.JOBTYPE ?? task.jobType)) continue;
    const driver=String(task.driverId || task.agentId || '').trim();
    if(!driver || driver.toLowerCase()==='unassigned') continue;
    const row=drivers.get(driver) || {driver,completed:0,total:0};
    row.total++;
    if(String(task.status || '').trim().toUpperCase()==='COMPLETED' || String(task.workStatus || '').trim().toLowerCase()==='completed') row.completed++;
    drivers.set(driver,row);
  }
  const finished=[...drivers.values()].filter(row=>row.total>0 && row.completed===row.total)
    .sort((a,b)=>b.completed-a.completed || a.driver.localeCompare(b.driver,undefined,{numeric:true,sensitivity:'base'}));
  return {finished,total:drivers.size};
}
