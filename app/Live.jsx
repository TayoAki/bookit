// The state of the store in the head of the office. A press opens the store as visitors see it, or
// before it is published as the owner may look at it.
export function stateOf(d) {
  const { standing, privateStore } = d.workspace;
  if (standing?.over)
    return {
      text: standing.tab === "Support" ? "Suspended" : "No plan",
      kind: "bad",
      why: standing.title + ". Visitors cannot book.",
    };
  if (privateStore)
    return {
      text: "Not published",
      kind: "quiet",
      why: "Only you see your store until you publish it.",
    };
  if (!d.settings.open)
    return {
      text: "Store paused",
      kind: "warn",
      why: "Visitors cannot book until you switch bookings on again.",
    };
  return { text: "Store live", kind: "good", why: "Visitors can book." };
}
export default function Live({ d }) {
  const { text, kind, why } = stateOf(d),
    { slug, privateStore } = d.workspace;
  return (
    <a
      className={"pill live " + kind}
      href={"/?store=" + slug + (privateStore ? "&preview" : "")}
      target="_blank"
      rel="noreferrer"
      title={why + " Open your store."}
    >
      <i aria-hidden="true" />
      {text}
      <span className="offscreen">. {why} Open your store.</span>
    </a>
  );
}
