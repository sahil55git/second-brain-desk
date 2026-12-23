"use client";
import { useEffect, useState } from "react";
import PendingApprovals from "@/components/register/PendingApprovals";
import { businessDate } from "@/lib/register";
import type { teamDay } from "@/lib/teamDay";
type Report = ReturnType<typeof teamDay> & { date: string };
const money = (p: number) =>
  (p / 100).toLocaleString("en-IN", {
    style: "currency",
    currency: "INR",
    minimumFractionDigits: 0,
    maximumFractionDigits: 2,
  });
const panel =
  "rounded-2xl border border-slate-300 dark:border-slate-700 p-4 space-y-3";
const button =
  "min-h-11 rounded-xl border border-slate-400 px-3 py-2 font-semibold";
export default function TeamPage() {
  const [date, setDate] = useState(() => businessDate(Date.now()));
  const [data, setData] = useState<Report | null>(null);
  const [error, setError] = useState("");
  const [tick, refresh] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    setData(null);
    setError("");
    if (!date) return;
    fetch("/api/reports/team?date=" + date, {
      cache: "no-store",
      signal: c.signal,
    })
      .then(async (r) => {
        const body = await r.json();
        if (!r.ok) throw Error(body.error);
        if (!c.signal.aborted) setData(body);
      })
      .catch((e) => {
        if (!c.signal.aborted) setError(e.message || "Report unavailable");
      });
    return () => c.abort();
  }, [date, tick]);
  const report = data?.date === date ? data : null;
  const cuts =
    report?.people.flatMap((p) =>
      p.transactions
        .filter((t) => t.reduction)
        .map((t) => ({ ...t, name: p.name })),
    ) ?? [];
  return (
    <main className="mx-auto max-w-4xl space-y-5 px-4 pt-6 pb-32 text-slate-900 dark:text-slate-100">
      <a href="/reports" className="font-semibold underline">
        ← Reports
      </a>
      <header className="rounded-2xl bg-teal-950 text-white p-5 space-y-3">
        <p className="text-xs font-bold tracking-widest text-teal-200">
          OWNER · DAILY REVIEW
        </p>
        <h1 className="text-3xl font-bold">Employee accountability</h1>
        <div className="flex flex-wrap gap-2">
          <input
            className={button + " bg-white text-slate-900 max-w-full"}
            type="date"
            value={date}
            aria-label="Business date in India"
            onChange={(e) => setDate(e.target.value)}
          />
          <button
            className={button}
            onClick={() => setDate(businessDate(Date.now()))}
          >
            ◷ Today
          </button>
          <button
            className={button}
            onClick={() => setDate(businessDate(Date.now() - 86400000))}
          >
            ← Yesterday
          </button>
          <button className={button} onClick={() => refresh((t) => t + 1)}>
            ↻ Refresh
          </button>
        </div>
      </header>
      {error ? (
        <p role="alert">{error}</p>
      ) : !report ? (
        <p role="status">{date ? "Loading activity…" : "Choose a date."}</p>
      ) : (
        <>
          <section className={panel}>
            <h2 className="text-xl font-bold">
              Bill review · {report.alerts.length + cuts.length}
            </h2>
            <p className="text-sm">
              Check these entries against receipts. Activity times use IST.
              Price reductions compare saved rates with bill totals and exclude
              normal rounding.
            </p>
            {!report.alerts.length && !cuts.length && (
              <p>No bill flags recorded.</p>
            )}
            {report.alerts.map((a, i) => (
              <p key={i} className="border-l-4 border-amber-500 pl-3">
                <strong>
                  {a.reason} {a.bill && "#" + a.bill}
                </strong>{" "}
                {a.amount !== null && money(a.amount)}
                <br />
                {a.login ? "Login " : ""}
                {a.by} ·{" "}
                {new Date(a.at).toLocaleTimeString("en-IN", {
                  timeZone: "Asia/Kolkata",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </p>
            ))}
            {cuts.map((t, i) => (
              <p key={i} className="border-l-4 border-amber-500 pl-3">
                <strong>
                  {t.ref} · {money(t.reduction)} below rate
                </strong>{" "}
                · {t.name} · billed {money(t.amount)}
              </p>
            ))}
          </section>
          <section className="space-y-2">
            <h2 className="text-xl font-bold">Register activity by name</h2>
            <p className="text-sm">
              Includes owner entries, credit and unpaid bills. Sales are before
              returns. Shared display names appear together. Expand a name for
              transactions.
            </p>
            {!report.people.length && <p>No entries for this date.</p>}
            {report.people.map((p) => (
              <details className={panel} key={p.name}>
                <summary className="cursor-pointer min-h-11">
                  <strong>{p.name}</strong> · {p.transactions.length} entries
                  <div className="mt-1 text-sm">
                    Sales <b>{money(p.sales)}</b> · Returns {money(p.returns)}
                  </div>
                </summary>
                {p.transactions.map((t, i) => (
                  <div
                    className="flex justify-between gap-3 border-t py-2 text-sm"
                    key={i}
                  >
                    <span>
                      {t.kind.replaceAll("_", " ")} · {t.ref}
                    </span>
                    <b>{money(t.amount)}</b>
                  </div>
                ))}
              </details>
            ))}
          </section>
          <section className={panel}>
            <h2 className="text-xl font-bold">Shop cash and stock</h2>
            <p>Shared counts cannot establish individual responsibility.</p>
            {!report.cashChecked && <p>Cash count unavailable.</p>}
            {!report.stockChecked && <p>Stock comparison unavailable.</p>}
            {!report.gaps.length &&
              (report.cashChecked || report.stockChecked) && (
                <p>No flags in available counts.</p>
              )}
            {report.gaps.map((g, i) => (
              <p key={i}>
                <b>
                  {g.session} · {g.label}
                </b>{" "}
                · {g.unit === "kg" ? g.value + " kg" : money(g.value)}
                {g.unit === "kg" &&
                  g.value > 0 &&
                  " · Possible unrecorded stock movement"}
              </p>
            ))}
            <a href="/tallies" className="inline-block underline">
              ↗ Review tallies
            </a>
          </section>
          <section className={panel}>
            <h2 className="text-xl font-bold">Owner approvals</h2>
            <p className="text-sm">
              Live register requests from the last 60 days, independent of the
              date above.
            </p>
            <PendingApprovals />
          </section>
        </>
      )}
    </main>
  );
}
