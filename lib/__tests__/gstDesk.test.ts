import { describe, expect, it } from "vitest";
import {
  buildGstr1, buildGstr3b, dayEndItems, exclusiveDoc, formatDocNo, fyOf, gstinOk, gstr1Json, inclusiveDoc, normInvNo,
  parse2b, periodDays, portalDate, reconcile2b, scaleLines, stateCodeOf, uncovered, uqcOf,
  type GDoc, type Purchase, type SaleRow,
} from "../gstDesk";

const doc = (o: Partial<GDoc>): GDoc => {
  const money = o.lines ? { lines: o.lines, taxable: o.taxable ?? 0, igst: o.igst ?? 0, cgst: o.cgst ?? 0, sgst: o.sgst ?? 0, cess: 0, total: o.total ?? 0 } : inclusiveDoc([{ desc: "Sunflower oil", hsn: "1512", unit: "kg", qty: 10, amount: 1050, pct: 5 }], !!o.interState);
  return { docType: "INV", series: "SC", seq: 1, docNo: "SC/26-27/0001", date: "2026-12-05", gstin: null, posCode: "29", interState: false, status: "ACTIVE", ...money, ...o } as GDoc;
};

describe("GSTIN and states", () => {
  it("accepts real GSTINs and rejects a wrong check digit", () => {
    expect(gstinOk("29AMHPL5461F1ZV")).toBe(true);
    expect(gstinOk("29ASBPP5250G1ZO")).toBe(true);
    expect(gstinOk("36AAFCS0362R1ZW")).toBe(true);
    expect(gstinOk("29AMHPL5461F1ZW")).toBe(false);
    expect(gstinOk("99AMHPL5461F1ZV")).toBe(false);
    expect(gstinOk("")).toBe(false);
  });
  it("reads state codes", () => {
    expect(stateCodeOf("Karnataka")).toBe("29");
    expect(stateCodeOf("29-Karnataka")).toBe("29");
    expect(stateCodeOf("telangana")).toBe("36");
    expect(stateCodeOf("Mars")).toBe("");
  });
});

describe("dates and numbers", () => {
  it("financial year turns on 1 April", () => {
    expect(fyOf("2026-12-16")).toBe("2026-27");
    expect(fyOf("2027-03-31")).toBe("2026-27");
    expect(fyOf("2027-04-01")).toBe("2027-28");
  });
  it("document numbers stay within 16 characters", () => {
    expect(formatDocNo("SC", "2026-27", 1)).toBe("SC/26-27/0001");
    expect(formatDocNo("MTRD", "2026-27", 99999)).toHaveLength(16);
    expect(() => formatDocNo("MTRDX", "2026-27", 1)).toThrow();
    expect(() => formatDocNo("MTRD", "2026-27", 100000)).toThrow();
  });
  it("period helpers", () => {
    expect(periodDays("2027-02")).toEqual({ from: "2027-02-01", to: "2027-02-28" });
    expect(portalDate("2026-12-05")).toBe("05-12-2026");
    expect(uqcOf("kg")).toBe("KGS");
    expect(uqcOf("ltr")).toBe("LTR");
    expect(uqcOf("bags")).toBe("BAG");
  });
});

describe("tax splits", () => {
  it("inclusive: taxable + tax equals the bill to the paisa", () => {
    const m = inclusiveDoc([{ desc: "a", hsn: "1512", amount: 1000, pct: 5 }, { desc: "b", hsn: "2306", amount: 333.33, pct: 5 }], false);
    expect(m.total).toBe(1333.33);
    expect(m.cgst + m.sgst + m.taxable).toBeCloseTo(1333.33, 2);
    expect(m.lines[0].taxable).toBe(952.38);
    expect(m.lines[0].cgst + m.lines[0].sgst).toBeCloseTo(47.62, 2);
  });
  it("exclusive: inter-state is IGST only", () => {
    const m = exclusiveDoc([{ desc: "oil", hsn: "1512", unit: "kg", qty: 100, rate: 150, discPct: 2, pct: 5 }], true);
    expect(m.taxable).toBe(14700);
    expect(m.igst).toBe(735);
    expect(m.cgst).toBe(0);
    expect(m.total).toBe(15435);
  });
  it("scales lines for a part credit note", () => {
    const m = scaleLines(inclusiveDoc([{ desc: "a", hsn: "1512", qty: 10, amount: 1050, pct: 5 }], false).lines, 0.5);
    expect(m.taxable).toBe(500);
    expect(m.lines[0].qty).toBe(5);
  });
});

