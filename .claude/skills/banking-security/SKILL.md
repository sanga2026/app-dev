---
name: banking-security
description: Banking OS security and permission model and the checklist for any new route, table, role or screen - permission matrix, platform/bank/branch scope, row-level security, support access, sessions and trusted devices, audit. Use when touching auth, permissions, customer data or anything an attacker could call.
---

# Banking OS security and permissions

Full notes: `docs/security.md`, `docs/platform-roles.md`, `docs/support-access.md`.

## Layers (all must hold; the UI is never the only guard)
1. **Sign-in**: password, one active session per user, new device needs approval (trusted devices), sessions end only on sign-out or revoke from Profile → Active sessions. Rate limits per person, not per IP.
2. **Permission**: every route has `@RequirePermissions('<resource>', '<action>')` (or a documented in-handler check). Self-service routes need `@SkipPermissionCheck()`.
3. **Scope** in the service: platform / bank / branch (`TenantScope`). Branch users only touch their branch.
4. **Row-level security** in Postgres for every bank table. The platform never reads customer data except with an approved support grant (`X-Support-Grant`, read-only, logged).
5. **Audit**: changes keep who/when/what (change history, system logs, insert-only logs for money and access).

## Permission matrix (same change, never later)
- A new `resource:action` must appear in `portal/src/app/shared/models/role.model.ts` → `PERMISSION_RESOURCES`; a sidebar item also in `NAVIGATION_RESOURCES`. Gate the nav item **and** the route.
- Verify by grep-diff, not by eye: list every `@RequirePermissions` pair in `api/src`, list the matrix pairs, `comm -23` must be empty.
- Reusing an existing pair (e.g. `investments:update`) needs no new entry.
- Approver flags (loan, KYC, adjustments, pigmy collector) live on the user and show on user create/edit and Profile.

## Permissions, never role names
- **No code may decide access by role name or roleType** (`BRANCH_MANAGER`, `BANK_ADMIN`…). Decide by a permission (`hasPermission(resource, action)` / `@RequirePermissions`) plus scope. Banks build custom roles, and those must work the same. Role names may only be used for display labels and for picking a default data scope.
- Home page money figures and charts need `dashboard:finance`; follow-ups need `dashboard:followUps`. Billing is `billing:read|pay|changePlan` (platform users: `platform-billing` via `@PlatformMoney`).
- **Who may change a user** = `UserReach` (`api/src/common/utils/user-reach.util.ts`, portal mirror `shared/utils/can-manage-user.util.ts`):
  - Reach: platform reaches everyone, head office its own bank, branch users their own branch.
  - Level: senior manages junior, never the reverse.
  - Peers: the editor's permissions must cover the target's (`grantAny` skips this).
  - Platform roles are given only by platform users (`canAssignRole`).
- **Copying a role** keeps only the permissions the copier holds and returns `leftOut`. The grant check ignores `navigation`, `navigationOrder` and `hierarchy`.
- Platform-only switches carry `platformOnly: true` in the matrix and are hidden from bank roles. The API also refuses them for any user with a `bankId` (example: `gl-catalogue` writes → `GL_CATALOGUE.PLATFORM_ONLY`).
- Giving a role (`UserReach.assertCanAssign`) and managing a user (`assertCanManage`): a branch-level requester (L3/L4) must **cover** the target role's permissions at any level, not only at the same level. Without this a branch manager could create a Bank Admin-role user at staff level (found and closed 2026-12-25). Codes `USERS.ROLE_WIDER_THAN_YOURS` / `USERS.TARGET_WIDER_THAN_YOURS`.
- Duty ticks are eligibility only and must be backed by the role: `UserReach.assertDutiesFit` (`USER_DUTIES` list: loan → `loans.approve`, KYC → `customers.approve`, voucher/adjustment → `general-ledger.approveVoucher/approveAdjustment`, Pigmy → `accounting.create`). On update only newly switched-on ticks (or a role change) are checked, so an old mismatch can still be switched off.

## Platform roles
Owner / Billing / Support. Money screens are walled with `@PlatformMoney`; Support sees operations but not revenue or profit; platform users reach bank users only through chat.

## Seeing past row-level security (yes/no only)
A bank user cannot see other banks' rows, so a uniqueness check (an email used in another bank) silently passes and only the insert fails. Add a `SECURITY DEFINER` SQL function that returns a count or a boolean only (e.g. `email_in_use(text)`, `place_in_use_counts`), `REVOKE ... FROM PUBLIC`, grant to `banking_os_app`. Never return names or ids from such a function.

## Platform views of bank data
The guard blocks platform users from bank resources (`branches`, `roles`, `number-ranges`...) without a support grant. A platform overview that must work without a grant (e.g. `GET /banks/:bankId/branches/directory`) gets its own route under `banks:read`, a platform-only check in the controller, and returns only non-sensitive columns: no codes, contacts, customers or money. Test that the full route is still refused.

## Checklist for a new feature
- [ ] Permission on every route, matrix entry, nav + route guard.
- [ ] Service checks bank and branch scope; ids from the body are verified to belong to the caller's bank/branch (e.g. an agent must be an active user of the same branch).
- [ ] New table: `bankId`/`branchId`, RLS policy, indexes.
- [ ] DTO whitelists fields and bounds lengths and numbers.
- [ ] Buttons the user may not use are hidden, and the API refuses them anyway.
- [ ] No role-name checks: grep the change for `roleType ===`, `'BRANCH_MANAGER'`, `'BANK_ADMIN'` used as gates.
- [ ] No secrets in code, logs or commits (`api/.env`, keys in `Banking-App/release-keys`, never `wallet.txt`).
- [ ] Uploads are type/size checked and served through `/documents` (private).
- [ ] Probe it: call the route as a user of another branch, another bank, a platform user and a user without the permission; each must be refused.
- **Roles are head office's.** Branch users never create, copy, change or delete a role (`assertHeadOffice`, by where the person works, not by role name). Head office may grant any permission of the standard bank roles (`bankGrantable`), but never platform-only switches. A new permission meant for banks must appear in at least one standard bank role, or head office cannot give it.
