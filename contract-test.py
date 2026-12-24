"""The store's own contracts: saving, permissions, bad input, and what the PDFs print.

Runs with the core suite (verify.sh) and needs pdftotext (poppler-utils) to read the PDFs.
The editor itself is tested in a real browser by contract-editor.mjs, which
agreement-test.py runs.
"""
import base64, json, re, sys
from zoneinfo import ZoneInfo

exec(open("publishing.py").read().split("if __name__")[0])
results = []


def check(name, ok, detail=""):
    results.append(bool(ok))
    print(("PASS " if ok else "FAIL ") + name + ("" if ok else "  -> " + str(detail)[:400]))


def words(pdf):
    text = subprocess.run(["pdftotext", "-layout", "-", "-"], input=pdf, capture_output=True, check=True).stdout.decode()
    return " ".join(text.split())


def call(op, who=None, **kw):
    r = (who or a).post(url + "/contract", json={"op": op, "space": space, **kw})
    return r.status_code, r.json()


def printed(oid, kind="agreement", who=None):
    r = (who or a).get(f"{url}/contract?order={oid}&kind={kind}")
    return words(r.content) if r.ok and r.headers["Content-Type"] == "application/pdf" else f"HTTP {r.status_code} {r.text[:200]}"


def saved():
    return get(a, "/contract")["contracts"]


def text(v, *marks):
    return {"type": "text", "text": v, **({"marks": [{"type": m} for m in marks]} if marks else {})}


def para(*parts):
    return {"type": "paragraph", "content": [text(p) if isinstance(p, str) else p for p in parts]}


def field(name):
    return {"type": "field", "attrs": {"name": name}}


def doc(*content):
    return {"type": "doc", "content": list(content)}


def member(role):
    """Someone else, invited to this business with `role`."""
    s, who = new(), f"{role.lower()}-{prefix}@example.com"
    post(s, "signup", email=who, name=role, slug=f"{role.lower()}-{prefix}")
    post(s, "accept", key=key(who), password=pw)
    sql(f"insert into roles(space,who,kind) select '{space}', id, '{role}' from staff where email='{who}'")
    post(s, "switch", space=space)
    return s


starters = json.loads(subprocess.check_output(["node", "--no-warnings", "--input-type=module", "-e",
    "import {contractStarters} from './app/contract.js'; console.log(JSON.stringify(contractStarters))"], text=True))

publish(run("preflight"))
write(a, "settings", name="Lens & Light", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email,
      accounts="Optional", registration=True, terms="PLAIN STORE TERMS", **{"day" + str(i): True for i in range(7)})
product = get(a, "/api")["products"][0]["id"]


def booked(days, **kw):
    write(a, "order", c=-1, name="Renée O'Neil", email=f"renter{days}@example.com", phone="555 0177",
          lines=[{"id": product, "qty": 1}], start=str(start + datetime.timedelta(days=days)),
          end=str(start + datetime.timedelta(days=days + 1)), **kw)
    return get(a, "/api")["orders"][0]["id"]


firm, draft = booked(0), booked(3, draft=True)
long_date = f"{start:%B} {start.day}, {start.year}"

# ---------------------------------------------------------------- Saving
check("a new store has no contracts and its agreement prints the plain terms",
      saved() == [] and "PLAIN STORE TERMS" in printed(firm))
code, first = call("save", name="  Rental   contract ", uses=[], body=starters["rental"]["body"])
check("a ready-made contract saves, with a tidy name and a list of what is left to fill in",
      code == 200 and first["contract"]["name"] == "Rental contract" and first["notes"] == ["Still to fill in: [late fee], [number], [percentage]"], (code, first))
first = first["contract"]
check("a contract that is not in use does not print", "PLAIN STORE TERMS" in printed(firm))

body = doc({"type": "heading", "attrs": {"level": 1}, "content": [text("House rules")]},
           para("Agreed with ", field("customer_name"), " for ", field("total"), " starting ", field("pickup"),
                ", delivered to ", field("delivery_address"), "."),
           {"type": "orderedList", "attrs": {"start": 3}, "content": [
               {"type": "listItem", "content": [para(text("Keep it dry", "bold")), {"type": "orderedList", "content": [
                   {"type": "listItem", "content": [para("Even indoors")]}]}]}]},
           {"type": "table", "content": [{"type": "tableRow", "content": [
               {"type": "tableHeader", "attrs": {"colspan": 1, "rowspan": 1, "colwidth": None}, "content": [para("Late")]},
               {"type": "tableCell", "attrs": {"colspan": 1, "rowspan": 1, "colwidth": None}, "content": [para("USD 40 a day")]}]}]})
