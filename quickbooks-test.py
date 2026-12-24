"""QuickBooks through the running app and the real worker, against a stand-in that keeps books
the way Intuit's documentation says (quickbooks-fixture.mjs, port 3201). Run by
quickbooks-qa.sh, which then lets random bookings live through crashes (quickbooks-lives.mjs).
What a booking looks like in QuickBooks is in books-test.mjs."""
import json, os, re, signal, sys, threading, time
from zoneinfo import ZoneInfo

exec(open("publishing.py").read().split("if __name__")[0])
results = []
STAND = "http://127.0.0.1:3201"
LOG = os.environ["QUICKBOOKS_LOG"]
A, B, C = "9130350000000001", "9130350000000002", "9130350000000003"


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:900]))


def stand(path, body=None, **kw):
    r = requests.post(STAND + "/__" + path, json=body if body is not None else kw)
    assert r.ok, (path, r.text)
    return r.json()


ok = lambda **kw: stand("mode", {"mode": "ok", **kw})
books = lambda realm=A: requests.get(STAND + "/__books?realm=" + realm).json()
log = lambda: requests.get(STAND + "/__log").json()
writes = lambda: [r for r in log() if r.get("realm") and r["method"] == "POST"]


def call(s, op, where="/quickbooks", **kw):
    if where == "/api":
        kw = {"workspace": get(s, "/api")["workspace"]["space"], "rev": get(s, "/api")["rev"], **kw}
    r = s.post(url + where, json={"op": op, **kw})
    return r.status_code, r.json()


def qb(op, s=None, status=200, **kw):
    sql("delete from limits")  # a person takes more time than this
    code, body = call(s or a, op, **kw)
    assert code == status, (op, code, body)
    return body


def refused(what, words, code, s, op, **kw):
    got, body = call(s, op, **kw)
    check(what, got == code and words in body.get("error", ""), (got, body))


def owner(op, **kw):
    code, body = call(a, op, "/api", **kw)
    assert code == 200, (op, code, body)
    return body


see = lambda s=None, **kw: (s or a).get(url + "/quickbooks", params=kw).json()
card = lambda s=None: get(s or a, "/connections")["cards"].get("quickbooks")
row = lambda oid: next((r for r in see(q=str(oid))["rows"] if r["booking"] == oid), None)
connection = lambda what, where=None: sql(f"select {what} from quickbooks where space='{where or space}'")
order = lambda oid: next(o for o in get(a, "/api")["orders"] if o["id"] == oid)
# Straight into the table: the team of this store is too large for the smallest plan.
plan = lambda name: sql(f"update spaces set plan='{name}' where id='{space}'")
# The store's own day. In the evening in New York it is tomorrow already in London.
today = datetime.datetime.now(ZoneInfo("America/New_York")).date()
day = lambda n: str(today + datetime.timedelta(days=n))


def env(**kw):
    e = {k: v for k, v in os.environ.items() if not k.startswith("RESEND")}
    return {**e, "RELAY_RUNTIME": "1", **kw}


said = []


def worker():
    p = subprocess.run(["node", "--no-warnings", "server/worker.mjs", "--once"], env=env(), capture_output=True, text=True, timeout=300)
    said.append(p.stderr + p.stdout)
    assert p.returncode == 0, p.stderr
    return p.stderr


def later(where=None):
    """The quarter of an hour after a change is over, and so is every wait after a silence."""
    where = where or space
    sql(f"update quickbooks set retry=null where space='{where}'")
    sql(f"update quickbooks_bookings set due=now() where space='{where}' and status='waiting'")


def sync(where=None, rounds=30):
    where = where or space
    for _ in range(rounds):
        worker()
        if sql(f"select count(*) from quickbooks_bookings where space='{where}' and status='waiting'") == "0":
            return
        later(where)
        if connection("state", where) != "on":
            return


number = re.compile(r"^(?:Voided - )?Relay booking (\d+)(?=,|\.|$)")
about = lambda v, oid: (number.match(v.get("PrivateNote") or "") or [0, 0])[1] == str(oid)
live = lambda list: [v for v in list if not (v.get("PrivateNote") or "").startswith("Voided")]


def held(oid, realm=A):
    """What QuickBooks holds of a booking: [invoice], [payments], [refund receipts]."""
    b = books(realm)
    return [v for v in live(b["Invoice"]) if about(v, oid)], [v for v in b["Payment"] if about(v, oid)], [v for v in b["RefundReceipt"] if about(v, oid)]


amounts = lambda list: sorted(round(v["TotalAmt"] * 100) for v in list)
taxes = lambda list: sum(round((v.get("TxnTaxDetail") or {}).get("TotalTax", 0) * 100) for v in list)


def js(code, value=None):
    out = subprocess.run(["node", "--no-warnings", "--input-type=module", "-e",
                          "import * as lib from './app/lib.js'; import * as figures from './app/figures.js'; import fs from 'node:fs';"
                          f"const v = JSON.parse(fs.readFileSync(0, 'utf8')); console.log(JSON.stringify((() => {{ {code} }})()))"],
                         input=json.dumps(value), capture_output=True, text=True)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


def right(oid, realm=A):
    """One invoice; what is open on it is what Relay says is owed; every amount once."""
    o, (invoice, payments, refunds) = order(oid), held(oid, realm)
    rows = [p["amount"] for p in o["payments"]]
    due = js("return lib.total(v) - v.paid", o)
    return (len(invoice) == 1 and amounts(payments) == sorted(n for n in rows if n > 0) and amounts(refunds) == sorted(-n for n in rows if n < 0)
            and round(invoice[0]["Balance"] * 100) == due and taxes(invoice) - taxes(refunds) == js("return lib.tax(v)", o)
            and all(p["Line"][0]["LinkedTxn"][0]["TxnId"] == invoice[0]["Id"] for p in payments))


# ------------------------------------------------------------------ A store with some bookings
stand("reset")
sql("delete from quickbooks")  # what a run that failed has left
publish(run("preflight"))
plan("Growth")
base = dict(name="Gather Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, email=email, accounts="Off", policy="No deposit", taxRate=8.875,
            **{"day" + str(i): True for i in range(7)})
owner("settings", **base)
for who in ("Dana Cole", "Paper Moon", "Sam 100% Ortiz"):
    owner("customer", name=who, email=who.split()[0].lower() + email, phone="727 555 0101")
person = {p["name"]: p["id"] for p in get(a, "/api")["people"]}
owner("product", name="Chair", rate=1000, stock=5000, basis="Fixed", visible=True)
chair = next(p["id"] for p in get(a, "/api")["products"] if p["name"] == "Chair")


def book(who="Dana Cole", first=0, chairs=10, **kw):
    """Unpaid, a booking goes over on its first day. One that starts later goes over once it is paid."""
    body = owner("order", c=person[who], start=day(first), end=day(first + 1), lines=[{"id": chair, "qty": chairs}], **kw)
    return body["orders"][0]["id"]


def pay(oid, cents, **kw):
    owner("payment", id=oid, amount=cents, method=kw.pop("method", "Cash"), **kw)


