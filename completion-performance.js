import {createPerformanceClient,summarizeRows} from './admin-daily-performance.js?v=84';

export function mountCompletionPerformance(root,{scope:inheritedScope=null,embedded=false}={}) {
  if(root.performanceController) {if(inheritedScope!==null)root.performanceController.setScope(inheritedScope);return root.performanceController;}
  root.classList.add('completion-performance');
  for(const node of root.querySelectorAll('[id]')) {
    node.dataset.performanceId=node.id;
    if(embedded) node.id='performance-'+node.id;
  }
  if(embedded) for(const node of root.querySelectorAll('[aria-labelledby],[aria-controls]')) {
    for(const attribute of ['aria-labelledby','aria-controls']) if(node.hasAttribute(attribute)) node.setAttribute(attribute,node.getAttribute(attribute).split(/\s+/).map(id=>'performance-'+id).join(' '));
  }
  const initialize=()=> {
    const $=id=>root.querySelector('[data-performance-id="'+id+'"]');
    const endpoint='https://asia-southeast1-driva-pwa.cloudfunctions.net/readDriverCompletionPerformance';
    const labels={all:'All completed',good:'Good',acceptable:'Acceptable',late:'Needs feedback',unknown:'Unrated'};
    const captions={all:'',good:'Days 1-3',acceptable:'Day 4',late:'Day 5 onward',unknown:'Missing dates'};
    let sourceRows=[],rows=[],category='all',scope=[],loadedRange=null,busy=false,detailBusy=false,detailBusyGeneration=0,detailGeneration=0,detailGroups=[],detailCursor=null;
    try {scope=(inheritedScope===null ? JSON.parse(new URL(location.href).searchParams.get('bas')||'[]') : inheritedScope).map(x=>String(x).trim().toUpperCase()).filter(Boolean);}catch(_) {}
    const phDate=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'});
    const parts=Object.fromEntries(phDate.formatToParts(new Date()).map(x=>[x.type,x.value]));
    const today=`${parts.year}-${parts.month}-${parts.day}`;
    const summaryStart='2026-12-01';
    $('from').min=summaryStart;$('to').min=summaryStart;
    $('to').value=today;$('from').value=[summaryStart,new Date(Date.parse(today)-29*86400000).toISOString().slice(0,10)].sort().at(-1);
    const client=createPerformanceClient({storage:sessionStorage,request:async body=> {
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),120000);
      try {
        const response=await fetch(endpoint,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal:controller.signal});
        if(!response.ok) {let error;try {error=(await response.json()).error;}catch(_) {}throw new Error(error||'Summary service is unavailable. Ask your administrator to check deployment.');}
        return await response.json();
      } finally {clearTimeout(timer);}
    }});
    function cell(row,value) {const td=document.createElement('td');td.textContent=value;row.append(td);return td;}
    function options(id,values,first) {
      const select=$(id),previous=select.value;select.replaceChildren();
      for(const value of ['',...values]) {const option=document.createElement('option');option.value=value;option.textContent=value||first;select.append(option);}
      if(values.includes(previous)) select.value=previous;
    }
    function refreshView() {
      invalidateSearch();
      const input={bas:$('ba').value ? [$('ba').value] : scope,jobs:$('job').value ? [$('job').value] : [],driver:$('driver').value,category};
      let result=summarizeRows(rows,input);
      options('driver',result.drivers,'All drivers');
      if(input.driver!==$('driver').value) result=summarizeRows(rows,{...input,driver:$('driver').value});
      const cards=$('cards');cards.replaceChildren();
      for(const key of ['all','good','acceptable','late',...(result.counts.unknown||category==='unknown' ? ['unknown'] : [])]) {
        const button=document.createElement('button');button.type='button';button.className='rating';button.dataset.rating=key;button.setAttribute('aria-pressed',String(category===key));
        const label=document.createElement('span');label.textContent=labels[key];
        const count=document.createElement('strong');count.textContent=result.counts[key].toLocaleString();
        const note=document.createElement('span');note.textContent=(captions[key] ? captions[key]+' / ' : '')+(result.counts.all ? Math.round(result.counts[key]/result.counts.all*100) : 0)+'%';
        button.append(label,count,note);button.onclick=()=>{category=key;refreshView();};cards.append(button);
      }
      const body=$('drivers');body.replaceChildren();
      const drivers=result.byDriver.filter(row=>!$('lateOnly').value||row.late>0);
      for(const driver of drivers) {
        const tr=document.createElement('tr');cell(tr,driver.driverId);
        for(const key of ['all','good','acceptable','late','unknown']) {const count=cell(tr,driver[key].toLocaleString());if(driver[key]>0)count.dataset.rating=key;}
        const action=cell(tr,''),open=document.createElement('button');open.type='button';open.textContent='Open tasks';
        open.onclick=()=>openDetails(driver);action.append(open);body.append(tr);
      }
      $('empty').hidden=drivers.length>0;
      $('scopeHint').textContent=`Assigned dates: ${loadedRange.from} to ${loadedRange.to}. Filters use the loaded summaries.`;
    }
    async function load() {
      if(busy) return;
      const from=$('from').value,to=$('to').value,days=(Date.parse(to)-Date.parse(from))/86400000+1;
      if(!Number.isInteger(days)||days<1||days>180) {$('error').textContent='Choose a valid range of up to 180 days.';$('error').hidden=false;return;}
      busy=true;$('load').disabled=true;$('from').disabled=true;$('to').disabled=true;$('error').hidden=true;
      $('status').textContent='Loading daily totals. Task details are not being downloaded.';
      try {
        const data=await client.summaries(from,to);
        if(!data.coverage.ready) {
          $('report').hidden=true;
          $('status').textContent='Summaries are not ready for '+data.coverage.missingDates.join(', ')+'. Ask your administrator to prepare these dates. Partial totals are not shown.';
          return;
        }
        sourceRows=data.rows;
        rows=sourceRows.filter(row=>!scope.length||scope.includes(row.ba)).sort((a,b)=>b.date.localeCompare(a.date));
        loadedRange={from,to};category='all';
        options('ba',[...new Set(rows.map(x=>x.ba))].filter(Boolean).sort(),'All BAs');
        options('job',[...new Set(rows.map(x=>x.jobType))].filter(Boolean).sort(),'All job types');
        refreshView();$('report').hidden=false;
        $('status').textContent=(data.cached ? 'Using saved summaries / ' : 'Updated ')+new Date(data.checkedAt).toLocaleString()+'.';
        $('status').title='Estimated document reads: '+(data.cached ? 0 : data.documentReads);
      } catch(error) {
        $('error').textContent=error.name==='AbortError' ? 'The summary request timed out. Try again.' : error.message;$('error').hidden=false;
        $('status').textContent=loadedRange ? 'The previous report remains visible for its labelled dates.' : 'No report loaded. No full task download was started.';
      } finally {busy=false;$('load').disabled=false;$('from').disabled=false;$('to').disabled=false;}
    }
    function openDetails(driver) {
      detailGeneration++;detailGroups=driver.groups;detailCursor=null;$('nextDetails').textContent='More tasks';$('nextDetails').hidden=false;$('detailRows').replaceChildren();$('detailError').hidden=true;
      $('detailTitle').textContent=driver.driverId+' / '+labels[category];
      $('details').showModal();loadDetails();
    }
    async function loadDetails() {
      if(detailBusy && detailBusyGeneration===detailGeneration) return;
      detailBusy=true;const generation=detailGeneration;detailBusyGeneration=generation;
      $('nextDetails').disabled=true;$('detailError').hidden=true;$('detailStatus').textContent='Loading one task page...';
      try {
        const data=await client.details(detailGroups,category,detailCursor);
        if(generation!==detailGeneration || !$('details').open) return;
        const format=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Manila',day:'2-digit',month:'short',year:'numeric'});
        for(const task of data.tasks) {
          const row=document.createElement('tr'),customer=cell(row,task.customer||'Unnamed customer');
          const id=document.createElement('div');id.className='muted';id.textContent=task.taskId;customer.append(id);
          cell(row,task.date);cell(row,task.completedAtMillis!==null ? format.format(new Date(task.completedAtMillis)) : 'Not recorded');
          cell(row,task.days??'-');cell(row,labels[task.category]||'Unrated');cell(row,task.meterNumber||'-');$('detailRows').append(row);
        }
        detailCursor=data.nextCursor;$('nextDetails').hidden=!detailCursor;
        $('detailStatus').textContent=$('detailRows').children.length+' tasks shown.';
        $('detailStatus').title='Estimated document reads for this page: '+data.documentReads;
      } catch(error) {if(generation===detailGeneration && $('details').open) {$('detailError').textContent=error.message;$('detailError').hidden=false;$('nextDetails').hidden=false;$('nextDetails').textContent='Retry';}}
      finally {if(generation===detailGeneration) {detailBusy=false;$('nextDetails').disabled=false;}}
    }
    let searchGeneration=0,searchBusy=false,searchOptions=null,searchCursor=null,searchScanned=0,searchSeen=new Set();
    function invalidateSearch() {
      searchGeneration++;searchBusy=false;searchOptions=null;searchCursor=null;
      $('taskSearchResults').hidden=true;$('taskSearchMore').hidden=true;$('taskSearchError').hidden=true;
      $('taskSearchButton').disabled=false;
      $('taskSearchStatus').textContent='Click Search to use the current dates and filters.';
    }
    async function searchTasks(more=false) {
      if(searchBusy||!loadedRange)return;
      if(!more) {
        invalidateSearch();
        const term=$('taskSearchTerm').value.trim();if(!term)return;
        searchOptions={...loadedRange,term,field:$('taskSearchField').value,basis:$('taskSearchBasis').value,
          bas:$('ba').value?[$('ba').value]:scope,job:$('job').value,driver:$('driver').value,category};
        searchScanned=0;searchSeen.clear();$('taskSearchRows').replaceChildren();
      }
      const generation=searchGeneration;searchBusy=true;
      $('taskSearchButton').disabled=true;$('taskSearchMore').disabled=true;$('taskSearchError').hidden=true;
      $('taskSearchStatus').textContent='Searching completed tasks...';
      try {
        const data=await client.search(searchOptions,searchCursor);
        if(generation!==searchGeneration)return;
        const format=new Intl.DateTimeFormat('en-GB',{timeZone:'Asia/Manila',day:'2-digit',month:'short',year:'numeric'});
        for(const task of data.tasks) {
          if(searchSeen.has(task.taskId))continue;searchSeen.add(task.taskId);
          const row=document.createElement('tr'),customer=cell(row,task.customer||'Unnamed customer');
          const id=document.createElement('div');id.className='muted';id.textContent=task.taskId;customer.append(id);
          cell(row,task.driverId||'-');cell(row,task.date||'-');
          cell(row,Number.isFinite(task.completedAtMillis)?format.format(new Date(task.completedAtMillis)):'Not recorded');
          cell(row,task.days??'-');cell(row,labels[task.category]||'Unrated');cell(row,task.meterNumber||'-');cell(row,task.accountNumber||'-');
          $('taskSearchRows').append(row);
        }
        searchCursor=data.nextCursor;searchScanned+=data.scanned||0;
        $('taskSearchResults').hidden=false;$('taskSearchMore').hidden=!searchCursor;
        $('taskSearchStatus').textContent=`${$('taskSearchRows').children.length} matches shown / ${searchOptions.basis==='completed'?'Completed':'Assigned'} dates: ${searchOptions.from} to ${searchOptions.to}.`+(searchCursor?' More records are available; click More matches to continue.':' Search complete.');
        $('taskSearchStatus').title='Records checked: '+searchScanned+'. Estimated reads for this page: '+data.documentReads;
      } catch(error) {
        if(generation!==searchGeneration)return;
        $('taskSearchError').textContent=error.message;$('taskSearchError').hidden=false;
        $('taskSearchStatus').textContent='Search could not be completed. Click Search to try again.';
      } finally {
        if(generation===searchGeneration){searchBusy=false;$('taskSearchButton').disabled=false;$('taskSearchMore').disabled=false;}
      }
    }
    $('taskSearchForm').onsubmit=event=>{event.preventDefault();searchTasks();};
    $('taskSearchMore').onclick=()=>searchTasks(true);
    for(const id of ['taskSearchTerm','taskSearchField','taskSearchBasis'])$(id).addEventListener('input',invalidateSearch);
    $('load').onclick=load;
    for(const id of ['ba','job','driver','lateOnly']) $(id).onchange=refreshView;
    $('nextDetails').onclick=loadDetails;
    $('closeDetails').onclick=()=>$('details').close();
    $('details').addEventListener('close',()=>{detailGeneration++;});

    return {setScope(next) {
      const normalized=(next||[]).map(value=>String(value).trim().toUpperCase()).filter(Boolean);
      if(JSON.stringify(normalized)===JSON.stringify(scope)) return;
      scope=normalized;
      if(!loadedRange) return;
      rows=sourceRows.filter(row=>!scope.length||scope.includes(row.ba)).sort((a,b)=>b.date.localeCompare(a.date));
      options('ba',[...new Set(rows.map(x=>x.ba))].filter(Boolean).sort(),'All BAs');
      options('job',[...new Set(rows.map(x=>x.jobType))].filter(Boolean).sort(),'All job types');
      refreshView();
    }};
  };
  root.performanceController=initialize();return root.performanceController;
}

const standalone=document.querySelector('[data-completion-app]');
if(standalone) mountCompletionPerformance(standalone);
