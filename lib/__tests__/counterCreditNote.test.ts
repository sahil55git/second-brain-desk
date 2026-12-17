import { describe, expect, it } from "vitest";
import { creditNoteDoc } from "../counterGst";

describe("counter credit note slip", () => {
  it("titles, totals and points at the invoice", () => {
    const d = creditNoteDoc({ no: "CN/26-27/0001", against: "SC/26-27/0007", when: "16 Dec", igst: false, lines: [{ name: "Sunflower", hsn: "1512", pct: 5, amount: 210 }], reason: "Leaking tin", refundMode: "Cash back" });
    expect(d.title).toBe("CREDIT NOTE");
    expect(d.no).toBe("CN/26-27/0001");
    expect(d.totals?.find((t) => t.label === "CREDIT TOTAL")?.value).toContain("210");
    expect(d.totals?.some((t) => t.label === "CGST 2.5%")).toBe(true);
    expect(d.notes?.[0]).toBe("Against tax invoice SC/26-27/0007");
  });
});
