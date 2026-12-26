"""Money at Square, against a stand-in for it (square-stand-in.py, port 3203): paying on Relay's own card
page, holds, refunds, and what Relay makes of a Square that answers late, twice, wrongly or not at all.
What the worker finds out counts as much as what Square tells, so most of it is tried without its news.
No real key, card or service. Runs in square-qa.sh, or beside the servers of the core suite."""
import atexit, json, re, socket, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:700]), flush=True)


def up(port):
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) == 0


if not up(3203):
    mine = subprocess.Popen([sys.executable, "-I", "square-stand-in.py"])
    atexit.register(mine.kill)
    while not up(3203):
        time.sleep(0.1)

# ------------------------------------------------------------------ Helpers
REAL, TEST = "relay_square_fixture_real", "relay_square_fixture_test"
PAY = r"^POST /v2/payments$"
OK, DECLINED = "cnon:card-nonce-ok", "cnon:card-nonce-declined"
square = lambda what, **kw: requests.post("http://127.0.0.1:3203/__" + what, json=kw).json()
state = lambda: square("state")
sent = lambda what=PAY: [v for v in state()["log"] if re.search(what, v["what"])]
step = lambda **kw: square("step", **kw)
quiet = dict(hooks="off")


def call(s, op, path, **kw):
    r = s.post(url + path, json=dict(op=op, **kw))
    return r.status_code, r.json()


def owner(op, oid, **kw):
    return call(a, op, "/pay", space=space, id=oid, rev=get(a, "/api")["rev"], **kw)


def order(oid):
    return next(o for o in get(a, "/api")["orders"] if o["id"] == oid)


def worker(**due):
    """A round of the worker, for which everything about these tables is due that `due` names."""
    if "pages" in due:
        sql("update square_pages set due=now(),closes=case when closes is null then null else least(closes,now()) end where due is not null")
    if "money" in due:
        sql(f"update connections set due=now() where space='{space}' and kind='cards'")
    r = subprocess.run(["node", "server/worker.mjs", "--once"], env={**os.environ, "RELAY_ORIGIN": url}, capture_output=True, text=True, timeout=180)
    return r.stdout + r.stderr


def until(fn, seconds=8):
    end = time.time() + seconds
    while time.time() < end:
        if fn():
            return True
        time.sleep(0.2)
    return False


def connect(key):
    sql("delete from limits where bucket like 'connections:%'")
    code, v = call(a, "connect", "/connections", space=space, card="cards", key=key, use=True)
    assert code == 200, (code, v)
    return v


mails = lambda like: int(sql(f"select count(*) from jobs where space='{space}' and recipient='{email}' and subject ilike '%{like}%'"))
look = lambda page: call(guest, "look", "/pay/card/take", page=page)
pay = lambda page, token=OK, s=None: call(s or guest, "pay", "/pay/card/take", page=page, token=token)
page_of = lambda oid: order(oid)["checkout"]["id"][3:]
row = lambda page, what="state": sql(f"select {what} from square_pages where id='{page}'")
at_square = lambda page: [p for p in state()["payments"] if p.get("reference_id") == page]
count = 0


def book():
    global count
    count += 1
    day = start + datetime.timedelta(days=2 * count)
    r = post(guest, "request", path, lines=[dict(item, qty=1)], start=str(day), end=str(day + datetime.timedelta(days=1)), name="Pat Doe", email=f"pat{count}{email}")
    return r["receipt"]


def link(oid, amount, op="charge"):
    code, v = owner(op, oid, amount=amount)
    assert code == 200, (code, v)
    return page_of(oid)


def paid(amount=1000, oid=None):
    """A booking paid by card: its number and the id of the payment."""
    oid = oid or book()
    page = link(oid, amount)
    code, v = pay(page)
    assert v["state"] == "done", (code, v)
    return oid, order(oid)["payments"][-1]["pi"]


def held(amount=1000, token=OK):
    oid = book()
    code, v = pay(link(oid, amount, "hold"), token)
    assert v["state"] == "done", (code, v)
    return oid, order(oid)["authorization"]


plain = lambda pi: pi.split("/")[1]
write(a, "product", name="Frame tent", rate=2000, stock=9, visible=True, deposit=1000)
write(a, "trialOrder", start=str(start), end=str(start + datetime.timedelta(days=1)))
publish(run("preflight"))
item = next(p for p in get(guest, path)["products"] if p["name"] == "Frame tent")
square("set", mode="ok", **quiet)
connect(REAL)

# ------------------------------------------------------------------ A customer pays
one = book()
code, v = owner("charge", one, amount=1000)
page = page_of(one)
check("a payment link is a page of the store itself", v.get("url") == f"{url}/pay/card#{page}", (code, v))
code, v = look(page)
check("the page says what it is for", (v["state"], v["amount"], v["currency"], v["hold"], v["test"]) == ("open", 1000, "USD", False, False) and v["name"].endswith(f"#{one}") and v["store"] == "Studio", v)
check("and has what Square's field needs", (v["app"], v["location"], v["country"], v["script"]) == ("sq0idp-fixturereal", "LREALMAIN0001", "US", "https://web.squarecdn.com/v1/square.js"), v)
check("nothing of the customer is in it, nor the key", not any(t in json.dumps(v) for t in ("Pat", email, REAL)), v)
check("a page nobody knows", look("0" * 8 + "-0000-4000-8000-" + "0" * 12) == (404, {"error": "This card page is not valid. Open your booking to pay."}) and look("x")[0] == 404)
code, v = pay(page, DECLINED)
check("a card that the bank declines", code == 402 and v["error"] == "Your bank declined this card. You were not charged. Try another card." and v["state"] == "open", (code, v))
code, v = pay(page, "cnon:card-nonce-rejected-cvv")
check("a wrong code says to look at the details", code == 402 and v["error"].startswith("Something in the card details is not right. You were not charged."), (code, v))
code, v = pay(page, "cnon:card-nonce-expired")
check("a form that was open for too long", code == 402 and v["error"] == "Enter your card once more. You were not charged.", (code, v))
code, v = pay(page, "")
check("nothing is sent without a card", code == 400 and len(sent()) == 3, (code, v))
code, v = pay(page)
o = order(one)
check("then it works", code == 200 and v["state"] == "done" and v["to"].endswith("&card=received") and v["to"].startswith(url), (code, v))
check("the money is on the order, as paid with Square", o["paid"] == 1000 and [(p["method"], p["amount"]) for p in o["payments"]] == [("Square", 1000)] and not o.get("checkout") and row(page) == "noted", o["payments"])
b = sent()[-1]["body"]
check("Square was told the amount, the number of the booking and the page, and nothing about the customer", b == {
    "idempotency_key": page + "-4", "source_id": OK, "location_id": "LREALMAIN0001", "amount_money": {"amount": 1000, "currency": "USD"}, "autocomplete": True,
    "reference_id": page, "note": look(page)[1]["name"] + " · Relay", "customer_details": {"customer_initiated": True, "seller_keyed_in": False}}, b)
