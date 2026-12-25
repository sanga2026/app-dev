---
name: banking-api
description: Conventions for the Banking OS NestJS API (api/) - modules, DTO hardening, coded messages in three languages, tenant scope and row-level security, migrations and seeds, ledger posting, build and restart. Use when adding or changing any endpoint, table, message, seed or money movement.
---

# Banking OS API

## Shape of a module
`api/src/modules/<area>/`: `entities/*.entity.ts`, `dto/*.dto.ts`, `<area>.service.ts`, `<area>.controller.ts`, `<area>.module.ts`. Keep business rules in the service; the controller only maps routes.

## Tables and migrations
- A new column or table = a migration in `api/src/database/migrations/<timestamp>-<Name>.ts` (next number, `IF NOT EXISTS`). Run with `npm run migration:run`.
- New bank data tables get row-level security like the others (policies use `(SELECT app_tier())`). Tenant tables carry `bankId` and, when branch-owned, `branchId`.
- Enum columns compare as `::text` in raw SQL. Check real column names in `information_schema` before raw SQL (some tables use snake_case).
- Never change an enum column to varchar through `synchronize`; snapshot first or use raw `ALTER`.
- **Data backfills belong in seeds, not migrations** (a migration `UPDATE` under FORCE RLS changes nothing).
- **Seeds must never bring back master data an admin removed or renamed.** Starter lists (countries, states, products…) are inserted only when their table is empty, not "insert each one that is missing": that re-added 16 countries and a second Karnataka on every `npm run seed` (2026-12-25).
- Match on what the record really holds: compare phone numbers on the last 10 digits (older rows have no +91), IDs and PAN with spaces removed and in capitals, and include soft-deleted rows when a unique key covers them.
- Name every PDF after what is inside: `pdfFileName(what, account/customer number or branch code, dateSpan(from, to))` from `document-templates/table-pdf.ts` (e.g. `trial-balance-BR003-2026-04-01-to-2026-12-25.pdf`, `balance-confirmation-SB001011-as-on-2026-12-25.pdf`). Send it in `Content-Disposition`; CORS exposes that header so the web app keeps the name.
- Keep a list's filters in one private helper (e.g. `applyTxnFilters`) shared by the list, its PDF export and its totals route, so cards, list and PDF can never disagree. A window's check route repeats the create rules without writing, and create keeps its own checks (it runs them again).

## DTOs
- `class-validator` on every field: `@IsIn` for codes, `@MaxLength` ≤ column length, `@Max` on numbers, money as numbers with 2 decimals.
- The global pipe uses `forbidNonWhitelisted`: an unknown field fails the request. Check `OmitType(Create…Dto)` updates and the portal's `getRawValue()` payloads.

## Errors and messages
- Throw `Coded*Exception('<AREA>.<CODE>', 'English fallback', {params})` from `common/utils/coded-exception.util.ts`.
- Add every code to the latest system-messages seed (e.g. `59-system-messages-batch36.seed.ts`) with `T(en, kn, hi)`. Server placeholders use `{name}`; portal i18n uses `{{name}}`. Then `npm run seed`.
- Messages name the cause and the next step ("Used by 2 accounts. Close them first.").

## Scope
- `TenantScope.assertBankAccess`, `resolveBranchScope`, `assertBranchAccess` (`common/utils/tenant-scope.util.ts`). A branch user is always pinned to their own branch; a body field cannot move them.
- Branch-owned writes: refuse head-office and platform users with a coded `*.BRANCH_ONLY` message when the feature is branch-run (see investments).
- Platform usage counts are blind under RLS; use the helper functions (`place_in_use_counts`, `custom_field_in_use_count`).

## Money and the ledger
- Post through `JournalService.post` inside the same transaction as the business change. Lines resolve by `glAccountId` or `systemKey`; **an unknown key goes to Suspense**, so make sure the head exists (existing banks don't get new catalogue heads automatically — create on first use under an advisory lock).
- Entries must balance and must move something (`LEDGER.ENTRY_MOVES_NOTHING`). Reverse with a reversing entry; never delete posted entries.
- Cash checks use what the branch really holds, counting money already promised (e.g. loans paid into savings and not yet withdrawn). Loans run `assertBranchCanFund` at apply, approve and pay out.
- Customer money not paid at the counter (UPI/NEFT/IMPS/RTGS/online/mobile) posts to `BANK_BALANCE`, counter cash to `CASH_IN_HAND`: use `fundingHeadForChannel(channel)`.
- Numbering: `MAX(suffix)+1` under an advisory lock, never `COUNT`. A missing number range falls back, never blocks.
- Work dates come from `BusinessClock` (back-dated working date), not `new Date()`.

## Billing
- Plans are per branch. A plan change is `when: 'RENEWAL'` (default; stored in `pendingTerms`/`pendingFrom` and applied by `applyBranchPendingIfDue` before the next bill) or `'NOW'`. The cycle moves forward only when a bill is fully paid.
- Anything a branch owes (bills **and** an unpaid onboarding deposit on a running branch) must have a pay-by date, reminders, the grace-day stop and a restart on payment. Never show *Paid up* while something is owed. Before restarting a stopped branch, check that nothing else is still overdue (`branchDepositOverdue`, `outstandingOverdue`). New in-app alerts go in `inapp-catalog.ts` and need `npm run seed` before they render.

## Deletes
Before deleting a parent, count its children and refuse with a coded message that names them and the order to remove them. Prefer deactivate with a reason; hard deletes leave GL rollups stale.

## Build and run
- `cmd /c "cd /d C:\Users\Pc\Desktop\Banking-App\app-dev\api && npm run build"`; the API runs from `dist`, so restart after every build.
- Start from `C:\` (capital drive letter) with `node dist/main`; stop only the process you started.
- Background jobs use the separate background pool; never hold a request transaction and a system-scope lock on the same row.
