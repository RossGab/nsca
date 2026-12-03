(() => {
  'use strict';
  const key = 'nsca-admin-layout';
  const root = document.documentElement;
  let enabled = false;
  try { enabled = localStorage.getItem(key) === 'new'; } catch {}
  root.dataset.adminLayout = enabled ? 'new' : 'classic';
  let ready = false;

  function apply(value, persist = false) {
    enabled = value;
    root.dataset.adminLayout = enabled ? 'new' : 'classic';
    const toggle = document.getElementById('adminLayoutToggle');
    if (toggle) toggle.checked = enabled;
    if (persist) { try { localStorage.setItem(key, enabled ? 'new' : 'classic'); } catch {} }
    if (ready) {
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
    ['Reports', [['Reports', 'openReport'], ['Upload driver export', 'upload-task.html'],
      ['Driver payroll confirmation', 'driver_payroll/index.html']]],
    ['Administration', [['Admin BA scope', 'openAdminBAScope']]]
  ];
  document.addEventListener('DOMContentLoaded', () => {
    const actions = document.querySelector('.actions');
    if (!actions || !document.getElementById('adminLayoutToggle')) return;
    const sidebar = document.createElement('aside');
    sidebar.id = 'adminLayoutSidebar'; sidebar.hidden = true;
    const brand = document.createElement('div'); brand.className = 'layout-brand';
    brand.innerHTML = '<strong>NSCA</strong><span>Task administration</span>';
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
        const indicator = document.createElement('span'); indicator.className = 'layout-nav-mark'; indicator.setAttribute('aria-hidden','true');
        button.prepend(indicator);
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

  function addTaskSummary(container, task, open) {
    // Both layouts share the original detail editor and photo actions; never clone them.
    const summary = document.createElement('div'); summary.className = 'layout-task-summary layout-only';
    const customer = document.createElement('div'); customer.className = 'layout-task-customer';
    const name = document.createElement('strong'); name.textContent = task.CUSTOMERNAME || 'Unnamed customer';
    const id = document.createElement('small'); id.textContent = task._key || '';
    customer.append(name,id); summary.appendChild(customer);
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
    status.textContent = completed ? 'Completed' : download ? 'For download' : 'Pending'; summary.appendChild(status);
    const button = document.createElement('button'); button.type = 'button'; button.className = 'layout-view-task'; button.textContent = 'View details'; button.setAttribute('aria-expanded','false');
    button.addEventListener('click', () => {
      open();
      const expanded = container.querySelector('.task-details')?.style.display !== 'none';
      button.setAttribute('aria-expanded',String(expanded)); button.textContent = expanded ? 'Close details' : 'View details';
    });
    summary.appendChild(button); container.prepend(summary);
  }
  window.AdminLayout = {updateCounts,addTaskSummary};
})();
