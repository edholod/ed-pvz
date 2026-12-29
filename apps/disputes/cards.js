import {screenshotButton,exportHolding} from './holding-shot.mjs?v=1';
import {loadSnapshot,saveSnapshot} from './snapshot.mjs?v=24';
let pastCards=[],savedAt=0, archiveReady=false, generation=0;
function offline(){
 if(!savedAt)return;
 $('sync-state').textContent='Нет свежих данных · повторим автоматически';
 $('sync-info').textContent='Снимок от '+new Date(savedAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК. Время проверки WB указано отдельно.';
}
async function restoreSnapshot(){
 const version=generation;
 try{
  const data=await loadSnapshot(ADMIN);
  if(!data||version!==generation||!permitted()||savedAt)return;
  ({organizations,points,observations,scopes,savedAt}=data);
  pastCards=data.pastCards||[];
  notes=new Map(data.notes);
  pointTickets=new Map(data.tickets);
  holdingArchive.restore(ADMIN,data.archive);
  updateMonths();render();offline();
  $('holding-update-time').textContent='Удержания · '+updateTime(scopes,holdingUpdateKeys(points));
  $('holding-update-time').hidden=false;
  $('sync-coverage')?.replaceChildren(...syncCoverage(scopes,points).map(text=>Object.assign(document.createElement('li'),{textContent:text})));
 }catch{ /* Missing or invalid snapshots never prevent an authenticated refresh. */ }
}
import { createHoldingArchive } from './holding-archive.mjs?v=24';
import { holdingUpdateKeys, recentlyUpdated, syncCoverage, updateTime } from './update-time.mjs?v=sync-coverage';
import { bindPointSections, renderPointSections } from './point-sections.mjs?v=wb-local-18';
import { createTicketHistory } from './ticket-history.mjs';
import { bindTicketArchive, personalTicketGroups, renderTicketArchive, groupPointTickets, renderPointTickets, renderUrgentTickets, updateReplyCountdowns } from './point-tickets.mjs?v=ticket-coverage-three-hours';
import { showInvite } from './owner-invite.js?v=3';
import{STATUSES,STATUS_CLASSES,FIELDS,blankNote,initialNote,eligible,visibleObservations,mapNotes,monthKey,monthGroups,attachSourceTickets,pointCoverage,sourceMatches,validateNote,photoPath,csvCell,manualHangingObservation}from'./cards-model.mjs?v=manual-hanging-1';
const BASE='https://duerixyhzapotoeclggz.supabase.co',KEY='sb_publishable_fKE2S2rAz7VMa54rgO4uvQ_vyzFPwmV',ADMIN='0f75065b-2b26-4a87-bf26-005f5a2284d4',api=window.EdPVZAccount,$=id=>document.getElementById(id),esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let organizations=[],points=[],scopes=[],observations=[],notes=new Map(),drafts=new Map(),photos=new Map(),selected=new URLSearchParams(location.search).has('all')?'__all__':null,busy=false,timer,readyPhotos=new Set();
let pointTickets = new Map(), pointTicketsFailed = false;
const ticketTabs = new Map();
const pointKey = id => JSON.stringify([selected, id]);
const holdingArchive = createHoldingArchive(api, rest);
const pointSections = bindPointSections($('view'), api, pointKey, holdingArchive);
const chosen=new Set();
const opened=new Set(),openedCards=new Set(),cacheKey='edpvz-dispute-drafts-v1:'+ADMIN;
function permitted(){return api?.signedIn&&api.user?.id===ADMIN}
async function rest(path,options={}){const session=await Promise.race([api.ensure(),new Promise((_,reject)=>setTimeout(()=>reject(Error('Истекло время ожидания авторизации')),12000))]);if(!session||!permitted())throw Error('Доступ запрещён');const r=await fetch(BASE+'/rest/v1/'+path,{signal:options.signal||AbortSignal.timeout(30000),...options,headers:{apikey:KEY,Authorization:'Bearer '+session.access_token,'Content-Type':'application/json',...(options.headers||{})}});if(!r.ok){const e=Error('Не удалось сохранить или получить данные ('+r.status+', '+path.split('?')[0]+')');e.status=r.status;throw e}if(r.status===204)return null;
 const data=await r.json();
 if(options.headers?.Prefer==='count=exact'){
  const total=r.headers.get('content-range')?.split('/')[1];
  if(total&&/^\d+$/.test(total)){
   const query=new URLSearchParams(path.split('?')[1]);
   if(!Array.isArray(data)||data.length!==Math.min(Number(query.get('limit')),Math.max(0,Number(total)-Number(query.get('offset')))))throw Error('Получена только часть списка');
  }
 }
 return data}
const ticketHistory = createTicketHistory(async id => {
 const ticket = (await rest('edpvz_dispute_tickets?select=title,ticket_number,history_complete&id=eq.'+encodeURIComponent(id)))[0];
 if (!ticket) throw Error('Тикет недоступен');
 const messages = await all('edpvz_dispute_ticket_messages?select=author_role,message_text,message_at,raw&is_current=eq.true&order=sequence_number.asc.nullslast,message_at.asc,id.asc&ticket_id=eq.'+encodeURIComponent(id));
 return { ...ticket, messages };
});
async function all(path){const rows=[];for(let offset=0;offset<100000;offset+=1000){const batch=await rest(path+(path.includes('?')?'&':'?')+'limit=1000&offset='+offset,{headers:{Prefer:'count=exact'}});rows.push(...batch);if(batch.length<1000)return rows}throw Error('Слишком большой список')}
function persist(){try{localStorage.setItem(cacheKey,JSON.stringify([...drafts]))}catch{$('load-error').textContent='Черновик не поместился на устройстве. Нажми «Сохранить» в карточке.'}}
function note(id){return drafts.get(id)?.value||notes.get(id)||initialNote(observations.find(row=>row.id===id)||pastCards.find(row=>row.id===id)||{})}
function holdingArchiveButton(rows) {
  const restoring = $('holding-archive').getAttribute('aria-pressed') === 'true';
  return '<button type="button" class="ticket-archive-action" data-holding-archive="' +
    esc(JSON.stringify(rows.map(row => String(row.id)))) + '">' +
    (restoring ? 'Вернуть из архива' : 'В архив') + '</button>';
}
function filtered(source=observations){const q=$('search').value.toLocaleLowerCase('ru').trim(),status=$('status-filter').value;return source.filter(row=>{const n=note(row.id),org=organizations.find(o=>o.research_id===row.organization_research_id),point=points.find(p=>p.wb_point_id===row.wb_point_id);return sourceMatches(row,$('wb-appeal-filter').value)&&(!$('month-filter').value||monthKey(n)===$('month-filter').value)&&(!status||n.status===status)&&(!q||[row.title,row.barcode,org?.name_exact,point?.address_observed,row.wb_point_id,n.sticker,n.ticket_number,row.raw?.ticket_number,n.comment].some(value=>String(value||'').toLocaleLowerCase('ru').includes(q)))})}
function ownerCard(org,rows){const pp=points.filter(p=>p.organization_research_id===org.research_id);return '<button class="owner" data-owner="'+esc(org.research_id)+'"><strong>'+esc(org.name_exact)+'</strong><small>'+pp.length+' ПВЗ</small><b>'+rows.length+' удержаний в работе</b><span class="arrow" aria-hidden="true">Открыть →</span></button>'}
const labels={sticker:'ШК / Стикер',cost:'Стоимость, ₽',withholding_date:'Создать обращение до',withholding_type:'Тип удержания',employee_fault:'Вина сотрудника',employee_fault_date:'Дата фиксации вины',ticket_number:'Номер тикета',comment:'Комментарий'};
function formField(key,n){const value=n[key]??'',wide=key==='comment'?' wide':'';return '<label class="'+wide+'">'+labels[key]+(key==='comment'?'<textarea name="comment" maxlength="20000">'+esc(value)+'</textarea>':'<input name="'+key+'" type="'+(key.endsWith('_date')?'date':'text')+'" '+(key==='cost'?'inputmode="decimal" ':key==='sticker'?'inputmode="numeric" ':'')+'value="'+esc(value)+'" maxlength="200" autocomplete="off">')+'</label>'}
function copyButton(value){const v=String(value??'').trim();return v&&v!=='—'?'<button type="button" class="copy-number" data-copy-number="'+esc(v)+'" title="Скопировать номер" aria-label="Скопировать '+esc(v)+'">⧉</button>':''}
document.addEventListener('click',async event=>{const button=event.target.closest('[data-copy-number]');if(!button)return;event.preventDefault();event.stopPropagation();const value=button.dataset.copyNumber;try{if(navigator.clipboard?.writeText)await navigator.clipboard.writeText(value);else{const input=document.createElement('textarea');input.value=value;input.style.position='fixed';input.style.opacity='0';document.body.append(input);input.select();if(!document.execCommand('copy'))throw Error('copy failed');input.remove()}const old=button.textContent;button.textContent='✓';setTimeout(()=>{if(button.isConnected)button.textContent=old},1600)}catch{button.textContent='Не удалось скопировать'}});
function sourceBadge(row){const ticket=row.wb_ticket;if(!ticket?.number)return '';const checked=ticket.checked_at?new Date(ticket.checked_at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',day:'2-digit',month:'2-digit',hour:'2-digit',minute:'2-digit'})+' МСК':'время проверки неизвестно';return '<div class="wb-ticket">WB: обращение № '+esc(ticket.number)+copyButton(ticket.number)+(ticket.status?' · '+esc(ticket.status):' · статус не прочитан')+'<small>Последняя проверка статуса: '+esc(checked)+'</small></div>'}
function card(row){const n=note(row.id),draft=drafts.get(row.id),color=STATUS_CLASSES[STATUSES.indexOf(n.status)]||'new',expected=photos.get(row.photo_url),path=readyPhotos.has(expected)?expected:null;
const price=n.cost===null||n.cost===''?'—':Number(n.cost).toLocaleString('ru-RU')+' ₽',date=n.withholding_date?new Date(n.withholding_date+'T00:00:00Z').toLocaleDateString('ru-RU',{timeZone:'UTC'}):'Не указан WB';
return '<article class="case '+color+'" data-case="'+esc(row.id)+'"'+(chosen.has(row.id)?' style="outline:3px solid #a331e7"':'')+'><div class="case-summary"><div class="photo-box">'+(path?'<img loading="lazy" src="https://raw.githubusercontent.com/edholod/ed-pvz/main/'+esc(path)+'" alt="Фото товара" data-photo>':row.photo_url?'Фото готовится':'Без фото')+'</div><div class="case-facts"><h3>'+esc(row.title||'Товар WB')+'</h3><dl><div><dt>ШК / Стикер</dt><dd>'+esc(n.sticker||'—')+copyButton(n.sticker)+'</dd></div><div><dt>Стоимость</dt><dd>'+esc(price)+'</dd></div><div><dt>Обращение до</dt><dd>'+esc(date)+'</dd></div></dl><p class="compact-type">'+esc(n.withholding_type||row.category)+(row.source_namespace==='manual:v1'?' · Добавлено вручную':'')+'</p><span class="status-badge">'+esc(n.status)+'</span>'+sourceBadge(row)+holdingArchiveButton([row])+screenshotButton()+'</div></div><details class="card-editor" data-card="'+esc(row.id)+'"'+(openedCards.has(row.id)?' open':'')+'><summary>Статус и анкета'+(draft?' · есть несохранённые изменения':'')+'</summary><form class="case-form" data-organization="'+esc(row.organization_research_id)+'" data-id="'+esc(row.id)+'"><div class="fields"><label class="wide">Статус обращения<select name="status" class="status-select">'+STATUSES.map(st=>'<option'+(st===n.status?' selected':'')+'>'+esc(st)+'</option>').join('')+'</select></label>'+FIELDS.map(key=>formField(key,n)).join('')+'</div><div class="save-row"><button class="primary" type="submit">Сохранить</button><span class="save-state" role="status">'+(draft?'Не сохранено':notes.has(row.id)?'Сохранено':'Поля ещё не заполнены')+'</span></div><p class="conflict" role="alert"></p><button type="button" data-reload="'+esc(row.id)+'" hidden>Загрузить сохранённую версию</button></form></details></article>'}
function groupedCards(rows){const groups=new Map();for(const row of rows){const n=String(notes.get(row.id)?.group_id||'').trim();const key=n?JSON.stringify([row.organization_research_id,row.wb_point_id,n]):row.id;if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row)}return [...groups.values()].map(items=>items.length===1?card(items[0]):groupCard(items)).join('')}
function groupCard(items){const ns=items.map(row=>note(row.id)),unique=values=>[...new Set(values.filter(Boolean))].join(' · ')||'—',dates=ns.map(n=>n.withholding_date).filter(Boolean).sort(),statuses=unique(ns.map(n=>n.status)),color=ns.every(n=>n.status===ns[0].status)?STATUS_CLASSES[STATUSES.indexOf(ns[0].status)]:'new';return '<article class="case '+esc(color)+'" style="grid-column:1/-1"><h3>Общее удержание · '+items.length+' товаров</h3><div style="display:grid;gap:6px;margin:12px 0">'+items.map((row,i)=>{const path=photos.get(row.photo_url);return '<div style="display:flex;align-items:center;gap:10px;border-bottom:1px solid #9993;padding:5px 0"><div style="width:40px;height:48px;flex:none">'+(readyPhotos.has(path)?'<img loading="lazy" data-photo src="https://raw.githubusercontent.com/edholod/ed-pvz/main/'+esc(path)+'" style="width:100%;height:100%;object-fit:contain;border-radius:5px" alt="">':'<span>—</span>')+'</div><div style="flex:1;min-width:0"><strong>'+esc(row.title||'Товар WB')+'</strong><br><small>ШК: '+esc(ns[i].sticker||row.barcode)+copyButton(ns[i].sticker||row.barcode)+'</small></div><b>'+esc(Number(ns[i].cost||0).toLocaleString('ru-RU'))+' ₽</b></div>'}).join('')+'</div><div class="case-facts"><dl><div><dt>Общая стоимость</dt><dd>'+ns.reduce((sum,n)=>sum+Number(n.cost||0),0).toLocaleString('ru-RU')+' ₽</dd></div><div><dt>Обращение до (ближайший срок)</dt><dd>'+esc(dates[0]?dates[0].split('-').reverse().join('.'):'Не указан WB')+'</dd></div><div><dt>Тикеты</dt><dd>'+esc(unique(items.map((row,i)=>ns[i].ticket_number||row.raw?.ticket_number)))+'</dd></div></dl><p class="compact-type">'+esc(unique(ns.map(n=>n.withholding_type)))+'</p><span class="status-badge">'+esc(statuses)+'</span></div>'+holdingArchiveButton(items)+screenshotButton().replace('data-holding-shot','data-holding-shot data-shot-ids="'+esc(JSON.stringify(items.map(r=>r.id)))+'"')+groupEditor(items,ns)+'</article>'}

const groupOpen=new Set();
function groupEditor(items,ns){const id=notes.get(items[0].id)?.group_id;const common=key=>ns.every(n=>String(n[key]??'')===String(ns[0][key]??''))?ns[0][key]:'';const fields=['withholding_date','withholding_type','employee_fault','employee_fault_date','ticket_number','comment'];return '<details class="group-editor" data-group-editor="'+esc(id)+'"'+(groupOpen.has(id)?' open':'')+'><summary>Статус и анкета всей группы</summary><form class="group-form" data-group-id="'+esc(id)+'"><p>Изменённые поля применяются ко всем товарам группы. ШК и стоимость каждого товара сохраняются.</p><div class="fields"><label class="wide">Статус обращения<select name="status"><option value="">Не менять</option>'+STATUSES.map(st=>'<option'+(st===common('status')?' selected':'')+'>'+esc(st)+'</option>').join('')+'</select></label>'+fields.map(key=>formField(key,{[key]:common(key)})).join('')+'</div><div class="save-row"><button class="primary" type="submit">Сохранить для всех товаров</button><span class="group-save-state" role="status"></span></div></form></details>'}
const groupChanges=new Map();
$('view').addEventListener('toggle',e=>{if(e.target.matches('.group-editor')){const id=e.target.dataset.groupEditor;e.target.open?groupOpen.add(id):groupOpen.delete(id)}},true);
$('view').addEventListener('input',e=>{const form=e.target.closest('.group-form');if(!form||!e.target.name)return;const id=form.dataset.groupId;if(!groupChanges.has(id))groupChanges.set(id,{});groupChanges.get(id)[e.target.name]=e.target.value;});
$('view').addEventListener('submit',async e=>{const form=e.target.closest('.group-form');if(!form)return;e.preventDefault();const id=form.dataset.groupId,changes={...groupChanges.get(id)};if(!changes.status)delete changes.status;const items=observations.filter(row=>notes.get(row.id)?.group_id===id);const status=form.querySelector('.group-save-state'),button=form.querySelector('button[type=submit]');if(!Object.keys(changes).length){status.textContent='Нет изменений';return;}if(items.some(row=>drafts.has(row.id))){status.textContent='Сначала сохраните индивидуальные черновики';return;}button.disabled=true;let done=0;try{const values=items.map(row=>validateNote({...note(row.id),...changes}));for(let i=0;i<items.length;i++){const row=items[i],existing=notes.get(row.id),target=existing.canonical_id||row.id;const result=await rest('edpvz_dispute_notes?observation_id=eq.'+encodeURIComponent(target)+'&revision=eq.'+existing.revision,{method:'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(values[i])});if(!result?.length)throw Error('Карточка изменена в другом окне');notes.set(row.id,{...result[0],canonical_id:target});done++;}groupChanges.delete(id);document.activeElement?.blur();render();const next=[...$('view').querySelectorAll('.group-form')].find(x=>x.dataset.groupId===id);if(next)next.querySelector('.group-save-state').textContent='Сохранено для '+done+' товаров';}catch(err){status.textContent='Сохранено '+done+' из '+items.length+': '+err.message;}finally{button.disabled=false}});
function monthlyCards(rows){return monthGroups(rows,note).map(group=>'<section class="month-group"><h3 class="month-heading">'+esc(group.label)+' <span>'+group.rows.length+'</span></h3><div class="cases">'+groupedCards(group.rows)+'</div></section>').join('')}
function updateMonths(){const select=$('month-filter'),previous=select.value;select.innerHTML='<option value="">Все месяцы</option>'+monthGroups($('holding-archive').getAttribute('aria-pressed')==='true'?[...observations,...pastCards]:observations,note).map(g=>'<option value="'+esc(g.key)+'">'+esc(g.label)+'</option>').join('');select.value=[...select.options].some(o=>o.value===previous)?previous:''}
function render(){const root=$('view');const before=[...root.querySelectorAll('[data-case],.point[data-point],.group-editor')].filter(el=>el.getClientRects().length&&el.getBoundingClientRect().bottom>0).sort((a,b)=>Math.abs(a.getBoundingClientRect().top)-Math.abs(b.getBoundingClientRect().top))[0];const attr=before&&['data-case','data-point','data-group-editor'].find(k=>before.hasAttribute(k));const key=attr&&before.getAttribute(attr),top=before?.getBoundingClientRect().top;try{renderView()}finally{if(attr&&key){const after=[...root.querySelectorAll('['+attr+']')].find(el=>el.getAttribute(attr)===key&&el.getClientRects().length);if(after){const delta=after.getBoundingClientRect().top-top;if(Math.abs(delta)>1)window.scrollBy({top:delta,behavior:'instant'});}}}}
function archiveHistory(){
 if($('holding-archive').getAttribute('aria-pressed')!=='true')return '';
 const list=filtered(pastCards).filter(row=>holdingArchive.has('card:'+row.id)&&(selected!=='__all__'||row.source_namespace!=='manual:v1')&&
   (!selected||selected==='__all__'||selected===row.organization_research_id));
 if(!list.length)return '';
 const open=$('view').querySelector('.past-holdings')?.open?' open':'';
 return '<details class="point past-holdings"'+open+'><summary>Ранее в удержаниях · '+list.length+'</summary>'+
 '<p class="source-explanation">Эти товары больше не входят в текущий список WB. Сохранены последние сведения и ваши отметки.</p>'+
 list.map(row=>{
  const n=note(row.id);
  const fields=[row.title,row.category,'ПВЗ '+row.wb_point_id,'ШК '+row.barcode,n.status,n.comment];
  return '<article class="case"><b>'+esc(fields[0]||fields[1])+'</b><p>'+fields.slice(1).filter(Boolean).map(esc).join(' · ')+'</p>'+
   '<small>Последнее появление в WB · '+esc(new Date(row.last_seen_at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'}))+' МСК</small></article>';
 }).join('')+'</details>';
}
function renderView(){if(selected&&selected!=='__all__'&&!organizations.some(o=>o.research_id===selected)){selected=null;document.activeElement?.blur()}if(document.activeElement?.closest('.case-form,.group-form')||groupChanges.size)return;showInvite(selected==='__all__'?null:selected);showManualForm();const archived={has:id=>holdingArchive.has('card:'+id)}, showArchived=$('holding-archive').getAttribute('aria-pressed')==='true';const eligible=observations.filter(row=>(selected!=='__all__'||row.source_namespace!=='manual:v1')&&(!selected||selected==='__all__'||row.organization_research_id===selected));const archivedCount=eligible.filter(row=>archived.has(String(row.id))).length;
 const historical=pastCards.filter(row=>archived.has(String(row.id))&&(selected!=='__all__'||row.source_namespace!=='manual:v1')&&(!selected||selected==='__all__'||selected===row.organization_research_id)).length;
 $('holding-archive').textContent='Архив удержаний · '+(archivedCount+historical);const rows=filtered().filter(row=>(selected!=='__all__'||row.source_namespace!=='manual:v1')&&archived.has(String(row.id))===showArchived);const visiblePoints=points.filter(point=>!selected||selected==='__all__'||point.organization_research_id===selected);const groupedTickets=personalTicketGroups(pointTickets,api.user?.id);const archive=renderTicketArchive(groupedTickets,visiblePoints,esc,$('view').querySelector('.personal-ticket-archive')?.open);const urgent=renderUrgentTickets(groupedTickets,visiblePoints,esc,pointTicketsFailed,scopes)+archive+archiveHistory();$('filter-count').textContent=(showArchived?'Текущие в архиве по фильтрам: ':'По фильтрам: ')+rows.length+' из '+(showArchived?archivedCount:eligible.length-archivedCount)+' товаров';$('reset-filters').hidden=![$('search').value,$('status-filter').value,$('month-filter').value,$('wb-appeal-filter').value].some(Boolean);$('back').hidden=!selected;if(selected==='__all__'){$('back').hidden=false;$('filter-count').textContent=(showArchived?'Текущие в архиве: ':'Автоматически добавлено WB: ')+rows.length+' записей';$('view').innerHTML='<h2>Все автоматические удержания</h2>'+archive+archiveHistory()+'<p class="point-tickets-status">'+esc(updateTime(scopes,holdingUpdateKeys(points)))+'</p><p class="source-explanation">Общий список по всем собственникам и адресам. Ручные записи исключены. Правки сохраняются в общих карточках собственников.</p>'+monthGroups(rows,note).map(group=>'<section class="month-group"><h3 class="month-heading">'+esc(group.label)+' <span>'+group.rows.length+'</span></h3><div class="cases">'+group.rows.map(row=>{const org=organizations.find(o=>o.research_id===row.organization_research_id),point=points.find(p=>p.wb_point_id===row.wb_point_id);return '<div class="all-withholding-item"><div class="all-withholding-address"><strong>'+esc(point?.address_observed||'ПВЗ '+row.wb_point_id)+'</strong><small>'+esc(org?.name_exact||'')+' · ПВЗ '+esc(row.wb_point_id)+'</small></div>'+card(row)+'</div>'}).join('')+'</div></section>').join('');return}if(!selected){$('view').innerHTML=urgent+'<div class="owners">'+organizations.map(org=>ownerCard(org,rows.filter(row=>row.organization_research_id===org.research_id))).join('')+'</div>';return}const org=organizations.find(o=>o.research_id===selected);if(!org){selected=null;renderView();return}const pp=points.filter(p=>p.organization_research_id===selected);$('view').innerHTML=urgent+'<h2>'+esc(org.name_exact)+'</h2>'+pp.map(point=>{const rr=rows.filter(row=>row.wb_point_id===point.wb_point_id&&row.organization_research_id===selected),coverage=pointCoverage(point,scopes);const disputes = '<div class="point-months"><p class="point-tickets-status">Зависшие · '+esc(updateTime(scopes,holdingUpdateKeys([point],['hanging'])))+'</p>'+(coverage<3?'<p class="coverage-warning">ПВЗ проверен не полностью. Список ещё пополняется.</p>':'')+(rr.length?monthlyCards(rr):'<p class="empty">'+(coverage<3?'Данные этого ПВЗ ещё загружаются. Это не означает отсутствие удержаний.':'Нет товаров в работе по выбранным условиям.')+'</p>')+'</div>';
const tickets = renderUrgentTickets(groupedTickets, [point], esc, pointTicketsFailed, scopes)
 + renderPointTickets(point, groupedTickets, scopes, pointTicketsFailed, ticketTabs.get(pointKey(point.wb_point_id)), esc, true);
return '<details class="point" data-point="'+esc(point.wb_point_id)+'"'+(opened.has(point.wb_point_id)?' open':'')+'><summary><span><span class="point-title">'+esc(point.address_observed||'ПВЗ '+point.wb_point_id)+'</span><small>ПВЗ '+esc(point.wb_point_id)+' · проверено '+coverage+'/3 разделов WB</small></span><span class="point-count">'+rr.length+' удержаний</span></summary>'
 + renderPointSections(point, pointSections.active(point.wb_point_id), disputes, tickets)+'</details>' }).join('');void pointSections.hydrate();for(const image of document.querySelectorAll('[data-photo]'))image.addEventListener('error',()=>{image.parentElement.textContent='Фото переносится в GitHub';},{once:true})}
function capture(form){if(form.dataset.organization&&!organizations.some(o=>o.research_id===form.dataset.organization))return false;const data=Object.fromEntries(new FormData(form)),id=form.dataset.id,previous=drafts.get(id),base=previous?.base??notes.get(id)?.revision??null;drafts.set(id,{value:data,base,organization:form.dataset.organization||observations.find(row=>row.id===id)?.organization_research_id||previous?.organization,target:previous?.target||notes.get(id)?.canonical_id||id});persist();const article=form.closest('.case');article.className='case '+(STATUS_CLASSES[STATUSES.indexOf(data.status)]||'new');article.querySelector('.status-badge').textContent=data.status;form.querySelector('.save-state').textContent='Не сохранено'}
async function save(form){if(capture(form)===false)return;const id=form.dataset.id,draft=drafts.get(id),button=form.querySelector('[type=submit]'),error=form.querySelector('.conflict');button.disabled=true;error.textContent='';let value;try{value=validateNote(draft.value);const target=draft.target||id;const path='edpvz_dispute_notes'+(draft.base===null?'':'?observation_id=eq.'+encodeURIComponent(target)+'&revision=eq.'+draft.base);const result=await rest(path,{method:draft.base===null?'POST':'PATCH',headers:{Prefer:'return=representation'},body:JSON.stringify(draft.base===null?{observation_id:target,owner_id:ADMIN,...value}:value)});if(!result?.length){const e=Error('Эта карточка изменена в другом окне. Твой черновик сохранён на этом устройстве.');e.status=409;throw e}notes.set(id,{...result[0],canonical_id:target});if(JSON.stringify(drafts.get(id)?.value)===JSON.stringify(draft.value)){drafts.delete(id);persist();form.querySelector('.save-state').textContent='Сохранено'}else{drafts.get(id).base=result[0].revision;persist();form.querySelector('.save-state').textContent='Есть новые изменения'} }catch(e){error.textContent=e.status===409?'Карточка уже изменена в другом окне. Черновик сохранён на этом устройстве. Сначала открой сохранённую версию и сравни данные.':e.message;form.querySelector('[data-reload]').hidden=e.status!==409;form.querySelector('.save-state').textContent='Не сохранено'}finally{button.disabled=false}}
const manualForm = $('manual-hanging-form');
const manualPicker = $('manual-hanging-point');
const manualStatus = $('manual-hanging-status');
let manualContext = null;
let manualRequest = null;
let manualSaving = false;
let refreshTask = null;

function showManualForm() {
 const panel = $('manual-hanging');
 const available = points.filter(point => point.organization_research_id === selected);
 const context = JSON.stringify([selected, available.map(point => [point.wb_point_id, point.address_observed])]);
 panel.hidden = !selected || !available.length;
 if (context === manualContext) return;
 const previous = manualPicker.value;
 const changedOwner = JSON.parse(manualContext || '[null]')[0] !== selected;
 manualContext = context;
 if (changedOwner) {
  manualForm.reset();
  manualStatus.textContent = '';
  panel.open = false;
  manualRequest = null;
 }
 manualPicker.replaceChildren(...available.map(point =>
  new Option(point.address_observed || 'ПВЗ ' + point.wb_point_id, point.wb_point_id)));
 if (!changedOwner && available.some(point => point.wb_point_id === previous)) manualPicker.value = previous;
}

manualForm.addEventListener('submit', async event => {
 event.preventDefault();
 const button = manualForm.querySelector('button[type=submit]');
 if (button.disabled || !permitted() || !selected) return;
 const organization = selected;
 const input = Object.fromEntries(new FormData(manualForm));
 const point = points.find(item => item.wb_point_id === input.point && item.organization_research_id === organization);
 if (!point) {
  manualStatus.textContent = 'Выбери ПВЗ этого собственника.';
  return;
 }
 button.disabled = true;
 manualSaving = true;
 let saved = false;
 manualStatus.textContent = '';
 try {
  await refreshTask;
  if (!permitted() || selected !== organization) return;
  const signature = JSON.stringify([organization, input]);
  if (manualRequest?.signature !== signature) manualRequest = { signature, id: crypto.randomUUID() };
  const record = manualHangingObservation(input, ADMIN, organization, point.wb_point_id, manualRequest.id);
  const result = await rest('edpvz_dispute_observations?on_conflict=id', {
   method: 'POST',
   headers: { Prefer: 'resolution=ignore-duplicates,return=representation' },
   body: JSON.stringify(record)
  });
  if (!permitted() || selected !== organization) return;
  // An empty result means the same request was already saved before a retry.
  const row = result?.[0] || record;
  observations = visibleObservations([...observations.filter(item => item.id !== row.id), row]);
  opened.add(point.wb_point_id);
  manualForm.reset();
  manualPicker.value = point.wb_point_id;
  manualRequest = null;
  manualStatus.textContent = 'Зависший товар добавлен.';
  $('reset-filters').click();
  updateMonths();
  saved = true;
 } catch (error) {
  if (permitted() && selected === organization) manualStatus.textContent = error.message;
 } finally {
  manualSaving = false;
  button.disabled = false;
  if (saved) void refresh();
 }
});

function refresh() {
 if (manualSaving) return refreshTask;
 if (!permitted()) return;
 if (!refreshTask) refreshTask = holdingArchive.refresh().then(() => {
  archiveReady=true;
  $('holding-archive-sync').textContent = '';
 }).catch(() => {
  archiveReady=false;
  $('holding-archive-sync').textContent = 'Не удалось синхронизировать архив. Повторим автоматически.';
 }).then(loadCases).finally(() => { refreshTask = null; });
 return refreshTask;
}

async function loadCases(){if(busy||!permitted())return;busy=true;const version=generation;const loadingWatchdog=setTimeout(()=>{if(busy&&!savedAt){$('sync-state').textContent='Загрузка занимает больше времени';$('sync-info').textContent='Проверяем подключение к базе удержаний. Кнопка «Обновить из WB» запускает отдельный импорт и не исправляет загрузку страницы.';}},12000);if(!savedAt){$('sync-state').textContent='Загружаем удержания…';$('sync-info').textContent='Получаем данные ПВЗ и карточки товаров';$('load-error').textContent=''}try{const initialRequests=[
  ['Собственники',all('edpvz_dispute_organizations?select=*&order=name_exact.asc')],
  ['ПВЗ',all('edpvz_dispute_points?select=*&order=wb_point_id.asc')],
  ['Удержания',all('edpvz_dispute_observations?select=*&is_current=eq.true&wb_state=eq.to-hold&order=last_seen_at.desc,id.asc')]
 ];
 const initialResults=await Promise.allSettled(initialRequests.map(async ([name,request])=>{
   try{return await request}catch(error){
     console.warn('Disputes initial request failed',name,error);
     throw Error(name+': '+error.message);
   }
 }));
 const failures=initialResults.flatMap((result,i)=>result.status==='rejected'?[initialRequests[i][0]+': '+(result.reason?.message||'ошибка')]:[]);
 const [orgs,pp,rows]=initialResults.map(result=>result.status==='fulfilled'?result.value:[]);
 if(failures.length){
   $('load-error').textContent='Не удалось получить: '+failures.join('; ')+'. Повтори загрузку страницы.';
   $('sync-state').textContent='Данные загружены частично';
   $('sync-info').textContent='Показаны доступные данные. Автоматическое обновление продолжится.';
 }
 if(!orgs.length||!pp.length||!rows.length){
   // Never present a blank list as proof that the account has no holdings.
   console.warn('Disputes empty initial data', {organizations:orgs.length,points:pp.length,observations:rows.length});
 }
 if(!permitted()||version!==generation)return;
 if(failures.length)throw Error(failures.join('; '));
 const optional=async(p,fallback)=>{try{return await Promise.race([p,new Promise(resolve=>setTimeout(()=>resolve(fallback),7000))])}catch(e){console.warn('Optional dispute data unavailable',e);return fallback}};
 const [nn,control,ss,activeTickets]=await Promise.all([optional(all('edpvz_dispute_notes?select=*,source:edpvz_dispute_observations(organization_research_id,wb_point_id,category,barcode,raw)'),null),optional(rest('edpvz_dispute_sync_control?select=last_state,last_report,next_due_at,updated_at,lease_until'),[]),optional(all('edpvz_dispute_sync_scopes?select=scope,state,last_success,last_attempt'),[]),optional(all('edpvz_dispute_ticket_reply_state?select=id,organization_research_id,wb_point_id,namespace,ticket_number,status,title,created_local,reply_state,reply_due_at&order=id.asc'),null)]);
 if(!permitted()||version!==generation)return;
 const visible=visibleObservations(rows);
 const previousKeys=(holdingArchive.snapshot()||[]).filter(key=>/^card:[0-9a-f-]{36}$/i.test(key))
   .map(key=>key.slice(5)).filter(id=>!visible.some(row=>row.id===id));
 let previous=[];
 try{
  for(let i=0;i<previousKeys.length;i+=75){
   const ids=previousKeys.slice(i,i+75);
   const batch=await all('edpvz_dispute_observations?select=*&wb_state=eq.to-hold&id=in.('+ids.join(',')+')&order=last_seen_at.desc,id.asc');
   previous.push(...batch.filter(row=>ids.includes(row.id)&&row.is_current===false&&row.raw?.collection_since==='2026-10-01'&&orgs.some(o=>o.research_id===row.organization_research_id)));
  }
  if(previous.length<previousKeys.length)throw Error('archive_partial');
 }catch{
  previous=pastCards.filter(row=>previousKeys.includes(row.id));
  $('holding-archive-sync').textContent='Не все старые карточки архива загружены. Повторим автоматически.';
 }
 if(!permitted()||version!==generation)return;
 const complete=archiveReady&&ss?.length&&control?.length&&nn&&activeTickets?.length&&
   orgs.length&&pp.length&&visible.length&&(!notes.size||nn.length)&&
   pp.every(p=>orgs.some(o=>o.research_id===p.organization_research_id))&&
   visible.every(r=>pp.some(p=>p.organization_research_id===r.organization_research_id&&p.wb_point_id===r.wb_point_id));
 if(!complete&&savedAt)throw Error('Неполный ответ. Сохраняем предыдущий снимок.');
 if(!orgs.length||!pp.length||!visible.length)throw Error('Не получен полный список ПВЗ и товаров.');
 pointTicketsFailed=activeTickets===null;
 if(activeTickets)pointTickets=groupPointTickets(activeTickets,rows);
 organizations=orgs;points=pp;scopes=ss;observations=visible;pastCards=previous;
 const coverage = $('sync-coverage');
if (coverage) {
 const lines = syncCoverage(scopes, points);
 if (coverage.textContent !== lines.join('')) {
  coverage.replaceChildren(...lines.map(text => {
   const item = document.createElement('li');
   item.textContent = text;
   return item;
  }));
 }
}
const holdingUpdate=$('holding-update-time');
if(holdingUpdate){
 holdingUpdate.textContent='Удержания · '+updateTime(scopes,holdingUpdateKeys(points));
 holdingUpdate.hidden=false;
}
const numbers=[...new Set(observations.map(row=>String(row.raw?.ticket_number||'')).filter(n=>/^\d+$/.test(n)))],linked=[];
try{for(let offset=0;offset<numbers.length;offset+=100)linked.push(...await all('edpvz_dispute_tickets?select=ticket_number,status,last_checked_at,organization_research_id,wb_point_id&ticket_number=in.('+numbers.slice(offset,offset+100).join(',')+')'));}catch{/* The goods remain visible if linked-ticket metadata is unavailable. */}
if(!permitted()||generation!==version)return;
observations=attachSourceTickets(observations,linked);
void fetch('https://raw.githubusercontent.com/edholod/ed-pvz/main/assets/wb-disputes/index.json?v='+Math.floor(Date.now()/60000),{cache:'no-store',signal:AbortSignal.timeout(5000)}).then(r=>r.ok?r.json():[]).then(paths=>{readyPhotos=new Set(paths)}).catch(()=>{});
if(nn!==null)notes=mapNotes([...observations,...pastCards],nn);updateMonths();void Promise.all(observations.map(async row=>{if(!photos.has(row.photo_url))photos.set(row.photo_url,await photoPath(row.photo_url))})).catch(error=>console.warn('Photo index unavailable',error));const c=control[0],syncState=c?.last_state==='running'&&Date.parse(c.lease_until)<=Date.now()?'interrupted':c?.last_state,r=c?.last_report||{},labels={running:'Идёт обновление WB',ok:'Данные WB обновлены',partial:'Обновление выполнено частично',authentication_required:'Нужен вход в WB',blocked:'WB приостановил доступ',unavailable:'Проверка будет повторена',interrupted:'Проверка будет повторена'};$('sync-state').textContent=labels[syncState]||'Ожидание проверки WB';const current=organizations.find(o=>o.research_id===r.current?.organization);$('sync-info').textContent=observations.length+' товаров в работе с 01.10.2026. Полностью обновлено ПВЗ за 3 часа: '+points.filter(p=>recentlyUpdated(scopes,holdingUpdateKeys([p]))).length+'/'+points.length+'. '+(syncState==='running'&&current?'Проверяется '+current.name_exact+'. ':'')+(rows.length>observations.length?'Карточки без подтверждённого периода пока не показаны. ':'')+(c?.next_due_at?'Следующая проверка: '+new Date(c.next_due_at).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК.':'Плановый интервал проверки — 3 часа.');$('load-error').textContent=complete?'':'Часть данных недоступна. Повторим автоматически.';render();
 if(complete&&previous.length===previousKeys.length){
  savedAt=Date.now();
  try{await saveSnapshot(ADMIN,{savedAt,pastCards,organizations,points,observations,scopes,notes:[...notes],tickets:[...pointTickets],archive:holdingArchive.snapshot()});
   if(permitted()&&version===generation)$('holding-archive-sync').textContent='Снимок сохранён · '+new Date(savedAt).toLocaleTimeString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК';
  }
  catch(error){
   const code=['session_unavailable','session_format'].includes(error.message)?error.message:error.name;
   if(permitted())$('load-error').textContent='Не удалось сохранить снимок в этом браузере ('+code+').';
  }
 }
 }catch(e){if(!permitted()||version!==generation)return;$('sync-state').textContent='Ошибка загрузки';$('sync-info').textContent='Не удалось получить данные. Нажмите «Обновить из WB», чтобы повторить.';$('load-error').textContent='Не удалось обновить данные. Сохранённые анкеты и черновики остаются на месте. '+(e.name==='TimeoutError'?'Сервер не ответил за 20 секунд.':e.message);offline()}finally{clearTimeout(loadingWatchdog);busy=false}}
async function init(){if(!permitted()){generation++;pastCards=[];savedAt=0;archiveReady=false;points=[];scopes=[];selected=null;ticketHistory.close();showInvite(null);$('manual-hanging').hidden=true;clearInterval(timer);timer=null;$('workspace').hidden=true;$('gate').hidden=false;$('gate').textContent='Доступ только для владельца раздела. Войди в свой аккаунт Эд ПВЗ.';$('view').innerHTML='';organizations=[];observations=[];pointTickets.clear();ticketTabs.clear();pointSections.clear();notes.clear();drafts.clear();return}$('gate').hidden=true;$('workspace').hidden=false;try{drafts=new Map(JSON.parse(localStorage.getItem(cacheKey)||'[]'))}catch{drafts=new Map()}if(!savedAt)await restoreSnapshot();await refresh();if(permitted()&&!timer)timer=setInterval(()=>{if(document.visibilityState!=='hidden')refresh()},15000)}
$('status-filter').insertAdjacentHTML('beforeend',STATUSES.map(s=>'<option>'+esc(s)+'</option>').join(''));$('search').addEventListener('input',render);$('month-filter').addEventListener('change',render);$('wb-appeal-filter').addEventListener('change',render);$('status-filter').addEventListener('change',render);$('reset-filters').onclick=()=>{for(const id of ['search','status-filter','month-filter','wb-appeal-filter'])$(id).value='';render()};$('back').onclick=()=>{selected=null;history.replaceState(null,'',location.pathname);render();window.scrollTo(0,0)};
bindTicketArchive($('view'),()=>api.user?.id,render);
$('holding-archive').addEventListener('click', () => {
  const toggle = $('holding-archive');
  toggle.setAttribute('aria-pressed', String(toggle.getAttribute('aria-pressed') !== 'true'));
  chosen.clear();
  updateMonths();render();
});
$('view').addEventListener('click', async event => {
  const button = event.target.closest('[data-holding-archive]');
  if (!button || !api.user?.id) return;
  const restoring = $('holding-archive').getAttribute('aria-pressed') === 'true';
  const ids = JSON.parse(button.dataset.holdingArchive);
  button.disabled = true;
  try {
    await holdingArchive.set(ids.map(id => 'card:' + id), !restoring);
  } catch {
    alert('Не удалось сохранить изменение в личном архиве.');
    return;
  } finally {
    button.disabled = false;
  }
  for (const id of ids) chosen.delete(id);
  render();
});
window.EdPVZHoldingMenu=target=>{const card=target.closest?.('[data-case]');if(!card)return [];const id=card.dataset.case;const actions=[{label:chosen.has(id)?'Снять выбор':'Выбрать',icon:'settings',run:()=>{chosen.has(id)?chosen.delete(id):chosen.add(id);render()}}];if(chosen.has(id)&&chosen.size>1)actions.push({label:'Объединить · '+chosen.size,icon:'link',run:()=>{const b=document.createElement('button');b.dataset.groupSave='';$('view').append(b);b.click();b.remove()}});if(chosen.size)actions.push({label:'Снять весь выбор',icon:'close',run:()=>{chosen.clear();render()}});return actions};
$('view').addEventListener('click',async event=>{
 const groupButton=event.target.closest('[data-group-save]');
 if(groupButton){const items=observations.filter(row=>chosen.has(row.id));if(items.length<2){alert('Выберите минимум два товара');return;}if(items.some(row=>row.wb_point_id!==items[0].wb_point_id||row.organization_research_id!==items[0].organization_research_id)){alert('Выберите товары одного ПВЗ');return;}if(items.some(row=>drafts.has(row.id))){alert('Сначала сохраните черновики выбранных товаров');return;}const groupId=crypto.randomUUID();groupButton.disabled=true;let done=0;try{for(const row of items){const existing=notes.get(row.id),target=existing?.canonical_id||row.id;const value={...validateNote(note(row.id)),group_id:groupId};const result=await rest('edpvz_dispute_notes'+(existing?'?observation_id=eq.'+encodeURIComponent(target)+'&revision=eq.'+existing.revision:''),{method:existing?'PATCH':'POST',headers:{Prefer:'return=representation'},body:JSON.stringify(existing?value:{observation_id:target,owner_id:ADMIN,...value})});if(!result?.length)throw Error('Карточка изменилась');notes.set(row.id,{...result[0],canonical_id:target});chosen.delete(row.id);done++;} }catch(e){alert('Сохранено '+done+' из '+items.length+'. '+e.message);}finally{groupButton.disabled=false;document.activeElement?.blur();render();}return;}
 const ticket=event.target.closest('[data-open-ticket]');
 if(ticket){void ticketHistory.open(ticket.dataset.openTicket,ticket.textContent);return;}
 const tab=event.target.closest('[data-ticket-tab]');
 if(tab){
  const section=tab.closest('.point-tickets');
  const id=tab.dataset.ticketTab;
  ticketTabs.set(JSON.stringify([selected,section.closest('.point').dataset.point]),id);
  for(const button of section.querySelectorAll('[data-ticket-tab]'))button.setAttribute('aria-pressed',String(button===tab));
  for(const panel of section.querySelectorAll('[data-ticket-panel]'))panel.hidden=panel.dataset.ticketPanel!==id;
  return;
 }
 const owner=event.target.closest('[data-owner]');if(owner){selected=owner.dataset.owner;const pp=points.filter(p=>p.organization_research_id===selected);if(pp.length===1)opened.add(pp[0].wb_point_id);render();window.scrollTo(0,0)}const reload=event.target.closest('[data-reload]');if(reload&&confirm('Заменить несохранённый черновик сохранённой версией?')){drafts.delete(reload.dataset.reload);persist();document.activeElement?.blur();await refresh()}});
$('view').addEventListener('toggle',event=>{if(event.target.matches('.card-editor')){const id=event.target.dataset.card;event.target.open?openedCards.add(id):openedCards.delete(id)}if(event.target.matches('.point')){const p=event.target.dataset.point;event.target.open?opened.add(p):opened.delete(p)}},true);
$('view').addEventListener('input',event=>{const form=event.target.closest('.case-form');if(form)capture(form)});$('view').addEventListener('change',event=>{const check=event.target.closest('[data-group-select]');if(check){check.checked?chosen.add(check.dataset.groupSelect):chosen.delete(check.dataset.groupSelect);return;}const form=event.target.closest('.case-form');if(form)capture(form)});$('view').addEventListener('submit',event=>{const form=event.target.closest('.case-form');if(form){event.preventDefault();save(form)}});
$('sync-now').onclick=async()=>{const button=$('sync-now');button.disabled=true;try{const session=await api.ensure();const r=await fetch(BASE+'/functions/v1/edpvz-disputes-ingest',{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({kind:'request_sync'})});if(!r.ok)throw Error('Не удалось запросить проверку');fetch('https://ed-pvz-wb-login.onrender.com/healthz',{mode:'no-cors',credentials:'omit'}).catch(()=>{});$('sync-info').textContent='Проверка запрошена. Введённые данные останутся на месте.'}catch(e){$('load-error').textContent=e.message}finally{button.disabled=false}};
$('export').onclick=()=>{const headers=['Собственник','ПВЗ','Статус',...FIELDS.map(k=>labels[k])],rows=observations.map(row=>{const n=note(row.id);return [organizations.find(o=>o.research_id===row.organization_research_id)?.name_exact,row.wb_point_id,n.status,...FIELDS.map(k=>n[k]??'')]});const blob=new Blob(['\ufeff'+[headers,...rows].map(row=>row.map(csvCell).join(';')).join('\r\n')],{type:'text/csv;charset=utf-8'}),url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download='edpvz-retentions-'+new Date().toISOString().slice(0,10)+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
let authInitScheduled=false;window.addEventListener('edpvz-auth-changed',()=>{if(!permitted()){void init();return}if(authInitScheduled||busy)return;authInitScheduled=true;queueMicrotask(()=>{authInitScheduled=false;if(!busy)void init()})});window.addEventListener('beforeunload',event=>{if(drafts.size){event.preventDefault();event.returnValue=''}});init();

setInterval(() => { if (!document.hidden) updateReplyCountdowns(); }, 1000);

window.addEventListener('online',()=>{if(permitted())void refresh()});

$('view').addEventListener('click',e=>{const b=e.target.closest('[data-holding-shot]');if(!b||!permitted())return;const a=b.closest('article.case'),id=a.dataset.case,g=a.querySelector('[data-group-editor]')?.dataset.groupEditor;const pool=[...observations,...pastCards];const rows=id?pool.filter(r=>r.id===id).slice(0,1):pool.filter(r=>JSON.parse(b.dataset.shotIds||'[]').includes(r.id));const unique=[...new Map(rows.map(r=>[r.id,r])).values()];void exportHolding(b,unique.map(r=>{const n=note(r.id),p=photos.get(r.photo_url);return {title:r.title,barcode:n.sticker||r.barcode,amount:n.cost,deadline:n.withholding_date,reason:n.withholding_type||r.category,status:n.status,color:STATUS_CLASSES[STATUSES.indexOf(n.status)],owner:organizations.find(o=>o.research_id===r.organization_research_id)?.name_exact,point:points.find(p=>p.organization_research_id===r.organization_research_id&&String(p.wb_point_id)===String(r.wb_point_id))?.name||r.wb_point_id,ticket:n.ticket_number||r.wb_ticket?.number||r.raw?.ticket_number,wbStatus:r.wb_ticket?.status,checked:r.wb_ticket?.checked_at,fault:n.employee_fault,faultDate:n.employee_fault_date,comment:n.comment,draft:drafts.has(r.id),photo:readyPhotos.has(p)?'https://raw.githubusercontent.com/edholod/ed-pvz/main/'+p:null}}));});


function installCatalog(){
 const dialog=document.createElement('dialog')
 dialog.id='rc';dialog.setAttribute('aria-label','Решённые удержания');document.body.append(dialog)
 let serial=0
 const reset=()=>{serial++;dialog.replaceChildren()}
 dialog.onclose=reset
 const fmt=v=>v?new Date(v).toLocaleString('ru-RU',{timeZone:'Europe/Moscow',dateStyle:'short',timeStyle:'short'}):'—'
 const key=r=>[r.organization_research_id,r.wb_point_id].join('/')
 const num=v=>String(v||'').trim()
 const money=v=>v==null?'':Number(v).toLocaleString('ru-RU')+' ₽'
 const normalize=v=>String(v).toLowerCase().replace(/ё/g,'е').replace(/[№\s]/g,'')
 async function start(){
  if(!permitted())return
  const token=++serial,valid=()=>token===serial&&dialog.open&&permitted()
  dialog.innerHTML='<header><b>Решённые удержания</b><button type="button" aria-label="Закрыть">✕</button></header><section>Загружаем историю…</section>'
  dialog.querySelector('button').onclick=()=>dialog.close()
  if(!dialog.open)dialog.showModal()
  const main=dialog.querySelector('section')
  try{
   const [obs,ns,ts,ps]=await Promise.all([
    all('edpvz_dispute_observations?select=id,organization_research_id,wb_point_id,category,barcode,title,amount,wb_state,is_current,observed_at,last_seen_at,ticket:raw->>ticket_number,reason:raw->>reason,day:raw->>date_label&order=last_seen_at.desc,id.asc'),
    all('edpvz_dispute_notes?select=*&order=observation_id.asc'),
    all('edpvz_dispute_tickets?select=id,organization_research_id,wb_point_id,ticket_number,title,status,created_local,last_checked_at,history_complete&order=id.asc'),
    all('edpvz_dispute_points?select=organization_research_id,wb_point_id,address_observed&order=wb_point_id.asc')])
   if(!valid())return
   const addresses=new Map(ps.map(p=>[key(p),p.address_observed])),marks=new Map(ns.map(n=>[n.observation_id,n])),tickets=new Map(),related=new Map()
   for(const t of ts){const k=key(t)+'/'+num(t.ticket_number);if(!tickets.has(k))tickets.set(k,[]);tickets.get(k).push(t)}
   const labels=['Все записи','Тикет решён','Итог неизвестен','Удержано','Деньги возвращены','Есть решение сотрудника']
   const rows=[]
   for(const r of obs){
    const n=marks.get(r.id)||{},numbers=[...new Set([num(n.ticket_number),num(r.ticket)].filter(Boolean))]
    const links=numbers.flatMap(x=>tickets.get(key(r)+'/'+x)||[])
    const solved=links.some(t=>/^реш[её]н/i.test(t.status)),manual=STATUSES.slice(2).includes(n.status)
    const group=r.wb_state==='paid'?4:r.wb_state==='withheld'?3:manual?5:2
    const address=addresses.get(key(r))||r.wb_point_id
    const rec={r,n,numbers,links,solved,manual,group,address,search:normalize([address,r.wb_point_id,r.barcode,r.title,r.reason,r.amount,money(r.amount),n.sticker,n.comment,n.status,numbers.join(' '),r.day,fmt(r.last_seen_at)].join(' '))}
    if(r.barcode){
     const k=key(r)+'/'+r.category+'/'+r.barcode
     if(!related.has(k))related.set(k,[])
     rec.others=related.get(k);rec.others.push(rec)
    }
    if(!r.is_current||group!==2||solved)rows.push(rec)
   }
   main.innerHTML='<div class="rcTools"><input type="search" aria-label="Поиск по истории" placeholder="Тикет, ШК, стикер, товар или сумма"><select aria-label="Пункт"></select><select aria-label="Категория"></select><select aria-label="Результат"></select><button>Обновить</button></div><p></p><div class="rcList"></div>'
   const [pv,cat,status]=main.querySelectorAll('select'),q=main.querySelector('input'),out=main.querySelector('.rcList'),count=main.querySelector('p')
   main.querySelector('button').onclick=start
   pv.add(new Option('Все пункты',''))
   for(const [k,v] of [...new Map(rows.map(x=>[key(x.r),x.address]))].sort((a,b)=>a[1].localeCompare(b[1],'ru')))pv.add(new Option(v,k))
   cat.add(new Option('Все причины',''))
   for(const v of new Set(rows.map(x=>x.r.category)))cat.add(new Option(v,v))
   labels.forEach((v,i)=>status.add(new Option(v,i)))
   let page=0,detailId=0
   function draw(){
    detailId++
    const term=normalize(q.value),s=+status.value
    const hits=rows.filter(x=>(!pv.value||key(x.r)===pv.value)&&(!cat.value||x.r.category===cat.value)&&(!s||(s===1?x.solved:s===5?x.manual:x.group===s))&&x.search.includes(term))
    count.textContent='Записей · '+hits.length+'   /   Сначала последние обновления. Время московское.'
    out.replaceChildren()
    if(!hits.length)out.textContent='Совпадений нет. Попробуйте другой ШК или номер тикета.'
    for(const x of hits.slice(page*35,page*35+35)){
     const {r,n,numbers,links,address,group}=x
     const b=document.createElement('button');b.className='rcRow'
     b.innerHTML='<span><small>'+esc(address)+' · '+esc(r.category)+'</small><b>'+esc(r.title||r.category)+'</b><small>'+esc([r.barcode&&'ШК '+r.barcode,...numbers.map(a=>'№'+a),...links.map(t=>t.status)].filter(Boolean).join(' · '))+'</small></span><span><b>'+esc(money(r.amount??n.cost))+'</b><em class="rc'+group+'">'+esc(group===5?n.status:labels[group])+'</em><small>'+esc(fmt(r.last_seen_at))+'</small></span>'
     b.onclick=()=>detail(x,b);out.append(b)
    }
    for(const [title,delta] of [['Назад',-1],['Далее',1]])if(delta<0?page>0:hits.length>(page+1)*35){const b=document.createElement('button');b.textContent=title;b.onclick=()=>{page+=delta;draw();dialog.scrollTop=0};out.append(b)}
   }
   async function detail(x,origin){
    const current=++detailId,{r,n,numbers,links,address,group}=x
    const pos=dialog.scrollTop
    const box=document.createElement('div');box.className='rcDetail'
    main.hidden=true;dialog.append(box);dialog.scrollTop=0
    function add(tag,value,parent=box){const node=document.createElement(tag);node.textContent=value;parent.append(node);return node}
    add('button','‹ К списку').onclick=()=>{detailId++;box.remove();main.hidden=false;dialog.scrollTop=pos;origin.focus({preventScroll:true})}
    add('h2',r.title||r.category)
    add('p',[address,r.category,money(r.amount??n.cost),r.barcode&&'ШК '+r.barcode,n.sticker&&'Стикер '+n.sticker].filter(Boolean).join(' · '))
    add('b',group===5?n.status:labels[group])
    if(group===2)add('p','Закрытие тикета или исчезновение из списка не подтверждает списание или возврат денег.')
    if(r.reason)add('p',r.reason)
    add('h3','История удержания')
    add('p',fmt(r.observed_at)+' · Впервые появилось в Эд ПВЗ')
    if(r.day)add('p','Дата в WB · '+r.day)
    if(n.updated_at)add('p',fmt(n.updated_at)+' · Последняя отметка · '+n.status)
    for(const [field,title] of [['withholding_date','Дата удержания'],['withholding_type','Тип'],['employee_fault','Сотрудник'],['employee_fault_date','Дата ошибки'],['cost','Стоимость'],['comment','Комментарий']])if(n[field]!=null&&n[field]!=='')add('p',title+' · '+n[field])
    add('p',fmt(r.last_seen_at)+' · Последний раз в разделе «'+(r.wb_state==='to-hold'?'К удержанию':labels[group])+'»')
    if(!r.is_current)add('p','При следующей проверке записи в этом списке уже не было.')
    const movement=add('div','')
    add('h3','Тикеты и переписка')
    if(!numbers.length)add('p','Номер тикета не указан.')
    for(const a of numbers)if(!links.some(t=>num(t.ticket_number)===a))add('p','№'+a+' · Переписка не загружена')
    const tasks=links.map(t=>{
     add('b','№'+t.ticket_number+' · '+t.status+' · '+(t.created_local||''))
     add('p',t.title+' · Проверено '+fmt(t.last_checked_at))
     const area=add('div','')
     return async()=>{
      const msgs=await all('edpvz_dispute_ticket_messages?select=author_role,message_at,message_text&is_current=eq.true&ticket_id=eq.'+encodeURIComponent(t.id)+'&order=sequence_number.asc.nullslast,message_at.asc,id.asc')
      area.replaceChildren()
      for(const m of msgs){add('small',fmt(m.message_at)+' · '+(m.author_role==='user'?'Пункт выдачи':m.author_role==='system'?'Система':'WB'),area);add('p',m.message_text||'Сообщение без текста',area)}
      if(!msgs.some(m=>m.author_role!=='user'&&m.author_role!=='system'))add('p','В Эд ПВЗ нет сохранённого ответа WB.',area)
      if(!t.history_complete)add('small','Переписка загружена частично',area)
     }
    })
    if(x.others?.length>1){
     add('h3','Другие записи по этому ШК на пункте')
     for(const z of x.others)if(z!==x)add('button',fmt(z.r.last_seen_at)+' · '+(z.r.wb_state==='to-hold'?'К удержанию':labels[z.group])+' · '+money(z.r.amount)).onclick=()=>{box.remove();main.hidden=false;dialog.scrollTop=pos;detail(z,origin)}
    }
    tasks.push(async()=>{
     const [item]=await rest('edpvz_dispute_observations?select=movement:raw->movement&id=eq.'+encodeURIComponent(r.id))
     if(Array.isArray(item?.movement)&&item.movement.length){add('h3','Движение товара',movement);for(const m of item.movement)add('p',[m.date,m.time,m.label].filter(Boolean).join(' · '),movement)}
    })
    const results=await Promise.allSettled(tasks.map(fn=>fn()))
    if(valid()&&current===detailId&&results.some(a=>a.status==='rejected'))add('button','Часть истории недоступна · Повторить').onclick=()=>{box.remove();main.hidden=false;dialog.scrollTop=pos;detail(x,origin)}
   }
   for(const e of [q,pv,cat,status])e.oninput=()=>{page=0;draw()}
   draw();q.focus()
  }catch{if(valid()){main.textContent='Не удалось загрузить историю. ';const retry=document.createElement('button');retry.textContent='Повторить';retry.onclick=start;main.append(retry)}}
 }
 $('resolvedCases').onclick=start
 window.addEventListener('edpvz-auth-changed',()=>{if(!permitted()){dialog.close();reset()}})
}
installCatalog()
