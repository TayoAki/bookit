// Test helper: a customer in a real browser, using Relay's storefront and SignuDoc's
// real signing page, with the steps SignuDoc's own end-to-end tests use.
//   node agreement-sign.mjs store <store url> <name> <email> <pickup> <return>
//     books the first item through the storefront, then signs with the store's own
//     "Sign the rental agreement" button, inside the store page
//   node agreement-sign.mjs email <signing link from the invitation email>
//   node agreement-sign.mjs decline <signing link> <reason>
// Prints one JSON line with what happened.
import { createRequire } from "node:module";
// require() also finds a Playwright installed globally (NODE_PATH); import does not.
const { chromium } = createRequire(import.meta.url)("playwright");

const [mode, ...args] = process.argv.slice(2);
let browser;
const out = { ok: false };
async function consent(scope) {
  const dialog = scope.getByRole("dialog", { name: "Before you sign" });
  await dialog.waitFor({ timeout: 30000 }).catch(() => {});
  if (await dialog.isVisible().catch(() => false)) {
    await dialog
      .getByRole("checkbox", {
        name: "I agree to use electronic records and signatures",
      })
      .check();
    await dialog.getByRole("button", { name: "Agree and continue" }).click();
  }
}
async function signIn(scope) {
  await consent(scope);
  await scope.getByRole("button", { exact: true, name: "Signature" }).click();
  await scope
    .getByRole("dialog", { name: "Add your signature" })
    .getByRole("button", { name: "Apply signature" })
    .click();
  await scope.getByRole("button", { name: "Finish" }).click();
  const finish = scope.getByRole("dialog", { name: "Finish signing?" });
  const agree = finish.getByRole("checkbox", {
    name: "I agree to use electronic records and signatures",
  });
  if (await agree.isVisible().catch(() => false)) await agree.check();
  await finish.getByRole("button", { name: "Finish signing" }).click();
}
try {
  browser = await chromium.launch();
  const page = await browser.newPage({
    viewport: { width: 1300, height: 950 },
  });
  if (mode === "store") {
    const [store, name, email, pickup, back] = args;
    await page.goto(store, { waitUntil: "networkidle" });
    await page.getByRole("textbox", { name: "Pickup" }).first().fill(pickup);
    await page.getByRole("textbox", { name: "Return" }).first().fill(back);
    await page.getByRole("button", { name: /^Add / }).first().click();
    await page.getByRole("button", { name: /^Cart/ }).click();
    await page.getByRole("button", { name: "Continue to details" }).click();
    await page.getByLabel("Full name").fill(name);
    await page.getByLabel("Email").fill(email);
    await page.getByRole("button", { name: "Review & confirm" }).click();
    await page.getByRole("button", { name: "Request booking" }).click();
    out.receipt = (
      await page
        .getByRole("heading", { name: /Request #\d+ received/ })
        .textContent()
    ).match(/#(\d+)/)[1];
    await page
      .getByRole("button", { name: "Sign the rental agreement" })
      .click();
    // AGREEMENT_SHOTS=<folder> saves what the customer sees, for review.
    const shots = process.env.AGREEMENT_SHOTS;
    if (shots) {
      await page
        .frameLocator('iframe[title="Sign the rental agreement"]')
        .getByRole("dialog", { name: "Before you sign" })
        .waitFor({ timeout: 30000 });
      await page.screenshot({ path: shots + "/store-signing.png" });
    }
    await signIn(
      page.frameLocator('iframe[title="Sign the rental agreement"]'),
    );
    // The store has another one, which is empty until something goes into the cart.
    const status = page.getByRole("status").filter({ hasText: /./ });
    await status.waitFor({ timeout: 30000 });
    out.message = (await status.textContent()).trim();
    if (process.env.AGREEMENT_SHOTS)
      await page.screenshot({
        path: process.env.AGREEMENT_SHOTS + "/store-signed.png",
      });
    out.ok = true;
  } else if (mode === "email") {
    await page.goto(args[0]);
    await signIn(page);
    await page.waitForTimeout(3000);
    out.ok = true;
  } else if (mode === "decline") {
    await page.goto(args[0]);
    await consent(page);
    await page.getByRole("button", { exact: true, name: "Decline" }).click();
    const dialog = page.getByRole("dialog", { name: "Decline to sign?" });
    await dialog.getByLabel("Reason (optional)").fill(args[1] || "");
    await dialog.getByRole("button", { name: "Decline to sign" }).click();
    await page.waitForTimeout(3000);
    out.ok = true;
  } else throw Error("Unknown mode " + mode);
} catch (e) {
  out.error = String(e).slice(0, 500);
  process.exitCode = 1;
} finally {
  if (browser) {
    if (!out.ok)
      await browser
        .contexts()[0]
        ?.pages()[0]
        ?.screenshot({ path: "agreement-sign-failure.png" })
        .catch(() => {});
    await browser.close();
  }
}
console.log(JSON.stringify(out));
