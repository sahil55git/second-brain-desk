export function acknowledged(body: unknown) {
  const r = body as { ok?: boolean; id?: unknown } | null;
  return r?.ok === true && typeof r.id === "string" && r.id.length > 0;
}
export function scaleBlock(
  previous: string,
  sample: string,
  size: number,
  limit: number,
) {
  if (previous === sample) return "Already recorded / ಈಗಾಗಲೇ ದಾಖಲಿಸಲಾಗಿದೆ";
  if (size >= limit) return "Queue full. Sync first / ಮೊದಲು ಸಿಂಕ್ ಮಾಡಿ";
  return null;
}
