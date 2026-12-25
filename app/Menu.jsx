// The menu of a store on a phone: everything that stands at the foot of the page on a
// computer, and what somebody asks before they book, as short lists. Nothing is only here
// that a booking needs.
import { useEffect, useState } from "react";
import * as I from "lucide-react";
import { contacts, placesOf } from "./shop";
import { useWords } from "./useWords";

const Group = ({ title, children }) => (
  <section className="menuGroup">
    {title && <h2>{title}</h2>}
    <div>{children}</div>
  </section>
);
// One line of a list. It leads somewhere with `href` or `onClick`.
function Item({ icon: Icon, text, note, go, ...rest }) {
  const Tag = rest.href ? "a" : rest.onClick ? "button" : "div";
  return (
    <Tag
      className="menuItem"
      {...(Tag === "button" && { type: "button" })}
      {...rest}
    >
      {Icon && (
        <i className="iconBox">
          <Icon aria-hidden="true" />
        </i>
      )}
      <span>
        {text}
        {note && <small>{note}</small>}
      </span>
      {(go || Tag !== "div") && (
        <I.ChevronRight className="goes" aria-hidden="true" />
      )}
    </Tag>
  );
}

// The browser of an Android phone asks this once, early, whether the page may go to the home
// screen. It is kept for whoever looks for it here.
let offer;
if (typeof window !== "undefined")
  window.addEventListener("beforeinstallprompt", (e) => {
    e.preventDefault();
    offer = e;
    window.dispatchEvent(new Event("offered"));
  });
// "Add to home screen": the browser's own question where it has one, and on an iPhone, which
// has none, the two steps. Nothing where the store runs from the home screen already.
function Install({ name }) {
  const [ready, see] = useState(!!offer),
    [steps, show] = useState(false),
    there =
      matchMedia("(display-mode: standalone)").matches ||
      navigator.standalone === true,
    // Only Safari on an iPhone or iPad has this at all.
    apple = "standalone" in navigator;
  useEffect(() => {
    const look = () => see(!!offer);
    window.addEventListener("offered", look);
    return () => window.removeEventListener("offered", look);
  }, []);
  if (there || (!ready && !apple)) return null;
  return (
    <Group>
      <Item
        icon={I.SquarePlus}
        text="Add to home screen"
        note={`Open ${name} like an app`}
        {...(ready ? {} : { "aria-expanded": steps })}
        onClick={async () => {
          if (!ready) return show(!steps);
          offer.prompt();
          const { outcome } = await offer.userChoice;
          if (outcome === "accepted") offer = null;
          see(!!offer);
        }}
      />
      {steps && (
        <ol className="installSteps">
          <li>
            Press <I.Share aria-label="Share" /> in the bar of your browser.
          </li>
          <li>
            Choose “Add to Home Screen” <I.SquarePlus aria-hidden="true" />.
          </li>
        </ol>
      )}
    </Group>
  );
}

// `rules` are sentences about paying and booking, and `account` opens the account dialog.
export default function Menu(props) {
  const { s, d, money, slug, call, hours, closed, rules, account } = props,
    { about, hero, contact, links, footer } = s.siteDesign || {},
    our = useWords(),
    places = placesOf(s, money),
    parts = contacts(contact),
    // More than the number itself, which has its own line.
    says = parts.some((v) => v !== call && /[a-z]{3}/i.test(v.text));
  return (
    <div className="menu">
      <h1>Menu</h1>
      {account && (
        <Group>
          <Item
            icon={I.CircleUserRound}
            text={d.profile ? `My ${our.bookings}` : "Sign in"}
            note={
              d.profile
                ? d.profile.email
                : `See your ${our.bookings} and book again`
            }
            onClick={account}
          />
        </Group>
      )}
      <Group title="Contact">
        {call && (
          <Item icon={I.Phone} text={"Call " + call.text} href={call.href} />
        )}
        {s.email && (
          <Item icon={I.Mail} text={s.email} href={"mailto:" + s.email} />
        )}
        {(hours || closed) && (
          <Item
            icon={I.Clock}
            text={hours ? "Open " + hours : closed}
            note={hours && closed}
          />
        )}
        {says && (
          <p>
            {parts.map(({ text, href }, i) =>
              href ? (
                <a key={i} href={href}>
                  {text}
                </a>
              ) : (
                text
              ),
            )}
          </p>
        )}
      </Group>
      {(places.length > 0 || s.pickup) && (
        <Group title={places.length ? "Delivery and pickup" : "Pickup"}>
          {places.length > 0 && (
            <dl>
              {places.map(({ place, price, note }) => (
                <div key={place}>
                  <dt>
                    {place}
                    {note && <small>{note}</small>}
                  </dt>
                  <dd>{price}</dd>
                </div>
              ))}
            </dl>
          )}
          {s.deliveryOnly ? (
            <Item icon={I.Truck} text="We deliver, set up and collect" />
          ) : (
            s.pickup && <Item icon={I.MapPin} text="Pickup" note={s.pickup} />
          )}
        </Group>
      )}
      <Group title="Good to know">
        {rules.length > 0 && (
          <ul>
            {rules.map((text) => (
              <li key={text}>{text}</li>
            ))}
          </ul>
        )}
        <Item
          icon={I.FileText}
          text="Store policies"
          href={"/policies?store=" + slug}
        />
      </Group>
      {(about || hero) && (
        <Group title={"About " + s.name}>
          {[about, hero].filter(Boolean).map((text) => (
            <p key={text}>{text}</p>
          ))}
        </Group>
      )}
      {links && /^https:\/\//m.test(links) && (
        <Group title="More from us">
          {links
            .split("\n")
            .filter((v) => /^https:\/\//.test(v))
            .map((url) => (
              <Item
                key={url}
                icon={I.Link}
                text={url.split("/")[2]}
                href={url}
                rel="noreferrer"
                target="_blank"
              />
            ))}
        </Group>
      )}
      <Install name={s.name} />
      <footer>
        {footer && <p>{footer}</p>}
        <small>Bookings by Relay</small>
      </footer>
    </div>
  );
}
