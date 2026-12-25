"""Customer value and sales tax through the running app: tax rates with three decimals, the
store's answer on taxing delivery, old bookings that keep their totals, one booking through
everything that can change its price, the day money and cancellations count on, another day for
money that was typed in, importing an exported list, and erasing a person. Runs with the core
suite (verify.sh). The arithmetic of the reports is in figures-test.mjs, and the days of card
payments are in payments-test.py."""
import json, re, sys
from zoneinfo import ZoneInfo

exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:400]))


def call(s, op, where="/api", **kw):
    if s is not guest and where == "/api":
        kw = {"workspace": space, "rev": get(s, "/api")["rev"], **kw}
    r = s.post(url + where, json={"op": op, **kw})
    return r.status_code, r.json()


def owner(op, **kw):
    code, body = call(a, op, **kw)
    assert code == 200, (op, code, body)
    return body


def refused(what, words, s, op, **kw):
    code, body = call(s, op, **kw)
    check(what, code in (400, 403, 409) and words in body.get("error", ""), (code, body))


def js(code, value=None):
    """Runs app code in node, as the screens do. `v` is `value`; returns what `code` returns."""
    out = subprocess.run(["node", "--no-warnings", "--input-type=module", "-e",
                          "import * as lib from './app/lib.js'; import * as figures from './app/figures.js'; import * as papers from './app/papers.js'; import fs from 'node:fs';"
                          f"const v = JSON.parse(fs.readFileSync(0, 'utf8')); console.log(JSON.stringify(await (async () => {{ {code} }})()))"],
                         input=json.dumps(value), capture_output=True, text=True)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


order = lambda oid: next(o for o in get(a, "/api")["orders"] if o["id"] == oid)
settings = lambda: get(a, "/api")["settings"]
total = lambda o: js("return lib.total(v)", o)
taxed = lambda o: js("return lib.tax(v)", o)
# The store's own today: a store is in New York unless its owner says otherwise.
today = datetime.datetime.now(ZoneInfo("America/New_York")).date()
day = lambda n: str(today + datetime.timedelta(days=n))
base = dict(name="Gather Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=5000, email=email, accounts="Off", policy="No deposit",
            delivery=True, **{"day" + str(i): True for i in range(7)})


def store(**kw):
    owner("settings", **{**base, "taxRate": 8.875, **kw})


# ------------------------------------------------------------------ Tax rates
store()
check("a tax rate keeps its three decimals", settings()["tax"] == 8.875, settings()["tax"])
owner("settings", **{**base, "tax": 700})
check("a rate sent the old way still counts", settings()["tax"] == 7, settings()["tax"])
for bad in (-1, 100.5, "seven"):
    refused(f"a rate of {bad} is refused", "Enter a tax rate from 0 to 100.", a, "settings", **{**base, "taxRate": bad})
check("and changes nothing", settings()["tax"] == 7)
run("business", name="Gather Co", industry="Party", zone="America/New_York", tax="8.875")
check("the setup page keeps three decimals too", settings()["tax"] == 8.875, settings()["tax"])
check("and refuses a wrong rate in words", "Enter a tax rate" in run("business", name="Gather Co", industry="Party", zone="America/New_York", tax="101", status=400)["error"])
owner("customer", name="Pat Rivera", email="pat@example.com", phone="727 555 0101", customerTax=6.125)
owner("customer", name="First Church", email="church@example.com", customerTax=0)
owner("customer", name="Sam Ortiz", email="sam@example.com")
check("a rate left empty is no 0%", "Enter a tax rate" in run("business", name="Gather Co", industry="Party", zone="America/New_York", tax=" ", status=400)["error"]
      and settings()["tax"] == 8.875, settings()["tax"])
people = {p["name"]: p for p in get(a, "/api")["people"]}
check("a customer's own rate: three decimals, none at all, or the store's", people["Pat Rivera"]["customerTax"] == 6.125
      and people["First Church"]["customerTax"] == 0 and people["Sam Ortiz"].get("customerTax") is None, people)
refused("a wrong rate on a customer is refused", "Enter a tax rate from 0 to 100.", a, "customer", name="X", email="x@example.com", customerTax=140)

# Enough chairs for all bookings of a day, also in the evening, when those of a store in another
# place fall on the same one.
for p in [dict(name="Chair", rate=200, stock=1000), dict(name="Lesson", rate=5000, basis="Fixed", service=True, stock=0, exempt=True)]:
    owner("product", **{"visible": True, **p})
item = {p["name"]: p["id"] for p in get(a, "/api")["products"]}
write(a, "trialOrder", start=day(1), end=day(2))  # catalog edits clear the rehearsal
publish(run("preflight"))


def body(who="Sam Ortiz", first=0, chairs=50, **kw):
    return dict(c=people[who]["id"], start=day(first), end=day(first + 1),
                **{"lines": [{"id": item["Chair"], "qty": chairs}], "delivery": True, "address": "12 Oak St, Tampa, FL 33602", "zip": "33602", "fee": 5000, "feeName": "Delivery", **kw})


def book(*args, **kw):
    return owner("order", **body(*args, **kw))["orders"][0]["id"]


def again(oid, **kw):
    """Saves an open booking once more, as the owner's form does. today=True: with the
    prices of today, as its button does."""
    o = order(oid)
    owner("order", **{**{k: o.get(k) for k in ("id", "c", "start", "end", "delivery", "address", "zip", "fee", "feeName")},
                      "lines": [{"id": l["id"], "qty": l["qty"]} for l in o["lines"]], **kw})
    return order(oid)