code, r = call("save", id=first["id"], rev=first["rev"], name="House contract", uses=["agreement", "nonsense"], body=body)
check("an edit saves as the next version, keeping only real uses",
      code == 200 and r["contract"]["rev"] == 2 and r["contract"]["uses"] == ["agreement"] and len(saved()) == 1, r)
house = r["contract"]
page = printed(firm)
check("the agreement prints the contract, filled in from the booking, instead of the plain terms",
      all(v in page for v in ["House rules", f"Agreed with Renée O'Neil for USD 20.00 starting {long_date}, delivered to ____________.",
                              "3. Keep it dry", "a. Even indoors", "Late USD 40 a day", "Customer signature", f"booking #{firm} · page 1 of 1"])
      and "PLAIN STORE TERMS" not in page, page)
check("the quote still prints the plain terms, because no contract is in use there",
      "PLAIN STORE TERMS" in printed(draft, "quote") and "House rules" not in printed(draft, "quote"))
code, waiver = call("save", name="Waiver", uses=["agreement", "quote"], body=starters["waiver"]["body"])
page = printed(firm)
check("two contracts in use print in order, and the quote prints only its own",
      0 < page.index("House rules") < page.index("Damage waiver") and "Damage waiver" in printed(draft, "quote")
      and "House rules" not in printed(draft, "quote"))
code, r = call("earlier", id=waiver["contract"]["id"], rev=1)
page = printed(firm)
check("moving one up changes the order it prints in",
      code == 200 and [c["name"] for c in r["contracts"]] == ["Waiver", "House contract"] and page.index("Damage waiver") < page.index("House rules"), r)
check("the workspace is told which documents use contracts", sorted(get(a, "/api")["workspace"]["contracts"]) == ["agreement", "quote"])
write(a, "settings", name="Lens & Light", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email,
      accounts="Optional", registration=True, terms="PLAIN STORE TERMS", **{"day" + str(i): True for i in range(7)})
check("saving other settings leaves the contracts alone", len(saved()) == 2)

# ---------------------------------------------------------------- Preview
before = saved()
unsaved = doc(para("Only a draft for ", field("customer_name"), " 日 [fill me in]"))
code, r = call("preview", kind="agreement", order=firm, body=unsaved)
page = words(base64.b64decode(r.get("pdf", "")))
check("a preview prints the unsaved text with a real booking and changes nothing",
      code == 200 and "Only a draft for Renée O'Neil ?" in page and "House rules" not in page and saved() == before, (r, page))
check("the preview says what is missing or cannot be printed",
      any("[fill me in]" in n for n in r["notes"]) and any("日" in n for n in r["notes"]), r["notes"])
code, r = call("preview", kind="quote", body=doc(para(field("customer_phone"), field("delivery_address"))))
page = words(base64.b64decode(r.get("pdf", "")))
check("a preview works without a booking, as a quote too",
      code == 200 and "Sample Customer" in page and "This quote is valid for 14 days" in page and any("Delivery address is empty" in n for n in r["notes"]), page)

# ---------------------------------------------------------------- Two people editing
check("saving or removing an old version is refused",
      call("save", id=house["id"], rev=1, name="Old", uses=[], body=body)[0] == 409
      and call("remove", id=house["id"], rev=1)[0] == 409 and call("remove", id="nope", rev=1)[0] == 409
      and call("save", id="nope", rev=1, name="x", uses=[], body=body)[0] == 409 and saved() == before)
with concurrent.futures.ThreadPoolExecutor(4) as pool:
    codes = sorted(c for c, _ in pool.map(lambda i: call("save", id=house["id"], rev=house["rev"], name=f"Race {i}", uses=["agreement"], body=body), range(4)))
check("of four saves at once, one wins", codes == [200, 409, 409, 409], codes)

# ---------------------------------------------------------------- Bad input
cell = lambda *c, **attrs: {"type": "tableCell", "attrs": attrs, "content": list(c)}
row = lambda *c: {"type": "tableRow", "content": list(c)}
deep = para("x")
for _ in range(60):
    deep = {"type": "bulletList", "content": [{"type": "listItem", "content": [deep]}]}
