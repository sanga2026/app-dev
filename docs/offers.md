# Offers (formerly "Promotions")

Discounts the platform gives banks on their plan fee. On screen the feature is
called **Offers**; in code and the database it is still `promotions`.

## What an offer can be

| Setting | Meaning |
|---|---|
| Discount | Percentage or flat ₹ amount off the plan's base fee |
| Billing frequencies | Monthly / quarterly / half-yearly / annual, or all |
| Applies on its own | On: added automatically with no code. Off: the bank must type the code |
| Who can use it | **All banks**, or **Chosen banks only** (one or more banks picked by search) |
| Uses allowed | How many banks or branches can take it in total (empty = no limit) |
| Number of bills | How many bills the discount covers before it stops (empty = every bill of the plan) |
| Valid from / until | Window in which it can be taken; an end date is required |

"Chosen banks" is how an offer goes to one specific customer (bank). Another
bank typing the code gets "Offer code '…' is not valid for this bank and billing
frequency right now."

## Who applies an offer, and when (2026-12-21)

| Moment | Who | What happens |
|---|---|---|
| Branch onboarding | Bank admin | Types or picks a code on the plan step; otherwise the best offer that applies on its own is added |
| Plan change | Bank admin, the branch's manager, platform | A code replaces the current offer. **No code: the current offer is kept** (re-priced on the new fee, same bills left) if it covers the new frequency; otherwise the best offer that applies on its own |
| Between plan changes | Bank admin or the branch's manager | **Add offer** on the branch's Billing tab, only when the branch has no offer |
| Between plan changes | Platform (Owner, Billing) | **Add / Replace / Remove** in the branch plans list (bank page Billing tab, or Billing overview → Branches). A reason is required and shown to the bank |
| At a bill | Automatic | A branch with no offer picks up the best offer that applies on its own **and** has "Also existing branches" on |

Rules that always hold:
- One offer at a time per branch.
- **One use per branch:** an offer a branch has had before can't be taken again (`PROMOTIONS.ALREADY_USED`).
- The offer's own rules still apply: frequency, chosen banks, uses allowed, valid dates.
- Changes count from the next bill; bills already raised keep their discount.
- Every add/replace/remove tells the bank admins and the branch's manager by bell message (not the person who did it) and writes a System Logs line.
- Each use records where it came from: `SUBSCRIBE`, `RENEWAL` or `APPLIED` (with the reason).
- The platform reaches branch offers from billing screens, not the branch page: the branch page is bank data and needs the bank's support-access approval.

## Start and end dates (2026-12-21)

- Every offer has a **start date** and an **end date**. Both are whole India days: it runs
  from 00:00 on the start date to 23:59:59 on the end date (IST). A one-day offer
  (start = end = today) is allowed.
- **Starts: Today / On a later date.** Today fills in today's date. On a later date picks
  a start from tomorrow; the offer is saved switched on and goes live by itself when
  that day comes. Nobody has to switch it on.
- **Before the start** branches don't see it in their offers and its code is refused
  ("not valid … right now"). **After the end** the same. Branches that already took it
  keep its discount for their remaining bills; the end date only stops new uses.
- **States on the Offers page:** Live, Scheduled (with "Starts … in N days"), Ended,
  Switched off, with filter chips and counts.
- **Refused, with plain messages** (on screen as you type, and again by the API):
  end before start; an end date already past (`PROMOTIONS.END_IN_PAST`); more than
  5 years (`PROMOTIONS.WINDOW_TOO_LONG`). Editing an older offer without touching its
  dates still works.
- Older offers stored at midnight were moved to whole days by seed 60
  (e.g. ANNUAL15 now ends 31 Dec 2035 23:59 IST).
- Save messages now say "Offer … created / updated / switched on / switched off".

## Picking an offer code (2026-12-21)

- Wherever a code is entered (branch onboarding window, the branch's Billing tab, the
  platform's branch plans list) there is a search box like the other pickers: opening it
  shows the top 10 live offers, typing narrows by code or name.
- Each entry shows the code and name, then what it gives and when it ends
  ("₹50 off · ends 20 Jan 2027"), and "for your bank" or "applies by itself" when true.
- The list holds every live offer this bank can use: offers for chosen banks (this bank
  first) and offers open to all banks, with or without a code. Scheduled, ended,
  switched-off and used-up offers are not listed. The Add windows also leave out offers
  that don't fit the branch's billing frequency.

## How it is applied

- An offer is taken when a branch (or bank, on old bank plans) is subscribed or
  changes plan. The discount is copied onto the subscription
  (`promotionId`, `promotionCode`, `promotionDiscountAmount`, `promotionCyclesLeft`).
- Every bill raised with a discount records `promotionId`. If the offer has a
  number of bills, each bill counts one down; at 0 the offer is removed from the
  subscription and later bills are full price.
- Renewals keep the offer that was taken. **Fixed 2026-12-21:** renewals used to
  re-pick the best offer without the code, so a code offer was dropped after the
  first bill.
- Each take is written to `promotion_redemptions` (who, which branch, new
  customer or existing, discount per bill, frequency, when). Uses allowed is
  checked against this record; it can't be lowered below the uses already made.

## Where it shows

- **Offers page** (platform Owner and Billing; Support sees the list without figures):
  - tiles: live offers, times used, new branches won, banks reached, on an offer now,
    discount given, collected vs billed on offer bills;
  - offer uses by month (last 12 months);
  - each card: who can use it, how long it lasts, uses allowed, and its own figures.
- **Branch onboarding, plan step:** the bank's offers for the chosen frequency and an
  offer-code box; the code is shown on the review step.
- APIs: `GET /promotions/stats` (platform money roles only),
  `GET /promotions/for-bank/:bankId` (platform users or that bank's own users).

## Tests (2026-12-21)

- `m37-offers.mjs` (API): 34/34 – validations, chosen-bank only, code refused for
  another bank, 2-bill offer counting down then full price, uses limit, dashboard
  figures, access.
- `s68-offers-ui.mjs` (screens): 17/17 – dashboard, card figures, chosen-bank form,
  Kannada and Hindi, support sees no figures.
- `m38-offer-cases.mjs` (API): 36/36 – every case in the table above, the one-use rule,
  the plan change that keeps the offer, the bill that picks up an "also existing" offer
  and skips a new-sign-ups-only one, bell messages and System Logs.
- `s69-branch-offer-ui.mjs` (screens): 10/10 – branch manager's offer card and Add window,
  billing's Add/Replace/Remove in the branch plans list (reason required).
- Not tested in a browser: the offer box in the branch onboarding window (compiles;
  the API side of a code at subscribe time is covered by m37).
- `m39-offer-dates.mjs` (API): 23/23 – whole-day storage, one-day offer, past end /
  end before start / over 5 years refused, scheduled offer hidden and its code refused
  until its start then usable, ended offer hidden and refused, dashboard ENDED, editing.
- `s70-offer-dates-ui.mjs` (screens): 16/16 – state badges and filters, Today / later
  start, date warnings, run length, Kannada and Hindi.
- Reruns: m37 34/34, m38 36/36.
- `s71-offer-search.mjs` (screens): 11/11 – top 10 on open, code beyond the first 10 found by typing, name search, no results for an unknown code, same box in the platform's list; m37 rerun 34/34.
