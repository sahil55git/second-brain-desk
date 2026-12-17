import { useMemo, useState } from "react";
import type { BizData, DateSpan } from "@/lib/bizReports";
import { inventoryDesk } from "@/lib/inventoryDesk";
export default function InventoryDesk({
  data,
  span,
}: {
  data: BizData;
  span: DateSpan;
}) {
  const [search, setSearch] = useState(""),
    [alerts, setAlerts] = useState(false),
    [limit, setLimit] = useState(20);
  const { rows, physical, skipped } = useMemo(
    () => inventoryDesk(data, span),
    [data, span],
  );
  const match = rows.filter(
    (i) =>
      (!alerts || i.status !== "Available") &&
      [i.name, i.sku, i.barcode].some((x) =>
        x?.toLowerCase().includes(search.trim().toLowerCase()),
      ),
  );
  return (
    <section className="hub-card" style={{ overflowWrap: "anywhere" }}>
      <h3>
        Inventory ledger · {span.from} → {span.to}
      </h3>
      <p>
        Master items only. Returns are credited on the original invoice date.
        Quick Register quantities stay separate.
      </p>
      {!!skipped && (
        <p role="alert">
          ⚠ {skipped} movements excluded. Check missing links, inactive items or
          mismatched units before ordering.
        </p>
      )}
      <div style={{ display: "flex", flexWrap: "wrap", gap: 10 }}>
        <input
          className="hub-btn"
          style={{ maxWidth: "100%", minHeight: 44 }}
          type="search"
          aria-label="Find inventory"
          placeholder="Item, SKU or barcode"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setLimit(20);
          }}
        />
        <button
          className="hub-btn"
          aria-pressed={alerts}
          onClick={() => setAlerts(!alerts)}
        >
          {alerts ? "☰ Show all" : "⚠ Needs review"} ·{" "}
          {alerts
            ? rows.length
            : rows.filter((i) => i.status !== "Available").length}
        </button>
      </div>
      {!match.length && <p>No matching items</p>}
      {match.slice(0, limit).map((i) => (
        <details key={i.id} style={{ borderBottom: "1px solid var(--h-line)" }}>
          <summary style={{ padding: "14px 0", cursor: "pointer" }}>
            <b>{i.name}</b> {i.sku} ·{" "}
            {i.incomplete ? "Incomplete" : i.book + " " + i.unit} ·{" "}
            <b>{i.status}</b>{" "}
            {i.level != null && " · Reorder at " + i.level + " " + i.unit}
          </summary>
          <p>
            Opening {i.opening} · Purchased {i.received} · Sold {i.sold} ·
            Returned {i.returned} · Adjustments {i.adjusted}
          </p>
          <div style={{ maxHeight: 240, overflow: "auto" }}>
            {i.history.map((m, k) => (
              <p key={k}>
                {m.date} · {m.label} · {m.delta > 0 ? "+" : ""}
                {m.delta} {i.unit}
              </p>
            ))}
            {!i.history.length && "No movements in this range."}
          </div>
        </details>
      ))}
      {match.length > limit && (
        <button className="hub-btn" onClick={() => setLimit(limit + 20)}>
          ＋ More items
        </button>
      )}
      <details>
        <summary style={{ paddingTop: 16, cursor: "pointer" }}>
          Latest physical count by product · {span.to}
        </summary>
        <p>
          From up to 400 loaded counts. Gap = calculated sales minus reported
          sales.
        </p>
        {physical.map((p) => (
          <p key={p.name}>
            <b>{p.name}</b> ·{" "}
            {p.counted == null
              ? "No count loaded"
              : p.counted + " kg · " + p.date + " " + p.session}
            {p.gap != null && " · Gap " + p.gap + " kg"}
          </p>
        ))}
      </details>
    </section>
  );
}