code, v = pay(page)
check("paying once more on it charges nobody", v["state"] == "done" and len(sent()) == 4 and order(one)["paid"] == 1000, (code, v))
check("nothing of a card is kept", "cnon" not in subprocess.check_output(["pg_dump", "--data-only", "relaycoretest"], text=True))

page = link(book(), 1000)
with ThreadPoolExecutor(8) as many:
    said = list(many.map(lambda _: pay(page, s=new())[1].get("state"), range(8)))
check("eight presses at once are one payment", len(at_square(page)) == 1 and "done" in said and set(said) <= {"done", "asking"}, (said, len(at_square(page))))
page = link(book(), 1000)
for _ in range(10):
    code, v = pay(page, DECLINED)
check("after ten cards that did not work the page ends", v["state"] == "ended" and pay(page)[1]["state"] == "ended" and not [p for p in at_square(page) if p["status"] != "FAILED"], (code, v))

# Whoever tries out cards is stopped where they sit, and nobody else.
from_ = new()
from_.headers["X-Forwarded-For"] = "198.18.%d.%d" % tuple(os.urandom(2))
said = []
while len(said) < 25:
    if len(said) % 9 == 0:
        page = link(book(), 1000)
    said.append(pay(page, DECLINED, from_))
check("after twenty declined cards from one address it has to wait", [c for c, v in said] == [402] * 21 + [429] * 4 and said[-1][1]["error"] == "Try again in five minutes.", [c for c, v in said])
check("and everybody else goes on", pay(page)[1]["state"] == "done")

# ------------------------------------------------------------------ Without an answer
two = book()
page, before = link(two, 1000), len(sent())
square("set", mode=["lost"], only=PAY, **quiet)
code, v = pay(page)
tries = sent()[before:]
check("when the answer gets lost the same is sent once more, and that is one payment", v["state"] == "done" and len(tries) == 2 and tries[0]["body"] == tries[1]["body"] and len(at_square(page)) == 1 and order(two)["paid"] == 1000, (v, len(tries)))

two = book()
page = link(two, 1000)
square("set", mode="lost", only=PAY, **quiet)
code, v = pay(page)
check("when no answer comes at all, nobody claims that it worked or that it did not", code == 200 and v == {"state": "asking"} and row(page) == "asking" and not order(two).get("paid"), (code, v))
check("and nobody pays a second time meanwhile", pay(page)[1]["state"] == "asking" and look(page)[1]["state"] == "asking" and len(at_square(page)) == 1)
code, v = owner("expire", two)
check("the office cannot take the page off the order until it is known", code == 503 and order(two).get("checkout"), (code, v))
code, v = call(a, "disconnect", "/connections", space=space, card="cards")
check("nor disconnect Square", code == 409, (code, v))
square("set", mode="ok", **quiet)
worker(pages=1)
check("the worker finds it in Square's list and puts it on the order", order(two)["paid"] == 1000 and row(page) == "noted" and look(page)[1]["state"] == "done", (order(two).get("paid"), row(page)))

two = book()
page = link(two, 1000)
square("set", mode="dead", only=PAY, **quiet)
code, v = pay(page)
square("set", mode="ok", **quiet)
sql(f"update square_pages set due=now() where id='{page}'")
check("one that never got there: the list is read first, then what may be on its way is stopped", v["state"] == "asking" and look(page)[1]["state"] == "asking" and sent(r"^POST /v2/payments/cancel$")[-1]["body"] == {"idempotency_key": page + "-1"}, (v, row(page)))
worker()
check("then Square's list gets a minute", row(page, "state||' '||(closes>now()+interval '50 seconds')||(due=closes)") == "asking truetrue", row(page, "state||' '||closes||' '||due"))
sql(f"update square_pages set due=now(),closes=now() where id='{page}'")
v = look(page)[1]
check("nothing is there: the page ends, and says that this is not quite certain", v["state"] == "ended" and v["sure"] is False and not order(two).get("checkout"), v)
check("the order can be paid with a new page", pay(link(two, 1000))[1]["state"] == "done" and order(two)["paid"] == 1000)

# It was there after all, and only the list was late.
two = book()
page = link(two, 1000)
square("set", mode=["lost", "lost"], only=PAY, lag=3600, **quiet)
pay(page)
for _ in range(2):
    sql(f"update square_pages set due=now(),closes=case when closes is null then null else now() end where id='{page}'")
    v = look(page)[1]
check("a payment that Square's list does not show yet", v["state"] == "ended" and at_square(page) and row(page, "due>now()+interval '14 minutes'") == "t", (v, row(page, "due")))
square("set", mode="ok", **quiet)
worker(pages=1)
check("is found later, and nobody has to do anything", order(two)["paid"] == 1000 and row(page) == "noted", (order(two), row(page)))

# Square answers after 20 seconds, and everybody asks meanwhile.
two = book()
page, before = link(two, 1000), len(sent())
square("set", mode="slow", seconds=20, only=PAY, **quiet)
with ThreadPoolExecutor(4) as many:
    press = many.submit(pay, page, OK, new())
    others = []
    for _ in range(4):
        time.sleep(4)
        others.append(many.submit(look, page))
        others.append(many.submit(worker))
    said = [f.result()[1]["state"] if type(f.result()) is tuple else "" for f in others]
