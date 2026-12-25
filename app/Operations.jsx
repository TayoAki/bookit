import { useEffect, useRef, useState } from "react";
import { CalendarCheck2, Timer, Truck } from "lucide-react";
import { clockText, upfrontModes } from "./lib";
import { deliveryOnlyText, onlyDelivered } from "./lib";
import {
  cash,
  deliveryQuote,
  farText,
  movedTo,
  postalIn,
  typedCode,
  zipOf,
} from "./areas";
import {
  askAs,
  CrewSettings,
  MilesPrice,
  sentMiles,
  typedMiles,
} from "./Crews";
import Part from "./Part.jsx";
import { useDistance } from "./useDistance";
import { useNewer } from "./Unsaved";
import { useSign, useWords } from "./useWords";
const units = { minutes: 1, hours: 60, days: 1440 };
const split = (m) =>
  !m
    ? ["", "hours"]
    : m % 1440 === 0
      ? [m / 1440, "days"]
      : m >= 60 && m % 15 === 0
        ? [m / 60, "hours"]
        : [m, "minutes"];
// "1 h 30 min" from minutes.
export const lengthText = (m) =>
  [
    [Math.floor(m / 1440), "d"],
    [Math.floor((m % 1440) / 60), "h"],
    [m % 60, "min"],
  ]
    .filter(([n]) => n)
    .map(([n, unit]) => n + " " + unit)
    .join(" ") || "none";
