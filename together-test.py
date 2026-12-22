"""One business that uses it all at once, through the running app: an item with photos, a
delivery priced by distance and left out of sales tax, two crews that each see their own
stops and those files, a file the customer may open, and what is left of a person who is on
the list twice. Each part has its own suite; this one is about where they meet. Runs with
the core suite (verify.sh)."""
import json, shutil, sys, tempfile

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


day = lambda n: str(datetime.date.today() + datetime.timedelta(days=n))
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
of = lambda s, *ids: s.get(url + "/files?" + "&".join(f"customer={v}" for v in ids))
r = of(a, first, second)
check("the export of a person has the files of every record of theirs", r.ok and [f["order"] for f in r.json()["files"]] == [oid] * 4 + [again], r.text[:400])
check("one record alone has only its own", [f["order"] for f in of(a, second).json()["files"]] == [again])
check("a number that is none is not found", [of(a, *v).status_code for v in ((first, "x"), (first, 2**40))] == [404, 404])
check("only the owner gets that list", [of(v, first, second).status_code for v in (one, guest)] == [403, 401])
kept = "select count(*) from media where space='%s' and purpose='order'" % space
check("there are six files", sql(kept) == "6", sql(kept))
owner("erase", id=first)
check("erasing the person takes the files of both records, and nobody else's", sql(kept) == "1" and sees(a, other) == 200 and [sees(a, v) for v in (setup, damage, scratch, private)] == [404] * 4, sql(kept))
check("the photos of the item stay", sees(guest, cover) == 200)
check("and the report is the same", js("return figures.taxReport(v, { group: 'Postal code' })", staff())["lines"] == report["lines"])

# ------------------------------------------------------------------ One way of writing it on every screen
shown = js("return [[4900, 'USD'], [4950, 'USD'], [0, 'USD'], [123400, 'EUR']].map(([v, currency]) => areas.cash({ currency }, v))")
check("a price in a message looks like the prices around it", shown == ["$49", "$49.50", "$0", "€1,234"], shown)
kinds = js("return [['setup', 'Permit.PDF'], ['damage', 'x.pdf'], ['permit', 'x.pdf'], ['setup', 'image.jpg'], ['other', 'image.jpg']].map((v) => photos.kindOf(...v))")
check("a PDF is not called a photo", kinds == ["other", "other", "permit", "setup", "other"], kinds)

shutil.rmtree(folder)
print(f"\n{sum(results)}/{len(results)} checks of everything together passed")
sys.exit(0 if all(results) else 1)
