"""Rental agreement test against a real local SignuDoc (run it through agreement-qa.sh).

Drives Relay's /agreement and /sign-hook routes and the real storefront, signs and
declines in SignuDoc's own signing page with a real browser (agreement-sign.mjs), reads
SignuDoc's captured invitation emails, runs the real worker, and checks every result
through Relay, through SignuDoc's API and in the PDFs themselves. The only webhooks the
test writes itself are the forged, stale and expiry cases; they use SignuDoc's
documented envelope as SignuDoc returned it.
"""
import base64, glob, hashlib, hmac, json, os, re, subprocess, sys, time, uuid

SIGNUDOC = os.environ["SIGNUDOC_URL"]
OUTBOX = os.environ["SIGNUDOC_OUTBOX"]
SECRET = os.environ["SIGNUDOC_WEBHOOK_SECRET"]
KEY = os.environ["SIGNUDOC_API_KEY"]

# A business with a store ready to publish (the setup publishing.py uses).
exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:400]))


def call(s, op, **kw):
    r = s.post(url + "/agreement", json=dict(op=op, **kw))
    try:
        return r.status_code, r.json()
    except ValueError:
        return r.status_code, {"raw": r.text[:200]}


def staff(op, oid=None, **kw):
    return call(a, op, space=space, id=oid, rev=get(a, "/api")["rev"], **kw)


def order(oid):
    return next(o for o in get(a, "/api")["orders"] if o["id"] == oid)


def agreement(oid):
    return order(oid).get("agreement") or {}


def envelope(eid):
    return requests.get(f"{SIGNUDOC}/api/v1/envelopes/{eid}", headers={"Authorization": "Bearer " + KEY}).json()


def book(day, who):
    product = get(guest, path)["products"][0]
    r = guest.post(url + path, json=dict(op="request", lines=[dict(product, qty=1)],
                                         start=str(start + datetime.timedelta(days=day)),
                                         end=str(start + datetime.timedelta(days=day + 1)),
                                         name="Casey Renter", email=who))
    return r.json()


def browser(*args):
    try:
        p = subprocess.run(["node", "agreement-sign.mjs", *args], capture_output=True, text=True, timeout=240)
        return json.loads(p.stdout.strip().splitlines()[-1])
    except (ValueError, IndexError, subprocess.TimeoutExpired) as e:
        return {"ok": False, "error": str(e)[-300:]}


def invitation(email):
    """The signing link in SignuDoc's newest captured email to this address."""
    for _ in range(40):
        for name in sorted(glob.glob(os.path.join(OUTBOX, "**", "*.json"), recursive=True), key=os.path.getmtime, reverse=True):
            text = open(name).read()
            if email in text:
                links = re.findall(r'https?://[^\s"\'<>\\]+/sign/[^\s"\'<>\\]+', text)
                if links:
                    return links[0]
        time.sleep(0.5)
    return None


def wait_for(oid, status, seconds=40):
    for _ in range(seconds * 2):
        if agreement(oid).get("status") == status:
            return True
        time.sleep(0.5)
    return False


def webhook(kind, env, msg_id=None, secret=SECRET, stamp=None):
    msg_id = msg_id or "msg_" + uuid.uuid4().hex
    stamp = str(stamp or int(time.time()))
    raw = json.dumps({"type": kind, "timestamp": "2026-12-22T00:00:00Z", "data": {"envelope": env}})
    key = base64.b64decode(secret.split("_", 1)[1])
    sig = base64.b64encode(hmac.new(key, f"{msg_id}.{stamp}.{raw}".encode(), hashlib.sha256).digest()).decode()
    return requests.post(url + "/sign-hook", data=raw, headers={
        "content-type": "application/json", "webhook-id": msg_id, "webhook-timestamp": stamp,
        "webhook-signature": "v1," + sig}).status_code


def text_of(pdf_bytes):
    return subprocess.run(["pdftotext", "-", "-"], input=pdf_bytes, capture_output=True).stdout.decode(errors="replace")


