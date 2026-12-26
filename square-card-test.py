"""The card "Card payments" on the Connections page, against a stand-in for Square (square-stand-in.py, port
3203) and a few lines that answer for Stripe (port 3190): one pasted key and it works, what each wrong paste
is told, how the connection stands afterwards, and what an owner can change. No real key and no real service.
Then an owner walks through it on a phone, in a browser. Runs in square-qa.sh, or beside the servers of the
core suite; the walk needs Playwright with Chromium."""
import atexit, http.server, json, re, socket, subprocess, sys, threading, time

exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:600]))


def up(port):
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) == 0


if not up(3203):
    mine = subprocess.Popen([sys.executable, "-I", "square-stand-in.py"])
    atexit.register(mine.kill)
    while not up(3203):
        time.sleep(0.1)
stripe_ready = True


class Stripe(http.server.BaseHTTPRequestHandler):
    def do_GET(self):
        body = json.dumps({"id": "acct_card", "object": "account", "charges_enabled": stripe_ready, "payouts_enabled": True}).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def log_message(self, *a):
        pass


http.server.ThreadingHTTPServer.allow_reuse_address = True
beside = http.server.ThreadingHTTPServer(("127.0.0.1", 3190), Stripe)
threading.Thread(target=beside.serve_forever, daemon=True).start()

# ------------------------------------------------------------------ Helpers
square = lambda what, **kw: requests.post("http://127.0.0.1:3203/__" + what, json=kw).json()
asked = lambda: [v["what"] for v in square("state")["log"]]
answers = []


def op(name, who=None, **kw):
    # The limit of twelve in five minutes is for people.
    sql("delete from limits where bucket like 'connections:%'")
    r = (who or a).post(url + "/connections", json={"space": space, "card": "cards", "op": name, **kw})
    answers.append(r.text)
    b = r.json()
    return r.status_code, b.get("message") or b.get("error"), b.get("card")


def card():
    r = a.get(url + "/connections")
    answers.append(r.text)
    return r.json()["cards"]["cards"]


row = lambda what="state": sql(f"select {what} from connections where space='{space}' and kind='cards'")
prefs = lambda: json.loads(sql(f"select prefs from spaces where id='{space}'"))
order = lambda **kw: sql(f"update orders set record=record||'{json.dumps(kw)}' where space='{space}' and id=1")
free = lambda *names: sql(f"update orders set record=record-array[{','.join(repr(n) for n in names)}] where space='{space}' and id=1")
mails = lambda: int(sql(f"select count(*) from jobs where recipient='{email}' and subject like '%Card payments: needs attention'"))
shop = lambda **kw: square("shop", **kw)
REAL = "relay_square_fixture_real"
env = {**os.environ, "RELAY_ORIGIN": url}
VERSION = re.search(r'VERSION = "([\d-]+)"', open("server/square.mjs").read())[1]

# ------------------------------------------------------------------ Before anything is connected
square("set", mode="ok")
publish(run("preflight"))
item = next(p for p in get(guest, path)["products"] if p["name"] == "Tripod")
assert post(guest, "request", path, lines=[dict(item, qty=1)], start=str(start), end=str(start + datetime.timedelta(days=1)), name="Pat Doe", email="pat" + email)["receipt"] == 1
v = card()
check("the card is there without any setting of this server, and offers Square and Stripe", v["state"] == "off" and v["offers"] == ["square", "stripe"] and v["name"] == "Card payments", v)
check("it says that this store collects payments itself, as chosen under Business", v["offline"] and "yourself" in v["line"], v)
code, said, v = op("offline", on=False)
check("and that can be taken back here", code == 200 and not v["offline"] and v["line"] == "Customers can pay the booking deposit, the balance or the full amount by card.", (said, v))

