"""Each rule about card money, one by one, in a store that takes cards with Square: one page to pay on, no
money taken or given back twice, nobody waiting for Square, what cannot change meanwhile, who may do what
and what people are told. Then a store that has both companies and changes over in the middle.
Payments, holds and refunds themselves are in square-money-test.py, and the card on Connections is in
square-card-test.py. Square and Stripe are stand-ins (square-stand-in.py, outage-stand-in.py), and so is
the one that takes emails (resend-recorder.py). No real key, card or service. Runs in square-qa.sh."""
import hashlib, hmac, json, re, subprocess, sys, threading, time
from concurrent.futures import ThreadPoolExecutor
from zoneinfo import ZoneInfo

exec(open("publishing.py").read().split("if __name__")[0])
results, read = [], []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:700]), flush=True)


# ------------------------------------------------------------------ Helpers
REAL = "relay_square_fixture_real"
OK, DECLINED = "cnon:card-nonce-ok", "cnon:card-nonce-declined"
PAY, REFUND = r"^POST /v2/payments$", r"^POST /v2/refunds$"
square = lambda what, **kw: requests.post("http://127.0.0.1:3203/__" + what, json=kw).json()
stripe = lambda what, **kw: requests.post("http://127.0.0.1:3190/__" + what, json=kw).json()
at_square = lambda: square("state")
sent = lambda what=PAY: [v for v in at_square()["log"] if re.search(what, v["what"])]
step = lambda **kw: square("step", **kw)
fine = lambda **kw: square("set", **{"mode": "ok", **kw})


def call(s, op, path, headers=None, **kw):
    r = s.post(url + path, json=dict(op=op, **kw), headers=headers)
    read.append(r.text)
    try:
        return r.status_code, r.json()
    except ValueError:
        return r.status_code, {"raw": r.text[:300]}


def owner(op, oid, **kw):
    return call(a, op, "/pay", **{**dict(space=space, id=oid, rev=get(a, "/api")["rev"]), **kw})


def staff(op, oid=None, s=None, **kw):
    return call(s or a, op, "/api", workspace=space, rev=get(a, "/api")["rev"], id=oid, **kw)


def connections(op, **kw):
    # The limit of twelve in five minutes is for people.
    sql("delete from limits where bucket like 'connections:%'")
    return call(a, op, "/connections", space=space, card="cards", **kw)


def order(oid):
    return next(o for o in get(a, "/api")["orders"] if o["id"] == oid)


def until(fn, seconds=8):
    end = time.time() + seconds
    while time.time() < end:
        if fn():
            return True
        time.sleep(0.2)
    return bool(fn())


worker_said = []


def worker(**env):
    r = subprocess.run(["node", "server/worker.mjs", "--once"], env={**os.environ, "RELAY_ORIGIN": url, **env}, capture_output=True, text=True, timeout=180)
    worker_said.append(r.stdout + r.stderr)
    return r.stdout + r.stderr


mail = lambda who, like: sql(f"select body from jobs where space='{space}' and recipient='{who}' and subject ilike '{like}' order by due desc limit 1")
mails = lambda who, like: int(sql(f"select count(*) from jobs where space='{space}' and recipient='{who}' and subject ilike '{like}' and coalesce(state,'')<>'dropped'"))
key_of = lambda text: dict(zip(("id", "key"), text.split("/balance?store=" + prefix + "#")[1].split()[0].split(".")))
page_of = lambda v: v.split("/pay/card#")[1].split()[0]
row = lambda page, what="state": sql(f"select {what} from square_pages where id='{page}'")
rows = lambda oid, state: sql(f"select id from square_pages where space='{space}' and booking={oid} and state='{state}'").split()
look = lambda page: call(guest, "look", "/pay/card/take", page=page)
pay = lambda page, token=OK, s=None, **kw: call(s or guest, "pay", "/pay/card/take", page=page, token=token, **kw)
payments_of = lambda page: [p for p in at_square()["payments"] if p.get("reference_id") == page]
charged = lambda page: [p for p in payments_of(page) if p["status"] in ("COMPLETED", "APPROVED")]
due_now = lambda: sql("update square_pages set due=now(),closes=case when closes is null then null else least(closes,now()) end where due is not null")
hour_later = lambda: sql(f"update connections set due=now() where space='{space}' and kind='cards'")
plain = lambda pi: pi.split("/")[1]
at = lambda pi: next(p for p in at_square()["payments"] if p["id"] == plain(pi))
back = lambda pi: [r for r in at_square()["refunds"] if r["payment_id"] == plain(pi)]
listed = lambda oid: [t for i, t in attention(a, None) if i == oid]


def balance(o):
    js = "import {total} from './app/lib.js'; const o = JSON.parse(process.argv[1]); console.log(total(o) - o.paid)"
    return int(subprocess.check_output(["node", "--input-type=module", "-e", js, json.dumps(o)], text=True, stderr=subprocess.DEVNULL).strip().splitlines()[-1])


days = iter(range(2, 5000, 2))


def book(who="pat@example.com", s=None, name=None, **kw):
    """Somebody books: the number of the order, and what this tab pays it with."""
    n = next(days)
    code, v = call(s or guest, "request", path, lines=[dict(name or tent, qty=1)], start=str(start + datetime.timedelta(days=n)), end=str(start + datetime.timedelta(days=n + 1)), name="Pat Doe", email=who, **kw)
    assert code == 200, (code, v)
    return {**(v.get("card") or {}), "id": v["receipt"], "asks": mail(who, "%request%")}


online = lambda c, amount=None, s=None, **kw: call(s or guest, "online", "/pay", slug=prefix, id=c["id"], key=c["key"], amount=amount or c["amount"], **kw)


def opened(c, amount=None, **kw):
    code, v = online(c, amount, **kw)
    assert code == 200 and v.get("url"), (code, v)
    return page_of(v["url"])


def paid(who="pat@example.com", amount=None, **kw):
    """A booking that is paid by card: its number and the id of the payment."""
    c = book(who, **kw)
    v = pay(opened(c, amount))[1]
    assert v.get("state") == "done", v
    return c["id"], order(c["id"])["payments"][-1]["pi"]


