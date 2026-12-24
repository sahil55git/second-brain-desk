import { yieldSnapshotFrom } from "./mfgCalculations";
import { shiftDay } from "./ownerProfit";

export function orderQty(
  stock: number | null,
  perDay: number | null,
  target: number | null,
  incoming = 0,
) {
  if (
    stock === null ||
    stock < 0 ||
    perDay === null ||
    perDay <= 0 ||
    target === null ||
    target <= 0 ||
    incoming < 0 ||
    ![stock, perDay, target, incoming].every(Number.isFinite)
  )
    return null;
  return Math.max(0, Number((perDay * target - stock - incoming).toFixed(3)));
}
export type Quote = {
  item: string;
  name: string;
  unit: string;
  supplier: string;
  party: string;
  day: string;
  rate: number;
};
export function comparePrices(rows: Quote[]) {
  const groups = new Map<string, Map<string, Quote[]>>();
  for (const r of rows) {
    const key = JSON.stringify([r.item, r.unit]);
    const group = groups.get(key) ?? new Map<string, Quote[]>();
    groups.set(key, group);
    const list = group.get(r.party) ?? [];
    list.push(r);
    group.set(r.party, list);
  }
  return Array.from(groups.values(), (g) => {
    const vendors = Array.from(g.values(), (list) => {
      list.sort((a, b) => b.day.localeCompare(a.day));
      const [last, prior] = list;
      return {
        ...last,
        change: prior ? last.rate - prior.rate : null,
        prior: prior?.day ?? null,
      };
    }).sort((a, b) => a.rate - b.rate);
    return { name: vendors[0].name, unit: vendors[0].unit, vendors };
  });
}

export type Movement = {
  party: string | null;
  name: string | null;
  day: string;
  amount: number;
  kind: "sale" | "receipt" | "refund";
};
export function creditQueue(rows: Movement[], today: string) {
  const groups = new Map<string, Movement[]>();
  let unlinked = 0;
  for (const r of rows) {
    if (!r.amount || r.day > today) continue;
    if (!r.party) unlinked++;
    const key = r.party ? "id:" + r.party : "name:" + (r.name?.trim() || "");
    const list = groups.get(key) ?? [];
    list.push(r);
    groups.set(key, list);
  }
  const accounts = Array.from(groups.values(), (list) => {
    list.sort((a, b) => a.day.localeCompare(b.day));
    let given = 0,
      paid = 0,
      refunded = 0;
    for (const r of list) {
      if (r.kind === "sale") given += r.amount;
      else if (r.kind === "receipt") paid += r.amount;
      else refunded += r.amount;
    }
    const balance = given - paid - refunded;
    let covered = paid + refunded;
    let oldest: string | null = null;
    for (const r of list) {
      if (r.kind !== "sale") continue;
      covered -= r.amount;
      if (covered < 0) {
        oldest = r.day;
        break;
      }
    }
    const last = list[list.length - 1];
    const age = oldest
      ? Math.round((Date.parse(today) - Date.parse(oldest)) / 86400000)
      : null;
    return {
      name: last.name?.trim() || "Missing customer name",
      linked: !!last.party,
      reference: last.party?.slice(-6),
      last: last.day,
      given,
      paid,
      refunded,
      balance,
      oldest,
      age,
    };
  })
    .filter((a) => a.balance !== 0)
    .sort((a, b) => (b.age ?? -1) - (a.age ?? -1) || b.balance - a.balance);
  return {
    accounts,
    unlinked,
    outstanding: accounts.reduce((n, a) => n + Math.max(0, a.balance), 0),
  };
}

type Batch = Parameters<typeof yieldSnapshotFrom>[0] & {
  date: string;
  barrel: string;
  mill: string | null;
  productItem: string;
};
type Log = {
  machine: string;
  hours: number | null;
  powerUnits: number | null;
  downtimeMin: number | null;
  kind: string;
};
export function millEfficiency(batches: Batch[], logs: Log[], today: string) {
  const from = shiftDay(today, -29),
    previous = shiftDay(today, -59);
  const groups = new Map<
    string,
    {
      mill: string;
      product: string;
      seed: number;
      oil: number;
      expected: number;
      cake: number;
      priorSeed: number;
      priorOil: number;
      pending: number;
      completed: number;
      flags: string[];
    }
  >();
  for (const b of batches) {
    if (b.date < previous || b.date > today) continue;
    const mill = b.mill?.trim() || "Unassigned",
      product = b.productItem;
    const key = JSON.stringify([mill, product]);
    const row = groups.get(key) ?? {
      mill,
      product,
      seed: 0,
      oil: 0,
      expected: 0,
      cake: 0,
      priorSeed: 0,
      priorOil: 0,
      pending: 0,
      completed: 0,
      flags: [] as string[],
    };
    groups.set(key, row);
    const y = yieldSnapshotFrom(b);
    if (
      !y.complete ||
      y.actualOilKg === null ||
      y.actualCakeKg === null ||
      y.totalSeedKg <= 0
    ) {
      if (b.date >= from) row.pending++;
      continue;
    }
    if (b.date < from) {
      row.priorSeed += y.totalSeedKg;
      row.priorOil += y.actualOilKg;
      continue;
    }
    row.completed++;
    row.seed += y.totalSeedKg;
    row.oil += y.actualOilKg;
    row.expected += y.systemOilKg ?? (y.totalSeedKg * y.refOilPct) / 100;
    row.cake += y.actualCakeKg;
    const reasons = [
      y.massBalanceFlagged && "mass balance",
      y.shortExtraFlagged && "oil difference",
      y.yieldPoor && "low yield",
      y.cakeFlagged && "cake difference",
    ].filter(Boolean);
    if (reasons.length)
      row.flags.push(b.barrel + " · " + b.date + " · " + reasons.join(", "));
  }
  const machines = new Map<
    string,
    { name: string; hours: number; power: number | null; down: number | null }
  >();
  for (const l of logs) {
    const name = l.machine.trim();
    const m = machines.get(name) ?? { name, hours: 0, power: null, down: null };
    if (l.kind === "run") m.hours += l.hours ?? 0;
    if (l.powerUnits !== null) m.power = (m.power ?? 0) + l.powerUnits;
    if (l.downtimeMin !== null) m.down = (m.down ?? 0) + l.downtimeMin;
    machines.set(name, m);
  }
  return {
    mills: Array.from(groups.values())
      .filter((r) => r.completed || r.pending)
      .map((r) => ({
        ...r,
        yieldPct: r.seed ? (100 * r.oil) / r.seed : null,
        priorPct: r.priorSeed ? (100 * r.priorOil) / r.priorSeed : null,
      })),
    machines: Array.from(machines.values(), (m) => {
      const seed = Array.from(groups.values())
        .filter((g) => g.mill === m.name && g.mill !== "Unassigned")
        .reduce((n, g) => n + g.seed, 0);
      return {
        ...m,
        perHour: seed && m.hours ? seed / m.hours : null,
        perQuintal: seed && m.power !== null ? (100 * m.power) / seed : null,
      };
    }),
  };
}
