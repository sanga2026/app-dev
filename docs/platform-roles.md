# Platform roles

The platform team (people with no bank and no branch) has three standard roles.
None of them is ever offered to a bank, and only a Platform Owner can create,
change, reset, suspend or delete an account holding one.

| | Platform Owner | Platform Billing | Platform Support |
|---|---|---|---|
| Banks list and bank pages | Change | View | View |
| Bank's billing tab, bills, payments, refunds | Yes | Yes | No |
| Billing overview, Payments, revenue on the dashboard | Yes | Yes | No |
| Record cash payments, refunds, pay-by dates, reminders | Yes | Yes | No |
| Subscription plans | Change | View | No |
| Promotions | Change | Change | No |
| Tickets | Full | Read and reply | Full (gets assigned work) |
| System logs | Full | No | Read, assign, resolve |
| Shared set-up (geography, master data, custom fields …) | Change | No | Change (chart of accounts view only) |
| Forms, communication templates, help articles | Change | No (help: read) | View |
| Users, roles, platform settings, system jobs | Yes | No | No |
| Chat | Yes | Yes | Yes |
| A bank's customers, accounts, loans, ledger, reports | No | No | No |

No platform role can see a bank's customers, accounts, loans, ledger or reports.
That is enforced three times: the role's permissions say no access, the
database's row-level security hides the rows, and the bank's own data is only
reachable through a support request the bank approves (support access).

## How the money wall works

Every route that shows or changes money carries `@PlatformMoney('read' | 'update')`
(`api/src/common/decorators/platform-money.decorator.ts`). For a platform user
the guard then requires the `platform-billing` permission and nothing else:

- without it the answer is 403 `PERMISSIONS.PLATFORM_BILLING_ONLY`, and the
  refusal goes to System Logs;
- with it the route is allowed even though the role can only view banks, so a
  billing clerk can record a payment but cannot edit, suspend or delete a bank.

Bank and branch users are not affected: they keep seeing and paying their own
bills through their usual permissions.

Marked routes: the bank's `subscription*` routes, `billing-overview`,
`platform-revenue-trend`, `branch-billing-mode`, `plan-summary`, the branch
`billing/overview` and `subscription*` routes, `platform-payments/*` and the
`pay-online` routes. The billing reminder job routes now need
`platform-billing` instead of `system-jobs`.

The dashboard's revenue card, revenue chart, "banks awaiting their initial
deposit" card and the bank page's billing tab are hidden for roles without it,
and the platform pulse API leaves revenue out (`revenue: null`).

## Chat

- Bank staff can write to Platform Support and Platform Billing, not to the owner.
- Platform staff can start a chat with any bank admin or branch manager (for
  support and payment follow-ups) and see each person's bank. Other bank staff
  appear only once they have written in. Customers never appear.
- People already chatting with you are listed first.

## Code

- Role list: `PLATFORM_ROLE_TYPES` / `isPlatformRoleType()` in
  `api/src/common/utils/role-hierarchy.util.ts`; every "only the owner may
  touch a platform account" rule in the users module uses it.
- Roles: `api/src/database/seeds/05-system-roles.seed.ts` (`NAV_BILLING`,
  `NAV_SUPPORT`). Run `npm run seed` to apply.
- Portal: `platform-billing` permission row in `role.model.ts`; billing pages'
  routes need it; dashboard `canSeeMoney()`; bank page `hidesMoney()`.

## Tests (2026-12-21)

- API, `m36-platform-roles`: 61/61 — billing opens every money route and records
  payments but can't edit banks, create plans or users, or open customers;
  support is refused every money route and sees banks, tickets and logs; owner
  unchanged; branch manager still sees and pays own bills and can't create a
  billing account; chat reach both ways.
- Screens, `s67-platform-roles-ui`: 16/16 — sidebars, dashboard cards, bank
  page tabs, Billing overview blocked for support.
- Regression: chat 50/50, users scope 18/18, branch plans 46/46, support access 46/46.

QA logins (password `Regress@2026`): `qa-billing@kittur-reg.test` (Platform
Billing), `qa-support2@kittur-reg.test` (Platform Support).
