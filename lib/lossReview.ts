import type { BizData, DateSpan } from "./bizReports";
import { groupBills } from "./counterRecords";
import { isTracked, payStatus } from "./counterTrack";
import { paise } from "./inr";
import { STOCK_PRODUCTS, STOCK_GAP_CHIP_THRESHOLD_KG } from "./calculations";

export function lossReview(d: BizData, s: DateSpan) {
  const events: {
    date: string;
    area: string;
    detail: string;
    check: string;
  }[] = [];
  const add = (date: string, area: string, detail: string, check: string) => {
    if (date >= s.from && date <= s.to)
      events.push({ date, area, detail, check });
  };
  const refs = new Map<string, { date: string; no: string }>();
  const bills = groupBills(
    d.register
      .filter((r) => r.date <= s.to && r.kind === "SALE")
      .map((r) => ({ ...r, createdByName: null })),
    (i, l) => l || i || "",
  );
  for (const b of bills.sort((x, y) =>
    x.createdAt.localeCompare(y.createdAt),
  )) {
    if (!isTracked(b.track)) continue;
    const due = payStatus(b.modes, b.track);
    if (
      b.track.handover === "GIVEN" &&
      (b.track.payPending || due.cashDue > 0 || due.upiDue > 0)
    )
      add(
        b.date,
        "Handover",
        "#" + b.no + " · goods marked given with payment pending",
        "Check the bill and receipt before collecting again.",
      );
    const proof = b.track.upiOk;
    if (!proof || b.track.payPending || !b.modes.UPI) continue;
    if (proof.amount && paise(proof.amount) !== paise(b.modes.UPI))
      add(
        b.date,
        "UPI",
        "#" +
          b.no +
          " · proof ₹" +
          proof.amount +
          " vs bill UPI ₹" +
          b.modes.UPI,
        "Match the bank entry, including combined receipts.",
      );
    const ref = proof.ref?.replace(/\s/g, "").toUpperCase();
    if (ref) {
      const first = refs.get(ref);
      if (first)
        add(
          b.date,
          "UPI",
          "#" +
            b.no +
            " shares a reference with #" +
            first.no +
            " (" +
            first.date +
            ")",
          "Check for one transfer covering multiple bills.",
        );
      else refs.set(ref, b);
    }
  }
  const reversed = new Set(
    (d.adjustments || [])
      .filter((a) => a.date <= s.to && a.reversesId)
      .map((a) => a.reversesId),
  );
  const names = new Map(d.items.map((i) => [i.id, i.name]));
  for (const a of d.adjustments || [])
    if (a.qtyDelta < 0 && !reversed.has(a.id) && a.reason !== "REVERSAL")
      add(
        a.date,
        "Stock",
        (names.get(a.itemId) || a.itemId) +
          " · " +
          a.qtyDelta +
          " · " +
          a.reason.replace(/_/g, " "),
        "Verify the physical count and recorded reason.",
      );
  for (const c of d.closings) {
    if (!("source" in c && c.source === "register-stock") && c.cashMismatch)
      add(
        c.date,
        "Cash",
        c.session +
          " · expected ₹" +
          c.systemCashInr +
          " vs counted ₹" +
          c.counterCashInr,
        "Check the count and recorded payouts.",
      );
    for (const p of STOCK_PRODUCTS) {
      const gap = c.stock?.[p.key]?.gap;
      if (
        p.hasReportSale &&
        gap != null &&
        Math.abs(gap) >= STOCK_GAP_CHIP_THRESHOLD_KG
      )
        add(
          c.date,
          "Stock",
          c.session + " · " + p.label + " · sales gap " + gap + " kg",
          gap > 0
            ? "Possible unrecorded stock movement. Reconcile receipts, sales and spills."
            : "Check stock additions and scale totals.",
        );
    }
  }
  return events.sort((a, b) => b.date.localeCompare(a.date));
}
