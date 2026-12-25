# Plans: what a branch pays for

**Since 2026-12-20 plans are chosen per branch.** The bank itself (head office and its users) pays nothing and has no plan. Each branch chooses a plan when it is onboarded and pays its own deposit and bills. A plan decides the branch's features, users per branch, message terms and its price for each billing frequency.

- **Head office (bank admin):** sees every branch's plan, bills and payments (Billing & Usage → Branch plans), can pay for any branch, and can change any branch's plan.
- **Branch manager:** sees and pays their own branch's bill, and can change their own branch's plan.
- **Platform team:** sets up plans, records cash/transfer payments, gives pay-by time and refunds.
- **Office-server banks** keep the bank-level model (branch billing mode "bank only").

## Features

**Core: in every plan, cannot be switched off**

| Feature | Covers |
|---|---|
| Members & KYC | Customer records, KYC, nominees, documents |
| Accounts & deposits | Savings, current, FD, RD, pigmy, interest |
| Loans | Applications, approval, repayment, interest |
| Ledger & accounting | Vouchers, day book, trial balance, balance sheet, year-end |
| Reports & forms | Standard PDF reports and forms, the bank's own designs |
| Branches, staff & roles | Users, roles, permissions, approvers |
| Support & help | Tickets, Help articles, in-app alerts |
| Backups & security | Backups, audit trail, sign-in protection |

**Optional: ticked or not per plan**

| Key | Feature | Note |
|---|---|---|
| `notifications` | Customer notifications | |
| `email-notifications` | Email messages | free |
| `sms-notifications` | SMS messages | charged per message part above the free amount |
| `whatsapp-notifications` | WhatsApp messages | charged per message above the free amount |
| `chat` | Staff chat | |
| `custom-fields` | Custom fields | |
| `bank-job-scheduling` | Job scheduling | |
| `offline-counter` | Offline counter | |
| `investments` | Investments | |

The catalogue lives in `api/src/modules/feature-access/constants/plan-features.constant.ts`.

**What happens when a feature is not in the plan.** It is switched off for the bank exactly as a Feature Access exclusion would be: the menu item and pages disappear, its API answers 403, and for messages nothing is sent or charged.

- Feature Access shows these banks under "Off by plan".
- Manual exclusions still work on top of the plan.

## Starting plans (seed 56, values to check)

| Plan | Monthly | Half-yearly | Yearly | Branches / users | SMS free, then | WhatsApp free, then | Optional features |
|---|---|---|---|---|---|---|---|
| Pay As You Go | ₹0 | – | – | 0 / 0 | 0, ₹0.30 | 0, ₹1.00 | notifications, email, SMS |
| Bronze (retired) | ₹1,999 | ₹11,394 | ₹21,589 | 2 / 10 | 250, ₹0.28 | 50, ₹0.95 | + chat |
| Silver | ₹4,999 | ₹28,494 | ₹53,989 | 5 / 50 | 500, ₹0.25 | 100, ₹0.90 | notifications, email, SMS, chat, custom fields, offline |
| Gold | ₹19,999 | ₹1,13,994 | ₹2,15,989 | 25 / 500 | 2,000, ₹0.22 | 500, ₹0.85 | all except investments |
| Platinum | ₹49,999 | ₹2,84,994 | ₹5,39,989 | unlimited | 10,000, ₹0.20 | 2,000, ₹0.80 | all |
| Enterprise (Custom) | negotiated | | | unlimited | 0, ₹0.30 | 0, ₹1.00 | all |
| Legacy Fixed | negotiated | | | unlimited | 0, ₹0.30 | 0, ₹1.00 | all |

- **Frequency prices:** half-yearly is 5% off and yearly is 10% off. An empty price means the monthly price × months.
- **Negotiated plans:** banks can't pick them; the platform team assigns them. Their message prices only apply to banks that join from now on. Banks already on Legacy Fixed keep free messages until the platform passes the plan's terms on to them.

## Onboarding

