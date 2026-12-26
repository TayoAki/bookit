"""What happens while something Relay needs does not answer: Stripe, Google's check for robots, the
bucket for backups, PostgreSQL itself, or a store that is busy. Money must not move twice or go
unnoticed, and no store may wait because of another. Run through outage-qa.sh.
"""
import hashlib, hmac, json, os, shutil, stat, subprocess, sys, tempfile, threading, time
from concurrent.futures import ThreadPoolExecutor

exec(open("publishing.py").read().split("if __name__")[0])
STRIPE, GOOGLE, S3, RESEND = ("http://127.0.0.1:%d" % p for p in (3190, 3259, 3205, 3199))
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:1500]), flush=True)


def ask(s, method, where, body=None):
    """(seconds, status, answer)"""
    began = time.time()
    r = s.request(method, url + where, json=body, timeout=60)
    try:
        out = r.json()
    except ValueError:
        out = r.text[:200]
    return time.time() - began, r.status_code, out


def world(base, **kw):
    requests.post(base + "/__set", json=kw)


stripe = lambda: requests.get(STRIPE + "/__state").json()
clear = lambda: sql("delete from limits")
order = lambda oid: next(o for o in get(a, "/api")["orders"] if o["id"] == oid)
owner = lambda op, oid, **kw: ask(a, "POST", "/pay", dict(op=op, space=space, id=oid, rev=get(a, "/api")["rev"], **kw))
at_stripe = lambda pi: [r["amount"] for r in stripe()["refunds"] if r["payment_intent"] == pi and r["status"] != "failed"]
rows_of = lambda oid: [t for i, t in attention(a) if i == oid]
told = lambda oid, what: int(sql(f"select count(*) from jobs where space='{space}' and subject like '%{what} · booking #{oid}'"))


def hook(kind, obj):
    e = {"id": "evt_" + os.urandom(10).hex(), "object": "event", "type": kind, "created": int(time.time()), "livemode": False,
         "account": "acct_outage", "data": {"object": obj}}
    p, t = json.dumps(e), int(time.time())
    sig = hmac.new(b"whsec_fixture", f"{t}.{p}".encode(), hashlib.sha256).hexdigest()
    return requests.post(url + "/hooks", data=p, headers={"Content-Type": "application/json", "Stripe-Signature": f"t={t},v1={sig}"}).status_code


days = iter(range(10, 10000, 2))


def book(name="Tripod", at=path):
    """A visitor books: the order's number and what they pay it with."""
    s, n = new(), next(days)
    item = next(p for p in get(s, at)["products"] if p["name"] == name)
    t, code, out = ask(s, "POST", at, dict(op="request", lines=[dict(item, qty=1)], start=str(start + datetime.timedelta(days=n)), end=str(start + datetime.timedelta(days=n + 1)),
                                           name="Vera", email=f"v{n}@example.com"))
    assert code == 200, (code, out)
    return out["receipt"], out["card"], s


pay = lambda s, card, slug=prefix: ask(s, "POST", "/pay", dict(op="online", slug=slug, id=card["id"], key=card["key"], amount=card["amount"]))


def until(fn, seconds):
    end = time.time() + seconds
    while time.time() < end:
        if fn():
            return True
        time.sleep(.2)
    return bool(fn())


def paid(*what):
    oid, card, s = book(*what)
    t, code, out = pay(s, card)
    assert code == 200, out
    x = requests.post(STRIPE + "/__pay", json={"id": out["url"].split("/")[-1]}).json()
    assert hook("checkout.session.completed", x) == 200
    return oid, card["amount"], x["payment_intent"]


# ------------------------------------------------------------------ A store that takes cards, and ten beside it
write(a, "product", name="Frame tent", rate=10000, stock=9, visible=True, deposit=20000)
write(a, "trialOrder", start=str(start), end=str(start + datetime.timedelta(days=1)))
publish(run("preflight"))
sql(f"""update spaces set plan='Pro',prefs=prefs||'{{"ready":true,"account":"acct_outage"}}' where id='{space}'""")
beside = [prefix + "x" + str(n) for n in range(10)]
sql(f"""insert into spaces select (jsonb_populate_record(null::spaces,to_jsonb(s)||jsonb_build_object('id',gen_random_uuid(),'slug',s.slug||'x'||n,'stripe',null,'subscription',null,
        'data',core_load(s.id,s.data)||'{{"orders":[]}}'))).* from spaces s cross join generate_series(0,9) n where s.id='{space}'""")
