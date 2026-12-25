// The small parts that every screen is made of.
import * as I from "lucide-react";

export const initials = (n) =>
  n
    ?.split(" ")
    .map((w) => w[0])
    .slice(0, 2)
    .join("");
export function Logo() {
  return (
    <div className="logo">
      <svg viewBox="0 0 36 32" width="34" aria-hidden="true">
        <path
          fill="currentColor"
          d="M0 29 14 3h8L8 29zm12 0L26 3h8L20 29zm12 0 5-9 6 9z"
        />
      </svg>
      Relay
    </div>
  );
}
export const Avatar = ({ person }) => (
  <span className="avatar">{initials(person.name)}</span>
);
export function Empty({ children, action, text = "Clear filters" }) {
  return (
    <div className="empty">
      <I.Inbox />
      <div>{children}</div>
      {action && <button onClick={action}>{text}</button>}
    </div>
  );
}
