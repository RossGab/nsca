export function createCaptureRecovery({camera, driverId, isBusy, onRecovered, onUnconfirmed = () => {}, notify, record = () => {}}) {
  let running=null;
  const warned=new Set();
  async function recover(startup) {
    const rows=(await camera.pendingCaptures()).captures || [];
    const mine=rows.filter(row => String(row.driverId || '').trim().toUpperCase() === driverId().trim().toUpperCase());
    let recovered=0, kept=0;
    if(startup && mine.some(row=>row.phase!=='confirmed')) {
      for(const delay of [1000,3000,10000]) setTimeout(()=>void api.run(),delay);
    }
    for (const row of mine) {
      if (row.phase !== 'confirmed') { if(row.fileBytes>0) onUnconfirmed(row); continue; }
      const result=await camera.recoverCapture({captureId:row.captureId,driverId:driverId()});
      record('camera_recovery_result',{captureId:row.captureId,status:result.status});
      if (result.status === 'recovered' || result.status === 'alreadySaved') recovered++;
      else {
        kept++;
        if(!warned.has(row.captureId)) {
          warned.add(row.captureId);
          notify('A camera photo is kept safely for recovery but could not be applied. Export diagnostics in Settings so it can be checked.');
        }
      }
    }
    record('camera_recovery_complete',{recovered,remaining:kept+mine.filter(row=>row.phase!=='confirmed' && row.fileBytes>0).length});
    if(recovered && !startup) await onRecovered();
    return mine.length > 0;
  }
  const api = {run({startup=false}={}) {
    if(running) return running;
    if(isBusy()) return Promise.resolve(false);
    running=recover(startup).catch(error => {
      record('camera_recovery_failed',{error:String(error)});
      notify('Photo recovery is pending. Your captured file has been kept. Export diagnostics in Settings if this continues.');
      return true;
    }).finally(()=>{running=null});
    return running;
  }};
  return api;
}
