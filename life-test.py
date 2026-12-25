"""An order between its door and its bill, through the running app: handed over late or not at
all, back in part, another end, a charge that comes later, money at the counter, and changes
that leave the store short of what it promised. Runs with the core suite (verify.sh). The
arithmetic is in life-rules-test.mjs, card payments are in payments-test.py."""
import json, sys
from zoneinfo import ZoneInfo

exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:500]))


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
    check(what, code in (400, 403, 409) and all(w in body.get("error", "") for w in ([words] if isinstance(words, str) else words)), (code, body))
    return body


order = lambda oid: next(o for o in get(a, "/api")["orders"] if o["id"] == oid)
item = lambda name: next(p for p in get(a, "/api")["products"] if p["name"] == name)
now = datetime.datetime.now(ZoneInfo("America/New_York"))  # the store's own clock
day = lambda n: str(now.date() + datetime.timedelta(days=n))
sent = lambda who, like: sql(f"select body from jobs where space='{space}' and recipient='{who}' and subject like '%{like}%' order by due desc limit 1")
went = lambda who: sql(f"update jobs set sent=now(),state='sent' where space='{space}' and recipient='{who}' and sent is null")  # as the worker does
said = lambda who, oid: sql(f"select coalesce(string_agg(kind,' ' order by created),'') from jobs where space='{space}' and recipient='{who}' and booking={oid}")
count = lambda who: int(sql(f"select count(*) from jobs where space='{space}' and recipient='{who}'"))


def total(o, *more):
    js = "import {total} from './app/lib.js'; const o = JSON.parse(process.argv[1]); console.log(total(o))"
    return int(subprocess.check_output(["node", "--input-type=module", "-e", js, json.dumps(o)], text=True, stderr=subprocess.DEVNULL).split()[-1])


owes = lambda oid: (lambda o: total(o) - o["paid"])(order(oid))


def person(name, mail=""):
    owner("customer", name=name, email=mail)
    return next(p["id"] for p in get(a, "/api")["people"] if p["name"] == name)


def book(lines, first=0, last=1, who=None, **kw):
    """The owner books `lines`, {name: how many}, and moves it to days that are over by hand."""
    ahead = max(0, -first)
    body = owner("order", c=who or ava, start=day(first + ahead), end=day(last + ahead), lines=[{"id": item(n)["id"], "qty": q} for n, q in lines.items()], **kw)
    oid = body["orders"][0]["id"]
    if ahead:
        moved(oid, first, last)
    return oid


def moved(oid, first, last):
    sql(f"update orders set f_start='{day(first)}',f_end='{day(last)}' where space='{space}' and id={oid}")


shop = dict(name="Life Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=1000, email=email, accounts="Off", policy="Product deposits",
            delivery=True, **{"day" + str(i): True for i in range(7)})
owner("settings", **shop)
for p in [dict(name="Tent", rate=10000, stock=1, deposit=5000), dict(name="Chair", rate=200, stock=10, replace=1250), dict(name="Arch", rate=3000, stock=3),
          dict(name="Balloon", rate=100, basis="Fixed", keep=True, stock=100), dict(name="Lift", rate=3000, stock=1)]:
    owner("product", **{"visible": True, **p})
owner("trialOrder", start=day(1), end=day(2))
publish(run("preflight"))
ava, ben = person("Ava Stone", "ava@example.com"), person("Ben Hill", "ben@example.com")

# ------------------------------------------------------------------ Handed over late, or not after all
late = book({"Arch": 1}, -5, -3)
before = count("ava@example.com")
code, body = call(a, "status", id=late, status="Out")
check("a hand-over can be recorded days after the last day", code == 200 and order(late)["status"] == "Out", (code, body.get("error")))
check("and the customer is not told now that they have it", count("ava@example.com") == before, sent("ava@example.com", ""))
code, body = call(a, "status", id=late, status="Returned", missing=[])
check("then it comes back as usual", code == 200 and order(late)["status"] == "Returned", (code, body.get("error")))
early = book({"Arch": 1}, 3, 4)
refused("not earlier than the day before", "can be marked from", a, "status", id=early, status="Out")

