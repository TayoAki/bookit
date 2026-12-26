// The account of a customer in a store: the way in, their bookings, and what the store knows
// about them. What the store decides about accounts is in Portal.jsx.
import { useState } from "react";
import PhoneAndTexts from "./AgreeTexts";
import { AddressBook } from "./Customer";
import { offersText } from "./emails";
import { endpoint, storeSlug } from "./here";
import MyBookings from "./MyBookings";
import { BottomBar, CardHead, Chip, Note, PageHead, Written } from "./parts";
import { useWords } from "./useWords";
import "./account.css";

async function challenge(key) {
  if (!window.grecaptcha)
    await new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src =
        "https://www.google.com/recaptcha/api.js?render=" +
        encodeURIComponent(key);
      script.onload = resolve;
      script.onerror = reject;
      document.head.append(script);
    });
  await new Promise((resolve) => window.grecaptcha.ready(resolve));
  return window.grecaptcha.execute(key, { action: "register" });
}
// What a link from an email is for, and what its one button does.
const LINKS = {
  Registration: ["Confirm your account at ", "Confirm my account"],
  Invitation: ["Your invitation to ", "Accept invitation"],
  "Password reset": ["A new password for your account at ", "Save my password"],
  "Email address updated": ["Confirm your new email at ", "Confirm my email"],
};
const labels = {
  signin: "Sign in",
  changeEmail: "Update email",
  register: "Create account",
  redeem: "Use code",
  forgot: "Send reset link",
  password: "Change password",
  profile: "Save profile",
};
// `start` is what they typed in the checkout before, {name, email}, and `cart` goes along with
// the link that confirms a new account.
export default function Account(props) {
  const { link, d, start, cart, reload, close, again } = props,
    u = link ? null : d.profile,
    s = d.settings,
    our = useWords();
  const [mode, set] = useState(u ? "bookings" : link ? "redeem" : "signin"),
    [msg, say] = useState(null), // {text, bad}
    [busy, wait] = useState(false),
    [email, mail] = useState(link?.email || start.email || ""),
    [kind, setKind] = useState(link?.kind || "");
  // With a link there is nothing to choose or to copy, only a password to think of.
  const [title, confirm] = (mode === "redeem" && LINKS[link?.kind]) || [],
    // They just asked for a code, and it is on its way.
    sent = mode === "redeem" && !title && !!kind;
  const tell = (text) => say({ text }),
    fail = (text) => say({ text, bad: true });
  function go(m) {
    set(m);
    say(null);
  }
  async function act(op, f = {}) {
    if (busy) return;
    wait(true);
    say(null);
    try {
      if (op === "register" && s.captcha) {
        try {
          f.captchaToken = await challenge(s.siteKey);
        } catch {
          return fail("Registration verification unavailable. Try again.");
        }
      }
      const r = await fetch(endpoint(true), {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...f,
            op,
            ...(op === "register" && cart.lines.length && { cart }),
          }),
        }),
        result = await r.json();
      if (!r.ok) return fail(result.error);
      // The page of a pay link. It does not open inside another site.
      if (result.url) {
        window.top.location.href = result.url;
        return;
      }
      if (op === "changeEmail") {
        tell(result.message + " Open the link to confirm.");
        return;
      }
      if (
        ["forgot", "register"].includes(op) &&
        result.message !== "Signed in"
      ) {
        setKind(op === "forgot" ? "Password reset" : "Registration");
        set("redeem");
        tell(result.message);
        return;
      }
      await reload(op === "signout");
      if (op === "profile") {
        tell("Profile saved");
        return;
      }
      close();
    } catch {
      fail("Unable to reach the store.");
    } finally {
      wait(false);
    }
  }
  const said = msg && (
      <div role="status">
        <Note kind={msg.bad ? "bad" : "tint"}>{msg.text}</Note>
      </div>
    ),
    tab = (to, text) => (
      <Chip on={mode === to} onClick={() => go(to)}>
        {text}
      </Chip>
    ),
    other = (to, text = labels[to]) => (
      <button key={to} type="button" className="link" onClick={() => go(to)}>
        {text}
      </button>
    );
  // The other ways in. A link from an email has them only once it did not work.
  const away = !u && (!title || msg),
    code = other("redeem", "Got a code by email? Use code");
  const [heading, line] = {
    signin: ["Sign in", `See your ${our.bookings} and book again.`],
    register: [
      "Create account",
      s.verify
        ? "We send a link to your email. You choose your password there."
        : `See your ${our.bookings} and book again.`,
    ],
    forgot: [
      "Forgot your password?",
      "Type your email. If it has an account here, a link to choose a new password is on its way.",
    ],
    redeem: sent
      ? ["Check your email", ""]
      : ["Use a code", "Type the code from our email and choose a password."],
  }[mode] || ["", ""];
  return (
    <div className="account">
      {u ? (
        <>
          <PageHead
            eyebrow={s.name}
            title={u.name || "My account"}
            action={
              <button
                type="button"
                className="link"
                onClick={() => act("signout")}
              >
                Sign out
              </button>
            }
          >
            {u.loginName && u.loginName !== u.name && u.loginName + " · "}
            {u.email}
          </PageHead>
          <div className="chips" role="group" aria-label="My account">
            {tab("bookings", "Bookings")}
            {tab("profile", "Profile")}
            {tab("changeEmail", "Email")}
            {tab("password", "Password")}
          </div>
        </>
      ) : title ? (
        <PageHead title={title + s.name}>
          {link.email}
          {d.profile && d.profile.email !== link.email && (
            <span className="accountNow">
              You are signed in as {d.profile.email} now. This changes that.
            </span>
          )}
        </PageHead>
      ) : (
        <PageHead eyebrow={s.name} title={heading}>
          {line}
        </PageHead>
      )}
      {u && mode === "bookings" ? (
        <>
          {said}
          <MyBookings
            {...{ d, busy, again }}
            open={(o) => act("payPage", { id: o.id })}
            browse={close}
          />
        </>
      ) : (
        <form
          className="boxes"
          key={mode}
          onSubmit={(e) => {
            e.preventDefault();
            const box = e.currentTarget.elements.texts;
            act(mode, {
              ...Object.fromEntries(new FormData(e.currentTarget)),
              // Left empty says something too, but only where the box was there.
              ...(box && { texts: box.checked }),
            });
          }}
        >
          {sent && said}
          {mode === "profile" ? (
            <Profile {...{ d, u }} />
          ) : (
            <article className="card">
              {mode === "register" && (
                <label>
                  Full name
                  <input
                    name="name"
                    required
                    autoComplete="name"
                    defaultValue={start.name}
                  />
                </label>
              )}
              {title ? (
                <>
                  {/* For the browser that keeps the password. */}
                  <input
                    hidden
                    readOnly
                    name="email"
                    autoComplete="username"
                    value={email}
                  />
                  <input type="hidden" name="code" value={link.code} />
                </>
              ) : (
                !u && (
                  <label>
                    Email
                    <input
                      type="email"
                      name="email"
                      required
                      autoComplete="username"
                      value={email}
                      onChange={(e) => mail(e.target.value)}
                    />
                  </label>
                )
              )}
              {mode === "redeem" && !title && (
                <label>
                  One-time code
                  <input
                    required
                    name="code"
                    autoCapitalize="none"
                    autoComplete="one-time-code"
                    defaultValue={link?.code}
                  />
                </label>
              )}
              {mode === "changeEmail" && (
                <label>
                  New email
                  <input name="email" required type="email" />
                </label>
              )}
              {["password", "changeEmail"].includes(mode) && (
                <label>
                  Current password
                  <input
                    type="password"
                    name="current"
                    required
                    autoComplete="current-password"
                  />
                </label>
              )}
              {!["forgot", "changeEmail"].includes(mode) &&
                !(mode === "register" && s.verify) && (
                  <label>
                    {mode === "signin"
                      ? "Password"
                      : link?.kind === "Registration" && title
                        ? "Choose a password"
                        : "New password"}
                    <input
                      name="password"
                      type="password"
                      data-focus={title ? true : undefined}
                      minLength={10}
                      maxLength={128}
                      autoComplete={
                        mode === "signin" ? "current-password" : "new-password"
                      }
                      required
                    />
                  </label>
                )}
              {mode !== "signin" &&
                !["forgot", "changeEmail"].includes(mode) &&
                !(mode === "register" && s.verify) && (
                  <small>At least 10 characters.</small>
                )}
              {mode === "signin" && (
                <div className="accountOther">
                  {other("forgot", "Forgot password?")}
                  {code}
                </div>
              )}
              {s.terms &&
                (mode === "register" ||
                  (mode === "redeem" &&
                    // They accepted them when they registered.
                    ![
                      "Password reset",
                      "Email address updated",
                      "Registration",
                    ].includes(kind))) && (
                  <>
                    {/* Long ones scroll in a box of their own, above the tick. */}
                    <div
                      className="termsBox"
                      tabIndex={0}
                      role="region"
                      aria-label={our.Booking + " terms"}
                    >
                      <Written text={s.terms} />
                    </div>
                    <label className="check">
                      <input required type="checkbox" name="consent" />
                      {`I accept the ${our.booking} terms`}
                    </label>
                  </>
                )}
            </article>
          )}
          {!sent && said}
          {away && mode !== "signin" && (
            <div className="accountOther">
              {mode !== "redeem" && code}
              {mode !== "forgot" && other("forgot", "Forgot password?")}
            </div>
          )}
          <BottomBar>
            <button className="primary" disabled={busy}>
              {confirm || labels[mode]}
            </button>
            {away &&
              (mode !== "signin"
                ? other("signin", "Have an account already? Sign in")
                : s.registration &&
                  other("register", "New here? Create account"))}
          </BottomBar>
        </form>
      )}
    </div>
  );
}
// What the store knows about them, and what it may send.
function Profile({ d, u }) {
  return (
    <>
      <article className="card">
        <CardHead title="Contact" />
        <label>
          Full name
          <input
            name="name"
            required
            autoComplete="name"
            defaultValue={u.name}
          />
        </label>
        <PhoneAndTexts
          value={u.phone}
          texts={d.texts}
          mine={u.texts}
          slug={storeSlug()}
        />
      </article>
      <article className="card addresses">
        <CardHead title="Addresses" />
        <AddressBook person={u} home={d.country} />
      </article>
      <article className="card">
        <CardHead title="Emails" />
        <label className="check">
          <input
            type="checkbox"
            name="marketing"
            defaultChecked={u.marketing}
          />
          {offersText(d.settings.name)}
        </label>
      </article>
    </>
  );
}
