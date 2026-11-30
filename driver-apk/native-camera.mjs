import { registerPlugin, Capacitor } from '@capacitor/core';
const camera = registerPlugin('DriverCamera');

window.captureDriverPhoto = async context => {
  const result = await camera.capture(context);
  return result.cancelled ? null : { file: { nativeCameraPath: result.path, nativeCaptureId: result.captureId } };
};

export async function processNativePhoto(file, gps, takenAt) {
  if (!file?.nativeCameraPath) throw new Error('Please take the photo again with the phone camera.');
  let output;
  try {
    output = await camera.process({ path: file.nativeCameraPath, captureId:file.nativeCaptureId,
      latitude: gps.latitude, longitude: gps.longitude, takenAt });
    const response = await fetch(Capacitor.convertFileSrc(output.path));
    if (!response.ok) throw new Error('Unable to read processed photo.');
    const blob = await response.blob();
    if (!blob.size) throw new Error('The processed photo is empty. Please retake it.');
    return blob;
  } finally {
    if (output?.path) await camera.release({ path: output.path }).catch(() => {});
  }
}

export const nativeCameraRecovery = camera;
export async function acknowledgeNativeCapture(file) {
  if (!file?.nativeCaptureId) return;
  try { await camera.acknowledgeCapture({captureId:file.nativeCaptureId}); }
  catch (error) { window.DriverStorageDiagnostics?.record('camera_acknowledgement_pending', {captureId:file.nativeCaptureId,error:String(error)}); }
}

export const nativeCapturePreviewUrl = path => Capacitor.convertFileSrc(path);
