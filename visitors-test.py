"""Who visits a store, through the running app: what is counted and what never is, the Visitors page, one website in Umami
for each store whatever fails, and customers who wait for nothing when Umami hangs or is gone. Runs through visitors-qa.sh,
once against a stand-in and, where there is one, once against a real Umami."""
import json, os, re, signal, threading, time

exec(open("publishing.py").read().split("if __name__")[0])
UMAMI, KEY, REAL = os.environ["UMAMI_URL"], os.environ["UMAMI_API_KEY"], os.environ.get("UMAMI_REAL") == "1"
PID = int(os.environ["UMAMI_PID"])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:700]), flush=True)


# ---- Umami itself, as Relay uses it
def umami(method, path, **kw):
    return requests.request(method, UMAMI + "/api" + path, headers={"Authorization": "Bearer " + KEY}, timeout=20, **kw)


stand_in = lambda **b: requests.post(UMAMI + "/__set", json=b).json()
site = lambda: sql(f"select data->>'site' from connections where space='{space}' and kind='visitors'")
state = lambda: sql(f"select state from connections where space='{space}' and kind='visitors'")
IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1"
LAPTOP = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"


def seen(event=None, days=1):
    """How many different people Umami has for the last days, or for one event."""
    q = dict(startAt=int((time.time() - days * 86400) * 1000), endAt=int((time.time() + 60) * 1000))
    if event: return umami("GET", f"/websites/{site()}/events/stats", params={**q, "event": event}).json()["data"]["visitors"]
    return umami("GET", f"/websites/{site()}/stats", params=q).json()["visitors"]


def kept(id):
    """Whether Umami has this website, and how many visits and visitors of it."""
    if not REAL:
        v = requests.get(UMAMI + "/__visits").json()
        return id in v["sites"], sum(x["site"] == id for x in v["visits"])
    row = subprocess.run(["psql", "-Xd", "umami_test", "-Atc", f"select (select count(*) from website where website_id='{id}'),(select count(*) from website_event where website_id='{id}')+(select count(*) from session where website_id='{id}')"],
                         capture_output=True, text=True, check=True).stdout.strip().split("|")
    return row[0] == "1", int(row[1])


def settle(want, what=seen, wait=6):
    """Umami hears of a visit after the visitor has the answer."""
    end = time.time() + wait
    while (v := what()) != want and time.time() < end: time.sleep(.1)
    return v


def before_now(who, days, url="/", agent=IPHONE, **more):
    """A visit some days ago, which only Umami's own address can take."""
    payload = dict(website=site(), hostname="127.0.0.1", ip=who, userAgent=agent, url=url, timestamp=int(time.time() - days * 86400), **more)
    r = requests.post(UMAMI + "/api/batch", json=[dict(type="event", payload=payload)], timeout=20).json()
    assert not r["errors"], r


# ---- The store
def visit(name="visit", ip="198.51.100.1", store=None, s=None, agent=IPHONE, headers={}, raw=None, **body):
    began = time.time()
    r = (s or requests).post(url + "/visit", data=raw if raw is not None else json.dumps(dict(store=store or prefix, name=name, **body)),
                             headers={"Origin": url, "Content-Type": "application/json", "User-Agent": agent, "X-Forwarded-For": ip, **headers}, timeout=20)
    r.took = time.time() - began
    return r


def worker(n=1, **env):
    for _ in range(n):
        r = subprocess.run(["node", "server/worker.mjs", "--once"], capture_output=True, text=True, env={**os.environ, "RELAY_RUNTIME": "1", **env})
        assert "Worker store failed" not in r.stderr, r.stderr
    return r


def until_on():
    # Twenty stores a round, and other suites may have left some.
    for _ in range(30):
        sql(f"update connections set due='-infinity' where kind='visitors' and space='{space}'")
        worker()
        if state() == "on": return True


def report(days=30, s=None):
    r = (s or a).get(url + "/visitors", params=dict(days=days))
    return r.json() if r.ok else r.status_code


def fresh_report(days=30):
    """The report is kept for a minute: another store and back is not needed, only another period or a wait."""
    end = time.time() + 75
    first = report(days)
    while time.time() < end:
        time.sleep(3)
        if (now := report(days)) != first: return now
    return first


