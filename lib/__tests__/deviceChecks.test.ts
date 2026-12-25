import { it, expect } from "vitest";
import {
  bridgeNeedsRestart,
  readingStatus,
  receiptStatus,
  readReceipt,
} from "../deviceChecks";
import { DEAD_MS, SILENT_MS } from "../scaleLink";
it("reconnects a frozen or disconnected bridge, ignores stale weights", () => {
  expect(bridgeNeedsRestart(true, 1, DEAD_MS + 2)).toBe(true);
  expect(bridgeNeedsRestart(false, 100, 100)).toBe(true);
  expect(bridgeNeedsRestart(true, 100, 100)).toBe(false);
  expect(readingStatus(1, true, SILENT_MS + 2)).toContain("Old");
  expect(readingStatus(10, false, 11)).toContain("Waiting");
});
it("separates archive age from successful restore of that exact file", () => {
  const r = {
    format: "desk-v1",
    kind: "check",
    digest: "a".repeat(64),
    created: 100,
    checked: 150,
  };
  const check = readReceipt(JSON.stringify(r), 200000);
  const drill = readReceipt(JSON.stringify({ ...r, kind: "drill" }), 200000);
  expect(receiptStatus(check, undefined, 200000)).toEqual({
    fresh: true,
    same: false,
  });
  expect(receiptStatus(check, drill, 200000).same).toBe(true);
  expect(
    receiptStatus(check, { ...drill, digest: "b".repeat(64) }, 200000).same,
  ).toBe(false);
  expect(receiptStatus(check, drill, 87000000).fresh).toBe(false);
  expect(() => readReceipt(JSON.stringify(r), 100000)).toThrow();
  expect(() => readReceipt("{}", 200000)).toThrow();
});
