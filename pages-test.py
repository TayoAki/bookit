"""What staff and customers find after a press, in a real browser (agreement-qa.sh runs it,
because it has the browser).

What the server does is tested elsewhere. Here are the parts only a page can get wrong: a
question before what cannot be undone, what was typed while somebody else saved, whose
address an order goes to, the phone's Back button, where the keyboard goes on, and what a
role is not offered.
"""
import base64, csv, io, json, os, re, subprocess, sys
from pypdf import PdfReader
from zoneinfo import ZoneInfo

# A business with a store ready to publish (the setup publishing.py uses).
exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:600]))


# The store's own day, which is what can be handed over.
today = datetime.datetime.now(ZoneInfo("America/New_York")).date()
short_day = lambda d: f"{d:%b %-d, %Y}"


publish(run("preflight"))
write(a, "settings", name="Pages Co", open=True, minimum=1, lead=0, amount=0, delivery=True, deliveryFee=25, tax=0, email=email,
      accounts="Optional", registration=True, verify=True, **{"day" + str(i): True for i in range(7)})
ladder = write(a, "product", name="Ladder", rate=700, stock=1, visible=True)["products"][-1]["id"]
chair = write(a, "product", name="Chair", rate=500, stock=20, visible=True, replace=3000)["products"][-1]["id"]
stool = write(a, "product", name="Stool", rate=500, stock=8, visible=False, replace=3000)["products"][-1]["id"]
write(a, "coupons", name="SPRING15", kind="Percentage", value=1500, minimum=5000, scope="All products", ids=[], limit=0, once=True, enabled=True)
# Card payments are on: agreement-qa.sh has stripe-mock behind the app.
subprocess.run(["psql", "-XAtqc", "update spaces set prefs=prefs||'{\"ready\":true,\"account\":\"acct_pages\"}' " f"where id='{space}'"], check=True)
ann, dev = (write(a, "customer", name=name, email=name.lower() + "-" + prefix + "@example.com", address=address, phone="813 555 0123")["people"][-1]["id"]
            for name, address in (("Ann", "12 Oak St, Tampa"), ("Dev", "4 Elm St, Clearwater, FL 33755")))


def booked(c, first, item=None, qty=4, **kw):
    return max(o["id"] for o in write(a, "order", c=c, start=str(today + datetime.timedelta(days=first)), end=str(today + datetime.timedelta(days=first + 1)), lines=[{"id": item or chair, "qty": qty}], **kw)["orders"])


orders = {"open": booked(ann, 8, delivery=True, address="12 Oak St, Tampa", zip="33602"), "out": booked(dev, 0), "held": booked(dev, 5),
          "missed": booked(ann, 0), "later": booked(ann, 0), "busy": booked(dev, 0, stool), "short": booked(dev, 9, ladder, 1)}
for k in ("out", "later"):
    r = a.post(url + "/api", json=dict(op="status", workspace=space, rev=get(a, "/api")["rev"], id=orders[k], status="Out"))
    assert r.ok, r.text
# Half of what was paid went back, nobody said whether it is owed again, and then came a charge.
orders["given"] = booked(ann, 0)
for change in (dict(op="payment", amount=2000, method="Cash"), dict(op="status", status="Out"), dict(op="payment", amount=1000, method="Cash", refund=True), dict(op="charge", name="Fuel", amount=500)):
    r = a.post(url + "/api", json=dict(change, workspace=space, rev=get(a, "/api")["rev"], id=orders["given"]))
    assert r.ok, (change, r.text)
# A crew brings one of four back, finds one broken, and leaves two there.
crew_mail, crew = "crew-" + prefix + "@example.com", new()
post(a, "invite", email=crew_mail, space=space, role="Crew")
post(crew, "accept", key=key(crew_mail), password=pw)
orders["crewed"] = booked(dev, 0, stool, delivery=True, address="4 Elm St, Clearwater", zip="33755")
for change in (dict(status="Out"), dict(status="Returned", missing=[{"id": stool, "qty": 1}], still=[{"id": stool, "qty": 2}])):
    r = crew.post(url + "/api", json=dict(op="status", workspace=space, rev=get(crew, "/api")["rev"], id=orders["crewed"], **change))
    assert r.ok, (change, r.text)
# Three days ago, and nobody pressed anything.
subprocess.run(["psql", "-XAtqc", f"update orders set f_start='{today - datetime.timedelta(days=3)}',f_end='{today - datetime.timedelta(days=2)}' where space='{space}' and id={orders['missed']}"], check=True)
subprocess.run(["psql", "-XAtqc", "update orders set f_deposit=5000,f_paid=1000,record=(record-'__payments')||'{\"deposit\":5000,\"held\":true,\"authorization\":\"pi_pages\",\"cardPaid\":1000,"
                f"\"payments\":[{{\"pi\":\"pi_paid\",\"date\":\"{today}\",\"amount\":1000,\"method\":\"Stripe\",\"remaining\":1000}}]}}' where space='{space}' and id={orders['held']}"], check=True)
# Paid by card and refunded, and three weeks ago Stripe said that a part of that did not work.
orders["failed"] = booked(ann, 60, qty=10)
long_ago = today - datetime.timedelta(days=21)
subprocess.run(["psql", "-XAtqc", "update orders set f_paid=5000,record=(record-'__payments')||'{\"cardPaid\":5000,"
                f"\"payments\":[{{\"pi\":\"pi_failed\",\"date\":\"{long_ago}\",\"amount\":5000,\"method\":\"Stripe\",\"remaining\":5000}},"
                f"{{\"pi\":\"pi_failed\",\"date\":\"{long_ago}\",\"amount\":-5000,\"method\":\"Stripe\",\"remaining\":0,\"refund\":\"re_failed\",\"reversed\":true}},"
                f"{{\"pi\":\"pi_failed\",\"date\":\"{long_ago}\",\"amount\":5000,\"method\":\"Stripe\",\"remaining\":0,\"note\":\"Refund failed\"}}]}}' where space='{space}' and id={orders['failed']}"], check=True)
# A draft again while all of it was on its way back, and then a refund failed. By then something else had gone back, in cash and to another card.
orders["draft"] = booked(ann, 61, qty=1)
day_before = str(long_ago - datetime.timedelta(days=1))
of_card = lambda pi, amount, **kw: dict(dict(pi=pi, date=day_before, amount=amount, method="Stripe", remaining=0), **kw)
went_back = [of_card("pi_one", 6000, remaining=4000), of_card("pi_two", 4000, remaining=3000), dict(date=day_before, amount=1000, method="Cash"),
             of_card("pi_one", -2000, refund="re_one", reversed=True), of_card("pi_one", 2000, note="Refund failed"), dict(date=day_before, amount=-3000, method="Cash", card=2000),
             of_card("pi_one", -4000, refund="re_two", reversed=True), of_card("pi_one", 4000, note="Refund failed"), of_card("pi_two", -1000, refund="re_three")]
subprocess.run(["psql", "-XAtqc", f"update orders set f_status='Draft',f_paid=7000,record=(record-'__payments')||'{json.dumps(dict(cardPaid=7000, payments=went_back))}' where space='{space}' and id={orders['draft']}"], check=True)
# Paid by card, back since, and then it became less.
orders["tooMuch"] = booked(ann, 62)
subprocess.run(["psql", "-XAtqc", f"update orders set f_status='Returned',f_start='{today - datetime.timedelta(days=6)}',f_end='{today - datetime.timedelta(days=5)}',f_paid=2500,record=(record-'__payments')||'{{\"cardPaid\":2500,"
                f"\"payments\":[{{\"pi\":\"pi_much\",\"date\":\"{today}\",\"amount\":2500,\"method\":\"Stripe\",\"remaining\":2500}}]}}' where space='{space}' and id={orders['tooMuch']}"], check=True)
# One order with more on it than a page holds, for the printer.
pieces = [write(a, "product", name=f"Piece {n:02}", rate=100, stock=1, visible=False)["products"][-1]["id"] for n in range(1, 46)]
bo = write(a, "customer", name="Bo", email="bo-" + prefix + "@example.com", phone="555 0177", address="9 Pine St, Tampa")["people"][-1]["id"]
orders["priced"] = booked(ann, 12)
orders["long"] = max(o["id"] for o in write(a, "order", c=bo, start=str(today + datetime.timedelta(days=15)), end=str(today + datetime.timedelta(days=16)), lines=[{"id": i, "qty": 1} for i in pieces],
                                            note="Two crew needed.", tags="loud")["orders"])
write(a, "payment", id=orders["long"], amount=1000, method="Cash")
# An order with everything that can happen to its price: a coupon, more days for the price it
# had, a charge that came later, and a refund that is not owed again.
tess = write(a, "customer", name="Tess", email="tess-" + prefix + "@example.com", customerTax=7)["people"][-1]["id"]
stage = write(a, "product", name="Stage", rate=500, stock=12, visible=False)["products"][-1]["id"]
orders["kept"] = booked(tess, 0, stage, 12, code="SPRING15")
for change in (dict(op="status", status="Out"), dict(op="extend", end=str(today + datetime.timedelta(days=3)), keep=True), dict(op="charge", name="Cleaning", amount=1000),
               dict(op="payment", amount=6527, method="Cash"), dict(op="payment", amount=1000, method="Cash", refund=True, owed=False)):
    r = a.post(url + "/api", json=dict(workspace=space, rev=get(a, "/api")["rev"], id=orders["kept"], **change))
    assert r.ok, (change, r.text)
# A guest types the same address and the same code.
r = guest.post(url + path, json=dict(op="request", name="Tess", email="tess-" + prefix + "@example.com", start=str(today + datetime.timedelta(days=20)), end=str(today + datetime.timedelta(days=21)),
                                     lines=[dict(next(p for p in get(guest, path)["products"] if p["id"] == chair), qty=12)], code="SPRING15"))
