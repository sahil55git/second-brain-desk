import { paise, priceInr, roundInr } from "@/lib/inr";
import { gate, restricted, unavailable } from "@/lib/staffGate";
import { parseCounterConfig } from "@/lib/counterConfig";
import { billRows, checkRefund, postingLock } from "@/lib/posting";
import { writeAudit } from "@/lib/auditServer";
import { businessDate } from "@/lib/register";
// Quick Register — GET the day bundle, POST a new entry.
import { NextRequest, NextResponse } from "next/server";
import { prisma, safeDbCall } from "@/lib/db";
import { getUser, isValidDate, loadConfig, loadDay, saveConfig } from "@/lib/registerServer";
import { nextBillNo } from "@/lib/counterSeq";
import { cancelCounterInvoice, counterInvoiceLocked, issueCounterInvoice, issueReturnNote, loadGstSettings } from "@/lib/gstServer";
import { gstinOk } from "@/lib/gstDesk";
import { accessFor } from "@/lib/accessServer";
import { kindToFn, visibleEntries, withoutCostRates } from "@/lib/access";
import { ALL_KINDS, KIND_SIDE, allocateBill, channelToMode, learnItem, normalizeBillLines, normalizeFreshCrush, normalizeSplit, rateKey, type BillLine, type RegisterKind } from "@/lib/register";

export const dynamic = "force-dynamic";

export async function GET(req: NextRequest) {
  const date = req.nextUrl.searchParams.get("date");
  if (!isValidDate(date)) {
    return NextResponse.json({ error: "date=YYYY-MM-DD is required" }, { status: 400 });
  }
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const result = await safeDbCall(() => loadDay(date));
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 503 });
  if (user.isOwner) return NextResponse.json({ data: result.data });
  // Staff: what the profile hides (other users' entries, rates) is removed here, not on screen.
  const acc = await accessFor(user.username);
  if (!acc) return unavailable();
  if (!acc.active) return NextResponse.json({ error: "Login disabled." }, { status: 403 });
  const perms = acc.perms;
  const data = result.data as { entries?: Array<Record<string, unknown>>; config?: { rates?: Record<string, number> } };
  if (Array.isArray(data.entries)) {
    const config = data.config ? { ...data.config, rates: withoutCostRates(data.config.rates, perms) } : data.config;
    const entries = visibleEntries(data.entries, perms, user.name);
    return NextResponse.json({ data: { ...data, config: { ...config, ...(perms.hide.totals ? { openings: {} } : {}) }, entries,
      ...(perms.hide.totals ? { opening: { value: 0, source: "none" }, systemCashNow: 0, tallies: { AFTERNOON: null, NIGHT: null } } : {}),
      ...(!perms.fn.jobwork ? { jobWork: [], jwEvents: [], jwUpiEvents: [], khaliKg: 0 } : {}),
    } });
  }
  return NextResponse.json({ data: result.data });
}

import { needsApproval, staffLimit } from "@/lib/approval";
import { sendToOwners } from "@/lib/bot/push";

const MODES = ["CASH", "UPI", "BANK", "CREDIT", "OTHER"] as const;
const UNITS = ["kg", "ltr", "bags", "pcs", "box"];

// Replaying a saved sale must never create a second invoice.
function replay(data: { details: unknown }) {
  const gstDocNo = (data.details as { gstDocNo?: unknown } | null)?.gstDocNo;
  return NextResponse.json({ data, duplicate: true, ...(typeof gstDocNo === "string" && gstDocNo ? { gstDocNo } : {}) });
}