square("set", mode="ok", **quiet)
check("one press is one sender, however long Square takes", press.result()[1] == {"state": "asking"} and set(said) == {"asking", ""} and len(sent()) == before + 2 and len(at_square(page)) == 1, (press.result(), said, len(sent()) - before))
worker(pages=1)
check("and one payment", order(two)["paid"] == 1000 and len(at_square(page)) == 1, order(two)["paid"])

# It only gets there after Relay has stopped it, looked twice and let the page go.
two = book()
page = link(two, 1000)
square("set", mode="late", seconds=26, only=PAY, **quiet)
code, v = pay(page)
square("set", mode="ok", **quiet)
for _ in range(2):
    sql(f"update square_pages set due=now(),closes=case when closes is null then null else now() end where id='{page}'")
    look(page)
check("nothing came of it, as it seems", v == {"state": "asking"} and row(page) == "ended" and not at_square(page), (v, row(page)))
check("then it did", until(lambda: at_square(page), 30))
time.sleep(1)
worker(pages=1)
check("late money goes on the order, and the owner hears of it once", order(two)["paid"] == 1000 and len(at_square(page)) == 1 and mails(f"Late card payment · booking #{two}") == 1 and row(page) == "noted", (order(two)["paid"], row(page)))

# The same while the page after it is open already, for all of it once more.
two = book()
page = link(two, 2000)
square("set", mode=["lost", "lost"], only=PAY, lag=3600, **quiet)
pay(page)
for _ in range(2):
    sql(f"update square_pages set due=now(),closes=case when closes is null then null else now() end where id='{page}'")
    look(page)
other = link(two, 2000)
square("set", mode="ok", **quiet)
check("nothing was found, so there is another page", row(page) == "ended" and look(other)[1]["state"] == "open", (row(page), look(other)))
worker(pages=1)
o = order(two)
check("late money ends the page that asks for it once more", o["paid"] == 2000 and row(page) == "noted" and not o.get("checkout") and row(other) == "ended", (o["paid"], row(page), o.get("checkout"), row(other)))
check("and nobody pays twice", pay(other)[1]["state"] == "ended" and not at_square(other), pay(other))
code, v = owner("charge", two, amount=1)
check("nor does the office ask for more", code == 409, (code, v))
two = book()
page = link(two, 2000)
square("set", mode=["lost", "lost"], only=PAY, lag=3600, **quiet)
pay(page)
for _ in range(2):
    sql(f"update square_pages set due=now(),closes=case when closes is null then null else now() end where id='{page}'")
    look(page)
other = link(two, 2000)
square("set", mode="dead", only="^GET /v2/payments$")
square("hook", type="payment.updated", id=at_square(page)[0]["id"])
check("also in the minutes in which Relay cannot take that page off, as Square does not answer", order(two)["paid"] == 2000 and page_of(two) == other and look(other)[1]["state"] == "ended" and pay(other)[1]["state"] == "ended" and not at_square(other), (order(two)["paid"], order(two).get("checkout"), look(other)))
square("set", mode="ok", **quiet)
worker(pages=1)
check("then it comes off the order", not order(two).get("checkout") and row(other) == "ended", (order(two).get("checkout"), row(other)))

# Square says "when possible" of finishing a payment, so one can stay as it is.
two = book()
page = link(two, 1000)
square("set", stuck=True, **quiet)
code, v = pay(page)
worker(pages=1)
check("a payment that Square does not finish at once gets some minutes", v == {"state": "asking"} and row(page) == "asking" and not order(two).get("paid") and not sent("/complete$"), (code, v, row(page)))
sql(f"update square_pages set asked=now()-interval '6 minutes' where id='{page}'")
worker(pages=1)
check("then Relay has it finished, and the money is on the order", [p["status"] for p in at_square(page)] == ["COMPLETED"] and order(two)["paid"] == 1000 and row(page) == "noted", (at_square(page), row(page)))
two = book()
page = link(two, 1000)
code, v = pay(page)
sql(f"update square_pages set asked=now()-interval '6 minutes' where id='{page}'")
square("set", mode={"status": 400, "category": "INVALID_REQUEST_ERROR", "code": "BAD_REQUEST"}, only="/complete$", **quiet)
worker(pages=1)
square("set", mode="ok", **quiet)
for _ in range(2):
    sql(f"update square_pages set due=now(),closes=case when closes is null then null else now() end where id='{page}'")
    worker()
check("one that cannot be finished is let go, and the customer can go on", [p["status"] for p in at_square(page)] == ["CANCELED"] and row(page) == "ended" and not order(two).get("checkout") and pay(link(two, 1000))[1]["state"] == "done", (at_square(page), row(page)))

# One that Square left unfinished, on a page that the store took off its order, and then the
# customer paid in another way. Nobody is charged a second time for it.
for how in ("cash", "a new link"):
    two = book()
    page = link(two, 2000)
    square("set", stuck=True, **quiet)
    pay(page)
    square("set", mode=401, only="payments", **quiet)
    code, v = owner("expire", two)
    square("set", mode="ok", stuck=how == "cash", **quiet)
    assert code == 200 and not order(two).get("checkout") and row(page) == "asking", (code, v, row(page))
    if how == "cash":
        write(a, "payment", id=two, amount=2000, method="Cash")
    else:
        assert pay(link(two, 2000))[1]["state"] == "done"
    sql(f"update square_pages set asked=now()-interval '6 minutes' where id='{page}'")
    square("set", mode="ok", **quiet)
    for _ in range(2):
        sql(f"update square_pages set due=now(),closes=case when closes is null then null else now() end where id='{page}'")
        worker()
    check(f"an unfinished payment is let go when the booking was paid with {how} meanwhile", [p["status"] for p in at_square(page)] == ["CANCELED"] and order(two)["paid"] == 2000 and row(page) == "ended", (at_square(page), order(two).get("paid"), row(page)))

