import { STOCK_PRODUCTS, STOCK_GAP_CHIP_THRESHOLD_KG } from "./calculations";
import { billNoOf } from "./counterRecords";
import { paise, priceInr } from "./inr";
import { splitInfo } from "./register";

type Row = {
  id: string;
  kind: string;
  amountInr: number;
  qty: number | null;
  rateInr: number | null;
  details: unknown;
  createdByName: string | null;
};
type Event = {
  by: string;
  action: string;
  summary: string;
  before: unknown;
  at: Date;
  entity: string;
};
type Closing = {
  session: string;
  source: string | null;
  stock: unknown;
  systemCashInr: number;
  counterCashInr: number;
  cashMismatch: boolean;
};
type Person = {
  name: string;
  sales: number;
  returns: number;
  transactions: {
    kind: string;
    ref: string;
    amount: number;
    reduction: number;
  }[];
};

export function teamDay(rows: Row[], events: Event[], closings: Closing[]) {
  const groups = new Map<string, Row[]>(),
    people = new Map<string, Person>();
  for (const row of rows) {
    const split = splitInfo(row.details);
    const key = row.kind + (split ? "/group/" + split.id : "/row/" + row.id);
    const list = groups.get(key) ?? [];
    list.push(row);
    groups.set(key, list);
  }
  for (const list of Array.from(groups.values())) {
    const first = list.find((r) => splitInfo(r.details)?.i === 1) ?? list[0];
    const name = first.createdByName?.trim() || "Unassigned";
    const person: Person = people.get(name) ?? {
      name,
      sales: 0,
      returns: 0,
      transactions: [],
    };
    const amount = list.reduce((n, r) => n + paise(r.amountInr), 0);
    const bill = billNoOf(first.details);
    const split = splitInfo(first.details);
    const gross = list.reduce(
      (n, r) =>
        n + (r.qty && r.rateInr ? paise(priceInr(r.qty, r.rateInr)) : 0),
      0,
    );
    // Only compare complete numbered sales and exclude ordinary nearest-rupee rounding.
    const reduction =
      first.kind === "SALE" &&
      bill &&
      (!split || split.n === list.length) &&
      amount < gross &&
      amount !== Math.round(gross / 100) * 100
        ? gross - amount
        : 0;
    if (first.kind === "SALE") person.sales += amount;
    if (first.kind === "SALE_RETURN") person.returns += amount;
    person.transactions.push({
      kind: first.kind,
      ref: bill ? "#" + bill : first.id.slice(-6),
      amount,
      reduction,
    });
    people.set(name, person);
  }
  const alerts = events.flatMap((e) => {
    const before = Array.isArray(e.before) ? e.before : [e.before];
    const sale = before.find((r) => r?.kind === "SALE");
    const reason =
      e.entity === "StaffAccess" &&
      e.action === "DENY" &&
      e.summary === "Counter rate or discount outside permitted range"
        ? "Rate or discount blocked"
        : e.entity === "RegisterEntry" && sale && e.action === "DELETE"
          ? "Sale cancelled"
          : e.entity === "RegisterEntry" && sale && e.action === "EDIT"
            ? "Sale changed"
            : "";
    if (!reason) return [];
    const bill = sale
      ? (before.map((r) => billNoOf(r?.details)).find(Boolean) ?? null)
      : null;
    return [
      {
        reason,
        by: e.by,
        login: e.entity === "StaffAccess",
        at: e.at.toISOString(),
        bill,
        amount:
          sale && e.entity === "RegisterEntry"
            ? before.reduce((n, r) => n + paise(r.amountInr), 0)
            : null,
      },
    ];
  });
  const gaps: {
    session: string;
    label: string;
    value: number;
    unit: string;
  }[] = [];
  for (const c of closings) {
    const cash = paise(c.counterCashInr) - paise(c.systemCashInr);
    if (c.source !== "register-stock" && cash && (c.cashMismatch || cash < 0))
      gaps.push({
        session: c.session,
        label: cash < 0 ? "Cash short" : "Cash over",
        value: cash,
        unit: "INR",
      });
    for (const p of STOCK_PRODUCTS) {
      const gap = (c.stock as Record<string, { gap?: number }> | null)?.[p.key]
        ?.gap;
      if (
        p.hasReportSale &&
        typeof gap === "number" &&
        Math.abs(gap) >= STOCK_GAP_CHIP_THRESHOLD_KG
      )
        gaps.push({
          session: c.session,
          label: p.label + " sales gap",
          value: gap,
          unit: "kg",
        });
    }
  }
  return {
    people: Array.from(people.values()).sort((a, b) =>
      a.name.localeCompare(b.name),
    ),
    alerts,
    gaps,
    cashChecked: closings.some((c) => c.source !== "register-stock"),
    stockChecked: closings.some((c) =>
      STOCK_PRODUCTS.some(
        (p) =>
          p.hasReportSale &&
          typeof (c.stock as Record<string, { gap?: number }> | null)?.[p.key]
            ?.gap === "number",
      ),
    ),
  };
}
