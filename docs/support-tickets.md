# Support Tickets

How banks and branches ask the platform for help, and how the support team works through it.

## Who sees what

| Viewer | Sees | Tabs |
|---|---|---|
| Support agent (role has Tickets "agent") | Every bank's tickets | **Assigned to me**, Not assigned, All tickets |
| Other platform users (e.g. Platform Owner) | Every bank's tickets | Not assigned, All tickets |
| Bank admin and bank-level roles | Their bank's tickets | **Raised by me**, All tickets |
| Branch staff | Their own branch's tickets, plus any they raised | Raised by me, All tickets |

A ticket outside the viewer's scope cannot be opened. The tab counts come from `GET /tickets/summary`.

The status filter starts on **Active** (open, in progress, waiting). **Done** means resolved and closed. The list is ordered by last activity, newest first. Search finds the title or the ticket number (`TKT-000123` or `123`).

## Statuses

| Status | Meaning, as the bank sees it | Who moves it there |
|---|---|---|
| Open | Waiting for support to pick it up | New ticket |
| In progress | Support is working on it | Support's first reply; the bank's answer while Waiting; a reopen |
| Waiting on the bank | Support needs an answer from the bank | Support |
| Resolved | Support thinks it is fixed, the bank should confirm | Support |
| Closed | Done | The bank (from Resolved), or support |

- The bank can **Close** a resolved ticket.
- The bank can **Reopen** a resolved or closed ticket. A reason (at least 3 characters) is required and is posted in the thread.
- Only support changes the status otherwise, along with the priority and the assignee. The response deadline (SLA) set when the ticket was raised does not change with the priority.

## Assignment

- A new ticket goes automatically to the active agent with the fewest open tickets. The thread records "Picked up automatically by …", visible to support only.
- Support can reassign it, take it ("Assign to me") or remove the assignee. Each change is a support-only step in the thread.

## Replies and internal notes

The composer has two modes:

| Mode | Who sees it | Files attached |
|---|---|---|
| Reply | Both sides | Both sides |
| Internal note | **Only the writer's own side.** A platform note is never shown to the bank; a bank note is never shown to platform support. | Same as the note: the other side gets "not found" from `/documents` |

Status, priority and reopen steps show in the thread for both sides. Assignment steps show to support only.

## The ticket page

- The reply box sits at the top of the conversation: Reply / Internal note switch, the text, then a paperclip icon to attach files and the Send button.
- The newest message is right under the reply box. The conversation shows 10 items first; scrolling to the end of it (or "Show older messages") loads the next 10 older ones. `GET /tickets/:id/comments?limit=10&before=<id>` serves the pages; the other side's internal notes are left out in the query, so every page is full and the count is right.

## Names the bank sees

Banks never learn which Platform Owner acted: their replies show as "System", and in the thread's steps and in bank bell messages they appear as "the support team". Support agents are shown by name, since they are the people the bank talks to.

## Bell messages

| When | Who is told | Alert |
|---|---|---|
| A ticket is assigned (automatically or by hand) | The agent | `INAPP_TICKET_ASSIGNED` |
| The bank replies, or reopens | The assigned agent | `INAPP_TICKET_CUSTOMER_UPDATE` |
| Support replies | The person who raised it | `INAPP_TICKET_REPLY` |
| Support changes the status | The person who raised it | `INAPP_TICKET_STATUS` |

Each alert follows the usual rules: never sent to the person who did the action, only to roles that can open tickets, and it can be switched off on the Communication page.

## API

| Route | Who |
|---|---|
| `GET /tickets?view=mine\|unassigned\|all&status=ACTIVE\|DONE\|<status>` | Anyone who can read tickets |
| `GET /tickets/summary` | Same |
| `PATCH /tickets/:id/status` (optional `message`) | Platform |
| `PATCH /tickets/:id/assign` | Platform |
| `PATCH /tickets/:id/priority` | Platform |
| `GET /tickets/:id/comments?limit=1-100&before=<id>` | Anyone who can open the ticket |
| `POST /tickets/:id/comments` (`isInternalNote`, `attachments`) | Both sides |
| `POST /tickets/:id/close` | Bank, resolved tickets only |
| `POST /tickets/:id/reopen` (`message`) | Bank, resolved or closed tickets only |

A wrong `status`, `priority` or `view` value is refused with 400.

## Deploying

Run `npm run migration:run` (`1787450000000-TicketWorkflow`: first response time, last activity, note side, step rows) and `npm run seed` (`55-ticket-workflow`: messages, and last activity filled for existing tickets).

## Change log

### 2026-12-19
- Redesigned list: tabs per role with counts, Active / Done filters, overdue and waiting badges, Last activity column.
- Redesigned ticket page: thread with replies, internal notes and steps; composer with Reply / Internal note; side panel with status, assignee, "Assign to me", priority, SLA, first response, raised by, bank and branch, last activity. The bank sees what each status means, plus banners for Waiting, Resolved (Close / Reopen) and Closed.
- Bank-side internal notes and files, hidden from the platform.
- Status moves on replies, close and reopen for the bank, priority for support, four bell alerts.
- Fixed: the ticket list failed with a server error when ordered by last activity.
- Fixed: platform replies, notes and status steps were refused by the database's per-bank protection, and platform users could not read the thread. The service now works inside the ticket's own bank once access to that ticket is checked.
- Fixed: removing an assignee showed in the thread but left the old agent assigned.
- Fixed: the Platform Support role caused a refused `/support-access/mine` call on every page, each one logged as a warning.
- Reply box on top, newest first, 10 at a time with older ones loading on scroll; the large upload box replaced by a paperclip icon (`compact` option on the shared file picker).
- Fixed: page cursor lost precision (two steps saved in the same instant fell between pages); compared in SQL now.
- Fixed: steps and bank bell messages named the Platform Owner who acted.
- Recorded the automatic pick-up as a support-only step.
- Tests: API 66/66; browser 55/55 in English, Kannada and Hindi (agent, bank admin, close and reopen, long thread paging, layout). Regressions: in-app 31/31, messages 37/37, support access 46/46, System Logs API 53/53 and browser 39/39.