def owner_emails(oid, what):
    return int(sql(f"select count(*) from jobs where space='{space}' and subject ilike '%Rental agreement {what}%booking #{oid}%'"))


admin = requests.Session()
admin.headers.update({"Origin": SIGNUDOC, "Content-Type": "application/json"})
admin.post(SIGNUDOC + "/api/auth/sign-in/email",
           data=json.dumps({"email": "platform@relay.example", "password": "relay test platform password 42"}))


def signudoc_webhook(enabled):
    r = admin.patch(f"{SIGNUDOC}/api/admin/webhooks/{os.environ['SIGNUDOC_WEBHOOK_ID']}", data=json.dumps({"enabled": enabled}))
    return r.status_code


def run_worker():
    env = dict(os.environ, RELAY_RUNTIME="1")
    env.pop("RELAY_BACKUPS", None)
    p = subprocess.run(["node", "server/worker.mjs", "--once"], env=env, capture_output=True, text=True, timeout=180)
    return p.returncode


# ------------------------------------------------------------------ Switching it on
ws = get(a, "/api")["workspace"]
check("workspace knows signing is set up, off by default", ws.get("signing") is True and ws.get("agreements") is False, ws)
code, body = call(a, "switch", space=space, enabled=True)
check("owner switches rental agreements on", code == 200 and get(a, "/api")["workspace"]["agreements"] is True, (code, body))
publish(run("preflight"))

# ------------------------------------------------------------------ A guest books and signs in the real storefront
day = lambda n: str(start + datetime.timedelta(days=n))
shopper = "shopper-" + prefix + "@example.com"
store = browser("store", url + "/?store=" + prefix, "Zoë Renter", shopper, day(40), day(41))
check("guest books in the storefront and signs with the store's own button",
      store.get("ok") and "Agreement signed" in store.get("message", ""), store)
oid = int(store.get("receipt") or 0)
ag = agreement(oid) if oid else {}
check("order shows the agreement signed in the store", ag.get("status") == "signed" and ag.get("delivery") == "embedded", ag)
check("SignuDoc shows the envelope completed", ag and envelope(ag["envelope"]).get("status") == "completed")
signed_pdf = a.get(url + f"/agreement?file=signed&id={oid}")
certificate = a.get(url + f"/agreement?file=certificate&id={oid}")
words = text_of(signed_pdf.content)
check("staff download the signed agreement", signed_pdf.status_code == 200 and signed_pdf.content[:5] == b"%PDF-"
      and "attachment" in signed_pdf.headers.get("content-disposition", ""), signed_pdf.status_code)
check("the signed agreement shows the booking, customer, item and total",
      all(t in words for t in ["Rental agreement", "Booking #%d" % oid, "Zoë Renter", "Tripod", "Total"]), words[:400])
check("the certificate is a different file naming the signer",
      certificate.status_code == 200 and certificate.content != signed_pdf.content and shopper in text_of(certificate.content),
      text_of(certificate.content)[:300])
check("signed copy not available without signing in", new().get(url + f"/agreement?file=signed&id={oid}").status_code in (401, 403))

# ------------------------------------------------------------------ Guest limits
h1, h2 = book(4, "g1-" + prefix + "@example.com")["sign"], book(6, "g2-" + prefix + "@example.com")["sign"]
check("a wrong signing key is refused", call(guest, "embed", **{**h1, "key": "wrong"})[0] == 403)
check("one booking's key cannot open another booking", call(guest, "embed", **{**h2, "key": h1["key"]})[0] == 403)
code, body = call(guest, "embed", **h1)
first = agreement(h1["id"]).get("envelope")
code2, body2 = call(guest, "embed", **h1)
check("guest gets an embedded signing page, and the same agreement when asking again",
      code == 200 and body.get("url", "").startswith(SIGNUDOC + "/embed/sign/") and agreement(h1["id"]).get("envelope") == first
      and code2 == 200, (code, body, code2))
