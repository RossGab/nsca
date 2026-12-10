// All summary filters are local. Only Load summaries and Open tasks request data.
export function createPerformanceClient({request,now=()=>Date.now(),storage=null}) {
  const cache=new Map(),detailCache=new Map();
  return {
    async summaries(from,to,{force=false}={}) {
      const key=from+'/'+to;
      let saved=cache.get(key);
      if(!saved && storage) {try {saved=JSON.parse(storage.getItem('completion-summary:'+key)||'null');}catch(_) {}}
      if(!force && saved && now()-saved.at<300000 && saved.at<=now()) return {...saved.value,cached:true};
      const rows=[];let cursor=null,coverage,checkedAt,documentReads=0;
      const seen=new Set();
      do {
        const page=await request({mode:'summary',from,to,cursor});
        if(!Array.isArray(page.rows)) throw new Error('Invalid summary response.');
        rows.push(...page.rows);coverage=page.coverage||coverage;checkedAt=page.checkedAt||checkedAt;
        documentReads+=Number(page.documentReads||0);cursor=page.nextCursor||null;
        const signature=JSON.stringify(cursor);
        if(cursor && seen.has(signature)) throw new Error('Summary loading did not advance.');seen.add(signature);
      } while(cursor);
      if(!coverage) throw new Error('Summary coverage could not be verified.');
      const value={rows,coverage,checkedAt,documentReads,cached:false};
      // Incomplete coverage is not a successful historical report.
      if(coverage.ready) {
        saved={at:now(),value};cache.set(key,saved);
        if(storage) {try {const json=JSON.stringify(saved);if(json.length<1500000) storage.setItem('completion-summary:'+key,json);}catch(_) {}}
      }
      return value;
    },
    async search(options,cursor=null) {
      return request({mode:'search',...options,cursor});
    },
    async details(groups,category,cursor=null) {
      const key=JSON.stringify([groups,category,cursor]),saved=detailCache.get(key);
      if(saved && now()-saved.at<300000) return {...saved.value,documentReads:0,cached:true};
      const value=await request({mode:'details',groups,category,cursor});
      if(detailCache.size>=20) detailCache.delete(detailCache.keys().next().value);
      detailCache.set(key,{at:now(),value});return value;
    }
  };
}
export function summarizeRows(rows,{bas=[],jobs=[],driver='',category='all'}={}) {
  const allowedBA=new Set(bas),allowedJobs=new Set(jobs),counts={all:0,good:0,acceptable:0,late:0,unknown:0};
  const scoped=rows.filter(row=>(!allowedBA.size||allowedBA.has(row.ba))&&(!allowedJobs.size||allowedJobs.has(row.jobType)));
  const drivers=[...new Set(scoped.map(row=>row.driverId))].sort((a,b)=>a.localeCompare(b));
  const filtered=scoped.filter(row=>!driver||row.driverId===driver),byDriver=new Map();
  for(const row of filtered) {
    const item=byDriver.get(row.driverId)||{driverId:row.driverId,all:0,good:0,acceptable:0,late:0,unknown:0,groups:[]};
    for(const key of Object.keys(counts)) {counts[key]+=Number(row[key]||0);item[key]+=Number(row[key]||0);}
    if(category==='all' || row[category]>0) item.groups.push(row.id);
    byDriver.set(row.driverId,item);
  }
  return {counts,drivers,byDriver:[...byDriver.values()].filter(row=>category==='all'||row[category]>0)
    .sort((a,b)=>b.late-a.late||a.driverId.localeCompare(b.driverId))};
}
