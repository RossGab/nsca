from pathlib import Path
from urllib.parse import urlparse,unquote
import re
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
source=(root/'add-driver.html').read_text(encoding='utf-8')
html=re.sub(r'<script\b[^>]*>.*?</script>',lambda m:m.group(0) if re.search(r'src="\./(?:admin-dark-mode|admin-dialog|assign-layout)\.js',m.group(0)) else '',source,flags=re.S)
logic=source[source.index('const DRIVERS_COLLECTION ='):source.rindex('</script>')]
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':1440,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def route_handler(route):
  path=unquote(urlparse(route.request.url).path).lstrip('/');file=root/path
  if path=='add-driver.html':route.fulfill(status=200,content_type='text/html',body=html)
  elif file.is_file() and file.resolve().is_relative_to(root):route.fulfill(path=str(file))
  else:route.fulfill(status=404,body='')
 page.route('**/*',route_handler);page.goto('https://driver-layout.test/add-driver.html',wait_until='networkidle')
 page.add_script_tag(content="const db={};const collection=()=>null;const getDocs=async()=>({docs:[{id:'D001',data:()=>({driverCode:'D001',name:'Example Driver'})}]});\n"+logic)
 assert page.locator('.assign-sidebar').bounding_box()['width']==220
 assert page.locator('.assign-sidebar').bounding_box()['x']<page.locator('.assign-workspace').bounding_box()['x']
 assert page.locator('#assignNavigation [aria-current="page"]').inner_text()=='Add driver'
 for id in ['driverForm','driverCode','name','address','contact','team','vehicle','searchBox','driverList','actionBtn','deleteBtn']:
  assert page.locator('#'+id).count()==1
 page.locator('.actions .add').click();assert page.locator('#driverForm').is_visible()
 assert page.locator('#actionBtn').inner_text()=='Save Driver'
 page.locator('#name').fill('Example Driver')
 page.locator('.actions .search').click();assert page.locator('#searchBox').is_visible() and not page.locator('#driverForm').is_visible()
 page.locator('.actions .list').click();assert page.locator('#driverList').is_visible();assert 'Example Driver' in page.locator('#driverList').inner_text()
 before=page.locator('.assign-workspace').bounding_box();page.evaluate("document.getElementById('driverList').style.height='3000px'");after=page.locator('.assign-workspace').bounding_box()
 assert abs(before['width']-after['width'])<1 and abs(before['x']-after['x'])<1
 page.evaluate("document.getElementById('driverList').style.height=''")
 page.locator('#adminThemeToggle').check();assert page.locator('html').get_attribute('data-admin-theme')=='dark'
 for width in [1100,820,760,390]:
  page.set_viewport_size({'width':width,'height':900});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),width
 page.locator('#assignMenuToggle').click();assert page.locator('#assignNavigation').is_visible()
 page.locator('#adminThemeToggle').uncheck();assert page.locator('html').get_attribute('data-admin-theme')=='light'
 assert not errors,errors
 browser.close()
print('PASS: shared left menu and spacing, stable scrollbar width, driver add/search/list modes, preserved fields, dark mode and mobile layout.')
