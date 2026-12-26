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


number = re.compile(r"^(?:Voided - )?Relay booking (\d+)(?: \(ref [0-9a-f]{10}\))?(?=,|\.|$)")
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
v = browse("books", a)
check("on a phone the owner finds the bookings that went over, and the page fits", "stopped" not in v and v["problems"] == [] and v["line"] == "Up to date" and v["rows"] == [f"#{two_} · Paper Moon", f"#{one_} · Dana Cole"] and v["card"] == [0, []], v)
check("and opens the four answers to change them, in a line with one arrow at its end", v.get("fold") == ["flex", True] and [w.split("?")[0].split()[0] for w in v["asks"]] == ["Which", "Where", "Which", "Send"], v)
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

# ------------------------------------------------------------------ The day of a payment


def redate(oid, i, n, **kw):
    owner("paidOn", id=oid, i=i, date=day(n), **kw)


def over(oid):
    """What was changed goes over."""
    worker()
    later()
    stand("log")
    sync()


days = lambda list: sorted(v["TxnDate"] for v in list)
changed = lambda: [r for r in writes() if r["path"] in ("payment", "refundreceipt")]
dated = book(first=2)
pay(dated, 8000, date=day(-6))
pay(dated, 3000, refund=True, owed=False, date=day(-5))
over(dated)
inv, pays, refs = held(dated)
check("a payment and a refund of another day go over with that day", days(pays) == [day(-6)] and days(refs) == [day(-5)] and "Real date" not in pays[0]["PrivateNote"] and right(dated), (pays, refs))
kept_ = [{k: v for k, v in e.items() if k not in ("TxnDate", "SyncToken", "MetaData", "sparse")} for e in (inv[0], pays[0], refs[0])]
redate(dated, 0, -9)
redate(dated, 1, -8)
over(dated)
inv, pays, refs = held(dated)
check("another day later changes both there and makes nothing new", days(pays) == [day(-9)] and days(refs) == [day(-8)] and len(changed()) == 2 and right(dated), (pays, refs, writes()))
check("and nothing but the day", kept_ == [{k: v for k, v in e.items() if k not in ("TxnDate", "SyncToken", "MetaData", "sparse")} for e in (inv[0], pays[0], refs[0])], (kept_, inv, pays, refs))
over(dated)
check("once", changed() == [], writes())
twice = book(first=2)
pay(twice, 4000)
pay(twice, 4000, refund=True)
over(twice)
check("typed by mistake and taken back on the same day is not sent", held(twice)[1:] == ([], []), held(twice))
redate(twice, 0, -4)
over(twice)
check("until one of the two gets another day", days(held(twice)[1]) == [day(-4)] and days(held(twice)[2]) == [day(0)], held(twice))
redate(twice, 1, -4)
over(twice)
check("and then both stay", days(held(twice)[1]) == days(held(twice)[2]) == [day(-4)], held(twice))

# Every request in turn gets no answer although it was done, or the worker dies with it.
for n, mode in enumerate(("500after", "cutafter", "duplicate", "stale")):
    redate(dated, 0, -10 - n)
    worker()
    later()
    stand("mode", {"mode": mode, "left": 1})
    worker()
    first = row(dated)["status"]
    ok()
    later()
    sync()
    check(f"{mode} on another day: it is there in the end, once", days(held(dated)[1]) == [day(-10 - n)] and right(dated) and row(dated)["status"] == "sent" and (first == "waiting" or mode == "stale"), (first, held(dated), row(dated)))
# The answer is lost, and before Relay asks again staff put back what was before.
chairs = lambda n: owner("order", id=dated, c=order(dated)["c"], start=day(2), end=day(3), lines=[{"id": chair, "qty": n}])
says = lambda: (held(dated)[0][0]["TotalAmt"], days(held(dated)[1]))
for part, change in (("an invoice", (lambda: chairs(12), lambda: chairs(10))), ("a payment", (lambda: redate(dated, 0, -15), lambda: redate(dated, 0, -13)))):
    was = says()
    change[0]()
    worker()
    later()
    stand("mode", {"mode": "500after", "left": 1})
    worker()
    lost_ = says()
    stand("mode", {"mode": "ok", "forget": True})
    change[1]()
    later()
    sync()
    check(f"{part} that was changed without an answer and put back in Relay is put back there", lost_ != was == says() and right(dated) and row(dated)["status"] == "sent", (was, lost_, held(dated), row(dated)))
