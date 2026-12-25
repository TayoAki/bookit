"""Photos and files kept in S3 (RELAY_MEDIA_BUCKET), against s3-standin.py: where they go,
what happens while S3 does not answer, and that nothing stays behind there. Started by
files-qa.sh. What does not depend on where files are is in files-test.py."""
import threading, time

exec(open("files-test.py").read().split("\nstaff = [a]")[0])
bucket, s3 = os.environ["RELAY_MEDIA_BUCKET"], os.environ["RELAY_S3_ENDPOINT"]
assert s3.startswith("http://127.0.0.1:")
staff = [a]
mode = lambda name="ok", **kw: requests.post(s3 + "/__mode", json={"mode": name, **kw})
said = lambda: requests.get(s3 + "/__log").json()
# What S3 has of this business, without the name of the bucket.
keys = lambda: {k.removeprefix(bucket + "/"): v for k, v in requests.get(s3 + "/__keys").json().items() if k.startswith(f"{bucket}/{space}/")}
trash = lambda: sql(f"select key from media_trash where key like '{space}/%' order by key").splitlines()
row = lambda id: json.loads(sql(f"select to_jsonb(m)-'small' from media m where id='{id}'") or "null")
gone = lambda id: row(id) is None


def worker(ok=True):
    """One round, with the hourly part of tidying up. Returns what it complained about."""
    sql("delete from heartbeat where id=4")
    env = {k: v for k, v in os.environ.items() if not k.startswith("RESEND")}
    p = subprocess.run(["node", "server/worker.mjs", "--once"], env={**env, "RELAY_RUNTIME": "1"}, capture_output=True, text=True, timeout=300)
    results.append((p.returncode == 0) == ok)
    if not results[-1]:
        print("FAIL the worker " + ("reported a problem" if ok else "should have reported a problem"), p.stderr[-800:])
    return p.stderr


mode()
space = get(a)["space"]
publish(run("preflight"))
settings()
mine = owner("order", c=owner("customer", name="Pat", email="pat" + email)["people"][0]["id"], start=day(10), end=day(12),
             lines=[{"id": item("Tripod")["id"], "qty": 1}])["orders"][-1]["id"]

# ------------------------------------------------------------------ Where files go
photo = added(a, "phone.jpg", purpose="item")["id"]
r = row(photo)
key_ = r["object_key"]
have = keys()
check("both sizes of a photo go to S3, under the business", key_.startswith(space + "/") and set(have) == {key_, key_ + "-s"} and all(v[1] == "image/jpeg" for v in have.values()), have)
check("the database keeps none of the bytes", r["src"] is None and sql(f"select small is null from media where id='{photo}'") == "t" and r["bytes"] == sum(v[0] for v in have.values()), r)
save("Tripod", photos=[{"id": photo, "alt": ""}])
full, small = see(guest, photo), see(guest, photo, True)
check("a visitor gets both from S3", full.ok and small.ok and [len(full.content), len(small.content)] == [have[key_][0], have[key_ + "-s"][0]], (full.status_code, small.status_code))
p = look(full.content)
check("upright, 1600 at most and without where it was taken", (p["width"], p["height"], p["told"]) == (1200, 1600, False) and p["corners"][0] == "blue" and max(look(small.content)[k] for k in ("width", "height")) == 800, p)
mode("down")
check("a phone's smaller one cannot be made while S3 is down, and that is not remembered", tiny(guest, photo).status_code == 503)
mode()
seen = len(said())
p, again = look(tiny(guest, photo).content), tiny(guest, photo)
check("then it is made from the small copy, once, and stored nowhere", max(p["width"], p["height"]) == 540 and p["corners"][0] == "blue" and again.ok and
      said()[seen:] == [["GET", f"{bucket}/{key_}-s"]] and set(keys()) == set(have), (p, said()[seen:]))
check("kept by the browser as before", full.headers["Cache-Control"] == public)
logo, paper = added(a, "logo.png")["id"], added(a, "paper.pdf", purpose="order", order=mine, kind="permit")["id"]
only = {row(logo)["object_key"], row(paper)["object_key"]}
check("a logo and a PDF have one size only", set(keys()) == {key_, key_ + "-s", *only} and see(a, paper, True).content == fixture("paper.pdf") and look(see(a, logo).content)["see"], keys())

# ------------------------------------------------------------------ S3 does not answer
rows, had = count(), set(keys())
for name in ("down", "cut", "nosmall"):
    mode(name)
    code, body = send(a, "phone.jpg", purpose="item")
    check(f"{name}: a photo is refused with a reason", code == 503 and body["error"] == "Relay could not save this file. Try again in a few minutes.", (code, body))
    if name != "nosmall":
        check(f"{name}: one that is there cannot be opened, and that is not remembered", see(guest, photo).status_code == 503 and see(guest, photo).headers["Cache-Control"] == "no-store")
mode()
check("no row is left of them", count() == rows)
check("what S3 did take is on the list to go", len(trash()) == 3 and set(keys()) - had == {k for k in trash() if k in keys()} and len(keys()) == len(had) + 1, (trash(), set(keys()) - had))
worker()
check("and the worker deletes it", trash() == [] and set(keys()) == had, (trash(), keys()))
check("the photos that are used stay", see(guest, photo).ok and see(a, paper).ok)