assert r.ok, r.text
orders["again"] = r.json()["receipt"]
# Somebody who pays and whose payments are typed in later.
lou = write(a, "customer", name="Lou Friday", email="lou-" + prefix + "@example.com")["people"][-1]["id"]
booth = write(a, "product", name="Booth", rate=10000, stock=1, visible=False, deposit=5000)["products"][-1]["id"]
orders["paidLate"] = booked(lou, 40, booth, 1)
# Two items of which one is back, and an order with a deposit that is over.
rope, flag = (write(a, "product", name=name, rate=500, stock=4, visible=False, deposit=2000)["products"][-1]["id"] for name in ("Rope", "Flag"))
orders["done"] = booked(dev, 0, flag, 1)
orders["split"] = max(o["id"] for o in write(a, "order", c=dev, start=str(today), end=str(today + datetime.timedelta(days=1)), lines=[{"id": rope, "qty": 1}, {"id": flag, "qty": 1}])["orders"])
for k, change in (("split", dict(status="Out")), ("split", dict(status="Returned", still=[{"id": flag, "qty": 1}])), ("done", dict(status="Out"))):
    r = a.post(url + "/api", json=dict(op="status", workspace=space, rev=get(a, "/api")["rev"], id=orders[k], **change))
    assert r.ok, (k, change, r.text)
# Somebody who is there twice, as a guest is after two bookings.
write(a, "customer", name="Bo José", email="bo-" + prefix + "@example.com")
# Somebody whose account is on the first of two records, which has a discount.
moe = "moe-" + prefix + "@example.com"
write(a, "customer", name="Moe First", email=moe, discount=1000)
shopper = new()
for change in (dict(op="register", name="Moe"), dict(op="redeem")):
    code = change["op"] == "redeem" and next(m["code"] for m in get(a, "/api")["outbox"] if m["email"] == moe)
    r = shopper.post(url + path, json=dict(change, email=moe, password=pw, consent="on", code=code))
    assert r.ok, (change, r.text)
write(a, "customer", name="Moe Second", email=moe)
subprocess.run(["psql", "-XAtqc", "update spaces set config=config||'{\"address\":\"1 Harbor Way, Tampa\",\"phone\":\"555 0100\"}' "
                f"where id='{space}'"], check=True)
clerk = "clerk-" + prefix + "@example.com"
subprocess.run(["psql", "-XAtqc", f"with s as (insert into staff(email,digest) values('{clerk}','x') returning id) insert into roles(space,who,kind) select '{space}',id,'Clerk' from s"], check=True)


def walk(**kw):
    p = subprocess.run(["node", "pages-walk.mjs", json.dumps({
        "url": url, "store": url + "/?store=" + prefix, "orders": orders, "people": {"ann": ann, "dev": dev}, "email": "kay-" + prefix + "@example.com",
        "me": email, "password": pw, "staff": clerk,
        "crew": [{"name": c.name, "value": c.value, "url": url} for c in crew.cookies],
        "cookies": [{"name": c.name, "value": c.value, "url": url} for c in a.cookies], **kw})], capture_output=True, text=True, timeout=500)
    return p, json.loads((p.stdout.strip().splitlines() or ["{}"])[-1])


p, went = walk()
failed = went.get("failed", {})
see = lambda name: went.get(name) or {}
why = lambda name: failed.get(name) or went.get(name) or p.stderr[-400:]

v = see("printed")
check("the printed run has the phone numbers and nothing to press, the screen has its Call button instead", v == {"screen": False, "paper": True, "rest": 0}, why("printed"))
v = see("again")
check("staff read on a guest's order where its email used the code before, and take it off there", v == {"note": f"SPRING15 was also used with this email on order #{orders['kept']}. It works once per customer.", "code": "", "off": [900, 0], "left": 0,
                                                                                                                    "next": "The code SPRING15 is taken off once you press Reserve order at the bottom. That confirms the order too."}, why("again"))
v = see("cancel")
check("Cancel order asks first, says who is told, and cancels on the second press",
      v.get("asked") == "Reserved" and "Ann gets an email" in (v.get("told") or "") and v["then"] == "Canceled", why("cancel"))
check("the keyboard is then still in the card of that button", v.get("at") == "order-confirm", why("cancel"))
v = see("count")
check("the office's count is no wider than a phone", v.pop("over", None) == 0, why("count"))
check("a count stays when somebody else saves meanwhile, and can be saved then", v == {"saved": 200, "kept": "3", "gone": 1}, why("count"))
v = see("missed")
check("an order nobody marked is on Overview and among the late ones; handing it over then says that it is over and that nobody is emailed",
      v.get("shown") == 1 and v["late"] == 1 and "is over already" in v["over"] and "gets no email" in v["told"] and (v["asked"], v["status"]) == ("Reserved", "Out"), why("missed"))
check("and it can be taken back", v.get("back") == "Reserved", why("missed"))
v = see("bookingRequests")
ids = v.get("ids", {})
def asks(name, n, tail):
    """The rows about these requests: which order, whose, and what is known of the money and the time."""
    return lambda r: r[0] == f"#{ids.get(name)} · Booking request" and r[1].startswith(n + " · ") and r[1].endswith(tail) and r[2] in ("Requested", "Ends today")
are = lambda rows, *tests: len(rows) == len(tests) and all(t(r) for t, r in zip(tests, rows))
long_name = "Old Palm Homeowners Association"
near, far, far_paid = asks("near", long_name, " · runs out tomorrow"), asks("far", "Cleo Far", " · runs out tomorrow"), asks("far", "Cleo Far", " · paid $5")
base = v["none"][1][0] if v.get("none") else 0
check("booking requests come up on Overview while it is open, what starts first above, and the number in the menu, on the card and in the figure agree",
      v.get("none", [0])[0] == [] and v["none"][1] == [base] * 3 and are(v["came"][0], near, far) and v["came"][1] == [base + 2] * 3 and v["wide"] <= 0, why("bookingRequests"))
check("the figure opens every row of the card on the same page, and the keyboard goes along", v.get("opens", [0, 0, -1])[0] is True and v["opens"][1] == v["opens"][2], v.get("opens"))
check("one with money on it says how much and goes first, and the list of orders offers the same step", are(v.get("paid", [[]])[0], far_paid, near)
      and v["paid"][1][0] == f"#{ids['far']} · Cleo Far" and "Requested" in v["paid"][1] and v["paid"][1][-1] == "Review request", why("bookingRequests"))
check("reserved from there, its row goes and the numbers go down", are(v.get("reserved", [[]])[0], far_paid) and v["reserved"][1:] == ["Reserved", [base + 1] * 3], why("bookingRequests"))
check("where a payment reserves a request by itself, one that is not paid is no work for the store: it is not counted, and the list asks nobody to review it",
      v.get("waits", [0])[:2] == [[], [base] * 3] and v["waits"][2][0] == f"#{ids['itself']} · Ida Itself" and "Requested" in v["waits"][2] and v["waits"][2][-1] == "Open order", why("bookingRequests"))
v = see("twice")
check("on a phone that shows everything twice as large Overview, Orders and an order stay inside it, and no word breaks into its letters", v == {n: [0, []] for n in ("Overview", "Orders", "order")}, v if v.get("Overview") else why("twice"))
v = see("refundFailed")
day_ = f"{long_ago:%b %-d}" + ("" if long_ago.year == today.year else f", {long_ago.year}")
refund = lambda what: [f"#{orders['failed']} · Refund needs review", f"Ann · {what} failed on {day_}"]
failed_row = refund("$50 card refund")
check("a refund that failed stands on top of Needs attention, with whose money it is, how much and since when", v.get("listed") == [failed_row, [failed_row]] and max(v["narrow"]) <= 0, why("refundFailed"))
check("its order says on top what happened and what to do, and a press asks how much goes back to the card", v.get("seen") and all(t in v.get("told", "") for t in (
    "Ann still waits for $50.", f"The refund of $50 to the card failed on {short_day(long_ago)}.", "Refund it to the card again.", "record that with “Record a refund”")) and v["at"] == "Refund to the card" and v["again"] == "50.00", why("refundFailed"))
check("given back in cash, the form starts with that amount and takes no more", v.get("asks") == ["A refund to the card failed, and Ann still waits for $50.", "50.00", 0] and v["most"] is True, why("refundFailed"))
check("what is left of it is on Overview and on the order", v.get("part") == [refund("$30 left to give back, a card refund")] and "Ann still waits for $30." in v["since"] and "$20 of it went back since." in v["since"], why("refundFailed"))
check("whoever only looks reads it and has no button", "Ann still waits for $30." in (v.get("looks") or [""])[0] and "The owner can refund it to the card again." in v["looks"][0] and "record that" not in v["looks"][0] and v["looks"][1] == 0, v.get("looks"))
check("that nothing is to be given back any more asks first, and then the row is gone and no payment changed", "No money moves, and nobody gets an email." in (v.get("said") or "") and (v["kept"], v["same"], v["gone"]) == (1, True, []), why("refundFailed"))
v = see("refundOfDraft")
check("on a draft the button asks for what is left of the same payment, and nothing new can be charged there", v.get("at") == ["Refund to the card", "40.00"] and v["offers"] == ["Refund up to $40 to the card", "Refund up to $30 to the card"], why("refundOfDraft"))
check("the note says what is left if the refund of another payment was for this one", "The refund of $40 to the card failed" in v.get("told", "") and "That money is still with you. Since then $10 of another card payment went back. If that was for this, only $30 is left to give back." in v["told"], why("refundOfDraft"))
check("money given back by hand says how much of it was for a card refund that failed", any("$20 of it for a card refund that failed" in t for t in v.get("rows", [])), why("refundOfDraft"))
v = see("tooMuch")
check("what came by card beyond the price is the next step, and one press asks to give just that back", "The customer paid $5 too much." in v.get("said", "") and v["offer"] == ["Refund to the card", "5.00"], why("tooMuch"))
check("it is not offered by hand, which would leave the card payment as it is", sorted(set(v.get("others", []))) == ["Refund to the card", "Refund up to $25 to the card"], why("tooMuch"))
v = see("later")
check("a charge says what the total becomes, and can be taken back on the order", "The total goes from $20 to $35. $35 is then left" in v.get("sum", "") and v["line"] == 1, why("later"))
check("another end offers the new price and the old one", v.get("end") and "$55 for the new time" in v["prices"][0] and "$35, as it is now" in v["prices"][1], why("later"))
v = see("given")
check("after a refund nobody said a word about and a charge, the store can still let go of the refund, and just that",
      "You refunded $10, so that much is open again. It is part of what is left to pay." in v.get("told", "") and v["left"] == [1500, 500] and v["gone"] == 0, why("given"))
v = see("later")
check("more cash than they owe: what to give back, and only what they owe is recorded",
      "$45 more than they owe. Give $45 back, and record $55" in v.get("change", "") and v["paid"] == 5500 and v["method"] == "Check", why("later"))
