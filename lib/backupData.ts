// table → prisma delegate name; tables with secrets are not listed
export const TABLES = [
  "party", "item", "businessSettings", "salesInvoice", "salesLineItem", "salesReturn", "purchaseBill", "purchaseLineItem", "expense", "jobWorkIntake", "dailyClosing",
  "mfgBatch", "tankReading", "tankMovement", "registerEntry", "registerConfig", "oilReceipt", "barrel", "barrelEvent", "fleetBarrel", "fleetEvent", "heldBill", "stockAdjustment",
  "cashMemoTotal", "cashHandover", "cashTallyLog", "labelTemplate", "employee", "employeeEntry", "employeeEvent", "udhaarNote", "attendance", "task", "purchaseOrder",
  "machineLog", "customerOrder", "opsRecord", "appSetting", "jobWorkDayOutput", "counterSeq", "auditLog",
] as const;
const DROP: Record<string, string[]> = { attendance: ["photo"], appSetting: [] };

type Row = Record<string, unknown>;
export async function collectBackup(read: (table: typeof TABLES[number]) => Promise<Row[]>) {
  const all: Record<string, Row[]> = {};
  for (const table of TABLES) {
    try {
      const rows = await read(table);
      all[table] = rows.map(row => {
        const clean = { ...row };
        for (const key of DROP[table] || []) delete clean[key];
        return clean;
      });
    } catch {
      throw new Error("Backup stopped. Could not read " + table + ". No complete export was made.");
    }
  }
  return all;
}
