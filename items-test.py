"""Units, bundles with counts, items the customer keeps, counting an order back in, and the
Crew role, through the running app. Runs with the core suite (verify.sh). The arithmetic is
in operations-rules-test.mjs, and a captured deposit that pays for missing pieces is in
payments-test.py."""
import json, re, sys
from zoneinfo import ZoneInfo

exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:400]))


def call(s, op, where="/api", **kw):
    if s is not guest and where == "/api":
        state = get(s, "/api")
        kw = {"workspace": space, "rev": state["rev"], **kw}
    r = s.post(url + where, json={"op": op, **kw})
    return r.status_code, r.json()


def owner(op, **kw):
    code, body = call(a, op, **kw)
    assert code == 200, (op, code, body)
    return body


def refused(what, words, s, op, **kw):
    code, body = call(s, op, **kw)
    check(what, code in (400, 403, 409) and words in body.get("error", ""), (code, body))


order = lambda oid: next(o for o in get(a, "/api")["orders"] if o["id"] == oid)
item = lambda name: next(p for p in get(a, "/api")["products"] if p["name"] == name)
public = lambda name: next(p for p in get(guest, path)["products"] if p["name"] == name)
# The store's own today: a store is in New York unless its owner says otherwise.
today = datetime.datetime.now(ZoneInfo("America/New_York")).date()
day = lambda n: str(today + datetime.timedelta(days=n))
emails = lambda who, like: sql(f"select body from jobs where space='{space}' and recipient='{who}' and (subject like '%{like}%' or body like '%{like}%') order by due desc limit 1")


def book(lines, first=0, last=1, who=None, **kw):
    """The owner books `lines`, {name: how many}; returns the order's number."""
    body = owner("order", c=who or person, start=day(first), end=day(last), lines=[{"id": item(n)["id"], "qty": q} for n, q in lines.items()], **kw)
    return body["orders"][0]["id"]


owner("settings", name="Gather Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=1000, email=email, accounts="Off",
      policy="Product deposits", delivery=True, crossSell=True, **{"day" + str(i): True for i in range(7)})
owner("customer", name="Pat Rivera", email="pat@example.com", phone="727 555 0101")
owner("customer", name="Private Person", email="private@example.com", phone="727 555 0999")
person, private = (next(p["id"] for p in get(a, "/api")["people"] if p["name"] == n) for n in ("Pat Rivera", "Private Person"))
for p in [dict(name="Chair", rate=200, stock=150, replace=1250, deposit=100),
          dict(name="Table", rate=1000, stock=20, replace=9000),
          dict(name="Garland", rate=2500, basis="Fixed", unit="foot", keep=True, service=True, stock=0, times={"setup": 90, "clean": 0}),
          dict(name="Balloon", rate=100, basis="Fixed", keep=True, stock=100),
          dict(name="Attendant", rate=5000, basis="Fixed", service=True, stock=0)]:
    owner("product", **{"visible": True, **p})
write(a, "trialOrder", start=day(1), end=day(2))  # catalog edits clear the rehearsal
publish(run("preflight"))

# ------------------------------------------------------------------ Units
g = public("Garland")
check("the store knows the unit and that the customer keeps it", g["unit"] == "foot" and g["keep"] and g["times"]["setup"] == 90, g)
check("but not what a lost piece costs", "replace" not in public("Chair"), public("Chair"))
code, body = call(guest, "request", path, lines=[dict(g, qty=12), dict(public("Chair"), qty=150)], name="Guest", email="guest@example.com",
                  start=day(20), end=day(21))
rid = body.get("receipt")
check("150 chairs and 12 feet are booked in one request", code == 200 and [l["qty"] for l in order(rid)["lines"]] == [12, 150], (code, body))
mail = emails("guest@example.com", "got your booking request")
check("the email says 12 feet, and 150 chairs without a unit", "12 feet × Garland" in mail and "150 × Chair" in mail, mail)
code, body = call(guest, "request", path, lines=[dict(g, unit="yard", qty=1)], name="Guest", email="guest@example.com", start=day(20), end=day(21))
check("a price seen with another unit is refused", code == 400 and "Rates changed" in body["error"], (code, body))
owner("status", id=rid, status="Canceled")

