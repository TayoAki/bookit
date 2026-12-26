// The second step of a booking: who it is for, how they get it, and what the store asks.
// Cart.jsx has the head and the button around it, and steps.js what is wrong with a field.
import { useEffect } from "react";
import * as I from "lucide-react";
import Box from "./Box";
import { byPlace, farText, noTrip, typedCode } from "./areas";
import KeepCart from "./KeepCart";
import { deliveryOnlyText } from "./lib";
import { AnswerPhotos } from "./Photos.jsx";
import { CardHead } from "./parts";
import { more } from "./Questions.jsx";
import { storeSlug } from "./here";
import { handover } from "./steps";
import { listAmount } from "./sums";

// Where it goes. The postal code is what the price of a delivery hangs on, and typing it in the
// address is enough.
function Address({ d, s, cart, inCart, form, change, fault }) {
  const profile = d.profile,
    address = form.address ?? profile?.address ?? "",
    priced = byPlace(s),
    write = (address) => {
      change({ address });
      const found = priced && typedCode(address);
      // Only a new address changes the code; a code typed by hand stays.
      if (found && found !== cart.zip) inCart({ zip: found });
    };
  // Their own address is there before they type one.
  useEffect(() => {
    if (!cart.zip && address) write(address);
  }, []);
  return (
    <>
      {!!profile?.addresses?.length && (
        <Box label="Saved addresses">
          <select
            defaultValue=""
            onChange={({ target: { value } }) =>
              write(
                (value === ""
                  ? profile.address
                  : profile.addresses[Number(value)].address) || "",
              )
            }
          >
            <option value="">Main address</option>
            {profile.addresses.map((v, i) => (
              <option key={i} value={i}>
                {v.label}
              </option>
            ))}
          </select>
        </Box>
      )}
      <Box
        label="Delivery address"
        at="address"
        name="address"
        autoComplete="street-address"
        required
        value={address}
        onChange={(e) => write(e.target.value)}
        fault={fault("address")}
      />
      {priced && (
        <Box
          label="Postal code"
          at="zip"
          name="zip"
          autoComplete="postal-code"
          maxLength={12}
          required
          value={cart.zip || ""}
          onChange={(e) => inCart({ zip: e.target.value })}
          fault={fault("zip")}
        />
      )}
    </>
  );
}

// "Pickup or delivery": one of the two, or what the store has for everybody.
function Way(props) {
  const { d, s, our, cart, basket, away, trip, brought, full } = props,
    { part, fault, unpriced } = props,
    list = (v) => listAmount(v, s.currency || "USD"),
    at = handover(d, cart),
    choice = part.options.length > 1,
    problem = trip?.problem && !unpriced && !trip.missing,
    // What bringing it costs, once somebody can say. What is missing stands at its field.
    price =
      trip &&
      !trip.missing &&
      (trip.waiting
        ? away.failed
          ? ""
          : "Checking the delivery price\u2026"
        : unpriced
          ? "The store will price the delivery."
          : problem
            ? noTrip(trip, brought)
            : "Delivery" +
              (trip.area ? " to " + trip.area : "") +
              (trip.far === undefined
                ? ""
                : " · about " + farText(trip.far, s.miles.unit)) +
              " · " +
              (trip.fee ? list(trip.fee) : "Free"));
  return (
    <section className="card" data-at="delivery" tabIndex={-1}>
      <h2 id="way">{part.title}</h2>
      {choice && (
        <div className="chips" role="radiogroup" aria-labelledby="way">
          {part.options.map((v) => (
            <label key={v.id} className={"chip" + (v.chosen ? " on" : "")}>
              <input
                type="radio"
                name="way"
                className="offscreen"
                checked={v.chosen}
                disabled={v.off}
                aria-describedby={brought.length ? "onlyDelivered" : undefined}
                onChange={() =>
                  basket({ ...cart, delivery: v.id === "delivery" })
                }
              />
              {v.label} · {v.cost}
            </label>
          ))}
        </div>
      )}
      {!s.deliveryOnly && brought.length > 0 && (
        <p id="onlyDelivered" role="status">
          {deliveryOnlyText(brought) +
            (s.delivery
              ? `, so we deliver this ${our.booking}.`
              : ", and this store does not deliver now.")}
        </p>
      )}
      {fault("delivery") && (
        <p className="fault" role="alert">
          {fault("delivery")}
        </p>
      )}
      {/* Only the delivery is full, so it is said where it is chosen too. */}
      {cart.delivery && full && d.limit.counts === "Deliveries" && (
        <p className="fullDays">{full}</p>
      )}
      {cart.delivery && s.delivery && <Address {...props} />}
      {at && (!cart.delivery || s.delivery) && (
        <div className="coTint coPlace">
          <I.MapPin aria-hidden="true" />
          <div>
            <b>{at.title}</b>
            <small>{at.text}</small>
            {!cart.delivery && s.pickup && <small>{s.pickup}</small>}
            {trip?.waiting && away.failed ? (
              <div role="alert">
                We could not check the delivery price. Check your connection.{" "}
                <button type="button" className="link" onClick={away.retry}>
                  Try again
                </button>
              </div>
            ) : (
              price &&
              // Once it is said at its field it is not said here too.
              !(problem && fault("zip")) && (
                <>
                  <p
                    className={problem ? "fault" : ""}
                    role={problem ? "alert" : "status"}
                  >
                    {price}
                  </p>
                  {trip.far !== undefined && !problem && (
                    <small>Distance estimated from postal codes.</small>
                  )}
                </>
              )
            )}
          </div>
        </div>
      )}
    </section>
  );
}