card = lambda s=None: (s or a).get(url + "/connections").json()["cards"].get("visitors")
sql("update jobs set sent=now(),state='sent' where sent is null; delete from limits where bucket like 'visit:%'")
sql(f"update spaces set prefs=prefs||'{{\"zone\":\"America/Chicago\",\"ready\":true}}' where id='{space}'")
country = lambda v: sql(f"update spaces set config=config||jsonb_build_object('country','{v}') where id='{space}'")
plan = lambda v: sql(f"update spaces set plan='{v}' where id='{space}'")
plan("Pro"), country("United States")
today = datetime.datetime.now(datetime.timezone.utc).astimezone(__import__("zoneinfo").ZoneInfo("America/Chicago")).date()
day = lambda n: str(today + datetime.timedelta(days=n))
write(a, "settings", name="Sunny's Party", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email, accounts="Optional", registration=True, **{"day" + str(i): True for i in range(7)})
write(a, "product", name="Tent", rate=20000, stock=900, visible=True)
write(a, "product", name="Chair", rate=200, stock=9000, visible=True)
write(a, "product", name="Old stage", rate=200, stock=1, visible=False)
write(a, "trialOrder", start=day(7), end=day(8))
item = lambda n: next(p for p in get(a, "/api")["products"] if p["name"] == n)
tent, chair, stage = item("Tent"), item("Chair"), item("Old stage")

# ------------------------------------------------------------------ One website for each store
worker(3)
check("a store that is not online has no website", site() == "" and card()["state"] == "paused" and "while your store is online" in card()["line"], card())
publish(run("preflight"))
plan("Starter")
worker(3)
check("nor has one on Starter, which sees what it would get", site() == "" and card() == {"name": "Visitor stats", "state": "locked", "line": "See how many people visit your store and how many book."}, card())
check("Starter has no Visitors page", report() == 404 and not get(a, "/api")["workspace"]["visitors"], report())
plan("Growth")
os.kill(PID, signal.SIGSTOP)
for _ in range(20):
    worker()
    if site(): break
first = site()
os.kill(PID, signal.SIGCONT)
check("while Umami hangs the website waits", state() == "waiting" and card()["state"] == "waiting" and card()["line"] == "Getting ready, a minute or two.", card())
check("the page says so", report().get("waiting") == "Getting ready, a minute or two.", report())
check("visits are answered and lost", visit().status_code == 204)
check("then it is made, under the same id", until_on() and site() == first, (state(), site(), first))
worker(5)
ours = [v for v in umami("GET", "/websites", params=dict(pageSize=200)).json()["data"] if v["name"] == prefix] if REAL else [v for v in requests.get(UMAMI + "/__visits").json()["sites"].values() if v["name"] == prefix]
check("one website after five more rounds", len(ours) == 1 and ours[0]["id"] == first and ours[0]["domain"] == prefix + ".example", ours)
plan("Pro")

# ------------------------------------------------------------------ What counts
time.sleep(61)  # what Relay knows about a store, that it counts nothing for one, is kept for a minute
data = get(guest, path)
check("the store's page knows that visits count", data["visits"] == "count", data["visits"])
check("staff pages do not carry that", "visits" not in get(a, "/api") and get(a, "/api")["workspace"]["visitors"] is True)
r = visit(**{"from": "https://l.facebook.com/l.php?u=x&h=y"})
check("a visit is answered with nothing", r.status_code == 204 and r.content == b"" and r.took < 1, (r.status_code, r.took))
visit("item_viewed", item=tent["id"]), visit("cart_added"), visit("checkout_started")
visit(ip="198.51.100.2", agent=LAPTOP, utm=dict(source="Instagram"), **{"from": "https://l.instagram.com/"})
visit("item_viewed", ip="198.51.100.2", agent=LAPTOP, item=tent["id"]), visit("item_viewed", ip="198.51.100.2", agent=LAPTOP, item=chair["id"])
visit(ip="198.51.100.3"), visit("policies", ip="198.51.100.3")
visit(ip="198.51.100.3")
check("three people, one of them twice", settle(3) == 3, seen())
check("two looked at an item", settle(2, lambda: seen("item_viewed")) == 2)