shop = lambda slug: "/api?shop&store=" + slug
clear()


def meanwhile(fn, n, where):
    """Runs fn(0..n-1) at once. Returns their answers, and how the pages in `where` did at the same time."""
    stop, seen = threading.Event(), {k: [] for k, *_ in where}

    def look(k, s, at):
        while not stop.is_set():
            t, code, _ = ask(s, "GET", at)
            seen[k].append((round(t, 1), code))
            time.sleep(.2)
    looking = [threading.Thread(target=look, args=v) for v in where]
    with ThreadPoolExecutor(n) as pool:
        doing = [pool.submit(fn, i) for i in range(n)]
        time.sleep(.7)
        [t.start() for t in looking]
        out = [d.result() for d in doing]
    stop.set()
    [t.join() for t in looking]
    return out, seen


fine = lambda seen, most=2.5: bool(seen) and all(code == 200 and t < most for t, code in seen)
others = ("others", new(), shop(beside[9]))

# ------------------------------------------------------------------ Stripe did it, and its answer got lost
oid, amount, pi = paid()
check("paid by card", order(oid)["paid"] == amount, order(oid))
world(STRIPE, mode="lost", only="POST /v1/refunds")
_, code, out = owner("refund", oid, amount=1000, pi=pi)
check("a refund without an answer says so", code == 503 and "Stripe" in out["error"], (code, out))
check("and is not shown as refunded, nor forgotten", order(oid)["paid"] == amount and (order(oid).get("awaiting") or {}).get("amount") == 1000, order(oid))
world(STRIPE)
_, code, out = ask(a, "POST", "/api", dict(op="status", workspace=space, rev=get(a, "/api")["rev"], id=oid, status="Canceled"))
check("nobody changes the order until Stripe has said", code == 409 and "Stripe" in out["error"], (code, out))
book()  # the store changes in the meantime
owner("refund", oid, amount=1000, pi=pi)
check("pressed again, it was refunded once", at_stripe(pi) == [1000], at_stripe(pi))
check("and Relay knows it", order(oid)["paid"] == amount - 1000 and not order(oid).get("awaiting"), order(oid))
_, code, out = owner("refund", oid, amount=500, pi=pi)
check("another refund is another one", code == 200 and at_stripe(pi) == [500, 1000] or at_stripe(pi) == [1000, 500], (code, out, at_stripe(pi)))

oid, amount, pi = paid()
world(STRIPE, mode="lost", only="POST /v1/refunds")
owner("refund", oid, amount=700, pi=pi)
world(STRIPE)
env = {**os.environ, "RELAY_RUNTIME": "1", "STRIPE_SECRET_KEY": "sk_test_relay_fixture", "STRIPE_WEBHOOK_SECRET": "whsec_fixture"}
round_ = lambda **kw: subprocess.run(["node", "server/worker.mjs", "--once"], env={**env, **kw}, capture_output=True, text=True, timeout=120)
later = lambda oid, minutes=10: sql(f"update orders set record=jsonb_set(record,'{{awaiting,at}}',to_jsonb((extract(epoch from now())*1000)::bigint-{minutes * 60000})) where space='{space}' and id={oid} and record ? 'awaiting'")
later(oid)
r = round_()
check("when nobody presses again, the worker finds out", order(oid)["paid"] == amount - 700 and at_stripe(pi) == [700], (order(oid), at_stripe(pi), r.stderr))

oid, amount, pi = paid()
world(STRIPE, mode="dead", only="POST /v1/refunds")
owner("refund", oid, amount=600, pi=pi)
world(STRIPE)
owner("refund", oid, amount=600, pi=pi)
check("a refund that never reached Stripe is made the second time", at_stripe(pi) == [600] and order(oid)["paid"] == amount - 600, (at_stripe(pi), order(oid)))

oid, card, s = book()
world(STRIPE, mode="lost", only="POST /v1/checkout/sessions$")
_, code, out = pay(s, card)
check("a customer whose checkout got lost is told to try again", code == 503 and "Stripe" in out["error"], (code, out))
world(STRIPE)
_, code, out = pay(s, card)
check("and can pay right away", code == 200 and out["url"].startswith("https://checkout"), (code, out))



