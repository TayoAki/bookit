// The questions a store asks at checkout and what customers answered. An answer can add a
// charge: an ordinary extra line of the order that also has `answer`, the question's id.
// Such lines are never edited. Every save throws them away and makes them again from
// o.answers, so a charge cannot double and one by the piece follows the quantity.
//
// A question: {id, ask, kind, required, when, items, charge, options}. A charge, also of a
// choice in `options` ({id, label, charge}), is {amount, each} in cents or null; `each` adds
// it for every piece of `items`. An answer is a copy taken when it was given:
// {q, ask, kind, value, text, when, items?, files?, later?, charge?: {amount, each, items}}.
// `value` is what the form holds, `text` what people read, and `when` with its `items` what the
// question was asked for then (not on answers from before, and not on photos, which stay).
export const questionKinds = [
  "Yes or no",
  "Choose one",
  "Short text",
  "Number",
  "Photo",
];
export const MOST_QUESTIONS = 12;
// `q` is the question of a checkout that this is about, for faultAt in steps.js.
const fail = (msg, q) => {
  throw Object.assign(Error(msg), {
    status: 400,
    ...(q && { more: { at: "question", q } }),
  });
};
const clean = (v, max) => (typeof v === "string" ? v : "").trim().slice(0, max);
const plain = (ask) => ({
  ask,
  kind: "Short text",
  required: false,
  when: "Always",
  items: [],
  charge: null,
  options: [],
});
// A store from before there could be several has one question of its own.
export const questionsOf = (s) =>
  Array.isArray(s?.questions)
    ? s.questions
    : s?.question
      ? [{ ...plain(s.question), id: "q1", required: !!s.required }]
      : [];
export const answersOf = (o, s) =>
  o.answers?.length
    ? o.answers
    : o.answer
      ? [
          {
            q: questionsOf(s).find((q) => q.ask === o.question)?.id || "old",
            ask: o.question || "",
            kind: "Short text",
            value: o.answer,
            text: o.answer,
          },
        ]
      : [];
// Whether a question is asked for this rental.
export const applies = (q, r) =>
  q.when === "Delivery"
    ? !!r.delivery
    : q.when === "Items"
      ? (r.lines || []).some((l) => l.qty > 0 && q.items.includes(l.id))
      : true;

const newId = () => crypto.randomUUID().slice(0, 8);
// A question that is new must never get the id of one that is gone, which orders still name.
const keepId = (id, seen) => {
  const kept =
    typeof id === "string" &&
    /^[a-z0-9]{1,12}$/.test(id) &&
    id !== "old" &&
    !seen.has(id)
      ? id
      : newId();
  seen.add(kept);
  return kept;
};
// The questions an owner sends in, checked.
export function cleanQuestions(raw, products) {
  if (!Array.isArray(raw)) fail("Write each question.");
  if (raw.length > MOST_QUESTIONS)
    fail("You can ask up to " + MOST_QUESTIONS + " questions.");
  const ids = new Set();
  return raw.map((v) => {
    const ask = clean(v?.ask, 150);
    if (!ask) fail("Write each question.");
    const about = "“" + ask + "”";
    if (!questionKinds.includes(v.kind))
      fail("Choose the kind of answer for " + about + ".");
    const kind = v.kind,
      when = ["Delivery", "Items"].includes(v.when) ? v.when : "Always",
      items =
        when === "Items"
          ? [...new Set(Array.isArray(v.items) ? v.items : [])].filter((id) =>
              products.some((p) => p.id === id),
            )
          : [];
    if (when === "Items" && (!items.length || items.length > 200))
      fail(
        items.length
          ? "Choose up to 200 items for " + about + "."
          : "Choose the items " + about + " is about.",
      );
    const byPiece =
        when === "Items" && ["Yes or no", "Choose one"].includes(kind),
      charge = (c) => {
        if (!c || c.amount === 0) return null;
        if (
          !Number.isSafeInteger(c.amount) ||
          c.amount < 0 ||
          c.amount > 10000000
        )
          fail("Check the charge for " + about + ".");
        return { amount: c.amount, each: byPiece && !!c.each };
      };
    let options = [];
    if (kind === "Choose one") {
      const seen = new Set(),
        labels = new Set();
      options = (Array.isArray(v.options) ? v.options : []).map((c) => {
        const label = clean(c?.label, 60);
        if (!label) fail("Write each choice of " + about + ".");
        if (labels.has(label.toLowerCase()))
          fail("“" + label + "” is in " + about + " twice.");
        labels.add(label.toLowerCase());
        return { id: keepId(c.id, seen), label, charge: charge(c.charge) };
      });
      if (options.length < 2) fail("Give " + about + " at least two choices.");
      if (options.length > 12) fail("Give " + about + " up to 12 choices.");
    }
    const own = ["Yes or no", "Number"].includes(kind)
      ? charge(v.charge)
      : null;
    return {
      id: keepId(v.id, ids),
      ask,
      kind,
      // Nobody may skip a question that costs money.
      required: !!v.required || !!own || options.some((c) => c.charge),
      when,
      items,
      charge: own,
      options,
    };
  });
}

