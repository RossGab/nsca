from pathlib import Path
from playwright.sync_api import sync_playwright
import base64
root=Path(__file__).resolve().parent
html='''<!doctype html><html><head><style>body{font-family:Arial;background:#f4f4f4;padding:10px}img{width:100%;margin-top:8px;border-radius:6px}button{width:100%;padding:10px;margin-top:6px}</style><link rel="stylesheet" href="/driver-holiday.css"><link rel="stylesheet" href="/driver-profile.css"></head><body class="driver-profile-web"><button id="settingsBtn" aria-label="Settings">&#9881;</button><div id="appVersion">Driver: TEST DRIVER<br>Web profile preview</div><script src="/driver-holiday.js"></script><script type="module">
import {createDriverProfile} from '/driver-profile.js';
const id=new URL(location.href).searchParams.get('id') || 'TEST DRIVER';
window.state={reads:0,saves:0,fail:false,busy:false,hold:false};
window.profile=createDriverProfile({driverId:id,header:document.getElementById('appVersion'),bucket:'test.appspot.com',historyBack:new URL(location.href).searchParams.has('native'),pickPhoto:new URL(location.href).searchParams.has('native') ? async source=>{state.sources=(state.sources||[]).concat(source);return window.nativeFile || null;} : null,isBusy:()=>state.busy,
readProfile:async()=>{state.reads++;return null;},saveProfile:async blob=>{state.saves++;state.blob=blob;state.type=blob.type;state.bytes=blob.size;if(state.hold) await new Promise(r=>window.finishSave=r);if(state.fail)throw new Error('Offline');return {url:'https://firebasestorage.googleapis.com/v0/b/test.appspot.com/o/driver-profiles%2Ftest%2F'+state.saves+'.jpg?alt=media'};}});
</script></body></html>'''
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 context=browser.new_context(viewport={'width':390,'height':844})
 page=context.new_page()
 def handler(route):
  from urllib.parse import urlparse
  path=urlparse(route.request.url).path.lstrip('/')
  if path=='test.html':route.fulfill(status=200,content_type='text/html',body=html)
  elif path in ['driver-profile.js','driver-profile.css','driver-holiday.js','driver-holiday.css','driver-holiday-header.png']:route.fulfill(path=str(root/path))
  else:route.fulfill(status=404,body='')
 page.route('**/*',handler)
 page.goto('https://profile.test/test.html',wait_until='networkidle')
 page.wait_for_function('window.profile && state.reads===1')
 avatar=page.locator('.driver-profile-avatar');dialog=page.locator('.driver-profile-dialog');fileinput=dialog.locator('input[type=file]')
 assert avatar.inner_text()=='TD'
 page.evaluate('state.busy=true');avatar.click();assert not dialog.is_visible();page.evaluate('state.busy=false')
 data=page.evaluate("""() => {const c=document.createElement('canvas');c.width=640;c.height=480;const x=c.getContext('2d');x.fillStyle='red';x.fillRect(0,0,160,480);x.fillStyle='blue';x.fillRect(160,0,320,480);x.fillStyle='green';x.fillRect(480,0,160,480);return c.toDataURL('image/png').split(',')[1];}""")
 photo={'name':'portrait.png','mimeType':'image/png','buffer':base64.b64decode(data)}
 avatar.click();assert dialog.is_visible()
 fileinput.set_input_files({'name':'bad.txt','mimeType':'text/plain','buffer':b'not a photo'})
 page.get_by_text('Choose a JPG, PNG or WebP photo.',exact=True).wait_for()
 fileinput.set_input_files(photo);page.get_by_text('Check your photo, then save it.',exact=True).wait_for()
 crop=dialog.locator('.driver-profile-preview canvas')
 zoom=dialog.get_by_role('slider',name='Profile photo zoom')
 original=crop.evaluate('(c)=>c.toDataURL()')
 zoom.evaluate('(input)=>{input.value=3;input.dispatchEvent(new Event("input",{bubbles:true}));}')
 assert dialog.locator('[data-profile-zoom-value]').inner_text()=='300%'
 before=crop.evaluate('(c)=>c.toDataURL()')
 box=crop.bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']/2
 page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+170,y,steps=5);page.mouse.up()
 assert crop.evaluate('(c)=>c.toDataURL()')!=before,'Dragging must change framing'
 moved=crop.evaluate('(c)=>c.toDataURL()');crop.focus();page.keyboard.press('ArrowLeft')
 assert crop.evaluate('(c)=>c.toDataURL()')!=moved,'Keyboard repositioning must work'
 dialog.get_by_role('button',name='Reset position').click()
 assert zoom.input_value()=='1'
 reset_pixels=crop.evaluate('(c)=>[12,128,244].map(x=>Array.from(c.getContext("2d").getImageData(x,128,1,1).data).slice(0,3))')
 assert reset_pixels==[[255,0,0],[0,0,255],[0,128,0]],reset_pixels
 assert page.evaluate('state.saves')==0
 dialog.get_by_role('button',name='Cancel',exact=True).click();assert avatar.locator('img').count()==0
 avatar.click();fileinput.set_input_files(photo);page.get_by_text('Check your photo, then save it.',exact=True).wait_for()
 zoom.evaluate('(input)=>{input.value=3;input.dispatchEvent(new Event("input",{bubbles:true}));}')
 box=crop.bounding_box();x=box['x']+box['width']/2;y=box['y']+box['height']/2
 page.mouse.move(x,y);page.mouse.down();page.mouse.move(x+170,y,steps=5);page.mouse.up()
 expected=crop.evaluate('(c)=>Array.from(c.getContext("2d").getImageData(10,128,1,1).data).slice(0,3)')
 dialog.get_by_role('button',name='Save profile photo',exact=True).click()
 page.get_by_text('Profile photo saved. It is also available offline on this phone.',exact=True).wait_for()
 assert page.evaluate('state.saves')==1 and page.evaluate('state.type')=='image/jpeg' and page.evaluate('state.bytes')<300*1024
 assert avatar.locator('img').is_visible()
 frame=avatar.bounding_box();image=avatar.locator('img').bounding_box()
 assert frame['width']==frame['height']==50
 assert abs(image['y']-frame['y']-2)<1 and abs(image['x']-frame['x']-2)<1, 'Image must fill the circle without inherited margins'
 assert image['width']==image['height']==46
 assert page.locator('.driver-holiday-copy').evaluate('(e)=>getComputedStyle(e).backgroundImage')=='none'
 assert page.locator('.driver-holiday-copy').evaluate('(e)=>getComputedStyle(e,"::after").height')=='56px'
 assert page.locator('.driver-holiday-copy').evaluate('(e)=>getComputedStyle(e,"::before").height')=='26px'

 actual=page.evaluate('''async()=>{const bitmap=await createImageBitmap(state.blob);const c=document.createElement('canvas');c.width=c.height=256;c.getContext('2d').drawImage(bitmap,0,0);bitmap.close();return Array.from(c.getContext('2d').getImageData(10,128,1,1).data).slice(0,3);}''')
 assert all(abs(a-b)<20 for a,b in zip(actual,expected)), 'Saved JPEG must match the adjusted preview'
 assert page.evaluate('state.blob.size')<300*1024

 page.set_viewport_size({'width':320,'height':844})
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
 assert avatar.bounding_box()['width']==avatar.bounding_box()['height']==44
 page.set_viewport_size({'width':390,'height':844})
 old=avatar.locator('img').get_attribute('src')
 dialog.get_by_role('button',name='Done',exact=True).click()
 if __import__('os').environ.get('NSCA_PROFILE_HEADER_PREVIEW'): page.locator('.driver-holiday-header').screenshot(path=__import__('os').environ['NSCA_PROFILE_HEADER_PREVIEW'])
 avatar.click()
 dialog.get_by_role('button',name='Adjust saved photo',exact=True).click()
 page.get_by_text('Check your photo, then save it.',exact=True).wait_for()
 assert dialog.locator('.driver-profile-preview canvas').is_visible()
 assert page.evaluate('state.saves')==1
 fileinput.set_input_files(photo);page.get_by_text('Check your photo, then save it.',exact=True).wait_for()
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
 context.set_offline(False)
 page.goto('https://profile.test/test.html?id=NATIVE&native=1',wait_until='networkidle')
 page.wait_for_function('window.profile && state.reads===1')
 page.evaluate("data=>{window.nativeFile=new Blob([Uint8Array.from(atob(data),c=>c.charCodeAt(0))],{type:'image/png'});}",data)
 page.locator('.driver-profile-avatar').click()
 dialog.get_by_role('button',name='Choose from gallery',exact=True).click()
 page.get_by_text('Check your photo, then save it.',exact=True).wait_for()
 assert page.evaluate('state.sources')==['gallery']
 page.go_back();assert not dialog.is_visible()
 assert page.evaluate('state.saves')==0
 page.locator('.driver-profile-avatar').click()
 dialog.get_by_role('button',name='Take photo',exact=True).click()
 page.get_by_text('Check your photo, then save it.',exact=True).wait_for()
 assert page.evaluate('state.sources')==['gallery','camera']
 page.evaluate('state.hold=true')
 dialog.get_by_role('button',name='Save profile photo',exact=True).click()
 page.wait_for_function("typeof window.finishSave==='function'")
 page.go_back();assert dialog.is_visible()
 assert dialog.get_by_role('button',name='Cancel',exact=True).is_disabled()
 page.evaluate('finishSave()')
 page.get_by_text('Profile photo saved. It is also available offline on this phone.',exact=True).wait_for()
 dialog.get_by_role('button',name='Done',exact=True).click()
 assert not dialog.is_visible()
 browser.close()
print('PASS: drag/zoom/reset/keyboard crop, matching saved JPEG, adjust saved photo, preview/cancel, upload failure/save lock, offline cache and Driver ID isolation.')