def held(oid):
    """The customer authorizes the deposit: its payment intent"""
    _, code, out = owner("hold", oid, amount=20000)
    assert code == 200, out
    x = requests.post(STRIPE + "/__pay", json={"id": out["url"].split("/")[-1]}).json()
    assert hook("checkout.session.completed", x) == 200
    return x["payment_intent"]


oid, _, _ = book("Frame tent")
if order(oid)["status"] == "Requested":
    ask(a, "POST", "/api", dict(op="status", workspace=space, rev=get(a, "/api")["rev"], id=oid, status="Reserved"))
held(oid)
check("a deposit is on hold", order(oid).get("authorization") and order(oid)["held"], order(oid))
world(STRIPE, mode="lost", only="capture")
_, code, out = owner("capture", oid, amount=8000, reason="A torn panel")
check("keeping some of it without an answer says so", code == 503 and "Stripe" in out["error"], (code, out))
world(STRIPE)
owner("capture", oid, amount=8000, reason="A torn panel")
now = order(oid)
check("pressed again, it was kept once and Relay knows it", [v[1] for v in stripe()["captures"]] == [8000] and now.get("kept") == 8000 and not now.get("authorization") and not now.get("awaiting"), (stripe()["captures"], now))

# ------------------------------------------------------------------ Its answers come late, or in another order
def during(thing, seen, fn):
    """Runs fn() while thing() waits for Stripe, once seen() says that Stripe has it."""
    with ThreadPoolExecutor(1) as pool:
        waits = pool.submit(thing)
        assert until(seen, 30)
        fn()
        return waits.result()


oid, amount, pi = paid("Frame tent")
hold = held(oid)


def meanwhile_a_refund():
    assert hook("payment_intent.canceled", stripe()["intents"][hold]) == 200
    world(STRIPE, mode="lost", only="POST /v1/refunds")
    owner("refund", oid, amount=1000, pi=pi)
    world(STRIPE)


world(STRIPE, mode="slow", seconds=4, only="cancel")
_, code, out = during(lambda: owner("release", oid), lambda: stripe()["intents"][hold]["status"] == "canceled", meanwhile_a_refund)
check("a late answer about a deposit leaves alone what was asked for since", code == 200 and (order(oid).get("awaiting") or {}).get("amount") == 1000, (code, out, order(oid)))
owner("refund", oid, amount=1000, pi=pi)
check("so that refund is made once as well", at_stripe(pi) == [1000] and order(oid)["paid"] == amount - 1000, (at_stripe(pi), order(oid)))

oid, amount, pi = paid()
refund = lambda pi: next(r for r in reversed(stripe()["refunds"]) if r["payment_intent"] == pi)
became = lambda pi, status: requests.post(STRIPE + "/__refund", json={"id": refund(pi)["id"], "status": status}).json()
world(STRIPE, mode="lost", only="POST /v1/refunds", becomes="pending")
owner("refund", oid, amount=1000, pi=pi)
world(STRIPE)
began = refund(pi)
assert hook("refund.failed", became(pi, "failed")) == 200
assert hook("refund.created", began) == 200
round_()
check("a refund that failed is not on the order when the news that it began comes last", order(oid)["paid"] == amount and not order(oid).get("awaiting"), order(oid))
_, code, out = owner("refund", oid, amount=amount, pi=pi)
check("and all of it can be refunded again", code == 200 and order(oid)["paid"] == 0, (code, out, order(oid)))

oid, amount, pi = paid()
world(STRIPE, mode="lost", only="POST /v1/refunds", becomes="pending")
owner("refund", oid, amount=1000, pi=pi)
failed = became(pi, "failed")
later(oid)
world(STRIPE, mode="slow", seconds=4, only="GET /v1/refunds")
asked = lambda: any(w == "GET /v1/refunds" for t, w, m in stripe()["log"][n:])


def meanwhile_again():
    assert hook("refund.failed", failed) == 200
    world(STRIPE, mode="lost", only="POST /v1/refunds")
    owner("refund", oid, amount=1000, pi=pi)
    world(STRIPE)


