"""The shared pieces through the running app: request limits for each visitor, what a store
page is told, erasing a customer who is on the list several times, who may open Connections,
and deleting a business while S3 works or hangs. Runs with the core suite (verify.sh);
shared-test.mjs has the parts without a page."""
import hashlib, http.server, json, re, sys, threading, time

exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:400]))


def call(s, op, where="/api", ip=None, **kw):
    if s is a and where == "/api":
        state = get(a, "/api")
        kw = {"workspace": space, "rev": state["rev"], **kw}
    r = s.post(url + where, json={"op": op, **kw}, headers={"X-Forwarded-For": ip} if ip else None)
    return r.status_code, r.json()


def settings(**kw):
    return call(a, "settings", **{**dict(name="Shared Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email, accounts="Optional",
                                         registration=True, delivery=True, question="Which surface?", **{"day" + str(i): True for i in range(7)}), **kw})


day = lambda n: str(start + datetime.timedelta(days=n))
publish(run("preflight"))
settings()

# ------------------------------------------------------------------ Limits
ip = lambda n: f"203.0.113.{n}"
opened = lambda n, shop=prefix, s=guest: call(s, "balance", "/pay", ip=n and ip(n), slug=shop, id=1, key="x")[0]
with concurrent.futures.ThreadPoolExecutor(12) as pool:
    codes = list(pool.map(lambda _: opened(1), range(251)))
check("one visitor gets 250 tries on the pay page in five minutes", codes.count(404) == 250 and codes.count(429) == 1, {c: codes.count(c) for c in set(codes)})
check("the next visitor still gets in", opened(2) == 404)
check("and so does the first one at another store", opened(1, "another-" + prefix) != 429)
check("a made-up address in front of the real one changes nothing",
      guest.post(url + "/pay", json=dict(op="balance", slug=prefix, id=1, key="x"), headers={"X-Forwarded-For": "8.8.8.8, " + ip(1)}).status_code == 429)
check("nor does a made-up cookie",
      guest.post(url + "/pay", json=dict(op="balance", slug=prefix, id=1, key="x"), headers={"X-Forwarded-For": ip(1)}, cookies={"relay": "x" * 43}).status_code == 429)
wrong = lambda n, **kw: call(new(), "login", "/team", ip=ip(n), email="nobody-" + email, password="wrong-password-1", **kw)[0]
codes = [wrong(10 + n, slug="shop" + str(n)) for n in range(13)]
check("signing in stays limited for each address, wherever the tries come from", codes == [401] * 12 + [429], codes)
codes = [call(new(), "signup", "/team", ip=ip(30 + n), email="none-" + prefix, name="", slug="shop" + str(n))[0] for n in range(13)]
check("and so does opening an account, whatever store name is typed", codes[:12].count(429) == 0 and codes[12] == 429, codes)
codes = [call(a, "signup", "/emails", space=space, popup=False, footer=False, coupon="", title="Join", text="Our news", button="Join", delay=20)[0] for _ in range(13)]
check("an owner who saves the sign-up form of the store is not counted as somebody who signs up", codes == [200] * 13, codes)
r = guest.post(url + "/pay", json=dict(op="balance", slug=prefix, id=1, key="x"), headers={"Origin": "https://example.invalid", "X-Forwarded-For": ip(3)})
check("another site's request is refused", r.status_code == 403, r.status_code)

# ------------------------------------------------------------------ What a store page is told
secret_place = "99 Depot Road"
sql(f"update spaces set data=jsonb_set(core_load(id,data),'{{settings}}',core_load(id,data)->'settings'||'{{\"start\":{{\"address\":\"{secret_place}\"}},\"crews\":[{{\"id\":\"v1\",\"name\":\"Van 1\"}}],\"limit\":{{\"counts\":\"Deliveries\",\"back\":false,\"day\":3,\"slot\":null,\"minutes\":60,\"dates\":[]}}}}') where id='{space}'")
check("the store itself has them", get(a, "/api")["settings"]["start"]["address"] == secret_place)
for accounts in ("Optional", "Browse"):
    sql(f"update spaces set data=jsonb_set(core_load(id,data),'{{settings,accounts}}','\"{accounts}\"') where id='{space}'")
    seen = guest.get(url + path)
    check(f"a visitor is not told where the store starts, its crews or its limit ({accounts})",
          seen.ok and secret_place not in seen.text and not {"start", "crews", "limit"} & set(seen.json()["settings"]) and seen.json()["settings"]["name"] == "Shared Co", seen.text)
sql(f"update spaces set data=jsonb_set(core_load(id,data),'{{settings,accounts}}','\"Optional\"') where id='{space}'")

# ------------------------------------------------------------------ Erasing a customer
item = next(p for p in get(guest, path)["products"] if p["name"] == "Tripod")
who = "pat" + email