# A part of it went back in Square before Relay had found it.
two = book()
page = link(two, 1000)
square("set", mode="lost", only=PAY, lowers=True, **quiet)
code, v = pay(page)
p = at_square(page)[0]
square("set", mode="ok", lowers=True, **quiet)
requests.post("http://127.0.0.1:3203/v2/refunds", headers={"Authorization": "Bearer " + REAL}, json={"idempotency_key": page, "payment_id": p["id"], "amount_money": {"amount": 300, "currency": "USD"}, "reason": "By hand"})
worker(pages=1)
check("a payment of which a part went back already is found all the same", v == {"state": "asking"} and at_square(page)[0]["amount_money"]["amount"] == 700 and order(two).get("paid") == 1000 and row(page) == "noted", (v, at_square(page), order(two).get("paid"), row(page)))
square("set", mode="ok", **quiet)
# A busy shop gives much back, and Square slows down whoever asks for each of them.
two = book()
page = link(two, 1000)
square("set", mode="dead", only=PAY, **quiet)
pay(page)
square("set", mode="ok", **quiet)
for cents in (100, 200):
    requests.post("http://127.0.0.1:3203/v2/refunds", headers={"Authorization": "Bearer " + REAL}, json={"idempotency_key": f"{page[:30]}{cents}", "payment_id": p["id"], "amount_money": {"amount": cents, "currency": "USD"}, "reason": "By hand"})
sql(f"update square_pages set due=now()+interval '1 hour' where due is not null;update square_pages set due=now() where id='{page}'")
before = len(sent("^GET /v2/(payments|refunds)"))
worker()
asked = [v["what"] for v in sent("^GET /v2/(payments|refunds)")[before:]]
check("to know that nothing was paid Relay reads Square's list, and asks for nothing one by one", row(page) == "asking" and set(asked) == {"GET /v2/payments"}, (row(page), asked))

# The key is gone for more than an hour, so the store has to look, and it did before Relay could.
two = book()
page = link(two, 1000)
square("set", mode="lost", only=PAY, **quiet)
pay(page)
sql(f"update square_pages set asked=now()-interval '2 hours' where id='{page}'")
square("set", mode=403, only="payments", **quiet)
worker(pages=1)
seen = [w for w in attention(a, None) if w[0] == two]
check("without access for more than an hour the order does not wait any longer: somebody is to look", not order(two).get("checkout") and seen and mails("Look at a payment in Square · booking #%d" % two) == 1 and row(page) == "asking", (seen, order(two).get("checkout"), row(page)))
write(a, "looked", id=two, pi="sq:" + page)
square("set", mode="ok", hooks="auto")
p = at_square(page)[0]["id"]
square("hook", type="payment.updated", id=p, times=3)
check("what somebody has looked at is not counted once more, and one email says so", not order(two).get("paid") and mails(f"Late card payment · booking #{two}") == 1 and row(page) == "noted", (order(two).get("paid"), mails(f"Late card payment · booking #{two}"), row(page)))
square("set", mode="ok", **quiet)

two = book()
page = link(two, 1000)
square("set", mode=["lost", 401], only=PAY, **quiet)
code, v = pay(page)
square("set", mode="ok", **quiet)
check("a refusal of the second sending says nothing about the first", v == {"state": "asking"}, (code, v))
worker(pages=1)
check("which had worked", order(two)["paid"] == 1000, order(two))

two = book()
page = link(two, 1000)
square("set", mode=[429, 429], only=PAY, **quiet)
code, v = pay(page)
check("a busy Square", v["state"] == "asking", (code, v))
square("set", mode="ok", **quiet)
worker(pages=1)
sql("update square_pages set due=now(),closes=now() where state='asking'")
worker()
check("then the customer can go on", row(page) == "ended" and not order(two).get("checkout"), row(page))

two = book()
page = link(two, 1000)
square("set", odd=True, **quiet)
code, v = pay(page)
check("a payment that Square gives with an error beside it is not taken for one", v == {"state": "asking"}, (code, v))
time.sleep(3.5)
square("set", mode="ok", **quiet)
for _ in range(2):
    sql("update square_pages set due=now(),closes=case when closes is null then null else now() end where state='asking'")
    worker()
check("and when Square takes it back, nothing was paid", row(page) == "ended" and not order(two).get("paid"), (row(page), order(two).get("paid")))

# A page from before, and a backup that does not know that it was paid.
two = book()
page = link(two, 1000)
backup = sql(f"select record from orders where space='{space}' and id={two}").replace("'", "''")
pay(page)
gone = order(two)["payments"][0]
sql(f"update square_pages set state='open',payment=null,answer=null,tries=0,due=null,created=created-interval '10 minutes' where id='{page}'")
sql(f"delete from payments where space='{space}' and booking={two};update orders set record='{backup}',f_paid=0 where space='{space}' and id={two}")
before = len(sent())
code, v = pay(page)
check("after a restored backup Square is asked first, and nobody pays twice", v["state"] == "done" and len(sent()) == before and order(two)["paid"] == 1000 and order(two)["payments"][0]["pi"] == gone["pi"], (code, v, len(sent()) - before, order(two)))
sql(f"update square_pages set created=created-interval '10 minutes' where state='open'")


def restored(oid, page, then):
    """Brings the order and its page back to a moment before `then`, as an older backup would."""
    was = sql(f"select record from orders where space='{space}' and id={oid}").replace("'", "''")
    then()
    sql(f"update square_pages set state='open',payment=null,answer=null,tries=0,due=null,closes=null,sure=true,created=created-interval '10 minutes' where id='{page}'")
    sql(f"delete from payments where space='{space}' and booking={oid};update orders set record='{was}',f_paid=0 where space='{space}' and id={oid}")


