// Test helper: what people see on a phone of the services that a store connects.
//   node connections-walk.mjs <texts|books|visitors|domain|cards|held> '<{"url", "store", "cookies", …} as JSON>'
// The test that has the service, or its stand-in, starts it in the middle of its work
// (`browse` in qa_helpers.py). It prints one JSON line with what was there after every step,
// and that test says what it should be.
import { createRequire } from "node:module";
// require() also finds a Playwright installed globally (NODE_PATH); import does not.
const { chromium } = createRequire(import.meta.url)("playwright");

const part = process.argv[2],
  { url, store, cookies, crew, order, names, square } = JSON.parse(
    process.argv[3],
  ),
  out = { problems: [] },
  browser = await chromium.launch(),
  SMALL = { width: 390, height: 844 };
async function start(cookies) {
  const context = await browser.newContext({
      viewport: SMALL,
      isMobile: true,
      hasTouch: true,
    }),
    page = await context.newPage();
  if (cookies) await context.addCookies(cookies);
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => out.problems.push(e.message));
  return page;
}
// How far the page is wider than the phone, and what stands behind its edge: also in a row to
// swipe, where nobody looks for it.
const beside = (page) =>
  page.evaluate(() => [
    document.documentElement.scrollWidth - innerWidth,
    [...document.querySelectorAll("main :is(button, a, input, select, dd, p)")]
      .filter((e) => e.checkVisibility() && !e.closest(".offscreen"))
      .filter((e) => e.getBoundingClientRect().right > innerWidth)
      .map((e) => e.innerText || e.name),
  ]);
const open = async (page, tab) => {
    await page.goto("about:blank");
    await page.goto(url + "/#" + tab);
    await page.getByRole("heading", { name: tab, level: 1 }).waitFor();
  },
  // A card on the Connections page, unfolded.
  card = async (page, name) => {
    await open(page, "Connections");
    const box = page.locator("article.connection", {
      has: page.getByRole("heading", { name, level: 2 }),
    });
    await box.waitFor();
    if (
      !(await box
        .locator("details")
        .first()
        .evaluate((e) => e.open))
    )
      await box.locator("summary").first().click();
    return box;
  };