login = {}
plan("Pro")
for role in ("Manager", "Clerk", "Crew", "Viewer"):
    post(a, "invite", email=role.lower() + email, space=space, role=role)
    s = login[role] = new()
    post(s, "accept", key=key(role.lower() + email), password=pw)
plan("Growth")
manager = login["Manager"]
b, bmail = new(), "b" + email
post(b, "signup", email=bmail, name="Other", slug="b" + prefix)
post(b, "accept", key=key(bmail), password=pw)
space2 = get(b)["space"]

one_, two_ = book(first=1), book("Paper Moon", 2, 20)
pay(one_, 5000)
pay(two_, 21775, method="Check")

# ------------------------------------------------------------------ Who may see and do what
for role in ("Clerk", "Crew", "Viewer"):
    check(f"{role}: no page and no button", login[role].get(url + "/quickbooks").status_code == 403
          and all(call(login[role], op)[0] == 403 for op in ("connect", "start", "now", "leave", "disconnect")))
check("nobody without a login", new().get(url + "/quickbooks").status_code == 401 and call(new(), "now")[0] == 401)
other = requests.post(url + "/quickbooks", json={"op": "connect"}, cookies=a.cookies, headers={"Origin": "https://example.com"})
check("no other website can press a button", other.status_code == 403, other.text)
for op in ("connect", "save", "start", "pause", "check", "disconnect"):
    refused(f"a manager cannot {op}", "Your role cannot do this.", 403, manager, op)
check("the card says what it does before it is connected", card()["state"] == "off" and card()["line"].startswith("Your bookings, payments"), card())
check("nothing is asked of Intuit for a store that is not connected", (worker(), log())[1] == [], log())
plan("Starter")
refused("Starter cannot connect", "part of the Growth plan", 409, a, "connect")
check("and its card is locked", card()["state"] == "locked", card())
plan("Growth")
refused("an op that is not one", "not available", 400, a, "constructor")
refused("a page of another business is refused", "Workspace changed", 409, a, "connect", space=space2)

# ------------------------------------------------------------------ Connecting


def go(s=None, start=None, realm=A, **mode):
    """Presses the button, signs in at the stand-in and comes back. Returns (word, address of the return)."""
    s = s or a
    stand("mode", {"mode": mode.pop("mode", "ok"), "realm": realm, **mode})
    where = start or qb("connect", s)["url"]
    back = requests.get(where, allow_redirects=False).headers["Location"]
    ok()
    return land(s, back), back


def land(s, back):
    r = s.get(back, allow_redirects=False)
    assert r.status_code == 302 and r.headers["Cache-Control"] == "no-store" and not r.text, (r.status_code, r.text)
    to = r.headers["Location"]
    assert to.startswith(url + "/") and to.endswith("#Connections") and "code" not in to and "state=" not in to, to
    return to[len(url) + 1:].removesuffix("#Connections").removeprefix("?quickbooks=")


started = qb("connect")["url"]
check("the button leads to Intuit with a secret of its own", "scope=com.intuit.quickbooks.accounting" in started and len(re.search(r"state=([0-9a-f]+)", started)[1]) >= 32
      and re.search(r"state=([0-9a-f]+)", started)[1] not in sql("select nonce from quickbooks"), started)
check("saying no there is told as such", go(start=started, mode="signin")[0] == "denied")
check("and connects nothing", connection("state") == "off" and card()["state"] == "off")
word, back = go()
check("a yes connects the company", word == "connected" and connection("state") == "setup", word)
check("the way back works once, and a phone that asks again is told how it stands", land(a, back) == "connected" and connection("state") == "setup" and books()["grants"] == ["live"])
check("an address without anything goes to the page", land(a, url + "/quickbooks/return") == "")
qb("disconnect")
check("disconnecting takes the access back at Intuit", books()["grants"] == ["revoked"])
start = qb("connect")["url"]
stand("mode", {"mode": "ok", "realm": A})
back = requests.get(start, allow_redirects=False).headers["Location"]
ok()
check("a stranger cannot use the way back", land(new(), back) == "failed")
check("nor a manager", land(manager, back) == "failed")
check("nor another owner", land(b, back) == "expired")
check("nor a made-up secret", land(a, re.sub(r"state=\w+", "state=" + "0" * 64, back)) == "expired")
sql(f"update quickbooks set nonce_until=now() where space='{space}'")
check("nor after ten minutes", land(a, back) == "expired")
check("none of these used the code", books()["grants"] == ["revoked"] and connection("state") == "off", books()["grants"])
stand("prefs", {"realm": C, "country": "CA"})
check("a company outside the United States is refused", go(realm=C)[0] == "country" and connection("state") == "off")
check("and its access given back", books(C)["grants"] == ["revoked"], books(C)["grants"])
stand("prefs", {"realm": C, "country": "US", "home": "CAD"})
check("and one with its books in another currency", go(realm=C)[0] == "currency" and connection("state,realm,tokens") == "off||")
stand("mode", {"mode": "ok", "realm": A})
back = requests.get(qb("connect")["url"], allow_redirects=False).headers["Location"]
stand("mode", {"mode": "down"})
check("QuickBooks down while connecting is told", land(a, back) == "failed" and connection("state") == "off")
ok()

go()
v = see()
check("the questions come with answers to press on", v["settings"] == {"since": str(today), "income": "2", "deposit": "4", "tax": "3"}, v["settings"])
check("only accounts and rates that fit are offered", [x["name"] for x in v["choices"]["income"]] == ["Rental Income", "Services"]
      and [x["name"] for x in v["choices"]["deposit"]] == ["Undeposited Funds", "Checking", "Inventory Asset"]
      and [x["name"] for x in v["choices"]["tax"]] == ["New York City", "Tampa"], v["choices"])
check("and how many bookings that is", v["count"] == 2 and v["taxed"] and v["company"] == "Sample Rentals LLC 001", v)
m = see(manager)
check("a manager sees no accounts, no answers and not whose sign-in it is", m["state"] == "setup" and not {"choices", "settings", "by"} & set(m) and v["by"] == email, m)
check("nothing is sent before the start", (worker(), writes())[1] == [] and card()["state"] == "waiting", writes())
good = dict(since=str(today), income="2", deposit="4", tax="3")
for name, bad in {"a day of three years ago": {"since": day(-1100)}, "a day two years ahead": {"since": day(800)}, "a day that is none": {"since": "2026-02-30"},
                  "no day": {"since": ""}, "an account that is not offered": {"income": "3"}, "a place that is none": {"deposit": "6"}, "a rate that is hidden": {"tax": "2"}}.items():
    code, body = call(a, "save", **{**good, **bad})
    check(f"{name} is refused", code == 400 and body["error"].startswith("Choose"), (code, body))
refused("a rate has to be chosen when there is tax", "Choose which QuickBooks tax rate", 400, a, "start", **{**good, "tax": ""})
check("a later day counts fewer", qb("save", **{**good, "since": day(2)})["count"] == 1)
check("an answer is kept at once", see()["settings"]["since"] == day(2))
check("an answer from a page that does not know better counts before the start only", call(a, "save", first=True, **{**good, "since": day(2)})[0] == 200)
check("and says so without a log line", "Changed the QuickBooks settings" not in sql(f"select string_agg(action,',') from audit where space='{space}'"))
qb("save", **good)

