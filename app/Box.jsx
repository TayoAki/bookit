// A field as the checkout has them: its small label and what is typed stand in one box. `fault`
// is what is wrong with it, said below. `at` is the name steps.js has for the field, and `add`
// stands at its end. The field itself is `children`, or an input made of what else is given.
import { cloneElement, useId } from "react";

export default function Box({
  label,
  fault,
  at,
  note,
  add,
  children,
  ...input
}) {
  const id = useId(),
    field = children || <input {...input} />,
    about = [
      field.props["aria-describedby"],
      note && id + "note",
      fault && id + "fault",
    ].filter(Boolean);
  return (
    <div className="boxed" data-at={at}>
      <label className={"box" + (fault ? " wrong" : "")}>
        <span>{label}</span>
        {cloneElement(field, {
          "aria-invalid": fault ? true : field.props["aria-invalid"],
          "aria-describedby": about.join(" ") || undefined,
        })}
        {add}
      </label>
      {note && <small id={id + "note"}>{note}</small>}
      {fault && (
        <p id={id + "fault"} className="fault">
          {fault}
        </p>
      )}
    </div>
  );
}
