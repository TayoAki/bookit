"""Photos of items and files of orders through the running app: what is taken and refused,
who may add, see, change and remove what, what customers and the crew get, photos sent with
an answer, storage of the plan, and the worker that moves old photos over and cleans up.
Runs with the core suite (verify.sh). Pictures come from files-fixtures.mjs, tying a photo
to a booking is in shared-test.mjs, and files in S3 are in files-qa.sh."""
import base64, json, shutil, sys, tempfile, uuid
from zoneinfo import ZoneInfo

exec(open("publishing.py").read().split("if __name__")[0])
results = []
folder = tempfile.mkdtemp()
subprocess.run(["node", "files-fixtures.mjs", folder], check=True)
fixture = lambda name: open(f"{folder}/{name}", "rb").read()


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:500]))


def call(s, op, where="/api", **kw):
    if s in staff and where == "/api":
        kw = {"workspace": space, "rev": get(s, "/api")["rev"], **kw}
    r = s.post(url + where, json={"op": op, **kw})
    return r.status_code, r.json()


def owner(op, **kw):
    code, body = call(a, op, **kw)
    assert code == 200, (op, code, body)
    return body


def send(s, data, store=None, extra=None, **head):
    """Sends a file, by its name in the fixtures or as bytes. `head` is what goes with it."""
    data = fixture(data) if isinstance(data, str) else data
    head = {"workspace": space, **head} if not store else head
    r = s.post(url + "/files" + (f"?store={store}" if store else ""), data=data,
               headers={"Content-Type": "application/octet-stream", **{k: str(v) for k, v in head.items()}, **(extra or {})})
    return r.status_code, r.json()


def added(s, data, **head):
    code, body = send(s, data, **head)
    assert code == 200, (head, code, body)
    return body


see = lambda s, id, small=False: s.get(url + "/files?id=" + id + ("&s=1" if small else ""))
tiny = lambda s, id: s.get(url + "/files?id=" + id + "&s=2")
sees = lambda s, id: see(s, id).status_code
files = lambda s, order: s.get(url + f"/files?order={order}")
change = lambda s, op, id, **kw: call(s, op, "/files", **{"workspace": space, "id": id, **kw})
look = lambda data: json.loads(subprocess.run(["node", "files-fixtures.mjs", "look"], input=data, capture_output=True, check=True).stdout)
count = lambda more="": int(sql(f"select count(*) from media where space='{space}' {more}"))
rev = lambda: get(a, "/api")["rev"]
order = lambda oid: next(o for o in get(a, "/api")["orders"] if o["id"] == oid)
item = lambda name: next(p for p in get(a, "/api")["products"] if p["name"] == name)
# The store's own today: a store is in New York unless its owner says otherwise.
day = lambda n: str(datetime.datetime.now(ZoneInfo("America/New_York")).date() + datetime.timedelta(days=n))
public, private = "public, max-age=604800, immutable", "private, no-store"
# What the item form sends: all of the item.
save = lambda name, **kw: call(a, "product", **{**item(name), "rate": item(name)["rate"], **kw})


asked = []


def settings(**kw):
    body = owner("settings", **{**dict(name="Photo Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email, accounts="Optional",
                                       registration=True, delivery=True, **{"day" + str(i): True for i in range(7)}), **kw})
    if asked:
        patch("{settings,questions}", asked)
    return body


def patch(path, value):
    """Puts something straight into the store's document, and counts it as nobody's change."""
    sql(f"update spaces set data=jsonb_set(core_load(id,data),'{path}',$v${json.dumps(value)}$v$) where id='{space}'")


def worker(ok=True):
    # Tidying up is once an hour; the tests cannot wait for that.
    sql("delete from heartbeat where id=4")
    env = {k: v for k, v in os.environ.items() if not k.startswith(("RESEND", "RELAY_MEDIA"))}
    p = subprocess.run(["node", "server/worker.mjs", "--once"], env={**env, "RELAY_RUNTIME": "1"}, capture_output=True, text=True, timeout=300)
    assert (p.returncode == 0) == ok, p.stderr
    return p.stderr


staff = [a]
publish(run("preflight"))
settings()
run("plan", plan="Pro")
login = {}
for role in ("Manager", "Clerk", "Crew", "Viewer"):
    post(a, "invite", email=role.lower() + email, space=space, role=role)
    s = login[role] = new()
    post(s, "accept", key=key(role.lower() + email), password=pw)
    staff.append(s)
login["Owner"] = a
manager, clerk, crew, viewer = (login[r] for r in ("Manager", "Clerk", "Crew", "Viewer"))
# Another business, and two customers of this one, each with a login and a booking.
b, bmail = new(), "b" + email
post(b, "signup", email=bmail, name="Other", slug="b" + prefix)
post(b, "accept", key=key(bmail), password=pw)
other = get(b)["space"]
pat, sam = new(), new()
for s, who in ((pat, "pat"), (sam, "sam")):
    code, body = call(s, "register", path, email=who + email, name=who.title() + " Doe", password=pw, consent="on")
    assert code == 200, body
customer = {p["email"].split("@")[0].removesuffix(email.split("@")[0]): p["id"] for p in get(a, "/api")["people"]}


def book(who, first, last, **kw):
    return owner("order", c=customer[who], start=day(first), end=day(last), lines=[{"id": item("Tripod")["id"], "qty": 1}], **kw)["orders"][0]["id"]


