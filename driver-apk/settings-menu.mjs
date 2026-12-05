import {getFontPercent, setFontPercent} from './font-scale.mjs';
import {scaleFontDeclarations} from './font-scale-css.mjs';
let active = false;
export function chooseSettings() {
  if (active) return Promise.resolve(null);
  active = true;
  return new Promise(resolve => {
    const previousFocus = document.activeElement;
    const previousOverflow = document.body.style.overflow;
    const overlay = document.createElement('div');
    overlay.className = 'apk-settings-overlay';
    overlay.innerHTML = '<section class="apk-settings-drawer" role="dialog" aria-modal="true" aria-labelledby="apkSettingsTitle"><header><h2 id="apkSettingsTitle">Settings</h2><button type="button" data-close aria-label="Close settings">✕</button></header><nav aria-label="Driver settings"><button type="button" data-action="1"><strong>Change Driver ID</strong><span>Switch the driver using this device</span></button><button type="button" data-action="2"><strong>Recover Tasks</strong><span>Restore completed tasks from backup files</span></button><button type="button" data-action="3"><strong>Check Device Storage</strong><span>View saved tasks and photos</span></button></nav></section>';
    overlay.querySelector('nav').insertAdjacentHTML('beforeend','<button type="button" data-action="6"><strong>Change profile photo</strong><span>Take or choose a photo, then adjust your thumbnail</span></button>');
    const style = document.createElement('style');
    overlay.querySelector('nav').insertAdjacentHTML('beforeend', '<button type="button" data-action="4"><strong>Check for updates</strong><span>Look for a newer version of this app</span></button><button type="button" data-action="5"><strong>Export diagnostics</strong><span>Save a report after a camera or restart problem</span></button>');
    style.textContent = '.apk-settings-overlay{position:fixed;inset:0;z-index:150000;background:#0f172a00;transition:background .2s ease}.apk-settings-drawer{position:absolute;right:0;top:0;bottom:0;width:min(340px,90vw);box-sizing:border-box;padding:calc(env(safe-area-inset-top,0px) + 20px) 20px 24px;background:#fff;color:#172033;box-shadow:-6px 0 24px #0002;transform:translateX(100%);transition:transform .2s ease;overflow-y:auto}.apk-settings-overlay.open{background:#0f172a88}.apk-settings-overlay.open .apk-settings-drawer{transform:translateX(0)}.apk-settings-drawer header{display:flex;align-items:center;justify-content:space-between;margin-bottom:24px}.apk-settings-drawer h2{margin:0;font-size:22px}.apk-settings-drawer [data-close]{min-width:44px;min-height:44px;border:0;background:#f1f5f9;border-radius:10px;color:#172033;font-size:20px}.apk-settings-drawer nav{display:grid;gap:12px}.apk-settings-drawer [data-action]{display:flex;flex-direction:column;gap:6px;min-height:76px;padding:16px;text-align:left;border:1px solid #e2e8f0;border-radius:12px;background:#f8fafc;color:#172033;font:16px Arial,sans-serif}.apk-settings-drawer span{font-size:13px;line-height:1.4;color:#64748b}.apk-settings-drawer button:focus-visible{outline:3px solid #2563eb;outline-offset:2px}@media(prefers-reduced-motion:reduce){.apk-settings-overlay,.apk-settings-drawer{transition:none}}';
    document.head.appendChild(style);
    // Override the driver page's global full-width button rule for the drawer header.
    style.textContent += '.apk-settings-drawer [data-close]{width:44px;flex:0 0 44px;margin:0;box-sizing:border-box}.apk-settings-drawer h2{flex:1;min-width:0;text-align:left}.apk-settings-drawer [data-action]{width:100%;margin:0;box-sizing:border-box}';
    const fontControl = document.createElement('section');
    fontControl.className = 'apk-font-control';
    fontControl.setAttribute('aria-label', 'Text size');
    fontControl.innerHTML = '<strong>Text size</strong><div class="apk-font-buttons"><button type="button" data-font-minus aria-label="Decrease text size by 5%">A?</button><output data-font-percent aria-live="polite"></output><button type="button" data-font-plus aria-label="Increase text size by 5%">A+</button></div><button type="button" data-font-reset>Reset to 100%</button><small>Changes in 5% steps</small>';
    overlay.querySelector('nav').appendChild(fontControl);
    style.textContent += '.apk-font-control{border:1px solid #e2e8f0;border-radius:12px;padding:14px;background:#f8fafc;font-size:16px}.apk-font-buttons{display:grid;grid-template-columns:1fr auto 1fr;align-items:center;gap:14px;margin-top:8px}.apk-font-control button{width:100%;min-height:44px;margin:0;padding:8px;border:1px solid #cbd5e1;border-radius:8px;background:#fff;color:#172033;font-size:16px}.apk-font-control button:disabled{opacity:.45}.apk-font-control [data-font-reset]{margin-top:8px}.apk-font-control small{display:block;margin-top:8px;font-size:12px;color:#64748b}';
    style.textContent = scaleFontDeclarations(style.textContent.replace('font:16px Arial', 'font:calc(16px * var(--apk-font-scale, 1)) Arial'));
    const minus = fontControl.querySelector('[data-font-minus]');
    const plus = fontControl.querySelector('[data-font-plus]');
    const reset = fontControl.querySelector('[data-font-reset]');
    function updateFontControls() {
      const current = getFontPercent();
      fontControl.querySelector('[data-font-percent]').textContent = `${current}%`;
      minus.disabled = current <= 100;
      plus.disabled = current >= 150;
      reset.disabled = current === 100;
    }
    async function changeFont(value) {
      minus.disabled = plus.disabled = reset.disabled = true;
      try { await setFontPercent(value); }
      catch (error) { alert(error.message || 'Unable to save text size. Please retry.'); }
      finally { updateFontControls(); }
    }
    minus.onclick = () => changeFont(getFontPercent() - 5);
    plus.onclick = () => changeFont(getFontPercent() + 5);
    reset.onclick = () => changeFont(100);
    updateFontControls();
    document.body.appendChild(overlay);
    document.body.style.overflow = 'hidden';
    let closed = false;
    history.pushState({ ...history.state, driverSettingsOpen: true }, '');
    function finish(choice) {
      if (closed) return;
      closed = true;
      document.removeEventListener('keydown', onKey);
      window.removeEventListener('popstate', onBack);
      overlay.classList.remove('open');
      if (history.state?.driverSettingsOpen) history.back();
      setTimeout(() => {
        overlay.remove(); style.remove();
        document.body.style.overflow = previousOverflow;
        previousFocus?.focus();
        active = false;
        resolve(choice);
      }, 200);
    }
    function onBack() { finish(null); }
    function onKey(event) {
      if (event.key === 'Escape') { event.preventDefault(); finish(null); }
      if (event.key === 'Tab') {
        const controls = [...overlay.querySelectorAll('button:not(:disabled)')];
        const first = controls[0], last = controls[controls.length - 1];
        if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
        else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
      }
    }
    overlay.addEventListener('click', event => {
      const action = event.target.closest('[data-action]');
      if (action) finish(action.dataset.action);
      else if (event.target === overlay || event.target.closest('[data-close]')) finish(null);
    });
    document.addEventListener('keydown', onKey);
    window.addEventListener('popstate', onBack);
    requestAnimationFrame(() => {
      if (closed) return;
      overlay.classList.add('open');
      overlay.querySelector('[data-close]').focus();
    });
  });
}