def ask(n, mail, name="Pat Doe", phone="727 555 0101", address="12 Oak St, St. Petersburg, FL 33701"):
    code, body = call(guest, "request", path, lines=[dict(item, qty=1)], start=day(n), end=day(n + 1), name=name, email=mail, phone=phone,
                      delivery=True, address=address, answer="Grass", note="Ring 727 555 0101", accepted=True)
    assert code == 200, body
    return body["receipt"]


ids = [ask(3 * n, m) for n, m in enumerate([who, who.upper(), who])]
other = ask(20, "other" + email, "Sam Roe", "727 555 0102", "5 Elm St 33702")
# One of them also has a login, and two customers taken by phone have no email at all.
visitor = new()
code, body = call(visitor, "register", path, email=who, name="Pat Doe", password=pw, consent="on")
check("the same person can also open an account", code == 200 and visitor.get(url + path).json()["profile"]["email"] == who, (code, body.get("error")))
for name in ("No Email One", "No Email Two"):
    call(a, "customer", name=name, email="", phone="")
found = lambda: {o["id"]: o for o in get(a, "/api")["orders"]}
people = {found()[i]["c"] for i in ids}
check("a guest who booked three times is on the list three times", len(people) == 3, people)
people |= {p["id"] for p in get(a, "/api")["people"] if p["email"] == who}
check("and once more with their account", len(people) == 4, people)
for oid in ids[:2]:
    call(a, "status", id=oid, status="Canceled")
code, body = call(a, "erase", id=found()[ids[0]]["c"])
check("an open booking under any of them stops the erase", code == 409 and "open bookings" in body["error"], (code, body))
call(a, "status", id=ids[2], status="Canceled")
# An invoice that is final, one that is not, and what the owners were told about two of the orders.
for final in (True, False):
    call(a, "issue", id=ids[1], kind="Invoice")
    if final:
        call(a, "document", id=get(a, "/api")["documents"][0]["id"])
sql(f"update jobs set sent=now() where space='{space}' and subject like '%#{ids[0]}'")
told = lambda: sql(f"select string_agg(substring(subject from '#[0-9]+$'),' ' order by subject) from jobs where space='{space}' and kind is null and subject like '%New booking request%'")
check("the owners were told about every order", told() == " ".join(f"#{n}" for n in sorted([*ids, other], key=str)), told())
key_of = lambda n: f"{n:064x}"
hashed = lambda n: hashlib.sha256(key_of(n).encode()).hexdigest()
sql(f"""update spaces set data=jsonb_set(core_load(id,data),'{{orders}}',(select jsonb_agg(case when (o->>'id')::int={ids[0]}
 then o||'{{"payKeys":["{hashed(1)}"],"signKey":"{hashed(2)}","quote":{{"status":"sent","name":"Pat Doe","message":"For Pat Doe","total":2000}},"declined":{{"message":"Sorry Pat Doe","at":1}},"agreement":{{"status":"declined","round":1,"reason":"Pat Doe moved to 12 Oak St"}}}}' else o end)
 from jsonb_array_elements(core_load(id,data)->'orders') o)) where id='{space}'""")
sql(f"insert into jobs(id,space,recipient,subject,body,kind,state,customer) values('{prefix}-old','{space}','before-{who}','Your booking','Hi Pat Doe','reserved','sent',{found()[ids[0]]['c']})")
link = lambda: call(guest, "balance", "/pay", slug=prefix, id=ids[0], key=key_of(1))[0]
check("a pay link opens before the erase", link() == 200, link())
mine = next(p for p in get(a, "/api")["people"] if p["id"] == found()[ids[1]]["c"])
code, body = call(a, "erase", id=mine["id"])
check("erasing one record erases them all", code == 200 and all(p["name"].startswith("Removed customer") and not p["email"] and not p["phone"]
                                                               for p in body["people"] if p["id"] in people), (code, body.get("error")))
left = {t: sql(f"select count(*) from {t} t where space='{space}' and (t::text ilike '%{who}%' or t::text like '%Pat Doe%' or t::text like '%727 555 0101%' or t::text like '%12 Oak St%')" +
               (f" and not (kind is null and recipient='{email}')" if t == "jobs" else "") +
               (f" and customer in ({','.join(map(str, people))})" if t == "orders" else "") +
               (f" and id in ({','.join(map(str, people))})" if t == "customers" else ""))
        for t in ("jobs", "contacts", "messages", "maildetail", "clients", "membership", "customers", "orders")}
