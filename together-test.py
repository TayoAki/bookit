"""One business that uses it all at once, through the running app: an item with photos, a
delivery priced by distance and left out of sales tax, two crews that each see their own
stops and those files, a file the customer may open, what is left of a person who is on the
list twice, and a request for a quote that goes through all of it. Each part has its own suite; this one is about where they meet. Runs with
the core suite (verify.sh)."""
import json, shutil, sys, tempfile
from zoneinfo import ZoneInfo

exec(open("publishing.py").read().split("if __name__")[0])
results = []
folder = tempfile.mkdtemp()
subprocess.run(["node", "files-fixtures.mjs", folder], check=True)
fixture = lambda name: open(f"{folder}/{name}", "rb").read()


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:600]))


def call(s, op, where="/api", **kw):
    if where == "/api":
        kw = {"workspace": space, "rev": get(s, "/api")["rev"], **kw}
    r = s.post(url + where, json={"op": op, **kw})
    return r.status_code, r.json()


def owner(op, **kw):
    code, body = call(a, op, **kw)
    assert code == 200, (op, code, body)
    return body


def send(s, file, **head):
    """Sends a file of the fixtures as staff do."""
    r = s.post(url + "/files", data=fixture(file),
               headers={"Content-Type": "application/octet-stream", "workspace": space, **{k: str(v) for k, v in head.items()}})
    return r.status_code, r.json()


def added(s, file, **head):
    code, body = send(s, file, **head)
    assert code == 200, (head, code, body)
    return body["id"]


def js(code, value=None):
    """Runs app code in node, as the screens do. `v` is `value`."""
    out = subprocess.run(["node", "--no-warnings", "--input-type=module", "-e",
                          "import * as lib from './app/lib.js'; import * as figures from './app/figures.js'; import * as areas from './app/areas.js'; import * as photos from './app/photos.js'; import fs from 'node:fs';"
                          f"const v = JSON.parse(fs.readFileSync(0, 'utf8')); console.log(JSON.stringify(await (async () => {{ {code} }})()))"],
                         input=json.dumps(value), capture_output=True, text=True)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


# The store's own today: a store is in New York unless its owner says otherwise.
day = lambda n: str(datetime.datetime.now(ZoneInfo("America/New_York")).date() + datetime.timedelta(days=n))
staff = lambda s=None: get(s or a, "/api")
order = lambda oid, s=None: next((o for o in staff(s)["orders"] if o["id"] == oid), None)
item = lambda name: next(p for p in staff()["products"] if p["name"] == name)
sees = lambda s, id: s.get(url + "/files?id=" + id).status_code
listed = lambda s, oid: s.get(url + f"/files?order={oid}")
total = lambda o: js("return lib.total(v)", o)

# ------------------------------------------------------------------ The business
publish(run("preflight"))
run("plan", plan="Pro")
sql(f"""update spaces set config=config||'{{"country":"United States"}}'::jsonb where id='{space}'""")
MILES = {"base": 2500, "free": 10, "each": 200, "most": 40, "minimum": 0}
owner("settings", name="All Together", email=email, open=True, minimum=1, lead=0, amount=0, deliveryFee=1500, taxRate="7.125", taxDelivery="no",
      accounts="Optional", registration=True, delivery=True, pickup="1 Depot Rd, St. Petersburg, FL 33701", startZip="33701", miles=json.dumps(MILES),
      crews=json.dumps([{"name": "Van 1", "first": True}, {"name": "Van 2"}]), **{"day" + str(i): True for i in range(7)})
s = staff()["settings"]
van1, van2 = (c["id"] for c in s["crews"])
check("one press of Save keeps the tax, the price by distance and the crews", s["tax"] == 7.125 and s["taxDelivery"] is False and s["miles"]["base"] == 2500 and len(s["crews"]) == 2, s)
cover, side = (added(a, name, purpose="item") for name in ("phone.jpg", "small.png"))
owner("product", visible=True, name="Castle", rate=18000, basis="Daily", stock=5, replace=90000, photos=[{"id": cover, "alt": "The front"}, {"id": side, "alt": ""}])
crews = {}
for tie in (van1, van2, None):
    who = f"crew{len(crews)}{email}"
    post(a, "invite", email=who, space=space, role="Crew", crew=tie)
    s = crews[tie] = new()
    post(s, "accept", key=key(who), password=pw)