wrong = book({"Arch": 1, "Balloon": 20}, 0, 2)
owner("status", id=wrong, status="Out")
check("the customer hears that it was picked up", "Picked up" in sql(f"select string_agg(subject,'|') from jobs where space='{space}' and recipient='ava@example.com'")
      and item("Balloon")["stock"] == 80, item("Balloon")["stock"])
went("ava@example.com")
code, body = call(a, "status", id=wrong, status="Reserved")
check("the wrong button can be taken back", code == 200 and order(wrong)["status"] == "Reserved" and item("Balloon")["stock"] == 100, (code, body.get("error"), item("Balloon")["stock"]))
note = sent("ava@example.com", "Correction")
check("and the customer hears that the email was a mistake", "That was a mistake" in note and f"#{wrong}" in note, note)
owner("status", id=wrong, status="Out")
check("handed over right after that, they hear neither, as they have the first one", said("ava@example.com", wrong).endswith("reserved out"), said("ava@example.com", wrong))
owner("status", id=wrong, status="Reserved")
check("and the correction again when it was wrong after all", said("ava@example.com", wrong).endswith("reserved out undone"), said("ava@example.com", wrong))
quiet = count("ava@example.com")
owner("status", id=late, status="Archived")
owner("status", id=late, status="Returned")
check("taking a filed order out again tells nobody anything", count("ava@example.com") == quiet)
refused("one that was counted back in cannot be taken back", "unavailable", a, "status", id=late, status="Reserved")
only = book({"Balloon": 5}, 0, 1)
owner("status", id=only, status="Out")
owner("status", id=only, status="Reserved")
check("also an order with nothing to bring back", order(only)["status"] == "Reserved" and item("Balloon")["stock"] == 100, order(only))
check("nobody reads a correction of an email that had not left, nor that email", said("ava@example.com", only) == "reserved", said("ava@example.com", only))

first, second = book({"Tent": 1}, 0, 1), None
owner("status", id=first, status="Out")
second = book({"Tent": 1}, 2, 3, who=ben)
moved(second, 0, 2)
refused("what is not here to hand over names the item, the count and who has it", ["Tent: this order needs 1, and you have 0 here", f"#{first} (Ava Stone"], a, "status", id=second, status="Out")
moved(second, 2, 3)

# ------------------------------------------------------------------ Another end
paid_before = total(order(first))
owner("payment", id=first, amount=paid_before, method="Check")
check("a check is a way to pay", order(first)["payments"][-1]["method"] == "Check", order(first)["payments"])
refused("a longer rental does not take what the next one has", ["1 × Tent cannot stay out until then", f"#{second} (Ben Hill"], a, "extend", id=first, end=day(4))
owner("status", id=second, status="Canceled")
code, body = call(a, "extend", id=first, end=day(4))
o = order(first)
check("it moves to the new day at the price it was booked at", code == 200 and o["end"] == day(4) and total(o) == 4 * paid_before, (code, body.get("error"), total(o), paid_before))
note = sent("ava@example.com", "New return")
check("the customer hears the new end, the total and what is left", "USD 440.00" in note and "USD 330.00" in note and "now ends" in note, note)
owner("payment", id=first, amount=owes(first), method="Cash")
refused("a shorter one does not pay back by itself", ["Refund $330 first", "or keep the price"], a, "extend", id=first, end=day(1))
owner("settings", **{**shop, "manual": True, "closed": day(2), "reopen": day(3)})
refused("a day the store is closed is no end where its rules are for staff too", ["You are closed on", "Choose another end"], a, "extend", id=first, end=day(2), keep=True)
owner("settings", **{**shop, "closed": day(2), "reopen": day(3)})
owner("extend", id=first, end=day(2), keep=True)
owner("settings", **shop)
check("the price can stay as it is", total(order(first)) == 4 * paid_before and order(first)["end"] == day(2) and owes(first) == 0, total(order(first)))

