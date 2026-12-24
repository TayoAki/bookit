"""The emails a store's customers get: wording, sender, sending hours, reminders, delivery
reports, unsubscribing, consent, the sign-up form and the email list. Drives the running app
on :3188 and the real worker, whose Resend calls go to resend-recorder.py on :3199 (see
email-test.py). Delivery reports are signed the way Resend documents. Run by payments-qa.sh.
"""
import base64, csv, hashlib, hmac, io, json, os, re, subprocess, sys, time

exec(open("safe.py").read().split("assert run('plan'")[0].replace("assert get(a,'/business')['demo']\n", ""))
exec(open("publishing.py").read().split("if __name__")[0].split("\n", 1)[1])
REC = "http://127.0.0.1:3199"
hosted = {k: v for k, v in os.environ.items() if k not in ("RELAY_BACKUPS", "RELAY_BACKUP_BUCKET")}
hosted.update(RELAY_ORIGIN="https://relay.example", RESEND_API_KEY="re_test_123", RELAY_FROM="Relay <noreply@relay.example>",
              NODE_OPTIONS="--require=" + os.path.abspath("resend-preload.cjs"))
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:500]))


def worker():
    """One pass of the worker; returns what this store's customers were sent by it."""
    requests.post(REC + "/__mode", json={"mode": "ok", "reset": True})
    p = subprocess.run(["node", "server/worker.mjs", "--once"], env=hosted, capture_output=True, text=True, timeout=120)
    assert p.returncode == 0, p.stderr[-400:]
    return requests.get(REC + "/__sent").json()


def mails(op, s=None, **kw):
    r = (s or a).post(url + "/emails", json={"op": op, "space": space, **kw})
    return r.status_code, r.json()


def refused(what, words, op, **kw):
    code, body = mails(op, **kw)
    check(what, code in (400, 403, 409) and words in body.get("error", ""), (code, body))


def ok(op, **kw):
    code, body = mails(op, **kw)
    assert code == 200, (op, kw, code, body)
    return body


def lst(op, status=200, s=None, **kw):
    r = (s or new()).post(url + "/list", json={"op": op, **kw})
    assert r.status_code == status, (op, r.status_code, r.text[:200])
    return r.json()


def edit(oid, **fields):
    """Changes an order behind Relay's back, to bring a date near."""
    sql("update orders set record=record||'%s'::jsonb%s where space='%s' and id=%d"
        % (json.dumps(fields).replace("'", "''"), "".join(f",f_{k}='{v}'" for k, v in fields.items() if k in ("start", "end", "status")), space, oid))


def move(oid, status, **kw):
    r = a.post(url + "/api", json={"op": "status", "workspace": space, "rev": get(a, "/api")["rev"], "id": oid, "status": status, **kw})
    assert r.status_code == 200, (oid, status, r.text[:200])


chair = lambda: next(p for p in get(guest, path)["products"] if p["name"] == "Chair")
page = lambda q="": get(a, "/emails" + q)
row = lambda who: json.loads(sql(f"select coalesce((select to_jsonb(c) from contacts c where space='{space}' and email='{who}'),'null')"))
queued = lambda who, kind: int(sql(f"select count(*) from jobs where space='{space}' and recipient='{who}' and kind='{kind}'"))
order = lambda oid: next(o for o in get(a, "/api")["orders"] if o["id"] == oid)
words = lambda *v: [{"type": "text", "text": x} if isinstance(x, str) else {"type": "field", "attrs": {"name": x[0]}} for x in v]
doc = lambda *paragraphs: {"type": "doc", "content": [{"type": "paragraph", "content": words(*(p if isinstance(p, (list, tuple)) else (p,)))} for p in paragraphs]}
today = datetime.datetime.now(datetime.timezone.utc).date()
day = lambda n: str(today + datetime.timedelta(days=n))
to = lambda sent, who: [m for m in sent if m["to"] == [who]]

# Earlier test runs leave mail behind. This store keeps UTC days and never sleeps, so the
# checks do not depend on when they run.
sql("update jobs set sent=now(),state='sent' where sent is null")
publish(run("preflight"))
sql(f"update spaces set plan='Growth',prefs=prefs||'{{\"zone\":\"UTC\",\"ready\":true}}' where id='{space}'")
write(a, "settings", name="Party Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email, accounts="Optional",
      registration=True, delivery=True, dueAt="", **{"day" + str(i): True for i in range(7)})
write(a, "product", name="Bounce <b>house", rate=20000, stock=50, visible=True, prep="A flat space of 15 by 15 feet\nand a power outlet")
write(a, "product", name="Chair", rate=200, stock=500, visible=True)
write(a, "trialOrder", start=day(1), end=day(2))
goods = {p["name"]: p["id"] for p in get(a, "/api")["products"]}


def book(who, first, last=None, status="Reserved", name="Dana Reyes", lines=None, **kw):
    write(a, "customer", name=name, email=who, phone="727 555 0101")
    person = next(p["id"] for p in get(a, "/api")["people"] if p["email"] == who)
    write(a, "order", c=person, start=day(first), end=day(first + 1 if last is None else last), lines=lines or [{"id": goods["Bounce <b>house"], "qty": 1}], **kw)
    oid = get(a, "/api")["orders"][0]["id"]
    for step in ["Out", "Returned"][:["Reserved", "Out", "Returned"].index(status)]:
        move(oid, step)
    return oid


# ------------------------------------------------------------------ The page and who may use it
v = page()
kinds = v["kinds"]
check("booking emails start on, offers start off", all(kinds[k]["on"] for k in ("reserved", "ready", "tomorrow", "finish", "rain"))
      and not any(kinds[k]["on"] for k in ("welcome", "review")), {k: x["on"] for k, x in kinds.items()})
