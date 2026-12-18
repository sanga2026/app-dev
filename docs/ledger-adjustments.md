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
| Branch Manager | raise adjustments (`adjustEntries`) |
| Bank Admin | approve or send back (`approveAdjustment`); manage the approver list |
| Named approvers | approve for their branch, when the bank adds them to the list |
| Everyone else with Ledger read | view the register and details only |

A person never approves their own adjustment. Roles can be changed in the Roles editor.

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

- Follows the bank's voucher approval setting. Kittur uses "always", so every adjustment waits.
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

## Change log

- **2026-12-18 (later):** Review shows how the ledger will look after approval: each head's balance now, change and after, net profit and balance sheet totals before and after, and whether the sheet still agrees.
- **2026-12-18:** Adjust / Edit / Remove open the form over the current tab, with a notice and an Open Adjustments button after saving (no jump to the Adjustments tab); the row search shows only on Trial Balance, Day Book and Chart of Accounts, and the PDF button sits at the right of the filter bar on every tab; no Edit / Remove on reversed vouchers in the Day Book.
- **2026-12-17 (late night):** Change / Remove pick the voucher from a searchable list of the year's adjustable vouchers; Adjust from a report head opens a balance box that works out the voucher from the balance it should show; no Adjust on member-control heads.
- **2026-12-17 (night):** PDF for Schedules (summary and one head), Reconciliation, Voucher approvals and Closing; system words and head names in ledger PDFs follow the form's language; Hindi names for the standard chart; Edit / Remove on Day Book and posted vouchers, Adjust on report heads; a closed-year voucher is flagged when picked; tested against a really closed year.
- **2026-12-17:** first version — year picker, PDF per tab with 7 standard ledger forms, adjustments (add / change / remove) with review, double confirmation, approval, approver list and register.
