import { useWords } from "./useWords";
// What kind of thing an item is. The three choices are stored as two facts: `service` (no
// stock is counted), fixed once the item exists, and `keep` (it never comes back).
export default function ItemType({ x, patch }) {
  const our = useWords(),
    kinds = {
      rental: "It comes back",
      keep: `${our.Person} keeps it`,
      service: "Service",
    },
    kind = x.keep ? "keep" : x.service ? "service" : "rental";
  return (
    <label>
      Product type
      <select
        value={kind}
        onChange={(e) => {
          const keep = e.target.value === "keep",
            // Most things made for one event have no stock to count.
            service = x.id ? !!x.service : keep || e.target.value === "service";
          patch({
            keep,
            service,
            // Balloons do not cost more for a longer party.
            ...(keep &&
            !x.plan &&
            !x.template &&
            (x.basis || "Daily") === "Daily"
              ? { basis: "Fixed" }
              : {}),
            ...(e.target.value === "service" ? { visible: false } : {}),
          });
        }}
      >
        {Object.entries(kinds).map(([k, label]) => (
          <option
            key={k}
            value={k}
            disabled={
              !!x.id &&
              ((k === "rental" && !!x.service) ||
                (k === "service" && !x.service))
            }
          >
            {label}
          </option>
        ))}
      </select>
    </label>
  );
}
// Whether something the customer keeps comes off a shelf or is made for each order.
export function KeptStock({ x, patch }) {
  return (
    <>
      <p>
        Never collected or returned. An order with only items like this is done
        once it is handed over.
      </p>
      {!x.id && (
        <label className="check">
          <input
            type="checkbox"
            checked={!!x.service}
            onChange={(e) => patch({ service: e.target.checked })}
          />
          Made for each order, so there is no stock to count
        </label>
      )}
    </>
  );
}
