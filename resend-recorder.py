"""Local stand-in for Resend's API, for tests only.

POST /emails follows Resend's documented contract: Bearer API key required; JSON body
with from, to and subject, plus text or html; success is 200 {"id": ...}. The same
Idempotency-Key again gives the same id and sends nothing; with another message it is a 409.
Modes (POST /__mode {"mode": ...}):
  ok       - accept every valid request
  reject   - 403, what an unverified sending domain or suspended key gets
  invalid  - 422 validation error, what a message Resend cannot accept gets
  quota    - 429, the account is out of emails for the month
  busy     - 429, too many requests at once
  lost     - accept the message, but answer 500, as when the answer gets lost
  slow     - accept it and take a second to say so
  out      - 503, Resend itself is down
GET /__sent returns everything accepted, each with its id and idempotency key (key); GET /__log returns every request and status.

/domains (list, create, read, verify, delete) needs the key re_test_domains: any other gets
the 401 of a key that may only send. Domains ending in "taken.example" belong to another
account, and those starting with "cname." get CNAME records. An email from a domain that is
here and not verified is a 403.
POST /__domain {"name", "status"} sets how a domain stands (its records follow), and adds it
if it is not here, as made now or on the day "made" (created_at). GET /__domains returns {"domains", "calls"}.
usage: python3 -I resend-recorder.py PORT
"""
import json, re, sys, threading, time, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qs, urlparse

state = {"mode": "ok", "sent": [], "log": [], "domains": [], "calls": []}
keys = {}
lock = threading.Lock()
WORKING = ("verified", "partially_verified")


def domain(name, status="not_started", made=None):
    # Names of records come without the part that was registered: "send.mail" for mail.partyco.com.
    sub = ".".join(name.split(".")[:-2])
    short = lambda v: v + ("." + sub if sub else "")
    dkim = {"record": "DKIM", "name": short("resend._domainkey"), "ttl": "Auto", "type": "TXT",
            "value": "p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQ" + uuid.uuid4().hex * 5 + "IDAQAB"}
    if name.startswith("cname."):
        records = [{"record": "SPF", "name": short("send"), "type": "CNAME", "ttl": "Auto", "value": "spf.stand-in.example"},
                   {"record": "DKIM", "name": short("resend._domainkey"), "type": "CNAME", "ttl": "Auto", "value": "dkim.stand-in.example"}]
    else:
        records = [{"record": "SPF", "name": short("send"), "type": "MX", "ttl": "Auto", "value": "feedback-smtp.us-east-1.amazonses.com", "priority": 10},
                   {"record": "SPF", "name": short("send"), "type": "TXT", "ttl": "Auto", "value": "v=spf1 include:amazonses.com ~all"}, dkim]
    d = {"object": "domain", "id": str(uuid.uuid4()), "name": name, "region": "us-east-1", "created_at": made or time.strftime("%Y-%m-%d %H:%M:%S+00", time.gmtime()), "records": records}
    stand(d, status)
    return d


def stand(d, status):
    d["status"] = status
    for r in d["records"]:
        r["status"] = "verified" if status in WORKING else status