# ------------------------------------------------------------------ Tax on delivery
store()
check("without an answer, delivery is taxed as before", settings().get("taxDelivery") is not False)
first = book()
check("a delivery is taxed", taxed(order(first)) == 1331 and total(order(first)) == 16331, order(first))
owner("issue", id=first, kind="Invoice")
store(taxDelivery="no")
check("the store can leave delivery out of sales tax", settings()["taxDelivery"] is False)
store(minimum=1)
check("saving other settings keeps that answer", settings()["taxDelivery"] is False)
check("a booking made before does not change", total(order(first)) == 16331 and order(first).get("feeExempt") is False, order(first))
o = again(first, note="Gate code 12")
check("nor when it is saved again", taxed(o) == 1331 and total(o) == 16331 and o.get("feeExempt") is False, (taxed(o), total(o)))
o = again(first, today=True)
check("until staff ask for the prices of today", taxed(o) == 888 and total(o) == 15888 and o.get("feeExempt") is True, (taxed(o), total(o)))
invoice = next(v for v in get(a, "/api")["documents"] if v["order"]["id"] == first)
check("the invoice made before keeps its total", total(invoice["order"]) == 16331)
owner("issue", id=first, kind="Invoice")
invoice = next(v for v in get(a, "/api")["documents"] if v["order"]["id"] == first)
check("a new invoice has the new one", total(invoice["order"]) == 15888)
own, free = order(book("Pat Rivera")), order(book("First Church"))
check("a customer's own rate leaves delivery out too", taxed(own) == 613 and taxed(free) == 0, (taxed(own), taxed(free)))
cleaning = order(book(feeName="Cleaning"))
check("the same line under another name is still taxed", taxed(cleaning) == 1331 and cleaning.get("feeExempt") is False, cleaning)
renamed = order(book(feeName="Delivery and setup"))
check("a delivery with more to its name is not", taxed(renamed) == 888, renamed)
pickup = order(book(delivery=False, address="", zip="", fee=0))
check("a pickup has nothing to leave out", taxed(pickup) == 888 and pickup.get("feeExempt") is False, pickup)

# Paid in full while delivery was taxed. Today's prices lower the total by that tax.
store(taxDelivery="yes")
full = book("Sam Ortiz", 2)
owner("payment", id=full, amount=16331, method="Cash")
store(taxDelivery="no")
o = order(full)
note = dict({"today": True}, **{k: o.get(k) for k in ("id", "c", "start", "end", "delivery", "address", "zip", "fee", "feeName")}, lines=[{"id": item["Chair"], "qty": 50}], note="Gate code 12")
refused("a paid booking that would now cost less says how much to refund", "now comes to $158.88 and $163.31 is paid. Refund $4.43 first", a, "order", **note)
owner("payment", id=full, amount=443, method="Cash", refund=True)
o = again(full, today=True, note="Gate code 12")
check("and can be changed after that", total(o) == o["paid"] == 15888 and o["note"] == "Gate code 12", o)
paid_day = js("return figures.taxReport({ people: [], orders: [v] }, { basis: 'Payment date' })", o)
check("its refund is no missing piece in the report", paid_day["outside"]["missing"] == 0 and paid_day["lines"]["refunds"] == 443 and paid_day["lines"]["tax"] == taxed(o), paid_day)

draft = book(draft=True)
check("a draft is priced the same way", taxed(order(draft)) == 888)
store(taxDelivery="yes")
check("the store can tax it again", settings()["taxDelivery"] is True)
check("a draft keeps its price too", taxed(again(draft, draft=True)) == 888)
quote = """
const { reprice } = await import('./server/booking.mjs'); const out = [];
for (const taxDelivery of [true, false]) { const p = reprice({ ...v.d, settings: { ...v.d.settings, taxDelivery } }, v.o); out.push([p.problem || '', lib.total(p)]); }
return out;"""
check("a quote is checked against the store's answer of today", js(quote, dict(d=get(a, "/api"), o=order(draft))) == [["", 16331], ["", 15888]])
refused("reserving a draft at another price than it says is asked first", "changed since this draft was saved. It says $158.88 and would now be $163.31. Press “Edit order”", a, "status", id=draft, status="Reserved")
again(draft)
check("the form reserves it at the price it says", order(draft)["status"] == "Reserved" and taxed(order(draft)) == 888, order(draft))
draft = book(draft=True)
store(taxDelivery="no")
again(draft, today=True)
check("or at the one of today", order(draft)["status"] == "Reserved" and taxed(order(draft)) == 888, order(draft))
store(taxDelivery="yes")