const parts = {
  async texts() {
    // A customer who wants texts, first with a number that Relay does not text.
    const shop = await start(),
      press = (name) => shop.getByRole("button", { name }).first().click(),
      tick = shop.getByLabel("Send me text updates (optional)."),
      phone = shop.getByLabel(/^Phone/);
    await shop.goto(url + "/store?shop=" + store);
    await press("Add Tent");
    await press("Review booking");
    await press("Continue to details");
    await shop.getByLabel("Full name").fill(names.customer);
    await shop.getByLabel("Email").fill("walk-" + store + "@example.com");
    await phone.fill("+44 7700 900123");
    await press("Review & confirm");
    out.ticked = await tick.isChecked();
    out.agreesTo = await shop
      .locator("small", { hasText: "Reply HELP" })
      .innerText();
    await tick.check();
    await press("Request booking");
    out.refused = await shop
      .getByText("Check your phone number.")
      .first()
      .innerText();
    await press("2. Details");
    await phone.fill(names.phone);
    await press("Review & confirm");
    // The yes was for the other number.
    out.kept = await tick.isChecked();
    await tick.check();
    await press("Request booking");
    await shop.getByRole("heading", { name: /received/ }).waitFor();
    // The store has no logo: its first letter stands for it, in its own color.
    out.head = await shop.locator(".screenHead").evaluate((e) => {
      const mark = e.querySelector(".mark");
      return [
        mark.innerText,
        e.querySelector("b").innerText,
        getComputedStyle(mark).backgroundColor ===
          getComputedStyle(document.querySelector("main .primary"))
            .backgroundColor,
      ];
    });
    out.shop = await beside(shop);

    // The owner changes a text. Every detail that can go into it is in sight.
    const page = await start(cookies),
      box = await card(page, "Texts");
    await box
      .getByRole("button", { name: "Change the words of Booking confirmed" })
      .click();
    const group = box.getByRole("group", { name: "Put in" });
    out.details = await group.getByRole("button").allInnerTexts();
    out.card = await beside(page);
    await group.getByRole("button", { name: "Store name" }).click();
    out.put = await box.getByRole("textbox", { name: /^Words/ }).inputValue();
    await box.getByRole("button", { name: "Cancel" }).click();

    // The crew says that it is on the way, and the office reads it on the order.
    const van = await start(crew);
    await van.goto(url + "/");
    await van
      .getByRole("button", {
        name: new RegExp(`^(Packing list of|Open stop,) order #${order}$`),
      })
      .first()
      .click();
    await van
      .getByRole("button", { name: "Tell them we are on our way" })
      .click();
    out.told = await van.locator(".texted").innerText();
    out.van = await beside(van);
    await open(page, "Orders");
    await page
      .getByRole("searchbox", { name: "Search orders" })
      .fill("#" + order);
    await page
      .getByRole("button", { name: new RegExp(`^#${order}\\b`) })
      .first()
      .click();
    await page.locator("summary", { hasText: "Emails and texts" }).click();
    const sent = page.locator("details.mail", { hasText: "On our way" });
    await sent.locator("summary").click();
    out.history = await sent.innerText();
    out.order = await beside(page);
  },
  async books() {
    const page = await start(cookies),
      box = await card(page, "QuickBooks"),
      settings = box.locator("details", {
        has: page.locator("summary", { hasText: "Settings" }),
      });
    await box.getByLabel("Find a booking by number or name").waitFor();
    out.line = await box.locator(".booksSum").innerText();
    out.rows = await box.locator(".booksList b").allInnerTexts();
    // One mark that says it opens, at the right end of the line.
    out.fold = await settings
      .last()
      .locator("summary")
      .evaluate((e) => {
        const [line, arrow] = [e, e.querySelector("svg")].map((v) =>
          v.getBoundingClientRect(),
        );
        return [getComputedStyle(e).display, line.right - arrow.right < 12];
      });
    await settings.last().locator("summary").click();
    out.asks = await settings
      .last()
      .locator("label")
      .evaluateAll((all) => all.map((e) => e.firstChild.textContent));
    out.card = await beside(page);
  },
  async visitors() {
    const page = await start(cookies);
    await open(page, "Visitors");
    await page.getByRole("heading", { name: "Visitors by day" }).waitFor();
    out.figures = (await page.locator(".figure").allInnerTexts()).map((v) =>
      v.replace(/\s*\n\s*/g, " | "),
    );
    // A value on two lines is one that did not fit.
    out.broken = await page
      .locator(".figure strong")
      .evaluateAll((all) =>
        all
          .filter(
            (e) =>
              e.getBoundingClientRect().height >
              1.5 * parseFloat(getComputedStyle(e).lineHeight),
          )
          .map((e) => e.innerText),
      );
    out.chosen = await page
      .getByRole("group", { name: "Period" })
      .locator("[aria-pressed=true]")
      .innerText();
    out.page = await beside(page);
    await page.getByRole("button", { name: "7 days" }).click();
    await page
      .locator(".visitors[aria-busy=false] [aria-pressed=true]", {
        hasText: "7 days",
      })
      .waitFor();
    out.week = await beside(page);
    const box = await card(page, "Visitor stats");
    out.card = await beside(page);
    await box.getByRole("button", { name: "Open Visitors" }).click();
    await page.getByRole("heading", { name: "Visitors", level: 1 }).waitFor();
  },
  async domain() {
    const page = await start(cookies),
      box = await card(page, "Your store's address");
    out.records = (await box.locator(".record").allInnerTexts()).map((v) =>
      v.replace(/\s*\n\s*/g, " | "),
    );
    // What the owner has to do has the whole width of the card.
    out.across = await box
      .locator("p")
      .first()
      .evaluate((e) => e.offsetWidth / e.closest("article").offsetWidth > 0.85);
    out.card = await beside(page);
  },
  // An owner who has never seen a key: from the first steps to the first card, and all that can
  // be changed afterwards. `square` has a key, a wrong one, and where the stand-in listens.
  async cards() {
    const page = await start(cookies),
      box = page.locator("article.connection", {
        has: page.getByRole("heading", { name: "Card payments", level: 2 }),
      }),
      press = (name) => box.getByRole("button", { name, exact: true }).click(),
      field = box.getByLabel("Production Access token"),
      flat = (v) => v.replace(/\s*\n\s*/g, " | "),
      // How it stands: the word at the top of the card, and the sentence under its name.
      stands = async (word) => {
        await box
          .locator(".pill", { hasText: new RegExp(`^${word}$`) })
          .waitFor();
        return box.locator("h2 + p").innerText();
      };
    out.asked = [];
    out.wide = [];
    page.on("dialog", (e) => {
      out.asked.push(e.message());
      e.accept();
    });
    // Nothing sticks out, also on the smallest phones.
    const look = async (name) => {
      for (const width of [320, 390]) {
        await page.setViewportSize({ ...SMALL, width });
        const [wider, behind] = await beside(page);
        if (wider > 0 || behind.length)
          out.wide.push([name, width, wider, behind]);
      }
    };
    await page.goto(url + "/#Overview");
    const steps = page.locator(".firstSteps");
    await steps.waitFor();
    out.step = flat(await steps.innerText());
    // A server that cannot keep a key says so before anybody goes and gets one.
    await page.route("**/connections", async (route) => {
      const response = await route.fetch(),
        v = await response.json();
      v.cards.cards.unready = "No key can be kept here.";
      await route.fulfill({ response, json: v });
    });
    await steps.getByRole("button", { name: "Set up payments" }).click();
    await press("Use Square");
    out.unready = [
      flat(await box.locator(".note").innerText()),
      await field.count(),
    ];
    await press("Not now");
    await page.unroute("**/connections");
    await page.goto("about:blank");
    await page.goto(url + "/#Overview");
    await steps.getByRole("button", { name: "Set up payments" }).click();
    await press("Use Square");
    await field.waitFor();
    out.focus = await page.evaluate(() => document.activeElement.textContent);
    out.hidden = await field.getAttribute("type");
    await look("key");
    // The wrong one of the keys on that page. What they pasted stays, and the sentence is beside
    // the button they pressed.
    await field.fill(square.wrong);
    await press("Turn on card payments");
    const alert = box.locator("form").getByRole("alert");
    out.wrong = await alert.innerText();
    out.stays = (await field.inputValue()) === square.wrong;
    out.seen = await alert.evaluate((e) => {
      const { top, bottom } = e.getBoundingClientRect();
      return top > 0 && bottom < innerHeight;
    });
    await look("wrong");
    await field.fill(square.key);
    await press("Turn on card payments");
    out.on = await stands("On");
    out.first = flat(await box.locator(".note").first().innerText());
    // The button stood far below. What they see now is the top of the card, and not its end.
    out.top = await box.locator(".pill, .note b").evaluateAll((all) =>
      all.slice(0, 2).map((e) => {
        const { top, bottom } = e.getBoundingClientRect();
        return top > 0 && bottom < innerHeight;
      }),
    );
    await look("on");
    await press("Change");
    const save = box.getByRole("button", { name: "Use this location" });
    out.same = await save.isDisabled();
    await look("places");
    await box.getByLabel(/^Lake Road/).check();
    await save.click();
    await page.getByText("The money goes to Lake Road now").waitFor();
    out.moved = await stands("On");
    await press("Check again");
    await page.getByText("Everything works", { exact: true }).waitFor();
    out.well = true;
    // Somebody makes a new key at Square, so the old one ends.
    const { key } = await (
      await fetch(square.at + "/__step", {
        method: "POST",
        body: JSON.stringify({ key: square.key, do: "replace" }),
      })
    ).json();
    await press("Check again");
    out.ended = await stands("Needs attention");
    out.found = await box.locator("small[role=status]").innerText();
    // They pressed again and it is as before: that has to be seen too.
    await press("Check again");
    out.again = await box.getByText("Asked just now.").innerText();
    await look("problem");
    await page.goto("about:blank");
    await page.goto(url + "/#Overview");
    await page
      .getByRole("button", { name: "Open Connections" })
      .first()
      .click();
    // The form for the new key is open by itself.
    await field.fill(key);
    await press("Use this key");
    out.renewed = await stands("On");
    await press("Stop taking cards");
    out.paused = await stands("Paused");
    await press("Take cards with Square");
    out.back = await stands("On");
    await open(page, "Settings");
    out.settings = flat(
      await page.getByRole("button", { name: /^Card payments/ }).innerText(),
    );
    await page.getByRole("button", { name: /^Card payments/ }).click();
    await box.waitFor();
    if (!(await box.locator("details").evaluate((e) => e.open)))
      await box.locator("summary").click();
    // The key itself is nowhere on the page, nor kept by the browser.
    out.leaks = await page.evaluate(
      (keys) =>
        [
          document.documentElement.outerHTML,
          JSON.stringify({ ...localStorage, ...sessionStorage }),
        ].filter((v) => keys.some((k) => v.includes(k))).length,
      [square.key, key],
    );
    await press("Disconnect Square");
    out.off = await stands("Not set up");
  },
  // Money is still open at Square, so it cannot be left yet. `square.other` is a key of another
  // business there.
  async held() {
    const page = await start(cookies),
      box = await card(page, "Card payments"),
      press = (name) => box.getByRole("button", { name, exact: true }).click(),
      flat = (v) => v.replace(/\s*\n\s*/g, " | "),
      seen = (e) => {
        const { top, bottom } = e.getBoundingClientRect();
        return top >= 0 && bottom <= innerHeight;
      };
    await press("New key");
    await box.getByLabel("Production Access token").fill(square.other);
    await press("Use this key");
    const form = box.locator("form");
    await form.getByRole("alert").waitFor();
    out.refused = flat(await form.innerText());
    out.beside = await form.getByRole("link", { name: "Open order" }).count();
    out.wide = await beside(page);
    await press("Not now");
    await press("Disconnect Square");
    const note = box.locator(".note", { hasText: "Square is still needed" });
    await note.waitFor();
    out.needed = flat(await note.innerText());
    // Where the keyboard and a screen reader go on, and in sight.
    out.focus = await page.evaluate(() =>
      document.activeElement.innerText.startsWith("Square is still needed"),
    );
    out.seen = await note.evaluate(seen);
  },
};
try {
  await parts[part]();
} catch (e) {
  out.stopped = e.message.slice(0, 700);
}
await browser.close();
console.log(JSON.stringify(out));
