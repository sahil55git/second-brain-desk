// GST Desk — pure rules engine (tested in lib/__tests__/gstDesk.test.ts).
//
// Everything the GST Desk computes lives here: GSTIN checks, financial year and tax period, document
// numbers, tax splits, the GSTR-1 tables, a GSTR-3B working, GSTR-2B matching and the checks that run
// before a month is handed to the CA. Routes only load rows and call these functions.
//
// Rules used (checked 16 Dec 2026 on the CBIC Rule 46 page and the GST portal help pages):
//  - Invoice serial: consecutive, at most 16 characters, letters / digits / "-" / "/", one or more
//    series, unique for the financial year (Rule 46(b)).
//  - GSTR-1 Table 7 (B2C others) is consolidated by place of supply and rate. B2C large (Table 5) is an
//    inter-state invoice to an unregistered buyer above Rs 1,00,000 (Rs 2.5 lakh up to July 2024).
//  - Table 12 HSN summary is split B2B / B2C; Table 13 documents issued is mandatory (series, from, to,
//    total, cancelled) — both from the May 2025 return period.
// NOT settled (ask the CA, see docs/GST-DESK.md): the Rs 200 limit on a day-end consolidated invoice,
// rates/HSN per item, e-invoice / e-way bill applicability, job-work invoicing.
// This is informational, not professional tax advice.

export const r2 = (n: number): number => (Number.isFinite(n) ? Math.round((n + Number.EPSILON) * 100) / 100 : 0);

// ---------------------------------------------------------------------------- states / GSTIN

/** GST state codes (first two digits of a GSTIN; also the place-of-supply code). */
export const STATE_CODES: Record<string, string> = {
  "01": "Jammu and Kashmir", "02": "Himachal Pradesh", "03": "Punjab", "04": "Chandigarh", "05": "Uttarakhand",
  "06": "Haryana", "07": "Delhi", "08": "Rajasthan", "09": "Uttar Pradesh", "10": "Bihar", "11": "Sikkim",
  "12": "Arunachal Pradesh", "13": "Nagaland", "14": "Manipur", "15": "Mizoram", "16": "Tripura", "17": "Meghalaya",
  "18": "Assam", "19": "West Bengal", "20": "Jharkhand", "21": "Odisha", "22": "Chhattisgarh", "23": "Madhya Pradesh",
  "24": "Gujarat", "26": "Dadra and Nagar Haveli and Daman and Diu", "27": "Maharashtra", "29": "Karnataka", "30": "Goa",
  "31": "Lakshadweep", "32": "Kerala", "33": "Tamil Nadu", "34": "Puducherry", "35": "Andaman and Nicobar Islands",
  "36": "Telangana", "37": "Andhra Pradesh", "38": "Ladakh", "97": "Other Territory",
};

export const stateLabel = (code: string): string => (STATE_CODES[code] ? `${code}-${STATE_CODES[code]}` : code);

/** State code from a free-text state ("Karnataka", "29", "29-Karnataka"); "" when unknown. */
export function stateCodeOf(s: string | null | undefined): string {
  const t = (s || "").trim().toLowerCase();
  if (!t) return "";
  const m = /^(\d{2})\b/.exec(t);
  if (m && STATE_CODES[m[1]]) return m[1];
  for (const [c, n] of Object.entries(STATE_CODES)) if (n.toLowerCase() === t) return c;
  return "";
}

const GSTIN_RE = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const B36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";

/** GSTIN check digit (15th character), standard mod-36 scheme. */
export function gstinCheckChar(first14: string): string {
  let sum = 0;
  for (let i = 0; i < 14; i++) {
    const v = B36.indexOf(first14[i]) * (i % 2 === 0 ? 1 : 2);
    sum += Math.floor(v / 36) + (v % 36);
  }
  return B36[(36 - (sum % 36)) % 36];
}

/** Format, known state code and check digit. */
export function gstinOk(g: string | null | undefined): boolean {
  const t = (g || "").trim().toUpperCase();
  if (!GSTIN_RE.test(t) || !STATE_CODES[t.slice(0, 2)]) return false;
  return gstinCheckChar(t.slice(0, 14)) === t[14];
}

export const cleanGstin = (g: string | null | undefined): string | null => {
  const t = (g || "").replace(/\s+/g, "").toUpperCase();
  return t ? t : null;
};

// ---------------------------------------------------------------------------- dates