# ------------------------------------------------------------------ Booked at the prices of then
owner("product", name="Tent", rate=20000, stock=9, visible=True)
item["Tent"] = next(p["id"] for p in get(a, "/api")["products"] if p["name"] == "Tent")
SPRING = dict(name="SPRING", kind="Percentage", value=1000, minimum=5000, scope="All products", ids=[], enabled=True, limit=1)
owner("coupons", **SPRING)
coupon = next(v["id"] for v in get(a, "/api")["coupons"] if v["name"] == "SPRING")
sam = lambda **kw: owner("customer", id=people["Sam Ortiz"]["id"], name="Sam Ortiz", email="sam@example.com", **kw)
sam(discount=500)
store(policy="Percentage", amount=2000)
pickup = dict(delivery=False, address="", zip="", fee=0, feeName="")
plain, saver = book(first=30, **pickup), book(first=30, who="Pat Rivera", code="SPRING", **pickup)
was = {n: (total(order(n)), order(n)["deposit"]) for n in (plain, saver)}
check("booked: a customer's discount, a coupon, tax and a deposit", was == {plain: (10343, 2069), saver: (9551, 1910)}, was)
owner("product", id=item["Chair"], name="Chair, white", rate=300, stock=1000, visible=True)
owner("coupons", **{**SPRING, "id": coupon, "value": 500, "enabled": False})
sam(discount=1000)
store(taxRate=10, policy="Fixed amount", amount=9900)
for n in was:
    o = again(n, note="Ring twice", code=order(n).get("code"))
    check(f"a note changes nothing else on #{n}, whatever the store changed since", (total(o), o["deposit"]) == was[n] and o["note"] == "Ring twice", (total(o), o["deposit"], was[n]))
o = again(plain, start=day(33), end=day(35))
check("two days cost two days at the booked price", total(o) == 20686 and [l["name"] for l in o["lines"]] == ["Chair"], (total(o), o["lines"]))
o = again(plain, start=day(33), end=day(34), lines=[{"id": item["Chair"], "qty": 50}, {"id": item["Tent"], "qty": 1}])
check("what is added takes the price of today, at the tax and discount of the booking", [l["rate"] for l in o["lines"]] == [200, 20000] and total(o) == 31029, (total(o), o["lines"]))
o = again(plain, start=day(33), end=day(34), lines=[{"id": item["Chair"], "qty": 50}], today=True)
check("asked for, all of it is today's", total(o) == 14850 and o["deposit"] == 9900 and o["lines"][0]["name"] == "Chair, white", (total(o), o["deposit"], o["lines"]))
refused("a coupon that is over is not in today's prices", "Coupon not active.", a, "order", **{**body("Pat Rivera", 30, **pickup), "id": saver, "code": "SPRING", "today": True})
o = again(saver, c=people["First Church"]["id"], code="")
check("another customer brings their own tax rate", taxed(o) == 0 and total(o) == 10000, (taxed(o), total(o)))
owner("product", id=item["Chair"], name="Chair", rate=200, stock=1000, visible=True)
sam(discount=0)
store(taxDelivery="yes")


def ask(**kw):
    """What a visitor's cart shows, and the booking they get."""
    shop = get(guest, path)
    chair = next(p for p in shop["products"] if p["name"] == "Chair")
    cart = dict(start=day(20), end=day(21), delivery=True, lines=[dict(chair, qty=30)])
    seen = js("const r = { ...v.cart, fee: v.s.deliveryFee, feeName: 'Delivery', tax: v.s.tax };"
              "r.feeExempt = lib.untaxedFee(v.s, r); return [lib.total(r), r.feeExempt];", dict(cart=cart, s=shop["settings"]))
    code, made = call(guest, "request", path, **{**cart, "name": "Kim Vale", "email": "kim@example.com", "phone": "727 555 0133", "address": "9 Elm St, Tampa, FL 33606", "zip": "33606", **kw})
    assert code == 200, made
    return seen, max(get(a, "/api")["orders"], key=lambda o: o["id"])


for choice, flag, tax in (("yes", False, 976), ("no", True, 533)):
    store(taxDelivery=choice)
    seen, made = ask(feeExempt=not flag, feeName="Cleaning", tax=0)
    check(f"a visitor pays what the cart shows, delivery taxed: {choice}", seen == [6000 + 5000 + tax, flag] and total(made) == seen[0], (seen, total(made)))
    check("and cannot choose the tax themselves", made.get("feeExempt") is flag and made["tax"] == 8.875 and taxed(made) == tax, made)

# ------------------------------------------------------------------ Bookings from before
# A booking as it was kept before the store had a choice: no answer on it at all.
old = book("Sam Ortiz", 3, lines=[{"id": item["Chair"], "qty": 77}, {"id": item["Lesson"], "qty": 1}], fixedMode=True, fixed=1234)
sql(f"update orders set record=record-'feeExempt'-'canceledOn' where space='{space}' and id={old}")
before = """const gross = lib.subtotal(v), net = gross - (v.discount || 0), exempt = v.lines.reduce((n, l) => n + (l.exempt ? lib.lineTotal(l, v) : 0), 0);
return net + Math.round((net * (1 - exempt / gross) * v.tax) / 100);"""
o = order(old)
check("a booking from before keeps its total to the cent", "feeExempt" not in o and total(o) == js(before, o), (total(o), js(before, o), o.get("feeExempt")))
owner("issue", id=old, kind="Invoice")
invoice = next(v for v in get(a, "/api")["documents"] if v["order"]["id"] == old)
check("so does its invoice", total(invoice["order"]) == total(o))
refused("it can be paid up to that total and no further", "Record that, and give $0.01 back.", a, "payment", id=old, amount=total(o) + 1, method="Cash")
owner("payment", id=old, amount=total(o), method="Cash")
check("and is then paid in full", order(old)["paid"] == total(order(old)) == total(o))
report = "return figures.taxReport(v.d, v.how)"
row = next(r for r in js(report, dict(d=get(a, "/api"), how={}))["rows"] if r["o"]["id"] == old)
check("the report counts its delivery as taxed, as it was", row["tax"] == taxed(o) and row["taxable"] + row["untaxed"] + row["tax"] == total(o), row)

