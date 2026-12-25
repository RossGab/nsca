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
if (typeof document !== 'undefined') mountSeasonalHeader(document);
