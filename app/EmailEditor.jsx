// One automatic email, as the owner rewrites it: subject, message and timing on one side
// and the email itself, filled in with a booking, on the other. Relay adds the booking
// details, the button and the unsubscribe link, so they show only in the preview.
import { useEffect, useRef, useState } from "react";
import { Node } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import * as I from "lucide-react";
import { kindsFor } from "./emails";
import { ask } from "./ask";
import { InsertField, Tools, fieldNode, useFullScreen } from "./editor";
import { useWords } from "./useWords";
import "./contracts.css";

const message = (fields) => [
  StarterKit.configure({
    blockquote: false,
    code: false,
    codeBlock: false,
    horizontalRule: false,
    link: false,
    heading: { levels: [2] },
  }),
  TextAlign.configure({
    types: ["heading", "paragraph"],
    alignments: ["left", "center", "right"],
  }),
  fieldNode(fields),
];
// A subject is one line of plain text and blanks.
const oneLine = (fields) => [
  Node.create({ name: "doc", topNode: true, content: "paragraph" }),
  StarterKit.configure({
    document: false,
    blockquote: false,
    bold: false,
    bulletList: false,
    code: false,
    codeBlock: false,
    hardBreak: false,
    heading: false,
    horizontalRule: false,
    italic: false,
    link: false,
    listItem: false,
    listKeymap: false,
    orderedList: false,
    strike: false,
    underline: false,
    trailingNode: false,
  }),
  fieldNode(fields),
];
const asLine = (content) => ({
  type: "doc",
  content: [{ type: "paragraph", content }],
});

