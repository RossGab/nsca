from pathlib import Path
import json
from urllib.parse import urlparse,unquote
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
rows=[dict(id='a'*64,date='2026-12-01',driverId='ONE',ba='A',jobType='NOD',all=4,good=2,acceptable=1,late=1,unknown=0),dict(id='b'*64,date='2026-12-02',driverId='TWO',ba='B',jobType='BILLING',all=1,good=1,acceptable=0,late=0,unknown=0)]
calls=[]
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':390,'height':844})
 def route_handler(route):
  if 'readDriverCompletionPerformance' in route.request.url:
   body=route.request.post_data_json;calls.append(body)
   if body['mode']=='details':
    result={'tasks':[dict(taskId='TASK_ONE',customer='<Customer>',date='2026-12-01',completedAtMillis=1796428800000,days=5,category='late',meterNumber='00123')], 'nextCursor':None,'documentReads':1}
   else:
    ready=body['from']!='2026-11-01'
    result={'rows':rows,'coverage':{'ready':ready,'missingDates':[] if ready else ['2026-11-01']},'nextCursor':None,'documentReads':3,'checkedAt':'2026-12-10T00:00:00Z'}
   route.fulfill(status=200,content_type='application/json',body=json.dumps(result));return
  path=unquote(urlparse(route.request.url).path).lstrip('/')
  file=root/path
  if file.is_file() and file.resolve().is_relative_to(root):route.fulfill(path=str(file))
  else:route.fulfill(status=404,body='')
 page.route('**/*',route_handler)
 page.goto('https://performance.test/completion-performance.html',wait_until='networkidle')
 assert calls==[], 'Opening dates must not download tasks or summaries automatically'
 page.locator('#from').fill('2026-12-01');page.locator('#to').fill('2026-12-02')
 assert calls==[]
 page.locator('#load').click();page.locator('#report').wait_for(state='visible')
 assert len(calls)==1 and calls[0]['mode']=='summary'
 assert page.locator('#cards [data-rating="all"] strong').inner_text()=='5'
 page.locator('#cards [data-rating="late"]').click()
 assert page.locator('#drivers tr').count()==1
 assert len(calls)==1
 page.locator('#lateOnly').select_option('late')
 assert page.locator('#drivers tr').count()==1
 page.locator('#drivers button').click();page.locator('#detailRows tr').wait_for()
 assert len(calls)==2 and calls[-1]['category']=='late'
 assert calls[-1]['groups']==['a'*64]
 assert '<Customer>' in page.locator('#detailRows').inner_text()
 assert page.locator('#detailRows script').count()==0
 assert page.locator('#nextDetails').is_hidden()
 page.locator('#closeDetails').click()
 page.locator('#drivers button').click();page.locator('#detailRows tr').wait_for()
 assert len(calls)==2,'Opening the same page reuses its cache'
 page.locator('#closeDetails').click()
 page.locator('#load').click();page.wait_for_function("document.querySelector('#status').textContent.includes('saved summaries')")
 assert len(calls)==2
 page.locator('#lateOnly').select_option('');page.locator('#cards [data-rating="all"]').click()
 page.locator('#ba').select_option('B')
 assert page.locator('#cards [data-rating="all"] strong').inner_text()=='1'
 assert page.locator('#drivers tr').count()==1
 assert len(calls)==2
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 page.locator('#from').fill('2026-11-01');page.locator('#to').fill('2026-11-02');page.locator('#load').click()
 page.wait_for_function("document.querySelector('#status').textContent.includes('not ready')")
 assert page.locator('#report').is_hidden(),'Never display partial historical totals as complete'
 browser.close()
print('PASS: explicit summary loading, no date-change reads, rating/BA/late-driver filters, selected-driver detail pagination, safe text, browser caches, missing coverage and mobile layout.')
