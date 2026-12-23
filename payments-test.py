"""Payment regression test: drives /pay, /hooks, /business and /plans-hook of the app on
127.0.0.1:3188, whose Stripe clients reach Stripe's official stripe-mock through
stripe-proxy.py (ports 3190 rental, 3192 billing). stripe-mock rejects any request that
does not match Stripe's OpenAPI spec. Webhook events wrap sample objects fetched from
stripe-mock and are signed the way Stripe documents (HMAC-SHA256 of "t.payload").
Run through payments-qa.sh.
"""
import copy, hashlib, hmac, json, os, subprocess, sys, time
from zoneinfo import ZoneInfo

RENTAL, BILLING = "http://127.0.0.1:3190", "http://127.0.0.1:3192"
RENTAL_SECRET, BILLING_SECRET = "whsec_fixture", "whsec_billing"

# Project setup (signup, business, products, store prerequisites). safe.py asserts the
# workspace is in simulated-billing mode; with Stripe Billing configured it is not, so
# that single assertion is dropped.
safe_top = open("safe.py").read().split("assert run('plan'")[0]
demo_assert = "assert get(a,'/business')['demo']\n"
assert demo_assert in safe_top
exec(safe_top.replace(demo_assert, ""))
publishing_top = open("publishing.py").read().split("if __name__")[0]
assert publishing_top.startswith('exec(open("safe.py")')  # its first line re-runs safe.py; skip it
exec(publishing_top.split("\n", 1)[1])

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:300]))


def call(s, op, path, **kw):
    r = s.post(url + path, json=dict(op=op, **kw))
    try:
        return r.status_code, r.json()
    except ValueError:
        return r.status_code, {"raw": r.text[:200]}


def owner(op, oid=None, **kw):
    return call(a, op, "/pay", space=space, id=oid, rev=get(a, "/api")["rev"], **kw)


def order(oid):
    return next(o for o in get(a, "/api")["orders"] if o["id"] == oid)


def jobs(recipient, like):
    return int(sql(f"select count(*) from jobs where space='{space}' and recipient='{recipient}' and subject ilike '{like}'"))


def sample(base, path):
    return requests.get(base + path, headers={"Authorization": "Bearer sk_test_relay_fixture"}).json()


def balance(o):
    """Balance due as the app computes it (app/lib.js total minus money received)."""
    js = "import {total} from './app/lib.js'; const o = JSON.parse(process.argv[1]); console.log(total(o) - o.paid)"
    return int(subprocess.check_output(["node", "--input-type=module", "-e", js, json.dumps(o)], text=True,
                                       stderr=subprocess.DEVNULL).strip().splitlines()[-1])


REFUSED = {"type": "invalid_request_error", "code": "payment_intent_unexpected_state",
           "message": "This PaymentIntent's status is canceled."}


def overlay(*rules):
    requests.post(RENTAL + "/__overlay", json={"rules": list(rules)})


def event(kind, obj, account=None):
    e = {"id": "evt_" + os.urandom(10).hex(), "object": "event", "type": kind, "api_version": "2026-12-16.endive",
         "created": int(time.time()), "livemode": False, "pending_webhooks": 1,
         "request": {"id": None, "idempotency_key": None}, "data": {"object": obj}}
    if account:
        e["account"] = account
    return e


def deliver(path, secret, e, signature=None):
    payload, t = json.dumps(e), int(time.time())
    sig = hmac.new(secret.encode(), f"{t}.{payload}".encode(), hashlib.sha256).hexdigest()
    return requests.post(url + path, data=payload, headers={"Content-Type": "application/json",
                         "Stripe-Signature": signature or f"t={t},v1={sig}"}).status_code


def book(day, who):
    code, body = call(guest, "request", path, lines=[dict(tent, qty=1)], start=str(start + datetime.timedelta(days=day)),
                      end=str(start + datetime.timedelta(days=day + 1)), name="Rent", email=who)
    return body.get("card") if code == 200 else None


SESSION = sample(RENTAL, "/v1/checkout/sessions/cs_sample")
INTENT = sample(RENTAL, "/v1/payment_intents/pi_sample")
REFUND = sample(RENTAL, "/v1/refunds/re_sample")
meta = lambda oid: {"business": space, "order": str(oid)}


