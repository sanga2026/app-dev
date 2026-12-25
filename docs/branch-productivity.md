# Branch productivity: quick search and today's follow-ups

Two features for counter and branch staff, added on 2026-12-24.

## Quick search (Ctrl+K)

- **Open it:** press **Ctrl+K** (Cmd+K on a Mac) on any page, or click
  **Search** in the top bar. It is listed in the keyboard help (`?`).
- **What it finds:** customers of the user's own branch (name, phone,
  customer number, ID number, email, local-script name) and accounts
  (account number, holder's name). At most 5 of each.
- **Who sees it:** branch users with `customers:read` or `accounting:read`.
  It only searches what the user may read: no customer call without
  `customers:read`, no account call without `accounting:read`.
- **Keys:** ↑/↓ move, Enter opens, Esc closes (even before the box has
  focus).
- **Exact account number:** if the text is exactly an account number, that
  account is listed first. The customer search also matches account
  numbers, and without this Enter would open the holder instead.
- **Typing fast:** the search waits 300 ms after the last key and needs 2
  or more characters. If Enter is pressed before the results for the
  current text arrive, it opens the first of those results when they come,
  never a result left over from earlier text.
- **Code:** `portal/src/app/shared/components/quick-search/`, wired in
  `main-layout` and `header`. The shortcut is in `KeyboardNavService`
  (`openSearch$`).

## Today's follow-ups (branch home page)

A card under "Where the branch stands today", for the branch manager and
other decision makers.

| Column | What it lists | Opens |
|---|---|---|
| Maturing this week | Active FD, RD and Pigmy accounts whose maturity date is today or in the next 7 days, with the balance | the account |
| Overdue loans | Disbursed loans past their due date with principal or interest still owed, and how many days late | the loan account |
| KYC waiting | Count of the branch's customers whose KYC is pending | Customers, filtered to KYC pending |

- When nothing is due it shows one green line: nothing to follow up today.
- Dates use the branch's working date (`BusinessClock`), so a back-dated
  working day shows that day's follow-ups.
- **API:** `GET /dashboard/follow-ups` (`dashboard:read`). Branch users
  only (others get `403`). 5 rows per list, soonest first.
- **Code:** `api/src/modules/dashboard/dashboard-follow-ups.service.ts`,
  `portal/src/app/shared/components/dashboard/follow-ups/`.

## Day-end cash count (2026-12-24)

Staff count the branch drawer note by note and compare it with the Cash in
Hand ledger balance. This is the tally sheet branches keep on paper today.

- **Where:** the *Cash count* tile on the branch home page (needs
  `accounting:create`, which tellers already have). Help article
  `cash-count`.
- **Sheet:** ₹500/200/100/50/20/10 notes and ₹20/10/5/2/1 coins. The total
  adds up live, and the window shows *matches*, *short* or *excess* against
  the books. Saving takes two steps (Review, then Save count). *Start from
  last count* refills today's last count.
- **Rules:**
  - The server works out the total from the pieces and never trusts a
    total sent by the client.
  - Only whole pieces from 0 upwards are accepted; unknown denominations
    and empty counts are refused.
  - Branch staff are always tied to their own branch.
  - Platform users can view counts but not record them.
  - A count **never posts money**; a difference is for the manager to act
    on.
  - Rows are insert-only, so every count of the day stays on record. The
    book balance is copied in at save time.
- **API:** `GET /banks/:bankId/cash-counts/today`, `GET /banks/:bankId/cash-counts`
  (paged), `POST /banks/:bankId/cash-counts`. Table `cash_counts` (RLS
  tier B), migration `1787580000000-CashCounts`.
- **Code:** `api/src/modules/cash-counts/`,
  `portal/src/app/shared/components/modals/cash-count-modal/`.
- **Checks:**
  - API test, 20/20: the book balance equals the ledger; the total is
    worked out on the server; bad pieces and extra fields are refused;
    branch scope holds; the platform user is refused.
  - Screen test, 12/12: live total; review and save; history; Kannada
    clean; no page errors.

## Checks

- Screen test, 11/11, as the Fort branch manager: Ctrl+K and the header
  button open it; customer and account results; instant Enter opens the
  exact account; Esc closes; the card shows the all-clear line; Kannada
  has no raw keys or English; no page errors.
- API test, 8/8: counts and amounts match the database.
- Date-rule test with a pretend "today": an FD shows 3 days before
  maturity and not a year later; a loan shows 10 days after its due date
  and not on the due date itself.

## Round of 24 Dec 2026 (evening): tasks, loans, logs, locks, access, help

- **My Tasks:** type chips (All, Loan, KYC, Voucher, Adjustment) with
  counts; each row has a type icon and how long it has waited; the
  reading pane says in one line what to check and what Approve does.
  Ledger adjustments waiting for you now appear here (approve asks for a
  confirm first). The pending total now counts head requests and
  adjustments too. Amounts use the normal font.
- **Manage Loans:** five stage tiles (Pending, Approved, Disbursed,
  Closed, Rejected) with the count and money asked, or still owed for
  Disbursed. A tile filters the list; clicking it again shows all. The
  status and loan-type boxes have their own icons so two "All" boxes can
  be told apart. Closed is now a status filter too.
  `GET /loans/onboarding/stats` returns `outstanding` per status and can
  be narrowed with `bankId`/`branchId` (a branch user is always held to
  their branch, a bank user to their bank).
- **Loan detail:** a loan approved with no approver set shows "Approved
  automatically (no approval rule for this amount)" instead of a dash.
- **System Jobs run details:** each line links to its account (and the
  transaction) or loan.
- **System Logs:** a branch sees only its own logs, a bank its own and
  its branches', the platform everything. Logs written by branch staff
  without a branch now take the person's branch (89 older logs fixed by
  seed 62). The chips use the same filters as the list.
