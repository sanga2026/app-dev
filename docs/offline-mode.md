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

## Phase 1 — what staff can do offline

| Offline | Notes |
|---|---|
| Cash deposit into a savings / current / RD account | Posted at sync through the normal deposit path |
| Pigmy (daily deposit) collection | Same path; agent commission is booked as usual |
| Loan repayment | Posted at sync through the normal repayment path (interest first, then principal) |
| Find a member's account | From the branch's account list saved on the PC; balances shown "as of" the time they were saved |
| Print / reprint a receipt | Temporary receipt number, e.g. `OFF-KTR001-7Q2C-0007` |
| Export waiting entries to a file | So a PC that fails before syncing does not lose the day's entries |

Not in Phase 1 (planned):
- New-customer forms saved as drafts (Phase 1b).
- Optional small offline withdrawals with a manager PIN (Phase 2, off unless a bank switches it on).
- Unlocking with a PIN for multi-day outages (Phase 2). In Phase 1 a person who
  was signed in before the outage carries on; a new sign-in needs the internet.

## How an offline entry becomes a real posting

1. Staff take the entry on the **Offline counter** page. It is saved on the PC
   with a temporary receipt number and the real date and time it was taken.
2. When the connection returns, the PC sends each waiting entry, one at a time,
   oldest first.
3. The server posts it **dated the day it was really taken**, using the same
   back-dating rules as the working-date feature, so interest and statements are
   right.
4. Each entry ends in one of three states:
   - **Posted** — it is in the books; the temporary number is shown on the
     transaction's reference.
   - **Needs review** — the server could not post it as taken (for example the
     account was closed meanwhile, or the books for that day are closed). It goes
     on the branch manager's review list.
   - **Rejected** — a manager decided it should not be posted, with a reason.
5. Sending is safe to repeat: each entry carries its own ID, so it can never be
   posted twice, even if the PC sends it again after a dropped connection.

### Manager review
A branch manager (or anyone with the right permission) sees every entry that
needs review and can:
- **Post it today** — posts it dated today instead of the day it was taken
  (needs the same permission as taking it: Accounting → Create, or Loans → Repay).
- **Reject it** — with a reason (needs Accounting → Reverse). The member's cash
  must then be returned or re-entered by hand; the reason is kept.

## Safety

- Only the signed-in person's own branch is saved on the PC.
- The saved account list is encrypted. The key lives only for that window's
  session, so closing the window makes the saved copy unreadable. Waiting entries
  stay readable, so a closed window never loses cash entries.
- At sign-out the offline pass and the saved account list are erased. **Waiting
  entries are kept**: they are cash already taken, and they are sent the next
  time the same person signs in on that PC. Another person signing in on the PC
  sees that entries are waiting, but they are never sent under someone else's
  sign-in.
- Entries already posted or rejected are kept on the PC for 7 days so a receipt
  can be printed again, then removed.
- An entry taken more than `OFFLINE_MAX_DAYS` days ago (default 3), or dated in
  the future, goes to review instead of posting.
- Each bank can switch the offline counter off (Feature access → Offline counter).

## Who may use the counter offline: the offline pass

Signing in needs the internet, so the counter keeps its own **offline pass** on
the PC. It is saved at every sign-in (and refreshed every 30 minutes while
online) for branch staff whose role can take deposits (Accounting → Create) or
loan repayments (Loans → Repay), when the bank has the feature on. It says who
the person is, their branch, what they may take, and lasts `OFFLINE_MAX_DAYS`
(3 by default). When it runs out, nothing new can be taken until the person
signs in online; entries already taken stay safe.

When the line returns the app sends entries with the person's sign-in, renewing
it quietly if it has expired. If that is not possible it asks the person to sign
in again — it never signs them out or drops entries.

## Messages staff see

English wording below; Kannada and Hindi are in the portal's translation files
under `OFFLINE.*`.

