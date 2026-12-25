# Accounts and Transactions

## 25 Dec 2026: count cards, totals, Open Account checks

### Screens
- **Branch Accounts** (`/branch/accounts`, `features/branch/branch-accounts`):
  - Seven count cards (shared `shared/components/accounts/account-count-cards`):
    All accounts, Active, Maturing in 30 days, Dormant (DORMANT + INOPERATIVE),
    Frozen or blocked (FROZEN, BLOCKED, UNDER_LITIGATION), NPA and Closed.
  - A card sets `status` or `flag` (kept in the address). The cards follow the
    Account type filter but not the card or the search.
  - Filters have captions (Account type, Status). A flag shows as a chip with ✕.
    The empty text tells you when it is the filters that hide everything.
    `hasMore` now also stops at the total.
- **Branch Transactions** (`/branch/transactions`, also a branch's tab at head office):
  - Five cards (shared `transaction-summary-cards`): All entries, Deposits,
    Withdrawals, Net, Reversed.
  - Totals follow the Period, Channel, Account type and search, but not Type or the card.
  - Deposits = `type=CREDIT&flag=CLEAN`, Withdrawals = `DEBIT&CLEAN`, and
    Reversed = `flag=REVERSED`, which means the reversed entry or the entry that
    reversed it. Reversal pairs are left out of the deposit and withdrawal totals,
    so a corrected mistake never counts twice.
  - New filters: Channel and Account type. The type options read
    "Deposits (credit)" and "Withdrawals (debit)". The PDF takes the same filters.
- **Head office Accounting** (`/accounting`, `features/global-accounting`): the same
  cards on each tab.
  - Bank-wide by default, or for one branch when the branch filter is set.
  - The platform sees cards only after picking a bank under a support grant.
  - When embedded in a branch's page, it uses that branch's routes.
- **Open Account window** (`customer-accounts` component, standalone or on a customer's page):
  - `POST …/accounts/open-check` runs when the customer is picked (or as the window
    opens on a customer's page) and again when the product is picked.
  - Red messages appear under the customer (KYC not verified, blacklisted, locked,
    inactive) or under the product (already has an active account on it, naming
    it; senior-citizen only; NRI only; disabled).
  - An amber note gives the product's minimum opening deposit.
  - **Open Account** stays off while there is a red message. If the check can't be
    made (offline), nothing shows and Save decides.

### API
| Route | Permission | Scope |
|---|---|---|
| `GET /banks/:b/branches/:br/accounts/counts?accountType=` | accounting:read | assertBranchAccess |
| `POST /banks/:b/branches/:br/accounts/open-check {customerId, productId?}` | accounting:create | assertScope + customer in branch |
| `GET /banks/:b/branches/:br/transactions/summary?search&dateFrom&dateTo&channel&accountType` | accounting:read | assertBranchAccess |
| `GET /accounts/counts?bankId&branchId&accountType` | accounting:read | bank or platform staff; platform needs grant; branchId must be a UUID |
| `GET /transactions/summary?…` | accounting:read | same |

- List routes and PDF exports gained new filters:
  - `flag` on accounts (DORMANT, RESTRICTED, MATURING);
  - `flag` (CLEAN, REVERSED), `channel` and `accountType` on transactions.
  - Unknown flag values are ignored.
- MATURING means ACTIVE with `maturityDate` from the working date (BusinessClock)
  up to 30 days on.
- Transaction filters live in one place: `AccountsService.applyTxnFilters()`,
  shared by the lists, the PDFs and the totals.
- **Gap closed:** `create()` now refuses a blacklisted, locked or inactive customer
  (`ACCOUNTS.CUSTOMER_BLACKLISTED / _LOCKED / _INACTIVE`, field `customer`).
  Before this, only KYC was checked.
- Messages in en/kn/hi are in seed `68-account-opening-checks`:
  the three above, `ACCOUNTS.OPENING_MINIMUM_NOTE` and `COMMON.INVALID_ID`.
  Existing codes (KYC, duplicate, senior, NRI, disabled) already had kn/hi.

### Help
- `open-account` is now "Accounts and opening an account", covering the cards,
  the steps and the checks, with the Basavva SB001011 example.
- `transactions-list` is now "Transactions: totals and filters".
- Both have en/kn/hi in `bodyI18n`; their old entries in `51-help-articles.translations.ts`
  were removed.

### Checks
- API `m48-accounts-txns`: 41 checks, all passed. It covered:
  - Fort counts against the DB, every card filter's total, and counts following the Type filter;
  - this month's totals against the DB to the paisa, the Deposits and Reversed
    list counts matching the cards, the channel filter on totals and list, and a
    bad date giving 400;
  - open-check:
    - a verified customer passing;
    - a duplicate product naming the account;
    - an unknown or bad customer giving 404/400;
    - nothing created;
  - Fort's manager refused another branch's counts, totals and check, and the head office routes;
  - in the QA test bank: head office counts and totals against the DB, a bad branchId giving 400;
    KYC pending, blacklisted, locked and inactive caught in the window (kn/hi messages);
    Save refused with the same message and no account created.
- Screen `s117-accounts-txns-ui` as Meena at Fort: 26 checks, all passed. It covered:
  - seven cards, the All count against the DB, the captions;
  - the Closed card listing 9, kept in the address and ringed;
  - the Dormant chip and its empty text; All bringing the rows back;
  - Open Account: picking the customer, then the product they already hold,
    shows the red message naming SB001011 with Save off;
  - Transactions: the cards, captions, the Deposits card listing only deposits,
    and the Reversed chip;
  - Kannada; no account created.