def held(who="pat@example.com", amount=5000):
    c = book(who)
    code, v = owner("hold", c["id"], amount=amount)
    assert code == 200, (code, v)
    v = pay(page_of(v["url"]))[1]
    assert v.get("state") == "done", v
    return c["id"], order(c["id"])["authorization"]


def configure(**kw):
    write(a, "settings", name="Studio", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email,
          accounts="Optional", registration=True, **{**{"day" + str(i): True for i in range(7)}, **kw})


# A store whose day is not the server's, so that every row has to carry the store's own.
its_day = lambda: datetime.datetime.now(ZoneInfo(zone)).date()
zone = next(z for z in ("Pacific/Kiritimati", "Pacific/Pago_Pago") if datetime.datetime.now(ZoneInfo(z)).date() != datetime.date.today())
sql(f"""update spaces set prefs=prefs||'{{"zone":"{zone}"}}',emails='{{"hours":{{"from":0,"to":24}}}}' where id='{space}'""")
write(a, "product", name="Frame tent", rate=10000, stock=20, visible=True, deposit=5000)
configure(upfront="Percentage", upfrontAmount=5000)
write(a, "trialOrder", start=str(start), end=str(start + datetime.timedelta(days=1)))
publish(run("preflight"))
tent = next(p for p in get(guest, path)["products"] if p["name"] == "Frame tent")
fine()
code, v = connections("connect", key=REAL, use=True)
assert code == 200, (code, v)

# ------------------------------------------------------------------ One page to pay on
c = book()
check("a booking asks for the booking deposit or for all of it", (c["amount"], c["full"]) == (5000, 10000), c)
with ThreadPoolExecutor(6) as many:
    said = list(many.map(lambda _: online(c, s=new()), range(6)))
urls = {v.get("url") for code, v in said if code == 200}
check("six presses at once give one page, and only that can be paid", len(urls) == 1 and rows(c["id"], "open") == [page_of(*urls)] and order(c["id"])["checkout"]["id"] == "sq:" + page_of(*urls), (said, rows(c["id"], "open")))
first = page_of(*urls)
check("pressed again it is the same page", opened(c) == first)
second = opened(c, 10000)
check("another amount ends the page from before", second != first and look(first)[1]["state"] == "ended" and rows(c["id"], "open") == [second], (first, second))
n = len(sent())
code, v = pay(first)
check("nobody can pay on that one, and Square is not even asked", v["state"] == "ended" and len(sent()) == n, (code, v))
check("an amount that the store did not offer is refused", online(c, 6000)[0] == 403 and online(c, 100)[0] == 403)
check("and so is somebody with another key", online({**c, "key": "0" * 64})[0] == 403 and online({**book(), "key": c["key"]})[0] == 403)
link = key_of(c["asks"])
check("a wrong key of the link in the email finds nothing", call(guest, "balance", "/pay", slug=prefix, id=link["id"], key="0" * 64)[0] == 404)
code, v = pay(second, amount=1)
check("an amount that somebody sends along is not looked at", v["state"] == "done" and [p["amount_money"]["amount"] for p in payments_of(second)] == [10000] and order(c["id"])["paid"] == 10000, (code, v))
check("the page is told what to pay, how to look and what Square needs, and nothing about the customer", {*look(opened(book()))[1], "words"} == {
    "state", "sure", "name", "amount", "currency", "hold", "until", "back", "test", "store", "words", "look", "app", "location", "country", "script"}, look(opened(book()))[1])

# Paid already, and nobody here knows it yet.
for what, press in (("the customer presses once more", lambda c: online(c)), ("the office looks how it stands", lambda c: owner("sync", c["id"])), ("the office takes the page off the order", lambda c: owner("expire", c["id"]))):
    c = book()
    page = opened(c)
    fine(mode="lost", only=PAY, hooks="off")
    v = pay(page)[1]
    fine(hooks="off")
    due_now()
    code, w = press(c)
    o = order(c["id"])
    check(f"paid without an answer, and then {what}: it is paid, once", v == {"state": "asking"} and code == 200 and w.get("message") in ("Payment received. Thank you.", "The customer paid.") and o["paid"] == 5000 and len(o["payments"]) == 1 and len(charged(page)) == 1 and not o.get("checkout"), (v, code, w, o["paid"]))
fine()

# ------------------------------------------------------------------ News while the database refuses
c = book()
page = opened(c)
fine(mode="lost", only=PAY, hooks="off")
pay(page)
fine(hooks="off")
sql(f"create or replace function refuse_{prefix}() returns trigger language plpgsql as $$ begin if new.space='{space}' then raise exception 'The disk is full';end if;return new;end $$;create trigger refuse_{prefix} before insert on payments for each row execute function refuse_{prefix}()")
p = charged(page)[0]
r = square("hook", type="payment.updated", id=p["id"])
check("news that cannot be written down is asked for again", [v["status"] for v in r] == [500] and not order(c["id"]).get("paid"), r)
sql(f"drop trigger refuse_{prefix} on payments;drop function refuse_{prefix}")
r = square("hook", type="payment.updated", id=p["id"], times=2)
check("and counts when it comes again, once", [v["status"] for v in r] == [200, 200] and order(c["id"])["paid"] == 5000 and len(order(c["id"])["payments"]) == 1, (r, order(c["id"])["payments"]))
fine()
n = int(sql("select count(*) from failed_hooks"))
for _ in range(5):
    square("hook", type="payment.updated", id=p["id"], key="another")
check("five letters with a wrong signature are one row for whoever runs Relay", int(sql("select count(*) from failed_hooks")) - n <= 1 and sql("select kind from failed_hooks order by at desc limit 1") == "Square payments, wrong signature", sql("select kind,at from failed_hooks order by at desc limit 3"))
r = requests.post(f"{url}/square-hook/{space}", data=json.dumps({"merchant_id": "MLREALSHOP001", "type": "payment.updated", "data": {"id": p["id"], "object": {"payment": {"id": p["id"], "amount_money": {"amount": 999999}}}}}))
check("whoever writes such a letter without the store's own key is not believed", r.status_code == 400 and order(c["id"])["paid"] == 5000, r.status_code)

