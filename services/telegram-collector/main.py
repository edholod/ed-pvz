import os, asyncio, time, re, json, secrets, html, logging
from datetime import datetime, timedelta, timezone
from fastapi import FastAPI, Request, HTTPException
from fastapi.responses import HTMLResponse, JSONResponse, Response, StreamingResponse
from telethon import TelegramClient
from telethon.sessions import StringSession
from telethon.tl.types import User, Channel, InputDocumentFileLocation, PhotoSize, PhotoSizeProgressive
from telethon.tl.functions.channels import GetForumTopicsRequest
from telethon.errors import RPCError, SessionPasswordNeededError, PhoneCodeInvalidError, PhoneCodeExpiredError
import httpx

logger=logging.getLogger('edpvz.collector')
logger.setLevel(logging.INFO)
app=FastAPI(docs_url=None,redoc_url=None,openapi_url=None)
CHANNELS=['pvz_zamena','mskpodmena','marketplacepvz','whitelistpvz','zamena_vPVZ','OZONpvzArh','rabotapvz','pvz889','OnlinePvz','rabotapvzoff','pvzrabota','pvzzamena','Rabota_Zamena_PVZ','spbpvz','rabota_v_pvz','tochka_pvz','wildberries_ozone_help','pvzworks','rabotapvz39']
# Message links supplied by the portal owner. These are message IDs, not necessarily topic IDs.
SEED_MESSAGES={
    'spbpvz':[6,9,244893,12,51998,71036,361577],
    'pvz_zamena':[8984,6854,911,5626,912,910,546],
    'Rabota_Zamena_PVZ':[265771,265773],
    'marketplacepvz':[77922,99104,99101,99107,99102,99105,99109,99108,99113,99112],
}
API_ID=int(os.getenv('TELEGRAM_API_ID','0'))
API_HASH=os.getenv('TELEGRAM_API_HASH','')
ADMIN_TOKEN=os.getenv('COLLECTOR_ADMIN_TOKEN','')
SESSION=os.getenv('TELEGRAM_SESSION','')
SUPABASE_URL=os.getenv('SUPABASE_URL','').rstrip('/')
INGEST_TOKEN=os.getenv('COLLECTOR_INGEST_TOKEN','')
ANON_KEY=os.getenv('SUPABASE_ANON_KEY','')
DB_HEADERS={'apikey':ANON_KEY,'authorization':'Bearer '+ANON_KEY,'content-type':'application/json'}
client=None
phone_hash=None
last_run=0
state={'authorized':False,'count':0,'channels':{},'last_sync':None,'error':None}

def authorize(request):
    supplied=request.headers.get('x-admin-token','')
    if not ADMIN_TOKEN or not secrets.compare_digest(supplied,ADMIN_TOKEN):
        raise HTTPException(403,'Access denied')

async def get_client():
    global client
    if not API_ID or not API_HASH: raise RuntimeError('Telegram API credentials missing in Render')
    if client is None:
        client=TelegramClient(StringSession(SESSION),API_ID,API_HASH,device_model='Ed PVZ Collector',app_version='1.0',auto_reconnect=True)
        await asyncio.wait_for(client.connect(),timeout=25)
    return client

@app.get('/health')
async def health():
    return {'ok':True,'configured':bool(API_ID and API_HASH),'authorized':state['authorized'],'last_sync':state['last_sync'],'count':state['count'],'channels':state['channels'],'error':state['error']}

WALL_GROUP = 'baraholkapvz'
WALL_AD = re.compile(
    r'прода[мюе]|куплю|покупк|продаж|сдам|сда[её]тся|аренд|'
    r'уступлю|переуступ|цена\s*[:—-]|отдам|обменяю',
    re.IGNORECASE,
)
wall_lock = asyncio.Lock()
wall_cache = None
wall_cache_until = 0


