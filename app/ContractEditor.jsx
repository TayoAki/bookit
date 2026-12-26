// The owner's contracts: a full-screen list and editor. Built on Tiptap's free core and
// limited to what Relay's PDFs print (contract.js), so the page on screen is what the
// customer signs. Loaded only when opened, to keep the editor out of the storefront.
import { useEffect, useRef, useState } from "react";
import { Node, mergeAttributes } from "@tiptap/core";
import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import TextAlign from "@tiptap/extension-text-align";
import {
  Table,
  TableCell,
  TableHeader,
  TableRow,
} from "@tiptap/extension-table";
import * as I from "lucide-react";
import {
  CONTRACT_LIMITS,
  fieldsFor,
  startersFor,
  termsContract,
  usesFor,
} from "./contract";
import { ask } from "./ask";
import { Tools, fieldNode, useFullScreen } from "./editor";
import { CardHead, ListRow, PageHead } from "./parts";
import { useWords } from "./useWords";
import { worded } from "./words";
import "./contracts.css";

// Tables and page breaks sit between paragraphs only, never inside a list or a cell.
const extensionsFor = worded((our) => [
  StarterKit.configure({
    document: false,
    blockquote: false,
    code: false,
    codeBlock: false,
    link: false,
    heading: { levels: [1, 2, 3] },
  }),
  Node.create({ name: "doc", topNode: true, content: "(block|layout)+" }),
  TextAlign.configure({
    types: ["heading", "paragraph"],
    alignments: ["left", "center", "right"],
  }),
  Table.extend({ group: "layout" }).configure({ resizable: true }),
  TableRow,
  TableHeader,
  TableCell,
  fieldNode(fieldsFor(our)),
  Node.create({
    name: "pageBreak",
    group: "layout",
    atom: true,
    parseHTML: () => [{ tag: "div[data-page-break]" }],
    renderHTML: ({ HTMLAttributes }) => [
      "div",
      mergeAttributes(HTMLAttributes, { "data-page-break": "" }),
    ],
  }),
]);

const request = (body) => ask("/contract", body);
const usedIn = (c, our) => {
  const names = { agreement: `${our.booking} agreements`, quote: "quotes" };
  return c.uses.length
    ? "Prints in " + c.uses.map((k) => names[k]).join(" and ")
    : "Not in use";
};

