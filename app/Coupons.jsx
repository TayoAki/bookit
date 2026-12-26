// The store's coupons: what each takes off, for what, when it works and how often. A press
// opens the form of one (ModuleForm in Modules.jsx).
import { useState } from "react";
import { Plus, Search } from "lucide-react";
import { date, fullDay, mayDo } from "./lib";
import { has } from "./find";
import { PageHead } from "./parts";
import { moduleForm } from "./Modules";
import { uses } from "./ops";
import { useWords } from "./useWords";

// Whether it can be used now, or why not.
const standing = (v) =>
  !v.enabled
    ? ["Inactive", "quiet"]
    : v.end && v.end < date()
      ? ["Ended", "quiet"]
      : ["Active", "good"];
export default function Coupons({ d, money, show, table, titled }) {
  const our = useWords(),
    [q, find] = useState(""),
    [filter, choose] = useState("All"),
    may = mayDo(d.workspace.kind, "coupons");
  const open = (v) =>
      show(v ? "Edit coupon" : "New coupon", moduleForm("coupons", v)),
    rows = d.coupons.filter(
      (v) =>
        has(q, v.name) &&
        (filter === "All" || (filter === "Active") === !!v.enabled),
    );
  const days = (v) =>
      v.start && v.end
        ? fullDay(v.start) + " to " + fullDay(v.end)
        : v.start
          ? "From " + fullDay(v.start)
          : v.end
            ? "Until " + fullDay(v.end)
            : "Any day",
    limits = (v) =>
      [
        v.minimum && "From " + money(v.minimum),
        v.limit && v.limit + (v.limit === 1 ? " use" : " uses") + " in all",
        v.once && "Once per " + our.person,
      ]
        .filter(Boolean)
        .join(", ") || "No limit";
  return (
    <>
      <PageHead
        eyebrow="Store and tools"
        title={titled("Coupons")}
        action={
          may && (
            <button className="primary" onClick={() => open()}>
              <Plus />
              New coupon
            </button>
          )
        }
      >
        Codes that take something off the price at checkout.
      </PageHead>
      <article>
        <div className="head row between">
          <label className="lookup">
            <Search />
            <input
              type="search"
              aria-label="Find Coupons"
              placeholder="Find coupons"
              value={q}
              onChange={(e) => find(e.target.value)}
            />
          </label>
          <select
            aria-label="Show"
            value={filter}
            onChange={(e) => choose(e.target.value)}
          >
            {["All", "Active", "Inactive"].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </div>
        {table(
          ["Coupon", "Discount", "For", "Days", "Limits", "Used", "Status", ""],
          rows.map((v) => {
            const [text, tone] = standing(v);
            return (
              <tr key={v.id}>
                <td>
                  <button className="link" onClick={() => open(v)}>
                    {v.name}
                  </button>
                </td>
                <td>
                  <b>
                    {v.kind === "Percentage"
                      ? v.value / 100 + "%"
                      : money(v.value)}
                  </b>
                </td>
                <td>{v.scope}</td>
                <td className="wrap">{days(v)}</td>
                <td className="wrap">{limits(v)}</td>
                <td>{uses(d, v.name).length}</td>
                <td>
                  <span className={"pill " + tone}>{text}</span>
                </td>
                <td>
                  <button onClick={() => open(v)}>
                    {may ? "Edit" : "Open"}
                  </button>
                </td>
              </tr>
            );
          }),
          d.coupons.length
            ? "No coupon fits this."
            : `No coupons yet. Make one for a first ${our.booking} or a quiet week.`,
          "coupons",
        )}
      </article>
    </>
  );
}
