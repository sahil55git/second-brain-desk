import { events } from "./deviceLog";
export function metric(input: unknown) {
  if (!input || typeof input !== "object") return null;
  const { code, duration } = input as { code?: unknown; duration?: unknown };
  if (
    code === "Dashboard load" &&
    typeof duration === "number" &&
    Number.isSafeInteger(duration) &&
    duration >= 0 &&
    duration <= 2147483647
  )
    return { code, duration };
  return typeof code === "string" && events.some((x) => x === code)
    ? { code, duration: null }
    : null;
}
export function minutes(value: unknown) {
  return typeof value === "number" &&
    Number.isSafeInteger(value) &&
    value >= 0 &&
    value <= 1440
    ? value
    : null;
}
export function releaseLabel(sha?: string) {
  return sha && /^[a-f0-9]{40}$/i.test(sha) ? sha.slice(0, 10) : "Local build";
}
export function isIdle(last: number, now: number, timeout: number) {
  return timeout > 0 && (now < last || now - last >= timeout * 60000);
}