bad = {
    "nothing written": doc(para()),
    "not a document": para("x"),
    "no document": None,
    "an unknown block": doc({"type": "image", "attrs": {"src": "http://example.com/x.png"}}),
    "an unknown booking detail": doc(para(field("card_number"))),
    "a table in a table": doc({"type": "table", "content": [row(cell({"type": "table", "content": []}))]}),
    "a page break in a list": doc({"type": "bulletList", "content": [{"type": "listItem", "content": [{"type": "pageBreak"}]}]}),
    "too many columns": doc({"type": "table", "content": [row(*[cell(para("x")) for _ in range(13)])]}),
    "too deep": doc(deep),
    "too long": doc(para("x" * 100001)),
    "too many pages": doc(*[{"type": "heading", "attrs": {"level": 1}, "content": [text("x")]} for _ in range(4000)]),
}
wrong = {k: r for k, r in ((k, call("save", name="Bad", uses=["agreement"], body=v)) for k, v in bad.items())
         if r[0] != 400 or r[1]["error"].startswith("Operation failed")}
check("contracts Relay cannot print are refused with a reason", not wrong, wrong)
check("a contract needs a name of a sensible length",
      call("save", name=" ", uses=[], body=body)[0] == 400 and call("save", name="n" * 81, uses=[], body=body)[0] == 400)
raw = lambda data, **h: a.post(url + "/contract", data=data, headers={"Content-Type": "application/json", **h}).status_code
check("oversized, unreadable and cross-site requests are refused",
      raw('{"op":"' + "x" * 3000000 + '"}') == 413 and raw("{") == 400 and raw("null") == 400
      and raw(json.dumps({"op": "save", "space": space}), Origin="https://elsewhere.example") == 403)
code, r = call("save", name="<script>alert(1)</script>", uses=[],
               body=doc({"type": "paragraph", "attrs": {"textAlign": "center", "onclick": "x"},
                         "content": [{"type": "text", "text": "Hi", "marks": [{"type": "link", "attrs": {"href": "javascript:x"}}, {"type": "bold"}], "junk": 1}]}))
check("unknown formatting and attributes are dropped",
      code == 200 and r["contract"]["body"] == doc({"type": "paragraph", "attrs": {"textAlign": "center"}, "content": [text("Hi", "bold")]}), r)
extra = r["contract"]
for i in range(17):
    call("save", name=f"Filler {i}", uses=[], body=doc(para("x")))
check("a store can keep 20 contracts, not 21",
      len(saved()) == 20 and call("save", name="One more", uses=[], body=doc(para("x")))[0] == 409, len(saved()))
check("removing one makes room", call("remove", id=extra["id"], rev=1)[0] == 200 and len(saved()) == 19)

# ---------------------------------------------------------------- Printing for real bookings
sheet = lambda *c, **kw: words(base64.b64decode(call("preview", kind=kw.get("kind", "agreement"), order=firm, body=doc(*c))[1]["pdf"]))
person = lambda **kw: write(a, "customer", **kw)
who = next(p for p in get(a, "/api")["people"] if p["id"] == next(o for o in get(a, "/api")["orders"] if o["id"] == firm)["c"])
person(id=who["id"], name=who["name"], email=who["email"], country="United States", address="")
code, r = call("preview", kind="agreement", order=firm, body=doc(para("Lives at ", field("customer_address"))))
check("a customer with a country but no address gets a line to fill in, and the owner is told",
      "United States" not in words(base64.b64decode(r["pdf"])) and any("Customer address" in n for n in r["notes"]), r["notes"])
person(id=who["id"], name=who["name"], email=who["email"], country="United States", address="5 Main St")
check("with an address, both print", "Lives at 5 Main St, United States" in sheet(para("Lives at ", field("customer_address"))))
code, r = call("preview", kind="agreement", order=firm, body=doc(para("A\u2003late\u2009fee of 30\u202f% a\u00a0day\u200b\u2028now")))
check("spaces pasted from a word processor print as spaces",
      "A late fee of 30 % a day now" in words(base64.b64decode(r["pdf"])).replace("\u00a0", " ") and not any("“?”" in n for n in r["notes"]), r["notes"])
# The store's own day, which is not always the one of a server on UTC.
stamp = f"{datetime.datetime.now(ZoneInfo('America/New_York')):%b %-d, %Y}"
check("a quote printed for signing on paper names its date; a preview of the one sent does not",
      f"14 days from {stamp}" in printed(draft, "quote") and "from the date it was sent" in sheet(para("x"), kind="quote"))

