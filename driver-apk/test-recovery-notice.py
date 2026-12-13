from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
source=(root/'recovery-notice.mjs').read_text(encoding='utf-8').replace('export function','function')
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content('<div id="appHealthMount"></div>')
 page.add_script_tag(content=source+"""
 const saved=new Map();window.owner='driver';window.exports=0;window.flushFails=false;window.writes=[];
 const preferences={getItem:key=>saved.get(key)||null,setItem:(key,value)=>{writes.push(key);saved.set(key,value);},removeItem:key=>saved.delete(key),flush:async()=>{if(flushFails)throw new Error('Storage unavailable');}};
 const options={preferences,owner:()=>owner,clearWarning:()=>{},exportDiagnostics:async()=>{exports++;}};
 window.notice=createRecoveryNotice(options);
 window.row={captureId:'example',taskKey:'TASK_ONE',photoIndex:2,phase:'confirmed'};
 window.reason={status:'kept',reason:'Recovery kept aside: this task can no longer be edited by this driver'};
 window.showNotice=()=>notice.show(row,reason);
 window.remount=()=>{notice=createRecoveryNotice(options);showNotice();};
 """)
 page.evaluate('showNotice()');assert page.get_by_role('button',name='Okay',exact=True).is_visible()
 page.get_by_role('button',name='Export diagnostics',exact=True).click();assert page.evaluate('exports')==1
 page.get_by_role('button',name='Okay',exact=True).click();page.wait_for_function("!document.getElementById('retainedPhotoNotices')")
 page.evaluate('remount()');assert page.get_by_role('button',name='Okay',exact=True).count()==0,'Acknowledgement persists across controller restarts'
 assert all(key.startswith('camera-recovery-notice:') for key in page.evaluate('writes')),'Only notice preferences are written'
 page.evaluate("reason={status:'kept',reason:'A different problem'};showNotice()")
 assert page.get_by_role('button',name='Okay',exact=True).is_visible(),'Changed failures must not be suppressed'
 page.evaluate('flushFails=true');page.get_by_role('button',name='Okay',exact=True).click()
 page.wait_for_function("document.getElementById('retainedPhotoNotices').textContent.includes('Could not save')")
 assert page.get_by_role('button',name='Okay',exact=True).is_enabled()
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 assert not errors,errors
 browser.close()
print('PASS: retained photo acknowledgement persists, exports diagnostics, only changes notice settings, reappears for new failures and stays visible if saving fails.')