- **Bank onboarding:** no plan and no deposit. The wizard says "No plan for the bank itself". A cloud bank starts on branch plans (`branchBillingMode = BANK_AND_BRANCH`).
- **Branch onboarding:** the window has a fixed header (title, step) and footer (Back / Next). Its plan step shows, for the chosen frequency, each plan's price, price per month and saving, the deposit, users per branch, the price of an extra user, the free messages and every optional feature in or out. A box under the cards lists what the branch will pay. A branch cannot be added without a plan.
- **Deposit:** the branch opens once its deposit is paid (Pay bill on its Billing tab, or by head office from Branch plans).

### Banks that had a bank plan before

Their bank plan runs to the end of its current period (`bank_subscriptions.endsAt`, set by seed 56). At that date the reminder run:

1. raises the bank plan's last bill (once);
2. gives every branch without a plan the same plan and frequency, starting on the end date, first bill one period later, no new deposit;
3. leaves branches that already had their own plan as they are;
4. sets `convertedAt`, moves the bank to branch plans and tells the bank admins (in-app alert `INAPP_BRANCH_PLANS_STARTED`).

Nothing is charged twice: after the end date the bank plan raises no more bills. A bank that is still in draft converts on the first run after it goes live.

## Changing plan

- **A branch's plan:** head office, that branch's manager (the user with the Branch Manager role in that branch) or the platform team, from the branch's **Billing** tab → Change plan. The new plan starts now; days already used are billed on the old plan. The deposit already paid is kept, not charged again.
- **A bank plan (before conversion):** refused with "Each branch has its own plan now" once the bank's plan has an end date. The rest of this section describes the bank-level window, still used by office-server banks.
- **Who can change it:** the bank admin, from **Billing & Usage → Compare plans or change**, or the platform team on the bank's page.
- **The compare window:** pick a frequency, then a plan. The table shows every feature, branches, users and messages for each plan.
- **When it starts:**
  - **When this period ends** (default for banks): the terms are stored as a planned change, and the bank admins get a bell alert. Until then the old plan and price carry on, and the bank can cancel the change. At the period end, the reminder run or the next payment raises the old period's bill, then moves the bank to the new plan.
  - **Straight away** (default for the platform): the current period is closed today with a part-period bill (`BASE_PART`: the plan price × days used ÷ days in the period). The discount and the free amounts are scaled the same way. The new plan and its features start now, and the next bill is one new period later. If the period has already been billed in advance, only "when this period ends" is allowed.
- **Before saving:** the preview shows the part-period bill, the new price and first due date, the features gained and the features lost. The bank must tick "I have read" and then confirm a second time.
- **Platform edits:** when the platform edits a plan with **Apply these terms to banks already on this plan** ticked, every bank on the plan gets a planned change from its next period, keeping its own discount. Without the tick, those banks keep the terms they signed up with.

## Who is on a plan

On the platform's **Subscription Plans** page, click a plan's name or **Banks on this plan**. The window lists every bank on the plan, plus banks joining it or leaving it through a planned change.

**Status of each bank** (first match wins):
1. Stopped: the bank is switched off.
2. Suspended: unpaid.
3. Bill overdue: an unpaid bill is past its due date.
4. Setting up: not live yet. These banks are never billed, so their next-bill date can be in the past.
5. Active.

**What each row shows:**
- city, number of branches, cloud or office server;
- billing frequency, date on the plan, next bill, unpaid amount.

**Using the list:**
- Chips filter by status and show the counts. You can also search by bank or city.
- The list loads 25 at a time. Click a bank to open its Billing tab.
- Old branch plans still on this plan are counted under the list.
- Only platform staff can see this list (`GET /subscription-plans/:id/subscribers`).

## Collecting payment

