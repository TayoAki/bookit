"""The store's own words through the running app: who may save them and what is refused, that
pages from before keep them, and one sentence in each place they reach. Runs with the core
suite (verify.sh). The words themselves are in words-test.mjs, every sentence in
wording-test.mjs."""
import json
from zoneinfo import ZoneInfo

exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:700]))


def call(s, op, where="/api", **kw):
    if where == "/api":
        kw = {"workspace": space, "rev": get(s, "/api")["rev"], **kw}
    r = s.post(url + where, json={"op": op, **kw})
    return r.status_code, r.json()


def refused(what, words, answer, code=400):
    check(what, answer[0] == code and words in answer[1].get("error", ""), (answer[0], answer[1].get("error", list(answer[1]))))


day = lambda n: str(datetime.datetime.now(ZoneInfo("America/New_York")).date() + datetime.timedelta(days=n))
# What the settings form sent before there were words.
FORM = dict(name="Word Co", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email, accounts="Optional",
            registration=True, policy="Product deposits", terms="Be kind.", **{"day" + str(i): True for i in range(7)})
form = lambda s=a, **kw: call(s, "settings", **{**FORM, **kw})
kept = lambda: json.loads(sql(f"select coalesce(data->'settings'->'words','null') from spaces where id='{space}'"))
EVENTS = dict(booking="event", bookings="events", things="items", thing="item", verb="book", doing="booking", person="client", people="clients")
SAVED = {k: v for k, v in EVENTS.items() if k != "thing"}

publish(run("preflight"))
run("plan", plan="Pro")
login = {}
for role in ("Manager", "Clerk", "Crew", "Viewer"):
    post(a, "invite", email=role.lower() + email, space=space, role=role)
    login[role] = new()
    post(login[role], "accept", key=key(role.lower() + email), password=pw)
form()
check("a store that chose nothing keeps nothing", kept() is None and "words" not in get(a, "/api")["settings"], kept())

# ------------------------------------------------------------------ Who saves them, and what
code, body = form(words=json.dumps({**EVENTS, "booking": " Event "}))
check("the owner's settings form saves the words, only the ones that differ", code == 200 and kept() == SAVED, (code, kept()))
form()
check("a settings form from before the words keeps them", kept() == SAVED, kept())
check("the store's visitors, its staff and its crew get them", [get(s, p)["settings"].get("words") for s, p in ((guest, path), (login["Clerk"], "/api"), (login["Crew"], "/api"))] == [SAVED] * 3)
form(words="null")
check("the standard words leave nothing behind", kept() is None, kept())
code, body = call(login["Manager"], "words", words=EVENTS)
check("a manager saves them with a button of their own", code == 200 and kept() == SAVED and body["settings"]["words"] == SAVED, (code, kept()))
code, body = call(login["Manager"], "settings", **FORM)
check("which gives a manager none of the other settings", code == 403, (code, body))
codes = {r: call(login[r], "words", words={})[0] for r in ("Clerk", "Viewer", "Crew")}
check("clerks, viewers and the crew cannot", set(codes.values()) == {403} and kept() == SAVED, codes)
code = new().post(url + path, json=dict(op="words", words={})).status_code
check("nor can a visitor", code in (400, 401, 403) and kept() == SAVED, code)
refused("no words at all is not the standard words", "Refresh and try again", call(a, "words"))
for bad, words in (({"booking": "<b>event</b>"}, "“<b>event</b>” does not work here"), ({"things": "x" * 300}, "up to 24 characters"), ({"person": "R2D2"}, "Use letters only"),
                   ({"person": 7}, "Use letters only"), ({"verb": ["rent"]}, "Use letters only"), ({"booking": "🎉"}, "Use letters only"), ({"booking": "x"}, "at least 2 letters"), (["event"], "Check your words")):
    refused("refused: " + json.dumps(bad)[:60], words, call(a, "words", words=bad))
refused("the settings form refuses the same", "Use letters only", form(words=json.dumps({"booking": "{{x}}"}), name="Not saved"))
check("and nothing of a refused form is saved", kept() == SAVED and get(a, "/api")["settings"]["name"] == "Word Co", kept())

# ------------------------------------------------------------------ Where they are read
call(a, "product", name="Arch", rate=5000, basis="Fixed", stock=5, visible=True)
arch = next(p for p in get(guest, path)["products"] if p["name"] == "Arch")
call(a, "customer", name="Dana Doe", email="dana@example.com")
dana = next(p["id"] for p in get(a, "/api")["people"] if p["name"] == "Dana Doe")
ask = lambda **kw: call(guest, "request", path, **{**dict(name="Pat", email="pat@example.com", start=day(5), end=day(6), lines=[dict(arch, qty=1)]), **kw})
refused("an error a visitor sees", "Accept the event terms.", ask())
check("who can still book", ask(accepted=True)[0] == 200)
draft = lambda n: call(a, "order", c=dana, start=day(n), end=day(n + 1), lines=[dict(id=arch["id"], qty=1)], draft=True)
before = {o["id"] for o in get(a, "/api")["orders"]}
code, body = draft(-3)
late = next((o["id"] for o in get(a, "/api")["orders"] if o["id"] not in before), None)
check("a draft in the past to try", late is not None, (code, body.get("error")))
refused("an error the staff sees", "This event starts in the past.", call(a, "sendQuote", id=late, email=False))
policies = guest.get(url + "/policies?store=" + prefix).text
check("the policies page", "<h2>Event terms</h2>" in policies)
check("whose tab in the browser has the store's name, not Relay's", "<title>Word Co</title>" in policies and "Rental management" not in policies, policies[:600])
mail = lambda kind, **kw: post(a, "preview", "/emails", space=space, kind=kind, **kw)
check("a standard email", mail("ready")["subject"].startswith("Your event is coming up on "), mail("ready")["subject"])

