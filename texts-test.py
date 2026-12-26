"""Texts to a store's customers: connecting Twilio, who gets one and who never does, each text once whatever goes wrong on
the way, STOP, and what Twilio may tell Relay. Runs through texts-qa.sh, which has the app and a stand-in for Twilio."""
import json, os, re, threading, time, urllib.parse

exec(open("publishing.py").read().split("if __name__")[0])
STAND_IN = os.environ["TWILIO_STAND_IN"]
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:700]), flush=True)


# ---- Twilio
def twilio(path, **b):
    r = requests.post(STAND_IN + "/__" + path, json=b) if b or path == "set" else requests.get(STAND_IN + "/__" + path)
    return r.json()


SID, TOKEN = "AC" + uuid.uuid4().hex, uuid.uuid4().hex
FREE, LOCAL, BUSY = "+18335550142", "+17275550100", "+17275550101"
pn = {k: "PN" + uuid.uuid4().hex for k in (FREE, LOCAL, BUSY)}
numbers = lambda: [
    {"sid": pn[FREE], "phone_number": FREE, "sms_url": "https://demo.twilio.com/welcome/sms/reply"},
    {"sid": pn[LOCAL], "phone_number": LOCAL},
    {"sid": pn[BUSY], "phone_number": BUSY, "sms_url": "https://other.example/hook"},
    {"sid": "PN" + uuid.uuid4().hex, "phone_number": "+17275550199", "sms": False},
]
bare, gone = "AC" + uuid.uuid4().hex, "AC" + uuid.uuid4().hex
accounts = {
    SID: {"token": TOKEN, "numbers": numbers()},
    bare: {"token": TOKEN, "numbers": numbers()[3:]},
    gone: {"token": TOKEN, "status": "suspended", "numbers": numbers()},
}


def account(**change):
    accounts[SID].update(change)
    now = twilio("calls")  # what Relay changed about the numbers stays
    for c in now:
        m = re.search(r"/IncomingPhoneNumbers/(PN\w+)\.json", c["path"])
        if m and c["method"] == "POST" and "numbers" not in change:
            n = next((n for n in accounts[SID]["numbers"] if n["sid"] == m[1]), None)
            if n:
                n["sms_url"] = c["form"].get("SmsUrl", "")
    twilio("set", accounts=accounts)


twilio("set", accounts=accounts, reset=True)
out = lambda to=None: [m for m in twilio("messages") if m["direction"] != "inbound" and to in (None, m["to"])]


# ---- The store. In its zone it is about noon, so the checks do not depend on when they run.
def zone(hour):
    away = (hour - datetime.datetime.now(datetime.timezone.utc).hour + 36) % 24 - 12
    away = away if away > -12 else 12
    name = "Etc/GMT" + ("" if not away else "%+d" % -away)
    sql(f"update spaces set prefs=prefs||'{{\"zone\":\"{name}\",\"ready\":true,\"account\":\"acct_texts\"}}' where id='{space}'")
    return away


def at_noon():
    global today
    today = (datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=zone(12))).date()


day = lambda n: str(today + datetime.timedelta(days=n))
sql("update jobs set sent=now(),state='sent' where sent is null")
sql("update texts set state='skipped' where state in ('queued','sending')")
sql("update connections set due=null where kind='texts'")
publish(run("preflight"))
sql(f"update spaces set plan='Pro',config=config||'{{\"phone\":\"(727) 555-0100\"}}' where id='{space}'")
at_noon()
settings = dict(name="Sunny's Party", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email, accounts="Optional", registration=True,
                delivery=True, balanceDays=3, dueAt="", **{"day" + str(i): True for i in range(7)})
write(a, "settings", **settings)
write(a, "product", name="Tent", rate=20000, stock=900, visible=True)
write(a, "product", name="Chair", rate=200, stock=9000, visible=True)
write(a, "trialOrder", start=day(1), end=day(2))
tent = lambda: next(p for p in get(guest, path)["products"] if p["name"] == "Tent")
count = [100]


def phone():
    """A number nobody had yet, as people type it and as Twilio writes it."""
    count[0] += 1
    n = "%04d" % count[0]
    return "(813) 555-" + n, "+1813555" + n


def request(tick=True, who=None, s=None, first=5, last=6, typed=None, status=200, **kw):
    who = who or phone()
    body = dict(op="request", lines=[dict(tent(), qty=1)], start=day(first), end=day(last), name=kw.pop("name", "Dana Lee"), email="dana-" + uuid.uuid4().hex[:8] + "@example.com",
                phone=who[0] if typed is None else typed, **({"texts": "on"} if tick else {}), **kw)
    r = (s or new()).post(url + path, json=body, headers=kw.pop("headers", {}))
    assert r.status_code == status, (r.status_code, r.text[:300])
    return r.json(), who


def move(oid, status):
    r = a.post(url + "/api", json=dict(op="status", id=oid, status=status, workspace=space, rev=get(a, "/api")["rev"]))
    assert r.status_code == 200, (oid, status, r.text[:300])


def edit(o, **change):
    r = a.post(url + "/api", json={**o, **change, "op": "order", "workspace": space, "rev": get(a, "/api")["rev"]})
    assert r.status_code == 200, (o["id"], change, r.text[:300])


def dates(oid, first, last):
    sql(f"update orders set f_start='{day(first)}',f_end='{day(last)}' where space='{space}' and id={oid}")


def hand_over(oid, first, last):
    """Out since the first day, due back on the last: Relay itself only hands over within the dates."""
    dates(oid, 0, 1)
    move(oid, "Out")
    dates(oid, first, last)


def booked(tick=True, first=5, last=6, **kw):
    d, who = request(tick, first=first, last=last, **kw)
    move(d["receipt"], "Reserved")
    return d["receipt"], who


order = lambda oid: next(o for o in get(a, "/api")["orders"] if o["id"] == oid)
rows = lambda where="true", what="kind||':'||state": sql(f"select coalesce(string_agg(({what})::text,',' order by created,kind<>'hello',kind='balance',id),'') from texts where space='{space}' and {where}")
of = lambda who, what="kind||':'||state": rows(f"phone='{who[1]}'", what)
consent = lambda who, what="consent is not null and stopped is null": sql(f"select {what} from text_consents where space='{space}' and phone='{who[1]}'")
owner_mail = lambda like: int(sql(f"select count(*) from jobs where space='{space}' and recipient='{email}' and (subject like '%{like}%' or body like '%{like}%')"))


def worker(n=1, check_errors=True, **env):
    for _ in range(n):
        r = subprocess.run(["node", "server/worker.mjs", "--once"], capture_output=True, text=True, env={**os.environ, "RELAY_RUNTIME": "1", **env})
        if check_errors:
            assert "Worker step failed" not in r.stderr and "Worker store failed" not in r.stderr, r.stderr
    return r


def soon():
    """Everything that waits may go now, as if its time had passed."""
    sql(f"update texts set due=now() where space='{space}' and state in ('queued','sending')")


def settle(seconds=4):
    """Until Twilio has told how the last ones fared."""
    end = time.time() + seconds
    while time.time() < end and rows("state='sent'"):
        time.sleep(.1)


def send():
    worker()
    settle()


def card(s=None):
    r = (s or a).get(url + "/connections")
    return r.json()["cards"].get("texts") if r.ok else r.status_code


def press(op, s=None, **kw):
    sql(f"update limits set expires=now() where bucket like 'connections:{space}%' or bucket like 'texts-test:{space}%'")
    r = (s or a).post(url + "/connections", json=dict(op=op, card="texts", space=space, **kw))
    return r.status_code, r.json()


def texts(op, s=None, **kw):
    r = (s or a).post(url + "/texts", json=dict(op=op, space=space, **kw))
    return r.status_code, r.json()


def says(name, answer, status, words):
    code, body = answer
    check(name, code == status and words in body.get("error", ""), answer)


person = lambda oid: next(p for p in get(a, "/api")["people"] if p["id"] == order(oid)["c"])
staff = {"Owner": a}
for role in ("Manager", "Clerk", "Crew", "Viewer"):
    who = role.lower() + email
    post(a, "invite", email=who, space=space, role=role)
    staff[role] = new()
    post(staff[role], "accept", key=key(who), password=pw)

# ------------------------------------------------------------------ Before anything is connected
v = card()
check("the card is there and says what texts are for", v["state"] == "off" and "your own Twilio account" in v["line"] and v["form"]["Use case"] == "Account notifications", v)
check("the words for Twilio name the store and where the box is", "Sunny's Party texts its customers" in v["form"]["What you send"] and "/?store=" + prefix in v["form"]["How people agree"]
      and "[Name]" not in v["form"]["Sample text 1"] and "Reply STOP" in v["form"]["Sample text 1"], v["form"])
check("a store without texts asks nobody", get(guest, path)["texts"] is None and "Msg frequency" not in requests.get(url + "/policies?store=" + prefix).text)
d, before = request()
move(d["receipt"], "Reserved")
worker()
check("a box a page still shows says nothing then", of(before) == "" and consent(before, "count(*)") == "0", (of(before), consent(before, "count(*)")))
says("the texts of a store that has none cannot be used", texts("balance", id=d["receipt"]), 409, "Texts are not set up")