one, two, any_ = crews.values()

# ------------------------------------------------------------------ A customer books it
pat, mail = new(), "pat" + email
code, body = call(pat, "register", path, email=mail, name="Pat Rivera", password=pw, consent="on")
assert code == 200, body
shop = get(pat, path)
castle = next(p for p in shop["products"] if p["name"] == "Castle")
check("the store page has the photos and the price by distance", [p["id"] for p in castle["photos"]] == [cover, side] and sees(guest, cover) == 200 and shop["settings"]["miles"]["each"] == 200, castle)
code, far = call(pat, "distance", path, zip="33602")
seen = js("return areas.deliveryQuote(v.settings, '33602', { start: v.day, end: v.day, lines: [] }, v.far)", dict(settings=shop["settings"], day=day(0), far=far["distance"]))
check("which comes to $49 for 22 miles", (far["distance"], seen["fee"]) == (22, 4900), (far, seen))
code, body = call(pat, "request", path, lines=[dict(castle, qty=1)], start=day(0), end=day(1), name="Pat Rivera", email=mail, delivery=True,
                  address="900 Kennedy Blvd, Tampa, FL 33602", zip="33602", feeSeen=4900)
check("the booking goes through at the price that was shown", code == 200 and body.get("receipt"), (code, body))
oid = body["receipt"]
o = order(oid)
check("the delivery is in the total and not in the sales tax", o["feeExempt"] is True and o["distance"]["n"] == 22 and total(o) == 18000 + 1283 + 4900, (total(o), o))
owner("status", id=oid, status="Reserved")

# ------------------------------------------------------------------ The crews and their files
check("it starts out with the crew that gets new jobs", order(oid, one) and order(oid, any_) and not order(oid, two), [bool(order(oid, v)) for v in (one, two, any_)])
job = lambda leg, crew: {"id": oid, "leg": leg, "crew": crew}
owner("assign", jobs=[job("out", van2), job("back", van2)])
check("the other crew has it now", order(oid, two) and not order(oid, one), [bool(order(oid, v)) for v in (one, two)])
check("without a word about money", not {"fee", "tax", "paid", "feeExempt", "deposit"} & set(order(oid, two)), order(oid, two))
setup = added(two, "phone.jpg", purpose="order", order=oid, kind="setup")
permit = added(a, "paper.pdf", purpose="order", order=oid, kind="permit", name="Park permit")
private = added(a, "paper.pdf", purpose="order", order=oid, kind="other", name="Notes")
check("that crew adds a photo and opens the permit", [sees(two, v) for v in (setup, permit)] == [200, 200] and staff(two)["files"] == {str(oid): 2}, staff(two)["files"])
check("not what only the office may see", sees(two, private) == 404 and private not in listed(two, oid).text)
got = [listed(one, oid).status_code, sees(one, setup), sees(one, permit), send(one, "small.png", purpose="order", order=oid, kind="setup")[0],
       call(one, "remove", "/files", workspace=space, id=setup)[0]]
check("the crew without the job reaches none of it", got == [404] * 5 and staff(one)["files"] == {}, (got, staff(one)["files"]))
check("a login without a crew reaches it as before", listed(any_, oid).ok and sees(any_, setup) == 200)
owner("assign", jobs=[job("back", van1)])
check("the crew that only collects it opens the setup photo", order(oid, one) and sees(one, setup) == 200 and listed(one, oid).ok)
check("and cannot remove what the other crew added", call(one, "remove", "/files", workspace=space, id=setup)[0] == 404 and sees(a, setup) == 200)
owner("assign", jobs=[job("out", van1)])
check("a crew that loses the job loses its files, its own photo too", not order(oid, two) and [listed(two, oid).status_code, sees(two, setup), call(two, "remove", "/files", workspace=space, id=setup)[0]] == [404] * 3)
check("the office keeps it", len(listed(a, oid).json()["files"]) == 3)

