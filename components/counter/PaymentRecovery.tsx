"use client";

import { useEffect, useRef, useState } from "react";
import { acknowledge, attempts, checkPayment, inProgress, recoveryEvent, type Attempt } from "@/lib/paymentRecovery";

export default function PaymentRecovery({ operator, k, refresh }: {
  operator: string; k: (en: string, kn: string) => string; refresh: () => Promise<unknown>;
}) {
  const [rows, setRows] = useState<Attempt[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const read = () => {
      try { setRows(attempts(operator)); }
      catch { setError(true); }
    };
    setError(false);
    read();
    window.addEventListener(recoveryEvent, read);
    window.addEventListener("storage", read);
    return () => {
      window.removeEventListener(recoveryEvent, read);
      window.removeEventListener("storage", read);
    };
  }, [operator]);
  const visible = rows.filter(row => row.operator === operator && !inProgress(row));
  if (!visible.length && !error) return null;
  const button = { padding: "7px 10px", borderRadius: 10, minHeight: 44, color: "#fff", background: "#8a390d", border: 0 };
  const verify = async (row: Attempt) => {
    setBusy(true);
    setError(false);
    try { await checkPayment(row); await refresh(); }
    catch { setError(true); }
    finally { setBusy(false); }
  };
  return <>
    <button type="button" style={button} onClick={() => dialog.current?.showModal()}>
      ⚠ {k("Payment review", "ಪಾವತಿ ಪರಿಶೀಲನೆ")} {visible.length}
    </button>
    <dialog ref={dialog} style={{ zIndex: 9000, margin: "auto", borderRadius: 14, border: 0, padding: 16, width: "min(90vw,440px)", boxSizing: "border-box", maxHeight: "80vh", overflow: "auto", background: "white", color: "#152c30", fontSize: 16 }}>
      <button type="button" style={{ ...button, float: "right" }} onClick={() => dialog.current?.close()}>× {k("Close", "ಮುಚ್ಚಿ")}</button>
      <h3>{k("Payment review", "ಪಾವತಿ ಪರಿಶೀಲನೆ")}</h3>
      <p>{k("Check the register before collecting again. Checking closes any unsaved request. It never charges the customer or verifies a bank transfer.", "ಮತ್ತೆ ಹಣ ಪಡೆಯುವ ಮೊದಲು ರಿಜಿಸ್ಟರ್ ಪರಿಶೀಲಿಸಿ. ಉಳಿಯದ ವಿನಂತಿ ಮುಚ್ಚುತ್ತದೆ. ಬ್ಯಾಂಕ್ ಪಾವತಿಯನ್ನು ಪ್ರತ್ಯೇಕವಾಗಿ ಪರಿಶೀಲಿಸಿ.")}</p>
      {error && <p role="alert">{k("Verification unavailable. Keep device data and check the original account.", "ಪರಿಶೀಲನೆ ಆಗಿಲ್ಲ. ಡೇಟಾ ಅಳಿಸಬೇಡಿ.")}</p>}
      {visible.map(row => <section key={row.attempt} style={{ borderTop: "1px solid #ccdadd", paddingBlock: 12 }}>
        <b>#{row.no} · {({ cashOk: k("Cash", "ನಗದು"), upiOk: "UPI", paidLater: k("Credit collection", "ಉದ್ರಿ ವಸೂಲಿ"), settle: k("Payment", "ಪಾವತಿ") } as Record<string, string>)[row.action]}</b>
        <p>{new Date(row.started).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} · {row.attempt.slice(-8)}</p>
        <p role="status">{row.outcome === "posted" ? k("Recorded. Do not collect again.", "ದಾಖಲಾಗಿದೆ. ಮತ್ತೆ ಹಣ ಪಡೆಯಬೇಡಿ.") :
          row.outcome === "closed" ? k("Request closed without posting. Check the bill and payment proof.", "ವಿನಂತಿ ದಾಖಲಾಗಿಲ್ಲ. ಬಿಲ್ ಮತ್ತು ಪಾವತಿ ಪರಿಶೀಲಿಸಿ.") :
          row.outcome === "refused" ? k("Request refused. Refresh and review the bill.", "ವಿನಂತಿ ನಿರಾಕರಿಸಲಾಗಿದೆ. ಬಿಲ್ ಪರಿಶೀಲಿಸಿ.") :
          k("Confirmation missing", "ದೃಢೀಕರಣ ಬಾಕಿ")}</p>
        {row.outcome ? <button type="button" style={button} disabled={busy} onClick={() => acknowledge(row)}>✓ {k("Reviewed", "ಪರಿಶೀಲಿಸಲಾಗಿದೆ")}</button> :
          <button type="button" style={button} disabled={busy} onClick={() => void verify(row)}>↻ {k("Check register", "ರಿಜಿಸ್ಟರ್ ಪರಿಶೀಲಿಸಿ")}</button>}
      </section>)}
    </dialog>
  </>;
}
