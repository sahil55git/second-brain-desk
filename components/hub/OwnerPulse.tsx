import { useMemo, useState } from "react";
import type { BizData } from "@/lib/bizReports";
import { ownerPulse } from "@/lib/ownerPulse";
const money = (v: number) =>
  "₹" + v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
export default function OwnerPulse({
  data,
  today,
}: {
  data: BizData;
  today: string;
}) {
  const pulse = useMemo(() => ownerPulse(data, today), [data, today]);
  const key = JSON.stringify(pulse);
  const [answer, setAnswer] = useState({ key: "", text: "" }),
    [busy, setBusy] = useState(false);
  async function ask() {
    setBusy(true);
    try {
      const res = await fetch("/api/reports/brief", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: key,
      });
      const body = await res.json();
      setAnswer({
        key,
        text: res.ok ? "AI · " + body.provider + "\n" + body.text : body.error,
      });
    } catch {
      setAnswer({ key, text: "Could not connect. Retry when online." });
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="hub-card">
      <h3>Owner briefing · Quick Register</h3>
      <p>
        Today so far vs the full previous day. Net sales exclude returns.
        Invoice desk excluded.
      </p>
      <div className="hub-grid2">
        {[pulse.current, pulse.prior].map((d) => (
          <div key={d.day}>
            <b>
              {d.day} ·{" "}
              {d.postedRows ? money(d.net) + " net" : "No posted rows"}
            </b>
            {!!d.postedRows && (
              <p>
                Returns {money(d.returns)} · Expenses {money(d.expenses)}
                <br /> New credit {money(d.credit)} · Collected{" "}
                {money(d.collections)}
              </p>
            )}
          </div>
        ))}
      </div>
      {pulse.change !== null && <p>Sales difference {money(pulse.change)}</p>}
      <button
        className="hub-btn"
        disabled={busy || !pulse.current.postedRows}
        onClick={ask}
      >
        {busy ? "Preparing…" : "✦ Generate AI brief"}
      </button>
      <p className="hub-m">
        Sends these aggregate figures to your configured AI provider on request.
        Check the figures before acting.
      </p>
      {answer.key === key && (
        <p role="status" style={{ whiteSpace: "pre-wrap" }}>
          {answer.text}
        </p>
      )}
    </section>
  );
}
