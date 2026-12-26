import { brand } from "../../server/commercial.mjs";
import { lookup } from "../store/lookup";
import { pool } from "../../server/db.mjs";
import { row } from "../../server/connections.mjs";
import { asksTexts } from "../../server/texts.mjs";
import { counting } from "../../server/stats.mjs";
import { cardsFor } from "../cards";
import { words } from "../words";
import { groundOf } from "../look";
import Beside from "../Beside";
import { PageHead, Written } from "../parts";
import Choice from "./Choice";
const find = async ({ searchParams }) => {
  const query = await searchParams;
  return lookup(query.store, "/policies", query);
};
export async function generateMetadata(props) {
  return { title: (await find(props)).data.settings.name };
}
// Around the page a phone shows the color of the store.
export async function generateViewport(props) {
  return { themeColor: groundOf(brand(await find(props)).theme) };
}
export default async function Policies(props) {
  const w = await find(props),
    b = brand(w),
    s = w.data.settings,
    our = words(s),
    texts = await row(pool, w.id, "texts"),
    how = counting(w, await row(pool, w.id, "visitors"));
  return (
    <Beside
      look={b}
      back={w.own ? "/" : "/?store=" + w.slug}
      title="Store policies"
    >
      <PageHead eyebrow={s.name} title="Store policies" />
      <div className="policies">
        {[
          [`${our.Booking} terms`, b.conditions || s.terms, "terms"],
          ["Privacy", b.privacy, "privacy"],
          ["Cancellation and refunds", b.refund, "refunds"],
        ].map(([label, content, id]) => (
          <section className="card" key={label} id={id}>
            <h2>{label}</h2>
            <Written text={content || "Contact the store for details."} />
          </section>
        ))}
        {asksTexts(w, texts) && (
          <section className="card" id="texts">
            <h2>Texts</h2>
            <p>
              {s.name} sends texts about your bookings to people who agreed to
              them: when a booking is confirmed, the day before it starts, when
              we are on our way, when a return is late, and when a balance is
              due. Msg frequency varies. Msg & data rates may apply.
            </p>
            <p>
              Reply <b>HELP</b> for help or <b>STOP</b> to stop.
              {(texts.data.call || s.email) &&
                " You can also reach us at " +
                  [texts.data.call, s.email].filter(Boolean).join(" or ") +
                  "."}
            </p>
            <p>
              Carriers are not liable for delayed or undelivered messages. We do
              not sell or share your mobile number or your permission to text
              you with third parties for marketing.
            </p>
          </section>
        )}
        <section className="card" id="cookies">
          <h2>Cookies</h2>
          {b.cookies && <Written text={b.cookies} />}
          <Choice slug={w.slug} how={how} {...cardsFor(w.prefs)} />
        </section>
      </div>
    </Beside>
  );
}
