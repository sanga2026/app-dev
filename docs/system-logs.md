# System Logs

Errors and warnings raised by the API, kept so problems can be found and worked on.

## Who sees what

| Viewer | Sees |
|---|---|
| Platform team | Every entry: platform-wide, every bank, every branch |
| Bank admin (and other bank-level roles) | Entries for their bank and its branches; never platform-wide entries or other banks |
| Branch staff | Entries for their own branch only |

An entry outside the viewer's scope returns "not found". Filters: the platform can pick a bank (or "platform-wide only") and a branch; a bank can pick a branch (or "bank only").

## Levels

| Level | Meaning | Recorded |
|---|---|---|
| Critical | Server failure (5xx) | Always |
| Error | Something failed | Optional |
| Warning | A request was refused or stopped (4xx: no permission, aborted / timed out, clash, failed a rule, too many requests) | Optional |
| Info | Notes about things that went well | Optional |

## What we record (platform only)

System Logs → **What we record** sets, for every bank and branch from the next request on:
- which levels are recorded (Critical always is);
- which routine refusals are recorded: 403, 408, 409, 422, 429 (429 off by default);
- which kinds (API error, business logic, database, external service, scheduled job, startup/shutdown, system);
- **group repeats for N days** (default 7): the same error in the same bank and branch adds to the count on the open entry instead of creating a new one. 0 turns grouping off.

Stored in the global setting `SYSTEM_LOG_CAPTURE`.

## Working on an entry (platform only, role needs System Logs "Work on")

- Status: Open → In progress → Resolved or Ignored; Reopen brings it back.
- Resolving or ignoring needs a note; that note is what banks and branches see.
- Assign to someone on the platform team whose role can work on System Logs; they get a bell message that opens the entry. Starting work on an unassigned entry assigns it to you.
- Notes and every change are kept in the entry's history (platform only).
- **Close all like this** closes every open entry with the same level, kind, code and message, across all banks, with one note.

Banks and branches see the status and the resolution note, never platform names or the history.

## Changes

- 2026-12-19: scope fixed (banks and branches no longer saw platform-wide or bank entries outside their level); statuses, assignee, notes, history, close-similar; recording rules; repeat grouping; 4xx recorded as Warning (old entries relabelled by the seed); branch reminder emails carry the branch in the delivery log. Tests: API 53/53, browser 39/39 (en/kn/hi), regressions in-app 31/31, messages 37/37, support 46/46, branch reminders 30/30.
