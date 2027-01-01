// One way to make and hand over a report file in the browser: a proper Excel workbook or PDF with the
// shop's letterhead, saved to Downloads or sent through the phone's share sheet (WhatsApp, Gmail, Drive).
import { download, excelBlob, pdfBlob, type ExportTable, type ReportHead } from "./exporters";
import { loadPdfFonts } from "./pdfKit";
import { DEFAULT_SHOP, type ShopInfo } from "./receipt";
import { parseCsv, rowsToTables } from "./rowsTable";

let shopP: Promise<ShopInfo> | null = null;
/** Shop name, address, phone and GSTIN from Settings; the name alone when they cannot be read. */
export function loadShop(): Promise<ShopInfo> {
  shopP ??= fetch("/api/settings", { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : null))
    .then((j) => {
      const s = j?.data;
      if (!s?.businessName) { shopP = null; return DEFAULT_SHOP; }
      return { name: String(s.businessName).toUpperCase(), address: s.address, phone: s.phone, gstin: s.gstin };
    })
    .catch(() => { shopP = null; return DEFAULT_SHOP; });
  return shopP;
}
export const madeOn = () => new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" });
export const reportHead = async (title: string, period: string): Promise<ReportHead> => ({ shop: await loadShop(), title, period, made: madeOn() });
/** Safe file name: letters, digits, - and _ only. */
export const fileName = (name: string, ext: string) => `${name.replace(/[^A-Za-z0-9\u0C80-\u0CFF_-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "").slice(0, 80) || "report"}.${ext}`;
const today = () => new Date().toLocaleDateString("en-GB", { timeZone: "Asia/Kolkata" }).replace(/\//g, "-");

export async function saveExcel(name: string, tables: ExportTable[], title: string, period: string) {
  download(fileName(name, "xlsx"), await excelBlob(tables, await reportHead(title, period)));
}
/** Rows or CSV text (first line = headings) → a proper workbook. `totals`: headings of the columns to add up. */
export async function saveRowsExcel(name: string, rows: (string | number | null | undefined)[][] | string, title: string, period = `As on ${today()}`, totals: string[] = []) {
  try {
    await saveExcel(name, rowsToTables(typeof rows === "string" ? parseCsv(rows) : rows, title, totals), title, period);
  } catch (e) {
    window.alert(`The Excel file could not be made. ${e instanceof Error ? e.message : ""}`.trim());
  }
}
export async function makeTablesPdf(tables: ExportTable[], title: string, period: string) {
  const [shop, fonts] = await Promise.all([loadShop(), loadPdfFonts()]);
  return pdfBlob(title, period, tables, { shop, fonts, made: madeOn() });
}

/** Send a file through the share sheet; when the browser cannot, save it instead. Cancelling is not an error. */
export async function shareOrSave(blob: Blob, name: string, title: string): Promise<"shared" | "saved" | "cancelled"> {
  const file = new File([blob], name, { type: blob.type || "application/octet-stream" });
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (typeof nav.share === "function" && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title });
      return "shared";
    } catch (e) {
      if (e instanceof DOMException && e.name === "AbortError") return "cancelled";
    }
  }
  download(name, blob);
  return "saved";
}
