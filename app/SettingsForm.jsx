// The settings of a business.
import { AccountSettings } from "./Portal";
import { RuleLibrary, Templates } from "./Plans";
import { outdated } from "./Outdated";
import Unsaved, { mayLeave } from "./Unsaved";
import { Options } from "./Advanced";
import WordSettings from "./Words.jsx";
import dynamic from "next/dynamic";

// Only the owner opens this, so its editor is not part of the page everyone loads.
const ContractEditor = dynamic(
  () => import("./ContractEditor").catch(outdated),
  { ssr: false },
);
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
      <h2>{our.Booking} business</h2>
      <button type="button" data-free onClick={() => show("Workspace")}>
        Workspace and staff
      </button>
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
      <small>
        Some places tax delivery and some do not. Ask your tax office or your
        accountant if you are not sure. A changed rate or answer is for new
        bookings. The ones you have keep theirs, unless you press “Use today’s
        prices” in Edit order.
      </small>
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
        <textarea name="terms" defaultValue={s.terms} />
      </label>
      {d.workspace.kind === "Owner" && (
        <div className="row between">
          <small>
            {our.People} accept these at checkout. For agreements and quotes,
            you can write full contracts with headings, tables and booking
            details.
          </small>
          <button
            type="button"
            style={{ flexShrink: 0 }}
            onClick={() => write(true)}
          >
            Contracts
          </button>
        </div>
      )}
      <WordSettings {...{ d, send, busy }} />
      <RuleLibrary d={d} money={money} />
      <Templates d={d} money={money} />
      <AccountSettings d={d} />
      <Options {...{ s, d, products }} />
      {may("settings") && submit("Save settings")}
      <button
        type="button"
        data-free
        onClick={() => mayLeave(edits.current) && send({ op: "logout" })}
      >
        Sign out
      </button>
    </>,
  );
  return (
    <article className="pad">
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
      {writing && (
        <ContractEditor
          d={d}
          close={() => {
            write(false);
            load(false);
          }}
        />
      )}
    </article>
  );
}