# ------------------------------------------------------------------ What the customer sees
mine = lambda: next(o for o in get(pat, path)["profile"]["orders"] if o["id"] == oid)
check("the customer sees no file yet, and nothing of the crews", mine()["files"] == [] and sees(pat, setup) == 404 and not {"crew", "turn", "distance", "checkPlace"} & set(mine()) and "Van 1" not in pat.get(url + path).text, mine())
code, body = call(a, "update", "/files", workspace=space, id=setup, shared=True)
check("until the office shows it", code == 200 and [f["id"] for f in mine()["files"]] == [setup] and sees(pat, setup) == 200 and sees(guest, setup) == 404, mine()["files"])

# ------------------------------------------------------------------ The day itself, and the count
for status in ("Out", "Returned"):
    code, body = call(one, "status", id=oid, status=status, **({"missing": [{"id": item("Castle")["id"], "qty": 1}]} if status == "Returned" else {}))
    assert code == 200, (status, code, body)
damage = added(one, "small.png", purpose="order", order=oid, kind="damage")
check("a crew counts it back with a photo of the damage", order(oid)["missing"][0]["qty"] == 1 and sees(a, damage) == 200, order(oid).get("missing"))
owner("payment", id=oid, amount=24183, method="Cash")

# ------------------------------------------------------------------ The reports, and a person who is there twice
owner("customer", name="Pat R.", email=mail.upper())
owner("customer", name="Lee Chan", email="lee@example.com")
first, second, lee = (next(p["id"] for p in staff()["people"] if p["name"] == n) for n in ("Pat Rivera", "Pat R.", "Lee Chan"))
castles = [{"id": item("Castle")["id"], "qty": 1}]


def past(c, kind, pay=0, **kw):
    """A booking that is over, with one file."""
    owner("order", c=c, start=day(0), end=day(1), lines=castles, **kw)
    id = max(o["id"] for o in staff()["orders"])
    if pay:
        owner("payment", id=id, amount=pay, method="Cash")
    for v in ("Out", "Returned"):
        owner("status", id=id, status=v)
    return id, added(a, "small.png", purpose="order", order=id, kind=kind)


again, scratch = past(second, "damage", 19283)
hers, other = past(lee, "setup", 19283)
values = js("return Object.fromEntries(figures.customerValues(v))", staff())
check("both records say what the person spent", all((values[str(c)]["bookings"], values[str(c)]["spent"]) == (2, 24183 + 19283) for c in (first, second)), [values[str(c)] for c in (first, second)])
report = js("return figures.taxReport(v, { group: 'Postal code' })", staff())
tampa = next(g for g in report["groups"] if g["name"] == "33602")
check("the sales tax report has the delivery without tax", report["lines"]["delivery"] == {"taxed": 0, "untaxed": 4900} and (tampa["taxable"], tampa["untaxed"], tampa["tax"]) == (18000, 4900, 1283), report)
books = js("""const { bookOf } = await import('./server/books.mjs'), sum = (list, of) => list.reduce((n, x) => n + of(x), 0),
    books = v.orders.map((o) => bookOf(o, { today: '9999-01-01' })).filter((b) => b?.invoice.total),
    part = (of) => sum(books, (b) => of(b.invoice) - sum(b.refunds, of));
  return { tax: part((x) => x.tax), taxable: part((x) => sum(x.lines, (l) => (l.taxed ? l.cents : 0))),
    paid: sum(books, (b) => sum(b.payments, (p) => p.cents) - sum(b.refunds, (r) => r.cents)), adds: books.every((b) => sum(b.invoice.lines, (l) => l.cents) + b.invoice.tax === b.invoice.total),
    fees: sum(books, (b) => sum(b.invoice.lines, (l) => (l.item === 'delivery' ? l.cents : 0))) }""", staff())
check("QuickBooks is sent the same tax, sales, delivery and money as the reports show", books == {"tax": report["lines"]["tax"], "taxable": report["lines"]["taxable"],
      "paid": sum(o["paid"] for o in staff()["orders"]), "adds": True, "fees": 4900}, (books, report["lines"]))
