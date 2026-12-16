"use client";

// A4 print of a GST document from the GST Desk: header with the shop's GSTIN, buyer, place of supply,
// lines with HSN, tax summary per HSN and rate, amount in words, bank, signatory. Uses the stored figures only.
import { useEffect, useState } from "react";
import type { GstSettings } from "@/lib/gstServer";
import { stateLabel, type DocLine } from "@/lib/gstDesk";
import { rupeesInWords } from "@/lib/amountWords";

interface PrintDoc {
  docType: string; docNo: string; date: string; status: string; cancelReason: string | null; partyName: string | null; gstin: string | null; address: string | null;
  posCode: string; interState: boolean; reverseCharge: boolean; supplyKind: string; lines: DocLine[]; taxable: number; igst: number; cgst: number; sgst: number; cess: number; total: number;
  origDocNo: string | null; origDate: string | null; noteReason: string | null; paymentMode: string | null; billNo: number | null; source: string;
}

const f2 = (n: number) => (Number(n) || 0).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const dmy = (d: string) => `${d.slice(8, 10)}-${d.slice(5, 7)}-${d.slice(0, 4)}`;

export default function GstPrint({ id }: { id: string }) {
  const [d, setD] = useState<{ doc: PrintDoc; settings: GstSettings } | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    void fetch(`/api/gst/docs/${id}`).then(async (r) => {
      const j = await r.json().catch(() => ({}));
      if (!r.ok) setErr(j.error || "Not found");
      else setD(j.data);
    });
  }, [id]);
  if (err) return <p style={{ padding: 20 }}>{err}</p>;
  if (!d) return <p style={{ padding: 20 }}>Loading…</p>;
  const { doc, settings: s } = d;
  const title = doc.docType === "CN" ? "CREDIT NOTE" : doc.docType === "DN" ? "DEBIT NOTE" : doc.supplyKind === "TAX" ? "TAX INVOICE" : "BILL OF SUPPLY";
  const groups = new Map<string, { hsn: string; pct: number; taxable: number; igst: number; cgst: number; sgst: number }>();
  for (const l of doc.lines) {
    const k = `${l.hsn}|${l.pct}`;
    const g = groups.get(k) || { hsn: l.hsn, pct: l.pct, taxable: 0, igst: 0, cgst: 0, sgst: 0 };
    g.taxable += l.taxable;
    g.igst += l.igst;
    g.cgst += l.cgst;
    g.sgst += l.sgst;
    groups.set(k, g);
  }
  return (
    <div className="gp">
      <style>{`
        @page { size: A4; margin: 8mm }
        body { background: #e9e9ec; }
        .gp { width: 210mm; min-height: 280mm; margin: 10px auto; background: #fff; color: #111; padding: 8mm; font: 12px/1.35 Arial, Helvetica, sans-serif; }
        .gp table { border-collapse: collapse; width: 100%; }
        .gp td, .gp th { border: 1px solid #000; padding: 3px 5px; vertical-align: top; }
        .gp th { background: #f1f1f1; font-size: 11px; }
        .gp .n { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
        .gp .c { text-align: center; }
        .gp h1 { margin: 0; font-size: 22px; letter-spacing: .5px; }
        .gp .bar { display: flex; gap: 8px; margin-bottom: 8px; }
        .gp .x { color: #b42318; font-weight: bold; font-size: 18px; text-align: center; border: 2px solid #b42318; padding: 4px; margin: 6px 0; }
        @media print { body { background: #fff } .gp { margin: 0; width: auto; padding: 0 } .gp .bar { display: none } }
      `}</style>
      <div className="bar">
        <button onClick={() => window.print()} style={{ padding: "8px 14px", fontSize: 14, background: "#14532d", color: "#fff", border: 0, borderRadius: 6 }}>🖨️ Print / Save as PDF</button>
        <span style={{ alignSelf: "center", color: "#555" }}>A4, margins Default, Background graphics on.</span>
      </div>
      {doc.status === "CANCELLED" && <div className="x">CANCELLED — {doc.cancelReason}</div>}
      <table>
        <tbody>
          <tr><td colSpan={2} className="c"><h1>{(s.businessName || "").toUpperCase()}</h1>{s.address}<br /><b>GSTIN: {s.gstin}</b> · State: {stateLabel(s.homeCode)}</td></tr>
          <tr><th colSpan={2} style={{ fontSize: 15, letterSpacing: 1 }}>{title}<span style={{ float: "right", fontWeight: "normal", fontSize: 11 }}>Original for Recipient / Duplicate for Supplier</span></th></tr>
          <tr>
            <td style={{ width: "50%" }}>
              <b>{doc.docType === "INV" ? "Invoice" : "Note"} No.:</b> {doc.docNo}<br />
              <b>Date:</b> {dmy(doc.date)}<br />
              {doc.origDocNo && <><b>Against invoice:</b> {doc.origDocNo}{doc.origDate ? ` dated ${dmy(doc.origDate)}` : ""}<br /></>}
              {doc.noteReason && doc.docType !== "INV" && <><b>Reason:</b> {doc.noteReason}<br /></>}
              {doc.billNo && <><b>Counter bill:</b> #{doc.billNo}<br /></>}
              <b>Reverse charge:</b> {doc.reverseCharge ? "Yes" : "No"}
            </td>
            <td>
              <b>Bill to:</b> {doc.partyName || "Cash customer"}<br />
              {doc.address && <>{doc.address}<br /></>}
              <b>GSTIN:</b> {doc.gstin || "Unregistered"}<br />
              <b>Place of supply:</b> {stateLabel(doc.posCode)}
            </td>
          </tr>
        </tbody>
      </table>
      <table style={{ marginTop: -1 }}>
        <thead><tr><th>#</th><th>Description</th><th>HSN/SAC</th><th>Qty</th><th>UQC</th><th>Taxable (₹)</th><th>GST %</th>{doc.interState ? <th>IGST</th> : <><th>CGST</th><th>SGST</th></>}<th>Amount (₹)</th></tr></thead>
        <tbody>
          {doc.lines.map((l, i) => (
            <tr key={i}>
              <td className="c">{i + 1}</td><td>{l.desc}</td><td className="c">{l.hsn}</td><td className="n">{l.qty || ""}</td><td className="c">{l.uqc}</td><td className="n">{f2(l.taxable)}</td><td className="c">{l.pct}%</td>
              {doc.interState ? <td className="n">{f2(l.igst)}</td> : <><td className="n">{f2(l.cgst)}</td><td className="n">{f2(l.sgst)}</td></>}
              <td className="n">{f2(l.taxable + l.igst + l.cgst + l.sgst + l.cess)}</td>
            </tr>
          ))}
          <tr><td colSpan={5} className="n"><b>Total</b></td><td className="n"><b>{f2(doc.taxable)}</b></td><td />{doc.interState ? <td className="n"><b>{f2(doc.igst)}</b></td> : <><td className="n"><b>{f2(doc.cgst)}</b></td><td className="n"><b>{f2(doc.sgst)}</b></td></>}<td className="n"><b>{f2(doc.total)}</b></td></tr>
        </tbody>
      </table>
      <table style={{ marginTop: -1 }}>
        <tbody>
          <tr>
            <td style={{ width: "58%" }}>
              <b>Tax summary</b>
              <table style={{ marginTop: 3 }}>
                <thead><tr><th>HSN</th><th>Taxable</th>{doc.interState ? <th>IGST</th> : <><th>CGST</th><th>SGST</th></>}</tr></thead>
                <tbody>{Array.from(groups.values()).map((g) => <tr key={`${g.hsn}${g.pct}`}><td>{g.hsn} @ {g.pct}%</td><td className="n">{f2(g.taxable)}</td>{doc.interState ? <td className="n">{f2(g.igst)}</td> : <><td className="n">{f2(g.cgst)}</td><td className="n">{f2(g.sgst)}</td></>}</tr>)}</tbody>
              </table>
              {s.bank && <p style={{ margin: "6px 0 0" }}><b>Bank:</b> {s.bank}</p>}
              {doc.paymentMode && doc.docType === "INV" && <p style={{ margin: "4px 0 0" }}><b>Payment:</b> {doc.paymentMode === "CREDIT" ? "Credit" : doc.paymentMode}</p>}
            </td>
            <td style={{ padding: 0 }}>
              <table>
                <tbody>
                  <tr><td>Taxable value</td><td className="n">₹ {f2(doc.taxable)}</td></tr>
                  {doc.interState ? <tr><td>IGST</td><td className="n">₹ {f2(doc.igst)}</td></tr> : <><tr><td>CGST</td><td className="n">₹ {f2(doc.cgst)}</td></tr><tr><td>SGST</td><td className="n">₹ {f2(doc.sgst)}</td></tr></>}
                  <tr><td style={{ fontSize: 15 }}><b>{doc.docType === "CN" ? "CREDIT AMOUNT" : "GRAND TOTAL"}</b></td><td className="n" style={{ fontSize: 15 }}><b>₹ {f2(doc.total)}</b></td></tr>
                </tbody>
              </table>
            </td>
          </tr>
          <tr><td colSpan={2}><b>Amount in words:</b> {rupeesInWords(doc.total)}</td></tr>
          <tr>
            <td style={{ fontSize: 11 }}>Certified that the particulars given above are true and correct. Subject to Bidar jurisdiction. E. &amp; O.E.</td>
            <td className="n" style={{ height: "26mm", verticalAlign: "bottom" }}>For <b>{(s.businessName || "").toUpperCase()}</b><br /><br /><br />Authorised Signatory</td>
          </tr>
        </tbody>
      </table>
    </div>
  );
}