# ------------------------------------------------------------------ Sending
stand("log")
done = qb("start", **good)
check("starting sends at once", right(one_) and right(two_) and done["card"]["state"] == "on", (done, books()["Invoice"], writes()))
check("$100.00 and its tax are one invoice of $108.88", amounts(held(one_)[0]) == [10888] and held(one_)[0][0]["Balance"] == 58.88, held(one_))
check("with the day of the booking and no online payment", held(one_)[0][0]["TxnDate"] == day(1) and held(one_)[0][0]["AllowOnlineCreditCardPayment"] is False)
names = [v["DisplayName"] for v in books()["Customer"]]
check("a customer with a supplier's name gets one of their own", names == ["Dana Cole", f"Paper Moon (paper{email})"], names)
check("the products are Relay's", sorted(v["Name"] for v in books()["Item"]) == ["Rentals (Relay)"])
v = see()
refused("a page from before the start changes nothing any more", "changed in the meantime", 409, a, "save", first=True, **{**good, "since": day(-700)})
check("so nothing older goes over", connection("settings->>'since'") == str(today))
check("the page says so", v["counts"] == {"waiting": 0, "problem": 0, "sent": 2, "left": 0} and [r["total"] for r in v["rows"]] == [21775, 10888] and v["rows"][1]["name"] == "Dana Cole", v)
worker()
stand("log")
worker()
check("a quiet store asks QuickBooks nothing", log() == [], log())
refused("the income account stays once there are products", "products ending in (Relay)", 409, a, "save", **{**good, "income": "1"})
check("a manager sees the list too", len(see(manager)["rows"]) == 2 and card(manager)["state"] == "on")
pay(one_, 5888)
worker()
v = see()
check("a payment waits a quarter of an hour", v["counts"]["waiting"] == 1 and 800 < (datetime.datetime.fromisoformat(v["rows"][1]["due"].replace("Z", "+00:00")) - datetime.datetime.now(datetime.timezone.utc)).seconds < 901, v["rows"])
check("Send now does not wait", qb("now", manager)["message"] == "Everything is in QuickBooks" and right(one_), held(one_))
pay(one_, 4000, refund=True)
later()
sync()
check("a refund is a receipt with its share of the tax", amounts(held(one_)[2]) == [4000] and taxes(held(one_)[2]) == 326, held(one_)[2])
check("and the sale stays", amounts(held(one_)[0]) == [10888] and held(one_)[0][0]["Balance"] == 0)

# Changed, canceled with money kept, and a rain check.
later_ = book(first=3)
three = book()
worker()
later()
sync()
check("an unpaid booking goes over once its day has come", row(later_) is None and right(three), (row(later_), held(three)))
owner("order", id=three, c=person["Dana Cole"], start=day(4), end=day(5), lines=[{"id": chair, "qty": 12}])
later()
sync()
check("a changed booking changes its invoice", amounts(held(three)[0]) == [13065] and held(three)[0][0]["TxnDate"] == day(4) and len(books()["Invoice"]) == 3, held(three)[0])
owner("order", id=three, c=person["Sam 100% Ortiz"], start=day(4), end=day(5), lines=[{"id": chair, "qty": 12}])
later()
sync()
sam = next(v["Id"] for v in books()["Customer"] if v["DisplayName"].startswith("Sam"))
check("another customer on it too, while nothing was paid", held(three)[0][0]["CustomerRef"]["value"] == sam, held(three)[0])
owner("status", id=three, status="Canceled")
later()
sync()
check("canceled with nothing paid: the invoice is voided", held(three)[0] == [] and any(about(v, three) and v["TotalAmt"] == 0 for v in books()["Invoice"]), books()["Invoice"])
check("and the list shows it as done", row(three)["status"] == "sent" and row(three)["total"] == 0, row(three))

# ------------------------------------------------------------------ Silence, at every kind of request
for n, mode in enumerate(("500after", "cutafter", "duplicate")):
    # Each write in turn gets no answer although it was done: customer, invoice, payment, refund.
    for skip in range(4):
        who = f"Quiet {n}{skip}"
        owner("customer", name=who, email=f"quiet{n}{skip}{email}")
        person[who] = next(p["id"] for p in get(a, "/api")["people"] if p["name"] == who)
        oid = book(who, 5)
        pay(oid, 10888)
        pay(oid, 1000, refund=True)
        worker()
        later()
        # Only so many writes go well before one is left without an answer.
        stand("mode", {"mode": mode, "after": skip, "left": 1})
        worker()
        first = row(oid)["status"]
        ok()
        later()
        sync()
        inv, pays, refs = held(oid)
        people = [v for v in books()["Customer"] if v["DisplayName"] == who]
        check(f"{mode} on write {skip + 1}: one of each in the end", first == "waiting" and len(people) == len(inv) == 1 and amounts(pays) == [10888] and amounts(refs) == [1000], (first, len(people), inv, pays, refs))

oid = book()
worker()
stand("mode", {"mode": "down"})
later()
worker()
v = see()
check("QuickBooks down: the page says when Relay tries again", v["quiet"] and v["counts"]["waiting"] == 1 and v["counts"]["problem"] == 0, v)
check("and Send now says so in words", "QuickBooks is not answering" in qb("now")["message"])
stand("mode", {"mode": "429"})
later()
worker()
check("too many requests: a minute's rest", 30 < float(connection("extract(epoch from retry-now())")) <= 60)
stand("log")
worker()
check("in which nothing is asked", log() == [], log())
sql(f"update quickbooks set retry=null,choices=choices||'{{\"read\":\"2020-01-01T00:00:00Z\"}}' where space='{space}'")
stand("mode", {"mode": "429"})
worker()
check("also when it is the daily look that is one too many", 30 < float(connection("coalesce(extract(epoch from retry-now()),0)")) <= 60, connection("retry"))
ok()
later()
sync()
check("and then it goes over", right(oid))

# ------------------------------------------------------------------ Several at once, and one that dies
many = [book(first=7) for _ in range(6)]
for oid in many:
    pay(oid, 1000)
worker()
later()
stand("mode", {"mode": "slow", "ms": 40})
procs = [subprocess.Popen(["node", "--no-warnings", "server/worker.mjs", "--once"], env=env(), stderr=subprocess.PIPE, stdout=subprocess.PIPE, text=True) for _ in range(2)]
pressed = []
t = threading.Thread(target=lambda: pressed.append(call(manager, "now")))
t.start()
t.join()
said += [out for p in procs for out in p.communicate()]
ok()
later()
sync()
check("two workers and Send now at once: one of each", all(right(oid) for oid in many) and pressed[0][0] in (200, 409), (pressed, books()["wrong"]))
check("never two requests at the same time", books()["wrong"] == [], books()["wrong"])

