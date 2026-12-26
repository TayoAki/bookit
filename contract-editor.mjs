// Test helper: an owner writing a contract in the real editor, in a real browser.
//   node contract-editor.mjs '<{"url", "space", "cookies"} as JSON>'
// Opens Settings → Contracts, writes one with every tool, pastes from a word processor,
// previews, saves it for rental agreements, comes back to it, and tries to leave with
// unsaved changes. Prints one JSON line: what happened at each step.
import { createRequire } from "node:module";
// require() also finds a Playwright installed globally (NODE_PATH); import does not.
const { chromium } = createRequire(import.meta.url)("playwright");

const { url, space, cookies } = JSON.parse(process.argv[2]);
const out = { ok: false, problems: [] };
const browser = await chromium.launch();
let page;
try {
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
  });
  await context.addCookies(cookies);
  page = await context.newPage();
  page.setDefaultTimeout(8000);
  page.on("pageerror", (e) => out.problems.push(e.message));
  const openContracts = async () => {
    await page.goto(url + "/");
    await page.getByRole("button", { name: "Settings" }).first().click();
    await page.getByRole("button", { name: "Contracts", exact: true }).click();
    await page.getByRole("heading", { name: "Start a contract" }).waitFor();
  };
  const editor = page.getByRole("dialog", { name: "Contracts" });
  const press = (name) =>
    editor.getByRole("button", { name, exact: true }).click();
  const key = (k) => page.keyboard.press(k);
  const type = (t) => page.keyboard.type(t);
  const field = (label) =>
    page.getByLabel("Insert a booking detail").selectOption({ label });
  const saved = async () =>
    (await (await context.request.get(url + "/contract")).json()).contracts;
  const status = page.getByRole("status");
  const text = page.getByRole("textbox", { name: "Contract text" });

  await openContracts();
  await press("Blank");
  await page.getByLabel("Contract name").fill("Written in the browser");
  await text.click();

  // Typing with the toolbar.
  await page.getByLabel("Text style").selectOption({ label: "Title" });
  await press("Align center");
  await type("House rules");
  await key("Enter");
  await press("Align left");
  await type("Agreed with ");
  await press("Bold");
  await field("Customer name");
  await press("Bold");
  await type(" for booking ");
  await field("Booking number");
  await type(".");
  await key("Enter");
  await press("Numbered list");
  await type("Keep it dry");
  await key("Enter");
  await key("Tab");
  await type("Even indoors");
  out.nestedTools = {
    table: await page
      .getByRole("button", { name: "Table", exact: true })
      .isDisabled(),
    pageBreak: await page
      .getByRole("button", { name: "Page break" })
      .isDisabled(),
  };
  await key("Enter");
  await key("Enter");
  await key("Enter");

  // A table: filled in, resized with every button, its heading cells merged.
  await press("Table");
  await type("Charge");
  await key("Tab");
  await type("Amount");
  await key("Tab");
  await type("Late return");
  await key("Tab");
  await type("USD 40 a day");
  await press("Add column");
  await key("Tab");
  await press("Delete column");
  await text.locator("tr").last().locator("td").first().click();
  await press("Add row");
  await press("Delete row");
  await press("Delete row");
  await text.locator("th").first().dragTo(text.locator("th").last());
  await press("Merge cells");
  await key("ControlOrMeta+End");
  await press("Page break");
  await key("ControlOrMeta+End");
  await type("After the break");
  await key("Enter");

  // Pasting from a word processor: formatting Relay prints is kept, the rest is dropped.
  await page.evaluate(() => {
    const html = `<html><body><style>p{color:red}</style>
      <h2 style="text-align:center">Pasted heading</h2>
      <p class="MsoNormal"><b>Pasted bold</b> and <a href="https://example.com/x">a link</a><img src="https://example.com/x.png"></p>
      <blockquote><p>Quoted text</p></blockquote><pre>Code text</pre>
      <table><tr><td colspan="2">Outer cell<table><tr><td>Inner cell</td></tr></table></td></tr><tr><td>x</td><td>y</td></tr></table>
      <ul><li>Pasted point</li></ul></body></html>`;
    const data = new DataTransfer();
    data.setData("text/html", html);
    document
      .querySelector(".contractPaper")
      .dispatchEvent(
        new ClipboardEvent("paste", { clipboardData: data, bubbles: true }),
      );
  });
  await text.getByText("Pasted point").waitFor();

  // Preview the unsaved text.
  await press("Preview");
  const frame = page.getByTitle("Contract preview");
  await frame.waitFor();
  out.preview = await page.evaluate(async () => {
    const src = document.querySelector("iframe[title='Contract preview']").src;
    const bytes = new Uint8Array(
      await (await fetch(src.split("#")[0])).arrayBuffer(),
    );
    return btoa(bytes.reduce((s, b) => s + String.fromCharCode(b), ""));
  });
  out.savedBeforeSaving = (await saved()).length;

  // Save with the keyboard, for rental agreements.
  await page.getByLabel("Rental agreements").check();
  await text.click();
  await key("ControlOrMeta+s");
  await status.getByText("Saved").waitFor();
  out.contract = (await saved()).at(-1);

  // Leaving with unsaved changes asks first; the saved text comes back unchanged.
  const questions = [];
  let answer = false;
  page.on("dialog", async (dialog) => {
    questions.push(dialog.type());
    await (answer ? dialog.accept() : dialog.dismiss());
  });
  await text.press("ControlOrMeta+End");
  await type("Never saved");
  await key("Escape");
  out.stayed = await text.getByText("Never saved").isVisible();
  // Browsers close a dialog that keeps refusing Escape; this one has to stay, and ask.
  for (let i = 0; i < 4; i++) await key("Escape");
  out.stayedAfterMany =
    (await text.getByText("Never saved").isVisible()) && questions.length === 5;
  // The browser's Back button asks too.
  await page.goBack();
  await page.waitForTimeout(300);
  out.stayedAfterBack =
    (await text.getByText("Never saved").isVisible()) && questions.length === 6;
  questions.length = 1;
  answer = true;
  await press("Contracts");
  await page.getByRole("heading", { name: "Start a contract" }).waitFor();
  out.questions = [...questions];
  await press("Edit");
  await text.getByText("Pasted point").waitFor();
  out.reopened = !(await text.innerText()).includes("Never saved");
  // Saving it again untouched changes nothing but the version.
  await press("Save");
  await status.getByText("Saved").waitFor();
  const again = (await saved()).at(-1);
  out.sameAfterReopening =
    JSON.stringify(again.body) === JSON.stringify(out.contract.body) &&
    again.rev === out.contract.rev + 1;
  await press("Contracts");
  out.asked = questions.length; // nothing was unsaved this time

  // Changed somewhere else meanwhile: the save is refused and the text stays put.
  await press("Edit");
  await text.getByText("Pasted point").waitFor();
  await context.request.post(url + "/contract", {
    headers: { Origin: url },
    data: { ...again, op: "save", space, name: "From another tab" },
  });
  await text.press("ControlOrMeta+End");
  await type("Mine");
  await press("Save");
  out.conflict = await editor.getByRole("alert").innerText();
  out.keptMine = await text.getByText("Mine").isVisible();

  // While a save is on its way nobody can leave, and a lost one leaves the text unsaved.
  await page.route("**/contract", async (route) => {
    await new Promise((r) => setTimeout(r, 1200));
    await route.abort();
  });
  questions.length = 0;
  await press("Save");
  await key("Escape");
  await page.goBack();
  out.heldWhileSaving =
    (await text.isVisible()) &&
    (await editor
      .getByRole("button", { name: "Contracts", exact: true })
      .isDisabled()) &&
    questions.length === 0;
  await editor.getByRole("alert").getByText("could not be reached").waitFor();
  await page.unroute("**/contract");
  answer = false;
  await press("Contracts");
  out.askedAfterLostSave = questions.length === 1 && (await text.isVisible());

  // Back again, now letting go: first the list, then Settings, with the page still there.
  answer = true;
  await page.goBack();
  await page.getByRole("heading", { name: "Start a contract" }).waitFor();
  await page.goBack();
  await editor.waitFor({ state: "detached" });
  out.backToSettings = await page
    .getByRole("heading", { name: "Rental business" })
    .isVisible();
  // The way back at the top does the same and leaves no extra step behind.
  await page.getByRole("button", { name: "Contracts", exact: true }).click();
  await page.getByRole("heading", { name: "Start a contract" }).waitFor();
  await press("Settings");
  await editor.waitFor({ state: "detached" });
  await page.goBack();
  await page
    .getByRole("heading", { name: "Rental business" })
    .waitFor({ state: "detached" });
  out.backLeavesSettings = true;
  out.ok = true;
} catch (e) {
  out.error = e.message.split("\n").slice(0, 4).join(" ");
  await page
    ?.screenshot({ path: "contract-editor-failure.png" })
    .catch(() => {});
}
await browser.close();
console.log(JSON.stringify(out));