# ------------------------------------------------------------------ A code that works once
write(a, "coupons", name="ONCE", kind="Percentage", value=1000, minimum=0, scope="All products", ids=[], limit=0, once=True, enabled=True)
twice = new()
assert call(twice, "register", path, email="twice@example.com", name="Twice", password=pw, consent="on")[0] == 200
sql(f"update clients set proven=true where space='{space}' and email='twice@example.com'")
one, two = (book("twice@example.com", s=twice, code="ONCE") for _ in range(2))
page = opened(one, s=twice)
code, v = online(two, s=twice)
check("two requests with a code that works once: only one of them gets a card page", code == 409 and f"#{one['id']} already has the code ONCE" in v["error"], (code, v))
pay(page)
check("and once that is paid the code is used up", order(one["id"])["paid"] and online(two, s=twice)[0] == 409)

# ------------------------------------------------------------------ Nobody waits for Square
nine = [opened(book()) for _ in range(9)]
fine(mode="slow", seconds=5, only=PAY)
with ThreadPoolExecutor(10) as many:
    began = time.time()
    slow = [many.submit(pay, page, OK, new()) for page in nine]
    time.sleep(1)
    then = time.time()
    tenth = book("tenth@example.com")
    took = time.time() - then
    waiting = sum(not f.done() for f in slow)
    said = [f.result()[1]["state"] for f in slow]
check("nine customers pay at a slow Square, and a tenth books at the same store at once", took < 3 and waiting == 9 and said == ["done"] * 9, (took, waiting, said))
fine()

c = book()
page = opened(c)
fine(mode="hang", only="^POST /v2/payments", hooks="off")
began = time.time()
code, v = pay(page)
took = time.time() - began
check("a Square that never answers: the customer hears that nobody knows yet, in less than 25 seconds", v == {"state": "asking"} and took < 25, (code, v, took))
check("and may close the page: it says so by itself, and nobody can pay a second time", look(page)[1]["state"] == "asking" and pay(page)[1]["state"] == "asking" and len(payments_of(page)) == 0)
fine(mode="hang", hooks="off")
due_now()
began = time.time()
said = worker()
took = time.time() - began
check("the worker does not wait for it either, and does the rest of its round", took < 60 and sql("select extract(epoch from now()-max(at))<60 from ticks" if sql("select to_regclass('ticks') is not null") == "t" else "select true") == "t" and order(c["id"]).get("checkout"), (took, said[-400:]))
fine(hooks="off")
for _ in range(2):
    due_now()
    worker()
check("once Square answers again the page ends, and the customer can start anew", look(page)[1]["state"] == "ended" and not order(c["id"]).get("checkout") and pay(opened(c))[1]["state"] == "done", look(page)[1])
fine()

# ------------------------------------------------------------------ While something is open
c = book()
oid = c["id"]
owner("charge", oid, amount=10000)
edit = lambda oid, **kw: staff("order", oid, c=order(oid)["c"], lines=[{"id": tent["id"], "qty": 1}], start=order(oid)["start"], end=order(oid)["end"], **kw)
code, v = edit(oid, pct=1000)
check("with an open card page the order keeps its price", code == 409, (code, v))
code, v = staff("status", oid, status="Canceled")
check("and is not canceled", code == 409 and order(oid)["status"] != "Canceled", (code, v))
code, v = owner("hold", oid, amount=5000)
check("a second page beside it is not made", code == 409 and len(rows(oid, "open")) == 1, (code, v))
code, v = owner("charge", oid, amount=5000, rev=1)
check("an office page that is behind is told so", code == 409 and v.get("changed"), (code, v))
them = order(oid)["c"]
code, v = staff("erase", them)
check("the customer cannot be erased meanwhile", code >= 400 and any(p["id"] == them for p in get(a, "/api")["people"]), (code, v))
code, v = call(a, "delete", "/business", space=space, confirm=prefix, password=pw)
check("nor can the store be deleted", code == 409 and "Resolve" in v["error"], (code, v))

oid, pi = held()
code, v = staff("status", oid, status="Canceled")
check("with a deposit on hold an order is not canceled", code == 409 and "Release or capture it" in v["error"], (code, v))
check("nor changed, nor its deposit", edit(oid, pct=1000)[0] == 409 and staff("deposit", oid, amount=100)[0] == 409)
owner("charge", oid, amount=10000)
code, v = owner("capture", oid, amount=1000, reason="Cleaning")
check("a deposit is not kept while a card page asks for the amount from before that", code == 409 and "payment link is open" in v["error"] and order(oid)["authorization"] == pi, (code, v))
owner("expire", oid)
code, v = owner("capture", oid, amount=1000, reason="Cleaning")
check("and once that page has ended, it is", code == 200 and order(oid)["kept"] == 1000 and at(pi)["amount_money"]["amount"] == 1000, (code, v))
told = mail("pat@example.com", "%deposit%")
check("the customer reads how much was kept, what for, and that the rest is let go", "USD 10.00" in told and "Cleaning" in told and "USD 40.00" in told, told)

# A deposit page, and the way back over the counter.
write(a, "customer", name="Counter", email="counter@example.com")
counter = next(p["id"] for p in get(a, "/api")["people"] if p["email"] == "counter@example.com")
today = its_day()
write(a, "order", c=counter, lines=[{"id": tent["id"], "qty": 1}], start=str(today), end=str(today + datetime.timedelta(days=1)))
oid = get(a, "/api")["orders"][0]["id"]
owner("hold", oid, amount=5000)
check("they can be handed over with an open deposit page", staff("status", oid, status="Out")[0] == 200)
code, v = staff("status", oid, status="Returned", missing=[])
check("but the office ends that page before the order is over", code == 409 and order(oid)["status"] == "Out", (code, v))
owner("expire", oid)
check("and then it goes", staff("status", oid, status="Returned", missing=[])[0] == 200)