v = see("paymentDayChosen")
short_ = lambda d: short_day(datetime.date.fromisoformat(d))
month = lambda d: f"{datetime.date.fromisoformat(d):%B %Y}"
early, older = v.get("days") or (str(today), str(today))
check("the day of a payment starts as the store's today, wherever the computer is, and left alone it is not sent",
      v and v["store"] != v["here"] and v["field"] == [v["store"], v["store"], f"{today.year - 10}-01-01"] and v["none"] == [] and v["sent"][0] == ["payment", None], why("paymentDayChosen"))
check("a day of an earlier month is recorded, and one sentence says what that changes", v and v["past"] == [f"This changes the figures of {month(early)}, also those for sales tax."] and v["sent"][1] == ["payment", early], why("paymentDayChosen"))
check("a refund from before the payment is refused, and what was typed stays", v and v["refused"].startswith(f"Nothing was paid on this order by {short_(older)}, so $8") and v["typed"] == [older, "8"], why("paymentDayChosen"))
check("the order lists them by day, each with a button for its date", v and [t.split(" · ")[0] for t in v["before"]] == [short_(early), short_(v["store"]), short_(v["store"])] and all("Change date" in t for t in v["before"]), v.get("before"))
check("another day later: the dialog says which payment, and that nobody gets an email, and is at the date", v and v["place"] == "date" and "Payment of $5 · Cash" in v["asks"] and "No money moves, and Lou Friday gets no email." in v["asks"] and v["off"] is True, (v.get("asks"), v.get("place")))
check("it names the month, and the list goes by the new day while every row keeps its place", v and v["both"] == f"This changes the figures of {month(older)}, also those for sales tax." and v["after"][0].startswith(short_(older))
      and v["rows"] == [[older, 500], [early, 1000], [v["store"], -800]] and v["sent"][-2] == ["paidOn", older], (v.get("both"), v.get("after"), v.get("rows"), v.get("sent")))
check("a deposit gets its day as well, which is in no figures", v and v["held"] == 0 and v["sent"][-1] == ["deposit", early] and f"since {short_(early)}" in v["deposit"], (v.get("held"), v.get("deposit")))
check("a payment by card has no such button", v and v["card"] == 0, v.get("card"))
v = see("partly")
longer = [v.pop(k, None) for k in ("prices", "kept")]
check("counting back asks where the rest is, keeps the order out with what comes later, and a second count ends it",
      v == {"waits": "Out", "starts": ["1", "2"], "status": "Out", "still": 2, "missing": 1, "left": "2 still out", "then": "Returned"}, why("partly"))
check("a longer return says that the new price counts what is back already too, and keeps the old one unless it is chosen",
      longer[1] is True and "counts what is back already" in longer[0][0] and "as it is now" in longer[0][1], longer)
v = see("charge")
check("what a crew found broken can be charged while the rest is still out, from the numbers it counted",
      v == {"early": 1, "starts": ["1", "2"], "status": "Out", "still": 2, "amount": 1200, "then": 0}, why("charge"))
v = see("crewDay")
check("a crew's screen says how much of the day is done, and its calendar has the other days",
      "1 of 1 stop complete" in v.get("today", "") and "Dev · #%d" % orders["crewed"] in v["today"], why("crewDay"))
check("the next stop there: who, where, what is still to fetch, what is owed, and one button", all(s in v.get("tomorrow", "") for s in
      ("Dev", f"Order #{orders['crewed']}", "4 Elm St, Clearwater", "Open in Maps", "2 Stool", "due", "Call", "Photos", "Count and collect")), why("crewDay"))
check("its own screen opens from the name, and the phone's way back leads to the list", "What to collect" in v.get("stop", "") and "2 Stool" in v["stop"], why("crewDay"))
check("the crew counts the rest back in, and reads the sum and that the office decides", [s.split("\n") for s in v.get("sums", [])] == [["1 of 4 returned", "1 missing · 2 still out · Needs office review"],
      ["3 of 4 returned", "1 missing · Needs office review"]] and "Office decides any charge" in v["count"] and (v["status"], v["gone"]) == ("Returned", [1]) and "1 of 1 stop complete" in v["after"], why("crewDay"))
check("the only amount on its screens is what is left to pay at the door, and nothing is wider than the phone", len(v.get("amounts", [1, 2])) == 1 and "email" not in v["stop"].lower() and "@" not in v["stop"] + v["tomorrow"] + v["count"] and max(v["over"]) <= 0, why("crewDay"))
v = see("passed")
check("an order that a colleague handed over meanwhile is no longer edited: it opens as it is now, and says that nothing was saved",
      "What you were changing was not saved" in v.get("news", "") and v["now"][1:] == [2, 0] and v["now"][0] and not v["note"], why("passed"))
check("somebody back early can owe less, and the form says what becomes of the total", "The total goes from $20 to $15. $15 is then left to pay." in v.get("sum", "") and v["adjust"], why("passed"))
v = see("short")
check("fewer than the bookings need: the form lists them and asks once more, and Overview has the order",
      v.get("before") == 1 and v["after"] == 0 and v["shown"] == 1 and len(v["named"]) == 1 and f"#{orders['short']} (Dev" in v["named"][0], why("short"))
v = see("orderPage")
long_ = orders["long"]
check("an order is a page with its own address, in place of the list", v.get("opened") == [f"Booking #{long_}", f"#Orders/{long_}"] and v["under"] is False, why("orderPage"))
check("Back leads to the list as it was left, with its search, and the keyboard to the order", v.get("back", [])[:3] == [f"#{long_}", "#Orders", 0] and v["back"][3].startswith(f"BUTTON #{long_} ·"), why("orderPage"))
check("why something was refused stays on the page while it looks for news", v.get("refused") == 1, why("orderPage"))
check("a link to it and a reload show it, and the menu says Orders", v.get("stays") == f"Booking #{long_}" and v["menu"].startswith("Orders"), why("orderPage"))
check("one of the five steps is what comes next, and the history says how it began", (v.get("now") or "").split()[-1:] in (["Reserved"], ["out"], ["Returned"], ["Archived"]) and len(v["story"]) > 0, why("orderPage"))
check("a dialog that closes leaves the page of the order", v.get("after") == f"Booking #{long_}", why("orderPage"))
check("one that is not there says so and leads to the others", v.get("none") == "Order #99999 is not in Relay", why("orderPage"))
v = see("held")
check("with a deposit held, Edit and Cancel are off, the order says why, and one press leads to what helps",
      v.get("edit") and v["cancel"] and "release or keep it" in v["why"], why("held"))
check("keeping a part of it asks what for and says what becomes of the rest; giving card money back names the amount and asks whether it is still owed",
      v.get("rest") == "The other $30 is let go. It cannot be taken later." and v["reason"] and v["back"] == ["Refund $10 to the card", 2], why("held"))
v = see("address")
check("Reserve order is in reach from the start, on a phone and on a computer", v.get("reach") == [True, True], why("address"))
check("a new order takes the postal code of the last one to that address", v.get("ann") == ["12 Oak St, Tampa", "33602"], why("address"))
check("and another customer's address when another is chosen", v.get("dev") == ["4 Elm St, Clearwater, FL 33755", "33755"], why("address"))
v = see("back")
check("Back closes the editor of an announcement, then the announcement, and never loads the app again",
      v == {"editor": [True, "Emails", 1], "one": [True, "Emails", 0], "two": [True, "Emails", 0], "list": True}, why("back"))
v = see("period")
check("the month Sales tax starts with is not kept for other reports, one that was chosen is",
      v == {"before": "All dates", "tax": "Last month", "after": "All dates", "chosen": "This month"}, why("period"))
v = see("settings")
shown = v.get("shown") or {}
check("a settings page saves only what was typed in it, and not over newer settings", v.get("theirs") == 200 and v["refused"] == [409, {"headline": "Typed here"}], why("settings"))
check("Refresh then shows what others saved, and keeps what was typed", shown.get("fields") == ["Typed here", "Their message", "5", "Name"] and shown["area"] == "Uptown", why("settings"))
check("and says and marks what both changed, from the refusal until it is saved", shown.get("marked") == ["headline"] and "Store headline" in shown["told"] and shown["said"] == 1 and v["still"] == 0, shown)
check("Save then keeps both", v.get("saved") == [200, {"headline": "Typed here"}] and v["after"] == ["Typed here", "Their message", 5], why("settings"))
check("another setting that somebody saved is no reason to refuse", v.get("beside") == [409, {"headline": "Typed once more"}, "Theirs again", "Typed once more", 0], v.get("beside"))
check("a new crew has a name from the start, and is made once", v.get("crew") == "Van 1" and v["crews"] == [[200, ["Van 1"], {}], [200, None, {}]], v.get("crews"))
check("leaving with something typed asks first, also with the Back button", v.get("free") == [0, "Orders"] and v["stayed"] == ["Settings", "Half a sentence", "Settings"] and v["left"] == "Orders"
      and len(v["asked"]) == 3 and all("Leave without saving?" in t for t in v["asked"]), why("settings"))
v = see("over")
check("the refundable deposit stands on an order that is out, and no longer on one that is over, nor on its invoice",
      v.get("out") == 1 and (v["done"], v["invoice"]) == (0, 0), why("over"))
check("a deposit can still be taken after the return, and given back", [t.split("\n")[0] for t in v.get("late", [])] == ["Security deposit"] * 2 and "Record deposit" in v["late"][0] and "You hold $20" in v["late"][1] and "Release deposit" in v["late"][1], why("over"))
check("one that the card let go of by itself can be taken again then, as the email about it says",
      v.get("lapsed") == [["The deposit hold expired on May 4, 2026. Authorize it again if you still need it."], ["Record deposit", "Authorize deposit"]], v.get("lapsed"))
check("the schedule shows an item with an order until it is counted back in", v.get("days") == {"Rope": 0, "Flag": 1}, why("over"))
# $51.65 without tax came in for the stage and its cleaning, which cost $51 and $10 before.
check("Item performance has what was charged, and not the prices before discounts and a price that stayed", v.get("charged") == ["Stage", "1", "36", "$43.18"], why("over"))
v = see("sums")
cents = lambda text: round(float(re.sub(r"[^0-9.]", "", text)) * 100) * (-1 if text[0] in "−-" else 1)
adds = lambda bill: [cents(row.split("\n")[-1]) for row in bill["rows"]]
# Three days cost what one did, $60 less 15 percent, because the price stayed. $10 and its tax
# came later, and $10 with its tax went back for good.
check("every line of the bill is on the order and on its invoice, and they add up", all(sum(adds(v[k])) == cents(v[k]["total"]) == 5527 and adds(v[k]) == [6000, 1000, -900, -935, 362]
      and "Price adjustment" in v[k]["rows"][3] for k in ("saved", "invoice") if v) and v, why("sums"))
