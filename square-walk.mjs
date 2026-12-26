// Test helper: card payments with Square as an owner and a customer see them, from pasting the
// key to a paid booking, a deposit of which a part is kept, and a refund.
//   node square-walk.mjs '<{"url", "store", "space", "cookies", "keys", "customer"} as JSON>'
// The owner is at a computer and the customer on a phone. Relay is the real one. Square and its
// card field are square-stand-in.py: the browser gets the field from there under Square's own
// address, so the rules for what the page may load are the real ones too. It prints one JSON line
// with what was there after every step, and square-pages-test.py says what it should be.
// SQUARE_SHOTS=<folder> saves a picture of each step.
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
// require() also finds a Playwright installed globally (NODE_PATH); import does not.
const { chromium } = createRequire(import.meta.url)("playwright");

const given = JSON.parse(process.argv[2]),
  { url, store, space, cookies, keys, customer } = given,
  out = { problems: [], blocked: [], failed: {} },
  shots = process.env.SQUARE_SHOTS,
  browser = await chromium.launch(),
  PHONE = {
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  },
  WIDE = { viewport: { width: 1360, height: 900 } },
  wait = (ms) => new Promise((done) => setTimeout(done, ms)),
  flat = (v) => v.replace(/\s*\n\s*/g, " | ").trim();
async function start(options, listens = true) {
  const context = await browser.newContext(options),
    page = await context.newPage();
  page.setDefaultTimeout(10000);
  page.on("pageerror", (e) => out.problems.push(e.message));
  // What the page was not allowed to load or do.
  page.on("console", (m) => {
    if (listens && /Content Security Policy|Refused to/i.test(m.text()))
      out.blocked.push(m.text());
  });
  await context.route(/^https:\/\/(sandbox\.)?web\.squarecdn\.com\//, (route) =>
    route
      .fetch({
        url: "http://127.0.0.1:3203" + new URL(route.request().url()).pathname,
      })
      .then((response) => route.fulfill({ response })),
  );
  return page;
}
const square = async (what, body) =>
    (
      await fetch("http://127.0.0.1:3203/__" + what, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body || {}),
      })
    ).json(),
  sql = (text) =>
    execFileSync("psql", ["-XAt", "-d", "relaycoretest", "-c", text], {
      encoding: "utf8",
    }).trim(),
  picture = async (page, name, options) => {
    if (!shots) return;
    await page.evaluate(() => document.fonts.ready);
    await page.screenshot({ path: `${shots}/${name}.png`, ...options });
  },
  // How far the page goes over the edge of the phone.
  wide = (page) =>
    page.evaluate(() => document.documentElement.scrollWidth - innerWidth),
  // Whether another page can have it inside itself, to make somebody press what they do not see.
  framed = async (address) => {
    // That it is refused is what is asked here, and no fault.
    const other = await start(WIDE, false);
    await other.goto(url + "/health");
    await other.evaluate((src) => {
      const frame = document.createElement("iframe");
      frame.src = src;
      return new Promise((done) => {
        frame.onload = done;
        document.body.append(frame);
      });
    }, address);
    const there = await other
      .frameLocator("iframe")
      .locator("main")
      .count()
      .catch(() => 0);
    await other.context().close();
    return there > 0;
  },
  // One step that goes wrong does not hide what it saw, but those after it build on it.
  step = async (name, page, work) => {
    if (Object.keys(out.failed).length) return;
    try {
      out[name] = await work();
      await picture(page(), name);
    } catch (e) {
      out.failed[name] = e.message.split("\n").slice(0, 4).join(" ");
      await picture(page(), name + "-failed").catch(() => {});
    }
  };

