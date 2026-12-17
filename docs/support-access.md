# Support access — how the platform looks at a bank's data

A bank's own data (customers, accounts, loans, books, reports, staff…) is never
open to the platform. To help with a ticket, platform support asks; the bank
says yes or no; if yes, support works inside that bank's own screens for the
approved time, and the bank sees every page they open.

## The rules

1. **The bank always decides.** Every request waits for the bank. The old
   platform switch that let a request open itself is gone (Platform settings
   now just says "Always required").
2. **Who decides.** A whole-bank request: a bank-level user of that bank with
   the Access Requests right (Bank Admin). A branch request: that branch's own
   managers. Never the platform, never the person who asked, never anyone
   working in support view.
3. **What is asked for, exactly.** The areas (or "Whole bank"), view only or
   view and change, the length (30 min, 1, 2, 4 or 8 hours), the ticket and the
   reason. The approve window repeats all of it in plain words.
4. **The clock starts at approval**, not at the request. A request nobody
   decides goes stale after 24 hours.
5. **View only means view only.** Nothing can be saved, sent or changed.
   "View and change" opens changes only in the approved areas, never delete.
   Self-service changes (profile, password) are refused inside a bank.
6. **One bank only.** The database itself is limited to that bank (and that
   branch, for a branch request) while support works inside it.
7. **The bank can end it at any time.** The next thing support clicks sends
   them back to the platform with a note; the push channel usually does it
   at once.
8. **Nothing is copied.** The log keeps the address that was opened (for
   example `GET /customers?search=Shivanand` or an account id), never the data.
   Pages opened in support view are not saved on the support PC for offline
   use, and are not counted on the bank's bill.

## How it works for each side

**Platform (My Requests)**
- New request → bank, branch (optional), ticket, areas, view only / change,
  length, reason → Send.
- When the bank approves, the request shows **Open bank** (also in the amber
  strip at the top of every platform page).
- Open bank → the page reloads as that bank: the bank's own sidebar and
  screens, read-only, with a red strip: bank, view only, time left, "every
  page you open is recorded", **Leave support view**.
- When the time runs out or the bank ends it, support is put back on My
  Requests with a note saying why.

**Bank (Access Requests)**
- Told in the bell when support asks, when support first opens the bank, and
  when support ends it early. The bell opens the request directly.
- Approve → a window lists the areas, view only or change, the length, that
  every page is listed, and that it can be ended any time; optional note.
- Refuse → optional reason; kept on the request and sent to support.
- Every request shows **What was opened**: pages opened, changes, refused
  attempts, times opened, and the full list (time, kind, area, address).
- **End access** at any time.

## Everything that is recorded

| What | Where |
|---|---|
| Request, approval, refusal, ending (who, when, note/reason) | `support_access_grants` (decisionNote, decidedBy, revokedBy…) and the system log |
| First time support opened the bank, last page, number of pages | `support_access_grants.enteredAt / lastActivityAt / viewCount` |
| Every open / page / change / refused attempt / leave | `support_access_views` (insert-only; the address, never the data) |
| Changes made under "view and change" | also `data_audit_logs` with the request id |
| Bell messages | `notifications` (SUPPORT_ACCESS_REQUESTED / APPROVED / DENIED / ENTERED / REVOKED / ENDED) |

## Code map

- API: `api/src/modules/support-access/`
  - `support-access.service.ts` — requests, decisions, `enter`, `exit`,
    `activity`, `buildSupportViewUser` (the bank-scoped request user).
  - `support-view.util.ts` — the read-only permissions (Auditor template,
    limited to the approved areas), allowed lengths, the header name.
  - `support-view-log.ts` — writes the log rows outside the request
    transaction (refused calls are recorded too).
- `JwtStrategy` turns a platform user into the support viewer when the
  `X-Support-Grant` header names one of their own active requests; otherwise
  the call is refused.
- `PermissionsGuard` refuses changes in support view unless approved;
  `AuditInterceptor` logs every call; `UsageMeterInterceptor` skips them.
- Portal: `core/support-view/support-view.service.ts` (enter / leave / check),
  `apiInterceptor` (adds the header), `support-view-bar` (red strip),
  `support-access-detail-modal` (What was opened), My Requests and Access
  Requests pages.

## Change log

- **2026-12-17** — Support view built end to end: bank approval always
  required; Open bank into the bank's own screens (read-only Auditor view,
  limited to the approved areas, database limited to that bank/branch);
  red strip with time left; every page recorded for the bank (What was
  opened); bank told when support opens it and when it ends; approve window
  explains what is given, with a note; refusal reason kept; lengths 30 min –
  8 h; "Whole bank" option; support view never billed to the bank or saved
  offline; Send request button fixed (it was outside its form and did
  nothing); stray close buttons removed from the request windows.
