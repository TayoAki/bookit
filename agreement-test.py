"""Rental agreement test against a real local SignuDoc (run it through agreement-qa.sh).

Drives Relay's /agreement and /sign-hook routes and the real storefront, signs and
declines in SignuDoc's own signing page with a real browser (agreement-sign.mjs), reads
SignuDoc's captured invitation emails, runs the real worker, and checks every result
through Relay, through SignuDoc's API and in the PDFs themselves. The only webhooks the
test writes itself are the forged, stale and expiry cases; they use SignuDoc's
documented envelope as SignuDoc returned it.
"""
import base64, glob, hashlib, hmac, json, os, re, subprocess, sys, time, uuid
from zoneinfo import ZoneInfo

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


def js_total(o):
    return int(subprocess.run(["node", "--no-warnings", "--input-type=module", "-e",
                               "import {total} from './app/lib.js'; import fs from 'node:fs'; console.log(total(JSON.parse(fs.readFileSync(0, 'utf8'))))"],
                              input=json.dumps(o), capture_output=True, text=True, check=True).stdout)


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
    # The same settings test.sh gives the web service: the worker makes payment links.
    env = dict(os.environ, RELAY_RUNTIME="1", RELAY_ORIGIN=url,
               STRIPE_SECRET_KEY="sk_test_relay_fixture", STRIPE_WEBHOOK_SECRET="whsec_fixture")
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
# On a store's own address (domains-qa.sh has the rest of them) SignuDoc cannot be framed either.
h_own, own = book(22, "own-" + prefix + "@example.com")["sign"], prefix + ".rent.sunnyside.com"
there = lambda: requests.post(url + "/agreement", json=dict(op="embed", **h_own), headers={"Host": own, "Origin": "https://" + own})
refused = there()
sql(f"insert into store_domains(space,host,proof,state) values('{space}','{own}',now(),'live')")
r = there()
sql(f"delete from store_domains where space='{space}'")
check("another website cannot start an agreement", refused.status_code == 403, refused.text)
check("on the store's own address the agreement is emailed", r.status_code == 200 and "emailed you" in r.json().get("message", "") and "url" not in r.json()
      and agreement(h_own["id"]).get("delivery") == "email" and invitation("own-" + prefix + "@example.com"), r.text)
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
check("forged webhook refused", webhook("envelope.voided", {**env3, "status": "voided"},
                                        secret="whsec_" + base64.b64encode(b"x" * 32).decode()) == 400)
check("refused delivery logged for the operator", sql("select count(*) from failed_hooks where kind='Agreements, wrong signature' and at>now()-interval '20 seconds'") == "1")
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

# One store whose orders cannot be read is no reason to leave those of all others.
oid7b = book(18, "cancelb-" + prefix + "@example.com")["sign"]["id"]
staff("send", oid7b)
a.post(url + "/api", json=dict(op="status", workspace=space, rev=get(a, "/api")["rev"], id=oid7b, status="Canceled"))
sql(f"insert into spaces(slug,data) values('{prefix}-odd','{{\"settings\":{{}},\"__keys\":5}}')")
run_worker()
sql(f"delete from spaces where slug='{prefix}-odd'")
check("the worker follows up without reading every order of every store", agreement(oid7b).get("status") == "voided", agreement(oid7b))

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

# ------------------------------------------------------------------ The store's own contract, written in the editor
p = subprocess.run(["node", "contract-editor.mjs", json.dumps({"url": url, "space": space, "cookies": [
    {"name": c.name, "value": c.value, "url": url} for c in a.cookies]})], capture_output=True, text=True, timeout=120)
wrote = json.loads(p.stdout.strip().splitlines()[-1])
check("an owner writes a contract in the editor with no errors on the page",
      wrote["ok"] and not wrote["problems"] and wrote.get("savedBeforeSaving") == 0, {k: v for k, v in wrote.items() if k not in ("preview", "contract")})
flat = lambda n: n.get("text") or ("{%s}" % n["attrs"]["name"] if n["type"] == "field" else
                                   "".join(flat(c) for c in n.get("content", [])) + ("" if n["type"] == "paragraph" else "|"))
blocks = wrote.get("contract", {"body": {"content": []}})["body"]["content"]
kinds = [b["type"] for b in blocks]
check("what they typed is kept: title, bold booking detail, nested list, merged table heading, page break",
      kinds[:6] == ["heading", "paragraph", "orderedList", "table", "pageBreak", "paragraph"]
      and blocks[0]["attrs"] == {"level": 1, "textAlign": "center"}
      and blocks[1]["content"][1] == {"type": "field", "attrs": {"name": "customer_name"}, "marks": [{"type": "bold"}]}
      and blocks[2]["content"][0]["content"][1]["type"] == "orderedList"
      and blocks[3]["content"][0]["content"][0]["attrs"]["colspan"] == 2 and "Late returnUSD 40 a day" in flat(blocks[3]).replace("|", ""), blocks[:6])
