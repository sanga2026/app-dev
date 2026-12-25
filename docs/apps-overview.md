# The apps (2026-12-25)

Banking OS is delivered as two apps that use one server (`api/`, NestJS) and one
database (PostgreSQL):

| App | Code | Who uses it | Where it runs |
|---|---|---|---|
| **Web app** | `portal/` (Angular) | Platform team, bank head office, branch staff | Any browser; can be installed from Chrome or Edge as a desktop app |
| **Pigmy Collect** | `mobile/pigmy_app/` (Flutter) | Branch Pigmy collectors (agents) | Android and iPhone; a web build is used for testing |

Both apps sign in with the same user accounts and follow the same roles and
permissions. Only one session per user is allowed at a time, so signing in on one
device ends the session on the other. A new device must be approved before
it can sign in, unless the user has no trusted device yet (see `docs/security.md`).

## How customers get it

| Way | What the bank gets | Notes |
|---|---|---|
| **Cloud** (default) | A web address. Staff open it in a browser or install it from Chrome. | We run the server, backups and updates. |
| **Office server** | The same app on a small server in the bank's office. It works without internet inside the office. | Signed licence file, an Updates screen for the bank admin, USB or cloud backups. See `docs/on-premise.md` and `deploy/DEPLOY.md`. |
| **Pigmy Collect** | An Android app (APK or Play Store), an iPhone app (App Store) | It is built with the server address. The agent can change it on the sign-in page. It needs internet (or the office Wi-Fi for an office server). |

Offline in the web app: deposits, repayments, new customers and new accounts can be
saved while the internet is down and are sent when it returns. Everything else says
"Needs internet" (see `docs/offline-mode.md`).

## Web app: three levels

The menu shows only what the user's role allows. Nothing depends on the role's
name, only on its permissions (see `docs/platform-roles.md`).

### Platform (our team)
- **Banks**: onboarding (cloud or office server), deploy and undeploy with reasons,
  a read-only Branches tab, bank admins.
- **Billing overview and Payments**: every bank's and branch's bills and payments
  (cash, UPI, card, net banking through the payment gateway), with invoices.
- **Subscription plans and Offers**: plans set per branch (features, users, prices by
  frequency, deposit) and offers with validity dates and codes.
- **Standard content**: forms and reports (PDF), messages (email, SMS, WhatsApp,
  in-app), number ranges, products, geography, Help articles. Banks can copy these
  but cannot change them.
- **Operations**: system logs, support tickets, access requests (the platform sees
  a bank's data only after the bank approves), chat, office servers, platform roles
  (Owner, Billing, Support).

### Bank (head office)
- **Branches**: onboarding with a plan, checks on every step, the branch's
  number ranges made in the same step.
- **Roles and users**: roles are made by head office and reused by every branch;
  users for head office and branches.
- **Set-up**: account products, custom fields, forms, messages, number ranges,
  bank profile.
- **Seeing every branch**: dashboard, customers, accounts, loans, ledger,
  mostly read-only.
- **Billing**: each branch's plan, bills, due dates and payments; the bank itself
  pays nothing.

### Branch (daily work)
- **Home**: today's figures by product type (Savings & Current, Fixed / Recurring
  Deposit, Pigmy, Loans, Share capital), cash in hand, deposits and withdrawals,
  charts by period, and the **Pigmy collections today** card.
- **Customers, Accounts, Transactions**: KYC, opening accounts, deposits and
  withdrawals, statements and passbooks with PDF preview.
- **Loans**: apply, approve (only if the branch has the money), disburse to savings,
  repay, settle, interest charged every day.
- **Ledger**: all tabs, financial years, adjustments with approval and a preview
  before saving.
- **Investments, Reports, My tasks, Tickets, Billing, Manage users, Branch profile.**

Languages: English, Kannada and Hindi on every screen, message, PDF and Help
article.

## Pigmy Collect: what an agent does

1. **Sign in** with their user ID and password. The first time on a new phone the
   branch approves the phone.
2. **Home**: today's total and how many customers are visited, the customers still
   to visit, this month, the money held, 7-day bars, every agent's share. Quick
   actions: **Collect**, **Sync** (collections waiting on the phone), **Help**.
3. **Customers**: search by name, phone or account number; All / To visit /
   Collected / My customers. A customer of another agent is marked with that
   agent's name.
4. **Collect**: a sheet from the bottom: amount, confirm, then a receipt with the
   balance after. The customer gets an SMS or WhatsApp message if the bank has
   that message switched on.
5. **Collections**: any day's total, the agent's share, each agent's amount, and
   **View collections** (search, dates, Mine / All / one agent).
6. **Profile**: today, this month, my customers; appearance (Light / Dark /
   System) and language; sign out with a confirm.

Every collection is posted at once as a deposit to the customer's Pigmy account,
with a journal entry to the Pigmy deposits head. It shows straight away on the web
app's dashboards, the account's transactions and the ledger.

Who can collect: staff of that branch with the **Pigmy collector** tick on their user
and a role that may take collections. Each Pigmy account must have a collecting
agent, chosen when it is opened and changed in Edit account (the old agent stays
in the history).

Look: a dark blue top with the big figure and a white sheet that slides up over
it, in the web app's blue and white. Every list loads 10 at a time, newest first.
Pull down to refresh.

Full details, server routes and every round of changes: `docs/pigmy-app.md`.
Build and server address: `mobile/pigmy_app/README.md`.

## Where to read more

| Area | Notes |
|---|---|
| Banks and branches | `docs/bank-and-branch.md` |
| Customers | `docs/customers.md` |
| Accounts and transactions | `docs/accounts-and-transactions.md` |
| Loans interest | `docs/loan-interest.md` |
| Ledger adjustments | `docs/ledger-adjustments.md` |
| Dashboards | `docs/dashboard-figures.md` |
| Plans, bills, payments | `docs/plans.md`, `docs/payments.md`, `docs/offers.md` |
| Forms and reports, messages | `docs/forms-and-reports.md`, `docs/messages.md` |
| Number ranges, custom fields | `docs/number-ranges.md`, `docs/custom-fields.md` |
| Security, roles, support access | `docs/security.md`, `docs/platform-roles.md`, `docs/support-access.md` |
| Offline, office server | `docs/offline-mode.md`, `docs/on-premise.md`, `deploy/DEPLOY.md` |
| Logs, tickets, chat | `docs/system-logs.md`, `docs/support-tickets.md`, `docs/chat.md` |
| Help articles | `docs/help-articles.md` |
| Pigmy Collect | `docs/pigmy-app.md` |
