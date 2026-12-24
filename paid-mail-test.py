"""One email for a booking that is paid right away: every way a guest can book, pay, leave or be
confirmed, and each email they get by it, counted and read as it left. Drives the running app on
:3188 and the real worker; Stripe is stripe-mock behind stripe-proxy.py, Resend is
resend-recorder.py on :3199. The clock is moved by bringing a booking's emails, its hold and its
card page nearer. Run by payments-qa.sh.
"""
import re

exec(open("payments-test.py").read().split("\noverlay()\n# ---")[0])
REC = "http://127.0.0.1:3199"
hosted = {k: v for k, v in os.environ.items() if k not in ("RELAY_BACKUPS", "RELAY_BACKUP_BUCKET")}
hosted.update(RELAY_ORIGIN="https://relay.example", RELAY_RUNTIME="1", RESEND_API_KEY="re_test_123", RELAY_FROM="Relay <noreply@relay.example>",
              NODE_OPTIONS="--require=" + os.path.abspath("resend-preload.cjs"))
inbox, answers = {}, {}


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:700]))


def worker(**kw):
    return subprocess.run(["node", "server/worker.mjs", "--once"], env={**hosted, **kw}, capture_output=True, text=True, timeout=180)


def post_round():
    """One pass of the worker. What it sent arrives in `inbox`, by address."""
    requests.post(REC + "/__mode", json={"mode": "ok", "reset": True})
    p = worker()
    assert p.returncode == 0, p.stderr[-400:]
    for m in requests.get(REC + "/__sent").json():
        inbox.setdefault(m["to"][0], []).append(m)


# Other addresses in every run: the worker still writes about the bookings of an earlier one.
who = lambda name: f"{name}.{prefix}@example.com"
got = lambda name: [m["subject"] for m in inbox.get(who(name), [])]
text = lambda name, n=-1: (inbox.get(who(name)) or [{"text": ""}])[n]["text"]
html = lambda name, n=-1: (inbox.get(who(name)) or [{"html": ""}])[n]["html"]
history = lambda name: json.loads(sql("select coalesce(json_agg(json_build_object('kind',kind,'state',state,'detail',detail,'body',body,'wait',extract(epoch from due-now())/60) order by created),'[]') "
                                      f"from jobs where space='{space}' and recipient='{who(name)}'"))
kinds = lambda name, state=None: [v["kind"] for v in history(name) if state in (None, v["state"])]
says = lambda note, *words: all(w in note for w in words)
order_of = lambda name: next(o for o in get(a, "/api")["orders"] if o["id"] == answers[name]["receipt"])
status = lambda name, to, **kw: call(a, "status", "/api", workspace=space, rev=get(a, "/api")["rev"], id=answers[name]["receipt"], status=to, **kw)
span = lambda o: subprocess.check_output(["node", "--input-type=module", "-e", "import {spanText} from './app/lib.js'; console.log(spanText(JSON.parse(process.argv[1])))", json.dumps(o)],
                                         text=True, stderr=subprocess.DEVNULL).strip()
switch = lambda kind, on: call(a, "set", "/emails", space=space, kind=kind, on=on)
_day = iter(range(0, 4000, 2))


def books(name, **kw):
    """A guest books one tent in the store. Their answer is kept under their name."""
    n = next(_day)
    code, body = call(guest, "request", path, lines=[dict(tent, qty=1)], start=str(start + datetime.timedelta(days=n)), end=str(start + datetime.timedelta(days=n + 1)),
                      name="Rent", email=who(name), **kw)
    assert code == 200, (name, code, body)
    answers[name] = body
    return body.get("card")


def opens(name, amount=None):
    """They press the button to pay and are on the card page, which is open for half an hour."""
    c = answers[name]["card"]
    overlay({"method": "GET", "path": r"^/v1/checkout/sessions/[^/]+$", "fields": {"status": "expired"}},
            {"method": "POST", "path": r"^/v1/checkout/sessions$", "fields": {"id": "cs_" + os.urandom(8).hex(), "url": "https://checkout.stripe.com/c/pay/" + os.urandom(8).hex(), "expires_at": int(time.time()) + 1860}})
    code, body = public("online", id=c["id"], key=c["key"], amount=amount or c["amount"])
    overlay()
    assert code == 200, (name, code, body)
    return order_of(name)["checkout"]


def stripe_says(name, times=1, state="completed"):
    o = order_of(name)
    page = o["checkout"]
    session = completed(o["id"], page["id"], page["amount"], "pi_" + name)
    if state == "expired":
        session.update(status="expired", payment_status="unpaid", payment_intent=None)
    e = event("checkout.session." + state, session, acct)
    return [deliver("/hooks", RENTAL_SECRET, e) for _ in range(times)]