const office = await start(WIDE);
await office.context().addCookies(cookies);
let guest;
const // ---- The office
  cards = office.locator("article.connection", {
    has: office.getByRole("heading", { name: "Card payments", level: 2 }),
  }),
  dialog = office.locator("dialog[open]").last(),
  sheet = office.locator(".orderPage"),
  tap = (name) => sheet.getByRole("button", { name }).first().click(),
  open = async (hash) => {
    await office.goto("about:blank");
    await office.goto(url + "/#" + hash);
  },
  connections = async () => {
    await open("Connections");
    await cards.waitFor();
    if (!(await cards.locator("details").evaluate((e) => e.open)))
      await cards.locator("summary").first().click();
  },
  order = async (id) => {
    await open("Orders/" + id);
    await sheet
      .getByRole("heading", { name: new RegExp(`#${id}$`), level: 1 })
      .waitFor();
  },
  // What the order says about the money, as somebody reads it.
  money = async (id) => {
    await order(id);
    return flat(
      (
        await sheet
          .locator("section, article")
          .filter({ has: office.getByRole("heading", { name: "Payment" }) })
          .last()
          .innerText()
      ).replace(/\t/g, " "),
    );
  },
  // ---- The customer
  field = () => guest.frameLocator(".cardField iframe"),
  press = (name) => guest.getByRole("button", { name }).first().click(),
  ready = () => guest.locator(".cardField.ready iframe").waitFor(),
  // What Square's own fields get. Everything about the card is typed there and nowhere else.
  type = async (
    number,
    { date = "11/31", code = "111", zip = "30303" } = {},
  ) => {
    await field().getByLabel("Card number").fill(number);
    await field().getByLabel("Expiration date").fill(date);
    await field().getByLabel("CVV").fill(code);
    await field().getByLabel("Postal code").fill(zip);
  },
  title = () => guest.locator("main h1").innerText(),
  main = async () => flat(await guest.locator("main").innerText()),
  // A request from the store, as far as its last button: the page to pay on, or the thank you.
  request = async (who) => {
    // Somebody else, whose phone was never here.
    await guest?.context().close();
    guest = await start(PHONE);
    await guest.goto(url + "/store?shop=" + store);
    await press("Add Frame tent");
    await press("Review booking");
    await press("Continue to details");
    await guest.getByLabel("Full name").fill(customer);
    await guest.getByLabel("Email").fill(who);
    await press("Review & confirm");
    await press("Request booking");
    await guest
      .getByRole("heading", { name: /request/i })
      .first()
      .waitFor();
    return +sql(`select max(id) from orders where space='${space}'`);
  },
  toPay = async () => {
    await press(/^Pay /);
    await guest.waitForURL("**/pay/card#*");
    await ready();
  },
  // Not the empty one that Next puts beside the page.
  alert = () => guest.locator("main").getByRole("alert"),
  reserved = () =>
    guest.getByRole("heading", { name: "Your date is reserved!" }).waitFor(),
  back = () => guest.waitForURL((to) => !to.pathname.startsWith("/pay/card"));

// ---- The key
await step(
  "key",
  () => office,
  async () => {
    await connections();
    const before = await cards.locator("h2 + p").innerText();
    await cards
      .getByRole("button", { name: "Use Square", exact: true })
      .click();
    await picture(office, "key-form");
    await cards.getByLabel("Production Access token").fill(keys.real);
    await cards.getByRole("button", { name: "Turn on card payments" }).click();
    await cards.locator(".pill", { hasText: /^On$/ }).waitFor();
    return [before, await cards.locator("h2 + p").innerText()];
  },
);