// Whether an answer can still be given to its question, which may have changed since.
export const fits = (q, a) =>
  a.kind === q.kind &&
  (q.kind !== "Choose one" || q.options.some((c) => c.id === a.value));
// What is known of a question that is no longer asked, or not that way, is the copy on
// the order.
const copied = (a) => ({
  ...plain(a.ask),
  id: a.q,
  kind: a.kind,
  when: a.when || "Always",
  items: a.items || a.charge?.items || [],
  charge: a.kind === "Choose one" ? null : a.charge || null,
  options:
    a.kind === "Choose one"
      ? [{ id: a.value, label: a.text, charge: a.charge || null }]
      : [],
});
const uuid = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
// One answer of the form, checked against its question: {value, text, charge, …}, or null
// when nothing was answered.
function read(q, value) {
  const about = "“" + q.ask + "”";
  if (q.kind === "Photo") {
    const ids = [...new Set(Array.isArray(value?.ids) ? value.ids : [])];
    if (ids.length > 3 || !ids.every((id) => uuid.test(id)))
      fail("Add a photo for " + about + ".", q.id);
    if (!ids.length && !value?.later) return null;
    return {
      value: "",
      text: ids.length
        ? ids.length + (ids.length === 1 ? " photo" : " photos")
        : "Will be sent later",
      files: ids,
      ...(value.later ? { later: true } : {}),
    };
  }
  const given = clean(typeof value === "number" ? String(value) : value, 500);
  if (!given) return null;
  if (q.kind === "Yes or no") {
    if (!["Yes", "No"].includes(given)) fail("Answer " + about, q.id);
    return {
      value: given,
      text: given,
      charge: given === "Yes" ? q.charge : null,
    };
  }
  if (q.kind === "Choose one") {
    const option = q.options.find((c) => c.id === given);
    if (!option)
      fail(
        "The choices for " + about + " changed. Refresh and choose again.",
        q.id,
      );
    return { value: given, text: option.label, charge: option.charge };
  }
  if (q.kind === "Number") {
    if (!/^\d{1,3}$/.test(given))
      fail("Enter a whole number for " + about + ".", q.id);
    const n = String(Number(given));
    return { value: n, text: n, charge: q.charge };
  }
  return { value: given, text: given };
}
// The answers of an order, from the rows a form sends: [{q, value}]. Which questions count
// comes from the settings and the order `r` (its lines and delivery), never from what was
// sent, and so does every price.
//   need   a customer books: required questions must be answered. Without it (a price
//          check while they still type) what is missing or half typed counts as nothing.
//   staff  staff edit an order that had the answers `old`. Nothing is required. A row can
//          also have `amount`, this order's own charge in cents (0 waives it). An answer
//          left as it was keeps its charge, a changed one gets today's, an empty one is
//          removed and one that was not sent stays. An answer goes when what it was asked
//          for leaves the order, and not because the store asks it elsewhere now: `was` is
//          the order as it was saved, for answers that do not say what they were asked for.
//          Photos always stay: the staff form takes none.
//          `old: true` in a row is about the answer as it was given, although its
//          question has changed since.
export function readAnswers(s, r, raw, { need, old = [], staff, was } = {}) {
  const questions = questionsOf(s),
    sent = new Map();
  for (const row of Array.isArray(raw) ? raw : [])
    if (row && !sent.has(row.q)) sent.set(row.q, row);
  const answer = (q, found, charge = found.charge) => ({
    q: q.id,
    ask: q.ask,
    kind: q.kind,
    value: found.value,
    text: found.text,
    ...(q.kind === "Photo"
      ? {}
      : { when: q.when, ...(q.when === "Items" && { items: q.items }) }),
    ...(found.files ? { files: found.files } : {}),
    ...(found.later ? { later: true } : {}),
    ...(charge
      ? {
          charge: {
            amount: charge.amount,
            each: !!charge.each,
            items: charge.each ? [...(charge.items || q.items)] : [],
          },
        }
      : {}),
  });
  if (!staff) {
    const list = questions
      .filter((q) => applies(q, r))
      .flatMap((q) => {
        let found = null;
        try {
          found = read(q, sent.get(q.id)?.value);
        } catch (e) {
          if (need) throw e;
        }
        if (!found && need && q.required)
          fail(
            q.kind === "Photo"
              ? "Add a photo for “" + q.ask + "”."
              : "Answer “" + q.ask + "”",
            q.id,
          );
        return found ? [answer(q, found)] : [];
      });
    if (need && list.reduce((n, a) => n + (a.files?.length || 0), 0) > 10)
      fail(
        "A booking can have 10 photos. Remove some.",
        list.findLast((a) => a.files?.length).q,
      );
    return list;
  }
  const kept = new Map(old.map((a) => [a.q, a])),
    gone = old.filter((a) => !questions.some((q) => q.id === a.q)).map(copied);
  return [...questions, ...gone].flatMap((asked) => {
    const given = kept.get(asked.id),
      row = sent.get(asked.id),
      its = given?.when ? given : asked,
      stays =
        given?.kind === "Photo" ||
        applies(its, r) ||
        (!given?.when && !!was && !applies(its, was)),
      before = stays ? given : undefined,
      asks = asked.kind !== "Photo" && applies(asked, r),
      q =
        before && before.kind !== "Photo" && (row?.old || !asks)
          ? copied(before)
          : asked;
    if (!row || (!asks && q === asked)) return before ? [before] : [];
    const found = read(q, row.value);
    if (!found) return [];
    const same = before?.kind === q.kind && before.value === found.value,
      next = same ? before : answer(q, found),
      charge = next.charge || found.charge;
    if (row.amount == null || !charge) return [next];
    if (
      !Number.isSafeInteger(row.amount) ||
      row.amount < 0 ||
      row.amount > 10000000
    )
      fail("Check the charge for “" + q.ask + "”.");
    return [
      {
        ...next,
        charge: answer(q, found, { ...charge, amount: row.amount }).charge,
      },
    ];
  });
}

