"""Prepare a single-camera MediaMTX deployment without printing credentials."""

import asyncio
import ipaddress
import json
import os
import re
import sys
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

from camera_address import CameraAddressError, parse_camera_address, resolve_public_peer


def hls_config(port):
    return {
        "logLevel": "warn",
        "api": False, "metrics": False, "pprof": False, "playback": False,
        "rtsp": False, "rtmp": False, "webrtc": False, "srt": False, "moq": False, "hls": True,
        "hlsAddress": f":{port}",
        "hlsVariant": "fmp4",
        "hlsAlwaysRemux": False,
        "authMethod": "internal",
        "authInternalUsers": [],
        "paths": {},
    }


def relay_config(camera, peer, reader, password, port=8888):
    source = urlsplit(camera.request_uri)
    address = ipaddress.ip_address(peer[0])
    host = f"[{address}]" if address.version == 6 else str(address)
    credentials, separator, _ = source.netloc.rpartition("@")
    netloc = credentials + separator + f"{host}:{peer[1]}"
    config = hls_config(port)
    config["authInternalUsers"].append({
        "user": reader, "pass": password,
        "permissions": [{"action": "read", "path": "camera"}],
    })
    config["paths"]["camera"] = {
        "source": urlunsplit(("rtsp", netloc, source.path, source.query, "")),
        "rtspTransport": "tcp", "sourceOnDemand": True,
    }
    return config


def secret(path):
    return Path(path).read_text(encoding="utf-8").strip()


def write_secret(path, text):
    fd = os.open(path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as file:
        file.write(text)


async def main(target, secrets=Path("/run/secrets"), port=8888):
    camera = parse_camera_address(secret(secrets / "rtsp_url"))
    reader = secret(secrets / "rtsp_reader")
    password = secret(secrets / "rtsp_password")
    if not re.fullmatch(r"[A-Za-z0-9_-]{1,64}", reader) or not re.fullmatch(r"[A-Za-z0-9_~.-]{24,128}", password):
        raise CameraAddressError("Укажите имя зрителя и пароль длиной от 24 символов.")
    peer = await resolve_public_peer(camera)
    write_secret(target / "mediamtx.yml", json.dumps(relay_config(camera, peer, reader, password, port)))
    write_secret(target / "peer", f"{peer[0]} {peer[1]}\n")


if __name__ == "__main__":
    try:
        asyncio.run(main(Path(sys.argv[1])))
    except (CameraAddressError, OSError, ValueError):
        sys.exit("Не удалось подготовить ретранслятор. Проверьте адрес камеры и файлы доступа.")
