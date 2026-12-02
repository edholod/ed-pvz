import http from 'node:http';
import {randomBytes, timingSafeEqual, createHash} from 'node:crypto';
import {readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {Collector} from './collector.mjs';
import {encodeSession} from './session.mjs';
import {manualInput} from './manual-input.mjs';

const COOKIE = 'ed_wb_admin';
const SESSION_MS = 8 * 3600000;
const root = new URL('./public/', import.meta.url);
function equal(a, b) {
  const left = Buffer.from(String(a)), right = Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}
function cookie(req) {
  return (req.headers.cookie || '').split(';').map(x => x.trim()).find(x => x.startsWith(COOKIE + '='))?.slice(COOKIE.length + 1);
}
export function createServer({collector, adminToken, sessionStorePath, publish = false, secure = true, allowedOrigin = 'https://edholod.github.io'}) {
  if (!adminToken || adminToken.length < 32) throw new Error('ADMIN_TOKEN must contain at least 32 characters');
  const publicOrigins = new Set([allowedOrigin, 'https://edpvz.ru', 'https://www.edpvz.ru']);
  const sessions = new Map();
  const fingerprint=createHash('sha256').update(adminToken).digest('hex');
  const sessionKey=value=>createHash('sha256').update(String(value||'')).digest('hex');
  if(sessionStorePath)try{
    const saved=JSON.parse(readFileSync(sessionStorePath,'utf8'));
    if(saved.fingerprint===fingerprint)for(const [id,until] of saved.sessions||[])
      if(/^[a-f0-9]{64}$/.test(id)&&Number.isFinite(until)&&until>Date.now()&&until<=Date.now()+SESSION_MS)sessions.set(id,until);
  }catch(error){if(error.code!=='ENOENT')console.error('admin_session_restore_failed')}
  function persistSessions(){
    if(!sessionStorePath)return;
    mkdirSync(dirname(sessionStorePath),{recursive:true,mode:0o700});
    writeFileSync(sessionStorePath+'.tmp',JSON.stringify({fingerprint,sessions:[...sessions]}),{mode:0o600});
    renameSync(sessionStorePath+'.tmp',sessionStorePath);
  }
  const sockets = new Set();
  const attempts = new Map();
  let takingScreenshot = false;
  let enteringText = false;
  const authorized = req => {
    const token = sessionKey(cookie(req)), until = sessions.get(token);
    if (!until || until <= Date.now()) { sessions.delete(token); return false; }
    return true;
  };
  const originOK = req => {
    try { return new URL(req.headers.origin).host === req.headers.host; } catch { return false; }
  };
  const closeControl = () => { for (const socket of sockets) socket.destroy(); sockets.clear(); };
  const addressBudget = {day:'',suggest:0,verify:0};
  const budgetPath=sessionStorePath?sessionStorePath+'.address-budget':null;
  if(budgetPath)try{Object.assign(addressBudget,JSON.parse(readFileSync(budgetPath,'utf8')))}catch(e){if(e.code!=='ENOENT')throw e}
  const addressClients = new Map();
  async function addressLookup(req, pathname, send) {
    if (!publicOrigins.has(req.headers.origin)) return send(403,{error:'origin_rejected'});
    const q = new URL(req.url,'http://localhost').searchParams.get('q')?.trim();
    if (!q || q.length<4 || q.length>200) return send(400,{error:'invalid_address'});
    const mode=pathname.endsWith('/suggest')?'suggest':'verify';
    const key=process.env[mode==='suggest'?'YANDEX_SUGGEST_API_KEY':'YANDEX_GEOCODER_API_KEY']?.trim();
    if(!key)return send(503,{error:'address_service_unconfigured'});
    const day=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Moscow'});
    if(addressBudget.day!==day){addressBudget.day=day;addressBudget.suggest=0;addressBudget.verify=0;addressClients.clear()}
    const ip=req.socket.remoteAddress||'unknown', now=Date.now();
    const recent=(addressClients.get(ip)||[]).filter(t=>now-t<60000);
    if(recent.length>=60||addressBudget[mode]>=900)return send(429,{error:'address_limit'});
    recent.push(now);addressClients.set(ip,recent);addressBudget[mode]++;
    if(budgetPath){mkdirSync(dirname(budgetPath),{recursive:true});writeFileSync(budgetPath+'.tmp',JSON.stringify(addressBudget),{mode:0o600});renameSync(budgetPath+'.tmp',budgetPath)}
    const url=new URL(mode==='suggest'?'https://suggest-maps.yandex.ru/v1/suggest':'https://geocode-maps.yandex.ru/1.x/');
    const params=mode==='suggest'?{apikey:key,text:q,lang:'ru_RU',types:'locality,street,house',results:'7',print_address:'1'}:{apikey:key,geocode:q,format:'json',lang:'ru_RU',kind:'house',results:'1'};
    url.search=new URLSearchParams(params).toString();
    try {
      const response=await fetch(url,{headers:{Accept:'application/json'},signal:AbortSignal.timeout(8000)});
      if(!response.ok){const raw=await response.text();const reason= /referer|referrer/i.test(raw)?'referer_restriction':/ip.address|ip restriction|ip not allowed/i.test(raw)?'ip_restriction':/invalid.key|invalid apikey|key not found/i.test(raw)?'invalid_key':/quota|limit exceeded/i.test(raw)?'quota':/subscription|tariff|permission|not activated/i.test(raw)?'permission': 'unknown';console.warn('address_provider_http',mode,response.status,reason,raw.replaceAll(key,'[REDACTED]').replace(/\b[0-9a-f]{8}-[0-9a-f-]{27,}\b/gi,'[REDACTED]').slice(0,300));return send(response.status===429?429:502,{error:'address_provider_unavailable',providerStatus:response.status,reason})}
      const data=await response.json();
      if(mode==='suggest')return send(200,{results:(data.results||[]).map(x=>x.address?.formatted_address||[x.subtitle?.text,x.title?.text].filter(Boolean).join(', ')).filter(Boolean)});
      const obj=data.response?.GeoObjectCollection?.featureMember?.[0]?.GeoObject;
      const meta=obj?.metaDataProperty?.GeocoderMetaData;
      if(meta?.kind!=='house'||meta?.precision!=='exact')return send(422,{error:'address_not_exact'});
      const [lon,lat]=obj.Point.pos.split(' ').map(Number);
      return send(200,{address:meta.text,lat,lon});
    }catch(e){console.warn('address_provider_failure',mode,e.name);return send(502,{error:'address_provider_unavailable'})}
  }
  const server = http.createServer(async (req, res) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'");
    if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    if (publicOrigins.has(req.headers.origin) && req.url?.startsWith('/api/')) {
      res.setHeader('Access-Control-Allow-Origin', req.headers.origin);
      res.setHeader('Vary', 'Origin');
    }
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, {'Content-Type': type + '; charset=utf-8'});
      res.end(type === 'application/json' ? JSON.stringify(body) : body);
    };
    try {
      const pathname = new URL(req.url, 'http://localhost').pathname;
      if (req.method === 'OPTIONS' && pathname.startsWith('/api/')) {
        res.setHeader('Access-Control-Allow-Methods', 'GET'); return send(204, '');
      }
      if (req.method === 'GET' && ['/api/address/suggest','/api/address/verify'].includes(pathname)) return await addressLookup(req,pathname,send);
      if (req.method === 'GET' && pathname === '/healthz') return send(200, {ok: true});
      if (req.method === 'GET' && pathname === '/api/status') {const {disputeInspection, ...publicStatus}=collector.status();return send(200, {...publicStatus, publicationEnabled: publish});}
      if (req.method === 'GET' && pathname === '/api/news') {
        if (!publish) return send(403, {error: 'publication_disabled'});
        return send(collector.feed.items.length ? 200 : 503, {...collector.feed, status: (()=>{const {disputeInspection,...publicStatus}=collector.status();return publicStatus})(), source: 'my-pvz'});
      }
      if (req.method === 'POST' && !originOK(req)) return send(403, {error: 'origin_rejected'});
      if (req.method === 'POST' && pathname === '/admin/login') {
        const key = req.socket.remoteAddress || 'unknown';
        const recent = (attempts.get(key) || []).filter(time => time > Date.now() - 600000);
        if (recent.length >= 12) return send(429, {error: 'too_many_attempts'});
        recent.push(Date.now()); attempts.set(key, recent);
        if (attempts.size > 1000) attempts.clear();
        let body = '';
        for await (const chunk of req) { body += chunk; if (body.length > 4096) return send(413, {error: 'request_too_large'}); }
        if (!equal(new URLSearchParams(body).get('token') || '', adminToken)) return send(401, {error: 'invalid_token'});
        const token = randomBytes(32).toString('hex');
        for (const [id, until] of sessions) if (until <= Date.now()) sessions.delete(id);
        if (sessions.size > 20) sessions.clear();
        sessions.set(sessionKey(token), Date.now() + SESSION_MS);
        persistSessions();
        res.setHeader('Set-Cookie', `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secure ? '; Secure' : ''}`);
        return send(200, {ok: true});
      }
      if (pathname.startsWith('/vnc/')) {
        if (!authorized(req) || collector.controlUntil <= Date.now()) return send(403, {error: 'control_closed'});
        const upstream = http.request({host: '127.0.0.1', port: 6080, path: req.url.slice(4), method: req.method}, response => {
          res.writeHead(response.statusCode, {'Content-Type': response.headers['content-type'] || 'application/octet-stream'});
          response.pipe(res);
        });
        upstream.on('error', () => { if (!res.headersSent) send(502, {error: 'desktop_unavailable'}); else res.destroy(); });
        req.pipe(upstream); return;
      }
      if (pathname === '/admin/status' || pathname === '/admin/screen' || (pathname.startsWith('/admin/') && req.method === 'POST')) {
        if (!authorized(req)) return send(401, {error: 'authentication_required'});
        if (req.method === 'GET' && pathname === '/admin/status') return send(200, collector.status());
        if (req.method === 'POST' && pathname === '/admin/inspect-disputes') {
          if (collector.running || collector.disputeRunning || collector.controlUntil > Date.now()) return send(409, {error:'browser_busy'});
          collector.inspectDisputes({force:true}).catch(()=>{});
          return send(202, {ok:true,state:'queued'});
        }
        if (req.method === 'GET' && pathname === '/admin/screen') {
          if(collector.controlUntil<=Date.now() || !collector.page)return send(409,{error:'control_closed'});
          if(takingScreenshot)return send(429,{error:'screen_busy'});
          takingScreenshot=true;
          try{const bytes=await collector.page.screenshot({type:'jpeg',quality:35,timeout:20000});res.writeHead(200,{'Content-Type':'image/jpeg'});res.end(bytes)}
          finally{takingScreenshot=false}
          return;
        }
        if (req.method === 'POST' && pathname === '/admin/input') {
          if(collector.controlUntil<=Date.now() || !collector.page || collector.running || collector.disputeRunning)return send(409,{error:'control_closed'});
          if(enteringText)return send(409,{error:'input_busy'});
          let body='';for await(const chunk of req){body+=chunk;if(body.length>4096)return send(413,{error:'request_too_large'})}
          let action;try{action=JSON.parse(body)}catch{return send(400,{error:'invalid_action'})}
          enteringText=true;
          try{await manualInput(collector.page,action);return send(200,{ok:true})}
          catch{return send(400,{error:'input_failed'})}
          finally{enteringText=false}
        }
        if (req.method === 'POST' && pathname === '/admin/export-session') {
          if (collector.running || collector.controlUntil > Date.now()) return send(409, {error: 'finish_login_first'});
          if (!['ok','partial'].includes(collector.state) || !collector.context) return send(409, {error: 'sign_in_to_wb_first'});
          const encoded = encodeSession(await collector.context.storageState());
          res.setHeader('Content-Disposition', 'attachment; filename="WB_SESSION.txt"');
          return send(200, encoded, 'text/plain');
        }
        if (req.method === 'POST' && pathname === '/admin/begin') {
          const ok = await collector.beginControl();
          return send(ok ? 200 : 409, {ok, error: ok ? undefined : 'collection_in_progress'});
        }
        if (req.method === 'POST' && pathname === '/admin/finish') {
          closeControl();
          collector.finishControl().catch(() => console.error('collection_failed'));
          return send(202, {ok: true});
        }
        if (req.method === 'POST' && pathname === '/admin/logout') {
          sessions.delete(sessionKey(cookie(req))); persistSessions(); closeControl(); collector.controlUntil = 0;
          res.setHeader('Set-Cookie', `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0${secure ? '; Secure' : ''}`);
          return send(200, {ok: true});
        }
      }
      const assets = {'/': ['index.html', 'text/html'], '/admin': ['index.html', 'text/html'], '/app.js': ['app.js', 'text/javascript'], '/admin/browser': ['browser.html','text/html'], '/browser.js': ['browser.js','text/javascript']};
      if (req.method === 'GET' && assets[pathname]) {
        const [name, type] = assets[pathname]; return send(200, await readFile(new URL(name, root), 'utf8'), type);
      }
      return send(404, {error: 'not_found'});
    } catch { if (!res.headersSent) send(500, {error: 'internal_error'}); else res.destroy(); }
  });
  server.on('upgrade', (req, socket, head) => {
    if (!req.url?.startsWith('/vnc/') || !authorized(req) || !originOK(req) || collector.controlUntil <= Date.now()) {
      socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n'); return;
    }
    const timer = setTimeout(() => socket.destroy(), collector.controlUntil - Date.now());
    sockets.add(socket);
    socket.once('close', () => {clearTimeout(timer); sockets.delete(socket);});
    const headers = {...req.headers, host: '127.0.0.1:6080'};
    delete headers.cookie;
    const upstream = http.request({host: '127.0.0.1', port: 6080, path: req.url.slice(4), headers});
    upstream.on('upgrade', (response, remote, remoteHead) => {
      socket.write(`HTTP/1.1 ${response.statusCode} Switching Protocols\r\n`);
      for (const [key, value] of Object.entries(response.headers)) socket.write(`${key}: ${value}\r\n`);
      socket.write('\r\n');
      if (remoteHead.length) socket.write(remoteHead);
      if (head.length) remote.write(head);
      remote.on('error', () => socket.destroy()); socket.on('error', () => remote.destroy());
      socket.on('close', () => remote.destroy());
      socket.pipe(remote).pipe(socket);
    });
    upstream.on('error', () => socket.destroy());
    upstream.on('response', () => socket.destroy());
    upstream.end();
  });
  server.on('close', closeControl);
  return server;
}

