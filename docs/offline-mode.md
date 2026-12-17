# Offline mode — plan and progress

Branches with unreliable internet can keep serving members during an outage,
and everything taken offline is sent to the server automatically once the
connection returns.

This file is the single place that tracks what offline mode does, the rules it
follows, and what has been built and tested. Update it with every change.

---

## The rule everything follows

While a PC is offline it cannot know what other PCs did to the same account.

- **Money coming in is safe.** Two deposits taken on two PCs simply both land.
- **Money going out is not.** Two withdrawals against the same balance can
  pay out money that is not there.

So offline mode accepts **money coming in only**. Withdrawals, transfers, loan
payouts, approvals, ledger vouchers, day close and reports wait for the
connection.

## How it works: the normal screens, offline

There is no separate offline page. Staff keep using the **normal screens**:
the dashboard buttons, the customer and account pages, the loan window. While
the line is down, each action either **works and is saved on this computer**,
or is **dimmed with "Needs internet"**.

| Action | Offline | What happens |
|---|---|---|
| Deposit / pigmy collection (dashboard **Credit**, account page **Credit**) | Works | Saved with a temporary receipt; posted when the line returns, dated the day it was taken |
| Loan repayment (loan account → **Settle loan**) | Part repayment only | The loan window shows a simple "amount received" form. Closing the loan, interest-only and principal-only payments need the internet, because the payoff figures can't be worked out on the PC |
| New customer (dashboard **New Customer**, Customers page) | Works | The normal onboarding form; saved with a temporary receipt, created when the line returns. Documents are added afterwards (the documents box says so) |
| Open an account (dashboard **Open Account**, customer page) | Works | Also for a customer added offline. The account number is given when the line returns |
| Deposit into an account opened offline | Works | Posted straight after the account is created |
| Find a customer, see a customer's accounts | Works | From the branch's customer and account list saved on the PC; balances are "as of" when they were saved |
| Pages already opened on this PC | Readable | The last copy saved on this PC is shown |
| Withdrawal (**Debit**) | Refused | The window says "Withdrawals need an internet connection…" and **Confirm Debit** is disabled |
| Transfer, close / renew an account, close a deposit, edit loan terms or account settings | Dimmed | Clicking shows "Needs internet" |
| Anything else that saves | Refused | The screen shows "This needs an internet connection. Please try again when the connection returns." |
| A page never opened on this PC | Not shown | "This page was not opened on this computer while online, so it can't be shown without the internet." |

Still to come (only if banks ask): small offline withdrawals with a manager
PIN, and unlocking with a PIN for long outages. Today a person who signed in
on this PC before the outage carries on; a new sign-in needs the internet.

### How it is built
- The app's HTTP interceptor is the gateway. Online, it saves the answer to
  every successful read (`GET`) on the PC, for the pass holder only. Offline,
  it answers reads from the saved branch list or the saved copy, and turns the
  supported saves into offline entries. Everything else gets a "needs internet"
  error that the screen shows like any other error.
- Things created offline get a temporary id (`off_…`) so the screens can show
  them and open an account for a customer added offline. Each entry records
  what it depends on, and the server links them up in order.
- At sign-in, the PC also fetches in the background the look-up lists the
  forms need (genders, marital status, categories, occupations, document
  types, countries, states and towns, account products, custom fields), so the
  new-customer and new-account forms work offline even if nobody opened them
  that day. At most every 12 hours per person. Village lists are saved only
  when a town's villages are opened online; offline the village box stays
  empty (it is optional).

## How an offline entry becomes a real posting

1. Staff save the action in the normal screen. It is kept on the PC with a
   temporary receipt number and the real date and time.
2. When the connection returns, the PC sends each waiting entry, one at a time,
   oldest first: customers before their accounts, accounts before their
   deposits.
