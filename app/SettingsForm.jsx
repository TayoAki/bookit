// The settings of a business: what every booking stands on in the first two cards, the rest in
// sections that say what is set in them (Part.jsx). Beside them the way to what is not in this
// form: card payments, staff, the business and its plan, the contracts.
import {
  Building2,
  ChevronRight,
  CreditCard,
  FileText,
  LogOut,
  UsersRound,
} from "lucide-react";
import AccountSettings from "./AccountSettings";
import { Parts } from "./Part.jsx";
import { RuleLibrary, Templates } from "./Plans";
import { outdated } from "./Outdated";
import Unsaved, { mayLeave } from "./Unsaved";
import { DeliverySettings, DepositSettings, TimeSettings } from "./Operations";
import {
  AskRules,
  DayRules,
  JobRules,
  SecurityDeposit,
  StoreRules,
} from "./SettingsRules";
import WordSettings from "./Words.jsx";
import dynamic from "next/dynamic";
import { cardName } from "./cards";
import { byHour } from "./lib";

// Only the owner opens this, so its editor is not part of the page everyone loads.
const ContractEditor = dynamic(
  () => import("./ContractEditor").catch(outdated),
  { ssr: false },
);
// A row that leads somewhere else. Its name alone is what a screen reader calls it.
function Go({ icon: Icon, title, children, ...rest }) {
  const id = "go-" + title.split(" ")[0];
  return (
    <button type="button" className="setGo" aria-labelledby={id} {...rest}>
      <span className="iconBox" aria-hidden="true">
        <Icon />
      </span>
      <span>
        <b id={id}>{title}</b>
        <small>{children}</small>
      </span>
      <ChevronRight aria-hidden="true" />
    </button>
  );
}
export default function Settings(props) {
  const {
    d,
    s,
    our,
    money,
    show,
    busy,
    send,
    load,
    form,
    submit,
    may,
    standing,
    writing,
    write,
    edits,
    products,
    go,
  } = props;
  const settingsForm = form(
    () => {
      // Only what they changed. The server knows the rest (wholeForm in api/settings.js).
      const { tax, ...f } = edits.current.changed();
      for (const k of [
        "amount",
        "deliveryFee",
        "upfrontAmount",
        "upfrontMinimum",
      ])
        if (k in f) f[k] = Math.round(f[k] * 100);
      if (tax !== undefined) f.taxRate = +tax;
      send({ ...f, only: true, op: "settings" }, "Settings saved");
    },
    <>
      <article>
        <h2>{our.Booking} business</h2>
        <div className="two">
          <label>
            Business name
            <input required name="name" defaultValue={s.name} />
          </label>
          <label>
            Contact email
            <input required type="email" name="email" defaultValue={s.email} />
          </label>
          <label>
            Tax rate (%)
            <input
              required
              type="number"
              inputMode="decimal"
              name="tax"
              min="0"
              max="100"
              step=".001"
              defaultValue={s.tax}
            />
          </label>
          <label>
            Sales tax on delivery
            <select
              name="taxDelivery"
              defaultValue={s.taxDelivery === false ? "no" : "yes"}
              data-saved={s.taxDelivery === false ? "no" : "yes"}
            >
              <option value="yes">Charge it</option>
              <option value="no">Do not charge it</option>
            </select>
          </label>
        </div>
        <small>
          Some places tax delivery and some do not. Ask your tax office or your
          accountant if you are not sure. A changed rate or answer is for new
          bookings. The ones you have keep theirs, unless you press “Use today’s
          prices” in Edit order.
        </small>
      </article>
      <article>
        <h2>Online bookings</h2>
        <label className="check">
          <input type="checkbox" name="open" defaultChecked={s.open} />
          Accept online booking requests
        </label>
        <div className="two">
          <label>
            Minimum days
            <input
              type="number"
              inputMode="numeric"
              min="1"
              max="365"
              name="minimum"
              defaultValue={s.minimum || 1}
            />
          </label>
          <label>
            Advance notice (days)
            <input
              type="number"
              inputMode="numeric"
              min="0"
              max="365"
              name="lead"
              defaultValue={s.lead || 0}
            />
          </label>
        </div>
        <label>
          {our.Booking} terms
          <textarea name="terms" rows={5} defaultValue={s.terms} />
        </label>
        {d.workspace.kind === "Owner" && (
          <small>
            {our.People} accept these at checkout. For agreements and quotes,
            you can write full contracts with headings, tables and booking
            details.
          </small>
        )}
      </article>
      <article>
        <h2>Days and times</h2>
        <DayRules s={s} />
        <TimeSettings
          s={s}
          hourly={products.find((p) => p.visible && byHour(p))}
        />
        <JobRules {...{ s, products }} />
      </article>
      <article>
        <h2>Delivery and crews</h2>
        <DeliverySettings {...{ s, d }} />
      </article>
      <article>
        <h2>Prices and deposits</h2>
        <SecurityDeposit s={s} />
        <DepositSettings s={s} />
        <RuleLibrary d={d} money={money} />
        <Templates d={d} money={money} />
      </article>
      <article>
        <h2>Your store</h2>
        <StoreRules {...{ s, products }} />
        <AskRules {...{ s, products }} />
        <AccountSettings d={d} />
        <WordSettings {...{ d, send, busy }} />
      </article>
      {may("settings") && (
        <div className="setSave">{submit("Save settings")}</div>
      )}
    </>,
  );
  return (
    <div className="settings boxes">
      <Parts>
        <Unsaved
          edits={edits}
          saved={d}
          locked={
            !may("settings") &&
            (standing?.over
              ? "You can read the settings here, and change them once there is a plan again."
              : "Only the owner can change the settings. You can read them here" +
                (may("words") ? ", and choose your words below." : "."))
          }
        >
          {settingsForm}
        </Unsaved>
      </Parts>
      <article className="setSide">
        <h2>More settings</h2>
        {d.workspace.kind === "Owner" && (
          <Go
            icon={CreditCard}
            title="Card payments"
            onClick={() => go("Connections")}
          >
            {d.workspace.connected
              ? `${cardName(d.workspace.by)} takes your cards`
              : `So that ${our.people} can pay by card`}
          </Go>
        )}
        <Go
          icon={UsersRound}
          title="Workspace and staff"
          onClick={() => show("Workspace")}
        >
          Team, time zone, activity log
        </Go>
        {d.workspace.kind === "Owner" && (
          <Go icon={FileText} title="Contracts" onClick={() => write(true)}>
            Agreements and quotes to sign
          </Go>
        )}
        <Go
          icon={Building2}
          title="Business and plan"
          onClick={() => location.assign("/console")}
        >
          Opening hours, store page, security
        </Go>
        <Go
          icon={LogOut}
          title="Sign out"
          onClick={() => mayLeave(edits.current) && send({ op: "logout" })}
        >
          {d.workspace.email}
        </Go>
      </article>
      {writing && (
        <ContractEditor
          d={d}
          close={() => {
            write(false);
            load(false);
          }}
        />
      )}
    </div>
  );
}