outsider = new()
name2 = "visits-other-" + uuid.uuid4().hex[:6]
mail2 = name2 + "@example.com"
post(outsider, "signup", email=mail2, name="Other", slug=name2), post(outsider, "accept", key=key(mail2), password=pw)
other = get(outsider)["space"]
sql(f"insert into store_domains(space,host,proof,state) values('{space}','rent.{prefix}.example',now(),'live'),('{other}','rent.{name2}.example',now(),'live')")
for why, kw in {
    "whoever asks not to be tracked": dict(headers={"DNT": "1"}),
    "whoever has Global Privacy Control": dict(headers={"Sec-GPC": "1"}),
    "the store's own staff": dict(s=a),
    "bots": dict(agent="Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)"),
    "another website": dict(headers={"Origin": "https://evil.example"}),
    "a store's own address that is not this store's": dict(headers={"Origin": f"https://rent.{name2}.example", "Host": f"rent.{name2}.example"}),
    "an unknown name": dict(name="purchase"),
    "a hidden item": dict(name="item_viewed", item=stage["id"]),
    "a store that does not exist": dict(store="nobody-here"),
    "more than two kilobytes": dict(**{"from": "https://x.example/" + "a" * 3000}),
    "what is no JSON": dict(raw="<html>"),
    "a list": dict(raw="[1]"),
}.items():
    r = visit(ip="198.51.100.77", **kw)
    if r.status_code != 204 or r.content: check(why + " gets the same empty answer", False, r.status_code)
time.sleep(1)
check("nobody who should not be counted is", seen() == 3, seen())
visit(ip="198.51.100.4", s=outsider)
check("staff of another store count as visitors", settle(4) == 4, seen())
visit(ip="198.51.100.5", headers={"Origin": f"https://rent.{prefix}.example", "Host": f"rent.{prefix}.example"})
check("so do visits on the store's own address", settle(5) == 5, seen())
visit(ip="1.2.3.4, 198.51.100.5", headers={"Origin": f"https://rent.{prefix}.example", "Host": f"rent.{prefix}.example"})
time.sleep(.7)
check("an address that a visitor writes in front changes nothing", seen() == 5, seen())
answers = [visit(ip="198.51.100.200", name="account").status_code for _ in range(125)]
visit(ip="198.51.100.200")
check("one address can only send 120 in five minutes, with the same answer", set(answers) == {204} and int(sql("select max(hits) from limits where bucket like 'visit:%'")) == 126, sql("select max(hits) from limits where bucket like 'visit:%'"))
check("the others go on", settle(6) == 6 and visit(ip="198.51.100.6").status_code == 204 and settle(7) == 7, seen())
if not REAL:
    sent = [v["payload"] for v in requests.get(UMAMI + "/__visits").json()["visits"]]
    allowed = {"website", "hostname", "ip", "userAgent", "referrer", "url", "name"}
    check("nothing but the page, the site before, the browser and the address goes along", all(set(v) <= allowed for v in sent), [set(v) - allowed for v in sent if set(v) - allowed][:3])
    check("of the site before only its name", {v["referrer"] for v in sent} <= {"", "https://l.facebook.com/"}, {v["referrer"] for v in sent})

# ------------------------------------------------------------------ Asked first, and policies
text = lambda: requests.get(url + "/policies?store=" + prefix).text
check("Store policies has a box to object", "We count visits without cookies." in text() and "Do not count my visits on this device" in text())
country("Germany")
check("in Germany people are asked first", get(guest, path)["visits"] == "ask" and "Allow optional analytics on this device" in text() and "Do not count" not in text())
time.sleep(61)
visit(ip="198.51.100.30"), visit("policies", ip="198.51.100.30", agreed="yes")
visit(ip="198.51.100.31", agreed=True)
check("and only who agreed counts", settle(8) == 8 and not time.sleep(1) and seen() == 8, seen())
check("the card and the page say so", card()["asks"] == "law" and report(7)["asks"] == "law" and "if you allow it" in card()["notice"], card())
country("")
check("without a country as well", card()["asks"] == "unknown" and get(guest, path)["visits"] == "ask")
country("United States")
plan("Starter")
check("on Starter nothing is counted and nothing asked", get(guest, path)["visits"] is None and "Session cookies keep you signed in.</p>" in text() and "count" not in text().split("Cookies</h2>")[1].split("</main>")[0], text()[-900:])
time.sleep(61)
visit(ip="198.51.100.40")
time.sleep(1)
check("a visit then goes nowhere", seen() == 8, seen())
plan("Pro")
worker(2)
check("back on Pro it goes on with the same website", site() == first and state() == "on" and card()["line"] == "Relay counts who visits your store." or "visitors in the last 30 days." in card()["line"], card())
time.sleep(61)
visit(ip="198.51.100.40")
check("and the visits from before", settle(9) == 9, seen())
v = browse("visitors", a)
check("nine are too few for a share, and the page says so on one line", "stopped" not in v and v["figures"][2] == "Share who booked | Too few to say | From 20 visitors on" and v["broken"] == [], v)