check("the page says when nothing leaves this server", v["delivery"] is False and v["hours"] == {"from": 9, "to": 18}, (v["delivery"], v["hours"]))
staff_mail = "clerk" + email
post(a, "invite", email=staff_mail, space=space, role="Clerk")
clerk = new()
post(clerk, "accept", key=key(staff_mail), password=pw)
check("a clerk cannot open the page or change an email", clerk.get(url + "/emails").status_code == 403
      and mails("set", clerk, kind="ready", on=False)[0] == 403 and mails("preview", clerk, kind="ready")[0] == 403)
check("nobody signed out can", new().get(url + "/emails").status_code == 401)
check("another website cannot post to it", requests.post(url + "/emails", json={"op": "set"}, headers={"Origin": "https://evil.example"}, cookies=a.cookies).status_code == 403)

# ------------------------------------------------------------------ Settings
base = {"notify": True, "from": 0, "to": 24, "address": "", "country": "", "review": ""}
refused("sending hours must end after they start", "end after", "settings", **{**base, "from": 18, "to": 9})
refused("a review link must be a full web address", "https://", "settings", **{**base, "review": "javascript:alert(1)"})
refused("offers wait for the store's postal address", "postal address", "set", kind="welcome", on=True)
v = ok("settings", **{**base, "address": "12 Harbour St, Tampa, FL", "country": "United States"})
check("hours and address are saved", v["hours"] == {"from": 0, "to": 24} and v["address"].startswith("12 Harbour") and not v["stop"], v["hours"])
refused("asking for reviews needs the review link", "review page", "set", kind="review", on=True)
ok("settings", **{**base, "address": "12 Harbour St, Tampa, FL", "country": "United States", "review": "https://g.page/r/party-co/review"})
sql(f"update spaces set plan='Starter' where id='{space}'")
refused("offers come with Growth and Pro", "Growth or Pro", "set", kind="review", on=True)
check("booking emails come with every plan", page()["kinds"]["ready"]["on"])
sql(f"update spaces set plan='Growth' where id='{space}'")

# ------------------------------------------------------------------ Wording
bad = []
for k in kinds:
    code, m = mails("preview", kind=k)
    seen = json.dumps(m)
    if code != 200 or not m.get("subject") or "Party Co" not in m["html"] or any(x in seen for x in ("undefined", "NaN", "null", "\\u0000", "[object")):
        bad.append((k, code, seen[:300]))
check(f"all {len(kinds)} emails can be previewed before there is a booking", not bad, bad)
refused("a script cannot be saved in an email", "", "save", kind="ready", subject=words("Hi"), body={"type": "doc", "content": [{"type": "script"}]})
refused("an email needs a subject", "subject", "save", kind="ready", subject=[], body=doc("Hello"))
refused("asking for a review cannot promise a coupon", "coupon", "save", kind="review", subject=words("Review us"), body=doc("Leave a review for a 10% discount"))
refused("timing stays within reason", "number from", "set", kind="ready", timing={"days": 400})
v = ok("save", kind="reserved", subject=words("See you ", ["event_day"], "!"), body=doc(["Hey ", ["first_name"], ", it is on."], "Love, the crew & co"), timing=None)
check("the owner's wording is kept", v["kinds"]["reserved"]["edited"] and not v["kinds"]["paid"]["edited"])
first = book("dana@example.com", 20, name="Dana <i>Reyes")
m = to(worker(), "dana@example.com")
check("a confirmed booking sends it at once, filled in", len(m) == 1 and m[0]["subject"].startswith("See you ") and "Hey Dana, it is on." in m[0]["text"], m)
m = m[0]
check("from the store by name, with replies to the store", m["from"] == '"Party Co" <noreply@relay.example>' and m["reply_to"] == email, (m["from"], m.get("reply_to")))
check("as text and as a page, with the booking below", "Bounce <b>house" in m["text"] and "Bounce &lt;b&gt;house" in m["html"] and "<b>house" not in m["html"] and "crew &amp; co" in m["html"], m["html"][-1500:])
check("a booking email has no unsubscribe link", "nsubscribe" not in m["html"] and not m.get("headers"), m.get("headers"))
v = ok("reset", kind="reserved")
check("Relay's own wording can be brought back", not v["kinds"]["reserved"]["edited"])
code, body = mails("test", kind="ready", order=first)
own = to(worker(), email)
check("a test goes to the person asking, with a real booking in it", code == 200 and any(x["subject"].startswith("Test: ") and "15 by 15" in x["text"] for x in own), (code, body, own))

# ------------------------------------------------------------------ History and delivery reports
hist = page(f"?order={first}")["list"]
check("the order shows what was sent and when", [h["kind"] for h in hist] == ["reserved"] and hist[0]["state"] == "sent" and hist[0]["sent"], hist)
check("a clerk sees that too", len(get(clerk, f"/emails?order={first}")["list"]) == 1)
check("test emails are not part of the store's record", not any(h["kind"] == "test" for h in page("?sent=1")["list"]))
secret_key = base64.b64decode(os.environ["RESEND_WEBHOOK_SECRET"].removeprefix("whsec_"))


def report(kind, provider, eid=None, good=True, created=None, **data):
    eid, at = eid or "msg_" + os.urandom(8).hex(), str(int(time.time()))
    raw = json.dumps({"type": "email." + kind, "created_at": created or datetime.datetime.now(datetime.timezone.utc).isoformat(), "data": {"email_id": provider, **data}})
    sign = base64.b64encode(hmac.new(secret_key, f"{eid}.{at}.{raw}".encode(), hashlib.sha256).digest()).decode()
    return requests.post(url + "/mail-hook", data=raw, headers={"svix-id": eid, "svix-timestamp": at, "svix-signature": "v1," + (sign if good else sign[::-1])}).status_code


