"""A store's own address: what the owner is told while the records are not right, the proof,
the certificate, the store on its address, booking and paying there, and losing it again.
Runs through domains-qa.sh, which has the app, Caddy, DNS and Stripe stand-ins. With
"hosted" it goes on with Relay itself behind Caddy, as on a server."""
import json, os, re, sys, time, uuid

import urllib3
import urllib3.util.connection as connections
from zoneinfo import ZoneInfo

hosted = sys.argv[1:] == ["hosted"]
relay = os.environ["RELAY_ORIGIN"]
# Every https address leads to the Caddy of this test, as its DNS records would.
dial = connections.create_connection
connections.create_connection = lambda address, *more, **kw: dial(("127.0.0.1", 3256) if address[1] == 443 else address, *more, **kw)
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:500]))


# ---- DNS
zones = {
    "example.net": {"SOA": ["ns.example.net"]},
    "stores.example.net": {"A": ["203.0.113.10"]},
    "app.example.net": {"A": ["203.0.113.10"]},
}


def records(more):
    for name, known in more.items():
        zones.pop(name, None)
        if known:
            zones[name] = known
    with open(os.environ["DOMAIN_ZONES"] + ".new", "w") as f:
        json.dump(zones, f)
    os.rename(os.environ["DOMAIN_ZONES"] + ".new", os.environ["DOMAIN_ZONES"])


def visits():
    return open(os.environ["DOMAIN_VISITS"]).read().split("\n")[:-1]


def web(origin=None):
    s = requests.Session()
    # These names exist only here, so no proxy of this computer is asked.
    s.verify, s.trust_env = os.environ["NODE_EXTRA_CA_CERTS"], False
    # A certificate Caddy made for a test starts in the very second it is made, and OpenSSL's clock may
    # be a few milliseconds behind that.
    s.mount("https://", requests.adapters.HTTPAdapter(max_retries=urllib3.Retry(total=None, connect=0, read=0, other=2, backoff_factor=.1)))
    if origin:
        s.headers["Origin"] = origin
    return s


def certificate(host):
    try:
        web().get("https://" + host + "/domain-check", timeout=20)
        return True
    except requests.exceptions.SSLError:
        return False


def ask(host, **headers):
    return requests.get("http://127.0.0.1:3188/domain-ask", params={"domain": host}, headers=headers).status_code


def worker():
    """One round with the addresses of this test due. A round takes ten, so those that earlier runs left behind wait."""
    sql(f"update store_domains set due=case when space in (select id from spaces where slug like '{prefix}%') then now() else 'infinity' end")
    r = subprocess.run(["node", "server/worker.mjs", "--once"] if not hosted else
                       ["node", "-e", "import('./server/worker.mjs').then((m) => m.run()).then(() => process.exit())", "x"],
                       capture_output=True, text=True, env={**os.environ, "RELAY_RUNTIME": "1"})
    assert "store domains" not in r.stderr, r.stderr


def say(r):
    try:
        return r.status_code, r.json()
    except ValueError:
        return r.status_code, r.text


def mails(who, like):
    return int(sql(f"select count(*) from jobs where recipient='{who}' and (subject ilike '%{like}%' or body ilike '%{like}%')"))


name = lambda host: re.sub(r"\W", "", host)
if not hosted:
    exec(open("publishing.py").read().split("if __name__")[0])
    publish(run("preflight"))
    zone = "party" + prefix[4:] + ".com"
else:
    exec(open("qa_helpers.py").read().split("a=new();")[0].replace("assert url", "0 and url", 1))
    import datetime, subprocess  # noqa: E401, both from the helpers
    then = json.load(open(os.environ["DOMAIN_STATE"]))
    # Emails that other tests left waiting would go first, a round's worth at a time.
    sql("update jobs set sent=now() where sent is null")
    prefix, space, email, zone = (then[k] for k in ("prefix", "space", "email", "zone"))
    zones = then["zones"]
rent, shop, bare = "rent." + zone, "shop." + zone, zone


def card(s=None):
    r = (s or a).get(relay + "/connections")
    return r.json()["cards"].get("domain") if r.ok else r.status_code


def press(op, s=None, **kw):
    r = (s or a).post(relay + "/connections", json=dict(op=op, card="domain", space=space, **kw))
    code, body = say(r)
    return code, body.get("card") or body.get("error")


def found(v):
    return [(r["type"], r["name"], r.get("found")) for r in v["records"]]


def row(column, where=None):
    return sql(f"select {column} from store_domains where space='{where or space}'")


def due(d):
    sql(f"update limits set expires=now() where bucket like '%{d}%' or bucket like 'connections:%'")


