# Dashboard figures: members' deposits and cash

How the branch dashboard's **Members' deposits** card and the **Cash & bank**
table are worked out, and how they are checked. Updated 23 Dec 2026.

## Members' deposits card

Deposit accounts only: savings, current, FD, RD, pigmy, NRE/NRO. Loans and
share capital are not deposits, so they are not counted here.

    Deposits at start + money in − money out = deposits at end

| Line | What it counts |
|---|---|
| **Deposits at start** | Deposits at end, less everything that moved in the period. |
| **Deposited by members** | Credits members brought in: cash, cheques, transfers (any channel except loan money and interest). |
| **Loans paid into accounts** | System credits with a "Loan disbursed…" note: loan money paid into savings. |
| **Interest credited** | Entries with an interest part, or an "Interest credited / Interest reversed / Premature closure interest" note. Reversals count as minus. |
| **Withdrawn by members** | Debits made at the counter, ATM, online and so on (every channel except SYSTEM). |
| **Fees and deductions** | Debits made by the system: loan processing fees, share money taken from savings, other charges. |
| **Deposits at end** | Today's balances, less entries dated after the period's last day. |

Every passbook entry lands in exactly one line. An entry with no note or
channel still counts (the tests are written so a missing note can't drop it).

Each line opens its own list (`/figures/FLOW_PAID_IN`, `FLOW_LOANS_IN`,
`FLOW_INTEREST`, `FLOW_TAKEN_OUT`, `FLOW_CHARGES`, `FLOW_START`); the list's
total is the line's figure.

The note under the card explains why deposits are not the same as cash in
hand, when loans were paid into savings or fees were taken in the period:
neither moves cash.

### Period days

Every period button counts whole days, the same days as the Cash & bank
table: 1D = today, 1W = from 7 days ago, 1M = from the same day last month,
and so on, up to today. A custom range runs from its first to its last day,
and **Deposits at end** is the balance on the last day (it used to show
today's balance even for a range that ended in the past).

## Cash & bank table

From the ledger, by entry date: opening (everything before the period) +
received − paid out = closing (everything up to the period's last day).

## "Not enough cash" when paying out

A cash withdrawal larger than the cash in the drawer is refused with:
"Only ₹X cash is in the drawer, less than the ₹Y being paid out. Pay up to ₹X
in cash and the rest by transfer, or first move money from the bank to cash
(Ledger → Cash & bank)." It is in English, Kannada and Hindi (message
ACCOUNTS.BRANCH_CASH_INSUFFICIENT). The Credit/Debit window then offers
**Pay ₹X in cash** (sets the amount to what the drawer holds) and, for users
allowed to move money between bank and cash, **Move money from bank to cash**
(opens Ledger → Cash & bank).

## What changed on 23 Dec 2026

- "Paid in" became **Deposited by members** and **Loans paid into accounts**;
  "Taken out" became **Withdrawn by members** and **Fees and deductions**. A
  loan processing fee no longer reads as a withdrawal.
- Fixed: 54 older interest postings without an interest part were counted as
  loan money.
- Fixed: preset periods missed most of their first day.
- Fixed: a custom range ending before today showed today's balance as its end.
- New look: start and end on either side, the five lines with bars between.

## Tests

- `m46-deposit-flow.mjs`: 577/577. Every period button and four custom ranges,
  for Kittur Hill Branch, Kittur Fort Branch and the whole Kittur bank, each
  line checked against an independent count of the passbook entries, the start
  against the entries dated before the period, the cash table against the
  ledger, every list total against its line, and loans given and new customers
  against their lists. Hill on 22 Dec: deposited ₹500, loans ₹2,000, fees ₹100,
  deposits at end ₹2,400, cash ₹1,500.
- `s78-deposit-flow.mjs`: 18/18 on screen as the Main branch loan officer, in
  English, Kannada and Hindi.
- Not tested on screen: the "not enough cash" buttons, because no test branch
  is short of cash.

## Loan funds check counts loan money not yet withdrawn (23 Dec 2026)

A loan is always paid into the member's savings account, so no cash leaves the
drawer on the day. Before this change a branch with ₹1,500 could pay out two
₹1,000 loans, and then could not hand the member the money at the counter.

Now applying for, approving and disbursing a loan check:

- **Branch funds** = cash in hand + balance at banks (as before).
- **Loan money waiting** = for each open deposit account (savings, current, FD,
  RD, pigmy) that received a loan credit: the loan credits, less the member's
  own withdrawals since the first one, never more than the account balance and
  never below zero. Loan accounts themselves are not counted.
- **Free to lend** = branch funds − loan money waiting. A loan larger than this
  is refused. When some money is waiting the message says so
  (`LOANS.BRANCH_FUNDS_INSUFFICIENT*_WAITING`, in en/kn/hi).
- The funds panel in Apply / Approve & Disburse shows "Available to lend" as the
  free amount, with a note when loan money is waiting.

Checked (23 Dec): Kittur Hill — funds ₹1,500, waiting ₹2,000, free −₹500, so a
new loan there is refused until money is brought in or members withdraw.
Kittur Fort — waiting ₹0 after the member withdrew the test loan, API returns
`{cash 10,00,000, bank 5,00,000, waiting 0, free 15,00,000}`. The refusal itself
was not run end to end: no test branch is both short of money and has a
manager login we may use.

## Home page by product type (23 Dec 2026)

The platform delivers four product types (Products → New product): **Savings &
Current**, **Fixed / Recurring Deposit**, **Share** and **Loan**. Every product
a bank makes is one of them, so the home page now groups by them instead of
lumping everything into "Members' deposits".

- Account types per product type (`PRODUCT_FAMILIES` in dashboard.service.ts):
  Savings & Current = SAVINGS, SAVINGS_BASIC, CURRENT, NRE_SAVINGS, NRO_SAVINGS;
  Fixed / Recurring Deposit = FIXED_DEPOSIT, RECURRING_DEPOSIT, PIGMY;
  Share = SHARE; Loan = every disbursed loan.
- **Where the branch stands today**: one card per type with today's balance,
  number of accounts and the bank's products under it (top three, with bars).
  Clicking opens the list: `/figures/DEPOSITS?family=…`, Share capital, Loans
  out. Then the cash tiles and loan book health.
- **Money movement by product** (replaces the "Members' deposits" card): for
  each deposit-side type, at start + money in − money out = at end, with the
  split (deposited / loans paid in / interest; withdrawn / fees). Each line
  opens its list filtered to that type (`family=` on the FLOW_* pages). Loans:
  out today, given and recovered in the period.
- Amounts count up when they appear and bars grow in; system "reduce motion"
  turns this off.
- The old deposit-flow component is removed.

Checked: m48-home-products 146/146 (Main and Fort, 1M and 1Y): savings + FD/RD
= members' deposits for every figure; share = share capital; loan card = loans
out; each card's products add up to it; every list total = its card; each type
adds up start → end; unknown type refused. Screen test s79 26/26 in en/kn/hi
and dark mode. The bank (head office) dashboard uses the same cards but was not
opened on screen.

## Charts: Deposits / Withdrawals wording and one-line view (23 Dec 2026)

- **Wording:** on the dashboard, members' own money is called **Deposits** and **Withdrawals** (was "Paid in" / "Taken out"). Other "paid out" meanings are unchanged: loans paid out, deposit closures paid out, bills paid in advance, the ledger's "Paid out today" for cash.
- **What the chart counts:** only members' own deposits and withdrawals (the same FLOW_IS_DEPOSITED / FLOW_IS_WITHDRAWN rules as the product cards), over the same days (`periodDays`). Before, the 1-week chart started a day late and could disagree with the cards.
- **Both / one line:** buttons above Deposits vs Withdrawals and Loans given & recovered show both lines or only one. The choice stays when the period changes.
- **Clicking a point** opens the list for that line and that day (FLOW_PAID_IN or FLOW_TAKEN_OUT; LOANS_GIVEN or LOANS_RECOVERED). With both lines shown, the nearer line is picked. The Deposits and Withdrawals tiles open the whole period's list. The expanded chart window does the same.
- **Removed as duplicates:** the "Cash & bank — opening and closing balance" table (the cash tiles at the top already show opening, closing and cash today, and the ledger's day book has the detail) and the Account Mix donut (the product cards show the same split with amounts).
- **Periods** (1W, 1M, 1Y …) apply to Branch Financial Analytics and below. The top "Where the branch stands today" cards are always today's figures.
- **Tests:** m49-graphs 38/38 (chart totals = card lines, a day's list = its point, Main and Fort, 1W/1M/1Y); s80-graphs 16/16 on screen in en/kn/hi.