check("pasting from a word processor keeps what prints and drops links, pictures and nesting",
      "Pasted bold and a link" in [flat(b) for b in blocks] and "Quoted text" in [flat(b) for b in blocks]
      and kinds.count("table") == 4 and "example.com" not in json.dumps(blocks), blocks[6:])
shown = " ".join(text_of(base64.b64decode(wrote.get("preview", ""))).split())
check("the preview shows it before it is saved", all(t in shown for t in ["House rules", "Agreed with Sample Customer for booking 1000.", "Even indoors", "Pasted point"]), shown)
check("tables and page breaks cannot go inside a list", wrote.get("nestedTools") == {"table": True, "pageBreak": True})
check("unsaved changes are asked about, and reopening and saving changes nothing",
      wrote.get("stayed") and wrote.get("questions") == ["confirm"] * 2 and wrote.get("asked") == 2 and wrote.get("reopened") and wrote.get("sameAfterReopening"), wrote.get("questions"))
check("pressing Escape again and again, or the browser's Back, asks too and keeps the text",
      wrote.get("stayedAfterMany") and wrote.get("stayedAfterBack"))
check("nobody can leave during a save, and a save that is lost leaves the text unsaved",
      wrote.get("heldWhileSaving") and wrote.get("askedAfterLostSave"))
check("Back goes from the contract to the list to Settings, and closing leaves no extra step",
      wrote.get("backToSettings") and wrote.get("backLeavesSettings"))
check("a contract changed elsewhere is not overwritten, and the text on screen stays",
      "changed or removed somewhere else" in wrote.get("conflict", "") and wrote.get("keptMine"), wrote.get("conflict"))
who5 = "contract-" + prefix + "@example.com"
oid5 = book(20, who5)["sign"]["id"]
code, body = staff("send", oid5)
signed = browser("email", invitation(who5) or "about:blank")
wait_for(oid5, "signed")
copy = lambda: " ".join(text_of(a.get(url + f"/agreement?file=signed&id={oid5}").content).split())
words = copy()
check("the customer signs the store's contract, filled in for their booking",
      code == 200 and signed.get("ok") and all(t in words for t in ["House rules", f"Agreed with Casey Renter for booking {oid5}.", "USD 40 a day", "After the break", "Customer signature"]),
      (code, body, signed, words))
contract = next(c for c in get(a, "/contract")["contracts"])
gone = a.post(url + "/contract", json=dict(op="remove", space=space, id=contract["id"], rev=contract["rev"]))
check("deleting the contract later leaves the signed document as it was", gone.ok and get(a, "/contract")["contracts"] == [] and copy() == words, gone.text)
o5 = order(oid5)
write(a, "order", id=oid5, c=o5["c"], lines=[{"id": l["id"], "qty": l["qty"]} for l in o5["lines"]], start=o5["start"], end=o5["end"])
same_terms = agreement(oid5).get("outdated")
write(a, "order", id=oid5, c=o5["c"], lines=[{"id": l["id"], "qty": l["qty"]} for l in o5["lines"]], start=o5["start"], end=o5["end"],
      delivery=True, address="9 New Street")
check("a new delivery address marks the agreement out of date; saving with no change does not", not same_terms and agreement(oid5).get("outdated") is True,
      (same_terms, agreement(oid5)))

# ------------------------------------------------------------------ Signed quotes
def its_day(at=None):
    """The day it is, or was at a time, for the store: in New York unless its owner says otherwise."""
    return str((at or datetime.datetime.now(datetime.timezone.utc)).astimezone(ZoneInfo("America/New_York")).date())


# Stripe connected (onboarding finished), so an accepted quote asks for payment.
sql(f"""update spaces set prefs = prefs || '{{"ready": true, "account": "acct_quotes"}}' where id='{space}'""")
tripod = get(guest, path)["products"][0]["id"]


def day(offset):
    return str(start + datetime.timedelta(days=offset))


def draft(offset, tag, **kw):
    """An owner's draft booking for the tripod, `offset` days after the test's start."""
    who = f"quote-{tag}-{prefix}@example.com"
    write(a, "order", c=-1, name="Quinn Quote", email=who, lines=[{"id": tripod, "qty": 1}],
          start=day(offset), end=day(offset + 1), draft=True, **kw)
    return get(a, "/api")["orders"][0]["id"], who


def edit_end(oid, offset):
    o = order(oid)
    write(a, "order", id=oid, c=o["c"], lines=[{"id": tripod, "qty": 1}], start=o["start"], end=day(offset), draft=True)


def set_status(oid, status):
    # Sent directly: the shared helpers' post() reads a "status" argument as the expected HTTP code.
    return a.post(url + "/api", json=dict(op="status", workspace=space, rev=get(a, "/api")["rev"], id=oid, status=status)).status_code


def mails(to, subject):
    """Bodies of the emails queued for this address whose subject contains `subject`."""
    rows = sql("select coalesce(json_agg(body), '[]') from jobs where space='%s' and recipient='%s' and position('%s' in subject) > 0"
               % (space, to, subject))
    return json.loads(rows)


def owner_mail(oid, what):
    return mails(email, f"Quote {what} · booking #{oid}")


