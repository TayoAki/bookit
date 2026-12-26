"""Checkout questions with charges and photos, quote requests, and the limit on jobs a day,
through the running app. Runs with the core suite (verify.sh). The rules and the arithmetic
are in checkout-rules-test.mjs, quotes signed through SignuDoc in agreement-test.py."""
import concurrent.futures, hashlib, json, shutil, sys, tempfile
from zoneinfo import ZoneInfo

exec(open("publishing.py").read().split("if __name__")[0])
results = []
folder = tempfile.mkdtemp()
subprocess.run(["node", "files-fixtures.mjs", folder], check=True)


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:700]))


def call(s, op, where="/api", ip=None, **kw):
    if where == "/api":
        kw = {"workspace": space, "rev": get(s, "/api")["rev"], **kw}
    r = s.post(url + where, json={"op": op, **kw}, headers={"X-Forwarded-For": ip} if ip else {})
    return r.status_code, r.json()


def owner(op, **kw):
    code, body = call(a, op, **kw)
    assert code == 200, (op, code, body)
    return body


def refused(what, words, answer, codes=(400,)):
    code, body = answer
    check(what, code in codes and words in body.get("error", ""), (code, body.get("error", list(body))))


# What the settings form sent before there were questions, quotes and a limit.
FORM = dict(name="Checkout Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=1000, tax=0, email=email, accounts="Optional",
            registration=True, delivery=True, policy="Product deposits", **{"day" + str(i): True for i in range(7)})


def settings(**kw):
    return owner("settings", **{**FORM, "quotes": "Off", "limit": "null", **kw})


def patch(path, value):
    """Puts something straight into the store's document, as older versions left it there."""
    sql(f"update spaces set data=jsonb_set(core_load(id,data),'{path}',$v${json.dumps(value)}$v$) where id='{space}'")


def patch_order(oid, **kw):
    at = next(i for i, o in enumerate(staff()["orders"]) if o["id"] == oid)
    for k, v in kw.items():
        patch("{orders," + str(at) + "," + k + "}", v)


def total(o):
    return int(subprocess.run(["node", "--no-warnings", "--input-type=module", "-e",
                               "import {total} from './app/lib.js'; import fs from 'node:fs'; console.log(total(JSON.parse(fs.readFileSync(0, 'utf8'))))"],
                              input=json.dumps(o), capture_output=True, text=True, check=True).stdout)


def photo(s=guest, store=None, ip=None):
    r = s.post(url + "/files?store=" + (store or prefix), data=open(folder + "/small.png", "rb").read(),
               headers={"Content-Type": "application/octet-stream", "purpose": "answer", **({"X-Forwarded-For": ip} if ip else {})})
    assert r.ok, r.text
    return r.json()["id"]


# The store's own today: a store is in New York unless its owner says otherwise.
day = lambda n: str(datetime.datetime.now(ZoneInfo("America/New_York")).date() + datetime.timedelta(days=n))
named = lambda n: datetime.date.fromisoformat(day(n)).strftime("%a, %b ") + str(int(day(n)[8:]))
staff = lambda s=None: get(s or a, "/api")
order = lambda oid, s=None: next((o for o in staff(s)["orders"] if o["id"] == oid), None)
item = lambda name: next(p for p in staff()["products"] if p["name"] == name)
shop = lambda s=guest: get(s, path)
public = lambda name: next(p for p in shop()["products"] if p["name"] == name)
extras = lambda o: [(l["name"], l["qty"], l["amount"]) for l in o["extras"]]
said = lambda o: {a["ask"]: a["text"] for a in o.get("answers") or []}
mails = lambda kind, oid: int(sql(f"select count(*) from jobs where space='{space}' and kind='{kind}' and booking='{oid}'"))
mail = lambda kind, oid: sql(f"select body from jobs where space='{space}' and kind='{kind}' and booking='{oid}' order by created desc limit 1")
told = lambda like: int(sql(f"select count(*) from jobs where space='{space}' and recipient='{email}' and subject like '%{like}%'"))
who = iter(range(1, 10000))


def ask(lines, s=guest, first=20, last=None, quote=False, **kw):
    """A visitor sends the checkout form: what it cost when they saw it is `charges`."""
    n = next(who)
    return call(s, "request", path, quote=quote, lines=[dict(public(k), qty=q) for k, q in lines.items()],
                **{**dict(name=f"Guest {n}", email=f"guest{n}@example.com", start=day(first), end=day(last or first + 1), charges=0, answers=[]), **kw})


def booked(*args, **kw):
    code, body = ask(*args, **kw)
    assert code == 200, (code, body)
    return body["receipt"]


def book(lines, first=20, last=None, **kw):
    """The store itself takes an order."""
    return call(a, "order", **{**dict(c=person, start=day(first), end=day(last or first + 1), lines=[{"id": item(k)["id"], "qty": q} for k, q in lines.items()]), **kw})


def edit(oid, s=None, **kw):
    """What the edit form sends: the whole order, and only the answers somebody touched."""
    o = order(oid)
    return call(s or a, "order", **{**o, "extras": [l for l in o["extras"] if not l.get("answer")], "answers": [], **kw})


publish(run("preflight"))
run("plan", plan="Pro")
settings()
login = {"Owner": a}
for role in ("Manager", "Clerk", "Crew", "Viewer"):
    post(a, "invite", email=role.lower() + email, space=space, role=role)
    login[role] = new()
    post(login[role], "accept", key=key(role.lower() + email), password=pw)
owner("customer", name="Pat Rivera", email="pat@example.com", phone="727 555 0101")
person = next(p["id"] for p in staff()["people"] if p["name"] == "Pat Rivera")
for p in [dict(name="Chair", rate=200, basis="Fixed", stock=100), dict(name="Table", rate=1000, basis="Fixed", stock=5), dict(name="Tent", rate=20000, basis="Fixed", stock=2, deposit=5000)]:
    owner("product", **{"visible": True, **p})
chair = item("Chair")["id"]

# ------------------------------------------------------------------ Questions: old data
patch("{settings,questions}", None)
patch("{settings,question}", "Which surface?")
patch("{settings,required}", True)
refused("a store's one old question still has to be answered", "Answer “Which surface?”", ask({"Chair": 2}))
old = booked({"Chair": 2}, answers=None, answer="Grass")
check("and the page from before still books with its one answer", said(order(old)) == {"Which surface?": "Grass"}, order(old).get("answers"))
patch_order(old, answers=[], question="Which surface?", answer="Gravel", delivery=True, address="1 Bay St", status="Reserved", start=day(0), end=day(1))
crew = next(o for o in staff(login["Crew"])["orders"] if o["id"] == old)
check("the answer of an old order is there for the crew", [(v["ask"], v["text"]) for v in crew["answers"]] == [("Which surface?", "Gravel")], crew["answers"])
code, body = edit(old, note="Side gate")
o = order(old)
check("saving that order keeps the answer, in its new place", code == 200 and said(o) == {"Which surface?": "Gravel"} and not o.get("answer") and o["note"] == "Side gate", (code, o.get("answers")))
owner("status", id=old, status="Canceled")

GRASS, CONCRETE = "grass", "concrete"
QUESTIONS = [
    dict(id="surface", ask="What is the surface?", kind="Choose one", when="Always", options=[dict(id=GRASS, label="Grass"), dict(id=CONCRETE, label="Concrete", charge=dict(amount=1500))]),
    dict(id="stairs", ask="Are there stairs?", kind="Yes or no", when="Delivery", charge=dict(amount=2500)),
    dict(id="covers", ask="Do you want chair covers?", kind="Yes or no", when="Items", items=[chair], charge=dict(amount=150, each=True)),
    dict(id="setup", ask="How many tables should we set up?", kind="Number", when="Always", charge=dict(amount=500)),
    dict(id="colors", ask="What are your colors?", kind="Short text", when="Always"),
]
saved = settings(questions=json.dumps(QUESTIONS))["settings"]
check("the owner's questions are saved in order, and one with a charge must be answered",
      [(q["id"], q["required"]) for q in saved["questions"]] == [("surface", True), ("stairs", True), ("covers", True), ("setup", True), ("colors", False)] and not saved.get("question"), saved["questions"])
settings()
check("saving the rest of the settings leaves them alone", [q["id"] for q in staff()["settings"]["questions"]] == [q["id"] for q in QUESTIONS])
refused("a charge below zero is refused", "Check the charge", call(a, "settings", **FORM, questions=json.dumps([dict(QUESTIONS[1], charge=dict(amount=-5))])))
write(a, "trialOrder", start=day(1), end=day(2))
ALL = [dict(q="surface", value=CONCRETE), dict(q="covers", value="Yes"), dict(q="setup", value="3"), dict(q="colors", value="Blue")]

