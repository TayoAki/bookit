"""Stripe (port 3190) and Google's check for robots (port 3259) on a bad day, for tests only.
Stripe keeps sessions, payment intents, refunds and idempotency keys, and refuses a key that comes
back with other parameters, as documented (https://docs.stripe.com/api/idempotent_requests).
POST /__set {mode, seconds, only, becomes}
  ok       every request works
  slow     done, answered after `seconds`
  lost     done, then the line goes dead
  dead     not done, the line goes dead
  rubbish  not done, 200 with a web page
  500      not done
  403      not done, as for an account that took its access back
  `only` is a regular expression on "METHOD path": the other requests work.
  `becomes` is the status of the refunds made from now on (succeeded).
GET /__state returns everything that was done. POST /__pay {id} is a customer paying a session;
it returns the session. POST /__refund {id, status} is what becomes of a refund; it returns it.
usage: python3 -I outage-stand-in.py
"""
import json, re, socket, sys, threading, time, urllib.parse, uuid
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

lock = threading.RLock()
PAGE = b"<html><body><h1>Bad gateway</h1></body></html>"


class Base(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def say(self, code, body, kind="application/json"):
        data = body if isinstance(body, bytes) else json.dumps(body).encode()
        try:
            self.send_response(code)
            self.send_header("Content-Type", kind)
            self.send_header("Content-Length", str(len(data)))
            self.end_headers()
            self.wfile.write(data)
        except OSError:
            pass

    def cut(self):
        self.close_connection = True
        try:
            self.connection.shutdown(socket.SHUT_RDWR)
        except OSError:
            pass

    def log_message(self, *a):
        pass

    def handle_all(self):
        raw = self.rfile.read(int(self.headers.get("content-length") or 0)).decode()
        s = self.S
        if self.path == "/__set":
            with lock:
                s["mode"], s["seconds"], s["only"], s["becomes"] = "ok", 0, "", "succeeded"
                s.update(json.loads(raw))
            return self.say(200, {})
        if self.path == "/__state":
            with lock:
                return self.say(200, {k: v for k, v in s.items() if k != "keys"})
        if self.path == "/__pay":
            with lock:
                x = s["sessions"][json.loads(raw)["id"]]
                assert x["status"] == "open"
                pi = "pi_" + uuid.uuid4().hex[:20]
                x.update(status="complete", payment_status="paid" if x["capture"] == "automatic" else "unpaid", payment_intent=pi)
                s["intents"][pi] = {"id": pi, "object": "payment_intent", "amount": x["amount_total"], "created": int(time.time()), "metadata": x["metadata"],
                                    "status": "succeeded" if x["capture"] == "automatic" else "requires_capture"}
                return self.say(200, x)
        if self.path == "/__refund":
            with lock:
                b = json.loads(raw)
                r = next(r for r in s["refunds"] if r["id"] == b["id"])
                r["status"] = b["status"]
                return self.say(200, r)
        what = self.command + " " + self.path.split("?")[0]
        with lock:
            mode = s["mode"] if re.search(s["only"], what) else "ok"
            wait = s["seconds"]
            s["log"].append([round(time.time(), 2), what, mode])
        if mode == "dead":
            return self.cut()
        if mode == "rubbish":
            return self.say(200, PAGE, "text/html")
        if mode == "500":
            return self.say(500, {"error": {"type": "api_error", "message": "down"}, "name": "internal_server_error"})
        if mode == "403":
            return self.say(403, {"error": {"type": "invalid_request_error", "code": "account_invalid", "message": "The provided key does not have access to this account"}})
        with lock:
            code, out = self.do(raw)
            out = json.loads(json.dumps(out))
        if mode == "slow":
            time.sleep(wait)
        if mode == "lost":
            return self.cut()
        self.say(code, out)

    do_GET = do_POST = do_DELETE = handle_all


class StripeH(Base):
    S = dict(mode="ok", seconds=0, only="", becomes="succeeded", log=[], sessions={}, intents={}, refunds=[], captures=[], keys={}, refused=[])

    def do(self, raw):
        s, path, acct = self.S, self.path.split("?")[0], self.headers.get("Stripe-Account", "")
        p = dict(urllib.parse.parse_qsl(raw))
        key = self.headers.get("Idempotency-Key") if self.command == "POST" else None
        if key and (acct, key) in s["keys"]:
            was, answer = s["keys"][(acct, key)]
            if was != (path, p):
                s["refused"].append({"key": key, "path": path, "diff": {k: [was[1].get(k), p.get(k)] for k in {*was[1], *p} if was[1].get(k) != p.get(k)}})
                return 400, {"error": {"type": "idempotency_error", "message": "Keys for idempotent requests can only be used with the same parameters they were first used with."}}
            return answer
        answer = self.really(path, p)
        if key and answer[0] < 500:
            s["keys"][(acct, key)] = ((path, p), answer)
        return answer

    def really(self, path, p):
        s, bad = self.S, lambda m: (400, {"error": {"type": "invalid_request_error", "message": m}})
        meta = {k[9:-1]: v for k, v in p.items() if k.startswith("metadata[")}
        parts = path.strip("/").split("/")[1:]
        if parts[0] == "accounts":
            return 200, {"id": parts[1] if len(parts) > 1 else "acct_load", "object": "account", "charges_enabled": True, "payouts_enabled": True}
        if parts[:2] == ["checkout", "sessions"]:
            if len(parts) == 2:
                if int(p["expires_at"]) < time.time() + 1790:
                    return bad("The `expires_at` timestamp must be at least 30 minutes from Checkout Session creation.")
                id = "cs_test_" + uuid.uuid4().hex[:24]
                s["sessions"][id] = {"id": id, "object": "checkout.session", "status": "open", "payment_status": "unpaid", "amount_total": int(p["line_items[0][price_data][unit_amount]"]),
                                     "currency": p["line_items[0][price_data][currency]"], "url": "https://checkout.stripe.com/c/pay/" + id, "metadata": meta, "payment_intent": None,
                                     "capture": p["payment_intent_data[capture_method]"]}
                return 200, s["sessions"][id]
            x = s["sessions"].get(parts[2])
            if not x:
                return 404, {"error": {"type": "invalid_request_error", "message": "No such checkout.session"}}
            if parts[-1] == "expire":
                if x["status"] != "open":
                    return bad("Only Checkout Sessions with a status in [\"open\"] can be expired.")
                x["status"] = "expired"
            return 200, x
        if parts[0] == "refunds":
            if self.command == "GET":
                q = dict(urllib.parse.parse_qsl(self.path.partition("?")[2]))
                return 200, {"object": "list", "has_more": False, "data": [r for r in reversed(s["refunds"]) if r["payment_intent"] == q["payment_intent"]]}
            pi, n = p["payment_intent"], int(p["amount"])
            done = sum(r["amount"] for r in s["refunds"] if r["payment_intent"] == pi and r["status"] != "failed")
            if n > s["intents"][pi]["amount"] - done:
                return bad("Refund amount is greater than unrefunded amount on charge")
            r = {"id": "re_" + uuid.uuid4().hex[:20], "object": "refund", "amount": n, "payment_intent": pi, "status": s["becomes"], "metadata": meta}
            s["refunds"].append(r)
            return 200, r
        if parts[0] == "payment_intents":
            i = s["intents"].get(parts[1])
            if not i:
                return 404, {"error": {"type": "invalid_request_error", "message": "No such payment_intent"}}
            if parts[-1] in ("capture", "cancel"):
                if i["status"] != "requires_capture":
                    return bad("This PaymentIntent could not be captured because it has a status of " + i["status"] + ".")
                i["status"] = "succeeded" if parts[-1] == "capture" else "canceled"
                if parts[-1] == "capture":
                    i["amount"] = i["amount_received"] = int(p["amount_to_capture"])
                    s["captures"].append([parts[1], i["amount"]])
            return 200, i
        return 404, {"error": {"type": "invalid_request_error", "message": "?"}}


class Google(Base):
    S = dict(mode="ok", seconds=0, only="", log=[])

    def do(self, raw):
        return 200, {"success": True, "action": "register", "hostname": "127.0.0.1", "score": .9}


for port, h in ((3190, StripeH), (3259, Google)):
    threading.Thread(target=ThreadingHTTPServer(("127.0.0.1", port), h).serve_forever).start()
