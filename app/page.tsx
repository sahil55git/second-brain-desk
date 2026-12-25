import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma, safeDbCall } from "@/lib/db";
import { accessFor } from "@/lib/accessServer";
import { BUILTIN_PROFILES, OWNER_PERMS, billsFor, effectivePerms } from "@/lib/access";
import DeskTabs from "@/components/DeskTabs";
import CustomizeButton from "@/components/CustomizeButton";
import SignOutButton from "@/components/SignOutButton";
import { BrandMark } from "@/components/ui/Icons";
import type {
  DailyClosingDTO,
  JobWorkIntakeDTO,
  JobWorkDayOutputDTO,
  MfgBatchDTO,
  PartyDTO,
  ItemDTO,
  BusinessSettingsDTO,
  SalesInvoiceDTO,
  PurchaseBillDTO,
  ExpenseDTO,
  VyaparSnapshotDTO,
} from "@/lib/types";

export const dynamic = "force-dynamic";

export default async function Home() {
  const session = await getServerSession(authOptions);
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const isOwner = (session?.user as any)?.role === "OWNER";

  // Staff only receive the data of the pages their profile includes (not just hidden tabs).
  const acc = isOwner ? null : await accessFor(String((session?.user as { username?: string } | undefined)?.username || ""));
  const perms = isOwner ? OWNER_PERMS : acc ? acc.perms : effectivePerms(false, BUILTIN_PROFILES[1].perms);
  const pg = perms.pg;
  const mayJob = pg.jobwork || pg.register;
  const mayParties = pg.parties || pg.register || pg.sales || pg.jobwork;
  const maySales = pg.sales || pg.register;
  const mayBuy = pg.register || pg.stock || pg.mfg;

  const [
    jobWorkResult,
    closingResult,
    mfgResult,
    partiesResult,
    itemsResult,
    settingsResult,
    salesResult,
    purchasesResult,
    expensesResult,
    vyaparResult,
    outputsResult,
  ] = await Promise.all([
    safeDbCall(() => prisma.jobWorkIntake.findMany({ orderBy: { createdAt: "desc" } })),
    safeDbCall(() => prisma.dailyClosing.findMany({ orderBy: { createdAt: "desc" } })),
    safeDbCall(() => prisma.mfgBatch.findMany({ orderBy: { createdAt: "desc" } })),
    safeDbCall(() => prisma.party.findMany({ orderBy: { createdAt: "desc" } })),
    safeDbCall(() => prisma.item.findMany({ orderBy: { createdAt: "desc" } })),
    // Business settings are read by everyone: Sales/Purchase need the home
    // state (CGST/SGST vs IGST), default GST rate, and invoice prefix, and the
    // GSTIN prints on every invoice a Staff member creates anyway. EDITING
    // settings stays Owner-only (the Settings tab is hidden from Staff, and
    // PATCH /api/settings refuses non-Owner sessions).
    safeDbCall(async () => {
      const existing = await prisma.businessSettings.findUnique({ where: { id: "singleton" } });
      return existing || prisma.businessSettings.create({ data: { id: "singleton" } });
    }),
    safeDbCall(() =>
      prisma.salesInvoice.findMany({
        orderBy: { createdAt: "desc" },
        include: { lineItems: true, party: { select: { id: true, name: true } } },
      })
    ),
    safeDbCall(() =>
      prisma.purchaseBill.findMany({
        orderBy: { createdAt: "desc" },
        include: { lineItems: true, party: { select: { id: true, name: true } } },
      })
    ),
    safeDbCall(() =>
      prisma.expense.findMany({
        orderBy: { createdAt: "desc" },
        include: { party: { select: { id: true, name: true } } },
      })
    ),
    // Vyapar snapshot is Owner-only (financial totals) — never fetched for a
    // Staff session, matching /api/vyapar's own server-side check and the
    // Owner-only tab in DeskTabs.
    isOwner
      ? safeDbCall(() => prisma.vyaparSnapshot.findUnique({ where: { id: "singleton" } }))
      : Promise.resolve({ ok: true as const, data: null }),
    safeDbCall(() => prisma.jobWorkDayOutput.findMany({ orderBy: { date: "desc" }, take: 400 })),
  ]);

  const dbError = !jobWorkResult.ok
    ? jobWorkResult.error
    : !closingResult.ok
    ? closingResult.error
    : !mfgResult.ok
    ? mfgResult.error
    : !partiesResult.ok
    ? partiesResult.error
    : !itemsResult.ok
    ? itemsResult.error
    : !salesResult.ok
    ? salesResult.error
    : !purchasesResult.ok
    ? purchasesResult.error
    : !expensesResult.ok
    ? expensesResult.error
    : null;

  const s = <T,>(r: { ok: true; data: unknown } | { ok: false }): T[] =>
    r.ok ? (JSON.parse(JSON.stringify(r.data)) as T[]) : [];

  const jobWorkEntries = mayJob ? s<JobWorkIntakeDTO>(jobWorkResult) : [];
  // The output table is new; if it does not exist yet the desk just shows no outputs.
  const jobWorkOutputs = mayJob ? s<JobWorkDayOutputDTO>(outputsResult) : [];
  const closingEntries = pg.register ? s<DailyClosingDTO>(closingResult) : [];
  const mfgBatches = pg.mfg || pg.stock ? s<MfgBatchDTO>(mfgResult) : [];
  const parties = mayParties ? s<PartyDTO>(partiesResult) : [];
  const items = s<ItemDTO>(itemsResult);
  const sales = maySales ? s<SalesInvoiceDTO>(salesResult) : [];
  // supplier bills show what the shop pays: none for a profile with costs hidden (lib/access billsFor)
  const purchases = mayBuy ? billsFor(s<PurchaseBillDTO>(purchasesResult), perms) : [];
  const expenses = pg.register ? s<ExpenseDTO>(expensesResult) : [];
  const settings: BusinessSettingsDTO | null =
    settingsResult.ok && settingsResult.data
      ? JSON.parse(JSON.stringify(settingsResult.data))
      : null;
  const vyapar: VyaparSnapshotDTO | null =
    vyaparResult.ok && vyaparResult.data
      ? JSON.parse(JSON.stringify(vyaparResult.data))
      : null;

  const userName = session?.user?.name || "";
  const initial = userName.trim().slice(0, 1).toUpperCase();
  const todayLabel = new Date().toLocaleDateString("en-IN", { weekday: "short", day: "numeric", month: "short", timeZone: "Asia/Kolkata" });

  return (
    <main className="sb-app min-h-screen max-w-6xl mx-auto px-4 py-6 sm:px-6">
      <header className="sb-head mb-6 flex items-start justify-between gap-3">
        <div className="sb-brand">
          <span className="sb-logo" aria-hidden>
            <BrandMark size={22} />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl font-bold tracking-tight">{settings?.businessName?.trim() || "Mahadev Traders"}</h1>
            <p className="sb-tag text-sm opacity-70">
              <span className="sb-tag-full">Second Brain Desk — Job-Work, Manufacturing, Daily Closing, Sales, Purchase, Expenses, Parties, Inventory &amp; Reports.</span>
              <span className="sb-tag-short">Second Brain · {todayLabel}</span>
            </p>
          </div>
        </div>
        <div className="sb-actions flex flex-wrap items-center gap-2">
          <a
            href="/register"
            className="sb-cta px-3 py-1.5 text-sm font-semibold rounded-md bg-[var(--accent)] text-[var(--accent-contrast)]"
          >
            <span className="sb-cta-emoji">📒 </span>
            <span className="sb-cta-plus" aria-hidden>+ </span>Quick Register
          </a>
          {isOwner && (
            <>
              <a href="/reports/operations" className="px-3 py-2 text-sm font-semibold rounded-md bg-teal-800 text-white">▤ Today’s checks</a>
              <a href="/command" className="px-3 py-1.5 text-sm font-semibold rounded-md border border-black/10 dark:border-white/15">🛰️ Owner brief</a>
              <a href="/reports" className="px-3 py-1.5 text-sm font-semibold rounded-md border border-black/10 dark:border-white/15">
                <span className="sb-emoji">📊 </span>Reports
              </a>
              <a href="/settings" className="px-3 py-1.5 text-sm font-semibold rounded-md border border-black/10 dark:border-white/15">
                <span className="sb-emoji">⚙️ </span>Settings
              </a>
            </>
          )}
          <CustomizeButton />
          <SignOutButton />
          {initial && (
            <span className="sb-avatar" title={userName} aria-hidden>
              {initial}
            </span>
          )}
        </div>
      </header>

      {dbError && (
        <div className="mb-6 rounded-lg border border-amber-400 bg-amber-50 dark:bg-amber-950/40 dark:border-amber-700 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
          <strong className="font-semibold">Database not connected yet.</strong>{" "}
          Set <code className="font-mono">DATABASE_URL</code> and run{" "}
          <code className="font-mono">npx prisma db push</code> to enable saving and
          loading data. The forms below still render so you can see the UI.
          <div className="mt-1 text-xs opacity-70">{dbError}</div>
        </div>
      )}

      <DeskTabs
        initialJobWork={jobWorkEntries}
        initialJobWorkOutputs={jobWorkOutputs}
        outputsLoaded={outputsResult.ok}
        initialClosing={closingEntries}
        initialMfg={mfgBatches}
        initialParties={parties}
        initialItems={items}
        initialSettings={settings}
        initialSales={sales}
        initialPurchases={purchases}
        initialExpenses={expenses}
        initialVyapar={vyapar}
        dbConnected={!dbError}
      />
    </main>
  );
}