- Bills are raised at the end of each period: the plan price, plus branches, users and messages above what the plan includes, minus any discount.
- Reminders go out in the app, by email and by SMS: 7 days and 1 day before the due date, on the day, and every day while overdue.
- A bill still unpaid **the day after** its pay-by date stops the branch (grace period default 0 days, set in Platform Settings). Recording the payment opens it again. How payments are made and recorded: [payments.md](payments.md).
- Paying a bill moves the next due date one period on, and never past a planned change's start.

### Paying later without stopping the service

Billing always happens at the period end. The date the bank must **pay by** can be later:

- **Payment terms**: days to pay after each period ends (0–90, default 0), for every bill.
- **Extra time**: a later pay-by date for the current bill only (at most 180 days, reason
  required). It ends automatically once the bill is paid.
- Pay-by = the later of (period end + terms) and the extra-time date.
- Reminders (7 days, 1 day, on the day, daily overdue), "overdue" on the plan's bank list and
  the automatic stop (the day after pay-by, unless a grace period is set) all follow the pay-by date.
- Giving time to a bank suspended for non-payment switches it back on.
- Platform only: **Change pay-by date** on the bank's Billing tab (Review, then Save).
  `PATCH /banks/:id/subscription/payment-terms` `{ paymentTermsDays?, extendUntil?, reason }`;
  `extendUntil: null` removes extra time. Refusals: bank users, reason under 5 letters, no
  change, more than 90 days of terms, a date not after today, more than 180 days.
- Each change: bell message to the bank admins (in-app alert "More time to pay", with the
  reason), and an entry in System Logs (`BankSubscriptionService.setPaymentTerms`).
- **Your bill** shows the period end, the days to pay, the extra time and its reason.

### Paying in advance (prepaid)

A RECURRING payment with no bill to pay is kept as credit and used for the next bills
automatically (a bill is raised early and paid from it). Credit never pays past a planned
plan change. **Your bill** shows the credit left.

## Branches, users and one-time fees

**Branch plans (current):** the plan editor shows only per-branch terms: users included per branch, most users per branch, price of an extra user per month, and the deposit per branch. Head-office users are free and unlimited. The table below describes the older bank-level terms, still stored on each plan for office-server banks.

Every plan, including fixed-price (custom) plans, says:

| Term | Meaning |
|---|---|
| Branches included / users included | Covered by the plan price. |
| Price per extra branch / user, per month | Charged for each one above the included number. |
| Most branches / users allowed | Hard limit (empty = no limit). Above it the bank must change plan first. |
| Branch setup fee | One-time charge for each branch opened above the included number. |
| Onboarding deposit | One-time amount the bank pays before it can go live. |

Starting values (seed 56, set once, check them):

| Plan | Deposit | Setup per extra branch | Branches included | Extra branch / month |
|---|---|---|---|---|
| Pay as you go | ₹5,000 | ₹1,000 | 0 | ₹999 |
| Silver | ₹10,000 | ₹2,000 | 5 | ₹499 |
| Gold | ₹25,000 | ₹2,000 | 25 | ₹399 |
| Platinum | ₹50,000 | ₹0 | 9,999 | ₹0 |
| Legacy Fixed (new banks) | ₹5,000 | ₹2,000 | 1 (10 users) | ₹500 (₹100 per extra user) |
| Enterprise Custom | ₹0 | ₹0 | unlimited | ₹0 |

**Fixed plans no longer cover any number of branches.** A bank on a fixed ₹20,000-a-year
plan that includes 1 branch pays the setup fee and the monthly extra for a second branch,
or moves to a bigger plan. Banks already subscribed keep their own copy of the terms until
the platform edits the plan and ticks "Apply these terms".

### Opening another branch

1. The bank admin opens the branch form. The Review step shows the bank's plan:
   - **Included**: no extra cost.
   - **Extra**: the setup fee (once, on the next bill) and the monthly price. The admin
     must tick "I accept these charges" before Finish is allowed. Instead, the admin can
     change to a bigger plan on the Billing tab.
   - **At the limit**: Finish is blocked until the bank changes plan.
