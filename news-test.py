"""Emails that bring bookings in: Book again, unfinished bookings, announcements, what each of
them led to, and a store's own domain to send from. Above all that nobody gets one who did
not say yes, who unsubscribed a second ago, or twice, and that a store with 5,000 orders and
3,000 people on its list stays quick. Drives the running app on :3188 and the real worker;
Resend is resend-recorder.py on :3199, DNS is dns-stand-in.py. Run by payments-qa.sh.
"""
exec(open("emails-test.py").read().split("# ------------------------------------------------------------------ The page and who")[0])
import collections, concurrent.futures, http.server, re, threading
hosted.update(RESEND_DOMAINS_KEY="re_test_domains", NODE_OPTIONS=hosted["NODE_OPTIONS"] + " --require=" + os.path.abspath("dns-preload.cjs"))
HOME = "/?store=" + prefix


def mode(name):
    requests.post(REC + "/__mode", json={"mode": name, "reset": True})


def turn(name="ok", fails=False):
    """One pass of the worker with the mail service in some mode. Returns what it accepted."""
    mode(name)
    p = subprocess.run(["node", "server/worker.mjs", "--once"], env=hosted, capture_output=True, text=True, timeout=120)
    assert (p.returncode == 0) != fails, p.stderr[-600:]
    logs.append(p.stdout + p.stderr)
    return requests.get(REC + "/__sent").json()


logs = []
sql("update announcements set state='stopped',ended=now() where state in ('scheduled','sending')")  # what a run that broke off left behind
emails = lambda sent: [m["to"][0] for m in sent]
fixed = lambda d: datetime.date.fromisoformat(d) + datetime.timedelta(days=364)
yes = lambda who, **kw: ok("join", email=who, how="Ticked our paper form", **kw)
line = lambda name, qty=1: {"id": goods[name], "qty": qty}


def request(who, first, **kw):
    """A booking made on the store page, ten chairs for a day. Returns the answer."""
    r = guest.post(url + path, json=dict(op="request", lines=[dict(chair(), qty=10)], start=day(first), end=day(first + 1), name="Pat", email=who, phone="1", **kw))
    assert r.ok, (who, r.text[:300])
    return r


def node(code, value=None, **env):
    """Runs code of the server in node. `v` is `value`; what it returns comes back."""
    out = subprocess.run(["node", "--no-warnings", "--input-type=module", "-e",
                          "import fs from 'node:fs'; const v = JSON.parse(fs.readFileSync(0, 'utf8'));"
                          f"const done = await (async () => {{ {code} }})(); console.log('=>' + JSON.stringify(done ?? null)); process.exit()"],
                         input=json.dumps(value), env={**hosted, **env}, capture_output=True, text=True, timeout=120)
    assert "=>" in out.stdout, out.stderr[-800:]
    return json.loads(out.stdout.split("=>")[-1])


def past(who, ago, last=1, consent=True, lines=None, more=1, **fields):
    """A rental of a year ago that went well: `ago` days before today, `last` days long."""
    write(a, "customer", name="Robin Vale", email=who, phone="")
    c = next(p["id"] for p in get(a, "/api")["people"] if p["email"] == who)
    if consent:
        yes(who)
    for n in range(more):
        oid = int(sql(f"select coalesce(max(id),0)+1 from orders where space='{space}'"))
        put(oid, c, day(-ago + 8 * n), day(-ago + 8 * n + last), "Returned", lines or [("Bounce <b>house", 1, 20000), ("Chair", 40, 200)], created=day(-ago - 20), **fields)
    return oid


def put(oid, c, start, end, status, lines, **fields):
    q = lambda v: json.dumps(v).replace("'", "''")
    sql(f"""insert into orders(space,id,position,record,customer,f_status,f_start,f_end,f_paid,f_tax,f_deposit,f_held,f_discount)
              values('{space}',{oid},-{oid},'{q({"__payments": True, "__lines": True, "delivery": False, "note": "", "handoffs": [], **fields})}',{c},'{status}','{start}','{end}',0,0,0,0,0);"""
        + "".join(f"insert into booking_lines(space,booking,seq,product,record,f_qty,f_rate,f_name) values('{space}',{oid},{i + 1},{goods[n]},'{q({"id": goods[n], "basis": "Fixed"})}',{qty},{rate},'{n}');"
                  for i, (n, qty, rate) in enumerate(lines)))


# ------------------------------------------------------------------ A store that switched nothing on
psql = "psql -q -v ON_ERROR_STOP=1 -f server/schema.sql -f server/commerce.sql -f server/core.sql -f server/recover.sql -f server/desktop-role.sql"
r = subprocess.run(psql.split(), capture_output=True, text=True)
check("all tables can be set up a second time", r.returncode == 0, r.stderr[-400:])
v = page()
check("the new emails start switched off", not any(v["kinds"][k]["on"] for k in ("again", "cart")) and "news" not in v["kinds"], v["kinds"].keys())
check("and a store page has no box to keep a cart", get(guest, path).get("remember") is None)
write(a, "product", name="Free stand", rate=0, stock=9, visible=True)
write(a, "product", name="Dunk tank", rate=9000, stock=1, visible=True)
goods = {p["name"]: p["id"] for p in get(a, "/api")["products"]}
base = {"notify": True, "from": 0, "to": 24, "address": "12 Harbour St, Tampa, FL", "country": "United States", "review": "https://g.page/r/party-co/review"}
ok("settings", **base)
plain = book("plain@example.com", 60)
m = to(turn(), "plain@example.com")[0]
check("a booking email leaves as it always did", m["from"] == '"Party Co" <noreply@relay.example>' and "/" not in m["key"].split(space)[0] and set(m) == {"from", "to", "subject", "text", "html", "reply_to", "id", "key"}, m)

# ------------------------------------------------------------------ Book again
AGO = 364 - 42
last_year = past("again@example.com", AGO)
past("noask@example.com", AGO, consent=False)
past("early@example.com", AGO - 14)
past("late@example.com", AGO + 21)
past("window@example.com", AGO + 9)
ahead = past("ahead@example.com", AGO)
book("ahead@example.com", 50)
past("lately@example.com", AGO)
move(book("lately@example.com", 51), "Canceled")
# What anybody could have sent in with their address, and the store did not take.
past("asked@example.com", AGO)
request("asked@example.com", 50)
past("refused@example.com", AGO)
move(request("refused@example.com", 51).json()["receipt"], "Canceled")
past("wedding@example.com", AGO, tags="VIP, Wedding")
past("memorial@example.com", AGO, tags="Memorial Day", note="Baby is showering us with love")
past("shower@example.com", AGO, note="It is a BABY  shower!")
past("free@example.com", AGO, lines=[("Free stand", 2, 0)])
past("long@example.com", AGO, last=20)
past("regular@example.com", AGO, more=7)
past("left@example.com", AGO)
ok("leave", email="left@example.com")
past("week@example.com", AGO)
sql(f"insert into jobs(id,space,recipient,subject,body,kind,offer,state,sent,created) values('{prefix}-wk','{space}','Week@Example.com','x','x','rain',true,'sent',now()-interval '3 days',now()-interval '3 days')")
past("twice@example.com", AGO)
past("twice@example.com", AGO + 5)
past("tank@example.com", AGO, lines=[("Dunk tank", 1, 9000)])
past("part@example.com", AGO, lines=[("Dunk tank", 1, 9000), ("Chair", 30, 200)])
write(a, "customer", name="Block Party", email="blocker@example.com", phone="")
write(a, "blocks", name="Repair", product=goods["Dunk tank"], qty=1, start=day(30), end=day(50))
check("nothing goes out while Book again is off", not [m for m in turn() if "coming around" in m["subject"]])
refused("words to skip are kept short, not the timing", "number from", "save", kind="again", subject=words("Hi"), body=doc("x"), timing={"weeks": 30})
v = ok("set", kind="again", on=True)
check("it starts with words for events that happen once", "wedding" in v["kinds"]["again"]["skip"] and v["kinds"]["again"]["timing"] == {"weeks": 6}, v["kinds"]["again"])
one = turn()
two = turn()
again = [m for m in one + two if "coming around" in m["subject"]]
got = collections.Counter(emails(again))
want = {"again@example.com", "window@example.com", "memorial@example.com", "twice@example.com", "part@example.com", "asked@example.com", "refused@example.com"}
check("it goes once to people who said yes and whose day comes around", got == {w: 1 for w in want}, got)
check("so not to a customer who was never asked, also in the United States", "noask@example.com" not in got)
m = to(again, "again@example.com")[0]
start = sql(f"select f_start from orders where space='{space}' and id={last_year}")
link = re.search(r"https://\S+", m["text"]).group(0)
check("the link holds the same things 52 weeks later, and nobody's name or key",
      link == f"https://relay.example{HOME}#cart={goods['Bounce <b>house']}x1_{goods['Chair']}x40&start={fixed(start)}&end={fixed(start) + datetime.timedelta(days=1)}&via=again", link)
check("the email says what they had, without prices", "40 × Chair" in m["text"] and "$" not in m["text"] and "USD" not in m["text"] and "What you had last year" in m["text"], m["text"])
check("and carries the address and the unsubscribe link of an offer", "12 Harbour St" in m["text"] and "/unsubscribe?k=" in m["text"] and m["headers"]["List-Unsubscribe-Post"], m["text"][-300:])
m = to(again, "part@example.com")[0]
check("what is not free then is left out, and it says so", "Dunk tank" not in m["text"] and "still free" in m["text"] and f"#cart={goods['Chair']}x30&" in m["text"], m["text"])
write(a, "product", id=goods["Bounce <b>house"], name="Bounce <b>house", rate=20000, stock=50, visible=False)
past("gone@example.com", AGO, lines=[("Bounce <b>house", 1, 20000)])
check("a hidden item is not offered", "gone@example.com" not in emails(turn()))
write(a, "product", id=goods["Bounce <b>house"], name="Bounce <b>house", rate=20000, stock=50, visible=True, prep="A flat space")
check("until it is shown again, while its time lasts", emails(turn()).count("gone@example.com") == 1)
v = ok("save", kind="again", subject=words("Again?"), body=doc("Hello"), timing={"weeks": 6}, skip="")
sql(f"update spaces set config=jsonb_set(config,'{{published}}','false') where id='{space}'")
check("an offline store invites nobody to book again", not [m for m in turn() if m["subject"] == "Again?"])
sql(f"update spaces set config=jsonb_set(config,'{{published}}','true') where id='{space}'")
sent = [m for m in turn() if m["subject"] == "Again?"]
check("an owner who skips nothing gets everyone", v["kinds"]["again"]["skip"] == "" and sorted(emails(sent)) == ["shower@example.com", "wedding@example.com"], emails(sent))

