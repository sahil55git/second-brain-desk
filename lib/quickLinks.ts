// Quick links — one list of every business function with its own URL, so each
// can be a tile on the Quick links page (/go) or pinned to a phone home screen
// ("Add to Home screen" works on any of these addresses). Register links use
// ?open=<key>, which Quick Register turns into the right form on arrival.
import { linkOn, pathOn, type FeatureState } from "./features";

export type LinkGroup = "entry" | "jobwork" | "tally" | "mfg" | "print" | "office";

export interface QuickLink {
  id: string;
  icon: string;
  title: string;
  kn: string;
  desc: string;
  href: string;
  group: LinkGroup;
  ownerOnly?: boolean;
}

export const GROUP_META: Record<LinkGroup, { icon: string; title: string; kn: string }> = {
  entry: { icon: "📒", title: "Daily entries", kn: "ದಿನದ ಎಂಟ್ರಿ" },
  jobwork: { icon: "🌾", title: "Job-work", kn: "ಜಾಬ್-ವರ್ಕ್" },
  tally: { icon: "🧮", title: "Tally & counts", kn: "ಎಣಿಕೆ" },
  mfg: { icon: "🏭", title: "Manufacturing", kn: "ತಯಾರಿಕೆ" },
  print: { icon: "🖨️", title: "Printing", kn: "ಮುದ್ರಣ" },
  office: { icon: "🗂️", title: "Office & reports", kn: "ಕಚೇರಿ / ವರದಿ" },
};

