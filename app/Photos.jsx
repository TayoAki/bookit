// Photos of items and files of orders: adding them, looking at them, changing what they are.
// What a photo is and how it is sent is in photos.js, the server side in files/route.js.
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import * as I from "lucide-react";
import Art from "./Art";
import Fold from "./Fold";
import Modal from "./Modal";
import {
  LIBRARY,
  addFiles,
  changeFile,
  filesOf,
  forStore,
  forget,
  kindsFor,
  known,
  learn,
  photoUrl,
  pictures,
  runsOut,
  sendFile,
  shrink,
  upload,
  waiting,
  watch,
} from "./photos";
import { useWords } from "./useWords";
const WAIT = "Wait for the photos to finish.",
  KEEP =
    "The photo this item had was not sent. Try again, or remove it to save without it.",
  // "Mar 3", with the year when it is another one.
  day = (v) => {
    const at = new Date(v.length > 10 ? v : v + "T12:00:00");
    return at.toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      ...(at.getFullYear() === new Date().getFullYear()
        ? {}
        : { year: "numeric" }),
    });
  };
// A phone or tablet, which has a camera at hand.
const phone = () => matchMedia("(pointer: coarse)").matches;

// A button that opens the phone's camera or its photos. `stop` keeps the form around it from
// being saved, and says why; it does so without the button too, when there is no more `room`.
function Pick({ take, pdf, room = true, stop = "", add, children, ...rest }) {
  const input = useRef();
  useEffect(() => {
    input.current.setCustomValidity(stop);
  }, [stop]);
  return (
    <span className="pick">
      <input
        ref={input}
        type="file"
        tabIndex={-1}
        aria-label="Files"
        multiple={!take}
        {...(take
          ? { accept: "image/*", capture: "environment" }
          : { accept: LIBRARY + (pdf ? ",application/pdf" : "") })}
        onChange={(e) => {
          const files = [...e.target.files];
          // So that choosing the same one again counts.
          e.target.value = "";
          if (files.length) add(files);
        }}
      />
      {room && (
        <button type="button" onClick={() => input.current.click()} {...rest}>
          {children}
        </button>
      )}
    </span>
  );
}

// Why photos were not added, each reason once.
const Reasons = ({ of }) =>
  [...new Set(of.map((t) => t.note).filter(Boolean))].map((text) => (
    <p key={text} role="alert">
      {text}
    </p>
  ));

