"""Whoever types an email address learns nothing about it: every public operation gives the
same answer for an address the store knows well as for one it never saw, and does nothing to
what belongs to that address. What there is to say about it, the store's staff read. Through
the running app; runs with the core suite (verify.sh). What the worker sends about carts is in
news-test.py, paying with a code used before in payments-test.py."""
import json, re, sys

exec(open("publishing.py").read().split("if __name__")[0])
results = []
KNOWN, FRESH = f"known{email}", f"fresh{email}"


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:700]))


def owner(op, **kw):
    r = a.post(url + "/api", json={"op": op, "workspace": space, "rev": get(a, "/api")["rev"], **kw})
    assert r.ok, (op, r.status_code, r.text[:300])
    return r.json()


def settings(**kw):
    return owner("settings", **{**dict(name="Quiet Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=1000, tax=0, email=email, accounts="Optional", registration=True, delivery=True,
                                       policy="Product deposits", quotes="Beside", limit="null", **{"day" + str(i): True for i in range(7)}), **kw})


def send(s, op, where=path, **kw):
    return s.post(url + where, json={"op": op, **kw})


def seen(r, address):
    """All that whoever asked gets to see. What is new in every answer (keys, the time) is left
    out, and so is the address, which they typed themselves."""
    text = re.sub(re.escape(address), "<address>", r.text, flags=re.I)
    text = re.sub(r"[0-9a-f]{64}|[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}", "<key>", text)
    text = re.sub(r'"until":\d{13}', '"until":0', text)
    # The number of their own record, once they are signed in.
    text = re.sub(r'"profile":{"id":\d+', '"profile":{"id":0', text)
    heads = {k: v for k, v in r.headers.items() if k.lower() not in ("date", "set-cookie", "content-length", "keep-alive")}
    cookies = sorted(re.sub(r"=[0-9a-f]{64}", "=<key>", v) for v in [r.headers.get("set-cookie", "")])
    return r.status_code, text, heads, cookies


def twins(name, ask, status=None):
    """`ask(address)` for both of them, each time in the store as it was."""
    sql(f"create table address_was as select core_load(id,data) as data from spaces where id='{space}'")
    answers = []
    for address in (KNOWN, FRESH):
        r = ask(address)
        answers.append(seen(r, address))
        sql(f"update spaces set data=(select data from address_was) where id='{space}'")
    sql("drop table address_was")
    one, two = answers
    apart = next((i for i, (x, y) in enumerate(zip(one[1], two[1])) if x != y), min(len(one[1]), len(two[1])))
    check(name, one == two and status in (None, one[0]), (one[0], one[1][max(0, apart - 60):apart + 200], "|", two[0], two[1][max(0, apart - 60):apart + 200], one[2:], two[2:]))
    return one


day = lambda n: str(datetime.date.today() + datetime.timedelta(days=n))
order = lambda oid: next(o for o in get(a, "/api")["orders"] if o["id"] == oid)
line = lambda name, qty=1: dict(next(p for p in get(guest, path)["products"] if p["name"] == name), qty=qty)
form = lambda who, first=30, **kw: {**dict(name="Pat", email=who, phone="1", start=day(first), end=day(first + 1), lines=[line("Chair", 10)], charges=0, answers=[], accepted=True), **kw}
book = lambda who, s=guest, **kw: send(s, "request", **form(who, **kw))


def booked(who, **kw):
    r = book(who, **kw)
    assert r.ok, (who, r.text[:300])
    return r.json()["receipt"]


mails = lambda who, kind="": int(sql(f"select count(*) from jobs where space='{space}' and lower(recipient)='{who}'" + (f" and kind='{kind}'" if kind else "")))

publish(run("preflight"))
run("plan", plan="Pro")
settings(verify=True)
owner("product", name="Chair", rate=200, basis="Fixed", stock=9000, visible=True)
code = dict(kind="Percentage", value=1000, minimum=0, scope="All products", ids=[], enabled=True)
owner("coupons", name="WELCOME", limit=0, once=True, **code)
owner("coupons", name="FEW", limit=1, once=False, **code)
owner("coupons", name="BOTH", limit=5, once=True, **code)