# ------------------------------------------------------------------ Bundles
chair, table = item("Chair"), item("Table")
owner("kits", name="Table for eight", ids=[table["id"], chair["id"]], counts={str(table["id"]): 1, str(chair["id"]): "8"})
kit = get(a, "/api")["kits"][0]
check("a bundle keeps a count for each item", kit["counts"] == {str(table["id"]): 1, str(chair["id"]): 8}, kit)
check("the store gets the counts too", get(guest, path)["kits"][0]["counts"] == kit["counts"], get(guest, path)["kits"])
refused("a bundle cannot hold none of an item", "at least one", a, "kits", name="Empty", ids=[chair["id"]], counts={str(chair["id"]): 0})
refused("or part of one", "Check the amount", a, "kits", name="Part", ids=[chair["id"]], counts={str(chair["id"]): 1.5})
owner("kits", name="Old style", ids=[chair["id"]])
check("a bundle without counts holds one of each", get(a, "/api")["kits"][0]["counts"] == {str(chair["id"]): 1})

# ------------------------------------------------------------------ Items the customer keeps
later = book({"Balloon": 60}, 30, 31)
refused("balloons promised to one party cannot be promised to another, even on another day", "unavailable", a, "order",
        c=person, start=day(60), end=day(61), lines=[{"id": item("Balloon")["id"], "qty": 41}])
refused("nor to an earlier one that would use them up", "unavailable", a, "order",
        c=person, start=day(5), end=day(6), lines=[{"id": item("Balloon")["id"], "qty": 41}])
only = book({"Balloon": 40, "Garland": 10}, 0, 1, delivery=True, address="1 Bay St")
check("nothing to bring back means no security deposit", order(only)["deposit"] == 0, order(only)["deposit"])
owner("rules", name="Bill it", event="Returned", action="Create invoice", enabled=True)
owner("status", id=only, status="Out")
o = order(only)
check("an order with nothing to bring back is finished on delivery", o["status"] == "Returned" and [h["status"] for h in o["handoffs"]] == ["Out"], o)
check("and what runs on return still runs", any(v["order"]["id"] == only for v in get(a, "/api")["documents"]))
check("the customer hears it was delivered, not collected", emails("pat@example.com", "Delivered") and not emails("pat@example.com", "Collected"))
check("the balloons left the stock", item("Balloon")["stock"] == 60, item("Balloon")["stock"])
owner("status", id=later, status="Canceled")
mixed = book({"Balloon": 20, "Chair": 10})
owner("status", id=mixed, status="Out")
o = order(mixed)
check("an order with chairs in it stays out", o["status"] == "Out" and item("Balloon")["stock"] == 40, (o["status"], item("Balloon")["stock"]))
rest = book({"Balloon": 40}, 3, 4)
check("balloons already handed over are not counted twice", order(rest)["status"] == "Reserved")
owner("status", id=rest, status="Canceled")
helper = book({"Attendant": 1})
owner("status", id=helper, status="Out")
check("a service on its own is finished the same way", order(helper)["status"] == "Returned", order(helper)["status"])

# ------------------------------------------------------------------ Counting back in
before = order(mixed)
balance = lambda o: int(subprocess.check_output(["node", "--input-type=module", "-e", "import {total} from './app/lib.js'; const o = JSON.parse(process.argv[1]); console.log(total(o) - o.paid)", json.dumps(o)], text=True, stderr=subprocess.DEVNULL))
refused("more cannot be missing than went out", "Only 10 × Chair", a, "status", id=mixed, status="Returned", missing=[{"id": chair["id"], "qty": 11, "amount": 0}])
check("a refused count changes nothing", order(mixed)["status"] == "Out" and item("Chair")["stock"] == 150)
big = book({"Chair": 149}, 40, 41)
owner("status", id=mixed, status="Returned", missing=[{"id": chair["id"], "qty": 2, "amount": 1250}])
o = order(mixed)
check("two of ten chairs missing: charged on top, without tax", balance(o) == balance(before) + 2500 and o["missing"][0]["qty"] == 2, (balance(o), balance(before), o["missing"]))
check("and out of the stock", item("Chair")["stock"] == 148, item("Chair")["stock"])
mail = emails("pat@example.com", "Missing or broken")
check("the customer is told what and how much", "2 × Chair" in mail and "USD 25.00" in mail, mail)
check("that email leaves out what they kept", "Balloon" not in mail, mail)
owner("payment", id=mixed, amount=balance(o), method="Cash")
refused("a charge already paid is refunded before it is dropped", "Refund that first", a, "count", id=mixed, missing=[])
owner("payment", id=mixed, amount=2500, method="Cash", refund=True)
owner("count", id=mixed, missing=[])
o = order(mixed)
check("found again: the charge goes and the stock is back", balance(o) == 0 and item("Chair")["stock"] == 150 and not o["missing"], (balance(o), item("Chair")["stock"], o["missing"]))
refused("an order that is still booked cannot be counted", "Only a returned order", a, "count", id=big, missing=[])
owner("status", id=mixed, status="Archived")
owner("status", id=mixed, status="Returned")
check("restoring an archived order does not count it again", item("Chair")["stock"] == 150)

