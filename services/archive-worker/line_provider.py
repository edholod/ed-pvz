"""Read-only camera discovery for HTTPS Devline cloud endpoints."""
import asyncio
import ipaddress
import json
import re
import socket
from urllib.parse import urlsplit

import httpx
from fastapi import APIRouter, HTTPException, Request
from pydantic import BaseModel, SecretStr

from archive_worker import auth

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


async def list_cameras(host, port, login, password, transport):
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
    return [{"name": camera["name"][:200]} for camera in cameras]


@router.post("/line-cameras")
async def discover(request: Request):
    await auth(request)
    data = await request.body()
    if len(data) > 4096:
        raise HTTPException(413, "Слишком длинные данные подключения.")
    try:
        connection = Connection.model_validate_json(data)
    except ValueError:
        raise HTTPException(400, "Проверь данные подключения.") from None
    password = connection.password.get_secret_value()
    if not connection.login or len(connection.login) > 200 or len(password) > 512:
        raise HTTPException(400, "Проверь логин и пароль.")
    host, port = cloud_endpoint(connection.address)
    try:
        ip = await public_ip(host, port)
        cameras = await asyncio.wait_for(list_cameras(host, port, connection.login, password,
                                                      PinnedTransport(host, ip)), 12)
    except (TimeoutError, OSError, httpx.HTTPError, ValueError):
        raise HTTPException(502, "Не удалось получить ответ от сервера Линия. Проверь HTTPS-адрес и порт.") from None
    return {"cameras": cameras}