def sign(who):
    return browser("email", invitation(who) or "about:blank")


def quoted(offset, tag, **kw):
    """A draft, sent as a quote."""
    oid, who = draft(offset, tag, **kw)
    code, body = staff("quote", oid)
    assert code == 200, (tag, code, body)
    return oid, who


def sign_all(*pairs, status="signed"):
    """Signs these quotes in separate browsers at once and waits for SignuDoc's webhooks."""
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        done = dict(zip([oid for oid, _ in pairs], pool.map(lambda pair: sign(pair[1]), pairs)))
    for oid, _ in pairs:
        if status:
            wait_for(oid, status)
    return done


def stripe_rules(*rules):
    requests.post("http://127.0.0.1:3190/__overlay", json={"rules": list(rules)}).raise_for_status()


def hold_until(oid, seconds):
    """Moves the payment link's next attempt to `seconds` from now."""
    at = int((time.time() + seconds) * 1000)
    sql(f"update orders set record=jsonb_set(record,'{{agreement,payAt}}','{at}') where space='{space}' and id={oid}")


def balance(oid):
    """The order's total less what is paid, worked out here from its lines, fee, discount and tax."""
    o = order(oid)
    pdf = text_of(a.get(url + f"/agreement?file=signed&id={oid}").content)
    amounts = re.findall(r"USD\s?([\d,]+\.\d\d)|\$([\d,]+\.\d\d)", pdf)
    return o, pdf, {round(float((x or y).replace(",", "")) * 100) for x, y in amounts}


# --- Sent, signed, reserved, paid for
q1, who = draft(50, "main")
check("owner's draft booking is a draft", order(q1)["status"] == "Draft", order(q1)["status"])
code, body = staff("send", q1)
check("a rental agreement cannot be sent for a draft", code in (404, 409), (code, body))
code, body = staff("quote", q1)
aq = agreement(q1)
check("owner sends the draft as a quote, valid for 14 days", code == 200 and aq.get("kind") == "quote"
      and aq.get("validUntil") == its_day(datetime.datetime.fromisoformat(envelope(aq["envelope"])["expiresAt"].replace("Z", "+00:00")))
      and (datetime.date.fromisoformat(aq["validUntil"]) - datetime.date.fromisoformat(its_day())).days in (13, 14)
      and "quote" in envelope(aq["envelope"]).get("title", "").lower(), (code, body, aq))
# These do not affect one another, so their customers sign at the same time. Each is
# checked in its own section below.
q2, who2 = quoted(52, "retry")
q3, who3 = quoted(54, "recover")
q4, who4 = quoted(56, "gone")
q6, who6 = quoted(60, "unavailable")
book(60, "first-" + prefix + "@example.com")  # someone else books the only tripod first
q7, who7 = quoted(62, "edited")
old7 = agreement(q7)["envelope"]
edit_end(q7, 64)
write(a, "coupons", name="ONCEONLY", kind="Percentage", value=1000, minimum=0, scope="All products", ids=[], limit=1, enabled=True)
q10, who10 = quoted(70, "coupon-a", code="ONCEONLY")
q11, who11 = quoted(72, "coupon-b", code="ONCEONLY")
q12, who12 = quoted(74, "by-hand")
reserved = set_status(q12, "Reserved")
q13, who13 = quoted(76, "canceled")
canceled13 = set_status(q13, "Canceled")
done = sign_all((q1, who), (q2, who2), (q3, who3), (q4, who4), (q6, who6), (q7, who7), (q10, who10), (q12, who12), (q13, who13))
signed = done[q1]
check("customer signs the quote from SignuDoc's email", signed.get("ok"), signed)
check("SignuDoc's webhook records the acceptance", wait_for(q1, "signed"), agreement(q1))
o, aq = order(q1), agreement(q1)
check("accepting the quote reserves the booking", o["status"] == "Reserved" and aq.get("accepted") == "reserved", (o["status"], aq))
check("the customer is told once that the booking is reserved", len(mails(who, "Booking confirmed")) == 1, mails(who, "Booking confirmed"))
check("the owner is told it was accepted and is reserved",
      len(owner_mail(q1, "accepted")) == 1 and "now reserved" in owner_mail(q1, "accepted")[0], owner_mail(q1, "accepted"))
check("the payment link waits for the worker", aq.get("payment") == "pending" and not o.get("checkout"), aq)
# Canceled before the worker's next pass, so its link must not go out. The two whose Stripe
# calls are to fail wait until their section.
canceled4 = set_status(q4, "Canceled")
hold_until(q2, 3600)
hold_until(q3, 3600)
code = run_worker()
o, quote_pdf, amounts = balance(q1)
link = o.get("checkout") or {}
check("the worker emails the customer a payment link for exactly the signed total",
      code == 0 and agreement(q1).get("payment") == "sent" and link.get("url", "").startswith("https://")
      and link["amount"] == aq["quoted"]["total"] and link["amount"] in amounts and not link.get("hold")
      and len(mails(who, "Payment link")) == 1 and link["url"] in mails(who, "Payment link")[0]
      and f"{link['amount'] / 100:.2f}" in mails(who, "Payment link")[0], (code, agreement(q1), link, amounts, mails(who, "Payment link")))