check("and the report has the same total, with nothing due", v.get("report", [])[-3:] == ["$9", "$55.27", "$0"], why("sums"))
check("a draft of an order that was changed since says so, and can only be deleted", "comes to $60.62 now" in v.get("old", "") and v["ends"] == ["Delete draft"], (v.get("old"), v.get("ends")))
v = see("booked")
check("an order says that it keeps its prices, and what it comes to with those of today", "This order keeps the prices" in v.get("note", "") and "$36" in v["note"]
      and v["kept"] == v["back"] == v["saved"] and "$20" in v["kept"], why("booked"))
check("a press takes today's prices, and saving keeps them", "$36" in v.get("today", "") and v["after"] == v["today"], why("booked"))
v = see("paper")
for name, sheet in (v.get("sheets") or {"none": ""}).items():
    pages = [p.extract_text() for p in PdfReader(io.BytesIO(base64.b64decode(sheet))).pages] if sheet else [""]
    text, first = "\n".join(pages), " ".join(pages[0].split())
    check(f"printed from its first line to its last: {name}", first.startswith("Pages Co") and "1 Harbor Way, Tampa" in first and "555 0100" in first and email in first and "Bo" in first
          and all(f"Piece {n:02}" in text for n in range(1, 46)) and len(pages) > 1, (len(pages), first[:300]))
    check(f"with nothing that is for the store only: {name}", not any(t in text for t in ("Two crew needed", "loud", "Tied up", "Mark ")), text[:300])
    if "slip" not in name:
        check(f"and each item once, with what was paid and what is left: {name}", text.count("Piece 07") == 1 and "Cash" in text and "Left to pay" in text and "$35" in text, text[-400:])
check("an invoice says that it is emailed before it is, and what is left after", "bo-" + prefix in v.get("says", "") and "Finalized" in v["status"] and "$35 left to pay" in v["status"], (v.get("says"), v.get("status"), why("paper")[:300] if isinstance(why("paper"), str) else ""))
figures = [re.sub(r"\s+", " ", t) for t in v.get("figures", [])]
bill = lambda i: cents(re.search(r"\$[\d,.]+", figures[i]).group())
check("Documents add up what the invoices come to, what is paid and what is left", len(figures) == 4 and bill(3) == 3500 and bill(1) == bill(2) + bill(3) > 3500, figures)
check("on a phone the lists of the staff are cards, and no page is wider than the phone", v.get("wide") == {n: [0, True, True] for n in ("Documents", "Inventory", "Customers", "Reports")}, v.get("wide"))
check("the head of the office fits the narrowest phone also before the store is published", v.get("head") == 0, v.get("head"))
v = see("twoRecords")
check("the form of a customer says which of their records has the account, and opens it", v == {"note": "Their account is on another record, “Moe First”. In your store the discount, tax rate and deposit of that record count, not the ones here.",
                                                                                               "name": "Moe First", "discount": "10", "after": 0}, why("twoRecords"))
v = see("fits")
check("the last column of the orders is in sight from 1024 pixels on, and the amounts of documents stand under their title", v.get("over") == [0, 0, 0, 0] and v["sides"] == ["right", "right"], why("fits"))
check("the lists of items, customers and coupons fit beside the menu too, and break no word of a name or a code", v.get("lists") == {n: [[0, 0]] * 4 for n in ("Inventory", "Customers", "Coupons")}, v.get("lists") or why("fits"))
check("on a phone an order is a card with everything inside it and a button as wide", v.get("cards") == [[0, True]] * 3, why("fits"))
v = see("long")
check("a name of 45 letters, long words of the store's own and amounts of seven digits fit on Overview, Orders and an order at every width", v == {n: [[0, n != "Orders", 0]] * 5 for n in ("Overview", "Orders", "order")}, v if v.get("Overview") else why("long"))
v = see("files")
table = lambda text: list(csv.DictReader(io.StringIO(text.lstrip("\ufeff"))))
check("a file that is saved opens in Excel with its accents", all(t.startswith("\ufeff") for t in (v.get("customers", ""), v.get("payments", [""])[0], v.get("balances", [""])[0])) and "Bo José" in v["customers"], why("files"))
rows = table(v.get("customers", ""))
check("somebody with two records counts once in the customers file", len(rows) >= 4 and round(sum(float(r["Total spent"] or 0) for r in rows) * 100) == v["paid"] > 1000
      and [r["Note"] for r in rows if r["Name"].startswith("Bo") and r["Note"]], rows)
rows, shown = table(v.get("payments", [""])[0]), v.get("payments", ["", ""])[1]
check("Payments names the customer, and the page adds them up", (str(today), "Bo", "10") in [(r["Date"], r["Customer"][:2], r["Amount"]) for r in rows] and all(r["Customer"] for r in rows)
      and round(sum(float(r["Amount"]) for r in rows) * 100) == v["paid"] and "All" in shown and today.strftime("%b ") in shown and str(today) not in shown, (rows, shown))
rows, shown = table(v.get("balances", [""])[0]), v.get("balances", ["", ""])[1]
check("Order balances says who owes the money", {r["Customer"][:2] for r in rows} >= {"Bo", "De", "An"} and "All" in shown and all(float(r["Due"]) <= float(r["Total"]) for r in rows), (rows, shown))
v = see("console")
check("Next step asks before it leaves what was typed in the business profile", v.get("from") == "Business profile" and v["stayed"] == ["Business profile", "555 0123"] and v["left"] != "Business profile"
      and len(v["asked"]) == 2 and "Leave without saving?" in v["asked"][0], why("console"))
check("a launch review that misses something is not called complete, and leads to what is missing", "Operating days" in v.get("missing", "") and v["done"] == 0 and v["there"] == "Test a rental", why("console"))
v = see("told")
check("a rain check names its last day with the month as a word", re.search(r"good until [A-Z][a-z]{2} \d{1,2}, \d{4}$", v.get("rain", "")), why("told"))
check("a coupon says that its days are rental days, and a bundle that the store does not list it", v.get("coupon") == [1, 1] and v["bundle"] == 1, why("told"))
check("the Emails page names both exceptions, and tax help speaks of no states", "Welcome email and the unfinished booking email" in v.get("offers", "") and v["tax"] == 1 and v["states"] == 0, why("told"))
v = see("currency")
check("a store starts in the money of its time zone, unless another was chosen", v.get("first", [""])[:2] == ["GBP", False] and v["moved"] == "CAD" and v["chosen"] == "EUR", why("currency"))
check("and the form says how long that can change", "until you add your first item" in v.get("first", ["", "", ""])[2] and v["locked"][1] and "delete the items first" in v["locked"][2], why("currency"))
v = see("viewer")
check("who may not change the settings reads so, and cannot type in them", v.get("viewer", {}).get("fields") == 0 and v["owner"]["fields"] > 40 and "Only the owner" in v["why"], why("viewer"))
check("a viewer is not offered what the server would refuse",
      all(v.get("owner", {}).values()) and v and not any(v["viewer"].values()), why("viewer"))
v = see("keyboard")
check("after Add the keyboard goes on from the count", v.get("added", "") in ("BUTTON Add Tripod", "BUTTON Remove Tripod"), why("keyboard"))
check("each step of a booking begins at its name, and what is missing gets the keyboard with the reason",
      v.get("steps") == ["H1 Your rental", "H1 Booking details", "H1 Review & confirm"] and v["missing"] == ["name", "true", "Enter your name."], why("keyboard"))
