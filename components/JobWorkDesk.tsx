"use client";

import PrintButton from "@/components/print/PrintButton";
import ReceiptSheet from "@/components/print/ReceiptSheet";
import { receiptTime, rupees, type ReceiptDoc } from "@/lib/receipt";
import React, { useEffect, useMemo, useState } from "react";
import { outboxSend } from "@/lib/outbox";
import type { JobWorkDayOutputDTO, JobWorkIntakeDTO } from "@/lib/types";
import { JOBWORK_LOSS_TOLERANCE_PCT, dayBalance, khaliStock, seedKgOn, uncollected } from "@/lib/jobWorkBalance";
import { businessDate } from "@/lib/register";
import {
  CAN_TYPES,
  CanKey,
  STANDARD_RATE,
  defaultPaySplit,
  advanceIsGiven,
  expectedSettlementWithRate,
} from "@/lib/calculations";
import AiTerminal from "@/components/AiTerminal";
import ScaleCapture from "@/components/smart/ScaleCapture";
import { useCustomize, visibleOrderedIds } from "@/lib/customize";
import { WIDGET_DEFS, COLUMN_DEFS } from "@/lib/desksConfig";
import HoverCard from "./HoverCard";

const JOBWORK_WIDGET_IDS = WIDGET_DEFS.jobwork.map((w) => w.id);
const JOBWORK_COLUMN_IDS = COLUMN_DEFS.jobwork.map((c) => c.id);
const TD_CLASS: Record<string, string> = {
  time: "p-2 whitespace-nowrap",
  notes: "p-2 max-w-[160px] truncate",
  actions: "p-2 whitespace-nowrap",
};

