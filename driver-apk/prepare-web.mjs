import { readFile, writeFile, mkdir, copyFile, cp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { build } from 'esbuild';
import { nativeDriverSource, nativeViewerSource } from './native-source.mjs';
import { scaleFontDeclarations } from './font-scale-css.mjs';
import { applyPhotoRules } from './photo-rules.mjs';
import { nativeExportSource } from './native-export-source.mjs';

const base = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(base);
const web = path.join(base, 'www');
await mkdir(web, { recursive: true });
const files = ['admin-dialog.js', 'storage-diagnostics.js', 'driver-health-wip.js', 'driver-camera.js', 'delivery-fields.js', 'driver-storage-viewer.html', 'admin-dark-mode.js', 'admin-dark-mode.css', 'logo.jpg', 'icon-192.png', 'icon-512.png'];
files.push('driver-holiday.css', 'driver-holiday.js', 'driver-holiday-header.png','driver-profile.css',
  'driver-newyear.css','driver-newyear.js','admin-newyear-ribbon.svg','driver-newyear-firework.svg','admin-newyear-goat-rounded.png');
for (const file of files) {
  if (file.endsWith('.css')) await writeFile(path.join(web,file), scaleFontDeclarations(await readFile(path.join(root,file),'utf8')));
  else await copyFile(path.join(root, file), path.join(web, file));
}
await copyFile(path.join(base,'apk-camera.js'),path.join(web,'driver-camera.js'));
const vendor = path.join(web, 'vendor');
await mkdir(vendor, { recursive: true });
await cp(path.join(base, 'node_modules/leaflet/dist'), path.join(vendor, 'leaflet'), { recursive: true });
await cp(path.join(base, 'node_modules/leaflet.markercluster/dist'), path.join(vendor, 'markercluster'), { recursive: true });
await copyFile(path.join(base, 'node_modules/html5-qrcode/html5-qrcode.min.js'), path.join(vendor, 'html5-qrcode.min.js'));
let html = scaleFontDeclarations((await readFile(path.join(root, 'driver-wip.html'), 'utf8')).replace(/\r\n/g, '\n'));
html = html.replaceAll('https://unpkg.com/leaflet@1.9.4/dist/', './vendor/leaflet/')
  .replaceAll('https://unpkg.com/leaflet.markercluster@1.5.3/dist/', './vendor/markercluster/')
  .replaceAll('https://unpkg.com/html5-qrcode@2.3.8/html5-qrcode.min.js', './vendor/html5-qrcode.min.js');
const moduleMatch = html.match(/<script type="module">([\s\S]*?)<\/script>/);
if (!moduleMatch) throw new Error('Driver module not found');
let source = moduleMatch[1].replace(/https:\/\/www\.gstatic\.com\/firebasejs\/10\.7\.1\/firebase-([\w-]+)\.js/g, 'firebase/$1');
// Observe the existing GPS watch; do not start another watch or send extra location data.
const gpsWatchHook='gpsWatchId = navigator.geolocation.watchPosition(\n    pos => {';
const gpsErrorHook='function handleGPSError(err) {';
if(!source.includes(gpsWatchHook) || !source.includes(gpsErrorHook)) throw new Error('GPS health integration point missing');
source=source.replace(gpsWatchHook,gpsWatchHook+`
      window.DriverGpsHealth={timestamp:Number(pos.timestamp),accuracy:Number(pos.coords.accuracy),errorCode:0};
      window.dispatchEvent(new Event('driver-gps-health'));`);
source=source.replace(gpsErrorHook,gpsErrorHook+`
  window.DriverGpsHealth={...window.DriverGpsHealth,errorCode:Number(err.code),errorAt:Date.now()};
  window.dispatchEvent(new Event('driver-gps-health'));`);
const nativeSave = `
import { registerPlugin } from '@capacitor/core';
const DriverFiles = registerPlugin('DriverFiles');
async function saveNativeFile(blob, name, automatic = false) {
  const base64 = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1]);
    reader.onerror = () => reject(new Error('Unable to read export file'));
    reader.readAsDataURL(blob);
  });
  const options = { name, mime: blob.type || 'application/octet-stream', base64 };
  if (automatic) await DriverFiles.saveAutomatic(options);
  else await DriverFiles.save(options);
}
`;
// Read Android's installed version locally, including when the device is offline.
const versionDeclaration = /const VERSION = "[^"]+";/;
if (!source.includes('const APP_PLATFORM = "web";')) throw new Error('App usage platform integration point missing');
source = source.replace('const APP_PLATFORM = "web";', 'const APP_PLATFORM = "apk";');
if (!versionDeclaration.test(source)) throw new Error('App version integration point missing');
source = source.replace(versionDeclaration, `const VERSION = await registerPlugin('DriverUpdates').installedVersion()
  .then(info => 'APK ' + info.installedName)
  .catch(() => 'APK version unavailable');`);