3. Money is posted **dated the day it was really taken**, using the same
   back-dating rules as the working-date feature. Customers and accounts are
   created through the same checks as the online forms (duplicate checks, the
   product's minimum opening deposit, nominee rules, and so on).
4. Each entry ends in one of three states:
   - **Posted / created** — done. Money entries carry the receipt number on
     the transaction; new customers and accounts show their real number in the
     entries list ("created as CUS001009").
   - **Needs review** — the server could not do it as taken (for example a
     closed account, a duplicate account, a form the server rejects). It goes
     on the branch manager's review list with the reason.
   - **Rejected** — a manager decided it should not go in, with a reason.
5. If something arrives before the record it needs (an account before its new
   customer), it waits. As soon as that record is created, the server posts
   the waiting entries by itself.
6. Sending is safe to repeat: each entry carries its own ID, so it can never be
   posted or created twice.

### Manager review
A branch manager (or anyone with the right permission) sees the entries that
need review (the strip says how many, with **Review now**) and can:
- **Post it today / Create now** — needs the same permission as taking it
  (Accounting → Create, Loans → Repay, or Customers → Create). Creating a
  customer or account this way also posts whatever was waiting for it.
- **Reject it** — with a reason (needs Accounting → Reverse). For money, the
  member's cash must then be returned or re-entered by hand.

## Safety

- Only the signed-in person's own branch is saved on the PC, and only for
  staff who hold an offline pass.
- The saved customer list and page copies are encrypted with a key that never
  leaves the browser (it can't be read out, only used). They are erased at
  sign-out, and when a different person signs in on the PC.
- **Waiting entries are kept** across sign-out and restarts: they are cash or
  forms already taken. They are sent the next time the same person signs in.
  Another person signing in sees that entries are waiting, but they are never
  sent under someone else's sign-in.
- Posted or rejected entries stay on the PC for 7 days so a receipt can be
  printed again.
- Documents are never stored on the PC and can't be uploaded offline.
- An entry taken more than `OFFLINE_MAX_DAYS` days ago (default 3), or dated in
  the future, goes to review instead of posting.
- Each bank can switch offline work off (Feature access → Offline counter).

## Who may work offline: the offline pass

Signing in needs the internet, so the PC keeps an **offline pass**. It is saved
at every sign-in (and refreshed every 30 minutes while online) for branch staff
whose role can take deposits (Accounting → Create), loan repayments (Loans →
Repay) or add customers (Customers → Create), when the bank has the feature on.
It says who the person is, their branch and what they may do, and lasts
`OFFLINE_MAX_DAYS` (3 by default).

- If the sign-in runs out while offline, the person keeps working on the PC.
- With no internet, the sign-in page offers **Continue working offline** to the
  person who holds the pass on this PC.
- When the line returns the entries are sent with the person's sign-in; if it
  has run out, the strip asks them to sign in again. Nothing is dropped.

## Messages staff see

English wording below; Kannada and Hindi are in the portal's translation files
under `OFFLINE.*`.

| When | Where | Message |
|---|---|---|
| Offline, may work offline | Strip at the top of every page | "No internet connection. Keep working: deposits, pigmy, loan repayments, new customers and new accounts are saved on this computer and sent automatically when the connection returns. Withdrawals, transfers and changes need the internet." + **Waiting entries (3)** |
| Offline, no offline pass | Strip | "You can look at pages already opened on this computer. Changes can't be saved until the connection returns." |
| Something saved offline | Pop-up note | "Saved on this computer. Deposit saved with temporary receipt OFF-…. It will be posted when the connection returns." (or "New customer… The customer number is given when the connection returns.", "New account… The account number is given…") |
| Deposit saved offline | Credit window | "Saved on this computer (no internet). Temporary receipt OFF-…. It will be posted to the account automatically when the connection returns, dated today." + **Print receipt** |
| Withdrawal offline | Debit window | "Withdrawals need an internet connection, so the same balance can never be paid out twice. Deposits can still be taken." |
| Loan offline | Loan window | "No internet: part repayment only. The amount is saved on this computer and posted to the loan when the connection returns. Closing the loan, interest-only and principal-only payments need the internet." |
| New customer offline | Documents box | "No internet: documents can be added from the customer's page once the connection returns." |
| A dimmed button | Pop-up note | "Needs internet. This needs an internet connection. Please try again when the connection returns." |
| Page not saved on this PC | The page's error | "This page was not opened on this computer while online, so it can't be shown without the internet." |
| Sign-in page, offline | Sign-in page | "Signing in needs a connection. Tara can keep working offline on this computer." + **Continue working offline**; without a pass: "Offline work is only possible on a computer where you signed in while online." |
| Connection back, sending | Strip | "Connection is back. Sending entries taken offline (3)…" |
| All sent | Strip | "All offline entries are sent and posted to members' accounts (3)." |
| Some need review | Strip | "Offline entries sent. Posted: 2. Waiting for a manager's review: 1." + **See entries** |
| Manager, entries in review | Strip | "Offline entries are waiting for a manager's review (2)." + **Review now** |
| Sign-in ran out | Strip / sign-in page | "Entries taken offline are waiting on this computer (3). Sign in again to send them." |
| Another person's entries on this PC | Strip | "Entries taken on this computer by another staff member are waiting (1). They will be sent when that person signs in here." |
| Server refused an entry | Strip | "Offline entries that could not be sent: 1. Their cash was taken, so please check them." + **See why** |
| Server busy | Strip | "The server is busy. The waiting entries (3) will be sent again in a minute." |
| Offline limit passed | Any save | "The offline limit has run out. Connect to the internet to continue." |

**Waiting entries** (from the strip) opens the list of everything taken on
this PC: state, receipt number, amount, the number a customer or account was
created as, **Reprint**, **Save list as PDF** (prints the list; choose "Save as PDF" to keep a copy on a USB stick)
and **Send now**. Managers also get the **Review** tab there.

## The receipt the member gets

Printed from the Credit window after saving (and reprinted from **Waiting
entries**): bank and branch name, type (deposit / pigmy / loan repayment / new
customer / new account), temporary receipt number, date and time taken,
account, member's name, who received it, the amount, and member / staff
signature lines. The footer tells the member what happens next:

> Received while the branch was offline. It will be posted to your account as
> soon as the connection returns. Keep this receipt until it shows on your
> passbook or statement.

For a new customer or account: "Saved without internet. It will be created
when the connection returns, and the final number given then." A reprint after
posting shows the real number or "Posted to your account on 16 Dec 2026."
The temporary number is kept on the real transaction (reference, and the note
"Offline receipt OFF-…, taken 16 Dec 2026, 1:17 pm"), so the slip can always
be matched to the passbook line.

## What to tell members and the bank

Written for: bank management, to share with branch staff and members.

> **When the internet is down, your branch keeps working.** Deposits, pigmy
> collections and loan repayments are still accepted, and new members can be
> registered and new accounts opened. You get a printed receipt with a
> temporary number straight away. Everything is sent automatically as soon as
> the branch is back online — payments are dated the day you paid, so your
> interest is not affected, and new members and accounts get their final
> numbers then. Withdrawals and transfers wait for the connection, so your
> balance can never be paid out twice. If anything needs checking, the branch
> manager reviews it; keep your receipt until the payment shows on your
> passbook.

---

## Progress

### Phase 1 (offline in the normal screens)
- [x] API: `offline_entries` table (migration + row-level security)
- [x] API: branch snapshot (customers, accounts, loans)
- [x] API: sync deposit / repayment / new customer / account opening; idempotent; money posted on the day taken
- [x] API: dependencies (account for an offline customer, deposit into an offline account), released automatically
- [x] API: review list, post today / create now, reject
- [x] API: per-bank feature switch `offline-counter`, setting `OFFLINE_MAX_DAYS`
- [x] Portal: interceptor gateway — saved reads, offline saves, "needs internet" refusals
- [x] Portal: strip at the top, pop-up notes, waiting-entries list, manager review
- [x] Portal: Credit/Debit window, loan window, onboarding form, account form, dimmed buttons
- [x] Portal: look-up lists fetched at sign-in for the offline forms
- [x] Portal: works after a reload with no internet (installed app); "Continue working offline" on the sign-in page
- [x] Translations: English, Kannada, Hindi
- [x] Tests: API sync rules; screen test of an offline day in the normal screens
- [x] DEPLOY.md / handover notes
- [ ] Try it on a real branch PC: installed app, real printer, Wi-Fi pulled out

### Where the code is
- API: `api/src/modules/offline-sync/` (controller, service, entity, DTOs);
  migrations `1787310000000-AddOfflineEntries`, `1787320000000-OfflineEntriesRecords`;
  messages in seed batch 25.
- Portal: `portal/src/app/core/offline/` (storage, encryption, the offline
  gateway, sending); `core/interceptors/api.interceptor.ts` (hands requests to
  it); `shared/components/offline-banner/` (the strip),
  `shared/components/offline-entries-panel/` (waiting entries + review),
  `shared/directives/needs-internet.directive.ts` (dims a button offline).

### Change log
- 2026-12-16 — Plan written.
- 2026-12-16 — API built: `offline_entries` table (migration 1787310000000, tier A RLS),
  `OfflineSyncModule` under `/banks/:bankId/branches/:branchId/offline` (snapshot,
  `PUT entries/deposit/:id`, `PUT entries/repayment/:id`, `POST entries/outcomes`,
  `GET entries`, `POST entries/:id/post-today`, `POST entries/:id/reject`), feature switch
  `offline-counter`, 13 messages in en/kn/hi (seed batch 25).
  - Each posting runs in an explicit SAVEPOINT inside the request's transaction.
    typeorm-transactional's `Propagation.NESTED` was tried first and is wrong here:
    it opens a separate transaction on another connection, without the request's
    tenant settings, so row-level security hid the branch ("Branch was not found").
  - Back-dating keeps the working-date rule: an entry dated yesterday on an account
    that already has entries today goes to review (`WORKING_DATE.ACCOUNT_HAS_LATER_ENTRIES`),
    because posting it would rewrite today's statement lines. "Post today" settles it.
  - API test `offline-api.mjs` (scratchpad): 36 checks, all pass — posting today and
    yesterday, double and simultaneous sends post once, review reasons in Kannada,
    loan repayment, reject/post-today, permissions, other-branch access.
- 2026-12-16 — Portal built.
  - Offline counter at `/offline-counter`. It has three tabs: take money in,
    entries on this computer (with reprint and save-as-PDF list), and review for
    managers while online.
  - The banner on every page, the sign-in page notice, and the blocking
    "Connection lost" box now hidden for staff holding a valid offline pass.
  - About 110 new messages in en/kn/hi.
  - Waiting entries and the encrypted member list live in IndexedDB
    (`banking-offline`). The key for the list is kept in sessionStorage. The
    offline pass is in localStorage.
  - Sending uses `fetch` rather than the app's HTTP interceptor. The
    interceptor would sign the person out on an expired sign-in and refuses
    every call while offline.
  - Fixed during testing: after a reload, the sending check ran before the
    saved entries were read from disk. It looked like nothing was waiting and
    the "sign in again" message never showed. Entries now load first.
  - Screen test `s12-offline.mjs` (scratchpad): 53 checks, all pass. It runs a
    full offline day on the production build:
    - the pass is saved at sign-in, and the member list is unreadable on disk;
    - the banner appears and the blocking box does not;
    - deposit, pigmy collection and loan repayment are taken offline, and
      nothing reaches the server;
    - a reload with no internet still opens the counter with all 3 entries
      waiting;
    - when the line returns, all post: savings +₹1,234.50, pigmy +₹50, loan
      −₹100, each with the receipt number on the transaction;
    - a typed wrong account goes to review, and the manager rejects it with
      a reason;
    - after the sign-in runs out, it asks to sign in again;
    - another staff member on the same PC is told the entries are waiting,
      but they are not sent under that sign-in;
    - the teller signs back in and the entry posts.
  - The 14 test entries the API tests left in review were rejected through the
    normal reject path, with the reason "Test entry from the offline-mode
    tests; no cash was taken."
- 2026-12-16 — **Redesigned: offline in the normal screens.** The separate
  `/offline-counter` page, its guard and the blocking "Connection lost" box are
  gone. Asked for by the bank: "in the existing screens only we should be able
  to do it… if not supporting during offline just give message or disable the
  button".
  - API: new customers and account openings can be taken offline
    (`PUT entries/customer/:id`, `PUT entries/account/:id`, migration
    1787320000000 adds `payload`, `result`, `dependsOn`). They go through the
    same `CustomersService.create` / `AccountsService.create` and DTO checks as
    the online forms. A deposit can point at an account opened offline
    (`accountRef`). The snapshot now carries the branch's customers.
  - API: an entry waiting for a record (`OFFLINE.WAITS_FOR_CUSTOMER` /
    `WAITS_FOR_ACCOUNT`) is posted automatically once that record is created,
    following the chain customer → account → deposit.
  - Portal: the HTTP interceptor became the offline gateway (see "How it is
    built"). Page copies are encrypted with a non-extractable key kept in
    IndexedDB, so they survive a restart; erased at sign-out.
  - Portal: Credit window shows the temporary receipt and Print; Debit is
    refused with a message; the loan window offers a part repayment; the
    onboarding form says documents come later; Transfer, close, renew and edit
    buttons are dimmed with "Needs internet". The strip's **Waiting entries**
    opens the list (with review for managers).
  - Fixed along the way (also affected online use): the Credit/Debit window's
    customer search found nothing when the same name was typed after reopening
    it, and one failed search stopped search until a reload. Geography lists
    remembered a failed load until a reload. Requests refused offline in page
    sections without their own error handling no longer fill the browser's
    error log.
  - Tests (scratchpad): `s13-offline-screens.mjs` 30 checks, all pass, on the
    production build — sign in, line drops, deposit from the dashboard, Debit
    refused, Transfer dimmed, loan part-repayment, a full new-customer form,
    reload with no internet (3 waiting), line returns → all posted/created,
    the customer shown with its real number. `offline-api2.mjs` 10 checks, all
    pass — out-of-order arrival, automatic release, no duplicates, a rejected
    form goes to review. The older `offline-api.mjs` passes 33 of 35; the two
    back-dating checks need a savings account untouched today and the day's
    test runs had used them all (that code did not change).
  - Test data: the screen and API tests created test customers (`Offtest…`,
    `Apitest…`), two accounts and small deposits/repayments in the Kittur
    regression bank; 27 test entries left in review were rejected with the
    usual test reason.

