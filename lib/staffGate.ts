import { NextResponse } from "next/server";
import { accessFor } from "./accessServer";
import { canFn, type FnKey } from "./access";
import { parseCounterConfig, type StaffLock } from "./counterConfig";
import { prisma, safeDbCall } from "./db";
import { writeAudit, type AuditUser } from "./auditServer";

type User = AuditUser & { username: string };

export function unavailable() {
  return NextResponse.json({ error: "Cannot verify permissions. Retry when connected." }, { status: 503 });
}

// Record only a controlled action label and login, never request bodies or credentials.
export async function restricted(user: User, action: string) {
  const log = await safeDbCall(() => prisma.$transaction(tx =>
    writeAudit(tx, { ...user, name: user.username }, "DENY", "StaffAccess", user.username, action)
  ));
  if (!log.ok) console.warn("Restricted action could not be logged");
  return NextResponse.json({ error: "Supervisor access required. Ask the manager or owner." }, { status: 403 });
}

export async function gate(user: User, keys: FnKey[], lock?: StaffLock) {
  if (user.isOwner) return null;
  const a = await accessFor(user.username);
  if (!a) return unavailable();
  if (!a.active || a.isOwner || keys.some(k => !canFn(a.perms,k))) return restricted(user, "Blocked: " + keys.join(" / "));
  if (lock) {
    const cfg = await safeDbCall(() => prisma.appSetting.findUnique({ where: { key: "counter" } }));
    if (!cfg.ok) return unavailable();
    if (parseCounterConfig(cfg.data?.data, []).staffLocks.includes(lock)) return restricted(user, "Counter lock: " + lock);
  }
  return null;
}