of = lambda s, *ids: s.get(url + "/files?" + "&".join(f"customer={v}" for v in ids))
r = of(a, first, second)
check("the export of a person has the files of every record of theirs", r.ok and [f["order"] for f in r.json()["files"]] == [oid] * 4 + [again], r.text[:400])
check("one record alone has only its own", [f["order"] for f in of(a, second).json()["files"]] == [again])
check("a number that is none is not found", [of(a, *v).status_code for v in ((first, "x"), (first, 2**40))] == [404, 404])
check("only the owner gets that list", [of(v, first, second).status_code for v in (one, guest)] == [403, 401])
kept = "select count(*) from media where space='%s' and purpose='order'" % space
check("there are six files", sql(kept) == "6", sql(kept))
# Texts of both records, a text to somebody else, and a number of theirs that said STOP.
numbers = ["+17275550188", "+17275550199"]
for n, (who, phone) in enumerate([(first, numbers[0]), (second, numbers[0]), (lee, numbers[1])]):
    sql(f"insert into texts(id,space,phone,customer,kind,body,state) values('{space}/{n}','{space}','{phone}',{who},'reserved','Pat Rivera, see you soon','sent')")
sql(f"insert into text_consents(space,phone,consent,wording) values('{space}','{numbers[1]}',now(),'Yes')")
owner("erase", id=first)
check("erasing the person takes the files of both records, and nobody else's", sql(kept) == "1" and sees(a, other) == 200 and [sees(a, v) for v in (setup, damage, scratch, private)] == [404] * 4, sql(kept))
check("and the texts of both, not of anybody else", sql(f"select string_agg(customer::text,',') from texts where space='{space}'") == str(lee) and sql(f"select count(*) from text_consents where space='{space}'") == "1")
check("the photos of the item stay", sees(guest, cover) == 200)
check("and the report is the same", js("return figures.taxReport(v, { group: 'Postal code' })", staff())["lines"] == report["lines"])

# ------------------------------------------------------------------ The store's own day
late = datetime.datetime.now(datetime.timezone.utc).hour < 12
zone = sql(f"select prefs->>'zone' from spaces where id='{space}'")
sql(f"update spaces set prefs=prefs||'{{\"zone\":\"Etc/GMT{'+12' if late else '-14'}\"}}' where id='{space}'")
its_day = str((datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=-12 if late else 14)).date())
r = new().post(url + path, json=dict(op="request", lines=[dict(item("Castle"), qty=1)], start=day(20), end=day(21), name="Kim Late", email="kim" + email, phone="727 555 0123", delivery=True, address="5 Elm St", zip="33701", feeSeen=2500))
made = order(r.json().get("receipt")) if r.ok else {}
check("a booking carries the store's day, not the server's, and says that it came from the store", made and made["created"] == its_day and made["online"] is True, r.text[:300] if not made else (made["created"], its_day, made.get("online")))
sql(f"update spaces set prefs=prefs||'{{\"zone\":\"{zone}\"}}' where id='{space}'")

# ------------------------------------------------------------------ A quote for a place too far to price
QUESTIONS = [{"id": "yard", "ask": "Show us the yard", "kind": "Photo", "when": "Delivery", "required": True},
             {"id": "stairs", "ask": "Are there stairs?", "kind": "Yes or no", "when": "Delivery", "charge": {"amount": 2500}}]
# One delivery went out today already.
owner("settings", name="All Together", email=email, open=True, minimum=1, lead=0, amount=0, deliveryFee=1500, taxRate="7.125", taxDelivery="no", accounts="Optional", registration=True,
      delivery=True, quotes="Beside", questions=json.dumps(QUESTIONS), limit=json.dumps({"counts": "Deliveries", "day": 2}), **{"day" + str(i): True for i in range(7)})
