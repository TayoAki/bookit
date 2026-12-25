"""How a store looks, and the store on a phone's home screen, through the running app: the
theme and the letters an owner chooses, the small line above the headline, the photo of the home screen from the upload to a
visitor's phone, and the manifest and the icon a phone asks for. A store that is private,
closed or not there gives none of it away. Runs with the core suite (verify.sh). The same on a
store's own address is in domains-test.py, and photos in S3 are in files-s3-test.py."""
import re, uuid

exec(open("files-test.py").read().split("staff = [a]")[0].split("\n", 5)[-1])
staff = [a]
name = "Zoë & Söhne <b>\"Party\"</b> \\ Verleih"
write(a, "settings", name=name, open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email, accounts="Optional", registration=True, **{"day" + str(i): True for i in range(7)})
manifest, icon = "/store/manifest?shop=" + prefix, "/store/icon?shop=" + prefix + "&size="
status = lambda: {guest.get(url + p).status_code for p in (manifest, icon + "180", icon + "512&mask")}
design = lambda **kw: run("site", heading="Photos", accent="#5b2ad1", **kw)["config"]["draft"]
shown = lambda: get(guest, path)["settings"]["siteDesign"]


def live():
    write(a, "trialOrder", start=day(40), end=day(41))  # another item or setting clears the rehearsal
    publish(run("preflight"))


# ------------------------------------------------------------------ Before the store is open
check("a store that is still private has no manifest and no icon", status() == {404})
r = guest.get(url + manifest)
none = guest.get(url + "/store/manifest?shop=no-" + prefix)
check("and answers as one that is not there", (r.status_code, r.text, r.headers["Cache-Control"]) == (none.status_code, none.text, none.headers["Cache-Control"]) == (404, "", "no-store"), (r.text, none.text))
live()

# ------------------------------------------------------------------ A store that chose nothing of it
site = shown()
check("a store without a home screen photo has none", not site.get("cover") and not site.get("logo"), site)
v = guest.get(url + manifest)
kept = v.json()
check("the manifest has the name as it is, and the address of this store", v.headers["Content-Type"] == "application/manifest+json" and kept["name"] == name and
      kept["id"] == kept["start_url"] == "/store?shop=" + prefix and kept["scope"] == "/" and kept["display"] == "standalone", kept)
check("a short name for the space under an icon", kept["short_name"] == "Zoë & Söhne", kept["short_name"])
check("and the color of the page around it", kept["theme_color"] == kept["background_color"] == "#f5f4f8", kept)
page = guest.get(url + "/store?shop=" + prefix).text
head = lambda text, tag: next((v for v in re.findall(r"<(?:link|meta)[^>]*>", text) if tag in v), "")
check("the page names both, for an iPhone too", 'href="' + manifest + '"' in head(page, 'rel="manifest"') and "size=180" in head(page, 'rel="apple-touch-icon"') and
      'content="Zoë &amp; Söhne"' in head(page, "apple-mobile-web-app-title") and '"#f5f4f8"' in head(page, "theme-color"), re.findall(r"<(?:link|meta)[^>]*>", page))
check("it still fills a phone up to its edges", "viewport-fit=cover" in head(page, 'name="viewport"') and "width=device-width" in head(page, 'name="viewport"'), head(page, 'name="viewport"'))
check("nothing of the name is read as part of the page", "<b>" not in page.split("<script")[0] and "Söhne <b>" not in page)
got = {v["sizes"]: look(guest.get(url + v["src"]).content) for v in kept["icons"]}
check("its icons have the sizes it says", {k: f"{p['width']}x{p['height']}" for k, p in got.items()} == {k: k for k in got} and set(got) == {"192x192", "512x512"} and {p["format"] for p in got.values()} == {"png"}, got)
check("Android gets one that may be cut round", kept["icons"][-1]["purpose"] == "maskable" and kept["icons"][-1]["src"].endswith("&mask"))
r = guest.get(url + kept["icons"][0]["src"])
check("a browser may keep an icon that has its look in the address, and any other for an hour", (r.headers["Cache-Control"], guest.get(url + icon + "180").headers["Cache-Control"]) == (public, "public, max-age=3600"), dict(r.headers))
check("no other size", {guest.get(url + icon + v).status_code for v in ("", "0", "64", "4000", "180.5", "x")} == {404})
letter = guest.get(url + icon + "180").content
write(a, "settings", name="Ωmega", open=True, minimum=1, lead=0, amount=0, deliveryFee=0, tax=0, email=email, accounts="Optional", registration=True, **{"day" + str(i): True for i in range(7)})
sign = guest.get(url + icon + "180")
check("another name gives another letter, and one that cannot be drawn a sign", sign.ok and sign.content != letter and look(sign.content)["width"] == 180)
check("and there is a new address for it", get(guest, manifest)["icons"][0]["src"] != kept["icons"][0]["src"])

