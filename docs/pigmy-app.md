# Pigmy Collect app (2026-12-24)

Overview of all the apps (web and this one): `docs/apps-overview.md`.
The look and speed rules in the 25 Dec section below replace the older look described further up.

Branch agents collect daily pigmy deposits at the member's door with a phone
app (Android, iPhone, and a web build), instead of a pigmy machine.

## What a pigmy account is
- Account type `PIGMY`: a savings-type deposit for small daily amounts. Interest
  comes from the product (0% is allowed).
- On dashboards it has its own **Pigmy** card (`PRODUCT_FAMILIES.PIGMY` in
  `api/src/modules/dashboard/dashboard.service.ts`), between Savings & Current and
  Fixed / Recurring Deposit. It appears in both "Where the branch stands today" and
  "Money movement by product", and the card opens the deposits list filtered to pigmy.
- In the ledger it posts to the `DEPOSIT_PIGMY` control head (Liabilities → Deposits).
- Each account can have an agent (`accounts.agentUserId`). The product's
  `agentCommissionRate` still applies on every credit.
- The agent is chosen when the account is opened (Collecting agent) and can be changed later in
  **Edit account**; the change history keeps the old agent. The member moves to the new agent's
  "My members" at once. Leave it blank for a member who pays at the counter.
- Who can be an agent (checked by the server on open and on edit, `checkPigmyAgent` in
  `accounts.service.ts`): an active staff member of the account's own branch whose role has
  "Accounting: create" (the right to take collections). The pick list comes from
  `GET pigmy/agents`, which applies the same rule. Only pigmy accounts can have an agent.
- Bank admin: **Account products → Savings / Current → tick "Pigmy"** creates a pigmy product.

## Server (`api/src/modules/pigmy/`)
All routes are under `banks/:bankId/pigmy`. They use the existing permissions
(`accounting` read / create), so no role changes were needed. Platform users get 403.

| Route | What |
|---|---|
| `GET summary` | today: mine and the branch's count and amount, the accounts, per agent, the last 7 days |
| `GET summary` (also) | this month (mine and branch), members still to visit today, money held in pigmy accounts, bank and branch names |
| `GET accounts?search&mine&status` | the branch's active pigmy accounts; not yet collected today come first; `status` PENDING / COLLECTED filters on today |
| `GET accounts/:accountId` | one member: customer details (phone, address, KYC…), the account, today / month / all-time totals |
| `GET collections?date\|from&to&mine\|agentId&search&accountId` | newest first, paged: a day, a range (from..to both included, at most a year), one account; mine or one agent; member search. Page 1 of a day or range also returns the split by agent and the branch total |
| `GET collections/:id` | the receipt |
| `POST collections` | `{ accountId, amount, clientRef, collectedAt?, note? }` |

