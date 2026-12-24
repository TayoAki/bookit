// Test helper: a customer whose price changes at checkout, in a real browser.
//   node checkout-price.mjs '<{"url", "store", "dates", "email", "coupon", "cookies", "settings"} as JSON>'
// Types a coupon without applying it and presses Request booking; then the owner (cookies)
// saves other settings, and the customer presses again, and once more. Prints one JSON
// line: the error, the price and the receipt after each press.
import { createRequire } from "node:module";
// require() also finds a Playwright installed globally (NODE_PATH); import does not.
const { chromium } = createRequire(import.meta.url)("playwright");

const v = JSON.parse(process.argv[2]),
  out = { ok: false, problems: [], presses: [] };
const browser = await chromium.launch();
let page;
try {
  const owner = await browser.newContext({
      extraHTTPHeaders: { Origin: v.url },
    }),
    api = v.url + "/api";
  await owner.addCookies(v.cookies);
  page = await (
    await browser.newContext({ viewport: { width: 390, height: 844 } })
  ).newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => out.problems.push(e.message));
  await page.goto(v.store, { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Pickup" }).first().fill(v.dates[0]);
  await page.getByRole("textbox", { name: "Return" }).first().fill(v.dates[1]);
  await page.getByRole("button", { name: /^Add / }).first().click();
  await page.getByRole("button", { name: /^Cart/ }).click();
  const cart = page.getByRole("dialog"),
    press = async () => {
      // The page also asks about the coupon by itself.
      const answer = page.waitForResponse(
        (r) =>
          r.request().method() === "POST" &&
          r.url().includes("store=") &&
          r.request().postDataJSON().op === "request",
      );
      await cart.getByRole("button", { name: "Request booking" }).click();
      const { status, body } = {
        status: (await answer).status(),
        body: await (await answer).json(),
      };
      if (status !== 200)
        await cart.getByText("Press again to accept").waitFor();
      out.presses.push({
        status,
        error: body.error,
        receipt: body.receipt,
        shown:
          status !== 200 &&
          (await cart.locator(".payBar span").first().innerText()),
      });
      // CHECKOUT_SHOTS=<folder> saves what the customer sees, for review.
      if (process.env.CHECKOUT_SHOTS)
        await page.screenshot({
          path: `${process.env.CHECKOUT_SHOTS}/price-${out.presses.length}.png`,
        });
    };
  await cart.getByLabel("Full name").fill("Casey Renter");
  await cart.getByLabel("Email").first().fill(v.email);
  await cart.getByLabel("Coupon code").fill(v.coupon);
  out.before = await cart.locator(".payBar span").first().innerText();
  await press();
  const { workspace, rev } = await (await owner.request.get(api)).json();
  out.saved = (
    await owner.request.post(api, {
      data: { op: "settings", workspace: workspace.space, rev, ...v.settings },
    })
  ).status();
  await press();
  await press();
  out.ok = true;
} catch (e) {
  out.error = e.message.split("\n").slice(0, 4).join(" ");
  await page
    ?.screenshot({ path: "checkout-price-failure.png" })
    .catch(() => {});
}
await browser.close();
console.log(JSON.stringify(out));