def hosted_part():
    global a, guest
    a = web(relay)
    a.cookies.set("relay", then["relay"], domain="app.example.net")
    guest = web("https://" + rent)
    r = web().get(relay + "/")
    check("Relay's own address works through Caddy and may not be framed", r.ok and "Rental management" in r.text and r.headers.get("X-Frame-Options") == "DENY", r.headers)
    v = card()
    check("the owner still sees the address there", v["state"] == "on" and v["host"] == rent, v)
    r = guest.get("https://" + rent + "/", allow_redirects=False)
    check("the store opens on its address over https", r.ok and "<title>" + "New launch" not in r.text and "canonical" in r.text, (r.status_code, r.text[:300]))
    for where in ("/console", "/recover", "/?store=" + prefix):
        r = guest.get("https://" + rent + where, allow_redirects=False)
        if where[1] == "?":
            check("a link in Relay's form opens the store there too", r.ok, r.status_code)
        else:
            check(where + " leads to Relay's address", r.status_code == 307 and r.headers["Location"] == relay + where, (r.status_code, r.headers))
    path = "/api?shop&store=" + prefix
    d = guest.get("https://" + rent + path).json()
    item = next(p for p in d["products"] if p["name"] == "Frame tent")
    # The store's own today: a store is in New York unless its owner says otherwise.
    day = lambda n: str(datetime.datetime.now(ZoneInfo("America/New_York")).date() + datetime.timedelta(days=n))
    code, body = say(guest.post("https://" + rent + path, json=dict(op="request", lines=[dict(item, qty=1)], start=day(40), end=day(41), name="Pat", email="pat-" + prefix + "@example.com")))
    check("and takes a booking", code == 200 and body.get("receipt"), (code, body))
    # A customer's sign-in stays on the address it was made on.
    r = guest.post("https://" + rent + path, json=dict(op="signout"))
    cookie = r.headers.get("Set-Cookie", "")
    check("its cookies are secure and for that address alone", r.ok and "Secure" in cookie and "HttpOnly" in cookie and "domain" not in cookie.lower(), (r.status_code, cookie))
    code, body = say(guest.post("https://" + rent + "/team", json=dict(op="login", email=email, password=pw)))
    check("nobody can sign in to Relay there", code == 404, (code, body))

    # A record may name any address, also one inside the server's own network.
    records({"inside." + zone: {"A": ["10.0.0.5"]}, "_relay.inside." + zone: {"TXT": [space]}})
    press("remove")
    due(prefix)
    code, v = press("add", domain="inside." + zone)
    check("Relay visits no address in its own network", code == 200 and v["state"] == "waiting" and row("proof is not null") == "t" and not [x for x in visits() if x.startswith("10.")], (v, visits()))
    press("remove")
    code, v = press("add", domain=rent)
    check("the first address again", code == 200 and v["state"] == "on", v)

    # A fault at Relay itself must not look like a fault at every store.
    sql(f"update store_domains set fails=2 where space='{space}'")
    records({rent: None, "app.example.net": None})
    worker()
    check("no address is given up while Relay cannot reach its own", row("state") == "live", row("state,fails,problem"))
    records({"app.example.net": {"A": ["203.0.113.10"]}})
    worker()
    check("and it is once that works", row("state") == "broken" and sql(f"select domain is null from spaces where id='{space}'") == "t", row("state,fails,problem"))
    worker()
    sent = requests.get("http://127.0.0.1:3199/__sent").json()
    check("the owner reads about it in an email", any("address stopped working" in m["subject"] and m["to"] in (email, [email]) for m in sent), [m["subject"] for m in sent])