s = staff()["settings"]
check("saving the checkout keeps the crews and the price by distance", s["miles"]["base"] == 2500 and [c["name"] for c in s["crews"]] == ["Van 1", "Van 2"] and s["taxDelivery"] is False, s)
sam, mail = new(), "sam" + email
code, body = call(sam, "register", path, email=mail, name="Sam Hill", password=pw, consent="on")
assert code == 200, body
r = sam.post(url + "/files?store=" + prefix, data=fixture("phone.jpg"), headers={"Content-Type": "application/octet-stream", "purpose": "answer"})
yard = r.json()["id"]
form = dict(lines=[dict(next(p for p in get(sam, path)["products"] if p["name"] == "Castle"), qty=1)], start=day(0), end=day(1), name="Sam Hill", email=mail,
                  delivery=True, address="1 Ocean Dr, Miami Beach, FL 33139", zip="33139", charges=2500, answers=[{"q": "yard", "value": {"ids": [yard]}}, {"q": "stairs", "value": "Yes"}])
code, body = call(sam, "request", path, **form)
check("a booking from there is refused, and the photo is still free", code == 400 and "33139" in body["error"], (code, body))
before = js("return [figures.taxReport(v, { group: 'Postal code' }).lines, Object.fromEntries(figures.customerValues(v))]", staff())
code, body = call(sam, "request", path, quote=True, **form)
qid = body["receipt"]
o = order(qid)
check("a request for a quote goes through, with the photo and the charge", code == 200 and o["status"] == "Draft" and o["askDelivery"] and total(o) == 18000 + 2500 + js("return Math.round(v)", (18000 + 2500) * 0.07125), (code, o))
after = js("return [figures.taxReport(v, { group: 'Postal code' }).lines, Object.fromEntries(figures.customerValues(v))]", staff())
who = str(o["c"])
check("no report and no customer's value counts it yet", after[0] == before[0] and (after[1].get(who) or {"spent": 0})["spent"] == 0 and (after[1].get(who) or {"bookings": 0})["bookings"] == 0, (after[0], after[1].get(who)))
check("no crew has it, the office opens its photo and so does the customer", [order(qid, v) for v in (one, two, any_)] == [None] * 3 and [sees(v, yard) for v in (one, two, guest, a, sam)] == [404, 404, 404, 200, 200], [sees(v, yard) for v in (one, two, guest, a, sam)])
owner("order", **{**o, "extras": [], "answers": [], "fee": 25000, "feeName": "Delivery", "draft": True})
link = owner("sendQuote", id=qid)["quoteLink"].split("#")[1].split(".")
price = 18000 + 2500 + 1461 + 25000
check("priced by hand it is sent, the delivery without sales tax", order(qid)["quote"]["total"] == price, (order(qid)["quote"], price))
answer = guest.post(url + "/pay", json=dict(op="accept", slug=prefix, id=qid, key=link[1], name="Sam Hill", accepted=True, round=1, total=price))
o = order(qid)
check("the customer accepts it from the email", answer.ok and o["status"] == "Reserved" and total(o) == price, answer.text[:300])
check("then the crew that gets new jobs has it, with the photo and what was said", order(qid, one) and not order(qid, two) and [sees(one, yard), sees(two, yard)] == [200, 404] and
      {v["ask"]: v["text"] for v in order(qid, one)["answers"]} == {"Show us the yard": "1 photo", "Are there stairs?": "Yes"} and "2500" not in json.dumps(order(qid, one)), order(qid, one))
owner("assign", jobs=[{"id": qid, "leg": "out", "crew": van2}, {"id": qid, "leg": "back", "crew": van2}])
check("and the photo goes with the job to the other", [sees(one, yard), sees(two, yard)] == [404, 200])
check("the store page says the day is full and no more", get(guest, path)["limit"]["full"] == [day(0)] and "Van" not in guest.get(url + path).text and "Hill" not in guest.get(url + path).text, get(guest, path)["limit"])
lines = js("return figures.taxReport(v, { group: 'Postal code' }).lines", staff())
check("the reports have it now, stairs taxed and delivery not", lines["delivery"]["untaxed"] == before[0]["delivery"]["untaxed"] + 25000 and lines["taxable"] == before[0]["taxable"] + 20500 and lines["tax"] == before[0]["tax"] + 1461, (before[0], lines))
owner("status", id=qid, status="Canceled")
owner("erase", id=o["c"])
check("erasing the person takes the photo and the answers", sees(a, yard) == 404 and "Are there stairs?" not in json.dumps(order(qid).get("answers") or []), order(qid).get("answers"))

