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

## Trusted devices (24 Dec 2026)

A password alone never opens an account on a new device.

- **Device key:** the web app and the Pigmy Collect app each make a random key on first use and keep it across sign-outs (web: `localStorage.device_key`; app: `device.key`). The server stores only a hash of user id + key in `trusted_devices`.
- **Known device:** signs straight in and stays signed in (refresh token lives 180 days, renewed on use; the session-expiry setting does not end trusted sessions) until the user signs out, removes the device, or signs it out from Profile → Active sessions.
- **First device:** a user with no trusted device yet (first sign-in, or the first since this came in) and none of their devices online gets this one trusted without asking.
- **New device:** held for approval (`{pending:true}`):
  - by the user's own signed-in device (60 seconds), else
  - by an online branch manager / bank admin of the same bank and branch (5 minutes; the request names the user). Platform users: an online platform owner.
  - Nobody online to ask → refused with `AUTH.NEW_DEVICE_NO_APPROVER`.
  - Approve trusts the device and records who approved; decline is logged. Approve/decline go to the audit log.
- **Profile → Active sessions:** trusted sessions carry a Trusted badge; the **Trusted devices** list shows each device with Remove. Removing a device, or ending one of its sessions, untrusts it and ends its sessions.
- **8-hour sign-out fixed:** the web app kept the refresh token in sessionStorage and treated an expired 8-hour access token as signed out. The refresh token is now in localStorage and an expired access token is renewed with it.
- Sign-in stays limited to 5 tries a minute per person.
- Tests: `m62-devices` (API, 22 checks), `s99-app-device` (app waiting/approve/decline, 13), `s100-web-devices` (Profile + expired token, 8).

## Change log

### 2026-12-25: user management
- **Hole closed:** a branch manager could create a user with the Bank Administrator role (at staff level, because that role has no manager tier). Branch-level users must now cover every permission of a role to give it, at any level; same rule to edit a user. API test m41: Bank Admin and Auditor refused (403) for a branch manager.
- **Duties tied to the role:** Loan/KYC/Voucher/Adjustment approver and Pigmy collector ticks are refused (400) unless the role has the matching permission. Two existing users have old mismatched ticks; their pages show them in amber.
- The user page now gets bank, branch and role permissions (it said "Platform" for branch users before), the list returns `isLocked` (the Locked badge never showed), and the Loan Officer standard role had lost its Standard flag and was hidden from every bank's role list; the seed now restores the flag.

### 2026-12-25: roles and permissions only
- **Rule**: access is decided only by the permissions in a person's role, never by the role's name, so custom roles work like standard ones.
- **Removed role-name checks** in the portal: the role rank list, the Branch Manager check in "can manage user", in branch billing and in Manage Users, the user level from the role name, the approver defaults and the platform-role list. These now come from permissions and the role's level settings.
- **New permissions**:
  - `dashboard:finance` (Home page money figures and charts) and `dashboard:followUps`;
  - `billing:read|pay|changePlan` (branch and bank Billing);
  - chat help desk / platform contact.
  - Standard roles and 18 of 19 existing custom roles were given them by seed 63.
- **Who may change a user**: one rule, `UserReach`, in the API (users service) and the portal. It covers reach (platform / own bank / own branch) and level (senior over junior). At the same level, the editor's permissions must cover the target's. Platform roles are given only by the platform.
- **Roles page**: card list (Standard/Custom, users, permissions on, level), filter by type, and a Copy button. The editor has sections, search, "Switched on only" and locks on switches you do not hold.
  - Copying keeps only the copier's permissions and lists what was left out, so head office cannot build counter roles; branch managers can.
  - Roles are open to branch managers (copy and edit for their staff). Bank Admin can delete custom roles no one uses; Branch Manager cannot delete.
- **Menu**: Branch Profile is its own menu item (data permission `branches`); Billing items need `billing:read`. Menu items have a separate `dataResource`.
- **Shared chart of accounts**: its add/edit/remove switches are platform-only (hidden from bank roles). The API refuses them for anyone in a bank (`GL_CATALOGUE.PLATFORM_ONLY`); banks keep View.
- **Checks**:
  - API script m40: all pass. It covers type filter, copy left-outs, staff refused, delete rules, billing and dashboard refusals for staff, the five user-reach cases and shared-chart writes refused.
  - Screen test s110: all pass, in English and Kannada. It covers the branch manager's roles list, the copy window, the role page, sections, "Switched on only", matching counts (50 / 156 for Branch Staff), and a staff Home page with no charts, no refused calls and no Billing menu.
- **Left as is**: 12 old `PBAC_SUPER_*` test system roles with no users remain in the database.

### 2026-12-20: security and speed review
- Found and fixed: `GET /global-settings` gave every setting to anyone; now only display settings without sign-in.
- Found and fixed: uploads trusted the browser's file type and kept the uploader's extension; now the content is checked and the extension comes from the checked type.
- Found and fixed: a teller could read another branch's change history.
- Added: content security policy and opener policy on the web server; weak-secret refusal at start-up.
- Dependencies updated within their versions (Nest, Express pieces, multer, socket.io, Angular 21.2.28, nodemailer 10): API from 24 flagged packages (2 critical) to 3 moderate; shipped portal from 7 high to 0.
- Checked and fine: 574 routes need sign-in except the public list; no cross-bank leak on 374 routes; 42 of 44 branch routes refuse another branch's teller (the branch profile is shared inside a bank on purpose); webhook signatures; raw SQL; error bodies.
- Speed: app start made 8 look-up calls twice (offline warm-up started twice); now once. All screens' calls under 0.5 s.

## Roles are made by head office (2026-12-25)

- **Only head office changes roles.** `RolesService.assertHeadOffice` refuses create, copy, edit, switch on/off and delete for any branch user (a bank user with a branch), whatever their role holds. The code is `ROLES.HEAD_OFFICE_ONLY` (en/kn/hi). The standard Branch Manager role now has only **View** on roles, so branches see the bank's roles and give them to staff in Manage Users. Every role belongs to the bank (`roles."bankId"`), so all branches use the same ones.
- **What head office may grant.** A bank's head office may switch on its own permissions plus every permission carried by the platform's standard bank roles (`bankGrantable`, built from the bankId-null standard templates, platform roles left out). So the bank admin can build counter roles such as a cashier with deposits, without doing counter work themselves. `roles.grantAny`, `roles.manageSystem`, platform identity and the shared chart's add/edit/delete stay out (all refused, 403). `GET /roles/grantable` gives the role editor the same list; a branch user gets `{}`.
- **Portal.** `AuthService.canManageRoles()` hides New Role, Copy, Edit, switch on/off and Delete from branch users, and the Roles page shows a "made by head office" note. `canGrant()` unlocks the switches head office may give.
- **Bug fixed.** `role.model.ts` listed the shared chart twice, and the first copy did not mark add/edit/delete as platform-only, so bank editors showed them (the API refused them anyway). The duplicate is gone; permission totals are now out of 152.
- **Checks.** m40-roles 34/34, including the branch manager being refused copy/create/edit/delete, head office granting `accounting.create` and `loans.approve`, and platform-only switches refused. m50 (4/4): a branch user whose custom role carries every role permission is still refused. Screen test s119 (12/12, English and Kannada). Regression: m41 11, m42 12, m45 27, s111-users 27.

