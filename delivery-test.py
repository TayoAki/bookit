"""Several crews, the order of their stops and the delivery price by distance, through the
running app. Runs with the core suite (verify.sh). The arithmetic is in
delivery-rules-test.mjs."""
import json, sys
from zoneinfo import ZoneInfo

exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:600]))


def call(s, op, where="/api", ip=None, **kw):
    """One request by staff, with the current revision, or by a visitor with `where=path`."""
    if where == "/api":
        kw = {"workspace": space, "rev": get(a, "/api")["rev"], **kw}
    r = s.post(url + where, json={"op": op, **kw}, headers={"X-Forwarded-For": ip} if ip else None)
    return r.status_code, r.json()


def owner(op, **kw):
    code, body = call(a, op, **kw)
    assert code == 200, (op, code, body)
    return body


def refused(what, words, got, codes=(400, 403, 409)):
    code, body = got
    check(what, code in codes and words in body.get("error", ""), (code, body.get("error", body)))


# The store's own today: a store is in New York unless its owner says otherwise.
today = datetime.datetime.now(ZoneInfo("America/New_York")).date()
day = lambda n: str(today + datetime.timedelta(days=n))
shop = lambda: get(guest, path)
staff = lambda s=a: get(s, "/api")
order = lambda oid, s=a: next((o for o in staff(s)["orders"] if o["id"] == oid), None)
item = lambda name: next(p for p in staff()["products"] if p["name"] == name)
BASIC = dict(name="Two Vans", open=True, minimum=1, lead=0, amount=0, deliveryFee=1500, tax=0, email=email, accounts="Optional", registration=True,
             pickup="1 Depot Rd, St. Petersburg, FL 33701", delivery=True, **{"day" + str(i): True for i in range(7)})
settings = lambda **kw: call(a, "settings", **{**BASIC, **kw})
saved = lambda: staff()["settings"]


def setup(**kw):
    code, body = settings(**kw)
    assert code == 200, (code, body)
    return body["settings"]


def keys(v):
    if isinstance(v, dict):
        return set(v).union(*map(keys, v.values()))
    return set().union(*map(keys, v)) if isinstance(v, list) else set()


def config(**kw):
    sql(f"update spaces set config=config||'{json.dumps(kw)}'::jsonb where id='{space}'")


def book(first, last=None, who=None, qty=1, status=None, **kw):
    """The owner books a delivery; returns the order's number."""
    kw = {"delivery": True, "address": "12 Oak St 33702", "zip": "33702", **kw}
    body = owner("order", c=who or person, start=day(first), end=day(first + 1 if last is None else last),
                 lines=[{"id": item("Arch")["id"], "qty": qty}], **kw)
    oid = max(o["id"] for o in body["orders"])
    for v in status or []:
        owner("status", id=oid, status=v)
    return oid


def ask(zip, address="7 Elm St", n=60, who="guest@example.com", **kw):
    """A customer books on the public store."""
    p = next(p for p in shop()["products"] if p["name"] == "Arch")
    return call(guest, "request", path, **{**dict(lines=[dict(p, qty=1)], start=day(n), end=day(n + 1), name="Guest", email=who, delivery=True,
                                                  address=address, zip=zip), **kw})


# ------------------------------------------------------------------ Stores as they are today
setup()
owner("customer", name="Pat Rivera", email="pat@example.com", phone="727 555 0101")
owner("customer", name="Lee Chan", email="lee@example.com", phone="727 555 0102")
person, other = (next(p["id"] for p in staff()["people"] if p["name"] == n) for n in ("Pat Rivera", "Lee Chan"))
owner("product", visible=True, name="Arch", rate=5000, basis="Day", stock=60, replace=9000)
write(a, "trialOrder", start=day(1), end=day(2))  # catalog edits clear the rehearsal
publish(run("preflight"))
s = saved()
check("a store that never had crews has none of the new settings", not s.get("crews") and not s.get("start") and not s.get("miles"), s)
code, body = ask("")
check("a flat fee works without a postal code", code == 200 and order(body["receipt"])["fee"] == 1500 and "distance" not in order(body["receipt"]), (code, body))
code, body = ask("", n=62, feeSeen=1500)
check("and with the price the customer saw", code == 200, (code, body))
refused("a flat fee that changed since is not charged", "The delivery price changed to $15. ", ask("", n=64, feeSeen=1000))
areas = json.dumps([{"name": "Downtown", "codes": "33701 33702", "fee": 2500, "minimum": 4000}])
setup(areas=areas)
code, body = ask("33702", n=66)
check("prices by area stay as they were", code == 200 and order(body["receipt"])["fee"] == 2500 and order(body["receipt"])["area"] == "Downtown", (code, body))
setup(areas="[]")

# ------------------------------------------------------------------ Crews in settings
two = [{"name": "Van 1", "first": True}, {"name": "Van 2"}]
START = dict(startAddress="", startZip="33701", startLeave="07:30", stopTime="20")
crews = setup(crews=json.dumps(two), **START)["crews"]
v1, v2 = (c["id"] for c in crews)
check("each new crew gets an id of its own", len({v1, v2}) == 2 and crews[0]["first"] is True and "first" not in crews[1], crews)
s = setup()
check("settings from a page without the new fields keep crews and start", s["crews"] == crews and
      s["start"] == {"address": "", "zip": "33701", "leave": "07:30", "stop": 20}, (s["crews"], s["start"]))
