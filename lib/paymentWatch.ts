import { groupBills, type SaleRow } from "./counterRecords";
import { isTracked, oilBlockedAmount } from "./counterTrack";
import { paise } from "./inr";

export function paymentWatch(entries: SaleRow[]) {
  const bills = groupBills(entries, () => "");
  return bills.flatMap((b) => {
    if (!isTracked(b.track)) return [];
    const due = paise(oilBlockedAmount(b.modes, b.track));
    return due > 0
      ? [
          {
            no: b.no,
            due,
            reason: b.track.payPending
              ? "Payment mode pending"
              : "Verify cash or UPI",
          },
        ]
      : [];
  });
}