check("after booking it is on what became of the request", v.get("sent", "").upper().startswith("H1 REQUEST #"), why("keyboard"))
v = see("kept")
form = ["12", "Gwen Hale", "gwen-kay-" + prefix + "@example.com", "+1 727 555 0140", "5 Bay St", "Ring twice"]
check("the cart opens at its top", v.get("top") == [0, "Your rental"], why("kept"))
check("the arrow and Back go a step back, and from the first one to the store", v.get("steps") == ["Your rental"] * 2 and v["back"] == [0, True, True], why("kept"))
check("what was typed is there after leaving the cart, and after a reload, which stays in the same step", v.get("again") == form and v["at"] == "details" and v["reload"] == form, why("kept"))
check("but never a tick: whoever comes back agrees again", v.get("ticked") is False, why("kept"))
check("a name is nowhere that outlives the tab", v.get("left") is False, why("kept"))
v = see("coupon")
needs = lambda n: f"SPRING15 needs at least $50 before tax. This rental comes to ${n * 5}, so ${50 - n * 5} is missing."
check("Enter in the code applies it and books nothing, and the minimum is said with what is missing", v.get("few") == needs(4) and v["booked"] == 0, why("coupon"))
check("a coupon stays with the cart and is worked out again", [t[0] for t in (v.get("enough", [""]), v.get("more", [""]))] == ["SPRING15 is applied."] * 2 and "−$7.50" in v["enough"][1] and "−$9" in v["more"][1], why("coupon"))
check("until it no longer holds: the reason, no discount, and the code is still there", v.get("less", [""])[0] == needs(6) and "Discount" not in v["less"][1] and v["less"][2] == "spring15", why("coupon"))
check("going on with it all the same, the page says so beside the code", v.get("sent") == [needs(6), "INPUT ", "spring15"] and v["refresh"] == 0, why("coupon"))
v = see("days")
check("in the afternoon the form starts at the next time that can be booked", v.get("first") == ["15:45", 0] and v["early"] == "It is already 3:30 PM at the store. Choose a later time.", why("days"))
check("the days and hours the store is open stand there before a closed day is chosen, and why after", any(t.startswith("Open ") and t.endswith(", 8:00 AM to 6:00 PM") and v["tomorrow"] not in t for t in v.get("facts", [])) and v["closed"].startswith("Closed on " + v["tomorrow"]) and "Open " in v["closed"], why("days"))
check("on an iPhone the boxes for days and times are as wide as their place", v.get("looks") == ["none"] * 4, why("days"))
v = see("iphone")
check("on an iPhone every list, day and time is high enough for a finger", v.get("wrong") == [], why("iphone"))
check("a form that somebody may only read can be read there", v.get("faded") == ["1", "1"], why("iphone"))
check("a finger moves the open dialog, not the page behind it", v.get("behind") == 0, why("iphone"))
check("a file that was made in the page waits until Safari has it", v.get("stays", 0) >= 40000, why("iphone"))
check("a phone on its side has nothing under its camera", len(v.get("covered", {})) == 5 and not any(v["covered"].values()), why("iphone"))
check("an iPhone makes no link of a number that only looks like a phone number", v.get("numbers") == "telephone=no", why("iphone"))
v = see("payLink")
check("the amount to pay stays on one line on the narrowest phone", 0 < v.get("lines", 0) < 1.5, why("payLink"))
check("back from the card page the buttons to pay work, with what is owed then", v.get("gone") is True and v["back"] == [True, 2], why("payLink"))
v = see("quoted")
check("a quote opens with its items and is not a booking yet", v.get("offered", [""])[0].startswith(f"Quote #{v.get('id')} · ") and v["offered"][1] == "Quote sent" and "Chair" in v["offered"][2] and "2 × $5" in v["offered"][2] and "$10.00" in v["offered"][2], why("quoted"))
check("it asks for the name, then for the tick, which reading the terms does not set", v.get("missing") == ["name", "accepted"] and v["terms"] == 1 and v["ticked"] == [False, True], why("quoted"))
check("once accepted, the page says that the date is reserved, and begins there", v.get("now", [""])[0].endswith("Your date is reserved!") and v["now"][1:] == ["Reserved", "H1"] and v["status"] == "Reserved", why("quoted"))
v = see("capped")
check("an amount that was lowered says so until it is changed", v.get("after") == 0 and v["left"][1] == f"Only {v['left'][0]} available" and 0 < int(v["left"][0]) <= 20, why("capped"))
v = see("paying")
check("Back from the card page shows the request and the button to pay it", v.get("request", "").startswith("Request #") and v["back"] == [v["request"], True], why("paying"))
check("so does leaving that page the way Stripe offers, with what happened", v.get("canceled", [])[:2] == [v.get("request"), True] and "Your payment was not finished." in v["canceled"][2], why("paying"))
check("once booked, the name is forgotten", v.get("name") is False, why("paying"))
check("back from paying, the request says that it is paid and asks for nothing more", v.get("paid") == [v.get("request"), 1, 0], why("paying"))
check("going on ends it, also in the address", v.get("after") == [False, 0], why("paying"))
v = see("moved")
check("a request that was confirmed from somewhere else says so in the tab it was sent from, and has nothing to pay there", v == {"still": [1, 1, 0], "now": [0, 0]}, why("moved"))
check("what the cart recommends has room between its buttons", 8 <= (see("advised") or 0) <= 40, why("advised"))
ASK = "Ask for a quote instead"
v = see("otherWay")
check("a store with both ways offers a quote where booking does not go: more than there is, with that amount",
      all(v.get(w, {}).get("before") == 0 and v[w]["at"] == [True, "500", "Quote request, not a booking", 0, 0] and v[w]["on"] == "Your details" for w in ("390", "1360")), why("otherWay"))
check("and an address it has no price for, which is said once, at its field", all(len(v.get(w, {}).get("said", [])) == 1 and v[w]["stays"] == "Booking details" and v[w]["sends"] == 1 for w in ("390", "1360")), why("otherWay"))
v = see("signedOut")
check("a sign-in that ends while they book is said, and costs them nothing they typed",
      v.get("Optional", [])[:1] == ["Gwen Hale"] and "Your sign-in has ended" in v["Optional"][1] and v["Optional"][2:] == [form[1:4], form[1:3]], why("signedOut"))
check("a store that asks for an account asks them to sign in again", v.get("Checkout", [])[:1] == ["Gwen Hale"] and "Sign in again to go on." in v["Checkout"][1] and v["Checkout"][2] == "Open account", why("signedOut"))
check("a store that closes meanwhile says so in the form, which stays", see("closedMid") == {"said": "This store does not take bookings now.\nRefresh", "name": "Gwen Hale", "title": "Booking details"}, why("closedMid"))
v = see("cartLink")
check("a link to a cart opens it at its own address, so a reload stays and Back leads to the store", v.get("address", "").endswith("&view=cart") and v["again"] == "3" and "view" not in v["back"][0] and v["back"][1] == 1, why("cartLink"))
v = see("onceOnly")
check("a request whose answer got lost counts once, sent again or after a reload, and goes on to the payment",
      all(v.get(k, {}).get("same") == 1 and v[k]["pays"] == 1 and "counts only once" in v[k]["said"] for k in ("sent again", "reloaded", "changed")), why("onceOnly"))
check("and only who changed something reads that the first one stands", [v.get(k, {}).get("note") for k in ("sent again", "reloaded", "changed")] == [0, 0, 1], why("onceOnly"))
v = see("afterwards")
check("after a request was sent the list is a list again, and the empty cart leads back to it", all(v.get(w) == {"list": [0, 1], "empty": "Your cart is empty"} for w in ("390", "1360")), why("afterwards"))
check("a quote that the store took is a booking in the tab that asked for it", v.get("quote", [1, ""])[0] == 0 and "Quote request received" in v["quote"][1], why("afterwards"))
v = see("fingers")
check("everything in the three steps is easy to hit, also where it is drawn small", v.get("small") == [], why("fingers"))
check("they fit a narrow phone and large letters, with a long price", v.get("wide") == {w: [0, 0, 0] for w in ("195", "320", "390")} and v["cut"] is False, why("fingers"))
check("and the keyboard finds no field under the bar", v.get("under") == [], why("fingers"))
v = see("inWords")
check("what goes with a cart says what its price is for, and a coupon that does not hold says so above the bar", v.get("offer") == "$1.25 / foot / day · Optional" and v["above"] is True, why("inWords"))
check("a store that cannot be reached is said in words of the page", len(v.get("words", [])) == 2 and not any(w in t for t in v["words"] for w in ("fetch", "JSON", "token")) and all("." in t for t in v["words"]), why("inWords"))
v = see("signupForm")
check("the bar for sign-ups is whole on a narrow phone, and out of the way of the form it leads to", v.get("words") == [["Get 10% off", True], ["Send me the code", True]] and v["over"] == 0, why("signupForm"))
v = see("account")
check("a new account starts with the name and email from the cart", v.get("known") == ["Gwen Hale", "new-kay-" + prefix + "@example.com"], why("account"))
check("the rental terms keep their lines in the last step and beside a new account, and reading them ticks nothing", v.get("rules") == ["1. Keep it clean.\n2. Bring it back."] * 2 and v["agreed"] is False, why("account"))
check("confirming it is one password and one button that says so", v.get("fields") == 1 and v["buttons"] == ["Confirm my account"] and "Confirm your account at Pages Co" in v["text"] and "Keep it clean" not in v["text"] and "code" not in v["text"].lower(), why("account"))
check("in the tab the email opened, the cart is there with their name, and the first tab still has it too", v.get("cart") == ["1", "Gwen Hale"] and "(1)" in v["here"], why("account"))
v = see("shelf")
check("the categories are chips over the list, after one for all of it, and the list says how many it has",
      v.get("names") == ["All rentals", "Seats", "Tents", "Games"] and v["start"] == ["", ["All rentals"], "37 rentals", 30], why("shelf"))
check("a tile and a chip show one category on a screen of its own, which Back leaves in one step",
      v.get("games") == ["&view=rentals&category=Games", ["Games"], "7 rentals", 7] and v["tents"] == ["&view=rentals&category=Tents", ["Tents"], "2 rentals", 2] and v["back"] == v["start"], why("shelf"))
check("a long list shows its first 30 and all of them when asked, and the keyboard goes on with the next one", (v.get("all") or [0, ""])[0] == 37 and v["all"][1].startswith("BUTTON "), why("shelf"))
check("a tablet has three in a row and a computer four, and nothing they say is cut", v.get("wide") == {str(w): [0, 0, [True, True], n] for w, n in ((768, 3), (1024, 3), (1360, 4))}, why("shelf"))
v = see("rentals")
check("on a phone two items stand side by side, with the first price on the first screen", v.get("price") is True and v["places"][0][1] == v["places"][1][1]
      and v["places"][0][0] < v["places"][1][0] and v["places"][2][0] == v["places"][0][0] and v["places"][2][1] > v["places"][0][1], why("rentals"))
check("before somebody chose dates the list says of nothing how many are there, and hides nothing",
      v.get("tents") == ["&view=rentals&category=Tents", ["Tents"], "2 rentals", ["Tent, 10 x 10 ft", "Tent, 20 x 20 ft"], 0, 0, 0] and v["all"] == ["&view=rentals", ["All rentals"], "25 rentals"], why("rentals"))
check("with dates it shows what is free on them and how many", v.get("free") == [["Tent, 20 x 20 ft"], "1 rental", 1], why("rentals"))
check("and one press shows the rest, last and with why", v.get("taken") == [["Tent, 20 x 20 ft", "Tent, 10 x 10 ft"], "2 rentals", "Not available then"], why("rentals"))
check("every screen keeps its place, by the bar and by Back, and the chips take no steps", v.get("menu") == 0 and v["kept"] == 800 and v["back"][1] == 800 and v["home"] == 3, why("rentals"))
check("a category has an address of its own", v.get("link") == ["&view=rentals&category=Games", ["Games"], "7 rentals"], why("rentals"))
check("no phone moves sideways or cuts what an item says", v.get("wide") == {str(w): [0, 0, [True]] for w in (195, 320, 360, 390, 430)}, why("rentals"))
v = see("home")
check("a phone's first screen has the owner's words on the photo, and under them the way to the dates",
      v.get("front") == ["ATLANTA PARTY RENTALS", "Party time", "Ready when you are.", "Check availability"] and v["title"] == "Party time", why("home"))
check("two tiles with the lowest price are whole above the bar, and the last of three goes across", v.get("kinds") == ["Seats From $5", "Tents From $1,250", "Games From $5"] and v["links"] == ["Seats", "Tents", "Games"]
      and v["seen"] == [True, True] and v["screens"] < 1.6, why("home"))
