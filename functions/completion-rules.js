(function(root,factory) {
  const api=factory();
  if(typeof module==='object' && module.exports) module.exports=api;
  else root.CompletionRules=api;
})(typeof globalThis==='object' ? globalThis : this,function() {
  const dayFormat=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'});
  function dateKey(value) {
    const key=String(value||''),date=/^\d{4}-\d{2}-\d{2}$/.test(key) ? new Date(key+'T00:00:00Z') : null;
    return date && Number.isFinite(+date) && date.toISOString().slice(0,10)===key ? key : null;
  }
  function millis(raw) {
    if(raw==null || raw==='') return null;
    try {
      const value=typeof raw.toMillis==='function' ? raw.toMillis() : typeof raw.toDate==='function' ? raw.toDate()
        : typeof raw.seconds==='number' ? raw.seconds*1000 : typeof raw._seconds==='number' ? raw._seconds*1000 : raw;
      const time=+new Date(value);return Number.isFinite(time) ? time : null;
    } catch(_) {return null;}
  }
  function rating(task) {
    const assigned=dateKey(task.assignedDate),time=millis(task.correctedCompletedAt||task.completedAt);
    let days=null;
    if(assigned && time!==null) {
      const p=Object.fromEntries(dayFormat.formatToParts(new Date(time)).map(x=>[x.type,x.value]));
      const count=Math.round((Date.UTC(+p.year,+p.month-1,+p.day)-Date.parse(assigned+'T00:00:00Z'))/86400000)+1;
      if(count>=1) days=count;
    }
    return {days,category:days===null ? 'unknown' : days<=3 ? 'good' : days===4 ? 'acceptable' : 'late',completedAtMillis:time};
  }
  return {dateKey,millis,rating};
});
