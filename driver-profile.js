const CACHE_DB='nsca-driver-profile-cache';
const MAX_FILE_BYTES=10*1024*1024;

export function profileInitials(driverId) {
  return String(driverId || '').replace(/[_-]/g,' ').trim().split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0].toUpperCase()).join('') || 'D';
}
export function trustedProfileURL(value,bucket) {
  try {
    const url=new URL(value);
    return url.protocol==='https:' && url.hostname==='firebasestorage.googleapis.com' &&
      url.pathname.startsWith(`/v0/b/${bucket}/o/driver-profiles%2F`) ? url.href : null;
  } catch { return null; }
}
async function profileCache(mode,key,value) {
  const db=await new Promise((resolve,reject)=> {
    const request=indexedDB.open(CACHE_DB,1);
    request.onupgradeneeded=()=>request.result.createObjectStore('profiles');
    request.onsuccess=()=>resolve(request.result); request.onerror=()=>reject(request.error);
  });
  try {
    return await new Promise((resolve,reject)=> {
      const tx=db.transaction('profiles',mode); let result;
      const request=mode==='readonly' ? tx.objectStore('profiles').get(key) : tx.objectStore('profiles').put(value,key);
      request.onsuccess=()=>{result=request.result;};
      tx.oncomplete=()=>resolve(result); tx.onerror=tx.onabort=()=>reject(tx.error || new Error('Profile cache unavailable'));
    });
  } finally { db.close(); }
}
export async function loadProfileImage(file) {
  if(!file || !/^image\/(jpeg|png|webp)$/i.test(file.type)) throw new Error('Choose a JPG, PNG or WebP photo.');
  if(file.size>MAX_FILE_BYTES) throw new Error('Choose a photo smaller than 10 MB.');
  if(typeof createImageBitmap==='function') return createImageBitmap(file,{resizeWidth:768,resizeQuality:'high'});
  const url=URL.createObjectURL(file);
  try { return await new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(new Error('This photo could not be opened.'));image.src=url;}); }
  finally {URL.revokeObjectURL(url);}
}
export function profileCropBounds(crop) {
  const edge=Math.min(crop.width,crop.height)/Math.min(5,Math.max(1,crop.zoom));
  const x=Math.min(crop.width-edge,Math.max(0,crop.x-edge/2));
  const y=Math.min(crop.height-edge,Math.max(0,crop.y-edge/2));
  return {x,y,edge};
}
function drawCrop(canvas,crop) {
  const {x,y,edge}=profileCropBounds(crop);
  crop.x=x+edge/2;crop.y=y+edge/2;
  const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,256,256);
  context.drawImage(crop.image,x,y,edge,edge,0,0,256,256);
}
async function encodeCrop(crop) {
  const canvas=document.createElement('canvas');canvas.width=canvas.height=256;drawCrop(canvas,crop);
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));canvas.width=canvas.height=1;
  if(!blob || blob.size>300*1024) throw new Error('Unable to prepare this profile photo. Try another photo.');
  return blob;
}
export async function prepareProfilePhoto(file) {
  const image=await loadProfileImage(file);
  try {return await encodeCrop({image,width:image.width,height:image.height,x:image.width/2,y:image.height/2,zoom:1});}
  finally {image.close?.();}
}

