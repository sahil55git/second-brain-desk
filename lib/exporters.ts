// Download & share helpers for reports (browser only).
//  • Excel (.xlsx, real workbook, one sheet per table) — write-excel-file. With a
//    `head` each sheet opens with the shop, the report name and the period, and dates
//    are real dates. Without it the headings stay in row 1 (import templates, GST files).
//  • PDF (letterhead, tables, totals, page numbers) — lib/pdfKit.ts
//  • CSV — plain text, opens anywhere
//  • Share — WhatsApp / Telegram / Email links, the phone's own share sheet
//    (can attach the PDF), and server-side Discord / Telegram bot / webhook.
import { toCsvRows } from "./bizReports";
import { finalY, footers, inrText, letterhead, M, pageH, put, safeCells, start, tableLook, type PdfFonts } from "./pdfKit";
import type { ShopInfo } from "./receipt";

export interface ExportCol {
  key: string;
  label: string;
  num?: boolean;
  money?: boolean;
  sum?: boolean; // add to the totals row
}
export interface ReportHead { shop: ShopInfo; title: string; period: string; made: string }
export interface ExportTable {
  title: string;
  cols: ExportCol[];
  rows: Record<string, unknown>[];
}

const plain = (v: unknown) => (v === null || v === undefined ? "" : typeof v === "boolean" ? (v ? "Yes" : "") : v);

export function totalsRow(t: ExportTable): Record<string, number> | null {
  const sums = t.cols.filter((c) => c.sum);
  if (!sums.length || !t.rows.length) return null;
  const out: Record<string, number> = {};
  for (const c of sums) out[c.key] = Math.round(t.rows.reduce((a, r) => a + (Number(r[c.key]) || 0), 0) * 100) / 100;
  return out;
}

export function download(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export function csvBlob(t: ExportTable): Blob {
  const rows = t.rows.map((r) => Object.fromEntries(t.cols.map((c) => [c.label, plain(r[c.key])])));
  const tot = totalsRow(t);
  if (tot) rows.push(Object.fromEntries(t.cols.map((c, i) => [c.label, i === 0 ? "TOTAL" : c.key in tot ? tot[c.key] : ""])));
  return new Blob(["\ufeff" + toCsvRows(rows)], { type: "text/csv;charset=utf-8" });
}

const isDay = (v: unknown): v is string => typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])-([0-2]\d|3[01])$/.test(v);
const MONEY = "#,##0.00;[Red]-#,##0.00";
const QTY = "#,##0.###";

/** Column width from what is in it, so nothing shows as #### or is cut. */
function widthOf(t: ExportTable, c: ExportCol, tot: Record<string, number> | null): number {
  const len = (v: unknown) => (c.num && v !== "" && v != null && Number.isFinite(Number(v)) ? Number(v).toLocaleString("en-IN", c.money ? { minimumFractionDigits: 2 } : {}).length + 1 : isDay(v) ? 10 : String(plain(v)).length);
  const longest = t.rows.reduce((a, r) => Math.max(a, len(r[c.key])), Math.max(c.label.length, tot && c.key in tot ? len(tot[c.key]) : 0));
  return Math.min(46, Math.max(9, longest + 3));
}

export async function excelBlob(tables: ExportTable[], head?: ReportHead): Promise<Blob> {
  const { default: writeExcelFile } = await import("write-excel-file/universal");
  const used = new Set<string>();
  const line = { borderStyle: "thin" as const, borderColor: "#D5D9DE" };
  const sheets = tables.map((t) => {
    let name = t.title.replace(/[\\/?*[\]:]/g, " ").slice(0, 28).trim() || "Sheet";
    while (used.has(name.toLowerCase())) name = name.slice(0, 25) + "_" + used.size;
    used.add(name.toLowerCase());
    const tot = totalsRow(t);
    const widths = t.cols.map((c) => widthOf(t, c, tot));
    const look = head ? { backgroundColor: "#1C2128", textColor: "#FFFFFF", ...line } : { backgroundColor: "#EEEEEE", ...line };
    const top = head
      ? [
          [{ value: head.shop.name, fontWeight: "bold" as const, fontSize: 15 }],
          [{ value: [head.shop.address, head.shop.phone && `Phone ${head.shop.phone}`, head.shop.gstin && `GSTIN ${head.shop.gstin}`].filter(Boolean).join("  ·  ") || " ", textColor: "#68707A" }],
          [{ value: tables.length > 1 ? `${head.title} — ${t.title}` : head.title, fontWeight: "bold" as const, fontSize: 12, textColor: "#8A5A14" }],
          [{ value: `Period: ${head.period}  ·  ${t.rows.length} row${t.rows.length === 1 ? "" : "s"}  ·  Made on ${head.made}`, textColor: "#68707A" }],
          [],
        ]
      : [];
    const cols = t.cols.map((c) => ({ value: c.label + (head && c.money ? " (₹)" : ""), fontWeight: "bold" as const, align: c.num ? ("right" as const) : ("left" as const), alignVertical: "center" as const, wrap: true, ...look }));
    const body = t.rows.map((r) =>
      t.cols.map((c, i) => {
        const v = r[c.key];
        if (c.num && v !== null && v !== undefined && v !== "" && Number.isFinite(Number(v))) return { value: Number(v), type: Number, format: c.money ? MONEY : QTY, alignVertical: "top" as const, ...line };
        if (head && isDay(v)) return { value: new Date(`${v}T00:00:00Z`), type: Date, format: "dd-mm-yyyy", align: "left" as const, alignVertical: "top" as const, ...line };
        const text = String(plain(v));
        return { value: text, alignVertical: "top" as const, ...(text.length > widths[i] ? { wrap: true } : {}), ...(c.num ? { align: "right" as const } : {}), ...line };
      })
    );
    const bold = { fontWeight: "bold" as const, backgroundColor: "#F1F3F5", ...line };
    const foot = tot ? [t.cols.map((c, i) => (i === 0 ? { value: "TOTAL", ...bold } : c.key in tot ? { value: tot[c.key], type: Number, format: c.money ? MONEY : QTY, ...bold } : { value: "", ...bold }))] : [];
    const none = head && !t.rows.length ? [[{ value: "Nothing in this period.", textColor: "#68707A" }]] : [];
    return {
      data: [...top, cols, ...body, ...none, ...foot],
      sheet: name,
      columns: widths.map((width) => ({ width: width + (head ? 2 : 0) })),
      stickyRowsCount: top.length + 1,
      ...(t.cols.length > 6 ? { orientation: "landscape" as const } : {}),
    };
  });
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  return writeExcelFile(sheets as any).toBlob();
}

