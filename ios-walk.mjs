// Test helper: a store on an iPhone, as far as this can be seen without one.
//   node ios-walk.mjs <address of a store page>
// Chromium lays out a page like Safari, except for what an iPhone does in its own way. So this
// walks through the store in Safari's engine, WebKit, at the width of a small and of a common
// iPhone, and gives the fields the size that an iPhone gives them. It fails when two things to
// press cover each other or stand outside of their place, when a field is too low for a finger,
// and when a page can be moved sideways.
//
// Needs WebKitWebDriver (Debian and Ubuntu: webkit2gtk-driver, with xvfb where there is no
// screen). Without it nothing is checked, and it says so. Not seen here either: the keyboard,
// the bars of Safari and the edges of the screen.
import { spawn, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";

const [address] = process.argv.slice(2),
  here = (name) => spawnSync("which", [name]).status === 0,
  bare = !process.env.DISPLAY && !process.env.WAYLAND_DISPLAY;
if (!here("WebKitWebDriver") || (bare && !here("xvfb-run"))) {
  console.log(
    "Skipped: Safari's engine is not installed (packages webkit2gtk-driver and xvfb).",
  );
  process.exit();
}
// The buttons of WebKit's own window need more room than a phone has.
const config = mkdtempSync(tmpdir() + "/ios-walk-");
mkdirSync(config + "/gtk-3.0");
writeFileSync(
  config + "/gtk-3.0/gtk.css",
  "* { min-width: 0; min-height: 0; margin: 0; padding: 0; border: 0; font-size: 1px }",
);
const port = await new Promise((done) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const { port } = s.address();
      s.close(() => done(port));
    });
  }),
  run = ["WebKitWebDriver", "--port=" + port],
  [command, ...rest] = bare
    ? ["xvfb-run", "-a", "-s", "-screen 0 1000x1200x24", ...run]
    : run,
  driver = spawn(command, rest, {
    stdio: "ignore",
    detached: true,
    // It opens nothing but the store under test, and its own sandbox does not start in a
    // container.
    env: {
      ...process.env,
      XDG_CONFIG_HOME: config,
      WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: "1",
    },
  }),
  wait = (ms) => new Promise((done) => setTimeout(done, ms)),
  call = async (method, path, body) => {
    const r = await fetch(`http://127.0.0.1:${port}/session${path}`, {
        method,
        body: body && JSON.stringify(body),
      }),
      { value } = await r.json();
    if (value?.error) throw Error(value.error + ": " + value.message);
    return value;
  },
  until = async (what, name, ms = 15000) => {
    for (const end = Date.now() + ms; ; await wait(150)) {
      let error = "";
      const v = await what().catch((e) => ((error = e.message), null));
      if (v) return v;
      if (Date.now() > end) throw Error(`Not there: ${name} ${error}`);
    }
  };