# ------------------------------------------------------------------ A charge that comes later
refused("not for an order that is still to come", "out or returned", a, "charge", id=early, name="Late", amount=1000)
code, body = call(a, "charge", id=first, name="Cleaning, red wine", amount=4000)
check("a charge can be added to an order that is out, with the store's tax", code == 200 and owes(first) == 4400, (code, body.get("error"), owes(first)))
note = sent("ava@example.com", "Charge added")
check("the customer hears what it is for and what is left", "Cleaning, red wine: USD 40.00" in note and "USD 44.00" in note, note)
owner("issue", id=first, kind="Invoice")
bill = next(v for v in get(a, "/api")["documents"] if v["order"]["id"] == first)
check("the invoice has it", any(l["name"] == "Cleaning, red wine" for l in bill["order"]["extras"]), bill["order"].get("extras"))
went("ava@example.com")
code, body = call(a, "charge", id=first, drop=len(order(first)["extras"]) - 1)
check("it can be taken back while nobody paid for it", code == 200 and owes(first) == 0 and "Charge removed" in sql(
    f"select string_agg(subject,'|') from jobs where space='{space}' and recipient='ava@example.com'"), (code, body.get("error")))
quiet = count("ava@example.com")
owner("charge", id=first, name="Typed on the wrong order", amount=700)
owner("charge", id=first, drop=len(order(first)["extras"]) - 1)
check("a charge taken back before its email left is no news", count("ava@example.com") == quiet, sent("ava@example.com", "Charge"))
owner("charge", id=first, name="Fuel", amount=1000)

# ------------------------------------------------------------------ Money at the counter
refused("more than they owe says what they owe and what to give back", ["This order owes $11", "give $9 back"], a, "payment", id=first, amount=2000, method="Cash")
owner("payment", id=first, amount=1100, method="Cash")
refused("nothing left to pay is said as that", "Nothing is left to pay", a, "payment", id=first, amount=100, method="Cash")
refused("nor more back than was paid", "is paid on this order", a, "payment", id=first, amount=10 ** 6, method="Cash", refund=True)
owner("payment", id=first, amount=1100, method="Cash", refund=True)
note = sent("ava@example.com", "Refund")
check("the email about cash that goes back says nothing of cards", "Refund: USD 11.00" in note and "card" not in note.lower(), note)
check("and it is left to pay again, as nobody said otherwise", owes(first) == 1100, owes(first))
owner("payment", id=first, amount=1100, method="Cash")
owner("payment", id=first, amount=1100, method="Cash", refund=True, owed=True)
note, left = sent("ava@example.com", "Refund"), "import {papers} from './app/papers.js'; const d = JSON.parse(process.argv[1]); console.log(papers(d)(d.documents[0]).due)"
check("a refund that has to be paid again says so in its email", "Refund: USD 11.00" in note and "Left to pay: USD 11.00" in note, note)
bills = [v for v in owner("issue", id=first, kind="Invoice")["documents"] if v["order"]["id"] == first and v["kind"] == "Invoice"]
due = subprocess.check_output(["node", "--input-type=module", "-e", left, json.dumps({"orders": [order(first)], "documents": [max(bills, key=lambda v: v["id"])]})], text=True, stderr=subprocess.DEVNULL)
check("and so does the invoice", int(due) == 1100, due)
owner("payment", id=first, amount=1100, method="Cash")
owner("payment", id=first, amount=1100, method="Cash", refund=True, owed=False)
check("a refund they do not have to pay again takes the price down", owes(first) == 0 and order(first)["payments"][-1]["waived"] == 1100, (owes(first), order(first)["payments"][-1]))

# ------------------------------------------------------------------ A deposit taken by hand
refused("a deposit is at most the deposit", "up to the deposit of $50", a, "deposit", id=first, amount=6000, method="Cash")
owner("deposit", id=first, amount=3000, method="Check")
check("how much was left, and how, stays on the order", order(first)["held"] and order(first)["holding"] == {"amount": 3000, "method": "Check", "date": day(0)}, order(first).get("holding"))
owner("deposit", id=first)
check("giving it back ends that", not order(first)["held"] and "holding" not in order(first), order(first))