# ------------------------------------------------------------------ The numbers
sql(f"update connections set data=data||'{{\"since\":\"2020-01-01T00:00:00Z\"}}' where space='{space}' and kind='visitors'")
for i in range(40): before_now(f"203.0.113.{i}", 3 + i % 4, agent=LAPTOP if i % 4 else IPHONE, referrer="https://www.google.com/" if i % 2 else "")
for i in range(10): before_now(f"203.0.113.{i}", 3, url=f"/item/{tent['id']}", agent=LAPTOP if i % 4 else IPHONE)
for i in range(10): before_now(f"203.0.113.{i}", 3, url="/item/999", agent=LAPTOP if i % 4 else IPHONE)
for i in range(25): before_now(f"192.0.2.{i}", 40)


def request(first=7, **kw):
    r = new().post(url + path, json=dict(op="request", lines=[dict(tent, qty=1)], start=day(first), end=day(first + 1), name="Dana Lee", email="dana-" + uuid.uuid4().hex[:8] + "@example.com", **kw))
    assert r.ok, r.text[:300]
    return r.json()["receipt"]


ids = [request() for _ in range(3)]
visit("booking_requested")
settle(1, lambda: seen("booking_requested"))
write(a, "order", c=get(a, "/api")["people"][0]["id"], lines=[dict(tent, qty=1)], start=day(7), end=day(8))
r = a.post(url + "/api", json=dict(op="order", c=get(a, "/api")["people"][0]["id"], lines=[dict(tent, qty=1)], start=day(7), end=day(8), status="Draft", workspace=space, rev=get(a, "/api")["rev"]))
assert r.ok, r.text[:300]
sql(f"update orders set record=record||'{{\"created\":\"{day(-31)}\"}}' where space='{space}' and id={ids[0]}")
check("an order made in the store is marked, one by staff is not", sql(f"select string_agg(coalesce(record->>'online','-'),',' order by id) from orders where space='{space}'") == "true,true,true,-,-", sql(f"select string_agg(coalesce(record->>'online','-'),',' order by id) from orders where space='{space}'"))
v = fresh_report(30)
check("visitors of 30 days, and of the 30 before", (v["visitors"], v["before"], v["compare"], v["since"]) == (49, 25, True, ""), v)
check("bookings are Relay's own", (v["bookings"], v["bookingsBefore"]) == (2, 1), v)
check("share who booked", v["booked"] == 1 and round(v["share"], 1) == 2, v)
check("30 days, the last one today in the store's zone", len(v["series"]) == 30 and v["to"] == v["series"][-1]["day"] == day(0) and v["from"] == day(-29), v["series"][-1])
check("the days add up", sum(x["visitors"] for x in v["series"]) >= 49 and sum(x["bookings"] for x in v["series"]) == 2 and v["series"][-1]["bookings"] == 2, v["series"])
steps = {x["label"]: x["n"] for x in v["steps"]}
check("the steps to a booking", list(steps.items()) == [("Visited", 49), ("Looked at an item", 2), ("Added something", 1), ("Started checkout", 1), ("Booked", 1)], steps)
from_ = {x["name"]: x["n"] for x in v["origins"]}
check("where they came from, each person once", from_["Google"] == 20 and from_["Facebook"] == 1 and from_["Instagram"] == 1 and from_["Directly, or from an app"] == 27, from_)
check("the most viewed items by today's name", v["items"][0] == dict(name="Tent", n=12) and dict(name="Removed item", n=10) in v["items"] and dict(name="Chair", n=1) in v["items"], v["items"])
check("devices", {x["name"] for x in v["devices"]} == {"Phone", "Computer"} and sum(x["n"] for x in v["devices"]) == 49, v["devices"])
check("a week and a quarter", len(report(7)["series"]) == 7 and len(report(90)["series"]) == 90 and report(90)["visitors"] == 74 and report("8")["days"] == 30, report(90)["visitors"])
check("the page has the store's link", v["store"].endswith("/?store=" + prefix) or v["store"] == f"https://rent.{prefix}.example/", v["store"])
check("the card says how many", card()["line"] == "49 visitors in the last 30 days.", card())
v = browse("visitors", a)
check("the page shows it on a phone, for a month and for a week", "stopped" not in v and v["problems"] == [] and v["chosen"] == "30 days" and [f.split(" | ")[:2] for f in v["figures"]] == [["Visitors", "49"], ["Online bookings", "2"], ["Share who booked", "2%"]] and v["broken"] == []
      and v["page"] == v["week"] == v["card"] == [0, []], v)