def pays_now(name, **kw):
    opens(name, **kw)
    return stripe_says(name)


def later(name, minutes):
    """The clock goes on by so much for one booking."""
    ms, oid = minutes * 60000, answers[name]["receipt"]
    less = lambda at, key: f"case when {at} ? '{key}' then jsonb_build_object('{key}',(({at}->>'{key}')::numeric-{ms})::bigint) else '{{}}' end"
    sql(f"update jobs set due=due-interval '{minutes} minutes' where space='{space}' and booking={oid} and sent is null;"
        f"update orders set record=record||{less('record', 'until')}||case when jsonb_typeof(record->'checkout')='object' then jsonb_build_object('checkout',(record->'checkout')||{less('(record->' + chr(39) + 'checkout' + chr(39) + ')', 'until')}) else '{{}}' end "
        f"where space='{space}' and id={oid}")


def setup(**kw):
    write(a, "settings", name="Studio", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email, accounts="Optional", registration=True,
          **{**{"day" + str(i): True for i in range(7)}, **dict(upfront="Percentage", upfrontAmount=5000, autoReserve=True), **kw})


def rule(name, event_):
    write(a, "rules", name=name, event=event_, action="Finalize invoice", text="", enabled=True)


def no_rules():
    for r in get(a, "/api")["rules"]:
        write(a, "rules", id=r["id"], remove=True)


sql("update jobs set sent=now(),state='sent' where sent is null")
# Nor do the bookings of an earlier run wait for anything: the worker would ask about their card
# pages too, and Stripe's stand-in says the same of each.
sql("update orders set record=record-'checkout'-'until' where record ?| array['checkout','until']")
acct = "acct_fixture"
sql(f"""update spaces set prefs = prefs || '{{"ready": true, "account": "{acct}", "zone": "UTC"}}', emails='{{"hours":{{"from":0,"to":24}}}}' where id='{space}'""")
write(a, "product", name="Frame tent", rate=10000, stock=900, visible=True, deposit=5000)
setup()
write(a, "trialOrder", start=str(start), end=str(start + datetime.timedelta(days=1)))
publish(run("preflight"))
tent = next(p for p in get(guest, path)["products"] if p["name"] == "Frame tent")

def edit(name, **kw):
    """Somebody at the store saves the booking with other dates or items."""
    o = order_of(name)
    return write(a, "order", id=o["id"], **{**dict(c=o["c"], lines=[{"id": tent["id"], "qty": 1}], start=o["start"], end=o["end"]), **kw})


def away(*names):
    """The mail service does not answer while the emails of these bookings are due."""
    for name in names:
        later(name, 11)
    requests.post(REC + "/__mode", json={"mode": "out", "reset": True})
    worker()


def back(*names):
    """It answers again, and what failed is due again."""
    for name in names:
        sql(f"update jobs set due=now() where space='{space}' and booking={answers[name]['receipt']} and sent is null and state='queued'")
    post_round()


# ------------------------------------------------------------------ Books and pays in one go
card = books("now")
check("a guest books and can pay half of it on the page", card and (card["amount"], card["full"]) == (5000, 10000), answers["now"])
post_round()
check("while they can, no email leaves", got("now") == [], got("now"))
wait = next((v["wait"] for v in history("now") if v["kind"] == "requested"), None)
check("the one about the request waits ten minutes", wait is not None and 7 < wait <= 10.1, wait)
opens("now")
later("now", 12)
post_round()
post_round()
check("nor while they are on the card page", got("now") == [], got("now"))
check("the webhook, twice", stripe_says("now", times=2) == [200, 200] and order_of("now")["status"] == "Reserved" and order_of("now")["paid"] == 5000, order_of("now")["status"])
post_round()
later("now", 60)
post_round()
check("ONE EMAIL for a booking that is paid right away", len(got("now")) == 1, got("now"))
note, o = text("now"), order_of("now")
check("it confirms the booking", got("now")[-1].startswith("Booking confirmed") and says(note, "Booking confirmed.", f"Booking #{o['id']}", span(o), "Frame tent", "Total: USD 100.00"), note)
check("and says what was paid, what is left and by when", says(note, "Payment received: USD 50.00\n", "Left to pay: USD 50.00, due before the rental\n"), note)
check("and that a security deposit comes on top", "Refundable security deposit, on top of the total: USD 50.00" in note, note)
at = link(note) if "/balance?store=" in note else {"id": 0, "key": ""}
code, body = public("balance", **at)
check("with a button that pays the rest, now or later", "Pay by card: " in note and code == 200 and body["options"] == [5000], (code, note))
check("the page of the email says the same", says(html("now"), "Payment received: USD 50.00<br>Left to pay: USD 50.00, due before the rental<br>", ">Pay by card</a>"), html("now")[-1800:])
rows = history("now")
check("the emails' history says that the first was not needed, and why", [(v["kind"], v["state"], v["detail"]) for v in rows] == [("requested", "dropped", "The booking was paid first."), ("reserved", "sent", None)], rows)
check("and has no link in it", "key=" not in json.dumps(rows) and not re.search(r"/balance\?store=\S+#\d+\.", json.dumps(rows)), rows)
check("the store hears of the request and of the payment", all(jobs(email, f"%{t}%#{o['id']}") == 1 for t in ("New booking request", "Payment received")))
books("whole")
pays_now("whole", amount=10000)
post_round()
check("whoever pays all of it reads that nothing is left", got("whole") and len(got("whole")) == 1 and says(text("whole"), "Payment received: USD 100.00\nNothing is left to pay.\n") and "Pay by card" not in text("whole"), (got("whole"), text("whole")))