/** Financial year of a business date: "2026-12-16" → "2026-27". */
export function fyOf(date: string): string {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  const start = m >= 4 ? y : y - 1;
  return `${start}-${String((start + 1) % 100).padStart(2, "0")}`;
}
export const fyShort = (fy: string): string => fy.slice(2); // "26-27"
export const periodOf = (date: string): string => date.slice(0, 7);
export const validPeriod = (p: unknown): p is string => typeof p === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(p);
export function periodDays(period: string): { from: string; to: string } {
  const [y, m] = period.split("-").map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${period}-01`, to: `${period}-${String(last).padStart(2, "0")}` };
}
/** Portal return period "MMYYYY". */
export const portalPeriod = (period: string): string => period.slice(5, 7) + period.slice(0, 4);
/** Portal date "dd-mm-yyyy". */
export const portalDate = (d: string): string => `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;

/** Due dates for a monthly filer (shown as a reminder; the portal and CA have the final word). */
export function dueDates(period: string, frequency: "MONTHLY" | "QRMP" = "MONTHLY"): { gstr1: string; gstr3b: string } {
  const [y, m] = period.split("-").map(Number);
  const ny = m === 12 ? y + 1 : y;
  const nm = m === 12 ? 1 : m + 1;
  const next = `${ny}-${String(nm).padStart(2, "0")}`;
  if (frequency === "QRMP") return { gstr1: `${next}-13 (quarter-end months only; IFF optional)`, gstr3b: `${next}-22/24 (quarter-end months only; PMT-06 by the 25th otherwise)` };
  return { gstr1: `${next}-11`, gstr3b: `${next}-20` };
}

// ---------------------------------------------------------------------------- numbering

export const SERIES_KEYS = ["SC", "MT", "DC", "CN", "DN"] as const;
export type SeriesKey = (typeof SERIES_KEYS)[number];
export const SERIES_INFO: Record<SeriesKey, { label: string; docType: DocType }> = {
  SC: { label: "Weigh & Bill counter tax invoices", docType: "INV" },
  MT: { label: "Desk tax invoices (B2B / wholesale, A4)", docType: "INV" },
  DC: { label: "Day-end consolidated invoices (B2C, ask CA)", docType: "INV" },
  CN: { label: "Credit notes (returns, rate cuts)", docType: "CN" },
  DN: { label: "Debit notes (extra charge)", docType: "DN" },
};

export const validPrefix = (p: unknown): p is string => typeof p === "string" && /^[A-Z0-9]{1,4}$/.test(p);

/** "SC/26-27/0001" — never more than 16 characters (prefix ≤ 4, seq up to 99999). */
export function formatDocNo(prefix: string, fy: string, seq: number): string {
  const no = `${prefix}/${fyShort(fy)}/${String(seq).padStart(4, "0")}`;
  if (!validPrefix(prefix) || !Number.isInteger(seq) || seq < 1 || no.length > 16) throw new Error("Invoice number would break the 16-character rule");
  return no;
}

// ---------------------------------------------------------------------------- units

/** Unit → GST UQC (unit quantity code) for the HSN summary. */
export function uqcOf(unit: string | null | undefined): string {
  const u = (unit || "").trim().toLowerCase();
  if (["kg", "kgs", "kilogram"].includes(u)) return "KGS";
  if (["ltr", "l", "litre", "liter", "ltrs"].includes(u)) return "LTR";
  if (["pcs", "nos", "no", "pc", "tin", "can"].includes(u)) return "NOS";
  if (["bag", "bags"].includes(u)) return "BAG";
  if (["box", "boxes"].includes(u)) return "BOX";
  if (["qtl", "quintal"].includes(u)) return "QTL";
  if (["ton", "tonne", "mt"].includes(u)) return "MTS";
  return "OTH";
}

// ---------------------------------------------------------------------------- documents

export type DocType = "INV" | "CN" | "DN";
export type SupplyKind = "TAX" | "NIL" | "EXEMPT" | "NONGST";

export interface DocLine {
  desc: string;
  hsn: string;
  uqc: string;
  qty: number;
  pct: number;
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  /** counter item key, when known */
  item?: string;
}

export interface GDoc {
  docType: DocType;
  series: string;
  seq: number;
  docNo: string;
  date: string;
  gstin: string | null;
  partyName?: string | null;
  posCode: string;
  interState: boolean;
  reverseCharge?: boolean;
  supplyKind?: SupplyKind;
  lines: DocLine[];
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  total: number;
  status: "ACTIVE" | "CANCELLED";
  origDocNo?: string | null;
  origDate?: string | null;
  /** original invoice total and buyer type, to place an unregistered credit note (B2CL vs B2CS) */
  origTotal?: number | null;
  source?: string;
}

function taxFor(taxable: number, pct: number, inter: boolean) {
  const tax = r2((taxable * pct) / 100);
  if (inter) return { igst: tax, cgst: 0, sgst: 0 };
  const half = r2(Math.round(tax * 100 / 2) / 100);
  return { igst: 0, cgst: r2(tax - half), sgst: half };
}

export interface InclusiveIn { desc: string; hsn: string; unit?: string | null; qty?: number | null; amount: number; pct: number; item?: string }
export interface ExclusiveIn { desc: string; hsn: string; unit?: string | null; qty: number; rate: number; discPct?: number; pct: number; item?: string }

export interface DocMoney { lines: DocLine[]; taxable: number; igst: number; cgst: number; sgst: number; cess: number; total: number }

function sumUp(lines: DocLine[]): DocMoney {
  const taxable = r2(lines.reduce((a, l) => a + l.taxable, 0));
  const igst = r2(lines.reduce((a, l) => a + l.igst, 0));
  const cgst = r2(lines.reduce((a, l) => a + l.cgst, 0));
  const sgst = r2(lines.reduce((a, l) => a + l.sgst, 0));
  const cess = r2(lines.reduce((a, l) => a + l.cess, 0));
  return { lines, taxable, igst, cgst, sgst, cess, total: r2(taxable + igst + cgst + sgst + cess) };
}

/** Prices that already include GST (the counter): tax = amount × rate ÷ (100 + rate). Total equals the bill to the paisa. */
export function inclusiveDoc(items: InclusiveIn[], inter: boolean): DocMoney {
  const lines = items.map((it) => {
    const pct = Math.max(0, Number(it.pct) || 0);
    const amount = r2(Number(it.amount) || 0);
    const tax = r2((amount * pct) / (100 + pct));
    const taxable = r2(amount - tax);
    let parts: { igst: number; cgst: number; sgst: number };
    if (inter) parts = { igst: tax, cgst: 0, sgst: 0 };
    else {
      const sgst = r2(Math.floor(tax * 100 / 2) / 100);
      parts = { igst: 0, cgst: r2(tax - sgst), sgst };
    }
    return { desc: it.desc, hsn: (it.hsn || "").trim(), uqc: uqcOf(it.unit), qty: r2(Number(it.qty) || 0), pct, taxable, ...parts, cess: 0, ...(it.item ? { item: it.item } : {}) };
  });
  return sumUp(lines);
}

/** Pre-tax rates (B2B desk invoice, purchase bills): taxable = qty × rate − discount, tax on top. */
export function exclusiveDoc(items: ExclusiveIn[], inter: boolean): DocMoney {
  const lines = items.map((it) => {
    const pct = Math.max(0, Number(it.pct) || 0);
    const disc = Math.min(100, Math.max(0, Number(it.discPct) || 0));
    const taxable = r2((Number(it.qty) || 0) * (Number(it.rate) || 0) * (1 - disc / 100));
    return { desc: it.desc, hsn: (it.hsn || "").trim(), uqc: uqcOf(it.unit), qty: r2(Number(it.qty) || 0), pct, taxable, ...taxFor(taxable, pct, inter), cess: 0, ...(it.item ? { item: it.item } : {}) };
  });
  return sumUp(lines);
}

/** A credit / debit note for part of an invoice: the original lines scaled by the share returned. */
export function scaleLines(lines: DocLine[], share: number): DocMoney {
  const f = Math.min(1, Math.max(0, share));
  return sumUp(lines.map((l) => ({ ...l, qty: r2(l.qty * f), taxable: r2(l.taxable * f), igst: r2(l.igst * f), cgst: r2(l.cgst * f), sgst: r2(l.sgst * f), cess: r2(l.cess * f) })));
}

// ---------------------------------------------------------------------------- GSTR-1

export interface RateRow { pct: number; taxable: number; igst: number; cgst: number; sgst: number; cess: number }
const zero = (pct: number): RateRow => ({ pct, taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0 });
function addRow(m: Map<string, RateRow>, key: string, pct: number, l: Pick<RateRow, "taxable" | "igst" | "cgst" | "sgst" | "cess">, sign: number) {
  const c = m.get(key) || zero(pct);
  c.taxable = r2(c.taxable + sign * l.taxable);
  c.igst = r2(c.igst + sign * l.igst);
  c.cgst = r2(c.cgst + sign * l.cgst);
  c.sgst = r2(c.sgst + sign * l.sgst);
  c.cess = r2(c.cess + sign * l.cess);
  m.set(key, c);
}
function byRate(lines: DocLine[]): RateRow[] {
  const m = new Map<string, RateRow>();
  for (const l of lines) addRow(m, String(l.pct), l.pct, l, 1);
  return Array.from(m.values()).sort((a, b) => a.pct - b.pct);
}

export interface B2bRow { gstin: string; partyName: string; docNo: string; date: string; value: number; pos: string; reverseCharge: boolean; rates: RateRow[] }
export interface B2clRow { docNo: string; date: string; value: number; pos: string; rates: RateRow[] }
export interface B2csRow { type: "INTRA" | "INTER"; pos: string; pct: number; taxable: number; igst: number; cgst: number; sgst: number; cess: number }
export interface NoteRow { gstin: string | null; partyName: string; noteType: "C" | "D"; noteNo: string; date: string; value: number; pos: string; origDocNo: string; origDate: string; rates: RateRow[]; b2clType?: "B2CL" }
export interface NilRow { type: "INTRB2B" | "INTRAB2B" | "INTRB2C" | "INTRAB2C"; nil: number; exempt: number; nonGst: number }
export interface HsnRow { hsn: string; desc: string; uqc: string; qty: number; pct: number; taxable: number; igst: number; cgst: number; sgst: number; cess: number; total: number }
export interface DocIssueRow { nature: number; natureLabel: string; series: string; from: string; to: string; total: number; cancelled: number; net: number }

export interface Gstr1 {
  period: string;
  b2b: B2bRow[];
  b2cl: B2clRow[];
  b2cs: B2csRow[];
  cdnr: NoteRow[];
  cdnur: NoteRow[];
  nil: NilRow[];
  hsnB2b: HsnRow[];
  hsnB2c: HsnRow[];
  docs: DocIssueRow[];
  totals: { taxable: number; igst: number; cgst: number; sgst: number; cess: number; invoices: number; cancelled: number };
  warnings: string[];
}

export const NATURE: Record<DocType, { n: number; label: string }> = {
  INV: { n: 1, label: "Invoices for outward supply" },
  DN: { n: 4, label: "Debit Note" },
  CN: { n: 5, label: "Credit Note" },
};

/** Inter-state B2C invoices above this go to B2C large (portal help page: Rs 1 lakh from Aug 2024). */
export const B2CL_LIMIT = 100000;

export function buildGstr1(all: GDoc[], period: string, b2clLimit = B2CL_LIMIT): Gstr1 {
  const docs = all.filter((d) => d.date.slice(0, 7) === period);
  const live = docs.filter((d) => d.status === "ACTIVE");
  const warnings: string[] = [];
  const b2b: B2bRow[] = [];
  const b2cl: B2clRow[] = [];
  const b2csMap = new Map<string, B2csRow>();
  const cdnr: NoteRow[] = [];
  const cdnur: NoteRow[] = [];
  const nilMap = new Map<string, NilRow>();
  const hsnB2b = new Map<string, HsnRow>();
  const hsnB2c = new Map<string, HsnRow>();

  const addB2cs = (inter: boolean, pos: string, l: DocLine, sign: number) => {
    const key = `${inter ? "INTER" : "INTRA"}|${pos}|${l.pct}`;
    const c = b2csMap.get(key) || { type: inter ? "INTER" : "INTRA", pos, pct: l.pct, taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0 };
    c.taxable = r2(c.taxable + sign * l.taxable);
    c.igst = r2(c.igst + sign * l.igst);
    c.cgst = r2(c.cgst + sign * l.cgst);
    c.sgst = r2(c.sgst + sign * l.sgst);
    c.cess = r2(c.cess + sign * l.cess);
    b2csMap.set(key, c);
  };
  const addHsn = (m: Map<string, HsnRow>, l: DocLine, sign: number) => {
    const key = `${l.hsn}|${l.pct}|${l.uqc}`;
    const c = m.get(key) || { hsn: l.hsn, desc: l.desc, uqc: l.uqc, qty: 0, pct: l.pct, taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0, total: 0 };
    c.qty = r2(c.qty + sign * l.qty);
    c.taxable = r2(c.taxable + sign * l.taxable);
    c.igst = r2(c.igst + sign * l.igst);
    c.cgst = r2(c.cgst + sign * l.cgst);
    c.sgst = r2(c.sgst + sign * l.sgst);
    c.cess = r2(c.cess + sign * l.cess);
    c.total = r2(c.taxable + c.igst + c.cgst + c.sgst + c.cess);
    m.set(key, c);
  };

  for (const d of live) {
    const registered = !!d.gstin;
    const kind = d.supplyKind || "TAX";
    if (registered && !gstinOk(d.gstin)) warnings.push(`${d.docNo}: buyer GSTIN ${d.gstin} fails the GSTIN check — the portal will reject it.`);
    for (const l of d.lines) if (kind === "TAX" && !/^\d{4,8}$/.test(l.hsn)) warnings.push(`${d.docNo}: line "${l.desc}" has no valid HSN code.`);

    if (kind !== "TAX") {
      const type = (d.interState ? "INTR" : "INTRA") + (registered ? "B2B" : "B2C") as NilRow["type"];
      const c = nilMap.get(type) || { type, nil: 0, exempt: 0, nonGst: 0 };
      const sign = d.docType === "CN" ? -1 : 1;
      if (kind === "NIL") c.nil = r2(c.nil + sign * d.taxable);
      if (kind === "EXEMPT") c.exempt = r2(c.exempt + sign * d.taxable);
      if (kind === "NONGST") c.nonGst = r2(c.nonGst + sign * d.taxable);
      nilMap.set(type, c);
      continue;
    }

    if (d.docType === "INV") {
      if (registered) b2b.push({ gstin: d.gstin as string, partyName: d.partyName || "", docNo: d.docNo, date: d.date, value: d.total, pos: d.posCode, reverseCharge: !!d.reverseCharge, rates: byRate(d.lines) });
      else if (d.interState && d.total > b2clLimit) b2cl.push({ docNo: d.docNo, date: d.date, value: d.total, pos: d.posCode, rates: byRate(d.lines) });
      else for (const l of d.lines) addB2cs(d.interState, d.posCode, l, 1);
      for (const l of d.lines) addHsn(registered ? hsnB2b : hsnB2c, l, 1);
      continue;
    }
    // credit / debit notes
    const sign = d.docType === "CN" ? -1 : 1;
    const note: NoteRow = { gstin: d.gstin, partyName: d.partyName || "", noteType: d.docType === "CN" ? "C" : "D", noteNo: d.docNo, date: d.date, value: d.total, pos: d.posCode, origDocNo: d.origDocNo || "", origDate: d.origDate || "", rates: byRate(d.lines) };
    if (registered) cdnr.push(note);
    else if (d.interState && (d.origTotal || 0) > b2clLimit) cdnur.push({ ...note, b2clType: "B2CL" });
    else for (const l of d.lines) addB2cs(d.interState, d.posCode, l, sign); // small B2C notes are netted in Table 7
    for (const l of d.lines) addHsn(registered ? hsnB2b : hsnB2c, l, sign);
    if (!d.origDocNo) warnings.push(`${d.docNo}: note has no original invoice number.`);
  }

  // Table 13: per document type and series, from / to / total / cancelled.
  const groups = new Map<string, GDoc[]>();
  for (const d of docs) {
    const k = `${d.docType}|${d.series}`;
    groups.set(k, [...(groups.get(k) || []), d]);
  }
  const docRows: DocIssueRow[] = [];
  for (const [k, g] of Array.from(groups.entries())) {
    const t = k.split("|")[0] as DocType;
    g.sort((a, b) => a.seq - b.seq);
    const cancelled = g.filter((d) => d.status === "CANCELLED").length;
    docRows.push({ nature: NATURE[t].n, natureLabel: NATURE[t].label, series: g[0].series, from: g[0].docNo, to: g[g.length - 1].docNo, total: g.length, cancelled, net: g.length - cancelled });
    for (let i = 1; i < g.length; i++) {
      if (g[i].seq !== g[i - 1].seq + 1 && g[i].docNo.slice(0, -4) === g[i - 1].docNo.slice(0, -4)) warnings.push(`Series ${g[0].series}: numbers ${g[i - 1].docNo} → ${g[i].docNo} are not consecutive inside this month.`);
    }
  }
  docRows.sort((a, b) => a.nature - b.nature || a.series.localeCompare(b.series));

  const signOf = (d: GDoc) => (d.docType === "CN" ? -1 : 1);
  const taxLive = live.filter((d) => (d.supplyKind || "TAX") === "TAX");
  const tot = (f: (d: GDoc) => number) => r2(taxLive.reduce((a, d) => a + signOf(d) * f(d), 0));
  const b2cs = Array.from(b2csMap.values()).sort((a, b) => a.type.localeCompare(b.type) || a.pos.localeCompare(b.pos) || a.pct - b.pct);
  for (const r of b2cs) if (r.taxable < 0) warnings.push(`B2C ${r.type} ${r.pos} @${r.pct}%: credit notes exceed sales (negative ₹${r.taxable}). The portal does not accept negative Table 7 rows — ask the CA (amend the earlier month).`);

  return {
    period,
    b2b, b2cl, b2cs, cdnr, cdnur,
    nil: Array.from(nilMap.values()),
    hsnB2b: Array.from(hsnB2b.values()).sort((a, b) => a.hsn.localeCompare(b.hsn) || a.pct - b.pct),
    hsnB2c: Array.from(hsnB2c.values()).sort((a, b) => a.hsn.localeCompare(b.hsn) || a.pct - b.pct),
    docs: docRows,
    totals: { taxable: tot((d) => d.taxable), igst: tot((d) => d.igst), cgst: tot((d) => d.cgst), sgst: tot((d) => d.sgst), cess: tot((d) => d.cess), invoices: live.filter((d) => d.docType === "INV").length, cancelled: docs.filter((d) => d.status === "CANCELLED").length },
    warnings: Array.from(new Set(warnings)),
  };
}

// ---------------------------------------------------------------------------- GSTR-1 JSON (offline-tool style; draft)

const itms = (rates: RateRow[], inter: boolean) =>
  rates.map((r, i) => ({ num: i + 1, itm_det: { rt: r.pct, txval: r.taxable, ...(inter ? { iamt: r.igst } : { camt: r.cgst, samt: r.sgst }), csamt: r.cess } }));

/** GSTR-1 JSON in the shape the GST offline tool uses. DRAFT: import it into the offline tool and check before upload. */
export function gstr1Json(g: Gstr1, gstin: string, homeCode: string) {
  const b2bBy = new Map<string, B2bRow[]>();
  for (const r of g.b2b) b2bBy.set(r.gstin, [...(b2bBy.get(r.gstin) || []), r]);
  const cdnrBy = new Map<string, NoteRow[]>();
  for (const r of g.cdnr) cdnrBy.set(r.gstin as string, [...(cdnrBy.get(r.gstin as string) || []), r]);
  const hsn = (rows: HsnRow[]) =>
    rows.map((h, i) => ({ num: i + 1, hsn_sc: h.hsn, desc: h.desc.slice(0, 30), uqc: h.uqc, qty: h.qty, rt: h.pct, txval: h.taxable, iamt: h.igst, camt: h.cgst, samt: h.sgst, csamt: h.cess }));
  return {
    gstin,
    fp: portalPeriod(g.period),
    version: "GST3.2",
    hash: "hash",
    ...(g.b2b.length ? { b2b: Array.from(b2bBy.entries()).map(([ctin, rows]) => ({ ctin, inv: rows.map((r) => ({ inum: r.docNo, idt: portalDate(r.date), val: r.value, pos: r.pos, rchrg: r.reverseCharge ? "Y" : "N", inv_typ: "R", itms: itms(r.rates, r.pos !== homeCode) })) })) } : {}),
    ...(g.b2cl.length ? { b2cl: Array.from(new Set(g.b2cl.map((r) => r.pos))).map((pos) => ({ pos, inv: g.b2cl.filter((r) => r.pos === pos).map((r) => ({ inum: r.docNo, idt: portalDate(r.date), val: r.value, itms: itms(r.rates, true) })) })) } : {}),
    ...(g.b2cs.length ? { b2cs: g.b2cs.map((r) => ({ sply_ty: r.type, pos: r.pos, typ: "OE", rt: r.pct, txval: r.taxable, ...(r.type === "INTER" ? { iamt: r.igst } : { camt: r.cgst, samt: r.sgst }), csamt: r.cess })) } : {}),
    ...(g.cdnr.length ? { cdnr: Array.from(cdnrBy.entries()).map(([ctin, rows]) => ({ ctin, nt: rows.map((r) => ({ ntty: r.noteType, nt_num: r.noteNo, nt_dt: portalDate(r.date), val: r.value, pos: r.pos, rchrg: "N", inv_typ: "R", itms: itms(r.rates, r.pos !== homeCode) })) })) } : {}),
    ...(g.cdnur.length ? { cdnur: g.cdnur.map((r) => ({ typ: "B2CL", ntty: r.noteType, nt_num: r.noteNo, nt_dt: portalDate(r.date), val: r.value, pos: r.pos, itms: itms(r.rates, true) })) } : {}),
    ...(g.nil.length ? { nil: { inv: g.nil.map((r) => ({ sply_ty: r.type, nil_amt: r.nil, expt_amt: r.exempt, ngsup_amt: r.nonGst })) } } : {}),
    ...(g.hsnB2b.length || g.hsnB2c.length ? { hsn: { ...(g.hsnB2b.length ? { hsn_b2b: hsn(g.hsnB2b) } : {}), ...(g.hsnB2c.length ? { hsn_b2c: hsn(g.hsnB2c) } : {}) } } : {}),
    ...(g.docs.length
      ? { doc_issue: { doc_det: Array.from(new Set(g.docs.map((d) => d.nature))).map((n) => ({ doc_num: n, docs: g.docs.filter((d) => d.nature === n).map((d, i) => ({ num: i + 1, from: d.from, to: d.to, totnum: d.total, cancel: d.cancelled, net_issue: d.net })) })) } }
      : {}),
  };
}

// ---------------------------------------------------------------------------- purchases, 2B, 3B

export type ItcStatus = "ELIGIBLE" | "INELIGIBLE" | "BLOCKED" | "UNREVIEWED";

export interface Purchase {
  id: string;
  billNo: string;
  date: string;
  supplier: string;
  supplierGstin: string | null;
  interState: boolean;
  taxable: number;
  igst: number;
  cgst: number;
  sgst: number;
  cess: number;
  total: number;
  itc: ItcStatus;
  reverseCharge: boolean;
  /** month the ITC is taken in (defaults to the bill month) */
  itcPeriod?: string | null;
}

export interface TwoBRow { gstin: string; name: string; invNo: string; date: string; value: number; taxable: number; igst: number; cgst: number; sgst: number; cess: number; type: "B2B" | "CDNR"; itcAvailable: boolean }

/** Read the GSTR-2B JSON downloaded from the portal (B2B invoices and credit/debit notes). Tolerant of either wrapper. */
export function parse2b(raw: unknown): { rows: TwoBRow[]; period: string | null; error?: string } {
  try {
    const o = (typeof raw === "string" ? JSON.parse(raw) : raw) as Record<string, unknown>;
    const data = (o?.data as Record<string, unknown>) || o;
    const doc = ((data?.docdata as Record<string, unknown>) || {}) as Record<string, unknown>;
    const rows: TwoBRow[] = [];
    const num = (v: unknown) => r2(Number(v) || 0);
    const date = (v: unknown) => {
      const s = String(v || "");
      const m = /^(\d{2})-(\d{2})-(\d{4})$/.exec(s);
      return m ? `${m[3]}-${m[2]}-${m[1]}` : s;
    };
    const take = (list: unknown, type: "B2B" | "CDNR", docKey: "inv" | "nt") => {
      for (const sup of (Array.isArray(list) ? list : []) as Record<string, unknown>[]) {
        for (const d of (Array.isArray(sup[docKey]) ? sup[docKey] : []) as Record<string, unknown>[]) {
          const items = (Array.isArray(d.items) ? d.items : []) as Record<string, unknown>[];
          const s = (k: string) => (items.length ? r2(items.reduce((a, it) => a + (Number(it[k]) || 0), 0)) : num(d[k]));
          const sign = type === "CDNR" && String(d.typ || d.ntty || "C").toUpperCase() === "C" ? -1 : 1;
          rows.push({
            gstin: String(sup.ctin || "").toUpperCase(),
            name: String(sup.trdnm || ""),
            invNo: String(d.inum || d.ntnum || d.nt_num || ""),
            date: date(d.dt || d.idt || d.nt_dt),
            value: sign * num(d.val),
            taxable: sign * s("txval"),
            igst: sign * s("igst"),
            cgst: sign * s("cgst"),
            sgst: sign * s("sgst"),
            cess: sign * s("cess"),
            type,
            itcAvailable: String(d.itcavl || "Y").toUpperCase() !== "N",
          });
        }
      }
    };
    take(doc.b2b, "B2B", "inv");
    take(doc.cdnr, "CDNR", "nt");
    const rtn = String(data?.rtnprd || "");
    const period = /^\d{6}$/.test(rtn) ? `${rtn.slice(2)}-${rtn.slice(0, 2)}` : null;
    if (!rows.length) return { rows, period, error: "No B2B invoices or notes found in this file. Upload the GSTR-2B JSON from the portal." };
    return { rows, period };
  } catch {
    return { rows: [], period: null, error: "This is not a readable GSTR-2B JSON file." };
  }
}

export const normInvNo = (s: string): string => s.toUpperCase().replace(/[^A-Z0-9]/g, "").replace(/^0+(?=\d)/, "");

export type MatchStatus = "MATCHED" | "AMOUNT_DIFF" | "ONLY_BOOKS" | "ONLY_2B";
export interface MatchRow { status: MatchStatus; gstin: string; supplier: string; invNo: string; date: string; booksTax: number | null; twoBTax: number | null; diff: number; purchaseId?: string }

/** Match purchase bills to 2B by supplier GSTIN + invoice number. Amounts must agree to the rupee (rounding only). */
export function reconcile2b(books: Purchase[], twoB: TwoBRow[]): MatchRow[] {
  const tax = (x: { igst: number; cgst: number; sgst: number; cess: number }) => r2(x.igst + x.cgst + x.sgst + x.cess);
  const left = new Map<string, TwoBRow>();
  for (const t of twoB) left.set(`${t.gstin}|${normInvNo(t.invNo)}`, t);
  const out: MatchRow[] = [];
  for (const b of books) {
    if (!b.supplierGstin || tax(b) === 0) continue;
    const key = `${b.supplierGstin}|${normInvNo(b.billNo)}`;
    const t = left.get(key);
    if (!t) {
      out.push({ status: "ONLY_BOOKS", gstin: b.supplierGstin, supplier: b.supplier, invNo: b.billNo, date: b.date, booksTax: tax(b), twoBTax: null, diff: tax(b), purchaseId: b.id });
      continue;
    }
    left.delete(key);
    const diff = r2(tax(b) - tax(t));
    out.push({ status: Math.abs(diff) < 1 ? "MATCHED" : "AMOUNT_DIFF", gstin: b.supplierGstin, supplier: b.supplier, invNo: b.billNo, date: b.date, booksTax: tax(b), twoBTax: tax(t), diff, purchaseId: b.id });
  }
  for (const t of Array.from(left.values())) out.push({ status: "ONLY_2B", gstin: t.gstin, supplier: t.name, invNo: t.invNo, date: t.date, booksTax: null, twoBTax: tax(t), diff: r2(-tax(t)) });
  const order: Record<MatchStatus, number> = { AMOUNT_DIFF: 0, ONLY_BOOKS: 1, ONLY_2B: 2, MATCHED: 3 };
  return out.sort((a, b) => order[a.status] - order[b.status] || a.supplier.localeCompare(b.supplier));
}

export interface Heads { taxable: number; igst: number; cgst: number; sgst: number; cess: number }
const H0 = (): Heads => ({ taxable: 0, igst: 0, cgst: 0, sgst: 0, cess: 0 });
const addH = (a: Heads, b: Partial<Heads>, sign = 1): Heads => ({
  taxable: r2(a.taxable + sign * (b.taxable || 0)), igst: r2(a.igst + sign * (b.igst || 0)), cgst: r2(a.cgst + sign * (b.cgst || 0)), sgst: r2(a.sgst + sign * (b.sgst || 0)), cess: r2(a.cess + sign * (b.cess || 0)),
});

export interface Gstr3b {
  period: string;
  t31a: Heads; // outward taxable (other than zero rated, nil, exempt)
  t31c: Heads; // nil rated and exempt
  t31d: Heads; // inward supplies liable to reverse charge
  t31e: Heads; // non-GST outward
  t32: { pos: string; taxable: number; igst: number }[]; // inter-state to unregistered persons
  t4a3: Heads; // ITC on inward reverse charge
  t4a5: Heads; // all other ITC (eligible, matched in 2B when a 2B file is loaded)
  t4b1: Heads; // blocked (17(5)) — shown in 4A and reversed here per current 3B practice; CA confirms
  heldNot2b: Heads; // eligible but not in 2B: hold
  unreviewed: Heads; // purchases with no ITC decision yet
  t5: { inter: number; intra: number }; // exempt / nil inward
  payable: Heads; // simple: liability − ITC per head (portal sets off in its own order)
  notes: string[];
}

export function buildGstr3b(g: Gstr1, purchases: Purchase[], period: string, matched: Set<string> | null, outwardDocs: GDoc[] = []): Gstr3b {
  const notes: string[] = [];
  let t31a = H0();
  for (const r of g.b2b) for (const x of r.rates) t31a = addH(t31a, x);
  for (const r of g.b2cl) for (const x of r.rates) t31a = addH(t31a, x);
  for (const r of g.b2cs) t31a = addH(t31a, r);
  for (const r of g.cdnr) for (const x of r.rates) t31a = addH(t31a, x, r.noteType === "C" ? -1 : 1);
  for (const r of g.cdnur) for (const x of r.rates) t31a = addH(t31a, x, r.noteType === "C" ? -1 : 1);
  let t31c = H0();
  let t31e = H0();
  for (const n of g.nil) {
    t31c = addH(t31c, { taxable: n.nil + n.exempt });
    t31e = addH(t31e, { taxable: n.nonGst });
  }
  const t32m = new Map<string, { pos: string; taxable: number; igst: number }>();
  const add32 = (pos: string, taxable: number, igst: number) => {
    const c = t32m.get(pos) || { pos, taxable: 0, igst: 0 };
    c.taxable = r2(c.taxable + taxable);
    c.igst = r2(c.igst + igst);
    t32m.set(pos, c);
  };
  for (const r of g.b2cl) for (const x of r.rates) add32(r.pos, x.taxable, x.igst);
  for (const r of g.b2cs) if (r.type === "INTER") add32(r.pos, r.taxable, r.igst);
  void outwardDocs;

  const mine = purchases.filter((p) => (p.itcPeriod || p.date.slice(0, 7)) === period);
  let t31d = H0();
  let t4a3 = H0();
  let t4a5 = H0();
  let t4b1 = H0();
  let held = H0();
  let unrev = H0();
  const t5 = { inter: 0, intra: 0 };
  for (const p of mine) {
    const taxAmt = r2(p.igst + p.cgst + p.sgst + p.cess);
    if (taxAmt === 0 && !p.reverseCharge) {
      if (p.interState) t5.inter = r2(t5.inter + p.taxable);
      else t5.intra = r2(t5.intra + p.taxable);
      continue;
    }
    if (p.reverseCharge) {
      t31d = addH(t31d, p);
      if (p.itc === "ELIGIBLE") t4a3 = addH(t4a3, { ...p, taxable: 0 });
      continue;
    }
    const heads = { ...p, taxable: 0 };
    if (p.itc === "UNREVIEWED") unrev = addH(unrev, heads);
    else if (p.itc === "BLOCKED") t4b1 = addH(t4b1, heads);
    else if (p.itc === "ELIGIBLE") {
      if (matched && !matched.has(p.id)) held = addH(held, heads);
      else t4a5 = addH(t4a5, heads);
    }
  }
  if (!matched) notes.push("No GSTR-2B loaded for this month: ITC shown is from your purchase bills only. Load the 2B file — ITC can be taken only for bills that appear in 2B (Section 16(2)(aa)).");
  if (unrev.igst + unrev.cgst + unrev.sgst > 0) notes.push("Some purchase bills have no ITC decision. Mark them in the Purchases tab before handing over.");
  if (t31d.taxable > 0) notes.push("Reverse-charge tax (3.1(d)) must be paid in cash; it cannot be paid from ITC.");
  notes.push("Payable shown is liability minus ITC for each tax head. The portal sets off credit in its own order (IGST first) — use the portal's figure.");
  const itc = addH(addH(t4a3, t4a5), {});
  const liab = addH(t31a, { igst: t31d.igst, cgst: t31d.cgst, sgst: t31d.sgst, cess: t31d.cess });
  const payable = { taxable: 0, igst: r2(Math.max(0, liab.igst - itc.igst)), cgst: r2(Math.max(0, liab.cgst - itc.cgst)), sgst: r2(Math.max(0, liab.sgst - itc.sgst)), cess: r2(Math.max(0, liab.cess - itc.cess)) };
  return { period, t31a, t31c, t31d, t31e, t32: Array.from(t32m.values()).sort((a, b) => a.pos.localeCompare(b.pos)), t4a3, t4a5, t4b1, heldNot2b: held, unreviewed: unrev, t5, payable, notes };
}

// ---------------------------------------------------------------------------- day-end and checks

export interface SaleRow {
  id: string;
  date: string;
  kind: "SALE" | "FRESH_CRUSH" | "SALE_RETURN";
  item: string | null;
  label: string;
  qty: number;
  unit: string | null;
  amount: number;
  /** register bill group (split id) or the row id */
  group: string;
  billNo: number | null;
  gstDocNo: string | null;
  partyName: string | null;
  /** counter notes said "GST invoice" */
  markedGst: boolean;
}

/** Sales rows of a day that no GST document covers (counter invoice, desk invoice or an earlier day-end invoice). */
export function uncovered(rows: SaleRow[], invoicedBillNos: Set<number>, invoicedGroups: Set<string>, coveredIds: Set<string>): SaleRow[] {
  return rows.filter((r) => !r.gstDocNo && !(r.billNo && invoicedBillNos.has(r.billNo)) && !invoicedGroups.has(r.group) && !coveredIds.has(r.id));
}

export interface ItemTax { hsn: string; pct: number }

/** Lines for one day-end consolidated invoice: uncovered sales minus uncovered returns, per item, GST taken out of the price. */
export function dayEndItems(rows: SaleRow[], taxOf: (item: string | null) => ItemTax): { items: InclusiveIn[]; negative: string[] } {
  const m = new Map<string, InclusiveIn>();
  for (const r of rows) {
    const sign = r.kind === "SALE_RETURN" ? -1 : 1;
    const key = r.item || r.label;
    const t = taxOf(r.item);
    const c = m.get(key) || { desc: r.label, hsn: t.hsn, unit: r.unit, qty: 0, amount: 0, pct: t.pct, item: r.item || undefined };
    c.amount = r2(c.amount + sign * r.amount);
    c.qty = r2((c.qty || 0) + sign * (r.qty || 0));
    if (!c.unit && r.unit) c.unit = r.unit;
    m.set(key, c);
  }
  const items: InclusiveIn[] = [];
  const negative: string[] = [];
  for (const it of Array.from(m.values())) {
    if (it.amount > 0) items.push(it);
    else if (it.amount < 0) negative.push(`${it.desc}: returns ₹${-it.amount} more than sales today`);
  }
  return { items, negative };
}

export interface CheckItem { level: "error" | "warn" | "info"; text: string; count?: number; amount?: number }

// ---------------------------------------------------------------------------- day summary (a report, not an invoice)

export interface DaySummary {
  date: string;
  series: { series: string; docType: DocType; from: string; to: string; count: number; cancelled: number; net: number; total: number }[];
  byRate: { kind: "B2B" | "B2C"; pct: number; taxable: number; igst: number; cgst: number; sgst: number; total: number }[];
  byHsn: { hsn: string; desc: string; uqc: string; qty: number; pct: number; taxable: number; tax: number }[];
  totals: { invoices: number; notes: number; cancelled: number; taxable: number; tax: number; total: number };
  /** register sales of the day that still have no GST document (amount incl. GST) */
  uninvoiced: number;
}

/** End-of-day GST summary for checking and the shop file: series ranges, tax by rate and HSN, net of notes. */
export function daySummary(all: GDoc[], date: string, uninvoiced = 0): DaySummary {
  const docs = all.filter((d) => d.date === date);
  const groups = new Map<string, GDoc[]>();
  for (const d of docs) groups.set(d.series, [...(groups.get(d.series) || []), d]);
  const series = Array.from(groups.values()).map((g) => {
    g.sort((a, b) => a.seq - b.seq);
    const live = g.filter((d) => d.status === "ACTIVE");
    const cancelled = g.length - live.length;
    return { series: g[0].series, docType: g[0].docType, from: g[0].docNo, to: g[g.length - 1].docNo, count: g.length, cancelled, net: g.length - cancelled, total: r2(live.reduce((a, d) => a + d.total, 0)) };
  }).sort((a, b) => a.series.localeCompare(b.series));
  const rate = new Map<string, DaySummary["byRate"][number]>();
  const hsn = new Map<string, DaySummary["byHsn"][number]>();
  let taxable = 0, tax = 0, total = 0;
  for (const d of docs) {
    if (d.status !== "ACTIVE" || (d.supplyKind || "TAX") !== "TAX") continue;
    const s = d.docType === "CN" ? -1 : 1;
    const kind = d.gstin ? "B2B" : "B2C";
    for (const l of d.lines) {
      const k = `${kind}|${l.pct}`;
      const c = rate.get(k) || { kind, pct: l.pct, taxable: 0, igst: 0, cgst: 0, sgst: 0, total: 0 };
      c.taxable = r2(c.taxable + s * l.taxable);
      c.igst = r2(c.igst + s * l.igst);
      c.cgst = r2(c.cgst + s * l.cgst);
      c.sgst = r2(c.sgst + s * l.sgst);
      c.total = r2(c.taxable + c.igst + c.cgst + c.sgst);
      rate.set(k, c);
      const hk = `${l.hsn}|${l.pct}|${l.uqc}`;
      const h = hsn.get(hk) || { hsn: l.hsn, desc: l.desc, uqc: l.uqc, qty: 0, pct: l.pct, taxable: 0, tax: 0 };
      h.qty = r2(h.qty + s * l.qty);
      h.taxable = r2(h.taxable + s * l.taxable);
      h.tax = r2(h.tax + s * (l.igst + l.cgst + l.sgst + l.cess));
      hsn.set(hk, h);
    }
    taxable = r2(taxable + s * d.taxable);
    tax = r2(tax + s * (d.igst + d.cgst + d.sgst + d.cess));
    total = r2(total + s * d.total);
  }
  return {
    date,
    series,
    byRate: Array.from(rate.values()).sort((a, b) => a.kind.localeCompare(b.kind) || a.pct - b.pct),
    byHsn: Array.from(hsn.values()).sort((a, b) => a.hsn.localeCompare(b.hsn) || a.pct - b.pct),
    totals: {
      invoices: docs.filter((d) => d.status === "ACTIVE" && d.docType === "INV").length,
      notes: docs.filter((d) => d.status === "ACTIVE" && d.docType !== "INV").length,
      cancelled: docs.filter((d) => d.status === "CANCELLED").length,
      taxable, tax, total,
    },
    uninvoiced: r2(uninvoiced),
  };
}