# A request that would have run out.
c = book()
owner("charge", c["id"], amount=5000)
gone = lambda oid: sql(f"update orders set record=record||'{{\"until\":{int(time.time() * 1000) - 60000}}}' where space='{space}' and id={oid} and record->>'status'='Requested'")
gone(c["id"])
check("a request does not run out while somebody may be paying", order(c["id"])["status"] == "Requested", order(c["id"])["status"])
owner("expire", c["id"])
gone(c["id"])
check("and does afterwards", order(c["id"])["status"] == "Canceled", (order(c["id"])["status"], order(c["id"]).get("until")))
check("one that is over cannot be charged", owner("charge", c["id"], amount=5000)[0] == 409 and online(c)[0] >= 400)

# ------------------------------------------------------------------ Without an answer about money
oid, pi = paid("waits@example.com", 10000)
fine(mode="dead", only=REFUND, hooks="off")
code, v = owner("refund", oid, amount=4000, pi=pi)
check("the office reads that nobody knows yet, and not to do it at Square as well", code == 503 and "does not know yet whether that worked" in v["error"] and "Do not do it in Square as well" in v["error"], (code, v))
for what, press in (("changed", lambda: edit(oid, pct=1000)), ("canceled", lambda: staff("status", oid, status="Canceled")), ("handed over", lambda: staff("status", oid, status="Out")), ("paid in cash", lambda: staff("payment", oid, amount=100, method="Cash")), ("charged", lambda: owner("charge", oid, amount=100))):
    code, v = press()
    check(f"until then the order cannot be {what}", code == 409 and "Square's answer" in v["error"] or "Square" in v.get("error", "") and "Stripe" not in v["error"] and code == 409, (code, v))
fine(hooks="off")
code, v = owner("refund", oid, amount=4000, pi=pi)
check("pressed again it is done once", code == 200 and [r["amount_money"]["amount"] for r in back(pi)] == [4000] and order(oid)["paid"] == 6000, (code, v))
check("the customer hears nothing before Square has given it back", mails("waits@example.com", "%refund%") == 0)
code, v = owner("refund", oid, amount=6001, pi=pi)
check("no more goes back than is left of a payment", code >= 400 and len(back(pi)) == 1, (code, v))
fine()
step(refund=back(pi)[0]["id"], to="COMPLETED")
check("then they do, once", until(lambda: mails("waits@example.com", "%refund%") == 1), mails("waits@example.com", "%refund%"))
square("hook", type="refund.updated", id=back(pi)[0]["id"], times=3)
check("whoever tells of it and how often", mails("waits@example.com", "%refund%") == 1 and len(order(oid)["payments"]) == 2, order(oid)["payments"])

# It fails while a page is open that now asks for too much.
oid, pi = paid("fails@example.com", 10000)
fine(hooks="off")
owner("refund", oid, amount=4000, pi=pi, owed=True)
code, v = owner("charge", oid, amount=4000)
page = page_of(v["url"])
fine()
step(refund=back(pi)[0]["id"], to="FAILED")
check("a refund that fails ends a page that asks for that money again", until(lambda: not order(oid).get("checkout")) and until(lambda: look(page)[1]["state"] == "ended") and order(oid)["paid"] == 10000 and pay(page)[1]["state"] == "ended" and not payments_of(page), (order(oid).get("checkout"), look(page)[1]))
check("it stands under Needs attention, and the owner got one email", listed(oid) and mails(email, f"%refund%#{oid}") == 1, (listed(oid), mails(email, f"%refund%#{oid}")))
code, v = staff("payment", oid, refund=True, amount=4000, method="Cash")
check("then it can go back in cash", code == 200 and order(oid)["paid"] == 6000, (code, v))
code, v = owner("refund", oid, amount=6001, pi=pi)
check("and the same money not to the card too", code >= 400 and owner("refund", oid, amount=6000, pi=pi)[0] == 200, (code, v))
oid, pi = paid("cardonly@example.com", 10000)
code, v = staff("payment", oid, refund=True, amount=100, method="Cash")
check("card money goes back to the card as long as that works", code == 409, (code, v))

# ------------------------------------------------------------------ Who may do what
oid, pi = held()
other = new()
helpers = {}
for role in ("Manager", "Clerk", "Viewer", "Crew"):
    address = f"{role.lower()}-{prefix}@example.com"
    post(a, "invite", email=address, space=space, role=role)
    helpers[role] = new()
    post(helpers[role], "accept", key=key(address), password=pw)
for role, s in {**helpers, "somebody without a login": other}.items():
    said = [call(s, op, "/pay", space=space, id=oid, rev=get(a, "/api")["rev"], amount=1000, pi=pi, reason="x")[0] for op in ("charge", "hold", "capture", "release", "refund", "sync", "expire", "connect")]
    check(f"{role}: no money is asked for, kept or given back", set(said) <= {401, 403}, said)
o = order(oid)
check("and none was", o["authorization"] == pi and not o.get("kept"), o)
said = helpers["Manager"].get(url + "/api").text
check("what a manager's page is sent holds no key", REAL not in said and "relay_square" not in said and '"secret"' not in said and '"hooks"' not in said)
write(a, "order", c=counter, lines=[{"id": tent["id"], "qty": 1}], start=str(today), end=str(today + datetime.timedelta(days=1)), delivery=True, address="4 Elm St, Tampa", zip="33602")
van = get(a, "/api")["orders"][0]["id"]
code, v = owner("hold", van, amount=5000)
pay(page_of(v["url"]))
said = helpers["Crew"].get(url + "/api")
check("a crew hears nothing about cards", van in [o["id"] for o in said.json()["orders"]] and "sq:" not in said.text and "authorization" not in said.text and "/pay/card" not in said.text)
code, v = staff("status", van, helpers["Crew"], status="Out")
check("and hands over all the same", code == 200 and order(van)["status"] == "Out", (code, v))