# ------------------------------------------------------------------ Crew
helper_mail = "crew" + email
post(a, "invite", email=helper_mail, space=space, role="Crew")
crew = new()
post(crew, "accept", key=key(helper_mail), password=pw)
owner("order", c=private, start=day(-40), end=day(-39), lines=[{"id": table["id"], "qty": 1}])
run1 = book({"Chair": 20, "Garland": 6}, 0, 1, delivery=True, address="12 Oak St", fee=1234, feeName="Delivery", note="Gate code 12",
            fields=[{"label": "Setup spot", "type": "Short text", "value": "Back yard", "show": ["Packing slip"]},
                    {"label": "Margin", "type": "Short text", "value": "Quoted low", "show": ["Invoice"]}])
seen = get(crew, "/api")
stop = next(o for o in seen["orders"] if o["id"] == run1)
check("a crew member sees the stop: who, where, what, notes", stop["address"] == "12 Oak St" and stop["note"] == "Gate code 12"
      and [l["qty"] for l in stop["lines"]] == [20, 6] and [f["label"] for f in stop["fields"]] == ["Setup spot"]
      and any(p["phone"] == "727 555 0101" for p in seen["people"]), stop)
check("and what is still owed at the door", stop["due"] == balance(order(run1)), stop["due"])
MONEY = {"rate", "plan", "basis", "tax", "fee", "extras", "paid", "payments", "kept", "discount", "deposit", "replace", "stock", "lots", "cost",
         "amount", "pct", "fixed", "coupons", "documents", "rules", "tasks", "kits", "clients", "upfrontAmount", "templates"}


def keys(v):
    if isinstance(v, dict):
        return set(v) | set().union(*map(keys, v.values())) if v else set()
    return set().union(*map(keys, v)) if isinstance(v, list) and v else set()


leaks = lambda body: MONEY & keys(body)
check("no price, payment, stock or report figure is sent to them", not leaks(seen), leaks(seen))
text = json.dumps(seen)
check("nor customers without a current job, or anyone's email", "Private Person" not in text and "pat@example.com" not in text and "Quoted low" not in text)
for name, op, kw in [("a new order", "order", dict(c=person, start=day(1), end=day(2), lines=[{"id": chair["id"], "qty": 1}])),
                     ("a price change", "product", dict(id=chair["id"], name="Chair", rate=1, stock=150)),
                     ("settings", "settings", dict(name="Mine")), ("canceling", "status", dict(id=run1, status="Canceled")),
                     ("a refund", "payment", dict(id=run1, amount=1, refund=True)), ("setting a charge", "count", dict(id=mixed, missing=[])),
                     ("a new customer", "customer", dict(name="X")), ("an invoice", "issue", dict(id=run1, kind="Invoice"))]:
    refused("crew cannot make: " + name, "Your role", crew, op, **kw)
