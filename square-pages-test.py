"""Card payments with Square in a real browser: from pasting the key to a paid booking, a deposit of
which a part is kept, and a refund, with the owner at a computer and the customer on a phone
(square-walk.mjs). Also what the customer sees when a card does not work, when the bank has a
question, when nobody knows whether it worked, and in a store that only tries it out.
Runs in square-qa.sh."""
import json, os, subprocess, sys

exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:900]), flush=True)


sql(f"""update spaces set emails='{{"hours":{{"from":0,"to":24}}}}' where id='{space}'""")
write(a, "product", name="Frame tent", rate=10000, stock=20, visible=True, deposit=5000)
write(a, "settings", name="Sunny Side Rentals", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email, accounts="Optional",
      registration=True, upfront="Percentage", upfrontAmount=5000, autoReserve=True, **{"day" + str(i): True for i in range(7)})
run("site", heading="Tents for your party", accent="#0f766e")
write(a, "trialOrder", start=str(start), end=str(start + datetime.timedelta(days=1)))
publish(run("preflight"))
KEYS = {"real": "relay_square_fixture_real", "test": "relay_square_fixture_test"}
requests.post("http://127.0.0.1:3203/__set", json={"mode": "ok"})

r = subprocess.run(["node", "square-walk.mjs", json.dumps({"url": url, "store": prefix, "space": space, "cookies": signed(a), "keys": KEYS, "customer": "Maria Delgado"})],
                   capture_output=True, text=True, timeout=600)
v = json.loads(r.stdout) if r.stdout else {"stopped": r.stderr[-900:]}
if os.environ.get("SQUARE_SHOTS"):
    open(os.environ["SQUARE_SHOTS"] + "/walk.json", "w").write(json.dumps(v, indent=1, ensure_ascii=False))
check("every step was gone through", "stopped" not in v and not v["failed"], v.get("stopped") or v.get("failed"))
check("no page broke, and nothing was loaded that a page may not load", v.get("problems") == [] and v.get("blocked") == [], (v.get("problems"), v.get("blocked")))
at = lambda name, *more: v.get(name) if not more else (v.get(name) or {}).get(more[0], "")
has = lambda text, *words: [w for w in words if w not in (text or "")]


def says(name, text, *words, no=()):
    missing, there = has(text, *words), [w for w in no if w in (text or "")]
    check(name, text and not missing and not there, (missing, there, text))


# ------------------------------------------------------------------ From the key to a paid booking
check("one pasted key and one press: Square takes the cards", at("key") == ["You collect payments yourself and record them on each order.", "Square takes your cards: Sunny Side Rentals, Main Street."], at("key"))
says("whoever books can pay the booking deposit or all of it, and reads who takes the card", at("booked"), "Pay $50 deposit by card", "Pay all $100 now", "Secure checkout by Square. Sunny Side Rentals never sees your card number.", "A link to pay also goes to walk-")
page = at("page") or {}
says("the page to pay on says for what, how much and to whom", page.get("says"), "Sunny Side Rentals", "BOOKING #1", "Pay your booking deposit", "$50.00", "Your card", "Pay $50.00", "Not now", no=["Test mode"])
check("it has the colors of the store, fits on the phone, and the card is typed into Square's own field", page.get("accent") == page.get("mark") == "rgb(15, 118, 110)" and page.get("wide") == 0 and page.get("where") == "https://web.squarecdn.com/v1/card.html", page)
check("with large letters on a small phone the label of a field stands above what is typed, and not in it", page.get("large") and not any(any(v) for v in page["large"]), page.get("large"))
check("the page cannot be opened inside another one", page.get("framed") is False, page.get("framed"))
for how, name in (("canceled", '"Not now"'), ("again", "the phone's own Back")):
    says(f"{name} leads back to the booking, which can still be paid", at("left", how), "REQUEST #1 RECEIVED", "Your payment was not finished.", "Pay $50 deposit by card")
WRONG = "Something in the card details is not right. You were not charged. Look at the number, the date, the code and the postal code."
check("a wrong date, a declined card and a wrong code: each says what to do, that nothing was charged, and the name stays", at("declined") == [WRONG, "Maria Delgado", "Your bank declined this card. You were not charged. Try another card.", "Maria Delgado", WRONG, "Maria Delgado"], at("declined"))
says("then it is paid, and the date is theirs", at("paid"), "Your date is reserved!", "Our email about your payment is on its way.", "$50 paid", "$50 is due before your rental.", no=["Pay $50 deposit"])
says("the office has it on the order", at("order"), "Partly paid", "Paid | $50.00", "Balance due | $50.00", "Square · $50", "Refund up to $50 to the card", no=["Stripe"])

