"""Token-protected native Ollama inference gateway. Bind only to loopback."""

import argparse
import hmac
import json
import threading
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

MAX_BODY = 128 * 1024
MAX_RESPONSE = 2_000_000


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):
        return None


def make_server(token: str, model: str, *, port=18765, upstream_port=11434):
    if len(token) < 32 or not token.isascii() or any(c.isspace() for c in token):
        raise ValueError("Use a random ASCII token of at least 32 characters")
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}), NoRedirect())
    inference = threading.BoundedSemaphore(1)

    class Handler(BaseHTTPRequestHandler):
        # Never log headers, bodies, prompts, tokens, or request paths.
        def log_message(self, *args):
            pass

        def setup(self):
            super().setup()
            self.connection.settimeout(5)

        def reply(self, status, value):
            data = json.dumps(value).encode()
            self.send_response(status)
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(data)))
            self.send_header("Cache-Control", "no-store")
            self.send_header("Connection", "close")
            self.end_headers()
            self.close_connection = True
            try:
                self.wfile.write(data)
            except (BrokenPipeError, ConnectionResetError):
                pass

        def authenticate(self):
            supplied = self.headers.get("Authorization", "").encode()
            if not hmac.compare_digest(supplied, ("Bearer " + token).encode()):
                self.reply(401, {"error": "unauthorized"})
                return False
            return True

        def do_GET(self):
            if not self.authenticate():
                return
            if self.path != "/api/tags":
                self.reply(404, {"error": "not_found"})
                return
            result = self.forward("/api/tags")
            if result is not None:
                self.reply(
                    200,
                    {
                        "models": [
                            m
                            for m in result.get("models", [])
                            if isinstance(m, dict) and m.get("name") == model
                        ]
                    },
                )

        def do_POST(self):
            if not self.authenticate():
                return
            if self.path not in {"/api/generate", "/api/chat"}:
                self.reply(404, {"error": "not_found"})
                return
            try:
                if self.headers.get("Transfer-Encoding"):
                    raise ValueError
                lengths = self.headers.get_all("Content-Length", [])
                if len(lengths) != 1:
                    raise ValueError
                length = int(lengths[0])
                if not 0 < length <= MAX_BODY:
                    self.reply(413, {"error": "body_size"})
                    return
                raw = self.rfile.read(length)
                if len(raw) != length:
                    raise ValueError
                payload = json.loads(raw)
                if (
                    not isinstance(payload, dict)
                    or payload.get("model") != model
                    or payload.get("stream") is not False
                ):
                    raise ValueError
            except (TimeoutError, ValueError, UnicodeError):
                self.reply(400, {"error": "invalid_request"})
                return
            if not inference.acquire(blocking=False):
                self.reply(429, {"error": "model_busy"})
                return
            try:
                result = self.forward(self.path, payload)
                if result is not None:
                    self.reply(200, result)
            finally:
                inference.release()

        def forward(self, path, payload=None):
            request = urllib.request.Request(
                f"http://127.0.0.1:{upstream_port}{path}",
                data=json.dumps(payload).encode() if payload is not None else None,
                headers={"Content-Type": "application/json"},
            )
            try:
                # Translation has a 300s client deadline; CV generation remains bounded
                # below Vercel's 60s function duration.
                timeout = 280 if path == "/api/chat" else 50
                with opener.open(request, timeout=timeout) as response:
                    raw = response.read(MAX_RESPONSE + 1)
                if len(raw) > MAX_RESPONSE:
                    raise ValueError
                result = json.loads(raw)
                if not isinstance(result, dict):
                    raise ValueError
                return result
            except (OSError, ValueError, UnicodeError, urllib.error.URLError):
                self.reply(502, {"error": "model_unavailable"})
                return None

    server = ThreadingHTTPServer(("127.0.0.1", port), Handler)
    server.daemon_threads = True
    server.inference = inference
    return server


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--token-file", type=Path, required=True)
    parser.add_argument("--model", default="qwen3.5:4b")
    parser.add_argument("--port", type=int, default=18765)
    args = parser.parse_args()
    if args.token_file.stat().st_mode & 0o077:
        parser.error("Token file must be private: chmod 600 <token-file>")
    token = args.token_file.read_text().strip()
    server = make_server(token, args.model, port=args.port)
    print(f"Authenticated Ollama gateway listening on 127.0.0.1:{args.port}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
