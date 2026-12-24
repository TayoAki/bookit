// The end of a trial or a plan: what the store's people read about it in Relay, and the
// emails its owners get a week and a day ahead and once it is over.
import { hash, mail } from "./db.mjs";
import { plans, valid } from "./commercial.mjs";
import { ownerEmails } from "./jobs.mjs";
import { clock, longDay } from "./letters.mjs";
const DAY = 86400000;
// Null while nothing ends. `at` is when it does or did, where that is known, and `tab` the
// part of Business where something can be done about it.
export function standing(w) {
  if (w.suspended)
    return {
      over: true,
      title: "Relay has suspended your store",
      text: "It takes no bookings and nothing can be changed. Everything you entered is still here. Ask us about it under Support.",
      tab: "Support",
    };
  const over = !valid(w),
    unpaid = ["past_due", "unpaid"].includes(w.state),
    trial = w.state === "trialing",
    // With a card at Stripe a trial goes on as a plan.
    at = +new Date(
      (unpaid ? w.grace : trial ? !w.subscription && w.trial : 0) ||
        w.config.planEnds ||
        0,
    ),
    known = at > 0 && over === at <= Date.now();
  if (!over && (w.state === "internal" || !known)) return null;
  const items = w.items ?? w.data.products?.length,
    most = plans[w.plan][1],
    day = known && longDay(clock(w, at).today),
    what = trial ? "Your free trial" : "Your Relay plan",
    many = over && items > most,
    title = many
      ? `Your ${w.plan} plan takes up to ${most} items`
      : unpaid && !over
        ? "Your payment for Relay did not go through"
        : what + (over ? " ended" : " ends") + (day ? " on " + day : "");
  return {
    over,
    title,
    // What it means and what to do now.
    text: over
      ? "Your store takes no bookings and nothing can be changed until " +
        (many
          ? `you choose a larger one. You have ${items} items.`
          : unpaid
            ? "it is paid."
            : "you choose a plan.") +
        " Everything you entered is still here."
      : unpaid
        ? `Pay by ${day}, or your store stops taking bookings.`
        : "Choose a plan before then, or your store stops taking bookings.",
    soon: known && at - Date.now() < 7 * DAY,
    tab: "Subscription",
    ...(known ? { at } : {}),
  };
}
// Each of them once. What was over long before Relay sent these is no news any more.
export async function tellStanding(c, w) {
  const s = standing(w),
    left = s?.at - Date.now(),
    step =
      left > 7 * DAY || !(left > -3 * DAY)
        ? ""
        : left > DAY
          ? "week"
          : left > 0
            ? "day"
            : "over";
  if (!step || w.suspended) return;
  for (const email of await ownerEmails(c, w.id))
    await mail(
      c,
      w.id,
      email,
      w.data.settings.name + " · " + s.title,
      `${s.title}. ${s.text}\n\n${process.env.RELAY_ORIGIN}/console#Subscription`,
      [w.id, "plan", s.at, step, hash(email)].join("/"),
    );
}