# ------------------------------------------------------------------ Questions: a customer cannot lower or skip a charge
paid = booked({"Chair": 10}, answers=ALL, charges=4500)
o = order(paid)
check("ten covers, three tables and concrete: 15 + 15 + 15 dollars", extras(o) == [("What is the surface? Concrete", 1, 1500), ("Do you want chair covers? Yes", 10, 150), ("How many tables should we set up? 3", 3, 500)] and total(o) == 2000 + 4500, (extras(o), total(o)))
booking = lambda **kw: ask({"Chair": 10}, **{**dict(answers=ALL, charges=4500), **kw})
before = len(staff()["orders"])
refused("leaving out a question that costs money", "Answer “Do you want chair covers?”", booking(answers=[v for v in ALL if v["q"] != "covers"], charges=3000))
refused("sending no answers at all", "Answer “What is the surface?”", booking(answers=None, charges=0))
refused("saying the charges came to nothing", "Rates changed. Refresh to review before booking.", booking(charges=0))
refused("a choice there is not", "changed. Refresh and choose again.", booking(answers=[dict(q="surface", value="Free")] + ALL[1:]))
refused("a number below zero", "Enter a whole number", booking(answers=ALL[:2] + [dict(q="setup", value="-3")]))
refused("one that is not whole", "Enter a whole number", booking(answers=ALL[:2] + [dict(q="setup", value="0.1")]))
check("none of these left a booking", len(staff()["orders"]) == before)
tricks = dict(extras=[dict(name="Special", qty=1, amount=-100000), dict(name="Mine", qty=1, amount=-1500, answer="surface")], pct=10000, fixed=99999, fixedMode=True, fee=-5000, feeName="Gift", tax=0,
              discount=5000, total=1, paid=6500, over=True, status="Reserved", asked=day(0))
o = order(booked({"Chair": 10}, answers=[dict(v, amount=0, charge=None, text="Free") for v in ALL], charges=4500, **tricks))
check("lines, discounts, prices and a status of their own count for nothing", total(o) == 6500 and len(o["extras"]) == 3 and o["paid"] == 0 and o["status"] == "Requested" and not o.get("over") and not o.get("asked"),
      (total(o), extras(o), o["status"]))
o = order(booked({"Chair": 10}, answers=ALL + [dict(q="stairs", value="Yes"), dict(q="surface", value=GRASS), dict(q="made-up", value="x")], charges=4500))
check("a delivery question on a pickup, a second answer and an unknown one are ignored", total(o) == 6500 and set(said(o)) == {"What is the surface?", "Do you want chair covers?", "How many tables should we set up?", "What are your colors?"}, (total(o), said(o)))
o = order(booked({"Chair": 10}, answers=ALL + [dict(q="stairs", value="Yes")], charges=7000, delivery=True, address="5 Bay St"))
check("on a delivery the stairs count", total(o) == 2000 + 7000 + 1000, total(o))
stale = json.loads(json.dumps(QUESTIONS))
stale[0]["options"][1]["charge"]["amount"] = 2000
settings(questions=json.dumps(stale))
refused("a price that went up while they typed", "Rates changed", booking())
check("books with the new one", booking(charges=5000)[0] == 200)
settings(questions=json.dumps(QUESTIONS))
owner("coupons", name="SPRING", kind="Percentage", value=1000, minimum=6000, scope="All products", ids=[], limit=0, enabled=True)
lines = [dict(public("Chair"), qty=10)]
estimate = lambda answers: call(guest, "estimate", path, lines=lines, start=day(20), end=day(21), code="spring", answers=answers, email="x@example.com")
check("a coupon from 60 dollars counts the charges", estimate(ALL)[1].get("discount") == 200, estimate(ALL))
short = estimate([])
check("without them it says the minimum and what is missing, beside the code", short[0] == 400 and short[1]["coupon"] and short[1]["error"] == "SPRING needs at least $60 before tax. This rental comes to $20, so $40 is missing.", short)
o = order(booked({"Chair": 10}, answers=ALL, charges=4500, code="SPRING"))
check("and the booking gets the discount that was shown", o["discount"] == 200 and total(o) == 6300, (o["discount"], total(o)))
# What the page showed goes along with a booking: another price is said first, never booked.
SEEN = dict(total=6500, now=6500, deposit=0)
buy = lambda **kw: ask({"Chair": 10}, **{**dict(answers=ALL, charges=4500, code="SPRING", seen=SEEN), **kw})
count = lambda: len(staff()["orders"])
had, (code, body) = count(), buy()
check("a coupon that was typed and not applied: the visitor reads the new price, and nothing is booked", code == 400 and body["error"] == "Your booking comes to $63. Press again to accept."
      and body["price"] == {"discount": 200, "applied": "SPRING"} and count() == had, (code, body))
code, body = buy(answers=[dict(a, value="1") if a["q"] == "setup" else a for a in ALL], charges=3500)
check("one that does not hold says so when they book, too", code == 400 and body["coupon"] and "so $5 is missing." in body["error"] and count() == had, (code, body))
code, body = buy(seen=dict(total=6300, now=6300, deposit=0))
check("pressed again, it is booked at that price", code == 200 and total(order(body["receipt"])) == 6300, (code, body.get("error")))
settings(questions=json.dumps(QUESTIONS), tax=1000)
code, body = buy(code="")
check("so is a tax that changed while they were at checkout", code == 400 and "comes to $71.50." in body["error"] and count() == had + 1, (code, body.get("error")))
settings(questions=json.dumps(QUESTIONS), upfront="Percentage", upfrontAmount=5000)
code, body = buy(code="")
check("and what they pay first", code == 400 and "comes to $65, $32.50 of it to pay first." in body["error"], (code, body.get("error")))
settings(questions="[]", upfront="Percentage", upfrontAmount=5000)
code, body = ask({"Tent": 1}, seen=dict(total=20000, now=10000, deposit=0))
check("and the security deposit", code == 400 and "plus a refundable deposit of $50" in body["error"], (code, body.get("error")))
code, body = ask({"Tent": 1}, seen=dict(total=20000, now=10000, deposit=5000))
check("which are booked as they were shown", code == 200 and (order(body["receipt"])["deposit"], order(body["receipt"])["upfront"]) == (5000, 10000), (code, body.get("error")))
edit(body["receipt"], lines=[{"id": item("Tent")["id"], "qty": 2}])
check("made larger, a booking asks for the first part of its new price", order(body["receipt"])["upfront"] == 20000, order(body["receipt"])["upfront"])
settings(questions="[]", upfront="Nothing")
edit(body["receipt"], note="Ring twice")
check("a change that costs nothing leaves it as the customer was told", order(body["receipt"])["upfront"] == 20000, order(body["receipt"])["upfront"])
owner("status", id=body["receipt"], status="Canceled")

# ------------------------------------------------------------------ The three steps of the page (app/steps.js, app/sums.js)
PAGE = """import fs from 'node:fs'; import {checkAll, faultAt} from './app/steps.js'; import {priceOf, received} from './app/sums.js';
const {d, cart, form, answer} = JSON.parse(fs.readFileSync(0, 'utf8')), {all, now, r} = priceOf(d, cart);
console.log(JSON.stringify({seen: {total: all, now, deposit: r.deposit}, faults: checkAll(d, cart, form), at: faultAt(answer || {}, d, cart),
  after: answer?.receipt ? received(d, {...answer, id: answer.receipt}) : null}))"""


def page_of(cart, form=None, answer=None):
    """What the page works out from what the store sends it, before and after the server's answer."""
    given = json.dumps(dict(d=shop(), cart=cart, form={**dict(name="Guest", phone="404 555 0101", address="5 Bay St", accepted=True), **(form or {})}, answer=answer))
    r = subprocess.run(["node", "--no-warnings", "--input-type=module", "-e", PAGE], input=given, capture_output=True, text=True)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def cart_of(lines, given=(), **kw):
    return {**dict(lines=[dict(public(k), qty=q) for k, q in lines.items()], start=day(20), end=day(21), email="guest@example.com", delivery=False, answers={v["q"]: v["value"] for v in given}), **kw}


