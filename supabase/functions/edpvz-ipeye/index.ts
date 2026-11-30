const url = Deno.env.get('SUPABASE_URL')!;
const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
const admin = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
const api = 'https://ipeye.ru/api/rest/devices';
const encoder = new TextEncoder();
const cameraPattern = /^[a-zA-Z0-9_-]{8,128}$/;
const idPattern = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

class RequestError extends Error {
  constructor(message: string, readonly status: number) { super(message); }
}

async function cipher(user: string, value: string, encrypt: boolean) {
  const hash = await crypto.subtle.digest('SHA-256', encoder.encode('edpvz-ipeye-v1:' + admin));
  const key = await crypto.subtle.importKey('raw', hash, 'AES-GCM', false, ['encrypt', 'decrypt']);
  const additionalData = encoder.encode(user);
  if (encrypt) {
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const encrypted = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv, additionalData }, key, encoder.encode(value)));
    return btoa(String.fromCharCode(...iv, ...encrypted));
  }
  const bytes = Uint8Array.from(atob(value), c => c.charCodeAt(0));
  return new TextDecoder().decode(await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: bytes.slice(0, 12), additionalData }, key, bytes.slice(12),
  ));
}

async function database(table: string, query: Record<string, string>, method = 'GET', body?: unknown) {
  const target = new URL('/rest/v1/' + table, url);
  target.search = new URLSearchParams(query).toString();
  const response = await fetch(target, { method, headers: {
    apikey: admin, authorization: 'Bearer ' + admin, 'content-type': 'application/json',
    prefer: 'resolution=merge-duplicates,return=representation',
  }, body: body === undefined ? undefined : JSON.stringify(body) });
  if (!response.ok) throw new RequestError('Не удалось сохранить или прочитать подключение.', 502);
  return response.status === 204 ? [] : await response.json();
}

async function ownedPoints(user: string, headers: HeadersInit, pointId?: string) {
  const target = new URL('/rest/v1/edpvz_points', url);
  target.searchParams.set('owner_id', 'eq.' + user);
  target.searchParams.set('select', 'point_id');
  if (pointId !== undefined) target.searchParams.set('point_id', 'eq.' + pointId);
  const response = await fetch(target, { headers });
  if (!response.ok) throw new RequestError('Не удалось загрузить ПВЗ аккаунта.', 502);
  return await response.json();
}

function media(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 4000) return null;
  try {
    const parsed = new URL(value.startsWith('//') ? 'https:' + value : value);
    if (!['https:', 'http:'].includes(parsed.protocol) || parsed.username || parsed.password || parsed.port ||
      !(parsed.hostname === 'ipeye.ru' || parsed.hostname.endsWith('.ipeye.ru'))) return null;
    parsed.protocol = 'https:';
    return parsed.href;
  } catch { return null; }
}

async function devices(token: string) {
  let response: Response;
  try {
    response = await fetch(api, { headers: { authorization: 'Bearer ' + token }, redirect: 'error', signal: AbortSignal.timeout(12000) });
  } catch { throw new RequestError('iPEYE не отвечает.', 502); }
  if (response.status === 401 || response.status === 403) throw new RequestError('iPEYE не принял токен.', 422);
  if (!response.ok) throw new RequestError('iPEYE не удалось прочитать список камер.', 502);
  const body = await response.json().catch(() => null);
  if (!Array.isArray(body?.message)) throw new RequestError('iPEYE вернул неизвестный формат списка камер.', 502);
  return body.message.filter((d: any) => typeof d?.devcode === 'string' && cameraPattern.test(d.devcode)).map((d: any) => ({
    id: d.devcode as string,
    name: typeof d.name === 'string' && d.name.trim() ? d.name.slice(0, 160) : d.devcode,
    online: d.status === true || d.status === 1 || d.status === '1',
    live: media(d.video_links?.hls),
    archive: d.dvr ? media(d.dvr_link_template?.hls) : null,
    mp4: d.dvr ? media(d.dvr_link_template?.mp4) : null,
    retention: Math.max(0, Number(d.dvr_limit) || 0),
  }));
}

function interval(template: string | null, start: number, duration: number) {
  if (!template || !template.includes('__UNIX_START__') || !template.includes('__DURATION__')) {
    throw new RequestError('Для этой камеры iPEYE не предоставил ссылку на выбранный тип записи.', 404);
  }
  return template.replaceAll('__UNIX_START__', String(start)).replaceAll('__DURATION__', String(duration));
}

