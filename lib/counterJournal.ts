import type { Ticket } from "./counterOutbox";
import { recordEvent } from "./deviceLog";

// Per-user durable journal. Recovery is explicit so a stale replica can never silently post a bill.
async function journal(
  user: string,
  write?: Ticket | string,
): Promise<Ticket[]> {
  if (!user || typeof indexedDB === "undefined") return [];
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("counter-v2-" + encodeURIComponent(user), 1);
    request.onupgradeneeded = () => request.result.createObjectStore("pending");
    request.onerror = request.onblocked = () =>
      reject(Error("Database unavailable"));
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction("pending", write ? "readwrite" : "readonly");
      const store = tx.objectStore("pending");
      if (typeof write === "string") store.delete(write);
      else if (write) store.put(write, write.body.clientId);
      const rows = write ? null : store.getAll();
      tx.oncomplete = () => {
        db.close();
        resolve(rows?.result ?? []);
      };
      tx.onabort = () => {
        db.close();
        reject(tx.error);
      };
    };
  });
}
export async function mirror(ticket: Ticket, clear = false) {
  try {
    await journal(
      ticket.body.counterUser,
      clear ? ticket.body.clientId : ticket,
    );
  } catch {
    recordEvent("Recovery storage failure");
  }
}
export async function missingCopies(user: string, keys: Set<string>) {
  return (await journal(user)).filter(
    (t) =>
      t?.body?.counterUser === user &&
      t.body.counterBill === true &&
      t.body.kind === "SALE" &&
      /^c[a-z0-9]{6,30}$/.test(t.body.clientId) &&
      !keys.has(t.body.clientId),
  );
}
export function lanCopy(ticket: Ticket) {
  const host = process.env.NEXT_PUBLIC_COUNTER_VAULT;
  if (!host || !host.startsWith("https://")) return;
  void fetch(host, {
    method: "POST",
    credentials: "omit",
    redirect: "error",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(ticket),
    signal: AbortSignal.timeout(6000),
  })
    .then((r) => {
      if (!r.ok) throw Error();
    })
    .catch(() => recordEvent("LAN copy unavailable"));
}