# ------------------------------------------------------------------ An address the store knows as well as it can
owner("customer", name="Kim Known", email=KNOWN, phone="727 555 0101", discount=0)
kim = next(p["id"] for p in get(a, "/api")["people"] if p["email"] == KNOWN)


def login(who):
    """An account whose address was confirmed from its mailbox."""
    s = new()
    assert send(s, "register", email=who, name="Kim Known", password=pw, consent="on").ok
    code_ = sql(f"select code from messages where space='{space}' and email='{who}' and kind='Registration'")
    r = send(s, "redeem", email=who, code=code_, password=pw, consent="on", name="Kim Known")
    assert r.ok, r.text
    return s


mine = login(KNOWN)
used = booked(KNOWN, code="WELCOME", first=20)
owner("status", id=used, status="Reserved")
few = booked(KNOWN, code="FEW", first=21)
both = booked(KNOWN, code="BOTH", first=22)
for _ in range(3):
    assert send(guest, "request", **form(KNOWN, quote=True, first=23)).ok
ok = lambda op, **kw: a.post(url + "/emails", json={"op": op, "space": space, **kw})
r = ok("settings", **{"notify": True, "from": 0, "to": 24, "address": "12 Harbour St, Tampa, FL", "country": "United States", "review": ""})
assert r.ok, r.text
r = ok("set", kind="cart", on=True)
assert r.ok, r.text
cart = lambda who, id=None, qty=30: send(new(), "cart", "/list", slug=prefix, email=who, lines=[dict(id=line("Chair")["id"], qty=qty)], start=day(70), end=day(71), **({"id": id} if id else {}))
row = lambda id: sql(f"select email||' '||(cart->'lines')::text from carts where space='{space}' and id='{id}'")
theirs = cart(KNOWN).json()["id"]
sql(f"update contacts set unsubscribed=now(),bounced=now() where space='{space}' and email='{KNOWN}'")

# ------------------------------------------------------------------ One answer for both
estimate = lambda name, s=guest: lambda who: send(s, "estimate", lines=[line("Chair", 10)], start=day(30), end=day(31), code=name, email=who)
got = twins("a code they used before: what it takes off", estimate("WELCOME"), 200)
check("which is what it takes off for anybody", json.loads(got[1]) == {"discount": 200}, got[1])
twins("a code with one use left, held by a request of theirs", estimate("FEW"), 400)
twins("a code for each customer once, with a request of theirs that nobody paid", estimate("BOTH"), 200)
twins("a booking with a code they used before", lambda who: book(who, code="WELCOME"), 200)
twins("a booking with a code whose last use a request of theirs holds", lambda who: book(who, code="FEW"), 400)
twins("a booking with a code that a request of theirs has too", lambda who: book(who, code="BOTH"), 200)
twins("a booking without a code", lambda who: book(who, offers=True), 200)
twins("a quote request, with three of theirs waiting", lambda who: book(who, quote=True), 200)
twins("a quote request with a code they used before", lambda who: book(who, quote=True, code="WELCOME"), 200)
twins("a cart to be reminded of", cart, 200)
twins("a sign-up to the list", lambda who: send(new(), "signup", "/list", slug=prefix, email=who, name="Pat"))
twins("a sign-in with a wrong password", lambda who: send(new(), "signin", email=who, password="wrong-password-1"), 400)
twins("a forgotten password", lambda who: send(new(), "forgot", email=who), 200)
twins("a new account", lambda who: send(new(), "register", email=who, name="Pat", password=pw, consent="on"), 200)
twins("a made-up code from an email", lambda who: send(new(), "redeem", email=who, code="0" * 64, password=pw, consent="on"), 400)
other = login("other" + email)
twins("an account that moves to the address", lambda who: send(other, "changeEmail", email=who, current=pw), 200)

# An account whose address nobody confirmed, in a store that does not ask for that.
settings()
stranger = {}
for who in (KNOWN, FRESH):
    sql(f"delete from messages where space='{space}'")
