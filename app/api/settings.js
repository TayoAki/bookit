import { accountText, defaultsFor } from "../templates.js";
import { words } from "../words.js";
// On until a store switches them off, in the form as well.
export const accountRules = (s) => ({
  registration: s.registration ?? true,
  verify: s.verify ?? true,
});
// The settings form sends only what somebody changed in it (`only`). The rest is filled in
// here as it is saved now, so that nobody puts back what somebody else changed meanwhile.
export function wholeForm({ settings, mail }, b) {
  if (!b.only) return b;
  const our = words(settings),
    // These keep their value when they are not sent (mutate).
    {
      questions,
      quotes,
      sections,
      limit,
      words: own,
      crews,
      miles,
      taxDelivery,
      ...s
    } = settings,
    { setup, travel, clean } = s.times || {},
    now = {
      ...s,
      amount: s.amount || 0,
      deliveryFee: s.deliveryFee || 0,
      ...accountRules(s),
      taxRate: s.tax || 0,
      areas: JSON.stringify(s.areas || []),
      setupTime: setup,
      travelTime: travel,
      cleanTime: clean,
    };
  for (let i = 0; i < 7; i++) now["day" + i] = !s.week || s.week.includes(i);
  Object.keys(defaultsFor(our)).forEach((kind, i) => {
    [now["subject" + i], now["body" + i]] = accountText(mail, kind, our);
  });
  return { ...now, ...b };
}
