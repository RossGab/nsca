from pathlib import Path
from urllib.parse import urlparse,unquote
import re
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
source=(root/'report.html').read_text(encoding='utf-8')
html=re.sub(r'<script\b[^>]*>.*?</script>',lambda m:m.group(0) if re.search(r'src="\./(?:admin-dark-mode|admin-dialog|assign-layout)\.js',m.group(0)) else '',source,flags=re.S)
logic=source[source.index('const TASK_COLLECTION='):source.rindex('</script>')]
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':1440,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def route_handler(route):
  path=unquote(urlparse(route.request.url).path).lstrip('/');file=root/path
  if path=='report.html':route.fulfill(status=200,content_type='text/html',body=html)
  elif file.is_file() and file.resolve().is_relative_to(root):route.fulfill(path=str(file))
  else:route.fulfill(status=404,body='')
 page.route('**/*',route_handler);page.goto('https://report-layout.test/report.html',wait_until='networkidle')
 page.add_script_tag(content=logic)
 assert page.locator('.assign-sidebar').bounding_box()['width']==220
 assert page.locator('#assignNavigation [aria-current="page"]').inner_text()=='Reports'
 for id in ['statusFilter','jobTypeFilterMenu','baFilterMenu','dmzFilter','dateFrom','dateTo','loadButton','exportButton','progressBox','readSummary']:
  assert page.locator('#'+id).count()==1
 assert page.locator('#loadButton').is_visible() and page.locator('#exportButton').is_visible()
 assert page.locator('#loadButton').get_attribute('onclick')=='loadTasksForSelectedDates()'
 assert page.locator('#exportButton').is_disabled()
 page.locator('#dateFrom').fill('2026-12-01');page.locator('#dateTo').fill('2026-12-12');page.locator('#statusFilter').select_option('COMPLETED')
 page.locator('#baFilterMenu summary').click();assert page.locator('#baFilterMenu').get_attribute('open') is not None
 page.locator('#adminThemeToggle').check();assert page.locator('html').get_attribute('data-admin-theme')=='dark'
 before=page.locator('.assign-workspace').bounding_box();page.evaluate("document.getElementById('readSummary').style.cssText='display:block;height:3000px'");after=page.locator('.assign-workspace').bounding_box()
 assert abs(before['x']-after['x'])<1 and abs(before['width']-after['width'])<1
 page.evaluate("document.getElementById('readSummary').style.cssText=''")
 for width in [1100,820,760,390]:
  page.set_viewport_size({'width':width,'height':900});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),width
 page.locator('#assignMenuToggle').click();assert page.locator('#assignNavigation').is_visible()
 assert page.locator('#loadButton').is_visible() and page.locator('#exportButton').is_visible()
 assert not errors,errors
 browser.close()
print('PASS: shared report navigation, stable layout width, existing date/status/BA filters and prepare/export controls, dark mode and mobile layout.')