// ------------------------------------------------------------------ Looking at photos
// How far it is from one picture of a strip to the next.
const step = (strip) => {
  const [a, b] = strip.children;
  return (b ? b.offsetLeft - a.offsetLeft : strip.clientWidth) || 1;
};
// Pictures side by side, one in view: swiped, or turned with the arrows. `list` is
// [{src, alt}], `at` the one in view. With `alone` it is all its dialog is about, and the
// arrow keys turn it wherever the keyboard is in there. `tap` hears a tap on one.
function Strip(props) {
  const { name, list, at, turn, eager, lost, alone, tap, children } = props,
    strip = useRef(),
    // The one an arrow is sliding to, passing others.
    aim = useRef(null),
    press = useRef(),
    byHand = () => (aim.current = null),
    [far, reach] = useState(1),
    several = list.length > 1;
  // The next one is loaded before it is asked for, the others are not.
  useEffect(() => reach((n) => Math.max(n, at + 1)), [at]);
  const go = (n) => {
    const to = (n + list.length) % list.length;
    aim.current = to;
    strip.current.scrollTo({ left: to * step(strip.current) });
    turn(to);
  };
  press.current = (e) => {
    const way = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (!way || !several) return;
    e.preventDefault();
    go(at + way);
  };
  useEffect(() => {
    const el = strip.current.closest(alone ? "dialog" : ".gallery"),
      key = (e) => press.current(e);
    el.addEventListener("keydown", key);
    return () => el.removeEventListener("keydown", key);
  }, []);
  // Where the strip was moved to by hand.
  const moved = () => {
    const el = strip.current,
      now = el.scrollLeft / step(el),
      to = Math.round(now);
    if (aim.current != null) {
      if (Math.abs(now - aim.current) < 0.02) aim.current = null;
      return;
    }
    if (Math.abs(now - to) < 0.02) turn(Math.min(to, list.length - 1));
    else reach((n) => Math.max(n, Math.ceil(now)));
  };
  return (
    <div
      className="gallery"
      {...(several
        ? {
            role: "group",
            "aria-roledescription": "carousel",
            "aria-label": "Photos of " + name,
          }
        : {})}
    >
      {/* The buttons are inside, so that a keyboard can get into this scrolling part by
          them. They stand on the frame around it and do not move along. */}
      <div
        className="strip"
        ref={strip}
        tabIndex={-1}
        onScroll={moved}
        onPointerDown={byHand}
        onWheel={byHand}
      >
        {list.map((v, i) => (
          <div key={v.src} aria-hidden={i !== at}>
            {i <= far && (
              <img
                src={v.src}
                srcSet={v.srcSet}
                sizes={v.sizes}
                alt={v.alt}
                loading={eager && !i ? "eager" : "lazy"}
                draggable={false}
                onClick={tap}
                onError={() => lost(v)}
              />
            )}
          </div>
        ))}
        {several && (
          <>
            <button
              type="button"
              className="turn"
              aria-label="Previous photo"
              onClick={() => go(at - 1)}
            >
              <I.ChevronLeft />
            </button>
            <button
              type="button"
              className="turn"
              aria-label="Next photo"
              onClick={() => go(at + 1)}
            >
              <I.ChevronRight />
            </button>
          </>
        )}
        {children}
      </div>
    </div>
  );
}
// Photos in full, over whatever is open. `list` is [{src, alt, note}].
function Look({ title, list: all, first, close }) {
  const [turned, turn] = useState(first),
    [gone, lose] = useState([]),
    box = useRef(),
    list = all.filter((v) => !gone.includes(v.src)),
    at = Math.min(turned, list.length - 1),
    now = list[at];
  useEffect(() => {
    // Starts at the one that was pressed, without sliding past the others.
    const strip = box.current.querySelector(".strip");
    strip.scrollTo({ left: first * step(strip), behavior: "instant" });
  }, []);
  return (
    <Modal title={title} close={close}>
      <div className="look" ref={box}>
        {now ? (
          <Strip
            alone
            name={title}
            {...{ list, at, turn }}
            lost={(v) => lose((old) => [...old, v.src])}
          />
        ) : (
          <p>This photo cannot be opened right now.</p>
        )}
        {now && (list.length > 1 || now.note) && (
          <p aria-live="polite">
            {list.length > 1 && at + 1 + " of " + list.length}
            {list.length > 1 && now.note && " · "}
            {now.note}
          </p>
        )}
      </div>
    </Modal>
  );
}
// The photos of an item on the store page: small in the list, and `large` on its own page,
// where each can be opened in full.
// `opened` hears that somebody wants to see them larger.
export function Gallery({ p, eager, large, opened }) {
  const [turned, turn] = useState(0),
    [open, look] = useState(false),
    [gone, lose] = useState([]),
    size = large ? "src" : "small",
    all = pictures(p).filter((v) => !gone.includes(v[size])),
    at = Math.min(turned, all.length - 1),
    several = all.length > 1,
    list = all.map((v, i) => ({
      ...v,
      alt:
        v.alt ||
        (several ? `${p.name}, photo ${i + 1} of ${all.length}` : p.name),
    })),
    show = () => {
      opened?.();
      look(true);
    };
  if (!list.length) return <Art p={{ ...p, photos: [], photo: "" }} />;
  return (
    <>
      <Strip
        name={p.name}
        list={large ? list : list.map((v) => ({ ...v, ...forStore(v) }))}
        lost={(v) => lose((old) => [...old, v[size]])}
        tap={large ? show : undefined}
        {...{ at, turn, eager: eager || large }}
      >
        {(several || large) && (
          <button
            type="button"
            className="which"
            // Whoever speaks to their phone says what they see, so its name has that in it.
            aria-label={
              several
                ? `Photo ${at + 1} / ${list.length} of ${p.name}. Show it larger`
                : `Show the photo of ${p.name} larger`
            }
            onClick={show}
          >
            {!several && <I.Maximize2 />}
            {several && at + 1 + " / " + list.length}
          </button>
        )}
      </Strip>
      {open && (
        <Look
          title={p.name}
          first={at}
          list={list.map((v, i) => ({ ...v, note: all[i].alt }))}
          close={() => look(false)}
        />
      )}
    </>
  );
}