# ------------------------------------------------------------------ Whose day it is
# Two places that are never on the same day as each other: one of them is not on the server's.
now = lambda zone: js("return new Intl.DateTimeFormat('sv-SE', { timeZone: v }).format()", zone)
zone = next(z for z in ("Pacific/Kiritimati", "Pacific/Pago_Pago") if now(z) != str(datetime.date.today()))
sql(f"update spaces set prefs=prefs||'{{\"zone\":\"{zone}\"}}' where id='{space}'")
here = now(zone)
paid = book("Sam Ortiz", 6)
owner("payment", id=paid, amount=5000, method="Cash")
owner("payment", id=paid, amount=1000, method="Cash", refund=True)
check("money counts on the store's own day", [p["date"] for p in order(paid)["payments"]] == [here, here] and here != str(datetime.date.today()), (order(paid)["payments"], here))
owner("status", id=paid, status="Canceled", keep="Rain check")
o = order(paid)
check("a cancellation remembers its day", o.get("canceledOn") == here, o)
year = js("return lib.date(365, v)", here)
check("a rain check runs from it", o["raincheck"][:4] == year[:4] and abs((datetime.date.fromisoformat(o["raincheck"]) - datetime.date.fromisoformat(year)).days) <= 2, (o["raincheck"], here))
spend = book("Sam Ortiz", 8)
owner("credit", id=spend, **{"from": paid})
check("money moved from a rain check too", {p["date"] for v in (paid, spend) for p in order(v)["payments"]} == {here}, (order(paid)["payments"], order(spend)["payments"]))
_, lapsing = ask()
sql(f"update orders set record=record||'{{\"until\":1}}' where space='{space}' and id={lapsing['id']}")
o = order(lapsing["id"])
check("a request nobody answered in time is canceled on that day", o["status"] == "Canceled" and o.get("canceledOn") == here, o)
# At eight in the evening in New York the server is a day ahead, and people book then.
tomorrow, before = js("return [lib.date(1, v), lib.date(-1, v)]", here)
store(lead=1)
shop = get(guest, path)
trip = lambda start: call(guest, "request", path, start=start, end=js("return lib.date(1, v)", start), lines=[dict(next(p for p in shop["products"] if p["name"] == "Chair"), qty=1)], name="Kim Vale", email="kim@example.com", phone="727 555 0133")
check("with a day's notice the first day to book is the store's tomorrow", [trip(d)[0] for d in (here, tomorrow)] == [400, 200], (here, trip(here), trip(tomorrow)))
o = max(get(a, "/api")["orders"], key=lambda o: o["id"])
check("and the booking is dated on the store's own day", o["created"] == here, (o["created"], here))
store(lead=0)
check("without notice it is the store's today", [trip(d)[0] for d in (before, here)] == [400, 200], (here, trip(before), trip(here)))
due = max(get(a, "/api")["orders"], key=lambda o: o["id"])["id"]
owner("status", id=due, status="Reserved")
owner("status", id=due, status="Out")
check("which can go out the same evening", order(due)["status"] == "Out", order(due))
check("a booking that is not canceled has no such day", not any(o.get("canceledOn") for o in get(a, "/api")["orders"] if o["status"] != "Canceled"))
check("a payment at 11 at night in New York is that day's", js("const { clock } = await import('./server/letters.mjs'); return clock({ prefs: { zone: v } }, Date.parse('2026-02-01T04:00:00Z')).today", "America/New_York") == "2026-01-31")
sql(f"update spaces set prefs=prefs||'{{\"zone\":\"America/New_York\"}}' where id='{space}'")

# ------------------------------------------------------------------ One person, several records
store(taxDelivery="no")
owner("customer", name="Dana Cole", email="Dana@example.com", phone="813 555 0101")
for name in ("Dana Cole", "Dana R. Cole"):
    owner("import", kind="customer", rows=[{"name": name, "email": "dana@example.com", "phone": "813 555 0101", "tags": "VIP", "bookings": "9", "owes": "12.50", "id": 1, "paid": 7}])
danas = [p for p in get(a, "/api")["people"] if p["name"].startswith("Dana")]
people.update({n: p for n, p in zip("123", danas)})
check("an exported list goes back in, and only its first columns count", len(danas) == 3 and len({p["id"] for p in danas}) == 3
      and danas[-1].get("tags") == "VIP" and not any(k in p for p in danas for k in ("bookings", "owes", "paid")), danas)
trips = [book(k, first) for k, first in (("1", 0), ("2", 0), ("3", 1))]
for oid in trips[:2]:
    owner("payment", id=oid, amount=total(order(oid)), method="Cash")
    owner("status", id=oid, status="Out")
    owner("status", id=oid, status="Returned")
value = lambda: js("return Object.fromEntries(figures.customerValues(v))", get(a, "/api"))
worth = value()
one = [worth[str(p["id"])] for p in danas]
check("three records with one email are one person", one[0] == one[1] == one[2] and one[0]["bookings"] == 3 and one[0]["spent"] == 2 * 15888 and one[0]["due"] == 15888, one)
helper_mail = "clerk" + email
post(a, "invite", email=helper_mail, space=space, role="Crew")
helper = new()
post(helper, "accept", key=key(helper_mail), password=pw)