# ------------------------------------------------------------------ Connecting
says("an Account SID has to look like one", press("look", sid="XX1", token=TOKEN), 400, "starts with AC and has 34 characters")
says("so does an Auth Token", press("look", sid=SID, token="abc"), 400, "32 letters and digits")
says("a wrong token is told", press("look", sid=SID, token=uuid.uuid4().hex), 400, "Copy both again")
says("an account without a number for texts", press("look", sid=bare, token=TOKEN), 400, "No number in this account can send texts")
says("a suspended account", press("look", sid=gone, token=TOKEN), 400, "suspended your account")
code, v = press("look", sid=" " + SID + " ", token=TOKEN)
check("the numbers that can text are listed, and which of them is used elsewhere", code == 200 and [(n["text"], n["kind"], n["busy"]) for n in v["numbers"]] ==
      [("(833) 555-0142", "Toll-free", False), ("(727) 555-0100", "Local", False), ("(727) 555-0101", "Local", True)], v)
check("looking keeps nothing", sql(f"select count(*) from connections where space='{space}'") == "0")
says("connecting asks for a number", press("connect", sid=SID, token=TOKEN), 400, "Choose a number")
code, v = press("connect", sid=SID, token=TOKEN, number=pn[LOCAL])
hook = url + "/text-hook?s=" + space
check("connected, but not on before a text arrived", code == 200 and v["card"]["state"] == "waiting" and v["card"]["why"] == "test" and "Send yourself a test text" in v["card"]["line"], v)
account()
at_twilio = lambda number: next(n for n in accounts[SID]["numbers"] if n["sid"] == pn[number])["sms_url"]
check("the number sends its answers to Relay", at_twilio(LOCAL) == hook, accounts[SID]["numbers"])
check("the token is in no reply, no record and no log", TOKEN not in json.dumps(v) + json.dumps(card()) and TOKEN not in sql("select string_agg(action,'') from audit")
      and TOKEN not in sql(f"select row_to_json(c)::text from connections c where space='{space}'") and TOKEN not in open(os.environ["RELAY_LOG"]).read())
check("a store page's role cannot read it", "permission denied" in subprocess.run(["psql", "-Xd", "relaycoretest", "-c", "set role relay_scoped; select secret from connections"], capture_output=True, text=True).stderr)
d = get(guest, path)
check("the store asks about texts as soon as it is connected", d["texts"]["label"] == "Text me about my booking" and "Sunny's Party sends texts" in d["texts"]["note"] and "STOP to stop" in d["texts"]["note"], d["texts"])
check("nothing about the account is public", SID not in json.dumps(d) and LOCAL not in json.dumps(d))
policy = requests.get(url + "/policies?store=" + prefix).text
check("the policies say what Twilio asks for", all(t in policy for t in ("Msg frequency varies", "Carriers are not liable", "for marketing", "HELP", "STOP")))

# ---- While it waits, yes is kept and nothing goes
early_id, early = booked()
worker()
check("a yes counts before texts are on, and nothing is sent yet", consent(early) == "t" and of(early) == "" and not out(), (consent(early), of(early)))
says("the test wants a phone number", press("test", phone="nope"), 400, "Check the phone number")
mine = phone()
twilio("set", codes={mine[1]: 30034})
code, v = press("test", phone=mine[0])
check("a test that is refused says why", v["card"]["test"]["state"] == "failed" and "not approved this number" in v["card"]["test"]["why"] and v["card"]["why"] == "held", v)
twilio("set", codes={}, later={mine[1]: 30003})
press("test", phone=mine[0])
settle()
check("one that does not arrive says why, and texts stay off", card()["test"]["state"] == "failed" and "phone was off" in card()["test"]["why"] and card()["state"] == "waiting", card())
twilio("set", later={}, callbacks="off")
code, v = press("test", phone=mine[0])
check("sent is not arrived", code == 200 and v["card"]["test"]["state"] == "sent" and v["card"]["state"] == "waiting", v)
code, v = press("arrived")
check("the owner may say that it arrived", v["card"]["state"] == "on", v)
sql(f"update connections set state='waiting',data=data||'{{\"proven\":false}}' where space='{space}' and kind='texts'")
sql(f"delete from texts where space='{space}' and kind='test'")
says("but only after a test", press("arrived"), 409, "Send a test text first")
twilio("set", callbacks="on")
press("test", phone=mine[0])
settle()
v = card()
check("a test that arrived turns texts on", v["state"] == "on" and v["test"]["state"] == "delivered" and v["line"] == "Texts go out from (727) 555-0100 between 9 AM and 6 PM.", v)
send()
check("who agreed while it waited hears of it now", of(early) == "hello:delivered", of(early))
check("with what they agreed to", "you will get texts about your bookings" in out(early[1])[0]["body"] and "STOP to stop" in out(early[1])[0]["body"] and out(early[1])[0]["from"] == LOCAL, out(early[1]))

# ------------------------------------------------------------------ Who gets texts
silent_id, silent = booked(tick=False, first=1, last=2)
move(early_id, "Canceled")
code, v = texts("balance", id=silent_id)
check("staff cannot text somebody who did not agree", code == 409 and "Dana Lee has not agreed to texts." == v["error"], (code, v))
worker(2)
hand_over(silent_id, -3, -1)
worker()
check("no yes, no text, whatever the store does", of(silent) == "" and not out(silent[1]) and consent(silent, "count(*)") == "0", of(silent))
d, waits = request()
worker()
check("a request alone sends nothing: anybody can type a number", of(waits) == "" and consent(waits) == "t", of(waits))
move(d["receipt"], "Reserved")
send()
check("a confirmed booking sends the first text and the confirmation, in that order", of(waits, "kind") == "hello,confirmed" and [("you will get" in m["body"]) for m in out(waits[1])] == [True, False], (of(waits), out(waits[1])))
start = (today + datetime.timedelta(days=5)).strftime("%a, %b %-d")
check("the confirmation says what and when", out(waits[1])[1]["body"] == f"Sunny's Party: booking #{d['receipt']} is confirmed for {start}. Reply STOP to stop.", out(waits[1])[1]["body"])
was = consent(waits, "consent||source||wording")
check("the yes is kept with where and what it said", "Checkout" in was and "Text me about my booking. Sunny's Party sends texts" in was and "You can book without this." in was, was)
again, _ = request(who=waits, first=8, last=9)
check("saying yes again keeps the first date", consent(waits, "consent||source||wording") == was, consent(waits, "consent||source||wording"))
move(again["receipt"], "Reserved")
send()
check("the first text goes once to a number", of(waits, "kind") == "hello,confirmed,confirmed", of(waits, "kind"))
for typed, words in [("", "Check your phone number, or untick texts."), ("555 0101", "Check your phone number"), ("813 555 0101 ext 4", "Check your phone number"),
                     ("+44 7700 900123", "Check your phone number. We only text numbers of our own country"), ("876 555 0142", "Check your phone number. We only text")]:
    r, _ = request(typed=typed, status=400)
    check("a number Relay will not text is refused: " + (typed or "none"), words in r["error"], r)
check("and without the tick any number is fine", request(tick=False, typed="+44 7700 900123")[0]["receipt"])
write(a, "order", c=-1, name="Ali Moss", email="", phone="(813) 555-9001", texts=True, lines=[{"id": tent()["id"], "qty": 1}], start=day(5), end=day(6))
ali = ("", "+18135559001")
check("staff can write down a yes with a new customer", consent(ali, "source||'|'||wording||'|'||by") == f"Added by staff|Said yes when {email} added them|{email}" and of(ali, "kind") == "hello,confirmed", (consent(ali, "source||wording"), of(ali)))
swap, first_one = booked()
send()
edit(order(swap), c=-1, name="Ada Fox", email="", phone="(813) 555-9003", texts=True)
send()
ada = ("", "+18135559003")
check("a booking given to somebody else is confirmed to them", of(ada, "kind") == "hello,confirmed" and of(first_one, "kind") == "hello,confirmed", (of(ada), of(first_one)))
check("and their first text stands with them", rows(f"phone='{ada[1]}'", "customer") == ",".join([str(order(swap)["c"])] * 2), rows(f"phone='{ada[1]}'", "customer"))
r = a.post(url + "/api", json=dict(op="customer", name="Bo", phone="x", texts="on", workspace=space, rev=get(a, "/api")["rev"]))
check("not with a number nobody can read", r.status_code == 400 and "untick texts" in r.text and not any(p["name"] == "Bo" for p in get(a, "/api")["people"]), r.text)
write(a, "customer", name="Cy", phone="(813) 555-9002")
check("and only when they tick it", consent(("", "+18135559002"), "count(*)") == "0")

