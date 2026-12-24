import {
  CASH_GAP_THRESHOLD_INR,
  computeProductTally,
  type StockProductComputed,
  STOCK_PRODUCTS,
  STOCK_GAP_CHIP_THRESHOLD_KG,
} from "./calculations";
import { groupBills, type SaleRow } from "./counterRecords";
import { isTracked, payStatus, handoverOf } from "./counterTrack";
import { paise } from "./inr";
import { dayBalance } from "./jobWorkBalance";
import {
  postedEntries,
  type RegisterEntryLike,
  type RegisterKind,
  type Mode,
} from "./register";

type Row = SaleRow & { kind: RegisterKind; paymentMode: Mode; updatedAt: Date };
type Count = {
  source: string | null;
  session: string;
  systemCashInr: number;
  counterCashInr: number;
  stock: unknown;
  createdAt: Date;
};
type Input = {
  date: string;
  rows: Row[];
  counts: Count[];
  openingCredit: number;
  expenses: { amountInr: number; category: string }[];
  seed: number;
  output: { oilKg: number; cakeKg: number } | null;
};

export function creditChange(kind: string, mode: string, amount: number) {
  if (kind === "UDHAAR_IN") return -paise(amount);
  if (mode !== "CREDIT") return 0;
  if (kind === "SALE_RETURN") return -paise(amount);
  return kind === "SALE" || kind === "FRESH_CRUSH" ? paise(amount) : 0;
}

export function postedCredit(rows: RegisterEntryLike[]) {
  return postedEntries(rows).reduce(
    (total, r) => total + creditChange(r.kind, r.paymentMode, r.amountInr),
    0,
  );
}

