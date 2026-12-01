"""Read-only camera discovery for HTTPS Devline cloud endpoints."""
import asyncio
import base64
import hashlib
import ipaddress
import json
import re
import socket
import secrets
import time
from datetime import datetime
from urllib.parse import urlencode, urljoin, urlsplit

import httpx
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, SecretStr
from starlette.responses import Response, StreamingResponse

from archive_worker import BASE, SIGNING_KEY, auth

router = APIRouter(prefix="/archive/jobs")
MAX_LIST_BYTES = 1024 * 1024


class Connection(BaseModel):
    address: str
    login: str
    password: SecretStr


def cloud_endpoint(address):
    try:
        url = urlsplit(address)
        host = url.hostname or ""
        port = url.port or 443
    except ValueError:
        raise HTTPException(400, "Некорректный адрес сервера Линия.") from None
    if (url.scheme != "https" or not re.fullmatch(r"[a-z0-9.-]{1,253}", host)
            or not host.endswith((".devline.tv", ".devline.ru"))
            or url.username is not None or url.password is not None
            or url.path not in ("", "/") or url.query or url.fragment):
        raise HTTPException(400, "Импорт доступен для HTTPS-адресов облака Линия.")
    return host, port


async def public_ip(host, port):
    answers = await asyncio.wait_for(asyncio.get_running_loop().getaddrinfo(
        host, port, type=socket.SOCK_STREAM), 5)
    ips = {ipaddress.ip_address(row[4][0]) for row in answers}
    if not ips or any(not ip.is_global or ip.is_multicast or ip.is_reserved
                      or (ip.version == 6 and (ip.ipv4_mapped or ip.sixtofour or ip.teredo))
                      for ip in ips):
        raise HTTPException(400, "Адрес облака Линия не разрешился в публичный IP.")
    return str(sorted(ips, key=lambda ip: (ip.version, int(ip)))[0])


class PinnedTransport(httpx.AsyncHTTPTransport):
    def __init__(self, host, ip):
        super().__init__(trust_env=False)
        self.host = host
        self.ip = ip

    async def handle_async_request(self, request):
        if request.url.host != self.host:
            raise httpx.TransportError("Unexpected Devline host")
        return await super().handle_async_request(httpx.Request(
            request.method, request.url.copy_with(host=self.ip),
            headers=request.headers, stream=request.stream,
            extensions={**request.extensions, "sni_hostname": self.host},
        ))


async def list_cameras(host, port, login, password, transport, include_media=False):
    async with httpx.AsyncClient(transport=transport, follow_redirects=False, trust_env=False,
                                 timeout=6, auth=httpx.DigestAuth(login, password)) as client:
        async with client.stream("GET", f"https://{host}:{port}/cameras",
                                 headers={"Accept": "application/json"}) as response:
            if response.status_code in (401, 403):
                raise HTTPException(422, "Линия отклонила логин, пароль или права на просмотр.")
            if response.status_code != 200:
                raise HTTPException(502, "Линия не вернула список камер.")
            data = bytearray()
            async for chunk in response.aiter_bytes(chunk_size=16384):
                data.extend(chunk)
                if len(data) > MAX_LIST_BYTES:
                    raise HTTPException(502, "Ответ Линии слишком большой.")
    cameras = json.loads(data)
    if not isinstance(cameras, list) or len(cameras) > 1024 or any(
        not isinstance(camera, dict) or not isinstance(camera.get("name"), str)
        for camera in cameras
    ):
        raise HTTPException(502, "Линия вернула неизвестный формат списка камер.")
    result = []
    for camera in cameras:
        entry = {"name": camera["name"][:200]}
        if include_media:
            path = camera.get("streaming-uri")
            if not isinstance(path, str) or "?" in path:
                continue
            try:
                entry["stream"] = media_path(host, port, "/cameras", path).rstrip("/")
            except ValueError:
                continue
        result.append(entry)
    return result


async def connection_body(request):
    data = await request.body()
    if len(data) > 4096:
        raise HTTPException(413, "Слишком длинные данные подключения.")
    return data


def parse_connection(data):
    try:
        connection = Connection.model_validate_json(data)
    except ValueError:
        raise HTTPException(400, "Проверь данные подключения.") from None
    password = connection.password.get_secret_value()
    if not connection.login or len(connection.login) > 200 or len(password) > 512:
        raise HTTPException(400, "Проверь логин и пароль.")
    return connection


def connection_cipher():
    if not SIGNING_KEY:
        raise HTTPException(503, "Хранилище подключения Линия временно недоступно.")
    return AESGCM(hashlib.sha256(("edpvz-line-credentials:" + SIGNING_KEY).encode()).digest())


