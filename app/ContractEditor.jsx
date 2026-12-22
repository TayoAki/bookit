// The owner's contracts: a full-screen list and editor. Built on Tiptap's free core and
// limited to what Relay's PDFs print (contract.js), so the page on screen is what the
// customer signs. Loaded only when opened, to keep the editor out of the storefront.
import { useEffect, useRef, useState } from "react";
import { Node, mergeAttributes } from "@tiptap/core";
import { EditorContent, useEditor, useEditorState } from "@tiptap/react";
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
  contractFields,
  contractStarters,
  contractUses,
  termsContract,
} from "./contract";
import "./contracts.css";

// Tables and page breaks sit between paragraphs only, never inside a list or a cell.
const extensions = [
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
  // A blank that Relay fills in from the booking.
  Node.create({
    name: "field",
    group: "inline",
    inline: true,
    atom: true,
    addAttributes: () => ({
      name: {
        parseHTML: (el) => el.getAttribute("data-field"),
        renderHTML: ({ name }) => ({ "data-field": name }),
      },
    }),
    parseHTML: () => [
      {
        tag: "span[data-field]",
        getAttrs: (el) =>
          Object.hasOwn(contractFields, el.getAttribute("data-field")) && null,
      },
    ],
    renderHTML: ({ node, HTMLAttributes }) => [
      "span",
      HTMLAttributes,
      contractFields[node.attrs.name] || "",
    ],
    renderText: ({ node }) => contractFields[node.attrs.name] || "",
  }),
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
];

async function request(body) {
  const lost =
    "Relay could not be reached. Check your connection, then try again.";
  const r = await fetch(
    "/contract",
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(60000),
        }
      : { cache: "no-store" },
  ).catch(() => {
    throw Error(lost);
  });
  const result = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(result.error || lost);
  return result;
}
const usedIn = (c) =>
  c.uses.length
    ? "Prints in " +
      c.uses.map((k) => contractUses[k].toLowerCase()).join(" and ")
    : "Not in use";

export default function ContractEditor({ d, close }) {
  const box = useRef(),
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
  useEffect(() => {
    const el = box.current;
    el.showModal();
    load();
    const leaving = (e) => dirty.current && e.preventDefault();
    window.addEventListener("beforeunload", leaving);
    // The editor has its own place in the browser's history, so Back asks about unsaved
    // text, then goes to the list, then closes. Closing always goes through here.
    const here = location.href,
      stay = () => history.pushState(null, "", here);
    stay();
    const went = () => {
      const { open, close } = now.current;
      if (!mayLeave()) return stay();
      if (!open || location.href !== here) return close();
      stay();
      toList();
    };
    window.addEventListener("popstate", went);
    return () => {
      window.removeEventListener("beforeunload", leaving);
      window.removeEventListener("popstate", went);
      el.close();
    };
  }, []);
  now.current = { open, close };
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
        <div className="contractList">
          <div className="row between">
            <h2>Contracts</h2>
            <button aria-label="Close" onClick={shut}>
              <I.X />
            </button>
          </div>
          <p>
            Contracts print after the booking details in the agreements and
            quotes your customers sign, in place of your rental terms. If more
            than one is in use, they print in this order.
          </p>
          {error && (
            <p role="alert">
              {error} <button onClick={load}>Try again</button>
            </p>
          )}
          {!list && !error && <p role="status">Loading…</p>}
          {list?.map((c, i) => (
            <div className="line row between" key={c.id}>
              <span className="grow">
                <b>{c.name}</b>
                <small>{usedIn(c)}</small>
              </span>
              <button onClick={() => edit({ ...c, key: c.id })}>Edit</button>
              <button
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
                  disabled={busy}
                  aria-label={"Print " + c.name + " earlier"}
                  title="Print earlier"
                  onClick={() => change(c, "earlier")}
                >
                  <I.ArrowUp />
                </button>
              )}
              <button
                className="danger"
                disabled={busy}
                onClick={() =>
                  confirm(
                    `Delete “${c.name}”? Documents already sent keep their text.`,
                  ) && change(c, "remove")
                }
              >
                Delete
              </button>
            </div>
          ))}
          {list && (
            <>
              <h3>Start a contract</h3>
              <div className="row actions">
                {Object.entries(contractStarters).map(([k, v]) => (
                  <button key={k} onClick={() => start(v.name, v.body)}>
                    {v.name}
                  </button>
                ))}
                {terms && (
                  <button
                    onClick={() => start("Rental terms", termsContract(terms))}
                  >
                    From your rental terms
                  </button>
                )}
                <button onClick={() => start("", null)}>Blank</button>
              </div>
              <small>
                The ready-made contracts are examples, not legal advice. Have a
                lawyer check yours before customers sign it.
              </small>
            </>
          )}
        </div>
      )}
    </dialog>
  );
}