export default function ContractEditor({ d, close }) {
  const our = useWords(),
    box = useRef(),
    dirty = useRef(false),
    saving = useRef(false),
    now = useRef({});
  const [list, set] = useState(null),
    [open, edit] = useState(null),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const space = d.workspace.space;
  const load = () => {
    fail("");
    request()
      .then((r) => set(r.contracts))
      .catch((e) => fail(e.message));
  };
  useEffect(load, []);
  useFullScreen(box, now);
  // Not while a save is on its way: its result would have nowhere to show.
  const mayLeave = () => {
    if (saving.current) return false;
    if (
      dirty.current &&
      !confirm("Leave without saving your changes to this contract?")
    )
      return false;
    dirty.current = false;
    return true;
  };
  const toList = () => {
    edit(null);
    load();
  };
  const back = () => mayLeave() && toList();
  const shut = () => history.back();
  now.current = { dirty, mayLeave, close, back: open && toList };
  const start = (name, body, uses = []) =>
    edit({ key: crypto.randomUUID(), name, body, uses });
  const change = async (c, op) => {
    wait(true);
    fail("");
    try {
      const r = await request({ op, space, id: c.id, rev: c.rev });
      set(r.contracts);
    } catch (e) {
      fail(e.message);
    } finally {
      wait(false);
    }
  };
  const terms = d.settings.terms?.trim();
  return (
    <dialog
      ref={box}
      className="contracts"
      aria-label="Contracts"
      // Escape is handled as a key, because a browser that has been refused a few times
      // closes the dialog by itself. If it is closed some other way, it comes back.
      onKeyDown={(e) => {
        if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
        e.preventDefault();
        (open ? back : shut)();
      }}
      onCancel={(e) => {
        e.preventDefault();
        (open ? back : shut)();
      }}
      onClose={() =>
        box.current && !box.current.open && box.current.showModal()
      }
    >
      {open ? (
        <Writer
          key={open.key}
          {...{ d, open, dirty, saving, back }}
          saved={(c) =>
            set((old) =>
              old.some((v) => v.id === c.id)
                ? old.map((v) => (v.id === c.id ? c : v))
                : [...old, c],
            )
          }
        />
      ) : (
        <>
          {/* The same bar as over a contract, with the way back at the same place. */}
          <div className="contractHead">
            <button className="contractBack" onClick={shut}>
              <I.ArrowLeft /> <span>Settings</span>
            </button>
          </div>
          <div className="contractList">
            <PageHead eyebrow="Paperwork" title="Contracts">
              Contracts print after the booking details in the agreements and
              quotes your {our.people} sign, in place of your {our.booking}{" "}
              terms. If more than one is in use, they print in this order.
            </PageHead>
            {error && (
              <p role="alert">
                {error} <button onClick={load}>Try again</button>
              </p>
            )}
            {!list && !error && <p role="status">Loading…</p>}
            {list?.length > 0 && (
              <article className="card">
                {list.map((c, i) => (
                  <ListRow
                    key={c.id}
                    icon={I.FileText}
                    title={c.name}
                    note={usedIn(c, our)}
                  >
                    <span className="contractDo">
                      <button
                        className="small"
                        onClick={() => edit({ ...c, key: c.id })}
                      >
                        Edit
                      </button>
                      <button
                        className="small"
                        onClick={() =>
                          start(
                            (c.name + " copy").slice(0, CONTRACT_LIMITS.name),
                            c.body,
                          )
                        }
                      >
                        Duplicate
                      </button>
                      {i > 0 && (
                        <button
                          className="small"
                          disabled={busy}
                          aria-label={"Print " + c.name + " earlier"}
                          title="Print earlier"
                          onClick={() => change(c, "earlier")}
                        >
                          <I.ArrowUp />
                        </button>
                      )}
                      <button
                        className="small danger"
                        disabled={busy}
                        onClick={() =>
                          confirm(
                            `Delete “${c.name}”? Documents already sent keep their text.`,
                          ) && change(c, "remove")
                        }
                      >
                        Delete
                      </button>
                    </span>
                  </ListRow>
                ))}
              </article>
            )}
            {list && (
              <article className="card">
                <CardHead
                  title="Start a contract"
                  note={`The ready-made contracts are examples, not legal advice. Have a lawyer check yours before ${our.people} sign it.`}
                />
                <div className="contractStarts">
                  {Object.entries(startersFor(our)).map(([k, v]) => (
                    <button key={k} onClick={() => start(v.name, v.body)}>
                      {v.name}
                    </button>
                  ))}
                  {terms && (
                    <button
                      onClick={() =>
                        start(`${our.Booking} terms`, termsContract(terms))
                      }
                    >
                      From your {our.booking} terms
                    </button>
                  )}
                  <button onClick={() => start("", null)}>Blank</button>
                </div>
              </article>
            )}
          </div>
        </>
      )}
    </dialog>
  );
}