async def read_wall_ads(telegram):
    entity = await telegram.get_entity(WALL_GROUP)
    if (not isinstance(entity, Channel) or not entity.megagroup
            or (entity.username or '').lower() != WALL_GROUP
            or getattr(entity, 'noforwards', False)):
        raise ValueError('Public group history is unavailable')

    cutoff = datetime.now(timezone.utc) - timedelta(days=14)
    items = []
    async for message in telegram.iter_messages(entity, limit=200):
        if not message.date:
            continue
        if message.date < cutoff:
            break
        if getattr(message, 'noforwards', False):
            continue
        reply = getattr(message, 'reply_to', None)
        if reply and (not getattr(reply, 'forum_topic', False) or getattr(reply, 'reply_to_top_id', None)):
            continue
        body = (message.message or '').strip()
        if len(body) < 30 or not WALL_AD.search(body):
            continue
        items.append({
            'id': message.id,
            'date': message.date.isoformat(),
            'content': body[:4000],
            'video': bool(message.video or message.video_note),
        })
    return items


@app.get('/wall/baraholkapvz')
async def wall_ads():
    global wall_cache, wall_cache_until
    async with wall_lock:
        if time.monotonic() < wall_cache_until:
            if wall_cache is not None:
                return wall_cache
            raise HTTPException(503, 'Group history temporarily unavailable')

        try:
            telegram = client
            if telegram is None or not await asyncio.wait_for(telegram.is_user_authorized(), timeout=6):
                raise ValueError('Telegram account is not authorized')
            items = await asyncio.wait_for(read_wall_ads(telegram), timeout=28)
        except Exception as error:
            logger.warning('Wall group %s: %s', WALL_GROUP, type(error).__name__)
            wall_cache = None
            wall_cache_until = time.monotonic() + 30
            raise HTTPException(503, 'Group history temporarily unavailable') from error

        wall_cache = {'items': items}
        wall_cache_until = time.monotonic() + 300
        return wall_cache


# Only public broadcasts configured on the wall can use the media relay.
WALL_VIDEO_CHANNELS = frozenset({
    'learningwbpoint', 'pvzhelp', 'podslushano_pvz', 'wb_week', 'b_retail',
    'mplace', 'bespwb', 'vsedlyamp', 'seo_for_wb', 'tovarzaotzi',
    'pvzjestka', 'wb_russia', 'pvzcase', 'wbsmex', 'apvzozonlearning',
    'ruminblog', 'monopolizator', 'academyecom', 'magnitmarket_seller',
    'avitolog_gorbachev', 'finds_lamoda', 'aliexpressofficial_channel', 'russian_ecom',
})
WALL_VIDEO_CHUNK = 256 * 1024
WALL_VIDEO_LIMIT = 128 * 1024 * 1024
wall_video_slots = asyncio.Semaphore(4)


def video_range(value, size):
    if value is None:
        return 0, size - 1
    match = re.fullmatch(r'bytes=([0-9]{0,20})-([0-9]{0,20})', value.strip(), re.I)
    if not match or not any(match.groups()):
        return None
    first, last = match.groups()
    if not first:
        suffix = int(last)
        return (max(0, size - suffix), size - 1) if suffix else None
    start = int(first)
    end = min(int(last), size - 1) if last else size - 1
    return (start, end) if start <= end else None


async def wall_video_document(telegram, channel, post_id):
    entity = await telegram.get_entity(channel)
    if (not isinstance(entity, Channel) or not entity.broadcast
            or (entity.username or '').lower() != channel or entity.noforwards):
        return None
    message = await telegram.get_messages(entity, ids=post_id)
    if not message or getattr(message, 'noforwards', False):
        return None
    return message.video or message.video_note


async def stream_video(telegram, document, start, end):
    remaining = end - start + 1
    chunk_size = WALL_VIDEO_CHUNK
    # Request aligned offsets and trim the first and last chunks to the HTTP range.
    aligned = start - start % chunk_size
    skip = start - aligned
    chunks = telegram.iter_download(
        document, offset=aligned, request_size=chunk_size, file_size=document.size,
    )
    try:
        while remaining:
            async with wall_video_slots:
                chunk = await asyncio.wait_for(anext(chunks), timeout=20)
            data = bytes(chunk[skip:skip + remaining])
            if not data:
                break
            yield data
            remaining -= len(data)
            skip = 0
    except StopAsyncIteration:
        return
    finally:
        await chunks.close()