# ------------------------------------------------------------------ A store that is stopped
c = book()
page = opened(c)
paid_one, pi = paid()
hold_one, _ = held()
was = sql(f"select format('state=%L,trial=%L,grace=%L',state,trial,grace) from spaces where id='{space}'")
sql(f"update spaces set state='trialing',trial=now()-interval '1 day' where id='{space}'")
check("once the plan is over, no new page is made", online(book() if False else c, 10000)[0] >= 400)
code, v = owner("refund", paid_one, amount=1000, pi=pi)
code2, v2 = owner("release", hold_one)
check("but the owner still gives money back and lets a deposit go", code == code2 == 200 and order(paid_one)["paid"] == 4000 and not order(hold_one).get("authorization"), (code, v, code2, v2))
sql(f"update spaces set {was} where id='{space}'")
sql(f"update spaces set suspended=true where id='{space}'")
n = len(sent())
code, v = pay(page)
check("in a store that is suspended nobody pays, also on a page from before", code == 409 and v["error"] == "This store cannot take card payments right now. Contact the store." and len(sent()) == n, (code, v))
sql(f"update spaces set suspended=false where id='{space}'")
check("and they can again when it is back", pay(page)[1]["state"] == "done")

# ------------------------------------------------------------------ The store's own address
host = f"rent.{prefix}.example.com"
sql(f"insert into store_domains(space,host,zone,proof,state) values('{space}','{host}','{prefix}.example.com',now(),'on')")
there = requests.Session()
there.headers.update({"Origin": "https://" + host, "Host": host})
c = book()
code, v = online(c, s=there)
page = page_of(v.get("url", "/pay/card#"))
check("paying from the store's own address stays there", code == 200 and v["url"] == f"https://{host}/pay/card#{page}", (code, v))
code, v = call(there, "look", "/pay/card/take", page=page)
check("the page answers there", code == 200 and v["state"] == "open" and v["back"].startswith(f"https://{host}/"), (code, v))
code, v = call(there, "pay", "/pay/card/take", page=page, token=OK)
check("and leads back there once it is paid", v.get("state") == "done" and v["to"].startswith(f"https://{host}/") and v["to"].endswith("card=received"), (code, v))
r = there.get(url + "/pay/card")
check("the page itself is there, and nobody may show it in a frame", r.status_code == 200 and r.headers.get("X-Frame-Options") == "DENY" and "frame-ancestors 'none'" in r.headers.get("Content-Security-Policy", ""), (r.status_code, dict(r.headers)))
for bad in ("https://evil.example", "http://" + host):
    r = requests.post(url + "/pay/card/take", json={"op": "look", "page": page}, headers={"Origin": bad, "Host": host})
    check(f"another website ({bad.split(':')[0]}) cannot ask about it", r.status_code == 403, r.text)

# A link to a page of this store, sent out with the address of another one.
other_host = f"other.{prefix}.example.com"
other_space = sql(f"with v as (insert into spaces(slug,data) select 'other-{prefix}',data from spaces where id='{space}' returning id) select id from v")
sql(f"insert into store_domains(space,host,zone,proof,state) values('{other_space}','{other_host}','{prefix}.example.org',now(),'on')")
away = {"Origin": "https://" + other_host, "Host": other_host}
c = book()
page = page_of(online(c, s=there)[1].get("url", "/pay/card#"))
n = len(sent())
foreign = [requests.post(url + "/pay/card/take", json=dict(b, page=page), headers=away) for b in (dict(op="look"), dict(op="pay", token=OK))]
link = dict(key_of(c["asks"]), slug=prefix, amount=10000, link=True, name="A", space=other_space)
foreign += [requests.post(url + "/pay", json=dict(link, op=o), headers=away) for o in ("balance", "online", "accept")]
check("a link to pay with works on its own address", there.post(url + "/pay", json=dict(link, op="balance")).status_code == 200)
check("nobody pays this store on the address of another one, and nothing of it is told there", [r.status_code for r in foreign] == [404] * 5 and len(sent()) == n, [(r.status_code, r.text[:200]) for r in foreign])
check("on its own address the same page still works", call(there, "pay", "/pay/card/take", page=page, token=OK)[1].get("state") == "done")
sql(f"delete from spaces where id='{other_space}'")
r = requests.post(f"{url}/square-hook/{space}", data=b"x" * 40_000_000)
check("news of 40 MB are given up on like any with a wrong signature", (r.status_code, r.text) == (400, "Invalid signature"), (r.status_code, r.text[:200]))

# ------------------------------------------------------------------ What people are told
configure(upfront="Full amount", autoReserve=True, balanceDays=60)
c = book("once@example.com")
check("a booking is one email: about the request, with a link that lasts", "/balance?store=" in c["asks"] and "/pay/card" not in c["asks"], c["asks"])
pay(opened(c))
said = sql(f"select string_agg(subject,'|') from jobs where space='{space}' and recipient='once@example.com' and state in ('queued','sent','sending','done')")
check("paid at once it is one email as well: confirmed, and paid", order(c["id"])["status"] == "Reserved" and mails("once@example.com", "Booking confirmed%") == 1 and "Payment received: USD 100.00" in mail("once@example.com", "Booking confirmed%") and mails("once@example.com", "%request%") == 0, (order(c["id"])["status"], said, mail("once@example.com", "Booking confirmed%")))