function Writer({ d, open, dirty, saving, back, saved }) {
  const our = useWords(),
    edits = useRef(0);
  const [meta, setMeta] = useState({ name: open.name, uses: open.uses }),
    [known, know] = useState({ id: open.id, rev: open.rev }),
    [message, say] = useState(null), // { text, notes, bad }
    [busy, wait] = useState(""),
    [preview, show] = useState(null), // { url, notes }
    [order, pick] = useState("");
  const change = () => {
    dirty.current = true;
    edits.current++;
    say((m) => (m && !m.bad ? null : m));
  };
  const editor = useEditor({
    extensions: extensionsFor(our),
    content: open.body,
    immediatelyRender: false,
    autofocus: open.name ? false : undefined,
    editorProps: {
      attributes: {
        role: "textbox",
        "aria-multiline": "true",
        "aria-label": "Contract text",
        class: "contractPaper",
      },
    },
    onUpdate: change,
  });
  useEffect(() => () => preview && URL.revokeObjectURL(preview.url), [preview]);
  const orders = d.orders.filter(
      (o) => !["Canceled", "Archived"].includes(o.status),
    ),
    chosen = orders.find((o) => String(o.id) === order);
  const run = (what, job) => async () => {
    if (busy || !editor) return;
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
    const body = editor.getJSON(),
      at = edits.current;
    saving.current = true;
    try {
      const r = await request({
        op: "save",
        space: d.workspace.space,
        ...known,
        ...meta,
        body,
      });
      if (edits.current === at) dirty.current = false; // nothing typed meanwhile
      know({ id: r.contract.id, rev: r.contract.rev });
      saved(r.contract);
      say({
        text: r.contract.uses.length
          ? "Saved. New agreements and quotes use this version."
          : "Saved. Not in use yet: choose where it prints above.",
        notes: r.notes,
      });
    } finally {
      saving.current = false;
    }
  });
  const look = run("preview", async () => {
    const r = await request({
      op: "preview",
      space: d.workspace.space,
      order: chosen?.id,
      kind: chosen
        ? chosen.status === "Draft"
          ? "quote"
          : "agreement"
        : meta.uses.includes("quote") && !meta.uses.includes("agreement")
          ? "quote"
          : "agreement",
      body: editor.getJSON(),
    });
    const bytes = Uint8Array.from(atob(r.pdf), (c) => c.charCodeAt(0));
    show({
      url: URL.createObjectURL(new Blob([bytes], { type: "application/pdf" })),
      notes: r.notes,
    });
    say(null);
  });
  return (
    <div
      className="contractWriter"
      onKeyDown={(e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          save();
        }
      }}
    >
      <div className="contractHead ofContract">
        <button
          className="contractBack"
          disabled={busy === "save"}
          onClick={back}
        >
          <I.ArrowLeft /> <span>Contracts</span>
        </button>
        <input
          aria-label="Contract name"
          placeholder="Contract name"
          maxLength={CONTRACT_LIMITS.name}
          value={meta.name}
          onChange={(e) => {
            setMeta({ ...meta, name: e.target.value });
            change();
          }}
        />
        <span className="contractUses">
          <small>Print in</small>
          {Object.entries(usesFor(our)).map(([k, label]) => (
            <label className="check" key={k}>
              <input
                type="checkbox"
                checked={meta.uses.includes(k)}
                onChange={(e) => {
                  setMeta({
                    ...meta,
                    uses: e.target.checked
                      ? [...meta.uses, k]
                      : meta.uses.filter((v) => v !== k),
                  });
                  change();
                }}
              />
              {label}
            </label>
          ))}
        </span>
        <button className="primary" disabled={!!busy} onClick={save}>
          {busy === "save" ? "Saving…" : "Save"}
        </button>
      </div>
      {editor && <Tools editor={editor} fields={fieldsFor(our)} tables />}
      {message && (
        <div className="contractNote" role={message.bad ? "alert" : "status"}>
          {message.text}
          <Notes notes={message.notes} />
        </div>
      )}
      <div className="contractBody">
        <EditorContent className="contractDesk" editor={editor} />
        {preview && (
          <section aria-label="Preview">
            <div className="row between">
              <b>Preview</b>
              <span className="row">
                <a href={preview.url} target="_blank" rel="noreferrer">
                  Open in a new tab
                </a>
                <button aria-label="Close preview" onClick={() => show(null)}>
                  <I.X />
                </button>
              </span>
            </div>
            <Notes notes={preview.notes} />
            {/* A new frame each time, or Back would step through old previews. */}
            <iframe
              key={preview.url}
              src={preview.url + "#navpanes=0&view=FitH"}
              title="Contract preview"
            />
          </section>
        )}
      </div>
      <div className="contractFoot">
        <label className="box">
          Preview with
          <select value={order} onChange={(e) => pick(e.target.value)}>
            <option value="">A sample booking</option>
            {orders.map((o) => (
              <option key={o.id} value={o.id}>
                #{o.id} · {d.people.find((p) => p.id === o.c)?.name}
                {o.status === "Draft" ? " (quote)" : ""}
              </option>
            ))}
          </select>
        </label>
        <button disabled={!!busy} onClick={look}>
          {busy === "preview"
            ? "Preparing…"
            : preview
              ? "Update preview"
              : "Preview"}
        </button>
      </div>
    </div>
  );
}
const Notes = ({ notes }) =>
  notes?.length ? (
    <ul>
      {notes.map((v) => (
        <li key={v}>{v}</li>
      ))}
    </ul>
  ) : null;