describe("GSTR-1", () => {
  it("places B2B, B2C large, B2C small, notes and documents issued", () => {
    const big = exclusiveDoc([{ desc: "oil", hsn: "1512", unit: "kg", qty: 1000, rate: 150, pct: 5 }], true);
    const docs: GDoc[] = [
      doc({ seq: 1, docNo: "SC/26-27/0001" }),
      doc({ seq: 2, docNo: "SC/26-27/0002", status: "CANCELLED" }),
      doc({ seq: 3, docNo: "SC/26-27/0003", gstin: "29ASBPP5250G1ZO", partyName: "Shivaaya" }),
      doc({ series: "MT", seq: 1, docNo: "MT/26-27/0001", interState: true, posCode: "36", ...big }),
      doc({ docType: "CN", series: "CN", seq: 1, docNo: "CN/26-27/0001", origDocNo: "SC/26-27/0001", origDate: "2026-12-05", ...inclusiveDoc([{ desc: "Sunflower oil", hsn: "1512", unit: "kg", qty: 1, amount: 105, pct: 5 }], false) }),
      doc({ date: "2026-11-30", seq: 9, docNo: "SC/26-27/0009" }), // other month
    ];
    const g = buildGstr1(docs, "2026-12");
    expect(g.b2b).toHaveLength(1);
    expect(g.b2cl).toHaveLength(1);
    expect(g.b2cl[0].pos).toBe("36");
    expect(g.b2cs).toEqual([{ type: "INTRA", pos: "29", pct: 5, taxable: 900, igst: 0, cgst: 22.5, sgst: 22.5, cess: 0 }]);
    expect(g.cdnr).toHaveLength(0);
    const sc = g.docs.find((d) => d.series === "SC");
    expect(sc).toMatchObject({ nature: 1, from: "SC/26-27/0001", to: "SC/26-27/0003", total: 3, cancelled: 1, net: 2 });
    expect(g.docs.find((d) => d.series === "CN")?.nature).toBe(5);
    expect(g.hsnB2c[0]).toMatchObject({ hsn: "1512", uqc: "KGS", qty: 9 + 1000 });
    expect(g.hsnB2b[0].qty).toBe(10);
    expect(g.totals.invoices).toBe(3);
    const j = gstr1Json(g, "29AMHPL5461F1ZV", "29");
    expect(j.fp).toBe("122026");
    expect(j.b2b?.[0].inv[0].itms[0].itm_det).toMatchObject({ rt: 5, camt: 25, samt: 25 });
    expect(j.doc_issue?.doc_det.length).toBe(2);
  });
  it("warns about a bad GSTIN and missing HSN", () => {
    const g = buildGstr1([doc({ gstin: "29AMHPL5461F1ZW", lines: [{ desc: "x", hsn: "", uqc: "KGS", qty: 1, pct: 5, taxable: 100, igst: 0, cgst: 2.5, sgst: 2.5, cess: 0 }], taxable: 100, cgst: 2.5, sgst: 2.5, total: 105 })], "2026-12");
    expect(g.warnings.some((w) => /GSTIN/.test(w))).toBe(true);
    expect(g.warnings.some((w) => /HSN/.test(w))).toBe(true);
  });
});

describe("purchases, 2B and 3B", () => {
  const p = (o: Partial<Purchase>): Purchase => ({ id: "p1", billNo: "5251", date: "2026-12-03", supplier: "Agro", supplierGstin: "36AAFCS0362R1ZW", interState: true, taxable: 1000, igst: 50, cgst: 0, sgst: 0, cess: 0, total: 1050, itc: "ELIGIBLE", reverseCharge: false, ...o });
  it("parses 2B JSON and matches by GSTIN + invoice number", () => {
    const raw = { data: { rtnprd: "122026", docdata: { b2b: [{ ctin: "36AAFCS0362R1ZW", trdnm: "Agro", inv: [{ inum: "5251", dt: "03-12-2026", val: 1050, items: [{ txval: 1000, igst: 50 }] }, { inum: "77", dt: "04-12-2026", val: 210, items: [{ txval: 200, igst: 10 }] }] }] } } };
    const two = parse2b(raw);
    expect(two.period).toBe("2026-12");
    expect(two.rows).toHaveLength(2);
    const m = reconcile2b([p({}), p({ id: "p2", billNo: "99" })], two.rows);
    expect(m.map((r) => r.status).sort()).toEqual(["MATCHED", "ONLY_2B", "ONLY_BOOKS"]);
    expect(normInvNo("INV/0042 ")).toBe("INV0042");
    expect(parse2b("nope").error).toBeTruthy();
  });
  it("3B: outward tax, ITC only for 2B-matched bills, reverse charge kept apart", () => {
    const g = buildGstr1([doc({})], "2026-12");
    const r = buildGstr3b(g, [p({}), p({ id: "p2", igst: 20, itc: "ELIGIBLE" }), p({ id: "p3", reverseCharge: true, igst: 5 }), p({ id: "p4", itc: "UNREVIEWED", igst: 7 })], "2026-12", new Set(["p1"]));
    expect(r.t31a.taxable).toBe(1000);
    expect(r.t31a.cgst).toBe(25);
    expect(r.t4a5.igst).toBe(50);
    expect(r.heldNot2b.igst).toBe(20);
    expect(r.t31d.igst).toBe(5);
    expect(r.t4a3.igst).toBe(5);
    expect(r.unreviewed.igst).toBe(7);
    expect(r.payable.cgst).toBe(25);
  });
});

