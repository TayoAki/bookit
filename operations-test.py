"""Setup, travel and cleaning time, delivery areas, and canceling a paid booking, through
the running app. Runs with the core suite (verify.sh). Card payments for booking deposits
are in payments-test.py, and the arithmetic is in operations-rules-test.mjs."""
import json, sys, zoneinfo

exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:400]))


def call(s, op, where="/api", **kw):
    if s is a and where == "/api":
        state = get(a, "/api")
        kw = {"workspace": space, "rev": state["rev"], **kw}
    r = s.post(url + where, json={"op": op, **kw})
    return r.status_code, r.json()


AREAS = [{"name": "In town", "codes": "337, 33602", "fee": 0, "minimum": 0},
         {"name": "Across the bay", "codes": "336 335", "fee": 4500, "minimum": 20000}]
base = dict(name="Bounce Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=9900, tax=0, email=email,
            accounts="Optional", registration=True, policy="No deposit", **{"day" + str(i): True for i in range(7)})


def settings(**kw):
    return call(a, "settings", **{**base, **kw})


def order(oid):
    return next(o for o in get(a, "/api")["orders"] if o["id"] == oid)


day = lambda n: str(start + datetime.timedelta(days=n))


def slot(n, frm, to, **kw):
    return dict(start=day(n), end=day(n), timed=True, fromTime=frm, toTime=to, **kw)


def ask(item, when, who="parent@example.com", **kw):
    """A guest books `item` in the store."""
    return call(guest, "request", path, lines=[dict(item, qty=1)], name="Parent", email=who,
                **{"delivery": True, "address": "12 Oak St", "zip": "33701", **when, **kw})


code, body = settings(delivery=True, areas=json.dumps(AREAS), setupTime=60, travelTime=30, cleanTime=120)
check("settings: lengths and areas saved", code == 200 and body["settings"]["times"] == {"setup": 60, "travel": 30, "clean": 120}
      and [x["name"] for x in body["settings"]["areas"]] == ["In town", "Across the bay"], (code, body.get("error")))
for bad, why in [(dict(setupTime=-5), "negative"), (dict(cleanTime=1.5), "part of a minute"), (dict(travelTime=99999), "over 30 days"),
                 (dict(areas=json.dumps([{"name": "A", "codes": "337"}, {"name": "B", "codes": "337"}])), "one code in two areas"),
                 (dict(areas=json.dumps([{"name": "", "codes": "337"}])), "unnamed area"),
                 (dict(areas=json.dumps([{"name": "A", "codes": "337", "fee": -1}])), "negative fee"),
                 (dict(upfront="Percentage", upfrontAmount=10001), "deposit over 100%")]:
    code, body = settings(**bad)
    check(f"settings refuse: {why}", code == 400, (code, body))
check("settings: a refused save changes nothing", get(a, "/api")["settings"]["times"]["setup"] == 60)

write(a, "product", name="Castle", rate=25000, stock=1, visible=True)
write(a, "product", name="Slide", rate=10000, stock=1, visible=True, times={"setup": 0, "clean": 0})
write(a, "trialOrder", start=str(start), end=day(1))
publish(run("preflight"))
shop = get(guest, path)
castle, slide = (next(p for p in shop["products"] if p["name"] == n) for n in ("Castle", "Slide"))

