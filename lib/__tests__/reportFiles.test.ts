import { readFileSync } from "fs";
import { describe, expect, it } from "vitest";
import { excelBlob, pdfBlob, type ExportTable } from "../exporters";
import { cellNumber, parseCsv, rowsToTables } from "../rowsTable";

describe("rows to report tables", () => {
  it("reads amounts as shown on screen", () => {
    expect([cellNumber("₹1,28,520"), cellNumber("−₹500"), cellNumber("12.50"), cellNumber("12 kg"), cellNumber(""), cellNumber("01-01-2027")]).toEqual([128520, -500, 12.5, null, null, null]);
  });
  it("keeps bill and phone numbers as text, adds up only what was asked", () => {
    const [t] = rowsToTables([["Bill", "Phone", "Kg", "Rate", "Amount"], ["0012", "9999999999", "2", "180", "₹360"], ["0013", "", "1", "180", "₹180"]], "Bills", ["Kg", "Amount"]);
    expect(t.cols.map((c) => [c.label, !!c.num, !!c.money, !!c.sum])).toEqual([["Bill", false, false, false], ["Phone", false, false, false], ["Kg", true, false, true], ["Rate", true, true, false], ["Amount", true, true, true]]);
    expect(t.rows[0]).toMatchObject({ c0: "0012", c4: 360 });
  });
  it("splits blocks at an empty row and reads quoted CSV", () => {
    const t = rowsToTables(parseCsv('\ufeffMode,Amount\r\nCash,10\r\n\r\n"Udhaar, due",Amount\r\n"Ram ""R""",5'), "Payments");
    expect(t.map((x) => [x.title, x.rows.length])).toEqual([["Payments 1", 1], ["Payments 2", 1]]);
    expect(t[1].rows[0].c0).toBe('Ram "R"');
  });
});

describe("report files", () => {
  const t: ExportTable = { title: "All sales", cols: [{ key: "d", label: "Date" }, { key: "p", label: "Party" }, { key: "a", label: "Amount", num: true, money: true, sum: true }], rows: [{ d: "2026-12-05", p: "ರಮೇಶ Ramesh", a: 1250.5 }, { d: "2026-12-06", p: null, a: 100 }] };
  const head = { shop: { name: "MAHADEV TRADERS", address: "Bidar" }, title: "Sales", period: "Dec 2026", made: "today" };
  const start = async (b: Blob) => Buffer.from(await b.arrayBuffer()).subarray(0, 4).toString();
  it("makes workbooks with and without a heading, also for an empty table", async () => {
    expect(await start(await excelBlob([t, { ...t, rows: [] }], head))).toBe("PK\u0003\u0004");
    expect(await start(await excelBlob([t]))).toBe("PK\u0003\u0004");
  });
  it("makes PDFs in the browser font and on the server", async () => {
    const f = (w: number) => readFileSync(`public/fonts/inter-pdf-${w}.ttf`).toString("base64");
    expect(await start(await pdfBlob("Sales", "Dec 2026", [t, { ...t, rows: [] }], { fonts: { regular: f(400), bold: f(700) } }))).toBe("%PDF");
    expect(await start(await pdfBlob("Sales", "Dec 2026", [t]))).toBe("%PDF");
  });
});
