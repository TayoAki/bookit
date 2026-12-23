// Next calls this once, when the web service starts.
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs")
    (await import("./server/checks.mjs")).saySettings();
}
