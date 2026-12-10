export function receivedTaskMillis(task,timestampMillis) {
  return timestampMillis(task.completedAt)||timestampMillis(task.uploadedAt)||0;
}
export function receivedBounds(from,to) {
  const valid=value=>typeof value==='string' && /^\d{4}-\d{2}-\d{2}$/.test(value) && Number.isFinite(Date.parse(value+'T00:00:00Z')) && new Date(value+'T00:00:00Z').toISOString().slice(0,10)===value;
  if(!valid(from)||!valid(to)||from>to) throw new Error('Invalid upload date range.');
  return {start:Date.parse(from+'T00:00:00+08:00'),end:Date.parse(to+'T00:00:00+08:00')+86400000};
}
export function receivedInRange(task,from,to,timestampMillis) {
  const {start,end}=receivedBounds(from,to),time=receivedTaskMillis(task,timestampMillis);
  return task.deleted!==true && (String(task.status||'').toUpperCase()==='COMPLETED'||String(task.workStatus||'').toLowerCase()==='completed') && time>=start && time<end;
}
export function mergeReceivedView(assigned,extras,from,to,timestampMillis) {
  const map=new Map();
  for(const task of [...assigned,...extras]) {
    if(!task?._key) continue;
    const old=map.get(task._key);
    const version=value=>timestampMillis(value.updatedAt)||receivedTaskMillis(value,timestampMillis);
    if(!old||version(task)>=version(old)) map.set(task._key,task);
  }
  return [...map.values()].filter(task=> {
    if(task.deleted===true) return false;
    if(String(task.status||'').toUpperCase()==='COMPLETED'||String(task.workStatus||'').toLowerCase()==='completed') return receivedInRange(task,from,to,timestampMillis);
    return String(task.assignedDate||'')>=from && String(task.assignedDate||'')<=to;
  });
}
export function createReceivedTaskLoader({fetchPage,readCache,writeCache,timestampMillis,now=()=>Date.now()}) {
  const saved=new Map(),pending=new Map();
  const key=({from,to,bas})=>JSON.stringify([from,to,[...bas].sort()]);
  return {
    patch(id,updates) {
      for(const entry of saved.values()) entry.tasks=entry.tasks.map(task=>task._key===id ? {...task,...updates} : task);
    },
    peek(options) {return saved.get(key(options))?.tasks||[];},
    async load(options,{force=false}={}) {
      const id=key(options);
      if(pending.has(id)) return pending.get(id);
      const work=(async()=> {
        let entry=saved.get(id);
        if(!entry && !force) entry=await readCache(options);
        if(!force && entry && now()-entry.syncedAt>=0 && now()-entry.syncedAt<300000) {saved.set(id,entry);return entry.tasks;}
        const tasks=new Map();let reads=0;
        // Each query has at most ten BA disjunctions and two range fields.
        const jobs=[];
        for(let start=0;start<options.bas.length;start+=10) for(const side of ['older','future']) for(const format of ['timestamp','iso']) jobs.push({bas:options.bas.slice(start,start+10),side,format});
        async function run(job) {
          let cursor=null;
          do {
            const page=await fetchPage({...options,...job,cursor});reads+=page.reads||0;
            for(const task of page.tasks) if(receivedInRange(task,options.from,options.to,timestampMillis)) tasks.set(task._key,task);
            cursor=page.cursor||null;
          } while(cursor);
        }
        for(let start=0;start<jobs.length;start+=3) {
          const results=await Promise.allSettled(jobs.slice(start,start+3).map(run));
          const failed=results.find(result=>result.status==='rejected');if(failed) throw failed.reason;
        }
        entry={tasks:[...tasks.values()],syncedAt:now(),reads};
        saved.set(id,entry);await writeCache(options,entry.tasks);return entry.tasks;
      })();
      pending.set(id,work);
      try {return await work;}finally {pending.delete(id);}
    }
  };
}