late = f"later-{prefix}@example.com"
c = book(late)
page = opened(c)
fine(mode="lost", only=PAY, hooks="off")
pay(page)
# Emails leave only from a hosted Relay. Such a worker would ask the real Square, which
# resend-preload.cjs refuses: to it Square is down. What it gets to know comes from the other one.
hosted = dict(RELAY_ORIGIN="https://relay.example", RESEND_API_KEY="re_test_123", RELAY_FROM="Relay <noreply@relay.example>")
got = lambda who: [m["subject"] for m in requests.get("http://127.0.0.1:3199/__sent").json() if who in json.dumps(m["to"])]
# Its time is over, and nobody knows yet whether it was paid.
sql(f"update square_pages set until=now()-interval '5 minutes' where id='{page}'")
sql(f"update orders set record=jsonb_set(record,'{{checkout,until}}','{int(time.time() * 1000) - 300000}') where space='{space}' and id={c['id']}")
# Everything else that waits would take the worker's time.
sql(f"update jobs set sent=now(),state='sent' where sent is null and recipient<>'{late}'")
sql(f"update jobs set due=now()-interval '1 minute' where space='{space}' and recipient='{late}'")
fine(mode="dead", hooks="off")
worker(**hosted)
check("while nobody knows whether it was paid, no email asks for the money", got(late) == [] and order(c["id"]).get("checkout"), got(late))
fine(hooks="off")
due_now()
worker()
worker(**hosted)
check("once it is known, the one email says that it is paid", order(c["id"])["paid"] == 10000 and len(got(late)) == 1 and got(late)[0].startswith("Booking confirmed"), (got(late), order(c["id"])["status"], sql(f"select string_agg(kind||' '||state||' '||coalesce(detail,'')||' '||due,'|') from jobs where space='{space}' and recipient='{late}'")))
fine()

configure(upfront="Percentage", upfrontAmount=5000, autoReserve=True, balanceDays=60)
c = book("asked@example.com")
code, v = owner("charge", c["id"], amount=5000)
told = mail("asked@example.com", "Payment link%")
check("the office's email has the page to pay on, and the link that lasts beside it", v["url"] in told and "/balance?store=" in told and "The button works for 30 minutes." in told, told)
pay(page_of(v["url"]))
heard = mail(email, f"%Payment received%booking #{c['id']}")
check("the owner hears what was paid and what is still due", "USD 50.00 paid by card, USD 50.00 still due." in heard, heard)
code, v = owner("hold", c["id"], amount=5000)
told = sql(f"select kind||' '||subject||' '||body from jobs where space='{space}' and recipient='asked@example.com' and body like '%held on your card%'")
check("a deposit is held and not charged, and the email never calls it a payment", told.startswith("hold Security deposit for booking") and "It is not a payment: nothing is charged now." in told and "/pay/card" not in told, told)
v = look(page_of(v["url"]))[1]
check("nor does the page", v["hold"] is True and v["name"].startswith("Security deposit #"), v)
link = key_of(told)
code, v = call(guest, "balance", "/pay", slug=prefix, id=int(link["id"]), key=link["key"])
check("the link that lasts asks for the deposit until it is there", v.get("hold") == 5000, v)
page = rows(c["id"], "open")[0]
pay(page)
check("and then no more", "hold" not in call(guest, "balance", "/pay", slug=prefix, id=int(link["id"]), key=link["key"])[1])

write(a, "product", name="Only one", rate=8000, stock=1, visible=True)
write(a, "trialOrder", start=str(start), end=str(start + datetime.timedelta(days=1)))
publish(run("preflight"))
c = book("last@example.com", name=next(p for p in get(guest, path)["products"] if p["name"] == "Only one"))
page = opened(c)
sql(f"update products set f_stock=0 where space='{space}' and f_name='Only one'")
pay(page)
check("paid for the last one, and somebody took it: the money is on the order, and the owner is told", order(c["id"])["paid"] == 4000 and order(c["id"])["status"] == "Requested" and mails(email, "%Paid, not reserved%") == 1, order(c["id"])["status"])

oid, pi = paid("gift@example.com", 10000)
fine(hooks="off")
owner("refund", oid, amount=3000, pi=pi, owed=False)
sql(f"update orders set record=record||'{{\"created\":\"{today - datetime.timedelta(days=1)}\"}}' where space='{space}' and id={oid}")
worker()
check("what was given back for good is not asked for again", balance(order(oid)) == 0 and mails("gift@example.com", "Balance due%") == 0, balance(order(oid)))
fine()

# ------------------------------------------------------------------ Automations
for name, action, text in (("Thank them", "Create task", "Send a card"), ("Mark", "Tag order", "paid by card")):
    write(a, "rules", name=name, event="Payment", action=action, text=text, enabled=True)
oid, pi = paid("rules@example.com")
tasks = lambda: [t["text"] for t in get(a, "/api")["tasks"] if t["order"] == oid]
check("a payment with Square runs the automations for payments", tasks() == ["Send a card"] and order(oid)["tags"] == "paid by card", (tasks(), order(oid).get("tags")))
owner("refund", oid, amount=1000, pi=pi)
check("and a refund none of them", tasks() == ["Send a card"], tasks())
for r in get(a, "/api")["rules"]:
    write(a, "rules", id=r["id"], remove=True)

# ------------------------------------------------------------------ The link of an accepted quote
def quoted():
    """As a signed quote leaves an order (server/agreements.mjs): the worker makes the link."""
    c = book("quote@example.com")
    agreement = {"kind": "quote", "envelope": "e" + str(c["id"]), "status": "signed", "accepted": "reserved", "payment": "pending", "payAt": int(time.time() * 1000), "quoted": {"total": 10000, "deposit": 5000}}
    code, v = staff("status", c["id"], status="Reserved")
    assert code == 200, (code, v)
    sql(f"update orders set record=record||'{json.dumps({'agreement': agreement})}' where space='{space}' and id={c['id']}")
    return c["id"]


# The worker follows these up only where there is a SignuDoc, and asks it nothing about a signed one.
follow = lambda: worker(SIGNUDOC_URL="http://127.0.0.1:9", SIGNUDOC_API_KEY="sd_fixture", SIGNUDOC_WEBHOOK_SECRET="sd_fixture")
oid = quoted()
with ThreadPoolExecutor(2) as many:
    list(many.map(lambda _: follow(), range(2)))