export const QUICK_LINKS: QuickLink[] = [
  // Daily entries — straight into the form
  { id: "sale", icon: "💰", title: "Sale", kn: "ಮಾರಾಟ", desc: "Add a sale", href: "/register?open=sale", group: "entry" },
  { id: "crush", icon: "🫗", title: "Fresh crush", kn: "ತಾಜಾ ಗಾಣ", desc: "Own seed crushed for a customer", href: "/register?open=crush", group: "entry" },
  { id: "udhaar", icon: "🙌", title: "Udhar received", kn: "ಉದ್ರಿ ಬಂತು", desc: "Old credit collected", href: "/register?open=udhaar", group: "entry" },
  { id: "purchase", icon: "🛒", title: "Purchase", kn: "ಖರೀದಿ", desc: "Seed, oil, tins, labels", href: "/register?open=purchase", group: "entry" },
  { id: "expense", icon: "🧾", title: "Expense", kn: "ಖರ್ಚು", desc: "Diesel, tea, power, repair", href: "/register?open=expense", group: "entry" },
  { id: "payment", icon: "🤝", title: "Payment", kn: "ಪಾವತಿ", desc: "Salary / supplier payment", href: "/register?open=payment", group: "entry" },
  { id: "pigmee", icon: "🏦", title: "Pigmee / bank", kn: "ಪಿಗ್ಮಿ", desc: "Cash to bank, not an expense", href: "/register?open=pigmee", group: "entry" },
  { id: "draw", icon: "🧔", title: "Owner draw", kn: "ಮಾಲೀಕ ತೆಗೆದದ್ದು", desc: "Cash taken by owner", href: "/register?open=draw", group: "entry" },
  { id: "androidapp", icon: "🤖", title: "Android app", kn: "ಆಂಡ್ರಾಯ್ಡ್ ಆಪ್", desc: "Get the phone app; widgets, printers, reminders", href: "/app", group: "office" },
  { id: "icons", icon: "🖼️", title: "Icons", kn: "ಐಕಾನ್", desc: "All icons by group, with names", href: "/icons", group: "office" },
  { id: "quickcard", icon: "📱", title: "Quick card", kn: "ತ್ವರಿತ ಕಾರ್ಡ್", desc: "Swipe cards: entry, today, barrels. Keep open in split screen", href: "/quick", group: "office" },
  { id: "weighfull", icon: "⚖️", title: "Weigh full barrel", kn: "ತುಂಬಿದ ಬ್ಯಾರಲ್ ತೂಕ", desc: "Straight to the full-barrel weight", href: "/barrels?weigh=full", group: "entry" },
  { id: "barrelsimple", icon: "👷", title: "Barrels: simple mode", kn: "ಬ್ಯಾರಲ್ ಸರಳ", desc: "Only weighing, for the manager and workers", href: "/barrels?simple=1", group: "entry" },
  { id: "barrels", icon: "🛢️", title: "Barrel receiving", kn: "ಬ್ಯಾರಲ್ ಸ್ವೀಕಾರ", desc: "Label, weigh full & empty, check the oil", href: "/barrels", group: "entry" },
  { id: "attendance", icon: "🕘", title: "Attendance", kn: "ಹಾಜರಿ", desc: "Present / half / absent, check-in selfie and place", href: "/attendance", group: "entry" },
  { id: "godown", icon: "🏚️", title: "Seed godown", kn: "ಗೋದಾಮು", desc: "Bags in / out by stack, moisture, oldest first", href: "/godown", group: "mfg" },
  { id: "floorplan", icon: "🗺️", title: "Floor plan", kn: "ನಕ್ಷೆ", desc: "Godown, mill and shop layout; stacks and tanks live from the app", href: "/floor-plan", group: "mfg" },
  { id: "packing", icon: "🏷️", title: "Packing material", kn: "ಪ್ಯಾಕಿಂಗ್", desc: "Bottles, caps, labels; packed today; cost per SKU", href: "/packing", group: "mfg" },
  { id: "dip", icon: "📏", title: "Tank dipstick", kn: "ಡಿಪ್", desc: "Dip in cm → kg", href: "/dip", group: "tally" },
  { id: "cyclecount", icon: "🔁", title: "Cycle count", kn: "ಎಣಿಕೆ", desc: "3 things to count today", href: "/count", group: "tally" },
  { id: "maintenance", icon: "🔧", title: "Maintenance & spares", kn: "ನಿರ್ವಹಣೆ", desc: "Jobs due by hours, spare parts", href: "/maintenance", group: "mfg" },
  { id: "settling", icon: "⏳", title: "Settling tanks", kn: "ತಳ ಕೂರುವಿಕೆ", desc: "When a tank is ready to decant", href: "/settling", group: "mfg" },
  { id: "machines", icon: "⚙️", title: "Machines", kn: "ಯಂತ್ರಗಳು", desc: "Hours, power units, breakdowns and service per expeller", href: "/machines", group: "entry" },
  { id: "orders", icon: "🛒", title: "Orders", kn: "ಆರ್ಡರ್", desc: "WhatsApp and phone orders: new, packed, delivered", href: "/orders", group: "entry" },
  { id: "employees", icon: "👷", title: "Employee ledger", kn: "ನೌಕರರ ಖಾತೆ", desc: "Salary, daily wages, advances, payments, balance of each person", href: "/employees", group: "entry", ownerOnly: true },
  { id: "fleet", icon: "🛢️", title: "Our barrels", kn: "ನಮ್ಮ ಬ್ಯಾರಲ್‌ಗಳು", desc: "Our own barrels: tare, weigh, where each one is", href: "/barrels/fleet", group: "entry" },
  { id: "smart", icon: "✨", title: "Smart entry (register)", kn: "ಸ್ಮಾರ್ಟ್ ದಾಖಲೆ", desc: "Say / photo → register form filled", href: "/register?open=smart", group: "entry" },
  { id: "scan", icon: "📸", title: "Scan slip / bill", kn: "ಚೀಟಿ / ಬಿಲ್ ಸ್ಕ್ಯಾನ್", desc: "Weighbridge, weighing slip, bill, receipt", href: "/register?open=scan", group: "entry" },
  { id: "register", icon: "📒", title: "Quick Register", kn: "ಕ್ವಿಕ್ ರಿಜಿಸ್ಟರ್", desc: "Today's full screen", href: "/register", group: "entry" },
  // Job-work
  { id: "milldesk", icon: "⚖️", title: "Mill Desk", kn: "ಮಿಲ್ ಡೆಸ್ಕ್", desc: "Mill 1 scale · job-work tokens · our crushing", href: "/mill", group: "jobwork" },
  { id: "millcounter", icon: "🛢️", title: "Mill Counter Desk", kn: "ಮಿಲ್ ಕೌಂಟರ್", desc: "Barrel lots received: gross, tare, net per barrel", href: "/mill/counter", group: "jobwork" },
  { id: "jwnew", icon: "🌾", title: "New job-work", kn: "ಹೊಸ ಜಾಬ್-ವರ್ಕ್", desc: "Customer seed received", href: "/register?open=jobwork", group: "jobwork" },
  { id: "jwsettle", icon: "💳", title: "Job-work settle", kn: "ಜಾಬ್-ವರ್ಕ್ ಪಾವತಿ", desc: "Open ledger, settle a customer", href: "/register?open=jwsettle", group: "jobwork" },
  { id: "tally-jw", icon: "🧾", title: "Customer seed count", kn: "ಗ್ರಾಹಕರ ಬೀಜ ಎಣಿಕೆ", desc: "Seed in shop vs challans", href: "/tallies?desk=JOBWORK", group: "jobwork" },
  // Tally
  { id: "cash", icon: "💵", title: "Cash tally", kn: "ಕ್ಯಾಶ್ ಎಣಿಕೆ", desc: "Count notes, see the gap", href: "/cash", group: "tally" },
  { id: "stock", icon: "📦", title: "Oil stock tally", kn: "ಸ್ಟಾಕ್ ಎಣಿಕೆ", desc: "10 products, closing stock", href: "/stock", group: "tally" },
  { id: "tallies", icon: "🧮", title: "All tallies", kn: "ಎಲ್ಲಾ ಎಣಿಕೆ", desc: "Six count desks in one", href: "/tallies", group: "tally" },
  { id: "tally-seed", icon: "🌾", title: "Seed stock", kn: "ಬೀಜ ಸ್ಟಾಕ್", desc: "Raw material count", href: "/tallies?desk=SEED", group: "tally" },
  { id: "tally-cake", icon: "🟤", title: "Cake stock", kn: "ಹಿಂಡಿ ಸ್ಟಾಕ್", desc: "Cake & by-products", href: "/tallies?desk=CAKE", group: "tally" },
  { id: "tally-pack", icon: "📦", title: "Packaging stock", kn: "ಪ್ಯಾಕಿಂಗ್ ಸ್ಟಾಕ್", desc: "Tins, bottles, labels", href: "/tallies?desk=PACK", group: "tally" },
  { id: "tally-udhar", icon: "📒", title: "Udhar balances", kn: "ಉದ್ರಿ ಬಾಕಿ", desc: "Customers & suppliers", href: "/tallies?desk=UDHAR", group: "tally" },
  { id: "tally-tank", icon: "🛢️", title: "Tank dip", kn: "ಟ್ಯಾಂಕ್ ಅಳತೆ", desc: "Dip vs book stock", href: "/tallies?desk=TANK", group: "tally" },
  // Manufacturing
  { id: "mfg", icon: "🏭", title: "Manufacturing", kn: "ತಯಾರಿಕೆ", desc: "Barrels, steps, yield", href: "/mfg", group: "mfg" },
  { id: "mfgnew", icon: "➕", title: "New barrel", kn: "ಹೊಸ ಬ್ಯಾರಲ್", desc: "Start a batch", href: "/mfg?new=1", group: "mfg" },
  // Printing
  { id: "print", icon: "🖨️", title: "Print centre", kn: "ಮುದ್ರಣ ಕೇಂದ್ರ", desc: "Your printers and everything to print", href: "/print", group: "print" },
  { id: "designer", icon: "🎨", title: "Label designer", kn: "ಲೇಬಲ್ ವಿನ್ಯಾಸ", desc: "Design barrel labels", href: "/barrels/fleet/designer?kind=label", group: "print" },
  { id: "slipdesigner", icon: "🧾", title: "Receipt designer", kn: "ರಸೀದಿ ವಿನ್ಯಾಸ", desc: "Design weighing slips / receipts", href: "/barrels/fleet/designer?kind=slip", group: "print" },
  { id: "printers", icon: "⚙️", title: "Printer setup", kn: "ಪ್ರಿಂಟರ್ ಸೆಟಪ್", desc: "Connect, save and test printers", href: "/barrels/fleet/printers", group: "print" },
  { id: "barrellabels", icon: "🏷️", title: "Barrel labels", kn: "ಬ್ಯಾರಲ್ ಲೇಬಲ್", desc: "Print our barrels' labels", href: "/barrels/fleet/labels?codes=all", group: "print" },
  { id: "itemlabels", icon: "🏷️", title: "Item labels", kn: "ಐಟಂ ಲೇಬಲ್", desc: "Barcode stickers for items", href: "/labels", group: "print" },
  // Office
  { id: "records", icon: "🗂️", title: "Proofs & scans", kn: "ಪುರಾವೆ ಮತ್ತು ಸ್ಕ್ಯಾನ್", desc: "Signatures, slips, bills; cash paid without proof", href: "/records", group: "office", ownerOnly: true },
  { id: "chat", icon: "💬", title: "Chat bot", kn: "ಚಾಟ್", desc: "Ask, enter, get PDFs — also on Telegram / Discord", href: "/chat", group: "office" },
  { id: "command", icon: "🛰️", title: "Command centre", kn: "ನಿಯಂತ್ರಣ ಕೇಂದ್ರ", desc: "One live screen: cash, profit, udhaar, stock, alerts, staff", href: "/command", group: "office", ownerOnly: true },
  { id: "ask", icon: "💡", title: "Ask your business", kn: "ವ್ಯಾಪಾರ ಕೇಳಿ", desc: "Questions answered from your own records", href: "/ask", group: "office", ownerOnly: true },
  { id: "rules", icon: "⚡", title: "Rules", kn: "ನಿಯಮಗಳು", desc: "If this happens → alert me / make a task", href: "/rules", group: "office", ownerOnly: true },
  { id: "snap", icon: "📸", title: "Photo reading", kn: "ಫೋಟೋ ಓದು", desc: "Count bags, read meter / gauge / scale from a photo", href: "/snap", group: "tally" },
  { id: "insights", icon: "📈", title: "Insights", kn: "ಒಳನೋಟ", desc: "Oil yield, stock run-out, profit per kg, tanks map, udhaar reminders", href: "/insights", group: "office", ownerOnly: true },
  { id: "gst", icon: "🧾", title: "GST Desk", kn: "GST ಡೆಸ್ಕ್", desc: "Tax invoices, credit notes, GSTR-1 / 3B, ITC, CA file", href: "/gst", group: "office", ownerOnly: true },
  { id: "reports", icon: "📊", title: "Reports", kn: "ವರದಿ", desc: "Sales, stock, udhar, cash", href: "/reports", group: "office", ownerOnly: true },
  { id: "settings", icon: "⚙️", title: "Settings", kn: "ಸೆಟ್ಟಿಂಗ್ಸ್", desc: "Items, rates, import / export", href: "/settings", group: "office", ownerOnly: true },
  { id: "desk", icon: "🗂️", title: "Full desk", kn: "ಪೂರ್ಣ ಡೆಸ್ಕ್", desc: "Job-work, closing, manufacturing", href: "/", group: "office" },
];

export const GROUP_ORDER: LinkGroup[] = ["entry", "jobwork", "tally", "mfg", "print", "office"];

/** Sheets Quick Register can open from ?open=<key>. */
export const REGISTER_OPEN_KEYS = ["sale", "crush", "udhaar", "purchase", "expense", "payment", "pigmee", "draw", "jobwork", "jwsettle", "cash", "stock", "calc", "scan", "smart"] as const;
export type RegisterOpenKey = (typeof REGISTER_OPEN_KEYS)[number];

/** Which links to show this person. */
export function visibleLinks(isOwner: boolean, features?: FeatureState | null): QuickLink[] {
  return QUICK_LINKS.filter((l) => (isOwner || !l.ownerOnly) && linkOn(features, l.id) && pathOn(features, l.href));
}
