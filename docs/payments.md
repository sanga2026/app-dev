# Payments: how banks and branches pay the platform

How bills are paid, how the platform records money it receives, how online payment is
switched on, and what happens when a bill is not paid. Plans and bills themselves are in
[plans.md](plans.md).

## Who pays

- **Each branch pays its own bill** (plans per branch). The bank's head office pays nothing
  for itself.
- **Head office** (bank admin) sees every branch's plan and bills and can pay for any branch.
- **Branch manager and staff** see only their own branch's bills; the manager can pay them.
- **The platform team** records money it receives (cash, UPI, bank transfer, cheque), gives
  refunds, and switches online payment on or off.

## Ways to pay

| Way | How it is recorded | Mode kept on the payment |
|---|---|---|
| Cash, UPI, bank transfer or cheque, paid to the platform team | The platform records it on the branch's Billing tab (**Record payment**) | `CASH`, `UPI`, `BANK_TRANSFER`, `CHEQUE`, `OTHER` + reference |
| Online, in the **Pay bill** window | Recorded automatically when the gateway confirms it | `GATEWAY` + how it was paid: `UPI`, `CREDIT_CARD`, `DEBIT_CARD`, `NETBANKING`, `WALLET` |

A branch that pays the platform directly (for example cash at the platform office) is the
first row: the platform records it against that branch.

- **Part payments** are allowed. The money goes to the oldest unpaid bill first; a bill shows
  *Part paid* until it is covered.
- **Paying ahead**: up to one period's plan price above what is owed. The extra is kept as
  credit and used for the next bill automatically.
- An online payment that fails or is cancelled changes nothing.

## Online payment: the platform's switch

**Payments** page → **Online payments** switch (platform only, asks before changing).

- **Off** (the default): the Pay bill window still opens, but shows only how to pay the
  platform team by cash, UPI or transfer, with the platform's contact details. An online
  payment is refused (`PAYMENTS.ONLINE_OFF`).
- **On**: the Pay bill window offers UPI, cards, net banking and wallets through the gateway.
- Stored as the platform setting `ONLINE_PAYMENTS_ENABLED` (`true` / `false`; no row = off).
- Turning it on needs a gateway on the server as well; otherwise the window says online is
  not available (`offReason: NO_GATEWAY`). Gateway settings (server `.env`, never in the app):

| Setting | Meaning |
|---|---|
| `PAYMENT_GATEWAY` | `razorpay`, `stripe`, `mock` (test only, never in production) or `none` |
| `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET` | Razorpay keys |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | Stripe keys |
| `PUBLIC_APP_URL` | where the gateway sends the payer back |

Webhook address: shown on the Payments page (`/api/v1/payments/webhook/<gateway>`).

## Bills, payments per bill and invoices

On a branch's (or head office's) **Billing** tab, each bill shows:

- the period, plan, total, paid, still due and status;
- **Paid by**: the ways it was paid and the last payment date;
- opened: how the bill was worked out, then **each payment** against it (date, mode,
  gateway, reference, amount) and what is still to pay;
- **Invoice**: opens the invoice in the preview (print or save as PDF). Every bill has one,
  head office's and each branch's own. A branch bill's invoice is billed to
  "Bank — Branch (code)". Branch staff can open only their own branch's invoices.

API: `GET …/subscription/bills` returns `payments: [{ date, method, gateway, payMode, reference, amount }]`
per bill; `GET /banks/:bankId/invoices/:billId` returns the PDF.

## When a bill is not paid