check("it says how people get their order and the town, not the street, and cuts a long message", v.get("ways") == ["Local pickup & delivery", "Atlanta, GA"] and v["grown"], why("home"))
check("the bar at the bottom has four buttons for a finger, and only a phone has it", v.get("tabs") == [["Home", "page", True], ["Rentals", None, True], ["Cart (0)", None, True], ["Menu", None, True]]
      and v["wide"] == {**{str(w): [0, 1] for w in (195, 320, 375, 430, 720)}, "721": [0, 0]}, why("home"))
check("of many categories it shows four, and all of them are one press away", v.get("four") == ["Seats", "Tents", "Kind 0", "Kind 1"] and v["every"] == 8, why("home"))
check("a computer has a tile of each and the dates in the photo, and a tile opens the list with its category", v.get("desk") == [7, 1, "Tents", 2], why("home"))
v = see("calendar")
FREE_THEN, LONGER = ["Dates available", "Stock and prices update for these dates."], ["Dates available", "Press a later day to keep it longer."]
check("the calendar fills a phone, begins its weeks on Monday and says what its colors mean", (v.get("box") or {}).get("width") == 390 and v["box"]["height"] > 840 and abs(v["box"]["y"]) < 1 and v["head"] == ["Monday", "Available\nClosed\nFull\nSelected", 1], why("calendar"))
check("the times are written as the days beside them", v.get("clock") == [["TIME", "10:00 AM"], ["TIME", "4:00 PM"]], why("calendar"))
check("pickup and delivery stand under their question, and a finger has 44 pixels for each", v.get("ways") == [[True, True, 0], [True, True, 0]], why("calendar"))
check("the answer to a day that cannot be had is in view above the button on every phone, and so is the day", v.get("near") == {w: [True, True] for w in ("390", "375", "320", "195")}, why("calendar"))
check("it opens on the first day somebody can have, and offers others only where that day does not work", v.get("first") == [FREE_THEN, ["7"], []] and v["quick"] == ["Friday, May 7", "Saturday, May 8", "Sat to Sun, May 8 to 9", "Saturday, May 15"], why("calendar"))
check("a day too soon, closed or full is named so, also to a screen reader", v.get("days") == [["Thursday, May 6, 2027, not available", "true"], ["Friday, May 7, 2027", None], ["Monday, May 10, 2027, closed", "true"], ["Thursday, May 20, 2027, fully booked", "true"]], why("calendar"))
check("pressed, it says why, changes nothing and does not lead on with a day nobody chose", v.get("closed") == [["Not available", "Closed on Mon, May 10. Open Tue to Sun."], ["7"], True] and v["taken"] == [["Not available", "Thu, May 20 is fully booked. Choose another day."], ["7"]]
      and v["soon"] == [["Not available", "The first day you can book is Fri, May 7."], ["7"]], why("calendar"))
check("a first press is the day they get it, a second the day it goes back", v.get("one") == [LONGER, ["15"]] and v["over"] == [["Not available", "Closed on Mon, May 17. Open Tue to Sun."], ["15"], False] and v["two"] == [FREE_THEN, ["15", "16"]], why("calendar"))
check("the arrows go by day and week, and the Tab key stops once", v.get("moved") == "BUTTON Sunday, May 23, 2027" and v["keys"] == [LONGER, 1], why("calendar"))
check("a time after closing cannot be used", v.get("late") == [["Not available", "Choose times between 9:00 AM and 5:00 PM."], True], why("calendar"))
check("the calendar moves sideways on no phone", v.get("wide") == {"195": 0, "320": 0, "430": 0}, why("calendar"))
check("delivery chosen there names the days after it, and stays chosen", v.get("way") == [["PICKUP", "RETURN"], "false", ["START", "END"], "true", "true"], why("calendar"))
check("it leads to the list for these dates, and Back from there to the first screen, which has them", v.get("list", [""])[0] == "rentals" and " ".join(v["list"][1].split()) == "Sun May 23 10 AM – 3 PM · Delivery Edit" and v["list"][2] == "$1,250 / day"
      and " ".join(v["home"][0].split()) == "Sun, May 23 · 10 AM to 3 PM Edit" and v["home"][1] == 0, why("calendar"))
check("from the cart it leads back to the cart, and closing it changes nothing", " ".join(v.get("kept", "").split()) == "Sun May 23 10 AM – 3 PM · Delivery Edit" and " ".join(v["changed"][0].split()) == "Sat May 22 10 AM – 3 PM · Delivery Edit" and v["changed"][1:] == [0, 1], why("calendar"))
v = see("tabs")
check("the bar says what is in the cart and what it comes to, and leaves while somebody types", v.get("empty") == ["Home", "Cart (0)", "Menu"] and v["full"] == ["Home", "Cart (1), $5 before tax", "Menu"] and v["typing"] is False and v["after"] is True, why("tabs"))
check("a screen reader hears that something went into the cart, and the tab of the browser has the name of the screen", v.get("told") == [1, "", "1 item in your cart", "Pages Co", "Menu | Pages Co"], why("tabs"))
check("an empty cart says so and leads to the items", "Your cart is empty What you add is kept here until you book it. Browse equipment" in " ".join(v.get("none", [""])[0].split()), why("tabs"))
menu = " ".join(v.get("menu", "").split())
check("the menu has what somebody asks before they book: hours, areas with their fees, pickup, the deposit and the rules",
      all(t in menu for t in ("Open Mon to Fri, 9 AM to 5 PM", "Lakes for orders from $100 $45", "Hills Free", "Pickup 2 Dock Road", "25% deposit holds your date", "counts as a whole one", "Since 2019.", "Tents of Tampa")), why("tabs"))
check("the store can be called and written to from there, and its policies and links are there", {"tel:4045550142", "https://example.com/us"} <= set(v.get("links", [])) and any(t.startswith("mailto:") for t in v["links"]) and any(t.startswith("/policies?store=") for t in v["links"]), why("tabs"))
check("the menu has an address, and is there again after the account and a reload", v.get("at") == ["menu", "Menu"] and v["account"] in ("Account", "My account") and v["again"] == "Menu", why("tabs"))
v = see("shelfOne")
check("one category or a handful of items has no chips, and so has a store that switched them off", [n[1:] for n in (v.get("one"), v.get("few"), v.get("off")) if n] == [[0, 1, 1, 25], [0, 0, 0, 7], [0, 1, 1, 25]], why("shelfOne"))
check("a store that is paused or asks for a sign-in says so on top", went.get("shut") == [["Bookings are paused", True], ["Sign in to browse", True]], why("shut"))
v = see("shelfFound")
check("the search finds by name first, then by facts and description, and says how many", v.get("found") == [["Tent, 10 x 10 ft", "Tent, 20 x 20 ft", "Marble run"], "3 rentals for “tents”"] and v["facts"] == ["Chair"], why("shelfFound"))
check("or that there is nothing, and it is easy to clear", v.get("none") == [[], "Nothing for “zebra”. Try another word."] and v["cleared"] == [25, "", "INPUT Search"] and v["left"] == 25, why("shelfFound"))
check("what was looked for is there again after another screen", v.get("again") == [["Darts"], "darts"], why("shelfFound"))
check("the keyboard gets from the search to the categories", v.get("next") == ["BUTTON All rentals", True], why("shelfFound"))
v = see("itemPage")
check("an item is a screen of its own with an address, all of its description and the button to add it in reach",
      v.get("at") == ["7015", "Tent, 10 x 10 ft", "H1 Tent, 10 x 10 ft"] and "$1,250 / day" in " ".join(v["text"].split()) and "Needs flat ground" in v["text"] and v["text"].count("Four sides") == 9
      and v["foot"]["y"] + v["foot"]["height"] <= 664, why("itemPage"))
check("the button says what so many come to, and then leads on to the cart", v.get("asked") == ["Add to cart · $1,250", "Add to cart · $2,500"] and v["many"] == ["2", 1], why("itemPage"))
check("Back leads to the same place of the list, with the keyboard on the item", v.get("back", [""])[0] == "BUTTON Tent, 10 x 10 ft" and abs(v["back"][1]) < 2 and "2 items" in v["back"][2] and "$2,500.00" in v["back"][2], why("itemPage"))
check("it counts as looked at, once", v.get("looked") == [7015], why("itemPage"))
check("an item can be sent as a link, also after a reload, and one that is gone opens the store", v.get("linked") == [1, "Tent, 20 x 20 ft", "7016"] and v["again"] == "Tent, 20 x 20 ft" and v["gone"] == [0, None], why("itemPage"))
check("who came by a link gets to the list from there", v.get("left") == "rentals" and v["desk"] == [0, 25], why("itemPage"))
check("its page moves sideways at no width", v.get("wide") == {str(w): 0 for w in (195, 320, 390, 430, 768, 1360)}, why("itemPage"))
v = see("tight")
check("with large letters or a long amount the button goes below it, and a counter stays in its card", v.get("seen") == {w: {"bar": True, "steps": [True, True]} for w in ("195", "320", "390")}, why("tight"))
check("the name of a screen is whole there too, and an item gives its name to the tab of the browser", (v.get("whole") or 0) > 20 and v["title"] == "Donaudampfschifffahrt | Pages Co", why("tight"))
check("a large photo is never wider than its screen", v.get("photo") == {w: [0, True] for w in ("320", "390", "430", "768", "1360")}, why("tight"))
v = see("dated")
check("on a phone the dates the store chose are said, with the times when asked for", v.get("first") == [False, "Prices are for our next open day, Fri, May\u00a07, 10\u00a0AM to 4\u00a0PM."]
      and v["chosen"] == "Prices and availability are for Sat, May\u00a08, 10\u00a0AM to Sun, May\u00a09, 4\u00a0PM." and v["times"] == [True, True], why("dated"))
