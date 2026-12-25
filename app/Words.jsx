// "Your words" in Settings: what a store calls its bookings, what it offers and the people
// who book. The rules and the ready sets are in words.js.
import { useRef, useState } from "react";
import { Quote } from "lucide-react";
import { kindsFor } from "./emails";
import { date } from "./lib";
import Part from "./Part.jsx";
import { useNewer } from "./Unsaved";
import {
  cleanWord,
  cleanWords,
  follows,
  heading,
  keys,
  sets,
  words,
} from "./words";

const pairs = [
  ["What you call a booking", { booking: "One", bookings: "More than one" }],
  ["What you call what you offer", { things: "All of it", thing: "One piece" }],
  ["What people do", { verb: "They want to", doing: "They are" }],
  [
    "What you call the people who book",
    { person: "One", people: "More than one" },
  ],
];
const OWN = "My own words";
const same = (typed, set) => keys.every((k) => typed[k] === set.words[k]);
const wrong = (v) => {
  try {
    cleanWord(v);
    return "";
  } catch (e) {
    return e.message;
  }
};
// Sentences this store has, with these words in them.
function samples(our, s) {
  const emails = kindsFor(our),
    fill = (text) =>
      text.replaceAll("{store_name}", s.name).replaceAll(
        "{event_day}",
        new Date(date(9) + "T12:00:00").toLocaleDateString("en-US", {
          weekday: "long",
          month: "long",
          day: "numeric",
        }),
      );
  return [
    ["Store heading, until you write one", heading(our)],
    ["Title of the cart", `Your ${our.booking}`],
    ["Next to the total", our.count(6, "thing")],
    ["Subject of an email", fill(emails.ready.subject)],
    ["Line in an email", fill(emails.returned.body[1])],
    ["Your own menu", our.People],
  ];
}

export default function WordSettings({ d, send, busy }) {
  const s = d.settings,
    { kind } = d.workspace,
    load = () => {
      const our = words(s);
      return Object.fromEntries(keys.map((k) => [k, our[k]]));
    },
    [typed, set] = useState(load),
    [own, mine] = useState(false), // they chose to write their own
    [at, focus] = useState(""),
    first = useRef();
  useNewer(s.words, typed, load, set);
  if (!["Owner", "Manager"].includes(kind)) return null;
  const usual = sets[0],
    chosen = (!own && sets.find((v) => same(typed, v))?.name) || OWN,
    said = Object.fromEntries(keys.map((k) => [k, wrong(typed[k])]));
  // The words as they would be saved, or as many as can be.
  const tried = () => {
    const fine = Object.fromEntries(
      keys
        .filter((k) => !said[k] && cleanWord(typed[k]))
        .map((k) => [k, cleanWord(typed[k])]),
    );
    try {
      return cleanWords(fine);
    } catch {
      return fine;
    }
  };
  const write = (k, v) =>
    set((old) => {
      const next = { ...old, [k]: v };
      // The second word of a pair follows the first one until they change it themselves.
      for (const [second, [from, make]] of Object.entries(follows))
        if (from === k && (!old[second] || old[second] === make(old[k])))
          next[second] = v.trim() && make(v.trim());
      return next;
    });
  const choose = (name) => {
    mine(name === OWN);
    if (name === OWN) setTimeout(() => first.current?.focus());
    else set({ ...sets.find((v) => v.name === name).words });
  };
  const save = () =>
    send({ op: "words", words: typed }, "Your words are saved", true);
  return (
    <Part
      data-free
      icon={Quote}
      title="Your words"
      now={["booking", "thing", "person"]
        .map((k) => "“" + words(s)[k] + "”")
        .join(", ")}
    >
      <p>
        Say it your way in your store, your emails and here. Text you wrote
        yourself stays as it is, such as your headline, your contracts and
        emails you changed.
      </p>
      {/* A manager cannot save the other settings, so these have a button of their own. */}
      {kind === "Owner" && (
        <input type="hidden" name="words" value={JSON.stringify(typed)} />
      )}
      <label>
        Start from
        <select value={chosen} onChange={(e) => choose(e.target.value)}>
          {[...sets.map((v) => v.name), OWN].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      {pairs.map(([title, fields]) => (
        <fieldset className="wordPair" key={title}>
          <legend>{title}</legend>
          <div className="two">
            {Object.entries(fields).map(([k, label]) => {
              // Nobody is told that a word is too short while they begin to write it.
              const problem =
                at === k && typed[k].trim().length < 2 ? "" : said[k];
              return (
                <div key={k}>
                  <label>
                    {label}
                    <input
                      ref={k === "booking" ? first : undefined}
                      value={typed[k]}
                      maxLength={40}
                      autoCapitalize="none"
                      autoComplete="off"
                      placeholder={usual.words[k]}
                      aria-invalid={!!problem || undefined}
                      aria-describedby={problem ? "word-" + k : undefined}
                      onFocus={() => focus(k)}
                      onBlur={() => {
                        focus("");
                        // As it will be saved: "Party" becomes "party".
                        set((old) =>
                          Object.fromEntries(
                            keys.map((n) => [
                              n,
                              wrong(old[n]) ? old[n] : cleanWord(old[n]),
                            ]),
                          ),
                        );
                      }}
                      onChange={(e) => write(k, e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key !== "Enter" || kind === "Owner") return;
                        e.preventDefault();
                        if (!busy) save();
                      }}
                    />
                  </label>
                  {problem && (
                    <small className="danger" id={"word-" + k} role="alert">
                      {problem}
                    </small>
                  )}
                </div>
              );
            })}
          </div>
        </fieldset>
      ))}
      <div className="wordTry">
        <b>How it reads</b>
        <dl>
          {samples(words({ words: tried() }), s).map(([where, text]) => (
            <div key={where}>
              <dt>{where}</dt>
              <dd>{text}</dd>
            </div>
          ))}
        </dl>
      </div>
      <div className="row actions">
        {kind === "Manager" && (
          <button
            type="button"
            className="primary"
            disabled={busy}
            onClick={save}
          >
            {busy ? "Saving…" : "Save your words"}
          </button>
        )}
        <button
          type="button"
          disabled={same(typed, usual)}
          onClick={() => choose(usual.name)}
        >
          Use the standard words
        </button>
      </div>
    </Part>
  );
}