state = lambda provider: sql(f"select state from jobs where provider='{provider}'")
check("a delivery report without Resend's signature is refused", report("delivered", m["id"], good=False) == 400 and state(m["id"]) == "sent")
check("a signed one marks the email delivered", report("delivered", m["id"]) == 200 and state(m["id"]) == "delivered")
check("a report for an email Relay has not noted yet is asked for again", report("delivered", "none-" + prefix) == 503)
check("an old one for an email no longer kept is let go", report("delivered", "none-" + prefix, created="2026-01-01T00:00:00Z") == 200)
other = book("full@example.com", 21)
soft = to(worker(), "full@example.com")[0]["id"]
report("bounced", soft, bounce={"type": "Transient", "message": "Mailbox full"})
check("a full mailbox does not stop later emails", state(soft) == "failed" and not (row("full@example.com") or {}).get("bounced"))
gone = book("gone@example.com", 22)
hard = to(worker(), "gone@example.com")[0]["id"]
same = "msg_same" + prefix
report("bounced", hard, eid=same, bounce={"type": "Permanent", "message": "No such user"})
report("bounced", hard, eid=same, bounce={"type": "Permanent", "message": "No such user"})
report("delivered", hard)
check("an address that does not exist is remembered, and a late report changes nothing", state(hard) == "bounced" and row("gone@example.com")["bounced"])
told = sql(f"select count(*) from jobs where space='{space}' and recipient='{email}' and subject like '%gone@example.com does not arrive%'")
check("the owner is told once", told == "1", told)
move(gone, "Canceled")
check("nothing more goes there", not to(worker(), "gone@example.com") and page(f"?order={gone}")["list"][0]["state"] == "blocked", page(f"?order={gone}")["list"][0])
who = page(f"?customer={order(gone)['c']}")
check("the customer's page says so", who["status"] == "Bounces" and "No such user" in who["note"] and len(who["list"]) == 2, who)
mails("again", clerk, space=who.get("space"), email=who["email"])  # what the customer's page sends
check("until someone tries the address again from there", not row("gone@example.com")["bounced"], who.get("space"))

# ------------------------------------------------------------------ Reminders, each once, inside the store's hours
plan = {
    "ready": book("ready@example.com", 3, delivery=True, address="1 Elm St"),
    "tomorrow": book("tomorrow@example.com", 1),
    "back": book("back@example.com", 0, 1, "Out"),
    "overdue": book("late@example.com", 0, 1, "Out"),
    "none": book("ours@example.com", 0, 1, "Out", delivery=True, address="2 Elm St"),
    "far": book("far@example.com", 9),
}
for k in ("overdue", "none"):
    edit(plan[k], start=day(-2), end=day(-1))
now = datetime.datetime.now(datetime.timezone.utc).hour
closed = {"from": (now + 2) % 24, "to": (now + 2) % 24 + 1}
sql(f"update spaces set emails=jsonb_set(emails,'{{hours}}','{json.dumps(closed)}') where id='{space}'")
worker()
check("outside the store's hours no reminder goes out", not any(queued(w, k) for w, k in (("ready@example.com", "ready"), ("tomorrow@example.com", "tomorrow"), ("late@example.com", "overdue"))))
check("while a confirmation went at once", queued("ready@example.com", "reserved") == 1 and state(sql(f"select provider from jobs where space='{space}' and recipient='ready@example.com'")) == "sent")
ok("settings", **{**base, "address": "12 Harbour St, Tampa, FL", "country": "United States", "review": "https://g.page/r/party-co/review"})
sent = worker() + worker()
got = {w: [m for m in to(sent, w + "@example.com")] for w in ("ready", "tomorrow", "back", "late", "ours", "far")}
check("each reminder goes out once", {k: len(x) for k, x in got.items()} == {"ready": 1, "tomorrow": 1, "back": 1, "late": 1, "ours": 0, "far": 0}, {k: [m["subject"] for m in x] for k, x in got.items()})
check("Get ready lists what the item needs", "15 by 15 feet" in got["ready"][0]["text"] and "Delivery to 1 Elm St" in got["ready"][0]["text"], got["ready"][0]["text"])
check("and has a way to pay the rest", "/balance?store=" in got["ready"][0]["text"])
kept = page(f"?order={plan['ready']}")["list"][0]["body"]
check("the store's record leaves out the private payment link", "/balance" not in kept and "[link]" in kept, kept)
check("the customer's store page never shows what an item needs", "prep" not in json.dumps(get(guest, path)["products"]))
ok("set", kind="ready", timing={"days": 9})
check("a longer notice counts from the event", len(to(worker(), "far@example.com")) == 1)
ok("set", kind="tomorrow", on=False)
off = book("off@example.com", 1)
worker()
check("an email that is off stays off", queued("off@example.com", "tomorrow") == 0 and queued("off@example.com", "reserved") == 1)
ok("settings", **{**base, "notify": False, "address": "12 Harbour St, Tampa, FL", "country": "United States", "review": "https://g.page/r/party-co/review"})
silent = book("silent@example.com", 25)
check("one switch stops every booking email", queued("silent@example.com", "reserved") == 0)
ok("settings", **{**base, "address": "12 Harbour St, Tampa, FL", "country": "United States", "review": "https://g.page/r/party-co/review"})

