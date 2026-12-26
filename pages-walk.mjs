// Test helper: what a page does after a press, in a real browser.
//   node pages-walk.mjs '<{"url", "store", "cookies", "orders", "people", "email"} as JSON>'
// Walks through the owner's pages and the store, once each, and prints one JSON line with
// what was there after every step (pages-test.py says what it should be).
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { cartHash } from "./app/cart.js";
import desk from "./pages-desk.mjs";
import field from "./pages-field.mjs";
// require() also finds a Playwright installed globally (NODE_PATH); import does not.
const { chromium } = createRequire(import.meta.url)("playwright");

const given = JSON.parse(process.argv[2]),
  { url, store, cookies, orders, people, email, ended } = given,
  out = { problems: [], failed: {} };
const browser = await chromium.launch();
const start = async (options) => {
  const context = await browser.newContext(options),
    page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => out.problems.push(e.message));
  return { context, page };
};
const { context, page } = await start({
  viewport: { width: 1360, height: 900 },
  extraHTTPHeaders: { Origin: url },
});
await context.addCookies(cookies);
const load = async () => (await context.request.get(url + "/api")).json(),
  // Somebody else at the store saves something.
  save = async (change) => {
    const { workspace, rev } = await load();
    return (
      await context.request.post(url + "/api", {
        data: { workspace: workspace.space, rev, ...change },
      })
    ).status();
  },
  dialog = page.locator("dialog[open]").last(),
  // A dialog that closed takes its step back in the history a moment later, and that would
  // cancel going anywhere else.
  blank = async (on = page) => {
    await on.waitForFunction(
      () => document.querySelector("dialog[open]") || history.state !== "",
    );
    await on.goto("about:blank");
  },
  // Overview says good morning, afternoon or evening instead of its name.
  open = async (tab, title = tab) => {
    await blank();
    await page.goto(url + "/#" + tab);
    await page
      .getByRole("heading", {
        name: tab === "Overview" ? /^Good / : title,
        level: 1,
      })
      .waitFor();
  },
  // The row of an order in the list, which has pages: the search finds it on any of them.
  listed = async (id) => {
    await page.getByRole("searchbox", { name: "Search orders" }).fill("#" + id);
    return page
      .locator("table.orders")
      .getByRole("button", { name: new RegExp(`^#${id} ·`) });
  },
  // The rows of "Needs attention" about an order, or with these words, also those that show
  // when somebody asks for all of them.
  needs = async (words) => {
    const more = page
      .locator(".todo")
      .getByRole("button", { name: "Show all" });
    if (await more.count()) await more.click();
    return page.locator(".todo .listRow", {
      hasText: typeof words === "number" ? `#${words} ·` : words,
    });
  },
  order = async (id) => {
    await open("Orders");
    await (await listed(id)).click();
    await sheet
      .getByRole("heading", { name: new RegExp(`#${id}$`), level: 1 })
      .waitFor();
  },
  // The page of the order that is open. Its next step is there twice.
  sheet = page.locator(".orderPage"),
  tap = (name) => sheet.getByRole("button", { name }).first().click(),
  unfold = (name) => sheet.locator("summary", { hasText: name }).click(),
  press = (name) => dialog.getByRole("button", { name }).click(),
  // While the tick says that all of an item came back, there is no number to change.
  some = (on = dialog) =>
    on
      .getByRole("checkbox", { name: /^All came back/ })
      .first()
      .click(),
  // The page moves the keyboard with its next frame, just after what it says is there.
  focused = (p) =>
    p.evaluate(async () => {
      for (let i = 0; i < 2; i++) await new Promise(requestAnimationFrame);
      const at = document.activeElement;
      return at.tagName + " " + (at.getAttribute("aria-label") || at.innerText);
    }),
  // PAGES_ONLY=<step>,<step> walks these alone, while somebody works on them. Some build on what
  // an earlier one left. pages-test.py says then that this was no whole test, and fails.
  only = process.env.PAGES_ONLY ? process.env.PAGES_ONLY.split(",") : null,
  // Walks of their own, once the trial of the store is over and once Relay suspended it.
  later = {
    ...{ ended: "over", endedField: "over", stopped: "over" },
    halted: "halted",
  },
  // One step that goes wrong does not hide the others.
  step = async (name, work) => {
    if ((only && !only.includes(name)) || ended !== later[name]) return;
    try {
      if (name in out) throw Error("There are two steps with this name.");
      out[name] = await work();
      if (process.env.PAGES_SHOTS)
        (await import("node:fs")).writeFileSync(
          `${process.env.PAGES_SHOTS}/out-${name}.json`,
          JSON.stringify(out[name], null, 1),
        );
    } catch (e) {
      out.failed[name] = e.message.split("\n").slice(0, 3).join(" ");
      // PAGES_SHOTS=<folder> saves what was there, for review.
      if (process.env.PAGES_SHOTS)
        await page
          .screenshot({ path: `${process.env.PAGES_SHOTS}/pages-${name}.png` })
          .catch(() => {});
      if (process.env.PAGES_SHOTS) {
        const v = browser.contexts().at(-1).pages()[0];
        if (v !== page)
          await v
            .screenshot({
              path: `${process.env.PAGES_SHOTS}/visit-${name}.png`,
            })
            .catch(() => {});
      }
      // One that stopped at the size of a phone does not take the next ones with it.
      await page.setViewportSize({ width: 1360, height: 900 });
    }
  };

await step("printed", async () => {
  await open("Schedule");
  await page.locator(".dayBar").getByText("Delivery run").click();
  await page.getByRole("heading", { name: "Dispatch board" }).waitFor();
  await page
    .getByLabel("Delivery day")
    .fill((await load()).orders.find((o) => o.id === orders.open).start);
  const phone = page.getByText("Phone: 813 555 0123").first();
  await phone.waitFor({ state: "attached" });
  const screen = await phone.isVisible();
  await page.emulateMedia({ media: "print" });
  const paper = await phone.isVisible(),
    // Neither a button nor the drawing takes room on the paper.
    rest = await page
      .locator("main")
      .locator("button:visible:not(.link), .routeMap:visible, header:visible")
      .count();
  await page.emulateMedia({ media: null });
  return { screen, paper, rest };
});
await step("cancel", async () => {
  await order(orders.open);
  await tap("Cancel order");
  await dialog.getByText("You cannot bring a canceled order back.").waitFor();
  const status = async () =>
      (await load()).orders.find((o) => o.id === orders.open).status,
    asked = await status(),
    [told] = await dialog.getByText("gets an email").allInnerTexts();
  await press("Cancel order");
  await page.getByText("Order canceled").first().waitFor();
  return {
    asked,
    told,
    then: await status(),
    // The button is gone, and the keyboard goes on in the card where it was.
    at: await page.evaluate(() => document.activeElement.id),
  };
});
await step("again", async () => {
  const off = async () =>
    (await load()).orders.find((o) => o.id === orders.again).discount;
  await order(orders.again);
  const said = sheet.getByText("was also used with"),
    note = await said.innerText(),
    before = await off();
  await tap("Take the code off");
  const code = await dialog.getByLabel("Coupon code").inputValue(),
    next = await dialog.getByText("is taken off once").innerText();
  await press("Reserve order");
  await dialog.waitFor({ state: "detached" });
  await order(orders.again);
  return {
    note,
    code,
    next,
    off: [before, await off()],
    left: await said.count(),
  };
});
await step("count", async () => {
  await order(orders.out);
  await tap("Return equipment");
  await some();
  const back = dialog.getByLabel(/^How many .* came back/).first();
  await back.fill("3");
  await back.blur();
  await dialog.getByLabel("Missing or broken").check();
  // The sum at the foot reaches from side to side and no further, also on a phone.
  await page.setViewportSize({ width: 390, height: 844 });
  const over = await dialog.evaluate((e) => e.scrollWidth - e.clientWidth);
  await page.setViewportSize({ width: 1360, height: 900 });
  const saved = await save({
    op: "payment",
    id: orders.out,
    amount: 100,
    method: "Cash",
  });
  await press("Save count");
  await dialog.getByText("Somebody else changed order").waitFor();
  const kept = await back.inputValue();
  await press("Save count");
  await dialog.waitFor({ state: "detached" });
  return {
    saved,
    kept,
    over,
    gone: (await load()).orders.find((o) => o.id === orders.out).missing?.[0]
      ?.qty,
  };
});
// Not in time, not at all, or not any more: what the store does about it afterwards.
const the = async (id) => (await load()).orders.find((o) => o.id === id),
  closed = () => dialog.waitFor({ state: "detached" }),
  plain = (text) => text.replaceAll("\u00a0", " ");
