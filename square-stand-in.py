"""Square (port 3203) on good and on bad days, for tests only. Written after Square's public
documentation and its API file; docs/research/square.md says what was read and what Square leaves open.

The real side is at /, the side for test keys at /sandbox. Each knows only its own keys. Two shops are
there from the start, relay_square_fixture_real and relay_square_fixture_test, each with one location
that takes cards in USD. Relay asks this address only for keys that begin with relay_square_fixture.

POST /__shop {key, test, merchant, app, business, locations, ends, scopes}
         adds a key, and the business (merchant) with its locations if it is new. A location is
         {id, name, currency, country, cards, status}; the first is the main one. Returns the shop.
POST /__set {mode, seconds, only, ...}   everything that is not named goes back to how it was at first
  mode   ok       every request works
         slow     done, answered after `seconds`
         lost     done, then the line goes dead
         late     nothing is answered, and it is done after `seconds`, whatever happened meanwhile
         dead     not done, the line goes dead
         hang     not done, and nothing is answered for `seconds`
         rubbish  not done, 200 with a web page
         a number not done, that status with the error Square has for it (401, 403, 404, 408, 409, 429, 500, 503)
         {status, category, code}  not done, just this error
         a list   one for each request that `only` is about, then ok
  only     a regular expression on "METHOD path" (no /sandbox): the other requests work
  becomes  status of the refunds made from now on: PENDING (at first), COMPLETED, REJECTED, FAILED,
           or "refused": the request is a 400 with a FAILED refund beside the error
  lag      seconds before a new payment or refund is in a list
  busy     a second refund of a payment, while one is under way, is refused
  odd      a payment comes back with an error beside it, and is taken back after 3 seconds
  kept     a decline is kept for its idempotency key. At first the key is free again
  stuck    a payment that is to be taken at once stays APPROVED, as Square finishes it "when possible"
  lowers   what goes back also lowers the amount of the payment, as Square's guide says but its example does not
  declined the status of a declined card (402)
  hooks    "auto": news of each change goes out after the answer; "early": before it; "off": no news;
           "refuse": and nobody can subscribe either
POST /__step what happens at Square itself. Returns the payment, refund, shop or location
  {payment, do}  expire (7 days are over), complete, cancel, twin (the same payment once more), dispute,
                 undo (a finished payment is taken back), {days} (so much older)
  {refund, to}   what became of a refund
  {key, do}      replace (the key ends, returns a new one), end, {scopes}
  {location, do} close, open, block, allow (cards), {currency}
POST /__hook {type, id, times, key, url, path}   sends the news about a payment or refund now, as every
         subscription of its shop would get it. `key`: signed with another one, "" for no signature.
         `url`: as if made for that address. `path`: sent there. Returns [{status, body}].
GET /__state   everything that was asked for and done, and every piece of news with its answer
GET /v1/square.js, /v1/card.html   the card field. A test gives them for https://[sandbox.]web.squarecdn.com
usage: python3 -I square-stand-in.py [PORT]
"""
import base64, hashlib, hmac, http.client, json, re, secrets, socket, sys, threading, time
from datetime import datetime, timezone
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import parse_qsl, unquote, urlsplit

lock = threading.RLock()
PAGE = b"<html><body><h1>Bad gateway</h1></body></html>"
# Square's own words are not for anybody's eyes. A test looks for this in what Relay shows.
OWN = "square-own-words"
FIRST = dict(mode="ok", seconds=0, only="", becomes="PENDING", lag=0, busy=False, odd=False, kept=False, stuck=False, lowers=False, declined=402, hooks="auto")
EDIT = ["EDIT_AMOUNT_UP", "EDIT_AMOUNT_DOWN", "EDIT_TIP_AMOUNT_UP", "EDIT_TIP_AMOUNT_DOWN"]
SCOPES = "CUSTOMERS_READ CUSTOMERS_WRITE ITEMS_READ MERCHANT_PROFILE_READ ORDERS_READ ORDERS_WRITE PAYMENTS_READ PAYMENTS_WRITE PAYMENTS_WRITE_IN_PERSON REFUNDS_READ".split()
# The card tokens of Square's documentation. The codes are Relay's reading of words like "Bad CVV".
CARDS = {
    "cnon:card-nonce-ok": "", "cnon:card-edit-not-allowed": "",
    "cnon:card-nonce-declined": "GENERIC_DECLINE", "cnon:card-nonce-insufficient-funds": "INSUFFICIENT_FUNDS",
    "cnon:card-nonce-rejected-cvv": "CVV_FAILURE", "cnon:card-nonce-rejected-postalcode": "ADDRESS_VERIFICATION_FAILURE",
    "cnon:card-nonce-rejected-expiration": "INVALID_EXPIRATION", "cnon:card-nonce-already-used": "CARD_TOKEN_USED",
    "cnon:card-nonce-expired": "CARD_TOKEN_EXPIRED", "cnon:card-nonce-requires-verification": "CARD_DECLINED_VERIFICATION_REQUIRED",
    "cnon:card-nonce-unheard-of": "SOMETHING_NEW",
}
ERRORS = {
    401: ("AUTHENTICATION_ERROR", "UNAUTHORIZED"), 403: ("AUTHENTICATION_ERROR", "INSUFFICIENT_SCOPES"), 404: ("INVALID_REQUEST_ERROR", "NOT_FOUND"),
    408: ("API_ERROR", "REQUEST_TIMEOUT"), 409: ("INVALID_REQUEST_ERROR", "CONFLICT"), 429: ("RATE_LIMIT_ERROR", "RATE_LIMITED"),
    500: ("API_ERROR", "INTERNAL_SERVER_ERROR"), 503: ("API_ERROR", "SERVICE_UNAVAILABLE"),
}
# What Square knows in a body. It has a code for the rest, so a wrong name is found here.
MONEY = {"amount", "currency"}
BODY = {
    "payment": set("""source_id idempotency_key amount_money tip_money app_fee_money app_fee_allocations delay_duration delay_action autocomplete
        order_id customer_id location_id team_member_id reference_id verification_token accept_partial_authorization buyer_email_address
        buyer_phone_number billing_address shipping_address note statement_description_identifier cash_details external_details customer_details
        offline_payment_details""".split()),
    "refund": set("""idempotency_key amount_money app_fee_money app_fee_allocations payment_id destination_id unlinked location_id customer_id reason
        payment_version_token team_member_id cash_details external_details""".split()),
    "subscription": {"id", "name", "enabled", "event_types", "notification_url", "api_version"},
}
S = dict(FIRST, log=[], shops={}, payments={}, refunds={}, subscriptions={}, news=[])
# Kept apart, as nobody needs it from outside: the answers for idempotency keys, and card tokens that were used.
answers, used = {}, set()