mine = book("pat", 10, 12, delivery=True, address="12 Oak St")
his = book("sam", 15, 16)
draft = book("pat", 20, 21, draft=True)
past = book("pat", 30, 31)
assert order(draft)["status"] == "Draft"

# ------------------------------------------------------------------ What comes out of a phone's photo
phone = added(a, "phone.jpg", purpose="item")["id"]
big, small = see(a, phone), see(a, phone, True)
check("a phone's photo comes back upright", (look(big.content)["corners"], look(small.content)["corners"]) == (["blue", "red", "white", "green"],) * 2, look(big.content))
check("without where it was taken or by which phone", fixture("phone.jpg").count(b"Apple") and not look(big.content)["told"] and not look(small.content)["told"] and b"Apple" not in big.content + small.content)
check("and small enough", max(look(big.content)[k] for k in ("width", "height")) == 1600 and max(look(small.content)[k] for k in ("width", "height")) == 800)
little = tiny(a, phone)
p = look(little.content)
check("a phone gets a smaller one, upright too and the same each time", max(p["width"], p["height"]) == 540 and p["corners"] == ["blue", "red", "white", "green"] and
      len(little.content) < len(small.content) and tiny(a, phone).content == little.content, (p, len(little.content), len(small.content)))
check("which is no file more, and not for whoever may not see the photo", sql(f"select octet_length(src)+octet_length(small)=bytes from media where id='{phone}'") == "t" and tiny(new(), phone).status_code == 404)
check("as a JPEG that a browser takes at its word", big.headers["Content-Type"] == "image/jpeg" and big.headers["X-Content-Type-Options"] == "nosniff" and
      big.headers["Content-Security-Policy"] == "sandbox; default-src 'none'" and "Content-Disposition" not in big.headers, dict(big.headers))
for name in ("photo.webp", "small.png"):
    p = look(see(a, added(a, name, purpose="item")["id"]).content)
    check(name + " works too, and is not made larger", p["format"] == "jpeg" and p["width"] == (1000 if "webp" in name else 120) and p["corners"][0] == "red", p)
logo = added(a, "logo.png")["id"]
p = look(see(a, logo).content)
check("a logo keeps its see-through background", p["format"] == "png" and p["see"] and p["width"] == 1000 and tiny(a, logo).content == see(a, logo).content, p)
check("the bytes of both copies count", int(sql(f"select bytes from media where id='{phone}'")) == len(big.content) + len(small.content))

# ------------------------------------------------------------------ What is refused
before = count()
for name, words in [("drawing.svg", "Choose a JPEG"), ("moving.gif", "Choose a JPEG"), ("page.jpg", "Choose a JPEG"), ("paper.pdf", "Choose a JPEG"),
                    ("half.jpg", "could not read"), ("huge.png", "too large"), ("over.jpg", "over 10 MB"), (b"", "Choose a file")]:
    code, body = send(a, name, purpose="item")
    check(f"{name or 'nothing'} is refused", code == (413 if name == "over.jpg" else 400) and words in body["error"], (code, body))
check("a file on an order can be a PDF, not a page", "a PDF" in send(a, "page.jpg", purpose="order", order=mine, kind="other")[1]["error"])


def pieces():
    for n in range(0, 10_000_001, 100_000):
        yield fixture("over.jpg")[n:n + 100_000]


code, body = send(a, pieces(), purpose="item")
check("one that does not say how large it is stops at 10 MB", code == 413 and "over 10 MB" in body["error"], (code, body))
for what, head, answer in [("another business open", dict(workspace=other), 409), ("no business", dict(workspace=""), 409), ("a purpose there is not", dict(purpose="page"), 400),
                           ("another site", dict(extra={"Origin": "https://example.invalid"}), 403), ("no origin", dict(extra={"Origin": ""}), 403)]:
    code, body = send(a, "phone.jpg", **{"purpose": "item", **head})
    check(f"{what}: refused", code == answer, (code, body))
check("a visitor cannot add an item's photo", send(guest, "phone.jpg", purpose="item")[0] == 401)
check("nothing was kept of any of them", count() == before, count())

# ------------------------------------------------------------------ Who may add what
may = {
    "Owner": dict(brand=200, item=200, setup=200, damage=200, certificate=200, permit=200, other=200),
    "Manager": dict(brand=403, item=200, setup=200, damage=200, certificate=200, permit=200, other=200),
    "Clerk": dict(brand=403, item=403, setup=200, damage=200, certificate=200, permit=200, other=200),
    "Crew": dict(brand=403, item=403, setup=200, damage=200, certificate=403, permit=403, other=403),
    "Viewer": dict(brand=403, item=403, setup=403, damage=403, certificate=403, permit=403, other=403),
}
kept = {}
for role, kinds in may.items():
    got = {}
    for kind in kinds:
        head = dict(purpose=kind) if kind in ("brand", "item") else dict(purpose="order", order=mine, kind=kind, shared="1")
        got[kind], body = send(login[role], "small.png", **head)
        if got[kind] == 200:
            kept[role, kind] = body
    check(f"{role}: adds what the role may", got == kinds, got)
check("the crew cannot show a file to the customer", kept["Owner", "setup"]["shared"] and "shared" not in kept["Crew", "setup"] and
      sql(f"select shared from media where id='{kept['Crew', 'setup']['id']}'") == "f")