def completed(oid, sid, amount, pi, paid=True):
    cs = copy.deepcopy(SESSION)
    cs.update(id=sid, amount_total=amount, currency="usd", status="complete", payment_intent=pi,
              payment_status="paid" if paid else "unpaid", metadata=meta(oid))
    return cs


overlay()
# ------------------------------------------------------------------ Connect onboarding
code, body = call(a, "connect", "/pay", space=space)
check("connect: Express account created, onboarding link returned", code == 200 and "url" in body, (code, body))
acct = sql(f"select prefs->>'account' from spaces where id='{space}'")
check("connect: connected account id stored", acct.startswith("acct_"), acct)
sql(f"""update spaces set prefs = prefs || '{{"ready": true}}' where id='{space}'""")  # onboarding finished
# A store whose day is not the server's: every card payment, refund and failed refund below must carry its day.
its_day = lambda zone: datetime.datetime.now(ZoneInfo(zone)).date()
zone = next(z for z in ("Pacific/Kiritimati", "Pacific/Pago_Pago") if its_day(z) != datetime.date.today())
sql(f"""update spaces set prefs = prefs || '{{"zone": "{zone}"}}' where id='{space}'""")

# ------------------------------------------------------------------ Store with a deposit product
write(a, "product", name="Frame tent", rate=10000, stock=9, visible=True, deposit=5000)
write(a, "trialOrder", start=str(start), end=str(start + datetime.timedelta(days=1)))  # catalog edits clear the rehearsal
publish(run("preflight"))
tent = next(p for p in get(guest, path)["products"] if p["name"] == "Frame tent")
card = book(0, "rent@example.com")
check("guest booking returns a card-payment handle", card and card.get("key"), card)
oid = card["id"]

# ------------------------------------------------------------------ Online payment + webhook
code, body = call(guest, "online", "/pay", slug=prefix, id=oid, key=card["key"], amount=card["amount"])
check("online pay: Stripe accepts the Checkout Session", code == 200 and body.get("url", "").startswith("https://"), (code, body))
session_id = (order(oid).get("checkout") or {}).get("id", "")
check("online pay: pending session stored on the order", session_id.startswith("cs_"), order(oid).get("checkout"))
check("online pay: payment-link email queued", jobs("rent@example.com", "Payment link%") == 1)
paid_event = event("checkout.session.completed", completed(oid, session_id, card["amount"], "pi_paid_1"), acct)
failed_before = int(sql("select count(*) from failed_hooks"))
check("webhook: signed checkout.session.completed accepted", deliver("/hooks", RENTAL_SECRET, paid_event) == 200)
check("webhook: order marked paid", order(oid).get("paid") == card["amount"], order(oid).get("paid"))
check("webhook: duplicate delivery ignored", deliver("/hooks", RENTAL_SECRET, paid_event) == 200 and order(oid)["paid"] == card["amount"])
check("webhook: bad signature rejected", deliver("/hooks", RENTAL_SECRET, paid_event, signature="t=1,v1=bad") == 400)
check("webhook: rejected delivery logged", int(sql("select count(*) from failed_hooks")) == failed_before + 1)
check("webhook: other connected account refused",
      deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(oid, session_id, 1, "x"), "acct_other")) >= 400)

# ------------------------------------------------------------------ Refund, and a refund that later fails (fix 5)
code, body = owner("refund", oid, amount=500, pi="pi_paid_1")
check("refund: Stripe accepts partial refund", code == 200, (code, body))
check("refund: balance reduced", order(oid)["paid"] == card["amount"] - 500, order(oid)["paid"])
refund_entry = next((p for p in order(oid).get("payments", []) if p.get("amount") == -500), {})
refund_id = refund_entry.get("refund")
check("refund: Stripe refund id kept on the ledger entry", (refund_id or "").startswith("re_"), refund_entry)
failed = copy.deepcopy(REFUND)
failed.update(id=refund_id or "re_missing", status="failed", amount=500, payment_intent="pi_paid_1", metadata=meta(oid))
check("refund.failed: accepted", deliver("/hooks", RENTAL_SECRET, event("refund.failed", failed, acct)) == 200)
o = order(oid)
check("refund.failed: money restored on the order", o["paid"] == card["amount"], o["paid"])
check("refund.failed: amount refundable again",
      sum(p.get("remaining", 0) for p in o["payments"] if p.get("pi") == "pi_paid_1") == card["amount"], o["payments"])
