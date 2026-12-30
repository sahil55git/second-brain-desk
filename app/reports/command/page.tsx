"use client";
import { useEffect, useState } from "react";
import { businessDate } from "@/lib/register";
import { checkHours, conversion, quoteTotal } from "@/lib/commandDay";
import { profitDay, type ProfitInputs } from "@/lib/profitDay";
import { orderQty } from "@/lib/operationsDay";
import type { CommandDay } from "@/lib/commandServer";
import type { customers, procurement } from "@/lib/operationsServer";
import s from "./command.module.css";
const money = (v: number | null) =>
  v == null
    ? "—"
    : (v < 0 ? "−" : "") +
      "₹" +
      (Math.abs(v) / 100).toLocaleString("en-IN", { maximumFractionDigits: 2 });
const n = (v?: number | null) =>
  v == null ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const time = (v?: string) =>
  v
    ? new Date(v).toLocaleTimeString("en-GB", {
        timeZone: "Asia/Kolkata",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "—";
const tabs = [
  "Review",
  "Stock",
  "Shifts",
  "Mill",
  "Buying",
  "Profit",
  "Credit",
  "Tasks",
];
function useReport<T>(url: string, tick: number) {
  const [data, set] = useState<{ url: string; value: T } | null>(null);
  const [error, fail] = useState("");
  useEffect(() => {
    if (!url) return;
    const c = new AbortController();
    fail("");
    fetch(url, { cache: "no-store", signal: c.signal, redirect: "error" })
      .then(async (r) => {
        const v = await r.json();
        if (!r.ok) throw Error(v.error || "Report unavailable");
        if (!c.signal.aborted) set({ url, value: v });
      })
      .catch((e) => {
        if (!c.signal.aborted) {
          set(null);
          fail(e.message || "Connection lost");
        }
      });
    return () => c.abort();
  }, [url, tick]);
  return { data: data?.url === url ? data.value : null, error };
}
function Field({
  label,
  value,
  set,
  type = "number",
}: {
  label: string;
  value: string;
  set: (s: string) => void;
  type?: string;
}) {
  return (
    <label>
      {label}
      <input
        type={type}
        min={type === "number" ? 0 : undefined}
        step={type === "number" ? "any" : undefined}
        value={value}
        onChange={(e) => set(e.target.value)}
      />
    </label>
  );
}
function Buying({ d }: { d: Awaited<ReturnType<typeof procurement>> }) {
  const [goal, target] = useState(d.cover?.toString() ?? ""),
    [incoming, receive] = useState(""),
    [chosen, choose] = useState(0),
    [qty, order] = useState(""),
    [freight, set] = useState<Record<string, string>>({});
  const item = d.stock[chosen];
  const need =
    item && item.date === d.today && incoming.trim()
      ? orderQty(item.kg, item.perDay, Number(goal), Number(incoming))
      : null;
  return (
    <>
      <section>
        <h2>Replenishment · today</h2>
        <select
          aria-label="Product"
          value={chosen}
          onChange={(e) => {
            choose(+e.target.value);
            receive("");
          }}
        >
          {d.stock.map((p, i) => (
            <option key={p.name} value={i}>
              {p.name}
            </option>
          ))}
        </select>
        {item && (
          <p>
            Last count {item.date ?? "missing"} · {n(item.kg)} kg ·{" "}
            {n(item.perDay)} kg/day from {item.observations} reported days
          </p>
        )}
        <div className={s.pair}>
          <Field label="Target days" value={goal} set={target} />
          <Field label="Confirmed incoming kg" value={incoming} set={receive} />
        </div>
        <h3>
          {need === null
            ? "Check today’s count, sales history and inputs"
            : n(need) + " kg to cover target"}
        </h3>
      </section>
      <section>
        <h2>Compare suppliers</h2>
        <p>
          Historical purchases include tax. Verify the current quote and enter
          only additional freight. Use 0 if included.
        </p>
        <Field
          label="Order quantity in the listed unit"
          value={qty}
          set={order}
        />
        {d.prices.length === 0 && <p>No linked purchase lines.</p>}
        {d.prices.map((g, i) => (
          <details key={i}>
            <summary>
              {g.name} · {g.unit} · {g.vendors.length} suppliers
            </summary>
            {g.vendors.map((v) => {
              const key = v.item + ":" + v.unit + ":" + v.party;
              return (
                <article key={key}>
                  <b>{v.supplier}</b> · {v.day} · ₹{n(v.rate)}/{v.unit} · change{" "}
                  {n(v.change)}
                  <Field
                    label="Extra delivery ₹"
                    value={freight[key] ?? ""}
                    set={(f) => set({ ...freight, [key]: f })}
                  />
                  <strong>
                    Delivered total{" "}
                    {money(quoteTotal(+qty, v.rate, freight[key] ?? ""))}
                  </strong>
                </article>
              );
            })}
          </details>
        ))}
      </section>
    </>
  );
}
export default function Command() {
  const today = businessDate(Date.now());
  const [date, day] = useState(today),
    [tab, select] = useState(0),
    [tick, reload] = useState(0);
  const [open, start] = useState(""),
    [close, end] = useState(""),
    [rate, tariff] = useState(""),
    [wages, pay] = useState("");
  const [due, schedule] = useState(today),
    [text, draft] = useState(""),
    [busy, work] = useState(false),
    [message, notify] = useState("");
  const [invoice, include] = useState(false),
    [expenses, add] = useState(false);
  const [offline, lost] = useState(false);
  useEffect(() => {
    const refresh = () => {
      lost(!navigator.onLine);
      if (!document.hidden && navigator.onLine) reload((x) => x + 1);
    };
    const timer = setInterval(refresh, 60000);
    window.addEventListener("online", refresh);
    window.addEventListener("offline", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener("online", refresh);
      window.removeEventListener("offline", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);
  const main = useReport<CommandDay>("/api/reports/command?date=" + date, tick),
    d = main.data;
  const profit = useReport<ProfitInputs>(
    d ? "/api/reports/profit?date=" + date : "",
    tick,
  );
  const credit = useReport<Awaited<ReturnType<typeof customers>>>(
    d && date === today ? "/api/reports/operations?view=credit" : "",
    tick,
  );
  const buy = useReport<Awaited<ReturnType<typeof procurement>>>(
    d && tab === 4 && date === today ? "/api/reports/operations?view=buy" : "",
    tick,
  );
  const p = profit.data ? profitDay(profit.data, {}, invoice, expenses) : null;
  const mill = d
    ? conversion(d.seed, d.oil, d.cake, d.power, rate, wages)
    : null;
  function follow(title: string) {
    draft(title);
    schedule(today);
    select(7);
    notify("");
    window.scrollTo(0, 0);
  }
  async function save(id?: string) {
    work(true);
    notify("");
    try {
      const r = await fetch("/api/reports/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(id ? { id } : { due, text }),
      });
      const j = await r.json();
      if (!r.ok) throw Error(j.error);
      if (!id) draft("");
      notify(id ? "Completed" : "Saved to your tasks");
      reload((x) => x + 1);
    } catch {
      notify("Check your task list and connection before retrying.");
    } finally {
      work(false);
    }
  }
  const after = d?.bills.filter((b) => checkHours(b.time, open, close)) ?? [];
  const drops = d?.movements.filter((m) => !m.candidates.length) ?? [];
  return (
    <main className={s.wrap}>
      <header>
        <a href="/reports/operations">← Operations</a>
        <a href="/reports/system">System checks ↗</a>
      </header>
      <div className={s.title}>
        <h1>Owner command</h1>
        <button onClick={() => reload((x) => x + 1)}>↻ Refresh</button>
      </div>
      <div className={s.title}>
        <input
          aria-label="Business date"
          type="date"
          value={date}
          max={today}
          onChange={(e) => {
            if (e.target.value) {
              day(e.target.value);
              tariff("");
              pay("");
              include(false);
              add(false);
            }
          }}
        />
        <span>
          {d
            ? time(d.at) + " IST · " + (d.seal ? "Locked" : "Open")
            : "Loading…"}
        </span>
      </div>
      {offline && <p role="alert">Offline · figures may be stale</p>}
      {[main.error, profit.error, credit.error, tab === 4 ? buy.error : ""].map(
        (e, i) =>
          e && (
            <p key={i} role="alert">
              {["Daily review", "Profit", "Collections", "Purchasing"][i]} · {e}
            </p>
          ),
      )}
      {d && (
        <>
          <div className={s.tiles}>
            {[
              ["Net register sales", money(d.sales)],
              [
                "Estimated profit",
                p?.missing ? "Costs missing" : money(p?.net ?? null),
              ],
              ["Night cash gap", money(d.shifts[1].gap)],
              ["Open credit¹", money(credit.data?.outstanding ?? null)],
            ].map(([k, v], i) => (
              <button key={k} onClick={() => select([0, 5, 2, 6][i])}>
                <small>{k}</small>
                <strong>{v}</strong>
              </button>
            ))}
          </div>
          <p>
            ¹ Current outstanding balance across recorded accounts. Estimates
            use the selected profit sources.
          </p>
          <nav>
            {tabs.map((name, i) => (
              <button
                key={name}
                aria-pressed={tab === i}
                onClick={() => select(i)}
              >
                {name}
              </button>
            ))}
          </nav>
          {tab === 0 && (
            <>
              <section>
                <h2>Check first</h2>
                <p>
                  {d.bills.length} posted sales · {d.jobs.count} job-work
                  intakes · {d.weights.length} unmatched weights
                </p>
                <p>
                  Last unassigned scale reading {time(d.lastReading)} IST ·{" "}
                  <a href="/reports/operations">Device and backup checks ↗</a>
                </p>
                {d.stock
                  .filter((r) => r.gap !== null && r.gap < 0)
                  .map((r) => (
                    <article key={r.name}>
                      <strong>
                        Possible unrecorded stock · {r.name} ·{" "}
                        {n(-(r.gap ?? 0))} kg short
                      </strong>
                      <button onClick={() => select(1)}>
                        ↗ Check movements
                      </button>
                    </article>
                  ))}
                {d.jobs.open.map((j) => (
                  <article key={j.id}>
                    <strong>
                      {j.collected
                        ? "Possible unbilled job-work · oil collected"
                        : "Settlement pending"}
                    </strong>
                    {j.name} · {n(j.seed)} kg · {j.id.slice(-6)}{" "}
                    <button
                      onClick={() =>
                        follow(date + " · Check settlement " + j.id)
                      }
                    >
                      ＋ Review
                    </button>
                  </article>
                ))}
                {drops.map((m) => (
                  <article key={m.id}>
                    <strong>Unmatched tank outflow · {n(m.kg)} kg</strong>
                    {time(m.at)} · {m.source} · {m.by}
                    <button
                      onClick={() =>
                        follow(date + " · Check transfer or sale " + m.id)
                      }
                    >
                      ＋ Review
                    </button>
                  </article>
                ))}
                {d.repeat.map((r) => (
                  <article key={r.bill}>
                    Bill #{r.bill} · {r.count} returns
                  </article>
                ))}
                {d.team.alerts.map((a, i) => (
                  <article key={i}>
                    {time(a.at)} · {a.by} · {a.reason}{" "}
                    {a.bill ? "#" + a.bill : ""} · {money(a.amount)}
                  </article>
                ))}
                {d.team.people.flatMap((person) =>
                  person.transactions
                    .filter((t) => t.reduction > 0)
                    .map((t, i) => (
                      <article key={person.name + i}>
                        Rate reduction · {person.name} · {t.ref} ·{" "}
                        {money(t.reduction)}
                      </article>
                    )),
                )}
                <p>
                  Checks are prompts for review. Transfers, tare, delayed entry
                  and partial refunds can explain differences. Verify the
                  original documents.
                </p>
                <a href="/reports/team">Open employee evidence ↗</a>
              </section>
              <section>
                <h2>Scale and tank evidence</h2>
                <details>
                  <summary>
                    {d.weights.length} of {d.readings} unused readings without a
                    same-day weight match
                  </summary>
                  <p>
                    Each posted kg line can explain one weight to the gram.
                    Equal weights alone cannot identify a bill.
                  </p>
                  {d.weights.map((w) => (
                    <article key={w.id}>
                      {time(w.at)} · {w.source} · {n(w.kg)} kg ·{" "}
                      {w.id.slice(-6)}
                    </article>
                  ))}
                </details>
                <details>
                  <summary>All tank outflows · {d.movements.length}</summary>
                  {d.movements.map((m) => (
                    <article key={m.id}>
                      {time(m.at)} · {m.source} · {n(m.kg)} kg · {n(m.qty)} kg
                      in possible sale lines during movement ·{" "}
                      {m.candidates.join(", ") || "No candidate"}
                    </article>
                  ))}
                </details>
              </section>
            </>
          )}
          {tab === 1 && (
            <section>
              <h2>Stock reconciliation · kg</h2>
              <p>
                Opening + additions − other outflow − net kg sales. Recorded
                tally additions take priority over register purchases. Only
                mapped kg lines included. {d.skipped} lines excluded. Compare
                transfers and other purchase books separately. Check the count
                time against later sales.
              </p>
              {d.stock.length === 0 && (
                <p>No counts or eligible stock movements.</p>
              )}
              {d.stock.map((r) => (
                <details key={r.name}>
                  <summary>
                    {r.name} ·{" "}
                    {r.gap === null
                      ? "Incomplete"
                      : r.gap < 0
                        ? n(-r.gap) + " kg short"
                        : r.gap > 0
                          ? n(r.gap) + " kg excess"
                          : "Balanced"}
                  </summary>
                  <p>
                    Count {time(r.counted)} IST · Opening {n(r.opening)}{" "}
                    {r.prior && "from " + r.prior} · Added {n(r.added)} ·
                    Register purchases {n(r.bought)} · Other out {n(r.other)} ·
                    Net sold {n(r.sold)} · Scale sales {n(r.report)}
                  </p>
                  <strong>
                    Expected {n(r.expected)} · Counted {n(r.actual)}
                  </strong>
                  {!!r.gap && (
                    <button
                      onClick={() =>
                        follow(
                          date +
                            " · Recheck " +
                            r.name +
                            " difference " +
                            n(r.gap) +
                            " kg",
                        )
                      }
                    >
                      ＋ Recount task
                    </button>
                  )}
                </details>
              ))}
              {d.recurring.map((g) => (
                <p key={g.key}>
                  Repeated tally gaps · {g.key} · {g.days.join(", ")}
                </p>
              ))}
              <a href="/reports/closing">Verify day closing ↗</a>
            </section>
          )}
          {tab === 2 && (
            <>
              <section>
                <h2>Shift handovers</h2>
                {d.shifts.map((h) => (
                  <article key={h.session}>
                    <strong>
                      {h.session} · {money(h.gap)}
                    </strong>
                    {h.by ? h.by + " → " + h.to : "No handover recorded"}
                  </article>
                ))}
                <p>
                  Cash gaps belong to the count. Shared logins do not identify
                  responsibility.
                </p>
                {d.attendance.map((a, i) => (
                  <article key={i}>
                    {a.name} · {a.status} · {time(a.start)} – {time(a.end)}
                  </article>
                ))}
                {d.team.people.map((a) => (
                  <article key={a.name}>
                    {a.name} · Sales {money(a.sales)} · Returns{" "}
                    {money(a.returns)}
                  </article>
                ))}
              </section>
              <section>
                <h2>Outside trading hours · IST</h2>
                <div className={s.pair}>
                  <Field type="time" label="Open" value={open} set={start} />
                  <Field type="time" label="Close" value={close} set={end} />
                </div>
                <p>
                  {open && close && open !== close
                    ? after.length + " sales outside these hours"
                    : "Enter your hours to check recorded sale times."}
                </p>
                {after.map((b) => (
                  <article key={b.id}>
                    {b.time} · {b.by} · {b.id.slice(-6)}
                  </article>
                ))}
              </section>
            </>
          )}
          {tab === 3 && mill && (
            <>
              <section>
                <h2>Own crushing · batches started this day</h2>
                <p>
                  Completed lots only. Seed {n(d.seed)} kg · Oil {n(d.oil)} kg (
                  {n(mill.oilPct)}%) · Khalli {n(d.cake)} kg ({n(mill.cakePct)}
                  %) · Residual before moisture {n(mill.residual)} kg
                </p>
                {d.lots.map((l) => (
                  <details key={l.id}>
                    <summary>
                      {l.barrel} · {l.product} ·{" "}
                      {!l.complete
                        ? "Incomplete"
                        : l.flag
                          ? "Check recovery"
                          : "Complete"}
                    </summary>
                    <p>
                      {l.name} · Seed {n(l.seed)} · Expected oil {n(l.expected)}{" "}
                      · Actual oil {n(l.oil)} · Cake {n(l.cake)} · Moisture loss{" "}
                      {n(l.moisture)} · Unexplained {n(l.loss)} kg
                    </p>
                  </details>
                ))}
                <p>
                  Run logs · {n(d.hours)} hours · {n(d.power)} units. Confirm
                  the runs match these batches before allocating cost.
                </p>
                <div className={s.pair}>
                  <Field label="₹ per power unit" value={rate} set={tariff} />
                  <Field label="Labour ₹" value={wages} set={pay} />
                </div>
                <strong>
                  Power + labour {money(mill.cost)} · {money(mill.perKg)}/kg
                  seed
                </strong>
                <p>
                  Throughput estimate ·{" "}
                  {n(d.hours > 0 && d.seed > 0 ? d.seed / d.hours : null)} kg
                  seed per run hour
                </p>
                <p>Scenario only. No costs are posted.</p>
              </section>
              <section>
                <h2>Customer job-work</h2>
                <p>
                  {d.jobs.count} intakes · {n(d.jobs.seed)} kg seed ·{" "}
                  {n(d.jobs.oil)} kg oil · {n(d.jobs.cake)} kg khalli
                </p>
                {d.jobs.open.length} pending settlements. Intake and output
                dates can differ. <a href="/mill">Check tokens ↗</a>
              </section>
            </>
          )}
          {tab === 4 &&
            (date !== today ? (
              <p>Select today for supplier planning.</p>
            ) : buy.data ? (
              <Buying d={buy.data} />
            ) : (
              !buy.error && <p>Loading purchases…</p>
            ))}
          {tab === 5 && p && (
            <section>
              <h2>Operating estimate · {money(p.net)}</h2>
              <p>
                Check for overlap before combining separate books. Missing costs
                keep the estimate blank.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={invoice}
                  onChange={(e) => include(e.target.checked)}
                />{" "}
                Include invoice book
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={expenses}
                  onChange={(e) => add(e.target.checked)}
                />{" "}
                Include expense book
              </label>
              <article>
                Retail contribution {money(p.retail)} · Mill {money(p.mill)} ·
                Expenses {money(p.expense)}
              </article>
              <strong>
                {p.missing} cost gaps · {p.below} lines below cost
              </strong>
              {p.products.map((r) => (
                <article key={r.key}>
                  <strong>
                    {r.name} · {money(r.gross)}
                  </strong>
                  {r.source} · {n(r.qty)} {r.unit} · Sales {money(r.amount)} ·
                  Cost rate ₹{n(r.rate)} · Margin {n(r.margin)}%
                </article>
              ))}
              <a href="/reports/profit">Review rates and assumptions ↗</a>
            </section>
          )}
          {tab === 6 && (
            <section>
              <h2>Collections · oldest first</h2>
              {date !== today ? (
                <p>Select today for current outstanding balances.</p>
              ) : credit.data ? (
                <>
                  <p>
                    {credit.data.unlinked} unlinked movements. Verify identities
                    and possible overlap between invoices and register entries
                    before calling.
                  </p>
                  {credit.data.accounts.length === 0 && (
                    <p>No recorded balances.</p>
                  )}
                  {credit.data.accounts.map((a, i) => (
                    <article key={i}>
                      <strong>
                        {a.name} · {money(a.balance)}
                      </strong>
                      {a.linked ? "Account " + a.reference : "Verify identity"}{" "}
                      · First uncovered sale {a.oldest ?? "—"} · {n(a.age)} days
                      · Receipts {money(a.paid)}
                      {a.balance > 0 && (
                        <button
                          onClick={() =>
                            follow(
                              "Verify collection · " +
                                a.name +
                                " " +
                                (a.reference ?? "unlinked") +
                                " · " +
                                money(a.balance),
                            )
                          }
                        >
                          ＋ Follow up
                        </button>
                      )}
                    </article>
                  ))}
                </>
              ) : (
                !credit.error && <p>Loading collections…</p>
              )}
            </section>
          )}
          {tab === 7 && (
            <section>
              <h2>My follow-ups</h2>
              <p>Private owner tasks across dates. No message is sent.</p>
              <label>
                Action
                <input
                  value={text}
                  maxLength={240}
                  onChange={(e) => draft(e.target.value)}
                />
              </label>
              <Field type="date" label="Due" value={due} set={schedule} />
              <button
                disabled={busy || !text.trim() || !due}
                onClick={() => save()}
              >
                ＋ Add task
              </button>
              {message && <p role="status">{message}</p>}
              {d.tasks.map((t) => (
                <article key={t.id}>
                  <strong>
                    {t.due} · {t.text}
                  </strong>
                  <button disabled={busy} onClick={() => save(t.id)}>
                    ✓ Complete
                  </button>
                </article>
              ))}
            </section>
          )}
        </>
      )}
    </main>
  );
}