CONNECTION_NAMESPACE = "surveillance_line_credentials"


async def saved_connection(user, headers, connection=None):
    url = BASE + "/rest/v1/edpvz_user_data"
    owner = ("line:" + user).encode()
    async with httpx.AsyncClient(timeout=12) as client:
        if connection is not None:
            nonce = secrets.token_bytes(12)
            clear = json.dumps({
                "address": connection.address, "login": connection.login,
                "password": connection.password.get_secret_value(),
            }).encode()
            encrypted = base64.urlsafe_b64encode(nonce + connection_cipher().encrypt(nonce, clear, owner)).decode()
            response = await client.post(url, params={"on_conflict": "user_id,namespace"},
                                         headers={**headers, "Prefer": "resolution=merge-duplicates,return=minimal"},
                                         json={"user_id": user, "namespace": CONNECTION_NAMESPACE,
                                               "payload": {"encrypted": encrypted}})
            if response.status_code not in (200, 201, 204):
                raise HTTPException(502, "Не удалось сохранить подключение Линия.")
            return connection
        response = await client.get(url, headers=headers, params={
            "user_id": "eq." + user, "namespace": "eq." + CONNECTION_NAMESPACE, "select": "payload",
        })
    if response.status_code != 200:
        raise HTTPException(502, "Не удалось загрузить подключение Линия.")
    rows = response.json()
    if not rows:
        raise HTTPException(404, "Подключение Линия ещё не сохранено.")
    try:
        packed = base64.urlsafe_b64decode(rows[0]["payload"]["encrypted"])
        clear = connection_cipher().decrypt(packed[:12], packed[12:], owner)
        return parse_connection(clear)
    except HTTPException:
        raise
    except Exception:
        raise HTTPException(409, "Введи логин и пароль от Линии заново.") from None


@router.post("/line-cameras")
async def discover(request: Request):
    user, headers = await auth(request)
    connection = parse_connection(await connection_body(request))
    password = connection.password.get_secret_value()
    host, port = cloud_endpoint(connection.address)
    try:
        ip = await public_ip(host, port)
        cameras = await asyncio.wait_for(list_cameras(host, port, connection.login, password,
                                                      PinnedTransport(host, ip)), 12)
    except (TimeoutError, OSError, httpx.HTTPError, ValueError):
        raise HTTPException(502, "Не удалось получить ответ от сервера Линия. Проверь HTTPS-адрес и порт.") from None
    if cameras:
        await saved_connection(user, headers, connection)
    return {"cameras": cameras}


def media_path(host, port, current, supplied):
    if not supplied or re.search(r'[\x00-\x20\\%"<>]', supplied.split("?", 1)[0]):
        raise ValueError("Invalid media path")
    url = urlsplit(urljoin(f"https://{host}:{port}{current}", supplied))
    if (url.scheme != "https" or url.hostname != host or (url.port or 443) != port
            or url.username or url.password or url.fragment or not url.path.startswith("/cameras/")):
        raise ValueError("Unexpected media location")
    return url.path + ("?" + url.query if url.query else "")


MEDIA_SESSIONS = {}
SESSION_LIFETIME = 20 * 60


def at_session_limit(user):
    return len(MEDIA_SESSIONS) >= 64 or sum(state["user"] == user for state in MEDIA_SESSIONS.values()) >= 4


@router.post("/line-session")
async def open_media_session(request: Request):
    user, headers = await auth(request)
    data = await connection_body(request)
    try:
        payload = json.loads(data)
    except ValueError:
        raise HTTPException(400, "Проверь данные подключения.") from None
    resume = isinstance(payload, dict) and payload.get("resume") is True
    connection = await saved_connection(user, headers) if resume else parse_connection(data)
    if resume and payload.get("address") and payload["address"] != connection.address:
        raise HTTPException(404, "Для этого адреса подключение Линия ещё не сохранено.")
    password = connection.password.get_secret_value()
    now = time.monotonic()
    for token, state in list(MEDIA_SESSIONS.items()):
        if state["expires"] <= now:
            del MEDIA_SESSIONS[token]
    if at_session_limit(user):
        raise HTTPException(429, "Слишком много открытых сеансов просмотра. Попробуй позже.")
    host, port = cloud_endpoint(connection.address)
    try:
        ip = await public_ip(host, port)
        cameras = await asyncio.wait_for(list_cameras(host, port, connection.login, password,
                                                      PinnedTransport(host, ip), include_media=True), 12)
    except (TimeoutError, OSError, httpx.HTTPError, ValueError):
        raise HTTPException(502, "Не удалось открыть сервер Линия.") from None
    if not cameras:
        raise HTTPException(422, "Линия не предоставила камеры с поддерживаемыми видеопотоками.")
    if at_session_limit(user):
        raise HTTPException(429, "Слишком много открытых сеансов просмотра. Попробуй позже.")
    if not resume:
        await saved_connection(user, headers, connection)
    if at_session_limit(user):
        raise HTTPException(429, "Слишком много открытых сеансов просмотра. Попробуй позже.")
    token = secrets.token_urlsafe(32)
    MEDIA_SESSIONS[token] = {"user": user, "expires": time.monotonic() + SESSION_LIFETIME,
                             "host": host, "port": port, "ip": ip, "login": connection.login,
                             "password": password, "cameras": cameras}
    return Response(json.dumps({"token": token, "address": connection.address,
                               "cameras": [{"name": c["name"]} for c in cameras]}),
                    media_type="application/json", headers={"Cache-Control": "no-store"})


