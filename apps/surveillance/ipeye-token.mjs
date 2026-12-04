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

const diskButton = $('ipeye-save-disk');
const diskSettings = $('ipeye-disk-settings');
const diskPanel = $('ipeye-disk-job');
const diskStatus = $('ipeye-disk-status');
const diskFolder = $('ipeye-disk-folder');
let diskOwner;
let diskJob;
let diskStarting = false;
let diskTimer;
let diskGeneration = 0;

function diskKey(owner) { return 'edpvz-ipeye-disk-job:' + owner; }

function showDiskJob(job) {
  diskPanel.hidden = false;
  diskStatus.textContent = job.message || 'Проверяем загрузку архива…';
  if (job.state === 'ready' && job.cloudFiles?.length) {
    diskStatus.textContent += '. Файл: ' + job.cloudFiles[0];
    diskFolder.hidden = false;
  } else diskFolder.hidden = true;
}

function trackDiskJob(id, generation) {
  clearTimeout(diskTimer);
  diskTimer = setTimeout(async () => {
    if (generation !== diskGeneration) return;
    try {
      const job = await account.archiveRequest('/jobs/' + id);
      if (generation !== diskGeneration) return;
      showDiskJob(job);
      if (['queued', 'processing', 'uploading'].includes(job.state)) {
        trackDiskJob(id, generation);
        return;
      }
    } catch (error) {
      if (generation !== diskGeneration) return;
      showDiskJob({ message: error.status === 404 ? error.message : 'Связь с сервером прервалась. Повторяем проверку загрузки…' });
      if (error.status !== 404 && error.status !== 401 && error.status !== 403) {
        trackDiskJob(id, generation);
        return;
      }
      showDiskJob({ message: error.message });
    }
    diskJob = undefined;
    diskButton.disabled = false;
  }, 3500);
}

function syncDiskOwner() {
  const owner = account.user?.id;
  if (owner === diskOwner) return;
  diskOwner = owner;
  const generation = ++diskGeneration;
  clearTimeout(diskTimer);
  diskJob = undefined;
  diskStarting = false;
  diskButton.disabled = false;
  diskPanel.hidden = true;
  diskFolder.hidden = true;
  if (!owner) return;
  try { diskJob = localStorage.getItem(diskKey(owner)); } catch {}
  if (/^[a-zA-Z0-9_-]{24}$/.test(diskJob || '')) {
    diskButton.disabled = true;
    showDiskJob({});
    trackDiskJob(diskJob, generation);
  } else diskJob = undefined;
}

async function checkDisk(active) {
  try {
    const result = await account.archiveRequest('/cloud');
    if (selection !== active) return;
    diskButton.hidden = !(result.yandex?.configured && result.yandex.connected);
    diskSettings.hidden = !result.yandex?.configured || result.yandex.connected;
  } catch {
    if (selection === active) diskButton.hidden = false;
  }
}

async function saveDisk(active, start, end) {
  if (diskStarting || diskJob || !diskOwner) return;
  if (end - start > 86400 || end > Math.floor(Date.now() / 1000)) {
    videoStatus.textContent = 'Выбери прошедший интервал до 24 часов.';
    return;
  }
  const owner = diskOwner;
  const generation = diskGeneration;
  diskStarting = true;
  diskButton.disabled = true;
  showDiskJob({ message: 'Отправляем задание на сервер…' });
  try {
    const job = await account.archiveRequest('/jobs', {
      provider: 'ipeye', quality: 'source', profile: 'auto', saveToYandex: true,
      requestId: crypto.randomUUID(), clips: [{ ...active, start, end,
        name: active.cameraName + ' ' + $('ipeye-start').value.replace('T', ' ') }]
    });
    if (generation !== diskGeneration) return;
    diskJob = job.id;
    try { localStorage.setItem(diskKey(owner), job.id); } catch {}
    showDiskJob(job);
    trackDiskJob(job.id, generation);
  } catch (error) {
    if (generation === diskGeneration) showDiskJob({ message: error.message });
  } finally {
    if (generation === diskGeneration) {
      diskStarting = false;
      diskButton.disabled = Boolean(diskJob);
    }
  }
}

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
  selection = { connectionId, cameraId: camera.id, cameraName: camera.name };
  $('ipeye-playing-camera').textContent = camera.name;
  $(live ? 'ipeye-online-layout' : 'ipeye-archive-player').append(player);
  $('ipeye-archive-form').hidden = live || (!camera.archive && !camera.mp4);
  $('ipeye-view-archive').hidden = !camera.archive;
  $('ipeye-download').hidden = !camera.mp4;
  diskButton.hidden = true;
  diskSettings.hidden = true;
  if (!live && camera.mp4) void checkDisk(selection);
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
  syncDiskOwner();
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
    const addPoint=$('ipeye-add-point');const previous=addPoint.value;addPoint.replaceChildren(new Option('Выберите ПВЗ',''),...points.map(p=>new Option(p.name||p.point_id,p.point_id)));addPoint.value=previous;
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
    const chosenPoint=$('ipeye-add-point').value;
    if(!points.some(p=>p.point_id===chosenPoint))throw Error('Выбери ПВЗ в форме подключения.');
    const result = await request('connect', { token: $('ipeye-token').value, label: $('ipeye-label').value });
    if (account.user?.id !== user) return;
    const group=await request('cameras',{connectionId:result.id});
    for(const camera of group.cameras){if(account.user?.id!==user)return;if(!camera.point)await request('assign',{connectionId:result.id,cameraId:camera.id,pointId:chosenPoint});}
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
  if (event.submitter?.value === 'yandex') {
    void saveDisk(selection, start, end);
    return;
  }
  videoStatus.textContent = 'Готовим архив…';
  void view(event.submitter?.value === 'download' ? 'download' : 'archive', selection, { start, duration: end - start });
};
$('ipeye-close').onclick = closePlayer;
window.addEventListener('edpvz-auth-changed', () => { $('ipeye-token-form').reset(); void refresh(); });
window.addEventListener('pagehide', closePlayer);
window.addEventListener('pageshow', event => {
  if (event.persisted && diskJob) trackDiskJob(diskJob, diskGeneration);
});
if (new URLSearchParams(location.search).get('tab') === 'archive') setTab(1);
void account.ensure().then(refresh).catch(() => {});
