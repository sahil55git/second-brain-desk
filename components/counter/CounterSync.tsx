"use client";

import { useEffect, useRef, useState } from "react";
import {missingCopies} from "@/lib/counterJournal";
import {revisionChanged} from "@/lib/rollout";
import { restoreTicket, counterChanged, pendingBills, sendTicket, syncBills, type Ticket } from "@/lib/counterOutbox";

export default function CounterSync({ user, k, refresh, holds, showAmount }: {
  user: string; k: (en: string, kn: string) => string;
  refresh: () => Promise<void>; holds: () => Promise<void>; showAmount: boolean;
}) {
  const [copies,recover]=useState<Ticket[]>([]);
  useEffect(()=>{
    let active=true,revision="",busy=false;
    const check=async()=>{
      if(!user||document.hidden||!navigator.onLine||busy)return;
      busy=true;
      try{
        const r=await fetch("/api/register/revision",{cache:"no-store",signal:AbortSignal.timeout(8000)});
        if(!active||!r.ok)return;
        const v=await r.json();
        if(!v.enabled||!active)return;
        if(revisionChanged(revision,v.revision))await Promise.all([refresh(),holds()]);
        revision=v.revision;
      }catch{/* A dropped poll is retried without touching local bills. */}
      finally{busy=false}
    };
    void check();
    const timer=setInterval(check,10000);
    window.addEventListener("online",check);
    return ()=>{active=false;clearInterval(timer);window.removeEventListener("online",check)};
  },[user,refresh,holds]);
  const [list, setList] = useState<Ticket[]>([]);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState(false);
  const [last, setLast] = useState<{ bill: string; gst?: string; review: boolean }[]>([]);
  const [busy, setBusy] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const run = useRef<(one?: Ticket) => void>(() => {});
  useEffect(() => {
    let active = true, syncing = false;
    recover([]);
    try{void missingCopies(user,new Set(pendingBills(user).map(t=>t.body.clientId))).then(rows=>{if(active)recover(rows)}).catch(()=>{if(active)setFailed(true)})}catch{setFailed(true)}
    setLast([]);
    setOpen(false);
    setBusy(false);
    const read = () => {
      if (!active) return;
      try { setList(pendingBills(user)); setFailed(false); }
      catch { setFailed(true); }
    };
    const flush = async (one?: Ticket) => {
      if (!user || syncing || !active) return;
      syncing = true;
      try {
        if (!pendingBills(user).length) return;
        setBusy(true);
        const results = one ? [await sendTicket(one)] : await syncBills(user);
        const sent = results.filter(r => r.data.details);
        if (active && sent.length) {
          setLast(sent.map(r => ({ bill: r.data.reference + " → #" + r.data.details?.billNo,
            gst: r.gstDocNo, review: !!r.gstError })));
          void refresh();
          void holds();
        }
      } catch { if (active) setFailed(true); }
      finally { syncing = false; if (active) setBusy(false); read(); }
    };
    run.current = flush;
    const retry = () => { if (!document.hidden) void flush(); };
    read();
    retry();
    const timer = setInterval(retry, 30000);
    window.addEventListener(counterChanged, read);
    window.addEventListener("storage", read);
    window.addEventListener("online", retry);
    document.addEventListener("visibilitychange", retry);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener(counterChanged, read);
      window.removeEventListener("storage", read);
      window.removeEventListener("online", retry);
      document.removeEventListener("visibilitychange", retry);
    };
  }, [user, refresh, holds]);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
  }, [open]);
  const refused = copies.length>0 || failed || last.some(r => r.review) || list.some(t => t.error);
  const title = refused ? k("Review", "ಪರಿಶೀಲಿಸಿ") : list.length ? k("Pending", "ಬಾಕಿ") : k("Synced", "ಸಿಂಕ್ ಆಗಿದೆ");
  const button = { minHeight: 44, padding: "6px 11px", borderRadius: 10, border: 0, background: "#164e54", color: "white" };
  return <>
    <button type="button" aria-live="polite" style={{ ...button, flexShrink: 0, background: refused ? "#912f21" : list.length ? "#844700" : "#164e54" }}
      onClick={() => setOpen(true)}>{list.length || failed ? "↻ " : "✓ "}{user ? title : k("Sign in", "ಲಾಗಿನ್")}{list.length || ""}</button>
    <dialog ref={dialog} onClose={() => setOpen(false)} style={{ zIndex: 9000, margin: "auto", width: "min(92vw,420px)", maxHeight: "78vh", overflow: "auto", padding: 18, borderRadius: 16, border: 0, background: "white", color: "#17353a", fontSize: 16 }}>
      <button type="button" style={{ ...button, float: "right" }} onClick={() => setOpen(false)}>× {k("Close", "ಮುಚ್ಚಿ")}</button>
      <h3>{k("Bill sync", "ಬಿಲ್ ಸಿಂಕ್")}</h3>
      {copies.filter(t=>t.body.counterUser===user).map(t=><p key={t.body.clientId}><button style={button} type="button" onClick={()=>{try{restoreTicket(user,t);recover(rows=>rows.filter(x=>x!==t))}catch{setFailed(true)}}}>↻ {k("Recover for review","ಪರಿಶೀಲನೆಗೆ ಮರುಪಡೆಯಿರಿ")} · {t.body.date} · {t.body.clientId.slice(-8)}</button></p>)}
      {failed && <p role="alert">{k("Cannot read storage. Keep device data and tell the owner.", "ಡೇಟಾ ಅಳಿಸಬೇಡಿ. ಮಾಲೀಕರಿಗೆ ತಿಳಿಸಿ.")}</p>}
      {last.map(r => <p key={r.bill}>{k("Synced", "ಸಿಂಕ್ ಆಗಿದೆ")} · {r.bill}
        {r.gst && <> · GST {r.gst}</>}
        {r.review && <strong role="alert"> · {k("Check GST Desk before issuing", "ನೀಡುವ ಮೊದಲು GST ಡೆಸ್ಕ್ ಪರಿಶೀಲಿಸಿ")}</strong>}
      </p>)}
      {list.length ? <>
        <p>{k("Keep this device signed in. Do not enter pending bills again. Ask the owner to check refused bills.", "ಲಾಗಿನ್ ಇರಲಿ. ಬಾಕಿ ಬಿಲ್ ಮತ್ತೆ ಮಾಡಬೇಡಿ. ನಿರಾಕರಿಸಿದ ಬಿಲ್ ಮಾಲೀಕರಿಗೆ ತೋರಿಸಿ.")}</p>
        <button type="button" style={button} disabled={busy} onClick={() => run.current()}>↻ {k("Sync pending", "ಸಿಂಕ್ ಮಾಡಿ")}</button>
      </> : !failed && <p>{k("No pending counter bills", "ಬಾಕಿ ಬಿಲ್ ಇಲ್ಲ")}</p>}
      {list.map(({ body, error, at }) => <div key={body.clientId} style={{ paddingBlock: 12, borderBottom: "1px solid #ccdadd" }}>
        <b>{body.clientId.slice(-8)}</b> · {body.date} {showAmount && "₹" + body.amountInr}
        {error && <><p role="alert">{error}</p>
          <button type="button" style={button} disabled={busy} onClick={() => run.current({ body, error, at })}>↻ {k("Retry same bill", "ಮತ್ತೆ ಪ್ರಯತ್ನಿಸಿ")}</button></>}
      </div>)}
    </dialog>
  </>;
}
