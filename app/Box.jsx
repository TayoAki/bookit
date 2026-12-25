// A field as the checkout has them: its small label and what is typed stand in one box. `fault`
// is what is wrong with it, said below. `at` is the name steps.js has for the field. The field
// itself is `children`, or an input made of what else is given. It has the look of Field in
// parts.jsx, and tells a screen reader what stands below it.
import { cloneElement, useId } from "react";

export default function Box({ label, fault, at, note, children, ...input }) {
  const id = useId(),
    field = children || <input {...input} />,
    about = [
      field.props["aria-describedby"],
      note && id + "note",
      fault && id + "fault",
    ].filter(Boolean);
  return (
    <div className="fieldWith" data-at={at}>
      <label className={"box" + (fault ? " wrong" : "")}>
        {label}
        {cloneElement(field, {
          "aria-invalid": fault ? true : field.props["aria-invalid"],
          "aria-describedby": about.join(" ") || undefined,
        })}
      </label>
      {note && <small id={id + "note"}>{note}</small>}
      {fault && (
        <small id={id + "fault"} className="fault">
          {fault}
        </small>
      )}
    </div>
  );
}
