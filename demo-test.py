"""npm run demo, from the command to what is in the store after it: a business with photos and
half a year of bookings, looked at as its owner, a crew, a customer and a visitor. Runs with the
core suite (verify.sh) and makes two businesses, which stay in the test database."""
import json, re, time
from zoneinfo import ZoneInfo

exec(open("qa_helpers.py").read().split("a=new();")[0])
began, results = time.time(), []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:600]))


mark = uuid.uuid4().hex[:7]
name, slug, pw = "Sunny Day " + mark, "sunny-day-" + mark, "party-demo-" + mark
demo = json.load(open("package.json"))["scripts"]["demo"].split()


def make(*args, **env):
    env = {**os.environ, "RELAY_DEMO_PASSWORD": pw, **env}
    env = {k: v for k, v in env.items() if v is not None}
    r = subprocess.run([*demo, *args], env=env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
    return r.returncode, r.stdout.strip()


stores = lambda: int(sql("select count(*) from spaces"))
one_line = lambda text: "\n" not in text and len(text) < 220

# ---- What it does not do
had = stores()
code, said = make(name, RELAY_LOCAL=None)
check("Without RELAY_LOCAL it refuses", code == 1 and "only runs with Relay on this computer" in said and one_line(said), said)
code, said = make(name, RELAY_ORIGIN="https://relay.example.com")
check("It refuses for a Relay that is not on this computer", code == 1 and "only runs with Relay on this computer" in said, said)
code, said = make(name, RESEND_API_KEY="re_example")
check("With real email switched on it refuses", code == 1 and "RESEND_API_KEY" in said and one_line(said), said)
code, said = make()
check("Without a name it says how to give one", code == 1 and "Give the business a name" in said, said)
for odd, why in (("!!! ???", "three letters or digits"), ("Party " * 20, "at most 100"), ("Sunny --mail", "Only --email")):
    code, said = make(*(odd.split() if "--" in odd else [odd]))
    check(f"“{odd[:12]}” is refused in a sentence", code == 1 and why in said and one_line(said), said)
code, said = make(name, RELAY_DEMO_PASSWORD="short")
check("A short password is refused", code == 1 and "12 to 128" in said, said)
code, said = make(name, RELAY_ORIGIN="http://127.0.0.1:9")
check("When Relay is not running it says how to start it", code == 1 and "launch.command" in said, said)
check("None of that made a business", stores() == had)

# ---- What it says
code, said = make(name)
assert code == 0, said
email = f"owner@{slug}.example"
check("It says where to sign in, with which email, and where the store is", all(v in said for v in (url, email, f"/store?shop={slug}")), said)
check("A password that was given is not printed", pw not in said, said)
check("It tells the owner that the rental terms are an example", "not legal advice" in said, said)

# ---- As the owner
a = new()
post(a, "login", email=email, password=pw)
d = get(a, "/api")
space, today = d["workspace"]["space"], str(datetime.datetime.now(ZoneInfo("America/New_York")).date())
days = lambda n, day=today: str(datetime.date.fromisoformat(day) + datetime.timedelta(days=n))
orders, items = d["orders"], {p["id"]: p for p in d["products"]}
state = lambda *names: [o for o in orders if o["status"] in names]
shown = [p for p in d["products"] if p["visible"]]
check("About 20 items or more are in the store", len(shown) >= 20, len(shown))
check("Items are priced by the day, by the hour, once, by the foot and in steps",
      {"Daily", "Hourly", "Fixed", "Tiered"} <= {p["basis"] for p in shown} and any(p["unit"] == "foot" for p in shown))
check("Some things stay with the customer", any(p["keep"] for p in shown))
check("Each has a line of short facts of its own, which its description does not just repeat",
      len({p["brief"] for p in items.values()}) == len(items) and all(20 < len(p["brief"]) <= 80 and p["brief"] not in p["description"] for p in items.values()), [p["brief"] for p in items.values()])
headings = d["settings"]["sections"]["order"]
check("They stand under a few headings with short names, in an order that has all of them",
      len(headings) <= 7 and {p["category"] for p in items.values()} == set(headings) and all(len(v) <= 20 for v in headings) and not d["settings"]["sections"]["hide"], headings)
check("First what a party is planned around, and no heading over a single thing",
      headings[0] == "Inflatables" and min(sum(p["category"] == v for p in shown) for v in headings if v != "Staff") > 1, headings)
only = {p["id"]: p["name"] for p in shown if p["deliveryOnly"]}
check("What only a crew can bring is delivery only: the tents, the big inflatables and the garland. The rest is not",
      sorted(re.search(r"tent|slide|garland", v, re.I)[0].lower() for v in only.values()) == ["garland", "slide", "slide", "tent", "tent"] and
      not [p["name"] for p in shown if p["id"] not in only and re.search(r"tent|slide|garland", p["name"], re.I)], only)
check("The store says so in its welcome", all(v in d["settings"]["message"] for v in ("pick up", "tents", "big inflatables", "balloon garlands")), d["settings"]["message"])
check("Nobody picks up what is delivery only, and some pick up other things",
      len([o for o in orders if not o["delivery"]]) >= 3 and not [o["id"] for o in orders if not o["delivery"] and {l["id"] for l in o["lines"]} & set(only)])
check("About 15 customers or more, one with a discount and one without tax",
      len(d["people"]) >= 15 and any(p["discount"] for p in d["people"]) and any(p.get("customerTax") == 0 for p in d["people"]))
check("Every address is one where no email arrives", all(re.search(r"@example\.com$", p["email"]) for p in d["people"]))
check("Every phone number is one that is kept free", all(re.search(r"\) 555-01\d\d$", p["phone"]) for p in d["people"]), [p["phone"] for p in d["people"]])
check("Nobody is there twice", len({p["email"] for p in d["people"]}) == len(d["people"]))
past = [o for o in state("Returned", "Archived") if o["end"] < today]
check("Finished bookings go back about six months", len(past) >= 15 and min(o["start"] for o in past) < days(-170), len(past))
check("All of them went out and came back by status", all([h["status"] for h in o["handoffs"]] == ["Out", "Returned"] for o in past))
moment = lambda h: datetime.datetime.fromisoformat(h["at"].replace("Z", "+00:00")).astimezone(ZoneInfo(d["workspace"].get("zone") or "America/New_York")).strftime("%Y-%m-%dT%H:%M")
handed = [(o, h, moment(h)) for o in orders for h in o.get("handoffs", [])]
check("They were handed over just before they began and were back in time", len(handed) > 30 and not any(h.get("late") for _, h, _ in handed) and
      all(at[:10] == o["start"] and at[11:] < o["fromTime"] if h["status"] == "Out" else at[:10] == o["end"] < today and at[11:] <= o["toTime"] for o, h, at in handed), [(o["id"], o["start"], o["end"], at) for o, _, at in handed])
check("Bookings go on for two months", max(o["start"] for o in state("Reserved")) > days(50))
check("Something is out now and due back today", [o["end"] for o in state("Out")] == [today] * 2, [o["end"] for o in state("Out")])
check("A booking request, a quote request and a sent quote wait for the owner",
      len(state("Requested")) == 1 and [bool(o.get("asked")) for o in sorted(state("Draft"), key=lambda o: o["id"])] == [False, True] and
      [o["quote"]["status"] for o in state("Draft") if o.get("quote")] == ["sent"])
hold = sql(f"select prefs->>'hours' from spaces where id='{space}'")
check("The request waits for a month", hold == "720", hold)
rows = [(o, *words.split(" | ")[0].split(" · ")) for o, words in attention(a, None)]
asking = [(o, f"#{o}", what) for o, _, what in rows if what.endswith("request")]
check("Needs attention has the booking request and the quote request",
      asking == [(o["id"], f"#{o['id']}", what) for what, o in [("Booking request", o) for o in state("Requested")] +
          [("Quote request", o) for o in state("Draft") if o.get("asked")]], rows)
# In the evening of its last day a rental that is out is late. That is so, whenever this runs.
rest, by_id = [r for r in rows if not r[2].endswith("request")], {o["id"]: o for o in orders}
check("and besides them only bookings that are not paid in full, and what was due back earlier today",
      all((what == "Balance due" and by_id[o]["status"] in ("Reserved", "Out", "Returned")) or (what == "Late return" and by_id[o]["status"] == "Out" and by_id[o]["end"] == today) for o, _, what in rest), rows)
check("A canceled booking became a rain check, which paid for another one",
      len(state("Canceled")) == 2 and any(o.get("raincheck") for o in state("Canceled")) and
      any(p["method"].startswith("Rain check from #") for o in orders for p in o["payments"]))
check("There are a coupon, a charge for damage and missing pieces among them",
      any(o["code"] for o in past) and any(l.get("after") for o in past for l in o["extras"]) and any(o.get("missing") for o in past))
check("Money comes in as cash, as checks and by bank transfer", {"Cash", "Check", "Bank transfer"} <= {p["method"] for o in orders for p in o["payments"]})
check("Nothing is short of stock, and nobody got more than there is",
      all(sum(l["qty"] for o in state("Reserved", "Out", "Requested") if o["start"] <= day <= o["end"] for l in o["lines"] if l["id"] == i and not l["keep"]) <= p["stock"]
          for i, p in items.items() if not p["service"] and not p["keep"] for day in {o["start"] for o in orders}))
check("The invoices are final", len(d["documents"]) >= 2 and all(v["final"] for v in d["documents"]))
quiet = [n for n in range(7) if n not in d["settings"]["week"]]
weekday = lambda day: (datetime.date.fromisoformat(day).weekday() + 1) % 7
check("It is closed on one day of the week, and no booking starts or ends on it",
      len(quiet) == 1 and not [o["id"] for o in orders if weekday(o["start"]) in quiet or weekday(o["end"]) in quiet], quiet)

# ---- The days of the crews
stops = {(o["id"], leg): o for o in orders if o["delivery"] and o["status"] in ("Reserved", "Out")
         for leg, key in (("out", "start"), ("back", "end")) if o[key] == today and not (leg == "out" and o["status"] == "Out")}
crews = {c["name"]: c["id"] for c in d["settings"]["crews"]}
first = next(c["id"] for c in d["settings"]["crews"] if c.get("first"))
whose = lambda o, leg: (o.get("crew") or {}).get(leg) or first
check("Both crews bring and fetch something today",
      len(crews) == 2 and {(whose(o, leg), leg) for (_, leg), o in stops.items()} == {(c, leg) for c in crews.values() for leg in ("out", "back")}, list(stops))
check("Every delivery has an address with a real postal code",
      all(re.search(r", GA 30\d{3}$", o["address"]) and o["zip"] == o["address"][-5:] and o["distance"]["n"] >= 0 for o in orders if o["delivery"]))
fee = {o["area"]: o["fee"] for o in orders if o["delivery"]}
check("A delivery costs what its area costs, or what the miles cost",
      all(fee[v["name"]] == v["fee"] for v in d["settings"]["areas"]) and fee[""] == 7500 + 300 * max(0, next(o for o in orders if o["delivery"] and not o["area"])["distance"]["n"] - 15), fee)
driver = new()
post(driver, "login", email=f"crew@{slug}.example", password=pw)
raw = driver.get(url + "/api").text
jobs = json.loads(raw)["orders"]
check("The crew's sign-in sees the jobs of its own van and no others",
      {o["id"] for o in jobs} >= {i for (i, leg), o in stops.items() if whose(o, leg) == crews["Blue van"]} and
      all(crews["Blue van"] in (whose(o, "out"), whose(o, "back")) for o in jobs), [o["id"] for o in jobs])
check("It reads no prices and no payments", not re.search(r'"(rate|paid|payments|fee|discount|deposit)":', raw))

# ---- The reports, added up by the app's own code
sums = json.loads(subprocess.run(
    ["node", "--disable-warning=MODULE_TYPELESS_PACKAGE_JSON", "--input-type=module", "-e", """
import { readFileSync } from "node:fs";
import { total } from "./app/lib.js";
import { byCustomer, counted, moneyByDay, newAndRepeat, taxReport } from "./app/figures.js";
const d = JSON.parse(readFileSync(0)), add = (list) => list.reduce((n, v) => n + v, 0), tax = taxReport(d);
const { taxable, untaxed, tax: charged } = tax.all;
console.log(JSON.stringify({
  billed: add(d.orders.filter(counted).map(total)), paid: add(d.orders.map((o) => o.paid)),
  taxed: taxable + untaxed + charged + tax.outside.missing + tax.outside.deposits,
  money: add([...moneyByDay(d).values()]), days: [...moneyByDay(d).keys()],
  people: add(byCustomer(d).map((r) => r.revenue)), revenue: newAndRepeat(d).all.revenue, again: newAndRepeat(d).again.bookings,
  over: d.orders.filter((o) => counted(o) && o.paid > total(o)).length,
  due: d.orders.filter((o) => counted(o) && o.start > d.today && o.paid < total(o)).length,
  open: d.orders.filter((o) => ["Archived"].includes(o.status) && o.paid !== total(o)).length,
}));"""], input=json.dumps({**d, "today": today}), capture_output=True, text=True, check=True).stdout)
check("The sales tax report comes to what the bookings cost", sums["taxed"] == sums["billed"] > 1_000_000, sums)
check("The money of each day, of each customer and of new and repeat ones is what was paid", sums["money"] == sums["people"] == sums["revenue"] == sums["paid"] > 1_000_000, sums)
check("Finished bookings are paid, nobody paid too much, and some of the next ones have a balance", sums["open"] == sums["over"] == 0 < sums["due"], sums)
check("Many customers came back", sums["again"] >= 8, sums)
check("Money came in all through the half year, for each booking from the day it was made", len({day[:7] for day in sums["days"]}) >= 6 and max(sums["days"]) <= today and
      not [o["id"] for o in orders for p in o["payments"] if not o["created"] <= p["date"] <= today], sums["days"])
typed = [(o, p) for o in orders for p in o["payments"] if p["method"] in ("Cash", "Check", "Bank transfer")]
said = sql(f"select action from audit where space='{space}' and (action like 'payment #%' or action like 'deposit #%')").split("\n")
dated = lambda day: f" dated {datetime.date.fromisoformat(day):%b} {int(day[8:])}, {day[:4]}" if day < today else ""
check("Staff chose the day of each payment and deposit in Relay, and the activity log has it",
      len(typed) >= 30 and all(p.get("entered", p["date"]) == today for _, p in typed) and
      sorted(re.sub(r": .*?(?= dated |$)", "", v) for v in said) ==
      sorted([f"payment #{o['id']}{dated(p['date'])}" for o, p in typed] + [f"deposit #{o['id']}{dated(o['holding']['date'])}" for o in orders if o.get("holding")]), said)
check("The numbers of the bookings go up with the days they were made on", [o["created"] for o in sorted(orders, key=lambda o: o["id"])] == sorted(o["created"] for o in orders))
rained = next(o for o in state("Canceled") if o.get("raincheck"))
check("The rain check is from the day of the storm and good for a year", rained["canceledOn"] == rained["start"] and rained["raincheck"] == str(int(rained["start"][:4]) + 1) + rained["start"][4:], rained)
check("An invoice is from the day of its last payment, and lists the same payments as the booking",
      all(v["created"] == v["order"]["payments"][-1]["date"] and v["order"]["payments"] == next(o for o in orders if o["id"] == v["order"]["id"])["payments"] for v in d["documents"]))

# ---- As a visitor
guest, path = new(), "/api?shop&store=" + slug
r = guest.get(url + path)
shop = r.json()
photos = [p["id"] for v in shop["products"] for p in v["photos"]]
check("Visitors see the items, each with a photo that is described", len(shop["products"]) == len(shown) and all(v["photos"] and v["photos"][0]["alt"] for v in shop["products"]))
bad = [i for i in set(photos) for small in ("", "&s=1") if not (lambda r: r.ok and r.headers["Content-Type"].startswith("image/"))(guest.get(f"{url}/files?id={i}{small}"))]
check("Every photo opens for them, large and small", photos and not bad, bad)
check("The store page and its policies open", guest.get(f"{url}/store?shop={slug}").ok and "Your booking" in guest.get(f"{url}/policies?store={slug}").text)
site = shop["settings"]["siteDesign"]
check("It has a look of its own: a theme, a headline with a small line above it, a photo, and a mark as logo and icon that all open",
      site["theme"] == "Party" and site["heading"] and site["eyebrow"] and
      all(guest.get(f"{url}/files?id={site[k]}").headers["Content-Type"].startswith("image/") for k in ("cover", "logo", "icon")), site)
check("Nothing on the store makes a promise the owner did not make, or talks about an example",
      not re.search(r"licensed|insured|award|review|rating|stars|testimonial|legal advice|\bdemo\b|\bexample\b(?!\.com)", re.sub(r"owner@[\w.-]+", "", json.dumps([shop["settings"], shop["products"]])), re.I),
      re.findall(r".{30}(?:licensed|insured|award|review|rating|stars|testimonial|legal advice|demo|example).{30}", json.dumps([shop["settings"], shop["products"]]), re.I))
check("It joined people to the email list", int(sql(f"select count(*) from contacts where space='{space}' and unsubscribed is null and consent is not null")) >= 3)


def booking(s, lines, start, who="party@example.com", **more):
    """What the store page sends for these items, with every question answered."""
    shop = get(s, path)
    held = {l["id"] for l in lines}
    lines = [{**next(p for p in shop["products"] if p["id"] == l["id"]), **l} for l in lines]
    answers, charges = [], 0
    for q in shop["settings"]["questions"]:
        if q["when"] == "Delivery" or (q["when"] == "Items" and not held & set(q["items"])) or q["kind"] == "Photo":
            continue
        pick = q["options"][0]["id"] if q["options"] else {"Yes or no": "Yes", "Number": "40"}.get(q["kind"], "White")
        answers.append({"q": q["id"], "value": pick})
        if q["charge"] and pick == "Yes":
            charges += q["charge"]["amount"] * (sum(l["qty"] for l in lines if l["id"] in q["items"]) if q["charge"]["each"] else 1)
    r = s.post(url + path, json={"op": "request", "lines": lines, "start": start, "end": start, "timed": True, "fromTime": "10:00", "toTime": "16:00",
                                 "name": "Party Guest", "email": who, "phone": "(404) 555-0100", "delivery": False, "address": "", "answers": answers,
                                 "charges": charges, "accepted": True, **more})
    return r.status_code, r.json()


free = next(days(n) for n in range(75, 80) if weekday(days(n)) not in quiet)
kits = {k["name"]: k for k in shop["kits"]}
check("Two or three bundles hold a count of each item", 2 <= len(kits) <= 3 and all(max(k["counts"].values()) > 1 or len(k["ids"]) > 1 for k in kits.values()), kits)
check("Each bundle is offered with an item", {i for p in shop["products"] for i in p["relatedKits"]} >= {k["id"] for k in kits.values()}, kits)
for k in kits.values():
    code, body = booking(guest, [{"id": i, "qty": k["counts"][str(i)]} for i in k["ids"]], free)
    check(f"“{k['name']}” can be booked", code == 200 and body.get("receipt"), body)

# ---- Nobody gets what is out or booked
wedding = next(p for p in shown if p["name"].startswith("Wedding tent"))
taken = next(o for o in state("Reserved") if o["start"] > days(7) and any(l["id"] == wedding["id"] for l in o["lines"]))
code, body = booking(guest, [{"id": wedding["id"], "qty": 1}], free)
check("The wedding tent is delivery only, and nobody can book it to pick it up", wedding["stock"] == 1 and wedding["deliveryOnly"] and code == 400 and body["error"].endswith("is delivery only. Choose delivery and enter an address."), body)
brought = {"delivery": True, "address": "12 Oak Avenue, Atlanta, GA 30309", "zip": "30309"}
code, body = booking(guest, [{"id": wedding["id"], "qty": 1}], taken["start"], **brought)
check("A visitor cannot book what somebody else has that day", code == 400 and "unavailable" in body["error"], body)
code, body = booking(guest, [{"id": wedding["id"], "qty": 1}], free, **brought)
check("On a free day it can be booked", code == 200, body)
away = state("Out")[0]["lines"][0]
now = get(a, "/api")
r = a.post(url + "/api", json={"op": "order", "workspace": space, "rev": now["rev"], "c": d["people"][0]["id"], "start": today, "end": days(1),
                               "lines": [{"id": away["id"], "qty": items[away["id"]]["stock"]}]})
check("The owner cannot promise today what is out", r.status_code == 400 and items[away["id"]]["name"] in r.json()["error"], r.text[:300])

# ---- As a customer
maria = new()
r = maria.post(url + path, json={"op": "signin", "email": "maria.delgado@example.com", "password": pw})
mine = get(maria, path)["profile"]
person = next(p for p in d["people"] if p["email"] == "maria.delgado@example.com")
check("A customer signs in with the same password and sees all of her bookings and no other",
      r.ok and mine["name"] == person["name"] and sorted(o["id"] for o in mine["orders"]) == sorted(o["id"] for o in orders if o["c"] == person["id"]) and len(mine["orders"]) >= 3, mine)
check("Three customers have an account with a confirmed address", sql(f"select count(*) from clients where space='{space}' and enabled=1 and proven") == "3")
told = sql(f"select recipient||' '||subject from jobs where space='{space}' and recipient like '%@example.com'").split("\n")
gone = {p["email"] for p in d["people"]} - {p["email"] for p in d["people"] for o in orders if o["c"] == p["id"] and o["end"] >= today}
check("The emails to customers are about what is out or still to come, not about bookings from before",
      gone and not [v for v in told if v.split(" ")[0] in gone] and
      sum(" Booking confirmed: " in v for v in told) == len(state("Reserved", "Out")) and
      sum(" Invoice #" in v for v in told) == sum(v["order"]["end"] >= today for v in d["documents"]) == 1, (gone, told))
letters = [v for v in told if " Payment received: " in v]
check("An email about a payment from before today names its day",
      sorted(v.partition(" on ")[2] for v in letters) == sorted(f"{datetime.date.fromisoformat(p['date']):%B} {int(p['date'][8:])}, {p['date'][:4]}" if p["date"] < today else ""
          for o, p in typed if o["end"] >= today), letters)

# ---- Again
was, waiting = get(a, "/api"), sql("select count(*) from jobs")
code, said = make(name)
check("A second time with the same name it says so in a sentence", code == 1 and slug in said and "taken" in said and one_line(said.split("\n")[-1]), said)
check("And it changes nothing", get(a, "/api") == was and sql("select count(*) from jobs") == waiting and stores() == had + 1)
code, said = make("Sunny Night " + mark, "--email", email)
check("An address that has a sign-in already is refused", code == 1 and "already has a sign-in" in said and stores() == had + 1, said)
code, said = make("Sünny Night " + mark, "--email", f"night-{mark}@example.com")
assert code == 0 and f"/store?shop=sunny-night-{mark}" in said, said
b = new()
post(b, "login", email=f"night-{mark}@example.com", password=pw)


def plain(d):
    """A store without what is new each time: the marks and keys Relay makes up."""
    known = {c["id"]: c["name"] for c in d["settings"]["crews"]}
    return [
        [{k: p[k] for k in ("id", "name", "rate", "plan", "stock", "brief", "category", "description", "visible", "related", "relatedKits")} for p in d["products"]],
        [{k: p[k] for k in ("id", "name", "email", "phone", "address", "discount")} for p in d["people"]],
        [{**{k: o.get(k) for k in ("id", "c", "start", "end", "fromTime", "toTime", "status", "lines", "paid", "fee", "tax", "discount", "deposit", "note", "address", "payments", "created", "handoffs", "counted", "canceledOn", "raincheck")},
          "crew": {k: known.get(v) for k, v in (o.get("crew") or {}).items()}, "answers": [x["text"] for x in o["answers"]]} for o in d["orders"]],
    ]


check("Another name gives the same store", plain(get(b, "/api")) == plain(d))

# ---- Getting rid of it
subprocess.run(["psql", "-Xq", "-d", "relaycoretest", "-v", f"store=sunny-night-{mark}", "-f", "demo/remove.sql"], check=True, stdout=subprocess.DEVNULL)
check("demo/remove.sql takes away that business and its sign-ins, and leaves the other alone",
      stores() == had + 1 and b.get(url + "/api").status_code == 401 and sql(f"select count(*) from staff where email like '%night-{mark}%'") == "0" and
      sql(f"select count(*) from orders where space not in (select id from spaces)") == "0" and get(a, "/api") == was)

print(f"{sum(results)} of {len(results)} checks passed in {round(time.time() - began)} seconds")
assert all(results)