n = len(stripe()["log"])
during(round_, asked, meanwhile_again)
check("the owners read once that a refund did not go out", told(oid, "Refund did not go out") == 1, told(oid, "Refund did not go out"))
check("while Relay asks for it again, it is nothing for anybody to do", rows_of(oid) == [], rows_of(oid))
check("and the one they asked for since is not forgotten", (order(oid).get("awaiting") or {}).get("amount") == 1000, order(oid))
later(oid)
round_()
check("it is made once", at_stripe(pi) == [1000] and order(oid)["paid"] == amount - 1000, (at_stripe(pi), order(oid)))
check("and then nobody waits for it", rows_of(oid) == [], rows_of(oid))

oid, amount, pi = paid()
world(STRIPE, mode="dead", only="POST /v1/refunds")
owner("refund", oid, amount=1000, pi=pi)
world(STRIPE)
later(oid)
round_()
check("a refund that never reached Stripe stands under Needs attention", len(rows_of(oid)) == 1 and rows_of(oid)[0].startswith(f"#{oid} · Refund needs review | Vera · $10 card refund failed on ") and order(oid)["paid"] == amount, (rows_of(oid), order(oid)))
owner("refund", oid, amount=1000, pi=pi)
check("until it is made", at_stripe(pi) == [1000] and rows_of(oid) == [], (at_stripe(pi), rows_of(oid)))

oid, amount, pi = paid()
world(STRIPE, becomes="pending")
owner("refund", oid, amount=amount, pi=pi)
_, code, out = owner("charge", oid, amount=amount)
link = out["url"].split("/")[-1]
world(STRIPE)
hook("refund.failed", became(pi, "failed"))
check("when a refund fails, the link that asks for that money again is closed", stripe()["sessions"][link]["status"] == "expired" and not order(oid).get("checkout"), order(oid))
oid, amount, pi = paid()
world(STRIPE, becomes="pending")
owner("refund", oid, amount=amount, pi=pi)
_, code, out = owner("charge", oid, amount=amount)
world(STRIPE, mode="dead", only="expire")
hook("refund.failed", became(pi, "failed"))
world(STRIPE)
hook("checkout.session.completed", requests.post(STRIPE + "/__pay", json={"id": out["url"].split("/")[-1]}).json())
said = sql(f"select body from jobs where space='{space}' and subject like '%Payment received · booking #{oid}' order by created desc limit 1")
check("and when it is paid all the same, the owner reads that it is too much", order(oid)["paid"] == 2 * amount and "too much" in said, said)

# ------------------------------------------------------------------ The customer's own page for a deposit
oid, _, _ = book("Frame tent")
owner("hold", oid, amount=20000)
note = sql(f"select body from jobs where space='{space}' and body like '%held on your card%/balance?store={prefix}#{oid}.%'")
their = dict(op="online", slug=prefix, link=True, id=oid, key=note.split(f"#{oid}.")[1].split()[0])
by_card = lambda amount=20000, hold=True: ask(new(), "POST", "/pay", dict(their, amount=amount, hold=hold))
links = lambda: [k for k, v in stripe()["sessions"].items() if v["status"] == "open" and v["metadata"] == {"business": space, "order": str(oid)}]
owner("expire", oid)
with ThreadPoolExecutor(3) as pool:
    out = list(pool.map(lambda _: by_card(), range(3)))
check("three taps on the deposit at once get one card form", [c for _, c, _ in out] == [200] * 3 and len({o["url"] for *_, o in out}) == 1 == len(links()), (out, links()))
due = order(oid)["checkout"]["id"], ask(new(), "POST", "/pay", dict(their, op="balance"))[2]["options"][-1]
_, code, out = by_card(due[1], False)
check("whoever pays for the booking first leaves no form for the deposit open", code == 200 and stripe()["sessions"][due[0]]["status"] == "expired" and links() == [out["url"].split("/")[-1]], (code, out, links()))
requests.post(STRIPE + "/__pay", json={"id": links()[0]})
world(STRIPE, mode="lost", only="POST /v1/checkout/sessions$")
_, code, out = by_card()
check("without news of that payment, asking for the deposit finds it", code == 503 and order(oid)["paid"] == due[1] and not order(oid).get("checkout"), (code, out, order(oid)))
world(STRIPE)
_, code, out = by_card()
check("and a form that got lost is made again", code == 200 and order(oid)["checkout"]["url"] == out["url"], (code, out))
requests.post(STRIPE + "/__pay", json={"id": out["url"].split("/")[-1]})
_, code, out = by_card()
now = order(oid)
check("a deposit is held once, also without news of it", code == 200 and "held" in out.get("message", "") and now["held"] and now["paid"] == due[1] and not now.get("holdAsked") and by_card()[1] == 409, (code, out, now))

