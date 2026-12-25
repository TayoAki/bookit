// Test helper: a customer whose price changes at checkout, in a real browser.
//   node checkout-price.mjs '<{"url", "store", "dates", "email", "coupon", "cookies", "settings"} as JSON>'
// Types a coupon without applying it and goes on; the owner (cookies) raises the tax before
// the last step, and once more before the request is sent. Prints one JSON line: the price at
// each of these places, what the last step says about it, and the error, the price and the
// receipt after each press.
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
    await browser.newContext({ viewport: { width: 1360, height: 900 } })
  ).newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => out.problems.push(e.message));
  // A computer has two fields for days so far ahead. The booking itself is on a phone.
  await page.goto(v.store, { waitUntil: "networkidle" });
  await page.getByRole("textbox", { name: "Pickup" }).first().fill(v.dates[0]);
  await page.getByRole("textbox", { name: "Return" }).first().fill(v.dates[1]);
  await page.getByRole("button", { name: /^Add / }).first().click();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("button", { name: /^Cart/ }).click();
  const cart = page.locator(".checkout"),
    // What the cart comes to, as it stands in the step that is open.
    price = () => cart.locator(".coSums .total dd").innerText(),
    // The owner saves another tax meanwhile.
    raise = async (tax) => {
      const { workspace, rev } = await (await owner.request.get(api)).json();
      return (
        await owner.request.post(api, {
          data: {
            ...{ op: "settings", workspace: workspace.space, rev },
            ...{ ...v.settings, tax },
          },
        })
      ).status();
    },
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
        shown: status !== 200 && (await price()),
      });
      // CHECKOUT_SHOTS=<folder> saves what the customer sees, for review.
      if (process.env.CHECKOUT_SHOTS)
        await page.screenshot({
          path: `${process.env.CHECKOUT_SHOTS}/price-${out.presses.length}.png`,
        });
    };
  const on = (name) => cart.getByRole("button", { name }).click();
  out.before = await price();
  await on("Add a coupon code");
  await cart.getByLabel("Coupon code").fill(v.coupon);
  // Going on applies the code first, and the total is right before anybody leaves this step.
  await on("Continue to details");
  await cart.getByText(" is applied.").waitFor();
  out.applied = await price();
  await on("Continue to details");
  await cart.getByLabel("Full name").fill("Casey Renter");
  await cart.getByLabel("Email").first().fill(v.email);
  out.saved = [await raise(v.taxes[0])];
  await on("Review & confirm");
  out.told = await cart.getByRole("alert").innerText();
  out.last = await price();
  out.saved.push(await raise(v.taxes[1]));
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
