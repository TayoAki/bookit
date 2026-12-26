// The form of a new order and of one that is changed.
import * as I from "lucide-react";
import { codeNote, priceForm } from "./ops";
import Art from "./Art";
import { asBooked, clockText, isLate, lateFree, total } from "./lib";
import { everybody, findPeople, has } from "./find";
import { answerLines } from "./questions";
import { StaffAnswers, givenRows, staffAnswers } from "./Questions.jsx";
import { JobsNote } from "./Limit.jsx";
import { dayText } from "./limit";
import { useSign } from "./useWords";
import { lineWork } from "./lines";
import DateBoxes from "./DateBoxes";
import { OrderDelivery } from "./Operations";
import { Fields } from "./Fields";
import Pick from "./Pick";
import { agreedToTexts } from "./CustomerForm";

function ExtraLines({ rows, update }) {
  const sign = useSign(),
    add = (section) =>
      update([
        ...rows,
        { section, name: "", qty: 1, amount: 0, key: crypto.randomUUID() },
      ]);
  return (
    <>
      <div className="row">
        <button type="button" onClick={() => add(false)}>
          + Charge
        </button>
        <button type="button" onClick={() => add(true)}>
          + Section
        </button>
      </div>
      {rows.map((r, i) => {
        const change = (v) =>
          update(rows.map((l, j) => (i === j ? { ...l, ...v } : l)));
        return (
          <article className="part" key={i}>
            <div className="row between">
              <label className="grow">
                {r.section ? "Section title" : "Charge title"}
                <input
                  value={r.name}
                  required
                  onChange={(e) => change({ name: e.target.value })}
                />
              </label>
              <button
                type="button"
                aria-label={"Move line " + (i + 1) + " up"}
                disabled={!i}
                onClick={() => {
                  const a = [...rows];
                  a.splice(i - 1, 0, ...a.splice(i, 1));
                  update(a);
                }}
              >
                <I.ArrowUp />
              </button>
              <button
                type="button"
                aria-label={"Remove line " + (i + 1)}
                onClick={() => update(rows.filter((_, j) => i !== j))}
              >
                <I.Trash2 />
              </button>
            </div>
            {!r.section && (
              <div className="two">
                <label>
                  Charge quantity
                  <input
                    type="number"
                    inputMode="numeric"
                    required
                    min="1"
                    max="9999"
                    value={r.qty || ""}
                    onChange={(e) => change({ qty: +e.target.value })}
                  />
                </label>
                <label>
                  Unit amount ({sign})
                  <input
                    key={i + "-" + rows.length + "-" + (r.key || "")}
                    type="number"
                    inputMode="decimal"
                    required
                    min="0"
                    step=".01"
                    defaultValue={r.amount / 100}
                    onChange={(e) =>
                      change({ amount: Math.round(+e.target.value * 100) })
                    }
                  />
                </label>
              </div>
            )}
          </article>
        );
      })}
    </>
  );
}
export default function OrderForm(props) {
  const {
      d,
      s,
      our,
      money,
      sign,
      x,
      edit,
      patch,
      busy,
      send,
      form,
      submit,
      products,
      orders,
      today,
      who,
      detail,
      price,
    } = props,
    { add, addKit, alwaysBrought, kitText, room, priced, steps } = lineWork({
      d,
      money,
      today,
    });
  // Somebody in a list to choose from. Two with one name are told apart by the rest.
  const named = (p) => ({
    id: p.id,
    name: p.name,
    note: [p.email, p.phone].filter(Boolean).join(" · ") || "No email or phone",
  });
  // `terms` are the prices and rules it goes by: what the order was saved with, or today's.
  function line(p, terms = p) {
    const at = room(x, p),
      { qty, max, tight, late, free } = at;
    return (
      <div className="row between line" key={p.id}>
        <Art p={p} />
        <div className="grow">
          <b>{p.name}</b>
          <small className={qty > max ? "danger" : ""}>
            {priced(x, terms)}
            {alwaysBrought(p) && " · delivery only"}
            {!p.service &&
              " · " +
                (max ? max + " available" : "Not available then") +
                (late
                  ? ` · still out on #${late.id}, due back ` + dayText(late.end)
                  : tight
                    ? " · setup or cleaning time in the way"
                    : "") +
                (free ? " · free from " + clockText(free) : "")}
          </small>
        </div>
        {steps(x, p, edit, at)}
      </div>
    );
  }
  const saved = x.id && orders.find((o) => o.id === x.id),
    save = async (draft) => {
      const data = await send(
          { ...x, op: "order", draft, answers: givenRows(x) },
          draft
            ? "Draft saved"
            : saved?.status === "Reserved"
              ? "Order saved"
              : "Order reserved",
        ),
        now = data && draft && data.orders.find((o) => o.id === x.id);
      // The next step is on its page: send the quote, or send it again.
      if (now && (now.asked || now.quote)) detail(now);
    },
    // A draft that is changed stays a draft unless they say otherwise.
    drafting = saved?.status === "Draft",
    booked = saved && !drafting,
    // Gives its place away, so it is asked first. The server refuses it with money on it.
    undo = () =>
      window.confirm(
        `Make order #${saved.id} a draft again? Other ${our.bookings} can take its ${our.things} from then on. ${who(saved).name} is not told.`,
      ) && save(true);
  // In reach however long the form is, with what the order comes to so far.
  const foot = (now) => (
    <div className="formFoot orderFoot">
      {now && (
        <p>
          <small>Total</small> <b>{money(total(now))}</b>
        </p>
      )}
      {!(booked && (saved.paid > 0 || saved.held)) && (
        <button
          type="button"
          disabled={busy || !!x.pricing}
          onClick={(e) =>
            e.currentTarget.form.reportValidity() &&
            (booked ? undo() : save(!drafting))
          }
        >
          {drafting ? "Reserve order" : booked ? "Back to draft" : "Save draft"}
        </button>
      )}
      {submit(
        drafting
          ? "Save draft"
          : saved?.status === "Reserved"
            ? "Save order"
            : "Reserve order",
        x.pricing,
      )}
    </div>
  );
  return form(
    () => save(drafting),
    <>
      {saved && !x.code && codeNote(d, saved) && (
        <div className="payNote warnNote">
          <span>
            {drafting
              ? `The code ${saved.code} is taken off once you press Save draft at the bottom.`
              : saved.status === "Reserved"
                ? `The code ${saved.code} is taken off once you press Save order at the bottom.`
                : `The code ${saved.code} is taken off once you press Reserve order at the bottom. That confirms the order too.`}
          </span>
        </div>
      )}
      <Pick
        label={our.Person}
        hint="Type a name, phone or email"
        wrong={`Choose ${our.a("person")} from the list, or add a new one.`}
        find={(text) => everybody(d).filter(findPeople(text)).map(named)}
        chosen={
          x.c === -1
            ? { id: -1, name: `New ${our.person}` }
            : x.c
              ? named(who(x))
              : null
        }
        choose={(c, text) =>
          patch({
            c,
            // Whom nobody found is typed already.
            ...(c === -1 && text.trim()
              ? {
                  [text.includes("@")
                    ? "email"
                    : /^[\d\s()+./-]+$/.test(text)
                      ? "phone"
                      : "name"]: text.trim(),
                }
              : {}),
          })
        }
        extra={(text) => ({
          id: -1,
          name: `+ New ${our.person}`,
          note: text.trim(),
        })}
      />
      {x.c === -1 && (
        <div className="two">
          <label>
            Full name
            <input
              required
              value={x.name || ""}
              onChange={(e) => patch({ name: e.target.value })}
            />
          </label>
          <label>
            Email
            <input
              type="email"
              value={x.email || ""}
              onChange={(e) => patch({ email: e.target.value })}
            />
          </label>
          <label>
            Phone
            <input
              type="tel"
              value={x.phone || ""}
              onChange={(e) =>
                patch({
                  phone: e.target.value,
                  ...(!e.target.value.trim() && { texts: false }),
                })
              }
            />
          </label>
          {d.workspace.texts && x.phone?.trim() && (
            <label className="check agree">
              <input
                type="checkbox"
                checked={!!x.texts}
                onChange={(e) => patch({ texts: e.target.checked })}
              />
              {agreedToTexts}
            </label>
          )}
        </div>
      )}
      <Fields rows={x.fields || []} update={(fields) => patch({ fields })} />
      <DateBoxes r={x} set={edit} />
      <JobsNote {...{ d, x, patch }} o={saved} />
      <OrderDelivery {...{ x, edit, d }} person={x.c > 0 ? who(x) : null} />
      {(Object.values(s.times || {}).some(Boolean) ||
        products.some((p) => p.times) ||
        x.rush ||
        // Pieces that may be back without anybody having counted them.
        (x.start < lateFree(today) && orders.some((o) => isLate(o)))) && (
        <label className="check">
          <input
            type="checkbox"
            checked={!!x.rush}
            onChange={(e) => patch({ rush: e.target.checked })}
          />
          Allow less time between {our.bookings}
        </label>
      )}
      <input
        data-find
        placeholder={`Find ${our.things} or scan barcode`}
        aria-label={`Find ${our.things}`}
        value={x.find || ""}
        onChange={(e) => patch({ find: e.target.value })}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            const p = products.find(
              (v) => x.find && (v.barcode === x.find || v.sku === x.find),
            );
            if (p)
              edit({
                ...add(
                  x,
                  p,
                  (x.lines.find((l) => l.id === p.id)?.qty || 0) + 1,
                ),
                find: "",
              });
          }
        }}
      />
      {d.kits.length > 0 && (
        <div className="bundleRow" data-find>
          <input
            type="number"
            inputMode="numeric"
            aria-label="How many bundles"
            min="1"
            max="999"
            value={x.bundles ?? 1}
            onChange={(e) => patch({ bundles: e.target.value })}
          />
          <span>×</span>
          <select
            aria-label="Add bundle"
            value=""
            onChange={(e) => {
              let kit = d.kits.find((k) => k.id === +e.target.value);
              if (kit)
                edit({
                  ...addKit(x, kit, Math.max(1, Math.round(+(x.bundles ?? 1)))),
                  bundles: 1,
                });
            }}
          >
            <option value="">Add bundle</option>
            {d.kits.map((k) => (
              <option key={k.id} value={k.id}>
                {k.name} ({kitText(k)})
              </option>
            ))}
          </select>
        </div>
      )}
      <div className="two" data-find>
        <select
          aria-label="Product filter"
          value={x.filter || ""}
          onChange={(e) => patch({ filter: e.target.value })}
        >
          <option value="">All products</option>
          <option>On this order</option>
          <option>Services</option>
          <option>Everything but services</option>
        </select>
        <select
          aria-label="Collection filter"
          value={x.collection || ""}
          onChange={(e) => patch({ collection: e.target.value })}
        >
          <option value="">All collections</option>
          {d.groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.name}
            </option>
          ))}
        </select>
      </div>
      <div className="picker" data-find>
        {products
          .filter(
            (p) =>
              (!x.filter ||
                (x.filter === "On this order"
                  ? x.lines.some((l) => l.id === p.id)
                  : !!p.service === (x.filter === "Services"))) &&
              (!x.collection ||
                d.groups
                  .find((g) => g.id === +x.collection)
                  ?.ids.includes(p.id)),
          )
          .filter((p) =>
            has(x.find || "", p.name, p.category, p.barcode, p.sku),
          )
          .map((p) => line(p, asBooked(p, !x.today && saved)))}
      </div>
      <div className="two">
        <label>
          Coupon code
          <input
            value={x.code || ""}
            onChange={(e) => patch({ code: e.target.value.toUpperCase() })}
          />
        </label>
        <label>
          Discount ({x.fixedMode ? sign : "%"})
          <input
            key={String(x.fixedMode)}
            type="number"
            inputMode="decimal"
            min="0"
            max={x.fixedMode ? 100000 : 100}
            step=".01"
            defaultValue={((x.fixedMode ? x.fixed : x.pct) || 0) / 100}
            onChange={(e) =>
              patch({
                [x.fixedMode ? "fixed" : "pct"]: Math.round(
                  +e.target.value * 100,
                ),
              })
            }
          />
        </label>
      </div>
      <label className="check">
        <input
          type="checkbox"
          checked={!!x.fixedMode}
          onChange={(e) =>
            patch({ fixedMode: e.target.checked, fixed: 0, pct: 0 })
          }
        />
        Use fixed discount
      </label>
      <StaffAnswers {...{ s, x, saved, patch, money, products }} />
      <ExtraLines
        rows={x.extras || []}
        update={(extras) => patch({ extras })}
      />
      <details
        open={!!x.fee && x.feeName !== "Delivery"}
        hidden={!!x.delivery && (!x.fee || x.feeName === "Delivery")}
      >
        <summary>Add custom line</summary>
        <div className="two">
          <label>
            Line name
            <input
              value={x.feeName || ""}
              onChange={(e) => patch({ feeName: e.target.value })}
            />
          </label>
          <label>
            Amount ({sign})
            <input
              type="number"
              inputMode="decimal"
              min="0"
              step=".01"
              defaultValue={(x.fee || 0) / 100}
              onChange={(e) =>
                patch({ fee: Math.round(+e.target.value * 100) })
              }
            />
          </label>
        </div>
      </details>
      <label>
        Tags
        <input
          value={x.tags || ""}
          onChange={(e) => patch({ tags: e.target.value })}
        />
      </label>
      <label>
        Notes
        <textarea
          value={x.note || ""}
          onChange={(e) => patch({ note: e.target.value })}
        />
      </label>
      {(() => {
        const extras = [
          ...answerLines(staffAnswers(s, x, saved), x.lines),
          ...(x.extras || []),
        ];
        try {
          const { now, other } = priceForm(d, { ...x, extras }, saved);
          return (
            <>
              {other && (
                <div className="payNote warnNote">
                  <span>
                    {x.today
                      ? "These are today’s prices and tax. With the ones it was saved with, this order comes to "
                      : "This order keeps the prices and tax it was saved with. With today’s it comes to "}
                    {money(total(other))}
                    {other.deposit !== now.deposit &&
                      (other.deposit
                        ? " with a security deposit of " + money(other.deposit)
                        : " without a security deposit")}
                    .
                  </span>
                  <button
                    type="button"
                    onClick={() => patch({ today: !x.today })}
                  >
                    {x.today ? "Keep the saved prices" : "Use today’s prices"}
                  </button>
                </div>
              )}
              {price(now)}
              {foot(now)}
            </>
          );
        } catch (e) {
          return (
            <>
              <p className="danger">{e.message}</p>
              {foot()}
            </>
          );
        }
      })()}
    </>,
  );
}
