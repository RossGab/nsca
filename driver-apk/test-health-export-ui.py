from pathlib import Path
from playwright.sync_api import sync_playwright
import re
root=Path(__file__).resolve().parent
helpers=(root/'health-status.mjs').read_text(encoding='utf-8').replace('export function','function')+'\n'+(root/'health-summary.mjs').read_text(encoding='utf-8').replace('export function','function')
source=(root/'native-health.mjs').read_text(encoding='utf-8');source=re.sub(r'^import .*?;\s*','',source,flags=re.M)
setup="""
window.failStorage=true;window.exports=0;
window.DriverNativeStorage={preferences:{getItem:()=> 'D001'},request:async()=>{if(window.failStorage)throw new Error('Health check timed out');return {freeBytes:1000000000,pendingUploads:0,tasks:1,photos:1};}};
window.DriverExportDiagnostics=async()=>{window.exports++;await new Promise(resolve=>window.finishExport=resolve);};
const registerPlugin=()=>({health:async()=>{throw new Error('Phone check unavailable');}});
"""
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':390,'height':844});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 page.set_content('<div id="appHealthMount"></div><div id="deliveryReadinessBanner" data-state="ready"></div>')
 page.add_script_tag(content=setup+helpers+'\n'+source)
 page.wait_for_function("document.querySelector('[data-label]').textContent.includes('Failed')")
 page.locator('#appHealthButton').click();button=page.locator('#appHealthExportDiagnostics');assert button.is_visible()
 assert page.evaluate('DriverAppHealthSnapshot.storageError')=='Health check timed out'
 button.click();assert button.is_disabled();assert page.evaluate('exports')==1
 page.evaluate("document.getElementById('appHealthExportDiagnostics').onclick()")
 assert page.evaluate('exports')==1,'Repeated taps must not create concurrent exports'
 page.evaluate('finishExport()');page.wait_for_function("!document.getElementById('appHealthExportDiagnostics').disabled")
 page.evaluate('failStorage=false');page.locator('#appHealthButton').click();page.locator('#appHealthButton').click()
 page.wait_for_function("DriverAppHealthSnapshot.storageError===null")
 assert button.is_hidden(),'Export shortcut should disappear once no check is failed'
 page.evaluate("window.DriverPhotoRecovery={remaining:1,failed:false};dispatchEvent(new Event('driver-photo-recovery'))")
 assert button.is_visible()
 assert 'Needs attention' in page.locator('[data-label]').inner_text()
 assert '1 kept aside' in page.locator('#appHealthPanel').inner_text()
 page.evaluate("window.DriverPhotoRecovery={remaining:0,failed:false};dispatchEvent(new Event('driver-photo-recovery'))")
 assert button.is_hidden()

 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 assert not errors,errors
 browser.close()
print('PASS: failed health shows export, records failure reason, reuses existing export, blocks duplicate taps and hides after recovery.')