# ------------------------------------------------------------------ Results: the last offer before a booking
led = lambda oid: order(oid).get("led")
sql(f"update jobs set sent=now()-interval '3 days',created=now()-interval '3 days' where space='{space}' and recipient='again@example.com' and kind='again'")
r = request("Again@Example.com", 45, led={"kind": "news", "id": "x"})
came = r.json()["receipt"]
check("a booking belongs to the offer they got", led(came)["kind"] == "again", led(came))
check("and nobody can claim another one", "id" not in led(came), led(came))
crew = new()
post(a, "invite", email="crewnews" + email, space=space, role="Crew")
post(crew, "accept", key=key("crewnews" + email), password=pw)
check("the crew never sees that", "again" not in json.dumps(get(crew, "/api").get("orders", [])) and '"led"' not in json.dumps(get(crew, "/api")))
check("nor does the customer", '"led"' not in r.text and '"again"' not in r.text, r.text)
check("a request nobody confirmed is no booking yet", page()["results"]["again"]["booked"] == 0)
move(came, "Reserved")
res = page()["results"]["again"]
check("a confirmed one is added up", res["booked"] == 1 and res["sent"] == len(want) + 3 and res["money"] > 0, res)
money_ = res["money"]
sql(f"update booking_lines set f_qty=20 where space='{space}' and booking={came}")
check("a changed booking counts at its new total", page()["results"]["again"]["money"] == money_ * 2, page()["results"]["again"])
move(came, "Canceled")
check("and a canceled one drops out", page()["results"]["again"]["booked"] == 0)
sql(f"update jobs set sent=now()-interval '15 days' where space='{space}' and recipient='window@example.com' and kind='again'")
check("after 14 days it is no longer the email", led(book("window@example.com", 47)) is None)
sql(f"insert into jobs(id,space,recipient,subject,body,kind,offer,state,sent) values('{prefix}-rv','{space}','reviewer@example.com','x','x','review',true,'sent',now())")
sql(f"insert into carts(space,email,cart) values('{space}','quoted@example.com','{{}}')")
sql(f"insert into jobs(id,space,recipient,subject,body,kind,offer,state) values('{prefix}-qt','{space}','Quoted@example.com','x','x','again',true,'queued')")
led_, carts_, wait_ = node("""const { tx, one } = await import('./server/db.mjs'), { reserve } = await import('./server/booking.mjs');
  return tx(async (c) => { const w = await one(c, 'select * from spaces where id=$1 for update', v), o = structuredClone(w.data.orders[0]);
    w.data.people.push({ id: 987654, name: 'Quoted', email: 'Quoted@example.com' });
    Object.assign(o, { id: 987654, c: 987654, status: 'Draft', start: '2027-09-01', end: '2027-09-02' }); delete o.led; w.data.orders.push(o);
    const why = await reserve(c, w, o), left = async (sql) => (await c.query(sql, [v])).rowCount;
    return [o.led || why || null, await left("select 1 from carts where space=$1 and email='quoted@example.com'"), await left("select 1 from jobs where space=$1 and recipient='Quoted@example.com' and kind='again'")]; });""", space)
check("a quote that became a booking takes back the offer that waits, and leaves the cart of that address", (carts_, wait_) == (1, 0), (led_, carts_, wait_))
sql(f"delete from jobs where space='{space}' and recipient='Quoted@example.com'; delete from carts where space='{space}' and email='quoted@example.com'")
check("asking for a review brings in no booking", led(book("reviewer@example.com", 48)) is None)
check("one that staff write down counts as well", led(book("memorial@example.com", 49))["kind"] == "again")

# ------------------------------------------------------------------ Unfinished bookings
keep = lambda who, status=200, s=None, **kw: lst("cart", status, s, **{**dict(slug=prefix, email=who, lines=[line("Chair", 30), line("Dunk tank")], start=day(70), end=day(71)), **kw})
rows = lambda: int(sql(f"select count(*) from carts where space='{space}'"))
stale = lambda hours=4: sql(f"update carts set changed=changed-interval '{hours} hours' where space='{space}'")
write(a, "product", id=goods["Dunk tank"], name="Dunk tank", rate=9000, stock=1, visible=True)
keep("off@example.com", 409)
check("a store that did not ask for it keeps no cart", rows() == 0 and row("off@example.com") is None)
ok("set", kind="cart", on=True)
view = get(guest, path)["remember"]
check("the store page then has the box, with who writes and when", view == {"hours": 3, "from": "Party Co"}, view)
access = lambda how: sql(f"update spaces set data=jsonb_set(data,'{{settings,accounts}}','\"{how}\"') where id='{space}'")
was = sql(f"select data->'settings'->>'accounts' from spaces where id='{space}'")
access("Browse")
keep("curious@example.com", 409)
check("a store that shows its items only to people it knows emails nobody else what it has", rows() == 0 and row("curious@example.com") is None)
access(was)
country = lambda name: sql(f"update spaces set config=jsonb_set(config,'{{country}}','\"{name}\"') where id='{space}'")
country("Canada")
check("in Canada also from where", get(guest, path)["remember"]["from"] == "Party Co, 12 Harbour St, Tampa, FL")
country("United States")
id_ = keep("Cart@Example.com")["id"]
known = row("cart@example.com")
check("ticking the box keeps the cart, and is no yes to offers", rows() == 1 and known["consent"] is None and known["source"] == "Asked at checkout for a link to their cart", known)
who = next(p for p in page("?list=all")["list"] if p["email"] == "cart@example.com")
check("so the list says they were not asked", who["gets"] is False and who["status"] == "Not asked", who)
kept = json.loads(sql(f"select to_jsonb(c) from carts c where space='{space}'"))
check("only the address, items, amounts, dates and times are kept", set(kept) == {"space", "id", "email", "cart", "created", "changed"} and set(kept["cart"]) <= {"lines", "start", "end", "timed", "fromTime", "toTime", "delivery"} and set(kept["cart"]["lines"][0]) == {"id", "qty"}, kept)
carts = lambda sent: [m for m in sent if "Your cart" in m["subject"]]
check("nothing goes out before its time", not carts(turn()))
stale()
sent = carts(turn() + turn())
check("three hours later they get one email, and the cart is gone", emails(sent) == ["cart@example.com"] and rows() == 0, sent)
m = sent[0]
check("with a link to that cart, and why they get it", f"#cart={goods['Chair']}x30_{goods['Dunk tank']}x1&start={day(70)}&end={day(71)}&via=cart" in m["text"] and "you ticked the box at checkout" in m["text"] and "Nothing is booked" in m["text"], m["text"])
check("and the way out of any later one", "/unsubscribe?k=" in m["text"] and "12 Harbour St" in m["text"])
keep("cart@example.com")
stale()
check("not a second one within 30 days", not carts(turn()) and rows() == 0)
for who in ("booked@example.com", "other@example.com", "lefty@example.com", "bounce@example.com", "drop@example.com"):
    i = keep(who)["id"]
    if who == "booked@example.com":
        request(who, 75, cartId=i)
    if who == "other@example.com":
        request("work@example.com", 76, cartId=i)
    if who == "drop@example.com":
        lst("cartDrop", slug="relay-nothing", id=i)
        lst("cartDrop", slug=prefix, id=i[:-4] + "0000")
        assert rows() == 3, rows()
        lst("cartDrop", slug=prefix, id=i)
check("booking takes the cart away, also with another address on the same page, and so does unticking", rows() == 2, rows())
lst("leave", k=row("lefty@example.com")["key"])
sql(f"update contacts set bounced=now() where space='{space}' and email='bounce@example.com'")
stale()
check("nobody who unsubscribed, or cannot be reached, is written to", not carts(turn()) and rows() == 0)
late_ = keep("late2@example.com")["id"]
request("late2@example.com", 77, cartId=late_)
keep("late2@example.com", id=late_)  # the last save of the page, overtaken by the booking
stale()
check("nor someone whose cart arrived after their booking", not carts(turn()) and rows() == 0)
keep("asked2@example.com")
request("asked2@example.com", 77)
stale()
sent = carts(turn())
check("a request that nobody paid, sent from somewhere else, is no reason to say nothing", emails(sent) == ["asked2@example.com"] and rows() == 0)
check("nor is the name in it theirs", "Hi," in sent[0]["text"] and "Pat" not in sent[0]["text"], sent[0]["text"])
keep("real@example.com")
move(request("real@example.com", 78).json()["receipt"], "Reserved")
check("one that the store took leaves the cart where it is", rows() == 1, rows())
stale()
check("and nothing goes out about it", not carts(turn()) and rows() == 0)
write(a, "customer", name="Robin Vale", email="several@example.com", phone="")
request("several@example.com", 79)  # by somebody who gives another name
for qty, hours in ((11, 5), (12, 3), (13, 1)):
    keep("several@example.com", lines=[line("Chair", qty)])
    stale(hours)
keep("several@example.com", lines=[line("Chair", 14)])
sent = carts(turn() + turn())
check("of several carts of one address that are due it hears of the newest, once", emails(sent) == ["several@example.com"] and "12 × Chair" in sent[0]["text"] and rows() == 2, (sent, rows()))
check("by the name of the customer, not that of whoever typed their address since", "Hi Robin," in sent[0]["text"]
      and next(p["name"] for p in page("?list=all")["list"] if p["email"] == "several@example.com") == "Robin Vale", sent[0]["text"])
stale()
check("and of the others not at all within the 30 days", not carts(turn()) and rows() == 0, rows())
# What follows counts the emails about carts.
sql(f"delete from jobs where space='{space}' and kind='cart' and recipient in ('asked2@example.com','several@example.com')")
for what, status, kw in (("a robot", 200, dict(website="x")), ("no items", 400, dict(lines=[])), ("an amount of 0", 400, dict(lines=[line("Chair", 0)])), ("a day that has passed", 400, dict(start=day(-3), end=day(-2))),
                         ("dates that are none", 400, dict(start="2026-02-31", end="x")), ("no address", 400, dict(email="nobody@"))):
    keep("bad@example.com" if "email" not in kw else kw.pop("email"), status, **kw)
    check(f"kept nothing of {what}", rows() == 0 and row("bad@example.com") is None)