check("refund.failed: owner emailed", jobs(email, "%refund failed%") == 1)
deliver("/hooks", RENTAL_SECRET, event("refund.updated", failed, acct))
check("refund.failed: a second failure event for the same refund changes nothing", order(oid)["paid"] == card["amount"], order(oid)["paid"])

# ------------------------------------------------------------------ Deposit hold, capture (fix 3), lapse (fix 4)
deposit = order(oid).get("deposit")
check("deposit: order carries the product deposit", deposit == 5000, deposit)
code, body = owner("hold", oid, amount=deposit)
check("hold: Stripe accepts manual-capture Checkout Session", code == 200 and "url" in body, (code, body))
check("hold: owner warned the hold can lapse before the rental ends", "7 days" in (body.get("message") or ""), body)
hold_id = order(oid)["checkout"]["id"]
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(oid, hold_id, deposit, "pi_hold_1", paid=False), acct))
o = order(oid)
check("hold webhook: authorization recorded", o.get("authorization") == "pi_hold_1" and o.get("held"), (o.get("authorization"), o.get("held")))
paid_before = o["paid"]
code, body = owner("capture", oid, amount=3000)
check("capture: Stripe accepts partial capture", code == 200, (code, body))
o = order(oid)
check("capture: hold cleared", not o.get("authorization") and not o.get("held"), (o.get("authorization"), o.get("held")))
check("capture: captured deposit counted as money received", o["paid"] == paid_before + 3000, (o["paid"], paid_before))
check("capture: kept deposit recorded on the order", o.get("kept") == 3000, o.get("kept"))
check("capture: captured deposit refundable", any(p.get("pi") == "pi_hold_1" and p.get("remaining") == 3000 for p in o["payments"]), o["payments"])
code, body = owner("refund", oid, amount=1000, pi="pi_hold_1")
o = order(oid)
check("refund of kept deposit: kept amount reduced with the payment",
      code == 200 and o["paid"] == paid_before + 2000 and o.get("kept") == 2000, (code, body, o["paid"], o.get("kept")))

# ------------------------------------------------------------------ Missing pieces paid from the deposit
today = its_day(zone)  # the store's own
person = order(oid)["c"]
write(a, "order", c=person, lines=[{"id": tent["id"], "qty": 2}], start=str(today), end=str(today + datetime.timedelta(days=1)))
short = get(a, "/api")["orders"][0]["id"]
rental = balance(order(short))
move = lambda to, **kw: call(a, "status", "/api", workspace=space, rev=get(a, "/api")["rev"], id=short, status=to, **kw)
move("Out")
owner("hold", short, amount=10000)
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(short, order(short)["checkout"]["id"], 10000, "pi_hold_short", paid=False), acct))
move("Returned", missing=[{"id": tent["id"], "qty": 1, "amount": 4000}])
o = order(short)
check("missing piece: charged on top of the rental, deposit still held", balance(o) == rental + 4000 and o["authorization"] == "pi_hold_short", balance(o))
note = sql(f"select body from jobs where space='{space}' and recipient='rent@example.com' and body like '%Missing or broken%' order by due desc limit 1")
check("missing piece: the customer's email has the charge and a way to pay", "1 × Frame tent" in note and "USD 40.00" in note and "/balance?store=" in note, note)
where, key_ = note.split("/balance?store=")[1].split()[0].split("#")[1].split(".")
code, body = call(guest, "balance", "/pay", slug=prefix, id=int(where), key=key_)
check("missing piece: the pay page lists it, and only that about it",
      code == 200 and [r for r in body["rows"] if "Missing" in r["text"]] == [{"text": "Missing or broken: 1 × Frame tent", "amount": 4000}]
      and sum(r["amount"] for r in body["rows"]) == body["total"], (code, body))
code, body = owner("capture", short, amount=4000)
o = order(short)
check("missing piece: taking it from the deposit pays that charge, once", code == 200 and balance(o) == rental and o["kept"] == o["covered"] == 4000,
      (code, balance(o), rental, o.get("kept"), o.get("covered")))
