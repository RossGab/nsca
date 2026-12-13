import { healthRows } from './health-summary.mjs';
import { registerPlugin } from '@capacitor/core';
import { evaluateHealth,recentAppErrors } from './health-status.mjs';
const camera=registerPlugin('DriverCamera');
const mount=document.getElementById('appHealthMount');
if(mount) {
  const style=document.createElement('style');
  style.textContent='#appHealthMount{margin:6px 0 12px}#appHealthButton{display:flex;align-items:center;gap:8px;min-height:44px;padding:10px 14px;border:1px solid #bbb;border-radius:24px;background:#fff;color:#172033;text-align:left}#appHealthDot{width:12px;height:12px;border-radius:50%;background:#64748b;flex:none}#appHealthPanel{padding:14px;border:1px solid #ddd;border-radius:12px;background:#fff;color:#172033;margin-top:8px;line-height:1.5}#appHealthPanel p{margin:6px 0}';
  document.head.appendChild(style);
  mount.innerHTML='<button id="appHealthButton" type="button" aria-expanded="false" aria-controls="appHealthPanel"><span id="appHealthDot" aria-hidden="true"></span><span data-label>App health: Checking…</span></button><section id="appHealthPanel" aria-label="Android app health" hidden><p data-summary>Checking saved Android data…</p><p data-storage></p><p data-records></p><p data-uploads></p><p data-checked></p></section>';
  const button=mount.querySelector('button'),panel=mount.querySelector('section');
  let busy=false,lastCheck=0,stats,device,pending=0,storageFailed=false,deviceFailed=false,storageError=null,deviceError=null,exportingDiagnostics=false;
  const runtimeErrors=[];
  const symbols={good:'M5 12l4 4L19 6',attention:'M12 8v5m0 4h.01M12 3L2 21h20L12 3z',failed:'M6 6l12 12M18 6L6 18',unknown:'M5 12h14'};
  const labels={good:'Good',attention:'Needs attention',failed:'Failed',unknown:'Not checked'};
  const colors={good:'#15803d',attention:'#a16207',failed:'#b91c1c',unknown:'#64748b'};
  function icon(state) {
    const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
    svg.setAttribute('width','20');svg.setAttribute('height','20');svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
    svg.setAttribute('fill','none');svg.setAttribute('stroke','currentColor');svg.setAttribute('stroke-width','2.5');
    const path=document.createElementNS(svg.namespaceURI,'path');path.setAttribute('d',symbols[state]);svg.append(path);return svg;
  }
  style.textContent+='#appHealthPanel .health-row{display:grid;grid-template-columns:22px minmax(0,1fr) minmax(0,1fr);align-items:center;gap:6px 8px;padding:10px 0;border-bottom:1px solid #e2e8f0;font-size:inherit}#appHealthPanel .health-row svg{width:20px;height:20px}#appHealthPanel .health-row strong{font-weight:600}#appHealthPanel .health-status{text-align:right;overflow-wrap:anywhere}#appHealthPanel .health-action{grid-column:2 / -1;margin:0;color:#475569;font-size:.93em}#appHealthPanel .health-row:last-child{border-bottom:0}';
  panel.replaceChildren();
  const list=document.createElement('div');panel.append(list);
  const checked=document.createElement('p');checked.style.cssText='font-size:.86em;color:#64748b';panel.append(checked);
  const exportButton=document.createElement('button');exportButton.type='button';exportButton.id='appHealthExportDiagnostics';
  exportButton.textContent='Export diagnostics';exportButton.hidden=true;
  exportButton.style.cssText='display:none;width:100%;min-height:44px;margin-top:12px;padding:10px 14px;border:0;border-radius:8px;background:#17436a;color:#fff;font:inherit;font-weight:600';
  const exportHelp=document.createElement('p');exportHelp.textContent='Save the report and send it to your admin.';exportHelp.hidden=true;
  panel.append(exportButton,exportHelp);
  // The same export function and capture safeguards are used by Settings.
  exportButton.onclick=async()=>{
    if(exportingDiagnostics)return;
    if(typeof window.DriverExportDiagnostics!=='function')return window.nscaAlert('Please wait for the app to finish opening, then try again.');
    exportingDiagnostics=true;exportButton.disabled=true;exportButton.textContent='Exporting...';
    try {await window.DriverExportDiagnostics();}
    finally {exportingDiagnostics=false;exportButton.disabled=false;exportButton.textContent='Export diagnostics';}
  };

  // Keep the existing indicator, but give it a symbol and a short summary too.
  const dot=mount.querySelector('#appHealthDot');dot.style.cssText='width:20px;height:20px;flex:none;background:none;border-radius:0';
  function render() {
    const delivery=document.getElementById('deliveryReadinessBanner')?.dataset.state||'unknown';
    const errors=recentAppErrors([...(window.DriverStorageDiagnostics?.events()||[]),...runtimeErrors]);
    const input={stats,storageFailed,device,deviceFailed,pending,delivery,errors,gps:window.DriverGpsHealth,recovery:window.DriverPhotoRecovery||{checking:true}};
    const result=evaluateHealth(input);
    const rows=healthRows({...input,result});
    window.DriverAppHealthSnapshot={checkedAt:lastCheck||null,checks:rows,storageError,deviceError};
    const hasFailure=rows.some(row=>row.state==='failed') || input.recovery.remaining>0;
    exportButton.hidden=!hasFailure;exportButton.style.display=hasFailure?'block':'none';exportHelp.hidden=!hasFailure;
    const state=rows.some(row=>row.state==='failed') ? 'failed' : rows.some(row=>row.state==='attention') ? 'attention' : result.unknown.length ? 'unknown' : 'good';
    mount.querySelector('[data-label]').textContent='App health: '+(state==='unknown' ? 'Checks incomplete' : labels[state]);
    dot.style.color=colors[state];dot.replaceChildren(icon(state));
    list.replaceChildren();
    for(const row of rows) {
      const item=document.createElement('div');item.className='health-row';item.dataset.state=row.state;
      const mark=icon(row.state);mark.style.color=colors[row.state];
      const name=document.createElement('strong');name.textContent=row.name;
      const status=document.createElement('span');status.className='health-status';status.textContent=row.text;status.style.color=colors[row.state];
      status.setAttribute('aria-label',labels[row.state]+': '+row.text);
      item.append(mark,name,status);
      if(row.action) {const action=document.createElement('p');action.className='health-action';action.textContent=row.action;item.append(action);}
      list.append(item);
    }
    checked.textContent=lastCheck ? 'Checked '+new Date(lastCheck).toLocaleTimeString([],{hour:'2-digit',minute:'2-digit'}) : 'Checking...';
  }
  function bounded(operation) {
    let timer;
    return Promise.race([Promise.resolve().then(operation),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Health check timed out')),10000);})]).finally(()=>clearTimeout(timer));
  }
  async function sample(force=false) {
    const native=window.DriverNativeStorage;
    if(!native || busy || document.hidden || (!force && Date.now()-lastCheck<30000))return;
    busy=true;
    try {
      const [saved,phone]=await Promise.allSettled([
        bounded(async()=> {
          const driver=String(native.preferences.getItem('driverId')||'').trim();
          const stats=await native.request({operation:'healthStats',driverId:driver});
          return {stats,pending:stats.pendingUploads};
        }),bounded(()=>camera.health())]);
      storageFailed=saved.status==='rejected';deviceFailed=phone.status==='rejected';
      storageError=storageFailed?String(saved.reason?.message||saved.reason):null;
      deviceError=deviceFailed?String(phone.reason?.message||phone.reason):null;
      if(!storageFailed) {stats=saved.value.stats;pending=saved.value.pending;}
      if(!deviceFailed) device=phone.value;
    } finally {lastCheck=Date.now();busy=false;render();}
  }
  function remember(event) {runtimeErrors.push({at:Date.now(),event});if(runtimeErrors.length>10)runtimeErrors.shift();render();}
  window.addEventListener('driver-gps-health',render);
  window.addEventListener('driver-photo-recovery',render);
  window.addEventListener('error',()=>remember('runtime_error'));
  window.addEventListener('unhandledrejection',()=>remember('runtime_error'));
  button.onclick=()=>{panel.hidden=!panel.hidden;button.setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)sample(true);};
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sample(true);});
  const banner=document.getElementById('deliveryReadinessBanner');
  if(banner)new MutationObserver(render).observe(banner,{attributes:true,attributeFilter:['data-state']});
  setInterval(()=>{if(!document.hidden){render();sample();}},5000);
  sample();
}