describe("day-end", () => {
  const row = (o: Partial<SaleRow>): SaleRow => ({ id: "r1", date: "2026-12-05", kind: "SALE", item: "sunflower", label: "Sunflower oil", qty: 2, unit: "kg", amount: 300, group: "g1", billNo: 5, gstDocNo: null, partyName: null, markedGst: false, ...o });
  it("only covers sales without a GST document, nets returns", () => {
    const rows = [row({}), row({ id: "r2", group: "g2", billNo: 6 }), row({ id: "r3", group: "g3", billNo: 7, kind: "SALE_RETURN", amount: 100, qty: 1 }), row({ id: "r4", group: "g4", billNo: 8, gstDocNo: "MT/26-27/0001" })];
    const left = uncovered(rows, new Set([6]), new Set(), new Set());
    expect(left.map((r) => r.id)).toEqual(["r1", "r3"]);
    const d = dayEndItems(left, () => ({ hsn: "1512", pct: 5 }));
    expect(d.items).toHaveLength(1);
    expect(d.items[0]).toMatchObject({ amount: 200, qty: 1 });
    const neg = dayEndItems([row({ kind: "SALE_RETURN" })], () => ({ hsn: "1512", pct: 5 }));
    expect(neg.items).toHaveLength(0);
    expect(neg.negative).toHaveLength(1);
  });
});

import { gstWorkbook } from "../gstExport";
describe("hand-over workbook", () => {
  it("has the GSTR-1 sheets, 3B and ITC", () => {
    const docs = [doc({}), doc({ seq: 2, docNo: "SC/26-27/0002", status: "CANCELLED" })];
    const g1 = buildGstr1(docs, "2026-12");
    const g3 = buildGstr3b(g1, [], "2026-12", null);
    const t = gstWorkbook({ gstin: "29AMHPL5461F1ZV", businessName: "Mahadev Traders", period: "2026-12", docs, g1, g3, purchases: [], match: null, checks: [] });
    const names = t.map((x) => x.title);
    for (const n of ["b2b", "b2cl", "b2cs", "cdnr", "cdnur", "exemp", "hsn(b2b)", "hsn(b2c)", "docs", "GSTR-3B working", "Purchases ITC"]) expect(names).toContain(n);
    expect(t.find((x) => x.title === "docs")?.rows[0]).toMatchObject({ total: 2, cancel: 1, net: 1 });
    expect(t.find((x) => x.title === "Invoice register")?.rows[1]).toMatchObject({ status: "CANCELLED", total: 0 });
  });
});

import { rupeesInWords } from "../amountWords";
describe("amount in words", () => {
  it("uses lakh and crore", () => {
    expect(rupeesInWords(296258)).toBe("Two Lakh Ninety Six Thousand Two Hundred Fifty Eight Rupees Only");
    expect(rupeesInWords(10000000.5)).toBe("One Crore Rupees and Fifty Paise Only");
    expect(rupeesInWords(0)).toBe("Zero Rupees Only");
  });
});

import { daySummary } from "../gstDesk";
describe("day summary", () => {
  it("adds up one day, nets credit notes, keeps cancelled out of money", () => {
    const docs: GDoc[] = [
      doc({ seq: 1, docNo: "SC/26-27/0001" }),
      doc({ seq: 2, docNo: "SC/26-27/0002", status: "CANCELLED" }),
      doc({ seq: 3, docNo: "SC/26-27/0003", gstin: "29ASBPP5250G1ZO" }),
      doc({ docType: "CN", series: "CN", seq: 1, docNo: "CN/26-27/0001", ...inclusiveDoc([{ desc: "Sunflower oil", hsn: "1512", unit: "kg", qty: 1, amount: 105, pct: 5 }], false) }),
      doc({ date: "2026-12-06", seq: 4, docNo: "SC/26-27/0004" }),
    ];
    const s = daySummary(docs, "2026-12-05", 250);
    expect(s.series.find((x) => x.series === "SC")).toMatchObject({ from: "SC/26-27/0001", to: "SC/26-27/0003", count: 3, cancelled: 1, net: 2, total: 2100 });
    expect(s.totals).toMatchObject({ invoices: 2, notes: 1, cancelled: 1, taxable: 1900, total: 1995 });
    expect(s.byRate.find((r) => r.kind === "B2C")?.taxable).toBe(900);
    expect(s.byHsn[0]).toMatchObject({ hsn: "1512", qty: 19 });
    expect(s.uninvoiced).toBe(250);
  });
});
