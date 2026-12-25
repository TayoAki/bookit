// The staff's pages, in the order of the menu. The first group is what a day is made of; what
// belongs to the store and its connections follows in a group of its own.
export const daily = [
  "Overview",
  "Orders",
  "Schedule",
  "Delivery run",
  "Inventory",
  "Customers",
  "Reports",
  "Documents",
  "Automations",
  "Settings",
];
export const setup = [
  "Storefront",
  "Emails",
  "Coupons",
  "Visitors",
  "Connections",
];
// The page that an address such as #Orders names. A browser writes a space as %20.
export const pageIn = (hash) =>
  [...daily, ...setup].find((n) =>
    ["#" + n, "#" + encodeURI(n)].includes(hash),
  ) || "Overview";