check("nothing personal is left in any table, also not what went to an earlier address", set(left.values()) == {"0"}, left)
o = found()[ids[0]]
check("the postal code stays for the sales tax report", o["zip"] == "33701" and o["address"] == "", (o.get("zip"), o["address"]))
check("a quote that was out is withdrawn, its figures stay", o["quote"] == {"status": "withdrawn", "total": 2000} and o["declined"] == {"at": 1}, (o["quote"], o["declined"]))
check("why they did not sign goes, that they did not stays", o["agreement"]["status"] == "declined" and "reason" not in o["agreement"], o["agreement"])
docs = [d for d in get(a, "/api")["documents"] if d["order"]["c"] in people]
check("a final invoice keeps what it prints and no more", len(docs) == 1 and docs[0]["final"] and docs[0]["name"] == "Pat Doe" and sum(l["qty"] * l["rate"] for l in docs[0]["order"]["lines"]) == 2000 and
      not re.search("Pat Doe|727 555 0101|12 Oak St|Grass", json.dumps(docs[0]["order"])), docs)
check("and what the owners have read about it goes", told() == " ".join(f"#{n}" for n in sorted([*ids[1:], other], key=str)), told())
check("links they were sent stop working", link() == 404 and o["payKeys"] == [] and o["signKey"] is None, link())
check("their account is gone and they are signed out", visitor.get(url + path).json()["profile"] is None and
      call(new(), "signin", path, email=who, password=pw)[0] != 200)
nameless = {p["name"]: p["id"] for p in get(a, "/api")["people"] if p["name"].startswith("No Email")}
call(a, "erase", id=nameless["No Email One"])
check("customers without an email are not one person", sorted(p["name"] for p in get(a, "/api")["people"] if p["name"].startswith("No Email")) == ["No Email Two"])
check("another customer keeps everything", found()[other]["address"] == "5 Elm St 33702" and
      any(p["email"] == "other" + email and p["name"] == "Sam Roe" for p in get(a, "/api")["people"]) and
      sql(f"select count(*) from jobs where space='{space}' and recipient='other{email}'") != "0")

# ------------------------------------------------------------------ Connections
r = a.get(url + "/connections")
check("an owner opens Connections, with card payments first and the only other card this server has", r.json()["space"] == space and list(r.json()["cards"]) == ["cards", "texts"] and r.headers["Cache-Control"] == "no-store", r.text)
check("and finds it in the menu, with nothing wrong", get(a, "/api")["workspace"].get("connections") == {"trouble": []})
check("a card that is not there is refused", call(a, "connect", "/connections", card="fax")[0] == 400)
check("without keys from Intuit there is no QuickBooks, for nobody and at no address", [f().status_code for f in (
    lambda: a.get(url + "/quickbooks"), lambda: a.post(url + "/quickbooks", json={"op": "connect", "space": space}),
    lambda: a.get(url + "/quickbooks/return?code=x&state=y", allow_redirects=False), lambda: guest.get(url + "/quickbooks"))] == [404] * 4)
check("so is another site", a.post(url + "/connections", json={"op": "x"}, headers={"Origin": "https://example.invalid"}).status_code == 403)
check("and a visitor", guest.get(url + "/connections").status_code == 401)
sql(f"update spaces set plan='Pro' where id='{space}'")
for role, code in [("Manager", 200), ("Clerk", 403), ("Crew", 403), ("Viewer", 403)]:
    post(a, "invite", email=role.lower() + email, space=space, role=role)
    s = new()
    post(s, "accept", key=key(role.lower() + email), password=pw)
    check(f"{role}: {code} on Connections, and their page is told of no crew", s.get(url + "/connections").status_code == code and
          s.get(url + "/api").ok and "crew" not in s.get(url + "/api").json()["workspace"])
post(a, "invite", email="later" + email, space=space, role="Clerk")
asks = sql(f"select subject,body from jobs where recipient='later{email}'")
lasts = sql(f"select round(extract(epoch from expires-now())/3600) from tickets where email='later{email}'")
check("an invitation says who invites to what, and waits a week", get(a, "/api")["settings"]["name"] in asks and email in asks and "Clerk" in asks and "7 days" in asks and lasts == "168", (asks, lasts))
check("the owner sees until when", [v["expires"][:4].isdigit() for v in get(a)["pending"] if v["email"] == "later" + email] == [True], get(a).get("pending"))
post(a, "cancel", space=space, email="later" + email)
sql(f"update spaces set plan='Starter' where id='{space}'")
full = call(a, "invite", "/team", space=space, email="extra" + email, role="Clerk")
sql(f"update spaces set plan='Pro' where id='{space}'")
check("a full plan says for how many people it is, and what helps", full[0] == 409 and "room for 2 people" in full[1]["error"] and "cancel an invitation" in full[1]["error"], full)
signs_in = lambda who: sql(f"select count(*) from staff where email='{who}'") == "1"
who = {v["kind"]: v for v in get(a)["team"]}["Viewer"]
post(a, "remove", space=space, who=who["who"], role="Viewer")
check("somebody taken off the team has no sign-in left", not signs_in(who["email"]) and s.get(url + "/team").status_code == 401)
post(a, "invite", email=who["email"], space=space, role="Viewer")
s = new()
post(s, "accept", key=key(who["email"]), password=pw + "2")
check("and can be asked again", get(s)["kind"] == "Viewer")

