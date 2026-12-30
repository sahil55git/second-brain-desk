import type { Prisma } from "@prisma/client";
import { createHash } from "node:crypto";
import { postingLock } from "./posting";
import { writeAudit, type AuditUser } from "./auditServer";

type Book = "SalesInvoice" | "PurchaseBill" | "Expense";
type Tx = Prisma.TransactionClient;
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
export async function postDocument<T extends { id: string }>(
  tx: Tx,
  user: AuditUser,
  book: Book,
  body: Record<string, unknown>,
  lookup: (id: string) => Promise<T | null>,
  create: () => Promise<T>,
) {
  const id = body.clientId;
  if (id != null && (typeof id !== "string" || !/^c[a-z0-9]{6,40}$/.test(id)))
    throw Error("Invalid save reference");
  const key = id ? hash(JSON.stringify([user.username, book, id])) : null;
  const fingerprint = hash(JSON.stringify(body));
  if (key) {
    await postingLock(tx, "doc:" + key);
    const prior = await tx.deskReceipt.findUnique({ where: { key } });
    if (prior) {
      if (prior.fingerprint !== fingerprint)
        throw Error("Save reference conflict");
      const saved = await lookup(prior.record);
      if (!saved) throw Error("Save reference conflict");
      return saved;
    }
  }
  const saved = await create();
  await writeAudit(
    tx,
    user,
    "CREATE",
    book,
    saved.id,
    "Created " + book,
    undefined,
    saved,
  );
  if (key)
    await tx.deskReceipt.create({
      data: { key, fingerprint, record: saved.id },
    });
  return saved;
}

// For legacy client IDs, take a transaction lock before checking and record success last.
export async function replayGuard(tx: Tx, id: unknown, kind: string) {
  if (id == null) return { duplicate: false, commit: async () => {} };
  if (typeof id !== "string" || !/^c[a-z0-9]{6,30}$/.test(id))
    throw Error("Invalid save reference");
  await postingLock(tx, "op:" + id);
  const prior = await tx.clientOp.findUnique({ where: { id } });
  if (prior && prior.kind !== kind) throw Error("Save reference conflict");
  return {
    duplicate: !!prior,
    commit: async () => {
      await tx.clientOp.create({ data: { id, kind } });
    },
  };
}
