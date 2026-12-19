# Messages (email, SMS, WhatsApp)

Every message the system sends outside the app, who controls it, and how a bank changes the wording. Server setup (mail account, MSG91, DLT) is in [deploy/MESSAGING.md](../deploy/MESSAGING.md).

## The 20 messages

| Section | Message | Goes to | Can be switched off by |
|---|---|---|---|
| Transactions | Money credited, Money debited, Pigmy collection received, Interest credited | Customer | Bank |
| Customers and accounts | New customer registered, Account opened, Account closed | Customer | Bank |
| Loans | Loan disbursed, Loan repayment received, Loan overdue reminder | Customer | Bank |
| Fixed deposits | Deposit renewed, Deposit matured | Customer | Bank |
| Staff | Approval waiting, Loan overdue — follow up | Bank staff | Bank |
| Staff | New user — set your password, New user — temporary password | Bank staff | Nobody (needed to sign in) |
| Platform to banks | Bill due soon, Bill due today, Bill overdue, Service suspended | Bank admins | Platform only |

The list lives in `api/src/modules/message-templates/message-catalog.ts`. Each message can go by email, SMS and WhatsApp.

## Who controls what

- **Every message starts switched on** for a new bank, on every channel.
- **The bank** switches any customer or staff message off per channel on its **Messages** page. Each SMS and WhatsApp costs money; email is free.
- **The platform** can switch any message off for every bank. A bank then sees it locked ("Switched off by the platform").
- **Sign-in messages** can't be switched off.
- **Not in the plan:** when a bank's plan leaves out SMS, WhatsApp or email notifications, those switches are locked and nothing is sent that way.

Who may open the page is set by the `message-templates` permission: Platform Owner and Bank Admin have full access, other staff can only look, and customers have none.

## Wording: templates

A template is the wording of one message, for one channel, in one language.

- **Delivered templates:** the platform ships one for every message, channel and language: 20 × 3 × 3 = 180. They can't be changed or deleted, not even by the platform. The platform can only set the provider template id on them and switch them on or off.
- **Platform's own templates:** the platform can write its own and make one the default every bank gets.
- **Bank's own templates:** a bank copies any template, or writes one from scratch, and chooses it under **Messages** for that message, channel and language.
- **Which one goes out:** the bank's choice, otherwise the platform default, otherwise the delivered template. If there's none in the customer's language, the English one is used.
- **Language:** the customer's own language if set, else the bank's setting on the Look & language tab, else the branch's data-entry language, else English.

### Values

`{{customer.name}}`, `{{txn.amount}}` and so on are filled in when the message is sent. The editor lists only the values that message can use, and saving refuses any other. The temporary password can never go in an email.

### Email formatting

`**bold**`, `[text](link)` and `[[Button]](link)`. A blank line starts a new paragraph. The email uses the bank's sender name, colour and footer (Look & language tab).

### SMS and DLT

- Indian SMS needs each wording registered on DLT. The editor shows the **DLT text**, the wording with every value replaced by `{#var#}`, with a copy button.
- After approval, paste the DLT template id or MSG91 flow id into **DLT template id**. The values go to the provider in the order they appear in the text.
- A template with no id falls back to the server's per-purpose template (welcome, billing, see MESSAGING.md), or else the general one. With neither, the SMS is logged as "Not sent".
- One SMS holds 160 letters, or 70 in Kannada or Hindi. Longer messages go in parts, and each part is charged. The editor shows the part count.

### WhatsApp

Enter the name of the template Meta approved in **WhatsApp template name**.

## Sent and billing

- `message_log` keeps one row per message: the result (Sent, Will retry, Failed, Not sent), the reason, a shortened address and the SMS parts. **It never keeps the message text.** The Sent tab shows these rows.
- Messages that fail go to the outbound queue, which retries them and updates the log row.
- **Plans:** each plan has free SMS parts, WhatsApp messages and emails each month, plus a price per item after that. The monthly bill adds an SMS, WhatsApp or Emails line beyond the free amount. Starting prices:

| Plan | SMS free | Price per SMS part | WhatsApp free | Price per WhatsApp |
|---|---|---|---|---|
| Pay as you go | 0 | ₹0.30 | 0 | ₹1.00 |
| Bronze | 250 | ₹0.28 | 50 | ₹0.95 |
| Silver | 500 | ₹0.25 | 100 | ₹0.90 |
| Gold | 2,000 | ₹0.22 | 500 | ₹0.85 |
| Platinum | 10,000 | ₹0.20 | 2,000 | ₹0.80 |

  Email is free and custom plans start at zero. Change prices in **Subscription plans → edit plan → Messages**.