# ------------------------------------------------------------------ However Relay hears of the payment
found = lambda name: overlay({"method": "GET", "path": r"^/v1/checkout/sessions/[^/]+$",
                              "fields": dict(status="complete", payment_status="paid", amount_total=5000, currency="usd", payment_intent="pi_" + name, metadata=meta(answers[name]["receipt"]))})
for name, look in dict(sync=lambda: owner("sync", answers["sync"]["receipt"]), expire=lambda: owner("expire", answers["expire"]["receipt"]),
                       again=lambda: public("online", id=answers["again"]["card"]["id"], key=answers["again"]["card"]["key"], amount=5000)).items():
    books(name)
    opens(name)
    found(name)
    code, body = look()
    overlay()
    assert code == 200 and order_of(name)["paid"] == 5000, (name, code, body)
post_round()
for name, what in dict(sync="“Check payment status”", expire="closing a link that was paid", again="pressing the button once more on the page").items():
    check(f"one email when Relay hears of it by {what}", len(got(name)) == 1 and says(text(name), "Booking confirmed.", "Payment received: USD 50.00"), got(name))

# The webhook got lost and nobody presses anything. The worker asks Stripe, once the card page has
# ended (it has Stripe's stand-in only at the address of the tests, and no key to send emails then).
ask = dict(RELAY_ORIGIN=os.environ["RELAY_ORIGIN"], RELAY_LOCAL="1", RESEND_API_KEY="", STRIPE_SECRET_KEY="sk_test_relay_fixture", STRIPE_WEBHOOK_SECRET=RENTAL_SECRET)
for name in ("lost", "lapsed"):
    books(name)
    opens(name)
found("lost")
worker(**ask)
check("the worker does not ask while the card page is open", order_of("lost")["paid"] == 0 and order_of("lost")["checkout"])
sql(f"update orders set record=jsonb_set(record,'{{checkout,until}}',to_jsonb((extract(epoch from now())*1000-1000)::bigint)) where space='{space}' and id={answers['lost']['receipt']}")
p = worker(**ask)
check("afterwards it finds the payment", p.returncode == 0 and order_of("lost")["paid"] == 5000 and order_of("lost")["status"] == "Reserved", (p.stderr[-400:], order_of("lost")))
overlay({"method": "GET", "path": r"^/v1/checkout/sessions/[^/]+$", "fields": dict(status="expired", payment_status="unpaid", metadata=meta(answers["lapsed"]["receipt"]))})
sql(f"update orders set record=jsonb_set(record,'{{checkout,until}}',to_jsonb((extract(epoch from now())*1000-1000)::bigint)) where space='{space}' and id={answers['lapsed']['receipt']}")
p = worker(**ask)
overlay()
check("or that nobody paid", p.returncode == 0 and "checkout" not in order_of("lapsed") and order_of("lapsed")["paid"] == 0, (p.stderr[-400:], order_of("lapsed")))
for name in ("lost", "lapsed"):
    later(name, 12)
post_round()
check("so whoever paid gets the one email about it, and no request to pay again", len(got("lost")) == 1 and says(text("lost"), "Booking confirmed.", "Payment received: USD 50.00"), got("lost"))
check("and whoever did not the one about their request", len(got("lapsed")) == 1 and got("lapsed")[0].startswith("We got your booking request"), got("lapsed"))

