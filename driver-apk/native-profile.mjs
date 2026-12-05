import {registerPlugin,Capacitor} from '@capacitor/core';
const profile=registerPlugin('DriverProfile');
export async function pickNativeProfilePhoto(source) {
  const result=await profile.choose({camera:source==='camera'});
  if(result.cancelled) return null;
  try {
    const response=await fetch(Capacitor.convertFileSrc(result.path));
    if(!response.ok) throw new Error('Unable to read profile photo.');
    const blob=await response.blob();
    if(!blob.size || blob.size>10*1024*1024) throw new Error('Profile photo is unavailable. Please try again.');
    return new Blob([blob],{type:'image/jpeg'});
  } finally {await profile.release({path:result.path}).catch(()=>{});}
}