o = order(oid)
told = mails("quote@example.com", "Payment link%")
check("an accepted quote gets one link, for what is due", o["agreement"]["payment"] == "sent" and o["checkout"]["amount"] == 5000 and len(rows(oid, "open")) == 1 and told == 1, (o["agreement"], rows(oid, "open"), told))
check("which lasts for about a day", 22 * 3600 < o["checkout"]["until"] / 1000 - time.time() < 24 * 3600, o["checkout"])
again = json.loads(sql(f"select record from orders where space='{space}' and id={oid}"))
again["agreement"]["payment"] = "pending"
again.pop("checkout")
sql(f"update orders set record='{json.dumps(again)}' where space='{space}' and id={oid}")
follow()
check("the worker cut off in the middle makes the same page once more, not another", order(oid)["checkout"]["id"] == o["checkout"]["id"] and len(rows(oid, "open")) == 1, (order(oid).get("checkout"), o["checkout"]))
owner("expire", oid)
now = step(key=REAL, do="replace")["key"]
hour_later()
worker()
oid = quoted()
follow()
o = order(oid)
check("a quote that is accepted while the key is refused stays accepted, and its link waits", o["status"] == "Reserved" and o["agreement"]["payment"] == "pending" and not o.get("checkout"), (o["status"], o["agreement"], o.get("checkout")))
code, v = connections("connect", key=now)
sql(f"update orders set record=jsonb_set(record,'{{agreement,payAt}}','{int(time.time() * 1000) - 1000}') where space='{space}' and id={oid}")
follow()
check("with the new key it follows", order(oid)["agreement"]["payment"] == "sent" and order(oid).get("checkout"), (code, v, order(oid)["agreement"]))
owner("expire", oid)

# ------------------------------------------------------------------ Nobody can tell
c = book("dark@example.com")
page = opened(c)
fine(mode="lost", only=PAY, hooks="off")
pay(page)
fine(hooks="off")
later = step(key=now, do="replace")["key"]
# The owner is the first who hears of it.
sql(f"update square_pages set due=now() where id='{page}'")
code, v = owner("expire", c["id"])
o = order(c["id"])
check("without a key nobody can tell how a page ended: it comes off the order, and somebody is to look", code == 200 and not o.get("checkout") and listed(c["id"]) and "Square" in json.dumps(v), (code, v, listed(c["id"])))
connections("connect", key=later)
sql(f"update square_pages set due=now() where id='{page}'")
worker()
worker()
o = order(c["id"])
check("with a new key Relay finds it by itself, and the owner hears that it was paid", o.get("paid") == 5000 and not any("look" in t.lower() for t in listed(c["id"])) and mails(email, f"%Late card payment · booking #{c['id']}") == 1, (o.get("paid"), listed(c["id"]), row(page, "state||due")))
fine()

# ------------------------------------------------------------------ Cards that somebody tries out
c = book()
page = opened(c)
seat = int(time.time()) % 60000
thief = {"X-Forwarded-For": f"10.{seat // 250}.{seat % 250}.9"}
said = []
for n in range(24):
    code, v = call(new(), "pay", "/pay/card/take", headers=thief, page=page, token=DECLINED)
    said.append(code)
    if v.get("state") == "ended":
        page = opened(c)
check("after twenty cards that did not work, whoever tries them has to wait", 429 in said and said.index(429) == 21, said)
code, v = call(new(), "pay", "/pay/card/take", headers={"X-Forwarded-For": thief["X-Forwarded-For"] + "9"}, page=opened(book()), token=OK)
check("and nobody else in the store has to", v.get("state") == "done", (code, v))

# ------------------------------------------------------------------ Words
said = "\n".join(read) + sql(f"select string_agg(subject||' '||body||coalesce(html,''),'|') from jobs where space='{space}'")
check("in a store with Square nobody ever reads the name Stripe", "Stripe" not in said and "stripe.com" not in said, [said[max(0, m.start() - 150):m.end() + 50] for m in re.finditer("[Ss]tripe", said)][:2])
check("nor what Square itself says about a payment", "square-own-words" not in said)
rows_ = [p for o in get(a, "/api")["orders"] for p in o.get("payments") or [] if p["method"] == "Square"]
check("every payment, kept deposit and refund is on the store's own day", len(rows_) > 25 and {p["date"] for p in rows_} == {str(its_day())} != {str(datetime.date.today())}, {p["date"] for p in rows_})

# ------------------------------------------------------------------ Two companies
# Stripe is ready as after its own pages, which outage-stand-in.py does not have.
fine()
sql(f"update spaces set prefs=prefs||'{{\"account\":\"acct_both\"}}' where id='{space}'")


def told_stripe(kind, obj):
    e = {"id": "evt_" + os.urandom(10).hex(), "object": "event", "type": kind, "created": int(time.time()), "livemode": False, "account": "acct_both", "data": {"object": obj}}
    p, t = json.dumps(e), int(time.time())
    sig = hmac.new(b"whsec_fixture", f"{t}.{p}".encode(), hashlib.sha256).hexdigest()
    return requests.post(url + "/hooks", data=p, headers={"Content-Type": "application/json", "Stripe-Signature": f"t={t},v1={sig}"}).status_code


def by_stripe(oid):
    return told_stripe("checkout.session.completed", stripe("pay", id=order(oid)["checkout"]["id"]))


def three(company):
    """A payment, a hold, a refund on its way and an open page, all with the company of now."""
    pays, hold, refund, page = (book()["id"] for _ in range(4))
    for oid, op in ((pays, "charge"), (hold, "hold"), (refund, "charge")):
        code, v = owner(op, oid, amount=5000)
        assert code == 200, (code, v)
        assert company == "square" and pay(page_of(v["url"]))[1]["state"] == "done" or company == "stripe" and by_stripe(oid) == 200
    stripe("set", mode="ok", becomes="pending")
    code, v = owner("refund", refund, amount=2000, pi=order(refund)["payments"][0]["pi"])
    assert code == 200, (code, v)
    stripe("set", mode="ok")
    code, v = owner("charge", page, amount=5000)
    return pays, hold, refund, page, v["url"]


n = len(sent(".*"))
at_stripe = lambda: requests.get("http://127.0.0.1:3190/__state").json()
mine = three("square")
code, v = connections("use", by="stripe")
check("the owner changes to Stripe", code == 200 and v["card"]["by"] == "stripe", (code, v))
theirs = three("stripe")
check("new payments are Stripe's", order(theirs[0])["payments"][0]["method"] == "Stripe" and theirs[4].startswith("https://checkout.stripe.com/"), theirs)
v = pay(page_of(mine[4]))[1]
check("a page of Square that somebody has open still works", v.get("state") == "done" and order(mine[3])["payments"][0]["method"] == "Square", v)


