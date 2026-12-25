// The list of the people who rent, and the form of one of them.
import { CustomerTerms } from "./Customer";
import { customerValues } from "./figures";
import { Access } from "./Portal";
import { filesOfCustomer } from "./photos";
import { findPeople } from "./find";
import PhoneAndTexts from "./AgreeTexts";
import { labels } from "./Status";
import { Avatar } from "./parts";
import {
  CustomerList,
  customerSheet,
  CustomerValue,
  OrderHistory,
  OtherRecord,
  others,
} from "./Customers";
import { download } from "./Advanced";
import { EmailHistory } from "./Emails.jsx";
import { saveFile } from "./save";
import TextHistory from "./TextHistory";
import { Lookup } from "./Table";

export const agreedToTexts = "They agreed to texts about their bookings";
export default function Customers(props) {
  const { d, our, money, show, may, q, search, people, person, table } = props,
    clients = people.filter(findPeople(q));
  return (
    <article>
      <div className="row head between">
        <Lookup what={`Find ${our.people}…`} {...{ q, search }} />
        {may("import") && (
          <button onClick={() => show("Import CSV")}>Import CSV</button>
        )}
        <button
          onClick={() => download(our.people, ...customerSheet(d, clients))}
        >
          Export {our.people}
        </button>
      </div>
      <CustomerList {...{ d, clients, money, table, Avatar }} open={person} />
    </article>
  );
}
export function CustomerForm(props) {
  const {
    d,
    our,
    money,
    x,
    patch,
    error,
    send,
    form,
    submit,
    may,
    orders,
    order,
    detail,
    person,
    remove,
  } = props;
  const worth = x.id && customerValues(d).get(x.id),
    // Every record of this person: guests get a new one with each booking.
    ids = worth?.ids || [x.id];
  return form(
    (f) =>
      send(
        {
          ...f,
          discount: Math.round(+f.discount * 100),
          id: x.id,
          op: "customer",
        },
        `${our.Person} saved`,
      ),
    <>
      {worth && <CustomerValue v={worth} money={money} />}
      <label>
        Full name
        <input
          data-focus
          required
          name="name"
          autoComplete="off"
          defaultValue={x.name}
        />
      </label>
      <div className="two">
        <label>
          Email
          <input
            type="email"
            name="email"
            autoComplete="off"
            defaultValue={x.email}
            onInput={(e) => patch({ typedEmail: e.target.value })}
          />
        </label>
        <PhoneAndTexts
          autoComplete="off"
          value={x.phone}
          texts={!x.id && d.workspace.texts && { label: agreedToTexts }}
        />
      </div>
      <CustomerTerms person={x} home={d.workspace.country} />
      <OtherRecord
        d={d}
        p={{ id: x.id, email: x.typedEmail ?? x.email, same: x.same }}
        open={person}
      />
      <label>
        {our.Person} discount (%)
        <input
          name="discount"
          type="number"
          inputMode="decimal"
          min="0"
          max="100"
          step=".01"
          defaultValue={(x.discount || 0) / 100}
        />
      </label>
      <label>
        {our.Person} tags
        <input name="tags" defaultValue={x.tags} />
      </label>
      {d.workspace.kind === "Owner" && (
        <>
          <Access {...{ d, x, send }} />
          {x.id && (
            <details>
              <summary>{our.Person} privacy</summary>
              <p>
                Removes contact details, account access, draft documents and the
                files on their orders. Finalized documents, audit history,
                financial records and backups remain.
              </p>
              <button
                type="button"
                onClick={async () => {
                  let files;
                  try {
                    files = await filesOfCustomer(ids);
                  } catch (e) {
                    return error(e.message);
                  }
                  const all = {
                    customer: d.people.find((v) => v.id === x.id),
                    // Other records with the same email.
                    records: d.people.filter(
                      (v) => v.id !== x.id && ids.includes(v.id),
                    ),
                    orders: d.orders.filter((o) => ids.includes(o.c)),
                    accounts: d.clients.filter((v) => ids.includes(v.cid)),
                    files,
                  };
                  saveFile(
                    our.person + "-" + x.id + ".json",
                    JSON.stringify(all, null, 2),
                    "application/json",
                  );
                }}
              >
                Export {our.person} data
              </button>
              <button
                className="danger"
                type="button"
                onClick={() => {
                  if (
                    window.confirm(
                      "Permanently remove profile details, logins, and the photos and files of orders for " +
                        x.name +
                        (ids.length > 1 ? " and " + others(worth) : "") +
                        "?" +
                        (d.workspace.quickbooks
                          ? " Their name stays in QuickBooks. Remove it there too."
                          : ""),
                    )
                  )
                    send({ op: "erase", id: x.id }, "Profile anonymized");
                }}
              >
                Anonymize {our.person}
              </button>
            </details>
          )}
        </>
      )}
      {submit(`Save ${our.person}`, false, "customer")}
      {remove("customer")}
      {x.id && (
        <>
          {may("order") && (
            <button type="button" onClick={() => order(x.id)}>
              Create order
            </button>
          )}
          <OrderHistory
            {...{ orders, ids, labels, money }}
            id={x.id}
            open={detail}
          />
          <EmailHistory customer={x.id} />
          <TextHistory customer={x.id} />
        </>
      )}
    </>,
  );
}
