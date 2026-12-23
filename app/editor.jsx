// What the contract editor and the email editor share: the blanks Relay fills in, the
// formatting buttons, and a full-screen dialog that asks before losing unsaved text.
import { useEffect } from "react";
import { Node } from "@tiptap/core";
import { useEditorState } from "@tiptap/react";
import * as I from "lucide-react";
import { pushStep } from "./here";

export async function ask(path, body) {
  const lost =
    "Relay could not be reached. Check your connection, then try again.";
  const r = await fetch(
    path,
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

// A blank that Relay fills in from the booking.
export const fieldNode = (fields) =>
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
          Object.hasOwn(fields, el.getAttribute("data-field")) && null,
      },
    ],
    renderHTML: ({ node, HTMLAttributes }) => [
      "span",
      HTMLAttributes,
      fields[node.attrs.name] || "",
    ],
    renderText: ({ node }) => fields[node.attrs.name] || "",
  });
export const InsertField = ({ editor, fields, label }) => (
  <select
    aria-label={label || "Insert a booking detail"}
    value=""
    onChange={(e) => {
      // In the style of the text around it, which carries on after it.
      const { storedMarks, selection } = editor.state,
        marks = storedMarks || selection.$from.marks();
      editor
        .chain()
        .focus()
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
    {Object.entries(fields).map(([k, label]) => (
      <option key={k} value={k}>
        {label}
      </option>
    ))}
  </select>
);

// Opens `box` over everything and gives it its own place in the browser's history, so Back
// asks about unsaved text, then goes to the list (`back`, if there is one), then closes.
// Closing always goes through here. `now.current` holds { dirty, mayLeave, back, close }.
export function useFullScreen(box, now) {
  useEffect(() => {
    const el = box.current;
    el.showModal();
    const leaving = (e) => now.current.dirty.current && e.preventDefault();
    window.addEventListener("beforeunload", leaving);
    const here = location.href,
      stay = () => pushStep(null, here);
    stay();
    const went = () => {
      const { mayLeave, back, close } = now.current;
      if (!mayLeave()) return stay();
      if (!back || location.href !== here) return close();
      stay();
      back();
    };
    window.addEventListener("popstate", went);
    return () => {
      window.removeEventListener("beforeunload", leaving);
      window.removeEventListener("popstate", went);
      el.close();
    };
  }, []);
}

// The formatting buttons over a document. `tables` adds what only a printed page can hold,
// and `mail` leaves one size of heading.
export function Tools({ editor, fields, tables, mail }) {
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
      merge: !!tables && e.can().mergeCells(),
      split: !!tables && e.can().splitCell(),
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
        {!mail && <option value="1">Title</option>}
        <option value="2">Heading</option>
        {!mail && <option value="3">Small heading</option>}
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
      {tables && (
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
      )}
      <InsertField editor={editor} fields={fields} />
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