def settled(name, of, pi_of):
    pays, hold, refund, *_ = of
    code, v = owner("refund", pays, amount=1000, pi=order(pays)["payments"][0]["pi"])
    p = order(pays)["payments"][-1]
    check(f"a payment with {name} goes back there, whoever takes the cards now", code == 200 and p["amount"] == -1000 and p["method"] == name and pi_of(p["refund"]), (code, v, p))
    code, v = owner("release", hold)
    check(f"a deposit held with {name} is let go there", code == 200 and not order(hold).get("authorization"), (code, v))


settled("Square", mine, lambda r: r.startswith("sq:"))
r = next(p for p in order(mine[2])["payments"] if p.get("refund"))
step(refund=plain(r["refund"]), to="COMPLETED")
check("and a refund on its way at Square arrives", until(lambda: not any(p.get("pending") for p in order(mine[2])["payments"])), order(mine[2])["payments"])
code, v = connections("use", by="square")
check("and back to Square", code == 200 and v["card"]["by"] == "square", (code, v))
settled("Stripe", theirs, lambda r: r.startswith("re_"))
r = next(p for p in order(theirs[2])["payments"] if p.get("refund"))
told_stripe("refund.updated", stripe("refund", id=r["refund"], status="succeeded"))
check("and a refund on its way at Stripe arrives", not any(p.get("pending") for p in order(theirs[2])["payments"]), order(theirs[2])["payments"])
by_stripe(theirs[3])
check("a page of Stripe that somebody had open is paid and on the order", order(theirs[3])["payments"][0]["method"] == "Stripe" and order(theirs[3])["paid"] == 5000, order(theirs[3])["payments"])
c = book()
owner("charge", c["id"], amount=5000)
connections("use", by="stripe")
stripe_page = online(c)[1].get("url", "")
check("whoever goes to pay after the change gets a page of the new company, and the old one ends", stripe_page.startswith("https://checkout.stripe.com/") and not rows(c["id"], "open"), (stripe_page, rows(c["id"], "open")))
log = json.dumps(at_stripe()["log"]), json.dumps([[v["what"], v.get("query"), v.get("body")] for v in at_square()["log"]])
check("neither company ever hears of what is the other's", "sq:" not in log[0] and "/pi_" not in log[1] and "/re_" not in log[1] and "cs_test" not in log[1])
connections("use", by="square")

# ------------------------------------------------------------------ Disconnecting
oid, pi = paid()
fine(hooks="off")
owner("refund", oid, amount=1000, pi=pi)
code, v = connections("disconnect")
check("Square stays connected while a refund is on its way", code == 409 and sql(f"select secret is not null from connections where space='{space}' and kind='cards'") == "t", (code, v))
# What has to be over before an older release runs on this database, as README tells it.
before = re.search(r"```sql\s+(select space, id as booking.*?)```", open("README.md").read(), re.S)[1].replace("\n", " ")
open_ = lambda: [r.split("|")[1:] for r in sql(before.rstrip("; ")).splitlines() if r.startswith(space)]
check("the question in README before an older release finds that refund", [str(oid), "refund on its way"] in open_(), open_())
for r in at_square()["refunds"]:
    if r["status"] == "PENDING":
        step(refund=r["id"], to="COMPLETED")
for o in get(a, "/api")["orders"]:
    if o.get("authorization"):
        owner("release", o["id"])
    if o.get("checkout"):
        owner("expire", o["id"])
hour_later()
due_now()
worker()
due_now()
worker()
check("and nothing once all of it is settled", open_() == [], open_())
fine()

# Somebody pays in the very moment in which the owner disconnects.
c = book()
page = opened(c)
fine(mode="slow", seconds=1, only=PAY)
with ThreadPoolExecutor(2) as many:
    pressed = many.submit(pay, page)
    time.sleep(0.15)
    gone = many.submit(connections, "disconnect")
    v, (code, w) = pressed.result()[1], gone.result()
fine()
o = order(c["id"])
check("somebody pays while the owner disconnects: it is on the order, or nothing was sent", (v.get("state") == "done" and o["paid"] == 5000 and len(charged(page)) == 1) or (v.get("state") == "ended" and not payments_of(page) and not o.get("paid")), (v, code, w, o.get("paid"), payments_of(page)))
if code != 200:
    code, w = connections("disconnect")
check("then it is disconnected", code == 200 and sql(f"select secret is null from connections where space='{space}' and kind='cards'") == "t" and not at_square()["subscriptions"], (code, w, at_square()["subscriptions"]))
code, v = pay(opened_ := page)
check("and its pages are of no use any more", v.get("state") in ("done", "ended") and len(charged(page)) <= 1, (code, v))

# ------------------------------------------------------------------ The key is nowhere
keys = [REAL, now, later]
export = sql(f"select string_agg(to_jsonb(a)::text,'|') from audit a where space='{space}'")
said = "\n".join(read) + export + a.get(url + "/api").text + a.get(url + "/connections").text + sql(f"select core_load(id,data)::text||prefs::text||config::text from spaces where id='{space}'")
check("the key is in no answer, no email, no history and no data of the store", not [k for k in keys if k in said])
log = open(os.environ["SQUARE_LOG"]).read() + "\n".join(worker_said)
check("nor in what Relay and its worker write down, and neither is a card or a word of Square", log and not [k for k in (*keys, "cnon:", "square-own-words", "4111") if k in log], [k for k in (*keys, "cnon:", "square-own-words", "4111") if k in log])
dump = subprocess.check_output(["pg_dump", "--data-only", "relaycoretest"], text=True)
check("nor in the database, but for the sealed row", not [k for k in (*keys, "cnon:") if k in dump])
missed = [r for r in at_square()["log"] if r.get("version") != at_square()["log"][0].get("version")]
check("Square was always asked in the same version of its API", not missed, missed[:2])

print(sum(results), "of", len(results), "checks passed")
sys.exit(not all(results))
