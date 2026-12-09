// MET Norway Locationforecast. PH/global requests are cached for at least three hours.
// https://api.met.no/doc/locationforecast/FAQ and https://api.met.no/doc/TermsOfService
export const WEATHER_AREAS=[
  {id:'manila',name:'Metro Manila',lat:14.5995,lon:120.9842},
  {id:'makati',name:'Makati',lat:14.5547,lon:121.0244},
  {id:'quezon-city',name:'Quezon City',lat:14.6760,lon:121.0437},
  {id:'pasig',name:'Pasig',lat:14.5764,lon:121.0851},
  {id:'taguig',name:'Taguig',lat:14.5176,lon:121.0509},
  {id:'cavite',name:'Cavite',lat:14.4791,lon:120.8970},
  {id:'calamba',name:'Calamba, Laguna',lat:14.2117,lon:121.1653},
  {id:'batangas',name:'Batangas City',lat:13.7565,lon:121.0583},
  {id:'malolos',name:'Malolos, Bulacan',lat:14.8527,lon:120.8160},
  {id:'pampanga',name:'San Fernando, Pampanga',lat:15.0286,lon:120.6894},
  {id:'lucena',name:'Lucena, Quezon',lat:13.9373,lon:121.6170}
];
const CACHE_MS=3*60*60*1000;
const MAX_AGE=24*60*60*1000;
const PREFIX='nsca-weather-v1:';
const finite=value=>typeof value==='number' && Number.isFinite(value);
const read=key=>{try {return JSON.parse(localStorage.getItem(key)||'null');} catch {return null;}};
const write=(key,value)=>{try {localStorage.setItem(key,JSON.stringify(value));} catch {}};
export function weatherCondition(symbol='') {
  const code=String(symbol).replace(/_(day|night|polartwilight)$/,'');
  if(code.includes('thunder')) return {kind:'thunder',label:'Thunderstorms forecast'};
  if(code.includes('snow') || code.includes('sleet')) return {kind:'snow',label:code.includes('sleet')?'Sleet':'Snow'};
  if(code.includes('rain')) return {kind:'rain',label:code.includes('heavy')?'Heavy rain':code.includes('light')?'Light rain':code.includes('shower')?'Rain showers':'Rain'};
  if(code==='fog') return {kind:'fog',label:'Fog'};
  if(code==='clearsky') return {kind: String(symbol).endsWith('_night')?'night':'sun',label:'Clear skies'};
  if(code==='fair' || code==='partlycloudy') return {kind:String(symbol).endsWith('_night')?'partly-night':'partly',label:'Partly cloudy'};
  return {kind:'cloud',label:code==='cloudy'?'Cloudy':'Forecast unavailable'};
}
export function normalizeWeather(payload,fetchedAt=Date.now()) {
  const rows=payload?.properties?.timeseries;
  if(!Array.isArray(rows)) throw new Error('Forecast unavailable');
  const series=rows.flatMap(row=>{
    const at=Date.parse(row?.time),instant=row?.data?.instant?.details;
    if(!Number.isFinite(at) || !finite(instant?.air_temperature)) return [];
    const hour=row.data.next_1_hours;
    return [{at,temp:instant.air_temperature,symbol:hour?.summary?.symbol_code || '',rain:finite(hour?.details?.precipitation_amount)?hour.details.precipitation_amount:null}];
  }).filter(row=>row.at>=fetchedAt-2*3600000 && row.at<=fetchedAt+30*3600000).sort((a,b)=>a.at-b.at);
  if(!series.length) throw new Error('Forecast unavailable');
  return {fetchedAt,modelAt:Date.parse(payload.properties.meta?.updated_at)||fetchedAt,series};
}
export function weatherView(data,now=Date.now()) {
  if(!data || !finite(data.fetchedAt) || !Array.isArray(data.series) || now-data.fetchedAt>MAX_AGE || data.fetchedAt>now+60000) return null;
  const series=data.series.filter(row=>row && finite(row.at) && finite(row.temp));
  const previous=series.filter(row=>row.at<=now);
  const current=previous.at(-1) || series[0];
  if(!current || Math.abs(current.at-now)>90*60000 || !finite(current.temp)) return null;
  const next=series.filter(row=>row.at>now && row.at<=now+3*3600000).slice(0,3);
  // Each precipitation amount belongs to the hour starting at that forecast timestamp.
  const intervals=next;
  const rain=intervals.length===3 && intervals.every(row=>finite(row.rain)) ? intervals.reduce((sum,row)=>sum+row.rain,0) : null;
  return {current,next,rain,stale:now-data.fetchedAt>=CACHE_MS};
}
export function weatherIcon(kind) {
  const sun='<g class="weather-sun"><circle cx="22" cy="20" r="8"/><path d="M22 6v3m0 22v3M8 20h3m22 0h3M12 10l2 2m16 16 2 2M12 30l2-2m16-16 2-2"/></g>';
  const cloud='<path class="weather-cloud" d="M13 37a8 8 0 0 1-1-16 11 11 0 0 1 21-1 8.5 8.5 0 1 1 3 17z"/>';
  const rain='<g class="weather-rain"><path d="m17 41-2 5m12-5-2 5m12-5-2 5"/></g>';
  const moon='<path class="weather-moon" d="M34 8a17 17 0 1 0 7 28A19 19 0 0 1 34 8z"/>';
  const shapes=kind==='sun'?sun:kind==='night'?moon:
    kind==='partly'?sun+cloud:kind==='partly-night'?moon+cloud:kind==='rain'?cloud+rain:kind==='thunder'?cloud+'<path class="weather-lightning" d="m28 35-8 11h7l-3 7 13-14h-8l4-4z"/>':
    kind==='fog'?cloud+'<path class="weather-fog" d="M9 42h30M13 47h22"/>':kind==='snow'?cloud+'<g class="weather-snow"><circle cx="17" cy="44" r="2"/><circle cx="28" cy="47" r="2"/><circle cx="38" cy="43" r="2"/></g>':cloud;
  return `<svg class="weather-icon weather-${kind}" viewBox="0 0 54 56" aria-hidden="true" focusable="false">${shapes}</svg>`;
}
const phTime=at=>new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',hour:'numeric',minute:'2-digit'}).format(new Date(at));
const phHour=at=>new Intl.DateTimeFormat('en-PH',{timeZone:'Asia/Manila',hour:'numeric'}).format(new Date(at));