def local_part():
    global guest
    # ------------------------------------------------------------------ Adding a domain
    v = card()
    check("a store without a domain is offered one", v["state"] == "off" and v["bare"], v)
    before = {p: guest.get(url + p).status_code for p in ("/store?shop=" + prefix, "/?store=" + prefix, "/policies?store=" + prefix)}
    check("and its pages work as ever", set(before.values()) == {200}, before)
    d = get(a, "/business")
    check("the Storefront tab knows about the card", d["ownDomain"] and not d["domain"])
    records({zone: {"SOA": ["ns1.p.example.net"], "NS": ["ns41.domaincontrol.com"], "A": ["198.51.100.4"]}})
    for typed in ("", "party", "10.0.0.1", "me@party.com", "x.stores.example.net", "127.0.0.1"):
        code, why = press("add", domain=typed)
        check(f"refused: {typed or 'nothing'}", code == 400 and re.search("Enter an address|belongs to Relay", str(why)), (code, why))
    code, why = press("add", domain="rent.nobody-" + zone)
    check("a domain nobody has", code == 400 and "could not find this domain" in why, (code, why))
    records({"down-" + zone: "fail"})
    code, why = press("add", domain="rent.down-" + zone)
    check("a domain that cannot be looked up now", code == 503 and "Try again in a minute" in why, (code, why))

    code, v = press("add", domain=" https://" + rent.upper() + "/shop ")
    check("the records to add, and none of them there yet", code == 200 and v["state"] == "waiting" and v["host"] == rent and v["company"] == "GoDaddy"
          and found(v) == [("CNAME", "rent", False), ("TXT", "_relay.rent", False)] and [r["value"] for r in v["records"]] == ["stores.example.net", space], v)
    v = browse("domain", a)
    check("the owner reads both records on a phone, each value beside its button", "stopped" not in v and v["problems"] == [] and [r.split(" | ")[:2] for r in v["records"]] == [["CNAME record", "Not found yet"], ["TXT record", "Not found yet"]]
          and "stores.example.net | Copy" in v["records"][0] and space + " | Copy" in v["records"][1] and v["card"] == [0, []] and v["across"], v)
    check("one domain at a time", press("add", domain=shop)[0] == 409)
    code, v = press("add", domain=rent)
    check("sending the same one again, as after a lost answer, is no mistake", code == 200 and v["host"] == rent and v["state"] == "waiting" and row("count(*)") == "1", (code, v))
    check("no certificate for a domain nobody proved", ask(rent) == 404 and not certificate(rent))
    r = guest.get(url + "/", headers={"Host": rent})
    check("and nothing on that address", r.status_code == 404 and "not connected to a store yet" in r.text, (r.status_code, r.text[:200]))

    # The records come in one after the other.
    records({rent: {"CNAME": ["stores.example.net"]}})
    code, v = press("look")
    check("the CNAME record is found", found(v) == [("CNAME", "rent", True), ("TXT", "_relay.rent", False)] and v["state"] == "waiting", v)
    check("which alone still gives no certificate", ask(rent) == 404 and not visits(), visits())
    records({rent: {"A": ["203.0.113.10"], "AAAA": ["2001:db8:9::1"]}, "_relay." + rent: {"TXT": ["another", '"' + space + '"']}})
    code, v = press("look")
    check("an old AAAA record is named", v["state"] == "waiting" and v["problem"] == "There is an AAAA record that points somewhere else. Delete it."
          and found(v)[1][2] is True, v)
    check("the domain is proven by now", row("proof is not null") == "t" and ask(rent) == 200)
    records({rent: {"A": ["104.21.3.4"]}, zone: {"SOA": ["ns.p.example.net"], "NS": ["ana.ns.cloudflare.com"]}})
    code, v = press("look")
    check("Cloudflare's proxy is named", v["problem"] == "Cloudflare's proxy is on. Set this record to DNS only.", v)
    records({rent: {"CNAME": ["stores.example.net"]}})
    said = mails(email, "Your store is at " + rent)
    worker()
    v = card()
    check("the worker finds everything right and the store goes live", v["state"] == "on" and v["line"] == "Your store is at https://" + rent and not v["records"], v)
    check("the owner is told once", said == 0 and mails(email, "Your store is at " + rent) == 1)
    check("links use it from now on", sql(f"select domain from spaces where id='{space}'") == rent)
    worker()
    check("the next good look tells nobody", mails(email, "Your store is at " + rent) == 1 and row("due>now()+interval '23 hours'") == "t")

    # ------------------------------------------------------------------ Who may ask and see
    check("Caddy gets a yes for it and a no for others", (ask(rent), ask(rent.upper()), ask(shop), ask(""), ask("%")) == (200, 200, 404, 404, 404))
    check("a visitor gets no answer", ask(rent, **{"X-Forwarded-For": "8.8.8.8"}) == 404 and ask(rent, **{"X-Forwarded-For": "127.0.0.1, 8.8.8.8"}) == 404)
    for role, status in (("Manager", 200), ("Clerk", 403), ("Crew", 403), ("Viewer", 403)):
        sql(f"update roles set kind='{role}' where space='{space}'")
        code = a.get(url + "/connections").status_code
        seen = card() if code == 200 else None
        check(f"a {role} sees no domain card and cannot remove the domain", code == status and seen is None and press("remove")[0] == 403 and get(a, "/business").get("ownDomain") in (False, None))
    sql(f"update roles set kind='Owner' where space='{space}'")

    # ------------------------------------------------------------------ The store on its address
    site = web("https://" + rent)
    at = lambda p, **kw: site.get("https://" + rent + p, allow_redirects=False, **kw)
    r = at("/")
    check("its front page is the store, without a frame", r.ok and "<iframe" not in r.text and "X-Frame-Options" not in r.headers
          and f'<link rel="canonical" href="https://{rent}/"' in r.text, (r.status_code, r.headers, r.text[:400]))
    check("on Relay's address the shared page names the new one", f'<link rel="canonical" href="https://{rent}/"' in guest.get(url + "/store?shop=" + prefix).text)
    r = at("/store/manifest")
    kept = r.json() if r.ok else {}
    check("a phone keeps it on its home screen as this address", kept.get("start_url") == kept.get("id") == kept.get("scope") == "/" and '<link rel="manifest" href="/store/manifest"' in at("/").text
          and all(v["src"].startswith("/store/icon?size=") and at(v["src"]).headers["Content-Type"] == "image/png" for v in kept["icons"]), (r.status_code, r.text[:500]))
    check("whatever other store the address names", at("/store/manifest?shop=somebody-else").json() == kept)
    r = at("/policies")
    check("the policies page leads back to it", r.ok and re.search(r'<a [^>]*href="/"', r.text), r.text[:300])
    for p in ("/console", "/console?x=1", "/recover", "/business", "/connections", "/quickbooks", "/quickbooks/return?code=x&state=y", "/emails", "/contract", "/recovery", "//evil.example/x"):
        r = at(p)
        check(f"{p} is Relay's business", r.status_code == 307 and r.headers["Location"] == url + p or r.status_code == 308 and r.headers["Location"].startswith("/evil"), (r.status_code, dict(r.headers)))
    for p in ("/team", "/business", "/connections", "/quickbooks", "/emails", "/console"):
        r = site.post("https://" + rent + p, json=dict(op="login", email=email, password=pw))
        check(f"nothing can be sent to {p}", r.status_code in (404, 405), (r.status_code, r.text[:100]))
    page = at("/").text
    files = re.findall(r'src="(/_next/[^"]+\.js)"', page)
    check("its scripts and fonts load", files and at(files[0]).ok and at("/urbanist.ttf").ok, files[:3])
    check("the balance and unsubscribe pages open", at("/balance").ok and at("/unsubscribe").ok and at("/health").status_code in (200, 503))
    # Next also has each page as data. The staff pages hold nothing by themselves, but they have no place here either.
    leaks = [p for p in ("/console.rsc", "/index.rsc", "/console.txt", "/console.html") if at(p).status_code == 200]
    check("no staff page in another form", leaks == [], leaks)

    guestpath = "https://" + rent + path
    item = next(p for p in site.get(guestpath).json()["products"] if p["name"] == "Frame tent")
    booking = lambda n: dict(op="request", lines=[dict(item, qty=1)], start=str(start + datetime.timedelta(days=n)), end=str(start + datetime.timedelta(days=n + 1)),
                             name="Pat Doe", email="pat-" + prefix + "@example.com")
    code, body = say(site.post(guestpath, json=booking(3)))
    check("a customer books there", code == 200 and body["receipt"] and body.get("card"), (code, body))
    handle = body.get("card")
    # What the store page asks for by itself: the photos of items, a delivery's distance, and room for a customer's photo.
    picture = subprocess.run(["node", "-e", "require('sharp')({ create: { width: 90, height: 60, channels: 3, background: 'red' } }).png().toBuffer().then((b) => process.stdout.write(b))"],
                             capture_output=True, check=True).stdout
    sent = lambda s, base, **head: say(s.post(base + "/files?store=" + prefix, data=picture, headers={"Content-Type": "application/octet-stream", **head}))
    code, body = sent(a, url, workspace=space, purpose="item")
    assert code == 200, body
    photo = body["id"]
    tent = next(p for p in get(a, "/api")["products"] if p["name"] == "Frame tent")
    post(a, "product", "/api", workspace=space, rev=get(a, "/api")["rev"], **{k: v for k, v in tent.items() if k not in ("photo", "photos")}, photos=[{"id": photo, "alt": "The front"}])
    r = at("/files?id=" + photo + "&s=1")
    check("the photos of its items open there", r.ok and r.headers["Content-Type"] == "image/jpeg" and "public" in r.headers["Cache-Control"], (r.status_code, dict(r.headers)))
    code, body = say(site.post(guestpath, json=dict(op="distance", zip="33602")))
    check("so does the question how far a delivery is", code in (200, 400) and "Origin" not in str(body), (code, body))
    code, body = sent(site, "https://" + rent, purpose="answer")
    check("a photo from a customer gets there, and hears that this store asks for none", code == 403 and "photo" in body["error"].lower(), (code, body))
    code, other = sent(web("https://evil.example"), "https://" + rent, purpose="answer")
    check("one from another website gets no further than the door", code == 403 and other != body, (code, other))
    r = at("/files?order=1")
    check("and a visitor there gets no list of an order's files", r.status_code == 401, (r.status_code, r.text[:200]))
    for who, s in (("another website", web("https://evil.example")), ("the same name without https", web("http://" + rent)), ("no origin at all", web()), ("its www name, which was never proven", web("https://www." + rent))):
        check(f"a booking sent by {who} is refused", s.post(guestpath, json=booking(5)).status_code == 403)
    check("the store's origin counts on its own address only", web("https://" + rent).post(url + path, json=booking(5)).status_code == 403
          and requests.post(url + path, json=booking(5), headers={"Origin": "https://" + shop, "Host": shop}).status_code == 403)
    staff = web("https://" + rent)
    staff.cookies.set("relay", a.cookies["relay"], domain=rent)
    r = staff.post("https://" + rent + "/api", json=dict(op="product", workspace=space, rev=get(a, "/api")["rev"], name="Sneaky", rate=1, stock=1))
    check("staff work is refused there, even for someone signed in", r.status_code == 403 and "Sneaky" not in sql(f"select core_load(id,data) from spaces where id='{space}'"), (r.status_code, r.text))
    # Paying: Stripe leads back to where the customer is.
    code, body = say(site.post("https://" + rent + "/pay", json=dict(op="online", **handle)))
    seen = lambda: [requests.compat.unquote_plus(b) for m, p, b in requests.get("http://127.0.0.1:3190/__seen").json() if p == "/v1/checkout/sessions"]
    check("paying leads back to the store's address", code == 200 and body.get("url") and f"success_url=https://{rent}/?store={prefix}&card=received" in seen()[-1]
          and f"cancel_url=https://{rent}/?store={prefix}&card=canceled" in seen()[-1], (code, body, seen()[-1:]))
    r = at(f"/?store={prefix}&card=received")
    check("and that page is the store", r.ok and "<iframe" not in r.text)
    code, body = say(guest.post(url + path, json=booking(6)))
    code, body = say(guest.post(url + "/pay", json=dict(op="online", **body["card"])))
    check("paying on Relay's address leads back there", code == 200 and f"success_url={url}/?store={prefix}&card=received" in seen()[-1], (code, body, seen()[-1:]))

    # ------------------------------------------------------------------ Links in emails
    sql(f"""update spaces set emails=emails||'{{"signup":{{"footer":true}},"kinds":{{"welcome":{{"on":true}}}}}}',config=config||'{{"address":"1 Main St","country":"United States"}}' where id='{space}'""")
    joined = lambda n, s, base: (s.post(base + "/list", json=dict(op="signup", slug=prefix, email=f"join{n}-{prefix}@example.com", name="Pat", source="Sign-up form")).status_code,
                                 sql(f"select body||coalesce(html,'') from jobs where recipient='join{n}-{prefix}@example.com'"))
    code, body = joined(1, site, "https://" + rent)
    check("an email leads to the store's address", code == 200 and f"https://{rent}/" in body and "/?store=" not in body, (code, body[:400]))
    check("and what holds a key stays on Relay's", url + "/unsubscribe?k=" in body, body[-400:])

    # ------------------------------------------------------------------ Trouble
    records({rent: {"A": ["198.51.100.4"]}})
    due(prefix)
    worker()
    said = [press("look")[0] for _ in range(4)]
    check("pressing the button does not use up the bad looks", said == [200] * 4 and row("state||' '||fails") == "live 1" and mails(email, "address stopped working") == 0, row("state,fails"))
    r = a.post(relay + "/connections", json=dict(op="look", card="domain", space=space)).json()
    check("but says what it saw", r["message"] == f"We could not open {rent} just now. We look again in 15 minutes.", r["message"])
    due(prefix)
    sql(f"update store_domains set fails=0 where space='{space}'")
    for n in (1, 2):
        worker()
        check(f"bad look {n} is forgiven", card()["state"] == "on" and row("fails") == str(n) and row("due<now()+interval '16 minutes'") == "t", row("state,fails,due"))
    worker()
    v = card()
    check("the third is not", v["state"] == "problem" and v["line"] == f"{rent} points somewhere else. Change its record to the one shown here. Your store still works at {url}/?store={prefix}"
          and found(v)[0] == ("CNAME", "rent", "198.51.100.4"), v)
    check("the email says where to look", mails(email, "Change its record to the one shown in Connections.") == 1)
    check("the owner is told, and the menu shows it", mails(email, "address stopped working") == 1 and get(a, "/api")["workspace"]["connections"]["trouble"] == ["Your store's address"])
    code, body = joined(2, guest, url)
    check("emails lead to Relay's address again", code == 200 and f"{url}/?store={prefix}" in body and rent not in body, body[:300])
    worker()
    check("one email is enough", mails(email, "address stopped working") == 1)
    records({rent: {"CNAME": ["stores.example.net"]}})
    worker()
    check("it comes back by itself", card()["state"] == "on" and get(a, "/api")["workspace"]["connections"]["trouble"] == [] and sql(f"select domain from spaces where id='{space}'") == rent)

    # ------------------------------------------------------------------ Plans, and a store that is closed
    sql(f"update spaces set plan='Starter',state='active' where id='{space}'")
    r = at("/")
    check("a phone finds nothing more on it", at("/store/manifest").status_code == at("/store/icon?size=180").status_code == 404)
    check("on Starter visitors go to Relay's address", r.status_code == 307 and r.headers["Location"] == f"{url}/?store={prefix}", (r.status_code, r.headers.get("Location")))
    v = card()
    check("the card says so", v["state"] == "paused" and "while you are on Starter" in v["line"] and not v.get("records"), v)
    check("the certificate is kept", ask(rent) == 200)
    sql(f"update store_domains set state='broken',problem='It broke.' where space='{space}'")
    v = card()
    check("trouble is still shown on Starter", v["state"] == "problem" and v["line"].startswith("It broke.") and v["records"], v)
    press("remove")
    v = card()
    check("a Starter store without one is told what it takes", v["state"] == "locked", v)
    check("and cannot add one", press("add", domain=rent)[0] == 402)
    sql(f"update spaces set plan='Growth',state='trialing',trial=now()-interval '1 day' where id='{space}'")
    code, why = press("add", domain=rent)
    check("nor can one whose trial is over, which is told that", code == 402 and why == "Subscription expired. Open Business to restore access.", (code, why))
    sql(f"update spaces set state='active' where id='{space}'")
    check("removed: no certificate, no store, no link", ask(rent) == 404 and at("/").status_code == 404 and row("count(*)") == "0" and sql(f"select domain is null from spaces where id='{space}'") == "t")
    due(prefix)
    code, v = press("add", domain=rent)
    check("added again with the records in place it is on at once", code == 200 and v["state"] == "on", v)
    run("unpublish")
    check("a store that is offline is offline there too", {at(p).status_code for p in ("/", "/policies", "/store/manifest", "/store/icon?size=180")} == {404})
    check("and the card does not say otherwise", card()["line"] == f"https://{rent} works. Visitors see your store there once you publish it in Business.", card())
    told = mails(email, "Your store is at " + rent)
    sql(f"update store_domains set state='cert' where space='{space}'")
    sql(f"update spaces set domain=null where id='{space}'")
    worker()
    check("nobody is asked to share an address that shows nothing", card()["state"] == "on" and mails(email, "Your store is at " + rent) == told and mails(email, "Your address is ready: " + rent) == 1)
    write(a, "trialOrder", start=str(start), end=str(start + datetime.timedelta(days=1)))
    publish(run("preflight"))
    check("and back", at("/").ok)

    # ------------------------------------------------------------------ The bare domain, www, and somebody else
    due(prefix)
    press("remove", host=rent)
    press("add", domain=shop)
    code, why = press("remove", host=rent)
    check("an old window does not remove the address that came after", code == 409 and why == f"Your domain is {shop} now." and row("host") == shop, (code, why))
    press("remove", host=shop)
    code, v = press("add", domain=rent)
    check("and a window that knows it does", code == 200 and v["host"] == rent and v["state"] == "on", v)
    due(prefix)
    b = new()
    other = prefix + "b"
    post(b, "signup", email=other + "@example.com", name="Second", slug=other)
    post(b, "accept", key=key(other + "@example.com"), password=pw)
    space2 = get(b)["space"]
    sql(f"update spaces set config=config||'{{\"published\":true}}' where id='{space2}'")
    on = lambda op, **kw: say(b.post(url + "/connections", json=dict(op=op, card="domain", space=space2, **kw)))
    records({zone: {"SOA": ["ns.p.example.net"], "A": ["198.51.100.4"]}, "www." + zone: {"CNAME": [zone]}})
    code, body = on("add", domain=zone)
    v = body.get("card", {})
    check("a bare domain needs an A record", code == 200 and found(v) == [("A", "@", "198.51.100.4"), ("TXT", "_relay", False), ("CNAME", "www", "198.51.100.4")] or
          found(v)[2][2] == zone, (code, body))
    records({zone: {"SOA": ["ns.p.example.net"], "A": ["203.0.113.10"]}, "_relay." + zone: {"TXT": [space2]}, "www." + zone: None})
    code, body = on("look")
    check("live, and the record for www is still asked for", code == 200 and body["card"]["state"] == "on" and body["message"] == f"Your store is at {zone}." and found(body["card"]) == [("CNAME", "www", False)], body)
    records({"www." + zone: {"CNAME": ["stores.example.net"]}})
    code, body = on("look")
    check("until it is there", code == 200 and body["card"]["state"] == "on" and body["card"]["records"] == [] and body["message"] == "We looked just now.", body)
    r = web().get(f"https://www.{zone}/?a=1&b=2", allow_redirects=False)
    check("with everything after it", r.status_code == 307 and r.headers["Location"] == f"https://{zone}/?a=1&b=2", (r.status_code, r.headers.get("Location")))
    r = web().get(f"https://www.{zone}/policies", allow_redirects=False)
    check("on every page", r.status_code == 307 and r.headers["Location"] == f"https://{zone}/policies", (r.status_code, r.headers.get("Location")))
    check("two stores can be on one domain", at("/").ok and ask(zone) == ask("www." + zone) == 200)

    # ------------------------------------------------------------------ Five thousand orders
    sql(f"""update spaces set data=core_load(id,data)||jsonb_build_object('orders',(select jsonb_agg(jsonb_build_object('id',n,'c',1,'status','Returned','start','2026-01-01','end','2026-01-02','paid',0,'tax',0,
      'lines',(select jsonb_agg(jsonb_build_object('id',1,'name','Chair','qty',1,'rate',100)) from generate_series(1,5)),'payments','[]'::jsonb)) from generate_series(1,5000) n),'people','[{{"id":1,"name":"Pat"}}]'::jsonb,'products','[{{"id":1,"name":"Chair","stock":9,"rate":100}}]'::jsonb) where id='{space2}'""")
    sql("analyze orders; analyze booking_lines")

    def quickest(what):
        best = 9
        for _ in range(5):
            began = time.time()
            what()
            best = min(best, time.time() - began)
        return best
    due(prefix)
    slow = {k: round(v, 3) for k, v in dict(
        ask=quickest(lambda: ask(zone)), check=quickest(lambda: web().get(f"https://{zone}/domain-check")), store=quickest(lambda: web().get(f"https://{zone}/")),
        card=quickest(lambda: get(b, "/connections")), look=quickest(lambda: on("look"))).items() if v > .3}
    check("a store with 5,000 orders keeps nobody waiting", not slow, slow)
    sql(f"update spaces set data=core_load(id,data)||'{{\"orders\":[]}}' where id='{space2}'")
    due(prefix)

    # Two stores with the right record look at the same moment, again and again.
    records({"_relay." + rent: {"TXT": [space, space2]}})
    answers = set()
    with concurrent.futures.ThreadPoolExecutor(2) as both:
        for _ in range(12):
            sql(f"delete from store_domains where space in ('{space}','{space2}'); insert into store_domains(space,host,zone) values('{space}','{rent}','{zone}'),('{space2}','{rent}','{zone}')")
            due(prefix)
            answers |= {v.result()[0] for v in [both.submit(press, "look"), both.submit(on, "look")]}
            answers.add("proven " + sql(f"select count(*) from store_domains where proof is not null and host='{rent}'"))
    check("a name two stores prove at once has one owner and gives no error", answers == {200, "proven 1"}, answers)
    # A look that waits for its turn holds nothing another one needs, or both could wait for ever.
    sql(f"delete from store_domains where space in ('{space}','{space2}'); insert into store_domains(space,host,zone) values('{space}','{rent}','{zone}')")
    due(prefix)
    with concurrent.futures.ThreadPoolExecutor(2) as both:
        turn = both.submit(sql, "begin; select pg_advisory_xact_lock(hashtext('store domains')); select pg_sleep(3); commit")
        time.sleep(0.5)
        waits = both.submit(press, "look")
        time.sleep(1.5)
        free = sql(f"select count(*) from (select 1 from store_domains where space='{space}' for update skip locked) v")
        check("while one store claims a name, the next waits with nothing locked", not waits.done() and free == "1", free)
        turn.result()
        check("and then goes on", waits.result()[0] == 200 and row("proof is not null") == "t")
    sql(f"delete from store_domains where space in ('{space}','{space2}')")
    sql(f"update spaces set domain=null where id in ('{space}','{space2}')")
    sql(f"delete from jobs where recipient='{email}' and body like 'Another Relay store proved%'")
    records({"_relay." + rent: {"TXT": [space]}})
    due(prefix)
    code, v = press("add", domain=rent)
    check("which stays with the one who proves it", code == 200 and v["state"] == "on", v)

    # The domain is sold: its new owner is at Relay too.
    code, body = on("add", domain=rent)
    check("typing somebody's domain changes nothing for them", body["card"]["state"] == "waiting" and at("/").ok and row("state") == "live" and row("proof is null", space2) == "t", body)
    records({"_relay." + rent: {"TXT": [space2]}})
    code, body = on("look")
    check("proving it does", body["card"]["state"] == "on" and row("count(*)") == "0" and sql(f"select domain is null from spaces where id='{space}'") == "t", body)
    check("and the one who had it is told", mails(email, f"Another Relay store proved it owns {rent}, so it was removed from yours.") == 1 and card()["state"] == "off")
    check("the address shows the other store now", other in sql(f"select slug from spaces join store_domains on space=id where host='{rent}'") and f"/?store={prefix}" not in at("/").text)
    # Deleting the business takes its address along.
    r = b.post(url + "/business", json=dict(op="delete", workspace=space2, space=space2, confirm=other, password=pw))
    check("a business that is deleted leaves no address behind", r.ok and ask(rent) == 404 and row("count(*)", space2) == "0", r.text)
    code = [press("look")[0] for _ in range(13)][-1]
    check("pressing Check now again and again is stopped", code == 429, code)

    # ------------------------------------------------------------------ From an earlier version
    sql(f"update spaces set domain='{shop}' where id='{space}'")
    records({shop: {"CNAME": ["stores.example.net"]}})
    for _ in range(2):
        subprocess.check_call(["psql", "-Xq", "-v", "ON_ERROR_STOP=1", "-f", "server/commerce.sql"], stderr=subprocess.DEVNULL)
    check("an address checked before is proven", row("host||' '||state") == shop + " cert" and row("proof is not null") == "t" and sql(f"select domain from spaces where id='{space}'") == shop)
    r = web().get("https://" + shop + "/", allow_redirects=False)
    check("and served at once, without a new record", r.ok and f"https://{shop}/" in r.text, r.status_code)
    r = requests.get(url + "/store", headers={"Host": shop})
    check("also behind the Caddyfile of that version", r.ok and "<iframe" not in r.text, r.status_code)
    worker()
    check("the first look keeps it and writes no email", row("state") == "live" and mails(email, "Your store is at " + shop) == 0 and row("zone") == zone, row("state,problem"))

    # ------------------------------------------------------------------ Without Caddy
    cli = lambda *words: subprocess.run(["node", "server/domains.mjs", *words], capture_output=True, text=True)
    records({"book." + zone: {"A": ["203.0.113.10"]}})
    r = cli(prefix, "book." + zone)
    check("the operator can give a store an address", r.returncode == 0 and "belongs to " + prefix in r.stdout and row("host||' '||state||' '||(proof is not null)") == f"book.{zone} cert true", (r.stdout, r.stderr))
    worker()
    check("which is watched like any other", row("state") == "live" and sql(f"select domain from spaces where id='{space}'") == "book." + zone, row("state,problem"))
    r = cli("no-such-store", "book." + zone)
    check("and is told about a wrong name", r.returncode == 1 and "There is no store no-such-store." in r.stderr, (r.stdout, r.stderr))
    r = cli()
    check("or how to do it", r.returncode == 1 and "Usage" in r.stderr, r.stderr)

    # ------------------------------------------------------------------ Other names of Relay
    r = guest.get(url + "/?store=" + prefix, headers={"Host": "relay-production.up.example.org"}, allow_redirects=False)
    check("a store link on another name of Relay goes to the real one", r.status_code == 307 and r.headers["Location"] == f"{url}/?store={prefix}", (r.status_code, r.headers.get("Location")))
    check("health answers on every name", requests.get(url + "/health", headers={"Host": "healthcheck.example.org"}, allow_redirects=False).status_code in (200, 503))

    # What the hosted part goes on with.
    press("remove")
    due(prefix)
    records({"_relay." + rent: {"TXT": [space]}})
    code, v = press("add", domain=rent)
    check("ready for the hosted part", code == 200 and v["state"] == "on", v)
    json.dump(dict(prefix=prefix, space=space, email=email, zone=zone, zones=zones, relay=a.cookies["relay"]), open(os.environ["DOMAIN_STATE"], "w"))


if not hosted:
    write(a, "product", name="Frame tent", rate=10000, stock=50, visible=True)
    sql(f"""update spaces set prefs=prefs||'{{"ready":true,"account":"acct_domains"}}' where id='{space}'""")
    write(a, "trialOrder", start=str(start), end=str(start + datetime.timedelta(days=1)))
    publish(run("preflight"))
    local_part()
else:
    hosted_part()
print(f"\n{sum(results)}/{len(results)} store domain checks passed" + (" behind Caddy" if hosted else ""))
sys.exit(0 if all(results) else 1)