# ---- What staff see and write down about one customer
look = lambda s, q: (lambda r: (r.status_code, r.json()))(s.get(url + "/texts?" + q))
who = person(silent_id)
code, v = look(a, f"customer={who['id']}")
check("a customer nobody asked", v["answer"] == "ask" and v["list"] == [], v)
says("how they agreed has to be written down", texts("agree", customer=who["id"], phone=who["phone"], how=" "), 400, "Write down how")
says("for the number on the screen", texts("agree", customer=who["id"], phone="1", how="Called"), 409, "phone number changed")
code, v = texts("agree", customer=who["id"], phone=who["phone"], how="Said yes on the phone")
v = look(a, f"customer={who['id']}")[1]
check("then they can get texts", code == 200 and v["answer"] == "yes" and v["wording"] == "Said yes on the phone" and v["by"] == email, v)
texts("refuse", customer=who["id"], phone=who["phone"])
v = look(a, f"customer={who['id']}")[1]
worker()
check("and not once they do not want any", v["answer"] == "no" and v["source"] == "Removed by " + email and not out(silent[1]), (v, of(silent)))
check("a text that waited for them says why it did not go", "hello:skipped" in of(silent) and rows(f"phone='{silent[1]}' and state='skipped'", "detail") == "They do not want texts.", of(silent, "kind||state||detail"))
texts("agree", customer=who["id"], phone=who["phone"], how="Changed their mind")
check("they may change their mind", look(a, f"customer={who['id']}")[1]["answer"] == "yes" and of(silent).count("hello:queued") == 1, of(silent))

# ------------------------------------------------------------------ Each text once
o1, w1 = booked(first=1, last=2)
o2, w2 = booked(first=3, last=4)
send()
worker(4)
settle()
check("the day before, once, after five rounds", of(w1, "kind") == "hello,confirmed,tomorrow,balance", of(w1))
check("it says when and whom to call", out(w1[1])[2]["body"].startswith("Sunny's Party: your pickup is tomorrow, ") and "Questions? Call (727) 555-0100." in out(w1[1])[2]["body"], out(w1[1])[2]["body"])
check("the balance, the days before that the owner chose", of(w2, "kind") == "hello,confirmed,balance", of(w2))
body = out(w2[1])[-1]["body"]
link = re.search(r"Pay here: (http\S+/balance\?store=\S+#(\d+)\.([0-9A-Za-z]{12})) Reply STOP", body)
check("with a short link", link and f"$200 is still due for booking #{o2}." in body, body)
r = requests.post(url + "/pay", json=dict(op="balance", slug=prefix, id=o2, key=link[3]), headers={"Origin": url}) if link else None
check("that opens their booking", r is not None and r.status_code == 200, r and r.text)
check("but not in the history", "[link]" in rows(f"phone='{w2[1]}' and kind='balance'", "body") and link[3] not in rows("true", "body"), rows(f"phone='{w2[1]}' and kind='balance'", "body"))
hand_over(o1, -2, -1)
worker(3)
settle()
check("a late return, once", of(w1, "kind").endswith("overdue") and of(w1, "kind").count("overdue") == 1 and "was due back" in out(w1[1])[-1]["body"], of(w1))
dates(o1, -3, -2)
sql(f"update orders set record=record||'{{\"delivery\":true}}' where space='{space}' and id={o1}")
worker()
check("not for what the store collects itself", of(w1, "kind").count("overdue") == 1, of(w1))
o = order(o2)
edit(o, start=day(6), end=day(7))
send()
check("new dates are told, the same ones are not", of(w2, "kind").count("confirmed") == 2 and (today + datetime.timedelta(days=6)).strftime("%b %-d") in out(w2[1])[-1]["body"], out(w2[1])[-1])
edit(order(o2), note="Side gate")
worker()
check("a note is no news", of(w2, "kind").count("confirmed") == 2, of(w2))
edit(order(o2), start=day(7), end=day(8))
edit(order(o2), start=day(8), end=day(9))
check("a text that waits is replaced by the newer one", rows(f"phone='{w2[1]}' and state='queued'", "about") == f"{day(8)}//{day(9)}/", rows(f"phone='{w2[1]}'", "about"))
edit(order(o2), start=day(6), end=day(7))
send()
check("and moved back to what they know, nothing goes", of(w2, "kind").count("confirmed") == 2, of(w2, "kind||coalesce(about,'')"))

# ---- A name that is a link, and texts that were erased meanwhile
press("save", kind="confirmed", text="Hi {first_name}, booking #{booking_number} is confirmed for {start}.")
told = {}
for name in ("evil.example/win now", "www.evil.example", "x" * 60, "J.R. Lee", "Zoë"):
    d, w = request(name=name)
    move(d["receipt"], "Reserved")
    send()
    told[name] = out(w[1])[-1]["body"].split(", booking")[0].removeprefix("Sunny's Party: ")
check("a link somebody types as a name is not texted", list(told.values()) == ["Hi", "Hi", "Hi", "Hi J.R.", "Hi Zoë"], told)
press("save", kind="confirmed", text="{store_name}: booking #{booking_number} is confirmed for {start}.")
n_id, nw = booked()
send()
n_new, home = phone(), order(n_id)["c"]
write(a, "customer", id=home, name="Dana Lee", email=person(n_id)["email"], phone=n_new[0])
sql(f"insert into text_consents(space,phone,consent,source,wording) values('{space}','{n_new[1]}',now(),'Checkout','x')")
edit(order(n_id), start=day(7), end=day(8))
send()
sql(f"delete from texts where space='{space}' and phone='{nw[1]}'")  # what erasing another customer with the old number does
edit(order(n_id), start=day(9), end=day(10))
send()
check("a change is told although older texts were erased", len([m for m in out(n_new[1]) if "is confirmed for" in m["body"]]) == 2, out(n_new[1]))

# ---- Two workers, a line that goes dead, a worker that dies
many = [booked()[1] for _ in range(4)]
soon()
running = [subprocess.Popen(["node", "server/worker.mjs", "--once"], env={**os.environ, "RELAY_RUNTIME": "1"}, stderr=subprocess.DEVNULL, stdout=subprocess.DEVNULL) for _ in range(3)]
[p.wait() for p in running]
settle()
check("three workers at once send each text once", all(len(out(w[1])) == 2 for w in many), [len(out(w[1])) for w in many])


def once(mode, name, tries=3, **kw):
    """A booking whose confirmation meets this. The first text is out of the way."""
    oid, who = booked()
    sql(f"update texts set state='skipped' where space='{space}' and phone='{who[1]}' and kind='confirmed'")
    send()
    sql(f"update texts set state='queued',detail=null,due=now() where space='{space}' and phone='{who[1]}' and kind='confirmed'")
    seen = len(out(who[1]))
    twilio("set", mode=mode, **kw)
    worker()
    between = of(who)
    twilio("set", mode="ok")
    for _ in range(tries):
        soon()
        send()
    check(name, len(out(who[1])) == seen + 1 and "confirmed:sent" in of(who) + "," or "confirmed:delivered" in of(who) and len(out(who[1])) == seen + 1, (between, of(who), out(who[1])))
    return between, who


between, _ = once("drop", "Twilio took it and the line went dead: one text")
check("it is not taken for sent, nor for failed", "confirmed:sending" in between, between)
once("cut", "the same, and Twilio still tells what became of it: one text")
once("hang", "Twilio took it and never answered: one text", seconds=13)
once("broken", "Twilio took it and answered with a fault: one text")
between, _ = once("lost", "it never reached Twilio: it goes with the next round")
check("and Relay looks before it does", "confirmed:sending" in between, between)
between, _ = once("busy", "Twilio was busy: it goes later")
check("without a doubt whether it went", "confirmed:queued" in between, between)
once("down", "Twilio was down: it goes later")

# Answers nobody can read: one for the text itself, then one for each time Relay asks for the list.
oid, who = booked()
send()
sql(f"update texts set state='queued',provider=null,sent=null,due=now(),body='Sunny''s Party: garbled. Reply STOP to stop.' where space='{space}' and phone='{who[1]}' and kind='confirmed'")
twilio("set", mode="garbled")
for _ in range(4):
    worker()
    soon()
garbled = [m for m in out(who[1]) if "garbled" in m["body"]]
check("while nobody can read Twilio's answers, a text is not sent again", len(garbled) == 1 and "confirmed:sending" in of(who), (garbled, of(who)))
twilio("set", mode="ok")
soon()
send()
check("then it is found on Twilio's list", len([m for m in out(who[1]) if "garbled" in m["body"]]) == 1 and rows(f"phone='{who[1]}' and kind='confirmed'", "provider") == garbled[0]["sid"], of(who))

