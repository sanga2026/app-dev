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
