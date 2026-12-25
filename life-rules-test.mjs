// What happens to an order between its door and its bill (app/lib.js, app/ops.js): late,
// handed over late, back in part, another end, a charge that comes later, and what the store
// is short of. Through the running app: life-test.py.
import assert from "node:assert/strict";
import {
  billRows,
  blocked,
  currencySign,
  depositStands,
  ended,
  freeFrom,
  handedOver,
  holding,
  isLate,
  lateBy,
  left,
  markedLate,
  notHanded,
  openBalance,
  shutAt,
  stillLines,
  tax,
  total,
  unwaive,
  waive,
} from "./app/lib.js";
import {
  askAnyway,
  clashes,
  init,
  moneyDay,
  operate,
  priceForm,
  priceOrder,
  putOn,
  setStatus,
  shortages,
  withEnd,
  withoutCharge,
} from "./app/ops.js";

const product = (id, x = {}) => ({
    id,
    name: "Item " + id,
    rate: 1000,
    basis: "Day",
    stock: 1,
    ...x,
  }),
  order = (id, start, end, x = {}) => ({
    id,
    c: 1,
    status: "Reserved",
    start,
    end,
    lines: [{ id: 1, qty: 1, rate: 1000, basis: "Day", name: "Item 1" }],
    payments: [],
    paid: 0,
    tax: 0,
    ...x,
  }),
  timed = (from, to) => ({ timed: true, fromTime: from, toTime: to }),
  // A store at a moment, as the server hands it to an operation.
  store = (now, orders, x = {}) => {
    const d = {
      settings: { currency: "USD", ...x.settings },
      people: [{ id: 1, name: "Ava Stone" }],
      products: x.products || [product(1)],
      orders,
      blocks: x.blocks || [],
      coupons: x.coupons || [],
    };
    init(d);
    return Object.defineProperties(d, {
      now: { value: now },
      today: { value: now.slice(0, 10) },
    });
  },
  says = (f, ...words) =>
    assert.throws(f, (e) => {
      for (const w of words)
        assert.ok(e.message.includes(w), `“${e.message}” lacks “${w}”`);
      return true;
    });

