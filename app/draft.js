// An order that somebody is typing survives a reload in that tab. It is kept nowhere else, and
// only for the person who typed it: closing or saving the order ends it, and so does signing
// in as somebody else.
const place = "relay-order",
  by = (d) => d.workspace.space + " " + d.workspace.email;
// `m` is the dialog, `x` what is typed in it, and `was` the order it changes as it was then.
// `lost` is a save of it that got no answer: it may be there after the reload.
export function keepOrder(d, m, x, was, lost) {
  try {
    const sent = lost && {
      b: lost.b,
      last: Math.max(0, ...lost.was.orders.map((o) => o.id)),
    };
    sessionStorage.setItem(
      place,
      JSON.stringify({ by: by(d), m, x, was, sent }),
    );
  } catch {
    // Without room for it, a reload loses it as it did before.
  }
}
export function dropOrder() {
  try {
    sessionStorage.removeItem(place);
  } catch {}
}
export function keptOrder(d) {
  try {
    const kept = JSON.parse(sessionStorage.getItem(place));
    if (kept?.by === by(d)) return kept;
  } catch {}
  dropOrder();
}
