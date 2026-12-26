// The store's coupons: what each takes off, for what, when it works and how often. A press
// opens the form of one (ModuleForm in Modules.jsx).
import { useState } from "react";
import { Plus } from "lucide-react";
import { date, fullDay, mayDo } from "./lib";
import { has } from "./find";
import { Chip, PageHead, Pill } from "./parts";
import { moduleForm } from "./Modules";
import { Lookup } from "./Table";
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
    found = d.coupons.filter((v) => has(q, v.name)),
    shows = (k, v) => k === "All" || (k === "Active") === !!v.enabled,
    rows = found.filter((v) => shows(filter, v));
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
      <article className="listing">
        <div className="listTop">
          <div className="chips" role="group" aria-label="Show">
            {["All", "Active", "Inactive"].map((k) => (
              <Chip key={k} on={filter === k} onClick={() => choose(k)}>
                {k} {found.filter((v) => shows(k, v)).length}
              </Chip>
            ))}
          </div>
        </div>
        <div className="listFind">
          <Lookup
            what="Find coupons…"
            name="Find Coupons"
            q={q}
            search={find}
          />
        </div>
        {table(
          ["Coupon", "Discount", "For", "Days", "Limits", "Used", "Status", ""],
          rows.map((v) => {
            const [text, tone] = standing(v);
            return (
              <tr key={v.id} onClick={() => open(v)}>
                <td>
                  <button className="link">{v.name}</button>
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
                <td className="said">{uses(d, v.name).length}</td>
                <td>
                  <Pill kind={tone}>{text}</Pill>
                </td>
                <td>
                  <button>{may ? "Edit" : "Open"}</button>
                </td>
              </tr>
            );
          }),
          d.coupons.length
            ? "No coupon fits this."
            : `No coupons yet. Make one for a first ${our.booking} or a quiet week.`,
          "modules coupons",
        )}
      </article>
    </>
  );
}
