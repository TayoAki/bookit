// What a booking costs, one charge per line, and the total. `sumRows` has the lines for whoever
// shows them another way.
import {
  active,
  adjustText,
  adjustment,
  charged,
  depositStands,
  duration,
  fullDay,
  howLong,
  lineText,
  lineTotal,
  tax,
  total,
} from "./lib";
import { useWords } from "./useWords";

const minusOf = (money) => (v) => "−" + money(v);
// [[name, amount]] of an order or a cart. `listed`: the items and their prices are on the page
// already, so they are one line here. `prod(id)` finds an item.
export function sumRows({ r, money, prod, listed }) {
  const minus = minusOf(money),
    since = adjustment(r);
  return [
    ...(listed
      ? [["Items", money(r.lines.reduce((n, l) => n + lineTotal(l, r), 0))]]
      : r.lines.map((l) => [
          lineText({ ...l, name: l.name || prod(l.id)?.name }),
          money(lineTotal(l, r)),
        ])),
    ...(r.extras || []).map((l) =>
      l.section
        ? [<b key="b">{l.name}</b>, ""]
        : [(l.answer ? "" : l.qty + " × ") + l.name, money(l.qty * l.amount)],
    ),
    r.fee && [r.feeName + (r.area ? " to " + r.area : ""), money(r.fee)],
    r.discount && ["Discount", minus(r.discount)],
    since && [adjustText, since < 0 ? minus(-since) : money(since)],
    ["Tax", money(tax(r))],
    ...(r.missing || []).map((l) => [
      "Missing or broken: " + lineText(l),
      l.amount == null ? "No charge yet" : money(l.qty * l.amount),
    ]),
    r.kept && ["Security deposit kept", money(r.kept)],
    r.covered && [
      "Missing or broken items, paid from the deposit",
      minus(r.covered),
    ],
  ].filter(Boolean);
}
export default function Sum({ r, after, listed, asking, money, prod }) {
  const our = useWords();
  if (!(duration(r) > 0)) return <p>Select a valid period</p>;
  const count = r.lines.reduce((n, l) => n + (l.unit ? 1 : l.qty), 0);
  return (
    <div className="sum">
      <small>
        {howLong(r)}
        {r.stay?.for && ", charged for " + howLong(charged(r))} ·{" "}
        {our.count(count, "thing")}
      </small>
      <dl>
        {sumRows({ r, money, prod, listed }).map(([name, amount], i) => (
          <div key={i}>
            <dt>{name}</dt>
            <dd>{amount}</dd>
          </div>
        ))}
      </dl>
      <div className="sumTotal">
        <b>{asking ? "Estimated total" : "Total"}</b>
        <h2>{money(total(r))}</h2>
      </div>
      {after}
      {depositStands(r) && (
        <small>
          Plus a refundable deposit of {money(r.deposit)}
          {/* On an order's own page also what became of it. */}
          {listed && r.held && (
            <span className="screenOnly">
              {r.holding
                ? ": you hold " +
                  [
                    money(r.holding.amount),
                    r.holding.method,
                    r.holding.date && "since " + fullDay(r.holding.date),
                  ]
                    .filter(Boolean)
                    .join(", ")
                : ": you hold it"}
            </span>
          )}
          {listed && !r.held && !r.kept && active(r) && (
            <b className="screenOnly danger">
              {r.holdAsked
                ? ": you asked for it, it is not there yet"
                : ": not taken yet"}
            </b>
          )}
        </small>
      )}
    </div>
  );
}