CHARGED = ALL + [dict(q="stairs", value="Yes")]
for upfront in ("Full amount", "Percentage", "Fixed amount", "Nothing"):
    settings(questions=json.dumps(QUESTIONS), tax=825, upfront=upfront, upfrontAmount=2500)
    for lines, delivery, charges in (({"Chair": 10}, False, 4500), ({"Chair": 7, "Tent": 1}, True, 6550)):
        cart = cart_of(lines, CHARGED, delivery=delivery)
        saw = page_of(cart)
        code, body = ask(lines, answers=CHARGED, charges=charges, delivery=delivery, address="5 Bay St", accepted=True, seen=saw["seen"])
        check(f"what the page adds up is the server's price: {upfront}, {'delivery' if delivery else 'pickup'}", code == 200 and not saw["faults"], (code, body.get("error"), saw))
        o, sent = order(body["receipt"]), body["sent"]
        check("and the answer has the figures it was saved with", (sent["total"], sent["now"], sent["deposit"], sent["status"], sent["until"]) == (total(o), o["upfront"], o["deposit"], "Requested", o["until"]), sent)
        after = page_of(cart, answer={k: body.get(k) for k in ("receipt", "sent", "mailed", "card", "sign")})["after"]
        check("which are what stands there afterwards", after["kind"] == "request" and after["sums"]["rows"][0]["amount"] == total(o) and after["hold"]["title"].startswith("Hold expires "), after)
        code, now = call(new(), "waiting", "/pay", **body["mine"])
        check("the tab can ask how it stands", now == {"waiting": True, "sent": sent}, now)
        owner("status", id=body["receipt"], status="Canceled")
        code, now = call(new(), "waiting", "/pay", **body["mine"])
        check("and hears that it is off", not now["waiting"] and now.get("sent", {}).get("status") in (None, "Canceled"), now)
check("the page knows how long requests are held", shop()["requests"]["hours"] == 24 and sorted(shop()["requests"]) == ["cards", "hours", "sign"], shop()["requests"])

settings(questions=json.dumps(QUESTIONS), terms="Keep it clean.", requirePhone=True, clock=True)
timed = dict(timed=True, fromTime="10:00", toTime="16:00")
fine = dict(answers=ALL, charges=4500, accepted=True, phone="404 555 0101", **timed)
for what, step, field, kw in (
    ("no times", "review", "times", dict(timed=False)),
    ("days that are over", "review", "dates", dict(start=day(-3), end=day(-2))),
    ("nothing in it", "review", "items", dict(lines=[])),
    ("more than there is", "review", "items", dict(lines=[dict(public("Chair"), qty=9000)])),
    ("a price that moved", "review", "items", dict(lines=[dict(public("Chair"), qty=10, rate=1)])),
    ("a code there is not", "review", "coupon", dict(code="NOPE")),
    ("no name", "details", "name", dict(name="")),
    ("no email", "details", "email", dict(email="guest")),
    ("no phone", "details", "phone", dict(phone="")),
    ("no address", "details", "address", dict(delivery=True, address="")),
    ("no answer", "details", "question", dict(answers=ALL[1:])),
    ("half an answer", "details", "question", dict(answers=ALL[:2] + [dict(q="setup", value="x")])),
    ("charges that moved", "details", "question", dict(charges=1)),
    ("terms not accepted", "confirm", "accepted", dict(accepted=False)),
    ("another total", "confirm", "price", dict(seen=dict(total=1, now=1, deposit=0))),
    ("a quote where there are none", "confirm", "quote", dict(quote=True)),
):
    lines = kw.pop("lines", None)
    b = {**dict(name="Guest", email="guest@example.com", start=day(20), end=day(21), quote=False, lines=lines if lines is not None else [dict(public("Chair"), qty=10)]), **fine, **kw}
    code, body = call(guest, "request", path, **b)
    at = page_of(cart_of({"Chair": 10}, ALL), answer=body)["at"] if code != 200 else {}
    check(f"the page knows where a refusal belongs: {what}", code == 400 and (at["step"], at["field"], at["text"]) == (step, field, body["error"]), (code, body.get("error"), at))
settings(questions=json.dumps(QUESTIONS))
text = mail("requested", paid)
check("the customer's email lists every charge", all(v in text for v in ("What is the surface? Concrete · USD 15.00", "Do you want chair covers? Yes · USD 15.00", "How many tables should we set up? 3 · USD 15.00")), text)
text = sql(f"select body from jobs where space='{space}' and recipient='{email}' and subject like '%booking request #{paid}'")
check("the store's email has the answers and what they cost", "What are your colors? Blue" in text and "Do you want chair covers? Yes (USD 15.00)" in text, text)

# ------------------------------------------------------------------ Questions: staff
for n in range(3):
    code, body = edit(paid, note=f"Round {n}")
    assert code == 200, body
o = order(paid)
check("saved three times: one line for each answer and the same total", len(o["extras"]) == 3 and total(o) == 6500, (extras(o), total(o)))
edit(paid, extras=[dict(name="Late pickup", qty=1, amount=1000)])
code, body = call(a, "order", **{**order(paid), "answers": []})
check("also when a page sends the charges back as lines", code == 200 and total(order(paid)) == 7500 and len(order(paid)["extras"]) == 4, extras(order(paid)))
edit(paid, extras=[], lines=[{"id": chair, "qty": 20}])
check("twice the chairs, twice the covers", total(order(paid)) == 4000 + 1500 + 3000 + 1500, total(order(paid)))
edit(paid, answers=[dict(q="covers", value="Yes", amount=0)])
edit(paid, note="Later")
o = order(paid)
check("a charge set to 0 stays away after another change", total(o) == 4000 + 3000 and said(o)["Do you want chair covers?"] == "Yes", (total(o), extras(o)))
settings(questions=json.dumps(stale))
edit(paid, note="After the price went up")
check("a higher price for new bookings does not touch this one", total(order(paid)) == 7000, total(order(paid)))
edit(paid, delivery=True, address="5 Bay St", fee=1000, feeName="Delivery", answers=[dict(q="stairs", value="Yes")])
up = total(order(paid))
edit(paid, delivery=False, address="", fee=0)
check("its stairs are charged only while it is delivered", up == 7000 + 1000 + 2500 and total(order(paid)) == 7000 and "Are there stairs?" not in said(order(paid)), (up, total(order(paid)), said(order(paid))))
settings(questions=json.dumps(QUESTIONS[1:]))
edit(paid, note="One question gone")
check("a question that is no longer asked keeps its answer and charge here", said(order(paid))["What is the surface?"] == "Concrete" and total(order(paid)) == 7000, said(order(paid)))
edit(paid, answers=[dict(q="surface", value="")])
check("until staff remove it", "What is the surface?" not in said(order(paid)) and total(order(paid)) == 5500, (said(order(paid)), total(order(paid))))
settings(questions=json.dumps([dict(id="s", ask="Surface", kind="Short text", when="Always"), dict(id="c", ask="Color", kind="Choose one", when="Always", options=[dict(id="red", label="Red"), dict(id="gold", label="Gold", charge=dict(amount=2000))])]))
kept = booked({"Chair": 2}, first=22, charges=2000, answers=[dict(q="s", value="4"), dict(q="c", value="gold")])
settings(questions=json.dumps([dict(id="s", ask="Surface size", kind="Number", when="Always", charge=dict(amount=100)), dict(id="c", ask="Color", kind="Choose one", when="Always", options=[dict(id="red", label="Red"), dict(id="blue", label="Blue")])]))
edit(kept, note="Ring twice")
check("a question changed to another kind keeps the answer it had", said(order(kept)) == {"Surface": "4", "Color": "Gold"} and total(order(kept)) == 2400, (said(order(kept)), total(order(kept))))
code, body = edit(kept, answers=[dict(q="c", value="gold", old=True, amount=1500)])
check("and staff can still change what that answer costs", code == 200 and said(order(kept)) == {"Surface": "4", "Color": "Gold"} and total(order(kept)) == 1900, (code, body.get("error"), extras(order(kept))))
code, body = edit(kept, answers=[dict(q="s", value="4"), dict(q="c", value="blue")])
check("the same words given again answer the question as it is now", code == 200 and said(order(kept)) == {"Surface size": "4", "Color": "Blue"} and total(order(kept)) == 800, (code, body.get("error"), extras(order(kept))))
owner("status", id=kept, status="Canceled")
settings(questions=json.dumps(QUESTIONS))
settings(questions=json.dumps(QUESTIONS))
code, body = book({"Chair": 1}, first=21)
check("staff can book without answering anything", code == 200 and not body["orders"][0]["answers"], code)
today = booked({"Chair": 4}, first=0, answers=ALL + [dict(q="stairs", value="Yes")], charges=1500 + 600 + 1500 + 2500, delivery=True, address="7 Bay St")
owner("status", id=today, status="Reserved")
raw = login["Crew"].get(url + "/api").text
crew = next(o for o in json.loads(raw)["orders"] if o["id"] == today)
check("the crew reads the answers and no charge", {v["ask"]: v["text"] for v in crew["answers"]}["Are there stairs?"] == "Yes" and "extras" not in crew and '"charge"' not in raw and "2500" not in raw, crew["answers"])
owner("product", name="Arch", rate=5000, stock=1, visible=True)
arch = item("Arch")["id"]
settings(questions=json.dumps(QUESTIONS + [dict(id="arch", ask="What goes on the arch?", kind="Short text", when="Items", items=[arch])]))
refused("an item only a question is about cannot be removed", "The question “What goes on the arch?” is only about this item", call(a, "product", id=arch, remove=True))
settings(questions=json.dumps(QUESTIONS + [dict(id="arch", ask="What goes on the arch?", kind="Short text", when="Items", items=[chair, arch])]))
owner("product", id=arch, remove=True)
check("one that is about others too loses it", staff()["settings"]["questions"][-1]["items"] == [chair])
settings(questions=json.dumps(QUESTIONS))
owner("customer", name="Erase Me", email="erase@example.com")
gone = next(p["id"] for p in staff()["people"] if p["name"] == "Erase Me")
code, body = book({"Table": 1}, first=5, c=gone, answers=[dict(q="colors", value="Secret purple"), dict(q="setup", value="2")])
oid = body["orders"][0]["id"]
owner("status", id=oid, status="Canceled")
owner("erase", id=gone)
raw = a.get(url + "/api").text
check("an erased customer's answers are gone, and what they cost is not", "Secret purple" not in raw and total(order(oid)) == 2000, total(order(oid)))