def keys(v):
    if isinstance(v, dict):
        return set(v) | set().union(*map(keys, v.values())) if v else set()
    return set().union(*map(keys, v)) if isinstance(v, list) and v else set()


seen = get(helper, "/api")
check("a crew member is told nothing about tax", trips[2] in [o["id"] for o in seen["orders"]] and not {"feeExempt", "taxDelivery", "canceledOn", "tax"} & keys(seen), keys(seen))
refused("and cannot erase anyone", "Your role", helper, "erase", id=danas[0]["id"])
sql(f"update roles set kind='Clerk' where space='{space}' and who=(select id from staff where email='{helper_mail}')")
post(helper, "login", email=helper_mail, password=pw)
refused("a clerk cannot change what is taxed", "Your role", helper, "settings", **{**base, "taxRate": 0, "taxDelivery": "no"})
code, answer = call(helper, "erase", id=danas[0]["id"])
check("or erase anyone", code in (401, 403) and len([p for p in get(a, "/api")["people"] if p["name"].startswith("Dana")]) == 3, (code, answer))

refused("nobody is erased while a booking of another record of theirs is open", "Resolve open bookings", a, "erase", id=danas[0]["id"])
owner("payment", id=trips[2], amount=total(order(trips[2])), method="Cash")
owner("status", id=trips[2], status="Out")
owner("status", id=trips[2], status="Returned")
sql(f"update orders set record=record||'{{\"zip\":\"\"}}' where space='{space}' and id={trips[1]}")  # an address, and no code of its own
places = lambda: [js(report + ".groups", dict(d=get(a, "/api"), how=dict(basis=b, group="Postal code"))) for b in ("Rental date", "Payment date")]
owner("status", id=trips[0], status="Archived")  # filed away: nothing left to settle
was, spent = places(), value()[str(danas[0]["id"])]["spent"]
loyal = lambda: [js(f"return figures.{what}", get(a, "/api")) for what in ("newAndRepeat(v, '', '')", "byCustomer(v).map(({ name, ...r }) => r)")]
regular = loyal()
check("the report knows where all of it went", any(g["name"] == "33602" and g["bookings"] >= 3 for g in was[0]), was)
owner("erase", id=danas[0]["id"])
state = get(a, "/api")
left = [p for p in state["people"] if p["id"] in {v["id"] for v in danas}]
check("erasing one erases every record with that email", len(left) == 3 and all(p["name"].startswith("Removed customer") and not p["email"] and not p.get("phone") for p in left), left)
check("no trace of them on their bookings", not any(o.get("address") or o.get("note") for o in state["orders"] if o["id"] in trips) and "dana" not in json.dumps(state).lower())
check("the sales tax report is the same to the cent", places() == was, (places(), was))
gone = js("return Object.fromEntries(figures.customerValues(v))", state)
check("and what they spent is still counted, as one person's", all(gone[str(p["id"])]["spent"] == spent and gone[str(p["id"])]["bookings"] == 3 for p in danas), (spent, [gone[str(p["id"])] for p in danas]))
check("so new, repeat and customer figures stay as they were", loyal() == regular and regular[0]["again"]["bookings"] >= 2, (loyal()[0], regular[0]))
owner("customer", id=danas[1]["id"], name="Dana Cole", email="dana@example.com")
owner("erase", id=danas[1]["id"])
check("erasing one of them again takes nobody else along", len([p for p in get(a, "/api")["people"] if p["name"].startswith("Removed customer")]) == 3, get(a, "/api")["people"])
# A deleted record's number goes to the next customer, who is somebody else.
for name in ("Lee", "Lee Chan"):
    owner("customer", name=name, email="lee@example.com")
lees = [p["id"] for p in get(a, "/api")["people"] if p["email"] == "lee@example.com"]
owner("erase", id=lees[0])
owner("customer", id=max(lees), remove=True)
owner("customer", name="Walk-in", email="")
new_one = next(p for p in get(a, "/api")["people"] if p["name"] == "Walk-in")
check("a new customer is never taken for a removed one", new_one["id"] == max(lees) and value()[str(max(lees))]["ids"] == [max(lees)], (lees, value()[str(max(lees))]))

