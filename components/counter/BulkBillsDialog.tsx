"use client";

import { useRef, useState } from "react";
import { dueOf, finishBills, planBills, type BulkAction, type BulkBill, type BulkPayment } from "@/lib/bulkBills";
import { trackRequest } from "@/lib/paymentRecovery";
import { rupees } from "@/lib/receipt";
import { TickIcon } from "./OilIcon";

interface Props {
  bulk: BulkAction;
  bulkPay: BulkPayment;
  setBulkPay: (mode: BulkPayment) => void;
  picked: BulkBill[];
  pickedDue: number;
  operator: string;
  k: (english: string, kannada: string) => string;
  clearDraft: (key: string) => void;
  close: () => void;
  refresh: () => Promise<void>;
  complete: (failedKeys: string[], message: { ok: boolean; text: string }) => void;
}

export default function BulkBillsDialog({
  bulk, bulkPay, setBulkPay, picked, pickedDue, operator, k, clearDraft, close, refresh, complete,
}: Props) {
  const [bulkBusy, setBusy] = useState(false);
  const running = useRef(false);
  const plan = planBills(picked, bulk, bulkPay);
  const dueB = picked.filter(b => dueOf(b) > 0);
  const needMode = plan.some(row => row.steps.some(step => step.action === "settle"));
  const oilB = plan.filter(row => row.steps.some(step =>
    step.action === "handover" || (step.action === "settle" && step.release)
  ));

  async function confirm() {
    if (running.current) return;
    running.current = true;
    setBusy(true);
    try {
      const { done, skipped, failed } = await finishBills(plan, async (bill, step) => {
        const res = await trackRequest(operator, bill.no, { ids: bill.ids, ...step });
        if (!res.ok) throw new Error("Bill update failed");
        const json = await res.json();
        if (!json?.data?.track) throw new Error("Missing bill confirmation");
      }, clearDraft);
      const parts = [done + " " + k("bill(s) done", "ಬಿಲ್ ಮುಗಿದಿದೆ")];
      if (skipped.length) parts.push(k("nothing to do for", "ಮಾಡಲು ಏನಿಲ್ಲ") + " " + skipped.join(", "));
      if (failed.length) {
        parts.push(k("Check before retrying", "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸುವ ಮೊದಲು ಪರಿಶೀಲಿಸಿ") + " " +
          failed.map(f => "#" + f.no + " " + (f.step === "handover" ? k("oil", "ಎಣ್ಣೆ") : k("payment", "ಪಾವತಿ"))).join(", "));
      }
      await refresh();
      complete(failed.map(f => f.key), { ok: !failed.length, text: parts.join(" · ") });
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <div className="rp-back" role="dialog" aria-label={k("Finish selected bills", "ಆಯ್ದ ಬಿಲ್‌ಗಳನ್ನು ಮುಗಿಸಿ")} onClick={() => !bulkBusy && close()}>
      <div className="rp-sheet" onClick={(e) => e.stopPropagation()}>
        <div className="rp-head">
          <b>{bulk === "money" ? k("Money received", "ಹಣ ಬಂತು") : bulk === "oil" ? k("Give oil to customers", "ಗ್ರಾಹಕರಿಗೆ ಎಣ್ಣೆ ಕೊಡಿ") : k("Money received + give oil", "ಹಣ ಬಂತು + ಎಣ್ಣೆ ಕೊಡಿ")} · {picked.length} {k("bills", "ಬಿಲ್")}</b>
          <button type="button" disabled={bulkBusy} onClick={close} aria-label="Close">✕</button>
        </div>
        {bulk === "money" && <p className="rp-bulk-note">{dueB.map(b => "#" + b.no).join(", ")}</p>}
        {bulk !== "oil" && <div className="rp-bulk-sum"><span>{dueB.length} {k("bill(s) with money pending", "ಬಿಲ್‌ಗಳಲ್ಲಿ ಹಣ ಬಾಕಿ")}</span><strong>{rupees(pickedDue)}</strong></div>}
        {needMode && (
          <>
            <p className="rp-bulk-note">{k("These bills were saved with no payment mode. Received as:", "ಈ ಬಿಲ್‌ಗಳಿಗೆ ಪಾವತಿ ವಿಧಾನ ಇಲ್ಲ. ಪಡೆದದ್ದು:")}</p>
            <div className="rp-tabs">
              <button type="button" disabled={bulkBusy} className={bulkPay === "CASH" ? "on" : ""} onClick={() => setBulkPay("CASH")}>{k("Cash", "ನಗದು")}</button>
              <button type="button" disabled={bulkBusy} className={bulkPay === "UPI" ? "on" : ""} onClick={() => setBulkPay("UPI")}>UPI</button>
            </div>
          </>
        )}
        {bulk !== "money" && <p className="rp-bulk-note">🛢 {k(`Oil will be given on ${oilB.length} bill(s).`, `${oilB.length} ಬಿಲ್‌ಗಳಲ್ಲಿ ಎಣ್ಣೆ ಕೊಡಲಾಗುತ್ತದೆ.`)}</p>}
        {bulk === "money" && <p className="rp-bulk-note">{k("Oil stays held until you give it. Udhaar (credit) parts are not touched.", "ಎಣ್ಣೆ ಕೊಡುವವರೆಗೆ ಹಿಡಿದಿರುತ್ತದೆ. ಉದ್ರಿ ಭಾಗ ಬದಲಾಗುವುದಿಲ್ಲ.")}</p>}
        <button type="button" className="rp-go" disabled={bulkBusy || !picked.length} onClick={() => void confirm()}>
          {bulkBusy ? "…" : <span className="rp-step"><TickIcon /><b>{k("Confirm", "ಖಚಿತ")} · {picked.length} {k("bills", "ಬಿಲ್")}</b></span>}
        </button>
      </div>
    </div>
  );
}
