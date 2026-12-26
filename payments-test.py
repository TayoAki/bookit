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


def public(op, **kw):
    return call(guest, op, "/pay", slug=prefix, **kw)


mail = lambda who, like: sql(f"select body from jobs where space='{space}' and recipient='{who}' and subject ilike '{like}' "
                             "order by due desc limit 1")
link = lambda text: dict(zip(("id", "key"), text.split("/balance?store=" + prefix + "#")[1].split()[0].split(".")))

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


asked = {}  # The email about each request as it was written: nobody gets it who pays right away.


def book(day, who, **kw):
    code, body = call(guest, "request", path, lines=[dict(tent, qty=1)], start=str(start + datetime.timedelta(days=day)),
                      end=str(start + datetime.timedelta(days=day + 1)), name="Rent", email=who, **kw)
    asked[who] = mail(who, "%request%")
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
check("online pay: no second email beside the one about the request, whose link lasts", jobs("rent@example.com", "Payment link%") == 0 and
      "/balance?store=" in sql(f"select body from jobs where space='{space}' and recipient='rent@example.com' and subject ilike '%request%'"))
paid_event = event("checkout.session.completed", completed(oid, session_id, card["amount"], "pi_paid_1"), acct)
check("webhook: signed checkout.session.completed accepted", deliver("/hooks", RENTAL_SECRET, paid_event) == 200)
code, body = call(a, "charge", "/pay", space=space, id=oid, rev=1, amount=500)
check("a page that is behind is told so when it asks for a payment link", code == 409 and body.get("changed") is True, (code, body))
check("webhook: order marked paid", order(oid).get("paid") == card["amount"], order(oid).get("paid"))
check("webhook: duplicate delivery ignored", deliver("/hooks", RENTAL_SECRET, paid_event) == 200 and order(oid)["paid"] == card["amount"])
check("webhook: bad signature rejected", deliver("/hooks", RENTAL_SECRET, paid_event, signature="t=1,v1=bad") == 400)
# Anybody can send those: one row a day for each service, which does not stand in for a real failure.
strange = "select count(*)||' '||count(*) filter(where at>now()-interval '20 seconds') from failed_hooks where kind='Rental payments, wrong signature' and at>date_trunc('day',now() at time zone 'utc') at time zone 'utc'"
check("webhook: rejected delivery logged", sql(strange) == "1 1", sql(strange))
real_before = int(sql("select count(*) from failed_hooks where kind='Rental payments'"))
for _ in range(20):
    deliver("/hooks", RENTAL_SECRET, paid_event, signature="t=1,v1=bad")
check("webhook: twenty more of them are no more rows", sql(strange) == "1 1" and int(sql("select count(*) from failed_hooks where kind='Rental payments'")) == real_before, sql(strange))
check("webhook: other connected account refused",
      deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(oid, session_id, 1, "x"), "acct_other")) >= 400)
check("webhook: one that is genuine and fails is a row of its own", int(sql("select count(*) from failed_hooks where kind='Rental payments'")) == real_before + 1)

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
check("capture: refused until the owner says what it is kept for", code == 400 and "what you keep the deposit for" in body["error"] and order(oid)["held"], (code, body))
code, body = owner("capture", oid, amount=3000, reason="Red wine on the canvas")
check("capture: Stripe accepts partial capture", code == 200, (code, body))
o = order(oid)
check("capture: hold cleared", not o.get("authorization") and not o.get("held"), (o.get("authorization"), o.get("held")))
check("capture: captured deposit counted as money received", o["paid"] == paid_before + 3000, (o["paid"], paid_before))
check("capture: kept deposit recorded on the order", o.get("kept") == 3000, o.get("kept"))
check("capture: captured deposit refundable", any(p.get("pi") == "pi_hold_1" and p.get("remaining") == 3000 for p in o["payments"]), o["payments"])
told = mail("rent@example.com", "Security deposit kept%")
check("capture: the customer hears how much is kept, what for, and that the rest is let go",
      all(t in told for t in ("Security deposit kept: USD 30.00", "What for: Red wine on the canvas", "The other USD 20.00 is let go")), told)
code, body = public("balance", **link(asked["rent@example.com"]))
check("capture: their pay page says the same", {"text": "Security deposit kept: Red wine on the canvas", "amount": 3000} in body["rows"] and not body.get("held") and not body.get("hold"), (code, body))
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
code, body = owner("capture", short, amount=4000, reason="One tent is missing")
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

# ------------------------------------------------------------------ One code on two requests
write(a, "coupons", name="ONCE", kind="Percentage", value=1000, minimum=0, scope="All products", ids=[], limit=0, once=True, enabled=True)
# Two guests, who have not shown that the address is theirs: each pays as if there were no other.
overlay({"method": "GET", "path": r"^/v1/checkout/sessions/[^/]+$", "fields": {"status": "open"}})
pays = lambda c: call(guest, "online", "/pay", slug=prefix, id=c["id"], key=c["key"], amount=c["amount"])
one, two = (book(d, "guests@example.com", code="ONCE") for d in (80, 85))
check("two guests with one address both get to the card page with a code that works once", [pays(v)[0] for v in (one, two)] == [200, 200])
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(one["id"], order(one["id"])["checkout"]["id"], one["amount"], "pi_guest_1"), acct))
code, body = pays(two)
check("also once one of them has paid", order(one["id"])["paid"] == one["amount"] and code == 200, (code, body))
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(two["id"], order(two["id"])["checkout"]["id"], two["amount"], "pi_guest_2"), acct))
told = mail(email, f"%Payment received · booking #{two['id']}")
check("and the store reads that the first had it, in the email about the money", order(two["id"])["paid"] == two["amount"] and f"ONCE was also used with this email on order #{one['id']}. It works once per customer." in told
      and "also used" not in mail(email, f"%Payment received · booking #{one['id']}"), told)
overlay()

