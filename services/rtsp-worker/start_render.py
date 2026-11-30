"""Start the unprivileged relay using private files supplied by Render."""

import asyncio
import json
import os
from pathlib import Path
import tempfile

from camera_address import CameraAddressError
from prepare_relay import hls_config, main, write_secret


def start():
    port = int(os.environ.get("PORT", "10000"))
    if not 1024 <= port <= 65535:
        raise ValueError("Invalid relay listen port.")
    target = Path(tempfile.mkdtemp(prefix="rtsp-relay-"))
    secrets = Path("/etc/secrets")
    if any((secrets / name).exists() for name in ("rtsp_url", "rtsp_reader", "rtsp_password")):
        asyncio.run(main(target, secrets=secrets, port=port))
    else:
        write_secret(target / "mediamtx.yml", json.dumps(hls_config(port)))
    os.execv("/usr/local/bin/mediamtx", ["mediamtx", str(target / "mediamtx.yml")])


if __name__ == "__main__":
    try:
        start()
    except (CameraAddressError, OSError, ValueError):
        raise SystemExit("Не удалось запустить RTSP-ретранслятор. Проверьте настройки сервиса.") from None