for who in (KNOWN, FRESH):
    s = stranger[who] = new()
    if who == KNOWN:
        # Kim's own login makes way: the address is still known from bookings and the list.
        sql(f"update clients set email='was{email}' where space='{space}' and email='{KNOWN}'")
    r = send(s, "register", email=who, name="Pat", password=pw, consent="on")
    assert r.ok, r.text

twins("the store page of somebody who signed in with it, and never opened an email", lambda who: stranger[who].get(url + path), 200)
country = lambda name: sql(f"update spaces set config=jsonb_set(config,'{{country}}','\"{name}\"') where id='{space}'")
country("Germany")
sql(f"update contacts set via='Marked as spam' where space='{space}' and email='{KNOWN}'")
twins("and once they ticked the box for offers, where the address reported one as spam", lambda who: send(stranger[who], "profile", name="Pat", phone="", marketing=True) and stranger[who].get(url + path), 200)
country("United States")
for name in ("WELCOME", "FEW", "BOTH"):
    twins(f"what {name} takes off there", lambda who: estimate(name, stranger[who])(who))
twins("a booking there, with a code used before", lambda who: send(stranger[who], "request", **form(who, code="WELCOME")), 200)
for who in (KNOWN, FRESH):
    sql(f"delete from visitors where space='{space}' and cid in(select cid from clients where space='{space}' and email='{who}')")
sql(f"update clients set email='gone'||email where space='{space}' and email in('{KNOWN}','{FRESH}')")
sql(f"update clients set email='{KNOWN}' where space='{space}' and email='was{email}'")
settings(verify=True)

# A server that cannot send email yet says so to everyone.
none = subprocess.run(["node", "--no-warnings", "--input-type=module", "-e", """
  import fs from 'node:fs';
  import { registerHooks } from 'node:module';
  const root = new URL('file://' + process.cwd() + '/').href;
  // The build finds these without their ending.
  registerHooks({ resolve: (name, from, next) => next(/^\\.\\.?\\//.test(name) && from.parentURL?.startsWith(root) && !/\\.m?js$/.test(name) ? name + '.js' : name, from) });
  const { accounts } = await import(root + 'app/api/accounts.js'), { tx, one } = await import(root + 'server/db.mjs'),
    { slug, who } = JSON.parse(fs.readFileSync(0, 'utf8')), said = [];
  for (const op of ['forgot', 'register'])
    for (const email of who)
      said.push(await tx(async (c) => {
        const { id, d } = await one(c, 'select id,core_load(id,data) as d from spaces where slug=$1', slug);
        await c.query("select set_config('relay.space',$1,true)", [id]);
        await c.query('set local role relay_scoped');
        const { publicAction } = await accounts(c, d, { cookies: { get() {} } }, slug);
        return [op, (await publicAction({ op, email, name: 'Pat', password: 'x'.repeat(12) })).message];
      }).catch((e) => [op, e.message]));
  console.log(JSON.stringify(said)); process.exit();"""], input=json.dumps(dict(slug=prefix, who=[KNOWN, FRESH])),
                      env={**{k: v for k, v in os.environ.items() if k not in ("RELAY_LOCAL", "RESEND_API_KEY")}, "RELAY_ORIGIN": "https://relay.example"}, capture_output=True, text=True)
assert none.returncode == 0, none.stderr[-900:]
check("where no email can be sent, a forgotten password and a new account fail for every address", json.loads(none.stdout) == [[op, "Email delivery is unavailable."] for op in ("forgot", "register") for _ in (KNOWN, FRESH)], none.stdout)

# ------------------------------------------------------------------ Who has shown that it is theirs hears it
said = lambda r: r.json().get("error", "")
r = estimate("WELCOME", mine)(KNOWN)
check("the customer whose address it is, signed in, is told in place", r.status_code == 400 and said(r) == "You already used WELCOME. It works once for each customer.", r.text)
r = book(KNOWN, mine, code="WELCOME")
check("and cannot book with it once more", r.status_code == 400 and said(r) == "You already used WELCOME. It works once for each customer.", r.text[:300])
r = estimate("FEW", mine)(KNOWN)
check("a request of their own does not stand in their way", r.ok and r.json() == {"discount": 200}, r.text)

