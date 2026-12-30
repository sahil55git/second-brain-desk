"use client";
import { useEffect, useState } from "react";
import {defaultRollout} from "@/lib/rollout";
import type { SystemReport } from "@/lib/systemServer";
import { businessDate } from "@/lib/register";
import styles from "../operations/page.module.css";
import s from "./system.module.css";

const stamp = (d: Date) =>
  new Date(d).toLocaleString("en-IN", {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "Asia/Kolkata",
  });
const tabs = ["Daily review", "Access", "Activity"];
export default function System() {
  const [date, day] = useState(() => businessDate(Date.now())),
    [page, go] = useState(0),
    [tick, refresh] = useState(0),
    [tab, select] = useState(0);
  const [d, set] = useState<SystemReport | null>(null),
    [msg, notify] = useState(""),
    [busy, work] = useState(false);
  const [idle, timeout] = useState("0"),
    [approval, approve] = useState(false);
  const [flags,configure]=useState(defaultRollout);
  const [legacy, unassigned] = useState<string[]>([]);
  useEffect(() => {
    const items: string[] = [];
    for (const key of [
      "outbox-v1",
      "outbox-refused-v1",
      "qr-offline-queue-v1",
    ]) {
      try {
        const rows = JSON.parse(localStorage.getItem(key) || "[]");
        if (!Array.isArray(rows)) throw Error();
        for (const row of rows)
          items.push((row.label || key) + " · " + stamp(new Date(row.at)));
      } catch {
        items.push("Unreadable storage · " + key);
      }
    }
    unassigned(items);
  }, []);
  useEffect(() => {
    const ctrl = new AbortController();
    set(null);
    fetch("/api/reports/system?date=" + date + "&page=" + page, {
      signal: ctrl.signal,
      cache: "no-store",
    })
      .then(async (r) => {
        const v = await r.json();
        if (!r.ok) throw Error(v.error);
        if (!ctrl.signal.aborted) {
          set(v);
          configure(v.flags);
          timeout(String(v.idle));
          approve(v.sessionApproval);
        }
      })
      .catch((e) => {
        if (!ctrl.signal.aborted) notify(e.message || "Could not refresh.");
      });
    return () => ctrl.abort();
  }, [date, page, tick]);
  async function change(action: string, label: string, id?: string) {
    if (!d || busy) return;
    const reason = prompt(label + "\nEnter a reason for the activity log.");
    if (!reason?.trim()) return;
    work(true);
    notify("");
    try {
      const r = await fetch("/api/reports/system", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          id,
          reason,
          date,
          version: d.version,
          flags, previous:d.flags,
          idle: Number(idle),
          approval,
        }),
      });
      const v = await r.json();
      if (!r.ok) throw Error(v.error);
      notify("Saved · " + label);
      refresh((t) => t + 1);
    } catch (e) {
      notify(
        e instanceof Error
          ? e.message
          : "Check the saved status before retrying.",
      );
    } finally {
      work(false);
    }
  }
  const c = d?.checks;
  return (
    <main className={styles.desk}>
      <header>
        <div className={styles.row}>
          <h1>System checks</h1>
          <a href="/reports/operations">← Today</a>
        </div>
        <nav className={s.tabs}>
          {tabs.map((name, i) => (
            <button
              key={name}
              disabled={busy}
              aria-pressed={tab === i}
              onClick={() => {
                select(i);
                go(0);
                notify("");
              }}
            >
              {name}
            </button>
          ))}
        </nav>
      </header>
      <div className={styles.line}>
        {tab !== 1 ? (
          <input
            aria-label="Review date"
            type="date"
            value={date}
            disabled={busy}
            max={businessDate(Date.now())}
            onChange={(e) => {
              if (e.target.value) {
                day(e.target.value);
                go(0);
                notify("");
              }
            }}
          />
        ) : (
          <strong>Staff sign-ins</strong>
        )}
        <button
          disabled={busy}
          onClick={() => {
            notify("");
            refresh((t) => t + 1);
          }}
        >
          ↻ Refresh
        </button>
      </div>
      {msg && <p role="alert">{msg}</p>}
      {!d && !msg && <p role="status">Loading checks…</p>}
      {d && c && tab === 0 && (
        <>
          <section className={s.hero}>
            <small>BUSINESS DAY · IST</small>
            <h2>
              {d.seal
                ? "Day locked"
                : d.approved
                  ? "Approved · open for changes"
                  : "Closing review needed"}
            </h2>
            {d.seal && (
              <p>
                Locked by {d.seal.by} · {stamp(d.seal.at)}
              </p>
            )}
            <p>
              {c.sales} invoices · {c.purchases} purchases · {c.returns}{" "}
              register returns
            </p>
            <div className={styles.row}>
              <a href="/reports/closing">Day closing ↗</a>
              {d.seal ? (
                <button
                  disabled={busy}
                  onClick={() =>
                    change("open", "Reopen " + date + " for corrections")
                  }
                >
                  🔓 Reopen
                </button>
              ) : (
                <button
                  disabled={busy || !d.approved || !!c.pending || !!c.badCredit || !!c.badSales || !!c.badBuy || !!c.badStock}
                  onClick={() =>
                    change(
                      "seal",
                      "Lock " + date + " after syncing all devices",
                    )
                  }
                >
                  🔒 Lock day
                </button>
              )}
            </div>
          </section>
          <section>
            <h2>Checks for this date</h2>
            {(
              [
                ["Invoice differences", c.badSales],
                ["Supplier bill differences", c.badBuy],
                ["Stock adjustments to review", c.badStock],
                ["Credit balance discrepancies", c.badCredit],
                ["Register approvals pending", c.pending],
                ["Bills with multiple return entries", c.repeatReturns],
              ] as const
            ).map(([label, count]) => (
              <div key={label} className={s.check}>
                <span>{label}</span>
                <strong className={count ? styles.warn : undefined}>
                  {count}
                </strong>
              </div>
            ))}
            <p>
              Review returns and corrections before locking. Sync every shop
              device first.
            </p>
            {!!d.issues.length && (
              <details>
                <summary>⚠ Closing notes ({d.issues.length})</summary>
                {d.issues.map((i) => (
                  <p key={i}>{i}</p>
                ))}
              </details>
            )}
            <details>
              <summary>What gets locked?</summary>
              <p>
                The register, invoice and purchase headers, expenses, daily
                closings, cash handovers, cash memo totals, stock adjustments,
                job-work output and employee entries dated to this day. A lock
                also blocks moving those records between dates. Reopen to
                correct them.
              </p>
            </details>
            {c.repeatReturns > 0 && (
              <p>Check partial returns against the original bills. Multiple entries can be legitimate.</p>
            )}
            <div className={styles.row}>
              <a href="/reports/team">↗ Staff activity</a>
              <a href="/reports/operations">↗ Cash, stock and backup checks</a>
            </div>
          </section>
          <section>
            <h2>Performance</h2>
            <p>
              {d.samples
                ? Math.round(d.load || 0) +
                  " ms average dashboard load · " +
                  d.samples +
                  " samples"
                : "No dashboard timings received"}
            </p>
            <p>
              {d.changes} device events ·{" "}
              <button onClick={() => select(2)}>☷ View activity</button>
            </p>
            <small>Build {d.release}</small>
            {d.releases.map((r) => (
              <p key={r.version}>
                {r.version} · {stamp(r.at)}
              </p>
            ))}
          </section>
        </>
      )}
      {d && tab === 1 && (
        <>
          <section>
            <h2>Release controls</h2>
            {(["sync","errors","command"] as const).map((key,i)=><label key={key}>{["Refresh counter across devices","Report app errors","Owner command centre"][i]}<input type="checkbox" checked={flags[key]} onChange={e=>configure({...flags,[key]:e.target.checked})}/></label>)}
            <label>Approved Android build (0 hides reminder)<input type="number" min="0" value={flags.android} onChange={e=>configure({...flags,android:Number(e.target.value)})}/></label>
            <button disabled={busy} onClick={()=>change("rollout","Apply release controls")}>✓ Apply controls</button>
          </section>
          <section>
            <h2>Sign-in policy</h2>
            <label>
              Require approval for new staff sessions
              <input
                type="checkbox"
                checked={approval}
                onChange={(e) => approve(e.target.checked)}
              />
            </label>
            <label>
              Idle sign-out in minutes
              <input
                type="number"
                min="0"
                max="1440"
                value={idle}
                onChange={(e) => timeout(e.target.value)}
              />
            </label>
            <p>
              Zero keeps staff signed in. Approval also blocks older staff
              sessions without a registration. Existing registered sessions stay
              active until revoked or expired.
            </p>
            <button
              disabled={
                busy ||
                !idle ||
                (approval === d.sessionApproval && Number(idle) === d.idle)
              }
              onClick={() => change("policy", "Update staff access policy")}
            >
              ✓ Save policy
            </button>
          </section>
          <section>
            <h2>Registered sessions</h2>
            <p>
              Confirm the login and device with the employee. Device
              descriptions are self-reported. A session may already have
              expired.
            </p>
            {!d.sessions.length && <p>No sessions on this page.</p>}
            {d.sessions.map((r) => (
              <article key={r.id}>
                <strong>
                  {r.username} · {r.approved ? "Approved" : "Waiting"}
                </strong>
                <p>
                  {r.device} · {stamp(r.started)}
                </p>
                <div className={styles.row}>
                  {!r.approved && (
                    <button
                      disabled={busy}
                      onClick={() =>
                        change(
                          "allow",
                          "Approve " + r.username + " on " + r.device,
                          r.id,
                        )
                      }
                    >
                      ✓ Approve
                    </button>
                  )}
                  <button
                    disabled={busy}
                    onClick={() =>
                      change(
                        "revoke",
                        "Revoke " + r.username + " on " + r.device,
                        r.id,
                      )
                    }
                  >
                    ⊘ Revoke
                  </button>
                </div>
              </article>
            ))}
          </section>
        </>
      )}
      {d && tab === 2 && (
        <>
          <section>
            <h2>Corrections and access</h2>
            {!d.audit.length && <p>No entries on this page.</p>}
            {d.audit.map((a) => (
              <article key={a.id}>
                <strong>
                  {a.action} · {a.by}
                </strong>
                <p>{a.summary}</p>
                <small>{stamp(a.at)}</small>
              </article>
            ))}
          </section>
          <section>
            <h2>Device events</h2>
            <p>
              Repeated events are grouped by login and minute. Offline devices
              may only have a local record.
            </p>
            {d.events.map((e) => (
              <article key={e.id}>
                <strong>
                  {e.login} · {e.code}
                </strong>
                <p>
                  {stamp(e.at)} {e.duration !== null ? e.duration + " ms" : ""}
                </p>
              </article>
            ))}
          </section>
        </>
      )}
      {!!legacy.length && (
        <details>
          <summary>⚠ Unassigned offline records ({legacy.length})</summary>
          <p>
            From the previous shared queue. Check each against the register
            before entering missing work. Keep device data.
          </p>
          {legacy.map((x, i) => (
            <p key={i}>{x}</p>
          ))}
        </details>
      )}
      {d && tab !== 0 && (
        <div className={styles.row}>
          <button disabled={!page || busy} onClick={() => go(page - 1)}>
            ← Previous
          </button>
          Page {page + 1}
          <button disabled={!(tab === 1 ? d.moreSessions : d.moreActivity) || busy} onClick={() => go(page + 1)}>
            Next →
          </button>
        </div>
      )}
    </main>
  );
}
