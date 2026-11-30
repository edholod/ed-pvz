import { playIvideonHls } from './ivideon-live.mjs?v=9';

const $ = id => document.getElementById(id);
const account = window.EdPVZAccount;
const request = (action, args = {}) => account.checkIpeye({ ...args, action });
const connections = $('ipeye-connections');
const status = $('ipeye-token-status');
const player = $('ipeye-token-player');
const videoStatus = $('ipeye-video-status');
let revision = 0;
let selection;
let stopStream;
let cameras = [];
let points = [];
const archivePicker = $('ipeye-archive-camera');
const tabs = [$('ipeye-online-tab'), $('ipeye-archive-tab')];

function setTab(index) {
  closePlayer();
  tabs.forEach((tab, i) => {
    tab.setAttribute('aria-selected', String(i === index));
    tab.tabIndex = i === index ? 0 : -1;
    $(tab.getAttribute('aria-controls')).hidden = i !== index;
  });
}

for (const [index, tab] of tabs.entries()) {
  tab.onclick = () => {
    setTab(index);
    if (index === 1) openArchive();
  };
  tab.onkeydown = event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? 1 : 1 - index;
    tabs[next].click();
    tabs[next].focus();
  };
}

function button(label, action) {
  const control = document.createElement('button');
  control.type = 'button';
  control.className = 'secondary';
  control.textContent = label;
  control.onclick = async () => {
    control.disabled = true;
    try { await action(); }
    catch (error) { status.textContent = error.message; }
    finally { control.disabled = false; }
  };
  return control;
}

function closePlayer() {
  selection = undefined;
  stopStream?.();
  stopStream = undefined;
  player.hidden = true;
  videoStatus.textContent = '';
}

async function view(action, active, range = {}) {
  let result;
  try { result = await request(action, { ...active, ...range }); }
  catch (error) {
    if (selection === active) videoStatus.textContent = error.message;
    return;
  }
  if (selection !== active) return;
  if (action === 'download') {
    const links = result.parts.map(({ url }, index) => {
      const link = document.createElement('a');
      link.href = url;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      link.download = '';
      link.textContent = result.parts.length === 1 ? 'Открыть файл MP4' : 'Скачать часть ' + (index + 1);
      return link;
    });
    videoStatus.replaceChildren('Ссылки на MP4: ', ...links.flatMap((link, i) => i ? [' · ', link] : [link]));
    if (links.length === 1) links[0].click();
    return;
  }
  stopStream?.();
  videoStatus.textContent = 'Загружаем видео…';
  stopStream = playIvideonHls($('ipeye-video'), result.url, message => {
    if (selection === active) videoStatus.textContent = message || '';
  });
}

function selectCamera(connectionId, camera, live) {
  closePlayer();
  selection = { connectionId, cameraId: camera.id };
  $('ipeye-playing-camera').textContent = camera.name;
  $(live ? 'ipeye-online-layout' : 'ipeye-archive-player').append(player);
  $('ipeye-archive-form').hidden = live || (!camera.archive && !camera.mp4);
  $('ipeye-view-archive').hidden = !camera.archive;
  $('ipeye-download').hidden = !camera.mp4;
  player.hidden = false;
  player.scrollIntoView({ block: 'nearest' });
  if (live) void view('live', selection);
}

function openArchive() {
  const camera = cameras.find(item => item.archiveKey === archivePicker.value);
  if (camera) selectCamera(camera.connectionId, camera, false);
  else closePlayer();
}

function renderCamera(camera) {
  const row = document.createElement('li');
  const name = document.createElement('div');
  name.className = 'ipeye-camera-name';
  const title = document.createElement('strong');
  title.textContent = camera.name;
  const detail = document.createElement('small');
  detail.textContent = (camera.online ? 'Онлайн' : 'Не в сети') +
    (camera.retention ? ' · архив ' + Math.round(camera.retention / 86400) + ' дн.' : '');
  name.append(title, detail);
  const point = document.createElement('select');
  point.setAttribute('aria-label', 'ПВЗ для камеры ' + camera.name);
  point.replaceChildren(new Option('Без привязки к ПВЗ', ''), ...points.map(p => new Option('ПВЗ ' + p.point_id, p.point_id)));
  point.value = camera.point;
  const settings = document.createElement('div');
  settings.className = 'ipeye-camera-point';
  settings.append(point, button('Сохранить ПВЗ', async () => {
    await request('assign', { connectionId: camera.connectionId, cameraId: camera.id, pointId: point.value });
    camera.point = point.value;
    status.textContent = 'Привязка сохранена.';
    if ($('ipeye-group').value === 'point') renderCameras();
  }));
  const actions = document.createElement('div');
  actions.className = 'actions';
  if (camera.live) actions.append(button('Смотреть онлайн', () => selectCamera(camera.connectionId, camera, true)));
  if (camera.archive || camera.mp4) actions.append(button('Архив', () => {
    archivePicker.value = camera.archiveKey;
    tabs[1].click();
  }));
  row.append(name, actions, settings);
  return row;
}

