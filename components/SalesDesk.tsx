"use client";

// Sales invoicing (erp-architecture-plan.md, Phase 2). Build a GST invoice
// from Item masters (or free-text lines), see the CGST/SGST vs IGST split
// update live as you type, save it (server allocates the invoice number and
// re-computes GST authoritatively), and print a clean invoice.
import {postWithRetry} from "@/lib/operatorQueue";
import { useFeatures } from "@/lib/useFeatures";
import { businessDate } from "@/lib/register";
import PrintButton from "@/components/print/PrintButton";
import { useEffect, useMemo, useState } from "react";
import type {
  PurchaseBillDTO,
  SalesInvoiceDTO,
  PartyDTO,
  ItemDTO,
  BusinessSettingsDTO,
  PaymentMode,
} from "@/lib/types";
import { computeTotals, gstTreatment, type GstLineInput } from "@/lib/gst";
import { clampDiscount, type HeldDraft } from "@/lib/billDraft";
import HeldBillsPanel from "./HeldBillsPanel";
import RefundPanel from "./RefundPanel";
import HoverCard from "./HoverCard";
import InvoicePrint from "./InvoicePrint";
import { useScale } from "./ScaleProvider";
import AiTerminal from "@/components/AiTerminal";
import ChecksList from "@/components/smart/ChecksList";
import CodeScan from "@/components/smart/CodeScan";
import RateHint from "@/components/smart/RateHint";
import { rateFor, type RateCards } from "@/lib/money";
import UnknownCode from "@/components/smart/UnknownCode";
import { cleanAiLines, findItemByCode, matchParty, salesChecks } from "@/lib/smartEntry";
import { addScannedItem, applyFilledLines, blankLine, formSummary, toLite, type DraftLine } from "@/lib/smartLines";

const PAYMENT_MODES: PaymentMode[] = ["CASH", "UPI", "BANK", "CREDIT", "OTHER"];


function todayISO() {
  return businessDate(Date.now()); // India date, not UTC
}