# ------------------------------------------------------------------ Stripe does not let Relay look any more
oid, amount, pi = paid()
world(STRIPE, mode="dead", only="POST /v1/refunds")
owner("refund", oid, amount=1000, pi=pi)
world(STRIPE, mode="403")
_, code, out = owner("sync", oid)
check("whoever asks for the answer reads where to look", code == 409 and "Stripe dashboard" in out["error"], (code, out))
later(oid, 30)
round_()
check("for an hour Relay goes on asking", bool(order(oid).get("awaiting")), order(oid))
later(oid, 70)
round_()
check("then the order is free, and the owners read that nobody knows", not order(oid).get("awaiting") and order(oid)["paid"] == amount and told(oid, "Look at a payment in Stripe") == 1, order(oid))
check("which Overview says too", len(rows_of(oid)) == 1 and rows_of(oid)[0].startswith(f"#{oid} · Refund needs review | Vera · $10 card refund may have failed on "), rows_of(oid))
world(STRIPE)
oid, card, s = book("Frame tent")
world(STRIPE)
hold = held(oid)
_, code, out = owner("charge", oid, amount=10000)
world(STRIPE, mode="403")
sql(f"update spaces set prefs=prefs||'{{\"ready\":false}}' where id='{space}'")
_, code, out = owner("expire", oid)
check("a payment link it cannot look at can be taken off the order", code == 200 and "dashboard" in out["message"] and not order(oid).get("checkout"), (code, out))
_, code, out = owner("release", oid)
check("and so can a deposit", code == 200 and "dashboard" in out["message"] and not order(oid).get("authorization"), (code, out))
sql(f"update spaces set prefs=prefs||'{{\"ready\":true}}' where id='{space}'")
_, code, out = pay(*book()[:0:-1])
check("a customer who wants to pay is sent to the store", code == 409 and "Contact the store" in out["error"], (code, out))
world(STRIPE, mode="lost", only="POST /v1/accounts$")
sql(f"update spaces set prefs=prefs-'account' where id='{space}'")
connect = lambda: ask(a, "POST", "/pay", dict(op="connect", space=space))
connect()
world(STRIPE)
sql(f"update staff set email='second-{email}' where email='{email}'")
_, code, out = connect()
check("another owner can connect Stripe after the first one had no answer", code == 200, (code, out))
sql(f"""update staff set email='{email}' where email='second-{email}'; update spaces set prefs=prefs||'{{"account":"acct_outage"}}' where id='{space}'""")

# ------------------------------------------------------------------ Stripe is slow
ready = [book(at=shop(slug)) for slug in beside[:9]]
clear()
world(STRIPE, mode="slow", seconds=4, only="sessions")
out, seen = meanwhile(lambda n: pay(ready[n][2], ready[n][1], beside[n]), 9, [others, ("same", new(), shop(beside[0])), ("staff", a, "/api")])
check("nine customers wait for a slow Stripe, and all can pay", [c for _, c, _ in out] == [200] * 9, out)
check("no other store waits for it", fine(seen["others"]), seen["others"])
check("nor that store itself", fine(seen["same"]) and fine(seen["staff"]), (seen["same"], seen["staff"]))
world(STRIPE)

# ------------------------------------------------------------------ Google is slow
sql(f"update spaces set data=jsonb_set(data,'{{settings}}',data->'settings'||'{{\"captcha\":true,\"registration\":true,\"accounts\":\"Optional\"}}') where slug like '{prefix}x%'")
world(GOOGLE, mode="slow", seconds=20)
clear()
register = lambda n: ask(new(), "POST", shop(beside[n]), dict(op="register", email=f"g{n}-{prefix}@example.com", name="Gia", password=pw, captchaToken="x"))
out, seen = meanwhile(register, 9, [others, ("same", new(), shop(beside[0]))])
check("without an answer from Google, whoever opens an account reads why", all(c == 503 and "not answering" in o["error"] for _, c, o in out), out)
check("and no store waits for it", fine(seen["others"]) and fine(seen["same"]), seen)
world(GOOGLE)
clear()
check("with one, the account is opened", register(0)[1] == 200, register(1))

