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
  $('ipeye-archive-form').hidden = !camera.archive && !camera.mp4;
  $('ipeye-view-archive').hidden = !camera.archive;
  $('ipeye-download').hidden = !camera.mp4;
  player.hidden = false;
  player.scrollIntoView({ block: 'nearest' });
  if (live) void view('live', selection);
}

function renderCamera(connectionId, camera, points) {
  const row = document.createElement('section');
  row.className = 'panel';
  const title = document.createElement('h3');
  title.textContent = camera.name;
  const detail = document.createElement('p');
  detail.textContent = (camera.online ? 'Онлайн' : 'Не в сети') +
    (camera.retention ? ' · архив ' + Math.round(camera.retention / 86400) + ' дн.' : '');
  const point = document.createElement('select');
  point.setAttribute('aria-label', 'ПВЗ для камеры ' + camera.name);
  point.replaceChildren(new Option('Без привязки к ПВЗ', ''), ...points.map(p => new Option('ПВЗ ' + p.point_id, p.point_id)));
  point.value = camera.point;
  const actions = document.createElement('div');
  actions.className = 'actions';
  actions.append(button('Привязать к ПВЗ', async () => {
    await request('assign', { connectionId, cameraId: camera.id, pointId: point.value });
    status.textContent = 'Привязка сохранена.';
  }));
  if (camera.live) actions.append(button('Смотреть онлайн', () => selectCamera(connectionId, camera, true)));
  if (camera.archive || camera.mp4) actions.append(button('Архив', () => selectCamera(connectionId, camera, false)));
  row.append(title, detail, point, actions);
  return row;
}

async function refresh() {
  const current = ++revision;
  closePlayer();
  connections.replaceChildren();
  if (!account?.user) { status.textContent = ''; return; }
  status.textContent = 'Загружаем подключения iPEYE…';
  try {
    const result = await request('list');
    if (current !== revision) return;
    const groups = await Promise.allSettled(result.connections.map(c => request('cameras', { connectionId: c.id })));
    if (current !== revision) return;
    status.textContent = result.connections.length ? '' : 'Камеры по токену ещё не подключены.';
    for (const [index, connection] of result.connections.entries()) {
      const group = groups[index];
      const section = document.createElement('section');
      const heading = document.createElement('h3');
      heading.textContent = connection.label;
      section.append(heading, button('Отключить', async () => {
        if (!confirm('Отключить камеры «' + connection.label + '» в Эд ПВЗ?')) return;
        await request('disconnect', { connectionId: connection.id });
        await refresh();
      }));
      if (group.status === 'fulfilled') {
        section.append(...group.value.cameras.map(camera => renderCamera(connection.id, camera, result.points)));
      } else {
        const message = document.createElement('p');
        message.textContent = group.reason.message;
        section.append(message);
      }
      connections.append(section);
    }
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
void account.ensure().then(refresh).catch(() => {});