code, body = staff("void", h1["id"])
code2, body2 = call(guest, "embed", **h1)
check("after the owner cancels, the guest cannot start a new one", code == 200 and "contact the store" in body2.get("message", "")
      and agreement(h1["id"]).get("envelope") == first, (code, body, body2))
code, body = call(guest, "email", **h2)
check("a store shown inside another site emails the agreement instead",
      code == 200 and "emailed you" in body.get("message", "") and agreement(h2["id"]).get("delivery") == "email"
      and invitation("g2-" + prefix + "@example.com"), (code, body))
call(a, "switch", space=space, enabled=False)
off = book(8, "off2-" + prefix + "@example.com")
check("with the switch off, bookings get no signing handle", "sign" not in off, off)
call(a, "switch", space=space, enabled=True)

# ------------------------------------------------------------------ Owner emails it; SignuDoc's webhook brings it back
who = "email-" + prefix + "@example.com"
h3 = book(10, who)["sign"]
oid3 = h3["id"]
code, body = staff("send", oid3)
check("owner sends the agreement by email", code == 200 and agreement(oid3).get("delivery") == "email", (code, body))
code, body = call(guest, "embed", **h3)
check("the store points that guest to the email", code == 200 and "emailed you" in body.get("message", ""), (code, body))
signed = browser("email", invitation(who) or "about:blank")
check("customer signs from SignuDoc's invitation email", signed.get("ok"), signed)
check("SignuDoc's webhook alone marks the order signed", wait_for(oid3, "signed"), agreement(oid3))
check("owners are emailed once that it was signed", owner_emails(oid3, "signed") == 1, owner_emails(oid3, "signed"))

# ------------------------------------------------------------------ A missed webhook, recovered by Check status
check("SignuDoc webhook switched off for this part", signudoc_webhook(False) == 200)
who4 = "missed-" + prefix + "@example.com"
oid4 = book(12, who4)["sign"]["id"]
staff("send", oid4)
signed = browser("email", invitation(who4) or "about:blank")
time.sleep(4)
missed = agreement(oid4).get("status")
code, body = staff("sync", oid4)
check("with no webhook the order still says sent; Check status records the signature",
      signed.get("ok") and missed == "sent" and code == 200 and body.get("status") == "signed", (missed, code, body, signed))
signudoc_webhook(True)

# ------------------------------------------------------------------ Webhook safety
env3 = envelope(agreement(oid3)["envelope"])
before = int(sql("select count(*) from failed_hooks"))
check("forged webhook refused", webhook("envelope.voided", {**env3, "status": "voided"},
                                        secret="whsec_" + base64.b64encode(b"x" * 32).decode()) == 400)
check("refused delivery logged for the operator", int(sql("select count(*) from failed_hooks")) == before + 1)
check("stale webhook refused", webhook("signer.viewed", env3, stamp=int(time.time()) - 900) == 400)
late = {**env3, "status": "sent", "signers": [{**env3["signers"][0], "status": "notified", "signedAt": None}]}
check("a late 'viewed' after signing does not undo it",
      webhook("signer.viewed", late) == 200 and agreement(oid3)["status"] == "signed")
replay = "msg_" + uuid.uuid4().hex
check("a replayed delivery is handled once",
      webhook("envelope.completed", env3, msg_id=replay) == 200 and webhook("envelope.completed", env3, msg_id=replay) == 200
      and sql(f"select count(*) from events where id='signudoc:{replay}'") == "1" and owner_emails(oid3, "signed") == 1)
check("other event types are ignored", webhook("envelope.sent", {**env3, "status": "voided"}) == 200
      and agreement(oid3)["status"] == "signed")

# ------------------------------------------------------------------ Decline
who5 = "decline-" + prefix + "@example.com"
oid5 = book(14, who5)["sign"]["id"]
staff("send", oid5)
declined = browser("decline", invitation(who5) or "about:blank", "Dates are wrong")
check("customer declines in SignuDoc; the order shows why and owners are told",
      declined.get("ok") and wait_for(oid5, "declined") and agreement(oid5).get("reason") == "Dates are wrong"
      and owner_emails(oid5, "declined") == 1, (declined, agreement(oid5)))
