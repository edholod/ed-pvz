import {screenshotButton,exportHolding} from './holding-shot.mjs?v=1';
import {loadSnapshot,saveSnapshot} from './snapshot.mjs?v=24';
let receivedAt=0;
import { holdingUpdateKeys, updateTime } from './update-time.mjs?v=coverage';
import { bindPointSections, renderPointSections } from './point-sections.mjs?v=wb-local-18';
import { createTicketHistory } from './ticket-history.mjs';
import { bindTicketArchive, personalTicketGroups, renderTicketArchive, groupPointTickets, renderPointTickets, renderUrgentTickets, updateReplyCountdowns } from './point-tickets.mjs?v=ticket-coverage-three-hours';
import { STATUSES, STATUS_CLASSES, initialNote, monthKey, monthGroups, photoPath, sourceMatches } from './cards-model.mjs?v=manual-hanging-1';

const $ = id => document.getElementById(id);
const account = window.EdPVZAccount;
const status = $('owner-status');
const workspace = $('owner-workspace');
const picker = $('owner-organization');
const cases = $('owner-cases');
const filterIds = ['owner-search', 'owner-point', 'owner-month', 'owner-state', 'owner-wb'];
const money = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB' });
const photoBase = 'https://raw.githubusercontent.com/edholod/ed-pvz/main/';
let userId = null;
let listVersion = 0;
let pageVersion = 0;
let points = [];
let rows = [];
let displayedOrganization = null;
let ticketSnapshot = null;
let ticketsFailed = false;
const ticketTabs = new Map();
const pointSections = bindPointSections(cases, account, point => JSON.stringify([displayedOrganization, point]));
const escapeHTML = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

const ticketHistory = createTicketHistory(id => account.rpc('edpvz_dispute_owner_access', {
  p_action: 'ticket_history', p_org: picker.value, p_after: id
}));

function clearCases() {
  ticketHistory.close();
  pageVersion++;
  displayedOrganization = null;
  receivedAt=0;
  notes.clear();
  points = [];
  rows = [];
  ticketSnapshot = null;
  ticketsFailed = false;
  ticketTabs.clear();
  pointSections.clear();
  $('owner-count').textContent = '';
  cases.replaceChildren();
}

function node(tag, value, className) {
  const element = document.createElement(tag);
  if (value != null) element.textContent = value;
  if (className) element.className = className;
  return element;
}

function setOptions(select, first, options) {
  const previous = select.value;
  select.replaceChildren(new Option(first, ''), ...options.map(option => new Option(option.label, option.value)));
  if (options.some(option => option.value === previous)) select.value = previous;
}

function fillFilters() {
  setOptions($('owner-point'), 'Все ПВЗ', points.map(point => ({
    label: (point.name || 'ПВЗ') + ' · ' + point.id, value: point.id
  })));
  setOptions($('owner-month'), 'Все месяцы', monthGroups(rows, rowNote).map(group => ({
    label: group.label, value: group.key
  })));
}

const rowNote = id => notes.get(id);
const notes = new Map();

function photo(row) {
  const box = node('div', 'Без фото', 'photo-box');
  if (!row.photo_url) return box;
  void photoPath(row.photo_url).then(path => {
    if (!path) return;
    const source = new URL(row.photo_url);
    if (source.username || source.password || !/^[a-z0-9.-]+\.(wbbasket|wb|wildberries)\.ru$/i.test(source.hostname)) return;
    const image = node('img');
    image.alt = 'Фото товара';
    image.loading = 'lazy';
    image.referrerPolicy = 'no-referrer';
    image.addEventListener('error', () => {
      image.addEventListener('error', () => { box.textContent = 'Фото недоступно'; }, { once: true });
      image.src = source.href;
    }, { once: true });
    image.src = photoBase + path;
    box.replaceChildren(image);
  }).catch(() => {});
  return box;
}

