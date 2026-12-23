// Talks to the Umami that the operator runs beside Relay (UMAMI_URL, UMAMI_API_KEY), which
// counts the visits to stores. No visitor and no store ever sees it.
export const stats = () =>
  !!(process.env.UMAMI_URL && process.env.UMAMI_API_KEY);

async function call(path, { method = "GET", body, signal, ms = 5000 } = {}) {
  const limit = AbortSignal.timeout(ms),
    r = await fetch(process.env.UMAMI_URL.replace(/\/+$/, "") + "/api" + path, {
      method,
      headers: {
        Authorization: "Bearer " + process.env.UMAMI_API_KEY,
        ...(body && { "Content-Type": "application/json" }),
      },
      body: body && JSON.stringify(body),
      redirect: "error",
      signal: signal ? AbortSignal.any([signal, limit]) : limit,
    }),
    said = await r.json().catch(() => undefined);
  if (!r.ok)
    throw Object.assign(Error("Umami answered " + r.status), {
      code: r.status,
      said: JSON.stringify(said || ""),
    });
  // A proxy's own page in between is no answer. null is one: Umami has no such website.
  if (said === undefined) throw Error("Umami did not answer in JSON");
  return said;
}
const site = (id) => "/websites/" + id;

// One website for each store. Umami takes the id we give it, so asking twice makes one.
export async function addSite(id, slug, o) {
  try {
    await call("/websites", {
      ...o,
      method: "POST",
      // Umami wants a domain. It is never opened, and never compared with where visits were.
      body: { id, name: slug, domain: slug + ".example" },
    });
  } catch (e) {
    if (e.code !== 400 || !/already in use/i.test(e.said)) throw e;
  }
}
export async function dropSite(id, o) {
  try {
    await call(site(id), { ...o, method: "DELETE" });
  } catch (e) {
    // Umami answers 500 for a website it does not have, also when it deleted it before and
    // the answer was lost.
    if (!(e.code >= 400) || (await call(site(id), o)) !== null) throw e;
  }
}
// `ip` and `userAgent` stand for the visitor: Umami makes its own scrambled id from them.
export async function record(list, o) {
  const { errors, details } = await call("/batch", {
    ms: 3000,
    ...o,
    method: "POST",
    body: list.map((payload) => ({ type: "event", payload })),
  });
  if (errors)
    throw Object.assign(Error("Umami refused a visit"), {
      code: "refused",
      // An Umami that began anew does not have our websites.
      unknown: JSON.stringify(details).includes("Website not found"),
    });
}

// Everything the Visitors page shows about one period, or an error when any of it is missing.
export async function read(id, { from, to, zone, events }) {
  const ask = (path, q = {}) =>
      call(
        site(id) +
          path +
          "?" +
          new URLSearchParams({ startAt: from, endAt: to, ...q }),
      ),
    list = async (type) =>
      (await ask("/metrics", { type, limit: 200 })).map((v) => ({
        name: String(v.x ?? ""),
        n: Number(v.y) || 0,
      })),
    [all, days, paths, sites, campaigns, devices, now, ...seen] =
      await Promise.all([
        ask("/stats"),
        ask("/pageviews", { unit: "day", timezone: zone }),
        list("path"),
        list("referrer"),
        list("utmSource"),
        list("device"),
        ask("/active"),
        ...events.map((event) => ask("/events/stats", { event })),
      ]);
  return {
    visitors: Number(all.visitors) || 0,
    before: Number(all.comparison?.visitors) || 0,
    // By the store's own day, as "2026-12-22".
    days: new Map(
      (days.sessions || []).map((v) => [
        String(v.x).slice(0, 10),
        Number(v.y) || 0,
      ]),
    ),
    paths,
    sites,
    campaigns,
    devices,
    now: Number(now.visitors ?? now.x) || 0,
    events: Object.fromEntries(
      events.map((name, i) => [name, Number(seen[i].data?.visitors) || 0]),
    ),
  };
}