code, body = staff("send", oid5)
check("a declined agreement can be sent again", code == 200 and agreement(oid5)["round"] == 2, (code, body))

# ------------------------------------------------------------------ Expiry, then a deadline extended in SignuDoc
oid6 = book(16, "expiry-" + prefix + "@example.com")["sign"]["id"]
staff("send", oid6)
env6 = envelope(agreement(oid6)["envelope"])
webhook("envelope.expired", {**env6, "expired": True})
expired = agreement(oid6).get("status")
webhook("envelope.completed", {**env6, "status": "completed", "expired": False, "completedAt": "2026-12-23T10:00:00Z"})
check("an expired agreement signed after its deadline is extended is recorded",
      expired == "expired" and agreement(oid6).get("status") == "signed", (expired, agreement(oid6)))

# ------------------------------------------------------------------ A canceled booking: the worker voids its agreement
oid7 = book(18, "cancel-" + prefix + "@example.com")["sign"]["id"]
staff("send", oid7)
env7 = agreement(oid7)["envelope"]
# Sent directly: the shared helpers' post() reads a "status" argument as the expected HTTP code.
canceled = a.post(url + "/api", json=dict(op="status", workspace=space, rev=get(a, "/api")["rev"], id=oid7, status="Canceled"))
check("staff cancel the booking", canceled.status_code == 200 and order(oid7)["status"] == "Canceled", canceled.text[:200])
code = run_worker()
check("after a booking is canceled, the worker voids its agreement at SignuDoc",
      code == 0 and envelope(env7).get("status") == "voided" and agreement(oid7).get("status") == "voided",
      (code, envelope(env7).get("status"), agreement(oid7)))

# ------------------------------------------------------------------ Booking edited after signing
o3 = order(oid3)
write(a, "order", id=oid3, c=o3["c"], lines=[{"id": l["id"], "qty": l["qty"]} for l in o3["lines"]],
      start=o3["start"], end=str(datetime.date.fromisoformat(o3["end"]) + datetime.timedelta(days=1)))
check("editing the booking after signing marks the agreement out of date", agreement(oid3).get("outdated") is True, agreement(oid3))
code, body = staff("send", oid3)
check("an updated agreement can then be sent", code == 200 and agreement(oid3)["round"] == 2
      and agreement(oid3)["status"] == "sent" and not agreement(oid3).get("outdated"), (code, body, agreement(oid3)))
code, body = staff("send", oid3)
check("but not a second one while it is out", code == 409, (code, body))
code, body = staff("void", oid3)
check("canceling voids it at SignuDoc", code == 200 and envelope(agreement(oid3)["envelope"]).get("status") == "voided", (code, body))

# ------------------------------------------------------------------ Retried sends get the same envelope
check("the agreement PDF is byte-for-byte the same on every build (so retries reuse the envelope)",
      subprocess.run(["node", "--input-type=module", "-e",
                      "import {agreementPdf} from './server/agreement-pdf.mjs';import {createHash} from 'node:crypto';"
                      "const w={data:{settings:{name:'S',currency:'USD'},people:[{id:1,name:'A',email:'a@b.c'}]}};"
                      "const o={id:1,c:1,created:'2026-12-22',start:'2027-01-01',end:'2027-01-02',tax:0,lines:[{id:1,name:'T',qty:1,rate:100,days:1}]};"
                      "const h=async()=>createHash('sha256').update((await agreementPdf(w,o)).pdf).digest('hex');"
                      "const x=await h();await new Promise(r=>setTimeout(r,1100));console.log(x===await h())"],
                     capture_output=True, text=True).stdout.strip().endswith("true"))

passed = sum(results)
print(f"\n{passed}/{len(results)} agreement checks passed")
sys.exit(0 if passed == len(results) else 1)
