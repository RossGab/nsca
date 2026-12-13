export function createCaptureRecovery({camera, driverId, isBusy, onRecovered, onUnconfirmed = () => {}, notify, cleanupVerified=null, onBlocked=null, retryToken=null, onState=()=>{}, record = () => {}}) {
  let running=null;
  const warned=new Set(),blocked=new Map();
  async function recover(startup) {
    const rows=(await camera.pendingCaptures()).captures || [];
    const mine=rows.filter(row => String(row.driverId || '').trim().toUpperCase() === driverId().trim().toUpperCase());
    let recovered=0, kept=0;
    if(startup && mine.some(row=>row.phase!=='confirmed')) {
      for(const delay of [1000,3000,10000]) setTimeout(()=>void api.run(),delay);
    }
    for (const row of mine) {
      if(cleanupVerified && await cleanupVerified(row)) {blocked.delete(row.captureId);continue;}
      if (row.phase !== 'confirmed') { if(row.fileBytes>0) onUnconfirmed(row); continue; }
      const token=retryToken?await retryToken(row):null;
      const previous=blocked.get(row.captureId);
      const result=previous && retryToken && previous.token===token ? previous.result : await camera.recoverCapture({captureId:row.captureId,driverId:driverId()});
      record('camera_recovery_result',{captureId:row.captureId,taskKey:row.taskKey,photoIndex:row.photoIndex,status:result.status,reason:result.reason||null});
      if (result.status === 'recovered' || result.status === 'alreadySaved') {recovered++;blocked.delete(row.captureId);}
      else {
        kept++;
        // Only suppress retries for unchanged guard conflicts or absent capture GPS; transient failures may recover.
        if(/^Recovery kept aside:/.test(result.reason||'') || row.gps===null) blocked.set(row.captureId,{token,result});
        else blocked.delete(row.captureId);
        if(onBlocked) onBlocked(row,result);
        else if(!warned.has(row.captureId)) {
          warned.add(row.captureId);
          notify('A camera photo is kept safely for recovery but could not be applied. Export diagnostics in Settings so it can be checked.');
        }
      }
    }
    const remaining=kept+mine.filter(row=>row.phase!=='confirmed' && row.fileBytes>0).length;
    record('camera_recovery_complete',{recovered,remaining});
    onState({remaining,failed:false});
    if(recovered && !startup) await onRecovered();
    return mine.length > 0;
  }
  const api = {run({startup=false}={}) {
    if(running) return running;
    if(isBusy()) return Promise.resolve(false);
    running=recover(startup).catch(error => {
      record('camera_recovery_failed',{error:String(error)});
      onState({remaining:null,failed:true,error:String(error)});
      notify('Photo recovery is pending. Your captured file has been kept. Export diagnostics in Settings if this continues.');
      return true;
    }).finally(()=>{running=null});
    return running;
  }};
  return api;
}
