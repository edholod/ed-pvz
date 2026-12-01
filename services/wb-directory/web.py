"""Authenticated entry point for the daily Wildberries directory sync."""
import hmac
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from sync import synchronize

TOKEN = os.environ["WB_DIRECTORY_TRIGGER_TOKEN"]
RUNNING = threading.Lock()


def run():
    try:
        synchronize(once_per_day=True)
    except Exception as error:
        message = str(error).lower()
        reasons = {
            "tenant or user not found": "pooler tenant or role not found",
            "password authentication failed": "database rejected credentials",
            "certificate": "TLS certificate validation failed",
            "could not translate host name": "pooler hostname lookup failed",
            "timeout expired": "database connection timed out",
            "network is unreachable": "database network unreachable",
            "permission denied": "database permission denied",
            "connection refused": "database connection refused",
            "invalid connection": "invalid database connection parameters",
        }
        diagnoses = [reason for fragment, reason in reasons.items() if fragment in message]
        print(f"Directory synchronization failed: {type(error).__name__}; {', '.join(diagnoses)}", flush=True)
    finally:
        RUNNING.release()


class Handler(BaseHTTPRequestHandler):
    def respond(self, status, message):
        body = message.encode()
        self.send_response(status)
        self.send_header("Content-Type", "text/plain; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == "/health":
            self.respond(200, "ok")
        else:
            self.respond(404, "not found")

    def do_POST(self):
        if self.path != "/sync":
            self.respond(404, "not found")
            return
        supplied = self.headers.get("Authorization", "").encode()
        if not hmac.compare_digest(supplied, ("Bearer " + TOKEN).encode()):
            self.respond(401, "unauthorized")
            return
        if RUNNING.acquire(blocking=False):
            worker = threading.Thread(target=run, daemon=True)
            worker.start()
        self.respond(202, "accepted")


if __name__ == "__main__":
    ThreadingHTTPServer(("0.0.0.0", int(os.getenv("PORT", "10000"))), Handler).serve_forever()