two = book()
page = link(two, 1000)
restored(two, page, lambda: pay(page))
square("set", mode="dead", only="^GET /v2/payments", **quiet)
code, v = owner("expire", two)
check("after a restored backup: a page that somebody may have paid on stays while Square does not answer", code == 503 and v["error"] == "Square is not answering. Try again in a minute." and page_of(two) == page and row(page) == "open", (code, v, row(page)))
square("set", mode="ok", **quiet)
code, v = owner("expire", two)
check("taking it off asks Square first, and the money goes on the order", code == 200 and "paid" in v["message"] and order(two).get("paid") == 1000 and row(page) in ("taken", "noted"), (code, v, order(two).get("paid"), row(page)))
two = book()
page = link(two, 1000)
restored(two, page, lambda: pay(page))
code, v = owner("sync", two)
check("so does a look at how the payment stands", code == 200 and v["message"] == "The customer paid." and order(two)["paid"] == 1000, (code, v, order(two).get("paid")))
two = book()
page = link(two, 1000)
restored(two, page, lambda: pay(page))
square("set", mode=401, only="payments", **quiet)
code, v = owner("expire", two)
check("with a key that Square refuses the order does not wait", code == 200 and not order(two).get("checkout") and look(page)[1]["state"] == "ended" and pay(page)[1]["state"] == "ended", (code, v, look(page)))
worker(pages=1)
square("set", mode="ok", **quiet)
check("and Relay goes on looking", row(page, "due>now()+interval '50 minutes'") == "t" and not order(two).get("paid"), row(page, "due"))
worker(pages=1)
check("until a key works: the money is on the order, and the owner hears of it", order(two).get("paid") == 1000 and mails(f"Late card payment · booking #{two}") == 1 and row(page) == "noted", (order(two).get("paid"), row(page)))
two = book()
page = link(two, 1000)
restored(two, page, lambda: pay(page))
square("set", mode="slow", seconds=3, only="^GET /v2/payments", **quiet)
with ThreadPoolExecutor(2) as many:
    press = many.submit(owner, "expire", two)
    time.sleep(1)
    before = len(sent())
    code, v = pay(page, OK, new())
    check("nobody pays once more while the office takes it off", press.result()[0] in (200, 503) and len(sent()) == before and len(at_square(page)) == 1, (press.result(), code, v))
square("set", mode="ok", **quiet)
worker(pages=1)
check("and it is one payment on the order", order(two).get("paid") == 1000 and len(order(two)["payments"]) == 1 and row(page) == "noted", (order(two).get("paid"), row(page)))

# ------------------------------------------------------------------ The page ends
two = book()
page = link(two, 1000)
check("the office takes the page off the order", owner("expire", two)[0] == 200 and look(page)[1]["state"] == "ended" and pay(page)[1]["state"] == "ended" and not at_square(page))
page = link(two, 1000)
sql(f"update square_pages set until=now()-interval '1 minute' where id='{page}'")
sql(f"update orders set record=jsonb_set(record,'{{checkout,until}}','{int(time.time() * 1000) - 60000}') where space='{space}' and id={two}")
check("a page whose time is over cannot be paid", look(page)[1]["state"] == "ended" and pay(page)[1]["state"] == "ended" and not at_square(page), look(page))
worker()
check("and the worker takes it off the order", not order(two).get("checkout") and row(page) == "ended", order(two).get("checkout"))

two = book()
page = link(two, 1000)
square("set", mode={"status": 403, "category": "INVALID_REQUEST_ERROR", "code": "CARD_PROCESSING_NOT_ENABLED"}, only=PAY, **quiet)
code, v = pay(page)
check("when it is the store that cannot take cards, the customer is not told that the card is bad", code == 402 and v["error"] == "This store cannot take card payments right now. Contact the store." and v["state"] == "ended" and v["sure"], (code, v))
square("set", mode="ok", **quiet)
check("the order does not wait for that page", until(lambda: not order(two).get("checkout")))

# Square took another amount than the page asked for.
two = book()
page = link(two, 1000)
square("set", mode="lost", only=PAY, **quiet)
pay(page)
square("set", mode="ok", hooks="auto")
sql(f"update square_pages set amount=1100 where id='{page}'")
p = at_square(page)[0]
square("hook", type="payment.updated", id=p["id"])
v = look(page)[1]
check("another amount does not go on the order: somebody looks at it", v["state"] == "ended" and v["error"].startswith("Your card was charged another amount") and not order(two).get("paid") and mails(f"Look at a payment in Square · booking #{two}") == 1 and any(w[0] == two for w in attention(a, None)), (v, attention(a, None)))

# ------------------------------------------------------------------ News
two = book()
page = link(two, 1000)
square("set", mode="lost", only=PAY, hooks="auto")
code, v = pay(page)
check("Square's news puts a payment on the order when its answer got lost", until(lambda: order(two).get("paid") == 1000) and look(page)[1]["state"] == "done", (v, state()["news"][-3:]))
square("set", mode="ok", hooks="early")
two = book()
page = link(two, 1000)
code, v = pay(page)
p = at_square(page)[0]
answers = square("hook", type="payment.updated", id=p["id"], times=3)
check("news that comes before the answer, and again and again, is one payment", v["state"] == "done" and order(two)["paid"] == 1000 and len(order(two)["payments"]) == 1 and [r["status"] for r in answers] == [200] * 3, (v, answers))
r = square("hook", type="payment.updated", id=p["id"], key="another")
check("news with a wrong signature is refused", [v["status"] for v in r] == [400], r)
r = square("hook", type="payment.updated", id=p["id"], key="")
check("and so is news without one", [v["status"] for v in r] == [400], r)
check("news about a store that is not there", requests.post(f"{url}/square-hook/{'0' * 8}-0000-4000-8000-{'0' * 12}", data="{}").status_code == 200)
square("set", mode="dead", only=r"^GET /v2/payments/")
r = square("hook", type="payment.updated", id=p["id"])
check("when Square does not answer it is to send the news again", [v["status"] for v in r] == [500], r)
square("set", mode="ok", hooks="auto")
step(payment=p["id"], do="twin")
check("a second payment for the same page: the owner hears that it is to be given back", until(lambda: mails(f"Second card payment · booking #{two}") == 1) and order(two)["paid"] == 2000, sql(f"select subject from jobs where space='{space}' and recipient='{email}' order by due desc limit 5"))
twice = lambda: int(sql(f"select count(*) from jobs where space='{space}' and recipient='{email}' and subject like '%#{two}'"))
n = twice()
other = [v for v in at_square(page) if v["id"] != p["id"]][0]
square("hook", type="payment.updated", id=other["id"], times=2)
check("once", twice() == n, (n, twice()))
square("set", mode="ok", **quiet)

