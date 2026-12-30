import {setOperator,personalKey} from "../operatorQueue";
import { vi, it, expect, beforeEach, afterEach } from "vitest";
import {
  outboxSend,
  flushOutbox,
  outbox,
  OUT_KEY,
  storageProblem,
} from "../outbox";
const rows = new Map<string, string>();
const device = {
  getItem: (k: string) => rows.get(k) ?? null,
  setItem: (k: string, v: string) => rows.set(k, v),
};
const job = {
  desk: "jobwork" as const,
  label: "Test",
  url: "/api/job-work",
  json: { seedKg: 12 },
};
beforeEach(() => {
  setOperator("first");rows.clear();
  vi.stubGlobal("window", { localStorage: device, dispatchEvent: vi.fn() });
  vi.stubGlobal("CustomEvent", Event);
  vi.stubGlobal("navigator", { onLine: true });
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it("retains the original ID on login HTML and replays it once", async () => {
  const send = vi
    .fn()
    .mockResolvedValueOnce(new Response("<html>"))
    .mockResolvedValueOnce(Response.json({ data: { id: "saved" } }));
  vi.stubGlobal("fetch", send);
  expect((await outboxSend(job)).queued).toBe(true);
  const id = outbox()[0].id;
  await Promise.all([flushOutbox(), flushOutbox()]);
  expect(send).toHaveBeenCalledTimes(2);
  expect(JSON.parse(send.mock.calls[1][1].body).clientId).toBe(id);
  expect(outbox()).toHaveLength(0);
});
it("does not claim success on quota failure or replace unreadable records", async () => {
  vi.stubGlobal("navigator", { onLine: false });
  vi.spyOn(device, "setItem").mockImplementationOnce(() => {
    throw Error("quota");
  });
  await expect(outboxSend(job)).rejects.toThrow("storage");
  rows.set(personalKey(OUT_KEY), "corrupt");
  expect(storageProblem()).toBe(true);
  await expect(outboxSend(job)).rejects.toThrow("storage");
  expect(rows.get(personalKey(OUT_KEY))).toBe("corrupt");
});

it("keeps a waiting job with its original operator on a shared tablet",async()=>{
 vi.stubGlobal("navigator",{onLine:false});
 await outboxSend(job);
 setOperator("second");
 expect(outbox()).toEqual([]);
 setOperator("first");
 expect(outbox()).toHaveLength(1);
});
