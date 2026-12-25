# Bank and branch: who does what

From 2026-12-23 the bank (head office) does **administration only**. All
day-to-day banking work happens in the branches.

## Bank admin

**Menu** (in this order, set out in sections like the platform's):

| Section | Pages |
|---|---|
| (top) | Dashboard, My Tasks |
| Your bank | Bank Profile, Branches, Bank Products, Number Ranges |
| Forms & messages | Forms & Reports, Communication |
| Support | Support Tickets, Access Requests |
| Users & roles | Manage Users, Roles |
| System | Custom Fields, System Logs, Record Locks, System (office server only) |
| (bottom) | Help, About |

Gone from the bank menu: Customers, Manage Loans, Accounting, General
Ledger, Investments, Reports, Billing & Usage, System Jobs. Investments, Billing & Usage
and Access Requests are in every branch manager's menu.

**What the bank admin can still do with branch data:**

- **View** everything: open Branches, then a branch, to see its customers,
  accounts, loans and ledger. No create, edit, post or reverse buttons show,
  and the server refuses them (`403`).
- **Approve escalations only:** a loan above every branch approver's limit,
  KYC that no branch approver can take, and vouchers or ledger adjustments
  sent to the bank. These arrive in My Tasks.
- **Bank-wide ledger decisions:** the chart of accounts and closing the year.

| Area | Bank admin | Branch manager |
|---|---|---|
| Customers | view, approve/reject escalated KYC | full |
| Loans | view, approve/reject escalated loans | full |
| Accounts, deposits, withdrawals, reversals | view | full |
| Ledger: post, reverse, reconcile, opening balances | view | full |
| Ledger: chart of accounts, close the year | yes | per role |
| Investments | view | full |
| Loan approver list | view | full |
| System jobs | no access | schedule, pause, run own branch |
| Users, roles, products, forms, messages, custom fields | full | own branch's users |

The roles are set in `api/src/database/seeds/05-system-roles.seed.ts`
(`NAV_BANK`, the Bank Administrator and Branch Manager blocks). Running
`npm run seed` applies them; custom roles a bank made itself are not changed.

## Bank dashboard

A high-level, view-only picture:

- the setup checklist (until the bank is deployed);
- the headline tiles (branches, customers, accounts, live loans, staff);
- a note that day-to-day work is in the branches, with **Open branches**;
- **Where the bank stands today** (deposits, loans, overdue, cash, balance at
  banks), for the whole bank or one branch;
- **Branch comparison**: each branch's deposits, members, loans and overdue;
- **Branch plans**: each branch's plan and bill, view only (branches pay
  their own bills).

The period charts (customer growth, loans disbursed, deposits and
withdrawals, transaction volume, loan pipeline, tickets, account types,
KYC) were removed from the bank dashboard. Branch dashboards keep theirs.

## Scheduled jobs run per branch

Automatic interest crediting and automatic deposit renewal now run **per
branch**, not per bank.

- **New branch:** both are switched on when the branch is onboarded:
  interest crediting daily at 01:00, deposit renewal daily at 02:00.
- **Existing branches:** the seed (`61-branch-job-schedules.seed.ts`) gave
  every branch a schedule copied from its bank's old one, or the defaults.
- **Branch manager:** System Jobs shows the two cards for their own branch:
  Run Now, Edit Schedule (with the **Confirm & Schedule** button, which used
  to be missing for interest crediting), Pause and Cancel.
- **Bank admin:** no System Jobs at all: not in the menu, the page sends
  them to "not allowed", and the server refuses the routes.
- **Refused:** another branch's manager, a bank admin and branch staff get
  `403` with "SYSTEM_JOBS.BRANCH_ONLY" on change or run.
- **Run history per branch:** a branch's run saves one history row for
  that branch only, even when nothing was due, and no bank-wide or
  platform-wide rows. A branch manager's Recent Runs list shows only their
  branch, and opening another branch's run by its id gives "not found".
- **Schedule Job window:** wider (672 px), no locked bank or branch name
  field, current schedule shown on top, frequency and time side by side,
  the job's options as cards.
- **Same-time runs queue:** branches due at the same minute run one after
  another, so hundreds of branches at 01:00 don't swamp the database.
- **Platform:** billing reminders and loan reminders stay platform-wide.

**API routes** (`/api/v1/accounts/...`):

| Route | Who |
|---|---|
| `GET interest-crediting-schedule/bank/:bankId` | every branch's schedule (platform only) |
| `GET/PATCH/DELETE interest-crediting-schedule/bank/:bankId/branch/:branchId` | that branch's manager, platform |
| `PATCH .../branch/:branchId/pause`, `/resume` | same |
| `POST run-interest-crediting/bank/:bankId/branch/:branchId` | same |
| the same five for `deposit-renewal-schedule` and `run-deposit-renewal` | same |

The old bank-wide routes (`.../bank/:bankId` for PATCH, pause, resume, run)
are gone (`404`).

**Tables:** `branch_interest_schedules`, `branch_deposit_renewal_schedules`
(migration `1787570000000-BranchJobSchedules`, tier B row-level security).

## Tests (2026-12-23)

- `m44-branch-jobs.mjs` (API), 28/28:
  - Fort's manager reschedules, pauses and resumes;
  - refused for Main branch, a teller and the old route;
  - a new test bank's branch gets both defaults;
  - the bank admin can't see, change or run jobs;
  - the bank admin's permissions and menu are as above.