# ------------------------------------------------------------------ Delivery areas
code, body = ask(castle, slot(0, "10:00", "12:00"))
first = body.get("receipt")
o = order(first)
check("in-town delivery is free and named on the order", code == 200 and o["fee"] == 0 and o["area"] == "In town" and o["zip"] == "33701", (code, body.get("error")))
told = sql(f"select body from jobs where space='{space}' and recipient='{email}' and subject like '%New booking request #{first}'")
check("the owner is emailed the new booking: when, what, where and who", all(t in told for t in ("10:00 AM to 12:00 PM", "1 × Castle", "12 Oak St", "33701", "parent@example.com", "USD 250.00")), told)
code, body = ask(castle, slot(5, "10:00", "12:00"), zip="33610-1234", who="far@example.com")
o = order(body.get("receipt"))
check("another area charges its own fee", code == 200 and o["fee"] == 4500 and o["feeName"] == "Delivery", (code, body.get("error")))
code, body = ask(slide, slot(6, "10:00", "12:00"), zip="33610")
check("an area's smallest order is enforced", code == 400 and "$200 of" in body["error"], (code, body))
code, body = ask(castle, slot(7, "10:00", "12:00"), zip="34201", fee=0)
check("elsewhere pays the general fee, whatever the browser sends", code == 200 and order(body["receipt"])["fee"] == 9900, (code, body.get("error")))
code, body = ask(castle, slot(8, "10:00", "12:00"), zip="")
check("a postal code is asked for", code == 400 and "postal code" in body["error"], (code, body))
settings(delivery=True, areas=json.dumps(AREAS), areasOnly=True, setupTime=60, travelTime=30, cleanTime=120)
code, body = ask(castle, slot(8, "10:00", "12:00"), zip="34201")
check("outside the areas is refused when the store says so", code == 400 and "do not deliver to 34201" in body["error"], (code, body))

# ------------------------------------------------------------------ Time between rentals
code, body = ask(castle, slot(0, "15:59", "18:00"))
check("a rental inside setup, travel and cleaning time is refused", code == 400 and "unavailable" in body["error"], (code, body))
code, body = ask(castle, slot(0, "16:00", "18:00"), who="second@example.com")
second = body.get("receipt")
check("the first minute that leaves enough time is accepted", code == 200 and second, (code, body.get("error")))
code, body = ask(slide, slot(0, "10:00", "12:00"), who="slide@example.com")
code2, body2 = ask(slide, slot(0, "13:00", "14:00"), who="slide2@example.com")
check("an item with its own times only keeps the travel", code == 200 and code2 == 200, (code, code2, body2.get("error")))
code, body = ask(slide, slot(0, "14:59", "15:30"), who="slide3@example.com")
check("travel still counts for that item", code == 400, (code, body))
shop = get(guest, path)
check("the store page gets what it needs to show the same answer",
      shop["settings"]["times"]["clean"] == 120 and all("delivery" in v for v in shop["orders"])
      and next(p for p in shop["products"] if p["id"] == slide["id"])["times"] == {"setup": 0, "clean": 0})

staff = dict(c=-1, name="Phone order", lines=[{"id": castle["id"], "qty": 1}], delivery=True, address="1 Elm St 33701", zip="33701")
code, body = call(a, "order", **staff, **slot(0, "13:00", "14:00"))
check("staff are told it is setup and cleaning time in the way", code == 400 and "Allow less time" in body["error"], (code, body))
code, body = call(a, "order", **staff, **slot(0, "13:00", "14:00"), rush=True)
check("staff can allow less time", code == 200 and body["orders"][0]["rush"], (code, body.get("error")))
code, body = call(a, "order", **staff, **slot(0, "13:30", "15:00"), rush=True)
check("but never book the same item twice at once", code == 400 and "Allow less" not in body["error"], (code, body))
code, body = call(guest, "request", path, lines=[dict(castle, qty=1)], name="P", email="p@example.com", rush=True,
                  delivery=True, address="x", zip="33701", **slot(5, "13:00", "14:00"))
check("a guest cannot ask for less time", code == 400, (code, body))

# Longer lengths later must not strand bookings that are already made.
settings(delivery=True, areas=json.dumps(AREAS), setupTime=240, travelTime=60, cleanTime=600)
code, body = call(a, "status", id=first, status="Reserved")
check("a request made before the lengths grew can still be confirmed", code == 200, (code, body.get("error")))
o = order(first)
same = {k: o[k] for k in ("start", "end", "timed", "fromTime", "toTime", "delivery", "address", "zip", "c")}
code, body = call(a, "order", id=first, lines=[{"id": castle["id"], "qty": 1}], **same, note="Gate code 12")
check("and edited without moving it", code == 200 and order(first)["note"] == "Gate code 12", (code, body.get("error")))
code, body = call(a, "order", id=first, lines=[{"id": castle["id"], "qty": 1}], **{**same, "toTime": "12:30"})
check("moving it checks the new lengths", code == 400, (code, body.get("error")))
code, body = call(a, "product", id=castle["id"], name="Castle", rate=25000, stock=1, visible=True, times={"setup": 30, "clean": 4320})
check("an item's own times can be changed while it is booked", code == 200, (code, body.get("error")))
code, body = call(a, "product", id=castle["id"], name="Castle", rate=25000, stock=0, visible=True)
check("its stock only drops below its bookings once somebody says so", code == 409 and len(body["clash"]) >= 3
      and next(p for p in get(guest, path)["products"] if p["name"] == "Castle")["stock"] == 1, (code, body))