# A customer whose address it is for sure.
guest, visitor = new(), guest
assert call(guest, "register", path, email="twice@example.com", name="Twice", password=pw, consent="on")[0] == 200
sql(f"update clients set proven=true where space='{space}' and email='twice@example.com'")
one, two = (book(d, "twice@example.com", code="ONCE") for d in (90, 95))
check("a customer who has not paid yet can use their code on another request", one and two and order(two["id"])["discount"] == 1000, (one, two))
overlay({"method": "GET", "path": r"^/v1/checkout/sessions/[^/]+$", "fields": {"status": "open"}})
check("either can be paid", pays(one)[0] == 200)
code, body = pays(two)
check("but not both: while the card page of one is open, the other says which has the code", code == 409 and f"Your rental #{one['id']} already has the code ONCE, which works once." in body["error"], (code, body))
code, body = call(guest, "estimate", path, lines=[dict(tent, qty=1)], start=str(start + datetime.timedelta(days=99)), end=str(start + datetime.timedelta(days=100)), code="ONCE", email="twice@example.com")
check("nor can a third one have it", code == 400 and body["error"] == "Your earlier request has ONCE, which works once for each customer. Pay for that one, or leave the code out here.", (code, body))
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(one["id"], order(one["id"])["checkout"]["id"], one["amount"], "pi_once"), acct))
check("paid once, it is used up", order(one["id"])["paid"] == one["amount"] and pays(two)[0] == 409 and not order(two["id"])["paid"], order(one["id"])["paid"])
code, body = pays(one)
check("a page that still shows the paid one says so instead of refusing access", code >= 400 and "It may be paid already" in body["error"], (code, body))
guest = visitor
overlay()

# ------------------------------------------------------------------ A security deposit the customer comes back to later
stripe_got = lambda path_: [b for m, p, b in requests.get(RENTAL + "/__seen").json() if m == "POST" and p == path_]
where = lambda link_: dict(slug=prefix, id=int(link_["id"]), key=link_["key"])
held = book(19, "hold@example.com")
asks_for = sql(f"select body from jobs where space='{space}' and recipient='hold@example.com' and subject ilike '%request%'")
check("the email about a booking says a security deposit comes on top", "Refundable security deposit, on top of the total: USD 50.00" in asks_for, asks_for)
check("before the store asks for it, the page does not", "hold" not in call(guest, "balance", "/pay", **where(link(asks_for)))[1])
owner("hold", held["id"], amount=deposit)
note = sql(f"select body from jobs where space='{space}' and recipient='hold@example.com' and body like '%held on your card%'")
title = sql(f"select kind||' '||subject from jobs where space='{space}' and recipient='hold@example.com' and body like '%held on your card%'")
check("which nowhere calls it a payment", title == f"hold Security deposit for booking #{held['id']}" and "It is not a payment: nothing is charged now." in note and "pay by card" not in note.lower(), (title, note))
check("the email asking for the deposit leads to a page that lasts, not to a checkout that ends", "/balance?store=" in note and "checkout.stripe.com" not in note, note)
at = where(link(note))
code, body = call(guest, "balance", "/pay", **at)
check("that page asks for the deposit beside the balance", code == 200 and body["hold"] == deposit and body["options"], (code, body))
later = "https://checkout.stripe.com/c/pay/cs_test_later"
overlay({"method": "GET", "path": r"^/v1/checkout/sessions/[^/]+$", "fields": {"status": "expired"}},
        {"method": "POST", "path": r"^/v1/checkout/sessions$", "fields": {"url": later}})
code, body = call(guest, "online", "/pay", **at, link=True, hold=True, amount=deposit)
o = order(held["id"])
check("hours later, when the first checkout has ended, it opens a new one", code == 200 and body.get("url") == later and o["checkout"]["hold"] and o["checkout"]["amount"] == deposit, (code, body, o.get("checkout")))
form = requests.utils.unquote(stripe_got("/v1/checkout/sessions")[-1])
check("which holds the money and comes back to say so", "[capture_method]=manual" in form and "/balance?" in form and "card=held" in form and "card=received" not in form, form)
code, body = call(guest, "online", "/pay", **at, link=True, hold=True, amount=deposit + 100)
check("any other amount is refused", code == 409, (code, body))
overlay({"method": "GET", "path": r"^/v1/checkout/sessions/[^/]+$", "fields": {"status": "open"}})
code, body = call(guest, "online", "/pay", **at, link=True, amount=held["amount"])
o = order(held["id"])
check("the balance can be paid before the deposit", code == 200 and not o["checkout"].get("hold") and o["checkout"]["amount"] == held["amount"], (code, body, o.get("checkout")))
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(held["id"], o["checkout"]["id"], held["amount"], "pi_later_1"), acct))
check("and the deposit is still asked for afterwards", call(guest, "balance", "/pay", **at)[1].get("hold") == deposit)
call(guest, "online", "/pay", **at, link=True, hold=True, amount=deposit)
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(held["id"], order(held["id"])["checkout"]["id"], deposit, "pi_later_2", paid=False), acct))
o = order(held["id"])
code, body = call(guest, "balance", "/pay", **at)
check("until it is there", o["held"] and o["authorization"] == "pi_later_2" and "holdAsked" not in o and "hold" not in body and call(guest, "online", "/pay", **at, link=True, hold=True, amount=deposit)[0] == 409, (o, body))
check("neither of the two sent the customer another payment link", jobs("hold@example.com", "%link%") <= 1, jobs("hold@example.com", "%link%"))
overlay({"method": "POST", "path": r"/cancel$", "fields": {"status": "canceled"}})
code, body = owner("release", held["id"])
again = owner("release", held["id"])[0]
note = sql(f"select string_agg(body, '|') from jobs where space='{space}' and recipient='hold@example.com' and kind='released'")
check("whoever has a deposit on their card hears once that it is let go", code == 200 and not order(held["id"]).get("held") and again == 409 and jobs("hold@example.com", "Security deposit released%") == 1 and "Nothing was charged." in note, (code, body, again, note))
overlay()

