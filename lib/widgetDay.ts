import { prisma } from "./db";
import type { loadHubData } from "./hubData";

type Snapshot = Pick<Awaited<ReturnType<typeof loadHubData>>, "register" | "jobWork">;

export async function widgetDay(today: string, name: string, data: Snapshot | null) {
  if (data) {
    // Hub rows are newest first. The cashier groups split bills in creation order.
    const saleRows = data.register.filter(row => row.date === today).sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const jwOpen = { count: 0, kg: 0 };
    for (const lot of data.jobWork) {
      if (lot.settled) continue;
      jwOpen.count++;
      jwOpen.kg += lot.seedKg;
    }
    return { saleRows, mine: saleRows.filter(row => row.createdByName === name), jwOpen };
  }
  const [saleRows, open] = await Promise.all([
    prisma.registerEntry.findMany({ where: { date: today }, orderBy: { createdAt: "asc" } }),
    prisma.jobWorkIntake.aggregate({ where: { settled: false }, _count: true, _sum: { seedKg: true } }),
  ]);
  return {
    saleRows, mine: saleRows.filter(row => row.createdByName === name),
    jwOpen: { count: open._count, kg: open._sum.seedKg ?? 0 },
  };
}
