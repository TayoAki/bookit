// The part of pages-walk.mjs about the crew's app, the dispatch board and what every page of the
// staff has in common: what an answer that does not come looks like, and what a long name does.
// It gets that file's helpers and leaves what was there after every step, as the rest does.
export default async function field(tools) {
  const { step, start, page, dialog, open, blank, load } = tools,
    { url, cookies, crew, people } = tools,
    phone = {
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      extraHTTPHeaders: { Origin: url },
    },
    // How far the page or the open dialog goes over the edge.
    wide = (on) =>
      on.evaluate(() => {
        const at =
          document.querySelector("dialog[open]") || document.documentElement;
        return at.scrollWidth - at.clientWidth;
      }),
    // What a route answers, changed on its way to the page.
    changed = (on, path, change) =>
      on.route(url + path, async (route) => {
        const response = await route.fetch(),
          d = await response.json().catch(() => null);
        if (!d) return route.fulfill({ response });
        change(d);
        await route.fulfill({ response, json: d });
      }),
    ahead = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10),
    chair = async () =>
      (await load()).products.find((p) => p.name === "Chair").id,
    // Saves, and stops this step where the store says no.
    must = async (change) => {
      const { workspace, rev } = await load(),
        answer = await page.context().request.post(url + "/api", {
          data: { workspace: workspace.space, rev, ...change },
        });
      if (!answer.ok()) throw Error(change.op + ": " + (await answer.text()));
    },
    book = async (more) => {
      await must({
        op: "order",
        c: people.dev,
        lines: [{ id: await chair(), qty: 1 }],
        ...more,
      });
      return (await load()).orders.toSorted((a, b) => b.id - a.id)[0].id;
    };

  // A name of one long word, on the narrowest phones and with the letters of the phone at 200%.
  await step("crewNames", async () => {
    const { context, page: van } = await start(phone),
      name = "Donaudampfschifffahrtsgesellschaftskapitänsverein";
    await context.addCookies(crew);
    await changed(van, "/api", (d) => {
      d.people?.forEach((p) => (p.name = name));
    });
    await van.goto(url + "/");
    // The day has a stop that is done, which is one line with the name in it.
    await van.locator(".crewDone").first().waitFor();
    const over = [];
    for (const width of [390, 320]) {
      await van.setViewportSize({ width, height: 640 });
      over.push(await wide(van));
    }
    const line = await van.locator(".crewDone").first().boundingBox(),
      head = await van.evaluate(() => {
        for (const e of document.querySelectorAll(".crewHead *"))
          e.style.fontSize =
            parseFloat(getComputedStyle(e).fontSize) * 2 + "px";
        const bar = document.querySelector(".crewHead").getBoundingClientRect(),
          own = document.querySelector(".crewHead b").getBoundingClientRect();
        return [own.top >= bar.top, own.bottom <= bar.bottom];
      });
    await context.close();
    return { over, high: line.height >= 43.5, head };
  });

  // What a page says when Relay cannot be reached, or something else answers in its place: a
  // sentence, in red, with a way to try again. The browser's own words are for nobody.
  await step("unreached", async () => {
    const { context, page: p } = await start({
        viewport: { width: 1360, height: 900 },
        extraHTTPHeaders: { Origin: url },
      }),
      // The browser reads another one out loud, which is empty.
      alert = p.getByRole("alert").filter({ hasText: /\S/ }),
      gone = (route) => route.abort(),
      // As a gateway answers while the server starts.
      page502 = (route) =>
        route.fulfill({
          status: 502,
          contentType: "text/html",
          body: "<html>Bad Gateway</html>",
        }),
      said = {};
    for (const [how, answer] of Object.entries({ gone, page502 })) {
      await p.route(url + "/api", answer);
      await p.route(url + "/business", answer);
      await p.route(url + "/team", answer);
      await p.goto("about:blank");
      await p.goto(url + "/");
      await alert.first().waitFor();
      said[how] = [await alert.first().innerText()];
      await p.goto(url + "/console");
      await alert.first().waitFor();
      said[how].push(await alert.first().innerText());
      await p.unroute(url + "/api");
      await p.unroute(url + "/business");
      // Nobody is signed in, so that is what comes next.
      await p.getByRole("button", { name: "Try again" }).click();
      await p.getByLabel("Email").first().waitFor();
      await p.goto(url + "/");
      await p.getByLabel("Email").first().fill("nobody@example.com");
      await p.getByLabel("Password").first().fill("not the password 1");
      await p.keyboard.press("Enter");
      await alert.first().waitFor();
      said[how].push(await alert.first().innerText());
      await p.unroute(url + "/team");
    }
    await p.keyboard.press("Enter");
    await alert.filter({ hasNotText: "reached" }).waitFor();
    const wrong = await alert.first().evaluate((e) => {
      const box = document.createElement("i");
      box.style.color = "var(--bad)";
      e.append(box);
      return getComputedStyle(e).color === getComputedStyle(box).color;
    });
    await context.close();
    return { said, wrong };
  });

  // The board of a store with a map, and what is refused there.
  await step("mapped", async () => {
    const day = ahead(80);
    await must({
      op: "settings",
      only: true,
      delivery: true,
      crews: JSON.stringify([{ name: "Blue van" }, { name: "Green van" }]),
    });
    const [blue, green] = (await load()).settings.crews.map((c) => c.id);
    for (const [address, zip, crew] of [
      ["1 Bay St, Tampa, FL 33602", "33602", blue],
      ["2 Bay St, Tampa, FL 33629", "33629", blue],
      ["3 Bay St, Tampa, FL 33610", "33610", green],
      ["4 Bay St, Tampa, FL 33647", "33647", null],
    ]) {
      const id = await book({
        ...{ start: day, end: ahead(81), delivery: true, address, zip },
      });
      if (crew) await must({ op: "assign", jobs: [{ id, leg: "out", crew }] });
    }
    await open("Delivery run", "Dispatch board");
    await page.getByLabel("Delivery day").fill(day);
    await page.locator(".routeMap svg").first().waitFor();
    const towns = await page.locator(".routeMap .town").allTextContents(),
      links = await page
        .locator(".routeMap")
        .getByRole("link")
        .evaluateAll((all) =>
          all.map((e) => [
            e.innerText.replace(/\s+/g, " ").trim(),
            e.href.startsWith("https://www.google.com/maps/dir/"),
          ]),
        );
    // Refused far down the page: the reason is in view.
    await page.setViewportSize({ width: 1000, height: 420 });
    await page.route(url + "/api", (route) =>
      route.request().method() === "POST"
        ? route.fulfill({ status: 409, json: { error: "Blue van is away." } })
        : route.continue(),
    );
    const assign = page.getByRole("button", { name: "Assign crew" });
    await assign.scrollIntoViewIfNeeded();
    await assign.click();
    await page.waitForTimeout(100);
    await page.keyboard.press("Enter");
    const why = page.getByRole("alert").filter({ hasText: "is away" });
    await why.waitFor();
    const at = await why.boundingBox(),
      seen = at.y >= 0 && at.y + at.height <= 420;
    await page.unroute(url + "/api");
    await page.setViewportSize({ width: 1360, height: 900 });
    return { towns, links, seen };
  });

  // The letters of the phone at 200% on the narrowest one: every word stays whole and inside of
  // its button, on the day of the crew, in its dialogs and at the count.
  await step("crewLarge", async () => {
    const { context, page: van } = await start({
        ...phone,
        viewport: { width: 320, height: 640 },
      }),
      box = van.locator("dialog[open]").last(),
      out = {},
      look = async (name) => {
        await van.waitForTimeout(150);
        out[name] = await van.evaluate(() => {
          const all = [...document.querySelectorAll("body *")].filter(
            (e) => !e.dataset.large && !e.closest("svg"),
          );
          const was = all.map((e) => {
            const { fontSize, lineHeight } = getComputedStyle(e);
            return [parseFloat(fontSize), parseFloat(lineHeight)];
          });
          all.forEach((e, i) => {
            const [size, line] = was[i];
            e.dataset.large = 1;
            e.style.setProperty("font-size", size * 2 + "px", "important");
            if (line) e.style.lineHeight = line / size;
          });
          const on =
              [...document.querySelectorAll("dialog[open]")].at(-1) ||
              document.querySelector(".crew"),
            wrong = on.scrollWidth > on.clientWidth ? ["sideways"] : [],
            texts = document.createTreeWalker(on, NodeFilter.SHOW_TEXT),
            word = document.createRange();
          while (texts.nextNode()) {
            const text = texts.currentNode,
              within = text.parentElement.closest("button, a, .pill, .card");
            for (const { 0: said, index } of text.data.matchAll(
              /[\p{L}\d]+/gu,
            )) {
              word.setStart(text, index);
              word.setEnd(text, index + said.length);
              const at = word.getClientRects(),
                room = (within || on).getBoundingClientRect();
              // What only a screen reader says, and what the paper has, is not on the screen.
              if (!at.length || at[0].width < 2) continue;
              if (at.length > 1) wrong.push("broken: " + said);
              if (at[0].right > room.right + 1 || at[0].left < room.left - 1)
                wrong.push("outside: " + said);
            }
          }
          return wrong;
        });
      };
    await context.addCookies(crew);
    // They have what the board above sent out, and collect it the day after.
    await changed(van, "/api", (d) =>
      d.orders?.forEach((o) => {
        if (o.start === ahead(80)) o.status = "Out";
      }),
    );
    await van.goto(url + "/");
    await van.getByRole("button", { name: "Other days" }).click();
    await box.waitFor();
    await look("days");
    await box.locator("input[type=date]").fill(ahead(81));
    await box.getByRole("button", { name: "Show" }).click();
    const card = van.locator(".crewNext").first();
    await card.waitFor();
    await look("day");
    await card.locator(".crewName").click();
    await box.waitFor();
    await look("stop");
    await van.goBack();
    await card.getByRole("button", { name: "Count and collect" }).click();
    await box.waitFor();
    await look("count");
    await context.close();
    return out;
  });

  // Whoever looks after a store from another time zone goes by the day of the store.
  await step("storeDay", async () => {
    const at = (timeZone) =>
        new Date().toLocaleDateString("sv-SE", { timeZone }),
      there = "America/New_York",
      timezoneId = ["Pacific/Kiritimati", "Pacific/Pago_Pago"].find(
        (z) => at(z) !== at(there),
      ),
      { context, page: p } = await start({
        viewport: { width: 1360, height: 900 },
        extraHTTPHeaders: { Origin: url },
        timezoneId,
      });
    await context.addCookies(cookies);
    await p.goto(url + "/#Schedule");
    const now = p.locator(".track.days .today b").first();
    await now.waitFor();
    const today = await now.innerText();
    await context.close();
    return {
      ...{ today, here: at(timezoneId) },
      store: at(there),
    };
  });

  // What every page has: its name in the browser's tab, and a way past the menu.
  await step("pages", async () => {
    const titles = [];
    for (const tab of ["Orders", "Schedule", "Coupons"]) {
      await open(tab);
      // The one of the page as it is served can come late.
      await page.waitForTimeout(400);
      titles.push(await page.title());
    }
    await blank();
    await page.goto(url + "/#Customers");
    await page.getByRole("heading", { name: "Customers", level: 1 }).waitFor();
    await page.keyboard.press("Tab");
    const first = await page.evaluate(() => {
      const e = document.activeElement;
      return [e.innerText, getComputedStyle(e).opacity];
    });
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab");
    // Past the menu and the head, at the first thing of the page.
    const then = await page.evaluate(
      () => !!document.activeElement.closest(".body"),
    );
    // The name of the business, not the end of its address.
    await page.locator("button.workspace").click();
    const business = dialog.getByLabel("Current business");
    await business.waitFor();
    const named = await business.locator("option").allInnerTexts();
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    // An address that leads nowhere has a way back.
    await blank();
    await page.goto(url + "/nobody-knows-this");
    const lost = [
      await page.locator("main").innerText(),
      await page.locator("main a").getAttribute("href"),
      await page.locator("main .logo").count(),
    ];
    return { titles, first, then, named, lost };
  });

  // A list that is empty says why: nothing fits the search, or there is nothing yet.
  await step("nothing", async () => {
    const { context, page: p } = await start({
      viewport: { width: 1360, height: 900 },
      extraHTTPHeaders: { Origin: url },
    });
    await context.addCookies(cookies);
    const box = p.locator(".empty").last();
    await p.goto(url + "/#Schedule");
    await p.locator(".dayBar").getByRole("searchbox").fill("zzzz");
    await box.waitFor();
    const found = await box.innerText();
    await changed(p, "/api", (d) => {
      if (d.products) d.products = d.orders = d.blocks = [];
    });
    await p.reload();
    await box.waitFor();
    const none = await box.innerText();
    await context.close();
    return { found, none };
  });

  // The forms of a customer: one column while nothing stands beside it, and room between the
  // fields of another address.
  await step("addresses", async () => {
    await open("Customers");
    await page.getByRole("button", { name: "New customer" }).first().click();
    await dialog.getByLabel("Full name").waitFor();
    const columns = await dialog
      .locator(".parts")
      .evaluate(
        (e) => getComputedStyle(e).gridTemplateColumns.split(" ").length,
      );
    await dialog.getByRole("button", { name: "Add address" }).click();
    const gaps = await dialog
      .locator("article.part")
      .first()
      .evaluate((e) =>
        [...e.children]
          .slice(1)
          .map((v, i) =>
            Math.round(
              v.getBoundingClientRect().top -
                e.children[i].getBoundingClientRect().bottom,
            ),
          ),
      );
    page.once("dialog", (v) => v.accept());
    await page.keyboard.press("Escape");
    await dialog.waitFor({ state: "detached" });
    return { columns, gap: Math.min(...gaps) };
  });

  // The same things are counted the same way on two pages, also what came back today already.
  await step("sameSums", async () => {
    const { context, page: p } = await start({
      viewport: { width: 1360, height: 900 },
      extraHTTPHeaders: { Origin: url },
    });
    await context.addCookies(cookies);
    await changed(p, "/api", (d) => {
      const day = (n) =>
          new Date(Date.now() + n * 864e5).toLocaleDateString("sv-SE", {
            timeZone: "America/New_York",
          }),
        one = d.orders?.find((o) => o.status === "Reserved");
      if (!one) return;
      // One is back, the other two are still out.
      d.orders = ["Returned", "Out", "Out"].map((status, i) => ({
        ...one,
        ...{ id: 900 + i, status, start: day(-1), end: day(0) },
        ...{ startTime: "", endTime: "" },
      }));
    });
    await p.goto(url + "/#Overview");
    const figure = p.locator("button.figure", { hasText: "Returns today" });
    await figure.waitFor();
    const first = [
      await figure.locator("strong").innerText(),
      await figure.locator("small").innerText(),
    ];
    await p.goto(url + "/#Reports");
    const box = p.locator(".stats > div", { hasText: "Returns" });
    await box.waitFor();
    const then = [
      await box.locator("strong").innerText(),
      await box.locator("small").innerText(),
    ];
    // Money is one line on the narrowest phone too.
    await p.setViewportSize({ width: 320, height: 640 });
    const sum = p.locator(".stats strong").first(),
      lines = await sum.evaluate((e) => {
        e.textContent = "$123,456.50";
        const at = document.createRange();
        at.selectNodeContents(e);
        return at.getClientRects().length;
      });
    // Every line has a shade of its own.
    const shades = await p
      .locator(".spark linearGradient")
      .evaluateAll((all) => all.map((e) => e.id));
    await context.close();
    return { first, then, lines, own: new Set(shades).size === shades.length };
  });

  // Business on a phone: the page that is open is in sight in the row, and the state of the
  // store reads as in the office.
  await step("business", async () => {
    const { context, page: p } = await start(phone);
    await context.addCookies(cookies);
    await changed(p, "/business", (d) => {
      if (d.settings) d.settings.open = false;
    });
    await p.goto(url + "/console#Support");
    const on = p.locator('.bizTabs [aria-pressed="true"]');
    await on.waitFor();
    const box = await on.boundingBox(),
      shown = [await on.innerText(), box.x >= 0 && box.x + box.width <= 390],
      state = await p.locator(".pill.live").innerText();
    await context.close();
    return { shown, state: state.split("\n")[0].trim() };
  });

  // Once the plan is over the board and the crew's app only show. That is seen on the day of the
  // step "board", which made the crews that are there now.
  await step("endedField", async () => {
    await open("Delivery run", "Dispatch board");
    await page.getByLabel("Delivery day").fill(ahead(70));
    await page.locator(".runCard").nth(1).waitFor();
    const main = page.locator("main"),
      buttons = await main
        .getByRole("button", {
          name: /^(Change order|Split the day|Assign crew|Save order)/,
        })
        .count(),
      { context, page: van } = await start(phone);
    await context.addCookies(crew);
    await van.goto(url + "/");
    await van.getByRole("button", { name: "Other days" }).click();
    const box = van.locator("dialog[open]").last();
    await box.locator("input[type=date]").fill(ahead(70));
    await box.getByRole("button", { name: "Show" }).click();
    await van.locator(".crewNext").first().waitFor();
    const jobs = await van.locator(".crewNext .crewMain").count(),
      told = await van.locator("main").innerText();
    await context.close();
    return {
      buttons,
      stops: await page.locator(".runStops li").count(),
      jobs,
      told,
    };
  });
}
