// Saved-task date markers only. No database or network requests in this module.
export function calendarDate(value) {
  const text=String(value || '');
  const date=/^\d{8}$/.test(text) ? `${text.slice(0,4)}-${text.slice(4,6)}-${text.slice(6,8)}` : text.slice(0,10);
  if(!/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const parsed=new Date(date+'T12:00:00Z');
  return Number.isFinite(parsed.getTime()) && parsed.toISOString().slice(0,10)===date ? date : null;
}
export function savedTaskCalendarEntry(task, driverId) {
  if(!String(driverId || '').trim() || !task || task.deleted || task.exported || task.finalized ||
      String(task.driverId || '').trim().toUpperCase()!==String(driverId || '').trim().toUpperCase()) return null;
  const key=String(task._key || task.taskId || '');
  const date=calendarDate(task.dateKey || task.assignedDate);
  const status=String(task.status || 'PENDING').trim().toUpperCase();
  const kind=status==='LOCAL_COMPLETED' ? 'upload' : ['PENDING','CAPTURING','READY'].includes(status) ? 'pending' : null;
  return key && date && kind ? {key,date,kind} : null;
}
export function createSavedTaskCalendarIndex() {
  const entries=new Map(), counts=new Map();
  function remove(key) {
    const old=entries.get(key);if(!old) return;
    const value=counts.get(old.date);value[old.kind]--;
    if(!value.pending && !value.upload) counts.delete(old.date);
    entries.delete(key);
  }
  function updateTask(task,driverId) {
    const key=String(task?._key || task?.taskId || '');remove(key);
    const entry=savedTaskCalendarEntry(task,driverId);if(!entry) return;
    entries.set(entry.key,entry);
    const value=counts.get(entry.date) || {pending:0,upload:0};value[entry.kind]++;counts.set(entry.date,value);
  }
  return {update(tasks,driverId){entries.clear();counts.clear();for(const task of tasks || []) updateTask(task,driverId);},
    updateTask,remove, count:date=>({...counts.get(date) || {pending:0,upload:0}}),
    dates:()=>[...counts.keys()].sort().reverse()};
}
const CSS=`
.driver-date-button{width:100%;margin:0 0 8px;padding:10px;min-height:44px;text-align:left;background:#fff;color:#172033;border:1px solid #bbb;border-radius:6px;font-size:calc(14px * var(--apk-font-scale,1))}
.driver-calendar-overlay{position:fixed;inset:0;z-index:100020;background:#0007;display:flex;align-items:center;justify-content:center;padding:12px;box-sizing:border-box}
.driver-calendar{width:min(420px,100%);max-height:90vh;max-height:90dvh;overflow:auto;background:#fff;color:#172033;border-radius:14px;padding:14px;box-sizing:border-box;font:calc(14px * var(--apk-font-scale,1))/1.4 Arial,sans-serif}
.driver-calendar button,.driver-calendar select{font:inherit;box-sizing:border-box;min-width:0;margin:0;min-height:44px;padding:6px;border:1px solid #d6dce3;border-radius:8px;background:#fff;color:#172033}
.driver-calendar button:disabled{opacity:.5}.driver-calendar button:focus-visible,.driver-calendar select:focus-visible{outline:3px solid #2563eb;outline-offset:1px}
.driver-calendar-head{display:grid;grid-template-columns:40px minmax(0,1fr) 40px 40px;gap:6px;align-items:center}.driver-calendar-head button{width:100%}.driver-calendar h2{font:inherit;font-weight:bold;text-align:center;margin:0}
.driver-calendar select{display:block;width:100%;margin:12px 0}.driver-calendar-week,.driver-calendar-days{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:3px}.driver-calendar-week{text-align:center;font-size:.8em;margin-bottom:4px}
.driver-calendar-days button{width:100%;min-height:59px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:2px;padding:3px;overflow-wrap:anywhere}.driver-calendar-days button[aria-pressed="true"]{background:#e7f0ff;border:2px solid #2563eb}.driver-calendar-days button[aria-current="date"]{box-shadow:inset 0 -3px #2563eb}
.driver-calendar-counts{display:flex;flex-wrap:wrap;justify-content:center;gap:2px;font-size:.7em;line-height:1.2}.driver-calendar-pending{color:#075ab5}.driver-calendar-upload{color:#946000}.driver-calendar-legend{font-size:.85em;margin:10px 0 4px}.driver-calendar-note{font-size:.8em;color:#526173;margin:4px 0 10px}.driver-calendar-footer{display:flex;gap:8px}.driver-calendar-footer button{flex:1;width:auto}
`;
export function createDriverTaskCalendar({input,document=globalThis.document,isBusy=()=>false,today=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila'}).format(new Date())}) {
  const win=document.defaultView, index=createSavedTaskCalendarIndex();
  const trigger=document.createElement('button');trigger.type='button';trigger.className='driver-date-button';
  trigger.setAttribute('aria-label','Choose task date');trigger.setAttribute('aria-haspopup','dialog');trigger.setAttribute('aria-expanded','false');
  input.hidden=true;input.after(trigger);
  if(!document.getElementById('driver-task-calendar-style')) {const style=document.createElement('style');style.id='driver-task-calendar-style';style.textContent=CSS;document.head.append(style);}
  let overlay=null,viewYear,viewMonth,pendingDate=null,previousOverflow='',closing=false;
  const token='task-calendar-'+input.id;
  function blocked(){if(input.disabled) return true;try{return Boolean(isBusy());}catch{return true;}}
  function label(date){return date.slice(8,10)+'/'+date.slice(5,7)+'/'+date.slice(0,4);}
  function updateTrigger(){const date=calendarDate(input.value) || today();trigger.textContent=label(date)+'  \u25be';trigger.disabled=input.disabled;}
  function choose(date){if(blocked()) return;pendingDate=date;close();}
  function render() {
    if(!overlay) return;
    const title=overlay.querySelector('h2');title.textContent=new Intl.DateTimeFormat('en-PH',{month:'long',year:'numeric'}).format(new Date(viewYear,viewMonth,1));
    const saved=overlay.querySelector('select');saved.replaceChildren();
    const option=document.createElement('option');option.value='';option.textContent=index.dates().length?'Jump to a saved task date':'No saved task dates';saved.append(option);
    for(const date of index.dates()){const count=index.count(date),item=document.createElement('option');item.value=date;item.textContent=`${label(date)}: ${count.pending} tasks, ${count.upload} for upload`;saved.append(item);}
    const grid=overlay.querySelector('.driver-calendar-days');grid.replaceChildren();
    const first=new Date(viewYear,viewMonth,1).getDay(),last=new Date(viewYear,viewMonth+1,0).getDate();
    for(let cell=0;cell<42;cell++) {
      const day=cell-first+1;
      if(day<1 || day>last){const empty=document.createElement('span');empty.setAttribute('aria-hidden','true');grid.append(empty);continue;}
      const date=`${viewYear}-${String(viewMonth+1).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
      const count=index.count(date),button=document.createElement('button');button.type='button';button.dataset.calendarDate=date;button.textContent=String(day);
      button.setAttribute('aria-label',`${label(date)}: ${count.pending} unfinished tasks, ${count.upload} for upload`);
      button.setAttribute('aria-pressed',String(date===input.value));if(date===today())button.setAttribute('aria-current','date');
      const marks=document.createElement('span');marks.className='driver-calendar-counts';
      if(count.pending){const mark=document.createElement('span');mark.className='driver-calendar-pending';mark.textContent='\u2022'+count.pending;marks.append(mark);}
      if(count.upload){const mark=document.createElement('span');mark.className='driver-calendar-upload';mark.textContent='\u2191'+count.upload;marks.append(mark);}
      button.append(marks);button.onclick=()=>choose(date);grid.append(button);
    }
  }
  function cleanup() {
    if(!overlay)return;overlay.remove();overlay=null;closing=false;
    document.body.style.overflow=previousOverflow;document.removeEventListener('keydown',onKey);win.removeEventListener('popstate',cleanup);
    trigger.setAttribute('aria-expanded','false');trigger.focus();
    const chosen=pendingDate;pendingDate=null;
    if(chosen && chosen!==input.value && !blocked()){input.value=chosen;updateTrigger();input.dispatchEvent(new win.Event('change',{bubbles:true}));}
  }
  function close(){if(!overlay || closing)return;closing=true;if(win.history.state?.driverTaskCalendar===token)win.history.back();else cleanup();}
  function moveMonth(delta){const date=new Date(viewYear,viewMonth+delta,1);viewYear=date.getFullYear();viewMonth=date.getMonth();render();}
  function onKey(event) {
    if(event.key==='Escape'){event.preventDefault();close();return;}
    if(event.key==='Tab') {
      const controls=[...overlay.querySelectorAll('button:not(:disabled),select:not(:disabled)')];
      const first=controls[0],last=controls.at(-1);
      if(event.shiftKey && document.activeElement===first){event.preventDefault();last.focus();}
      else if(!event.shiftKey && document.activeElement===last){event.preventDefault();first.focus();}
    }
    const current=event.target.closest?.('[data-calendar-date]');
    const delta={ArrowLeft:-1,ArrowRight:1,ArrowUp:-7,ArrowDown:7}[event.key];
    if(current && delta){event.preventDefault();const date=new Date(current.dataset.calendarDate+'T12:00:00Z');date.setUTCDate(date.getUTCDate()+delta);viewYear=date.getUTCFullYear();viewMonth=date.getUTCMonth();render();overlay.querySelector(`[data-calendar-date="${date.toISOString().slice(0,10)}"]`)?.focus();}
  }
  function open() {
    if(overlay || blocked())return;pendingDate=null;
    const selected=calendarDate(input.value) || today();viewYear=Number(selected.slice(0,4));viewMonth=Number(selected.slice(5,7))-1;
    previousOverflow=document.body.style.overflow;overlay=document.createElement('div');overlay.className='driver-calendar-overlay';
    overlay.innerHTML='<section class="driver-calendar" role="dialog" aria-modal="true" aria-labelledby="driverCalendarTitle"><div class="driver-calendar-head"><button type="button" data-prev aria-label="Previous month">&#8249;</button><h2 id="driverCalendarTitle"></h2><button type="button" data-next aria-label="Next month">&#8250;</button><button type="button" data-close aria-label="Close calendar">&#215;</button></div><select aria-label="Jump to a saved task date"></select><div class="driver-calendar-week" aria-hidden="true"><span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span></div><div class="driver-calendar-days"></div><p class="driver-calendar-legend"><span class="driver-calendar-pending">&#8226; Unfinished tasks</span> &nbsp; <span class="driver-calendar-upload">&#8593; For upload</span></p><p class="driver-calendar-note">Markers show tasks saved on this device, including offline. Dates without markers can still be selected.</p><div class="driver-calendar-footer"><button type="button" data-today>Today</button><button type="button" data-done>Done</button></div></section>';
    overlay.querySelector('[data-prev]').onclick=()=>moveMonth(-1);overlay.querySelector('[data-next]').onclick=()=>moveMonth(1);
    overlay.querySelector('[data-close]').onclick=close;overlay.querySelector('[data-done]').onclick=close;overlay.querySelector('[data-today]').onclick=()=>choose(today());
    overlay.querySelector('select').onchange=event=>{if(event.target.value)choose(event.target.value);};
    overlay.onclick=event=>{if(event.target===overlay)close();};
    render();document.body.append(overlay);document.body.style.overflow='hidden';trigger.setAttribute('aria-expanded','true');
    win.history.pushState({...win.history.state,driverTaskCalendar:token},'');win.addEventListener('popstate',cleanup);document.addEventListener('keydown',onKey);
    overlay.querySelector(`[data-calendar-date="${selected}"]`)?.focus();
  }
  trigger.onclick=open;input.addEventListener('change',updateTrigger);
  const observer=new win.MutationObserver(()=>{updateTrigger();if(input.disabled){pendingDate=null;close();}});observer.observe(input,{attributes:true,attributeFilter:['disabled']});
  updateTrigger();
  return {update(tasks,driverId){index.update(tasks,driverId);updateTrigger();render();},
    updateTask(task,driverId){index.updateTask(task,driverId);render();},removeTask(key){index.remove(key);render();},
    counts:index,open,close};
}