crews[1]["name"] = "Big van"
crews = setup(crews=json.dumps(crews))["crews"]
check("a crew keeps its id through a new name", crews[1] == {"id": v2, "name": "Big van"}, crews)
refused("two crews with one name", "Two crews are called big van", settings(crews=json.dumps(crews + [{"name": "big van"}])))
refused("a crew without a name", "Name each crew", settings(crews=json.dumps(crews + [{"name": " "}])))
refused("thirteen crews", "Use up to 12 crews", settings(crews=json.dumps([{"name": f"Van {n}"} for n in range(13)])))
made = setup(crews=json.dumps([*crews, {"id": v1, "name": "Copy"}, {"id": "mine", "name": "Third"}]))["crews"]
check("a copied or made-up id is replaced", len({c["id"] for c in made}) == 4 and "mine" not in [c["id"] for c in made], made)
setup(crews=json.dumps(crews))
refused("a start time that is none", "Choose when your first crew leaves", settings(**{**START, "startLeave": "25:00"}))

# ------------------------------------------------------------------ Price by distance in settings
MILES = dict(base=2500, free=10, each=200, most=40, minimum=0)
miles = lambda **kw: json.dumps({**MILES, **kw})
refused("a price by distance needs a place to start from", "Enter the postal code your crews start from",
        settings(miles=miles(), pickup="1 Depot Rd", **{**START, "startZip": ""}))
refused("one we know", "We do not know the postal code 33999", settings(miles=miles(), **{**START, "startZip": "33999"}))
check("only the areas means no price by distance is needed", settings(miles=miles(), areas=areas, areasOnly="on", pickup="1 Depot Rd", **{**START, "startZip": ""})[0] == 200)
setup(areas="[]", miles="null", **START)
refused("half a mile", "Use whole miles, up to 1,000", settings(miles=miles(free=1.5)))
refused("a limit inside the base fee", "less than the distance the base fee covers", settings(miles=miles(free=50)))
config(country="Mexico")
refused("a country without a table", "We do not have postal codes for your country yet", settings(miles=miles()))
check("the settings page knows it too", staff()["workspace"]["postal"]["land"] == "" and "for your country yet" in staff()["workspace"]["postal"]["problem"])
config(country="")
money = lambda v: sql(f"update spaces set data=jsonb_set(core_load(id,data),'{{settings,currency}}','\"{v}\"') where id='{space}'")
money("EUR")
refused("euros without a country", "Choose your country under Business, Business profile first", settings(miles=miles()))
config(country="Germany")
s = setup(miles=miles(), startZip="10115")
check("a German store counts kilometers", s["miles"]["unit"] == "km" and call(a, "distance", zip="10999")[1]["distance"] in range(3, 12), (s["miles"], call(a, "distance", zip="10999")))
config(country="United States")
# false, and not null: it is the store that cannot say, not the postal code that is wrong.
check("after a move to another country nobody gets a price in the wrong unit", call(a, "distance", zip="33602")[1]["distance"] is False)
money("USD")
s = setup(miles=miles(), **START)
check("saved again, it is in miles", s["miles"] == {"unit": "mi", **MILES}, s["miles"])
s = setup()
check("and stays when a page without the field saves", s["miles"] == {"unit": "mi", **MILES}, s["miles"])

# ------------------------------------------------------------------ How far
rev, log = staff()["rev"], sql(f"select count(*) from audit where space='{space}'")
far = lambda s, zip, where="/api", **kw: call(s, "distance", where, zip=zip, **kw)
check("St. Petersburg to Tampa is about 22 miles by road", far(a, "33602") == (200, {"distance": 22}), far(a, "33602"))
check("an unknown postal code has no distance", far(a, "33999") == (200, {"distance": None}), far(a, "33999"))
check("the owner can try a start that is not saved", far(a, "33602", **{"from": "33602"}) == (200, {"distance": 0}))
check("a visitor gets the same distance", far(guest, "33602", path) == (200, {"distance": 22}), far(guest, "33602", path))
check("and cannot measure from anywhere else", far(guest, "33602", path, **{"from": "33602"}) == (200, {"distance": 22}))
check("asking changes nothing", staff()["rev"] == rev and sql(f"select count(*) from audit where space='{space}'") == log)
check("the owner's preview answers too", far(a, "33602", path + "&preview") == (200, {"distance": 22}), far(a, "33602", path + "&preview"))
codes = [far(guest, "33602", path, ip="203.0.113.7")[0] for _ in range(61)]
check("a visitor gets 60 distances in five minutes", codes == [200] * 60 + [429], codes)
check("the next visitor is not in their way", far(guest, "33602", path, ip="203.0.113.8")[0] == 200)
sql(f"update spaces set data=jsonb_set(core_load(id,data),'{{settings,accounts}}','\"Browse\"') where id='{space}'")
refused("a store that asks people to sign in first tells nobody else", "Sign in to continue", far(guest, "33602", path))
blocked = guest.get(url + path)
setup()

# ------------------------------------------------------------------ What the public is told
visitor = new()
code, body = call(visitor, "register", path, email="reg" + email, name="Reg", password=pw, consent="on")
assert code == 200, body
setup(startAddress="77 Secret Lane, St. Petersburg, FL 33701")
crewed = book(70)
owner("assign", jobs=[{"id": crewed, "leg": "out", "crew": v2}])
for who, r in [("a guest", guest.get(url + path)), ("a signed-in customer", visitor.get(url + path)), ("someone who has to sign in", blocked), ("the preview", a.get(url + path + "&preview"))]:
    text = r.text
    check(f"{who} is not told where the crews start or who they are", r.ok and "Secret Lane" not in text and "Big van" not in text and
          not {"start", "crews", "route", "turn", "crew", "mark"} & (keys(r.json()["settings"]) | set(r.json())), text)
