---
name: banking-ui
description: How screens are built in the Banking OS Angular portal (portal/) and the Pigmy Flutter app (mobile/pigmy_app/) - shared UI kit (modal shell, buttons, search-select, record count, infinite scroll), page layout, filters, money review step, i18n in three languages, permissions in the UI, PDF preview. Use for any page, modal, card or app screen.
---

# Banking OS UI

## Portal basics
- One component = dedicated `.ts` + `.html` (never inline templates). OnPush: after async work call `cdr.detectChanges()` (socket callbacks too).
- No `translate.instant()` in field initializers. Only `npx ng build` catches template errors; run it.
- Tailwind classes must be written in full (no string-built class names).
- Full-height pages: `h-full` + `min-h-0` chain, one scrollbar.

## Shared kit (`portal/src/app/shared/components/ui/`)
| Need | Use |
|---|---|
| Any modal | `app-modal-shell` (sizes sm, md, md-wide, lg, xl, 2xl; header icon, title, subtitle; footer slot). Content must sit in the projected slot. |
| Buttons | `app-button` (primary, secondary, success, danger, ghost; icon; size) |
| Pick lists | `app-search-select`: clear icon, shows the top 10, server search when typed, `autoPickSingle` picks a lone value |
| List counter | `app-record-count` ("7 of 20 records") |
| Paging | `appInfiniteScroll`, 10–20 rows a page, newest first; for short money lists (bills, payments) `app-pager` with page numbers and "Showing a–b of N" |
| Branch money | `app-branch-funds-panel` (cash, bank account, free to lend, left after) wherever a loan is applied for, approved or paid out |
| Empty / loading | `app-empty-state`, `app-loading-skeleton` (shimmer) |
| PDFs | `pdf-preview` — every download opens in the preview first. **Download** and **Print** sit in the window's top bar (no button row under the PDF); the browser viewer keeps its own bar (zoom, pages, search). Our **Download** saves under the server's file name (the viewer's own save icon uses a random name). The title comes from the file name |
| Money totals | Indian grouping (`number:'1.2-2':'en-IN'`), ₹ |

## Page pattern
1. Header: title, one-line subtitle, main action on the right.
2. Cards with the key figures (animated, clickable to a filtered list).
3. Filter row: status chips, search-selects, search box flush right. **Every filter defaults to All.** Filters mirror the URL when the page is linked from a card.
4. Table with sticky header, record count, infinite scroll; row opens a detail modal or page.
5. Detail: facts grid, action buttons, history (ledger entries, change history).

## Onboarding windows (bank, branch, anything with unique answers)
- Each step's **Next** posts that step's answers to an `onboard-check` route (e.g. `POST /banks/onboard-check`, `POST /banks/:bankId/branches/onboard-check`); show the button's spinner while it runs.
- A conflict marks the field with `setErrors({ taken: message })` and `markAsTouched()`; `errorMsg()` returns `errors.taken` first. Typing re-runs the validators, which clears the mark. Stay on the step and scroll to it.
- If the check call itself fails, go on: the final Create runs the same checks and refuses with `field` in the error reply; jump back to that field's step and mark it.
- Warnings (allowed but unusual, e.g. a shared head-office email) are an info toast, never a block. A warning tied to one box (e.g. a phone other customers share) is an amber note under the box: show it once and stay on the step, and let **Next** again with the same value go on (the check route returns `notes` next to `conflicts`).
- A repeat at another branch names the branch only, never that branch's record number (CIF); at this branch, name the record so the clerk can open it.
- One shared count-cards component per list type (e.g. `app-customer-count-cards`) emits the filter set a card stands for; the page owns the filters and the fetch, and keeps them in the address.
- Money lists get a totals row the same way (`app-transaction-summary-cards`): totals follow the period and filters but not the card itself, a figure that isn't a filter (Net) is a plain card, and reversal pairs are left out of deposit/withdrawal totals. A window without steps (Open Account) runs its check route as each key box is picked and shows red messages under that box (amber for notes), keeping Save off while one shows; if the check can't be made, show nothing and let Save decide.
- Count cards above lists come from a small `counts` route (one SQL with `COUNT(*) FILTER`), not from the page of rows. Show them only to users who can see the whole set (head office), and refresh them after create/status changes.
- Use one word per state everywhere: cards, filter options and badges read from the same keys (e.g. `BRANCH_DETAIL.HEADER.STATE_*`).

## Money and risky actions
- Two steps: form → **Check the entry** (Dr/Cr table, totals, what changes) → **Confirm and post**. Deletes and reversals use a confirm modal that names the record.
- Warn before it fails (e.g. "Not enough cash: ₹1,510 available"), and turn the button off while it would fail. A one-click money decision (Approve) still gets an `app-confirm-modal` that names the record and amount.
- Status bars: steps with the date each happened (from the API, e.g. `stepDates`), the line filling to the current step (start at 0 width and set the real width after the first draw so it animates), the current step pulsing.

## Permissions in the UI
- Hide buttons the user may not use (`*appHasPermission` or a `canX` getter that also checks scope, e.g. head office is read-only for branch-run features). Don't call APIs the user can't use.
- Gate by permission, never by role name. Dashboard cards and charts each check their own permission (`dashboard.finance`, `dashboard.followUps`, `customers`, `loans`…) and their data is only fetched when allowed.
- Sidebar items: `resource` is the menu key; set `dataResource` when the page reads another resource (Branch Profile → `branches`, Billing → `billing`). The item shows only if the menu key is on **and** the user can read `dataResource`; routes use `permissionGuard` with the same resource.
- Permission counts (role cards, role summary, editor) all come from `permissionTally(perms, scope)` in `role.model.ts`, so they always agree.
- Picking a role for a user: `app-role-picker` (a search box like every other; its list shows the first 10 roles, filters as you type, floats on `<body>` so windows never stretch; each row has level, count, Standard/Custom; roles the viewer can't give are locked with the reason from `roleChoice()` in `can-manage-user.util.ts`). Duty ticks: `app-user-duties` with the role's permissions (`user-duties.util.ts`); never hand-build these again.
- Standard items: no Edit/Delete, only **Copy**; badge **Standard** or **Custom**.
- Reusing a branch page inside head office's branch view: give it `@Input() lockedBranchId` (and `lockedBankId`), make a `readOnly` getter, and gate every action through one `canDo(action)` = `!readOnly && hasPermission(...)` instead of `*appHasPermission` in the template.
- Filters default to All, except where the user's own scope is the obvious start (Manage Users starts on the user's own branch, with *All* still one click away).

## Texts
- Portal: `portal/public/assets/i18n/{en,kn,hi}.json`, edited only by a node script (`JSON.stringify(j, null, 2) + '\n'`, write `.tmp` then rename). Check every key used exists in all three.
- Same words as elsewhere: Customers, Deposit/Withdrawal, Offers, Standard/Custom.
- Angular custom elements are inline: add `class="block"` so `space-y-*` spacing applies to them.
- When editing templates from Python, never write `\"` inside a raw string; it lands in the HTML as a backslash and breaks the build. Run `npx ng build` after template edits (tsc does not see template errors).

## Pigmy app (Flutter, blue/white)
Follow the Hogona rider app's rules in blue: `HogonaText`-style type scale, rounded search, bottom sheets, ButtonPair, animated toasts, pull to refresh, 10-row paging, offline queue with a clear strip. **Look (2026-12-25, user's pick "dark blue top, white sheet"):** every screen uses `ui/frame.dart` — `BlueScrollPage` (scrolling pages) or `BlueFixedPage` (pages with their own list). The deep blue gradient top (`BlueTop`, rings that settle once) holds the title (`BlueTitle`, `GlassIcon` back), the search and the big white figure (`BlueFigure`, `BlueBar`, `GlassStat`/`GlassRow`); the white `WhiteSheet` with 28px rounded corners slides up over it with `QuickActions` (round tinted icons that bounce, badge for counts), `KvRow`s with round tinted icons, and lists. Chosen chips and days are solid blue; the tab bar has a soft blue pill. Groww is the reference for text sizes only. Check sizes 320, 360, 412 wide; text cap 1.15×; no overlaps. **Speed rules (tested with 400 customers, 799 collections):** no endless animations (no pulsing dots, no drifting shapes); hidden tabs sit in `TickerMode(enabled: false)`; never wrap a scrolling list in a clip (draw rounded corners with a decoration); every list row is its own list item, never a whole day's rows in one Column; only the first 10 rows fade in; put a `RepaintBoundary` round lists. Speed test: `scratchpad/reg/s122-app-speed.mjs` (USER_EMAIL, CPU, W/H). Build web with `flutter build web --release` after `rm -rf build/web .dart_tool/flutter_build`.
