export const destinations = ["Quote", "Contract", "Invoice", "Packing slip"];
export function PrintedFields({ order, kind }) {
  return order.fields
    ?.filter((f) => !kind || f.show.includes(kind))
    .map((f, i) => (
      <p key={i} style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>
        <b>{f.label}</b> · {f.value}
      </p>
    ));
}
export function Fields({ rows, update }) {
  return (
    <>
      <div className="row between">
        <b>Order information</b>
        <button
          type="button"
          onClick={() =>
            update([
              ...rows,
              { label: "", type: "Short text", value: "", show: [] },
            ])
          }
        >
          Add field
        </button>
      </div>
      {rows.map((f, i) => {
        const change = (delta) =>
          update(rows.map((v, j) => (i === j ? { ...v, ...delta } : v)));
        const props = {
          value: f.value,
          onChange: (e) => change({ value: e.target.value }),
          maxLength: 1500,
        };
        return (
          <article className="part" key={i}>
            <div className="two">
              <label>
                Custom field label
                <input
                  required
                  value={f.label}
                  maxLength={150}
                  onChange={(e) => change({ label: e.target.value })}
                />
              </label>
              <label>
                Data type
                <select
                  value={f.type}
                  onChange={(e) => change({ type: e.target.value, value: "" })}
                >
                  {[
                    "Short text",
                    "Long text",
                    "Date",
                    "Address",
                    "Phone number",
                  ].map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Value
              {["Address", "Long text"].includes(f.type) ? (
                <textarea {...props} />
              ) : (
                <input
                  type={
                    f.type === "Date"
                      ? "date"
                      : f.type === "Phone number"
                        ? "tel"
                        : "text"
                  }
                  {...props}
                />
              )}
            </label>
            <small>Show on</small>
            <div className="two">
              {destinations.map((k) => (
                <label key={k} className="check">
                  <input
                    type="checkbox"
                    checked={f.show.includes(k)}
                    onChange={(e) =>
                      change({
                        show: e.target.checked
                          ? [...f.show, k]
                          : f.show.filter((v) => v !== k),
                      })
                    }
                  />
                  {k}
                </label>
              ))}
            </div>
            <button
              type="button"
              onClick={() => update(rows.filter((_, j) => i !== j))}
            >
              Remove field
            </button>
          </article>
        );
      })}
    </>
  );
}