check("the price by distance is public", shop()["settings"]["miles"]["base"] == 2500)

# ------------------------------------------------------------------ Booking by distance
code, body = ask("33602", feeSeen=4900, fee=1)
o = order(body.get("receipt"))
check("22 miles, 10 of them in the base fee: $49, whatever fee is sent along", code == 200 and o["fee"] == 4900 and o["feeName"] == "Delivery" and
      o["distance"] == {"n": 22, "unit": "mi"}, (code, body.get("error"), o))
check("nothing in the address showed the place, so staff are asked to look", o["checkPlace"] is True, o)
mail = sql(f"select body from jobs where space='{space}' and recipient='{email}' and subject like '%booking request%' order by due desc limit 1")
check("also in the owner's email", "Delivery priced for postal code 33602, about 22 miles. Check that the address is there." in mail, mail)
owner("order", id=o["id"], c=o["c"], start=o["start"], end=o["end"], lines=o["lines"], delivery=True, address="7 Elm St, Tampa 33602", zip="33602", fee=4900, feeName="Delivery")
check("saving the order settles that", "checkPlace" not in order(o["id"]), order(o["id"]))
code, body = ask("33602", feeSeen=4899, n=62)
refused("a price that is a cent off is not accepted", "The delivery price changed to $49. ", (code, body))
check("and the page is told the distance", body.get("distance") == 22, body)
code, body = ask("33602", feeSeen=None, n=62)
refused("a customer whose page could not check the price is told it first", "Delivery is $49. Press again to accept.", (code, body))
check("with the distance to go on with", body.get("distance") == 22, body)
refused("too far", "Sorry, we deliver up to 40 miles away. 32801 is about", ask("32801", n=62))
refused("a postal code nobody knows", "We do not know the postal code 33999. Check it, or contact us", ask("33999", n=62))
refused("no postal code", "Enter the postal code of the delivery address", ask("", n=62))
refused("an address in another place than the postal code", "The address says 34201 but the postal code is 33701. Correct one of them.", ask("33701", address="9 Far Rd, Bradenton, FL 34201", n=62))
code, body = ask("33701", address="9 Near Rd, St. Petersburg, FL 33701-4321", n=62)
check("the longer form of the same code is the same place", code == 200 and order(body["receipt"])["fee"] == 2500 and "checkPlace" not in order(body["receipt"]), (code, body.get("error")))
code, body = ask("33701", address="9 Near Rd, Apt 99999", n=64)
check("a number at the end that is no postal code is no clash", code == 200 and order(body["receipt"])["checkPlace"] is True, (code, body.get("error")))
setup(miles=miles(minimum=9000))
refused("under the smallest order", "Delivery to 33602 starts at $90 of equipment.", ask("33602", n=66))
setup(miles=miles(), areas=json.dumps([{"name": "Tampa", "codes": "336", "fee": 9900, "minimum": 0}]))
code, body = ask("33602", n=66, feeSeen=9900)
check("an area wins over the distance", code == 200 and order(body["receipt"])["fee"] == 9900 and order(body["receipt"])["area"] == "Tampa", (code, body.get("error")))
setup(areas=json.dumps([{"name": "Tampa", "codes": "336", "fee": 9900, "minimum": 0}]), areasOnly="on")
refused("only the areas means only the areas", "Sorry, we do not deliver to 33702.", ask("33702", n=66))
setup(areas="[]")
owner("coupons", name="TENOFF", kind="Percentage", value=1000, minimum=9000, scope="All products", ids=[], limit=0, enabled=True)
coupon = lambda zip: call(guest, "estimate", path, lines=[dict(next(p for p in shop()["products"] if p["name"] == "Arch"), qty=1)], start=day(80), end=day(81),
                          delivery=True, zip=zip, email="guest@example.com", code="TENOFF")
check("a coupon's minimum counts the delivery by distance", coupon("33602") == (200, {"discount": 500}), coupon("33602"))
refused("and is not reached nearby", "TENOFF needs at least $90 before tax.", coupon("33701"))
write(a, "trialOrder", start=day(3), end=day(4))
check("the rehearsal order works with a price by distance", not run("preflight")["preflight"])

# ------------------------------------------------------------------ Orders by staff
oid = book(10, fee=1234, feeName="Delivery", address="1 Any St 33602", zip="33602")
check("the fee staff type counts", order(oid)["fee"] == 1234 and order(oid)["distance"]["n"] == 22, order(oid))
oid = book(10, address="1 Far St 32801", zip="32801", fee=20000, feeName="Delivery")
check("staff can deliver farther than the store does", order(oid)["distance"]["n"] > 40, order(oid))
oid = book(10, address="1 Any St", zip="", crew={"out": v2, "back": v2}, turn={"out": {"day": day(10), "crew": v2, "n": 0}}, distance={"n": 1, "unit": "mi"})
check("a crew, a turn or a distance inside an order is not taken over", not {"crew", "turn", "distance"} & set(order(oid)), order(oid))
owner("status", id=oid, status="Canceled")

# ------------------------------------------------------------------ Giving stops to crews
sql(f"update spaces set plan='Pro' where id='{space}'")
people = {}
for role, tie in [("Clerk", None), ("Viewer", None), ("Manager", None), ("Crew", v1), ("Crew", v2)]:
    name = role + (tie or "")
    who = name.lower() + email
    post(a, "invite", email=who, space=space, role=role, crew=tie)
    if tie:
        t = next(t for t in get(a)["pending"] if t["email"] == who)
        check("an invitation says whose jobs they will see", t["crew"] == tie, t)
    people[name] = new()
    post(people[name], "accept", key=key(who), password=pw)