# ------------------------------------------------------------------ One store is busy
clear()
item = get(new(), path)["products"][0]


def holding(what, seconds=None):
    """Somebody holds `what` in the database, until the process that is returned gets a rollback."""
    p = subprocess.Popen(["psql", "-XAtq", "-d", "relaycoretest"], stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True)
    p.stdin.write(f"begin;{what};select 'held';\n")
    p.stdin.flush()
    while p.stdout.readline().strip() != "held":
        pass
    if seconds:
        threading.Timer(seconds, let_go, [p]).start()
    return p


def let_go(p):
    p.stdin.write("rollback;\n")
    p.stdin.close()


store_row = f"select 1 from spaces where id='{space}' for update"
lock = holding(store_row)
for name, s, at in (("a visitor", new(), path), ("staff", a, "/api"), ("the team page", a, "/team"), ("the business page", a, "/business")):
    t, code, _ = ask(s, "GET", at)
    check(f"while somebody changes the store, {name} looks at it without waiting", code == 200 and t < 2, (t, code))
threading.Timer(6, let_go, [lock]).start()
hold = lambda n: ask(new(), "POST", path, dict(op="request", lines=[dict(item, qty=1)], start=str(start + datetime.timedelta(days=5000 + n * 3)), end=str(start + datetime.timedelta(days=5001 + n * 3)), name="Crowd", email=f"crowd{n}@example.com"))
out, seen = meanwhile(hold, 20, [others])
lock.wait()
check("twenty who book there wait their turn, and all get it", [c for _, c, _ in out] == [200] * 20, [(round(t, 1), c, o if c != 200 else "") for t, c, o in out])
check("and leave room for the other stores", fine(seen["others"]), seen["others"])

# ... also where each change has 5,000 orders to think of, and while the worker goes over the stores.
big = prefix + "big"
sql(f"""insert into spaces select n.* from spaces s,jsonb_populate_record(null::spaces,to_jsonb(s)||jsonb_build_object('id',gen_random_uuid(),'slug','{big}','stripe',null,'subscription',null,
        'data',core_load(s.id,s.data)||jsonb_build_object('people',(select jsonb_agg(jsonb_build_object('id',n,'name','Past '||n,'email','past'||n||'@example.com')) from generate_series(1,3000) n),
          'orders',(select jsonb_agg(jsonb_build_object('id',5001-n,'c',1+n%3000,'status','Returned','start',current_date-9-n%900,'end',current_date-8-n%900,'paid',9000,'tax',0,'deposit',0,
            'payments',jsonb_build_array(jsonb_build_object('amount',9000,'method','Cash','date',current_date-9-n%900)),
            'lines',(select jsonb_agg(jsonb_build_object('id',{item['id']},'qty',1,'name','Tent no. '||l,'rate',3000,'basis','Day')) from generate_series(1,3) l))) from generate_series(1,5000) n)))) n
      where s.id='{space}'""")
clear()
rounds = threading.Thread(target=round_)
rounds.start()
joins = lambda n: ask(new(), "POST", shop(big), dict(op="request", lines=[dict(item, qty=1)], start=str(start + datetime.timedelta(days=100 + n * 3)), end=str(start + datetime.timedelta(days=101 + n * 3)), name="Crowd", email=f"crowd{n}@example.com"))
out, seen = meanwhile(joins, 40, [others])
rounds.join()
check("forty who book at once in a store with 5,000 orders all get it", [c for _, c, _ in out] == [200] * 40, [(round(t, 1), c, o if c != 200 else "") for t, c, o in out])
check("and leave room for the other stores too", fine(seen["others"]), seen["others"])
kept = json.loads(sql(f"select json_build_object('orders',count(distinct id),'days',count(distinct f_start) filter (where f_status='Requested')) from orders where space=(select id from spaces where slug='{big}')"))
check("each has a booking of their own", kept["orders"] == 5040 and kept["days"] == 40 and len({o["receipt"] for _, _, o in out}) == 40, kept)

lock = holding(store_row)


def hangs_up(n):
    try:
        new().post(url + path, json=dict(op="request", lines=[dict(item, qty=1)], start=str(start + datetime.timedelta(days=6000 + n * 3)), end=str(start + datetime.timedelta(days=6001 + n * 3)), name="Gone", email=f"gone{n}@example.com"), timeout=1.5)
    except requests.Timeout:
        return True