run_worker()
check("a second worker pass sends no second link", len(mails(who, "Payment link")) == 1)
webhook("envelope.completed", envelope(aq["envelope"]))
check("the same acceptance arriving again changes nothing",
      len(owner_mail(q1, "accepted")) == 1 and len(mails(who, "Booking confirmed")) == 1 and agreement(q1).get("payment") == "sent", agreement(q1))
flat = " ".join(quote_pdf.split())
check("the signed quote reads as a quote with its validity", "Quote" in flat and "valid for 14 days" in flat
      and "accepts it and books the rental" in flat and "Rental agreement" not in flat, flat[:400])
code, body = staff("quote", q1)
check("a booking that is no longer a draft takes no quote", code == 409, (code, body))

# --- Stripe down, then back; a booking canceled before its link went out
signed = done[q2]
hold_until(q2, -1)
sql(f"""update orders set record=record||'{{"awaiting":{{"op":"refund","at":{int(time.time() * 1000)}}}}}' where space='{space}' and id={q2}""")
run_worker()
check("while Stripe has not answered about a payment, the link waits", agreement(q2).get("payment") == "pending" and not agreement(q2).get("payTries"), agreement(q2))
sql(f"update orders set record=record-'awaiting' where space='{space}' and id={q2}")
hold_until(q2, -1)
stripe_rules({"method": "POST", "path": r"^/v1/checkout/sessions$", "error": {"type": "invalid_request_error", "message": "Down."}})
run_worker()
first = agreement(q2)
run_worker()
again = agreement(q2)
check("when Stripe refuses, the booking stays reserved and the link waits before a retry",
      signed.get("ok") and order(q2)["status"] == "Reserved" and first.get("payment") == "pending" and first.get("payTries") == 1
      and first["payAt"] > time.time() * 1000 and again.get("payTries") == 1, (signed, first, again))
for _ in range(4):
    hold_until(q2, -1)
    run_worker()
check("after five tries the owner is told to make the link by hand",
      agreement(q2).get("payment") == "failed" and len(mails(email, f"Payment link not sent · booking #{q2}")) == 1, agreement(q2))
stripe_rules()
hold_until(q3, -1)
stripe_rules({"method": "POST", "path": r"^/v1/checkout/sessions$", "error": {"type": "invalid_request_error", "message": "Down."}})
run_worker()
stripe_rules()
hold_until(q3, -1)
run_worker()
check("a link that failed once goes out on the retry", agreement(q3).get("payment") == "sent" and len(mails(who3, "Payment link")) == 1, agreement(q3))
check("a booking canceled before its link went out gets none",
      canceled4 == 200 and agreement(q4).get("payment") == "none" and not order(q4).get("checkout") and not mails(who4, "Payment link"),
      (canceled4, agreement(q4)))

# --- Declined
q5, who = draft(58, "decline")
staff("quote", q5)
declined = browser("decline", invitation(who) or "about:blank", "Too expensive")
check("a declined quote leaves the draft as it was and tells the owner why",
      declined.get("ok") and wait_for(q5, "declined") and order(q5)["status"] == "Draft"
      and len(owner_mail(q5, "declined")) == 1 and "Too expensive" in owner_mail(q5, "declined")[0],
      (declined, agreement(q5), order(q5)["status"]))

# --- The customer is erased: why they said no goes, and a quote that is still out can no longer be signed
erase = lambda oid: write(a, "erase", id=order(oid)["c"])
sql(f"update jobs set sent=now() where space='{space}' and subject like '%#{q5}'")
erase(q5)
check("erasing a customer takes the reason they typed, also from what the owner was told",
      agreement(q5)["status"] == "declined" and "Too expensive" not in json.dumps(order(q5)) and not owner_mail(q5, "declined"), agreement(q5))
gone, who = draft(59, "erased")
staff("quote", gone)
erase(gone)
run_worker()
check("and voids the quote they were sent", agreement(gone)["status"] == "voided" and envelope(agreement(gone)["envelope"])["status"] == "voided", agreement(gone))

# --- Accepted, but the booking cannot be made as signed
def held(oid, who, why):
    """The acceptance is on record, the draft is untouched, and customer and owner are told."""
    ag, told = agreement(oid), owner_mail(oid, "accepted")
    return (ag.get("status") == "signed" and ag.get("accepted") == "unconfirmed" and why in ag.get("problem", "")
            and order(oid)["status"] == "Draft" and not ag.get("payment")
            and len(told) == 1 and why in told[0] and "now reserved" not in told[0]
            and len(mails(who, "the store will contact you")) == 1 and not mails(who, "Booking confirmed"))


signed = done[q6]
check("a quote accepted after the item is gone is recorded, not reserved, and the owner is told which item",
      signed.get("ok") and held(q6, who6, "Insufficient availability: "), (signed, agreement(q6), owner_mail(q6, "accepted")))