clerk, viewer, manager, van1, van2 = people.values()
check("a clerk measures from the store's own start", far(clerk, "33602", **{"from": "33602"}) == far(a, "33602") == (200, {"distance": 22}), far(clerk, "33602", **{"from": "33602"}))
for who, one in (("a viewer", viewer), ("a crew", van1)):
    check(f"{who} cannot ask for a distance", far(one, "33602") == (403, {"error": "Your role cannot make this change."}), far(one, "33602"))
refused("an invitation to a crew that is not there", "Choose one of your crews", (lambda r: (r.status_code, r.json()))(a.post(url + "/team", json=dict(op="invite", email="x" + email, space=space, role="Crew", crew="nobody"))))
near = book(5, 6, who=other, address="5 Elm St 33702", zip="33702")
far_ = book(5, 6, address="8 Pine St 33602", zip="33602")
job = lambda oid, leg, crew: {"id": oid, "leg": leg, "crew": crew}
give = lambda s, *jobs, **kw: call(s, "assign", jobs=[job(*j) for j in jobs], **kw)
check("new jobs go to the first crew: nothing is saved on the order", "crew" not in order(near))
check("a clerk gives stops away, on a page that is out of date", give(clerk, (near, "back", v2), (far_, "out", v2), rev=1)[0] == 200 and
      order(near)["crew"] == {"out": None, "back": v2} and order(far_)["crew"] == {"out": v2, "back": None}, order(near))
for s, name in [(viewer, "a viewer"), (van1, "a crew")]:
    refused(f"{name} cannot", "Your role", give(s, (near, "back", v1)))
    refused(f"nor put stops in order: {name}", "Your role", call(s, "sequence", day=day(5), run=v1, stops=[]))
check("a visitor cannot", call(guest, "assign", path, jobs=[job(near, "back", v1)])[0] in (400, 401, 403))
at = lambda: json.dumps([order(near)["crew"], order(far_)["crew"]])
was = at()
pickup = book(5, 6, delivery=False, address="", zip="")
for what, words, jobs in [("an order that is not there", "Order #99999 is not a delivery any more", [(near, "back", v1), (99999, "out", v1)]),
                          ("an order that is picked up", f"Order #{pickup} is not a delivery any more", [(near, "back", v1), (pickup, "out", v1)]),
                          ("a crew that is not there", "That crew was removed", [(near, "back", v1), (far_, "out", "nobody")]),
                          ("a leg that is none", "Refresh and try again", [(near, "back", v1), (far_, "sideways", v1)]),
                          ("nothing", "Refresh and try again", [])]:
    refused(f"no stop is given away with {what} among them", words, give(a, *jobs))
check("and nothing was saved", at() == was, at())
o = order(near)
owner("order", id=near, c=o["c"], start=o["start"], end=o["end"], lines=o["lines"], delivery=True, address="6 Elm St 33702", zip="33702")
check("an order keeps its crews when the office edits it", order(near)["crew"] == {"out": None, "back": v2}, order(near))

# ------------------------------------------------------------------ What one crew sees
seen1, seen2 = staff(van1), staff(van2)
ids = lambda s: {o["id"] for o in s["orders"]}
only1 = book(5, 6, who=other, address="3 Fir St 33702", zip="33702")
only2 = book(5, 6, address="4 Fir St 33702", zip="33702")
give(a, (only2, "out", v2), (only2, "back", v2))
seen1, seen2 = staff(van1), staff(van2)
check("each crew sees orders with a stop of its own", {near, far_, only1} <= ids(seen1) and only2 not in ids(seen1) and {near, far_, only2} <= ids(seen2) and only1 not in ids(seen2), (ids(seen1), ids(seen2)))
check("and is told whose jobs these are", seen1["workspace"]["crew"] == v1 and [c["name"] for c in seen1["settings"]["crews"]] == ["Van 1", "Big van"], seen1["workspace"])
give(a, (far_, "back", v2))  # Pat has no stop of Van 1's left in these days
owner("status", id=crewed, status="Canceled")
seen1 = staff(van1)
pats = {o["id"] for o in staff()["orders"] if o["c"] == person}
check("only the customers of its own orders", {p["id"] for p in seen1["people"]} == {o["c"] for o in seen1["orders"]}, seen1["people"])
stray = {int(k) for k in seen1["route"] if k != "start"} - ids(seen1)
check("the route names no other order, except what a stop waits for", not stray, stray)
# Where the stops are (the drawing of the route): as far as somebody sees the addresses.
spots = lambda s: {int(k): v["at"] for k, v in staff(s)["route"].items() if k != "start" and v.get("at")}
going = {o["id"] for o in staff()["orders"] if o["delivery"] and o["status"] in ("Requested", "Reserved", "Out", "Returned")}
everywhere = spots(a)
check("the office gets the place of every delivery", {near, far_, only1, only2} <= set(everywhere) <= going and everywhere[near] == everywhere[only2] != everywhere[far_], everywhere)
check("which is the middle of the postal code, the same for each address in it", all(len(v) == 2 and v == [round(n, 3) for n in v] for v in everywhere.values()), everywhere)
for name, s in [("a clerk", clerk), ("a viewer", viewer), ("a manager", manager)]:
    check(f"so does {name}", spots(s) == everywhere, spots(s))
