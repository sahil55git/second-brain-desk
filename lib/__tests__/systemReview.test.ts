import { expect, it } from "vitest";
import { metric, minutes, releaseLabel, isIdle } from "../systemReview";
it("accepts only known event codes without sensitive payloads", () => {
  expect(metric({ code: "Bridge interrupted", password: "secret" })).toEqual({
    code: "Bridge interrupted",
    duration: null,
  });
  expect(metric({ code: "customer 100" })).toBeNull();
  expect(metric({ code: "Dashboard load", duration: -3 })).toBeNull();
  expect(releaseLabel("not a sha")).toBe("Local build");
});
it("does not lock by default and checks both elapsed time and clock changes", () => {
  expect(minutes(-1)).toBeNull();
  expect(isIdle(0, 60000, 0)).toBe(false);
  expect(isIdle(0, 60000, 1)).toBe(true);
  expect(isIdle(1000, 0, 1)).toBe(true);
});
import { acknowledged, scaleBlock } from "../scaleReceipt";
it("requires a scale receipt and never drops the oldest reading for a new one", () => {
  expect(acknowledged("<html>Login</html>")).toBe(false);
  expect(acknowledged({ ok: true })).toBe(false);
  expect(acknowledged({ ok: true, id: "1", duplicate: true })).toBe(true);
  expect(scaleBlock("a", "a", 0, 300)).toBeTruthy();
  expect(scaleBlock("a", "b", 300, 300)).toBeTruthy();
  expect(scaleBlock("a", "b", 299, 300)).toBeNull();
});
