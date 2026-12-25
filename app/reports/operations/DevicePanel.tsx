"use client";
import { recentEvents } from "@/lib/deviceLog";
import { useState, useEffect } from "react";
import { useScale } from "@/components/ScaleProvider";
import { linkLabel } from "@/lib/scaleLink";
import {
  readingStatus,
  receiptStatus,
  readReceipt,
  type Receipt,
} from "@/lib/deviceChecks";
import {
  getSlipPrinter,
  checkSlipLink,
  listUnprinted,
} from "@/lib/slipPrinter";
import {
  outbox,
  outboxRefused,
  storageProblem,
  flushOutbox,
} from "@/lib/outbox";
import styles from "./page.module.css";

const fmt = (n: number) =>
  new Date(n * 1000).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" });
export default function DevicePanel() {
  const { bt, selectedScale, selectedReading, bridgeConnected, reconnect } =
    useScale();
  const [now, tick] = useState(Date.now);
  const [message, setMessage] = useState("");
  const [testing, test] = useState(false);
  const [reports, setReports] = useState<
    Partial<Record<"check" | "drill", Receipt>>
  >({});
  const [problem, fail] = useState("");
  useEffect(() => {
    const id = setInterval(() => tick(Date.now()), 3000);
    return () => clearInterval(id);
  }, []);
  const events = recentEvents();
  const status = receiptStatus(reports.check, reports.drill, now);
  async function load(files: File[]) {
    fail("");
    try {
      const next: typeof reports = {};
      for (const file of files) {
        if (file.size > 4096) throw Error();
        const r = readReceipt(await file.text(), Date.now());
        next[r.kind] = r;
      }
      tick(Date.now());
      setReports((old) => ({ ...old, ...next }));
    } catch {
      setReports({});
      fail("Choose check.json or drill.json from the trusted backup host.");
    }
  }
  return (
    <>
      <h3>Scale on this device</h3>
      <p>
        {selectedScale || "No selection"} ·{" "}
        {readingStatus(
          selectedReading?.receivedAt,
          selectedReading?.stable,
          Date.now(),
        )}
      </p>
      <p>
        Bluetooth · {linkLabel(bt.state, now)}
        {bt.config && !bt.checked ? " · Display check needed" : ""}
        <br />
        Bridge · {bridgeConnected ? "Connected" : "Disconnected"} · {bt.queued}{" "}
        weights waiting
      </p>
      <div className={styles.row}>
        <button onClick={reconnect}>↻ Restart bridge</button>
        {["waiting", "blocked"].includes(bt.state.status) && (
          <button onClick={bt.retryNow}>↻ Retry Bluetooth</button>
        )}
        <a href="/scales">Scale setup ↗</a>
      </div>
      <h3>Receipt printer</h3>
      <p>
        {getSlipPrinter()?.name || "No printer selected"} ·{" "}
        {listUnprinted().length} unprinted slips
      </p>
      <div className={styles.row}>
        <button
          disabled={testing}
          onClick={async () => {
            test(true);
            setMessage("");
            try {
              setMessage(await checkSlipLink());
            } finally {
              test(false);
            }
          }}
        >
          {testing ? "Checking…" : "↻ Check link"}
        </button>
        <a href="/print">Print desk ↗</a>
      </div>
      <p role="status">{message}</p>
      <h3>Offline work</h3>
      {storageProblem() ? (
        <p role="alert">Keep app data. Offline storage cannot be read.</p>
      ) : (
        <>
          <p>
            Mill and barrel entries · {outbox().length} waiting ·{" "}
            {outboxRefused().length} refused
          </p>
          {outbox().length > 0 && (
            <button
              onClick={async () => {
                await flushOutbox();
                tick(Date.now());
              }}
            >
              ↻ Retry saved entries
            </button>
          )}
        </>
      )}
      <a href="/register/counter">
        Check Bill sync under the cashier’s own login ↗
      </a>
      <details>
        <summary>Recent device events ({events.length})</summary>
        {!events.length && <p>No events recorded on this device.</p>}
        {events.map((e, i) => (
          <p key={i}>
            {fmt(e.at / 1000)} IST · {e.code}
            {e.count > 1 ? " × " + e.count : ""}
          </p>
        ))}
      </details>
      <h3>Backups</h3>
      <a href="/api/backup">↓ Download private records ZIP</a>
      <p>
        Keep the ZIP private. Full database recovery requires a separate
        encrypted archive.
      </p>
      <p>
        Read check.json and drill.json from your backup host. These local
        reports are snapshots. No file is uploaded.
      </p>
      <input
        aria-label="Read backup reports"
        type="file"
        accept=".json"
        multiple
        onChange={(e) => {
          void load(Array.from(e.target.files || []));
          e.target.value = "";
        }}
      />
      {problem && <p role="alert">{problem}</p>}
      <p>
        {reports.check
          ? (status.fresh ? "Archive within 24 hours" : "Archive overdue") +
            " · " +
            fmt(reports.check.created) +
            " IST"
          : "Archive status unknown"}
      </p>
      <p>
        {reports.drill
          ? "Restore drill · " +
            fmt(reports.drill.checked) +
            " IST · " +
            (status.same
              ? "Same archive"
              : reports.check
                ? "Different archive"
                : "Load checksum report to compare")
          : "Restore drill unconfirmed"}
      </p>
    </>
  );
}