2. The head office (the bank's first branch) is covered by the onboarding deposit: no setup
   fee and nothing to accept.
3. An extra branch is billed **from the day it opens**: for the first period it pays only
   for its days (the bill line says, for example, "Fort 30/91d"). It then **renews with the
   bank's plan on the same due date**: one bill and one renewal date for the whole bank,
   never a separate cycle per branch.
4. The oldest branches count as the included ones.

### Users

A plan counts users one of two ways:

- **By level** (`includedUsersPerBranch` set): head-office users (no branch) up to
  `includedUsers` / `maxUsers`, and users in each branch up to `includedUsersPerBranch` /
  `maxUsersPerBranch`, counted per branch. Extra users are billed per level.
- **One pool** (per-branch fields empty): all active users together, `includedUsers` /
  `maxUsers`.

Adding a user or switching one back on above the most allowed is refused with "Your plan …
allows up to N head-office users" / "… N users in each branch" / "… N active users". Only
active users count. Starting values (bank / each branch): Pay as you go 0/0, Bronze 2/4,
Silver 10/8, Gold 25/19, Platinum unlimited, Legacy Fixed 3/7 (migration
1787480000000-PlanUsersPerBranch, seed 56).

### Onboarding deposit

Each new bank's subscription copies the plan's deposit. The go-live checklist item
"Subscription deposit" passes only when the deposits recorded add up to that amount, and
part payments are added together. Banks subscribed before deposits had an amount
(deposit empty) keep the old rule: any deposit counts.

### Who sees what

- Bank admin: Billing tab "Your plan" card with branches/users used, the limits, the
  deposit (due / paid / received) and one-time charges waiting for the next bill.
- Branch staff: "Your bank's plan" box on the branch Billing tab (view only: plan,
  frequency, next bill date, features, branches and users). No bills or payments.
  Data: `GET /banks/:id/plan-summary`.
- Platform: plan editor section "Branches, users and one-time fees"; plan cards show the
  deposit and setup fee.

## Unpaid deposit (2026-12-25)

A branch that is already running but never paid its onboarding deposit (Kittur Hill went live on 30 Nov, before branch deposits existed) is billed like a bill. The user chose this over waiving it or stopping the branch at once.

- **Pay-by date**: `branch_subscriptions."depositDueDate"` (date). Seed 69 sets it to the branch's next bill date for running branches that owe a deposit; the reminder job sets it the same way for any later case (for example a deposit marked unpaid again). It is never moved once set.
- **Reminders**: `BillingReminderService.handleBranchDeposit` runs in the branch loop before the bill reminders. It uses the same stages (7 days, 1 day, on the day, every day after), its own de-duplication columns `depositReminderStage` / `depositReminderSentAt`, and the in-app alert `INAPP_DEPOSIT_REMINDER` (en/kn/hi). The recipients are the same as for bills: branch and head-office users with `billing:read`.
- **Stop**: once the deposit is overdue by the grace days (`BILLING_GRACE_PERIOD_DAYS`, at least one day after the pay-by date), the branch is suspended with `suspendBranchForNonPayment(…, depositOwed)`. The lifecycle note names the deposit, and the alert is `INAPP_DEPOSIT_SUSPENDED`. On-premise is skipped, as for bills.
- **Start again**: recording the rest of the deposit (`recordPayment`, INITIAL_DEPOSIT) marks it collected and restarts a stopped branch unless a bill is overdue too. `settle()` no longer restarts a branch while its deposit is overdue (`branchDepositOverdue`).
- **Screens**: `GET …/subscription/payment-status` returns `deposit: { fee, paid, owed, dueDate, daysUntilDue, overdue, stopOn }` (null when nothing is owed or the branch has not started). The bill card shows **Deposit due** or **Deposit overdue** instead of *Paid up*, with a line giving the amount, pay-by date and stop date; the plan card's red line says *pay ₹X by <date>*. **Pay bill** already offered the deposit.
- **Help**: the billing article has an "Unpaid deposit" section with the Kittur Hill example, in English, Kannada and Hindi.
- **Checks**: API test m49 (20 checks) in QA Deploy Bank 8Y7Q only: nothing owed shows nothing; ₹500 owed with the right dates; a T-1 reminder in Kannada with no repeat; the branch stopped after the due date, with history and an alert naming the deposit; the branch manager refused recording cash; the platform's payment restarts the branch. Screen test s118 (7 checks, English and Kannada, screenshot looked at). Everything was put back.

## Change log

- **2026-12-25**
  - An unpaid onboarding deposit on a running branch is billed like a bill: pay-by date, reminders, automatic stop and restart on payment.

- **2026-12-19**
  - Plans now carry features and a price per frequency.
  - Banks switch plan themselves, either at period end or straight away, with a preview and a double confirmation.
  - Branch plans are retired.
  - New in-app alerts: plan change planned, and plan changed.
  - Feature Access gains the "Off by plan" list.
  - The bank's Billing tab has the "Your plan" card, now in Hindi too.
  - The Help article "Your plan, billing and payment" is rewritten.
  - Negotiated plans get message prices for new banks.
  - Tests: API 48/48 (m24-plans), browser 39/39 in English, Kannada and Hindi (s50-plans).
  - Banks on this plan: a list per plan with status, filters, search and paging. Tests: 33/33 (s51-plan-subs): counts and unpaid amounts match the books, a bank admin is refused, and the screen works in all three languages.

### 2026-12-20
- Plan limits and fees: most branches/users, branch setup fee, onboarding deposit
  (migration 1787470000000-PlanLimitsFees, seed 56 sets the starting values once).
- Fixed (custom) plans keep a set number of included branches and users with extra prices.
- Extra branches billed from their opening day and renewed with the bank's plan.
- Branch form Review step: included / charges to accept / blocked at the limit.
- Deposit collected only when fully paid; amount due shown on the Billing tab.
- Branch Billing tab: read-only "Your bank's plan".
- Fixed: 5 plan messages showed "{1}" instead of the number (placeholders are `{name}`).
- Tests: m25-plan-limits 28/28, m26-lifecycle 25/25.
- Users by level: head-office and per-branch user counts on each plan.
- Paying later: payment terms and extra time with a reason, without ending the subscription
  (migration 1787490000000-PaymentTerms, seed 56 adds 7 messages, in-app alert
  INAPP_PAY_BY_CHANGED). Prepaid credit documented.
- Fixed: switching plan as a bank admin failed with a duplicate bill number (bill numbers
  are now read across all banks).
- Tests: m27-pay-by 28/28.

### 2026-12-20 (later): plans per branch
- Bank onboarding has no plan; each branch picks one when onboarded (migration 1787520000000-BranchPlans, seed 56).
- Existing bank plans end at their period end and convert to branch plans (see "Banks that had a bank plan before").
- Branch onboarding window on the shared modal layout with a richer plan step.
- Branch Billing tab: the branch's own plan card, Pay bill (all six ways to pay), Change plan for head office and the branch manager; Record payment for the platform only.
- Bank Billing: Branch plans overview (plan, next bill, owed, status, Pay bill, Open).
- Branch staff Billing page shows the branch's own plan once it has one.
- Plan editor: per-branch terms only.
- Fixed: "branch manager" for plan changes and payment alerts now means the Branch Manager role, not the manager-picker flag.
- Fixed: a branch checklist showed a green tick next to "No subscription plan assigned yet".
- Branch billing routes (overview, subscription, payment status, plan change, payments, bills) now use the `banks` read permission, so the platform reaches them without a support-access grant; each route still checks who may see or act.
- Tests: m29-branch-plans 46/46, m30-conversion 13/13, s55 screen test 14/14 with screenshots.

### 2026-12-20 (evening): payments and dashboards
- See [payments.md](payments.md): online switch, payments per bill with their mode, branch
  invoices, no grace period by default, billing notice, bank and platform dashboards.
