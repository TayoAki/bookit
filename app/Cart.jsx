// The cart and the way to book it, in one dialog: what is in it and when, what goes with it, who
// it is for, where it goes, the store's questions, what it costs and the button.
import { Destination } from "./Customer";
import * as I from "lucide-react";
import Art from "./Art";
import {
  asksTimes,
  clockText,
  date,
  deliveryOnlyText,
  duration,
  left,
  period,
} from "./lib";
import { byPlace, farText, noTrip } from "./areas";
import Modal from "./Modal";
import PhoneAndTexts from "./AgreeTexts";
import { endpoint, storeSlug } from "./here";
import { answerCharge, answerRows } from "./questions";
import { AnswerFields } from "./Questions.jsx";
import { cartFull } from "./Limit.jsx";
import Coupon from "./Coupon";
import KeepCart from "./KeepCart";
import { offersText } from "./emails";
import { datesText } from "./shop";
import { Empty } from "./parts";
import DateBoxes from "./DateBoxes";
import Sum from "./Sum";

export default function Cart(props) {
  const {
    d,
    s,
    our,
    money,
    titled,
    m,
    x,
    show,
    close,
    busy,
    wait,
    error,
    send,
    load,
    form,
    submit,
    cart,
    basket,
    inCart,
    kept,
    checking,
    trip,
    away,
    brought,
    askDates,
    typed,
    remember,
    app,
    products,
    storeNow,
    today,
    quotesOnly,
    asking,
    full,
    asked,
    answers,
    r,
    now,
    all,
    open,
    unpriced,
    wrong,
    shut,
    quoteNote,
    slug,
    prod,
    add,
    addKit,
    withMore,
    alwaysBrought,
    kitText,
    room,
    priced,
    steps,
  } = props;
  // One item of the cart, with its counter.
  function line(p) {
    const at = room(cart, p),
      { qty, max, free } = at;
    return (
      <div className="row between line" key={p.id}>
        <Art p={p} />
        <div className="grow">
          <b>{p.name}</b>
          <small className={qty > max && !asking ? "danger" : ""}>
            {priced(cart, p)}
            {p.keep && " · yours to keep"}
            {alwaysBrought(p) && " · delivery only"}
            {!p.service &&
              " · " +
                (max
                  ? s.hideQty
                    ? "Available"
                    : max + " available"
                  : "Not available then") +
                (free ? " · free from " + clockText(free) : "")}
          </small>
        </div>
        {steps(cart, p, basket, at)}
      </div>
    );
  }
  const email = (
      <label>
        Email
        <input
          type="email"
          name="email"
          autoComplete="email"
          required
          readOnly={!!d.profile}
          defaultValue={d.profile?.email || cart.email}
          onInput={(e) => inCart({ email: e.target.value })}
        />
      </label>
    ),
    phone = (
      <PhoneAndTexts
        autoComplete="tel"
        required={s.requirePhone}
        value={d.profile?.phone}
        typed={typed.current.phone}
        booking
        texts={d.texts}
        mine={d.profile?.texts}
        slug={slug}
      />
    );
  const customerFields = (
    <>
      <label>
        Full name
        <input
          required
          name="name"
          autoComplete="name"
          defaultValue={d.profile?.name || typed.current.name}
          readOnly={!!d.profile}
        />
      </label>
      {email}
      {d.remember && !d.profile && (!cart.quote || quotesOnly) && (
        <KeepCart v={d.remember} {...{ cart, kept }} change={inCart} />
      )}
      {phone}
    </>
  );
  return (
    <Modal title={asking ? "Ask for a quote" : titled(m)} close={close}>
      {s.accounts === "Checkout" && !d.profile ? (
        <>
          <p>
            {asking
              ? "Sign in to ask for a quote."
              : "Sign in to complete your booking."}
          </p>
          <button onClick={() => show("Store account", { back: true })}>
            Open account
          </button>
        </>
      ) : (
        form(
          (f) =>
            send({
              ...f,
              ...cart,
              email: f.email,
              op: "request",
              quote: asking,
              answers: answerRows(cart.answers),
              // What the answers cost when the customer saw them.
              charges: answerCharge(answers, cart.lines),
              // What the customer saw, or null when we could not say.
              feeSeen: !trip ? undefined : trip.waiting ? null : trip.fee,
              seen: open ? undefined : { total: all, now, deposit: r.deposit },
            }),
          <>
            {x.hint && <p role="status">{x.hint}</p>}
            {cart.lines.length > 0 && (
              <>
                {s.quotes === "Instead" && quoteNote}
                {app ? (
                  <div className="cartDates">
                    <I.CalendarDays aria-hidden="true" />
                    <b>
                      {duration(cart) > 0 ? datesText(cart) : "No dates yet"}
                    </b>
                    <button type="button" onClick={() => askDates("cart")}>
                      Change
                      <span className="offscreen"> dates</span>
                    </button>
                  </div>
                ) : (
                  <DateBoxes
                    r={cart}
                    set={basket}
                    first={date(s.lead || 0, today)}
                    asks={asksTimes(d)}
                  />
                )}
                {shut}
              </>
            )}
            <div>{cart.lines.map((l) => line(prod(l.id)))}</div>
            {s.crossSell &&
              cart.lines.length > 0 &&
              (() => {
                const items = cart.lines.map((l) => prod(l.id)).filter(Boolean),
                  selected = (id) => items.some((p) => p.id === id);
                const rec = products.filter(
                  (p) =>
                    !selected(p.id) &&
                    items.some((v) => v.related?.includes(p.id)),
                );
                const kits = (d.kits || []).filter(
                  (k) =>
                    items.some((p) => p.relatedKits?.includes(k.id)) &&
                    k.ids.every((id) => !selected(id) && prod(id)),
                );
                if (!rec.length && !kits.length) return null;
                // Whether the store has not got them, or no delivery left for them.
                const none = (ids, counts) => {
                  const more = withMore(cart, ids);
                  return (
                    !asking &&
                    (ids.some(
                      (id) =>
                        left(
                          d,
                          prod(id),
                          cart.start,
                          cart.end,
                          null,
                          more,
                          storeNow,
                        ) < (counts?.[id] || 1),
                    ) ||
                      (more.delivery !== cart.delivery &&
                        !!cartFull(d, more, asking)))
                  );
                };
                return (
                  <article>
                    <b>Recommended for your {our.booking}</b>
                    {rec.map((p) => (
                      <button
                        type="button"
                        key={p.id}
                        className="result"
                        disabled={none([p.id])}
                        onClick={() => basket(add(cart, p, 1))}
                      >
                        Include {p.name} · {money(p.rate)}
                        {period(p)}
                        {alwaysBrought(p) && " · delivery only"}
                      </button>
                    ))}
                    {kits.map((k) => (
                      <button
                        className="result"
                        key={k.id}
                        type="button"
                        disabled={none(k.ids, k.counts)}
                        onClick={() => basket(addKit(cart, k))}
                      >
                        Include bundle · {k.name}
                        {k.ids.some((id) => alwaysBrought(prod(id))) &&
                          " · delivery only"}
                        <small>{kitText(k)}</small>
                      </button>
                    ))}
                  </article>
                );
              })()}
            {cart.lines.length ? (
              <>
                {s.accounts === "Optional" && !d.profile && (
                  <button
                    type="button"
                    onClick={() => show("Store account", { back: true })}
                  >
                    Sign in or create account
                  </button>
                )}
                {customerFields}
                {(s.delivery || brought.length > 0) && (
                  <>
                    {s.delivery && !s.deliveryOnly && (
                      <label className="check">
                        <input
                          type="checkbox"
                          checked={!!cart.delivery}
                          disabled={brought.length > 0}
                          aria-describedby={
                            brought.length ? "onlyDelivered" : undefined
                          }
                          onChange={(e) =>
                            basket({
                              ...cart,
                              delivery: e.target.checked,
                            })
                          }
                        />
                        Delivery
                        {!byPlace(s)
                          ? " · " + money(s.deliveryFee || 0)
                          : !s.areas?.length && " · priced by distance"}
                      </label>
                    )}
                    {!s.deliveryOnly && brought.length > 0 && (
                      <p id="onlyDelivered" role="status">
                        {deliveryOnlyText(brought) +
                          (s.delivery
                            ? `, so we deliver this ${our.booking}.`
                            : ", and this store does not deliver now.")}
                      </p>
                    )}
                    {/* Only the delivery is full, so it is said where it is chosen too. */}
                    {cart.delivery &&
                      full &&
                      d.limit.counts === "Deliveries" && (
                        <p className="fullDays">{full}</p>
                      )}
                    {cart.delivery && s.delivery && (
                      <Destination
                        profile={d.profile}
                        typed={typed.current.address}
                        keep={(address) => remember({ address })}
                        zip={cart.zip}
                        setZip={byPlace(s) ? (zip) => inCart({ zip }) : null}
                      />
                    )}
                    {trip?.waiting && away.failed ? (
                      <div role="alert">
                        We could not check the delivery price. Check your
                        connection.{" "}
                        <button type="button" onClick={away.retry}>
                          Try again
                        </button>
                      </div>
                    ) : (
                      trip &&
                      !trip.missing && (
                        <div>
                          <p
                            role={
                              trip.problem && !unpriced ? "alert" : "status"
                            }
                          >
                            {trip.waiting
                              ? "Checking the delivery price…"
                              : unpriced
                                ? "The store will price the delivery."
                                : (trip.problem && noTrip(trip, brought)) ||
                                  "Delivery" +
                                    (trip.area ? " to " + trip.area : "") +
                                    (trip.far === undefined
                                      ? ""
                                      : " · about " +
                                        farText(trip.far, s.miles.unit)) +
                                    " · " +
                                    (trip.fee ? money(trip.fee) : "Free")}
                          </p>
                          {trip.far !== undefined && (
                            <small>Distance estimated from postal codes.</small>
                          )}
                        </div>
                      )
                    )}
                  </>
                )}
                <AnswerFields
                  list={asked}
                  value={cart.answers}
                  {...{ money, products }}
                  store={storeSlug()}
                  onChange={(q, value) =>
                    basket((v) => ({
                      ...v,
                      answers: { ...v.answers, [q.id]: value },
                    }))
                  }
                />
                <label>
                  {our.Booking} notes
                  <textarea
                    name="note"
                    maxLength={1500}
                    defaultValue={typed.current.note}
                  />
                </label>
                {/* Nobody sees it. A robot that fills in every field
                                  gives itself away. */}
                <input
                  name="website"
                  className="offscreen"
                  tabIndex={-1}
                  autoComplete="off"
                  aria-hidden="true"
                />
                {!s.noCodes && (
                  <Coupon cart={cart} change={inCart} busy={checking} />
                )}
                <Sum
                  r={r}
                  {...{ asking, money, prod }}
                  after={
                    open && (
                      <small>
                        The delivery charge is not in this total yet.
                      </small>
                    )
                  }
                />
                {!asking && duration(r) > 0 && now < all && (
                  <p className="dueNow">
                    {now > 0 ? (
                      <>
                        <b>Booking deposit {money(now)}</b> holds your date. The
                        other {money(all - now)} is due before your{" "}
                        {our.booking}.
                      </>
                    ) : (
                      `Nothing to pay now. The total is due before your ${our.booking}.`
                    )}
                  </p>
                )}
                {d.profile && !asking && (
                  <>
                    <button
                      type="button"
                      disabled={busy || (!d.hold && !!full)}
                      onClick={async () => {
                        wait(true);
                        try {
                          const r = await fetch(endpoint(true), {
                            method: "POST",
                            headers: {
                              "Content-Type": "application/json",
                            },
                            body: JSON.stringify({
                              ...cart,
                              op: d.hold ? "dropHold" : "cartHold",
                            }),
                          });
                          if (!r.ok) {
                            const v = await r.json();
                            if (v.deliver) await load(true);
                            return error(v.error);
                          }
                          await load(true);
                        } catch {
                          error("Could not update hold.");
                        } finally {
                          wait(false);
                        }
                      }}
                    >
                      {d.hold
                        ? "Release hold"
                        : `Hold ${our.items} for 10 minutes`}
                    </button>
                    {d.hold && (
                      <small>
                        Original selection held until{" "}
                        {new Date(d.hold.until).toLocaleTimeString()}. Changes
                        are checked at booking.
                      </small>
                    )}
                  </>
                )}
                {d.signup && !d.profile?.marketing && (
                  <label className="check">
                    <input type="checkbox" name="offers" />
                    {offersText(s.name)}
                  </label>
                )}
                {s.terms && !asking && (
                  <>
                    <p className="asTyped">{s.terms}</p>
                    <label className="check">
                      <input type="checkbox" required name="accepted" />I accept
                      the {our.booking} terms
                    </label>
                  </>
                )}
                {s.quotes === "Beside" && asking && quoteNote}
                {(wrong || full) && <p role="alert">{wrong || full}</p>}
                <div className="row between payBar">
                  <span>
                    <b>{duration(r) > 0 ? money(all) : "—"}</b>
                    <small>
                      {open
                        ? "Before delivery"
                        : asking
                          ? "Estimated total"
                          : duration(r) > 0 && now < all
                            ? money(now) + " to pay first"
                            : "Total"}
                    </small>
                  </span>
                  {submit(
                    asking ? "Send quote request" : "Request booking",
                    !!wrong ||
                      !!full ||
                      checking ||
                      (!!trip &&
                        (trip.waiting
                          ? !away.failed
                          : !!trip.problem && !trip.missing && !unpriced)),
                  )}
                </div>
                {s.quotes === "Beside" && (
                  <button
                    type="button"
                    className="other"
                    disabled={!asking && !!cartFull(d, cart, true)}
                    onClick={() => basket((v) => ({ ...v, quote: !asking }))}
                  >
                    {asking ? "Book instead" : "Ask for a quote instead"}
                  </button>
                )}
              </>
            ) : (
              <Empty action={close} text={`Browse ${our.things}`}>
                Your cart is empty.
              </Empty>
            )}
          </>,
        )
      )}
    </Modal>
  );
}
