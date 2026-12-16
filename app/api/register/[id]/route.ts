import { gate } from "@/lib/staffGate";
import { kindToFn } from "@/lib/access";
import { postingLock, checkRefund } from "@/lib/posting";
// Quick Register — fix (PATCH) or delete a mistaken entry. Staff may change or delete only
// today's entries (fixing a typo at the counter); the Owner may change or delete any entry.
import { NextRequest, NextResponse } from "next/server";
import { rupees, writeAudit } from "@/lib/auditServer";
import { prisma, safeDbCall } from "@/lib/db";
import { getUser, isValidDate } from "@/lib/registerServer";
import { businessDate, KIND_SIDE, splitInfo, type RegisterKind } from "@/lib/register";
import { needsApproval, staffLimit } from "@/lib/approval";
import { cancelCounterInvoice, cancelReturnNote, counterInvoiceLocked } from "@/lib/gstServer";

export async function DELETE(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });

  const found = await safeDbCall(() => prisma.registerEntry.findUnique({ where: { id: params.id } }));
  if (!found.ok) return NextResponse.json({ error: found.error }, { status: 503 });
  if (!found.data) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const denied = await gate(user, [kindToFn(found.data.kind), "correct", ...(found.data.kind === "SALE_RETURN" ? ["refund" as const] : [])], found.data.kind === "SALE" ? "cancel" : undefined);
  if (denied) return denied;
  if (!user.isOwner && found.data.date !== businessDate(Date.now())) {
    return NextResponse.json(
      { error: "Only the owner can delete entries from earlier days." },
      { status: 403 }
    );
  }
  // Why it was removed (cancelled bill, edited and saved again…): kept in the Activity log.
  const body = (await req.json().catch(() => null)) as { reason?: unknown } | null;
  const reason = (typeof body?.reason === "string" ? body.reason : req.nextUrl.searchParams.get("reason") || "").trim().slice(0, 200);
  // A split-payment sale is several linked rows: deleting one removes them all.
  const group = splitInfo(found.data.details);
  const e = found.data;
  // GST Desk: a bill whose tax invoice is in a filed (locked) month is not cancelled here.
  let ownNo = Number((e.details as { billNo?: unknown } | null)?.billNo);
  if (!(ownNo > 0) && group && e.kind === "SALE") {
    const rowsOf = await safeDbCall(() => prisma.registerEntry.findMany({ where: { kind: "SALE", details: { path: ["split", "id"], equals: group.id } }, select: { details: true } }));
    ownNo = (rowsOf.ok ? rowsOf.data : []).map((r) => Number((r.details as { billNo?: unknown } | null)?.billNo)).find((n) => Number.isInteger(n) && n > 0) || 0;
  }
  if (e.kind === "SALE" && Number.isInteger(ownNo) && ownNo > 0) {
    const locked = await safeDbCall(() => counterInvoiceLocked(ownNo));
    if (locked.ok && locked.data) return NextResponse.json({ error: locked.data }, { status: 409 });
  }
  const result = await safeDbCall(() =>
    prisma.$transaction(async (tx) => {
      const rows = group ? await tx.registerEntry.findMany({ where: { details: { path: ["split", "id"], equals: group.id } } }) : [e];
      const billNo = rows.map((row) => Number((row.details as { billNo?: unknown } | null)?.billNo)).find((no) => Number.isInteger(no) && no > 0);
      if (billNo) await postingLock(tx, "bill:" + billNo);
      if (e.kind === "SALE" && billNo && await tx.registerEntry.findFirst({
        where: { kind: "SALE_RETURN", details: { path: ["returnOf"], equals: billNo } },
        select: { id: true },
      })) return false;
      if (group) await tx.registerEntry.deleteMany({ where: { details: { path: ["split", "id"], equals: group.id } } });
      else await tx.registerEntry.delete({ where: { id: e.id } });
      const total = rows.reduce((a, r) => a + r.amountInr, 0);
      await writeAudit(
        tx,
        user,
        "DELETE",
        "RegisterEntry",
        e.id,
        `${e.kind} ${rupees(total)}${e.partyName ? " " + e.partyName : ""} of ${e.date}${rows.length > 1 ? ` (${rows.length} rows)` : ""}${reason ? ` — ${reason}` : ""}`,
        rows.length > 1 ? rows : e,
        null
      );
      return true;
    })
  );
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 503 });
  if (!result.data) return NextResponse.json({ error: "This bill already has a return and cannot be cancelled." }, { status: 409 });
  // GST Desk: the tax invoice (or credit note) of a removed bill is cancelled, never deleted — the number stays in the series.
  let gstError = "";
  try {
    if (e.kind === "SALE" && Number.isInteger(ownNo) && ownNo > 0) await cancelCounterInvoice(user, ownNo, reason || "Bill cancelled at the counter");
    if (e.kind === "SALE_RETURN") await cancelReturnNote(user, group?.id || e.id, reason || "Return removed");
  } catch (err) {
    gstError = err instanceof Error ? err.message : "GST document not cancelled";
  }
  return NextResponse.json({ ok: true, ...(gstError ? { gstError } : {}) });
}

