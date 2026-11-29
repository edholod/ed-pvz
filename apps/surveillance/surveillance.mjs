const allowedHosts = new Set(['ipeye.ru', 'www.ipeye.ru']);
const playerPaths = new Set(['/ipeye_service/api/iframe.php', '/ipeye_service/api/api.php']);
const cabinetPath = '/ipeye_service/index.php';
const cabinetRoutes = new Set(['page_play', 'page_device_archive']);
const deviceCode = url => url.searchParams.get('dev') || url.searchParams.get('devcode');

export function playerURL(value) {
  const source = value.trim();
  const embed = source.match(/<iframe\b[^>]*\ssrc\s*=\s*(["'])(.*?)\1/i)?.[2];
  const address = (embed ?? source).replace(/&amp;/gi, '&');
  const url = new URL(address.startsWith('//') ? 'https:' + address : address);
  const cabinet = url.pathname === cabinetPath && cabinetRoutes.has(url.searchParams.get('route'));
  const code = cabinet ? url.searchParams.get('devcode') : deviceCode(url);
  if (!allowedHosts.has(url.hostname) || (!cabinet && !playerPaths.has(url.pathname)) ||
      !['https:', 'http:'].includes(url.protocol) || url.port || url.username || url.password ||
      !/^[-_a-z0-9]{8,128}$/i.test(code || '')) throw new Error('Вставь ссылку на камеру или код плеера из кабинета IPEYE.');
  if (cabinet) return cabinetURL(code, 'page_play').href;
  url.protocol = 'https:';
  url.hash = '';
  return url.href;
}

function cabinetURL(code, route) {
  const url = new URL(cabinetPath, 'https://www.ipeye.ru');
  url.searchParams.set('route', route);
  url.searchParams.set('devcode', code);
  return url;
}

const $ = id => document.getElementById(id);
function start() {
  const account = window.EdPVZAccount;
  const picker = $('camera-picker');
  const status = $('camera-status');
  let ownerId = null;
  let version = 0;
  let cameras = [];

  function stopCamera() {
    const text = document.createElement('p');
    text.textContent = 'Выбери добавленную камеру';
    $('player').replaceChildren(text);
    $('camera-actions').hidden = true;
    $('player-note').hidden = true;
    $('external-player').removeAttribute('href');
    $('archive-link').removeAttribute('href');
    picker.value = '';
  }

  function save() {
    if (!ownerId) return;
    try { sessionStorage.setItem('edpvz-ipeye:' + ownerId, JSON.stringify(cameras)); }
    catch { status.textContent = 'Список доступен до перезагрузки этой страницы.'; }
  }

  function options() {
    picker.replaceChildren(new Option(cameras.length ? 'Выбрать камеру' : 'Камеры еще не добавлены', ''),
      ...cameras.map((camera, index) => new Option(camera.name, String(index))));
    picker.disabled = cameras.length === 0;
  }

  function openCamera(value) {
    if (value === '' || !cameras[Number(value)]) { stopCamera(); return; }
    const camera = cameras[Number(value)];
    const address = new URL(camera.url);
    const embeddable = playerPaths.has(address.pathname);
    if (embeddable) {
      const iframe = document.createElement('iframe');
      iframe.title = 'IPEYE · ' + camera.name;
      iframe.referrerPolicy = 'strict-origin';
      iframe.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-downloads allow-presentation');
      iframe.setAttribute('allow', 'autoplay; fullscreen');
      iframe.allowFullscreen = true;
      iframe.src = address.href;
      $('player').replaceChildren(iframe);
    } else {
      const text = document.createElement('p');
      text.textContent = 'Эта камера открывается в личном кабинете IPEYE.';
      $('player').replaceChildren(text);
    }
    const code = deviceCode(address);
    $('external-player').href = cabinetURL(code, 'page_play').href;
    $('archive-link').href = cabinetURL(code, 'page_device_archive').href;
    $('player-note').hidden = !embeddable;
    $('camera-actions').hidden = false;
    picker.value = value;
    status.textContent = '';
  }

  async function checkAccess() {
    const current = ++version;
    const user = account?.user?.id;
    $('account-link').hidden = Boolean(user);
    if (ownerId && user !== ownerId) {
      try { sessionStorage.removeItem('edpvz-ipeye:' + ownerId); } catch {}
      ownerId = null;
      cameras = [];
      status.textContent = '';
      $('camera-form').reset();
      $('add-camera').open = false;
      stopCamera();
      $('viewer').hidden = true;
    }
    if (!user) {
      $('access-status').textContent = 'Для подключения плеера войди в аккаунт собственника.';
      return;
    }
    if (ownerId === user) return;
    try {
      const allowed = await account.rpc('edpvz_surveillance_allowed', {});
      if (current !== version || account.user?.id !== user || !allowed) return;
      ownerId = user;
      try {
        cameras = JSON.parse(sessionStorage.getItem('edpvz-ipeye:' + user) || '[]')
          .map(camera => ({ name: String(camera.name), url: playerURL(camera.url) }));
      } catch { cameras = []; }
      options();
      const requested=new URLSearchParams(location.search).get('camera');
      if(requested!==null && /^\d+$/.test(requested) && cameras[Number(requested)])openCamera(requested);
      $('access-status').textContent = '';
      $('viewer').hidden = false;
    } catch {
      if (version === current) $('access-status').textContent = 'Не удалось проверить доступ. Обнови страницу.';
    }
  }

  picker.addEventListener('change', () => openCamera(picker.value));
  $('stop-camera').addEventListener('click', stopCamera);
  $('remove-camera').addEventListener('click', () => {
    if (picker.value === '') return;
    cameras.splice(Number(picker.value), 1);
    stopCamera();
    options();
    save();
  });
  $('camera-form').addEventListener('submit', event => {
    event.preventDefault();
    if (!ownerId || account.user?.id !== ownerId) return;
    const name = $('camera-name').value.trim();
    if (!name) { status.textContent = 'Укажи название камеры.'; return; }
    let url;
    try { url = playerURL($('camera-code').value); }
    catch {
      status.textContent = 'Вставь ссылку на эфир или архив камеры из кабинета IPEYE либо код плеера.';
      return;
    }
    const code = deviceCode(new URL(url));
    const present = cameras.findIndex(camera => deviceCode(new URL(camera.url)) === code);
    if (present !== -1 && playerPaths.has(new URL(cameras[present].url).pathname) &&
        !playerPaths.has(new URL(url).pathname)) url = cameras[present].url;
    if (present === -1) cameras.push({ name, url });
    else cameras[present] = { name, url };
    options();
    openCamera(String(present === -1 ? cameras.length - 1 : present));
    save();
    event.currentTarget.reset();
    $('add-camera').open = false;
  });
  window.addEventListener('edpvz-auth-changed', checkAccess);
  window.addEventListener('pageshow', checkAccess);
  void checkAccess();
}

if (typeof document !== 'undefined') start();