# ------------------------------------------------------------------ Books and does not pay
for name in ("closes", "leaves", "silent"):
    books(name)
page = opens("leaves")
opens("silent")
check("the card page is known to end in half an hour", 25 < (page.get("until", 0) / 1000 - time.time()) / 60 <= 31.1, page)
for name in ("closes", "leaves", "silent"):
    later(name, 11)
post_round()
check("whoever closed the tab gets the email about their request", got("closes") == [f"We got your booking request #{answers['closes']['receipt']}"], got("closes"))
note = text("closes")
o = order_of("closes")
check("it has the dates, the amounts and a link", says(note, span(o), "Total: USD 100.00", "Booking deposit due now: USD 50.00 of USD 100.00. The rest is due before the rental.", "security deposit, on top of the total: USD 50.00",
                                                       "Pay by card to hold your date: "), note)
at = link(note) if "/balance?store=" in note else {"id": 0, "key": ""}
code, body = public("balance", **at)
check("that leads to a page to pay on", code == 200 and body["options"] == [5000, 10000], (code, body))
check("whoever is still on the card page gets nothing yet", got("leaves") == [] == got("silent"), (got("leaves"), got("silent")))
later("leaves", 21)
later("silent", 21)
stripe_says("leaves", state="expired")
post_round()
check("it leaves once the card page has ended", len(got("leaves")) == 1 and got("leaves")[0].startswith("We got your booking request"), got("leaves"))
check("also when Stripe never said so", len(got("silent")) == 1 and got("silent")[0].startswith("We got your booking request"), got("silent"))
overlay({"method": "POST", "path": r"^/v1/checkout/sessions$", "fields": {"id": "cs_later", "url": "https://checkout.stripe.com/c/pay/later", "expires_at": int(time.time()) + 1860}})
code, body = public("online", **{**at, "id": int(at["id"])}, link=True, amount=5000)
overlay()
stripe_says("closes")
post_round()
check("paying from that email days later is one more email, not two", code == 200 and len(got("closes")) == 2 and says(text("closes"), "Booking confirmed.", "Payment received: USD 50.00", "Left to pay: USD 50.00, due before the rental"), (code, got("closes")))

# A store that holds the dates for one hour only.
sql(f"update spaces set prefs=prefs||'{{\"hours\":1}}' where id='{space}'")
books("brief")
opens("brief")
later("brief", 32)
stripe_says("brief", state="expired")
opens("brief")
post_round()
check("on a second card page the email still waits", got("brief") == [], got("brief"))
later("brief", 19)
post_round()
o = order_of("brief")
check("but not beyond the time the dates are held", len(got("brief")) == 1 and o["status"] == "Requested" and o["until"] > time.time() * 1000 and o["checkout"]["until"] > o["until"], (got("brief"), o.get("until"), o.get("checkout")))
sql(f"update spaces set prefs=prefs-'hours' where id='{space}'")

# ------------------------------------------------------------------ What happens to the booking while the email waits
for name in ("moved", "byhand", "off", "cash", "over"):
    books(name)
o = order_of("moved")
new = dict(start=str(start + datetime.timedelta(days=901)), end=str(start + datetime.timedelta(days=903)))
write(a, "order", id=o["id"], c=o["c"], lines=[{"id": tent["id"], "qty": 2}], **new)
status("byhand", "Reserved")
edit("byhand", note="By the side gate")
status("off", "Canceled")
write(a, "payment", id=answers["cash"]["receipt"], amount=2000, method="Cash")
post_round()
check("the store confirms it by hand: they hear that", len(got("byhand")) == 1 and got("byhand")[0].startswith("Booking confirmed") and says(text("byhand"), "Pay by card: ") and "Payment received" not in text("byhand"), got("byhand"))
check("or cancels it", got("off") == [f"Booking #{answers['off']['receipt']} is canceled"], got("off"))
check("or takes cash for it", got("cash") == ["Payment received: USD 20.00"] and says(text("cash"), "Left to pay: USD 80.00", "security deposit, on top of the total: USD 50.00", "/balance?store="), (got("cash"), text("cash")))
for name in ("moved", "byhand", "off", "cash"):
    later(name, 11)
