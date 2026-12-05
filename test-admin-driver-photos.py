from pathlib import Path
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
html='''<!doctype html><html><head><link rel="stylesheet" href="/admin-theme.css"><link rel="stylesheet" href="/admin-driver-photos.css"></head><body>
<section id="summary"><div id="one"></div><div id="empty"></div><div id="invalid"></div><div id="broken"></div></section><section id="usage"><div id="two"></div></section><div id="graph" class="workload-driver"></div>
<dialog id="completed"><div id="three"></div><form method="dialog"><button>Close list</button></form></dialog>
<script type="module">
import {createAdminDriverPhotos} from '/admin-driver-photos.js';
window.url='https://firebasestorage.googleapis.com/v0/b/test.appspot.com/o/driver-profiles%2Fa%2Fphoto.jpg?alt=media';
window.drivers={a:{driverCode:'DRIVER_A',name:'Alice Example',profilePhotoURL:url},b:{name:'Bob Example'},c:{name:'Bad Link',profilePhotoURL:'https://untrusted.example/track.jpg'},d:{name:'Broken Photo',profilePhotoURL:url.replace('photo.jpg','missing.jpg')}};
window.photos=createAdminDriverPhotos({getDrivers:()=>drivers,bucket:'test.appspot.com'});
photos.mount(document.getElementById('one'),'driver_a');photos.mount(document.getElementById('two'),'DRIVER_A',{showName:true});photos.mount(document.getElementById('three'),'DRIVER_A');photos.mount(document.getElementById('graph'),'DRIVER_A');photos.mount(document.getElementById('empty'),'b');photos.mount(document.getElementById('invalid'),'c');photos.mount(document.getElementById('broken'),'d');
</script></body></html>'''
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':1024,'height':900});requests=[]
 def handler(route):
  from urllib.parse import urlparse
  u=urlparse(route.request.url);path=u.path.lstrip('/');requests.append(route.request.url)
  if u.hostname=='firebasestorage.googleapis.com':
   if 'missing.jpg' in path:route.fulfill(status=404,body='')
   else:route.fulfill(status=200,content_type='image/jpeg',body=(root/'logo.jpg').read_bytes())
  elif path=='test.html':route.fulfill(status=200,content_type='text/html',body=html)
  elif path in ['admin-driver-photos.js','admin-driver-photos.css','admin-theme.css']:route.fulfill(path=str(root/path))
  else:route.fulfill(status=404,body='')
 page.route('**/*',handler)
 page.goto('https://admin-photo.test/test.html',wait_until='networkidle')
 page.locator('#one img').wait_for();assert page.locator('#one img').evaluate('(i)=>i.complete && i.naturalWidth>0')
 assert page.locator('#empty .admin-driver-avatar').inner_text()=='BE'
 assert page.locator('#invalid .admin-driver-avatar').inner_text()=='BL'
 assert not any('untrusted.example' in request for request in requests)
 assert page.locator('#broken button').is_disabled()
 assert 'Alice Example' in page.locator('#two').inner_text()
 graph=page.locator('#graph button').bounding_box();assert graph['width']==graph['height']==30
 page.locator('#graph button').click()
 assert page.locator('.admin-driver-photo-dialog').is_visible()
 page.get_by_role('button',name='Close photo',exact=True).click()
 button=page.locator('#one button');button.focus();page.keyboard.press('Enter')
 dialog=page.locator('.admin-driver-photo-dialog');assert dialog.is_visible()
 assert 'Alice Example' in dialog.inner_text()
 page.get_by_role('button',name='Close photo',exact=True).click();assert not dialog.is_visible()
 assert button.evaluate('(e)=>document.activeElement===e')
 page.evaluate("document.getElementById('completed').showModal()")
 page.locator('#three button').click();assert dialog.is_visible()
 page.keyboard.press('Escape');assert not dialog.is_visible();assert page.locator('#completed').is_visible()
 page.get_by_role('button',name='Close list',exact=True).click()
 page.evaluate("drivers={...drivers,a:{...drivers.a,profilePhotoURL:url.replace('photo.jpg','new.jpg')}};photos.refresh()")
 assert 'new.jpg' in page.locator('#one img').get_attribute('src')
 page.evaluate("document.documentElement.dataset.adminTheme='dark'")
 page.set_viewport_size({'width':390,'height':844})
 page.locator('#one button').click();assert dialog.is_visible()
 assert dialog.bounding_box()['width']<=390
 page.keyboard.press('Escape')
 frame=page.locator('#one button').bounding_box();assert frame['width']==frame['height']==36
 browser.close()
print('PASS: cached driver-code matching, Summary/App Usage/completed-list photos, initials, broken/untrusted links, keyboard preview, nested dialogs, metadata refresh, dark mode and mobile preview.')
