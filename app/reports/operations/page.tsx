"use client";
import { useEffect, useState } from "react";
import type { OpsView } from "@/lib/operationsServer";
import { orderQty } from "@/lib/operationsDay";
import styles from "./page.module.css";

const tabs = {
  today: "☀ Today",
  buy: "▤ Buying",
  credit: "₹ Credit",
  mill: "⚙ Mill",
};
type View = keyof typeof tabs;
const n = (v: number | null) =>
  v == null ? "—" : v.toLocaleString("en-IN", { maximumFractionDigits: 3 });
const money = (v: number) =>
  "₹" + v.toLocaleString("en-IN", { maximumFractionDigits: 2 });
const pct = (v: number | null) => (v === null ? "—" : n(v) + "%");
function Buying({ d }: { d: Extract<OpsView, { view: "buy" }> }) {
  const [target, setTarget] = useState(d.cover ? String(d.cover) : "");
  const [incoming, set] = useState<Record<string, string>>({});
  return (
    <>
      <section>
        <h2>Oil to order</h2>
        <label>
          Target days of stock{" "}
          <input
            type="number"
            min="1"
            inputMode="numeric"
            value={target}
            placeholder="Enter days"
            onChange={(e) => setTarget(e.target.value)}
          />
        </label>
        <p>
          Based on today’s physical stock and up to 14 prior days with reported
          sales. Enter incoming deliveries to subtract them. These estimates
          stay on this screen.
        </p>
        <div className={styles.grid}>
          {d.stock.map((s) => {
            const fresh = s.date === d.today;
            const qty = orderQty(
              fresh ? s.kg : null,
              s.perDay,
              Number(target),
              Number(incoming[s.name] || 0),
            );
            return (
              <article key={s.name}>
                <h3>{s.name}</h3>
                <p>
                  {n(s.kg)} kg · {s.date ?? "No count"}
                </p>
                <p>
                  {n(s.perDay)} kg/day · {s.observations} reported days
                </p>
                <strong>
                  {!fresh
                    ? "Count today first"
                    : s.days === null
                      ? "Check demand or count"
                      : s.days + " full days left"}
                </strong>
                {fresh && s.days !== null && (
                  <>
                    <label>
                      Incoming kg{" "}
                      <input
                        type="number"
                        min="0"
                        step="any"
                        inputMode="decimal"
                        placeholder="0"
                        value={incoming[s.name] ?? ""}
                        onChange={(e) =>
                          set({ ...incoming, [s.name]: e.target.value })
                        }
                      />
                    </label>
                    <b className={qty ? styles.warn : ""}>
                      {qty === null
                        ? "Check target and incoming"
                        : qty
                          ? "Suggested order · " + n(qty) + " kg"
                          : "Target covered"}
                    </b>
                  </>
                )}
              </article>
            );
          })}
        </div>
      </section>
      <section>
        <h2>Supplier comparison</h2>
        <p>
          Latest purchase day per supplier, weighted by quantity including tax.
          Change compares the previous purchase day. Check dates before
          ordering.
        </p>
        {!d.prices.length && <p>No purchases linked to active items.</p>}
        {d.prices.map((x) => (
          <details key={x.vendors[0].item + x.unit}>
            <summary>
              {x.name} · {money(x.vendors[0].rate)}/{x.unit} lowest recorded
            </summary>
            {x.vendors.map((v) => (
              <article key={v.party}>
                <strong>
                  {v.supplier} · {money(v.rate)}/{v.unit}
                </strong>
                <p>
                  {v.day}
                  {v.change !== null &&
                    " · " +
                      (v.change > 0 ? "+" : "") +
                      money(v.change) +
                      " vs " +
                      v.prior}
                </p>
              </article>
            ))}
          </details>
        ))}
      </section>
      <section>
        <h2>Bidar and market prices</h2>
        <a href="/command">↗ Update delivered quotes</a>
        {d.local.map((x) => (
          <p key={x.oil}>
            {x.oil} · {money(x.rate)}/kg delivered · {x.date}
          </p>
        ))}
        {d.snapshot.quotes.map((q, i) => (
          <p key={i}>
            <a href={q.source}>{q.name}</a> · {n(q.value)} {q.unit} · {q.date}
          </p>
        ))}
        {d.snapshot.signals.map((s, i) => (
          <p key={i}>
            <a href={s.source}>{s.title || s.category}</a> · {s.status} ·{" "}
            {s.date} · {s.summary}
          </p>
        ))}
        <h3>Mandi seed prices</h3>
        {d.market.map((m) => (
          <p key={m.commodity}>
            {m.commodity} · {money(m.latest)}/quintal · {m.latestDate} · 7-day
            change {pct(m.change7Pct)}
          </p>
        ))}
        {!d.market.length && <p>No saved mandi prices available.</p>}
      </section>
    </>
  );
}
function Credit({ d }: { d: Extract<OpsView, { view: "credit" }> }) {
  const [q, search] = useState(""),
    [limit, more] = useState(20);
  const rows = d.accounts.filter((a) =>
    a.name.toLowerCase().includes(q.trim().toLowerCase()),
  );
  return (
    <section>
      <h2>{money(d.outstanding / 100)} open credit</h2>
      <p>
        Posted register and invoice activity, excluding opening balances.
        Receipts and refunds offset oldest charges first for estimated age. Age
        does not establish a due date.
      </p>
      <p className={styles.warn}>
        Verify overlapping books and {d.unlinked} unlinked entries before
        collection. Name-only entries are grouped separately.
      </p>
      <input
        aria-label="Find customer"
        placeholder="Find customer"
        value={q}
        onChange={(e) => {
          search(e.target.value);
          more(20);
        }}
      />
      {rows.slice(0, limit).map((x, i) => (
        <details key={x.name + (x.reference ?? i)}>
          <summary>
            {x.name} · {x.linked ? "#" + x.reference : "Check identity"} ·{" "}
            {money(Math.abs(x.balance) / 100)}{" "}
            {x.balance < 0 ? "in advance" : x.age + " days"}
          </summary>
          <p>
            Given {money(x.given / 100)} · Received {money(x.paid / 100)} ·
            Refunds {money(x.refunded / 100)}
          </p>
          <p>
            Oldest open {x.oldest ?? "—"} · Last activity {x.last}
          </p>
          <a href="/register">↗ Check register before follow-up</a>
        </details>
      ))}
      {!rows.length && <p>No matching balances.</p>}
      {rows.length > limit && (
        <button onClick={() => more(limit + 20)}>＋ Show more</button>
      )}
    </section>
  );
}
function Mill({ d }: { d: Extract<OpsView, { view: "mill" }> }) {
  return (
    <>
      <section>
        <h2>Oil yield by mill</h2>
        <p>
          Last 30 days by batch start versus the previous 30. Only complete
          batches contribute to yield.
        </p>
        {!d.mills.length && <p>No batches started in this period.</p>}
        <div className={styles.grid}>
          {d.mills.map((x, i) => (
            <article key={i}>
              <h3>
                {x.mill} · {x.product}
              </h3>
              <strong>
                {pct(x.yieldPct)} yield · prior {pct(x.priorPct)}
              </strong>
              <p>
                {x.completed} completed · {x.pending} incomplete
              </p>
              <p>
                Seed {n(x.seed)} kg · Oil {n(x.oil)} kg · Cake {n(x.cake)} kg
              </p>
              {x.completed > 0 && (
                <p>Oil vs expected {n(x.oil - x.expected)} kg</p>
              )}
              {x.flags.map((f, j) => (
                <p key={j} className={styles.warn}>
                  Check {f}
                </p>
              ))}
            </article>
          ))}
        </div>
        <a href="/mfg">↗ Review batches</a>
      </section>
      <section>
        <h2>Machine efficiency</h2>
        <p>
          Uses 30 days of logs and completed seed weight for matching mill
          names. Check partial logs before comparing.
        </p>
        {d.machines.map((m) => (
          <article key={m.name}>
            <h3>{m.name}</h3>
            <strong>
              {n(m.perHour)} kg/hour · {n(m.perQuintal)} power units/quintal
            </strong>
            <p>
              {n(m.hours)} run hours · {n(m.down)} minutes down · {n(m.power)}{" "}
              power units
            </p>
          </article>
        ))}
        <a href="/machines">↗ Machine logs</a>
      </section>
    </>
  );
}
export default function Operations() {
  const [view, choose] = useState<View>("today"),
    [data, set] = useState<OpsView | null>(null),
    [error, fail] = useState(""),
    [tick, refresh] = useState(0),
    [stamp, time] = useState("");
  useEffect(() => {
    let active = true,
      busy = false,
      controller: AbortController | undefined;
    async function load() {
      if (!active || busy || document.hidden) return;
      busy = true;
      controller = new AbortController();
      const timeout = setTimeout(() => controller?.abort(), 20000);
      try {
        const r = await fetch("/api/reports/operations?view=" + view, {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!r.ok)
          throw Error(
            [401, 403].includes(r.status)
              ? "Owner sign-in required."
              : "Refresh failed. Please retry.",
          );
        const result = await r.json();
        if (active) {
          set(result);
          fail("");
          time(
            new Date().toLocaleTimeString("en-IN", {
              timeZone: "Asia/Kolkata",
            }),
          );
        }
      } catch (e) {
        if (active) {
          if (!navigator.onLine) fail("Offline. Reconnecting automatically.");
          else {
            set(null);
            fail(
              e instanceof Error && e.name !== "AbortError"
                ? e.message
                : "Refresh timed out. Retry.",
            );
          }
        }
      } finally {
        clearTimeout(timeout);
        busy = false;
      }
    }
    const offline = () => fail("Offline. Displayed figures may be stale.");
    void load();
    const timer = setInterval(load, view === "today" ? 60000 : 300000);
    document.addEventListener("visibilitychange", load);
    window.addEventListener("online", load);
    window.addEventListener("offline", offline);
    return () => {
      active = false;
      controller?.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
      window.removeEventListener("online", load);
      window.removeEventListener("offline", offline);
    };
  }, [view, tick]);
  const d = data?.view === view ? data : null;
  return (
    <main className={styles.desk}>
      <header>
        <a href="/reports">← Reports</a>
        <h1>Owner operations</h1>
        <nav>
          {(Object.keys(tabs) as View[]).map((k) => (
            <button
              aria-pressed={k === view}
              key={k}
              onClick={() => {
                if (view !== k) {
                  choose(k);
                  set(null);
                  fail("");
                }
              }}
            >
              {tabs[k]}
            </button>
          ))}
        </nav>
      </header>
      <div className={styles.line}>
        <span>
          {d
            ? d.today + " · " + stamp + " IST"
            : error
              ? "Unable to update"
              : "Loading…"}
        </span>
        <button onClick={() => refresh((t) => t + 1)}>↻ Refresh</button>
      </div>
      {error && (
        <p role="alert" className={styles.warn}>
          {error}
        </p>
      )}
      {d?.view === "today" && (
        <>
          <section>
            <h2>Today’s checks</h2>
            <article>
              <a href="/reports/closing">↗ Day closing</a>
              <p>
                {d.night
                  ? "Night cash count recorded"
                  : "Night cash count missing"}{" "}
                ·{" "}
                {d.approved
                  ? "Approval recorded. Check for later edits."
                  : "Owner review pending"}
              </p>
            </article>
            <article>
              <a href="/register/cashier">↗ Payments</a>
              <p>
                {d.pending} bills marked payment pending. Verify receipts before
                releasing oil.
              </p>
              <details>
                <summary>
                  Today · {d.bills.length} counter bills to verify
                </summary>
                {d.bills.map((b, i) => (
                  <p key={i}>
                    #{b.no} · {money(b.due / 100)} · {b.reason}
                  </p>
                ))}
              </details>
              <button onClick={() => choose("credit")}>
                ₹ Review customer balances
              </button>
            </article>
            <article>
              <h3>Stock checks</h3>
              <p className={styles.warn}>
                {d.low.length
                  ? "Low or empty · " + d.low.join(", ")
                  : "No low-stock flags on current counts"}
              </p>
              {d.missing.length > 0 && (
                <p>Count today · {d.missing.join(", ")}</p>
              )}
              <button onClick={() => choose("buy")}>▤ Plan purchases</button>
            </article>
          </section>
          <section>
            <h2>Private owner summaries</h2>
            <p>
              {d.scheduled
                ? "Schedule enabled"
                : "Schedule paused or Command Centre disabled"}{" "}
              · Last saved {d.last?.replace(":", " · ") ?? "—"}
            </p>
            <p>
              Morning, midday and evening checks run on the existing schedule.
              Review stock limits, payments and closing reminders in Daily
              Manager.
            </p>
            <a href="/command/manager">↗ Summaries and alert settings</a>
          </section>
        </>
      )}
      {d?.view === "buy" && <Buying key={d.today} d={d} />}
      {d?.view === "credit" && <Credit d={d} />}
      {d?.view === "mill" && <Mill d={d} />}
    </main>
  );
}