# Finish your booking: a hold that runs out unpaid.
r = guest.post(url + path, json=dict(op="request", lines=[dict(chair(), qty=10)], start=day(30), end=day(31), name="Hold On", email="hold@example.com", phone="1"))
assert r.ok, r.text
held = r.json()["receipt"]
worker()
check("a fresh hold gets no nudge", queued("hold@example.com", "finish") == 0 and order(held).get("until"), order(held))
edit(held, until=int(time.time() * 1000) + 3 * 3600000)
nudge = to(worker() + worker(), "hold@example.com")
check("one that is about to run out does, once, with the amount and a link", len(nudge) == 1 and "Due now: USD 20.00" in nudge[0]["text"] and "/balance?store=" in nudge[0]["text"], nudge)

# Rain check running out.
rainy = book("rain@example.com", 26)
write(a, "payment", id=rainy, amount=9000, method="Cash")
move(rainy, "Canceled", keep="Rain check")
worker()
check("a new rain check is not announced as ending", queued("rain@example.com", "rain") == 0)
edit(rainy, raincheck=day(20))
sent = to(worker() + worker(), "rain@example.com")
check("the rain check reminder names the amount and the day", len(sent) == 1 and "USD 90.00" in sent[0]["text"], sent)

# ------------------------------------------------------------------ A quote reminder worded before Relay emailed quotes itself
RESENT = "We have just sent it to you again in a separate email, with a button to accept it."
ok("save", kind="quote", subject=words("Your quote"), body=doc(["Hello ", ["first_name"], ","], RESENT + " Is there a question?", "Party Co"))
sql(f"update spaces set emails=jsonb_set(emails,'{{kinds,quote,on}}','true') where id='{space}'")
draft = book("quoted@example.com", 40, draft=True)
r = a.post(url + "/api", json={"op": "sendQuote", "workspace": space, "rev": get(a, "/api")["rev"], "id": draft})
assert r.status_code == 200, r.text[:300]
edit(draft, quote={**order(draft)["quote"], "sentAt": day(-3)})
got = sorted(to(worker() + worker(), "quoted@example.com"), key=lambda m: "See and accept your quote" in m["text"])
check("the quote's reminder has the button and speaks of no other email", len(got) == 2 and "See and accept your quote: https" in got[1]["text"] and "separate email" not in got[1]["text"] + got[1]["html"], got)
check("the rest is what the owner wrote", got[1]["text"].startswith("Hello") and "\n\nIs there a question?\n\nParty Co\n\nQuote total: " in got[1]["text"], got[1]["text"])
check("and so it reads on the Emails page", RESENT not in json.dumps(page()["kinds"]["quote"]) and page()["kinds"]["quote"]["edited"], page()["kinds"]["quote"])
move(draft, "Canceled")
ok("set", kind="quote", on=False)

# ------------------------------------------------------------------ What waited while Resend was down
def round_(mode):
    requests.post(REC + "/__mode", json={"mode": mode})
    soon()
    subprocess.run(["node", "server/worker.mjs", "--once"], env=hosted, capture_output=True, text=True, timeout=120)
    return requests.get(REC + "/__sent").json()


def remind(oid):
    r = a.post(url + "/pay", json=dict(op="remind", space=space, id=oid, rev=get(a, "/api")["rev"]))
    assert r.status_code == 200, r.text