export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const body = await req.json().catch(() => ({}));
  if (body.counterUser !== undefined && (!user.username || body.counterUser !== user.username)) {
    return NextResponse.json({ error: "Sign in as the original counter operator." }, { status: 401 });
  }
  const kind = body.kind as RegisterKind;
  const replaces = typeof body.replaces === "string" ? body.replaces : "";
  if (body.replaces !== undefined && (!replaces || kind !== "SALE" || body.counterBill !== true)) {
    return NextResponse.json({ error: "Invalid bill replacement." }, { status: 400 });
  }
  if (!ALL_KINDS.includes(kind)) {
    return NextResponse.json({ error: "Unknown entry type" }, { status: 400 });
  }
  const denied = await gate(user, [kindToFn(kind), ...(replaces ? ["correct" as const] : []), ...(kind === "SALE_RETURN" ? ["refund" as const] : [])], replaces ? "cancel" : undefined);
  if (denied) return denied;
  // an entry kept offline and sent again: already saved → answer with the saved one
  const clientId = typeof body.clientId === "string" && /^c[a-z0-9]{6,30}$/.test(body.clientId) ? body.clientId : null;
  if (body.counterUser !== undefined && (!clientId || kind !== "SALE" || body.counterBill !== true)) {
    return NextResponse.json({ error: "Invalid counter ticket." }, { status: 400 });
  }
  if (body.counterHoldId !== undefined && (!body.counterUser || typeof body.counterHoldId !== "string" ||
      !body.counterHoldId || typeof body.counterDevice !== "string" || !body.counterDevice || replaces)) {
    return NextResponse.json({ error: "Invalid held bill." }, { status: 400 });
  }
  if (clientId) {
    const dup = await safeDbCall(() => prisma.registerEntry.findFirst({ where: { details: { path: ["clientId"], equals: clientId } } }));
    if (dup.ok && dup.data) return replay(dup.data);
  }
  if (!isValidDate(body.date)) {
    return NextResponse.json({ error: "date=YYYY-MM-DD is required" }, { status: 400 });
  }
  const amount = roundInr(Number(body.amountInr));
  if (!Number.isFinite(amount) || amount <= 0 || amount > 10_000_000) {
    return NextResponse.json({ error: "Amount must be a positive number" }, { status: 400 });
  }
  // Fresh crush sale must carry valid production numbers (seed -> oil -> cake).
  const details = kind === "FRESH_CRUSH" ? normalizeFreshCrush(body.details) : null;
  // An udhaar receipt can be tied to one credit bill. The bill must exist and be on credit.
  let linkDetails: { invoiceId: string } | null = null;
  if (kind === "UDHAAR_IN" && typeof body.invoiceId === "string" && body.invoiceId) {
    const inv = await safeDbCall(() => prisma.salesInvoice.findUnique({ where: { id: body.invoiceId }, select: { id: true, paymentMode: true } }));
    if (!inv.ok) return NextResponse.json({ error: inv.error }, { status: 503 });
    if (!inv.data || inv.data.paymentMode !== "CREDIT") {
      return NextResponse.json({ error: "That bill is not a credit bill." }, { status: 400 });
    }
    linkDetails = { invoiceId: inv.data.id };
  }
  if (kind === "FRESH_CRUSH" && !details) {
    return NextResponse.json(
      { error: "Check seed kg, oil kg, extra-to-tank and cake: the numbers don't add up." },
      { status: 400 }
    );
  }
  // Split payment (sales only): one row per payment channel, all linked.
  let splitParts: ReturnType<typeof normalizeSplit> | null = null;
  if ((kind === "SALE" || kind === "FRESH_CRUSH") && Array.isArray(body.splits) && body.splits.length > 1) {
    splitParts = normalizeSplit(amount, body.splits);
    if (!splitParts.ok) return NextResponse.json({ error: splitParts.error }, { status: 400 });
    if (splitParts.parts.some((p) => p.channel === "CREDIT") && !(typeof body.partyName === "string" && body.partyName.trim())) {
      return NextResponse.json({ error: "Enter the customer's name for the udhaar part." }, { status: 400 });
    }
  }
  // Multi-item bill (sale / purchase): several item lines, one payment.
  let billLines: BillLine[] | null = null;
  if ((kind === "SALE" || kind === "SALE_RETURN" || kind === "PURCHASE") && body.totalSale !== true && Array.isArray(body.lines) && body.lines.length > 1) {
    const nb = normalizeBillLines(body.lines);
    if (!nb.ok) return NextResponse.json({ error: nb.error }, { status: 400 });
    const sum = nb.lines.reduce((a, l) => a + paise(l.amount), 0);
    if (sum !== paise(amount)) {
      return NextResponse.json({ error: `Items add up to ₹${sum / 100} but the bill is ₹${amount}` }, { status: 400 });
    }
    billLines = nb.lines;
  }
  const side = KIND_SIDE[kind];
  // A return points at the counter bill it came from; refunds cannot exceed what that bill was.
  const returnOf = kind === "SALE_RETURN" && Number.isInteger(Number(body.returnOf)) && Number(body.returnOf) > 0 ? Number(body.returnOf) : null;
  if (kind === "SALE_RETURN") {
    if (body.paymentMode === "CREDIT" && !(typeof body.partyName === "string" && body.partyName.trim())) {
      return NextResponse.json({ error: "A return against udhaar needs the customer's name." }, { status: 400 });
    }
    if (body.returnOf != null && !returnOf) return NextResponse.json({ error: "Invalid bill number." }, { status: 400 });
  }
  // A sale taken fully on the owner's personal PhonePe: mode OTHER + channel tag.
  const ownerPhonePe = (kind === "SALE" || kind === "FRESH_CRUSH") && body.payChannel === "OWNER_PHONEPE";
  const mode = ownerPhonePe ? "OTHER" : side === "oth" ? "CASH" : MODES.includes(body.paymentMode) ? body.paymentMode : "CASH";
  const qty = Number(body.qty);
  const rate = Number(body.rateInr);
  const unit = UNITS.includes(body.unit) ? body.unit : null;
  const partyName = typeof body.partyName === "string" && body.partyName.trim() ? body.partyName.trim().slice(0, 120) : null;
  const notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim().slice(0, 500) : null;
  const totalSale = kind === "SALE" && body.totalSale === true;
  let item: string | null = !totalSale && typeof body.item === "string" ? body.item.slice(0, 60) : null;
  const itemLabel: string | null =
    !totalSale && typeof body.itemLabel === "string" && body.itemLabel.trim() ? body.itemLabel.trim().slice(0, 80) : null;

  // Money out above the staff limit, and any owner draw entered by staff, waits for the owner's OK
  // (SOP daily closing). The entry is saved and counted in the cash either way.
  let pendingOk = false;
  if (!user.isOwner && (kind === "EXPENSE" || kind === "PAYMENT" || kind === "OWNER_DRAW")) {
    const lim = await safeDbCall(() => prisma.appSetting.findUnique({ where: { key: "approvals" } }));
    if (!lim.ok) return unavailable();
    pendingOk = needsApproval(kind, amount, false, staffLimit(lim.data?.data));
  }

  if (!user.isOwner && body.counterBill === true && kind === "SALE") {
    const setting = await safeDbCall(() => prisma.appSetting.findUnique({ where: { key: "counter" } }));
    if (!setting.ok) return unavailable();
    const cfg = parseCounterConfig(setting.data?.data, []);
    const credit = mode === "CREDIT" || (splitParts?.ok && splitParts.parts.some(p => p.channel === "CREDIT"));
    if (credit && cfg.staffLocks.includes("udhaar")) return restricted(user, "Counter credit locked");
    const gross = (billLines ?? [{ qty, rate }]).reduce((sum,l) => sum + paise(priceInr(Number(l.qty), Number(l.rate))), 0);
    const limit = cfg.staffLocks.includes("discount") ? 0 : cfg.staffDiscMaxPct;
    // A permitted final round-off uses the same nearest-rupee rule as billSum.
    const minimum = Math.round(gross * (1 - limit/100));
    const charged = paise(amount);
    if (!Number.isFinite(gross) || gross <= 0 || (charged < minimum && charged !== Math.round(minimum / 100) * 100))
      return restricted(user, "Counter rate or discount outside permitted range");
  }

  // Counter bills may carry a goods hand-over mark (given now / held until the money is checked).
  const trackInit = body.counterBill === true && kind === "SALE" && (body.handover === "HELD" || body.handover === "GIVEN") ? { handover: body.handover as string, handedAt: body.handover === "GIVEN" ? new Date().toISOString() : undefined, ...(body.handover === "HELD" && body.cashWait === true ? { cashWait: true } : {}), ...(body.handover === "HELD" && body.cashWait === true && body.payPending === true ? { payPending: true } : {}) } : null;
  // GST tax invoice for a counter bill (GST Desk): checked before anything is saved.
  const gstAsk = body.counterBill === true && kind === "SALE" && body.gstInvoice && typeof body.gstInvoice === "object" ? (body.gstInvoice as { gstin?: unknown; igst?: unknown }) : null;
  const gstGstin = typeof gstAsk?.gstin === "string" ? gstAsk.gstin.replace(/\s+/g, "").toUpperCase() : "";
  if (gstGstin && !gstinOk(gstGstin)) return NextResponse.json({ error: "The customer's GSTIN is not valid (format or check digit)." }, { status: 400 });
  if (replaces) {
    const old = await safeDbCall(() => prisma.registerEntry.findUnique({ where: { id: replaces }, select: { details: true } }));
    const oldNo = Number((old.ok ? old.data?.details as { billNo?: unknown } | null : null)?.billNo);
    if (Number.isInteger(oldNo) && oldNo > 0) {
      const locked = await safeDbCall(() => counterInvoiceLocked(oldNo));
      if (locked.ok && locked.data) return NextResponse.json({ error: locked.data }, { status: 409 });
    }
  }
  let replacedBillNo = null as number | null;
  let duplicate = false;
  let conflict = "";
  const result = await safeDbCall(async () => {
    // Counter prices belong to the bill. The item setup controls the default prices.
    const rememberRate = body.counterBill !== true && kind !== "SALE_RETURN";
    // 1. Library: learn a typed "Other" item and remember eligible rates.
    let cfg = await loadConfig();
    let cfgChanged = false;
    if (item === "other" && itemLabel) {
      const learned = learnItem(cfg, kind, itemLabel);
      cfg = learned.cfg;
      item = learned.key;
      cfgChanged = true;
    }
    if (rememberRate && !totalSale && Number.isFinite(rate) && rate > 0 && item) {
      // Fresh crush is sold per kg or per litre, so its rate is remembered per unit.
      const key = kind === "FRESH_CRUSH" ? rateKey(kind, `${item}:${unit || "kg"}`) : rateKey(kind, item);
      cfg = { ...cfg, rates: { ...cfg.rates, [key]: rate } };
      cfgChanged = true;
    }
    if (billLines) {
      // Learn custom item names and eligible rates from each bill line.
      for (const ln of billLines) {
        if (ln.item === "other" && ln.itemLabel) {
          const learned = learnItem(cfg, kind, ln.itemLabel);
          cfg = learned.cfg;
          ln.item = learned.key;
          cfgChanged = true;
        }
        if (rememberRate && ln.item && ln.rate) {
          cfg = { ...cfg, rates: { ...cfg.rates, [rateKey(kind, ln.item)]: ln.rate } };
          cfgChanged = true;
        }
      }
    }
    if (cfgChanged) await saveConfig(cfg);

    return prisma.$transaction(async tx => {
      if (clientId) {
        await postingLock(tx, "register:" + clientId);
        const prior = await tx.registerEntry.findFirst({ where: { details: { path: ["clientId"], equals: clientId } } });
        if (prior) { duplicate = true; return prior; }
        const claim = "register:" + clientId;
        if (await tx.clientOp.findUnique({ where: { id: claim } })) {
          conflict = "This entry was already processed and later removed. Refresh the register.";
          throw new Error(conflict);
        }
        await tx.clientOp.create({ data: { id: claim, kind } });
      }
      if (returnOf) {
        const requested = billLines ? billLines.map(l => ({ ...l, amountInr: l.amount })) :
          [{ item, itemLabel, unit: qty > 0 ? unit || "kg" : null, qty: qty > 0 ? qty : null, amountInr: amount }];
        conflict = await checkRefund(tx, returnOf, requested, partyName) || "";
        if (conflict) throw new Error(conflict);
      }
      // Retire a claimed hold in the sale transaction. Retry checks must run first.
      if (body.counterHoldId) {
        const removed = await tx.counterHold.deleteMany({
          where: { id: body.counterHoldId, openedBy: body.counterDevice },
        });
        if (removed.count !== 1) {
          conflict = "Held bill changed or was claimed elsewhere. Review it before billing again.";
          throw new Error(conflict);
        }
      }
      // Allocate only once the retry check has passed. A rollback also releases the number.
      const billNo = body.counterBill === true && kind === "SALE" ? await nextBillNo(tx) : null;
      if (replaces) {
        const old = await tx.registerEntry.findUnique({ where: { id: replaces } });
        const meta = old?.details as {billNo?: number; track?: {paidLater?: unknown}} | null;
        if (!old || old.kind !== "SALE" || !meta?.billNo || old.date !== body.date ||
            (!user.isOwner && old.date !== businessDate(Date.now()))) {
          conflict = "Original bill is missing or cannot be replaced on this date.";
          throw new Error(conflict);
        }
        await postingLock(tx, "bill:" + meta.billNo);
        replacedBillNo = meta.billNo;
        const originals = await billRows(tx, old);
        if (meta.track?.paidLater || !originals.some(r => r.id === old.id && r.updatedAt.getTime() === old.updatedAt.getTime()) ||
            await tx.registerEntry.findFirst({ where: { kind: "SALE_RETURN", details: { path: ["returnOf"], equals: meta.billNo } } })) {
          conflict = "Bill changed, has a return or has a linked collection. Refresh and check it first.";
          throw new Error(conflict);
        }
        const removed = await tx.registerEntry.deleteMany({ where: { OR: originals.map(r => ({ id: r.id, updatedAt: r.updatedAt })) } });
        if (removed.count !== originals.length) {
          conflict = "The original bill changed. Refresh and try again.";
          throw new Error(conflict);
        }
        await writeAudit(tx, user, "EDIT", "RegisterEntry", old.id, "Replaced counter bill #" + meta.billNo + " with #" + billNo, originals, { billNo });
      }
      // 2. Party library: link to the shared Party master (create if new) so
      //    the name shows up for Sales / Purchase / Parties desks too.
      let partyId: string | null = null;
      if (partyName) {
        const existing = await tx.party.findFirst({
          where: { name: { equals: partyName, mode: "insensitive" } },
          select: { id: true },
        });
        partyId =
          existing?.id ||
          (
            await tx.party.create({
              data: {
                name: partyName,
                type: side === "in" ? "CUSTOMER" : side === "out" ? "SUPPLIER" : "BOTH",
                notes: "Added from Quick Register",
              },
              select: { id: true },
            })
          ).id;
      }

      const logRefund = async (id: string) => {
        if (kind === "SALE_RETURN") await writeAudit(tx, user, "CREATE", "RegisterEntry", id,
          "Refund ₹" + amount + (returnOf ? " on bill #" + returnOf : " (unlinked)") + " · " + mode, null, { returnOf, amount, mode, notes });
      };
      if (billLines) {
        const lines = billLines;
        const gid = `bl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
        const parts: { channel: string; amount: number }[] =
          splitParts && splitParts.ok && splitParts.parts.length > 1
            ? splitParts.parts
            : [{ channel: ownerPhonePe ? "OWNER_PHONEPE" : mode, amount }];
        const rows = allocateBill(lines, parts);
        const n = rows.length;
        const created = await Promise.all(
          rows.map((r, idx) => {
            const ln = lines[r.line];
            return tx.registerEntry.create({
              data: {
                date: body.date,
                kind,
                item: ln.item,
                itemLabel: ln.itemLabel,
                // Quantity and rate on the first row of each item only.
                qty: r.first ? ln.qty : null,
                unit: ln.unit,
                rateInr: r.first ? ln.rate : null,
                amountInr: r.amount,
                paymentMode: r.channel === "OWNER_PHONEPE" ? "OTHER" : (r.channel as (typeof MODES)[number]),
                totalSale: false,
                partyName,
                partyId,
                notes,
                details: {
                  ...(clientId && idx === 0 ? { clientId } : {}),
                  ...(billNo && idx === 0 ? { billNo } : {}),
                  ...(trackInit && idx === 0 ? { track: trackInit } : {}),
                  ...(returnOf ? { returnOf } : {}),
                  split: { id: gid, i: idx + 1, n, total: amount },
                  bill: { line: r.line + 1, lines: lines.length },
                  ...(r.channel === "OWNER_PHONEPE" ? { channel: "OWNER_PHONEPE" } : {}),
                },
                createdByName: user.name || null,
              },
            });
          })
        );
        await logRefund(created[0].id);
        return created[0];
      }

      if (splitParts && splitParts.ok && splitParts.parts.length > 1) {
        const gid = `sp_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
        const n = splitParts.parts.length;
        const rows = await Promise.all(
          splitParts.parts.map((p, idx) =>
            tx.registerEntry.create({
              data: {
                date: body.date,
                kind,
                item,
                itemLabel,
                // Quantity and rate go on the first row only, so stock and
                // item reports never count the same oil twice.
                qty: idx === 0 && !totalSale && Number.isFinite(qty) && qty > 0 ? qty : null,
                unit: !totalSale && Number.isFinite(qty) && qty > 0 ? unit || "kg" : null,
                rateInr: idx === 0 && !totalSale && Number.isFinite(rate) && rate > 0 ? rate : null,
                amountInr: p.amount,
                paymentMode: channelToMode(p.channel),
                totalSale,
                partyName,
                partyId,
                notes,
                details: {
                  // fresh-crush production numbers live on the first row only
                  ...(idx === 0 && details ? details : {}),
                  ...(clientId && idx === 0 ? { clientId } : {}),
                  ...(billNo && idx === 0 ? { billNo } : {}),
                  ...(trackInit && idx === 0 ? { track: trackInit } : {}),
                  split: { id: gid, i: idx + 1, n, total: amount },
                  ...(p.channel === "OWNER_PHONEPE" ? { channel: "OWNER_PHONEPE" } : {}),
                },
                createdByName: user.name || null,
              },
            })
          )
        );
        return rows[0];
      }

      const single = await tx.registerEntry.create({
        data: {
          date: body.date,
          kind,
          item,
          itemLabel,
          qty: !totalSale && Number.isFinite(qty) && qty > 0 ? qty : null,
          unit: !totalSale && Number.isFinite(qty) && qty > 0 ? unit || "kg" : null,
          rateInr: !totalSale && Number.isFinite(rate) && rate > 0 ? rate : null,
          amountInr: amount,
          paymentMode: mode,
          totalSale,
          drawKind: kind === "OWNER_DRAW" ? (body.drawKind === "full" ? "full" : "partial") : null,
          partyName,
          partyId,
          notes,
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          details: (((ownerPhonePe || clientId || pendingOk || billNo || returnOf || trackInit) ? { ...(details || linkDetails || {}), ...(returnOf ? { returnOf } : {}), ...(ownerPhonePe ? { channel: "OWNER_PHONEPE" } : {}), ...(clientId ? { clientId } : {}), ...(billNo ? { billNo } : {}), ...(trackInit ? { track: trackInit } : {}), ...(pendingOk ? { approval: "pending" } : {}) } : details || linkDetails) as any) ?? undefined,
          createdByName: user.name || null,
        },
      });
      await logRefund(single.id);
      return single;
    }, { timeout: 15000 });
  });

  if (!result.ok && conflict) return NextResponse.json({ error: conflict }, { status: 409 });
  if (result.ok && duplicate) return replay(result.data);
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 503 });
  // GST Desk: cancel the tax invoice of a replaced bill, issue the new one, or a credit note for a return.
  // Done after the bill is safely saved; a failure here is shown in the GST Desk checks ("bill without its tax invoice").
  let gstDocNo: string | null = null;
  let gstError = "";
  const saved = result.data as { id: string; details?: unknown };
  const newNo = Number((saved.details as { billNo?: unknown } | null)?.billNo) || null;
  try {
    if (replacedBillNo) await cancelCounterInvoice(user, replacedBillNo, `Bill #${replacedBillNo} edited — replaced by bill #${newNo ?? "?"}`);
    if (body.counterBill === true && kind === "SALE") {
      const always = gstAsk ? false : (await loadGstSettings()).counterAlways;
      if (gstAsk || always) gstDocNo = await issueCounterInvoice(user, saved.id, { gstin: gstGstin || null, igst: gstAsk?.igst === true, partyName });
    }
    if (kind === "SALE_RETURN" && returnOf) gstDocNo = await issueReturnNote(user, saved.id, returnOf);
  } catch (e) {
    gstError = e instanceof Error ? e.message : "GST document not issued";
  }
  if (pendingOk) {
    // tell the owner on Telegram / Discord when linked; never fail the save over a message
    try {
      await sendToOwners({ text: `Needs your OK: ${kind === "OWNER_DRAW" ? "Owner draw" : kind === "EXPENSE" ? "Expense" : "Payment"} Rs ${amount.toLocaleString("en-IN")}${partyName ? ` to ${partyName}` : ""}${itemLabel || item ? ` (${itemLabel || item})` : ""}, entered by ${user.name || user.username}.`, open: { path: "/register", label: "Open the register" } });
    } catch {
      /* no chat linked */
    }
  }
  return NextResponse.json({ data: gstDocNo ? { ...(result.data as object), gstDocNo } : result.data, needsOwnerOk: pendingOk, ...(gstDocNo ? { gstDocNo } : {}), ...(gstError ? { gstError } : {}) }, { status: 201 });
}