# ------------------------------------------------------------------ A year later: who is written to again, and who is not
# Four people of a year ago said yes to offers. One had a wedding, says an answer; one's day
# has all the jobs the store takes; one's crew still has the order on its list.
sql(f"""update spaces set plan='Pro',config=config||'{{"address":"1 Depot Rd, St. Petersburg, FL"}}',emails='{{"kinds":{{"again":{{"on":true}}}},"hours":{{"from":0,"to":24}}}}',
      data=jsonb_set(core_load(id,data),'{{settings,limit}}','{{"counts":"Bookings","back":false,"day":1,"slot":null,"minutes":60,"dates":[]}}') where id='{space}'""")
AGO = 364 - 42
for n, (name, days, more) in enumerate((("Wed", AGO, {"answers": [{"ask": "What is the occasion?", "kind": "Short text", "value": "Our wedding", "text": "Our wedding"}]}), ("Full", AGO + 1, {}), ("Yes", AGO + 2, {}), ("Paid", AGO + 3, {}))):
    owner("customer", name=name, email=f"{name.lower()}@again.example")
    c = next(p["id"] for p in staff()["people"] if p["name"] == name)
    record = json.dumps({"__payments": True, "__lines": True, "delivery": False, "note": "", "handoffs": [], "created": day(-days - 9), **more}).replace("'", "''")
    line = json.dumps({"id": item("Castle")["id"], "basis": "Daily"})
    sql(f"""insert into orders(space,id,position,record,customer,f_status,f_start,f_end,f_paid,f_tax,f_deposit,f_held,f_discount) values('{space}',{900 + n},{-900 - n},'{record}',{c},'Returned','{day(-days)}','{day(-days + 1)}',0,0,0,0,0);
      insert into booking_lines(space,booking,seq,product,record,f_qty,f_rate,f_name) values('{space}',{900 + n},1,{item("Castle")["id"]},'{line}',1,18000,'Castle');
      insert into contacts(space,email,consent,source) values('{space}','{name.lower()}@again.example',now(),'Sign-up form')""")
owner("order", c=lee, start=day(42 - 1), end=day(42), lines=castles)
offered = lambda: sql(f"select string_agg(recipient,' ' order by recipient) from jobs where space='{space}' and kind='again'")
subprocess.run(["node", "server/worker.mjs", "--once"], capture_output=True, timeout=300, env={**os.environ, "RELAY_RUNTIME": "1"})
check("nobody is written to about a wedding, or about a day that is full", offered() == "paid@again.example yes@again.example", offered())
sql(f"update jobs set state='sent',sent=now()-interval '2 days' where space='{space}' and kind='again'")
owner("order", c=next(p["id"] for p in staff()["people"] if p["name"] == "Yes"), start=day(0), end=day(1), lines=castles, delivery=True, address="1 Any St 33702", over=True)
led = next(o for o in staff()["orders"] if o.get("led"))
owner("assign", jobs=[{"id": led["id"], "leg": "out", "crew": van1}])
check("the booking that follows is the email's, which the office sees and the crew does not", led["led"]["kind"] == "again" and order(led["id"], one) and "led" not in order(led["id"], one), order(led["id"], one))
got = get(a, "/emails")["results"]["again"]
check("with its total, tax and delivery included, as everywhere else", got["booked"] == 1 and got["money"] == total(order(led["id"])), (got, total(order(led["id"]))))
sql(f"insert into carts(space,email,cart) values('{space}','paid@again.example','{{}}')")
owner("erase", id=next(p["id"] for p in staff()["people"] if p["name"] == "Paid"))
check("erasing someone erases the cart they left", sql(f"select count(*) from carts where space='{space}'") == "0")

# ------------------------------------------------------------------ The unfinished booking at the store's own address
own = f"rent.{prefix}.com"
slug = sql(f"select slug from spaces where id='{space}'")
sql(f"""update spaces set domain='{own}',emails=jsonb_set(emails,'{{kinds,cart}}','{{"on":true}}') where id='{space}';
  insert into store_domains(space,host,state,proof,live) values('{space}','{own}','live',now(),now())""")
