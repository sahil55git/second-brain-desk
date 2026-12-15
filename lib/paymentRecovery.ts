// Only a reference goes on the device. Never queue payment proof or auto-replay a collection.
export const recoveryEvent = "desk-payment-review";
export interface Attempt {
  operator: string; attempt: string; billId: string; no: string; action: string;
  started: number; outcome?: "posted" | "closed" | "refused";
}
const prefix = (operator: string) => "desk-payment-v1:" + encodeURIComponent(operator) + ":";
const key = (item: Attempt) => prefix(item.operator) + item.attempt;
const sending = new Set<string>();
const notify = () => { if (typeof window !== "undefined") window.dispatchEvent(new Event(recoveryEvent)); };

export function attempts(operator: string): Attempt[] {
  const rows: Attempt[] = [];
  if (!operator) return rows;
  for (let i = 0; i < localStorage.length; i++) {
    const k = localStorage.key(i);
    if (!k?.startsWith(prefix(operator))) continue;
    const raw = localStorage.getItem(k);
    if (!raw) continue;
    const item: Attempt = JSON.parse(raw);
    if (item.operator !== operator || key(item) !== k) throw new Error("Check payment history storage.");
    rows.push(item);
  }
  return rows.sort((a, b) => b.started - a.started);
}

function store(item: Attempt) {
  localStorage.setItem(key(item), JSON.stringify(item));
  notify();
}
export function acknowledge(item: Attempt) {
  if (item.outcome) localStorage.removeItem(key(item));
  notify();
}
const url = "/api/register/bill-track";
const headers = { "Content-Type": "application/json" };
export function inProgress(item: Attempt) { return sending.has(item.attempt); }

export async function checkPayment(item: Attempt) {
  if (inProgress(item) || item.outcome) return;
  const res = await fetch(url + "/recovery", {
    method: "POST", headers, body: JSON.stringify(item), redirect: "error",
  });
  const answer = await res.json();
  if (!res.ok || answer.attempt !== item.attempt || typeof answer.posted !== "boolean") {
    throw new Error("Could not verify this payment. Sign in as the original operator and check again.");
  }
  store({ ...item, outcome: answer.posted ? "posted" : "closed" });
}

export async function trackRequest(operator: string, no: string, body: { ids: string[]; action: string; [key: string]: unknown }) {
  if (!["cashOk", "upiOk", "paidLater", "settle"].includes(body.action)) {
    return fetch(url, { method: "POST", headers, body: JSON.stringify(body) });
  }
  if (!operator) throw new Error("Sign in before recording payment.");
  const billId = body.ids[0];
  if (attempts(operator).some(a => !a.outcome && body.ids.includes(a.billId))) {
    throw new Error("Open Payment review for this bill before collecting again.");
  }
  const attempt = "p" + Array.from(crypto.getRandomValues(new Uint8Array(16)), n => n.toString(16).padStart(2, "0")).join("");
  const item: Attempt = { operator, attempt, billId, no, action: body.action, started: Date.now() };
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  sending.add(attempt);
  try {
    store(item);
    const res = await fetch(url, {
      method: "POST", headers, body: JSON.stringify({ ...body, operator, attempt }),
      signal: controller.signal, redirect: "error",
    });
    const data = await res.clone().json();
    if (res.ok && data?.data?.track) localStorage.removeItem(key(item));
    else if ([400, 403, 404, 409, 422].includes(res.status) && data?.error) store({ ...item, outcome: "refused" });
    else throw new Error("Uncertain result");
    return res;
  } catch {
    throw new Error("Payment unconfirmed. Check Payment review and the bill. Do not collect again.");
  } finally {
    clearTimeout(timer);
    sending.delete(attempt);
    notify();
  }
}
