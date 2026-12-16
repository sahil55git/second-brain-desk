// GST Desk documents: issue a desk tax invoice (B2B / wholesale), a credit or debit note, a day-end
// consolidated invoice, a missing counter invoice; cancel a document (kept with a reason, number never reused).
// GET ?dayend=YYYY-MM-DD previews the day-end invoice lines.
import { NextRequest, NextResponse } from "next/server";
import type { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { isValidDate } from "@/lib/registerServer";
import { cancelDoc, issueCounterInvoice, issueDoc, itemTaxLookup, loadGstSettings, type GstSettings } from "@/lib/gstServer";
import { loadMonth } from "@/lib/gstMonthServer";
import { cleanGstin, dayEndItems, exclusiveDoc, gstinOk, inclusiveDoc, STATE_CODES, type DocMoney, type ItemTax } from "@/lib/gstDesk";
import { gstFail, ownerOnly } from "@/lib/gstRoute";

export const dynamic = "force-dynamic";

const MODES = ["CASH", "UPI", "BANK", "CREDIT", "OTHER"] as const;
const REG_UNITS: Record<string, string> = { kg: "kg", ltr: "ltr", l: "ltr", pcs: "pcs", nos: "pcs", bags: "bags", bag: "bags", box: "box" };

interface LineIn { desc?: unknown; item?: unknown; hsn?: unknown; unit?: unknown; qty?: unknown; rate?: unknown; discPct?: unknown; pct?: unknown }

function readLines(raw: unknown, taxed: boolean): { ok: true; lines: { desc: string; item?: string; hsn: string; unit: string; qty: number; rate: number; discPct: number; pct: number }[] } | { ok: false; error: string } {
  if (!Array.isArray(raw) || !raw.length || raw.length > 60) return { ok: false, error: "Add at least one line (at most 60)." };
  const out = [];
  const list = raw as LineIn[];
  for (let i = 0; i < list.length; i++) {
    const l = list[i];
    const desc = typeof l.desc === "string" ? l.desc.trim().slice(0, 80) : "";
    const hsn = typeof l.hsn === "string" ? l.hsn.trim() : "";
    const qty = Number(l.qty);
    const rate = Number(l.rate);
    const pct = taxed ? Number(l.pct) : 0;
    const discPct = Number(l.discPct) || 0;
    if (!desc) return { ok: false, error: `Line ${i + 1} needs a description.` };
    if (taxed && !/^\d{4,8}$/.test(hsn)) return { ok: false, error: `Line ${i + 1} needs an HSN / SAC code (4–8 digits).` };
    if (!(qty > 0) || !(rate > 0)) return { ok: false, error: `Line ${i + 1} needs a quantity and a rate.` };
    if (![0, 0.1, 0.25, 1, 1.5, 3, 5, 6, 7.5, 12, 18, 28, 40].includes(pct)) return { ok: false, error: `Line ${i + 1}: ${pct}% is not a GST rate.` };
    if (discPct < 0 || discPct > 100) return { ok: false, error: `Line ${i + 1}: discount must be 0–100%.` };
    out.push({ desc, ...(typeof l.item === "string" && l.item ? { item: l.item.slice(0, 60) } : {}), hsn, unit: typeof l.unit === "string" ? l.unit : "kg", qty, rate, discPct, pct });
  }
  return { ok: true, lines: out };
}

function moneyOf(lines: ReturnType<typeof readLines> & { ok: true }, inclusive: boolean, inter: boolean): DocMoney {
  return inclusive
    ? inclusiveDoc(lines.lines.map((l) => ({ ...l, amount: Math.round(l.qty * l.rate * (1 - l.discPct / 100) * 100) / 100 })), inter)
    : exclusiveDoc(lines.lines, inter);
}

function placeOf(set: GstSettings, gstin: string | null, pos: unknown): string | null {
  if (gstin) return gstin.slice(0, 2);
  const p = typeof pos === "string" ? pos.trim().slice(0, 2) : "";
  if (!p) return set.homeCode;
  return STATE_CODES[p] ? p : null;
}

export async function GET(req: NextRequest) {
  const a = await ownerOnly(req);
  if ("res" in a) return a.res;
  const date = req.nextUrl.searchParams.get("dayend");
  if (!isValidDate(date)) return NextResponse.json({ error: "dayend=YYYY-MM-DD is required" }, { status: 400 });
  try {
    const [m, taxOf] = await Promise.all([loadMonth(date.slice(0, 7)), itemTaxLookup()]);
    const rows = m.openRows.filter((r) => r.date === date);
    const d = dayEndItems(rows, taxOf);
    return NextResponse.json({ data: { date, rows: rows.length, bills: new Set(rows.map((r) => r.group)).size, items: d.items.map((it) => ({ ...it, key: it.item || it.desc })), negative: d.negative } });
  } catch (e) {
    return gstFail(e);
  }
}

export async function POST(req: NextRequest) {
  const a = await ownerOnly(req);
  if ("res" in a) return a.res;
  const user = a.user;
  const b = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const action = b.action;
  try {
    const set = await loadGstSettings();
    if (action !== "cancel" && !gstinOk(set.gstin)) return NextResponse.json({ error: "Set your own GSTIN in GST Desk → Settings before issuing GST documents." }, { status: 400 });

    // -------------------------------------------------------------- cancel
    if (action === "cancel") {
      const id = typeof b.id === "string" ? b.id : "";
      const reason = typeof b.reason === "string" ? b.reason.trim() : "";
      if (!id || reason.length < 3) return NextResponse.json({ error: "Give a reason for cancelling." }, { status: 400 });
      const out = await prisma.$transaction((tx) => cancelDoc(tx, user, id, reason));
      if (!out) return NextResponse.json({ error: "Document not found or already cancelled." }, { status: 404 });
      return NextResponse.json({ data: out });
    }

    // -------------------------------------------------------------- missing counter invoice
    if (action === "counter") {
      const firstId = typeof b.firstId === "string" ? b.firstId : "";
      const gstin = cleanGstin(typeof b.gstin === "string" ? b.gstin : null);
      if (gstin && !gstinOk(gstin)) return NextResponse.json({ error: "The customer's GSTIN is not valid." }, { status: 400 });
      const no = await issueCounterInvoice(user, firstId, { gstin, igst: b.igst === true });
      if (!no) return NextResponse.json({ error: "Counter bill not found." }, { status: 404 });
      return NextResponse.json({ data: { docNo: no } });
    }

    // -------------------------------------------------------------- day-end consolidated invoice
    if (action === "dayend") {
      const date = typeof b.date === "string" ? b.date : "";
      if (!isValidDate(date)) return NextResponse.json({ error: "Pick the day." }, { status: 400 });
      const [m, base] = await Promise.all([loadMonth(date.slice(0, 7)), itemTaxLookup()]);
      const rows = m.openRows.filter((r) => r.date === date);
      if (!rows.length) return NextResponse.json({ error: "Every sale of this day already has a GST document." }, { status: 409 });
      const over = new Map<string, ItemTax>();
      for (const o of (Array.isArray(b.overrides) ? b.overrides : []) as { key?: unknown; hsn?: unknown; pct?: unknown }[]) {
        if (typeof o.key === "string" && typeof o.hsn === "string" && Number.isFinite(Number(o.pct))) over.set(o.key, { hsn: o.hsn.trim(), pct: Number(o.pct) });
      }
      const labelBy = new Map(rows.map((r) => [r.item, r.item || r.label]));
      const taxOf = (item: string | null): ItemTax => over.get(labelBy.get(item) || "") || over.get(item || "") || base(item);
      const d = dayEndItems(rows, (item) => taxOf(item));
      for (const it of d.items) if (!/^\d{4,8}$/.test(it.hsn)) return NextResponse.json({ error: `"${it.desc}" needs an HSN code.` }, { status: 400 });
      if (!d.items.length) return NextResponse.json({ error: "Nothing to invoice: returns are larger than sales for this day." }, { status: 409 });
      const money = inclusiveDoc(d.items, false);
      const doc = await prisma.$transaction((tx) =>
        issueDoc(tx, set, user, { series: "DC", date, source: "DAYEND", money, partyName: "Cash sales (consolidated)", posCode: set.homeCode, interState: false, noteReason: d.negative.join("; ") || null, meta: { covered: rows.map((r) => r.id) } })
      );
      return NextResponse.json({ data: doc, warnings: d.negative });
    }

    // -------------------------------------------------------------- desk invoice / credit note / debit note
    if (action === "invoice" || action === "note") {
      const date = typeof b.date === "string" ? b.date : "";
      if (!isValidDate(date)) return NextResponse.json({ error: "Pick the date." }, { status: 400 });
      const supplyKind = ["TAX", "NIL", "EXEMPT", "NONGST"].includes(b.supplyKind as string) ? (b.supplyKind as string) : "TAX";
      const lines = readLines(b.lines, supplyKind === "TAX");
      if (!lines.ok) return NextResponse.json({ error: lines.error }, { status: 400 });
      const inclusive = b.priceMode === "INCL";
      let gstin = cleanGstin(typeof b.gstin === "string" ? b.gstin : null);
      let partyName = typeof b.partyName === "string" ? b.partyName.trim().slice(0, 120) : "";
      let address = typeof b.address === "string" ? b.address.trim().slice(0, 300) : "";
      let pos = placeOf(set, gstin, b.posCode);
      let orig: { docNo: string; date: string; total: number } | null = null;
      let interOverride: boolean | null = null;

      if (action === "note") {
        if (b.type !== "CN" && b.type !== "DN") return NextResponse.json({ error: "Choose credit note or debit note." }, { status: 400 });
        const reason = typeof b.reason === "string" ? b.reason.trim() : "";
        if (reason.length < 3) return NextResponse.json({ error: "Give the reason (return, rate cut, extra charge…)." }, { status: 400 });
        if (typeof b.origDocId === "string" && b.origDocId) {
          const o = await prisma.gstDoc.findUnique({ where: { id: b.origDocId } });
          if (!o || o.docType !== "INV" || o.status !== "ACTIVE") return NextResponse.json({ error: "The original invoice is not an active tax invoice." }, { status: 400 });
          orig = { docNo: o.docNo, date: o.date, total: o.total };
          gstin = o.gstin;
          partyName = o.partyName || partyName;
          address = o.address || address;
          pos = o.posCode;
          interOverride = o.interState;
        } else {
          const no = typeof b.origDocNo === "string" ? b.origDocNo.trim().slice(0, 16) : "";
          const od = typeof b.origDate === "string" ? b.origDate : "";
          if (!no || !isValidDate(od)) return NextResponse.json({ error: "Give the original invoice number and date." }, { status: 400 });
          orig = { docNo: no, date: od, total: Number(b.origTotal) || 0 };
        }
      } else if (!partyName) return NextResponse.json({ error: "Enter the buyer's name." }, { status: 400 });
      if (gstin && !gstinOk(gstin)) return NextResponse.json({ error: "The buyer's GSTIN is not valid (format or check digit)." }, { status: 400 });
      if (!pos) return NextResponse.json({ error: "Pick a valid place of supply (state)." }, { status: 400 });
      const inter = interOverride ?? pos !== set.homeCode;
      const money = moneyOf(lines, inclusive, inter);
      const mode = MODES.includes(b.paymentMode as (typeof MODES)[number]) ? (b.paymentMode as (typeof MODES)[number]) : "CASH";
      if (action === "invoice" && b.record === true && mode === "CREDIT" && !partyName) return NextResponse.json({ error: "Udhaar needs the buyer's name." }, { status: 400 });

      const doc = await prisma.$transaction(async (tx) => {
        const party = partyName ? await tx.party.findFirst({ where: { name: { equals: partyName, mode: "insensitive" } }, select: { id: true, gstin: true } }) : null;
        const d = await issueDoc(tx, set, user, {
          series: action === "note" ? (b.type as "CN" | "DN") : "MT",
          date, source: action === "note" ? "NOTE" : "DESK", money, gstin, partyName, partyId: party?.id, address, posCode: pos as string, interState: inter,
          reverseCharge: b.reverseCharge === true, supplyKind, paymentMode: action === "invoice" ? mode : null,
          origDocNo: orig?.docNo, origDate: orig?.date, origTotal: orig?.total, noteReason: typeof b.reason === "string" ? b.reason.trim().slice(0, 200) : null,
        });
        if (gstin && party && !party.gstin) await tx.party.update({ where: { id: party.id }, data: { gstin } });
        // Record the sale in the register too (cash book, udhaar, stock) — one entry, no double typing.
        if (action === "invoice" && b.record === true) {
          const gid = `gst_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
          const n = money.lines.length;
          let partyId = party?.id || null;
          if (!partyId && partyName) partyId = (await tx.party.create({ data: { name: partyName, type: "CUSTOMER", gstin, address: address || null, notes: "Added from GST Desk" }, select: { id: true } })).id;
          for (let i = 0; i < money.lines.length; i++) {
            const l = money.lines[i];
            const src = lines.lines[i];
            await tx.registerEntry.create({
              data: {
                date, kind: "SALE", item: src.item || "other", itemLabel: src.item ? null : src.desc, qty: src.qty, unit: REG_UNITS[src.unit.toLowerCase()] || null,
                rateInr: Math.round(((l.taxable + l.igst + l.cgst + l.sgst + l.cess) / src.qty) * 100) / 100, amountInr: Math.round((l.taxable + l.igst + l.cgst + l.sgst + l.cess) * 100) / 100,
                paymentMode: mode, partyName: partyName || null, partyId, notes: `GST invoice ${d.docNo}`,
                details: { split: { id: gid, i: i + 1, n, total: money.total }, bill: { line: i + 1, lines: n }, gstDocNo: d.docNo } as Prisma.InputJsonValue,
                createdByName: user.name || null,
              },
            });
          }
          await tx.gstDoc.update({ where: { id: d.id }, data: { meta: { registerGroup: gid } } });
        }
        return d;
      });
      return NextResponse.json({ data: doc }, { status: 201 });
    }
    return NextResponse.json({ error: "Unknown action." }, { status: 400 });
  } catch (e) {
    return gstFail(e);
  }
}