for name, s, ours, others in [("Van 1", van1, {near, only1}, {far_, only2}), ("Big van", van2, {near, far_, only2}, {only1})]:
    mine = spots(s)
    check(f"{name} gets the places of its own stops and no other", ours <= set(mine) <= ids(staff(s)) and not others & set(mine) and
          all(everywhere[k] == v for k, v in mine.items()), mine)
numbers = {str(n) for at in [*everywhere.values(), staff()["route"]["start"]] for n in at}
booked = guest.post(url + path, json=dict(op="request", lines=[dict(next(p for p in shop()["products"] if p["name"] == "Arch"), qty=1)], start=day(68), end=day(69),
                                          name="Guest", email="guest@example.com", delivery=True, address="7 Elm St 33702", zip="33702"))
for name, r in [("a guest", guest.get(url + path)), ("whoever just booked a delivery", booked), ("a signed-in customer", visitor.get(url + path)),
                ("the owner's preview", a.get(url + path + "&preview"))]:
    check(f"{name} is not told where anybody is", r.ok and "route" not in r.json() and not [n for n in numbers if n in r.text], (r.status_code, [n for n in numbers if n in r.text]))
r = new().get(url + "/api")
check("nor is somebody who is not signed in", r.status_code == 401 and not [n for n in numbers if n in r.text], r.text)
for op, kw in [("status", dict(status="Out")), ("payment", dict(amount=100, method="Cash"))]:
    refused(f"another crew's order cannot be reached: {op}", "Order unavailable", call(van1, op, id=only2, **kw))
split = book(0, 1, address="2 Bay St 33702", zip="33702")
give(a, (split, "out", v1), (split, "back", v2))
refused("the crew that fetches cannot mark it delivered", "Another crew has this job.", call(van2, "status", id=split, status="Out"))
check("the crew that brings it can", call(van1, "status", id=split, status="Out")[0] == 200 and order(split)["status"] == "Out")
refused("but not count it back in", "Another crew has this job.", call(van1, "status", id=split, status="Returned", missing=[]))
check("that is for the one that fetches it", call(van2, "status", id=split, status="Returned", missing=[])[0] == 200 and order(split)["status"] == "Returned")

# ------------------------------------------------------------------ Two crews and the office at once
now = book(0, 1, address="9 Bay St 33702", zip="33702")
mark = order(now, van1)["mark"]
owner("customer", name="Someone new", email="", phone="")
code, body = call(van1, "payment", id=now, amount=100, method="Cash", rev=1)
check("money still needs the newest page", code == 409 and "Refresh before saving" in body["error"], (code, body))
o = order(now)
owner("order", id=now, c=o["c"], start=o["start"], end=o["end"], lines=[{"id": item("Arch")["id"], "qty": 3}], delivery=True, address=o["address"], zip=o["zip"])
refused("a job the office changed is looked at again first", "The office changed this order. Look at it again.", call(van1, "status", id=now, status="Out", seen=mark, rev=1), (409,))
mark = order(now, van1)["mark"]
owner("customer", name="Someone else", email="", phone="")
check("marking a stop done works while others save", call(van1, "status", id=now, status="Out", seen=mark, rev=1)[0] == 200)

# ------------------------------------------------------------------ An order chosen by hand
run_ = [far_, near, only1]
give(a, (far_, "out", v1), (near, "out", v1))
line = lambda s, stops, **kw: call(s, "sequence", day=day(5), run=v1, stops=[{"id": i, "leg": "out"} for i in stops], **kw)
check("a clerk puts a run in order", line(clerk, run_, rev=1)[0] == 200 and [order(i)["turn"]["out"]["n"] for i in run_] == [0, 1, 2], [order(i).get("turn") for i in run_])
check("the crew gets it", order(far_, van1)["turn"]["out"] == {"day": day(5), "crew": v1, "n": 0}, order(far_, van1))
give(a, (near, "out", v2))
check("a stop that goes to another crew leaves the order behind", "out" not in order(near)["turn"], order(near)["turn"])
line(a, [near, far_])
check("a stop of another crew takes no place in this run", "out" not in order(near)["turn"] and order(far_)["turn"]["out"]["n"] == 0, order(near)["turn"])
check("sending an empty order goes back to the suggested one", line(a, [])[0] == 200 and all("out" not in order(i).get("turn", {}) for i in run_))
refused("a day that is none", "Refresh and try again", call(a, "sequence", day="2026-13-01", run=v1, stops=[]))
refused("the same stop twice", "Refresh and try again", line(a, [far_, far_]))

# ------------------------------------------------------------------ Pieces used twice in a day
last = book(20, 21, qty=50, address="1 A St 33702", zip="33702")
again = book(21, 22, qty=30, who=other, address="2 B St 33702", zip="33702")
give(a, (last, "back", v2))
after = staff(van1)["route"][str(again)]["after"]
check("a crew is told whose collection its delivery waits for, and nothing else of that order", after == [{"id": last, "crew": v2}], after)