// ------------------------------------------------------------------ The item form
const MOST = 8;
let made = 0;
// The photos of an item, the cover first. They are sent right away and are part of the item
// once its form is saved. `patch` gets {photos, photo}. Whoever may not change items only
// sees them.
export function ItemPhotos({ x, patch, workspace, may }) {
  // {key, id?, alt, src, state: "", "adding" or "failed", file?, blob?, note?, old?}. An older
  // item has one photo inside its own record, which has no id. It stays there until somebody
  // touches it or adds another: then it is sent like a new one.
  const [list, set] = useState(() =>
      pictures(x).map(({ id, small, alt }) => ({
        key: ++made,
        id,
        alt,
        old: !id,
        src: small,
        state: "",
      })),
    ),
    [chosen, choose] = useState(null),
    [note, say] = useState(""),
    [moved, announce] = useState(""),
    [held, hold] = useState(null),
    box = useRef(),
    changed = useRef(false),
    latest = useRef(list),
    now = list.find((t) => t.key === chosen),
    place = list.indexOf(now),
    adding = list.some((t) => t.state === "adding"),
    // Saving the new ones would drop the old one that did not make it.
    losing =
      list.some((t) => !t.id && t.old && t.state) && list.some((t) => t.id),
    update = (key, change) =>
      set((all) => all.map((t) => (t.key === key ? { ...t, ...change } : t)));
  latest.current = list;
  // What the form saves: those that arrived, in their order.
  useEffect(() => {
    if (!changed.current) return;
    changed.current = false;
    patch({
      photos: list.filter((t) => t.id).map(({ id, alt }) => ({ id, alt })),
      photo: "",
    });
  });
  async function send(t) {
    update(t.key, { state: "adding", note: "" });
    try {
      let { blob } = t;
      if (!blob) {
        blob = await shrink(t.file || (await (await fetch(t.src)).blob()));
        update(t.key, {
          blob,
          file: null,
          ...(t.file ? { src: URL.createObjectURL(blob) } : {}),
        });
      }
      const { id } = await upload(blob, { purpose: "item", workspace });
      changed.current = true;
      update(t.key, { id, state: "", blob: null });
    } catch (e) {
      update(t.key, { state: "failed", note: e.message });
    }
  }
  useEffect(() => {
    if (chosen)
      box.current
        .querySelector(".tileEdit")
        ?.scrollIntoView({ block: "nearest" });
  }, [chosen]);
  useEffect(
    () => () =>
      latest.current
        .filter((t) => t.src?.startsWith("blob:"))
        .forEach((t) => URL.revokeObjectURL(t.src)),
    [],
  );
  async function add(files) {
    const room = MOST - list.length,
      left = files.length - room;
    say(
      left > 0
        ? `An item can have ${MOST} photos. ${left} ${left === 1 ? "was" : "were"} left out.`
        : "",
    );
    const rows = files
      .slice(0, room)
      .map((file) => ({ key: ++made, file, alt: "", state: "adding" }));
    set((all) => [...all, ...rows]);
    for (const t of [...list.filter((t) => !t.id && !t.state), ...rows])
      await send(t);
  }
  function move(from, to) {
    if (to < 0 || to >= list.length || from === to) return;
    changed.current = true;
    set((all) => {
      const next = [...all];
      next.splice(to, 0, ...next.splice(from, 1));
      return next;
    });
    announce(`Photo ${to + 1} of ${list.length}`);
  }
  function drop(t) {
    changed.current = true;
    set((all) => all.filter((v) => v !== t));
    choose(null);
    say("");
    announce("Photo removed");
    // The strip with the pressed button goes. "Add photos" is there again by then.
    setTimeout(() => box.current?.querySelector(".pick button")?.focus());
  }
  const button = (label, off, to) => (
    <button
      type="button"
      aria-disabled={off || undefined}
      onClick={() => !off && move(place, to)}
    >
      {label}
    </button>
  );
  if (!may)
    return (
      list.length > 0 && (
        <section className="itemPhotos" aria-labelledby="photosTitle">
          <h3 id="photosTitle">Photos</h3>
          <div className="tiles">
            {list.map((t, i) => (
              <div className="tile" key={t.key}>
                <img
                  src={t.src}
                  alt={t.alt || `Photo ${i + 1} of ${list.length}`}
                />
              </div>
            ))}
          </div>
        </section>
      )
    );
  return (
    <section className="itemPhotos" ref={box} aria-labelledby="photosTitle">
      <h3 id="photosTitle">Photos</h3>
      <small>
        Up to {MOST}. The first one is the cover. Photos from your phone are
        fine, Relay makes them smaller and removes the location.
      </small>
      <div className="tiles">
        {list.map((t, i) => (
          <div
            key={t.key}
            className={"tile " + t.state + (held === t.key ? " held" : "")}
            draggable={!t.state && list.length > 1}
            onDragStart={(e) => {
              hold(t.key);
              e.dataTransfer.effectAllowed = "move";
            }}
            onDragEnd={() => hold(null)}
            onDragOver={(e) => held && e.preventDefault()}
            onDrop={(e) => {
              if (!held) return;
              e.preventDefault();
              move(
                list.findIndex((v) => v.key === held),
                i,
              );
            }}
          >
            {t.state === "failed" ? (
              <div className="tileNote">
                <b>{t.old ? "Not sent yet" : "Not added"}</b>
                <button type="button" className="link" onClick={() => send(t)}>
                  Try again
                </button>
                <button type="button" className="link" onClick={() => drop(t)}>
                  Remove
                </button>
              </div>
            ) : (
              <button
                type="button"
                aria-pressed={chosen === t.key}
                aria-disabled={!!t.state || undefined}
                aria-label={
                  `Photo ${i + 1} of ${list.length}` +
                  (i ? "" : ", the cover") +
                  (t.alt ? ": " + t.alt : "")
                }
                onClick={() => {
                  if (t.state) return;
                  choose(chosen === t.key ? null : t.key);
                  if (!t.id) send(t);
                }}
              >
                {t.src && <img src={t.src} alt="" draggable={false} />}
                {!i && !t.state && <span className="cover">Cover</span>}
                {t.state && <span className="tileNote">Adding…</span>}
              </button>
            )}
          </div>
        ))}
        <Pick
          className="tileAdd"
          room={list.length < MOST}
          stop={adding ? WAIT : losing ? KEEP : ""}
          add={add}
        >
          <I.ImagePlus /> Add photos
        </Pick>
      </div>
      <Reasons of={list} />
      {note && <p role="status">{note}</p>}
      {now && !now.state && (
        <div className="tileEdit">
          <div className="row actions">
            {button("Move earlier", !place, place - 1)}
            {button("Move later", place === list.length - 1, place + 1)}
            {button("Make it the cover", !place, 0)}
            <button type="button" className="danger" onClick={() => drop(now)}>
              Remove
            </button>
          </div>
          <label>
            What it shows (optional)
            <input
              key={now.key}
              maxLength={150}
              defaultValue={now.alt}
              onKeyDown={(e) => e.key === "Enter" && e.preventDefault()}
              onChange={(e) => {
                changed.current = true;
                update(now.key, { alt: e.target.value });
              }}
            />
            <small>Read aloud to people who cannot see the photo.</small>
          </label>
        </div>
      )}
      <span className="unseen" role="status">
        {moved}
      </span>
    </section>
  );
}

