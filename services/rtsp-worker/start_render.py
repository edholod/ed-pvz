"""Start the unprivileged relay using private files supplied by Render."""

import asyncio
import json
import os
import signal
import socket
import subprocess
import time
from pathlib import Path
import tempfile

from camera_address import CameraAddress, CameraAddressError
from prepare_relay import hls_config, main, relay_config, write_secret


MEDIAMTX = "/usr/local/bin/mediamtx"
DEMO_PORT = 18554


def demo_configs(port):
    origin = hls_config(port)
    origin.update(hls=False, rtsp=True, rtspAddress=f"127.0.0.1:{DEMO_PORT}",
                  rtspTransports=["tcp"], paths={"pattern": {"source": "publisher"}})
    origin["authInternalUsers"] = [{
        "user": "any", "ips": ["127.0.0.1"],
        "permissions": [{"action": action, "path": "pattern"} for action in ("read", "publish")],
    }]
    source = f"rtsp://127.0.0.1:{DEMO_PORT}/pattern"
    camera = CameraAddress("127.0.0.1", DEMO_PORT, source)
    relay = relay_config(camera, (camera.host, camera.port), "demo",
                         "edpvz-synthetic-demo-only", port)
    relay["paths"]["demo"] = dict(relay["paths"]["camera"])
    relay["authInternalUsers"].append({
        "user": "any", "permissions": [{"action": "read", "path": "demo"}],
    })
    return origin, relay


def run_demo(target, port):
    origin, relay = demo_configs(port)
    write_secret(target / "origin.yml", json.dumps(origin))
    write_secret(target / "mediamtx.yml", json.dumps(relay))
    write_secret(target / "peer", f"127.0.0.1 {DEMO_PORT}\n")
    children = []

    def stop(_signal, _frame):
        raise SystemExit(0)

    signal.signal(signal.SIGTERM, stop)
    try:
        children.append(subprocess.Popen([MEDIAMTX, str(target / "origin.yml")]))
        for _ in range(50):
            try:
                with socket.create_connection(("127.0.0.1", DEMO_PORT), timeout=.1):
                    break
            except OSError:
                if children[0].poll() is not None:
                    raise RuntimeError("Demo RTSP origin stopped")
                time.sleep(.1)
        else:
            raise RuntimeError("Demo RTSP origin is unavailable")
        children.append(subprocess.Popen([
            "ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-re",
            "-f", "lavfi", "-i", "testsrc2=size=480x270:rate=15", "-c:v", "libx264",
            "-preset", "ultrafast", "-tune", "zerolatency", "-threads", "1",
            "-g", "15", "-pix_fmt", "yuv420p", "-f", "rtsp", "-rtsp_transport", "tcp",
            f"rtsp://127.0.0.1:{DEMO_PORT}/pattern",
        ]))
        children.append(subprocess.Popen([MEDIAMTX, str(target / "mediamtx.yml")]))
        while all(child.poll() is None for child in children):
            time.sleep(.5)
        raise RuntimeError("Synthetic RTSP pipeline stopped")
    finally:
        for child in reversed(children):
            if child.poll() is None:
                child.terminate()
        for child in reversed(children):
            try:
                child.wait(timeout=3)
            except subprocess.TimeoutExpired:
                child.kill()
                child.wait()


def start():
    port = int(os.environ.get("PORT", "10000"))
    if not 1024 <= port <= 65535:
        raise ValueError("Invalid relay listen port.")
    target = Path(tempfile.mkdtemp(prefix="rtsp-relay-"))
    secrets = Path("/etc/secrets")
    if any((secrets / name).exists() for name in ("rtsp_url", "rtsp_reader", "rtsp_password")):
        asyncio.run(main(target, secrets=secrets, port=port))
    else:
        run_demo(target, port)
        return
    os.execv(MEDIAMTX, ["mediamtx", str(target / "mediamtx.yml")])


if __name__ == "__main__":
    try:
        start()
    except (CameraAddressError, OSError, RuntimeError, ValueError):
        raise SystemExit("Не удалось запустить RTSP-ретранслятор. Проверьте настройки сервиса.") from None
