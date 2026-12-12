from pathlib import Path
from urllib.parse import urlparse,unquote
import re
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
source=(root/'config.html').read_text(encoding='utf-8')
html=re.sub(r'<script\b[^>]*>.*?</script>',lambda m:m.group(0) if re.search(r'src="\./(?:admin-dark-mode|admin-dialog|assign-layout)\.js',m.group(0)) else '',source,flags=re.S)
logic=source[source.index('const STATE ='):source.rindex('</script>')]
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':1440,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def route_handler(route):
  path=unquote(urlparse(route.request.url).path).lstrip('/');file=root/path
  if path=='config.html':route.fulfill(status=200,content_type='text/html',body=html)
  elif file.is_file() and file.resolve().is_relative_to(root):route.fulfill(path=str(file))
  else:route.fulfill(status=404,body='')
 page.route('**/*',route_handler);page.goto('https://config-layout.test/config.html',wait_until='networkidle')
 page.add_script_tag(content=logic)
 assert page.locator('.assign-sidebar').bounding_box()['width']==220
 assert page.locator('#assignNavigation [aria-current="page"]').inner_text()=='Driver configuration'
 for selector in ['[onclick="loadConfigForEdit()"]','[onclick="resetBuilder()"]','#saveConfigBtn']:
  assert page.locator(selector).is_visible(),'Configuration actions must remain available'
 page.locator('#jobTypeInput').fill('NOD');page.locator('#deliveryMethodInput').fill('Received')
 page.locator('[onclick="addDeliveryMethod()"]').click()
 assert 'Received' in page.locator('#methodsContainer').inner_text()
 assert 'Received' in page.locator('#jsonPreview').inner_text()
 assert 'NOD' in page.locator('#previewJobType').inner_text()
 page.locator('#adminThemeToggle').check();assert page.locator('html').get_attribute('data-admin-theme')=='dark'
 assert page.locator('#saveConfigBtn').is_visible()
 for width in [1440,1200,1100,820,760,390]:
  page.set_viewport_size({'width':width,'height':900});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),width
  assert page.locator('#saveConfigBtn').is_visible()
 page.locator('#assignMenuToggle').click();assert page.locator('#assignNavigation').is_visible()
 assert not errors,errors
 browser.close()
print('PASS: shared left navigation, configuration Load/New/Save controls, actual delivery-method editing and preview, dark mode and responsive builder sizing.')
