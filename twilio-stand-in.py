"""Local stand-in for Twilio, for tests only. Written from Twilio's own pages, not from Relay's code:
https://www.twilio.com/docs/messaging/api/message-resource
https://www.twilio.com/docs/phone-numbers/api/incomingphonenumber-resource
https://www.twilio.com/docs/usage/webhooks/webhooks-security

It checks the account and token, the fields and their lengths, keeps every message, refuses numbers that
replied STOP (21610), and signs what it sends to a store's address with the account's token.
GET /__messages returns every message, GET /__calls every request.
POST /__set changes any of these:
  accounts    {sid: {token, type, status, numbers: [{sid, phone_number, sms, sms_url, sms_application_sid}],
              verifications: {number sid: [{status, rejection_reason, date_created}]}}}
  mode        ok, or what happens to a message: drop (taken, then the line goes dead), cut (the same, but what became of
              it is told as usual), hang (taken, no answer for `seconds`), lost (not taken, line dead), silent (the list of messages is dead), garbled (the list is a web page, 200, and a message is taken and
              answered the same way), broken (taken, answer 500), busy (429), down (not taken, 503)
  codes       {to: error it is refused with}
  later       {to: error it fails with after it was taken}
  callbacks   on, off, or reversed (delivered is told before sent)
POST /__text {from, to, body} is somebody texting one of the numbers. Returns what came back.
usage: python3 -I twilio-stand-in.py PORT
"""
import base64, hashlib, hmac, json, re, socket, sys, threading, time, urllib.parse, urllib.request, uuid
from email.utils import formatdate
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

state = {"accounts": {}, "mode": "ok", "seconds": 15, "codes": {}, "later": {}, "callbacks": "on"}
messages, calls, blocked = [], [], set()
lock = threading.RLock()
STOP = {"STOP", "STOPALL", "UNSUBSCRIBE", "CANCEL", "END", "REVOKE", "OPTOUT", "QUIT"}


def signature(token, url, fields):
    """The whole URL, then every POST field sorted by name, name and value with nothing between, HMAC-SHA1, base64."""
    text = url + "".join(k + fields[k] for k in sorted(fields))
    return base64.b64encode(hmac.new(token.encode(), text.encode(), hashlib.sha1).digest()).decode()


def tell(account, url, fields):
    """Calls a store's address the way Twilio does. Returns the status and what it said."""
    fields = {k: str(v) for k, v in fields.items() if v is not None}
    request = urllib.request.Request(url, urllib.parse.urlencode(fields).encode(), {
        "Content-Type": "application/x-www-form-urlencoded; charset=utf-8",
        "X-Twilio-Signature": signature(state["accounts"][account]["token"], url, fields),
        "User-Agent": "TwilioProxy/1.1",
    })
    try:
        with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(request, timeout=20) as r:
            return r.status, r.read().decode()
    except urllib.error.HTTPError as e:
        return e.code, ""
    except OSError as e:
        return 0, str(e)


def report(account, m, url):
    """How the message fares, some moments later."""
    fail = state["later"].get(m["to"])
    steps = ["sent", "undelivered" if fail else "delivered"]
    if state["callbacks"] == "reversed":
        steps.reverse()
    for step in steps:
        time.sleep(.15)
        with lock:
            if m["status"] not in ("delivered", "undelivered"):
                m["status"] = step
        if state["callbacks"] != "off" and url:
            tell(account, url, {
                "MessageSid": m["sid"], "SmsSid": m["sid"], "MessageStatus": step, "SmsStatus": step, "To": m["to"], "From": m["from"],
                "AccountSid": account, "ApiVersion": "2010-04-01", "ErrorCode": fail if step == "undelivered" else None,
            })