visit("quote_requested", ip="203.0.113.5", agent=LAPTOP)
settle(1, lambda: seen("quote_requested"))
sql(f"update orders set record=record||'{{\"asked\":\"{day(0)}\"}}',f_status='Draft' where space='{space}' and id={ids[1]}")
quotes = lambda v: sql(f"update spaces set data=jsonb_set(data,'{{settings,quotes}}','\"{v}\"') where id='{space}'")
quotes("Instead")
v = fresh_report(30)
check("a store that prices first counts quote requests", (v["quotes"], v["asked"], v["bookings"], v["booked"]) == ("Instead", 1, 1, 1) and v["steps"][-1] == dict(label="Asked for a quote", n=1) and "Booked" not in [x["label"] for x in v["steps"]] and v["series"][-1]["bookings"] == 1, v)
quotes("Beside")
v = fresh_report(30)
check("one that does both has both rows", [x["label"] for x in v["steps"]][-2:] == ["Booked", "Asked for a quote"], v["steps"])
sql("delete from limits")
no = request(quote=True)
write(a, "declineQuote", id=no, email=False)
v = fresh_report(30)
check("a request that the store declined was asked for, and nobody booked it", next(o for o in get(a, "/api")["orders"] if o["id"] == no)["declined"] and (v["asked"], v["bookings"]) == (2, 1), v)
quotes("Off")

# ------------------------------------------------------------------ Who sees them
staff = {}
for role in ("Manager", "Clerk", "Crew", "Viewer"):
    who = role.lower() + "-" + uuid.uuid4().hex[:8] + "@example.com"
    post(a, "invite", email=who, space=space, role=role)
    staff[role] = new()
    post(staff[role], "accept", key=key(who), password=pw)
check("only owners and managers see the page", {k: report(s=s) if isinstance(report(s=s), int) else 200 for k, s in staff.items()} == {"Manager": 200, "Clerk": 403, "Crew": 403, "Viewer": 403} and report(s=new()) == 401, {k: report(s=s) for k, s in staff.items() if k != "Manager"})
check("and only owners the card", card(staff["Manager"]) is None)
check("the menu knows it", get(staff["Manager"], "/api")["workspace"]["visitors"] is True and not get(staff["Clerk"], "/api")["workspace"].get("visitors"))

# ------------------------------------------------------------------ Umami hangs, or is gone
timed = lambda fn: (time.time(), fn(), time.time())
took = lambda fn: (lambda v: v[2] - v[0])(timed(fn))


def customers():
    """The slowest of ten customers who come, look, add and book, in seconds."""
    def one(i):
        s = new()
        return max(took(lambda: get(s, path)), *[visit(n, ip=f"198.18.{i}.1", s=s, **({"item": tent["id"]} if n == "item_viewed" else {})).took for n in ("visit", "item_viewed", "cart_added", "checkout_started")],
                   took(lambda: request()), visit("booking_requested", ip=f"198.18.{i}.1", s=s).took, took(text))
    return round(max(one(i) for i in range(10)), 3)


sql("delete from limits")
well = customers()
sql("delete from limits")
os.kill(PID, signal.SIGSTOP)
hung = customers()
crowd = [threading.Thread(target=lambda i=i: visit(ip=f"198.18.99.{i}")) for i in range(60)]
[t.start() for t in crowd]
busy = took(lambda: get(guest, path))
[t.join() for t in crowd]
check("60 visits at once while Umami hangs do not hold up the store", busy < 1.5, busy)
sql("delete from limits")
began = time.time()
v = report(7)
check("the page gives up after five seconds and says why", v.get("down") is True and time.time() - began < 7, (v, time.time() - began))
check("the Connections page does not wait", took(card) < 1.5)
nobody = str(uuid.uuid4())
sql(f"insert into stats_gone(id) values('{nobody}')")
# More new stores than a round has time for while each of them waits for an answer.
fresh = [str(uuid.uuid4()) for _ in range(4)]
for v in fresh:
    sql(f"""insert into spaces(id,slug,data,plan,state,config) values('{v}','new-{v[:8]}','{{"settings":{{"name":"New"}},"products":[],"people":[],"orders":[]}}','Pro','internal','{{"published":true}}')""")