# What a customer owes beside the rental is on the page, so that its lines add up to the total.
bill = lambda: re.findall(r"(Missing or broken: 1 × \S+|Security deposit kept|Total) USD ([\d.]+)", printed(firm))
plain = next(o for o in get(a, "/api")["orders"] if o["id"] == firm)
name, before = plain["lines"][0]["name"].split()[0], float(bill()[0][1])
sql(f"""update orders set record=record||'{{"missing":[{{"id":{plain["lines"][0]["id"]},"name":"{name}","unit":"","qty":1,"amount":2500}}],"kept":4000,"covered":1000}}' where space='{space}' and id={firm}""")
check("a contract lists missing pieces and a deposit that was kept",
      bill() == [(f"Missing or broken: 1 × {name}", "25.00"), ("Security deposit kept", "30.00"), ("Total", f"{before + 55:.2f}")], (bill(), before))
sql(f"update orders set record=record-'missing'-'kept'-'covered' where space='{space}' and id={firm}")

# ---------------------------------------------------------------- Contracts that share a document
for c in saved():
    if c["name"].startswith("Filler"):
        call("remove", id=c["id"], rev=c["rev"])
pages = lambda n: doc(*[x for i in range(n) for x in (para(f"Page {i}"), {"type": "pageBreak"})], para("End"))
code1, one = call("save", name="Long one", uses=["quote"], body=pages(30))
code2, two = call("save", name="Long two", uses=["quote"], body=pages(30))
code3, three = call("save", name="Long two", uses=[], body=pages(30))
check("contracts that are too long together are refused when saved, not when a customer signs",
      code1 == 200 and code2 == 400 and "Quotes would be too long" in two["error"] and code3 == 200 and printed(draft, "quote"), (code1, code2, two, code3))
code, r = call("save", id=three["contract"]["id"], rev=1, name="Long two", uses=["quote"], body=pages(30))
check("ticking one for use is checked the same way, and changes nothing", code == 400 and saved()[-1]["rev"] == 1, (code, r))

# ---------------------------------------------------------------- Plain documents beside the store's own contract
def issued(kind):
    write(a, "issue", id=firm, kind=kind)
    return get(a, "/api")["documents"][0]
own, invoice = issued("Contract"), issued("Invoice")
check("a plain contract beside the store's own has no terms of its own to sign; an invoice still has them",
      own.get("own") is True and own["terms"] == "" and invoice["terms"] == "PLAIN STORE TERMS" and "own" not in invoice, (own, invoice))
for c in [one["contract"], three["contract"]]:
    call("remove", id=c["id"], rev=c["rev"])

# ---------------------------------------------------------------- Who may do what
manager, clerk, stranger = member("Manager"), member("Clerk"), new()
other = member("Viewer")
sql(f"update sessions set space=(select space from roles r where r.who=sessions.who and r.kind='Owner') where who=(select id from staff where email='viewer-{prefix}@example.com')")
kept = saved()
check("a manager can read, preview and print, but not change",
      len(get(manager, "/contract")["contracts"]) == len(kept) > 0 and "House rules" in printed(firm, who=manager)
      and call("preview", manager, kind="agreement", body=unsaved)[0] == 200
      and call("save", manager, name="x", uses=[], body=body)[0] == 403
      and call("remove", manager, id=waiver["contract"]["id"], rev=1)[0] == 403)
check("a clerk and a signed-out visitor get nothing",
      clerk.get(url + "/contract").status_code == 403 and call("preview", clerk, body=unsaved)[0] == 403
      and stranger.get(url + "/contract").status_code == 401 and call("save", stranger, name="x", body=body)[0] == 401
      and clerk.get(f"{url}/contract?order={firm}").status_code == 403)
check("another business sees only its own, and cannot reach into this one",
      get(other, "/contract")["contracts"] == [] and call("save", other, name="x", uses=[], body=body)[0] == 409
      and other.get(f"{url}/contract?order={firm}").status_code == 404 and saved() == kept)
shop = guest.get(url + path).text
check("contracts stay out of the public store and out of the workspace's own page loads",
      "House rules" not in shop and "House rules" not in a.get(url + "/api").text and '"contracts"' not in shop)
check("changes are in the audit log", int(sql(f"select count(*) from audit where space='{space}' and action like 'Contract %'")) >= 20)

passed = sum(results)
print(f"\n{passed}/{len(results)} contract checks passed")
sys.exit(0 if passed == len(results) else 1)