# ------------------------------------------------------------------ The day of a payment that was typed in
spelled = lambda n, form="%b %-d, %Y": f"{today + datetime.timedelta(days=n):{form}}"
last_said = lambda: sql(f"select action from audit where space='{space}' order by id desc limit 1")
said_to = lambda oid: sql(f"select subject||chr(10)||body from jobs where space='{space}' and booking='{oid}' and kind in ('paid','refund') order by created desc,ctid desc limit 1")
letters = lambda oid: int(sql(f"select count(*) from jobs where space='{space}' and booking='{oid}'"))
rows = lambda oid: [(p["date"], p["amount"]) for p in order(oid)["payments"]]
in_all = lambda: js("return Object.fromEntries(figures.moneyByDay(v))", get(a, "/api"))
owner("customer", name="Lou Friday", email="lou@example.com")
people["Lou Friday"] = next(p for p in get(a, "/api")["people"] if p["name"] == "Lou Friday")
dated = book("Lou Friday", 12)
was = in_all()
owner("payment", id=dated, amount=5000, method="Check", date=day(-3))
check("a payment gets the day that staff chose", rows(dated) == [(day(-3), 5000)] and order(dated)["payments"][0]["entered"] == day(0), order(dated)["payments"])
check("and counts on that day in the reports", in_all().get(day(-3), 0) - was.get(day(-3), 0) == 5000 and in_all().get(day(0)) == was.get(day(0)), (was, in_all()))
check("the activity log says which day", last_said() == f"payment #{dated}: payment of $50 dated {spelled(-3)}", last_said())
check("and so does the email", said_to(dated).count(f"Payment received: USD 50.00 on {spelled(-3, '%B %-d, %Y')}") == 2, said_to(dated))
owner("payment", id=dated, amount=1000, method="Cash")
check("without a day it is the store's today, as from a page that was open before", rows(dated)[-1] == (day(0), 1000) and "entered" not in order(dated)["payments"][-1] and last_said() == f"payment #{dated}", (rows(dated), last_said()))
check("and the email names none", "Payment received: USD 10.00\n" in said_to(dated) and " on " + spelled(0, "%B") not in said_to(dated), said_to(dated))
owner("payment", id=dated, amount=1000, method="Cash", date=day(0))
check("today chosen by hand is no different", "entered" not in order(dated)["payments"][-1] and last_said() == f"payment #{dated}", order(dated)["payments"])
kept = rows(dated)
for what, date_, words in (("tomorrow", day(1), f"The date cannot be after today, {spelled(0)}."), ("the year 202", "0202-05-20", "Check the year of the date. It cannot be before Jan 1,"), ("February 30", f"{today.year - 1}-02-30", "Check the date."), ("no day", "yesterday", "Check the date."), ("a list", [day(-1)], "Check the date.")):
    refused(f"{what} is refused", words, a, "payment", id=dated, amount=100, method="Cash", date=date_)
refused("a refund cannot be from before the payment", f"Nothing was paid on this order by {spelled(-4)}, so $20 cannot have gone back then.", a, "payment", id=dated, amount=2000, method="Cash", refund=True, owed=True, date=day(-4))
refused("nor more than was paid by then", f"Only $50 was paid on this order by {spelled(-2)}, so $60 cannot have gone back then.", a, "payment", id=dated, amount=6000, method="Cash", refund=True, owed=True, date=day(-2))
check("and nothing of that is kept", rows(dated) == kept and order(dated)["paid"] == 7000, order(dated))
owner("payment", id=dated, amount=2000, method="Cash", refund=True, owed=True, date=day(-2))
check("a refund gets its day too", rows(dated)[-1] == (day(-2), -2000) and last_said() == f"payment #{dated}: refund of $20 dated {spelled(-2)}" and f"Refund: USD 20.00 on {spelled(-2, '%B %-d, %Y')}" in said_to(dated), (rows(dated), last_said(), said_to(dated)))
# Another day later on.
sent, had = letters(dated), order(dated)
owner("paidOn", id=dated, i=1, date=day(-6))
check("a payment gets another day later on, in its old place", rows(dated) == [(day(-3), 5000), (day(-6), 1000), (day(0), 1000), (day(-2), -2000)], rows(dated))
check("which the log says, with both days", last_said() == f"paidOn #{dated}: payment of $10 moved from {spelled(0)} to {spelled(-6)}", last_said())
check("nobody is written to, and nothing else changes", letters(dated) == sent and {**order(dated), "payments": 0} == {**had, "payments": 0}, (letters(dated), sent))
check("people read them by day", js("return figures.paymentsOf(v).map((p) => p.i)", order(dated)) == [1, 0, 3, 2], order(dated)["payments"])
refused("a payment cannot go behind its refund", f"$20 left this order on {spelled(-2)}, and only $10 would have been there by then.", a, "paidOn", id=dated, i=0, date=day(-1))
refused("nor a refund before what it gives back", f"Nothing was paid on this order by {spelled(-7)}", a, "paidOn", id=dated, i=3, date=day(-7))
refused("nor either of them after today", "The date cannot be after today", a, "paidOn", id=dated, i=0, date=day(1))
refused("no day is no answer", "Choose a date.", a, "paidOn", id=dated, i=0)
refused("the same day is no change", "It has that date already.", a, "paidOn", id=dated, i=0, date=day(-3))
for i in (9, -1, "0", None, 0.5):
    refused(f"there is nothing at {i}", "Only a payment or refund that was typed in", a, "paidOn", id=dated, i=i, date=day(-1))
check("a rain check that moved keeps its day", all(p["method"].startswith(("Rain", "Moved")) for v in (paid, spend) for p in order(v)["payments"][-1:]) and all(
    "that was typed in" in call(a, "paidOn", id=v, i=len(order(v)["payments"]) - 1, date=day(-1))[1].get("error", "") for v in (paid, spend)), (order(paid)["payments"], order(spend)["payments"]))
owner("paidOn", id=dated, i=1, date=day(0))
check("back on its first day it is as if nothing had been", order(dated)["payments"][1] == had["payments"][1], order(dated)["payments"][1])
# Whoever may record a payment may say its day. A crew does not see what was paid.
check("a clerk may too", call(helper, "paidOn", id=dated, i=1, date=day(-5))[0] == 200 and rows(dated)[1][0] == day(-5))
for role, may in (("Viewer", 403), ("Crew", 403)):
    sql(f"update roles set kind='{role}' where space='{space}' and who=(select id from staff where email='{helper_mail}')")
    post(helper, "login", email=helper_mail, password=pw)
    refused(f"a {role.lower()} cannot", "Your role", helper, "paidOn", id=dated, i=1, date=day(-4))
