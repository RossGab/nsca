let preferences;
let percent = 100;
const KEY = 'apkTextSizePercent';
export function normalizeFontPercent(value) {
  const number = Number(value);
  return Number.isFinite(number) ? Math.max(100, Math.min(150, Math.round(number / 5) * 5)) : 100;
}
export function installDriverFontScale(storage) {
  preferences = storage;
  percent = normalizeFontPercent(storage.getItem(KEY) ?? 100);
  document.documentElement.style.setProperty('--apk-font-scale', String(percent / 100));
}
export function getFontPercent() { return percent; }
export async function setFontPercent(value) {
  if (!preferences) throw new Error('App settings are still loading. Please retry.');
  const next = normalizeFontPercent(value);
  preferences.setItem(KEY, String(next));
  await preferences.flush();
  percent = next;
  document.documentElement.style.setProperty('--apk-font-scale', String(percent / 100));
  return percent;
}
