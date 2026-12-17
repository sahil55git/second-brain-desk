"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { FeatureGate } from "@/lib/useFeatures";
import type { MobileSnapshot } from "@/lib/mobileOwner";
import "./mobile.css";

const rs = (n: number) =>
  "₹" +
  n.toLocaleString("en-IN", {
    minimumFractionDigits: Number.isInteger(n) ? 0 : 2,
    maximumFractionDigits: 2,
  });
const time = (s: string) =>
  new Date(s).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "numeric",
    minute: "2-digit",
  });
function Mobile() {
  const [day, setDay] = useState("today"),
    [version, setVersion] = useState(0);
  const [snapshot, setSnapshot] = useState<MobileSnapshot | null>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(true);
  useEffect(() => {
    let alive = true,
      active: AbortController | undefined;
    async function load() {
      if (document.hidden || active) return;
      const ctrl = new AbortController();
      active = ctrl;
      setBusy(true);
      const timer = setTimeout(() => ctrl.abort(), 20000);
      try {
        const res = await fetch("/api/command/mobile?day=" + day, {
          cache: "no-store",
          signal: ctrl.signal,
        });
        if (!alive) return;
        if (res.status === 401 || res.status === 403 || res.redirected) {
          setSnapshot(null);
          setError("Check your owner sign-in and Command Centre access.");
          return;
        }
        if (!res.ok) throw Error();
        const next = await res.json();
        if (alive) {
          setSnapshot(next);
          setError("");
        }
      } catch {
        if (alive) setError("Refresh failed. Check your connection and retry.");
      } finally {
        clearTimeout(timer);
        active = undefined;
        if (alive) setBusy(false);
      }
    }
    void load();
    const interval = setInterval(load, 60000);
    const resume = () => {
      if (!document.hidden) void load();
    };
    document.addEventListener("visibilitychange", resume);
    window.addEventListener("online", resume);
    return () => {
      alive = false;
      active?.abort();
      clearInterval(interval);
      document.removeEventListener("visibilitychange", resume);
      window.removeEventListener("online", resume);
    };
  }, [day, version]);
  const s = snapshot;
  const q = s?.queue;
  const flags = s?.stock.filter((x) => x.flag) ?? [];
  return (
    <main className="md20">
      <header>
        <Link href="/command">‹ Owner desk</Link>
        <button disabled={busy} onClick={() => setVersion((n) => n + 1)}>
          ↻ {busy ? "Updating…" : "Refresh"}
        </button>
      </header>
      <h1>Mahadev Traders</h1>
      <nav aria-label="Business day">
        {["today", "yesterday"].map((v) => (
          <button
            key={v}
            aria-pressed={day === v}
            onClick={() => {
              if (day !== v) {
                setSnapshot(null);
                setError("");
                setDay(v);
              }
            }}
          >
            {v === "today" ? "Today" : "Yesterday"}
          </button>
        ))}
      </nav>
      <p role="status">
        {s
          ? s.date +
            " · " +
            (error ? "Last successful update " : "Updated ") +
            time(s.at) +
            " IST"
          : busy
            ? "Loading shop records…"
            : ""}
      </p>
      {error && (
        <p role="alert">
          {error} {s && "Figures below may be outdated."}
        </p>
      )}
      {s && q && (
        <>
          <section className="md20-sales">
            <span>Net register sales</span>
            <strong>{rs(s.net)}</strong>
            <small>
              After {rs(s.returns)} in returns · Invoice desk excluded
            </small>
            <div>
              <span>
                UPI sales<b>{rs(s.upi)}</b>
              </span>
              <span>
                Credit sales<b>{rs(s.credit)}</b>
              </span>
              <span>
                Collected dues<b>{rs(s.collected)}</b>
              </span>
            </div>
            <small>
              UPI and credit sales are gross. Verify UPI receipts separately.
            </small>
          </section>
          <section>
            <h2>Counter follow-up</h2>
            <div className="md20-pair">
              <Link href="/register/cashier">
                <b>{rs(q.toReceive)}</b>
                {q.billsToPay} bills pending ›
              </Link>
              <Link href="/register/cashier">
                <b>{q.oilHeld} held</b>
                {q.oilReady} ready to give ›
              </Link>
            </div>
            <p>{q.kept} kept for later · Tracked bills from this date</p>
            {day === "yesterday" && (
              <small>Links open the current cashier desk.</small>
            )}
          </section>
          <section>
            <h2>Cash drawer</h2>
            <div className="md20-line">
              <span>Expected {day === "today" ? "now" : "at day end"}</span>
              <b>{s.expected === null ? "Opening missing" : rs(s.expected)}</b>
            </div>
            {s.count ? (
              <>
                <div className="md20-line">
                  <span>Counted at {time(s.count.at)}</span>
                  <b>{rs(s.count.actual)}</b>
                </div>
                <p className={s.count.flag ? "md20-warn" : ""}>
                  Expected at count {rs(s.count.expected)} ·{" "}
                  {s.count.gap === 0
                    ? "Matched"
                    : (s.count.gap < 0 ? "Short " : "Extra ") +
                      rs(Math.abs(s.count.gap))}
                </p>
              </>
            ) : (
              <p>No cash count saved</p>
            )}
            <div className="md20-line">
              <span>Register expenses</span>
              <b>{rs(s.expenses)}</b>
            </div>
            <div className="md20-line">
              <span>Owner draws</span>
              <b>{rs(s.draws)}</b>
            </div>
          </section>
          <section>
            <h2>Physical stock</h2>
            {flags.length > 0 && (
              <p className="md20-warn">
                Check sales gaps ·{" "}
                {flags.map((x) => x.name + " " + x.gap + " kg").join(", ")}
              </p>
            )}
            <details>
              <summary>
                {s.stock.filter((x) => x.kg !== null).length} of{" "}
                {s.stock.length} products counted
              </summary>
              {s.stock.map((x) => (
                <div className="md20-line" key={x.name}>
                  <span>
                    {x.name}
                    <small>
                      {x.session === "NIGHT"
                        ? "Night"
                        : x.session
                          ? "Afternoon"
                          : ""}
                    </small>
                  </span>
                  <b>{x.kg === null ? "No count" : x.kg + " kg"}</b>
                </div>
              ))}
            </details>
          </section>
          <section>
            <h2>Job-work mill</h2>
            <p>
              {s.jobs} intakes · {s.seed} kg seed received
            </p>
            {s.mill ? (
              <>
                <div className="md20-pair">
                  <span>
                    Oil<b>{s.mill.oil} kg</b>
                  </span>
                  <span>
                    Khalli<b>{s.mill.cake} kg</b>
                  </span>
                </div>
                <p
                  className={
                    s.mill.flag || (!s.seed && s.mill.outKg) ? "md20-warn" : ""
                  }
                >
                  Seed minus output {s.mill.lossKg} kg · Check carryover
                </p>
              </>
            ) : (
              <p className={s.jobs ? "md20-warn" : ""}>No output recorded</p>
            )}
          </section>
        </>
      )}
      <footer>
        <Link href="/cash">₹ Cash tally</Link>
        <Link href="/stock">▦ Stock</Link>
        <Link href="/reports">↗ Reports</Link>
      </footer>
      <p>Refreshes every minute while visible.</p>
    </main>
  );
}
export default function Page() {
  return (
    <FeatureGate k="commandCentre">
      <Mobile />
    </FeatureGate>
  );
}
