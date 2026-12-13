export function cameraHealth(events=[]) {
  const scopes=new Map();
  for(const row of events) {
    const scope=row.captureId==='profile' ? 'profile' : 'task';
    const state=scopes.get(scope)||{opened:false,captured:false,open:false,capture:false,review:false};
    switch(row.event) {
      case 'in_app_camera_open_failed': state.open=true; break;
      case 'in_app_photo_capture_failed': state.capture=true; break;
      case 'in_app_photo_preview_failed': state.review=true; break;
      case 'in_app_camera_ready': state.open=false;state.opened=true;break;
      case 'in_app_photo_captured': state.open=false;state.capture=false;state.opened=true;state.captured=true;break;
      case 'in_app_photo_preview_ready': state.review=false;break;
    }
    scopes.set(scope,state);
  }
  const problems=[];
  for(const [scope,state] of scopes) {
    const name=scope==='profile' ? 'Profile camera' : 'Task camera';
    if(state.open) problems.push(name+' could not start. Try taking a photo again. If it still fails, export diagnostics in Settings and contact your administrator.');
    if(state.capture) problems.push(name+' could not take a photo. Check the saved photo count before retrying.');
    if(state.review) problems.push(name+' could not show the captured photo. Retake it or export diagnostics if it continues.');
  }
  return {problems,tested:[...scopes.values()].some(x=>x.captured),opened:[...scopes.values()].some(x=>x.opened)};
}
export function accessHealth(location,access,gps={},now=Date.now()) {
  const issues=[],unknown=[],info=[];
  const add=(label,text)=>issues.push({label,text,color:'#ca8a04'});
  if(!location || typeof location.enabled!=='boolean' || !location.permission) unknown.push('Location settings could not be fully checked.');
  if(location?.enabled===false) add('Location is off','Turn on Location in the phone settings.');
  else if(location?.permission==='denied') add('Location permission needed','Allow Location for this app in Android settings while using the app.');
  else if(location?.enabled===true && ['precise','approximate'].includes(location.permission)) {
    const error=Number(gps.errorCode),age=now-Number(gps.timestamp);
    if(error===1) add('Location access blocked','Location was blocked for the app page. Allow Location and try again.');
    else if(error===2 || error===3) add('GPS reading unavailable','The app could not get a location reading. Move to an open area and wait for GPS to update.');
    else if(!Number.isFinite(Number(gps.timestamp)) || Number(gps.timestamp)<=0) unknown.push('Waiting for the first GPS reading.');
    else if(age>120000 || age < -60000) add('GPS reading is old','The last GPS reading is over two minutes old or its time is invalid. Wait for a fresh reading.');
    else if(!Number.isFinite(Number(gps.accuracy)) || Number(gps.accuracy)<0) unknown.push('GPS accuracy is unavailable.');
    else if(Number(gps.accuracy)>50) add('GPS accuracy is weak','GPS accuracy is worse than 50 metres. Move to an open area and wait for a better reading.');
    else info.push('GPS: recent reading, accuracy +/-'+Math.round(Number(gps.accuracy))+' m.');
    if(location.permission==='approximate') add('Precise location needed','Only approximate location is allowed. Enable Precise location in Android settings for better accuracy.');
  }
  const names={appData:'saved app data',taskPhotos:'task photos',cameraRecovery:'camera recovery',temporaryPhotos:'temporary photos',privateBackups:'private backups'};
  if(!access?.privateFolders) unknown.push('Saving files in app folders has not been verified.');
  else {
    const failed=Object.keys(names).filter(key=>access.privateFolders[key]===false);
    if(failed.length) issues.push({label:'File access needs attention',text:'The app could not create, read or remove a test file for: '+failed.map(key=>names[key]).join(', ')+'. Keep the app installed and check free space.',color:'#dc2626'});
    if(Object.keys(names).some(key=>typeof access.privateFolders[key]!=='boolean')) unknown.push('Some app folders could not be checked.');
    if(!failed.length && Object.keys(names).every(key=>access.privateFolders[key]===true)) info.push('App folders: test files were created, read and removed successfully.');
  }
  for(const [key,name] of [['gallery','Selected gallery photo'],['automaticExport','Automatic backup/export'],['manualExport','Selected export location']]) {
    const row=access?.external?.[key];
    if(row?.success===false) add('File access needs attention',name+': the last attempt failed. Try choosing the photo or saving the export again.');
    info.push(name+': '+(typeof row?.success==='boolean' ? 'last attempt '+(row.success ? 'succeeded' : 'failed')+(Number.isFinite(row.at) ? ' ('+new Date(row.at).toLocaleString()+')' : '') : 'checked when you choose or save a file')+'.');
  }
  return {issues,unknown,info};
}
export function evaluateHealth({stats,storageFailed=false,device,deviceFailed=false,pending=0,delivery='unknown',errors=[],gps,now,recovery}) {
  const camera=cameraHealth(device?.cameraEvents),issues=[];
  const add=(label,text,color='#dc2626')=>issues.push({label,text,color});
  if(recovery?.failed) add('Photo recovery needs attention','Could not check retained camera photos. Export diagnostics.');
  else if(recovery?.remaining>0) add('Photo recovery needs attention','A camera photo is kept aside and needs review. Export diagnostics.','#ca8a04');
  if(storageFailed) add('Saved data needs attention','Could not verify saved tasks or photos. Keep the app installed and try checking again.');
  if(camera.problems.length) add('Camera needs attention',camera.problems.join(' '));
  const access=accessHealth(device?.location,device?.access,gps,now);
  issues.push(...access.issues);
  if(delivery==='blocked') add('Delivery options need attention','Some tasks do not have their delivery options ready. Use Retry in the delivery options notice.');
  if(errors.length) add('Recent app error','An app operation recently failed. Check your saved work. Export diagnostics if the problem continues.');
  if(device?.lowMemory) add('Phone memory is low','Close other apps before taking more photos. Save your work first.','#ca8a04');
  if(stats && stats.freeBytes<400*1048576) add('Storage nearly full','Free up device space and sync completed work.','#ca8a04');
  if(String(device?.cameraPermission).toLowerCase()==='denied') add('Camera permission needed','Allow camera access in Android settings to take photos.','#ca8a04');
  if(pending) add('Tasks waiting to sync','Your completed work is saved on this device. Sync when you can.','#ca8a04');
  const unknown=[...access.unknown];
  if(recovery?.checking)unknown.push("Photo recovery has not finished checking.");
  if(!stats && !storageFailed) unknown.push('Saved data has not been checked yet.');
  if(deviceFailed || !device) unknown.push('Camera and phone memory checks are unavailable.');
  else if(!camera.tested) unknown.push(camera.opened ? 'Camera opened; taking a photo has not been verified yet.' : 'Camera has not been tested by taking a photo yet.');
  if(!['ready','blocked'].includes(delivery)) unknown.push('Delivery options have not finished checking.');
  return {label:issues[0]?.label || (unknown.length ? 'Checks incomplete' : 'Checks passed'),color:issues[0]?.color || (unknown.length ? '#64748b' : '#15803d'),issues,unknown,camera,access};
}
export function recentAppErrors(events,now=Date.now()) {
  return events.filter(row=> {
    const at=typeof row.at==='number' ? row.at : Date.parse(row.at);
    return at<=now && at>=now-300000 && /(?:failed|error|timeout|aborted|stalled)$/.test(row.event);
  }).slice(-10);
}