# ------------------------------------------------------------------ Holds
three, pi = held()
o = order(three)
check("a deposit on hold", o["authorization"] == pi and o.get("held") and o["deposit"] == 1000 and not o.get("paid") and look(row_page := sql(f"select id from square_pages where booking={three} and space='{space}'"))[1]["to"].endswith("&card=held"), o)
b = sent()[-1]["body"]
check("Square was asked to hold it only", b["autocomplete"] is False and b["delay_action"] == "CANCEL", b)
code, v = owner("capture", three, amount=400, reason="A scratch")
o, p = order(three), at_square(row_page)[0]
check("a part of it is kept, and the rest is let go", code == 200 and o["kept"] == 400 and not o.get("authorization") and (p["status"], p["amount_money"]["amount"]) == ("COMPLETED", 400), (code, v, p))
three, pi = held()
code, v = owner("release", three)
check("a hold is released", code == 200 and not order(three).get("authorization") and next(p for p in state()["payments"] if p["id"] == plain(pi))["status"] == "CANCELED", (code, v))
three, pi = held()
page = sql(f"select id from square_pages where booking={three} and space='{space}'")
square("set", mode="ok", hooks="auto")
step(payment=plain(pi), do="twin")
check("a second hold for the same page is let go, and the first one stays", until(lambda: sorted(p["status"] for p in at_square(page)) == ["APPROVED", "CANCELED"]) and next(p for p in at_square(page) if p["id"] == plain(pi))["status"] == "APPROVED" and order(three)["authorization"] == pi, at_square(page))
square("set", mode="ok", **quiet)
three = book()
page = link(three, 1000, "hold")
square("set", mode="lost", only=PAY, **quiet)
pay(page)
square("set", mode="ok", **quiet)
sql(f"update orders set record=record-'checkout' where space='{space}' and id={three}")
worker(pages=1)
check("nor is one kept that no order asks for any more", [p["status"] for p in at_square(page)] == ["CANCELED"] and row(page) == "noted" and not order(three).get("authorization"), (at_square(page), row(page)))
three, pi = held(token="cnon:card-edit-not-allowed")
code, v = owner("capture", three, amount=400, reason="A scratch")
check("a card that does not let the hold be lowered", code == 409 and "Keep all of it" in v["error"] and order(three)["authorization"] == pi, (code, v))
code, v = owner("capture", three, amount=1000, reason="A scratch")
check("then all of it", code == 200 and order(three)["kept"] == 1000, (code, v))
code, v = owner("refund", three, amount=600, pi=pi)
check("and the rest goes back", code == 200 and order(three)["kept"] == 400, (code, v))

for name, mode, only in (
    ("the answer about keeping gets lost", ["lost"], "/complete$"),
    ("the answer about lowering gets lost", ["lost"], "^PUT "),
    ("keeping never gets there", ["dead"], "/complete$"),
):
    three, pi = held()
    square("set", mode=mode, only=only, **quiet)
    code, v = owner("capture", three, amount=400, reason="A scratch")
    square("set", mode="ok", **quiet)
    if order(three).get("awaiting"):
        check("when " + name + ", the office reads that it is not known yet", code == 503, (code, v))
        code, v = owner("capture", three, amount=400, reason="A scratch")
    p = next(p for p in state()["payments"] if p["id"] == plain(pi))
    o = order(three)
    check("when " + name + ", it is kept once all the same", o.get("kept") == 400 and o["paid"] == 400 and (p["status"], p["amount_money"]["amount"]) == ("COMPLETED", 400), (code, v, o.get("kept"), p["status"]))

three, pi = held()
square("set", mode="lost", only="/cancel$", **quiet)
code, v = owner("release", three)
square("set", mode="ok", **quiet)
if order(three).get("awaiting"):
    sql(f"update orders set record=jsonb_set(record,'{{awaiting,at}}','{int(time.time() * 1000) - 120000}') where space='{space}' and id={three}")
    worker()
check("a release whose answer got lost is found out", not order(three).get("authorization") and not order(three).get("awaiting"), (code, v, order(three).get("awaiting")))

three, pi = held()
# Between Relay's second look and its change somebody keeps all of it in Square.
square("set", mode="slow", seconds=2, only="^GET /v2/payments/", **quiet)
with ThreadPoolExecutor(1) as many:
    press = many.submit(owner, "capture", three, amount=400, reason="A scratch")
    between = until(lambda: len(sent("^GET /v2/payments/" + plain(pi))) == 2)
    time.sleep(0.5)
    step(payment=plain(pi), do="complete")
    code, v = press.result()
square("set", mode="ok", **quiet)
check("a hold that was kept in Square at the same moment is on the order as it is there", between and sent("^PUT ")[-1]["what"].endswith(plain(pi)) and code == 200 and order(three).get("kept") == 1000, (code, v, order(three).get("kept")))