check("what it costs beside the items is there first, and the rest when asked for", v.get("facts", [[]])[0][:1] == ["Delivery $45 to $85"] and "Delivery to Lakes $45, to Hills $85" in v["facts"][1] and any(t.startswith("Open ") for t in v["facts"][1]) and not any(t.startswith("Open ") for t in v["facts"][0]) and v["grown"], why("dated"))
check("the price says what it is for, and what it comes to for these dates", " ".join(v.get("price", "").split()) == "$5 / day $10 for your dates", why("dated"))
check("the bar at the bottom has the total and how much is in the cart, and leaves while somebody types", v.get("none") == 0 and " ".join(v["text"].split()).startswith("$10.00 1 item · Before fees") and "Review booking" in v["text"] and v["typing"] is False and v["after"], why("dated"))
check("the store can be called and written to with a tap", v.get("links") == [["tel:4045550142"] * 2, ["mailto:hi@example.com"]], why("dated"))
check("a computer shows all of it at once", v.get("desk") == [True, 0], why("dated"))
v = see("loaded")
ask = "?shop&store=SLUG"
check("a store page asks for its data once, also in the address for an embedded one, and shows what that brings", v.get("visitor") == [[ask], [ask]] and v["owner"] == [ask + "&preview"], why("loaded"))
check("it asks before its script is there", v.get("early") == [ask], why("loaded"))
# 763 KB when the screens of the staff left it, 1,323 before.
check("the script of the store page stays small", 300000 < v.get("script", 0) < 850000, why("loaded"))
v = see("signup")
check("on a phone the sign-up card is a slim bar, and waits until somebody scrolled past the first screen", v.get("first") == 0 and v["bar"] == ["Get 10% off", "Send me the code"] and v["size"][0] == 370 and v["size"][1] < 64 and v["over"] is True, why("signup"))
check("it makes room for a field, the cart and its own form", [v.get("typing"), v.get("typed")] == [False, True] and v["after"] is True and v["cart"] == [False, "Cart (1), $5"] and v["form"][1] == 0 and "Deals now and then." in v["form"][0], why("signup"))
check("closed it stays away, and a computer has the card", v.get("closed") == [0, 0] and v["computer"] == [0, 1], why("signup"))
v = see("updated")
check("a page that was open during an update says that it has to load again, and keeps what was typed", "Load the page again" in v.get("told", "") and v["typed"] == "1 Half Typed St", why("updated"))
check("and Refresh opens one that could not load its own part", v.get("said", "").startswith("Could not load this page. Check your connection and retry."), why("updated"))
v = see("line")
check("staff add a line and a section of their own to an order", [v[0], float(v[1]), v[2]] == ["Stairs", 12.5, 1] and "unit amount ($)" in v[3].lower() if isinstance(v, list) else False, why("line"))
v = see("typed")
check("a dialog with nothing typed closes at once, and Back stays on the page", v.get("free") == 0 and v["none"] == 0 and v["where"] == "#Orders", why("typed"))
check("Escape, a click beside it, Back and its button ask before what was typed is thrown away",
      v.get("kept") == [1, 1, 1, 1] and len(v["asked"]) == 5 and all("What you typed will be lost" in t for t in v["asked"]), why("typed"))
check("a typed order survives a reload, and says that it is not saved", v.get("again", [""])[0] == "Chairs near the lake" and "not saved yet" in v["again"][1], why("typed"))
check("Yes closes the form, not the page, and it does not come back", v.get("left") == 0 and v["now"] == "#Orders" and v["gone"] == 0, why("typed"))
v = see("meanwhile")
check("a save goes through although somebody else saved something meanwhile", v.get("coupon") == ["LAKE", "SPRING15"], why("meanwhile"))
check("when both changed the same item the page says who wrote what, and keeps both", len(v.get("told", [])) == 1 and "You both changed the stock" in v["told"][0] and v["form"] == ["Oak chair", "21", "X1"], why("meanwhile"))
check("and saves it the second time", v.get("saved") == ["Oak chair", 21, "X1"], why("meanwhile"))
v = see("refresh")
check("Refresh keeps what is typed in every dialog", v == {k: "Half typed" for k in ("Downtime", "Coupons", "Bundles", "Collections", "Automations")}, why("refresh"))
v = see("lost")
check("what was saved without an answer is not saved twice", v.get("coupons") == 1 and v["orders"] == 2 and v["over"] == 0, why("lost"))
check("and the page says so", v.get("said") == ["“ONCE” was saved already"] + [f"Order #{i} was saved already" for i in reversed(v.get("ids", []))], why("lost"))
v = see("signed")
check("when the sign-in ended, the page says so above what was typed, which can be saved then", v == {"over": 2, "note": "Typed before", "saved": "Typed before"}, why("signed"))
v = see("entry")
check("signing in asks for an email and a password, and starting for the name of the company too", [v.get("login"), v.get("signup"), v.get("same"), v.get("link")] == [["Email address", "Password"], ["Email address", "Password", "Company name"], [], ["Password"]], why("entry"))
check("the address of the store follows from the name, and can be changed", v.get("address") == "The link to your store will end in lake-and-lawn-rentals." and v["own"] == "lake-and-lawn-rentals" and v["kept"] == [True, "Lake & Lawn Rentals", True, ""] and v["shown"] == "text", why("entry"))
check("the forms fit the narrowest phone and are high enough for a thumb, and only a computer loads the photos", v.get("over") == [0] * 5 and v["low"] == [] and v["phone"] == 0 and v["photos"] == 12, why("entry"))
check("what stands there now is read out, and a link that was used says so", v.get("read") == "Check your email" and v["wrong"] == "Wrong email or password." and v["menu"] > 0 and v["closed"] is True, why("entry"))


def first(text):
    """The first day of "Dec 28 – Jan 2", which is today or later."""
    at = datetime.datetime.strptime(text.split(" –")[0].split(",")[0] + f" {today.year}", "%b %d %Y").date()
    return at if at >= today else at.replace(year=today.year + 1)


v = see("find")
check("an order is found by #number, by phone in any form, by street, postal code and email", all(v.get("found", {}).get(k) for k in ("number", "phone", "spaced", "street", "zip", "email")) and v["found"]["number"] == 1 and v["found"]["nobody"] == 0, why("find"))
check("Upcoming starts with the next one", len(v.get("days", [])) > 2 and v["days"] == sorted(v["days"], key=first), why("find"))
check("the date boxes say what they go by", v.get("labels") == ["Dates from", "until"], why("find"))
check("Ctrl K puts the keyboard into the search in the head, which finds #number, and Enter opens the first", v.get("there") is True and v["quick"] == [f"#{orders['open']}"], why("find"))
check("it finds people with their orders, and items", "CUSTOMERS" in [t.upper() for t in v.get("person", [])] and "ORDERS" in [t.upper() for t in v["person"]] and any(t.upper() in ("ITEMS", "INVENTORY") for t in v["thing"]), why("find"))
v = see("pick")
check("the customer of an order is found by typing, with their email beside the name", v.get("focused") and len(v["shown"]) == 3 and "ann-" in v["shown"][0] and "other@example.com" in v["shown"][1] and v["chosen"] == "Ann", why("pick"))
check("a name that nobody has is not taken for a customer, and can become a new one", v.get("still") == 1 and "Choose a customer" in v["refused"] and v["name"] == "Zed Nobody", why("pick"))
v = see("lists")
check("a list from Excel on Windows keeps its accents, and the page asks to check them", v.get("accents") == "José Núñez" and "Check the accents" in v["warned"][0], why("lists"))
check("a list whose letters are lost is refused with the reason", v.get("none") == 0 and "cannot be read" in v["lost"][0], why("lists"))
check("a missing column is named", len(v.get("missing", [])) == 1 and "no column named “Barcode”" in v["missing"][0], why("lists"))
check("the corrected file can be chosen under the same name", v.get("emptied") == "" and v["after"] == [] and v["bench"] == 250, why("lists"))
v = see("headings")
check("the category of an item nobody sorted is empty, with the headings there are to choose from", v.get("empty") == "" and v["choices"] == ["Seats"], why("headings"))
check("the word Relay keeps for it is no heading, and the form says so", len(v.get("told", [])) == 1 and "the same as empty" in v["told"][0], why("headings"))
check("the short facts stop at 80 characters and are saved with the category", v.get("most") == 80 and v["saved"] == ["Chairs", "Holds 300 lb"], why("headings"))
check("a heading moves with the keyboard, which stays on it, and it is said out loud", v.get("at") == "Move Chairs up" and v["first"][:2] == ["Chairs", "Seats"] and v["second"][:2] == ["Seats", "Chairs"] and v["heard"] == "Chairs is number 2 of 2 now.", why("headings"))
check("what nobody sorted stays last, the order is saved and is there after a reload", v.get("kept") == {"hide": False, "order": ["Seats", "Chairs"]} and v["third"] == v["second"] == ["Seats", "Chairs", "Other equipment"], why("headings"))
check("and headings can be switched off", v.get("off") == [0, True], why("headings"))
v = see("sections")
check("a closed section of the settings says what is set in it, and stays open after saving", v == {"before": "No limit", "closed": True, "after": "At most 8 a day", "stays": True, "again": "No limit"}, why("sections"))
v = see("staff")
check("removing somebody from the staff asks first, and so does another role",
      v.get("role") == "Clerk" and v["kept"] == 1 and v["gone"] == 0 and len(v["asked"]) == 3 and all(clerk in t and "signed out" in t for t in v["asked"]), why("staff"))