# ------------------------------------------------------------------ The store is told
def told(oid):
    return sql(f"select body from jobs where space='{space}' and recipient='{email}' and subject like '%request #{oid}'")


def note(oid):
    """What the page of the order says about its code."""
    js = "import { codeNote } from './app/ops.js'; let s = ''; for await (const v of process.stdin) s += v; const { d, id } = JSON.parse(s); console.log('=>' + codeNote(d, d.orders.find((o) => o.id === id)))"
    p = subprocess.run(["node", "--no-warnings", "--input-type=module", "-e", js], input=json.dumps(dict(d=get(a, "/api"), id=oid)), capture_output=True, text=True)
    assert "=>" in p.stdout, p.stderr[-600:]
    return p.stdout.split("=>")[-1].strip()


SAYS = f"WELCOME was also used with this email on order #{used}. It works once per customer."
r = book(KNOWN, code="WELCOME", first=40)
new_ = r.json()
again = new_.get("receipt")
check("a guest books with the code, at the price of a first use", again and order(again)["discount"] == 200, r.text[:200])
if again:
    check("and the order says for the store which one had it", note(again) == SAYS, note(again))
    check("so does the store's own email", SAYS in told(again), told(again))
    check("nothing of it is in the answer", "codeBefore" not in r.text and f"#{used}" not in r.text and "also used" not in r.text)
    sent = sql(f"select coalesce(string_agg(subject||body||coalesce(html,''),' '),'') from jobs where space='{space}' and recipient='{KNOWN}' and booking={again}")
    check("nor in an email to them", sent and "also used" not in sent and "per customer" not in sent, sent)
    r = mine.get(url + path)
    check("nor on the page of who is signed in", f'"id":{again}' in r.text and "codeBefore" not in r.text)
    crew = new()
    post(a, "invite", email="crew" + email, space=space, role="Crew")
    post(crew, "accept", key=key("crew" + email), password=pw)
    owner("status", id=again, status="Reserved")
    check("the store takes it at the price it was booked for", (order(again)["status"], order(again)["discount"], note(again)) == ("Reserved", 200, SAYS), order(again))
    check("and a crew does not hear of it", "codeBefore" not in crew.get(url + "/api").text)
    o = order(again)
    owner("order", **{**o, "note": "Side gate"})
    check("saving the order again keeps the code and what is said of it", (order(again)["discount"], note(again)) == (200, SAYS), order(again))
    owner("order", **{**order(again), "code": ""})
    check("taking the code off ends both", (order(again)["discount"], order(again).get("codeBefore")) == (0, None), order(again))
    says = sql(f"select body from jobs where space='{space}' and recipient='{KNOWN}' and booking={again} and kind='reserved' order by created desc limit 1")
    check("and the customer reads why it costs more now", "Booking updated" in says and "We took the code WELCOME off, because it works once for each customer." in says and "USD 20.00" in says, says)
first = booked(FRESH, code="WELCOME", first=41)
check("a first use is a first use for the store too", "also used" not in told(first) and not note(first), told(first))
better = booked(FRESH, code="WELCOME", first=42)
check("and so is the request they send again with other dates: nobody paid the first", "also used" not in told(better) and not note(better), told(better))
owner("status", id=better, status="Reserved")
check("once the store took one, it hears that the other has the code too", note(first) == f"WELCOME was also used with this email on order #{better}. It works once per customer.", note(first))
r = send(guest, "request", **form(KNOWN, quote=True, code="WELCOME", first=42))
asked = [r.json().get("receipt"), send(guest, "request", **form(KNOWN, quote=True, code="WELCOME", first=42)).json().get("receipt")]
check("of a quote request the store hears it as well", asked[0] and note(asked[0]) == SAYS and SAYS in told(asked[0]), r.text[:200])
if all(asked):
    owner("status", id=asked[0], status="Reserved")
    check("and can take it as it is", (order(asked[0])["status"], order(asked[0])["discount"]) == ("Reserved", 200))
    check("then the next one names both", f"on orders #{asked[0]}, #{used}." in note(asked[1]), note(asked[1]))
    link = owner("sendQuote", id=asked[1])["quoteLink"]
    where = dict(slug=prefix, id=asked[1], key=link.split(".")[-1])
    r = send(new(), "balance", "/pay", **where)
    check("or send its price, on a page that says nothing of it", r.ok and "codeBefore" not in r.text and "also used" not in r.text and "WELCOME" in json.dumps(order(asked[1])), r.text)
    q = r.json()["quote"]
    r = send(new(), "accept", "/pay", **where, name="Pat Doe", accepted=True, round=q["round"], total=q["total"])
    check("which is accepted like any other", r.ok and r.json()["status"] == "Reserved" and order(asked[1])["status"] == "Reserved", r.text[:300])