check("a kind nobody knows is refused", send(a, "small.png", purpose="order", order=mine, kind="answer")[0] == 400 and
      send(a, "small.png", purpose="order", order=mine, kind="toString")[0] == 400)
check("so is an order that is not there", [send(a, "small.png", purpose="order", order=n, kind="setup")[0] for n in (999, 0, "x", 2**40)] == [404] * 4)
check("and another business's", send(b, "small.png", workspace=other, purpose="order", order=mine, kind="setup")[0] in (402, 404))
owner("status", id=past, status="Canceled")
check("the crew cannot reach an order that is not theirs", send(crew, "small.png", purpose="order", order=past, kind="setup")[0] == 404 and files(crew, past).status_code == 404 and
      send(crew, "small.png", purpose="order", order=draft, kind="setup")[0] == 404)
check("the office reaches every order", added(clerk, "small.png", purpose="order", order=past, kind="other")["kind"] == "other" and
      added(clerk, "small.png", purpose="order", order=draft, kind="other", shared="1")["shared"])

# ------------------------------------------------------------------ The list of an order
listed = files(a, mine)
rows = listed.json()["files"]
check("the list has the newest first", listed.headers["Cache-Control"] == "no-store" and len(rows) == 17 and [f["added"] for f in rows] == sorted((f["added"] for f in rows), reverse=True), len(rows))
check("with who added what", rows[0]["author"] == "crew" + email and not rows[0]["mine"] and rows[-1]["mine"] and set(rows[0]) == {"id", "pdf", "kind", "name", "shared", "expires", "author", "added", "mine"}, rows[0])
theirs = files(crew, mine).json()["files"]
check("the crew's has no other files, people or ticks", {f["kind"] for f in theirs} == {"setup", "damage", "certificate", "permit"} and len(theirs) == 14 and
      not any({"author", "shared"} & set(f) for f in theirs) and sum(f["mine"] for f in theirs) == 2, theirs[:2])
check("a viewer sees all of it", len(files(viewer, mine).json()["files"]) == 17)
check("nobody else does", [files(s, mine).status_code for s in (guest, pat)] == [401, 401] and files(b, mine).json() == {"files": []})
check("strange numbers find nothing", [files(a, n).status_code for n in ("x", "1.5", 2**40)] == [404] * 3)
seen = {role: get(s, "/api")["files"] for role, s in login.items()}
check("every order's page is told how many", all(seen[r][str(mine)] == 17 for r in ("Owner", "Manager", "Clerk", "Viewer")) and seen["Crew"] == {str(mine): 14}, seen)

# ------------------------------------------------------------------ Who may open what
own = {k: v["id"] for (r, k), v in kept.items() if r == "Owner"}
staffs = ("Owner", "Manager", "Clerk", "Crew", "Viewer")
check("staff open pictures of items and logos", all(see(login[r], own[k]).headers.get("Cache-Control") == private for r in staffs for k in ("brand", "item")))
got = {r: {k: sees(login[r], own[k]) for k in ("setup", "damage", "certificate", "permit", "other")} for r in staffs}
check("and files of orders, the crew all but the office's own", got == {r: dict(setup=200, damage=200, certificate=200, permit=200, other=404 if r == "Crew" else 200) for r in staffs}, got)
check("nobody else opens any of them", {sees(s, i) for s in (guest, b, sam) for i in own.values()} == {404})
check("an id that is none is not found", [guest.get(url + "/files?id=" + v).status_code for v in ("", "x", "1' or '1'='1", "00000000-0000-0000-0000-000000000000")] == [404] * 4 and
      guest.get(url + "/files").status_code == 404)

# ------------------------------------------------------------------ Changing and removing
mark = own["setup"]
code, body = change(clerk, "update", mark, kind="permit", name="  Park\npermit ", shared=False)
check("the office changes what a file is", code == 200 and (body["kind"], body["name"], body["shared"]) == ("permit", "Park permit", False), body)
check("a name can be left as it is", change(clerk, "update", mark, shared=True)[1]["name"] == "Park permit")
check("but not made a customer's answer", change(clerk, "update", mark, kind="answer")[0] == 400)
got = {r: change(login[r], "update", mark, name="x")[0] for r in ("Crew", "Viewer")}
check("the crew and viewers change nothing", got == {"Crew": 403, "Viewer": 403}, got)
check("item photos and logos are not changed here", [change(a, op, own[k])[0] for op in ("update", "remove") for k in ("item", "brand")] == [404] * 4)
check("nor anything of another business", change(b, "remove", mark, workspace=other)[0] in (402, 404) and change(a, "remove", mark, workspace=other)[0] == 409)
check("another site cannot remove one", a.post(url + "/files", json=dict(op="remove", workspace=space, id=mark), headers={"Origin": "https://example.invalid"}).status_code == 403)
check("the crew removes only what it added", change(crew, "remove", own["damage"])[0] == 404 and change(crew, "remove", kept["Crew", "damage"]["id"])[0] == 200)
check("a viewer removes nothing", change(viewer, "remove", own["damage"])[0] == 403)
check("the office removes any", change(clerk, "remove", own["damage"])[0] == 200 and sees(a, own["damage"]) == 404 and change(clerk, "remove", own["damage"])[0] == 404)
check("each is in the list of what staff did", {v["action"] for v in get(a, "/business")["audit"]} >= {f"Added a file to #{mine}", f"Changed a file of #{mine}", f"Removed a file from #{mine}"} if "audit" in get(a, "/business")
      else int(sql(f"select count(*) from audit where space='{space}' and action like '%file%#{mine}'")) >= 15)

