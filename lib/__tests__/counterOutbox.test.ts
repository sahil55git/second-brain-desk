import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { pendingBills, submitBill, syncBills, sendTicket } from "../counterOutbox";

const sale = { kind: "SALE", counterBill: true, date: "2026-12-14", amountInr: 100.75 };
const network = vi.fn();
const values = new Map<string, string>();
const storage = {
  get length() { return values.size; },
  key: (i: number) => Array.from(values.keys())[i],
  setItem: (key: string, value: string) => values.set(key, value),
  getItem: (key: string) => values.get(key) ?? null,
  removeItem: (key: string) => values.delete(key),
};
const ack = (_url: string, init: RequestInit) =>
  Response.json({ data: { details: { clientId: JSON.parse(String(init.body)).clientId, billNo: 17 } } });

beforeEach(() => {
  network.mockReset();
  values.clear();
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("fetch", network);
  vi.stubGlobal("navigator", { onLine: true });
});
afterEach(() => { vi.unstubAllGlobals(); });

it("saves before sending and recovers a lost acknowledgement using the identical ID", async () => {
  let persisted = false;
  network.mockImplementationOnce(() => {
    persisted = pendingBills("alice").length === 1;
    throw new TypeError("connection lost after commit");
  }).mockImplementationOnce(ack);
  expect((await submitBill("alice", sale)).data.queued).toBe(true);
  expect(persisted).toBe(true);
  const recovered = await syncBills("alice");
  expect(recovered[0].data.details?.billNo).toBe(17);
  expect(network.mock.calls[0][1].body).toBe(network.mock.calls[1][1].body);
  expect(values.size).toBe(0);
});

it("survives offline reload, scopes by operator and coalesces concurrent retries", async () => {
  vi.stubGlobal("navigator", { onLine: false });
  await submitBill("alice", sale);
  expect(network).not.toHaveBeenCalled();
  vi.stubGlobal("navigator", { onLine: true });
  network.mockImplementation(ack);
  expect(await syncBills("bob")).toEqual([]);
  const [ticket] = pendingBills("alice");
  await Promise.all([sendTicket(ticket), sendTicket(ticket)]);
  expect(network).toHaveBeenCalledTimes(1);
  expect(values.size).toBe(0);
});

it("keeps transient failures and unconfirmed responses for retry", async () => {
  network.mockResolvedValueOnce(new Response("login"))
    .mockResolvedValueOnce(Response.json({}, { status: 401 }))
    .mockResolvedValueOnce(Response.json({}, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ data: { details: { billNo: 7, clientId: "other" } } }));
  await submitBill("a", sale);
  for (let i = 0; i < 3; i++) expect(await syncBills("a")).toEqual([]);
  expect(pendingBills("a")).toHaveLength(1);
  expect(pendingBills("a")[0].error).toBeUndefined();
});

it("keeps refused tickets for review without blocking later bills", async () => {
  vi.stubGlobal("navigator", { onLine: false });
  await submitBill("a", sale);
  await submitBill("a", sale);
  vi.stubGlobal("navigator", { onLine: true });
  network.mockResolvedValueOnce(Response.json({ error: "Check amount" }, { status: 400 })).mockImplementation(ack);
  expect(await syncBills("a")).toHaveLength(1);
  expect(pendingBills("a")[0].error).toBe("Check amount");
  await syncBills("a");
  expect(network).toHaveBeenCalledTimes(2);
});

it("does not send or report success if storage fails", async () => {
  vi.stubGlobal("localStorage", { setItem: () => { throw new Error("quota"); } });
  await expect(submitBill("alice", sale)).rejects.toThrow("storage");
  expect(network).not.toHaveBeenCalled();
});

it.each(["SC-123", null])("recovers a GST replay with stored number %s without reselling", async gstDocNo => {
  network.mockRejectedValueOnce(new Error("lost reply")).mockImplementationOnce((_url, init) =>
    Response.json({ duplicate: true, data: { details: { clientId: JSON.parse(init.body).clientId, billNo: 17, gstDocNo } } }));
  await submitBill("alice", { ...sale, gstInvoice: {} });
  const [result] = await syncBills("alice");
  expect(result.gstDocNo).toBe(gstDocNo ?? undefined);
  expect(!!result.gstError).toBe(!gstDocNo);
  expect(values.size).toBe(0);
  expect(network).toHaveBeenCalledTimes(2);
});

it("keeps recovered copies for manual review under the original login",async()=>{
 const {restoreTicket}=await import("../counterOutbox");
 network.mockRejectedValue(new Error("offline"));
 await submitBill("alice",sale);
 const ticket=pendingBills("alice")[0];
 values.clear();
 restoreTicket("bob",ticket);
 expect(values.size).toBe(0);
 restoreTicket("alice",ticket);
 expect(pendingBills("alice")[0].error).toMatch(/Recovered/);
 expect(await syncBills("alice")).toEqual([]);
});
