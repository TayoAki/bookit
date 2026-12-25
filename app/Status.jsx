// How an order stands: in words, as a pill, and which dialogs can still change it.
import { isLate, notHanded, returnable } from "./lib";
import { quoteText, waiting } from "./quotes";

export const labels = {
  Out: "Checked out",
  Requested: "Requested",
  Reserved: "Reserved",
  Draft: "Draft",
  Returned: "Returned",
  Canceled: "Canceled",
  Archived: "Archived",
};
// Where an order has to be for each dialog that changes it. After that there is nothing left
// to save in it.
const during = {
  "Edit order": ["Draft", "Requested", "Reserved"],
  "Cancel order": ["Draft", "Requested", "Reserved"],
  "Check out": ["Reserved"],
  "Mark delivered": ["Reserved"],
  "Not handed over": ["Out", "Returned"],
  "Change the return": ["Out"],
  "Count back in": ["Out", "Returned"],
  "Add a charge": ["Out", "Returned"],
  "Lower the price": ["Out", "Returned"],
};
export const tooLate = (dialog, o) =>
  !(during[dialog.split(" #")[0]] || [o.status]).includes(o.status);
// An order with nothing to bring back is done once it is handed over.
export const statusText = (o) =>
  o.status === "Returned" && !returnable(o)
    ? "Done"
    : o.declined
      ? "Declined"
      : quoteText(o) || labels[o.status];
// What the list of orders can be narrowed to beside their status.
export const quoteFilters = {
  "Quote requests": (o) => waiting(o),
  "Quotes sent": (o) => /^Quote (sent|out of date|accepted)/.test(quoteText(o)),
};
const kinds = {
  Requested: "warn",
  Reserved: "violet",
  Out: "warn",
  Returned: "good",
};
// The color of that: `bad` for what is late, `warn` where the store has something to do.
export const statusKind = (o) =>
  isLate(o)
    ? "bad"
    : waiting(o) || notHanded(o) || /accepted|out of date/.test(quoteText(o))
      ? "warn"
      : /^Quote sent/.test(quoteText(o))
        ? "violet"
        : (!o.declined && kinds[o.status]) || "quiet";
export default function Status({ o }) {
  return (
    <span className={"status pill " + statusKind(o)}>
      {notHanded(o) ? "Hand-over not marked" : statusText(o)}
      {isLate(o) ? " · Late" : ""}
    </span>
  );
}
