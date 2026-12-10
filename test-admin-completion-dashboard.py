from pathlib import Path
from playwright.sync_api import sync_playwright

root = Path(__file__).resolve().parent
html = (root / 'admin.html').read_text(encoding='utf-8')
layout = (root / 'admin-layout.js').read_text(encoding='utf-8')
rating = layout[layout.index('  const completionDayFormat ='):layout.index('  function addTaskSummary(')]
dashboard = html[html.index('window.showCompletionPerformance ='):html.index('function renderDriverTaskSummary(')]
with sync_playwright() as p:
    browser = p.chromium.launch(channel='msedge', headless=True)
    page = browser.new_page(viewport={'width': 390, 'height': 844})
    page.set_content('<main id="taskList"></main>')
    page.add_style_tag(content=(root / 'admin-layout.css').read_text(encoding='utf-8'))
    page.add_script_tag(content=rating + '''
window.AdminLayout={completionRating};
const taskList=document.getElementById('taskList');
let DATE_FROM='2026-12-01',DATE_TO='2026-12-06',PERFORMANCE_RATING_FILTER='all',ADMIN_CURRENT_PAGE=0,ADMIN_PAGE_SIZE=2;
let FILTER_DRIVER=null,SEARCH_TERM='',FILTER_BA=new Set(),FILTER_JOBTYPE=new Set(),FILTERED_TASK_IDS=[];
let CURRENT_STATUS=null,MAP_VISIBLE=false;
const mapContainer=document.createElement('div'),searchWrapper=document.createElement('div'),baFilters=document.createElement('div');
function closeTaskSearchView() {}
function renderGlobalBAFilters() {}
function excludeDeletedTasks(tasks) {return tasks.filter(t=>!t.deleted);}
function updateFinishedDrivers() {}
function completedTaskMillis(task) {return Date.parse(task.completedAt)||0;}
function compareTaskUploadsNewestFirst() {return 0;}
function renderAdminTasks(tasks) {window.shown=tasks.map(t=>t._key);taskList.replaceChildren();}
function renderAdminPagination() {window.filtered=FILTERED_TASK_IDS.slice();}
function renderDriverTaskSummary() {}
window.__FIRESTORE_TASKS__=[1,3,4,5,6].map(day=>({_key:'task'+day,status:'COMPLETED',assignedDate:'2026-12-01',completedAt:'2026-12-0'+day+'T00:00:00Z',BA:'A',JOBTYPE:'NOD',driverId:'one'}));
window.__FIRESTORE_TASKS__.push({_key:'unrated',status:'COMPLETED',BA:'B',JOBTYPE:'OTHER',driverId:'two'}, {_key:'pending',status:'PENDING'});
''' + dashboard)
    page.evaluate("showCompletionPerformance()")
    assert page.locator('h2').inner_text() == 'Completion Performance'
    assert page.evaluate('CURRENT_STATUS') == 'PERFORMANCE'
    assert 'No extra database reads' in page.locator('.completion-rating-dashboard').inner_text()
    buttons = page.locator('.completion-rating-filter')
    assert [x.inner_text() for x in buttons.locator('strong').all()] == ['6', '2', '1', '2', '1']
    page.locator('.performance-driver-summary summary').click()
    page.wait_for_function("document.querySelectorAll('.performance-driver-summary tbody tr').length===2")
    page.locator('select[aria-label="Completion performance driver"]').select_option('two')
    assert page.locator('[data-rating="all"] strong').inner_text() == '1'
    page.locator('select[aria-label="Completion performance driver"]').select_option('')
    page.locator('button[data-rating="good"]').click()
    assert sorted(page.evaluate('filtered')) == ['task1', 'task3']
    assert page.locator('[data-rating="good"]').get_attribute('aria-pressed') == 'true'
    page.locator('button[data-rating="acceptable"]').click()
    assert page.evaluate('filtered') == ['task4']
    page.locator('button[data-rating="late"]').click()
    assert sorted(page.evaluate('filtered')) == ['task5', 'task6']
    page.locator('button[data-rating="unknown"]').click()
    assert page.evaluate('filtered') == ['unrated']
    page.evaluate("FILTER_BA=new Set(['A']);PERFORMANCE_RATING_FILTER='all';loadAdminPageFromFirestore('PERFORMANCE')")
    assert page.locator('[data-rating="all"] strong').inner_text() == '5'
    assert page.locator('[data-rating="unknown"]').count() == 0
    page.evaluate("SEARCH_TERM='task4';loadAdminPageFromFirestore('PERFORMANCE')")
    assert page.evaluate('filtered') == ['task4']
    page.locator('button[data-rating="good"]').click()
    assert page.evaluate('filtered') == []
    assert page.locator('.completion-rating-dashboard').is_visible()
    assert page.evaluate('ADMIN_CURRENT_PAGE') == 0
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    page.evaluate("loadAdminPageFromFirestore('COMPLETED')")
    assert page.locator('.completion-rating-dashboard').count() == 0
    assert page.evaluate('filtered') == ['task4'], 'Performance category must not filter the Completed view'
    page.evaluate("window.__FIRESTORE_TASKS__=undefined;showCompletionPerformance()")
    assert 'No tasks loaded' in page.locator('.completion-rating-dashboard').inner_text()
    browser.close()
print('PASS: completion dashboard counts all pages, rating filters, unrated tasks, existing filters, empty results, page reset and mobile layout.')