hidden = [o["id"] for o in get(a, "/api")["orders"] if o["id"] not in [v["id"] for v in seen["orders"]]]
refused("or act on an order they are not shown", "Order unavailable", crew, "payment", id=hidden[0], amount=1, method="Cash")
code, body = call(crew, "payment", id=run1, amount=stop["due"], method="Cash")
check("they can take what is owed", code == 200 and balance(order(run1)) == 0 and not leaks(body), (code, body.get("error"), leaks(body)))
last = book({"Balloon": 5}, 0, 1, delivery=True, address="9 Elm St")
call(crew, "status", id=last, status="Out")
owed = balance(order(last))
due = next(o for o in get(crew, "/api")["orders"] if o["id"] == last)["due"]
check("an order finished on delivery still shows them what is owed", order(last)["status"] == "Returned" and due == owed > 0, (due, owed))
code, body = call(crew, "payment", id=last, amount=owed, method="Cash")
check("and they can take it after handing over", code == 200 and balance(order(last)) == 0, (code, body.get("error")))
code, body = call(crew, "status", id=run1, status="Out")
check("mark it delivered", code == 200 and order(run1)["status"] == "Out" and not leaks(body), (code, body.get("error")))
code, body = call(crew, "status", id=run1, status="Returned", missing=[{"id": chair["id"], "qty": 3, "amount": 99999}], priced=True, crew=False)
o = order(run1)
check("and count it back in without charging anyone", code == 200 and o["missing"][0]["amount"] is None and balance(o) == 0 and not leaks(body), (code, body.get("error"), o.get("missing")))
mail = emails(email, "counted order")
check("the owner is told what is missing", "3 × Chair" in mail and "not been charged" in mail, mail)
check("and which upcoming order is now short", f"Order #{big}" in mail and "you have 147" in mail, mail)
check("the customer is not told yet", "Missing" not in emails("pat@example.com", "Collected"))
owner("count", id=run1, missing=[{"id": chair["id"], "qty": 3, "amount": 1250}])
check("the owner sets the charge afterwards, without taking the chairs out twice", balance(order(run1)) == 3750 and item("Chair")["stock"] == 147,
      (balance(order(run1)), item("Chair")["stock"]))
stop = next(o for o in get(crew, "/api")["orders"] if o["id"] == run1)
check("the crew sees when a stop was done, and still nobody's email", all(re.match(r"\d{4}-\d\d-\d\dT", stop["when"].get(leg) or "") for leg in ("out", "back"))
      and all(set(p) == {"id", "name", "phone", "mail"} for p in body["people"]), stop["when"])
other = [crew.get(url + p) for p in ("/business", "/team", "/contracts", "/agreement", "/pay")]
# "plan" there is the business's Relay plan, by name, not an item's pricing plan.
check("the other pages tell a crew member nothing about money or volume", all(not (keys(r.json()) & (MONEY - {"plan"} | {"orders", "count", "team", "activity"})) for r in other if r.ok and "json" in r.headers.get("content-type", "")),
      [(r.status_code, r.text[:200]) for r in other])
post(a, "role", space=space, who=next(t["who"] for t in get(a)["team"] if t["email"] == helper_mail), role="Clerk")
post(crew, "login", email=helper_mail, password=pw)
check("a clerk still works with prices", "rate" in keys(get(crew, "/api")))