# ------------------------------------------------------------------ Questions: photos
PHOTO = dict(id="yard", ask="Show us the yard", kind="Photo", when="Always", required=True)
settings(questions=json.dumps([PHOTO]))
one = photo()
yard = lambda ids, **more: [dict(q="yard", value=dict(ids=ids, **more))]
before = len(staff()["orders"])
refused("without the photo", "Add a photo for “Show us the yard”", ask({"Chair": 1}))
refused("with a made-up photo", "One of your photos is no longer here", ask({"Chair": 1}, answers=yard([str(uuid.uuid4())])), (409,))
refused("with something that is no photo", "Add a photo", ask({"Chair": 1}, answers=yard(["../../x"])))
b, bmail = new(), "b" + email
post(b, "signup", email=bmail, name="Other", slug="b" + prefix)
post(b, "accept", key=key(bmail), password=pw)
foreign = get(b)["space"]
sql(f"update media set space='{foreign}' where id='{one}'")
refused("with a photo sent to another store", "One of your photos is no longer here", ask({"Chair": 1}, answers=yard([one])), (409,))
sql(f"update media set space='{space}' where id='{one}'")
settings(quotes="Beside")
refused("nor a quote request with a made-up one", "One of your photos is no longer here", ask({"Chair": 1}, quote=True, answers=yard([str(uuid.uuid4())])), (409,))
check("no booking is left of any of these", len(staff()["orders"]) == before)
mine = booked({"Chair": 1}, answers=yard([one]))
check("with it, it books, and the photo is on the order", said(order(mine)) == {"Show us the yard": "1 photo"} and [f["id"] for f in a.get(url + f"/files?order={mine}").json()["files"]] == [one])
refused("the same photo does not go on another booking", "One of your photos is no longer here", ask({"Chair": 1}, answers=yard([one])), (409,))
later = booked({"Chair": 1}, answers=yard([], later=True))
check("sending it later books too", said(order(later)) == {"Show us the yard": "Will be sent later"}, said(order(later)))

# ------------------------------------------------------------------ Quote requests: what a store takes
settings(questions="[]", quotes="Off")
refused("a store without quotes takes no request for one", "This store does not take quote requests.", ask({"Chair": 1}, quote=True))
sql(f"""update spaces set prefs=prefs||'{{"ready":true,"agreements":true}}' where id='{space}'""")
settings(quotes="Beside", questions=json.dumps(QUESTIONS[3:]), requirePhone=True, terms="Keep it clean.")
AN = dict(answers=[dict(q="setup", value="2")], phone="727 555 0199", charges=0)
code, body = ask({"Chair": 500}, quote=True, code="", **AN)
q = body.get("receipt")
o = order(q)
check("more than there is, without the terms: saved as a draft that was asked for", code == 200 and o["status"] == "Draft" and o["asked"] and total(o) == 100000 + 1000, (code, body.get("error"), o and o["status"]))
check("nothing to pay, to sign or to hold it by", body["asked"] is True and body["mailed"].startswith("guest") and not body.get("card") and not body.get("sign") and not body.get("owes") and not set(o) & {"until", "upfront", "cardKey", "signKey"}, [k for k in ("card", "sign", "owes") if body.get(k)])
check("it takes no stock", not any(l["qty"] == 500 for v in shop()["orders"] for l in v["lines"]))
check("the customer and the store each get one email", mails("asked", q) == 1 and mails("requested", q) == 0 and told(f"New quote request #{q}") == 1 and "Estimated total: USD 1010.00" in mail("asked", q), mail("asked", q))
check("booking still works beside it", ask({"Chair": 1}, accepted=True, **{**AN, "charges": 1000})[0] == 200)
code, body = ask({"Chair": 1}, first=21, draft=True, accepted=True, **{**AN, "charges": 1000})
check("a visitor cannot make a draft of a booking", code == 200 and order(body["receipt"])["status"] == "Requested", (code, body.get("error")))
# The answer to a request can get lost on its way. The same one once more is the same booking.
ONCE = "a1" * 16
many = len(staff()["orders"])
sent = [ask({"Chair": 1}, first=23, accepted=True, once=ONCE, **{**AN, "charges": 1000}) for _ in range(2)]
twin = order(sent[0][1].get("receipt"))
check("a request that is sent twice is one booking, with one email to each", [c for c, _ in sent] == [200, 200] and sent[0][1]["receipt"] == sent[1][1]["receipt"] and len(staff()["orders"]) == many + 1 and mails("requested", twin["id"]) == 1 and told(f"New booking request #{twin['id']}") == 1,
      (sent[1][1].get("error"), len(staff()["orders"]) - many, mails("requested", twin["id"])))