signed = done[q7]
check("a customer who signs the quote from before an edit is not booked on the new terms",
      signed.get("ok") and held(q7, who7, "changed after this quote was sent"), (signed, agreement(q7)))
code, body = staff("quote", q7)
history = order(q7).get("signedDocs") or []
earlier = text_of(a.get(url + f"/agreement?file=signed&id={q7}&round=1").content)
check("an updated quote can follow, and the one they signed stays downloadable",
      code == 200 and agreement(q7)["round"] == 2 and agreement(q7)["status"] == "sent" and not agreement(q7).get("outdated")
      and [h["envelope"] for h in history] == [old7] and "Quote" in earlier, (code, body, history, earlier[:100]))

q8, who = draft(66, "price")
staff("quote", q8)
before = agreement(q8)["quoted"]
tax = sql(f"select data->'settings'->'tax' from spaces where id='{space}'")
sql(f"update spaces set data=jsonb_set(data,'{{settings,tax}}','19') where id='{space}'")
signed = sign(who)
wait_for(q8, "signed")
check("a price that changed after the quote is not charged: the owner sees both totals",
      signed.get("ok") and held(q8, who, "Prices changed") and f"{before['total'] / 100:.2f}" in agreement(q8)["problem"]
      and not order(q8).get("checkout"), (signed, before, agreement(q8)))
q9, who = draft(68, "stale")
code, body = call(a, "quote", space=space, rev=1, id=q9)
check("a page that is behind is told so when it sends a quote", code == 409 and body.get("changed") is True, (code, body))
sql(f"update spaces set data=jsonb_set(data,'{{settings,tax}}','{tax}') where id='{space}'")
code, body = staff("quote", q9)
check("a draft whose prices are out of date cannot be quoted until it is saved again",
      code == 409 and "save" in body.get("error", "").lower() and not agreement(q9), (code, body))

# --- The store acts while the quote is out
signed = done[q12]
check("reserved by hand first: the signature is recorded, the customer is told once and gets the payment link",
      reserved == 200 and agreement(q12).get("accepted") == "reserved" and len(mails(who12, "Booking confirmed")) == 1
      and agreement(q12).get("payment") == "sent" and len(mails(who12, "Payment link")) == 1, (reserved, signed, agreement(q12)))
signed = done[q13]
check("signed after the store canceled: nothing is booked and the owner is told",
      canceled13 == 200 and signed.get("ok") and order(q13)["status"] == "Canceled" and agreement(q13).get("accepted") == "unconfirmed"
      and "canceled before" in (owner_mail(q13, "accepted") or [""])[0] and not mails(who13, "Booking confirmed"), (canceled13, signed, agreement(q13)))

# --- A missed webhook
signudoc_webhook(False)
q14, who14 = quoted(78, "missed")
q15, who15 = quoted(80, "missed-edit")
edit_end(q15, 82)
done = sign_all((q14, who14), (q15, who15), status=None)
signed = done[q14]
missed = agreement(q14)["status"]
code, body = staff("void", q14)
check("a signature whose webhook was missed is recorded, not lost, when the store tries to cancel the quote",
      signed.get("ok") and missed == "sent" and code == 409 and agreement(q14)["status"] == "signed"
      and order(q14)["status"] == "Reserved", (signed, missed, code, body, agreement(q14)))
signed = done[q15]
code, body = staff("quote", q15)
check("nor when an updated quote replaces it", signed.get("ok") and code == 200 and agreement(q15)["round"] == 2
      and len(order(q15).get("signedDocs") or []) == 1 and len(owner_mail(q15, "accepted")) == 1, (signed, code, body, order(q15).get("signedDocs")))
signudoc_webhook(True)

q16, who16 = quoted(84, "replace")
old = agreement(q16)["envelope"]
edit_end(q16, 86)
flagged = agreement(q16).get("outdated")
code, body = staff("quote", q16)
check("editing a draft marks its quote out of date, and an updated one replaces it at SignuDoc",
      flagged is True and code == 200 and agreement(q16)["round"] == 2 and agreement(q16)["status"] == "sent"
      and envelope(old).get("status") == "voided", (flagged, code, body, agreement(q16)))
webhook("envelope.expired", {**envelope(agreement(q16)["envelope"]), "expired": True})
check("an expired quote leaves the draft as it was and tells the owner", agreement(q16)["status"] == "expired"
      and order(q16)["status"] == "Draft" and len(owner_mail(q16, "expired")) == 1, agreement(q16))

# --- A customer who left the store page signs from the payment link in their email
who_link = "link-" + prefix + "@example.com"
oid_link = book(86, who_link)["sign"]["id"]
pay_key = re.search(r"/balance\?store=[\w-]+#\d+\.(\w+)", mails(who_link, "")[0]).group(1)
code, body = call(guest, "embed", slug=h1["slug"], id=oid_link, key=pay_key)
check("the key in an emailed payment link opens that booking's agreement for signing",
      code == 200 and body.get("url", "").startswith(SIGNUDOC + "/embed/sign/"), (code, body))