code, body = call(a, "blocks", name="Patch seam", product=castle["id"], start=day(1), end=day(2), qty=1)
check("repairs can be planned during cleaning time", code == 200, (code, body.get("error")))

# By-day rentals: only whole days count.
write(a, "product", name="Tent", rate=9000, stock=1, visible=True, times={"setup": 0, "clean": 1440})
tent = next(p for p in get(a, "/api")["products"] if p["name"] == "Tent")
line = [{"id": tent["id"], "qty": 1}]
call(a, "order", c=-1, name="T1", lines=line, start=day(10), end=day(11))
code, body = call(a, "order", c=-1, name="T2", lines=line, start=day(11), end=day(12))
code2, body2 = call(a, "order", c=-1, name="T2", lines=line, start=day(12), end=day(13))
check("a day of cleaning keeps a by-day item free the next day only", code == 400 and code2 == 200, (code, code2, body2.get("error")))

# ------------------------------------------------------------------ Stores that always deliver, by the clock
settings(deliveryOnly=True, clock=True, deliveryFee=2500, setupTime=0)
code, body = ask(castle, dict(start=day(20), end=day(21)))
check("a store that needs clock times refuses a by-day booking", code == 400 and "times" in body["error"], (code, body))
code, body = ask(castle, slot(20, "10:00", "12:00"), delivery=False)
check("a store that always delivers refuses a pickup", code == 400 and "delivered" in body["error"], (code, body))
code, body = ask(castle, slot(20, "10:00", "12:00"), who="always@example.com")
check("and charges its flat fee without areas", code == 200 and order(body["receipt"])["fee"] == 2500, (code, body.get("error")))
r = call(a, "trialOrder", start=day(30), end=day(31))
check("the launch rehearsal works for such a store", r[0] == 200, r)

# ------------------------------------------------------------------ Canceling a paid booking
settings(rainMonths=6)
paid = lambda oid, amount, **kw: call(a, "payment", id=oid, amount=amount, method="Cash", **kw)
c1 = order(second)["c"]
paid(second, 7500)
code, body = call(a, "status", id=second, status="Canceled")
check("canceling a paid booking asks what happens to the money", code == 400 and "rain check" in body["error"], (code, body))
code, body = call(a, "status", id=second, status="Canceled", keep="Rain check")
o = order(second)
due = datetime.date.today()
months = due.month - 1 + 6
expected = f"{due.year + months // 12}-{months % 12 + 1:02d}"
check("it can become a rain check with an expiry", code == 200 and o["status"] == "Canceled" and o["paid"] == 7500 and o["raincheck"][:7] in
      (expected, str(datetime.date.fromisoformat(expected + "-28") + datetime.timedelta(days=10))[:7]), (code, body.get("error"), o.get("raincheck")))
mail = sql(f"select body from jobs where space='{space}' and recipient='second@example.com' and body like '%rain check%'")
check("the customer is told the amount and the date", "USD 75.00" in mail and f"{datetime.date.fromisoformat(o['raincheck']):%B %-d, %Y}" in mail and o["raincheck"] not in mail, mail)
code, body = ask(castle, slot(40, "10:00", "12:00"), who="other@example.com", delivery=False)
other = body["receipt"]
code, body = call(a, "credit", id=other, **{"from": second})
check("another customer cannot use it", code == 400, (code, body))
code, body = call(a, "order", c=c1, lines=[{"id": castle["id"], "qty": 1}], **slot(50, "10:00", "12:00"))
new_id = body["orders"][0]["id"]
code, body = call(a, "credit", id=new_id, **{"from": second})
check("it moves to the customer's next booking", code == 200 and order(new_id)["paid"] == 7500 and order(second)["paid"] == 0,
      (code, body.get("error")))
