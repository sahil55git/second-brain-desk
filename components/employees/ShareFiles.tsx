"use client";

// "Share PDF" as one big button, with the other ways (save, Excel, message) in a menu next to it.
import { useEffect, useState } from "react";
import { Dropdown, MenuBtn, MenuHead } from "@/components/barrels/Menus";

type How = "shared" | "saved" | "cancelled" | void;
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ t: string; bad?: boolean } | null>(null);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 5000);
    return () => clearTimeout(t);
  }, [msg]);
  const run = async (f: () => Promise<How>, what: string, quiet = false) => {
    setBusy(true);
    setMsg(null);
    try {
      const how = await f();
      if (!quiet && how !== "cancelled") setMsg({ t: how === "shared" ? `${what} shared ✓` : `${what} saved to Downloads ✓` });
    } catch (e) {
      setMsg({ t: e instanceof Error ? e.message : `Could not make the ${what}.`, bad: true });
    } finally {
      setBusy(false);
    }
  };
  return { busy, msg, run };
}

export default function ShareFiles({ off, pdf, excel, message, children }: {
  off: boolean;
  pdf: (save: boolean) => Promise<How>;
  excel: (save: boolean) => Promise<How>;
  message?: () => string;
  /** more menu items, for the same screen */
  children?: (close: () => void) => React.ReactNode;
}) {
  const { busy, msg, run } = useBusy();
  return (
    <>
      <div className="emp-share bd-noprint">
        <button type="button" className="bd-btn primary" disabled={off || busy} onClick={() => run(() => pdf(false), "PDF")}>{busy ? "Making the file…" : "📄 Share PDF"}</button>
        <Dropdown label="⋯ More" className="bd-btn" width={270}>
          {(close) => (
            <>
              <MenuHead>PDF</MenuHead>
              <MenuBtn off={off || busy} onClick={() => { close(); void run(() => pdf(true), "PDF"); }}>⬇️ Save PDF (to open or print)</MenuBtn>
              <MenuHead>EXCEL</MenuHead>
              <MenuBtn off={off || busy} onClick={() => { close(); void run(() => excel(false), "Excel file"); }}>📊 Share Excel, full detail</MenuBtn>
              <MenuBtn off={off || busy} onClick={() => { close(); void run(() => excel(true), "Excel file"); }}>⬇️ Save Excel</MenuBtn>
              {message && (
                <>
                  <MenuHead>MESSAGE</MenuHead>
                  <MenuBtn off={off} onClick={() => { close(); window.open(`https://wa.me/?text=${encodeURIComponent(message())}`, "_blank", "noopener"); }}>💬 WhatsApp summary (text)</MenuBtn>
                </>
              )}
              {children?.(close)}
            </>
          )}
        </Dropdown>
      </div>
      {msg && <div className={msg.bad ? "bd-err" : "bd-ok"} role="status">{msg.t}</div>}
    </>
  );
}
