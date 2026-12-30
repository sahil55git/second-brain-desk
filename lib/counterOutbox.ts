import {mirror,lanCopy} from "./counterJournal";
import { verdict } from "./outbox";

// One storage key per operation. A late acknowledgement cannot remove the next sale.
const prefix = "desk-counter-v1:";
export const counterChanged = "desk-counter-change";
export type PendingBill = {
  clientId: string; counterUser: string; date: string; amountInr: number;
  kind: "SALE"; counterBill: true; [key: string]: unknown;
};
export type Ticket = { body: PendingBill; at: number; error?: string };
type Result = { data: { queued?: boolean; details?: { billNo: number }; reference: string }; gstDocNo?: string; gstError?: string };
const inFlight = new Map<string, Promise<Result>>();
const keyOf = (user: string, id: string) => prefix + encodeURIComponent(user) + ":" + id;
const changed = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(counterChanged));
};

export function pendingBills(user: string): Ticket[] {
  if (!user) return [];
  const list: Ticket[] = [];
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    if (!key?.startsWith(keyOf(user, ""))) continue;
    const raw = localStorage.getItem(key);
    if (!raw) continue;
    const ticket: Ticket = JSON.parse(raw);
    const b = ticket?.body;
    if (!b || b.kind !== "SALE" || b.counterBill !== true || b.counterUser !== user ||
        !/^c[a-z0-9]{6,30}$/.test(b.clientId) || key !== keyOf(user, b.clientId)) {
      throw new Error("Cannot read a pending bill. Keep device data and contact the owner.");
    }
    list.push(ticket);
  }
  return list.sort((a, b) => a.at - b.at);
}

function persist(ticket: Ticket) {
  const key = keyOf(ticket.body.counterUser, ticket.body.clientId);
  const value = JSON.stringify(ticket);
  localStorage.setItem(key, value);
  if (localStorage.getItem(key) !== value) throw new Error("Bill storage verification failed");
  changed();
}

export async function submitBill(user: string, sale: object): Promise<Result> {
  if (!user) throw new Error("Sign in before saving a bill.");
  const id = "c" + Array.from(crypto.getRandomValues(new Uint8Array(14)), b => b.toString(16).padStart(2, "0")).join("");
  const body = { ...sale, counterUser: user, clientId: id } as PendingBill;
  if (body.kind !== "SALE" || body.counterBill !== true) throw new Error("Only counter sales can be queued.");
  const ticket = { body, at: Date.now() };
  try { persist(ticket); } catch {
    throw new Error("Cannot save on this device. Check storage before retrying.");
  }
  await mirror(ticket);
  const result=await sendTicket(ticket);
  if(result.data.queued)lanCopy(ticket);
  return result;
}

export function sendTicket(ticket: Ticket): Promise<Result> {
  const id = ticket.body.clientId;
  const current = inFlight.get(id);
  if (current) return current;
  const work = deliver(ticket).finally(() => inFlight.delete(id));
  inFlight.set(id, work);
  return work;
}

async function deliver(ticket: Ticket): Promise<Result> {
  const { body } = ticket;
  const key = keyOf(body.counterUser, body.clientId);
  const reference = body.clientId.slice(-8);
  const waiting = { data: { queued: true, reference } };
  if (typeof navigator !== "undefined" && navigator.onLine === false) return waiting;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch("/api/register", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body), signal: controller.signal, redirect: "error",
    });
    const json = await res.json();
    const billNo = json?.data?.details?.billNo;
    if (res.ok && json?.data?.details?.clientId === body.clientId && Number.isSafeInteger(billNo) && billNo > 0) {
      await mirror(ticket,true);
      localStorage.removeItem(key);
      changed();
      const gstDocNo = [json.gstDocNo, json.data.details.gstDocNo].find(v => typeof v === "string" && v.trim());
      const gstError = typeof json.gstError === "string" && json.gstError
        ? json.gstError : body.gstInvoice && !gstDocNo ? "Check the saved bill in GST Desk before issuing." : "";
      return { data: { reference, details: { billNo } }, ...(gstDocNo ? { gstDocNo } : {}), ...(gstError ? { gstError } : {}) };
    }
    if (verdict(res.status) === "refused" && localStorage.getItem(key)) {
      const refused={ ...ticket, error: String(json?.error || "HTTP " + res.status).slice(0, 200) };
      persist(refused);
      await mirror(refused);
    }
  } catch {
    // A timeout or unreadable reply may follow a committed sale. Replay the original ID.
  } finally {
    clearTimeout(timer);
  }
  return waiting;
}

export async function syncBills(user: string) {
  const sent: Result[] = [];
  for (const ticket of pendingBills(user)) {
    if (ticket.error) continue;
    const key = keyOf(user, ticket.body.clientId);
    if (!localStorage.getItem(key)) continue;
    const result = await sendTicket(ticket);
    if (!result.data.queued) sent.push(result);
    else if (!pendingBills(user).find(t => t.body.clientId === ticket.body.clientId)?.error) break;
  }
  return sent;
}

export function restoreTicket(user:string,ticket:Ticket){
 if(!user||user!==ticket.body.counterUser||pendingBills(user).some(t=>t.body.clientId===ticket.body.clientId))return;
 persist({...ticket,error:"Recovered copy. Check bill before retrying. / ಮೊದಲು ಬಿಲ್ ಪರಿಶೀಲಿಸಿ"});
}
