// Reports, "Sales tax": what was taxed, what was not, and the tax, by place or month. The
// figures come from taxReport() in figures.js; the screen and both files show the same cents.
import { useMemo, useState } from "react";
import * as I from "lucide-react";
import { taxReport } from "./figures";
import { CardHead } from "./parts";
import { useWords } from "./useWords";
const month = (v) =>
  new Date(v + "-15T12:00:00").toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
  });
const inside = "Sales tax inside money kept from canceled bookings";
const Lines = ({ rows, after }) => (
  <>
    <dl>
      {rows.filter(Boolean).map(([name, value, look]) => (
        <div key={name} className={look}>
          <dt>{name}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
    {after}
  </>
);
export default function SalesTax({
  d,
  money,
  table,
  download,
  controls,
  title,
  from,
  to,
  wrong,
}) {
  const our = useWords(),
    [basis, count] = useState("Rental date"),
    [group, sort] = useState("Postal code"),
    paid = basis === "Payment date",
    r = useMemo(
      () => taxReport(d, { from, to, basis, group }),
      [d, from, to, basis, group],
    ),
    { lines, outside } = r,
    kept = outside.missing + outside.deposits + outside.canceled,
    name = (g) => (group === "Month" ? month(g.name) : g.name),
    all = [...r.groups.map((g) => ({ ...g, name: name(g) })), r.all],
    // Tax collected by payment date is the only tax there is.
    figures = paid
      ? ["taxable", "untaxed", "tax"]
      : ["taxable", "untaxed", "tax", "collected"],
    columns = [
      group,
      "Bookings",
      "Taxable",
      "Without tax",
      ...(paid ? ["Tax collected"] : ["Tax charged", "Tax collected so far"]),
    ],
    file = (what) =>
      [what, from && "from " + from, to && "to " + to]
        .filter(Boolean)
        .join(" ");
  const report = () =>
    download(
      file("Sales tax"),
      [...columns, "Outside sales tax"],
      [
        ...all.map((g) => [
          g.name,
          g.bookings,
          ...figures.map((k) => g[k] / 100),
          g === r.all ? kept / 100 : "",
        ]),
        ...[
          ["Missing or damaged items", outside.missing],
          ["Deposits kept", outside.deposits],
          ["Kept from canceled bookings", outside.canceled],
          [inside, outside.canceledTax],
        ].map(([what, cents]) => [
          what,
          "",
          ...figures.map(() => ""),
          cents / 100,
        ]),
      ],
    );
  const names = new Map(d.people.map((p) => [p.id, p.name])),
    cash = (cents) => cents / 100;
  const payments = () =>
    download(
      file("Sales tax payments"),
      [
        "Payment date",
        "Booking",
        our.Person,
        "Method",
        "Postal code",
        "Area",
        "Tax rate (%)",
        "Taxable",
        "Without tax",
        "Tax",
        "Outside sales tax",
        inside,
        "Amount",
      ],
      r.rows.map((v) => [
        v.date,
        v.o.id,
        names.get(v.o.c),
        v.method,
        v.place,
        v.area,
        v.o.tax,
        cash(v.taxable),
        cash(v.untaxed),
        cash(v.tax),
        cash(v.outside),
        cash(v.canceledTax),
        cash(v.amount),
      ]),
    );
  const bookings = () =>
    download(
      file("Sales tax bookings"),
      [
        "Booking",
        our.Person,
        `${our.Booking} date`,
        "Status",
        "Postal code",
        "Area",
        "Tax rate (%)",
        "Taxable",
        "Without tax",
        "Delivery",
        "Tax charged",
        "Tax collected",
        "Outside sales tax",
        inside,
        "Total",
        "Paid",
      ],
      r.rows.map((v) => [
        v.o.id,
        names.get(v.o.c),
        v.date,
        v.o.status,
        v.place,
        v.area,
        v.o.tax,
        cash(v.taxable),
        cash(v.untaxed),
        cash(v.delivery),
        cash(v.tax),
        cash(v.collected),
        cash(v.outside),
        cash(v.canceledTax),
        cash(v.total),
        cash(v.paid),
      ]),
    );
  return (
    <article className="listing">
      <CardHead
        title={title}
        action={
          <span className="pills">
            <button className="small" onClick={report} disabled={!!wrong}>
              Export report <I.ArrowDown />
            </button>
            <button
              className="small"
              onClick={paid ? payments : bookings}
              disabled={!!wrong}
            >
              {paid ? "Export payments" : "Export bookings"} <I.ArrowDown />
            </button>
          </span>
        }
      />
      <div className="reportFields">
        {controls}
        <label className="box">
          Count by
          <select value={basis} onChange={(e) => count(e.target.value)}>
            <option value="Rental date">{our.Booking} date</option>
            <option>Payment date</option>
          </select>
        </label>
        <label className="box">
          Group by
          <select value={group} onChange={(e) => sort(e.target.value)}>
            <option>Postal code</option>
            <option>Delivery area</option>
            <option>Month</option>
          </select>
        </label>
      </div>
      {wrong || (
        <>
          <div className="taxReport">
            <p>
              {paid
                ? "Money that came in or went back in this period and the tax inside it. A part payment counts for its share."
                : "Every booking that starts in this period and the tax it was charged."}
            </p>
            {!r.rows.length ? (
              <p className="none">
                {paid
                  ? "No payments in this period."
                  : "No bookings in this period."}
              </p>
            ) : (
              <>
                <div className="taxBlocks">
                  <div className="sum">
                    {paid ? (
                      <Lines
                        rows={[
                          ["Taxable sales paid", money(lines.taxable)],
                          ["Sales without tax paid", money(lines.untaxed)],
                          ["Tax collected", money(lines.tax), "owed"],
                          [
                            "Refunds, included above",
                            // Not "-$0".
                            money(-lines.refunds || 0),
                          ],
                          !!lines.moved && [
                            "Canceled bookings, included above",
                            money(lines.moved),
                          ],
                        ]}
                        after={
                          !!lines.moved && (
                            <small>
                              Money you kept from a booking that was canceled in
                              this period is no sale any more. It left the sales
                              and the tax above, and stands under “Kept from
                              canceled bookings”. That can make a line negative.
                            </small>
                          )
                        }
                      />
                    ) : (
                      <>
                        <Lines
                          rows={[["Taxable sales", money(lines.taxable)]]}
                        />
                        {lines.untaxed ? (
                          <details>
                            <summary>
                              <span>Sales without tax</span>
                              <span>{money(lines.untaxed)}</span>
                            </summary>
                            <Lines
                              rows={[
                                [
                                  "Items marked not taxable",
                                  money(lines.without.items),
                                ],
                                [
                                  "Bookings with a 0% tax rate",
                                  money(lines.without.customers),
                                ],
                                ["Delivery", money(lines.without.delivery)],
                              ]}
                            />
                          </details>
                        ) : (
                          <Lines rows={[["Sales without tax", money(0)]]} />
                        )}
                        <Lines
                          rows={[
                            !!lines.delivery.taxed && [
                              "Delivery with tax, included above",
                              money(lines.delivery.taxed),
                            ],
                            !!lines.delivery.untaxed && [
                              "Delivery without tax, included above",
                              money(lines.delivery.untaxed),
                            ],
                            ["Tax charged", money(lines.tax), "owed"],
                            ["Tax collected so far", money(lines.collected)],
                          ]}
                        />
                      </>
                    )}
                  </div>
                  <div className="sum">
                    <h3>Relay charged no sales tax on these</h3>
                    <Lines
                      rows={[
                        ["Missing or damaged items", money(outside.missing)],
                        ["Deposits kept", money(outside.deposits)],
                        [
                          "Kept from canceled bookings",
                          money(outside.canceled),
                        ],
                        !!outside.canceledTax && [
                          inside,
                          money(outside.canceledTax),
                          "owed",
                        ],
                      ]}
                    />
                    {!!outside.canceledTax && (
                      <small>
                        You collected this as sales tax. Ask your tax office
                        whether to return it or pay it.
                      </small>
                    )}
                  </div>
                </div>
                <small>
                  Your accountant or your tax office can tell you which way to
                  count. A booking changed later can change past figures. Export
                  the report when you file.
                </small>
              </>
            )}
          </div>
          {r.groups.length > 0 &&
            table(
              columns,
              all.map((g, i) => (
                <tr key={i} className={g === r.all ? "allRow" : ""}>
                  <td>{g === r.all ? <b>All</b> : g.name}</td>
                  <td>{g.bookings}</td>
                  {figures.map((k) => (
                    <td key={k} className="num">
                      {money(g[k])}
                    </td>
                  ))}
                </tr>
              )),
              undefined,
              "report",
            )}
        </>
      )}
    </article>
  );
}
