# Ledger: financial years, PDFs and year-end adjustments

Branch managers can correct a financial year's books until the year is closed. Nothing is ever deleted or edited in place: every change is a new voucher, approved like any other voucher, and listed in the adjustment register.

## Financial years

- The Ledger has a year picker on every tab that shows dates (Balance Sheet, Profit & Loss, Trial Balance, Day Book, Cash & Bank, Adjustments).
- Years run April to March. The list is built from the bank's first posting to today, so a new year appears on its own on 1 April. The current year is marked "Current", a closed year is marked "Closed · view only".
- Picking a year moves the "as on" date to the year's end (or today for the current year) and the "from" date to 1 April.
- `GET /banks/:bankId/ledger/financial-years` returns each year with `start`, `end`, `isCurrent` and `isClosed`.

## PDF of each tab

- Every Ledger tab has a **PDF** button that prints exactly what the screen shows, for the selected branch and dates.
- Twelve standard forms are delivered from the platform, each in English, Kannada and Hindi: Balance Sheet, Profit & Loss, Trial Balance, Day Book, Cash & Bank book, Chart of accounts, Schedule summary, Schedule of one head (when one head is open on Schedules), Reconciliation, Voucher approvals (the status chosen on screen, including "Posted directly"), Closing register and Adjustment register.
- The words the system fills into rows (sides, statuses, voucher kinds, Net Profit) and the head and group names print in the form's language. A form's language is its `page.language` setting if set, otherwise the script its text is written in, so a bank's own Kannada or Hindi copy prints in that language too.
- The standard chart now has Hindi names for all 63 heads and 20 groups; the seed fills them into each bank's chart where the bank kept the standard English name.
- The reconciliation PDF needs the same right as the screen (`general-ledger` → `reconcile`).
- They work like the other forms in Forms & Reports: banks can copy one, change it in the designer and make their copy the default. The values come from a new **Ledger** field group and a **Ledger rows** table.
- Route: `GET /banks/:bankId/documents/ledger/:documentType` (needs Ledger read permission). Member forms and ledger forms use separate routes and refuse each other's types.

## Adjustments

### Who does what

| Person | Can |
|---|---|
| Branch Manager | raise adjustments (`adjustEntries`) and approve them for their branch (`approveAdjustment`), within their limit; keep their branch's approver list, except their own entry |
| Bank Admin | approve or send back; keep any branch's approver list and limits |
| Named approvers | approve for their branch up to their limit, when the bank adds them to the list |
| Everyone else with Ledger read | view the register and details only |

Nobody approves another person's adjustment above their limit, and nobody decides their own adjustment once it is queued. Roles can be changed in the Roles editor.

### Three kinds

- **Add:** a new voucher with any number of lines, debits equal to credits.
- **Change:** pick a hand-entered voucher and enter the corrected lines. On approval the original is reversed and the corrected voucher is posted; the register shows both, with the net difference.
- **Remove:** pick a hand-entered voucher. On approval an equal opposite entry cancels it. The original stays in the books, marked reversed.

Member transactions (deposits, withdrawals, loan postings) can't be changed here: they belong to a member's account and must be corrected from the account. Only one waiting adjustment per voucher is allowed.

**Picking the voucher.** Change and Remove show a list of this year's vouchers that can be adjusted (number, amount, date and narration; search by any of them). It leaves out member transactions, vouchers that touch a member-control head, reversed vouchers, vouchers that already have a waiting adjustment and anything in a closed year. "Type the number instead" is still there for a number you already know.

### Checks before it is saved

- Debits must equal credits to the paisa; amounts have at most two decimals; a line is either debit or credit.
- Control heads (fed by member accounts) can't be used.
- The date must be inside the chosen year and not in the future, and the year must not be closed.
- A reason of 5–500 characters is required.
- The form shows a running difference and a problems list; **Review** shows the before and after lines, then an "I have checked" box, then a second confirmation before it goes for approval.

### Preview of the ledger before saving

**Review** also shows **How the ledger will look after approval**, worked out by the server from the real books for the branch, as on today (or the year end for a past year):

- every head the adjustment touches, marked Balance Sheet or Profit & Loss, with **balance now**, the **change** and the **balance after**. Under each change a small **Dr ₹… / Cr ₹…** says which side of the voucher moved it: a debit lowers a liability or income head and raises an asset or expense head, a credit the other way round, so a debit to a reserve paid from cash shows both balances going down;
- the year's **net profit**, **total liabilities** and **total assets**, before and after;
- whether the balance sheet will still agree.

"Now" comes from the same Balance Sheet and Profit & Loss the Ledger shows. A Change or Remove counts the reversal of the original voucher, so a Change from ₹50.01 to ₹60.02 shows only the ₹10.01 difference. The preview runs the same rules as saving (out of balance by a paisa, control heads, closed years, permissions) and saves nothing. **Save and send** waits until the preview has loaded. Route: `POST /banks/:bankId/ledger/adjustments/preview` (same body as saving, reason optional; `adjustEntries` right).