// A length of time typed as a number and a unit, kept as whole minutes.
function Length({ label, name, value, change }) {
  const [[amount, unit], set] = useState(() => split(value));
  const minutes = (n, u) => Math.round((Number(n) || 0) * units[u]);
  function update(n, u) {
    set([n, u]);
    change(minutes(n, u));
  }
  return (
    <label>
      {label}
      <span className="row length">
        <input
          type="number"
          inputMode="decimal"
          min="0"
          step="any"
          max={43200 / units[unit]}
          placeholder="0"
          aria-label={label}
          value={amount}
          onChange={(e) => update(e.target.value, unit)}
        />
        <select
          aria-label={label + " unit"}
          value={unit}
          onChange={(e) => update(amount, e.target.value)}
        >
          {Object.keys(units).map((u) => (
            <option key={u}>{u}</option>
          ))}
        </select>
      </span>
      {name && (
        <input type="hidden" name={name} value={minutes(amount, unit)} />
      )}
    </label>
  );
}
export function TimeSettings({ s, hourly }) {
  const our = useWords(),
    load = () => ({ setup: 0, travel: 0, clean: 0, ...s.times }),
    [t, set] = useState(load);
  useNewer(s.times, t, load, set);
  const gap = t.travel + t.clean + t.travel + t.setup,
    next = 14 * 60 + gap,
    field = (key, label, name) => (
      <Length
        key={key + s.times?.[key]}
        label={label}
        name={name}
        value={t[key]}
        change={(v) => set((old) => ({ ...old, [key]: v }))}
      />
    );
  return (
    <Part
      icon={Timer}
      title="Setup, travel and cleaning time"
      now={
        [
          s.times?.setup && lengthText(s.times.setup) + " setup",
          s.times?.travel && lengthText(s.times.travel) + " travel each way",
          s.times?.clean && lengthText(s.times.clean) + " cleaning",
        ]
          .filter(Boolean)
          .join(", ") || "No time kept free"
      }
    >
      <p>
        Relay keeps an item unavailable for these times around every{" "}
        {our.booking}, so you never have to block them by hand. An item can have
        its own setup and cleaning time.
      </p>
      <div className="two">
        {field("setup", `Setup before ${our.a("booking")}`, "setupTime")}
        {field("travel", "Travel each way (delivered orders)", "travelTime")}
      </div>
      <div className="two">
        {field(
          "clean",
          `Takedown, cleaning and drying after ${our.a("booking")}`,
          "cleanTime",
        )}
        <span />
      </div>
      {gap > 0 && (
        <p role="status">
          Example: after {our.a("booking")} with delivery ends at 2:00 PM, the
          same item can start its next one at{" "}
          <b>
            {clockText(
              String(Math.floor(next / 60) % 24).padStart(2, 0) +
                ":" +
                String(next % 60).padStart(2, 0),
            )}
            {next >= 2880
              ? ", " + Math.floor(next / 1440) + " days later"
              : next >= 1440
                ? " the next day"
                : ""}
          </b>
          .
        </p>
      )}
      <label className="check">
        <input name="clock" type="checkbox" defaultChecked={!!s.clock} />
        {our.People} must choose a start and end time
      </label>
      {hourly && !s.clock && (
        <p role="status">
          Your store asks for times already, because {hourly.name} is charged by
          the hour.
        </p>
      )}
      <small>
        {our.Bookings} booked by day, without times, only use lengths of a day
        or more: 1 day of cleaning keeps the item free the day after.
      </small>
    </Part>
  );
}
export function ItemTimes({ x, patch, s }) {
  const our = useWords(),
    store = { setup: 0, clean: 0, ...s.times };
  return (
    <>
      <label>
        Setup and cleaning time
        <select
          value={x.times ? "own" : "store"}
          onChange={(e) =>
            patch({
              times:
                e.target.value === "own"
                  ? { setup: store.setup, clean: store.clean }
                  : null,
            })
          }
        >
          <option value="store">
            Same as the store (setup {lengthText(store.setup)}, cleaning{" "}
            {lengthText(store.clean)})
          </option>
          <option value="own">Different for this item</option>
        </select>
      </label>
      {x.times && (
        <div className="two">
          <Length
            label={`Setup before ${our.a("booking")}`}
            value={x.times.setup}
            change={(setup) => patch({ times: { ...x.times, setup } })}
          />
          <Length
            label="Takedown, cleaning and drying"
            value={x.times.clean}
            change={(clean) => patch({ times: { ...x.times, clean } })}
          />
        </div>
      )}
    </>
  );
}
export function DeliverySettings({ s, d }) {
  const our = useWords(),
    sign = useSign(),
    { land, problem } = d.workspace.postal,
    // What the settings say of one part, also after somebody else saved them.
    useSetting = (saved, load) => {
      const [value, set] = useState(load);
      useNewer(saved, value, load, set);
      return [value, set];
    },
    [price, setPrice] = useSetting(!!s.miles, () =>
      s.miles ? "miles" : "flat",
    ),
    [miles, setMiles] = useSetting([s.miles, s.deliveryFee], () =>
      typedMiles(s),
    ),
    [start, moveStart] = useSetting(s.start, () => ({
      address: "",
      zip: "",
      leave: "08:00",
      stop: 15,
      ...s.start,
    })),
    setStart = (v) => moveStart((old) => ({ ...old, ...v })),
    [mode, choose] = useSetting([s.delivery, s.deliveryOnly], () =>
      s.deliveryOnly ? "always" : s.delivery ? "offer" : "",
    ),
    [only, limit] = useSetting(s.areasOnly, () => !!s.areasOnly),
    [rows, set] = useSetting(s.areas, () =>
      (s.areas || []).map((a) => ({
        name: a.name,
        codes: a.codes.join(", "),
        fee: a.fee / 100,
        minimum: a.minimum ? a.minimum / 100 : "",
      })),
    );
  const change = (i, delta) =>
      set(rows.map((r, j) => (i === j ? { ...r, ...delta } : r))),
    // The areas have every price there is.
    inside = rows.length > 0 && only;
  return (
    <>
      <Part
        icon={Truck}
        title="Delivery"
        now={[
          { always: "Every order", offer: "Pickup or delivery" }[mode] ||
            "Pickup only",
          mode &&
            rows.length > 0 &&
            rows.length + (rows.length === 1 ? " area" : " areas"),
          mode && !inside && price === "miles" && "by distance",
        ]
          .filter(Boolean)
          .join(", ")}
      >
        <label>
          How {our.people} get their order
          <select value={mode} onChange={(e) => choose(e.target.value)}>
            <option value="">They pick it up</option>
            <option value="offer">
              Pickup, or delivery if they ask for it
            </option>
            <option value="always">We deliver every order</option>
          </select>
        </label>
        <input type="hidden" name="delivery" value={mode && "on"} />
        <input
          type="hidden"
          name="deliveryOnly"
          value={mode === "always" ? "on" : ""}
        />
        <div className="fields" hidden={!mode}>
          <p>
            Set a price for each area you deliver to. List postal codes
            separated by commas; “337” covers every code that starts with 337.
          </p>
          {rows.map((r, i) => (
            <article key={i} className="area">
              <div className="two">
                <label>
                  Area name
                  <input
                    required={!!mode}
                    maxLength={60}
                    value={r.name}
                    placeholder="St. Petersburg"
                    onChange={(e) => change(i, { name: e.target.value })}
                  />
                </label>
                <label>
                  Postal codes
                  <input
                    required={!!mode}
                    value={r.codes}
                    placeholder="33701, 33702, 337"
                    onChange={(e) => change(i, { codes: e.target.value })}
                  />
                </label>
              </div>
              <div className="two">
                <label>
                  Delivery fee ({sign}, 0 for free)
                  <input
                    required={!!mode}
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step=".01"
                    value={r.fee}
                    onChange={(e) => change(i, { fee: e.target.value })}
                  />
                </label>
                <label>
                  Smallest order ({sign}, optional)
                  <input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    step=".01"
                    value={r.minimum}
                    onChange={(e) => change(i, { minimum: e.target.value })}
                  />
                </label>
              </div>
              <button
                type="button"
                onClick={() => set(rows.filter((_, j) => i !== j))}
              >
                Remove area
              </button>
            </article>
          ))}
          <button
            type="button"
            onClick={() =>
              set([...rows, { name: "", codes: "", fee: 0, minimum: "" }])
            }
          >
            Add delivery area
          </button>
          <label hidden={inside}>
            {rows.length ? "Price everywhere else" : "Delivery price"}
            <select value={price} onChange={(e) => setPrice(e.target.value)}>
              <option value="flat">One flat fee</option>
              <option value="miles" disabled={!land}>
                By distance
              </option>
            </select>
            {!land && <small>By distance: {problem}</small>}
          </label>
          <label hidden={inside || price === "miles"}>
            {rows.length ? "Fee everywhere else" : "Delivery charge"} ({sign})
            <input
              type="number"
              inputMode="decimal"
              name="deliveryFee"
              min="0"
              step=".01"
              defaultValue={(s.deliveryFee || 0) / 100}
            />
          </label>
          {rows.length > 0 && (
            <label className="check">
              <input
                type="checkbox"
                checked={only}
                onChange={(e) => limit(e.target.checked)}
              />
              Deliver only to the areas above
            </label>
          )}
          <MilesPrice
            {...{ d, start, setStart }}
            value={miles}
            set={setMiles}
            used={!!mode && !inside && price === "miles"}
          />
        </div>
        <input
          type="hidden"
          name="areasOnly"
          value={rows.length > 0 && only ? "on" : ""}
        />
        <input
          type="hidden"
          name="miles"
          value={price === "miles" ? sentMiles(miles) : "null"}
        />
        <input
          type="hidden"
          name="areas"
          value={JSON.stringify(
            rows.map((r) => ({
              ...r,
              fee: Math.round(+r.fee * 100),
              minimum: Math.round(+r.minimum * 100),
            })),
          )}
        />
      </Part>
      <CrewSettings {...{ d, start, setStart }} hidden={!mode} />
    </>
  );
}
export function DepositSettings({ s }) {
  const our = useWords(),
    sign = useSign(),
    load = () => s.upfront || "Full amount",
    [mode, choose] = useState(load),
    asked = () => s.balanceDays != null,
    [later, set] = useState(asked);
  useNewer(s.upfront, mode, load, choose);
  useNewer(s.balanceDays, later, asked, set);
  const percent = mode === "Percentage",
    part = percent || mode === "Fixed amount";
  return (
    <Part
      icon={CalendarCheck2}
      title="Booking deposit, balance and cancellations"
      now={
        ({
          Nothing: "Nothing",
          Percentage: (s.upfrontAmount || 0) / 100 + "%",
          "Fixed amount": cash(s, s.upfrontAmount || 0),
        }[s.upfront] || "The full amount") + " due when booking"
      }
    >
      <p>
        What {our.a("person")} pays to hold their date. It counts toward the
        total. (The refundable security deposit is set separately above.)
      </p>
      <div className="two">
        <label>
          Due when booking
          <select
            name="upfront"
            value={mode}
            onChange={(e) => choose(e.target.value)}
          >
            {upfrontModes.map((m) => (
              <option key={m} value={m}>
                {m === "Nothing"
                  ? "Nothing until later"
                  : m === "Percentage"
                    ? "Part of the total (%)"
                    : m}
              </option>
            ))}
          </select>
        </label>
        {part && (
          <label>
            Booking deposit ({percent ? "%" : sign})
            <input
              key={mode}
              required
              name="upfrontAmount"
              type="number"
              inputMode="decimal"
              min={percent ? 1 : 0.5}
              max={percent ? 100 : 100000}
              step=".01"
              defaultValue={
                mode === s.upfront ? s.upfrontAmount / 100 : percent ? 25 : 50
              }
            />
          </label>
        )}
      </div>
      {percent && (
        <label>
          But at least ({sign})
          <input
            name="upfrontMinimum"
            type="number"
            inputMode="decimal"
            min="0"
            step=".01"
            defaultValue={(s.upfrontMinimum || 0) / 100}
          />
        </label>
      )}
      <label className="check">
        <input
          name="autoReserve"
          type="checkbox"
          defaultChecked={!!s.autoReserve}
        />
        Reserve the booking as soon as this payment arrives
      </label>
      <label className="check">
        <input
          type="checkbox"
          checked={later}
          onChange={(e) => set(e.target.checked)}
        />
        Email {our.people} to pay the balance before the {our.booking}
      </label>
      {later && (
        <label>
          Days before the {our.booking}
          <input
            required
            name="balanceDays"
            type="number"
            inputMode="numeric"
            min="0"
            max="90"
            defaultValue={s.balanceDays ?? 7}
          />
        </label>
      )}
      <label>
        Rain checks last (months)
        <input
          required
          name="rainMonths"
          type="number"
          inputMode="numeric"
          min="1"
          max="60"
          defaultValue={s.rainMonths || 12}
        />
      </label>
      <small>
        When you cancel a paid booking, you choose to keep the payment or to
        turn it into a rain check for another date. To give money back, refund
        it on the order first.
      </small>
    </Part>
  );
}
// Delivery on an order the staff write themselves. The fee follows the store's areas or the
// distance and can be changed; an address too far away is a warning here, not a stop. While
// the distance of a new postal code is on its way (`x.pricing`), the order cannot be saved.
export function OrderDelivery({ x, edit, d, person }) {
  const sign = useSign();
  const custom = x.fee && x.feeName && x.feeName !== "Delivery",
    store = { ...d.settings, delivery: true },
    byDistance = (r) =>
      !!r.delivery && !!deliveryQuote(store, r.zip, r).waiting,
    asks = byDistance(x),
    { far, failed } = useDistance(asks ? askAs(d) : null, x.zip),
    quote = x.delivery ? deliveryQuote(store, x.zip, x, far) : null;
  // The order with the price the rule gives.
  const priced = (r, q) => ({
    ...r,
    area: q.area || "",
    fee: q.fee || 0,
    feeName: q.fee ? "Delivery" : "",
    feeKey: (r.feeKey || 0) + 1,
    pricing: false,
  });
  function apply(delta) {
    const next = { ...x, ...delta };
    if (custom) return edit(next);
    edit(
      byDistance(next)
        ? { ...next, area: "", pricing: true }
        : priced(
            next,
            next.delivery ? deliveryQuote(store, next.zip, next) : {},
          ),
    );
  }
  useEffect(() => {
    if (x.pricing && (far !== undefined || failed))
      edit((old) =>
        old.pricing
          ? priced(old, failed ? {} : deliveryQuote(store, old.zip, old, far))
          : old,
      );
  }, [x.pricing, x.zip, far, failed]);
  // A returning customer's address, once they are chosen.
  const chosen = useRef(person);
  useEffect(() => {
    const to = movedTo(x, chosen.current, person, d.orders);
    chosen.current = person;
    if (to) apply(to);
  }, [person?.id]);
  // The first item that is only delivered makes the order a delivery when it is added, and no
  // more once it is taken off again. Whoever then chooses pickup means it (`brought` is
  // false), and an order that was saved with such an item stays as it was saved.
  const only = onlyDelivered(x.lines, d.products),
    had = useRef(x.id || x.brought !== undefined ? x.lines : []),
    // Whoever types where it goes means a delivery, whatever becomes of that item.
    meant = x.brought ? { brought: false } : {};
  function deliver(on, more) {
    const address = x.address || person?.address || "";
    apply({
      ...more,
      delivery: on,
      ...(on && {
        address,
        zip:
          x.zip ||
          (address === person?.address
            ? zipOf(person, d.orders)
            : postalIn(address)),
      }),
    });
  }
  useEffect(() => {
    const first = !onlyDelivered(had.current, d.products).length;
    had.current = x.lines;
    if (only.length && first && !x.delivery) deliver(true, { brought: true });
    else if (!only.length && x.brought !== undefined)
      if (x.brought && x.delivery) deliver(false, { brought: undefined });
      else edit({ ...x, brought: undefined });
  }, [x.lines.map((l) => l.id).join(), only.length]);
  const unknown = asks && (failed || far === null || far === false);
  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          checked={!!x.delivery}
          onChange={(e) =>
            deliver(e.target.checked, only.length ? { brought: false } : {})
          }
        />
        Deliver this order
      </label>
      {only.length > 0 && !d.settings.deliveryOnly && (
        <p
          role="status"
          className={x.delivery ? undefined : "payNote warnNote"}
        >
          {deliveryOnlyText(only) +
            (x.delivery
              ? "."
              : `, and this order is a pickup. Save it like this only if you agreed that somebody fetches ${only.length > 1 ? "them" : "it"}.`)}
        </p>
      )}
      {x.delivery && (
        <>
          <label>
            Delivery address
            <input
              value={x.address || ""}
              onChange={(e) => {
                const zip = typedCode(e.target.value);
                if (zip && zip !== x.zip)
                  apply({ ...meant, address: e.target.value, zip });
                else edit({ ...x, ...meant, address: e.target.value });
              }}
            />
          </label>
          <div className="two">
            <label>
              Postal code
              <input
                maxLength={12}
                value={x.zip || ""}
                onChange={(e) => apply({ ...meant, zip: e.target.value })}
              />
            </label>
            {!custom && (
              <label>
                Delivery fee ({sign})
                <input
                  key={x.feeKey || 0}
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step=".01"
                  defaultValue={(x.fee || 0) / 100}
                  onChange={(e) => {
                    const fee = Math.round(+e.target.value * 100);
                    edit({
                      ...x,
                      ...meant,
                      fee,
                      feeName: fee ? "Delivery" : "",
                      pricing: false,
                    });
                  }}
                />
              </label>
            )}
          </div>
          {unknown ? (
            <p className="danger" role="status">
              {far !== null
                ? "We could not work out the distance."
                : "We do not know the postal code " + x.zip.trim() + "."}{" "}
              Type the fee yourself.
            </p>
          ) : quote.waiting ? (
            <small role="status">Checking the delivery price…</small>
          ) : (
            // Without a postal code the price by place is not known, and it is not free.
            (quote.area || quote.problem || quote.far !== undefined) &&
            !(custom && quote.missing) && (
              <small
                role="status"
                className={quote.missing && !x.fee ? "danger" : ""}
              >
                {quote.area && "Delivery area: " + quote.area + ". "}
                {quote.far !== undefined &&
                  "About " +
                    farText(quote.far, store.miles.unit) +
                    ": " +
                    cash(store, quote.fee) +
                    ". "}
                {quote.missing
                  ? "The delivery price depends on the postal code. Enter it, or type the fee."
                  : quote.problem}
              </small>
            )
          )}
        </>
      )}
    </>
  );
}
