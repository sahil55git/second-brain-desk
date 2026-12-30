export const defaultRollout = {
  sync: true,
  command: true,
  errors: true,
  android: 0,
};
export function rollout(v: unknown) {
  const r = v as typeof defaultRollout;
  return r &&
    typeof r.sync === "boolean" &&
    typeof r.command === "boolean" &&
    typeof r.errors === "boolean" &&
    Number.isSafeInteger(r.android) &&
    r.android >= 0 &&
    r.android <= 2147483647
    ? { sync: r.sync, command: r.command, errors: r.errors, android: r.android }
    : null;
}
export function needsUpdate(current: number, approved: number) {
  return current > 0 && approved > current;
}
export function revisionChanged(before: string, next: string) {
  return !!before && /^\d+$/.test(next) && before !== next;
}
