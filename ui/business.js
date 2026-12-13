/* Offline workspace. All writes go through validated main-process handlers. */
window.Business = (() => {
  let data = {documents:[],projects:[],tasks:[]};
  let view = 'business';
  let query = '';
  let editor = null;
  let busy = false;
  let request = 0;
  const labels = {documents:T('Dokumente'),projects:T('Projekte'),tasks:T('Aufgaben')};
  const statuses = {active:T('Aktiv'),paused:T('Pausiert'),done:T('Erledigt'),todo:T('Offen'),doing:T('In Arbeit')};
  const kinds = {letter:T('Geschäftsbrief'),minutes:T('Besprechungsprotokoll'),note:T('Notiz')};
  const e = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const day = value => value ? value.split('-').reverse().join('.') : T('Ohne Termin');
  const currency = n => new Intl.NumberFormat('de-DE',{style:'currency',currency:'EUR'}).format(n||0);
  const projectName = id => data.projects.find(p=>p.id===id)?.name || T('Ohne Projekt');
  const button = (action,label,id='',key='',cls='btn btn-secondary') => `<button type="button" class="${cls}" data-action="${action}" data-id="${e(id)}" data-key="${key}">${label}</button>`;
  const select = (name,options,value) => `<select name="${name}">${options.map(([v,l])=>`<option value="${e(v)}" ${v===value?'selected':''}>${e(l)}</option>`).join('')}</select>`;
  const field = (label,control) => `<label class="business-field"><span>${label}</span>${control}</label>`;
  const input = (name,value,type='text',required=false,max=200) => `<input name="${name}" type="${type}" value="${e(value)}" ${required?'required':''} maxlength="${max}" ${type==='number'?'min="0" max="1000000000000" step="0.01"':''}>`;
  const projectSelect = value => select('project_id',[['',T('Ohne Projekt')],...data.projects.map(p=>[p.id,p.name])],value);
  const badge = status => `<span class="business-badge ${e(status)}">${e(statuses[status]||status)}</span>`;
  function matching(rows) { return rows.filter(r=>[r.title,r.name,r.description,r.body,r.assignee,projectName(r.project_id)].join(' ').toLocaleLowerCase('de').includes(query.toLocaleLowerCase('de'))); }
  function empty(title,text,action,key) { return `<div class="empty-state"><div class="empty-symbol">＋</div><h3>${title}</h3><p>${text}</p>${button(action,T('Jetzt anlegen'),'',key,'btn btn-primary')}</div>`; }
  function cards(key,rows) {
    if(!rows.length) return query?('<div class="empty-state"><h3>' + T('Keine Treffer') + '</h3><p>' + T('Versuchen Sie einen anderen Suchbegriff.') + '</p></div>'):empty(T('Ihre {0} beginnen hier', [labels[key]]),key==='documents'?T('Briefe, Protokolle und Ideen an einem Ort.'):T('Verknüpfen Sie Ihre Arbeit mit Kunden und klaren Terminen.'),'new',key);
    return `<div class="business-cards">${rows.map(r=>`<article class="business-record"><div class="record-top"><span class="eyebrow">${key==='documents'?e(kinds[r.kind]):T('PROJEKT')}</span>${key==='projects'?badge(r.status):('<span class="business-badge">' + T('Lokal') + '</span>')}</div><h2>${e(r.title||r.name)}</h2><p class="record-description">${e((r.body||r.description||T('Noch keine Beschreibung.')).slice(0,150))}</p><div class="record-meta">${key==='documents'?e(projectName(r.project_id)):`${e(currentStore.clients.find(c=>c.id===r.client_id)?.name||T('Ohne Kunde'))} · ${day(r.due_date)}`}</div>${key==='projects'?`<div class="project-progress"><progress max="${Math.max(1,data.tasks.filter(t=>t.project_id===r.id).length)}" value="${data.tasks.filter(t=>t.project_id===r.id&&t.status==='done').length}"></progress><small>${data.tasks.filter(t=>t.project_id===r.id&&t.status==='done').length}${T('/{0} Aufgaben · Budget {1}', [data.tasks.filter(t=>t.project_id===r.id).length, currency(r.budget)])}</small></div>`:''}<div class="record-actions">${button('edit',T('Öffnen'),r.id,key)}${key==='documents'?button('export','PDF',r.id,key):button('new-task',T('+ Aufgabe'),r.id)}${button('delete',T('Löschen'),r.id,key,'btn btn-danger-outline btn-sm')}</div></article>`).join('')}</div>`;
  }
  function board() {
    const rows=matching(data.tasks);
    return `<div class="task-board">${['todo','doing','done'].map(status=>`<section class="task-column"><h2>${statuses[status]} <span>${rows.filter(t=>t.status===status).length}</span></h2>${rows.filter(t=>t.status===status).map(t=>`<article class="task-card"><div class="record-top"><span class="business-badge ${t.priority==='high'?'high':''}">${t.priority==='high'?T('Hohe Priorität'):T('Normal')}</span>${button('edit',T('Bearbeiten'),t.id,'tasks','text-button')}</div><h3>${e(t.title)}</h3><p>${e(projectName(t.project_id))}</p><div class="task-details"><span class="${t.due_date && t.due_date<localToday()&&t.status!=='done'?'overdue-text':''}">${day(t.due_date)}</span><span>${e(t.assignee||T('Meine Aufgabe'))}</span></div><label class="task-move">${T('Status ändern')}<select aria-label="${T('Status für {0}', [e(t.title)])}" data-task-id="${e(t.id)}">${['todo','doing','done'].map(s=>`<option value="${s}" ${s===status?'selected':''}>${statuses[s]}</option>`).join('')}</select></label></article>`).join('')||('<p class="column-empty">' + T('Hier ist alles aufgeräumt.') + '</p>')}</section>`).join('')}</div>`;
  }
  function hub() {
    const overdue=data.tasks.filter(t=>t.status!=='done'&&t.due_date&&t.due_date<localToday());
    const upcoming=data.tasks.filter(t=>t.status!=='done').sort((a,b)=>(a.due_date||'9999').localeCompare(b.due_date||'9999')).slice(0,5);
    return `<section class="feature-launch"><div><span class="feature-version">${T('NEU · ARBEIT & ERTRAG')}</span><h2>${T('Aus Ihrer Arbeit wird eine Rechnung.')}</h2><p>${T('1. Projekt wählen · 2. Zeit erfassen · 3. Tätigkeiten abrechnen.')}<br>${T('Mit laufendem Timer, Projektkosten und einer klaren Kalkulation.')}</p></div><div>${button('navigate',T('Zeiten erfassen'),'worklog','','btn btn-primary')}${button('navigate',T('Projektcontrolling'),'reports')}</div></section><section class="business-hero"><div><span class="eyebrow">${T('RECHLY BUSINESS WORKSPACE')}</span><h2>${T('Ein guter Arbeitstag')}<br>${T('beginnt mit Überblick.')}</h2><p>${T('Dokumente, Projekte und Finanzen. Gemeinsam organisiert, lokal gespeichert.')}</p>${button('new',T('+ Neues Dokument'),'','documents','btn btn-primary')}${button('navigate',T('Finanzübersicht'),'dashboard')}</div><div class="hero-mark" aria-hidden="true"><span>R</span><small>${T('BUSINESS')}<br>${T('WORKSPACE')}</small></div></section>
      <div class="business-stats">${[['projects',T('Aktive Projekte'),data.projects.filter(p=>p.status==='active').length],['tasks',T('Offene Aufgaben'),data.tasks.filter(t=>t.status!=='done').length],['documents',T('Dokumente'),data.documents.length]].map(([key,label,count])=>`<button data-action="navigate" data-id="${key}"><span>${label}</span><strong>${count}</strong><small>${T('Öffnen →')}</small></button>`).join('')}<div class="deadline-stat"><span>${T('Überfällige Aufgaben')}</span><strong>${overdue.length}</strong><small>${overdue.length?T('Termine prüfen und neu planen'):T('Alles im Zeitplan')}</small></div></div>
      <div class="business-home-grid"><section class="card"><div class="section-heading"><h2>${T('Als Nächstes')}</h2>${button('navigate',T('Alle Aufgaben →'),'tasks')}</div>${upcoming.map(t=>`<div class="agenda-row"><span class="agenda-date">${day(t.due_date)}</span><div><b>${e(t.title)}</b><small>${e(projectName(t.project_id))}</small></div>${button('edit',T('Öffnen'),t.id,'tasks','text-button')}</div>`).join('')||empty(T('Freiraum für Ihre nächsten Schritte'),T('Planen Sie eine Aufgabe und behalten Sie Termine im Blick.'),'new','tasks')}</section><section class="card"><div class="section-heading"><h2>${T('Direkt loslegen')}</h2></div>${[['letter',T('Geschäftsbrief'),T('Korrespondenz mit Kunden und Partnern')],['minutes',T('Besprechungsprotokoll'),T('Entscheidungen und nächste Schritte festhalten')],['note',T('Projektnotiz'),T('Ideen und Anforderungen strukturieren')]].map(([id,title,sub])=>`<button class="template-row" data-action="template" data-id="${id}"><span class="template-icon">${id==='letter'?T('Aa'):id==='minutes'?'≡':'✎'}</span><span><b>${title}</b><small>${sub}</small></span><span>→</span></button>`).join('')}</section></div>`;
  }
  function paint() {
    if (currentView !== view) return;
    const container=document.getElementById('content-container');
    container.innerHTML=`<div class="page-header"><div><div class="eyebrow">${T('BUSINESS SUITE')}</div><h1 class="page-title">${view==='business'?T('Ihr Arbeitsplatz'):labels[view]}</h1><p class="page-subtitle">${view==='business'?T('Guten Überblick. Klare Prioritäten. Mehr Zeit für Ihr Geschäft.'):view==='tasks'?T('Von der Idee bis zum Abschluss – jeder Schritt hat seinen Platz.'):view==='documents'?T('Geschäftsbriefe, Protokolle und Notizen mit PDF- und Text-Export.'):T('Kunden, Budgets, Dokumente und Aufgaben zusammenbringen.')}</p></div>${view==='business'?'':button('new',T('+ {0} anlegen', [view==='documents'?T('Dokument'):view==='projects'?T('Projekt'):T('Aufgabe')]),'',view,'btn btn-primary')}</div>${view==='business'?hub():`<div class="business-toolbar"><label>${T('Durchsuchen')}<input id="business-search" type="search" placeholder="${T('{0} durchsuchen …', [labels[view]])}" value="${e(query)}"></label><span>${T('{0} Einträge · auf diesem Gerät', [data[view].length])}</span></div><div id="business-results">${view==='tasks'?board():cards(view,matching(data[view]))}</div>`}`;
    container.onclick=onAction;
    const search=document.getElementById('business-search');
    if(search) search.oninput=()=>{query=search.value;document.getElementById('business-results').innerHTML=view==='tasks'?board():cards(view,matching(data[view]));};
    container.onchange=async event=>{
      const id=event.target.dataset.taskId;if(!id)return;
      const task=data.tasks.find(t=>t.id===id);event.target.disabled=true;
      try{data=await window.rechly.saveBusiness('tasks',{...task,status:event.target.value});paint();}catch(err){showToast(err.message,'error');paint();}
    };
  }
  function templates(kind) {
    return kind==='letter'?{title:T('Geschäftsbrief'),recipient:'',body:T('Sehr geehrte Damen und Herren,\n\n[Ihr Anliegen]\n\n[Weitere Informationen und nächste Schritte]\n\nMit freundlichen Grüßen\n')+(currentStore.company.name||'')}:kind==='minutes'?{title:T('Besprechungsprotokoll'),recipient:'',body:T('Datum: ')+new Date().toLocaleDateString('de-DE')+T('\nTeilnehmende: \n\nTAGESORDNUNG\n1. \n\nENTSCHEIDUNGEN\n• \n\nNÄCHSTE SCHRITTE\nAufgabe | Verantwortlich | Termin\n')}:{title:T('Projektnotiz'),recipient:'',body:T('ZIEL\n\n\nANFORDERUNGEN\n\n\nOFFENE FRAGEN\n\n\nNÄCHSTE SCHRITTE\n')};
  }
  function openEditor(key,id='',preset={}) {
    const record=id?data[key].find(r=>r.id===id):{};if(!record)return;
    const r={...record,...preset};
    editor={key,id,dirty:false,opener:document.activeElement};
    let fields='';
    if(key==='documents') fields=field(T('Titel'),input('title',r.title,'text',true))+`<div class="form-grid">${field(T('Dokumenttyp'),select('kind',Object.entries(kinds),r.kind||'note'))}${field(T('Projekt'),projectSelect(r.project_id||''))}</div>`+field(T('Empfänger / Teilnehmende'),`<textarea name="recipient" rows="2" maxlength="1000">${e(r.recipient)}</textarea>`)+field(T('Dokumentinhalt'),`<textarea class="document-body" name="body" rows="14" maxlength="100000" placeholder="${T('Ihr Text …')}">${e(r.body)}</textarea>`);
    if(key==='projects') fields=field(T('Projektname'),input('name',r.name,'text',true))+`<div class="form-grid">${field(T('Kunde'),select('client_id',[['',T('Ohne Kunde')],...currentStore.clients.map(c=>[c.id,c.name])],r.client_id||''))}${field(T('Status'),select('status',[['active',T('Aktiv')],['paused',T('Pausiert')],['done',T('Erledigt')]],r.status||'active'))}${field(T('Zieldatum'),input('due_date',r.due_date,'date'))}${field(T('Planbudget netto (€)'),input('budget',r.budget||0,'number'))}</div>`+field(T('Beschreibung'),`<textarea name="description" rows="5" maxlength="10000">${e(r.description)}</textarea>`);
    if(key==='tasks') fields=field(T('Aufgabe'),input('title',r.title,'text',true,300))+`<div class="form-grid">${field(T('Projekt'),projectSelect(r.project_id||''))}${field(T('Kontakt / Notiz (optional)'),input('assignee',r.assignee))}${field(T('Termin'),input('due_date',r.due_date,'date'))}${field(T('Priorität'),select('priority',[['normal',T('Normal')],['high',T('Hoch')]],r.priority||'normal'))}${field(T('Status'),select('status',[['todo',T('Offen')],['doing',T('In Arbeit')],['done',T('Erledigt')]],r.status||'todo'))}</div>`;
    const dialog=document.getElementById('business-editor');
    dialog.innerHTML=`<form id="business-form"><header><div><span class="eyebrow">${labels[key]}</span><h2 id="business-editor-title">${id?T('Bearbeiten'):T('Neu anlegen')}</h2></div>${button('close',T('Schließen'))}</header><div class="business-form-body">${fields}<p id="business-form-error" role="alert"></p></div><footer><span id="business-save-state" role="status">${id?T('Gespeicherten Eintrag bearbeiten'):T('Noch nicht gespeichert')}</span><div>${id&&key==='tasks'?button('delete',T('Löschen'),id,key,'btn btn-danger-outline'):''}${id&&key==='documents'?button('export-text',T('Text exportieren'),id):''}${button('close',T('Abbrechen'))}<button class="btn btn-primary" type="submit">${T('Speichern')}</button></div></footer></form>`;
    dialog.onclick=onAction;
    const form=dialog.querySelector('form');form.oninput=()=>{editor.dirty=true;document.getElementById('business-save-state').textContent=T('Ungespeicherte Änderungen');};
    form.onsubmit=async event=>{
      event.preventDefault();if(busy)return;busy=true;const submit=form.querySelector('[type=submit]');submit.disabled=true;
      const payload=Object.fromEntries(new FormData(form));if(id)payload.id=id;if(key==='projects')payload.budget=Number(payload.budget);
      try{data=await window.rechly.saveBusiness(key,payload);editor.dirty=false;closeEditor();paint();showToast(T('Erfolgreich gespeichert.'));}catch(err){document.getElementById('business-form-error').textContent=err.message;}finally{busy=false;submit.disabled=false;}
    };
    dialog.showModal();form.querySelector('input').focus();
  }
  function closeEditor() {
    if(busy && editor?.dirty)return;
    if(editor?.dirty&&!confirm(T('Ungespeicherte Änderungen verwerfen?')))return;
    const opener=editor?.opener;document.getElementById('business-editor').close();editor=null;opener?.focus();
  }
  async function onAction(event) {
    const el=event.target.closest('[data-action]');if(!el)return;
    const {action,id,key}=el.dataset;
    try {
      if(action==='navigate')showView(id);
      if(action==='new')openEditor(key);
      if(action==='edit')openEditor(key,id);
      if(action==='new-task')openEditor('tasks','',{project_id:id});
      if(action==='template')openEditor('documents','',{...templates(id),kind:id});
      if(action==='close')closeEditor();
      if(action==='delete'&&confirm(T('Diesen Eintrag dauerhaft löschen?'))) {data=await window.rechly.deleteBusiness(key,id);if(editor){editor.dirty=false;closeEditor();}paint();showToast(T('Eintrag gelöscht.'));}
      if(action==='export'||action==='export-text') {
        if(editor?.dirty){showToast(T('Bitte speichern Sie Ihre Änderungen vor dem Export.'),'error');return;}
        el.disabled=true;const result=await window.rechly.exportDocument(id,action==='export'?'pdf':'txt');if(result.success)showToast(T('Dokument exportiert.'));
      }
    }catch(err){showToast(err.message,'error');}finally{el.disabled=false;}
  }
  async function render(nextView) {
    view=nextView;query='';const generation=++request;
    document.getElementById('content-container').innerHTML=('<div class="empty-state" role="status">' + T('Arbeitsplatz wird geladen …') + '</div>');
    try { const result=await window.rechly.getBusiness();if(generation!==request||currentView!==nextView)return;data=result;paint(); }
    catch(err){if(currentView===nextView)document.getElementById('content-container').innerHTML=`<div class="empty-state" role="alert"><h3>${T('Arbeitsplatz konnte nicht geladen werden')}</h3><p>${e(err.message)}</p><button class="btn btn-secondary" onclick="Business.render('${nextView}')">${T('Erneut versuchen')}</button></div>`;}
  }
  document.addEventListener('DOMContentLoaded',()=>{
    const dialog=document.createElement('dialog');dialog.id='business-editor';dialog.setAttribute('aria-labelledby','business-editor-title');document.body.append(dialog);
    dialog.addEventListener('cancel',event=>{event.preventDefault();closeEditor();});
    window.addEventListener('beforeunload',event=>{if(editor?.dirty){event.preventDefault();event.returnValue='';}});
  });
  return {render};
})();