async def get_wall_video(channel, post_id):
    channel = channel.lower()
    if channel not in WALL_VIDEO_CHANNELS or not 1 <= post_id <= 2_147_483_647:
        raise HTTPException(404, 'Video unavailable')
    telegram = client
    if telegram is None or not telegram.is_connected():
        raise HTTPException(503, 'Telegram temporarily unavailable')
    try:
        async with asyncio.timeout(12):
            async with wall_video_slots:
                document = await wall_video_document(telegram, channel, post_id)
    except (ValueError, RPCError):
        raise HTTPException(404, 'Video unavailable') from None
    except (OSError, TimeoutError):
        raise HTTPException(503, 'Telegram temporarily unavailable') from None
    if (not document or document.mime_type not in {'video/mp4', 'video/webm'}
            or document.size <= 0):
        raise HTTPException(404, 'Video unavailable')
    return telegram, document


@app.get('/wall/poster/{channel}/{post_id}')
async def wall_poster(channel: str, post_id: int):
    telegram, document = await get_wall_video(channel, post_id)
    sizes = [size for size in document.thumbs or []
             if isinstance(size, (PhotoSize, PhotoSizeProgressive))]
    if not sizes:
        raise HTTPException(404, 'Poster unavailable')
    thumbnail = max(sizes, key=lambda size: size.w * size.h)
    byte_size = thumbnail.size if isinstance(thumbnail, PhotoSize) else max(thumbnail.sizes, default=0)
    if not 0 < byte_size <= 1024 * 1024:
        raise HTTPException(404, 'Poster unavailable')
    location = InputDocumentFileLocation(
        id=document.id, access_hash=document.access_hash,
        file_reference=document.file_reference, thumb_size=thumbnail.type,
    )
    try:
        async with asyncio.timeout(12):
            async with wall_video_slots:
                data = await telegram.download_file(
                    location, file=bytes, dc_id=document.dc_id, file_size=byte_size,
                )
    except (RPCError, OSError, TimeoutError):
        raise HTTPException(503, 'Poster temporarily unavailable') from None
    if not data or not data.startswith(b'\xff\xd8'):
        raise HTTPException(404, 'Poster unavailable')
    return Response(data, media_type='image/jpeg',
                    headers={'Cache-Control': 'public, max-age=3600'})


@app.api_route('/wall/video/{channel}/{post_id}', methods=['GET', 'HEAD'])
async def wall_video(channel: str, post_id: int, request: Request):
    telegram, document = await get_wall_video(channel, post_id)
    size = document.size
    if size > WALL_VIDEO_LIMIT:
        raise HTTPException(404, 'Video unavailable')
    range_header = request.headers.get('range')
    interval = video_range(range_header, size)
    headers = {'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store'}
    if interval is None:
        headers['Content-Range'] = f'bytes */{size}'
        return Response(status_code=416, headers=headers)
    start, end = interval
    headers['Content-Length'] = str(end - start + 1)
    if range_header is not None:
        headers['Content-Range'] = f'bytes {start}-{end}/{size}'
    code = 206 if range_header is not None else 200
    if request.method == 'HEAD':
        return Response(status_code=code, headers=headers, media_type=document.mime_type)
    return StreamingResponse(
        stream_video(telegram, document, start, end), status_code=code,
        headers=headers, media_type=document.mime_type,
    )


@app.post('/admin/send-code')
async def send_code(request:Request):
    authorize(request)
    data=await request.json()
    phone=str(data.get('phone','')).strip()
    if not re.fullmatch(r'\+\d{9,15}',phone):raise HTTPException(400,'Phone must be international format')
    c=await get_client()
    if await c.is_user_authorized():return {'authorized':True}
    global phone_hash
    result=await c.send_code_request(phone)
    phone_hash=(phone,result.phone_code_hash)
    return {'sent':True,'message':'Enter the code in this protected form. Never send it to ChatGPT.'}