### Approval

The bank's voucher approval setting comes first: "never" posts every adjustment straight away, "above an amount" only asks for approval above it. When approval is needed:

1. **The approver list for the branch** is kept on **Approvers & limits** (a branch manager's sidebar item, and the bank admin's Branch Detail tab of the same name), on the **Ledger adjustments** tab next to Loan, KYC and Voucher approvers. Each approver has an "up to ₹" limit; blank means no limit. The list uses the same rights as the loan, KYC and voucher tabs (`loan-approval-limits` view / create / edit / delete): the bank admin for any branch, the branch manager for his own branch. A branch user can't add himself or change, pause or remove his own entry (`LEDGER.ADJUSTMENT_APPROVER_OWN_ROW`); his own limit is set by the bank admin, because it is what lets his own adjustment post without anyone else.
2. **Empty list:** the branch's staff whose role has `approveAdjustment` (the branch manager) approve, with no limit.
3. **Raiser is an approver and the amount is within their limit:** it posts when they save, recorded in the register as approved by them, with the note "Approved by the person who raised it, within their adjustment approval limit."
4. **Otherwise** it waits for an approver whose limit covers it (never the raiser). If nobody on the list covers it, the bank's bank-level officers (the bank admin) approve.
5. The amount compared is the larger of the new voucher and the voucher it changes or removes.

The Review step says which of these applies before anything is saved ("posts when you save, recorded as approved by you" or "Goes for approval to: names"), and the button reads **Save and post** when it posts straight away.

- While it waits, nothing changes in the books. The approvers get a bell message; the raiser gets one when it is posted or sent back (a note is required to send back). The raiser can withdraw it while it waits.
- Each adjustment is numbered `ADJ-<year>-<5 digits>`.

### Year lock

A year is locked when the bank closes it under **Closing**. After that its reports are view-only and adjustments are refused (`LEDGER.FY_CLOSED`); picking a voucher of a closed year already says so (`LEDGER.ADJUST_YEAR_CLOSED`). An adjustment raised before the close can't be approved after it; the approver sends it back. Until then, April–June audit corrections to the old year are possible.

### Edit from where the figure is

- **Day Book:** each hand-entered voucher line has Edit (pencil) and Remove (bin). Member transactions have neither: they are corrected on the member's account.
- **Approvals → Approved** and **Posted directly:** each posted voucher has **Edit** and **Remove**.
- **Balance Sheet, Profit & Loss, Trial Balance:** each head has an Adjust button that opens **Add** with that head on the first line and a balance box: the head's balance on that date, "Balance it should show", and the difference to post. Typing the balance you want fills the amounts on both lines on the correct sides (a liability or income head rising is a credit on it; an asset or expense head rising is a debit), so you only choose the other head and write the reason. Member-control heads (savings, deposits, loans, shares) have no Adjust button, because their balance is the sum of members' accounts.
- The form opens over the tab you are reading; Cancel or Save leaves you on that tab. After saving, a notice names the adjustment (for example "ADJ-2026-00036 is saved and waiting for approval") with an **Open Adjustments** button; the Ledger never jumps to the Adjustments tab by itself, and opening that tab never pops the form up on its own (its **New adjustment** button does that).
- Reversed vouchers, reversal entries and the opening entry have no Edit / Remove in the Day Book.
- Every button opens the same adjustment form, already filled in, in the right year. The review step, the "I have checked" box, the second confirmation and the approval still apply; nothing changes the books until it is approved.
- The buttons show only to a branch manager with `adjustEntries`, and only for a year that is still open.

### Register

The Adjustments tab lists every adjustment of the chosen year, newest first, 25 at a time as you scroll, with status chips and counts (Waiting, Posted, Sent back, Withdrawn). Opening one shows the original and new lines, who raised and decided it, and the notes.

### Data

- Tables `ledger_adjustments` and `ledger_adjustment_approvers` (migration `1787390000000-AddLedgerAdjustments`), row-level security per bank.
- Error messages: seed `47-system-messages-batch32` (39 codes, en/kn/hi).

## Loans

Loan deductions (processing fee, insurance, share money and so on) already post as their own voucher lines at disbursement, any number of them, editable at approval, and appear in the Ledger and the Day Book. No change was needed.

## Tests (2026-12-17)

