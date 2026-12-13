const normal=value=>String(value||'').trim().toUpperCase();
const millis=value=>typeof value==='number'?value:Date.parse(value);
export function verifiedCaptureProof(row,proof,driverId,now=Date.now()) {
  const taken=millis(row.takenAt),verified=millis(proof?.verifiedAt);
  return proof?.reason==='verified_sync' && proof.captureId===row.captureId && proof.taskKey===row.taskKey &&
    normal(row.driverId)===normal(driverId) && normal(proof.driverId)===normal(driverId) && !!normal(driverId) &&
    Number.isFinite(taken)&&Number.isFinite(verified)&&verified>=taken&&verified<=now;
}
export function createSyncedCaptureCleanup({camera,storage,driverId,events=()=>[],verifyRemote=null,record=()=>{},now=()=>Date.now()}) {
  const key=row=>'verified-sync-capture:'+row.captureId;
  return {
    async prepare(taskKey) {
      const rows=(await camera.pendingCaptures()).captures||[];
      const proofs=rows.filter(row=>row.taskKey===taskKey&&normal(row.driverId)===normal(driverId())).map(row=>({key:key(row),captureId:row.captureId,taskKey,driverId:driverId(),verifiedAt:now(),reason:'verified_sync'})).filter(proof=>verifiedCaptureProof(rows.find(row=>row.captureId===proof.captureId),proof,driverId(),now()));
      if(proofs.length)await storage.request({operation:'write',store:'meta',rows:proofs});
      return rows.filter(row=>proofs.some(proof=>proof.captureId===row.captureId));
    },
    async cleanup(row) {
      if(normal(row.driverId)!==normal(driverId()))return false;
      try {
        if((await storage.request({operation:'get',store:'tasks',id:row.taskKey})).row)return false;
        let proof=(await storage.request({operation:'get',store:'meta',id:key(row)})).row;
        if(!proof) {
          // Previous releases recorded this only AFTER all upload verification succeeded.
          const event=events().filter(event=>event.event==='task_deleted'&&event.details?.reason==='verified_sync'&&event.details.taskId===row.taskKey&&(!event.details.driverId||normal(event.details.driverId)===normal(driverId()))&&millis(event.at)>=millis(row.takenAt)).sort((a,b)=>millis(b.at)-millis(a.at))[0];
          if(event)proof={key:key(row),captureId:row.captureId,taskKey:row.taskKey,driverId:driverId(),verifiedAt:millis(event.at),reason:'verified_sync'};
          if(!proof && verifyRemote) {const verified=await verifyRemote(row);if(Number.isFinite(verified))proof={key:key(row),captureId:row.captureId,taskKey:row.taskKey,driverId:driverId(),verifiedAt:verified,reason:'verified_sync'};}
          if(!verifiedCaptureProof(row,proof,driverId(),now()))return false;
          await storage.request({operation:'write',store:'meta',rows:[proof]});
        }
        if(!verifiedCaptureProof(row,proof,driverId(),now()))return false;
        const result=await camera.cleanupSyncedCapture({captureId:row.captureId,driverId:driverId()});
        const removed=['removed','alreadyRemoved'].includes(result.status);
        if(removed)record('synced_recovery_photo_removed',{captureId:row.captureId,taskKey:row.taskKey});
        return removed;
      } catch(error) {record('synced_recovery_cleanup_failed',{captureId:row.captureId,error:String(error)});return false;}
    }
  };
}