# ------------------------------------------------------------------ The theme and the letters
draft = design(theme="Party", font="Playful")
check("Party and Playful are kept in the draft", (draft["theme"], draft["font"]) == ("Party", "Playful"), draft)
check("and nobody sees them yet", shown().get("theme") != "Party" and get(guest, manifest)["theme_color"] == "#f5f4f8")
seen = get(a, path + "&preview")["settings"]["siteDesign"]
check("but the owner does in the preview", (seen["theme"], seen["font"]) == ("Party", "Playful"), seen)
live()
page = guest.get(url + "/store?shop=" + prefix).text
check("then the store has them, and a phone the color of the page", (shown()["theme"], shown()["font"]) == ("Party", "Playful") and get(guest, manifest)["theme_color"] == "#f9f7f2" and '"#f9f7f2"' in head(page, "theme-color"))
check("the letters of the headline come along with the page", "titan-one.woff2" in head(page, 'as="font"') and guest.get(url + "/titan-one.woff2").ok and guest.get(url + "/titan-one-ext.woff2").ok)
check("and for no store that did not choose them", (design(theme="Ink", font="Editorial")["font"], live(), "titan-one" in guest.get(url + "/store?shop=" + prefix).text.split("<body")[0])[::2] == ("Editorial", False))
draft = design(theme="x shelf\" onclick", font="Comic", layout="Grid")
check("no other name gets into the page", (draft["theme"], draft["font"]) == ("Studio", "Modern"), draft)

# ------------------------------------------------------------------ The small line above the headline
line = "Zelte · Köln <i>&"
check("the small line above the headline is kept in the draft, and nobody sees it yet", design(eyebrow=line)["eyebrow"] == line and not shown().get("eyebrow"), shown())
check("the preview has it", get(a, path + "&preview")["settings"]["siteDesign"]["eyebrow"] == line)
live()
check("once it is live every visitor reads it", shown()["eyebrow"] == line, shown())
code, body = call(a, "site", "/business", space=space, heading="Photos", accent="#5b2ad1", eyebrow="x" * 41)
check("one of more than 40 characters is refused, and says why", code == 400 and "40 characters" in body["error"] and shown()["eyebrow"] == line, (code, body))
check("one of 40 is not", design(eyebrow="x" * 40)["eyebrow"] == "x" * 40)
check("a store may have none", design(eyebrow=" ")["eyebrow"] == "" and (live(), shown().get("eyebrow"))[1] == "", shown())

# ------------------------------------------------------------------ The photo of the home screen
lawn = added(a, "lawn.jpg", purpose="brand", kind="cover")["id"]
wide, small = see(a, lawn), see(a, lawn, True)
check("even a photo of nothing but grass is small enough for a computer and for a phone", len(wide.content) <= 300_000 and len(small.content) <= 120_000 and tiny(a, lawn).content == small.content, (len(wide.content), len(small.content)))
p, q = look(wide.content), look(small.content)
check("it is not cut, and has forgotten where it was taken", p["width"] / p["height"] == 1.5 and q["width"] >= 540 and not p["told"] and not q["told"] and b"Apple" not in wide.content + small.content, (p, q))
home = added(a, "phone.jpg", purpose="brand", kind="cover")["id"]
p, q = look(see(a, home).content), look(see(a, home, True).content)
check("a plain one is as large as the screens are, and upright", (p["height"], q["height"]) == (1800, 1200) and p["corners"] == q["corners"] == ["blue", "red", "white", "green"], (p, q))
check("one that is small already is not made larger", look(see(a, added(a, "small.png", purpose="brand", kind="cover")["id"]).content)["width"] == 120)
check("it is no page, no PDF and not over 10 MB", [send(a, n, purpose="brand", kind="cover")[0] for n in ("page.jpg", "paper.pdf", "half.jpg", "over.jpg")] == [400, 400, 400, 413])
logo = added(a, "logo.png")["id"]
for what, kw in [("a logo cannot be the home screen photo, for a phone would get all of it", dict(cover=logo)), ("nor the photo the logo", dict(logo=home)),
                 ("nor something that is not there", dict(cover=str(uuid.uuid4()))), ("nor no id at all", dict(cover="' or 1=1"))]:
    code, body = call(a, "site", "/business", space=space, heading="Photos", accent="#5b2ad1", **kw)
    check(what, code == 400 and "Invalid image" in body["error"], (code, body))
