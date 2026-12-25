// A stand-in for QuickBooks Online and Intuit's sign-in, for quickbooks-qa.sh, written after
// the documentation at developer.intuit.com. It keeps books: balances, taxes, unique names,
// SyncTokens, closed periods, rotated refresh keys, and one answer for each request id. What
// the documentation says is refused is refused here, with the same number.
//   node quickbooks-fixture.mjs [port]
// For the tests:
//   POST /__mode {mode, …}     how it behaves from now on, see `modes`
//   POST /__edit {realm, entity, id, set}   the owner changes something in QuickBooks; a
//                              null `set` deletes it
//   POST /__prefs {realm, …}   the company's settings
//   GET  /__log                every request since the last POST /__log
//   GET  /__books?realm=       everything a company holds, and `wrong`: what must not happen
import http from "node:http";
import { randomBytes, timingSafeEqual } from "node:crypto";
const port = Number(process.argv[2]) || 3201,
  CLIENT = "relay_intuit_fixture:relay_intuit_secret",
  round = (v) => Math.round((Number(v) + Number.EPSILON) * 100) / 100,
  add = (list, of) => round(list.reduce((n, v) => n + of(v), 0)),
  key = (kind) => kind + "_" + randomBytes(24).toString("hex");
let log = [],
  mode = { mode: "ok" };
const companies = new Map(),
  codes = new Map();
// ok, or how it misbehaves. `left` counts down where one is given.
const modes = [
  "ok",
  "down", // 503 to everything, with after: n once it has answered so often
  "429",
  "grant", // refresh keys are refused
  "500after", // writes, then answers 500
  "cutafter", // writes, then hangs up
  "hang", // writes, and never answers
  "deaf", // never answers and does nothing
  "duplicate", // writes, answers 500, and says 600 when asked again
  "stale", // 5010 to the next change
  "denied", // 403 to writes, with reads: true to every request
  "ended", // 6190 to writes, with reads: true to every request
  "wrongtotal", // works the tax out itself
  "wrongday", // puts it on another day
  "slow",
  "signin", // the owner presses No at Intuit
];

function company(realm) {
  if (!companies.has(realm)) {
    const c = {
      realm,
      name: "Sample Rentals LLC " + realm.slice(-3),
      country: "US",
      prefs: {
        tax: true,
        numbers: false,
        closed: "",
        multi: false,
        home: "USD",
        group: "3",
        // Takes no question about when something was made or changed.
        timeless: false,
      },
      rate: 8.875,
      next: 100,
      list: {},
      memory: new Map(),
      unknown: new Set(),
      grants: [],
      busy: 0,
      wrong: [],
      deposited: new Set(),
    };
    for (const entity of [
      "Customer",
      "Vendor",
      "Item",
      "Account",
      "TaxCode",
      "Invoice",
      "Payment",
      "RefundReceipt",
    ])
      c.list[entity] = new Map();
    for (const [Id, Name, AccountType, AccountSubType] of [
      ["1", "Services", "Income", "ServiceFeeIncome"],
      ["2", "Rental Income", "Income", "SalesOfProductIncome"],
      ["3", "Checking", "Bank", "Checking"],
      ["4", "Undeposited Funds", "Other Current Asset", "UndepositedFunds"],
      ["5", "Inventory Asset", "Other Current Asset", "Inventory"],
      ["6", "Fuel", "Expense", "Auto"],
    ])
      c.list.Account.set(Id, {
        Id,
        Name,
        FullyQualifiedName: Name,
        Active: true,
        AccountType,
        AccountSubType,
        SyncToken: "0",
      });
    for (const [Id, Name, more] of [
      ["TAX", "TAX", { TaxGroup: false }],
      ["NON", "NON", { TaxGroup: false }],
      ["2", "Old rate", { TaxGroup: true, Hidden: true }],
      ["3", "New York City", { TaxGroup: true, Hidden: false }],
      ["4", "Tampa", { TaxGroup: true, Hidden: false }],
    ])
      c.list.TaxCode.set(Id, {
        Id,
        Name,
        Active: true,
        SyncToken: "0",
        ...more,
      });
    c.list.Vendor.set("9", {
      Id: "9",
      DisplayName: "Paper Moon",
      Active: true,
    });
    companies.set(realm, c);
  }
  return companies.get(realm);
}

