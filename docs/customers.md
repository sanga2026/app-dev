# Customers

One person is one customer in the bank: one CIF, every account and loan under
that record. Branch staff add customers; head office sees every branch's
customers on its own Customers page; the platform never sees them without an
approved support grant.

## 2026-12-25: customer management screens and add-customer checks

### Screens

- **Count cards** (shared `app-customer-count-cards`): All customers, Active,
  KYC pending, Inactive, Blocked (blacklisted or locked). A card sets the
  Status / KYC / Blocked filters; All customers clears them. Used on:
  - the branch page `/branch/customers`;
  - head office's `/customers` (whole bank, or the picked branch; not for the platform);
  - a branch's Customers tab on head office's branch page.
- Filters have captions (**Status**, **KYC**, plus **Bank** / **Branch** where
  they show). The Blocked card shows a "Blocked only" chip. All filters sit in
  the address (`status`, `kycStatus`, `flag`) so back and refresh keep them.
- Rows show "Joined {date}". The empty message says "No customers match these
  filters." when a filter is on.
- The branch tab gained the Status filter it was missing.

### Add-customer window (Onboard New Customer)

- **Next on Identity & KYC** posts `governmentId` and `panNumber` to
  `POST banks/:bankId/branches/:branchId/customers/onboard-check`. A clash is
  shown in red under the box and the window stays on the step:
  - `ID_TAKEN_HERE` / `PAN_TAKEN_HERE`: at this branch; names the CIF.
  - `ID_TAKEN_OTHER_BRANCH` / `PAN_TAKEN_OTHER_BRANCH`: names the branch only,
    never another branch's CIF.
  - `ID_TAKEN_DELETED` / `PAN_TAKEN_DELETED`: a deleted customer still holds the number.
- **Next on Contact & Address** posts the phone. Other customers on the same
  number give an amber note (`PHONE_SHARED`, with the count), not a block:
  families in villages share phones. Next again with the same number goes on.
  Phones are compared on the last 10 digits, because older records were saved
  without +91.
- **Create** and **Edit** (PAN) run the same check (`identityConflicts()`), so a
  direct call can't skip it. A refused Create returns 409 with `field`; the
  window goes back to Identity & KYC and marks the box. Before this, re-adding
  someone whose ID was on a deleted customer at the same branch hit the
  database's unique key and came back as a general "onboarding failed" error.
- If the check call fails (offline, network), the window goes on; the server
  checks again at Create, or when the offline queue syncs.

### API

| Route | Permission | Scope |
|---|---|---|
| `POST banks/:bankId/branches/:branchId/customers/onboard-check` | customers:create | that branch (`assertBranchAccess`) |
| `GET banks/:bankId/branches/:branchId/customers/counts` | customers:read | that branch |
| `GET customers/counts?branchId=` | customers:read | head office only (`assertBankOrPlatformStaff`; needs a bank) |
| `flag=BLOCKED` on both customer list routes | customers:read | as the list |

Messages (en/kn/hi): seed `67-customer-onboarding-checks.seed.ts`. They're
translated per request with `X-Language`.

Rows are separated per bank by row-level security, so a branch user's query
already sees the whole bank's customers for the repeat check. No yes/no
function was needed (unlike `email_in_use` for users).

### Geography seed fix (found while testing)

`02-countries` and `03-india-states` re-added every country and state that
was missing on each `npm run seed`. That undid the "India → Karnataka only"
clean-up, and added a second Karnataka (`IN-KA`) next to the kept one (`KA`).
Both seeds now run only when their table is empty (first install). The 16
countries and 36 states they had brought back were removed. None had districts
under them. Countries 1, states 1 again.

### Checks

- API `m47-customer-onboard`: 31 checks, all passed. It covered:
  - counts against the DB, and the Blocked, Inactive and KYC pending filters;
  - an ID here (any case), naming the CIF;
  - an ID at another branch, naming the branch only;
  - a deleted customer's ID; a new ID passing;
  - a shared phone giving a note with the count, and a new phone giving none;
  - the messages in kn and hi;
  - Fort's manager refused another branch's check and counts, and head office counts;
  - over-long input giving 400;
  - Create with a used ID giving 409 `field=governmentId` with nothing created;
  - in the QA test bank: a PAN repeat on check and on Create (409 `field=panNumber`),
    head office counts, and a deleted customer's ID and PAN still being caught.
- Screen `s116-customers-ui` as Meena at Fort: 25 checks, all passed. It covered:
  - the five cards, with the All count against the DB, the captions and the Joined date;
  - the Inactive card (filtered empty text, address, ring), the Blocked chip,
    and All bringing the rows back;
  - the phone note that stays on the step, then Next going on;
  - the used Aadhaar marked with its CIF, and editing clearing the mark;
  - the Kannada cards;
  - no customer created.
