# Email and SMS setup

Banking OS sends three kinds of message outside the app:

| Message | Email | SMS / WhatsApp |
|---|---|---|
| Welcome: login ID and temporary password, or a set-password link | yes | yes |
| Billing reminders: due in 7 days, tomorrow | yes | no |
| Billing reminders: due today, overdue, bank or branch suspended | yes | yes |
| Loan repayment reminders to customers | yes | no |

Every message is also shown in the app. You can turn each channel off for the whole platform (**Platform settings → Notifications**) or for a single bank (**Feature access**).

Once you've entered the settings below, restart the API (`docker compose up -d api`). Then open **Platform settings → Email & SMS delivery**:
- **Check sign-in** confirms the mail server accepts your login.
- **Send test** sends one message to you.

The card shows *Working*, *Failing* with the provider's reason, or *Not set up*.

---

## 1. Email

Any SMTP provider works. Set these in `deploy/.env`:

```
MAIL_HOST=…   MAIL_PORT=587   MAIL_USER=…   MAIL_PASS=…
MAIL_FROM=no-reply@yourcompany.in   MAIL_FROM_NAME=Banking OS
```

Port 587 uses STARTTLS and port 465 uses TLS. Both are encrypted, and the API won't send over an unencrypted connection on those ports.

| Provider | MAIL_HOST | Notes |
|---|---|---|
| Amazon SES (Mumbai) | `email-smtp.ap-south-1.amazonaws.com` | Cheapest at volume. Create SMTP credentials in the SES console and verify your domain. Ask AWS to move you out of the sandbox, which takes about a day. |
| Zoho Mail | `smtp.zoho.in` | Good if you already use Zoho. Use an app-specific password. |
| Brevo | `smtp-relay.brevo.com` | Free tier of 300 emails a day, which is enough for testing. |
| Google Workspace | `smtp.gmail.com` | Use an **app password**: 2-step sign-in must be on and the normal password is refused. Limit of about 2,000 emails a day. |

**Make sure mail doesn't land in spam.** At your domain's DNS provider, add the **SPF** and **DKIM** records your email provider gives you, plus a **DMARC** record. Without them, bank staff will find welcome emails in spam, or not get them at all.

**`535 authentication failed`** means the username or password is wrong, or the provider wants an app password.

## 2. SMS (India): DLT registration comes first

Indian telecom operators only deliver business SMS whose wording was **registered in advance** on a DLT portal (Jio, Airtel, Vodafone Idea or BSNL). That rule comes from TRAI, not from us. Allow 1–2 weeks the first time.

1. **Register your company** as a "Principal Entity" on any DLT portal. You'll need your GST certificate and PAN. You get an Entity ID.
2. **Register a sender ID (header):** 6 letters, for example `BNKOSA`.
3. **Register one template per message**, category *Service – Implicit*. Use the wording below, or your own with the same number of `{#var#}` slots in the same order. Each `{#var#}` holds up to 30 characters.

| Purpose (env name) | Suggested DLT wording | Variables, in order |
|---|---|---|
| `WELCOME_PASSWORD` | `Welcome to Banking OS. Login ID {#var#} Temporary password {#var#} Sign in at {#var#} and set a new password. -BNKOSA` | login ID, temporary password, site address |
| `WELCOME_LINK` | `Welcome to Banking OS. Login ID {#var#}. Set your password here: {#var#} (valid 72 hours). -BNKOSA` | login ID, set-password link |
| `BILLING` | `Banking OS: subscription payment for {#var#} is {#var#}. Amount outstanding {#var#}, date {#var#}. Please pay to avoid interruption. -BNKOSA` | bank or branch name, status ("due today", "overdue", "suspended"), amount, date |
| `TEST` | `Test message from {#var#}. SMS delivery works. -BNKOSA` | "Banking OS" |

Links longer than 30 characters need the template's variable to be the **URL** type, or a short domain.

4. **In MSG91** (msg91.com):
   - add the DLT Entity ID and sender ID;
   - for each template, create a **Flow** and paste the DLT template ID;
   - name the variables `var1`, `var2`, … in the order above.

   Copy each Flow ID into `.env`:

```
MSG91_AUTH_KEY=…            MSG91_SENDER_ID=BNKOSA
MSG91_SMS_TEMPLATE_WELCOME_PASSWORD=<flow id>
MSG91_SMS_TEMPLATE_WELCOME_LINK=<flow id>
MSG91_SMS_TEMPLATE_BILLING=<flow id>
MSG91_SMS_TEMPLATE_TEST=<flow id>
```

Any purpose without its own template isn't sent by SMS. Email and the in-app notice still go out.

## 3. WhatsApp (optional)

You need a WhatsApp Business number connected in MSG91, and each template approved by Meta. Approval usually takes minutes to a day. Use the same wording and variable order as the SMS table, without the `-BNKOSA` ending. Meta numbers the variables `{{1}}`, `{{2}}`, and so on.

```
MSG91_WHATSAPP_INTEGRATED_NUMBER=91XXXXXXXXXX
MSG91_WHATSAPP_NAMESPACE=<from MSG91>
MSG91_WHATSAPP_LANGUAGE=en
MSG91_WHATSAPP_TEMPLATE_BILLING=<template name>   (and _WELCOME_PASSWORD, _WELCOME_LINK, _TEST)
```

## 3a. One template per message (optional, recommended)

The table above covers only the sign-in and billing messages. Customer alerts (credit, debit, loan, deposit and others) each have their own wording on the **Messages** page, in English, Kannada and Hindi.

To send them by SMS:
1. On the Messages page, open a template and copy its **DLT text**.
2. Register that text on DLT.
3. Paste the approved id (or the MSG91 flow id) into the template's **DLT template id**.

A template with no id uses the general template, if one is set; otherwise its SMS is logged as "Not sent". Email needs none of this. Details: [docs/messages.md](../docs/messages.md).

## 4. Check it

- **Platform settings → Email & SMS delivery:** run *Send test* for each channel and confirm it arrives on a real phone or inbox. "Accepted" only means the provider took the message.
- Create a test user with your own email and phone, and check that the welcome message arrives on every channel.
- **System logs** lists every message that couldn't be delivered, with the reason.