class Handler(BaseHTTPRequestHandler):
    def _json(self, code, obj):
        data = json.dumps(obj).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def _domains(self, body=None):
        """A request about domains, or None when it is about something else."""
        at = urlparse(self.path)
        parts = at.path.strip("/").split("/")
        if parts[0] != "domains":
            return None
        with lock:
            state["calls"].append(self.command + " " + self.path)
            if self.headers.get("Authorization") != "Bearer re_test_domains":
                return 401, {"statusCode": 401, "name": "restricted_api_key", "message": "This API key is restricted to only send emails"}
            if state["mode"] == "down":
                return 500, {"statusCode": 500, "name": "application_error"}
            found = next((d for d in state["domains"] if len(parts) > 1 and d["id"] == parts[1]), None)
            if len(parts) == 1 and self.command == "POST":
                name = str((body or {}).get("name", ""))
                if not re.fullmatch(r"([a-z0-9-]+\.)+[a-z]{2,}", name):
                    return 422, {"statusCode": 422, "name": "validation_error", "message": "Invalid domain"}
                if name.endswith("taken.example") or any(d["name"] == name for d in state["domains"]):
                    return 403, {"statusCode": 403, "name": "validation_error", "message": f"The {name} domain has been registered already"}
                if name.startswith("full."):
                    return 403, {"statusCode": 403, "name": "validation_error", "message": "You have reached your plan's limit of domains. Upgrade to add more."}
                state["domains"].append(domain(name))
                return 201, state["domains"][-1]
            if len(parts) == 1:
                q = parse_qs(at.query)
                all_, after = state["domains"], q.get("after", [""])[0]
                start = next((i + 1 for i, d in enumerate(all_) if d["id"] == after), 0)
                some = all_[start:start + int(q.get("limit", ["20"])[0])]
                return 200, {"object": "list", "has_more": start + len(some) < len(all_), "data": [{k: d[k] for k in ("id", "name", "status", "created_at")} for d in some]}
            if not found:
                return 404, {"statusCode": 404, "name": "not_found", "message": "Domain not found"}
            if self.command == "DELETE":
                state["domains"].remove(found)
                return 200, {"object": "domain", "id": found["id"], "deleted": True}
            if parts[-1] == "verify" and found["status"] not in WORKING:
                stand(found, "pending")
            return 200, found if parts[-1] != "verify" else {"object": "domain", "id": found["id"]}

    def do_GET(self):
        done = self._domains()
        if done:
            return self._json(*done)
        with lock:
            self._json(200, state["sent"] if self.path == "/__sent" else {k: state[k] for k in ("domains", "calls")} if self.path == "/__domains" else state["log"])

    def do_DELETE(self):
        self._json(*(self._domains() or (404, {"name": "not_found"})))

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("content-length") or 0))
        if self.path == "/__mode":
            with lock:
                state.update(json.loads(body))
                if json.loads(body).get("reset"):
                    state["sent"], state["log"], state["calls"] = [], [], []
            return self._json(200, {"ok": True})
        if self.path == "/__domain":
            with lock:
                v = json.loads(body)
                d = next((d for d in state["domains"] if d["name"] == v["name"]), None)
                if not d:
                    d = domain(v["name"], made=v.get("made"))
                    state["domains"].append(d)
                stand(d, v["status"])
            return self._json(200, d)
        try:
            msg = json.loads(body or b"null")
        except ValueError:
            msg = None
        done = self._domains(msg)
        if done:
            return self._json(*done)
        if self.path != "/emails":
            return self._json(404, {"name": "not_found"})
        auth, key = self.headers.get("Authorization", ""), self.headers.get("Idempotency-Key")
        with lock:
            host = str((msg or {}).get("from", "")).rstrip(">").split("@")[-1]
            if not auth.startswith("Bearer re_"):
                code, out = 401, {"name": "missing_api_key"}
            elif not isinstance(msg, dict) or not msg.get("from") or not msg.get("to") or not msg.get("subject") \
                    or not (msg.get("html") or msg.get("text")):
                code, out = 422, {"name": "validation_error", "message": "Missing required field"}
            elif key in keys and state["mode"] in ("ok", "lost", "slow"):
                before, id_ = keys[key]
                code, out = (200, {"id": id_}) if before == msg else (409, {"name": "invalid_idempotent_request"})
            elif state["mode"] == "reject" or any(d["name"] == host and d["status"] not in WORKING for d in state["domains"]):
                code, out = 403, {"name": "validation_error", "message": "The sender domain is not verified."}
            elif state["mode"] == "out":
                code, out = 503, {"name": "service_unavailable"}
            elif state["mode"] == "invalid":
                code, out = 422, {"name": "validation_error", "message": "Resend could not accept this email."}
            elif state["mode"] == "quota":
                code, out = 429, {"name": "monthly_quota_exceeded", "message": "You have reached your monthly email sending quota."}
            elif state["mode"] == "busy":
                code, out = 429, {"name": "rate_limit_exceeded", "message": "Too many requests."}
            else:
                code, out = 200, {"id": str(uuid.uuid4())}
                state["sent"].append({**msg, **out, "key": key})
                if key:
                    keys[key] = (msg, out["id"])
            if code == 200 and state["mode"] == "lost":
                code, out = 500, {"name": "internal_server_error"}
            slow = state["mode"] == "slow"
            state["log"].append({"status": code, "to": (msg or {}).get("to"), "subject": (msg or {}).get("subject"), "from": (msg or {}).get("from")})
        if slow:
            time.sleep(1)
        self._json(code, out)

    def log_message(self, *a):
        pass


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Handler).serve_forever()