post_round()
check("and nobody is thanked for a request after that", [len(got(n)) for n in ("byhand", "off", "cash")] == [1, 1, 1], [got(n) for n in ("byhand", "off", "cash")])
note, o = text("moved"), order_of("moved")
check("the store changed the dates and the items: the email has them as they are now", len(got("moved")) == 1 and says(note, span(o), "2 × Frame tent", "Total: USD " + format(balance(o) / 100, ".2f")), (got("moved"), note))
books("asked")
overlay({"method": "POST", "path": r"^/v1/checkout/sessions$", "fields": {"id": "cs_asked", "url": "https://checkout.stripe.com/c/pay/asked", "expires_at": int(time.time()) + 1860}})
code, body = owner("charge", answers["asked"]["receipt"], amount=5000)
overlay()
post_round()
later("asked", 40)
post_round()
check("or sends a link to pay: that is the email, and none about the request after it", code == 200 and got("asked") == [f"Payment link for booking #{answers['asked']['receipt']}"] and says(text("asked"), "Total: USD 100.00", "/balance?store="), (code, body, got("asked")))
later("over", 60 * 24)
post_round()
check("a hold that ran out while no worker ran: only that", got("over") and len(got("over")) == 1 and got("over")[0].startswith("Your hold for"), got("over"))
later("over", 60)

# ------------------------------------------------------------------ A store that confirms by hand
setup(autoReserve=False)
books("hand")
pays_now("hand")
post_round()
check("paid, not confirmed: one email about the payment", got("hand") == ["Payment received: USD 50.00"], got("hand"))
check("which says that the booking is not confirmed yet, and has the link", says(text("hand"), "Payment received: USD 50.00\n", "Left to pay: USD 50.00, due before the rental\n", "We still have to confirm your booking.", "Pay by card: ", "/balance?store="), text("hand"))
status("hand", "Reserved")
later("hand", 60)
post_round()
check("and one more when the store confirms it", len(got("hand")) == 2 and got("hand")[1].startswith("Booking confirmed"), got("hand"))
setup()
write(a, "product", name="Only one", rate=10000, stock=1, visible=True)
write(a, "trialOrder", start=str(start), end=str(start + datetime.timedelta(days=1)))
publish(run("preflight"))
frame, tent = tent, next(p for p in get(guest, path)["products"] if p["name"] == "Only one")
books("taken")
sql(f"update products set f_stock=0 where space='{space}' and f_name='Only one'")
pays_now("taken")
post_round()
check("paid, and somebody else had the last one: one email that does not say confirmed", got("taken") == ["Payment received: USD 50.00"] and "We still have to confirm your booking." in text("taken") and order_of("taken")["status"] == "Requested", (got("taken"), text("taken")))
check("and the store hears why", jobs(email, f"%Paid, not reserved%#{answers['taken']['receipt']}") == 1)
tent = frame

# ------------------------------------------------------------------ Emails the store switched off
switch("paid", False)
books("nopaid")
pays_now("nopaid")
switch("paid", True)
switch("reserved", False)
books("noreserved")
pays_now("noreserved")
books("quiet")
status("quiet", "Reserved")
write(a, "coupons", name="ONCE", kind="Percentage", value=1000, minimum=0, limit=0, once=True, enabled=True, scope="All products", ids=[])
books("coded", code="ONCE")
status("coded", "Reserved")
sql(f"delete from jobs where space='{space}' and recipient='{who('coded')}'")
books("coded", code="ONCE")
edit("coded", code="")
edit("coded", code="", note="Side gate")
books("given", code="ONCE")
status("given", "Reserved")
sql(f"delete from jobs where space='{space}' and recipient='{who('given')}'")
books("given", code="ONCE")
edit("given", code="")
write(a, "customer", name="Kim", email=who("givento"))
edit("given", code="", c=next(p["id"] for p in get(a, "/api")["people"] if p["email"] == who("givento")))
switch("paid", False)
books("none")
pays_now("none")
switch("requested", False)
books("silence")
pays_now("silence")
switch("requested", True)
switch("reserved", True)
setup(autoReserve=False)
books("nopaidhand")
pays_now("nopaidhand")
setup()
books("nopaidcash")
write(a, "payment", id=answers["nopaidcash"]["receipt"], amount=2000, method="Cash")
switch("paid", True)
switch("requested", False)
books("nolink")
opens("nolink")
books("linked")
opens("linked")
stripe_says("linked")
books("nopress")
switch("requested", True)
post_round()
check("Payment received is off: the confirmation has the payment in it", len(got("nopaid")) == 1 and says(text("nopaid"), "Booking confirmed.", "Payment received: USD 50.00", "Left to pay: USD 50.00"), got("nopaid"))
check("Booking confirmed is off: the receipt says that it is confirmed", got("noreserved") == ["Payment received: USD 50.00"] and says(text("noreserved"), "Your booking is confirmed.", "Left to pay: USD 50.00, due before the rental", "Pay by card: "), (got("noreserved"), text("noreserved")))
check("both are off: the one about their request says it all", len(got("none")) == 1 and got("none")[0].startswith("We got your booking request") and says(text("none"), "Payment received: USD 50.00\n", "Left to pay: USD 50.00, due before the rental", "Your booking is confirmed.", "Pay by card: "), (got("none"), text("none")))
check("all three are off: none", got("silence") == [] and order_of("silence")["paid"] == 5000, got("silence"))
check("Payment received is off and the store confirms by hand: the one about their request says it all", len(got("nopaidhand")) == 1 and got("nopaidhand")[0].startswith("We got your booking request")
      and says(text("nopaidhand"), "Payment received: USD 50.00\n", "Left to pay: USD 50.00, due before the rental", "We still have to confirm your booking.", "Pay by card: "), (got("nopaidhand"), text("nopaidhand")))