// Share the web profile editor and Firebase fields, but choose Android photos natively.
const profileWebSource = (await readFile(path.join(root,'driver.html'),'utf8')).replace(/\r\n/g,'\n');
const profileBlock = profileWebSource.match(/const driverProfile = createDriverProfile\(\{[\s\S]*?\n\}\);/)?.[0];
const profileHeading = 'appVersion.innerText = `Driver: ${DRIVER_ID} | ${VERSION}`;';
if (!profileBlock || !source.includes(profileHeading)) throw new Error('Driver profile integration point missing');
source = source.replace(profileHeading, 'appVersion.innerText = `Driver: ${DRIVER_ID}\\n${VERSION}`;\n' + profileBlock.replace('driverId: DRIVER_ID,','driverId: DRIVER_ID,\n  pickPhoto: pickNativeProfilePhoto,\n  historyBack: true,'));
source = `import { createDriverProfile } from ${JSON.stringify(path.join(root,'driver-profile.js').replaceAll('\\','/'))};\nimport { pickNativeProfilePhoto } from ${JSON.stringify(path.join(base,'native-profile.mjs').replaceAll('\\','/'))};\n` + source;
const exportStart = source.indexOf('    const url = URL.createObjectURL(blob);', source.indexOf('async function downloadNextExportPart()'));
const exportEnd = source.indexOf('    await saveTasksToIndexedDB(part.tasks.map', exportStart);
if (exportStart < 0 || exportEnd < 0) throw new Error('Cannot locate export download; review native save integration');
source = source.slice(0, exportStart) + '    await saveNativeFile(blob, `tasks_export_${Date.now()}_part_${partNumber}_of_${partCount}.json`, true);\n\n' + source.slice(exportEnd);
const galleryStart = source.indexOf('function saveToGallery(blob, filename) {');
const galleryEnd = source.indexOf('\nwindow.CURRENT_TASK', galleryStart);
if (galleryStart < 0 || galleryEnd < 0) throw new Error('Cannot locate gallery download');
source = nativeSave + source.slice(0, galleryStart) + 'function saveToGallery(blob, filename) {\n  return saveNativeFile(blob, filename, true).catch(error => {\n    window.DriverStorageDiagnostics?.record("automatic_backup_failed", { error: error.message });\n    alert("Your task remains saved in the app, but its extra backup could not be saved. " + error.message);\n  });\n}\n' + source.slice(galleryEnd);
source = nativeDriverSource(source, path.join(base,'native-storage.mjs').replaceAll('\\','/'));
source = 'import { installDriverFontScale } from ' + JSON.stringify(path.join(base,'font-scale.mjs').replaceAll('\\','/')) + ';\n' + source;
if (!source.includes('const driverPreferences=driverNative.preferences;')) throw new Error('Font preference integration point missing');
source = source.replace('const driverPreferences=driverNative.preferences;', 'const driverPreferences=driverNative.preferences;\ninstallDriverFontScale(driverPreferences);');
source = applyPhotoRules(source,path.join(base,'photo-rules.mjs').replaceAll('\\','/'));
// Bound export memory: JSON/Base64 and bridge copies multiply the file size.
if (!source.includes('const MAX_TASKS_PER_PART = 100;') || !source.includes('const MAX_ESTIMATED_BYTES_PER_PART = 40 * 1024 * 1024;')) throw new Error('Export limits integration point missing');
source = source.replace('const MAX_TASKS_PER_PART = 100;', 'const MAX_TASKS_PER_PART = Number.MAX_SAFE_INTEGER;');
source = nativeExportSource(source);
if (!source.includes('await saveToGallery(blob, filename);')) throw new Error('Recovery backup integration point missing');
source = source.replace('await saveToGallery(blob, filename);', 'await saveNativeFile(blob, filename, true);');
// Open thumbnails in an in-app, screen-fitting preview.
const inlinePreview = "window.open('$" + "{p[i].previewURL}','_blank')";
const savedPreview = 'window.open(photo.previewURL, "_blank")';
if (!source.includes(inlinePreview) || !source.includes(savedPreview)) throw new Error('Photo preview integration point missing');
source = source.replaceAll(inlinePreview, "window.openDriverPhoto(this.src, () => window.retakeDriverPhoto($" + "{i}, this.closest('[data-task-key]').dataset.taskKey))")
  .replaceAll(savedPreview, 'window.openDriverPhoto(photo.previewURL, () => window.retakeDriverPhoto(Number(img.dataset.photoIndex), t._key))');
