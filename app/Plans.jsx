import { useState } from "react";
import { LayoutTemplate, SlidersHorizontal } from "lucide-react";
import { cleanPlan, charge, assignTemplate, endless } from "./pricing";
import { byHour, date } from "./lib";
import Part from "./Part.jsx";
import { useNewer } from "./Unsaved";
import { useSign, useWords } from "./useWords";
const weekdays = "Sun Mon Tue Wed Thu Fri Sat".split(" ");
function Week({ value = [], change }) {
  return (
    <div className="week">
      {weekdays.map((n, i) => (
        <label key={n}>
          {n}
          <input
            type="checkbox"
            checked={value.includes(i)}
            onChange={(e) =>
              change(
                e.target.checked ? [...value, i] : value.filter((j) => i !== j),
              )
            }
          />
        </label>
      ))}
    </div>
  );
}
const first = { count: 1, unit: "Days", amount: 0 },
  // "1 week", "3 days".
  spanName = (t) =>
    (t.count || 1) +
    " " +
    t.unit.toLowerCase().slice(0, t.count > 1 ? undefined : -1);
function Tier({ v, set, extra, relative, base, money }) {
  const sign = useSign();
  return (
    <>
      <div className="two">
        <label>
          {extra ? "For each extra" : "Duration"}
          <input
            required
            type="number"
            inputMode="numeric"
            min="1"
            value={v.count || ""}
            onChange={(e) => set({ count: +e.target.value })}
          />
        </label>
        <label>
          Unit
          <select
            value={v.unit}
            onChange={(e) => set({ unit: e.target.value })}
          >
            {["Hours", "Days", "Weeks"].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
      </div>
      <label>
        {relative
          ? extra
            ? "It adds, as a multiplier"
            : "Multiply base price by"
          : extra
            ? `It adds (${sign})`
            : `Tier price (${sign})`}
        <input
          type="number"
          inputMode="decimal"
          min=".01"
          step=".01"
          required
          value={
            v.text ?? (v.amount ? v.amount / (relative ? 10000 : 100) : "")
          }
          onChange={(e) =>
            set({
              text: e.target.value,
              amount: Math.round(+e.target.value * (relative ? 10000 : 100)),
            })
          }
        />
      </label>
      {relative && (
        <p>Resulting price · {money(Math.round((v.amount * base) / 10000))}</p>
      )}
    </>
  );
}
export function Plans({ x, patch, products, money, relative = false }) {
  const our = useWords(),
    p = x.plan || {},
    update = (v) => patch({ plan: { ...p, ...v } }),
    // What it costs to keep it longer than the last tier.
    longer = (v) => update({ extra: { ...first, ...p.extra, ...v } }),
    tiers = p.tiers || [first],
    rules = p.rules || [];
  const [from, setFrom] = useState(date()),
    [until, setUntil] = useState(date(1)),
    [hours, setHours] = useState(false),
    [a, setA] = useState("09:00"),
    [b, setB] = useState("17:00");
  const options = products.filter((v) => v.plan && v.id !== x.id),
    timed = hours || byHour(x),
    order = { start: from, end: until, timed, fromTime: a, toTime: b };
  return (
    <>
      {options.length > 0 && (
        <label>
          Copy pricing from
          <select
            value=""
            onChange={(e) => {
              const v = options.find((i) => i.id === +e.target.value);
              if (v)
                patch({
                  basis: v.basis,
                  rate: v.rate,
                  priceText: String(v.rate / 100),
                  plan: v.plan,
                });
            }}
          >
            <option value="">Choose a product</option>
            {options.map((v) => (
              <option key={v.id} value={v.id}>
                {v.name}
              </option>
            ))}
          </select>
        </label>
      )}
      {x.basis === "Tiered" && (
        <article className="fields">
          <h3>Pricing structure</h3>
          {tiers.map((v, i) => {
            const set = (delta) =>
              update({
                tiers: tiers.map((t, j) => (i === j ? { ...t, ...delta } : t)),
              });
            return (
              <section key={i}>
                <label>
                  Tier label
                  <input
                    value={v.label || ""}
                    placeholder="First day"
                    onChange={(e) => set({ label: e.target.value })}
                  />
                </label>
                <Tier
                  relative={relative}
                  base={x.rate}
                  money={money}
                  v={v}
                  set={set}
                />
                {tiers.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      update({ tiers: tiers.filter((_, j) => i !== j) })
                    }
                  >
                    Remove tier
                  </button>
                )}
              </section>
            );
          })}
          <button
            type="button"
            onClick={() =>
              update({
                tiers: [
                  ...tiers,
                  {
                    ...first,
                    unit: tiers.at(-1).unit,
                    count: tiers.at(-1).count + 1,
                  },
                ],
              })
            }
          >
            Add price tier
          </button>
          <h3>Longer than {spanName(tiers.at(-1))}</h3>
          {x.id && endless(x) && (
            <p role="alert">
              {our.A("booking")} longer than {spanName(tiers.at(-1))} costs
              nothing more now. Say what it costs, or tick that this is right.
            </p>
          )}
          <label className="check">
            <input
              type="checkbox"
              checked={!!p.extra?.free}
              onChange={(e) =>
                longer({ free: e.target.checked, amount: 0, text: "" })
              }
            />
            It costs nothing more
          </label>
          {!p.extra?.free && (
            <Tier
              relative={relative}
              base={x.rate}
              money={money}
              extra
              v={p.extra || first}
              set={longer}
            />
          )}
        </article>
      )}
      <details hidden={!!x.ruleset}>
        <summary>Advanced pricing rules</summary>
        <p>
          Adjust billable time without changing availability. Leave unused
          cutoffs blank.
        </p>
        <div className="two">
          {Object.entries({
            pickupFull: "Full day if picked up before",
            pickupFree: "Free pickup day after",
            returnFull: "Full day if returned after",
            returnFree: "Free return day before",
          }).map(([key, name]) => (
            <label key={key}>
              {name}
              <input
                type="time"
                value={p[key] || ""}
                onChange={(e) => update({ [key]: e.target.value })}
              />
            </label>
          ))}
        </div>
        <b>Do not charge on</b>
        <Week value={p.skip} change={(skip) => update({ skip })} />
        {rules.map((v, i) => {
          const set = (delta) =>
            update({
              rules: rules.map((r, j) => (i === j ? { ...r, ...delta } : r)),
            });
          return (
            <article key={i}>
              <label>
                Rule name
                <input
                  value={v.name || ""}
                  onChange={(e) => set({ name: e.target.value })}
                />
              </label>
              {v.weekly ? (
                <Week value={v.days} change={(days) => set({ days })} />
              ) : (
                <div className="two">
                  {["start", "end"].map((k) => (
                    <label key={k}>
                      Rule {k}
                      <input
                        type="date"
                        required
                        value={v[k]}
                        onChange={(e) => set({ [k]: e.target.value })}
                      />
                    </label>
                  ))}
                  {["fromTime", "toTime"].map((k) => (
                    <label key={k}>
                      {k === "fromTime" ? "Start time" : "End time"}
                      <input
                        type="time"
                        value={v[k] || ""}
                        onChange={(e) => set({ [k]: e.target.value })}
                      />
                    </label>
                  ))}
                </div>
              )}
              <div className="two">
                <label>
                  Apply when
                  <select
                    value={v.mode}
                    onChange={(e) => set({ mode: e.target.value })}
                  >
                    <option value="Overlap">Prorate overlap</option>
                    {!v.weekly && (
                      <option value="Within">Rule fits within order</option>
                    )}
                    <option value="Spans">Rule covers order</option>
                  </select>
                </label>
                <label>
                  Adjustment (%)
                  <input
                    type="number"
                    step=".01"
                    min="-100"
                    max="1000"
                    value={v.pct}
                    onChange={(e) => set({ pct: e.target.value })}
                  />
                </label>
                <label>
                  Longer than (hours)
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    value={v.lower || ""}
                    onChange={(e) => set({ lower: e.target.value })}
                  />
                </label>
                <label>
                  Shorter than (hours)
                  <input
                    type="number"
                    inputMode="numeric"
                    min="0"
                    value={v.upper || ""}
                    onChange={(e) => set({ upper: e.target.value })}
                  />
                </label>
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  checked={!!v.compound}
                  onChange={(e) => set({ compound: e.target.checked })}
                />
                Compound adjustment
              </label>
              <button
                type="button"
                onClick={() =>
                  update({ rules: rules.filter((_, j) => i !== j) })
                }
              >
                Remove rule
              </button>
            </article>
          );
        })}
        <div className="row">
          {["Date range", "Weekday rule"].map((n, i) => (
            <button
              key={n}
              type="button"
              onClick={() =>
                update({
                  rules: [
                    ...rules,
                    {
                      weekly: !!i,
                      start: date(),
                      end: date(),
                      mode: "Overlap",
                      pct: 0,
                    },
                  ],
                })
              }
            >
              {n}
            </button>
          ))}
        </div>
      </details>
      <details>
        <summary>Preview pricing</summary>
        <div className="two">
          <label>
            Preview pickup
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
            />
          </label>
          <label>
            Preview return
            <input
              type="date"
              value={until}
              onChange={(e) => setUntil(e.target.value)}
            />
          </label>
        </div>
        <label className="check">
          <input
            type="checkbox"
            checked={timed}
            disabled={byHour(x)}
            onChange={(e) => setHours(e.target.checked)}
          />
          Include times
        </label>
        {timed && (
          <div className="two">
            <input
              aria-label="Preview start time"
              type="time"
              value={a}
              onChange={(e) => setA(e.target.value)}
            />
            <input
              aria-label="Preview end time"
              type="time"
              value={b}
              onChange={(e) => setB(e.target.value)}
            />
          </div>
        )}
        <h3>
          {(() => {
            try {
              return (
                "Unit price · " +
                money(
                  charge(
                    {
                      ...x,
                      qty: 1,
                      rate: x.basis === "Free" ? 0 : x.rate || 0,
                      plan: relative
                        ? (() => {
                            const v = { template: "preview", rate: x.rate };
                            assignTemplate(v, [
                              { id: "preview", plan: cleanPlan(p, "Tiered") },
                            ]);
                            return v.plan;
                          })()
                        : cleanPlan(p, x.basis),
                    },
                    order,
                  ),
                )
              );
            } catch (e) {
              return e.message;
            }
          })()}
        </h3>
      </details>
    </>
  );
}
export function Variants({ x, patch, products, open }) {
  const sign = useSign();
  const [axes, set] = useState([{ name: "Size", values: "" }]),
    [error, warn] = useState("");
  const rows = x.variants || [];
  function build() {
    let values = [""];
    for (const a of axes) {
      const tokens = [
        ...new Set(
          a.values
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean),
        ),
      ];
      if (
        !a.name.trim() ||
        !tokens.length ||
        tokens.length * values.length > 60
      )
        return warn(
          "Enter a label and values for each option. Maximum 60 combinations.",
        );
      values = values.flatMap((v) =>
        tokens.map((t) =>
          [v, a.name.trim() + ": " + t].filter(Boolean).join(" / "),
        ),
      );
    }
    warn("");
    patch({
      variants: values.map(
        (label) =>
          rows.find((r) => r.label === label) || {
            label,
            stock: 1,
            sku: "",
            barcode: "",
          },
      ),
    });
  }
  if (x.service) return null;
  const siblings = products.filter(
    (p) => p.family && p.family === x.family && p.id !== x.id,
  );
  return (
    <details>
      <summary>Variations</summary>
      {x.family && (
        <>
          <p>{x.familyName}</p>
          <label>
            Variation label
            <input
              required
              value={x.option}
              onChange={(e) => patch({ option: e.target.value })}
            />
          </label>
          {siblings.map((p) => (
            <button
              key={p.id}
              className="result"
              type="button"
              onClick={() => open(p)}
            >
              {p.option} · {p.stock} in stock
            </button>
          ))}
        </>
      )}
      <p>
        {x.id
          ? "Add options as separate stock records. Existing bookings stay on the original item."
          : "Each combination gets its own stock, SKU and barcode. The price and visibility start from this item."}
      </p>
      {x.id && !x.family && (
        <label>
          Current option
          <input
            value={x.currentOption || ""}
            placeholder="Size: Small"
            onChange={(e) => patch({ currentOption: e.target.value })}
          />
        </label>
      )}
      {axes.map((a, i) => (
        <div key={i} className="two">
          {["name", "values"].map((k) => (
            <label key={k}>
              {k === "name" ? "Option name" : "Comma-separated values"}
              <input
                placeholder={k === "name" ? "Color" : "Red, Blue"}
                value={a[k]}
                onChange={(e) =>
                  set(
                    axes.map((v, j) =>
                      i === j ? { ...v, [k]: e.target.value } : v,
                    ),
                  )
                }
              />
            </label>
          ))}
        </div>
      ))}
      <div className="row">
        <button
          type="button"
          disabled={axes.length >= 3}
          onClick={() => set([...axes, { name: "", values: "" }])}
        >
          Add option
        </button>
        {axes.length > 1 && (
          <button type="button" onClick={() => set(axes.slice(0, -1))}>
            Remove option
          </button>
        )}
        <button type="button" onClick={build}>
          Generate variations
        </button>
      </div>
      {error && <p role="alert">{error}</p>}
      {rows.map((r, i) => (
        <article key={r.label}>
          <b>{r.label}</b>
          <div className="two">
            {["stock", "sku", "barcode", "price"].map((k, j) => (
              <label key={k}>
                {
                  [
                    "Units",
                    "Variation SKU",
                    "Variation barcode",
                    `Override rate (${sign})`,
                  ][j]
                }
                <input
                  type={j === 0 || j === 3 ? "number" : "text"}
                  inputMode={["numeric", null, null, "decimal"][j]}
                  min={j === 0 ? 1 : 0}
                  step={j === 3 ? ".01" : "1"}
                  required={j === 0}
                  value={r[k] ?? ""}
                  disabled={
                    j === 3 &&
                    !x.template &&
                    ["Tiered", "Free"].includes(x.basis)
                  }
                  onChange={(e) =>
                    patch({
                      variants: rows.map((v, n) =>
                        n === i ? { ...v, [k]: e.target.value } : v,
                      ),
                    })
                  }
                />
              </label>
            ))}
          </div>
          <button
            type="button"
            onClick={() => patch({ variants: rows.filter((_, j) => i !== j) })}
          >
            Remove variation
          </button>
        </article>
      ))}
    </details>
  );
}
export function Templates({ d, money }) {
  const sign = useSign();
  const load = () => d.templates || [],
    [items, save] = useState(load);
  useNewer(d.templates, items, load, save);
  return (
    <Part
      icon={LayoutTemplate}
      title="Pricing templates"
      now={
        items.length
          ? items.length + (items.length === 1 ? " template" : " templates")
          : "None yet"
      }
    >
      <p>
        Use multipliers of each product’s base rate. Saving a template updates
        linked products for new bookings. Existing order prices stay unchanged.
      </p>
      <input type="hidden" name="templates" value={JSON.stringify(items)} />
      {items.map((t, i) => {
        const patch = (delta) =>
          save(items.map((v, j) => (j === i ? { ...v, ...delta } : v)));
        const used = d.products.filter((p) => p.template === t.id);
        return (
          <article key={t.id}>
            <label>
              Template name
              <input
                value={t.name}
                required
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <p>
              {used.length
                ? used.map((p) => p.name).join(", ")
                : "No linked products"}
            </p>
            <label>
              Example base price ({sign})
              <input
                type="number"
                inputMode="decimal"
                min=".01"
                step=".01"
                value={t.sample ?? 100}
                onChange={(e) => patch({ sample: e.target.value })}
              />
            </label>
            <Plans
              x={{
                ...t,
                basis: "Tiered",
                rate: Math.round(100 * (t.sample ?? 100)),
              }}
              patch={patch}
              products={[]}
              money={money}
              relative
            />
            <button
              type="button"
              disabled={!!used.length}
              onClick={() => save(items.filter((v) => v !== t))}
            >
              Delete template
            </button>
          </article>
        );
      })}
      <button
        type="button"
        onClick={() =>
          save([
            ...items,
            {
              id: crypto.randomUUID(),
              name: "",
              plan: {
                tiers: [
                  { count: 1, unit: "Days", amount: 10000, label: "1 day" },
                ],
              },
            },
          ])
        }
      >
        New pricing template
      </button>
    </Part>
  );
}
export function RuleLibrary({ d, money }) {
  const load = () => d.rulesets || [],
    [items, save] = useState(load);
  useNewer(d.rulesets, items, load, save);
  return (
    <Part
      icon={SlidersHorizontal}
      title="Shared pricing rulesets"
      now={
        items.length
          ? items.length + (items.length === 1 ? " ruleset" : " rulesets")
          : "None yet"
      }
    >
      <p>
        Link a ruleset to multiple products. You can preview adjustments against
        a $100 daily rate.
      </p>
      <input type="hidden" name="rulesets" value={JSON.stringify(items)} />
      {items.map((t, i) => {
        const patch = (delta) =>
          save(items.map((v, j) => (j === i ? { ...v, ...delta } : v)));
        const used = d.products.filter((p) => p.ruleset === t.id);
        return (
          <article key={t.id}>
            <label>
              Ruleset name
              <input
                value={t.name}
                required
                onChange={(e) => patch({ name: e.target.value })}
              />
            </label>
            <p>
              {used.length
                ? used.map((p) => p.name).join(", ")
                : "No linked products"}
            </p>
            <Plans
              x={{ ...t, basis: "Daily", rate: 10000 }}
              patch={patch}
              products={[]}
              money={money}
            />
            <button
              type="button"
              disabled={!!used.length}
              onClick={() => save(items.filter((v) => v !== t))}
            >
              Delete ruleset
            </button>
          </article>
        );
      })}
      <button
        type="button"
        onClick={() =>
          save([...items, { id: crypto.randomUUID(), name: "", plan: {} }])
        }
      >
        New pricing ruleset
      </button>
    </Part>
  );
}