# ------------------------------------------------------------------ Money that went back, and what is not owed after all
gone = book({"Chair": 4}, 0, 2)
whole = total(order(gone))
owner("status", id=gone, status="Out")
owner("payment", id=gone, amount=whole, method="Cash")
owner("status", id=gone, status="Returned", missing=[{"id": item("Chair")["id"], "qty": 1, "amount": 1250}], still=[])
owner("payment", id=gone, amount=1250, method="Cash")
refused("a missing piece that was paid for goes back to them first", "Refund that first", a, "count", id=gone, missing=[])
owner("payment", id=gone, amount=1250, method="Cash", refund=True, owed=False)
code, body = call(a, "count", id=gone, missing=[])
o = order(gone)
check("then it can turn up, and the order costs what it did", code == 200 and total(o) == whole == o["paid"] and not o["missing"], (code, body.get("error"), total(o), whole, o["paid"]))
back = book({"Lift": 1}, 0, 6)
owner("status", id=back, status="Out")
full = total(order(back))
owner("payment", id=back, amount=full // 3, method="Cash")
owner("status", id=back, status="Returned", missing=[])
refused("not more is let go of than is left to pay", "up to what is left to pay", a, "waive", id=back, amount=full)
refused("nor on an order that Edit order can still change", "out or returned", a, "waive", id=early, amount=100)
code, body = call(a, "waive", id=back, amount=10000)
check("somebody back early can owe less, also once it is over", code == 200 and total(order(back)) == full - 10000, (code, body.get("error"), total(order(back)), full))
note = sent("ava@example.com", "Price lowered")
check("and hears what came off, the total and what is left", "Taken off: USD 100.00" in note and f"Total now: USD {(full - 10000) / 100:.2f}" in note and "Left to pay: USD" in note, note)

# ------------------------------------------------------------------ A wrong count that is put right
wire = {"id": item("Chair")["id"], "amount": 1250}
sure = book({"Chair": 8}, 0, 2)
owner("status", id=sure, status="Out")
owner("status", id=sure, status="Returned", missing=[{**wire, "qty": 5}], still=[])
owner("count", id=sure, missing=[{**wire, "qty": 3}])
note = sent("ava@example.com", "Returned")
check("before the email about the return left, it has the right count", said("ava@example.com", sure) == "reserved out returned" and "3 × Chair" in note and "Charge: USD 37.50" in note, note)
went("ava@example.com")
owner("count", id=sure, missing=[{**wire, "qty": 4}])
owner("count", id=sure, missing=[{**wire, "qty": 3}])
check("after it a wrong one that did not reach them is no news", said("ava@example.com", sure) == "reserved out returned", said("ava@example.com", sure))
owner("count", id=sure, missing=[])
check("a right one is", said("ava@example.com", sure) == "reserved out returned missing" and item("Chair")["stock"] == 10, (said("ava@example.com", sure), item("Chair")["stock"]))

# ------------------------------------------------------------------ What the store changed since the booking
rule = order(early).get("deposit") or 0
owner("settings", **{**shop, "policy": "Fixed amount", "amount": 50000})
owner("order", id=early, c=ava, start=day(3), end=day(4), lines=[{"id": item("Arch")["id"], "qty": 2}])
check("one piece more brings no new deposit rule into a booked order", (order(early).get("deposit") or 0) == rule == 0 and total(order(early)) == 6600, (rule, order(early)["deposit"], total(order(early))))
owner("order", id=early, c=ava, start=day(3), end=day(4), lines=[{"id": item("Arch")["id"], "qty": 1}], today=True)
check("today's prices do", order(early)["deposit"] == 50000, order(early))
owner("settings", **shop)
owner("order", id=early, c=ava, start=day(3), end=day(4), lines=[{"id": item("Arch")["id"], "qty": 1}], today=True)

# ------------------------------------------------------------------ A note on an order whose price was changed since
kept = book({"Lift": 1}, 1, 2)
moved(kept, 0, 1)
owner("status", id=kept, status="Out")
owner("extend", id=kept, end=day(3), keep=True)
owner("charge", id=kept, name="Cleaning", amount=5000)
owner("status", id=kept, status="Reserved")
o = order(kept)
was = total(o)
keys = ("id", "c", "start", "end", "timed", "fromTime", "toTime", "extras", "delivery")
code, body = call(a, "order", **{k: o[k] for k in keys if o.get(k) is not None}, lines=[{"id": l["id"], "qty": l["qty"]} for l in o["lines"]], note="Gate code 12")
check("a note leaves the price alone, whatever was kept and charged", code == 200 and order(kept)["note"] == "Gate code 12" and total(order(kept)) == was, (code, body.get("error"), was, total(order(kept))))
owner("status", id=kept, status="Canceled")

# ------------------------------------------------------------------ Back in part, and what a crew may do
crew, helper_mail = new(), "crew" + email
post(a, "invite", email=helper_mail, space=space, role="Crew")
post(crew, "accept", key=key(helper_mail), password=pw)
part = book({"Chair": 10, "Lift": 1}, -2, -1, delivery=True, address="9 Elm St", zip="33701")
seen = next(o for o in get(crew, "/api")["orders"] if o["id"] == part)
code, body = call(crew, "status", id=part, status="Out")
check("a crew at the door to collect can mark a delivery nobody marked", code == 200 and order(part)["status"] == "Out", (code, body.get("error")))
check("a crew's page hears of the plan only when it matters", "standing" in body["workspace"] and not body["workspace"]["standing"], body["workspace"])
was = sql(f"select format('state=%L,trial=%L',state,trial) from spaces where id='{space}'")
sql(f"update spaces set state='trialing',trial=now()-interval '1 day' where id='{space}'")
told = get(crew, "/api")["workspace"]["standing"] or {}
check("and is told when it is over", told.get("over") and "ended" in told.get("title", ""), told)
sql(f"update spaces set {was} where id='{space}'")
chair, lift = item("Chair"), item("Lift")
code, body = call(crew, "status", id=part, status="Returned", missing=[{"id": chair["id"], "qty": 1}], still=[{"id": chair["id"], "qty": 3}])
o = order(part)
check("what comes later leaves the order out with the rest", code == 200 and o["status"] == "Out" and [l.get("still") for l in o["lines"]] == [3, 0] and o["missing"][0]["qty"] == 1, (code, body.get("error"), o))
stop = next(o for o in body["orders"] if o["id"] == part)
check("the crew sees what is still to collect, and still no price", [l.get("still") for l in stop["lines"]] == [3, 0] and "amount" not in stop["missing"][0] or stop["missing"][0]["amount"] is None, stop)
shown = [v for v in get(guest, path)["orders"] if v.get("late")]
check("the store only counts those as away", {l["qty"] for v in shown for l in v["lines"] if l["id"] == chair["id"]} == {3} and not any(l["id"] == lift["id"] for v in shown for l in v["lines"]), shown)
code, body = call(guest, "request", path, lines=[dict(next(p for p in get(guest, path)["products"] if p["name"] == "Lift"), qty=1)], name="Guest", email="guest@example.com", start=day(0), end=day(1))
check("and somebody else can have the part that is back", code == 200, (code, body))
owner("status", id=body["receipt"], status="Canceled")
refused("which part that is cannot be more than went out", "", crew, "status", id=part, status="Returned", missing=[], still=[{"id": chair["id"], "qty": 11}])
refused("the order went out, so it is not taken back", "counted back in", a, "status", id=part, status="Reserved")
about = lambda: sql(f"select coalesce(string_agg(body,'|' order by created),'') from jobs where space='{space}' and recipient='{email}' and subject like '%Missing or broken%#{part}'")
check("the owner hears what the crew counted, and that nobody is charged yet", "1 × Chair" in about() and "has not been charged. Open the order" in about(), about())
code, body = call(a, "status", id=part, status="Returned", missing=[{"id": chair["id"], "qty": 1, "amount": 1250}], still=[{"id": chair["id"], "qty": 3}])
check("a charge can be set while the rest is still out", code == 200 and order(part)["status"] == "Out" and order(part)["missing"][0]["amount"] == 1250 and [l.get("still") for l in order(part)["lines"]] == [3, 0], (code, body.get("error"), order(part)))
told = about()
code, body = call(crew, "status", id=part, status="Returned", missing=[{"id": chair["id"], "qty": 1}], still=[{"id": chair["id"], "qty": 2}])
check("the same pieces again are no news for the owner", code == 200 and about() == told, about()[len(told):])
code, body = call(crew, "status", id=part, status="Returned", missing=[{"id": chair["id"], "qty": 2}], still=[{"id": chair["id"], "qty": 1}])
check("more of them are, with the charge the owner set", code == 200 and "The customer is charged USD 25.00 for it" in about() and "not been charged" not in about()[len(told):], about()[len(told):])
code, body = call(a, "status", id=part, status="Returned", missing=[{"id": chair["id"], "qty": 1, "amount": 1250}], still=[])
o = order(part)
check("the last count finishes it", code == 200 and o["status"] == "Returned" and not any("still" in l for l in o["lines"]) and item("Chair")["stock"] == 9, (code, body.get("error"), o["lines"], item("Chair")["stock"]))
for op, kw in [("charge", dict(name="Late", amount=100)), ("extend", dict(end=day(3))), ("waive", {}), ("deposit", {}), ("paidOn", dict(i=0, date=day(-1)))]:
    refused("a crew cannot do this: " + op, "Your role", crew, op, id=part, **kw)
ahead = book({"Arch": 1}, 0, 3, delivery=True, address="9 Elm St", zip="33701")
code, body = call(crew, "status", id=ahead, status="Out")
refused("nor take a hand-over back", "Your role", crew, "status", id=ahead, status="Reserved")
post(a, "role", space=space, who=next(t["who"] for t in get(a)["team"] if t["email"] == helper_mail), role="Clerk")
post(crew, "login", email=helper_mail, password=pw)
code, body = call(crew, "charge", id=part, name="Late day", amount=500)
check("a clerk can add a charge", code == 200, (code, body.get("error")))
code, body = call(crew, "status", id=ahead, status="Reserved")
check("and take a hand-over back", code == 200, (code, body.get("error")))
post(a, "role", space=space, who=next(t["who"] for t in get(a)["team"] if t["email"] == helper_mail), role="Viewer")
post(crew, "login", email=helper_mail, password=pw)
refused("somebody who only looks cannot", "", crew, "charge", id=part, name="Late day", amount=500)

# ------------------------------------------------------------------ Fewer than the bookings need
for oid in (early, wrong, ahead):
    owner("status", id=oid, status="Canceled")
b1, b2 = book({"Arch": 2}, 20, 22), book({"Arch": 1}, 21, 23, who=ben)
arch = {k: v for k, v in item("Arch").items() if k in ("id", "name", "rate", "visible")}
body = refused("fewer than the bookings need asks first", "Arch: your rentals need more", a, "product", **{**arch, "stock": 1})
clash = body.get("clash", [])
check("with each booking: number, customer, days, how many", {v["id"] for v in clash} == {b1, b2} and any(f"#{b1} (Ava Stone" in v["text"] and "needs 2 × Arch" in v["text"] for v in clash), clash)
check("and nothing is saved until then", item("Arch")["stock"] == 3)
code, body = call(a, "product", **{**arch, "stock": 1, "anyway": True})
check("saying so saves it", code == 200 and item("Arch")["stock"] == 1, (code, body.get("error")))
check("the store offers no more than that at once", next(p for p in get(guest, path)["products"] if p["name"] == "Arch")["stock"] == 1)
code, body = call(a, "order", id=b1, c=ava, start=day(20), end=day(22), lines=[{"id": arch["id"], "qty": 2}], note="Call first")
check("a booking that is short can still be saved with a note", code == 200 and order(b1)["note"] == "Call first", (code, body.get("error")))
code, body = call(a, "order", id=b1, c=ava, start=day(20), end=day(22), lines=[{"id": arch["id"], "qty": 3}])
check("but not made larger", code == 400, (code, body.get("error")))
owner("product", **{**arch, "stock": 3})
body = refused("downtime the bookings need the items for asks as well", "Arch: your rentals need more", a, "blocks", name="Repaint", product=arch["id"], start=day(21), end=day(21), qty=2)
check("and lists them", {v["id"] for v in body.get("clash", [])} == {b1, b2}, body)
code, body = call(a, "blocks", name="Repaint", product=arch["id"], start=day(21), end=day(21), qty=2, anyway=True)
check("it can be saved, also for a single day", code == 200 and body["blocks"][0]["whole"], (code, body.get("error")))

# ------------------------------------------------------------------ Longer cleaning time, closed days
t1 = book({"Lift": 1}, 30, 30, timed=True, fromTime="08:00", toTime="12:00")
t2 = book({"Lift": 1}, 30, 30, who=ben, timed=True, fromTime="13:00", toTime="17:00")
code, body = call(a, "settings", **{**shop, "cleanTime": 120})
check("longer cleaning time is saved, and says which bookings have less", code == 200 and body["settings"]["times"]["clean"] == 120
      and {v["id"] for v in body.get("clash", [])} == {t1, t2}, (code, body.get("error"), body.get("clash")))
code, body = call(a, "settings", **{**shop, "cleanTime": 120, "phone": "727 555 0100"})
check("saving something else later says nothing", code == 200 and not body.get("clash"), body.get("clash"))
code, body = call(a, "settings", **{**shop, "cleanTime": 120, "closed": day(29), "reopen": day(31)})
check("so do closed days", code == 200 and {v["id"] for v in body.get("clash", [])} == {t1, t2} and "when you are closed" in body["clash"][0]["text"], (code, body.get("error"), body.get("clash")))

# ------------------------------------------------------------------ Late from the minute it was due
owner("settings", **shop)
# Somewhere it is about noon, so that an hour before and after are the same day.
zone = next(z for z in ("Etc/GMT%+d" % n for n in range(-12, 13)) if datetime.datetime.now(ZoneInfo(z)).hour == 12)
sql(f"update spaces set prefs=prefs||'{{\"zone\":\"{zone}\"}}' where id='{space}'")
now = datetime.datetime.now(ZoneInfo(zone))
hour = lambda n: (now + datetime.timedelta(minutes=60 * n)).strftime("%H:%M")
due = book({"Lift": 1}, 1, 1, timed=True, fromTime=hour(1), toTime=hour(2))
moved(due, 0, 0)
owner("status", id=due, status="Out")
wants = dict(lines=[dict(next(p for p in get(guest, path)["products"] if p["name"] == "Lift"), qty=1)], name="Guest", email="guest@example.com",
             start=day(0), end=day(0), timed=True, fromTime=hour(3), toTime=hour(4))
lates = lambda: [v["end"] for v in get(guest, path)["orders"] if v.get("late")]
check("before it is due back, nothing is late", lates() == [], lates())
sql(f"update orders set record=record||'{{\"fromTime\":\"{hour(-3)}\",\"toTime\":\"{hour(-1)}\"}}' where space='{space}' and id={due}")
check("an hour after it was due it is", lates() == [day(0)], lates())
code, body = call(guest, "request", path, **wants)
check("and nobody can book it for this evening", code == 400 and "unavailable" in body["error"], (code, body))
owner("status", id=due, status="Returned", missing=[])
code, body = call(guest, "request", path, **wants)
check("until it is counted back in", code == 200, (code, body))

# ------------------------------------------------------------------ What people read
iso = sql(f"select coalesce(string_agg(subject||': '||substring(body from '.{{0,40}}[0-9]{{4}}-[0-9]{{2}}-[0-9]{{2}}.{{0,20}}'),'|'),'') from jobs where space='{space}' and body ~ '[0-9]{{4}}-[0-9]{{2}}-[0-9]{{2}}'")
check("no email writes a date in numbers", iso == "", iso)

passed = sum(results)
print(f"{passed}/{len(results)} hand-over, return, charge and shortage checks passed")
sys.exit(0 if passed == len(results) else 1)