export function installAdminWeather(root) {
  if(!root || root.dataset.initialized) return;
  root.dataset.initialized='true';
  root.innerHTML='<div class="weather-location"><label for="adminWeatherArea">Weather forecast</label><select id="adminWeatherArea" aria-label="Weather location"></select></div><div class="weather-content" aria-live="polite"></div><div class="weather-meta"><span class="weather-status" role="status"></span><div class="weather-buttons"><button type="button" class="weather-refresh">Refresh weather</button><button type="button" class="weather-cycle" aria-pressed="true">Pause cycling</button></div><span class="weather-credit"><a href="https://www.met.no/en" target="_blank" rel="noopener noreferrer">MET Norway</a> · <a href="https://creativecommons.org/licenses/by/4.0/" target="_blank" rel="noopener noreferrer">CC BY 4.0</a> · PH time</span></div>';
  const select=root.querySelector('select'),content=root.querySelector('.weather-content'),status=root.querySelector('.weather-status'),refresh=root.querySelector('.weather-refresh');
  for(const area of WEATHER_AREAS) {const option=document.createElement('option');option.value=area.id;option.textContent=area.name;select.appendChild(option);}
  const stored=read(PREFIX+'area');select.value=WEATHER_AREAS.some(area=>area.id===stored)?stored:'manila';
  let data=null,generation=0,loading=false,lastPaint='',pendingArea=null;
  let cycling=read(PREFIX+'cycling')!==false,cycleTimer=null;
  const cycleButton=root.querySelector('.weather-cycle');
  function render(force=false) {
    const now=Date.now(),view=weatherView(data,now);
    const signature=JSON.stringify([select.value,data?.fetchedAt,Math.floor(now/60000),loading]);
    if(!force && signature===lastPaint) return;lastPaint=signature;
    if(!view) {
      content.innerHTML='<span class="weather-unavailable">'+(loading?'Loading forecast…':'Weather unavailable')+'</span>';
      status.textContent=loading?'Checking forecast':'Check your connection or try again later';return;
    }
    const condition=weatherCondition(view.current.symbol);
    content.innerHTML=`<div class="weather-now">${weatherIcon(condition.kind)}<strong>${Math.round(view.current.temp)}°C</strong><span>${condition.label}<small>Forecast now</small></span></div><div class="weather-rain-total"><b>${view.rain===null?'Next 3 hours':view.rain.toFixed(1)+' mm rain'}</b><small>${view.rain===null?'Rain estimate unavailable':'Over the next 3 hours'}</small></div><div class="weather-hours">${view.next.map(hour=>`<div><small>${phHour(hour.at)}</small>${weatherIcon(weatherCondition(hour.symbol).kind)}<b>${Math.round(hour.temp)}°</b></div>`).join('')}</div>`;
    status.textContent=`${view.stale || !navigator.onLine?'Saved forecast · ':''}Updated ${phTime(data.fetchedAt)}`;
    status.title='Forecast for today, independent of the task date selection. Model update: '+new Date(data.modelAt).toLocaleString('en-GB',{timeZone:'Asia/Manila'});
  }
  async function load() {
    const area=WEATHER_AREAS.find(item=>item.id===select.value);
    if(loading && pendingArea===area.id) return;
    const request=++generation;pendingArea=area.id;
    data=read(PREFIX+area.id);if(data && !weatherView(data)) data=null;
    loading=false;refresh.disabled=false;render(true);
    const lastAttempt=read(PREFIX+'attempt:'+area.id);
    if((data && Date.now()-data.fetchedAt<CACHE_MS) || (lastAttempt && Date.now()-lastAttempt<60000) || !navigator.onLine) return;
    loading=true;refresh.disabled=true;render(true);
    write(PREFIX+'attempt:'+area.id,Date.now());
    const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),12000);
    try {
      // A simple CORS request lets the browser identify the website through Origin.
      const response=await fetch(`https://api.met.no/weatherapi/locationforecast/2.0/compact?lat=${area.lat.toFixed(4)}&lon=${area.lon.toFixed(4)}`,{signal:controller.signal,credentials:'omit'});
      if(!response.ok) {
        if(response.status===429 || response.status===403) write(PREFIX+'attempt:'+area.id,Date.now()+CACHE_MS);
        throw new Error('Forecast unavailable');
      }
      const forecast=normalizeWeather(await response.json());write(PREFIX+area.id,forecast);
      if(request===generation) data=forecast;
    } catch { /* Keep an available saved forecast; never interfere with tasks. */ }
    finally {clearTimeout(timer);if(request===generation) {loading=false;refresh.disabled=false;render(true);}}
  }
  function startCycling() {
    clearInterval(cycleTimer);cycleTimer=null;
    cycleButton.textContent=cycling?'Pause cycling':'Resume cycling';
    cycleButton.setAttribute('aria-pressed',String(cycling));
    cycleButton.title='Automatically show the next weather location every 20 seconds';
    if(!cycling || document.hidden) return;
    cycleTimer=setInterval(()=>{
      if(document.hidden || loading || document.activeElement===select) return;
      const index=WEATHER_AREAS.findIndex(area=>area.id===select.value);
      select.value=WEATHER_AREAS[(index+1)%WEATHER_AREAS.length].id;
      void load();
    },20000);
  }
  cycleButton.addEventListener('click',()=>{cycling=!cycling;write(PREFIX+'cycling',cycling);startCycling();});
  select.addEventListener('change',()=>{cycling=false;write(PREFIX+'cycling',false);startCycling();write(PREFIX+'area',select.value);void load();});
  refresh.addEventListener('click',()=>{if(!loading) void load();});
  document.addEventListener('visibilitychange',()=>{startCycling();if(!document.hidden) void load();});
  window.addEventListener('online',()=>{void load();});
  // Advance displayed forecast hours locally, without another API/database request.
  setInterval(()=>{if(!document.hidden) render();},60000);
  startCycling();
  void load();
}
function boot() {installAdminWeather(document.getElementById('adminWeatherStrip'));}
if(typeof document!=='undefined') {
  if(document.readyState==='loading') document.addEventListener('DOMContentLoaded',boot,{once:true});else boot();
}