# The report counts money by these dates, so they are the store's, not the server's.
rows = [p for o in get(a, "/api")["orders"] for p in o.get("payments") or [] if p["method"] == "Stripe"]
check("card payments, kept deposits, refunds and failed refunds count on the store's own day",
      {p["date"] for p in rows} == {str(its_day(zone))} != {str(datetime.date.today())} and any(p.get("deposit") for p in rows)
      and any(p.get("refund") for p in rows) and any(p.get("note") == "Refund failed" for p in rows), rows)

# ------------------------------------------------------------------ Pending refunds
# Stripe can take days over a refund. The money is on its way out from the start, so it counts
# from the start: it cannot be refunded, promised or spent a second time meanwhile.
told_refund = lambda: jobs("rent@example.com", "Refund issued%")
left_of = lambda pi: sum(p.get("remaining", 0) for p in order(oid)["payments"] if p.get("pi") == pi)
row = lambda rid: next((p for p in order(oid)["payments"] if p.get("refund") == rid), {})
overlay({"method": "POST", "path": r"^/v1/refunds$", "fields": {"status": "pending", "id": "re_pending_1"}})
paid_now, refundable_now, told_before = order(oid)["paid"], left_of("pi_paid_1"), told_refund()
code, body = owner("refund", oid, amount=300, pi="pi_paid_1")
check("pending refund: counts on the order at once, marked as not finished", code == 200 and order(oid)["paid"] == paid_now - 300
      and left_of("pi_paid_1") == refundable_now - 300 and row("re_pending_1").get("pending") is True, (code, body, row("re_pending_1")))
check("pending refund: the owner reads that it is not finished, the customer is told nothing yet",
      "has not finished this refund" in (body.get("message") or "") and told_refund() == told_before, body)
pend = copy.deepcopy(REFUND)
pend.update(id="re_pending_1", status="requires_action", amount=300, payment_intent="pi_paid_1", metadata=meta(oid))
deliver("/hooks", RENTAL_SECRET, event("refund.updated", pend, acct))
check("pending refund: requires_action is still in progress",
      order(oid)["paid"] == paid_now - 300 and row("re_pending_1").get("pending") is True and told_refund() == told_before, order(oid)["payments"])
pend["status"] = "succeeded"
deliver("/hooks", RENTAL_SECRET, event("refund.updated", pend, acct))
deliver("/hooks", RENTAL_SECRET, event("refund.updated", pend, acct))
check("pending refund: when Stripe confirms, it is finished, once, and the customer hears of it",
      order(oid)["paid"] == paid_now - 300 and "pending" not in row("re_pending_1") and told_refund() == told_before + 1, (order(oid)["paid"], told_refund(), told_before))
overlay({"method": "POST", "path": r"^/v1/refunds$", "fields": {"status": "pending", "id": "re_pending_2"}})
refundable = left_of("pi_paid_1")
owner("refund", oid, amount=200, pi="pi_paid_1")
check("pending refund: a second one counts too", order(oid)["paid"] == paid_now - 500, order(oid)["paid"])
pend.update(id="re_pending_2", status="failed", amount=200)
deliver("/hooks", RENTAL_SECRET, event("refund.failed", pend, acct))
o = order(oid)
check("pending refund that fails: money is back and refundable again, owner emailed, customer not",
      o["paid"] == paid_now - 300 and left_of("pi_paid_1") == refundable and not row("re_pending_2").get("pending")
      and jobs(email, "%refund failed%") == 2 and told_refund() == told_before + 1, (o["paid"], o["payments"]))

# The deposit that was kept, given back the same way.
overlay({"method": "POST", "path": r"^/v1/refunds$", "fields": {"status": "pending", "id": "re_pending_3"}})
kept_now, due_now = order(oid)["kept"], balance(order(oid))
owner("refund", oid, amount=500, pi="pi_hold_1")
o = order(oid)
check("pending refund of a kept deposit: less is kept, and nothing more is owed", o["kept"] == kept_now - 500 and balance(o) == due_now, (o["kept"], balance(o)))
pend.update(id="re_pending_3", status="failed", amount=500, payment_intent="pi_hold_1")
deliver("/hooks", RENTAL_SECRET, event("refund.failed", pend, acct))
o = order(oid)
check("and when it fails, all of it is kept again", o["kept"] == kept_now and balance(o) == due_now, (o["kept"], balance(o)))

# Refunds that were waiting when Relay did not count them yet.
paid_now = order(oid)["paid"]
at = next(i for i, x in enumerate(get(a, "/api")["orders"]) if x["id"] == oid)
source = next(i for i, p in enumerate(order(oid)["payments"]) if p.get("pi") == "pi_paid_1" and p["amount"] > 0 and not p.get("note"))
sql(f"""update spaces set data=jsonb_set(jsonb_set(core_load(id,data),'{{orders,{at},pendingRefunds}}','{{"re_old_1":{{"amount":400,"pi":"pi_paid_1","deposit":false}}}}'),
        '{{orders,{at},payments,{source},remaining}}','{order(oid)["payments"][source]["remaining"] - 400}') where id='{space}'""")
pend.update(id="re_old_1", status="succeeded", amount=400, payment_intent="pi_paid_1")
get(a, "/api")
check("a refund that was waiting before counts now", order(oid)["paid"] == paid_now - 400 and row("re_old_1").get("pending") is True and not order(oid).get("pendingRefunds"), order(oid)["payments"])
deliver("/hooks", RENTAL_SECRET, event("refund.updated", pend, acct))
check("and is finished like any other", order(oid)["paid"] == paid_now - 400 and "pending" not in row("re_old_1"), row("re_old_1"))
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
owner("capture", d10["id"], amount=3000, reason="Cleaning")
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


