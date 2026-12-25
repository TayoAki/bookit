// The form of an item.
import { Plans, Variants } from "./Plans";
import { ItemPhotos } from "./Photos.jsx";
import { byHour, comesBack, fullTime, period, unitText } from "./lib";
import { ItemTimes } from "./Operations";
import ItemType, { KeptStock } from "./ItemType";
import { ListFields } from "./Sections.jsx";
import Stock from "./Stock";

export default function ItemForm(props) {
  const {
    d,
    s,
    our,
    money,
    sign,
    x,
    patch,
    send,
    form,
    submit,
    products,
    orders,
    who,
    prod,
    detail,
    item,
    remove,
  } = props;
  return form(
    (f) =>
      send(
        {
          ...x,
          ...f,
          visible: !!f.visible,
          weight: Math.round(+f.weight * 1000),
          exempt: !f.taxable,
          noDiscount: !f.eligible,
          rate: Math.round(f.rate * 100),
          deposit: Math.round(+f.deposit * 100),
          replace: Math.round(+(f.replace || 0) * 100),
          op: "product",
        },
        "Inventory saved",
      ),
    <>
      <div className="parts boxes">
        <div>
          <section className="formPart">
            <h3>The {our.thing}</h3>
            <label>
              Item name
              <input
                key={x.id}
                name="name"
                data-focus
                defaultValue={x.name}
                required
              />
            </label>
            <ListFields key={"l" + x.id} {...{ x, s, products }} />
            <label>
              Store description
              <textarea name="description" defaultValue={x.description} />
            </label>
            <ItemPhotos
              key={"p" + (x.id || 0)}
              {...{ x, patch }}
              workspace={d.workspace.space}
              may={["Owner", "Manager"].includes(d.workspace.kind)}
            />
          </section>
          <section className="formPart">
            <h3>Price</h3>
            <div className="two wide">
              <ItemType {...{ x, patch }} />
              <label>
                Pricing method
                <select
                  value={x.template ? "Template" : x.basis || "Daily"}
                  onChange={(e) =>
                    patch(
                      e.target.value === "Template"
                        ? { template: d.templates[0].id, basis: "Tiered" }
                        : {
                            template: null,
                            basis: e.target.value,
                            plan: x.template ? null : x.plan,
                          },
                    )
                  }
                >
                  {!!d.templates?.length && <option>Template</option>}
                  {["Daily", "Hourly", "Weekly", "Fixed", "Free", "Tiered"].map(
                    (n) => (
                      <option key={n}>{n}</option>
                    ),
                  )}
                </select>
              </label>
            </div>
            {byHour(x) && (
              <small>
                Charged by the hour, so your store asks {our.people} for a start
                and an end time.
              </small>
            )}
            {x.keep && <KeptStock {...{ x, patch }} />}
            <div className="two wide">
              <label>
                {`${x.template ? "Base" : x.basis || "Daily"} rate (${sign})`}
                <input
                  type="number"
                  inputMode="decimal"
                  min="0"
                  step=".01"
                  name="rate"
                  disabled={!x.template && ["Free", "Tiered"].includes(x.basis)}
                  required
                  value={x.priceText ?? (x.rate || 0) / 100}
                  onChange={(e) =>
                    patch({
                      priceText: e.target.value,
                      rate: Math.round(+e.target.value * 100),
                    })
                  }
                />
              </label>
              <label>
                Priced per (optional)
                <input
                  name="unit"
                  maxLength={20}
                  placeholder="foot, person, set…"
                  list="units"
                  value={x.unit || ""}
                  onChange={(e) => patch({ unit: e.target.value })}
                />
                <datalist id="units">
                  {["foot", "yard", "person", "set", "pair", "hour"].map(
                    (u) => (
                      <option key={u} value={u} />
                    ),
                  )}
                </datalist>
              </label>
            </div>
            <p>
              {/* What customers read, so the owner sees what the choices above do. */}
              {our.People} see{" "}
              <b>
                {money(x.rate || 0)}
                {period({ ...x, unit: x.unit?.trim() })}
              </b>
            </p>
            {x.template ? (
              <label>
                Pricing template
                <select
                  aria-label="Pricing template"
                  value={x.template}
                  onChange={(e) => patch({ template: e.target.value })}
                >
                  {d.templates.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
                <small>Change the shared tiers and rules in Settings.</small>
              </label>
            ) : (
              <Plans {...{ x, patch, products, money }} />
            )}
            {!!d.rulesets?.length && (
              <label>
                Pricing ruleset
                <select
                  aria-label="Pricing ruleset"
                  value={x.ruleset || ""}
                  onChange={(e) => {
                    const r = d.rulesets.find((v) => v.id === e.target.value);
                    const tiers = x.plan?.tiers
                      ? { tiers: x.plan.tiers, extra: x.plan.extra }
                      : {};
                    patch({
                      ruleset: r?.id || null,
                      plan: { ...tiers, ...r?.plan },
                    });
                  }}
                >
                  <option value="">Product rules</option>
                  {d.rulesets.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
                <small>
                  Shared rules replace product adjustments. Tiers remain
                  unchanged.
                </small>
              </label>
            )}
          </section>
          <section className="formPart">
            <h3>Stock and time</h3>
            {x.service ? (
              <p>{x.keep ? "Made to order" : "Service"} · Not tracked</p>
            ) : (
              <label>
                {x.unit?.trim()
                  ? "Stock (" + unitText(2, x.unit.trim()) + ")"
                  : "Stock"}
                <input
                  type="number"
                  inputMode="numeric"
                  min="0"
                  required
                  name="stock"
                  defaultValue={x.stock}
                />
              </label>
            )}
            {x.id && !x.service && <Stock {...{ x, patch, money }} />}
            {(!x.service || x.keep) && (
              <ItemTimes key={"t" + x.id} {...{ x, patch, s }} />
            )}
            <Variants key={x.id || 0} {...{ x, patch, products }} open={item} />
          </section>
        </div>
        <div>
          <section className="formPart">
            <h3>In your store</h3>
            <label className="check">
              <input
                type="checkbox"
                name="visible"
                checked={!!x.visible}
                onChange={(e) => patch({ visible: e.target.checked })}
              />
              Show in storefront
            </label>
            {/* A store that delivers everything or nothing has no use for it, but whoever wants to
              switch delivery off has to take it off first. */}
            {((s.delivery && !s.deliveryOnly) ||
              x.deliveryOnly ||
              prod(x.id)?.deliveryOnly) && (
              <label className="check">
                <input
                  type="checkbox"
                  checked={!!x.deliveryOnly}
                  onChange={(e) => patch({ deliveryOnly: e.target.checked })}
                />
                <span>
                  Delivery only
                  <small>
                    {our.People} cannot pick it up themselves.{" "}
                    {our.A("booking")} with it is always delivered.
                  </small>
                </span>
              </label>
            )}
            <label>
              What the {our.person} should have ready
              <textarea
                name="prep"
                maxLength={500}
                placeholder="A flat, clear space of 15 by 15 feet and a power outlet within 50 feet"
                defaultValue={x.prep}
              />
              <small>
                Relay emails this a few days before the event, with the rest of
                the booking.
              </small>
            </label>
            <details>
              <summary>Cross-sell</summary>
              <p>
                {s.crossSell
                  ? "Recommendations appear in the cart for listed items."
                  : "Enable cross-selling in storefront settings to show recommendations."}
              </p>
              {[
                ["related", products.filter((p) => p.id !== x.id)],
                ["relatedKits", d.kits],
              ].map(([key, list]) => (
                <div key={key}>
                  <b>{key === "related" ? "Products" : "Bundles"}</b>
                  {list.map((p) => (
                    <label key={p.id} className="check">
                      <input
                        type="checkbox"
                        checked={!!x[key]?.includes(p.id)}
                        onChange={(e) =>
                          patch({
                            [key]: e.target.checked
                              ? [...(x[key] || []), p.id]
                              : x[key].filter((i) => i !== p.id),
                          })
                        }
                      />
                      {p.name}
                    </label>
                  ))}
                </div>
              ))}
            </details>
          </section>
          <section className="formPart">
            <h3>Deposit and records</h3>
            <label>
              Deposit per unit ({sign})
              <input
                type="number"
                inputMode="decimal"
                name="deposit"
                min="0"
                step=".01"
                defaultValue={(x.deposit || 0) / 100}
              />
            </label>
            {!x.service && !x.keep && (
              <label>
                Charge if one is lost or broken ({sign})
                <input
                  type="number"
                  inputMode="decimal"
                  name="replace"
                  min="0"
                  step=".01"
                  defaultValue={(x.replace || 0) / 100}
                />
                <small>
                  Filled in for you when an order comes back short. {our.People}{" "}
                  do not see it before that.
                </small>
              </label>
            )}
            <details>
              <summary>Product settings</summary>
              <label>
                Barcode
                <input name="barcode" defaultValue={x.barcode} />
              </label>
              <div className="two">
                <label>
                  SKU
                  <input name="sku" defaultValue={x.sku} />
                </label>
                <label>
                  Weight (kg)
                  <input
                    type="number"
                    inputMode="decimal"
                    name="weight"
                    min="0"
                    step=".001"
                    defaultValue={(x.weight || 0) / 1000}
                  />
                </label>
              </div>
              <label className="check">
                <input
                  type="checkbox"
                  name="taxable"
                  defaultChecked={!x.exempt}
                />
                Taxable
              </label>
              <label className="check">
                <input
                  type="checkbox"
                  name="eligible"
                  defaultChecked={!x.noDiscount}
                />
                Eligible for discounts
              </label>
              <label>
                Internal notes
                <textarea name="internal" defaultValue={x.internal} />
              </label>
            </details>
          </section>
          {x.id && (
            <details className="formPart">
              <summary>Pickup and return history</summary>
              {(() => {
                const history = orders
                  .flatMap((o) => {
                    const line = o.lines.find((l) => l.id === x.id);
                    if (!line) return [];
                    const events =
                      o.handoffs ||
                      (["Out", "Returned", "Archived"].includes(o.status)
                        ? [{ status: o.status === "Out" ? "Out" : "Returned" }]
                        : []);
                    return events
                      .filter((e) => comesBack(line) || e.status === "Out")
                      .map((e) => ({
                        ...e,
                        o,
                        qty:
                          line.qty -
                          ((e.status === "Returned" &&
                            o.missing?.find((l) => l.id === x.id)?.qty) ||
                            0),
                      }));
                  })
                  .sort((a, b) => (b.at || "").localeCompare(a.at || ""));
                return history.length ? (
                  history.map(({ o, at, status, qty }, i) => (
                    <button
                      className="result"
                      type="button"
                      key={i}
                      onClick={() => detail(o)}
                    >
                      #{o.id} · {who(o).name} ·{" "}
                      {status === "Out" ? "Picked up" : "Returned"} × {qty}
                      <small>{at ? fullTime(at) : "Time unavailable"}</small>
                    </button>
                  ))
                ) : (
                  <p>No pickups or returns yet.</p>
                );
              })()}
            </details>
          )}
        </div>
      </div>
      <div className="formFoot">
        {submit("Save item", false, "product")}
        {remove("product")}
      </div>
    </>,
  );
}
