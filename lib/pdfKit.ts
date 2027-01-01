// Drawing kit shared by every PDF the app makes (reports, tables, employee statements): A4, letterhead,
// summary boxes, one table look, page numbers. In the browser it uses Inter, so ₹ prints properly; on the
// server (bot) there is no font file, so ₹ becomes "Rs" in Helvetica.
// Kannada and other scripts cannot be shaped by jsPDF: in the browser such text is drawn as a small picture.
import type { jsPDF as Pdf } from "jspdf";
import type { CellHookData } from "jspdf-autotable";
import type { ShopInfo } from "./receipt";

export interface PdfFonts { regular: string; bold: string } // base64 TTF
export interface Kit { doc: Pdf; autoTable: typeof import("jspdf-autotable").autoTable; face: string }
export type Rgb = [number, number, number];
export const INK: Rgb = [28, 33, 40];
export const SOFT: Rgb = [104, 112, 122];
export const LINE: Rgb = [220, 224, 229];
export const TINT: Rgb = [246, 247, 249];
export const BRAND: Rgb = [138, 90, 20];
export const GREEN: Rgb = [22, 115, 62];
export const RED: Rgb = [176, 42, 36];
export const M = 40; // page margin, pt

export const inrText = (n: number) => `${n < 0 ? "−" : ""}₹${Math.abs(n).toLocaleString("en-IN", Number.isInteger(n) ? {} : { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
/** Letters the PDF font has; anything else (Kannada, Devanagari, emoji) goes through the browser. */
const plain = (t: string) => /^[\x20-\x7e\u00a0·×½²–—‘’“”•…₹−]*$/.test(t);

let fontCache: Promise<PdfFonts> | null = null;
export function loadPdfFonts(): Promise<PdfFonts> {
  const get = async (u: string) => {
    const r = await fetch(u);
    if (!r.ok) throw new Error("Could not load the PDF font. Check the internet and try again.");
    const b = new Uint8Array(await r.arrayBuffer());
    let s = "";
    for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...Array.from(b.subarray(i, i + 0x8000)));
    return btoa(s);
  };
  fontCache ??= Promise.all([get("/fonts/inter-pdf-400.ttf"), get("/fonts/inter-pdf-700.ttf")]).then(([regular, bold]) => ({ regular, bold }));
  fontCache.catch(() => { fontCache = null; });
  return fontCache;
}

export async function start(fonts: PdfFonts | null, landscape = false): Promise<Kit> {
  const { jsPDF } = await import("jspdf");
  const { autoTable } = await import("jspdf-autotable");
  const doc = new jsPDF({ orientation: landscape ? "landscape" : "portrait", unit: "pt", format: "a4", compress: true });
  if (fonts) {
    doc.addFileToVFS("i4.ttf", fonts.regular);
    doc.addFont("i4.ttf", "Inter", "normal");
    doc.addFileToVFS("i7.ttf", fonts.bold);
    doc.addFont("i7.ttf", "Inter", "bold");
  }
  const face = fonts ? "Inter" : "helvetica";
  doc.setFont(face, "normal");
  return { doc, autoTable, face };
}

const EMOJI = new RegExp("[\\u{1F000}-\\u{1FAFF}\\u{2190}-\\u{21FF}\\u{2300}-\\u{27BF}\\u{2B00}-\\u{2BFF}\\u{FE0F}\\u{200D}]", "gu");
/** Text the chosen font can print. `picture` is set when it needs the browser to draw it (Kannada...). */
export function printable(face: string, value: unknown): { text: string; picture: boolean } {
  const t = String(value ?? "").replace(/→/g, "to").replace(EMOJI, "").replace(/\s+/g, " ").trim();
  if (face === "Inter") {
    if (plain(t)) return { text: t, picture: false };
    if (typeof document !== "undefined") return { text: t, picture: true };
  }
  const ascii = face === "Inter" ? t.replace(/[^\x20-\x7e₹·−–—]/g, "") : t.replace(/₹/g, "Rs ").replace(/[−–—]/g, "-").replace(/·/g, "|").replace(/½/g, " 1/2").replace(/×/g, "x").replace(/[^\x20-\x7e]/g, "");
  return { text: ascii.replace(/\s+/g, " ").trim(), picture: false };
}

interface TextOpt { size?: number; bold?: boolean; color?: Rgb; align?: "left" | "right" | "center"; max?: number }
/** One line of text, cut with … when wider than `max`. */
export function put({ doc, face }: Kit, text: string, x: number, y: number, o: TextOpt = {}) {
  const { size = 9, bold = false, color = INK, align = "left", max } = o;
  const p = printable(face, text);
  const t = p.text;
  if (!t) return;
  doc.setFont(face, bold ? "bold" : "normal").setFontSize(size).setTextColor(...color);
  if (!p.picture) {
    const dots = face === "Inter" ? "…" : "...";
    let s = t;
    if (max && doc.getTextWidth(s) > max) {
      while (s.length > 1 && doc.getTextWidth(s + dots) > max) s = s.slice(0, -1);
      s = s.trimEnd() + dots;
    }
    doc.text(s, x, y, { align });
    return;
  }
  const k = 4;
  const c = document.createElement("canvas");
  const font = `${bold ? 700 : 400} ${size * k}px Inter, "Noto Sans Kannada", "Noto Sans Devanagari", sans-serif`;
  let g = c.getContext("2d");
  if (!g) return;
  g.font = font;
  const w = Math.ceil(g.measureText(t).width) + 2;
  c.width = w;
  c.height = Math.ceil(size * k * 1.7);
  g = c.getContext("2d")!;
  g.font = font;
  g.fillStyle = `rgb(${color.join(",")})`;
  g.textBaseline = "alphabetic";
  g.fillText(t, 0, size * k * 1.2);
  const width = max ? Math.min(max, w / k) : w / k;
  const ratio = width / (w / k);
  const left = align === "right" ? x - width : align === "center" ? x - width / 2 : x;
  doc.addImage(c.toDataURL("image/png"), "PNG", left, y - size * 1.2 * ratio, width, size * 1.7 * ratio);
}

export const pageW = (doc: Pdf) => doc.internal.pageSize.getWidth();
export const pageH = (doc: Pdf) => doc.internal.pageSize.getHeight();

export function letterhead(kit: Kit, shop: ShopInfo, title: string, sub: string): number {
  const { doc } = kit;
  const right = pageW(doc) - M;
  doc.setFillColor(...BRAND).rect(0, 0, pageW(doc), 5, "F");
  put(kit, shop.name, M, 42, { size: 16, bold: true, max: 290 });
  let y = 56;
  for (const line of [shop.address, [shop.phone && `Phone ${shop.phone}`, shop.gstin && `GSTIN ${shop.gstin}`].filter(Boolean).join("  ·  ")]) {
    if (line) { put(kit, line, M, y, { size: 8.5, color: SOFT, max: 300 }); y += 12; }
  }
  put(kit, title, right, 40, { size: 12, bold: true, color: BRAND, align: "right" });
  put(kit, sub, right, 55, { size: 9, color: SOFT, align: "right" });
  y = Math.max(y, 68) + 2;
  doc.setDrawColor(...LINE).setLineWidth(0.8).line(M, y, right, y);
  return y + 20;
}

export function summary(kit: Kit, y: number, boxes: { label: string; value: string; color?: Rgb; note?: string }[]): number {
  const { doc } = kit;
  const gap = 8;
  const w = (pageW(doc) - 2 * M - gap * (boxes.length - 1)) / boxes.length;
  boxes.forEach((b, i) => {
    const x = M + i * (w + gap);
    doc.setFillColor(...TINT).setDrawColor(...LINE).setLineWidth(0.6).roundedRect(x, y, w, 50, 4, 4, "FD");
    put(kit, b.label, x + 9, y + 15, { size: 7.5, color: SOFT, max: w - 18 });
    put(kit, b.value, x + 9, y + 31, { size: 12.5, bold: true, color: b.color ?? INK, max: w - 18 });
    if (b.note) put(kit, b.note, x + 9, y + 43, { size: 7, color: SOFT, max: w - 18 });
  });
  return y + 66;
}

export function footers(kit: Kit, left: string) {
  const { doc } = kit;
  const n = doc.getNumberOfPages();
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    const y = pageH(doc) - 24;
    doc.setDrawColor(...LINE).setLineWidth(0.6).line(M, y - 12, pageW(doc) - M, y - 12);
    put(kit, left, M, y, { size: 7.5, color: SOFT, max: 380 });
    put(kit, `Page ${i} of ${n}`, pageW(doc) - M, y, { size: 7.5, color: SOFT, align: "right" });
  }
}

export const tableLook = (face: string) => ({
  theme: "plain" as const,
  margin: { left: M, right: M, top: 36, bottom: 50 },
  rowPageBreak: "avoid" as const,
  showFoot: "lastPage" as const,
  styles: { font: face, fontSize: 8.5, textColor: INK, cellPadding: { top: 5.5, bottom: 5.5, left: 6, right: 6 }, lineColor: LINE, lineWidth: { bottom: 0.5 } },
  headStyles: { fillColor: INK, textColor: [255, 255, 255] as Rgb, fontStyle: "bold" as const, fontSize: 8 },
  footStyles: { fillColor: TINT, textColor: INK, fontStyle: "bold" as const },
});
export const finalY = (doc: Pdf) => (doc as unknown as { lastAutoTable: { finalY: number } }).lastAutoTable.finalY;


/** Hooks that make any table cell safe: fixes letters the font lacks, draws Kannada cells as pictures. */
export function safeCells(kit: Kit) {
  const pics = new Map<string, string>();
  const key = (c: CellHookData) => `${c.section}:${c.row.index}:${c.column.index}`;
  return {
    didParseCell: (c: CellHookData) => {
      const p = printable(kit.face, c.cell.raw);
      if (p.picture) pics.set(key(c), p.text);
      c.cell.text = [p.picture ? "" : p.text];
    },
    didDrawCell: (c: CellHookData) => {
      const t = pics.get(key(c));
      if (t) put(kit, t, c.cell.x + 5, c.cell.y + 13, { size: 8, max: c.cell.width - 10, bold: c.section !== "body" });
    },
  };
}