// One question of the store. What an answer adds to the price stands beside it.
function Question({ q, value, set, fault, money, products }) {
  const label = q.ask + (q.required ? "" : " (optional)"),
    at = "question-" + q.id;
  if (q.kind === "Photo")
    return (
      <div className="fieldWith" data-at={at}>
        <AnswerPhotos
          store={storeSlug()}
          required={q.required}
          value={value}
          label={q.ask}
          change={set}
          max={3}
        />
        {fault && <small className="fault">{fault}</small>}
      </div>
    );
  if (["Yes or no", "Choose one"].includes(q.kind))
    return (
      <Box label={label} at={at} fault={fault}>
        <select
          required={q.required}
          value={value || ""}
          onChange={(e) => set(e.target.value)}
        >
          <option value="">{q.required ? "Choose" : "No answer"}</option>
          {(q.kind === "Choose one"
            ? q.options
            : [
                { id: "Yes", label: "Yes", charge: q.charge },
                { id: "No", label: "No" },
              ]
          ).map(({ id, label, charge }) => (
            <option key={id} value={id}>
              {[label, more(charge, q, products, money)]
                .filter(Boolean)
                .join(" · ")}
            </option>
          ))}
        </select>
      </Box>
    );
  return (
    <Box
      label={label}
      at={at}
      fault={fault}
      required={q.required}
      {...(q.kind === "Number"
        ? { inputMode: "numeric", maxLength: 3 }
        : { maxLength: 500 })}
      note={
        q.kind === "Number" &&
        !!q.charge?.amount &&
        money(q.charge.amount) + " for each one"
      }
      value={value || ""}
      onChange={(e) => set(e.target.value)}
    />
  );
}

export default function Details(props) {
  const { d, s, our, cart, basket, inCart, kept, quotesOnly, asked } = props,
    { form, change, fault, show, money, products, here } = props,
    profile = d.profile,
    part = (id) => here.holds.find((v) => v.id === id),
    account = () => show("Store account", { back: true });
  if (part("account"))
    return (
      <section className="card coGate">
        <I.CircleUserRound aria-hidden="true" />
        <p>What is in your cart stays there.</p>
        <button type="button" className="primary" onClick={account}>
          {part("account").title}
        </button>
      </section>
    );
  return (
    <>
      <section className="card">
        <CardHead
          title="Contact"
          action={
            s.accounts === "Optional" &&
            !profile && (
              <button type="button" className="link" onClick={account}>
                Sign in
              </button>
            )
          }
        />
        <Box
          label="Full name"
          at="name"
          name="name"
          autoComplete="name"
          required
          readOnly={!!profile?.name}
          value={profile?.name || form.name || ""}
          onChange={(e) => change({ name: e.target.value })}
          fault={fault("name")}
        />
        <Box
          label="Email"
          at="email"
          name="email"
          type="email"
          autoComplete="email"
          required
          readOnly={!!profile}
          value={profile?.email || cart.email || ""}
          onChange={(e) => {
            inCart({ email: e.target.value });
            change({});
          }}
          fault={fault("email")}
        />
        {d.remember && !profile && (!cart.quote || quotesOnly) && (
          <KeepCart v={d.remember} {...{ cart, kept }} change={inCart} />
        )}
        <Box
          label={"Phone" + (s.requirePhone ? "" : " (optional)")}
          at="phone"
          name="phone"
          type="tel"
          autoComplete="tel"
          required={!!s.requirePhone}
          value={form.phone ?? profile?.phone ?? ""}
          // A number that changed needs a yes of its own.
          onChange={(e) => change({ phone: e.target.value, texts: false })}
          fault={fault("phone")}
        />
      </section>
      {part("way") && <Way {...props} part={part("way")} />}
      <section className="card">
        <h2>{part("questions").title}</h2>
        {asked.map((q) => (
          <Question
            key={q.id}
            {...{ q, money, products }}
            value={cart.answers?.[q.id]}
            fault={fault("question", q.id)}
            // Also for a photo that arrives after they went on.
            set={(value) =>
              basket((v) => ({
                ...v,
                answers: { ...v.answers, [q.id]: value },
              }))
            }
          />
        ))}
        <Box label={`${our.Booking} notes (optional)`} at="note">
          <textarea
            name="note"
            rows={1}
            maxLength={1500}
            value={form.note || ""}
            onChange={(e) => change({ note: e.target.value })}
          />
        </Box>
        {/* Nobody sees it. A robot that fills in every field gives itself away. */}
        <input
          name="website"
          className="offscreen"
          tabIndex={-1}
          autoComplete="off"
          aria-hidden="true"
          onChange={(e) => change({ website: e.target.value })}
        />
      </section>
    </>
  );
}