// Fix an entry: amount, quantity, rate, how it was paid, who, notes (and the date, owner only).
// Staff can fix today's entries; the owner any day. Split / multi-item bills keep their amount
// (delete and enter again to change it) but their name and notes can be fixed.
const MODES = ["CASH", "UPI", "BANK", "CREDIT", "OTHER"] as const;
const UNITS = ["kg", "ltr", "bags", "pcs", "box"];

export async function PATCH(req: NextRequest, { params }: { params: { id: string } }) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const found = await safeDbCall(() => prisma.registerEntry.findUnique({ where: { id: params.id } }));
  if (!found.ok) return NextResponse.json({ error: found.error }, { status: 503 });
  const e = found.data;
  if (!e) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const denied = await gate(user, [kindToFn(e.kind), "correct", ...(e.kind === "SALE_RETURN" ? ["refund" as const] : [])], e.kind === "SALE" ? "cancel" : undefined);
  if (denied) return denied;
  if (!user.isOwner && e.date !== businessDate(Date.now())) {
    return NextResponse.json({ error: "Only the owner can change entries from earlier days." }, { status: 403 });
  }
  const grouped = !!splitInfo(e.details) || !!(e.details && typeof e.details === "object" && "bill" in (e.details as object));
  const data: Record<string, unknown> = {};
  const num = (v: unknown) => (v === "" || v === null ? null : Number(v));

  if (!grouped) {
    if (body.amountInr !== undefined) {
      const a = Number(body.amountInr);
      if (!Number.isFinite(a) || a <= 0 || a > 10_000_000) return NextResponse.json({ error: "Amount must be a positive number" }, { status: 400 });
      data.amountInr = Math.round(a * 100) / 100;
    }
    if (body.qty !== undefined) {
      const q = num(body.qty);
      if (q !== null && (!Number.isFinite(q) || q < 0)) return NextResponse.json({ error: "Check the quantity" }, { status: 400 });
      data.qty = q && q > 0 ? q : null;
      if (!data.qty) data.unit = null;
    }
    if (body.unit !== undefined && UNITS.includes(body.unit) && data.qty !== null) data.unit = body.unit;
    if (body.rateInr !== undefined) {
      const r = num(body.rateInr);
      if (r !== null && (!Number.isFinite(r) || r < 0)) return NextResponse.json({ error: "Check the rate" }, { status: 400 });
      data.rateInr = r && r > 0 ? r : null;
    }
    if (body.paymentMode !== undefined && MODES.includes(body.paymentMode)) {
      const creditOk = e.kind === "SALE" || e.kind === "FRESH_CRUSH" || e.kind === "PURCHASE";
      if (body.paymentMode === "CREDIT" && !creditOk) return NextResponse.json({ error: "Only sales and purchases can be on udhaar." }, { status: 400 });
      data.paymentMode = body.paymentMode;
    }
  }
  if (body.itemLabel !== undefined && (e.item === "other" || e.itemLabel)) {
    data.itemLabel = typeof body.itemLabel === "string" && body.itemLabel.trim() ? body.itemLabel.trim().slice(0, 80) : e.itemLabel;
  }
  if (body.notes !== undefined) data.notes = typeof body.notes === "string" && body.notes.trim() ? body.notes.trim().slice(0, 500) : null;
  if (body.date !== undefined && body.date !== e.date) {
    if (!user.isOwner) return NextResponse.json({ error: "Only the owner can move an entry to another day." }, { status: 403 });
    if (!isValidDate(body.date) || body.date > businessDate(Date.now())) return NextResponse.json({ error: "Pick a valid date (not in the future)." }, { status: 400 });
    data.date = body.date;
  }
  let partyName: string | null | undefined;
  if (body.partyName !== undefined) partyName = typeof body.partyName === "string" && body.partyName.trim() ? body.partyName.trim().slice(0, 120) : null;
  const mode = (data.paymentMode as string | undefined) ?? e.paymentMode;
  if (mode === "CREDIT" && !(partyName !== undefined ? partyName : e.partyName)) return NextResponse.json({ error: "Udhaar needs the person's name." }, { status: 400 });
  if (e.kind === "UDHAAR_IN" && partyName === null) return NextResponse.json({ error: "Udhaar received needs the person's name." }, { status: 400 });

  let conflict = "";
  const result = await safeDbCall(() => prisma.$transaction(async tx => {
    const meta = e.details as { returnOf?: number; billNo?: number } | null;
    if (e.kind === "SALE_RETURN" && meta?.returnOf && !grouped) {
      const next = {
        item: e.item,
        itemLabel: data.itemLabel === undefined ? e.itemLabel : data.itemLabel as string | null,
        qty: data.qty === undefined ? e.qty : data.qty as number | null,
        unit: data.unit === undefined ? e.unit : data.unit as string | null,
        amountInr: typeof data.amountInr === "number" ? data.amountInr : e.amountInr,
      };
      conflict = await checkRefund(tx, meta.returnOf, [next], partyName === undefined ? e.partyName : partyName, e.id) || "";
      if (conflict) throw new Error(conflict);
    }
    if (e.kind === "SALE" && meta?.billNo) {
      await postingLock(tx, "bill:" + meta.billNo);
      if (await tx.registerEntry.findFirst({ where: { kind: "SALE_RETURN", details: { path: ["returnOf"], equals: meta.billNo } } })) {
        conflict = "This bill has linked returns. Review the returns before editing.";
        throw new Error(conflict);
      }
    }
    if (partyName !== undefined) {
      data.partyName = partyName;
      if (!partyName) data.partyId = null;
      else {
        const side = KIND_SIDE[e.kind as RegisterKind];
        const ex = await tx.party.findFirst({ where: { name: { equals: partyName, mode: "insensitive" } }, select: { id: true } });
        data.partyId = ex?.id ?? (await tx.party.create({ data: { name: partyName, type: side === "in" ? "CUSTOMER" : side === "out" ? "SUPPLIER" : "BOTH", notes: "Added from Quick Register" }, select: { id: true } })).id;
      }
    }
    const stamp = `edited by ${user.name || user.username} ${new Date().toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "numeric", minute: "2-digit" })}`;
    const prevDetails = e.details && typeof e.details === "object" ? (e.details as Record<string, unknown>) : {};
    const edits = Array.isArray(prevDetails.edits) ? (prevDetails.edits as unknown[]).slice(-9) : [];
    const before = { amountInr: e.amountInr, qty: e.qty, rateInr: e.rateInr, paymentMode: e.paymentMode, partyName: e.partyName, date: e.date };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    data.details = { ...prevDetails, edits: [...edits, { at: new Date().toISOString(), by: user.name || user.username, before, note: stamp }] } as any;
    // Staff raising an amount past their limit (or changing an amount the owner already OK'd)
    // puts the entry back in the owner's queue; otherwise a small entry could be saved and then
    // edited upwards without anyone being asked.
    if (!user.isOwner && typeof data.amountInr === "number" && data.amountInr !== e.amountInr) {
      const lim = await tx.appSetting.findUnique({ where: { key: "approvals" } });
      if (needsApproval(e.kind, data.amountInr, false, staffLimit(lim?.data))) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        data.details = { ...(data.details as any), approval: "pending" } as any;
      }
    }
    if (grouped && partyName !== undefined) {
      const g = splitInfo(e.details);
      if (g) await tx.registerEntry.updateMany({ where: { details: { path: ["split", "id"], equals: g.id } }, data: { partyName: data.partyName as string | null, partyId: (data.partyId as string | null) ?? null } });
    }
    const updated = await tx.registerEntry.update({ where: { id: e.id, updatedAt: e.updatedAt }, data });
    await writeAudit(tx, user, "EDIT", "RegisterEntry", e.id, "Corrected " + e.kind, e, updated);
    return updated;
  }));
  if (!result.ok && conflict) return NextResponse.json({ error: conflict }, { status: 409 });
  if (!result.ok) return NextResponse.json({ error: result.error }, { status: 503 });
  return NextResponse.json({ data: result.data, grouped });
}