soon = lambda: sql(f"update jobs set due=now()-interval '1 second' where space='{space}' and sent is null and state='queued'")
why = lambda who, kind: sql(f"select string_agg(coalesce(state||': '||detail,state),', ' order by created) from jobs where space='{space}' and recipient='{who}@example.com' and kind='{kind}'")
texts = lambda sent, who: "\n".join(m["subject"] + "\n" + m["text"] for m in to(sent, who + "@example.com"))
ok("set", kind="tomorrow", on=True)
worker()
waited = {who: book(who + "@example.com", at) for who, at in (("called", 1), ("cash", 4), ("moved", 1), ("late", 1), ("owing", 40), ("settled", 40), ("arrived", 40), ("charged", 40))}
remind(waited["owing"])
remind(waited["settled"])
round_("out")
check("they wait", all(why(*x).startswith("queued") for x in (("called", "tomorrow"), ("cash", "ready"), ("moved", "tomorrow"), ("late", "tomorrow"), ("owing", "balance"), ("settled", "balance"))))
move(waited["called"], "Canceled", keep="Keep")
write(a, "payment", id=waited["cash"], amount=20000, method="Cash")
moved = order(waited["moved"])
write(a, "order", id=moved["id"], c=moved["c"], lines=[{"id": x["id"], "qty": x["qty"]} for x in moved["lines"]], start=day(60), end=day(61))
write(a, "payment", id=waited["owing"], amount=5000, method="Cash")
write(a, "payment", id=waited["settled"], amount=20000, method="Cash")
edit(waited["charged"], extras=[{"name": "Cleaning", "qty": 1, "amount": 1500}])
# A day goes by.
edit(waited["late"], start=day(0), end=day(1))
sql(f"update jobs set tries=0,created=created-interval '26 hours' where space='{space}' and recipient='late@example.com' and kind='tomorrow'")
sql(f"delete from jobs where space='{space}' and recipient='arrived@example.com'")
sql(f"insert into jobs(id,space,recipient,subject,body,kind,state,booking) values('{prefix}-arrived','{space}','arrived@example.com','Paid','Left to pay: USD 200.00','paid','queued',{waited['arrived']})")
requests.post(REC + "/__mode", json={"mode": "ok", "reset": True})
round_("lost")
write(a, "payment", id=waited["arrived"], amount=5000, method="Cash")
sent = round_("ok")
check("a reminder of a booking that was canceled is not sent, the news of that is", [m["subject"] for m in to(sent, "called@example.com")] == [f"Booking #{waited['called']} is canceled"] and why("called", "tomorrow") == "dropped: The booking was canceled first.", (texts(sent, "called"), why("called", "tomorrow")))
check("nobody is asked for money they paid", "Left to pay" not in texts(sent, "cash") and texts(sent, "cash").count("Nothing is left to pay.") == 2 and "Left to pay" not in str(to(sent, "cash@example.com")), texts(sent, "cash"))
check("nor shown a button to pay", "Pay by card" not in str(to(sent, "cash@example.com")) and "/balance?store=" not in str(to(sent, "cash@example.com")), to(sent, "cash@example.com"))
check("which who still owes gets", "Pay by card" in texts(sent, "charged"), texts(sent, "charged"))
check("a total that changed meanwhile is the one that is left to pay", all(texts(sent, "charged").count(t) == 1 for t in ("Total: USD 215.00", "Left to pay: USD 215.00")) and "200.00" not in texts(sent, "charged"), texts(sent, "charged"))
check("one whose booking moved gets the new dates only", [m["subject"].split(":")[0] for m in to(sent, "moved@example.com")] == ["Booking updated"] and all("dropped: " in why("moved", k) for k in ("reserved", "tomorrow")), (texts(sent, "moved"), why("moved", "reserved"), why("moved", "tomorrow")))
check("a reminder for yesterday stays, also when it was never tried", "tomorrow:" not in texts(sent, "late") and why("late", "tomorrow") == "blocked: It could not go out on its day.", why("late", "tomorrow"))
check("a balance names what is due now", "Balance due: USD 150.00 (USD 50.00 of USD 200.00 paid)" in texts(sent, "owing") and "USD 150.00 (" in to(sent, "owing@example.com")[-1]["html"] + to(sent, "owing@example.com")[0]["html"], texts(sent, "owing"))
check("and is not sent when it was paid", why("settled", "balance") == "dropped: The booking changed first.", why("settled", "balance"))
count = page()["month"]["problems"]
sql(f"update jobs set state='blocked' where space='{space}' and state='dropped'")
more = page()["month"]["problems"]
sql(f"update jobs set state='dropped' where space='{space}' and state='blocked' and detail like 'The booking %'")
check("an email that was not needed any more is no problem on the Emails page, one that missed its day is", more > count > 0, (count, more))
check("the store's record says what was sent", "USD 150.00 (" in sql(f"select body from jobs where space='{space}' and recipient='owing@example.com' and kind='balance'"))
n = sum(m["subject"] == "Paid" for m in to(sent, "arrived@example.com"))
check("one that arrived without Relay knowing goes once, though its amount changed", n == 1 and sql(f"select state from jobs where id='{prefix}-arrived'") == "sent", (n, sql(f"select state,tries,detail from jobs where id='{prefix}-arrived'")))
ok("set", kind="tomorrow", on=False)

# ------------------------------------------------------------------ Offers: review requests, unsubscribing
ok("set", kind="review", on=True, timing={"days": 1})
done = book("happy@example.com", 0, 1, "Returned")
owes = book("owes@example.com", 0, 1, "Returned")
back = sql(f"select body from jobs where space='{space}' and kind='returned' and booking='{owes}'")
check("the email about the return says what is still owed", "Left to pay: USD 200.00" in back, back)
write(a, "payment", id=done, amount=20000, method="Cash")
for o in (done, owes):
    past = [dict(h, at=day(-1) + "T12:00:00Z") for h in order(o)["handoffs"]]
    edit(o, start=day(-2), end=day(-1), handoffs=past)
sent = worker() + worker()
asked = [m for m in to(sent, "happy@example.com") if "review" in m["text"].lower()]
check("a paid, finished rental gets one review request", len(asked) == 1 and "https://g.page/r/party-co/review" in asked[0]["text"], sent)
check("one with money owing does not", queued("owes@example.com", "review") == 0)
m = asked[0]
check("an offer carries the postal address and an unsubscribe link", "12 Harbour St" in m["html"] and "/unsubscribe?k=" in m["text"], m["text"])
key_ = row("happy@example.com")["key"]
check("and the unsubscribe button of mail apps", m["headers"].get("List-Unsubscribe-Post") == "List-Unsubscribe=One-Click"
      and m["headers"]["List-Unsubscribe"] == f"<https://relay.example/list?k={key_}>", m["headers"])
r = requests.get(url + "/list?k=" + key_, allow_redirects=False)
check("opening that address leads to the page, and changes nothing", r.status_code == 303 and r.headers["Location"] == "/unsubscribe?k=" + key_ and not row("happy@example.com")["unsubscribed"])
seen = lst("about", k=key_)
check("the page knows the store and the address", seen["store"] == "Party Co" and seen["email"] == "happy@example.com" and not seen["out"], seen)
r = requests.post(url + "/list?k=" + key_, data={"List-Unsubscribe": "One-Click"})
check("the mail app's button unsubscribes with no page or origin", r.status_code == 200 and row("happy@example.com")["via"] == "Mail app", r.text)
lst("about", 404, k="nothing")
check("it cannot be framed by another site", new().get(url + "/unsubscribe?k=x").headers.get("X-Frame-Options") == "DENY")
again = book("happy@example.com", 40)
check("booking emails still arrive", len(to(worker(), "happy@example.com")) == 1)
sql(f"update jobs set created=now()-interval '2 years' where space='{space}' and kind='review'")
done2 = book("happy@example.com", 0, 1, "Returned")
write(a, "payment", id=done2, amount=20000, method="Cash")
edit(done2, start=day(-2), end=day(-1), handoffs=[dict(h, at=day(-1) + "T12:00:00Z") for h in order(done2)["handoffs"]])
check("offers do not", not any("review" in m["text"].lower() for m in to(worker(), "happy@example.com")))
refused("staff cannot sign someone up again who unsubscribed", "unsubscribed", "join", email="happy@example.com", how="They said so")
lst("back", k=key_)
check("only they can", not row("happy@example.com")["unsubscribed"] and "offers and news from Party Co" in row("happy@example.com")["wording"])