// ------------------------------------------------------------------ Faults
const messages = {
  600: ["Duplicate Request ID", ""],
  610: [
    "Object Not Found",
    "Object Not Found : Something you're trying to use has been made inactive. Check the fields with accounts, customers, items, vendors or employees.",
  ],
  2010: ["Request has invalid or unsupported property", ""],
  2020: [
    "Required param missing, need to supply the required value for the API",
    "",
  ],
  2040: ["Invalid String", "Element contains invalid characters"],
  2050: ["Invalid String Length", ""],
  2070: ["Invalid Date", ""],
  2110: ["Invalid Decimal", ""],
  2130: ["Invalid Request Id Format", ""],
  2210: ["Invalid Email Address Format", ""],
  2290: [
    "NegativeAmount",
    "Negative amounts aren't supported on transaction lines.",
  ],
  2500: ["Invalid Reference Id", ""],
  3100: ["Application Authorization Failed", ""],
  4000: ["Error parsing query", ""],
  5010: [
    "Stale Object Error",
    "Stale Object Error : You and root were working on this at the same time. root finished before you did, so your work was not saved.",
  ],
  6000: [
    "A business validation error has occurred while processing your request",
    "",
  ],
  6100: ["Invalid Tax Code", ""],
  6140: [
    "Duplicate Document Number Error",
    "Duplicate Document Number Error : You must specify a different number.",
  ],
  6190: [
    "Subscription period has ended or canceled or there was a billing problem",
    "",
  ],
  6200: [
    "Account Period Closed, Cannot Update Through Services API",
    "The account period has closed and the account books cannot be updated through through the QBO Services API.",
  ],
  6240: [
    "Duplicate Name Exists Error",
    "The name supplied already exists. : Another customer, vendor or employee is already using this name. Please use a different name.",
  ],
  6430: ["Invalid account type", ""],
  6540: ["Deposited Transaction cannot be changed", ""],
};
class Refusal extends Error {
  constructor(code, detail, status = 400) {
    super(code);
    Object.assign(this, { code: String(code), detail, status });
  }
}
const no = (code, detail, status) => {
    throw new Refusal(code, detail, status);
  },
  must = (ok, code, detail) => ok || no(code, detail);
const faultBody = (code, detail) => ({
  Fault: {
    Error: [
      {
        Message: messages[code]?.[0] || "Error",
        Detail: detail || messages[code]?.[1] || "",
        code: String(code),
        element: "",
      },
    ],
    type: code === "10000" ? "SystemFault" : "ValidationFault",
  },
  time: new Date().toISOString(),
});

// ------------------------------------------------------------------ Books
// The same for the same content, in whatever order it was written.
const same = (v) =>
  JSON.stringify(v, (_, v) =>
    v && typeof v === "object" && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort())
      : v,
  );
const texts = (v) =>
  typeof v === "string"
    ? [v]
    : v && typeof v === "object"
      ? Object.values(v).flatMap(texts)
      : [];
const day = (v) =>
  must(
    /^\d{4}-\d\d-\d\d$/.test(v || "") &&
      new Date(v + "T00:00:00Z").toISOString().slice(0, 10) === v,
    2070,
    "Supplied value:" + v,
  );
const money = (v) =>
  must(
    typeof v === "number" && Number.isFinite(v) && round(v) === v,
    2110,
    "Supplied value:" + v,
  );
const open = (c, ...days) =>
  must(!days.some((d) => c.prefs.closed && d <= c.prefs.closed), 6200);
const live = (c, entity, ref, code = 2500) => {
  const v = c.list[entity].get(String(ref?.value ?? ""));
  must(
    ref?.value !== undefined,
    2020,
    "Required parameter " + entity + "Ref is missing",
  );
  must(
    v,
    code,
    "Invalid Reference Id : " +
      entity +
      " element id " +
      ref.value +
      " not found",
  );
  must(v.Active !== false, 610);
  return v;
};
const names = (c, name, not) =>
  ["Customer", "Vendor"].some((entity) =>
    [...c.list[entity].values()].some(
      (v) =>
        v.Id !== not &&
        v.DisplayName.toLowerCase() === String(name).toLowerCase(),
    ),
  );
