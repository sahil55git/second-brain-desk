"use client";
import { useEffect, useState } from "react";
import { businessDate } from "@/lib/register";
import { profitDay, type ProfitInputs } from "@/lib/profitDay";
const money = (p: number | null) =>
  p === null
    ? "—"
    : (p / 100).toLocaleString("en-IN", {
        style: "currency",
        currency: "INR",
        minimumFractionDigits: 0,
        maximumFractionDigits: 2,
      });
const box =
  "rounded-2xl border border-slate-300 dark:border-slate-700 p-4 space-y-3";
const button = "rounded-xl border border-slate-400 px-3 py-2 min-h-11";
export default function Page() {
  const [date, change] = useState(() => businessDate(Date.now()));
  const [data, set] = useState<(ProfitInputs & { date: string }) | null>(null);
  const [costs, edit] = useState<Record<string, string>>({});
  const [invoice, include] = useState(false),
    [extras, count] = useState(false);
  const [time, stamp] = useState(""),
    [error, fail] = useState(""),
    [tick, refresh] = useState(0);
  useEffect(() => {
    if (!date) return;
    const c = new AbortController();
    let busy = false;
    async function load() {
      if (busy || document.hidden) return;
      busy = true;
      try {
        const r = await fetch("/api/reports/profit?date=" + date, {
          signal: c.signal,
          cache: "no-store",
        });
        if (!r.ok)
          throw Error(
            r.status === 403 || r.status === 401
              ? "Owner access required."
              : "Unable to refresh. Try again.",
          );
        const d = await r.json();
        if (!c.signal.aborted) {
          set(d);
          fail("");
          stamp(
            new Date().toLocaleTimeString("en-IN", {
              timeZone: "Asia/Kolkata",
            }),
          );
        }
      } catch (e) {
        if (!c.signal.aborted) {
          set(null);
          fail(e instanceof Error ? e.message : "Unavailable");
        }
      } finally {
        busy = false;
      }
    }
    void load();
    const timer = setInterval(load, 60000);
    document.addEventListener("visibilitychange", load);
    return () => {
      c.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, [date, tick]);
  function select(day: string) {
    if (day !== date) {
      set(null);
      fail("");
      change(day);
      edit({});
      include(false);
      count(false);
    }
  }
  const d = data?.date === date ? data : null;
  const p = d ? profitDay(d, costs, invoice, extras) : null;
  return (
    <main className="mx-auto max-w-4xl px-4 pt-5 pb-32 space-y-4 text-slate-900 dark:text-slate-100">
      <a href="/reports" className="underline">
        ← Reports
      </a>
      <header className="bg-teal-950 text-white rounded-2xl p-5 space-y-4">
        <h1 className="text-2xl font-bold">Daily profitability</h1>
        <div className="flex flex-wrap gap-2">
          <input
            aria-label="Business date"
            className={button + " max-w-full bg-white text-slate-900"}
            type="date"
            value={date}
            onChange={(e) => select(e.target.value)}
          />
          <button
            className={button}
            onClick={() => select(businessDate(Date.now()))}
          >
            ◷ Today
          </button>
          <button
            className={button}
            onClick={() => select(businessDate(Date.now() - 86400000))}
          >
            ← Yesterday
          </button>
          <button className={button} onClick={() => refresh((t) => t + 1)}>
            ↻ Refresh
          </button>
        </div>
        {p && d && (
          <>
            <p className="text-sm text-teal-100">
              Estimated net after selected expenses · {time} IST
            </p>
            <strong className="block text-3xl">
              {p.missing ? "Incomplete" : money(p.net)}
            </strong>
            {p.missing > 0 && (
              <p>
                {p.missing} missing cost or settlement rate(s). Subtotals cover
                priced activity only.
              </p>
            )}
            <div className="grid gap-3 sm:grid-cols-3">
              {[
                ["Retail gross", p.retail],
                ["Mill contribution", p.mill],
                ["Expenses", p.expense],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl bg-white/10 p-3">
                  {label}
                  <b className="block text-xl">{money(Number(value))}</b>
                </div>
              ))}
            </div>
            <p className="text-sm">
              {p.below} below-cost lines · {d.pending} pending or incomplete
              bills excluded · Updates every minute
            </p>
          </>
        )}
      </header>
      {error ? (
        <p role="alert">{error}</p>
      ) : !d || !p ? (
        <p>{date ? "Loading…" : "Choose a business date."}</p>
      ) : (
        <>
          <section className={box}>
            <h2 className="font-bold text-xl">Included records</h2>
            <p>
              Posted register sales including credit, returns, fresh crushing,
              settled job-work and register expenses (
              {money(d.registerExpenses)}).
            </p>
            <p className="text-sm">
              Include separate books only if the entries aren’t already in the
              register.
            </p>
            <label className="flex gap-3 items-center min-h-11">
              <input
                type="checkbox"
                checked={invoice}
                onChange={(e) => include(e.target.checked)}
              />
              Sales invoices and refunds (
              {d.products.filter((x) => x.source === "Invoice").length}{" "}
              products)
            </label>
            <label className="flex gap-3 items-center min-h-11">
              <input
                type="checkbox"
                checked={extras}
                onChange={(e) => count(e.target.checked)}
              />
              Expense book ({money(d.expenses)})
            </label>
          </section>
          <section className="space-y-3">
            <h2 className="font-bold text-xl">Product margins</h2>
            <p className="text-sm">
              Cost uses the latest matching purchase day’s weighted price,
              including tax. Enter a temporary unit cost to fill gaps or compare
              prices. Changes clear when you leave or change dates.
            </p>
            {Object.values(costs).some(Boolean) && (
              <button className={button} onClick={() => edit({})}>
                ↺ Reset temporary costs
              </button>
            )}
            {!p.products.length && (
              <p>No sales or returns in the selected records.</p>
            )}
            <div className="grid gap-3 md:grid-cols-2">
              {p.products.map((x) => (
                <article key={x.key} className={box}>
                  <p className="text-sm">
                    {x.source} · {Number(x.qty.toFixed(3))} {x.unit} net
                  </p>
                  <h3 className="text-xl font-bold break-words">{x.name}</h3>
                  <p>
                    Net sales {money(x.amount)} · Gross {money(x.gross)}{" "}
                    {x.margin !== null && "(" + x.margin.toFixed(1) + "%)"}
                  </p>
                  <p>
                    Average net price{" "}
                    {x.qty > 0 ? money(x.amount / x.qty) : "—"} / {x.unit}
                  </p>
                  <p className="text-sm">
                    {x.buy
                      ? "Purchase " +
                        money(x.buy.rate * 100) +
                        " / " +
                        x.unit +
                        " · " +
                        x.buy.date
                      : "No matching purchase"}
                  </p>
                  <label className="block">
                    Cost ₹ / {x.unit}
                    <input
                      className={button + " w-full bg-transparent mt-1"}
                      inputMode="decimal"
                      placeholder={
                        x.buy
                          ? String(Number(x.buy.rate.toFixed(4)))
                          : "Enter cost"
                      }
                      value={costs[x.key] ?? ""}
                      onChange={(e) =>
                        edit({ ...costs, [x.key]: e.target.value })
                      }
                    />
                  </label>
                  {x.gross === null && (
                    <strong className="block text-amber-700 dark:text-amber-300">
                      Positive cost required
                    </strong>
                  )}
                  {x.losses > 0 && (
                    <p className="font-bold text-red-700 dark:text-red-300">
                      {x.losses} sale line(s) below cost
                    </p>
                  )}
                </article>
              ))}
            </div>
          </section>
          <section className={box}>
            <h2 className="font-bold text-xl">Mill · {d.jobs} settled jobs</h2>
            <p>
              Crushing fees {money(d.fees)} · Khali payouts {money(d.payouts)}
            </p>
            {d.missingJobs > 0 && (
              <p>
                {d.missingJobs} jobs lack a recorded rate. Check their
                settlements.
              </p>
            )}
            <p className="text-sm">
              Fresh crush uses the full seed cost. Retained cake, extra oil and
              unsold batches receive no estimated value. Job-work uses the
              recorded rate × seed weight, excluding advances and cans.
            </p>
          </section>
          <details className={box}>
            <summary className="cursor-pointer font-bold">
              How to read the estimate
            </summary>
            <p>
              Register items match purchase SKUs such as sunflower or
              seed:groundnut with the same unit. Invoices match item IDs.
              Generic purchase entries are excluded. Returns reverse cost at the
              selected day’s rate.
            </p>
            <p>
              Amounts include recorded taxes. The estimate excludes unrecorded
              overheads, salary payments outside expense entries, supplier
              payments and owner withdrawals. It is a daily operating estimate
              for the selected records, separate from accounting profit.
            </p>
          </details>
        </>
      )}
    </main>
  );
}
