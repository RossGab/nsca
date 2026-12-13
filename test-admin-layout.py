from pathlib import Path
import re,json
from playwright.sync_api import sync_playwright
root=Path(__file__).resolve().parent
source=(root/'admin.html').read_text(encoding='utf-8')
# Exercise the actual page markup and layout scripts without Firebase or any production data.
source=re.sub(r'<script\b[^>]*>.*?</script>',lambda m:m.group(0) if re.search(r'src="\./(?:admin-dark-mode|admin-layout)\.js"',m.group(0)) else '',source,flags=re.S)
source=re.sub(r'<link\b[^>]*href="https?[^>]*>','',source)
source=source.replace('</head>','<style>#loadingScreen{display:none!important}</style></head>')
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 page=browser.new_page(viewport={'width':1600,'height':1100})
 def route_handler(route):
  from urllib.parse import urlparse,unquote
  path=unquote(urlparse(route.request.url).path).lstrip('/') or 'admin.html'
  file=root/path
  if path=='admin.html': route.fulfill(status=200,content_type='text/html',body=source)
  elif file.is_file() and file.resolve().is_relative_to(root.resolve()): route.fulfill(path=str(file))
  else: route.fulfill(status=404,body='')
 page.route('**/*',route_handler)
 page.goto('https://layout.test/admin.html',wait_until='networkidle')
 assert page.locator('html').get_attribute('data-admin-layout')=='classic'
 assert not page.locator('#adminLayoutSidebar').is_visible()
 assert page.locator('.actions button').first.is_visible()
 toggle=page.locator('#adminLayoutToggle')
 assert toggle.bounding_box()['y']>page.locator('#adminThemeToggle').bounding_box()['y']
 page.evaluate('''() => {
  window.calls=[];
  for(const name of ['showAllOpenTasks','showCompletedTasks','showCompletionPerformance','showTaskSearch','toggleLiveMap','showDriverTaskSummary','openReport','openAdminBAScope']) window[name]=()=>calls.push(name);
  const taskList=document.getElementById('taskList'); taskList.innerHTML='';
  const task={_key:'TASK_EXAMPLE_126',assignedDate:'2026-12-05',CUSTOMERNAME:'JOSIE CUEVAS',driverId:'OSMENIO LEGASPE',BA:'MMS CRS',JOBTYPE:'DWOLRES',METERNUMBER:'1518660821',status:'PENDING'};
  const card=document.createElement('div');card.className='task pending';
  card.innerHTML='<div class="task-header">Original task card</div><div class="task-details" style="display:none"><input value="Draft answer"><button>Existing action</button></div>';
  AdminLayout.addTaskSummary(card,task,()=>{const d=card.querySelector('.task-details');d.style.display=d.style.display==='none'?'block':'none';});
  taskList.append(card);
  window.__FIRESTORE_TASKS__=[task,{status:'PENDING',workStatus:'fordownload'},{status:'COMPLETED'}];
  AdminLayout.updateCounts(window.__FIRESTORE_TASKS__);
 }''')
 toggle.check()
 assert page.locator('#adminLayoutSidebar .admin-display-controls').is_visible()
 assert page.locator('#adminLayoutSidebar .app-danger-button').is_visible()
 assert page.locator('.app-header-actions .admin-display-controls').count()==0
 assert page.locator('.app-header-actions .app-danger-button').count()==0
 assert page.locator('#adminLayoutSidebar').is_visible()
 assert page.locator('.layout-company-logo').is_visible()
 assert page.locator('.layout-company-logo').evaluate('(image)=>image.complete && image.naturalWidth>0')
 assert page.locator('#adminLayoutNavigation button').count()==page.locator('#adminLayoutNavigation button svg').count()
 assert page.locator('.layout-nav-mark').count()==0
 page.evaluate("document.getElementById('adminBAScopeBtn').dataset.scopeCount='2/30'; document.dispatchEvent(new CustomEvent('admin-ba-scope-change'))")
 assert page.locator('.layout-scope-count').inner_text()=='2/30'
 assert page.locator('.admin-holiday-tree').is_visible()
 assert page.locator('.admin-holiday-trim').is_visible()
 assert page.locator('.admin-holiday-header').evaluate('(header)=>getComputedStyle(header,"::before").display')!='none'
 assert page.locator('.app-brand').bounding_box()['y']>=page.locator('.app-header').bounding_box()['y']+28
 assert not page.locator('.actions .assign').first.is_visible()
 assert page.locator('#dataSourceStatusBtn').is_visible()
 # Sync notifications replace className at runtime; the button must remain visible.
 page.evaluate("document.getElementById('dataSourceStatusBtn').className='snapshot-btn data-fresh'")
 assert page.locator('#dataSourceStatusBtn').is_visible()
 page.evaluate("document.getElementById('baFilters').style.display='block'")
 assert not page.locator('.layout-filter-content').is_visible()
 page.locator('.layout-filter-toggle').click()
 assert page.locator('.layout-filter-content').is_visible()
 page.locator('.layout-filter-toggle').click()
 assert not page.locator('.layout-filter-content').is_visible()
 page.set_viewport_size({'width':1440,'height':768})
 assert page.locator('#adminLayoutSidebar').evaluate('(e)=>e.scrollHeight<=e.clientHeight+1'), 'Sidebar should fit a typical desktop height'
 # Every link and the footer must fit, rather than merely hiding a scrollbar.
 for height in [900,768,720,700,640,621]:
  page.set_viewport_size({'width':1440,'height':height})
  sidebar=page.locator('#adminLayoutSidebar');nav=page.locator('#adminLayoutNavigation');footer=page.locator('.layout-sidebar-footer')
  assert nav.evaluate('(e)=>e.scrollHeight<=e.clientHeight+1'), f'Navigation must not scroll at {height}'
  assert nav.bounding_box()['y']+nav.bounding_box()['height']<=footer.bounding_box()['y']+1, f'Menu must not overlap footer at {height}'
  assert footer.bounding_box()['y']+footer.bounding_box()['height']<=height, f'Footer must fit at {height}'
 page.set_viewport_size({'width':1440,'height':768})
 assert page.locator('#layoutDownloadCount').inner_text()=='1'
 assert page.locator('#layoutPendingCount').inner_text()=='1'
 assert page.locator('#layoutTotalCount').inner_text()=='3'
 assert page.locator('.layout-task-summary').is_visible()
 assert not page.locator('.actions > .openBtn').is_visible()
 assert not page.locator('.actions > .doneBtn').is_visible()
 assert page.locator('.layout-task-date').inner_text()=='Assigned: 05 Dec 2026'
 ratings=page.evaluate("""() => {
  const rate=task=>{const card=document.createElement('div');AdminLayout.addTaskSummary(card,task,()=>{});return {text:card.querySelector('.layout-completion-rating')?.textContent||null,feedback:!!card.querySelector('.layout-completion-feedback')};};
  const base={status:'COMPLETED',assignedDate:'2026-12-01'};
  return [1,3,4,5,6].map(day=>rate({...base,completedAt:'2026-12-'+String(day).padStart(2,'0')+'T12:00:00Z'})).concat([
    rate({...base,completedAt:'2026-12-03T16:30:00Z'}),
    rate({...base,completedAt:'2026-12-02T00:00:00Z',correctedCompletedAt:{seconds:Date.parse('2026-12-05T00:00:00Z')/1000}}),
    rate({...base,completedAt:'2026-11-30T00:00:00Z'}),
    rate({...base,completedAt:'bad-date'}),rate({...base,status:'PENDING'})]);
 }""")
 assert [x['text'] for x in ratings]==['Day 1 - Good','Day 3 - Good','Day 4 - Acceptable','Day 5 - Needs feedback','Day 6 - Needs feedback','Day 4 - Acceptable','Day 5 - Needs feedback','Completion rating unavailable','Completion rating unavailable',None]
 assert [x['feedback'] for x in ratings]==[False,False,False,True,True,False,True,False,False,False]
 day_indicator=page.evaluate("""() => {
  const task={status:'COMPLETED',assignedDate:'2026-12-10',completedAt:'2026-12-10T16:05:00Z'};
  const card=document.createElement('div');AdminLayout.addTaskSummary(card,task,()=>{},{showRating:false});
  return {text:card.querySelector('.completion-day-indicator').textContent,underStatus:!!card.querySelector('.layout-task-status .completion-day-indicator'),rating:!!card.querySelector('.layout-completion-rating'),corrected:AdminLayout.completionDayLabel({...task,correctedCompletedAt:'2026-12-12T00:00:00+08:00'}),missing:AdminLayout.completionDayLabel({...task,assignedDate:''})};
 }""")
 assert day_indicator=={'text':'Completed after 1 day','underStatus':True,'rating':False,'corrected':'Completed after 2 days','missing':'Completion time unavailable'}
 tones=page.evaluate("""() => [0,1,3,4,5,8].map(elapsed=>{
  const task={status:'COMPLETED',assignedDate:'2026-12-01',completedAt:'2026-12-'+String(elapsed+1).padStart(2,'0')+'T12:00:00+08:00'};
  const card=document.createElement('div');AdminLayout.addTaskSummary(card,task,()=>{},{showRating:false});document.body.append(card);
  const badge=card.querySelector('.completion-day-indicator');const result={tone:badge.dataset.completionTone,color:getComputedStyle(badge).backgroundColor};card.remove();return result;
 })""")
 assert [x['tone'] for x in tones]==['same-day','within-three','within-three','four-days','late','late']
 assert [x['color'] for x in tones]==['rgb(33, 122, 60)','rgb(220, 244, 223)','rgb(220, 244, 223)','rgb(255, 240, 189)','rgb(182, 55, 66)','rgb(182, 55, 66)']


 page.locator('.layout-view-task').click()
 assert page.locator('.task-details').is_visible()
 page.locator('.task-details input').fill('Keep this unsaved draft')
 page.locator('#adminLayoutSidebar').get_by_role('button',name='Task search',exact=True).click()
 assert page.evaluate('calls')==['showTaskSearch']
 page.locator('#adminThemeToggle').check()
 assert page.locator('html').get_attribute('data-admin-theme')=='dark'
 toggle.uncheck()
 assert page.locator('.app-header-actions .admin-display-controls').is_visible()
 assert page.locator('.app-header-actions .app-danger-button').is_visible()
 assert page.locator('.task-header').is_visible()
 assert page.locator('.layout-filter-content').is_visible()
 assert not page.locator('.layout-task-summary').is_visible()
 assert page.locator('.task-details input').input_value()=='Keep this unsaved draft'
 assert page.locator('.task-details').is_visible()
 assert page.locator('.actions .assign').first.is_visible()
 toggle.check()
 assert page.locator('.task-details input').input_value()=='Keep this unsaved draft'
 # Use the real task-detail markup to verify compact columns preserve every value.
 detail_source=(root/'admin.html').read_text(encoding='utf-8')
 detail_function=detail_source[detail_source.index('function renderTaskDetails(t)'):detail_source.index('function initLazyPhotos()')]
 page.add_script_tag(content=detail_function)
 preserved=page.evaluate("""() => {
  window.DRIVER_CACHE={DRIVER:{name:'Example Driver'}};
  const task={driverId:'DRIVER',JOBTYPE:'BILLING',BA:'MMS',DMZ:'S5',MRU:'2088',BG:'BG10',SEQUENCE:'40',METERNUMBER:'1506537121',ACCOUNTNUMBER:'11107116',CUSTOMERNAME:'Example Customer',ADDRESS:'Complete address stays visible',ZIPCODE:'1234',deliveryType:'D1-Received',LATITUDE:14.5,LONGITUDE:121.1};
  const details=document.querySelector('.task-details');details.innerHTML=renderTaskDetails(task);
  const fields=[...details.querySelectorAll('[data-field]')];
  return fields.map(e=>({field:e.dataset.field,value:e.value,disabled:e.disabled}));
 }""")
 assert len(preserved)==15 and all(x['disabled'] for x in preserved)
 assert next(x['value'] for x in preserved if x['field']=='ADDRESS')=='Complete address stays visible'
 driver=page.locator('.task-details [data-field="driverId"]').bounding_box()
 job=page.locator('.task-details [data-field="JOBTYPE"]').bounding_box()
 assert abs(driver['y']+driver['height']/2-job['y']-job['height']/2)<1 and job['x']>driver['x'],'Two field pairs share a desktop row'
 toggle.uncheck()
 assert page.evaluate("JSON.stringify([...document.querySelectorAll('.task-details [data-field]')].map(e=>({field:e.dataset.field,value:e.value,disabled:e.disabled})))")==__import__('json').dumps(preserved,separators=(',',':'))
 toggle.check()
 helpers=(root/'admin-finished-drivers.js').read_text(encoding='utf-8').replace('export function','function')+'\n'+(root/'admin-driver-photos.js').read_text(encoding='utf-8').replace('export function','function')
 full=(root/'admin.html').read_text(encoding='utf-8')
 functions=full[full.index('function selectedFinishedDrivers()'):full.index('window.refreshDashboard = function')]
 page.evaluate("""(source) => {
  window.DATE_FROM='2026-12-05'; window.DATE_TO='2026-12-05';
  window.FILTER_BA=new Set();window.FILTER_JOBTYPE=new Set();
  window.excludeDeletedTasks=tasks=>tasks.filter(task=>!task.deleted);
  window.escapeAdminHtml=text=>String(text).replaceAll('&','&amp;').replaceAll('<','&lt;');
  const base={assignedDate:'2026-12-05',BA:'MMS',JOBTYPE:'NOD'};
  window.__FIRESTORE_TASKS__=[{...base,driverId:'Finished driver',status:'COMPLETED'},{...base,driverId:'Still working',status:'PENDING'}];
  (0,eval)(source); window.adminDriverPhotos=createAdminDriverPhotos({getDrivers:()=>({}),bucket:'test.appspot.com'}); updateFinishedDrivers();
 }""", helpers+'\n'+functions)
 assert page.locator('#finishedDriversCount').inner_text()=='1 / 2'
 page.locator('#finishedDriversCard').click()
 assert page.locator('#finishedDriversDialog').is_visible()
 assert page.locator('#finishedDriversResults').inner_text().find('Finished driver')>=0
 assert 'Still working' not in page.locator('#finishedDriversResults').inner_text()
 page.get_by_role('button',name='Close finished drivers',exact=True).click()
 assert not page.locator('#finishedDriversDialog').is_visible()
 page.reload(wait_until='networkidle')
 assert page.locator('#adminLayoutToggle').is_checked()
 assert page.locator('html').get_attribute('data-admin-theme')=='dark'
 for width in [1024,760,390]:
  page.set_viewport_size({'width':width,'height':900})
  assert page.locator('#adminLayoutToggle').is_visible()
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),f'Horizontal overflow at {width}'
 page.locator('#adminLayoutSidebar .layout-menu').click()
 assert page.locator('#adminLayoutNavigation').is_visible()
 page.locator('#adminLayoutSidebar .layout-menu').click()
 assert not page.locator('#adminLayoutNavigation').is_visible()
 page.locator('#adminLayoutToggle').uncheck()
 page.reload(wait_until='networkidle')
 assert not page.locator('#adminLayoutToggle').is_checked()
 assert not page.locator('#adminLayoutSidebar').is_visible()
 browser.close()
print('PASS: default classic, toggle placement, navigation forwarding, counts, shared detail editor/draft preservation, dark mode, persisted choice, and responsive layouts.')