function copyNumberButton(value){const button=node('button','⧉','copy-number');button.type='button';button.dataset.copyNumber=String(value);button.setAttribute('aria-label','Скопировать номер '+value);return button;}
document.addEventListener('click',async event=>{const button=event.target.closest('[data-copy-number]');if(!button)return;event.preventDefault();event.stopPropagation();try{await navigator.clipboard.writeText(button.dataset.copyNumber);button.textContent='✓';setTimeout(()=>{if(button.isConnected)button.textContent='⧉'},1500)}catch{button.textContent='Ошибка копирования'}});
function card(row) {
  const note = rowNote(row.id);
  const color = STATUS_CLASSES[STATUSES.indexOf(note.status)] || 'new';
  const article = node('article', null, 'case ' + color);
  const summary = node('div', null, 'case-summary');
  const facts = node('div', null, 'case-facts');
  facts.append(node('h3', row.title || 'Товар WB'));
  const fields = node('dl');
  const deadline = note.withholding_date ? note.withholding_date.split('-').reverse().join('.') : '—';
  for (const [label, value] of [
    ['ШК / стикер', row.barcode || '—'],
    ['Стоимость', row.amount != null ? money.format(Number(row.amount)) : '—'],
    ['Обращение до', deadline]
  ]) {
    const field = node('div');
    const dd=node('dd',value);if(label==='ШК / стикер'&&value!=='—')dd.append(copyNumberButton(value));field.append(node('dt', label), dd);
    fields.append(field);
  }
  facts.append(fields, node('p', row.category, 'compact-type'), node('span', note.status, 'status-badge'));
  if (row.wb_ticket_number) {
    const wb = 'WB: обращение № ' + row.wb_ticket_number + (row.wb_ticket_status ? ' · ' + row.wb_ticket_status : '');
    const ticketLine=node('div',wb,'wb-ticket');ticketLine.append(copyNumberButton(row.wb_ticket_number));facts.append(ticketLine);
  }
  if (row.ticket && row.ticket !== row.wb_ticket_number) {const ticketLine=node('div','Тикет № '+row.ticket,'wb-ticket');ticketLine.append(copyNumberButton(row.ticket));facts.append(ticketLine);}
  summary.append(photo(row), facts);
  article.append(summary);
  const annotations = [
    ['Вина сотрудника', row.employee_fault],
    ['Комментарий', row.comment]
  ].filter(([, value]) => value?.trim());
  if (annotations.length) {
    const details = node('dl', null, 'owner-annotations');
    for (const [label, value] of annotations) {
      const entry = node('div');
      entry.append(node('dt', label), node('dd', value));
      details.append(entry);
    }
    article.append(details);
  }
  addHoldingShot(article,[row]);
  return article;
}