- `s76-bank-split.mjs` (screens), 34/34:
  - the bank menu and its sections;
  - the high-level dashboard;
  - the bank admin is turned away from System Jobs;
  - the branch manager's new Schedule Job window (both jobs).
- `m45-branch-runs.mjs` (API), 10/10: one history row per branch run, no
  bank or platform rows, other branches' runs hidden, for both jobs.
- `s77-bank-readonly.mjs`, 1/1: no create or post buttons on any tab of a
  branch for the bank admin.

## 2026-12-25: platform Banks page and onboarding checks

**What.**
- **Banks page (platform):**
  - It has five count cards for the whole platform: All banks, Active, Suspended, Not deployed yet and Office server. Each card applies its own filter and clears the others, so the list matches the number shown.
  - Each filter has a caption (Status, Deployed, Runs on).
  - A Branches column (total, plus how many are active) replaces the old Plan column, because plans are per branch.
  - "Tenant" wording is gone.
- **Onboarding window:** pressing Next on Identity, Contact and Admin checks that step's answers with `POST /banks/onboard-check`:
  - The bank name is checked with any case and spacing. Registration number (CIN), Tax ID, IFSC prefix, RBI licence, SWIFT and PAN are checked too, and the admin email against every user.
  - A used value is marked in red under its field and the window stays on that step. The mark goes as soon as the field is changed.
  - A head-office email shared with another bank only gives a note, because test and group set-ups share one.
  - The final button is "Create bank".
- **API:**
  - `onboardTenant` runs the same checks before it creates anything (it used to create the bank and delete it again if the admin failed).
  - The refusal carries `field`, so the window goes back to the right step and marks the field.
  - A same-name bank with no Tax ID used to be accepted, because its web address gets a random suffix. It is now refused (`BANKS.DUPLICATE_NAME`). CIN is now checked (`BANKS.DUPLICATE_CIN`).
  - `GET /banks/counts` and `POST /banks/onboard-check` refuse bank and branch users (`BANKS.PLATFORM_ONLY`).
  - Translated error replies keep `messageParams.field` as `field`.

**Checks.**
- API test m43: every check passed. It covered:
  - counts against the database (2,565 banks), and the branch count;
  - a duplicate name in any case, an unused name and email, an admin email already used, PAN with its value, and a shared head-office email only warning;
  - the Kannada message;
  - a branch user refused with 403;
  - Submit with a used name giving 409 with `field: name`, with the bank count unchanged.
- Screen test s114: every check passed. It covered the cards, the Suspended card (6 of 6, none active), the captions, the Branches column, the used name marked on step 1, a new name going on to Contact, and Kannada. No bank was created.

## 2026-12-25: branch management and the platform branch directory

**Branches page (head office)** — sidebar **Branches** (`/branches`) and the bank page's Branches tab:
- Four cards from `GET /banks/:bankId/branches/counts` (one SQL): All branches, Deployed, Suspended, Not yet deployed. A card applies its filter. Head office only; branch staff are refused (`BRANCHES.HEAD_OFFICE_ONLY`).
- **State** filter (All / Deployed / Suspended / Not yet deployed) sends `state=ACTIVE|SUSPENDED|PENDING` to both list routes (`/banks/:bankId/branches` and `/branches`). Deployed = active and activated; Suspended = activated but off; Not yet deployed = never activated.
- Rows: branch with its opening date, code + IFSC, place, manager, state badge. Button label is **Onboard Branch** on both screens; the window title is **Onboard a branch**.

**Onboard Branch checks** — `POST /banks/:bankId/branches/onboard-check` (branches:create, head office or platform):
- Step 1: branch name already in this bank (LOWER/TRIM) → `BRANCHES.DUPLICATE_NAME` (names the existing code); IFSC not starting with the bank prefix → `BRANCHES.IFSC_PREFIX_MISMATCH`; IFSC already given (any bank) → `BRANCHES.DUPLICATE_IFSC`; MICR already given → `BRANCHES.DUPLICATE_MICR`.
- Step 3: manager email used by anyone → `USERS.EMAIL_EXISTS`, through the new `email_in_use(text)` SECURITY DEFINER function (migration 1787670000000), because row-level security hid other banks' users. `UsersService.createUser()` uses the same function now.
- Create runs the same check first (before the plan rule) and refuses with 409 and `field`; the window goes back to the step and marks it. Before this, a second branch with the same name in a bank was accepted.

**Platform** — bank page **Branches** tab (`branchdirectory`) for platform staff with no support grant: `GET /banks/:bankId/branches/directory` (banks:read, platform only). Code, name, type, place, manager name, staff count, state, deployed date, unpaid flag. No IFSC/MICR, contacts, customers or money. With a grant covering branches the full tab replaces it. Users, Roles, Number ranges and Products stay behind the grant.

**Deploy message** reworded: "'{name}' has been deployed. Its branches can now start banking work." (no "tenants").

**Checks**: m45-branch-onboard (API, all pass), s115-branches-ui (screens, English + Kannada, all pass), m46-deploy-e2e (platform onboards a QA bank → products → branch with manager and plan → cash deposit → branch activated → platform deploys → directory; all pass). Order learned: a branch's checklist needs the bank's products first. Left for checking: `QA Deploy Bank 8Y7Q` (live, 2 branches) and `QA Deploy Bank 1TM6` (draft, from a first run in the wrong order).