# ------------------------------------------------------------------ PDFs
name = "Beach \"club\" café's (2026).pdf"
pdf = added(a, "paper.pdf", purpose="order", order=mine, kind="certificate", name=requests.utils.quote(name), expires=day(11), shared="1")
r = see(a, pdf["id"])
check("a PDF is kept as it is", pdf["pdf"] and r.content == fixture("paper.pdf") and r.headers["Content-Type"] == "application/pdf" and see(a, pdf["id"], True).content == r.content)
check("and is only ever saved, under its own name", r.headers["Content-Disposition"] == "attachment; filename=\"file.pdf\"; filename*=UTF-8''Beach%20%22club%22%20caf%C3%A9%27s%20%282026%29.pdf", r.headers["Content-Disposition"])
check("a strange name is only a strange name", added(a, "paper.pdf", purpose="order", order=his, kind="other", name="%E0%A4%A")["name"] == "" and
      added(a, "paper.pdf", purpose="order", order=his, kind="other", name="a%0D%0ASet-Cookie: x=1")["name"] == "a  Set-Cookie: x=1")

# ------------------------------------------------------------------ Certificates that run out
expiring = lambda s=a: get(s, "/api").get("expiring")
check("a certificate that runs out before the rental ends is listed", pdf["expires"] == day(11) and expiring() == [{"order": mine, "expires": day(11)}], expiring())
check("the crew is not told", expiring(crew) is None)
late = added(a, "paper.pdf", purpose="order", order=mine, kind="certificate", expires=day(12))
check("one that lasts settles it", expiring() == [], expiring())
change(a, "remove", late["id"])
check("and it is back without that one", len(expiring()) == 1)
check("another date settles it too", change(a, "update", pdf["id"], expires=day(400))[1]["expires"] == day(400) and expiring() == [])
change(a, "update", pdf["id"], expires=day(3))
change(a, "update", added(a, "small.png", purpose="order", order=mine, kind="certificate")["id"], name="new one")
check("so does a newer one without a date", expiring() == [], expiring())
for v in ("2026-02-30", "soon", "2026-1-1"):
    check(f"the date {v} is refused", change(a, "update", pdf["id"], expires=v)[0] == 400 and send(a, "small.png", purpose="order", order=mine, kind="certificate", expires=v)[0] == 400)
check("only a certificate has one", added(a, "small.png", purpose="order", order=his, kind="permit", expires=day(3))["expires"] is None and change(a, "update", pdf["id"], kind="permit")[1]["expires"] is None)

# ------------------------------------------------------------------ Item photos on the store page
photos = lambda *ids: [{"id": i, "alt": "Tripod " + str(n)} for n, i in enumerate(ids)]
check("an item's photo is nobody's before it is saved", sees(guest, phone) == 404)
second = own["item"]
code, body = save("Tripod", photos=photos(phone, second), photo="data:image/png;base64,AAAA")
check("an item is saved with its photos", code == 200 and item("Tripod")["photos"] == photos(phone, second) and item("Tripod")["photo"] == "", body.get("error"))
shown = next(p for p in get(guest, path)["products"] if p["name"] == "Tripod")
check("the store page gets them", shown["photos"] == photos(phone, second), shown)
r = see(guest, phone)
check("anyone opens them now, and a browser keeps them", r.ok and r.headers["Cache-Control"] == public and see(guest, phone, True).ok and sees(guest, second) == 200, dict(r.headers))
check("the crew's page has them too", next(p for p in get(crew, "/api")["products"] if p["name"] == "Tripod")["photos"] == photos(phone, second))
save("Tripod", visible=False)
check("not when the item is hidden", sees(guest, phone) == 404 and sees(viewer, phone) == 200)
save("Tripod", visible=True)
for what, off, on in [("offline", "config=jsonb_set(config,'{published}','false')", "config=jsonb_set(config,'{published}','true')"),
                      ("lapsed", "state='canceled'", "state='active'"), ("suspended", "suspended=true", "suspended=false")]:
    sql(f"update spaces set {off} where id='{space}'")
    check(f"not while the store is {what}", sees(guest, phone) == 404)
    if what == "suspended":
        got = {r: (sees(login[r], own["brand"]), sees(login[r], phone), sees(login[r], pdf["id"])) for r in ("Owner", "Manager")}
        check("a suspended store: only its logo, only for the owner", got == {"Owner": (200, 404, 404), "Manager": (404, 404, 404)}, got)
        check("and no lists", files(a, mine).status_code == 403)
    if what == "lapsed":
        check("a lapsed store: staff look", sees(clerk, pdf["id"]) == 200 and sees(clerk, phone) == 200 and files(clerk, mine).ok)
        check("but add, change and remove nothing", (send(clerk, "small.png", purpose="order", order=mine, kind="setup")[0], change(clerk, "remove", pdf["id"])[0], change(clerk, "update", pdf["id"], name="x")[0]) == (402, 402, 402))
    sql(f"update spaces set {on} where id='{space}'")