check("Booking request received is off: the link to pay waits too", got("nolink") == [] and got("nopress") == [], (got("nolink"), got("nopress")))
check("and whoever pays gets the one email", len(got("linked")) == 1 and says(text("linked"), "Booking confirmed.", "Payment received: USD 50.00"), got("linked"))
for name in ("none", "nolink", "linked", "quiet", "coded", "given", "silence", "nopaidhand", "nopaidcash"):
    later(name, 33)
post_round()
check("whoever does not gets a link that lasts, once the card page has ended", len(got("nolink")) == 1 and got("nolink")[0].startswith("Payment link") and says(text("nolink"), "Booking deposit due now: USD 50.00 of USD 100.00", "/balance?store=")
      and "checkout.stripe.com" not in text("nolink"), (got("nolink"), text("nolink")))
check("and nobody else anything", got("silence") == [] and [len(got(n)) for n in ("none", "linked", "nopaidhand")] == [1, 1, 1], [got(n) for n in ("silence", "none", "linked", "nopaidhand")])
check("confirmed by hand with that email off: they still have the one about their request", len(got("quiet")) == 1 and got("quiet")[0].startswith("We got your booking request"), got("quiet"))
check("with a button to pay, which does not say that this holds the date", "Pay by card: " in text("quiet") and "to hold your date" not in text("quiet"), text("quiet"))
check("the store took a code off that they had used before: it says so, with the price as it is now", len(got("coded")) == 1 and got("coded")[0].startswith("We got your booking request")
      and says(text("coded"), "We took the code ONCE off, because it works once for each customer.\n", "Total: USD 100.00"), (got("coded"), text("coded")))
check("but not to somebody else the store gave the booking to", got("given") == [] and len(got("givento")) == 1 and "ONCE" not in text("givento"), (got("given"), got("givento"), text("givento")))
check("cash with the email about payments off: the same, with what is paid", len(got("nopaidcash")) == 1 and got("nopaidcash")[0].startswith("We got your booking request") and says(text("nopaidcash"), "Already paid: USD 20.00\n", "Left to pay: USD 80.00", "Pay by card: ")
      and "to hold your date" not in text("nopaidcash"), (got("nopaidcash"), text("nopaidcash")))

# ------------------------------------------------------------------ Invoices that automations make
rule("Bill", "Payment")
books("billed")
pays_now("billed")
switch("paid", False)
switch("reserved", False)
books("billasked")
pays_now("billasked")
switch("requested", False)
books("billonly")
pays_now("billonly")
switch("requested", True)
switch("paid", True)
switch("reserved", True)
setup(autoReserve=False)
books("billhand")
pays_now("billhand")
setup()
books("billmore")
pays_now("billmore")
edit("billmore", lines=[{"id": tent["id"], "qty": 2}])
books("billgiven")
pays_now("billgiven")
edit("billgiven", lines=[{"id": tent["id"], "qty": 2}], c=next(p["id"] for p in get(a, "/api")["people"] if p["email"] == who("givento")))
switch("paid", False)
switch("reserved", False)
books("billmoved")
pays_now("billmoved")
edit("billmoved", lines=[{"id": tent["id"], "qty": 2}])
switch("paid", True)
switch("reserved", True)
no_rules()
rule("Bill", "Reserved")
books("billlate")
pays_now("billlate")
post_round()
for name in ("billed", "billlate"):
    note = text(name)
    n = next((v["id"] for v in get(a, "/api")["documents"] if v["order"]["id"] == answers[name]["receipt"]), None)
    check("the invoice of an automation on " + ("the payment" if name == "billed" else "reserving") + " is in the same email", len(got(name)) == 1 and n and says(note, "Booking confirmed.", "Payment received: USD 50.00", f"Invoice #{n}", "1 × Frame tent", "Total USD 100.00", "Paid USD 50.00"), (got(name), note))
