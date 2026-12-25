import { it, expect, vi, afterEach } from "vitest";
import { recordEvent, recentEvents } from "../deviceLog";
afterEach(() => {
  vi.unstubAllGlobals();
});
it("keeps only bounded event codes and coalesces repeated failures", () => {
  let data = '[{"code":"sensitive text","at":123,"count":1}]';
  vi.stubGlobal("localStorage", {
    getItem: () => data,
    setItem: (_: string, s: string) => {
      data = s;
    },
  });
  recordEvent("Entry refused");
  recordEvent("Entry refused");
  expect(recentEvents()).toHaveLength(1);
  expect(recentEvents()[0].count).toBe(2);
  for (let i = 0; i < 50; i++)
    recordEvent(i % 2 ? "Bridge interrupted" : "Bridge restored");
  expect(recentEvents()).toHaveLength(20);
});