source = `import { installDriverPhotoRetake } from ${JSON.stringify(path.join(base,'photo-retake.mjs').replaceAll('\\','/'))};
installDriverPhotoRetake({
  getTask: taskKey => getTaskFromIndexedDB(taskKey),
  isBusy: () => PHOTO_CAPTURE_STARTING || PHOTO_CAPTURE_BUSY || CURRENT_TASK || SYNC_RUNNING || EXPORT_RUNNING || IS_DOWNLOADING || LOAD_IN_PROGRESS || Object.values(submitLock).some(Boolean),
  resolveStatus: task => resolveStatus(task),
  startPhoto: (index, taskKey) => window.startPhoto(index, taskKey)
});
` + source;
source = 'import ' + JSON.stringify(path.join(base,'photo-preview.mjs').replaceAll('\\','/')) + ';\n' + source;
// Native camera files stay on Android; only the resized JPEG crosses into the page.
const photoProcessorStart = source.indexOf('function compressImage(file, gps, takenAt) {');
const photoProcessorEnd = source.indexOf('  let CURRENT_TASK', photoProcessorStart);
if (photoProcessorStart < 0 || photoProcessorEnd < 0) throw new Error('Photo processor integration point missing');
source = source.slice(0, photoProcessorStart) + 'const compressImage = processNativePhoto;\n\n' + source.slice(photoProcessorEnd);
source = 'import { processNativePhoto, acknowledgeNativeCapture, nativeCameraRecovery, nativeCapturePreviewUrl } from ' + JSON.stringify(path.join(base,'native-camera.mjs').replaceAll('\\','/')) + ';\n' + source;
// Persist edits and the pending capture reference before Android backgrounds the app.
const captureStart = '    const capture = await window.captureDriverPhoto();';
if (!source.includes(captureStart)) throw new Error('Camera integration point missing');
source = source.replace(captureStart, '    saveFormCache({...loadFormCache(),...BILLING_CACHE});\n    await driverPreferences.flush();\n    const capture = await window.captureDriverPhoto({taskKey, photoIndex:index, driverId:DRIVER_ID, gps:LAST_KNOWN_GPS, takenAt:new Date().toISOString()});');
if (!source.includes('taskKey, photoIndex, blob, takenAt, gps, submitIntent: false')) throw new Error('Camera save integration point missing');
source = source.replace('taskKey, photoIndex, blob, takenAt, gps, submitIntent: false', 'taskKey, photoIndex, blob, takenAt, gps, submitIntent: false, captureRecoveryId:file.nativeCaptureId');
source = source.replace('    const previous = PHOTO_BUFFER[taskKey]?.[photoIndex];', '    await acknowledgeNativeCapture(file);\n    const previous = PHOTO_BUFFER[taskKey]?.[photoIndex];');
source = source.replace('    await restoreCapturedPhotoDetails();\n    reportInterruptedCapture();', '    const handledNativeCapture = await recoverInterruptedNativeCapture(true);\n    await restoreCapturedPhotoDetails();\n    if (!handledNativeCapture) reportInterruptedCapture();');
source = source.replace('  await loadTasks();\n})();', '  await loadTasks();\n  void recoverInterruptedNativeCapture();\n})();');
if (!source.includes('await recoverInterruptedNativeCapture(true)')) throw new Error('Camera startup recovery integration point missing');
source = 'import { createSyncedCaptureCleanup } from ' + JSON.stringify(path.join(base,'synced-capture-cleanup.mjs').replaceAll('\\','/')) + ';\n' + source;
source = 'import { createRecoveryNotice } from ' + JSON.stringify(path.join(base,'recovery-notice.mjs').replaceAll('\\','/')) + ';\n' + source;
source = 'import { createCaptureRecovery } from ' + JSON.stringify(path.join(base,'capture-recovery.mjs').replaceAll('\\','/')) + ';\n' + source;
source += `
var cameraRecoveryController,retainedPhotoNotice,syncedCaptureCleanupController;
function syncedCaptureCleanup() {
  return syncedCaptureCleanupController ||= createSyncedCaptureCleanup({camera:nativeCameraRecovery,storage:driverNative,
    driverId:()=>DRIVER_ID,events:()=>storageDiagnostic.events(),verifyRemote:verifyOldSyncedCapture,
    record:(event,details)=>{
      storageDiagnostic.record(event,details);
      if(event==='synced_recovery_photo_removed') {
        for(const prefix of ['retained-','review-']) {
          const item=document.getElementById(prefix+details.captureId),panel=item?.parentElement;
          item?.remove();if(panel&&!panel.children.length)panel.remove();
        }
      }
    }});
}
async function refreshSyncedCaptureState() {
  try {
    const rows=(await nativeCameraRecovery.pendingCaptures()).captures||[];
    const remaining=rows.filter(row=>String(row.driverId||'').trim().toUpperCase()===String(DRIVER_ID).trim().toUpperCase()&&row.fileBytes>0).length;
    window.DriverPhotoRecovery={remaining,failed:false};window.dispatchEvent(new Event('driver-photo-recovery'));
    if(!remaining){setStorageWarning('cameraRecovery','');retainedPhotoNotices().clear();}
  } catch(error) {storageDiagnostic.record('synced_recovery_cleanup_failed',{error:String(error)});}
}
async function verifyOldSyncedCapture(row) {
  if(!navigator.onLine)return null;
  let timer;
  try {
    const snapshot=await Promise.race([getDocFromServer(fsDoc(firestore,'TASK',row.taskKey)),new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Sync verification timed out')),10000);})]);
    if(!snapshot.exists()||snapshot.metadata.fromCache)return null;
    const task=snapshot.data();
    const stamp=value=>typeof value?.toMillis==='function'?value.toMillis():Date.parse(value);
    const completed=stamp(task.completedAt),taken=stamp(row.takenAt),photoTaken=stamp(task['photo'+row.photoIndex+'TakenAt']);
    const owner=String(task.completedBy||task.driverId||task.agentId||'').trim().toUpperCase();
    if(task.deleted===true || task.status!=='COMPLETED' || task.workStatus!=='completed' || owner!==String(row.driverId).trim().toUpperCase())return null;
    if(typeof task['photo'+row.photoIndex+'Url']!=='string' || !task['photo'+row.photoIndex+'Url'].toLowerCase().startsWith('https://') || !Number.isFinite(completed) || !Number.isFinite(taken) || !Number.isFinite(photoTaken) || photoTaken<taken || completed<taken)return null;
    return completed;
  } catch(error) {storageDiagnostic.record('synced_recovery_verification_failed',{captureId:row.captureId,error:String(error)});return null;}
  finally {clearTimeout(timer);}
}
function retainedPhotoNotices() {
  return retainedPhotoNotice ||= createRecoveryNotice({preferences:driverPreferences,owner:()=>DRIVER_ID,
    clearWarning:()=>setStorageWarning('cameraRecovery',''),exportDiagnostics:()=>exportDriverDiagnostics()});
}
async function recoverInterruptedNativeCapture(startup = false) {
  cameraRecoveryController ||= createCaptureRecovery({
    camera:nativeCameraRecovery, driverId:()=>DRIVER_ID,
    isBusy:()=>PHOTO_CAPTURE_STARTING || PHOTO_CAPTURE_BUSY || CURRENT_TASK || SYNC_RUNNING || EXPORT_RUNNING || IS_DOWNLOADING || LOAD_IN_PROGRESS || Object.values(submitLock).some(Boolean),
    onRecovered:async()=>{await restoreCapturedPhotoDetails();applyFiltersOnly();},
    onUnconfirmed:row=>offerNativePhotoReview(row),
    cleanupVerified:row=>syncedCaptureCleanup().cleanup(row),
    onBlocked:(row,result)=>retainedPhotoNotices().show(row,result),
    retryToken:async row=>{
      const [task,photo]=await Promise.all([getTaskFromIndexedDB(row.taskKey),driverNative.request({operation:'get',store:'photos',id:row.taskKey+'_'+row.photoIndex})]);
      return JSON.stringify([task?.status,task?.driverId,task?.finalized,task?.exported,task?.deleted,task?.updatedAt,photo.row?.sha256,row.gps,row.phase]);
    },
    onState:state=>{
      window.DriverPhotoRecovery=state;window.dispatchEvent(new Event('driver-photo-recovery'));
      if(!state.failed && state.remaining===0)retainedPhotoNotices().clear();
    },
    notify:message=>setStorageWarning('cameraRecovery',message),
    record:(event,details)=>{storageDiagnostic.record(event,details);storageDiagnostic.flush();if(event==='camera_recovery_complete' && details.remaining===0)setStorageWarning('cameraRecovery','');}
  });
  return cameraRecoveryController.run({startup});
}
document.addEventListener('visibilitychange',()=>{
  if(!document.hidden) for(const delay of [500,1500,4000]) setTimeout(()=>void recoverInterruptedNativeCapture(),delay);
});
function offerNativePhotoReview(row) {
  if(document.getElementById('review-'+row.captureId)) return;
  let panel=document.getElementById('nativePhotoRecovery');
  if(!panel) {
    panel=document.createElement('section');panel.id='nativePhotoRecovery';panel.setAttribute('role','status');
    panel.style.cssText='padding:12px;margin-bottom:12px;background:#fff5df;border:1px solid #e3bb65;border-radius:8px';
    document.getElementById('appHealthMount')?.after(panel);
    if(!panel.isConnected) document.body.prepend(panel);
  }
  const item=document.createElement('div');item.id='review-'+row.captureId;
  const text=document.createElement('p');text.textContent='A photo from an interrupted camera is waiting for confirmation (Photo '+row.photoIndex+').';
  void getTaskFromIndexedDB(row.taskKey).then(task=>{text.textContent='Review Photo '+row.photoIndex+' for '+(task?.CUSTOMERNAME || task?.customerName || row.taskKey)+'.';}).catch(()=>{});
  const review=document.createElement('button');review.type='button';review.textContent='Review photo';
  review.onclick=async()=>{
    if(PHOTO_CAPTURE_STARTING || PHOTO_CAPTURE_BUSY || CURRENT_TASK || LOAD_IN_PROGRESS || SYNC_RUNNING) return alert('Please wait for tasks or photo saving to finish, then review the photo again.');
    PHOTO_CAPTURE_STARTING=true;
    let preview;
    try { preview=await nativeCameraRecovery.previewCapture({captureId:row.captureId,driverId:DRIVER_ID}); }
    catch(error) { alert(error.message || 'Unable to preview photo. The original has been kept.');return; }
    finally { PHOTO_CAPTURE_STARTING=false; }
    const opened=window.openDriverPhoto(nativeCapturePreviewUrl(preview.path),async()=>{
      if(PHOTO_CAPTURE_STARTING || PHOTO_CAPTURE_BUSY || CURRENT_TASK || SYNC_RUNNING || LOAD_IN_PROGRESS) return alert('Please wait for the current operation. Your photo is still kept.');
      PHOTO_CAPTURE_STARTING=true;
      try {
        await nativeCameraRecovery.confirmRecovery({captureId:row.captureId,driverId:DRIVER_ID});
        const result=await nativeCameraRecovery.recoverCapture({captureId:row.captureId,driverId:DRIVER_ID});
        if(!['recovered','alreadySaved'].includes(result.status)) throw new Error(result.reason || 'Photo is kept for recovery.');
        await restoreCapturedPhotoDetails();item.remove();
        if(!panel.children.length) panel.remove();
      } catch(error) { alert(error.message || 'Photo recovery is pending. The file has been kept.'); }
      finally { PHOTO_CAPTURE_STARTING=false;applyFiltersOnly(); }
    },{actionLabel:'Use this photo',backLabel:'Keep for later',onClose:()=>nativeCameraRecovery.release({path:preview.path})});
    if(!opened) await nativeCameraRecovery.release({path:preview.path}).catch(()=>{});
  };
  item.append(text,review);panel.append(item);
}
async function exportDriverDiagnostics() {
  if(PHOTO_CAPTURE_STARTING || PHOTO_CAPTURE_BUSY || CURRENT_TASK) return alert('Finish saving your photo before exporting diagnostics.');
  try {
    storageDiagnostic.flush();
    const payload={version:VERSION,exportedAt:new Date().toISOString(),native:await nativeCameraRecovery.diagnostics(),appEvents:storageDiagnostic.events(),appHealth:window.DriverAppHealthSnapshot||null};
    await saveNativeFile(new Blob([JSON.stringify(payload,null,2)],{type:'application/json'}),'driver-diagnostics-'+Date.now()+'.json');
  } catch(error) { alert('Unable to export diagnostics. '+error.message); }
}
window.DriverExportDiagnostics=exportDriverDiagnostics;
`;