check("the money is counted once", sum(p["amount"] for o in (order(new_id), order(second)) for p in o["payments"]) == 7500)
code, body = call(a, "credit", id=new_id, **{"from": second})
check("and is spent after that", code == 400, (code, body))
# Every guest checkout makes a new record of the same person.
code, body = ask(castle, slot(60, "10:00", "12:00"), who="twice@example.com", delivery=False)
before = body["receipt"]
paid(before, 6000)
call(a, "status", id=before, status="Canceled", keep="Rain check")
code, body = ask(castle, slot(70, "10:00", "12:00"), who="Twice@example.com", delivery=False)
after = body["receipt"]
code, body = call(a, "credit", id=after, **{"from": before})
check("a guest who books again can use theirs, though every checkout makes a new record", order(before)["c"] != order(after)["c"] and code == 200
      and order(after)["paid"] == 6000, (code, body.get("error")))
paid(other, 10000)
code, body = call(a, "status", id=other, status="Canceled", keep="Keep")
check("a non-refundable payment can be kept", code == 200 and order(other)["paid"] == 10000 and not order(other).get("raincheck"), (code, body.get("error")))
code, body = call(a, "credit", id=new_id, **{"from": other})
check("kept money is not a rain check", code == 400, (code, body))
code, body = paid(other, 4000, refund=True)
check("part of it can still be refunded later", code == 200 and order(other)["paid"] == 6000, (code, body.get("error")))
code, body = paid(other, 1000)
check("but a canceled booking takes no new payment", code == 400, (code, body))

# ------------------------------------------------------------------ What did not come back in time
settings(delivery=True, setupTime=0)
now = datetime.datetime.now(zoneinfo.ZoneInfo("America/New_York")).date()
on = lambda n: str(now + datetime.timedelta(days=n))
write(a, "product", name="Lift", rate=5000, stock=1, visible=True, times={"setup": 0, "clean": 0})
lift = next(p for p in get(guest, path)["products"] if p["name"] == "Lift")
line = [{"id": lift["id"], "qty": 1}]
code, body = call(a, "order", c=-1, name="Late Larry", lines=line, start=on(0), end=on(1), delivery=True, address="1 Elm St 33701", zip="33701")
late = body["orders"][0]["id"]
call(a, "status", id=late, status="Out")
sql(f"update orders set f_start='{on(-3)}',f_end='{on(-1)}' where space='{space}' and id={late}")
code, body = ask(lift, dict(start=on(0), end=on(1)), who="early@example.com")
check("a guest cannot book for today what is still out since yesterday", code == 400 and "unavailable" in body["error"], (code, body))
page = [v for v in get(guest, path)["orders"] if v["end"] == on(-1)]
check("the store page gets what it needs to show that, and no more", [set(v) for v in page] == [
    {"start", "end", "timed", "fromTime", "toTime", "delivery", "status", "late", "lines"}] and page[0]["status"] == "Out", page)
code, body = call(a, "order", c=-1, name="Walk-in", lines=line, start=on(0), end=on(1))
check("staff are told which order still has it", code == 400 and f"still out on order #{late}" in body["error"], (code, body))
code, body = ask(lift, dict(start=on(1), end=on(2)), who="tomorrow@example.com", delivery=False)
check("nor for tomorrow, when it may not be back in the morning", code == 400 and "unavailable" in body["error"], (code, body))
code, body = call(a, "order", c=-1, name="Walk-in", lines=line, start=on(1), end=on(2))
check("and staff hear why there too", code == 400 and f"still out on order #{late}" in body["error"], (code, body))
code, body = ask(lift, dict(start=on(2), end=on(3)), who="tomorrow@example.com", delivery=False)
check("from the day after tomorrow on it can be booked", code == 200, (code, body.get("error")))
code, body = call(a, "order", c=-1, name="Walk-in", lines=line, start=on(0), end=on(1), rush=True)
check("staff who have it back can still give it out", code == 200, (code, body.get("error")))
call(a, "status", id=body["orders"][0]["id"], status="Canceled")
code, body = call(a, "sequence", day=on(0), run=None, stops=[{"id": late, "leg": "back"}])
check("its collection has a place in today's run", code == 200 and order(late)["turn"]["back"]["day"] == on(0), (code, body.get("error")))
code, body = call(a, "status", id=late, status="Returned")
code, body = ask(lift, dict(start=on(0), end=on(1)), who="now@example.com", delivery=False)
check("once it is counted back in it is free again", code == 200, (code, body.get("error")))