check("the second answer has all that the first one had, and new keys", set(sent[1][1]) == set(sent[0][1]) >= {"mailed", "mine", "card", "owes", "sent"} and all(sent[1][1][k]["key"] != sent[0][1][k]["key"] for k in ("mine", "card")) and "older" not in sent[1][1], (sorted(sent[0][1]), sorted(sent[1][1]), sent[1][1].get("card")))
code, body = ask({"Chair": 2}, first=23, accepted=True, once=ONCE, **{**AN, "charges": 1000})
check("one that was changed in between says that the first one stands", code == 200 and body["older"] is True and body["receipt"] == twin["id"] and order(twin["id"])["lines"][0]["qty"] == 1, (code, body.get("error")))
code, body = call(guest, "request", where=path, asks=True, once=ONCE)
check("a page can ask whether it is there, and makes none", code == 200 and body["receipt"] == twin["id"] and call(guest, "request", where=path, asks=True, once="b2" * 16)[0] == 404 and len(staff()["orders"]) == many + 1, (code, body.get("error")))
check("the store never sees the name it was sent under", ONCE not in json.dumps(staff()))
refused("without the required phone", "phone", ask({"Chair": 1}, quote=True, **{**AN, "phone": ""}))
refused("without a required answer", "Answer “How many tables", ask({"Chair": 1}, quote=True, **{**AN, "answers": []}))
settings(quotes="Beside", closed=day(18), reopen=day(25))
refused("while the store is closed", f"Closed from {named(18)}, open again on {named(25)}.", ask({"Chair": 1}, quote=True, **AN))
settings(quotes="Beside", questions="[]", areas=json.dumps([dict(name="Downtown", codes="33701", fee=2000, minimum=10000)]), areasOnly=True)
there = dict(delivery=True, address="1 Main St", quote=True)
refused("under the smallest order of an area", "starts at $100", ask({"Chair": 1}, zip="33701", **there))
refused("a booking outside the areas", "we do not deliver to 90210", ask({"Chair": 60}, first=22, zip="90210", delivery=True, address="1 Main St"))
far = booked({"Chair": 60}, zip="90210", **there)
o = order(far)
check("a quote for there goes through, with no price for the delivery", o["fee"] == 0 and "90210" in o["askDelivery"] and "Delivery is not in it yet" in mail("asked", far), (o["fee"], o.get("askDelivery")))
refused("which has to be set before the quote goes out", "Set the delivery price first.", call(a, "sendQuote", id=far))
refused("and before the order is reserved", "Set the delivery price first.", call(a, "status", id=far, status="Reserved"))
edit(far, fee=9000, feeName="Delivery", draft=True)
check("saving the order with a price settles it", not order(far).get("askDelivery") and call(a, "sendQuote", id=far)[0] == 200)
settings(quotes="Instead", areas="[]")
refused("a store that only quotes takes no booking", "This store prices each rental first. Ask for a quote.", ask({"Chair": 1}))
sam = new()
code, body = call(sam, "register", path, email="sam" + email, name="Sam Doe", password=pw, consent="on")
assert code == 200, body
code, body = ask({"Chair": 1}, s=sam, quote=True, first=23, phone="727 555 0142")
check("what somebody signed in types as their phone is their number from then on", code == 200 and [p["phone"] for p in staff()["people"] if p["name"] == "Sam Doe"] == ["727 555 0142"], (code, body.get("error"), [p for p in staff()["people"] if p["name"] == "Sam Doe"]))
owner("status", id=body["receipt"], status="Canceled")
code, body = ask({"Chair": 1}, s=sam, quote=True, first=23, phone="")
check("and one left empty takes nothing away", code == 200 and [p["phone"] for p in staff()["people"] if p["name"] == "Sam Doe"] == ["727 555 0142"], (code, body.get("error")))
owner("status", id=body["receipt"], status="Canceled")
hold = lambda s=sam, first=20, **kw: call(s, "cartHold", path, lines=[dict(id=chair, qty=1)], start=day(first), end=day(first + 1), **kw)
refused("nor a hold", "This store prices each rental first.", hold())
wait = [ask({"Chair": 1}, quote=True, email="often@example.com") for _ in range(4)]
check("the fourth request of one address comes in like the others, and only three are confirmed there", [(c, v.get("mailed")) for c, v in wait] == [(200, "often@example.com")] * 4 and [mails("asked", v["receipt"]) for _, v in wait] == [1, 1, 1, 0], [(c, v.get("error"), v.get("mailed")) for c, v in wait])
before = len(staff()["orders"])
refused("a robot that fills in every field", "We could not send this. Refresh the page and try again, or email " + email, ask({"Chair": 1}, quote=True, website="http://spam.example"))
check("leaves nothing", len(staff()["orders"]) == before)
settings(quotes="Beside")
codes = [ask({"Chair": 1}, quote=n % 2 == 0, first=40 + n, ip="203.0.113.9", **({} if n % 2 == 0 else {"accepted": True}))[0] for n in range(6)]
check("one visitor sends five requests in five minutes, of either kind", codes == [200] * 5 + [429], codes)
check("the next visitor is not held up", ask({"Chair": 1}, quote=True, ip="203.0.113.10")[0] == 200)
codes = [ask({"Chair": 1000 if n < 5 else 1}, first=40, ip="203.0.113.11")[0] for n in range(7)]
check("what was refused does not count", codes == [400] * 5 + [200] * 2, codes)
bucket = hashlib.sha256(f"request/{space}/203.0.113.9".encode()).hexdigest()
sql(f"update limits set expires=now()-interval '1 minute' where bucket='{bucket}'")
check("five minutes later there is room again", ask({"Chair": 1}, quote=True, ip="203.0.113.9")[0] == 200)
sql(f"update limits set hits=20 where bucket='{bucket}/day'")
refused("and twenty in a day", "You have sent many requests today.", ask({"Chair": 1}, quote=True, ip="203.0.113.9"), (429,))
now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")
have = sum(1 for o in staff()["orders"] if o.get("asked"))
made = [ask({"Chair": 1}, quote=True, first=60)[0] for _ in range(52 - have)]
last = max(o["id"] for o in staff()["orders"])
check("the 51st quote request of a day still goes through", set(made) == {200} and mails("asked", last) == 1, made)
check("the store then gets one email about all the rest", told("New quote request #") == 50 and told("More than 50 quote requests today") == 1, (told("New quote request #"), told("More than 50")))
for o in staff()["orders"]:
    if o.get("asked") and o["id"] != q:
        patch_order(o["id"], asked="2020-01-01T10:00:00.000Z")

# ------------------------------------------------------------------ Hours that are over, closed days, one-use codes and emails
settings()
# Where it is daytime now, so that midnight is over and an hour before the next one is not.
zone, hour = next((z, h) for z in ("America/New_York", "Asia/Tokyo") for h in [datetime.datetime.now(ZoneInfo(z)).hour] if 5 < h < 21)
sql(f"""update spaces set prefs = prefs || '{{"zone": "{zone}"}}' where id='{space}'""")
its = lambda n: str(datetime.datetime.now(ZoneInfo(zone)).date() + datetime.timedelta(days=n))
timed = lambda first, start, s="request", **kw: ask({"Chair": 1}, start=its(first), end=its(first + 1), timed=True, fromTime=start, toTime="10:00", **kw)
had = count()
refused("a pickup this morning cannot be booked in the afternoon", "at the store. Choose a later time.", timed(0, "00:15"))
check("and nothing was", count() == had)
refused("a hold for it neither, with the reason", "at the store. Choose a later time.", call(sam, "cartHold", path, lines=[dict(id=chair, qty=1)], start=its(0), end=its(1), timed=True, fromTime="00:15", toTime="10:00"))
check("later today still can", timed(0, "23:00")[0] == 200)
check("so can this morning, by the store itself", call(a, "order", c=person, lines=[dict(id=chair, qty=1)], start=its(0), end=its(1), timed=True, fromTime="00:15", toTime="10:00")[0] == 200)
check("the page knows the store's clock", shop()["zone"] == zone, shop().get("zone"))
sql(f"update spaces set prefs = prefs - 'zone' where id='{space}'")
closed = datetime.date.fromisoformat(day(21)).weekday()
settings(**{"day" + str((closed + 1) % 7): False})
code, body = ask({"Chair": 1}, first=20)
check("a closed day of the week is named, with the ones that are open", code == 400 and body["error"].startswith(f"Closed on {named(21)}. Open ") and named(21)[:3] not in body["error"].split("Open ")[1], (code, body.get("error")))

settings(tax=1000, upfront="Percentage", upfrontAmount=3000)
owner("coupons", name="FIRST", kind="Percentage", value=1000, minimum=0, scope="All products", ids=[], limit=0, once=True, enabled=True)
# What a guest hears about a code of that address, and what the store does, is in address-test.py.
once = new()
code, body = call(once, "register", path, email="once@example.com", name="Once Again", password=pw, consent="on")
assert code == 200, body
sql(f"update clients set proven=true where space='{space}' and email='once@example.com'")
mine = lambda **kw: ask({"Chair": 10}, s=once, first=90, code="FIRST", **kw)
both = [mine()[1] for _ in range(2)]
first, second = (v.get("receipt") for v in both)
check("a one-use code nobody has paid with yet can be used again by the same customer", first and second and order(first)["discount"] == order(second)["discount"] == 200, [v.get("error") for v in both])
owner("status", id=first, status="Reserved")
refused("once one of them is booked it is used up", "You already used FIRST. It works once for each customer.", mine())
owner("status", id=first, status="Canceled")
check("and free again when that is canceled", mine()[0] == 200)

settings(questions=json.dumps(QUESTIONS), tax=1000, upfront="Percentage", upfrontAmount=3000)
code, body = ask({"Chair": 10}, first=92, answers=ALL, charges=4500)
oid = body["receipt"]
check("the answer to a request says how long it is held", body["owes"]["until"] == order(oid)["until"] > datetime.datetime.now().timestamp() * 1000, body.get("owes"))
tells = lambda text: "What are your colors? Blue\n" in text and "Total: USD 71.50\n" in text and text.count("What is the surface? Concrete") == 1
check("the email about it has the total and each answer once, with its price or without", tells(mail("requested", oid)), mail("requested", oid))
owner("status", id=oid, status="Reserved")
check("so has the confirmation, which asks for the booking deposit and not for all of it", tells(mail("reserved", oid)) and "Booking deposit due now: USD 21.45 of USD 71.50. The rest is due before the rental." in mail("reserved", oid) and "Left to pay" not in mail("reserved", oid), mail("reserved", oid))
edit(oid, note="Gate 5")
edit(oid, start=day(94), end=day(95))
news = sql(f"select body from jobs where space='{space}' and booking='{oid}' and subject like 'Booking updated%'")
check("and the email about a change", tells(news), news)
settings(questions="[]")

# ------------------------------------------------------------------ Quotes: sending one
settings(quotes="Beside", tax=1000, terms="Keep it clean.", upfront="Percentage", upfrontAmount=5000, upfrontMinimum=0)


def quote(lines=None, first=30, s=None, reply="", **kw):
    """A request, priced by the store and sent back. Returns the order and the key of its link."""
    oid = booked(lines or {"Chair": 10}, first=first, quote=True, **kw)
    code, body = call(s or a, "sendQuote", id=oid, message=reply)
    assert code == 200, body
    return oid, body["quoteLink"]