- **Where banks see it:** the bank's **Subscription** tab has a "Messages this period" card: used vs free and the charge per channel. Its total charge, the billing progress and the platform Billing overview all include the message charge, worked out the same way as the bill.
- **Price changes:** a subscription keeps the prices it was given (like every other plan term) until its plan changes. Subscriptions made before message prices existed got their plan's prices once, from the seed (`07-subscription-plans.seed.ts`).

## In-app alerts (the bell)

The Communication page has an **In-app alerts** tab next to Messages. It lists every bell message the app sends to staff: 34 alerts in 7 groups, each with who sends it, who gets it and which page it opens.

| Group | Alerts | Goes to |
|---|---|---|
| Customers and KYC | waiting for KYC, sent back for KYC, verified, rejected | KYC approvers of the branch; the person who registered the customer |
| Loans | waiting, above every branch limit, resubmitted, withdrawn, approved, rejected, disbursed, overdue | the approver whose limit covers it; the loan officer; for overdue also the branch managers and the bank admin |
| Deposits and interest | renewed, auto-renewed, closed, interest credited | the person who opened the account |
| Ledger and vouchers | voucher waiting/approved/rejected, adjustment waiting/approved/rejected, ledger head asked/created/sent back | the approvers on the list; the person who entered it |
| Support | ticket reply; platform asked, opened, finished | the ticket raiser; bank admins or the branch managers |
| From the platform to banks | bill reminder, service suspended | bank admins or the branch managers |
| To platform staff | access approved, refused, ended | the platform person who asked |

**Who gets a bell message.** It goes only to the people named for that alert, never to the whole bank. On top of that, every alert names the page it opens, and a person whose role cannot open that page does not get it. A branch user is sent to the branch's own page (`/branch/accounts/…`), never to a bank screen they cannot open; old bell messages stored with a bank-screen link are rewritten the same way when clicked. Nobody is told about their own action. A switched-off or inactive user gets nothing.

**Switches.** A bank admin can switch any alert off for the bank, or a whole group. Two kinds are locked: the platform-access alerts (always on, so a bank always knows when support looks at its data) and the bill alerts (set by the platform). The platform can switch the bank alerts for all banks.

**Wording.** Each alert has a delivered template in English, Kannada and Hindi (102 in all), read-only like the other standard templates. A bank can copy one, write its own title and text with values such as `{{alert.name}}`, `{{alert.amount}}` or `{{alert.stage}}`, and pick it as the bank's choice. The person gets the wording in their own app language. The editor shows the alert as it will look in the bell list.

**Counting.** The tab shows how many bell messages each alert sent this month. Bell messages are free; they are not billed.

## Code

- **API module:** `api/src/modules/message-templates/`.
  - `MessageCenterService`: the switches, choosing the template, filling it in, sending and logging. It always runs after the request has been saved and outside the request's transaction.
  - `BankingMessagesService`: the hooks called by accounts, customers, loans, deposits, interest and approvals.
- **Portal:** `features/message-templates/`, with the list page and `editor/`.
- **In-app alerts:** `inapp-catalog.ts` (the 34 alerts, who gets them, the page they open, the wording); `notifications.service.ts` `notify()` checks the switch, the permission and the link and fills the wording; seed `49-inapp-alerts.seed.ts`.
- **Seeds:** `45-standard-messages.data.ts` holds the delivered wording in English, Kannada and Hindi. Run `npm run seed` after changing it; saved provider ids and on/off settings are kept.

## Change log

- **2026-12-19:** In-app alerts on the Communication page: 34 bell alerts with sender, receiver and page, bank switches, 102 delivered templates in three languages, own wording, bell preview. Bell messages now go only to the named people who can open the page; branch users get branch links (fixes the manager's overdue alert opening Access Denied). Overdue reminder button no longer fails when the mail server is slow: the customer's message is sent after the save.
- **2026-12-17:** Device preview: phone, WhatsApp chat, phone mail app and desktop browser. Message charges added to the Subscription tab, billing progress and platform Billing overview. Existing subscriptions given their plan's message prices. Sidebar item renamed "Email, SMS & WhatsApp" so it isn't confused with the system "Messages" page.
- **2026-12-17:** First version: 20 messages, 180 delivered templates, per-bank switches, own templates, Look & language, Sent log, message prices on plans.
