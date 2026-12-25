import { DEAD_MS, SILENT_MS } from "./scaleLink";
export function bridgeNeedsRestart(
  open: boolean,
  lastPacket: number,
  now: number,
) {
  return !open || now - lastPacket > DEAD_MS || lastPacket > now;
}
export function readingStatus(
  received: number | undefined,
  stable: boolean | undefined,
  now: number,
) {
  if (received === undefined) return "No reading";
  if (now < received || now - received > SILENT_MS)
    return "Old reading · weigh again";
  return stable ? "Stable reading" : "Waiting for stable weight";
}
export type Receipt = {
  kind: "check" | "drill";
  created: number;
  checked: number;
  digest: string;
};
export function readReceipt(raw: string, now: number): Receipt {
  const r = JSON.parse(raw);
  if (
    r?.format !== "desk-v1" ||
    !["check", "drill"].includes(r.kind) ||
    typeof r.digest !== "string" ||
    !/^[a-f0-9]{64}$/.test(r.digest) ||
    !Number.isSafeInteger(r.created) ||
    !Number.isSafeInteger(r.checked) ||
    r.created <= 0 ||
    r.created > r.checked ||
    r.checked * 1000 > now
  )
    throw Error("Invalid recovery report");
  return {
    kind: r.kind,
    created: r.created,
    checked: r.checked,
    digest: r.digest,
  };
}
export function receiptStatus(
  check: Receipt | undefined,
  drill: Receipt | undefined,
  now: number,
) {
  const fresh =
    !!check &&
    check.kind === "check" &&
    check.checked * 1000 <= now &&
    now - check.created * 1000 <= 86400000;
  const same =
    !!check &&
    !!drill &&
    drill.kind === "drill" &&
    drill.digest === check.digest;
  return { fresh, same };
}
