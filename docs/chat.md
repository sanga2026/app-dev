# Chat: one-to-one chats, teams and platform support

Staff chat in the round button at the bottom right of every screen. This page
covers who can talk to whom, how teams work, and what each part of the code does.

## Who can chat with whom

| User | Can start a chat with | Can add to a team |
|---|---|---|
| Bank or branch staff | Anyone active in their own bank (head office and every branch), and platform **support** users (role `SUPPORT`) | Same as the left column |
| Platform users | Other platform users | Other platform users |

- Platform users cannot start a chat with bank staff. Bank staff write first; the
  platform can then reply in that chat, and is listed in the platform user's
  People tab under "Bank staff who wrote to you".
- Customers (role `CUSTOMER`) never appear.
- Platform owners are not offered to bank staff; only support users are.
- The panel is shown when the platform setting `CHAT_ENABLED` is on, the user
  has the `chat` permission, and (bank users only) chat is not switched off for
  the bank under Feature Access.

## What the user sees

- **Chats**: one-to-one chats, newest first, with unread counts and drafts.
  Starred people are listed under Favourites.
- **Teams**: group chats. **New** opens the team form: name (2–80 letters),
  description (optional), and members picked from People. The creator is the
  **organiser**.
- **People**: "Your bank" and "Platform support" groups, searchable, 30 at a time.
- In a chat, each message has **Reply**, **Forward**, and for your own messages
  **Edit** and **Delete** (delete asks "Delete? Yes / No").
  - A reply carries a quote of the original; clicking it scrolls to it.
  - Forward sends a copy to up to 10 chats or people. The copy says *Forwarded*.
  - A deleted message stays as "This message was deleted" for everyone.
- Team details (team name or ⓘ): member list with the Organiser badge.
  - Organiser: rename, change description, add people, remove people,
    make someone else organiser, delete the team.
  - Everyone: leave the team. If the organiser leaves, the longest-standing
    member becomes organiser. If the last member leaves, the team is deleted.
- Every team change is posted as a notice in the chat ("Meena added Tara").
- Read ticks (✓ / blue ✓) show in one-to-one chats only.

## Rules the API enforces

| Rule | Message code |
|---|---|
| Only members can open a chat or its messages (else "not found") | `CHAT.CONVERSATION_NOT_FOUND` |
| Only the organiser renames, adds, removes, hands over or deletes | `CHAT.ORGANISER_ONLY` |
| Team members: own bank's staff and platform support only | `CHAT.MEMBER_NOT_ALLOWED` |
| Platform cannot start a chat with bank staff | `CHAT.PLATFORM_CANNOT_START` |
| Bank staff cannot start a chat outside their bank (support is allowed) | `CHAT.CROSS_BANK_DENIED` |
| Reply must be to a message in the same chat | `CHAT.REPLY_NOT_IN_CHAT` |
| Forward: at most 10 targets, never to another bank's chats, not a deleted message | `CHAT.FORWARD_TOO_MANY`, `CHAT.FORWARD_OTHER_BANK`, `CHAT.CANNOT_FORWARD` |
| Edit/delete own messages only; team notices cannot be changed | `CHAT.NOT_OWN_MESSAGE`, `CHAT.CANNOT_CHANGE_EVENT` |
| Team: name 2–80 letters, at least one other member, at most 100 people | `CHAT.TEAM_NAME_REQUIRED`, `CHAT.TEAM_MEMBERS_REQUIRED`, `CHAT.TEAM_TOO_BIG` |

Attempts to reach someone outside these rules are written to System Logs as warnings.

## Where the data lives

| Table | What | Row-level security |
|---|---|---|
| `chat_conversations` | One row per chat: `kind` DIRECT or TEAM, `bankId` (NULL = platform-only), `name`, `description`, `ownerId`, `directKey` (the two user ids sorted, unique), `lastMessageAt` | Tier B: own bank, or the platform |
| `chat_conversation_members` | Who is in each chat: `role` OWNER/MEMBER, `lastReadAt` (unread = messages after this), `bankId` copy | Tier B |
| `chat_messages` | Messages: `conversationId`, `senderId`, `recipientId` (one-to-one only, for read ticks), `message`, `attachments`, `replyToId`, `forwardedFromId`, `eventType`/`eventData` (team notices), `editedAt`, `isDeleted`, `readAt` | Own bank only; `bankId` NULL rows (platform-only chats) for the platform only |