# ------------------------------------------------------------------ What people paste
box = "“Production Access token”"
wrong = {
    "nothing": ("  ", "first"),
    "the dots Square shows before Show is pressed": ("••••••••••••••••••••••••", "press “Show” first"),
    "stars in place of dots": ("****************************", "press “Show” first"),
    "the Application ID": ("sq0idp-" + "x" * 22, "That is the Application ID."),
    "the Application ID for tests": ("sandbox-sq0idb-" + "x" * 22, "That is the Application ID."),
    "the Application secret": ("sq0csp-" + "x" * 43, "That is the Application secret."),
    "a key of Stripe": ("sk_live_" + "x" * 40, "That is a key of Stripe"),
    "another key of Stripe": ("pk_test_" + "x" * 40, "That is a key of Stripe"),
    "the address of the page": ("https://developer.squareup.com/apps/x/credentials", "That is the address of a page."),
    "an email address": ("owner@example.com", "That is an email address."),
    "half a key": ("EAAAl0Xy", "That is not a whole key."),
    "a sentence": ("I cannot find the key anywhere on this page", "That is not a whole key."),
    "a key with a gap in it": ("EAAAl" + "x" * 30 + " " + "y" * 20, "That is not a whole key."),
    "a password of odd letters": ("ключ" * 8, "That is not a whole key."),
}
before = len(asked())
for what, (text, sentence) in wrong.items():
    code, said, _ = op("connect", key=text, use=True)
    check("pasting " + what + " gets its own sentence, which says what to do next", code == 400 and sentence in said and (box in said), (code, said))
check("none of that was sent to Square, and nothing is kept", len(asked()) == before and row() == "" and "cards" not in prefs(), (asked()[before:], row(), prefs()))

code, said, _ = op("connect", key="relay_square_fixture_nobody_knows", use=True)
check("a key Square does not know: copy it once more", code == 400 and said.startswith("Square does not know this key. Copy it once more."), (code, said))
ends = shop(ends="2027-01-01T00:00:00Z")["key"]
code, said, _ = op("connect", key=ends, use=True)
check("a key that ends by itself is not taken", code == 400 and "ends by itself" in said and "Credentials" in said, (code, said))
less = shop(scopes=["MERCHANT_PROFILE_READ", "PAYMENTS_READ"])["key"]
code, said, _ = op("connect", key=less, use=True)
check("nor one that may not take payments", code == 400 and "does not allow everything" in said, (code, said))
canada = shop(locations=[{"currency": "CAD", "country": "CA"}])["key"]
code, said, _ = op("connect", key=canada, use=True)
check("an account in another currency: both are named, and nothing is connected", code == 400 and "Your store takes USD, and this Square account takes CAD. Nothing was connected." in said, (code, said))
shut = shop(locations=[{"status": "INACTIVE"}])["key"]
code, said, _ = op("connect", key=shut, use=True)
check("an account without an open location", code == 400 and "no open location" in said, (code, said))
square("set", mode="dead")
code, said, _ = op("connect", key=REAL, use=True)
check("when Square does not answer, nothing is kept and the owner tries again", code == 503 and said == "Square is not answering. Try again in a minute." and row() == "", (code, said, row()))
square("set", mode="ok")

