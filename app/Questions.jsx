// The questions a store asks at checkout: the owner's list of them, the fields a customer or
// staff fill in, and the answers wherever an order is shown. The rules are in questions.js.
import { useEffect, useRef, useState } from "react";
import * as I from "lucide-react";
import { AnswerPhotos, Pictures } from "./Photos";
import {
  answerLines,
  answersOf,
  applies,
  fits,
  MOST_QUESTIONS,
  questionKinds,
  questionsOf,
  readAnswers,
} from "./questions";
import { useWords } from "./useWords";

const newId = () => crypto.randomUUID().slice(0, 8);
const dollars = (charge) => (charge ? String(charge.amount / 100) : "");
const cents = (typed) => Math.round(Number(typed) * 100) || 0;
const newChoice = () => ({ id: newId(), label: "", amount: "" });
// A question as the form holds it, with amounts as they are typed.
const typed = (q) => ({
  ...q,
  amount: dollars(q.charge),
  each: !!(q.charge?.each || q.options.some((c) => c.charge?.each)),
  options: q.options.length
    ? q.options.map((c) => ({ ...c, amount: dollars(c.charge) }))
    : [newChoice(), newChoice()],
});
const byPiece = (q) =>
  q.when === "Items" && ["Yes or no", "Choose one"].includes(q.kind);
const priced = (q) =>
  q.kind === "Choose one"
    ? q.options.some((c) => cents(c.amount) > 0)
    : ["Yes or no", "Number"].includes(q.kind) && cents(q.amount) > 0;
const sent = (q) => {
  const charge = (amount) =>
    cents(amount)
      ? { amount: cents(amount), each: byPiece(q) && q.each }
      : null;
  return {
    id: q.id,
    ask: q.ask,
    kind: q.kind,
    required: q.required,
    when: q.when,
    items: q.items,
    charge: charge(q.amount),
    options: q.options.map((c) => ({
      id: c.id,
      label: c.label,
      charge: charge(c.amount),
    })),
  };
};

// The same whatever the order of the fields, and whether a number was typed or saved.
const alike = (v) =>
  JSON.stringify(v ?? null, (k, x) =>
    typeof x === "number"
      ? String(x)
      : x && typeof x === "object" && !Array.isArray(x)
        ? Object.fromEntries(Object.entries(x).sort())
        : x,
  );
// Settings saved from somewhere else while this form is open: it shows them, unless
// something was typed here. Otherwise saving anything on the page would put the old ones back.
export function useNewer(saved, value, load, set) {
  const at = alike(saved),
    seen = useRef({ at, value: alike(value) });
  useEffect(() => {
    if (seen.current.at === at) return;
    const untouched = alike(value) === seen.current.value,
      next = load();
    seen.current = { at, value: alike(next) };
    if (untouched) set(next);
  }, [at]);
}

