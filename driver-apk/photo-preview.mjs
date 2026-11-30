import {scaleFontDeclarations} from './font-scale-css.mjs';
// Keep full photos inside the APK and let Android Back dismiss the preview.
let activePreview;
window.openDriverPhoto = function (url, onRetake, options = {}) {
  if (!url || activePreview) return false;
  const previousFocus = document.activeElement;
  const previousOverflow = document.body.style.overflow;
  const overlay = document.createElement('div');
  overlay.setAttribute('role', 'dialog');
  overlay.setAttribute('aria-modal', 'true');
  overlay.setAttribute('aria-label', 'Full photo');
  overlay.style.cssText = 'position:fixed;inset:0;z-index:100010;background:#111;display:flex;flex-direction:column;padding:16px;gap:12px;box-sizing:border-box;';
  const back = document.createElement('button');
  back.type = 'button';
  back.textContent = options.backLabel || '← Back to task';
  back.style.cssText = 'flex:0 0 auto;align-self:flex-start;width:auto;min-height:48px;margin:0;padding:10px 18px;background:#fff;color:#172033;border:0;border-radius:10px;font-size:16px;';
  const photo = document.createElement('img');
  photo.alt = 'Captured task photo';
  photo.style.cssText = 'display:block;flex:1 1 0;width:100%;height:0;min-height:0;max-width:100%;max-height:none;object-fit:contain;object-position:center;margin:0;padding:0;border:0;border-radius:0;transform:none;';
  back.style.cssText = scaleFontDeclarations(back.style.cssText);
  photo.src = url;
  const retake = document.createElement('button');
  retake.type = 'button';
  retake.textContent = options.actionLabel || 'Retake photo';
  retake.style.cssText = 'flex:0 0 auto;min-height:48px;margin:0;padding:12px 18px;background:#1671c5;color:#fff;border:0;border-radius:10px;font-size:16px;';
  retake.style.cssText = scaleFontDeclarations(retake.style.cssText);
  retake.hidden = typeof onRetake !== 'function';
  let pendingRetake = null;
  overlay.append(back, photo, retake);
  function cleanup() {
    if (activePreview !== cleanup) return;
    activePreview = null;
    window.removeEventListener('popstate', cleanup);
    document.removeEventListener('keydown', onKey);
    overlay.remove();
    document.body.style.overflow = previousOverflow;
    if (previousFocus?.isConnected) previousFocus.focus();
    if (typeof options.onClose === 'function') Promise.resolve().then(options.onClose).catch(() => {});
    const action = pendingRetake;
    pendingRetake = null;
    if (action) Promise.resolve().then(action).catch(error => alert(error.message || 'Unable to retake photo. Please retry.'));
  }
  function close() {
    if (history.state?.driverPhotoPreview) history.back();
    else cleanup();
  }
  function onKey(event) {
    if (event.key === 'Escape') { event.preventDefault(); close(); }
    if (event.key === 'Tab') {
      event.preventDefault();
      const buttons = retake.hidden ? [back] : [back, retake];
      const index = buttons.indexOf(document.activeElement);
      buttons[(index + (event.shiftKey ? -1 : 1) + buttons.length) % buttons.length].focus();
    }
  }
  back.onclick = close;
  retake.onclick = () => {
    if (retake.disabled || typeof onRetake !== 'function') return;
    retake.disabled = true;
    pendingRetake = onRetake;
    close();
  };
  activePreview = cleanup;
  history.pushState({ ...history.state, driverPhotoPreview: true }, '');
  window.addEventListener('popstate', cleanup);
  document.addEventListener('keydown', onKey);
  document.body.style.overflow = 'hidden';
  document.body.append(overlay);
  back.focus();
  return true;
};
