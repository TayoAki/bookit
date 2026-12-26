// The part of pages-walk.mjs about typing, saving, signing in, finding and importing. It gets
// that file's helpers and leaves what was there after every step, as the rest does.
import { execFileSync } from "node:child_process";
export default async function desk(tools) {
  const { step, page, context, dialog, open, press, load, save } = tools,
    { people, orders, staff, password, me } = tools,
    asked = [],
    // What the next questions of the browser are answered with.
    answer = async (yes, work) => {
      const on = (v) => {
        asked.push(v.message());
        return yes ? v.accept() : v.dismiss();
      };
      page.on("dialog", on);
      await work();
      await page.waitForTimeout(400);
      page.off("dialog", on);
      return page.locator("dialog[open]").count();
    },
    button = (name, exact) =>
      page.locator("main").getByRole("button", { name, exact }).first(),
    choose = async (name) => {
      await dialog.getByRole("combobox", { name: "Customer" }).fill(name);
      await page.keyboard.press("Enter");
    },
    alerts = () => dialog.getByRole("alert").allInnerTexts(),
    escape = () => page.keyboard.press("Escape"),
    // A bundle, a collection and the rest: their page, and the form of a new one.
    fresh = async (tab, one) => {
      await open(["Coupons", "Automations"].includes(tab) ? tab : "Inventory");
      if (page.url().endsWith("Inventory")) await button(tab, true).click();
      await button("New " + one).click();
      await dialog.locator("[name=name]").waitFor();
    },
    somebody = () => save({ op: "customer", name: "Somebody else" }),
    // The next save goes through, or not, and its answer never comes.
    lose = async (arrives) => {
      let once = true;
      await page.unroute("**/api");
      await page.route("**/api", async (route) => {
        if (route.request().method() !== "POST" || !once)
          return route.continue();
        once = false;
        if (arrives) await route.fetch();
        await route.abort();
      });
    };

  await step("typed", async () => {
    await open("Orders");
    await button("New order").click();
    await dialog.getByLabel("Notes").waitFor();
    // Nothing typed: nothing to ask about, and Back stays on the page.
    const free = await answer(false, () => page.goBack()),
      where = page.url().split("/").pop(),
      none = asked.length;
    await button("New order").click();
    await dialog.getByLabel("Notes").fill("Chairs near the lake");
    const kept = [
      await answer(false, escape),
      await answer(false, () => page.mouse.click(5, 450)),
      await answer(false, () => page.goBack()),
      await answer(false, () => press("Close")),
    ];
    await page.reload();
    await dialog.getByLabel("Notes").waitFor();
    const again = [
      await dialog.getByLabel("Notes").inputValue(),
      await dialog.getByRole("status").first().innerText(),
    ];
    const left = await answer(true, () => page.goBack()),
      now = page.url().split("/").pop();
    await page.reload();
    await button("New order").waitFor();
    return {
      free,
      where,
      none,
      kept,
      asked: asked.splice(0),
      again,
      left,
      now,
      gone: await page.locator("dialog[open]").count(),
    };
  });

  await step("line", async () => {
    await open("Orders");
    await button("New order").click();
    await dialog.getByLabel("Notes").waitFor();
    await dialog.locator("details").evaluateAll((all) => {
      for (const v of all) v.open = true;
    });
    await dialog.getByRole("button", { name: "+ Charge" }).click();
    await dialog.getByLabel("Charge title").fill("Stairs");
    await dialog.getByLabel(/^Unit amount/).fill("12.50");
    await dialog.getByRole("button", { name: "+ Section" }).click();
    const lines = [
      await dialog.getByLabel("Charge title").inputValue(),
      await dialog.getByLabel(/^Unit amount/).inputValue(),
      await dialog.getByLabel("Section title").count(),
      await dialog.innerText(),
    ];
    await answer(true, escape);
    asked.splice(0);
    return lines;
  });

  await step("meanwhile", async () => {
    // Something else was saved: this goes through by itself.
    await fresh("Coupons", "coupon");
    await dialog.locator("[name=name]").fill("LAKE");
    await dialog.locator("[name=value]").fill("5");
    await somebody();
    await press("Save coupon");
    await dialog.waitFor({ state: "detached" });
    // The same item was changed: it asks, keeps both, and goes through the second time.
    const item = (await load()).products[0];
    await open("Inventory");
    await button(item.name).click();
    await dialog.locator("[name=name]").fill("Oak chair");
    await dialog.locator("[name=stock]").fill("21");
    await save({ ...item, op: "product", stock: 30, barcode: "X1" });
    await press("Save item");
    await dialog.getByText("Somebody else changed").waitFor();
    const told = await alerts(),
      form = await Promise.all(
        ["name", "stock", "barcode"].map((k) =>
          dialog.locator(`[name=${k}]`).inputValue(),
        ),
      );
    await press("Save item");
    await dialog.waitFor({ state: "detached" });
    const { name, stock, barcode } = (await load()).products.find(
      (p) => p.id === item.id,
    );
    await save({ ...item, op: "product" });
    return {
      coupon: (await load()).coupons.map((v) => v.name),
      told,
      form,
      saved: [name, stock, barcode],
    };
  });

  await step("refresh", async () => {
    const seen = {};
    for (const [tab, one] of [
      ["Downtime", "downtime"],
      ["Coupons", "coupon"],
      ["Bundles", "bundle"],
      ["Collections", "collection"],
      ["Automations", "automation"],
    ]) {
      await fresh(tab, one);
      await dialog.locator("[name=name]").fill("Half typed");
      for (const box of await dialog.locator("[name=value]").all())
        await box.fill("5");
      for (const box of await dialog.getByLabel("Task", { exact: true }).all())
        await box.fill("Call");
      if (["Bundles", "Collections"].includes(tab))
        await dialog.getByRole("checkbox", { name: /chair/i }).first().check();
      await lose(false);
      await press("Save " + one);
      await somebody();
      await press("Refresh");
      await dialog
        .getByRole("button", { name: "Refresh" })
        .waitFor({ state: "detached" });
      seen[tab] = await dialog.locator("[name=name]").inputValue();
      await answer(true, escape);
    }
    await page.unroute("**/api");
    return seen;
  });

  await step("lost", async () => {
    // Saved, but the answer never came. Pressing again makes no second one.
    const said = [];
    await fresh("Coupons", "coupon");
    await dialog.locator("[name=name]").fill("ONCE");
    await dialog.locator("[name=value]").fill("5");
    await lose(true);
    await press("Save coupon");
    await dialog.getByText("Connection interrupted").waitFor();
    await press("Save coupon");
    await dialog.waitFor({ state: "detached" });
    said.push(await page.locator(".toast").innerText());
    const before = (await load()).orders.length;
    await open("Orders");
    await button("New order").click();
    await choose("Ann");
    await press("Add Chair");
    await lose(true);
    await press("Reserve order");
    await dialog.getByText("Connection interrupted").waitFor();
    await press("Refresh");
    await dialog.waitFor({ state: "detached" });
    said.push(await page.locator(".toast").innerText());
    // The same with a reload of the page, which brings back what was not saved.
    await button("New order").click();
    await choose("Ann");
    await press("Add Chair");
    await press("Add Chair");
    await lose(true);
    await press("Reserve order");
    await dialog.getByText("Connection interrupted").waitFor();
    await page.reload();
    await page.locator(".toast").waitFor();
    said.push(await page.locator(".toast").innerText());
    const over = await page.locator("dialog[open]").count();
    await page.unroute("**/api");
    const d = await load();
    return {
      said,
      coupons: d.coupons.filter((v) => v.name === "ONCE").length,
      orders: d.orders.length - before,
      ids: d.orders.slice(0, 2).map((o) => o.id),
      over,
    };
  });

  await step("signed", async () => {
    await open("Orders");
    await button("New order").click();
    await choose("Dev");
    await press("Add Chair");
    await dialog.getByLabel("Notes").fill("Typed before");
    await context.clearCookies();
    await press("Save draft");
    await dialog.getByText("You have been signed out").waitFor();
    const over = await page.locator("dialog[open]").count();
    await dialog.getByLabel("Email address").fill(me);
    await dialog.getByLabel("Password").fill(password);
    await press("Sign in");
    await dialog.getByLabel("Notes").waitFor();
    const note = await dialog.getByLabel("Notes").inputValue();
    await press("Save draft");
    await dialog.waitFor({ state: "detached" });
    // Nothing is open: the sign-in page says why it is there, and it goes on where it was.
    await context.clearCookies();
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    const why = page.getByText("You have been signed out");
    await why.waitFor();
    await page.getByLabel("Email address").fill(me);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await page.getByRole("heading", { name: "Orders", level: 1 }).waitFor();
    return { over, note, saved: (await load()).orders[0].note };
  });

  // Somebody new, on a phone and then on a computer: from the first page to their own business.
  await step("entry", async () => {
    const at = tools.url,
      fields = (p) =>
        p
          .locator("main label:visible")
          .evaluateAll((all) => all.map((v) => v.innerText.split("\n")[0])),
      over = (p) =>
        p.evaluate(() => document.documentElement.scrollWidth - innerWidth),
      heading = (p, name) => p.getByRole("heading", { name, level: 1 }),
      browser = context.browser(),
      small = await browser.newContext({
        viewport: { width: 320, height: 568 },
        isMobile: true,
        hasTouch: true,
      }),
      p = await small.newPage(),
      v = {},
      who = `entry-${Date.now()}@example.com`,
      photos = [];
    p.on("request", (r) => r.url().includes("/rent/") && photos.push(r.url()));
    await p.goto(at);
    await heading(p, "Sign in").waitFor();
    v.login = await fields(p);
    v.over = [await over(p)];
    await p.getByRole("link", { name: "Start free trial" }).click();
    await heading(p, "Start your free 30-day trial").waitFor();
    v.signup = await fields(p);
    // Back in the browser goes back between the two, and the address of the second is its own.
    await p.goBack();
    await heading(p, "Sign in").waitFor();
    await p.goForward();
    await p.reload();
    await heading(p, "Start your free 30-day trial").waitFor();
    v.over.push(await over(p));
    v.low = await p
      .locator("main :is(a, button, input):visible")
      .evaluateAll((all) =>
        all
          .filter((e) => e.getBoundingClientRect().height < 40)
          .map((e) => e.outerHTML.slice(0, 80)),
      );
    await p.getByLabel("Email address").fill(who);
    await p.getByLabel("Password").fill("typed-on-a-phone");
    await p.getByRole("button", { name: "Show" }).click();
    v.shown = await p.getByLabel("Password").getAttribute("type");
    await p.getByLabel("Company name").fill("Lake & Lawn Rentals");
    v.address = await p.getByText("will end in").innerText();
    await p.getByRole("button", { name: "Change", exact: true }).click();
    v.own = await p.getByLabel("Store address").inputValue();
    const typed = "lake-" + Date.now();
    await p.getByLabel("Store address").fill(typed);
    await p.getByRole("button", { name: "Start free trial" }).click();
    await heading(p, "Check your email").waitFor();
    // Back in the form it has what was typed, but for the password.
    await p.getByRole("button", { name: /^Change the email/ }).click();
    v.kept = [
      (await p.getByLabel("Email address").inputValue()) === who,
      await p.getByLabel("Company name").inputValue(),
      (await p.getByLabel("Store address").inputValue()) === typed,
      await p.getByLabel("Password").inputValue(),
    ];
    await p.getByLabel("Password").fill("typed-on-a-phone");
    await p.getByRole("button", { name: "Start free trial" }).click();
    await heading(p, "Check your email").waitFor();
    await p.waitForFunction(() => document.activeElement.matches("h1"));
    v.read = await p.evaluate(() => document.activeElement.innerText);
    v.over.push(await over(p));
    v.phone = photos.length;
    const wide = await browser.newContext({
        viewport: { width: 1360, height: 900 },
      }),
      q = await wide.newPage(),
      key = execFileSync(
        "psql",
        [
          "-XAtc",
          `select substring(body from '#key=([0-9a-f]+)') from jobs where recipient='${who}' order by due desc limit 1`,
        ],
        { encoding: "utf8" },
      ).trim();
    // An old link, and then the new one in the same tab.
    await q.goto(at + "/#key=" + "0".repeat(64));
    await heading(q, "This link does not work any more").waitFor();
    await q.goto(at + "/#key=" + key);
    await heading(q, "Open Lake & Lawn Rentals").waitFor();
    v.link = await fields(q);
    // Where they started, the link asks for nothing more.
    await p.goto(at + "/#key=" + key);
    await heading(p, "Welcome to Relay").waitFor();
    v.same = await fields(p);
    v.over.push(await over(p));
    await small.close();
    await q.waitForLoadState("networkidle");
    v.photos = await q
      .locator(".entryRents img")
      .evaluateAll((all) => all.filter((i) => i.naturalWidth > 0).length);
    v.over.push(await over(q));
    await q.getByLabel("Password").fill("typed-on-a-computer");
    await q.getByRole("button", { name: "Open my business" }).click();
    await q.waitForURL(/console#Setup/);
    await wide.clearCookies();
    await q.goto(at + "/#key=" + key);
    await heading(q, "This link does not work any more").waitFor();
    await q
      .locator(".entryForm")
      .getByRole("link", { name: "Sign in" })
      .click();
    await q.getByLabel("Email address").fill(who);
    await q.getByLabel("Password").fill("typed-on-a-phone");
    await q.getByRole("button", { name: "Sign in" }).click();
    v.wrong = await q.locator("main [role=alert]").innerText();
    await q.getByLabel("Password").fill("typed-on-a-computer");
    await q.getByRole("button", { name: "Sign in" }).click();
    await q.locator("main.entry").waitFor({ state: "detached" });
    v.menu = await q
      .getByRole("navigation")
      .first()
      .getByText("Inventory")
      .count();
    // Signing out where Relay cannot send emails: the page says so before anything is typed.
    await q.route("**/team", async (route) => {
      const r = await route.fetch();
      await route.fulfill({ response: r, json: { signups: false } });
    });
    await q.getByRole("button", { name: "Sign out" }).first().click();
    await q.getByRole("link", { name: "Start free trial" }).click();
    await q.getByText("New accounts are not open here yet").waitFor();
    v.closed = await q
      .getByRole("button", { name: "Start free trial" })
      .isDisabled();
    await wide.close();
    return v;
  });

  await step("find", async () => {
    const d = await load(),
      ann = d.people.find((p) => p.id === people.ann);
    await save({ ...ann, op: "customer", phone: "(813) 555-0142" });
    await open("Orders");
    // All that the search finds stands on one page.
    await page.getByLabel("Rows on a page").selectOption("100");
    const rows = () =>
        page
          .locator("main tbody tr")
          .evaluateAll((all) => all.map((r) => r.innerText.split(/\s/)[0])),
      ask = async (q) => {
        await page.getByRole("searchbox", { name: "Search orders" }).fill(q);
        return (await rows()).includes("#" + orders.open)
          ? (await rows()).length
          : 0;
      },
      found = {
        number: await ask("#" + orders.open),
        phone: await ask("8135550142"),
        spaced: await ask("+1 813 555 0142"),
        street: await ask("12 oak st"),
        zip: await ask("33602"),
        email: await ask(ann.email),
        nobody: await ask("9995550142"),
      };
    await ask("");
    await page.getByLabel("Rows on a page").selectOption("8");
    await page.getByLabel("Status").selectOption("Upcoming");
    const days = await page
      .locator("main tbody tr td:nth-child(2)")
      .evaluateAll((all) => all.map((e) => e.firstChild.data));
    await page.getByLabel("Status").selectOption("");
    await button("Date range").click();
    const labels = await page
      .locator("main .dates label")
      .evaluateAll((all) => all.map((e) => e.innerText.trim()));
    await escape();
    // From the keyboard, wherever somebody is: the field in the head, its list, and Enter.
    await page.keyboard.press("Control+k");
    const field = page.getByRole("combobox", { name: /^Search orders/ }),
      there = await field.evaluate((e) => e === document.activeElement);
    await page.keyboard.type("#" + orders.open);
    await page.getByRole("option").first().waitFor();
    const quick = await page.getByRole("option").locator("b").allInnerTexts(),
      // `kind` is a heading that only this search has.
      groups = async (q, kind) => {
        await field.fill(q);
        await page
          .locator(".found h3", { hasText: kind })
          .waitFor({ timeout: 5000 });
        return page.locator(".found h3").allInnerTexts();
      },
      person = await groups(ann.name, "Customers"),
      thing = await groups("Chair", "Inventory");
    await field.fill("#" + orders.open);
    await page.getByRole("option").first().waitFor();
    await page.keyboard.press("Enter");
    // The page of the order, whatever the store calls one.
    await page
      .getByRole("heading", { name: new RegExp(`#${orders.open}$`), level: 1 })
      .waitFor();
    await answer(true, escape);
    return {
      found,
      days,
      labels,
      quick: quick.map((t) => t.split(/\s/)[0]),
      there,
      person,
      thing,
    };
  });

  await step("pick", async () => {
    await save({ op: "customer", name: "Ann", email: "other@example.com" });
    await open("Orders");
    await button("New order").click();
    const box = dialog.getByRole("combobox", { name: "Customer" }),
      list = dialog.getByRole("listbox", { name: "Customer" });
    const focused = await box.evaluate((e) => e === document.activeElement);
    await page.keyboard.type("ann");
    const shown = await list.getByRole("option").allInnerTexts();
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("Enter");
    const chosen = await box.inputValue();
    // Escape closes the list and not the form.
    await page.keyboard.press("ArrowDown");
    const still = await answer(false, escape);
    await box.fill("Zed Nobody");
    await press("Save draft");
    const refused = await box.evaluate((e) => e.validationMessage);
    // The list is there again, and has only a new customer.
    await box.press("Enter");
    await box.press("Enter");
    const name = await dialog.getByLabel("Full name").inputValue();
    await answer(true, escape);
    return { focused, shown, chosen, still, refused, name };
  });

  await step("lists", async () => {
    const file = dialog.locator("input[type=file]"),
      give = async (name, text, kind = "utf8") => {
        await file.setInputFiles({
          name,
          mimeType: "text/csv",
          buffer: Buffer.from(text, kind),
        });
        await page.waitForTimeout(200);
      };
    await open("Customers");
    await button("Import CSV").click();
    // Excel on Windows writes one byte for an accent.
    await give(
      "list.csv",
      "Name,Email,Phone,Tags\nJos\xe9 N\xfa\xf1ez,,,\n",
      "latin1",
    );
    const accents = await dialog.locator("tbody td").first().innerText(),
      warned = await dialog.getByRole("status").allInnerTexts();
    await give("list.csv", "Name,Email,Phone,Tags\nJos\uFFFD,,,\n");
    const lost = await alerts(),
      none = await dialog.locator("tbody tr").count();
    await press("Close");
    await open("Inventory");
    await button("Import CSV").click();
    await give("items.csv", "Name,Category,Stock,Rate\nBench,Seats,4,2.50\n");
    const missing = await alerts();
    // Choosing it again under the same name only counts when the field was emptied.
    const [chooser] = await Promise.all([
        page.waitForEvent("filechooser"),
        file.click(),
      ]),
      emptied = await file.inputValue();
    await chooser.setFiles({
      name: "items.csv",
      mimeType: "text/csv",
      buffer: Buffer.from(
        "Name,Category,Stock,Rate,Barcode\nBench,Seats,4,2.50,\n",
      ),
    });
    await dialog
      .getByRole("heading", { name: "1 record in items.csv" })
      .waitFor();
    const after = await alerts();
    await press("Import records");
    await dialog.waitFor({ state: "detached" });
    return {
      accents,
      warned,
      lost,
      none,
      missing,
      emptied,
      after,
      bench: (await load()).products.find((p) => p.name === "Bench")?.rate,
    };
  });

  // After "lists", which brought the Bench, under Seats.
  await step("headings", async () => {
    const before = await load(),
      item = before.products.find((p) => p.name === "Chair"),
      field = (name) => dialog.locator(`[name=${name}]`),
      list = page.locator(".headings"),
      names = () => list.locator("li b").allInnerTexts(),
      group = page.getByRole("checkbox", { name: "Group items by category" }),
      move = (name) => list.getByRole("button", { name, exact: true }),
      settings = async () => {
        await open("Settings");
        await page
          .locator("main summary")
          .filter({ hasText: "Storefront and checkout" })
          .click();
      },
      keep = async () => {
        await page.getByRole("button", { name: "Save settings" }).click();
        await page.getByText("Settings saved").waitFor();
        return (await load()).settings.sections;
      },
      edit = async () => {
        await open("Inventory");
        await button(item.name, true).click();
        await field("brief").waitFor();
      };
    await edit();
    const empty = await field("category").inputValue(),
      choices = await dialog
        .locator("#categories option")
        .evaluateAll((all) => all.map((o) => o.value));
    await field("category").fill("equipment");
    const told = await dialog
      .getByRole("status")
      .filter({ hasText: "heading" })
      .allInnerTexts();
    await field("category").fill("Chairs");
    await field("brief").fill("a".repeat(90));
    const most = (await field("brief").inputValue()).length;
    await field("brief").fill("Holds 300 lb");
    await press("Save item");
    await dialog.waitFor({ state: "detached" });
    const saved = (await load()).products.find((p) => p.id === item.id);
    await settings();
    const first = await names();
    // With the keyboard. A button that has nowhere left to go hands over to the other one.
    await move("Move Chairs down").focus();
    await page.keyboard.press("Enter");
    await page.waitForFunction(() =>
      document.activeElement.ariaLabel?.endsWith(" up"),
    );
    const at = await page.evaluate(() => document.activeElement.ariaLabel),
      heard = await page.locator(".headings + [role=status]").innerText(),
      second = await names(),
      kept = await keep();
    await page.reload();
    await settings();
    const third = await names();
    await group.uncheck();
    const off = [await list.count(), (await keep()).hide];
    await save({ op: "product", ...item });
    await save({
      op: "settings",
      only: true,
      sections: JSON.stringify({ hide: false, order: [] }),
    });
    return {
      ...{ empty, choices, told, most, first, at, heard, second, kept, third },
      ...{ off, saved: [saved.category, saved.brief] },
    };
  });

  await step("sections", async () => {
    // A section says in its row what is set in it, and stays open once that was saved.
    await open("Settings");
    const jobs = page
        .locator("main details")
        .filter({ hasText: "Jobs per day" })
        .last(),
      now = () => jobs.locator("summary small").innerText(),
      keep = async (n) => {
        await jobs.getByLabel("Most jobs a day").fill(n);
        await page.getByRole("button", { name: "Save settings" }).click();
        await page.getByText("Settings saved").waitFor();
      };
    const before = await now(),
      closed = !(await jobs.evaluate((e) => e.open));
    await jobs.locator("summary").first().click();
    await keep("8");
    const after = await now(),
      stays = await jobs.evaluate((e) => e.open);
    await page.getByText("Settings saved").waitFor({ state: "detached" });
    await keep("");
    return { before, closed, after, stays, again: await now() };
  });

  await step("staff", async () => {
    await open("Settings");
    await page.getByRole("button", { name: "Workspace and staff" }).click();
    const row = dialog.locator("article", { hasText: staff });
    await row.waitFor();
    asked.length = 0;
    await answer(false, () =>
      row.getByRole("combobox").first().selectOption("Viewer"),
    );
    const role = await row.getByRole("combobox").first().inputValue();
    await answer(false, () =>
      row.getByRole("button", { name: "Remove" }).click(),
    );
    const kept = await row.count();
    await answer(true, () =>
      row.getByRole("button", { name: "Remove" }).click(),
    );
    await row.waitFor({ state: "detached" });
    return { asked: asked.splice(0), role, kept, gone: await row.count() };
  });
}
