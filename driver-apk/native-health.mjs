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
  let busy=false,lastCheck=0,stats,device,pending=0,storageFailed=false,deviceFailed=false;
  const runtimeErrors=[];
  const mb=value=>(value/1048576).toFixed(1)+' MB';
  const details=document.createElement('div');panel.insertBefore(details,panel.firstChild);
  const cameraLine=document.createElement('p'),memoryLine=document.createElement('p');
  panel.append(cameraLine,memoryLine);
  const limitation=document.createElement('p');limitation.textContent='Checks use saved data, recorded camera results, phone memory, GPS, file access, delivery readiness and recent app errors. They do not open the camera or predict every failure.';panel.append(limitation);
  function render() {
    const delivery=document.getElementById('deliveryReadinessBanner')?.dataset.state||'unknown';
    const errors=recentAppErrors([...(window.DriverStorageDiagnostics?.events()||[]),...runtimeErrors]);
    const result=evaluateHealth({stats,storageFailed,device,deviceFailed,pending,delivery,errors,gps:window.DriverGpsHealth});
    mount.querySelector('[data-label]').textContent='App health: '+result.label;
    mount.querySelector('#appHealthDot').style.background=result.color;
    panel.querySelector('[data-summary]').textContent=result.issues.length ? 'The following items need attention:' : result.unknown.length ? 'Some checks are not complete:' : 'All available checks passed.';
    details.replaceChildren();
    for(const text of [...result.issues.map(x=>x.text),...result.unknown,...result.access.info]) {const p=document.createElement('p');p.textContent=text;details.append(p);}
    cameraLine.textContent='Camera: '+(deviceFailed ? 'check unavailable' : result.camera.problems.length ? 'problem recorded' : result.camera.tested ? 'photo capture succeeded in the recorded history' : result.camera.opened ? 'opened; capture not verified' : 'not tested yet');
    memoryLine.textContent=device && !deviceFailed ? 'Phone memory available at last check: '+mb(device.availableMemory)+(device.lowMemory ? ' - low memory warning' : '') : 'Phone memory: check unavailable';
    panel.querySelector('[data-storage]').textContent=stats && !storageFailed ? 'Saved app data: '+mb(stats.usage)+' / Device space free: '+mb(stats.freeBytes) : 'Saved data: not verified';
    panel.querySelector('[data-records]').textContent=stats && !storageFailed ? 'Saved on this device: '+stats.tasks+' tasks / '+stats.photos+' photos' : '';
    panel.querySelector('[data-uploads]').textContent=storageFailed ? '' : 'Your tasks waiting to upload: '+pending;
    panel.querySelector('[data-checked]').textContent=lastCheck ? 'Last local check: '+new Date(lastCheck).toLocaleTimeString() : 'Waiting for local checks...';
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
      if(!storageFailed) {stats=saved.value.stats;pending=saved.value.pending;}
      if(!deviceFailed) device=phone.value;
    } finally {lastCheck=Date.now();busy=false;render();}
  }
  function remember(event) {runtimeErrors.push({at:Date.now(),event});if(runtimeErrors.length>10)runtimeErrors.shift();render();}
  window.addEventListener('driver-gps-health',render);
  window.addEventListener('error',()=>remember('runtime_error'));
  window.addEventListener('unhandledrejection',()=>remember('runtime_error'));
  button.onclick=()=>{panel.hidden=!panel.hidden;button.setAttribute('aria-expanded',String(!panel.hidden));if(!panel.hidden)sample(true);};
  document.addEventListener('visibilitychange',()=>{if(!document.hidden)sample(true);});
  const banner=document.getElementById('deliveryReadinessBanner');
  if(banner)new MutationObserver(render).observe(banner,{attributes:true,attributeFilter:['data-state']});
  setInterval(()=>{if(!document.hidden){render();sample();}},5000);
  sample();
}