code, body = owner("refund", short, amount=1500, pi="pi_hold_short")
o = order(short)
check("missing piece: giving part of the deposit back makes that part due again", balance(o) == rental + 1500 and o["covered"] == 2500, (balance(o), o.get("covered")))
write(a, "count", id=short, missing=[])
o = order(short)
check("missing piece: found again, the kept deposit stays until it is refunded", balance(o) == rental and o["kept"] == 2500 and o["covered"] == 0,
      (balance(o), o.get("kept"), o.get("covered")))
code, body = owner("refund", short, amount=2500, pi="pi_hold_short")
check("missing piece: and then nothing is left of it", balance(order(short)) == rental and order(short)["kept"] == 0, (code, balance(order(short))))

code, body = owner("hold", oid, amount=deposit)
second = order(oid).get("checkout", {}).get("id")
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(oid, second, deposit, "pi_hold_2", paid=False), acct))
lapsed = copy.deepcopy(INTENT)
lapsed.update(id="pi_hold_2", status="canceled", cancellation_reason="automatic", metadata=meta(oid))
check("hold lapse: payment_intent.canceled accepted", deliver("/hooks", RENTAL_SECRET, event("payment_intent.canceled", lapsed, acct)) == 200)
o = order(oid)
check("hold lapse: hold cleared", not o.get("authorization") and not o.get("held"), (o.get("authorization"), o.get("held")))
check("hold lapse: order flagged", bool(o.get("holdLapsed")), o.get("holdLapsed"))
check("hold lapse: owner emailed", jobs(email, "%deposit hold expired%") == 1)

# ------------------------------------------------------------------ Missed confirmations (fix 2)
card2 = book(3, "rent2@example.com")
call(guest, "online", "/pay", slug=prefix, id=card2["id"], key=card2["key"], amount=card2["amount"])
sid2 = order(card2["id"])["checkout"]["id"]
overlay({"method": "GET", "path": r"^/v1/checkout/sessions/[^/]+$",
         "fields": dict(status="complete", payment_status="paid", amount_total=card2["amount"], currency="usd",
                        payment_intent="pi_missed_1", metadata=meta(card2["id"]))})
code, body = owner("sync", card2["id"])
o = order(card2["id"])
check("check status: payment whose webhook never arrived is recorded", code == 200 and o["paid"] == card2["amount"] and not o.get("checkout"),
      (code, body, o["paid"], o.get("checkout")))
late = event("checkout.session.completed", completed(card2["id"], sid2, card2["amount"], "pi_missed_1"), acct)
check("check status: the late webhook afterwards does not record it twice",
      deliver("/hooks", RENTAL_SECRET, late) == 200 and order(card2["id"])["paid"] == card2["amount"], order(card2["id"])["paid"])

overlay()
card3 = book(5, "rent3@example.com")
call(guest, "online", "/pay", slug=prefix, id=card3["id"], key=card3["key"], amount=card3["amount"])
overlay({"method": "GET", "path": r"^/v1/checkout/sessions/[^/]+$",
         "fields": dict(status="complete", payment_status="paid", amount_total=card3["amount"], currency="usd",
                        payment_intent="pi_missed_2", metadata=meta(card3["id"]))})
code, body = owner("expire", card3["id"])
o = order(card3["id"])
check("expire link on an already-paid session records the payment instead of failing",
      code == 200 and o["paid"] == card3["amount"] and not o.get("checkout"), (code, body, o["paid"]))

overlay()
card4 = book(7, "rent4@example.com")
code, first = call(guest, "online", "/pay", slug=prefix, id=card4["id"], key=card4["key"], amount=card4["amount"])
fresh = "https://checkout.stripe.com/c/pay/cs_test_fresh"
overlay({"method": "GET", "path": r"^/v1/checkout/sessions/[^/]+$", "fields": {"status": "expired"}},
        {"method": "POST", "path": r"^/v1/checkout/sessions$", "fields": {"url": fresh}})
code, again = call(guest, "online", "/pay", slug=prefix, id=card4["id"], key=card4["key"], amount=card4["amount"])
check("shopper whose link expired gets a fresh link", code == 200 and again.get("url") == fresh, (code, again, first.get("url")))
overlay()