# ------------------------------------------------------------------ Deleting a business with files in S3
asked, hang = [], threading.Event()


class S3(http.server.BaseHTTPRequestHandler):
    def do_DELETE(self):
        asked.append(self.path)
        if "slow" in self.path:
            hang.wait(30)
        self.send_response(204)
        self.end_headers()

    def log_message(self, *_):
        pass


bucket = http.server.ThreadingHTTPServer(("127.0.0.1", 3222), S3)
bucket.daemon_threads = True
threading.Thread(target=bucket.serve_forever, daemon=True).start()
app = subprocess.Popen(["node_modules/.bin/next", "start", "-H", "127.0.0.1", "-p", "3221"], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                       env={**os.environ, "RELAY_RUNTIME": "1", "RELAY_MEDIA_BUCKET": "files", "RELAY_S3_ENDPOINT": "http://127.0.0.1:3222",
                            "AWS_ACCESS_KEY_ID": "x", "AWS_SECRET_ACCESS_KEY": "x", "RELAY_ADMIN": "nobody@example.com"})
try:
    for _ in range(60):
        try:
            requests.get("http://127.0.0.1:3221/health", timeout=5)
            break
        except requests.ConnectionError:
            time.sleep(0.5)
    for speed in ("quick", "slow"):
        b, mail = new(), speed + email
        post(b, "signup", email=mail, name=speed, slug=speed + prefix)
        post(b, "accept", key=key(mail), password=pw)
        shop = get(b)["space"]
        files = [f"{speed}{prefix}/{n}" for n in range(3)]
        for f in files:
            sql(f"insert into media(space,mime,object_key) values('{shop}','application/pdf','{f}')")
        own = {
            "carts": f"(space,email,cart) values('{shop}','x@example.com','{{}}')",
            "announcements": f"(space) values('{shop}')",
            "connections": f"(space,kind,secret) values('{shop}','texts','sealed')",
            "texts": f"(id,space,phone,kind,body) values('{shop}','{shop}','+15555550100','test','Test')",
            "text_consents": f"(space,phone) values('{shop}','+15555550100')",
            "store_domains": f"(space,host) values('{shop}','{speed}{prefix}.example.com')",
            "quickbooks": f"(space,state,realm_hash) values('{shop}','on','{speed}{prefix}')",
            "quickbooks_bookings": f"(space,realm_hash,booking) values('{shop}','{speed}{prefix}',1)",
        }
        for table, row in own.items():
            sql(f"insert into {table}{row}")
        # A clerk who works here only, and one who also works at the first store.
        only, two = "only-" + mail, "clerk" + email
        sql(f"update spaces set plan='Pro' where id='{shop}'")
        for clerk in (only, two):
            post(b, "invite", email=clerk, space=shop, role="Clerk")
            post(new(), "accept", key=key(clerk), password=pw)
        began = time.time()
        r = b.post("http://127.0.0.1:3221/business", json=dict(op="delete", space=shop, confirm=speed + prefix, password=pw))
        took = time.time() - began
        gone = r.ok and sql(f"select count(*) from spaces where id='{shop}'") == "0"
        trash = sorted(sql(f"select key from media_trash where key like '{speed}{prefix}/%'").splitlines())
        left = {t: n for t in own if (n := sql(f"select count(*) from {t} where space='{shop}'")) != "0"}
        check(f"nothing of it is left in the tables of the new features ({speed})", gone and not left, left)
        check("nor a sign-in of its team, but for whoever works somewhere else too", not signs_in(mail) and not signs_in(only) and signs_in(two))
        if speed == "quick":
            check("a deleted business takes its files in S3 with it", gone and took < 5 and sorted(p.split("?")[0] for p in asked) == ["/files/" + f for f in files] and trash == [], (r.text, took, asked, trash))
        else:
            check("S3 that hangs does not stop the deletion, and nobody waits longer than nine seconds", gone and 8 < took < 11, (r.text, took))
            check("its files are kept on a list to try again", trash == files, trash)
finally:
    hang.set()
    app.terminate()
    app.wait(20)
    bucket.shutdown()
sql(f"delete from media_trash where key like '%{prefix}/%'")

print(f"\n{sum(results)}/{len(results)} shared checks passed")
sys.exit(0 if all(results) else 1)
