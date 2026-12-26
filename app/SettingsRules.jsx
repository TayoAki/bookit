// The sections of the settings that have no file of their own: the days a store works, what it
// asks as security, and what its page shows. The others are in Operations.jsx, Crews.jsx,
// Plans.jsx, AccountSettings.jsx and Words.jsx; the page around them is SettingsForm.jsx.
import {
  CalendarDays,
  ClipboardList,
  MessageCircleQuestion,
  ShieldCheck,
  Store,
} from "lucide-react";
import { ACCENT, asksTimes, clockText, fullDay } from "./lib";
import { LimitSettings } from "./Limit.jsx";
import Part from "./Part.jsx";
import { QuestionSettings } from "./Questions.jsx";
import { questionsOf } from "./questions";
import { SectionSettings } from "./Sections.jsx";
import { useSign, useWords } from "./useWords";
import { heading, ownHeading } from "./words";

const days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
const Check = ({ s, k, children }) => (
  <label className="check">
    <input name={k} type="checkbox" defaultChecked={!!s[k]} />
    {children}
  </label>
);
export function DayRules({ s }) {
  const open = days.filter((_, i) => !s.week || s.week.includes(i));
  return (
    <Part
      icon={CalendarDays}
      title="Operating days and closures"
      now={
        (open.length === 7 ? "Every day" : open.join(", ") || "No days") +
        (s.closed ? ", closed from " + fullDay(s.closed) : "")
      }
    >
      <p>
        Allow pickup and return on these days
        {s.opens && s.closes
          ? `, between ${clockText(s.opens)} and ${clockText(s.closes)}`
          : ", at any hour, as you have no opening hours"}
        . Set the hours in <a href="/console#Hours">Business setup</a>.
      </p>
      <div className="week">
        {days.map((n, i) => (
          <label key={n}>
            {n}
            <input
              name={"day" + i}
              type="checkbox"
              defaultChecked={!s.week || s.week.includes(i)}
            />
          </label>
        ))}
      </div>
      <p>
        Closed for a while, such as for a holiday? Fill in both dates, and
        nobody can book from the first one until you reopen.
      </p>
      <div className="two">
        <label>
          Closed from
          <input name="closed" type="date" defaultValue={s.closed} />
        </label>
        <label>
          Reopen on
          <input type="date" name="reopen" defaultValue={s.reopen} />
        </label>
      </div>
      <Check s={s} k="manual">
        Apply restrictions to staff orders
      </Check>
    </Part>
  );
}
export const JobRules = ({ s, products }) => (
  <Part
    icon={ClipboardList}
    title="Jobs per day"
    now={
      s.limit?.day
        ? "At most " + s.limit.day + " a day"
        : s.limit?.dates?.length
          ? "On special days"
          : "No limit"
    }
  >
    <LimitSettings s={s} asks={asksTimes({ settings: s, products })} />
  </Part>
);
export function SecurityDeposit({ s }) {
  const sign = useSign(),
    policy = s.policy || "Product deposits";
  return (
    <Part
      icon={ShieldCheck}
      title="Pricing and security deposits"
      now={
        policy === "Percentage"
          ? (s.amount || 0) / 100 + "% of the total"
          : policy === "Fixed amount"
            ? sign + (s.amount || 0) / 100
            : policy
      }
    >
      <div className="two">
        <label>
          Default deposit
          <select name="policy" defaultValue={s.policy} data-saved={policy}>
            {[
              "Product deposits",
              "No deposit",
              "Fixed amount",
              "Percentage",
            ].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
        <label>
          Amount ({sign} or %)
          <input
            name="amount"
            min="0"
            type="number"
            inputMode="decimal"
            step=".01"
            defaultValue={(s.amount || 0) / 100}
          />
        </label>
      </div>
    </Part>
  );
}
export function StoreRules({ s, products }) {
  const our = useWords();
  return (
    <Part
      icon={Store}
      title="Storefront and checkout"
      now="Headline, order of the list, quote requests"
    >
      <label>
        Store headline
        <input
          name="headline"
          placeholder={heading(our)}
          defaultValue={ownHeading(s)}
        />
      </label>
      <label>
        Store message
        <textarea name="message" defaultValue={s.message} />
      </label>
      <div className="two">
        <label>
          Brand color
          <input type="color" name="brand" defaultValue={s.brand || ACCENT} />
        </label>
        <label>
          Sort products
          <select
            name="sort"
            defaultValue={s.sort}
            data-saved={s.sort || "Default"}
          >
            {[
              "Default",
              "Name",
              "Price ascending",
              "Price descending",
              "Newest",
            ].map((k) => (
              <option key={k}>{k}</option>
            ))}
          </select>
        </label>
      </div>
      <SectionSettings {...{ s, products }} />
      <div className="setChecks">
        {[
          ["crossSell", "Enable cross-selling"],
          ["hideQty", "Hide stock quantities"],
          ["direct", "Open cart when adding an item"],
          ["noCodes", "Disable storefront coupons"],
          ["requirePhone", "Require a phone number"],
        ].map(([k, label]) => (
          <Check key={k} s={s} k={k}>
            {label}
          </Check>
        ))}
      </div>
      <div className="two">
        <label>
          Quote requests
          <select
            name="quotes"
            defaultValue={s.quotes || "Off"}
            data-saved={s.quotes || "Off"}
          >
            <option value="Off">Off</option>
            <option value="Beside">Book or ask for a quote</option>
            <option value="Instead">Only ask for a quote</option>
          </select>
        </label>
        <label>
          Pickup address
          <input name="pickup" defaultValue={s.pickup} />
        </label>
      </div>
      <small>
        A quote request holds nothing and takes no payment. You set the price
        and send it back.
      </small>
    </Part>
  );
}
export function AskRules({ s, products }) {
  const n = questionsOf(s).length;
  return (
    <Part
      icon={MessageCircleQuestion}
      title="Checkout questions"
      now={n ? n + (n === 1 ? " question" : " questions") : "None yet"}
    >
      <QuestionSettings {...{ s, products }} />
    </Part>
  );
}