def pays(c, amount, pi, **kw):
    """The customer opens a checkout for `amount` and Stripe confirms it."""
    code, body = public("online", id=c["id"], key=c["key"], amount=amount, **kw)
    if code == 200:
        sid = order(c["id"])["checkout"]["id"]
        deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(c["id"], sid, amount, pi), acct))
    return code, body


# As if it had been booked the day before.
booked_before = lambda c: sql(f"update orders set record=record||'{{\"created\":\"{its_day(zone) - datetime.timedelta(days=1)}\"}}' where space='{space}' and id={c['id']}")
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
                                                        "timed", "total", "paid", "options", "sign", "held",
                                                        # What the page looks like, and how to reach the store.
                                                        "look", "reach", "shop", "zone", "delivery", "items", "until", "confirms", "deposit"}
      and all(set(r) == {"text", "amount"} for r in body["rows"]) and set(body["look"]) == {"theme", "font", "accent", "logo"}
      # An item is what the store page shows of it as well: no stock, cost or barcode.
      and [i["name"] for i in body["items"]] == [tent["name"]] and all(set(i) <= {"id", "name", "qty", "unit", "art", "photo", "photos"} for i in body["items"])
      and body["reach"]["to"] == body["email"] == email and "deposit@example.com" not in json.dumps(body), body)
# The store page and what stands there after a request call the number a store has in its contact text.
sql(f"update spaces set config=jsonb_set(config,'{{live,contact}}','\"Call us at (555) 010-0142\"') where id='{space}'")
reach = public("balance", id=emailed["id"], key=emailed["key"])[1]["reach"]
sql(f"update spaces set config=config#-'{{live,contact}}' where id='{space}'")
check("pay page: a store with a phone number is called, as everywhere else in its store", reach == {"does": "call", "href": "tel:5550100142", "to": "(555) 010-0142"}, reach)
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
check("but not on the day they booked", jobs("auto@example.com", "Balance due%") == 0, mail("auto@example.com", "Balance due%"))
booked_before(c)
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

# ------------------------------------------------------------------ What is promised is what is there
status = lambda oid, to, **kw: call(a, "status", "/api", workspace=space, rev=get(a, "/api")["rev"], id=oid, status=to, **kw)
c = book(48, "promise@example.com")
pays(c, 10000, "pi_promise_1")
overlay({"method": "POST", "path": r"^/v1/refunds$", "fields": {"status": "pending", "id": "re_promise_1"}})
owner("refund", c["id"], amount=6000, pi="pi_promise_1")
overlay()
status(c["id"], "Canceled", keep="Rain check")
write(a, "order", c=order(c["id"])["c"], lines=[{"id": tent["id"], "qty": 1}], start=str(start + datetime.timedelta(days=50)), end=str(start + datetime.timedelta(days=51)))
later = get(a, "/api")["orders"][0]["id"]
write(a, "credit", id=later, **{"from": c["id"]})
check("a rain check given while a refund is on its way holds only what is left",
      (order(c["id"])["paid"], order(later)["paid"]) == (0, 4000) and "USD 40.00 is saved" in mail("promise@example.com", "%canceled%"),
      (order(c["id"])["paid"], order(later)["paid"], mail("promise@example.com", "%canceled%")))

c = book(52, "kept@example.com")
pays(c, 10000, "pi_kept_1")
owner("hold", c["id"], amount=order(c["id"])["deposit"])
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(c["id"], order(c["id"])["checkout"]["id"], order(c["id"])["deposit"], "pi_kept_hold", paid=False), acct))
owner("capture", c["id"], amount=3000, reason="Cleaning")
status(c["id"], "Canceled", keep="Rain check")
check("a rain check leaves out a security deposit the store kept", order(c["id"])["paid"] == 13000 and "USD 100.00 is saved" in mail("kept@example.com", "%canceled%"), mail("kept@example.com", "%canceled%"))

c = book(54, "deposit-only@example.com")
owner("hold", c["id"], amount=order(c["id"])["deposit"])
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(c["id"], order(c["id"])["checkout"]["id"], order(c["id"])["deposit"], "pi_only_hold", paid=False), acct))
owner("charge", c["id"], amount=10000)
opened = order(c["id"]).get("checkout")
code, body = owner("capture", c["id"], amount=3000, reason="Cleaning")
check("a deposit is not kept while a payment link asks for the amount from before that", bool(opened) and code == 409 and "payment link is open" in body["error"]
      and not order(c["id"]).get("kept") and order(c["id"])["held"], (code, body))
owner("expire", c["id"])
code, body = owner("capture", c["id"], amount=3000, reason="Cleaning")
check("and it is once the link is closed", code == 200 and order(c["id"])["kept"] == 3000, (code, body))
code, body = status(c["id"], "Canceled", keep="Rain check")
check("there is no rain check for the kept deposit alone", code == 400 and "Choose to keep it" in body["error"], (code, body.get("error")))
check("it can be kept", status(c["id"], "Canceled", keep="Keep")[0] == 200)

# ------------------------------------------------------------------ A booking made larger before it is paid
c = book(56, "larger@example.com")
o = order(c["id"])
write(a, "order", id=o["id"], c=o["c"], lines=[{"id": tent["id"], "qty": 4}], start=o["start"], end=o["end"])
where = link(mail("larger@example.com", "%request%"))
code, body = public("balance", **where)
check("a booking made larger asks for a quarter of its new price", body["options"] == [10000, 40000] and body["total"] == 40000, body)
configure(upfront="Full amount", autoReserve=True, balanceDays=60)
write(a, "order", id=o["id"], c=o["c"], lines=[{"id": tent["id"], "qty": 5}], start=o["start"], end=o["end"])
check("and for all of it where the store takes the full amount", public("balance", **where)[1]["options"] == [50000], public("balance", **where)[1])
configure(upfront="Percentage", upfrontAmount=2500, upfrontMinimum=5000, autoReserve=True, balanceDays=60)

