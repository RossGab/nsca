from pathlib import Path
from urllib.parse import urlparse,unquote
from playwright.sync_api import sync_playwright
import json
root=Path(__file__).resolve().parent
calls=[]
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':1100,'height':950});errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 def route_handler(route):
  if 'readDriverCompletionPerformance' in route.request.url:
   body=route.request.post_data_json;calls.append(body)
   if body['mode']=='search':
    data={'tasks':[{'taskId':'TASK_ONE','customer':'<Josie>','driverId':'ONE','date':'2026-12-01','completedAtMillis':1796400000000,'days':5,'category':'late','meterNumber':'00123','accountNumber':'0001'}], 'nextCursor':None if body['cursor'] else {'index':0,'after':'TASK_ONE','key':'example'},'scanned':1,'documentReads':1}
   else:data={'rows':[dict(id='a'*64,date='2026-12-01',driverId='ONE',ba='A',jobType='NOD',all=1,good=0,acceptable=0,late=1,unknown=0)],'coverage':{'ready':True,'missingDates':[]},'nextCursor':None,'documentReads':1,'checkedAt':'2026-12-11T00:00:00Z'}
   route.fulfill(status=200,content_type='application/json',body=json.dumps(data));return
  file=root/unquote(urlparse(route.request.url).path).lstrip('/')
  if file.is_file() and file.resolve().is_relative_to(root):route.fulfill(path=str(file))
  else:route.fulfill(status=404,body='')
 page.route('**/*',route_handler);page.goto('https://search.test/completion-performance.html?bas=%5B%22A%22%5D',wait_until='networkidle')
 assert not calls
 page.locator('#from').fill('2026-12-01');page.locator('#to').fill('2026-12-10');page.locator('#load').click();page.locator('#report').wait_for(state='visible')
 page.locator('#taskSearchTerm').fill('00123');page.locator('#taskSearchField').select_option('meter');page.locator('#taskSearchBasis').select_option('completed')
 assert len(calls)==1,'Typing and selecting a basis must not query the database'
 page.locator('#cards [data-rating="late"]').click();page.locator('#taskSearchButton').click();page.locator('#taskSearchRows tr').wait_for()
 assert calls[-1]['mode']=='search' and calls[-1]['basis']=='completed' and calls[-1]['from']=='2026-12-01' and calls[-1]['to']=='2026-12-10'
 assert calls[-1]['term']=='00123' and calls[-1]['bas']==['A'] and calls[-1]['category']=='late'
 assert '<Josie>' in page.locator('#taskSearchRows').inner_text() and page.locator('#taskSearchRows script').count()==0
 assert 'Completed dates:' in page.locator('#taskSearchStatus').inner_text()
 assert page.locator('#taskSearchMore').is_visible()
 page.locator('#taskSearchMore').click();page.wait_for_function("document.querySelector('#taskSearchMore').hidden")
 assert page.locator('#taskSearchRows tr').count()==1,'Repeated task IDs must not create duplicate results'
 n=len(calls);page.locator('#taskSearchBasis').select_option('assigned')
 assert page.locator('#taskSearchResults').is_hidden() and len(calls)==n
 page.locator('#taskSearchButton').click();page.locator('#taskSearchRows tr').wait_for();assert calls[-1]['basis']=='assigned' and calls[-1]['cursor'] is None
 page.locator('#ba').select_option('A');assert page.locator('#taskSearchResults').is_hidden()
 page.set_viewport_size({'width':390,'height':844});assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 assert not errors,errors
 browser.close()
print('PASS: explicit searches, assigned/completed date basis, report scope and ratings, safe text, pagination deduplication, invalidation without reads and mobile layout.')