// ------------------------------------------------------------------ The files of an order
const useSending = (order) =>
  useSyncExternalStore(
    watch,
    () => waiting(order),
    () => waiting(order),
  );
// "certificate of insurance: roof.pdf", for the middle of a sentence.
const called = (f, kinds) => {
  const kind = kinds[f.kind];
  return kind[0].toLowerCase() + kind.slice(1) + (f.name ? ": " + f.name : "");
};
// A small picture that opens in full, or a PDF, which is saved.
function Thumb({ f, open }) {
  const kinds = kindsFor(useWords());
  return f.pdf ? (
    <a
      className="thumb"
      href={photoUrl(f.id)}
      download
      aria-label={"Save PDF: " + (f.name || kinds[f.kind])}
    >
      <I.FileText aria-hidden="true" />
      PDF
    </a>
  ) : (
    <button
      type="button"
      className="thumb"
      aria-label={"Open " + called(f, kinds)}
      onClick={open}
    >
      <img src={photoUrl(f.id, true)} alt="" loading="lazy" />
    </button>
  );
}
const looks = (files, kinds) =>
  files
    .filter((f) => !f.pdf)
    .map((f) => ({
      id: f.id,
      src: photoUrl(f.id),
      alt: f.name || kinds[f.kind],
      note: [kinds[f.kind], f.name].filter(Boolean).join(": "),
    }));