check("each in a box of its own on the page", html("billed").count("background:#f7f9fb") == 2, html("billed")[-1500:])
check("also when the store confirms by hand", got("billhand") == ["Payment received: USD 50.00"] and says(text("billhand"), "Invoice #", "Paid USD 50.00"), got("billhand"))
check("and with both emails off, in the one about the request", len(got("billasked")) == 1 and got("billasked")[0].startswith("We got your booking request") and says(text("billasked"), "Payment received: USD 50.00", "Invoice #"), (got("billasked"), text("billasked")))
check("with all of them off the invoice still goes, as invoices always do", len(got("billonly")) == 1 and got("billonly")[0].startswith("Invoice #"), got("billonly"))
check("somebody else the store gave a booking to gets no invoice in the first one's name", got("billgiven") == [] and len(got("givento")) == 2 and "Invoice #" not in text("givento"), (got("billgiven"), got("givento"), text("givento")))
for name, begins in dict(billmore="Booking updated", billmoved="We got your booking request").items():
    n = next((v["id"] for v in get(a, "/api")["documents"] if v["order"]["id"] == answers[name]["receipt"]), None)
    check(f"the store changed the booking before “{begins}” left: the invoice is in that one", len(got(name)) == 1 and got(name)[0].startswith(begins) and n and text(name).count(f"Invoice #{n}\n") == 1
          and says(text(name), "2 × Frame tent", "Already paid: USD 50.00", "Total USD 100.00", "Paid USD 50.00"), (got(name), text(name)))
no_rules()

# ------------------------------------------------------------------ As before
sql(f"update spaces set prefs=prefs||'{{\"ready\":false}}' where id='{space}'")
books("nocard")
sql(f"update spaces set prefs=prefs||'{{\"ready\":true}}' where id='{space}'")
setup(upfront="Nothing")
books("nothing")
post_round()
check("a store without card payments writes at once", got("nocard") == [f"We got your booking request #{answers['nocard']['receipt']}"], got("nocard"))
check("so does one that asks for nothing yet", got("nothing") == [f"We got your booking request #{answers['nothing']['receipt']}"], got("nothing"))
setup()
rule("Bill", "Payment")
o = order_of("now")
at = link(next(m["text"] for m in inbox[who("now")] if "/balance?store=" in m["text"]))
overlay({"method": "POST", "path": r"^/v1/checkout/sessions$", "fields": {"id": "cs_rest", "expires_at": int(time.time()) + 1860}})
code, body = public("online", **{**at, "id": int(at["id"])}, link=True, amount=2000 + 3000)
overlay()
before = len(got("now"))
stripe_says("now")
write(a, "payment", id=answers["byhand"]["receipt"], amount=1000, method="Cash")
code2, body2 = owner("refund", answers["whole"]["receipt"], amount=1000, pi="pi_whole")
post_round()
check("a later payment for a confirmed booking: an email about it, and the invoice", sorted(s.split(" ")[0] for s in got("now")[before:]) == ["Invoice", "Payment"], got("now"))
check("cash the store took: the same", sorted(s.split(" ")[0] for s in got("byhand")[1:]) == ["Invoice", "Payment"], got("byhand"))
check("a refund: an email about it", got("whole")[1:] == ["Refund issued: USD 10.00"], (code2, body2, got("whole")))
no_rules()
code, body = owner("hold", answers["sync"]["receipt"], amount=5000)
post_round()
o = order_of("sync")
deliver("/hooks", RENTAL_SECRET, event("checkout.session.completed", completed(o["id"], o["checkout"]["id"], 5000, "pi_held", paid=False), acct))
post_round()
check("a deposit the store asks for: the email that asks, and none when it is held", len(got("sync")) == 2 and got("sync")[1].startswith("Security deposit for booking") and order_of("sync")["held"], (code, body, got("sync")))

