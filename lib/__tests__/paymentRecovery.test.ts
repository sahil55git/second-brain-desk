import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { acknowledge, attempts, checkPayment, trackRequest } from "../paymentRecovery";

const data = new Map<string, string>();
const network = vi.fn();
const payment = { ids: ["bill"], action: "cashOk", given: 200 };
const submit = () => trackRequest("alice", "52", payment);
beforeEach(() => {
  data.clear();
  network.mockReset();
  vi.stubGlobal("fetch", network);
  vi.stubGlobal("localStorage", {
    get length() { return data.size; },
    key: (n: number) => Array.from(data.keys())[n],
    getItem: (k: string) => data.get(k) ?? null,
    setItem: (k: string, v: string) => data.set(k, v),
    removeItem: (k: string) => data.delete(k),
  });
});
afterEach(() => { vi.unstubAllGlobals(); });

it("blocks repeated taps and clears a confirmed payment", async () => {
  network.mockResolvedValueOnce(Response.json({ data: { track: { cashOk: {} } } }));
  const first = submit();
  await expect(submit()).rejects.toThrow("review");
  expect((await first).ok).toBe(true);
  expect(network).toHaveBeenCalledTimes(1);
  expect(attempts("alice")).toEqual([]);
});

it.each([true, false])("checks a lost response without repeating the original action, posted=%s", async posted => {
  network.mockRejectedValueOnce(new TypeError("Disconnected"));
  await expect(submit()).rejects.toThrow("unconfirmed");
  const [item] = attempts("alice");
  expect(attempts("bob")).toEqual([]);
  expect(item).not.toHaveProperty("given");
  acknowledge(item);
  expect(attempts("alice")).toHaveLength(1);
  await expect(submit()).rejects.toThrow("review");
  network.mockResolvedValueOnce(Response.json({ attempt: item.attempt, posted }));
  await checkPayment(item);
  expect(network.mock.calls[1][0]).toBe("/api/register/bill-track/recovery");
  expect(attempts("alice")[0].outcome).toBe(posted ? "posted" : "closed");
  acknowledge(attempts("alice")[0]);
  expect(data.size).toBe(0);
});

it("keeps an unrelated reply or an expired login unresolved", async () => {
  network.mockResolvedValueOnce(new Response("login"));
  await expect(submit()).rejects.toThrow();
  network.mockResolvedValueOnce(Response.json({ attempt: "other", posted: true }));
  await expect(checkPayment(attempts("alice")[0])).rejects.toThrow();
  expect(attempts("alice")[0].outcome).toBeUndefined();
});

it("retains a refused collection for review and never stores proof", async () => {
  network.mockResolvedValueOnce(Response.json({ error: "already paid" }, { status: 409 }));
  await trackRequest("alice", "52", { ids: ["bill"], action: "upiOk", ref: "private-reference" });
  expect(attempts("alice")[0].outcome).toBe("refused");
  expect(Array.from(data.values()).join("")).not.toContain("private-reference");
});