check("and again when it is back", sees(guest, phone) == 200)
settings(accounts="Browse")
check("a store for its customers only shows them after signing in", sees(guest, phone) == 404 and see(pat, phone).headers.get("Cache-Control") == private and see(crew, phone).ok)
settings()
run("site", heading="Photos", accent="#cc0999", logo=logo)
check("a new logo is not public yet", sees(guest, logo) == 404)
write(a, "trialOrder", start=day(40), end=day(41))  # catalog edits clear the rehearsal
publish(run("preflight"))
check("once it is live anyone sees it", see(guest, logo).headers.get("Cache-Control") == public)
code, body = call(a, "site", "/business", space=space, heading="Photos", accent="#cc0999", logo=pdf["id"])
check("an order's file cannot be made a logo", code == 400 and "Invalid image" in body["error"], body)

# ------------------------------------------------------------------ Saving photos with an item
foreign = sql(f"insert into media(space,mime,src,purpose) values('{other}','image/png','\\x01','item') returning id").splitlines()[0]
many = [added(a, "small.png", purpose="item")["id"] for _ in range(9)]
for what, value, words in [("nine photos", photos(*many), "8 photos"), ("the same twice", photos(phone, phone), "once"), ("the same in capitals", photos(phone, phone.upper()), "once"),
                           ("another business's", photos(foreign), "no longer here"), ("an order's file", photos(pdf["id"]), "no longer here"), ("a logo", photos(logo), "no longer here"),
                           ("no id at all", [{"alt": "x"}], "no longer here"), ("no list", "x", "Check the photos")]:
    code, body = save("Tripod", photos=value)
    check(f"{what}: refused", code in (400, 409) and words in body["error"] and item("Tripod")["photos"] == photos(phone, second), (code, body.get("error")))
code, body = save("Tripod", photos=[{"id": phone.upper(), "alt": " a" * 200, "src": "x"}, {"id": second}])
check("what is saved is an id and what it shows", item("Tripod")["photos"] == [{"id": phone, "alt": (" a" * 200).strip()[:150]}, {"id": second, "alt": ""}], item("Tripod")["photos"])
code, body = save("Tripod", photos=photos(phone, second), variants=[{"label": "Tall", "stock": 2}, {"label": "Short", "stock": 1}], currentOption="Regular")
tall = item("Tripod · Tall") if code == 200 else {}
check("every variation has the photos", code == 200 and tall["photos"] == photos(phone, second) and sees(guest, phone) == 200, body.get("error"))
old = "data:image/png;base64," + base64.b64encode(fixture("small.png")).decode()
owner("product", name="From an old page", rate=100, stock=1, visible=True, photo=old)
check("a page opened before this still saves its one photo", item("From an old page")["photo"] == old and item("From an old page")["photos"] == [])
code, body = save("Tripod · Tall", photos=[], photo=old)
check("and cannot put it over the new ones", code == 200 and item("Tripod · Tall")["photos"] == photos(phone, second) and item("Tripod · Tall")["photo"] == "", body.get("error"))
save("Tripod · Tall", photos=[])
check("all of them can go", item("Tripod · Tall")["photos"] == [] and item("Tripod · Tall")["photo"] == "")
owner("product", **{**item("From an old page"), "variants": [{"label": "B", "stock": 1}], "currentOption": "A"})
check("a variation gets the old photo too", item("From an old page · B")["photo"] == old and item("From an old page · A")["photo"] == old)
check("bad data in the old field is still refused", call(a, "product", name="Bad", rate=1, stock=1, photo="data:text/html;base64,AAAA")[0] == 400)
known = rev()
added(clerk, "small.png", purpose="order", order=his, kind="setup")
check("adding a file does not put anyone's page out of date", rev() == known and call(manager, "customer", name="Late", rev=known)[0] == 200)

# ------------------------------------------------------------------ Customers
share = added(a, "small.png", purpose="order", order=mine, kind="damage")
profile = lambda s: {o["id"]: o["files"] for o in get(s, path)["profile"]["orders"]}
check("a customer cannot open a file of their booking", sees(pat, share["id"]) == 404)
change(clerk, "update", share["id"], shared=True, name="The scratch")
r = see(pat, share["id"])
check("until it is shown to them", r.ok and r.headers["Cache-Control"] == private and see(pat, share["id"], True).ok)
check("their bookings list what they may open", {"id": share["id"], "kind": "damage", "name": "The scratch", "pdf": False} in profile(pat)[mine] and pdf["id"] in [f["id"] for f in profile(pat)[mine]] and
      not {"author", "expires", "added"} & set(profile(pat)[mine][0]), profile(pat))
# What somebody booked as a guest has a record of its own, with the same email address.
guestly = owner("order", c=-1, name="Pat Doe", email="PAT" + email, start=day(40), end=day(41), lines=[{"id": next(p["id"] for p in get(a, "/api")["products"] if p["stock"]), "qty": 1}])["orders"][0]
report = added(a, "small.png", purpose="order", order=guestly["id"], kind="damage")["id"]
change(clerk, "update", report, shared=True)
check("a login shows no bookings of an address that nobody has shown to be theirs", guestly["c"] != customer["pat"] and guestly["id"] not in profile(pat) and sees(pat, report) == 404)
proof = f"update clients set proven=%s where space='{space}' and email='pat{email}'"
sql(proof % "true")
check("once it is, the bookings they made as a guest are there, with their files", report in [f["id"] for f in profile(pat).get(guestly["id"], [])] and mine in profile(pat) and sees(pat, report) == 200, profile(pat))
check("and nobody else's", sees(sam, report) == 404 and profile(sam) == {his: []}, profile(sam))
sql(f"update customers set f_email='sam{email}' where space='{space}' and id={customer['pat']}")
check("it goes by the address they sign in with, not by one the store typed", his not in profile(pat) and mine in profile(pat) and guestly["id"] in profile(pat), profile(pat))
sql(f"update customers set f_email='pat{email}' where space='{space}' and id={customer['pat']}")
sql(proof % "false")
change(a, "remove", report)
owner("status", id=guestly["id"], status="Canceled")
hidden = sql(f"select id from media where space='{space}' and booking={draft}")
check("a draft of the store's own is not theirs yet", draft not in profile(pat) and sees(pat, hidden) == 404 and
      sql(f"select shared from media where id='{hidden}'") == "t")