# ------------------------------------------------------------------ Shopper whose payment already went through
overlay()
card6 = book(11, "rent6@example.com")
call(guest, "online", "/pay", slug=prefix, id=card6["id"], key=card6["key"], amount=card6["amount"])
overlay({"method": "GET", "path": r"^/v1/checkout/sessions/[^/]+$",
         "fields": dict(status="complete", payment_status="paid", amount_total=card6["amount"], currency="usd",
                        payment_intent="pi_missed_3", metadata=meta(card6["id"]))})
code, body = call(guest, "online", "/pay", slug=prefix, id=card6["id"], key=card6["key"], amount=card6["amount"])
check("shopper who already paid is told so and the payment recorded",
      code == 200 and "Payment received" in (body.get("message") or "") and order(card6["id"])["paid"] == card6["amount"],
      (code, body, order(card6["id"])["paid"]))

# ------------------------------------------------------------------ Expire a link Stripe already expired
overlay()
card7 = book(13, "rent7@example.com")
call(guest, "online", "/pay", slug=prefix, id=card7["id"], key=card7["key"], amount=card7["amount"])
overlay({"method": "GET", "path": r"^/v1/checkout/sessions/[^/]+$", "fields": {"status": "expired"}},
        {"method": "POST", "path": r"^/v1/checkout/sessions/[^/]+/expire$",
         "error": {"type": "invalid_request_error", "message": "Only Checkout Sessions with a status of open can be expired."}})
code, body = owner("expire", card7["id"])
check("expire on a link Stripe already expired clears it instead of failing",
      code == 200 and not order(card7["id"]).get("checkout"), (code, body))

# ------------------------------------------------------------------ Holds that lapsed while nobody was told
overlay()
card8 = book(15, "rent8@example.com")
code, body = owner("hold", card8["id"], amount=deposit)
dead = order(card8["id"])["checkout"]["id"]
overlay({"method": "GET", "path": r"^/v1/checkout/sessions/[^/]+$",
         "fields": dict(status="complete", payment_status="unpaid", amount_total=deposit, currency="usd",
                        payment_intent="pi_dead_1", metadata=meta(card8["id"]))},
        {"method": "GET", "path": r"^/v1/payment_intents/[^/]+$", "fields": {"status": "canceled"}})
code, body = owner("sync", card8["id"])
o = order(card8["id"])
check("check status on a hold that has since lapsed: not recorded as held, owner told",
      code == 200 and not o.get("held") and not o.get("authorization") and o.get("holdLapsed") and not o.get("checkout")
      and "expired" in (body.get("message") or ""), (code, body, o.get("held"), o.get("authorization")))

overlay()
card9 = book(17, "rent9@example.com")
owner("hold", card9["id"], amount=deposit)
live = order(card9["id"])["checkout"]["id"]
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(card9["id"], live, deposit, "pi_gone_1", paid=False), acct))
overlay({"method": "GET", "path": r"^/v1/payment_intents/[^/]+$", "fields": {"status": "canceled"}},
        {"method": "POST", "path": r"^/v1/payment_intents/[^/]+/cancel$", "error": REFUSED})
code, body = owner("release", card9["id"])
o = order(card9["id"])
check("release on a hold Stripe already dropped clears it instead of failing",
      code == 200 and not o.get("held") and not o.get("authorization") and o.get("holdLapsed"), (code, body))
overlay()

# The report counts money by these dates, so they are the store's, not the server's.
rows = [p for o in get(a, "/api")["orders"] for p in o.get("payments") or [] if p["method"] == "Stripe"]
check("card payments, kept deposits, refunds and failed refunds count on the store's own day",
      {p["date"] for p in rows} == {str(its_day(zone))} != {str(datetime.date.today())} and any(p.get("deposit") for p in rows)
      and any(p.get("refund") for p in rows) and any(p.get("note") == "Refund failed" for p in rows), rows)

# ------------------------------------------------------------------ Pending refunds
overlay({"method": "POST", "path": r"^/v1/refunds$", "fields": {"status": "pending", "id": "re_pending_1"}})
paid_now = order(oid)["paid"]
refundable_now = sum(p.get("remaining", 0) for p in order(oid)["payments"] if p.get("pi") == "pi_paid_1")
code, body = owner("refund", oid, amount=300, pi="pi_paid_1")
check("pending refund: nothing recorded until Stripe confirms", code == 200 and order(oid)["paid"] == paid_now, (code, body))
pend = copy.deepcopy(REFUND)
pend.update(id="re_pending_1", status="requires_action", amount=300, payment_intent="pi_paid_1", metadata=meta(oid))
deliver("/hooks", RENTAL_SECRET, event("refund.updated", pend, acct))
check("pending refund: requires_action is still in progress (amount stays reserved)",
      order(oid)["paid"] == paid_now
      and sum(p.get("remaining", 0) for p in order(oid)["payments"] if p.get("pi") == "pi_paid_1") == refundable_now - 300,
      order(oid)["payments"])