opened = lambda link: dict(slug=prefix, id=int(link.split("#")[1].split(".")[0]), key=link.split("#")[1].split(".")[1])
page = lambda link: call(guest, "balance", "/pay", **opened(link))[1]
accept = lambda link, **kw: call(new(), "accept", "/pay", **{**opened(link), "name": "Dana Doe", "accepted": True, **{k: page(link).get("quote", {}).get(k) for k in ("round", "total")}, **kw})
oid = booked({"Chair": 10, "Tent": 1}, first=30, quote=True)
codes = {r: call(login[r], "sendQuote", id=oid)[0] for r in ("Viewer", "Crew")}
check("viewers and the crew cannot send a quote", codes == {"Viewer": 403, "Crew": 403}, codes)
code, body = call(login["Clerk"], "sendQuote", id=oid, message="We added a <b>ramp</b>.\nSee you!")
link = body["quoteLink"]
o = order(oid)
check("a clerk can", code == 200 and o["quote"]["status"] == "sent" and o["quote"]["round"] == 1 and o["quote"]["total"] == total(o) == 24200, o.get("quote"))
check("the link is told once and not kept", link.split(".")[-1] not in a.get(url + "/api").text and "quoteLink" not in staff())
text = mail("quoted", oid)
check("the email has the message, the price, what is due and the same link", all(v in text for v in ("We added a <b>ramp</b>.\nSee you!", "Total: USD 242.00", "To pay after you accept: USD 121.00", "Security deposit: USD 50.00", "Good until ", link)), text)
html = sql(f"select html from jobs where space='{space}' and kind='quoted' and booking='{oid}'")
check("and the message is text, not markup", "&lt;b&gt;ramp" in html and "<b>ramp" not in html)
check("nothing in it calls the quote a booking", f"Quote #{oid}" in text and f"Booking #{oid}" not in text and f"Quote request #{oid}" in mail("asked", oid), text)
seen = page(link)
check("the page shows the quote line by line", seen["quote"]["state"] == "open" and seen["quote"]["terms"] == "Keep it clean." and seen["quote"]["now"] == 12100 and sum(r["amount"] for r in seen["rows"]) == seen["total"] == 24200 and seen["options"] == [], seen)
# What the store published for its own page (publishing.py), and no more of it than that.
site = get(guest, path)["settings"]["siteDesign"]
check("with the items beside their lines, in the store's colors and with a way to reach it", [(v["name"], v["qty"]) for v in seen["items"]] == [("Chair", 10), ("Tent", 1)] and seen["rows"][1]["text"].endswith("Tent") and seen["look"] == {k: site[k] for k in ("theme", "font", "accent", "logo")} and site["accent"] == "#cc0999" and seen["reach"]["does"] in ("call", "email") and seen["shop"].endswith("?store=" + prefix) and seen["zone"], seen)
settings(quotes="Beside", questions=json.dumps([QUESTIONS[4]]), tax=1000, terms="Keep it clean.", upfront="Percentage", upfrontAmount=5000)
asked_id, asked_link = quote(first=37, answers=[dict(q="colors", value="Coral and gold")])
check("the page also shows what they asked for in words", page(asked_link)["quote"].get("answers") == [{"text": QUESTIONS[4]["ask"], "answer": "Coral and gold"}], page(asked_link)["quote"])
edit(asked_id, draft=True, answers=[dict(q="colors", value="White")])
check("and another answer is another quote", said(order(asked_id)) == {QUESTIONS[4]["ask"]: "White"} and page(asked_link)["quote"]["state"] == "changed", (said(order(asked_id)), page(asked_link)["quote"]))
settings(quotes="Beside", questions="[]", tax=1000, terms="Keep it clean.", upfront="Percentage", upfrontAmount=5000)
refused("without a name", "Type your full name.", accept(link, name=" "))
refused("without the tick", "Tick the box", accept(link, accepted="yes"))
refused("with another key", "This payment link is not valid", accept(link, key="0" * 64), (404,))
refused("with a total they made up", "This quote changed", accept(link, total=1), (409,))
check("none of these reserved it", order(oid)["status"] == "Draft")
code, body = accept(link)
o = order(oid)
check("accepting reserves it at the quoted price", code == 200 and body["status"] == "Reserved" and o["status"] == "Reserved" and total(o) == 24200, (code, body))
check("with who, when, how much and which terms on record", o["quote"]["status"] == "accepted" and o["quote"]["name"] == "Dana Doe" and o["quote"]["at"][:4] == day(0)[:4] and o["quote"]["terms"] == "Keep it clean.", o["quote"])
check("the page then has the deposit that is still to come, and nothing that runs out", body["deposit"] == 5000 and body["until"] is None and body["confirms"] is False, body)
check("and offers the first payment and the whole", body["options"] == [12100, 24200] and o["upfront"] == 12100, body["options"])
again = [accept(link) for _ in range(2)]
check("tapping again gives the same answer: one booking, one email each", all(c == 200 and v["status"] == "Reserved" for c, v in again) and mails("reserved", oid) == 1 and told(f"Quote accepted · booking #{oid}") == 1 and order(oid)["quote"]["at"] == o["quote"]["at"],
      (mails("reserved", oid), told(f"Quote accepted · booking #{oid}")))
owner("status", id=oid, status="Canceled")
check("a canceled booking cannot be accepted back to life", accept(link)[1]["status"] == "Canceled" and order(oid)["status"] == "Canceled")

oid, link = quote()
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    codes = list(pool.map(lambda _: accept(link, round=1, total=2200)[0], range(4)))
check("four taps at the same moment: one booking, one email", codes == [200] * 4 and mails("reserved", oid) == 1 and told(f"Quote accepted · booking #{oid}") == 1, (codes, mails("reserved", oid)))

# ------------------------------------------------------------------ The tab a request was sent from
waits = lambda b: call(new(), "waiting", "/pay", **b["mine"])[1].get("waiting")
code, body = ask({"Chair": 10}, first=31, quote=True)
check("a request that waits for its price still waits", code == 200 and body["mine"]["id"] == body["receipt"] and waits(body) is True, body.get("mine"))
check("its key opens nothing else, and no other key asks", call(new(), "balance", "/pay", **body["mine"])[0] == 404 and call(new(), "waiting", "/pay", **{**body["mine"], "key": "0" * 64})[1] == {"waiting": False}, body["mine"])
link = owner("sendQuote", id=body["receipt"])["quoteLink"]
check("once the store has answered it does not", waits(body) is False)
accept(link)
check("nor when it was accepted", waits(body) is False)
code, body = ask({"Chair": 10}, first=31, accepted=True)
check("the same for a booking request", code == 200 and waits(body) is True, body.get("error"))
sql(f"update orders set record=record||'{{\"until\":1}}' where space='{space}' and id={body['receipt']}")
check("until its time is up", waits(body) is False)
code, body = ask({"Chair": 10}, first=31, accepted=True)
owner("payment", id=body["receipt"], amount=1100, method="Cash")
check("or something was paid", waits(body) is False)
owner("status", id=body["receipt"], status="Canceled", keep="Keep")