check("another customer gets nothing of it", sees(sam, share["id"]) == 404 and profile(sam) == {his: []}, profile(sam))
check("nor does a visitor", sees(guest, share["id"]) == 404)
theirs = sql(f"select cid from clients where space='{space}' and email='pat{email}'")
for what, off, on in [("a login that is turned off", f"update clients set enabled=0 where space='{space}' and cid={theirs}", f"update clients set enabled=1 where space='{space}' and cid={theirs}"),
                      ("a session that ran out", f"update visitors set expires=expires-1e12 where space='{space}' and cid={theirs}", f"update visitors set expires=expires+1e12 where space='{space}' and cid={theirs}"),
                      ("a store that is offline", f"update spaces set config=jsonb_set(config,'{{published}}','false') where id='{space}'", f"update spaces set config=jsonb_set(config,'{{published}}','true') where id='{space}'")]:
    sql(off)
    check(f"{what} opens nothing", sees(pat, share["id"]) == 404)
    sql(on)
settings(accounts="Off")
check("nor does a customer when accounts are off", sees(pat, share["id"]) == 404 and sees(pat, phone) == 200)
settings()
call(pat, "signin", path, email="pat" + email, password=pw)
check("and all is well again", sees(pat, share["id"]) == 200)
r = a.get(url + f"/files?customer={customer['pat']}")
check("the owner's export of a customer names their files", r.ok and {f["order"] for f in r.json()["files"]} == {mine, draft, past} and set(r.json()["files"][0]) == {"order", "kind", "name", "added", "url"}, r.text[:300])
check("nobody else gets that list", [s.get(url + f"/files?customer={customer['pat']}").status_code for s in (manager, crew, guest)] == [403, 403, 401])

# ------------------------------------------------------------------ Photos sent with an answer
answer = lambda s=guest, data="small.png", ip=None, **kw: send(s, data, store=prefix, purpose="answer", extra={"X-Forwarded-For": ip} if ip else None, **kw)
check("a store that asks for no photo takes none", answer()[0] == 403)
asked = [{"id": "q1", "ask": "Where does it go?", "kind": "Photo", "required": True, "when": "Always", "items": [], "charge": None, "options": []}]
patch("{settings,questions}", asked)
code, body = answer(data="phone.jpg")
check("one that asks takes it, and says no more than its id", code == 200 and list(body) == ["id"], (code, body))
waiting = body["id"]
check("nobody opens it before there is a booking", {sees(s, waiting) for s in (guest, pat, a, clerk, crew)} == {404})
check("nor is it on any list", waiting not in files(a, mine).text and change(a, "remove", waiting)[0] == 404)
check("it takes pictures only", [answer(data=n)[0] for n in ("paper.pdf", "page.jpg", "half.jpg", "large.png")] == [400] * 4)
check("from the store page only", send(guest, "small.png", store=prefix, purpose="answer", extra={"Origin": "https://example.invalid"})[0] == 403)
check("a store that is not there takes none", send(guest, "small.png", store="no-" + prefix, purpose="answer")[0] == 404)
check("what a visitor claims to add is nothing else", send(guest, "small.png", store=prefix, purpose="item")[0] == 401 and send(guest, "small.png", store=prefix, purpose="brand")[0] == 401)
for what, off, on, status in [("closed", dict(open=False), {}, 403), ("for people with a login", dict(accounts="Checkout"), {}, 401), ("for its customers only", dict(accounts="Browse"), {}, 401)]:
    settings(**off)
    check(f"while the store is {what} a visitor sends none", answer()[0] == status, answer())
    if status == 401:
        check("someone signed in does", answer(pat)[0] == 200)
    settings()
sql(f"update spaces set config=jsonb_set(config,'{{published}}','false') where id='{space}'")
check("nor while it is offline", answer()[0] == 404)
sql(f"update spaces set config=jsonb_set(config,'{{published}}','true') where id='{space}'")
sql(f"delete from limits where bucket like 'photo%{space}%'")
codes = [answer(ip="203.0.113.7")[0] for _ in range(21)]
check("a visitor sends 20 in five minutes", codes == [200] * 20 + [429], codes)
check("the next visitor still can", answer(ip="203.0.113.8")[0] == 200)
sql(f"update limits set hits=60 where bucket='photos:{space}'")
code, body = answer(ip="203.0.113.9")
check("until the store has had 60", code == 429 and "Too many photos" in body["error"], (code, body))
sql(f"delete from limits where bucket like 'photo%{space}%'")
sql(f"insert into media(space,mime,src,purpose,kind) select '{space}','image/png','\\x01','answer','answer' from generate_series(1,200)")
code, body = answer()
check("and 200 may wait for a booking", code == 409 and "Book without it" in body["error"], (code, body))
sql(f"delete from media where space='{space}' and purpose='answer' and src='\\x01'")
# What claim() does with a booking (shared-test.mjs runs the real one).
sql(f"update media set booking={mine},name='Where does it go?',shared=true where id='{waiting}'")
check("with the booking it is there for the office, the crew and the customer", [sees(s, waiting) for s in (a, crew, pat, viewer, sam, guest)] == [200, 200, 200, 200, 404, 404])
row = next(f for f in files(crew, mine).json()["files"] if f["id"] == waiting)
check("under the question", (row["kind"], row["name"], row["mine"]) == ("answer", "Where does it go?", False), row)
check("the office can hide or name it, not change what it is", change(a, "update", waiting, kind="permit", name="Yard", shared=False)[1]["kind"] == "answer" and sees(pat, waiting) == 404)
check("the crew cannot remove it", change(crew, "remove", waiting)[0] == 404)