pend["status"] = "succeeded"
deliver("/hooks", RENTAL_SECRET, event("refund.updated", pend, acct))
check("pending refund: recorded when Stripe confirms", order(oid)["paid"] == paid_now - 300, order(oid)["paid"])
overlay({"method": "POST", "path": r"^/v1/refunds$", "fields": {"status": "pending", "id": "re_pending_2"}})
refundable = sum(p.get("remaining", 0) for p in order(oid)["payments"] if p.get("pi") == "pi_paid_1")
owner("refund", oid, amount=200, pi="pi_paid_1")
pend.update(id="re_pending_2", status="failed", amount=200)
deliver("/hooks", RENTAL_SECRET, event("refund.failed", pend, acct))
o = order(oid)
check("pending refund that fails: money stays and is refundable again, owner emailed",
      o["paid"] == paid_now - 300 and sum(p.get("remaining", 0) for p in o["payments"] if p.get("pi") == "pi_paid_1") == refundable
      and jobs(email, "%refund failed%") == 2, (o["paid"], o["payments"]))
overlay()

# ------------------------------------------------------------------ Balance with a discount and tax
code, body = call(a, "order", "/api", workspace=space, rev=get(a, "/api")["rev"], c=-1, name="Discount Corp",
                  email="disc@example.com", customerTax="8", pct=1000, lines=[{"id": tent["id"], "qty": 1}],
                  start=str(start + datetime.timedelta(days=20)), end=str(start + datetime.timedelta(days=21)))
d10 = get(a, "/api")["orders"][0]
check("owner order with 10% discount and 8% tax", code == 200 and d10.get("discount") and d10.get("tax") == 8,
      (code, body, d10.get("discount"), d10.get("tax")))
owner("hold", d10["id"], amount=d10["deposit"])
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed",
        completed(d10["id"], order(d10["id"])["checkout"]["id"], d10["deposit"], "pi_disc_1", paid=False), acct))
due_before, paid_before = balance(order(d10["id"])), order(d10["id"])["paid"]
owner("capture", d10["id"], amount=3000)
o = order(d10["id"])
check("capture on a discounted, taxed order: money received, balance due unchanged",
      o["paid"] == paid_before + 3000 and balance(o) == due_before, (due_before, balance(o), o["paid"], paid_before))
code, body = owner("refund", d10["id"], amount=1000, pi="pi_disc_1")
o = order(d10["id"])
check("refunding part of the kept deposit: refunded, balance due unchanged",
      code == 200 and o["paid"] == paid_before + 2000 and balance(o) == due_before, (code, body, balance(o), o["paid"]))
o = order(d10["id"])
code, body = call(a, "order", "/api", workspace=space, rev=get(a, "/api")["rev"], id=o["id"], c=o["c"], pct=1000,
                  lines=[{"id": tent["id"], "qty": 1}], start=o["start"], end=o["end"], note="Edited after capture")
o = order(d10["id"])
check("order can still be edited after a capture, kept deposit and balance intact",
      code == 200 and o.get("kept") == 2000 and balance(o) == due_before, (code, body, o.get("kept"), balance(o)))

# ------------------------------------------------------------------ Booking deposits, pay links and rain checks
def configure(**kw):
    write(a, "settings", name="Studio", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email,
          accounts="Optional", registration=True, **{**{"day" + str(i): True for i in range(7)}, **kw})


def public(op, **kw):
    return call(guest, op, "/pay", slug=prefix, **kw)


def pays(c, amount, pi, **kw):
    """The customer opens a checkout for `amount` and Stripe confirms it."""
    code, body = public("online", id=c["id"], key=c["key"], amount=amount, **kw)
    if code == 200:
        sid = order(c["id"])["checkout"]["id"]
        deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(c["id"], sid, amount, pi), acct))
    return code, body