redate(dated, 1, -7)
worker()
later()
stand("log")
stand("mode", {"mode": "hang", "left": 1})
p = subprocess.Popen(["node", "--no-warnings", "server/worker.mjs", "--once"], env=env(), stderr=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
for _ in range(100):
    time.sleep(0.1)
    if any(r.get("status") == "hung" for r in log()):
        break
p.send_signal(signal.SIGKILL)
p.wait()
flight = json.loads(sql(f"select flight from quickbooks_bookings where space='{space}' and booking={dated}"))
check("a worker killed at it leaves its note", (flight["kind"], flight["op"], flight["i"]) == ("refund", "change", 1), flight)
# Staff choose yet another day before the next worker comes.
ok()
redate(dated, 1, -6)
sql(f"update quickbooks set busy_until=now() where space='{space}'")
later()
sync()
check("then the last day that was chosen is there", days(held(dated)[2]) == [day(-6)] and len(held(dated)[2]) == 1 and right(dated) and row(dated)["status"] == "sent", (held(dated), row(dated)))

# What somebody added to the memo there stays.
edit(dated, entity="Payment", PrivateNote=held(dated)[1][0]["PrivateNote"] + ". Check 1043")
redate(dated, 0, -12)
over(dated)
[p] = held(dated)[1]
check("another day leaves what was added to the memo", p["TxnDate"] == day(-12) and p["PrivateNote"].endswith(", cash. Check 1043"), p)

# Somebody was there before.
edit(dated, entity="Payment", TxnDate=day(-20))
redate(dated, 0, -10)
over(dated)
r = row(dated)
spelled = lambda n: f"{today + datetime.timedelta(days=n):%B %-d, %Y}"
check("a payment that was put on a day of its own there is left alone", r["status"] == "problem" and r["problem"] == f"QuickBooks has the payment of $80 on {spelled(-20)}, and Relay has it on {spelled(-10)}. Correct the date there, then choose Try again." and days(held(dated)[1]) == [day(-20)], r)
edit(dated, entity="Payment", TxnDate=day(-10))
qb("retry", booking=dated)
check("and once it has that day there, all is well", row(dated)["status"] == "sent" and days(held(dated)[1]) == [day(-10)], row(dated))
edit(dated, entity="Payment", TotalAmt=79)
redate(dated, 0, -11)
over(dated)
check("one with another amount is not touched", row(dated)["status"] == "problem" and row(dated)["problem"].startswith("QuickBooks has $79 for") and days(held(dated)[1]) == [day(-10)], row(dated))
edit(dated, entity="Payment", TotalAmt=80)
qb("retry", booking=dated)
check("until it is right again", row(dated)["status"] == "sent" and days(held(dated)[1]) == [day(-11)], row(dated))
stand("edit", {"realm": A, "entity": "RefundReceipt", "id": held(dated)[2][0]["Id"], "set": {"deposited": True}})
redate(dated, 1, -5)
over(dated)
r = row(dated)
check("one in a bank deposit there is the owner's to change", r["status"] == "problem" and f"another date for the refund of $30" in r["problem"] and f"Change the date of the refund of $30 there to {spelled(-5)}, then choose Try again." in r["problem"], r)
edit(dated, entity="RefundReceipt", TxnDate=day(-5))
qb("retry", booking=dated)
check("which Relay sees", row(dated)["status"] == "sent", row(dated))
edit(dated, entity="RefundReceipt")
redate(dated, 1, -4)
over(dated)
check("one that was removed there is not made again", row(dated)["problem"] == "The refund of $30 was removed in QuickBooks. Choose Leave it out if that is right." and held(dated)[2] == [], row(dated))
qb("leave", booking=dated)
check("and can be left out", row(dated)["status"] == "left", row(dated))
without = dated

odd = book(first=2)
pay(odd, 5000, date=day(-2))
over(odd)
redate(odd, 0, -3)
worker()
later()
stand("mode", {"mode": "wrongday"})
worker()
r = row(odd)
ok()
check("another day than Relay's in the answer is told", r["status"] == "problem" and "Correct the date there, then choose Try again." in r["problem"], r)
edit(odd, entity="Payment", TxnDate=day(-3))
qb("retry", booking=odd)
check("and seen once it is right", row(odd)["status"] == "sent" and len(held(odd)[1]) == 1, (row(odd), held(odd)))
# Closed books: the first open day, with the real one beside it.
shut_ = book(first=2)
pay(shut_, 5000, date=day(-2))
over(shut_)
stand("prefs", {"realm": A, "closed": day(-6)})
sql(f"update quickbooks set choices=choices||'{{\"closed\":\"{day(-6)}\"}}' where space='{space}'")
redate(shut_, 0, -9)
over(shut_)
[p] = held(shut_)[1]
check("into closed books it goes on the first open day, with its real day", p["TxnDate"] == day(-5) and f"Real date {spelled(-9)}." in p["PrivateNote"] and right(shut_), p)
over(shut_)
check("which is not done again", changed() == [], changed())
redate(shut_, 0, -10)
over(shut_)
[p] = held(shut_)[1]
check("also when only the real day changes", p["TxnDate"] == day(-5) and f"Real date {spelled(-10)}." in p["PrivateNote"] and len(changed()) == 1, (p, changed()))
redate(shut_, 0, -3)
over(shut_)
[p] = held(shut_)[1]
check("and out of them it is as if it had always been so", p["TxnDate"] == day(-3) and "Real date" not in p["PrivateNote"], p)
stand("prefs", {"realm": A, "closed": day(-1)})
redate(shut_, 0, -2)
over(shut_)
r = row(shut_)
check("what is in closed books is the owner's to change", r["status"] == "problem" and r["problem"].startswith("Your books are closed up to ") and r["problem"].endswith(f"Change the date of the payment of $50 there to {spelled(-2)}, then choose Try again."), r)
edit(shut_, entity="Payment", TxnDate=day(-2))
qb("retry", booking=shut_)
check("and Try again sees that it was done", row(shut_)["status"] == "sent" and held(shut_)[1][0]["TxnDate"] == day(-2), row(shut_))
stand("prefs", {"realm": A, "closed": ""})
sql(f"update quickbooks set choices=choices||'{{\"closed\":\"\"}}' where space='{space}'")
# What Relay noted before staff could choose a day has no day of its own.
old_ = book(first=2)
pay(old_, 5000)
over(old_)
sql(f"update quickbooks_bookings set docs=docs#-'{{0,day}}' where space='{space}' and booking={old_}")
stand("log")
redo(old_, 11)
check("an entry from before this is left as it is", writes() and changed() == [] and days(held(old_)[1]) == [day(0)] and right(old_), (writes(), held(old_)))
sql(f"update quickbooks_bookings set docs=docs#-'{{0,day}}' where space='{space}' and booking={old_}")
redate(old_, 0, -1)
over(old_)
check("and gets another day all the same", days(held(old_)[1]) == [day(-1)] and right(old_), held(old_))
check("nothing went wrong in those books", books()["wrong"] == [] and see()["counts"]["problem"] == 0, (books()["wrong"], see()["counts"]))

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

# The whole database goes back, while QuickBooks has what was sent since. The statement is the
# README's.
def restored():
    sql(f"""update quickbooks set planned=null, settings=settings||jsonb_build_object('connected',to_char(now(),'YYYY-MM-DD'),'compare',0);
      update quickbooks_bookings set docs=jsonb_set(docs,'{{invoice,found}}','true') where docs ? 'invoice'""")


# A backup from before the booking got another customer: its invoice is found, whoever it is for.
oid = sent("Dana Cole")
owner("order", id=oid, c=person["Sam 100% Ortiz"], start=str(today), end=day(1), lines=[{"id": chair, "qty": 10}])
was = [v["Id"] for v in held(oid)[0]]
sql(f"delete from quickbooks_bookings where space='{space}' and booking={oid}")
restored()
stand("mode", {"mode": "ok", "forget": True})
sync()
later()
sync()
check("an invoice is found again when the booking is for another customer now", [v["Id"] for v in held(oid)[0]] == was and right(oid), (was, row(oid), held(oid)))

# The orders went back too: the owner gets to see each invoice that says something else.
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
check("which takes one question for up to 100 invoices, payments or refunds", [q.split()[3] for q in asked] == ["Invoice", "Payment", "RefundReceipt"] and asked[0].count(",") > 10, asked)
check("and is done once", sql(f"select settings ? 'compare' from quickbooks where space='{space}'") == "f")
qb("replace", booking=back)
check("Relay's version puts it right", right(back), row(back))

# The day of a payment and of a refund that was changed after the backup.
back, fine_ = book(first=2), book(first=2)
for bk in (back, fine_):
    pay(bk, 8000, date=day(-6))
    pay(bk, 3000, refund=True, owed=False, date=day(-5))
over(back)
old = sql(f"select docs from quickbooks_bookings where space='{space}' and booking={back}")
redate(back, 0, -9)
redate(back, 1, -8)
over(back)
redate(back, 1, -5)
redate(back, 0, -6)
sql(f"update quickbooks_bookings set status='sent',due=null,docs='{old}' where space='{space}' and booking={back}")
restored()
over(back)
r = row(back)
check("a payment that has another day there than the backup is told", r["status"] == "problem" and r["problem"] == f"QuickBooks has the payment of $80 on {spelled(-9)}, and Relay has it on {spelled(-6)}. Correct the date there, then choose Try again." and row(fine_)["status"] == "sent" and changed() == [], (r, row(fine_), changed()))
redate(back, 0, -9)
over(back)
r = row(back)
check("the same day in Relay settles it, and the refund is told", days(held(back)[1]) == [day(-9)] and "the refund of $30 on " + spelled(-8) in (r["problem"] or ""), r)
edit(back, entity="RefundReceipt", TxnDate=day(-5))
qb("retry", booking=back)
check("so does the day of Relay there", row(back)["status"] == "sent" and right(back), row(back))

# ------------------------------------------------------------------ After a backup, by the mark
# A backup comes back with everything Relay had: the bookings, the list and what it noted about
# the company. Only the keys stay, or the owner would have to connect again.
def backup():
    sql(f"""create schema if not exists kept; drop table if exists kept.d,kept.q,kept.b;
      create table kept.d as select id,core_load(id,data) as data from spaces where id='{space}';
      create table kept.q as select * from quickbooks where space='{space}';
      create table kept.b as select * from quickbooks_bookings where space='{space}'""")


def comes_back(forget=True):
    sql(f"""update kept.q k set tokens=q.tokens,access_until=q.access_until,refresh_until=q.refresh_until,busy=null,busy_until=null from quickbooks q where q.space=k.space;
      update spaces s set data=d.data from kept.d d where d.id=s.id;
      delete from quickbooks where space='{space}'; insert into quickbooks select * from kept.q; insert into quickbooks_bookings select * from kept.b""")
    restored()
    stand("mode", {"mode": "ok", "forget": forget})
    stand("log")


def settle():
    worker()
    later()
    sync()


def switch(bk, who, first, chairs=10):
    owner("order", id=bk, c=person[who], start=day(first), end=day(first + 1), lines=[{"id": chair, "qty": chairs}])


def there(kind, id=None, **set_):
    """Something in the company, changed over there first."""
    if set_:
        stand("edit", {"realm": A, "entity": kind, "id": id, "set": set_})
    return next((v for v in books()[kind] if v["Id"] == id), None)


long = lambda n: f"{today + datetime.timedelta(days=n):%B %-d, %Y}"
dated = lambda bk: held(bk)[0][0]["TxnDate"]
ids = lambda bk: [[v["Id"] for v in list] for list in held(bk)]
whose = lambda bk: there("Customer", cust(bk))["DisplayName"]
asked = lambda kind: [e["query"] for e in log() if f"from {kind} where MetaData" in e.get("query", "")]
state = lambda bk: (row(bk), held(bk))
for name in ("Ann Early", "Bea Later", "Cy Third"):
    someone(name, name.split()[0].lower() + ".marks@example.com")
# Bookings of the last days go over too, so that one without money can get another first day.
sql(f"update quickbooks set settings=settings||'{{\"since\":\"{day(-2)}\"}}' where space='{space}'")
for numbers in (False, True):
    also = ", with their own numbers on" if numbers else ""
    stand("prefs", {"realm": A, "numbers": numbers})
    qb("check")

    # Due today without money, so that the invoice can move to somebody else.
    first_, second_ = book("Ann Early"), book("Ann Early")
    backup()
    settle()
    was = ids(first_), ids(second_)
    comes_back()
    switch(first_, "Bea Later", -1)  # before Relay looked for it
    settle()
    switch(second_, "Bea Later", -2)  # and after
    settle()
    r = row(first_)
    # Whether the day was changed here or there, Relay cannot know.
    check("the owner is told that the invoice there has another day" + also, r["code"] == "hand" and r["problem"] == f"This invoice says something else in QuickBooks. Relay has $108.88 on {long(-1)}." and dated(first_) == day(0) and row(second_)["status"] == "sent", state(first_))
    qb("replace", booking=first_)
    check("another customer and another day after the backup: still one invoice" + also, (ids(first_), ids(second_)) == was and right(first_) and right(second_), (was, state(first_), state(second_)))
    check("for them, on that day" + also, [(whose(o), dated(o)) for o in (first_, second_)] == [("Bea Later", day(-1)), ("Bea Later", day(-2))], (held(first_), held(second_)))

    first_ = sent("Ann Early", 0)
    switch(first_, "Bea Later", -1)
    backup()
    settle()
    was = ids(first_)
    comes_back()
    settle()
    check("both changed before the backup and sent after it: one invoice" + also, ids(first_) == was and right(first_) and whose(first_) == "Bea Later", (was, state(first_)))

    # Somebody else's after the backup, and with the backup the first one's again.
    someone("Dee Only" + also, f"dee{numbers}.marks@example.com")
    first_, second_, third_ = [sent("Dee Only" + also, 0) for _ in range(3)]
    backup()
    for one in (first_, second_):
        switch(one, "Bea Later", 0)
    switch(third_, "Bea Later", 0, 12)
    pay(second_, 2500)
    settle()
    was = ids(first_), ids(second_)[0], ids(third_)
    comes_back()
    # Of this one only the chairs are typed in again, so the invoice there has the right amount.
    switch(third_, "Dee Only" + also, 0, 12)
    settle()
    check("an invoice that went to somebody else after the backup goes back" + also, ids(first_) == was[0] and right(first_) and whose(first_) == "Dee Only" + also, (whose(first_), state(first_)))
    check("also when it already says the amount and the day that Relay has" + also, ids(third_) == was[2] and right(third_) and whose(third_) == "Dee Only" + also, (whose(third_), state(third_)))
    check("but not with their money on it" + also, ids(second_)[0] == was[1] and whose(second_) == "Bea Later", state(second_))
    check("and the next booking is not sent to them" + also, whose(sent("Dee Only" + also, 0)) == "Dee Only" + also)

    # A booking that is gone, and another one that gets its number.
    backup()
    gone_ = sent("Ann Early", 2500, first=3)
    (was,), _, _ = ids(gone_)
    comes_back()
    new_ = book("Bea Later", 5, 12)
    pay(new_, 2500)
    settle()
    mine = [v for v in held(new_)[0] if v["Id"] != was]
    check("a different booking with the number of one that is gone gets its own invoice" + also, new_ == gone_ and len(mine) == 1 and mine[0]["TxnDate"] == day(5) and amounts(mine) == [13065] and round(mine[0]["Balance"] * 100) == 10565, state(new_))
    check("and that of the first stays as it was" + also, there("Invoice", was)["TxnDate"] == day(3) and there("Invoice", was)["Balance"] == 83.88, there("Invoice", was))
    backup()
    gone_ = sent("Ann Early", 2500, first=3)
    comes_back(forget=False)
    new_ = book("Ann Early", 3)
    pay(new_, 2500)
    settle()
    check("also when it is just like the first, and Intuit still knows what was asked" + also, new_ == gone_ and [len(v) for v in held(new_)] == [2, 2, 0] and row(new_)["status"] == "sent", state(new_))
stand("prefs", {"realm": A, "numbers": False})
qb("check")
marks = [o.get("mark") or "" for o in get(a, "/api")["orders"]]
check("every booking has a mark of its own, whoever made it", all(re.fullmatch("[0-9a-f]{10}", m) for m in marks) and len(set(marks)) == len(marks) > 60, marks)
check("which the note says for a person too", held(second_)[0][0]["PrivateNote"].startswith(f"Relay booking {second_} (ref {order(second_).get('mark')})"), held(second_)[0][0]["PrivateNote"])

# Money that is typed in again after the restore has the day of now.
typed, gave = book("Cy Third", 3), book("Cy Third", 4)
backup()
pay(typed, 2500)
pay(gave, 4000)
owner("payment", id=gave, amount=1000, method="Cash", refund=True)
settle()
was = ids(typed), ids(gave)
for kind, id in (("Payment", was[0][1][0]), ("Payment", was[1][1][0]), ("RefundReceipt", was[1][2][0])):
    there(kind, id, TxnDate=day(-3))
comes_back()
pay(typed, 2500)
settle()
r = row(typed)
check("a payment typed in again on a later day is not sent a second time", ids(typed) == was[0], state(typed))
check("the owner is asked whether it is the same", r["code"] == "twin" and r.get("twin") == was[0][1][0] and f"QuickBooks has a payment of $25 on {long(-3)} that says “Relay booking {typed}”" in r["problem"] and f"In Relay the same amount is on {long(0)}. Is it the same payment?" in r["problem"], r)
if r["code"] == "twin":
    refused("no answer to what was not asked", "changed in the meantime", 409, a, "same", booking=typed, twin="1")
    refused("nor to what the page does not name", "changed in the meantime", 409, a, "apart", booking=typed)
    refused("nor from a clerk", "Your role cannot open this.", 403, login["Clerk"], "same", booking=typed, twin=r["twin"])
    qb("same", manager, booking=typed, twin=r["twin"])
    check("Yes, use it: it is the same payment", right(typed) and ids(typed) == was[0] and row(typed)["status"] == "sent", state(typed))
    refused("a second tap changes nothing", "changed in the meantime", 409, manager, "apart", booking=typed, twin=r["twin"])
    pay(gave, 4000)
    settle()
    qb("same", booking=gave, twin=row(gave)["twin"])
    owner("payment", id=gave, amount=1000, method="Cash", refund=True)
    settle()
    r = row(gave)
    check("about a refund too", r["code"] == "twin" and "a refund of $10 " in r["problem"] and ids(gave) == was[1], r)
    qb("apart", booking=gave, twin=r["twin"])
    check("No, send a new one: it was another refund", row(gave)["status"] == "sent" and amounts(held(gave)[2]) == [1000, 1000] and len(held(gave)[1]) == 1, state(gave))
    pay(gave, 1000)
    settle()
    check("and nothing more is asked", row(gave)["status"] == "sent" and amounts(held(gave)[1]) == [1000, 4000], state(gave))
    check("both answers are on the audit list", sql(f"select count(*) from audit where space='{space}' and (action like 'Matched booking {typed} %' or action like 'Sent booking {gave} %apart%')") == "2")

# Two of the same amount, the first of which got the day of the second: when they are typed in
# again as they were at first, one entry there is not both.
pair = book("Cy Third", 3)
backup()
pay(pair, 2500, date=day(-4))
pay(pair, 2500, date=day(-2))
settle()
owner("paidOn", id=pair, i=0, date=day(-2))
settle()
was = ids(pair)
comes_back()
pay(pair, 2500, date=day(-4))
pay(pair, 2500, date=day(-2))
settle()
r = row(pair)
check("two payments that have one day there are not taken for the same one", len(was[1]) == 2 and r["code"] == "twin" and r["twin"] in was[1] and ids(pair) == was, (was, ids(pair), r))
if r["code"] == "twin":
    qb("same", booking=pair, twin=r["twin"])
    check("and both are the ones that are there", row(pair)["status"] == "sent" and ids(pair) == was, (was, ids(pair), row(pair)))

# How often Relay asks, and for which time.
backup()
sql("update kept.b set sent=now()-interval '2 days'")
gone_ = [sent("Cy Third", 1000, first=n) for n in (2, 3, 4)]
comes_back()
new_ = [book("Cy Third", n) for n in (2, 3, 4)]
for bk in new_:
    pay(bk, 1000)
settle()
one_time = asked("Invoice")
check("after a restore Relay looks once for the whole store", len(one_time) == 1 and "STARTPOSITION 1 " in one_time[0] and asked("Payment") == [], (one_time, asked("Payment")))
from_ = datetime.datetime.fromisoformat(re.search(r"LastUpdatedTime >= '([^']+)'", (one_time or ["LastUpdatedTime >= '2000-01-01T00:00:00Z'"])[0])[1])
check("among what was made since the last booking that the backup has as sent", datetime.timedelta(days=2.9) < datetime.datetime.now(datetime.timezone.utc) - from_ < datetime.timedelta(days=3.1), one_time)
check("and each new booking has its own", new_ == gone_ and all(len(held(o)[0]) == 2 for o in new_), new_)

# In a company with many invoices: a page at a time, and on from there after a silence. What is
# deleted or changed there meanwhile hides nothing.
early, moved = book("Ann Early"), book("Ann Early")
backup()
settle()
was, by = [ids(early), ids(moved)], cust(early)
many_ = [stand("edit", {"realm": A, "entity": "Invoice", "id": "none", "set": {"TxnDate": day(0), "TotalAmt": 5, "PrivateNote": "By hand", "CustomerRef": {"value": by}}})["Invoice"]["Id"] for _ in range(1000)]
comes_back()
switch(early, "Bea Later", 0)
pages = lambda: [e["query"] for e in log() if "from Invoice where MetaData" in e.get("query", "") and e.get("status") == 200]
stand("mode", {"mode": "down", "after": 6})  # what is on the list, and a page or two
worker()
part_ = len(pages())
for id in many_[:10] + many_[-10:]:
    stand("edit", {"realm": A, "entity": "Invoice", "id": id, "set": None})
there("Invoice", was[1][0][0], CustomerMemo={"value": "Thank you"})
ok()
later()
sync()
check("in pages, and after a silence on from where it stopped", 0 < part_ < 3 and len(set(pages())) == len(pages()) > part_, (part_, pages()))
check("an invoice is found among 1,000 others, also when some are deleted meanwhile", ids(early) == was[0] and right(early) and whose(early) == "Bea Later", (was, state(early)))
check("or when it is changed itself", ids(moved) == was[1] and row(moved)["status"] == "sent", (was, state(moved)))
# So is one whose answer was lost.
quiet = book("Ann Early")
worker()
later()
stand("mode", {"mode": "500after", "left": 1})
worker()
was = ids(quiet)
stand("log")
stand("mode", {"mode": "down", "after": 1, "forget": True})
later()
worker()
part_ = len(pages())
ok()
later()
sync()
check("what was sent without an answer is looked for in the same way", len(was[0]) == 1 == part_ and ids(quiet) == was and row(quiet)["status"] == "sent" and len(set(pages())) == len(pages()) > 1, (part_, pages(), state(quiet)))
for id in many_[10:-10]:
    stand("edit", {"realm": A, "entity": "Invoice", "id": id, "set": None})

# Should QuickBooks ever refuse that question, nothing goes there unasked.
one = book("Ann Early")
backup()
settle()
was = ids(one)
comes_back()
stand("prefs", {"realm": A, "timeless": True})
settle()
check("a question that is refused stops the booking and sends nothing", ids(one) == was and row(one)["status"] == "problem" and row(one)["code"] == "other" and writes() == [], state(one))
stand("prefs", {"realm": A, "timeless": False})
qb("retry", booking=one)
check("and Try again goes on from there", ids(one) == was and right(one) and row(one)["status"] == "sent", state(one))

# A payment is on its way without an answer. Until it is asked again, the invoice is moved in
# QuickBooks and the booking gets another customer in Relay.
one, two = sent("Ann Early", 0), sent("Dee Only", 0)
pay(one, 2500)
stand("mode", {"mode": "down"})
worker()
later()
sync()
there("Invoice", held(one)[0][0]["Id"], CustomerRef={"value": held(two)[0][0]["CustomerRef"]["value"]})
switch(one, "Bea Later", 0)
stand("mode", {"mode": "ok"})
settle()
check("a payment that is refused as its invoice was moved goes after the invoice", row(one)["status"] == "sent" and right(one) and whose(one) == "Bea Later", state(one))

# Relay voided an invoice after the backup, and the booking is on again. Whether the owner did
# that, Relay cannot know, so they are asked, and can have a new one.
one = sent("Ann Early", 0)
backup()
owner("status", id=one, status="Canceled")
settle()
gone_ = held(one)[0] == []
comes_back()
settle()
check("an invoice voided after the backup is not made again unasked", gone_ and held(one)[0] == [] and row(one)["code"] == "removed" and row(one)["anew"] and writes() == [], state(one))
check("the owner can have a new one", qb("replace", booking=one)["message"] == "Everything is in QuickBooks" and right(one) and row(one)["status"] == "sent", state(one))
refused("once", "changed in the meantime", 409, a, "replace", booking=one)
backup()
two = sent("Ann Early", 2500)
edit(two)
switch(two, "Ann Early", 0, 12)
settle()
check("but not where a payment is on the one that was removed", row(two)["code"] == "removed" and not row(two)["anew"], row(two))
refused("also not when asked for it", "changed in the meantime", 409, a, "replace", booking=two)
edit(two, entity="Payment")  # its number is used again below
comes_back()
settle()

# With a payment that went over after the backup too.
one = sent("Ann Early", 0)
backup()
pay(one, 2500)
settle()
was = ids(one)
comes_back()
owner("status", id=one, status="Canceled")
settle()
r = row(one)
check("an invoice with money on it is not voided for a canceled booking", r["code"] == "money" and "QuickBooks has money on its invoice" in r["problem"] and ids(one) == was and writes() == [], state(one))
refused("also not when asked for it", "changed in the meantime", 409, a, "replace", booking=one)
edit(one, entity="Payment")
qb("retry", booking=one)
check("but once that payment is deleted there", held(one) == ([], [], []) and row(one)["status"] == "sent", state(one))
one = sent("Ann Early", 0)
backup()
pay(one, 1500)
settle()
lost_ = ids(one)[1][0]
comes_back()
two = book("Ann Early")
settle()
there("Payment", lost_, Line=[{"Amount": 15, "LinkedTxn": [{"TxnId": ids(two)[0][0], "TxnType": "Invoice"}]}])
pay(one, 1500)
stand("log")
settle()
r = row(one)
check("a payment that was put on another invoice there is not sent again unasked", r["code"] == "twin" and r["twin"] == lost_ and "It is not on this booking’s invoice there." in r["problem"] and writes() == [], state(one))
there("Payment", lost_, Line=[{"Amount": 15, "LinkedTxn": [{"TxnId": ids(one)[0][0], "TxnType": "Invoice"}]}])
qb("same", booking=one, twin=lost_)
check("put back there it is the one", ids(one)[1] == [lost_] and right(one) and row(one)["status"] == "sent", state(one))

# Intuit may still know what was asked after the backup, and answers with what it made then.
off, gone_ = book("Ann Early"), book("Ann Early")
backup()
settle()
owner("status", id=off, status="Canceled")
settle()
edit(gone_)
stand("mode", {"mode": "ok", "days": 1})
sql("update kept.b set sent=sent-interval '1 day'")
comes_back(forget=False)
settle()
check("an invoice that was voided or deleted since is not taken for sent", all(right(o) and row(o)["status"] == "sent" for o in (off, gone_)), (state(off), state(gone_)))

# The ref taken out of the memo there, or the whole memo written anew.
torn = book("Ann Early")
pay(torn, 2500)
backup()
settle()
was = ids(torn)
for kind, id in (("Invoice", was[0][0]), ("Payment", was[1][0])):
    there(kind, id, PrivateNote=re.sub(r" \(ref \w+\)", "", there(kind, id)["PrivateNote"]))
comes_back()
settle()
r = row(torn)
check("without the ref in its memo the owner is asked about an invoice", r["code"] == "twin" and r["twin"] == was[0][0] and f"that says “Relay booking {torn}”" in r["problem"] and writes() == [], state(torn))
qb("same", booking=torn, twin=was[0][0])
check("and its payment is known by the invoice", ids(torn) == was and right(torn) and row(torn)["status"] == "sent", state(torn))
stand("prefs", {"realm": A, "numbers": True})
qb("check")
torn = book("Ann Early")
backup()
settle()
(was,), _, _ = ids(torn)
there("Invoice", was, PrivateNote="Thank you")
comes_back()
settle()
r = row(torn)
check("without the memo by the number of the invoice", r["code"] == "twin" and r["twin"] == was and f", number R{torn}, but Relay has no record" in r["problem"] and writes() == [], r)
qb("same", booking=torn, twin=was)
check("Yes, use it: it is the only one", row(torn)["status"] == "sent" and [v["Id"] for v in live(books()["Invoice"]) if v.get("DocNumber") == f"R{torn}"] == [was], row(torn))
stand("prefs", {"realm": A, "numbers": False})
qb("check")

# Bookings from before there were marks: their number, and then the customer or the day.
plain, yes, no_ = old_ = [book("Ann Early") for _ in range(3)]
for bk in old_:
    patch(bk, lambda o: o.pop("mark", None))
backup()
settle()
was = [ids(o) for o in old_]
check("a booking from before has a note without one, and gets none", all(held(o)[0][0]["PrivateNote"] == f"Relay booking {o}" and "mark" not in order(o) for o in old_), held(plain))
stand("log")
sql(f"update quickbooks set planned=null,seen=null where space='{space}'" if connection("to_jsonb(quickbooks) ? 'seen'") == "t" else "select 1")
settle()
check("an upgrade sends nothing again, asks nothing and flags nothing", writes() == [] and see()["counts"]["problem"] == 0 and [e for e in log() if "query" in e] == [], (writes(), see()["counts"]))
comes_back()
switch(plain, "Ann Early", -1)
switch(yes, "Bea Later", -1)
switch(no_, "Bea Later", -1)
settle()
check("without a mark the same customer is enough", ids(plain) == was[0] and row(plain)["code"] == "hand", state(plain))
qb("replace", booking=plain)
check("and it gets the day of now", ids(plain) == was[0] and right(plain) and dated(plain) == day(-1), state(plain))
r = row(yes)
check("with both changed nothing is sent before the owner has said whether it is the one", r["code"] == "twin" and [ids(yes), ids(no_)] == was[1:] and "An earlier booking may have had the same number. Is the invoice for this one?" in r["problem"], state(yes))
check("and reads for whom it is there", "an invoice of $108.88 for Ann Early on " in r["problem"], r["problem"])
if r["code"] == "twin":
    stand("log")
    qb("retry", booking=yes)
    check("Try again asks again", row(yes)["code"] == "twin" and writes() == [], row(yes))
    qb("same", booking=yes, twin=r["twin"])
    qb("replace", booking=yes)
    check("Yes, use it: that invoice, as the booking is now", ids(yes) == was[1] and right(yes) and whose(yes) == "Bea Later", state(yes))
    qb("apart", booking=no_, twin=row(no_)["twin"])
    check("No, send a new one: and the other stays as it was", len(held(no_)[0]) == 2 and there("Invoice", was[2][0][0])["TxnDate"] == day(0) and row(no_)["status"] == "sent", state(no_))
backup()
bk = sent("Ann Early", 0)
(was,), _, _ = ids(bk)
comes_back()
new_ = book("Ann Early")
patch(new_, lambda o: o.pop("mark", None))
settle()
check("an invoice with a mark is not taken for one without", new_ == bk and len(held(new_)[0]) == 2 and row(new_)["status"] == "sent", state(new_))

# A lost answer, and everything changed before Relay could ask again.
bk = book("Ann Early")
worker()
later()
stand("mode", {"mode": "500after", "left": 1})
worker()
stand("mode", {"mode": "ok", "forget": True})
switch(bk, "Cy Third", -1)
settle()
check("after a lost answer it is found by its mark", len(held(bk)[0]) == 1 and right(bk) and whose(bk) == "Cy Third", state(bk))

# Relay's numbers for customers come again as well, and are the name of who has no other there.
theirs = []
for name in ("Иван", "Пётр", "Олег"):
    backup()
    someone(name)
    bk = sent(name, 0)
    one = there("Customer", held(bk)[0][-1]["CustomerRef"]["value"])
    theirs.append((one["Id"], one["DisplayName"]))
    there("Customer", one["Id"], MetaData={"CreateTime": day(-9) + "T12:00:00-08:00", "LastUpdatedTime": day(-9) + "T12:00:00-08:00"})
    comes_back()
settle()
check("somebody new with the number of a customer who is gone is not taken for them", len({id for id, _ in theirs}) == 3 and all(n.startswith("Relay customer") for _, n in theirs), theirs)

# Only staff see the marks.
wants = asks("Pia Quote")
link = owner("sendQuote", id=wants)["quoteLink"].split("#")[1].split(".")
paper = new().post(url + "/pay", json=dict(op="balance", slug=prefix, id=wants, key=link[1])).text
marks = [o["mark"] for o in get(a, "/api")["orders"] if o.get("mark")]
shown = paper + guest.get(url + path).text + login["Crew"].get(url + "/api").text
check("no mark on a customer's quote, the store's page or the crew's", '"total":12521' in paper and len(marks) > 60 and not any(m in shown for m in marks), paper)
owner("status", id=wants, status="Canceled")
sql(f"drop table kept.d,kept.q,kept.b; drop schema kept; update quickbooks set settings=settings||'{{\"since\":\"{today}\"}}' where space='{space}'")
check("and the books hold nothing that must not happen", books()["wrong"] == [], books()["wrong"])

# ------------------------------------------------------------------ The list
v = see(status="left")
check("the list by state", sorted(r["booking"] for r in v["rows"]) == sorted([gone, without]) and v["found"] == 2, v["rows"])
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