function render() {
  const [query, pointId, month, state, wb] = filterIds.map(id => $(id).value.trim());
  const search = query.toLocaleLowerCase('ru');
  const filtering = Boolean(query || pointId || month || state || wb);
  const expanded = new Set([...cases.querySelectorAll('details[open]')].map(point => point.dataset.point));
  const addresses = new Map(points.map(point => [point.id, point.name]));
  const grouped = new Map();
  let count = 0;

  for (const row of rows) {
    const note = rowNote(row.id);
    if (pointId && row.point_id !== pointId) continue;
    if (month && monthKey(note) !== month) continue;
    if (state && note.status !== state) continue;
    if (!sourceMatches({ wb_ticket: { number: row.wb_ticket_number, status: row.wb_ticket_status } }, wb)) continue;
    const haystack = [row.title, row.barcode, row.ticket, row.wb_ticket_number, row.category, row.point_id, addresses.get(row.point_id)];
    if (search && !haystack.some(value => String(value || '').toLocaleLowerCase('ru').includes(search))) continue;
    if (!grouped.has(row.point_id)) grouped.set(row.point_id, []);
    grouped.get(row.point_id).push(row);
    count++;
  }

  const pointTickets = personalTicketGroups(groupPointTickets(ticketSnapshot?.tickets ?? [], []), userId);
  const archiveOpen = cases.querySelector('.personal-ticket-archive')?.open;
  const sections = points.filter(point => pointId ? point.id === pointId : !filtering || grouped.has(point.id)).map(point => {
    const section = node('details', null, 'point');
    section.dataset.point = point.id;
    section.open = filtering || points.length === 1 || expanded.has(point.id);
    const pointRows = grouped.get(point.id) || [];
    const summary = node('summary');
    summary.append(node('span', (point.name || 'ПВЗ') + ' · ' + point.id), node('span', String(pointRows.length), 'point-count'));
    const content = node('div', null, 'point-months');
    if (!pointRows.length) content.append(node('p', 'Удержаний в работе нет.', 'empty'));
    for (const group of monthGroups(pointRows, rowNote)) {
      const heading = node('h3', group.label + ' · ' + group.rows.length, 'month-heading');
      const cards = node('div', null, 'cases');
      const ticketGroups = new Map();
      for(const row of group.rows){const number=String(row.group_id||'').trim();const key=number?'ticket:'+number:'row:'+row.id;if(!ticketGroups.has(key))ticketGroups.set(key,[]);ticketGroups.get(key).push(row);}
      for(const items of ticketGroups.values()){if(items.length===1){cards.append(card(items[0]));continue;}const box=node('article',null,'case '+(items.every(row=>rowNote(row.id).status===rowNote(items[0].id).status)?STATUS_CLASSES[STATUSES.indexOf(rowNote(items[0].id).status)]:'new'));box.style.gridColumn='1/-1';box.append(node('h3','Общее удержание · '+items.length+' товаров'));for(const row of items){const line=node('div');line.style.cssText='display:flex;align-items:center;gap:10px;padding:6px 0;border-bottom:1px solid #9993';const pic=photo(row);pic.style.cssText='width:40px;height:48px;min-width:40px;overflow:hidden';const info=node('div');info.style.flex='1';info.append(node('strong',row.title||'Товар WB'),node('div','ШК: '+(row.barcode||'—')));line.append(pic,info,node('b',money.format(Number(row.amount||0))));box.append(line);}const dates=items.map(row=>rowNote(row.id).withholding_date).filter(Boolean).sort();const unique=values=>[...new Set(values.filter(Boolean))].join(' · ')||'—';const facts=node('div',null,'case-facts');for(const [label,value] of [['Общая стоимость',money.format(items.reduce((sum,row)=>sum+Number(row.amount||0),0))],['Обращение до (ближайший срок)',dates[0]?dates[0].split('-').reverse().join('.'):'Не указан WB'],['Тип удержания',unique(items.map(row=>row.category))],['Тикеты',unique(items.map(row=>row.ticket||row.wb_ticket_number))]]){const line=node('div');line.append(node('small',label),node('div',value));facts.append(line);}facts.append(node('span',unique(items.map(row=>rowNote(row.id).status)),'status-badge'));const detail=node('details');detail.append(node('summary','Подробности товаров'));const inner=node('div',null,'cases');inner.append(...items.map(card));detail.append(inner);box.append(facts,detail);addHoldingShot(box,items);cards.append(box);}
      content.append(heading, cards);
    }
    const scope = { organization_research_id: displayedOrganization, wb_point_id: point.id, name: point.name };
    const ticketScopes = ticketSnapshot?.scopes ?? [];
    content.prepend(node('p', 'Зависшие · ' + updateTime(ticketScopes, holdingUpdateKeys([scope], ['hanging'])), 'point-tickets-status'));
    const tickets = renderUrgentTickets(pointTickets, [scope], escapeHTML, ticketsFailed, ticketScopes)
      + renderPointTickets(scope, pointTickets, ticketScopes, ticketsFailed, ticketTabs.get(point.id), escapeHTML, true);
    section.append(summary);
    section.insertAdjacentHTML('beforeend', renderPointSections(scope, pointSections.active(point.id), '', tickets));
    section.querySelector('[data-point-panel="disputes"]').append(content);
    return section;
  });

  cases.replaceChildren(...sections);
  void pointSections.hydrate();
  const ticketPoints = points.map(point => ({
    organization_research_id: displayedOrganization, wb_point_id: point.id, name: point.name
  }));
  cases.insertAdjacentHTML('afterbegin', renderUrgentTickets(pointTickets, ticketPoints, escapeHTML, ticketsFailed, ticketSnapshot?.scopes)
    + renderTicketArchive(pointTickets, ticketPoints, escapeHTML, archiveOpen));
  if (filtering && !count) cases.append(node('p', 'По выбранным условиям удержаний нет.', 'empty'));
  $('owner-reset').hidden = !filtering;
  $('owner-count').textContent = 'Показано: ' + count + ' из ' + rows.length;
}