# ------------------------------------------------------------------ The sign-up form
form = {"popup": True, "footer": True, "coupon": "WELCOME10", "title": "Join us", "text": "Deals now and then.", "button": "Sign up", "delay": 5}
check("a store that has not asked for it has no sign-up form", get(guest, path).get("signup") is None)
lst("signup", 409, slug=prefix, email="early@example.com")
refused("the form cannot promise a coupon that does not exist", "coupon", "signup", **form)
write(a, "coupons", name="WELCOME10", kind="Percentage", value=1000, minimum=0, scope="All products", ids=[], limit=0, enabled=True)
v = ok("signup", **form)
check("promising a coupon switches the Welcome email on", v["kinds"]["welcome"]["on"])
refused("which cannot be switched off while the form promises it", "Take the coupon off", "set", kind="welcome", on=False)
view = get(guest, path)["signup"]
check("the store shows the form, with what people agree to", view["popup"] and view["offer"] == "10% off" and view["delay"] == 5 and "unsubscribe" in view["consent"], view)
check("but not the code itself", "WELCOME10" not in json.dumps(get(guest, path)["signup"]))
a1 = lst("signup", slug=prefix, email="New.Fan@Example.com", name="Fan", source="Sign-up popup")
a2 = lst("signup", slug=prefix, email="new.fan@example.com", source="Sign-up form")
fan = row("new.fan@example.com")
check("signing up twice gives the same answer and one record", a1["message"] == a2["message"] and fan["source"] == "Sign-up popup" and fan["wording"] == view["consent"], (a1, a2, fan))
hello = to(worker(), "new.fan@example.com")
check("they get one Welcome email with the code", len(hello) == 1 and "WELCOME10" in hello[0]["text"] and "10% off" in hello[0]["text"], hello)
lst("signup", slug=prefix, email="robot@example.com", website="https://spam.example")
check("a robot that fills in everything is thanked and ignored", row("robot@example.com") is None)
lst("signup", 400, slug=prefix, email="nobody@")
lst("leave", k=fan["key"])
lst("signup", slug=prefix, email="new.fan@example.com")
check("signing up again after leaving counts, without a second code", not row("new.fan@example.com")["unsubscribed"] and queued("new.fan@example.com", "welcome") == 1)

# At checkout: a box they tick themselves.
ask = lambda who, **kw: guest.post(url + path, json=dict(op="request", lines=[dict(chair(), qty=1)], start=day(33), end=day(34), name="Box", email=who, phone="1", **kw))
assert ask("ticked@example.com", offers="on").ok and ask("unticked@example.com").ok
check("ticking the box at checkout is recorded with its words", row("ticked@example.com")["source"] == "Checkout" and "Email me offers" in row("ticked@example.com")["wording"], row("ticked@example.com"))
check("not ticking it is not consent", not (row("unticked@example.com") or {}).get("consent"))

# ------------------------------------------------------------------ Who may get offers, by country
def gets(who):
    return next(p for p in page("?list=all")["list"] if p["email"] == who)["gets"]


def country(name):
    sql(f"update spaces set config=jsonb_set(config,'{{country}}','\"{name}\"') where id='{space}'")


check("United States: any customer who has not unsubscribed", gets("unticked@example.com") and gets("ticked@example.com") and gets("far@example.com"))
country("Germany")
check("Germany: only people who signed up", not gets("unticked@example.com") and gets("ticked@example.com") and not gets("far@example.com"))
country("Canada")
check("Canada: also people who asked lately", gets("unticked@example.com"))
oldie = next(o["id"] for o in get(a, "/api")["orders"] if o["c"] == next(p["id"] for p in get(a, "/api")["people"] if p["email"] == "unticked@example.com"))
edit(oldie, created="2025-01-10")
check("but not after six months without a rental", not gets("unticked@example.com"))
country("United States")

# ------------------------------------------------------------------ An account with the email of somebody else
# This store lets anybody open one without checking the address.
def account(who, s=None):
    s = s or new()
    code = s.post(url + path, json=dict(op="register", name="Somebody", email=who, password=pw, consent="on")).status_code
    assert code == 200, code
    return s


def save(s, offers):
    return post(s, "profile", path, name="Somebody", phone="", marketing=offers)


ticks = lambda s: get(s, path)["profile"]["marketing"]
country("Germany")
write(a, "customer", name="Real One", email="real1@example.com", phone="1")
for who in ("real1@example.com", "real2@example.com"):
    lst("signup", slug=prefix, email=who)