# ------------------------------------------------------------------ One key, one button
code, said, v = op("connect", key=f' "Bearer {REAL}" \n', use=True)
check("one key, one button: customers can pay by card", (code, said) == (200, "Customers can pay by card now."), (code, said))
check("the card says who takes the cards, and for which location", v["state"] == "on" and not v["test"] and v["by"] == "square" and v["line"] == "Square takes your cards: Sunny Side Rentals, Main Street.", v)
check("of the key it has the last four characters, who pasted it and when", v["square"]["last4"] == REAL[-4:] and v["square"]["who"] == email and v["square"]["since"], v["square"])
check("the store takes cards from now on, and Stripe is not ready by mistake", prefs()["square"] == {"on": True, "well": True} and prefs()["cards"] == "square" and not prefs().get("ready"), prefs())
subs = square("state")["subscriptions"]
check("Square sends its news to this store's own address", [s["notification_url"] for s in subs] == [url + "/square-hook/" + space] and row("data->>'hookId'"), subs)
gone = requests.delete("http://127.0.0.1:3203/v2/webhooks/subscriptions/" + subs[0]["id"], headers={"Authorization": "Bearer " + REAL, "Square-Version": VERSION})
assert gone.ok and not square("state")["subscriptions"], gone.text
work = lambda: subprocess.run(["node", "server/worker.mjs", "--once"], env=env, capture_output=True, text=True, timeout=180)
sql(f"update connections set due=now() where space='{space}' and kind='cards'")
work()
check("Square is not asked about that again on the same day", not square("state")["subscriptions"])
sql(f"update connections set due=now(),data=data||'{{\"hookTried\":\"2026-01-01T00:00:00Z\"}}' where space='{space}' and kind='cards'")
work()
subs = square("state")["subscriptions"]
check("whoever took that address off at Square finds it there again after a day", [s["notification_url"] for s in subs] == [url + "/square-hook/" + space] and row("data->>'hookId'") == subs[0]["id"], subs)
check("the history says it", "Connected Square: Sunny Side Rentals" in sql(f"select string_agg(action,'|') from audit where space='{space}'"))
kept = row("secret")
check("in the database the key is only there sealed", kept and REAL not in kept and REAL not in sql(f"select data::text||coalesce(problem,'') from connections where space='{space}'") and REAL not in sql(f"select prefs::text||config::text||data::text from spaces where id='{space}'"), kept)

# ------------------------------------------------------------------ A worker without the server's key
sql(f"update connections set due=now() where space='{space}' and kind='cards'")
r = subprocess.run(["node", "server/worker.mjs", "--once"], env={**env, "RELAY_MFA_KEY": "short"}, capture_output=True, text=True, timeout=180)
check("a worker that was not given RELAY_MFA_KEY says so and leaves the store's cards on", "Give it the same one as the web service." in r.stdout + r.stderr and card()["state"] == "on" and prefs()["square"]["on"] and mails() == 0, (r.stdout[-600:], r.stderr[-600:], card()))

# ------------------------------------------------------------------ A new key
code, said, v = op("connect", key="sq0idp-" + "x" * 22)
check("a wrong paste changes nothing about a connection that works", code == 400 and card()["state"] == "on" and row("secret") == kept)
since = v and v["square"]["since"] or card()["square"]["since"]
now = square("step", key=REAL, do="replace")["key"]
code, said, v = op("connect", key=now)
check("a new key of the same business goes on where the old one was", (code, said) == (200, "The new key works."), (code, said))
check("connected since the same day, with the new last four", v["square"]["since"] == since and v["square"]["last4"] == now[-4:], v["square"])
check("and Square still has this store's address once", len(square("state")["subscriptions"]) == 1, square("state")["subscriptions"])

# ------------------------------------------------------------------ The key ends at Square
before = mails()
newer = square("step", key=now, do="replace")["key"]
code, said, v = op("check")
check("once Square refuses the key, the card says so and asks for a new one", said is None and v["state"] == "problem" and v["line"] == "Square no longer accepts the key. Paste a new one." and not v["by"], (code, said, v))
check("it is listed under Needs attention", get(a, "/api")["workspace"]["connections"]["trouble"] == ["Card payments"], get(a, "/api")["workspace"])
op("check")
check("the owner gets one email about it, not one for every look", mails() == before + 1, mails() - before)
check("nothing is deleted: the choice and the row are still there", prefs()["cards"] == "square" and row("secret"), prefs())
code, said, v = op("connect", key=newer)
check("the new key puts everything right again", v["state"] == "on" and v["by"] == "square" and not v["square"]["fault"], (said, v))
check("and nothing needs attention any more", get(a, "/api")["workspace"]["connections"]["trouble"] == [], get(a, "/api")["workspace"])