code, answer = call(helper, "payment", id=dated, amount=500, method="Cash", date=day(-1))
check("a crew can still say on which day it was paid", code == 200 and rows(dated)[-1] == (day(-1), 500) and get(helper, "/api")["workspace"]["zone"] == "America/New_York", (code, answer))
sql(f"update roles set kind='Clerk' where space='{space}' and who=(select id from staff where email='{helper_mail}')")
post(helper, "login", email=helper_mail, password=pw)
# Money that is held as a deposit has a day as well. It is in no report.
sql(f"update orders set f_deposit=10000 where space='{space}' and id={dated}")
refused("a deposit cannot be from tomorrow", "The date cannot be after today", a, "deposit", id=dated, amount=10000, method="Cash", date=day(1))
was = in_all()
owner("deposit", id=dated, amount=10000, method="Cash", date=day(-2))
check("a deposit is held since the day that was chosen", order(dated)["holding"] == {"amount": 10000, "method": "Cash", "date": day(-2)} and last_said() == f"deposit #{dated}: $100 dated {spelled(-2)}" and in_all() == was, (order(dated).get("holding"), last_said()))
owner("deposit", id=dated)
owner("deposit", id=dated, amount=10000, method="Cash")
check("and since today without one", order(dated)["holding"]["date"] == day(0) and last_said() == f"deposit #{dated}", (order(dated)["holding"], last_said()))
owner("deposit", id=dated)
# In a place where it is another day than on the server and in front of staff.
sql(f"update spaces set prefs=prefs||'{{\"zone\":\"{zone}\"}}' where id='{space}'")
here = now(zone)
away = book("Lou Friday", 14)
owner("payment", id=away, amount=1000, method="Cash")
code, answer = call(a, "payment", id=away, amount=1000, method="Cash", date=js("return lib.date(1, v)", here))
check("today is the store's, wherever staff are", rows(away) == [(here, 1000)] and code == 400 and get(a, "/api")["workspace"]["zone"] == zone, (rows(away), here, code, answer))
sql(f"update spaces set prefs=prefs||'{{\"zone\":\"America/New_York\"}}' where id='{space}'")

# ------------------------------------------------------------------ An invoice made by a payment
store(delivery=True)
owner("rules", name="Bill it", event="Payment", action="Finalize invoice", enabled=True)
bill = book("Pat Rivera", 30, extras=[dict(name="Setup", qty=2, amount=750)], pct=1000)
owner("payment", id=bill, amount=4000, method="Cash", date=day(-2))
copy, o = get(a, "/api")["documents"][0]["order"], order(bill)
check("an invoice made by a payment has that payment on it, with its day", copy["id"] == bill and copy["paid"] == 4000 == sum(p["amount"] for p in copy["payments"]) and copy["payments"][0]["date"] == day(-2), copy)
text = sql(f"select body from jobs where space='{space}' and kind='invoice' and booking='{bill}'")
listed = [(name, (-1 if minus else 1) * round(float(v) * 100)) for name, minus, v in re.findall(r"^(.+) · (-?)USD ([\d.]+)$", text, re.M)]
check("the invoice email lists all that makes up its total", [n for n, _ in listed] == ["50 × Chair", "2 × Setup", "Delivery", "Discount", "Tax"] and sum(v for _, v in listed) == total(o)
      and f"Total USD {total(o) / 100:.2f}" in text, (text, total(o)))

# ------------------------------------------------------------------ What an invoice says later
for r in get(a, "/api")["rules"]:
    owner("rules", id=r["id"], remove=True)
PAPERS = "const { o, ...r } = papers.papers(v.d)(v.d.documents.find((x) => x.id === v.id)); return r"
paper = lambda n: js(PAPERS, dict(d=get(a, "/api"), id=n))
invoice_mail = lambda oid: sql(f"select body from jobs where space='{space}' and kind='invoice' and booking='{oid}' order by due desc,ctid desc limit 1")


def bills(oid):
    return [v["id"] for v in get(a, "/api")["documents"] if v["order"]["id"] == oid]


late = book("Sam Ortiz", 40)
whole = total(order(late))
owner("payment", id=late, amount=5000, method="Cash")
owner("issue", id=late, kind="Invoice")
one = max(bills(late))
owner("document", id=one)
check("the invoice email says what is left and how to pay it", f"Left to pay: USD {(whole - 5000) / 100:.2f}" in invoice_mail(late) and "Paid USD 50.00" in invoice_mail(late)
      and "Reply to this email to ask how to pay." in invoice_mail(late), invoice_mail(late))