fake = account("real1@example.com")
check("a new account is not told that its address is on the list", ticks(fake) is False)
save(fake, True)
check("its own tick shows", ticks(fake) is True)
save(fake, False)
check("and taking it back leaves the person on the list", ticks(fake) is False and not row("real1@example.com")["unsubscribed"] and row("real1@example.com")["source"] == "Sign-up form", row("real1@example.com"))
lst("leave", k=row("real2@example.com")["key"])
country("United States")
fake = account("real2@example.com")
check("nor that somebody unsubscribed", ticks(fake) is True)
country("Germany")
mine = account("mine@example.com")
save(mine, True)
check("a tick of their own puts them on the list", ticks(mine) and row("mine@example.com")["source"] == "Customer account")
save(mine, False)
check("and they can leave it", not ticks(mine) and row("mine@example.com")["via"] == "Customer account", row("mine@example.com"))
fake = account("real3@example.com")
lst("signup", slug=prefix, email="real3@example.com")
box = lambda who: next(m for m in get(a, "/api")["outbox"] if m["email"] == who)["code"]
post(fake, "changeEmail", path, email="mallory@example.com", current=pw)
post(fake, "redeem", path, email="mallory@example.com", code=box("mallory@example.com"), password=pw, consent="on")
check("what is known about an address does not move to the one they change it to", get(fake, path)["profile"]["email"] == "mallory@example.com" and not ticks(fake) and not (row("mallory@example.com") or {}).get("consent"), row("mallory@example.com"))
real = new()
post(real, "forgot", path, email="real1@example.com")
post(real, "redeem", path, email="real1@example.com", code=box("real1@example.com"), password=pw + "2", consent="on")
check("whoever opens a link sent there sees how it stands, and can change it", ticks(real) is True and save(real, False) and row("real1@example.com")["via"] == "Customer account", row("real1@example.com"))
taken = post(real, "changeEmail", path, email="mine@example.com", current=pw + "2")
free = post(real, "changeEmail", path, email="nobody.has.this@example.com", current=pw + "2")
check("an account cannot find out who else has one", taken == free, (taken, free))
write(a, "settings", name="Party Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email, accounts="Optional",
      registration=True, verify=True, delivery=True, dueAt="", **{"day" + str(i): True for i in range(7)})
answers = [new().post(url + path, json=dict(op="register", name="Somebody", email=who, password=pw, consent="on")) for who in ("mine@example.com", "stranger@example.com")]
check("nor does a store that checks addresses tell a visitor", [r.status_code for r in answers] == [200, 200] and answers[0].json()["message"] == answers[1].json()["message"], [r.text for r in answers])
newbie = new()
write(a, "settings", name="Party Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email, accounts="Optional", terms="Keep it clean.",
      registration=True, verify=True, delivery=True, dueAt="", **{"day" + str(i): True for i in range(7)})
body = lambda who: next(m for m in get(a, "/api")["outbox"] if m["email"] == who)["body"]
held = dict(lines=[dict(chair(), qty=3), dict(id=987654, qty=1)], start=day(50), end=day(51), email="newbie@example.com", note="Ring twice", delivery=True, address="5 Secret Lane")
post(newbie, "register", path, name="New Bie", email="newbie@example.com", consent="on", cart=held)
link = body("newbie@example.com")
check("the link that confirms a new account has the cart in it, and nothing they typed", f"&cart={chair()['id']}x3&start={day(50)}&end={day(51)}&delivery=1" in link and not any(v in link for v in ("Ring", "Secret", "987654")), link)
r = newbie.post(url + path, json=dict(op="redeem", email="newbie@example.com", code=box("newbie@example.com"), password=pw))
check("which asks for a password only: their name and the terms were settled when they registered", r.status_code == 200 and get(newbie, path)["profile"]["name"] == "New Bie", r.text)
r = newbie.post(url + path, json=dict(op="redeem", email="newbie@example.com", code="0" * 64, password=pw))
check("a link that is used up says what to do", r.status_code == 400 and r.json()["error"] == "This link or code does not work any more. Sign in, or ask for a new one.", r.text)
write(a, "customer", name="Old Pal", email="oldpal@example.com", phone="")
write(a, "invite", id=next(p["id"] for p in get(a, "/api")["people"] if p["email"] == "oldpal@example.com"), email="oldpal@example.com", label="Old Pal")
r = new().post(url + path, json=dict(op="redeem", email="oldpal@example.com", code=box("oldpal@example.com"), password=pw))
check("whoever was invited still has to accept the terms", r.status_code == 400 and "terms" in r.json()["error"], r.text)
check("it tells the mailbox", next(m for m in get(a, "/api")["outbox"] if m["email"] == "mine@example.com")["kind"] == "Password reset")
write(a, "settings", name="Party Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email, accounts="Optional",
      registration=True, delivery=True, dueAt="", **{"day" + str(i): True for i in range(7)})
country("United States")

# ------------------------------------------------------------------ A link in a name or an address
r = guest.post(url + path, json=dict(op="request", lines=[dict(chair(), qty=1)], start=day(35), end=day(36), name="https://evil.example/win now", email="victim@example.com", phone="1",
                                     delivery=True, address="Claim it at www.evil.example or evil.example/addr", zip="33701", note="https://photos.example/yard"))
assert r.ok, r.text
# The email about the request, as if they had not paid on the page.
sql(f"update jobs set due=now() where space='{space}' and recipient='victim@example.com' and kind='requested'")
got = worker()
move(r.json()["receipt"], "Reserved")
lst("signup", slug=prefix, email="victim2@example.com", name="evil.example/list")
new().post(url + path, json=dict(op="register", name="http://evil.example/account Dana", email="victim3@example.com", password=pw, consent="on"))
got = json.dumps([m for m in got + worker() if m["to"][0].startswith("victim")])
check("what a visitor types cannot put a link in an email to somebody else", got.count('"to"') >= 3 and "Delivery to Claim it at" in got and not re.search(r"https?://evil|www\.evil|evil\.example", got), got)
check("the store reads it as it was typed", "https://photos.example/yard" in sql(f"select string_agg(body,' ') from jobs where space='{space}' and recipient='{email}' and subject like '%booking request%'") or
      order(r.json()["receipt"])["note"] == "https://photos.example/yard")