# ------------------------------------------------------------------ An item that is only delivered, and somebody who fetches it
configure(upfront="Percentage", upfrontAmount=2500, upfrontMinimum=5000, autoReserve=True, balanceDays=60, delivery=True)
write(a, "product", **{**tent, "deliveryOnly": True})
write(a, "order", c=o["c"], draft=True, delivery=False, lines=[{"id": tent["id"], "qty": 1}], start=str(start + datetime.timedelta(days=58)), end=str(start + datetime.timedelta(days=59)))
fetched = get(a, "/api")["orders"][0]["id"]
where = dict(zip(("id", "key"), write(a, "sendQuote", id=fetched)["quoteLink"].split("#")[1].split(".")))
where["id"] = int(where["id"])
sent = public("balance", **where)[1]["quote"]
code, body = public("accept", **where, name="Dana Doe", accepted=True, round=sent["round"], total=sent["total"])
check("the customer accepts what staff priced as a pickup", code == 200 and order(fetched)["status"] == "Reserved", (code, body))
code, body = pays(where, 5000, "pi_fetched_1", link=True)
check("and pays it as one", code == 200 and (order(fetched)["paid"], order(fetched)["delivery"], order(fetched)["fee"]) == (5000, False, 0), (code, body, order(fetched)))
write(a, "product", **{**tent, "deliveryOnly": False})
configure(upfront="Percentage", upfrontAmount=2500, upfrontMinimum=5000, autoReserve=True, balanceDays=60)

# ------------------------------------------------------------------ Money given back is not asked for again
c = book(40, "gift@example.com")
pays(c, 10000, "pi_gift_1")
owner("refund", c["id"], amount=2500, pi="pi_gift_1")
part = book(41, "part@example.com")
pays(part, 5000, "pi_part_9")
owner("refund", part["id"], amount=1000, pi="pi_part_9")
booked_before(c)
booked_before(part)
for _ in range(2):
    subprocess.run(["node", "server/worker.mjs", "--once"], env={**os.environ, "RELAY_RUNTIME": "1"}, capture_output=True, timeout=120)
check("a refund on a booking that was paid in full is not asked back by itself", jobs("gift@example.com", "Balance due%") == 0, mail("gift@example.com", "Balance due%"))
check("one that is still owed for gets its reminder", "Balance due: USD 60.00 (USD 40.00 of USD 100.00 paid)" in mail("part@example.com", "Balance due%"), mail("part@example.com", "Balance due%"))
told = mail("gift@example.com", "Refund issued%")
check("a refund to the card says when it arrives", "Card refunds usually take a few business days to arrive." in told, told)
code, body = owner("remind", c["id"])
check("the store can still ask for it by hand", code == 200 and "Balance due: USD 25.00" in mail("gift@example.com", "Balance due%"), (code, body))

# ------------------------------------------------------------------ What a refund leaves to pay
c = book(42, "goodwill@example.com")
pays(c, 10000, "pi_waive_1")
code, body = owner("refund", c["id"], amount=2500, pi="pi_waive_1", owed=False)
o = order(c["id"])
back = next(p for p in o["payments"] if p["amount"] == -2500)
check("a refund that is not owed again takes the price down with it", code == 200 and (o["paid"], balance(o), back.get("waived")) == (7500, 0, 2500), (code, body, o["paid"], balance(o)))
code, body = owner("remind", c["id"])
check("nothing is left to ask for", code >= 400, (code, body))
where = link(asked["goodwill@example.com"])
code, body = public("balance", **where)
check("the pay page lists what came off", {"text": "Price adjustment", "amount": -2500} in body["rows"] and body["total"] == body["paid"] == 7500, body)
failed = copy.deepcopy(REFUND)
failed.update(id=back["refund"], status="failed", amount=2500, payment_intent="pi_waive_1", metadata=meta(c["id"]))
deliver("/hooks", RENTAL_SECRET, event("refund.failed", failed, acct))
o = order(c["id"])
check("when it fails, the price and the payment are back as they were", (o["paid"], balance(o)) == (10000, 0) and not o.get("adjust"), (o["paid"], balance(o), o.get("adjust")))
c = book(43, "later@example.com")
pays(c, 10000, "pi_waive_2")
owner("refund", c["id"], amount=2000, pi="pi_waive_2")
o = order(c["id"])
owes = balance(o)
write(a, "waive", id=c["id"])
check("one that left something to pay can be let go of afterwards", (owes, balance(order(c["id"]))) == (2000, 0), (owes, balance(order(c["id"]))))

c = book(44, "again@example.com")
pays(c, 10000, "pi_again_1")
code, body = owner("refund", c["id"], amount=2500, pi="pi_again_1", owed=True)
told = mail("again@example.com", "Refund issued%")
check("one that has to be paid again says so, with a way to pay", code == 200 and balance(order(c["id"])) == 2500 and "Left to pay: USD 25.00" in told and "/balance?store=" in told, (code, body, told))
owner("refund", c["id"], amount=2500, pi="pi_again_1", owed=False)
o = order(c["id"])
check("one after it that has not leaves the first to pay", (o["paid"], balance(o)) == (5000, 2500), (o["paid"], balance(o)))

# ------------------------------------------------------------------ Whose card refund failed stands under Needs attention
def became(status, rid, amount, pi, oid):
    v = copy.deepcopy(REFUND)
    v.update(id=rid, status=status, amount=amount, payment_intent=pi, metadata=meta(oid))
    return deliver("/hooks", RENTAL_SECRET, event("refund.failed" if status == "failed" else "refund.updated", v, acct))