# The office lets go of a deposit, and Square lets nobody in.
status = lambda pi: next(p["status"] for p in state()["payments"] if p["id"] == plain(pi))
waits = lambda oid: [w for w in attention(a, None) if w[0] == oid and "may still be held" in w[1]]
told = lambda oid: sql(f"select coalesce(string_agg(subject,'|'),'') from jobs where space='{space}' and kind='released' and booking={oid}")
three, pi = held()
code, v = owner("release", three)
check("the customer hears that the deposit is let go", code == 200 and told(three) == f"Security deposit released: USD 10.00: booking #{three}", (code, v, told(three)))
three, pi = held()
square("set", mode=401, only="payments", **quiet)
code, v = owner("release", three)
o = order(three)
check("without access a release takes the deposit off the order, and says that it is still held", code == 200 and not o.get("authorization") and v["message"] == "Square did not let Relay in, so USD 10.00 is still held on the customer's card. If the key was replaced at Square, paste the new one under Connections. Relay releases it as soon as it can.", (code, v))
check("the order stands under Needs attention for it", waits(three) and status(pi) == "APPROVED" and not told(three), (attention(a, None), status(pi), told(three)))
worker(money=1)
check("it does while nothing changes", status(pi) == "APPROVED" and waits(three), status(pi))
square("set", mode="ok", **quiet)
worker(money=1)
check("as soon as Relay gets in, the hold is released, the order is settled and the customer hears of it", status(pi) == "CANCELED" and not waits(three) and told(three) == f"Security deposit released: USD 10.00: booking #{three}", (status(pi), order(three).get("undone"), told(three)))
three, pi = held()
square("set", mode=401, only="payments", **quiet)
owner("release", three)
square("set", mode="ok", **quiet)
step(payment=plain(pi), do="complete")
worker(money=1)
o = order(three)
check("one that was kept in Square meanwhile is on the order", o.get("kept") == 1000 and o["paid"] == 1000 and not waits(three), (o.get("kept"), o["paid"], waits(three)))

three, pi = held()
step(payment=plain(pi), do="expire")
worker(money=1)
o = order(three)
check("a hold that ran out is noticed without Square's news", not o.get("authorization") and o.get("holdLapsed") and mails("deposit hold expired") == 1, (o.get("authorization"), o.get("holdLapsed")))
three, pi = held()
step(payment=plain(pi), do="complete")
square("set", mode="ok", hooks="auto")
square("hook", type="payment.updated", id=plain(pi))
square("set", mode="ok", **quiet)
check("one that was kept in Square itself is on the order", until(lambda: order(three).get("kept") == 1000), order(three))

# ------------------------------------------------------------------ Refunds
back = lambda ref=None: [r for r in state()["refunds"] if not ref or r["payment_id"] == plain(ref)]
four, pi = paid()
code, v = owner("refund", four, amount=400, pi=pi)
r = back(pi)[0]
check("a refund that Square has not finished counts as given back, on its way", code == 200 and order(four)["paid"] == 600 and order(four)["payments"][-1].get("pending"), (code, v))
check("its reason says to which booking it belongs", re.fullmatch(rf"Relay booking #{four} \(ref [0-9a-f]{{32}}\)", r["reason"]), r["reason"])
step(refund=r["id"], to="COMPLETED")
worker(money=1)
check("the worker finds out when it went through", not order(four)["payments"][-1].get("pending"), order(four)["payments"])
code, v = owner("refund", four, amount=600, pi=pi)
r = back(pi)[-1]
step(refund=r["id"], to="REJECTED")
square("set", mode="ok", hooks="auto")
square("hook", type="refund.updated", id=r["id"], times=2)
square("set", mode="ok", **quiet)
check("one that failed puts the money back on the order, once, and the owner hears of it", until(lambda: order(four)["paid"] == 600) and mails("refund failed") == 1 and order(four)["cardPaid"] == 600, order(four))

four, pi = paid()
square("set", mode="lost", only=r"^POST /v2/refunds$", **quiet)
code, v = owner("refund", four, amount=400, pi=pi)
square("set", mode="ok", **quiet)
check("a refund without an answer waits", code == 503 and order(four).get("awaiting") and order(four)["paid"] == 1000, (code, v))
sql(f"update orders set record=jsonb_set(record,'{{awaiting,at}}','{int(time.time() * 1000) - 120000}') where space='{space}' and id={four}")
square("set", mode="ok", lag=3600, **quiet)
worker()
square("set", mode="ok", **quiet)
check("the worker finds it by its mark, also while Square's list does not have it", order(four)["paid"] == 600 and not order(four).get("awaiting") and len(back(pi)) == 1, order(four))

four, pi = paid()
square("set", mode="dead", only=r"^POST /v2/refunds$", **quiet)
owner("refund", four, amount=400, pi=pi)
square("set", mode="ok", **quiet)
code, v = owner("refund", four, amount=400, pi=pi)
check("pressed again it is one refund", code == 200 and len(back(pi)) == 1 and order(four)["paid"] == 600, (code, v))
square("set", busy=True, **quiet)
code, v = owner("refund", four, amount=300, pi=pi)
square("set", mode="ok", **quiet)
check("a second one while the first is under way: later", code == 409 and v["error"] == "Square is still working on an earlier refund of this payment. Try again when that has gone through." and not order(four).get("undone"), (code, v))

four, pi = paid()
square("set", mode="dead", only=r"^POST /v2/refunds$", **quiet)
owner("refund", four, amount=400, pi=pi)
square("set", mode="ok", **quiet)
ask = order(four)["awaiting"]
sql(f"update orders set record=jsonb_set(record,'{{awaiting,at}}','{int(time.time() * 1000) - 1000000}') where space='{space}' and id={four}")
worker()
o = order(four)
check("one that left no trace for 15 minutes was not done, and somebody at the store is told", not o.get("awaiting") and o["paid"] == 1000 and attention(a, ("refund",)), (o.get("undone"), attention(a, None)))
requests.post("http://127.0.0.1:3203/v2/refunds", headers={"Authorization": "Bearer " + REAL}, json={"idempotency_key": ask["id"][:32], "payment_id": plain(pi), "amount_money": {"amount": 400, "currency": "USD"}, "reason": f"Relay booking #{four} (ref {ask['id'][:32]})"})
worker(money=1)
check("and if it comes to light all the same, it goes on the order", order(four)["paid"] == 600 and len(back(pi)) == 1, (order(four)["paid"], order(four).get("undone")))

four, pi = paid()
sql(f"update payments set f_date='2025-01-02' where space='{space}' and booking={four}")
code, v = owner("refund", four, amount=400, pi=pi)
check("after a year Square gives nothing back to a card, and Relay says so", code == 409 and v["error"].startswith("Square gives money back to a card for one year. This payment is from ") and not back(pi), (code, v))

