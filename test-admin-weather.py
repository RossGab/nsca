from pathlib import Path
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse,parse_qs
from datetime import datetime,timezone
import os
root=Path(__file__).resolve().parent
now=int(datetime(2026,12,9,6,30,tzinfo=timezone.utc).timestamp()*1000)
def forecast(temp=28):
 rows=[]
 for i in range(8):
  at=now-1800000+i*3600000
  rows.append({'time':datetime.fromtimestamp(at/1000,timezone.utc).isoformat(), 'data':{'instant':{'details':{'air_temperature':temp-i}},'next_1_hours':{'summary':{'symbol_code':'lightrain'},'details':{'precipitation_amount':i/10}}}})
 return {'properties':{'meta':{'updated_at':datetime.fromtimestamp((now-3600000)/1000,timezone.utc).isoformat()},'timeseries':rows}}
html='''<!doctype html><html><head><link rel="stylesheet" href="/admin-theme.css"><link rel="stylesheet" href="/admin-dark-mode.css"><link rel="stylesheet" href="/admin-weather.css"><script type="module" src="/admin-weather.js"></script></head><body><header><h1>Admin dashboard</h1><input id="taskDate" type="date" value="2026-12-09"></header><section id="adminWeatherStrip" class="admin-weather-strip"></section><button id="taskAction" onclick="this.textContent='Task action still works'">Task action</button></body></html>'''
with sync_playwright() as p:
 browser=p.chromium.launch(channel='msedge',headless=True)
 context=browser.new_context(viewport={'width':1440,'height':900})
 context.add_init_script('''window.weatherNow='''+str(now)+''';const OriginalDate=Date;window.Date=class extends OriginalDate{constructor(...args){super(...(args.length?args:[window.weatherNow]));}static now(){return window.weatherNow;}};''')
 page=context.new_page();requests=[];held=[]
 def handler(route):
  url=urlparse(route.request.url);path=url.path.lstrip('/')
  if url.hostname=='api.met.no':
   requests.append(route.request.url);lat=parse_qs(url.query).get('lat',[''])[0]
   if lat=='14.5547':held.append(route);return
   if lat=='14.5176':route.fulfill(status=503,body='Unavailable');return
   route.fulfill(status=200,json=forecast(33 if lat=='14.5764' else 28));return
  if path=='test.html':route.fulfill(status=200,content_type='text/html',body=html)
  elif path in ['admin-weather.js','admin-weather.css','admin-theme.css','admin-dark-mode.css']:route.fulfill(path=str(root/path))
  else:route.fulfill(status=404,body='')
 page.route('**/*',handler)
 page.goto('https://weather.test/test.html',wait_until='networkidle')
 page.get_by_text('28°C',exact=True).wait_for()
 assert page.locator('.weather-hours > div').count()==3
 assert '3 pm' in page.locator('.weather-hours').inner_text().lower()
 assert '0.6 mm rain' in page.locator('.weather-rain-total').inner_text()
 assert len(requests)==1
 page.get_by_role('button',name='Refresh weather').click();assert len(requests)==1
 page.locator('#taskDate').fill('2026-11-01');assert len(requests)==1
 page.locator('#adminWeatherArea').select_option('makati')
 page.wait_for_function("document.querySelector('.weather-refresh').disabled")
 page.locator('#adminWeatherArea').select_option('pasig')
 page.get_by_text('33°C',exact=True).wait_for()
 assert not page.get_by_role('button',name='Refresh weather').is_disabled()
 held[0].fulfill(status=200,json=forecast(22));page.wait_for_timeout(100)
 assert page.locator('#adminWeatherArea').input_value()=='pasig'
 assert page.get_by_text('33°C',exact=True).is_visible()
 page.reload(wait_until='networkidle')
 assert page.locator('#adminWeatherArea').input_value()=='pasig'
 assert page.get_by_text('33°C',exact=True).is_visible()
 assert len(requests)==3
 page.locator('#adminWeatherArea').select_option('taguig')
 page.get_by_text('Weather unavailable',exact=True).wait_for()
 page.locator('#taskAction').click();assert page.get_by_text('Task action still works',exact=True).is_visible()
 context.set_offline(True)
 page.locator('#adminWeatherArea').select_option('manila');page.get_by_text('28°C',exact=True).wait_for()
 assert 'Saved forecast' in page.locator('.weather-status').inner_text()
 assert len(requests)==4
 page.locator('#adminWeatherArea').select_option('lucena')
 assert page.get_by_text('Weather unavailable',exact=True).is_visible()
 assert len(requests)==4
 page.locator('#adminWeatherArea').select_option('manila')
 page.emulate_media(reduced_motion='reduce')
 assert page.locator('.weather-now .weather-cloud').evaluate('(e)=>getComputedStyle(e).animationName')=='none'
 for width in [1440,1024,768,390,320]:
  page.set_viewport_size({'width':width,'height':900})
  for theme in ['light','dark']:
   page.evaluate('(theme)=>document.documentElement.dataset.adminTheme=theme',theme)
   assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),f'Overflow at {width} / {theme}'
   assert page.locator('#adminWeatherArea').is_visible()
 if os.environ.get('NSCA_WEATHER_PREVIEW'):
  page.set_viewport_size({'width':1440,'height':900})
  page.locator('#adminWeatherStrip').screenshot(path=os.environ['NSCA_WEATHER_PREVIEW'])
 # Use a controlled browser clock to verify the real 20-second interval.
 context.set_offline(False)
 rotating=context.new_page()
 rotating.clock.install(time=datetime(2026,12,9,6,30,tzinfo=timezone.utc))
 calls=[]
 def rotate_handler(route):
  url=urlparse(route.request.url);path=url.path.lstrip('/')
  if url.hostname=='api.met.no':calls.append(route.request.url);route.fulfill(status=200,json=forecast());return
  if path=='test.html':route.fulfill(status=200,content_type='text/html',body=html)
  elif path in ['admin-weather.js','admin-weather.css','admin-theme.css','admin-dark-mode.css']:route.fulfill(path=str(root/path))
  else:route.fulfill(status=404,body='')
 rotating.route('**/*',rotate_handler)
 rotating.goto('https://rotate-weather.test/test.html',wait_until='networkidle')
 rotating.get_by_text('28°C',exact=True).wait_for()
 options=rotating.locator('#adminWeatherArea option').evaluate_all('(options)=>options.map(option=>option.value)')
 for index in range(1,len(options)+2):
  rotating.clock.fast_forward(20000)
  rotating.wait_for_function('(id)=>document.querySelector("#adminWeatherArea").value===id',arg=options[index%len(options)])
  rotating.wait_for_function('!document.querySelector(".weather-refresh").disabled')
 assert len(calls)==len(options), 'Rotating back to a location must reuse its cached forecast'
 rotating.get_by_role('button',name='Pause cycling',exact=True).click()
 paused=rotating.locator('#adminWeatherArea').input_value()
 rotating.clock.fast_forward(60000)
 assert rotating.locator('#adminWeatherArea').input_value()==paused
 rotating.get_by_role('button',name='Resume cycling',exact=True).click()
 rotating.clock.fast_forward(19999)
 assert rotating.locator('#adminWeatherArea').input_value()==paused
 rotating.clock.fast_forward(1)
 assert rotating.locator('#adminWeatherArea').input_value()!=paused
 rotating.locator('#adminWeatherArea').select_option('pasig')
 assert rotating.get_by_role('button',name='Resume cycling',exact=True).is_visible()
 rotating.clock.fast_forward(60000)
 assert rotating.locator('#adminWeatherArea').input_value()=='pasig'
 assert len(calls)==len(options)
 rotating.reload(wait_until='networkidle')
 assert rotating.get_by_role('button',name='Resume cycling',exact=True).is_visible()
 browser.close()
print('PASS: live-format forecast, PH hours, API caching, stale-request isolation, location persistence, independent task dates, failures/offline cache, reduced motion, light/dark and 320–1440px layouts.')