on_card = lambda oid, pi: sum(p.get("remaining", 0) for p in order(oid)["payments"] if p.get("pi") == pi)
staff = lambda op, oid, who=a, **kw: call(who, op, "/api", workspace=space, rev=get(who, "/api")["rev"], id=oid, **kw)
last_log = lambda: sql(f"select action||' by '||actor from audit where space='{space}' order by id desc limit 1")
rows_of = lambda oid: [t for i, t in attention(a) if i == oid]
failed_on = its_day(zone).strftime("%b %-d")
REFUNDS = {"method": "POST", "path": r"^/v1/refunds$"}
c = book(60, "waits@example.com")
pays(c, 10000, "pi_wait_1")
w = c["id"]
owner("refund", w, amount=5000, pi="pi_wait_1")
check("a refund that went out is nothing to look at", rows_of(w) == [], rows_of(w))
rid = order(w)["payments"][-1]["refund"]
became("failed", rid, 5000, "pi_wait_1", w)
check("one that fails later is listed, with whose money it is, how much and since when", rows_of(w) == [f"#{w} · Refund needs review | Rent · $50 card refund failed on {failed_on}"], attention(a))
check("and the email about it says so", "Needs attention" in mail(email, f"%Refund failed%#{w}"), mail(email, f"%Refund failed%#{w}"))
# In cash, a part of it.
code, body = staff("payment", w, refund=True, amount=6000, method="Cash")
check("card money still goes back to the card, but for what failed", code == 409 and body["error"] == "What came by card goes back to the card. The owner does that under Payment on the order." and order(w)["paid"] == 10000, (code, body.get("error")))
code, body = staff("payment", w, refund=True, amount=2000, method="Cash", owed=False)
o = order(w)
check("that much can be typed in as given back, and can no longer go back to the card too", code == 200 and (o["paid"], o["cardPaid"], on_card(w, "pi_wait_1"), balance(o)) == (8000, 8000, 8000, 0), (code, body.get("error"), o["payments"]))
check("what is left of it stays", rows_of(w) == [f"#{w} · Refund needs review | Rent · $30 left to give back, a card refund failed on {failed_on}"], attention(a))
# The rest to the card again. That one is not finished, fails, and then works.
overlay({**REFUNDS, "fields": {"status": "pending", "id": "re_wait_2"}})
code, body = owner("refund", w, amount=3000, pi="pi_wait_1")
check("one that is on its way again is nothing to do", code == 200 and rows_of(w) == [], (code, body, attention(a)))
became("failed", "re_wait_2", 3000, "pi_wait_1", w)
check("if that fails too, the row is back with the same amount", rows_of(w) == [f"#{w} · Refund needs review | Rent · $30 card refund failed on {failed_on}"], attention(a))
overlay({**REFUNDS, "fields": {"status": "succeeded", "id": "re_wait_3"}})
owner("refund", w, amount=3000, pi="pi_wait_1")
overlay()
o = order(w)
check("and once it went through, the row is gone", rows_of(w) == [] and (o["paid"], o["cardPaid"], on_card(w, "pi_wait_1")) == (5000, 5000, 5000) and sum(p["amount"] for p in o["payments"]) == 5000, (attention(a), o["payments"]))
became("failed", "re_wait_3", 3000, "pi_wait_1", w)
check("also a refund that had gone through can fail", rows_of(w) == [f"#{w} · Refund needs review | Rent · $30 card refund failed on {failed_on}"], attention(a))

# Declined on the screen of whoever pressed. The customer waits all the same.
c = book(61, "declined@example.com")
pays(c, 10000, "pi_wait_4")
no = c["id"]
overlay({**REFUNDS, "fields": {"status": "failed", "id": "re_no_1"}})
told_owners = jobs(email, "%Refund%")
code, body = owner("refund", no, amount=2500, pi="pi_wait_4")
check("one that Stripe declines at once is listed too", code == 409 and body["error"] == "Refund declined." and rows_of(no) == [f"#{no} · Refund needs review | Rent · $25 card refund failed on {failed_on}"], (code, body, attention(a)))
check("the latest stands first", [i for i, _ in attention(a)][:2] == [no, w], attention(a))
overlay({**REFUNDS, "error": {"type": "invalid_request_error", "message": "Insufficient funds in your Stripe balance."}})
code, body = owner("refund", no, amount=2500, pi="pi_wait_4")
o = order(no)
check("one that Stripe refuses as well, and the second try does not double it", code == 409 and rows_of(no) == [f"#{no} · Refund needs review | Rent · $25 card refund failed on {failed_on}"], (code, body, attention(a)))
check("no money moved, and nobody is emailed about what the screen said", o["paid"] == 10000 and len(o["payments"]) == 1 and not o.get("awaiting") and jobs(email, "%Refund%") == told_owners, o)
overlay()

# Nothing is to be given back any more, says whoever may give money back.
helpers = {}
for role in ("Viewer", "Crew", "Clerk"):
    address = f"{role.lower()}-{prefix}@example.com"
    post(a, "invite", email=address, space=space, role=role)
    helpers[role] = new()
    post(helpers[role], "accept", key=key(address), password=pw)
check("a viewer sees the row", attention(helpers["Viewer"]) == attention(a), attention(helpers["Viewer"]))
for role in ("Viewer", "Crew"):
    code, body = staff("noRefund", no, helpers[role], pi="pi_wait_4")
    check(f"but a {role.lower()} cannot settle it", code == 403 and "Your role" in body["error"] and rows_of(no), (code, body))
