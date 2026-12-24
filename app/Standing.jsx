// The end of the trial or the plan (server/standing.mjs): owners read it all along on
// Overview, and everybody on every page once nothing can be saved any more.
export default function Standing({ d: { workspace } }) {
  const v = workspace.standing;
  if (!v) return null;
  return (
    <p className={v.over ? "danger" : v.soon ? "payNote warnNote" : ""}>
      <b>{v.title}.</b> {v.text}{" "}
      {workspace.kind === "Owner" ? (
        <a href="/console#Subscription">Open Subscription</a>
      ) : (
        "An owner can do that under Business."
      )}
    </p>
  );
}
// What visitors read instead of a store whose plan ended.
export function Closed({ name, email, phone }) {
  return (
    <>
      <h1>{name}</h1>
      <p role="status">
        We are not taking bookings here right now.
        {(email || phone) &&
          " Have you booked with us already, or would you like to? Contact us."}
      </p>
      {email && (
        <p>
          <a href={"mailto:" + email}>{email}</a>
        </p>
      )}
      {phone && (
        <p>
          <a href={"tel:" + phone.replace(/[^\d+]/g, "")}>{phone}</a>
        </p>
      )}
    </>
  );
}