// ---- Late: from the minute it was due, or the day after without a time
{
  const o = { ...order(1, "2027-05-10", "2027-05-10"), status: "Out" },
    at = { ...o, ...timed("10:00", "14:00") };
  assert.equal(isLate(o, "2027-05-10T23:59"), false);
  assert.equal(isLate(o, "2027-05-11T00:00"), true);
  assert.equal(isLate(at, "2027-05-10T13:59"), false);
  assert.equal(isLate(at, "2027-05-10T14:00"), true);
  assert.equal(
    isLate({ ...at, status: "Returned" }, "2027-05-12T00:00"),
    false,
  );
  // A page of the store goes by what the server says, not by the visitor's clock.
  assert.equal(isLate({ ...at, late: true }, "2027-05-09T00:00"), true);
  assert.equal(lateBy(at, "2027-05-10T13:00"), "");
  assert.equal(lateBy(at, "2027-05-10T15:30"), "1 hour 30 minutes");
  assert.equal(lateBy(at, "2027-05-12T16:20"), "2 days 2 hours");
  assert.equal(lateBy(o, "2027-05-11T09:00"), "1 day");
  // Late today is away until it is counted in: nobody can book it for this evening.
  const d = store("2027-05-10T14:05", [at]),
    evening = timed("18:00", "20:00"),
    free = (d) =>
      left(d, d.products[0], "2027-05-10", "2027-05-10", null, evening);
  assert.equal(free(d), 0);
  assert.equal(free(store("2027-05-10T13:55", [at])), 1);
}
// ---- Never marked as handed over
{
  const o = order(1, "2027-05-10", "2027-05-12");
  assert.equal(notHanded(o, "2027-05-10T20:00"), false);
  assert.equal(notHanded(o, "2027-05-11T00:00"), true);
  assert.equal(notHanded({ ...o, status: "Out" }, "2027-05-11T00:00"), false);

  // From the day before until any day after, and no earlier.
  const early = store("2027-05-08T12:00", [o]);
  says(
    () => setStatus(early, early.orders[0], "Out"),
    "can be marked from Sun, May 9",
  );
  for (const [now, late] of [
    ["2027-05-09T18:00", false],
    ["2027-05-12T12:00", false],
    ["2027-06-20T12:00", true],
  ]) {
    const d = store(now, [structuredClone(o)]),
      [v] = d.orders;
    setStatus(d, v, "Out");
    assert.equal(v.status, "Out");
    assert.equal(markedLate(v), late, now);
    // Then it comes back as usual.
    setStatus(d, v, "Returned", undefined, { rows: [], priced: true });
    assert.equal(v.status, "Returned");
    const { out, back } = handedOver(v);
    assert.ok(out && back);
  }
}
// ---- Nothing here to hand over: which order has it
{
  const d = store("2027-05-10T09:00", [
    { ...order(134, "2027-05-01", "2027-05-09"), status: "Out" },
    order(141, "2027-05-10", "2027-05-12"),
  ]);
  says(
    () => setStatus(d, d.orders[1], "Out"),
    "Item 1: this order needs 1, and you have 0 here.",
    "#134 (Ava Stone, ",
  );
  // Over since yesterday: it was with this customer before the other one got it.
  const past = store("2027-05-10T09:00", [
    { ...order(141, "2027-05-08", "2027-05-12"), status: "Out" },
    order(134, "2027-05-01", "2027-05-07"),
  ]);
  setStatus(past, past.orders[1], "Out");
  assert.equal(past.orders[1].status, "Out");
}
// ---- Not handed over after all
{
  const kept = product(2, { stock: 5, keep: true }),
    d = store(
      "2027-05-10T09:00",
      [
        order(1, "2027-05-10", "2027-05-12", {
          lines: [
            { id: 1, qty: 1, rate: 1000 },
            { id: 2, qty: 3, rate: 100, keep: true },
          ],
        }),
      ],
      { products: [product(1), kept] },
    ),
    [o] = d.orders,
    before = structuredClone(o);
  setStatus(d, o, "Out");
  assert.equal(kept.stock, 2);
  setStatus(d, o, "Reserved");
  assert.equal(kept.stock, 5);
  assert.deepEqual(
    { ...o, handoffs: undefined },
    { ...before, handoffs: undefined },
  );
  assert.equal(o.handoffs.length, 0);
  setStatus(d, o, "Out");
  setStatus(d, o, "Returned", undefined, {
    rows: [{ id: 1, qty: 1, amount: 0 }],
    priced: true,
  });
  says(() => setStatus(d, o, "Reserved"), "unavailable");
}
// ---- Counted back in, with pieces still out
{
  const d = store(
      "2027-05-12T15:00",
      [
        order(1, "2027-05-10", "2027-05-11", {
          status: "Out",
          lines: [{ id: 1, qty: 10, rate: 1000, basis: "Day", name: "Chair" }],
        }),
      ],
      { products: [product(1, { stock: 10 })] },
    ),
    [o] = d.orders,
    count = (rows, still) =>
      setStatus(d, o, "Returned", undefined, { rows, still, priced: true }),
    here = () => left(d, d.products[0], "2027-05-12", "2027-05-13"),
    before = total(o);
  says(() => count([{ id: 1, qty: 4, amount: 0 }], [{ id: 1, qty: 7 }]), "");
  count([{ id: 1, qty: 1, amount: 500 }], [{ id: 1, qty: 3 }]);
  assert.equal(o.status, "Out");
  assert.deepEqual(
    stillLines(o).map((l) => l.qty),
    [3],
  );
  // One is gone for good and charged for, three are away, six are back.
  assert.equal(here(), 6);
  assert.equal(total(o), before + 500);
  assert.ok(isLate(o, d.now));
  count([{ id: 1, qty: 1, amount: 500 }], []);
  assert.equal(o.status, "Returned");
  assert.equal(o.lines[0].still, undefined);
  assert.equal(here(), 9);
  assert.equal(total(o), before + 500);
}
// ---- What the store is short of
{
  const orders = [
      order(1, "2027-05-20", "2027-05-21"),
      order(2, "2027-05-20", "2027-05-22"),
      // Over, off, or never booked: they need nothing.
      order(3, "2027-05-01", "2027-05-02"),
      order(4, "2027-05-20", "2027-05-21", { status: "Canceled" }),
      order(5, "2027-05-20", "2027-05-21", { status: "Draft" }),
    ],
    d = store("2027-05-10T09:00", orders);
  assert.deepEqual(
    shortages(d).map((v) => [v.o.id, v.have]),
    [
      [1, 0],
      [2, 0],
    ],
  );
  d.products[0].stock = 2;
  assert.deepEqual(shortages(d), []);
  // One that should be back by now is not there for whoever comes next, and the store hears of
  // that the day before.
  d.products[0].stock = 1;
  for (const [start, short] of [
    ["2027-05-10", [8]],
    ["2027-05-11", [8]],
    ["2027-05-12", []],
  ]) {
    d.orders = [
      { ...order(7, "2027-05-05", "2027-05-09"), status: "Out" },
      order(8, start, "2027-05-13"),
    ];
    assert.deepEqual(
      shortages(d).map((v) => v.o.id),
      short,
      start,
    );
  }
}
// ---- Fewer than the bookings need: asked once, with their list
{
  const d = store("2027-05-10T09:00", [
      order(1, "2027-05-20", "2027-05-21"),
      { ...order(2, "2027-05-08", "2027-05-12"), status: "Out" },
    ]),
    [p] = d.products,
    none = { products: [{ ...p, stock: 0 }] };
  let e;
  try {
    askAnyway(d, none, p, {});
  } catch (v) {
    e = v;
  }
  assert.equal(e?.status, 409);
  assert.deepEqual(
    e.more.clash.map((v) => v.id),
    [1, 2],
  );
  assert.match(
    e.more.clash[0].text,
    /^#1 \(Ava Stone, .*needs 1 × Item 1, with 0 left for it$/,
  );
  askAnyway(d, none, p, { anyway: true });
  // More of it, or as many as before, is nobody's trouble.
  askAnyway(d, { products: [{ ...p, stock: 3 }] }, p, {});
  // What was short before is not asked about again.
  const was = store(
    "2027-05-10T09:00",
    [order(1, "2027-05-20", "2027-05-21")],
    none,
  );
  askAnyway(was, { products: [{ ...p, stock: 0, name: "New" }] }, p, {});
}
// ---- Downtime: its last day is included, and what was saved before keeps what it meant
{
  const d = store("2027-05-10T09:00", []),
    on = (day) =>
      left(d, d.products[0], day, day, null, timed("09:00", "17:00")),
    add = (x) =>
      operate(d, { op: "blocks", name: "Repair", product: 1, qty: 1, ...x });
  add({ start: "2027-05-12", end: "2027-05-13" });
  assert.deepEqual(
    ["2027-05-11", "2027-05-12", "2027-05-13", "2027-05-14"].map(on),
    [1, 0, 0, 1],
  );
  assert.equal(freeFrom(d.blocks[0]), "2027-05-14");
  d.blocks = [
    {
      id: 1,
      start: "2027-05-12",
      end: "2027-05-13",
      lines: [{ id: 1, qty: 1 }],
    },
  ];
  assert.deepEqual(["2027-05-12", "2027-05-13"].map(on), [0, 1]);
  // One day is enough, no day is not, and a number is needed.
  d.blocks = [];
  add({ start: "2027-05-12", end: "2027-05-12" });
  says(() => add({ start: "2027-05-14", end: "2027-05-13" }), "valid dates");
  says(
    () => add({ start: "2027-05-20", end: "2027-05-20", qty: 0 }),
    "how many",
  );
  says(
    () => add({ start: "2027-05-20", end: "2027-05-20", qty: 2 }),
    "You have 1 × Item 1",
  );
}
// ---- Longer cleaning time and closed days: saved, and the bookings in the way are named
{
  const near = [
      order(1, "2027-05-20", "2027-05-20", timed("08:00", "12:00")),
      order(2, "2027-05-20", "2027-05-20", timed("13:00", "17:00")),
      order(3, "2027-05-23", "2027-05-24"),
    ],
    was = store("2027-05-10T09:00", near),
    after = (settings) => store("2027-05-10T09:00", near, { settings });
  assert.deepEqual(clashes(was, after({})), []);
  assert.deepEqual(
    clashes(was, after({ times: { clean: 120 } })).map((v) => v.id),
    [1, 2],
  );
  assert.deepEqual(clashes(was, after({ times: { clean: 30 } })), []);
  const shut = clashes(
    was,
    after({ closed: "2027-05-24", reopen: "2027-05-26" }),
  );
  assert.deepEqual(
    shut.map((v) => v.id),
    [3],
  );
  assert.match(shut[0].text, /return on Mon, May 24, when you are closed$/);
}
// ---- Another end
{
  const make = (x = {}) =>
      store("2027-05-11T09:00", [
        order(1, "2027-05-10", "2027-05-12", { status: "Out", tax: 10, ...x }),
      ]),
    d = make({ paid: 2200, payments: [{ amount: 2200 }] }),
    [o] = d.orders;
  assert.equal(total(o), 2200);
  // Two days cost 20.00, five cost 50.00, and 10 percent tax each.
  assert.equal(total(withEnd(d, o, "2027-05-15")), 5500);
  operate(d, { op: "extend", id: 1, end: "2027-05-15" });
  assert.equal(o.end, "2027-05-15");
  assert.equal(openBalance(o), 3300);
  // Earlier never pays back by itself.
  says(
    () =>
      operate(make({ paid: 2200 }), { op: "extend", id: 1, end: "2027-05-11" }),
    "$11",
    "$22 is paid",
    "Refund $11 first",
  );
  const same = make({ paid: 2200 });
  operate(same, { op: "extend", id: 1, end: "2027-05-11", keep: true });
  assert.equal(total(same.orders[0]), 2200);
  // The price stayed although the end moved. Taken back, or changed once more, the order never
  // comes to less than what its new time costs, or than the price that stayed.
  {
    const v = make(),
      [o] = v.orders,
      to = (day, keep) => {
        operate(v, { op: "extend", id: 1, end: "2027-05-" + day, keep });
        return total(o);
      };
    assert.deepEqual(
      [
        to(15, true),
        to(12),
        to(15, true),
        to(14),
        to(11),
        to(15, true),
        to(17),
        to(12),
      ],
      // Five days for the price of two, back to two, the same again and four, one day, five
      // for the price of one, two days on top, and two for the price of one.
      [2200, 2200, 2200, 2200, 1100, 1100, 3300, 1100],
    );
    // The other way round: back early at the full price, and out again until the first end.
    const w = make(),
      back = (day, keep) => {
        operate(w, { op: "extend", id: 1, end: "2027-05-" + day, keep });
        return total(w.orders[0]);
      };
    assert.deepEqual([back(11, true), back(12), back(13)], [2200, 2200, 3300]);
    assert.equal(w.orders[0].stay, undefined);
    assert.equal(w.orders[0].adjust || 0, 0);
    // A charge for later and a refund that is not owed again stay what they are.
    const x = make({ tax: 0, paid: 2000, payments: [{ amount: 2000 }] }),
      [p] = x.orders,
      ext = (day, keep) =>
        operate(x, { op: "extend", id: 1, end: "2027-05-" + day, keep });
    ext(15, true);
    operate(x, { op: "charge", id: 1, name: "Cleaning", amount: 700 });
    p.payments.push({ amount: -500 });
    p.paid -= 500;
    waive(p, p.payments[1]);
    assert.equal(total(p), 2200);
    ext(12);
    assert.deepEqual([total(p), p.adjust, p.stay], [2200, -500, undefined]);
    // Handed over by mistake: the order is reserved again, and what is changed in it then
    // follows the same rule on the page and on the server (carryPrice).
    ext(15, true);
    const form = { ...p, end: "2027-05-12" };
    assert.equal(total(priceForm(x, form, p).now), 2200);
    assert.equal(total(priceForm(x, { ...p }, p).now), 2200);
    // Twice as many of the item: twice the price that stayed.
    form.lines = [{ ...p.lines[0], qty: 2 }];
    form.end = p.end;
    assert.equal(total(priceForm(x, form, p).now), 4200);
  }
  // A discount in percent grows along, a fixed one does not.
  const cut = (x) => {
    const v = make({ tax: 0, ...x });
    operate(v, { op: "extend", id: 1, end: "2027-05-14" });
    return total(v.orders[0]);
  };
  assert.equal(cut({ discount: 200 }), 3600);
  assert.equal(cut({ discount: 200, fixedMode: true, fixed: 200 }), 3800);
  // Exactly as it was priced: the coupon that the order was booked with is off its items and
  // not off the delivery, whatever the store did with that coupon since, and a charge that
  // came later has no discount. Four hours cost 60.00, seven 105.00.
  {
    const SPRING15 = {
        id: 1,
        name: "SPRING15",
        kind: "Percentage",
        value: 1500,
        minimum: 5000,
        scope: "All products",
        ids: [],
        enabled: true,
        end: "2027-05-10",
      },
      o = order(1, "2027-05-10", "2027-05-10", {
        ...timed("10:00", "14:00"),
        status: "Requested",
        tax: undefined,
        code: "SPRING15",
        fee: 2500,
        feeName: "Delivery",
        delivery: true,
        lines: [
          { id: 1, qty: 1, rate: 1500, basis: "Hourly", name: "Bounce house" },
        ],
      }),
      v = store("2027-05-10T13:00", [o], {
        coupons: [SPRING15],
        settings: { tax: 7 },
      });
    priceOrder(v, o);
    o.status = "Out";
    assert.deepEqual([o.discount, tax(o), total(o)], [900, 532, 8132]);
    operate(v, { op: "charge", id: 1, name: "Cleaning", amount: 2000 });
    v.coupons = [{ ...SPRING15, value: 5000 }];
    operate(v, { op: "extend", id: 1, end: "2027-05-10", toTime: "17:00" });
    assert.deepEqual([o.discount, tax(o), total(o)], [1575, 940, 14365]);
    v.coupons = [];
    // Below what the coupon needs, it still holds: the store shortened it.
    operate(v, { op: "extend", id: 1, end: "2027-05-10", toTime: "12:00" });
    assert.deepEqual([o.discount, total(o)], [450, 7544]);
    // The same with what the customer has off, which is off the delivery too.
    const w = structuredClone({ ...o, code: "", off: 1000, extras: [] });
    w.coupon = undefined;
    w.discount = 550;
    const x = store("2027-05-10T13:00", [w]);
    operate(x, { op: "extend", id: 1, end: "2027-05-10", toTime: "14:00" });
    assert.equal(w.discount, 850);
  }

  // A day the store is closed, or an hour: only where its rules are for staff as well.
  for (const [settings, end, toTime, why] of [
    [{ week: [1, 2, 3, 4, 5] }, "2027-05-15", "", "closed on Sat, May 15"],
    [
      { closed: "2027-05-14", reopen: "2027-05-18" },
      "2027-05-17",
      "",
      "closed on Mon, May 17",
    ],
    [{ opens: "08:00", closes: "18:00" }, "2027-05-14", "20:00", "to 6:00 PM"],
  ])
    for (const manual of [false, true]) {
      const d = store(
          "2027-05-11T09:00",
          [
            order(1, "2027-05-10", "2027-05-12", {
              status: "Out",
              ...(toTime && timed("09:00", "10:00")),
            }),
          ],
          { settings: { ...settings, manual } },
        ),
        go = () => operate(d, { op: "extend", id: 1, end, toTime });
      assert.match(shutAt(d.settings, end, toTime), new RegExp(why));
      if (manual) says(go, why, "Choose another end");
      else go();
      assert.equal(shutAt(d.settings, "2027-05-13", "10:00"), "");
    }

  // Only the time on top has to be free.
  const taken = (from, x) =>
    store(
      "2027-05-11T09:00",
      [
        order(1, "2027-05-10", "2027-05-12", { status: "Out" }),
        order(141, from, "2027-05-20"),
      ],
      x,
    );
  says(
    () =>
      operate(taken("2027-05-14"), { op: "extend", id: 1, end: "2027-05-15" }),
    "1 × Item 1 cannot stay out until then",
    "#141 (Ava Stone, ",
  );
  operate(taken("2027-05-15"), { op: "extend", id: 1, end: "2027-05-15" });
  const tight = taken("2027-05-15", { settings: { times: { clean: 1440 } } });
  says(
    () => operate(tight, { op: "extend", id: 1, end: "2027-05-15" }),
    "needs its setup, travel and cleaning time before order #141",
  );
  operate(tight, { op: "extend", id: 1, end: "2027-05-15", rush: true });
  says(
    () =>
      operate(make({ status: "Reserved" }), {
        op: "extend",
        id: 1,
        end: "2027-05-15",
      }),
    "Only an order that is out",
  );
}
// ---- A charge that comes up later
{
  const d = store("2027-05-13T09:00", [
      order(1, "2027-05-10", "2027-05-12", {
        status: "Returned",
        tax: 10,
        paid: 2200,
        payments: [{ amount: 2200 }],
      }),
    ]),
    [o] = d.orders,
    add = (x) => operate(d, { op: "charge", id: 1, ...x });
  says(() => add({ name: "", amount: 500 }), "what the charge is for");
  says(() => add({ name: "Cleaning", amount: 0 }), "above zero");
  add({ name: "Cleaning", amount: 500 });
  // With the store's tax, like every other extra line.
  assert.equal(openBalance(o), 550);
  assert.ok(
    billRows(o).some((r) => /Cleaning/.test(r.text) && r.amount === 500),
  );
  add({ drop: 0 });
  assert.equal(openBalance(o), 0);
  add({ name: "Late", amount: 1000 });
  o.paid += 1100;
  says(() => add({ drop: 0 }), "Refund $11 first");
  says(() => add({ drop: 4 }), "not on the order any more");
  o.status = "Reserved";
  says(() => add({ name: "Late", amount: 1000 }), "out or returned");
}
// ---- A refund the customer does not have to pay again
{
  const o = order(1, "2027-05-10", "2027-05-12", {
      status: "Returned",
      tax: 10,
      paid: 1650,
      payments: [{ amount: 2200 }, { amount: -550 }],
    }),
    row = o.payments[1];
  assert.equal(openBalance(o), 550);
  waive(o, row);
  assert.equal(openBalance(o), 0);
  assert.deepEqual([total(o), tax(o)], [1650, 150]);
  assert.deepEqual(
    billRows(o).find((r) => r.text === "Price adjustment"),
    { text: "Price adjustment", amount: -500 },
  );
  waive(o, row);
  assert.equal(total(o), 1650);
  unwaive(o, row);
  assert.deepEqual([total(o), tax(o)], [2200, 200]);
  // What was paid too much is no price that comes down.
  const over = {
    ...o,
    paid: 2200,
    adjust: 0,
    payments: [{ amount: 2700 }, { amount: -500 }],
  };
  waive(over, over.payments[1]);
  assert.equal(total(over), 2200);
  // The deposit that was kept, and a booking that is off.
  const kept = order(1, "2027-05-10", "2027-05-12", {
    kept: 500,
    paid: 500,
    payments: [
      { amount: 1000, deposit: true, pi: "pi_1" },
      { amount: -500, pi: "pi_1" },
    ],
  });
  waive(kept, kept.payments[1]);
  assert.equal(kept.adjust, undefined);
}
// ---- Less is left of an order than was taken off it: it costs nothing, not less than that
{
  const o = order(1, "2027-05-10", "2027-05-13", {
    tax: 10,
    paid: 3300,
    payments: [{ amount: 3300 }],
  });
  o.payments.push({ amount: -2200 });
  o.paid -= 2200;
  waive(o, o.payments[1]);
  assert.equal(total(o), 1100);
  o.end = "2027-05-11";
  const rows = billRows(o).reduce((n, r) => n + r.amount, 0);
  assert.deepEqual([total(o), tax(o), rows], [0, 0, 0]);
  // The refund failed after all.
  unwaive(o, o.payments[1]);
  assert.equal(total(o), 1100);
}
// ---- "Refund that first": once it went back, the change goes through and is not asked for
// again, whether they have to pay it again or not, and what it comes to is right
{
  // One day costs 20.00 with 8 percent tax, 21.60, and three days 64.80.
  const at = (x = {}, more) =>
      store(
        "2027-02-16T12:00",
        [
          order(5, "2027-02-16", "2027-02-19", {
            status: "Out",
            tax: 8,
            paid: 6480,
            payments: [{ amount: 6480 }],
            lines: [{ id: 1, qty: 1, rate: 2000, basis: "Day", name: "Drill" }],
            ...x,
          }),
        ],
        { products: [product(1, { stock: 200, rate: 2000 })], ...more },
      ),
    back = (d, amount, owed) => {
      const [o] = d.orders;
      o.payments.push({ amount: -amount, ...(owed && { owed }) });
      o.paid -= amount;
      if (!owed) waive(o, o.payments.at(-1));
    },
    // What is refused leaves nothing behind: the server works on a copy.
    refused = (d, b, ...words) =>
      says(
        () =>
          operate(
            Object.defineProperties(structuredClone(d), {
              now: { value: d.now },
              today: { value: d.today },
            }),
            { id: 5, ...b },
          ),
        ...words,
      ),
    adds = (o) =>
      assert.equal(
        billRows(o).reduce((n, r) => n + r.amount, 0),
        total(o),
      );
  for (const owed of [false, true]) {
    const d = at(),
      [o] = d.orders,
      to = (day, keep) =>
        operate(d, { op: "extend", id: 5, end: "2027-02-" + day, keep });
    refused(
      d,
      { op: "extend", end: "2027-02-17" },
      "comes to $21.60",
      "Refund $43.20 first",
    );
    back(d, 4320, owed);
    // The page shows what is saved then, and that it is fine now.
    assert.equal(total(withEnd(d, o, "2027-02-17")), 2160);
    to(17);
    assert.deepEqual([total(o), o.paid, o.adjust || 0], [2160, 2160, 0]);
    adds(o);
    // Longer again: they pay for the days they get.
    to(19);
    assert.deepEqual([total(o), openBalance(o)], [6480, 4320]);
  }
  // A gift stays one while the price does not come down.
  {
    const d = at(),
      [o] = d.orders;
    back(d, 1000);
    operate(d, { op: "extend", id: 5, end: "2027-02-20" });
    assert.equal(total(o), 8640 - 1000);
    // It counts toward the lower price, and nobody pays less than the new time costs.
    refused(
      d,
      { op: "extend", end: "2027-02-17" },
      "comes to $21.60",
      "Refund $33.20 first",
    );
    // Half of it is paid: the gift is off what is left, too.
    const e = at({ paid: 0, payments: [] }),
      [v] = e.orders;
    e.orders[0].payments.push({ amount: 2000 });
    v.paid = 2000;
    back(e, 1000);
    operate(e, { op: "extend", id: 5, end: "2027-02-18" });
    assert.deepEqual([total(v), v.paid], [4320 - 1000, 1000]);
  }
  // As it is now means just that, whatever went back before.
  for (const end of ["2027-02-17", "2027-02-22"]) {
    const d = at(),
      [o] = d.orders;
    operate(d, { op: "extend", id: 5, end: "2027-02-23" });
    back(d, 4320);
    assert.equal(total(o), 15120 - 4320);
    operate(d, { op: "extend", id: 5, end, keep: true });
    assert.deepEqual([total(o), openBalance(o)], [10800, 10800 - 2160]);
    adds(o);
    // And back at the first end it costs what it cost.
    operate(d, { op: "extend", id: 5, end: "2027-02-23" });
    assert.equal(total(o), 10800);
  }
  // The refund failed after the price came down: they paid too much now, and the price is not
  // higher for it.
  {
    const d = at(),
      [o] = d.orders;
    back(d, 4320);
    operate(d, { op: "extend", id: 5, end: "2027-02-17" });
    unwaive(o, o.payments[1]);
    assert.equal(total(o), 2160);
  }

  // Pieces that turn up after they were paid for. They carry no tax, and neither does the
  // money that goes back for them.
  for (const owed of [false, true]) {
    const d = at({
        lines: [{ id: 1, qty: 80, rate: 2000, basis: "Day", name: "Chair" }],
        paid: 0,
        payments: [],
      }),
      [o] = d.orders,
      count = (qty) =>
        operate(d, {
          op: "count",
          id: 5,
          missing: qty ? [{ id: 1, qty, amount: 3500 }] : [],
        }),
      whole = total(o),
      taxed = tax(o);
    setStatus(d, o, "Returned", undefined, {
      rows: [{ id: 1, qty: 2, amount: 3500 }],
      priced: true,
    });
    assert.deepEqual([total(o), d.products[0].stock], [whole + 7000, 198]);
    o.payments.push({ amount: whole + 7000 });
    o.paid = whole + 7000;
    refused(d, { op: "count", missing: [] }, "Refund that first");
    back(d, 7000, owed);
    assert.equal(tax(o), taxed);
    adds(o);
    count(0);
    assert.deepEqual(
      [total(o), o.paid, tax(o), o.adjust || 0, d.products[0].stock],
      [whole, whole, taxed, 0, 200],
    );
    // One was missing after all, and one of two is found: only that one is paid back.
    count(1);
    assert.equal(openBalance(o), 3500);
  }
  {
    const d = at({
        status: "Returned",
        missing: [{ id: 1, name: "Drill", qty: 1, amount: 9000, out: 1 }],
        paid: 15480,
        payments: [{ amount: 15480 }],
      }),
      [o] = d.orders;
    // More goes back than the piece cost: the rest is off the rental, with its tax.
    back(d, 11160);
    assert.deepEqual([total(o), tax(o)], [4320, 320]);
    assert.deepEqual(billRows(o).slice(1), [
      { text: "Price adjustment", amount: -11000 },
      { text: "Tax", amount: 320 },
      { text: "Missing or broken: 1 × Drill", amount: 9000 },
    ]);
  }
  // A charge that was paid is taken back once its money is.
  for (const owed of [false, true]) {
    const d = at(),
      [o] = d.orders,
      drop = () => operate(d, { op: "charge", id: 5, drop: 0 });
    operate(d, { op: "charge", id: 5, name: "Cleaning", amount: 5000 });
    o.payments.push({ amount: 5400 });
    o.paid += 5400;
    refused(d, { op: "charge", drop: 0 }, "Refund $54 first");
    back(d, 5400, owed);
    assert.equal(total(withoutCharge(o, 0)), 6480);
    drop();
    assert.deepEqual([total(o), o.paid, o.extras], [6480, 6480, []]);
  }
}
// ---- A note saved on an order that went back to reserved changes no price: a charge that
// came later is still one
{
  const d = store(
      "2027-02-16T12:00",
      [
        order(1, "2027-02-16", "2027-02-17", {
          status: "Out",
          lines: [{ id: 1, qty: 100, rate: 250, basis: "Day", name: "Chair" }],
          discount: 2500,
          pct: 1000,
        }),
      ],
      { products: [product(1, { stock: 200, rate: 250 })] },
    ),
    [o] = d.orders;
  operate(d, { op: "extend", id: 1, end: "2027-02-20", keep: true });
  operate(d, { op: "charge", id: 1, name: "Second trip", amount: 10000 });
  assert.equal(total(o), 32500);
  setStatus(d, o, "Reserved");
  const { now } = priceForm(d, structuredClone(o), o);
  assert.deepEqual([total(now), now.discount], [32500, o.discount]);
}
// ---- What is left to pay, let go of: the only way down for an order that is back
{
  const d = store("2027-05-13T09:00", [
      order(1, "2027-05-10", "2027-05-20", {
        status: "Returned",
        tax: 10,
        paid: 2200,
        payments: [{ amount: 2200 }],
      }),
    ]),
    [o] = d.orders,
    lower = (amount) => operate(d, { op: "waive", id: 1, amount });
  assert.equal(openBalance(o), 8800);
  says(() => lower(8900), "up to what is left to pay, $88");
  says(() => lower(0), "up to what is left to pay");
  lower(7700);
  assert.deepEqual([openBalance(o), tax(o)], [1100, 300]);
  lower(1100);
  assert.deepEqual([openBalance(o), total(o)], [0, 2200]);
  says(() => lower(100), "Nothing is left to pay");
  o.status = "Reserved";
  o.paid = 0;
  says(() => lower(100), "out or returned");
}
// ---- A deposit taken by hand
{
  const d = store("2027-05-10T09:00", [
      order(1, "2027-05-10", "2027-05-12", { deposit: 5000 }),
    ]),
    [o] = d.orders,
    record = (x) => operate(d, { op: "deposit", id: 1, ...x });
  says(
    () => record({ amount: 6000, method: "Cash" }),
    "up to the deposit of $50",
  );
  o.held = false;
  record({ amount: 3000, method: "Check" });
  assert.deepEqual(
    [o.held, o.holding],
    [true, { amount: 3000, method: "Check", date: "2027-05-10" }],
  );
  record({});
  assert.deepEqual([o.held, o.holding], [false, undefined]);
}
// ---- When a deposit is still worth a word on a paper or a page
for (const [is, o] of [
  [true, { status: "Reserved" }],
  [true, { status: "Out" }],
  [true, { status: "Returned", held: true }],
  [false, { status: "Returned", held: false }],
  [false, { status: "Archived" }],
  [false, { status: "Out", kept: 2000 }],
  [false, { status: "Canceled" }],
  [false, { status: "Out", deposit: 0 }],
])
  assert.equal(depositStands({ deposit: 5000, ...o }), is, JSON.stringify(o));
