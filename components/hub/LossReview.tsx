import { useMemo, useState } from "react";
import type { BizData, DateSpan } from "@/lib/bizReports";
import { lossReview } from "@/lib/lossReview";
export default function LossReview({
  data,
  span,
}: {
  data: BizData;
  span: DateSpan;
}) {
  const events = useMemo(() => lossReview(data, span), [data, span]);
  const [area, setArea] = useState("All"),
    [limit, setLimit] = useState(10);
  const shown = events.filter((e) => area === "All" || e.area === area);
  return (
    <details className="hub-card" style={{ overflowWrap: "anywhere" }}>
      <summary style={{ cursor: "pointer", padding: "8px 0" }}>
        <b>⚠ Transaction and stock review · {events.length}</b> · {span.from} →{" "}
        {span.to}
      </summary>
      <p>
        Review signals only. A shared payment or a corrected count can explain a
        flag. Includes saved counts, even earlier recounts, from up to 400
        loaded closings.
      </p>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        {["All", "UPI", "Handover", "Cash", "Stock"].map((a) => (
          <button
            key={a}
            className={"hub-btn" + (a === area ? " primary" : "")}
            aria-pressed={area === a}
            onClick={() => {
              setArea(a);
              setLimit(10);
            }}
          >
            {a}
          </button>
        ))}
      </div>
      {!shown.length && <p>No matching flags in loaded records.</p>}
      {shown.slice(0, limit).map((e, i) => (
        <div
          key={i}
          style={{ padding: "12px 0", borderBottom: "1px solid var(--h-line)" }}
        >
          <b>
            {e.date} · {e.area}
          </b>
          <p>{e.detail}</p>
          <span className="hub-m">{e.check}</span>
        </div>
      ))}
      {shown.length > limit && (
        <button className="hub-btn" onClick={() => setLimit(limit + 10)}>
          ＋ More flags
        </button>
      )}
    </details>
  );
}