- **Record Locks:** any lock can be removed at once, also one in use
  (with a warning). The person editing is told on their next heartbeat.
  Your own lock no longer blocks you after a refresh, and closing a tab
  releases its locks.
- **Access Requests (branch):** a three-step "how it works" strip,
  status tabs, and request cards with Approve / Decline (and End access
  now) on the card. A bank or branch user who types the platform's
  "My Requests" address is sent to their own Access Requests.
- **Help:** "More in this section" under each article, "Recently opened"
  on the list (per user, on this computer, five at most), and Copy link.
- **Investments:** amounts in the normal font with Indian grouping.

Checks: My Tasks screen test 7/7 (a waiting loan for manager2);
Access Requests 12/12 (platform asks, manager2 approves and ends it);
pages test 17/17 (loan tiles match the database and filter the list,
auto-approved label, Help related/recent, Fort sees 11 of its 11 logs
while the bank has 44 more, a lock in use removed and its holder told);
regressions m63 22/22, m62 22/22, m61 14/14, s97 17/17, s98 8/8.

## 24 Dec 2026 — branch end-to-end check, reversal fix

- **Bug fixed:** reversing a counter Credit/Debit changed the customer's balance but posted nothing to the ledger, so Cash in Hand and the deposit head stayed at the old figure. The reversal now reverses the original voucher (and a pigmy agent's commission on it) in the same database transaction (`LedgerPostingService.onTransactionReversed`).
- **New rule:** one side of a transfer can't be reversed alone (it would leave the two accounts and the books apart). Message `ACCOUNTS.CANNOT_REVERSE_TRANSFER_LEG` in en/kn/hi: "transfer the money back".
- Checked every real bank's branches: each deposit head equals its accounts. Six old test banks made before the ledger existed have an empty ledger; the PerfTest load banks have no ledger by design.

## 24 Dec 2026 — delete only in reverse order, with the reason

- **Messages were invisible on 15 pages** (custom fields, ledger, roles, geography, account products, customer accounts, plans, offers, investments, currencies, feature access, catalogue, master data, reference data, system messages): each made its own private message service that nothing displayed. All now use the one app-wide service.
- **Custom fields:** a field still holding values is refused with the count; the Deactivate confirmation then opens by itself.
- **Places:** a country, state, district, taluk or village written on any customer, branch or bank address can't be deleted ("used by N customer(s), N branch(es), N bank(s)"). Counted across banks by `place_in_use_counts()`, which returns numbers only.
- **Platform custom-field templates:** usage is counted across all banks with `custom_field_in_use_count()`.
- **Users:** also refused while they are a KYC, voucher or adjustment approver, the agent of open pigmy accounts, or someone's reporting manager (loan approver was already checked).
- **Customers:** the Delete button called a server action that didn't exist. It now exists and refuses while the customer has accounts or loans. No standard role has customer delete (customers are suspended instead), so the button only shows for a custom role given that right.
- Already guarded before: banks, branches, roles, products, currencies, ledger heads and groups, document and message templates, document types, languages, reference lists, investments, accounts.

