const units = { Hours: 60, Days: 1440, Weeks: 10080 };
const minute = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const stamp = (day, t) => (Date.parse(day) * 1) / 60000 + minute(t || "00:00");
const day = (i) => (((i + 4) % 7) + 7) % 7;
const check = (ok, message) => {
  if (!ok) throw Object.assign(Error(message), { status: 400 });
};
// Whether staying longer than the last tier costs nothing more and nobody said that it should.
export const endless = (p) =>
  p.basis === "Tiered" && !p.plan?.extra?.amount && !p.plan?.extra?.free;
export function cleanPlan(raw = {}, basis) {
  const amount = (n) => {
    check(
      Number.isInteger(n) && n >= 0 && n <= 10000000,
      "Check your pricing amount.",
    );
    return n;
  };
  const period = (r) => {
    check(
      Object.hasOwn(units, r.unit) &&
        Number.isInteger(r.count) &&
        r.count > 0 &&
        r.count <= 10000,
      "Enter a positive tier duration.",
    );
    return {
      count: r.count,
      unit: r.unit,
      amount: amount(r.amount),
      label: String(r.label || "").slice(0, 70),
    };
  };
  const validTime = (t) => /^([01]\d|2[0-3]):[0-5]\d$/.test(t);
  const plan = {};
  if (basis === "Tiered") {
    const tiers = (raw.tiers || []).map(period);
    check(
      tiers.length > 0 && tiers.length <= 40,
      "Add at least one price tier.",
    );
    let last = 0;
    for (const t of tiers) {
      let n = t.count * units[t.unit];
      check(
        n > last && t.amount > 0,
        "Tiers need positive prices and increasing durations.",
      );
      last = n;
    }
    plan.tiers = tiers;
    // Longer for nothing more has to be meant (`free`): left at 0, months cost a week.
    const { free, ...extra } = raw.extra || {
      count: 1,
      unit: "Days",
      amount: 0,
    };
    plan.extra = period(extra);
    if (!plan.extra.amount) {
      check(
        free,
        "Say what it costs to keep it longer than the last tier, or tick that it costs nothing more.",
      );
      plan.extra.free = true;
    }
  }
  for (const k of ["pickupFull", "pickupFree", "returnFull", "returnFree"])
    if (raw[k]) {
      check(validTime(raw[k]), "Invalid cutoff.");
      plan[k] = raw[k];
    }
  if (raw.skip?.length)
    plan.skip = [0, 1, 2, 3, 4, 5, 6].filter((n) => raw.skip.includes(n));
  if (raw.rules?.length) {
    check(raw.rules.length <= 32, "Use up to 32 adjustments.");
    plan.rules = raw.rules.map((r) => {
      const item = {
        name: String(r.name || "").slice(0, 80),
        pct: Number(r.pct),
        compound: !!r.compound,
        lower: Number(r.lower || 0),
        upper: Number(r.upper || 0),
        mode: r.mode,
      };
      check(
        item.pct >= -100 &&
          item.pct <= 1000 &&
          item.lower >= 0 &&
          item.upper >= 0 &&
          (!item.upper || item.upper > item.lower),
        "Check the percentage or duration limits.",
      );
      check(
        ["Overlap", "Within", "Spans"].includes(r.mode),
        "Invalid overlap type.",
      );
      if (r.weekly) {
        item.weekly = true;
        item.days = [0, 1, 2, 3, 4, 5, 6].filter((n) => r.days?.includes(n));
        check(item.days.length, "Select a weekday.");
      } else {
        const a = String(r.start),
          b = String(r.end);
        check(
          [a, b].every(
            (t) =>
              /^\d{4}-\d\d-\d\d$/.test(t) && Number.isFinite(Date.parse(t)),
          ) && a <= b,
          "Check the adjustment dates.",
        );
        item.start = a;
        item.end = b;
        if (r.fromTime) {
          check(validTime(r.fromTime), "Check the start time.");
          item.fromTime = r.fromTime;
        }
        if (r.toTime) {
          check(validTime(r.toTime), "Check the end time.");
          item.toTime = r.toTime;
        }
        check(
          stamp(b, r.toTime) + (r.toTime ? 0 : 1440) > stamp(a, r.fromTime),
          "End the adjustment after it starts.",
        );
      }
      return item;
    });
  }
  return Object.keys(plan).length ? plan : null;
}
export function charge(line, o) {
  const p = line.plan || {},
    a = stamp(o.start, o.timed && o.fromTime),
    b = stamp(o.end, o.timed && o.toTime);
  if (!(b > a) || b - a > 366 * 1440) return 0;
  let first = a,
    last = b;
  if (o.timed) {
    if (p.pickupFull && o.fromTime < p.pickupFull)
      first = Math.floor(a / 1440) * 1440;
    if (p.pickupFree && o.fromTime > p.pickupFree)
      first = (Math.floor(a / 1440) + 1) * 1440;
    if (p.returnFull && o.toTime > p.returnFull)
      last = (Math.floor(b / 1440) + 1) * 1440;
    if (p.returnFree && o.toTime < p.returnFree)
      last = Math.floor(b / 1440) * 1440;
  }
  const parts = [];
  let length = 0;
  for (let i = Math.floor(first / 1440); i * 1440 < last; i++) {
    if (p.skip?.includes(day(i))) continue;
    const n = Math.min(last, (i + 1) * 1440) - Math.max(first, i * 1440);
    length += n;
    parts.push([i, n]);
  }
  if (length <= 0) return 0;
  let base =
    line.rate *
    (line.basis === "Fixed"
      ? 1
      : Math.ceil(
          length / ({ Hourly: 60, Weekly: 10080 }[line.basis] || 1440),
        ));
  if (line.basis === "Tiered") {
    const list = p.tiers || [],
      t = list.find((v) => v.count * units[v.unit] >= length),
      end = list.at(-1);
    if (!end) return 0;
    base = t
      ? t.amount
      : end.amount +
        Math.ceil(
          (length - end.count * units[end.unit]) /
            (p.extra.count * units[p.extra.unit]),
        ) *
          p.extra.amount;
  }
  let price = base;
  for (const r of p.rules || []) {
    if (
      (r.lower && b - a <= r.lower * 60) ||
      (r.upper && b - a >= r.upper * 60)
    )
      continue;
    const s = stamp(r.start, r.fromTime),
      e = stamp(r.end, r.toTime) + (r.toTime ? 0 : 1440);
    const covered = parts.reduce(
      (n, [i, m]) =>
        n +
        (r.weekly
          ? r.days.includes(day(i))
            ? m
            : 0
          : Math.max(
              0,
              Math.min(last, (i + 1) * 1440, e) - Math.max(first, i * 1440, s),
            )),
      0,
    );
    if (
      !covered ||
      (r.mode === "Spans" && covered !== length) ||
      (r.mode === "Within" && !r.weekly && (s < a || e > b))
    )
      continue;
    price +=
      (((r.compound ? price : base) * r.pct) / 100) *
      (r.mode === "Overlap" ? covered / length : 1);
  }
  return Math.round(Math.max(0, price)) * line.qty;
}
export function library(list) {
  check(Array.isArray(list) && list.length <= 60, "Use up to 60 templates.");
  const ids = new Set();
  return list.map((t) => {
    const id = String(t.id),
      name = String(t.name || "")
        .slice(0, 100)
        .trim();
    check(
      name && id && !ids.has(id),
      "Each template needs its own name and ID.",
    );
    ids.add(id);
    return { name, id, plan: cleanPlan(t.plan, "Tiered") };
  });
}
export function assignTemplate(p, templates) {
  if (!p.template) return;
  const t = templates.find((v) => v.id === p.template);
  check(t, "Detach the template from its products before deleting it.");
  const scale = (r) => ({
    ...r,
    amount: Math.round((r.amount * p.rate) / 10000),
  });
  p.plan = {
    ...t.plan,
    tiers: t.plan.tiers.map(scale),
    extra: scale(t.plan.extra),
  };
  p.basis = "Tiered";
}
export function sharedRules(list) {
  const ids = new Set();
  return list.map((v) => {
    const id = String(v.id),
      name = String(v.name || "")
        .trim()
        .slice(0, 100);
    check(id && name && !ids.has(id), "Name each pricing ruleset.");
    ids.add(id);
    return { name, id, plan: cleanPlan(v.plan || {}, "Daily") };
  });
}
export function assignRules(p, list) {
  if (!p.ruleset) return;
  const v = list.find((v) => v.id === p.ruleset);
  check(v, "Detach this ruleset from linked products before deleting it.");
  const { tiers, extra } = p.plan || {};
  p.plan = tiers ? { tiers, extra, ...v.plan } : v.plan;
}