Deno.serve(async req => {
  const origin = req.headers.get('origin');
  const headers = { 'content-type': 'application/json', 'cache-control': 'no-store',
    'access-control-allow-origin': origin === 'https://www.edpvz.ru' ? origin : 'https://edpvz.ru',
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS', vary: 'Origin' };
  const reply = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers });
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers });
  if (req.method !== 'POST') return reply({ error: 'Метод не поддерживается.' }, 405);
  try {
    const authorization = req.headers.get('authorization') ?? '';
    if (!authorization.startsWith('Bearer ')) throw new RequestError('Войдите в Эд ПВЗ.', 401);
    const userHeaders = { apikey: anon, authorization, 'content-type': 'application/json' };
    const identity = await fetch(url + '/auth/v1/user', { headers: userHeaders });
    if (!identity.ok) throw new RequestError('Войдите в Эд ПВЗ.', 401);
    const { id: user } = await identity.json();
    const allowed = await fetch(url + '/rest/v1/rpc/edpvz_ivideon_allowed', {
      method: 'POST', headers: userHeaders, body: '{}',
    });
    if (!allowed.ok || await allowed.json() !== true) throw new RequestError('Раздел доступен собственникам ПВЗ.', 403);
    const input = await req.json().catch(() => null);
    if (!input || typeof input.action !== 'string') throw new RequestError('Укажите действие.', 400);
    const scope = { user_id: 'eq.' + user };
    if (input.action === 'list') {
      const rows = await database('edpvz_ipeye_connections', { ...scope, select: 'id,label', order: 'label,id' });
      const points = await ownedPoints(user, userHeaders);
      return reply({ connections: rows, points });
    }
    if (input.action === 'connect') {
      const token = typeof input.token === 'string' ? input.token.trim() : '';
      const label = typeof input.label === 'string' ? input.label.trim() || 'iPEYE' : 'iPEYE';
      if (!/^[A-Za-z0-9._~-]{16,512}$/.test(token) || label.length > 80) throw new RequestError('Проверьте токен и название.', 400);
      const cameras = await devices(token);
      if (!cameras.length) throw new RequestError('Токен не открыл ни одной камеры.', 422);
      const hmac = await crypto.subtle.importKey('raw', encoder.encode(admin), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
      const fingerprint = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign(
        'HMAC', hmac, encoder.encode('edpvz-ipeye:' + user + ':' + token),
      ))));
      const rows = await database('edpvz_ipeye_connections', { on_conflict: 'user_id,fingerprint' }, 'POST',
        { user_id: user, label, fingerprint, encrypted_key: await cipher(user, token, true) });
      return reply({ id: rows[0].id, count: cameras.length });
    }
    if (!idPattern.test(input.connectionId ?? '')) throw new RequestError('Выберите подключение iPEYE.', 400);
    const connection = { ...scope, id: 'eq.' + input.connectionId };
    if (input.action === 'disconnect') {
      await database('edpvz_ipeye_connections', connection, 'DELETE');
      return reply({ ok: true });
    }
    const [row] = await database('edpvz_ipeye_connections', { ...connection, select: 'encrypted_key' });
    if (!row) throw new RequestError('Подключение не найдено.', 404);
    const cameras = await devices(await cipher(user, row.encrypted_key, false));
    const assignments = { ...scope, connection_id: 'eq.' + input.connectionId };
    if (input.action === 'cameras') {
      const points = await database('edpvz_ipeye_camera_points', { ...assignments, select: 'camera_id,point_id' });
      const selected = new Map(points.map((p: any) => [p.camera_id, p.point_id]));
      return reply({ cameras: cameras.map((d: any) => ({ id: d.id, name: d.name, online: d.online,
        live: !!d.live, archive: !!d.archive, mp4: !!d.mp4, retention: d.retention, point: selected.get(d.id) ?? '' })) });
    }
    const camera = cameras.find((d: any) => d.id === input.cameraId);
    if (!camera) throw new RequestError('Камера недоступна по этому токену.', 404);
    if (input.action === 'assign') {
      const point = typeof input.pointId === 'string' && input.pointId.length <= 120 ? input.pointId : null;
      if (point === null) throw new RequestError('Выберите ПВЗ.', 400);
      if (!point) {
        await database('edpvz_ipeye_camera_points', { ...assignments, camera_id: 'eq.' + camera.id }, 'DELETE');
      } else {
        const owned = await ownedPoints(user, userHeaders, point);
        if (!owned.length) throw new RequestError('ПВЗ недоступен для привязки.', 403);
        await database('edpvz_ipeye_camera_points', { on_conflict: 'user_id,connection_id,camera_id' }, 'POST',
          { user_id: user, connection_id: input.connectionId, camera_id: camera.id, point_id: point });
      }
      return reply({ ok: true });
    }
    if (input.action === 'live') {
      if (!camera.live) throw new RequestError('iPEYE не предоставил ссылку на эфир.', 404);
      return reply({ url: camera.live });
    }
    if (input.action !== 'archive' && input.action !== 'download') throw new RequestError('Действие не поддерживается.', 400);
    const { start, duration } = input;
    if (!Number.isInteger(start) || start < 1 || !Number.isInteger(duration) || duration < 1 ||
      duration > 18000 || start + duration > Math.floor(Date.now() / 1000)) throw new RequestError('Выберите прошедший интервал до пяти часов.', 400);
    if (camera.retention && start < Date.now() / 1000 - camera.retention) throw new RequestError('Этот интервал уже за пределами архива камеры.', 422);
    if (input.action === 'archive') return reply({ url: interval(camera.archive, start, duration) });
    const parts = [];
    for (let offset = 0; offset < duration; offset += 1800) {
      parts.push({ url: interval(camera.mp4, start + offset, Math.min(1800, duration - offset)) });
    }
    return reply({ parts });
  } catch (error) {
    return error instanceof RequestError ? reply({ error: error.message }, error.status)
      : reply({ error: 'Не удалось выполнить запрос iPEYE.' }, 502);
  }
});
