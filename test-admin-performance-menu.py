from pathlib import Path
import re,json
from urllib.parse import urlparse,unquote
from playwright.sync_api import sync_playwright

root=Path(__file__).resolve().parent
html=(root/'admin.html').read_text(encoding='utf-8')
integration=html[html.index('let completionPerformanceController='):html.index('async function loadAdminPageFromFirestore(status)')]
markup=re.sub(r'<script\b[^>]*>.*?</script>',lambda match:match.group(0) if re.search(r'src="\./(?:admin-dark-mode|admin-layout)\.js"',match.group(0)) else '',html,flags=re.S)
markup=re.sub(r'<script\b[^>]*src="https?[^>]*>.*?</script>','',markup,flags=re.S)
markup=re.sub(r'<link\b[^>]*href="https?[^>]*>','',markup)
markup=markup.replace('</head>','<style>#loadingScreen,#adminWeatherStrip{display:none!important}</style></head>')
rows=[dict(id='a'*64,date='2026-12-01',driverId='ONE',ba='A',jobType='NOD',all=4,good=2,acceptable=1,late=1,unknown=0),dict(id='b'*64,date='2026-12-02',driverId='TWO',ba='B',jobType='BILLING',all=1,good=1,acceptable=0,late=0,unknown=0)]
calls=[]
with sync_playwright() as p:
    browser=p.chromium.launch(channel='msedge',headless=True)
    page=browser.new_page(viewport={'width':1440,'height':1000})
    def route_handler(route):
        if 'readDriverCompletionPerformance' in route.request.url:
            body=route.request.post_data_json;calls.append(body)
            data={'rows':rows,'coverage':{'ready':True,'missingDates':[]},'nextCursor':None,'documentReads':3,'checkedAt':'2026-12-10T00:00:00Z'}
            if body['mode']=='details':data={'tasks':[dict(taskId='TASK_ONE',customer='Example customer',date='2026-12-01',completedAtMillis=1796428800000,days=5,category='late',meterNumber='00123')],'nextCursor':None,'documentReads':1}
            route.fulfill(status=200,content_type='application/json',body=json.dumps(data));return
        path=unquote(urlparse(route.request.url).path).lstrip('/')
        file=root/path
        if path=='admin.html':route.fulfill(status=200,content_type='text/html',body=markup)
        elif file.is_file() and file.resolve().is_relative_to(root):route.fulfill(path=str(file))
        else:route.fulfill(status=404,body='')
    page.route('**/*',route_handler)
    page.goto('https://menu.test/admin.html',wait_until='networkidle')
    page.add_script_tag(content="let ADMIN_SELECTED_BAS=['A'];window.showAllOpenTasks=()=>{document.querySelector('#taskList').textContent='Open tasks';};\n"+integration)
    page.locator('#adminLayoutToggle').check()
    menu=page.locator('#adminLayoutNavigation').get_by_role('button',name='Completion Performance',exact=True)
    menu.click()
    page.locator('#performance-from').wait_for(state='visible')
    assert page.url=='https://menu.test/admin.html'
    assert page.locator('#adminLayoutSidebar').is_visible()
    assert page.locator('#completionPerformanceView h1').inner_text()=='Completion Performance'
    assert not page.locator('.dashboard').is_visible()
    assert not page.locator('#adminDateFrom').is_visible()
    assert page.locator('#adminThemeToggle').count()==1
    assert calls==[], 'Opening the embedded report must not query task data'
    page.locator('#performance-from').fill('2026-12-01');page.locator('#performance-to').fill('2026-12-02')
    page.locator('#performance-load').click();page.locator('#performance-report').wait_for(state='visible')
    assert page.locator('#performance-cards [data-rating="all"] strong').inner_text()=='4'
    page.locator('#performance-cards [data-rating="late"]').click()
    page.locator('#performance-drivers button').click();page.locator('#performance-detailRows tr').wait_for()
    assert page.locator('#performance-details').is_visible()
    assert page.locator('#performance-details').get_attribute('aria-labelledby')=='performance-detailTitle'
    page.locator('#performance-closeDetails').click()
    count=len(calls)
    page.locator('#adminLayoutNavigation').get_by_role('button',name='Open tasks',exact=True).click()
    assert not page.locator('#completionPerformanceView').is_visible()
    assert page.locator('.dashboard').is_visible()
    menu.click()
    assert page.locator('#performance-cards [data-rating="late"]').get_attribute('aria-pressed')=='true'
    assert len(calls)==count,'Menu switching must preserve data and not repeat requests'
    page.locator('#adminThemeToggle').check()
    assert page.locator('#performance-cards .rating').first.evaluate('(e)=>getComputedStyle(e).color')=='rgb(228, 237, 247)'
    assert page.locator('#completionPerformanceView header').evaluate('(e)=>getComputedStyle(e).backgroundColor')=='rgba(0, 0, 0, 0)'
    assert page.locator('#performance-load').evaluate('(e)=>getComputedStyle(e).flexGrow')=='0'
    page.evaluate("ADMIN_SELECTED_BAS=['B']")
    page.locator('#adminLayoutNavigation').get_by_role('button',name='Open tasks',exact=True).click();menu.click()
    assert page.locator('#performance-cards [data-rating="all"] strong').inner_text()=='1'
    assert len(calls)==count,'Changing BA scope filters loaded summaries locally'
    page.set_viewport_size({'width':390,'height':844})
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
    page.locator('#adminLayoutToggle').uncheck()
    assert page.locator('#completionPerformanceView').is_visible()
    page.locator('.actions .openBtn').click()
    assert not page.locator('#completionPerformanceView').is_visible()
    browser.close()
print('PASS: embedded admin menu, isolated controls and IDs, scoped data, native detail dialog, preserved filters, no repeat reads, dark mode, mobile layout and classic navigation.')
