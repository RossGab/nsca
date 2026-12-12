from pathlib import Path
from urllib.parse import urlparse,unquote
import re,json
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
source=(root/'upload-task.html').read_text(encoding='utf-8')
html=re.sub(r'<script\b[^>]*>.*?</script>',lambda m:m.group(0) if re.search(r'src="\./(?:admin-dark-mode|admin-dialog|assign-layout)\.js',m.group(0)) else '',source,flags=re.S)
logic=source[source.index('const elements ='):source.rindex('</script>')]
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':1440,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def route_handler(route):
  path=unquote(urlparse(route.request.url).path).lstrip('/');file=root/path
  if path=='upload-task.html':route.fulfill(status=200,content_type='text/html',body=html)
  elif file.is_file() and file.resolve().is_relative_to(root):route.fulfill(path=str(file))
  else:route.fulfill(status=404,body='')
 page.route('**/*',route_handler);page.goto('https://upload-layout.test/upload-task.html',wait_until='networkidle');page.add_script_tag(content=logic)
 assert page.locator('.assign-sidebar').bounding_box()['width']==220
 assert page.locator('#assignNavigation [aria-current="page"]').inner_text()=='Upload driver export'
 assert page.locator('#previewBtn').is_disabled() and page.locator('#uploadBtn').is_disabled()
 sample={'driverId':'EXAMPLE DRIVER','tasks':[{'_key':'TASK_EXAMPLE','driverId':'EXAMPLE DRIVER','status':'LOCAL_COMPLETED'}],'photos':[{'taskKey':'TASK_EXAMPLE','photoIndex':1,'base64':'data:image/jpeg;base64,/9j/2Q=='}]}
 page.locator('#fileInput').set_input_files({'name':'example.json','mimeType':'application/json','buffer':json.dumps(sample).encode()})
 page.locator('#loadBtn').click();page.wait_for_function("document.getElementById('taskCount').textContent==='1'")
 assert page.locator('#photoCount').inner_text()=='1' and page.locator('#driverName').inner_text()=='EXAMPLE DRIVER'
 assert page.locator('#previewBtn').is_enabled() and page.locator('#uploadBtn').is_enabled()
 assert 'TASK_EXAMPLE' in page.locator('#uploadResultsBody').inner_text()
 page.locator('#previewBtn').click();assert page.locator('.admin-alert-box').is_visible()
 page.get_by_role('button',name='OK',exact=True).click()
 page.locator('#adminThemeToggle').check();assert page.locator('html').get_attribute('data-admin-theme')=='dark'
 for width in [1100,820,760,390]:
  page.set_viewport_size({'width':width,'height':900});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),width
  assert page.locator('#loadBtn').is_visible() and page.locator('#uploadBtn').is_visible()
 page.locator('#assignMenuToggle').click();assert page.locator('#assignNavigation').is_visible()
 assert not errors,errors
 browser.close()
print('PASS: shared upload navigation, actual JSON validation and preview, preserved upload guards and results, dark mode and mobile layout without horizontal page overflow.')