keep = lambda origin: requests.post(url + "/list", json=dict(op="cart", slug=slug, email="left@again.example", lines=[{"id": item("Castle")["id"], "qty": 1}], start=day(90), end=day(91)), headers={"Host": own, "Origin": origin})
r = keep("https://evil.example")
check("another website cannot leave a cart there", r.status_code == 403 and sql(f"select count(*) from carts where space='{space}'") == "0", r.text)
r = keep("https://" + own)
sql(f"update carts set changed=now()-interval '4 hours' where space='{space}'")
subprocess.run(["node", "server/worker.mjs", "--once"], capture_output=True, timeout=300, env={**os.environ, "RELAY_RUNTIME": "1"})
body = sql(f"select body from jobs where space='{space}' and kind='cart' and recipient='left@again.example'")
check("the box at checkout works there, and the link in the email leads back there", r.status_code == 200 and f"https://{own}/#cart={item('Castle')['id']}x1&start={day(90)}" in body and os.environ.get("RELAY_ORIGIN", url) + "/unsubscribe" in body, (r.text, body))
# A cart from before its item was delivery only: the email goes out, and nobody books a pickup there.
owner("product", **{**item("Castle"), "deliveryOnly": True})
sql(f"delete from jobs where space='{space}' and kind='cart'")
r = keep("https://" + own)
sql(f"update carts set changed=now()-interval '4 hours' where space='{space}'")
subprocess.run(["node", "server/worker.mjs", "--once"], capture_output=True, timeout=300, env={**os.environ, "RELAY_RUNTIME": "1"})
body = sql(f"select body from jobs where space='{space}' and kind='cart' and recipient='left@again.example'")
check("a cart with something that is only delivered is written about, and its link says nothing the customer did not choose", r.status_code == 200 and f"/#cart={item('Castle')['id']}x1&start={day(90)}" in body and "delivery=" not in body, (r.text, body))
r = requests.post(url + "/api?shop&store=" + slug, json=dict(op="request", lines=[dict(item("Castle"), qty=1)], start=day(90), end=day(91), name="Left", email="left@again.example"), headers={"Host": own, "Origin": "https://" + own})
check("at the store's own address it cannot be picked up either", r.status_code == 400 and "Castle is delivery only. Choose delivery and enter an address." in r.text, r.text[:300])
owner("product", **{**item("Castle"), "deliveryOnly": False})
sql(f"update spaces set domain=null where id='{space}'; delete from store_domains where space='{space}'")

# ------------------------------------------------------------------ One way of writing it on every screen
shown = js("return [[4900, 'USD'], [4950, 'USD'], [0, 'USD'], [123400, 'EUR']].map(([v, currency]) => areas.cash({ currency }, v))")
check("a price in a message looks like the prices around it", shown == ["$49", "$49.50", "$0", "€1,234"], shown)
kinds = js("return [['setup', 'Permit.PDF'], ['damage', 'x.pdf'], ['permit', 'x.pdf'], ['setup', 'image.jpg'], ['other', 'image.jpg']].map((v) => photos.kindOf(...v))")
check("a PDF is not called a photo", kinds == ["other", "other", "permit", "setup", "other"], kinds)

# ------------------------------------------------------------------ Nothing is left of a person, or of a business, in any table
# Every table there is, also the ones this test has not heard of.
of_a_store = sql("select string_agg(c.table_name,' ' order by 1) from information_schema.columns c join information_schema.tables t using(table_schema,table_name) where table_schema='public' and column_name='space' and table_type='BASE TABLE'").split()
every = sql("select string_agg(table_name,' ' order by 1) from information_schema.tables where table_schema='public' and table_type='BASE TABLE'").split()
site, sender = str(uuid.uuid4()), "dom_" + uuid.uuid4().hex
sql(f"""insert into connections(space,kind,state,data) values('{space}','texts','on','{{"sid":"AC{'0' * 32}","number":"+17275550100","proven":true}}'),('{space}','visitors','on','{{"site":"{site}"}}')
        on conflict(space,kind) do update set state=excluded.state,data=excluded.data;
      insert into quickbooks(space,state,realm_hash) values('{space}','paused','made-up');
      update spaces set emails=emails||'{{"domain":{{"id":"{sender}","name":"mail.{prefix}.example","state":"live"}},"signup":{{"popup":true}}}}' where id='{space}'""")
