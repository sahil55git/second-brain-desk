"use client";

import { useRef, useState } from "react";
import { finishBills, reviewBatch, type BulkAction, type BulkBill, type BulkPayment } from "@/lib/bulkBills";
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
  const [overrides, setOverrides] = useState(new Map<string, BulkPayment>());
  const [checked, setChecked] = useState("");
  const { rows: plan, cash, upi, count, signature } = reviewBatch(picked, bulk, bulkPay, overrides);
  const needMode = plan.some(row => row.editable);
  const oilB = plan.filter(row => row.release);
  const ready = count > 0 && (!upi || checked === signature);

  async function confirm() {
    if (running.current || !ready) return;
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
        {needMode && plan.filter(r => r.editable).length > 1 && <>
          <p className="rp-bulk-note">{k("Set all undecided bills", "ಪಾವತಿ ವಿಧಾನ ಆಯ್ಕೆ ಮಾಡದ ಎಲ್ಲ ಬಿಲ್‌ಗಳಿಗೆ")}</p>
          <div className="rp-tabs">
            {(["CASH", "UPI"] as const).map(m => <button type="button" key={m} disabled={bulkBusy}
              onClick={() => { setBulkPay(m); setOverrides(new Map()); setChecked(""); }}>
              {m === "CASH" ? "₹ " + k("All cash", "ಎಲ್ಲ ನಗದು") : "▦ " + k("All UPI", "ಎಲ್ಲ UPI")}
            </button>)}
          </div>
        </>}
        <div className="rp-review">
          {plan.map(row => <div key={row.bill.key}>
            <b>#{row.bill.no}</b>
            {row.cash > 0 && <span>{k("Cash", "ನಗದು")} {rupees(row.cash)}</span>}
            {row.upi > 0 && <span>UPI {rupees(row.upi)}</span>}
            {row.release && <span>🛢 {k("Give oil", "ಎಣ್ಣೆ ಕೊಡಿ")}</span>}
            {!row.steps.length && <span>{k("Skipped", "ಬಿಟ್ಟುಬಿಡಿ")}</span>}
            {row.editable && <div className="rp-tabs" role="group" aria-label={"#" + row.bill.no}>
              {(["CASH", "UPI"] as const).map(m => <button key={m} type="button" disabled={bulkBusy}
                aria-pressed={row.selected === m} className={row.selected === m ? "on" : ""}
                onClick={() => { setOverrides(prev => new Map(prev).set(row.bill.key, m)); setChecked(""); }}>
                {m === "CASH" ? "₹ " + k("Cash", "ನಗದು") : "▦ UPI"}
              </button>)}
            </div>}
          </div>)}
        </div>
        {bulk !== "oil" && <div className="rp-bulk-sum" aria-live="polite">
          <span>{k("Cash", "ನಗದು")} {rupees(cash)}<br/>UPI {rupees(upi)}</span>
          <strong>{rupees(pickedDue)}</strong>
        </div>}
        {upi > 0 && <label className="rp-verify">
          <input type="checkbox" disabled={bulkBusy} checked={checked === signature}
            onChange={e => setChecked(e.target.checked ? signature : "")}/>
          {k("I verified each UPI receipt", "ಪ್ರತಿ UPI ಪಾವತಿ ಬಂದಿರುವುದನ್ನು ಪರಿಶೀಲಿಸಿದ್ದೇನೆ")} · {rupees(upi)}
        </label>}
        {bulk !== "money" && <p className="rp-bulk-note">🛢 {k(`Oil will be given on ${oilB.length} bill(s).`, `${oilB.length} ಬಿಲ್‌ಗಳಲ್ಲಿ ಎಣ್ಣೆ ಕೊಡಲಾಗುತ್ತದೆ.`)}</p>}
        {bulk === "money" && <p className="rp-bulk-note">{k("Oil stays held until you give it. Udhaar (credit) parts are not touched.", "ಎಣ್ಣೆ ಕೊಡುವವರೆಗೆ ಹಿಡಿದಿರುತ್ತದೆ. ಉದ್ರಿ ಭಾಗ ಬದಲಾಗುವುದಿಲ್ಲ.")}</p>}
        <button type="button" className="rp-go" disabled={bulkBusy || !ready} onClick={() => void confirm()}>
          {bulkBusy ? "…" : <span className="rp-step"><TickIcon /><b>{k("Confirm", "ಖಚಿತ")} · {count} {k("bills", "ಬಿಲ್")}</b></span>}
        </button>
      </div>
    </div>
  );
}