# ------------------------------------------------------------------ Back to a draft
settings(policy="Fixed amount", amount=5000)
code, body = call(a, "order", c=-1, name="Drew", email="drew@example.com", lines=line, start=on(20), end=on(21))
drew = body["orders"][0]
again = {k: drew[k] for k in ("id", "c", "start", "end", "lines")}
paid(drew["id"], 1000)
code, body = call(a, "order", **again, draft=True)
check("a booking with money on it is never made a draft", code == 400 and "cannot be a draft" in body["error"] and order(drew["id"])["status"] == "Reserved", (code, body))
code, body = ask(lift, dict(start=on(20), end=on(21)), who="other@example.com", delivery=False)
check("so its items stay taken", code == 400, (code, body))
paid(drew["id"], 1000, refund=True)
call(a, "deposit", id=drew["id"])
code, body = call(a, "order", **again, draft=True)
check("nor one with a security deposit", code == 400 and order(drew["id"])["held"], (code, body))
call(a, "deposit", id=drew["id"])
code, body = call(a, "order", **again, draft=True)
check("without money it can still be one", code == 200 and order(drew["id"])["status"] == "Draft", (code, body.get("error")))
wrote = lambda who: sql(f"select count(*) from jobs where space='{space}' and recipient='{who}' and subject ilike '%cancel%'")
call(a, "status", id=drew["id"], status="Canceled")
check("nobody is told that a draft they never heard of is canceled", wrote("drew@example.com") == "0", wrote("drew@example.com"))

# ------------------------------------------------------------------ Saving only what was changed
code, body = settings(delivery=True, areas=json.dumps(AREAS), setupTime=60, taxRate="7.125", headline="Bounce houses", rainMonths=6, upfront="Percentage", upfrontAmount=2500,
                      manual=True, subject0="Yours is ready", body0="Hello {name}: {link}", subject1="", body1="", subject2="", body2="", subject3="", body3="", subject4="", body4="")
check("(settings of all kinds are saved)", code == 200 and body["mail"], (code, body.get("error")))
kim = new()
code, body = call(kim, "register", path, email="kim-" + email, name="Kim", password=pw, consent="on")
known = lambda: bool(get(kim, path).get("profile"))
check("(a customer is signed in)", code == 200 and known(), (code, body))
before = get(a, "/api")
code, body = call(a, "settings", only=True, headline="Castles", day3=False)
after = get(a, "/api")
same = {k: v for k, v in after["settings"].items() if before["settings"].get(k) != v}
check("what somebody changed in the settings is saved, and nothing else", code == 200 and same == {"headline": "Castles", "week": [0, 1, 2, 4, 5, 6]}, (code, body.get("error"), same))
check("nor what the emails say, or who is signed in", after["mail"] == before["mail"] and known(), after["mail"])
code, body = call(a, "settings", only=True, name=" ")
check("and it is still checked", code == 400 and get(a, "/api")["settings"]["name"] == "Bounce Co", (code, body))
settings()
code, body = call(a, "customer", name="Two Places", addressBook=json.dumps([{"label": "", "address": "1 Elm St"}]))
check("an address without a label is refused with the reason", code == 400 and "a label and address" in body["error"], (code, body))

