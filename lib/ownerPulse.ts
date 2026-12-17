import type { BizData } from "./bizReports";
import { businessDate, postedEntries } from "./register";
import { paise } from "./inr";
export function ownerPulse(d: BizData, today: string) {
  const date = new Date(today + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() - 1);
  const previous = businessDate(date);
  const entries = postedEntries(d.register);
  function daily(day: string) {
    const rows = entries.filter((e) => e.date === day);
    const total = (...kinds: string[]) =>
      rows.reduce(
        (n, e) => n + (kinds.includes(e.kind) ? paise(e.amountInr) : 0),
        0,
      );
    const gross = total("SALE", "FRESH_CRUSH"),
      returns = total("SALE_RETURN");
    return {
      day,
      postedRows: rows.length,
      gross: gross / 100,
      returns: returns / 100,
      net: (gross - returns) / 100,
      expenses: total("EXPENSE") / 100,
      collections: total("UDHAAR_IN") / 100,
      credit:
        rows.reduce(
          (n, e) =>
            n +
            (e.paymentMode === "CREDIT" &&
            ["SALE", "FRESH_CRUSH"].includes(e.kind)
              ? paise(e.amountInr)
              : 0),
          0,
        ) / 100,
    };
  }
  const current = daily(today),
    prior = daily(previous);
  return {
    current,
    prior,
    change:
      prior.postedRows && current.postedRows
        ? (paise(current.net) - paise(prior.net)) / 100
        : null,
  };
}
