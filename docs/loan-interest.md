# Loan interest

How a loan's interest is worked out, and what the loan page, the Apply for
Loan preview and the dashboards show. Code: `api/src/modules/loans/loan-interest.util.ts`.

## The rule: every day is charged

Interest = principal × rate × days ÷ 365, for every day the money is out.

- **The accrual frequency only decides when interest is added to the loan.**
  Daily, weekly, monthly, quarterly, half-yearly and yearly loans all cost the
  same per day. A monthly loan adds interest every 30 days; a daily loan every day.
- **Penalty:** the penal rate is added only for the days after the due date.
  A due date in the middle of a month no longer puts the whole month on the
  penalty rate.
- **Simple** interest is on the principal; **compound** on principal + interest owed.
- Each posting is rounded to the paisa (at most half a paisa per posting).

## When the part-period is charged

Between postings the days of the current period are still owed. They are
charged (`computeAccrualToDate`) whenever money is settled or terms change:

| Event | What happens |
|---|---|
| Any payment (part, principal-only, interest-only) | Interest up to the payment day is charged first; the next posting is then a full period from that day. |
| Close in full | Interest up to the closing day, including a calendar product's part-month. |
| Edit terms (rate, penalty, frequency, timing, due date) | Interest up to the change is charged at the **old** terms; the new terms start that day. Changing a term and changing it back leaves every total unchanged. |
| Nightly job | Adds whole periods only, as before. It never changes what is owed on a given day. |

Calendar-boundary products charge a full period for any part of it, so for them
the part-period is charged only when the loan is closed.

## What the screens show

- **Loan page, "What this loan will cost":**
  - **Owed today** (if paid in full today);
  - **Next interest**: one full period, on its date;
  - **Interest charged so far** (paid + owed);
  - quotes for today, after the next posting and on the due date;
  - a schedule with one row per posting in the loan's own frequency, the due
    date and three postings past it. Each row is what is owed if paid on that
    date, so the first posting adds only what is left of the current period.
- **Apply for Loan:** total to repay by the due date, including the days after
  the last whole period, and the schedule to the due date plus three postings.
- **Dashboard loans (branch / bank):** principal plus interest owed today for
  every open loan, the same figure each loan's own page shows.

## Change log

- **2026-12-19:**
  - Switched to the every-day rule. Before, only whole periods were charged:
    a monthly loan closed on day 29 paid nothing for those days, and Edit terms
    restarted the cycle, so the total to the due date could drop.
  - The penalty applies to days after the due date only.
  - The loan page schedule follows the loan's frequency, and the loan number was
    removed from Loan amounts.
  - Apply for Loan shows 3 rows past the due date, not 20.
  - The dashboard's loan interest is worked out to today, not just what has
    been posted.
  - Tested:
    - engine checks on made-up loans: 153;
    - end-to-end on the Kittur test bank, one QA product per frequency: 127;
    - loan card: 43 API checks, plus the browser test in en/kn/hi.