function named(v, field, most) {
  must(v[field], 2020, "Required parameter " + field + " is missing");
  must(!/[:\t\n]/.test(v[field]), 2040, field);
  must(v[field].length <= most, 2050, "Max:" + most);
}
// Lines, tax and total of an invoice or a refund receipt.
function sale(c, body) {
  must(
    !("GlobalTaxCalculation" in body),
    2010,
    "Property Name:GlobalTaxCalculation",
  );
  must(Array.isArray(body.Line) && body.Line.length, 2020, "Line");
  const lines = body.Line.filter((l) => l.DetailType !== "SubTotalLineDetail");
  must(lines.length, 2020, "Line");
  let taxed = 0;
  for (const l of lines) {
    must(l.DetailType === "SalesItemLineDetail", 2020, "DetailType");
    const d = l.SalesItemLineDetail || {};
    money(l.Amount);
    must(l.Amount >= 0, 2290);
    // The amount would be worked out again, and may come out another.
    if ("UnitPrice" in d || "Qty" in d)
      c.wrong.push("a unit price or a quantity");
    must((l.Description || "").length <= 4000, 2050);
    const item = live(c, "Item", d.ItemRef);
    must(item.Type === "Service", 6000, item.Name);
    const code = d.TaxCodeRef?.value ?? "NON";
    must(["TAX", "NON"].includes(code), 6100);
    if (code === "TAX") taxed = round(taxed + l.Amount);
  }
  const sum = add(lines, (l) => l.Amount),
    given = body.TxnTaxDetail;
  let tax = 0;
  if (c.prefs.tax) {
    if (given?.TxnTaxCodeRef) live(c, "TaxCode", given.TxnTaxCodeRef);
    if (given?.TotalTax !== undefined) money(given.TotalTax);
    // Both together replace what QuickBooks works out, and only where something is taxed.
    tax = !taxed
      ? 0
      : given?.TotalTax !== undefined &&
          given.TxnTaxCodeRef &&
          mode.mode !== "wrongtotal"
        ? given.TotalTax
        : round((taxed * c.rate) / 100);
  }
  return {
    Line: [
      ...lines.map((l, i) => ({ ...l, Id: String(i + 1), LineNum: i + 1 })),
      { Amount: sum, DetailType: "SubTotalLineDetail", SubTotalLineDetail: {} },
    ],
    TxnTaxDetail: c.prefs.tax
      ? {
          ...(given?.TxnTaxCodeRef
            ? { TxnTaxCodeRef: given.TxnTaxCodeRef }
            : {}),
          TotalTax: tax,
          TaxLine: taxed
            ? [
                {
                  Amount: tax,
                  DetailType: "TaxLineDetail",
                  TaxLineDetail: { NetAmountTaxable: taxed },
                },
              ]
            : [],
        }
      : undefined,
    TotalAmt: round(sum + tax),
  };
}
const paidOn = (c, id) =>
  add(
    [...c.list.Payment.values()].flatMap((p) =>
      p.Line.filter((l) => l.LinkedTxn?.[0]?.TxnId === id),
    ),
    (l) => l.Amount,
  );