check("that key cannot open another booking's agreement", call(guest, "embed", slug=h1["slug"], id=h2["id"], key=pay_key)[0] == 403)

# --- Whoever has not signed yet reads so, after paying too, and finds the button there
UNSIGNED = "Your rental agreement is not signed yet."
write(a, "settings", name=get(a, "/api")["settings"]["name"], open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email, accounts="Optional",
      registration=True, **{"day" + str(i): True for i in range(7)})
if order(oid_link)["status"] == "Requested":
    set_status(oid_link, "Reserved")
note = (mails(who_link, "Booking confirmed") or [""])[0]
check("the email that confirms a booking says the agreement is still to be signed, with the page to do it", UNSIGNED in note and "Sign and pay by card" in note and "/balance?store=" in note, note)
write(a, "payment", id=oid_link, amount=js_total(order(oid_link)) - order(oid_link)["paid"], method="Cash")
note = (mails(who_link, "Payment received") or [""])[0]
check("so does the one about a payment, when nothing is left to pay", UNSIGNED in note and "Read and sign the rental agreement" in note and "/balance?store=" in note, note)
at = dict(slug=h1["slug"], id=oid_link, key=pay_key)
r = new().post(url + "/pay", json=dict(op="balance", **at)).json()
check("and their page still offers to sign after paying", r.get("sign") is True and r["paid"] == r["total"], r)
mine = new()
post(mine, "register", path, email=who_link, name="Casey Renter", password=pw, consent="on")
post(mine, "forgot", path, email=who_link)
post(mine, "redeem", path, email=who_link, code=next(m for m in get(a, "/api")["outbox"] if m["email"] == who_link)["code"], password=pw + "2", consent="on")
theirs = next((o for o in get(mine, path)["profile"]["orders"] if o["id"] == oid_link), {})
check("their account shows that it is not signed, and that it is paid", (theirs.get("sign"), theirs.get("pay")) == (True, False), theirs)
r = mine.post(url + path, json=dict(op="payPage", id=oid_link))
check("and leads to that page", r.ok and f"/balance?store={prefix}#{oid_link}." in r.json()["url"], r.text)
check("nobody else gets that link", mine.post(url + path, json=dict(op="payPage", id=h2["id"])).status_code == 404 and
      new().post(url + path, json=dict(op="payPage", id=oid_link)).status_code == 404)
write(a, "payment", id=oid, amount=100, method="Cash")
note = (mails(shopper, "Payment received") or ["none"])[0]
check("whoever has signed is not asked to", "Payment received" in note and UNSIGNED not in note, note)

# --- Reminders about a quote or an agreement nobody has answered
def invites(who):
    """How many emails with a signing link SignuDoc sent this address."""
    n = 0
    for name in glob.glob(os.path.join(OUTBOX, "**", "*.json"), recursive=True):
        text = open(name).read()
        n += who in text and "/sign/" in text
    return n


def aged(oid, **kw):
    """Changes what the order remembers about its agreement, as if days had passed."""
    sql(f"update orders set record=jsonb_set(record,'{{agreement}}',record->'agreement'||'{json.dumps(kw)}') where space='{space}' and id={oid}")


def ago(n):
    return str(datetime.date.fromisoformat(its_day()) - datetime.timedelta(days=n))


def followed(who):
    return [mails(who, "Your quote for"), mails(who, "Sign your rental agreement")]


r = a.post(url + "/emails", json={"op": "settings", "space": space, "notify": True, "from": 0, "to": 24,
                                  "address": "12 Harbour St, Tampa, FL", "country": "United States", "review": ""})
r2 = a.post(url + "/emails", json={"op": "set", "space": space, "kind": "quote", "on": True})
assert r.status_code == r2.status_code == 200, (r.text, r2.text)
# A store that worded the reminder before Relay sent quotes itself: that text said the same.
RESENT = "We have just sent it to you again in a separate email, with a button to accept it."
OLD = {"subject": [{"type": "text", "text": "Your quote for you"}], "body": {"type": "doc", "content": [{"type": "paragraph", "content": [{"type": "text", "text": RESENT + " Is there a question?"}]}]}}
sql(f"update spaces set emails=jsonb_set(emails,'{{kinds,quote}}',emails->'kinds'->'quote'||'{json.dumps(OLD)}') where id='{space}'")
q18, who18 = quoted(90, "waiting")
q19, who19 = quoted(92, "no-offers")
who20 = "unsigned-" + prefix + "@example.com"
oid20 = book(-4, who20)["sign"]["id"]  # three days from now
code, body = staff("send", oid20)
assert code == 200, body
run_worker()
check("no reminder goes out on the day a quote or agreement is sent",
      [followed(w) for w in (who18, who19, who20)] == [[[], []]] * 3 and invites(who18) == 1, [followed(w) for w in (who18, who19, who20)])
key19 = sql(f"insert into contacts(space,email,name,unsubscribed,via) values('{space}','{who19}','',now(),'test') on conflict (space,email) do update set unsubscribed=now() returning key").split()[0]
for oid in (q18, q19):
    aged(oid, sentAt=ago(2))