oid = book(first=8)
pay(oid, 10888)
worker()
later()
stand("mode", {"mode": "hang", "after": 1, "left": 1})
p = subprocess.Popen(["node", "--no-warnings", "server/worker.mjs", "--once"], env=env(), stderr=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
for _ in range(100):
    time.sleep(0.1)
    if any(r.get("status") == "hung" for r in log()):
        break
p.send_signal(signal.SIGKILL)
p.wait()
check("a worker killed while QuickBooks does not answer leaves its note", sql(f"select flight->>'kind' from quickbooks_bookings where space='{space}' and booking={oid}") == "payment")
ok()
refused("until its three minutes are over nobody else sends", "Relay is sending right now. Try again in a minute.", 409, a, "now")
owner("order", id=oid, c=person["Dana Cole"], start=day(8), end=day(9), lines=[{"id": chair, "qty": 15}])
sql(f"update quickbooks set busy_until=now() where space='{space}'")
later()
sync()
check("then the payment is there once, on the invoice as it is now", right(oid) and amounts(held(oid)[0]) == [16331], held(oid))

# ------------------------------------------------------------------ Keys
stand("log")
stand("mode", {"expired": True})
sql(f"update quickbooks set access_until=now() where space='{space}'")
oid = book()
worker()
later()
procs = [subprocess.Popen(["node", "--no-warnings", "server/worker.mjs", "--once"], env=env(), stderr=subprocess.DEVNULL, stdout=subprocess.DEVNULL) for _ in range(2)]
call(a, "now")
[p.wait() for p in procs]
later()
sync()
check("a key that ran out is renewed once, by one of them", len([r for r in log() if r.get("type") == "refresh_token"]) == 1 and right(oid), [r for r in log() if r.get("type")])
stand("mode", {"expired": True})
oid = book()
worker()
later()
sync()
check("and one that ends early too", right(oid))
oid = book()
worker()
stand("mode", {"mode": "grant", "expired": True})
sql(f"update quickbooks set access_until=now() where space='{space}'")
for n in range(3):
    later()
    worker()
    if n < 2:
        check(f"a key refused, time {n + 1}, is no reason to give up", connection("state") == "on" and 800 < float(connection("extract(epoch from retry-now())")) <= 900, connection("state,retry"))
    if not n:
        refused("and Check again says so", "QuickBooks is not answering. Nothing is lost.", 409, a, "check")
        sql(f"update quickbooks set grants=1 where space='{space}'")
v = see()
check("after the third the owner has to connect again", v["state"] == "lost" and v["problem"]["text"] == "QuickBooks no longer lets Relay in. Connect again. Nothing is lost: 1 booking is waiting.", v["problem"])
mails = lambda: int(sql(f"select count(*) from jobs where recipient='{email}' and subject like '%QuickBooks needs a look'"))
check("and is written to once", mails() == 1 and card()["state"] == "problem", mails())
text = sql(f"select body from jobs where recipient='{email}' and subject like '%QuickBooks needs a look'")
check("with the reason and the way", "no longer lets Relay in" in text and url + "/#Connections" in text, text)
check("the menu shows that something needs attention", get(a, "/api")["workspace"]["connections"] == {"trouble": ["QuickBooks"]}, get(a, "/api")["workspace"].get("connections"))
refused("nothing can be sent then", "changed in the meantime", 409, a, "now")
count = len(books()["Invoice"])
word, _ = go()
later()
sync()
check("connecting again goes on where it stopped", word == "connected" and connection("state") == "on" and right(oid) and len(books()["Invoice"]) == count + 1, (word, connection("state")))

# ------------------------------------------------------------------ Changed by hand over there


def edit(oid, realm=A, entity="Invoice", **set_):
    v = (held(oid, realm)[["Invoice", "Payment", "RefundReceipt"].index(entity)])[0]
    return stand("edit", {"realm": realm, "entity": entity, "id": v["Id"], "set": set_ if set_ else None})


def redo(oid, chairs, first=0):
    owner("order", id=oid, c=order(oid)["c"], start=day(first), end=day(first + 1), lines=[{"id": chair, "qty": chairs}])
    worker()
    later()
    sync()


hand = book()
worker()
later()
sync()
edit(hand, TotalAmt=50, CustomerMemo={"value": "Thank you"})
redo(hand, 11)
r = row(hand)
check("an invoice changed there is left alone", r["status"] == "problem" and r["problem"] == "This invoice was changed in QuickBooks. Relay has $119.76." and held(hand)[0][0]["TotalAmt"] == 50, r)
check("and told once", mails() == 1 and card()["line"] == "1 booking needs a look.", (mails(), card()))
check("Try again alone changes nothing", qb("retry", booking=hand)["message"] == "1 booking needs a look" and held(hand)[0][0]["TotalAmt"] == 50)
check("Use Relay's version does", qb("replace", booking=hand)["message"] == "Everything is in QuickBooks" and right(hand), held(hand))
check("and keeps what the owner wrote on it", held(hand)[0][0].get("CustomerMemo") == {"value": "Thank you"}, held(hand)[0][0])
refused("a second press finds nothing to do", "changed in the meantime", 409, a, "replace", booking=hand)
edit(hand, TotalAmt=130.65, TxnDate=day(0))
redo(hand, 12)
check("one that was made right by hand is accepted", row(hand)["status"] == "sent")
gone = book()
worker()
later()
sync()
edit(gone)
redo(gone, 11)
check("one that was removed there is not made again", row(gone)["problem"] == "This invoice was removed in QuickBooks. Choose Leave it out if that is right." and held(gone)[0] == [], row(gone))
qb("leave", manager, booking=gone)
check("left out", row(gone)["status"] == "left" and card()["state"] == "on" and "Left booking %d out of QuickBooks" % gone in sql(f"select string_agg(action,',') from audit where space='{space}'"))
redo(gone, 9)
check("stays left out", row(gone)["status"] == "left" and held(gone)[0] == [])
new_ = book()
worker()
qb("leave", booking=new_)
pay(new_, 1000)
later()
sync()
check("also when it never went over", held(new_) == ([], [], []))
check("until it is sent after all", qb("send", booking=new_)["message"] == "Everything is in QuickBooks" and right(new_))
sql(f"""insert into quickbooks_bookings(space,realm_hash,booking,status,due) select space,realm_hash,900000+n,'waiting',now()+interval '1 day' from quickbooks,generate_series(1,40) n where space='{space}';
  update quickbooks_bookings set status='left' where space='{space}' and booking={new_}""")
m = qb("send", booking=new_)["message"]
check("with many waiting nobody is told that it takes minutes", m == "40 bookings go over one after another", m)
sql(f"delete from quickbooks_bookings where space='{space}' and booking>900000")
for bad in (new_, 999999, "1", None, {"a": 1}):
    refused(f"nothing to leave out for {bad}", "changed in the meantime", 409, a, "leave", booking=bad)

# ------------------------------------------------------------------ Books that are closed, wrong sums, deposits
oid = book(first=0)
pay(oid, 1000)
stand("prefs", {"realm": A, "closed": day(3)})
sync()
later()
sync()
inv, pays, _ = held(oid)
check("what falls in closed books goes on the day after, with its real day", inv[0]["TxnDate"] == day(4) and pays[0]["TxnDate"] == day(4) and "Real date" in pays[0]["PrivateNote"], (row(oid), inv, pays))
stand("prefs", {"realm": A, "closed": day(20)})
redo(oid, 11)
r = row(oid)
said_ = f"Change the invoice of booking {oid} there to $119.76, then choose Leave it out."
check("a change in closed books is the owner's", r["status"] == "problem" and r["problem"].startswith("Your books are closed up to ") and said_ in r["problem"], r)
stand("prefs", {"realm": A, "closed": ""})
sql(f"update quickbooks set choices=choices||'{{\"closed\":\"\"}}' where space='{space}'")
qb("retry")
check("once they are open again, Try all again does it", right(oid) and see()["counts"]["problem"] == 0, row(oid))
oid = book(first=13)
pay(oid, 10888)
worker()
later()
stand("mode", {"mode": "wrongtotal"})
stand("prefs", {"realm": A, "rate": 9.5})
worker()
r = row(oid)
check("another total than Relay's stops before the payment", r["problem"] == "QuickBooks worked out $109.50 and Relay has $108.88. Check the tax on this invoice there." and held(oid)[1] == [], (r, held(oid)))
ok()
qb("replace", booking=oid, status=409)
edit(oid, TotalAmt=108.88)
edit(oid, Balance=108.88)
qb("retry", booking=oid)
check("and goes on once it is right", held(oid)[1] and row(oid)["status"] == "sent" and len(held(oid)[0]) == 1, (row(oid), held(oid)))
part = book(first=14)
pay(part, 5000)
pay(part, 2000, refund=True, owed=False)
sync()
check("what is open there is what is left to pay, also after a refund that lowered the price", right(part) and held(part)[0][0]["Balance"] == 58.88, held(part))
dead = book(first=14)
pay(dead, 10888)
pay(dead, 2000, refund=True)
sync()


def patch(oid, change):
    """Changes a booking in the store as Stripe's messages do."""
    d = json.loads(sql(f"select core_load(id,data) from spaces where id='{space}'"))
    change(next(o for o in d["orders"] if o["id"] == oid))
    d["rev"] += 1
    sql("update spaces set data=$v$" + json.dumps(d) + f"$v$::jsonb where id='{space}'")


def failed(o):
    o["payments"][-1].update(reversed=True, refund="re_1", method="Stripe")
    o["payments"].append({"date": str(today), "method": "Stripe", "amount": 2000, "note": "Refund failed"})
    o["paid"] += 2000


stand("edit", {"realm": A, "entity": "RefundReceipt", "id": held(dead)[2][0]["Id"], "set": {"deposited": True}})
patch(dead, failed)
later()
sync()
r = row(dead)
check("a refund that failed but is in a bank deposit there is told", r["status"] == "problem" and r["problem"] == "A refund that did not go through is still in QuickBooks. Delete the $20 refund receipt there, then choose Leave it out.", r)
stand("edit", {"realm": A, "entity": "RefundReceipt", "id": held(dead)[2][0]["Id"], "set": None})
qb("retry", booking=dead)
check("and nothing more is done once it is gone", row(dead)["status"] == "sent" and held(dead)[2] == [])

# ------------------------------------------------------------------ The connection needs the owner
for mode, code, words, back in (("denied", "rights", "The person who connected QuickBooks cannot make changes", "go"), ("ended", "ended", "Its subscription may have ended", "check")):
    oid = book()
    worker()
    later()
    stand("mode", {"mode": mode})
    worker()
    v = see()
    check(f"{mode}: sending stops with the reason", v["state"] == "stuck" and v["problem"]["code"] == code and words in v["problem"]["text"] and v["counts"]["problem"] == 0, v["problem"])
    stand("log")
    worker()
    check(f"{mode}: and nothing more is asked", log() == [])
    ok()
    if back == "go":
        go()
    else:
        check("Check again puts it right", qb("check")["message"] == "Checked with QuickBooks" and connection("state") == "on")
    later()
    sync()
    check(f"{mode}: then the booking goes over", connection("state") == "on" and right(oid), row(oid))
    # The daily look at the accounts there can be refused too, with nothing to send.
    sql(f"update quickbooks set choices=choices||'{{\"read\":\"2020-01-01T00:00:00Z\"}}' where space='{space}'")
    stand("mode", {"mode": mode, "reads": True})
    worker()
    v = see()
    check(f"{mode}: also when only reading is refused", v["state"] == "stuck" and v["problem"]["code"] == code, (v["state"], v["problem"]))
    stand("log")
    later()
    worker()
    check(f"{mode}: which is not asked again every round", log() == [])
    ok()
    if back == "go":
        go()
    else:
        qb("check")
    later()
    sync()
stand("edit", {"realm": A, "entity": "Account", "id": "4", "set": {"Active": False}})
oid = far = book(first=16)
pay(oid, 500)
worker()
later()
sync()
v = see()
check("an account that is gone there is asked again", v["state"] == "stuck" and v["problem"]["code"] == "account", (v["state"], v["problem"], v["settings"]))
qb("check")
v = see()
check("with the ones there are", [x["id"] for x in v["choices"]["deposit"]] == ["3", "5"] and v["settings"]["deposit"] == "3" and v["state"] == "stuck", (v["state"], v["settings"]))
qb("save", **{**good, "deposit": "3"})
later()
sync()
check("and it goes on with the new one", connection("state") == "on" and right(oid) and held(oid)[1][0]["DepositToAccountRef"]["value"] == "3", (connection("state"), row(oid)))

# A customer removed there: matched again, or asked about when the invoice is theirs already.
dana = next(v for v in books()["Customer"] if v["DisplayName"] == "Dana Cole")
stand("edit", {"realm": A, "entity": "Customer", "id": dana["Id"], "set": {"Active": False, "DisplayName": "Dana Cole (deleted)"}})
oid = book()
worker()
later()
sync()
check("a customer that was removed there is made again", right(oid) and held(oid)[0][0]["CustomerRef"]["value"] != dana["Id"], (row(oid), held(oid)))

# Sales tax switched off there: a line of its own, and the owner's rate waits.
stand("prefs", {"realm": A, "tax": False})
qb("check")
oid = book()
worker()
later()
sync()
lines = held(oid)[0][0]["Line"]
check("sales tax off there: the tax is a line of its own", amounts(held(oid)[0]) == [10888] and [l["Amount"] for l in lines if l["DetailType"] == "SalesItemLineDetail"] == [100, 8.88], lines)
stand("prefs", {"realm": A, "tax": True})
qb("check")
stand("prefs", {"realm": A, "numbers": True})
qb("check")
oid = book()
worker()
later()
sync()
check("their own numbers are on: the booking's number is used", held(oid)[0][0]["DocNumber"] == f"R{oid}", held(oid)[0])
stand("edit", {"realm": A, "entity": "Invoice", "id": held(oid)[0][0]["Id"], "set": {"DocNumber": f"R{oid + 1}"}})
oid = book()
worker()
later()
sync()
check("and left to QuickBooks when it is taken", right(oid) and held(oid)[0][0].get("DocNumber") != f"R{oid}", held(oid)[0])
stand("prefs", {"realm": A, "numbers": False})

# ------------------------------------------------------------------ Pausing, the plan
qb("pause")
check("paused", card()["state"] == "paused" and card()["line"] == "Bookings wait here and go over when you turn it back on.", card())
refused("twice is told", "changed in the meantime", 409, a, "pause")
oid = book()
later()
worker()
check("bookings are listed and wait", row(oid)["status"] == "waiting" and held(oid)[0] == [])
qb("start")
later()
sync()
check("and go over when it is turned back on", right(oid))
plan("Starter")
oid = book()
stand("log")
worker()
later()
worker()
check("Starter: nothing goes over and nothing is lost", writes() == [] and card()["state"] == "paused" and card()["line"] == "Sending is part of Growth. Nothing is lost.", (writes(), card()))
check("Send now does not go around that", call(a, "now")[1].get("message") == "It goes over when Relay sends again" and writes() == [])
plan("Growth")
sync()
later()
sync()
check("back on Growth it catches up", right(oid), row(oid))

for words, change in {"a trial that is over": "state='trialing',trial=now()-interval '1 day'", "a suspended store": "suspended=true"}.items():
    before = sql(f"select state,coalesce(trial::text,'null'),suspended from spaces where id='{space}'").split("|")
    sql(f"update spaces set {change} where id='{space}'")
    stand("log")
    later()
    worker()
    check(f"{words}: nothing goes over, and it is not said to be the Starter plan's fault", writes() == [] and card()["state"] == "paused" and card()["line"] == "Your plan needs attention. Bookings wait here and nothing is lost.", card())
    qb("pause")
    refused(f"{words}: nor can it be turned on", "Your plan needs attention", 409, a, "start")
    sql(f"update spaces set state='{before[0]}',trial=nullif('{before[1]}','null')::timestamptz,suspended=false where id='{space}'")
    qb("start")

# The connection ends while the store has no plan for it: nothing the owner could press helps.
told = mails()
plan("Starter")
stand("mode", {"mode": "grant", "expired": True})
sql(f"update quickbooks set told=null,access_until=now(),choices=choices||'{{\"read\":\"2020-01-01T00:00:00Z\"}}' where space='{space}'")
for _ in range(3):
    later()
    worker()
ok()
check("a connection lost on Starter is nothing to write or to worry about", connection("state") == "lost" and mails() == told and card()["state"] == "paused" and card()["line"] == "Sending is part of Growth. Nothing is lost."
      and get(a, "/api")["workspace"]["connections"] == {"trouble": []}, (connection("state"), mails(), told, card()))
plan("Growth")
check("until the plan is back", card()["state"] == "problem" and "Connect again" in card()["line"], card())
go()
check("and connecting again goes on as before", connection("state") == "on")

# ------------------------------------------------------------------ What owners and customers do in the first weeks


def someone(name, mail="", **kw):
    owner("customer", name=name, email=mail, **kw)
    person[name] = next(p["id"] for p in get(a, "/api")["people"] if p["name"] == name)
    return name


def sent(who, cents=1000, **kw):
    oid = book(who, **kw)
    if cents:
        pay(oid, cents)
    worker()
    later()
    sync()
    return oid


# An address nobody at QuickBooks can put right must not hold up the money.
for n, mail in enumerate(("dana@example.com.", "dana@@example.com", "a@example.com,b@example.com", "<dana@example.com>", "x" * 95 + "@example.com", "dana@refused.example")):
    oid = sent(someone(f"Odd {n}", mail, phone="727 555 0101 after five, not on Sundays"))
    check(f"a booking with the address {mail[:28]} goes over without it", right(oid) and [c.get("PrimaryEmailAddr") for c in books()["Customer"] if c["DisplayName"].startswith(f"Odd {n}")] == [None], row(oid))
stand("mode", {"mode": "500after", "left": 1})
oid = book(someone("Quiet", "quiet@refused.example"))
worker()
later()
sync()
check("also when the first try got no answer", right(oid), row(oid))

# The owner picks another customer on the invoice, or makes one customer of two.
cust = lambda oid: held(oid)[0][0]["CustomerRef"]["value"]
other_ = lambda name: stand("edit", {"realm": A, "entity": "Customer", "id": "none", "set": {"DisplayName": name}})["Customer"]["Id"]


def put_on(oid, to):
    for entity, list_ in zip(("Invoice", "Payment", "RefundReceipt"), held(oid)):
        for v in list_:
            stand("edit", {"realm": A, "entity": entity, "id": v["Id"], "set": {"CustomerRef": {"value": to}}})


oid = sent(someone("Fay Moss", "fay@example.com"))
put_on(oid, club := other_("The Moss Club"))
pay(oid, 2000)
redo(oid, 12)
check("an invoice that was put on another customer there stays with them, and so does the money that follows", right(oid) and cust(oid) == club and {p["CustomerRef"]["value"] for p in held(oid)[1]} == {club}, (row(oid), held(oid)))
fay = next(c["Id"] for c in books()["Customer"] if c["DisplayName"] == "Fay Moss")
second = sent("Fay Moss")
put_on(second, both_ := other_("Moss family"))
stand("edit", {"realm": A, "entity": "Customer", "id": fay, "set": {"Active": False, "DisplayName": "Fay Moss (deleted)"}})
pay(second, 3000)
pay(second, 500, refund=True)
worker()
later()
sync()
inv, pays, refs = held(second)
check("the same when their customer is gone, as two were made one", row(second)["status"] == "sent" and amounts(pays) == [1000, 3000] and amounts(refs) == [500]
      and {v["CustomerRef"]["value"] for v in inv + pays + refs} == {both_}, (row(second), held(second)))
lone = sent("Fay Moss", 0)
stand("edit", {"realm": A, "entity": "Customer", "id": cust(lone), "set": {"Active": False, "DisplayName": "Gone (deleted)"}})
owner("order", id=lone, c=person["Sam 100% Ortiz"], start=str(today), end=day(1), lines=[{"id": chair, "qty": 9}])
worker()
later()
sync()
check("a booking for somebody else now does not need the customer that is gone", right(lone) and cust(lone) == sam, (row(lone), held(lone)))

# A company with several currencies: a customer there with another one cannot be used.
stand("prefs", {"realm": A, "multi": True})
stand("edit", {"realm": A, "entity": "Customer", "id": "none", "set": {"DisplayName": "Ana Roy", "PrimaryEmailAddr": {"Address": "ana@example.com"}, "CurrencyRef": {"value": "CAD"}}})
qb("check")
oid = sent(someone("Ana Roy", "ana@example.com"), 10888)
check("a customer there who is billed in another currency is not used", right(oid) and next(c["DisplayName"] for c in books()["Customer"] if c["Id"] == cust(oid)) == "Ana Roy (ana@example.com)", (row(oid), held(oid)))
stand("prefs", {"realm": A, "multi": False})
qb("check")

# Sales tax switched on or off there: nobody presses Check again for that.
stand("prefs", {"realm": A, "tax": False})
oid = sent("Dana Cole", 10888)
check("sales tax switched off there since the last look: put right at once", row(oid)["status"] == "sent" and amounts(held(oid)[0]) == amounts(held(oid)[1]) == [10888], (row(oid), held(oid)))
stand("prefs", {"realm": A, "tax": True})
qb("check")

# Books that were closed since: what to do there, for each thing that cannot be done from here.
oid = sent("Dana Cole", 10888)
pay(oid, 2000, refund=True)
gone_ = sent("Dana Cole", 0)
stand("prefs", {"realm": A, "closed": day(3)})
patch(oid, failed)
owner("status", id=gone_, status="Canceled")
worker()
later()
sync()
upto = "Your books are closed up to " + (today + datetime.timedelta(days=3)).strftime("%B %-d, %Y") + ". "
check("a refund that failed: its receipt has to go", row(oid)["problem"] == upto + "A refund did not go through: delete the $20 refund receipt there, then choose Leave it out." or held(oid)[2] == [], row(oid))
check("a canceled booking: its invoice has to be voided", row(gone_)["problem"] == upto + f"The booking is canceled: void the invoice of booking {gone_} there, then choose Leave it out.", row(gone_))
stand("prefs", {"realm": A, "closed": ""})
qb("check")
qb("retry")
check("and once the books are open again both are done from here", see()["counts"]["problem"] == 0 and held(gone_)[0] == held(oid)[2] == [], see()["rows"][:3])

# The income account is gone there while Relay's products are on it, and a new one is needed.
stand("edit", {"realm": A, "entity": "Account", "id": "2", "set": {"Active": False}})
owner("order", c=person["Dana Cole"], start=str(today), end=day(1), lines=[{"id": chair, "qty": 1}], fee=500, feeName="Cleaning")
oid = get(a, "/api")["orders"][0]["id"]
worker()
later()
sync()
v = see()
check("an income account that is gone can be chosen anew, from the list as it is now", v["state"] == "stuck" and v["problem"]["code"] == "account" and not v["locked"] and v["settings"]["income"] == "1" and [x["id"] for x in v["choices"]["income"]] == ["1"], (v["state"], v["problem"], v["settings"]))
qb("save", **v["settings"])
later()
sync()
check("and then it goes on", connection("state") == "on" and right(oid) and see()["locked"], (connection("state"), row(oid)))
stand("edit", {"realm": A, "entity": "Account", "id": "2", "set": {"Active": True}})
qb("check")
sql(f"update quickbooks set settings=settings||'{{\"since\":\"2020-05-01\",\"income\":\"2\"}}' where space='{space}'")
v = see()
check("a first day chosen years ago can stay when something else is changed", v["range"]["from"] == "2020-05-01" and qb("save", **v["settings"])["message"] == "Saved", v["range"])
refused("but not an earlier one", "Choose a first day", 400, a, "save", **{**v["settings"], "since": "2020-04-30"})
sql(f"update quickbooks set settings=settings||'{{\"since\":\"{today}\"}}' where space='{space}'")

# Anonymized before QuickBooks answered: the request with their name and email is not kept.
worker()
oid = book(someone("Una Voss", "una@example.com"))
worker()
later()
stand("mode", {"mode": "500after", "left": 1})
worker()
kept = lambda: "Una Voss" in sql(f"select coalesce(string_agg(b::text,''),'') from quickbooks_bookings b where space='{space}'")
before = kept()
owner("status", id=oid, status="Canceled")
owner("erase", id=person["Una Voss"])
check("a customer who is anonymized is in no request that waits for an answer", before and not kept())
sync()
check("and a canceled booking that never went over is not on the list", row(oid) is None, row(oid))

# Quote requests, and a question at checkout whose answer costs money.
owner("settings", **{**base, "quotes": "Beside", "questions": json.dumps([{"id": "ground", "ask": "Will it stand on concrete?", "kind": "Yes or no", "charge": {"amount": 1500}}])})


def asks(name):
    r = new().post(url + path, json=dict(op="request", quote=True, name=name, email=name.split()[0].lower() + email, phone="727 555 0123", lines=[{"id": chair, "qty": 10}],
                                         start=str(today), end=day(1), charges=1500, answers=[{"q": "ground", "value": "Yes"}]))
    assert r.ok, r.text
    return r.json()["receipt"]


wants, no = asks("Mia Price"), asks("Noah Away")
owner("status", id=no, status="Canceled")
worker()
later()
sync()
check("a quote request does not go over, nor one that was declined", [row(v) for v in (wants, no)] == [None, None] and held(wants)[0] == held(no)[0] == [] and not any(v["DisplayName"] in ("Mia Price", "Noah Away") for v in books()["Customer"]))
link = owner("sendQuote", id=wants)["quoteLink"].split("#")[1].split(".")
r = new().post(url + "/pay", json=dict(op="accept", slug=prefix, id=wants, key=link[1], name="Mia Price", accepted=True, round=1, total=order(wants)["quote"]["total"]))
assert r.ok, r.text
pay(wants, order(wants)["quote"]["total"])
worker()
later()
sync()
lines = lambda oid: {l.get("Description"): round(l["Amount"] * 100) for l in held(oid)[0][0]["Line"]}
check("once it is accepted it does, with the charge but not the answer", right(wants) and lines(wants).get("Checkout question") == 1500 and "oncrete" not in json.dumps(books()), held(wants))
for status in ("Out", "Returned"):
    owner("status", id=wants, status=status)
later()
sync()
stand("log")
before = books()
owner("erase", id=order(wants)["c"])
worker()
later()
sync()
check("erasing that customer changes nothing there", books()["Invoice"] == before["Invoice"] and row(wants)["status"] == "sent" and writes() == [], (row(wants), writes()))
owner("settings", **base)

# A backup from before the booking got another customer: its invoice is found, whoever it is for.
oid = sent("Dana Cole")
owner("order", id=oid, c=person["Sam 100% Ortiz"], start=str(today), end=day(1), lines=[{"id": chair, "qty": 10}])
was = [v["Id"] for v in held(oid)[0]]
sql(f"delete from quickbooks_bookings where space='{space}' and booking={oid}; update quickbooks set planned=null,settings=settings||'{{\"connected\":\"{today}\"}}' where space='{space}'")
stand("mode", {"mode": "ok", "forget": True})
sync()
later()
sync()
check("an invoice is found again by its day when the booking is for another customer now", [v["Id"] for v in held(oid)[0]] == was and right(oid), (was, row(oid), held(oid)))

# The whole database goes back, orders too, while QuickBooks has what was sent since: the
# owner gets to see each invoice that says something else. The statement is the README's.
def restored():
    sql(f"""update quickbooks set planned=null, settings=settings||jsonb_build_object('connected',to_char(now(),'YYYY-MM-DD'),'compare',0);
      update quickbooks_bookings set docs=jsonb_set(docs,'{{invoice,found}}','true') where docs ? 'invoice'""")


back, fine_ = sent("Dana Cole"), sent("Dana Cole")
old = sql(f"select docs from quickbooks_bookings where space='{space}' and booking={back}")
redo(back, 14)
newer = held(back)[0][0]["TotalAmt"]
was_ = order(back)
owner("order", id=back, c=was_["c"], start=was_["start"], end=was_["end"], lines=[{"id": chair, "qty": 10}])
sql(f"update quickbooks_bookings set status='sent',due=null,docs='{old}' where space='{space}' and booking={back}")
sql(f"update quickbooks set planned=null where space='{space}'")
sync()
check("a restored backup: without the statement nobody would know", row(back)["status"] == "sent" and held(back)[0][0]["TotalAmt"] == newer != 108.88, (row(back), newer))
restored()
stand("log")
later()
sync()
r = row(back)
check("with it the booking needs a look, and the others do not", r["status"] == "problem" and r["code"] == "hand" and "Relay has $108.88" in r["problem"] and row(fine_)["status"] == "sent" and see()["counts"]["problem"] == 1, r)
asked = [e["query"] for e in log() if " Id in (" in e.get("query", "")]
check("which takes one question for up to 100 invoices", len(asked) == 1 and asked[0].count(",") > 10, asked)
check("and is done once", sql(f"select settings ? 'compare' from quickbooks where space='{space}'") == "f")
qb("replace", booking=back)
check("Relay's version puts it right", right(back), row(back))

# ------------------------------------------------------------------ The list
v = see(status="left")
check("the list by state", [r["booking"] for r in v["rows"]] == [gone] and v["found"] == 1)
check("by number", [r["booking"] for r in see(q="#" + str(dead))["rows"]] == [dead])
check("by name, any letters of it", {r["booking"] for r in see(q="paper m")["rows"]} == {two_})
check("a percent sign is a percent sign", {r["booking"] for r in see(q="100%")["rows"]} == {three, lone, oid} and see(q="1_0")["rows"] == [])
check("odd questions do no harm", len(see(page="x", status="constructor", q="'")["rows"]) == 0 and see(page="-4")["page"] == 1)

# ------------------------------------------------------------------ Two businesses, disconnecting
sql(f"update spaces set plan='Growth' where id='{space2}'")
word, _ = go(b)
check("another business cannot use the same company", word == "taken" and connection("state", space2) == "off" and books()["grants"][-1] == "live", (word, books()["grants"]))
before = {k: len(books()[k]) for k in ("Customer", "Item", "Invoice", "Payment", "RefundReceipt")}
hashed = sql(f"select count(*) from quickbooks_bookings where space='{space}'")
qb("disconnect")
check("disconnecting forgets the keys and the company", connection("state,realm,tokens,company,who,access_until") == "off|||||" and books()["grants"][-2] == "revoked", (connection("state,realm,company,who"), books()["grants"]))
check("and keeps the list for the same company", sql(f"select count(*) from quickbooks_bookings where space='{space}'") == hashed and card()["state"] == "off")
refused("twice is told", "changed in the meantime", 409, a, "disconnect")
word, _ = go()
v = see()
check("the same company again brings the answers back", v["state"] == "setup" and v["settings"] == {**good, "deposit": "3"} and v["locked"], v["settings"])
qb("start", **v["settings"])
sync()
check("and nothing is sent twice", {k: len(books()[k]) for k in before} == before, before)
sql(f"update quickbooks set tokens='v1.'||repeat('A',60) where space='{space}'")
check("keys that cannot be read any more do not stop the owner from disconnecting", qb("disconnect")["card"]["state"] == "off")
word, _ = go(b)
check("now the other business can", word == "connected")
word, _ = go(realm=B)
v = see()
check("another company starts from nothing", v["state"] == "setup" and v["settings"]["since"] == str(today) and not v["locked"] and v["counts"] == {"waiting": 0, "problem": 0, "sent": 0, "left": 0}, v)
# This store found its own words meanwhile (app/words.js).
owner("words", words={"booking": "event", "bookings": "events"})
qb("start", **{**good, "since": day(15)})
sync()
check("and gets its own books", len(books(B)["Invoice"]) == 1 and right(far, B))
named = lambda realm: sorted(v["Name"] for v in books(realm)["Item"])
check("a product has the store's word for a booking", named(B) == ["Events (Relay)"], named(B))
stand("log")
owner("words", words={"booking": "party", "bookings": "parties"})
sync()
check("other words are no reason to send anything again", writes() == [] and card()["state"] == "on", writes())
redo(far, 12, 16)
check("and a product that is there keeps its name, for later changes too", right(far, B) and named(B) == ["Events (Relay)"], (named(B), row(far)))
owner("words", words={})
sync()
check("the company from before the words has Relay's names", "Rentals (Relay)" in named(A) and "Events (Relay)" not in named(A), named(A))

# ------------------------------------------------------------------ Nobody sees the keys
keys = [k for r in (A, B, C) for k in books(r)["keys"]]
seen = json.dumps(see()) + json.dumps(see(manager)) + a.get(url + "/connections").text + a.get(url + "/api").text + guest.get(url + path).text
stored = sql("select coalesce(string_agg(q::text,''),'') from quickbooks q") + sql(f"select coalesce(string_agg(action,''),'') from audit where space='{space}'") + sql(f"select data::text from spaces where id='{space}'") + sql(f"select coalesce(string_agg(body,''),'') from jobs where space='{space}'")
logs = open(LOG).read() + "".join(said)
check("no key of Intuit in a reply, the database, the audit list, an email or a log", len(keys) > 10 and not any(k in seen + stored + logs for k in keys))
check("nor the company's number", not any(r in seen + stored + logs for r in (A, B, C)), logs[-500:])
check("nor a customer in a log", not re.search(r"Dana|Ortiz|@example\.com", logs), re.findall(r".*(?:Dana|Ortiz|@example\.com).*", logs)[:3])
check("the public page knows nothing of it", "quickbooks" not in guest.get(url + path).text.lower())
check("the owner's page knows that names went there", get(a, "/api")["workspace"].get("quickbooks") is True and not get(manager, "/api")["workspace"].get("quickbooks"))
limited = [call(login["Viewer"], "now")[0] for _ in range(255)]
check("a flood of requests is stopped", 429 in limited, set(limited))
sql("delete from limits")
limited = [call(a, "check") for _ in range(14)]
check("and one of questions to Intuit sooner", [c for c, _ in limited].count(200) == 12 and limited[-1] == (429, {"error": "Try again in five minutes."}), limited[-1])
sql("delete from limits")

# ------------------------------------------------------------------ A business that is deleted
c_ = new()
post(c_, "signup", email="c" + bmail, name="Third", slug="c" + prefix)
post(c_, "accept", key=key("c" + bmail), password=pw)
space3 = get(c_)["space"]
sql(f"insert into quickbooks(space,state,tokens) values('{space3}','lost','v1.'||repeat('A',60))")
r = c_.post(url + "/business", json=dict(op="delete", workspace=space3, space=space3, confirm="c" + prefix, password=pw))
check("keys that cannot be read do not stop a business from being deleted", r.ok and sql(f"select count(*) from quickbooks where space='{space3}'") == "0", r.text)
r = b.post(url + "/business", json=dict(op="delete", workspace=space2, space=space2, confirm="b" + prefix, password=pw))
check("a deleted business leaves nothing behind", r.ok and sql(f"select count(*) from quickbooks where space='{space2}'") == "0" and sql(f"select count(*) from quickbooks_bookings where space='{space2}'") == "0", r.text)
check("and its access is given back at Intuit", books()["grants"][-1] == "revoked", books()["grants"])
check("the stand-in saw nothing that must not happen", [books(r)["wrong"] for r in (A, B, C)] == [[], [], []], [books(r)["wrong"] for r in (A, B, C)])

run("unpublish")
sql(f"delete from quickbooks where space='{space}'")
print(f"{sum(results)} of {len(results)} QuickBooks checks passed")
sys.exit(0 if all(results) else 1)