@router.post("/line-session/close")
async def close_media_session(request: Request):
    MEDIA_SESSIONS.pop(request.headers.get("authorization", "").removeprefix("Bearer "), None)
    return Response(status_code=204)


def active_media_session(request):
    token = request.headers.get("authorization", "").removeprefix("Bearer ")
    state = MEDIA_SESSIONS.get(token)
    if not state or state["expires"] <= time.monotonic():
        MEDIA_SESSIONS.pop(token, None)
        raise HTTPException(401, "Сеанс камеры истёк. Подключись к Линии снова.")
    return state


def archive_path(state, camera_id, start_value, seconds_value):
    if not 0 <= camera_id < len(state["cameras"]):
        raise HTTPException(404, "Камера не найдена.")
    try:
        start = datetime.fromisoformat(start_value)
        seconds = int(seconds_value)
        if start.tzinfo is None or seconds < 1 or start.timestamp() + seconds > time.time():
            raise ValueError()
    except (TypeError, ValueError, OverflowError, OSError):
        raise HTTPException(400, "Выбери прошедший интервал записи.") from None
    hours, remainder = divmod(seconds, 3600)
    minutes, seconds = divmod(remainder, 60)
    duration = f"{hours:02d}:{minutes:02d}:{seconds:02d}"
    return state["cameras"][camera_id]["stream"] + "/main.mp4?" + urlencode({
        "time": start.isoformat(), "duration": duration,
    })


@router.post("/line-archive/{camera_id}")
async def prepare_archive(camera_id: int, request: Request):
    state = active_media_session(request)
    start = request.query_params.get("start", "")
    seconds = request.query_params.get("seconds", "")
    path = archive_path(state, camera_id, start, seconds)
    ticket = secrets.token_urlsafe(32)
    state["archive_ticket"] = ticket
    state["archive_path"] = path
    return Response(json.dumps({"ticket": ticket}), media_type="application/json",
                    headers={"Cache-Control": "no-store"})


@router.get("/line-archive/video/{ticket}")
async def open_archive(ticket: str, request: Request):
    if not re.fullmatch(r"[a-zA-Z0-9_-]{43}", ticket):
        raise HTTPException(404, "Запись не найдена.")
    state = next((entry for entry in MEDIA_SESSIONS.values()
                  if entry.get("archive_ticket") == ticket and entry["expires"] > time.monotonic()), None)
    if state is None:
        raise HTTPException(404, "Сеанс записи истёк. Открой запись снова.")
    return await relay_media(state, state["archive_path"], "mp4", archive=True, range_value=request.headers.get("range"))


@router.get("/line-media/{camera_id}/{resource:path}")
async def stream_media(camera_id: int, resource: str, request: Request):
    state = active_media_session(request)
    if not 0 <= camera_id < len(state["cameras"]):
        raise HTTPException(404, "Камера не найдена.")
    if (not re.fullmatch(r"[a-zA-Z0-9_./-]{1,250}", resource)
            or any(part in ("", ".", "..") for part in resource.split("/"))):
        raise HTTPException(400, "Неверный путь видеопотока.")
    suffix = resource.rsplit(".", 1)[-1]
    if suffix not in {"m3u8", "ts", "m4s", "mp4", "aac"}:
        raise HTTPException(400, "Неподдерживаемый тип видео.")
    prefix = state["cameras"][camera_id]["stream"] + "/"
    path = prefix + resource
    archive = resource == "main.mp4" and "start" in request.query_params
    if archive:
        path = archive_path(state, camera_id, request.query_params["start"], request.query_params.get("seconds", "0"))
    elif request.query_params:
        if len(request.url.query) > 1024 or any(
            key.lower() not in {"audio", "time", "duration", "sequence", "timestamp", "index", "segment"}
            for key in request.query_params
        ):
            raise HTTPException(400, "Неподдерживаемые параметры потока.")
        path += "?" + request.url.query
    return await relay_media(state, path, suffix, prefix, camera_id, archive=archive,
                             range_value=request.headers.get("range") if archive else None)


