(() => {
  'use strict';
  const button=document.getElementById('assignMenuToggle');
  const sidebar=document.querySelector('.assign-sidebar');
  button?.addEventListener('click',()=>{
    const expanded=button.getAttribute('aria-expanded')!=='true';
    button.setAttribute('aria-expanded',String(expanded));
    sidebar.dataset.expanded=String(expanded);
  });
})();
