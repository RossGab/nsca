// Shared web/APK decoration: no database calls or driver task changes.
export function driverHeaderSeason(now, current = 'christmas', alternate = false) {
  const date = new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
  if (date >= '2026-12-31') return 'newyear';
  if (date < '2026-12-25') return 'christmas';
  return alternate ? (current === 'christmas' ? 'newyear' : 'christmas') : current;
}
export function mountDriverNewYear(document, {now=()=>new Date(),every=setInterval,cancel=clearInterval,random=Math.random}={}) {
  const header=document.querySelector('.driver-holiday-header');
  const copy=header?.querySelector('.driver-holiday-copy');
  const greeting=copy?.querySelector('.driver-holiday-greeting');
  if (!copy || !greeting || document.body.classList.contains('driver-seasonal-web')) return ()=>{};
  document.body.classList.add('driver-seasonal-web');
  const ribbon=document.createElement('div');ribbon.className='driver-newyear-ribbon';ribbon.setAttribute('aria-hidden','true');
  const mascot=document.createElement('div');mascot.className='driver-newyear-mascot';mascot.setAttribute('aria-hidden','true');
  const goat=document.createElement('img');goat.src='./admin-newyear-goat-rounded.png';goat.alt='';goat.width=55;goat.height=62;mascot.append(goat);
  const fireworks=document.createElement('div');fireworks.className='driver-newyear-fireworks';fireworks.setAttribute('aria-hidden','true');
  const palette=['#ffda68','#67d7ff','#ff91d2','#75f1ad','#c2a0ff','#ffad72'];
  function scatter(burst,initial=false) {
    const set=(name,value)=>burst.style.setProperty('--'+name,value);
    set('x',(3+random()*84).toFixed(1)+'%');set('y',(random()*48).toFixed(1)+'%');
    set('size',Math.round(36+random()*26)+'px');set('color',palette[Math.floor(random()*palette.length)]);
    if(initial) set('delay',(-random()*6).toFixed(2)+'s');
  }
  for(let i=0;i<12;i++){const burst=document.createElement('span');scatter(burst,true);burst.style.setProperty('--delay',(-i*.5-random()*.2).toFixed(2)+'s');fireworks.append(burst);}
  const iteration=e=>{if(e.animationName==='driver-newyear-burst' && e.target.parentElement===fireworks && !document.hidden) scatter(e.target);};
  fireworks.addEventListener('animationiteration',iteration);
  copy.prepend(ribbon,fireworks);copy.append(mascot);
  const christmas=document.createElement('span');christmas.className='driver-greeting-christmas';christmas.textContent=greeting.textContent;
  const newyear=document.createElement('span');newyear.className='driver-greeting-newyear';newyear.textContent='Happy New Year 2027';
  greeting.replaceChildren(christmas,newyear);
  let timer;
  const update=(alternate=false)=>{
    const season=driverHeaderSeason(now(),document.body.dataset.driverSeason,alternate);
    document.body.dataset.driverSeason=season;
    christmas.setAttribute('aria-hidden',String(season!=='christmas'));newyear.setAttribute('aria-hidden',String(season!=='newyear'));
  };
  const visibility=()=>{
    if(timer!==undefined) cancel(timer);timer=undefined;update();
    if(!document.hidden && driverHeaderSeason(now())!=='newyear') timer=every(()=>{
      update(true);
      if(driverHeaderSeason(now())==='newyear'){cancel(timer);timer=undefined;}
    },30000);
  };
  visibility();document.addEventListener('visibilitychange',visibility);
  return ()=>{if(timer!==undefined)cancel(timer);document.removeEventListener('visibilitychange',visibility);fireworks.removeEventListener('animationiteration',iteration);};
}
if(typeof document!=='undefined') {
  const stop=mountDriverNewYear(document);
  window.addEventListener('pagehide',e=>{if(!e.persisted)stop();},{once:true});
}
