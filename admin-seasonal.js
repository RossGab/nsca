// Local decoration only: no Firebase reads, writes, or driver task changes.
export function seasonalDate(now = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
}
export function nextHeaderSeason(now, current = 'christmas', alternate = false) {
  const date = seasonalDate(now);
  if (date >= '2026-12-31') return 'newyear';
  if (date < '2026-12-25') return 'christmas';
  return alternate ? (current === 'christmas' ? 'newyear' : 'christmas') : current;
}
export function mountSeasonalHeader(document, {now = () => new Date(), every = setInterval, cancel = clearInterval} = {}) {
  const header = document.querySelector('.admin-holiday-header');
  if (!header) return () => {};
  let timer;
  const update = (alternate = false) => {
    header.dataset.season = nextHeaderSeason(now(), header.dataset.season, alternate);
  };
  const visibility = () => {
    if (timer !== undefined) cancel(timer);
    timer = undefined;
    update();
    if (!document.hidden && seasonalDate(now()) < '2026-12-31') timer = every(() => {
      update(true);
      if (seasonalDate(now()) >= '2026-12-31') { cancel(timer); timer = undefined; }
    }, 30000);
  };
  visibility();
  document.addEventListener('visibilitychange', visibility);
  return () => { if (timer !== undefined) cancel(timer); document.removeEventListener('visibilitychange', visibility); };
}
export function mountRandomFireworks(document, random = Math.random) {
  const layer = document.querySelector('.admin-newyear-fireworks');
  if (!layer) return () => {};
  const colors = ['#f2c968','#73c9ff','#f699cb','#84dfa7','#b7a0ff','#ffab7b'];
  const lightColors = ['#a97516','#247bb4','#bd387e','#287e4a','#7950b3','#bd5721'];
  function scatter(burst, initial = false) {
    const set = (name, value) => burst.style.setProperty('--burst-' + name, value);
    set('x', (2 + random() * 92).toFixed(1) + '%');
    set('y', (random() * 48).toFixed(1) + '%');
    set('size', Math.round(30 + random() * 40) + 'px');
    const colorIndex = Math.floor(random() * colors.length);
    set('color', colors[colorIndex]);
    set('light-color', lightColors[colorIndex]);
    if (initial) {
      const duration = 4.5 + random() * 3;
      set('duration', duration.toFixed(2) + 's');
      set('delay', (-random() * duration).toFixed(2) + 's');
    }
  }
  layer.querySelectorAll('span').forEach(burst => scatter(burst, true));
  const onIteration = event => {
    if (event.animationName !== 'admin-firework-bloom' || event.target.parentElement !== layer || document.hidden) return;
    // Reposition only between bursts, while the firework is fully transparent.
    scatter(event.target);
  };
  layer.addEventListener('animationiteration', onIteration);
  return () => layer.removeEventListener('animationiteration', onIteration);
}
if (typeof document !== 'undefined') {
  const stopSeason = mountSeasonalHeader(document);
  const stopFireworks = mountRandomFireworks(document);
  window.addEventListener('pagehide', event => { if (!event.persisted) { stopSeason(); stopFireworks(); } }, {once:true});
}
