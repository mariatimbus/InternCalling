"""Synthetic HTTP tests; no Ollama, credentials, or external network needed."""

import http.client
import json
import threading
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from ollama_gateway import MAX_BODY, make_server

TOKEN = "synthetic-test-token-" + "0" * 32


class Upstream(BaseHTTPRequestHandler):
    calls = []

    def do_POST(self):
        value = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
        self.calls.append((self.path, value, self.headers.get("Authorization")))
        data = json.dumps({"done": True, "response": '{"status":"ok"}'}).encode()
        self.send_response(200)
        self.end_headers()
        self.wfile.write(data)

    def log_message(self, *args):
        pass


class GatewayTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.upstream = ThreadingHTTPServer(("127.0.0.1", 0), Upstream)
        cls.gateway = make_server(
            TOKEN, "qwen3.5:4b", port=0, upstream_port=cls.upstream.server_port
        )
        for server in (cls.upstream, cls.gateway):
            threading.Thread(target=server.serve_forever, daemon=True).start()

    @classmethod
    def tearDownClass(cls):
        for server in (cls.gateway, cls.upstream):
            server.shutdown()
            server.server_close()

    def request(self, path="/api/generate", payload=None, auth=TOKEN, method="POST"):
        conn = http.client.HTTPConnection("127.0.0.1", self.gateway.server_port, timeout=3)
        headers = {"Content-Type": "application/json"}
        if auth is not None:
            headers["Authorization"] = "Bearer " + auth
        conn.request(method, path, json.dumps(payload or {}), headers)
        response = conn.getresponse()
        status, body = response.status, response.read()
        conn.close()
        return status, body

    def test_authentication(self):
        for key in (None, "wrong"):
            self.assertEqual(self.request(auth=key)[0], 401)

    def test_only_generate_and_tags_are_allowed(self):
        for path in ("/api/pull", "/api/delete", "/api/generate?x=1", "/v1/chat/completions"):
            self.assertEqual(self.request(path)[0], 404)

    def test_invalid_requests(self):
        for payload in (
            {"model": "other", "stream": False},
            {"model": "qwen3.5:4b", "stream": True},
            {"model": "qwen3.5:4b"},
            ["not an object"],
        ):
            self.assertEqual(self.request(payload=payload)[0], 400)

    def test_request_body_is_bounded(self):
        self.assertEqual(self.request(payload={"prompt": "a" * MAX_BODY})[0], 413)

    def test_generation_is_forwarded_without_auth_token(self):
        payload = {"model": "qwen3.5:4b", "stream": False, "prompt": "synthetic"}
        status, body = self.request(payload=payload)
        self.assertEqual(status, 200)
        self.assertTrue(json.loads(body)["done"])
        self.assertEqual(Upstream.calls[-1], ("/api/generate", payload, None))

    def test_chat_translation_is_forwarded_to_chat_without_credentials(self):
        payload = {
            "model": "qwen3.5:4b",
            "stream": False,
            "think": False,
            "messages": [{"role": "user", "content": "Translate synthetic text"}],
        }
        status, _ = self.request(path="/api/chat", payload=payload)
        self.assertEqual(status, 200)
        self.assertEqual(Upstream.calls[-1], ("/api/chat", payload, None))

    def test_chat_still_requires_auth_model_and_nonstreaming(self):
        self.assertEqual(self.request(path="/api/chat", auth=None)[0], 401)
        for payload in (
            {"model": "other", "stream": False},
            {"model": "qwen3.5:4b", "stream": True},
            {"model": "qwen3.5:4b"},
        ):
            self.assertEqual(self.request(path="/api/chat", payload=payload)[0], 400)

    def test_busy_rejected(self):
        self.gateway.inference.acquire()
        try:
            self.assertEqual(self.request(payload={"model": "qwen3.5:4b", "stream": False})[0], 429)
        finally:
            self.gateway.inference.release()

    def test_weak_token_rejected(self):
        with self.assertRaises(ValueError):
            make_server("short", "qwen3.5:4b", port=0)


if __name__ == "__main__":
    unittest.main()
