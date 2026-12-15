import { Prisma } from "@prisma/client";
import { postingLock } from "@/lib/posting";
import { gate } from "@/lib/staffGate";
// Counter bills — mark a UPI payment as received, collect an udhaar bill's money, or change
// whether the goods are given or held. Staff: today's bills only; the owner any day.
import { NextRequest, NextResponse } from "next/server";
import { rupees, writeAudit } from "@/lib/auditServer";
import { prisma, safeDbCall } from "@/lib/db";
import { getUser } from "@/lib/registerServer";
import { businessDate } from "@/lib/register";
import { handoverOf, oilBlockedAmount, trackOf } from "@/lib/counterTrack";
import { planSettle } from "@/lib/billSettle";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  const user = await getUser(req);
  if (!user) return NextResponse.json({ error: "Not signed in." }, { status: 401 });
  const body = await req.json().catch(() => ({}));
  const ids: string[] = Array.isArray(body.ids) ? body.ids.filter((x: unknown) => typeof x === "string").slice(0, 40) : [];
  const action = body.action;
  const settlingCredit = action === "settle" && Array.isArray(body.parts) && body.parts.some((p: {mode?:string;amount?:unknown}) => p?.mode === "CREDIT" && Number(p.amount) > 0);
  const denied = await gate(user, ["sale", action === "details" ? "correct" : "cashier"], action === "details" ? "cancel" : settlingCredit ? "udhaar" : undefined);
  if (denied) return denied;
  if (!ids.length || !["handover", "upiOk", "cashOk", "paidLater", "settle", "details", "keep"].includes(action)) return NextResponse.json({ error: "Nothing to do." }, { status: 400 });
  const attempt = body.attempt;
  if (attempt !== undefined && (typeof attempt !== "string" || !/^p[a-f0-9]{32}$/.test(attempt) ||
      !user.username || body.operator !== user.username)) {
    return NextResponse.json({ error: "Check the operator and reopen the bill." }, { status: 400 });
  }
  const mode: "CASH" | "UPI" = body.mode === "UPI" ? "UPI" : "CASH";
  const handover = body.value === "HELD" ? "HELD" : "GIVEN";
  // details of the UPI payment this confirms (from the UPI app's notification), kept on the bill
  const txt = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[^\w .,:@/#₹&'-]/g, "").trim().slice(0, n) : "");
  const proof = {
    ref: txt(body.ref, 40),
    payer: txt(body.payer, 60),
    pkg: txt(body.pkg, 80),
    evId: txt(body.evId, 80),
    amount: Number.isFinite(Number(body.amount)) && Number(body.amount) > 0 ? Math.round(Number(body.amount) * 100) / 100 : 0,
    evAt: Number.isFinite(Number(body.evAt)) && Number(body.evAt) > 0 ? Math.round(Number(body.evAt)) : 0,
  };
  // cash counter: what the customer handed over, and release the goods in the same step
  const given = Number.isFinite(Number(body.given)) && Number(body.given) > 0 ? Math.round(Number(body.given) * 100) / 100 : 0;
  const release = body.release === true;
  const via = typeof body.via === "string" ? body.via.replace(/[^\w .,:₹/-]/g, "").slice(0, 60) : "";

  const found = await safeDbCall(() => prisma.registerEntry.findMany({ where: { id: { in: ids } }, orderBy: { createdAt: "asc" } }));
  if (!found.ok) return NextResponse.json({ error: found.error }, { status: 503 });
  const rows = found.data;
  if (rows.length !== ids.length || rows.some((r) => r.kind !== "SALE")) return NextResponse.json({ error: "Bill not found." }, { status: 404 });
  const today = businessDate(Date.now());
  if (!user.isOwner && rows.some((r) => r.date !== today)) return NextResponse.json({ error: "Only the owner can change earlier days' bills." }, { status: 403 });

  let conflict = "";
  const reject = (reason: string): never => { conflict = reason; throw new Error(reason); };
  // Serialize all writers, including older clients without a recovery token.
  async function protect(tx: Prisma.TransactionClient) {
    if (attempt) {
      await postingLock(tx, "payment:" + attempt);
      if (await tx.paymentAttempt.findUnique({ where: { id: attempt } })) {
        reject("This request was closed. Check payment recovery before continuing.");
      }
    }
    await tx.$queryRaw`SELECT id FROM "RegisterEntry" WHERE id IN (${Prisma.join(ids)}) ORDER BY id FOR UPDATE`;
    const current = await tx.registerEntry.findMany({ where: { id: { in: ids } } });
    const previous = new Map(rows.map(r => [r.id, r]));
    if (current.length !== rows.length || current.some(row => JSON.stringify(row) !== JSON.stringify(previous.get(row.id)))) {
      reject("Bill changed on another device. Refresh and verify payment before continuing.");
    }
    if (action === "upiOk" && proof.ref.length >= 8) {
      await postingLock(tx, "upi:" + proof.ref);
      const used = await tx.registerEntry.findFirst({
        where: { id: { notIn: ids }, details: { path: ["track", "upiOk", "ref"], equals: proof.ref } },
        select: { id: true },
      });
      if (used) reject("UPI reference already linked to another bill.");
    }
    if (attempt) {
      await tx.paymentAttempt.create({ data: {
        id: attempt, operator: body.operator, billId: ids[0], action, posted: true,
      } });
    }
  }

  const by = user.name || user.username;
  const now = new Date().toISOString();
  const cur = trackOf(rows[0].details);
  // a printed bill with no payment mode yet: the money is recorded through "Receive payment" only, so the cash book,
  // UPI and udhaar always follow what was really paid (no ticking "cash in" or giving the oil on an undecided bill)
  if (cur.payPending && action !== "settle" && action !== "details" && !(action === "handover" && handover === "HELD")) {
    return NextResponse.json({ error: "Choose how the customer paid first: tap Receive payment." }, { status: 400 });
  }
  if (action === "details") {
    // customer name / mobile and a note, added or fixed after the bill is saved (money and oil are untouched)
    const hasCredit = rows.some((r) => r.paymentMode === "CREDIT");
    const clean = (v: unknown, n: number) => (typeof v === "string" ? v.replace(/[\u0000-\u001f]/g, " ").replace(/\s+/g, " ").trim().slice(0, n) : "");
    const newParty = clean(body.partyName, 80);
    const newNote = clean(body.custNote, 200);
    const nameChanged = newParty !== (rows[0].partyName || "");
    if (hasCredit && !newParty) return NextResponse.json({ error: "An udhaar bill needs the customer's name." }, { status: 400 });
    if (hasCredit && nameChanged && cur.paidLater) return NextResponse.json({ error: "This udhaar is already collected under the old name; only the note can change." }, { status: 400 });
    const res = await safeDbCall(() =>
      prisma.$transaction(async (tx) => {
        await protect(tx);
        // udhaar bill: the ledger follows the name, so link (or create) the customer for the new name
        let partyId = rows[0].partyId;
        if (hasCredit && nameChanged) {
          const ex = await tx.party.findFirst({ where: { name: { equals: newParty, mode: "insensitive" } }, select: { id: true } });
          partyId = ex?.id || (await tx.party.create({ data: { name: newParty, type: "CUSTOMER", notes: "Added from Quick Register" }, select: { id: true } })).id;
        }
        for (const r of rows) {
          const prev = (r.details && typeof r.details === "object" ? r.details : {}) as Record<string, unknown>;
          const nextDetails = { ...prev, custNote: newNote };
          if (!newNote) delete (nextDetails as Record<string, unknown>).custNote;
          await tx.registerEntry.update({
            where: { id: r.id },
            // eslint-disable-next-line @typescript-eslint/no-explicit-any
            data: { details: nextDetails as any, partyName: newParty || null, ...(hasCredit && nameChanged ? { partyId } : {}) },
          });
        }
        const bn = Number((rows[0].details as { billNo?: unknown } | null)?.billNo) || null;
        await writeAudit(tx, user, "EDIT", "RegisterEntry", rows[0].id, `Bill ${bn ? "#" + bn + " " : ""}details: ${nameChanged ? `customer "${newParty || "-"}"` : "customer same"}${newNote ? `, note "${newNote}"` : ""}`);
      })
    );
    if (!res.ok) return NextResponse.json({ error: conflict || res.error }, { status: conflict ? 409 : 503 });
    return NextResponse.json({ ok: true });
  }
  // the shop rule: oil goes out only after the money is in. Cash or UPI still to receive blocks the hand-over
  // (udhaar is the shop's own credit decision, so an udhaar part does not block it).
  if (action === "handover" && handover === "GIVEN") {
    const modes: Record<string, number> = {};
    for (const r of rows) modes[r.paymentMode] = Math.round(((modes[r.paymentMode] || 0) + r.amountInr) * 100) / 100;
    const due = oilBlockedAmount(modes, cur);
    if (due > 0) {
      return NextResponse.json({ error: `Money not received yet (₹${due} due). Receive the payment first, then give the oil.` }, { status: 400 });
    }
  }
  // "Keep oil in shop": the money is in but the customer leaves the oil with us to collect later
  const keepOn = action === "keep" && body.value !== "OFF";
  if (keepOn) {
    const modes: Record<string, number> = {};
    for (const r of rows) modes[r.paymentMode] = Math.round(((modes[r.paymentMode] || 0) + r.amountInr) * 100) / 100;
    const due = oilBlockedAmount(modes, cur);
    if (due > 0) return NextResponse.json({ error: `Money not received yet (₹${due} due). Receive the payment first, then keep the oil.` }, { status: 400 });
    if (handoverOf(cur) !== "HELD") return NextResponse.json({ error: "The oil is already given." }, { status: 400 });
  }
  if (action === "settle") {
    // "Pay at the queue": choose how a printed, unpaid bill was paid (cash / UPI / udhaar / split)
    if (!cur.payPending) return NextResponse.json({ error: "This bill already has its payment mode." }, { status: 400 });
    const dOf = (r: (typeof rows)[number]) => (r.details && typeof r.details === "object" ? r.details : {}) as { split?: { id?: string; i?: number }; bill?: { line?: number; lines?: number } };
    const ordered = [...rows].sort((a, b) => (dOf(a).split?.i ?? 0) - (dOf(b).split?.i ?? 0) || a.createdAt.getTime() - b.createdAt.getTime());
    const partsIn: { mode: string; amount: number }[] = Array.isArray(body.parts) ? body.parts.map((p: { mode?: unknown; amount?: unknown }) => ({ mode: String(p?.mode), amount: Number(p?.amount) })) : [];
    const plan = planSettle(ordered.map((r) => ({ id: r.id, amountInr: r.amountInr, paymentMode: r.paymentMode, line: dOf(r).bill?.line })), partsIn);
    if (!plan.ok) return NextResponse.json({ error: plan.error }, { status: 400 });
    const cashPart = Math.round(partsIn.filter((p) => p.mode === "CASH").reduce((a, p) => a + p.amount, 0) * 100) / 100;
    const upiPart = partsIn.some((p) => p.mode === "UPI" && p.amount > 0);
    const creditPart = partsIn.some((p) => p.mode === "CREDIT" && p.amount > 0);
    const gv = Number.isFinite(Number(body.given)) && Number(body.given) > 0 ? Math.round(Number(body.given) * 100) / 100 : 0;
    if (cashPart > 0 && gv && gv < cashPart - 0.005) return NextResponse.json({ error: `The customer gave ₹${gv} but the cash due is ₹${cashPart}.` }, { status: 400 });
    const pname = typeof body.partyName === "string" && body.partyName.trim() ? body.partyName.trim().slice(0, 120) : rows[0].partyName;
    if (creditPart && !pname) return NextResponse.json({ error: "Enter the customer's name for the udhaar part." }, { status: 400 });
    const upiOkNow = body.upiConfirmed === true && upiPart;
    const wantRelease = body.release === true && !(upiPart && !upiOkNow);
    const billNoS = Number((rows[0].details as { billNo?: unknown } | null)?.billNo) || null;
    const res = await safeDbCall(() =>
      prisma.$transaction(async (tx) => {
        await protect(tx);
        let partyId = rows[0].partyId;
        if (creditPart && pname) {
          const ex = await tx.party.findFirst({ where: { name: { equals: pname, mode: "insensitive" } }, select: { id: true } });
          partyId = ex?.id || (await tx.party.create({ data: { name: pname, type: "CUSTOMER", notes: "Added from Quick Register" }, select: { id: true } })).id;
        }
        const partyData = creditPart ? { partyName: pname, partyId } : {};
        const first = ordered[0];
        const gid = dOf(first).split?.id || `bl_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
        const n = plan.items.length;
        const lines = Math.max(1, ...ordered.map((r) => dOf(r).bill?.lines ?? 0), ...plan.items.map((x) => x.line));
        const multi = ordered.some((r) => dOf(r).bill);
        const track: Record<string, unknown> = { ...cur };
        delete track.payPending;
        if (cashPart > 0) {
          track.cashWait = true;
          track.cashOk = { at: now, by, ...(gv ? { given: gv, change: Math.round((gv - cashPart) * 100) / 100 } : {}) };
        } else delete track.cashWait;
        if (upiOkNow) track.upiOk = { at: now, by: via ? `${by} · ${via}` : by };
        if (wantRelease) Object.assign(track, { handover: "GIVEN", handedAt: now });
        else if (body.keepOil === true && !(upiPart && !upiOkNow)) Object.assign(track, { handover: "HELD", keep: { at: now, by } });
        for (const it of plan.items) {
          const src = ordered.find((r) => r.id === it.copyOf)!;
          const prev = (src.details && typeof src.details === "object" ? src.details : {}) as Record<string, unknown>;
          const base = { ...prev, split: { id: gid, i: it.i, n, total: plan.total }, ...(multi ? { bill: { line: it.line, lines } } : {}) };
          if (it.id) {
            const isFirst = it.id === first.id;
            await tx.registerEntry.update({
              where: { id: it.id },
              // eslint-disable-next-line @typescript-eslint/no-explicit-any
              data: { amountInr: it.amountInr, paymentMode: it.paymentMode, ...partyData, details: { ...base, ...(isFirst ? { track } : {}) } as any },
            });
          } else {
            const { billNo: _b, track: _t, clientId: _c, ...rest } = base as Record<string, unknown>;
            void _b; void _t; void _c;
            await tx.registerEntry.create({
              data: {
                date: src.date, kind: src.kind, item: src.item, itemLabel: src.itemLabel, qty: null, unit: null, rateInr: null,
                amountInr: it.amountInr, paymentMode: it.paymentMode, totalSale: false,
                partyName: creditPart ? pname : src.partyName, partyId: creditPart ? partyId : src.partyId, notes: src.notes,
                // eslint-disable-next-line @typescript-eslint/no-explicit-any
                details: rest as any, createdByName: src.createdByName,
              },
            });
          }
        }
        // the first row of the bill must carry the bill number and the track
        if (!plan.items.some((x) => x.id === first.id)) throw new Error("Settle lost the first row.");
        await writeAudit(tx, user, "EDIT", "RegisterEntry", first.id,
          `Bill ${billNoS ? "#" + billNoS + " " : ""}payment received: ${partsIn.filter((p) => p.amount > 0).map((p) => `${p.mode} ${rupees(p.amount)}`).join(" + ")}${gv ? `, cash given ₹${gv}` : ""}${wantRelease ? ", goods released" : ""}`);
        return track;
      })
    );
    if (!res.ok) return NextResponse.json({ error: conflict || res.error }, { status: conflict ? 409 : 503 });
    return NextResponse.json({ data: { track: res.data } });
  }

  const credit = Math.round(rows.filter((r) => r.paymentMode === "CREDIT").reduce((a, r) => a + r.amountInr, 0) * 100) / 100;
  const upi = rows.some((r) => r.paymentMode === "UPI");
  if (action === "cashOk") {
    if (!rows.some((r) => r.paymentMode === "CASH")) return NextResponse.json({ error: "This bill has no cash part." }, { status: 400 });
    if (!cur.cashWait) return NextResponse.json({ error: "This bill's cash was taken at once; nothing to confirm." }, { status: 400 });
    if (cur.cashOk) return NextResponse.json({ error: "Cash is already marked received." }, { status: 400 });
    const cashTotal = Math.round(rows.filter((r) => r.paymentMode === "CASH").reduce((a, r) => a + r.amountInr, 0) * 100) / 100;
    if (given && given < cashTotal - 0.005) return NextResponse.json({ error: `The customer gave ₹${given} but the cash due is ₹${cashTotal}.` }, { status: 400 });
  }
  if (action === "upiOk" && !upi) return NextResponse.json({ error: "This bill has no UPI part." }, { status: 400 });
  if (action === "upiOk" && cur.upiOk) return NextResponse.json({ error: "UPI is already marked received." }, { status: 400 });
  if (action === "upiOk") {
    // a payment can pay one bill only: the amount must be this bill's UPI part, and its reference must not be on another bill
    const upiTotal = Math.round(rows.filter((r) => r.paymentMode === "UPI").reduce((a, r) => a + r.amountInr, 0) * 100) / 100;
    if (proof.amount && Math.abs(proof.amount - upiTotal) > 0.005) return NextResponse.json({ error: `That payment is ₹${proof.amount} but this bill's UPI part is ₹${upiTotal}.` }, { status: 400 });
    if (proof.ref.length >= 8) {
      const other = await safeDbCall(() =>
        prisma.registerEntry.findFirst({ where: { id: { notIn: ids }, details: { path: ["track", "upiOk", "ref"], equals: proof.ref } } })
      );
      if (other.ok && other.data) {
        const no = Number((other.data.details as { billNo?: unknown } | null)?.billNo) || null;
        return NextResponse.json({ error: `This payment (Ref ${proof.ref}) is already linked to ${no ? "bill #" + no : "another bill"}.` }, { status: 409 });
      }
    }
  }
  if (action === "paidLater") {
    if (credit <= 0) return NextResponse.json({ error: "This bill has no udhaar part." }, { status: 400 });
    if (cur.paidLater) return NextResponse.json({ error: "Already collected." }, { status: 400 });
    if (!rows[0].partyName) return NextResponse.json({ error: "The udhaar needs the customer's name." }, { status: 400 });
  }
  const billNo = Number((rows[0].details as { billNo?: unknown } | null)?.billNo) || null;

  const result = await safeDbCall(() =>
    prisma.$transaction(async (tx) => {
        await protect(tx);
      const patch: Record<string, unknown> = { ...cur };
      if (action === "handover") Object.assign(patch, { handover, handedAt: handover === "GIVEN" ? now : undefined });
      if (action === "handover" && handover === "GIVEN") delete patch.keep;
      if (action === "keep") { if (keepOn) patch.keep = { at: now, by }; else delete patch.keep; }
      if (action === "upiOk") {
        patch.upiOk = {
          at: now, by: via ? `${by} · ${via}` : by,
          ...(proof.ref ? { ref: proof.ref } : {}), ...(proof.payer ? { payer: proof.payer } : {}), ...(proof.amount ? { amount: proof.amount } : {}),
          ...(proof.pkg ? { pkg: proof.pkg } : {}), ...(proof.evId ? { evId: proof.evId } : {}), ...(proof.evAt ? { evAt: proof.evAt } : {}),
        };
      }
      if (action === "cashOk") {
        const cashTotal = Math.round(rows.filter((r) => r.paymentMode === "CASH").reduce((a, r) => a + r.amountInr, 0) * 100) / 100;
        patch.cashOk = { at: now, by, ...(given ? { given, change: Math.round((given - cashTotal) * 100) / 100 } : {}) };
        if (release) { Object.assign(patch, { handover: "GIVEN", handedAt: now }); delete patch.keep; }
        else if (body.keepOil === true) {
          const upiLeft = rows.some((r) => r.paymentMode === "UPI") && !cur.upiOk;
          if (!upiLeft) patch.keep = { at: now, by };
        }
      }
      if (action === "paidLater") {
        // Collecting the udhaar is real money in: an "udhaar received" entry, so cash book and the customer's balance follow.
        await tx.registerEntry.create({
          data: {
            date: today, kind: "UDHAAR_IN", amountInr: credit, paymentMode: mode,
            partyName: rows[0].partyName, partyId: rows[0].partyId,
            notes: billNo ? `Bill #${billNo} paid` : "Bill paid", createdByName: user.name || null,
            details: { forBill: billNo ?? rows[0].id },
          },
        });
        patch.paidLater = { at: now, by, mode, amount: credit };
      }
      for (let i = 0; i < rows.length; i++) {
        const prev = (rows[i].details && typeof rows[i].details === "object" ? rows[i].details : {}) as Record<string, unknown>;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        await tx.registerEntry.update({ where: { id: rows[i].id }, data: { details: { ...prev, track: patch } as any } });
      }
      await writeAudit(tx, user, "EDIT", "RegisterEntry", rows[0].id,
        `Bill ${billNo ? "#" + billNo + " " : ""}${action === "keep" ? (keepOn ? "paid, oil kept in shop" : "oil taken out of keep") : action === "handover" ? (handover === "HELD" ? "goods held" : "goods handed over") : action === "cashOk" ? `cash received${given ? " ₹" + given : ""}${release ? ", goods released" : ""}` : action === "upiOk" ? `UPI received${via ? " (" + via + ")" : ""}${proof.payer ? " from " + proof.payer : ""}${proof.ref ? " · Ref " + proof.ref : ""}` : `udhaar ${rupees(credit)} collected by ${mode}`}`);
      return patch;
    })
  );
  if (!result.ok) return NextResponse.json({ error: conflict || result.error }, { status: conflict ? 409 : 503 });
  return NextResponse.json({ data: { track: result.data } });
}
