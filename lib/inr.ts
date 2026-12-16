// INR at the posting boundary. Keep weights and rates at their input precision.
// Convert the decimal spelling of each operand before multiplying, including 1e-7.
function decimal(value: number) {
  const [base, exponent] = String(value).split("e");
  const [whole, fraction = ""] = base.split(".");
  const scale = fraction.length - Number(exponent || 0);
  const power = BigInt("1" + "0".repeat(Math.abs(scale)));
  const digits = BigInt(whole + fraction);
  return scale < 0 ? { n: digits * power, d: BigInt(1) } : { n: digits, d: power };
}

// Nearest paisa, half away from zero. Reject unsafe integers before storage.
function nearest(n: bigint, d: bigint): number {
  const negative = n < BigInt(0);
  const magnitude = negative ? -n : n;
  const result = Number((magnitude + d / BigInt(2)) / d);
  if (!Number.isSafeInteger(result)) return NaN;
  return negative && result ? -result : result;
}

export function paise(value: number): number {
  if (!Number.isFinite(value)) return NaN;
  const scaled = value * 100;
  if (Number.isSafeInteger(scaled)) return scaled || 0;
  const { n, d } = decimal(value);
  return nearest(n * BigInt(100), d);
}

export const roundInr = (value: number) => paise(value) / 100;

export function priceInr(qty: number, rate: number, discountPct = 0): number {
  if (![qty, rate, discountPct].every(Number.isFinite)) return NaN;
  const q = decimal(qty), r = decimal(rate), off = decimal(discountPct);
  return nearest(q.n * r.n * (BigInt(100) * off.d - off.n), q.d * r.d * off.d) / 100;
}

export function percentInr(amount: number, pct: number): number {
  if (!Number.isFinite(amount) || !Number.isFinite(pct)) return NaN;
  const a = decimal(amount), p = decimal(pct);
  return nearest(a.n * p.n, a.d * p.d) / 100;
}