export default function SalesDesk({
  initialInvoices,
  purchases = [],
  parties,
  items,
  settings,
  dbConnected,
}: {
  initialInvoices: SalesInvoiceDTO[];
  /** Purchase bills — for "selling below cost" checks and cost hints. */
  purchases?: PurchaseBillDTO[];
  parties: PartyDTO[];
  items: ItemDTO[];
  settings: BusinessSettingsDTO | null;
  dbConnected: boolean;
}) {
  const [invoices, setInvoices] = useState<SalesInvoiceDTO[]>(initialInvoices);
  const [showForm, setShowForm] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [printing, setPrinting] = useState<SalesInvoiceDTO | null>(null);

  const [partyId, setPartyId] = useState("");
  // Rate cards (Insights → Rate cards): fill and hint the party's price list rate.
  const [cards, setCards] = useState<RateCards | null>(null);
  const rateCardsOn = useFeatures().on("rateCards");
  useEffect(() => {
    fetch("/api/settings/app?key=rates").then((r) => r.json()).then((j) => setCards(rateCardsOn ? j.data || null : null)).catch(() => {});
  }, [rateCardsOn]);
  const [date, setDate] = useState(todayISO());
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("CASH");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<DraftLine[]>([blankLine()]);
  const [activeScaleLine, setActiveScaleLine] = useState(0);
  const [scaleAutoFill, setScaleAutoFill] = useState(true);
  const { connected: scaleConnected, selectedReading, selectedScale } = useScale();
  const [itemList, setItemList] = useState<ItemDTO[]>(items);
  const [smartMsg, setSmartMsg] = useState<string | null>(null);
  const [unknownCode, setUnknownCode] = useState<string | null>(null);
  const [heldRefresh, setHeldRefresh] = useState(0);
  const [refundFor, setRefundFor] = useState<SalesInvoiceDTO | null>(null);

  useEffect(() => {
    if (!showForm || !scaleAutoFill || !selectedReading || selectedReading.stable === false) return;
    if (!Number.isFinite(selectedReading.weight) || selectedReading.weight < 0) return;
    const qty = selectedReading.weight.toFixed(2);
    setLines((prev) => prev.map((line, index) => index === activeScaleLine ? { ...line, qty } : line));
  }, [showForm, scaleAutoFill, selectedReading, activeScaleLine]);

  const activeParties = useMemo(() => parties.filter((p) => p.active), [parties]);
  const activeItems = useMemo(() => itemList.filter((i) => i.active), [itemList]);
  const defaultGst = settings?.defaultGstRatePct ?? 5;
  const businessState = settings?.state ?? null;

  const selectedParty = activeParties.find((p) => p.id === partyId) || null;
  const treatment = gstTreatment(businessState, selectedParty?.state);

  // Live preview totals (server re-computes authoritatively on save).
  const previewInputs: GstLineInput[] = lines
    .filter((l) => (Number(l.qty) || 0) > 0)
    .map((l) => ({
      qty: Number(l.qty) || 0,
      rateInr: Number(l.rateInr) || 0,
      gstRatePct: l.gstRatePct === "" ? defaultGst : Number(l.gstRatePct) || 0,
      discountPct: clampDiscount(l.discountPct),
    }));
  const preview = computeTotals(previewInputs, treatment);

  const today = todayISO();
  const checks = useMemo(() => salesChecks({ partyId, date, lines: toLite(lines) }, { invoices, bills: purchases, today }), [partyId, date, lines, invoices, purchases, today]);

  /** AI terminal → form (never saves). */
  function handleAiFill(f: Record<string, unknown>) {
    const notes: string[] = [];
    if (typeof f.partyName === "string") {
      const m = matchParty(f.partyName, null, activeParties);
      if (m) setPartyId(m.party.id);
      else notes.push(`Customer "${f.partyName}" is not in your Parties list — add them there, then pick them above.`);
    }
    if (typeof f.date === "string") setDate(f.date);
    if (typeof f.paymentMode === "string" && PAYMENT_MODES.includes(f.paymentMode as PaymentMode)) setPaymentMode(f.paymentMode as PaymentMode);
    if (typeof f.notes === "string") setNotes((n) => (n ? `${n} · ${f.notes}` : String(f.notes)));
    const filled = cleanAiLines(f.lines);
    if (filled.length) {
      setScaleAutoFill(false); // spoken quantities must not be overwritten by the live scale
      const r = applyFilledLines(lines, filled, activeItems);
      setLines(r.lines);
      if (r.matched.length) notes.push(`Matched to your items: ${r.matched.join("; ")}.`);
      if (r.unmatched.length) notes.push(`Not in your items (kept as typed): ${r.unmatched.join(", ")}.`);
    }
    setSmartMsg(notes.join(" ") || null);
  }

  function onCode(code: string) {
    setUnknownCode(null);
    const it = findItemByCode(code, activeItems);
    if (!it) return setUnknownCode(code);
    const steady = selectedReading && selectedReading.stable !== false && Date.now() - selectedReading.receivedAt < 10000 ? selectedReading.weight : null;
    const r = addScannedItem(lines, it, { weightKg: scaleAutoFill ? steady : null });
    setLines(r.lines);
    setActiveScaleLine(r.index);
  }

  const partyName = activeParties.find((p) => p.id === partyId)?.name || "";
  function pickItem(idx: number, itemId: string) {
    setActiveScaleLine(idx);
    const item = activeItems.find((i) => i.id === itemId);
    const card = item ? rateFor(cards, partyName, item.name) : null;
    setLines((prev) =>
      prev.map((l, i) =>
        i === idx
          ? {
              ...l,
              itemId,
              name: item ? item.name : l.name,
              rateInr: !l.rateInr.trim() && card ? String(card.rate) : l.rateInr,
              hsnCode: item?.hsnCode || "",
              unit: item?.unit || l.unit,
              gstRatePct:
                item?.gstRatePct !== null && item?.gstRatePct !== undefined
                  ? String(item.gstRatePct)
                  : l.gstRatePct,
            }
          : l
      )
    );
  }

  function setLine(idx: number, patch: Partial<DraftLine>) {
    setLines((prev) => prev.map((l, i) => (i === idx ? { ...l, ...patch } : l)));
  }
  function addLine() {
    setLines((prev) => [...prev, blankLine()]);
  }
  function removeLine(idx: number) {
    setLines((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== idx)));
  }

  const formHasContent = partyId !== "" || lines.some((l) => l.name.trim() || l.qty.trim() || l.rateInr.trim());

  /** Park the bill on screen in the held list. Nothing is saved as a sale. */
  async function holdBill() {
    setError(null);
    if (!formHasContent) {
      setError("Nothing to hold yet.");
      return;
    }
    const draft: HeldDraft = { partyId, date, paymentMode, notes, lines: lines.map((l) => ({ ...l, discountPct: l.discountPct ?? "" })) };
    try {
      const res = await fetch("/api/held-bills", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ draft }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Could not hold this bill.");
        return;
      }
      resetForm();
      setHeldRefresh((n) => n + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not hold this bill.");
    }
  }

  /** Load a held draft back into the form (the panel removes it from the list). */
  function resumeHeld(draft: HeldDraft) {
    setSmartMsg(null);
    setUnknownCode(null);
    setPartyId(draft.partyId);
    setDate(draft.date);
    setPaymentMode(draft.paymentMode);
    setNotes(draft.notes);
    setLines(draft.lines.map((l) => ({ ...l })));
    setShowForm(true);
  }

  function resetForm() {
    setSmartMsg(null);
    setUnknownCode(null);
    setPartyId("");
    setDate(todayISO());
    setPaymentMode("CASH");
    setNotes("");
    setLines([blankLine()]);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!partyId) {
      setError("Choose a customer.");
      return;
    }
    const cleanLines = lines.filter((l) => (Number(l.qty) || 0) > 0 && l.name.trim());
    if (cleanLines.length === 0) {
      setError("Add at least one line with a name and quantity.");
      return;
    }
    setSaving(true);
    try {
      const res = await postWithRetry("/api/sales", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          partyId,
          date,
          paymentMode,
          notes,
          lineItems: cleanLines.map((l) => ({
            itemId: l.itemId || null,
            name: l.name.trim(),
            hsnCode: l.hsnCode || null,
            qty: Number(l.qty) || 0,
            unit: l.unit || "kg",
            rateInr: Number(l.rateInr) || 0,
            gstRatePct: l.gstRatePct === "" ? null : Number(l.gstRatePct),
            discountPct: clampDiscount(l.discountPct),
          })),
        }),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to save invoice.");
        return;
      }
      setInvoices((prev) => [json.data, ...prev]);
      resetForm();
      setShowForm(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save invoice.");
    } finally {
      setSaving(false);
    }
  }

  async function del(id: string) {
    const res = await fetch(`/api/sales/${id}`, { method: "DELETE" });
    if (res.ok) setInvoices((prev) => prev.filter((inv) => inv.id !== id));
  }

  const noParties = activeParties.length === 0;

  return (
    <div className="space-y-4">
      {!dbConnected && (
        <div className="rounded border border-amber-400 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-700 px-3 py-2 text-xs text-amber-900 dark:text-amber-200">
          Database not connected — invoices won&apos;t save yet.
        </div>
      )}
      {noParties && (
        <div className="rounded border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-700 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          Add a customer in the <strong>Parties</strong> tab first — invoices need a customer.
        </div>
      )}
      {!businessState && (
        <div className="rounded border border-amber-300 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-700 px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
          Set your business <strong>home state</strong> in Settings so CGST/SGST vs IGST is chosen
          correctly. Until then invoices default to CGST+SGST (intra-state).
        </div>
      )}

      <div className="flex items-center justify-between">
        <div className="text-sm opacity-70">
          {invoices.length} invoice{invoices.length === 1 ? "" : "s"}
        </div>
        <button
          onClick={() => setShowForm((v) => !v)}
          disabled={noParties}
          className="rounded bg-[var(--accent)] text-[var(--accent-contrast)] px-3 py-1.5 text-sm font-medium disabled:opacity-40"
        >
          {showForm ? "Cancel" : "+ New invoice"}
        </button>
      </div>

      {showForm && (
        <HeldBillsPanel refreshKey={heldRefresh} canResume={!formHasContent} onResume={resumeHeld} />
      )}

      {showForm && (
        <form onSubmit={submit} className="rounded-xl border border-black/10 dark:border-white/10 p-4 space-y-4">
          <AiTerminal
            desk="sales"
            onFill={handleAiFill}
            title="AI Terminal — speak or type the sale, or ask"
            ask={{
              desk: "sales",
              form: () => formSummary({ Customer: selectedParty?.name, Date: date, Payment: paymentMode }, lines, [`Invoice total incl. GST: ₹${preview.totalInr.toFixed(2)}`]),
            }}
          />
          {smartMsg && <div className="rounded border border-sky-300 bg-sky-50 dark:bg-sky-950/30 px-3 py-2 text-xs">{smartMsg}</div>}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="text-sm space-y-1">
              <span className="opacity-70">Customer *</span>
              <select
                value={partyId}
                onChange={(e) => setPartyId(e.target.value)}
                className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-3 py-2"
              >
                <option value="">— select —</option>
                {activeParties.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.name}
                    {p.state ? ` (${p.state})` : ""}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm space-y-1">
              <span className="opacity-70">Date</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-3 py-2"
              />
            </label>
            <label className="text-sm space-y-1">
              <span className="opacity-70">Payment</span>
              <select
                value={paymentMode}
                onChange={(e) => setPaymentMode(e.target.value as PaymentMode)}
                className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-3 py-2"
              >
                {PAYMENT_MODES.map((m) => (
                  <option key={m} value={m}>
                    {m === "CREDIT" ? "Credit (unpaid)" : m}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="text-xs opacity-70">
            Tax treatment:{" "}
            <span className="font-medium">
              {treatment === "inter" ? "Inter-state → IGST" : "Intra-state → CGST + SGST"}
            </span>
            {selectedParty?.state && businessState ? (
              <> ({businessState} → {selectedParty.state})</>
            ) : null}
          </div>

          {/* Line items */}
          <div className="space-y-2">
            <CodeScan onCode={onCode} placeholder="Scan a pack barcode / QR, or type an item code…" />
            {unknownCode && (
              <UnknownCode
                code={unknownCode}
                items={activeItems}
                onClose={() => setUnknownCode(null)}
                onLinked={(it) => {
                  setItemList((all) => all.map((x) => (x.id === it.id ? it : x)));
                  setUnknownCode(null);
                  const r = addScannedItem(lines, it);
                  setLines(r.lines);
                  setActiveScaleLine(r.index);
                }}
              />
            )}
            <div className="flex flex-wrap items-center gap-2 rounded-lg bg-black/5 dark:bg-white/5 px-3 py-2 text-xs">
              <span className={`h-2 w-2 rounded-full ${scaleConnected && selectedReading ? "bg-emerald-500" : "bg-red-500"}`} />
              <strong>Live scale</strong>
              <span className="font-mono opacity-65">{selectedScale || "not selected"}</span>
              <span className="tabular-nums font-semibold">{selectedReading ? `${selectedReading.weight.toFixed(2)} ${selectedReading.unit || "kg"}` : "No reading"}</span>
              <label className="ml-auto flex items-center gap-1.5">
                <input type="checkbox" checked={scaleAutoFill} onChange={(e) => setScaleAutoFill(e.target.checked)} />
                Auto-fill active item
              </label>
            </div>
            {lines.map((l, idx) => (
              <div key={idx} onFocus={() => setActiveScaleLine(idx)} className={`grid grid-cols-12 gap-2 items-end rounded p-1 ${scaleAutoFill && activeScaleLine === idx ? "ring-1 ring-[var(--accent)]" : ""}`}>
                <label className="col-span-12 sm:col-span-3 text-xs space-y-1">
                  <span className="opacity-60">Item</span>
                  <select
                    value={l.itemId}
                    onChange={(e) => pickItem(idx, e.target.value)}
                    className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1.5 text-sm"
                  >
                    <option value="">Free text…</option>
                    {activeItems.map((it) => (
                      <option key={it.id} value={it.id}>
                        {it.name}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="col-span-6 sm:col-span-2 text-xs space-y-1">
                  <span className="opacity-60">Name</span>
                  <input
                    value={l.name}
                    onChange={(e) => setLine(idx, { name: e.target.value })}
                    className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1.5 text-sm"
                  />
                </label>
                <label className="col-span-6 sm:col-span-1 text-xs space-y-1">
                  <span className="opacity-60">HSN</span>
                  <input
                    value={l.hsnCode}
                    onChange={(e) => setLine(idx, { hsnCode: e.target.value })}
                    className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1.5 text-sm"
                  />
                </label>
                <label className="col-span-4 sm:col-span-1 text-xs space-y-1">
                  <span className="opacity-60">Qty</span>
                  <input
                    type="number"
                    value={l.qty}
                    onChange={(e) => setLine(idx, { qty: e.target.value })}
                    className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1.5 text-sm"
                  />
                </label>
                <label className="col-span-4 sm:col-span-1 text-xs space-y-1">
                  <span className="opacity-60">Unit</span>
                  <input
                    value={l.unit}
                    onChange={(e) => setLine(idx, { unit: e.target.value })}
                    className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1.5 text-sm"
                  />
                </label>
                <label className="col-span-4 sm:col-span-1 text-xs space-y-1">
                  <span className="opacity-60">Rate ₹</span>
                  <input
                    type="number"
                    value={l.rateInr}
                    onChange={(e) => setLine(idx, { rateInr: e.target.value })}
                    className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1.5 text-sm"
                  />
                </label>
                <label className="col-span-4 sm:col-span-1 text-xs space-y-1">
                  <span className="opacity-60">GST %</span>
                  <input
                    type="number"
                    value={l.gstRatePct}
                    placeholder={String(defaultGst)}
                    onChange={(e) => setLine(idx, { gstRatePct: e.target.value })}
                    className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1.5 text-sm"
                  />
                </label>
                <label className="col-span-4 sm:col-span-1 text-xs space-y-1">
                  <span className="opacity-60">Disc %</span>
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={l.discountPct ?? ""}
                    placeholder="0"
                    onChange={(e) => setLine(idx, { discountPct: e.target.value })}
                    className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1.5 text-sm"
                  />
                </label>
                <div className="col-span-6 sm:col-span-1 text-sm text-right tabular-nums pb-1.5">
                  ₹{((Number(l.qty) || 0) * (Number(l.rateInr) || 0) * (1 - clampDiscount(l.discountPct) / 100)).toFixed(2)}
                </div>
                <div className="col-span-2 sm:col-span-1 pb-1">
                  <button
                    type="button"
                    onClick={() => removeLine(idx)}
                    className="text-xs opacity-50 hover:opacity-100"
                    title="Remove line"
                  >
                    ✕
                  </button>
                </div>
                <div className="col-span-12 -mt-1 flex flex-wrap gap-x-3">
                  <RateHint bills={invoices} line={l} partyId={partyId} label="sold" onUse={(r) => setLine(idx, { rateInr: String(r) })} />
                  {(() => {
                    const c = rateFor(cards, partyName, l.name);
                    if (!c) return null;
                    const low = Number(l.rateInr) > 0 && Number(l.rateInr) < c.rate;
                    return (
                      <button type="button" className={`text-xs underline-offset-2 hover:underline ${low ? "text-red-600 font-medium" : "opacity-70"}`} onClick={() => setLine(idx, { rateInr: String(c.rate) })} title="Use the rate card price">
                        📋 {c.from} ₹{c.rate}{low ? " — below card!" : ""}
                      </button>
                    );
                  })()}
                  <RateHint bills={purchases} line={l} label="cost" />
                </div>
              </div>
            ))}
            <button
              type="button"
              onClick={addLine}
              className="text-xs rounded border border-black/20 dark:border-white/20 px-2.5 py-1"
            >
              + Add line
            </button>
          </div>

          {/* Totals preview */}
          <div className="flex justify-end">
            <div className="w-full sm:w-72 text-sm space-y-1">
              <Row label="Subtotal" value={preview.subtotalInr} />
              {treatment === "inter" ? (
                <Row label="IGST" value={preview.igstInr} />
              ) : (
                <>
                  <Row label="CGST" value={preview.cgstInr} />
                  <Row label="SGST" value={preview.sgstInr} />
                </>
              )}
              <div className="border-t border-black/10 dark:border-white/10 pt-1">
                <Row label="Total" value={preview.totalInr} bold />
              </div>
            </div>
          </div>

          <label className="text-sm space-y-1 block">
            <span className="opacity-70">Notes</span>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-3 py-2"
            />
          </label>

          <ChecksList checks={checks} />

          {error && (
            <div className="rounded border border-red-300 bg-red-50 dark:bg-red-950/30 dark:border-red-700 px-3 py-2 text-xs text-red-800 dark:text-red-300">
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="rounded bg-[var(--accent)] text-[var(--accent-contrast)] px-4 py-2 text-sm font-medium disabled:opacity-50"
          >
            {saving ? "Saving…" : checks.some((c) => c.level === "alert") ? "Save invoice anyway" : "Save invoice"}
          </button>
          <button
            type="button"
            onClick={holdBill}
            disabled={saving || !formHasContent}
            className="ml-2 rounded border border-black/20 dark:border-white/20 px-4 py-2 text-sm disabled:opacity-40"
          >
            Hold bill
          </button>
        </form>
      )}

      {refundFor && (
        <RefundPanel
          key={refundFor.id}
          invoice={refundFor}
          onClose={() => setRefundFor(null)}
          onDone={(lineItems) => {
            setInvoices((prev) => prev.map((x) => (x.id === refundFor.id ? { ...x, lineItems } : x)));
            setRefundFor(null);
          }}
        />
      )}

      {/* Ledger */}
      <div className="flex justify-end gap-2 -mb-2"><PrintButton area="#pa-sales" label="🖨️ Print sales list" className="rounded border border-black/20 dark:border-white/20 px-3 py-1 text-sm" /></div>
      <div id="pa-sales" className="rounded-xl border border-black/10 dark:border-white/10 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left opacity-60 border-b border-black/10 dark:border-white/10">
            <tr>
              <th className="px-3 py-2">Invoice #</th>
              <th className="px-3 py-2">Date</th>
              <th className="px-3 py-2">Customer</th>
              <th className="px-3 py-2">GST</th>
              <th className="px-3 py-2 text-right">Tax</th>
              <th className="px-3 py-2 text-right">Total</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {invoices.length === 0 && (
              <tr>
                <td colSpan={7} className="px-3 py-6 text-center opacity-50">
                  No invoices yet.
                </td>
              </tr>
            )}
            {invoices.map((inv) => {
              const tax = inv.interState ? inv.igstInr : inv.cgstInr + inv.sgstInr;
              return (
                <tr key={inv.id} className="border-b border-black/5 dark:border-white/5">
                  <td className="px-3 py-2 font-medium">
                    <HoverCard
                      trigger={<button type="button" className="font-medium underline decoration-dotted underline-offset-4">{inv.invoiceNo}</button>}
                    >
                      <p className="font-semibold">#{inv.invoiceNo} · {inv.party?.name || "Walk-in"}</p>
                      <p className="text-xs opacity-70">{inv.date} · {inv.paymentMode.toLowerCase()} · {inv.interState ? "IGST" : "CGST+SGST"}</p>
                      <ul className="mt-2 space-y-1 text-xs">
                        {inv.lineItems.map((l) => (
                          <li key={l.id} className="flex justify-between gap-2">
                            <span>{l.name} × {l.qty} {l.unit}{l.returnedQty ? ` (returned ${l.returnedQty})` : ""}</span>
                            <span className="tabular-nums">₹{l.lineTotalInr.toFixed(2)}</span>
                          </li>
                        ))}
                      </ul>
                      <p className="mt-2 text-xs">Total ₹{inv.totalInr.toFixed(2)} · tax ₹{tax.toFixed(2)}</p>
                      <div className="mt-3 flex gap-2">
                        <button type="button" onClick={() => setPrinting(inv)} className="rounded-lg border border-black/15 dark:border-white/20 px-3 py-1.5 text-xs">Print</button>
                        <button type="button" onClick={() => setRefundFor(inv)} className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-contrast)]">Refund</button>
                      </div>
                    </HoverCard>
                  </td>
                  <td className="px-3 py-2">{inv.date}</td>
                  <td className="px-3 py-2">{inv.party?.name || "—"}</td>
                  <td className="px-3 py-2 text-xs">{inv.interState ? "IGST" : "CGST+SGST"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">₹{tax.toFixed(2)}</td>
                  <td className="px-3 py-2 text-right tabular-nums font-medium">
                    ₹{inv.totalInr.toFixed(2)}
                  </td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <button
                      onClick={() => setPrinting(inv)}
                      className="text-xs rounded border border-black/20 dark:border-white/20 px-2 py-1 mr-1"
                    >
                      Print
                    </button>
                    <button
                      onClick={() => setRefundFor(inv)}
                      className="text-xs rounded border border-black/20 dark:border-white/20 px-2 py-1 mr-1"
                    >
                      Refund
                    </button>
                    <button onClick={() => del(inv.id)} className="text-xs opacity-50 hover:opacity-100">
                      Delete
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {printing && (
        <InvoicePrint
          invoice={printing}
          settings={settings}
          party={activeParties.find((p) => p.id === printing.partyId) || null}
          onClose={() => setPrinting(null)}
        />
      )}
    </div>
  );
}

function Row({ label, value, bold }: { label: string; value: number; bold?: boolean }) {
  return (
    <div className={`flex justify-between ${bold ? "font-semibold" : "opacity-80"}`}>
      <span>{label}</span>
      <span className="tabular-nums">₹{value.toFixed(2)}</span>
    </div>
  );
}