sql(f"update texts set state='queued',provider=null,sent=null,due=now(),body='Sunny''s Party: test of a worker that dies. Reply STOP to stop.' where space='{space}' and phone='{who[1]}' and kind='confirmed'")
twilio("set", mode="hang", seconds=6)
p = subprocess.Popen(["node", "server/worker.mjs", "--once"], env={**os.environ, "RELAY_RUNTIME": "1"}, stderr=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
end = time.time() + 15
while time.time() < end and not any("worker that dies" in m["body"] for m in out(who[1])):
    time.sleep(.05)
p.kill()
p.wait()
twilio("set", mode="ok")
check("the worker died after Twilio took the text", "confirmed:sending" in of(who), of(who))
worker()
check("nobody touches it for a minute", "confirmed:sending" in of(who), of(who))
soon()
twilio("set", mode="silent")
worker()
check("while Twilio does not show its list, nothing is sent again", "confirmed:sending" in of(who), of(who))
twilio("set", mode="ok")
soon()
send()
worker()
sent = [m for m in out(who[1]) if "worker that dies" in m["body"]]
check("then it is found there, and never sent twice", len(sent) == 1 and rows(f"phone='{who[1]}' and kind='confirmed'", "provider") == sent[0]["sid"], (sent, of(who)))

# A slow Twilio is the worker's business, never a customer's.
booked()
twilio("set", mode="hang", seconds=9)
soon()
p = subprocess.Popen(["node", "server/worker.mjs", "--once"], env={**os.environ, "RELAY_RUNTIME": "1"}, stderr=subprocess.DEVNULL, stdout=subprocess.DEVNULL)
time.sleep(2.5)
began = time.time()
d, _ = request()
took = time.time() - began
began = time.time()
move(d["receipt"], "Reserved")
took = (took, time.time() - began)
check("while Twilio hangs, booking and confirming take no longer", p.poll() is None and max(took) < 1.5, took)
p.wait()
twilio("set", mode="ok")
[(soon(), send()) for _ in range(2)]

# ------------------------------------------------------------------ Hours, and what is not true any more
zone(23)
night_id, night = booked()
gone_id, gone_who = booked()
worker()
due = rows(f"phone='{night[1]}' and kind='confirmed'", "extract(hour from due at time zone (select prefs->>'zone' from spaces where id=space))||':'||extract(minute from due)")
check("at night texts wait for the morning", of(night) == "hello:queued,confirmed:queued" and due == "9:0", (of(night), due))
v = look(a, f"order={night_id}")[1]
check("the order says until when", [m["due"] for m in v["list"]] == ["9:00 AM"], v["list"])
move(gone_id, "Canceled")
at_noon()
soon()
send()
check("in the morning they go", of(night) == "hello:delivered,confirmed:delivered", of(night))
check("but not about a booking that was canceled meanwhile", rows(f"phone='{gone_who[1]}' and kind='confirmed'", "state||':'||detail") == "skipped:The booking was canceled first.", of(gone_who, "kind||state||coalesce(detail,'')"))
paid_id, paid = booked(first=2, last=3)
sql(f"update texts set state='skipped' where space='{space}' and phone='{paid[1]}'")
back_id, back = booked(first=2, last=3)
sql(f"update texts set state='skipped' where space='{space}' and phone='{back[1]}'")
some_id, some = booked(first=2, last=3)
sql(f"update texts set state='skipped' where space='{space}' and phone='{some[1]}'")
subprocess.run(["node", "-e", "const {pool,tx,one}=await import('./server/db.mjs');const {remind}=await import('./server/emails.mjs');await tx(async c=>remind(c,await one(c,'select * from spaces where id=$1 for update',process.argv[1])));await pool.end()", "--input-type=module", space], check=True, env={**os.environ, "NODE_NO_WARNINGS": "1"})
write(a, "payment", id=paid_id, amount=20000, method="Cash")
write(a, "payment", id=back_id, amount=20000, method="Cash")
write(a, "payment", id=back_id, amount=20000, method="Cash", refund=True)
write(a, "payment", id=some_id, amount=5000, method="Cash")
send()
check("a balance that was paid in part meanwhile names the rest", "$150 is still due" in rows(f"phone='{some[1]}' and kind='balance'", "body") and any("$150 is still due" in str(m) for m in out(some[1])), (of(some), out(some[1])))
check("nor a balance that was paid", rows(f"phone='{paid[1]}' and kind='balance'", "state||':'||detail") == "skipped:The balance was paid first.", of(paid, "kind||state||coalesce(detail,'')"))
check("nor for money the store gave back", rows(f"phone='{back[1]}' and kind='balance'", "state").startswith("skipped"), of(back, "kind||state||coalesce(detail,'')"))
old_id, old = booked()
sql(f"update texts set due=now()-interval '25 hours' where space='{space}' and phone='{old[1]}'")
worker()
check("what waited for a day is given up", of(old) == "hello:skipped,confirmed:skipped" and not out(old[1]), of(old, "kind||state||detail"))

# ------------------------------------------------------------------ STOP and what people write
person_text = lambda who, body, to=LOCAL, **more: twilio("text", **{"from": who[1], "to": to, "body": body, **more})
s_id, s = booked(first=1, last=2)
send()
had = len(out(s[1]))
r = person_text(s, "STOP")
check("STOP is taken", r["status"] == 200 and "<Message>" not in r["answer"] and consent(s, "stopped is not null") == "t" and consent(s, "via") == "Replied STOP", (r, consent(s, "via")))
o = order(s_id)
edit(o, start=day(4), end=day(5))
worker(2)
check("nothing more goes, new dates or not", len(out(s[1])) == had, out(s[1])[had:])
v = look(a, f"customer={o['c']}")[1]
check("staff see it", v["answer"] == "stop" and v["number"] == "(727) 555-0100", v)
says("and cannot undo it", texts("agree", customer=o["c"], phone=person(s_id)["phone"], how="They said it was a mistake"), 409, "They have to text START to (727) 555-0100")
d, _ = request(who=s)
move(d["receipt"], "Reserved")
worker()
check("neither can a tick at checkout, which does not say so to a stranger", len(out(s[1])) == had and "STOP" not in json.dumps({k: v for k, v in d.items() if k != "texts"}), out(s[1])[had:])
person_text(s, "Start")
check("START from their phone does", consent(s) == "t" and "Checkout" in consent(s, "source"), consent(s, "source"))
o = order(d["receipt"])
edit(o, start=day(9), end=day(10))
send()
check("and texts go again", len(out(s[1])) > had, of(s))
_, w = booked()
person_text(w, "stop")
worker()
check("STOP also counts for what was waiting to go", of(w, "state||':'||detail") == "skipped:They replied STOP.,skipped:They replied STOP." and not out(w[1]), of(w, "state||':'||coalesce(detail,'')"))
_, w = booked()
send()
sql(f"update texts set state='sending',tried=now(),due=now(),provider=null where space='{space}' and phone='{w[1]}' and kind='confirmed'")
had = [m["body"] for m in out(w[1])]
sql(f"update texts set body='Never got there',tries=1 where space='{space}' and phone='{w[1]}' and kind='confirmed'")
person_text(w, "STOP")
worker(2)
check("and for one of which nobody knows whether it went", "confirmed:skipped" in of(w) and [m["body"] for m in out(w[1])] == had, of(w, "kind||':'||state||':'||coalesce(detail,'')"))
for words in ("Stop texting me please!", "dont text me", "no more messages"):
    _, w = booked()
    send()
    had = len(out(w[1]))
    r = person_text(w, words)
    check("their own words count too: " + words, consent(w, "stopped is not null") == "t" and "you will not get more texts. Reply START" in r["answer"], r)
    worker()
_, w = booked()
send()
mails = owner_mail("Text from Dana Lee")
r = person_text(w, "Can you stop by at 9? I didn't get your text about <the gate> & key")
check("a question is not STOP: owners get it by email", consent(w) == "t" and owner_mail("Text from Dana Lee") == mails + 1 and owner_mail("Relay does not answer texts. Call or text them from your own phone") > 0 and "<Message>" not in r["answer"], r)
check("and it stands in the history", rows(f"phone='{w[1]}' and kind='reply'", "state||':'||body||':'||(customer is not null)").startswith("received:Can you stop by"), of(w))
sid = "SM" + uuid.uuid4().hex
person_text(w, "Hello?", sid=sid), person_text(w, "Hello?", sid=sid)
check("one Twilio delivers twice counts once", rows(f"phone='{w[1]}' and kind='reply'", "body").count("Hello?") == 1 and owner_mail("Hello?") == 1)
for i in range(6):
    person_text(w, "Again " + str(i))
check("somebody who writes a lot does not fill the owner's inbox", owner_mail("Again ") == 3 and rows(f"phone='{w[1]}' and kind='reply'", "body").count("Again") == 6, owner_mail("Again "))
r = person_text(w, "help")
check("HELP says who it is and how to stop", "Sunny&apos;s Party: texts about your booking. Call (727) 555-0100. Reply STOP to stop." in r["answer"], r)
strange = phone()
person_text(strange, "yes")
check("YES from somebody who never agreed is not a yes", consent(strange, "count(*)") == "0", consent(strange, "count(*)"))
person_text(strange, "PARAR", more={"OptOutType": "STOP"})
check("Twilio's own word for STOP counts in any language", consent(strange, "stopped is not null") == "t")
# Twilio blocks them itself. If Relay did not hear of the STOP, the next text tells.
_, w = booked()
send()
account()
sql(f"update connections set data=data where space='{space}'")
hold = accounts[SID]["numbers"]
accounts[SID]["numbers"] = [{**n, "sms_url": ""} for n in hold]
twilio("set", accounts=accounts)
person_text(w, "STOP")
check("a STOP Relay did not hear", consent(w) == "t")
accounts[SID]["numbers"] = hold
twilio("set", accounts=accounts)
o = order(int(rows(f"phone='{w[1]}' and kind='confirmed'", "booking")))
edit(o, start=day(9), end=day(10))
worker()
check("is learned from the next text Twilio refuses", consent(w, "via") == "Replied STOP" and rows(f"phone='{w[1]}' and state='failed'", "detail") == "They replied STOP.", of(w, "kind||state||coalesce(detail,'')"))

# ------------------------------------------------------------------ What Twilio may tell Relay
import base64, hashlib, hmac


def call(fields, token=TOKEN, to=None, change=None, sign=True):
    to = to or hook
    fields = {"AccountSid": SID, "To": LOCAL, "MessageSid": "SM" + uuid.uuid4().hex, "Body": "Hi", **fields}
    text = to + "".join(k + str(fields[k]) for k in sorted(fields))
    given = base64.b64encode(hmac.new(token.encode(), text.encode(), hashlib.sha1).digest()).decode()
    return requests.post(to, data={**fields, **(change or {})}, headers={"X-Twilio-Signature": given} if sign else {}, allow_redirects=False).status_code


_, w = booked()
f = {"From": w[1], "Body": "STOP"}
other = "AC" + uuid.uuid4().hex
check("who does not sign, or signs something else, changes nothing", [call(f, sign=False), call(f, token=uuid.uuid4().hex), call(f, change={"From": "+18135550000"}), call(f, change={"Extra": "1"}),
      call({**f, "AccountSid": other}), call(f, to=url + "/text-hook?s=" + str(uuid.uuid4())), call(f, to=url + "/text-hook?s=x"), call({**f, "Body": "x" * 20000})] == [403] * 8 and consent(w) == "t", consent(w))
sql("update limits set expires=now() where bucket like 'text-hook:%'")
r = requests.post(hook, data=f, headers={"X-Forwarded-For": "203.0.113.9"})
many = {requests.post(hook, data=f, headers={"X-Forwarded-For": "203.0.113.9"}).status_code for _ in range(65)}
check("somebody who keeps trying is slowed down, but the store's STOP still counts", many == {403, 429} and call(f) == 200 and consent(w, "stopped is not null") == "t", many)
check("only POST is answered", requests.get(hook).status_code == 405)
_, w = booked()
twilio("set", callbacks="reversed")
worker()
time.sleep(1)
twilio("set", callbacks="on")
check("Delivered told before Sent stays delivered", of(w) == "hello:delivered,confirmed:delivered", of(w))
ref, provider = rows(f"phone='{w[1]}' and kind='confirmed'", "ref::text"), rows(f"phone='{w[1]}' and kind='confirmed'", "provider")
call({"MessageSid": "SM" + uuid.uuid4().hex, "MessageStatus": "failed", "ErrorCode": 30003}, to=hook + "&t=" + ref)
call({"MessageSid": provider, "MessageStatus": "sent"}, to=hook + "&t=" + ref)
check("what is told about another message, or late, changes nothing", of(w) == "hello:delivered,confirmed:delivered", of(w))
twilio("set", later={"+18135559777": 30007})
write(a, "order", c=-1, name="Kit", email="", phone="813-555-9777", texts=True, lines=[{"id": tent()["id"], "qty": 1}], start=day(5), end=day(6))
send()
check("one that did not arrive says why", rows("phone='+18135559777' and state='failed'", "detail").startswith("The phone company blocked it as spam."), rows("phone='+18135559777'", "kind||state||coalesce(detail,'')"))

# ------------------------------------------------------------------ On our way, and the balance by hand
route = dict(delivery=True, address="12 Harbour St", zip="33701")
del_id, dw = booked(first=1, last=2, **route)
quiet_id, qw = booked(tick=False, first=1, last=2, **route)
later_id, lw = booked(first=4, last=5, **route)
send()
crew = staff["Crew"]
d = get(crew, "/api")
check("a crew hears whom it can text, and nothing else about texts", f"{del_id}/out" in d["onway"]["can"] and not any(k.startswith((f"{quiet_id}/", f"{later_id}/")) for k in d["onway"]["can"])
      and not re.search(r"twilio|consent|Reply STOP", json.dumps(d), re.I) and d["workspace"].get("texts") is None, d["onway"])
check("the office gets the same", f"{del_id}/out" in get(a, "/api")["onway"]["can"])
had = len(out(dw[1]))
pressed = []
threads = [threading.Thread(target=lambda s: pressed.append(texts("onway", s=s, id=del_id, leg="out")), args=(s,)) for s in (crew, a, staff["Clerk"])]
[t.start() for t in threads], [t.join() for t in threads]
check("three people press at once: one text", len(out(dw[1])) == had + 1 and all(c == 200 for c, _ in pressed) and out(dw[1])[-1]["body"] == "Sunny's Party: we are on our way to set up your rental. Reply STOP to stop.", (pressed, out(dw[1])[had:]))
code, v = texts("onway", s=crew, id=del_id, leg="out")
check("and everybody reads when", code == 200 and re.fullmatch(r"1?\d:\d\d [AP]M", v["sent"]["at"]) and "why" not in v["sent"] and len(out(dw[1])) == had + 1, v)
check("so does the run sheet", get(crew, "/api")["onway"]["sent"][str(del_id)]["out"]["state"] in ("sent", "delivered"))
check("it is only worth half an hour", out(dw[1])[-1]["validity"] == "1800")
says("not before the day before", texts("onway", id=later_id, leg="out"), 409, "no stop to be on the way to today")
says("nor to collect what was not delivered", texts("onway", id=del_id, leg="back"), 409, "no stop")
says("nor to somebody who did not agree", texts("onway", id=quiet_id, leg="out"), 409, "has not agreed to texts")
hand_over(del_id, -1, 0)
code, v = texts("onway", s=crew, id=del_id, leg="back")
check("collecting has a text of its own", code == 200 and out(dw[1])[-1]["body"].startswith("Sunny's Party: we are on our way to collect the equipment."), (v, out(dw[1])[-1]))
says("a crew does not read why somebody gets no texts", texts("onway", s=crew, id=quiet_id, leg="out"), 409, "Relay cannot text this customer. Text them from your own phone.")
# ---- The same on a phone, in a browser (connections-walk.mjs)
van_id, vw = booked(first=1, last=2, name="Wanda Van", **route)
send()
dates(van_id, 0, 1)
walker = phone()
v = browse("texts", a, crew=signed(crew), order=van_id, names=dict(customer="Wally Walk", phone=walker[0]))
check("the walk through the texts gets to its end, without an error on a page", "stopped" not in v and v["problems"] == [], v)
check("the tick for texts starts empty, and what they agree to stands below it", v.get("ticked") is False and v["agreesTo"].startswith("Text me about my booking. Sunny's Party sends texts") and "You can book without this." in v["agreesTo"], v)
check("a number Relay does not text is refused beside that tick", v.get("refused", "").startswith("Check your phone number. We only text numbers of our own country"), v)
check("another number needs a yes of its own, and that one is kept", v.get("kept") is False and consent(walker) == "t", (v.get("kept"), consent(walker)))
check("a store without a logo has its letter on the last screen too", v.get("head") == ["S", "Request received", True] and v.get("shop") == [0, []], (v.get("head"), v.get("shop")))
check("on a phone the owner sees every detail that can go into a text", v.get("details") == ["First name", "Store name", "Booking number", "Start", "End", "Your phone number"] and v["card"] == [0, []] and v.get("put", "").count("{store_name}") == 2, v)
check("the crew says with one press that it is on the way, and reads when it did", re.fullmatch(r"Texted 1?\d:\d\d [AP]M", v.get("told", "")) and v.get("van") == [0, []] and "we are on our way to set up your rental." in out(vw[1])[-1]["body"], (v.get("told"), v.get("van"), out(vw[1])[-1:]))
check("the office reads on the order what was sent", v.get("history", "").startswith("On our way") and "Sunny's Party: we are on our way to set up your rental." in v["history"] and v.get("order") == [0, []], (v.get("history"), v.get("order")))
# A store sends 50 first texts a day, and the checks below need all that are left.
sql(f"update texts set created=created-interval '2 days' where space='{space}' and kind='hello' and phone in ('{vw[1]}','{walker[1]}')")
# ---- With the store's own words
write(a, "words", words={"booking": "event", "bookings": "events"})
v = card()
check("the page reads as the text will", v["sample"]["task"] == "set up your event" and v["kinds"]["onway"]["text"] == "{store_name}: we are on our way to {task}." and not v["kinds"]["onway"]["edited"], (v["sample"], v["kinds"]))
own_id, _ = booked(who=dw, first=1, last=2, **route)
send()
code, v = texts("onway", s=crew, id=own_id, leg="out")
check("on our way says what this store calls a booking", code == 200 and out(dw[1])[-1]["body"] == "Sunny's Party: we are on our way to set up your event. Reply STOP to stop.", (v, out(dw[1])[-1:]))
check("what was sent before reads as it did", of(dw, "body").count("set up your rental") == 1, of(dw, "body"))
write(a, "words", words={})
check("and the standard words are back", card()["sample"]["task"] == "set up your rental")
lost_id, lost = booked(first=1, last=2, **route)
send()
had = len(out(lost[1]))
says("asking how a text fares sends none", texts("onway", s=crew, id=lost_id, leg="out", look=True), 404, "Nothing was sent")
says("nor can the balance be asked for like that", texts("balance", id=lost_id, look=True), 400, "Invalid action")
check("really none", len(out(lost[1])) == had, out(lost[1])[had:])
twilio("set", later={lost[1]: 30003})
code, v = texts("onway", s=crew, id=lost_id, leg="out")
check("one that went is sent for now", code == 200 and v["sent"]["state"] == "sent", v)
settle()
code, v = texts("onway", s=crew, id=lost_id, leg="out", look=True)
check("and seconds later the crew can hear that it did not arrive", code == 200 and v["sent"]["state"] == "failed" and "why" not in v["sent"], v)
check("without a second one", len(out(lost[1])) == had + 1, out(lost[1])[had:])
twilio("set", later={})
write(a, "settings", **{**settings, "crews": json.dumps([{"name": "North", "color": 0, "size": 2}, {"name": "South", "color": 1, "size": 2}])})
crews = get(a, "/api")["settings"]["crews"]
north = next(c["id"] for c in crews if c["name"] == "North")
sql(f"update roles set crew='{north}' where space='{space}' and kind='Crew'")
says("a crew texts for its own stops alone", texts("onway", s=crew, id=del_id, leg="back"), 404, "Order unavailable")
sql(f"update roles set crew=null where space='{space}' and kind='Crew'")
# Around midnight in London the store where it is 11 in the evening may have another date.
off = ((datetime.datetime.now(datetime.timezone.utc) + datetime.timedelta(hours=zone(23))).date() - today).days
late_id, late = booked(first=off + 1, last=off + 2, **route)
code, v = texts("onway", id=late_id, leg="out")
check("the button does not wait for the morning", code == 200 and len(out(late[1])) == 1, (v, of(late)))
at_noon()
b_id, bw = booked(first=9, last=10)
send()
keys = len(order(b_id).get("payKeys") or [])
code, v = texts("balance", id=b_id)
body = out(bw[1])[-1]["body"]
m = re.search(r"#(\d+)\.(\w{12}) ", body)
check("the balance by hand", code == 200 and "$200 is still due" in body and m, body)
r = requests.post(url + "/pay", json=dict(op="balance", slug=prefix, id=b_id, key=m[2]), headers={"Origin": url})
check("its link works", r.status_code == 200, r.text)
texts("balance", id=b_id), texts("balance", id=b_id)
check("once a day, however often it is pressed", len([m for m in out(bw[1]) if "still due" in m["body"]]) == 1)
write(a, "payment", id=b_id, amount=20000, method="Cash")
v = look(a, f"order={b_id}")[1]
check("and is not offered once it is paid", v["balance"] is False, v["balance"])

# ------------------------------------------------------------------ Who may do what
table = {
    "Owner": (200, 200, 200, 200, 200), "Manager": (200, 403, 200, 200, 200), "Clerk": (403, 403, 200, 200, 200),
    "Crew": (403, 403, 403, 403, 200), "Viewer": (403, 403, 200, 403, 403), None: (401, 401, 401, 401, 401),
}
got = {}
for role in table:
    s = staff.get(role) or new()
    p = person(b_id)
    got[role] = (s.get(url + "/connections").status_code, press("save", s=s, kind="onway", on=True)[0], s.get(url + "/texts?order=" + str(b_id)).status_code,
                 texts("agree", s=s, customer=p["id"], phone=p["phone"], how="Asked")[0], texts("onway", s=s, id=del_id, leg="back")[0])
check("each role sees and does its own part", got == table, got)
check("a manager does not see the card", card(staff["Manager"]) is None, card(staff["Manager"]))
check("another website cannot press anything", requests.post(url + "/texts", json=dict(op="balance", id=b_id, space=space), headers={"Origin": "https://evil.example"}, cookies=a.cookies).status_code == 403)
says("a page about another business cannot either", (lambda r: (r.status_code, r.json()))(a.post(url + "/texts", json=dict(op="balance", id=b_id, space=str(uuid.uuid4())))), 409, "Workspace changed")

# ------------------------------------------------------------------ The owner's own words
says("unknown fields are refused", press("save", kind="onway", text="We are {near}"), 400, "{near} is not a field Relay knows.")
says("and words that make too many texts", press("save", kind="onway", text="ж" * 250), 400, "Keep it to 3 texts")
says("and short links", press("save", kind="onway", text="bit.ly/x"), 400, "Phone companies block short links")
says("there are no other kinds", press("save", kind="hello", text="Hi"), 400, "Choose a text")
code, v = press("save", kind="confirmed", text="Hi {first_name}, you’re booked for {start}.")
check("their own words are kept", v["card"]["kinds"]["confirmed"] == {"on": True, "text": "Hi {first_name}, you're booked for {start}.", "edited": True}, v)
_, w = booked()
send()
check("and used, with the store's name in front", out(w[1])[-1]["body"].startswith("Sunny's Party: Hi Dana, you're booked for "), out(w[1])[-1])
press("save", kind="confirmed", on=False)
_, w = booked()
send()
check("a text that is switched off does not go", of(w, "kind") == "hello" and card()["kinds"]["confirmed"]["edited"], of(w))
press("save", kind="confirmed", on=True, text="{store_name}: booking #{booking_number} is confirmed for {start}.")
check("the standard words are nobody's own", card()["kinds"]["confirmed"]["edited"] is False)
press("settings", call="")
_, w = booked(first=1, last=2)
send()
check("without a number to call, no text says to", "Call" not in "".join(m["body"] for m in out(w[1])) and "is tomorrow" in out(w[1])[2]["body"], out(w[1]))
says("a number to call has to be one", press("settings", call="soon"), 400, "Check the phone number")
press("settings", call="(727) 555-0100")

# ------------------------------------------------------------------ A store that has ended or is suspended
# Its owner cannot say any more that a rental came back, and nobody can pay there.
back_id, bk = booked(first=1, last=2)
send()
hand_over(back_id, -2, -1)
new_id, nk = booked()
ended = {"a trial that is over": "state='trialing',trial=now()-interval '1 day'", "a suspended store": "suspended=true", "a payment that failed for too long": "state='past_due',grace=now()-interval '1 day'"}
for name, change in ended.items():
    was = sql(f"select format('state=%L,trial=%L,grace=%L,suspended=%L',state,trial,grace,suspended) from spaces where id='{space}'")
    had = len(out())
    sql(f"update spaces set {change} where id='{space}'")
    soon()
    worker(2)
    check(name + " texts nobody", len(out()) == had and "overdue" not in of(bk) and of(nk) == "hello:queued,confirmed:queued", (out()[had:], of(bk), of(nk)))
    pressed = {op: press(op, **kw)[0] for op, kw in dict(look={}, connect={"number": pn[LOCAL]}, test={"phone": mine[0]}).items()}
    check("and nothing is set up there", set(pressed.values()) == {402}, pressed)
    if "suspended" not in change:
        check("its card says so", "Open Business to bring it back" in card()["line"], card())
    check("STOP counts there too", person_text(bk, "STOP")["status"] == 200 and consent(bk, "stopped is not null") == "t" and person_text(bk, "START")["status"] == 200)
    sql(f"update spaces set {was} where id='{space}'")
soon()
send()
check("back again, what is still true goes", of(nk) == "hello:delivered,confirmed:delivered" and "overdue:delivered" in of(bk), (of(nk), of(bk)))
move(back_id, "Returned")

# ------------------------------------------------------------------ Paused, broken and mended
press("pause", on=True)
check("paused, nobody is asked", card()["state"] == "paused" and get(guest, path)["texts"] is None and get(a, "/api")["onway"] is None, card())
_, w = booked()
worker()
check("and nothing goes", of(w) == "" and not out(w[1]))
says("the button says so", texts("balance", id=again["receipt"]), 409, "Texts are paused")
person_text(waits, "STOP")
check("STOP counts all the same", consent(waits, "stopped is not null") == "t")
person_text(waits, "START")
press("pause", on=False)
check("and on again", card()["state"] == "on", card())

held_id, held = booked()
drop_id, dropped = booked()
calls = owner_mail("Texts: needs attention")
new_token = uuid.uuid4().hex
account(token=new_token)
soon()
worker(2)
v = card()
check("a token that no longer works: the card says what to do", v["state"] == "problem" and "no longer accepts your Auth Token" in v["line"] and v["needs"] == "token", v)
check("the owner hears it once", owner_mail("Texts: needs attention") == calls + 1, owner_mail("Texts: needs attention"))
check("the menu shows it", get(a, "/api")["workspace"]["connections"]["trouble"] == ["Texts"], get(a, "/api")["workspace"]["connections"])
check("and the texts wait", of(held) == "hello:queued,confirmed:queued" and not out(held[1]), of(held))
move(drop_id, "Canceled")
says("a wrong new token is told", press("connect", token=uuid.uuid4().hex), 400, "Copy both again")
code, v = press("connect", token=new_token)
check("the new token is all it takes", code == 200 and v["card"]["state"] == "on" and v["card"]["sid"] == SID, v)
TOKEN = new_token
soon()
send()
check("what is still true goes, the canceled one does not", of(held) == "hello:delivered,confirmed:delivered" and "confirmed:skipped" in of(dropped) and not any("confirmed for" in m["body"] for m in out(dropped[1])), (of(held), of(dropped)))
account(numbers=[n for n in accounts[SID]["numbers"] if n["sid"] != pn[LOCAL]])
_, w = booked()
send()
check("a number that left the account", card()["state"] == "problem" and "not in your Twilio account any more" in card()["line"] and card()["needs"] == "number", card())
code, v = press("look")
check("another one can be chosen without the token", code == 200 and [n["text"] for n in v["numbers"]] == ["(833) 555-0142", "(727) 555-0101"], v)

# ---- A toll-free number has to be approved
pending = lambda status, **kw: account(verifications={pn[FREE]: [{"status": status, "date_created": "2026-01-01T00:00:00Z", **kw}] if status else []})
pending("")
code, v = press("connect", number=pn[FREE])
check("a toll-free number nobody asked about", v["card"]["why"] == "unasked" and "Fill in its form" in v["card"]["line"], v)
pending("IN_REVIEW")
code, v = press("check")
check("one that Twilio is checking", v["card"]["state"] == "waiting" and v["card"]["line"].startswith("Twilio is checking your number."), v)
press("test", phone=mine[0])
settle()
check("a test alone does not turn it on", card()["state"] == "waiting", card())
pending("TWILIO_REJECTED", rejection_reason="The website could not be opened.")
due_now = lambda: sql(f"update connections set due=now() where space='{space}' and kind='texts'")
check("Relay looks again by itself", sql(f"select due between now()+interval '5 hours' and now()+interval '7 hours' from connections where space='{space}' and kind='texts'") == "t")
due_now()
worker()
check("one that was refused says why", card()["state"] == "problem" and "Twilio did not approve this number: The website could not be opened. Correct the form in Twilio." == card()["line"], card())
pending("TWILIO_APPROVED")
due_now()
had = owner_mail("Texts are on")
worker(2)
check("approved turns texts on and tells the owner once", card()["state"] == "on" and owner_mail("Texts are on") == had + 1, (card()["state"], owner_mail("Texts are on"), had))
account(type="Trial")
had = owner_mail("Texts have stopped for now")
due_now()
sql(f"update connections set data=data||'{{\"trial\":true}}' where space='{space}' and kind='texts'")
worker(2)
check("texts that stop by themselves: the owner hears it once", card()["state"] == "waiting" and owner_mail("Texts have stopped for now") == had + 1, (card()["state"], owner_mail("Texts have stopped")))
press("check")
check("a trial account is never on", card()["state"] == "waiting" and "still a trial" in card()["line"], card())
tried = len(out(mine[1]))
twilio("set", mode="drop")
press("test", phone=mine[0])
twilio("set", mode="ok")
for _ in range(2):
    soon()
    send()
check("a test Twilio put its own words in front of is found, not sent again", len(out(mine[1])) == tried + 1 and rows("kind='test' and state='sending'") == "", out(mine[1])[tried:])
account(type="Full")
press("check")
check("until it is upgraded", card()["state"] == "on")
account(status="suspended")
press("check")
check("a suspended account", card()["state"] == "problem" and "suspended your account" in card()["line"], card())
account(status="active")
due_now()
worker()
check("mends itself once Twilio lets it", card()["state"] == "on", card())

# ------------------------------------------------------------------ Nobody can use a store to text strangers
sql(f"delete from limits where bucket like 'hello:%'")
sql(f"update texts set created=created-interval '2 days' where space='{space}' and kind='hello'")  # those of today would count
ip = {"X-Forwarded-For": "198.51.100.7"}
s = new()
s.headers.update(ip)
typed = [booked(s=s)[1] for _ in range(5)]
send()
got = [of(w, "kind||':'||state").split(",")[0] for w in typed]
check("one visitor with many numbers gets three of them a first text", got == ["hello:delivered"] * 3 + ["hello:skipped"] * 2, got)
sql(f"insert into texts(id,space,phone,kind,body,state) select 'many/'||'{space}'||n,'{space}','+1','hello','','sent' from generate_series(1,(select 50-count(*) from texts where space='{space}' and kind='hello' and state<>'skipped' and created>now()-interval '1 day')::int) n")
_, w = booked()
worker(2)
check("a store sends 50 first texts a day, and its owner hears of it once", "hello" not in of(w) and owner_mail("Many people agreed to texts today") == 1, (of(w), owner_mail("Many people agreed")))
sql(f"delete from texts where id like 'many/{space}%'")

# ---- Twelve people book at the same moment. The server has eight lines to the database.
people, took = [phone() for _ in range(12)], []


def at_once(who):
    began = time.time()
    r = new().post(url + path, json=dict(op="request", lines=[dict(tent(), qty=1)], start=day(5), end=day(6), name="Dana Lee", email="many-" + uuid.uuid4().hex[:8] + "@example.com",
                                         phone=who[0], texts="on"), headers={"X-Forwarded-For": "203.0.113." + who[1][-2:].lstrip("0")})
    took.append((r.status_code, round(time.time() - began, 2)))


threads = [threading.Thread(target=at_once, args=(who,)) for who in people]
[t.start() for t in threads], [t.join() for t in threads]
check("twelve at once all get their booking, and nobody waits", {c for c, _ in took} == {200} and max(t for _, t in took) < 4 and all(consent(w) == "t" for w in people), took)

# ------------------------------------------------------------------ Signed-in customers
visitor = new()
cust = "cust-" + prefix + "@example.com"
post(visitor, "register", path, name="Robin Vale", email=cust, password="long-enough-pw", consent="on")
rv = phone()
d = get(visitor, path)
check("a new account said nothing about texts", d["profile"]["texts"] == {"on": False, "stopped": ""}, d["profile"]["texts"])
says("a tick needs a number there too", (lambda r: (r.status_code, r.json()))(visitor.post(url + path, json=dict(op="profile", name="Robin Vale", phone="", texts=True))), 400, "Check your phone number")
post(visitor, "profile", path, name="Robin Vale", phone=rv[0], texts=True)
check("their tick is kept with where", get(visitor, path)["profile"]["texts"]["on"] and consent(rv, "source") == "My bookings", consent(rv, "source"))
post(visitor, "profile", path, name="Robin V", phone=rv[0], texts=False)
check("taking it out counts", not get(visitor, path)["profile"]["texts"]["on"] and consent(rv, "via") == "My bookings")
post(visitor, "profile", path, name="Robin V", phone=rv[0])
check("a page without the box changes nothing", consent(rv, "via") == "My bookings")
post(visitor, "profile", path, name="Robin V", phone=rv[0], texts=True)
check("a new tick counts again", consent(rv) == "t")
person_text(rv, "STOP", to=FREE)
v = get(visitor, path)["profile"]["texts"]
check("after STOP they read how to undo it", v == {"on": False, "stopped": "(833) 555-0142"}, v)
person_text(rv, "START", to=FREE)
nw = phone()
r = visitor.post(url + path, json=dict(op="request", lines=[dict(tent(), qty=1)], start=day(5), end=day(6), phone=nw[0], texts="on"))
move(r.json()["receipt"], "Reserved")
send()
check("the number they tick at checkout is the one that is used", get(visitor, path)["profile"]["phone"] == nw[0] and "confirmed" in of(nw) and r.json()["profile"]["texts"]["on"], (of(nw), r.json()["profile"]))

# A number typed by somebody who does not have that phone. Vic agreed at checkout as a guest.
box = lambda s: get(s, path)["profile"]["texts"]
v_id, vic = booked()
mallory = new()
post(mallory, "register", path, name="Mal Lory", email="mal-" + prefix + "@example.com", password="long-enough-pw", consent="on")
save = lambda s, who, **kw: post(s, "profile", path, name="Somebody", phone=who[0], **kw)
save(mallory, vic)
check("whoever types the number of somebody else does not learn that it gets texts", box(mallory) == {"on": False, "stopped": ""}, box(mallory))
save(mallory, vic, texts=False)
check("and leaving the box empty does not switch those texts off", consent(vic) == "t", consent(vic, "via"))
save(mallory, vic, texts=True)
check("a tick of their own shows", box(mallory) == {"on": True, "stopped": "", "start": "(833) 555-0142"}, box(mallory))
save(mallory, vic, texts=False)
check("taking it back leaves the other person's yes alone", not box(mallory)["on"] and consent(vic, "source") == "Checkout" and consent(vic) == "t", consent(vic, "said"))
m_id = request(tick=False, who=vic, s=mallory)[0]["receipt"]
move(m_id, "Reserved")
send()
before = of(vic, "kind").count("confirmed")
edit(order(v_id), start=day(6), end=day(7))
send()
check("texts about the other person's booking go on, and none about theirs", of(vic, "kind").count("confirmed") == before + 1 and rows(f"booking={m_id}") == "", (before, of(vic)))
seen = look(a, f"customer={order(m_id)['c']}")[1]
check("the store sees who does not want them", (seen["answer"], seen["source"]) == ("no", "My bookings") and look(a, f"customer={order(v_id)['c']}")[1]["answer"] == "yes", seen)
person_text(vic, "STOP", to=FREE)
save(mallory, vic, texts=True)
hidden = box(mallory)
clean = phone()
save(mallory, clean, texts=True)
check("a number that had replied STOP reads like any other, and stays stopped", hidden == box(mallory) and hidden["on"] and consent(vic, "via") == "Replied STOP", (hidden, box(mallory)))
save(mallory, clean, texts=False)
check("a yes that was theirs alone goes with them", consent(clean, "via") == "My bookings", consent(clean, "said"))

# Twilio sends an old one again.
twice = phone()
at_free = {"From": twice[1], "To": FREE, "MessageSid": "SM" + uuid.uuid4().hex, "Body": "START"}
again = lambda **kw: call({**at_free, **kw}, token=TOKEN)  # the store has a new one by now
check("START counts", again() == 200 and consent(twice) == "t")
check("then STOP", again(MessageSid="SM" + uuid.uuid4().hex, Body="STOP") == 200 and consent(twice) == "f")
check("the same START again changes nothing", again() == 200 and consent(twice) == "f", consent(twice, "said"))

# ------------------------------------------------------------------ Five thousand bookings
# Their numbers are far from those above, whose texts Relay remembers.
kept = sql(f"select core_load(id,data) from spaces where id='{space}'")
sql(f"""update spaces set data=core_load(id,data)||jsonb_build_object(
  'people',(select jsonb_agg(jsonb_build_object('id',n,'name','Person '||n,'email','p'||n||'@example.com','phone','(904) 555-'||lpad(n::text,4,'0'))) from generate_series(1,5000) n),
  'orders',(select jsonb_agg(jsonb_build_object('id',100000+n,'c',n,'status',case when n%5=0 then 'Reserved' when n%50=1 then 'Out' else 'Returned' end,'start',case when n%5=0 then '{day(1)}' else '2026-01-01' end,
    'end',case when n%5=0 then '{day(2)}' when n%50=1 then '{day(-1)}' else '2026-01-02' end,'paid',0,'tax',0,'fee',0,'delivery',n%10=0,'zip','33701','address','1 A St',
    'lines',(select jsonb_agg(jsonb_build_object('id',{tent()["id"]},'name','Tent','qty',1,'rate',100,'basis','Fixed')) from generate_series(1,3)),'payments','[]'::jsonb)) from generate_series(1,5000) n)) where id='{space}'""")
sql(f"insert into text_consents(space,phone,consent,source,wording) select '{space}','+1904555'||lpad(n::text,4,'0'),now(),'Checkout','x' from generate_series(1,5000,7) n on conflict do nothing; analyze orders; analyze booking_lines; analyze customers; analyze text_consents")


def quickest(what):
    best = 9
    for _ in range(3):
        began = time.time()
        what()
        best = min(best, time.time() - began)
    return best


js = lambda body: float(subprocess.run(["node", "--input-type=module", "-e", "const {pool,tx,one}=await import('./server/db.mjs');const load=(c,id)=>one(c,'select * from spaces where id=$1',id);const texts=await import('./server/texts.mjs');const pages=await import('./server/text-pages.mjs');" + body + ";await pool.end()", space],
                                    capture_output=True, text=True, env={**os.environ, "RELAY_RUNTIME": "1", "NODE_NO_WARNINGS": "1"}, check=True).stdout)
due = js("""await tx(async c=>{const w=await load(c,process.argv[1]);const at=performance.now();await texts.textsDue(c,w,(await import('./server/letters.mjs')).clock(w));console.log(performance.now()-at);throw 0}).catch(e=>{if(e)throw e})""")
rounds = subprocess.run(["node", "--input-type=module", "-e", """const {pool,tx,one}=await import('./server/db.mjs');const {textsDue}=await import('./server/texts.mjs');const {clock}=await import('./server/letters.mjs');
await tx(async c=>{const id=process.argv[1],w=await one(c,'select * from spaces where id=$1',id);const n=async()=>Object.values(await one(c,"select count(*)::int as n,(count(*) filter(where kind in ('tomorrow','overdue')))::int as m from texts where space=$1 and phone like '+1904555%' and kind<>'hello'",id));
const all=[];for(let i=0;i<6;i++){await textsDue(c,w,clock(w));all.push(await n())}console.log(JSON.stringify(all));throw 0}).catch(e=>{if(e)throw e});await pool.end()""", space],
                        capture_output=True, text=True, env={**os.environ, "RELAY_RUNTIME": "1", "NODE_NO_WARNINGS": "1"}, check=True).stdout
wrote = [n for n, _ in json.loads(rounds)]
check("a round writes a hundred texts at most, and the next ones the rest", wrote[:3] == [100, 200, 300] and 300 < wrote[3] < 400 and wrote[3] == wrote[4] == wrote[5] and json.loads(rounds)[-1][1] == 158, rounds)
near = js("""const w=await load(pool,process.argv[1]);const at=performance.now();await pages.onwayView(pool,w,w.data.orders);console.log(performance.now()-at)""")
slow = {k: round(v, 3) for k, v in dict(due=due / 1000, onway=near / 1000, customer=quickest(lambda: look(a, "customer=5")), order=quickest(lambda: look(a, "order=100005")),
        says=quickest(lambda: person_text(("", "+19045550005"), "Hello")), policies=quickest(lambda: requests.get(url + "/policies?store=" + prefix))).items()}
print("     seconds with 5,000 bookings:", slow)
check("5,000 bookings keep nobody waiting", max(slow.values()) < .4, slow)
with open(os.environ["RELAY_LOG"] + ".kept", "w") as f:
    f.write("update spaces set data=$KEPT$" + kept + f"$KEPT$::jsonb where id='{space}'")
subprocess.run(["psql", "-qXd", "relaycoretest", "-f", f.name], check=True)
sql(f"delete from text_consents where space='{space}' and phone like '+1904555%'; delete from texts where space='{space}' and phone like '+1904555%'")

# ------------------------------------------------------------------ Erasing and leaving
e_id, ew = booked(first=5, last=6)
stop_id, sw = booked(first=5, last=6)
send()
person_text(sw, "STOP", to=FREE)
for oid in (e_id, stop_id):
    move(oid, "Canceled")
    write(a, "erase", id=order(oid)["c"])
check("erasing a customer takes their texts and their yes along", of(ew) == "" and consent(ew, "count(*)") == "0", (of(ew), consent(ew, "count(*)")))
# Two customers with one phone: the yes of the other one stays.
one_id, both = booked()
two_id, _ = booked(who=both)
move(one_id, "Canceled")
write(a, "erase", id=order(one_id)["c"])
check("nor the yes of somebody else with the same phone", consent(both) == "t" and list(json.loads(consent(both, "said"))) == [str(order(two_id)["c"])] and consent(both, "source is null") == "t", consent(both, "said"))
check("but not that a number said STOP", of(sw) == "" and sql(f"select concat_ws('|',via,consent,source,wording,by) from text_consents where space='{space}' and phone='{sw[1]}'") == "Replied STOP", consent(sw, "via"))
code, v = press("disconnect")
account()
check("disconnecting takes the number back and forgets the token", v["card"]["state"] == "off" and at_twilio(FREE) == "" and sql(f"select secret is null from connections where space='{space}' and kind='texts'") == "t", v)
says("what is not connected cannot be paused", press("pause", on=True), 409, "Connect Twilio first")
check("texts wait for nobody then", rows("state in ('queued','sending')") == "", rows("state in ('queued','sending')"))
check("the history stays", len(look(a, f"order={del_id}")[1]["list"]) > 1 and get(guest, path)["texts"] is None)
check("Twilio is not listened to any more", call({"From": ew[1], "Body": "STOP"}, token=TOKEN) == 403)
code, v = press("connect", sid=SID, token=TOKEN, number=pn[FREE])
check("connected again the words and the phone number are still there", v["card"]["state"] == "on" and v["card"]["call"] == "(727) 555-0100", v)
logs = open(os.environ["RELAY_LOG"]).read()
check("the log has no number, no words and no token", not re.search(r"\+1813|555-0|Reply STOP|" + TOKEN, logs), re.findall(r".*(?:\+1813|555-0|Reply STOP).*", logs)[:3])
write(a, "trialOrder", start=day(1), end=day(2))
check("a test of the checkout texts nobody", rows("phone='+15550100'") == "")
sql(f"delete from payments where space='{space}'; update orders set f_status='Canceled',f_paid=0,record=record-'paid'-'status' where space='{space}'")
account()
before = at_twilio(FREE)
run("delete", confirm=prefix, password=pw)
left = {t: sql(f"select count(*) from {t} where space='{space}'") for t in ("connections", "texts", "text_consents")}
check("a deleted business leaves nothing", set(left.values()) == {"0"}, left)
account()
check("and at Twilio the number no longer sends what people answer to Relay", (before, at_twilio(FREE)) == (hook, ""), (before, at_twilio(FREE)))
print(f"{sum(results)}/{len(results)} checks passed")
raise SystemExit(0 if all(results) else 1)