async def relay_media(state, path, suffix, prefix="", camera_id=0, *, archive=False, range_value=None):
    if range_value and not re.fullmatch(r"bytes=(?:[0-9]+-[0-9]*|-[0-9]+)", range_value):
        raise HTTPException(416, "Неверный диапазон видео.")
    request_headers = {"Accept-Encoding": "identity"}
    if range_value:
        request_headers["Range"] = range_value
    host, port = state["host"], state["port"]
    client = httpx.AsyncClient(transport=PinnedTransport(host, state["ip"]), trust_env=False,
                               timeout=httpx.Timeout(120 if archive else 15, connect=10), auth=httpx.DigestAuth(state["login"], state["password"]))
    try:
        upstream = await client.send(client.build_request("GET", f"https://{host}:{port}{path}", headers=request_headers), stream=True)
    except httpx.HTTPError:
        await client.aclose()
        raise HTTPException(502, "Сервер Линия недоступен.") from None
    try:
        if upstream.status_code == 416 and range_value:
            raise HTTPException(416, "Диапазон записи недоступен.")
        if upstream.status_code != 200 and not (archive and range_value and upstream.status_code == 206):
            raise HTTPException(502, "Линия не отдала видео за выбранный период или поток.")
        headers = {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}
        if suffix == "m3u8":
            content = bytearray()
            async for chunk in upstream.aiter_bytes(chunk_size=16384):
                content.extend(chunk)
                if len(content) > MAX_LIST_BYTES:
                    raise HTTPException(502, "Список сегментов Линии слишком большой.")
            playlist = content.decode("utf-8")
            if not playlist.startswith("#EXTM3U") or "#EXT-X-KEY" in playlist or "#EXT-X-SESSION-KEY" in playlist:
                raise HTTPException(502, "Линия вернула неподдерживаемый плейлист.")

            def rewrite(uri):
                target = media_path(host, port, path, uri)
                if not target.startswith(prefix):
                    raise ValueError("Media escaped camera directory")
                return f"/archive/jobs/line-media/{camera_id}/" + target[len(prefix):]

            playlist = "\n".join(
                re.sub(r'URI="([^"]+)"', lambda match: 'URI="' + rewrite(match[1]) + '"', line)
                if line.startswith("#") else rewrite(line) if line else ""
                for line in playlist.splitlines()
            )
            await upstream.aclose()
            await client.aclose()
            return Response(playlist, media_type="application/vnd.apple.mpegurl", headers=headers)
        limit = None if archive else 16 * 1024 * 1024
        size = upstream.headers.get("content-length", "")
        if limit is not None and size.isdigit() and int(size) > limit:
            raise HTTPException(413, "Видео слишком большое. Выбери более короткий интервал.")
        types = {"mp4": "video/mp4", "m4s": "video/iso.segment", "ts": "video/mp2t", "aac": "audio/aac"}
        if upstream.headers.get("content-type", "").split(";")[0] not in (
            types[suffix], "application/octet-stream", "video/mp4",
        ):
            raise HTTPException(502, "Линия вернула данные вместо видео.")
        if archive and upstream.headers.get("content-encoding", "identity") == "identity":
            for key in ("Content-Range", "Accept-Ranges", "Content-Length"):
                if key in upstream.headers:
                    headers[key] = upstream.headers[key]
    except (ValueError, httpx.HTTPError):
        await upstream.aclose()
        await client.aclose()
        raise HTTPException(502, "Линия вернула неподдерживаемый видеопоток.") from None
    except BaseException:
        await upstream.aclose()
        await client.aclose()
        raise

    async def content_chunks():
        total = 0
        try:
            async for chunk in upstream.aiter_bytes(chunk_size=65536):
                total += len(chunk)
                if limit is not None and total > limit:
                    raise RuntimeError("Devline video exceeded transfer limit")
                yield chunk
        finally:
            await upstream.aclose()
            await client.aclose()

    return StreamingResponse(content_chunks(), media_type=types[suffix], headers=headers, status_code=upstream.status_code)
