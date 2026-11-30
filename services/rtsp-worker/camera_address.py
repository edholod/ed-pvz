"""Validate a camera URL and resolve the public peer for a pinned RTSP connection."""

import asyncio
import ipaddress
import re
import socket
from dataclasses import dataclass
from urllib.parse import urlsplit

_HOST = re.compile(r"(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?", re.ASCII)
_INVALID_PERCENT = re.compile(r"%(?![0-9a-fA-F]{2})")


class CameraAddressError(ValueError):
    """An invalid or disallowed camera address."""


@dataclass(frozen=True, repr=False)
class CameraAddress:
    host: str
    port: int
    request_uri: str


def _public_address(value):
    address = ipaddress.ip_address(value)
    if isinstance(address, ipaddress.IPv6Address):
        if address.ipv4_mapped is not None or address.sixtofour is not None or address.teredo is not None:
            raise CameraAddressError("Переходные IPv6-адреса не поддерживаются.")
    if not address.is_global or address.is_multicast or address.is_reserved or address.is_link_local or address.is_loopback:
        raise CameraAddressError("Для подключения нужен публичный адрес камеры.")
    return address


def parse_camera_address(value):
    if not isinstance(value, str) or not value or len(value) > 2048:
        raise CameraAddressError("Укажите адрес RTSP длиной до 2048 символов.")
    if any(character.isspace() or ord(character) < 32 or ord(character) == 127 for character in value) or "\\" in value:
        raise CameraAddressError("Закодируйте пробелы и специальные символы в адресе.")
    if "#" in value or _INVALID_PERCENT.search(value):
        raise CameraAddressError("Проверьте кодирование специальных символов в адресе.")
    try:
        parsed = urlsplit(value)
        host = parsed.hostname
        port = parsed.port if parsed.port is not None else 554
    except ValueError:
        raise CameraAddressError("Проверьте адрес и порт камеры.") from None
    if parsed.scheme != "rtsp" or not host or not 1 <= port <= 65535 or "%" in host:
        raise CameraAddressError("Укажите адрес вида rtsp://адрес:554/поток.")
    if parsed.netloc.count("@") > 1:
        raise CameraAddressError("Закодируйте символ @ в пароле как %40.")
    try:
        literal = ipaddress.ip_address(host)
    except ValueError:
        if not _HOST.fullmatch(host):
            raise CameraAddressError("Укажите публичный IP-адрес или домен камеры.") from None
    else:
        _public_address(str(literal))
    return CameraAddress(host, port, value)


async def resolve_public_peer(camera):
    """Return a numeric address for the TCP dial. The caller must not resolve the hostname again."""
    try:
        answers = await asyncio.wait_for(
            asyncio.get_running_loop().getaddrinfo(camera.host, camera.port, type=socket.SOCK_STREAM),
            timeout=5,
        )
    except (OSError, TimeoutError):
        raise CameraAddressError("Не удалось определить IP-адрес камеры.") from None
    if not answers:
        raise CameraAddressError("Домен камеры не вернул IP-адрес.")
    addresses = [_public_address(answer[4][0]) for answer in answers]
    return str(addresses[0]), camera.port