# ------------------------------------------------------------------ Stop, start, disconnect
code, said, v = op("stop")
check("stop taking cards", code == 200 and v["state"] == "paused" and v["line"] == "Customers cannot pay by card." and prefs()["square"] == {"on": False, "well": True}, (said, v))
code, said, v = op("check")
check("looking again does not turn them on by itself", v["state"] == "paused", v)
code, said, v = op("use", by="square")
check("take cards with Square again", (code, said) == (200, "Square takes your cards now") and v["state"] == "on", (code, said, v))
code, said, _ = op("offline", on=True)
check("while cards are on, the store does not say that it collects payments itself", code == 409, (code, said))

merchant = row("data->>'merchant'")
order(authorization=f"sq:{merchant}/HOLD1", heldNow=200, heldAt="2026-12-26")
v = card()
check("a deposit on hold is listed with its order and until when", [(o["id"], o["what"], o["amount"], o["until"]) for o in v["square"]["open"]] == [(1, "hold", 200, "2027-01-02")], v["square"]["open"])
code, said, _ = op("disconnect")
check("Square stays connected while it holds a deposit", code == 409 and said.startswith("Square is still needed.") and row("secret"), (code, said))
other = shop(business="Lakeside Rentals")
pending = json.dumps(dict(amount=-100, method="Square", date="2026-12-26", refund=f"sq:{merchant}/BACK1", pending=True))
sql(f"insert into payments(space,booking,seq,record) values('{space}',1,80,'{pending}')")
sql("delete from limits where bucket like 'connections:%'")
v = browse("held", a, square=dict(other=other["key"]))
check("the key of another business, on a phone: under the sentence is what is still open, and what to do", "stopped" not in v and v["problems"] == [] and v["beside"] == 2 and v["wide"] == [0, []]
      and "Money is still open at Sunny Side Rentals, and that has to be settled first." in v["refused"] and "Release or keep the deposit on its order first. The rest settles by itself. A refund can take up to 14 business days." in v["refused"], v)
check("Disconnect Square leads to the same list, and there with the keyboard", v.get("focus") and v.get("seen") and "$2 deposit on hold until Jan 2, 2027" in v["needed"] and "$1 refund on its way" in v["needed"], v)
free("authorization", "heldNow", "heldAt")
v = browse("held", a, square=dict(other=other["key"]))
check("with only a refund on its way there is nothing to do, and nobody is told to settle it", "You have nothing to do for this. It settles by itself." in v.get("needed", "") and "Release" not in v["needed"], v)
sql(f"delete from payments where space='{space}' and seq=80")
order(authorization=f"sq:{merchant}/HOLD1", heldNow=200, heldAt="2026-12-26")
code, said, _ = op("connect", key=other["key"], use=True)
check("nor does the key of another business take its place then", code == 409 and "Money is still open at Sunny Side Rentals" in said and row("data->>'merchant'") == merchant, (code, said))
code, said, _ = op("connect", key="relay_square_fixture_test", use=True)
check("a test key never takes the place of real cards", code == 409 and "no real money moves" in said and card()["square"]["business"] == "Sunny Side Rentals", (code, said))
free("authorization", "heldNow", "heldAt")
sql(f"insert into payments(space,booking,seq,record) values('{space}',1,90,'{json.dumps(dict(amount=100, method='Square', date='2026-12-26', pi=f'sq:{merchant}/PAY1', remaining=100))}')")
code, said, v = op("connect", key=other["key"], use=True)
check("without anything open it does, and the card names the one before, as money came through it", code == 200 and v["square"]["business"] == "Lakeside Rentals" and [f["business"] for f in v["square"]["former"]] == ["Sunny Side Rentals"], (code, said, v))
sql(f"delete from payments where space='{space}' and seq=90")
check("but not one that nobody paid with", card()["square"]["former"] == [] and "Sunny Side" in row("data->>'former'"), card()["square"])
code, said, v = op("disconnect")
check("disconnected: the key is gone, and so is Relay's address at Square", code == 200 and row("coalesce(secret,'none')") == "none" and v["state"] == "off" and v["square"]["state"] == "off" and "cards" not in prefs(), (code, said, v, prefs()))
check("the address of the key that is gone was taken off", len(square("state")["subscriptions"]) <= 1, square("state")["subscriptions"])