mail = lambda who, like: sql(f"select body from jobs where space='{space}' and recipient='{who}' and subject ilike '{like}' "
                             "order by due desc limit 1")
link = lambda text: dict(zip(("id", "key"), text.split("/balance?store=" + prefix + "#")[1].split()[0].split(".")))
expired = {"method": "GET", "path": r"^/v1/checkout/sessions/[^/]+$", "fields": {"status": "open"}}
configure(upfront="Percentage", upfrontAmount=2500, upfrontMinimum=5000, autoReserve=True, balanceDays=60)
c = book(30, "deposit@example.com")
check("booking deposit: a quarter of $100 is raised to the $50 minimum", (c["amount"], c.get("full")) == (5000, 10000), c)
request_mail = mail("deposit@example.com", "%request%")
check("booking deposit: the request email says what is due and links to it", "USD 50.00" in request_mail and "/balance?store=" in request_mail, request_mail)
check("booking deposit: any other amount is refused", public("online", id=c["id"], key=c["key"], amount=6000)[0] == 403)
code, body = pays(c, 5000, "pi_part_1")
o = order(c["id"])
check("booking deposit: paying it reserves the booking", code == 200 and o["paid"] == 5000 and o["status"] == "Reserved", (code, body, o["status"]))
check("booking deposit: the customer hears it is reserved", jobs("deposit@example.com", "Booking confirmed%") == 1)

emailed = link(request_mail)
code, body = public("balance", id=emailed["id"], key=emailed["key"])
check("pay page: shows the balance left", code == 200 and body["options"] == [5000] and body["paid"] == 5000 and body["total"] == 10000, (code, body))
check("pay page: shows nothing private", set(body) == {"store", "email", "currency", "id", "status", "start", "end", "fromTime", "toTime", "rows",
                                                        "timed", "total", "paid", "options", "sign"}
      and all(set(r) == {"text", "amount"} for r in body["rows"]), body)
heard = sql(f"select string_agg(body, '|') from jobs where space='{space}' and recipient='{email}' and subject like '%Payment received%booking #{c['id']}'")
check("the owner is emailed the payment and what is still due", "USD 50.00 paid by card, USD 50.00 still due." in heard, heard)
check("pay page: a wrong key is refused", public("balance", id=emailed["id"], key="0" * 64)[0] == 404)
check("pay page: another booking's key is refused", public("balance", id=oid, key=emailed["key"])[0] == 404)
code, body = owner("remind", c["id"])
check("owner emails a pay link and can copy it", code == 200 and jobs("deposit@example.com", "Balance due%") == 1 and "/balance?store=" in body["link"], (code, body))
second_link = link(body["link"])
code, body = pays({"id": int(second_link["id"]), "key": second_link["key"]}, 5000, "pi_part_2", link=True)
o = order(c["id"])
check("pay page: the balance is paid by card", code == 200 and o["paid"] == 10000, (code, body, o["paid"]))
code, body = public("balance", id=emailed["id"], key=emailed["key"])
check("pay page: the first link still opens and has nothing to charge", code == 200 and body["options"] == [], (code, body))

c = book(33, "full@example.com")
overlay(expired)
code, body = public("online", id=c["id"], key=c["key"], amount=5000)
opened = order(c["id"])["checkout"]
code2, body2 = public("online", id=c["id"], key=c["key"], amount=10000)
changed = order(c["id"])["checkout"]
check("changing from deposit to full price replaces the open checkout", code == code2 == 200 and (opened["amount"], changed["amount"]) == (5000, 10000), (code, code2, body2))
overlay()

# Someone takes the last tent while a customer is paying: the payment is kept, the owner is told.
write(a, "product", name="Only one", rate=8000, stock=1, visible=True)
write(a, "trialOrder", start=str(start), end=str(start + datetime.timedelta(days=1)))
publish(run("preflight"))
tent = next(p for p in get(guest, path)["products"] if p["name"] == "Only one")
c = book(36, "late@example.com")
sql(f"update products set f_stock = 0 where space='{space}' and f_name = 'Only one'")
code, body = pays(c, 5000, "pi_late_1")
o = order(c["id"])
check("a payment that cannot be reserved is recorded and the owner told", o["paid"] == 5000 and o["status"] == "Requested"
      and jobs(email, "%Paid, not reserved%") == 1, (o["paid"], o["status"]))
