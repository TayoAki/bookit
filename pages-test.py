"""What staff and customers find after a press, in a real browser (agreement-qa.sh runs it,
because it has the browser).

What the server does is tested elsewhere. Here are the parts only a page can get wrong: a
question before what cannot be undone, what was typed while somebody else saved, whose
address an order goes to, the phone's Back button, where the keyboard goes on, and what a
role is not offered.
"""
import json, subprocess, sys
from zoneinfo import ZoneInfo

# A business with a store ready to publish (the setup publishing.py uses).
exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:600]))


# The store's own day, which is what can be handed over.
today = datetime.datetime.now(ZoneInfo("America/New_York")).date()


publish(run("preflight"))
write(a, "settings", name="Pages Co", open=True, minimum=1, lead=0, amount=0, delivery=True, deliveryFee=25, tax=0, email=email,
      accounts="Optional", registration=True, **{"day" + str(i): True for i in range(7)})
chair = write(a, "product", name="Chair", rate=500, stock=20, visible=True, replace=3000)["products"][-1]["id"]
ann, dev = (write(a, "customer", name=name, email=name.lower() + "-" + prefix + "@example.com", address=address)["people"][-1]["id"]
            for name, address in (("Ann", "12 Oak St, Tampa"), ("Dev", "4 Elm St, Clearwater, FL 33755")))


def booked(c, first, **kw):
    return max(o["id"] for o in write(a, "order", c=c, start=str(today + datetime.timedelta(days=first)), end=str(today + datetime.timedelta(days=first + 1)), lines=[{"id": chair, "qty": 4}], **kw)["orders"])


orders = {"open": booked(ann, 8, delivery=True, address="12 Oak St, Tampa", zip="33602"), "out": booked(dev, 0), "held": booked(dev, 5)}
d = get(a, "/api")
r = a.post(url + "/api", json=dict(op="status", workspace=space, rev=d["rev"], id=orders["out"], status="Out"))
assert r.ok, r.text
subprocess.run(["psql", "-XAtqc", "update orders set record=record||'{\"deposit\":5000,\"held\":true,\"authorization\":\"pi_pages\"}' "
                f"where space='{space}' and id={orders['held']}"], check=True)
p = subprocess.run(["node", "pages-walk.mjs", json.dumps({
    "url": url, "store": url + "/?store=" + prefix, "orders": orders, "people": {"ann": ann, "dev": dev}, "email": "kay-" + prefix + "@example.com",
    "cookies": [{"name": c.name, "value": c.value, "url": url} for c in a.cookies]})], capture_output=True, text=True, timeout=240)
went = json.loads((p.stdout.strip().splitlines() or ["{}"])[-1])
failed = went.get("failed", {})
see = lambda name: went.get(name) or {}
why = lambda name: failed.get(name) or went.get(name) or p.stderr[-400:]

v = see("cancel")
check("Cancel order asks first, says who is told, and cancels on the second press",
      v.get("asked") == "Reserved" and "Ann gets an email" in (v.get("told") or "") and v["then"] == "Canceled", why("cancel"))
v = see("count")
check("a count stays when somebody else saves meanwhile, and can be saved then", v == {"saved": 200, "kept": "3", "gone": 1}, why("count"))
v = see("held")
check("with a deposit held, Edit and Cancel are off, the order says why, and one press leads to what helps",
      v.get("edit") and v["cancel"] and "release or keep it" in v["why"], why("held"))
v = see("address")
check("a new order takes the postal code of the last one to that address", v.get("ann") == ["12 Oak St, Tampa", "33602"], why("address"))
check("and another customer's address when another is chosen", v.get("dev") == ["4 Elm St, Clearwater, FL 33755", "33755"], why("address"))
v = see("back")
check("Back closes the editor of an announcement, then the announcement, and never loads the app again",
      v == {"editor": [True, "Emails", 1], "one": [True, "Emails", 0], "two": [True, "Emails", 0], "list": True}, why("back"))
v = see("period")
check("the month Sales tax starts with is not kept for other reports, one that was chosen is",
      v == {"before": "All dates", "tax": "Last month", "after": "All dates", "chosen": "This month"}, why("period"))
v = see("viewer")
check("a viewer is not offered what the server would refuse",
      all(v.get("owner", {}).values()) and v and not any(v["viewer"].values()), why("viewer"))
v = see("keyboard")
check("after Add the keyboard goes on from the count", v.get("added", "") in ("BUTTON Add Tripod", "BUTTON Remove Tripod"), why("keyboard"))
check("after booking it is on what became of the request", v.get("sent", "").startswith("H1 Request #"), why("keyboard"))
check("nothing failed and no page had an error", not failed and went.get("problems") == [], (failed, went.get("problems"), p.stderr[-300:]))

passed = sum(results)
print(f"\n{passed}/{len(results)} page checks passed")
sys.exit(0 if passed == len(results) else 1)