# ------------------------------------------------------------------ The key
four, pi = paid()
five = book()
page = link(five, 1000)
newer = step(key=REAL, do="replace")["key"]
code, v = pay(page)
check("a key that ends while somebody pays", code == 402 and v["error"].startswith("This store cannot take card payments") and until(lambda: sql(f"select state from connections where space='{space}'") == "problem"), (code, v))
code, v = owner("refund", four, amount=400, pi=pi)
check("a refund then says what to do", code == 409 and v["error"] == "Square no longer accepts the key. Paste a new one under Connections, then refund again." and order(four)["paid"] == 1000, (code, v))
connect(newer)
code, v = owner("refund", four, amount=400, pi=pi)
check("with the new key it works", code == 200 and order(four)["paid"] == 600, (code, v))
r = back(pi)[0]["id"]
end = step(key=newer, do="end")
worker(money=1)
sql(f"update connections set data=data||'{{\"began\":\"2026-01-01T00:00:00Z\"}}' where space='{space}'")
asked = f"Look at a payment in Square · booking #{four}"
worker(money=1)
worker(money=1)
check("a refund on its way when the key ended: after a day somebody is to look, and gets one email", mails(asked) == 1 and order(four)["paid"] == 600, mails(asked))
again = step(key=newer, do="replace")["key"]
connect(again)
step(refund=r, to="COMPLETED")
worker(money=1)
check("with a new key Relay finds out by itself", not order(four)["payments"][-1].get("pending") and not any(v.get("about") == "refund" and v["op"] == "look" for v in (order(four).get("undone") or [])[-1:]), order(four).get("undone"))

# Paid with a business that is not connected any more.
four, pi = paid()
for o in get(a, "/api")["orders"]:
    if o.get("authorization"):
        owner("release", o["id"])
for r in back():
    if r["status"] == "PENDING":
        step(refund=r["id"], to="COMPLETED")
worker(money=1, pages=1)
for o in get(a, "/api")["orders"]:
    if o.get("checkout"):
        owner("expire", o["id"])
lake = square("shop", business="Lakeside Rentals")
connect(lake["key"])
code, v = owner("refund", four, amount=400, pi=pi)
check("money from before goes back where it came from, and that is said", code == 409 and v["error"].startswith("This was paid with Sunny Side Rentals at Square, which is not connected. Paste a key of it"), (code, v))
connect(again)
code, v = owner("refund", four, amount=400, pi=pi)
check("with its key again it does", code == 200, (code, v))
step(refund=back(pi)[0]["id"], to="COMPLETED")
worker(money=1)
# A backup that does not know that somebody has paid, and then the store changes over.
two = book()
page = link(two, 1000)
restored(two, page, lambda: pay(page))
connect(lake["key"])
check("before the key of another business takes over, Relay looks once more for money on the open pages", order(two)["paid"] == 1000 and row(page) == "noted", (order(two)["paid"], row(page)))
two = book()
page = link(two, 1000)
restored(two, page, lambda: pay(page))
square("set", mode=401, only="payments", **quiet)
connect(again)
square("set", mode="ok", **quiet)
worker(pages=1)
check("without access to them they end", not order(two).get("checkout") and row(page) == "ended" and not order(two).get("paid"), (order(two).get("checkout"), row(page)))
connect(lake["key"])
worker()
check("and with a key of that business again the money comes to light", order(two).get("paid") == 1000 and row(page) == "noted" and mails(f"Late card payment · booking #{two}") == 1, (order(two).get("paid"), row(page)))
connect(again)

# ------------------------------------------------------------------ A test key
call(a, "disconnect", "/connections", space=space, card="cards")
connect(TEST)
six, pi = paid()
o = order(six)
check("test money is marked as such", pi.startswith("sq:test-MLTESTSHOP001/") and o["payments"][0]["method"] == "Square test" and sent(".*")[-1]["test"], o["payments"])
code, v = owner("refund", six, amount=100, pi=pi)
step(refund=back(pi)[0]["id"], to="COMPLETED")
worker(money=1)
check("a refund of it is followed like a real one", not order(six)["payments"][-1].get("pending"), order(six)["payments"])
owner("refund", six, amount=100, pi=pi)
sql(f"update payments set f_date=(current_date-5)::text where space='{space}' and booking={six} and record->>'pending'='true'")
before = len(sent("^GET /v2/refunds/"))
worker(money=1)
check("but not for ever: Square's test side never finishes some", len(sent("^GET /v2/refunds/")) == before, sent("^GET /v2/refunds/")[before:])
page = link(book(), 1000)
v = look(page)[1]
check("and its page asks Square's test side", v["test"] and v["script"] == "https://sandbox.web.squarecdn.com/v1/square.js", v)
seven = book()
nobody = link(seven, 1000)
square("set", mode="lost", only=PAY, hooks="off")
pay(nobody)
square("set", mode="ok", hooks="off")
step(key=TEST, do="replace")
sql(f"update square_pages set due=now() where id='{nobody}'")
code, v = owner("expire", seven)
o = order(seven)
check("a try with test money that nobody knows the end of is taken off, and there is nothing to look for", code == 200 and not o.get("checkout") and not o.get("undone") and row(nobody) == "ended", (code, v, o.get("undone"), row(nobody)))
connect(again)
check("a page for test money cannot be paid once the real key is there", look(page)[1]["state"] == "ended" and pay(page)[1]["state"] == "ended", look(page))
code, v = owner("refund", six, amount=400, pi=pi)
check("nor can test money be given back: no real money moved", code == 409 and v["error"] == "This was a test payment and no real money moved. Record it with “Refund”.", (code, v))

# ------------------------------------------------------------------ What is left lying
sql(f"update square_pages set created=now()-interval '41 days' where space='{space}' and state<>'taken'")
worker()
check("pages are forgotten after 40 days", sql(f"select count(*) from square_pages where space='{space}'") == "0", sql(f"select state,count(*) from square_pages where space='{space}' group by 1"))
page = link(book(), 1000)
sql(f"update square_pages set asked=now(),tries=101 where id='{page}'")
said = worker()
check("whoever runs Relay hears when somebody tries out cards", "Somebody may be trying out stolen cards at a store with Square." in said, said[-300:])

print(sum(results), "of", len(results), "checks passed")
sys.exit(not all(results))