# Somebody types Kim's address and leaves the card page open, for a code Kim has not used yet.
owner("coupons", name="KIMS", limit=0, once=True, **code)
theirs_ = booked(KNOWN, code="KIMS", first=43)
sql(f"update orders set record=record||'{{\"checkout\":{{\"id\":\"cs_x\",\"amount\":1800}}}}' where space='{space}' and id={theirs_}")
r = estimate("KIMS", mine)(KNOWN)
check("what a stranger asked for with an address does not keep its customer from using the code", r.ok and r.json() == {"discount": 200}, r.text)
sql(f"update orders set record=record-'checkout' where space='{space}' and id={theirs_}")

# ------------------------------------------------------------------ Quote requests
sql(f"delete from jobs where space='{space}' and kind='asked'")
MANY = "many" + email
made = [send(guest, "request", **form(MANY, quote=True, first=50)) for _ in range(5)]
check("nobody is refused a quote for what waits under their address", [r.status_code for r in made] == [200] * 5, [r.text[:120] for r in made])
check("and its mailbox gets three of them in a day", mails(MANY, "asked") == 3, mails(MANY, "asked"))
check("the page says the same each time", len({(r.json().get("mailed"), r.json().get("asked")) for r in made}) == 1, [r.json().get("mailed") for r in made])
have = [o["id"] for o in get(a, "/api")["orders"] if o.get("asked") and o["status"] == "Draft"]
check("while the store has every one", sum(r.json().get("receipt") in have for r in made) == 5, len(have))