// ---- What an order still keeps from others is what was not counted back in
{
  const [chair, tent] = [product(1), product(2)],
    d = store("2027-05-10T09:00", [], {
      products: [chair, tent],
      settings: { times: { setup: 0, travel: 0, clean: 60 } },
    }),
    o = order(1, "2027-05-09", "2027-05-11", {
      status: "Out",
      ...timed("09:00", "17:00"),
      lines: [
        { id: 1, qty: 4, rate: 1000, basis: "Day", name: "Item 1", still: 0 },
        { id: 2, qty: 1, rate: 1000, basis: "Day", name: "Item 2", still: 1 },
      ],
    });
  assert.deepEqual(
    [chair, tent].map((p) => holding(o, p).length),
    [0, 1],
  );
  assert.ok(blocked(d, o));
  o.lines[1].still = 0;
  assert.equal(blocked(d, o), null);
  delete o.lines[0].still;
  assert.equal(holding(o, chair).length, 1);
  o.lines[0].gone = true;
  assert.equal(holding(o, chair).length, 0);
}
// ---- The sign on a field for money
assert.deepEqual(
  ["USD", "GBP", "EUR", "CAD", undefined].map((c) =>
    c ? currencySign(c) : "",
  ),
  ["$", "£", "€", "CA$", ""],
);
// ---- The day of a payment that staff typed in
{
  const today = "2027-05-20",
    at = (rows, more) => {
      const o = order(1, "2027-05-22", "2027-05-23", {
        payments: rows.map(([date, amount, x]) => ({
          date,
          amount,
          method: "Cash",
          ...x,
        })),
        paid: rows.reduce((n, [, amount]) => n + amount, 0),
        ...more,
      });
      return store(today + "T12:00", [o]);
    },
    days = (d) => d.orders[0].payments.map((p) => p.date.slice(5)),
    to = (rows, i, date, more) => {
      const d = at(rows, more);
      operate(d, { op: "paidOn", id: 1, i, date });
      return d;
    };
  // The store's today without a day, and any day from ten years ago up to it.
  const d = at([]);
  for (const v of [undefined, null, "", today])
    assert.equal(moneyDay(d, v), today);
  for (const v of ["2027-04-30", "2017-01-01", "2024-02-29"])
    assert.equal(moneyDay(d, v), v);
  says(
    () => moneyDay(d, "2027-05-21"),
    "The date cannot be after today, May 20, 2027.",
  );
  says(
    () => moneyDay(d, "0202-05-20"),
    "Check the year of the date. It cannot be before Jan 1, 2017.",
  );
  for (const v of [
    "2027-02-30",
    "20/05/2027",
    "yesterday",
    20270520,
    ["2027-05-19"],
  ])
    says(() => moneyDay(d, v), "Check the date.");
  // A refund cannot be from before the money it gives back. What was paid by then is said.
  const back = (rows, amount, date) => () => {
    const d = at([...rows, [today, -amount]]),
      [o] = d.orders;
    putOn(d, o, o.payments.at(-1), date);
    return d;
  };
  says(
    back([["2027-05-10", 5000]], 2000, "2027-05-09"),
    "Nothing was paid on this order by May 9, 2027, so $20 cannot have gone back then.",
  );
  says(
    back(
      [
        ["2027-05-01", 1500],
        ["2027-05-10", 5000],
      ],
      2000,
      "2027-05-09",
    ),
    "Only $15 was paid on this order by May 9, 2027, so $20 cannot have gone back then.",
  );
  says(
    back(
      [
        ["2027-05-01", 1500],
        ["2027-05-02", -500],
        ["2027-05-10", 5000],
      ],
      2000,
      "2027-05-09",
    ),
    "Only $10 was left of what was paid on this order by May 9, 2027, so $20 cannot have gone back then.",
  );
  assert.deepEqual(days(back([["2027-05-10", 5000]], 2000, "2027-05-10")()), [
    "05-10",
    "05-10",
  ]);
  // Nor so that it leaves too little for one that went back later.
  says(
    back(
      [
        ["2027-05-01", 5000],
        ["2027-05-05", -4000],
        ["2027-05-10", 5000],
      ],
      2000,
      "2027-05-02",
    ),
    "$40 left this order on May 5, 2027, and only $30 would have been there by then.",
  );
  // Another day for one that is there. It keeps its place in the list, and the day it was
  // typed on, until it has that day again.
  const rows = [
      ["2027-05-10", 5000],
      ["2027-05-12", -2000],
      ["2027-05-15", 1000],
    ],
    moved = to(rows, 2, "2027-05-01");
  assert.deepEqual(days(moved), ["05-10", "05-12", "05-01"]);
  assert.equal(moved.orders[0].payments[2].entered, "2027-05-15");
  assert.equal(moved.orders[0].paid, 4000);
  operate(moved, { op: "paidOn", id: 1, i: 2, date: "2027-05-03" });
  assert.equal(moved.orders[0].payments[2].entered, "2027-05-15");
  operate(moved, { op: "paidOn", id: 1, i: 2, date: "2027-05-15" });
  assert.deepEqual(moved.orders[0].payments, at(rows).orders[0].payments);
  says(
    () => to(rows, 0, "2027-05-13"),
    "$20 left this order on May 12, 2027, and nothing would have been there by then.",
  );
  says(() => to(rows, 1, "2027-05-09"), "Nothing was paid on this order by");
  says(() => to(rows, 1, "2027-05-12"), "It has that date already.");
  says(() => to(rows, 1), "Choose a date.");
  says(() => to(rows, 1, "2027-05-21"), "cannot be after today");
  // Not what Relay wrote by itself: a card, its refund, a deposit that was kept, a rain check,
  // and nothing that is not there.
  for (const x of [
    { pi: "pi_1" },
    { method: "Stripe" },
    { refund: "re_1" },
    { deposit: true },
    { method: "Rain check from #7" },
    { method: "Moved to #7" },
    { note: "Refund failed" },
  ])
    says(
      () => to([["2027-05-10", 5000, x]], 0, "2027-05-09"),
      "Only a payment or refund that was typed in",
    );
  for (const i of [undefined, 3, -1, "0", "length", 0.5])
    says(() => to(rows, i, "2027-05-09"), "Only a payment or refund that");
  // Where the store's clock once went back a day, a refund can stand before its payment. That
  // is no fault of a change to another row.
  const odd = to(
    [
      ["2027-05-10", 5000],
      ["2027-05-09", -5000],
      ["2027-05-15", 1000],
    ],
    2,
    "2027-05-14",
  );
  assert.deepEqual(days(odd), ["05-10", "05-09", "05-14"]);
  // Money the store holds as a deposit gets a day the same way.
  const held = at([], { deposit: 5000 });
  says(
    () =>
      operate(held, { op: "deposit", id: 1, amount: 5000, date: "2027-06-01" }),
    "cannot be after today",
  );
}

console.log(
  "Late, handed over late, back in part, another end, later charges and shortages: assertions passed",
);