// The charges of the answers as extra lines of an order with these `lines`.
export const answerLines = (answers, lines) =>
  (answers || []).flatMap(({ q, ask, kind, value, text, charge }) => {
    if (!charge?.amount) return [];
    const qty =
        kind === "Number"
          ? Number(value)
          : charge.each
            ? lines.reduce(
                (n, l) => n + (charge.items.includes(l.id) ? l.qty : 0),
                0,
              )
            : 1,
      room = 149 - text.length;
    return qty > 0
      ? [
          {
            // The question is shortened, never the answer.
            name:
              (ask.length > room ? ask.slice(0, room - 1) + "…" : ask) +
              " " +
              text,
            section: false,
            qty,
            amount: charge.amount,
            answer: q,
          },
        ]
      : [];
  });
// What a charge is called where the answer is nobody's business: in a store's books, and on
// the orders of a customer who was erased.
export const hiddenAnswer = "Checkout question";
export const answerCharge = (answers, lines) =>
  answerLines(answers, lines).reduce((n, l) => n + l.qty * l.amount, 0);
// What a cart holds, {question id: value}, as the rows readAnswers takes.
export const answerRows = (map) =>
  Object.entries(map || {}).map(([q, value]) => ({ q, value }));
// Answers for a rehearsal booking, so its price has the charges in it. No photos.
export const sampleAnswers = (s, r) =>
  questionsOf(s)
    .filter((q) => q.kind !== "Photo" && applies(q, r))
    .map((q) => ({
      q: q.id,
      value: {
        "Yes or no": "Yes",
        "Choose one": q.options[0]?.id,
        Number: "1",
        "Short text": "Rehearsal answer",
      }[q.kind],
    }));
// The answers as lines of text, without prices.
export const answerText = (o) =>
  answersOf(o)
    .map((a) => (a.ask + " " + a.text).trim())
    .join("\n");
// What the answers say about the event, one entry each, to look for words in: "Is it a
// wedding?" is about a wedding only when the answer is Yes.
export const answerWords = (o) =>
  answersOf(o).map((a) => (a.text === "Yes" ? a.ask : a.text));