- **Pay-by date** = the bill's period end + the branch's payment terms, or a later date the
  platform granted ([plans.md](plans.md#paying-later-without-stopping-the-service)).
- Reminders: 7 days and 1 day before, on the day, and every day while overdue.
- **The day after the pay-by date** the daily check stops the branch (grace period default
  **0 days**; Platform Settings → billing grace period can allow more).
- A stopped branch can still sign in, view, print and **pay**. Saving new work is refused
  with "'Branch' is stopped because its bill is unpaid…" (`BRANCHES.STOPPED_UNPAID`).
- Other branches of the bank carry on.
- Recording the payment (any way) opens the branch again at once.

### The notice at the top of every screen

| Colour | When | Who sees it |
|---|---|---|
| Red | the branch is stopped | its staff; head office (lists every stopped branch) |
| Orange | the pay-by date has passed (stops at the next daily check) | its staff; head office |
| Amber | a bill is due within 7 days | its staff |

**Pay bill** on the notice opens the branch's Billing page. API:
`GET /banks/:bankId/branches/billing/alert` (the bank's own users only).

## Dashboards

- **Bank admin dashboard** and the bank's Billing tab: *Branch plans* — branches, how many
  are on each kind of plan (fixed price, pay as you go, custom), paid so far, owed, overdue,
  stopped; per branch the plan and frequency, paid, owed, pay-by date, last payment (date,
  amount, mode), status, **Pay bill** and **Open**.
- **Platform → Billing overview**: collected (after refunds), monthly run-rate (bank and
  branch plans), owed now, branch plans, branches overdue and stopped, **money in by how it
  was paid**, and per bank its branch plans, overdue and stopped branches; **Branches** opens
  that bank's branch list in place.
- **Platform → Payments**: every payment, online attempt and refund, with filters.

## Platform Payments page (2026-12-23)

One page for the platform's billing team: **Payments received**, **Online attempts** and **Refunds**.

- **Every payment is listed**, bank and branch alike (branch payments were missing before). Filter by bank,
  level (bank / branches), method, what it paid for, dates, or search by bank, branch or reference.
- Each tab shows a running count ("25 of 148 records") and loads 25 more as you scroll the table.
- **Tiles:** received, refunded, kept, and how it was paid. On Online attempts, the Paid / Failed / Waiting tiles
  are also filters, with the success rate.
- **Click any row** for the full record: bills it paid, refunds, the linked online order, who recorded it.
  A failed online attempt shows the gateway's exact reason ("What went wrong").
- **Go live** button: the five steps to take real money, each ticked when done on the server:
  1. `PAYMENT_GATEWAY=razorpay` (or `stripe`) - the test gateway never charges anyone;
  2. live keys (`rzp_live_…` / `sk_live_…`) in `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` (or `STRIPE_SECRET_KEY`);
  3. webhook `https://<your address>/api/v1/payments/webhook/razorpay` with its secret in `RAZORPAY_WEBHOOK_SECRET`
     (`STRIPE_WEBHOOK_SECRET` for Stripe);
  4. `PUBLIC_APP_URL` set to the address banks open;
  5. restart the server, then switch **Online payments** on.
  The page shows **Live** only when all five are done. Keys are never shown on screen.
- A branch refund now also tells that branch's manager, and reopens the deposit check if the branch is not yet open.

Tests: s73 screen test 19/19 (en/kn/hi), m40 detail API 3/3.

## Change log

### 2026-12-20: online switch, payments per bill, no grace, dashboards
- Platform switch for online payment (`ONLINE_PAYMENTS_ENABLED`, off by default); the Pay
  bill window shows cash / transfer details while it is off.
- Bills list each payment with its mode and reference; invoices for branch bills.
- Grace period default 0: a branch stops the day after its pay-by date; clear
  "stopped, bill unpaid" refusal; billing notice on every screen.
- Branch plans overview with totals, plan mix, paid, pay-by and last payment; on the bank
  admin dashboard; platform Billing overview with branch figures and money by mode.
- Platform collected figures are now net of refunds.
- Tests: m31-pay-mixed (three branches: two fixed-price plans and pay as you go; cash, UPI,
  transfer and online; part and full payments; stop and reopen), s56 screen test.
- Bank dashboard set-up checklist says "Plans for each branch" instead of asking the bank
  for a plan; the bill card reads "stops the next day" when there is no grace period.
- Results: m31-pay-mixed 55/55, m29-branch-plans 46/46, s56 screens 21/21 (en/kn/hi).
- Branch manager notice tested (s57): a branch manager sees only his own branch's notice
  (due → stopped, in en/kn/hi) on every page; Pay bill opens his branch's Billing page and
  the pay window; once the platform records the cash payment the branch reopens and the
  notice goes. A stopped branch with nothing owed says "stopped for an unpaid bill" instead
  of "₹0.00 is unpaid"; the pay window subtitle names the branch and, while online payment
  is off, says to pay the platform team by cash or transfer.
