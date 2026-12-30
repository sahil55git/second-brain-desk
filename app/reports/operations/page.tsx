"use client";
import { recordEvent } from "@/lib/deviceLog";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import type { OpsView } from "@/lib/operationsServer";
import { orderQty } from "@/lib/operationsDay";
import styles from "./page.module.css";

const DevicePanel = dynamic(() => import("./DevicePanel"), {
  ssr: false,
  loading: () => <p>Checking this device…</p>,
});
const tabs = {
  today: "Today",
  buy: "Buying",
  credit: "Credit",
  mill: "Mill",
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
    let failed = false;
    let active = true,
      busy = false,
      controller: AbortController | undefined;
    async function load() {
      if (!active || busy || document.hidden) return;
      busy = true;
      const started=performance.now();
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
          if (failed) recordEvent("Report restored");
          failed = false;
          set(result);
          window.dispatchEvent(new CustomEvent("desk-event",{detail:{code:"Dashboard load",duration:Math.round(performance.now()-started)}}));
          fail("");
          time(
            new Date().toLocaleTimeString("en-IN", {
              timeZone: "Asia/Kolkata",
            }),
          );
        }
      } catch (e) {
        if (active) {
          failed = true;
          recordEvent("Report unavailable");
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
    const timer = setInterval(
      () => {
        if (navigator.onLine && !document.hidden) void load();
      },
      view === "today" ? 60000 : 300000,
    );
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
  const [devices, showDevices] = useState(false);
  const d = data?.view === view ? data : null;
  return (
    <main className={styles.desk}>
      <header>
        <div className={styles.row}>
          <h1>Owner operations</h1>
          <a href="/reports/command">◫ Owner command ↗</a>
          <a href="/reports">Reports ↗</a>
        </div>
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
      {view === "today" && (
        <>
          <div className={styles.actions}>
            <a href="/register/counter">▤ Bill</a>
            <a href="/cash">₹ Cash</a>
            <a href="/stock">▥ Stock</a>
            <a href="/insights#bank">⇄ Bank</a>
          </div>
          {d?.view === "today" && <Today d={d} />}
          <details
            className={styles.tools}
            onToggle={(e) => showDevices(e.currentTarget.open)}
          >
            <summary>⚙ Devices, offline work &amp; backups</summary>
            {devices && <DevicePanel />}
          </details>
        </>
      )}
      {d?.view === "buy" && <Buying key={d.today} d={d} />}
      {d?.view === "credit" && <Credit d={d} />}
      {d?.view === "mill" && <Mill d={d} />}
    </main>
  );
}

function Today({ d }: { d: Extract<OpsView, { view: "today" }> }) {
  const { cash, products, historyChecks: h } = d;
  const [all, showAll] = useState(false);
  const exceptions = products.filter(
    (p) =>
      p.flag ||
      p.counted === null ||
      (p.compare && (p.expected === null || p.expected !== p.counted)),
  );
  const flagged = h.stock.filter((p) => p.exceptions.length > 0);
  const visible = all || !exceptions.length ? products : exceptions;
  const missing = products.filter((p) => p.counted === null).length;
  const incomplete = products.filter(
    (p) => p.compare && p.counted !== null && p.expected === null,
  ).length;
  const differences = products.filter(
    (p) => p.flag || (p.expected !== null && p.counted !== p.expected),
  ).length;
  const status = [
    differences && differences + " to check",
    missing && missing + " missing",
    incomplete && incomplete + " incomplete",
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <section className={styles.checks}>
      <div className={styles.row}>
        <h2 className={d.revised ? styles.warn : undefined}>
          {d.approved
            ? "Closing approved"
            : d.revised
              ? "Figures changed"
              : "Closing pending"}
        </h2>
        <a href="/reports/closing">{d.revised ? "Recheck" : "Day closing"} ↗</a>
      </div>
      <details>
        <summary>
          Cash ·{" "}
          <span className={!cash || cash.gap ? styles.warn : undefined}>
            {!cash
              ? "Count needed"
              : cash.gap
                ? money(Math.abs(cash.gap)) +
                  (cash.gap < 0 ? " short" : " extra")
                : "Matches saved total"}
          </span>
        </summary>
        {cash && (
          <p>
            Expected {money(cash.expected)} · Counted {money(cash.counted)}
          </p>
        )}
        <a href="/cash">Check cash tally ↗</a>
      </details>
      <details>
        <summary>
          Stock ·{" "}
          <span className={status ? styles.warn : undefined}>
            {status || "Counts complete"}
          </span>
        </summary>
        {d.missing.length > 0 && <p>No count today · {d.missing.join(", ")}</p>}
        <h3>Night counts</h3>
        {!!exceptions.length && exceptions.length < products.length && (
          <button aria-pressed={all} onClick={() => showAll(!all)}>
            {all ? "⚠ Show exceptions" : "▤ Show all products"}
          </button>
        )}
        {visible.map((p) => {
          const diff =
            p.expected === null || p.counted === null
              ? null
              : Number((p.counted - p.expected).toFixed(3));
          return (
            <div key={p.name} className={styles.product}>
              <strong>{p.name}</strong>
              <p>
                {p.counted === null
                  ? "Count needed"
                  : n(p.counted) + " kg counted"}
                {p.compare
                  ? " · " +
                    (p.expected === null
                      ? "Expected unknown"
                      : n(p.expected) + " kg expected")
                  : " · Count only"}
              </p>
              {diff !== null && diff !== 0 && (
                <p className={styles.warn}>
                  {n(Math.abs(diff))} kg{" "}
                  {diff < 0
                    ? "short · Possible unrecorded stock movement"
                    : "extra"}
                </p>
              )}
            </div>
          );
        })}
        <a href="/stock">Check stock tally ↗</a>
      </details>
      <details>
        <summary>
          Payments ·{" "}
          <span className={d.bills.length ? styles.warn : undefined}>
            {d.bills.length
              ? d.bills.length + " to verify"
              : "None flagged today"}
          </span>
        </summary>
        <p>
          Register UPI receipts {money(d.upi)} · Refunds {money(d.refunds)}
        </p>
        <p>Confirm receipts against the bank before releasing oil.</p>
        {d.bills.map((b, i) => (
          <p key={i}>
            #{b.no} · {money(b.due / 100)} · {b.reason}
          </p>
        ))}
        <div className={styles.row}>
          <a href="/register/cashier">Check payments ↗</a>
          <a href="/insights#bank">Match statement ↗</a>
        </div>
      </details>
      {d.earlierPending > 0 && (
        <p className={styles.warn}>
          <a href="/register/cashier">
            Earlier payments pending · {d.earlierPending} ↗
          </a>
        </p>
      )}
      {d.low.length > 0 && (
        <p className={styles.warn}>Low or empty · {d.low.join(", ")}</p>
      )}
      <details>
        <summary>
          14-day review · Cash ({h.cash.length}) · Stock ({flagged.length})
        </summary>
        <p>
          {h.from} to {d.today} · {h.counted} of 14 cash counts
        </p>
        {h.counted > 0 && (
          <p>
            {money(h.short)} short · {money(h.extra)} extra
          </p>
        )}
        {h.cash.map((c) => (
          <p key={c.date}>
            {c.date} · {money(Math.abs(c.gap))} {c.gap < 0 ? "short" : "extra"}
          </p>
        ))}
        <h3>Night stock differences</h3>
        <p>
          Totals cover comparable nights only. Repeated differences may reflect
          the same opening error. Verify movements before adjusting stock.
        </p>
        {h.stock.some((p) => p.short > 0) && (
          <p className={styles.warn}>Possible unrecorded stock movement</p>
        )}
        {flagged.map((p) => (
          <details key={p.name} className={styles.product}>
            <summary>
              {p.name} · {p.exceptions.length}{" "}
              {p.exceptions.length === 1 ? "night" : "nights"} to review
            </summary>
            {p.checked > 0 && (
              <p>
                {n(p.short)} kg short · {n(p.extra)} kg extra over {p.checked}{" "}
                comparisons
              </p>
            )}
            {p.exceptions.map((x) => (
              <p key={x.date}>
                {x.date}
                {x.delta !== null && x.delta !== 0
                  ? " · " +
                    n(Math.abs(x.delta)) +
                    " kg " +
                    (x.delta < 0 ? "short" : "extra")
                  : ""}
                {x.opening ? " · Opening differs from prior close" : ""}
                {x.flag ? " · Check saved tally" : ""}
              </p>
            ))}
          </details>
        ))}
        <details>
          <summary>Comparison coverage</summary>
          {h.stock.map((p) => (
            <p key={p.name}>
              {p.name} ·{" "}
              {p.compare ? p.checked + " of 14 nights" : "Count only"}
            </p>
          ))}
        </details>
        <a href="/tallies">Review previous tallies ↗</a>
      </details>
      {!!d.issues.length && (
        <details>
          <summary>Closing notes ({d.issues.length})</summary>
          {d.issues.map((issue) => (
            <p key={issue}>{issue}</p>
          ))}
        </details>
      )}
      <div className={styles.row}>
        <a href="/reports/system">⚙ System checks</a>
        <a href="/command/manager">Daily Manager ↗</a>
        <span>Schedule {d.scheduled ? "on" : "off"}</span>
      </div>
      {d.last && <small>Last summary {d.last.replace(":", " · ")}</small>}
    </section>
  );
}