class Handler(BaseHTTPRequestHandler):
    def say(self, code, body):
        data = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        try:
            self.wfile.write(data)
        except OSError:
            pass

    def refuse(self, http, code, message="Refused"):
        self.say(http, {"code": code, "message": message, "more_info": "https://www.twilio.com/docs/errors/%s" % code, "status": http})

    def dead(self):
        self.close_connection = True
        self.connection.shutdown(socket.SHUT_RDWR)

    def do_GET(self):
        self.answer({})

    def do_POST(self):
        body = self.rfile.read(int(self.headers.get("content-length") or 0)).decode()
        if self.path.startswith("/__"):
            return self.control(json.loads(body))
        if not self.headers.get("content-type", "").startswith("application/x-www-form-urlencoded"):
            return self.refuse(415, 20415)
        self.answer(dict(urllib.parse.parse_qsl(body, keep_blank_values=True)))

    def control(self, b):
        if self.path == "/__set":
            with lock:
                if b.pop("reset", False):
                    messages.clear(), calls.clear(), blocked.clear()
                    state.update(mode="ok", codes={}, later={}, callbacks="on", seconds=15)
                state.update(b)
            return self.say(200, {})
        account, number = next((sid, n) for sid, v in state["accounts"].items() for n in v["numbers"] if n["phone_number"] == b["to"])
        word = b["body"].strip().upper()
        sid = b.get("sid") or "SM" + uuid.uuid4().hex
        with lock:
            if word in STOP:
                blocked.add((b["to"], b["from"]))
            if word in ("START", "YES", "UNSTOP"):
                blocked.discard((b["to"], b["from"]))
            messages.append({"sid": sid, "to": b["to"], "from": b["from"], "body": b["body"], "direction": "inbound", "status": "received",
                             "date_created": formatdate(usegmt=False), "num_segments": "1"})
        out = {"status": None, "answer": ""}
        if number.get("sms_url"):
            out["status"], out["answer"] = tell(account, number["sms_url"], {
                "ToCountry": "US", "SmsMessageSid": sid, "NumMedia": "0", "SmsSid": sid, "SmsStatus": "received", "Body": b["body"],
                "To": b["to"], "NumSegments": "1", "MessageSid": sid, "AccountSid": account, "From": b["from"], "ApiVersion": "2010-04-01",
                **b.get("more", {})})
        # Twilio texts back what the store's address answered, unless they stopped it.
        words = re.search(r"<Message>(.*?)</Message>", out["answer"] or "", re.S)
        if words and (b["to"], b["from"]) not in blocked:
            with lock:
                messages.append({"sid": "SM" + uuid.uuid4().hex, "to": b["from"], "from": b["to"], "body": words[1], "direction": "outbound-reply",
                                 "status": "sent", "date_created": formatdate(), "num_segments": "1"})
        self.say(200, out)

    def answer(self, f):
        at = urllib.parse.urlsplit(self.path)
        q = dict(urllib.parse.parse_qsl(at.query))
        if at.path == "/__messages":
            return self.say(200, messages)
        if at.path == "/__calls":
            return self.say(200, calls)
        with lock:
            calls.append({"method": self.command, "path": self.path, "form": f, "at": time.time()})
        try:
            sid, token = base64.b64decode(self.headers["Authorization"].split(" ")[1]).decode().split(":")
        except (AttributeError, IndexError, ValueError, TypeError):
            sid = token = ""
        account = state["accounts"].get(sid)
        if not account or account["token"] != token:
            return self.refuse(401, 20003, "Authenticate")
        if at.path == "/messaging/v1/Tollfree/Verifications":
            return self.say(200, {"verifications": account.get("verifications", {}).get(q.get("TollfreePhoneNumberSid"), []), "meta": {}})
        base = "/api/2010-04-01/Accounts/" + sid
        if at.path == base + ".json":
            return self.say(200, {"sid": sid, "type": account.get("type", "Full"), "status": account.get("status", "active"), "friendly_name": "Test"})
        if not at.path.startswith(base + "/"):
            return self.refuse(404, 20404)
        rest = at.path[len(base):]
        shown = lambda n: {"sid": n["sid"], "phone_number": n["phone_number"], "friendly_name": n["phone_number"],
                           "capabilities": {"sms": n.get("sms", True), "voice": True, "mms": False}, "sms_url": n.get("sms_url", ""),
                           "sms_method": "POST", "sms_application_sid": n.get("sms_application_sid", "")}
        if rest == "/IncomingPhoneNumbers.json":
            return self.say(200, {"incoming_phone_numbers": [shown(n) for n in account["numbers"]]})
        one = re.fullmatch(r"/IncomingPhoneNumbers/(PN[0-9a-f]{32})\.json", rest)
        if one:
            n = next((n for n in account["numbers"] if n["sid"] == one[1]), None)
            if not n:
                return self.refuse(404, 20404)
            if self.command == "POST":
                if f.get("SmsUrl") and not re.match(r"https?://", f["SmsUrl"]):
                    return self.refuse(400, 21502)
                with lock:
                    n.update({k: f[v] for k, v in (("sms_url", "SmsUrl"), ("sms_application_sid", "SmsApplicationSid")) if v in f})
            return self.say(200, shown(n))
        if rest != "/Messages.json":
            return self.refuse(404, 20404)
        if self.command == "GET":
            if state["mode"] == "silent":
                return self.dead()
            if state["mode"] == "garbled":
                return self.page()
            found = [m for m in reversed(messages) if q.get("To") in (None, m["to"]) and q.get("From") in (None, m["from"])]
            return self.say(200, {"messages": found[:int(q.get("PageSize", 50))]})
        self.message(sid, account, f)

    def page(self):
        data = b"<html><body>Please wait</body></html>"
        self.send_response(200)
        self.send_header("Content-Type", "text/html")
        self.send_header("Content-Length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def message(self, sid, account, f):
        mode, to = state["mode"], f.get("To", "")
        if mode == "lost":
            return self.dead()
        if mode in ("busy", "down"):
            return self.refuse(*((429, 20429) if mode == "busy" else (503, 20503)))
        if account.get("status", "active") != "active":
            return self.refuse(403, 90010)
        if not re.fullmatch(r"\+[1-9]\d{7,14}", to):
            return self.refuse(400, 21211)
        if not any(n["phone_number"] == f.get("From") and n.get("sms", True) for n in account["numbers"]):
            return self.refuse(400, 21606)
        if not f.get("Body"):
            return self.refuse(400, 21602)
        if len(f["Body"]) > 1600:
            return self.refuse(400, 21617)
        if not 1 <= int(f.get("ValidityPeriod", 14400)) <= 36000:
            return self.refuse(400, 21618)
        if not re.match(r"https?://", f.get("StatusCallback", "http://")):
            return self.refuse(400, 21609)
        if (f["From"], to) in blocked:
            return self.refuse(400, 21610)
        if to in state["codes"]:
            return self.refuse(400, state["codes"][to])
        words = ("Sent from your Twilio trial account - " if account.get("type") == "Trial" else "") + f["Body"]
        m = {"sid": "SM" + uuid.uuid4().hex, "to": to, "from": f["From"], "body": words, "direction": "outbound-api", "status": "queued",
             "date_created": formatdate(), "num_segments": str(1 + len(words) // 161), "validity": f.get("ValidityPeriod"),
             "callback": f.get("StatusCallback")}
        with lock:
            messages.append(m)
        if mode == "hang":
            time.sleep(state["seconds"])
        # When the line died nobody is told either: that is what makes the list the only way to know.
        if mode in ("drop", "hang"):
            return self.dead()
        if mode == "cut":
            self.dead()
            return threading.Thread(target=report, args=(sid, m, f.get("StatusCallback")), daemon=True).start()
        if mode == "garbled":
            return self.page()
        if mode == "broken":
            return self.refuse(500, 20500)
        self.say(201, {**m, "account_sid": sid, "error_code": None})
        threading.Thread(target=report, args=(sid, m, f.get("StatusCallback")), daemon=True).start()

    def log_message(self, *a):
        pass


ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1])), Handler).serve_forever()
