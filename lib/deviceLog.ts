// Only fixed codes and timestamps. No error strings, user names, balances or receipt contents.
export const events = [
  "Bridge interrupted",
  "Bridge restored",
  "Offline save waiting",
  "Device storage failure",
  "Printer interrupted",
  "Report unavailable",
  "Report restored",
  "Entry refused",
  "App error",
  "Recovery storage failure",
  "LAN copy unavailable",
] as const;
type Code = (typeof events)[number];
type RecordLine = { code: Code; at: number; count: number };
const key = "desk-health-v1";
export function recentEvents(): RecordLine[] {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "[]");
    if (!Array.isArray(raw)) return [];
    return raw
      .filter(
        (x) =>
          x &&
          events.includes(x.code) &&
          Number.isSafeInteger(x.at) &&
          x.at > 0 &&
          Number.isSafeInteger(x.count) &&
          x.count > 0,
      )
      .slice(0, 20)
      .map(({ code, at, count }) => ({ code, at, count }));
  } catch {
    return [];
  }
}
export function recordEvent(code: Code) {
  try {
    const rows = recentEvents();
    if (rows[0]?.code === code)
      rows[0] = { code, at: Date.now(), count: rows[0].count + 1 };
    else rows.unshift({ code, at: Date.now(), count: 1 });
    localStorage.setItem(key, JSON.stringify(rows.slice(0, 20)));
    if(typeof window!=="undefined")window.dispatchEvent(new CustomEvent("desk-event",{detail:code}));
  } catch {
    /* Diagnostic storage must never block a sale. */
  }
}
