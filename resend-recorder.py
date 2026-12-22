"""Local stand-in for Resend's POST /emails, for tests only.

Behaviour follows Resend's documented contract: Bearer API key required; JSON body
with from, to and subject, plus text or html; success is 200 {"id": ...}.
Modes (POST /__mode {"mode": ...}):
  ok       - accept every valid request
  reject   - 403, what an unverified sending domain or suspended key gets
  invalid  - 422 validation error, what a message Resend cannot accept gets
GET /__sent returns everything accepted, each with its id and idempotency key (key); GET /__log returns every request and status.
usage: python3 -I resend-recorder.py PORT
"""
import json, sys, threading, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

state = {"mode": "ok", "sent": [], "log": []}
lock = threading.Lock()


class Handler(BaseHTTPRequestHandler):
    def _json(self, code, obj):
        data = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def do_GET(self):
        with lock:
            self._json(200, state["sent"] if self.path == "/__sent" else state["log"])

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("content-length") or 0))
        if self.path == "/__mode":
            with lock:
                state.update(json.loads(body))
                if json.loads(body).get("reset"):
                    state["sent"], state["log"] = [], []
            return self._json(200, {"ok": True})
        if self.path != "/emails":
            return self._json(404, {"name": "not_found"})
        auth = self.headers.get("Authorization", "")
        try:
            msg = json.loads(body)
        except ValueError:
            msg = None
        with lock:
            if not auth.startswith("Bearer re_"):
                code, out = 401, {"name": "missing_api_key"}
            elif not isinstance(msg, dict) or not msg.get("from") or not msg.get("to") or not msg.get("subject") \
                    or not (msg.get("html") or msg.get("text")):
                code, out = 422, {"name": "validation_error", "message": "Missing required field"}
            elif state["mode"] == "reject":
                code, out = 403, {"name": "validation_error", "message": "The sender domain is not verified."}
            elif state["mode"] == "invalid":
                code, out = 422, {"name": "validation_error", "message": "Resend could not accept this email."}
            else:
                code, out = 200, {"id": str(uuid.uuid4())}
                state["sent"].append({**msg, **out, "key": self.headers.get("Idempotency-Key")})
            state["log"].append({"status": code, "to": (msg or {}).get("to"), "subject": (msg or {}).get("subject")})
        self._json(code, out)

    def log_message(self, *a):
        pass


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Handler).serve_forever()