@app.post('/admin/sign-in')
async def sign_in(request:Request):
    authorize(request)
    data=await request.json()
    if not phone_hash:raise HTTPException(400,'Request a code first')
    c=await get_client()
    try:
        await c.sign_in(phone=phone_hash[0],code=str(data.get('code','')).strip(),phone_code_hash=phone_hash[1])
    except SessionPasswordNeededError:
        return {'password_required':True}
    except (PhoneCodeInvalidError,PhoneCodeExpiredError) as e:
        raise HTTPException(400,str(e))
    await persist_session(c)
    return {'authorized':True,'session_saved':True}

@app.post('/admin/password')
async def password(request:Request):
    authorize(request)
    c=await get_client()
    data=await request.json()
    await c.sign_in(password=str(data.get('password','')))
    await persist_session(c)
    return {'authorized':True,'session_saved':True}

@app.post('/admin/sync')
async def sync_now(request:Request):
    authorize(request)
    return await collect()

@app.get('/admin',response_class=HTMLResponse)
async def admin_page():
    return HTMLResponse("""<!doctype html><html lang="ru"><meta name="viewport" content="width=device-width,initial-scale=1"><meta charset="utf-8"><title>Ed PVZ — Telegram</title><style>body{font:16px system-ui;max-width:520px;margin:24px auto;padding:18px;background:#faf7fb;color:#29222d}input,button{font:inherit;padding:13px;width:100%;box-sizing:border-box;margin:8px 0;border-radius:10px;border:1px solid #b9a4b8}button{background:#85316f;color:white}pre{white-space:pre-wrap;overflow-wrap:anywhere}p{line-height:1.5}</style><h2>Ed PVZ — Telegram</h2><p>Защищённая авторизация второго аккаунта. Не отправляйте коды, пароль или строку сессии в чат. Все действия выполняются на этом сайте.</p><input id="token" type="password" placeholder="COLLECTOR_ADMIN_TOKEN"><input id="phone" placeholder="+79991234567"><button onclick="send()">Получить код Telegram</button><input id="code" placeholder="Код из Telegram"><button onclick="signin()">Войти по коду</button><input id="pass" type="password" placeholder="Облачный пароль (если нужен)"><button onclick="password()">Подтвердить пароль</button><button onclick="sync()">Проверить сбор сообщений</button><pre id="out"></pre><script>async function call(path,data){try{const r=await fetch(path,{method:'POST',headers:{'content-type':'application/json','x-admin-token':document.getElementById('token').value},body:JSON.stringify(data)});const v=await r.json();document.getElementById('out').textContent=JSON.stringify(v,null,2);if(v.session_saved)document.getElementById('out').textContent='Авторизация успешна. Сессия защищённо сохранена в базе и будет восстановлена после перезапуска.'}catch(e){document.getElementById('out').textContent=String(e)}}function send(){call('/admin/send-code',{phone:document.getElementById('phone').value})}function signin(){call('/admin/sign-in',{code:document.getElementById('code').value})}function password(){call('/admin/password',{password:document.getElementById('pass').value})}function sync(){call('/admin/sync',{})}</script></html>""")

async def rpc(name,payload):
    async with httpx.AsyncClient(timeout=35) as h:
        r=await h.post(SUPABASE_URL+'/rest/v1/rpc/'+name,headers=DB_HEADERS,json=payload)
        r.raise_for_status()
        return r.json()

async def persist_session(c):
    if not (SUPABASE_URL and ANON_KEY and INGEST_TOKEN):raise RuntimeError('Database session store not configured')
    await rpc('edpvz_telegram_ingest',{'p_token':INGEST_TOKEN,'p_items':[],'p_session':c.session.save()})

async def restore_session():
    global client
    if not (SUPABASE_URL and ANON_KEY and INGEST_TOKEN):return False
    saved=await rpc('edpvz_telegram_session',{'p_token':INGEST_TOKEN})
    if not saved:return False
    if client is not None:await client.disconnect()
    client=TelegramClient(StringSession(saved),API_ID,API_HASH,device_model='Ed PVZ Collector',app_version='1.0',auto_reconnect=True)
    await asyncio.wait_for(client.connect(),timeout=25)
    return await asyncio.wait_for(client.is_user_authorized(),timeout=15)