# ------------------------------------------------------------------ Closed for a while
gone = lambda **kw: ask(slide, dict(start=on(40), end=on(41)), who="closed@example.com", delivery=False, **kw)
code, body = call(a, "settings", only=True, closed=on(39), reopen=on(45))
code, body = gone()
check("both closure dates are enough to keep the store closed on them", code == 400 and body["error"].startswith("Closed from ") and ", open again on " in body["error"], (code, body))
code, body = call(a, "trialOrder", start=on(40), end=on(41))
check("a test booking says so too", code == 400 and body["error"].startswith("Closed from ") and ", open again on " in body["error"], (code, body))
for bad in (dict(reopen=""), dict(reopen=on(39)), dict(closed="", reopen=on(45)), dict(closed="soon")):
    code, body = call(a, "settings", only=True, **bad)
    check(f"one date is not, or two that cannot be: {bad}", code == 400 and "both dates" in body["error"], (code, body))
sql(f"update spaces set data=jsonb_set(data,'{{settings,closed}}','\"\"') where id='{space}'")
code, body = call(a, "settings", only=True, headline="Open")
check("a date that was left alone in older settings keeps nobody from saving", code == 200, (code, body.get("error")))
code, body = gone()
check("and closes nothing", code == 200, (code, body))
settings(closed=on(-30), reopen=on(-20))
code, body = ask(slide, dict(start=on(50), end=on(51)), who="closed@example.com", delivery=False)
check("a closure that is over does nothing", code == 200, (code, body))
settings()

# ------------------------------------------------------------------ Priced by the hour
total = lambda o: int(subprocess.check_output(["node", "--input-type=module", "-e", "import {total} from './app/lib.js'; console.log(total(JSON.parse(process.argv[1])))", json.dumps(o)], text=True, stderr=subprocess.DEVNULL))
write(a, "product", name="Saw", rate=1500, stock=5, visible=True)
saw = lambda: next(p for p in get(a, "/api")["products"] if p["name"] == "Saw")
line = [{"id": saw()["id"], "qty": 1}]
write(a, "order", c=drew["c"], start=on(60), end=on(62), lines=line)
old = get(a, "/api")["orders"][0]
write(a, "product", **{**saw(), "basis": "Hourly"})
shown = next(p for p in get(guest, path)["products"] if p["name"] == "Saw")
code, body = ask(shown, dict(start=on(70), end=on(71)), delivery=False)
check("a store that offers something by the hour asks for times", code == 400 and "start and end times" in body["error"], (code, body))
code, body = ask(shown, dict(start=on(70), end=on(70), timed=True, fromTime="09:00", toTime="13:00"), delivery=False)
check("and charges the hours that were chosen", code == 200 and total(order(body["receipt"])) == 6000, (code, body))
code, body = call(a, "order", c=drew["c"], start=on(72), end=on(73), lines=line)
check("staff cannot book it by the day either", code == 400 and body["error"].startswith("Saw is charged by the hour. Set the start and end times"), (code, body))
code, body = call(a, "order", **{k: old[k] for k in ("id", "c", "start", "end", "lines")}, note="Gate code 5")
check("one that was booked by the day before stays as it was", code == 200 and total(order(old["id"])) == 3000 and order(old["id"])["note"] == "Gate code 5", (code, body.get("error"), order(old["id"])))
code, body = call(a, "trialOrder", start=on(80), end=on(81))
check("the test booking brings times by itself", code == 200, (code, body.get("error")))
write(a, "product", **{**saw(), "visible": False})
code, body = ask(slide, dict(start=on(75), end=on(76)), delivery=False)
check("with nothing by the hour in the store, days are enough again", code == 200, (code, body))

# ------------------------------------------------------------------ Longer than the last tier
tiers = [{"count": 1, "unit": "Days", "amount": 2000, "label": "1 day"}, {"count": 1, "unit": "Weeks", "amount": 8000, "label": "1 week"}]
tiered = lambda **extra: call(a, "product", **{**saw(), "basis": "Tiered", "rate": 2000, "visible": True, "plan": {"tiers": tiers, "extra": {"count": 1, "unit": "Days", "amount": 0, **extra}}})
code, body = tiered()
check("tiers that end say what a longer rental costs", code == 400 and "longer than the last tier" in body["error"], (code, body))


def cost(days):
    made = call(a, "order", c=drew["c"], start=on(100), end=on(100 + days), lines=line)[1]["orders"][0]
    call(a, "status", id=made["id"], status="Canceled")
    return total(made)