// ---- These run in the page.
// What an iPhone does to a field that keeps its own look, whatever the page asks for:
// `RenderThemeIOS.mm` and `RenderThemeCocoa.mm` in WebKit.
function asIPhone() {
  for (const e of document.querySelectorAll("select, input")) {
    const list = e.matches("select:not([multiple], [size])");
    if (!list && !/^(date|time|datetime-local|month|week)$/.test(e.type))
      continue;
    e.removeAttribute("style");
    const look = getComputedStyle(e),
      font = parseFloat(look.fontSize);
    if (look.appearance === "none") continue;
    const force = (k, v) => e.style.setProperty(k, v, "important");
    force("padding", `0 ${Math.trunc(font / 2)}px`);
    if (list) force("min-height", Math.trunc((20 / 11) * font) + "px");
    else {
      force("box-sizing", "content-box");
      force("min-width", font * (e.type === "time" ? 4.4 : 6.6) + "px");
    }
  }
}
function faults() {
  const wide = document.documentElement.clientWidth,
    top =
      [...document.querySelectorAll("dialog[open]")].at(-1) || document.body,
    found = [],
    size = (e) => e.getBoundingClientRect(),
    style = (e) => getComputedStyle(e),
    name = (e) =>
      `"${(e.getAttribute("aria-label") || e.innerText || e.name || e.type || "").trim().slice(0, 40)}"`,
    up = (e, is) => {
      for (let p = e; p && p !== document.body; p = p.parentElement)
        if (is(style(p))) return p;
    },
    // What moves by itself, and what stands above the rest of the page.
    moves = (e) => up(e.parentElement, (s) => s.overflow !== "visible"),
    layer = (e) => up(e, (s) => /fixed|sticky|absolute/.test(s.position)),
    things = [
      ...top.querySelectorAll("button, a, input, select, textarea, summary"),
    ].filter((e) => {
      const { width, height } = size(e);
      return (
        width > 1 &&
        height > 1 &&
        !e.closest(".offscreen") &&
        e.checkVisibility({ visibilityProperty: true, opacityProperty: true })
      );
    }),
    fields = things.filter(
      (e) =>
        e.matches("input, select, textarea") &&
        !/^(checkbox|radio|file)$/.test(e.type),
    );
  if (document.documentElement.scrollWidth > wide)
    found.push("the page moves sideways");
  if (top.scrollWidth > top.clientWidth && top !== document.body)
    found.push("the dialog moves sideways");
  for (const e of things)
    if (!moves(e) && (size(e).left < -1 || size(e).right > wide + 1))
      found.push(name(e) + " is outside of the page");
  for (const e of fields) {
    // With its label inside the box, all of the box leads into the field, and the one of an
    // amount has the line around it and its two buttons. Where that line is drawn lower, the
    // field reaches out of it.
    const box = e.closest("label.box, .boxes label, .step") || e;
    if (Math.max(size(box).height, size(e).height) < 43.5)
      found.push(name(e) + " is too low for a finger");
    if (
      style(e).position !== "absolute" &&
      size(e).right > size(e.parentElement).right + 1.5
    )
      found.push(name(e) + " is wider than its place");
  }
  things.forEach((a, i) => {
    for (const b of things.slice(i + 1)) {
      if (a.contains(b) || b.contains(a) || layer(a) !== layer(b)) continue;
      const [x, y] = [size(a), size(b)];
      if (
        moves(a) === moves(b) &&
        Math.min(x.right, y.right) - Math.max(x.left, y.left) > 2 &&
        Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 2
      )
        found.push(name(a) + " and " + name(b) + " cover each other");
    }
  });
  return found;
}
// Presses the first of these that shows: a selector, or words of a button.
function press(...any) {
  const top = [...document.querySelectorAll("dialog[open]")].at(-1) || document;
  for (const v of any) {
    const e = [
      ...top.querySelectorAll(/^[.#[]/.test(v) ? v : "button, a, summary"),
    ].find(
      (e) =>
        e.checkVisibility({ visibilityProperty: true }) &&
        !e.disabled &&
        (/^[.#[]/.test(v) ||
          (e.getAttribute("aria-label") || e.innerText).trim().startsWith(v)),
    );
    if (e) return (e.scrollIntoView({ block: "center" }), e.click(), true);
  }
  return false;
}

const wrong = [],
  seen = [];
let session;
try {
  await until(
    () => fetch(`http://127.0.0.1:${port}/status`),
    "WebKitWebDriver",
  );
  const { sessionId } = await call("POST", "", {
    capabilities: { alwaysMatch: {} },
  });
  session = "/" + sessionId;
  const page = (f, ...args) =>
      call("POST", session + "/execute/sync", {
        script: `return (${f}).apply(null, arguments)`,
        args,
      }),
    dialog = (open) =>
      until(
        () => page((v) => !!document.querySelector("dialog[open]") === v, open),
        open ? "a dialog" : "the page",
      ),
    click = (...any) => until(() => page(press, ...any), any.join(" or "));
  for (const width of [320, 393]) {
    await call("POST", session + "/window/rect", { width, height: 760 });
    const look = async (name) => {
      await wait(400);
      await page(asIPhone);
      seen.push(name);
      for (const v of await page(faults)) wrong.push(`${width} ${name}: ${v}`);
    };
    const there = (what, name) =>
      until(() => page((v) => !!document.querySelector(v), what), name);
    await call("POST", session + "/url", { url: address });
    await there(".askDates", "the first screen");
    const is = await page(() => innerWidth);
    if (is !== width) throw Error(`The window is ${is} wide and not ${width}.`);
    await look("home");
    // The calendar, and the list for the first day in it that can be had.
    await click(".askDates");
    await dialog(true);
    // The answer to a day that cannot be had stands above the button. Early in a month there may
    // be none.
    const no = "[data-day][aria-disabled=true]";
    if (await page((v) => !!document.querySelector(v), no)) {
      await click(no);
      await look("a day that cannot be had");
      const [answer, bar] = await page(() => [
        document.querySelector(".datesPage .works").getBoundingClientRect()
          .bottom,
        document.querySelector(".datesPage .bottomBar").getBoundingClientRect()
          .top,
      ]);
      if (answer > bar + 1)
        wrong.push(
          `${width}: the answer ends at ${answer}, the bar is at ${bar}`,
        );
    }
    await click("[data-day]:not([aria-disabled=true])");
    await look("days and times");
    await click(".datesPage .primary");
    await dialog(false);
    await there(".shelf article", "the items");
    await look("list for these dates");
    await call("POST", session + "/url", { url: address + "&view=menu" });
    await there(".menu", "the menu");
    await look("menu");
    // The list of the store, where its phone screens have one of their own.
    await call("POST", session + "/url", { url: address + "&view=rentals" });
    await there(".shelf article", "the items");
    await look("list");
    // An item is a screen of its own, and its button adds it.
    await click(".shelf article .itemName");
    await there(".itemPage h1", "the item");
    await look("item");
    // Its photo in large, where it has one.
    if (await page(() => !!document.querySelector(".itemPage .which"))) {
      await click(".itemPage .which");
      await dialog(true);
      await look("photo");
      await page(() => document.querySelector("dialog[open]").close());
      await dialog(false);
    }
    await click(".itemBar .primary");
    await look("item in the cart");
    // The same button leads to the cart now, but not for a finger that tapped twice.
    await wait(700);
    await click(".itemBar .primary");
    const step = (name) =>
      until(
        () => page((v) => !!document.querySelector(".checkout." + v), name),
        "the step " + name,
      );
    await step("review");
    await click("Add a coupon code");
    await look("cart");
    await click("Continue to details");
    await step("details");
    // As full as it gets: brought, and with every fault said.
    await page(() => {
      const e = [...document.querySelectorAll("label")].find((v) =>
        /^Deliver/.test(v.innerText.trim()),
      );
      if (e?.control && !e.control.checked) e.click();
    });
    await click("Review & confirm");
    await look("details with delivery");
    await page(() => {
      const type = (name, text) => {
        const e = document.querySelector(`.checkout [name=${name}]`);
        if (!e) return;
        Object.getOwnPropertyDescriptor(
          HTMLInputElement.prototype,
          "value",
        ).set.call(e, text);
        e.dispatchEvent(new Event("input", { bubbles: true }));
      };
      type("name", "Gwen Hale");
      type("email", "gwen@example.com");
      type("phone", "+1 727 555 0140");
      type("address", "5 Bay St");
      type("zip", "33601");
      const pickup = [...document.querySelectorAll("label")].find((v) =>
        /^Pickup/.test(v.innerText.trim()),
      );
      if (!pickup?.control?.disabled) pickup?.control?.click();
    });
    await wait(400);
    await click("Review & confirm");
    await step("confirm");
    await look("confirm");
    // The next width begins with an empty cart.
    await page(() => sessionStorage.clear());
    await call("POST", session + "/url", { url: "about:blank" });
  }
} catch (e) {
  wrong.push(
    "It stopped after " + (seen.at(-1) || "nothing") + ": " + e.message,
  );
} finally {
  if (session) await call("DELETE", session).catch(() => {});
  try {
    process.kill(-driver.pid);
  } catch {
    // It ended by itself.
  }
  rmSync(config, { recursive: true, force: true });
}
console.log(
  wrong.length
    ? wrong.join("\n")
    : `In Safari's engine nothing covers anything else: ${seen.length} screens.`,
);
process.exitCode = wrong.length ? 1 : 0;