const put = (c, entity, v) => {
  const Id = v.Id || String(c.next++),
    old = c.list[entity].get(Id),
    now = new Date().toISOString(),
    all = {
      domain: "QBO",
      sparse: false,
      ...v,
      Id,
      SyncToken: String(old ? Number(old.SyncToken) + 1 : 0),
      MetaData: {
        CreateTime: old?.MetaData.CreateTime || now,
        LastUpdatedTime: now,
      },
    };
  c.list[entity].set(Id, all);
  return { [entity]: all, time: now };
};
const fresh = (c, entity, body) => {
  const old = c.list[entity].get(String(body.Id));
  must(old && old.status !== "Deleted", 610);
  must(body.SyncToken !== undefined, 2020, "SyncToken");
  must(old.SyncToken === String(body.SyncToken), 5010);
  return old;
};
const accountFor = (c, ref) => {
  const v = live(c, "Account", ref);
  must(["Bank", "Other Current Asset"].includes(v.AccountType), 6430);
};
// The one change Relay makes to a payment or a refund receipt: another day, and the note with
// the real one. Everything else has to come back as it was, as what is left out is wiped.
function redated(c, entity, body) {
  const old = fresh(c, entity, body),
    rest = ({
      TxnDate,
      PrivateNote,
      SyncToken,
      MetaData,
      domain,
      sparse,
      TxnTaxDetail: tax,
      ...v
    }) => same([v, tax?.TotalTax, tax?.TxnTaxCodeRef]);
  day(body.TxnDate);
  open(c, body.TxnDate, old.TxnDate);
  must(!c.deposited.has(old.Id), 6540);
  if (body.sparse !== false || rest(body) !== rest(old))
    c.wrong.push("a " + entity + " changed in more than its day");
  if (body.TxnDate === old.TxnDate && body.PrivateNote === old.PrivateNote)
    c.wrong.push("a " + entity + " changed to what it was");
  return put(c, entity, {
    ...body,
    ...(entity === "RefundReceipt" ? sale(c, body) : {}),
    ...(mode.mode === "wrongday" ? { TxnDate: "2020-01-01" } : {}),
  });
}
const write = {
  customer(c, body) {
    must(!body.Id, 6000, "Relay never changes a customer");
    named(body, "DisplayName", 500);
    must(!names(c, body.DisplayName), 6240);
    const email = body.PrimaryEmailAddr?.Address;
    must(
      !email ||
        // One that looks right stands for whatever else they do not take.
        (/^[^\s@,<>"]+@[^\s@,<>"]+\.[^\s@,<>".]+$/.test(email) &&
          !email.endsWith("@refused.example")),
      2210,
      email,
    );
    must((email || "").length <= 100, 2050, "Max:100");
    must(
      (body.PrimaryPhone?.FreeFormNumber || "").length <= 30,
      2050,
      "Max:30",
    );
    return put(c, "Customer", { Active: true, Balance: 0, ...body });
  },
  item(c, body) {
    must(!body.Id, 6000, "Relay never changes a product");
    named(body, "Name", 100);
    must(
      ![...c.list.Item.values()].some(
        (v) => v.Name.toLowerCase() === body.Name.toLowerCase(),
      ),
      6240,
    );
    must(body.Type === "Service", 2020, "Type");
    must(
      live(c, "Account", body.IncomeAccountRef).AccountType === "Income",
      6430,
    );
    return put(c, "Item", {
      Active: true,
      ...body,
      FullyQualifiedName: body.Name,
    });
  },
  invoice(c, body, operation) {
    if (operation === "void") {
      const old = fresh(c, "Invoice", body);
      open(c, old.TxnDate);
      if (paidOn(c, old.Id)) c.wrong.push("voided an invoice with money on it");
      return put(c, "Invoice", {
        ...old,
        TotalAmt: 0,
        Balance: 0,
        TxnTaxDetail: { TotalTax: 0 },
        PrivateNote: ["Voided", old.PrivateNote].filter(Boolean).join(" - "),
        Line: old.Line.map((l) => ({ ...l, Amount: 0 })),
      });
    }
    must(!operation, 6000);
    const old = body.Id && fresh(c, "Invoice", body),
      who = live(c, "Customer", body.CustomerRef),
      home = { value: c.prefs.home };
    // With several currencies each customer has one, for good.
    must(
      !c.prefs.multi ||
        (who.CurrencyRef || home).value === (body.CurrencyRef || home).value,
      6000,
      "The customer has another currency",
    );
    day(body.TxnDate);
    if (body.DueDate) day(body.DueDate);
    open(c, body.TxnDate, ...(old ? [old.TxnDate] : []));
    if (body.EmailStatus === "NeedToSend" || body.BillEmail)
      c.wrong.push("an invoice that QuickBooks would email");
    if (
      body.AllowOnlineCreditCardPayment !== false ||
      body.AllowOnlineACHPayment !== false
    )
      c.wrong.push("an invoice that can be paid online");
    must((body.DocNumber || "").length <= 21, 2050, "Max:21");
    must((body.PrivateNote || "").length <= 4000, 2050, "Max:4000");
    let DocNumber = String(1000 + c.next);
    if (c.prefs.numbers) {
      DocNumber = body.DocNumber;
      must(
        !DocNumber ||
          ![...c.list.Invoice.values()].some(
            (v) => v.Id !== body.Id && v.DocNumber === DocNumber,
          ),
        6140,
      );
    }
    const sum = sale(c, body),
      paid = old ? paidOn(c, old.Id) : 0;
    must(sum.TotalAmt >= paid, 6000, "Less than what was paid on it");
    if (old && paid && old.CustomerRef.value !== String(body.CustomerRef.value))
      no(6000, "Payments of another customer are on it");
    return put(c, "Invoice", {
      ...body,
      ...sum,
      DocNumber,
      Balance: round(sum.TotalAmt - paid),
      ...(mode.mode === "wrongday" ? { TxnDate: "2020-01-01" } : {}),
    });
  },
  payment(c, body, operation) {
    must(!operation, 6000);
    if (body.Id) return redated(c, "Payment", body);
    const who = live(c, "Customer", body.CustomerRef);
    day(body.TxnDate);
    open(c, body.TxnDate);
    money(body.TotalAmt);
    must(body.TotalAmt > 0, 2290);
    accountFor(c, body.DepositToAccountRef);
    must(body.Line?.length === 1, 2020, "Line");
    const [l] = body.Line,
      link = l.LinkedTxn?.[0],
      invoice = c.list.Invoice.get(String(link?.TxnId));
    must(link?.TxnType === "Invoice" && invoice, 2500, "LinkedTxn");
    must(
      String(invoice.CustomerRef.value) === who.Id,
      6000,
      "Another customer",
    );
    must(l.Amount === body.TotalAmt, 6000);
    must(l.Amount <= invoice.Balance, 6000, "More than the open balance");
    const done = put(c, "Payment", {
      ...body,
      UnappliedAmt: 0,
      ...(mode.mode === "wrongday" ? { TxnDate: "2020-01-01" } : {}),
    });
    invoice.Balance = round(invoice.Balance - l.Amount);
    // As in QuickBooks, a payment is a change to its invoice.
    invoice.SyncToken = String(Number(invoice.SyncToken) + 1);
    invoice.MetaData = { ...invoice.MetaData, LastUpdatedTime: done.time };
    return done;
  },
  refundreceipt(c, body, operation) {
    if (operation === "delete") {
      const old = fresh(c, "RefundReceipt", body);
      open(c, old.TxnDate);
      must(!c.deposited.has(old.Id), 6540);
      c.list.RefundReceipt.delete(old.Id);
      return {
        RefundReceipt: { status: "Deleted", domain: "QBO", Id: old.Id },
        time: new Date().toISOString(),
      };
    }
    must(!operation, 6000);
    if (body.Id) return redated(c, "RefundReceipt", body);
    live(c, "Customer", body.CustomerRef);
    day(body.TxnDate);
    open(c, body.TxnDate);
    accountFor(c, body.DepositToAccountRef);
    return put(c, "RefundReceipt", { ...body, ...sale(c, body) });
  },
};
const flags = {
  CustomerRef: (v) => v.CustomerRef?.value,
  PrimaryEmailAddr: (v) => v.PrimaryEmailAddr?.Address,
};
// When an entry was made is a filter the documentation shows for invoices only.
const filters = {
  Customer: ["DisplayName", "PrimaryEmailAddr", "Active", "Id"],
  Item: ["Name", "Active", "Id"],
  Account: ["Name", "Active", "Id", "AccountType"],
  TaxCode: ["Name", "Active", "Id"],
  Invoice: [
    "CustomerRef",
    "TxnDate",
    "DocNumber",
    "Id",
    "MetaData.CreateTime",
    "MetaData.LastUpdatedTime",
  ],
  Payment: [
    "CustomerRef",
    "TxnDate",
    "TotalAmt",
    "Id",
    "MetaData.LastUpdatedTime",
  ],
  RefundReceipt: [
    "CustomerRef",
    "TxnDate",
    "TotalAmt",
    "Id",
    "MetaData.LastUpdatedTime",
  ],
};
function query(c, text) {
  const m =
    /^select \* from (\w+)(?: where (.+?))?(?: ORDERBY (MetaData\.\w+)( DESC)?)?(?: STARTPOSITION (\d+))?(?: MAXRESULTS (\d+))?$/i.exec(
      text || "",
    );
  must(
    m && filters[m[1]] && (!m[3] || filters[m[1]].includes(m[3])),
    4000,
    "QueryParserError",
  );
  must(!c.prefs.timeless || !/MetaData/.test(text), 4000, "not queryable");
  const [, entity, where, ordered, newest, from = 1, most = 100] = m,
    tests = [],
    times = [];
  let rest = where || "",
    ids;
  while (rest) {
    const some = /^Id in \(('\d+'(?:,'\d+')*)\)$/i.exec(rest);
    if (some && !tests.length) {
      ids = some[1].match(/\d+/g);
      break;
    }
    // With a time and its zone. There is no "or".
    const time =
      /^(MetaData\.\w+) (>=|<=|>|<|=) '(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:Z|[+-]\d\d:\d\d))'(?: and (?=\w)|$)/i.exec(
        rest,
      );
    if (time && filters[entity].includes(time[1])) {
      times.push([time[1].slice(9), time[2], Date.parse(time[3])]);
      rest = rest.slice(time[0].length);
      continue;
    }
    const t =
      /^(\w+) = (?:'((?:[^'\\]|\\.)*)'|(true|false))(?: and (?=\w)|$)/i.exec(
        rest,
      );
    must(
      t && filters[entity].includes(t[1]),
      4000,
      "QueryValidationError: " + rest,
    );
    tests.push([t[1], t[3] ? t[3] === "true" : t[2].replace(/\\(.)/g, "$1")]);
    rest = rest.slice(t[0].length);
  }
  must(most <= 1000, 4000, "maxresults");
  const all = [...c.list[entity].values()].filter(
    (v) =>
      (v.Active !== false || tests.some(([f]) => f === "Active")) &&
      (!ids || ids.includes(v.Id)) &&
      times.every(([f, how, t]) => {
        const is = Math.floor(Date.parse(v.MetaData[f]) / 1000) * 1000;
        return (
          (how.includes("=") && is === t) ||
          (how.includes(">") && is > t) ||
          (how.includes("<") && is < t)
        );
      }) &&
      tests.every(([f, want]) => {
        const is = flags[f] ? flags[f](v) : v[f];
        return typeof want === "boolean"
          ? !!is === want
          : String(is ?? "").toLowerCase() === want.toLowerCase();
      }),
  );
  if (ordered)
    all.sort(
      (a, b) =>
        (Date.parse(a.MetaData[ordered.slice(9)]) -
          Date.parse(b.MetaData[ordered.slice(9)])) *
        (newest ? -1 : 1),
    );
  // The name of a customer is told beside their number.
  const found = all.slice(from - 1, Number(from) - 1 + Number(most)).map((v) =>
    v.CustomerRef
      ? {
          ...v,
          CustomerRef: {
            ...v.CustomerRef,
            name: c.list.Customer.get(String(v.CustomerRef.value))?.DisplayName,
          },
        }
      : v,
  );
  return {
    QueryResponse: found.length
      ? {
          [entity]: found,
          startPosition: Number(from),
          maxResults: found.length,
        }
      : {},
    time: new Date().toISOString(),
  };
}
function read(c, path) {
  const [entity, id] = path;
  if (entity === "query") return no(4000);
  if (entity === "companyinfo") {
    must(id === c.realm, 610);
    return {
      CompanyInfo: {
        Id: "1",
        CompanyName: c.name,
        LegalName: c.name,
        Country: c.country,
      },
    };
  }
  if (entity === "preferences")
    return {
      Preferences: {
        AccountingInfoPrefs: c.prefs.closed
          ? { BookCloseDate: c.prefs.closed }
          : {},
        SalesFormsPrefs: { CustomTxnNumbers: c.prefs.numbers },
        TaxPrefs: {
          UsingSalesTax: c.prefs.tax,
          PartnerTaxEnabled: c.prefs.tax,
          TaxGroupCodeRef: { value: c.prefs.group },
        },
        CurrencyPrefs: {
          MultiCurrencyEnabled: c.prefs.multi,
          HomeCurrency: { value: c.prefs.home },
        },
      },
    };
  const name = Object.keys(c.list).find((k) => k.toLowerCase() === entity),
    v = name && c.list[name].get(id);
  must(v, 610);
  return { [name]: v };
}