// The files of one order: adding, looking, and for the office changing them. A crew adds
// photos of the setup and of damage. `first` is the kind it most likely needs, `only` the one
// this place is about. `loaded` hears the list, `reload` when a certificate changed.
export function OrderFiles({ order, d, only, first, loaded, reload }) {
  const our = useWords(),
    kinds = kindsFor(our),
    { kind: role, space: workspace } = d.workspace,
    crew = role === "Crew",
    // Once the plan is over the server takes no file either.
    may = role !== "Viewer" && !d.workspace.standing?.over,
    office = may && !crew && !only,
    told = d.files?.[order],
    end = d.orders.find((o) => o.id === order)?.end || "",
    main = only || first || "setup";
  const [list, set] = useState(null),
    // {text, id?}: what went wrong, with one file or with all of them.
    [fault, fail] = useState(null),
    // What is being done and to which file, like "remove" and its id.
    [busy, wait] = useState(""),
    [kind, pick] = useState(main),
    [expires, until] = useState(""),
    [edit, open] = useState(null),
    [look, show] = useState(null),
    sending = useSending(order).filter((f) => !only || f.kind === only),
    before = useRef(0),
    papers = useRef(),
    asked = useRef(0);
  const load = () => {
    const mine = ++asked.current;
    return filesOf(order).then(
      ({ files }) => {
        // A later question was answered first.
        if (mine !== asked.current) return;
        const now = JSON.stringify(
          files
            .filter((f) => f.kind === "certificate")
            .map((f) => [f.id, f.expires]),
        );
        if (papers.current != null && papers.current !== now) reload?.();
        papers.current = now;
        learn(order, told, files.length);
        set(files);
        fail(null);
        loaded?.(files);
      },
      (e) => mine === asked.current && fail({ text: e.message }),
    );
  };
  useEffect(() => {
    learn(order, told);
    load();
  }, [order]);
  // One that has arrived is on the list now.
  useEffect(() => {
    if (sending.length < before.current) load();
    before.current = sending.length;
  }, [sending.length]);
  // Ends the editing of a file, with the keyboard back where it began.
  const leave = (f) => {
    flushSync(() => open(null));
    document.getElementById("edit-" + f.id)?.focus();
  };
  const change = async (op, f, more) => {
    if (busy) return;
    wait(op + f.id);
    fail(null);
    try {
      await changeFile(workspace, op, f.id, more);
      if (op === "update") leave(f);
      await load();
    } catch (e) {
      fail({ id: f.id, text: e.message });
    } finally {
      wait("");
    }
  };
  // It stands where the pressed button is: a long list reaches far off a phone's screen.
  const trouble = (id) =>
    fault?.id === id && (
      <p role="alert" ref={inSight}>
        {fault.text}{" "}
        <button type="button" onClick={load}>
          {list ? "Refresh" : "Try again"}
        </button>
      </p>
    );
  const add = (what) => (files) =>
    addFiles(order, files, {
      workspace,
      kind: what,
      expires: what === "certificate" ? expires : "",
    }).then(() => until(""));
  const shown = (list || []).filter((f) => !only || f.kind === only),
    photos = looks(shown, kinds);
  return (
    <section className="files">
      {office && (
        <div className="fileAdd">
          <label>
            What is it?
            <select value={kind} onChange={(e) => pick(e.target.value)}>
              {Object.entries(kinds)
                .filter(([k]) => k !== "answer")
                .map(([k, name]) => (
                  <option key={k} value={k}>
                    {name}
                  </option>
                ))}
            </select>
            {kind === "other" && (
              <small>Only the office sees these. Crew see the rest.</small>
            )}
          </label>
          {kind === "certificate" && (
            <label>
              Runs out on (optional)
              <input
                type="date"
                value={expires}
                onChange={(e) => until(e.target.value)}
              />
              <small>
                Relay reminds you if this is before the {our.booking} ends.
              </small>
            </label>
          )}
          <div className="row actions">
            {phone() && (
              <Pick take add={add(kind)}>
                <I.Camera /> Take photo
              </Pick>
            )}
            <Pick pdf add={add(kind)}>
              <I.Upload /> Add files
            </Pick>
          </div>
        </div>
      )}
      {may && !office && (
        <div className="fileAdd">
          <div className="row actions">
            {(only
              ? [only]
              : [main, main === "setup" ? "damage" : "setup"]
            ).map((k, i) => (
              <Pick
                key={k}
                take={phone()}
                add={add(k)}
                className={i || only ? "" : "primary"}
              >
                <I.Camera /> {phone() && !only ? "Take" : "Add"} a {k} photo
              </Pick>
            ))}
          </div>
          {phone() && (
            <div className="row actions">
              <span>Choose from this phone:</span>
              {(only ? [only] : ["setup", "damage"]).map((k) => (
                <Pick key={k} add={add(k)} className="link">
                  {kinds[k]}s
                </Pick>
              ))}
            </div>
          )}
        </div>
      )}
      {fault && trouble(undefined)}
      {!only && list && !list.length && !sending.length && (
        <p>
          {office
            ? "Add certificates, permits, and photos of the setup or of damage."
            : "No photos or files yet."}
        </p>
      )}
      <ul className="fileList">
        {sending.map((f) => (
          <li key={f.key}>
            {f.url ? (
              <span className="thumb">
                <img src={f.url} alt="" />
              </span>
            ) : (
              <span className="thumb">
                <I.FileText aria-hidden="true" />
              </span>
            )}
            <div className="grow">
              <b>{kinds[f.kind]}</b>
              <small role="status">
                {f.failed ? "Not sent yet" : "Sending…"}
              </small>
              {f.failed && (
                <>
                  <p role="alert">{f.failed}</p>
                  <div className="row actions">
                    <button type="button" onClick={() => sendFile(f)}>
                      Try again
                    </button>
                    <button
                      type="button"
                      className="link"
                      onClick={() => forget(order, f.key)}
                    >
                      Remove
                    </button>
                  </div>
                </>
              )}
            </div>
          </li>
        ))}
        {shown.map((f) => (
          <li key={f.id}>
            <Thumb
              f={f}
              open={() => show(photos.findIndex((v) => v.id === f.id))}
            />
            <div className="grow">
              <b>{kinds[f.kind]}</b>
              {f.name && <span className="fileName">{f.name}</span>}
              {f.kind === "certificate" && f.expires && (
                <span className={f.expires < end ? "late" : ""}>
                  Runs out {day(f.expires)}
                  {f.expires < end && `, before the ${our.booking} ends`}
                </span>
              )}
              <small>
                {f.kind === "answer" ? "Sent " : "Added "}
                {day(f.added)}
                {f.mine
                  ? " by you"
                  : f.kind !== "answer" && f.author
                    ? " by " + f.author
                    : ""}
                {f.shared && ` · The ${our.person} sees it`}
              </small>
              {edit !== f.id && (office || (may && f.mine)) && (
                <div className="row actions">
                  {office && (
                    <button
                      type="button"
                      className="link"
                      id={"edit-" + f.id}
                      aria-label={"Edit " + called(f, kinds)}
                      onClick={() => open(f.id)}
                    >
                      Edit
                    </button>
                  )}
                  <button
                    type="button"
                    className="link"
                    aria-label={"Remove " + called(f, kinds)}
                    aria-disabled={busy === "remove" + f.id || undefined}
                    onClick={() =>
                      !busy &&
                      confirm("Remove this file? It cannot be brought back.") &&
                      change("remove", f)
                    }
                  >
                    {busy === "remove" + f.id ? "Removing…" : "Remove"}
                  </button>
                </div>
              )}
              {edit !== f.id && trouble(f.id)}
            </div>
            {edit === f.id && (
              <FileForm
                f={f}
                busy={busy === "update" + f.id}
                trouble={trouble(f.id)}
                accounts={d.settings.accounts}
                save={(more) => change("update", f, more)}
                close={() => leave(f)}
              />
            )}
          </li>
        ))}
      </ul>
      {look != null && (
        <Look
          title={"Files of #" + order}
          list={photos}
          first={look}
          close={() => show(null)}
        />
      )}
    </section>
  );
}
// At the count of what came back: photos of one damaged `item`, named after it, so that the
// office sees which one is on them. `others` are the names of all items, where the photos that
// carry none of them belong as well.
export function DamagePhotos({ order, d, item, others }) {
  const [list, set] = useState([]),
    [look, show] = useState(null),
    kinds = kindsFor(useWords()),
    here = (f) =>
      f.kind === "damage" &&
      (f.name === item || (others && !others.includes(f.name))),
    sending = useSending(order).filter(here),
    shown = list.filter(here),
    before = useRef(0),
    // Without a signal the count goes on. The photos wait below, and so does this list.
    load = () =>
      filesOf(order).then(
        ({ files }) => set(files),
        () => {},
      );
  useEffect(() => {
    load();
  }, [order]);
  useEffect(() => {
    if (sending.length < before.current) load();
    before.current = sending.length;
  }, [sending.length]);
  return (
    <div className="damage">
      <div className="row between">
        <Pick
          take={phone()}
          aria-label={"Damage photo of " + item}
          add={(files) =>
            addFiles(order, files, {
              workspace: d.workspace.space,
              kind: "damage",
              name: item,
            })
          }
        >
          <I.Camera aria-hidden="true" /> {kinds.damage}
        </Pick>
        <small>Optional</small>
      </div>
      {(shown.length > 0 || sending.length > 0) && (
        <ul className="damageList">
          {shown.map((f, i) => (
            <li key={f.id}>
              <Thumb f={f} open={() => show(i)} />
            </li>
          ))}
          {sending.map((f) => (
            <li key={f.key}>
              <span className="thumb">
                {f.url ? <img src={f.url} alt="" /> : <I.Camera />}
              </span>
              {f.failed ? (
                <span role="alert">
                  <b>Not sent yet</b>
                  <button
                    type="button"
                    className="link"
                    onClick={() => sendFile(f)}
                  >
                    Try again
                  </button>
                  <button
                    type="button"
                    className="link"
                    onClick={() => forget(order, f.key)}
                  >
                    Remove
                  </button>
                </span>
              ) : (
                <small role="status">Sending…</small>
              )}
            </li>
          ))}
        </ul>
      )}
      {look != null && (
        <Look
          title={"Files of #" + order}
          list={looks(shown, kinds)}
          first={look}
          close={() => show(null)}
        />
      )}
    </div>
  );
}
const inSight = (el) => el?.scrollIntoView({ block: "nearest" });
// Changing what a file is, inside its row.
function FileForm({ f, accounts, busy, trouble, save, close }) {
  const our = useWords(),
    [v, set] = useState({
      kind: f.kind,
      name: f.name,
      expires: f.expires || "",
      shared: f.shared,
    }),
    put = (more) => set((old) => ({ ...old, ...more })),
    answer = f.kind === "answer";
  return (
    <div
      className="fileForm"
      onKeyDown={(e) => {
        // It can be inside another form, which Enter would save.
        if (e.key === "Enter" && e.target.tagName === "INPUT") {
          e.preventDefault();
          save(v);
        }
      }}
    >
      {!answer && (
        <label>
          What is it?
          <select
            value={v.kind}
            onChange={(e) => put({ kind: e.target.value })}
          >
            {Object.entries(kindsFor(our))
              .filter(([k]) => k !== "answer")
              .map(([k, name]) => (
                <option key={k} value={k}>
                  {name}
                </option>
              ))}
          </select>
        </label>
      )}
      <label>
        Description (optional)
        <input
          autoFocus
          maxLength={120}
          value={v.name}
          onChange={(e) => put({ name: e.target.value })}
        />
      </label>
      {v.kind === "certificate" && (
        <label>
          Runs out on (optional)
          <input
            type="date"
            value={v.expires}
            onChange={(e) => put({ expires: e.target.value })}
          />
          <small>
            Relay reminds you if this is before the {our.booking} ends.
          </small>
        </label>
      )}
      {accounts && accounts !== "Off" ? (
        <label className="check">
          <input
            type="checkbox"
            checked={v.shared}
            onChange={(e) => put({ shared: e.target.checked })}
          />
          <span>
            Show to {our.person}
            <small>They see it in My bookings.</small>
          </span>
        </label>
      ) : (
        <small>
          To show files to {our.people}, turn on {our.person} accounts in
          Settings.
        </small>
      )}
      {trouble}
      <div className="row actions">
        <button
          type="button"
          className="primary"
          aria-disabled={busy || undefined}
          onClick={() => save(v)}
        >
          {busy ? "Saving…" : "Save file"}
        </button>
        <button type="button" onClick={close}>
          Cancel
        </button>
      </div>
    </div>
  );
}
// The section of the order page. It can be read without opening it: how many there are, and
// whether one is not sent or a certificate runs out too early.
export function PhotosAndFiles({ order, d, reload }) {
  const [list, set] = useState(null),
    unsent = useSending(order).length,
    end = d.orders.find((o) => o.id === order)?.end || "",
    early = list && runsOut(list, end);
  return (
    <Fold
      icon="Image"
      title="Photos and files"
      count={list ? list.length : known(order, d.files?.[order])}
      alert={
        unsent
          ? unsent + " not sent"
          : early && "Certificate runs out " + day(early)
      }
    >
      <OrderFiles {...{ order, d, reload }} loaded={set} />
    </Fold>
  );
}
// On a stop of the run sheet: "Photos (2) · 1 not sent".
export function PhotosButton({ order, d, open }) {
  const unsent = useSending(order).length,
    n = known(order, d.files?.[order]);
  return (
    <button type="button" onClick={open}>
      <I.Camera size={16} /> Photos{n > 0 && " (" + n + ")"}
      {unsent > 0 && " · " + unsent + " not sent"}
    </button>
  );
}
// Photos known by their ids alone, small, and in full when pressed: the ones sent with an
// answer at checkout.
export function Pictures({ title, ids }) {
  const [look, show] = useState(null),
    [gone, lose] = useState([]),
    list = ids.filter((id) => !gone.includes(id));
  if (!list.length) return <small>The photos are not here any more.</small>;
  const name = (i) =>
    title + (list.length > 1 ? `, photo ${i + 1} of ${list.length}` : "");
  return (
    <div className="thumbs">
      {list.map((id, i) => (
        <button
          key={id}
          type="button"
          className="thumb"
          aria-label={"Open photo: " + name(i)}
          onClick={() => show(i)}
        >
          <img
            src={photoUrl(id, true)}
            alt=""
            loading="lazy"
            onError={() => lose((old) => [...old, id])}
          />
        </button>
      ))}
      {look != null && (
        <Look
          title={title}
          list={list.map((id, i) => ({ src: photoUrl(id), alt: name(i) }))}
          first={look}
          close={() => show(null)}
        />
      )}
    </div>
  );
}
// What the store shows a customer of their booking.
export function BookingFiles({ files, order }) {
  const kinds = kindsFor(useWords()),
    [look, show] = useState(null),
    photos = looks(files || [], kinds);
  if (!files?.length) return null;
  return (
    <section className="files">
      <h4>Photos and files</h4>
      {photos.length > 0 && (
        <div className="thumbs">
          {photos.map((v, i) => (
            <Thumb
              key={v.id}
              f={files.find((f) => f.id === v.id)}
              open={() => show(i)}
            />
          ))}
        </div>
      )}
      {files
        .filter((f) => f.pdf)
        .map((f) => (
          <a key={f.id} className="filePdf" href={photoUrl(f.id)} download>
            <I.FileText size={18} aria-hidden="true" />
            {f.name || kinds[f.kind]} (PDF)
          </a>
        ))}
      {look != null && (
        <Look
          title={"Booking #" + order}
          list={photos}
          first={look}
          close={() => show(null)}
        />
      )}
    </section>
  );
}