async function main() {
  const adminToken = process.env.ADMIN_TOKEN;
  if (!adminToken || adminToken.length < 32) throw new Error('ADMIN_TOKEN is required (minimum 32 characters)');
  const collector = new Collector(process.env.DATA_DIR || '/var/lib/ed-pvz', {
    intervalMs: Math.max(300, Number(process.env.POLL_SECONDS) || 900) * 1000,
  });
  const server = createServer({collector, adminToken, sessionStorePath:(process.env.DATA_DIR||'/var/lib/ed-pvz')+'/admin-sessions.json', publish: process.env.PUBLISH_APPROVED === 'true'});
  server.listen(Number(process.env.PORT) || 3000, '0.0.0.0');
  collector.start({paused: process.env.START_PAUSED === 'true'}).catch(() => { collector.state = 'browser_failed'; console.error('browser_start_failed'); });
  let stopping = false;
  for (const signal of ['SIGTERM','SIGINT']) process.on(signal, async () => {
    if (stopping) return;
    stopping = true;
    const timeout = setTimeout(() => process.exit(1), 15000);
    timeout.unref();
    server.close();
    try { await collector.close(); process.exit(0); }
    catch { process.exit(1); }
  });
}
if (process.argv[1] === fileURLToPath(import.meta.url)) main().catch(() => {console.error('startup_failed'); process.exit(1);});