# ------------------------------------------------------------------ Quotes: late, changed, taken back
oid, link = quote(first=33)
# Two days ago, because yesterday here can still be today in the store's own time zone.
patch_order(oid, quote={**order(oid)["quote"], "until": day(-2)})
refused("after its last day", "This quote ended on ", accept(link, round=1, total=2200), (409,))
check("the page says so", page(link)["quote"]["state"] == "ended")
edit(oid, draft=True, extras=[dict(name="Secret internal charge", qty=1, amount=7700, section=False)])
seen = page(link)
check("a change to a draft whose quote ended stays with the store", seen["quote"]["state"] == "ended" and seen["rows"] == [] and "Secret" not in json.dumps(seen), seen)
edit(oid, draft=True, extras=[])
owner("sendQuote", id=oid, email=False)
patch_order(oid, quote={**order(oid)["quote"], "until": day(0)})
check("on its last day it still counts", accept(link)[1]["status"] == "Reserved")
oid, link = quote(first=34)
edit(oid, note="Ring twice", draft=True)
check("a note does not change what was quoted", page(link)["quote"]["state"] == "open")
edit(oid, draft=True, lines=[{"id": chair, "qty": 12}])
seen = page(link)
check("another number of chairs does, and the page keeps the store's draft to itself", seen["quote"]["state"] == "changed" and seen["rows"] == [] and "2640" not in json.dumps(seen), seen)
check("the page says no dates or items either while the store works on it", not seen.get("start") and not seen.get("end") and seen["items"] == [], seen)
refused("so the old price cannot be accepted", "This quote changed. Refresh to see the new one.", accept(link, round=1, total=2200), (409,))
second = owner("sendQuote", id=oid)["quoteLink"]
refused("nor from a page that was open when the new one came", "This quote changed.", accept(link, round=1, total=2200), (409,))
check("the first link now leads to the new quote", page(link)["quote"]["round"] == 2 and page(link)["quote"]["total"] == 2640 == page(second)["quote"]["total"])
check("which can be accepted", accept(second)[1]["status"] == "Reserved" and total(order(oid)) == 2640)
oid, link = quote(first=35)
again = owner("sendQuote", id=oid, email=False)
check("another link to the same quote sends nothing and leaves it as it is", again["quoteLink"] != link and mails("quoted", oid) == 1 and order(oid)["quote"]["round"] == 1 and page(link)["quote"]["state"] == page(again["quoteLink"])["quote"]["state"] == "open")
settings(quotes="Beside", tax=2000, terms="Keep it clean.", upfront="Percentage", upfrontAmount=5000)
refused("a draft priced before the tax changed is not sent", "Prices, tax or discounts changed since this draft was saved.", call(a, "sendQuote", id=oid))
code, body = accept(link)
check("one accepted after that is on record and not reserved", code == 200 and body["quote"]["state"] == "accepted" and order(oid)["status"] == "Draft" and "Prices changed after the quote was sent" in order(oid)["quote"]["problem"], (code, body, order(oid)["quote"]))
check("the customer hears that the store will confirm, the store why", mails("accepted", oid) == 1 and mails("reserved", oid) == 0 and "Prices changed" in sql(f"select body from jobs where space='{space}' and recipient='{email}' and subject like '%Quote accepted · booking #{oid}'"))
check("they can read what they accepted", sum(r["amount"] for r in page(link)["rows"]) == 2200, page(link))
settings(quotes="Beside", tax=1000, terms="Keep it clean.", upfront="Percentage", upfrontAmount=5000)
edit(oid, draft=True, extras=[dict(name="Secret internal charge", qty=1, amount=7700, section=False)])
seen = page(link)
check("but not what the store then writes on its draft", seen["rows"] == [] and not seen.get("start") and "Secret" not in json.dumps(seen) and seen["quote"]["state"] == "accepted", seen)
edit(oid, draft=True, extras=[])
settings(quotes="Beside", tax=2000, terms="Keep it clean.", upfront="Percentage", upfrontAmount=5000)
check("tapping again repeats none of it", accept(link, round=1, total=2200)[0] == 200 and mails("accepted", oid) == 1)
settings(quotes="Beside", tax=1000, terms="Keep it clean.", upfront="Percentage", upfrontAmount=5000)
edit(oid, draft=True)
link = owner("sendQuote", id=oid)["quoteLink"]
check("sent once more, it can be accepted", accept(link)[1]["status"] == "Reserved", order(oid)["quote"])
one, first_link = quote({"Tent": 2}, first=36)
two, second_link = quote({"Tent": 2}, first=36)
with concurrent.futures.ThreadPoolExecutor(2) as pool:
    codes = list(pool.map(lambda v: accept(v, round=1, total=44000)[1], [first_link, second_link]))
states = sorted(order(v)["status"] for v in (one, two))
check("two customers accept quotes for the last tents: one gets them", states == ["Draft", "Reserved"] and sorted(mails("accepted", v) for v in (one, two)) == [0, 1], (states, codes))
late = next(v for v in (one, two) if order(v)["status"] == "Draft")
check("and the store reads what is not free", "Tent" in order(late)["quote"]["problem"], order(late)["quote"])
oid, link = quote(first=37)
owner("status", id=oid, status="Reserved")
code, body = accept(link, round=1, total=2200)
check("a draft the store reserved by hand meanwhile: the page of the booking", code == 200 and body["status"] == "Reserved" and mails("reserved", oid) == 1, (code, body.get("status")))
check("they pay first what the quote said", order(oid)["quote"]["now"] == order(oid).get("upfront") == 1100, order(oid))
oid, link = quote(first=37)
settings(quotes="Beside", tax=2000, terms="Keep it clean.", upfront="Percentage", upfrontAmount=5000)
refused("the store cannot reserve it by hand at another price than the customer was sent", "It says $22 and would now be $24. Press “Edit order” to choose which of the two it gets, and reserve it there.", call(a, "status", id=oid, status="Reserved"))
check("and it stays the draft it was", order(oid)["status"] == "Draft" and total(order(oid)) == 2200 and mails("reserved", oid) == 0, order(oid))
edit(oid, draft=True, today=True)
owner("status", id=oid, status="Reserved")
check("saved at the new price, it can", total(order(oid)) == 2400 and page(link)["total"] == 2400, total(order(oid)))
settings(quotes="Beside", tax=1000, terms="Keep it clean.", upfront="Percentage", upfrontAmount=5000)
oid = booked({"Chair": 10}, first=37, quote=True)
owner("payment", id=oid, amount=500, method="Cash")
link = owner("sendQuote", id=oid)["quoteLink"]
check("what was paid before the quote comes off, in the email and on the page", page(link)["quote"]["now"] == 1700 and page(link)["paid"] == 500 and "Already paid: USD 5.00" in mail("quoted", oid) and "To pay after you accept: USD 17.00" in mail("quoted", oid), (page(link), mail("quoted", oid)))
owner("status", id=oid, status="Canceled", keep="Keep")
oid = booked({"Chair": 1}, first=38, quote=True)
patch_order(oid, start=day(-2), end=day(-1))
refused("a rental that began already", "This rental starts in the past. Change its dates first.", call(a, "sendQuote", id=oid))
code, body = book({"Chair": 1}, first=38, draft=True)
oid = body["orders"][0]["id"]
person_mail = "pat@example.com"
check("the store's own draft can be sent too", call(a, "sendQuote", id=oid)[0] == 200 and mails("quoted", oid) == 1)
refused("but not declined: nobody asked", "not open any more", call(a, "declineQuote", id=oid))
owner("customer", name="No Mail")
nomail = next(p["id"] for p in staff()["people"] if p["name"] == "No Mail")
oid = book({"Chair": 1}, first=38, draft=True, c=nomail)[1]["orders"][0]["id"]
refused("without an email address there is only the link", "Make a link instead", call(a, "sendQuote", id=oid))
check("which works", accept(owner("sendQuote", id=oid, email=False)["quoteLink"])[1]["status"] == "Reserved")

# ------------------------------------------------------------------ Quotes: declining
owner("rules", name="Ask why", event="Canceled", action="Create task", text="Call them", enabled=True)
oid = booked({"Chair": 3}, first=39, quote=True)
code, body = call(login["Clerk"], "declineQuote", id=oid, message="We are at a wedding.")
o = order(oid)
check("declined: canceled, with one email that has the store's words", code == 200 and o["status"] == "Canceled" and o["declined"]["message"] == "We are at a wedding." and mails("refused", oid) == 1 and mails("canceled", oid) == 0 and "We are at a wedding." in mail("refused", oid), (code, body.get("error"), mails("refused", oid)))
check("an automation for canceled bookings leaves it alone", not [t for t in staff()["tasks"] if t["order"] == oid], staff()["tasks"])
patch("{rules}", [])
refused("only once", "not open any more", call(a, "declineQuote", id=oid))
oid = booked({"Chair": 3}, first=39, quote=True)
owner("declineQuote", id=oid, email=False)
check("or without an email", mails("refused", oid) == 0 and order(oid)["status"] == "Canceled")
oid, link = quote(first=39)
owner("declineQuote", id=oid)
check("a declined quote cannot be accepted", accept(link, round=1, total=2200)[1]["status"] == "Canceled" and order(oid)["status"] == "Canceled")
mine = booked({"Chair": 2}, s=sam, first=41, quote=True)
listed = lambda: next(v for v in shop(sam)["profile"]["orders"] if v["id"] == mine)
steps = [(listed()["asking"], listed()["total"])]
from_account = lambda s, oid: s.post(url + path, json=dict(op="payPage", id=oid))
check("a request the store has not priced yet has no page to accept it on", not listed()["accept"] and from_account(sam, mine).status_code == 404, from_account(sam, mine).text)
owner("sendQuote", id=mine)
steps.append((listed()["asking"], listed()["total"]))
r = from_account(sam, mine)
seen = page(r.json().get("url", "#0.x")) if r.ok else {}
check("the quote that came can be opened from the account, and the page of that link accepts it", listed()["accept"] and r.ok and seen["quote"]["state"] == "open" and seen["quote"]["total"] == listed()["total"] == sum(v["amount"] for v in listed()["lines"] + listed()["more"]), (r.text, seen, listed()))
check("by nobody else", [from_account(v, mine).status_code for v in (guest, new())] == [404, 404])
edit(mine, draft=True, lines=[{"id": chair, "qty": 50}])
steps.append((listed()["asking"], listed()["total"]))
check("not while the store changes it, and what it wrote there stays with it", not listed()["accept"] and from_account(sam, mine).status_code == 404 and "amount" not in json.dumps(listed()), listed())
owner("declineQuote", id=mine)
steps.append((listed()["asking"], listed()["status"]))
check("the customer's own list follows it, with a price once there is one", steps == [("Quote requested", None), ("Quote sent, see your email", 440), ("The store is changing your quote", None), ("Declined", "Canceled")], steps)
check("nor is the mark that tells its bookings apart in QuickBooks", order(mine)["mark"] not in json.dumps(shop(sam)))
check("the store's own drafts are not on it", all(v["status"] != "Draft" for v in shop(sam)["profile"]["orders"]))

