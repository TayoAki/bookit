// The last step of a booking: what is sent, what happens then, and what they agree to. Nothing
// is ticked beforehand. Cart.jsx has the head and the button around it.
import { Fragment, useState } from "react";
import * as I from "lucide-react";
import { offersText } from "./emails";
import Modal from "./Modal";
import { Money } from "./Review.jsx";
import { promise } from "./steps";
import { whenOf } from "./sums";

// What it is and what it costs, once more: on a phone at the top, on a computer at the side.
export function Summary(props) {
  const { d, cart, our, form, screens, bill } = props,
    when = whenOf(cart),
    address = form.address ?? d.profile?.address;
  return (
    <section className="coCard coSums">
      <div className="coHeading">
        <h2>{our.Booking} summary</h2>
        <button
          type="button"
          className="link"
          onClick={() => screens.go({ view: "cart" }, { way: "" })}
        >
          Edit<span className="offscreen"> your cart</span>
        </button>
      </div>
      {bill && (
        <>
          <dl>
            <Money label={when.span} text={when.way} />
            {bill.rows.map(({ id, label, text }) => (
              <Money key={id} label={label} text={text} />
            ))}
          </dl>
          {cart.delivery && address && <small>To {address}</small>}
          <dl className="coTotal">
            <Money
              className="total"
              label={bill.total.label}
              text={bill.total.text}
            />
            {bill.first && (
              <Money label={bill.first.label} text={bill.first.text} />
            )}
            {bill.rest && (
              <Money label={bill.rest.label} text={bill.rest.text} />
            )}
          </dl>
          {bill.note && <small>{bill.note}</small>}
          {bill.first && !bill.rest && <small>{bill.first.note}</small>}
          {bill.deposit && (
            <div className="coTint">
              <dl>
                <Money label={bill.deposit.label} text={bill.deposit.text} />
              </dl>
              <small>{bill.deposit.note}</small>
            </div>
          )}
        </>
      )}
    </section>
  );
}

const Tick = ({ name, form, change, fault, about, children }) => (
  <label className="check" data-at={name}>
    <input
      type="checkbox"
      name={name}
      checked={!!form[name]}
      required={name === "accepted"}
      aria-invalid={fault ? true : undefined}
      aria-describedby={
        [about && name + "-about", fault && name + "-fault"]
          .filter(Boolean)
          .join(" ") || undefined
      }
      onChange={(e) => change({ [name]: e.target.checked })}
    />
    <span>{children}</span>
  </label>
);

// What they agree to: only what the store has, and never ticked for them.
function Terms(props) {
  const { d, s, our, form, change, fault, slug, here } = props,
    part = here.holds.find((v) => v.id === "terms"),
    has = (name) => part?.fields.some((v) => v.name === name),
    [open, read] = useState(false),
    // What somebody signed in said before about the number they have.
    mine = d.profile?.texts,
    same =
      (form.phone ?? d.profile?.phone ?? "").trim() ===
      (d.profile?.phone || "").trim(),
    stopped = same && mine?.stopped,
    texts = d.texts,
    // There is nothing left to ask of someone who said yes.
    ask = has("texts") && !stopped && !(same && mine?.on),
    said = (name) =>
      fault(name) && (
        <p id={name + "-fault"} className="fault">
          {fault(name)}
        </p>
      ),
    tick = { form, change };
  if (!part || !(has("accepted") || has("offers") || has("texts"))) return null;
  return (
    <section className="coCard coTerms">
      <h2>{part.title}</h2>
      {has("accepted") && (
        <div>
          <Tick name="accepted" {...tick} fault={fault("accepted")}>
            I accept the{" "}
            <button type="button" className="link" onClick={() => read(true)}>
              {our.booking} terms
            </button>
            .
          </Tick>
          {said("accepted")}
        </div>
      )}
      {has("offers") && (
        <div>
          <Tick name="offers" {...tick} about>
            Send me offers by email (optional).
          </Tick>
          <small id="offers-about">{offersText(s.name)}</small>
        </div>
      )}
      {ask && (
        <div>
          <Tick name="texts" {...tick} about fault={fault("texts")}>
            Send me text updates (optional).
          </Tick>
          {/* The words that are kept with their yes. */}
          <small id="texts-about">
            {texts.label}. {texts.note} {texts.free}
            {/* For everyone alike: whether the number did is theirs to know. */}
            {same &&
              mine?.start &&
              " Replied STOP before? Text START to " +
                mine.start +
                " to get them again."}
            {["Terms", "Privacy"].map((name) => (
              <Fragment key={name}>
                {" "}
                <a
                  href={"/policies?store=" + slug + "#" + name.toLowerCase()}
                  target="_blank"
                  rel="noreferrer"
                >
                  {name}
                </a>
              </Fragment>
            ))}
          </small>
          {said("texts")}
        </div>
      )}
      {has("texts") && stopped && (
        <p>
          You replied STOP to our texts. Text START to {stopped} to get them
          again.
        </p>
      )}
      {open && (
        <Modal title={our.Booking + " terms"} close={() => read(false)}>
          <p className="asTyped">{s.terms}</p>
          <button type="button" onClick={() => read(false)}>
            Back to your {our.booking}
          </button>
        </Modal>
      )}
    </section>
  );
}

export default function Confirm(props) {
  const { d, cart, app, away, news, here, asking, now } = props,
    { title, text } = promise(d, cart, { far: away.far }),
    cards = !asking && d.requests?.cards && now >= 50;
  return (
    <>
      {news}
      {app && <Summary {...props} />}
      <div className="coNote">
        <I.Clock aria-hidden="true" />
        <div>
          <b>{title}</b>
          {text && <p>{text}</p>}
        </div>
      </div>
      <Terms {...props} />
      <p className="coUnder">
        {here.under}
        {cards && " You can pay by card right after."}
      </p>
    </>
  );
}