# ------------------------------------------------------------------ Changing who sees what
member = lambda s: next(t for t in get(a)["team"] if t["email"] == s + email)
tie = lambda who, status=200, **kw: post(a, "role", space=space, who=member(who)["who"], status=status, **kw)
name1 = "crew" + v1
tie(name1, role="Crew", crew=v2)
check("another crew counts at once, without signing in again", ids(staff(van1)) == ids(staff(van2)))
r = manager.post(url + "/team", json=dict(op="role", space=space, who=member(name1)["who"], role="Crew", crew=v1))
check("only the owner decides that", r.status_code == 403, r.text)
r = a.post(url + "/team", json=dict(op="role", space=space, who=member(name1)["who"], role="Crew", crew="nobody"))
check("a crew that is not the store's is refused", r.status_code == 400 and "Choose one of your crews" in r.text, r.text)
check("the activity log names the crew", sql(f"select count(*) from audit where space='{space}' and action like '%Crew Big van%'") != "0")
setup(crews=json.dumps([crews[0]]))
check("a removed crew's sign-in sees no jobs", staff(van2)["orders"] == [] and staff(van2)["people"] == [], ids(staff(van2)))
check("and no places", spots(van2) == {} and spots(a) != {}, spots(van2))
check("and its stops go to the crew for new jobs", {near, only2} <= ids(staff()) and member("crew" + v2)["crew"] == v2)
tie("crew" + v2, role="Crew", crew="")
check("all jobs again", {near, only2} <= ids(staff(van2)), ids(staff(van2)))
tie("crew" + v2, role="Clerk")
check("another role signs them out", van2.get(url + "/api").status_code == 401)

# ------------------------------------------------------------------ An agreement that is already out
state = json.dumps({"status": "sent", "key": "k"})
sql(f"update spaces set data=jsonb_set(core_load(id,data),'{{orders}}',(select jsonb_agg(case when (o->>'id')::int={near} then o||'{{\"agreement\":{state}}}' else o end) from jsonb_array_elements(core_load(id,data)->'orders') o)) where id='{space}'")
give(a, (near, "out", v1))
check("giving a stop to a crew leaves an agreement as it is", order(near)["agreement"]["status"] == "sent" and not order(near)["agreement"].get("outdated"), order(near)["agreement"])

# ------------------------------------------------------------------ A crew's tap that got lost
lost = book(0, 1, address="5 Bay St 33702", zip="33702")
tie(name1, role="Crew", crew=v1)
mark = order(lost, van1)["mark"]
check("a crew marks a delivery", call(van1, "status", id=lost, status="Out", seen=mark, rev=1)[0] == 200)
refused("tapped again because no answer came, it says so and does not blame the office", f"Order #{lost} is already marked delivered.",
        call(van1, "status", id=lost, status="Out", seen=mark, rev=1), (409,))
mark = order(lost, van1)["mark"]
check("and the collection", call(van1, "status", id=lost, status="Returned", missing=[], seen=mark, rev=1)[0] == 200)
refused("likewise", f"Order #{lost} is already marked collected.", call(van1, "status", id=lost, status="Returned", missing=[], seen=mark, rev=1), (409,))
refused("nor is it delivered once more", f"Order #{lost} is already marked delivered.", call(van1, "status", id=lost, status="Out", seen=mark, rev=1), (409,))

# ------------------------------------------------------------------ The price by distance stops working
setup(areas="[]", miles=miles(), **START)
trouble = lambda s=a: staff(s)["workspace"].get("priceless")
check("nothing to report while it works", not trouble() and not trouble(manager))
config(country="Canada")
check("the owner and managers are told when the store moved to another country", all("is in miles and your country uses kilometers" in (trouble(s) or "") for s in (a, manager)), trouble())
check("others are not", not trouble(clerk) and not trouble(viewer) and "priceless" not in staff(van1)["workspace"], trouble(clerk))
check("a visitor's page learns that it is the store", far(guest, "33602", path) == (200, {"distance": False}), far(guest, "33602", path))
refused("and the customer is not told that their postal code is wrong", "We cannot work out the delivery price right now", ask("33602", n=90))
oid = book(90, address="1 Any St 33602", zip="33602", fee=1234, feeName="Delivery")
check("staff still save an order", order(oid)["fee"] == 1234 and "distance" not in order(oid), order(oid))
config(country="Mexico")
check("a country without a table", "We do not have postal codes for your country yet" in trouble(), trouble())
setup(areas=json.dumps([{"name": "Tampa", "codes": "336", "fee": 9900, "minimum": 0}]), areasOnly="on")
check("no trouble when only the areas have a price", not trouble(), trouble())
config(country="United States")
# The owner takes the price by distance away while a customer whose page could not ask books.
setup(areas="[]", miles="null", deliveryFee=1500)
code, body = ask("33602", feeSeen=None, n=92)
refused("a page that cannot know the new price is not told to press again", "The delivery price changed to $15. Refresh to review before booking.", (code, body))
check("nor is it told a distance", "distance" not in body, body)
setup(areas="[]", miles=miles(), **START)

# ------------------------------------------------------------------ Items that are only delivered
FLAT = dict(areas="[]", miles="null", deliveryFee=1500)
TENT = dict(visible=True, name="Wedding tent", rate=90000, basis="Fixed", stock=4)
AGAIN = "Wedding tent is delivery only. Choose delivery and enter an address."
known = lambda name: next(p for p in shop()["products"] if p["name"] == name)
count = lambda: len(staff()["orders"])


def want(*names, s=guest, op="request", first=100, pages=None, **kw):
    """What the store page sends for these items, picked up unless `kw` says otherwise."""
    return call(s, op, path, **{**dict(lines=[dict((pages or {}).get(n) or known(n), qty=1) for n in names], start=day(first), end=day(first + 1),
                                       name="Guest", email="guest@example.com", delivery=False, address="", zip=""), **kw})


def put(name, **kw):
    """The whole form of an item, as its page sends it."""
    return owner("product", **{**item(name), **kw})


