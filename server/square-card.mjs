// The card "Card payments" on the Connections page, as connections.mjs explains a card.
export const cardPayments = {
  name: "Card payments",
  shown: () => false,
  view: async () => ({ state: "off", line: "" }),
  ops: {},
};
