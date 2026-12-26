// The list of the people who rent, and the form of one of them.
import * as I from "lucide-react";
import { AddressBook, CustomerTerms, CustomerType } from "./Customer";
import { customerValues } from "./figures";
import { Access } from "./Portal";
import { filesOfCustomer } from "./photos";
import { findPeople } from "./find";
import PhoneAndTexts from "./AgreeTexts";
import { Avatar, PageHead } from "./parts";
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
  const { d, our, money, show, may, q, search, people, person } = props,
    { table, titled } = props,
    clients = people.filter(findPeople(q));
  return (
    <>
      <PageHead
        eyebrow="People"
        title={titled("Customers")}
        action={
          may("customer") && (
            <button className="primary" onClick={() => person({})}>
              <I.Plus />
              New {our.person}
            </button>
          )
        }
      >
        Who booked with you, what they spent and when they last booked.
      </PageHead>
      <article className="listing">
        <div className="listTop">
          <h2>{our.count(people.length, "person")}</h2>
          <div className="listDo">
            {may("import") && (
              <button onClick={() => show("Import CSV")}>Import CSV</button>
            )}
            <button
              onClick={() => download(our.people, ...customerSheet(d, clients))}
            >
              Export <span className="offscreen">{our.people}</span>
              <I.ArrowDown />
            </button>
          </div>
        </div>
        <CustomerList
          {...{ d, clients, money, table, Avatar }}
          asked={q}
          find={<Lookup what={`Find ${our.people}…`} {...{ q, search }} />}
          open={person}
        />
      </article>
    </>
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
    ids = worth?.ids || [x.id],
    owner = d.workspace.kind === "Owner",
    // Only whoever may invite somebody sees the accounts, and only once there is a record.
    accounts =
      owner && x.id && d.settings.accounts && d.settings.accounts !== "Off";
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
      {/* Nothing stands beside the fields of somebody new. */}
      <div className={"parts boxes" + (x.id || accounts ? "" : " alone")}>
        <div>
          <section className="formPart">
            <h3>Contact</h3>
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
            <div className="two wide">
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
            <div className="two wide">
              <CustomerType person={x} />
              <label>
                {our.Person} tags
                <input name="tags" defaultValue={x.tags} />
              </label>
            </div>
          </section>
          <section className="formPart">
            <AddressBook
              person={x}
              home={d.workspace.country}
              title={<h3>Main address</h3>}
            />
          </section>
          <section className="formPart">
            <h3>Price and deposit</h3>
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
            <CustomerTerms person={x} />
          </section>
        </div>
        {(x.id || accounts) && (
          <div>
            {x.id && (
              <OrderHistory
                {...{ d, ids, money }}
                id={x.id}
                open={detail}
                start={may("order") ? () => order(x.id) : null}
              />
            )}
            {accounts && <Access {...{ d, x, send }} />}
            {x.id && (
              <>
                <EmailHistory customer={x.id} />
                <TextHistory customer={x.id} />
              </>
            )}
            {owner && x.id && (
              <details className="formPart">
                <summary>{our.Person} privacy</summary>
                <p>
                  Removes contact details, account access, draft documents and
                  the files on their orders. Finalized documents, audit history,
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
          </div>
        )}
      </div>
      <div className="formFoot">
        {submit(`Save ${our.person}`, false, "customer")}
        {remove("customer")}
      </div>
    </>,
  );
}
