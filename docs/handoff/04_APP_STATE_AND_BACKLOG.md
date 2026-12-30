# 04 — App state and backlog, 30 December 2026

The older route map and PR history below are a November snapshot. Check main for later changes.

## Engineering 34.1–34.10

- Open Reports → Owner operations → System checks. Review one IST date, compare invoice and purchase totals, stock adjustments and the daily credit rollup. Review returns and staff activity with the team report. The checks run when requested. Load samples and errors reflect reporting devices only.
- Sync every counter first. Resolve pending approvals and discrepancies, approve the night close, then lock the day separately. No day is locked automatically. Dated rows protected by the database are listed in prisma/upgrades/001_integrity.sql. To correct records, reopen with a reason, sync waiting devices, verify, approve again and lock. An offline counter cannot see a new lock until reconnecting.
- Access controls apply to staff. Approval applies to new sign-ins, with older untracked sessions denied when enabled. Review existing tracked sessions individually. Device labels are self-reported. Idle logout is a browser control. Both options default off. Writes check current access, reads can take 15 seconds to reflect changes. Keep a working owner login.
- Before updating, sync existing queues. Review old unassigned queues on the original device in System checks. Verify entries against the register before re-entering any missing ones. Never clear local storage while items are waiting. Same-tab document retries use a stable request reference until confirmed. Review the register before retrying from another tab or device.
- Production builds apply additive schema sync and then numbered SQL. For a disposable database run node scripts/upgrade.js after schema sync. CI repeats it and exercises real PostgreSQL transactions and restore. For rollback pause writes and preserve device queues, reopen any locked days needing edits with a recorded reason, then promote the previous working deployment. Keep additive tables, triggers and receipts. Older builds lack staff session controls and queue isolation. Restrict access during rollback and reconcile retries before resuming. Never reset production or restore over live data. Follow scripts/recovery/README.md for isolated drills and host alerts.
- Check scale reconnect, manual stable reading, printer interruption and any Android WebView changes on the real devices before relying on them. A failed print requires physical confirmation before reprinting.

## December release notes
- Phases 30–34 · Today shortcuts and 14-night review, exact-paise statement suggestions, device diagnostics, verified offline writes and encrypted restore rehearsal. Check opening differences before stock adjustments. Run the real backup host and hardware checklist separately. See scripts/recovery/README.md.
- Owner operations → Today shows cash and stock differences, payment checks and closing changes. Review movements when saved gaps disagree. Pending split sales are excluded from opening credit. Compare receipts to bank records before approval.
- Phases 23–25 and 27–28 · Reports → Owner operations. Purchasing uses current counts and reported sales. Supplier history includes tax. Review unlinked credit before follow-up. Compare complete batches only. Private reminders follow Daily Manager settings. Views refresh independently and retry on reconnect.
- Phase 26 · Floor plan → Count stock → Reconcile and approve. Verify moved bags before selecting corrections. Refresh clears selections. Tanks are reference only. A changed count or linked stack balance requires another review.
- Phase 22 · Reports → Daily profitability (/reports/profit). Owner-only operating estimate. Match exact SKU and unit or use a temporary rate. Include separate invoice and expense books only after checking for overlap.

- Phase 21 · Reports → Employee accountability (/reports/team). Review recorded names, bill changes, rate reductions and shop gaps, with the live register approval queue listed separately. Verify shared names and receipts before attributing activity.

- #202 includes offline counter recovery, payment recovery, shared bulk actions and mixed cash/UPI confirmation. #198–200 were closed as superseded.
- #204–210 added mobile owner command, closing snapshots, inventory ledger, owner briefing, loss flags, backup tools, floor plans and stock counts.
- Stock approvals now run in a serializable transaction. Approved counts cannot be edited or deleted through the records API. On a conflict, reload before reviewing the counts again.
- After offline sync, check the bill number and GST number in Bill sync. If flagged, check GST Desk before issuing anything. Never repeat a sale to recover an invoice.
- Backup monitoring requires a trusted host and a restore drill. See scripts/recovery/README.md. Hardware and Kannada checks remain open. Phase 9 remains deferred. Phases 13–16 need scope confirmation.