// ---- A booking, and its page to pay on
// The letters of the phone at 200% on the narrowest one: how far the label of a field runs into
// what is typed below it.
const large = async () => {
  await guest.setViewportSize({ width: 320, height: 640 });
  const over = await guest.evaluate(() => {
    const all = [...document.querySelectorAll("main *")].filter(
        (e) => !e.closest("svg, iframe"),
      ),
      sizes = all.map((e) => parseFloat(getComputedStyle(e).fontSize));
    all.forEach((e, i) =>
      e.style.setProperty("font-size", sizes[i] * 2 + "px", "important"),
    );
    document.querySelector("label.box").scrollIntoView({ block: "start" });
    return [...document.querySelectorAll("label.box")].map((e) => {
      const words = document.createRange(),
        field = e.querySelector("input");
      words.selectNodeContents(e.firstChild);
      const high =
          parseFloat(getComputedStyle(field).lineHeight) -
          parseFloat(getComputedStyle(field).fontSize),
        { bottom } = words.getBoundingClientRect();
      return [
        Math.round(bottom - field.getBoundingClientRect().top) > 1,
        high < 0,
      ];
    });
  });
  await picture(guest, "page-large");
  await guest.evaluate(() => {
    for (const e of document.querySelectorAll("main *"))
      e.style.removeProperty("font-size");
  });
  await guest.setViewportSize(PHONE.viewport);
  await guest.evaluate(() => scrollTo(0, 0));
  return over;
};
let first;
await step(
  "booked",
  () => guest,
  async () => {
    first = await request("walk-" + store + "@example.com");
    return main();
  },
);
await step(
  "page",
  () => guest,
  async () => {
    await toPay();
    return {
      says: await main(),
      wide: await wide(guest),
      // The store's own color, and the one of Relay is not it.
      accent: await guest
        .locator(".bottomBar button.primary")
        .evaluate((e) => getComputedStyle(e).backgroundColor),
      mark: await guest
        .locator(".mark.letter")
        .first()
        .evaluate((e) => getComputedStyle(e).backgroundColor),
      framed: await framed(guest.url()),
      where: await guest.evaluate(
        () => document.querySelector(".cardField iframe").src,
      ),
      large: await large(),
    };
  },
);
// Not now, and the phone's own Back: the booking is still there, and can be paid.
await step(
  "left",
  () => guest,
  async () => {
    await guest.getByRole("link", { name: "Not now" }).click();
    await back();
    await guest.getByRole("button", { name: /^Pay / }).first().waitFor();
    const canceled = await main();
    await toPay();
    await guest.goBack();
    await guest.getByRole("button", { name: /^Pay / }).first().waitFor();
    const again = await main();
    await toPay();
    return { canceled, again };
  },
);
// Three cards that do not work, and then one that does.
await step(
  "declined",
  () => guest,
  async () => {
    const name = guest.getByLabel("Name on the card"),
      says = [];
    await name.fill(customer);
    for (const [number, more] of [
      ["4111111111111111", { date: "01/20" }],
      ["4000000000000002"],
      ["4111111111111111", { code: "911" }],
    ]) {
      await type(number, more);
      await press(/^Pay /);
      await alert().waitFor();
      // Before the next press it is gone, so that nobody reads the one from before.
      says.push(await alert().innerText());
      says.push(await name.inputValue());
    }
    return says;
  },
);
await step(
  "paid",
  () => guest,
  async () => {
    await type("4111 1111 1111 1111");
    await press(/^Pay /);
    await back();
    await reserved();
    return main();
  },
);
await step(
  "order",
  () => office,
  () => money(first),
);

// ---- A deposit: the office asks for it, the customer allows it, a part is kept
const letter = (like) =>
    sql(
      `select body from jobs where space='${space}' and subject ilike '${like}' order by due desc limit 1`,
    ),
  linked = (text) => text.match(/https?:\/\/\S+\/balance\?\S+/)[0];
await step(
  "asked",
  () => office,
  async () => {
    await order(first);
    // What stands in the card "Security deposit" is as wide as its words, and no bar across it.
    out.pill = await sheet
      .locator(".pill", { hasText: /^Deposit due$/ })
      .evaluateAll((all) =>
        all.map((e) => e.offsetWidth / e.parentElement.offsetWidth < 0.5),
      );
    await tap("Authorize deposit");
    const text = await dialog.innerText();
    await dialog.getByRole("button", { name: "Make the card page" }).click();
    await sheet.getByRole("link", { name: /Open the card page/ }).waitFor();
    return flat(text);
  },
);
await step(
  "deposit",
  () => guest,
  async () => {
    await guest.goto(linked(letter("Security deposit%")));
    const button = guest
      .getByRole("button", { name: /^Hold / })
      .or(guest.getByRole("link", { name: /^Hold / }))
      .first();
    await button.waitFor();
    const before = await main();
    await button.click();
    await guest.waitForURL("**/pay/card#*");
    await ready();
    return { before, says: await main() };
  },
);
await step(
  "held",
  () => guest,
  async () => {
    await guest.getByLabel("Name on the card").fill(customer);
    await type("4111111111111111");
    await press(/^Hold /);
    await back();
    await guest.getByText(/held/).first().waitFor();
    return main();
  },
);
await step(
  "kept",
  () => office,
  async () => {
    await order(first);
    await tap("Capture deposit");
    await dialog.getByLabel(/^Amount/).fill("15");
    await dialog.getByLabel("What do you keep it for?").fill("Cleaning");
    const asks = flat(await dialog.innerText());
    await dialog.getByRole("button", { name: /^Keep / }).click();
    await sheet
      .getByText(/Security deposit kept/)
      .first()
      .waitFor();
    return { asks, says: await money(first) };
  },
);

