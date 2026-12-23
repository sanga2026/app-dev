# Custom fields

A bank adds its own fields to its records without any code change. The fields
belong to that bank only: every branch of the bank gets them, other banks never
see them.

## Where

| Record type (tab) | Asked when | Shown and edited on | Stored in |
|---|---|---|---|
| Customers | Onboard customer window | Customer page, "Custom fields" card | `customers.metadata` |
| Deposit accounts | Open account window (savings, current, FD, RD …) | Account page, "Custom fields" card | `accounts."customFields"` |
| Loans | Apply for loan (customer page and Manage Loans) | Loan application page and loan account page | `loan_applications."customFields"` |
| Staff users | Add user window | User page, "Custom fields" card | `users."customFields"` |

The section is always headed **Custom fields**, so it is never mixed up with the
standard fields the platform delivers.

The section only appears when the bank has at least one **active** field for
that record type. With none (never added, or all switched off) there is no
section, no heading and no empty space, on the pages and in the create windows.
The customer onboarding window then skips its Custom fields step.

## Field types

Text (up to 255), Long text (up to 2000), Number, Yes/No, Date, Dropdown,
Multi-choice dropdown, Email, Phone. Dropdowns need 1 to 100 choices. Each field
can be required or optional, can carry a help line under it, and has a position
number for its order.

## Who can do what

- **Bank admin:** adds, edits, switches off and deletes fields
  (Admin → Custom Fields, one tab per record type).
- **Branch staff:** read the field list so their forms show the fields; fill and
  change values with the same permission they need to edit the record itself
  (customer, account, loan, user).
- A field still holding values can't be deleted; switch it off instead.
- A switched-off field keeps its stored values (shown as "switched off" on the
  card) but can't be given a new value.

## Server rules

- Create (`cleanForCreate`): unknown keys refused, required fields checked,
  each value checked against its type.
- Edit (`mergeAndValidate`): only the keys sent are checked; an empty value
  clears the key; required fields are checked on the merged result.
- Values are tidied: trimmed text, numbers stored as numbers, email in lower case.
- Closed deposit accounts can't be changed. Closed loans can (for records).

## API

| Route | Permission |
|---|---|
| `GET/POST/PATCH/DELETE /custom-fields…` (definitions) | `custom-fields` |
| `PATCH /banks/:bankId/customers/:id` with `metadata` | customers update |
| `PATCH /banks/:bankId/branches/:branchId/customers/:customerId/accounts/:accountId/custom-fields` `{ values }` | accounting update |
| `PATCH /maker-checker/application/:id/custom-fields` `{ values }` | loans update |
| `PATCH /users/:id/custom-fields` `{ values }` | users update |

Create routes take `customFields` (accounts, loan applications, users) or
`metadata` (customers).

## Change log

- **2026-12-20** — Custom fields extended from customers to deposit accounts,
  loans and staff users; new types Long text, Multi-choice, Email, Phone; help
  text; delete guard per record type. Migration `1787530000000-CustomFieldsEverywhere`,
  seed batch 35 (4 messages, en/kn/hi).
  Tests: API 42/42 (types, bank-only scope, branch scope, required/switched-off,
  unknown fields refused, delete guard); screens 31/31 (admin tabs, every card,
  open-account and apply-loan windows, Kannada and Hindi).
- **2026-12-20 (later)** — Section hidden unless the bank has an active field
  for that record type (switched-off-only fields no longer show a card); host
  tags hidden too so no gap is left. Screen test 16/16 (no fields, one active
  field, field switched off; customer, account, loan, user pages and the Open
  Account window).