check("an invoice knows what is left to pay", paper(one) == dict(total=whole, paid=5000, due=whole - 5000, less=0, counts=True, by=0, now=None), paper(one))
owner("payment", id=late, amount=whole - 5000, method="Cash")
check("and that it was paid since", (paper(one)["paid"], paper(one)["due"]) == (whole, 0), paper(one))
owner("issue", id=late, kind="Invoice")
draft = max(bills(late))
check("a draft beside it takes nothing away", paper(one)["counts"] and paper(one)["by"] == 0 and not paper(draft)["counts"], (paper(one), paper(draft)))
again(late, lines=[{"id": item["Chair"], "qty": 60}])
more = total(order(late))
check("an invoice from before the order changed says so", paper(one)["now"] == more > whole, paper(one))
refused("and a draft from before is not sent out any more", "Delete the draft and create the invoice again", a, "document", id=draft)
owner("document", id=draft, remove=True)
owner("issue", id=late, kind="Invoice")
two = max(bills(late))
owner("document", id=two)
check("the new one takes its place, and the order counts once", paper(one)["by"] == two and not paper(one)["counts"] and paper(two)["counts"] and paper(two)["due"] == more - whole, (paper(one), paper(two)))
owner("status", id=late, status="Canceled", keep="Keep")
check("nothing is left to pay on a canceled order", paper(two)["due"] == 0, paper(two))
# A draft from before a change is not what an automation finalizes.
fresh = book("Sam Ortiz", 45)
owner("issue", id=fresh, kind="Invoice")
stale = max(bills(fresh))
again(fresh, lines=[{"id": item["Chair"], "qty": 60}])
owner("rules", name="Bill it", event="Payment", action="Finalize invoice", enabled=True)
owner("payment", id=fresh, amount=1000, method="Cash")
last = max(bills(fresh))
check("an automation bills the order as it is now", last != stale and paper(last)["now"] is None and paper(last)["total"] == total(order(fresh)) and paper(last)["counts"], (stale, last, paper(last)))

# ------------------------------------------------------------------ One booking through everything
# By the hour with a coupon, longer while it was out, back in two parts, a charge for being
# late, paid in two parts and refunded in part. Every place that shows money has the same.
store(taxRate=7)
owner("coupons", name="SPRING15", kind="Percentage", value=1500, minimum=0, scope="All products", ids=[], limit=0, enabled=True)
owner("product", name="Bounce house", rate=4000, basis="Hourly", stock=2, visible=True)
castle = next(p["id"] for p in get(a, "/api")["products"] if p["name"] == "Bounce house")
owner("customer", name="Kim Alvarez", email="kim@example.com")
kim = next(p["id"] for p in get(a, "/api")["people"] if p["name"] == "Kim Alvarez")
one = owner("order", c=kim, start=day(0), end=day(0), timed=True, fromTime="10:00", toTime="14:00", code="SPRING15",
            lines=[{"id": castle, "qty": 2}, {"id": item["Chair"], "qty": 20}])["orders"][0]["id"]
# 2 at $40 for 4 hours and 20 chairs at $2, less 15 percent, and 7 percent tax.
sums = [total(order(one))]
owner("payment", id=one, amount=8000, method="Cash")
owner("status", id=one, status="Out")
owner("extend", id=one, end=day(0), toTime="17:00")
sums.append(total(order(one)))
owner("status", id=one, status="Returned", still=[{"id": castle, "qty": 1}])
part = order(one)
owner("status", id=one, status="Returned")
owner("charge", id=one, name="Late", amount=4000)
sums.append(total(order(one)))
owner("payment", id=one, amount=sums[-1] - 8000, method="Check")
owner("payment", id=one, amount=5350, method="Cash", refund=True, owed=False)
sums.append(total(order(one)))
check("longer, charged and refunded, a booking keeps its coupon and its tax", sums == [32742, 54570, 58850, 53500], sums)
check("in two parts it is out until the last piece is back, and that costs nothing", part["status"] == "Out" and total(part) == sums[1] and order(one)["status"] == "Returned", part)
owner("issue", id=one, kind="Invoice")
state = get(a, "/api")
state["orders"] = [o for o in state["orders"] if o["id"] == one]
same = js("""const d = v.d, o = d.orders[0], { bookOf } = await import('./server/books.mjs'), sum = (list, k) => list.reduce((n, r) => n + r[k], 0),
  bill = papers.papers(d)(d.documents.find((x) => x.id === v.bill)),
  tax = ["Rental date", "Payment date"].map((basis) => figures.taxReport(d, { basis }).all),
  who = figures.byCustomer(d)[0], book = bookOf(o), back = book.refunds;
  return { total: [lib.total(o), bill.total, who.average, o.paid, bill.paid, who.revenue, figures.customerValues(d).get(o.c).spent,
      ...tax.map((r) => r.taxable + r.untaxed + r.tax), [...figures.moneyByDay(d).values()].reduce((n, m) => n + m, 0),
      sum(book.payments, "cents") - sum(back, "cents"), book.invoice.total - sum(back, "cents")],
    tax: [lib.tax(o), ...tax.map((r) => r.tax), book.invoice.tax - sum(back, "tax")], due: [bill.due, who.due] }""", dict(d=state, bill=max(bills(one))))
check("its order, invoice, customer, payments, both tax reports and QuickBooks have the same total", len(set(same["total"])) == 1 and same["total"][0] == 53500, same)
check("the same tax, and nothing left to pay", set(same["tax"]) == {3500} and same["due"] == [0, 0], same)

# ------------------------------------------------------------------ What a delete that is refused says
refused("an item that is on orders cannot go, and it says how to stop offering it", "Chair is on orders, so it stays for your records. To stop offering it, turn off “Show in storefront”", a, "product", id=item["Chair"], remove=True)

# ------------------------------------------------------------------ Where money comes from
state = get(a, "/api")
came = js("return Object.fromEntries(figures.moneyByDay(v))", state)
check("the money of each day adds up to all that was paid", sum(came.values()) == sum(o["paid"] for o in state["orders"]) and came[day(0)] > 0, came)

print(f"\n{sum(results)}/{len(results)} customer value and sales tax checks passed")
sys.exit(0 if all(results) else 1)
