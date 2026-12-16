import { handoverOf, isTracked, oilBlockedAmount, payStatus, type BillTrack } from "./counterTrack";

export type BulkAction = "money" | "oil" | "both";
export type BulkPayment = "CASH" | "UPI";
export interface BulkBill {
  key: string;
  no: string;
  ids: string[];
  total: number;
  modes: Record<string, number>;
  track: BillTrack;
}
export type BillStep =
  | { action: "cashOk" | "upiOk" }
  | { action: "settle"; parts: { mode: BulkPayment; amount: number }[]; upiConfirmed: boolean; release: boolean }
  | { action: "handover"; value: "GIVEN" };

// Credit is collected separately. Historical untracked sales never enter this flow.
export function dueOf(bill: BulkBill) {
  if (!isTracked(bill.track)) return 0;
  if (bill.track.payPending) return bill.total;
  const { cashDue, upiDue } = payStatus(bill.modes, bill.track);
  return cashDue + upiDue;
}

export function oilHeldOf(bill: BulkBill) {
  return isTracked(bill.track) && handoverOf(bill.track) === "HELD";
}

export function oilReadyOf(bill: BulkBill) {
  return oilHeldOf(bill) && !bill.track.payPending && oilBlockedAmount(bill.modes, bill.track) <= 0;
}

export function selectedBills(bills: BulkBill[], keys: string[]) {
  const selected = new Set(keys);
  const picked = bills.filter(b => selected.has(b.key));
  return { picked, pickedDue: picked.reduce((sum, b) => sum + dueOf(b), 0) };
}

// Queue settlement can release goods in the same request. Other bills must
// finish each outstanding payment step before requesting handover.
export function billSteps(bill: BulkBill, action: BulkAction, mode: BulkPayment): BillStep[] {
  if (!isTracked(bill.track)) return [];
  if (action === "oil") return oilReadyOf(bill) ? [{ action: "handover", value: "GIVEN" }] : [];
  if (bill.track.payPending) {
    return bill.total > 0 ? [{
      action: "settle", parts: [{ mode, amount: bill.total }],
      upiConfirmed: mode === "UPI", release: action === "both",
    }] : [];
  }
  const steps: BillStep[] = [];
  const { cashDue, upiDue } = payStatus(bill.modes, bill.track);
  if (cashDue > 0) steps.push({ action: "cashOk" });
  if (upiDue > 0) steps.push({ action: "upiOk" });
  if (action === "both" && oilHeldOf(bill)) steps.push({ action: "handover", value: "GIVEN" });
  return steps;
}

export function planBills(bills: BulkBill[], action: BulkAction, mode: BulkPayment) {
  return bills.map(bill => ({ bill, steps: billSteps(bill, action, mode) }));
}

export async function finishBills(
  plan: ReturnType<typeof planBills>,
  post: (bill: BulkBill, step: BillStep) => Promise<void>,
  clearDraft: (key: string) => void,
) {
  let done = 0;
  const skipped: string[] = [];
  const failed: { key: string; no: string; step: BillStep["action"] }[] = [];
  for (const { bill, steps } of plan) {
    if (!steps.length) { skipped.push("#" + bill.no); continue; }
    for (let i = 0; i < steps.length; i++) {
      const step = steps[i];
      try {
        await post(bill, step);
      } catch {
        failed.push({ key: bill.key, no: bill.no, step: step.action });
        break;
      }
      if (step.action !== "handover" && (!steps[i + 1] || steps[i + 1].action === "handover")) {
        clearDraft(bill.key);
      }
      if (i === steps.length - 1) done++;
    }
  }
  return { done, failed, skipped };
}

// The preview and the submitted steps must always come from the same plan.
// Only undecided queue bills accept a mode override. Sum in paise.
export function reviewBatch(bills: BulkBill[], action: BulkAction, mode: BulkPayment,
  overrides: ReadonlyMap<string, BulkPayment>) {
  let cash = 0, upi = 0;
  const rows = bills.map(bill => {
    const selected = overrides.get(bill.key) ?? mode;
    const steps = billSteps(bill, action, selected);
    const status = payStatus(bill.modes, bill.track);
    let c = 0, u = 0, release = false, editable = false;
    for (const step of steps) {
      if (step.action === "cashOk") c = Math.round(status.cashDue * 100);
      if (step.action === "upiOk") u = Math.round(status.upiDue * 100);
      if (step.action === "handover") release = true;
      if (step.action === "settle") {
        editable = true;
        release = step.release;
        for (const part of step.parts) {
          if (part.mode === "CASH") c += Math.round(part.amount * 100);
          else u += Math.round(part.amount * 100);
        }
      }
    }
    cash += c;
    upi += u;
    return { bill, steps, selected, editable, release, cash: c / 100, upi: u / 100 };
  });
  return { rows, cash: cash / 100, upi: upi / 100,
    count: rows.filter(row => row.steps.length).length,
    signature: JSON.stringify(rows.map(r => [r.bill.key, r.bill.ids, r.cash, r.upi, r.steps])) };
}
