// Asks a route of the staff app, and gives its answer or an error to show. In a file of its
// own: whoever imports it from editor.jsx brings the whole text editor along, onto the store
// page too.
export async function ask(path, body) {
  const lost =
    "Relay could not be reached. Check your connection, then try again.";
  const r = await fetch(
    path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(60000),
        }
      : { cache: "no-store" },
  ).catch(() => {
    throw Error(lost);
  });
  const result = await r.json().catch(() => ({}));
  if (!r.ok) throw Error(result.error || lost);
  return result;
}