# ------------------------------------------------------------------ Refused after S3 has it
mode(hold=True)
answer = {}
sender = threading.Thread(target=lambda: answer.update(r=send(a, "phone.jpg", purpose="order", order=mine, kind="setup")))
began, seen = time.time(), len(said())
sender.start()
while len(said()) == seen and time.time() - began < 20:
    time.sleep(.05)
sql(f"insert into media(space,mime,src,purpose,bytes) select '{space}','image/png','\\x01','item',2000000000 from generate_series(1,11)")
mode(hold=False)
sender.join()
check("the plan filled up while a photo was on its way: refused", answer["r"][0] == 409 and "GB of your plan" in answer["r"][1]["error"], answer)
lost = trash()
check("S3 has it, and it is on the list", len(lost) == 1 and lost[0] in keys() and lost[0] + "-s" in keys() and count(f"and booking={mine}") == 1, (lost, keys()))
sql(f"delete from media where space='{space}' and src='\\x01'")
worker()
check("so that it goes", trash() == [] and set(keys()) == had, keys())

# ------------------------------------------------------------------ Sent twice, the second while the first is still on its way
mode(hold=True)
twice, seen = [], len(said())
name = dict(purpose="order", order=mine, kind="setup", id="".join(["0b5e55ed-0000-4000-8000-", format(int(time.time() * 1000) % 16**12, "012x")]))
senders = [threading.Thread(target=lambda: twice.append(send(a, "phone.jpg", **name))) for _ in range(2)]
for s in senders:
    s.start()
began = time.time()
while len(said()) < seen + 2 and time.time() - began < 20:
    time.sleep(.05)
mode(hold=False)
for s in senders:
    s.join()
check("a photo that arrives twice at once is there once", [v[0] for v in twice] == [200, 200] and twice[0][1] == twice[1][1] and count("and kind='setup'") == 1, twice)
check("and the second copy goes from S3", len(trash()) == 1 and len(keys()) == len(had) + 4, (trash(), keys()))
worker()
check("only that one", trash() == [] and see(a, twice[0][1]["id"]).ok and len(keys()) == len(had) + 2, keys())
change(a, "remove", twice[0][1]["id"])
worker()

# ------------------------------------------------------------------ Old photos move over
old = "data:image/jpeg;base64," + base64.b64encode(fixture("phone.jpg")).decode()
owner("product", name="Old", rate=100, stock=1, visible=True, photo=old)
mode("down")
worker(False)
check("while S3 is down an old photo stays where it is", item("Old")["photo"] == old and "photoStuck" not in item("Old") and count() == rows)
mode()
worker()
new = item("Old")["photos"]
check("later the worker moves it to S3", len(new) == 1 and row(new[0]["id"])["src"] is None and row(new[0]["id"])["object_key"] in keys() and see(guest, new[0]["id"]).ok, new)
had = set(keys())
check("with nothing left over from the first try", trash() == [] and len(had) == len({key_, key_ + "-s", *only}) + 2, (trash(), had))

# ------------------------------------------------------------------ Deleting
key2 = row(new[0]["id"])["object_key"]
sql(f"insert into media_trash(key) values('{key2}')")
worker()
check("a file a row still points to is never deleted", trash() == [] and see(a, new[0]["id"]).ok)
paper_ = row(paper)["object_key"]
change(a, "remove", paper)
check("a file that is removed goes on the list at once", trash() == [paper_] and gone(paper), trash())
mode("down")
worker(False)
check("and stays there while S3 is down", len(trash()) == 1 and trash()[0] in keys())
mode("missing")
worker()
check("one that S3 does not have counts as deleted", trash() == [])
mode()
cover = added(a, "phone.jpg", purpose="brand", kind="cover")["id"]
cover_ = row(cover)["object_key"]
check("the home screen photo has a small copy there too", {cover_, cover_ + "-s"} <= set(keys()) and max(look(see(a, cover, True).content)[k] for k in ("width", "height")) == 1200, keys())
sql(f"update media set added=now()-interval '49 hours' where id in ('{logo}','{cover}')")
worker()
check("a logo and a home screen photo nobody uses go from S3 too", gone(logo) and gone(cover) and row(photo) and trash() == [] and not {cover_, cover_ + "-s"} & set(keys()), keys())

# ------------------------------------------------------------------ Deleting the business
owner("status", id=mine, status="Canceled")
run("unpublish")
run("cancelPlan")
mode("cut")
began = time.time()
code, body = call(a, "delete", "/business", space=space, confirm=prefix, password=pw)
took = time.time() - began
left = trash()
check("a business is deleted while S3 is down, without a long wait", code == 200 and took < 15 and count() == 0, (code, body, took))
check("its files wait on the list", sorted(left) == sorted([key_, key2]) and set(left) <= set(keys()), left)
worker(False)
check("until S3 is back", trash() == left)
mode()
worker()
# Only the permit, which the stand-in said it did not have.
check("then nothing of it is left there", trash() == [] and set(keys()) == {paper_}, keys())
shutil.rmtree(folder)

print(f"\n{sum(results)}/{len(results)} checks of files in S3 passed")
sys.exit(0 if all(results) else 1)
