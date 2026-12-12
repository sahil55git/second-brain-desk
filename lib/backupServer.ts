// Export one consistent snapshot. A missing delegate or failed read must abort the ZIP.
import { prisma } from "@/lib/db";
import { makeZip, toCsv } from "@/lib/zip";
import { collectBackup, TABLES } from "./backupData";

export async function backupZip(): Promise<{ bytes: Uint8Array; counts: Record<string, number> }> {
  const all = await prisma.$transaction(tx => collectBackup(table => {
    const delegate = tx[table] as unknown as { findMany(): Promise<Record<string, unknown>[]> };
    return delegate.findMany();
  }), { isolationLevel: "RepeatableRead", timeout: 45000 });
  const files: { name: string; data: string }[] = [];
  const counts: Record<string, number> = {};
  for (const t of TABLES) {
    const clean = all[t];
    counts[t] = clean.length;
    files.push({ name: `csv/${t}.csv`, data: toCsv(clean) });
  }
  files.unshift({ name: "backup.json", data: JSON.stringify({ version: 2, complete: true, included: TABLES, exportedAt: new Date().toISOString(), counts, tables: all }) });
  files.push({ name: "README.txt", data: "Second Brain Desk backup. backup.json lists the included business tables and counts; csv/ has one file per table (open in Excel / Google Sheets). This is a business export. Preserve database backups separately for full recovery. User accounts, attendance photos and attachments are excluded." });
  return { bytes: makeZip(files), counts };
}