# One of today, which a crew delivers.
write(a, "order", c=order(no)["c"], lines=[{"id": tent["id"], "qty": 1}], start=str(today), end=str(today + datetime.timedelta(days=1)), delivery=True, address="4 Elm St, Tampa", zip="33602")
van = get(a, "/api")["orders"][0]["id"]
owner("charge", van, amount=5000)
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(van, order(van)["checkout"]["id"], 5000, "pi_wait_van"), acct))
overlay({**REFUNDS, "fields": {"status": "failed", "id": "re_no_2"}})
owner("refund", van, amount=5000, pi="pi_wait_van")
overlay()
sent = get(helpers["Crew"], "/api")
check("a crew that brings the order is told nothing about it", rows_of(van) and van in [o["id"] for o in sent["orders"]] and not any(t in json.dumps(sent) for t in ("undone", "pi_wait", '"payments"')), ([t for t in ("undone", "pi_wait", '"payments"') if t in json.dumps(sent)], attention(a), sent["orders"]))
before, letters = order(no), int(sql(f"select count(*) from jobs where space='{space}'"))
code, body = staff("noRefund", no, helpers["Clerk"], pi="pi_wait_4")
o = order(no)
check("a clerk can: the row goes, no money moves and nobody is emailed", code == 200 and rows_of(no) == [] and {**o, "undone": 0} == {**before, "undone": 0} and int(sql(f"select count(*) from jobs where space='{space}'")) == letters, (code, body.get("error"), o))
check("the log says who, and how much", last_log() == f"noRefund #{no}: $25 is not given back any more by clerk-{prefix}@example.com", last_log())
code, body = staff("noRefund", no)
check("there is nothing to settle twice", code == 400 and "No refund that failed" in body["error"], (code, body))
code, body = staff("payment", no, refund=True, amount=100, method="Cash")
check("and its card money goes back to the card only, as before", code == 409, (code, body))
code, body = owner("refund", no, amount=2500, pi="pi_wait_4")
check("they can still get it", code == 200 and order(no)["paid"] == 7500 and rows_of(no) == [], (code, body))

# Cash and card on one booking: what goes back in cash may be the cash.
c = book(62, "mixed@example.com")
pays(c, 5000, "pi_wait_5")
both = c["id"]
staff("payment", both, amount=5000, method="Cash")
owner("refund", both, amount=5000, pi="pi_wait_5")
became("failed", order(both)["payments"][-1]["refund"], 5000, "pi_wait_5", both)
code, body = staff("payment", both, refund=True, amount=4000, method="Cash", apart=True)
o = order(both)
check("cash that staff say is for something else leaves the refund to give back", code == 200 and rows_of(both) == [f"#{both} · Refund needs review | Rent · $50 card refund failed on {failed_on}"] and (o["paid"], o["cardPaid"], on_card(both, "pi_wait_5")) == (6000, 5000, 5000), (code, body.get("error"), attention(a)))
code, body = staff("status", both, status="Canceled", keep="Rain check")
check("canceled with a rain check for the money, nobody waits any more", code == 200 and rows_of(both) == [], (code, body.get("error"), attention(a)))

# The owner of a store erases a customer who still waits.
gone = book(63, "erase@example.com")
pays(gone, 10000, "pi_wait_6")
owner("refund", gone["id"], amount=10000, pi="pi_wait_6")
rid = order(gone["id"])["payments"][-1]["refund"]
staff("status", gone["id"], status="Canceled")
became("failed", rid, 10000, "pi_wait_6", gone["id"])
check("a canceled booking is listed as well", rows_of(gone["id"]) == [f"#{gone['id']} · Refund needs review | Rent · $100 card refund failed on {failed_on}"], attention(a))
them = order(gone["id"])["c"]
code, body = staff("erase", them)
check("a customer who waits for money is not erased", code == 409 and f"order #{gone['id']}" in body["error"], (code, body))
staff("noRefund", gone["id"])
check("and once that is settled, they are", staff("erase", them)[0] == 200 and rows_of(gone["id"]) == [], attention(a))

# A deposit that was kept goes back to its card only, and one on hold can be stuck there.
c = book(64, "deposit2@example.com")
kept = c["id"]
owner("hold", kept, amount=5000)
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(kept, order(kept)["checkout"]["id"], 5000, "pi_wait_7", paid=False), acct))
overlay({"method": "POST", "path": r"/cancel$", "error": REFUSED})
code, body = owner("release", kept)
check("a deposit that Stripe did not let go of is listed", code == 409 and rows_of(kept) == [f"#{kept} · Deposit needs review | Rent · $50 deposit was not released on {failed_on}"], (code, body, attention(a)))
overlay()
owner("capture", kept, amount=5000, reason="Stains")
check("until it is released or kept", rows_of(kept) == [] and order(kept)["kept"] == 5000, attention(a))
owner("refund", kept, amount=5000, pi="pi_wait_7")
became("failed", order(kept)["payments"][-1]["refund"], 5000, "pi_wait_7", kept)
code, body = staff("payment", kept, refund=True, amount=5000, method="Cash")
check("money of a kept deposit is listed when it fails, and cannot be typed in", code == 409 and rows_of(kept) == [f"#{kept} · Refund needs review | Rent · $50 card refund failed on {failed_on}"] and order(kept)["kept"] == 5000, (code, body, attention(a)))
staff("noRefund", kept)

# A broken piece that was paid by card turns up whole.
goods = lambda **kw: dict(lines=[{"id": tent["id"], "qty": 1}], start=str(today), end=str(today + datetime.timedelta(days=1)), **kw)
write(a, "customer", name="Turn Up", email="turnup@example.com")
turnup = next(p["id"] for p in get(a, "/api")["people"] if p["email"] == "turnup@example.com")
write(a, "order", c=turnup, **goods())
found = get(a, "/api")["orders"][0]["id"]
status = lambda to, **kw: call(a, "status", "/api", workspace=space, rev=get(a, "/api")["rev"], id=found, status=to, **kw)
status("Out")
status("Returned", missing=[{"id": tent["id"], "qty": 1, "amount": 4000}])
whole = balance(order(found))
where = link(mail("turnup@example.com", "%"))
code, body = pays({**where, "id": int(where["id"])}, whole, "pi_found_1", link=True)
check("a broken piece is paid by card with the rest", code == 200 and balance(order(found)) == 0, (code, body, balance(order(found))))
code, body = call(a, "count", "/api", workspace=space, rev=get(a, "/api")["rev"], id=found, missing=[])
check("found again, its money goes back first", code >= 400 and "Refund that first" in body["error"], (code, body.get("error")))
owner("refund", found, amount=4000, pi="pi_found_1", owed=False)
code, body = call(a, "count", "/api", workspace=space, rev=get(a, "/api")["rev"], id=found, missing=[])
o = order(found)
check("and then it is off, and the rental costs what it did", code == 200 and (o["paid"], balance(o)) == (whole - 4000, 0) and not o["missing"], (code, body.get("error"), o["paid"], balance(o)))

