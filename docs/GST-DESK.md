# GST Desk (`/gst`) — how GST works in the app

Owner-only screen that makes Second Brain Desk the single source of GST invoice numbers and prepares every
monthly figure the CA needs to file. It does **not** file returns. Informational, not professional tax advice.

## Files
| What | Where |
|---|---|
| Rules engine (pure, tested) | `lib/gstDesk.ts`, tests `lib/__tests__/gstDesk.test.ts` |
| Hand-over workbook (Excel sheets) | `lib/gstExport.ts` |
| Issue / cancel documents, counter hook-up | `lib/gstServer.ts` |
| One month in one read (docs, GSTR-1, 3B, ITC, 2B, checks) | `lib/gstMonthServer.ts` |
| API (owner only) | `app/api/gst/{month,docs,docs/[id],settings,purchases,period}` |
| Screens | `components/gst/GstDesk.tsx`, `components/gst/GstPrint.tsx` (A4), `app/gst`, `app/gst/print/[id]` |
| Tables (additive) | `GstDoc`, `GstSeriesSeq`, `GstPeriod`, `GstPurchaseInfo`; settings in `AppSetting` key `gst` |

## Numbering
Series (prefix editable, 1–4 characters): **SC** counter tax invoices · **MT** desk / B2B invoices · **DC** day-end
consolidated · **CN** credit notes · **DN** debit notes. Number = `PREFIX/26-27/0001` (≤ 16 characters, Rule 46(b)),
restarting each financial year. Allocated atomically (`GstSeriesSeq`, advisory lock). Never edited or reused: a
mistake is **cancelled** with a reason and stays in Table 13 as cancelled. Older Sales-desk invoices (`INV-…`) are
read into the return as series **SD**.

## Counter (Weigh & Bill)
- GST switch on a bill (or Settings → "every counter bill") → `POST /api/register` carries `gstInvoice` → after the
  bill is saved the server issues the SC number (`issueCounterInvoice`) and stores it on the bill's first row
  (`details.gstDocNo`). The slip prints the SC number and "Counter bill #N".
- Editing a bill cancels its invoice and issues a new one. Cancelling a bill cancels its invoice. A return against
  an invoiced bill issues a credit note (`issueReturnNote`); deleting the return cancels it.
- A bill whose invoice sits in a **locked** month cannot be edited or cancelled at the counter (409).
- If issuing fails, the bill is still saved; the GST Desk shows it under "counter bills marked GST but without a number".

## Day summary and counter credit notes
- GST Desk → **📅 Day summary**: one day's series ranges (from / to / issued / cancelled), tax by rate (B2B / B2C)
  and by HSN, net of credit notes, plus any sales still without a GST document. Print or Excel. It is a report,
  not an invoice, and takes no number (`daySummary` in `lib/gstDesk.ts`).
- Weigh & Bill → ↩️ Return on a bill that has a tax invoice: the server issues the CN number and the counter opens
  the **credit-note slip** (`creditNoteDoc` in `lib/counterGst.ts`) to print.
- Month checks also warn about counter items with no HSN code.

## Month routine
1. Checks on the Month tab must be clear: sales with no GST document, counter bills without a number, bills changed
   after their invoice, bad GSTIN / missing HSN, purchases without ITC decision or supplier GSTIN, 2B differences.
2. Purchases / ITC: decide Eligible / Blocked 17(5) / Ineligible, reverse charge, ITC month.
3. GSTR-2B: load the portal JSON; match by supplier GSTIN + invoice number, tax to the rupee.
4. Hand over: Excel workbook (b2b, b2cl, b2cs, cdnr, cdnur, exemp, hsn(b2b), hsn(b2c), docs, invoice register,
   GSTR-3B working, purchases ITC, 2B match, checks) and a **draft** GSTR-1 JSON in the offline-tool shape.
5. After filing: enter ARNs, lock the month.

## Rules used (checked 16 Dec 2026)
- Rule 46: serial ≤ 16 chars, one or more series, unique per FY; particulars incl. HSN, place of supply.
- Unregistered buyer < ₹50,000: name/address only if asked. Day-end consolidated invoice for unregistered
  buyers who don't want an invoice (Rule 46 proviso).
- GSTR-1: Table 7 B2C others consolidated; B2C large = inter-state unregistered invoice > ₹1,00,000 (₹2.5 lakh up to
  July 2024); Table 12 HSN split B2B/B2C and Table 13 mandatory from the May 2025 period.
- ITC only for bills in GSTR-2B (Section 16(2)(aa)); reverse-charge tax paid in cash.

## Open — ask the CA (do not build around a guess)
- ₹200 limit on the day-end consolidated invoice (Section 31(3)(b), found in secondary sources only). The day-end
  invoice screen warns and needs a tick "CA confirmed".
- Rate and HSN per oil / cake / job-work charge (defaults 5%, HSN 1512 / 1508 / 1514 / 1517 / 2306).
- Job-work charges invoicing (backlog item); ITC-04 is normally the principal's return.
- E-invoice / e-way bill applicability; monthly vs QRMP; Excel vs JSON.
- GSTR-3B ITC placement of blocked credit (4A / 4B) — shown separately for the CA.

## Not built / not tested
- No direct filing, e-invoice IRN or e-way bill. No automatic 2B download.
- Not tried on the real tablet or with real data (credit-note slip and day summary included). JSON shape not yet checked in the GST offline tool.
- Counter re-print of an old GST bill uses today's item HSN/rate settings; the A4 print in the GST Desk uses the
  stored invoice figures.