function drawRows() {
    notes.clear();
    for (const row of rows) {
      const fallback = initialNote({ raw: { date_label: row.date_label } });
      notes.set(row.id, { status: row.status || STATUSES[0], withholding_date: row.deadline || fallback.withholding_date });
    }
    fillFilters();
    render();
}

function staleNotice(){
  status.textContent=receivedAt?'Нет свежих данных. Снимок от '+new Date(receivedAt).toLocaleString('ru-RU',{timeZone:'Europe/Moscow'})+' МСК. Повторим автоматически.':'Не удалось загрузить удержания. Повторим автоматически.';
}
async function loadRows() {
  const organization = picker.value;
  if (!organization) return;
  if (displayedOrganization !== organization) clearCases();
  const version = ++pageVersion;
  const uid = userId;
  const collected = [];
  let nextPoints = [];
  let cursor = null;
  if (displayedOrganization !== organization) status.textContent = 'Загружаем удержания…';

  const ticketRequest = account.rpc('edpvz_dispute_owner_access', {
    p_action: 'tickets', p_org: organization
  }).then(data => ({ data })).catch(error => ({ error }));
  try {
    for (;;) {
      const page = await account.rpc('edpvz_dispute_owner_access', {
        p_action: 'read', p_org: organization, p_after: cursor
      });
      if (version !== pageVersion || uid !== account.user?.id) return;
      nextPoints = page.points;
      collected.push(...page.rows);
      if (page.rows.length < 100) break;
      const next = page.rows.at(-1).id;
      if (!next || next === cursor) throw Error('Не удалось дочитать список');
      cursor = next;
    }
    const { data, error: ticketError } = await ticketRequest;
    if (version !== pageVersion || uid !== account.user?.id) return;
    if (ticketError?.status === 403 || ticketError?.status === 401) throw ticketError;
    if(!Array.isArray(nextPoints)||(!nextPoints.length&&points.length)||(!collected.length&&rows.length))throw Error('incomplete');
    if(ticketSnapshot?.tickets?.length&&!data?.tickets?.length)throw Error('tickets_incomplete');
    const changedTickets = Boolean(ticketError) !== ticketsFailed
      || (data && JSON.stringify(data) !== JSON.stringify(ticketSnapshot));
    ticketsFailed = Boolean(ticketError);
    if (data) ticketSnapshot = data;
    status.textContent = nextPoints.length ? '' : 'Для этого собственника пока нет подключённых ПВЗ.';
    if(nextPoints.length&&collected.length&&!ticketError&&Array.isArray(data?.tickets)){
      receivedAt=Date.now();
      void saveSnapshot(uid,{organization,receivedAt,points:nextPoints,rows:collected,tickets:data},'owner:'+organization).catch(()=>{});
    }
    if (displayedOrganization === organization && !changedTickets && JSON.stringify([points, rows]) === JSON.stringify([nextPoints, collected])) return;
    displayedOrganization = organization;
    points = nextPoints;
    rows = collected;
    drawRows();
  } catch (error) {
    if (version !== pageVersion) return;
    if (error.status === 403 || error.status === 401) {
      clearCases();
      workspace.hidden = true;
      status.textContent = 'Доступ к этому разделу закрыт.';
    } else {
      // Only after the server confirmed the current list of accessible organizations.
      if(!displayedOrganization){
        const cached=await loadSnapshot(uid,'owner:'+organization).catch(()=>null);
        if(version!==pageVersion||uid!==account.user?.id||picker.value!==organization||workspace.hidden)return;
        if(cached?.organization===organization){
          displayedOrganization=organization;
          ({points,rows,receivedAt,tickets:ticketSnapshot}=cached);
          drawRows();
        }
      }
      staleNotice();
    }
  }
}

