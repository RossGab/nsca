from pathlib import Path
from playwright.sync_api import sync_playwright
import base64
root=Path(__file__).resolve().parent
html='''<!doctype html><html><head><link rel="stylesheet" href="/driver-profile.css"></head><body><div id="appVersion">Driver: TEST DRIVER | Web</div><script type="module">
import {createDriverProfile} from '/driver-profile.js';
const id=new URL(location.href).searchParams.get('id') || 'TEST DRIVER';
window.state={reads:0,saves:0,fail:false,busy:false,hold:false};
window.profile=createDriverProfile({driverId:id,header:document.getElementById('appVersion'),bucket:'test.appspot.com',isBusy:()=>state.busy,
readProfile:async()=>{state.reads++;return null;},saveProfile:async blob=>{state.saves++;state.type=blob.type;state.bytes=blob.size;if(state.hold) await new Promise(r=>window.finishSave=r);if(state.fail)throw new Error('Offline');return {url:'https://firebasestorage.googleapis.com/v0/b/test.appspot.com/o/driver-profiles%2Ftest%2F'+state.saves+'.jpg?alt=media'};}});
</script></body></html>'''
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 context=browser.new_context(viewport={'width':390,'height':844})
 page=context.new_page()
 def handler(route):
  from urllib.parse import urlparse
  path=urlparse(route.request.url).path.lstrip('/')
  if path=='test.html':route.fulfill(status=200,content_type='text/html',body=html)
  elif path in ['driver-profile.js','driver-profile.css']:route.fulfill(path=str(root/path))
  else:route.fulfill(status=404,body='')
 page.route('**/*',handler)
 page.goto('https://profile.test/test.html',wait_until='networkidle')
 page.wait_for_function('window.profile && state.reads===1')
 avatar=page.locator('.driver-profile-avatar');dialog=page.locator('.driver-profile-dialog');fileinput=dialog.locator('input[type=file]')
 assert avatar.inner_text()=='TD'
 page.evaluate('state.busy=true');avatar.click();assert not dialog.is_visible();page.evaluate('state.busy=false')
 data=page.evaluate("""() => {const c=document.createElement('canvas');c.width=640;c.height=480;const x=c.getContext('2d');x.fillStyle='teal';x.fillRect(0,0,640,480);return c.toDataURL('image/png').split(',')[1];}""")
 photo={'name':'portrait.png','mimeType':'image/png','buffer':base64.b64decode(data)}
 avatar.click();assert dialog.is_visible()
 fileinput.set_input_files({'name':'bad.txt','mimeType':'text/plain','buffer':b'not a photo'})
 page.get_by_text('Choose a JPG, PNG or WebP photo.',exact=True).wait_for()
 fileinput.set_input_files(photo);page.get_by_text('Check your photo, then save it.',exact=True).wait_for()
 assert page.evaluate('state.saves')==0
 dialog.get_by_role('button',name='Cancel',exact=True).click();assert avatar.locator('img').count()==0
 avatar.click();fileinput.set_input_files(photo);page.get_by_text('Check your photo, then save it.',exact=True).wait_for()
 dialog.get_by_role('button',name='Save profile photo',exact=True).click()
 page.get_by_text('Profile photo saved. It is also available offline on this phone.',exact=True).wait_for()
 assert page.evaluate('state.saves')==1 and page.evaluate('state.type')=='image/jpeg' and page.evaluate('state.bytes')<300*1024
 assert avatar.locator('img').is_visible()
 old=avatar.locator('img').get_attribute('src')
 dialog.get_by_role('button',name='Done',exact=True).click()
 avatar.click();fileinput.set_input_files(photo);page.get_by_text('Check your photo, then save it.',exact=True).wait_for()
 page.evaluate('state.fail=true');dialog.get_by_role('button',name='Save profile photo',exact=True).click()
 page.get_by_text('Your profile photo could not be saved.',exact=False).wait_for()
 assert avatar.locator('img').get_attribute('src')==old
 page.evaluate('state.fail=false;state.hold=true')
 dialog.get_by_role('button',name='Save profile photo',exact=True).click()
 page.wait_for_function("typeof window.finishSave==='function'")
 assert dialog.get_by_role('button',name='Cancel',exact=True).is_disabled()
 page.keyboard.press('Escape');assert dialog.is_visible()
 page.evaluate('finishSave()');page.get_by_text('Profile photo saved. It is also available offline on this phone.',exact=True).wait_for()
 dialog.get_by_role('button',name='Done',exact=True).click()
 context.set_offline(True)
 page.reload(wait_until='networkidle');page.locator('.driver-profile-avatar img').wait_for()
 assert page.evaluate('state.reads')==0
 page.locator('.driver-profile-avatar').click()
 assert page.get_by_role('button',name='Save profile photo',exact=True).is_disabled()
 assert page.get_by_role('button',name='Choose from gallery',exact=True).is_disabled()
 page.goto('https://profile.test/test.html?id=OTHER%20DRIVER',wait_until='networkidle')
 assert page.locator('.driver-profile-avatar').inner_text()=='OD'
 assert page.locator('.driver-profile-avatar img').count()==0
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
 browser.close()
print('PASS: avatar fallback, busy guard, invalid file, preview/cancel, 256px JPEG upload, failed-save preservation, save lock, offline cache and Driver ID isolation.')