v = see("marqueeBooked")
FREE = {"on": False, "locked": False, "why": [], "from": "Pickup at Pages Co", "fee": False}
HELD = {"on": True, "locked": True, "why": ["Marquee is delivery only, so we deliver this rental."], "from": "Delivery from Pages Co", "fee": True}
check("an owner makes an item delivery only in its form", v.get("saved") is True and v["before"] == FREE, why("marqueeBooked"))
check("a cart that was open before is refused with the reason, and is a delivery then, with all that was typed", v.get("told", "").startswith("Marquee is delivery only. Choose delivery and enter an address.") and v["after"] == {**HELD, "name": "Gwen Hale", "items": ["1", "1"]}, why("marqueeBooked"))
check("without the item the customer's own choice counts again, also after a reload, and a recommendation brings the delivery back", v.get("reload") == HELD and v["without"] == FREE and v["again"] == HELD, why("marqueeBooked"))
check("it is booked as a delivery with its price, and the next cart is a pickup again", v.get("made") == [True, True, "5 Bay St"] and v["next"] == 1, why("marqueeBooked"))
check("the card of the item says so", (v.get("card") or [""])[0].endswith("Delivery"), why("marqueeBooked"))
v = see("marqueeAway")
check("outside the areas the store says that the item cannot be had there", v.get("said") == "Sorry, we do not deliver to 90210. Marquee is delivery only, so you cannot book it there." and v["send"] == ["INPUT ", 1], why("marqueeAway"))
check("a day without deliveries is full for it and not for the rest", v.get("full") == [True, False] and "You can still pick up what is not delivery only." in v["note"], why("marqueeAway"))
check("a day that takes no deliveries says on its card why it cannot be had", v.get("card") == ["No delivery then · Delivery"], why("marqueeAway"))
check("where nothing can be picked up, nobody is told to do so", v.get("tents", "").startswith("Deliveries are fully booked on ") and "pick up" not in v["tents"], why("marqueeAway"))
v = see("marqueeStaff")
check("an order by staff becomes a delivery with the item, is none without it, and stays the pickup they chose", v.get("steps") == [False, True, False, False] and v["made"] == [False, 0, 2] and v["opened"] is False, why("marqueeStaff"))
check("with a sentence that says what they are about to save", "and this order is a pickup. Save it like this only if you agreed that somebody fetches it." in v.get("warned", ""), why("marqueeStaff"))
check("a saved pickup stays one when another such item goes with it", v.get("second") is False, why("marqueeStaff"))
v = see("marqueeAlways")
check("an order in a store that delivers everything starts with the delivery price", v.get("fee") == "25", why("marqueeAlways"))
check("such a store has to take the tick off its items before it stops delivering, and finds it in their form", v.get("stops") == 400 and v["forms"] == {"Chair": 0, "Marquee": [1, False], "Awning": [1, False]} and v["then"] == 200, why("marqueeAlways"))
v = see("board")
check("the dispatch board counts the stops of the day and says what each crew has",
      v.get("line") == "3 assigned stops · 1 unassigned · 2 crews · Store-local times Change order Split the day" and v["pills"].split("\n") == ["4 deliveries", "1 unassigned"]
      and v["seen"][0].startswith("G Green van 1 stop 13:00 · #3 Dev Deliver · 1 × Chair") and v["seen"][1] == "Unassigned · 1 stop 16:00 · #4 · Delivery not assigned Assign crew", why("board"))
check("a stop opens in its place, with the call and the way there", v.get("opened", [])[:3] == [False, True, "tel:8135550123"] and v["opened"][3].startswith("https://www.google.com/maps/search/?api=1&query=4+Elm+St"), why("board"))
check("a stop that nobody has goes to a crew with two presses", v.get("at") == "BUTTON Blue van" and v["given"] == [1, 2, 4], why("board"))
check("the keyboard alone puts a run in another order, Cancel takes it back and Save keeps it", v.get("held") and v["turned"] and v["moved"] == [2, 4, 1] and v["back"] == [1, 2, 4] and v["kept"] == [2, 1, 4], why("board"))
check("all of it fits a small phone, with nothing too small for a finger", v.get("small") == [0, []], why("board"))
v = see("tasks")
check("a task that an automation wrote down is completed on a phone, and opened again", v == {"before": False, "high": True, "ticked": [True, False]}, why("tasks"))
v = see("crewNames")
check("a long name makes no page of the crew wider than its phone, and a large title stays in its bar", v.get("over") == [0, 0] and v["high"] and v["head"] == [True, True], why("crewNames"))
v = see("unreached")
no_way = "Relay could not be reached. Check your connection, then try again."
no_page = "Could not load this page. Check your connection and retry."
check("without a connection, or with a page of the server in between, the office, Business and the sign-in say so in the store's words",
      {k: [t.split("\n")[0].strip() for t in said] for k, said in v.get("said", {}).items()} == {k: [no_page, no_way, no_way] for k in ("gone", "page502")}, why("unreached"))
check("what goes wrong at the sign-in is red", v.get("wrong") is True, why("unreached"))
v = see("mapped")
check("the map of the board names the town once, and the name of each crew opens its route", v.get("towns") == ["TAMPA"] and v["links"] == [["Blue van in Google Maps", True], ["Green van in Google Maps", True]], why("mapped"))
check("what is refused far down the board is said in view", v.get("seen") is True, why("mapped"))
v = see("crewLarge")
check("with letters twice as large no word of the crew's app breaks or runs out of its button", v == {k: [] for k in ("days", "day", "stop", "count")}, why("crewLarge"))
v = see("storeDay")
check("the calendar goes by the store's day, wherever the computer is", v and v["here"] != v["store"] and v["today"] == str(int(v["store"][-2:])), why("storeDay"))
v = see("pages")
check("the browser's tab has the name of the page and of the business", v.get("titles") == [t + " · Pages Co" for t in ("Orders", "Schedule", "Coupons")], why("pages"))
check("the Tab key leads past the menu first", v.get("first") == ["Go to the page", "1"] and v["then"] is True, why("pages"))
check("somebody chooses a business by its name", v.get("named") == ["Pages Co"], why("pages"))
check("an address that leads nowhere has Relay's name and a way back", "could not be found" in (v.get("lost") or [""])[0] and v["lost"][1:] == ["/", 1], why("pages"))
v = see("nothing")
check("an empty calendar says whether nothing fits or nothing is there yet", "No matching" in v.get("found", "") and "Clear filters" in v["found"] and v["none"].startswith("Nothing to show yet.") and "Open Inventory" in v["none"], why("nothing"))
v = see("addresses")
check("the form of a new customer has one column, and another address has room between its fields", v.get("columns") == 1 and v["gap"] >= 10, why("addresses"))
v = see("sameSums")
check("Reports counts what comes back today as Overview does, with what is back already", v.get("first") == ["3", "1 of 3 completed"] and v["then"] == ["3", "Today, 1 done"], why("sameSums"))
check("and a sum of money stands on one line there on the narrowest phone", v.get("lines") == 1, why("sameSums"))
check("every small line there has a shade of its own", v.get("own") is True, why("sameSums"))
v = see("business")
check("Business on a phone shows which of its pages is open, and reads the state of the store as the office does", v == {"shown": ["Support", True], "state": "Store paused"}, why("business"))
check("nothing failed and no page had an error", not failed and went.get("problems") == [], (failed, went.get("problems"), p.stderr[-300:]))

# The store in Safari's engine, where that is installed. It says so itself where it is not.
safari = subprocess.run(["node", "ios-walk.mjs", url + "/?store=" + prefix], capture_output=True, text=True, timeout=240)
if safari.stdout.startswith("Skipped"):
    print(safari.stdout.strip())
else:
    check("on an iPhone nothing in the store covers anything else or stands outside of its place", safari.returncode == 0, safari.stdout + safari.stderr)


# (elsewhere) is the last step of the walk above.
v = see("elsewhere")
check("a page that is open keeps its order when another business is opened in another tab, and says so", v.get("under") == f"Booking #{orders['long']}" and "This page shows Pages Co, and you opened Second Shop in another tab" in v["text"], why("elsewhere"))
check("one press goes on where they were, also with a payment that was typed and not saved", v.get("back") == [f"Booking #{orders['long']}", True] and (v["kept"], v["paid"]) == ("1.25", 125), why("elsewhere"))
check("the other one opens at its start", v.get("hash") == "", why("elsewhere"))


# The trial of the store ends while one announcement goes out and another is planned.
subprocess.run(["psql", "-XAtqc", f"insert into announcements(space,subject,state,due) values('{space}','[{{\"type\":\"text\",\"text\":\"Spring sale\"}}]','sending',now()),('{space}','[{{\"type\":\"text\",\"text\":\"Summer sale\"}}]','scheduled',now()+interval '3 days');"
                f"insert into jobs(id,space,recipient,subject,body,kind,offer,announcement,sent,state) select 'pages-{prefix}-'||n,'{space}','sale'||n||'@example.com','Spring sale','','news',true,a.id,now(),'sent' from announcements a,generate_series(1,3) n where a.space='{space}' and a.state='sending';"
                f"update spaces set state='trialing',trial=now()-interval '1 hour' where id='{space}'"], check=True)
p, went = walk(ended="over")
v, failed = went.get("ended") or {}, went.get("failed", {})
check("when the trial is over every page says so, and offers nothing that would be refused", v.get("seen") == {"Overview": [1, 0], "Orders": [1, 0], "Settings": [1, 0]} and set(v["links"]) == {"/console#Subscription"}, why("ended"))
check("an order offers no card payment then, and says what is in the way instead of a role", "free trial ended" in v.get("card", [""])[0] and v["card"][1] == 0, why("ended"))
check("Business does not call the store live", "Your free trial ended on" in v.get("setup", "") and "live" not in v["setup"], why("ended"))
check("and visitors read whose store it is and how to reach it", len(v.get("shop", [])) == 2 and all("Pages Co" in t and "not taking bookings here right now" in t and email in t for t in v["shop"]), why("ended"))
v = went.get("endedField") or {}
check("then the dispatch board and the crew's app show the stops, and offer nothing that would be refused", v.get("buttons") == 0 and v["stops"] == 4 and v["jobs"] == 0 and "Your free trial ended" in v["told"], why("endedField"))
v = went.get("stopped") or {}
line = "“Spring sale” is going out: 3 of about 3 sent. The rest waits for now, and goes out by itself if your store can send offers again by "
check("an owner reads on every page and under Business what still goes out, also on a phone", all(line in t and "“Summer sale” is planned for " in t and wide <= 0 for t, wide in (v.get("seen", ["", 1]), v.get("business", ["", 1]))), why("stopped"))
check("takes back the one, stops the other, and reads what came of it", v.get("asked") == ["Take it back? It becomes a draft again and nobody gets it.", "Stop now? People who already got it keep it."]
      and "“Summer sale” is a draft again." in v["back"] and "Stop it" in v["back"] and "“Spring sale” is stopped. Nobody else gets it" in v["stopped"] and v["left"] == 0, why("stopped"))
check("again without an error on a page", not failed and went.get("problems") == [], (failed, went.get("problems"), p.stderr[-300:]))

# Relay suspends the store.
subprocess.run(["psql", "-XAtqc", f"update spaces set suspended=true where id='{space}'"], check=True)
p, went = walk(ended="halted")
v, failed = went.get("halted") or {}, went.get("failed", {})
check("the owner of a suspended store reads so, gets to Support and can sign out", "Pages Co" in v.get("seen", "") and v["link"] == "/console#Support" and "suspended" not in v["out"], why("halted"))
check("and once more without an error on a page", not failed and went.get("problems") == [], (failed, went.get("problems"), p.stderr[-300:]))

passed = sum(results)
print(f"\n{passed}/{len(results)} page checks passed")
if os.environ.get("PAGES_ONLY"):
    sys.exit("PAGES_ONLY left out all other steps, so this was no whole test.")
sys.exit(0 if passed == len(results) else 1)
