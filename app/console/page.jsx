"use client";
import { useEffect, useRef, useState } from "react";
import dynamic from "next/dynamic";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  Building2,
  CreditCard,
  LifeBuoy,
  ShieldCheck,
  Store,
  Activity,
  ChevronRight,
  ExternalLink,
  Eye,
} from "lucide-react";
import "../office.css";
import "../field.css";
import "../settings.css";
import "./console.css";
import { Chip, Figure, Logo, Onward, PageHead, Pill, Skip } from "../parts";
import { cash } from "../areas";
import { reach } from "../ask";
import Live from "../Live";
import { useTitle } from "../pages";
import { ACCENT, clockText, fullDay, fullTime } from "../lib";
import { cardName } from "../cards";
import { currencies, currencyIn } from "../currencies";
import { EYEBROW, fonts, themes } from "../look";
import { LIBRARY, photoUrl, shrink, upload } from "../photos";
import { outdated } from "../Outdated";
import { mayLeave, useAsking } from "../Unsaved";
const Going = dynamic(() => import("../Going").catch(outdated), { ssr: false });
const title = [
  "Setup",
  "Storefront",
  "Subscription",
  "Security",
  "Support",
  "Platform",
];
const icons = [Building2, Store, CreditCard, ShieldCheck, LifeBuoy, Activity];
// What a page is for, under its name.
const about = [
  "Seven steps from your business details to a store that takes bookings.",
  "How your store looks, what it says, and its link.",
  "Your plan, what you use of it, and your invoices.",
  "Your sign-in, your devices and your password.",
  "Answers, and a way to write to us.",
  "Every business on this server.",
];
const day = (n) =>
  new Date(Date.now() + n * 86400000).toISOString().slice(0, 10);
const size = (bytes) =>
  bytes < 1e9
    ? Math.ceil(bytes / 1e6) + " MB"
    : (bytes / 1e9).toFixed(1) + " GB";
const money = (n) =>
  new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(
    n / 100,
  );