with ThreadPoolExecutor(8) as pool:
    gone = list(pool.map(hangs_up, range(8)))
let_go(lock)
lock.wait()
code = hold(100)[1]
booked = int(sql(f"select count(*) from customers where space='{space}' and f_email like 'gone%'"))
check("whoever hangs up while waiting is passed over", all(gone) and code == 200 and booked <= 1, (gone, code, booked))

page = lambda s=None: get(s or new(), path)
names = lambda: [p["name"] for p in page()["products"]]
page()
write(a, "product", name="Brand new", rate=100, stock=1, visible=True)
check("what the owner saves is on the store's page at once", "Brand new" in names(), names())
sql(f"update products set f_name='Typed by hand' where space='{space}' and f_name='Brand new'")
check("and so is what is changed in the database by hand", "Typed by hand" in names(), names())
lock = holding("lock table messages in access exclusive mode", 5)  # nothing can be worked out afresh
made_up = new()
made_up.headers["Cookie"] = f"relay_customer_{prefix}=x"
t, code, _ = ask(made_up, "GET", path)
lock.wait()
check("a made-up cookie gets the page that is ready for strangers", code == 200 and t < 2, (t, code))
sql(f"update spaces set suspended=true where slug='{beside[8]}'")
check("a store that is suspended has no page any more", ask(new(), "GET", shop(beside[8]))[1] in (403, 404), "")

# ------------------------------------------------------------------ PostgreSQL ends its connections
hosted = {**env, "RELAY_ORIGIN": "https://relay.example", "RESEND_API_KEY": "re_test_123", "RELAY_FROM": "Relay <noreply@relay.example>", "PGAPPNAME": "outage-worker",
          "NODE_OPTIONS": "--require=" + os.path.abspath("resend-preload.cjs")}
mail = lambda who: sql(f"insert into jobs(id,recipient,subject,body) values('{who}-{prefix}','{who}-{prefix}@example.com','{who}','x')")
came = lambda who: any(m["to"][0] == f"{who}-{prefix}@example.com" for m in requests.get(RESEND + "/__sent").json())


sql("update jobs set sent=now() where sent is null")
mail("before")
w = subprocess.Popen(["node", "server/worker.mjs"], env=hosted, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, text=True)
assert until(lambda: came("before"), 60)
idle = "from pg_stat_activity where application_name='outage-worker'"
until(lambda: sql(f"select count(*)>0 and bool_and(state='idle') {idle}") == "t" and time.sleep(1) is None, 60)
sql(f"select pg_terminate_backend(pid) {idle}")
time.sleep(1)
check("the worker lives on when PostgreSQL ends its connections", w.poll() is None, w.poll())
mail("after")
check("and sends the next email", w.poll() is None and until(lambda: came("after"), 45), w.poll())
w.kill()
w.wait()
# It fails in the middle of a round, while several emails are on their way to a slow Resend.
sql("update jobs set sent=now() where sent is null")
requests.post(RESEND + "/__mode", json={"mode": "slow"})
for n in range(40):
    mail(f"cut{n}")
sql(f"""create function outage_cut() returns trigger language plpgsql as $$ begin
         if new.id=1 and exists(select from jobs where id like 'cut%{prefix}' and sent is not null) then raise exception 'cut'; end if; return new; end $$;
       create trigger outage_cut before insert or update on heartbeat for each row execute function outage_cut()""")