# ------------------------------------------------------------------ Sent again because the answer got lost
name = str(uuid.uuid4())
again = dict(purpose="order", order=mine, kind="damage", id=name)
rows = count()
first = added(crew, "small.png", **again)
second_ = added(crew, "small.png", **again)
check("a photo that is sent again is there once", first["id"] == name and second_ == first and count() == rows + 1, (first, second_, count() - rows))
with concurrent.futures.ThreadPoolExecutor(3) as pool:
    codes = list(pool.map(lambda _: send(crew, "phone.jpg", **{**again, "id": name[:-4] + "beef"})[0], range(3)))
check("also when it arrives three times at once", codes == [200] * 3 and count() == rows + 2, (codes, count() - rows))
check("its name opens nothing to anybody else", send(clerk, "small.png", **again)[0] >= 400 and send(crew, "small.png", **{**again, "order": his})[0] >= 400 and count() == rows + 2)
check("a name that is none is not used", added(crew, "small.png", **{**again, "id": "1' or '1'='1"})["id"] != name)

# ------------------------------------------------------------------ Limits of an order and of the plan
have = count(f"and booking={his}")
sql(f"insert into media(space,mime,src,purpose,booking,kind) select '{space}','image/png','\\x01','order',{his},'other' from generate_series(1,{39 - have})")
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    codes = sorted(pool.map(lambda _: send(a, "small.png", purpose="order", order=his, kind="setup")[0], range(4)))
check("an order holds 40 files, also when four arrive at once", codes == [200, 409, 409, 409] and count(f"and booking={his}") == 40, codes)
check("and says so", "40 files" in send(a, "small.png", purpose="order", order=his, kind="setup")[1]["error"])
last = sql(f"select id from media where space='{space}' and booking={his} and author='{email}' order by added desc limit 1")
check("the last one can still be sent again", send(a, "small.png", purpose="order", order=his, kind="setup", id=last)[0] == 200 and count(f"and booking={his}") == 40)
sql(f"delete from media where space='{space}' and src='\\x01'")
used = lambda s=a: get(s, "/business").get("used")
check("the owner sees how much is used", used() == int(sql(f"select sum(bytes) from media where space='{space}'")) and used(manager) is None, used())
large = sql(f"insert into media(space,mime,src,purpose,bytes) values('{space}','image/png','\\x01','item',2000000000) returning id").splitlines()[0]
check("the plan has room for it", send(clerk, "small.png", purpose="order", order=mine, kind="other")[0] == 200 and get(a, "/business")["plans"]["Pro"][3] == 20)
sql(f"update spaces set plan='Starter' where id='{space}'")
code, body = send(a, "small.png", purpose="item")
check("a full plan takes no more", code == 409 and body["error"] == "Photos and files fill the 1 GB of your plan. Remove some, or choose a larger plan in Business.", (code, body))
sql(f"update roles set who=who where space='{space}'")
code, body = answer()
check("a customer can still send a photo with a booking", code == 200, (code, body))
sql(f"delete from media where id='{large}'")
check("and removing something makes room", send(a, "small.png", purpose="item")[0] == 200)
sql(f"update spaces set plan='Pro' where id='{space}'")
sql(f"insert into limits values('files:'||(select id from staff where email='{'clerk' + email}'),120,now()+interval '5 minutes') on conflict(bucket) do update set hits=120")
check("one person adds 120 in five minutes", send(clerk, "small.png", purpose="order", order=mine, kind="other")[0] == 429 and send(a, "small.png", purpose="order", order=mine, kind="other")[0] == 200)

# ------------------------------------------------------------------ Old photos move over
webp = "data:image/webp;base64," + base64.b64encode(fixture("photo.webp")).decode()
jpeg = "data:image/jpeg;base64," + base64.b64encode(fixture("phone.jpg")).decode()
unreadable = "data:image/jpeg;base64," + base64.b64encode(fixture("half.jpg")).decode()
for name, photo in (("Old JPEG", jpeg), ("Old WebP", webp), ("Unreadable", unreadable), ("Blank", "")):
    owner("product", name=name, rate=100, stock=1, visible=True, photo=photo)