async def collect():
    global last_run
    if time.time()-last_run<240:return {'cached':True,**state}
    c=await get_client()
    logger.info('Telegram connection established; checking authorization')
    if not await asyncio.wait_for(c.is_user_authorized(),timeout=20):
        state['authorized']=False
        state['error']='Telegram account authorization required'
        logger.warning('Telegram collector: account authorization required')
        return {'authorized':False,'message':'Account authorization required'}
    state['authorized']=True
    state['error']=None
    items=[]
    statuses={}
    for name in CHANNELS:
        source_items=[]
        try:
            logger.info('Telegram checking source %s',name)
            entity=await asyncio.wait_for(c.get_entity(name),timeout=20)
            count=0
            topics=[]
            if isinstance(entity,Channel) and getattr(entity,'forum',False):
                try:
                    offset_date=None
                    offset_id=0
                    offset_topic=0
                    for _ in range(10):
                        page=await c(GetForumTopicsRequest(channel=entity,offset_date=offset_date,offset_id=offset_id,offset_topic=offset_topic,limit=100,q=''))
                        batch=list(getattr(page,'topics',[]) or [])
                        if not batch:break
                        topics.extend(t.id for t in batch if getattr(t,'id',None))
                        if len(batch)<100:break
                        tail=batch[-1]
                        offset_topic=tail.id
                        offset_id=getattr(tail,'top_message',0)
                        offset_date=getattr(tail,'date',None)
                except Exception as topic_error:
                    statuses[name]={'ok':False,'error':'ForumTopics:'+type(topic_error).__name__}
            # Resolve supplied message links to their actual topic roots.
            seed_messages=SEED_MESSAGES.get(name,[])
            seed_topics=[]
            if seed_messages:
                try:
                    samples=await c.get_messages(entity,ids=seed_messages)
                    for sample in samples:
                        if sample is None:continue
                        reply=getattr(sample,'reply_to',None)
                        root=getattr(reply,'reply_to_top_id',None) or getattr(reply,'reply_to_msg_id',None)
                        if root:seed_topics.append(root)
                        elif isinstance(entity,Channel) and getattr(entity,'forum',False):
                            # A supplied link may itself point at a topic starter.
                            seed_topics.append(sample.id)
                except Exception as seed_error:
                    statuses[name]={'ok':False,'error':'SeedResolve:'+type(seed_error).__name__}
            topics=list(dict.fromkeys(topics+seed_topics))
            seen=set()
            async def history():
                async for message in c.iter_messages(entity,limit=150):
                    yield message
                for topic in topics:
                    try:
                        async for message in c.iter_messages(entity,reply_to=topic,limit=50):
                            yield message
                    except Exception:
                        continue
            async for msg in history():
                if msg.id in seen:continue
                seen.add(msg.id)
                text=(msg.message or '').strip()
                if len(text)<12:continue
                if not re.search(r'пвз|пункт выдачи|смен|замен|подмен|работ|сотрудник|ваканси|wb|ozon|вб|озон',text,re.I):continue
                sender=await msg.get_sender()
                author={}
                if isinstance(sender,User) and not sender.bot:
                    display=' '.join(filter(None,[sender.first_name,sender.last_name])).strip()
                    author={'author_id':sender.id,'author_username':sender.username,'author_name':display or sender.username or 'Пользователь Telegram','author_url':('https://t.me/'+sender.username if sender.username else 'tg://user?id='+str(sender.id))}
                topic_id=getattr(getattr(msg,'reply_to',None),'reply_to_top_id',None) or getattr(getattr(msg,'reply_to',None),'reply_to_msg_id',None)
                # Forum messages have unique message IDs; preserve the topic in the deep link.
                link=f'https://t.me/{name}/{msg.id}' + (f'?thread={topic_id}' if topic_id else '')
                source_items.append({'id':f'tg:{name}:{msg.id}','source':name,'url':link,'text':text[:2400],'published_at':msg.date.isoformat() if msg.date else None,'marketplaces':(['wb'] if re.search(r'wb|вб|wildberries|вайлдбер',text,re.I) else [])+(['ozon'] if re.search(r'ozon|озон',text,re.I) else []),'kind':'resume' if re.search(r'ищу работу|ищу смен|выйду на замен|ищу подработ',text,re.I) else 'vacancy',**author})
                count+=1
            statuses[name]={'ok':True,'posts':count,'topics':len(topics),'seed_links':len(seed_messages)}
            if source_items and SUPABASE_URL and INGEST_TOKEN and ANON_KEY:
                try:
                    await rpc('edpvz_telegram_ingest',{'p_token':INGEST_TOKEN,'p_items':source_items})
                    logger.info('Saved %d posts from %s',len(source_items),name)
                except Exception as save_error:
                    statuses[name]['save_error']=type(save_error).__name__
                    logger.warning('Save failed for %s: %s',name,type(save_error).__name__)
            items.extend(source_items)
            state.update({'count':len(items),'channels':dict(statuses),'last_sync':datetime.now(timezone.utc).isoformat()})
        except Exception as e:
            statuses[name]={'ok':False,'error':type(e).__name__}
            logger.warning('Telegram source %s failed: %s',name,type(e).__name__)
    # Every source is isolated: a missing/private forum cannot interrupt other groups.
    # Telethon iter_messages on a forum supergroup returns messages from its topics
    # as part of the channel history; topic links are preserved when available.
    items.sort(key=lambda x:x['published_at'] or '',reverse=True)
    state.update({'count':len(items),'channels':statuses,'last_sync':datetime.now(timezone.utc).isoformat(),'error':None})
    logger.info('Telegram collection: posts=%d successful_sources=%d/%d',len(items),sum(bool(v.get('ok')) for v in statuses.values()),len(CHANNELS))
    # Each source is persisted independently, so later Telegram failures do not lose earlier results.
    last_run=time.time()
    return {'authorized':True,**state}

