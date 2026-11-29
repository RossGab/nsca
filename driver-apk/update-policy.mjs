export const repository = 'RossGab/nsca';
export function availableUpdate(manifest, installedCode) {
  if (!Number.isSafeInteger(installedCode) || installedCode < 1) return null;
  if (!manifest || manifest.appId !== 'com.nsca.driver.wip' || !Number.isSafeInteger(manifest.versionCode) || manifest.versionCode <= installedCode || manifest.versionCode > 2100000000) return null;
  if (typeof manifest.versionName !== 'string' || manifest.versionName.length > 60) return null;
  let url;
  try { url = new URL(manifest.apkUrl); } catch (_) { return null; }
  if (url.origin !== 'https://github.com' || url.username || url.password || url.search || url.hash || !/^\/RossGab\/nsca\/releases\/download\/driver-wip-v[0-9]+\/driver-wip\.apk$/.test(url.pathname)) return null;
  return { versionCode: manifest.versionCode, versionName: manifest.versionName, apkUrl: url.href, releaseNotes: updateReleaseNotes(manifest.releaseNotes) };
}

export function updateReleaseNotes(value) {
  if (typeof value !== 'string') return [];
  return value.slice(0, 6000).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '')
    .split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#'))
    .slice(0, 10).map(line => line.replace(/^(?:[-*]\s+|\d+[.)]\s+)/, '').slice(0, 300));
}
