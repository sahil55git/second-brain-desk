// GST Desk: the month's hand-over workbook for the CA (one sheet per GSTR-1 table, plus 3B, ITC, 2B, checks).
// Column names follow the GST offline tool's Excel template where one exists, so the CA can copy them across.
import type { ExportTable } from "./exporters";
import { portalDate, stateLabel, type CheckItem, type GDoc, type Gstr1, type Gstr3b, type Heads, type MatchRow, type Purchase } from "./gstDesk";

const money = { num: true, money: true, sum: true };

export function gstWorkbook(a: {
  gstin: string;
  businessName: string;
  period: string;
  docs: GDoc[];
  g1: Gstr1;
  g3: Gstr3b;
  purchases: Purchase[];
  match: MatchRow[] | null;
  checks: CheckItem[];
}): ExportTable[] {
  const t: ExportTable[] = [];
  const { g1, g3 } = a;
  t.push({
    title: "Summary",
    cols: [{ key: "k", label: "Item" }, { key: "v", label: "Value" }],
    rows: [
      { k: "Business", v: a.businessName },
      { k: "GSTIN", v: a.gstin },
      { k: "Tax period", v: a.period },
      { k: "Invoices issued (active)", v: g1.totals.invoices },
      { k: "Documents cancelled", v: g1.totals.cancelled },
      { k: "Taxable value (net of notes)", v: g1.totals.taxable },
      { k: "IGST", v: g1.totals.igst },
      { k: "CGST", v: g1.totals.cgst },
      { k: "SGST", v: g1.totals.sgst },
      { k: "Prepared by", v: "Second Brain Desk — GST Desk (informational; CA to review before filing)" },
    ],
  });
  t.push({
    title: "Checks",
    cols: [{ key: "level", label: "Level" }, { key: "text", label: "Check" }],
    rows: a.checks.map((c) => ({ level: c.level.toUpperCase(), text: c.text })),
  });
  t.push({
    title: "b2b",
    cols: [
      { key: "gstin", label: "GSTIN/UIN of Recipient" }, { key: "name", label: "Receiver Name" }, { key: "no", label: "Invoice Number" }, { key: "date", label: "Invoice date" },
      { key: "value", label: "Invoice Value", num: true, money: true }, { key: "pos", label: "Place Of Supply" }, { key: "rc", label: "Reverse Charge" }, { key: "type", label: "Invoice Type" },
      { key: "rate", label: "Rate", num: true }, { key: "taxable", label: "Taxable Value", ...money }, { key: "igst", label: "IGST", ...money }, { key: "cgst", label: "CGST", ...money }, { key: "sgst", label: "SGST", ...money }, { key: "cess", label: "Cess Amount", ...money },
    ],
    rows: g1.b2b.flatMap((r) => r.rates.map((x) => ({ gstin: r.gstin, name: r.partyName, no: r.docNo, date: portalDate(r.date), value: r.value, pos: stateLabel(r.pos), rc: r.reverseCharge ? "Y" : "N", type: "Regular B2B", rate: x.pct, taxable: x.taxable, igst: x.igst, cgst: x.cgst, sgst: x.sgst, cess: x.cess }))),
  });
  t.push({
    title: "b2cl",
    cols: [{ key: "no", label: "Invoice Number" }, { key: "date", label: "Invoice date" }, { key: "value", label: "Invoice Value", num: true, money: true }, { key: "pos", label: "Place Of Supply" }, { key: "rate", label: "Rate", num: true }, { key: "taxable", label: "Taxable Value", ...money }, { key: "igst", label: "IGST", ...money }, { key: "cess", label: "Cess Amount", ...money }],
    rows: g1.b2cl.flatMap((r) => r.rates.map((x) => ({ no: r.docNo, date: portalDate(r.date), value: r.value, pos: stateLabel(r.pos), rate: x.pct, taxable: x.taxable, igst: x.igst, cess: x.cess }))),
  });
  t.push({
    title: "b2cs",
    cols: [{ key: "type", label: "Type" }, { key: "pos", label: "Place Of Supply" }, { key: "rate", label: "Rate", num: true }, { key: "taxable", label: "Taxable Value", ...money }, { key: "igst", label: "IGST", ...money }, { key: "cgst", label: "CGST", ...money }, { key: "sgst", label: "SGST", ...money }, { key: "cess", label: "Cess Amount", ...money }],
    rows: g1.b2cs.map((r) => ({ type: r.type === "INTRA" ? "OE (Intra-State)" : "OE (Inter-State)", pos: stateLabel(r.pos), rate: r.pct, taxable: r.taxable, igst: r.igst, cgst: r.cgst, sgst: r.sgst, cess: r.cess })),
  });
  const noteCols = [
    { key: "gstin", label: "GSTIN/UIN of Recipient" }, { key: "name", label: "Receiver Name" }, { key: "no", label: "Note Number" }, { key: "date", label: "Note Date" }, { key: "type", label: "Note Type" },
    { key: "orig", label: "Original Invoice" }, { key: "origDate", label: "Original Date" }, { key: "pos", label: "Place Of Supply" }, { key: "value", label: "Note Value", num: true, money: true },
    { key: "rate", label: "Rate", num: true }, { key: "taxable", label: "Taxable Value", ...money }, { key: "igst", label: "IGST", ...money }, { key: "cgst", label: "CGST", ...money }, { key: "sgst", label: "SGST", ...money },
  ];
  const noteRows = (rows: Gstr1["cdnr"]) => rows.flatMap((r) => r.rates.map((x) => ({ gstin: r.gstin || "", name: r.partyName, no: r.noteNo, date: portalDate(r.date), type: r.noteType, orig: r.origDocNo, origDate: r.origDate ? portalDate(r.origDate) : "", pos: stateLabel(r.pos), value: r.value, rate: x.pct, taxable: x.taxable, igst: x.igst, cgst: x.cgst, sgst: x.sgst })));
  t.push({ title: "cdnr", cols: noteCols, rows: noteRows(g1.cdnr) });
  t.push({ title: "cdnur", cols: noteCols, rows: noteRows(g1.cdnur) });
  t.push({
    title: "exemp",
    cols: [{ key: "d", label: "Description" }, { key: "nil", label: "Nil Rated Supplies", ...money }, { key: "ex", label: "Exempted (other than nil rated/non GST supply)", ...money }, { key: "ng", label: "Non-GST supplies", ...money }],
    rows: g1.nil.map((r) => ({ d: { INTRB2B: "Inter-State supplies to registered persons", INTRAB2B: "Intra-State supplies to registered persons", INTRB2C: "Inter-State supplies to unregistered persons", INTRAB2C: "Intra-State supplies to unregistered persons" }[r.type], nil: r.nil, ex: r.exempt, ng: r.nonGst })),
  });
  const hsnCols = [
    { key: "hsn", label: "HSN" }, { key: "desc", label: "Description" }, { key: "uqc", label: "UQC" }, { key: "qty", label: "Total Quantity", num: true, sum: true }, { key: "total", label: "Total Value", ...money },
    { key: "rate", label: "Rate", num: true }, { key: "taxable", label: "Taxable Value", ...money }, { key: "igst", label: "Integrated Tax Amount", ...money }, { key: "cgst", label: "Central Tax Amount", ...money }, { key: "sgst", label: "State/UT Tax Amount", ...money }, { key: "cess", label: "Cess Amount", ...money },
  ];
  const hsnRows = (rows: Gstr1["hsnB2b"]) => rows.map((h) => ({ hsn: h.hsn, desc: h.desc, uqc: h.uqc, qty: h.qty, total: h.total, rate: h.pct, taxable: h.taxable, igst: h.igst, cgst: h.cgst, sgst: h.sgst, cess: h.cess }));
  t.push({ title: "hsn(b2b)", cols: hsnCols, rows: hsnRows(g1.hsnB2b) });
  t.push({ title: "hsn(b2c)", cols: hsnCols, rows: hsnRows(g1.hsnB2c) });
  t.push({
    title: "docs",
    cols: [{ key: "nature", label: "Nature of Document" }, { key: "from", label: "Sr. No. From" }, { key: "to", label: "Sr. No. To" }, { key: "total", label: "Total Number", num: true, sum: true }, { key: "cancel", label: "Cancelled", num: true, sum: true }, { key: "net", label: "Net Issued", num: true, sum: true }],
    rows: g1.docs.map((d) => ({ nature: d.natureLabel, from: d.from, to: d.to, total: d.total, cancel: d.cancelled, net: d.net })),
  });
  t.push({
    title: "Invoice register",
    cols: [
      { key: "no", label: "Number" }, { key: "type", label: "Type" }, { key: "date", label: "Date" }, { key: "status", label: "Status" }, { key: "party", label: "Party" }, { key: "gstin", label: "GSTIN" },
      { key: "pos", label: "Place of supply" }, { key: "orig", label: "Against invoice" }, { key: "taxable", label: "Taxable", ...money }, { key: "igst", label: "IGST", ...money }, { key: "cgst", label: "CGST", ...money }, { key: "sgst", label: "SGST", ...money }, { key: "total", label: "Total", ...money },
    ],
    rows: [...a.docs].sort((x, y) => x.series.localeCompare(y.series) || x.seq - y.seq).map((d) => {
      const live = d.status === "ACTIVE";
      const k = d.docType === "CN" ? -1 : 1;
      return { no: d.docNo, type: d.docType, date: portalDate(d.date), status: live ? "Active" : "CANCELLED", party: d.partyName || "", gstin: d.gstin || "", pos: stateLabel(d.posCode), orig: d.origDocNo || "", taxable: live ? k * d.taxable : 0, igst: live ? k * d.igst : 0, cgst: live ? k * d.cgst : 0, sgst: live ? k * d.sgst : 0, total: live ? k * d.total : 0 };
    }),
  });
  const h = (label: string, x: Heads) => ({ t: label, taxable: x.taxable, igst: x.igst, cgst: x.cgst, sgst: x.sgst, cess: x.cess });
  t.push({
    title: "GSTR-3B working",
    cols: [{ key: "t", label: "Table" }, { key: "taxable", label: "Taxable value", num: true, money: true }, { key: "igst", label: "IGST", num: true, money: true }, { key: "cgst", label: "CGST", num: true, money: true }, { key: "sgst", label: "SGST", num: true, money: true }, { key: "cess", label: "Cess", num: true, money: true }],
    rows: [
      h("3.1(a) Outward taxable supplies", g3.t31a),
      h("3.1(c) Nil rated and exempted", g3.t31c),
      h("3.1(d) Inward supplies (reverse charge)", g3.t31d),
      h("3.1(e) Non-GST outward", g3.t31e),
      ...g3.t32.map((x) => ({ t: `3.2 Inter-state to unregistered — ${stateLabel(x.pos)}`, taxable: x.taxable, igst: x.igst, cgst: 0, sgst: 0, cess: 0 })),
      h("4A(3) ITC — inward reverse charge", g3.t4a3),
      h("4A(5) ITC — all other (eligible, in 2B)", g3.t4a5),
      h("4B(1) ITC blocked u/s 17(5) — CA to place", g3.t4b1),
      h("Eligible but NOT in 2B — hold", g3.heldNot2b),
      h("No ITC decision yet", g3.unreviewed),
      { t: "5 Exempt / nil inward — inter-state", taxable: g3.t5.inter, igst: 0, cgst: 0, sgst: 0, cess: 0 },
      { t: "5 Exempt / nil inward — intra-state", taxable: g3.t5.intra, igst: 0, cgst: 0, sgst: 0, cess: 0 },
      h("Payable (liability − ITC per head; portal decides)", g3.payable),
      ...g3.notes.map((n) => ({ t: "Note: " + n, taxable: "", igst: "", cgst: "", sgst: "", cess: "" })),
    ],
  });
  t.push({
    title: "Purchases ITC",
    cols: [
      { key: "date", label: "Date" }, { key: "supplier", label: "Supplier" }, { key: "gstin", label: "Supplier GSTIN" }, { key: "no", label: "Bill no." }, { key: "itc", label: "ITC" }, { key: "rc", label: "Reverse charge" }, { key: "month", label: "ITC month" },
      { key: "taxable", label: "Taxable", ...money }, { key: "igst", label: "IGST", ...money }, { key: "cgst", label: "CGST", ...money }, { key: "sgst", label: "SGST", ...money }, { key: "total", label: "Total", ...money },
    ],
    rows: a.purchases.map((p) => ({ date: portalDate(p.date), supplier: p.supplier, gstin: p.supplierGstin || "", no: p.billNo, itc: p.itc, rc: p.reverseCharge ? "Y" : "N", month: p.itcPeriod || p.date.slice(0, 7), taxable: p.taxable, igst: p.igst, cgst: p.cgst, sgst: p.sgst, total: p.total })),
  });
  if (a.match) {
    t.push({
      title: "2B match",
      cols: [{ key: "status", label: "Status" }, { key: "supplier", label: "Supplier" }, { key: "gstin", label: "GSTIN" }, { key: "no", label: "Invoice" }, { key: "date", label: "Date" }, { key: "books", label: "Tax in books", num: true, money: true }, { key: "twob", label: "Tax in 2B", num: true, money: true }, { key: "diff", label: "Difference", num: true, money: true }],
      rows: a.match.map((m) => ({ status: { MATCHED: "Matched", AMOUNT_DIFF: "Amount differs", ONLY_BOOKS: "In books, not in 2B", ONLY_2B: "In 2B, not in books" }[m.status], supplier: m.supplier, gstin: m.gstin, no: m.invNo, date: m.date, books: m.booksTax ?? "", twob: m.twoBTax ?? "", diff: m.diff })),
    });
  }
  return t;
}