# ------------------------------------------------------------------ The list of the store page
last_product = lambda: max(get(a, "/api")["products"], key=lambda p: p["id"])
tent = dict(name="Marquee", rate=20000, stock=2, visible=True, description="A white tent.", category="Party tents")
owner("product", **tent, brief="  20 x 20 ft \n ·  40 guests ")
check("an item has a line of short facts, and a visitor gets it", item("Marquee")["brief"] == "20 x 20 ft · 40 guests" == public("Marquee")["brief"], item("Marquee"))
check("with its category", public("Marquee")["category"] == "Party tents", public("Marquee"))
tid = item("Marquee")["id"]
owner("product", id=tid, **tent)
check("a page from before leaves the line as it is", item("Marquee")["brief"] == "20 x 20 ft · 40 guests", item("Marquee"))
refused("81 characters are too many", "80 characters at most", a, "product", id=tid, **tent, brief="a" * 81)
owner("product", id=tid, **tent, brief="🎈" * 40)
check("80 are not", item("Marquee")["brief"] == "🎈" * 40)
owner("product", id=tid, **tent, brief="")
check("and it can be emptied", public("Marquee")["brief"] == "")
owner("product", **{**tent, "name": "Sail"}, brief="For the garden", variants=[{"label": v, "price": "", "stock": 1} for v in ("Small", "Large")])
sails = [p for p in get(a, "/api")["products"] if p["name"].startswith("Sail")]
check("the variations of an item start with its line and its category", len(sails) == 2 and all((p["brief"], p["category"]) == ("For the garden", "Party tents") for p in sails), sails)
row = lambda **kw: dict(dict(name="Bench", category="seating", stock=4, rate=250, barcode=""), **kw)
owner("import", kind="product", rows=[row(brief="Seats 3"), row(name="Stool", category="SEATING"), row(name="Crate", category="")])
check("a file brings the line, and one from before need not", [item(n)["brief"] for n in ("Bench", "Stool")] == ["Seats 3", ""])
check("and the same category in capitals is the same heading", [item(n)["category"] for n in ("Bench", "Stool", "Crate")] == ["seating", "seating", "Equipment"])
refused("a line that is too long is named with its row", "Row 3 · Short facts can have 80", a, "import", kind="product", rows=[row(name="One"), row(name="Two", brief="a" * 81)])
stool = item("Stool")
owner("product", **{**stool, "category": "Seating"})
check("writing a heading another way changes it on every item under it", [item(n)["category"] for n in ("Bench", "Stool")] == ["Seating"] * 2)
bench = item("Bench")
owner("product", **{**bench, "category": " party  TENTS ", "visible": False})
check("an item that moves under a heading takes its spelling", item("Bench")["category"] == "Party tents" and item("Marquee")["category"] == "Party tents", item("Bench"))
# Two spellings that a store had before Relay looked after them.
sql(f"update products set f_category='party tents' where space='{space}' and id={bench['id']}")
owner("product", **{**item("Bench"), "stock": 5})
check("saving an item does not touch another spelling from before", (item("Bench")["category"], item("Marquee")["category"]) == ("party tents", "Party tents"), item("Bench"))

settings = lambda: get(a, "/api")["settings"]
seen = lambda who=guest: get(who, path)["settings"].get("sections")
check("a store from before has no headings set, and says so to nobody", "sections" not in settings() and seen() is None, settings().get("sections"))
owner("settings", only=True, headline="Rent it")
check("saving something else leaves it at that", "sections" not in settings())
owner("settings", only=True, sections=json.dumps({"hide": False, "order": ["Seating", "party  tents", "Gone", "Equipment", 5]}))
check("the owner puts the headings in order: those there are, each once", settings()["sections"] == {"hide": False, "order": ["Seating", "Party tents"]}, settings()["sections"])
check("a visitor gets only the headings of what they can see", item("Stool")["visible"] is False and seen() == {"hide": False, "order": ["Party tents"]}, seen())
owner("settings", only=True, headline="")
check("saving something else keeps the order", settings()["sections"]["order"] == ["Seating", "Party tents"])
owner("settings", only=True, accounts="Browse")
gate = get(new(), path)
check("who has to sign in first reads no heading", gate["products"] == [] and gate["settings"]["sections"]["order"] == [], gate["settings"]["sections"])
owner("settings", only=True, accounts="Off", sections=json.dumps({"hide": True, "order": ["Party tents"]}))
check("headings can be switched off", seen() == {"hide": True, "order": ["Party tents"]}, seen())
for role in ("Manager", "Clerk"):
    post(a, "role", space=space, who=next(t["who"] for t in get(a)["team"] if t["email"] == helper_mail), role=role)
    post(crew, "login", email=helper_mail, password=pw)
    refused(f"a {role.lower()} cannot change them", "Your role", crew, "settings", only=True, sections="null")
    code, body = call(crew, "product", **{**item("Marquee"), "brief": "By a " + role})
    check(f"a {role.lower()} " + ("writes short facts" if role == "Manager" else "does not write short facts"), (code == 200) == (role == "Manager") and item("Marquee")["brief"] == "By a Manager", (code, item("Marquee")["brief"]))
sql(f"update products set record=record-'brief'-'category',f_category=null where space='{space}' and id={tid}")
old = public("Marquee")
check("an item from before has neither, and is still shown", "brief" not in old and "category" not in old and old["description"] == "A white tent.", old)
owner("product", id=tid, **{**tent, "category": ""})
check("and can be saved", (item("Marquee")["brief"], item("Marquee")["category"]) == ("", "Equipment"), item("Marquee"))

passed = sum(results)
print(f"{passed}/{len(results)} unit, bundle, kept item, counted return, crew and store list checks passed")
sys.exit(0 if passed == len(results) else 1)