# ------------------------------------------------------------------ Limit: a day that is full
for o in staff()["orders"]:
    if o["status"] in ("Requested", "Reserved", "Draft"):
        owner("status", id=o["id"], status="Canceled")
LIMIT = dict(counts="Bookings", back=False, day=2, slot=None, minutes=60, dates=[])
limited = lambda **kw: settings(quotes="Beside", upfront="Nothing", limit=json.dumps({**LIMIT, **kw}))
check("the limit is saved as entered", limited()["settings"]["limit"] == LIMIT, staff()["settings"]["limit"])
owner("settings", **FORM)
check("and stays when a page from before saves", staff()["settings"]["limit"] == LIMIT, staff()["settings"]["limit"])
limited()
first, second = booked({"Chair": 1}, first=50), booked({"Chair": 1}, first=50)
full = datetime.date.fromisoformat(day(50))
name = full.strftime("%a, %b ") + str(full.day)
refused("two bookings pass, the third is told the day is full", name + " is fully booked. Choose another day.", ask({"Chair": 1}, first=50))
refused("a hold as well", "is fully booked", hold(first=50))
check("a request for a quote is welcome", ask({"Chair": 1}, first=50, quote=True)[0] == 200)
refused("staff are told the numbers", name + " is full: 2 of 2 jobs. Tick “Take it anyway” to add one more.", book({"Chair": 1}, first=50))
code, body = book({"Chair": 1}, first=50, over=True)
third = body["orders"][0]["id"]
check("and can take it anyway", code == 200 and order(third)["over"] is True)
code, body = edit(third, note="Gate code 4")
check("a note on an order of a full day is no new job", code == 200 and order(third)["over"] is True, body.get("error"))
other = book({"Chair": 1}, first=51)[1]["orders"][0]["id"]
refused("moving another one onto it is", " is full: 3 jobs, and you take 2.", edit(other, start=day(50), end=day(51)))
check("an order that did not need the tick has none", not order(other).get("over"))
seen = shop()
check("the store page knows which day is full and not how many there are", day(50) in seen["limit"]["full"] and "limit" not in seen["settings"] and not set(seen["limit"]) - {"counts", "back", "pickup", "full", "closed", "busy"}, seen["limit"])
draft = book({"Chair": 1}, first=50, draft=True)[1]["orders"][0]["id"]
refused("a draft is reserved only past the limit", " is full: 3 jobs, and you take 2. Edit the order and tick “Take it anyway” to add one more.", call(a, "status", id=draft, status="Reserved"))
edit(draft, draft=True, over=True)
check("with the tick on the draft it is", call(a, "status", id=draft, status="Reserved")[0] == 200)
oid, link = quote({"Chair": 1}, first=50)
body = accept(link)[1]
check("a quote accepted for a full day waits for the store", body["quote"]["state"] == "accepted" and " is full: 4 jobs, and you take 2." in order(oid)["quote"]["problem"] and mails("accepted", oid) == 1, order(oid)["quote"])
for v in (first, second, third):
    owner("status", id=v, status="Canceled")
check("canceling opens the day again", ask({"Chair": 1}, first=50)[0] == 200)
limited(day=None, dates=[dict(**{"from": day(55), "to": day(56), "most": 0})])
refused("a day that takes no jobs", "We take no bookings for ", ask({"Chair": 1}, first=55))
refused("takes no quote requests either", "We take no bookings for ", ask({"Chair": 1}, first=55, quote=True))

# A day with no deliveries left has none for an item that is only delivered, however it is asked for.
brought = dict(delivery=True, address="1 Main St")
owner("product", **{**item("Tent"), "deliveryOnly": True})
limited(day=1, counts="Deliveries")
check("the last delivery of a day", ask({"Chair": 1}, first=53, charges=0, feeSeen=1000, **brought)[0] == 200)
on = named(53)
code, body = ask({"Chair": 1}, first=53, **brought)
check("chairs can still be picked up", body.get("error") == f"No deliveries left on {on}. Choose another day, or pick up your order." and ask({"Chair": 1}, first=53)[0] == 200, body.get("error"))
code, body = ask({"Chair": 1, "Tent": 1}, first=53, **brought)
check("a cart with the tent cannot, and is not told so", body.get("error") == f"No deliveries left on {on}. Choose another day.", body.get("error"))
refused("sent as a pickup, it hears why that is none", "Tent is delivery only. Choose delivery and enter an address.", ask({"Tent": 1}, first=53))
check("the next day has a delivery for it", ask({"Tent": 1}, first=54, **brought)[0] == 200)
limited(day=None, dates=[dict(**{"from": day(55), "to": day(56), "most": 0})], counts="Deliveries")
code, body = ask({"Tent": 1}, first=55, **brought)
check("a day without deliveries is closed for it", body.get("error") == f"No deliveries on {named(55)}. Choose another day.", body.get("error"))
# What staff priced as a pickup, the customer can accept: nobody asks them to have it delivered.
code, body = book({"Tent": 1}, first=33, draft=True, delivery=False)
pickup = body["orders"][0]["id"]
code, body = call(a, "sendQuote", id=pickup, message="")
link = body["quoteLink"]
code, body = accept(link)
check("a quote for a pickup of it is accepted", code == 200 and order(pickup)["status"] == "Reserved" and order(pickup)["delivery"] is False, (code, body))
owner("status", id=pickup, status="Canceled")
owner("product", **{**item("Tent"), "deliveryOnly": False})

# ------------------------------------------------------------------ Limit: holds and times
limited(day=1)
check("a hold takes the place", hold(first=57)[0] == 200)
refused("for everybody else", "is fully booked", ask({"Chair": 1}, first=57))
check("but not for who holds it", day(57) not in shop(sam)["limit"]["full"] and day(57) in shop()["limit"]["full"])
sql(f"update spaces set data=jsonb_set(core_load(id,data),'{{holds,0,until}}','1') where id='{space}'")
check("one that ran out frees it", ask({"Chair": 1}, first=57)[0] == 200)
hold(first=58)
check("who holds it can book it", ask({"Chair": 1}, s=sam, first=58)[0] == 200)
limited(day=None, slot=1)
at = lambda time, first=59, **kw: ask({"Chair": 1}, first=first, last=first, timed=True, fromTime=time, toTime="20:00", **kw)
check("one start an hour: 10:00 is taken, 10:59 refused, 11:00 free", at("10:00")[0] == 200 and "10:59 AM on" in at("10:59")[1].get("error", "") and at("11:00")[0] == 200)

# ------------------------------------------------------------------ Limit: two customers, one place
limited(day=1)


def race(n):
    visitors = [new(), new()]
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        return sorted(pool.map(lambda s: s.post(url + path, json=dict(op="request", lines=[dict(public_chair, qty=1)], start=day(70 + n), end=day(71 + n), name="Race", email=f"race{next(who)}@example.com")).status_code, visitors))


public_chair = public("Chair")
rounds = [race(n) for n in range(10)]
check("two post for the last place at the same moment, ten times: one gets it each time", rounds == [[200, 400]] * 10, rounds)
days = [o["start"] for o in staff()["orders"] if o["status"] == "Requested" and o["start"] >= day(70)]
check("and the days have one booking each", len(days) == len(set(days)) == 10, len(days))

# ------------------------------------------------------------------ The rehearsal
settings(quotes="Instead", questions=json.dumps([PHOTO, QUESTIONS[3]]), limit=json.dumps({**LIMIT, "day": 1, "dates": [dict(**{"from": day(80), "to": day(80), "most": 0})]}))
code, body = call(a, "trialOrder", start=day(80), end=day(81))
check("the rehearsal passes with a photo question, quotes only and a closed day, and prices the answers", code == 200 and body["test"]["rate"] == round((next(p for p in staff()["products"] if p["visible"])["rate"] + 500) * 1), (code, body))

# ------------------------------------------------------------------ Where addresses are typed
config = lambda **kw: sql(f"update spaces set config=config||'{json.dumps(kw)}' where id='{space}'")
seen = {}
for country in ("UK", "Canada", "", "Atlantis"):
    config(country=country)
    seen[country] = (shop()["country"], staff()["workspace"]["country"])
check("an address starts in the store's country, however it is written, in that of its money, or in none",
      seen == {"UK": ("Britain (UK)",) * 2, "Canada": ("Canada",) * 2, "": ("United States",) * 2, "Atlantis": ("",) * 2}, seen)

shutil.rmtree(folder)
print(f"{sum(results)}/{len(results)} checkout checks passed")
sys.exit(0 if all(results) else 1)