export function createDriverProfile({driverId,header,readProfile,saveProfile,isBusy=()=>false,bucket,pickPhoto=null,historyBack=false}) {
  let currentURL=null,currentBlob=null,selected=null,busy=false,generation=0,dialogEpoch=0,drag=null;
  const avatar=document.createElement('button'); avatar.type='button'; avatar.className='driver-profile-avatar';
  avatar.setAttribute('aria-label','View or change profile photo'); avatar.title='Profile photo';
  const identity=document.createElement('span'); identity.className='driver-profile-identity';
  while(header.firstChild) identity.appendChild(header.firstChild);
  header.classList.add('driver-profile-header'); header.append(avatar,identity);
  const dialog=document.createElement('dialog'); dialog.className='driver-profile-dialog';
  dialog.setAttribute('aria-labelledby','driverProfileTitle');
  dialog.innerHTML='<h2 id="driverProfileTitle">Profile photo</h2><p class="driver-profile-owner"></p><div class="driver-profile-preview"></div><p>Choose a clear photo of yourself, then adjust how it looks in the circle.</p><div class="driver-profile-crop-controls" hidden><p>Drag the photo to centre your face. You can also use the arrow keys.</p><label>Zoom <output data-profile-zoom-value>100%</output><input data-profile-zoom type="range" min="1" max="5" step="0.05" value="1" aria-label="Profile photo zoom"></label><button type="button" data-profile-reset>Reset position</button></div><div class="driver-profile-choices"><button type="button" data-profile-camera>Take photo</button><button type="button" data-profile-gallery>Choose from gallery</button></div><button type="button" class="driver-profile-adjust" data-profile-adjust hidden>Adjust saved photo</button><p class="driver-profile-status" role="status"></p><div class="driver-profile-actions"><button type="button" data-profile-cancel>Cancel</button><button type="button" data-profile-save disabled>Save profile photo</button></div>';
  document.body.appendChild(dialog);
  dialog.querySelector('.driver-profile-owner').textContent=driverId;
  const preview=dialog.querySelector('.driver-profile-preview'),status=dialog.querySelector('.driver-profile-status');
  const save=dialog.querySelector('[data-profile-save]'),cancel=dialog.querySelector('[data-profile-cancel]');
  const choices=[...dialog.querySelectorAll('.driver-profile-choices button')];
  const controls=dialog.querySelector('.driver-profile-crop-controls'),zoom=dialog.querySelector('[data-profile-zoom]'),zoomValue=dialog.querySelector('[data-profile-zoom-value]'),adjust=dialog.querySelector('[data-profile-adjust]');
  let cropCanvas=null;
  const input=document.createElement('input'); input.type='file'; input.accept='image/jpeg,image/png,image/webp'; input.hidden=true; dialog.appendChild(input);
  function paint(element,url) {
    element.replaceChildren();
    if(url) { const img=document.createElement('img'); img.src=url; img.alt='Driver profile photo'; element.appendChild(img); }
    else element.textContent=profileInitials(driverId);
  }
  function lock(value) {
    busy=value; choices.forEach(button=>button.disabled=value || !navigator.onLine);
    controls.querySelectorAll('input,button').forEach(element=>element.disabled=value);
    adjust.disabled=value || !navigator.onLine; cancel.disabled=value; save.disabled=value || !selected || !navigator.onLine;
  }
  function clearSelection() {
    selected?.image.close?.();selected=null;drag=null;
    if(cropCanvas) {cropCanvas.width=cropCanvas.height=1;cropCanvas=null;}
    controls.hidden=true;preview.classList.remove('is-editing');input.value='';
  }
  function showCurrent(blob) {
    currentBlob=blob;adjust.hidden=!blob;
    if(currentURL) URL.revokeObjectURL(currentURL);
    currentURL=blob ? URL.createObjectURL(blob) : null; paint(avatar,currentURL);
    if(dialog.open && !selected && !busy) paint(preview,currentURL);
  }
  function blocked() { try {return isBusy();} catch {return true;} }
  function open() {
    if(busy || blocked() || dialog.open) return;
    clearSelection(); dialogEpoch++; paint(preview,currentURL);
    status.textContent=navigator.onLine ? 'Only your profile photo will change. Task photos stay unchanged.' : 'Your saved photo is available offline. Connect to the internet to change it.';
    lock(false); dialog.showModal();
    if(historyBack) history.pushState({...history.state,driverProfileOpen:true},'');
  }
  avatar.addEventListener('click',open);
  async function choosePhoto(source) {
    if(busy) return;
    if(!pickPhoto) {
      if(source==='camera') input.setAttribute('capture','user');else input.removeAttribute('capture');
      input.click();return;
    }
    lock(true);status.textContent='Opening profile photo…';
    try {const file=await pickPhoto(source);if(file) await prepareSelection(file);else status.textContent='No photo selected.';}
    catch(error) {status.textContent=error.message || 'Unable to choose a profile photo. Your tasks are unchanged.';}
    finally {lock(false);}
  }
  dialog.querySelector('[data-profile-camera]').addEventListener('click',()=>choosePhoto('camera'));
  dialog.querySelector('[data-profile-gallery]').addEventListener('click',()=>choosePhoto('gallery'));
  async function prepareSelection(file) {
    const epoch=dialogEpoch; lock(true); status.textContent='Preparing your photo…';
    try {
      const image=await loadProfileImage(file);
      if(!dialog.open || epoch!==dialogEpoch) {image.close?.();return;}
      startCrop(image); status.textContent='Check your photo, then save it.';
    } catch(error) { status.textContent=error.message || 'Unable to open that photo. Try another photo.'; }
    finally { lock(false); input.value=''; }
  }
  input.addEventListener('change',()=>{const file=input.files?.[0];if(file && !busy) void prepareSelection(file);});
  function redraw() {
    if(!selected || !cropCanvas) return;
    drawCrop(cropCanvas,selected);
    zoom.value=String(selected.zoom);zoomValue.textContent=Math.round(selected.zoom*100)+'%';
    zoom.setAttribute('aria-valuetext',Math.round(selected.zoom*100)+' percent');
  }
  function startCrop(image) {
    clearSelection();
    selected={image,width:image.width,height:image.height,x:image.width/2,y:image.height/2,zoom:1};
    if(!selected.width || !selected.height) {clearSelection();throw new Error('This photo could not be opened.');}
    cropCanvas=document.createElement('canvas');cropCanvas.width=cropCanvas.height=256;cropCanvas.tabIndex=0;
    cropCanvas.setAttribute('role','img');cropCanvas.setAttribute('aria-label','Circular profile preview. Drag to move the photo, or use arrow keys.');
    preview.replaceChildren(cropCanvas);preview.classList.add('is-editing');controls.hidden=false;
    cropCanvas.addEventListener('pointerdown',event=>{
      if(busy || !selected || drag || (event.pointerType==='mouse' && event.button!==0)) return;
      drag={id:event.pointerId,x:event.clientX,y:event.clientY};cropCanvas.setPointerCapture(event.pointerId);event.preventDefault();
    });
    cropCanvas.addEventListener('pointermove',event=>{
      if(busy || !selected || !drag || drag.id!==event.pointerId) return;
      const edge=profileCropBounds(selected).edge;
      const size=cropCanvas.getBoundingClientRect().width;
      selected.x-=(event.clientX-drag.x)*edge/size;selected.y-=(event.clientY-drag.y)*edge/size;
      drag.x=event.clientX;drag.y=event.clientY;redraw();
    });
    const endDrag=event=>{if(drag?.id===event.pointerId) drag=null;};
    cropCanvas.addEventListener('pointerup',endDrag);cropCanvas.addEventListener('pointercancel',endDrag);cropCanvas.addEventListener('lostpointercapture',endDrag);
    cropCanvas.addEventListener('keydown',event=>{
      if(busy || !selected || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown'].includes(event.key)) return;
      event.preventDefault();const step=profileCropBounds(selected).edge*(event.shiftKey ? .12 : .03);
      if(event.key==='ArrowLeft') selected.x+=step;if(event.key==='ArrowRight') selected.x-=step;
      if(event.key==='ArrowUp') selected.y+=step;if(event.key==='ArrowDown') selected.y-=step;redraw();
    });
    redraw();
  }
  zoom.addEventListener('input',()=>{if(selected && !busy) {selected.zoom=Number(zoom.value);redraw();}});
  dialog.querySelector('[data-profile-reset]').addEventListener('click',()=>{
    if(!selected || busy) return;
    selected.zoom=1;selected.x=selected.width/2;selected.y=selected.height/2;redraw();
  });
  adjust.addEventListener('click',async()=>{
    if(busy || !currentBlob) return;
    lock(true);status.textContent='Preparing your photo?';
    try {startCrop(await loadProfileImage(currentBlob));status.textContent='Check your photo, then save it.';}
    catch {status.textContent='Unable to adjust this photo. Please choose it from your gallery again.';}
    finally {lock(false);}
  });
  save.addEventListener('click',async()=> {
    if(busy || !selected || blocked()) return;
    if(!navigator.onLine) {status.textContent='Connect to the internet before saving your profile photo.';return;}
    generation++; lock(true); status.textContent='Saving profile photo…';
    try {
      const blob=await encodeCrop(selected);
      const profile=await saveProfile(blob);
      showCurrent(blob);
      let cached=true;
      try { await profileCache('readwrite',driverId,{blob,url:profile.url}); } catch {cached=false;}
      clearSelection(); paint(preview,currentURL);
      status.textContent=cached ? 'Profile photo saved. It is also available offline on this phone.' : 'Profile photo saved online. The offline copy could not be saved on this phone.';
      cancel.textContent='Done';
    } catch(error) {
      status.textContent=error?.code==='storage/unauthorized' || error?.code==='permission-denied'
        ? 'Photo upload is not allowed by the current access settings. Contact your administrator.'
        : 'Your profile photo could not be saved. Your tasks are unchanged. Check your connection and try again.';
    } finally {lock(false);}
  });
  cancel.addEventListener('click',()=>{if(!busy) dialog.close();});
  dialog.addEventListener('cancel',event=>{if(busy) event.preventDefault();});
  dialog.addEventListener('close',()=>{
    dialogEpoch++;clearSelection();paint(preview,null);cancel.textContent='Cancel';
    if(historyBack && history.state?.driverProfileOpen) history.back();
  });
  if(historyBack) window.addEventListener('popstate',()=>{
    if(!dialog.open || history.state?.driverProfileOpen) return;
    if(busy) history.pushState({...history.state,driverProfileOpen:true},'');else dialog.close();
  });
  window.addEventListener('online',()=>{if(dialog.open && !busy) lock(false);});
  window.addEventListener('offline',()=>{if(dialog.open && !busy) lock(false);});
  paint(avatar,null);
  async function initialize() {
    const initialGeneration=generation;
    let cached;
    try {cached=await profileCache('readonly',driverId);} catch {}
    if(generation!==initialGeneration) return;
    if(cached?.blob instanceof Blob && cached.blob.size<=300*1024) showCurrent(cached.blob);
    if(!navigator.onLine) return;
    try {
      const profile=await readProfile();
      if(generation!==initialGeneration) return;
      const url=trustedProfileURL(profile?.url,bucket);
      if(!url || (cached?.url===url && cached?.blob)) return;
      const response=await fetch(url,{credentials:'omit',signal:AbortSignal.timeout(15000)});
      if(!response.ok) return;
      const blob=await response.blob();
      if(blob.size>300*1024 || !blob.type.startsWith('image/') || generation!==initialGeneration) return;
      showCurrent(blob);
      try {await profileCache('readwrite',driverId,{blob,url});} catch {}
    } catch { /* Profile loading must never stop tasks or camera use. */ }
  }
  void initialize();
  return {open};
}
