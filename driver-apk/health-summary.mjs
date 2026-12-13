// Short driver-facing labels; detailed health evaluation stays in health-status.mjs.
export function healthRows({result,device,deviceFailed,stats,storageFailed,pending,delivery,errors,recovery}) {
  const rows=[];
  const add=(name,state,text,action='')=>rows.push({name,state,text,action});
  if(deviceFailed || !device) add('Camera','unknown','Not checked');
  else if(result.camera.problems.length) add('Camera','failed','Failed','Try again. If it still fails, tell your admin.');
  else if(String(device.cameraPermission).toLowerCase()==='denied') add('Camera','attention','Access blocked','Allow Camera in phone settings.');
  else add('Camera',result.camera.tested ? 'good' : 'unknown',result.camera.tested ? 'Good' : 'Not tested yet');
  const gps=result.access.issues.find(x=>/^(Location|GPS|Precise)/.test(x.label));
  const gpsText={
    'Location is off':['Turn on Location','Turn on Location in phone settings.'],
    'Location permission needed':['Access blocked','Allow Location in phone settings.'],
    'Location access blocked':['Access blocked','Allow Location for this app.'],
    'GPS reading unavailable':['Waiting for signal','Move to an open area and wait.'],
    'GPS reading is old':['Waiting for update','Move to an open area and wait.'],
    'GPS accuracy is weak':['Weak signal','Move to an open area and wait.'],
    'Precise location needed':['Needs precise location','Enable Precise location in phone settings.']
  };
  if(deviceFailed || !device) add('GPS','unknown','Not checked');
  else if(gps) add('GPS','attention',...(gpsText[gps.label]||['Needs attention','Check Location in phone settings.']));
  else if(result.access.unknown.some(x=>/Location|GPS/.test(x))) add('GPS','unknown','Waiting for signal');
  else add('GPS','good','Good');
  if(deviceFailed || !device) add('Memory','unknown','Not checked');
  else add('Memory',device.lowMemory ? 'attention' : 'good',device.lowMemory ? 'Low' : 'Good',device.lowMemory ? 'Close other apps.' : '');
  if(storageFailed) add('Saved tasks & photos','failed','Could not check','Keep the app installed. Tell your admin.');
  else if(!stats) add('Saved tasks & photos','unknown','Not checked');
  else add('Saved tasks & photos','good','Good');
  if(!stats || storageFailed) add('Storage space','unknown','Not checked');
  else add('Storage space',stats.freeBytes<400*1048576 ? 'attention' : 'good',stats.freeBytes<400*1048576 ? 'Almost full' : 'Good',stats.freeBytes<400*1048576 ? 'Free up phone space.' : '');
  const folders=device?.access?.privateFolders;
  const keys=['appData','taskPhotos','cameraRecovery','temporaryPhotos','privateBackups'];
  if(deviceFailed || !folders) add('Saving files','unknown','Not checked');
  else if(keys.some(key=>folders[key]===false)) add('Saving files','failed','Failed','Check phone space. If it still fails, tell your admin.');
  else if(keys.some(key=>folders[key]!==true)) add('Saving files','unknown','Not fully checked');
  else add('Saving files','good','Good');
  add('Delivery options',delivery==='ready' ? 'good' : delivery==='blocked' ? 'failed' : 'unknown',delivery==='ready' ? 'Ready' : delivery==='blocked' ? 'Not ready' : 'Checking',delivery==='blocked' ? 'Tap Retry in the delivery options notice.' : '');
  if(storageFailed || !stats) add('Uploads','unknown','Not checked');
  else add('Uploads',pending ? 'attention' : 'good',pending ? pending+' waiting' : 'Nothing waiting',pending ? 'Sync when you have internet.' : '');
  for(const [key,name] of [['gallery','Gallery'],['automaticExport','Auto backup'],['manualExport','Export']]) {
    const last=device?.access?.external?.[key];
    if(deviceFailed || !device) add(name,'unknown','Not checked');
    else if(last?.success===false) add(name,'failed','Last attempt failed',key==='gallery' ? 'Choose the photo again.' : 'Try saving again. If it fails, tell your admin.');
    else add(name,last?.success===true ? 'good' : 'unknown',last?.success===true ? 'Last attempt worked' : 'Not used yet');
  }
  if(recovery?.failed) add('Photo recovery','failed','Could not check','Export diagnostics and tell your admin.');
  else if(recovery?.remaining>0) add('Photo recovery','attention',recovery.remaining+' kept aside','The photo files are kept. Export diagnostics for your admin.');
  else if(recovery?.checking) add('Photo recovery','unknown','Checking');
  else if(recovery) add('Photo recovery','good','Nothing waiting');
  add('App errors',errors.length ? 'attention' : 'good',errors.length ? 'Recent error' : 'None recently',errors.length ? 'Check your saved work. Tell your admin if it continues.' : '');
  return rows;
}