// ------------------------------------------------------------------ A question at checkout
// What the customer's own photos look like, by id: nobody can open them on the server before
// there is a booking.
const previews = new Map();
// The photos a customer adds to a question. `value` is {ids, later}, and `change` gets the
// next one, also when a photo arrives after this is gone from the page. Whoever cannot send a
// photo can say that they will send it later, which counts as an answer.
export function AnswerPhotos({
  store,
  label,
  required,
  value,
  change,
  max = 3,
}) {
  const ids = value?.ids || [],
    later = !!value?.later,
    // {key, file?, blob?, src?, note?}: on its way, or failed when there is a note.
    [rows, set] = useState([]),
    [tried, failed] = useState(false),
    [note, say] = useState(""),
    latest = useRef(ids);
  latest.current = ids;
  const update = (key, more) =>
      set((all) => all.map((t) => (t.key === key ? { ...t, ...more } : t))),
    drop = (t) => set((all) => all.filter((v) => v.key !== t.key)),
    put = (list) => {
      latest.current = list;
      change({ ids: list, later: false });
    };
  async function send(t) {
    update(t.key, { note: "" });
    let { blob, src } = t;
    try {
      if (!blob) {
        blob = await shrink(t.file);
        src = URL.createObjectURL(blob);
        update(t.key, { blob, src, file: null });
      }
      const { id } = await upload(blob, { purpose: "answer", store });
      previews.set(id, src);
      put([...latest.current, id]);
      drop(t);
    } catch (e) {
      failed(true);
      update(t.key, { note: e.message });
    }
  }
  async function add(files) {
    const room = max - ids.length - rows.length,
      left = files.length - room;
    say(
      left > 0
        ? `You can add ${max} photos here. ${left} ${left === 1 ? "was" : "were"} left out.`
        : "",
    );
    const next = files.slice(0, room).map((file) => ({ key: ++made, file }));
    set((all) => [...all, ...next]);
    for (const t of next) await send(t);
  }
  const room = ids.length + rows.length < max;
  return (
    <fieldset className="answerPhotos">
      <legend>
        {label}
        {!required && " (optional)"}
      </legend>
      {(ids.length > 0 || rows.length > 0) && (
        <div className="tiles">
          {ids.map((id, i) => (
            <div className="tile" key={id}>
              {previews.has(id) ? (
                <img src={previews.get(id)} alt={"Your photo " + (i + 1)} />
              ) : (
                <span className="tileNote">Photo added</span>
              )}
              <button
                type="button"
                className="away"
                aria-label={"Remove photo " + (i + 1)}
                onClick={() => put(ids.filter((v) => v !== id))}
              >
                <I.X />
              </button>
            </div>
          ))}
          {rows.map((t) => (
            <div
              className={"tile " + (t.note ? "failed" : "adding")}
              key={t.key}
            >
              {t.note ? (
                <div className="tileNote">
                  <b>Not added</b>
                  <button
                    type="button"
                    className="link"
                    onClick={() => send(t)}
                  >
                    Try again
                  </button>
                  <button
                    type="button"
                    className="link"
                    onClick={() => drop(t)}
                  >
                    Remove
                  </button>
                </div>
              ) : (
                <>
                  {t.src && <img src={t.src} alt="" />}
                  <span className="tileNote" role="status">
                    Adding…
                  </span>
                </>
              )}
            </div>
          ))}
        </div>
      )}
      <div className="row actions">
        {phone() && room && (
          <Pick take add={add}>
            <I.Camera /> Take photo
          </Pick>
        )}
        <Pick
          room={room}
          add={add}
          stop={
            rows.some((t) => !t.note)
              ? WAIT
              : required && !ids.length && !later
                ? "Add a photo."
                : ""
          }
        >
          <I.ImagePlus /> Choose photos
        </Pick>
      </div>
      <Reasons of={rows} />
      {note && <p role="status">{note}</p>}
      {(tried || later) && !ids.length && (
        <label className="check">
          <input
            type="checkbox"
            checked={later}
            onChange={(e) => change({ ids, later: e.target.checked })}
          />
          Send it later
        </label>
      )}
    </fieldset>
  );
}
