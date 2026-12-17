import { monthLabel } from './cards-model.mjs?v=manual-hanging-1';

const sections = [
  ['disputes', 'Оспаривание'],
  ['tickets', 'Тикеты'],
  ['withheld', 'Удержано'],
  ['paid', 'Доплачено'],
  ['local', 'Сборщик WB']
];
const moneyFormats = new Map();
function currencyCode(row) { return ['RUB', 'BYN', 'KGS', 'AMD'].includes(row.currency) ? row.currency : 'RUB'; }
function money(amount, currency) {
  if (!moneyFormats.has(currency)) moneyFormats.set(currency, new Intl.NumberFormat('ru-RU', { style: 'currency', currency, maximumFractionDigits: 2 }));
  return moneyFormats.get(currency).format(Number(amount));
}
function operationKey(row) { return [row.shk, Number(row.amount), currencyCode(row)].join('|'); }

export function renderPointSections(point, active, disputes, tickets) {
  const archive = 'Загружаем историю WB…';
  const bodies = { disputes, tickets, local: '<div class="point-months" data-feed-org="'+encodeURIComponent(point.organization_research_id)+'">Проверяем подключение…</div>', paid: '<p class="empty">' + archive + '</p>', withheld: '<p class="empty">' + archive + '</p>' };
  return `<div class="point-sections" data-point-archive data-archive-point="${String(point.wb_point_id).replace(/[^0-9]/g, '')}">
    <div class="point-section-tabs" role="group" aria-label="Разделы ПВЗ">
      ${sections.map(([id, label]) => `<button type="button" data-point-tab="${id}" aria-pressed="${id === active}">${label}</button>`).join('')}
    </div>
    ${sections.map(([id, label]) => `<section data-point-panel="${id}" aria-label="${label}"${id === active ? '' : ' hidden'}>${bodies[id]}</section>`).join('')}
  </div>`;
}

function element(tag, text, className) {
  const item = document.createElement(tag);
  if (text) item.textContent = text;
  if (className) item.className = className;
  return item;
}

function formatDate(value) {
  return value?.split('-').reverse().join('.') || '';
}

function metric(icon, label, value) {
  const item = element('span', '', 'point-history-metric');
  item.classList.toggle('point-history-barcode', icon === 'barcode.svg');
  item.title = label;
  item.setAttribute('aria-label', label + ': ' + value);
  const marker = element(icon.endsWith('.svg') ? 'img' : 'span', '', 'point-history-icon');
  if (marker.tagName === 'IMG') {
    marker.src = new URL('./operation-icons/' + icon, import.meta.url).href;
    marker.alt = '';
    marker.width = marker.height = 16;
  } else {
    marker.textContent = icon;
  }
  marker.setAttribute('aria-hidden', 'true');
  item.append(marker, element('span', String(value)));
  return item;
}

function operationDate(row) {
  return [formatDate(row.operation_date), row.operation_time?.slice(0, 5)].filter(Boolean).join(' ');
}