brings = dict(delivery=True, address="7 Elm St", zip="33702")
setup(**FLAT, delivery=False)
refused("a store that does not deliver cannot have an item that is delivery only", "Your store does not deliver. Offer delivery in Settings first, then make this item delivery only.",
        call(a, "product", **TENT, deliveryOnly=True))
owner("product", **TENT)
setup(**FLAT)
check("an item can be picked up until the owner says otherwise", item("Wedding tent")["deliveryOnly"] is False and want("Wedding tent")[0] == 200)
early = max(o["id"] for o in staff()["orders"])
opened = {"Wedding tent": known("Wedding tent")}
put("Wedding tent", deliveryOnly=True)
before = {k: v for k, v in item("Wedding tent").items() if k != "deliveryOnly"}
owner("product", **{**before, "description": "White, with lights"})
check("the form of a page from before leaves it as it is", item("Wedding tent")["deliveryOnly"] is True and item("Wedding tent")["description"] == "White, with lights", item("Wedding tent"))
check("the store page is told", known("Wedding tent")["deliveryOnly"] is True and not known("Arch")["deliveryOnly"])
n = count()
code, body = want("Wedding tent")
refused("nobody books it to pick it up", AGAIN, (code, body))
check("and the page is asked to load the store again", body.get("deliver") is True, body)
refused("nor with other items", AGAIN, want("Arch", "Wedding tent"))
refused("nor from a page that was open before the rule", AGAIN, want("Wedding tent", pages=opened))
code, body = want("Wedding tent", "Arch", pages=opened, feeSeen=1500, **brings)
o = order(body.get("receipt"))
check("which goes on as a delivery, at the price of one", code == 200 and o["delivery"] is True and o["fee"] == 1500 and count() == n + 1, (code, body.get("error")))
refused("nor without an address", "Enter a delivery address.", want("Wedding tent", delivery=True))
check("the rest of the store can still be picked up", want("Arch")[0] == 200)
setup(**FLAT, quotes="Beside")
refused("a request for a quote has to be for a delivery too", AGAIN, want("Wedding tent", quote=True))
check("and is taken as one", want("Wedding tent", quote=True, first=102, **brings)[0] == 200)
refused("nor can it be held without", AGAIN, want("Wedding tent", s=visitor, op="cartHold", first=104))
code, _ = want("Wedding tent", s=visitor, op="cartHold", first=104, chose=False, **brings)
held = get(visitor, path)["hold"]
check("a hold is a delivery, and keeps that the customer had not chosen it", code == 200 and held["delivery"] is True and held["chose"] is False, held)
want("Wedding tent", s=visitor, op="dropHold")
refused("nor can a coupon be tried", AGAIN, want("Wedding tent", op="estimate", code="TENOFF"))
put("Wedding tent", visible=False)
refused("an item that is not in the store is not named", "Item unavailable.", want("Arch", lines=[{"id": item("Wedding tent")["id"], "qty": 1}]))
put("Wedding tent", visible=True)

setup(areas=json.dumps([{"name": "Tampa", "codes": "336", "fee": 9900, "minimum": 0}]), areasOnly="on", miles="null", quotes="Beside")
far_off = dict(brings, zip="90210")
refused("outside the areas it cannot be had at all", "Sorry, we do not deliver to 90210. Wedding tent is delivery only, so you cannot book it there.", want("Wedding tent", "Arch", **far_off))
code, body = want("Arch", **far_off)
check("which is not said of the other items", body.get("error") == "Sorry, we do not deliver to 90210.", body.get("error"))
code, body = want("Wedding tent", quote=True, first=106, **far_off)
check("a quote for there can be asked for", code == 200 and order(body["receipt"])["askDelivery"] == "Sorry, we do not deliver to 90210.", (code, body.get("error")))
setup(areas="[]", miles=miles(), **START)
refused("too far away is the same", "Wedding tent is delivery only, so you cannot book it there.", want("Wedding tent", **dict(brings, zip="32801")))
refused("a postal code nobody knows is not", "Check it, or contact us for a delivery price.", want("Wedding tent", **dict(brings, zip="33999")))

setup(**FLAT)
for name in ("Stage", "Dance floor", "Generator", "Bar"):
    owner("product", **{**TENT, "name": name, "visible": name != "Bar", "deliveryOnly": True})
refused("delivery cannot be switched off under them", "Wedding tent, Stage, Dance floor and 2 more are delivery only. Turn that off for them first, or keep offering delivery.", settings(**FLAT, delivery=False))
check("and is still on", saved()["delivery"] is True)
for name in ("Stage", "Dance floor", "Generator", "Bar"):
    put(name, deliveryOnly=False)
refused("nor under one", "Wedding tent is delivery only. Turn that off for it first,", settings(**FLAT, delivery=False))
check("a store that delivers everything keeps them", setup(**FLAT, delivery=False, deliveryOnly="on")["delivery"] is True and item("Wedding tent")["deliveryOnly"] is True)
code, body = want("Arch")
check("and tells a page from before to look again too", body.get("deliver") is True and "Every booking here is delivered." in body["error"], body)
setup(**FLAT)
sql(f"update spaces set data=jsonb_set(core_load(id,data),'{{settings,delivery}}','false') where id='{space}'")
for how in ({}, brings):
    refused("whatever the settings say, it is not booked where nothing is delivered", "Wedding tent is delivery only, and this store does not deliver now.", want("Wedding tent", **how))
put("Wedding tent", note="saved again")
check("where its page can still be saved", item("Wedding tent")["deliveryOnly"] is True)
setup(**FLAT)