aged(oid20, sentAt=ago(1))


def three_workers():
    """At once: SignuDoc takes one request of a day, and Relay writes one email."""
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        return list(pool.map(lambda _: run_worker(), range(3)))


codes = three_workers()
check("nor for a booking the store has not confirmed yet", order(oid20)["status"] == "Requested" and followed(who20) == [[], []], (order(oid20)["status"], followed(who20)))
r = a.post(url + "/api", json={"op": "status", "workspace": space, "rev": get(a, "/api")["rev"], "id": oid20, "status": "Reserved"})
assert r.status_code == 200, r.text
codes += three_workers()
run_worker()
got = followed(who18)
check("two days on, a quote is sent again by SignuDoc with a note from the store, once",
      len(got[0]) == 1 and invites(who18) == 2 and "Quote total:" in got[0][0] and "Unsubscribe" in got[0][0], (got, invites(who18)))
check("three workers at once all finish well", codes == [0] * 6, codes)
said = sql(f"select count(*) from audit where space='{space}' and action like 'Reminder sent%'").strip()
check("and the activity log says once for each that it was sent", said == "2", said)
check("which says once that it comes in a separate email", got[0][0].count(RESENT) == 1 and "Is there a question?" in got[0][0], got[0])
check("not to someone who does not want offers", followed(who19) == [[], []] and invites(who19) == 1, (followed(who19), invites(who19), key19))
got = followed(who20)
check("an unsigned agreement close to the event is sent again with a note, once, and without an unsubscribe link",
      len(got[1]) == 1 and invites(who20) == 2 and "nsubscribe" not in got[1][0], (got, invites(who20)))
aged(q18, validUntil=ago(-2))
run_worker()
check("nobody gets a second offer within a week", len(followed(who18)[0]) == 1, followed(who18))
sql(f"update jobs set created=created-interval '8 days' where space='{space}' and recipient='{who18}' and offer")
run_worker()
run_worker()
check("a last reminder goes out before the quote runs out", len(followed(who18)[0]) == 2, followed(who18))
signed = sign_all((q18, who18))[q18]
check("the link SignuDoc sent with the reminder accepts the quote", signed.get("ok") and order(q18)["status"] == "Reserved", (signed, order(q18)["status"]))

# --- A store without card payments
sql(f"""update spaces set prefs = prefs || '{{"ready": false}}' where id='{space}'""")
q17, who17 = quoted(88, "no-cards")
signed11 = sign_all((q17, who17), (q11, who11))[q11]
run_worker()
check("a store that takes no card payments reserves the booking and sends no link",
      order(q17)["status"] == "Reserved" and agreement(q17).get("payment") == "none" and not mails(who17, "Payment link")
      and "payment link" not in owner_mail(q17, "accepted")[0], agreement(q17))

# --- A one-use coupon on two quotes, the second signed after the first was booked
check("two quotes with a one-use coupon: the first is booked, the second is recorded with the reason",
      order(q10)["status"] == "Reserved" and order(q10)["discount"] > 0 and signed11.get("ok") and held(q11, who11, "Coupon limit reached."),
      (order(q10)["status"], agreement(q11)))

# ------------------------------------------------------------------ A quote by email, then one for signature
def emailed_quote(offset, tag):
    """A draft whose quote went out from Relay, and what opens its link."""
    oid, who = draft(offset, tag)
    r = a.post(url + "/api", json=dict(op="sendQuote", workspace=space, rev=get(a, "/api")["rev"], id=oid))
    assert r.ok, r.text
    return oid, who, dict(slug=h1["slug"], id=oid, key=r.json()["quoteLink"].split(".")[-1])


pay = lambda op, link, **kw: (lambda r: (r.status_code, r.json()))(new().post(url + "/pay", json=dict(op=op, **link, **kw)))
yes = lambda link, total: pay("accept", link, name="Quinn Quote", accepted=True, round=1, total=total)
q21, who21, link21 = emailed_quote(94, "both")
price = order(q21)["quote"]["total"]
tax = get(a, "/api")["settings"]["tax"]
sql(f"update spaces set data=jsonb_set(data,'{{settings,tax}}','{tax + 1}') where id='{space}'")
code, body = staff("quote", q21)
sql(f"update spaces set data=jsonb_set(data,'{{settings,tax}}','{tax}') where id='{space}'")
check("a signed quote that cannot be made leaves the emailed one open", code == 409 and not agreement(q21) and pay("balance", link21)[1]["quote"]["state"] == "open", (code, body, order(q21)["quote"]))
code, body = staff("quote", q21)
check("one that goes out closes the emailed one: only one can be accepted",
      code == 200 and agreement(q21)["status"] == "sent" and pay("balance", link21)[1]["quote"]["state"] == "closed", (code, body, order(q21)["quote"]))