# ------------------------------------------------------------------ Carts
check("a cart kept with somebody's address leaves theirs alone", row(theirs).startswith(KNOWN) and '"qty": 30' in row(theirs), row(theirs))
newer = cart(KNOWN, qty=7).json()["id"]
check("both are there", '"qty": 7' in row(newer) and '"qty": 30' in row(theirs), (row(newer), row(theirs)))
booked(KNOWN, first=43, cartId=newer)
check("a booking takes away the cart it came from, and no other", not row(newer) and '"qty": 30' in row(theirs), (row(newer), row(theirs)))
booked(KNOWN, first=44)
send(guest, "request", **form(KNOWN, quote=True, first=45))
check("one from another browser takes away none", '"qty": 30' in row(theirs), row(theirs))
wait = f"insert into jobs(id,space,recipient,subject,body,kind,offer,state) select '{prefix}-'||k,'{space}','{KNOWN}','x','x',k,true,'queued' from unnest(array['cart','again']) k on conflict do nothing"
sql(wait)
booked(KNOWN, first=46)
check("nor the emails that wait to go to that address", mails(KNOWN, "cart") == 1 and mails(KNOWN, "again") == 1, (mails(KNOWN, "cart"), mails(KNOWN, "again")))
gone = cart(FRESH).json()["id"]
sql(f"delete from carts where space='{space}' and id='{gone}'; insert into jobs(id,space,recipient,subject,body,kind,offer,state) values('{space}/cart/{gone}','{space}','{FRESH}','x','x','cart',true,'queued')")
booked(KNOWN, first=46, cartId=gone)
check("but the one about the cart it came from, whatever address that had", mails(FRESH, "cart") == 0 and mails(KNOWN, "cart") == 1, mails(FRESH, "cart"))
second = cart(KNOWN, qty=8).json()["id"]
r = book(KNOWN, mine, first=47)
assert r.ok, r.text
check("one of the customer who is signed in takes them all", not row(theirs) and not row(second) and not mails(KNOWN, "cart") and not mails(KNOWN, "again"), (row(theirs), row(second), mails(KNOWN, "cart")))
# A colleague with an account of their own at a company, whose address is on the bookings.
firm = next(p["id"] for p in owner("customer", name="Firm", email="firm" + email, phone="1", discount=0)["people"] if p["email"] == "firm" + email)
COLLEAGUE = "colleague" + email
owner("invite", id=firm, email=COLLEAGUE, label="Colleague")
c = new()
r = send(c, "redeem", email=COLLEAGUE, password=pw, consent="on", code=sql(f"select code from messages where space='{space}' and email='{COLLEAGUE}'"))
assert r.ok, r.text
phone = cart(COLLEAGUE).json()["id"]
r = book("typed@example.com", c, first=47)
check("so does one of a colleague who books for a company", r.ok and r.json()["mailed"] == "firm" + email and not row(phone), (r.text[:200], row(phone)))
theirs = cart(KNOWN).json()["id"]
sql(wait)
paid = booked(KNOWN, first=48)
owner("payment", id=paid, amount=100, method="Cash")
check("a booking that was paid takes back the emails, not the cart", '"qty": 30' in row(theirs) and not mails(KNOWN, "cart") and not mails(KNOWN, "again"), (row(theirs), mails(KNOWN, "cart")))
sql(wait)
owner("status", id=booked(KNOWN, first=49), status="Reserved")
check("so does one the store took", '"qty": 30' in row(theirs) and not mails(KNOWN, "cart") and not mails(KNOWN, "again"), (row(theirs), mails(KNOWN, "cart")))
send(guest, "cartDrop", "/list", slug=prefix, id=theirs[:-4] + "0000")
check("and only who has its number can take a cart away", row(theirs))
send(guest, "cartDrop", "/list", slug=prefix, id=theirs)
check("which works", not row(theirs))

# ------------------------------------------------------------------ What the store agreed with somebody
people = lambda who: [p for p in get(a, "/api")["people"] if p["email"].lower() == who]
add = lambda who, name, **kw: owner("customer", **{**dict(name=name, email=who, phone="727 555 0140", discount=0), **kw})
me = lambda s: s.get(url + path).json()["profile"]
owner("coupons", name="SIXTY", limit=0, once=False, **{**code, "kind": "Fixed amount", "value": 6000, "stack": True})


def costs(s, who, **kw):
    """What the booking of somebody signed in comes to: its discount, tax and deposit."""
    r = book(who, s, first=60, **kw)
    assert r.ok, r.text
    return tuple(order(r.json()["receipt"])[k] for k in ("discount", "tax", "deposit"))


def elsewhere(**p):
    """What the form of a customer says about an account on another record of the same person:
    that record, and whether the account's address was confirmed."""
    js = "import { accountElsewhere } from './app/find.js'; let s = ''; for await (const v of process.stdin) s += v; const { d, p } = JSON.parse(s), v = accountElsewhere(d, p); console.log('=>' + JSON.stringify(v ? [v.on.id, v.proven] : null))"
    r = subprocess.run(["node", "--no-warnings", "--input-type=module", "-e", js], input=json.dumps(dict(d=get(a, "/api"), p=p)), capture_output=True, text=True)
    assert "=>" in r.stdout, r.stderr[-600:]
    return json.loads(r.stdout.split("=>")[-1])