# ------------------------------------------------------------------ Test key
code, said, v = op("connect", key="relay_square_fixture_test", use=True)
check("a test key is found out by itself, and says that no real money moves", (code, said) == (200, "Test mode is on. No real money moves.") and v["test"] and v["line"] == "Test mode: no real money moves.", (code, said, v))
order(authorization=f"sq:{row('data->>' + repr('merchant'))}/HOLD2", heldNow=50, heldAt="2026-12-26")
code, said, v = op("connect", key=other["key"], use=True)
check("the real key takes its place, whatever is open in test money", code == 200 and v["state"] == "on" and not v["test"] and not v["square"]["former"][1:], (code, said, v))
free("authorization", "heldNow", "heldAt")
op("disconnect")

# ------------------------------------------------------------------ Locations
many = shop(business="Three Places", locations=[{"name": "Office", "cards": False}, {"name": "Yard"}, {"name": "Old Town"}, {"name": "Toronto", "currency": "CAD"}])
code, said, v = op("connect", key=many["key"], use=True)
check("of several locations it takes one that can take cards", v["square"]["place"] == "Yard" and [(p["name"], p["usable"]) for p in v["square"]["places"]] == [("Office", False), ("Yard", True), ("Old Town", True), ("Toronto", False)], v["square"])
places = {p["name"]: p["id"] for p in v["square"]["places"]}
code, said, v = op("choose", location=places["Old Town"])
check("the owner chooses another one", (code, said) == (200, "The money goes to Old Town now") and v["line"].endswith("Three Places, Old Town."), (code, said, v))
code, said, _ = op("choose", location=places["Toronto"])
check("but not one in another currency", code == 409 and row("data->>'place'") == "Old Town", (code, said))
square("step", location=places["Old Town"], do="close")
code, said, v = op("check")
check("a location that closes: the card names it, and another one is to choose", v["state"] == "problem" and v["line"] == "The location Old Town is closed at Square, so customers cannot pay by card. Choose another one.", (code, said, v))
code, said, v = op("choose", location=places["Yard"])
check("and choosing it puts everything right", code == 200 and v["state"] == "on" and v["by"] == "square", (code, said, v))
square("step", location=places["Yard"], do="block")
code, said, v = op("check")
check("when Square stops their cards, the sentence says where to look", v["state"] == "problem" and "Square does not let Three Places take cards right now." in v["line"], (code, said, v))
square("step", location=places["Yard"], do="allow")
code, said, v = op("check")
check("and once it lets them again, they are back by themselves", v["state"] == "on" and said == "Everything works", (code, said, v))
op("disconnect")

# ------------------------------------------------------------------ Square does not let them take cards yet
early = shop(business="New Rentals", locations=[{"name": "Garage", "cards": False}])
before = mails()
code, said, v = op("connect", key=early["key"], use=True)
check("a business that Square has not let take cards yet waits, and is told so", code == 200 and said == "Connected to New Rentals" and "does not let it take cards yet" in v["line"] and v["state"] == "waiting" and v["square"]["early"], (code, said, v))
op("check")
check("that is nothing to write an email about", mails() == before and card()["state"] == "waiting", (mails() - before, card()))
square("step", location=early["locations"][0]["id"], do="allow")
told = lambda subject: sql(f"select body from jobs where space='{space}' and recipient='{email}' and subject like '%{subject}'")
sql(f"update connections set due=now() where space='{space}' and kind='cards'")
worked = subprocess.run(["node", "server/worker.mjs", "--once"], env=env, capture_output=True, text=True, timeout=180)
check("the worker finds out when it may", card()["state"] == "on" and prefs()["square"]["on"], (card(), worked.stdout[-300:], worked.stderr[-300:]))
check("and the owner, who waits for it, gets an email", told("Card payments are on").startswith("Square lets New Rentals take cards now, so customers can pay by card."), told("Card payments are on"))
op("disconnect")

