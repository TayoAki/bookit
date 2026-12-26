"""How somebody gets into Relay through the running app: a new business with an email, a password
and a name, what the links in emails lead to, and the code of an authenticator. Runs with the
core suite (verify.sh). How the page looks and asks is in pages-desk.mjs."""
exec(open("qa_helpers.py").read())
import base64, concurrent.futures, hashlib, hmac, struct, time

results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:400]))


def team(s, op, **kw):
    r = s.post(url + "/team", json=dict(op=op, **kw))
    return r.status_code, r.json()


def totp(secret, step=0):
    h = hmac.new(base64.b32decode(secret + "=" * (-len(secret) % 8)), struct.pack(">Q", int(time.time() // 30) + step), hashlib.sha1).digest()
    at = h[-1] & 15
    return "%06d" % ((struct.unpack(">I", h[at:at + 4])[0] & 0x7FFFFFFF) % 10**6)


mails = lambda who, like="%": int(sql(f"select count(*) from jobs where recipient='{who}' and subject like '{like}'"))
ticket = lambda who, what="details::text": sql(f"select {what} from tickets where email='{who}'")
have = "You already have a Relay account"
OLD = {"error": "Link expired or already used.", "dead": True}

# ------------------------------------------------------------------ A new business
s, name = new(), f"Zoë & Sons {prefix}"
slug = f"zoe-and-sons-{prefix}"
r = s.get(url + "/api")
check("whoever is not signed in is told whether a new account can be confirmed", r.status_code == 401 and r.json() == {"error": "Staff access required", "signups": True}, r.text)
code, first = team(s, "signup", email=email, password=pw, name=name)
check("an email, a password and a name are all it takes", code == 200 and first["message"].startswith(f"We sent an email to {email}. Open the link in it within one hour."), (code, first))
check("the password is nowhere to be read, only what it is checked with", pw not in ticket(email) and '"digest"' in ticket(email) and pw not in sql(f"select string_agg(body,' ') from jobs where recipient='{email}'"), ticket(email))
check("nothing is there before the link is opened", sql(f"select count(*) from staff where email='{email}'") + sql(f"select count(*) from spaces where slug='{slug}'") == "00" and team(new(), "login", email=email, password=pw)[0] == 401)
link = key(email)
seen = [team(s, "link", key=link) for _ in range(2)]
check("the page can ask what a link is for, as often as it likes", seen == [(200, {"purpose": "signup", "role": None, "known": False, "email": email, "name": name, "ready": True, "chosen": True})] * 2, seen)
v = team(new(), "link", key=link)[1]
check("in another browser it asks for the password", (v["ready"], v["chosen"]) == (False, True) and team(new(), "accept", key=link) == (400, {"error": "Use 12–128 characters."}), (v, team(new(), "accept", key=link)))
code, v = team(s, "accept", key=link)
me = get(s)
check("the link opens the business, and nothing is typed again", code == 200 and v == {"onboard": True} and (me["slug"], me["email"], me["kind"]) == (slug, email, "Owner"), (code, v, me.get("slug")))
state = sql(f"select state,plan,round(extract(epoch from trial-now())/86400) from spaces where slug='{slug}'")
check("with 30 days of Growth, as the page says", state == "trialing|Growth|30", state)
check("the password from the beginning signs in", team(new(), "login", email=email, password=pw)[0] == 200)
check("a link works once", team(new(), "accept", key=link) == (400, OLD) and team(new(), "link", key=link) == (400, OLD) and team(new(), "link") == (400, OLD), team(new(), "link", key=link))

# ------------------------------------------------------------------ Whoever has an account
code, again = team(new(), "signup", email=email, password="another-password-1", name="Somebody else")
check("a sign-up with an email that has an account is answered like any other", (code, again) == (200, first), (code, again))
check("it opens nothing, and the email says how it is", not ticket(email) and mails(email, have) == 1 and mails(email) == 2 and "#key=" not in sql(f"select body from jobs where recipient='{email}' and subject='{have}'"), (ticket(email), mails(email)))
team(new(), "signup", email=email, password="another-password-1", name="Somebody else")
check("once an hour is enough", mails(email, have) == 1, mails(email, have))
check("the password stays as it was", team(new(), "login", email=email, password=pw)[0] == 200 and team(new(), "login", email=email, password="another-password-1")[0] == 401)

# ------------------------------------------------------------------ What is refused
other = "other" + email
for what, more, status, says in (
    ("a short password", dict(password="short"), 400, "Use 12–128 characters."),
    ("no name", dict(password=pw, name=" "), 400, "Choose a business name and lowercase store address."),
    ("an email that is none", dict(password=pw, email="nobody"), 400, "Enter a valid email."),
    ("an address that is taken", dict(password=pw, slug=slug), 409, "Store address already taken."),
    ("an address with other letters", dict(password=pw, slug="My Store"), 400, "Choose a business name and lowercase store address."),
):
    code, v = team(new(), "signup", **{**dict(email=other, name="Other"), **more})
    check(f"{what} is refused, and nothing is sent", (code, v) == (status, {"error": says}) and not ticket(other) and not mails(other), (code, v))

odd = [team(new(), "signup", email=who, password=pw, name=n)[0] for n in ("Half \0 name \ud83d", "n" * 149 + "🎈") for who in (email, "odd" + email)]
check("a name with letters that no database keeps is answered alike too", odd == [200] * 4, odd)
# Twelve tries for each email and each link, however it is written.
near = [email[:n] + "\0" + email[n:] for n in (0, 1, 5, len(email))] + [email + "\ud83d", "\u200b" + email]
check("an email that is not quite the same is another one, so nobody gets more tries with it", [team(new(), "login", email=e, password=pw)[0] for e in near] == [401] * 6)
sql("delete from limits")
tried = [team(new(), "login", email=e, password="wrong-password-1")[0] for e in (email, email.upper(), " " + email, email + "  ") for _ in range(4)]
check("and after twelve wrong ones it is over", tried == [401] * 12 + [429] * 4, tried)
sql("delete from limits")

# ------------------------------------------------------------------ The same name twice
twins = [f"twin{n}{email}" for n in range(3)]
owners = [new() for _ in twins]
for o, who in zip(owners, twins):
    team(o, "signup", email=who, password=pw, name=name)
links = [key(who) for who in twins]
with concurrent.futures.ThreadPoolExecutor(3) as pool:
    codes = [r[0] for r in pool.map(lambda v: team(v[0], "accept", key=v[1]), zip(owners, links))]
check("businesses of one name get an address each, also when they open at the same moment", codes == [200] * 3 and sorted(get(o)["slug"] for o in owners) == [slug + "-2", slug + "-3", slug + "-4"], (codes, [get(o).get("slug") for o in owners]))
own = f"own-{prefix}"
s2 = new()
team(s2, "signup", email=other, password=pw, name="店", slug=own)
team(s2, "accept", key=key(other))
check("whoever types an address gets that one", get(s2)["slug"] == own, get(s2)["slug"])
third = "third" + email
team(new(), "signup", email=third, password=pw, name="店")
check("a name without a letter for an address has one all the same", sql(f"select details->>'slug' from tickets where email='{third}'") == "store", ticket(third))

# ------------------------------------------------------------------ Without a password first, as the scripts do it
fourth = "fourth" + email
team(new(), "signup", email=fourth, name="Fourth", slug="fourth-" + prefix)
code, v = team(new(), "link", key=key(fourth))
check("a link without a password asks for one", v["ready"] is False and v["known"] is False, v)
check("and does not open without it", team(new(), "accept", key=key(fourth))[0] == 400 and team(new(), "accept", key=key(fourth), password=pw)[0] == 200)

# ------------------------------------------------------------------ Somebody signs up with the email of somebody else
theirs, thief, victim = "victim" + email, new(), new()
team(thief, "signup", email=theirs, password="the-thief-knows-it", name="Not yours")
link = key(theirs)
v = team(victim, "link", key=link)[1]
check("whose email it is chooses the password", (v["ready"], v["known"]) == (False, False) and team(victim, "accept", key=link)[0] == 400 and team(victim, "accept", key=link, password=pw)[0] == 200, v)
check("and whoever typed one before does not get in with it", team(thief, "login", email=theirs, password="the-thief-knows-it")[0] == 401 and team(new(), "login", email=theirs, password=pw)[0] == 200)
a, b = (new().post(url + "/team", json=dict(op="signup", email=who, password=pw, name="Same")).headers.get("set-cookie", "") for who in (theirs, "nobody2" + email))
check("the cookie comes with every sign-up, so it does not say who has an account", a[:10] == b[:10] == "relay_new=" and len(a) == len(b) and a.split(";", 1)[1] == b.split(";", 1)[1] and "HttpOnly" in a, (a, b))

# ------------------------------------------------------------------ An invitation
helper = "helper" + email
code, v = team(s, "invite", email=helper, space=me["space"], role="Clerk")
invited = key(helper)
seen = team(new(), "link", key=invited)
check("an invitation names the business and the role", seen == (200, {"purpose": "invite", "role": "Clerk", "known": False, "email": helper, "name": name, "ready": False, "chosen": False}), seen)
h = new()
team(h, "signup", email=helper, password="their-own-password", name="Helper Rentals")
own_link = key(helper)
check("a business of their own can wait beside it", team(h, "link", key=own_link)[1]["ready"] is True)
check("the invitation does not take the password that was typed there", team(new(), "accept", key=invited)[0] == 400 and team(new(), "accept", key=invited, password=pw)[0] == 200)
v = team(h, "link", key=own_link)[1]
check("now they have an account, so their own business asks for its password", (v["known"], v["ready"]) == (True, False), v)
check("the one typed at the sign-up does not count any more", [team(h, "accept", key=own_link, **more)[0] for more in ({}, dict(password="their-own-password"))] == [400, 401])
check("the one of the account opens it", team(h, "accept", key=own_link, password=pw)[0] == 200 and get(h)["slug"] == "helper-rentals" or get(h)["slug"].startswith("helper-rentals-"), get(h)["slug"])
check("and only that one signs in", team(new(), "login", email=helper, password=pw)[0] == 200 and team(new(), "login", email=helper, password="their-own-password")[0] == 401)

# ------------------------------------------------------------------ A new password
known, nobody = team(new(), "reset", email=email), team(new(), "reset", email="nobody" + email)
check("a new password is promised to everybody in the same words", known[0] == nobody[0] == 200 and known[1]["message"].replace(email, "X") == nobody[1]["message"].replace("nobody" + email, "X") and not mails("nobody" + email), (known, nobody))
link = key(email)
seen = team(new(), "link", key=link)[1]
check("a link that is not quite the same is none", [team(new(), "link", key=k)[0] for k in (link + "\0", "\0" + link, link[:9] + "\0" + link[9:])] == [400] * 3)
check("its link says so", (seen["purpose"], seen["known"], seen["ready"], seen["email"]) == ("reset", True, False, email), seen)

check("signing out says whether a new account can be confirmed, for the page that comes then", team(h, "logout") == (200, {"signups": True}))

# ------------------------------------------------------------------ The code of an authenticator
run = lambda op, **kw: s.post(url + "/business", json=dict(op=op, space=me["space"], **kw)).json()
secret = run("prepare", password=pw)["secret"]
on = run("enable", password=pw, code=totp(secret, -1))
# Turning it on ended the link above.
team(new(), "reset", email=email)
link = key(email)
ask = {"error": "Enter the code from your authenticator app.", "code": True}
check("without one Relay asks for the code, once the password is right", on.get("mfa") and team(new(), "login", email=email, password=pw) == (401, ask), (on, team(new(), "login", email=email, password=pw)))
code, v = team(new(), "login", email=email, password="wrong-password-1")
check("a wrong password says nothing of it", code == 401 and "code" not in v, v)
code, v = team(new(), "login", email=email, password=pw, code="000000")
check("a wrong code is refused", code == 401 and v == {"error": "Enter a fresh authenticator code."}, (code, v))
check("the right one signs in", team(new(), "login", email=email, password=pw, code=totp(secret, 0))[0] == 200)
check("a new password takes the code too, and the link waits for it", team(new(), "accept", key=link, password=pw + "new") == (401, ask) and team(new(), "link", key=link)[0] == 200)
check("then it is changed", team(new(), "accept", key=link, password=pw + "new", code=on["codes"][0])[0] == 200 and team(new(), "login", email=email, password=pw)[0] == 401)
assert all(results), f"{results.count(False)} checks failed"
print(len(results), "checks of getting in passed")