draft(8)
due = max(o["id"] for o in get(a, "/api")["orders"])
code, body = call(a, "sendQuote", id=due, email=False)
link = body.get("quoteLink", "")
opened = dict(slug=prefix, id=due, key=link.split(".")[-1])
code, page = call(new(), "balance", "/pay", **opened)
check("the page of a quote or a payment link", code == 200 and page.get("words") == SAVED, (code, page, link))

# ---- The emails about a customer's account: the settings form sends all five each time
sent = lambda kind: next((m for m in get(a, "/api")["outbox"] if m["kind"] == kind), {})
mail_kept = lambda: json.loads(sql(f"select coalesce(data->'mail','null') from spaces where id='{space}'"))
STANDARD = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", "import {defaults} from './app/templates.js'; console.log(JSON.stringify(Object.values(defaults)))"], text=True, stderr=subprocess.DEVNULL))
typed = lambda **kw: {**{f"{k}{i}": v[n] for i, v in enumerate(STANDARD) for n, k in enumerate(("subject", "body"))}, **kw}
form(**typed())
check("account emails that nobody changed are not kept as the owner's own", mail_kept() == {}, mail_kept())
code, body = call(a, "invite", id=dana, email="dana@example.com")
check("an invitation says it the store's way", code == 200 and "join your event account." in sent("Invitation").get("body", ""), (code, body.get("error"), sent("Invitation")))
sql(f"update spaces set data=jsonb_set(data,'{{mail}}','{json.dumps({'Invitation': STANDARD[1]})}') where id='{space}'")
call(a, "invite", id=dana, email="dana@example.com")
check("also where an older settings form kept the standard text", "join your event account." in sent("Invitation").get("body", ""), sent("Invitation"))
form(**typed(body1="Your rental account is ready. {link}"))
call(a, "invite", id=dana, email="dana@example.com")
check("and one the owner wrote goes out as typed", list(mail_kept()) == ["Invitation"] and "Your rental account is ready." in sent("Invitation").get("body", ""), (mail_kept(), sent("Invitation")))
# The open form still shows the old words when the owner saves new ones with it.
shown = json.loads(subprocess.check_output(["node", "--input-type=module", "-e", "import {defaultsFor} from './app/templates.js'; import {words} from './app/words.js'; console.log(JSON.stringify(Object.values(defaultsFor(words({words: JSON.parse(process.argv[1])})))))", json.dumps(SAVED)], text=True, stderr=subprocess.DEVNULL))
form(words=json.dumps({**EVENTS, "booking": "party", "bookings": "parties"}), **{f"{k}{i}": v[n] for i, v in enumerate(shown) for n, k in enumerate(("subject", "body"))})
call(a, "invite", id=dana, email="dana@example.com")
check("new words saved with the texts of the old ones change those too", "join your event account" in shown[1][1] and mail_kept() == {} and "join your party account." in sent("Invitation").get("body", ""), (mail_kept(), sent("Invitation")))
form(words=json.dumps(EVENTS))

# ---- What staff download
# Only in the United States may a store write to somebody who did not sign up.
sql(f"update spaces set config=jsonb_set(config,'{{country}}','\"United States\"') where id='{space}'")
r = a.get(url + "/emails?list=all&export=1")
check("the email list as a file", '"dana@example.com","Dana Doe","Client","Yes"' in r.text and "Customer" not in r.text, r.text[:400])
r = a.get(f"{url}/contract?order={due}&kind=agreement")
check("an agreement to print", r.status_code == 200 and f'filename="event-agreement-{due}.pdf"' in r.headers["Content-Disposition"], r.headers.get("Content-Disposition"))
r = a.post(url + "/agreement", json=dict(op="send", space=space, id=due))
check("a feature the server does not have", r.status_code == 503 and r.json()["error"] == "Event agreements are not set up on this server.", r.text)

# ------------------------------------------------------------------ An owner's own text is theirs
own = dict(subject=[dict(type="text", text="Your rental, dear customer")], body=dict(type="doc", content=[dict(type="paragraph", content=[dict(type="text", text="We rent equipment.")])]))
post(a, "save", "/emails", space=space, kind="ready", **own)
check("an email the owner rewrote stays as typed", mail("ready")["subject"] == "Your rental, dear customer" and "We rent equipment." in mail("ready")["text"], mail("ready")["subject"])
post(a, "reset", "/emails", space=space, kind="ready")
check("and Undo gives the standard email in today's words", mail("ready")["subject"].startswith("Your event is coming up on "))
call(a, "words", words={})
check("back to Relay's own words, the same email reads as before", mail("ready")["subject"].startswith("Your rental is coming up on ") and kept() is None)
form(words=json.dumps(EVENTS), headline="We rent equipment to customers")
check("so does a headline", get(guest, path)["settings"]["headline"] == "We rent equipment to customers")

run("unpublish")
assert all(results), str(results.count(False)) + " failed"
print("Verified the store's own words:", len(results), "checks")