document = lambda: json.loads(sql(f"select core_load(id,data) from spaces where id='{space}'"))
was = document()
check("an old photo is shown as it is", next(p for p in get(guest, path)["products"] if p["name"] == "Old JPEG")["photo"] == jpeg)
worker()
now = document()
new_photos = {p["name"]: p.pop("photos", None) for p in now["products"]}
moved = ("Old JPEG", "Old WebP", "From an old page · A", "From an old page · B")
check("the worker moves old photos over", all(len(new_photos[n]) == 1 and sees(guest, new_photos[n][0]["id"]) == 200 for n in moved) and all("photo" not in p for p in now["products"] if p["name"] in moved), new_photos)
check("made as new ones are", (p := look(see(guest, new_photos["Old JPEG"][0]["id"]).content))["corners"][0] == "blue" and not p["told"] and
      sql(f"select author from media where id='{new_photos['Old JPEG'][0]['id']}'") == "Relay")
stuck = next(p for p in now["products"] if p["name"] == "Unreadable")
check("one that cannot be read stays as it is", stuck.pop("photoStuck") is True and stuck["photo"] == unreadable)
check("the store page is not told of that", "photoStuck" not in guest.get(url + path).text)
for d in (was, now):
    for p in d["products"]:
        p.pop("photos", None)
        if p["name"] in moved:
            p.pop("photo", None)
check("nothing else in the store changes, and nobody's page is out of date", was == now, [k for k in was if was[k] != now[k]])
rows = count()
worker()
check("a second time it finds nothing to do", count() == rows)
save("Unreadable", photo=old)
worker()
check("another photo for the one that could not be read moves too", len(item("Unreadable")["photos"]) == 1 and "photoStuck" not in item("Unreadable"), item("Unreadable").get("photoStuck"))

# ------------------------------------------------------------------ What nothing uses goes
again = added(a, "logo.png")["id"]
favicon = added(a, "small.png")["id"]
run("site", heading="Photos", accent="#cc0999", logo=again, icon=favicon)
home = added(a, "phone.jpg", kind="cover")["id"]
run("site", heading="Photos", accent="#cc0999", logo=again, icon=favicon, cover=home)
spare = [added(a, "small.png", purpose=p)["id"] for p in ("item", "brand")]
fresh = [added(a, "small.png", purpose=p)["id"] for p in ("item", "brand")]
left = [answer()[1]["id"] for _ in range(2)]
sql(f"update media set added=now()-interval '49 hours' where space='{space}' and id not in ('{fresh[0]}','{fresh[1]}','{left[0]}','{left[1]}')")
sql(f"update media set added=now()-interval '25 hours' where id='{left[0]}'")
save("Tripod · Regular", photos=photos(phone))
worker()
gone = lambda id: sql(f"select count(*) from media where id='{id}'") == "0"
check("photos and logos nothing uses are gone after two days", gone(spare[0]) and gone(spare[1]) and gone(many[0]))
check("not new ones, which a form may still hold", not gone(fresh[0]) and not gone(fresh[1]))
check("nor the live logo, the one of the draft, its favicon and its home screen photo", not gone(logo) and not gone(again) and not gone(favicon) and not gone(home))
check("nor a photo a variation still has", not gone(phone) and not gone(second), (gone(phone), gone(second)))
check("nor files of orders and what a customer sent for one", not gone(pdf["id"]) and not gone(waiting) and count(f"and booking={mine}") > 10)
check("a photo without a booking goes after a day", gone(left[0]) and not gone(left[1]))
save("Tripod · Short", photos=[])
sql(f"update media set added=now()-interval '49 hours' where space='{space}'")
subprocess.run(["node", "server/worker.mjs", "--once"], env={**os.environ, "RELAY_RUNTIME": "1"}, capture_output=True, timeout=300)
check("it looks once an hour", not gone(second))
worker()
check("and then finds the photo the last variation let go", gone(second) and not gone(phone))

# A large business: 2,500 items with 8 photos each. Looking through all items for each photo
# would take longer than the database lets one question take.
sql(f"""with photo as (select gen_random_uuid() id, 1000+g/8 item from generate_series(0,19999) g),
  file as (insert into media(id,space,mime,src,purpose,added) select id,'{other}','image/png','\\x01','item',now()-interval '3 days' from photo)
  insert into products(space,id,record,f_visible) select '{other}',item,jsonb_build_object('name','x','photos',jsonb_agg(jsonb_build_object('id',id,'alt',''))),true from photo group by item""")
sql(f"delete from products where space='{other}' and id=1000")
worker()
left = int(sql(f"select count(*) from media where space='{other}' and added<now()-interval '2 days'"))
check("20,000 photos of a large business are looked through in time", left == 19992, left)
sql(f"delete from products where space='{other}' and id>=1000")

# ------------------------------------------------------------------ Erasing a customer, removing an order, deleting a business
for id in (mine, his):
    owner("status", id=id, status="Canceled")
sams = count(f"and booking={his}")
code, body = call(a, "erase", id=customer["pat"])
check("erasing a customer removes the files of all their orders", code == 200 and count(f"and booking in ({mine},{draft},{past})") == 0, (code, body.get("error")))
check("and nobody else's", count(f"and booking={his}") == sams > 0)
patch("{orders}", [o for o in document()["orders"] if o["id"] != his])
check("an order that goes takes its files along", count(f"and booking={his}") == 0)
run("unpublish")
run("cancelPlan")
code, body = call(a, "delete", "/business", space=space, confirm=prefix, password=pw)
check("a business that is deleted leaves none", code == 200 and count() == 0, (code, body))
sql(f"delete from media where space='{other}'")
shutil.rmtree(folder)

print(f"\n{sum(results)}/{len(results)} photo and file checks passed")
sys.exit(0 if all(results) else 1)