// An announcement is written here too. It brings its own `title`, `when`, name of the page
// to go back to, extra fields (`extra`, given what to call after a change) with what they
// hold (`more`), and the operation that saves it. `saved` may return what to say then.
export default function EmailEditor({
  d,
  kind,
  setup,
  owner,
  close,
  saved,
  title,
  when,
  back = "Emails",
  extra,
  more,
  saveOp = "save",
}) {
  const known = kindsFor(useWords())[kind],
    box = useRef(),
    dirty = useRef(false),
    saving = useRef(false),
    edits = useRef(0),
    now = useRef({});
  const [timing, time] = useState(setup.timing),
    [skip, avoid] = useState(setup.skip),
    [edited, mark] = useState(setup.edited),
    [note, say] = useState(null), // { text, bad }
    [busy, wait] = useState(""),
    [order, pick] = useState(""),
    [view, show] = useState(null), // { subject, html }
    [turn, again] = useState(0);
  const mayLeave = () => {
    if (saving.current) return false;
    if (
      dirty.current &&
      !confirm("Leave without saving your changes to this email?")
    )
      return false;
    dirty.current = false;
    return true;
  };
  now.current = { dirty, mayLeave, close };
  useFullScreen(box, now);
  const shut = () => history.back();
  const change = () => {
    dirty.current = true;
    edits.current++;
    say(null);
    again((n) => n + 1);
  };
  const props = (label, className) => ({
    attributes: {
      role: "textbox",
      "aria-label": label,
      "aria-multiline": String(className === "mailText"),
      class: "contractPaper " + className,
    },
  });
  const subject = useEditor({
      extensions: oneLine(known.fields),
      content: asLine(setup.subject),
      immediatelyRender: false,
      editable: owner,
      editorProps: {
        ...props("Subject", "mailSubject"),
        handleKeyDown: (_, e) => e.key === "Enter",
      },
      onUpdate: change,
    }),
    body = useEditor({
      extensions: message(known.fields),
      content: setup.body,
      immediatelyRender: false,
      editable: owner,
      editorProps: props("Message", "mailText"),
      onUpdate: change,
    });
  const written = () => ({
    kind,
    space: d.workspace.space,
    subject: subject.getJSON().content[0].content || [],
    body: body.getJSON(),
    ...more,
  });
  // The preview follows the text, a moment after typing stops.
  useEffect(() => {
    if (!subject || !body) return;
    let stale = false;
    const timer = setTimeout(
      () =>
        ask("/emails", {
          op: "preview",
          ...written(),
          order: Number(order) || undefined,
        }).then(
          (v) => !stale && show(v),
          (e) => !stale && say({ text: e.message, bad: true }),
        ),
      view ? 500 : 0,
    );
    return () => {
      stale = true;
      clearTimeout(timer);
    };
  }, [turn, order, !!subject, !!body]);
  const run = (what, job) => async () => {
    if (busy || !subject || !body) return;
    wait(what);
    try {
      await job();
    } catch (e) {
      say({ text: e.message, bad: true });
    } finally {
      wait("");
    }
  };
  const save = run("save", async () => {
    saving.current = true;
    try {
      const at = edits.current,
        all = await ask("/emails", {
          op: saveOp,
          ...written(),
          timing: known.timing && timing,
          skip,
        }),
        text = saved(all);
      mark(true);
      if (edits.current === at) dirty.current = false; // nothing typed meanwhile
      say({
        text:
          text ||
          (all.kinds[kind].on
            ? "Saved. The next one uses this wording."
            : "Saved. This email is off, so nothing goes out until you switch it on."),
      });
    } finally {
      saving.current = false;
    }
  });
  const reset = run("reset", async () => {
    if (!confirm("Go back to Relay's wording? Yours will be lost.")) return;
    const all = await ask("/emails", {
        op: "reset",
        kind,
        space: d.workspace.space,
      }),
      own = all.kinds[kind];
    subject.commands.setContent(asLine(own.subject), { emitUpdate: false });
    body.commands.setContent(own.body, { emitUpdate: false });
    dirty.current = false;
    saved(all);
    mark(false);
    again((n) => n + 1);
    say({ text: "This email has Relay's wording again." });
  });
  const test = run("test", async () => {
    const r = await ask("/emails", {
      op: "test",
      ...written(),
      order: Number(order) || undefined,
    });
    say({ text: r.message });
  });
  const orders = d.orders.filter((o) => o.status !== "Draft").slice(0, 200);
  return (
    <dialog
      ref={box}
      className="contracts mailEditor"
      aria-label={title || known.name}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.nativeEvent.isComposing) {
          e.preventDefault();
          shut();
        }
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          if (owner) save();
        }
      }}
      onCancel={(e) => {
        e.preventDefault();
        shut();
      }}
      onClose={() =>
        box.current && !box.current.open && box.current.showModal()
      }
    >
      <div className="contractWriter">
        <div className="contractHead">
          <button disabled={busy === "save"} onClick={shut}>
            <I.ArrowLeft /> {back}
          </button>
          <div className="grow">
            <h2>{title || known.name}</h2>
            <small>{when || known.when}</small>
          </div>
          {owner && (
            <button className="primary" disabled={!!busy} onClick={save}>
              {busy === "save" ? "Saving…" : "Save"}
            </button>
          )}
        </div>
        {note && (
          <div className="contractNote" role={note.bad ? "alert" : "status"}>
            {note.text}
          </div>
        )}
        <div className="mailBody">
          <div className="mailWrite">
            {known.timing && (
              <div className="mailTiming">
                <b>Send it</b>
                {Object.entries(known.timing).map(([k, v]) => (
                  <label key={k}>
                    <input
                      type="number"
                      inputMode="numeric"
                      aria-label={v.unit + " " + v.text}
                      min={v.min}
                      max={v.max}
                      disabled={!owner}
                      value={timing[k]}
                      onChange={(e) => {
                        time({
                          ...timing,
                          [k]:
                            e.target.value === ""
                              ? ""
                              : Math.trunc(Number(e.target.value)),
                        });
                        change();
                      }}
                    />
                    {timing[k] === 1 ? v.unit.replace(/s$/, "") : v.unit}{" "}
                    {v.text}
                  </label>
                ))}
              </div>
            )}
            {known.skip !== undefined && (
              <label>
                Skip bookings that mention
                <input
                  maxLength={300}
                  disabled={!owner}
                  value={skip}
                  onChange={(e) => {
                    avoid(e.target.value);
                    change();
                  }}
                />
                <small>
                  Words for events that do not come back every year, with commas
                  between them. Relay looks at the order’s tags, notes, answers
                  and custom fields.
                </small>
              </label>
            )}
            {known.hint && <small>{known.hint}</small>}
            {extra?.(change)}
            <div className="mailLine">
              <b>Subject</b>
              {owner && subject && (
                <InsertField
                  editor={subject}
                  fields={known.fields}
                  label="Insert a booking detail in the subject"
                />
              )}
            </div>
            <EditorContent editor={subject} />
            <div className="mailLine">
              <b>Message</b>
            </div>
            {owner && body && (
              <Tools editor={body} fields={known.fields} mail />
            )}
            <EditorContent editor={body} />
            <small>
              {known.offer
                ? "Relay adds the button, your postal address and the unsubscribe link below your message."
                : "Relay adds the booking details, any amount due and the button below your message."}
            </small>
            {owner && edited && saveOp === "save" && (
              <button disabled={!!busy} onClick={reset}>
                Go back to Relay’s wording
              </button>
            )}
          </div>
          <section aria-label="Preview">
            <div className="mailLine">
              <b>Preview</b>
              {!["welcome", "cart", "news"].includes(kind) && (
                <select
                  aria-label="Preview with"
                  value={order}
                  onChange={(e) => pick(e.target.value)}
                >
                  <option value="">With a sample booking</option>
                  {orders.map((o) => (
                    <option key={o.id} value={o.id}>
                      With #{o.id} · {d.people.find((p) => p.id === o.c)?.name}
                    </option>
                  ))}
                </select>
              )}
              <button disabled={!!busy} onClick={test}>
                <I.Send /> {busy === "test" ? "Sending…" : "Send me a test"}
              </button>
            </div>
            {view && (
              <>
                <p className="mailFrom">
                  <b>{d.settings.name}</b>
                  <span>{view.subject}</span>
                </p>
                {/* A new frame each time: changing the page inside one would add a step
                    to the browser's history, and Back would go there first. */}
                <iframe
                  key={view.html}
                  srcDoc={view.html}
                  sandbox=""
                  title="Email preview"
                />
              </>
            )}
          </section>
        </div>
      </div>
    </dialog>
  );
}
