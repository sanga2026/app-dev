---
name: banking-testing
description: How to verify Banking OS changes - which test logins to use and never use, API scripts and Playwright screen tests, restoring data, checking the ledger, languages and phone sizes, keeping long runs short. Use before reporting any Banking OS change as done.
---

# Testing Banking OS

## Logins
- QA bank: **Kittur Souharda Co-op (Regression)**, users `@kittur-reg.test`, password `Regress@2026`.
- `manager2@` = branch manager at Kittur Fort; `agent1@`…`agent10@` = staff / pigmy collectors; platform QA: `qa-platform@`, `qa-billing@`, `qa-support2@`.
- **Never sign in as the user's own logins** (`teller1@`, `teller3@`, `admin@`, `manager@`, superadmin, real emails): one session per user, so signing in signs them out. Their records are read-only.
- Close only your own sessions at the end (`update sessions set "isActive"=false where "isActive" and "userId" in (…your test users…)`).

## Order of checks
1. `npm run build` (api) and `npx ng build` (portal). `flutter analyze` for the Pigmy app.
2. **API script**: call the routes as the right user, check the response, check the database, and refuse cases (other branch, other bank, no permission, bad amounts).
3. **Money**: trial balance balanced for the branch and the bank; each deposit/loan/investment head equals its register; nothing in Suspense.
4. **Screen test** (Playwright, headless Chrome) on the dev server (`http://localhost:4200`) or the built portal: click through like a user, take screenshots, and **look at them**.
5. Kannada or Hindi once, and a phone width (390, or 320/360/412 for the Pigmy app).
6. Earlier suites for the area still pass.
7. **Onboarding and deploy, end to end** (`m46-deploy-e2e.mjs`): platform onboards a QA bank, the admin sets a password from the welcome mail, adds savings, share and loan products (a loan product names its savings and share products), onboards a branch with a manager and plan, the deposit is paid, the branch is activated, and the platform deploys the bank. Order matters: a branch cannot go live before the bank has products. It leaves one `QA Deploy Bank XXXX`; say so in the report.

## Rules
- Test data: create throwaway rows named `QA …` and remove or close them; restore any setting a test changes. Delete guards are tested only on throwaway rows.
- Compare labels case-insensitively (CSS uppercase changes `innerText`).
- Don't wrap live suites in a `timeout` that can kill them halfway and leave settings changed; keep each run short and stop runs you no longer need.
- Report numbers ("24/24"), what failed and why, and the test data left behind.
- A screen test needs `catch (e) { check(false, …) }` before its `finally`: a `finally` that ends with `process.exit(0)` swallows the error, and the run prints PASS after stopping halfway.
- Switch the language on the page being checked (`visit`, then `setLang`): opening a page after `setLang` can reload the language saved on the server.
- Error bodies carry only the translated `message` (no code). To prove Save refuses for the same reason the window showed, compare `r.body.message` with the check route's message in the same language.
- Branch Manager has no customer Delete permission and head office no customer Create: add and remove test customers as the right role, in a QA bank, never in the user's branches.