const settingsPrompt = /const choice = await nscaPrompt\(\s*`Settings[\s\S]*?Enter 1, 2 or 3`\s*\);/;
if (!settingsPrompt.test(source)) throw new Error('Settings action integration point missing');
source = source.replace(settingsPrompt, 'const choice = await chooseSettings();\n  if (choice === "4") { window.dispatchEvent(new Event("driver-check-updates")); return; }\n  if (choice === "5") { await exportDriverDiagnostics(); return; }');
source = source.replace('const choice = await chooseSettings();','const choice = await chooseSettings();\n  if (choice === "6") { driverProfile.open(); return; }');
source = `import { chooseSettings } from ${JSON.stringify(path.join(base,'settings-menu.mjs').replaceAll('\\','/'))};\n` + source;
source += `
import { installPullRefresh } from ${JSON.stringify(path.join(base,'pull-refresh.mjs').replaceAll('\\','/'))};
installPullRefresh({
  canRefresh: () => !SYNC_RUNNING && !EXPORT_RUNNING && !IS_DOWNLOADING && !LOAD_IN_PROGRESS && !PHOTO_CAPTURE_BUSY && !CURRENT_TASK && !Object.values(submitLock).some(Boolean),
  refresh: async () => {
    hideSyncProgress();
    setTaskWorkLocked(true);
    try {
      saveFormCache({...loadFormCache(),...BILLING_CACHE});
      await driverPreferences.flush();
      await loadTasks();
      await checkStorageQuota();
    } finally { setTaskWorkLocked(false); applyFiltersOnly(); }
  }
});
`;
await build({ stdin: { contents: source, resolveDir: root, sourcefile: 'driver-wip-inline.js' }, nodePaths: [path.join(base, 'node_modules')], bundle: true, format: 'esm', platform: 'browser', target: 'es2022', outfile: path.join(web, 'driver-app.js') });
html = html.replace(moduleMatch[0], '<script type="module" src="./driver-app.js"></script>');
await build({ entryPoints: [path.join(base, 'update-ui.mjs')], bundle: true, format: 'esm', platform: 'browser', target: 'es2022', outfile: path.join(web, 'driver-updates.js') });
html = html.replace('</body>', '<script type="module" src="./driver-updates.js"></script>\n</body>');
// Keep the Android home screen clear of development/storage notes and floating controls.
html = html.replace(/<div role="note"[^>]*>CAMERA TEST VERSION[^<]*<\/div>/, '');
const floatingSettings = /<button id="settingsBtn"[\s\S]*?<\/button>/;
if (!floatingSettings.test(html)) throw new Error('Settings button integration point missing');
html = html.replace(floatingSettings, '');
html = html.replace('<body>','<body class="driver-profile-web">').replace('</head>','<link rel="stylesheet" href="./driver-profile.css">\n</head>');
html = html.replace('</head>', '<link rel="stylesheet" href="./driver-newyear.css">\n</head>');
if (!html.includes('<script src="./driver-holiday.js"></script>')) throw new Error('Seasonal header integration point missing');
html = html.replace('<script src="./driver-holiday.js"></script>', '<script src="./driver-holiday.js"></script>\n<script type="module" src="./driver-newyear.js"></script>');
html = html.replace('<div id="appVersion"></div>', '<header class="apk-header"><div id="appVersion"></div><button id="settingsBtn" type="button" aria-label="Open settings" aria-haspopup="dialog" title="Settings"><svg aria-hidden="true" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m9.5 3-.7 2.2-1.7 1-2.3-.5-2.4 4.1 1.6 1.7v2L2.4 15l2.4 4.1 2.3-.5 1.7 1 .7 2.2h4.8l.7-2.2 1.7-1 2.3.5 2.4-4.1-1.6-1.6v-2l1.6-1.7L19 5.6l-2.3.5-1.7-1-.7-2.1z"/><circle cx="12" cy="12" r="3"/></svg></button></header>');
html = html.replace('</head>', `<style>
/* Keep full-width controls inside the viewport instead of adding padding to 100%. */
html{overflow-x:hidden;overscroll-behavior-x:none}
body{margin:0;min-width:0;max-width:100%}
*,*::before,*::after{box-sizing:border-box}
input,select,textarea{min-width:0;max-width:100%}
.task{overflow-wrap:anywhere}
.apk-header{display:grid;grid-template-columns:minmax(0,1fr) 48px;align-items:center;gap:10px;margin-bottom:12px}
.apk-header #appVersion{min-width:0;margin:0;padding:14px;border-radius:12px;background:#172033;color:#fff;text-align:left;font-size:14px;line-height:1.5;overflow-wrap:anywhere}
.apk-header #settingsBtn{position:static;display:grid;place-items:center;width:48px;height:48px;margin:0;box-sizing:border-box;padding:0;border:1px solid #cbd5e1;border-radius:12px;background:#fff;color:#172033;cursor:pointer}
.apk-header #settingsBtn:focus-visible{outline:3px solid #60a5fa;outline-offset:3px}
.apk-header #settingsBtn:disabled{opacity:.5;cursor:wait}
</style></head>`);
html = html.replace('</head>', '<style>body{font-size:calc(16px * var(--apk-font-scale, 1))}</style></head>');
await writeFile(path.join(web, 'index.html'), scaleFontDeclarations(html));
let viewer = await readFile(path.join(web, 'driver-storage-viewer.html'), 'utf8');
const viewerModule = viewer.match(/<script>([\s\S]*?)<\/script>/);
if (!viewerModule) throw new Error('Storage viewer script not found');
let viewerSource = viewerModule[1].replace('function exportDiagnosticReport()', 'async function exportDiagnosticReport()');
const reportStart = viewerSource.indexOf('      const url = URL.createObjectURL(blob);');
const reportEnd = viewerSource.indexOf('      URL.revokeObjectURL(url);', reportStart);
if (reportStart < 0 || reportEnd < 0) throw new Error('Storage report export not found');
viewerSource = nativeSave + viewerSource.slice(0, reportStart) + `
      const safeDriver = (currentDriver || 'UNKNOWN').replace(/[^a-z0-9_-]+/gi, '_');
      try {
        await saveNativeFile(blob, 'DEVICE_STORAGE_' + safeDriver + '_' + new Date().toISOString().slice(0, 10) + '.json');
      } catch (error) { alert(error.message); }
` + viewerSource.slice(reportEnd + '      URL.revokeObjectURL(url);'.length);
viewerSource = nativeViewerSource(viewerSource, path.join(base,'native-storage.mjs').replaceAll('\\','/'));
await build({ stdin: { contents: viewerSource, resolveDir: base, sourcefile: 'driver-viewer-inline.js' }, bundle: true, format: 'esm', platform: 'browser', target: 'es2022', outfile: path.join(web, 'driver-viewer.js') });
viewer = viewer.replace(viewerModule[0], '<script type="module" src="./driver-viewer.js"></script>').replaceAll('href="driver.html"', 'href="index.html"');
await writeFile(path.join(web, 'driver-storage-viewer.html'), viewer);
await build({ entryPoints: [path.join(base,'native-health.mjs')], bundle: true, format: 'iife', platform: 'browser', target: 'es2022', outfile: path.join(web,'driver-health-wip.js') });
console.log('Bundled full WIP driver and local libraries. Maps and server sync still require internet.');
