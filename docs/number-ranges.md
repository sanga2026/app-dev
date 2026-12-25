# Number ranges

## 2026-12-25: one set of number series per branch

**What.** Every branch has its own number series for customers, every account kind, loan applications, loan accounts, ledger entries (JV), voucher requests (VR), ledger adjustments (ADJ) and investments (INV). A number is built as `prefix - branch code part - year - running number`, for example `CUS-003-000001`, `SB-003-000001` and `JV-003-2026-000001`. Head office keeps its own rows (`branchId` null): branch codes, and numbers for entries made at head office.

**Where.**
- API: `api/src/modules/number-ranges/number-series.service.ts` issues the numbers. `number-range.service.ts` has the list, setup, edit and preview logic. The migration is `1787660000000-BranchNumberRanges` (adds branchId, showBranch, showYear, resetEachYear and lastYear, plus partial unique indexes).
- Routes:
  - `GET /number-ranges/branch/:branchId?bankId=` lists a branch's series.
  - `POST /number-ranges/branch/:branchId/setup` creates the missing series.
  - `GET /number-ranges/head-office?bankId=` lists head office's series.
  - `GET /number-ranges/next` previews the next number and never uses one up.
  - `PATCH /number-ranges/:id` edits a series.
- Branch onboarding: `setupNumberRanges` (default true) creates every series in the same step. If that fails, the branch is still created; the failure is logged and the checklist item `NUMBER_RANGES` lists what is missing.
- Seed `64-branch-number-ranges.seed.ts` holds the messages (en/kn/hi) and creates the missing series for every existing branch. On the first run it made 66,224 series for 5,091 branches.
- Portal:
  - The shared component `app-branch-number-ranges` shows the cards and the Edit window, with a live preview that follows the API's own number rule.
  - The `/number-ranges` page: a branch user sees their own branch, head office gets a branch picker with Head office as the default, and the platform keeps the old all-banks list.
  - The "Number ranges" tab on the branch page is shown to anyone with `number-ranges` read.

**Rules.**
- How a number is issued:
  - The issuer locks the row and skips any number already present in the target table.
  - It refuses if the series is switched off (`SERIES_OFF`) or used up (`LIMIT_REACHED`).
  - Yearly series keep a separate counter for each financial year (April start) in `metadata.years`.
- What an edit may change:
  - The next number can only go up (`NEXT_TOO_LOW`). The last number must stay above the numbers already issued (`END_TOO_LOW`).
  - Prefixes use letters and digits only (`PREFIX_LETTERS`). The separator is one of `- / . _` or none.
  - If the branch code is hidden, no other branch may use the same prefix for the same kind (`PREFIX_CLASH`).
- Who may edit:
  - Branch users may edit only their own branch's rows (`OTHER_BRANCH`). They cannot open head office's list (`HEAD_OFFICE_ONLY`).
  - The Branch Manager role now has number-ranges read/create/update. Staff stay read-only.
- Old bank-wide rows stay in the database for history but are hidden from the cards. Numbers already given never change.

**Not changed.** These numbers keep their existing rules:
- the daily journal docNo;
- head request (HR) numbers at bank level;
- subscription bill numbers;
- random TXN/TRF transaction references.

**Checks.**
- API test m42: every check passed. It covered:
  - the list and next numbers;
  - the preview using nothing up;
  - the next number unable to go back, and the clash rule;
  - prefix letters only;
  - another branch's series refused with 403, head office's list refused for branch users, and staff refused with 403;
  - an edit that worked, and running setup again.
- The issuer was run in a transaction that was rolled back. It gave CUS-003-000001 then 000002, SB, PG, LN and LAC numbers, JV-003-2026-000001, and for a February 2026 date JV-003-2025-000001.
- Screen test s112: every check passed. It covered Meena's cards, the Edit window preview and the prefix error, Kannada, and the head-office picker choosing a branch.
- The users API test m41 still passes.