# ------------------------------------------------------------------ The list
refused("staff must write down how someone agreed", "how they agreed", "join", email="paper@example.com", how=" ")
code, _ = mails("join", clerk, email="paper@example.com", name="=HYPERLINK(1)", how="Ticked our paper form")
check("then the record keeps it", code == 200 and row("paper@example.com")["wording"] == "Ticked our paper form" and row("paper@example.com")["source"] == "Added by " + staff_mail)
counts = page("?list=offers")["counts"]
check("the list counts add up", counts["all"] >= counts["offers"] >= counts["joined"] >= 3, counts)
check("and can be searched", [p["email"] for p in page("?list=all&q=paper")["list"]] == ["paper@example.com"])
r = a.get(url + "/emails?list=all&export=1")
rows = list(csv.DictReader(io.StringIO(r.text.lstrip("\ufeff"))))
check("it exports as a spreadsheet that runs nothing", len(rows) == counts["all"] and next(x for x in rows if x["Email"] == "paper@example.com")["Name"] == "'=HYPERLINK(1)", rows[:2])
check("which is written in the activity log", sql(f"select count(*) from audit where space='{space}' and action='Exported the email list'") == "1")
check("a clerk cannot take the list along", clerk.get(url + "/emails?list=all&export=1").status_code == 403)
target = next(p["id"] for p in get(a, "/api")["people"] if p["email"] == "unticked@example.com")
write(a, "customer", id=target, name="Box", email="moved@example.com", phone="1")
mails("leave", clerk, email="moved@example.com")
write(a, "customer", id=target, name="Box", email="moved2@example.com", phone="1")
check("a no moves along when the address changes", row("moved2@example.com")["unsubscribed"])

# ------------------------------------------------------------------ Lanes, one offer a week, spam reports
for i in range(13):
    sql(f"insert into contacts(space,email,consent) values('{space}','fan{i}{prefix}@example.com',now())")
    sql(f"insert into jobs(id,space,recipient,subject,body,kind,offer,state,due) values('{prefix}-o{i}','{space}','fan{i}{prefix}@example.com','Offer {i}','See https://x.example/a','welcome',true,'queued',now()-interval '1 hour')")
late = book("urgent@example.com", 27)
sent = worker()
line = [m["to"][0] for m in sent if m["to"][0] == "urgent@example.com" or m["to"][0].startswith("fan")]
check("a booking email passes waiting offers", line and line[0] == "urgent@example.com", line)
check("a store's offers go out a few at a time", len(line) == 11, len(line))
rest = [m for m in worker() if m["to"][0].startswith("fan")]
check("and the rest follow", len(rest) == 3, len(rest))
offers = [m["id"] for m in sent + rest if m["to"][0].startswith("fan")]
report("complained", offers[0])
who = sql(f"select recipient from jobs where provider='{offers[0]}'")
check("a spam report unsubscribes that person", row(who)["via"] == "Marked as spam", row(who))
lst("signup", slug=prefix, email=who)
check("and a form anyone can fill in does not undo it", row(who)["unsubscribed"])
check("one report does not pause the store", not page()["paused"])
for n in (1, 2):
    report("complained", offers[n])
v = page()
check("three reports pause the store's offers", v["paused"] and "paused" in v["stop"], (v["paused"], v["stop"]))
check("the owner is told why", sql(f"select count(*) from jobs where space='{space}' and recipient='{email}' and subject like '%offers are paused%'") == "1")
check("the sign-up form disappears meanwhile", get(guest, path).get("signup") is None)
sql(f"insert into jobs(id,space,recipient,subject,body,kind,offer,state) values('{prefix}-p','{space}','fan12{prefix}@example.com','Offer','x','welcome',true,'queued')")
worker()
check("an offer already waiting is stopped", sql(f"select state from jobs where id='{prefix}-p'") == "blocked")
calm = book("calm@example.com", 28)
check("booking emails go on", len(to(worker(), "calm@example.com")) == 1)
r = a.post(url + "/business", json=dict(op="resumeOffers", space=space, target=space, reason="x"))
check("the store cannot lift the pause itself", r.status_code == 403 and page()["paused"], r.text)

# ------------------------------------------------------------------ Privacy and keeping
move(calm, "Canceled")
gone_id = order(calm)["c"]
mails("leave", email="calm@example.com")
write(a, "erase", id=gone_id)
check("erasing a customer removes their emails but remembers they said no", queued("calm@example.com", "reserved") == 0 and row("calm@example.com")["unsubscribed"] and not row("calm@example.com")["name"], row("calm@example.com"))
sql(f"insert into jobs(id,space,recipient,subject,body,kind,state,sent,created) values('{prefix}-old','{space}','x@example.com','Old','x','reserved','sent',now()-interval '3 years',now()-interval '3 years'),"
    f"('{prefix}-year','{space}','x@example.com','Year','x','reserved','sent',now()-interval '1 year',now()-interval '1 year');"
    f"insert into jobs(id,space,recipient,subject,body,kind,state,due) values('{prefix}-stuck','{space}','x@example.com','Stuck','x','reserved','queued',now()-interval '8 days')")
worker()
check("the record lasts two years", sql(f"select string_agg(subject,',') from jobs where id in('{prefix}-old','{prefix}-year')") == "Year")
check("what could not leave for a week is given up on, and shown", sql(f"select state from jobs where id='{prefix}-stuck'") == "failed" and any(h["subject"] == "Stuck" for h in page("?sent=problems")["list"]))

run("unpublish")
passed = sum(results)
print(f"\n{passed}/{len(results)} customer email checks passed")
sys.exit(0 if passed == len(results) else 1)