/** `fonts` null (the server) prints "Rs" instead of ₹ and leaves Kannada letters out. */
export async function pdfBlob(title: string, subtitle: string, tables: ExportTable[], o: { shop?: ShopInfo; fonts?: PdfFonts | null; made?: string } = {}): Promise<Blob> {
  const shop = o.shop ?? { name: "MAHADEV TRADERS" };
  const kit = await start(o.fonts ?? null, tables.some((t) => t.cols.length > 6));
  const { doc, autoTable } = kit;
  let y = letterhead(kit, shop, title.replace(/^mahadev traders\s*-\s*/i, "").toUpperCase(), subtitle);
  for (const t of tables) {
    const tot = totalsRow(t);
    const fmt = (c: ExportCol, v: unknown) => (c.num && v !== "" && v !== null && v !== undefined && Number.isFinite(Number(v)) ? (c.money ? inrText(Number(v)) : Number(v).toLocaleString("en-IN", { maximumFractionDigits: 3 })) : isDay(v) ? v.split("-").reverse().join("-") : String(plain(v)));
    if (y > pageH(doc) - 120) { doc.addPage(); y = 50; }
    put(kit, `${t.title}${t.rows.length ? `  (${t.rows.length})` : ""}`, M, y, { size: 11, bold: true });
    if (!t.rows.length) {
      put(kit, "Nothing in this period.", M, y + 15, { size: 9, color: [104, 112, 122] });
      y += 38;
      continue;
    }
    const safe = safeCells(kit);
    autoTable(doc, {
      ...tableLook(kit.face),
      startY: y + 8,
      head: [t.cols.map((c) => c.label)],
      body: t.rows.map((r) => t.cols.map((c) => fmt(c, r[c.key]))),
      foot: tot ? [t.cols.map((c, i) => (i === 0 ? "TOTAL" : c.key in tot ? fmt(c, tot[c.key]) : ""))] : undefined,
      columnStyles: Object.fromEntries(t.cols.map((c, i) => [i, c.num ? { halign: "right" as const } : {}])),
      didParseCell: (c) => { safe.didParseCell(c); if (c.section !== "body" && t.cols[c.column.index]?.num) c.cell.styles.halign = "right"; },
      didDrawCell: safe.didDrawCell,
    });
    y = finalY(doc) + 28;
  }
  footers(kit, `${shop.name}  ·  ${title}${o.made ? `  ·  Made on ${o.made}` : ""}`);
  return doc.output("blob");
}

// ------------------------------- sharing ---------------------------------
export function shareLink(channel: "whatsapp" | "telegram" | "email", text: string, subject = "Mahadev Traders report"): string {
  const t = encodeURIComponent(text);
  if (channel === "whatsapp") return `https://wa.me/?text=${t}`;
  if (channel === "telegram") return `https://t.me/share/url?url=${encodeURIComponent(location.origin + "/reports")}&text=${t}`;
  return `mailto:?subject=${encodeURIComponent(subject)}&body=${t}`;
}

/** The phone's own share sheet (WhatsApp, Gmail, Drive…), with the PDF attached when supported. */
export async function nativeShare(text: string, file?: { blob: Blob; name: string }): Promise<"shared" | "unsupported" | "cancelled"> {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (!nav.share) return "unsupported";
  try {
    const f = file ? new File([file.blob], file.name, { type: file.blob.type }) : null;
    if (f && nav.canShare?.({ files: [f] })) await nav.share({ text, files: [f] });
    else await nav.share({ text });
    return "shared";
  } catch {
    return "cancelled";
  }
}

export async function blobToBase64(b: Blob): Promise<string> {
  const buf = new Uint8Array(await b.arrayBuffer());
  let s = "";
  for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode.apply(null, Array.from(buf.subarray(i, i + 0x8000)));
  return btoa(s);
}