r = requests.post(url + "/list", json=dict(op="cart", slug=prefix, email="x@example.com"), headers={"Origin": "https://evil.example"})
check("another website cannot leave carts", r.status_code == 403 and rows() == 0)
write(a, "product", id=goods["Dunk tank"], name="Dunk tank", rate=9000, stock=1, visible=False)
keep("hidden@example.com", 400, lines=[line("Dunk tank")])
keep("hidden@example.com")
stale()
m = to(turn(), "hidden@example.com")
check("an item that is hidden stays out of the email", len(m) == 1 and "Dunk tank" not in m[0]["text"] and "Chair" in m[0]["text"], m)
for setup, undo in ((f"plan='Starter'", "plan='Growth'"), ("config=jsonb_set(config,'{published}','false')", "config=jsonb_set(config,'{published}','true')"), ("suspended=true", "suspended=false")):
    sql(f"update spaces set {setup} where id='{space}'")
    code = new().post(url + "/list", json=dict(op="cart", slug=prefix, email="no@example.com", lines=[line("Chair", 1)], start=day(70), end=day(71))).status_code
    sql(f"update spaces set {undo} where id='{space}'")
    check(f"no cart is kept with {setup.split('=')[0]} in the way", code in (404, 409) and rows() == 0, code)
i = keep("first@example.com")["id"]
stale()
sql(f"update spaces set config=jsonb_set(config,'{{published}}','false') where id='{space}'")
m = turn()
check("nor is a link sent to a store that went offline meanwhile", not to(m, "first@example.com") and rows() == 0, m)
sql(f"update spaces set config=jsonb_set(config,'{{published}}','true') where id='{space}'")
i = keep("first@example.com")["id"]
slow = subprocess.Popen(["psql", "-qXAt", "-v", "ON_ERROR_STOP=1", "-d", "relaycoretest", "-c", f"begin; select 1 from spaces where id='{space}' for update; select pg_sleep(1.5); delete from carts where space='{space}' and id='{i}'; commit"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
time.sleep(.5)
code = new().post(url + "/list", json=dict(op="cart", slug=prefix, id=i, email="corrected@example.com", lines=[line("Chair", 2)], start=day(70), end=day(71))).status_code
err = slow.communicate()[1]
check("saving a cart and booking it at the same moment do not get in each other's way", code == 200 and slow.returncode == 0, (code, err))
sql(f"delete from carts where space='{space}'")
sql(f"insert into carts(space,email,cart) select '{space}','c'||n||'@example.com','{{}}' from generate_series(1,40) n")
check("the 41st new cart in an hour is answered, not kept", keep("busy@example.com")["id"] and rows() == 40 and row("busy@example.com") is None)
sql(f"update carts set changed=now()-interval '8 days' where space='{space}'; delete from heartbeat where id=8; update spaces set emails=jsonb_set(emails,'{{kinds,cart,on}}','false') where id='{space}'")
sql(f"insert into core_changes(space,was,lists,ids,at) select '{space}',gen_random_uuid(),gen_random_uuid(),jsonb_build_object('old',n),now()-make_interval(hours=>n) from unnest(array[23,25]) n")
turn()
check("carts nobody was written about are gone after a week", rows() == 0)
check("what a save changed is kept for a day", sql(f"select string_agg(ids->>'old',',') from core_changes where space='{space}' and ids?'old'") == "23")
ok("set", kind="cart", on=True)
sql(f"update jobs set created=now()-interval '91 days' where space='{space}' and kind='cart'; update contacts set created=now()-interval '91 days' where space='{space}'; delete from heartbeat where id=8")
turn()
check("after 90 days nothing is left of who asked for one", sql(f"select count(*) from jobs where space='{space}' and kind='cart' and (recipient<>'' or body<>'' or subject<>'')") == "0" and row("cart@example.com") is None)
check("while the count stays, and so does every yes and no", page()["results"]["cart"]["sent"] == 2 and row("lefty@example.com")["unsubscribed"] and row("again@example.com")["consent"], page()["results"])
sql(f"update spaces set emails=jsonb_set(emails,'{{kinds,cart,on}}','true') where id='{space}'")
keep("again@example.com", lines=[line("Chair", 5)])
write(a, "erase", id=next(p["id"] for p in get(a, "/api")["people"] if p["email"] == "again@example.com"))
check("erasing a customer erases their cart", rows() == 0)

# ------------------------------------------------------------------ Announcements: who may do what
sql(f"update jobs set created=created-interval '30 days',sent=sent-interval '30 days' where space='{space}'")
for kind in ("again", "cart", "review", "rain"):
    ok("set", kind=kind, on=False)
turn(), turn()
news = lambda op, status=200, s=None, **kw: (lambda r: r[1] if r[0] == status else (_ for _ in ()).throw(AssertionError((op, kw, r))))(mails(op, s, **kw))


def draft(audience=None, title="Spring", **kw):
    """A new announcement, written and with a group."""
    n = news("newsSave")
    news("newsSave", id=n["id"], subject=words(title), body=doc(["Hi ", ["first_name"], ","], "Book now for spring."), **{"button": "", "coupon": "", **kw})
    return news("newsSet", id=n["id"], audience=audience or {"who": "joined"})


look = lambda id: page("?news=" + id)
n = news("newsSave")
check("an untouched draft is used again, not left behind", news("newsSave")["id"] == n["id"] and len(page("?news=1")["list"]) == 1)
refuse = lambda what, words, op, **kw: refused(what, words, op, **kw)
refused("the starting text cannot be sent", "Write your message", "newsSend", id=n["id"])
staffer = {}
for role in ("Manager", "Clerk", "Viewer"):
    who = role.lower() + "news" + email
    post(a, "invite", email=who, space=space, role=role)
    staffer[role] = new()
    post(staffer[role], "accept", key=key(who), password=pw)
n = draft()
boss = staffer["Manager"]
check("a manager reads along, counts and tests", get(boss, "/emails?news=1")["list"] and mails("newsCount", boss, audience={"who": "joined"})[1]["count"]["people"] == n["count"]["people"]
      and mails("test", boss, kind="news", subject=n["subject"], body=n["body"])[0] == 200)
writes = [mails(op, boss, id=n["id"])[0] for op in ("newsSave", "newsSet", "newsSend", "newsBack", "newsStop", "newsCopy", "newsDelete")]
check("and changes and sends nothing", writes == [403] * 7, writes)
check("others do not see them", [staffer[k].get(url + "/emails?news=1").status_code for k in ("Clerk", "Viewer")] == [403, 403] and mails("newsCount", staffer["Clerk"], audience={})[0] == 403 and guest.get(url + "/emails?news=1").status_code == 401)
strange = sql("insert into announcements(space) select id from spaces where id<>'" + space + "' limit 1 returning id").splitlines()[0]
check("another store's cannot be opened, sent or deleted", [mails(op, id=i)[0] for op in ("newsSend", "newsStop", "newsDelete", "newsCopy") for i in (strange, "nothing")] == [404] * 8 and a.get(url + "/emails?news=" + strange).status_code == 404)
code, body = mails("preview", kind="news", subject=n["subject"], body=n["body"], button="Look", coupon="")
check("the preview is the email they get", code == 200 and "Look" in body["html"] and "Book now for spring." in body["text"], body)

# ------------------------------------------------------------------ Who gets it: only people who said yes, in every country
for i in range(24):
    yes(f"fan{i:02}@example.com", name=f"Fan {i}")
said = lambda: set(sql(f"select email from contacts where space='{space}' and consent is not null and unsubscribed is null and bounced is null").split())
counts = {}
for name in ("United States", "Canada", "United Kingdom"):
    country(name)
    counts[name] = news("newsCount", audience={"who": "joined"})["count"]
country("United States")
check("the count is the people who signed up, whatever the country", all(c["people"] == len(said()) for c in counts.values()), (counts, len(said())))
asked = counts["United States"]["out"]
check("customers who were never asked are left out and counted", asked["unasked"] >= 5 and asked["unsubscribed"] >= 2 and asked["recent"] == 0, asked)
wait = "Everyone who signed up"
past("chairs@example.com", 200, lines=[("Chair", 10, 200)])
past("tanks@example.com", 100, lines=[("Dunk tank", 1, 9000)])
book("tanks@example.com", 80)
past("silent@example.com", 210, consent=False)
write(a, "product", id=goods["Dunk tank"], name="Dunk tank", rate=9000, stock=1, visible=True, category="Water")
size = lambda **kw: news("newsCount", audience={"who": "customers", **kw})["count"]["people"]
pastly = size()
chairs, water, both, quiet = size(items=[goods["Chair"]]), size(categories=["Water"]), size(items=[goods["Chair"]], categories=["Water"]), size(months=6)
truth = lambda more: int(sql(f"""select count(distinct lower(c.f_email)) from customers c join contacts k on k.space=c.space and k.email=lower(c.f_email) and k.consent is not null and k.unsubscribed is null and k.bounced is null
  join orders o on o.space=c.space and o.customer=c.id and o.f_status in ('Reserved','Out','Returned','Archived') and o.f_start<='{day(0)}' where c.space='{space}' {more}"""))
line_of = lambda *names: f"and exists(select from booking_lines l where l.space=o.space and l.booking=o.id and l.product in({','.join(str(goods[x]) for x in names)}))"
check("past customers are those whose rental began", pastly == truth("") and pastly < counts["United States"]["people"], (pastly, truth("")))
check("by item, by category, or either", (chairs, water, both) == (truth(line_of("Chair")), truth(line_of("Dunk tank")), truth(line_of("Chair", "Dunk tank"))) and water < chairs <= both, (chairs, water, both))
none_since = truth(f"""and not exists(select from orders x join customers y on y.space=x.space and y.id=x.customer where x.space=c.space and lower(y.f_email)=lower(c.f_email) and x.f_status in ('Reserved','Out','Returned','Archived')
  and x.f_start>='{sql("select (current_date-interval '6 months')::date")}')""")
check("or without a booking for months, and none ahead", quiet == none_since and "tanks" not in str(quiet), (quiet, none_since))
bad = [mails("newsSet", id=n["id"], audience=dict(who="customers", months=m))[0] for m in (0, 61, 1.5, "6", "")]
check("an empty or strange number of months is refused, not taken for none", bad == [400] * 5, bad)
v = news("newsSet", id=n["id"], audience={"who": "all", "items": [999999, "x"], "categories": ["No such"], "sql": "'"})
check("a group is made of known things only", v["audience"] == {"who": "joined"}, v["audience"])
refused("a group whose items are all gone does not become everyone", "not in your store any more", "newsSet", id=n["id"], audience={"who": "customers", "items": [999999], "categories": ["No such"]})
news("newsSet", id=n["id"], audience={"who": "customers", "items": [], "categories": ["Water"], "months": None})
write(a, "product", id=goods["Dunk tank"], name="Dunk tank", rate=9000, stock=1, visible=True, category="Splash")
v = news("newsSet", id=n["id"], audience=look(n["id"])["audience"])
news("newsSave", id=n["id"], subject=words("Renamed"), body=doc("Hello"), button="", coupon="")
check("NOR DOES ONE WHOSE CATEGORY WAS RENAMED", v["audience"]["categories"] == ["Water"] and v["count"]["people"] == 0 and mails("newsSend", id=n["id"], audience=v["audience"])[0] == 409, (v["audience"], v["count"], look(n["id"])["state"]))
v = news("newsCopy", id=n["id"])
check("nor in a copy", mails("newsSend", id=v["id"], audience=v["audience"])[0] == 409 and look(v["id"])["audience"]["categories"] == ["Water"], look(v["id"]))
news("newsDelete", id=v["id"])
write(a, "product", id=goods["Dunk tank"], name="Dunk tank", rate=9000, stock=1, visible=True, category="Water")
# The category is a heading of the store, so an owner may want it in capitals. That is no rename.
tank = lambda category: write(a, "product", id=goods["Dunk tank"], name="Dunk tank", rate=9000, stock=1, visible=True, category=category)
v = news("newsSet", id=n["id"], audience={"who": "customers", "items": [], "categories": ["Water"], "months": None})
tank("WATER")
now = look(n["id"])
check("the same category written another way still finds the same people", now["audience"] == {**v["audience"], "categories": ["WATER"]} and now["count"]["people"] == v["count"]["people"] == water, (v, now["audience"], now["count"]))
# Two spellings from before, of which the announcement has one, become one.
sql(f"update products set f_category='Water' where space='{space}' and id={goods['Chair']}")
now = news("newsSet", id=n["id"], audience={"who": "customers", "items": [], "categories": ["WATER"], "months": None})
check("two spellings from before are two", now["count"]["people"] == water, now["count"])
tank("Water")
now = look(n["id"])
check("and one that chose one of them does not get the other's people when they become one", now["audience"]["categories"] == [] and now["audience"]["items"] == [goods["Dunk tank"]] and now["count"]["people"] == water, (now["audience"], now["count"]))
write(a, "product", **{**next(p for p in get(a, "/api")["products"] if p["name"] == "Chair"), "category": ""})
news("newsSet", id=n["id"], audience={"who": "customers", "items": [], "categories": ["Water"], "months": None})

# ------------------------------------------------------------------ Sending: ten a round, everyone once
refused("a coupon that does not exist is refused", "coupon", "newsSave", id=n["id"], subject=words("x"), body=doc("Hello"), coupon="NOPE")
write(a, "coupons", name="SPRING", kind="Percentage", value=1000, minimum=0, scope="All products", ids=[], limit=0, enabled=True)
target = said()
want = news("newsCount", audience={"who": "joined"})["count"]["people"]
sql(f"update spaces set emails=jsonb_set(emails,'{{hours}}','{json.dumps({'from': (datetime.datetime.now(datetime.timezone.utc).hour + 2) % 24, 'to': (datetime.datetime.now(datetime.timezone.utc).hour + 2) % 24 + 1})}') where id='{space}'")
news("newsSave", id=n["id"], subject=words("Spring is here"), body=doc(["Hi ", ["first_name"], ","], "Book now."), coupon="SPRING", button="Pick a date")
v = news("newsSend", id=n["id"], audience={"who": "joined"})
check("it is on its way", v["state"] == "scheduled" and v["opens"], v)
check("pressing Send twice starts it once", news("newsSend", id=n["id"])["state"] == "scheduled" and sql(f"select count(*) from audit where space='{space}' and action like 'Announcement to about%'") == "1")
check("outside the sending hours nothing leaves", not [m for m in turn() if m.get("headers")])
ok("settings", **base)
refused("it cannot be changed meanwhile", "back to a draft", "newsSave", id=n["id"], subject=words("x"), body=doc("Hello"))
refused("nor deleted", "back to a draft", "newsDelete", id=n["id"])
refused("nor sent to another group", "back to a draft", "newsSet", id=n["id"], audience={"who": "joined"})
urgent = book("urgent@example.com", 81)
one = turn()
offers = lambda sent: [m for m in sent if m.get("headers")]
check("ten leave in a round, after the booking emails", len(offers(one)) == 10 and emails(one)[0] == "urgent@example.com", emails(one))
v = look(n["id"])
check("the page says how far it is", v["state"] == "sending" and v["sent"] == 10 and v["about"] == want, (v["state"], v["sent"], v["about"], want))
m = offers(one)[0]
check("each has the coupon, the button, the address and the way out", all(x in m["text"] for x in ("Your code: SPRING (10% off)", "Pick a date", "12 Harbour St", "/unsubscribe?k=", "because you signed up")) and m["headers"]["List-Unsubscribe-Post"], m["text"])
rest = sorted(target - set(emails(one)))
# The mail service is out of emails: ten wait in the queue, and one of them unsubscribes.
stuck = turn("quota")
waiting = sql(f"select recipient from jobs where announcement='{n['id']}' and sent is null and state='queued' order by recipient").split()
tries = sql(f"select max(tries) from jobs where announcement='{n['id']}'")
check("when the mail service is out of emails they wait, without using up a try", not stuck and len(waiting) == 10 and tries == "0", (len(waiting), tries))
log = requests.get(REC + "/__log").json()
check("and it is asked once, not ten times", len(log) == 1, len(log))
booked_ = book("paid@example.com", 82)
turn("quota")
check("a booking email is tried all the same, and again later", sql(f"select tries from jobs where space='{space}' and recipient='paid@example.com'") == "1")
quitter, next_, joiner = waiting[0], rest[-1], "joiner@example.com"
sql(f"update jobs set due=now() where space='{space}' and sent is null")
lst("leave", k=row(quitter)["key"])
lst("leave", k=row(next_)["key"])
yes(joiner)
write(a, "customer", name="Not Asked", email="notasked@example.com", phone="")
everyone = offers(one)
while True:
    more = offers(turn())
    if not more:
        break
    check("never more than ten", len(more) <= 10, len(more))
    everyone += more
got = collections.Counter(emails(everyone))
check("NOBODY TWICE: every address has it once", set(got.values()) == {1}, got.most_common(3))
check("NOBODY WHO DID NOT AGREE: exactly the people who signed up", set(got) == (target | {joiner}) - {quitter, next_}, set(got) ^ ((target | {joiner}) - {quitter, next_}))
check("NOBODY WHO LEFT: neither one who was waiting in the queue nor one whose turn had not come", quitter not in got and next_ not in got)
check("the one in the queue says why", sql(f"select state||'|'||detail from jobs where announcement='{n['id']}' and recipient='{quitter}'") == "blocked|They unsubscribed.")
turn()
v = look(n["id"])
check("then it is done", v["state"] == "sent" and v["sent"] == len(got), (v["state"], v["sent"], len(got)))
check("the list of sent emails is not buried under it", not any(h["kind"] == "news" for h in page("?sent=1")["list"] + page("?sent=problems")["list"]))
who = next(p["id"] for p in get(a, "/api")["people"] if p["email"] == "chairs@example.com")
check("a customer's page does show it", [h["name"] for h in page(f"?customer={who}")["list"]][0] == "Announcement", page(f"?customer={who}")["list"][:1])

# One a week, and what it brought in.
c = draft(title="Second")["count"]
check("the next one leaves out everyone who had an offer this week", c["people"] == 0 and c["out"]["recent"] == len(got), (c, len(got)))
refused("so there is nobody to send it to", "Nobody", "newsSend", id=page("?news=1")["list"][0]["id"])
later = news("newsCount", audience={"who": "joined"}, day=day(9), hour=10)["count"]
check("but on a day after that week there is", later["people"] == len(got), later)
bought = book("chairs@example.com", 83)
check("a booking counts for the last offer they got", led(bought) == {**led(bought), "kind": "news", "id": n["id"]}, led(bought))
v = next(x for x in page("?news=1")["list"] if x["id"] == n["id"])
check("and shows with the announcement", v["booked"] == 1 and v["money"] == 20000, v)
sql(f"update jobs set state='bounced' where id in(select id from jobs where announcement='{n['id']}' and sent is not null limit 2)")
check("as does what did not arrive", look(n["id"])["bad"] == 2 and len(page(f"?news={n['id']}&problems=1")["list"]) == 3, page(f"?news={n['id']}&problems=1"))
sql(f"update jobs set state='sent' where announcement='{n['id']}' and state='bounced'")

# ------------------------------------------------------------------ An answer that gets lost, two workers, stopping
free = lambda: sql(f"update jobs set created=created-interval '8 days',sent=sent-interval '8 days' where space='{space}' and offer")
free()
n = draft(title="Lost answers")
news("newsSend", id=n["id"])
seen = offers(turn("lost"))
check("a mail service that accepts and does not answer is tried again", len(seen) == 10 and look(n["id"])["sent"] == 0)
for _ in range(9):
    sql(f"update jobs set due=now() where announcement='{n['id']}' and sent is null")
    seen += offers(turn())
got = collections.Counter(emails(seen))
check("NOBODY TWICE: also then", set(got.values()) == {1} and set(got) == said() and look(n["id"])["state"] == "sent", (got.most_common(2), len(got), len(said()), look(n["id"])["state"]))
free()
n = draft(title="Two workers")
news("newsSend", id=n["id"])
mode("ok")
for _ in range(5):
    both = [subprocess.Popen(["node", "server/worker.mjs", "--once"], env=hosted, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL) for _ in range(2)]
    [p.wait() for p in both]
got = collections.Counter(emails(offers(requests.get(REC + "/__sent").json())))
check("NOBODY TWICE: nor with two workers at once", set(got.values()) == {1} and set(got) == said(), (got.most_common(2), len(got), len(said())))
turn(), free()
n = draft(title="A second ago")
news("newsSend", id=n["id"])
mode("slow")
round_ = subprocess.Popen(["node", "server/worker.mjs", "--once"], env=hosted, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
while len(requests.get(REC + "/__sent").json()) < 3:
    time.sleep(.05)
ten = sql(f"select recipient from jobs where announcement='{n['id']}' order by due,recipient").split()
at_once = sorted(set(ten) - set(emails(requests.get(REC + "/__sent").json())))
gone = at_once[0]
assert requests.post(url + "/list?k=" + row(gone)["key"], data="List-Unsubscribe=One-Click", headers={"Content-Type": "application/x-www-form-urlencoded"}).ok
round_.wait()
went = emails(requests.get(REC + "/__sent").json())
check("NOBODY WHO LEFT A SECOND AGO: the button in their mail app works while the worker is sending", gone not in went and len(went) == 9 and len(ten) == 10, (gone, went))
news("newsStop", id=n["id"])
turn("lost")
n = draft(title="Too late")
free()
news("newsSend", id=n["id"])
turn("lost")
sql(f"update jobs set detail='Tried '||to_char(now()-interval '24 hours','YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"')||' from Relay',due=now() where announcement='{n['id']}'")
turn(), turn()
v = page(f"?news={n['id']}&problems=1")["list"]
check("which its page can show", look(n["id"])["missed"] == 10, look(n["id"]))
check("an answer lost longer ago than the mail service remembers is not tried again", len(v) == 10 and all(x["detail"].startswith("It may have arrived") for x in v), v[:2])
news("newsStop", id=n["id"])

turn(), free()
n = draft(title="Same moment")
news("newsSend", id=n["id"])
slow = subprocess.Popen(["psql", "-qXAt", "-v", "ON_ERROR_STOP=1", "-d", "relaycoretest", "-c", f"begin; select 1 from spaces where id='{space}' for update; select pg_sleep(1.5); select 1 from announcements where id='{n['id']}' for update; commit"], stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
time.sleep(.5)
code = mails("newsStop", id=n["id"])[0]
err = slow.communicate()[1]
check("stopping one while the worker works on it does not break either", code == 200 and slow.returncode == 0, (code, err))
n = draft(title="Two windows")
seen_ = look(n["id"])["rev"]
news("newsSave", id=n["id"], subject=words("Two windows"), body=doc("Something else."), button="", coupon="")
refused("nobody sends another text than the one they see", "changed in another window", "newsSend", id=n["id"], rev=seen_)
check("the one they see goes", news("newsSend", id=n["id"], rev=look(n["id"])["rev"])["state"] == "scheduled")
news("newsStop", id=n["id"])

free()
n = draft(title="Stop in flight")
news("newsSend", id=n["id"])
hits_ = []


class Late(http.server.BaseHTTPRequestHandler):
    """A mail service that thinks for two seconds and then fails."""
    def do_POST(self):
        self.rfile.read(int(self.headers["content-length"]))
        hits_.append(1)
        time.sleep(2)
        self.send_response(500)
        self.send_header("Content-Length", "2")
        self.end_headers()
        self.wfile.write(b"{}")

    def log_message(self, *_):
        pass


late = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Late)
threading.Thread(target=late.serve_forever, daemon=True).start()
round_ = subprocess.Popen(["node", "server/worker.mjs", "--once"], env={**hosted, "RESEND_RECORDER": f"http://127.0.0.1:{late.server_port}"}, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
for _ in range(200):
    if hits_:
        break
    time.sleep(.05)
news("newsStop", id=n["id"])
round_.wait()
late.shutdown()
sql(f"update jobs set due=now() where announcement='{n['id']}' and sent is null")
seen = [m for m in offers(turn()) if "Stop in flight" in m["subject"]]
check("STOP IS STOP: one that was on its way and failed is not tried again", hits_ and not seen and sql(f"select distinct state from jobs where announcement='{n['id']}'") == "blocked", (hits_, emails(seen), sql(f"select state,detail from jobs where announcement='{n['id']}'")[:300]))
free()
n = draft(title="Stop me")
news("newsSend", id=n["id"])
first = offers(turn())
turn("quota")
v = news("newsStop", id=n["id"])
sql(f"update jobs set due=now() where space='{space}' and sent is null and state='queued'")
check("stopping it stops what was waiting too", not offers(turn()) and v["state"] == "stopped" and v["sent"] == 10 and sql(f"select count(*) from jobs where announcement='{n['id']}' and state='blocked' and detail like 'You stopped%' and body not like '%unsubscribe%'") == "10", v)
refused("once it is over it cannot be changed back", "It is over", "newsBack", id=n["id"])
check("stopping again changes nothing", news("newsStop", id=n["id"])["ended"] == v["ended"])
copy = news("newsCopy", id=n["id"])
check("it can be used again as a draft", copy["state"] == "draft" and copy["id"] != n["id"] and copy["title"] == "Stop me" and copy["written"])
check("which leaves out those who had it", copy["count"]["out"]["recent"] == 10, copy["count"])
news("newsDelete", id=copy["id"])

# ------------------------------------------------------------------ It stops itself, or waits
free()
n = draft(title="Bad list")
news("newsSend", id=n["id"])
bad = offers(turn()) + offers(turn())
for m in bad[:5]:
    sql(f"update jobs set state='bounced' where provider='{m['id']}'")
turn()
v = look(n["id"])
check("too many wrong addresses stop it", v["state"] == "stopped" and "did not work" in v["note"], v)
turn()
check("the owner hears so once", sql(f"select count(*) from jobs where space='{space}' and recipient='{email}' and subject like '%An announcement was stopped'") == "1")
sql(f"update jobs set state='sent' where announcement='{n['id']}' and state='bounced'")
free()
n = draft(title="Given up")
news("newsSend", id=n["id"])
turn("invalid")
sql(f"update jobs set tries=6 where announcement='{n['id']}' and sent is null")
v = look(n["id"])
check("ones Relay gave up on count as not arrived, as its list says", v["bad"] == v["missed"] == len(page(f"?news={n['id']}&problems=1")["list"]) == 10, v)
news("newsStop", id=n["id"])
free()
n = draft(title="Offline", button="Look")
news("newsSend", id=n["id"])
sql(f"update spaces set config=jsonb_set(config,'{{published}}','false') where id='{space}'")
seen, v = offers(turn()), look(n["id"])
sql(f"update spaces set config=jsonb_set(config,'{{published}}','true') where id='{space}'")
check("an offline store writes without a button that leads nowhere, and its page says so", len(seen) == 10 and not any("Look:" in m["text"] or "store=" in m["text"] or ">Look<" in m["html"] for m in seen) and v["online"] is False, seen[:1])
check("back online the button is there again", all("Look: " in m["text"] for m in offers(turn())) and look(n["id"])["online"])
news("newsStop", id=n["id"])
free()
n = draft(title="Coupon", coupon="SPRING")
news("newsSend", id=n["id"])
turn()
cid = next(c["id"] for c in get(a, "/api")["coupons"] if c["name"] == "SPRING")
write(a, "coupons", id=cid, name="SPRING", kind="Percentage", value=1000, minimum=0, scope="All products", ids=[], limit=0, enabled=False)
turn()
v = look(n["id"])
check("so does a coupon that ends", v["state"] == "stopped" and v["note"] == "The coupon SPRING can no longer be used." and v["sent"] == 10, v)
write(a, "coupons", id=cid, name="SPRING", kind="Percentage", value=1000, minimum=0, scope="All products", ids=[], limit=0, enabled=True, start=day(0), end=day(3))
free()
n = draft(title="Paused")
news("newsSend", id=n["id"])
sql(f"update spaces set emails=emails||'{{\"paused\":\"2026-01-01\"}}' where id='{space}'")
check("while Relay pauses a store's offers it waits, and says so", not offers(turn()) and look(n["id"])["state"] == "scheduled" and "paused" in look(n["id"])["stop"], look(n["id"]))
sql(f"update spaces set emails=emails-'paused' where id='{space}'")
check("and goes on afterwards", len(offers(turn())) == 10)
sql(f"update announcements set due=now()-interval '8 days' where id='{n['id']}'; update spaces set emails=emails||'{{\"paused\":\"2026-01-01\"}}' where id='{space}'")
turn()
v = look(n["id"])
check("but not for longer than a week", v["state"] == "stopped" and v["note"].startswith("It could not go out for a week."), v)
sql(f"update spaces set emails=emails-'paused' where id='{space}'")

# ------------------------------------------------------------------ The plan ended while one goes out
many = f"insert into products(space,id,position,record,f_name,f_sku,f_rate,f_stock,f_visible) select '{space}',90000+n,90000+n,'{{}}','Extra '||n,'X'||n,100,1,false from generate_series(1,101) n"
over = {  # how a store gets there, how it comes back, and what its owner reads
    "a canceled plan": ("state='canceled'", "Your Relay plan ended"),
    "a trial that is over": ("state='trialing',trial=now()-interval '1 day',subscription=null", "Your free trial ended"),
    "a payment that is overdue": ("state='past_due',grace=now()-interval '1 day'", "Your Relay plan ended"),
    "more items than the plan takes": ("plan='Starter'", "Your Starter plan takes up to 100 items"),
    "a store that Relay suspended": ("suspended=true", "Relay has suspended your store"),
}
as_was = sql(f"select format('plan=%L,state=%L,trial=%L,grace=%L,subscription=%L,suspended=%L',plan,state,trial,grace,subscription,suspended) from spaces where id='{space}'")
ends = lambda how: sql((many + ";" if "Starter" in how else "") + f"update spaces set {how} where id='{space}'")
renews = lambda: sql(f"delete from products where space='{space}' and id>90000; update spaces set {as_was} where id='{space}'")


def going(s=None):
    r = (s or a).get(url + "/emails?news=going")
    return r.json().get("list", []) if r.ok else r.status_code


def store_says():
    """What the page of an owner starts with."""
    body = a.get(url + "/api").json()
    return (body.get("halted") or body.get("workspace", {})).get("standing") or {}


for what, (how, title) in over.items():
    free()
    n = draft(title="On its way")
    news("newsSend", id=n["id"])
    went = offers(turn())
    planned = draft(title="Planned for later")
    news("newsSend", id=planned["id"], day=day(3), hour=10)
    ends(how)
    v = going()
    check(f"{what}: nothing more goes out, and the owner reads what waits", len(went) == 10 and not offers(turn()) and isinstance(v, list) and [(x["id"], x["state"], x["sent"]) for x in v] == [(n["id"], "sending", 10), (planned["id"], "scheduled", 0)]
          and v[0]["about"] == len(said()) and v[0]["stop"].startswith(title) and store_says().get("title", "").startswith(title), (len(went), v, store_says()))
    others = {op: mails(op, id=n["id"], audience={"who": "joined"}) for op in ("newsSave", "newsSet", "newsSend", "newsCopy", "newsDelete", "newsCount")}
    others["set"] = mails("set", kind="again", on=False)
    check("everything else about emails is refused as before", all(r == (402, {"error": "Subscription expired. Open Business to restore access."}) for r in others.values()), others)
    codes = [mails(op, staffer[k], id=n["id"])[0] for op in ("newsStop", "newsBack") for k in staffer]
    check("so is a manager, a clerk and a viewer who presses stop", set(codes) <= {401, 403}, codes)
    check("the owner stops it", mails("newsStop", id=n["id"])[0] == 200 and look(n["id"])["state"] == "stopped" and look(n["id"])["sent"] == 10, look(n["id"]))
    check("and takes back the one that was planned", mails("newsBack", id=planned["id"])[0] == 200 and look(planned["id"])["state"] == "draft" and going() == [], going())
    renews()
    sql(f"update announcements set due=now()-interval '1 hour' where id='{planned['id']}'")
    free()
    check("with a plan again nothing more of either goes out", not offers(turn()) and not offers(turn()) and look(n["id"])["state"] == "stopped" and look(planned["id"])["state"] == "draft", (look(n["id"])["state"], look(planned["id"])["state"]))
    sql(f"update announcements set state='stopped',ended=now() where space='{space}' and state in ('scheduled','sending'); delete from announcements where id='{planned['id']}'")
free()
n = draft(title="Written already")
news("newsSend", id=n["id"])
turn("quota")
queued = sql(f"select count(*) from jobs where announcement='{n['id']}' and sent is null and state='queued'")
ends("state='canceled'")
code = mails("newsStop", id=n["id"])[0]
sql(f"update jobs set due=now() where announcement='{n['id']}' and sent is null")
check("ten that were written and had not left do not go either", queued == "10" and code == 200 and not offers(turn()), (queued, code))
renews()
sql(f"update announcements set state='stopped',ended=now() where space='{space}' and state in ('scheduled','sending')")
free()
n = draft(title="Nobody stops it")
news("newsSend", id=n["id"])
turn()
ends("state='canceled'")
turn()
renews()
check("one that nobody stopped goes on by itself after renewing", len(offers(turn())) == 10 and look(n["id"])["state"] == "sending", look(n["id"]))
ends("state='canceled'")
sql(f"update announcements set due=now()-interval '8 days' where id='{n['id']}'")
turn()
v = look(n["id"])
renews()
check("within a week. After that it is over, and says why", v["state"] == "stopped" and v["note"] == "It could not go out for a week. Your Relay plan ended." and not offers(turn()), v)
ends("suspended=true")
seen = [(s.get(url + "/api").status_code, "halted" in s.get(url + "/api").text) for s in (a, boss, staffer["Viewer"])] + [(lambda r: (r.status_code, "halted" in r.text or email in r.text))(guest.get(url + path))]
renews()
check("the page of a suspended store tells its owner, and nobody else", seen == [(403, True), (401, False), (401, False), (403, False)], seen)
# Of two stores the first one is suspended.
first = sql("insert into spaces(id,slug,data,config,suspended) select ('00000000'||substr(gen_random_uuid()::text,9))::uuid,'" + prefix + f"-first',data,config,true from spaces where id='{space}' returning id").splitlines()[0]
sql(f"insert into roles(space,who,kind) select '{first}',id,'Owner' from staff where email='{email}'")
post(new(), "login", email=email, password=pw)
at = sql(f"select space from sessions s join staff f on f.id=s.who where f.email='{email}' order by s.started desc limit 1")
sql(f"delete from roles where space='{first}'")
check("whoever owns another store signs in to that one", at == space, (at, space))

# ------------------------------------------------------------------ On a day
free()
n = draft(title="Planned", coupon="SPRING")
ok("settings", **{**base, "from": 9, "to": 17})
refused("a time outside the sending hours is refused", "sending hours", "newsSend", id=n["id"], day=day(2), hour=18)
refused("so is one that has passed", "10 minutes", "newsSend", id=n["id"], day=day(-1), hour=10)
refused("or is years away", "next year", "newsSend", id=n["id"], day=day(400), hour=10)
refused("or no day at all", "Choose a day", "newsSend", id=n["id"], day="2027-02-30", hour=10)
refused("or after the coupon ends", "coupon ends", "newsSend", id=n["id"], day=day(5), hour=10)
v = news("newsSend", id=n["id"], day=day(2), hour=10)
check("it waits for its day", v["state"] == "scheduled" and v["due"].startswith(day(2) + "T10:00"), v["due"])
check("asking for the same again is no error", news("newsSend", id=n["id"], day=day(2), hour=10)["state"] == "scheduled")
zones = node("const { momentIn } = await import('./server/letters.mjs'); return v.map(([zone, day, hour]) => momentIn({ prefs: { zone } }, day, hour))",
             [["America/New_York", "2027-03-14", 10], ["America/New_York", "2027-11-07", 9], ["Australia/Sydney", "2027-04-04", 9], ["Asia/Kolkata", "2027-01-01", 9]])
check("in the store's own time, also when the clocks change", zones == ["2027-03-14T14:00:00.000Z", "2027-11-07T14:00:00.000Z", "2027-04-03T23:00:00.000Z", "2027-01-01T03:30:00.000Z"], zones)
ok("settings", **base)
check("nothing leaves early", not offers(turn()))
v = news("newsBack", id=n["id"])
check("it can be changed back, and keeps its day", v["state"] == "draft" and v["due"].startswith(day(2) + "T10:00") and not offers(turn()), v["due"])
v = news("newsSet", id=n["id"], audience={"who": "joined"}, day=day(3), hour=11)
check("another day chosen for a draft is kept too", look(n["id"])["due"].startswith(day(3) + "T11:00"), v["due"])
check("until it is to go out as soon as possible", news("newsSet", id=n["id"], audience={"who": "joined"})["due"] is None)
news("newsSend", id=n["id"], day=day(2), hour=10)
v = news("newsStop", id=n["id"])
check("or canceled, and nobody got it", v["state"] == "stopped" and v["sent"] == 0 and v["note"] == "Canceled before it went out.", v)
sql(f"update spaces set plan='Starter' where id='{space}'")
n = news("newsCopy", id=n["id"])
refused("Starter can write but not send", "Growth or Pro", "newsSend", id=n["id"])
sql(f"update spaces set plan='Growth' where id='{space}'")
sql(f"insert into announcements(space,subject) select '{space}','[]' from generate_series(1,50)")
refused("fifty drafts are enough", "Delete some", "newsSave")
refused("copies count too", "Delete some", "newsCopy", id=n["id"])
sql(f"delete from announcements where space='{space}' and state='draft'")

# ------------------------------------------------------------------ The store's own domain
zones = {}


def records(new):
    zones.update(new)
    for k in [k for k, v in zones.items() if v is None]:
        del zones[k]
    with open(os.environ["DNS_ZONES"], "w") as f:
        json.dump(zones, f)


stand = lambda name, status, **kw: requests.post(REC + "/__domain", json={"name": name, "status": status, **kw}).json()
there = lambda: requests.get(REC + "/__domains").json()
dom = lambda: page("?domain=1")
entry = lambda: json.loads(sql(f"select coalesce(emails->'domain','null') from spaces where id='{space}'"))
due_now = lambda: sql(f"update spaces set emails=jsonb_set(emails,'{{domain,next}}','0') where id='{space}'")
own = f"party{prefix}.com"
for name in (own, "cname." + own, "gmail.com", "busy.com"):
    records({name: {"SOA": ["ns.example.net"]}})
mode("ok")
v = dom()
check("a store starts without a domain of its own", v["state"] == "none" and v["records"] == [], v)
card = get(a, "/connections")["cards"]["email"]
check("Connections has a card for it", card["state"] == "off" and card["name"] == "The address your emails come from", card)
domain_refused = lambda what, words, **kw: (lambda r: check(what, r[0] in (400, 402, 403, 409, 503) and words in r[1].get("error", ""), r))(mails("domainSet", **kw))
check("a manager sees it and changes nothing", get(boss, "/emails?domain=1")["owner"] is False and [mails(op, boss, name=own, local="hello")[0] for op in ("domainSet", "domainLocal", "domainCheck", "domainDrop")] == [403] * 4)
check("a clerk does not see it", staffer["Clerk"].get(url + "/emails?domain=1").status_code == 403)
domain_refused("a shared mailbox is no domain of one's own", "shared mailbox", name="me@Gmail.com", local="hello")
said_ = node("""const { ops } = await import('./server/sending.mjs'), { brief, one, pool } = await import('./server/db.mjs');
  const w = await one(pool, `select ${brief} from spaces s where id=$1`, v), out = [];
  for (const name of ['relay.example', 'app.relay.example', 'https://www.Relay.example/x']) await ops.domainSet(w, { name, local: 'hello' }).then(() => out.push('taken'), (e) => out.push(e.message)); return out;""", space)
check("nor is Relay's own, or a part of it", all(x.startswith("That domain belongs to Relay") for x in said_), said_)
domain_refused("a name must be one", "like partyco.com", name="party co", local="hello")
domain_refused("an address must be one", "letters, numbers", name=own, local="hel lo<x>")
domain_refused("a domain that does not exist is said at once", "could not find this domain", name=f"typo{prefix}.com", local="hello")
sql(f"update spaces set plan='Starter' where id='{space}'")
domain_refused("Starter keeps Relay's address", "Growth or Pro", name=own, local="hello")
sql(f"update spaces set plan='Growth' where id='{space}'")
records({"shop.taken.example": {"SOA": ["ns.example.net"]}, "taken.example": {"SOA": ["ns.example.net"]}})
domain_refused("one that another account has is refused with a way out", "mail.shop.taken.example", name="shop.taken.example", local="hello")
stand("relayowned.com", "verified", made="2025-03-28 17:12:02.059593+00")
records({"relayowned.com": {"SOA": ["ns.example.net"]}, "full." + own: {}})
domain_refused("one in Relay's own account is nobody's to take", "Write to support", name="relayowned.com", local="hello")
check("and nothing of it is noted", there()["domains"][-1]["name"] == "relayowned.com" and sql("select count(*) from senders_gone") == "0", sql("select id,name from senders_gone"))
# Resend is down while someone types it: the note of that try makes it nobody's either.
requests.post(REC + "/__mode", json={"mode": "down"})
domain_refused("nor while the mail service is down", "did not answer", name="relayowned.com", local="hello")
requests.post(REC + "/__mode", json={"mode": "ok"})
with concurrent.futures.ThreadPoolExecutor(3) as ex:
    said_ = [mails("domainSet", name="relayowned.com", local="hello"), *ex.map(lambda _: mails("domainSet", name="relayowned.com", local="hello"), range(3))]
check("nor after that, nor with several tries at once", all(c == 409 and "Write to support" in b["error"] for c, b in said_), said_)
sql("update senders_gone set due=now()")
turn()
sql("update senders_gone set due=now()")
turn()
check("AND THE CLEAN-UP LEAVES IT ALONE", any(d["name"] == "relayowned.com" for d in there()["domains"]) and sql("select count(*) from senders_gone") == "0", (there(), sql("select id,name from senders_gone")))
sql("delete from limits")  # those were many tries
domain_refused("the limit of Relay's plan is no fault of the store", "Relay cannot set up domains right now", name="full." + own, local="hello")

code, body = mails("domainSet", name="https://www." + own.upper() + "/about", local="Hello")
v = body["view"]
check("a domain is set up from whatever was pasted", code == 200 and v["name"] == own and v["local"] == "hello" and v["state"] == "waiting", body)
made = there()["domains"][-1]
shown = [(r["type"], r["name"], r["full"], r["value"], r.get("priority")) for r in v["records"]]
check("its records are shown exactly as the mail service gave them, and Relay's own", shown == [("MX", "send", "send." + own, made["records"][0]["value"], 10), ("TXT", "send", "send." + own, made["records"][1]["value"], None),
      ("TXT", "resend._domainkey", "resend._domainkey." + own, made["records"][2]["value"], None), ("TXT", "_relay", "_relay." + own, space, None)], shown)
check("none is found yet, and the card says it waits", not any(r["found"] for r in v["records"]) and body["card"]["state"] == "waiting", v["records"])
check("pressing it twice makes one domain", mails("domainSet", name=own, local="hello")[0] == 200 and sum(d["name"] == own for d in there()["domains"]) == 1)
sender_ = lambda who, d: (book(who, d), to(turn(), who)[0])[1]
check("until it works emails leave as before", sender_("d1@example.com", 90)["from"] == '"Party Co" <noreply@relay.example>')
stand(own, "verified")
code, body = mails("domainCheck")
check("Resend's word alone is not enough: Relay looks for its own record", body["view"]["state"] == "waiting" and [r["found"] for r in body["view"]["records"]] == [True, True, True, False], body)
check("so no email leaves from a domain nobody proved", sender_("d2@example.com", 91)["from"] == '"Party Co" <noreply@relay.example>')
records({"_relay." + own: {"TXT": ["someone-elses-id"]}})
check("another store's record proves nothing", mails("domainCheck")[1]["view"]["state"] == "waiting")
records({"_relay." + own: {"TXT": ['"' + space + '"']}})
code, body = mails("domainCheck")
check("then it works", body["view"]["state"] == "live" and body["card"] == {**body["card"], "state": "on", "line": f"Your emails come from hello@{own}."}, body)
check("a mailbox without DMARC is advised to add it", body["view"]["dmarc"] is True)
records({"_dmarc." + own: {"TXT": ["v=DMARC1; p=none;"]}})
mails("domainCheck")
check("until it is there", dom()["dmarc"] is False)
told = lambda subject: int(sql(f"select count(*) from jobs where space='{space}' and recipient='{email}' and subject like '%{subject}%'"))
check("the owner is told once", told("Your emails now come from hello@") == 1, told("Your emails now come from"))
m = sender_("d3@example.com", 92)
check("a booking email comes from the store's own address", m["from"] == f'"Party Co" <hello@{own}>' and m["reply_to"] == email and re.fullmatch(r".+%2F[0-9a-f]{12}|.+/[0-9a-f]{12}", m["key"]), (m["from"], m["key"]))
free()
n = draft(title="From us")
news("newsSend", id=n["id"])
m = offers(turn())[0]
check("so does an offer, with its unsubscribe button still at Relay", m["from"] == f'"Party Co" <hello@{own}>' and m["headers"]["List-Unsubscribe"].startswith("<https://relay.example/list?k="), m)
news("newsStop", id=n["id"])
check("Relay's notices to the owner do not", all(x["from"] == "Relay <noreply@relay.example>" for x in requests.get(REC + "/__sent").json() if x["to"] == [email]))
code, body = mails("domainLocal", local="rent")
check("the part before the @ can be changed", body["view"]["local"] == "rent" and sender_("d4@example.com", 93)["from"].endswith(f"<rent@{own}>"), body)
check("the page says who customers see", page()["from"] == "rent@" + own)

# An answer that got lost, and then the domain stops working: still one email.
book("once@example.com", 100)
seen = to(turn("lost"), "once@example.com")
stand(own, "failed")
due_now(), turn()
sql(f"update jobs set due=now() where space='{space}' and recipient='once@example.com' and sent is null")
seen += to(turn(), "once@example.com")
check("NOBODY TWICE: nor when the address changes in between", len(seen) == 1 and sql(f"select state from jobs where space='{space}' and recipient='once@example.com' and kind='reserved'") == "sent" and dom()["state"] == "broken", (len(seen), dom()["state"]))
stand(own, "verified")
due_now(), turn()
sql(f"delete from jobs where space='{space}' and recipient='{email}'; update spaces set emails=jsonb_set(emails,'{{domain,told}}','\"own\"') where id='{space}'")

# It stops working: Relay's address takes over in the same round.
stand(own, "failed")
sql("delete from heartbeat where id in (2,3)")
m = sender_("d5@example.com", 94)
check("a refused email leaves from Relay's address at once", m["from"] == '"Party Co" <noreply@relay.example>', m["from"])
log = requests.get(REC + "/__log").json()
check("after one try with the store's own", [x["status"] for x in log if x["to"] == ["d5@example.com"]] == [403, 200], log)
check("which does not make Relay itself look broken", requests.get(url + "/health").json().get("email") == "ok", requests.get(url + "/health").json())
turn()
v = dom()
check("the card shows it needs attention", v["state"] == "broken" and get(a, "/connections")["cards"]["email"]["state"] == "problem", v["state"])
check("and the owner is told once", told("Your emails go out from Relay''s address again") == 1)
due_now(), turn(), due_now(), turn()
check("not again every time Relay looks", told("Your emails go out from Relay''s address again") == 1)
sql(f"update spaces set emails=jsonb_set(emails,'{{domain,refused}}',to_jsonb((extract(epoch from now())*1000-7200000)::bigint)) where id='{space}'")
stand(own, "verified")
hook = lambda kind, id, good=True: (lambda raw, eid, at: requests.post(url + "/mail-hook", data=raw, headers={"svix-id": eid, "svix-timestamp": at, "svix-signature": "v1," + base64.b64encode(
    hmac.new(base64.b64decode(os.environ["RESEND_WEBHOOK_SECRET"].removeprefix("whsec_")) if good else b"x", f"{eid}.{at}.{raw}".encode(), hashlib.sha256).digest()).decode()}).status_code)(
        json.dumps({"type": kind, "created_at": "2026-12-22T00:00:00Z", "data": {"id": id, "status": "verified"}}), "msg_" + os.urandom(6).hex(), str(int(time.time())))
turn()
later_ = entry()["next"]
check("a word from the mail service without its signature is refused", hook("domain.updated", entry()["id"], good=False) == 400 and entry()["next"] == later_)
check("with it, Relay looks again itself", hook("domain.updated", entry()["id"]) == 200 and entry()["next"] == 0)
sql(f"update spaces set emails=jsonb_set(emails,'{{domain,refusals}}','3') where id='{space}'")
turn()
check("after several refusals it waits longer, so that the owner does not hear about it every hour", dom()["state"] == "broken" and entry()["refused"], entry())
sql(f"update spaces set emails=jsonb_set(jsonb_set(emails,'{{domain,refused}}',to_jsonb((extract(epoch from now())*1000-5*3600000)::bigint)),'{{domain,next}}','0') where id='{space}'")
turn()
check("and switches back by itself", dom()["state"] == "live" and told("Your emails now come from rent@") == 1, (dom()["state"], entry()))
stand(own, "temporary_failure")
due_now(), turn()
check("a passing fault moves emails to Relay's address too", dom()["state"] == "broken" and sender_("d6@example.com", 95)["from"].endswith("<noreply@relay.example>"))
stand(own, "partially_verified")
due_now(), turn()
check("a domain the mail service still sends from is used", sender_("d7@example.com", 96)["from"].endswith(f"<rent@{own}>"))
book("nobody@example.com", 90)
turn("reject")
check("when Relay's own account is refused as well, the store's domain is not blamed", not entry().get("refused") and dom()["state"] == "live", entry())
sql(f"update jobs set due=now(),tries=0 where space='{space}' and sent is null")
check("and the email leaves from it later", to(turn(), "nobody@example.com")[0]["from"].endswith(f"<rent@{own}>"))
sql(f"update spaces set plan='Starter' where id='{space}'")
check("without the plan emails leave from Relay's address", sender_("d8@example.com", 97)["from"].endswith("<noreply@relay.example>") and dom()["state"] == "paused")
sql(f"update spaces set plan='Growth' where id='{space}'")
gone_ = sender_("d9@example.com", 98)["id"]
raw = lambda provider: json.dumps({"type": "email.bounced", "created_at": datetime.datetime.now(datetime.timezone.utc).isoformat(), "data": {"email_id": provider, "bounce": {"type": "Permanent", "message": "No such user"}}})
eid, at_, r_ = "msg_" + os.urandom(6).hex(), str(int(time.time())), raw(gone_)
requests.post(url + "/mail-hook", data=r_, headers={"svix-id": eid, "svix-timestamp": at_, "svix-signature": "v1," + base64.b64encode(hmac.new(base64.b64decode(os.environ["RESEND_WEBHOOK_SECRET"].removeprefix("whsec_")), f"{eid}.{at_}.{r_}".encode(), hashlib.sha256).digest()).decode()})
check("a bounce is still heard about", row("d9@example.com")["bounced"])
# An announcement can meet many old addresses. The owner hears by email about those that matter now.
free()
past("moved1@example.com", 200)
past("moved2@example.com", 210)
book("moved2@example.com", 92)
n = draft({"who": "customers"}, title="Old addresses")
news("newsSend", id=n["id"])
seen = []
while len(more := offers(turn())):
    seen += more
for who in ("moved1@example.com", "moved2@example.com"):
    eid, at_, r_ = "msg_" + os.urandom(6).hex(), str(int(time.time())), raw(to(seen, who)[0]["id"])
    requests.post(url + "/mail-hook", data=r_, headers={"svix-id": eid, "svix-timestamp": at_, "svix-signature": "v1," + base64.b64encode(hmac.new(base64.b64decode(os.environ["RESEND_WEBHOOK_SECRET"].removeprefix("whsec_")), f"{eid}.{at_}.{r_}".encode(), hashlib.sha256).digest()).decode()})
heard = lambda who: int(sql(f"select count(*) from jobs where space='{space}' and recipient='{email}' and subject like '%{who} does not arrive%'"))
check("a wrong address in an announcement is on its page, and only one with a booking ahead interrupts the owner", row("moved1@example.com")["bounced"] and row("moved2@example.com")["bounced"] and (heard("moved1@example.com"), heard("moved2@example.com")) == (0, 1) and look(n["id"])["bad"] == 2, (heard("moved1@example.com"), heard("moved2@example.com"), look(n["id"])["bad"]))

# Another store wants the same domain.
b2 = new()
other_mail = "second" + email
post(b2, "signup", email=other_mail, name="Second", slug=prefix + "b")
post(b2, "accept", key=key(other_mail), password=pw)
space2 = get(b2)["space"]
v = b2.get(url + "/emails")
check("the Emails page opens in a business that has saved nothing yet", v.status_code == 200 and v.json()["coupons"] == [], v.text[:200])
sql(f"update spaces set plan='Growth' where id='{space2}'")
other = lambda op, **kw: (lambda r: (r.status_code, r.json()))(b2.post(url + "/emails", json={"op": op, "space": space2, **kw}))
code, body = other("domainSet", name=own, local="hello")
check("a domain that a store uses cannot be taken", code == 409 and "Another store on Relay" in body["error"], body)
requests.post(REC + "/__mode", json={"mode": "down"})
code, body = mails("domainDrop", name=own)
check("removing it works while the mail service is down", code == 200 and body["view"]["state"] == "none" and entry() is None and sql(f"select count(*) from senders_gone where name='{own}'") == "1", body)
requests.post(REC + "/__mode", json={"mode": "ok"})
check("emails leave from Relay's address right after", sender_("d10@example.com", 99)["from"].endswith("<noreply@relay.example>"))
code, body = other("domainSet", name=own, local="hi")
check("another store may then have it, before Relay cleaned up", code == 200 and body["view"]["name"] == own and sql(f"select count(*) from senders_gone where name='{own}'") == "0", body)
check("and has to prove it itself, although the mail service knows it", body["view"]["state"] == "waiting" and [r["found"] for r in body["view"]["records"]][-1] is False and body["view"]["records"][-1]["value"] == space2, body["view"]["records"][-1])
sql(f"insert into senders_gone(id,name) values('{there()['domains'][-1]['id']}','{own}') on conflict do nothing")
turn()
check("the clean-up never deletes a domain in use", any(d["name"] == own for d in there()["domains"]) and sql(f"select count(*) from senders_gone where name='{own}'") == "0")

# The answer to "create" got lost: the next try finds it, and nothing stays behind.
sql(f"insert into senders_gone(id,name,due) values('new:cname.{own}','cname.{own}',now()+interval '1 hour')")
stand("cname." + own, "not_started")
code, body = mails("domainSet", name="cname." + own, local="hello")
v = body.get("view", {})
check("a domain that Relay made just before is found again", code == 200 and [(r["type"], r["full"]) for r in v["records"]] == [("CNAME", "send.cname." + own), ("CNAME", "resend._domainkey.cname." + own), ("TXT", "_relay.cname." + own)], body)
check("its notes are gone", sql(f"select count(*) from senders_gone where name='cname.{own}'") == "0")
sql(f"insert into senders_gone(id,name) values('new:left{own}','left{own}')")
stand("left" + own, "not_started")
turn()
check("one that nobody took is deleted there", not any(d["name"] == "left" + own for d in there()["domains"]) and sql(f"select count(*) from senders_gone where name='left{own}'") == "0")
sql(f"update spaces set emails=jsonb_set(jsonb_set(emails,'{{domain,created}}','1'),'{{domain,next}}','0') where id='{space}'")
turn(), sql("update senders_gone set due=now()"), turn()
v = dom()
check("without its records it is given up after two weeks, here and there", v["state"] == "expired" and v["name"] == "cname." + own and not any(d["name"] == "cname." + own for d in there()["domains"]), (v["state"], [d["name"] for d in there()["domains"]]))
code, body = mails("domainSet", name="cname." + own, local="hello")
check("and can be set up again", code == 200 and body["view"]["state"] == "waiting", body)
sql(f"update spaces set plan='Starter' where id='{space}'")
due_now(), turn()
sql(f"update spaces set emails=jsonb_set(jsonb_set(emails,'{{domain,away}}','1'),'{{domain,next}}','0') where id='{space}'")
turn()
check("a month without the plan removes it", entry() is None and sql(f"select count(*) from senders_gone where name='cname.{own}'") == "1")
sql(f"update spaces set plan='Growth' where id='{space}'")
r = b2.post(url + "/business", json=dict(op="delete", space=space2, confirm=prefix + "b", password=pw))
check("deleting a business deletes its domain at the mail service", r.ok and not any(d["name"] == own for d in there()["domains"]) and sql(f"select count(*) from senders_gone where name='{own}'") == "0", (r.text[:200], [d["name"] for d in there()["domains"]]))
sql(f"insert into senders_gone(id,name) values('keep-{prefix}','x.com')")
keyless = subprocess.run(["node", "server/worker.mjs", "--once"], env={**hosted, "RESEND_DOMAINS_KEY": "re_only_sends"}, capture_output=True, text=True, timeout=120)
check("with a key that may only send, nothing is lost", keyless.returncode == 0 and sql(f"select count(*) from senders_gone where id='keep-{prefix}'") == "1", keyless.stderr[-300:])
sql(f"delete from senders_gone where id='keep-{prefix}'")
everything = "".join(logs) + keyless.stderr + keyless.stdout + open(os.environ["APP_LOG"]).read() + json.dumps(dom()) + json.dumps(get(a, "/connections")) + json.dumps(page())
check("no key is in any log or answer", "re_test_domains" not in everything and "re_only_sends" not in everything and "re_test_123" not in everything)

# ------------------------------------------------------------------ Five thousand orders, three thousand people on the list
sql(f"delete from announcements where space='{space}'; delete from jobs where space='{space}'")
sql(f"""insert into customers(space,id,position,record,f_name,f_email) select '{space}',10000+n,10000+n,'{{}}','Person '||n,'p'||n||'@big.example' from generate_series(1,4000) n;
  insert into contacts(space,email,consent,source) select '{space}','p'||n||'@big.example',now()-interval '1 year','Sign-up form' from generate_series(1001,4000) n;
  insert into orders(space,id,position,record,customer,f_status,f_start,f_end,f_paid,f_tax,f_deposit,f_held,f_discount)
    select '{space}',100000+n,100000+n,'{{"__payments":true,"__lines":true,"note":"Birthday party","handoffs":[],"created":"2025-01-01"}}',10001+n%4000,'Returned',(current_date-(n%700))::text,(current_date-(n%700)+1)::text,0,0,0,0,0 from generate_series(1,5000) n;
  insert into booking_lines(space,booking,seq,product,record,f_qty,f_rate,f_name) select '{space}',100000+n,s,{goods['Chair']},'{{"id":{goods['Chair']},"basis":"Fixed"}}',1,200,'Chair' from generate_series(1,5000) n, generate_series(1,4) s;
  insert into jobs(id,space,recipient,subject,body,kind,offer,state,sent,created) select '{prefix}-big'||n,'{space}','p'||(n%4000)||'@big.example','x','x','reserved',n%2=0,'sent',now()-interval '30 days',now()-interval '30 days' from generate_series(1,20000) n;
  analyze orders; analyze booking_lines; analyze customers; analyze contacts; analyze jobs""")
ok("set", kind="review", on=False)
n = draft(title="Big", audience={"who": "customers", "categories": [], "items": [goods["Chair"]]})
check("thousands are counted right", n["count"]["people"] >= 3000 and n["count"]["out"]["unasked"] >= 990, n["count"])
news("newsSend", id=n["id"])
round_ = lambda: node("""const { tx, one } = await import('./server/db.mjs'), { remind } = await import('./server/emails.mjs'), { announce } = await import('./server/announcements.mjs');
  const t = {}; await tx(async (c) => { let at = performance.now(); const lap = (k) => { t[k] = Math.round(performance.now() - at); at = performance.now(); };
    const w = await one(c, 'select * from spaces where id=$1 for update', v); lap('load'); await remind(c, w); lap('remind'); await announce(c, w); lap('announce'); }); return t;""", space)
turns = [round_() for _ in range(3)]
best = {k: min(t[k] for t in turns) for k in turns[0]}
print("     one round of the worker for that store, in ms:", best)
check("one round for it takes under a second", sum(best.values()) < 1000 and best["remind"] + best["announce"] < 600, turns)


def quickest(what):
    took = 9
    for _ in range(3):
        began = time.time()
        what()
        took = min(took, time.time() - began)
    return round(took, 2)


ok("set", kind="cart", on=True)
speeds = dict(overview=quickest(lambda: page()), announcements=quickest(lambda: page("?news=1")), one=quickest(lambda: look(n["id"])), count=quickest(lambda: news("newsCount", audience={"who": "customers", "months": 6})),
              people=quickest(lambda: page("?list=joined")), cart=quickest(lambda: keep("quick@example.com", lines=[line("Chair", 2)])), domain=quickest(lambda: dom()), connections=quickest(lambda: get(a, "/connections")))
print("     the pages of that store, in seconds:", speeds)
check("no page of it keeps anyone waiting", max(speeds.values()) < 1.5 and speeds["cart"] < .1 and speeds["domain"] < .3, speeds)
big = offers(turn()) + offers(turn())
check("and it goes out ten at a time there too", len(big) == 20 and len(set(emails(big))) == 20, len(big))

sql(f"update announcements set state='stopped',ended=now() where space='{space}'; delete from jobs where space='{space}'; delete from booking_lines where space='{space}'; delete from orders where space='{space}'; delete from customers where space='{space}'")
run("unpublish")
passed = sum(results)
print(f"\n{passed}/{len(results)} news checks passed")
sys.exit(0 if passed == len(results) else 1)
