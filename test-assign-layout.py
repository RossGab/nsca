from pathlib import Path
import re
from urllib.parse import urlparse,unquote
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
html=(root/'assign.html').read_text(encoding='utf-8')
html=re.sub(r'<script\b[^>]*>.*?</script>',lambda m:m.group(0) if re.search(r'src="\./(?:admin-dark-mode|admin-dialog|assign-layout)\.js',m.group(0)) else '',html,flags=re.S)
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':1440,'height':900});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def route_handler(route):
  path=unquote(urlparse(route.request.url).path).lstrip('/');file=root/path
  if path=='assign.html':route.fulfill(status=200,content_type='text/html',body=html)
  elif file.is_file() and file.resolve().is_relative_to(root):route.fulfill(path=str(file))
  else:route.fulfill(status=404,body='')
 page.route('**/*',route_handler);page.goto('https://assign.test/assign.html',wait_until='networkidle')
 assert page.locator('.assign-sidebar').bounding_box()['x']<page.locator('.assign-workspace').bounding_box()['x']
 assert page.locator('.assign-sidebar').bounding_box()['width']==220
 before=page.locator('.assign-workspace').bounding_box()
 page.evaluate("document.getElementById('taskList').style.height='3000px'")
 after=page.locator('.assign-workspace').bounding_box()
 assert abs(before['x']-after['x'])<1 and abs(before['width']-after['width'])<1,'Tall task lists must not shift page width'
 page.evaluate("document.getElementById('taskList').style.height='0px'")

 assert page.locator('#assignNavigation [aria-current="page"]').inner_text()=='Manage tasks'
 assert page.locator('#assignNavigation').get_by_role('link',name='Completed tasks',exact=True).get_attribute('href')=='admin.html?view=completed'
 for id in ['csvFile','loadBtn','bulkBtn','filterDateFrom','filterDateTo','checkAll','searchBox','taskList']:
  assert page.locator('#'+id).count()==1
  assert page.locator('.assign-workspace #'+id).count()==1
 assert page.locator('#loadBtn').get_attribute('onclick')=='loadTasks()'
 page.locator('#filterDateFrom').fill('2026-12-01');page.locator('#searchBox').fill('TASK_123')
 page.locator('#adminThemeToggle').check();assert page.locator('html').get_attribute('data-admin-theme')=='dark'
 assert page.locator('.admin-holiday-header').is_visible()
 assert page.locator('.assign-sidebar svg').count()==14
 page.reload(wait_until='networkidle');assert page.locator('#adminThemeToggle').is_checked()
 for width in [1100,820,760,390]:
  page.set_viewport_size({'width':width,'height':900})
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),width
 page.locator('#assignMenuToggle').click();assert page.locator('#assignNavigation').is_visible()
 page.locator('#adminThemeToggle').uncheck();assert page.locator('html').get_attribute('data-admin-theme')=='light'
 page.locator('#assignMenuToggle').click();assert not page.locator('#assignNavigation').is_visible()
 assert not errors,errors
 browser.close()
print('PASS: left sidebar, active navigation and dashboard links, existing task controls, persisted dark mode, holiday header and mobile menu without overflow.')