class No(Exception):
    """An answer that is a refusal."""

    def __init__(self, status, category, code, field=None, **beside):
        self.status = status
        self.body = {"errors": [{"category": category, "code": code, "detail": f"{OWN}: {code}", **({"field": field} if field else {})}], **beside}


bad = lambda code, field=None, status=400: No(status, "INVALID_REQUEST_ERROR", code, field)
stamp = lambda t: datetime.fromtimestamp(t, timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.") + f"{int(t * 1000) % 1000:03d}Z"
new = lambda n: "".join(secrets.choice("ABCDEFGHJKLMNPQRSTVWXYZ0123456789") for _ in range(n))


def when(v, field):
    try:
        return datetime.fromisoformat(v.replace("Z", "+00:00")).timestamp()
    except ValueError:
        raise bad("INVALID_TIME", field)


def shop(b):
    test = bool(b.get("test"))
    business = next((s for s in S["shops"].values() if s["merchant"] == b.get("merchant")), None)
    n = new(6)
    v = business or {
        "merchant": b.get("merchant") or "ML" + n + "SHOP", "test": test, "business": b.get("business") or "Sunny Side Rentals",
        "app": b.get("app") or ("sandbox-sq0idb-" if test else "sq0idp-") + "fixture" + n,
        "locations": [{"id": l.get("id") or f"L{i}{new(11)}", "name": l.get("name") or f"Location {i + 1}", "currency": l.get("currency", "USD"),
                       "country": l.get("country", "US"), "cards": l.get("cards", True), "status": l.get("status", "ACTIVE")}
                      for i, l in enumerate(b.get("locations") or [{"name": "Main Street"}])],
    }
    v = {**v, "key": b.get("key") or "relay_square_fixture_" + n, "app": b.get("app") or v["app"], "ends": b.get("ends"), "scopes": b.get("scopes") or SCOPES, "over": ""}
    S["shops"][v["key"]] = v
    return v


def news(kind, v, status=None):
    """An event about a payment or refund for each subscription that wants it, as (address, signature key, body, sandbox)."""
    out, name = [], kind.split(".")[0]
    apps = {s["app"] for s in S["shops"].values() if s["merchant"] == v["merchant"]}
    for sub in S["subscriptions"].values():
        if sub["app"] in apps and sub["enabled"] and kind in sub["event_types"]:
            seen = {**shown(v), **({"status": status} if status else {})}
            body = {"merchant_id": v["merchant"], "location_id": v["location_id"], "type": kind, "event_id": secrets.token_hex(16), "created_at": stamp(time.time()),
                    "data": {"type": name, "id": v["id"], "object": {name: seen}}}
            out.append([sub["notification_url"], sub["signature_key"], json.dumps(body), sub["test"]])
    return out


def send(url, key, body, test, to=None, first=None, n=0):
    at = urlsplit(to or url)
    sign = base64.b64encode(hmac.new(key.encode(), (url + body).encode(), hashlib.sha256).digest()).decode()
    head = {"content-type": "application/json", "square-environment": "Sandbox" if test else "Production", "square-initial-delivery-timestamp": first or stamp(time.time())}
    if key:
        head["x-square-hmacsha256-signature"] = sign
    if n:
        head.update({"square-retry-number": str(n), "square-retry-reason": "http_error"})
    try:
        c = http.client.HTTPConnection(at.hostname, at.port or 80, timeout=10)
        c.request("POST", at.path, body, head)
        r = c.getresponse()
        got = {"status": r.status, "body": r.read().decode()}
    except OSError as e:
        got = {"status": 0, "body": str(e)}
    b = json.loads(body)
    with lock:
        S["news"].append({"at": round(time.time(), 2), "type": b["type"], "id": b["data"]["id"], "to": to or url, "again": n, **got})
    return got


def spread(list):
    # Square sends what nobody took once more, after a minute at first. Here it is a second.
    for v in list:
        for n in range(3):
            if n:
                time.sleep(n * n)
            if 200 <= send(*v, first=stamp(time.time()), n=n)["status"] < 300:
                break


def tell(*list):
    """Sends news about what just happened, before the answer or beside it."""
    if S["hooks"] not in ("auto", "early") or not list:
        return
    all = [e for v in list for e in news(*v)]
    t = threading.Thread(target=spread, args=(all,), daemon=True)
    t.start()
    if S["hooks"] == "early":
        waiting.v = [*getattr(waiting, "v", []), t]


waiting = threading.local()


def shown(v):
    """A payment or refund as Square gives it, without what is only kept here."""
    if "payment_id" in v:
        return {k: x for k, x in v.items() if k not in ("merchant", "at", "key") and x is not None}
    out = {k: x for k, x in v.items() if k not in ("merchant", "at", "key", "disputed", "partial") and x is not None}
    refunds = [r for r in S["refunds"].values() if r["payment_id"] == v["id"]]
    back = sum(r["amount_money"]["amount"] for r in refunds if r["status"] in ("COMPLETED", "PENDING"))
    if refunds:
        out["refund_ids"] = [r["id"] for r in refunds]
    if back:
        out["refunded_money"] = {**v["amount_money"], "amount": back}
        if S["lowers"]:
            out["amount_money"] = out["total_money"] = {**v["amount_money"], "amount": v["amount_money"]["amount"] - back}
    return out


def changed(v, **more):
    v.update(more, updated_at=stamp(time.time()))
    if "payment_id" not in v:
        v["version_token"] = new(12)
        v["card_details"]["status"] = {"COMPLETED": "CAPTURED", "APPROVED": "AUTHORIZED", "CANCELED": "VOIDED", "FAILED": "FAILED"}[v["status"]]
        if v["status"] != "APPROVED":
            v.pop("capabilities", None)
    return v


def money(v, field, currency=None):
    if not isinstance(v, dict) or not v:
        raise bad("MISSING_REQUIRED_PARAMETER", field)
    for k in v:
        if k not in MONEY:
            raise bad("UNKNOWN_BODY_PARAMETER", f"{field}.{k}")
    if type(v.get("amount")) is not int:
        raise bad("EXPECTED_INTEGER", field + ".amount")
    if v["amount"] < 1:
        raise bad("VALUE_TOO_LOW", field + ".amount")
    if currency and v.get("currency") != currency:
        raise bad("CURRENCY_MISMATCH", field + ".currency")
    return v


def known(b, kind, within=""):
    for k in b:
        if k not in BODY[kind]:
            raise bad("UNKNOWN_BODY_PARAMETER", within + k)


class Square(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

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

    def handle_all(self):
        raw = self.rfile.read(int(self.headers.get("content-length") or 0)).decode()
        url = urlsplit(self.path)
        if url.path.startswith("/__"):
            waiting.v = []
            try:
                got = getattr(self, "on" + url.path[2:])(json.loads(raw or "{}"))
            except (AttributeError, KeyError, StopIteration, ValueError) as e:
                return self.say(400, {"wrong": repr(e)})
            for t in waiting.v:
                t.join()
            return self.say(200, got)
        if url.path in SCRIPTS:
            return self.say(200, SCRIPTS[url.path].encode(), "text/html" if url.path.endswith("html") else "text/javascript")
        test = url.path.startswith("/sandbox/")
        path = url.path[8:] if test else url.path
        what, key = self.command + " " + path, (self.headers.get("authorization") or "").removeprefix("Bearer ")
        with lock:
            mode = "ok"
            if re.search(S["only"], what):
                mode = S["mode"]
                if isinstance(mode, list):
                    mode = S["mode"].pop(0) if S["mode"] else "ok"
            wait = S["seconds"]
            S["log"].append({"at": round(time.time(), 2), "what": what, "query": url.query, "body": json.loads(raw) if raw.startswith("{") else raw, "key": key,
                             "test": test, "version": self.headers.get("square-version"), "mode": mode})
        if mode == "dead":
            return self.cut()
        if mode == "hang":
            time.sleep(wait)
            return self.cut()
        if mode == "rubbish":
            return self.say(200, PAGE, "text/html")
        if isinstance(mode, dict):
            no = No(mode["status"], mode["category"], mode["code"])
            return self.say(no.status, no.body)
        if str(mode).isdigit():
            no = No(int(mode), *ERRORS[int(mode)])
            return self.say(no.status, no.body)
        if mode == "late":
            time.sleep(wait)
        waiting.v = []
        with lock:
            try:
                out = 200, self.do(path, dict(parse_qsl(url.query)), raw, key, test)
            except No as e:
                out = e.status, e.body
            out = json.loads(json.dumps(out))
        for t in waiting.v:
            t.join()
        if mode == "slow":
            time.sleep(wait)
        if mode in ("lost", "late"):
            return self.cut()
        self.say(*out)

    do_GET = do_POST = do_PUT = do_DELETE = handle_all

    # What a test asks for.
    def on_shop(self, b):
        with lock:
            return shop(b)

    def on_set(self, b):
        with lock:
            assert set(b) <= set(FIRST), b
            S.update(FIRST)
            S.update(b)
        return {}

    def on_state(self, b):
        with lock:
            return {k: [shown(x) for x in v.values()] if k in ("payments", "refunds") else list(v.values()) if isinstance(v, dict) and k != "mode" else v for k, v in S.items()}

    def on_step(self, b):
        do = b.get("do")
        with lock:
            if "refund" in b:
                r = changed(S["refunds"][b["refund"]], status=b["to"])
                tell(("refund.updated", r), ("payment.updated", S["payments"][r["payment_id"]]))
                return shown(r)
            if "location" in b:
                l = next(l for s in S["shops"].values() for l in s["locations"] if l["id"] == b["location"])
                l.update({"close": {"status": "INACTIVE"}, "open": {"status": "ACTIVE"}, "block": {"cards": False}, "allow": {"cards": True}}.get(do) or {"currency": b["currency"]})
                return l
            if "key" in b:
                s = S["shops"][b["key"]]
                if "scopes" in b:
                    s["scopes"] = b["scopes"]
                    return s
                s["over"] = "UNAUTHORIZED" if do == "replace" else "ACCESS_TOKEN_REVOKED"
                return shop({**s, "key": "relay_square_fixture_" + new(8)}) if do == "replace" else s
            p = S["payments"][b["payment"]]
            if "days" in b:
                p["at"] -= b["days"] * 86400
                p["created_at"] = stamp(p["at"])
            elif do == "dispute":
                p["disputed"] = True
            elif do == "twin":
                p = {**json.loads(json.dumps(p)), "id": new(24), "at": time.time(), "created_at": stamp(time.time()), "key": ""}
                S["payments"][p["id"]] = p
                tell(("payment.created", p, "APPROVED"), ("payment.updated", p))
            else:
                changed(p, status={"complete": "COMPLETED", "cancel": "CANCELED", "expire": "CANCELED", "undo": "CANCELED"}[do])
                tell(("payment.updated", p))
            return shown(p)

    def on_hook(self, b):
        with lock:
            v = S["refunds" if b["type"].startswith("refund") else "payments"][b["id"]]
            all = news(b["type"], v, "APPROVED" if b["type"] == "payment.created" else None)
        out = []
        for url, key, body, test in all * b.get("times", 1):
            url = b.get("url", url)
            out.append(send(url, b.get("key", key), body, test, to=b.get("path", url)))
        return out

    # What Square does.
    def do(self, path, query, raw, key, test):
        s = S["shops"].get(key)
        if not s or s["test"] != test:
            raise No(401, *ERRORS[401])
        if s["over"] or (s["ends"] and when(s["ends"], "") < time.time()):
            raise No(401, "AUTHENTICATION_ERROR", s["over"] or "ACCESS_TOKEN_EXPIRED")
        if self.headers.get("square-version") and not re.fullmatch(r"\d{4}-\d\d-\d\d", self.headers["square-version"]):
            raise bad("INVALID_SQUARE_VERSION_FORMAT")
        b = {}
        if raw:
            try:
                b = json.loads(raw)
            except ValueError:
                raise bad("EXPECTED_JSON_BODY")
        parts, how = [unquote(x) for x in path.strip("/").split("/")], self.command
        needs = {"locations": "MERCHANT_PROFILE_READ", "payments": "PAYMENTS_", "refunds": "PAYMENTS_"}.get(parts[1] if len(parts) > 1 else "", "")
        if needs.endswith("_"):
            needs += "READ" if how == "GET" else "WRITE"
        if needs and needs not in s["scopes"]:
            raise No(403, *ERRORS[403])
        if (how, path) == ("POST", "/oauth2/token/status"):
            return {"scopes": s["scopes"], "client_id": s["app"], "merchant_id": s["merchant"], **({"expires_at": s["ends"]} if s["ends"] else {})}
        if parts[:2] == ["v2", "locations"] and how == "GET":
            return self.locations(s, parts[2:])
        if parts[:2] == ["v2", "payments"]:
            if how == "GET":
                return {"payment": shown(self.mine(s, "payments", parts[2]))} if len(parts) == 3 else self.listed(s, "payments", query)
            if how == "POST" and len(parts) == 2:
                return self.once(s, "payment", b, self.pay)
            if how == "POST" and parts[2:] == ["cancel"]:
                self.keyed(b, {"idempotency_key"})
                p = next((p for p in S["payments"].values() if p["merchant"] == s["merchant"] and p["key"] == b["idempotency_key"]), None)
                # Square does not say what this does to a payment that went through. Here: nothing.
                if p and p["status"] == "APPROVED":
                    tell(("payment.updated", changed(p, status="CANCELED")))
                return {}
            if how == "PUT" and len(parts) == 3:
                return self.once(s, "change", {**b, "id": parts[2]}, self.change)
            if how == "POST" and len(parts) == 4 and parts[3] in ("complete", "cancel"):
                return self.end(self.mine(s, "payments", parts[2]), parts[3], b)
        if parts[:2] == ["v2", "refunds"]:
            if how == "GET":
                return {"refund": shown(self.mine(s, "refunds", parts[2]))} if len(parts) == 3 else self.listed(s, "refunds", query)
            if how == "POST" and len(parts) == 2:
                return self.once(s, "refund", b, self.refund)
        if parts[:3] == ["v2", "webhooks", "subscriptions"]:
            return self.subscriptions(s, how, parts[3:], b, query)
        raise No(404, *ERRORS[404])

    def locations(self, s, rest):
        look = lambda l: {"id": l["id"], "name": l["name"], "business_name": s["business"], "status": l["status"], "type": "PHYSICAL", "country": l["country"], "currency": l["currency"],
                          "timezone": "America/New_York", "language_code": "en-US", "created_at": "2024-05-02T14:02:01Z", "merchant_id": s["merchant"],
                          "address": {"address_line_1": "12 Main Street", "locality": "Springfield", "country": l["country"]},
                          # Without any capability Square leaves the whole field out.
                          **({"capabilities": ["CREDIT_CARD_PROCESSING", "AUTOMATIC_TRANSFERS"]} if l["cards"] else {})}
        if not rest:
            return {"locations": [look(l) for l in s["locations"]]}
        l = next((l for l in s["locations"] if rest[0] in (l["id"], "main")), None)
        if not l:
            raise No(404, *ERRORS[404])
        return {"location": look(l)}

    def mine(self, s, kind, id):
        v = S[kind].get(id)
        if not v or v["merchant"] != s["merchant"]:
            raise No(404, *ERRORS[404])
        return v

    def keyed(self, b, names=None):
        for k in b:
            if names and k not in names:
                raise bad("UNKNOWN_BODY_PARAMETER", k)
        k = b.get("idempotency_key")
        if not k:
            raise bad("MISSING_REQUIRED_PARAMETER", "idempotency_key")
        if len(k) > 45:
            raise bad("VALUE_TOO_LONG", "idempotency_key")
        return k

    def once(self, s, kind, b, do):
        """The same idempotency key and body do it once; the key with another body is refused."""
        at, body = (s["merchant"], kind, self.keyed(b)), json.dumps(b, sort_keys=True)
        if at in answers:
            was, ok, out = answers[at]
            if was != body:
                raise bad("IDEMPOTENCY_KEY_REUSED", "idempotency_key")
            if not ok:
                raise out
            # Square gives the first answer again, and not how it stands by now.
            return out
        try:
            out = json.loads(json.dumps(do(s, b)))
            answers[at] = body, True, out
            return out
        except No as e:
            if e.body.get("refund") or (S["kept"] and e.body.get("payment")):
                answers[at] = body, False, e
            raise

    def pay(self, s, b):
        known(b, "payment")
        for k in ("source_id", "amount_money"):
            if not b.get(k):
                raise bad("MISSING_REQUIRED_PARAMETER", k)
        for k, n in (("reference_id", 40), ("note", 500), ("statement_description_identifier", 20)):
            if len(b.get(k) or "") > n:
                raise bad("VALUE_TOO_LONG", k)
        # Without a location the money goes to the main one, so that a forgotten one shows.
        l = next((l for l in s["locations"] if l["id"] == b.get("location_id", s["locations"][0]["id"])), None)
        if not l or l["status"] != "ACTIVE":
            raise bad("INVALID_LOCATION", "location_id")
        amount = money(b["amount_money"], "amount_money", l["currency"])
        if not l["cards"]:
            raise No(403, "INVALID_REQUEST_ERROR", "CARD_PROCESSING_NOT_ENABLED")
        # A token with something behind its name works once, as those of a real card do.
        token, _, own = b["source_id"].partition("#")
        if token not in CARDS:
            raise bad("NOT_FOUND", "source_id", 404)
        no = CARDS[token] or ("CARD_TOKEN_USED" if b["source_id"] in used else "")
        if own:
            used.add(b["source_id"])
        now, auto = time.time(), b.get("autocomplete", True)
        status = "FAILED" if no else "COMPLETED" if auto and not S["stuck"] else "APPROVED"
        p = {
            "id": new(28) + "ZY", "created_at": stamp(now), "updated_at": stamp(now), "amount_money": amount, "total_money": amount, "approved_money": None if no else amount,
            "status": status, "source_type": "CARD", "location_id": l["id"], "order_id": new(27), "reference_id": b.get("reference_id"), "note": b.get("note"),
            "delay_action": b.get("delay_action", "CANCEL"), "delay_duration": "PT168H", "delayed_until": stamp(now + 7 * 86400),
            "card_details": {"status": "FAILED", "entry_method": "KEYED", "cvv_status": "CVV_ACCEPTED", "avs_status": "AVS_ACCEPTED", "statement_description": "SQ *" + s["business"][:20].upper(),
                             "card": {"card_brand": "VISA", "last_4": "1111", "exp_month": 11, "exp_year": 2031, "card_type": "CREDIT", "prepaid_type": "NOT_PREPAID", "bin": "411111",
                                      "fingerprint": "sq-1-" + new(20)}, "card_payment_timeline": {} if no else {"authorized_at": stamp(now)}},
            "application_details": {"square_product": "ECOMMERCE_API", "application_id": s["app"]},
            "capabilities": None if no or auto else [] if token == "cnon:card-edit-not-allowed" else EDIT,
            "merchant": s["merchant"], "at": now, "key": b["idempotency_key"],
        }
        if p["capabilities"] == []:
            p["capabilities"] = None
        if no:
            p["card_details"]["errors"] = [{"category": "PAYMENT_METHOD_ERROR", "code": no, "detail": f"{OWN}: {no}"}]
        S["payments"][p["id"]] = p
        changed(p)
        if no:
            tell(("payment.updated", p))
            raise No(S["declined"], "PAYMENT_METHOD_ERROR", no, payment=shown(p))
        if S["odd"]:
            changed(p, status="APPROVED")
            threading.Timer(3, lambda: self.back(p)).start()
            tell(("payment.created", p))
            return {"payment": shown(p), "errors": [{"category": "API_ERROR", "code": "INTERNAL_SERVER_ERROR", "detail": OWN}]}
        # The first news of a payment always says APPROVED, whatever became of it.
        tell(("payment.created", p, "APPROVED"), *([("payment.updated", p)] if status == "COMPLETED" else []))
        return {"payment": shown(p)}

    def back(self, p):
        with lock:
            waiting.v = []
            tell(("payment.updated", changed(p, status="CANCELED")))

    def held(self, p, token):
        if p["status"] != "APPROVED":
            code = {"COMPLETED": "DELAYED_TRANSACTION_CAPTURED", "CANCELED": "DELAYED_TRANSACTION_CANCELED"}.get(p["status"], "DELAYED_TRANSACTION_FAILED")
            raise No(400, "PAYMENT_METHOD_ERROR", code)
        if token and token != p["version_token"]:
            raise bad("VERSION_MISMATCH", "version_token")

    def change(self, s, b):
        p = self.mine(s, "payments", b.pop("id"))
        self.keyed(b, {"idempotency_key", "payment"})
        v = b.get("payment") or {}
        for k in v:
            if k not in ("amount_money", "tip_money", "version_token"):
                raise bad("UNKNOWN_BODY_PARAMETER", "payment." + k)
        self.held(p, v.get("version_token"))
        amount = money(v.get("amount_money"), "payment.amount_money", p["amount_money"]["currency"])
        if amount["amount"] < p["amount_money"]["amount"] and "EDIT_AMOUNT_DOWN" not in (p.get("capabilities") or []):
            raise bad("BAD_REQUEST", "payment.amount_money")
        if amount["amount"] > p["amount_money"]["amount"]:
            raise bad("AMOUNT_TOO_HIGH", "payment.amount_money")
        tell(("payment.updated", changed(p, amount_money=amount, total_money=amount, approved_money=amount)))
        return {"payment": shown(p)}

    def end(self, p, how, b):
        for k in b:
            if how == "cancel" or k != "version_token":
                raise bad("UNKNOWN_BODY_PARAMETER", k)
        self.held(p, b.get("version_token"))
        tell(("payment.updated", changed(p, status="COMPLETED" if how == "complete" else "CANCELED")))
        return {"payment": shown(p)}

    def refund(self, s, b):
        known(b, "refund")
        if not b.get("payment_id"):
            raise bad("MISSING_REQUIRED_PARAMETER", "payment_id")
        if len(b.get("reason") or "") > 192:
            raise bad("VALUE_TOO_LONG", "reason")
        p = self.mine(s, "payments", b["payment_id"])
        no = lambda code, status=400, **more: No(status, "REFUND_ERROR", code, **more)
        if p["status"] == "APPROVED":
            raise no("REFUND_ERROR_PAYMENT_NEEDS_COMPLETION")
        if p.get("disputed"):
            raise no("PAYMENT_NOT_REFUNDABLE_DUE_TO_DISPUTE", 404)
        if p["status"] != "COMPLETED" or time.time() - p["at"] > 366 * 86400:
            raise no("PAYMENT_NOT_REFUNDABLE")
        amount, all = money(b["amount_money"], "amount_money", p["amount_money"]["currency"]), [r for r in S["refunds"].values() if r["payment_id"] == p["id"]]
        if S["busy"] and any(r["status"] == "PENDING" for r in all):
            raise no("REFUND_ALREADY_PENDING")
        if len(all) >= 20:
            raise no("PAYMENT_NOT_REFUNDABLE")
        if amount["amount"] > p["amount_money"]["amount"] - sum(r["amount_money"]["amount"] for r in all if r["status"] in ("COMPLETED", "PENDING")):
            raise no("REFUND_AMOUNT_INVALID")
        refused, now = S["becomes"] == "refused", time.time()
        r = {"id": p["id"] + "_" + new(43), "status": "FAILED" if refused else S["becomes"], "location_id": p["location_id"], "unlinked": False, "destination_type": "CARD",
             "amount_money": amount, "payment_id": p["id"], "order_id": new(27), "reason": b.get("reason"), "created_at": stamp(now), "updated_at": stamp(now),
             "merchant": s["merchant"], "at": now, "key": b["idempotency_key"]}
        S["refunds"][r["id"]] = r
        if refused:
            raise no("REFUND_DECLINED", refund=shown(r))
        tell(("refund.created", r), ("payment.updated", p))
        return {"refund": shown(r)}

    def listed(self, s, kind, q):
        names = {"begin_time", "end_time", "sort_order", "cursor", "location_id", "limit", "updated_at_begin_time", "updated_at_end_time", "sort_field",
                 *({"total", "last_4", "card_brand", "is_offline_payment"} if kind == "payments" else {"status", "source_type"})}
        for k in q:
            if k not in names:
                raise bad("UNKNOWN_QUERY_PARAMETER", k)
        # Payments are those of the main location when none is named, refunds those of all.
        place = q.get("location_id") or (s["locations"][0]["id"] if kind == "payments" else None)
        if place and place not in [l["id"] for l in s["locations"]]:
            raise bad("INVALID_LOCATION", "location_id")
        now = time.time()
        begin, end = when(q["begin_time"], "begin_time") if "begin_time" in q else now - 365 * 86400, when(q["end_time"], "end_time") if "end_time" in q else now + 1
        if begin > end:
            raise bad("INVALID_TIME_RANGE", "begin_time")
        all = [v for v in S[kind].values() if v["merchant"] == s["merchant"] and place in (None, v["location_id"]) and begin <= v["at"] <= end and v["at"] <= now - S["lag"]]
        if "total" in q:
            all = [v for v in all if str(shown(v)["total_money"]["amount"]) == q["total"]]
        if "status" in q:
            all = [v for v in all if v["status"] == q["status"]]
        all.sort(key=lambda v: v["at"], reverse=q.get("sort_order", "DESC") != "ASC")
        # Three to a page, so that nobody forgets the cursor. It belongs to the question it came with.
        same, start = hashlib.sha256(json.dumps({k: v for k, v in q.items() if k not in ("cursor", "limit", "end_time")}, sort_keys=True).encode()).hexdigest()[:12], 0
        if q.get("cursor"):
            was, _, last = q["cursor"].partition(".")
            if was != same or last not in [v["id"] for v in all]:
                raise bad("INVALID_CURSOR", "cursor")
            start = [v["id"] for v in all].index(last) + 1
        part = all[start:start + min(3, int(q.get("limit") or 100))]
        # An empty list is an empty answer.
        return {**({kind: [shown(v) for v in part]} if part else {}), **({"cursor": f"{same}.{part[-1]['id']}"} if start + len(part) < len(all) else {})}

    def subscriptions(self, s, how, rest, b, q):
        mine = [v for v in S["subscriptions"].values() if v["app"] == s["app"]]
        # The key that signs is only told by the answer about one subscription.
        look = lambda v, key=True: {k: x for k, x in v.items() if k not in ("app", "test") and (key or k != "signature_key")}
        if how == "GET" and not rest:
            for k in q:
                if k not in ("cursor", "include_disabled", "sort_order", "limit"):
                    raise bad("UNKNOWN_QUERY_PARAMETER", k)
            all = [v for v in mine if v["enabled"] or q.get("include_disabled") == "true"]
            i = int(q.get("cursor") or 0)
            return {**({"subscriptions": [look(v, False) for v in all[i:i + 1]]} if all else {}), **({"cursor": str(i + 1)} if i + 1 < len(all) else {})}
        v = b.get("subscription") or {}
        if how in ("POST", "PUT") and rest[1:] != ["signature-key"]:
            known(v, "subscription", "subscription.")
            url = v.get("notification_url", "https://")
            # Square wants https and a public address. The tests of Relay have neither.
            if S["hooks"] == "refuse" or not url.startswith(("https://", "http://127.0.0.1:")):
                raise bad("INVALID_VALUE", "subscription.notification_url")
        if how == "POST" and not rest:
            if len(b.get("idempotency_key") or "") > 45:
                raise bad("VALUE_TOO_LONG", "idempotency_key")
            for k in ("name", "event_types", "notification_url"):
                if not v.get(k):
                    raise bad("MISSING_REQUIRED_PARAMETER", "subscription." + k)
            if len(v["name"]) > 64:
                raise bad("VALUE_TOO_LONG", "subscription.name")
            if len(mine) >= 3:
                raise bad("BAD_REQUEST")
            now = stamp(time.time())
            v = {"id": "wbhk_" + secrets.token_hex(16), "name": v["name"], "enabled": v.get("enabled", True), "event_types": v["event_types"], "notification_url": v["notification_url"],
                 "api_version": v.get("api_version", "2026-11-18"), "signature_key": secrets.token_urlsafe(16), "created_at": now, "updated_at": now, "app": s["app"], "test": s["test"]}
            S["subscriptions"][v["id"]] = v
            return {"subscription": look(v)}
        one = next((x for x in mine if rest and x["id"] == rest[0]), None)
        if not one:
            raise No(404, *ERRORS[404])
        if how == "DELETE":
            del S["subscriptions"][one["id"]]
            return {}
        if how == "POST" and rest[1:] == ["signature-key"]:
            self.keyed(b, {"idempotency_key"})
            one["signature_key"] = secrets.token_urlsafe(16)
            return {"signature_key": one["signature_key"]}
        if how == "PUT":
            one.update({k: x for k, x in v.items() if k != "id"}, updated_at=stamp(time.time()))
        return {"subscription": look(one, how == "GET")}


# The card field of Square in a few lines: a script that puts a frame of its own address on the page.
# What is typed as the number says what becomes of the card; Square's own test numbers are among them.
# "bank" asks a question first, as a bank does, and "never" gives no answer at all.
SCRIPTS = {
    "/v1/square.js": r"""
(() => {
  const home = new URL(document.currentScript.src).origin, test = home.includes("sandbox") || home.includes("127.0.0.1");
  class SquareError extends Error { constructor(name, message) { super(message); this.name = name; } }
  const seen = (window.__square = { made: [], asked: [] });
  window.Square = { payments(app, location) {
    if (!/^(sandbox-sq0idb|sq0idp)-/.test(app || "")) throw new SquareError("InvalidApplicationIdError", "The Payment 'applicationId' option is not in the correct format.");
    if (test !== app.startsWith("sandbox-") && !home.includes("127.0.0.1")) throw new SquareError("ApplicationIdEnvironmentMismatchError", "Wrong environment");
    if (!location) throw new SquareError("InvalidLocationIdError", "No location");
    seen.made.push({ app, location });
    return { setLocale() {}, async card(options) {
      let frame, wait = {}, n = 0;
      const hear = (e) => { if (frame && e.source === frame.contentWindow) { wait[e.data.n]?.(e.data); delete wait[e.data.n]; } };
      const ask = (what) => new Promise((done) => { wait[++n] = done; frame.contentWindow.postMessage({ ...what, n }, "*"); });
      return {
        async attach(at) {
          const box = typeof at === "string" ? document.querySelector(at) : at;
          if (!box) throw new SquareError("ElementNotFoundError", "The element " + at + " was not found.");
          if (frame) throw new SquareError("PaymentMethodAlreadyAttachedError", "Attached already");
          addEventListener("message", hear);
          frame = document.createElement("iframe");
          Object.assign(frame, { src: home + "/v1/card.html", title: "Secure Credit Card Form", className: "sq-card-component" });
          frame.style.cssText = "border:0;width:100%;height:96px;display:block";
          box.append(Object.assign(document.createElement("div"), { className: "sq-card-wrapper" }));
          box.lastChild.append(frame);
          await new Promise((ok, no) => { frame.onload = ok; frame.onerror = no; });
        },
        async tokenize(about) {
          if (!frame) throw new SquareError("PaymentMethodNotAttachedError", "Not attached");
          seen.asked.push(about);
          const { status, token, errors } = await ask({ about });
          return status === "OK" ? { status, token, details: { method: "Card", card: { brand: "VISA", last4: "1111", expMonth: 11, expYear: 2031 }, billing: { postalCode: "94103" } } } : { status, errors };
        },
        async destroy() { frame?.parentNode.remove(); frame = null; removeEventListener("message", hear); return true; },
        async clear() {}, async configure() {}, async focus() {}, addEventListener() {}, removeEventListener() {},
      };
    } };
  } };
})();
""",
    "/v1/card.html": r"""<!doctype html><html lang="en"><title>Card</title><style>body{margin:0;font:16px sans-serif}input{font:inherit;box-sizing:border-box;padding:10px;border:1px solid #bbb;border-radius:6px}
#number{width:100%}.row{display:flex;gap:6px;margin-top:6px}.row input{width:33%}#bank{position:fixed;inset:0;background:#fff;padding:8px}</style>
<input id="number" aria-label="Card number" placeholder="Card number" inputmode="numeric"><div class="row"><input id="date" aria-label="Expiration date" placeholder="MM/YY"><input id="cvv" aria-label="CVV" placeholder="CVV"><input id="zip" aria-label="Postal code" placeholder="ZIP"></div>
<div id="bank" hidden><b>Your bank</b> <button id="yes">It is me</button> <button id="no">No</button></div><script>
const $ = (id) => document.getElementById(id), numbers = { "4111111111111111": "card-nonce-ok", "4000000000000002": "card-nonce-declined", "5105105105105100": "card-edit-not-allowed" };
addEventListener("message", async (e) => {
  if (!e.data?.n) return;
  const say = (v) => e.source.postMessage({ ...v, n: e.data.n }, "*"), typed = $("number").value.replace(/\s/g, "");
  const wrong = (field, message) => say({ status: "Invalid", errors: [{ type: "VALIDATION_ERROR", field, message }] });
  if (typed === "never") return;
  if (!typed) return wrong("cardNumber", "Credit card number is required");
  if (!numbers[typed] && /^\d+$/.test(typed)) return wrong("cardNumber", "Credit card number is not valid");
  if (/^01.?(20)?20$/.test($("date").value)) return wrong("expirationDate", "Expiration date is not valid");
  let kind = numbers[typed] || typed;
  if ($("cvv").value === "911") kind = "card-nonce-rejected-cvv";
  if ($("zip").value === "99999") kind = "card-nonce-rejected-postalcode";
  if (typed === "bank") {
    $("bank").hidden = false;
    kind = await new Promise((ok) => { $("yes").onclick = () => ok("card-nonce-ok"); $("no").onclick = () => ok("card-nonce-requires-verification"); });
    $("bank").hidden = true;
  }
  say({ status: "OK", token: "cnon:" + kind + "#" + Math.random().toString(36).slice(2) });
});
</script></html>""",
}

if __name__ == "__main__":
    shop({"key": "relay_square_fixture_real", "merchant": "MLREALSHOP001", "business": "Sunny Side Rentals", "app": "sq0idp-fixturereal", "locations": [{"id": "LREALMAIN0001", "name": "Main Street"}]})
    shop({"key": "relay_square_fixture_test", "test": True, "merchant": "MLTESTSHOP001", "business": "Default Test Account", "app": "sandbox-sq0idb-fixturetest",
          "locations": [{"id": "LTESTMAIN0001", "name": "Default Test Account"}]})
    ThreadingHTTPServer(("127.0.0.1", int(sys.argv[1]) if len(sys.argv) > 1 else 3203), Square).serve_forever()
