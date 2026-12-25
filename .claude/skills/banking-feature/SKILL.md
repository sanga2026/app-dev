---
name: banking-feature
description: End-to-end recipe for building or changing any Banking OS feature (API, web portal, Pigmy mobile app, ledger, Help). Use for every Banking OS request; it links the API, security, UI, Help and testing skills and holds the house rules.
---

# Building a Banking OS feature

Banking OS = multi-bank core banking for cooperative societies, in
`C:\Users\Pc\Desktop\Banking-App\app-dev`: NestJS API (`api/`), Angular portal
(`portal/`), Flutter Pigmy collection app (`mobile/pigmy_app/`), deploy kit
(`deploy/`), feature notes (`docs/*.md`). Three levels: **platform** (us),
**bank** (head office, bank admin), **branch** (where daily work happens).

## House rules (the user's standing requirements)

- **Branch first.** Daily banking (customers, accounts, cash, loans, investments, jobs, pigmy) is done by the branch. Head office sees every branch, mostly read-only; the platform never sees customer data except through an approved support grant.
- **Not one paisa lost.** Every money change posts a balanced journal entry in the same transaction; reversals reverse, never delete. Show the Dr/Cr lines and ask for a second confirmation before posting.
- **Everything is configurable, nothing hard-coded**: roles and permissions, approvers and limits, products, forms, messages, number ranges, plans. Standard items from the platform are copy-only for banks (labels **Standard** / **Custom**).
- **Three languages everywhere**: English, Kannada, Hindi — screen texts, server messages, PDFs and Help articles.
- **Plain, professional wording**: say what happened and what to do next. Use the same words as the screens ("Customers", "Offers", "Deposit/Withdrawal").
- **Filters default to All.** Lists load 10–20 at a time with infinite scroll and a record count.
- **No needless API calls**: call only when the page, tab or button needs it, and only if the user has the permission.
- **Clear errors**: refuse with a coded message that names the blocker (e.g. "Used by 3 accounts — remove them first"), never fail silently.
- Work locally. **Do not commit or push unless asked.** No APK unless asked.

## Steps

1. **Read** the existing module, screen and `docs/<area>.md`. Reuse what exists before writing new code.
2. **API** (`banking-api`): entity → migration → DTO → service → controller → coded messages (en/kn/hi) in a system-messages seed.
3. **Access** (`banking-security`): permission on every route, matrix entry, scope (platform/bank/branch) checked in the service, row-level security for new tables.
4. **Screens** (`banking-ui`): dedicated `.ts` + `.html`, the shared kit, i18n in three languages, hide what the user may not do.
5. **Ledger**: if money moves, post through `JournalService`, make sure every head exists (unknown keys fall into Suspense), and add a books-vs-register check where it helps.
6. **Help** (`banking-help`): write or update the Help article for the feature — what it is, who does it, steps, an example — in English, Kannada and Hindi.
7. **Verify** (`banking-testing`): `npm run build` (api), `npx ng build` (portal; only it catches template errors), API script, screen test with screenshots you have looked at, other languages, phone width.
8. **Run**: `npm run migration:run` and `npm run seed` when they changed; restart the API from `dist`.
9. **Document**: add a dated section to `docs/<area>.md` (what, where, rules, checks with numbers). Save a memory note for anything non-obvious.
10. **Report** plainly: what changed, how it was checked (numbers), test data left behind, what is not done. Ask before committing.
