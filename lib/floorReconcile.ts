import { adjustmentsFor, type CountLine, type StackNow } from "./stockCount";
const norm = (s: string | null) => s?.trim().toLowerCase() || "";
export function floorReview(lines: CountLine[], stacks: StackNow[]) {
  const by = new Map(stacks.map((s) => [norm(s.stack), s.bagsLeft]));
  const links = lines.map((l) =>
    l.kind === "stack"
      ? norm(l.stack)
      : l.kind === "tank"
        ? norm(l.tankKey)
        : "",
  );
  const reviewed = lines.map((l, i) => {
    const link = links[i];
    const duplicate =
      !!link &&
      lines.some((x, j) => i !== j && x.kind === l.kind && links[j] === link);
    const now = l.kind === "stack" ? (by.get(link) ?? null) : null;
    let issue = "";
    if (!l.key || lines.some((x, j) => i !== j && x.key === l.key))
      issue = "Duplicate or missing plan ID";
    else if (duplicate)
      issue = "Multiple positions share this link. Verify the layout.";
    else if (l.kind === "stack") {
      if (now === null) issue = "No open stack found. Check the godown link.";
      else if (
        norm(l.unit) !== "bags" ||
        !Number.isFinite(l.kgEach) ||
        l.kgEach <= 0
      )
        issue = "Check bag unit and weight.";
      else if (
        !Number.isSafeInteger(now) ||
        now < 0 ||
        (l.counted != null &&
          (!Number.isSafeInteger(l.counted) || l.counted < 0))
      )
        issue = "Check whole bag quantities.";
    }
    return { line: l, now, issue };
  });
  const safe = reviewed.filter((x) => !x.issue).map((x) => x.line);
  const adjustments = adjustmentsFor(
    safe,
    safe.map((l) => l.key),
    stacks,
  );
  return { reviewed, adjustments };
}
export type FloorPreview = ReturnType<typeof floorReview> & {
  version: string;
  place: string;
};