function Writer({ d, open, dirty, saving, back, saved }) {
  const edits = useRef(0);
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
    extensions,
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
      <div className="contractHead">
        <button disabled={busy === "save"} onClick={back}>
          <I.ArrowLeft /> Contracts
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
        <span className="row">
          <small>Print in</small>
          {Object.entries(contractUses).map(([k, label]) => (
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
      {editor && <Tools editor={editor} />}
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
            <iframe
              src={preview.url + "#navpanes=0&view=FitH"}
              title="Contract preview"
            />
          </section>
        )}
      </div>
      <div className="contractFoot">
        <label>
          <small>Preview with</small>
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

function Tools({ editor }) {
  const on = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive("bold"),
      italic: e.isActive("italic"),
      underline: e.isActive("underline"),
      strike: e.isActive("strike"),
      bulletList: e.isActive("bulletList"),
      orderedList: e.isActive("orderedList"),
      left:
        !e.isActive({ textAlign: "center" }) &&
        !e.isActive({ textAlign: "right" }),
      center: e.isActive({ textAlign: "center" }),
      right: e.isActive({ textAlign: "right" }),
      block: e.isActive("heading")
        ? String(e.getAttributes("heading").level)
        : "0",
      table: e.isActive("table"),
      nested: e.isActive("table") || e.isActive("listItem"),
      merge: e.can().mergeCells(),
      split: e.can().splitCell(),
      undo: e.can().undo(),
      redo: e.can().redo(),
    }),
  });
  const go = () => editor.chain().focus();
  const tool = (label, Icon, act, { pressed, disabled } = {}) => (
    <button
      key={label}
      type="button"
      title={label}
      aria-label={label}
      aria-pressed={pressed}
      disabled={disabled}
      // Keeps the selection in the text.
      onMouseDown={(e) => e.preventDefault()}
      onClick={() => act(go()).run()}
    >
      {Icon ? <Icon /> : label}
    </button>
  );
  return (
    <div className="contractTools" role="toolbar" aria-label="Formatting">
      <select
        aria-label="Text style"
        value={on.block}
        onChange={(e) => {
          const level = Number(e.target.value);
          (level ? go().setHeading({ level }) : go().setParagraph()).run();
        }}
      >
        <option value="0">Text</option>
        <option value="1">Title</option>
        <option value="2">Heading</option>
        <option value="3">Small heading</option>
      </select>
      <span>
        {tool("Bold", I.Bold, (c) => c.toggleBold(), { pressed: on.bold })}
        {tool("Italic", I.Italic, (c) => c.toggleItalic(), {
          pressed: on.italic,
        })}
        {tool("Underline", I.Underline, (c) => c.toggleUnderline(), {
          pressed: on.underline,
        })}
        {tool("Strikethrough", I.Strikethrough, (c) => c.toggleStrike(), {
          pressed: on.strike,
        })}
      </span>
      <span>
        {tool("Bullet list", I.List, (c) => c.toggleBulletList(), {
          pressed: on.bulletList,
        })}
        {tool("Numbered list", I.ListOrdered, (c) => c.toggleOrderedList(), {
          pressed: on.orderedList,
        })}
      </span>
      <span>
        {tool("Align left", I.AlignLeft, (c) => c.unsetTextAlign(), {
          pressed: on.left,
        })}
        {tool("Align center", I.AlignCenter, (c) => c.setTextAlign("center"), {
          pressed: on.center,
        })}
        {tool("Align right", I.AlignRight, (c) => c.setTextAlign("right"), {
          pressed: on.right,
        })}
      </span>
      <span>
        {tool(
          "Table",
          I.Table,
          (c) => c.insertTable({ rows: 3, cols: 2, withHeaderRow: true }),
          { disabled: on.nested },
        )}
        {tool("Line", I.Minus, (c) => c.setHorizontalRule())}
        {tool(
          "Page break",
          I.SeparatorHorizontal,
          (c) => c.insertContent({ type: "pageBreak" }),
          { disabled: on.nested },
        )}
      </span>
      <select
        aria-label="Insert a booking detail"
        value=""
        onChange={(e) => {
          // In the style of the text around it, which carries on after it.
          const { storedMarks, selection } = editor.state,
            marks = storedMarks || selection.$from.marks();
          go()
            .insertContent({
              type: "field",
              attrs: { name: e.target.value },
              marks: marks.map((m) => m.toJSON()),
            })
            .run();
        }}
      >
        <option value="" disabled>
          Insert booking detail…
        </option>
        {Object.entries(contractFields).map(([k, label]) => (
          <option key={k} value={k}>
            {label}
          </option>
        ))}
      </select>
      <span>
        {tool("Undo", I.Undo2, (c) => c.undo(), { disabled: !on.undo })}
        {tool("Redo", I.Redo2, (c) => c.redo(), { disabled: !on.redo })}
      </span>
      {on.table && (
        <div role="group" aria-label="Table">
          {tool("Add row", null, (c) => c.addRowAfter())}
          {tool("Add column", null, (c) => c.addColumnAfter())}
          {tool("Delete row", null, (c) => c.deleteRow())}
          {tool("Delete column", null, (c) => c.deleteColumn())}
          {tool("Heading row", null, (c) => c.toggleHeaderRow())}
          {tool("Merge cells", null, (c) => c.mergeCells(), {
            disabled: !on.merge,
          })}
          {tool("Split cell", null, (c) => c.splitCell(), {
            disabled: !on.split,
          })}
          {tool("Delete table", null, (c) => c.deleteTable())}
        </div>
      )}
    </div>
  );
}
