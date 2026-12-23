import {
  CATALOG,
  normalizeFreshCrush,
  postedEntries,
  splitInfo,
  type RegisterEntryLike,
} from "./register";
import { paise, priceInr } from "./inr";

type Entry = RegisterEntryLike & {
  id: string;
  itemLabel: string | null;
  qty: number | null;
  unit: string | null;
};
type Line = {
  id: string;
  itemId: string | null;
  name: string;
  unit: string;
  qty: number;
  lineTotalInr: number;
};
type Buy = {
  itemId: string;
  sku: string | null;
  unit: string;
  date: string;
  rate: number;
};
type Job = {
  seedKg: number;
  cakeOwnership: string;
  settlementRatePerKg: number | null;
};
type Product = {
  key: string;
  name: string;
  unit: string;
  source: "Retail" | "Mill" | "Invoice";
  buy: Buy | null;
  lots: { qty: number; amount: number }[];
};
const norm = (v: string) => v.trim().toLowerCase();
export function profitInputs(
  rows: Entry[],
  buys: Buy[],
  jobs: Job[],
  expenses: number,
  invoice: Line[],
  refunds: {
    lines: unknown;
    refundInr: number;
    invoice: { lineItems: Line[] };
  }[],
) {
  const products = new Map<string, Product>();
  let pending = 0,
    registerExpenses = 0,
    fees = 0,
    payouts = 0,
    missingJobs = 0;
  const add = (
    source: Product["source"],
    id: string,
    name: string,
    unit: string,
    qty: number,
    amount: number,
    auto = true,
  ) => {
    unit = norm(unit);
    const key = JSON.stringify([source, id, unit]);
    const matches = auto
      ? buys.filter(
          (b) =>
            norm(b.unit) === unit &&
            (source === "Invoice"
              ? b.itemId === id
              : norm(b.sku ?? "") === norm(id)),
        )
      : [];
    const buy = matches.length === 1 && matches[0].rate > 0 ? matches[0] : null;
    const p: Product = products.get(key) ?? {
      key,
      name,
      source,
      unit,
      buy,
      lots: [],
    };
    p.lots.push({ qty, amount });
    products.set(key, p);
  };
  const posted = new Set(postedEntries(rows).map((r) => r.id));
  const groups = new Map<string, Entry[]>();
  for (const r of rows) {
    if (r.kind === "EXPENSE") {
      registerExpenses += paise(r.amountInr);
      continue;
    }
    if (!["SALE", "SALE_RETURN", "FRESH_CRUSH"].includes(r.kind)) continue;
    const split = splitInfo(r.details);
    const k = r.kind + ":" + (split ? "split:" + split.id : r.id);
    const g = groups.get(k) ?? [];
    g.push(r);
    groups.set(k, g);
  }
  for (const group of Array.from(groups.values())) {
    const sp = splitInfo(group[0].details);
    if (group.some((r) => !posted.has(r.id)) || (sp && sp.n !== group.length)) {
      pending++;
      continue;
    }
    const lines = new Map<number, Entry[]>();
    for (const r of group) {
      const n = Number(
        (r.details as { bill?: { line?: number } } | null)?.bill?.line ?? 1,
      );
      const line = lines.get(n) ?? [];
      line.push(r);
      lines.set(n, line);
    }
    for (const line of Array.from(lines.values())) {
      const first =
        line.find((r) => r.qty != null) ??
        line.find((r) => normalizeFreshCrush(r.details)) ??
        line[0];
      const amount = line.reduce((a, r) => a + paise(r.amountInr), 0);
      const name =
        first.itemLabel ||
        CATALOG.SALE?.find((i) => i.key === first.item)?.en ||
        first.item ||
        "Unitemised sale";
      if (first.kind === "FRESH_CRUSH") {
        const d = normalizeFreshCrush(first.details);
        add(
          "Mill",
          "seed:" + (first.item || name),
          name + " · seed",
          d ? "kg" : "batch",
          d?.seedKg ?? 1,
          amount,
          !!first.item && !!d,
        );
      } else {
        const sign = first.kind === "SALE_RETURN" ? -1 : 1;
        const measured = !!first.qty && first.qty > 0 && !!first.unit;
        const identified = first.item && first.item !== "other";
        add(
          "Retail",
          identified ? first.item! : name,
          name,
          measured ? first.unit! : "entry",
          sign * (measured ? first.qty! : 1),
          sign * amount,
          !!identified && measured,
        );
      }
    }
  }
  for (const l of invoice)
    add(
      "Invoice",
      l.itemId || l.name,
      l.name,
      l.unit,
      l.qty,
      paise(l.lineTotalInr),
      !!l.itemId,
    );
  for (const refund of refunds) {
    const parts = Array.isArray(refund.lines) ? refund.lines : [];
    let sum = 0;
    for (const part of parts) {
      const l = refund.invoice.lineItems.find((x) => x.id === part?.lineId);
      if (!l || !Number.isFinite(part.amountInr) || !(part.qty > 0)) continue;
      sum += paise(part.amountInr);
      add(
        "Invoice",
        l.itemId || l.name,
        l.name,
        l.unit,
        -part.qty,
        -paise(part.amountInr),
        !!l.itemId,
      );
    }
    const diff = paise(refund.refundInr) - sum;
    if (diff)
      add("Invoice", "refund", "Unmatched refund", "entry", -1, -diff, false);
  }
  for (const j of jobs) {
    if (j.settlementRatePerKg == null) {
      missingJobs++;
      continue;
    }
    const gross = paise(priceInr(j.seedKg, j.settlementRatePerKg));
    if (j.cakeOwnership === "SHOP") payouts += gross;
    else fees += gross;
  }
  return {
    products: Array.from(products.values()),
    pending,
    registerExpenses,
    expenses: paise(expenses),
    fees,
    payouts,
    missingJobs,
    jobs: jobs.length,
  };
}
export type ProfitInputs = ReturnType<typeof profitInputs>;
export function profitDay(
  d: ProfitInputs,
  overrides: Record<string, string>,
  invoices = false,
  extraExpenses = false,
) {
  let retail = 0,
    mill = d.fees - d.payouts,
    missing = d.missingJobs,
    below = 0;
  const products = d.products
    .filter((p) => invoices || p.source !== "Invoice")
    .map((p) => {
      const raw = overrides[p.key]?.trim();
      const rate = raw ? Number(raw) : p.buy?.rate;
      const known =
        !!rate &&
        Number.isFinite(rate) &&
        rate > 0 &&
        Number.isSafeInteger(paise(rate));
      let amount = 0,
        qty = 0,
        cost = 0,
        losses = 0,
        valid = known;
      for (const lot of p.lots) {
        qty += lot.qty;
        amount += lot.amount;
        if (!known) continue;
        const c = paise(priceInr(lot.qty, rate!));
        if (!Number.isSafeInteger(c)) {
          valid = false;
          continue;
        }
        cost += c;
        if (lot.qty > 0 && lot.amount < c) losses++;
      }
      const gross = valid ? amount - cost : null;
      if (gross === null) missing++;
      else if (p.source === "Mill") mill += gross;
      else retail += gross;
      below += losses;
      return {
        ...p,
        amount,
        qty,
        losses,
        gross,
        rate: valid ? rate : null,
        margin: gross !== null && amount > 0 ? (100 * gross) / amount : null,
      };
    });
  const expense = d.registerExpenses + (extraExpenses ? d.expenses : 0);
  return {
    products,
    expense,
    retail,
    mill,
    below,
    missing,
    net: missing ? null : retail + mill - expense,
  };
}