check("saved, it is in the draft and only the owner sees it", design(cover=home, theme="Party")["cover"] == home and sees(guest, home) == 404 and see(a, home).headers["Cache-Control"] == private)
check("the preview has it", get(a, path + "&preview")["settings"]["siteDesign"]["cover"] == home and not shown().get("cover"))
live()
check("once it is live every visitor does", shown()["cover"] == home and see(guest, home, True).headers["Cache-Control"] == public and sees(guest, lawn) == 404)
for role in ("Manager", "Clerk", "Crew", "Viewer"):
    sql(f"update roles set kind='{role}' where space='{space}'")
    code, body = send(a, "small.png", purpose="brand", kind="cover")
    check(f"a {role} cannot add one, nor save the design", code == 403 and call(a, "site", "/business", space=space, accent="#5b2ad1", cover="")[0] == 403, (code, body))
sql(f"update roles set kind='Owner' where space='{space}'")
check("removed, it is gone from the draft and stays on the store until that is published", design(cover="", theme="Party")["cover"] == "" and shown()["cover"] == home and sees(guest, home) == 200)
live()
check("and then from the store too", not shown().get("cover") and sees(guest, home) == 404)

# ------------------------------------------------------------------ The owner's own icon
dot = lambda data: subprocess.run(["node", "-e", "require('sharp')(require('fs').readFileSync(0)).raw().toBuffer({ resolveWithObject: true }).then(({ data: d, info: i }) => { const at = (x, y) => [...d.subarray((y * i.width + x) * i.channels, (y * i.width + x) * i.channels + 3)].join(); console.log(at(0, 0) + ' ' + at(i.width >> 1, i.height >> 1)); })"],
                                  input=data, capture_output=True, check=True).stdout.decode().split()
design(theme="Party", logo=logo)
live()
r = guest.get(url + icon + "192")
check("a logo without a background stands on the color of the store", dot(r.content)[0] == "249,247,242" and r.content != letter, dot(r.content))
square = added(a, "square.png")["id"]
design(theme="Party", logo=logo, icon=square)
live()
check("the icon goes before the logo, and one that is square fills it to the edges", dot(guest.get(url + icon + "192").content) == ["0,255,0"] * 2)
sql(f"update media set mime='image/x-broken',src='x' where id='{square}'")
sql(f"update media set src='x' where id='{logo}'")
sql(f"update spaces set data=jsonb_set(core_load(id,data),'{{settings,name}}','\"Quick\"') where id='{space}'")
r = guest.get(url + icon + "192")
check("pictures that cannot be read leave the letter", r.ok and dot(r.content)[0] == "91,42,209", (r.status_code, dot(r.content)))

# ------------------------------------------------------------------ Closed again
for what, off, on in [("suspended", "suspended=true", "suspended=false"), ("lapsed", "state='canceled'", "state='active'"), ("offline", "config=jsonb_set(config,'{published}','false')", "config=jsonb_set(config,'{published}','true')")]:
    sql(f"update spaces set {off} where id='{space}'")
    text = guest.get(url + "/store?shop=" + prefix).text
    check(f"a store that is {what} gives nothing away", status() == {404} and "/store/manifest" not in text and "/store/icon" not in text, status())
    sql(f"update spaces set {on} where id='{space}'")
check("and is there again when it is back", status() == {200})
run("unpublish")
shutil.rmtree(folder)

print(f"\n{sum(results)}/{len(results)} checks of the look and the home screen passed")
assert all(results)