# Staff decide for themselves, and what was booked before goes on.
check("a pickup that was booked before the rule is accepted", call(a, "status", id=early, status="Reserved")[0] == 200)
o = order(early)
code, body = call(a, "order", **{**o, "note": "Gate code 4"})
check("changed", code == 200 and order(early)["note"] == "Gate code 4" and order(early)["delivery"] is False, body.get("error"))
body = owner("order", c=person, start=day(0), end=day(1), delivery=False, lines=[{"id": item("Wedding tent")["id"], "qty": 1}])
oid = max(o["id"] for o in body["orders"])
check("staff can save a pickup, for a contractor who fetches the tent", order(oid)["delivery"] is False and order(oid)["lines"][0]["name"] == "Wedding tent", order(oid))
codes = [call(a, *v)[0] if isinstance(v, tuple) else call(a, **v)[0] for v in (dict(op="status", id=oid, status="Out"), dict(op="extend", id=oid, end=day(3), toTime=""), dict(op="status", id=oid, status="Returned"))]
check("hand it over, extend it and take it back", codes == [200] * 3 and order(oid)["end"] == day(3) and order(oid)["status"] == "Returned", (codes, order(oid)["status"], order(oid)["end"]))

# Files of items, variations and the rehearsal.
row = lambda **kw: {**dict(name="Truss", category="Tents", stock=2, rate=5000, barcode=""), **kw}
owner("import", kind="product", rows=[row(), row(name="Marquee", deliveryOnly=True), row(name="Bench", deliveryOnly=False)])
check("a file can say which items are delivery only, and one from before need not", [item(n)["deliveryOnly"] for n in ("Truss", "Marquee", "Bench")] == [False, True, False])
put("Marquee", deliveryOnly=False)
put("Wedding tent", deliveryOnly=False)
setup(**FLAT, delivery=False)
refused("a store that does not deliver is told which row says so", "Row 3 · Your store does not deliver.", call(a, "import", kind="product", rows=[row(name="One"), row(name="Two", deliveryOnly=True)]))
check("and gets none of the file", not any(p["name"] == "One" for p in staff()["products"]))
setup(**FLAT)
put("Wedding tent", deliveryOnly=True)
code, body = call(a, "product", **{**TENT, "name": "Sail"}, deliveryOnly=True, variants=[{"label": "Small", "price": "", "stock": 1}, {"label": "Large", "price": "", "stock": 1}])
sails = [p for p in staff()["products"] if p["name"].startswith("Sail")]
check("the variations of an item are delivered like it", code == 200 and len(sails) > 1 and all(p["deliveryOnly"] for p in sails), (code, body.get("error"), sails))
shown = [p["name"] for p in staff()["products"] if p["visible"] and p["name"] != "Wedding tent"]
for name in shown:
    put(name, visible=False)
code, body = call(a, "trialOrder", start=day(3), end=day(4))
check("the rehearsal of a store with only such items is a delivery", code == 200 and body["test"]["item"] == "Wedding tent" and ["Delivery", 1500] in body["test"]["parts"], (code, body.get("error"), body.get("test")))
for name in shown:
    put(name, visible=True)
setup(areas="[]", miles=miles(), **START)

# ------------------------------------------------------------------ Another store, and a store that is closed
rival, mine = new(), space
post(rival, "signup", email="rival" + email, name="Rival", slug="rival" + prefix)
post(rival, "accept", key=key("rival" + email), password=pw)
r = rival.get(url + "/api").json()
theirs = lambda op, **kw: (lambda q: (q.status_code, q.json()))(rival.post(url + "/api", json={"op": op, "workspace": r["workspace"]["space"], "rev": r["rev"], **kw}))
was = at()
refused("another store cannot give this one's stops away", "is not a delivery any more", theirs("assign", jobs=[job(near, "out", v1)]))
refused("nor by naming it", "Workspace changed", theirs("assign", jobs=[job(near, "out", v1)], workspace=mine), (409,))
refused("nor put its run in order", "That crew was removed", theirs("sequence", day=day(5), run=v1, stops=[{"id": near, "leg": "out"}]))
check("a run of its own leaves this one alone", theirs("sequence", day=day(5), run=None, stops=[{"id": near, "leg": "out"}])[0] == 200 and at() == was, at())
q = rival.post(url + "/team", json=dict(op="invite", email="spy" + email, space=r["workspace"]["space"], role="Crew", crew=v1))
check("nor invite somebody to its crews", q.status_code == 400 and "Choose one of your crews" in q.text, q.text)
sql(f"update spaces set suspended=true where id='{mine}'")
shut = [s.post(url + "/api", json=dict(op=op, workspace=mine, zip="33602", jobs=[job(near, "out", v1)])).status_code for s in (a, van1) for op in ("distance", "assign")]
check("a suspended store answers nobody", far(guest, "33602", path)[0] == 404 and shut == [403, 403, 401, 401], (far(guest, "33602", path), shut))
sql(f"update spaces set suspended=false,state='trialing',trial=now()-interval '1 day' where id='{mine}'")
check("after the trial the store is offline and nothing is saved", far(guest, "33602", path)[0] == 404 and give(a, (near, "out", v1))[0] == 402 and
      line(a, [near])[0] == 402 and at() == was, (far(guest, "33602", path), at()))
sql(f"update spaces set state='active' where id='{mine}'")

passed = sum(results)
print(f"{passed}/{len(results)} crew, route and distance checks passed")
sys.exit(0 if passed == len(results) else 1)