async function loadAccess(reload = false) {
  const uid = account.user?.id || null;
  if (uid !== userId) {
    clearCases();
    picker.replaceChildren();
    workspace.hidden = true;
  }
  userId = uid;
  const version = ++listVersion;
  $('owner-login').hidden = !!uid;
  if (!uid) {
    status.textContent = 'Войди в аккаунт, в котором активирован доступ.';
    return;
  }
  try {
    const access = await account.rpc('edpvz_dispute_owner_access', { p_action: 'list' });
    if (version !== listVersion || uid !== account.user?.id) return;
    const previous = picker.value;
    const wasHidden = workspace.hidden;
    picker.replaceChildren(...access.map(org => new Option(org.name, org.id)));
    workspace.hidden = access.length === 0;
    if (!access.length) {
      clearCases();
      status.textContent = 'Введи код доступа в поиске на главной странице.';
      return;
    }
    if (access.some(org => org.id === previous)) picker.value = previous;
    if (reload || wasHidden || previous !== picker.value) void loadRows();
  } catch (error) {
    if(version!==listVersion)return;
    if([401,403].includes(error.status)){clearCases();workspace.hidden=true;picker.replaceChildren()}
    if(!workspace.hidden)staleNotice();
    if (workspace.hidden) status.textContent = 'Не удалось проверить доступ. Обнови страницу.';
  }
}

setOptions($('owner-state'), 'Все статусы', STATUSES.map(state => ({ label: state, value: state })));
for (const id of filterIds) $(id).addEventListener(id === 'owner-search' ? 'input' : 'change', render);
$('owner-reset').addEventListener('click', () => {
  for (const id of filterIds) $(id).value = '';
  render();
});
bindTicketArchive(cases, () => userId, render);
cases.addEventListener('click', event => {
  const ticket = event.target.closest('[data-open-ticket]');
  if (ticket) { void ticketHistory.open(ticket.dataset.openTicket, ticket.textContent); return; }
  const button = event.target.closest('[data-ticket-tab]');
  if (!button) return;
  const section = button.closest('.point-tickets');
  const tab = button.dataset.ticketTab;
  ticketTabs.set(section.closest('.point').dataset.point, tab);
  for (const item of section.querySelectorAll('[data-ticket-tab]')) item.setAttribute('aria-pressed', String(item === button));
  for (const panel of section.querySelectorAll('[data-ticket-panel]')) panel.hidden = panel.dataset.ticketPanel !== tab;
});
picker.addEventListener('change', () => {
  for (const id of filterIds) $(id).value = '';
  void loadRows();
});
$('owner-refresh').addEventListener('click', () => loadAccess(true));
window.addEventListener('edpvz-auth-changed', () => loadAccess());
window.addEventListener('online',()=>loadAccess(true));
window.addEventListener('focus', () => loadAccess(true));
window.addEventListener('pageshow', () => loadAccess(true));
setInterval(() => { if (!document.hidden) void loadAccess(true); }, 30000);
void loadAccess();

setInterval(() => { if (!document.hidden) updateReplyCountdowns(); }, 1000);

function addHoldingShot(article,items){const wrap=document.createElement('div');wrap.innerHTML=screenshotButton();const b=wrap.firstElementChild;article.append(b);b.addEventListener('click',()=>{if(!userId||account.user?.id!==userId||!article.isConnected)return;void exportHolding(b,items.map(r=>{const n=rowNote(r.id);const img=[...article.querySelectorAll('img')][items.indexOf(r)];return {title:r.title,barcode:r.barcode,amount:r.amount,deadline:n.withholding_date,reason:r.category,status:n.status,color:STATUS_CLASSES[STATUSES.indexOf(n.status)],owner:picker.selectedOptions[0]?.textContent,point:points.find(p=>p.id===r.point_id)?.name||r.point_id,ticket:r.ticket||r.wb_ticket_number,wbStatus:r.wb_ticket_status,fault:r.employee_fault,comment:r.comment,photo:img?.src}}));});}
