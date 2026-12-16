// Rupees in words, Indian numbering (crore / lakh / thousand), for printed invoices.
const A = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const B = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const two = (n: number) => (n < 20 ? A[n] : B[Math.floor(n / 10)] + (n % 10 ? " " + A[n % 10] : ""));
const three = (n: number) => (n >= 100 ? A[Math.floor(n / 100)] + " Hundred" + (n % 100 ? " " + two(n % 100) : "") : two(n));

export function rupeesInWords(amount: number): string {
  const neg = amount < 0;
  const paise = Math.round(Math.abs(amount) * 100);
  let r = Math.floor(paise / 100);
  const p = paise % 100;
  if (r === 0 && p === 0) return "Zero Rupees Only";
  const parts: string[] = [];
  const cr = Math.floor(r / 10000000);
  r %= 10000000;
  const lk = Math.floor(r / 100000);
  r %= 100000;
  const th = Math.floor(r / 1000);
  r %= 1000;
  if (cr) parts.push(three(cr) + " Crore");
  if (lk) parts.push(two(lk) + " Lakh");
  if (th) parts.push(two(th) + " Thousand");
  if (r) parts.push(three(r));
  const rs = parts.length ? parts.join(" ") + " Rupees" : "";
  const ps = p ? (rs ? " and " : "") + two(p) + " Paise" : "";
  return (neg ? "Minus " : "") + rs + ps + " Only";
}