// ------------------------------------------------------------------ The door
const answer = (res, status, body, tid) => {
  res.writeHead(status, {
    "Content-Type": "application/json",
    ...(tid ? { intuit_tid: tid } : {}),
  });
  res.end(JSON.stringify(body));
};
const spend = () => {
  if (mode.left !== undefined && --mode.left <= 0) mode = { mode: "ok" };
};
// Writes that still go well first.
const spared = () => mode.after > 0 && mode.after-- > 0;
const basicOk = (req) => {
  const given = Buffer.from(
      (req.headers.authorization || "").replace(/^Basic /, ""),
      "base64",
    ),
    known = Buffer.from(CLIENT);
  return given.length === known.length && timingSafeEqual(given, known);
};
function pair(c, grant) {
  grant.access = key("access");
  grant.refresh = key("refresh");
  grant.until = Date.now() + (mode.life ?? 3600) * 1000;
  return {
    token_type: "bearer",
    expires_in: mode.life ?? 3600,
    access_token: grant.access,
    refresh_token: grant.refresh,
    x_refresh_token_expires_in: 8640000,
  };
}
function signIn(req, res, path, body) {
  if (!basicOk(req)) return answer(res, 401, { error: "invalid_client" });
  const bad = () => answer(res, 400, { error: "invalid_grant" });
  if (path.endsWith("/revoke")) {
    const { token } = JSON.parse(body || "{}");
    for (const c of companies.values())
      for (const g of c.grants)
        if (token && [g.access, g.refresh].includes(token)) {
          g.gone = "revoked";
          return answer(res, 200, {});
        }
    return answer(res, 400, { error: "invalid_token" });
  }
  const p = new URLSearchParams(body);
  if (p.get("grant_type") === "authorization_code") {
    const grant = codes.get(p.get("code"));
    if (!grant) return bad();
    if (grant.used) {
      // A second try ends what the first one gave.
      grant.gone = "code used twice";
      company(grant.realm).wrong.push("a code was used twice");
      return bad();
    }
    if (grant.redirect && grant.redirect !== p.get("redirect_uri"))
      return answer(res, 400, { error: "invalid_request" });
    grant.used = true;
    const c = company(grant.realm);
    c.grants.push(grant);
    return answer(res, 200, pair(c, grant));
  }
  if (p.get("grant_type") !== "refresh_token")
    return answer(res, 400, { error: "unsupported_grant_type" });
  for (const c of companies.values())
    for (const g of c.grants)
      if (g.refresh === p.get("refresh_token")) {
        if (g.gone || mode.mode === "grant") return bad();
        return answer(res, 200, pair(c, g));
      }
  return bad();
}
async function books(req, res, url, body) {
  const [, , , realm, ...path] = url.pathname.split("/"),
    c = company(realm),
    tid = "1-" + randomBytes(8).toString("hex"),
    id = url.searchParams.get("requestid"),
    operation = url.searchParams.get("operation"),
    writing = req.method === "POST",
    entry = {
      realm,
      method: req.method,
      path: path.join("/") + (operation ? "?" + operation : ""),
      id,
      ...(url.searchParams.get("query")
        ? { query: url.searchParams.get("query") }
        : {}),
      ...(writing ? { body: JSON.parse(body) } : {}),
    };
  log.push(entry);
  const end = (status, body) => {
      entry.status = status;
      entry.code = body?.Fault?.Error[0].code;
      answer(res, status, body, tid);
    },
    refuse = (code, detail, status) =>
      end(status || 400, faultBody(code, detail));
  const grant = c.grants.find(
    (g) => "Bearer " + g.access === req.headers.authorization,
  );
  if (!grant || grant.gone || grant.until < Date.now()) {
    entry.status = 401;
    return answer(
      res,
      401,
      {
        warnings: null,
        fault: {
          error: [
            {
              message:
                "message=AuthenticationFailed; errorCode=003200; statusCode=401",
              detail: "Token expired",
              code: "3200",
              element: null,
            },
          ],
          type: "AUTHENTICATION",
        },
      },
      tid,
    );
  }
  if (url.searchParams.get("minorversion") !== "75")
    c.wrong.push("minorversion " + url.searchParams.get("minorversion"));
  if (mode.mode === "down" && !spared()) return end(503, faultBody("10000"));
  if (mode.mode === "429") {
    spend();
    entry.status = 429;
    return answer(
      res,
      429,
      { message: "ThrottleExceeded; errorCode=003001; statusCode=429" },
      tid,
    );
  }
  if (mode.mode === "deaf") {
    spend();
    entry.status = "deaf";
    return;
  }
  // Two requests of one company at the same time: somebody works without the lease.
  if (c.busy && !c.prefs.loose) c.wrong.push("two requests at once");
  c.busy++;
  let here = true;
  const out = () => {
    if (here) c.busy--;
    here = false;
  };
  res.on("close", out);
  if (mode.mode === "slow")
    await new Promise((r) => setTimeout(r, mode.ms || 300));
  try {
    if (!writing && mode.reads) {
      if (mode.mode === "denied") return refuse("3100", "", 403);
      if (mode.mode === "ended") no(6190);
    }
    if (!writing)
      return end(
        200,
        path[0] === "query"
          ? query(c, url.searchParams.get("query"))
          : read(c, path),
      );
    if (!id) c.wrong.push("a write without a request id");
    if ((id || "").length > 50) no(2130);
    if (c.unknown.has(id)) no(600, "requestid " + id);
    // The same answer as the first time, whatever is asked now.
    if (c.memory.has(id)) {
      const [status, first, asked] = c.memory.get(id);
      entry.replay = true;
      if (asked !== same(entry.body))
        c.wrong.push("one request id for two requests " + asked + body);
      return end(status, first);
    }
    if (mode.mode === "denied") return refuse("3100", "", 403);
    if (mode.mode === "ended") no(6190);
    if (mode.mode === "stale" && entry.body.SyncToken !== undefined) {
      spend();
      no(5010);
    }
    must(write[path[0]], 2010);
    must(!texts(entry.body).some((s) => /[^\u0000-\u00ff]/.test(s)), 2040);
    const done = write[path[0]](c, entry.body, operation);
    const well = spared();
    if (mode.mode === "duplicate" && !well) c.unknown.add(id);
    else c.memory.set(id, [200, done, same(entry.body)]);
    if (well) return end(200, structuredClone(done));
    if (["500after", "duplicate"].includes(mode.mode)) {
      spend();
      return end(500, faultBody("10000"));
    }
    if (mode.mode === "cutafter") {
      spend();
      entry.status = "cut";
      return res.destroy();
    }
    if (mode.mode === "hang") {
      spend();
      entry.status = "hung";
      return out();
    }
    if (["wrongtotal", "wrongday"].includes(mode.mode)) spend();
    // Copied: what is sent must not change with later writes.
    return end(200, structuredClone(done));
  } catch (e) {
    if (!(e instanceof Refusal)) {
      c.wrong.push("the stand-in failed: " + e.stack);
      return end(500, faultBody("10000"));
    }
    const said = faultBody(e.code, e.detail);
    if (writing && id) c.memory.set(id, [e.status, said, same(entry.body)]);
    return end(e.status, said);
  }
}
const tools = {
  "/__mode": (b) => {
    if (b.mode && !modes.includes(b.mode)) throw Error("No such mode");
    mode = b.mode ? b : { mode: "ok" };
    // The keys given out so far stop working.
    if (b.expired)
      for (const c of companies.values()) for (const g of c.grants) g.until = 0;
    // Intuit remembers request ids for a while, nobody knows how long.
    if (b.forget) for (const c of companies.values()) c.memory.clear();
    // Time goes by: everything was made and changed so many days earlier.
    if (b.days)
      for (const c of companies.values()) {
        const made = [
          ...[
            "Customer",
            "Item",
            "Invoice",
            "Payment",
            "RefundReceipt",
          ].flatMap((k) => [...c.list[k].values()]),
          ...[...c.memory.values()].flatMap(([, v]) => Object.values(v)),
        ];
        // Once each, also where a list and the memory hold the same one.
        for (const meta of new Set(made.map((v) => v?.MetaData)))
          for (const k in meta)
            meta[k] = new Date(
              Date.parse(meta[k]) - b.days * 86400000,
            ).toISOString();
      }
    return mode;
  },
  "/__prefs": ({ realm, name, country, rate, ...prefs }) => {
    const c = company(realm);
    Object.assign(c.prefs, prefs);
    if (name) c.name = name;
    if (country) c.country = country;
    if (rate) c.rate = rate;
    return c.prefs;
  },
  "/__edit": ({ realm, entity, id, set }) => {
    const c = company(realm),
      old = c.list[entity].get(id);
    if (set === null) c.list[entity].delete(id);
    else if (set.deposited) c.deposited.add(id);
    else if (old)
      c.list[entity].set(id, {
        ...old,
        MetaData: {
          ...old.MetaData,
          LastUpdatedTime: new Date().toISOString(),
        },
        ...set,
        SyncToken: String(Number(old.SyncToken) + 1),
      });
    else return put(c, entity, { Active: true, ...set });
    const now = c.list[entity].get(id);
    // A payment that goes or moves leaves its invoice open.
    if (entity === "Payment")
      for (const l of [old, now].flatMap((v) => v?.Line || [])) {
        const invoice = c.list.Invoice.get(l.LinkedTxn?.[0]?.TxnId);
        if (invoice)
          invoice.Balance = round(invoice.TotalAmt - paidOn(c, invoice.Id));
      }
    return now || {};
  },
  "/__code": ({ realm, redirect }) => {
    const code = key("code");
    codes.set(code, { realm, redirect });
    company(realm);
    return { code };
  },
  "/__log": () => (log = []),
  "/__reset": () => {
    companies.clear();
    codes.clear();
    log = [];
    mode = { mode: "ok" };
    return {};
  },
};
http
  .createServer(async (req, res) => {
    const url = new URL(req.url, "http://127.0.0.1:" + port);
    let body = "";
    for await (const part of req) body += part;
    try {
      if (url.pathname.startsWith("/__")) {
        if (req.method === "POST")
          return answer(
            res,
            200,
            tools[url.pathname](JSON.parse(body || "{}")),
          );
        if (url.pathname === "/__log") return answer(res, 200, log);
        const c = company(url.searchParams.get("realm") || "1");
        return answer(res, 200, {
          ...Object.fromEntries(
            Object.entries(c.list).map(([k, v]) => [k, [...v.values()]]),
          ),
          wrong: c.wrong,
          grants: c.grants.map((g) => g.gone || "live"),
          keys: c.grants.flatMap((g) => [g.access, g.refresh]),
        });
      }
      // The page where the owner picks a company and says yes.
      if (url.pathname === "/connect/oauth2") {
        const p = url.searchParams,
          back = new URL(p.get("redirect_uri"));
        if (
          p.get("client_id") !== CLIENT.split(":")[0] ||
          p.get("scope") !== "com.intuit.quickbooks.accounting" ||
          p.get("response_type") !== "code" ||
          !p.get("state")
        )
          return answer(res, 400, { error: "invalid_request" });
        back.searchParams.set("state", p.get("state"));
        if (mode.mode === "signin")
          back.searchParams.set("error", "access_denied");
        else {
          const realm = mode.realm || "9130350000000001";
          back.searchParams.set("realmId", realm);
          back.searchParams.set(
            "code",
            tools["/__code"]({ realm, redirect: p.get("redirect_uri") }).code,
          );
        }
        res.writeHead(302, { Location: back.href });
        return res.end();
      }
      if (/^\/(oauth2\/v1|v2\/oauth2)\/tokens\//.test(url.pathname)) {
        log.push({
          method: req.method,
          path: url.pathname,
          type: new URLSearchParams(body).get("grant_type"),
        });
        if (mode.mode === "down") return answer(res, 503, {});
        return signIn(req, res, url.pathname, body);
      }
      if (url.pathname.startsWith("/v3/company/"))
        return await books(req, res, url, body);
      answer(res, 404, {});
    } catch (e) {
      answer(res, 500, { error: String(e.stack) });
    }
  })
  .listen(port, "127.0.0.1");
