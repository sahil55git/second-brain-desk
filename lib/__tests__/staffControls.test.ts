import { expect, it } from "vitest";
import { BUILTIN_PROFILES, normalizePerms, pathAllowed } from "../access";

it("keeps ordinary cash collection separate from supervisor powers", () => {
  const counter = BUILTIN_PROFILES.find(p => p.id === "counter")!.perms;
  expect(counter.fn).toMatchObject({sale:true,cashier:true,refund:false,correct:false,opening:false});
  expect(pathAllowed(counter,"/mill")).toBe(false);
  expect(pathAllowed(counter,"/api/mill/operations")).toBe(false);
  expect(pathAllowed(counter,"/register/cashier")).toBe(true);
  expect(pathAllowed(normalizePerms({fn:{cashier:false}},counter),"/register/cashier")).toBe(false);
  expect(pathAllowed(normalizePerms({fn:{jobwork:true}},counter),"/mill")).toBe(true);
  expect(pathAllowed(counter,"/settings")).toBe(false);
  expect(pathAllowed(counter,"/api/settings/app")).toBe(true);
  expect(normalizePerms({fn:{refund:true}},counter).fn).toMatchObject({refund:true,correct:false});
  expect(BUILTIN_PROFILES.find(p=>p.id==="manager")!.perms.fn).toMatchObject({refund:true,correct:true,opening:true});
});