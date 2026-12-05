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
export async function prepareProfilePhoto(file) {
  if(!file || !/^image\/(jpeg|png|webp)$/i.test(file.type)) throw new Error('Choose a JPG, PNG or WebP photo.');
  if(file.size>MAX_FILE_BYTES) throw new Error('Choose a photo smaller than 10 MB.');
  let image,temporaryURL;
  try {
    if(typeof createImageBitmap==='function') image=await createImageBitmap(file,{resizeWidth:512,resizeQuality:'high'});
    else {
      temporaryURL=URL.createObjectURL(file);
      image=await new Promise((resolve,reject)=>{const img=new Image();img.onload=()=>resolve(img);img.onerror=()=>reject(new Error('This photo could not be opened.'));img.src=temporaryURL;});
    }
    const width=image.width || image.naturalWidth,height=image.height || image.naturalHeight;
    if(!width || !height) throw new Error('This photo could not be opened.');
    const edge=Math.min(width,height),canvas=document.createElement('canvas'); canvas.width=canvas.height=256;
    const context=canvas.getContext('2d'); context.fillStyle='#fff'; context.fillRect(0,0,256,256);
    context.drawImage(image,(width-edge)/2,(height-edge)/2,edge,edge,0,0,256,256);
    const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',0.82));
    canvas.width=canvas.height=1;
    if(!blob || blob.size>300*1024) throw new Error('Unable to prepare this profile photo. Try another photo.');
    return blob;
  } finally { image?.close?.(); if(temporaryURL) URL.revokeObjectURL(temporaryURL); }
}

export function createDriverProfile({driverId,header,readProfile,saveProfile,isBusy=()=>false,bucket}) {
  let currentURL=null,selectedURL=null,selected=null,busy=false,generation=0,dialogEpoch=0;
  const avatar=document.createElement('button'); avatar.type='button'; avatar.className='driver-profile-avatar';
  avatar.setAttribute('aria-label','View or change profile photo'); avatar.title='Profile photo';
  const identity=document.createElement('span'); identity.className='driver-profile-identity';
  while(header.firstChild) identity.appendChild(header.firstChild);
  header.classList.add('driver-profile-header'); header.append(avatar,identity);
  const dialog=document.createElement('dialog'); dialog.className='driver-profile-dialog';
  dialog.setAttribute('aria-labelledby','driverProfileTitle');
  dialog.innerHTML='<h2 id="driverProfileTitle">Profile photo</h2><p class="driver-profile-owner"></p><div class="driver-profile-preview"></div><p>Choose a clear photo of yourself. The photo will be cropped to a square.</p><div class="driver-profile-choices"><button type="button" data-profile-camera>Take photo</button><button type="button" data-profile-gallery>Choose from gallery</button></div><p class="driver-profile-status" role="status"></p><div class="driver-profile-actions"><button type="button" data-profile-cancel>Cancel</button><button type="button" data-profile-save disabled>Save profile photo</button></div>';
  document.body.appendChild(dialog);
  dialog.querySelector('.driver-profile-owner').textContent=driverId;
  const preview=dialog.querySelector('.driver-profile-preview'),status=dialog.querySelector('.driver-profile-status');
  const save=dialog.querySelector('[data-profile-save]'),cancel=dialog.querySelector('[data-profile-cancel]');
  const choices=[...dialog.querySelectorAll('.driver-profile-choices button')];
  const input=document.createElement('input'); input.type='file'; input.accept='image/jpeg,image/png,image/webp'; input.hidden=true; dialog.appendChild(input);
  function paint(element,url) {
    element.replaceChildren();
    if(url) { const img=document.createElement('img'); img.src=url; img.alt='Driver profile photo'; element.appendChild(img); }
    else element.textContent=profileInitials(driverId);
  }
  function lock(value) { busy=value; choices.forEach(button=>button.disabled=value || !navigator.onLine); cancel.disabled=value; save.disabled=value || !selected || !navigator.onLine; }
  function clearSelection() {
    selected=null; if(selectedURL) URL.revokeObjectURL(selectedURL); selectedURL=null; input.value='';
  }
  function showCurrent(blob) {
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
  }
  avatar.addEventListener('click',open);
  dialog.querySelector('[data-profile-camera]').addEventListener('click',()=>{input.setAttribute('capture','user');input.click();});
  dialog.querySelector('[data-profile-gallery]').addEventListener('click',()=>{input.removeAttribute('capture');input.click();});
  input.addEventListener('change',async()=> {
    const file=input.files?.[0]; if(!file || busy) return;
    const epoch=dialogEpoch; lock(true); status.textContent='Preparing your photo…';
    try {
      const blob=await prepareProfilePhoto(file);
      if(!dialog.open || epoch!==dialogEpoch) return;
      clearSelection(); selected=blob; selectedURL=URL.createObjectURL(blob); paint(preview,selectedURL); status.textContent='Check your photo, then save it.';
    } catch(error) { status.textContent=error.message || 'Unable to open that photo. Try another photo.'; }
    finally { lock(false); input.value=''; }
  });
  save.addEventListener('click',async()=> {
    if(busy || !selected || blocked()) return;
    if(!navigator.onLine) {status.textContent='Connect to the internet before saving your profile photo.';return;}
    generation++; lock(true); status.textContent='Saving profile photo…';
    try {
      const blob=selected;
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
  dialog.addEventListener('close',()=>{dialogEpoch++;clearSelection();paint(preview,null);cancel.textContent='Cancel';});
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
