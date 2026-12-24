"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { businessDate } from "@/lib/register";
import { approvalError, type Review } from "@/lib/dayClosing";
import { roundInr } from "@/lib/inr";
import "./closing.css";

type Data = {
  report: Review;
  version: string;
  previous: string;
  approved: boolean;
  last: null | { by: string; at: string; verified: string; note: string };
};
const rs = (value: number) =>
  "₹" + value.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const when = (at: string) =>
  new Date(at).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
const url = (date: string) => "/api/reports/closing?date=" + date;

export default function Closing() {
  const [date, setDate] = useState(() => businessDate(Date.now()));
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<Data | null>(null);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [verified, setVerified] = useState("");
  const [note, setNote] = useState("");
  function refresh() {
    setData(null);
    setReload((n) => n + 1);
  }
  useEffect(() => {
    const abort = new AbortController();
    setMessage("");
    setData(null);
    setVerified("");
    setNote("");
    if (date)
      fetch(url(date), { signal: abort.signal, cache: "no-store" })
        .then(async (res) => {
          const value = await res.json();
          if (abort.signal.aborted) return;
          if (!res.ok) {
            setMessage(value.error);
            return;
          }
          setData(value);
          if (value.approved) {
            setVerified(value.last.verified);
            setNote(value.last.note);
          }
        })
        .catch(() => {
          if (!abort.signal.aborted)
            setMessage("Could not load. Refresh to retry.");
        });
    return () => abort.abort();
  }, [date, reload]);
  async function approve() {
    if (
      !data ||
      busy ||
      data.approved ||
      !window.confirm("Lock this report copy in the owner audit log?")
    )
      return;
    setBusy(true);
    setMessage("");
    try {
      const res = await fetch(url(date), {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          version: data.version,
          previous: data.previous,
          verified,
          note,
        }),
      });
      if (res.ok) refresh();
      else setMessage((await res.json()).error);
    } catch {
      setMessage("Approval status unknown. Refresh to check.");
    } finally {
      setBusy(false);
    }
  }
  const r = data?.report;
  const diff =
    r && /^\d{1,10}(\.\d{1,2})?$/.test(verified)
      ? roundInr(Number(verified) - r.upi)
      : null;
  const error = r ? approvalError(r, verified, note) : "";
  const summary = r
    ? [
        "Mahadev • " +
          date +
          " • " +
          (data?.approved ? "Approved snapshot" : "Draft"),
        r.cash
          ? "Cash counted " +
            rs(r.cash.counted) +
            " / expected " +
            rs(r.cash.expected) +
            " • difference " +
            rs(r.cash.gap)
          : "Night cash missing",
        "Register UPI receipts " +
          rs(r.upi) +
          " • verified " +
          (diff === null ? "—" : rs(Number(verified))) +
          " • refunds " +
          rs(r.refunds),
        "Credit " +
          rs(r.credit) +
          " • collected " +
          rs(r.collected) +
          " • net due " +
          rs(r.balance),
        "Register expenses " +
          rs(r.expense) +
          " • payments " +
          rs(r.payments) +
          " • draws " +
          rs(r.draw) +
          " • separate expense desk " +
          rs(r.desk),
        "Unpaid " +
          r.pending.length +
          " • held " +
          r.held.length +
          " • stock flagged " +
          r.stock.filter((s) => s.flag).length,
        "Job-work seed " +
          r.seed +
          " kg" +
          (r.mill
            ? " • oil " +
              r.mill.oil +
              " kg • khalli " +
              r.mill.cake +
              " kg • difference " +
              r.mill.lossKg +
              " kg"
            : " • no output recorded"),
        ...r.issues,
        ...(diff ? ["UPI difference " + rs(diff)] : []),
      ].join("\n")
    : "";
  return (
    <main className="night-review">
      <Link href="/reports">‹ Reports</Link>
      <h1>Day closing</h1>
      <div className="nr-tools">
        <input
          type="date"
          aria-label="Business date"
          disabled={busy}
          value={date}
          max={businessDate(Date.now())}
          onChange={(e) => {
            setData(null);
            setDate(e.target.value);
          }}
        />
        <button disabled={busy} onClick={refresh}>
          ↻ Refresh
        </button>
        <Link href="/cash">Cash tally</Link>
        <Link href="/stock">Stock tally</Link>
      </div>
      {!data && (
        <p role="status">{message || (date ? "Loading…" : "Select a date")}</p>
      )}
      {data && r && (
        <>
          <h2>
            {data.approved
              ? "✓ Approved snapshot"
              : data.last
                ? "Changed since approval · review again"
                : "Awaiting owner review"}
          </h2>
          {data.last && (
            <p>
              Last approval by {data.last.by} · {when(data.last.at)} IST
            </p>
          )}
          {(r.issues.length > 0 || !!diff) && (
            <ul className="nr-alert">
              {r.issues.map((i) => (
                <li key={i}>{i}</li>
              ))}
              {!!diff && <li>UPI difference {rs(diff)}</li>}
            </ul>
          )}
          <div className="nr-grid">
            <section>
              <h2>Night cash</h2>
              {r.cash ? (
                <>
                  <strong>{rs(r.cash.counted)} counted</strong>
                  <p>
                    Expected {rs(r.cash.expected)} ·{" "}
                    {r.cash.gap < 0
                      ? "Short"
                      : r.cash.gap > 0
                        ? "Extra"
                        : "Matched"}{" "}
                    {rs(Math.abs(r.cash.gap))}
                  </p>
                  <small>Saved count · {when(r.cash.at)} IST</small>
                </>
              ) : (
                "Save a night cash count in Cash tally."
              )}
            </section>
            <section>
              <h2>Register UPI receipts</h2>
              <strong>{rs(r.upi)} recorded</strong>
              <p>
                Counter marked received {rs(r.checked)} · Refunds separate{" "}
                {rs(r.refunds)}
              </p>
              <label>
                Verified incoming total before refunds (₹)
                <input
                  type="text"
                  inputMode="decimal"
                  disabled={busy || data.approved}
                  placeholder="Check receipts in your bank app"
                  value={verified}
                  onChange={(e) => setVerified(e.target.value)}
                />
              </label>
              {diff !== null && <p>Verified minus recorded · {rs(diff)}</p>}
            </section>
            <section>
              <h2>Register credit</h2>
              <strong>{rs(r.balance)} net outstanding</strong>
              <p>
                New {rs(r.credit)} · Collected {rs(r.collected)}
              </p>
              <small>
                Through this date, after credit returns. Excludes invoice desk.
              </small>
            </section>
            <section>
              <h2>Counter bills for this date</h2>
              <p>Pending payment · {r.pending.join(", ") || "None"}</p>
              <p>Oil held · {r.held.join(", ") || "None"}</p>
              <small>Tracked bills only. Credit is separate.</small>
            </section>
            <section>
              <h2>Job-work balance</h2>
              <p>Seed received {r.seed} kg</p>
              {r.mill ? (
                <>
                  <p>
                    Oil {r.mill.oil} kg · Khalli {r.mill.cake} kg
                  </p>
                  <strong>
                    Difference {r.mill.lossKg} kg{" "}
                    {r.seed ? "(" + r.mill.lossPct + "%)" : ""}
                  </strong>
                  <p>Check carryover before treating this as wastage.</p>
                </>
              ) : (
                "No output recorded"
              )}
            </section>
            <section>
              <h2>Expenses and withdrawals</h2>
              <p>
                Register expenses {rs(r.expense)} · Payments {rs(r.payments)} ·
                Draws {rs(r.draw)}
              </p>
              <p>Separate expense desk {rs(r.desk)}</p>
              <details>
                <summary>
                  Review entries ({r.spending.length + r.deskItems.length})
                </summary>
                {r.spending.map((s, i) => (
                  <p key={i}>
                    {s.label} · {s.mode} · {rs(s.amount)}
                  </p>
                ))}
                {r.deskItems.map((s, i) => (
                  <p key={i}>
                    Expense desk · {s.label} · {rs(s.amount)}
                  </p>
                ))}
              </details>
            </section>
          </div>
          <section>
            <h2>Night stock · kg</h2>
            <table>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Expected</th>
                  <th>Counted</th>
                </tr>
              </thead>
              <tbody>
                {r.stock.map((s) => (
                  <tr key={s.name} className={s.flag ? "nr-alert" : ""}>
                    <td>
                      {s.flag ? "⚠ " : ""}
                      {s.name}
                    </td>
                    <td>{s.compare ? (s.expected ?? "—") : "Count only"}</td>
                    <td>
                      {s.counted ?? "—"}
                      {s.counted !== null &&
                        s.expected !== null &&
                        s.counted !== s.expected && (
                          <div className="nr-alert">
                            {Number(
                              Math.abs(s.counted - s.expected).toFixed(3),
                            )}{" "}
                            kg {s.counted < s.expected ? "short" : "extra"}
                          </div>
                        )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <small>
              Latest saved night counts by product. A dash means missing data.
            </small>
          </section>
          <section>
            <h2>Owner review</h2>
            <p>
              Approval locks a copy in the audit log. Shop entries stay
              editable. Changes to the figures require a new review.
            </p>
            <textarea
              aria-label="Owner note"
              disabled={busy || data.approved}
              maxLength={500}
              placeholder="Explain any differences, missing counts or pending bills"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
            {!data.approved && (
              <>
                <p>{error}</p>
                <button disabled={busy || !!error} onClick={approve}>
                  ✓ Approve and lock copy
                </button>
              </>
            )}
            <p role="status">{message}</p>
            <details>
              <summary>WhatsApp summary</summary>
              <pre>{summary}</pre>
              <button
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(summary);
                    setMessage("Copied");
                  } catch {
                    setMessage("Select the summary text to copy it.");
                  }
                }}
              >
                ⧉ Copy summary
              </button>
            </details>
          </section>
        </>
      )}
    </main>
  );
}
