// Asks a route of the staff app, and gives its answer or an error to show. In a file of its
// own: whoever imports it from editor.jsx brings the whole text editor along, onto the store
// page too.
export async function ask(path, body) {
  const { r, result } = await reach(
    path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(60000),
        }
      : { cache: "no-store" },
  );
  if (!r.ok) throw Error(result.error);
  return result;
}
// The answer {r, result} of a route, or one sentence for everything that kept it from coming.
// A browser has words of its own for that ("Failed to fetch"), and what stands between Relay
// and the browser may answer with a page of its own instead of data.
export async function reach(path, options) {
  const lost = () => {
      throw Error(
        "Relay could not be reached. Check your connection, then try again.",
      );
    },
    r = await fetch(path, options).catch(lost),
    result = await r.json().catch(() => ({}));
  if (!r.ok && !result.error) lost();
  return { r, result };
}