// ---- A refund, which Square finishes later
await step(
  "refunded",
  () => office,
  async () => {
    await order(first);
    await tap(/^Refund up to \$50/);
    await dialog.getByLabel(/^Amount/).fill("20");
    const asks = flat(await dialog.innerText());
    await dialog.getByLabel(/^No/).check();
    await dialog
      .getByRole("button", { name: /^Refund .* to the card$/ })
      .click();
    await sheet.getByText("Square has not finished it yet").first().waitFor();
    return { asks, says: await money(first) };
  },
);
await step(
  "finished",
  () => office,
  async () => {
    const { refunds } = await square("state");
    await square("step", { refund: refunds.at(-1).id, to: "COMPLETED" });
    for (let i = 0; i < 40; i++) {
      if (
        sql(
          `select count(*) from payments where space='${space}' and record->>'pending'='true'`,
        ) === "0"
      )
        break;
      await wait(200);
    }
    return money(first);
  },
);

// ---- The bank asks whether it is them
await step(
  "bank",
  () => guest,
  async () => {
    await request("bank-" + store + "@example.com");
    await toPay();
    await guest.getByLabel("Name on the card").fill(customer);
    await type("bank");
    await press(/^Pay /);
    await field().getByRole("button", { name: "No" }).waitFor();
    const asks = await main();
    await picture(guest, "bank-asks");
    await field().getByRole("button", { name: "No" }).click();
    const no = await alert().innerText();
    await press(/^Pay /);
    await field().getByRole("button", { name: "It is me" }).click();
    await back();
    await reserved();
    return { asks, no };
  },
);
// It never answers. The clock of the page goes faster than ours.
await step(
  "stuck",
  () => guest,
  async () => {
    await request("stuck-" + store + "@example.com");
    await toPay();
    await guest.clock.install();
    await guest.getByLabel("Name on the card").fill(customer);
    await type("never");
    await press(/^Pay /);
    await guest.getByRole("button", { name: "Paying…" }).waitFor();
    await guest.clock.fastForward(91000);
    const says = await main();
    await guest.getByRole("button", { name: "Start again" }).click();
    await ready();
    return { says, after: await main() };
  },
);
// Square took the money and its answer got lost. Then one where nothing was taken.
const unknown = async (mode) => {
  await guest.getByLabel("Name on the card").fill(customer);
  await type("4111111111111111");
  await square("set", { mode, only: "^POST /v2/payments$", hooks: "off" });
  await press(/^Pay /);
  await guest.getByRole("heading", { name: /We do not know yet/ }).waitFor();
  await square("set", { mode: "ok", hooks: "auto" });
  return main();
};
const settle = async (until) => {
  for (let i = 0; i < 30; i++) {
    sql(
      `update square_pages set due=now(),closes=least(closes,now()) where space='${space}' and state='asking' and due is not null`,
    );
    if (await until()) return;
    await wait(1000);
  }
  throw Error("Nobody ever knew.");
};
await step(
  "asking",
  () => guest,
  async () => {
    const says = await unknown("lost");
    await picture(guest, "asking-page");
    await settle(() => !guest.url().includes("/pay/card"));
    await reserved();
    return { says, then: await main() };
  },
);
await step(
  "nothing",
  () => guest,
  async () => {
    await request("nothing-" + store + "@example.com");
    await toPay();
    await unknown("dead");
    await settle(async () => /We found no charge/.test(await title()));
    return main();
  },
);
// They go back to their booking before that is known. Nothing there asks them to pay again, and it
// finds out by itself: once that they paid, once that nothing was taken.
await step(
  "gone",
  () => guest,
  async () => {
    const seen = [];
    for (const mode of ["lost", "dead"]) {
      await request(mode + "-" + store + "@example.com");
      await toPay();
      await unknown(mode);
      await guest.goBack();
      await guest.getByText(/We do not know yet whether/).waitFor();
      seen.push(await main());
      await picture(guest, "gone-" + mode);
      await settle(async () => !/We do not know yet/.test(await main()));
      if (mode === "lost") await reserved();
      seen.push(await main());
    }
    return seen;
  },
);
// The line is dead for a moment after they pressed Pay, and nothing arrived.
await step(
  "dropped",
  () => guest,
  async () => {
    await request("dropped-" + store + "@example.com");
    await toPay();
    await guest.getByLabel("Name on the card").fill(customer);
    await type("4111111111111111");
    // Only for that one press: the card is still in the field.
    await guest.route("**/pay/card/take", (r) => r.abort(), { times: 1 });
    await press(/^Pay /);
    await alert().waitFor();
    const says = [await alert().innerText()];
    await guest.route("**/pay/card/take", (r) => r.abort());
    await press(/^Pay /);
    await guest.getByRole("heading", { name: /We do not know yet/ }).waitFor();
    await guest.unroute("**/pay/card/take");
    await alert().waitFor();
    await ready();
    says.push(await alert().innerText());
    says.push(await guest.getByLabel("Name on the card").inputValue());
    await picture(guest, "dropped-page");
    await type("4111111111111111");
    await press(/^Pay /);
    await back();
    await reserved();
    return says;
  },
);
// The store stops taking cards while somebody has their booking open.
await step(
  "paused",
  () => guest,
  async () => {
    await request("stopped-" + store + "@example.com");
    await connections();
    office.once("dialog", (e) => e.accept());
    await cards.getByRole("button", { name: "Stop taking cards" }).click();
    await cards.locator(".pill", { hasText: /^Paused$/ }).waitFor();
    const told = new Promise((done) =>
      guest.once("dialog", (e) => (done(e.message()), e.accept())),
    );
    await press(/^Pay /);
    const said = await told;
    await guest.getByText(/is not taking card payments/).waitFor();
    const says = await main();
    await cards.getByRole("button", { name: "Take cards with Square" }).click();
    await cards.locator(".pill", { hasText: /^On$/ }).waitFor();
    return { said, says };
  },
);
// Somebody sends them the card page of another booking, and they open it in the tab that has theirs.
await step(
  "other",
  () => guest,
  async () => {
    const at = (who) =>
        linked(
          sql(
            `select body from jobs where space='${space}' and recipient='${who}' and body like '%/balance?%' order by due desc limit 1`,
          ),
        ),
      theirs = "theirs-" + store + "@example.com",
      mine = "mine-" + store + "@example.com";
    await request(theirs);
    await guest.goto(at(theirs));
    await toPay();
    const page = guest.url(),
      id = await request(mine);
    await guest.goto(at(mine));
    await guest.getByRole("button", { name: /^Pay / }).first().waitFor();
    await guest.goto(page);
    await ready();
    await guest.getByLabel("Name on the card").fill(customer);
    await type("4111111111111111");
    await press(/^Pay /);
    await back();
    await guest.getByRole("heading", { name: "Thank you" }).waitFor();
    return [await main(), "#" + id];
  },
);
// Square's field does not load, as behind a strict filter.
await step(
  "nofield",
  () => guest,
  async () => {
    await request("nofield-" + store + "@example.com");
    await guest.route(/^https:\/\/web\.squarecdn\.com\//, (r) => r.abort());
    await press(/^Pay /);
    await guest.getByText(/The card field did not load/).waitFor();
    const says = await main();
    await guest.unroute(/^https:\/\/web\.squarecdn\.com\//);
    await guest.getByRole("button", { name: "Try again" }).click();
    await ready();
    return says;
  },
);
// The same page at a computer, with the link from the office.
await step(
  "counter",
  () => office,
  async () => {
    const id = +sql(`select max(id) from orders where space='${space}'`);
    await order(id);
    // The customer's page is open there already.
    const [page] = await Promise.all([
      office.context().waitForEvent("page"),
      sheet.getByRole("link", { name: /Open the card page/ }).click(),
    ]);
    await page.locator(".cardField.ready iframe").waitFor();
    const says = flat(await page.locator("main").innerText());
    await picture(page, "counter-page");
    await page.getByLabel("Name on the card").fill(customer);
    const at = page.frameLocator(".cardField iframe");
    await at.getByLabel("Card number").fill("4111111111111111");
    await page.getByRole("button", { name: /^Pay / }).click();
    await page.waitForURL((to) => !to.pathname.startsWith("/pay/card"));
    await page.close();
    return { says, money: await money(id) };
  },
);

// ---- A store that only tries it out
await step(
  "test",
  () => guest,
  async () => {
    await connections();
    office.once("dialog", (e) => e.accept());
    await cards.getByRole("button", { name: "Disconnect Square" }).click();
    await cards
      .getByRole("button", { name: "Use Square", exact: true })
      .click();
    await cards.getByLabel("Production Access token").fill(keys.test);
    await cards.getByRole("button", { name: "Turn on card payments" }).click();
    await cards.locator(".pill", { hasText: /^Test mode$/ }).waitFor();
    await picture(office, "test-card");
    await request("test-" + store + "@example.com");
    await toPay();
    return { card: flat(await cards.innerText()), says: await main() };
  },
);

console.log(JSON.stringify(out));
await browser.close();