tiered(amount=1000)
check("so that three weeks cost more than one", cost(21) == 8000 + 14 * 1000, cost(21))
code, body = tiered(free=True)
check("or that it is meant to cost nothing more", code == 200 and saw()["plan"]["extra"]["free"] and cost(21) == 8000, (code, body.get("error")))
check("then the launch review leaves it alone", run("preflight")["endless"] == [])
sql(f"update products set record=record#-'{{plan,extra,free}}' where space='{space}' and record->>'name'='Saw'")
check("and names one that was saved before Relay asked", run("preflight")["endless"] == ["Saw"], run("preflight"))

# ------------------------------------------------------------------ The trial ends
def trial(hours):
    sql(f"update spaces set state='trialing',trial=now()+interval '{hours} hours' where id='{space}'")
    end = datetime.datetime.now(zoneinfo.ZoneInfo("America/New_York")) + datetime.timedelta(hours=hours)
    return f"{end:%B} {end.day}, {end.year}"


def told():
    subprocess.run(["node", "server/worker.mjs", "--once"], capture_output=True, timeout=300, env={**os.environ, "RELAY_RUNTIME": "1"})
    return sql(f"select string_agg(subject,'|' order by created) from jobs where space='{space}' and recipient='{email}' and subject like '%free trial%'").split("|")


ends = trial(20 * 24)
v = get(a, "/api")["workspace"]["standing"]
check("the owner reads when the trial ends all along", v["title"] == "Your free trial ends on " + ends and not v["over"] and not v["soon"], v)
check("and gets no email about it yet", told() == [""], told())
week = trial(6 * 24)
told()
check("a week ahead there is one email", told() == ["Bounce Co · Your free trial ends on " + week], told())
tomorrow = trial(20)
told()
check("and one a day ahead", told()[1:] == ["Bounce Co · Your free trial ends on " + tomorrow], told())
ended = trial(-1)
told()
check("and one when it is over", told()[2:] == ["Bounce Co · Your free trial ended on " + ended], told())
d, b = get(a, "/api"), get(a, "/business")
check("then Relay says so, and does not call the store live", d["workspace"]["standing"]["over"] and b["standing"]["title"] == "Your free trial ended on " + ended and not b["valid"], (d["workspace"]["standing"], b["standing"]))
code, body = call(a, "customer", name="Too Late")
check("whoever saves something reads why it cannot be saved, and what to do", code == 402 and ended in body["error"] and "choose a plan" in body["error"], (code, body))
r = guest.get(url + path)
check("visitors read that the store takes no bookings, and who to ask", r.status_code == 404 and r.json()["closed"] == {"name": "Bounce Co", "email": email, "phone": ""} and "Bounce Co is not taking bookings" in r.json()["error"], r.text[:300])
check("on a page that is there", guest.get(url + "/store?shop=" + prefix).ok and guest.get(url + "/policies?store=" + prefix).ok)
sql(f"update spaces set config=jsonb_set(config,'{{published}}','false') where id='{space}'")
r = guest.get(url + path)
check("a store that is not published says nothing about itself", "closed" not in r.json() and guest.get(url + "/store?shop=" + prefix).status_code == 404, r.text[:300])
sql(f"update spaces set config=jsonb_set(config,'{{published}}','true') where id='{space}'")
trial(-10 * 24)
sql(f"delete from jobs where space='{space}' and subject like '%free trial%'")
check("a trial that was over long ago is no news", told() == [""], told())
run("plan", plan="Growth")
check("with a plan all of it is gone", get(a, "/api")["workspace"]["standing"] is None and guest.get(url + path).ok, get(a, "/api")["workspace"]["standing"])
run("cancelPlan")
check("a canceled plan says when it ended", get(a, "/business")["standing"]["title"].startswith("Your Relay plan ended on "), get(a, "/business")["standing"])
run("plan", plan="Growth")

passed = sum(results)
print(f"{passed}/{len(results)} setup time, delivery and cancellation checks passed")
sys.exit(0 if passed == len(results) else 1)