# A quote the store sent, accepted and paid on its page.
write(a, "customer", name="Quote", email=who("quote"))
c = next(p["id"] for p in get(a, "/api")["people"] if p["email"] == who("quote"))
write(a, "order", c=c, lines=[{"id": tent["id"], "qty": 1}], start=str(start + datetime.timedelta(days=1000)), end=str(start + datetime.timedelta(days=1001)), draft=True)
oid = get(a, "/api")["orders"][0]["id"]
answers["quote"] = {"receipt": oid}
write(a, "sendQuote", id=oid)
post_round()
at = link(text("quote"))
code, body = public("balance", **{**at, "id": int(at["id"])})
code, body = public("accept", id=int(at["id"]), key=at["key"], name="Dana Doe", accepted=True, round=body["quote"]["round"], total=body["quote"]["total"])
post_round()
check("a quote that is accepted: the confirmation", code == 200 and len(got("quote")) == 2 and got("quote")[1].startswith("Booking confirmed"), (code, body, got("quote")))
overlay({"method": "POST", "path": r"^/v1/checkout/sessions$", "fields": {"id": "cs_quote", "expires_at": int(time.time()) + 1860}})
code, body = public("online", id=int(at["id"]), key=at["key"], link=True, amount=5000)
overlay()
stripe_says("quote")
post_round()
check("and paid: the receipt", code == 200 and got("quote")[2:] == ["Payment received: USD 50.00"], (code, body, got("quote")))

# ------------------------------------------------------------------ The store's own wording, and what the Emails page says
words_ = lambda *v: [{"type": "text", "text": x} if isinstance(x, str) else {"type": "field", "attrs": {"name": x[0]}} for x in v]
code, body = call(a, "save", "/emails", space=space, kind="reserved", subject=words_("Yes! ", ["update"], " for ", ["event_day"]),
                  body={"type": "doc", "content": [{"type": "paragraph", "content": words_("Hooray ", ["first_name"], ", you have paid ", ["paid"], " and ", ["balance"], " is open.")}]})
check("the store writes its own confirmation", code == 200, (code, body))
code, seen = call(a, "preview", "/emails", space=space, kind="reserved")
check("its preview shows the payment that came with it", code == 200 and "Payment received: USD " in json.dumps(seen) and "Left to pay: USD " in json.dumps(seen), json.dumps(seen)[-900:])
books("own")
pays_now("own")
post_round()
check("it goes out in the store's words, with the payment below", len(got("own")) == 1 and got("own")[0].startswith("Yes! Booking confirmed for ") and says(text("own"), "Hooray Rent, you have paid USD 50.00 and USD 50.00 is open.", "Payment received: USD 50.00", "Left to pay: USD 50.00"), (got("own"), text("own")))
call(a, "reset", "/emails", space=space, kind="reserved")

# ------------------------------------------------------------------ The mail service is down for a while
books("outage")
away("outage")
pays_now("outage")
back("outage")
later("outage", 60)
post_round()
check("a request that could not leave and was paid meanwhile: still one email", len(got("outage")) == 1 and got("outage")[0].startswith("Booking confirmed"), got("outage"))
for name in ("confirms", "changed", "added"):
    books(name)
pays_now("changed")
setup(autoReserve=False)
pays_now("added", amount=10000)
setup()
away("confirms", "changed", "added")
edit("changed", lines=[{"id": tent["id"], "qty": 2}])
switch("reserved", False)
edit("confirms", start=str(start + datetime.timedelta(days=1111)), end=str(start + datetime.timedelta(days=1112)))
edit("added", lines=[{"id": tent["id"], "qty": 2}])
switch("reserved", True)
back("confirms", "changed", "added")
check("the store confirmed it on other dates after a first try, with that email off: the one about the request has them", len(got("confirms")) == 1 and says(text("confirms"), span(order_of("confirms")), "Pay by card: ") and "to hold your date" not in text("confirms"), (got("confirms"), history("confirms")))
check("the store changed a booking whose confirmation waits: the news says what is paid", len(got("changed")) == 1 and got("changed")[0].startswith("Booking updated") and says(text("changed"), "Already paid: USD 50.00\n", "Left to pay: USD 150.00", "Total: USD 200.00"), (got("changed"), text("changed")))
check("a receipt that waits does not say that nothing is left when something is again", len(got("added")) == 1 and says(text("added"), "Payment received: USD 100.00\n", "Left to pay: USD 100.00", "Total: USD 200.00") and "Nothing is left" not in text("added"), (got("added"), text("added")))

# Cards can be switched off at the store between booking and the email.
books("unready")
later("unready", 11)
sql(f"update spaces set prefs=prefs||'{{\"ready\":false}}' where id='{space}'")
post_round()
sql(f"update spaces set prefs=prefs||'{{\"ready\":true}}' where id='{space}'")
check("a store that takes no cards any more sends no button to pay with", len(got("unready")) == 1 and "/balance?store=" not in text("unready") and "to hold your date" not in html("unready"), text("unready"))

passed = sum(results)
print(f"\n{passed}/{len(results)} checks of the emails around a payment passed")
sys.exit(0 if passed == len(results) else 1)