## Feature map by route
| Area | Route | Notes |
|---|---|---|
| Weigh & Bill counter | `/register/counter` | Retail loose-oil counter: scale, items, bill, print, hold, pay-at-queue, keep-oil. Components `components/counter/*` (`CounterApp`, `ReceivePayment`, …), CSS `ctr-*`, `rp-*` |
| Cashier desk | `/register/cashier` | Second person takes money for bills printed at the counter. `components/counter/CashierDesk.tsx`, `cashier.css` (`cd-*`). Queue, bill cards, Receive/Return card, bulk select-many, Hold, Keep oil, guide + flashing next-step |
| Bills (Weigh & Bill) | counter → Bills tab | Multi-select, search, Reports tab, cancel/edit rules (staff same-day only) |
| Mill Desk | `/mill` (built page `public/mill/desk.html`, source `tools/mill-desk/`) | Job-work weighing, customer no., advances, settle, receipts/stickers, own-crush runs, khali stack, Kannada, worker mode. Demo `?demo=1` |
| Mill Counter Desk | `/mill/counter` | Counter-side view of mill jobs/money |
| Quick Register | `/register` (`components/register/QuickRegister.tsx` — large) | Sales, purchases, expenses, job-work, stock movements |
| Job-Work Desk (older) | `/job-work` | Keeps its own money rule |
| Manufacturing / barrels / barrel fleet | `/manufacturing`, `/barrels`, `/barrel-fleet` | Batches, blind receiving, BRL-01…20 |
| GST Desk | `/gst` (owner) | GST invoice numbers (SC counter, MT desk, DC day-end, CN, DN), cancel-not-delete, GSTR-1 tables + draft JSON, GSTR-3B working, purchase ITC, GSTR-2B match, CA hand-over Excel, month lock. See `docs/GST-DESK.md` |
| Daily closing | `/daily-closing` | Cash + stock counts, ₹300 gap flag |
| Reports / audit / access | `/reports`, `/audit`, `/access` | Roles OWNER/STAFF, per-page/function permission profiles (`lib/access.ts`) |
| Bot / Telegram / Discord / WhatsApp | `/api/bot/*` | Chat bot with cron summaries |
| Android | `mobile/` | Capacitor wrapper, native Bluetooth scale/printer, UPI notification reader, home-screen widgets |

## November history through #171
#147 mill labels QR · #148 robust self-reconnecting Bluetooth scale/printer · #149–#153 printers (MPT-III receipt, label printer, USB, never hold a shared receipt printer) · #154 type weight by hand when scale offline · #155–#161 Mill Desk updates (optional token print, advance edit/return, customer-khali pays back advance, customer name on Waiting list, New job from Worker mode, customer no. > 9) · #158 Weigh & Bill pay dialog (dark theme, number pad, smart cash suggestions) · #162–#165 Weigh & Bill bills multi-select, hold money, compact slip, printer pill, Reports tab · #166 Cashier desk findable + own tile/icon · #167 Cashier guide/select-many/one-screen money card/live widget · #168 one-view Receive|Return card, dialogs above top bar, landscape layout · #169 oil kept in shop + compact cashier · **#170 Cashier Hold button** · **#171 Android widget taps reliably open their screen**.