function renderCameras() {
  const mode = $('ipeye-group').value;
  const groups = new Map();
  for (const camera of cameras) {
    const name = mode === 'account' ? camera.connectionLabel :
      mode === 'point' ? (camera.point ? 'ПВЗ ' + camera.point : 'Без привязки к ПВЗ') : '';
    if (!groups.has(name)) groups.set(name, []);
    groups.get(name).push(camera);
  }
  connections.replaceChildren();
  for (const [name, group] of groups) {
    if (name) {
      const heading = document.createElement('h3');
      heading.textContent = name;
      connections.append(heading);
    }
    const list = document.createElement('ul');
    list.className = 'shortcut-list camera-list';
    list.append(...group.map(renderCamera));
    connections.append(list);
  }
}

$('ipeye-group').onchange = renderCameras;
archivePicker.onchange = openArchive;
async function refresh() {
  const current = ++revision;
  closePlayer();
  cameras = [];
  points = [];
  connections.replaceChildren();
  $('ipeye-connection-actions').replaceChildren();
  archivePicker.replaceChildren(new Option('Выбери камеру', ''));
  $('ipeye-archive-empty').hidden = false;
  if (!account?.user) { status.textContent = ''; return; }
  status.textContent = 'Загружаем подключения iPEYE…';
  try {
    const result = await request('list');
    if (current !== revision) return;
    const groups = await Promise.allSettled(result.connections.map(c => request('cameras', { connectionId: c.id })));
    if (current !== revision) return;
    points = result.points;
    const errors = [];
    for (const [index, connection] of result.connections.entries()) {
      const group = groups[index];
      $('ipeye-connection-actions').append(button('Отключить · ' + connection.label, async () => {
        if (!confirm('Отключить камеры «' + connection.label + '» в Эд ПВЗ?')) return;
        await request('disconnect', { connectionId: connection.id });
        await refresh();
      }));
      if (group.status === 'fulfilled') {
        cameras.push(...group.value.cameras.map(camera => ({ ...camera,
          connectionId: connection.id, connectionLabel: connection.label, archiveKey: connection.id + ':' + camera.id })));
      } else errors.push(connection.label + ': ' + group.reason.message);
    }
    status.textContent = errors.length ? errors.join(' · ') : cameras.length ? '' : 'Камеры по токену ещё не подключены.';
    const archived = cameras.filter(camera => camera.archive || camera.mp4);
    archivePicker.append(...archived.map(camera => new Option(camera.name + ' · ' + camera.connectionLabel, camera.archiveKey)));
    $('ipeye-archive-empty').hidden = archived.length > 0;
    renderCameras();
    const requested=new URLSearchParams(location.search).get('tokenCamera');
    if(requested&&new URLSearchParams(location.search).get('tab')==='archive'&&archived.some(c=>c.archiveKey===requested)){archivePicker.value=requested;setTab(1);openArchive();}
  } catch (error) {
    if (current === revision) status.textContent = error.message;
  }
}

$('ipeye-token-form').onsubmit = async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const user = account.user?.id;
  const control = form.querySelector('button[type="submit"]');
  control.disabled = true;
  status.textContent = 'Проверяем токен в iPEYE…';
  try {
    const result = await request('connect', { token: $('ipeye-token').value, label: $('ipeye-label').value });
    if (account.user?.id !== user) return;
    form.reset();
    await refresh();
    if (account.user?.id === user && !status.textContent) status.textContent = 'Камер доступно: ' + result.count + '.';
  } catch (error) {
    if (account.user?.id === user) status.textContent = error.message;
  } finally { control.disabled = false; }
};

$('ipeye-archive-form').onsubmit = event => {
  event.preventDefault();
  if (!selection) return;
  const start = Math.floor(new Date($('ipeye-start').value).getTime() / 1000);
  const end = Math.floor(new Date($('ipeye-end').value).getTime() / 1000);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    videoStatus.textContent = 'Конец интервала должен быть позже начала.';
    return;
  }
  videoStatus.textContent = 'Готовим архив…';
  void view(event.submitter?.value === 'download' ? 'download' : 'archive', selection, { start, duration: end - start });
};
$('ipeye-close').onclick = closePlayer;
window.addEventListener('edpvz-auth-changed', () => { $('ipeye-token-form').reset(); void refresh(); });
window.addEventListener('pagehide', closePlayer);
if (new URLSearchParams(location.search).get('tab') === 'archive') setTab(1);
void account.ensure().then(refresh).catch(() => {});