## 24 Dec 2026 — investments anywhere, tied to the ledger

**What a branch can place money in:** term deposits, recurring deposits, savings with another bank, government securities, treasury bills, bonds/debentures, post-office schemes, mutual funds, institutional shares, others. Each is held with a *ledger institution* (DCC bank, souharda, federation…), which can be added from the Place window itself.

**Own ledger heads per institution.** Placing with an institution opens its own head under Investments (a "Deposit" head, or a "Shares" head for institutional shares) plus its own interest-income head, filed next to the standard heads. New standard heads: 59 Interest accrued on investments, 60 TDS receivable, 79 Dividend income, 100 Gain on sale of investments, 101 Loss on sale of investments. Existing banks get them on first use.

**Money actions — each shows the Dr/Cr entry and needs Confirm and post:**

| Action | Entry |
|---|---|
| Place | Dr institution head, Cr the chosen purse (cash, branch bank account, or any balance head) — refused if the purse can't cover it |
| Add money | Same as place, on the same investment |
| Interest / dividend received | Dr purse (net) + Dr TDS receivable, Cr income; clears booked accrual first; can be reinvested |
| Book interest earned | Dr interest accrued, Cr income (not yet received) |
| Take part out | Cr cost share, gain or loss to its head |
| Renew | Closes the old one (RENEWED), opens the new one, interest/TDS settled, extra to the purse |
| Close | Money back to the purse, with interest and TDS |
| Market value | Memo only, no entry |
| Withdraw (entered in error) | Reverses the placing; only if nothing else happened |

**Page:** cards (placed, income this financial year from the books, awaited, maturing), where it is placed by type, books check (Investments heads = register, to the paisa, with a link to the ledger), filters (status, type, institution, maturing, search) and a 20-a-page register with infinite scroll; detail window with every ledger entry posted for it.

**Checks:** API test m65 (placing, top-up, accrual, interest with TDS, part redeem with gain/loss, renewal, close, shares, mutual-fund dividend, refusals, paging, reconcile, trial balance) — 0 failures. Screen test s106 — 24/24, including 390-wide phone.

**25 Dec 2026 — branch-only.** Investments are run by each branch. Head office (and the platform) see every branch's investments read-only: the page shows a "Head office view … read only" note and no Place or action buttons, and the API refuses every change from a user without a branch (`INVESTMENTS.BRANCH_ONLY`, en/kn/hi). The standard Bank Administrator role already had investments read-only; the server rule also covers custom roles. Checks: API m66 7/7, screen s107 7/7.

## 25 Dec 2026 — loan money check at apply, loan page, billing, head-office tabs

- **Loan apply checks the branch's money.** `assertBranchCanFund(..., 'APPLY')` now runs when an application is raised (it already ran at approve and pay out). "Free to lend" = cash + branch bank account − loan money still waiting in customers' savings. The apply form's amber note uses that figure and **Submit Application** is off while short. Messages say "customers' savings" (en/kn/hi). API test m69: refused with 400, nothing saved.
- **Loan detail page.** Animated status bar (line fills to the current step, the date of each step from `loan_audit_logs` as `stepDates`, current step pulses), a coloured edge on the header, a "Branch money for this loan" card while waiting for approval or pay out (Enough to lend / Not enough), **Approve Loan** asks to confirm and is off when the branch is short; **Disburse** too.
- **Billing.** Pay bill only when something is owed, else "No dues"; plan change chooses **When this period ends** (default, stored as a planned change with a banner and **Cancel change**) or **Right away**; offers explained; bills and payments paged 10 at a time (`app-pager`). Migration `1787650000000-BranchPlanSwitch`.
- **Head office branch view.** Transactions, Ledger and Investments tabs added to a branch's page, read only (`lockedBranchId`, `canDo`).
- **Manage Users.** Role filter after Branch; the branch filter starts on the user's own branch.
- **Branch dashboard.** More space between sections; Pigmy card lists every collector (today, visited of customers, month).
- **Loan repayment channel.** Settle Loan has "Paid by"; UPI/NEFT/IMPS/RTGS/online land in the branch bank account head, cash in Cash in Hand (m67, s109).
- **Checks:** screen test s112 (status bar, dates, funds card, short → Approve off, confirm, approve saved; head-office tabs have no create buttons; billing No dues + pager + when chooser), s111 dashboard, s113 users (checked on the screenshot). QA loans LN001050 withdrawn, LN001051 paid out and closed.