export function closingReview({
  date,
  rows,
  counts,
  openingCredit,
  expenses,
  seed,
  output,
}: Input) {
  const issues: string[] = [];
  const night = counts
    .filter((c) => c.session === "NIGHT")
    .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
  const saved = night.find((c) => c.source !== "register-stock");
  const cash = saved
    ? {
        expected: saved.systemCashInr,
        counted: saved.counterCashInr,
        at: saved.createdAt.toISOString(),
        gap: (paise(saved.counterCashInr) - paise(saved.systemCashInr)) / 100,
      }
    : null;
  if (!cash) issues.push("Night cash count missing");
  else {
    if (cash.gap)
      issues.push(
        Math.abs(cash.gap) >= CASH_GAP_THRESHOLD_INR
          ? "Cash mismatch flagged"
          : "Small cash difference",
      );
    if (rows.some((r) => r.updatedAt.getTime() > Date.parse(cash.at)))
      issues.push(
        "Register changed after the cash count. Check the drawer again.",
      );
  }
  const stock = STOCK_PRODUCTS.map((p) => {
    const cell = night
      .map(
        (c) =>
          (c.stock as Record<string, StockProductComputed> | null)?.[p.key],
      )
      .find((c) => typeof c?.today === "number" && Number.isFinite(c.today));
    const counted = cell?.today ?? null;
    const savedGap =
      p.hasReportSale && typeof cell?.gap === "number" ? cell.gap : null;
    // Legacy counts sometimes only retain the gap. Recompute when the original inputs are available.
    const canRebuild =
      cell &&
      p.hasReportSale &&
      typeof cell.yesterday === "number" &&
      typeof cell.reportSale === "number";
    const gap = canRebuild
      ? (computeProductTally(
          p,
          counted,
          cell.reportSale,
          cell.yesterday,
          cell.yesterdaySource,
          cell,
        ).gap ?? null)
      : savedGap;
    const inconsistent =
      gap !== null &&
      savedGap !== null &&
      Math.round(gap * 1000) !== Math.round(savedGap * 1000);
    if (inconsistent)
      issues.push(
        p.label +
          " · saved stock difference disagrees with movements. Verify the tally.",
      );
    return {
      name: p.label,
      counted,
      expected: gap === null ? null : Number(((counted ?? 0) + gap).toFixed(3)),
      flag:
        inconsistent ||
        (gap !== null && Math.abs(gap) >= STOCK_GAP_CHIP_THRESHOLD_KG),
      compare: p.hasReportSale,
    };
  });
  if (stock.some((s) => s.counted === null))
    issues.push("Some night stock counts are missing");
  if (stock.some((s) => s.compare && s.counted !== null && s.expected === null))
    issues.push("Stock comparison incomplete");
  if (stock.some((s) => s.flag)) issues.push("Stock difference flagged");

  const posted = postedEntries(rows);
  const sum = (match: (r: Row) => boolean) =>
    posted.reduce((n, r) => n + (match(r) ? paise(r.amountInr) : 0), 0) / 100;
  const upi = sum(
    (r) =>
      r.paymentMode === "UPI" &&
      ["SALE", "FRESH_CRUSH", "UDHAAR_IN"].includes(r.kind),
  );
  const refunds = sum(
    (r) => r.kind === "SALE_RETURN" && r.paymentMode === "UPI",
  );
  const credit = sum(
    (r) =>
      r.paymentMode === "CREDIT" && ["SALE", "FRESH_CRUSH"].includes(r.kind),
  );
  const collected = sum((r) => r.kind === "UDHAAR_IN");
  const balance =
    posted.reduce(
      (n, r) => n + creditChange(r.kind, r.paymentMode, r.amountInr),
      openingCredit,
    ) / 100;
  const pending: string[] = [],
    held: string[] = [];
  let checked = 0;
  for (const b of groupBills(rows, (item, label) => label || item || "")) {
    if (!isTracked(b.track)) continue;
    const status = payStatus(b.modes, b.track);
    if (b.track.payPending || status.cashDue || status.upiDue)
      pending.push("#" + b.no);
    if (handoverOf(b.track) === "HELD") held.push("#" + b.no);
    if (!b.track.payPending && b.track.upiOk)
      checked += paise(b.modes.UPI || 0);
  }
  if (pending.length) issues.push("Pending counter payments");
  if (held.length) issues.push("Oil awaiting handover");
  const mill = output
    ? {
        oil: output.oilKg,
        cake: output.cakeKg,
        ...dayBalance(seed, output.oilKg, output.cakeKg),
      }
    : null;
  if (seed && !mill) issues.push("Job-work output missing");
  if (mill?.flag || (mill && !seed && mill.outKg))
    issues.push("Check job-work intake against output");
  const spending = posted
    .filter((r) => ["EXPENSE", "PAYMENT", "OWNER_DRAW"].includes(r.kind))
    .map((r) => ({
      label: r.itemLabel || r.item || r.kind,
      amount: r.amountInr,
      mode: r.paymentMode,
    }));
  return {
    date,
    cash,
    stock,
    upi,
    refunds,
    checked: checked / 100,
    credit,
    collected,
    balance,
    pending,
    held,
    seed,
    mill,
    issues,
    spending,
    expense: sum((r) => r.kind === "EXPENSE"),
    payments: sum((r) => r.kind === "PAYMENT"),
    draw: sum((r) => r.kind === "OWNER_DRAW"),
    desk: expenses.reduce((n, r) => n + paise(r.amountInr), 0) / 100,
    deskItems: expenses.map((r) => ({
      label: r.category,
      amount: r.amountInr,
    })),
  };
}

export type Review = ReturnType<typeof closingReview>;
export function approvalError(
  report: Review,
  verified: unknown,
  note: unknown,
) {
  if (!report.cash) return "Save a night cash count first.";
  if (typeof verified !== "string" || !/^\d{1,10}(\.\d{1,2})?$/.test(verified))
    return "Enter the actual UPI receipts, including zero.";
  if (typeof note !== "string" || note.length > 500)
    return "Use a note of up to 500 characters.";
  if (
    (report.issues.length || paise(Number(verified)) !== paise(report.upi)) &&
    !note.trim()
  )
    return "Explain the exceptions before approval.";
  return "";
}
