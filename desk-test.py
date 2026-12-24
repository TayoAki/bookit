"""The desk through the running app: how long somebody stays signed in, saves while others
save, and an import. Runs with the core suite (verify.sh). What the pages make of the answers
is in desk-rules-test.mjs, and how they look and ask in pages-desk.mjs."""
import hashlib, json, sys, time
from zoneinfo import ZoneInfo

exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:400]))


def sql(query):
    return subprocess.run(["psql", "-XAtqc", query], capture_output=True, text=True, check=True).stdout.strip()


def left(s):
    """Hours until this session ends, and days since its password was typed."""
    key = hashlib.sha256(s.cookies.get("relay").encode()).hexdigest()
    end, since = sql(f"select round(extract(epoch from expires-now())/3600),round(extract(epoch from now()-started)/86400) from sessions where token='{key}'").split("|")
    return int(end), int(since)


def age(s, expires, started):
    key = hashlib.sha256(s.cookies.get("relay").encode()).hexdigest()
    sql(f"update sessions set expires=now()+interval '{expires}',started=now()-interval '{started}' where token='{key}'")


def send(s, rev, op, **kw):
    r = s.post(url + "/api", json={"workspace": space, "rev": rev, "op": op, **kw})
    return r.status_code, r.json()


today = datetime.datetime.now(ZoneInfo("America/New_York")).date()
day = lambda n: str(today + datetime.timedelta(days=n))

# ------------------------------------------------------------------ Staying signed in
check("somebody who signs in is signed in for 7 days", left(a) == (168, 0), left(a))
cookie = next(c for c in a.cookies if c.name == "relay")
check("and the browser keeps the cookie for as long as it can ever last", 89 * 86400 < cookie.expires - time.time() <= 90 * 86400, cookie.expires)
age(a, "2 hours", "6 days 22 hours")
get(a, "/api")
check("opening Relay moves the end to 7 days from then", left(a) == (168, 7), left(a))
age(a, "1 hour", "89 days")
get(a, "/api")
check("but never past 90 days after the password was typed", left(a) == (24, 89), left(a))
age(a, "2 days", "20 days")
get(a, "/business")
check("the pages of Business count as a visit too", left(a) == (168, 20), left(a))
r = a.post(url + "/team", json={"op": "switch", "space": space})
check("another store of one's own is no new sign-in", r.ok and left(a) == (168, 20), (r.status_code, left(a)))
age(a, "-1 minute", "8 days")
r = a.get(url + "/api")
check("whoever stays away for 7 days is signed out", r.status_code == 401, r.status_code)
for where in ("/business", "/emails", "/connections", "/texts", "/contract", "/visitors"):
    r = a.get(url + where)
    check(f"and {where} says so beside what is typed there", r.status_code == 401 and "You are signed out. Sign in to Relay in another tab" in r.text, (r.status_code, r.text[:200]))
r = a.post(url + "/pay", json={"op": "charge", "space": space, "rev": 1, "id": 1, "amount": 500})
check("and so do the buttons for card payments", r.status_code == 401 and "You are signed out" in r.text, (r.status_code, r.text[:200]))
age(a, "7 days", "0 days")

# ------------------------------------------------------------------ Saving while others save
chair = write(a, "product", name="Chair", rate=500, stock=20, visible=True)["products"][-1]["id"]
ann = write(a, "customer", name="Ann", email="ann@example.com")["people"][-1]["id"]
write(a, "order", c=ann, start=day(3), end=day(4), lines=[{"id": chair, "qty": 1}])
rev = get(a, "/api")["rev"]
write(a, "customer", name="Bo", email="bo@example.com")
code, body = send(a, rev, "coupons", name="FALL", value=5, kind="Percentage", scope="All products", enabled=True)
check("a save on top of an old page is refused, and the page is told that this is why", code == 409 and body.get("changed") is True, (code, body))
check("nothing of it was kept", not get(a, "/api")["coupons"])
code, body = send(a, get(a, "/api")["rev"], "coupons", name="FALL", value=500, kind="Percentage", scope="All products", enabled=True)
check("the same change goes with the store as it is", code == 200 and [v["name"] for v in body["coupons"]] == ["FALL"], (code, body))
code, body = send(a, get(a, "/api")["rev"], "order", c=ann, start=day(3), end=day(4), lines=[{"id": chair, "qty": 21}])
check("another refusal does not say so", code in (400, 409) and "changed" not in body, (code, body))

passed = sum(results)
print(f"\n{passed}/{len(results)} desk checks passed")
sys.exit(0 if passed == len(results) else 1)