- API, adjustments: 56 of 56 checks — refusals for every rule above, Add / Change / Remove posting the exact paisa, trial balance and balance sheet still equal, approvals, the register's paging and filters, the approver list.
- API, closed year: 17 of 17 — FY 2025-26 on the Kittur test bank was really closed (a YEAR close row, as Closing writes) and then opened again; Add, Change and Remove refused, the voucher lookup names the closed year, a waiting adjustment can't be approved but can be sent back, the closed year's reports still open, 2026-27 unaffected.
- PDFs: all 12 tabs print in English, Kannada and Hindi (36 forms); the reconciliation PDF follows the reconcile right; the auditor is refused; the schedule of one head needs the head. Viewed: Kannada balance sheet and reconciliation, Hindi trial balance and voucher approvals.
- Browser on the production build: 33 checks for the register in English plus Kannada and Hindi; 22 checks for Edit / Remove / Adjust from Day Book, Trial Balance and Balance Sheet, the PDF button on every tab, the Kannada hint, and the teller seeing none of the buttons.
- Browser, voucher list and balance box: 22 checks — the list holds the new voucher and nothing it shouldn't, search by number, a teller is refused; Change and Remove pick from the list and load the lines; no Adjust on member-control heads; Statutory Reserve Fund opens with the same ₹15,00,000.00 as the Balance Sheet, and asking for ₹100 more puts ₹100 credit on the reserve and ₹100 debit on the second line; Kannada wording.
- Ledger preview (2026-12-18): API 23 of 23. The figures before match the Balance Sheet and Profit & Loss; a preview saves nothing; after a real save and approval, the reports show exactly the preview's figures (Salaries, Cash, net profit and both totals, to the paisa); Change and Remove count the reversal; the same refusals as saving; a teller is refused. Browser: 18 of 18 in English and Kannada, nothing saved. The adjustment test was rerun after the change, 56 of 56.
- Every test voucher was reversed afterwards, so the Kittur books end where they began.
- Approvers and limits (2026-12-18): API 22 of 22 — empty list: the manager's own posts at once, recorded as decided by him; the manager and a teller can't change the list; named list with a ₹100 limit: ₹50 posts at once, ₹100.01 goes to the admin and the manager can't approve it; nobody covering it falls to the bank's officers; raising the limit to ₹1,000 lets ₹500 post at once; a paused manager's ₹5 goes to the named admin; a 3-decimal limit is refused. Earlier tests rerun: adjustments 56 of 56 (now naming the admin first so the queue is still walked), preview 22 of 22. Browser: 28 of 28 — lakh grouping on the Balance Sheet, the Review panel and "Save and post", the link from the Adjustments tab, the read-only tab for the manager with his name as approver meanwhile, four tabs on both pages, the sidebar's "Approvers & limits", Kannada and Hindi, and the admin adding the manager with a ₹5,000 limit that the manager then sees. Test approver rows were removed afterwards.

## Change log

- **2026-12-18 (late night):** Two new flags on every user, like Loan approver and KYC approver: **Voucher approver** and **Ledger adjustment approver**. They are shown on the user page, can be changed there by the bank admin, and are ticked in the add-user window from the role (on for bank admin and branch manager). Only flagged people are offered on the Voucher and Adjustment approver lists; naming someone without the flag is refused with a message saying which flag to turn on. Existing users were filled from their role by seed 48. Fixed on the way: editing a user whose "Reports To" was empty was refused even when only another field changed. The sidebar's collapsed/expanded state is saved per user and pages use the full width. Tests: flags API 12/12, approver rules 25/25, browser 20/20.
- **2026-12-18 (night):** The branch manager keeps his branch's adjustment approver list like the other three tabs (not his own entry). All four Approvers & limits tabs use the same add window: a search dropdown showing the first 10 people, the rest found by typing.

- **2026-12-18 (evening):** Ledger amounts use Indian grouping (₹15,00,000.00). Ledger adjustment approvers with "up to ₹" limits move to **Approvers & limits** as a fourth tab (also on the bank admin's Branch Detail); the branch manager approves his own within his limit (posted at once, recorded as approved by him); above it, or when he isn't on the list, it goes to an approver whose limit covers it, then to the bank's officers. Review says who decides; the old approver card on the Adjustments tab became a link. Sidebar and Branch Detail tab renamed "Approvers & limits". Migration `1787400000000-AdjustmentApproverLimits` adds `maxAmount`; the Branch Manager role now has `approveAdjustment`.

- **2026-12-18 (later):** Review shows how the ledger will look after approval: each head's balance now, change and after, net profit and balance sheet totals before and after, and whether the sheet still agrees.
- **2026-12-18:** Adjust / Edit / Remove open the form over the current tab, with a notice and an Open Adjustments button after saving (no jump to the Adjustments tab); the row search shows only on Trial Balance, Day Book and Chart of Accounts, and the PDF button sits at the right of the filter bar on every tab; no Edit / Remove on reversed vouchers in the Day Book.
- **2026-12-17 (late night):** Change / Remove pick the voucher from a searchable list of the year's adjustable vouchers; Adjust from a report head opens a balance box that works out the voucher from the balance it should show; no Adjust on member-control heads.
- **2026-12-17 (night):** PDF for Schedules (summary and one head), Reconciliation, Voucher approvals and Closing; system words and head names in ledger PDFs follow the form's language; Hindi names for the standard chart; Edit / Remove on Day Book and posted vouchers, Adjust on report heads; a closed-year voucher is flagged when picked; tested against a really closed year.
- **2026-12-17:** first version — year picker, PDF per tab with 7 standard ledger forms, adjustments (add / change / remove) with review, double confirmation, approval, approver list and register.
