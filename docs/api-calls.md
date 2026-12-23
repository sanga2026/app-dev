# Call the server only when the user may use the answer

**Rule (applies to every screen, at every level):** the portal asks the API
for data only when the signed-in person's role allows it. A call the server
would refuse (`403`), or whose answer the screen would hide, is never made.
This saves server and database load, and keeps refused calls out of the logs.

The server still checks every call. This rule is about not asking, not about
security.

## How to follow it

1. **Check before calling.** Before an `http.get` in a component or
   service, check the same permission the API route needs:

   ```ts
   if (this.auth.hasPermission('investments', 'read')) this.loadInvestments();
   ```

   The resource and action must match the route's `@RequirePermissions(...)`
   on the API.
2. **Check the level, not only the permission.** Some routes are only for one
   level (platform, bank or branch). Look at the profile first:
   `isPlatformTier` (no `bankId`), bank (`bankId`, no `branchId`), branch
   (`branchId`). Example: System Jobs loads the branch's own schedules for a
   branch user, nothing for head office, and the reminder jobs only for the
   platform.
3. **Hidden means not loaded.** A card, tab or panel the user can't see must
   not fetch its data. Put `*ngIf` on the child component (so it is never
   created) rather than hiding it with CSS.
4. **Switched-off features.** If `auth.isFeatureExcluded(key)` is true for a
   feature, don't call its routes (the page shows the "switched off" notice
   instead).
5. **Menus and routes.** Every sidebar item has a `resource`; every route
   has `permissionGuard` with the same resource. A page the user can't open
   never loads (see `feedback_nav_item_vs_route_guard` in memory).
6. **Lookups.** Dropdown lists (branches, products, staff) load when the
   dropdown is first opened or the form needs them, not on page load for
   every user.
7. **Live updates.** A socket event only triggers a reload for data the
   screen is showing and the user may read.

## Checklist for a new or changed screen

- [ ] Every `http.*` call is behind the right `hasPermission` / level check.
- [ ] Nothing hidden by `*ngIf` or by role makes a call.
- [ ] Browser network tab, signed in as the lowest role that opens the
      page: no `403` responses.
- [ ] The same check as a bank admin and as a branch manager (their menus
      differ since 2026-12-23, see `docs/bank-and-branch.md`).

## Where it is applied

- **System Jobs:** loads only the jobs for the viewer's level; Run Now,
  Schedule, Pause and Cancel show only with `system-jobs:update`.
- **Bank dashboard:** the period charts were removed for head office. The
  one dashboard call still returns their figures with "where the bank stands
  today"; splitting that call is a follow-up.
- **Dashboard tiles:** each tile only shows when the user may read that list.
- **Branch plans card:** only for head office with `banks:read`.

**Not yet done:** a full sweep of every page against this checklist. Pages
are brought in line as they are changed; any `403` seen in the browser
network tab for a normal user is a bug to fix.
