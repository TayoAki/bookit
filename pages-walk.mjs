// Test helper: what a page does after a press, in a real browser.
//   node pages-walk.mjs '<{"url", "store", "cookies", "orders", "people", "email"} as JSON>'
// Walks through the owner's pages and the store, once each, and prints one JSON line with
// what was there after every step (pages-test.py says what it should be).
import { createRequire } from "node:module";
// require() also finds a Playwright installed globally (NODE_PATH); import does not.
const { chromium } = createRequire(import.meta.url)("playwright");

const { url, store, cookies, orders, people, email } = JSON.parse(
    process.argv[2],
  ),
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
  open = async (tab) => {
    await page.goto("about:blank");
    await page.goto(url + "/#" + tab);
    await page.getByRole("heading", { name: tab, level: 1 }).waitFor();
  },
  order = async (id) => {
    await open("Orders");
    await page.getByRole("button", { name: "#" + id, exact: true }).click();
    await dialog.getByText("Order #" + id).waitFor();
  },
  press = (name) => dialog.getByRole("button", { name }).click(),
  focused = (p) =>
    p.evaluate(() => {
      const at = document.activeElement;
      return at.tagName + " " + (at.getAttribute("aria-label") || at.innerText);
    }),
  // One step that goes wrong does not hide the others.
  step = async (name, work) => {
    try {
      out[name] = await work();
    } catch (e) {
      out.failed[name] = e.message.split("\n").slice(0, 3).join(" ");
      // PAGES_SHOTS=<folder> saves what was there, for review.
      if (process.env.PAGES_SHOTS)
        await page.screenshot({
          path: `${process.env.PAGES_SHOTS}/pages-${name}.png`,
        });
    }
  };

await step("cancel", async () => {
  await order(orders.open);
  await press("Cancel order");
  await dialog.getByText("You cannot bring a canceled order back.").waitFor();
  const status = async () =>
      (await load()).orders.find((o) => o.id === orders.open).status,
    asked = await status(),
    [told] = await dialog.getByText("gets an email").allInnerTexts();
  await press("Cancel order");
  await page.getByText("Order canceled").first().waitFor();
  return { asked, told, then: await status() };
});
await step("count", async () => {
  await order(orders.out);
  await press("Return equipment");
  const back = dialog.getByLabel(/came back/).first();
  await back.fill("3");
  await back.blur();
  const saved = await save({ op: "customer", name: "Somebody else" });
  await press("Save count");
  await press("Refresh");
  await dialog.getByText("Refresh", { exact: true }).waitFor({
    state: "detached",
  });
  const kept = await back.inputValue();
  await press("Save count");
  await dialog.waitFor({ state: "detached" });
  return {
    saved,
    kept,
    gone: (await load()).orders.find((o) => o.id === orders.out).missing?.[0]
      ?.qty,
  };
});
await step("held", async () => {
  await order(orders.held);
  const off = (name) => dialog.getByRole("button", { name }).isDisabled(),
    edit = await off("Edit order"),
    cancel = await off("Cancel order"),
    why = await dialog.getByText("The deposit is held on").innerText();
  await press("Release or keep the deposit");
  await dialog.getByRole("button", { name: "Release deposit" }).waitFor();
  return { edit, cancel, why };
});
await step("address", async () => {
  await open("Orders");
  await page.getByRole("button", { name: "New order" }).first().click();
  const pick = async (id) => {
      await dialog.locator("select").first().selectOption(String(id));
      await page.waitForTimeout(200);
      return [
        await dialog.getByLabel("Delivery address").inputValue(),
        await dialog.getByLabel("Postal code").inputValue(),
      ];
    },
    choice = dialog.getByLabel("Deliver this order");
  if (!(await choice.isChecked())) await choice.check();
  return { ann: await pick(people.ann), dev: await pick(people.dev) };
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
    return seen;
  };
  const owner = await offers();
  await page.route(url + "/api", async (route) => {
    const response = await route.fetch(),
      d = await response.json();
    d.workspace.kind = "Viewer";
    await route.fulfill({ response, json: d });
  });
  const viewer = await offers();
  await page.unroute(url + "/api");
  return { owner, viewer };
});
await step("keyboard", async () => {
  const { page: shop } = await start({ viewport: { width: 390, height: 844 } });
  await shop.goto(store, { waitUntil: "networkidle" });
  await shop.getByRole("button", { name: /^Add / }).first().focus();
  await shop.keyboard.press("Enter");
  await shop.waitForTimeout(300);
  const added = await focused(shop);
  await shop.getByRole("button", { name: /^Cart/ }).click();
  const cart = shop.getByRole("dialog");
  await cart.getByLabel("Full name").fill("Kay Keys");
  await cart.getByLabel("Email").first().fill(email);
  await cart.getByRole("button", { name: "Request booking" }).focus();
  await shop.keyboard.press("Enter");
  await shop.getByRole("heading", { name: /received/ }).waitFor();
  await shop.waitForTimeout(300);
  return { added, sent: await focused(shop) };
});
await browser.close();
console.log(JSON.stringify(out));