# Until the round's last step. The process itself ends later, once the connections it gave up on
# are closed, but the worker runs on between rounds and does not wait for that.
began = time.time()
worker()
spent = float(sql("select extract(epoch from at) from heartbeat where id=1")) - began
tried = sql(f"select tries from stats_gone where id='{nobody}'")
check("a worker round is not held up by it either", 9 < spent < 13, spent)
check("a deleted store gets its turn although new ones are waiting", tried == "1", tried)
sql("delete from spaces where id in ('" + "','".join(fresh) + "')")
os.kill(PID, signal.SIGCONT)
time.sleep(3.5)
check("back again, the numbers are too", not time.sleep(11) and report(7).get("visitors", 0) > 0, report(7))
if REAL:
    before = [report(7)["visitors"]]
else:
    stand_in(mode="down")
    check("errors from Umami change nothing for a visitor", visit(ip="198.51.100.90").status_code == 204)
    stand_in(mode="ok")

# An Umami that began anew, or whose operator deleted the website.
mine = site()
assert umami("DELETE", f"/websites/{mine}").ok and kept(mine) == (False, 0)
visit(ip="198.51.100.91")
check("a website Umami no longer has is noticed at the next visit", settle("waiting", state) == "waiting", state())
check("and made again under the same id", until_on() and site() == mine and kept(mine)[0], (state(), site(), kept(mine)))
visit(ip="198.51.100.92")
check("then visits count again", settle(1) == 1, seen())

# ------------------------------------------------------------------ With 5,000 bookings
quick = lambda fn: round(min(took(fn) for _ in range(3)), 3)
sql(f"""insert into orders(space,id,customer,position,record,f_status,f_start,f_end,f_paid)
  select space,100000+n,customer,100000+n,record||jsonb_build_object('created',to_char(current_date-(n%60),'YYYY-MM-DD')),f_status,f_start,f_end,f_paid from orders,generate_series(1,5000) n where space='{space}' and id={ids[2]}""")
slow = dict(visit=quick(lambda: visit(ip="198.51.100.91")), page=round(took(lambda: report(90)), 3))
print("     seconds with 5,000 bookings:", slow, "· a customer at most", well, "s, with Umami hanging", hung, "s")
check("5,000 bookings keep nobody waiting", slow["visit"] < .3 and slow["page"] < 1, slow)
sql(f"delete from orders where space='{space}' and id>=100000")
os.kill(PID, signal.SIGKILL)
time.sleep(.5)
sql("delete from limits")
gone = customers()
print("     a customer at most", gone, "s, with Umami gone")
check("a customer who books never waits for Umami", max(hung, gone) < max(1, 2.5 * well), (well, hung, gone))

# ------------------------------------------------------------------ Leaving
sql(f"delete from payments where space='{space}'; update orders set f_status='Canceled',f_paid=0,record=record-'paid'-'status' where space='{space}'")
run("delete", confirm=prefix, password=pw)
post(outsider, "delete", "/business", space=other, confirm=name2, password=pw)
check("a deleted business leaves only the id of its website", sql(f"select count(*) from connections where space='{space}'") == "0" and sql(f"select count(*) from stats_gone where id='{first}'") == "1")
worker()
check("which waits for as long as Umami is gone", sql(f"select tries>0 and due>now() from stats_gone where id='{first}'") == "t", sql("select * from stats_gone"))
subprocess.run(os.environ["UMAMI_AGAIN"], shell=True, check=True)
sql(f"update stats_gone set due='-infinity' where id='{nobody}'")
had = kept(first)  # the stand-in forgot everything when it was stopped
sql(f"update stats_gone set due='-infinity' where id='{first}'")
worker()
check("and then goes, with its visits", sql(f"select count(*) from stats_gone where id='{first}'") == "0" and kept(first) == (False, 0) and (not REAL or had[0] and had[1] > 0), (had, kept(first)))
sql(f"insert into stats_gone(id) values('{first}') on conflict(id) do update set due='-infinity'")
worker()
check("asked once more, because the first answer was lost, it is done too", sql(f"select count(*) from stats_gone where id='{first}'") == "0")
logs = open(os.environ["RELAY_LOG"]).read()
check("a website Umami never had is done as well", sql(f"select count(*) from stats_gone where id='{nobody}'") == "0")
check("the log has no visitor and no key", not re.search(r"198\.51\.100|203\.0\.113|iPhone|" + re.escape(KEY), logs), re.findall(r".*(?:198\.51|iPhone).*", logs)[:3])
check("nor a line for every lost visit", logs.count("a visit was not counted") <= 1, logs.count("a visit was not counted"))
print(f"{sum(results)}/{len(results)} checks passed")
raise SystemExit(0 if all(results) else 1)