# ------------------------------------------------------------------ A deposit, and a refund
check("that a deposit is due is a small mark on its card, and no bar across it", at("pill") and all(at("pill")), at("pill"))
says("the office reads what happens before it asks for a deposit", at("asked"), "The customer gets an email with a card page for $50. It is held on their card, and no money moves.")
says("the link in the email asks for it", at("deposit", "before"), "Sunny Side Rentals asks for a refundable security deposit of $50. It is held on your card, not charged.")
says("the page holds, and never says that it charges", at("deposit", "says"), "Allow a hold for your security deposit", "It is held on your card, not charged.", "Hold $50.00 on my card", no=["Pay "])
says("afterwards they read that it is held, and that they were not charged", at("held"), "Thank you. Your security deposit is held on your card. You were not charged.", "Left to pay | $50.00", no=["Hold $50"])
says("the office reads that the rest of a deposit is let go", at("kept", "asks"), "The other $35 is let go. It cannot be taken later.", "Keep $15")
says("what is kept is on the bill and paid, so the balance is as before", at("kept", "says"), "Security deposit kept | $15.00", "Paid | $65.00", "Balance due | $50.00", "Square · $15 · Deposit kept · Cleaning")
says("a refund goes back through Square, and asks whether the customer still owes it", at("refunded", "asks"), "It goes back to the card that paid, through Square.", "Does the customer still have to pay this?", "Refund $20 to the card")
says("until Square is done the order says so", at("refunded", "says"), "Square · -$20 · Not owed again · Square has not finished it yet", "Paid | $45.00", "Refund up to $30 to the card")
says("and then no more", at("finished"), "Square · -$20 · Not owed again", "Paid | $45.00", no=["has not finished"])

# ------------------------------------------------------------------ When it does not simply work
says("the bank may ask whether it is them", at("bank", "asks"), "Your bank may ask whether it is you.", "Paying…", no=["Not now"])
check("no is said as what it is, and the next try works", at("bank", "no") == "Your bank could not confirm that it was you. You were not charged. Contact your bank or try another card.", at("bank", "no"))
says("a bank that never answers: they were not charged, and can start again", at("stuck", "says"), "Is nothing happening? You were not charged. Start again")
says("on the same page, as nothing was sent", at("stuck", "after"), "Pay $50.00")
says("nobody knows whether it was paid: it says so, and offers nothing to pay with", at("asking", "says"), "We do not know yet whether that worked", "Please do not pay again.", "Looking…", no=["Pay $", "not charged", "Your card"])
says("it finds out by itself, and goes on", at("asking", "then"), "Your date is reserved!", "$50 paid")
says("nothing was taken: they can pay again, on a new page", at("nothing"), "We found no charge on your card", "You can pay again.", "Pay again", no=["Pay $"])
gone = at("gone") or [""] * 4
for i, how in ((0, "whose payment went through"), (2, "of whom nothing was taken")):
    says(f"somebody {how} goes back before that is known: nothing asks them to pay again", gone[i], "We do not know yet whether your payment worked", "Please do not pay again.", no=["Pay $", "Pay all", "not charged", "Hold expires"])
says("their booking finds out by itself that it is paid", gone[1], "Your date is reserved!", "$50 paid", no=["We do not know"])
says("or that there was no charge, and can be paid", gone[3], "We found no charge on your card. You can pay again.", "Pay $50 deposit by card", no=["We do not know"])
lost = "The connection was lost for a moment. We found no charge on your card."
check("one press gets lost: the page says so, and the card is still there for the next", (at("dropped") or [""])[0] == lost + " You can pay again.", at("dropped"))
check("the line is dead for longer: the page says why the card is to be typed again, and keeps the name", (at("dropped") or [""])[1:] == [lost + " Enter it once more.", "Maria Delgado"], at("dropped"))
check("the store stopped taking cards meanwhile: a press says so", (at("paused", "said") or "") == "This store cannot take card payments right now. Contact the store.", at("paused", "said"))
says("and then the booking does too, and has no button to pay with", at("paused", "says"), "This store is not taking card payments online right now.", "Contact the store", no=["Pay $50 deposit by card", "Pay all", "Secure checkout", "A link to pay also goes"])
other = at("other") or ["", "#"]
says("the card page of another booking, opened in the tab of theirs, does not say that theirs is paid", other[0], "Thank you", "Your payment went through.", no=[other[1], "Payment received"])
says("Square's field does not load: it says so, with a way on", at("nofield"), "The card field did not load. Check your connection and try again.", "Try again")
says("the same page works at a computer", at("counter", "says"), "Pay your booking deposit", "Pay $50.00")
says("and the office sees that it was paid", at("counter", "money"), "Paid | $50.00", "Square · $50")

# ------------------------------------------------------------------ Only trying it out
says("with the test key the card says so, and what is missing", at("test", "card"), "Test mode: no real money moves.", "Paste the real key", no=["That was all"])
says("and so does the page that customers pay on", at("test", "says"), "Test mode: no real money moves.")

print(sum(results), "of", len(results), "checks passed")
sys.exit(not all(results))
