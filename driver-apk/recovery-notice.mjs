export function createRecoveryNotice({preferences,owner,clearWarning,exportDiagnostics}) {
  const key=row=>'camera-recovery-notice:'+String(owner()).trim().toUpperCase()+':'+row.captureId;
  const signature=(row,result)=>JSON.stringify([row.taskKey,row.photoIndex,row.phase,result.reason||result.status]);
  return {
    show(row,result) {
      clearWarning();
      if(preferences.getItem(key(row))===signature(row,result))return;
      let panel=document.getElementById('retainedPhotoNotices');
      if(!panel) {
        panel=document.createElement('section');panel.id='retainedPhotoNotices';panel.setAttribute('aria-label','Retained camera photos');
        panel.style.cssText='padding:12px;margin:8px 0 12px;border:1px solid #e3bb65;border-radius:10px;background:#fff5df;color:#172033';
        document.getElementById('appHealthMount')?.after(panel);if(!panel.isConnected)document.body.prepend(panel);
      }
      if(document.getElementById('retained-'+row.captureId))return;
      const item=document.createElement('div');item.id='retained-'+row.captureId;
      const text=document.createElement('p');text.textContent='An earlier Photo '+row.photoIndex+' could not be added to its task. The photo file is still kept in the app.';
      const hint=document.createElement('p');hint.textContent='Okay hides this notice. It does not delete the photo. App health will still show it for your admin to check.';hint.style.fontSize='.9em';
      const actions=document.createElement('div');actions.style.cssText='display:flex;gap:8px;flex-wrap:wrap';
      const exportButton=document.createElement('button');exportButton.type='button';exportButton.textContent='Export diagnostics';
      exportButton.onclick=async()=>{exportButton.disabled=true;try {await exportDiagnostics();}finally {exportButton.disabled=false;}};
      const okay=document.createElement('button');okay.type='button';okay.textContent='Okay';
      okay.onclick=async()=>{
        okay.disabled=true;
        try {
          preferences.setItem(key(row),signature(row,result));await preferences.flush();
          item.remove();if(!panel.children.length)panel.remove();
        } catch(_) {
          preferences.removeItem(key(row));okay.disabled=false;
          hint.textContent='Could not save this choice. The photo is still kept. Try again.';
        }
      };
      for(const button of [exportButton,okay])button.style.cssText='min-height:44px;padding:10px 14px;border:0;border-radius:8px;background:#17436a;color:#fff;font:inherit';
      actions.append(exportButton,okay);item.append(text,hint,actions);panel.append(item);
    },
    clear() {document.getElementById('retainedPhotoNotices')?.remove();}
  };
}
