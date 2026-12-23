# Security

How Banking OS keeps each bank's data safe, layer by layer, and how each layer was
checked. Re-run the checks in "How to check" after any change to sign-in, permissions,
uploads or the web server.

## Layers

| Layer | What protects it |
|---|---|
| Web server (Caddy) | HTTPS only (HSTS), no framing, no type sniffing, referrer and device-permission limits, **content security policy**: scripts only from this site (plus Razorpay checkout), one allowed inline snippet (Angular's stylesheet loader, by hash), no plugins, no outside forms except the payment gateways. |
| API entry | Security headers (helmet), CORS only for the portal's address, 100 KB body limit (4 MB for form designs, 1 MB for gateway webhooks), unknown fields refused (`whitelist` + `forbidNonWhitelisted`). |
| Sign-in | bcrypt (cost 12) passwords with the bank password rule, lock-out after `MAX_LOGIN_ATTEMPTS`, 5 tries a minute per person, one active session per person with approval on a new device, first sign-in forces a new password. |
| Tokens | Short-lived access token; refresh token rotates on every use and only the latest one works (a stolen older token is refused); session expiry from login. A production server refuses to start with a missing, short (< 32), placeholder or shared token secret. |
| Every route | A sign-in guard on every controller and a permission per route (`@RequirePermissions`, see the permission matrix). Only these answer without sign-in: health, sign-in, set first password, sign-in approval polling, the payment gateway webhook (signature checked, constant-time, Stripe 5-minute replay window, amount must match to the paisa), the language list, the update feed version, and the public settings. |
| Bank isolation | Postgres row-level security on every bank table: a user's requests only ever see their own bank, whatever ids they send. |
| Branch isolation | Branch staff are limited to their own branch in the routes (customers, accounts, loans, transactions, change history). |
| Settings | Without sign-in only display settings are given out (support contacts, about text, platform name, sign-up switch, page sizes, upload size). Everything else (lock-out count, log, billing, retention settings) needs a sign-in. |
| Uploads | Only PNG, JPEG, WEBP, GIF and PDF; the file's first bytes must really be that type (a renamed page or program is refused); saved under a random name with the extension of the checked type; served only through the signed-in documents route with `nosniff` and a sandboxed content policy; size limit from the platform setting with a hard ceiling. |
| Database queries | Values always passed as parameters; the only text built into queries is fixed in the code (sort orders, date ranges). |
| Errors | An unexpected failure answers "Internal server error" only; details go to System Logs. |
| Dependencies | `npm audit` on what ships: API 0 high/critical, portal 0. |

## How to check

Scripts live with the regression tests (scratchpad `reg/`):

- `sec-noauth.mjs`: calls all ~574 routes with no sign-in; only the public list above may answer.
- `sec-crossbank.mjs`: as one bank's admin, calls every bank/branch route with another bank's ids; any answer must contain only the caller's own bank.
- `sec-crossbranch.mjs`: as a teller of one branch, reads every branch route with another branch's real ids; nothing of the other branch may come back.
- `sec-verify.mjs`: public vs signed-in settings, renamed-file uploads, branch change history.
- `csp-probe.mjs`: opens the main screens and an invoice preview with the content security policy on; nothing may be blocked.
- `npm audit --omit=dev` in `api/` and `portal/`.

## Known and accepted

- 3 moderate advisories in TypeORM's file-pattern helper (used at start-up on our own paths, never on user input); the fix needs TypeORM 1.x.
- Build and test tools of the portal have advisories; they never reach a customer's PC.
- A refresh token that is reused is refused but does not end the session (ending it would also sign out a second tab of the same person).

## Change log

### 2026-12-20: security and speed review
- Found and fixed: `GET /global-settings` gave every setting to anyone; now only display settings without sign-in.
- Found and fixed: uploads trusted the browser's file type and kept the uploader's extension; now the content is checked and the extension comes from the checked type.
- Found and fixed: a teller could read another branch's change history.
- Added: content security policy and opener policy on the web server; weak-secret refusal at start-up.
- Dependencies updated within their versions (Nest, Express pieces, multer, socket.io, Angular 21.2.28, nodemailer 10): API from 24 flagged packages (2 critical) to 3 moderate; shipped portal from 7 high to 0.
- Checked and fine: 574 routes need sign-in except the public list; no cross-bank leak on 374 routes; 42 of 44 branch routes refuse another branch's teller (the branch profile is shared inside a bank on purpose); webhook signatures; raw SQL; error bodies.
- Speed: app start made 8 look-up calls twice (offline warm-up started twice); now once. All screens' calls under 0.5 s.
