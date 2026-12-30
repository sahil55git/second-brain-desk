import { it, expect } from "vitest";
import {
  rollout,
  needsUpdate,
  revisionChanged,
  defaultRollout,
} from "../rollout";
it("rejects malformed flags and avoids downgrade offers", () => {
  expect(rollout({ ...defaultRollout, android: -1 })).toBeNull();
  expect(rollout({ ...defaultRollout, sync: "true" })).toBeNull();
  expect(needsUpdate(5, 4)).toBe(false);
  expect(needsUpdate(4, 5)).toBe(true);
  expect(revisionChanged("1", "1")).toBe(false);
  expect(revisionChanged("1", "2")).toBe(true);
});