tent = next(p for p in get(guest, path)["products"] if p["name"] == "Frame tent")

# The balance email goes out by itself once, from the worker, whatever the time is now.
sql(f"update spaces set emails='{{\"hours\":{{\"from\":0,\"to\":24}}}}' where id='{space}'")
c = book(39, "auto@example.com")
pays(c, 5000, "pi_auto_1")
subprocess.run(["node", "server/worker.mjs", "--once"], env={**os.environ, "RELAY_RUNTIME": "1"}, capture_output=True, timeout=120)
subprocess.run(["node", "server/worker.mjs", "--once"], env={**os.environ, "RELAY_RUNTIME": "1"}, capture_output=True, timeout=120)
check("the balance email goes out once by itself", jobs("auto@example.com", "Balance due%") == 1, jobs("auto@example.com", "Balance due%"))

# A canceled booking's card payment follows the rain check, so it can still be refunded.
call(a, "status", "/api", workspace=space, rev=get(a, "/api")["rev"], id=c["id"], status="Canceled", keep="Rain check")
who = order(c["id"])["c"]
write(a, "order", c=who, lines=[{"id": tent["id"], "qty": 1}], start=str(start + datetime.timedelta(days=45)), end=str(start + datetime.timedelta(days=46)))
moved = get(a, "/api")["orders"][0]["id"]
write(a, "credit", id=moved, **{"from": c["id"]})
code, body = owner("refund", moved, amount=2000, pi="pi_auto_1")
check("a rain check used on a new booking can be refunded to the card", code == 200 and order(moved)["paid"] == 3000, (code, body))
code, body = owner("refund", c["id"], amount=2000, pi="pi_auto_1")
check("and not a second time from the canceled one", code >= 400, (code, body))
code, body = owner("charge", c["id"], amount=5000)
check("a canceled booking cannot be charged", code == 409, (code, body))
code, body = public("balance", **link(mail("auto@example.com", "Balance due%")))
check("its pay page has nothing to charge", code == 200 and body["status"] == "Canceled" and body["options"] == [], (code, body))
configure()

# ------------------------------------------------------------------ Expire an open link
card5 = book(9, "rent5@example.com")
call(guest, "online", "/pay", slug=prefix, id=card5["id"], key=card5["key"], amount=card5["amount"])
code, body = owner("expire", card5["id"])
check("expire: open link expired", code == 200 and not order(card5["id"]).get("checkout"), (code, body))

# ------------------------------------------------------------------ Subscription billing
code, body = call(a, "plan", "/business", space=space, plan="Growth")
check("billing: subscription Checkout Session accepted", code == 200 and body.get("url", "").startswith("https://"), (code, body))
cus = sql(f"select stripe from spaces where id='{space}'")
check("billing: Stripe customer stored", cus.startswith("cus_"), cus)
sql(f"update spaces set stripe=null where stripe='{cus}' and id<>'{space}'")
code, body = call(a, "portal", "/business", space=space)
check("billing: portal session accepted", code == 200 and "url" in body, (code, body))
sub = sample(BILLING, "/v1/subscriptions/sub_sample")
sub["customer"] = cus
check("billing webhook: subscription.updated accepted", deliver("/plans-hook", BILLING_SECRET, event("customer.subscription.updated", sub)) == 200)
state = sql(f"select plan||'/'||state from spaces where id='{space}'")
check("billing webhook: plan synced from Stripe", state == "Growth/active", state)
inv = sample(BILLING, "/v1/invoices/in_sample")
inv["customer"] = cus
sql(f"delete from invoices where id='{inv['id']}'")  # stripe-mock reuses one sample invoice id across runs
check("billing webhook: invoice.paid accepted", deliver("/plans-hook", BILLING_SECRET, event("invoice.paid", inv)) == 200)
check("billing webhook: invoice stored", int(sql(f"select count(*) from invoices where space='{space}' and id='{inv['id']}'")) == 1)
check("billing webhook: bad signature rejected", deliver("/plans-hook", BILLING_SECRET, event("invoice.paid", inv), signature="t=1,v1=bad") == 400)

passed = sum(results)
print(f"\n{passed}/{len(results)} payment checks passed")
sys.exit(0 if passed == len(results) else 1)
