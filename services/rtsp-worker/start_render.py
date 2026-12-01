"""Start the unprivileged relay using private files supplied by Render."""

import asyncio
import http.client
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread
from urllib.parse import parse_qs, urlencode, urlsplit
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
DEMO_HLS_PORT = 18888
DEMO_PLAYBACK_PORT = 19996


def demo_configs(port):
    origin = hls_config(port)
    origin.update(hls=False, rtsp=True, rtspAddress=f"127.0.0.1:{DEMO_PORT}",
                  rtspTransports=["tcp"], playback=True, playbackAddress=f"127.0.0.1:{DEMO_PLAYBACK_PORT}",
                  paths={"pattern": {"source": "publisher", "record": True, "recordFormat": "fmp4",
                                     "recordPath": "/tmp/edpvz-demo-recordings/%path/%Y-%m-%d_%H-%M-%S-%f%z",
                                     "recordPartDuration": "1s", "recordSegmentDuration": "5s", "recordDeleteAfter": "120s"}})
    origin["authInternalUsers"] = [{
        "user": "any", "ips": ["127.0.0.1"],
        "permissions": [{"action": action, "path": "pattern"} for action in ("read", "publish", "playback")],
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


class DemoGateway(BaseHTTPRequestHandler):
    def log_message(self, _format, *_args):
        pass

    def do_GET(self):
        target = urlsplit(self.path)
        upstream_port = DEMO_HLS_PORT
        upstream_path = self.path
        use_playback = target.path in ("/playback/list", "/playback/get")
        if use_playback:
            upstream_port = DEMO_PLAYBACK_PORT
            query = parse_qs(target.query)
            if query.get("path") != ["pattern"]:
                self.send_error(404)
                return
            params = {"path": "pattern"}
            if target.path.endswith("/get"):
                try:
                    duration = float(query["duration"][0])
                    start = query["start"][0]
                    if not 0 < duration <= 30 or not 1 <= len(start) <= 64:
                        raise ValueError()
                except (KeyError, ValueError):
                    self.send_error(400)
                    return
                params.update(start=start, duration=str(duration), format="mp4")
            upstream_path = target.path.removeprefix("/playback") + "?" + urlencode(params)
        upstream = http.client.HTTPConnection("127.0.0.1", upstream_port, timeout=15)
        request_headers = {name: self.headers[name] for name in
                           ("Host", "Authorization", "Cookie", "Origin", "Range")
                           if self.headers.get(name) and (not use_playback or name in ("Host", "Range"))}
        try:
            upstream.request("GET", upstream_path, headers=request_headers)
            response = upstream.getresponse()
        except (OSError, http.client.HTTPException):
            upstream.close()
            self.send_error(502)
            return
        try:
            self.send_response(response.status)
            allowed = {"content-type", "content-length", "content-range", "accept-ranges", "location",
                       "set-cookie", "www-authenticate", "cache-control", "access-control-allow-origin",
                       "access-control-allow-credentials", "vary"}
            for name, value in response.getheaders():
                if name.lower() in allowed and not (use_playback and name.lower().startswith("access-control")):
                    self.send_header(name, value)
            if use_playback:
                if self.headers.get("Origin") == "https://edpvz.ru":
                    self.send_header("Access-Control-Allow-Origin", "https://edpvz.ru")
                self.send_header("Vary", "Origin")
                if target.path.endswith("/get") and response.status == 200:
                    self.send_header("Content-Disposition", 'inline; filename="rtsp-pilot.mp4"')
            self.end_headers()
            while chunk := response.read(64 * 1024):
                self.wfile.write(chunk)
        except (OSError, http.client.HTTPException):
            pass
        finally:
            upstream.close()


def run_demo(target, port):
    origin, relay = demo_configs(DEMO_HLS_PORT)
    write_secret(target / "origin.yml", json.dumps(origin))
    write_secret(target / "mediamtx.yml", json.dumps(relay))
    write_secret(target / "peer", f"127.0.0.1 {DEMO_PORT}\n")
    children = []
    gateway = ThreadingHTTPServer(("", port), DemoGateway)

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
        Thread(target=gateway.serve_forever, daemon=True).start()
        while all(child.poll() is None for child in children):
            time.sleep(.5)
        raise RuntimeError("Synthetic RTSP pipeline stopped")
    finally:
        gateway.server_close()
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