## How the main pieces work (for safe edits)
- **Receive-payment hold:** `ReceivePayment` (components/counter) takes optional `draft` and `onHold`; the Hold button renders only when `onHold` is passed. Drafts persist in localStorage key `counterRecvHold` as `RecvDraft` per bill key. `CounterApp` is the reference implementation; `CashierDesk` mirrors it (state `holds`, `putHold(key, draft|null)`, clears on successful settle). Held bills show a ⏸ marker.
- **Bill tracking:** `lib/counterTrack.ts` + `app/api/register/bill-track/route.ts`; actions `handover`, `upiOk`, `cashOk`, `paidLater`, `settle`, `details`, `keep`. Keep-oil uses `keepOil`, `keptList`, Kept tab in the Cashier desk.
- **Cashier summary for widget:** `lib/cashierSummary.ts` → `/api/device/summary` `cashier` block → live widget `cashierlive`.
- **Widgets:** tile widgets `milldesk`, `millcounter`, `weighbill`, `cashier` share `widget_tile.xml` and `Widgets.tile()`; request codes 701–705; kinds list in `lib/widgetKinds.ts`. Taps → `WidgetData.open` → `MainActivity.openFromIntent` (PR #171 adds two delayed retries so the tapped page wins over `/go`).
- **Scale pipeline:** native `BtLinks` reads the iScale over Bluetooth SPP → web page via Capacitor plugin → `ScaleTick`. Browser typing never creates stock weights (typed needs reason, flagged).
- **Printing:** `lib/print*` + native plugins; label printer Helett Neo H30C; receipt MPT-III/POSIFLOW 80 mm. See `docs/PRINTING.md`.

## Not verified on real devices (say so every time)
Nothing in the last ~40 PRs has been confirmed on the real tablet / phones / printers / scale by the owner. In particular:
- **Widgets for Weigh & Bill and Mill Desk** — the owner reported "not working". Diagnosis: tile widgets are structurally fine; likely a cold-start race with the `/go` start page. PR #171 ships a retry fix. **Needs a new APK installed.** If still broken, ask: blank widget / wrong page / nothing happens? Then re-check `AndroidManifest.xml` receivers, `widget_*_info.xml`, `Widgets.KINDS` order and whether the app was force-stopped/battery-restricted.
- Cashier Hold + Keep-oil flows (UI is merged and unit-tested at the lib level only).

## Backlog / open items (priority order is the owner's call)
1. **Install the new APK** (release `android-latest`) and re-test home-screen widgets: `milldesk`, `millcounter`, `weighbill`, `cashier`, `cashierlive`.
2. Keep-oil in **bulk select-many** (currently one bill at a time).
3. A **"kept" filter** on the Weigh & Bill Bills page.
4. **Kannada strings are drafts** — Nilkant must check them (counter + Mill Desk).
5. Test on real hardware: tablet + counter scale + printers + mill scale.
6. **GST/challan question for job-work (5% vs none)** — waiting on the accountant; do not add GST fields to the job-work receipt until answered.
7. **Vyapar handover** — replaced by the GST Desk hand-over workbook (`/gst`). Run both side by side for 1–2 months before stopping Vyapar; CA questions in `docs/GST-DESK.md`.
8. Move from `prisma db push` to proper **migrations** (needs a baseline; do carefully, never `migrate dev` on prod).
9. Bluetooth guide corrected for iScale S-18. Verify pairing on the shop device.
10. Verify return credit-note printing and manual UPI confirmation on the tablet. Server discount enforcement exists. Manual confirmation does not verify a bank transfer.
11. Mill Desk open questions listed in the Claude Project doc `mill-desk-plan.md` (not exported here — ask to export).
12. Project/handoff docs need updating after each feature: Cashier desk, Hold and Keep-oil are **not yet** written to the Claude Project docs.
13. Ekatva blend (Sunflower + Rice Bran 50:50) and Karadi pack: label/launch work, not in the app yet.

## Other source docs (only in the Claude Project, not in the repo)
34 docs under `claude/*.md` in the Claude Project "Business second Brain": SOPs (job-work, self-crushing, retail counter, closing, barrels, smart entry, Ekatva line, chat bot), plans (mill-desk, weigh-bill counter, ERP architecture, dashboard app), build/audit notes (`build-status-2026-11`, `app-audit-2026-11`, `app-fix-specs-2026-11`), money rules, Android widget notes. This pack distils them. The Drive "Second Brain" folder (`My_Oil_Business_Second_Brain`: Vyapar exports, job-work sheets, scripts `oil_yield_tracker.py`, `job_work_reconciler.py` with 2% mass-balance / 5% GST invoice logic) is a separate system of record for accounting reconciliation.

## Engineering 34.11–34.24

- Counter bills use an operator-specific IndexedDB recovery journal in addition to the normal queue. Keep the signed-in page open offline. If a copy survives without its queue entry, recover it in Bill sync, check the reference against actual bills and retry only if missing. A local reference is never a final bill number. Other desks still need connectivity for actions without outboxes.
- Visible counters check committed register revisions every ten seconds. Release controls in System checks → Access switch refresh, diagnostics and the owner command page. Use the approved Android release build number for update prompts after confirming its signature. Only install a verified compatible release and test scale reconnect after switching apps. Keep app data intact.
- The Android connected-device foreground service supports the running scale supervisor. The printer and scale simulators run with npm test. CI stages the compiled app on loopback with sample PostgreSQL, checks counter billing and settlement retries, exercises phone layouts and logs an EXPLAIN ANALYZE plan. No permanent staging account is provisioned.
- AuditLog now rejects updates, deletes and truncation under normal application access. Privileged DB administrators can still change triggers. Back up independently and use scripts/recovery/README.md for the weekly restore timer. Roll back the app without removing the database protections.
- Optional LAN safety copy requires a trusted shop network, a private encrypted disk and mutual TLS. Run scripts/counter-vault.cjs on Node 22 with VAULT_BIND (private IP), VAULT_ORIGIN (exact HTTPS app origin), VAULT_DIR (private absolute directory), VAULT_KEY, VAULT_CERT and VAULT_CA (file paths for server identity and trusted client authority). Restrict the host firewall to enrolled devices. Build with NEXT_PUBLIC_COUNTER_VAULT set to the trusted https endpoint on port 8443 at /pending. Test certificate selection on each device. Default off. Only queued counter sales are copied, never acknowledged as posted. Reconcile vault files by original clientId before manual recovery and securely remove reconciled copies under the shop retention policy.

## Phases 35–42 · Owner command

Reports → Owner operations → Owner command. The business date is IST. The page refreshes every minute while visible. Release controls under System checks → Access can turn the new view off.

- 35 · Review unlinked tank drops, equal-weight candidates, changes, discounts and repeated returns. Unsettled job-work with oil already collected requires immediate document review. No inference of misconduct.
- 36 · Compare physical stock with net register kg sales and tally movements. Counted additions take precedence over register purchases. Reconcile unlinked items, separate invoice books, purchases and timing differences before corrections. Only an entered opening or the previous day's count qualifies.
- 37 · Review attendance, cash counts and handovers separately from named bill activity. Set trading hours in the view to highlight sales outside them.
- 38 · Completed batches are grouped by start date. Match machine logs before entering electricity and labour assumptions. Job-work intake, daily output and settlement have different dates.
- 39 · Use today's recorded stock, sales observations and incoming kg for planning. Supplier rates are historical. Enter extra freight for each supplier to compare delivered cost on the same quantity.
- 40 · Estimated operating contribution uses the existing profit engine. Include separate books only after checking overlap. Missing costs suppress the net estimate.
- 41–42 · Verify account identity before collections. Save private owner tasks with a due date. Close completed tasks from the Tasks tab. Review the oldest 100 open command tasks first. Scenario inputs are temporary. No customer messages or automatic financial changes.
- Build 61 used a test key. Keep update reminders at zero until a compatible release-signed build has been verified. Never uninstall the shop app to work around a signature mismatch.