# ------------------------------------------------------------------ A card page that is open while things come and go
write(a, "order", c=turnup, **goods())
found = get(a, "/api")["orders"][0]["id"]
owner("charge", found, amount=5000)
o = order(found)
check("an open card page says until when", (o["checkout"].get("until") or 0) > 0, o.get("checkout"))
code, body = status("Out")
check("they can still be handed over", code == 200 and order(found)["status"] == "Out", (code, body.get("error")))
code, body = call(a, "extend", "/api", workspace=space, rev=get(a, "/api")["rev"], id=found, end=str(today + datetime.timedelta(days=2)))
check("the price stays as it is meanwhile, and the answer says that it ends by itself", code == 409 and "It ends by itself" in body["error"], (code, body.get("error")))
code, body = status("Returned", missing=[{"id": tent["id"], "qty": 1, "amount": 1000}])
o = order(found)
check("and counted back in, with what is broken", code == 200 and o["status"] == "Returned" and balance(o) == 11000 and o["checkout"]["amount"] == 5000, (code, body.get("error"), balance(o)))
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(found, o["checkout"]["id"], 5000, "pi_found_2"), acct))
check("what they pay there arrives", balance(order(found)) == 6000, balance(order(found)))
write(a, "order", c=turnup, **goods())
found = get(a, "/api")["orders"][0]["id"]
status("Out")
owner("hold", found, amount=5000)
code, body = status("Returned", missing=[])
check("the office ends a card page for a deposit before the order is over", code == 409 and order(found)["status"] == "Out", (code, body.get("error")))
owner("expire", found)
check("and then it goes", status("Returned", missing=[])[0] == 200, order(found)["status"])

# ------------------------------------------------------------------ A store whose plan is over
c = book(46, "over@example.com")
pays(c, 5000, "pi_over_1")
was = sql(f"select format('state=%L,trial=%L,grace=%L',state,trial,grace) from spaces where id='{space}'")
sql(f"update spaces set state='trialing',trial=now()-interval '1 day' where id='{space}'")
booked_before(c)
subprocess.run(["node", "server/worker.mjs", "--once"], env={**os.environ, "RELAY_RUNTIME": "1"}, capture_output=True, timeout=120)
told = mail("over@example.com", "Balance due%")
check("its reminder names the balance, and no card page that takes nothing", "Balance due: USD 50.00" in told and "/balance?store=" not in told and "Pay by card" not in told, told)
sql(f"update spaces set {was} where id='{space}'")

# ------------------------------------------------------------------ Automations for a card payment
for n, (name, action, text) in enumerate([("Thank them", "Create task", "Send a card"), ("Bill", "Finalize invoice", ""), ("Mark", "Tag order", "paid by card")]):
    write(a, "rules", name=name, event="Payment", action=action, text=text, enabled=True)
c = book(58, "rules@example.com")
pays(c, 5000, "pi_rules_1")
d, o = get(a, "/api"), order(c["id"])
bills = [v for v in d["documents"] if v["order"]["id"] == c["id"]]
check("a card payment runs the automations for payments, as cash does", [t["text"] for t in d["tasks"] if t["order"] == c["id"]] == ["Send a card"]
      and o["tags"] == "paid by card" and o["status"] == "Reserved" and len(bills) == 1 and bills[0]["final"], (d["tasks"], o["tags"], bills))
told = mail("rules@example.com", "Booking confirmed%")
check("the invoice has the payment on it and is in the one email about it", [p["amount"] for p in bills[0]["order"]["payments"]] == [5000] == [bills[0]["order"]["paid"]]
      and all(t in told for t in ("Payment received: USD 50.00", "Invoice #", "Paid USD 50.00", "Left to pay: USD ", "Pay by card: "))
      and jobs("rules@example.com", "Invoice%") == 0 == jobs("rules@example.com", "Payment received%"), (bills, told))
owner("refund", c["id"], amount=1000, pi="pi_rules_1")
check("a refund runs none of them", len([v for v in get(a, "/api")["documents"] if v["order"]["id"] == c["id"]]) == 1)
for r in get(a, "/api")["rules"]:
    write(a, "rules", id=r["id"], remove=True)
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
late, then = event("invoice.paid", inv), int(time.time()) - 600
signed_then = hmac.new(BILLING_SECRET.encode(), f"{then}.{json.dumps(late)}".encode(), hashlib.sha256).hexdigest()
check("billing webhook: a right signature from ten minutes ago rejected", deliver("/plans-hook", BILLING_SECRET, late, signature=f"t={then},v1={signed_then}") == 400)
once = event("customer.subscription.updated", sub)
deliver("/plans-hook", BILLING_SECRET, once)
sql(f"update spaces set plan='Pro' where id='{space}'")
check("billing webhook: the same event again changes nothing", deliver("/plans-hook", BILLING_SECRET, once) == 200 and sql(f"select plan from spaces where id='{space}'") == "Pro")

iso = sql(f"select coalesce(string_agg(subject||': '||substring(body from '.{{0,40}}[0-9]{{4}}-[0-9]{{2}}-[0-9]{{2}}.{{0,20}}'),'|'),'') from jobs where space='{space}' and body ~ '[0-9]{{4}}-[0-9]{{2}}-[0-9]{{2}}'")
check("no email writes a date in numbers", iso == "", iso)

passed = sum(results)
print(f"\n{passed}/{len(results)} payment checks passed")
sys.exit(0 if passed == len(results) else 1)
