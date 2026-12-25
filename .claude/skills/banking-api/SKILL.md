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

## Deletes
Before deleting a parent, count its children and refuse with a coded message that names them and the order to remove them. Prefer deactivate with a reason; hard deletes leave GL rollups stale.

## Build and run
- `cmd /c "cd /d C:\Users\Pc\Desktop\Banking-App\app-dev\api && npm run build"`; the API runs from `dist`, so restart after every build.
- Start from `C:\` (capital drive letter) with `node dist/main`; stop only the process you started.
- Background jobs use the separate background pool; never hold a request transaction and a system-scope lock on the same row.
