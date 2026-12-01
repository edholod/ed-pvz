"""Build-time test of real MediaMTX archive playback using generated frames."""
import json
from pathlib import Path
import subprocess
import tempfile
import time
from urllib.parse import urlencode
from urllib.request import urlopen

from prepare_relay import hls_config
from start_render import MEDIAMTX


def check_archive():
    with tempfile.TemporaryDirectory(prefix="mediamtx-archive-test-") as directory:
        root = Path(directory)
        config = hls_config(18888)
        config.update(hls=False, rtsp=True, rtspAddress="127.0.0.1:18555",
                      rtspTransports=["tcp"], playback=True, playbackAddress="127.0.0.1:19996")
        config["authInternalUsers"] = [{
            "user": "any", "ips": ["127.0.0.1"],
            "permissions": [{"action": action, "path": "pattern"} for action in ("publish", "playback")],
        }]
        config["paths"]["pattern"] = {
            "source": "publisher", "record": True, "recordFormat": "fmp4",
            "recordPath": str(root / "%path/%Y-%m-%d_%H-%M-%S-%f"),
            "recordPartDuration": "1s", "recordSegmentDuration": "4s", "recordDeleteAfter": "0s",
        }
        config_path = root / "mediamtx.yml"
        config_path.write_text(json.dumps(config), encoding="utf-8")
        server = subprocess.Popen([MEDIAMTX, str(config_path)])
        playback = "http://127.0.0.1:19996"
        try:
            import socket
            for _ in range(50):
                if server.poll() is not None:
                    raise RuntimeError("MediaMTX stopped during startup")
                try:
                    with socket.create_connection(("127.0.0.1", 18555), timeout=.2):
                        break
                except OSError:
                    time.sleep(.1)
            else:
                raise RuntimeError("MediaMTX listener unavailable")

            subprocess.run([
                "ffmpeg", "-nostdin", "-v", "error", "-re", "-f", "lavfi", "-i",
                "testsrc2=size=480x270:rate=15", "-t", "8", "-c:v", "libx264",
                "-preset", "ultrafast", "-tune", "zerolatency", "-threads", "1",
                "-g", "15", "-pix_fmt", "yuv420p", "-f", "rtsp", "-rtsp_transport", "tcp",
                "rtsp://127.0.0.1:18555/pattern",
            ], check=True, timeout=30)
            with urlopen(playback + "/list?path=pattern", timeout=5) as response:
                ranges = json.load(response)
            period = next(item for item in ranges if item["duration"] >= 2)
            query = urlencode({"path": "pattern", "start": period["start"], "duration": 2, "format": "mp4"})
            clip = root / "clip.mp4"
            with urlopen(playback + "/get?" + query, timeout=10) as response:
                clip.write_bytes(response.read(5 * 1024 * 1024))
            frame_report = subprocess.check_output([
                "ffmpeg", "-v", "error", "-i", str(clip), "-map", "0:v:0", "-f", "framemd5", "-",
            ], text=True, timeout=15)
            frame_hashes = {line.rsplit(",", 1)[-1].strip()
                            for line in frame_report.splitlines() if line and not line.startswith("#")}
            if len(frame_hashes) < 20:
                raise RuntimeError("Export did not contain two seconds of decodable video")
            print(f"MEDIAMTX_ARCHIVE_SMOKE_OK ranges={len(ranges)} clip_bytes={clip.stat().st_size} "
                  f"unique_frames={len(frame_hashes)} requested_seconds=2", flush=True)
        finally:
            if server.poll() is None:
                server.terminate()
            try:
                server.wait(timeout=5)
            except subprocess.TimeoutExpired:
                server.kill()
                server.wait()


if __name__ == "__main__":
    check_archive()