| When | Where | Message |
|---|---|---|
| Offline, can use the counter | Banner on every page | "No internet connection. You can keep taking deposits, pigmy collections and loan repayments on the Offline counter. They are saved on this computer and sent automatically when the connection returns. Waiting to be sent: 3." + **Open Offline counter** |
| Offline, cannot use the counter | Banner + the existing "Connection lost" box | "Changes can't be saved until the connection returns. Nothing you have already saved is lost." |
| Offline, on the sign-in page | Sign-in page | "Signing in needs a connection. Tara can still take money in on the Offline counter." + **Open Offline counter** |
| Connection back, sending | Banner | "Connection is back. Sending entries taken offline (3)…" |
| All sent | Banner | "All offline entries are sent and posted to members' accounts (3)." |
| Some need review | Banner | "Offline entries sent. Posted: 2. Waiting for a manager's review: 1." + **See entries** |
| Sign-in ran out | Banner / sign-in page | "Entries taken offline are waiting on this computer (3). Sign in again to send them." |
| Another person's entries on this PC | Banner | "Entries taken on this computer by another staff member are waiting (1). They will be sent when that person signs in here." |
| Server refused an entry | Banner | "Offline entries that could not be sent: 1. Their cash was taken, so please check them." + **See why** |
| Server busy | Banner | "The server is busy. The waiting entries (3) will be sent again in a minute." |
| Offline limit passed | Counter | "Entries can be taken offline for up to 3 days after your last sign-in. Sign in when the connection returns to continue." |
| Entry saved | Counter | "Saved. ₹1,234.50 for account SB001006. Temporary receipt number: OFF-…" then, depending on its state, "saved on this computer and will be posted when the connection returns", "Posted to the member's account for 16 Dec 2026", or "a manager will review it" |
| Saving failed on the PC | Counter | "This computer couldn't save the entry. Don't take the cash yet — try again, or write a paper receipt." |

## The receipt the member gets

Printed from the counter (and reprinted from **Entries on this computer**):
bank and branch name, type (deposit / pigmy / loan repayment), temporary receipt
number, date and time taken, account, member's name, who received it, the
amount, and member / staff signature lines. The footer tells the member what
happens next:

> Received while the branch was offline. It will be posted to your account as
> soon as the connection returns. Keep this receipt until it shows on your
> passbook or statement.

A reprint after posting says "Posted to your account on 16 Dec 2026." instead.
The temporary number is kept on the real transaction (its reference, and the
note "Offline receipt OFF-…, taken 16 Dec 2026, 1:17 pm"), so the member's slip
can always be matched to the passbook line.

## What to tell members and the bank

Written for: bank management, to share with branch staff and members.

> **When the internet is down, your branch keeps working.** Deposits, pigmy
> collections and loan repayments are still accepted. You get a printed receipt
> with a temporary number straight away, and the payment is posted to your
> account automatically as soon as the branch is back online — dated the day
> you paid, so your interest is not affected. Withdrawals and transfers wait
> for the connection, so your balance can never be paid out twice. If anything
> about a payment needs checking, the branch manager reviews it and you will be
> told; keep your receipt until the payment shows on your passbook.

---

## Progress

### Phase 1
- [x] API: `offline_entries` table (migration + row-level security)
- [x] API: branch snapshot (accounts and loans that can take money in)
- [x] API: sync one entry (deposit / repayment), idempotent, posts on the day taken
- [x] API: review list, post today, reject
- [x] API: per-bank feature switch `offline-counter`, settings `OFFLINE_MAX_DAYS`
- [x] Portal: storage on the PC (waiting entries, encrypted account list, device ID, receipt numbers)
- [x] Portal: offline banner and sync messages
- [x] Portal: Offline counter page (deposit, pigmy, repayment, waiting list, receipt, export)
- [x] Portal: review screen for managers
- [x] Portal: counter works after a reload with no internet (installed app)
- [x] Translations: English, Kannada, Hindi
- [x] Tests: API sync rules; screen test of a full offline day
- [x] DEPLOY.md / handover notes
- [ ] Try it on a real branch PC: installed app, real printer, Wi-Fi pulled out

### Where the code is
- API: `api/src/modules/offline-sync/` (controller, service, entity, DTOs);
  migration `1787310000000-AddOfflineEntries`; messages in seed batch 25.
- Portal: `portal/src/app/core/offline/` (storage, encryption, sending),
  `features/offline-counter/` (the page), `shared/components/offline-banner/`,
  `core/guards/offline-counter.guard.ts`; route `/offline-counter` sits outside
  the signed-in app shell so it opens with no connection.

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
    entries on this computer (with reprint and CSV export), and review for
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