owner("settings", name="All Together", email=email, open=True, minimum=1, lead=0, amount=0, deliveryFee=1500, taxRate="7.125", taxDelivery="no", accounts="Optional", registration=True,
      delivery=True, quotes="Off", questions=json.dumps([{"id": "yard", "ask": "Show us the yard", "kind": "Photo"}, {"id": "why", "ask": "What is the party for?", "kind": "Short text"}]),
      limit=json.dumps({"counts": "Off"}), miles="", **{"day" + str(i): True for i in range(7)})
vera, mail = new(), "quillfeather" + email
known = ["quillfeather", "555 0166", "5550166", "Hidden Otter Ln", "narwhal"]
traces = lambda: {t: int(n) for t in every if (n := sql(f"select count(*) from {t} x where (" + " or ".join(f"x::text ilike '%{v}%'" for v in known) + ")" + (f" and recipient<>'{email}'" if t == "jobs" else ""))) != "0"}
check("nobody has heard of her", traces() == {}, traces())
code, body = call(vera, "register", path, email=mail, name="Vera Quillfeather", password=pw, consent="on")
assert code == 200, body
picture = vera.post(url + "/files?store=" + prefix, data=fixture("phone.jpg"), headers={"Content-Type": "application/octet-stream", "purpose": "answer"}).json()["id"]
code, body = call(vera, "request", path, lines=[dict(item("Castle"), qty=1)], start=day(60), end=day(61), name="Vera Quillfeather", email=mail, phone="727 555 0166", texts=True, offers=True, note="Quillfeather again",
                  delivery=True, address="7 Hidden Otter Ln", zip="33701", answers=[{"q": "yard", "value": {"ids": [picture]}}, {"q": "why", "value": "A narwhal party"}])
assert code == 200, body
vid = body["receipt"]
r = requests.post(url + "/list", json=dict(op="cart", slug=slug, email=mail, lines=[{"id": item("Castle")["id"], "qty": 1}], start=day(90), end=day(91)), headers={"Origin": url})
sql(f"""insert into texts(id,space,phone,customer,booking,kind,body,state) values('{space}/vera','{space}','+17275550166',{order(vid)["c"]},{vid},'tomorrow','Hi Vera Quillfeather, see you tomorrow','sent');
      insert into quickbooks_bookings(space,realm_hash,booking,person,flight) values('{space}','made-up',{vid},{order(vid)["c"]},'{{"kind":"customer","who":{order(vid)["c"]},"body":{{"DisplayName":"Vera Quillfeather","PrimaryPhone":"727 555 0166"}}}}')""")
told = traces()
check("she is in all of these now", r.ok and {"carts", "clients", "contacts", "customers", "jobs", "orders", "quickbooks_bookings", "text_consents", "texts"} <= set(told), (r.text, told))
owner("status", id=vid, status="Canceled")
owner("erase", id=order(vid)["c"])
check("erasing her leaves nothing in any table", traces() == {} and sees(a, picture) == 404, traces())
sql(f"delete from payments where space='{space}'; update orders set f_status='Canceled',f_paid=0,record=record-'paid'-'status' where space='{space}'")
run("delete", confirm=slug, password=pw)
left = {t: n for t in of_a_store if (n := sql(f"select count(*) from {t} where space='{space}'")) != "0"}
check("a deleted business leaves nothing in any table", left == {} and sql(f"select count(*) from spaces where id='{space}'") == "0", left)
check("but a note of what still has to go elsewhere: its visitors and its email domain", sql(f"select count(*) from stats_gone where id='{site}'") + sql(f"select count(*) from senders_gone where id='{sender}'") == "11")
sql(f"delete from stats_gone where id='{site}'; delete from senders_gone where id='{sender}'")

shutil.rmtree(folder)
print(f"\n{sum(results)}/{len(results)} checks of everything together passed")
sys.exit(0 if all(results) else 1)