# ------------------------------------------------------------------ Stripe and Square
sql(f"update spaces set prefs=prefs||'{{\"account\":\"acct_card\",\"ready\":true}}' where id='{space}'")
v = card()
check("a store with Stripe from before", v["state"] == "on" and v["by"] == "stripe" and v["line"] == "Stripe takes your cards.", v)
code, said, v = op("connect", key="relay_square_fixture_test", use=True)
check("Square's test key does not take the place of real cards at Stripe either", code == 409 and "Your store takes real cards with Stripe, so nothing was changed." in said and card()["by"] == "stripe" and prefs()["ready"] and not prefs()["square"]["on"] and row("secret is null") == "t", (code, said, prefs()))
wait = shop(locations=[{"name": "Shed", "cards": False}])
code, said, v = op("connect", key=wait["key"], use=True)
check("goes on with Stripe while Square does not let it take cards yet", v["by"] == "stripe" and v["state"] == "on" and prefs()["ready"] and v["square"]["early"], (said, v, prefs()))
shed = wait["locations"][0]["id"]
square("step", location=shed, do="allow")
code, said, v = op("check", by="square")
check("whoever looks themselves reads it there and gets no email", v["by"] == "stripe" and not v["square"]["early"] and told("Square is ready") == "", (said, v))
square("step", location=shed, do="block")
op("check", by="square")
square("step", location=shed, do="allow")
sql(f"update connections set due=now() where space='{space}' and kind='cards'")
subprocess.run(["node", "server/worker.mjs", "--once"], env=env, capture_output=True, text=True, timeout=180)
check("nothing changes over by itself: the email says that Square is ready, and which button to press", card()["by"] == "stripe" and "Press “Use Square instead” on the card “Card payments” when you want to change over." in told("Square is ready"), (card()["by"], told("Square is ready")))
code, said, v = op("use", by="square")
check("then Square takes over", v["by"] == "square" and not prefs().get("ready") and prefs()["account"] == "acct_card", (said, v, prefs()))
stripe_ready = False
code, said, _ = op("use", by="stripe")
check("back to Stripe only when Stripe can", (code, said) == (409, "Stripe still needs something from you.") and card()["by"] == "square", (code, said))
stripe_ready = True
code, said, v = op("use", by="stripe")
check("then it does", (code, said) == (200, "Stripe takes your cards now") and v["by"] == "stripe" and prefs()["ready"] and not prefs()["square"]["on"], (said, v))
code, said, v = op("disconnect")
check("disconnecting Square leaves Stripe as it is", v["by"] == "stripe" and v["state"] == "on" and prefs()["ready"], (said, v))
op("connect", key=REAL, use=True)
sql(f"update spaces set prefs=prefs-'ready'-'account'-'cards'-'square' where id='{space}'")