@app.on_event('startup')
async def start():
    async def loop():
        while True:
            try:
                logger.info('Telegram collector cycle starting; api_configured=%s stored_session_configured=%s',bool(API_ID and API_HASH),bool(SESSION))
                if client is None:
                    if not SESSION:
                        restored=await asyncio.wait_for(restore_session(),timeout=40)
                        if not restored:
                            state['error']='Stored Telegram session missing or unauthorized'
                            logger.warning('Stored Telegram session missing or unauthorized')
                    else:
                        await get_client()
                await asyncio.wait_for(collect(),timeout=240)
            except Exception as e:
                state['error']=type(e).__name__+': '+str(e)[:100]
                logger.exception('Telegram collector cycle failed')
                if client is not None:
                    try:
                        await client.disconnect()
                    except Exception:pass
                    globals()['client']=None
            await asyncio.sleep(300)
    asyncio.create_task(loop())

@app.get('/avito/status')
async def avito_status():
    """Server-only credential check; never exposes OAuth secrets or tokens."""
    configured=bool(os.getenv('AVITO_CLIENT_ID') and os.getenv('AVITO_CLIENT_SECRET'))
    if not configured:
        return {'connected':False,'items':[],'reason':'avito_credentials_not_configured','integration_version':2}
    try:
        async with httpx.AsyncClient(timeout=18) as h:
            response=await h.post('https://api.avito.ru/token/',data={
                'grant_type':'client_credentials',
                'client_id':os.getenv('AVITO_CLIENT_ID'),
                'client_secret':os.getenv('AVITO_CLIENT_SECRET')})
        if response.status_code!=200:
            return {'connected':False,'items':[],'reason':'avito_oauth_failed','upstream_status':response.status_code}
        token=response.json().get('access_token')
        if not token:
            return {'connected':False,'items':[],'reason':'avito_token_missing'}
        return {'connected':True,'items':[],'reason':'avito_oauth_ok_vacancy_search_not_verified'}
    except Exception as exc:
        return {'connected':False,'items':[],'reason':'avito_oauth_unreachable','error_type':type(exc).__name__}

# Archive processing is authenticated independently of the Telegram collector.
from archive_worker import router as archive_router
from fastapi.middleware.cors import CORSMiddleware
app.add_middleware(CORSMiddleware, allow_origins=['https://edpvz.ru'], allow_methods=['GET','POST','OPTIONS'], allow_headers=['authorization','apikey','content-type','range'], expose_headers=['Content-Disposition','Content-Length','Content-Range','Accept-Ranges'])
app.include_router(archive_router)