function inr(n: number | null | undefined) {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return `₹${n.toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
}

function fmtTime(iso: string) {
  // Pin the timezone so the Vercel server (UTC) and the browser (IST)
  // render the SAME string — otherwise the text differs and React throws
  // a hydration mismatch (#418/#425) that breaks interactivity.
  return new Date(iso).toLocaleString("en-IN", {
    day: "2-digit",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  });
}

// Red badge: an earlier day's entry whose oil has not been collected (not for entries older than the tracking start).
const oilAtShop = (e: JobWorkIntakeDTO) => uncollected([e], businessDate(Date.now())).length > 0;

const emptyCans: Record<CanKey, number> = { can15: 0, can5new: 0, can5old: 0 };

export default function JobWorkDesk({
  initialEntries,
  initialOutputs = [],
  dbConnected,
}: {
  initialEntries: JobWorkIntakeDTO[];
  initialOutputs?: JobWorkDayOutputDTO[];
  dbConnected: boolean;
}) {
  const [entries, setEntries] = useState<JobWorkIntakeDTO[]>(initialEntries);
  const [outputs, setOutputs] = useState<JobWorkDayOutputDTO[]>(initialOutputs);
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    // from the home-screen "Job-work in" button: /?desk=jobwork#inward lands on the intake form
    if (window.location.hash === "#inward") setTimeout(() => document.getElementById("inward")?.scrollIntoView({ block: "start" }), 400);
  }, []);
  const [rcpt, setRcpt] = useState<ReceiptDoc | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { prefs } = useCustomize();
  const visibleWidgetIds = visibleOrderedIds(JOBWORK_WIDGET_IDS, prefs.widgets.jobwork);
  const visibleColIds = visibleOrderedIds(JOBWORK_COLUMN_IDS, prefs.columns.jobwork);
  const totalCols = visibleColIds.length;

  // Intake form state
  const [customer, setCustomer] = useState("");
  const [vehicleNo, setVehicleNo] = useState("");
  const [seedKg, setSeedKg] = useState<string>("");
  const [cakeOwnership, setCakeOwnership] = useState<"SHOP" | "CUSTOMER">("SHOP");
  const [advanceOut, setAdvanceOut] = useState(true);
  const advanceGiven = cakeOwnership === "SHOP" || advanceOut;
  const [advanceCustomerInr, setAdvanceCustomerInr] = useState<string>("0");
  const [advanceAutoInr, setAdvanceAutoInr] = useState<string>("0");
  const [cans, setCans] = useState<Record<CanKey, number>>(emptyCans);
  const [notes, setNotes] = useState("");

  // Pay/Edit row state
  const [payRowId, setPayRowId] = useState<string | null>(null);
  const [payRate, setPayRate] = useState<string>("");
  const [payCustomer, setPayCustomer] = useState<string>("");
  const [payAuto, setPayAuto] = useState<string>("");
  const [editRowId, setEditRowId] = useState<string | null>(null);
  const [editState, setEditState] = useState<Partial<JobWorkIntakeDTO> | null>(null);

  async function refetch() {
    try {
      const res = await fetch("/api/job-work");
      const json = await res.json();
      if (res.ok) setEntries(json.data);
    } catch {
      // leave entries as-is; UI already shows a db-not-connected state via props
    }
  }

  const seedKgNum = parseFloat(seedKg) || 0;
  const advCustomerNum = parseFloat(advanceCustomerInr) || 0;
  const advAutoNum = parseFloat(advanceAutoInr) || 0;
  const cansForCalc = useMemo(() => {
    const out: Record<string, { qty: number; rate: number }> = {};
    (Object.keys(CAN_TYPES) as CanKey[]).forEach((key) => {
      if (cans[key] > 0) out[key] = { qty: cans[key], rate: CAN_TYPES[key].rate };
    });
    return out;
  }, [cans]);

  const previewDue = useMemo(() => {
    return expectedSettlementWithRate(
      {
        seedKg: seedKgNum,
        cakeOwnership,
        advanceGiven,
        advanceCustomerInr: advCustomerNum,
        advanceAutoInr: advAutoNum,
        cans: cansForCalc,
      },
      STANDARD_RATE[cakeOwnership]
    );
  }, [seedKgNum, cakeOwnership, advanceGiven, advCustomerNum, advAutoNum, cansForCalc]);

  // Measured cake where a day's output was recorded, the old 78% estimate otherwise.
  const khali = useMemo(() => khaliStock(entries, outputs), [entries, outputs]);

  // Today's crushing output (Spec B)
  const today = useMemo(() => businessDate(Date.now()), []);
  const todayOutput = outputs.find((o) => o.date === today) ?? null;
  const [outOil, setOutOil] = useState<string>(todayOutput ? String(todayOutput.oilKg) : "");
  const [outCake, setOutCake] = useState<string>(todayOutput ? String(todayOutput.cakeKg) : "");
  const [outMsg, setOutMsg] = useState<string | null>(null);
  const seedToday = useMemo(() => seedKgOn(entries, today), [entries, today]);
  const balance = useMemo(() => dayBalance(seedToday, parseFloat(outOil) || 0, parseFloat(outCake) || 0), [seedToday, outOil, outCake]);
  const hasOutInput = outOil.trim() !== "" || outCake.trim() !== "";

  // entries kept offline were just sent: show them
  useEffect(() => {
    const on = () => void refetch();
    window.addEventListener("outbox-sent", on);
    return () => window.removeEventListener("outbox-sent", on);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function saveOutput() {
    setOutMsg(null);
    try {
      const r = await outboxSend<{ data: JobWorkDayOutputDTO }>({ desk: "jobwork", label: `Day output ${today}: oil ${outOil || 0} kg, cake ${outCake || 0} kg`, url: "/api/job-work/output", method: "PUT", json: { date: today, oilKg: outOil, cakeKg: outCake } });
      if (r.queued) {
        setOutMsg("Saved on this device. It will be sent when the internet is back.");
        return;
      }
      const saved = r.data.data;
      if (saved) setOutputs((prev) => [saved, ...prev.filter((o) => o.date !== today)]);
      setOutMsg("Saved.");
    } catch (e) {
      setOutMsg(e instanceof Error ? e.message : "Could not save.");
    }
  }

  async function patchCollection(id: string, body: Record<string, unknown>) {
    try {
      const res = await fetch(`/api/job-work/${id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.error || "Could not update.");
        return;
      }
      setEntries((prev) => prev.map((e) => (e.id === id ? { ...e, ...json.data } : e)));
    } catch {
      setError("Could not reach the server.");
    }
  }

  const unsettledCount = useMemo(() => entries.filter((e) => !e.settled).length, [entries]);

  async function submitIntake(e: React.FormEvent) {
    e.preventDefault();
    if (!customer || seedKgNum <= 0) return;
    setLoading(true);
    setError(null);
    try {
      const r = await outboxSend<{ data: JobWorkIntakeDTO | null }>({
        desk: "jobwork",
        label: `Intake: ${customer}, ${seedKgNum} kg seed`,
        url: "/api/job-work",
        json: {
          customer,
          vehicleNo: vehicleNo || null,
          seedKg: seedKgNum,
          cakeOwnership,
          advanceGiven,
          advanceCustomerInr: advCustomerNum,
          advanceAutoInr: advAutoNum,
          cans: cansForCalc,
          notes: notes || null,
        },
      });
      {
        const saved = r.queued ? null : r.data.data;
        if (r.queued) setError("Saved on this device. It will be sent when the internet is back. It will appear in the list after that.");
        if (saved) setEntries((prev) => [saved, ...prev]);
        setCustomer("");
        setVehicleNo("");
        setSeedKg("");
        setCakeOwnership("SHOP");
        setAdvanceOut(true);
        setAdvanceCustomerInr("0");
        setAdvanceAutoInr("0");
        setCans(emptyCans);
        setNotes("");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save intake");
    } finally {
      setLoading(false);
      refetch();
    }
  }

  function handleAiFill(fields: Record<string, unknown>) {
    if (typeof fields.customer === "string") setCustomer(fields.customer);
    if (typeof fields.vehicleNo === "string") setVehicleNo(fields.vehicleNo);
    if (typeof fields.seedKg === "number") setSeedKg(String(fields.seedKg));
    if (fields.cakeOwnership === "SHOP" || fields.cakeOwnership === "CUSTOMER") {
      setCakeOwnership(fields.cakeOwnership);
    }
    if (typeof fields.advanceCustomerInr === "number") setAdvanceCustomerInr(String(fields.advanceCustomerInr));
    if (typeof fields.advanceAutoInr === "number") setAdvanceAutoInr(String(fields.advanceAutoInr));
    if (typeof fields.notes === "string") setNotes(fields.notes);
  }

  function openPayRow(entry: JobWorkIntakeDTO) {
    setEditRowId(null);
    setPayRowId(entry.id);
    const rate = STANDARD_RATE[entry.cakeOwnership];
    setPayRate(String(rate));
    const split = defaultPaySplit(entry, rate);
    setPayCustomer(split.customer.toFixed(2));
    setPayAuto(split.auto.toFixed(2));
  }

  function recomputeSplitForRate(entry: JobWorkIntakeDTO, rateStr: string) {
    const rate = parseFloat(rateStr) || STANDARD_RATE[entry.cakeOwnership];
    const split = defaultPaySplit(entry, rate);
    setPayCustomer(split.customer.toFixed(2));
    setPayAuto(split.auto.toFixed(2));
  }

  async function submitPay(entry: JobWorkIntakeDTO) {
    setLoading(true);
    setError(null);
    try {
      const r = await outboxSend<{ data: JobWorkIntakeDTO | null }>({
        desk: "jobwork",
        label: `Payment: ${entry.customer}, ${entry.seedKg} kg seed`,
        url: `/api/job-work/${entry.id}/settle`,
        json: {
          ratePerKg: parseFloat(payRate) || undefined,
          settlementCustomerInr: parseFloat(payCustomer) || 0,
          settlementAutoInr: parseFloat(payAuto) || 0,
        },
      });
      const saved = r.queued ? null : r.data.data;
      if (r.queued) setError("Saved on this device. It will be sent when the internet is back. Until then this entry still shows as not paid.");
      if (saved) setEntries((prev) => prev.map((e) => (e.id === entry.id ? saved : e)));
      setPayRowId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to record payment");
    } finally {
      setLoading(false);
      refetch();
    }
  }

  function openEditRow(entry: JobWorkIntakeDTO) {
    setPayRowId(null);
    setEditRowId(entry.id);
    setEditState({ ...entry });
  }

  async function submitEdit(entry: JobWorkIntakeDTO) {
    if (!editState) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/job-work/${entry.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editState),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json.error || "Failed to save edit");
      } else {
        setEntries((prev) => prev.map((e) => (e.id === entry.id ? json.data : e)));
        setEditRowId(null);
        setEditState(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save edit");
    } finally {
      setLoading(false);
      refetch();
    }
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[380px_1fr]">
      {rcpt && <ReceiptSheet doc={rcpt} onClose={() => setRcpt(null)} />}
      {/* Form panel */}
      <div className="rounded-xl border border-black/10 dark:border-white/10 p-4">
        <h2 id="inward" className="font-semibold mb-3">New intake</h2>
        <AiTerminal desk="jobwork" onFill={handleAiFill} title="AI Terminal — New intake" ask={{ desk: "jobwork", form: () => `Customer: ${customer || "?"}; vehicle ${vehicleNo || "-"}; seed ${seedKg || "?"} kg; cake kept by ${cakeOwnership}` }} />
        <form onSubmit={submitIntake} className="space-y-3 text-sm">
          <div>
            <label className="block mb-1 opacity-70">Customer</label>
            <input
              required
              value={customer}
              onChange={(e) => setCustomer(e.target.value)}
              className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1.5"
              placeholder="e.g. Ramesh Patil"
            />
          </div>
          <div>
            <label className="block mb-1 opacity-70">Auto / vehicle no. (optional)</label>
            <input
              value={vehicleNo}
              onChange={(e) => setVehicleNo(e.target.value)}
              className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1.5"
              placeholder="e.g. KA-38-A-1234"
            />
          </div>
          <div>
            <label className="block mb-1 opacity-70">Seed (kg)</label>
            <input
              required
              type="number"
              min="0.1"
              step="0.1"
              value={seedKg}
              onChange={(e) => setSeedKg(e.target.value)}
              className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1.5"
            />
            <div className="mt-1">
              <ScaleCapture compact label="Use scale weight" onUse={(kg) => setSeedKg(String(kg))} />
            </div>
          </div>
          <div>
            <label className="block mb-1 opacity-70">Who keeps the cake?</label>
            <div className="flex gap-3">
              <label className="flex items-center gap-1.5">
                <input
                  type="radio"
                  checked={cakeOwnership === "SHOP"}
                  onChange={() => setCakeOwnership("SHOP")}
                />
                Shop keeps cake (₹6/kg to customer)
              </label>
            </div>
            <div className="flex gap-3 mt-1">
              <label className="flex items-center gap-1.5">
                <input
                  type="radio"
                  checked={cakeOwnership === "CUSTOMER"}
                  onChange={() => setCakeOwnership("CUSTOMER")}
                />
                Customer keeps cake (₹10/kg from customer)
              </label>
            </div>
          </div>
          {cakeOwnership === "CUSTOMER" && (
            <label className="block">
              ↔ Advance direction / ಮುಂಗಡ
              <select className="block w-full rounded border p-2 bg-transparent" value={advanceOut ? "out" : "in"} onChange={e => setAdvanceOut(e.target.value === "out")}>
                <option value="out">↗ Shop paid out / ಕೊಟ್ಟದ್ದು</option>
                <option value="in">↙ Shop received / ಪಡೆದದ್ದು</option>
              </select>
            </label>
          )}
          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block mb-1 opacity-70">{advanceGiven ? "Advance to customer" : "Advance from customer"} (₹)</label>
              <input
                type="number"
                min="0"
                value={advanceCustomerInr}
                onChange={(e) => setAdvanceCustomerInr(e.target.value)}
                className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1.5"
              />
            </div>
            <div>
              <label className="block mb-1 opacity-70">{advanceGiven ? "Advance to auto" : "Advance from auto"} (₹)</label>
              <input
                type="number"
                min="0"
                value={advanceAutoInr}
                onChange={(e) => setAdvanceAutoInr(e.target.value)}
                className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1.5"
              />
            </div>
          </div>
          <div>
            <label className="block mb-1 opacity-70">Oil cans taken</label>
            <div className="space-y-1">
              {(Object.keys(CAN_TYPES) as CanKey[]).map((key) => (
                <div key={key} className="flex items-center gap-2">
                  <span className="w-40 opacity-80">
                    {CAN_TYPES[key].label} (₹{CAN_TYPES[key].rate})
                  </span>
                  <input
                    type="number"
                    min="0"
                    value={cans[key]}
                    onChange={(e) =>
                      setCans((prev) => ({ ...prev, [key]: parseInt(e.target.value) || 0 }))
                    }
                    className="w-20 rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1"
                  />
                </div>
              ))}
            </div>
          </div>
          <div>
            <label className="block mb-1 opacity-70">Notes (optional)</label>
            <input
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="w-full rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1.5"
            />
          </div>

          <div className="rounded bg-black/5 dark:bg-white/5 px-3 py-2 text-xs">
            Expected settlement at standard rate: <strong>{inr(previewDue)}</strong>
          </div>

          {error && <div className="text-red-600 text-xs">{error}</div>}
          {!dbConnected && (
            <div className="text-amber-700 dark:text-amber-400 text-xs">
              Database not connected — this will fail to save until DATABASE_URL is set.
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            className="w-full rounded bg-[var(--accent)] text-[var(--accent-contrast)] py-2 font-medium disabled:opacity-50"
          >
            {loading ? "Saving…" : "Log intake"}
          </button>
        </form>
      </div>

      {/* Ledger panel */}
      <div>
        <div className="mb-3 rounded-xl border border-black/10 dark:border-white/10 p-3 text-sm">
          <div className="font-semibold mb-2">Today&apos;s crushing output</div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="block">
              <span className="block text-xs opacity-60">Oil kg</span>
              <input type="number" inputMode="decimal" min="0" step="0.1" value={outOil} onChange={(e) => setOutOil(e.target.value)} className="w-28 rounded border border-black/15 dark:border-white/20 bg-transparent px-2 py-1" />
            </label>
            <label className="block">
              <span className="block text-xs opacity-60">Cake kg</span>
              <input type="number" inputMode="decimal" min="0" step="0.1" value={outCake} onChange={(e) => setOutCake(e.target.value)} className="w-28 rounded border border-black/15 dark:border-white/20 bg-transparent px-2 py-1" />
            </label>
            <button type="button" onClick={saveOutput} disabled={!hasOutInput} className="rounded bg-[var(--accent)] text-[var(--accent-contrast)] px-3 py-1.5 font-medium disabled:opacity-50">
              Save
            </button>
            {outMsg && <span className="text-xs opacity-70">{outMsg}</span>}
          </div>
          <div className={`mt-2 text-xs ${hasOutInput && balance.flag ? "text-red-600 dark:text-red-400 font-semibold" : "opacity-70"}`}>
            Seed in today {balance.seedKg} kg · Oil + cake out {balance.outKg} kg
            {hasOutInput && seedToday > 0 && (
              <>
                {" "}· {balance.lossKg >= 0 ? "Loss" : "Gain"} {Math.abs(balance.lossKg)} kg ({Math.abs(balance.lossPct)}%)
                {balance.flag && ` — over ${JOBWORK_LOSS_TOLERANCE_PCT}%, check the weights`}
              </>
            )}
          </div>
        </div>
        <div className="flex gap-3 mb-3">
          {(() => {
            const widgetNodes: Record<string, React.ReactNode> = {
              khali: (
                <div className="rounded-lg border border-black/10 dark:border-white/10 px-3 py-2 text-sm">
                  <div className="opacity-60 text-xs">Khali (cake) stock</div>
                  <div className="font-semibold">{khali.totalKg.toFixed(1)} kg</div>
                  {khali.estimateKg > 0 && (
                    <div className="opacity-60 text-xs">
                      {khali.measuredKg.toFixed(1)} measured + {khali.estimateKg.toFixed(1)} estimate
                    </div>
                  )}
                </div>
              ),
              unsettled: (
                <div className="rounded-lg border border-black/10 dark:border-white/10 px-3 py-2 text-sm">
                  <div className="opacity-60 text-xs">Unsettled entries</div>
                  <div className="font-semibold">{unsettledCount}</div>
                </div>
              ),
            };
            return visibleWidgetIds.map((id) => <React.Fragment key={id}>{widgetNodes[id]}</React.Fragment>);
          })()}
        </div>

        <div className="flex justify-end gap-2 -mb-2"><PrintButton area="#pa-jobwork" label="🖨️ Print job-work list" className="rounded border border-black/20 dark:border-white/20 px-3 py-1 text-sm" /></div>
        <div id="pa-jobwork" className="overflow-x-auto rounded-xl border border-black/10 dark:border-white/10">
          <table className="w-full text-sm">
            <thead className="bg-black/5 dark:bg-white/5 text-left">
              <tr>
                {visibleColIds.map((id) => (
                  <th key={id} className="p-2">
                    {COLUMN_DEFS.jobwork.find((c) => c.id === id)?.label ?? id}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 && (
                <tr>
                  <td colSpan={totalCols} className="p-4 text-center opacity-60">
                    No entries yet.
                  </td>
                </tr>
              )}
              {entries.map((entry) => {
                const due = expectedSettlementWithRate(entry, STANDARD_RATE[entry.cakeOwnership]);
                const cansCharge = entry.cans
                  ? Object.values(entry.cans).reduce((s, c) => s + c.qty * c.rate, 0)
                  : 0;
                const cells: Record<string, React.ReactNode> = {
                  time: fmtTime(entry.createdAt),
                  customer: (
                    <>
                      <HoverCard
                        trigger={<button type="button" className="text-left underline decoration-dotted underline-offset-4">{entry.customer}</button>}
                      >
                        <p className="font-semibold">{entry.customer}</p>
                        <p className="text-xs opacity-70">{entry.seedKg} kg · {entry.vehicleNo || "no vehicle"} · cake {entry.cakeOwnership === "SHOP" ? "shop" : "customer"}</p>
                        <ul className="mt-2 space-y-1 text-xs">
                          <li>Status: {entry.settled ? "paid" : `due ${inr(due)}`}</li>
                          {entry.advanceCustomerInr > 0 && <li>Advance (customer): ₹{entry.advanceCustomerInr}</li>}
                          {cansCharge > 0 && <li>Cans: ₹{cansCharge}</li>}
                          {entry.notes && <li>Note: {entry.notes}</li>}
                        </ul>
                        <div className="mt-3 flex gap-2">
                          {!entry.settled && (
                            <button type="button" onClick={() => openPayRow(entry)} className="rounded-lg bg-[var(--accent)] px-3 py-1.5 text-xs font-semibold text-[var(--accent-contrast)]">Pay</button>
                          )}
                          <button type="button" onClick={() => openEditRow(entry)} className="rounded-lg border border-black/15 dark:border-white/20 px-3 py-1.5 text-xs">Edit</button>
                          <button
                            type="button"
                            className="rounded-lg border border-black/15 dark:border-white/20 px-3 py-1.5 text-xs"
                            onClick={() =>
                              setRcpt({
                                title: entry.settled ? "JOB-WORK SETTLED" : "JOB-WORK CHALLAN",
                                no: entry.id.slice(-6).toUpperCase(),
                                when: receiptTime(entry.createdAt),
                                party: entry.customer,
                                rows: [
                                  { name: "Seed received for crushing", detail: `Cake: ${entry.cakeOwnership === "SHOP" ? "shop keeps" : "customer takes"}${entry.vehicleNo ? ` · Vehicle ${entry.vehicleNo}` : ""}`, amount: `${entry.seedKg} kg` },
                                  ...(entry.advanceCustomerInr > 0 ? [{ name: entry.cakeOwnership === "SHOP" || advanceIsGiven(entry) ? "Advance to customer" : "Advance paid by customer", amount: rupees(entry.advanceCustomerInr) }] : []),
                                  ...(entry.advanceAutoInr > 0 ? [{ name: entry.cakeOwnership === "SHOP" || advanceIsGiven(entry) ? "Advance to auto" : "Advance from auto", amount: rupees(entry.advanceAutoInr) }] : []),
                                  ...(cansCharge > 0 ? [{ name: "Cans", amount: rupees(cansCharge) }] : []),
                                ],
                                totals: entry.settled ? [{ label: "SETTLED", value: rupees(entry.settlementAmountInr ?? 0), strong: true }] : [{ label: "DUE (estimate)", value: rupees(due), strong: true }],
                                notes: [entry.notes ?? "", "Job work under GST Section 143"].filter(Boolean),
                              })
                            }
                          >
                            🧾 Receipt
                          </button>
                        </div>
                      </HoverCard>
                      {entry.advanceCustomerInr > 0 && (
                        <span className="opacity-60"> (adv ₹{entry.advanceCustomerInr})</span>
                      )}
                      {cansCharge > 0 && <span className="opacity-60"> (cans ₹{cansCharge})</span>}
                    </>
                  ),
                  vehicle: (
                    <>
                      {entry.vehicleNo || "—"}
                      {entry.advanceAutoInr > 0 && (
                        <span className="opacity-60"> (adv ₹{entry.advanceAutoInr})</span>
                      )}
                    </>
                  ),
                  seed: entry.seedKg,
                  cake: entry.cakeOwnership === "SHOP" ? "Shop" : "Customer",
                  notes: entry.notes || "—",
                  status: (
                    <>
                      {entry.settled ? (
                        <span className="text-green-700 dark:text-green-400 font-medium">Paid</span>
                      ) : (
                        <span className="text-[var(--accent-ink)] font-medium">Due {inr(due)}</span>
                      )}
                      <label className="mt-1 flex items-center gap-1 text-xs">
                        <input
                          type="checkbox"
                          checked={!!entry.oilCollectedAt}
                          onChange={(e) => patchCollection(entry.id, { oilCollected: e.target.checked })}
                        />
                        Oil collected
                      </label>
                      {!entry.oilCollectedAt && (
                        <input
                          type="text"
                          maxLength={80}
                          defaultValue={entry.oilHeldTag ?? ""}
                          placeholder="Tag / where kept"
                          onBlur={(e) => {
                            if (e.target.value.trim() !== (entry.oilHeldTag ?? "")) patchCollection(entry.id, { oilHeldTag: e.target.value });
                          }}
                          className="mt-1 w-32 rounded border border-black/15 dark:border-white/20 bg-transparent px-1 py-0.5 text-xs"
                        />
                      )}
                      {oilAtShop(entry) && (
                        <span className="mt-1 inline-block rounded bg-red-500/15 px-1.5 py-0.5 text-xs font-semibold text-red-700 dark:text-red-400">
                          Oil still at shop
                        </span>
                      )}
                    </>
                  ),
                  actions: (
                    <>
                      {!entry.settled && (
                        <button
                          onClick={() => openPayRow(entry)}
                          className="text-[var(--accent-ink)] underline mr-2"
                        >
                          Pay
                        </button>
                      )}
                      <button onClick={() => openEditRow(entry)} className="underline opacity-80">
                        Edit
                      </button>
                    </>
                  ),
                };
                return (
                  <React.Fragment key={entry.id}>
                    <tr className="border-t border-black/5 dark:border-white/5 align-top">
                      {visibleColIds.map((id) => (
                        <td
                          key={id}
                          className={TD_CLASS[id] ?? "p-2"}
                          title={id === "notes" ? entry.notes || "" : undefined}
                        >
                          {cells[id]}
                        </td>
                      ))}
                    </tr>
                    {payRowId === entry.id && (
                      <tr className="bg-amber-50 dark:bg-amber-950/30">
                        <td colSpan={totalCols} className="p-3">
                          <div className="flex flex-wrap items-end gap-3 text-xs">
                            <div>
                              <label className="block mb-1 opacity-70">Rate override (₹/kg)</label>
                              <input
                                value={payRate}
                                onChange={(e) => {
                                  setPayRate(e.target.value);
                                  recomputeSplitForRate(entry, e.target.value);
                                }}
                                className="w-24 rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1"
                              />
                            </div>
                            {entry.cakeOwnership === "SHOP" ? (
                              <>
                                <div>
                                  <label className="block mb-1 opacity-70">To customer (₹)</label>
                                  <input
                                    value={payCustomer}
                                    onChange={(e) => setPayCustomer(e.target.value)}
                                    className="w-28 rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1"
                                  />
                                </div>
                                <div>
                                  <label className="block mb-1 opacity-70">To auto (₹)</label>
                                  <input
                                    value={payAuto}
                                    onChange={(e) => setPayAuto(e.target.value)}
                                    className="w-28 rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1"
                                  />
                                </div>
                              </>
                            ) : (
                              <div>
                                <label className="block mb-1 opacity-70">Amount (₹, customer pays shop)</label>
                                <input
                                  value={payCustomer}
                                  onChange={(e) => setPayCustomer(e.target.value)}
                                  className="w-28 rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1"
                                />
                              </div>
                            )}
                            <button
                              onClick={() => submitPay(entry)}
                              disabled={loading}
                              className="rounded bg-[var(--accent)] text-[var(--accent-contrast)] px-3 py-1.5 font-medium disabled:opacity-50"
                            >
                              Save payment
                            </button>
                            <button onClick={() => setPayRowId(null)} className="underline opacity-70">
                              Cancel
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                    {editRowId === entry.id && editState && (
                      <tr className="bg-black/5 dark:bg-white/5">
                        <td colSpan={totalCols} className="p-3">
                          <div className="flex flex-wrap items-end gap-3 text-xs">
                            <div>
                              <label className="block mb-1 opacity-70">Customer</label>
                              <input
                                value={editState.customer ?? ""}
                                onChange={(e) =>
                                  setEditState((s) => ({ ...s, customer: e.target.value }))
                                }
                                className="w-36 rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1"
                              />
                            </div>
                            <div>
                              <label className="block mb-1 opacity-70">Auto/Vehicle</label>
                              <input
                                value={editState.vehicleNo ?? ""}
                                onChange={(e) =>
                                  setEditState((s) => ({ ...s, vehicleNo: e.target.value }))
                                }
                                className="w-32 rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1"
                              />
                            </div>
                            <div>
                              <label className="block mb-1 opacity-70">Seed kg</label>
                              <input
                                type="number"
                                value={editState.seedKg ?? 0}
                                onChange={(e) =>
                                  setEditState((s) => ({ ...s, seedKg: parseFloat(e.target.value) || 0 }))
                                }
                                className="w-20 rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1"
                              />
                            </div>
                            <div>
                              <label className="block mb-1 opacity-70">Notes</label>
                              <input
                                value={editState.notes ?? ""}
                                onChange={(e) => setEditState((s) => ({ ...s, notes: e.target.value }))}
                                className="w-40 rounded border border-black/20 dark:border-white/20 bg-transparent px-2 py-1"
                              />
                            </div>
                            <button
                              onClick={() => submitEdit(entry)}
                              disabled={loading}
                              className="rounded bg-[var(--accent)] text-[var(--accent-contrast)] px-3 py-1.5 font-medium disabled:opacity-50"
                            >
                              Save
                            </button>
                            <button
                              onClick={() => {
                                setEditRowId(null);
                                setEditState(null);
                              }}
                              className="underline opacity-70"
                            >
                              Cancel
                            </button>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