# ------------------------------------------------------------------ The same on a phone (connections-walk.mjs)
square("set", mode="ok")
two = shop(business="Sunny Side Rentals", locations=[{"name": "Main Street"}, {"name": "Lake Road"}])
sql("delete from limits where bucket like 'connections:%'")
sql(f"update spaces set config=config||'{{\"published\":false,\"offline\":false}}' where id='{space}'")
v = browse("cards", a, square=dict(at="http://127.0.0.1:3203", key=two["key"], wrong="sq0idp-" + "x" * 22))
sql(f"update spaces set config=config||'{{\"published\":true}}' where id='{space}'")
check("the walk of the owner gets to its end, without an error on a page", "stopped" not in v and v["problems"] == [], v)
check("a new store is asked how its customers pay", "Choose how customers pay | Set up payments" in v.get("step", ""), v.get("step"))
check("Use Square: the steps are read first, and the key is not shown while it is pasted", v.get("focus") == "Connect your Square account" and v.get("hidden") == "password", (v.get("focus"), v.get("hidden")))
check("a wrong paste stays, and its sentence stands beside the button, where they look", v.get("wrong", "").startswith("That is the Application ID.") and v.get("stays") and v.get("seen"), v)
check("a server that cannot keep a key says so before anybody goes and gets one", v.get("unready") == ["Relay cannot take a key yet | No key can be kept here.", 0], v.get("unready"))
check("after that press a phone shows the top of the card: that they are on, and that this was all", v.get("top") == [True, True], v.get("top"))
check("the right one, one press: customers can pay by card, and that was all", v.get("on") == "Square takes your cards: Sunny Side Rentals, Main Street." and v.get("first", "").startswith("That was all | "), v)
check("another location only once another one is chosen", v.get("same") and v.get("moved") == "Square takes your cards: Sunny Side Rentals, Lake Road.", v)
check("a look says beside its button what it found", v.get("found") == v.get("ended") == "Square no longer accepts the key. Paste a new one.", (v.get("found"), v.get("ended")))
check("a look says when everything works, and also when nothing has changed", v.get("well") and v.get("again") == "Asked just now. Nothing has changed.", v)
check("when the key has ended, Overview leads to the card, and the form for the new one is open", v.get("ended") == "Square no longer accepts the key. Paste a new one." and v.get("renewed") == v.get("moved"), v)
check("stop and go on, with the same key", v.get("paused") == "Customers cannot pay by card." and v.get("back") == v.get("moved"), v)
check("the settings lead there and say who takes the cards", v.get("settings") == "Card payments | Square takes your cards", v)
check("they are asked before cards stop and before Square is disconnected, and nothing else asks", [q.split("?")[0] for q in v.get("asked", [])] == ["Stop taking cards", "Disconnect Square"] and "Nothing was paid with it." in v["asked"][1], v.get("asked"))
check("disconnected: all is as before", v.get("off") == "Customers can pay the booking deposit, the balance or the full amount by card." and row("coalesce(secret,'none')") == "none", v)
check("nothing sticks out on a phone, also on the smallest", v.get("wide") == [], v.get("wide"))
check("the page never has the key in it", v.get("leaks") == 0, v.get("leaks"))

# ------------------------------------------------------------------ Who may do it
helper = new()
post(a, "invite", email="helper" + email, space=space, role="Manager")
post(helper, "accept", key=key("helper" + email), password=pw)
for role in ("Manager", "Clerk", "Viewer", "Crew"):
    sql(f"update roles set kind='{role}' where space='{space}' and who=(select id from staff where email='helper{email}')")
    r = helper.get(url + "/connections")
    code, said, _ = op("connect", who=helper, key=REAL, use=True)
    check(f"a {role} neither sees the card nor changes it", code == 403 and '"cards":{"cards"' not in r.text, (code, said, r.text[:200]))
code, said, _ = op("connect", who=new(), key=REAL, use=True)
check("and nobody who is not signed in", code == 401, (code, said))

# ------------------------------------------------------------------ The key is nowhere
keys = [REAL, "relay_square_fixture_test", now, newer, two["key"], other["key"], many["key"], early["key"], wait["key"], ends, less, canada, shut]
said = "\n".join(answers) + a.get(url + "/api").text + a.get(url + "/business").text + a.get(url + "/api?audit").text
check("no answer has a key in it", len(answers) > 60 and not [k for k in keys if k in said], len(answers))
check("nor what Square itself says", "square-own-words" not in said)
dump = subprocess.check_output(["pg_dump", "--data-only", "relaycoretest"], text=True)
check("nor the database", not [k for k in keys if k in dump])

print(sum(results), "of", len(results), "checks passed")
sys.exit(not all(results))
