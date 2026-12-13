(() => {
  'use strict';
  const key = 'nsca-admin-layout';
  const root = document.documentElement;
  let enabled = false;
  try { enabled = localStorage.getItem(key) === 'new'; } catch {}
  root.dataset.adminLayout = enabled ? 'new' : 'classic';
  let ready = false;
  let refreshFilters = () => {};
  let positionDisplayControls = () => {};

  function apply(value, persist = false) {
    enabled = value;
    root.dataset.adminLayout = enabled ? 'new' : 'classic';
    const toggle = document.getElementById('adminLayoutToggle');
    if (toggle) toggle.checked = enabled;
    if (persist) { try { localStorage.setItem(key, enabled ? 'new' : 'classic'); } catch {} }
    if (ready) {
      if (enabled) document.getElementById('adminLayoutSidebar').hidden = false;
      positionDisplayControls();
      document.getElementById('adminLayoutSidebar').hidden = !enabled;
      // Leaflet needs its existing container measured after a layout width change.
      requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
    }
  }

  const groups = [
    ['Workspace', [
      ['Open tasks', 'showAllOpenTasks'], ['Completed tasks', 'showCompletedTasks'],
      ['Manage tasks', "assign.html"], ['Task search', 'showTaskSearch'],
      ['Live map', 'toggleLiveMap'], ['Driver task summary', 'showDriverTaskSummary']
    ]],
    ['People', [['Add driver', 'add-driver.html'], ['Driver configuration', 'config.html']]],
    ['Reports', [['Completion Performance', 'showCompletionPerformance'], ['Reports', 'openReport'], ['Upload driver export', 'upload-task.html'],
      ['Driver payroll confirmation', 'driver_payroll/index.html']]],
    ['Administration', [['Admin BA scope', 'openAdminBAScope']]]
  ];
  // Local SVGs avoid icon-font downloads and missing-character square glyphs.
  const icons = {
    showAllOpenTasks: '<path d="M3 7h6l2 2h10v11H3z"/><path d="M3 7V4h6l2 3"/>',
    showCompletedTasks: '<rect x="3" y="3" width="18" height="18" rx="3"/><path d="m7 12 3 3 7-7"/>',
    'assign.html': '<path d="M9 5H5v16h14V5h-4"/><rect x="9" y="3" width="6" height="4" rx="1"/><path d="M8 12h8m-8 4h5"/>',
    showTaskSearch: '<circle cx="10" cy="10" r="6"/><path d="m15 15 6 6"/>',
    toggleLiveMap: '<path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3zM9 3v15m6-12v15"/>',
    showDriverTaskSummary: '<path d="M4 21V11h4v10m4 0V3h4v18m4 0v-7h3v7M2 21h21"/>',
    'add-driver.html': '<circle cx="9" cy="7" r="4"/><path d="M2 21v-2a7 7 0 0 1 14 0v2m4-13v8m-4-4h8"/>',
    'config.html': '<path d="m9 3 1-2h4l1 2 3 2 2 1v4l-2 1v3l2 1v4l-3 1-2 2h-4l-1-2-3-2-2-1v-4l2-1V8L3 7V3l3-1z" transform="translate(2 2) scale(.82)"/><circle cx="12" cy="12" r="3"/>',
    showCompletionPerformance: '<path d="M4 3v18h17M8 16l4-5 4 2 5-8"/>',
    openReport: '<path d="M4 3v18h17M9 17v-5m5 5V7m5 10v-8"/>',
    'upload-task.html': '<path d="M5 16v5h14v-5M12 16V3m-5 5 5-5 5 5"/>',
    'driver_payroll/index.html': '<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 9h18m-6 5h6"/><circle cx="16" cy="14" r=".6"/>',
    openAdminBAScope: '<path d="m12 3 10 5-10 5L2 8zm-9 10 9 5 9-5m-18 5 9 5 9-5"/>'
  };
  function navigationIcon(name) {
    const icon = document.createElementNS('http://www.w3.org/2000/svg','svg');
    for (const [attribute,value] of Object.entries({viewBox:'0 0 24 24',fill:'none',stroke:'currentColor','stroke-width':'1.7','stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true',focusable:'false'})) icon.setAttribute(attribute,value);
    icon.classList.add('layout-nav-icon'); icon.innerHTML = icons[name]; return icon;
  }
  document.addEventListener('DOMContentLoaded', () => {
    const actions = document.querySelector('.actions');
    if (!actions || !document.getElementById('adminLayoutToggle')) return;
    const sidebar = document.createElement('aside');
    sidebar.id = 'adminLayoutSidebar'; sidebar.hidden = true;
    const brand = document.createElement('div'); brand.className = 'layout-brand';
    brand.innerHTML = '<img class="layout-company-logo" src="./logo.jpg" alt="NSCA company logo"><div class="layout-brand-copy"><strong>NSCA</strong><span>Task administration</span></div>';
    sidebar.appendChild(brand);
    const nav = document.createElement('nav'); nav.setAttribute('aria-label', 'Administration');
    nav.id = 'adminLayoutNavigation';
    const menu = document.createElement('button'); menu.type = 'button'; menu.className = 'layout-menu';
    menu.textContent = 'Menu'; menu.setAttribute('aria-controls',nav.id); menu.setAttribute('aria-expanded','false');
    menu.addEventListener('click', () => {
      const expanded = sidebar.dataset.expanded !== 'true';
      sidebar.dataset.expanded = String(expanded); menu.setAttribute('aria-expanded',String(expanded));
    });
    brand.appendChild(menu);
    const originals = [...actions.querySelectorAll('button')];
    for (const [heading, links] of groups) {
      const section = document.createElement('section');
      const title = document.createElement('h2'); title.textContent = heading; section.appendChild(title);
      for (const [label, match] of links) {
        const original = originals.find(button => (button.getAttribute('onclick') || '').includes(match));
        if (!original) continue;
        const button = document.createElement('button'); button.type = 'button'; button.textContent = label;
        button.prepend(navigationIcon(match));
        if (match === 'openAdminBAScope') {
          const badge = document.createElement('span'); badge.className = 'layout-scope-count';
          const updateBadge = () => {
            badge.textContent = original.dataset.scopeCount || '0/?';
            button.title = original.title;
          };
          button.appendChild(badge); updateBadge();
          document.addEventListener('admin-ba-scope-change',updateBadge);
        }
        button.addEventListener('click', () => {
          if (original.disabled) return;
          // Forward to the existing action; do not introduce another data-loading path.
          original.click();
          nav.querySelectorAll('[aria-current]').forEach(item => item.removeAttribute('aria-current'));
          button.setAttribute('aria-current','page');
        });
        section.appendChild(button);
      }
      nav.appendChild(section);
    }
    sidebar.appendChild(nav); document.body.prepend(sidebar);
    const displayControls = document.querySelector('.admin-display-controls');
    const logoutButton = document.querySelector('.app-header-actions .app-danger-button');
    if (displayControls && logoutButton) {
      const controlsAnchor = document.createComment('Display controls in classic layout');
      const logoutAnchor = document.createComment('Logout in classic layout');
      displayControls.before(controlsAnchor); logoutButton.before(logoutAnchor);
      const footer = document.createElement('div'); footer.className = 'layout-sidebar-footer'; sidebar.appendChild(footer);
      positionDisplayControls = () => {
        const focused = document.activeElement;
        const restoreFocus = displayControls.contains(focused) || focused === logoutButton;
        if (enabled) footer.append(displayControls,logoutButton);
        else {controlsAnchor.after(displayControls);logoutAnchor.after(logoutButton);}
        if (restoreFocus) focused.focus({preventScroll:true});
      };
    }
    const filters = document.getElementById('baFilters');
    if (filters) {
      const content = document.createElement('div'); content.className = 'layout-filter-content'; content.id = 'adminLayoutFilterContent';
      while (filters.firstChild) content.appendChild(filters.firstChild);
      const toggle = document.createElement('button'); toggle.type = 'button'; toggle.className = 'layout-filter-toggle layout-only';
      toggle.setAttribute('aria-controls',content.id); toggle.setAttribute('aria-expanded','false');
      const label = () => {
        const count = content.querySelectorAll('input[type="checkbox"]:checked').length;
        toggle.textContent = `Filters${count ? ` · ${count} selected` : ' · All loaded tasks'} — ${filters.dataset.expanded === 'true' ? 'Hide' : 'Show'} filters`;
      };
      toggle.addEventListener('click', () => {
        const expanded = filters.dataset.expanded !== 'true';
        filters.dataset.expanded = String(expanded); toggle.setAttribute('aria-expanded',String(expanded)); label();
      });
      content.addEventListener('change',label);
      refreshFilters = label;
      filters.append(toggle,content); label();
    }
    const dashboard = document.querySelector('.dashboard');
    if (dashboard) {
      for (const [id, label, cls] of [
        ['layoutDownloadCount','For download','download'],
        ['layoutPendingCount','Pending','pending'],
        ['layoutTotalCount','Total tasks','total']
      ]) {
        const card = document.createElement('div'); card.className = `card layout-only layout-kpi layout-${cls}`;
        const caption = document.createElement('div'); caption.className = 'layout-kpi-label'; caption.textContent = label;
        const value = document.createElement('div'); value.className = 'big'; value.id = id; value.textContent = '0';
        card.append(caption,value); dashboard.appendChild(card);
      }
      const finished = document.createElement('button'); finished.type = 'button'; finished.id = 'finishedDriversCard';
      finished.className = 'card layout-only layout-finished';
      finished.innerHTML = '<span class="layout-kpi-label">Completed Drivers</span><span class="big" id="finishedDriversCount">0 / 0</span><span class="finished-drivers-date">Drivers who completed all assigned tasks</span><span class="finished-drivers-date" id="finishedDriversDate">Selected assigned dates</span><span class="finished-drivers-link">View drivers →</span>';
      finished.addEventListener('click', () => window.showFinishedDrivers?.());
      dashboard.appendChild(finished);
    }
    // Existing status tabs and sync button remain the real controls in the workspace.
    actions.querySelector('.openBtn')?.classList.add('layout-workspace-action');
    actions.querySelector('.doneBtn')?.classList.add('layout-workspace-action');
    document.getElementById('dataSourceStatusBtn')?.classList.add('layout-workspace-action');
    ready = true; apply(enabled);
    document.getElementById('adminLayoutToggle').addEventListener('change', event => apply(event.target.checked,true));
    updateCounts(window.__FIRESTORE_TASKS__ || []);
  });
  window.addEventListener('storage', event => {
    if (event.key === key) apply(event.newValue === 'new');
    else if (event.key === null) apply(false);
  });

  function updateCounts(tasks) {
    let download = 0, pending = 0;
    for (const task of tasks) {
      if (String(task.status || '').toUpperCase() === 'COMPLETED') continue;
      if (String(task.workStatus || '').toLowerCase() === 'fordownload') download++;
      else pending++;
    }
    for (const [id,value] of [['layoutDownloadCount',download],['layoutPendingCount',pending],['layoutTotalCount',tasks.length]]) {
      const element = document.getElementById(id); if (element) element.textContent = value.toLocaleString();
    }
  }

  const completionDayFormat = new Intl.DateTimeFormat('en-GB',{year:'numeric',month:'2-digit',day:'2-digit',timeZone:'Asia/Manila'});
  function completionRating(task) {
    const key=String(task.assignedDate||'').trim();
    const assigned=/^\d{4}-\d{2}-\d{2}$/.test(key) ? new Date(key+'T00:00:00Z') : null;
    let days=null;
    try {
      const raw=task.correctedCompletedAt||task.completedAt;
      if(assigned && Number.isFinite(+assigned) && assigned.toISOString().slice(0,10)===key && raw!=null && raw!=='') {
        const value=typeof raw.toDate==='function' ? raw.toDate() : typeof raw.toMillis==='function' ? raw.toMillis()
          : typeof raw.seconds==='number' ? raw.seconds*1000 : typeof raw._seconds==='number' ? raw._seconds*1000 : raw;
        const completed=new Date(value);
        if(Number.isFinite(+completed)) {
          const parts=Object.fromEntries(completionDayFormat.formatToParts(completed).map(p=>[p.type,p.value]));
          const count=Math.round((Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day)) - +assigned)/86400000)+1;
          if(count>=1) days=count;
        }
      }
    } catch(_) {}
    return {days,category:days===null ? 'unknown' : days<=3 ? 'good' : days===4 ? 'acceptable' : 'late'};
  }

  function completionDayTone(task) {
    const {days}=completionRating(task);
    const elapsed=days===null ? null : days-1;
    return elapsed===null ? 'unknown' : elapsed===0 ? 'same-day' : elapsed<=3 ? 'within-three' : elapsed===4 ? 'four-days' : 'late';
  }

  function completionDayLabel(task) {
    const {days}=completionRating(task);
    return days===null ? 'Completion time unavailable' : days===1 ? 'Completed the same day' : `Completed after ${days-1} ${days===2 ? 'day' : 'days'}`;
  }

  function addTaskSummary(container, task, open, {showRating=true}={}) {
    // Both layouts share the original detail editor and photo actions; never clone them.
    const summary = document.createElement('div'); summary.className = 'layout-task-summary layout-only';
    const customer = document.createElement('div'); customer.className = 'layout-task-customer';
    const name = document.createElement('strong'); name.textContent = task.CUSTOMERNAME || 'Unnamed customer';
    const id = document.createElement('small'); id.textContent = task._key || '';
    const assigned = document.createElement('small'); assigned.className = 'layout-task-date';
    const dateKey = String(task.assignedDate || '').trim();
    const date = /^\d{4}-\d{2}-\d{2}$/.test(dateKey) ? new Date(dateKey+'T00:00:00Z') : null;
    const valid = date && Number.isFinite(+date) && date.toISOString().slice(0,10) === dateKey;
    assigned.textContent = 'Assigned: ' + (valid
      ? new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'UTC'}).format(date)
      : 'Not recorded');
    customer.append(name,id,assigned); summary.appendChild(customer);
    if (String(task.status || '').toUpperCase() === 'COMPLETED' || String(task.workStatus || '').toLowerCase() === 'completed') {
      const completedDate = document.createElement('small'); completedDate.className = 'layout-task-completed-date';
      const recorded = task.correctedCompletedAt || task.completedAt;
      let completedAt = null;
      try {
        if (recorded != null && recorded !== '') {
          const value = typeof recorded.toDate === 'function' ? recorded.toDate()
            : typeof recorded.toMillis === 'function' ? recorded.toMillis()
            : typeof recorded.seconds === 'number' ? recorded.seconds * 1000
            : typeof recorded._seconds === 'number' ? recorded._seconds * 1000 : recorded;
          const parsed = new Date(value);
          if (Number.isFinite(+parsed)) completedAt = parsed;
        }
      } catch (_) { /* Keep missing or invalid completion dates explicit. */ }
      completedDate.textContent = 'Completed: ' + (completedAt
        ? new Intl.DateTimeFormat('en-GB',{day:'2-digit',month:'short',year:'numeric',timeZone:'Asia/Manila'}).format(completedAt)
        : 'Not recorded');
      customer.appendChild(completedDate);
      if(!showRating) {
        const day=document.createElement('small');day.className='completion-day-indicator';
        day.textContent=completionDayLabel(task);
        day.dataset.completionTone=completionDayTone(task);
        day.title='Calendar days between assignment and completion in Philippine time.';
        customer.appendChild(day);
      }
      if(showRating) {
      const rating = document.createElement('small'); rating.className = 'layout-completion-rating';
      const {days,category} = completionRating(task);
      rating.dataset.rating = category;
      rating.textContent = days === null ? 'Completion rating unavailable'
        : `Day ${days} - ${category === 'good' ? 'Good' : category === 'acceptable' ? 'Acceptable' : 'Needs feedback'}`;
      rating.title = 'Calendar days in Philippine time. Assigned date counts as day 1.';
      customer.appendChild(rating);
      if (category === 'late') {
        const feedback = document.createElement('small'); feedback.className = 'layout-completion-feedback';
        feedback.textContent = 'Feedback needed: why was it late?'; customer.appendChild(feedback);
      }
      }
    }
    for (const [label,value] of [['Driver',task.driverId],['BA',task.BA],['Job type',task.JOBTYPE],['Meter number',task.METERNUMBER]]) {
      const cell = document.createElement('div'); cell.className = 'layout-task-cell';
      const caption = document.createElement('small'); caption.textContent = label;
      const text = document.createElement('span'); text.textContent = value || '—';
      cell.append(caption,text); summary.appendChild(cell);
    }
    const status = document.createElement('span');
    const completed = String(task.status || '').toUpperCase() === 'COMPLETED';
    const download = !completed && String(task.workStatus || '').toLowerCase() === 'fordownload';
    status.className = `layout-status ${completed ? 'complete' : download ? 'download' : 'pending'}`;
    status.textContent = completed ? 'Completed' : download ? 'For download' : 'Pending';
    const statusCell=document.createElement('div');statusCell.className='layout-task-status';statusCell.appendChild(status);
    const completionDay=customer.querySelector('.completion-day-indicator');
    if(completionDay)statusCell.appendChild(completionDay);
    summary.appendChild(statusCell);
    const button = document.createElement('button'); button.type = 'button'; button.className = 'layout-view-task'; button.textContent = 'View details'; button.setAttribute('aria-expanded','false');
    button.addEventListener('click', () => {
      open();
      const expanded = container.querySelector('.task-details')?.style.display !== 'none';
      button.setAttribute('aria-expanded',String(expanded)); button.textContent = expanded ? 'Close details' : 'View details';
    });
    summary.appendChild(button); container.prepend(summary);
  }
  window.AdminLayout = {updateCounts,addTaskSummary,completionRating,completionDayLabel,completionDayTone,refreshFilters: () => refreshFilters()};
})();