- A bank chat that includes platform support still belongs to the bank: its
  messages carry the bank's id.
- A platform member reading a bank chat: `ChatService.requireMember` checks
  membership first, then sets `app.current_bank_id` to that chat's bank for the
  rest of the request (the same way tickets do).
- Chat files (`/documents/chat/...`) open for members of the chat that holds the file.
- Old messages are removed after `CHAT_HISTORY_RETENTION_DAYS` days (platform
  setting; 0 or empty keeps everything).

## API

All under `/api/v1/chat`, permission resource `chat`.

| Method | Path | Permission | What |
|---|---|---|---|
| GET | `/contacts?search&group=BANK\|PLATFORM&limit&offset` | read | People I can chat with |
| GET | `/conversations?kind=DIRECT\|TEAM&search&limit&offset` | read | My chats with last message and unread count |
| POST | `/conversations/direct` `{userId}` | read | Open (or start) the one-to-one chat |
| GET | `/conversations/:id` | read | Chat with members |
| GET | `/conversations/:id/messages?before&limit` | read | Messages, newest page first; first page marks read |
| PATCH | `/conversations/:id/read` | read | Mark read |
| GET | `/unread-count` | read | Total unread |
| POST | `/messages` `{conversationId \| recipientId, message, attachments, replyToId}` | create | Send |
| POST | `/messages/:id/forward` `{conversationIds, userIds}` | create | Forward |
| PATCH | `/messages/:id` `{message}` | update | Edit own |
| DELETE | `/messages/:id` | delete | Delete own |
| POST | `/teams` `{name, description, memberIds}` | create | Create team |
| PATCH | `/teams/:id` `{name, description}` | update | Rename (organiser) |
| POST | `/teams/:id/members` `{userIds}` | update | Add people (organiser) |
| DELETE | `/teams/:id/members/:userId` | read | Remove (organiser) or leave (yourself) |
| POST | `/teams/:id/owner` `{userId}` | update | Hand over organiser |
| DELETE | `/teams/:id` | delete | Delete team (organiser) |
| PATCH | `/preferences` | read | Sound, background, Enter to send, favourites |

Live updates over the socket, to every member: `chat:message`,
`chat:message-updated`, `chat:message-deleted`, `chat:read`,
`chat:conversation` (`{id, action: ADDED|UPDATED|REMOVED}`).

## Permissions

- `chat` is a dual-use resource (`DUAL_USE_RESOURCES` in
  `platform-restricted-resources.const.ts`): platform users reach it without a
  support-access grant, because the service only shows chats they are in.
- System roles: Platform Owner and Platform Support now have chat
  read/create/update/delete (seed `05-system-roles`). Auditor and Customer still
  have none.

## Code

- API: `api/src/modules/chat/` (`chat.service.ts`, `chat.controller.ts`,
  `entities/chat-conversation*.entity.ts`, `dto/chat-team.dto.ts`).
- Migration `1787540000000-ChatTeams`. Seed `58-chat-conversations` moves
  messages written before teams into one-to-one chats (safe to re-run).
  Messages: seed `59-system-messages-batch36` (en/kn/hi).
- Portal: `portal/src/app/shared/components/chat-widget/`,
  `shared/services/chat.service.ts`, `shared/models/chat.model.ts`; labels under
  `CHAT.*` in en/kn/hi.
- Help article: `chat-teams`.

## Deploying

```
npm run migration:run
npm run seed
```

## Change log

- 2026-12-20: Teams with an organiser; Chats / Teams / People tabs; platform
  support in People and in teams; platform support can chat (bank staff write
  first); reply, forward, inline delete confirm; team notices; chat files open
  for chat members. Tests: API 50/50, screen 17/17.