function Field({ label, k, value, opts, area, note, ...rest }) {
  return (
    <label>
      {label}
      {opts ? (
        <select name={k} defaultValue={value} {...rest}>
          {opts.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
      ) : area ? (
        <textarea rows={4} name={k} defaultValue={value} />
      ) : (
        <input name={k} defaultValue={value} {...rest} />
      )}
      {note && <small>{note}</small>}
    </label>
  );
}
// Where a store is suggests its currency until the profile was saved once. The currency can
// change for as long as nothing has a price in it.
function ZoneAndMoney({ d }) {
  const [zone, move] = useState(
      d.zone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    ),
    [money, pick] = useState(
      d.config.setup || d.count || d.orders ? d.settings.currency || "USD" : "",
    );
  return (
    <>
      <Field
        k="zone"
        label="Time zone"
        opts={Intl.supportedValuesOf("timeZone")}
        value={zone}
        onChange={(e) => move(e.target.value)}
      />
      <Field
        // Another zone starts it again, with what was chosen by hand if anything was.
        key={currencyIn(zone)}
        k="currency"
        label="Rental currency"
        opts={currencies}
        value={money || currencyIn(zone)}
        disabled={!!(d.count || d.orders)}
        onChange={(e) => pick(e.target.value)}
        note={
          d.orders
            ? "This cannot change any more, because you have orders in it."
            : d.count
              ? "This cannot change while you have items, because their prices are in it. To change it, delete the items first."
              : "You can change this until you add your first item. After that it is fixed."
        }
      />
    </>
  );
}
export default function Console() {
  const [d, set] = useState(),
    [tab, show] = useState(0),
    [message, msg] = useState(""),
    [fault, fail] = useState(""),
    [busy, wait] = useState(false),
    [images, img] = useState({}),
    [step, select] = useState(0);
  // What was typed in the profile or the storefront and not saved.
  const typed = useRef({}),
    edits = useRef({ changed: () => typed.current });
  useAsking(edits);
  useTitle(title[tab], d?.settings.name || "Business");
  // On a phone the pages are a row that goes off the edge: the one that is open is in sight.
  const row = useRef(null);
  useEffect(() => {
    const on = row.current?.querySelector('[aria-pressed="true"]');
    if (on)
      row.current.scrollLeft =
        on.offsetLeft -
        row.current.offsetLeft -
        (row.current.clientWidth - on.offsetWidth) / 2;
  }, [tab, !d]);
  async function act(op, args = {}) {
    wait(true);
    msg("");
    fail("");
    try {
      const trial = op === "trialOrder";
      const { r, result: v } = await reach(
        trial ? "/api" : "/business",
        op
          ? {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                ...args,
                space: d?.space,
                workspace: d?.space,
                op,
              }),
            }
          : { cache: "no-store" },
      );
      if (r.status === 401 && !op) {
        location.href = "/";
        return;
      }
      if (!r.ok) throw Error(v.error);
      if (v.url || v.deleted) {
        location.assign(v.url || "/");
        return;
      }
      if (trial) {
        set({ ...d, config: { ...d.config, test: v.test } });
        msg("Test passed. No inventory was reserved.");
        return;
      }
      set(v);
      if (typed.current[op]) typed.current = {};
      if (!op) {
        const n = title.indexOf(decodeURIComponent(location.hash.slice(1)));
        show(
          n >= 0 && (v.owner || n >= 3) && (n !== 5 || v.platform)
            ? n
            : v.owner
              ? 0
              : 3,
        );
        // Opening hours are part of the first step.
        const last =
          { "#Launch": 6, "#Hours": 0 }[location.hash] ??
          Number(localStorage.getItem("setup-" + v.space));
        if (Number.isInteger(last) && last >= 0 && last < 7) select(last);
      } else
        msg(
          op === "prepare"
            ? "Scan the QR code and confirm within ten minutes."
            : op === "preflight"
              ? v.preflight.length
                ? ""
                : "Launch review complete"
              : op === "revokeOthers"
                ? "Other sessions signed out"
                : "Saved",
        );
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  }
  useEffect(() => {
    act();
  }, []);
  if (!d)
    return (
      <main className="entry">
        <article>
          <Logo />
          {fault ? (
            <>
              <p role="alert">{fault}</p>
              <button className="primary" disabled={busy} onClick={() => act()}>
                Try again
              </button>
            </>
          ) : (
            <p role="status">Opening business settings…</p>
          )}
          <div className="entryMore">
            <a href="/">Back to the office</a>
          </div>
        </article>
      </main>
    );
  const c = d.config,
    s = d.settings,
    site = c.draft || {},
    link = d.origin + "/?store=" + d.slug,
    // The store's own address while it works, or the one Relay gives every store.
    share =
      d.domain && d.plan !== "Starter"
        ? "https://" + d.domain
        : d.origin + "/store?shop=" + d.slug;
  const form = (op, children, label, extra = {}) => (
    <form
      key={op}
      onChange={() => {
        if (["business", "site"].includes(op)) typed.current = { [op]: true };
      }}
      onSubmit={(e) => {
        e.preventDefault();
        act(op, {
          ...Object.fromEntries(new FormData(e.currentTarget)),
          ...extra,
        });
        if (
          [
            "prepare",
            "enable",
            "disable",
            "regenerate",
            "approveRecovery",
            "denyRecovery",
            "revokeOthers",
            "password",
          ].includes(op)
        )
          e.currentTarget.reset();
      }}
    >
      {children}
      <button className="primary" disabled={busy}>
        {label}
      </button>
    </form>
  );
  // False when somebody rather saves first what they typed.
  const left = () => {
    if (!mayLeave(edits.current)) return false;
    typed.current = {};
    return true;
  };
  const go = (i) => {
    if (i !== tab && !left()) return;
    if (d.codes || d.qr || d.handoff)
      set({
        ...d,
        codes: undefined,
        handoff: undefined,
        qr: undefined,
        secret: undefined,
      });
    location.hash = title[i];
    show(i);
    msg("");
    fail("");
  };
  const btn = (op, label, args = {}) => (
    <button disabled={busy} onClick={() => act(op, args)}>
      {label}
    </button>
  );
  const move = (i) => {
    if (i !== step && !left()) return;
    localStorage.setItem("setup-" + d.space, String(i));
    select(i);
    if (innerWidth < 741)
      requestAnimationFrame(() =>
        document.getElementById("step")?.scrollIntoView({ behavior: "smooth" }),
      );
  };
  // Where to do what the launch review misses. The rest is under Subscription.
  const finish = (name) => {
    const at = {
      "Business profile": 0,
      "Operating days": 1,
      "Listed product": 2,
      "Payment method": 3,
      "Storefront draft": 4,
      "Test booking": 5,
    }[name];
    if (at === undefined) return go(2);
    go(0);
    move(at);
  };
  const steps = [
    "Business profile",
    "Operating hours & checkout",
    "Stock your catalog",
    "Collect payments",
    "Brand the store",
    "Test a rental",
    "Launch",
  ];
  const done = [
    c.setup,
    s.week?.length && s.opens && s.closes,
    d.listed,
    d.connected || c.offline,
    c.draft,
    c.test,
    c.published && d.valid,
  ];
  const security = (
    <>
      <Field label="Current password" type="password" k="password" required />
      {d.mfa && (
        <Field
          label="Authenticator or recovery code"
          k="code"
          autoComplete="one-time-code"
          required
        />
      )}
    </>
  );
  // The pictures of the store: chosen just now, removed just now (""), or those of the draft.
  const pictured = (k) => images[k] ?? site[k];
  const picture = (k, label, note) => (
    <div key={k} className="bPicture">
      <label>
        {label}
        <input
          type="file"
          accept={LIBRARY}
          onChange={async (e) => {
            const file = e.target.files[0];
            if (!file) return;
            wait(true);
            msg("");
            fail("");
            try {
              const photo = k === "cover",
                small = await shrink(file, {
                  edge: photo ? 2000 : 1000,
                  // Any but a JPEG can have a see-through background.
                  png: !photo && file.type !== "image/jpeg",
                });
              const { id } = await upload(small, {
                purpose: "brand",
                ...(photo && { kind: k }),
                workspace: d.space,
              });
              img((x) => ({ ...x, [k]: id }));
            } catch (e) {
              fail(e.message);
            } finally {
              wait(false);
            }
          }}
        />
        {note && <small>{note}</small>}
      </label>
      {pictured(k) && (
        <div className="bRow">
          <img
            className={k === "cover" ? "bCover" : undefined}
            alt={label}
            src={photoUrl(pictured(k), k === "cover")}
          />
          <button
            type="button"
            disabled={busy}
            aria-label={"Remove " + label}
            onClick={(e) => {
              const field = e.currentTarget
                .closest(".bPicture")
                .querySelector("input");
              // The name of the file goes too, and the keyboard goes on from there.
              field.value = "";
              field.focus();
              img((x) => ({ ...x, [k]: "" }));
              typed.current = { site: true };
            }}
          >
            Remove
          </button>
        </div>
      )}
    </div>
  );
  // Dates the store's own notice and minimum rules accept.
  const soon = Math.max(3, (d.settings.lead || 0) + 1);
  const test = form(
    "trialOrder",
    <>
      <p>
        The first visible product goes through the same availability and pricing
        checks as a customer booking. The order is discarded.
      </p>
      <Field
        k="start"
        label="Pickup date"
        type="date"
        value={day(soon)}
        required
      />
      <Field
        k="end"
        label="Return date"
        type="date"
        value={day(soon + Math.max(1, d.settings.minimum || 1))}
        required
      />
      {c.test && (
        <p>
          {c.test.item} · {cash(s, c.test.rate)} · {fullDay(c.test.start)} to{" "}
          {fullDay(c.test.end)}
          {c.test.parts?.length > 1 && (
            <small>
              {c.test.parts
                .map(([name, amount]) => name + " " + cash(s, amount))
                .join(" + ")}
              . Questions at checkout got sample answers.
            </small>
          )}
        </p>
      )}
    </>,
    "Run test booking",
    { rev: d.rev },
  );
  const launch = (
    <>
      <p>
        {d.standing?.over
          ? d.standing.title + ". " + d.standing.text
          : c.published
            ? "The saved design is live on this server."
            : "Preview is read only. Check your setup before opening for bookings."}
      </p>
      <div className="bRow">
        <a className="button" href={link + "&preview"} target="_blank">
          <Eye aria-hidden="true" /> Preview draft
        </a>
        {btn("preflight", "Check launch readiness")}
        {d.preflight && (
          <div role="status">
            {d.preflight.length
              ? "Still needed. Press one to go there:"
              : "All checks passed. " +
                (c.published
                  ? "No changes made."
                  : "Your store is still private.")}
            {d.preflight.map((name) => (
              <button key={name} onClick={() => finish(name)}>
                {name}
              </button>
            ))}
            {d.endless.length > 0 && (
              <p>
                Look at the price of {d.endless.join(", ")}: longer than the
                last tier costs nothing more. <a href="/#Inventory">Open</a> it
                and say what it costs, or tick that this is right.
              </p>
            )}
          </div>
        )}
        {d.preflight?.length === 0 &&
          form(
            "publish",
            <>
              <p>
                Publishing opens bookings at {share}. Only your saved design
                will be used.
              </p>
              <Field
                k="confirm"
                label={"Type " + d.slug + " to confirm"}
                required
              />
            </>,
            c.published ? "Publish saved changes" : "Publish saved design",
            { rev: d.rev, version: d.version },
          )}
        {c.published && d.valid && (
          <a
            className="button"
            href={"/store?shop=" + d.slug}
            target="_blank"
            rel="noreferrer"
          >
            <ExternalLink aria-hidden="true" /> Open live store
          </a>
        )}
        {c.published && btn("unpublish", "Take offline")}
      </div>
    </>
  );
  const editor = (
    <div className="bizTwo">
      {form(
        "site",
        <>
          <article>
            <h2>Visual identity</h2>
            <div className="bGrid">
              {picture("logo", "Logo")}
              {picture("icon", "Favicon")}
              <Field k="theme" label="Theme" opts={themes} value={site.theme} />
              <Field
                k="accent"
                label="Accent"
                type="color"
                value={site.accent || ACCENT}
              />
              <Field
                k="font"
                label="Typography"
                opts={fonts}
                value={site.font}
              />
              <Field
                k="layout"
                label="Product layout"
                opts={["Grid", "List"]}
                value={site.layout}
              />
            </div>
          </article>
          <article>
            <h2>Homepage</h2>
            {picture(
              "cover",
              "Home screen photo",
              "Your store opens with it on a phone. A bright photo works best, with what matters in the upper half, because your headline and the button stand on the lower one.",
            )}
            <Field
              k="eyebrow"
              label="Small line above the headline"
              value={site.eyebrow}
              maxLength={EYEBROW}
              note={`Where you are or what you do, such as "Atlanta party rentals". ${EYEBROW} characters at most. Leave it empty to show none.`}
            />
            {[
              ["heading", "Headline"],
              ["hero", "Introduction"],
              ["about", "About"],
              ["contact", "Contact"],
              ["links", "Navigation links · one HTTPS URL per line"],
              ["footer", "Footer"],
              ["title", "Search title"],
              ["description", "Search description"],
            ].map(([k, label]) => (
              <Field
                key={k}
                k={k}
                label={label}
                value={site[k]}
                area={!["heading", "title"].includes(k)}
              />
            ))}
          </article>
          <article>
            <details>
              <summary>Customer policies</summary>
              {[
                ["privacy", "Privacy notice"],
                ["conditions", "Rental agreement"],
                ["refund", "Cancellation and refund terms"],
                ["cookies", "Cookies"],
              ].map(([k, label]) => (
                <Field key={k} k={k} label={label} area value={site[k]} />
              ))}
            </details>
          </article>
        </>,
        "Save draft",
        Object.fromEntries(
          ["logo", "icon", "cover"].map((k) => [k, pictured(k)]),
        ),
      )}
      <div className="bizSide">
        <article>
          <h2>Preview and publish</h2>
          {launch}
        </article>
        <article>
          <h2>Share your store</h2>
          <a href={share} target="_blank" rel="noreferrer">
            {share}
          </a>
          {d.ownDomain && (
            <a href="/#Connections">
              {share.includes("?")
                ? "Use your own domain"
                : "Change this address"}
            </a>
          )}
          <label>
            Embed code
            <textarea
              readOnly
              value={
                '<iframe title="Rental store" src="' +
                link +
                '" width="100%" height="900" loading="lazy"></iframe>'
              }
            />
          </label>
        </article>
      </div>
    </div>
  );
  const stepContent = [
    form(
      "business",
      <>
        <div className="bGrid">
          <Field k="name" label="Business name" value={s.name} required />
          <Field
            k="industry"
            label="Industry"
            opts={[
              "Equipment",
              "Cameras",
              "Events",
              "Furniture",
              "Tools",
              "Other",
            ]}
            value={c.industry}
          />
          <Field
            k="address"
            label="Address"
            value={c.address}
            note="Printed on your invoices and packing slips."
          />
          <Field k="country" label="Country" value={c.country} />
          <Field
            k="phone"
            label="Business phone"
            value={c.phone}
            note="Printed there too. If your plan ends, visitors of your store read it and your email."
          />
          <ZoneAndMoney d={d} />
          <Field
            k="tax"
            label="Sales tax (%)"
            type="number"
            min="0"
            max="100"
            step=".001"
            value={s.tax}
            required
          />
          <Field k="opens" label="Open from" type="time" value={s.opens} />
          <Field k="closes" label="Close at" type="time" value={s.closes} />
        </div>
      </>,
      "Save business",
    ),
    <>
      <p>
        {s.opens && s.closes
          ? `Pickup and return times: ${clockText(s.opens)} to ${clockText(s.closes)}.`
          : "You have not set opening hours, so any pickup and return time can be chosen, even 3:00 AM."}{" "}
        Set the hours under Business profile.
      </p>
      <a href="/#Settings">
        Choose operating days, booking windows and rental terms →
      </a>
    </>,
    <Onward href="/#Inventory">
      Create your first product or import a CSV
    </Onward>,
    <>
      <p>
        {d.connected
          ? `Customers can pay by card with ${cardName(d.by)}.`
          : c.offline
            ? "You collect payments yourself and record each one on its order."
            : `Connect ${d.offers.map(cardName).join(" or ")} so that customers can pay by card, or collect payments yourself.`}
      </p>
      <Onward href="/?connected=cards#Connections">
        {d.connected ? "Open card payments" : "Set up card payments"}
      </Onward>
      {!d.connected &&
        btn("offline", c.offline ? "Undo this" : "I collect payments myself", {
          enabled: !c.offline,
        })}
    </>,
    <button onClick={() => go(1)}>
      <Store /> Customize storefront
    </button>,
    test,
    launch,
  ];
  // What this person may open here.
  const pages = title
    .map((name, i) => ({ name, i, Icon: icons[i] }))
    .filter(({ i }) => (i >= 3 || d.owner) && (i !== 5 || d.platform));
  return (
    <div className="layout biz boxes">
      <Skip />
      <aside>
        <div className="row between">
          <Logo />
          <small className="eyebrow">Business</small>
        </div>
        <a className="workspace" href="/">
          <span className="grow">
            <b>{s.name}</b>
            <small>Back to the office</small>
          </span>
          <ArrowLeft aria-hidden="true" />
        </a>
        <nav>
          {pages.map(({ name, i, Icon }) => (
            <button
              key={name}
              className={tab === i ? "selected" : ""}
              aria-current={tab === i ? "page" : undefined}
              onClick={() => go(i)}
            >
              <Icon />
              <span>{name}</span>
            </button>
          ))}
        </nav>
      </aside>
      <main>
        <header>
          <a className="bizBack" href="/">
            <ArrowLeft aria-hidden="true" /> Back to the office
          </a>
          <div className="grow" />
          {/* The same as in the office, in the same words. */}
          <Live d={{ settings: s, workspace: d }} />
        </header>
        {/* The menu of the office is not on a phone. */}
        <div
          className="chips bizTabs"
          role="navigation"
          aria-label="Business"
          ref={row}
        >
          {pages.map(({ name, i }) => (
            <Chip key={name} on={tab === i} onClick={() => go(i)}>
              {name}
            </Chip>
          ))}
        </div>
        <div className="body">
          <PageHead
            eyebrow="Business"
            title={title[tab]}
            action={
              <Pill kind={d.standing?.over ? "bad" : "violet"}>
                {d.plan} · {d.standing?.title || d.state}
              </Pill>
            }
          >
            {about[tab]}
          </PageHead>
          {message && (
            <p className="bMsg" role="status">
              {message}
            </p>
          )}
          {fault && (
            <p className="bMsg" role="alert">
              {fault}
            </p>
          )}
          {d.standing?.over && d.owner && <Going space={d.space} />}
          {tab === 0 && d.owner && (
            <div className="wizard">
              <article>
                {c.previewFeatures && (
                  <p>
                    Early access · {d.listed} public products from {d.count}{" "}
                    inventory records
                  </p>
                )}
                <p>
                  {done.filter(Boolean).length} of {steps.length} steps complete
                </p>
                <progress
                  max={steps.length}
                  value={done.filter(Boolean).length}
                />
                {steps.map((n, i) => (
                  <button
                    className="bStep"
                    aria-current={step === i}
                    key={n}
                    onClick={() => move(i)}
                  >
                    <span
                      className={"stepNo" + (done[i] ? " done" : "")}
                      aria-hidden="true"
                    >
                      {done[i] ? <Check /> : i + 1}
                    </span>
                    {n}
                    <ChevronRight size={16} />
                  </button>
                ))}
              </article>
              <article id="step" key={step}>
                <h2>{steps[step]}</h2>
                {stepContent[step]}
                {step < 6 && (
                  <button className="tinted" onClick={() => move(step + 1)}>
                    Next step <ArrowRight aria-hidden="true" />
                  </button>
                )}
              </article>
            </div>
          )}
          {tab === 1 && d.owner && editor}
          {tab === 2 && d.owner && (
            <>
              <section className="figures">
                {[
                  [
                    "Products",
                    d.count,
                    d.plans[d.plan]?.[1]
                      ? "of " + d.plans[d.plan][1] + " in your plan"
                      : "Your plan has no limit",
                  ],
                  ["Orders", d.orders, "Since you began"],
                  [
                    "Photos and files",
                    size(d.used),
                    "of " + d.plans[d.plan]?.[3] + " GB in your plan",
                  ],
                ].map(([name, value, more]) => (
                  <Figure key={name} label={name} value={value} note={more} />
                ))}
              </section>
              <article>
                <h2>Plans</h2>
                {d.demo && <p>Local billing sandbox · no charges</p>}
                {d.standing && (
                  <p>
                    {d.standing.title}. {d.standing.text}
                  </p>
                )}
                {d.grace && <p>Grace period ends {fullDay(d.grace)}</p>}
                <div className="bGrid plans">
                  {Object.entries(d.plans).map(
                    ([plan, [price, count, seats, room]]) => (
                      <article
                        key={plan}
                        className={d.plan === plan ? "mine" : ""}
                      >
                        <h3>{plan}</h3>
                        <p className="planPrice">
                          <b>${price}</b> / mo
                        </p>
                        <p>
                          {count || "Unlimited"} products · {seats} staff ·{" "}
                          {room} GB for photos and files
                        </p>
                        {d.state === "active" && d.plan === plan ? (
                          <Pill kind="violet">Current plan</Pill>
                        ) : (
                          btn("plan", "Choose " + plan, { plan })
                        )}
                      </article>
                    ),
                  )}
                </div>
                <div className="bRow">
                  {d.demo ? (
                    <>
                      {["active", "trialing"].includes(d.state) &&
                        btn("failPlan", "Simulate failed payment")}
                      {d.state !== "canceled" &&
                        btn("cancelPlan", "Cancel test subscription")}
                    </>
                  ) : (
                    btn("portal", "Manage subscription and invoices")
                  )}
                </div>
              </article>
              <article>
                <h2>Billing history</h2>
                {d.history.length ? (
                  <ul className="setList">
                    {d.history.map((h) => (
                      <li key={h.id}>
                        <span>
                          <b>{money(h.amount)}</b>
                          <small>{fullDay(h.at)}</small>
                        </span>
                        <Pill>{h.status}</Pill>
                        {h.url && <a href={h.url}>Invoice</a>}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p>No invoices yet.</p>
                )}
              </article>
            </>
          )}
          {tab === 3 && (
            <div className="bizHalf">
              <article>
                <h2>Two-factor authentication</h2>
                {d.codes && (
                  <section className="recoverySheet">
                    <h3>Save your recovery codes</h3>
                    <p>
                      Store these eight single-use codes in a password manager.
                      After you leave this page you can only create a
                      replacement set.
                    </p>
                    <pre>{d.codes.join("\n")}</pre>
                    <button onClick={() => set({ ...d, codes: undefined })}>
                      I saved my codes
                    </button>
                  </section>
                )}
                {d.mfa && (
                  <>
                    <p>{d.remaining} recovery codes remaining</p>
                    <details>
                      <summary>Replace recovery codes</summary>
                      <p>Your current set will stop working immediately.</p>
                      {form(
                        "regenerate",
                        security,
                        "Generate replacement codes",
                      )}
                    </details>
                  </>
                )}
                {d.mfa
                  ? form("disable", security, "Disable authenticator")
                  : d.qr
                    ? form(
                        "enable",
                        <>
                          <img alt="Authenticator QR" src={d.qr} />
                          <code>{d.secret}</code>
                          {security}
                          <Field k="code" label="Six-digit code" required />
                        </>,
                        "Confirm authenticator",
                      )
                    : form("prepare", security, "Set up authenticator")}
              </article>
              <article>
                <h2>Signed-in devices</h2>
                <p>
                  {d.sessionCount} active{" "}
                  {d.sessionCount === 1 ? "session" : "sessions"} including this
                  one
                </p>
                {form("revokeOthers", security, "Sign out other sessions")}
              </article>
              <article>
                <h2>Change password</h2>
                {form(
                  "password",
                  <>
                    {security}
                    <Field
                      label="New password"
                      k="next"
                      type="password"
                      minLength={12}
                      required
                    />
                  </>,
                  "Update password",
                )}
              </article>
              {d.owner && (
                <article>
                  <details>
                    <summary>Delete business</summary>
                    {form(
                      "delete",
                      <>
                        <p>
                          This permanently removes the business and its stored
                          records. Export records first. Photos and files are
                          not in the export. Save the ones you need first.
                        </p>
                        <Field k="confirm" label={"Type " + d.slug} required />
                        {security}
                      </>,
                      "Permanently delete business",
                    )}
                  </details>
                </article>
              )}
            </div>
          )}
          {tab === 4 && (
            <div className="bizHalf">
              <article>
                <h2>Help center</h2>
                {[
                  [
                    "How do I take a booking?",
                    "List an item in Inventory, choose operating days in Settings and open your storefront. Requests hold stock until confirmed or expired.",
                  ],
                  [
                    "How do customers pay by card?",
                    "Open Connections in the office and choose who takes your cards. For Square you copy one key there and paste it in Relay. The money goes to your own account.",
                  ],
                  [
                    "How do I add staff?",
                    "Choose your business in the sidebar. Under Staff select a role and send the invitation.",
                  ],
                  [
                    "How do I recover payments?",
                    "Use Subscription to open the billing portal and update your payment method. Customer payments are separate.",
                  ],
                  [
                    "How do I export records?",
                    "Open the workspace menu and expand Activity log. Choose Export workspace records.",
                  ],
                ].map(([q, a]) => (
                  <details key={q}>
                    <summary>{q}</summary>
                    <p>{a}</p>
                  </details>
                ))}
              </article>
              <article>
                <h2>Write to us</h2>
                {form(
                  "help",
                  <Field label="Ask support" k="topic" area required />,
                  "Submit request",
                )}
                {d.tickets.length > 0 && (
                  <ul className="setList">
                    {d.tickets.map((t) => (
                      <li key={t.id}>
                        <span>
                          <b>{t.topic}</b>
                          <small>{t.reply || "Awaiting response"}</small>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </article>
            </div>
          )}
          {tab === 5 && d.platform && (
            <>
              <article>
                <h2>
                  {d.businesses.length} businesses ·{" "}
                  {money(
                    d.businesses
                      .filter((v) => v.state === "active" && !v.suspended)
                      .reduce((s, v) => s + d.plans[v.plan][0] * 100, 0),
                  )}{" "}
                  estimated MRR
                </h2>
                <a href="/health">Worker health</a>
                <p>{d.hooks.length} recent webhook failures</p>
                {d.hooks.map((h, i) => (
                  <small key={i}>
                    {h.kind} · {fullTime(h.at)}
                  </small>
                ))}
                {d.report && <pre>{JSON.stringify(d.report, null, 2)}</pre>}
              </article>
              <article>
                <h2>Account recovery</h2>
                <p>
                  Verify identity through a trusted channel recorded before the
                  request. Do not accept a new number or rely on email alone.
                  Record a case reference only. Never collect passwords,
                  authentication secrets or ID scans here.
                </p>
                {d.handoff && (
                  <div className="recoverySheet">
                    <h3>Verified callback only · {d.recipient}</h3>
                    <p>
                      Read this code to the verified contact now. Do not send it
                      by email. It expires in one hour.
                    </p>
                    <code>{d.handoff}</code>
                    <button onClick={() => set({ ...d, handoff: null })}>
                      Dismiss code
                    </button>
                  </div>
                )}
                {!d.recovery.length && <p>No pending cases</p>}
                {d.recovery.map((k) => (
                  <details key={k.id}>
                    <summary>
                      {k.email} · {k.stage}
                    </summary>
                    <p>
                      Case {k.id} · Expires {fullTime(k.expires)}
                    </p>
                    {k.stage === "review" &&
                      form(
                        "approveRecovery",
                        <>
                          <Field
                            label="Verification method"
                            k="method"
                            opts={[
                              "Existing verified callback",
                              "Verified business representative",
                            ]}
                          />
                          <Field
                            label="Independent case reference"
                            k="reference"
                            required
                          />
                          <label>
                            <input type="checkbox" name="verified" required /> I
                            verified this individual through a pre-existing
                            trusted channel and confirmed authority for the
                            entire account.
                          </label>
                          {security}
                        </>,
                        "Approve verified recovery",
                        { caseId: k.id },
                      )}
                    {form(
                      "denyRecovery",
                      <>
                        <Field
                          label="Denial reference"
                          k="reference"
                          required
                        />
                        {security}
                      </>,
                      "Deny recovery",
                      { caseId: k.id },
                    )}
                  </details>
                ))}
              </article>
              {d.businesses.map((v) => (
                <article key={v.id}>
                  <h3>
                    {v.slug} · {v.plan} · {v.state}
                  </h3>
                  <p>
                    {v.users} staff · {Math.ceil(v.bytes / 1024)} KB ·{" "}
                    {v.failed} failed messages
                    {v.paused && " · offers paused after spam reports"}
                  </p>
                  <div className="bRow">
                    {v.id !== d.space &&
                      btn(
                        v.suspended ? "restore" : "suspend",
                        v.suspended ? "Restore" : "Suspend",
                        { target: v.id },
                      )}
                    {btn(
                      "flag",
                      v.flag ? "Disable preview" : "Enable preview",
                      { target: v.id, value: !v.flag },
                    )}
                    {Number(v.failed) > 0 &&
                      btn("retry", "Retry failed emails", { target: v.id })}
                    {v.paused &&
                      btn("resumeOffers", "Allow offers again", {
                        target: v.id,
                      })}
                  </div>
                  {form(
                    "inspect",
                    <Field label="Reason for access" k="reason" required />,
                    "Inspect activity",
                    { target: v.id },
                  )}
                </article>
              ))}
              {d.queue.map((t) => (
                <article key={t.id}>
                  <b>{t.author}</b>
                  <p>{t.topic}</p>
                  {form(
                    "answer",
                    <Field
                      label="Response"
                      k="reply"
                      area
                      value={t.reply}
                      required
                    />,
                    "Reply",
                    { target: t.space, id: t.id },
                  )}
                </article>
              ))}
            </>
          )}
        </div>
      </main>
    </div>
  );
}