- `POST` calls the normal `AccountsService.postTransaction` (CREDIT, channel BRANCH = Cash in Hand,
  reference `PIGMY-<clientRef>`). Balances, ledger, commission and the `PIGMY_COLLECTED`
  message (SMS / WhatsApp / email by the bank's switches) all follow from that.
- `clientRef` is unique per bank (`pigmy_collections`, migration `1787590000000`).
  Sending it again returns the first receipt (`duplicate: true`). The same id with a
  different account or amount is refused (`PIGMY.CLIENT_REF_REUSED`). This makes the
  phone's offline resend safe: a collection is never lost and never posted twice.
- `collectedAt` (the phone's time, for offline collections) can't be later than now.
- After a collection the server sends a live `transactions` change for the branch, so other
  agents' phones and the web branch home page update without a refresh.
- The member's full history uses the normal account route
  `banks/:bankId/branches/:branchId/accounts/:accountId/transactions` (counter entries too).

## The app (`mobile/pigmy_app/`, Flutter)
- Redesigned 2026-12-24 on the rider app's (Hogona) rules: its type scale and text styles,
  neutral text greys, grey fields with a blue edge while typing, 56-high buttons, outline chips,
  lifted white cards, red Sign out, two-button rows that stack when long, and its phone frame:
  wider than 600 the app is drawn as a 460-wide phone in the middle; text size 0.9x–1.15x.
- First open: three welcome slides (once per phone). Sign-in has no language choice (Profile has it).
- Tabs: **Home** (search box with suggestions at the top, today with a visited ring, still to
  visit / this month / branch today / branch pigmy money, 7-day bars, agents; the round
  avatar opens Profile), **Members** (search; All / To visit / Collected / My members),
  **Collections** (last 7 days or any day, the branch total with my share, every agent's amount
  as bars (tap one for that agent's list), **View collections**), **Profile** (today / month / my members, language, waiting on the phone
  with Send now, live updates, how the app works, sign out with a confirm sheet).
- Member page: the pigmy balance, today / this month / all time, contact (tap to call), account
  details, **View all transactions** (a page with every transaction, by day,
  All time / This month / Last 30 days, more on scroll, tap for details), and Collect.
- Collect is a sheet from the bottom on every screen: amount (₹10–₹500 or typed), confirm, then
  received (number, balance after, share, view receipt).
- **View collections** page (`screens/collections_list_screen.dart`): search a member, Today /
  Yesterday / Last 7 days / This month / pick dates, Mine / All agents / one agent, the total,
  rows grouped by day, tap for the receipt.
- Every list is newest first (members: most recently collected first) and loads 10 at a time,
  the next 10 as you scroll; "That's everything" at the end. No scrollbars anywhere
  (`ui/scroll.dart`), and a mouse can drag lists in a browser.
  The "latest collections" lists on Home and the member page were removed (2026-12-24).
- Every page pulls down to refresh; shimmer placeholders while loading; tabs load the first time
  they are opened and reload on live changes only while on screen.
- Offline: the collection is kept in the phone (`core/queue.dart`) and sent every minute
  or on **Send now**. A refused one stays visible with the reason and can be removed.
  Sign out is blocked while something waits.
- Colours are the web app's (`primary-600 #2952ff`, ink navy). See `lib/ui/theme.dart`.
- Sign-in uses the normal login. Only one session is allowed per user, so signing in
  on the phone ends that user's web session.

Build and run: see `mobile/pigmy_app/README.md`.

## Web
- The branch home page has a **Pigmy collections today** card (`shared/components/dashboard/pigmy-today`),
  with the total and each agent. It is hidden when the branch has no pigmy accounts.
- Collections appear as normal deposits in the account's transactions ("Pigmy collection").

## Checks run
- API test (m32): 26/26. It covered the receipt, a resend giving a duplicate, a changed
  amount being refused, offline time, the ledger (Pigmy Deposit and Cash in Hand +₹20),
  scope and validation.
- App screen test (s85, web build): 22/22. Sign in, members, collect ₹10, then the receipt
  number and the database balance; Kannada; offline ₹20 saved, then sent exactly once.
- Web card (s86): 4/4. The card's total matches the database.
- Pigmy dashboard cards (s87): 8/8. The order is right, the total matches the database, and the card opens the pigmy-only list.
- Agent screen test (s91, agent1@ "Ravi Agent"), 412 and 320 wide: 29/29 each. Home search and
  collect sheet, own members, member page without a latest list, transactions page and its
  filters, collections by agent with "(you)", profile, sign-out sheet; no page errors.
- Paging: today's branch collections came back 10 + 10 + 3, no repeats, total 23.
- Fixed: "This month" / "Last 30 days" on the transactions page left out today, because the
  server's `dateTo` is exclusive. The app now sends tomorrow as the end.

## Test data (Kittur Fort Branch)
- Agents `agent1@` (Ravi), `agent2@` (Sunita), `agent3@` (Prakash) `@kittur-reg.test`,
  password `Regress@2026`, staff reporting to manager2@. Each has 4 members (AC001003–AC001014,
  0% pigmy accounts) with collections spread over the last 7 days (made by the m50 test script).
- AC001002 belongs to teller3@ (Tanvi).
- Collection filters API test (m51): 11/11. 7-day total and amount match the database, newest
  first, the agent split, one agent, search by name and by account, no repeats across pages,
  end-before-start and over-a-year refused, members latest first.
- View collections screen test (s92) at 412 and 320 wide: 11/11 each, including scrolling to
  the end and tapping an agent's bar. The agent test (s91) still passes 29/29.
- Agent rules API test (m52): 10/10. The list holds only staff who can collect; change to another
  agent with history recorded; another branch's staff, an unknown user and an agent on a
  savings account refused; clear the agent; message in Kannada. (Every Fort user can collect, so
  the "role cannot collect" refusal is checked in code only.)
- Edit account screen test (s93): 11/11, picking a new agent and saving.
- Fixed (older bug): Edit account failed for every account, because the window also sent the
  type, currency and opening date, which cannot change; the server refused the whole edit.

## Round of 24 Dec 2026: settings, dark, words, agent change

- **Words:** the app only does collections for one office, so headings no longer say "branch" or
  "pigmy" ("Today", "Members", "Balance", "Collection", "Money held"). Kept on purpose: the sign-in
  hints (who to ask), the receipt's office line, and the app name.
- **Lists:** members, View collections and a member's transactions load 10 at a time and ask for
  the next page by themselves when the end comes into view; a failed page shows Try again, and a
  finished list shows "That's everything" (lists of 10 or fewer show nothing at the end).
- **Collections:** the "my share" ring is gone; the blue card shows the day's total for everyone
  and a "You: ₹… · n collections" strip.
- **Collect sheet:** "Already collected today" as a green pill, the amount as a large figure in a
  blue panel with ₹ beside it, and six equal quick-amount tiles (₹10–₹500).
- **Profile:** today, this month and my members with "To visit"; Settings with Appearance (Light,
  Dark, Phone setting) and Language (each in its own script); app section; Sign out asks first.
- **Dark:** `appTheme` in `ui/theme.dart`, saved as `app.theme`; colours are read when drawn
  (`Pal` getters), so a change repaints every screen; "Phone setting" follows the phone.
- **Back:** on another tab, back goes to Home; on Home, back leaves the app.
- **Sign out** clears everything this phone kept for the user except the server address,
  language, light/dark and "welcome seen". It is refused while collections wait to be sent.
- **Agent change in the app:** users allowed to edit accounts (`accounting.editConfig`, the branch
  manager) get a Change button on the member's agent row: pick another agent or "No agent". Same
  server checks and history as the web Edit account window.
- **Checks:** screen test s94, 41/41 at 412×860 and 320×640 (as agent1, then manager2; the agent
  change was put back to Ravi afterwards).
- **Follow-up the same day:** a member's transactions have Today and Pick dates (any range) next
  to All time / This month / Last 30 days. The Members count says what it counts ("13 members",
  "2 to visit", "11 collected", "4 yours"). On Home, tapping the ring or "4 of 4 visited ›" opens my
  members. In every member list, members not yet collected today come first. Appearance and
  Language on Profile are rows with ›; each opens a sheet to choose. s94 now 48/48 at both sizes;
  the list order was checked through the API (13 accounts, 2 pending first, no repeats across pages).
- **Home cards (later on 24 Dec):** order is Today (everyone), Still to visit, This month (mine),
  Money held, and every card opens its list: Today → that day's collections for all agents, Still
  to visit → members not yet collected, This month → my collections this month, Money held → all
  members. In the 7-day chart, tap a bar to pick a day, then tap the line above it (or the same bar)
  to open that day. Each agent row opens that agent's collections. A chosen filter chip scrolls into
  view. The third appearance option is now "System". Screen test s95: 8/8 at 412 and 320 wide.

## Round of 24 Dec 2026 (evening): waiting page, live status, load test

- **Profile cards open lists:** Today → my collections today, This month → my month, My members →
  Members on "My members".
- **Waiting on this phone** opens its own page (`screens/waiting_screen.dart`): total and count
  still to send, online/no-internet, Send now, and each collection newest first. One the server
  refused shows the reason; removing it asks first (that cash must be handed in at the counter).
  The banner on Collections opens the same page; the inline list there is gone.
- **Live updates** row opens a sheet explaining live, no internet, sending later (once, never
  twice) and pull to refresh.
- **Online status** (`Live.online`): live link up AND the last request reached the server, so a
  lost signal shows at once on Home, Profile and the Waiting page.
- **Fewer calls:** the 60-second fallback refresh runs only while the live link is down; a long
  burst of live changes reloads at most every 3 s; a tab hidden under another page does not reload
  but refreshes once when that page closes (`routeObserver` in `shell.dart`).
- **Server fix:** the same collection sent many times at once (a phone retrying on a weak signal)
  now waits for the first copy and returns its receipt; before, the copies got HTTP 500 (money was
  never doubled — each request runs in one transaction — but the phone would have shown the
  collection as refused). `pg_advisory_xact_lock` per collection id in `PigmyService.collect`.
- **Load test m60** (10 agents, 163 members, Kittur Fort): 150 collections at once 150/150
  (~28 a second, 95% under 1.7 s); 10 agents on one member at the same moment, balance exact;
  12 resends at once → one collection, 12 receipts; 150 reads at once all fine (95% under 1.1 s);
  last page of 163 members 36 ms; pigmy balances, journal entries and the Pigmy Deposit ledger head
  all agree to the paisa.
- **End-to-end screen test s96:** welcome and sign-in make no calls; Home opens with 2 calls; 163
  members scroll to the end in 17 page calls with no page asked twice; one POST per collection;
  offline collection saved, shown on the Waiting page, sent once when back online; Profile cards
  and live help; sign out, sign in again; idle 20 s with the live link = 0 calls.
- **Test data added:** agents agent4@ … agent10@kittur-reg.test (Asha, Basava, Chaitra, Dyamanna,
  Geeta, Hanumant, Indira Agent; password Regress@2026) and 150 more pigmy members in Kittur Fort
  (AC001015 onwards), spread across the 10 agents, plus the load-test collections.

## Round of 24 Dec 2026 (late): collectors, sign-in on a new phone

- **Pigmy collector** tick on users (onboarding and user page); only collectors are offered as agents and can use the app (managers can too). Agent is required on pigmy accounts and can be changed on the account page, with names in the change history.
- **New phone sign-in:** the app sends its own device key. On a new phone the sign-in waits for approval on the agent's signed-in computer (or by the branch manager when none is online) with a countdown and Cancel; approved → Home, declined/expired → a clear message. After that the phone signs in without asking. See `docs/security.md` → Trusted devices.
- **Why ST04998515 saw "Something went wrong":** the account was already signed in on the web, so the server held the phone's sign-in for approval; the old app did not understand that reply. One earlier try had a wrong password.

## Round of 24 Dec 2026 (night): offline, cloud vs office server, Home cards

**Does the app need internet?** It needs to reach the bank's server to sign in,
search members on the server, get receipt numbers and see fresh figures. It does
*not* need it to take money: a collection made without signal is saved on the
phone and sent by itself, exactly once, when the server answers again. Money is
never refused because the signal is weak, and the server accepts a late
collection with the time it was really taken.

**Cloud and office-server (on-premise) banks.** The phone always talks to one
server, the address set on the sign-in page.
- Cloud: reached over mobile data anywhere. Offline texts say "check mobile data
  or Wi-Fi".
- Office server: usually reachable only on the office Wi-Fi (unless the bank
  publishes it with a public address or VPN). Agents collect in the field and
  their collections go in when the phone is back on the office network. Offline
  texts say so.
- The server sends `deployment` ('cloud' | 'on-premise', from DEPLOYMENT_MODE)
  with the Home figures; the phone keeps it (`app.deployment`, kept at sign-out,
  reset when the server address changes) so offline screens know it.

**What the agent sees offline**
- An amber strip under the status bar on every tab: "Offline · Figures from
  21:04 · 1 collection waiting to be sent". Tap opens the waiting list. It
  checks the server every 20 s (`GET /health`) and slides away by itself when
  it answers; then the tabs reload once.
- Pages already loaded keep their figures.
- Members: the last members seen online (up to 300, newest first) are kept on the
  phone (`cache.members`, removed at sign-out) and shown offline with "Offline ·
  members saved on this phone at …". Filters and search work on that list;
  a list saved on an earlier day counts everyone as still to visit. Collect
  works from it.
- A page with nothing loaded (for example a member's details) shows the offline
  page: animated picture, what works and what needs internet, Try again, and an
  automatic check every 15 s that reloads the page when the server answers.
- Waiting page: a blue "All sent" / "Online" card or an amber "No internet"
  card with the amount waiting and Send now / Check connection. Collections
  waiting more than 24 hours get a warning to reach internet (or the office
  Wi-Fi) today, because the office cannot see that money yet.

**Home cards** now all count everyone in the branch (Today, Still to visit, This
month, Money held); This month opens the month for all agents. The blue card at
the top and the Profile page are the agent's own.

**Checks:** offline screen test (s104) 19/19 at 412 and at 320×640, including
an offline ₹10 that reached the server once; Home cards (s95) 8/8; full flow
sign-in to sign-out (s96) 25/25. App tests now clear the QA agent's trusted
devices first, so the cleared test browser is trusted as the first device.

### Later the same night: customer list on the phone, other agent's customers, toasts, wording

- **The whole branch's customer list comes to the phone by itself** (`GET
  /banks/:bankId/pigmy/offline-members`, one light list, up to 5000), right
  after sign-in and then at most every 10 minutes while online. Offline, Home
  search and the Customers tab (search, filters) work on it, and a collection
  saved offline marks that customer as collected on the phone. Without a list
  (rare: sign-in always brings one) the offline page says it needs internet
  once instead of promising collecting.
- **Another agent's customer:** collecting is allowed (refusing money a
  customer hands over pushes it back to paper), but the row says "Sunita
  Agent's customer" and the collect sheet and its confirm step show a warning
  naming that agent. The collection is recorded under whoever took it.
- **Messages** are one shared animated toast (`ui/toast.dart`): slide up with a
  small bounce, icon by kind (done, problem, offline, info), away after ~3 s or
  on tap; "Back online" when the signal returns.
- **Wording:** "members" is now "customers" in English, ಗ್ರಾಹಕ(ರು) in Kannada and
  ग्राहक in Hindi, the same words as the web app (text keys unchanged).

Checks: offline test (s104) 28/28 at 412 and at 320×640 (customers downloaded
at sign-in without opening the list, offline search on Home and Customers,
Sunita's customer labelled and warned, the offline ₹10 sent once); Home cards
(s95) 8/8; full flow (s96) 25/25.
- Customers header: the count label next to the title is gone (all filters).
- App version shown on Profile is **1.0.0**, the same as `pubspec.yaml` (`appVersion` in `profile_screen.dart` must match it).
- Sign-in password eye matches the web app: crossed eye while hidden, open eye when shown.

## Round of 25 Dec 2026: dark blue top, white sheet; speed with big data

**Look (the user's pick "Dark blue top, white sheet").** Every screen uses `lib/ui/frame.dart`:
- `BlueScrollPage` (Home, Collections, customer page, Profile) and `BlueFixedPage` (Customers,
  View collections, a customer's transactions, Waiting, Receipt): a deep blue gradient top with
  the title, search and the big white figure, and a white sheet with 28 px rounded corners that
  slides up over it.
- `QuickActions`: round tinted icons that bounce when pressed, with a red count badge.
- Rows with round tinted icons (`KvRow`), solid blue chosen chips and days, a soft blue pill on the tab bar.
- Sign-in page: blue top with the logo, the form on the white sheet.

**No duplicate options.**
- Home: quick actions are **Collect**, **Sync** (count of collections waiting on the phone; opens
  Waiting) and **Help** (`screens/help_sheet.dart`, four steps). Customers and Collections are not repeated, they are tabs.
- Customer page: **Transactions** and **Call**. Collect stays as the button at the bottom; the
  "View all transactions" card and the extra call button are gone.
- Collections: **View collections** without a sub text.
- Profile: the Waiting and How-it-works rows moved to Home (Sync, Help).

**Speed fixes.**
- The Live dot no longer pulses: an endless animation kept the phone drawing frames on every tab.
- Hidden tabs run in `TickerMode(enabled: false)`, so they stop their animations.
- The rounded top of list pages is drawn by a decoration instead of clipping the list.
- In View collections and a customer's transactions every row is its own list item (it used to be one
  Column per day, so a busy day was laid out in full whenever a page arrived).
- Only the first 10 rows fade in; the blue top's rings settle once and stop.

**Checks (test bank "QA Deploy Bank 8Y7Q", Alpha branch).**
- Data made by `scratchpad/reg/m70-pigmy-bigdata.mjs`: 4 collectors (qa-pg1..4-8y7q@kittur-reg.test),
  400 Pigmy customers and 799 collections, ₹84,000 held; 0 refused. Left in place for testing.
- Server, median of 3 calls: summary 165 ms, customers page 379 ms, To visit 392 ms, collections
  66 ms, search 67 ms, agents 29 ms.
- App speed (`scratchpad/reg/s122-app-speed.mjs`, 360×780, normal speed):

| Step | Time / result |
|---|---|
| Sign in to Home | 1.9 s, 3 calls to the server |
| Customers tab | 0.9 s, pages of 10, none asked twice |
| Search | 0.7 s, 1 call per word |
| Customer page | 0.8 s |
| Customer's transactions | 0.3 s, 60 frames a second |
| Collections tab | 0.3 s |
| Home scroll | 60 frames a second |
| Idle 20 s | 0 calls |
| Memory | 32 MB, no script errors |

- Still open: scrolling Customers and View collections dips to about 47 frames a second while
  the next 10 rows load. A 4× slower CPU test is poor (2–28 frames a second), but headless Chrome
  draws without a graphics chip, so it overstates a real phone; check on a cheap Android phone.
- Regression: tour at 320, 360 and 412 wide 7/7 each; full flow 24/24; Home cards 8/8; offline 28/28;
  server tests Pigmy filters 11/11, agent rules 10/10, collector 14/14, 30-at-once load 13/14
  (all money and ledger checks pass; only the 95% collect time, 3.07 s against 3 s, missed).

