"use client";
import { useEffect, useState } from "react";
import { businessDate } from "@/lib/register";
import type { FloorPreview } from "@/lib/floorReconcile";

type Tank = { key: string; stockKg: number | null };
const signed = (n: number) => (n > 0 ? "+" : "") + Number(n.toFixed(2));
export default function FloorReview({
  id,
  back,
  done,
}: {
  id: string;
  back: () => void;
  done: (n: number, plan: Map<string, number>) => void;
}) {
  const [data, set] = useState<FloorPreview | null>(null),
    [tanks, levels] = useState<Tank[]>([]);
  const [selected, pick] = useState<string[]>([]),
    [note, reason] = useState(""),
    [error, fail] = useState("");
  const [tick, refresh] = useState(0),
    [busy, posting] = useState(false),
    [only, filter] = useState(false);
  useEffect(() => {
    const c = new AbortController();
    set(null);
    pick([]);
    fail("");
    levels([]);
    filter(false);
    async function load() {
      try {
        const r = await fetch("/api/stock-count/approve", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, preview: true }),
          signal: c.signal,
        });
        const d: FloorPreview & { error?: string } = await r.json();
        if (!r.ok) throw Error(d.error || "Unable to review count.");
        if (d.reviewed.some((x) => x.line.tankKey)) {
          const t = await fetch(
            "/api/stock-ledger?asOf=" + businessDate(Date.now()),
            { cache: "no-store", signal: c.signal },
          )
            .then((r) => (r.ok ? r.json() : null))
            .catch(() => null);
          if (!c.signal.aborted) levels(t?.data?.rows ?? []);
        }
        if (!c.signal.aborted) set(d);
      } catch (e) {
        if (!c.signal.aborted)
          fail(e instanceof Error ? e.message : "Refresh the count.");
      }
    }
    void load();
    return () => c.abort();
  }, [id, tick]);
  const rows = (data?.reviewed ?? []).map(({ line: l, now, issue }) => {
    const current =
      l.kind === "tank"
        ? l.tankKey
          ? (tanks.find((t) => t.key === l.tankKey)?.stockKg ?? null)
          : l.system
        : l.kind === "typed"
          ? l.system
          : now;
    const diff =
      current == null || l.counted == null
        ? null
        : Number((l.counted - current).toFixed(2));
    const moved = current != null && l.system != null && current !== l.system;
    const adj = data?.adjustments.find((a) => a.key === l.key);
    const plan = l.kind === "typed" && !issue && !!diff;
    return {
      l,
      current,
      diff,
      moved,
      issue,
      adj,
      plan,
      attention: !!issue || diff !== 0 || moved,
    };
  });
  const corrections = (data?.adjustments ?? []).filter((a) =>
    selected.includes(a.key),
  );
  const plans = rows.filter((r) => r.plan && selected.includes(r.l.key));
  async function approve() {
    if (!data || busy) return;
    posting(true);
    try {
      const r = await fetch("/api/stock-count/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id,
          version: data.version,
          adjust: corrections.map((a) => a.key),
          note,
        }),
      });
      const j = await r.json();
      if (!r.ok) throw Error(j.error || "Check the count before retrying.");
      done(
        j.adjustments.length,
        new Map(plans.map(({ l }) => [l.key, Math.round(l.counted!)])),
      );
    } catch (e) {
      set(null);
      fail(
        e instanceof Error ? e.message : "Check count history before retrying.",
      );
      posting(false);
    }
  }
  return (
    <section
      className="fp-card"
      style={{ border: "2px solid #26705a", overflowWrap: "anywhere" }}
    >
      <div className="fp-row">
        <button className="fp-b" disabled={busy} onClick={back}>
          ← Back
        </button>
        <button
          className="fp-b"
          disabled={busy}
          onClick={() => refresh((t) => t + 1)}
        >
          ↻ Refresh figures
        </button>
      </div>
      {error ? (
        <strong role="alert" style={{ color: "#a32815" }}>
          {error}
        </strong>
      ) : !data ? (
        <p role="status">Checking saved count and stock…</p>
      ) : (
        <>
          <b style={{ fontSize: 18 }}>Reconcile · {data.place}</b>
          <div>
            {rows.length} positions · {rows.filter((r) => r.attention).length}{" "}
            to check · {rows.filter((r) => r.l.counted == null).length}{" "}
            uncounted
          </div>
          <label className="fp-row">
            <input
              type="checkbox"
              checked={only}
              onChange={(e) => filter(e.target.checked)}
            />
            Show differences and missing figures only
          </label>
          <fieldset
            disabled={busy}
            style={{
              display: "grid",
              gap: 10,
              border: 0,
              padding: 0,
              minWidth: 0,
            }}
          >
            {rows.map(
              ({ l, current, diff, moved, issue, adj, plan, attention }, i) =>
                only && !attention ? null : (
                  <div key={i} className="fp-inner" style={{ gap: 6 }}>
                    <b>
                      {l.floor} · {l.name} · {l.stack || l.tankKey || l.item}
                    </b>
                    <div>
                      {l.unit} · Start {l.system ?? "—"} ·{" "}
                      {l.kind === "typed" || (l.kind === "tank" && !l.tankKey)
                        ? "Plan"
                        : "Latest"}{" "}
                      {current ?? "—"} · Count {l.counted ?? "—"}
                    </div>
                    <strong
                      style={{ color: attention ? "#9c4213" : "#1f633f" }}
                    >
                      {issue ||
                        (l.counted == null
                          ? "Not counted"
                          : diff == null
                            ? "No comparison available"
                            : diff === 0
                              ? "Matches"
                              : signed(diff) + " " + l.unit + " difference")}
                    </strong>
                    {moved && (
                      <b style={{ color: "#a32815" }}>
                        Stock changed since start. Verify movements and recount
                        before correcting.
                      </b>
                    )}
                    <div className="fp-muted">
                      {l.by}
                      {l.note && " · " + l.note}
                    </div>
                    {l.kind === "tank" && (
                      <div className="fp-muted">
                        Reference only. Update tank stock through{" "}
                        <a href="/stock">Stock tally</a>.
                      </div>
                    )}
                    {(adj || plan) && (
                      <label className="fp-row" style={{ minHeight: 44 }}>
                        <input
                          type="checkbox"
                          checked={selected.includes(l.key)}
                          onChange={() =>
                            pick((old) =>
                              old.includes(l.key)
                                ? old.filter((k) => k !== l.key)
                                : [...old, l.key],
                            )
                          }
                        />
                        {adj
                          ? (adj.diff > 0 ? "Add " : "Remove ") +
                            adj.bags +
                            " bags (" +
                            adj.kg +
                            " kg) in Seed godown"
                          : "Update the plan only"}
                      </label>
                    )}
                  </div>
                ),
            )}
            <label className="fp-lbl">
              Owner note
              <input
                className="fp-in"
                value={note}
                maxLength={300}
                onChange={(e) => reason(e.target.value)}
              />
            </label>
            <div>
              {corrections.length} godown corrections · {plans.length} plan
              changes
            </div>
            <div className="fp-muted">
              Approval is final. Only checked corrections are applied. Uncounted
              positions stay unchanged.
            </div>
            <button className="fp-go" onClick={() => void approve()}>
              {busy
                ? "Approving…"
                : selected.length
                  ? "Approve selected changes"
                  : "Approve without corrections"}
            </button>
          </fieldset>
        </>
      )}
    </section>
  );
}