function renderOperation(row, history) {
  const details = element('details', '', 'point-history');
  const summary = element('summary', '', 'point-history-summary');
  const metrics = [
    ['barcode.svg', 'ШК', row.shk],
    ['date.svg', 'Дата операции', operationDate(row)],
    ['amount.svg', 'Сумма', row.amount == null ? '—' : money(row.amount, currencyCode(row))],
    ['cell.svg', 'Ячейка', row.cell],
    ['box.svg', 'Коробка возврата', row.return_box],
    ['box.svg', 'Коробка приёмки', row.accept_box],
  ];
  for (const [icon, label, value] of metrics) {
    if (value != null && value !== '') summary.append(metric(icon, label, value));
  }
  const body = element('div', '', 'point-history-body');
  const actions = element('div', '', 'point-history-actions');
  const copy = element('button', 'Копировать ШК', 'copy-number');
  copy.type = 'button';
  copy.dataset.copyNumber = String(row.shk || '');
  actions.append(copy);
  if (/^https:\/\/(?:www\.)?wildberries\.ru\/catalog\/\d+\/detail\.aspx(?:[?#]|$)/i.test(row.product_url || '')) {
    const product = element('a', 'Посмотреть на WB ↗');
    product.href = row.product_url;
    product.target = '_blank';
    product.rel = 'noopener noreferrer';
    actions.append(product);
  }
  if (row.ticket_number) actions.append(element('span', 'Тикет №' + row.ticket_number));
  body.append(actions, element('strong', 'История ШК'));
  const movement = history.find(event => event.movement?.length)?.movement;
  if (movement) {
    const list = element('ol', '', 'point-history-timeline');
    for (const event of movement) {
      const entry = element('li');
      entry.append(element('strong', event.label), element('small', [event.date, event.time].filter(Boolean).join(' · ')));
      list.append(entry);
    }
    body.append(list);
  } else {
    body.append(element('p', 'Движение товара из WB пока не загружено.', 'empty'));
  }
  body.append(element('strong', 'Удержания и доплаты по ШК'));
  const timeline = element('ol', '', 'point-history-timeline');
  for (const event of history.slice().sort((a, b) => operationDateKey(a).localeCompare(operationDateKey(b)))) {
    const item = element('li');
    item.dataset.operation = event.operation_type === 'Доплачено' ? 'paid' : 'withheld';
    item.append(element('strong', event.operation_type), element('span', event.amount == null ? '' : money(event.amount, currencyCode(event))),
      element('small', operationDate(event) || 'Дата не указана'));
    timeline.append(item);
  }
  body.append(timeline);
  details.append(summary, body);
  return details;
}

function operationDateKey(row) {
  return (row.operation_date || '') + ' ' + (row.operation_time || '');
}

function eventArchiveKey(pointId, row) {
  return JSON.stringify([pointId, row.shk, row.amount, currencyCode(row), operationDateKey(row), row.cell, row.return_box, row.accept_box]);
}

function paintArchive(panel, rows, personalArchive) {
  const label = panel.getAttribute('aria-label');
  const isWithheld = panel.dataset.pointPanel === 'withheld';
  const compensated = new Set(rows.filter(row => row.operation_type === 'Доплачено').map(row => String(row.shk)));
  const operations = rows.filter(row => row.operation_type === label
    && (!isWithheld || (!row.paid && !compensated.has(String(row.shk)))));
  const visible = isWithheld ? operations.filter(row => !personalArchive.ids.has(personalArchive.key(row))) : operations;
  const archived = isWithheld ? operations.filter(row => personalArchive.ids.has(personalArchive.key(row))) : [];
  const archiveSection = element('details', '', 'personal-ticket-archive');
  if (isWithheld) {
    archiveSection.open = personalArchive.open;
    archiveSection.append(element('summary', 'Архив удержаний · ' + archived.length));
  }
  function operation(row, restored) {
    const details = renderOperation(row, history.get(String(row.shk)));
    if (isWithheld) {
      const button = element('button', restored ? 'Вернуть из архива' : 'В архив', 'ticket-archive-action');
      button.type = 'button';
      button.addEventListener('click', async () => {
        button.disabled = true;
        try { await personalArchive.toggle(row, restored, archiveSection.open); }
        catch { alert('Не удалось сохранить изменение в личном архиве.'); }
        finally { button.disabled = false; }
      });
      details.querySelector('.point-history-actions').append(button);
    }
    return details;
  }
  const totals = new Map();
  for (const row of visible) { const code = currencyCode(row); totals.set(code, (totals.get(code) || 0) + Number(row.amount)); }
  const heading = element('p', visible.length + ' операций · ' + [...totals].map(([code, sum]) => money(sum, code)).join(' · '), 'point-archive-total');
  const lists = new Map();
  const history = new Map();
  for (const row of rows) {
    const key = String(row.shk);
    if (!history.has(key)) history.set(key, []);
    history.get(key).push(row);
  }
  for (const row of visible) {
    const month = row.operation_date?.slice(0, 7) || '';
    if (!lists.has(month)) lists.set(month, element('ul', '', 'point-archive-list'));
    const item = element('li', '', 'point-archive-row');
    item.append(operation(row, false));
    lists.get(month).append(item);
  }
  const months = [...lists.keys()].sort((a, b) => b.localeCompare(a)).map(month => {
    const group = element('section', '', 'point-archive-month');
    group.append(element('h3', month ? monthLabel(month) : 'Без даты операции', 'month-heading'), lists.get(month));
    return group;
  });
  panel.replaceChildren(...(visible.length ? [heading, ...months] : [element('p', 'Операций в списке нет.', 'empty')]));
  if (isWithheld) {
    if (archived.length) archiveSection.append(...archived.map(row => operation(row, true)));
    else archiveSection.append(element('p', 'В архиве пока нет удержаний.', 'empty'));
    panel.append(archiveSection);
  }
}

export function bindPointSections(root, account, pointKey, holdingArchive) {
  const selected = new Map();
 const defaultPanel = new URLSearchParams(location.search).get('tab') === 'tickets' ? 'tickets' : 'disputes';
  const archive = new Map();
  const openPersonalArchives = new Map();
  let userId;

  async function hydrate() {
    const uid = account.user?.id;
    if (uid !== userId) {
      userId = uid;
      archive.clear();
      openPersonalArchives.clear();
    }
    for (const box of root.querySelectorAll('[data-point-panel="local"]:not([hidden]) [data-feed-org]')) {
      if (uid && !box.dataset.ready) {
        box.dataset.ready = '1';
        localPanel(box,account,uid);
      }
    }
    const panels = root.querySelectorAll('[data-point-archive] > [data-point-panel="paid"]:not([hidden]), [data-point-archive] > [data-point-panel="withheld"]:not([hidden])');
    await Promise.all([...panels].map(async panel => {
      if (!uid || panel.dataset.loaded) return;
      const pointId = panel.closest('[data-archive-point]')?.dataset.archivePoint;
      if (!pointId) return;
      const pointFilter = 'wb_point_id=eq.' + encodeURIComponent(pointId);
      const archiveQuery = 'edpvz_owner_stuck_history?' + pointFilter
        + '&select=operation_type,shk,amount,currency,operation_date,operation_time,cell,return_box,accept_box,paid'
        + '&order=operation_date.desc,operation_time.desc,source_row.desc';
      const liveQuery = 'edpvz_dispute_observations?' + pointFilter
        + '&select=wb_state,barcode,amount,raw&wb_state=in.(paid,withheld)&is_current=eq.true&order=id.asc';
      const movementQuery = 'edpvz_dispute_observations?' + pointFilter
        + '&select=barcode,movement:raw->movement&wb_state=in.(paid,withheld)&raw->movement=not.is.null&order=last_seen_at.desc,id.desc';
      async function readAll(query) {
        const all = [];
        for (let offset = 0; offset < 100000; offset += 1000) {
          const page = await account.readTable(query + '&limit=1000&offset=' + offset);
          all.push(...page);
          if (page.length < 1000) return all;
        }
        throw Error('Превышен лимит истории');
      }
      const request = archive.get(pointId) ?? Promise.all([readAll(archiveQuery), readAll(liveQuery), readAll(movementQuery).catch(() => [])]).then(([history, live, savedMovement]) => {
        const movementByBarcode = new Map();
        for (const { barcode, movement } of savedMovement) {
          if (Array.isArray(movement) && movement.length && !movementByBarcode.has(String(barcode))) {
            movementByBarcode.set(String(barcode), movement);
          }
        }
        const known = new Map(history.map(row => [row.operation_type + '|' + operationKey(row), row]));
        const additions = [];
        for (const row of live) {
          const operation = { operation_type: row.wb_state === 'paid' ? 'Доплачено' : 'Удержано',
            shk: row.barcode, amount: row.amount, currency: 'RUB', ticket_number: row.raw?.ticket_number, product_url: row.raw?.product_url, movement: row.raw?.movement };
          const existing = known.get(operation.operation_type + '|' + operationKey(operation));
          if (existing) {
            existing.ticket_number ||= operation.ticket_number;
            existing.product_url ||= operation.product_url;
            existing.movement ||= operation.movement;
          }
          else additions.push(operation);
        }
        return [...history, ...additions].map(row => row.movement?.length || !movementByBarcode.has(String(row.shk))
          ? row : { ...row, movement: movementByBarcode.get(String(row.shk)) });
      });
      archive.set(pointId, request);
      try {
        const rows = await request;
        if (uid !== account.user?.id || !panel.isConnected) return;
        const key = row => 'operation:' + eventArchiveKey(pointId, row);
        panel.addEventListener('toggle', event => {
          if (event.target.matches('.personal-ticket-archive')) openPersonalArchives.set(pointId, event.target.open);
        }, true);
        function paint(open = openPersonalArchives.get(pointId) ?? false) {
          paintArchive(panel, rows, {
            ids: holdingArchive, key, open,
            async toggle(row, restoring, keepOpen) {
              if (uid !== account.user?.id) return;
              await holdingArchive.set([key(row)], !restoring);
              if (uid === account.user?.id && panel.isConnected) paint(keepOpen);
            }
          });
        }
        paint();
        panel.dataset.loaded = 'true';
      } catch {
        if (archive.get(pointId) === request) archive.delete(pointId);
        if (uid === account.user?.id && panel.isConnected) {
          panel.replaceChildren(element('p', 'Не удалось загрузить историю WB. Открой вкладку ещё раз.', 'empty'));
        }
      }
    }));
  }

  root.addEventListener('click', event => {
    const button = event.target.closest('[data-point-tab]');
    if (!button) return;
    const group = button.closest('.point-sections');
    const active = button.dataset.pointTab;
    selected.set(pointKey(group.closest('[data-point]').dataset.point), active);
    for (const item of group.querySelectorAll('[data-point-tab]')) item.setAttribute('aria-pressed', String(item === button));
    for (const panel of group.querySelectorAll('[data-point-panel]')) panel.hidden = panel.dataset.pointPanel !== active;
    void hydrate();
  });

  return {
    active: point => selected.get(pointKey(point)) ?? defaultPanel,
    hydrate,
    clear() {
      selected.clear();
      archive.clear();
      openPersonalArchives.clear();
    }
  };
}

async function unpackFeed(data) {
  const bytes = Uint8Array.from(atob(data), c=>c.charCodeAt(0));
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip')).getReader();
  let total=0;
  const chunks=[];
  for (;;) {
    const {value,done}=await reader.read();
    if(done) break;
    total+=value.length;
    if(total>12000000){await reader.cancel();throw Error('size');}
    chunks.push(value);
  }
  return JSON.parse(await new Blob(chunks).text());
}

function localPanel(box,account,uid) {
  const point=box.closest('[data-archive-point]').dataset.archivePoint;
  const org=decodeURIComponent(box.dataset.feedOrg);
  const rpc=p_action=>account.rpc('ed_wb_local',{p_org:org,p_point:point,p_action});
  const valid=()=>box.isConnected && account.user?.id===uid;
  const info=element('div');
  box.replaceChildren(info);
  function action(label,fn){
    const b=element('button',label);
    b.type='button';
    b.style.margin='6px';
    b.onclick=async()=>{
      if(!valid())return;
      b.disabled=true;
      try{await fn()}catch{info.textContent='Действие не выполнено. Проверь доступ и повтори.'}
      finally{b.disabled=false}
    };
    box.append(b);
  }
  let version=0;
  async function load(){
    const n=++version;
    info.textContent='Получаем сводку…';
    try{
      const res=await rpc('read');
      if(!valid()||n!==version)return;
      if(!res?.data){info.textContent='Этот ПВЗ ещё не передавал данные.';return}
      const {id,rows,counts}=await unpackFeed(res.data);
      if(!valid()||n!==version||id!==point)return;
      info.replaceChildren(element('p','Последнее изменение на сервере · '+new Date(res.time).toLocaleString('ru-RU')),
        element('p',Object.entries(counts).map(([k,v])=>k+' — '+v).join('   ·   ')));
      const search=element('input'),out=element('div');
      search.placeholder='Найти ШК, ячейку или статус';
      search.style.cssText='width:100%;padding:10px;box-sizing:border-box';
      info.append(search,out);
      let page=0,filtered=rows;
      function paint(){
        out.replaceChildren(element('p','Строк в базе WB — '+filtered.length));
        for(const [type,code,cell,status,ts] of filtered.slice(page*40,page*40+40)){
          const line=element('div');
          line.style.cssText='padding:10px 0;border-bottom:1px solid #ac809340;overflow-wrap:anywhere';
          line.append(element('strong',code||'Без ШК'),element('div',[type,cell&&'Ячейка '+cell,status,ts].filter(Boolean).join(' · ')));
          out.append(line);
        }
        for(const [d,label] of [[-1,'Назад'],[1,'Далее']]){
          if(page+d<0||(page+d)*40>=filtered.length)continue;
          const b=element('button',label);b.type='button';b.onclick=()=>{page+=d;paint();search.scrollIntoView({block:'center'})};out.append(b)
        }
      }
      search.oninput=()=>{const q=search.value.trim().toLowerCase();filtered=rows.filter(r=>r.join(' ').toLowerCase().includes(q));page=0;paint()};
      paint();
    }catch{if(valid()&&n===version)info.textContent='Не удалось открыть сводку. Проверь доступ или обнови браузер.'}
  }
  action('Обновить',load);
  if(uid==='0f75065b-2b26-4a87-bf26-005f5a2284d4'){
    action('Ключ для ПК',async()=>{
      if(!confirm('Выпустить ключ записи для ПВЗ '+point+'? Предыдущий ключ перестанет работать.'))return;
      const res=await rpc('issue');
      if(valid())prompt('Скопируй ключ в сборщик. Не передавай его собственнику.',res.key);
    });
    action('Отключить',async()=>{
      if(confirm('Удалить сводку и отключить загрузку для ПВЗ '+point+'?')){await rpc('stop');await load()}
    });
  }
  void load();
}