settings(verify=True, taxRate="10")
AGREED = "agreed" + email
add(AGREED, "Ann Agreed (PTA)", discount=1000, address="1 Bay St")
guest_ = booked(AGREED, first=50)
check("a guest with the address of somebody who has a discount pays the full price", (order(guest_)["discount"], len(people(AGREED))) == (0, 2), order(guest_))
ann = login(AGREED)
got = me(ann)
check("the account they open has it", got["discount"] == 1000, got)
check("on the record they had, without another one", len(people(AGREED)) == 2 and got["id"] == people(AGREED)[0]["id"] and (got["name"], got["address"]) == ("Ann Agreed (PTA)", "1 Bay St"), (got, people(AGREED)))
check("where the store finds the account", [c["cid"] for c in get(a, "/api")["clients"] if c["email"] == AGREED] == [got["id"]], get(a, "/api")["clients"])
check("with the booking they made as a guest", guest_ in [o["id"] for o in got["orders"]], got["orders"])
r = send(ann, "estimate", lines=[line("Chair", 10)], start=day(60), end=day(61), code="SIXTY", email=AGREED)
check("and what they book there costs 10% less, also beside a coupon", costs(ann, AGREED)[0] == 200 and r.ok and r.json() == {"discount": 2000}, r.text)
owner("customer", id=got["id"], name="Ann Agreed (PTA)", email=AGREED, phone="1", discount=2000)
check("a change of it counts at once", me(ann)["discount"] == 2000 and costs(ann, AGREED)[0] == 400, me(ann))
send(ann, "profile", name="Ann A", phone="2", address="2 Bay St", discount=9000, customerTax=0, depositPolicy="No deposit")
now_ = people(AGREED)[0]
check("they can change their name, phone and address there, and not what was agreed", [now_[k] for k in ("name", "phone", "address", "discount", "customerTax", "depositPolicy")] == ["Ann A", "2", "2 Bay St", 2000, None, "Default"], now_)
# A discount that the owner gives later has to go on that record.
other_ = people(AGREED)[1]
owner("customer", id=other_["id"], name="Pat", email=AGREED, phone="1", discount=5000)
check("a discount on another record of theirs does not count", me(ann)["discount"] == 2000, me(ann))
check("and the form of that record says which one has the account", elsewhere(**people(AGREED)[1]) == [got["id"], True], elsewhere(**people(AGREED)[1]))
check("as does the form of a new customer once that address is typed", elsewhere(email=AGREED.upper()) == [got["id"], True])
check("but not the form of the record itself, nor of somebody without an account", (elsewhere(**now_), elsewhere(email="nobody" + email), elsewhere()) == (None, None, None))
for who, name, own, want in (
    ("school", "a tax rate of their own, also none", dict(customerTax=0), (0, 0, 0)),
    ("firm2", "a deposit of their own", dict(depositPolicy="Fixed amount", customerAmount=50), (0, 10, 5000)),
):
    add(who + email, who, **own)
    s = login(who + email)
    check("so does " + name, costs(s, who + email) == want and len(people(who + email)) == 1, (costs(s, who + email), people(who + email)))
for k in (1000, 500):
    add("twice" + email, f"Twice {k}", discount=k)
booked("twice" + email, first=50)
check("of two records with a discount the newer one counts", me(login("twice" + email))["discount"] == 500, people("twice" + email))
add("plain" + email, "Plain")
s = login("plain" + email)
check("somebody without any of it gets a record of their own, as before", len(people("plain" + email)) == 2 and (me(s)["name"], me(s)["phone"]) == ("Kim Known", ""), me(s))
# A colleague has the company's record already, and then the company's own address joins in.
r = send(c, "signin", email=COLLEAGUE, password=pw)
owner("customer", id=firm, name="Firm", email="firm" + email, phone="1", discount=700)
s = login("firm" + email)
check("two logins can share the record of a company", me(s)["id"] == me(c)["id"] == firm and me(s)["discount"] == me(c)["discount"] == 700, (me(s), me(c)))
# Without the code nobody has shown that the address is theirs.
settings()
add("unshown" + email, "Una Unshown", discount=1000)
s = new()
assert send(s, "register", email="unshown" + email, name="Pat", password=pw, consent="on").ok
check("whoever only typed the address gets none of it, and does not learn of it", (me(s)["discount"], me(s)["name"], costs(s, "unshown" + email)[0]) == (0, "Pat", 0) and "Una" not in s.get(url + path).text, me(s))
una = people("unshown" + email)
check("the store reads that nobody confirmed the address of that account", elsewhere(**una[0]) == [una[1]["id"], False], elsewhere(**una[0]))

print(f"{sum(results)} passed, {len(results) - sum(results)} failed")
sys.exit(0 if all(results) else 1)