code, body = yes(link21, price)
check("so its link reserves nothing", code == 409 and order(q21)["status"] == "Draft", (code, body))
r = a.post(url + "/api", json=dict(op="sendQuote", workspace=space, rev=get(a, "/api")["rev"], id=q21))
check("nor can another be emailed while one is out for signature", r.status_code == 400 and "out for signature" in r.json()["error"], r.text[:200])
staff("void", q21)
r = a.post(url + "/api", json=dict(op="sendQuote", workspace=space, rev=get(a, "/api")["rev"], id=q21))
check("until it is canceled", r.ok and order(q21)["quote"]["status"] == "sent" and order(q21)["quote"]["round"] == 2, r.text[:200])
outcomes = []
for n in range(3):
    oid, _, link = emailed_quote(97 + 3 * n, f"race{n}")
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        first, second = pool.submit(yes, link, price), pool.submit(staff, "quote", oid)
        got = first.result()[0], second.result()[0]
    o = order(oid)
    out = (o.get("agreement") or {}).get("status")
    outcomes.append((got, o["status"], out))
check("accepted while the store sends one for signature: booked, or out for signature, never both",
      all((s, v) in (("Reserved", None), ("Draft", "sent")) for _, s, v in outcomes), outcomes)

# ------------------------------------------------------------------ Retried sends get the same envelope
check("agreement and quote PDFs are byte-for-byte the same on every build, even days apart (so retries reuse the envelope)",
      subprocess.run(["node", "--input-type=module", "-e",
                      "import {agreementPdf} from './server/agreement-pdf.mjs';import {createHash} from 'node:crypto';"
                      "const w={data:{settings:{name:'S',currency:'USD'},people:[{id:1,name:'A',email:'a@b.c'}]}};"
                      "const o={id:1,c:1,created:'2026-12-22',start:'2027-01-01',end:'2027-01-02',tax:0,lines:[{id:1,name:'T',qty:1,rate:100,days:1}]};"
                      "const h=async(q)=>createHash('sha256').update((await agreementPdf(w,o,q)).pdf).digest('hex');"
                      "const x=await h(),y=await h({days:14});const now=Date.now,Real=Date;"
                      "globalThis.Date=class extends Real{constructor(...v){super(...(v.length?v:[now()+2*86400000]))}static now(){return now()+2*86400000}};"
                      "console.log(x!==y&&x===await h()&&y===await h({days:14}))"],
                     capture_output=True, text=True).stdout.strip().endswith("true"))

# ------------------------------------------------------------------ A price that changes at checkout
# Only here because this suite has a browser: checkout-test.py has what the server answers.
write(a, "coupons", name="TENOFF", kind="Percentage", value=1000, minimum=0, scope="All products", ids=[], limit=0, enabled=True)
who22, tax = "price-" + prefix + "@example.com", get(a, "/api")["settings"]["tax"]
form = dict(name="Agreement Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, email=email, accounts="Optional", registration=True,
            policy="Product deposits", quotes="Off", limit="null", **{"day" + str(i): True for i in range(7)})
p = subprocess.run(["node", "checkout-price.mjs", json.dumps({
    "url": url, "store": url + "/?store=" + prefix, "email": who22, "coupon": "tenoff", "settings": form, "taxes": [tax + 200, tax + 500],
    "dates": [str(start + datetime.timedelta(days=n)) for n in (120, 121)],
    "cookies": [{"name": c.name, "value": c.value, "url": url} for c in a.cookies]})], capture_output=True, text=True, timeout=120)
went = json.loads(p.stdout.strip().splitlines()[-1])
steps = went.get("presses", [])
mine = [o for o in get(a, "/api")["orders"] if o["c"] in [v["id"] for v in get(a, "/api")["people"] if v["email"] == who22]]
paid_price = js_total(mine[0]) if mine else 0
check("a coupon typed and not applied counts before they go on, and the last step says that the price is another one now",
      went["ok"] and went["saved"] == [200, 200] and not went["problems"] and len({went["before"], went["applied"], went["last"]}) == 3
      and "The price has changed" in went["told"] and all(v.removesuffix(".00") in went["told"] for v in (went["applied"], went["last"])), went)
check("a price that changes after that is read first, and the second press books it", [s["status"] for s in steps] == [400, 200] and len(mine) == 1, went)
check("the price in the last step is the one they were told, and the one that is booked",
      len(steps) == 2 and steps[0]["shown"] not in (went["applied"], went["last"]) and mine[0]["discount"] > 0 and mine[0]["tax"] * 100 == tax + 500
      and re.search(r"comes to (\S+?)[,.]? ", steps[0]["error"]).group(1) in steps[0]["shown"]
      and f"{paid_price / 100:.2f}".removesuffix(".00") in steps[0]["shown"], (went, paid_price))

iso = sql(f"select coalesce(string_agg(subject||': '||substring(body from '.{{0,40}}[0-9]{{4}}-[0-9]{{2}}-[0-9]{{2}}.{{0,20}}'),'|'),'') from jobs where space='{space}' and body ~ '[0-9]{{4}}-[0-9]{{2}}-[0-9]{{2}}'")
check("no email writes a date in numbers", iso == "", iso)

passed = sum(results)
print(f"\n{passed}/{len(results)} agreement checks passed")
sys.exit(0 if passed == len(results) else 1)
