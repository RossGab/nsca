from pathlib import Path
import re,json
from urllib.parse import urlparse,unquote
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
html=(root/'admin.html').read_text(encoding='utf-8')
markup=re.sub(r'<script\b[^>]*>.*?</script>','',html,flags=re.S)
markup=re.sub(r'<link\b[^>]*href="https?[^>]*>','',markup)
markup=markup.replace('</head>','<style>#loadingScreen{display:none!important}</style></head>')
loader=html[html.index('let refreshReceivedTasks ='):html.index('const DRIVER_COLLECTION')]
pagefn=html[html.index('async function loadAdminPageFromFirestore(status)'):html.index('function renderDriverTaskSummary(tasks)')]
graph=html[html.index('function renderDriverSummaryGraphs(filteredTasks, rows)'):html.index('window.setDriverSummaryView =')]
refresh=html[html.index('window.refreshDashboard = function ()'):html.index('function getTaskPhotoNumbers')]
module='''
import {createReceivedTaskLoader,receivedBounds,receivedTaskMillis,mergeReceivedView} from './admin-received-tasks.js';
import {completionHours} from './admin-completion-hours.js';
const taskTimestampMillis=v=>typeof v==='number'?v:Date.parse(v)||0;
let DATE_FROM='2026-12-10',DATE_TO=DATE_FROM,CURRENT_STATUS='COMPLETED',ADMIN_SELECTED_BAS=['A'],DRIVER_SUMMARY_VIEW='graphs';
let FILTER_DRIVER=null,SEARCH_TERM='',FILTER_BA=new Set(),FILTER_JOBTYPE=new Set(),FILTERED_TASK_IDS=[],ADMIN_CURRENT_PAGE=0,ADMIN_PAGE_SIZE=20;
const taskList=document.getElementById('taskList'),db={},TASK_COLLECTION='TASK';
const old={_key:'OLDER',assignedDate:'2026-12-09',completedAt:'2026-12-10T10:00:00+08:00',status:'COMPLETED',ba:'A',BA:'A'};
window.__FIRESTORE_TASKS__=[{...old,_key:'TODAY',assignedDate:'2026-12-10'},{...old,_key:'WRONG_DAY',assignedDate:'2026-12-10',completedAt:'2026-12-09T10:00:00+08:00'},{...old,_key:'LATER_UPLOAD',assignedDate:'2026-12-10',completedAt:'2026-12-11T10:00:00+08:00'},{...old,_key:'PENDING',assignedDate:'2026-12-10',status:'PENDING'}];
window.queries=[];
const where=(field,op,value)=>({field,op,value}),orderBy=field=>({order:field}),limit=n=>({limit:n}),startAfter=value=>({cursor:value});
const Timestamp={fromMillis:value=>({millis:value})},adminBAConstraint=bas=>({bas}),collection=()=>null,query=(_, ...constraints)=>constraints;
const getDocs=async constraints=>{if(window.failReads)throw new Error('test network failure');window.queries.push(constraints);const side=constraints.find(c=>c.field==='assignedDate');const timestamp=constraints.find(c=>c.field==='completedAt').value;
const docs=side.op==='<'&&typeof timestamp==='object'?[{id:'OLDER',data:()=>old}]:[];return{docs,size:docs.length};};
const normalizeAdminCachedTask=task=>task,readTaskCache=async()=>null,writeTaskCache=async()=>{},updateFinishedDrivers=()=>{},renderGlobalBAFilters=()=>{},getTaskSLAStartMillis=()=>0;
window.AdminLayout={updateCounts:tasks=>{window.countedTasks=tasks;}};
const renderAdminTasks=tasks=>{window.rendered=tasks;taskList.innerHTML=tasks.map(t=>'<div>'+t._key+'</div>').join('');},renderAdminPagination=()=>{},compareTaskUploadsNewestFirst=()=>0;
const escapeAdminHtml=value=>String(value),driverSummaryViewSwitcher=()=>'',adminDriverPhotos={mount:()=>{}};
function renderDriverTaskSummary(tasks){renderDriverSummaryGraphs(tasks,[]);}
'''+loader+refresh+pagefn+graph+'''
window.ready=true;
window.testCompleted=()=>{CURRENT_STATUS='COMPLETED';return loadAdminPageFromFirestore('COMPLETED');};
window.testGraph=()=>{CURRENT_STATUS='SUMMARY';return loadAdminPageFromFirestore('SUMMARY');};
window.testScope=()=>{ADMIN_SELECTED_BAS=['B'];return window.testCompleted();};
window.testFailure=()=>{window.failReads=true;refreshReceivedTasks=true;return window.testCompleted();};
window.testOpenDuringFailure=()=>{CURRENT_STATUS='PENDING';return loadAdminPageFromFirestore('PENDING');};
'''
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':1440,'height':1000});errors=[];page.on('pageerror',lambda error:errors.append(str(error)))
 def route_handler(route):
  path=unquote(urlparse(route.request.url).path).lstrip('/');file=root/path
  if path=='admin.html':route.fulfill(status=200,content_type='text/html',body=markup)
  elif path=='test-module.js':route.fulfill(status=200,content_type='text/javascript',body=module)
  elif file.is_file():route.fulfill(path=str(file))
  else:route.fulfill(status=404,body='')
 page.route('**/*',route_handler);page.goto('https://uploaded.test/admin.html')
 page.add_script_tag(type='module',url='https://uploaded.test/test-module.js');page.wait_for_function('window.ready')
 page.evaluate('testCompleted()')
 assert page.evaluate('rendered.map(t=>t._key)')==['TODAY','OLDER']
 assert page.evaluate('queries.length')==4
 assert page.locator('#doneCount').inner_text()=='3'
 assert page.locator('#openCount').inner_text()=='1'
 assert page.evaluate('countedTasks.map(t=>t._key)')==['TODAY','WRONG_DAY','LATER_UPLOAD','PENDING']
 page.evaluate('testGraph()')
 assert page.locator('.completion-transfer-total strong').inner_text()=='2'
 assert page.locator('.completion-transfer-date dt').all_inner_texts()==['Assigned 2026-12-10','Assigned 2026-12-09']
 assert page.locator('.completion-transfer-date dd').all_inner_texts()==['1','1']
 assert page.locator('.completion-transfer-summary').bounding_box()['x']>page.locator('.completion-chart-scroll').bounding_box()['x']
 assert 'Assigned 2026-12-09' in page.locator('.chart-legend').first.inner_text()
 assert page.locator('.chart-legend').first.locator('span').all_inner_texts()==['Assigned 2026-12-09','Assigned 2026-12-10']
 assert 'Assigned 2026-12-10' in page.locator('.completion-column').nth(1).get_attribute('title')
 assert page.locator('.completion-column[title*="10:00-"][title*="1 completed"]').count()==2
 assert page.locator('.completion-column').count()==2,'Zero-count dates must not reserve empty bar slots'
 assert page.locator('.completion-chart .transfer-hour').count()==24,'Keep the full hourly timeline'
 assert page.evaluate('queries.length')==4,'Switching tabs must reuse loaded results'
 assert page.evaluate('__FIRESTORE_TASKS__.length')==4,'Assigned dataset must remain unchanged'
 page.evaluate('testScope()');assert page.evaluate('queries.length')==8,'BA scopes must have separate caches'
 page.evaluate('testFailure()');assert 'could not be fully loaded' in page.locator('#taskList').inner_text()
 page.evaluate('testOpenDuringFailure()');assert page.evaluate('rendered.map(t=>t._key)')==['PENDING'],'Open tasks remain usable if uploaded-day requests fail'
 assert not errors,errors
 browser.close()
print('PASS: actual admin loader, older upload in Completed, separate graph bars, tab cache reuse, BA scope isolation and untouched assigned-task dataset.')