w = subprocess.Popen(["node", "server/worker.mjs"], env=hosted, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
until(lambda: came("cut9"), 30)
time.sleep(6)
sql("drop trigger outage_cut on heartbeat; drop function outage_cut(); update jobs set sent=now() where sent is null")
check("nor does it end when PostgreSQL fails while emails are on their way", came("cut9") and w.poll() is None, (came("cut9"), w.poll()))
w.kill()
w.wait()
requests.post(RESEND + "/__mode", json={"mode": "ok"})
sql("select pg_terminate_backend(pid) from pg_stat_activity where datname='relaycoretest' and pid<>pg_backend_pid() and backend_type='client backend'")
time.sleep(.5)
check("the web server does too", ask(new(), "GET", path)[1] == 200, ask(new(), "GET", path)[1:])

# ------------------------------------------------------------------ The bucket for backups does not answer
# The worker makes no backups of the test database, so this has one of its own.
dir_, db = tempfile.mkdtemp(), "relayoutagetest"
psql = lambda *v, on=db: subprocess.run(["psql", "-XAtq", "-v", "ON_ERROR_STOP=1", "-d", on, *v], capture_output=True, text=True, check=True).stdout.strip()
psql("-c", f"drop database if exists {db}", on="postgres")
psql("-c", f"create database {db}", on="postgres")
psql(*[v for f in ("schema", "commerce", "core", "recover", "desktop-role") for v in ("-f", f"server/{f}.sql")])
dump = dir_ + "/pg_dump"
open(dump, "w").write(f'#!/bin/sh\necho once >>"{dir_}/count"\nhead -c 40000000 /dev/urandom >"$4"\n')
os.chmod(dump, stat.S_IRWXU)
backups = {**hosted, "PGDATABASE": db, "PATH": dir_ + ":" + os.environ["PATH"], "RELAY_BACKUPS": dir_ + "/dumps", "RELAY_BACKUP_BUCKET": "backups", "RELAY_S3_ENDPOINT": S3,
           "AWS_REGION": "us-east-1", "AWS_ACCESS_KEY_ID": "test", "AWS_SECRET_ACCESS_KEY": "test"}
s3 = lambda what="/__keys": requests.get(S3 + what).json()
mode = lambda **kw: requests.post(S3 + "/__mode", json=kw)
dumps = lambda: sorted(os.listdir(dir_ + "/dumps"))
once = lambda: subprocess.run(["node", "server/worker.mjs", "--once"], env=backups, capture_output=True, text=True, timeout=200)
mode(mode="ok", hold=True)
w = subprocess.Popen(["node", "server/worker.mjs"], env=backups, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
assert until(lambda: s3("/__log"), 60)
psql("-c", f"insert into jobs(id,recipient,subject,body) values('late','late-{prefix}@example.com','late','x')")
check("emails leave while the bucket for backups does not answer", until(lambda: came("late"), 45), dumps())
w.kill()
w.wait()
mode(mode="down", hold=False)
said = once()
name = datetime.datetime.now(datetime.timezone.utc).strftime("relay-%Y-%m-%d.dump")
check("a dump that cannot be copied stays in the folder", dumps() == [name, name + ".unsent"], dumps())
check("and the operator reads which part failed", "PostgreSQL backup failed" in said.stderr and "could not be copied to the bucket" in said.stderr, said.stderr)
left = s3("/__open")  # of the worker that was killed above
mode(mode="nopart")
once()
check("a copy that breaks off leaves no parts behind", s3("/__open") == left and s3() == {}, (left, s3("/__open"), s3()))
mode(mode="ok")
said = once()
size = os.path.getsize(dir_ + "/dumps/" + name)
check("then the same dump is copied, in parts", s3() == {"backups/" + name: [size, "binary/octet-stream"]} and [v for v in s3("/__log") if v[0] == "PUT"][-3:] == [["PUT", "backups/" + name]] * 3, (s3(), s3("/__log")[-8:], said.stderr))
copied = subprocess.run(["node", "--input-type=module", "-e", f"""
import {{ S3Client, GetObjectCommand }} from "@aws-sdk/client-s3";
import {{ createHash }} from "node:crypto";
const s3 = new S3Client({{ endpoint: "{S3}", forcePathStyle: true, region: "x", credentials: {{ accessKeyId: "x", secretAccessKey: "x" }} }}),
  item = await s3.send(new GetObjectCommand({{ Bucket: "backups", Key: "{name}" }}));
console.log(createHash("sha256").update(await item.Body.transformToByteArray()).digest("hex"));"""], capture_output=True, text=True)
check("byte for byte", copied.stdout.strip() == hashlib.sha256(open(dir_ + "/dumps/" + name, "rb").read()).hexdigest(), copied)
before = len(s3("/__log"))
once()
check("it was dumped once, and is not copied again", open(dir_ + "/count").read().count("once") == 1 and dumps() == [name] and len(s3("/__log")) == before, (open(dir_ + "/count").read(), dumps()))
shutil.rmtree(dir_)
psql("-c", f"drop database {db}", on="postgres")

print(f"\n{sum(results)}/{len(results)} checks of days when something does not answer passed")
sys.exit(0 if all(results) else 1)