await step("missed", async () => {
  await open("Overview");
  const row = (await needs(orders.missed)).filter({
      hasText: "Hand-over not marked",
    }),
    shown = await row.count();
  await row.getByRole("button").click();
  await sheet.getByText("Nobody marked this as picked up").waitFor();
  await tap("Check out");
  const [over] = await dialog.getByText("is over already").allInnerTexts(),
    [told] = await dialog.getByText(/gets (an|no) email/).allInnerTexts(),
    asked = (await the(orders.missed)).status;
  await press("Check out");
  await closed();
  const { status } = await the(orders.missed);
  await order(orders.missed);
  await tap("Not handed over after all");
  await press("Not handed over");
  await closed();
  await open("Orders");
  await page.getByLabel("Status").selectOption("Late");
  return {
    shown,
    over,
    told,
    asked,
    status,
    late: await (await listed(orders.missed)).count(),
    back: (await the(orders.missed)).status,
  };
});
await step("bookingRequests", async () => {
  // Booking requests that come in while Overview is open, and what becomes of them.
  const row = async (id) =>
      (await needs(id)).filter({ hasText: "Booking request" }),
    rows = async () =>
      (await (await needs("Booking request")).allInnerTexts()).map((v) =>
        v.replaceAll("\u00a0", " ").split("\n").filter(Boolean).slice(0, 3),
      ),
    // The page looks again when somebody comes back to it, and every half minute.
    look = () => page.evaluate(() => dispatchEvent(new Event("focus"))),
    // The number at Overview in the menu, on the card, and in the figure above it.
    counted = async () => {
      const all = await Promise.all([
        page
          .locator("aside")
          .getByRole("button", { name: /^Overview/ })
          .innerText(),
        page.locator(".todo h2 .pill").innerText(),
        page.locator(".figures button").first().locator("strong").innerText(),
      ]);
      return all.map((v) => Number(v.match(/\d+/)[0]));
    },
    // How the list of orders says the same, and which step it offers.
    inList = async (id) => {
      await open("Orders");
      const line = (await listed(id)).locator("xpath=ancestor::tr"),
        said = await line.innerText();
      await open("Overview");
      return said.split(/[\n\t]+/).filter(Boolean);
    },
    shop = store.replace("/?", "/api?shop&"),
    day = (n) => new Date(Date.now() + n * 86400000).toISOString().slice(0, 10),
    send = async (name, first) => {
      const { products } = await (await context.request.get(shop)).json(),
        r = await context.request.post(shop, {
          data: {
            op: "request",
            name,
            email: "asks-" + email,
            start: day(first),
            end: day(first + 1),
            lines: [{ ...products.find((p) => p.name === "Chair"), qty: 1 }],
          },
        });
      return (await r.json()).receipt;
    };
  await open("Overview");
  const none = [await rows(), await counted()],
    // The figure opens all of the card on the same page, and the keyboard goes along.
    opens = await (async () => {
      const figure = page.locator(".figures button").first();
      await figure.click();
      return [
        await page.evaluate(() =>
          document.activeElement.classList.contains("todo"),
        ),
        await page.locator(".todo .listRow").count(),
        Number(await figure.locator("strong").innerText()),
      ];
    })(),
    far = await send("Cleo Far", 40),
    near = await send("Old Palm Homeowners Association", 30);
  await look();
  await (await row(near)).waitFor();
  const came = [await rows(), await counted()];
  await page.setViewportSize({ width: 390, height: 844 });
  const wide = await page.evaluate(
    () => document.documentElement.scrollWidth - innerWidth,
  );
  await page.setViewportSize({ width: 1360, height: 900 });
  // Money on one of them: that one is more urgent now.
  await save({ op: "payment", id: far, amount: 500, method: "Cash" });
  await look();
  await (await row(far)).filter({ hasText: "paid" }).waitFor();
  const paid = [await rows(), await inList(far)];
  await (await row(near)).getByRole("button").click();
  await tap("Confirm reservation");
  await sheet
    .getByRole("button", { name: /^(Check out|Mark delivered)$/ })
    .first()
    .waitFor();
  await open("Overview");
  const reserved = [await rows(), (await the(near)).status, await counted()];
  await save({ op: "status", id: far, status: "Canceled", keep: "Keep" });
  await look();
  await (await row(far)).waitFor({ state: "detached" });
  // Where a payment reserves a request, one that is not paid yet waits for its customer.
  const itself = await send("Ida Itself", 35);
  await page.route(url + "/api", async (route) => {
    const response = await route.fetch(),
      d = await response.json();
    d.settings.autoReserve = true;
    await route.fulfill({ response, json: d });
  });
  await open("Overview");
  const waits = [await rows(), await counted(), await inList(itself)];
  await page.unroute(url + "/api");
  await save({ op: "status", id: itself, status: "Canceled" });
  return {
    ids: { far, near, itself },
    none,
    opens,
    came,
    wide,
    paid,
    reserved,
    waits,
  };
});
// What is left of a phone that shows everything twice as large: how much wider than that a page
// is, and the words that break into their letters.
await step("twice", async () => {
  const seen = {};
  await page.setViewportSize({ width: 195, height: 422 });
  for (const [name, show] of [
    ["Overview", () => open("Overview")],
    ["Orders", () => open("Orders")],
    ["order", () => order(orders.failed)],
  ]) {
    await show();
    seen[name] = await page.evaluate(() => {
      const broken = [],
        texts = document.createTreeWalker(
          document.querySelector("main .body"),
          NodeFilter.SHOW_TEXT,
        ),
        at = document.createRange();
      while (texts.nextNode()) {
        const { data, parentElement: on } = texts.currentNode;
        // An address has no other place to break.
        if (!on.checkVisibility() || data.includes("@")) continue;
        for (const word of data.matchAll(/[\p{L}$][\p{L}\d.,’]*/gu)) {
          at.setStart(texts.currentNode, word.index);
          at.setEnd(texts.currentNode, word.index + word[0].length);
          const lines = [...at.getClientRects()].map((v) => Math.round(v.top));
          if (new Set(lines).size > 1) broken.push(word[0]);
        }
      }
      return [document.documentElement.scrollWidth - innerWidth, broken];
    });
  }
  await page.setViewportSize({ width: 1360, height: 900 });
  await open("Overview");
  return seen;
});
await step("refundFailed", async () => {
  // A refund to the card failed long before anybody looks: from Overview to the order, a part
  // given back in cash, and then the store says that it is settled.
  const id = orders.failed,
    row = page.locator(".todo .listRow", {
      hasText: `#${id} · Refund needs review`,
    }),
    // What it is and what is known of it, without its pill and its button.
    brief = (v) => plain(v).split("\n").filter(Boolean).slice(0, 2),
    rows = async () => (await row.allInnerTexts()).map(brief),
    first = async () =>
      brief(await page.locator(".todo .listRow").first().innerText()),
    note = sheet.locator(".warnNote", { hasText: "still waits for" }),
    shot = async (name) =>
      process.env.PAGES_SHOTS &&
      page.screenshot({
        path: `${process.env.PAGES_SHOTS}/pages-refund-${name}.png`,
      }),
    wide = () =>
      page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    small = { width: 390, height: 844 },
    // Whoever only looks at the store.
    viewer = async (route) => {
      const response = await route.fetch(),
        d = await response.json();
      d.workspace.kind = "Viewer";
      await route.fulfill({ response, json: d });
    };
  await page.setViewportSize(small);
  await open("Overview");
  await row.waitFor();
  const listed = [await first(), await rows()],
    narrow = [await wide()];
  await shot("overview");
  await row.getByRole("button").click();
  await note.waitFor();
  const told = plain(await note.innerText()),
    // Without scrolling, also on a phone.
    seen = await note.evaluate(
      (el) => el.getBoundingClientRect().bottom <= innerHeight,
    ),
    money = async () => {
      const { undone, ...o } = await the(id);
      return JSON.stringify(o);
    },
    had = await money();
  narrow.push(await wide());
  await shot("order");
  await note.getByRole("button", { name: "Refund it again" }).click();
  const at = await dialog.getByRole("heading").innerText(),
    again = await dialog.getByLabel("Amount in USD").inputValue();
  await press("Close");
  // In cash, a part of it.
  await sheet.getByRole("button", { name: "Record a refund" }).click();
  const amount = dialog.getByLabel("Amount ($)"),
    asks = [
      await dialog.getByText("still waits for").innerText(),
      await amount.inputValue(),
      await dialog.getByLabel("This is for that refund").count(),
    ];
  await amount.fill("50.01");
  const most = await amount.evaluate((el) => el.validity.rangeOverflow);
  await amount.fill("20");
  await dialog.getByLabel("No. The price").check();
  await shot("cash");
  await press("Record refund");
  await closed();
  await open("Overview");
  await row.waitFor();
  const part = await rows();
  await page.route(url + "/api", viewer);
  await open("Overview");
  await row.getByRole("button").click();
  const looks = [
    plain(await note.innerText()),
    await note.getByRole("button").count(),
  ];
  await page.unroute(url + "/api");
  await page.setViewportSize({ width: 1360, height: 900 });
  await order(id);
  const since = plain(await note.innerText()),
    said = [],
    nothing = note.getByRole("button", { name: "Nothing to give back" });
  await shot("wide");
  page.once("dialog", (v) => (said.push(v.message()), v.dismiss()));
  await nothing.click();
  const kept = await note.count(),
    before = await money();
  page.once("dialog", (v) => (said.push(v.message()), v.accept()));
  await nothing.click();
  await note.waitFor({ state: "detached" });
  const same = before === (await money());
  await open("Overview");
  return {
    listed,
    narrow,
    told,
    seen,
    at,
    again,
    asks,
    most,
    part,
    looks,
    since,
    said: said.length === 2 && said[0] === said[1] && said[0],
    kept,
    same,
    had: had !== before,
    gone: await rows(),
  };
});
await step("refundOfDraft", async () => {
  await order(orders.draft);
  const note = sheet.locator(".warnNote", { hasText: "still waits for" }),
    told = await note.innerText(),
    rows = await sheet.locator(".paidRow").allInnerTexts();
  await note.getByRole("button", { name: "Refund it again" }).click();
  const at = [
    await dialog.getByRole("heading").innerText(),
    await dialog.getByLabel("Amount in USD").inputValue(),
  ];
  await press("Close");
  return {
    told,
    rows,
    at,
    offers: await sheet
      .locator("#order-payment")
      .getByRole("button", { name: /payment|^Refund up/ })
      .allInnerTexts(),
  };
});
// More came by card than it costs. The next step gives that back, and nobody has to find where.
await step("tooMuch", async () => {
  await order(orders.tooMuch);
  const said = await sheet.locator("#order-confirm").innerText();
  await tap("Refund to the card");
  const offer = [
    await dialog.getByRole("heading").innerText(),
    await dialog.getByLabel("Amount in USD").inputValue(),
  ];
  await press("Close");
  return {
    said,
    offer,
    others: await sheet
      .getByRole("button", { name: /refund/i })
      .allInnerTexts(),
  };
});
await step("later", async () => {
  // A charge, another end, and money at the counter, on one that is out.
  await order(orders.later);
  await tap("Add a charge");
  await dialog.getByLabel("What is it for?").fill("Late day");
  await dialog.getByLabel("Amount ($)").fill("15");
  const sum = await dialog.getByRole("status").innerText();
  await dialog.getByRole("button", { name: "Add charge" }).click();
  await closed();
  await order(orders.later);
  const line = await sheet
    .getByRole("button", { name: "Take back the charge for Late day" })
    .count();
  await tap("Change the return");
  const day = dialog.getByLabel("New last day"),
    was = await day.inputValue(),
    next = new Date(Date.parse(was) + 86400000).toISOString().slice(0, 10);
  await day.fill(next);
  const prices = await dialog.locator("fieldset label").allInnerTexts();
  await dialog.getByRole("button", { name: "Change the return" }).click();
  await closed();
  const o = await the(orders.later);
  await order(orders.later);
  await tap("Add payment");
  await dialog.getByLabel("Amount ($)").fill("100");
  await dialog.getByLabel("Method").selectOption("Check");
  const change = await dialog.getByRole("status").innerText();
  await dialog.getByRole("button", { name: /^Record \$/ }).click();
  await closed();
  const { paid, payments } = await the(orders.later);
  return {
    sum,
    line,
    prices,
    end: o.end === next,
    change,
    paid,
    method: payments.at(-1).method,
  };
});
await step("given", async () => {
  await order(orders.given);
  const told = await sheet.innerText(),
    open = async () => {
      const o = await the(orders.given);
      return 2000 + 500 + (o.adjust || 0) - o.paid;
    },
    before = await open(),
    drop = sheet.getByRole("button", {
      name: "They do not owe $10 any more",
    });
  await drop.click();
  await drop.waitFor({ state: "detached" });
  return {
    told,
    left: [before, await open()],
    gone: await sheet.getByText("You refunded").count(),
  };
});
// The day of a payment that is typed in later than it was paid, and another one for it after
// that. The computer in front of staff is somewhere else than the store.
await step("paymentDayChosen", async () => {
  const id = orders.paidLate,
    there = "America/New_York",
    at = (timeZone) => new Date().toLocaleDateString("sv-SE", { timeZone }),
    timezoneId = ["Pacific/Kiritimati", "Pacific/Pago_Pago"].find(
      (z) => at(z) !== at(there),
    ),
    { context: away, page: desk } = await start({
      viewport: { width: 390, height: 844 },
      extraHTTPHeaders: { Origin: url },
      timezoneId,
    }),
    box = desk.locator("dialog[open]").last(),
    behind = desk.locator(".orderPage"),
    sent = [];
  await away.addCookies(cookies);
  desk.on("request", (r) => {
    const b =
      r.url().endsWith("/api") && r.method() === "POST" && r.postDataJSON();
    if (["payment", "paidOn", "deposit"].includes(b?.op))
      sent.push([b.op, b.date ?? null]);
  });
  const show = async () => {
      await blank(desk);
      await desk.goto(url + "/#Orders/" + id);
      await behind.getByRole("heading", { name: `#${id}` }).waitFor();
    },
    begin = (name) => behind.getByRole("button", { name }).first().click(),
    tap = (name) => box.getByRole("button", { name }).click(),
    shut = () => box.waitFor({ state: "detached" }),
    date = box.getByLabel("Date", { exact: true }),
    note = box.getByText("This changes the figures"),
    listed = async () => behind.locator(".paidRow").allInnerTexts(),
    pay = async (button, amount, day, save) => {
      await show();
      await begin(button);
      await box.getByLabel("Amount ($)").fill(amount);
      if (day) await date.fill(day);
      const said = await note.allInnerTexts();
      await tap(save);
      return said;
    };
  await show();
  await begin("Add payment");
  const field = [
      await date.inputValue(),
      await date.getAttribute("max"),
      await date.getAttribute("min"),
    ],
    today = field[0],
    // The last day of the month before, and the last of the one before that.
    over = (day) =>
      new Date(Date.parse(day.slice(0, 8) + "01") - 86400000)
        .toISOString()
        .slice(0, 10),
    early = over(today),
    older = over(early);
  const none = await pay("Add payment", "5", "", "Record payment");
  await shut();
  const past = await pay("Add payment", "10", early, "Record payment");
  await shut();
  // A refund that is dated before it: refused, and what was typed is still there.
  await pay("Record a refund", "8", older, "Record refund");
  const refused = await box
      .getByText("so $8 cannot have gone back then")
      .innerText(),
    typed = [
      await date.inputValue(),
      await box.getByLabel("Amount ($)").inputValue(),
    ];
  await date.fill(today);
  await tap("Record refund");
  await shut();
  await show();
  const before = await listed();
  // The payment of today was of the month before that one, too.
  // With the keyboard, which is then at the date.
  await behind.getByRole("button", { name: "Change date of $5," }).focus();
  await desk.keyboard.press("Enter");
  await date.waitFor();
  const place = await desk.evaluate(() => document.activeElement.name),
    asks = await box.innerText(),
    save = box.getByRole("button", { name: "Change the date" }),
    off = await save.isDisabled();
  await date.fill(older);
  const both = await note.innerText();
  await save.click();
  await shut();
  await show();
  const after = await listed();
  await begin("Record deposit");
  await date.fill(early);
  const held = await note.count();
  await tap("Record deposit");
  await shut();
  await show();
  const deposit = await behind.getByText("You hold").innerText();
  if (process.env.PAGES_SHOTS)
    await desk.screenshot({
      path: process.env.PAGES_SHOTS + "/pages-paymentDayChosen.png",
    });
  await away.close();
  return {
    field,
    store: at(there),
    here: at(timezoneId),
    days: [early, older],
    none,
    past,
    refused,
    typed,
    before,
    asks,
    place,
    off,
    both,
    after,
    held,
    deposit,
    sent,
    rows: (await the(id)).payments.map((p) => [p.date, p.amount]),
    // Nobody who only looks can change it, and a card payment has no such button.
    card: await (async () => {
      await order(orders.held);
      return sheet.getByRole("button", { name: /^Change date/ }).count();
    })(),
  };
});
await step("partly", async () => {
  await order(orders.later);
  await tap("Return equipment");
  await some();
  const back = dialog.getByLabel(/^How many .* came back/).first();
  await back.fill("1");
  await back.blur();
  await press("Save count");
  // Nothing is chosen yet: where the three others are has to be said.
  const waits = (await the(orders.later)).status;
  await dialog.getByLabel("Some of both").check();
  await dialog.getByLabel("How many are still out?").fill("2");
  await press("Save count");
  await closed();
  const { status, lines, missing } = await the(orders.later);
  await order(orders.later);
  const [left] = await sheet.getByText(/^\d+ still out$/).allInnerTexts();
  // Longer for what is still out: the price in the form is for all of the order.
  await tap("Change the return");
  const day = dialog.getByLabel("New last day"),
    last = Date.parse(await day.inputValue());
  await day.fill(new Date(last + 86400000).toISOString().slice(0, 10));
  const prices = await dialog.locator("fieldset label").allInnerTexts(),
    kept = await dialog.getByRole("radio").last().isChecked();
  page.once("dialog", (v) => v.accept());
  await press("Close");
  await order(orders.later);
  await tap("Count the rest");
  const starts = [
    await dialog
      .getByLabel(/^How many .* came back/)
      .first()
      .inputValue(),
    await dialog.getByLabel("How many are still out?").inputValue(),
  ];
  await press("All that was still out is back");
  await press("Save count");
  await closed();
  return {
    waits,
    starts,
    status,
    still: lines[0].still,
    missing: missing[0].qty,
    left,
    prices,
    kept,
    then: (await the(orders.later)).status,
  };
});
await step("charge", async () => {
  // The crew brought some of them back and found one broken. The office charges for that one,
  // and the others need not be back for it.
  await order(orders.crewed);
  const early = await sheet.getByText("has not been charged").count();
  await tap("Set the charge");
  const starts = [
    await dialog
      .getByLabel(/^How many .* came back/)
      .first()
      .inputValue(),
    await dialog.getByLabel("How many are still out?").inputValue(),
  ];
  await dialog.getByLabel(/^Charge for each/).fill("12");
  await press("Save count");
  await closed();
  const { status, lines, missing } = await the(orders.crewed);
  await order(orders.crewed);
  return {
    early,
    starts,
    status,
    still: lines[0].still,
    amount: missing[0].amount,
    then: await sheet.getByRole("button", { name: "Set the charge" }).count(),
  };
});
// The crew comes back for the rest of it tomorrow, on a phone.
await step("crewDay", async () => {
  const { context, page: van } = await start({
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      isMobile: true,
      extraHTTPHeaders: { Origin: url },
    }),
    screen = van.locator("dialog[open]").last(),
    main = van.locator("main"),
    wide = () =>
      van.evaluate(() => {
        const at =
          document.querySelector("dialog[open]") || document.documentElement;
        return at.scrollWidth - at.clientWidth;
      }),
    amounts = (text) => [...new Set(text.match(/\$[\d,.]+/g))];
  await context.addCookies(given.crew);
  await van.goto(url + "/");
  await van.getByRole("heading", { name: "Your jobs", level: 1 }).waitFor();
  const today = await main.innerText();
  await van.getByRole("button", { name: "Other days" }).click();
  await screen.getByRole("button", { name: /^Tomorrow/ }).click();
  const card = main.locator("article", { hasText: "#" + orders.crewed });
  await card.waitFor();
  const tomorrow = await card.innerText(),
    over = [await wide()];
  // The whole stop, and the phone's own way back.
  await card.getByRole("button", { name: "Dev", exact: true }).click();
  await screen.getByRole("heading", { name: "What to collect" }).waitFor();
  const stop = await screen.innerText();
  over.push(await wide());
  await screen.getByRole("checkbox").first().check();
  await van.goBack();
  await screen.waitFor({ state: "detached" });
  await card.getByRole("button", { name: "Count and collect" }).click();
  const sum = screen.locator(".countBar").getByRole("status"),
    sums = [await sum.innerText()];
  over.push(await wide());
  await screen
    .getByRole("button", { name: "All that was still out is back" })
    .click();
  sums.push(await sum.innerText());
  const count = await screen.innerText();
  await screen.getByRole("button", { name: "Save count" }).click();
  await screen.waitFor({ state: "detached" });
  const after = await main.innerText(),
    { status, missing } = await the(orders.crewed);
  await context.close();
  return {
    today,
    tomorrow,
    stop,
    count,
    sums,
    over,
    after,
    amounts: amounts(today + tomorrow + stop + count + after),
    status,
    gone: missing.map((m) => m.qty),
  };
});
await step("passed", async () => {
  // Somebody changes an order while a colleague hands it over.
  await order(orders.busy);
  await tap("Edit order");
  await dialog.getByLabel("Notes").fill("Ring twice");
  await save({ op: "status", id: orders.busy, status: "Out" });
  await press("Save order");
  const told = sheet.getByText("Somebody else changed order");
  await told.waitFor();
  const [news] = await told.allInnerTexts(),
    now = [
      await sheet.getByRole("heading", { name: `#${orders.busy}` }).count(),
      await sheet.getByRole("button", { name: "Return equipment" }).count(),
      await dialog.getByRole("button", { name: "Save order" }).count(),
    ];
  // Back early, for less than it was booked for.
  await tap("They do not owe all of that");
  await dialog.getByLabel("Take off the price ($)").fill("5");
  const sum = await dialog.getByRole("status").innerText();
  await press("Lower the price");
  await closed();
  const { adjust, note } = await the(orders.busy);
  return { news, now, sum, adjust, note };
});
await step("short", async () => {
  await open("Inventory");
  await page.getByRole("button", { name: "Ladder" }).first().click();
  await dialog.getByLabel("Stock", { exact: true }).fill("0");
  await dialog.getByRole("button", { name: "Save item" }).click();
  const list = dialog.getByRole("alert").getByRole("listitem");
  await list.first().waitFor();
  const named = await list.allInnerTexts(),
    before = (await load()).products.find((p) => p.name === "Ladder").stock;
  await press("Save anyway");
  await closed();
  await open("Overview");
  return {
    named,
    before,
    after: (await load()).products.find((p) => p.name === "Ladder").stock,
    shown: await (
      await needs(orders.short)
    )
      .filter({ hasText: "Short of stock" })
      .count(),
  };
});
// The page of an order: its address, how one leaves it, and what it says of itself.
await step("orderPage", async () => {
  const name = sheet.getByRole("heading", { level: 1 }),
    at = () => page.evaluate(() => location.hash);
  await open("Orders");
  const list = () => page.locator(".body:not(.orderPage)"),
    found = list().locator('input[type="search"]');
  await found.fill("#" + orders.long);
  await list()
    .getByRole("button", { name: new RegExp(`^#${orders.long} ·`) })
    .click();
  await name.waitFor();
  const opened = [await name.innerText(), await at()],
    under = await list().isVisible();
  await page.goBack();
  await found.waitFor();
  const back = [await found.inputValue(), await at(), await sheet.count()];
  await page.waitForFunction(() => document.activeElement !== document.body);
  back.push(await focused(page));
  // A link to it, and a reload.
  await blank();
  await page.goto(url + "/#Orders/" + orders.long);
  await name.waitFor();
  await page.reload();
  await name.waitFor();
  const stays = await name.innerText(),
    now = await sheet.locator('[aria-current="step"]').innerText(),
    menu = await page.locator('aside [aria-current="page"]').innerText();
  await tap(/^View history/);
  const story = await dialog.locator(".happened li b").allInnerTexts();
  await press("Close");
  await closed();
  await tap(/^Edit order/);
  await dialog.getByLabel("Notes").waitFor();
  await press("Close");
  await closed();
  const after = await name.innerText();
  // Why something was refused stays in sight while the page looks for news.
  await page.route(url + "/api", (route) =>
    route.request().method() === "POST"
      ? route.fulfill({ status: 409, json: { error: "Not like this." } })
      : route.continue(),
  );
  await unfold("Documents");
  await tap("Create invoice");
  const refused = page.getByRole("alert").filter({ hasText: "Not like this." });
  await refused.waitFor();
  const news = page.waitForResponse(
    (r) => r.url() === url + "/api" && r.request().method() === "GET",
  );
  await page.evaluate(() => dispatchEvent(new Event("focus")));
  await (await news).finished();
  await page.waitForTimeout(300);
  const stays_ = await refused.count();
  await page.unroute(url + "/api");
  // One that is not there says so, and leads to the others.
  await blank();
  await page.goto(url + "/#Orders/99999");
  const none = await name.innerText();
  await tap("All orders");
  await page.getByRole("heading", { name: "Orders", level: 1 }).waitFor();
  return {
    ...{ opened, under, back, stays, now, menu, story, after, none },
    refused: stays_,
  };
});
await step("held", async () => {
  await order(orders.held);
  // Neither is offered: the server would refuse it.
  const off = async (name) =>
      !(await sheet.getByRole("button", { name }).count()),
    edit = await off("Edit order"),
    cancel = await off("Cancel order"),
    why = await sheet.getByText("The deposit is held on").innerText();
  await sheet.getByRole("button", { name: "Release deposit" }).waitFor();
  // Neither is sent here: what the forms say before anything moves.
  await tap("Capture deposit");
  await dialog.getByLabel("Amount in USD").fill("20");
  const rest = await dialog.getByText("is let go").innerText();
  await press("Keep $20");
  const reason = await dialog
    .getByLabel("What do you keep it for?")
    .evaluate((e) => e.validity.valueMissing);
  page.once("dialog", (v) => v.accept());
  await press("Close");
  await tap("Refund up to $10 to the card");
  const back = [
    await dialog.getByRole("button", { name: /^Refund \$/ }).innerText(),
    await dialog.getByRole("radio").count(),
  ];
  return { edit, cancel, why, rest, reason, back };
});
await step("address", async () => {
  await open("Orders");
  await page.getByRole("button", { name: "New order" }).first().click();
  // In reach however long the form is, also on a phone.
  const reach = [];
  for (const size of [
    { width: 390, height: 844 },
    { width: 1360, height: 900 },
  ]) {
    await page.setViewportSize(size);
    const v = await dialog
      .getByRole("button", { name: "Reserve order" })
      .boundingBox();
    reach.push(v.y > 0 && v.y + v.height <= size.height);
  }
  const pick = async (id) => {
      const { name } = (await load()).people.find((p) => p.id === id);
      await dialog.getByRole("combobox", { name: "Customer" }).fill(name);
      await page.keyboard.press("Enter");
      await page.waitForTimeout(200);
      return [
        await dialog.getByLabel("Delivery address").inputValue(),
        await dialog.getByLabel("Postal code").inputValue(),
      ];
    },
    choice = dialog.getByLabel("Deliver this order");
  if (!(await choice.isChecked())) await choice.check();
  const picked = { ann: await pick(people.ann), dev: await pick(people.dev) };
  // Left open, it would come back with the next page.
  page.once("dialog", (v) => v.accept());
  await press("Close");
  return { ...picked, reach };
});
await step("back", async () => {
  // From another page, as anybody comes here: that leaves an entry in the history that
  // Next.js knows nothing about.
  await open("Orders");
  await page.locator("aside").getByRole("button", { name: "Emails" }).click();
  await page.evaluate(() => (window.same = true));
  const here = () =>
    page.evaluate(() => [
      !!window.same,
      document.querySelector("main h1").innerText,
      document.querySelectorAll("dialog[open]").length,
    ]);
  await page.getByRole("button", { name: "Announcements" }).first().click();
  await page.getByRole("button", { name: "Write an announcement" }).click();
  await page.getByRole("button", { name: "Write it" }).click();
  await dialog.getByRole("button", { name: "Bold" }).waitFor();
  const editor = await here();
  await page.goBack();
  await page.waitForTimeout(700);
  const one = await here();
  await page.goBack();
  await page.waitForTimeout(700);
  return {
    editor,
    one,
    two: await here(),
    list: await page
      .getByRole("button", { name: "Write an announcement" })
      .isVisible(),
  };
});
await step("period", async () => {
  await open("Reports");
  const [report, range] = [0, 1].map((n) => page.locator("main select").nth(n)),
    now = () => range.evaluate((e) => e.selectedOptions[0].text);
  const before = await now();
  await report.selectOption({ label: "Sales tax" });
  const tax = await now();
  await report.selectOption({ label: "Item performance" });
  const after = await now();
  await report.selectOption({ label: "Sales tax" });
  await range.selectOption({ label: "This month" });
  await report.selectOption({ label: "Item performance" });
  return { before, tax, after, chosen: await now() };
});
await step("settings", async () => {
  const field = (name) => page.locator(`main form [name="${name}"]`),
    asked = [],
    answer = (yes) =>
      page.once("dialog", (v) => {
        asked.push(v.message());
        return yes ? v.accept() : v.dismiss();
      }),
    sent = () =>
      page.waitForRequest(
        (r) => r.method() === "POST" && r.url() === url + "/api",
      ),
    submit = async () => {
      const [request] = await Promise.all([
          sent(),
          page.getByRole("button", { name: "Save settings" }).click(),
        ]),
        { workspace, rev, op, only, ...rest } = request.postDataJSON();
      return [(await request.response()).status(), rest];
    };
  const unfold = () =>
    page
      .locator("main details")
      .evaluateAll((all) => all.forEach((e) => (e.open = true)));
  await open("Settings");
  await unfold();
  await field("headline").fill("Typed here");
  const theirs = await save({
    op: "settings",
    only: true,
    headline: "Their headline",
    message: "Their message",
    rainMonths: 5,
    areas: JSON.stringify([{ name: "Uptown", codes: "336", fee: 900 }]),
    sort: "Name",
  });
  // The page looks by itself once the server refused, and says so until this is saved.
  const refused = await submit(),
    both = page.getByText("Somebody else changed this too"),
    unsaved = page.getByText("This is not saved yet");
  await both.waitFor();
  const said = await unsaved.count();
  await Promise.all([
    page.waitForResponse((r) => r.url() === url + "/api"),
    page.getByRole("button", { name: "Refresh" }).first().click(),
  ]);
  await unsaved.waitFor({ state: "detached" });
  const read = () =>
    Promise.all(
      ["headline", "message", "rainMonths", "sort"].map((k) =>
        field(k).inputValue(),
      ),
    );
  const shown = {
    said,
    fields: await read(),
    area: JSON.parse(await field("areas").inputValue())[0]?.name,
    told: await page
      .getByText("Somebody else changed this too")
      .first()
      .innerText(),
    marked: await page
      .locator("main [data-both]")
      .evaluateAll((all) => all.map((e) => e.name)),
  };
  const saved = await submit();
  await page.getByText("Settings saved").first().waitFor();
  const still = await both.count(),
    { settings } = await load();
  // Another setting that somebody saves is no reason to refuse this one.
  await field("headline").fill("Typed once more");
  await save({ op: "settings", only: true, message: "Theirs again" });
  const beside = (
    await Promise.all([
      page.waitForResponse(
        (r) => r.request().method() === "POST" && r.status() === 200,
      ),
      submit(),
    ])
  )[1];
  // The page has the answer once nothing is marked any more, on a busy computer a little later.
  await both
    .first()
    .waitFor({ state: "detached" })
    .catch(() => {});
  beside.push(
    await field("message").inputValue(),
    (await load()).settings.headline,
    await both.count(),
  );
  // New crews get their number from the server; the form goes on from there.
  await page.getByRole("button", { name: "Add a crew" }).click();
  const crew = await page.getByLabel("Crew name 1").inputValue(),
    crewed = await submit();
  await page.waitForTimeout(500);
  const once = await submit();
  await page.waitForTimeout(300);
  // Leaving with something typed asks first.
  const nav = (name) =>
      page.locator("aside").getByRole("button", { name }).click(),
    heading = () => page.locator("main h1").first().innerText();
  await nav("Orders");
  const free = [asked.length, await heading()];
  await nav("Settings");
  await unfold();
  await field("message").fill("Half a sentence");
  answer(false);
  await nav("Orders");
  const stayed = [await heading(), await field("message").inputValue()];
  answer(false);
  await page.goBack();
  await page.waitForTimeout(300);
  stayed.push(await heading());
  answer(true);
  await nav("Orders");
  await save({ op: "settings", only: true, sort: "Default" });
  return {
    theirs,
    refused,
    shown,
    saved,
    still,
    beside,
    after: ["headline", "message", "rainMonths"].map((k) => settings[k]),
    crew,
    crews: [crewed, once].map(([status, { crews, ...rest }]) => [
      status,
      crews && JSON.parse(crews).map((v) => v.name),
      rest,
    ]),
    free,
    stayed,
    asked,
    left: await heading(),
  };
});
await step("booked", async () => {
  // A price that changed after the order was made.
  const { products } = await load(),
    chair = products.find((p) => p.name === "Chair"),
    sum = () => dialog.locator(".sumTotal").innerText(),
    edit = async () => {
      await order(orders.priced);
      await tap("Edit order");
      await dialog.getByText("This order keeps the prices").waitFor();
    };
  await save({ ...chair, op: "product", rate: 900 });
  try {
    await edit();
    const note = await dialog.locator(".payNote").innerText(),
      kept = await sum();
    await press("Use today’s prices");
    const today = await sum();
    await press("Keep the saved prices");
    const back = await sum();
    await press("Save order");
    await dialog.waitFor({ state: "detached" });
    const total = async () => {
      await order(orders.priced);
      // With its cents there, and without them in the form.
      const all = await sheet.locator(".orderTotal dd").innerText();
      return "Total\n" + all.replace(/\.00$/, "");
    };
    const saved = await total();
    await edit();
    await press("Use today’s prices");
    await press("Save order");
    await dialog.waitFor({ state: "detached" });
    const after = await total();
    return { note, kept, today, back, saved, after };
  } finally {
    // The steps after this one count with the price from before.
    await save({ ...chair, op: "product" });
  }
});
await step("paper", async () => {
  // What comes out of the printer, on both papers and from wherever the page is scrolled.
  const sheets = {},
    print = async (name) => {
      await page.evaluate(() => {
        const e = document.querySelector("dialog[open]") || document.body;
        e.scrollTo(0, e.scrollHeight);
        scrollTo(0, document.body.scrollHeight);
      });
      for (const [size, format, margin] of [
        ["letter", "Letter", "0.4in"],
        ["a4", "A4", "1cm"],
      ])
        sheets[name + " " + size] = (
          await page.pdf({
            format,
            margin: {
              top: margin,
              bottom: margin,
              left: margin,
              right: margin,
            },
          })
        ).toString("base64");
    };
  await order(orders.long);
  await print("order");
  await unfold("Documents");
  await tap("Create invoice");
  await page.getByText("Invoice created").first().waitFor();
  await order(orders.long);
  await unfold("Documents");
  await tap("Packing slip");
  await dialog.getByRole("checkbox").first().waitFor();
  await print("slip");
  await open("Documents");
  await page
    .getByRole("button", { name: /^Invoice #/ })
    .first()
    .click();
  const says = await dialog.getByText("Finalizing emails it").innerText();
  await print("invoice");
  await press("Finalize and email");
  await page.getByText("Finalized and emailed to").first().waitFor();
  // The last button of the row opens the paper, so all of it is read.
  const row = page.locator("tbody tr", { hasText: "Finalized" }).first();
  const status = await row.innerText(),
    figures = await page.locator(".figures > *").allInnerTexts();
  // On a phone the rows are cards, and no page of these is wider than the phone.
  const wide = {};
  await page.setViewportSize({ width: 390, height: 844 });
  for (const n of ["Documents", "Inventory", "Customers", "Reports"]) {
    await open(n);
    wide[n] = await page.evaluate(() => {
      const row = document.querySelector("table.cards tbody tr");
      return [
        document.documentElement.scrollWidth - innerWidth,
        row.getBoundingClientRect().height > 60,
        !document.querySelector("table.cards thead").checkVisibility({
          visibilityProperty: true,
        }) || document.querySelector("table.cards thead").offsetWidth <= 1,
      ];
    });
  }
  // Nor with the longest word on how the store stands, on the narrowest phone.
  await page.setViewportSize({ width: 320, height: 640 });
  const head = await page.evaluate(() => {
    const live = document.querySelector("main > header .live");
    [...live.childNodes].find((n) => n.nodeType === 3).data = "Not published";
    return document.documentElement.scrollWidth - innerWidth;
  });
  await page.setViewportSize({ width: 1360, height: 900 });
  return { says, sheets, status, figures, wide, head };
});
// A table shows its last column without scrolling, also with a long name, two days with their
// times and a long status in it, and on a phone the name stays beside the initials.
await step("fits", async () => {
  await open("Documents");
  const sides = await page
    .getByRole("table")
    .evaluate((e) =>
      [...e.querySelectorAll("tr")]
        .slice(0, 2)
        .map((row) => getComputedStyle(row.cells[3]).textAlign),
    );
  await open("Orders");
  const table = page.locator("table.orders").first();
  await table.waitFor();
  const over = [];
  for (const width of [1501, 1440, 1360, 1024]) {
    await page.setViewportSize({ width, height: 900 });
    over.push(
      await table.evaluate((e) => {
        const row = e.tBodies[0].rows[0],
          write = (cell, text) => {
            const node = [...row.cells[cell].childNodes].filter(
              (n) => n.nodeType === 3,
            );
            node.forEach((n, i) => (n.data = i ? "" : text));
          };
        row.querySelector(".name").textContent =
          "#1042 · Old Palm Homeowners Association";
        write(1, "Dec 23 – Jan 24");
        const [went, paid] = row.querySelectorAll(".pill");
        went.textContent = "Hand-over not marked";
        paid.textContent = "Deposit not released";
        write(4, "$11,056.80");
        row.querySelector(".small").textContent = "Review deposit";
        return e.parentElement.scrollWidth - e.parentElement.clientWidth;
      }),
    );
  }
  // On a phone an order is a card: nothing is cut or stands outside, and its button is as wide as
  // the card.
  const cards = [];
  for (const width of [430, 340, 320]) {
    await page.setViewportSize({ width, height: 900 });
    cards.push(
      await table.evaluate((e) => {
        const row = e.tBodies[0].rows[0],
          box = row.getBoundingClientRect(),
          out = [...row.querySelectorAll("*")].filter((v) => {
            const at = v.getBoundingClientRect();
            return (
              at.right > box.right + 0.5 || v.scrollWidth > v.clientWidth + 1
            );
          }),
          step = row.querySelector(".small").getBoundingClientRect();
        return [
          out.filter((v) => getComputedStyle(v).display !== "inline").length,
          step.width > box.width - 40 && step.height >= 44,
        ];
      }),
    );
  }
  // The other lists beside the menu, with names as long as a school or a tent has.
  const lists = {},
    long = {
      Inventory: ["Wedding tent with lights, 40 × 60 ft", "Tents and lights"],
      Customers: [
        "Old Palm Homeowners Association",
        "susan.keller@example.com",
      ],
      Coupons: ["WELCOME10"],
    };
  for (const [name, words] of Object.entries(long)) {
    await page.setViewportSize({ width: 1360, height: 900 });
    await open(name);
    const rows = page.locator(".scroll table").first();
    await rows.waitFor();
    lists[name] = [];
    for (const width of [1280, 1181, 1024, 768]) {
      await page.setViewportSize({ width, height: 900 });
      lists[name].push(
        await rows.evaluate((e, words) => {
          const [cell, phone] = e.tBodies[0].rows[0].cells,
            link = cell.querySelector(".link"),
            box = e.parentElement;
          [link, cell.querySelector("small")].forEach(
            (v, i) => v && words[i] && (v.textContent = words[i]),
          );
          if (words[1]?.includes("@")) phone.textContent = "(770) 555-0133";
          // A word on two lines has two boxes.
          const broken = [...link.textContent.matchAll(/\S+/g)].filter((w) => {
            const at = document.createRange();
            at.setStart(link.firstChild, w.index);
            at.setEnd(link.firstChild, w.index + w[0].length);
            return at.getClientRects().length > 1;
          });
          return [box.scrollWidth - box.clientWidth, broken.length];
        }, words),
      );
    }
  }
  await page.setViewportSize({ width: 1360, height: 900 });
  return { sides, over, cards, lists };
});
// Names, words and amounts longer than anybody has them move no page sideways and are not cut.
await step("long", async () => {
  await page.route(url + "/api", async (route) => {
    const response = await route.fetch(),
      d = await response.json();
    const large = d.orders?.find((o) => o.id === orders.long);
    if (large) large.adjust = (large.adjust || 0) + 1e8;
    for (const p of d.people || [])
      p.name = "Wolfeschlegelsteinhausenbergerdorff-Montgomery";
    for (const c of d.settings.crews || [])
      c.name = "Transportfahrzeuggespann Montgomery";
    d.settings.words = {
      ...d.settings.words,
      person: "Vertragspartnerin",
      people: "Vertragspartnerinnen",
      booking: "Veranstaltung",
      bookings: "Veranstaltungen",
    };
    await route.fulfill({ response, json: d });
  });
  const seen = {};
  for (const [name, show] of [
    ["Overview", () => open("Overview")],
    ["Orders", () => open("Orders")],
    ["order", () => order(orders.long)],
  ]) {
    await page.setViewportSize({ width: 1360, height: 900 });
    await show();
    seen[name] = [];
    for (const width of [1360, 1024, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 900 });
      seen[name].push(
        await page.evaluate(() => {
          const amounts = [
            ...document.querySelectorAll(".figure strong, .orderCard dd"),
          ].filter((e) => e.checkVisibility() && /\d/.test(e.textContent));
          return [
            document.documentElement.scrollWidth - innerWidth,
            amounts.some((e) => /\$1,\d{3},\d{3}/.test(e.textContent)),
            amounts.filter((e) => {
              const box = e.getBoundingClientRect(),
                at = document.createRange();
              at.selectNodeContents(e);
              return (
                at.getClientRects().length > 1 ||
                at.getBoundingClientRect().right > box.right + 0.5
              );
            }).length,
          ];
        }),
      );
    }
  }
  await page.unroute(url + "/api");
  await page.setViewportSize({ width: 1360, height: 900 });
  await open("Overview");
  return seen;
});
await step("over", async () => {
  const deposit = () => dialog.getByText("Plus a refundable deposit").count(),
    held = () => sheet.getByText("Refundable, separate from").count();
  await order(orders.done);
  const out = await held();
  await tap("Return equipment");
  await press("Save count");
  await closed();
  await order(orders.done);
  const done = await held(),
    box = sheet.locator("#order-deposit"),
    late = [plain(await box.innerText())];
  // One can still be taken then, for what came up since.
  await box.getByRole("button", { name: "Record deposit" }).click();
  await press("Record deposit");
  await closed();
  await box.getByRole("button", { name: "Release deposit" }).waitFor();
  late.push(plain(await box.innerText()));
  await box.getByRole("button", { name: "Release deposit" }).click();
  await box.getByRole("button", { name: "Record deposit" }).waitFor();
  // The card let go of it by itself: the email about that sends its owner here.
  await page.route(url + "/api", async (route) => {
    const response = await route.fetch(),
      d = await response.json();
    d.orders.find((o) => o.id === orders.done).holdLapsed = "2026-05-04";
    await route.fulfill({ response, json: d });
  });
  await order(orders.done);
  const lapsed = [
    await box.getByRole("alert").allInnerTexts(),
    await box.getByRole("button").allInnerTexts(),
  ];
  await page.unroute(url + "/api");
  await order(orders.done);
  await unfold("Documents");
  await tap("Create invoice");
  await page.getByText("Invoice created").first().waitFor();
  await open("Documents");
  await page
    .getByRole("button", { name: /^Invoice #/ })
    .first()
    .click();
  await dialog.locator(".sumTotal").waitFor();
  const invoice = await deposit();
  await open("Schedule");
  const days = {};
  for (const name of ["Rope", "Flag"]) {
    const row = page.locator(".track", {
      has: page.getByRole("button", { name, exact: true }),
    });
    await row.waitFor();
    days[name] = await row.locator(".event").count();
  }
  await open("Reports");
  await page
    .getByLabel("Report", { exact: true })
    .selectOption({ label: "Item performance" });
  const charged = await page
    .locator("main tr", { hasText: "Stage" })
    .locator("td")
    .allInnerTexts();
  return { out, done, late, lapsed, invoice, days, charged };
});
await step("sums", async () => {
  // Each line of the bill, as [what, cents], and the total below them.
  const bill = async (box) => ({
    rows: await box.locator("dl").first().locator("div").allInnerTexts(),
    total: await box.locator(".sumTotal h2").innerText(),
  });
  await order(orders.kept);
  const saved = {
    rows: await sheet.locator("#order-payment .part").allInnerTexts(),
    total: await sheet.locator(".orderTotal dd").innerText(),
  };
  await unfold("Documents");
  await tap("Create invoice");
  await page.getByText("Invoice created").first().waitFor();
  await open("Documents");
  await page
    .getByRole("button", { name: /^Invoice #/ })
    .first()
    .click();
  const invoice = await bill(dialog);
  await open("Reports");
  await page
    .getByLabel("Report", { exact: true })
    .selectOption("Order balances");
  const row = page.locator("main tr", { hasText: "Tess" }),
    report = await row.locator("td").allInnerTexts();
  // The order changes after the draft was made: that draft is not one to send.
  await save({ op: "charge", id: orders.kept, name: "Late", amount: 500 });
  await open("Documents");
  await page
    .getByRole("button", { name: /^Invoice #/ })
    .first()
    .click();
  const [old] = await dialog.getByText("The order was changed").allInnerTexts(),
    ends = dialog.getByRole("button", { name: /draft|^Final/ });
  return { saved, invoice, report, old, ends: await ends.allInnerTexts() };
});
await step("twoRecords", async () => {
  await open("Customers");
  await page.getByRole("button", { name: "Moe Second" }).click();
  const note = dialog.getByRole("status").filter({ hasText: "account" }),
    field = (name) => dialog.locator(`[name=${name}]`).inputValue(),
    said = await note.locator("span").innerText();
  await press("Open that record");
  await page.waitForFunction(
    () =>
      [...document.querySelectorAll("dialog[open] [name=name]")].at(-1)
        ?.value === "Moe First",
  );
  return {
    note: said,
    name: await field("name"),
    discount: await field("discount"),
    after: await note.count(),
  };
});
await step("files", async () => {
  // As a spreadsheet gets them.
  const saved = async (name) => {
    const [file] = await Promise.all([
      page.waitForEvent("download"),
      page.getByRole("button", { name }).first().click(),
    ]);
    return readFile(await file.path(), "utf8");
  };
  await open("Customers");
  const customers = await saved("Export customers");
  await open("Reports");
  const report = page.getByLabel("Report", { exact: true }),
    shown = () => page.locator("main table").innerText();
  await report.selectOption("Payments");
  const payments = [await saved("Export report"), await shown()];
  await report.selectOption("Order balances");
  return {
    customers,
    payments,
    balances: [await saved("Export report"), await shown()],
    paid: (await load()).orders.reduce((n, o) => n + o.paid, 0),
  };
});
await step("console", async () => {
  const asked = [],
    answer = (yes) =>
      page.once("dialog", (v) => {
        asked.push(v.message());
        return yes ? v.accept() : v.dismiss();
      }),
    heading = () => page.locator("#step h2").innerText(),
    next = () => page.getByRole("button", { name: "Next step" }).click();
  await blank();
  await page.goto(url + "/console#Setup");
  await page.getByLabel("Business phone").waitFor();
  const from = await heading();
  await page.getByLabel("Business phone").fill("555 0123");
  answer(false);
  await next();
  const stayed = [
    await heading(),
    await page.getByLabel("Business phone").inputValue(),
  ];
  answer(true);
  await next();
  const left = await heading();
  // The launch review of a store that misses two things.
  await page.route(url + "/business", async (route) => {
    const response = await route.fetch(),
      d = await response.json();
    if (route.request().postDataJSON()?.op === "preflight")
      d.preflight = ["Operating days", "Test booking"];
    await route.fulfill({ response, json: d });
  });
  await blank();
  await page.goto(url + "/console#Launch");
  await page.getByRole("button", { name: "Check launch readiness" }).click();
  const missing = await page
    .getByRole("status")
    .filter({ hasText: "Still needed" })
    .innerText();
  const done = await page.getByText("Launch review complete").count();
  await page.getByRole("button", { name: "Test booking" }).click();
  const there = await heading();
  await page.unroute(url + "/business");
  return { from, stayed, left, asked, missing, done, there };
});
await step("told", async () => {
  // What the pages say about themselves.
  await order(orders.long);
  await tap("Cancel order");
  const rain = await dialog.getByText("Give a rain check").innerText();
  await open("Coupons");
  await page.getByRole("button", { name: "New coupon" }).first().click();
  const coupon = [
    await dialog.getByLabel("First rental day").count(),
    await dialog.getByText("whenever somebody books").count(),
  ];
  await open("Inventory");
  await page.getByRole("button", { name: "Bundles" }).click();
  const bundle = await page
    .getByText("Your store does not list it by itself")
    .count();
  await open("Emails");
  const offers = await page
    .getByText("nobody gets more than one a week")
    .innerText();
  await open("Settings");
  return {
    rain,
    coupon,
    bundle,
    offers,
    tax: await page.getByText("Some places tax delivery").count(),
    states: await page.getByText(/\bstate('s|s)? tax/i).count(),
  };
});
await step("currency", async () => {
  // The first look at the business profile, from London.
  const { context, page: uk } = await start({
    viewport: { width: 1360, height: 900 },
    extraHTTPHeaders: { Origin: url },
    timezoneId: "Europe/London",
  });
  await context.addCookies(cookies);
  let count = 0;
  await uk.route(url + "/business", async (route) => {
    const response = await route.fetch(),
      d = await response.json();
    Object.assign(d, { count, orders: 0, zone: "" });
    d.config.setup = false;
    await route.fulfill({ response, json: d });
  });
  const money = uk.getByLabel("Rental currency"),
    visit = async () => {
      await uk.goto("about:blank");
      await uk.goto(url + "/console#Setup");
      await money.waitFor();
      return [
        await money.inputValue(),
        await money.isDisabled(),
        await uk.locator("label", { has: money }).locator("small").innerText(),
      ];
    };
  const first = await visit();
  await uk.getByLabel("Time zone").selectOption("America/Toronto");
  const moved = await money.inputValue();
  await money.selectOption("EUR");
  await uk.getByLabel("Time zone").selectOption("Europe/London");
  const chosen = await money.inputValue();
  count = 1;
  return { first, moved, chosen, locked: await visit() };
});
await step("viewer", async () => {
  // The same store as a viewer gets it. What the server refuses is tested elsewhere.
  const offers = async () => {
    const seen = {};
    for (const tab of ["Orders", "Inventory", "Customers"]) {
      await open(tab);
      seen[tab] = (
        await page.locator("main").getByRole("button").allInnerTexts()
      ).filter((t) => /^(New|Import)/.test(t.trim()));
    }
    await open("Settings");
    seen.Settings = await page
      .getByRole("button", { name: "Save settings" })
      .count();
    // What can be typed in there.
    seen.fields = await page
      .locator("main form")
      .evaluate(
        (f) =>
          [...f.elements].filter(
            (e) => !e.disabled && e.name && e.type !== "hidden",
          ).length,
      );
    return seen;
  };
  const owner = await offers();
  await page.route(url + "/api", async (route) => {
    const response = await route.fetch(),
      d = await response.json();
    d.workspace.kind = "Viewer";
    await route.fulfill({ response, json: d });
  });
  const viewer = await offers(),
    why = await page.getByText("Only the owner can change").innerText();
  await page.unroute(url + "/api");
  return { owner, viewer, why };
});
await step("keyboard", async () => {
  const { page: shop } = await start({ viewport: { width: 390, height: 844 } });
  await shop.goto(store, { waitUntil: "networkidle" });
  await shop.getByRole("button", { name: /^Add / }).first().focus();
  await shop.keyboard.press("Enter");
  await shop.waitForTimeout(300);
  const added = await focused(shop);
  await shop.getByRole("button", { name: /^Cart/ }).click();
  const cart = shop.locator(".checkout"),
    // A press on the button of a step, and where the keyboard is in the next one.
    on = async (name, next) => {
      await cart.getByRole("button", { name }).focus();
      await shop.keyboard.press("Enter");
      await shop.getByRole("heading", { name: next }).waitFor();
      await shop.waitForTimeout(300);
      return focused(shop);
    };
  await cart.getByRole("heading", { level: 1 }).waitFor();
  await shop.waitForTimeout(300);
  const steps = [await focused(shop)];
  steps.push(await on("Continue to details", "Booking details"));
  // The first thing that is missing is where the keyboard goes on.
  await cart.getByRole("button", { name: "Review & confirm" }).click();
  await shop.waitForTimeout(300);
  const missing = await shop.evaluate(() => [
    document.activeElement.name,
    document.activeElement.getAttribute("aria-invalid"),
    document.getElementById(
      document.activeElement.getAttribute("aria-describedby"),
    )?.innerText,
  ]);
  await cart.getByLabel("Full name").fill("Kay Keys");
  await cart.getByLabel("Email").first().fill(email);
  steps.push(await on("Review & confirm", "Review & confirm"));
  return {
    ...{ added, steps, missing },
    sent: await on("Request booking", /received/),
  };
});
await step("ended", async () => {
  const told = page.locator("main p.danger", { hasText: "free trial ended" }),
    seen = {};
  for (const tab of ["Overview", "Orders", "Settings"]) {
    await open(tab);
    seen[tab] = [
      await told.count(),
      await page
        .locator("main")
        .getByRole("button", { name: /^(New order|Save settings)$/ })
        .count(),
    ];
  }
  // An order offers no card payment that Relay would refuse, and says what is in the way.
  await open("Orders");
  await (await listed(orders.long)).click();
  await sheet.getByRole("heading", { level: 1 }).waitFor();
  const card = [
    plain(await sheet.locator("#order-confirm").innerText()),
    await sheet.getByRole("button", { name: /card|payment link/i }).count(),
  ];
  await open("Settings");
  const links = await told
    .getByRole("link")
    .evaluateAll((all) => all.map((e) => e.getAttribute("href")));
  await page.goto(url + "/console#Launch");
  await page.getByRole("heading", { name: "Launch" }).waitFor();
  const setup = await page.locator("#step").innerText(),
    step = await page.locator(".wizard progress").getAttribute("value");
  const shop = [];
  for (const at of [store, store.replace("/?store=", "/store?shop=")]) {
    const { page: visitor } = await start({
      viewport: { width: 390, height: 844 },
    });
    await visitor.goto(at, { waitUntil: "networkidle" });
    shop.push(await visitor.locator("main").innerText());
  }
  return { seen, card, links, setup, step, shop };
});
// What still goes out then, on the owner's phone: on every page and under Business.
await step("stopped", async () => {
  const { context, page: phone } = await start({
    viewport: { width: 390, height: 844 },
    extraHTTPHeaders: { Origin: url },
  });
  await context.addCookies(cookies);
  const going = phone.locator(".going"),
    wide = () =>
      phone.evaluate(() => document.documentElement.scrollWidth - innerWidth),
    asked = [];
  phone.on("dialog", (d) => (asked.push(d.message()), d.accept()));
  await phone.goto(url + "/#Orders");
  await going.waitFor();
  const seen = [await going.innerText(), await wide()];
  await phone.goto(url + "/console");
  await going.waitFor();
  const business = [await going.innerText(), await wide()];
  await going.getByRole("button", { name: /^Take it back/ }).click();
  await going.getByRole("status").waitFor();
  const back = await going.innerText();
  await going.getByRole("button", { name: /^Stop it/ }).click();
  await phone.getByText("is stopped.").waitFor();
  const stopped = await going.innerText();
  await phone.goto(url + "/#Orders");
  await phone.locator("main p.danger").waitFor();
  await phone.waitForLoadState("networkidle");
  return { seen, business, asked, back, stopped, left: await going.count() };
});
// The owner of a store that Relay suspended has one page, and Business.
await step("halted", async () => {
  const { context, page: phone } = await start({
      viewport: { width: 390, height: 844 },
      extraHTTPHeaders: { Origin: url },
    }),
    main = phone.locator("main");
  await context.addCookies(cookies);
  await phone.goto(url + "/#Orders");
  await main.getByText("Relay has suspended your store.").waitFor();
  const seen = await main.innerText(),
    link = await main.getByRole("link").getAttribute("href");
  await phone.goto(url + link);
  await phone.getByRole("button", { name: "Submit request" }).waitFor();
  await phone.goto(url + "/");
  await phone.getByRole("button", { name: "Sign out" }).click();
  await phone.getByLabel("Password").waitFor();
  return { seen, link, out: await main.innerText() };
});
// The store on a phone. Every step has a tab of its own, some of a store with other
// `settings`, or at another moment, `now`. It can also be the page of a computer that is
// `wide`, or the store inside another website (`framed`).
const visit = async (
    settings,
    now,
    change = () => {},
    { wide, framed } = {},
  ) => {
    const { page: tab, context } = await start({
      viewport: { width: wide || 390, height: 844 },
    });
    if (now) await tab.clock.setFixedTime(now);
    if (settings)
      await tab.route(url + "/api?shop*", async (route) => {
        if (route.request().method() !== "GET") return route.continue();
        const response = await route.fetch(),
          d = await response.json();
        Object.assign(d.settings, settings);
        change(d);
        await route.fulfill({ response, json: d });
      });
    await tab.route(url + "/framed", (route) =>
      route.fulfill({
        contentType: "text/html",
        body: `<body style="margin:0"><iframe src="${store}" style="border:0;width:100%;height:800px"></iframe>`,
      }),
    );
    await tab.goto(framed ? url + "/framed" : store, {
      waitUntil: "networkidle",
    });
    const shop = framed ? tab.frames()[1] : tab,
      // What opens over the page, such as the calendar, and the steps of a booking.
      cart = shop.getByRole("dialog"),
      box = shop.locator(".checkout"),
      field = (name) =>
        box.getByLabel(name === "Phone" ? /^Phone/ : name, { exact: true }),
      go = (name) => box.getByRole("button", { name }).click(),
      details = async () => {
        await go("Continue to details");
        await field("Full name").waitFor();
      },
      last = async () => {
        await go("Review & confirm");
        await box.locator(".coUnder").waitFor();
      };
    return {
      shop,
      ...{ context, cart, box, field, go, details, last },
      add: () =>
        shop.getByRole("button", { name: "Add Chair", exact: true }).click(),
      review: () => shop.getByRole("button", { name: /^Cart/ }).click(),
      // From the cart to the request, for somebody who fills in only this.
      book: async (name, email) => {
        await details();
        await field("Full name").fill(name);
        await field("Email").fill(email);
        await last();
        await go("Request booking");
      },
      many: (n) => field("How many Chair").fill(String(n)),
      said: () => box.locator("#coupon-said").innerText(),
      sum: () => box.locator(".coSums").innerText(),
      // From the first step to the second: how many, and who.
      typed: async () => [
        await field("How many Chair").inputValue(),
        ...(await details(), []),
        ...(await Promise.all(
          ["Full name", "Email", "Phone", "Delivery address"].map((name) =>
            field(name).inputValue(),
          ),
        )),
        await box.locator("[name=note]").inputValue(),
      ],
    };
  },
  // "Cart (2), $90 before tax"
  inCart = (shop) =>
    // Out of sight while a dialog is open.
    shop
      .getByRole("button", { name: /^Cart/, includeHidden: true })
      .getAttribute("aria-label"),
  // A screen of the phone, by its name in the bar at the bottom.
  turn = async (shop, name) => {
    await shop
      .getByRole("navigation", { name: "Main" })
      .getByRole("link", { name })
      .click();
    await rested(shop);
  },
  rested = (shop) => shop.waitForTimeout(700),
  // The first day somebody can have, chosen in the calendar.
  days = async (shop) => {
    await shop
      .getByRole("button", { name: /^(Edit|Check avail)/ })
      .first()
      .click();
    const box = shop.getByRole("dialog");
    await box.locator("[data-day]:not([aria-disabled=true])").first().click();
    await box.getByRole("button", { name: /^See available/ }).click();
    await box.waitFor({ state: "detached" });
    await rested(shop);
  },
  mine = {
    name: "Gwen Hale",
    phone: "+1 727 555 0140",
    address: "5 Bay St",
    note: "Ring twice",
  };
await step("kept", async () => {
  const v = await visit({ terms: "Keep it clean." }),
    { shop, box, field } = v,
    open = () => box.count(),
    title = () => box.getByRole("heading", { level: 1 }).innerText();
  await shop.evaluate(() => (window.same = true));
  await v.add();
  await v.review();
  await box.waitFor();
  // The cart opens at its top, with the keyboard at its name.
  const top = await shop.evaluate(() => [
    scrollY,
    document.activeElement.innerText,
  ]);
  await v.many(12);
  await v.details();
  await field("Full name").fill(mine.name);
  await field("Email").fill("gwen-" + email);
  await field("Phone").fill(mine.phone);
  await box.locator(".chip", { hasText: "Delivery · " }).click();
  await field("Delivery address").fill(mine.address);
  await box.locator("[name=note]").fill(mine.note);
  // The arrow goes a step back, and from the first one to the store.
  await v.go("Back");
  await field("How many Chair").waitFor();
  const steps = [await title()];
  await v.go("Back");
  await box.waitFor({ state: "detached" });
  await v.review();
  const again = await v.typed();
  await shop.goBack();
  await field("How many Chair").waitFor();
  steps.push(await title());
  await shop.goBack();
  await box.waitFor({ state: "detached" });
  const back = [
    await open(),
    await shop.evaluate(() => !!window.same),
    shop.url() === store,
  ];
  await v.review();
  await v.details();
  // A step has an address of its own, so a reload stays in it.
  await shop.reload({ waitUntil: "networkidle" });
  await field("Full name").waitFor();
  const at = new URL(shop.url()).searchParams.get("view");
  await v.go("Back");
  await field("How many Chair").waitFor();
  const reload = await v.typed();
  // The last step comes back too, and nobody agreed to anything meanwhile. A pickup needs no
  // postal code, which this store may ask for by now.
  await box.locator(".chip", { hasText: "Pickup · " }).click();
  await v.last();
  await box.getByLabel(/I accept/).check();
  await shop.reload({ waitUntil: "networkidle" });
  await box.locator(".coUnder").waitFor();
  const ticked = await box.getByLabel(/I accept/).isChecked();
  // Nothing of it is anywhere that outlives the tab.
  const { origins } = await v.context.storageState();
  return {
    ...{ top, steps, again, back, at, reload, ticked },
    left: JSON.stringify(origins).includes("Gwen"),
  };
});
await step("coupon", async () => {
  const v = await visit(),
    { box, field } = v,
    code = field("Coupon code"),
    until = (text) => box.locator("#coupon-said", { hasText: text }).waitFor();
  await v.add();
  await v.review();
  await v.many(4);
  await v.go("Add a coupon code");
  await code.fill("spring15");
  await code.press("Enter");
  await until("missing");
  const few = await v.said(),
    booked = await v.shop.getByRole("heading", { name: /received/ }).count();
  await v.many(10);
  await until("applied");
  const enough = [await v.said(), await v.sum()];
  await v.many(12);
  await box.locator(".coSums", { hasText: "−$9" }).waitFor();
  const more = [await v.said(), await v.sum()];
  await v.many(6);
  await until("missing");
  const less = [await v.said(), await v.sum(), await code.inputValue()];
  // Going on all the same, the store's answer stands beside the code, and the keyboard is there.
  await v.go("Continue to details");
  await v.shop.waitForTimeout(1200);
  return {
    few,
    booked,
    enough,
    more,
    less,
    sent: [await v.said(), await focused(v.shop), await code.inputValue()],
    refresh: await v.shop.getByRole("button", { name: "Refresh" }).count(),
  };
});
await step("days", async () => {
  // Half past three in the afternoon at the store, which closes at six and tomorrow.
  const noon = new Date();
  noon.setUTCHours(17, 0, 0, 0);
  const wall = new Intl.DateTimeFormat("en-US", {
      timeZone: "America/New_York",
      hour: "numeric",
      hourCycle: "h23",
    }).format(noon),
    now = new Date(+noon + (15.5 - wall) * 3600000),
    tomorrow = new Date(+now + 86400000),
    week = [0, 1, 2, 3, 4, 5, 6].filter((n) => n !== tomorrow.getUTCDay()),
    { shop } = await visit(
      { week, clock: true, opens: "08:00", closes: "18:00" },
      now,
      undefined,
      { wide: 1024 },
    );
  const when = shop.locator(".when"),
    from = when.getByLabel("Pickup time"),
    alert = when.getByRole("alert"),
    first = [await from.inputValue(), await alert.count()];
  await from.fill("10:00");
  const early = await alert.innerText();
  await from.fill("16:00");
  const day = tomorrow.toISOString().slice(0, 10);
  await when.getByLabel("Pickup", { exact: true }).fill(day);
  return {
    first,
    early,
    closed: await alert.innerText(),
    // With the look of the iPhone a box is wider than its place and covers the next one.
    looks: await when
      .locator("input:is([type=date], [type=time])")
      .evaluateAll((all) => all.map((e) => getComputedStyle(e).appearance)),
    facts: (await shop.locator(".facts li").allInnerTexts()).map((t) =>
      t.trim(),
    ),
    tomorrow: tomorrow.toUTCString().slice(0, 3),
  };
});
// What only an iPhone does wrong, by its cause: this browser shows none of it by itself.
await step("iphone", async () => {
  const phone = await start({
      viewport: { width: 390, height: 664 },
      hasTouch: true,
      isMobile: true,
      extraHTTPHeaders: { Origin: url },
    }),
    p = phone.page,
    box = p.locator("dialog[open]").last(),
    tab = async (name) => {
      await blank(p);
      await p.goto(url + "/#" + name);
      await p
        .getByRole("heading", {
          name: name === "Overview" ? /^Good / : name,
          level: 1,
        })
        .waitFor();
    },
    wrong = [],
    // Lists, days and times that still have the iPhone's own look, or are too low for a finger.
    fields = async (where) =>
      wrong.push(
        ...(await p
          .locator(
            "select, input:is([type=date], [type=time], [type=datetime-local])",
          )
          .evaluateAll((all, where) => {
            for (const v of document.querySelectorAll("details")) v.open = true;
            return all
              .filter((e) => e.checkVisibility())
              .filter(
                (e) =>
                  getComputedStyle(e).appearance !== "none" ||
                  // A field in a box: the whole box takes the finger.
                  Math.max(
                    e.getBoundingClientRect().height,
                    e.closest("label.box, .boxes label:not(.check)")
                      ?.offsetHeight || 0,
                  ) < 43.5,
              )
              .map(
                (e) => where + " " + (e.name || e.getAttribute("aria-label")),
              );
          }, where)),
      );
  await phone.context.addCookies(cookies);
  for (const name of ["Orders", "Reports", "Emails", "Settings"]) {
    await tab(name);
    await p.waitForTimeout(300);
    await fields(name);
  }
  // Nothing sticks out at the side: the whole page would move, and a dialog be as wide as that.
  for (const name of ["Emails", "Settings", "Coupons", "Connections"]) {
    await tab(name);
    await p.waitForTimeout(300);
    const wide = await p.evaluate(() => document.documentElement.scrollWidth);
    if (wide > p.viewportSize().width) wrong.push(name + " is wider");
  }
  await tab("Settings");
  // What the iPhone's own style sheet says, below every rule of the page.
  const faded = await p.evaluate(() => {
    document.head.insertAdjacentHTML(
      "afterbegin",
      "<style>@layer { input:disabled, textarea:disabled { opacity: 0.4 } }</style>",
    );
    const form = document.querySelector("main form"),
      look = (k) => getComputedStyle(form.querySelector(k)).opacity;
    form.insertAdjacentHTML(
      "beforeend",
      "<fieldset disabled><input class=a /><textarea class=b></textarea></fieldset>",
    );
    return [look(".a"), look(".b")];
  });
  await tab("Inventory");
  await p.getByRole("button", { name: "Chair", exact: true }).click();
  await box.getByRole("button", { name: "Save item" }).waitFor();
  await fields("item");
  // A finger beside the dialog moves nothing behind it.
  await p.evaluate(() => (document.body.style.minHeight = "4000px"));
  const at = () => p.evaluate(() => Math.round(scrollY)),
    before = await at();
  await p.mouse.move(200, 10);
  await p.mouse.wheel(0, 500);
  await p.waitForTimeout(400);
  const behind = (await at()) - before;
  await box.getByRole("button", { name: "Close" }).click();
  await box.waitFor({ state: "detached" });
  await p.mouse.wheel(0, 500);
  await p.waitForFunction((from) => scrollY > from, before);
  // Safari takes a file that was made in the page after the press, and may ask before.
  await tab("Reports");
  await p.evaluate(() => {
    window.taken = [];
    URL.revokeObjectURL = (v) => taken.push(v);
    const was = setTimeout;
    window.setTimeout = (f, ms, ...rest) =>
      was(() => ((window.waited = ms), f()), Math.min(ms, 50), ...rest);
  });
  await p.getByRole("button", { name: "Export report" }).click();
  await p.waitForFunction(() => taken.length);
  const stays = await p.evaluate(() => waited);
  // On its side its camera and its round corners cover 59px of the page at both ends.
  await p.setViewportSize({ width: 844, height: 390 });
  const cdp = await phone.context.newCDPSession(p);
  await cdp.send("Emulation.setSafeAreaInsetsOverride", {
    insets: { left: 59, right: 59, bottom: 21 },
  });
  const covered = {},
    look = async (name) =>
      (covered[name] = await p.evaluate(() =>
        [
          ...(
            [...document.querySelectorAll("dialog[open]")].at(-1) || document
          ).querySelectorAll("button, a, input, select, h1, h2, b, p, img"),
        ]
          .filter((e) => {
            const r = e.getBoundingClientRect();
            return (
              e.checkVisibility({ visibilityProperty: true }) &&
              // The calendar is moved sideways by itself.
              !e.closest(".offscreen, .veil, .schedule") &&
              r.width > 1 &&
              (r.left < 58.5 || r.right > innerWidth - 58.5)
            );
          })
          .map((e) => e.innerText || e.getAttribute("aria-label") || e.name),
      ));
  await tab("Overview");
  await look("staff");
  await p.getByRole("button", { name: "More" }).click();
  await look("menu");
  await tab("Settings");
  await p.getByRole("button", { name: "Contracts" }).click();
  await box.getByRole("heading").first().waitFor();
  await p.waitForTimeout(300);
  await look("contracts");
  await blank(p).catch(() => {});
  await p.goto(store, { waitUntil: "networkidle" });
  await look("store");
  await p.getByRole("button", { name: "Chair", exact: true }).click();
  // The page of the item, over the whole width of the phone.
  await p.getByRole("heading", { name: "Chair", level: 1 }).waitFor();
  await p.waitForTimeout(300);
  await look("item");
  // Numbers in the text of a page that still changes are not made into links.
  const numbers = await p.evaluate(
    () => document.querySelector('meta[name="format-detection"]')?.content,
  );
  await phone.context.close();
  return { wrong, faded, behind, stays, covered, numbers };
});
// The page of a payment link on the narrowest phone.
await step("payLink", async () => {
  const { page: p, context } = await start({
      viewport: { width: 320, height: 640 },
    }),
    pay = p.getByRole("button", { name: "Pay $13,625.75 by card" }),
    left = p.locator(".totals .total dd");
  let asked = 0;
  await p.route(url + "/pay", (route) => {
    const { op } = route.request().postDataJSON();
    if (op === "balance") asked++;
    return route.fulfill({
      json:
        op === "online"
          ? { url: "#card" }
          : {
              store: "Pages Co",
              id: 7,
              status: "Reserved",
              currency: "USD",
              start: "2030-05-04",
              end: "2030-05-05",
              rows: [],
              options: [1362575],
              total: 1362575,
              paid: 0,
              hold: 0,
              held: 0,
            },
    });
  });
  await p.goto(url + "/balance?store=pages#7.key");
  await pay.waitFor();
  const lines = await left.evaluate(
    (e) =>
      e.getBoundingClientRect().height /
      parseFloat(getComputedStyle(e).lineHeight),
  );
  await pay.click();
  await p.waitForURL(/#card$/);
  const gone = await pay.isDisabled();
  // Safari brings the page back as it was left when somebody goes back from the card page.
  await p.goto(url + "/balance?store=pages#7.key");
  await p.evaluate(() =>
    dispatchEvent(new PageTransitionEvent("pageshow", { persisted: true })),
  );
  await p.waitForTimeout(1500);
  const back = [await pay.isEnabled(), asked];
  await context.close();
  return { lines, gone, back };
});
await step("quoted", async () => {
  // A quote from the store, accepted on the customer's phone.
  const day = (n) =>
      new Date(Date.now() + n * 864e5).toISOString().slice(0, 10),
    send = async (change) => {
      const { workspace, rev } = await load();
      const r = await context.request.post(url + "/api", {
        data: { workspace: workspace.space, rev, ...change },
      });
      return r.json();
    },
    { products } = await load(),
    chair = products.find((p) => p.name === "Chair").id,
    made = await send({
      ...{ op: "order", draft: true, c: people.dev },
      ...{ start: day(45), end: day(46), lines: [{ id: chair, qty: 2 }] },
    }),
    id = Math.max(...made.orders.map((o) => o.id)),
    { quoteLink } = await send({ op: "sendQuote", id, email: false }),
    { page: p, context: phone } = await start({
      viewport: { width: 390, height: 844 },
    }),
    title = p.getByRole("heading", { level: 1 }),
    accept = p.getByRole("button", { name: "Accept quote" }),
    name = p.getByLabel("Full name"),
    tick = p.getByRole("checkbox"),
    at = () => p.evaluate(() => document.activeElement.name);
  // The rental terms of a store that has some.
  await p.route(url + "/pay", async (route) => {
    if (route.request().postDataJSON().op !== "balance")
      return route.continue();
    const response = await route.fetch(),
      d = await response.json();
    d.quote.terms = "Keep it clean.";
    await route.fulfill({ response, json: d });
  });
  const link = new URL(quoteLink);
  await p.goto(url + link.pathname + link.search + link.hash);
  await accept.waitFor();
  const offered = [
    await title.textContent(),
    await p.locator(".pill").innerText(),
    await p.locator(".bookedItems").innerText(),
  ];
  // Nothing is accepted without a name and the tick.
  await accept.click();
  const missing = [await at()];
  await name.fill("Dev");
  await accept.click();
  missing.push(await at());
  // Reading the terms does not accept them.
  await p.getByRole("button", { name: "rental terms" }).click();
  const terms = await p.getByRole("dialog").getByText("Keep it").count();
  await p.keyboard.press("Escape");
  const ticked = [await tick.isChecked()];
  await p.getByText("I accept this quote").click();
  ticked.push(await tick.isChecked());
  await accept.click();
  await p.getByRole("heading", { level: 1, name: /reserved/ }).waitFor();
  const now = [
    await title.textContent(),
    await p.locator(".pill").innerText(),
    await p.evaluate(() => document.activeElement.tagName),
  ];
  await phone.close();
  const { status } = (await load()).orders.find((o) => o.id === id);
  return { id, offered, missing, terms, ticked, now, status };
});
await step("capped", async () => {
  const v = await visit();
  await v.add();
  const many = v.shop.getByLabel("How many Chair"),
    note = v.shop.getByText(/^Only \d+ available$/);
  await many.fill("500");
  await many.blur();
  await v.shop.waitForTimeout(200);
  const left = [await many.inputValue(), await note.innerText()];
  await v.shop.getByRole("button", { name: "Remove Chair" }).click();
  return { left, after: await note.count() };
});
await step("paying", async () => {
  const v = await visit(),
    { shop } = v;
  // Where Stripe's page would be.
  await shop.route(/stripe\.com/, (route) =>
    route.fulfill({ contentType: "text/html", body: "<h1>Card page</h1>" }),
  );
  await v.add();
  await v.review();
  await v.book(mine.name, "pays-" + email);
  const title = shop.getByRole("heading", { name: /received/ }),
    pay = shop.getByRole("button", { name: /^Pay .* by card$/ });
  await title.waitFor();
  const request = await title.textContent();
  await pay.click();
  await shop.getByRole("heading", { name: "Card page" }).waitFor();
  await shop.goBack({ waitUntil: "networkidle" });
  const back = [await title.textContent(), await pay.isEnabled()];
  // Stripe's own way back.
  await shop.goto(store + "&card=canceled", { waitUntil: "networkidle" });
  const canceled = [
      await title.textContent(),
      await pay.isEnabled(),
      await shop.locator('.received [role="status"]').innerText(),
    ],
    name = await shop.evaluate(() =>
      JSON.stringify(sessionStorage).includes("Gwen"),
    );
  const tab = await shop.evaluate(() => ({ ...sessionStorage }));
  // Paid on another device in the meantime: the button does not stay.
  await shop.route("**/pay", (route) =>
    route.fulfill({ json: { message: "Paid." } }),
  );
  await pay.click();
  await title.waitFor({ state: "detached" });
  // From an empty page, or the store would write over it once it has loaded again.
  await shop.route(url + "/empty", (route) =>
    route.fulfill({ contentType: "text/html", body: "" }),
  );
  await shop.goto(url + "/empty");
  await shop.evaluate((v) => Object.assign(sessionStorage, v), tab);
  await shop.goto(store + "&card=received", { waitUntil: "networkidle" });
  const paid = [
    await title.textContent(),
    await shop.getByText("Done: Payment received", { exact: true }).count(),
    await shop.getByRole("button", { name: /^Pay / }).count(),
  ];
  // Going on ends it, and the address says nothing of the payment any more.
  await shop.getByRole("button", { name: "Continue browsing" }).click();
  await title.waitFor({ state: "detached" });
  const after = [
    /card=/.test(shop.url()),
    await shop.locator('[role="status"]', { hasText: "payment" }).count(),
  ];
  return { request, back, canceled, name, paid, after };
});
await step("moved", async () => {
  // Paid at the counter, or from the email, while the tab stays open.
  const v = await visit(),
    { shop } = v,
    title = shop.getByRole("heading", { name: /received/ });
  await v.add();
  await v.review();
  await v.book(mine.name, "moves-" + email);
  await title.waitFor();
  const id = Number((await title.textContent()).match(/#(\d+)/)[1]),
    pays = shop.getByRole("button", { name: /^Pay / }),
    changed = shop.getByRole("heading", { name: `Booking #${id} confirmed` });
  await shop.reload({ waitUntil: "networkidle" });
  const still = [
    await title.count(),
    await pays.count(),
    await changed.count(),
  ];
  await save({ op: "status", id, status: "Reserved" });
  await shop.evaluate(() => window.dispatchEvent(new Event("focus")));
  await changed.waitFor();
  return { still, now: [await title.count(), await pays.count()] };
});
// What the store recommends with an item: a second item and a bundle, with room between them.
await step("advised", async () => {
  const v = await visit({ crossSell: true }, undefined, (d) => {
    const { id } = d.products.find((p) => p.name === "Ladder");
    d.kits = [{ id: "seats", name: "Seats", ids: [id] }];
    Object.assign(
      d.products.find((p) => p.name === "Chair"),
      { related: [id], relatedKits: ["seats"] },
    );
  });
  await v.add();
  await v.review();
  const [first, second] = await Promise.all(
    ["Add Ladder", "Add Seats"].map((name) =>
      v.box.getByRole("button", { name }).boundingBox(),
    ),
  );
  return second.y - first.y - first.height;
});
// A store with 25 items under three headings, one of them with 16.
const stocked = (d) => {
    const chair = d.products.find((p) => p.name === "Chair"),
      made = (category, names, more) =>
        names.map((name, i) => ({
          ...{ ...chair, id: 7000 + made.last++, name, category },
          ...{ description: "", brief: "", ...more },
        }));
    made.last = 0;
    d.products = [
      { ...chair, category: "Seats", brief: "Holds 300 pounds" },
      ...made(
        "Seats",
        Array.from({ length: 15 }, (_, n) => "Bench " + (n + 1)),
      ),
      ...made("Tents", ["Tent, 10 x 10 ft", "Tent, 20 x 20 ft"], {
        // As long as they can be.
        brief:
          "Up to 20 people · needs flat ground, 14 x 14 ft, and an outlet within 50 ft away",
        description: "Four sides and a roof. ".repeat(9).trim(),
        ...{ rate: 125000, basis: "Daily", stock: 2 },
      }),
      ...made("Games", ["Cornhole", "Chess", "Darts", "Hoops", "Bowling"]),
      ...made("Games", ["Marble run"], { description: "For under a tent" }),
      ...made("Games", ["Long game for the whole neighborhood and friends"], {
        ...{ rate: 1050, unit: "person", basis: "Fixed" },
      }),
    ];
  },
  sideways = (shop) =>
    shop.evaluate(
      () =>
        document.documentElement.scrollWidth -
        document.documentElement.clientWidth,
    ),
  // How far a page moves sideways, how much of what a card says stands outside of it, and
  // whether the end of the short facts is there.
  uncut = async (shop, tiles) => [
    await sideways(shop),
    await tiles.evaluateAll((all) => {
      const text = document.createRange();
      return all.flatMap((tile) => {
        const { left, right } = tile.getBoundingClientRect(),
          words = document.createTreeWalker(tile, NodeFilter.SHOW_TEXT),
          out = [];
        while (words.nextNode()) {
          text.selectNodeContents(words.currentNode);
          for (const r of text.getClientRects())
            if (r.width && (r.left < left || r.right > right)) out.push(r);
        }
        return out;
      }).length;
    }),
    await shop
      .getByText(/an outlet within 50 ft away$/)
      .evaluateAll((all) =>
        all.map((e) => e.scrollHeight <= e.clientHeight + 1),
      ),
  ];
// A store with both ways: what keeps somebody from booking keeps nobody from asking, on a phone
// and on a computer. More than there is, days that are full, and a place without a price.
await step("otherWay", async () => {
  const seen = {};
  for (const wide of [390, 1360]) {
    const v = await visit({ quotes: "Beside" }, undefined, undefined, { wide }),
      { box } = v,
      ask = box.getByRole("button", { name: "Ask for a quote instead" }),
      many = v.field("How many Chair");
    await v.add();
    await v.review();
    await many.waitFor();
    const before = await ask.count();
    await many.fill("500");
    await many.blur();
    const kept = await many.inputValue();
    await ask.click();
    await box.locator(".coWay .note").waitFor();
    const at = [
      Number(kept) < 500,
      await many.inputValue(),
      await box.locator(".coWay .note b").innerText(),
      await box.getByRole("alert").count(),
      await sideways(v.shop),
    ];
    await v.details();
    const on = await v.shop.getByRole("heading", { level: 1 }).innerText();
    await v.context.close();
    // Where the store does not go, asking is offered in the second step.
    const far = await visit(
        {
          ...{ quotes: "Beside", delivery: true, areasOnly: true },
          areas: [{ id: "a", name: "Near", codes: ["303"], fee: 1500 }],
        },
        undefined,
        undefined,
        { wide },
      ),
      way = far.box.getByRole("button", { name: "Ask for a quote instead" });
    await far.add();
    await far.review();
    await far.details();
    await far.field("Full name").fill(mine.name);
    await far.field("Email").fill("far-" + email);
    await far.box.locator(".chip", { hasText: "Delivery · " }).click();
    await far.field("Delivery address").fill("1 Far St, Miami, FL 33101");
    await far.field("Postal code").fill("33101");
    await far.go("Review & confirm");
    // It is said once, at the field.
    const said = await far.box.locator(".fault").allInnerTexts(),
      stays = await far.shop.getByRole("heading", { level: 1 }).innerText();
    await way.click();
    await far.last();
    const sends = await far.box
      .getByRole("button", { name: "Send quote request" })
      .count();
    await far.context.close();
    seen[wide] = { before, at, on, said, stays, sends };
  }
  return seen;
});
// Their sign-in ends while they book: what the page showed of them is still in the form.
await step("signedOut", async () => {
  const profile = {
      ...{ id: 1, name: "Gwen Hale", email: "gwen-" + email },
      ...{ phone: mine.phone, address: mine.address, orders: [] },
    },
    seen = {};
  for (const accounts of ["Optional", "Checkout"]) {
    let signedIn = true;
    const v = await visit({ accounts }, undefined, (d) => {
        if (signedIn) d.profile = profile;
      }),
      note = v.box.getByRole("alert").filter({ hasText: "sign-in has ended" });
    await v.add();
    await v.review();
    await v.details();
    const known = await v.field("Full name").inputValue();
    signedIn = false;
    await v.go("Review & confirm");
    if (accounts === "Checkout") {
      await v.box.locator(".coGate").waitFor();
      seen[accounts] = [
        known,
        await note.innerText(),
        await v.box.locator(".coGate button").innerText(),
      ];
    } else {
      await v.box.locator(".coUnder").waitFor();
      const told = await note.innerText();
      await v.go("Back");
      const fields = await Promise.all(
        ["Full name", "Email", "Phone"].map((n) => v.field(n).inputValue()),
      );
      await v.last();
      await v.go("Request booking");
      const title = v.shop.getByRole("heading", { name: /received/ });
      await title.waitFor();
      const id = Number((await title.textContent()).match(/#(\d+)/)[1]),
        d = await load(),
        o = d.orders.find((o) => o.id === id),
        who = d.people.find((p) => p.id === o.c);
      seen[accounts] = [known, told, fields, [who.name, who.email]];
    }
    await v.context.close();
  }
  return seen;
});
// The store stops taking bookings while somebody fills in the form: they read it there.
await step("closedMid", async () => {
  let closed = false;
  const v = await visit(),
    { shop } = v;
  await v.add();
  await v.review();
  await v.details();
  await v.field("Full name").fill(mine.name);
  await v.field("Email").fill("mid-" + email);
  await shop.route(url + "/api?shop*", (route) =>
    route.fulfill({
      status: 403,
      json: {
        error: "This store does not take bookings now.",
        closed: { name: "Pages Co" },
      },
    }),
  );
  await v.go("Review & confirm");
  const alert = v.box.getByRole("alert").filter({ hasText: /./ });
  await alert.waitFor();
  return {
    said: await alert.innerText(),
    name: await v.field("Full name").inputValue(),
    title: await shop.getByRole("heading", { level: 1 }).innerText(),
  };
});
// A link from an email to a cart opens the cart, at its own address.
await step("cartLink", async () => {
  const { page: p, context } = await start({
      viewport: { width: 390, height: 844 },
    }),
    day = (n) => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10),
    chair = (await load()).products.find((p) => p.name === "Chair").id,
    title = p.getByRole("heading", { name: "Your rental", level: 1 }),
    many = p.getByLabel("How many Chair"),
    at = () => p.evaluate(() => location.search + location.hash);
  await p.goto(
    store +
      cartHash({
        ...{ lines: [{ id: chair, qty: 3 }] },
        ...{ start: day(20), end: day(21) },
      }),
    { waitUntil: "networkidle" },
  );
  await title.waitFor();
  // Next.js writes an address of its own a moment later.
  await p.waitForTimeout(1200);
  const address = await at();
  await p.reload({ waitUntil: "networkidle" });
  await title.waitFor();
  const again = await many.inputValue();
  await p.goBack();
  await title.waitFor({ state: "detached" });
  const back = [await at(), await p.locator(".storeTabs").count()];
  await context.close();
  return { address, again, back };
});
// The connection is gone just when the request arrived: sending it again, or opening the page
// anew, finds the one booking that was made.
await step("onceOnly", async () => {
  const seen = {},
    booked = async (mail) => {
      const { orders, people } = await load(),
        who = people.find((p) => p.email === mail);
      return orders.filter((o) => who && o.c === who.id).map((o) => o.id);
    },
    cut = async (route) => {
      const b = route.request().postDataJSON();
      if (b?.op !== "request" || b.asks) return route.fallback();
      await route.fetch();
      await route.abort();
    };
  for (const way of ["sent again", "reloaded", "changed"]) {
    const v = await visit(),
      { shop } = v,
      who = way.replace(" ", "") + "-" + email,
      title = shop.getByRole("heading", { name: /received/ });
    await v.add();
    await v.review();
    await shop.route(url + "/api?shop*", cut);
    await v.book(mine.name, who);
    const alert = v.box.getByRole("alert").filter({ hasText: "interrupted" });
    await alert.waitFor();
    const said = await alert.innerText();
    await shop.unroute(url + "/api?shop*", cut);
    if (way === "reloaded") await shop.reload({ waitUntil: "networkidle" });
    else {
      if (way === "changed") {
        await v.go("Edit");
        await v.many(2);
        await v.details();
        await v.last();
      }
      await v.go("Request booking");
    }
    await title.waitFor();
    seen[way] = {
      said,
      same:
        (await title.textContent()).includes("#" + (await booked(who))[0]) &&
        (await booked(who)).length,
      note: (await shop.locator(".received .note").allInnerTexts()).filter(
        (t) => t.includes("already"),
      ).length,
      pays: await shop
        .getByRole("button", { name: /^Pay .* by card$/ })
        .count(),
    };
    await v.context.close();
  }
  return seen;
});
// After a request was sent: the other screens are as ever, and the cart is empty and leads back
// to it. A quote that the store took or somebody accepted meanwhile is a booking like any other.
await step("afterwards", async () => {
  const seen = {};
  for (const wide of [390, 1360]) {
    const v = await visit({}, undefined, stocked, { wide }),
      { shop } = v,
      title = shop.getByRole("heading", { name: /received/ });
    await shop.goto(store + "&view=rentals", { waitUntil: "networkidle" });
    await v.add();
    await v.review();
    await v.book(mine.name, "then" + wide + "-" + email);
    await title.waitFor();
    await shop.goto(store + "&view=rentals", { waitUntil: "networkidle" });
    const list = [
      await title.count(),
      await shop
        .getByRole("button", { name: "Add Chair", exact: true })
        .count(),
    ];
    await shop.goto(store + "&view=cart", { waitUntil: "networkidle" });
    const empty = await shop.getByRole("heading", { level: 1 }).innerText();
    await v.box.getByRole("button", { name: /^See request #/ }).click();
    await title.waitFor();
    seen[wide] = { list, empty };
    await v.context.close();
  }
  await save({ op: "settings", only: true, quotes: "Beside" });
  const v = await visit(),
    { shop } = v;
  await v.add();
  await v.review();
  await v.details();
  await v.field("Full name").fill(mine.name);
  await v.field("Email").fill("asks-later-" + email);
  await v.last();
  await v.go("Ask for a quote instead");
  await v.go("Send quote request");
  const sent = shop.getByRole("heading", { name: /^Quote request/ });
  await sent.waitFor();
  const id = Number((await sent.textContent()).match(/#(\d+)/)[1]);
  await save({ op: "settings", only: true, quotes: "Off" });
  await save({ op: "status", id, status: "Reserved" });
  await shop.evaluate(() => window.dispatchEvent(new Event("focus")));
  await shop
    .getByRole("heading", { name: `Booking #${id} confirmed` })
    .waitFor();
  seen.quote = [
    await sent.count(),
    await shop.locator(".stands li").first().innerText(),
  ];
  await v.context.close();
  return seen;
});
// A finger needs 44 by 44, also where the drawing is smaller, and no step moves sideways.
await step("fingers", async () => {
  const long = (d) => {
      const { id } = d.products.find((p) => p.name === "Ladder"),
        chair = d.products.find((p) => p.name === "Chair");
      Object.assign(chair, { related: [id], stock: 9000, rate: 123456 });
      d.settings.crossSell = true;
      d.settings.questions = ["Is there power?", "What ground is it?"].map(
        (ask, i) => ({
          ...{ id: "q" + i, ask, kind: "Choose one", required: false },
          ...{ when: "Always", items: [], charge: null },
          options: ["Yes", "Grass"].map((label) => ({ id: label, label })),
        }),
      );
    },
    settings = { terms: "Keep it clean.", quotes: "Beside", delivery: true },
    // What a press 20 px beside the middle does not reach, by its name.
    small = (shop, all) =>
      shop
        .locator(all)
        .locator("visible=true")
        .evaluateAll((all) =>
          all.flatMap((el) => {
            el.scrollIntoView({ block: "center" });
            const at = (el.closest("label") || el).getBoundingClientRect(),
              own = el.closest("label") || el,
              x = el.matches("input")
                ? el.getBoundingClientRect().left +
                  el.getBoundingClientRect().width / 2
                : at.left + at.width / 2,
              y = at.top + at.height / 2,
              meets = (dx, dy) => {
                const hit = document.elementFromPoint(x + dx, y + dy);
                return !!hit && (own.contains(hit) || hit.contains(own));
              };
            return meets(0, -20) && meets(0, 20)
              ? []
              : [
                  (el.innerText || el.getAttribute("aria-label") || el.name) +
                    "",
                ];
          }),
        ),
    v = await visit(settings, undefined, long),
    { shop } = v,
    controls =
      ".checkout :is(button, .chip input, .check input, .box :is(input, select, textarea))",
    seen = { small: [], wide: {} },
    across = async (name) => {
      for (const width of [195, 320, 390]) {
        await shop.setViewportSize({ width, height: 844 });
        (seen.wide[width] ||= []).push(await sideways(shop));
        // The amount and the button are whole, one below the other where both do not fit.
        seen.cut ||= await shop.locator(".bottomBar").evaluate((bar) => {
          const [sum, press] = ["strong", ".primary"].map((all) => {
            const e = bar.querySelector(all),
              r = document.createRange();
            if (!e) return;
            r.selectNodeContents(e);
            return [r.getBoundingClientRect(), e.getBoundingClientRect()];
          });
          return (
            [sum, press].some(
              (v) => v && (v[0].left < 0 || v[0].right > innerWidth),
            ) ||
            (!!sum &&
              sum[0].right > press[1].left &&
              sum[0].bottom > press[1].top)
          );
        });
      }
      await shop.setViewportSize({ width: 390, height: 844 });
      seen.small.push(...(await small(shop, controls)).map((v) => name + v));
    };
  await v.add();
  await v.review();
  await v.many(250);
  await across("1 ");
  await v.details();
  await v.field("Full name").fill(mine.name);
  await v.field("Email").fill("big-" + email);
  await across("2 ");
  await v.last();
  await across("3 ");
  // Whoever goes through the fields with the keyboard finds none of them under the bar.
  await v.go("Back");
  await shop.setViewportSize({ width: 390, height: 640 });
  await v.field("Full name").focus();
  seen.under = [];
  for (let i = 0; i < 12; i++) {
    await shop.keyboard.press("Tab");
    const name = await shop.evaluate(() => {
      const e = document.activeElement,
        bar = document.querySelector(".bottomBar");
      return e.closest(".coMain") &&
        e.getBoundingClientRect().bottom > bar.getBoundingClientRect().top
        ? e.name || e.innerText
        : "";
    });
    if (name) seen.under.push(name);
  }
  await v.context.close();
  return seen;
});
// What goes with a cart says what its price is for, and that it was added. A coupon that does
// not hold says so above the bar. Where the store cannot be reached, it is the page that speaks
// and not the browser.
await step("inWords", async () => {
  const seen = {},
    low = await visit({ crossSell: true }, undefined, (d) => {
      const ladder = d.products.find((p) => p.name === "Ladder");
      Object.assign(ladder, { unit: "foot", rate: 125, stock: 500 });
      d.products.find((p) => p.name === "Chair").related = [ladder.id];
    }),
    offer = low.box.locator(".card", { hasText: "Complete your setup" });
  await low.shop.setViewportSize({ width: 390, height: 664 });
  await low.add();
  await low.review();
  seen.offer = await offer.locator("li small").innerText();
  await low.go("Add Ladder");
  await low.box
    .getByRole("status")
    .filter({ hasText: "Ladder is in your cart." })
    .waitFor({ state: "attached" });
  await low.go("Add a coupon code");
  await low.field("Coupon code").fill("NOPE");
  await low.field("Coupon code").press("Enter");
  await low.box.locator("#coupon-said.fault").waitFor();
  await low.shop.waitForTimeout(400);
  seen.above = await low.shop.evaluate(
    () =>
      document.querySelector("#coupon-said").getBoundingClientRect().bottom <=
      document.querySelector(".bottomBar").getBoundingClientRect().top,
  );
  await low.go("Remove the code");
  await low.details();
  await low.field("Full name").fill(mine.name);
  await low.field("Email").fill("told-" + email);
  const alert = low.box.getByRole("alert").filter({ hasText: /./ });
  seen.words = [];
  for (const answer of [
    (route) => route.abort(),
    (route) => route.fulfill({ status: 502, body: "<html>Bad gateway" }),
  ]) {
    await low.shop.route(url + "/api?shop*", answer);
    await low.go("Review & confirm");
    await alert.waitFor();
    seen.words.push(await alert.innerText());
    await low.shop.unroute(url + "/api?shop*", answer);
  }
  await low.last();
  await low.context.close();
  return seen;
});
// The form at the foot of the page is what the bar offers: the bar does not stand on it.
await step("signupForm", async () => {
  const { shop } = await visit({}, undefined, (d) => {
      stocked(d);
      d.signup = {
        ...{ popup: true, footer: true, delay: 1, offer: "10% off" },
        ...{ title: "Join us", text: "Deals now and then." },
        ...{ button: "Send me the code", consent: "Unsubscribe any time." },
      };
    }),
    bar = shop.locator(".signupBar");
  // Low enough that the form is not in view yet where the bar comes.
  await shop.setViewportSize({ width: 320, height: 300 });
  await shop.waitForTimeout(1500);
  await shop.evaluate(() => scrollTo(0, innerHeight + 5));
  await bar.waitFor();
  const words = await bar
    .locator("b, .primary")
    .evaluateAll((all) =>
      all.map((e) => [e.innerText, e.scrollWidth <= e.clientWidth]),
    );
  await shop.locator(".signupFoot").scrollIntoViewIfNeeded();
  await shop.waitForTimeout(300);
  const over = await bar.count();
  await shop.evaluate(() => scrollTo(0, innerHeight + 5));
  await bar.waitFor();
  return { words, over };
});
await step("account", async () => {
  const v = await visit({ terms: "1. Keep it clean.\n2. Bring it back." }),
    who = "new-" + email,
    // One paragraph for each line of them.
    terms = async () =>
      (await v.cart.locator(".written p").allInnerTexts()).join("\n"),
    typed = (name) => v.cart.getByLabel(name, { exact: true }).inputValue();
  await v.add();
  await v.review();
  await v.details();
  await v.field("Full name").fill(mine.name);
  await v.field("Email").fill(who);
  // The terms open where they are agreed to, and reading them ticks nothing.
  await v.last();
  await v.go("rental terms");
  const rules = [await terms()];
  await v.cart.getByRole("button", { name: "Back to your rental" }).click();
  await v.cart.waitFor({ state: "detached" });
  const agreed = await v.box.getByLabel(/I accept/).isChecked();
  await v.go("Back");
  await v.go("Sign in");
  await v.cart.getByRole("button", { name: "Create account" }).click();
  const known = [await typed("Full name"), await typed("Email")];
  rules.push(await terms());
  await v.cart.getByLabel(/I accept/).check();
  await v.cart
    .locator("form")
    .getByRole("button", { name: "Create account" })
    .click();
  await v.cart.getByLabel("One-time code").waitFor();
  const { body } = (await load()).outbox.find((m) => m.email === who),
    link = body.match(/\/\?store=\S+/)[0];
  // The mail app opens it somewhere else, on a slow phone: another screen comes in a moment
  // later, and a step back in the browser takes longer than that.
  const { page: tab } = await start({ viewport: { width: 390, height: 844 } });
  await tab.addInitScript(() => {
    const draw = document.startViewTransition,
      { go } = History.prototype,
      wait = (ms) => new Promise((done) => setTimeout(done, ms));
    document.startViewTransition = (change) =>
      draw.call(document, () => wait(60).then(change));
    History.prototype.go = function (n) {
      wait(300).then(() => go.call(this, n));
    };
  });
  await tab.goto(url + link, { waitUntil: "networkidle" });
  const box = tab.getByRole("dialog"),
    text = await box.innerText(),
    fields = await box.locator("input:visible").count(),
    buttons = await box.getByRole("button").allInnerTexts();
  await box.getByLabel("Choose a password").fill("long-enough-pw");
  await box.getByRole("button", { name: "Confirm my account" }).click();
  const page = tab.locator(".checkout");
  await page.getByRole("heading", { name: "Your rental" }).waitFor();
  const cart = [await page.getByLabel("How many Chair").inputValue()];
  await page.getByRole("button", { name: "Continue to details" }).click();
  cart.push(await page.getByLabel("Full name").inputValue());
  // Where they were before, everything is still there.
  await v.shop.reload({ waitUntil: "networkidle" });
  return {
    ...{ known, rules, agreed },
    text,
    fields,
    buttons: buttons.filter(Boolean),
    cart,
    here: await inCart(v.shop),
  };
});
// On a computer: the tiles and the strip lead to the headings of one long list.
await step("shelf", async () => {
  const { shop } = await visit(
      { sort: "", sections: null },
      null,
      (d) => {
        stocked(d);
        // More than the list shows at first.
        const bench = d.products.find((p) => p.name === "Bench 15");
        for (let i = 16; i < 28; i++)
          d.products.push({ ...bench, id: 7100 + i, name: "Bench " + i });
      },
      { wide: 1360 },
    ),
    kinds = shop.locator(".categories"),
    chips = shop.getByRole("navigation", { name: "Categories" }),
    tiles = shop.locator(".offer"),
    many = shop.locator(".listCount [role=status]"),
    wide = {},
    names = await chips.getByRole("button").allInnerTexts(),
    look = async () => {
      await rested(shop);
      return [
        new URL(shop.url()).search.replace(/^\?store=[^&]+/, ""),
        await chips.locator("[aria-current]").allInnerTexts(),
        await many.innerText(),
        await tiles.count(),
      ];
    },
    start = await look();
  // A tile and a chip lead to one category on a screen of its own.
  await kinds.getByRole("link", { name: /^Games/ }).click();
  const games = await look();
  await chips.getByRole("button", { name: "Tents" }).click();
  const tents = await look();
  // Whoever looks from one to the other goes back in one step.
  await shop.goBack();
  const back = await look();
  await shop.getByRole("button", { name: "Show all 37" }).click();
  await rested(shop);
  const all = [await tiles.count(), await focused(shop)];
  for (const width of [768, 1024, 1360]) {
    await shop.setViewportSize({ width, height: 664 });
    await shop.waitForTimeout(100);
    wide[width] = [
      ...(await uncut(shop, tiles)),
      // How many stand in a row.
      await tiles.evaluateAll(
        (all) =>
          new Set(all.map((e) => Math.round(e.getBoundingClientRect().x))).size,
      ),
    ];
  }
  return { names, start, games, tents, back, all, wide };
});
// On a phone Home has the tiles, and the list is a screen of its own.
await step("home", async () => {
  const { shop } = await visit(
      {
        ...{ sort: "", sections: null, delivery: true, deliveryFee: 4500 },
        ...{ miles: null, areas: [], upfront: "Percentage" },
        ...{
          upfrontAmount: 2500,
          message: "Thank you for looking. ".repeat(20),
        },
        ...{ pickup: "2 Dock Road, Atlanta, GA 30318. Ring twice." },
        siteDesign: {
          ...{ contact: "Call (404) 555-0142.", heading: "Party time" },
          ...{ eyebrow: "Atlanta party rentals", hero: "Ready when you are." },
        },
      },
      null,
      stocked,
    ),
    tiles = shop.locator(".categories a"),
    bar = shop.getByRole("navigation", { name: "Main" }),
    wide = {};
  // The size an iPhone leaves to the page.
  await shop.setViewportSize({ width: 390, height: 664 });
  const first = {
      kinds: (await tiles.allInnerTexts()).map((t) => t.replace(/\s+/g, " ")),
      links: await tiles.evaluateAll((all) =>
        all.map((e) => new URL(e.href).searchParams.get("category")),
      ),
      title: await shop.getByRole("heading", { level: 1 }).innerText(),
      // The owner's words stand on the photo, in this order, above the way to the dates.
      front: (await shop.locator(".front").innerText())
        .split(/\s*\n\s*/)
        .filter(Boolean),
      // The first two are whole above the bar, and the last of three goes across.
      seen: await tiles.evaluateAll((all) => {
        const end = document.querySelector(".storeTabs").offsetTop,
          at = all.map((e) => e.getBoundingClientRect());
        return [
          at.slice(0, 2).every((v) => v.top > 0 && v.bottom <= end),
          at[2].width > 2 * at[0].width,
        ];
      }),
      screens: await shop.evaluate(
        () => document.documentElement.scrollHeight / innerHeight,
      ),
      ways: await shop.locator(".ways > *").allInnerTexts(),
    },
    tabs = await bar.locator("a, button").evaluateAll((all) =>
      all.map((e) => [
        e.getAttribute("aria-label") || e.innerText.trim(),
        e.getAttribute("aria-current"),
        // A finger finds it.
        e.offsetWidth >= 48 && e.offsetHeight >= 48,
      ]),
    );
  // What is long waits behind a button.
  const said = shop.locator(".homeSays p"),
    short = await said.evaluate((e) => e.clientHeight);
  await shop.getByRole("button", { name: "More", exact: true }).click();
  const whole = await said.evaluate((e) => e.clientHeight);
  // 195 is what is left of a phone that shows everything twice as large.
  for (const width of [195, 320, 375, 430, 720, 721]) {
    await shop.setViewportSize({ width, height: 664 });
    await shop.waitForTimeout(100);
    wide[width] = [await sideways(shop), await bar.count()];
  }
  // A store with many categories shows its first four, and all of them are one press away.
  const { shop: many } = await visit(
      { sort: "", sections: null },
      null,
      (d) => {
        stocked(d);
        d.products
          .filter((p) => p.category === "Games")
          .forEach((p, i) => i < 4 && (p.category = "Kind " + i));
      },
    ),
    four = await many.locator(".categories b").allInnerTexts();
  await many.getByRole("link", { name: "View all" }).click();
  await rested(many);
  const every = await many
    .getByRole("navigation", { name: "Categories" })
    .getByRole("button")
    .count();
  await many.goBack();
  await rested(many);
  // A computer has room for a tile of each, and for the dates in the photo.
  await many.setViewportSize({ width: 1360, height: 900 });
  await many.locator(".front .when").waitFor();
  const desk = [
    await many.locator(".categories a").count(),
    await many.locator(".front").getByLabel("Pickup", { exact: true }).count(),
  ];
  await many.locator(".categories a", { hasText: "Tents" }).click();
  await rested(many);
  desk.push(
    new URL(many.url()).searchParams.get("category"),
    await many.locator(".offer").count(),
  );
  return {
    ...{ ...first, tabs, grown: whole > 2 * short, wide },
    ...{ four, every, desk },
  };
});
await step("rentals", async () => {
  const { shop } = await visit({ sort: "", sections: null }, null, (d) => {
      stocked(d);
      // The first tent is the one that is not there any more.
      d.products.find((p) => p.name.startsWith("Tent, 10")).stock = 0;
    }),
    chips = shop.getByRole("navigation", { name: "Categories" }),
    marked = () => chips.locator("[aria-current]").allInnerTexts(),
    many = () => shop.locator(".listCount [role=status]").innerText(),
    names = () => shop.locator(".offer h3").allInnerTexts(),
    at = () => shop.evaluate(() => Math.round(scrollY)),
    look = async () => [
      new URL(shop.url()).search.replace(/^\?store=[^&]+/, ""),
      await marked(),
      await many(),
    ];
  await shop.setViewportSize({ width: 390, height: 664 });
  await shop.locator(".categories a", { hasText: "Tents" }).click();
  await rested(shop);
  // Nobody chose dates yet: no number says what is free, and nothing is out of the way.
  const tents = [
    ...(await look()),
    await names(),
    await at(),
    await shop.locator(".stock").count(),
    await shop.getByLabel("Which ones to show").count(),
  ];
  await chips.getByRole("button", { name: "All" }).click();
  await rested(shop);
  const all = await look(),
    price = await shop
      .getByText("$5", { exact: true })
      .first()
      .evaluate((e) => e.getBoundingClientRect().bottom < innerHeight),
    place = (name) =>
      shop
        .getByRole("button", { name: "Add " + name, exact: true })
        .evaluate((e) => {
          const { x, y } = e.getBoundingClientRect();
          return [Math.round(x), Math.round(y)];
        }),
    places = [
      await place("Chair"),
      await place("Bench 1"),
      await place("Bench 2"),
    ];
  // Every screen keeps its place, by the bar and by Back.
  await shop.evaluate(() => scrollTo(0, 800));
  await rested(shop);
  await turn(shop, "Menu");
  const menu = await at();
  await turn(shop, "Rentals");
  const kept = await at();
  await shop.goBack();
  await rested(shop);
  const back = [
    await shop.getByRole("heading", { level: 1 }).innerText(),
    (await shop.goBack(), await rested(shop), await at()),
  ];
  // The chips took no steps: before the list was Home.
  await shop.goBack();
  await rested(shop);
  const home = await shop.locator(".categories a").count();
  // With dates it counts what is free then, and one press shows the rest, which says why.
  await shop.goto(store + "&view=rentals&category=Tents", {
    waitUntil: "networkidle",
  });
  await days(shop);
  const which = shop.getByLabel("Which ones to show"),
    free = [await names(), await many(), await shop.locator(".stock").count()];
  await which.selectOption("all");
  await rested(shop);
  const taken = [
    await names(),
    await many(),
    await shop.locator(".offer .stock").last().innerText(),
  ];
  await shop.goto(store + "&view=rentals&category=Games", {
    waitUntil: "networkidle",
  });
  const link = await look(),
    tiles = shop.locator(".offer"),
    wide = {};
  await chips.getByRole("button", { name: "All" }).click();
  await rested(shop);
  for (const width of [195, 320, 360, 390, 430]) {
    await shop.setViewportSize({ width, height: 664 });
    await shop.waitForTimeout(100);
    wide[width] = await uncut(shop, tiles);
  }
  return {
    ...{ tents, all, price, places, menu, kept, back, home, link, wide },
    ...{ free, taken },
  };
});
await step("shelfOne", async () => {
  // One category, or a handful of items: no headings and nothing to search.
  const seen = async (change, settings = {}) => {
    const { shop } = await visit(settings, null, change);
    return [
      await shop
        .getByRole("navigation", { name: "Main" })
        .getByRole("link")
        .allInnerTexts(),
      await shop.getByRole("navigation", { name: "Categories" }).count(),
      await shop.locator(".listCount").count(),
      await shop.getByLabel("Search", { exact: true }).count(),
      await shop.locator(".offer").count(),
    ];
  };
  return {
    one: await seen((d) => {
      stocked(d);
      for (const p of d.products) p.category = "Equipment";
    }),
    few: await seen((d) => {
      stocked(d);
      d.products = d.products.slice(-7);
    }),
    off: await seen(stocked, { sections: { hide: true, order: [] } }),
  };
});
await step("shut", async () => {
  // A store nobody can book in says why, also where the names of the date fields do the
  // work of a heading.
  const seen = async (settings) => {
    const { shop } = await visit(settings);
    return shop.locator(".when").evaluate((e) => {
      const at = e.querySelector("h2").getBoundingClientRect();
      return [e.innerText.split("\n")[0], at.width > 90 && at.height > 15];
    });
  };
  return [await seen({ open: false }), await seen({ accounts: "Browse" })];
});
await step("shelfFound", async () => {
  const { shop } = await visit({ sort: "" }, null, stocked),
    field = shop.getByLabel("Search", { exact: true }),
    names = async () => {
      await shop.waitForTimeout(200);
      return shop.locator(".offer h3").allInnerTexts();
    },
    said = shop.getByRole("status").filter({ hasText: "“" });
  await turn(shop, "Rentals");
  await field.fill("tents");
  // By name first, then by what the description says.
  const found = [await names(), await said.innerText()];
  await field.fill("300 pounds");
  const facts = await names();
  await field.fill("zebra");
  const none = [await names(), await said.innerText()];
  await shop.getByRole("button", { name: "Clear search" }).click();
  const cleared = [
    (await names()).length,
    await field.inputValue(),
    await focused(shop),
  ];
  await field.fill("darts");
  await names();
  // What was looked for is there again after the cart or the menu.
  await field.blur();
  await turn(shop, "Menu");
  await turn(shop, "Rentals");
  const again = [await names(), await field.inputValue()];
  await field.press("Escape");
  const left = (await names()).length;
  await field.press("Tab");
  await rested(shop);
  const next = [
    await focused(shop),
    await shop.evaluate(() => {
      const { left, right } = document.activeElement.getBoundingClientRect();
      return left > 0 && right <= innerWidth;
    }),
  ];
  return { found, facts, none, cleared, again, left, next };
});
// An item on a page of its own: opened from its photo or name, and by its address.
await step("itemPage", async () => {
  const { shop, context } = await visit({ sort: "" }, null, (d) => {
      stocked(d);
      d.visits = "count";
    }),
    told = [],
    item = shop.locator(".itemPage"),
    title = () => shop.getByRole("heading", { level: 1 }).innerText(),
    where = () => new URL(shop.url()).searchParams.get("item");
  await context.route("**/visit", (route) => {
    const { name, item } = route.request().postDataJSON();
    if (name === "item_viewed") told.push(item);
    return route.fulfill({ status: 204 });
  });
  await shop.setViewportSize({ width: 390, height: 664 });
  await turn(shop, "Rentals");
  await shop
    .getByRole("navigation", { name: "Categories" })
    .getByRole("button", { name: "Tents" })
    .click();
  await rested(shop);
  await shop.evaluate(() => scrollTo(0, 90));
  const y = await shop.evaluate(() => scrollY),
    name = shop.getByRole("button", { name: "Tent, 10 x 10 ft", exact: true });
  await name.click();
  await rested(shop);
  const at = [await where(), await title(), await focused(shop)],
    text = await item.innerText(),
    add = item.getByRole("button", { name: /^Add to cart/ }),
    foot = await add.boundingBox(),
    asked = [await add.innerText()];
  // Two of them, and the button says what that comes to.
  await item.getByRole("button", { name: "One more" }).click();
  asked.push(await add.innerText());
  await add.click();
  const many = [
    await item.getByLabel("How many Tent, 10 x 10 ft").inputValue(),
    await item.getByRole("button", { name: "Review booking" }).count(),
  ];
  // The arrow at the top is a step back.
  await shop.getByRole("button", { name: "Back", exact: true }).click();
  await item.waitFor({ state: "detached" });
  const looked = [...told];
  await rested(shop);
  const back = [
    await focused(shop),
    (await shop.evaluate(() => scrollY)) - y,
    await shop.locator(".cartBar").innerText(),
  ];
  // What somebody was sent. The address stays, so that a reload shows it again.
  const to = async (id) => {
    await shop.goto(store + "&item=" + id, { waitUntil: "networkidle" });
    return [await item.count(), await title(), await where()];
  };
  const linked = await to(7016);
  await shop.reload({ waitUntil: "networkidle" });
  const again = await title();
  // Who came by a link has no step back in the store. The arrow leads to the list.
  await shop.getByRole("button", { name: "Back", exact: true }).click();
  await rested(shop);
  const left = new URL(shop.url()).searchParams.get("view"),
    [gone, , address] = await to(4),
    wide = {};
  await to(7015);
  for (const width of [195, 320, 390, 430, 768, 1360]) {
    await shop.setViewportSize({ width, height: 900 });
    await shop.waitForTimeout(100);
    wide[width] = await sideways(shop);
  }
  // On a computer the head of the store stays, and there are words that lead back.
  await rested(shop);
  await shop.getByRole("button", { name: /^Back to all/ }).click();
  await rested(shop);
  const desk = [await item.count(), await shop.locator(".offer").count()];
  return {
    ...{ at, text, foot, asked, many, back, looked, linked, again, left },
    ...{ gone: [gone, address], wide, desk },
  };
});
// Little room: a small phone, and one that shows everything twice as large, with a long
// amount, an item that says what one of them is, and a word that is wider than a screen. And a
// large photo, which is never wider than the screen.
await step("tight", async () => {
  const { shop } = await visit({ sort: "", tax: 8 }, null, (d) => {
      stocked(d);
      const [, bench, seat] = d.products;
      Object.assign(seat, { unit: "folding chair", stock: 12 });
      Object.assign(bench, {
        ...{ name: "Donaudampfschifffahrt", rate: 1234500, stock: 1 },
        photo:
          "data:image/svg+xml," +
          encodeURIComponent(
            '<svg xmlns="http://www.w3.org/2000/svg" width="2400" height="1200"><rect width="2400" height="1200" fill="teal"/></svg>',
          ),
      });
    }),
    seen = {};
  await turn(shop, "Rentals");
  for (const name of ["Bench 2", "Donaudampfschifffahrt"])
    await shop
      .getByRole("button", { name: "Add " + name, exact: true })
      .click();
  for (const width of [195, 320, 390]) {
    await shop.setViewportSize({ width, height: 664 });
    await shop.waitForTimeout(100);
    seen[width] = await shop.evaluate(() => {
      const box = (e) => e.getBoundingClientRect(),
        bar = document.querySelector(".cartBar"),
        amount = document.createRange(),
        go = box(bar.querySelector(".primary")),
        steps = [...document.querySelectorAll(".shelf .step")];
      amount.selectNodeContents(bar.querySelector("strong"));
      const sum = amount.getClientRects();
      return {
        // The amount in one line and not under the button, which is whole.
        bar:
          sum.length === 1 &&
          (sum[0].right <= go.left || sum[0].bottom <= go.top) &&
          go.right <= innerWidth,
        // The counter stays in its card.
        steps: steps.map((e) => {
          const card = box(e.closest("article"));
          return box(e).left >= card.left && box(e).right <= card.right;
        }),
      };
    });
  }
  await shop.setViewportSize({ width: 195, height: 664 });
  await shop
    .getByRole("button", { name: "Donaudampfschifffahrt", exact: true })
    .click();
  await rested(shop);
  // The name of the screen is there to its end.
  const whole = await shop
      .locator(".screenHead b")
      .evaluate((e) => e.scrollWidth <= e.clientWidth && e.offsetHeight),
    title = await shop.title(),
    photo = {};
  await shop.locator(".itemPage .which").click();
  const large = shop.getByRole("dialog").locator(".strip");
  await large.waitFor();
  for (const width of [320, 390, 430, 768, 1360]) {
    await shop.setViewportSize({ width, height: 844 });
    await shop.waitForTimeout(100);
    photo[width] = await large.evaluate((e) => {
      const box = e.closest("dialog");
      return [box.scrollWidth - box.clientWidth, e.offsetWidth <= innerWidth];
    });
  }
  return { ...{ seen, whole, title, photo } };
});
// A small window of another website has the store as one page: what its top says of the dates,
// and the bar once something is in the cart. It is no app there.
await step("dated", async () => {
  const fixed = new Date(Date.UTC(2027, 4, 5, 16)),
    settings = {
      ...{ clock: true, opens: "09:00", closes: "17:00", lead: 2 },
      ...{ week: [0, 1, 2, 3, 4, 5, 6], closed: "", reopen: "" },
      ...{ delivery: true, deliveryFee: 8000, miles: null, areasOnly: true },
      areas: [
        { name: "Lakes", codes: ["1"], fee: 4500, minimum: 0 },
        { name: "Hills", codes: ["2"], fee: 8500, minimum: 0 },
      ],
      siteDesign: {
        hero: "We bring it. ".repeat(30),
        contact: "Call (404) 555-0142 or write to hi@example.com, since 2019.",
      },
    },
    { shop, add } = await visit(settings, fixed, undefined, { framed: true }),
    when = shop.locator(".when"),
    time = when.getByLabel("Pickup time"),
    line = () => when.locator(".whenSays p").innerText(),
    seen = () => shop.locator(".facts li:visible").allInnerTexts(),
    bar = shop.locator(".cartBar");
  const first = [await time.isVisible(), await line()],
    facts = [await seen()];
  await when.getByLabel("Pickup", { exact: true }).fill("2027-05-08");
  await when.getByLabel("Return", { exact: true }).fill("2027-05-09");
  const chosen = await line();
  await when.getByRole("button", { name: "Change times" }).click();
  await shop.waitForTimeout(100);
  const times = [
    await time.isVisible(),
    await time.evaluate((e) => e === document.activeElement),
  ];
  await shop.getByRole("button", { name: /^More about/ }).click();
  facts.push(await seen());
  const intro = shop.locator(".front .cut p"),
    tall = () => intro.evaluate((e) => e.clientHeight),
    short = await tall();
  await shop.getByRole("button", { name: "More", exact: true }).click();
  const whole = await tall(),
    price = shop.locator(".offer", { hasText: "Chair" }).locator(".price");
  const none = await bar.count();
  await add();
  const text = await bar.innerText(),
    many = shop.getByLabel("How many Chair");
  await many.focus();
  const typing = await bar.isVisible();
  await many.blur();
  const links = (name) =>
    shop
      .getByRole("link", { name })
      .evaluateAll((all) => all.map((e) => e.getAttribute("href")));
  const out = {
    ...{ first, chosen, times, facts, none, text, typing },
    after: await bar.isVisible(),
    grown: whole > 2 * short,
    price: await price.innerText(),
    links: [await links(/555-0142/), await links("hi@example.com")],
    app: await shop.locator(".storeTabs, .categories:visible").count(),
  };
  // A computer has room for all of it.
  const { shop: wide } = await visit(settings, fixed, undefined, {
    wide: 1360,
  });
  return {
    ...out,
    desk: [
      await wide.locator(".when").getByLabel("Pickup time").isVisible(),
      await wide.getByRole("button", { name: /^(More|Change times)/ }).count(),
    ],
  };
});
// The calendar of a phone: Wednesday noon at a store that is closed on Mondays, needs two days
// ahead, works by times, and has every job of one Thursday.
await step("calendar", async () => {
  const fixed = new Date(Date.UTC(2027, 4, 5, 16)),
    {
      shop,
      cart,
      box: checkout,
    } = await visit(
      {
        ...{ clock: true, opens: "09:00", closes: "17:00", lead: 2 },
        ...{ week: [0, 2, 3, 4, 5, 6], closed: "", reopen: "", minimum: 1 },
        ...{ sort: "", sections: null, delivery: true, deliveryFee: 4500 },
        ...{ miles: null, areas: [] },
      },
      fixed,
      (d) => {
        stocked(d);
        d.limit = {
          ...{ counts: "Bookings", back: false, pickup: true },
          ...{ closed: [], full: ["2027-05-20"], busy: {} },
        };
      },
    ),
    say = async () =>
      (await cart.locator(".works [role=status]").innerText()).split("\n"),
    day = (date) => cart.locator(`[data-day="2027-${date}"]`),
    state = async (date) => [
      await day(date).getAttribute("aria-label"),
      await day(date).getAttribute("aria-disabled"),
    ],
    on = () => cart.locator("[aria-selected=true] button").allInnerTexts(),
    open = () => shop.getByRole("button", { name: /^Check avail/ }).click();
  await open();
  // It slides up, and a press before it stands still would meet the day of another week.
  await shop
    .waitForFunction(() => {
      const e = document.querySelector("dialog[open]");
      return e && Math.abs(e.getBoundingClientRect().top) < 1;
    })
    .catch(() => {});
  const box = await cart.boundingBox(),
    soonest = () =>
      cart
        .getByRole("group", { name: "Soon" })
        .getByRole("button")
        .allInnerTexts(),
    first = [await say(), await on(), await soonest()],
    head = [
      await cart.locator("thead th").first().getAttribute("abbr"),
      await cart.locator(".legend").innerText(),
      // A screen reader has the whole name of a day over its column.
      await cart.getByRole("columnheader", { name: "Monday" }).count(),
    ],
    // The time as the days beside it are written, over the phone's own field.
    clock = await cart
      .locator(".dayBoxes label")
      .evaluateAll((all) => all.map((e) => e.innerText.split(/\s*\n\s*/))),
    // What a finger reaches above and below the middle of the two ways to get it, and where
    // the first of them starts beside its heading.
    ways = await cart.locator(".bring").evaluate(async (e) => {
      e.scrollIntoView({ block: "center" });
      const { left } = e.querySelector("h4").getBoundingClientRect();
      return [...e.querySelectorAll(".chip")].map((chip, i) => {
        const at = chip.getBoundingClientRect(),
          hit = (y) =>
            document.elementFromPoint(
              at.left + at.width / 2,
              at.top + at.height / 2 + y,
            ) === chip;
        return [hit(-21), hit(21), i ? 0 : Math.round(at.left - left)];
      });
    }),
    days = [
      await state("05-06"),
      await state("05-07"),
      await state("05-10"),
      await state("05-20"),
    ];
  // What cannot be had says why, and changes nothing. Then it offers what can be had.
  await day("05-10").click({ force: true });
  const closed = [await say(), await on()],
    quick = await soonest(),
    onward = cart.getByRole("button", { name: "See available rentals" });
  // The answer is in view above the button on every phone, wherever the calendar is scrolled
  // to, and so is the day. The button does not lead on with a day that nobody chose.
  const near = {};
  for (const [width, height] of [
    [390, 664],
    [375, 553],
    [320, 568],
    [195, 332],
  ]) {
    await shop.setViewportSize({ width, height });
    await day("05-20").click({ force: true });
    await day("05-10").scrollIntoViewIfNeeded();
    await day("05-10").click({ force: true });
    await shop.waitForTimeout(150);
    near[width] = await cart.evaluate((e) => {
      const at = (what) => e.querySelector(what).getBoundingClientRect(),
        note = at(".works"),
        words = at(".works [role=status]"),
        pressed = at("[data-day='2027-05-10']"),
        head = at(".screenHead"),
        bar = at(".bottomBar"),
        // On a low screen the bar and the head move with the page.
        still = innerHeight > 520;
      return [
        words.top >= (still ? head.bottom : 0) &&
          words.bottom <= (still ? bar.top : innerHeight),
        !still || (pressed.top >= head.bottom && pressed.bottom <= note.top),
      ];
    });
  }
  await shop.setViewportSize({ width: 390, height: 844 });
  closed.push(await onward.isDisabled());
  await day("05-20").click({ force: true });
  const taken = [await say(), await on()];
  await day("05-06").click({ force: true });
  const soon = [await say(), await on()];
  await day("05-15").click();
  const one = [await say(), await on()];
  await day("05-17").click({ force: true });
  // Now there are days of their own to go on with.
  const over = [await say(), await on(), await onward.isDisabled()];
  await day("05-15").click();
  await day("05-16").click();
  const two = [await say(), await on()];
  // With the keyboard: one stop for the Tab key, and the arrows go by day and week.
  await day("05-15").focus();
  await shop.keyboard.press("ArrowDown");
  await shop.keyboard.press("ArrowRight");
  const moved = await focused(shop);
  await shop.keyboard.press("Enter");
  const keys = [
    await say(),
    await cart.locator("[data-day][tabindex='0']").count(),
  ];
  await cart.getByLabel("Return time").fill("18:30");
  const late = [
    await say(),
    await cart
      .getByRole("button", { name: "See available rentals" })
      .isDisabled(),
  ];
  await cart.getByLabel("Return time").fill("15:00");
  const wide = {};
  for (const width of [195, 320, 430]) {
    await shop.setViewportSize({ width, height: 700 });
    await shop.waitForTimeout(100);
    wide[width] = await cart.evaluate((e) => e.scrollWidth - e.clientWidth);
  }
  await shop.setViewportSize({ width: 390, height: 844 });
  // How they get it is chosen here too, and the two days are named after it.
  const names = () => cart.locator(".dayBox span").allInnerTexts(),
    bring = cart.getByRole("button", { name: "Delivery", exact: true }),
    way = [await names(), await bring.getAttribute("aria-pressed")];
  await bring.click();
  way.push(await names(), await bring.getAttribute("aria-pressed"));
  await cart.getByRole("button", { name: "See available rentals" }).click();
  await cart.waitFor({ state: "detached" });
  await rested(shop);
  const list = [
    new URL(shop.url()).searchParams.get("view"),
    await shop.locator(".dateLine").innerText(),
    await shop
      .locator(".offer", { hasText: "Tent, 10" })
      .locator(".price")
      .innerText(),
  ];
  // The list came after Home, without the calendar between them.
  await shop.goBack();
  await rested(shop);
  const home = [
    await shop.locator(".askDates").innerText(),
    await shop.locator("dialog[open]").count(),
  ];
  // It is still the delivery they chose.
  await shop.locator(".askDates").click();
  way.push(await bring.getAttribute("aria-pressed"));
  await shop.keyboard.press("Escape");
  await rested(shop);
  // From the cart it leads back to the cart, and closing it changes nothing.
  await turn(shop, "Rentals");
  await shop.getByRole("button", { name: "Add Chair", exact: true }).click();
  await shop.getByRole("button", { name: /^Cart/ }).click();
  const change = () =>
      checkout.getByRole("button", { name: "Edit", exact: true }).click(),
    when = () => checkout.locator(".dateLine").innerText();
  await change();
  await shop.keyboard.press("Escape");
  await rested(shop);
  const kept = await when();
  await change();
  await cart.getByRole("button", { name: /^Saturday, May 22/ }).click();
  await cart.getByRole("button", { name: "Use these dates" }).click();
  await rested(shop);
  const changed = [await when(), await cart.count(), await checkout.count()];
  return {
    ...{ box, head, quick, first, days, closed, taken, soon, one, over, two },
    ...{ clock, ways, near },
    ...{ moved, keys, late, wide, way, list, home, kept, changed },
  };
});
// The bar at the bottom of a phone, and what is behind its last button.
await step("tabs", async () => {
  const { shop, add, cart, box } = await visit({
      ...{ clock: true, opens: "09:00", closes: "17:00" },
      ...{ week: [1, 2, 3, 4, 5], delivery: true, miles: null },
      ...{ areasOnly: true, pickup: "2 Dock Road", accounts: "Optional" },
      ...{ upfront: "Percentage", upfrontAmount: 2500, tax: 8 },
      areas: [
        { name: "Lakes", codes: ["1"], fee: 4500, minimum: 10000 },
        { name: "Hills", codes: ["2"], fee: 0, minimum: 0 },
      ],
      siteDesign: {
        ...{ about: "Since 2019.", hero: "We bring it. ".repeat(30) },
        ...{ contact: "Call (404) 555-0142.", footer: "Tents of Tampa" },
        links: "https://example.com/us",
      },
    }),
    bar = shop.locator(".storeTabs"),
    many = shop.getByLabel("How many Chair"),
    tabs = () =>
      bar
        .locator("a, button")
        .evaluateAll((all) =>
          all.map((e) => e.getAttribute("aria-label") || e.innerText.trim()),
        ),
    empty = await tabs();
  await shop.getByRole("button", { name: /^Cart/ }).click();
  const none = [
    (await box.innerText()).replace(/\s+/g, " "),
    await bar.isVisible(),
  ];
  await shop.goBack();
  await box.waitFor({ state: "detached" });
  const said = shop.locator(".inCart"),
    before = [await said.count(), await said.innerText()];
  await add();
  const full = await tabs(),
    told = [...before, await said.innerText(), await shop.title()];
  await many.focus();
  const typing = await bar.isVisible();
  await many.blur();
  const after = await bar.isVisible();
  await turn(shop, "Menu");
  told.push(await shop.title());
  const menu = await shop.locator(".menu").innerText(),
    links = await shop
      .locator(".menu a")
      .evaluateAll((all) => all.map((e) => e.getAttribute("href"))),
    at = [
      new URL(shop.url()).searchParams.get("view"),
      await bar.locator("[aria-current]").innerText(),
    ];
  await shop.getByRole("button", { name: /^Sign in/ }).click();
  const account = await cart.getAttribute("aria-label");
  await shop.keyboard.press("Escape");
  await cart.waitFor({ state: "detached" });
  await rested(shop);
  await shop.reload({ waitUntil: "networkidle" });
  const again = await shop.getByRole("heading", { level: 1 }).innerText();
  return {
    ...{ empty, none, full, typing, after, menu, links, at, account, again },
    told,
  };
});
// What a visitor waits for. The page asks for the store's data once, before its script is
// there, and the screens of the staff are not in that script.
await step("loaded", async () => {
  const { context, page: shop } = await start({
      viewport: { width: 390, height: 844 },
    }),
    slug = new URL(store).searchParams.get("store"),
    scripts = "**/_next/static/**/*.js",
    asks = [],
    at = async (path, there) => {
      asks.length = 0;
      await shop.goto(url + path, { waitUntil: "networkidle" });
      if (there)
        await shop.getByRole("button", { name: "Add Chair" }).waitFor();
      return [...asks];
    };
  shop.on("request", (r) => {
    const { pathname, search } = new URL(r.url());
    if (pathname === "/api") asks.push(search.replace(slug, "SLUG"));
  });
  const visitor = [
      await at("/store?shop=" + slug, true),
      await at("/?store=" + slug, true),
    ],
    script = await shop.evaluate(() =>
      performance
        .getEntriesByType("resource")
        .filter((r) => r.name.endsWith(".js"))
        .reduce((sum, r) => sum + r.decodedBodySize, 0),
    );
  await context.addCookies(cookies);
  const owner = await at("/?store=" + slug + "&preview", true);
  await shop.route(scripts, (route) => route.abort());
  asks.length = 0;
  await shop.goto(url + "/store?shop=" + slug);
  await shop.waitForTimeout(300);
  return { visitor, script, owner, early: asks };
});
// The owner's card for sign-ups. On a phone it is a bar that waits until somebody looked
// further than the first screen, and makes room for whatever else needs the bottom.
await step("signup", async () => {
  const { shop, add } = await visit({}, undefined, (d) => {
      stocked(d);
      d.signup = {
        ...{ popup: true, footer: false, delay: 3, offer: "10% off" },
        ...{ title: "Join us", text: "Deals now and then." },
        ...{ button: "Send me the code", consent: "Unsubscribe any time." },
      };
    }),
    bar = shop.locator(".signupBar"),
    card = shop.locator(".signupCard"),
    form = shop.getByRole("dialog"),
    seen = {};
  // Small enough that there is something below.
  await shop.setViewportSize({ width: 390, height: 600 });
  await shop.waitForTimeout(3500);
  seen.first = await bar.count();
  await shop.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  await bar.waitFor();
  seen.bar = (await bar.innerText()).split(/\s*\n\s*/).filter(Boolean);
  seen.size = await bar.evaluate((e) => [e.offsetWidth, e.offsetHeight]);
  // Once it is there, it stands on the bar with the screens, not over it.
  await bar.evaluate((e) =>
    Promise.all(e.getAnimations().map((a) => a.finished)),
  );
  seen.over = await bar.evaluate(
    (e) =>
      e.getBoundingClientRect().bottom <=
      document.querySelector(".storeTabs").getBoundingClientRect().top,
  );
  // Not while somebody types.
  await turn(shop, "Rentals");
  const search = shop.getByRole("searchbox");
  await search.focus();
  seen.typing = await bar.isVisible();
  await search.blur();
  seen.typed = await bar.isVisible();
  await add();
  seen.cart = [await bar.isVisible(), await inCart(shop)];
  await shop.getByRole("button", { name: "Remove Chair" }).click();
  seen.after = await bar.isVisible();
  await bar.getByRole("button", { name: "Send me the code" }).click();
  await form.getByLabel("Email").waitFor();
  seen.form = [await form.innerText(), await bar.count()];
  await form.getByRole("button", { name: "Close" }).click();
  await form.waitFor({ state: "detached" });
  const later = async () => {
    // A form that closes goes one step back in the browser, which would stop the reload.
    await shop.waitForTimeout(300);
    await shop.reload({ waitUntil: "networkidle" });
    await shop.evaluate(() => scrollTo(0, 9999));
    await shop.waitForTimeout(3500);
    return [await bar.count(), await card.count()];
  };
  seen.closed = await later();
  await shop.evaluate(() => localStorage.clear());
  await shop.setViewportSize({ width: 1360, height: 900 });
  seen.computer = await later();
  return seen;
});
// Relay was updated while a page was open: what it loads later is no longer on the server.
await step("updated", async () => {
  const { context, page: old } = await start({
      viewport: { width: 1360, height: 900 },
      extraHTTPHeaders: { Origin: url },
    }),
    parts = "**/_next/static/chunks/**",
    gone = (route) => route.fulfill({ status: 404, body: "" });
  await context.addCookies(cookies);
  await old.goto(url + "/#Emails");
  const street = old.locator("[name=address]");
  await street.fill("1 Half Typed St");
  await old.route(parts, gone);
  await old.getByRole("button", { name: /^Edit/ }).first().click();
  const told = await old.getByRole("dialog").innerText();
  await old.getByRole("dialog").getByRole("button", { name: "Close" }).click();
  const typed = await street.inputValue();
  await old.unrouteAll({ behavior: "wait" });
  // The staff's own part, for a page that is still opening.
  const staff = async (route) => {
    const response = await route.fetch(),
      body = await response.text();
    if (body.includes("Start your free 30-day trial")) await gone(route);
    else await route.fulfill({ response });
  };
  await old.goto("about:blank");
  await old.route(parts, staff);
  await old.goto(url + "/#Orders");
  // Next has an empty alert of its own.
  const alert = old.getByRole("alert").filter({ hasText: /./ }),
    said = await alert.innerText();
  await old.unrouteAll({ behavior: "wait" });
  await alert.getByRole("button", { name: "Refresh" }).click();
  await old.getByRole("heading", { name: "Orders", level: 1 }).waitFor();
  return { told, typed, said };
});
await desk({ ...given, step, page, context, dialog, open, press, load, save });
await field({ ...given, step, start, page, dialog, open, blank, load });
// An item that is only delivered: a customer whose page is older than that rule, then one who
// lives too far away and one on a day without deliveries. Last of all, so that no other step
// finds it in the store.
const marquee = async () =>
  (await load()).products.find((p) => p.name === "Marquee");
await step("marqueeBooked", async () => {
  // One price for every address, whatever an earlier step left.
  await save({
    op: "settings",
    only: true,
    ...{ areas: "[]", areasOnly: false, miles: "null", deliveryFee: 2500 },
  });
  await save({
    op: "product",
    ...{ name: "Marquee", rate: 90000, basis: "Fixed", stock: 4 },
    visible: true,
  });
  const { id } = await marquee(),
    v = await visit(
      { crossSell: true },
      undefined,
      (d) => {
        d.products.find((p) => p.name === "Chair").related = [id];
      },
      { wide: 1024 },
    ),
    { shop, box, field } = v,
    delivery = box.getByLabel(/^Delivery · /),
    now = async () => ({
      on: await delivery.isChecked(),
      locked: await box.getByLabel(/^Pickup · /).isDisabled(),
      why: await box.locator("#onlyDelivered").allInnerTexts(),
      from: await box.locator(".coPlace b").innerText(),
      fee: (await v.sum()).includes("Delivery"),
    });
  await v.add();
  await shop.getByRole("button", { name: "Add Marquee", exact: true }).click();
  await v.review();
  await v.details();
  await field("Full name").fill(mine.name);
  await field("Email").fill("tent-" + email);
  const before = await now();
  await v.last();
  // The owner makes the rule in the form of the item.
  await open("Inventory");
  await page.getByRole("button", { name: "Marquee", exact: true }).click();
  await dialog.getByLabel(/^Delivery only/).check();
  await press("Save item");
  await dialog.waitFor({ state: "detached" });
  const saved = (await marquee()).deliveryOnly;
  await v.go("Request booking");
  // It says so in the step where the delivery is chosen.
  await box.getByText("Choose delivery and enter an address.").waitFor();
  const told = await box
      .getByText("Choose delivery and enter an address.")
      .innerText(),
    after = {
      ...(await now()),
      name: await field("Full name").inputValue(),
    };
  await v.go("1. Review");
  after.items = [
    await field("How many Chair").inputValue(),
    await field("How many Marquee").inputValue(),
  ];
  await v.details();
  // In the same tab after a reload it is still not what they had chosen themselves.
  await shop.reload({ waitUntil: "networkidle" });
  const reload = await now();
  await v.go("1. Review");
  await v.go("Remove Marquee");
  await v.details();
  const without = await now();
  await v.go("1. Review");
  await v.go("Add Marquee");
  await v.details();
  const again = await now();
  await field("Delivery address").fill(mine.address);
  await v.last();
  await v.go("Request booking");
  const title = shop.getByRole("heading", { name: /received/ });
  await title.waitFor();
  const number = Number((await title.innerText()).match(/#(\d+)/)[1]),
    made = (await load()).orders.find((o) => o.id === number);
  await shop.getByRole("button", { name: "Continue browsing" }).click();
  return {
    before,
    saved,
    told,
    after,
    reload,
    without,
    again,
    made: [made.delivery, made.fee > 0, made.address],
    // The next cart starts with their own choice.
    next: await shop.getByLabel("Pickup", { exact: true }).count(),
    card: await shop
      .locator(".offer", { hasText: "Marquee" })
      .locator(".stock")
      .allInnerTexts(),
  };
});
await step("marqueeAway", async () => {
  const far = await visit({
    areas: [{ name: "Tampa", codes: ["336"], fee: 9900, minimum: 0 }],
    areasOnly: true,
  });
  await far.shop
    .getByRole("button", { name: "Add Marquee", exact: true })
    .click();
  await far.review();
  await far.details();
  await far.field("Full name").fill(mine.name);
  await far.field("Email").fill("far-" + email);
  await far.field("Delivery address").fill(mine.address);
  await far.field("Postal code").fill("90210");
  await far.go("Review & confirm");
  const wrong = far.box.locator('[data-at="zip"]'),
    said = await wrong.locator(".fault").innerText(),
    // It goes no further than the field it is about.
    send = [await focused(far.shop), await far.field("Full name").count()];
  // Every day of the coming month has its deliveries.
  const limit = {
      ...{ counts: "Deliveries", back: false, pickup: true },
      full: Array.from({ length: 30 }, (_, n) =>
        new Date(Date.now() + (n - 2) * 86400000).toISOString().slice(0, 10),
      ),
      ...{ closed: [], busy: {} },
    },
    full = await visit({}, undefined, (d) => Object.assign(d, { limit })),
    add = (name) =>
      full.shop
        .getByRole("button", { name: "Add " + name, exact: true })
        .isDisabled(),
    card = (v) =>
      v.shop
        .locator(".offer", { hasText: "Marquee" })
        .locator(".stock")
        .allInnerTexts();
  // A month without any deliveries, which no sentence by the dates says.
  const never = [{ from: "2020-01-01", to: "2099-12-31" }],
    none = await visit({}, undefined, (d) => {
      d.limit = { ...limit, full: [], closed: never };
    }),
    // A store that has nothing somebody could pick up on a full day.
    tents = await visit({}, undefined, (d) => {
      d.limit = limit;
      d.products = d.products.filter((p) => p.deliveryOnly);
    });
  // Before somebody chose dates an item that is gone asks for them, and says nothing.
  for (const v of [full, none]) await days(v.shop);
  return {
    said,
    send,
    full: [await add("Marquee"), await add("Chair")],
    note: await full.shop.locator(".fullDays").innerText(),
    card: await card(none),
    tents: await tents.shop.locator(".fullDays").innerText(),
  };
});
// Staff: such an order starts as a delivery, and is only a pickup when they say so.
await step("marqueeStaff", async () => {
  await open("Orders");
  await page.getByRole("button", { name: "New order" }).first().click();
  const deliver = dialog.getByLabel("Deliver this order"),
    note = dialog.getByText("Marquee is delivery only"),
    plus = (name) => dialog.getByRole("button", { name, exact: true }).click(),
    steps = [await deliver.isChecked()];
  await plus("Add Marquee");
  await note.waitFor();
  steps.push(await deliver.isChecked());
  await plus("Remove Marquee");
  await note.waitFor({ state: "detached" });
  steps.push(await deliver.isChecked());
  await plus("Add Marquee");
  await note.waitFor();
  await deliver.uncheck();
  const warned = await note.innerText();
  await plus("Add Chair");
  steps.push(await deliver.isChecked());
  await dialog.getByRole("combobox", { name: "Customer" }).fill("Dev");
  await dialog.getByRole("option", { name: /^Dev/ }).first().click();
  await press("Reserve order");
  await dialog.waitFor({ state: "detached" });
  const made = (await load()).orders.toSorted((a, b) => b.id - a.id)[0];
  await save({
    op: "product",
    ...{ name: "Awning", rate: 20000, basis: "Fixed", stock: 4 },
    ...{ visible: false, deliveryOnly: true },
  });
  await order(made.id);
  await tap("Edit order");
  await note.waitFor();
  await page.waitForTimeout(300);
  const opened = await deliver.isChecked();
  // Somebody fetches the one, so the other goes with it.
  await plus("Add Awning");
  await dialog.getByText("Marquee and Awning are delivery only").waitFor();
  await page.waitForTimeout(300);
  const second = await deliver.isChecked();
  page.once("dialog", (d) => d.accept());
  await press("Close");
  await dialog.waitFor({ state: "detached" });
  return {
    steps,
    warned,
    made: [made.delivery, made.fee, made.lines.length],
    opened,
    second,
  };
});
// A store that delivers everything and wants to stop: Relay asks for the tick to be taken off
// first, so the form has to have it.
await step("marqueeAlways", async () => {
  const whole = (deliveryOnly, delivery = true) =>
    save({ op: "settings", only: true, delivery, deliveryOnly });
  await whole(true);
  // An order there is a delivery with its price from the start.
  await open("Orders");
  await page.getByRole("button", { name: "New order" }).first().click();
  const fee = await dialog.getByLabel("Delivery fee ($)").inputValue();
  await press("Close");
  await dialog.waitFor({ state: "detached" });
  const stops = await whole(false, false),
    tick = dialog.getByLabel(/^Delivery only/),
    forms = {};
  for (const name of ["Chair", "Marquee", "Awning"]) {
    await open("Inventory");
    await page.getByRole("button", { name, exact: true }).click();
    await dialog.getByRole("button", { name: "Save item" }).waitFor();
    forms[name] = await tick.count();
    if (!forms[name]) continue;
    await tick.uncheck();
    // Pressed by mistake, it is still there to be ticked again.
    forms[name] = [await tick.count(), await tick.isChecked()];
    await press("Save item");
    await dialog.waitFor({ state: "detached" });
  }
  return { fee, stops, forms, then: await whole(false, false) };
});
// The dispatch board: who has which stop, a stop opened, one given to a crew, and a run put in
// another order with the keyboard alone.
await step("board", async () => {
  const day = new Date(Date.now() + 70 * 864e5).toISOString().slice(0, 10),
    last = new Date(Date.now() + 71 * 864e5).toISOString().slice(0, 10),
    chair = (await load()).products.find((p) => p.name === "Chair").id;
  await save({
    op: "settings",
    only: true,
    delivery: true,
    crews: JSON.stringify([{ name: "Blue van" }, { name: "Green van" }]),
  });
  const [blue, green] = (await load()).settings.crews.map((c) => c.id),
    made = [];
  for (const [fromTime, crew] of [
    ["09:00", blue],
    ["11:30", blue],
    ["13:00", green],
    ["16:00", null],
  ]) {
    await save({
      op: "order",
      ...{ c: people.dev, start: day, end: last, delivery: true },
      ...{ timed: true, fromTime, toTime: "18:00" },
      ...{ address: "4 Elm St, Clearwater, FL 33755", zip: "33755" },
      lines: [{ id: chair, qty: 1 }],
    });
    const { id } = (await load()).orders.toSorted((a, b) => b.id - a.id)[0];
    made.push(id);
    await save({ op: "assign", jobs: [{ id, leg: "out", crew }] });
  }
  // What the board says, with 1, 2, 3 and 4 for the orders made here.
  const words = async (on) =>
      made.reduce(
        (t, id, i) => t.replaceAll("#" + id, "#" + (i + 1)),
        (await on.innerText()).replace(/\s+/g, " "),
      ),
    // Blue van, Green van, Unassigned: a card for each that has a stop.
    cards = page.locator(".runCard"),
    stops = async (n) =>
      (await cards.nth(n).locator(".stopText b").allInnerTexts()).map(
        (t) => made.findIndex((id) => t.includes("#" + id)) + 1,
      ),
    shot = () => page.evaluate(() => document.activeElement.ariaLabel);
  await open("Delivery run", "Dispatch board");
  await page.getByLabel("Delivery day").fill(day);
  await cards.nth(2).waitFor();
  const line = (await words(page.locator(".pageHead"))).replace(/^.*? · /, ""),
    pills = await page.locator(".boardCounts").innerText(),
    seen = [await words(cards.nth(1)), await words(cards.nth(2))];
  // Opened, a stop has all that its crew needs, and the way there.
  const more = cards.nth(1).locator(".stopMore"),
    shut = await more.isVisible();
  await cards.nth(1).getByRole("button", { name: "Open stop" }).click();
  const opened = [
    shut,
    await more.isVisible(),
    await more.getByRole("link", { name: "Call" }).getAttribute("href"),
    await more.getByRole("link", { name: "4 Elm St" }).getAttribute("href"),
  ];
  // The stop nobody has goes to a crew.
  await cards.nth(2).getByRole("button", { name: "Assign crew" }).click();
  await page.waitForTimeout(100);
  const at = await focused(page);
  await page.keyboard.press("Enter");
  await page.getByText("Blue van has this stop").first().waitFor();
  await cards.nth(2).waitFor({ state: "detached" });
  const given = await stops(0);
  // The first stop goes to the end, with the keyboard alone, and the focus stays on its button.
  await page.getByRole("button", { name: "Change order, Blue van" }).focus();
  await page.keyboard.press("Enter");
  await page.locator("#move-down-out" + made[0]).focus();
  await page.keyboard.press("Enter");
  const held = (await shot()) === "Move down, order #" + made[0];
  await page.keyboard.press("Enter");
  // It is the last one now, and only the way up is left.
  const turned = (await shot()) === "Move up, order #" + made[0],
    moved = await stops(0);
  await cards.nth(0).getByRole("button", { name: "Cancel" }).click();
  const back = await stops(0);
  await page.getByRole("button", { name: "Change order, Blue van" }).click();
  await page.locator("#move-down-out" + made[0]).click();
  await cards.nth(0).getByRole("button", { name: "Save order" }).click();
  await cards.nth(0).getByText("In the order you chose.").waitFor();
  const kept = await stops(0);
  // Split the day proposes, and saves nothing by itself.
  await page.getByRole("button", { name: "Split the day" }).click();
  await dialog.getByText("Crews working this day").waitFor();
  await press("Cancel");
  await dialog.waitFor({ state: "detached" });
  // On a small phone it is all there, and large enough for a finger.
  await page.setViewportSize({ width: 320, height: 640 });
  const small = await page.evaluate(() => [
    document.documentElement.scrollWidth - innerWidth,
    [...document.querySelectorAll(".board button, .board select")]
      .filter((b) => b.checkVisibility() && !b.closest(".eyebrow"))
      .filter((b) => b.getBoundingClientRect().height < 43.5)
      .map((b) => b.ariaLabel || b.innerText),
  ]);
  await page.setViewportSize({ width: 1360, height: 900 });
  // A day without a stop says so.
  await page.getByRole("button", { name: "Next day" }).click();
  await page.getByRole("button", { name: "Next day" }).click();
  await page.getByText("No stops this day").waitFor();
  return {
    ...{ line, pills, seen, opened, at, given },
    ...{ held, turned, moved, back, kept, small },
  };
});
// An automation writes a task down, and somebody at the event ticks it off on a phone.
await step("tasks", async () => {
  const day = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 10),
    last = new Date(Date.now() + 91 * 864e5).toISOString().slice(0, 10),
    chair = (await load()).products.find((p) => p.name === "Chair").id;
  await save({
    op: "rules",
    ...{ name: "Wash the chairs", enabled: true, event: "Reserved" },
    ...{ action: "Create task", text: "Two buckets" },
  });
  await save({
    op: "order",
    ...{ c: people.dev, start: day, end: last },
    lines: [{ id: chair, qty: 1 }],
  });
  const done = async () => (await load()).tasks[0]?.done,
    before = await done(),
    row = page.locator("tbody tr", { hasText: "Two buckets" }),
    ticked = [];
  await page.setViewportSize({ width: 390, height: 844 });
  await open("Automations");
  const { height } = await row
    .getByRole("button", { name: "Complete" })
    .boundingBox();
  for (const [name, then] of [
    ["Complete", "Reopen"],
    ["Reopen", "Complete"],
  ]) {
    await row.getByRole("button", { name }).click();
    await row.getByRole("button", { name: then }).waitFor();
    ticked.push(await done());
  }
  await page.setViewportSize({ width: 1360, height: 900 });
  return { before, high: height >= 43.5, ticked };
});
// Somebody opens their second business in another tab. The page that is still open shows and
// changes nothing of it, and what was typed there is not lost.
await step("elsewhere", async () => {
  const { context: own, page: tab } = await start({
      viewport: { width: 1360, height: 900 },
      extraHTTPHeaders: { Origin: url },
    }),
    team = async (data) => {
      const r = await own.request.post(url + "/team", { data });
      if (!r.ok()) throw Error(await r.text());
    },
    where = async () =>
      (await (await own.request.get(url + "/api")).json()).workspace.space,
    at = tab.locator(".orderPage h1"),
    told = tab.getByRole("dialog", {
      name: "You are in another business now",
    });
  await team({ op: "login", email: given.me, password: given.password });
  const first = await where();
  await tab.goto(url + "/#Orders/" + orders.long);
  await at.waitFor();
  const slug = "second-" + Date.now().toString(36);
  await team({ op: "create", name: "Second Shop", slug });
  const second = await where(),
    look = () => tab.evaluate(() => dispatchEvent(new Event("focus")));
  await look();
  await told.waitFor();
  const text = await told.innerText(),
    under = await at.innerText();
  await told.getByRole("button", { name: "Go on with Pages Co" }).click();
  await told.waitFor({ state: "detached" });
  const back = [await at.innerText(), (await where()) === first];
  // What was typed is saved nowhere else, and is still there afterwards.
  await tab
    .locator(".orderPage")
    .getByRole("button", { name: "Add payment" })
    .first()
    .click();
  const amount = tab.getByLabel("Amount ($)");
  await amount.fill("1.25");
  await team({ op: "switch", space: second });
  await tab.getByRole("button", { name: "Record payment" }).click();
  await told.waitFor();
  await told.getByRole("button", { name: "Go on with Pages Co" }).click();
  await told.waitFor({ state: "detached" });
  const kept = await amount.inputValue();
  await tab.getByRole("button", { name: "Record payment" }).click();
  await amount.waitFor({ state: "detached" });
  const paid = (await (await own.request.get(url + "/api")).json()).orders
    .find((o) => o.id === orders.long)
    .payments.at(-1).amount;
  // Or the other one, from its start.
  await team({ op: "switch", space: second });
  await look();
  await told.getByRole("button", { name: "Open Second Shop" }).click();
  await tab.locator("aside", { hasText: "Second Shop" }).waitFor();
  return {
    text,
    under,
    back,
    kept,
    paid,
    hash: await tab.evaluate(() => location.hash),
  };
});
await browser.close();
console.log(JSON.stringify(out));