export function QuestionSettings({ s, products }) {
  const load = () => questionsOf(s).map(typed),
    [rows, set] = useState(load),
    [fresh, start] = useState(""),
    add = useRef(),
    our = useWords();
  useNewer(questionsOf(s), rows, load, set);
  const change = (id, more) =>
      set(rows.map((q) => (q.id === id ? { ...q, ...more } : q))),
    choice = (q, id, more) =>
      change(q.id, {
        options: q.options.map((c) => (c.id === id ? { ...c, ...more } : c)),
      });
  const move = (i, step, button) => {
    const next = [...rows];
    next.splice(i + step, 0, ...next.splice(i, 1));
    set(next);
    // At either end of the list this button is off, and the other one takes over.
    setTimeout(
      () =>
        button.disabled &&
        button.parentElement.querySelector("button:enabled")?.focus(),
    );
  };
  const amount = (label, value, onChange) => (
    <label>
      {label}
      <input
        type="number"
        min="0"
        max="100000"
        step=".01"
        placeholder="No charge"
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
  return (
    <>
      <p>
        Ask what you need to know before the day. An answer can add a charge.
        For a cost everyone pays, raise the item price instead.
      </p>
      {rows.map((q, i) => (
        <article
          key={q.id}
          className="area"
          aria-label={"Question " + (i + 1) + " of " + rows.length}
        >
          <label>
            Question
            <input
              required
              maxLength={150}
              autoFocus={q.id === fresh}
              placeholder="Are there stairs to the setup area?"
              value={q.ask}
              onChange={(e) => change(q.id, { ask: e.target.value })}
            />
          </label>
          <div className="two wide">
            <label>
              Kind of answer
              <select
                value={q.kind}
                onChange={(e) => change(q.id, { kind: e.target.value })}
              >
                {questionKinds.map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            <label>
              Ask it
              <select
                value={q.when}
                onChange={(e) => change(q.id, { when: e.target.value })}
              >
                <option value="Always">Every time</option>
                <option value="Delivery">Only for deliveries</option>
                <option value="Items">Only for some items</option>
              </select>
            </label>
          </div>
          {q.when === "Items" && (
            <fieldset>
              <legend>Items</legend>
              {products.length ? (
                products.map((p) => (
                  <label className="check" key={p.id}>
                    <input
                      type="checkbox"
                      checked={q.items.includes(p.id)}
                      onChange={(e) =>
                        change(q.id, {
                          items: e.target.checked
                            ? [...q.items, p.id]
                            : q.items.filter((id) => id !== p.id),
                        })
                      }
                    />
                    {p.name}
                  </label>
                ))
              ) : (
                <p>Add items in Inventory first.</p>
              )}
            </fieldset>
          )}
          {q.kind === "Choose one" && (
            <>
              {q.options.map((c, n) => (
                <div className="choiceRow" key={c.id}>
                  <label>
                    Choice {n + 1}
                    <input
                      required
                      maxLength={60}
                      placeholder={["Grass", "Concrete"][n]}
                      value={c.label}
                      onChange={(e) =>
                        choice(q, c.id, { label: e.target.value })
                      }
                    />
                  </label>
                  {amount("Extra charge ($)", c.amount, (v) =>
                    choice(q, c.id, { amount: v }),
                  )}
                  <button
                    type="button"
                    aria-label={"Remove choice " + (n + 1)}
                    disabled={q.options.length <= 2}
                    onClick={() =>
                      change(q.id, {
                        options: q.options.filter((v) => v.id !== c.id),
                      })
                    }
                  >
                    <I.Trash2 />
                  </button>
                </div>
              ))}
              {q.options.length < 12 && (
                <button
                  type="button"
                  onClick={() =>
                    change(q.id, { options: [...q.options, newChoice()] })
                  }
                >
                  Add a choice
                </button>
              )}
            </>
          )}
          {["Yes or no", "Number"].includes(q.kind) &&
            amount(
              q.kind === "Number"
                ? "Extra charge for each one ($)"
                : "Extra charge for Yes ($)",
              q.amount,
              (v) => change(q.id, { amount: v }),
            )}
          {byPiece(q) && priced(q) && (
            <label>
              Add the charge
              <select
                value={q.each ? "each" : "once"}
                onChange={(e) =>
                  change(q.id, { each: e.target.value === "each" })
                }
              >
                <option value="once">Once</option>
                <option value="each">For every piece</option>
              </select>
            </label>
          )}
          {q.kind === "Photo" && (
            <small>
              The {our.person} adds up to three photos, for example of the yard.
            </small>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={q.required || priced(q)}
              disabled={priced(q)}
              onChange={(e) => change(q.id, { required: e.target.checked })}
            />
            Must be answered
          </label>
          {priced(q) && (
            <small>A question with a charge must always be answered.</small>
          )}
          <div className="row actions">
            <button
              type="button"
              aria-label="Move up"
              disabled={!i}
              onClick={(e) => move(i, -1, e.currentTarget)}
            >
              <I.ArrowUp />
            </button>
            <button
              type="button"
              aria-label="Move down"
              disabled={i === rows.length - 1}
              onClick={(e) => move(i, 1, e.currentTarget)}
            >
              <I.ArrowDown />
            </button>
            <button
              type="button"
              onClick={() => {
                set(rows.filter((v) => v.id !== q.id));
                add.current?.focus();
              }}
            >
              <I.Trash2 /> Remove
            </button>
          </div>
        </article>
      ))}
      <button
        type="button"
        ref={add}
        disabled={rows.length >= MOST_QUESTIONS}
        onClick={() => {
          const q = typed({
            id: newId(),
            ask: "",
            kind: "Yes or no",
            required: false,
            when: "Always",
            items: [],
            charge: null,
            options: [],
          });
          start(q.id);
          set([...rows, q]);
        }}
      >
        Add a question
      </button>
      {rows.length >= MOST_QUESTIONS && (
        <small>You can ask up to {MOST_QUESTIONS} questions.</small>
      )}
      <small>
        Changes here are for new bookings. Bookings you have keep their answers
        and charges.
      </small>
      <input
        type="hidden"
        name="questions"
        value={JSON.stringify(rows.map(sent))}
      />
    </>
  );
}

// "$1.50 more for each Chair".
const more = (charge, q, products, money) => {
  if (!charge?.amount) return "";
  const p = q.items.length === 1 && products.find((v) => v.id === q.items[0]);
  return (
    money(charge.amount) +
    " more" +
    (!charge.each
      ? ""
      : !p
        ? " for each piece"
        : p.unit
          ? " for each " + p.unit + " of " + p.name
          : " for each " + p.name)
  );
};
// One question to answer. Nothing is chosen beforehand, whatever it costs: the customer
// chooses each charge.
function Field({ q, value, set, required, staff, store, money, products }) {
  const ask = q.ask + (required || staff ? "" : " (optional)");
  if (q.kind === "Photo")
    return (
      <AnswerPhotos
        {...{ store, required, value }}
        label={q.ask}
        change={set}
        max={3}
      />
    );
  if (["Yes or no", "Choose one"].includes(q.kind))
    return (
      <fieldset className="answer">
        <legend>{ask}</legend>
        {(q.kind === "Choose one"
          ? q.options
          : [
              { id: "Yes", label: "Yes", charge: q.charge },
              { id: "No", label: "No" },
            ]
        ).map(({ id, label, charge }) => {
          const extra = more(charge, q, products, money);
          return (
            <label className="check" key={id}>
              <input
                type="radio"
                name={"question-" + q.id}
                required={required}
                checked={value === id}
                onChange={() => set(id)}
              />
              <span>
                {label}
                {extra && " · " + extra}
              </span>
            </label>
          );
        })}
        {!required && !!value && (
          <button type="button" className="link" onClick={() => set("")}>
            Clear answer
          </button>
        )}
      </fieldset>
    );
  return (
    <label>
      {ask}
      <input
        required={required}
        {...(q.kind === "Number"
          ? {
              inputMode: "numeric",
              pattern: "[0-9]{1,3}",
              maxLength: 3,
              title: "A whole number from 0 to 999",
            }
          : { maxLength: 500 })}
        value={value || ""}
        onChange={(e) => set(e.target.value)}
      />
      {q.kind === "Number" && !!q.charge?.amount && (
        <small>{money(q.charge.amount)} for each one</small>
      )}
    </label>
  );
}
// Whether an answer to it can change the price.
export const costs = (q) =>
  !!q.charge?.amount || q.options.some((c) => c.charge?.amount);
// The questions of a store's checkout. `value` is {question id: value}. `onChange(q, value)`
// is also called for a photo that arrives after the cart was closed.
export const AnswerFields = ({ list, value, onChange, ...rest }) =>
  list.map((q) => (
    <Field
      key={q.id}
      {...{ q, ...rest }}
      required={q.required}
      value={value?.[q.id]}
      set={(v) => onChange(q, v)}
    />
  ));

// What staff typed on an order, x.given = {question id: {value, amount?}}, as rows to send.
// Whatever they left alone is not in it and stays as it is.
export const givenRows = (x) =>
  Object.entries(x.given || {}).map(([q, v]) => ({ q, ...v }));
// The answers as they will be saved. A half typed one counts as not changed yet.
export function staffAnswers(s, x) {
  const read = (rows) =>
      readAnswers(s, x, rows, { staff: true, old: answersOf(x, s) }),
    good = givenRows(x).filter((row) => {
      try {
        return read([row]);
      } catch {
        return false;
      }
    });
  return read(good);
}
// The same questions on an order staff make or change: none has to be answered, and each
// charge can be changed for this order.
export function StaffAnswers({ s, x, patch, money, products }) {
  const asked = questionsOf(s).filter(
      (q) => q.kind !== "Photo" && applies(q, x),
    ),
    now = staffAnswers(s, x),
    before = answersOf(x, s),
    // Answers to questions that are no longer asked.
    gone = now.filter(
      (a) => a.kind !== "Photo" && !questionsOf(s).some((q) => q.id === a.q),
    );
  if (!asked.length && !gone.length) return null;
  const give = (q, v) => patch({ given: { ...x.given, [q]: v } });
  const charge = (a, old) => {
    if (!a?.charge) return null;
    const line = answerLines(
      [{ ...a, charge: { ...a.charge, amount: 1 } }],
      x.lines,
    )[0];
    return (
      <label className="answerCharge">
        Charge ($)
        <input
          key={a.value}
          type="number"
          required
          min="0"
          max="100000"
          step=".01"
          defaultValue={a.charge.amount / 100}
          onChange={(e) =>
            give(a.q, {
              value: a.value,
              ...(old ? { old } : {}),
              ...(e.target.value === ""
                ? {}
                : { amount: cents(e.target.value) }),
            })
          }
        />
        <small>
          {(line?.qty || 0) === 1 && !a.charge.each && a.kind !== "Number"
            ? "0 charges nothing."
            : "For each one, " + (line?.qty || 0) + " on this order."}
        </small>
      </label>
    );
  };
  const kept = (a) => (
    <div className="row between">
      <span>
        {a.ask} <b>{a.text}</b>
      </span>
      <button
        type="button"
        aria-label={"Remove the answer to “" + a.ask + "”"}
        onClick={() => give(a.q, { value: "" })}
      >
        Remove
      </button>
    </div>
  );
  return (
    <section className="staffAnswers">
      <h3>Checkout questions</h3>
      {asked.map((q) => {
        const a = now.find((a) => a.q === q.id),
          was = before.find((a) => a.q === q.id),
          given = x.given?.[q.id],
          // From before the question was changed: said in words, as its field cannot
          // show it. It stays until staff give another answer or remove it.
          old = !!a && !fits(q, a);
        return (
          <div key={q.id}>
            <Field
              staff
              {...{ q, money, products }}
              value={
                given && !given.old
                  ? given.value
                  : was && fits(q, was)
                    ? was.value
                    : ""
              }
              set={(value) => give(q.id, { value })}
            />
            {old && kept(a)}
            {charge(a, old)}
          </div>
        );
      })}
      {gone.map((a) => (
        <div key={a.q}>
          {kept(a)}
          {charge(a)}
        </div>
      ))}
    </section>
  );
}

// What was answered, without prices: on the order, the packing slip and a crew's stops.
export function AnswerList({ list }) {
  const our = useWords();
  if (!list?.length) return null;
  return (
    <dl className="answers">
      {list.map((a) => (
        <div key={a.q}>
          <dt>{a.ask}</dt>
          <dd>
            {a.files?.length ? (
              <Pictures title={a.ask} ids={a.files} />
            ) : a.later ? (
              `The ${our.person} will send it later.`
            ) : (
              <b>{a.text}</b>
            )}
          </dd>
        </div>
      ))}
    </dl>
  );
}
