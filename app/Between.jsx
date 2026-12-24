// Two date boxes that say what they go by: "Dates from … until …".
export default function Between({ children, start, end, from, until }) {
  return (
    <div className="dates">
      <label>
        {children}{" "}
        <input
          type="date"
          value={start}
          onChange={(e) => from(e.target.value)}
        />
      </label>
      <label>
        until{" "}
        <input
          type="date"
          value={end}
          onChange={(e) => until(e.target.value)}
        />
      </label>
    </div>
  );
}
