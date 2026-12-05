function initials(value) {
  return String(value || '').replace(/[_-]/g,' ').trim().split(/\s+/).filter(Boolean).slice(0,2).map(word=>word[0].toUpperCase()).join('') || 'D';
}
function safePhoto(value,bucket) {
  try {
    const url=new URL(value);
    return url.protocol==='https:' && url.hostname==='firebasestorage.googleapis.com' &&
      url.pathname.startsWith(`/v0/b/${bucket}/o/driver-profiles%2F`) ? url.href : null;
  } catch {return null;}
}
export function createAdminDriverPhotos({getDrivers,bucket}) {
  let source=null,records=new Map(),dialog;
  function record(driver) {
    const data=getDrivers() || {};
    if(data!==source) {
      source=data;records=new Map();
      for(const [id,entry] of Object.entries(data)) {
        records.set(id.trim().toUpperCase(),entry);
        if(entry.driverCode) records.set(String(entry.driverCode).trim().toUpperCase(),entry);
      }
    }
    return records.get(String(driver).trim().toUpperCase()) || {};
  }
  function showPhoto(driver,name,url) {
    if(!dialog) {
      dialog=document.createElement('dialog');dialog.className='admin-driver-photo-dialog';
      dialog.setAttribute('aria-labelledby','adminDriverPhotoTitle');
      dialog.innerHTML='<div class="admin-driver-photo-heading"><h2 id="adminDriverPhotoTitle">Driver profile photo</h2><form method="dialog"><button type="submit">Close photo</button></form></div><p class="admin-driver-photo-name"></p><div class="admin-driver-photo-image"></div><p class="admin-driver-photo-message" role="status"></p>';
      document.body.appendChild(dialog);
      dialog.addEventListener('close',()=>dialog.querySelector('.admin-driver-photo-image').replaceChildren());
    }
    dialog.querySelector('.admin-driver-photo-name').textContent=name && name!==driver ? `${name} · ${driver}` : driver;
    const message=dialog.querySelector('.admin-driver-photo-message');message.textContent='';
    const image=document.createElement('img');image.alt=`Profile photo of ${name || driver}`;image.referrerPolicy='no-referrer';
    image.addEventListener('error',()=>{image.remove();message.textContent='Photo unavailable. Please check your connection and try again.';},{once:true});
    image.src=url;dialog.querySelector('.admin-driver-photo-image').replaceChildren(image);
    if(!dialog.open) dialog.showModal();
  }
  function mount(container,driver,{showName=false}={}) {
    const id=String(driver || '').trim();
    container.dataset.adminDriverPhotoId=id;container.dataset.adminDriverShowName=String(showName);
    const data=record(id),url=safePhoto(data.profilePhotoURL,bucket),name=String(data.name || '').trim();
    const identity=document.createElement('div');identity.className='admin-driver-identity';
    const avatar=document.createElement(url ? 'button' : 'span');avatar.className='admin-driver-avatar';
    const fallback=()=>{avatar.replaceChildren(document.createTextNode(initials(name || id)));avatar.setAttribute('aria-label',`No profile photo for ${name || id}`);if(avatar.tagName==='BUTTON') {avatar.disabled=true;avatar.removeAttribute('title');}};
    if(url) {
      avatar.type='button';avatar.title='View profile photo';avatar.setAttribute('aria-label',`View profile photo of ${name || id}`);
      const image=document.createElement('img');image.alt='';image.loading='lazy';image.decoding='async';image.referrerPolicy='no-referrer';image.width=image.height=36;
      image.addEventListener('error',fallback,{once:true});image.src=url;avatar.appendChild(image);
      avatar.addEventListener('click',event=>{event.stopPropagation();if(!avatar.disabled) showPhoto(id,name,url);});
    } else {fallback();avatar.setAttribute('role','img');}
    const text=document.createElement('div');text.className='admin-driver-name';
    const label=document.createElement('span');label.textContent=id; text.appendChild(label);
    if(showName && name && name.toUpperCase()!==id.toUpperCase()) {const full=document.createElement('small');full.textContent=name;text.appendChild(full);}
    identity.append(avatar,text);container.replaceChildren(identity);
  }
  function refresh() {
    document.querySelectorAll('[data-admin-driver-photo-id]').forEach(container=>mount(container,container.dataset.adminDriverPhotoId,{showName:container.dataset.adminDriverShowName==='true'}));
  }
  return {mount,refresh};
}
