import { useState } from "react";
import { Route } from "lucide-react";
import { cash, farText, postalIn, typedCode } from "./areas";
import { date } from "./lib";
import { canGive, crewOf, crewsOf, hasLeg, legs } from "./stops";
import Part from "./Part.jsx";
import { useDistance } from "./useDistance";
import { useNewer } from "./Unsaved";
import { useSign, useWords } from "./useWords";
// Who brings an order and who fetches it. A choice is saved at once and the order stays open,
// so the crew is read from the store's data and not from the copy in the dialog. Not on the
// invoice, which is this dialog on paper.
export function OrderCrews({ d, id, busy, send }) {
  const o = d.orders.find((v) => v.id === id),
    crews = crewsOf(d.settings),
    rows = o
      ? legs
          .filter(([leg]) => canGive(o, leg))
          .map(([leg]) => ({
            leg,
            name: leg === "out" ? "Drop-off crew" : "Collection crew",
            crew: crewOf(d.settings, o, leg),
          }))
      : [];
  if (!crews.length || !rows.length) return null;
  if (d.workspace.kind === "Viewer" || o.status === "Returned")
    return (
      <p className="screenOnly">
        {rows
          .map(
            (r) =>
              r.name +
              ": " +
              (crews.find((c) => c.id === r.crew)?.name || "nobody yet"),
          )
          .join(" · ")}
      </p>
    );
  return (
    <div className="two screenOnly">
      {rows.map((r) => (
        <label key={r.leg}>
          {r.name}
          <select
            value={r.crew || ""}
            disabled={busy}
            onChange={(e) => {
              const crew = e.target.value || null;
              send(
                { op: "assign", jobs: [{ id, leg: r.leg, crew }] },
                crew
                  ? crews.find((c) => c.id === crew).name + " has this stop"
                  : "This stop has no crew",
                true,
              );
            }}
          >
            {!crews.some((c) => c.first) && (
              <option value="">No crew yet</option>
            )}
            {crews.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      ))}
    </div>
  );
}
// What `useDistance` needs to ask for this store as staff.
export const askAs = (d) => ({
  url: "/api",
  workspace: d.workspace.space,
  base: JSON.stringify([
    d.settings.start,
    d.settings.pickup,
    d.workspace.postal,
  ]),
});
// The postal code the crews start from: the one typed, or the one their address ends with.
export const startCode = (s, start) =>
  start.zip.trim() || postalIn(start.address || s.pickup);
const dollars = (cents) => (cents ? cents / 100 : "");
// The price by distance in settings: its fields, what it comes to, and a place to try it.
export function MilesPrice({ d, start, setStart, value, set, used }) {
  const our = useWords(),
    sign = useSign(),
    { settings: s, workspace } = d,
    { land, unit } = workspace.postal,
    [tried, attempt] = useState(""),
    from = startCode(s, start),
    where = land && used && from ? askAs(d) : null,
    home = useDistance(where, from, from),
    { far, failed, retry } = useDistance(where, tried, from),
    word = unit === "mi" ? ["mile", "miles"] : ["kilometer", "kilometers"],
    Word = unit === "mi" ? "Miles" : "Kilometers",
    n = (v) => Math.max(0, Math.round(Number(v) || 0)),
    cents = (v) => Math.round((Number(v) || 0) * 100),
    price = (miles) =>
      cash(
        s,
        cents(value.base) +
          cents(value.each) * Math.max(0, miles - n(value.free)),
      ),
    most = n(value.most),
    free = n(value.free),
    points = [...new Set([free, free + 10, most || free + 30])].filter(
      (v) => !most || v <= most,
    ),
    field = (key, label, more) => (
      <label>
        {label}
        <input
          type="number"
          inputMode="numeric"
          min="0"
          value={value[key]}
          onChange={(e) => set({ ...value, [key]: e.target.value })}
          {...more}
        />
      </label>
    );
  if (!used) return null;
  return (
    <div className="fields">
      {value.unit && value.unit !== unit && (
        <p role="status">
          You set this price in {value.unit === "mi" ? "miles" : "kilometers"}{" "}
          and your country uses {word[1]}. Check the numbers before you save.
        </p>
      )}
      <label>
        Postal code your crews start from
        <input
          maxLength={12}
          value={start.zip}
          placeholder={postalIn(start.address || s.pickup)}
          onChange={(e) => setStart({ zip: e.target.value })}
        />
        {!from ? (
          <small>Distances are counted from here.</small>
        ) : (
          home.far === null && (
            <small className="danger">
              We do not know the postal code {from}. Enter the one your crews
              start from.
            </small>
          )
        )}
      </label>
      <div className="two">
        {field("base", `Base fee (${sign})`, { step: ".01", required: true })}
        {field("free", Word + " the base fee covers", {
          max: 1000,
          required: true,
        })}
      </div>
      <div className="two">
        {field("each", `Then, for each ${word[0]} (${sign})`, {
          step: ".01",
          required: true,
        })}
        <span />
      </div>
      <details open={!!(s.miles?.most || s.miles?.minimum)}>
        <summary>Limits (optional)</summary>
        <div className="two">
          {field(
            "most",
            "Farthest you deliver (" + (unit === "mi" ? "miles" : "km") + ")",
            { max: 1000 },
          )}
          {field("minimum", `Smallest order (${sign})`, { step: ".01" })}
        </div>
      </details>
      <p role="status">
        {points.map((v) => farText(v, unit) + ": " + price(v)).join(". ")}.
      </p>
      <div className="two">
        <label>
          Try a postal code
          <input
            maxLength={12}
            value={tried}
            onChange={(e) => attempt(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
          />
        </label>
        <span />
      </div>
      {tried.trim().length > 2 && (
        <p role="status">
          {!from ? (
            "Enter the postal code your crews start from first."
          ) : failed ? (
            <>
              We could not work out the distance.{" "}
              <button type="button" className="link" onClick={retry}>
                Try again
              </button>
            </>
          ) : far === undefined ? (
            "Checking…"
          ) : far === null ? (
            `We do not know this postal code. ${our.A("person")} who enters it is asked to contact you.`
          ) : (
            tried.trim() +
            " is about " +
            farText(far, unit) +
            " away: " +
            price(far) +
            (most && far > most ? ", but farther than you deliver" : "") +
            "."
          )}
        </p>
      )}
      <small>
        Distances are estimates from the middle of each postal code. Water and
        mountains can make the real drive longer.
      </small>
      <small>
        Postal codes:{" "}
        {land === "US" && (
          <>
            <a
              href="https://www.census.gov/geographies/reference-files/time-series/geo/gazetteer-files.html"
              target="_blank"
              rel="noreferrer"
            >
              US Census Bureau
            </a>{" "}
            and{" "}
          </>
        )}
        <a href="https://www.geonames.org/" target="_blank" rel="noreferrer">
          GeoNames
        </a>{" "}
        (
        <a
          href="https://creativecommons.org/licenses/by/4.0/"
          target="_blank"
          rel="noreferrer"
        >
          CC BY 4.0
        </a>
        ).
        {land === "GB" &&
          " Contains Royal Mail data © Royal Mail copyright and database right 2026."}
      </small>
    </div>
  );
}
// The numbers as they are typed, in dollars. A price by distance that was never set starts
// from the flat fee.
export const typedMiles = (s) =>
  s.miles
    ? {
        unit: s.miles.unit,
        base: s.miles.base / 100,
        free: s.miles.free,
        each: s.miles.each / 100,
        most: s.miles.most || "",
        minimum: dollars(s.miles.minimum),
      }
    : {
        base: (s.deliveryFee || 0) / 100,
        free: 10,
        each: 2,
        most: "",
        minimum: "",
      };
export const sentMiles = (v) =>
  JSON.stringify({
    base: Math.round((Number(v.base) || 0) * 100),
    free: Number(v.free) || 0,
    each: Math.round((Number(v.each) || 0) * 100),
    most: Number(v.most) || 0,
    minimum: Math.round((Number(v.minimum) || 0) * 100),
  });
// The first number no van has yet.
const free = (rows, n = 1) =>
  rows.some((r) => r.name.trim().toLowerCase() === "van " + n)
    ? free(rows, n + 1)
    : n;
// Settings, Crews and route: where the crews start, and who they are.
export function CrewSettings({ d, start, setStart, hidden }) {
  const { settings: s, workspace } = d,
    old = crewsOf(s),
    load = () => old.map((c) => ({ ...c, key: c.id })),
    [rows, set] = useState(load),
    first = rows.find((c) => c.first),
    code = startCode(s, start),
    { far } = useDistance(
      workspace.postal.land && !hidden && code ? askAs(d) : null,
      code,
      code,
    ),
    named = (c) => c.name.trim() || "this crew";
  useNewer(s.crews, rows, load, set);
  const choose = (key) =>
    set(rows.map((c) => ({ ...c, first: c.key === key || undefined })));
  // Jobs still to do that a crew on its way out has, and where they go.
  const gone = old
    .filter((c) => !rows.some((r) => r.id === c.id))
    .map((c) => ({
      ...c,
      jobs: d.orders.flatMap((o) =>
        legs.filter(
          ([leg, day]) =>
            hasLeg(o, leg) &&
            o[day] >= date() &&
            o.status !== "Returned" &&
            !(leg === "out" && o.status === "Out") &&
            crewOf(s, o, leg) === c.id,
        ),
      ).length,
    }));
  return (
    <Part
      icon={Route}
      title="Crews and route"
      now={
        rows.length
          ? rows.map((c) => c.name.trim()).join(", ")
          : "Every stop on one run"
      }
      hidden={hidden}
    >
      <h3>Where your crews start</h3>
      <p>
        Only you and your team see this. Relay uses it to put the day’s stops in
        order and to work out distances.
      </p>
      <label>
        Address
        <input
          name="startAddress"
          maxLength={400}
          value={start.address}
          placeholder={s.pickup || "Same as your pickup address"}
          onChange={(e) => {
            const found = typedCode(e.target.value);
            // A code typed by hand stays, unless the address has one of its own.
            setStart({
              address: e.target.value,
              ...(found ? { zip: found } : {}),
            });
          }}
        />
      </label>
      <div className="two">
        <label>
          Postal code
          <input
            name="startZip"
            maxLength={12}
            value={start.zip}
            placeholder={postalIn(start.address || s.pickup)}
            onChange={(e) => setStart({ zip: e.target.value })}
          />
        </label>
        <label>
          First crew leaves at
          <input
            type="time"
            name="startLeave"
            value={start.leave}
            onChange={(e) => setStart({ leave: e.target.value })}
          />
        </label>
      </div>
      {far === null && (
        <p className="danger">
          We do not know this postal code, so the day cannot be planned by
          distance.
        </p>
      )}
      <div className="two">
        <label>
          Shortest time at a stop (minutes)
          <input
            type="number"
            inputMode="numeric"
            name="stopTime"
            min="0"
            max="240"
            value={start.stop}
            onChange={(e) => setStart({ stop: e.target.value })}
          />
        </label>
        <span />
      </div>
      <small>A longer setup time counts instead.</small>
      <h3>Crews</h3>
      <p>
        Add a crew for each van or team that goes out on its own. Without crews,
        every stop is on one run.
      </p>
      {rows.map((c, i) => (
        <div className="row crewRow" key={c.key}>
          {/* The color and letter it has on the dispatch board. */}
          <span className="runMark" data-crew={i % 8} aria-hidden="true">
            {[...(c.name.trim() || String(i + 1))][0].toUpperCase()}
          </span>
          <input
            aria-label={"Crew name " + (i + 1)}
            required={!hidden}
            maxLength={60}
            value={c.name}
            onChange={(e) =>
              set(
                rows.map((r) => (r === c ? { ...r, name: e.target.value } : r)),
              )
            }
          />
          <button
            type="button"
            aria-label={"Remove " + named(c)}
            onClick={() => {
              const rest = rows.filter((r) => r !== c);
              // New jobs go to the next crew then, so that they stay in somebody's sight.
              set(
                c.first && rest.length
                  ? [{ ...rest[0], first: true }, ...rest.slice(1)]
                  : rest,
              );
            }}
          >
            Remove
          </button>
        </div>
      ))}
      {rows.length < 12 && (
        <button
          type="button"
          onClick={() =>
            set([
              ...rows,
              {
                key: crypto.randomUUID(),
                name: "Van " + free(rows),
                // So that no job is out of sight for a crew's own sign-in.
                ...(rows.length ? {} : { first: true }),
              },
            ])
          }
        >
          Add a crew
        </button>
      )}
      {rows.length > 0 && (
        <label>
          New jobs go to
          <select
            value={first?.key || ""}
            onChange={(e) => choose(e.target.value)}
          >
            {rows.map((c, i) => (
              <option key={c.key} value={c.key}>
                {c.name.trim() || "Crew " + (i + 1)}
              </option>
            ))}
            <option value="">Nobody yet, I will choose</option>
          </select>
        </label>
      )}
      {gone.map((c) => (
        <p role="status" className="danger" key={c.id}>
          {c.jobs > 0 &&
            c.name +
              " has " +
              c.jobs +
              (c.jobs === 1 ? " upcoming job. It " : " upcoming jobs. They ") +
              (first
                ? (c.jobs === 1 ? "goes" : "go") +
                  " to " +
                  named(first) +
                  " when you save. "
                : "will have no crew when you save. ")}
          Anyone who only sees {c.name}’s jobs will see none until you choose
          again under Workspace and staff.
        </p>
      ))}
      {rows.length > 0 && (
        <small>
          To show someone only their crew’s jobs, choose their crew under
          Workspace and staff.
        </small>
      )}
      <input
        type="hidden"
        name="crews"
        value={JSON.stringify(
          rows.map(({ id, name, first }) => ({ id, name, first })),
        )}
      />
    </Part>
  );
}
