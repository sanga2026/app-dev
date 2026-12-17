# Office server (on-premise) edition

The same Banking OS, installed on a small server inside the bank's office instead of our cloud. Everything works there with no internet: all screens, approvals, withdrawals, day close. Only email and SMS wait for a connection.

This file tracks what was decided, how it works, every message people see, and what is done. Server steps are in [deploy/DEPLOY.md](../deploy/DEPLOY.md), section 7.

## 1. Two ways we deliver, one codebase

| | Cloud (hosted by us) | Office server |
|---|---|---|
| Who it suits | Branches with usable internet | Villages with no or poor internet; banks that do not want their data outside the office |
| Internet needed | Yes (offline mode covers short outages, see [offline-mode.md](offline-mode.md)) | No |
| Hardware | None | One small server (about ₹25–40k) + UPS + two USB backup disks; the bank owns them |
| How they pay | Monthly per branch (billing screens in the app) | One-time install + yearly licence/AMC (licence file) |
| Updates | We install them for everyone | Bank admin installs from the System page: online, or a file on a USB stick |
| Backups | Ours, off-site | Nightly on the server + copy on the USB disk (+ cloud copy if some internet) |
| Support | We see the logs | Support file sent by email/WhatsApp; remote access only if the bank allows it |

The switch is one setting: `DEPLOYMENT_MODE=cloud` or `on-premise` in `deploy/.env` (`new-env.sh <site> on-premise` sets it).

**On an office server:** billing, subscription plans, promotions, reminders and automatic suspension are switched off (hidden in the sidebar and the bank page; the reminder job does not run). The System page appears for the bank admin.

### Updates: how often

- **Planned releases every quarter** (security fixes, new features, rule changes), plus **urgent fixes** when needed.
- We tell each office-server bank by email/WhatsApp. If their server has internet, the bank admin sees "Version X is available" on screen and installs it with two clicks. If not, we send the two files (`banking-os-X.tar.gz` + `.sig`) on a USB stick or by download link, and they upload them on the System page.
- The yearly licence/AMC covers updates. A bank that stops paying keeps working on its version until the licence ends (then viewing only; see 3).

## 2. Keys (ours, never shared)

Two Ed25519 key pairs, made once with `node deploy/tools/release-keys.mjs keygen <folder>`:

- **Licence key** signs licence files.
- **Release key** signs update packages.

The private keys live **outside the repo** at `Banking-App/release-keys/` (made 2026-12-16). Keep two copies somewhere safe (an encrypted USB drive in a locker and a password manager). Without them no new licence or update can be issued; if they leak, anyone can make licences, and we must ship new public keys in a release.

The public keys are built into the API (`api/src/modules/deployment/deployment-keys.ts`). A test build may override them with `LICENCE_PUBLIC_KEY` / `RELEASE_PUBLIC_KEY`; production ignores those.

## 3. Licence

Make one for a bank:

```sh
node deploy/tools/release-keys.mjs licence ../release-keys/licence-private.pem \
  --licensee "Kittur Souharda Co-op" --branches 3 --until 2027-12-31 [--bank-id <uuid>] [--notes "AMC 2027"] --out kittur-2027.lic
```

Send the `.lic` file by email/WhatsApp/USB. The bank admin installs it under **System → Licence** (choose the file or paste its text). It needs no internet: the server checks our signature itself.

| State | When | What works | Who sees what |
|---|---|---|---|
| Trial | First 30 days with no licence | Everything | Bank admin: blue note with days left; staff only in the last 7 days |
| Valid | More than 30 days left | Everything | Nothing shown |
| Ending soon | 30 days or less left | Everything | Amber banner for everyone |
| Grace | Up to 15 days after the end date | Everything | Orange banner: "saving still works until …" |
| Ended | After the grace days (or trial over) | **Viewing and printing only.** Sign-in, reading, the System page and support files still work | Red banner. Nothing is deleted. A new licence works immediately |

Other rules:
- A licence edited by hand (say, more branches) is refused as "not genuine".
- A licence with `--bank-id` only installs on that bank's server.
- **Branch limit:** opening one more branch than the licence allows is refused.
- The server clock is trusted for dates. A bank could turn the clock back; the licence would then just look valid for longer. We accept that risk: our contract, not the clock, is the protection.

## 4. Updates

What happens when the bank admin clicks **Install**:

1. The API checks the package again (our signature over its SHA-256) and writes a request for the **updater**. The API never gets control of Docker itself.
2. The updater (a small container on office servers only) takes a **full backup**. If the backup fails, nothing changes.
3. It loads the new images, copies the new `docker-compose.yml` and scripts (never `.env` or `Caddyfile`), and sets `APP_VERSION`.
4. It restarts the app and waits up to 5 minutes for it to answer.
5. **If it does not answer, it switches back to the old version by itself** and says so on the System page. If the new version had already changed the database, restore the backup from step 2 (DEPLOY.md section 5) and send us the support file.

Staff are signed out for about 5–10 minutes, so it should be done after counter hours. The System page keeps asking until the server answers, then says "Version X is installed".

Online checks use `UPDATE_FEED_URL`, a JSON file we publish per release. `package-offline.sh` writes it (`banking-os-X.feed.json`) when the release key is given.

## 5. Backups

- **Nightly** at `BACKUP_HOUR` on the server: database + documents, checked after writing, kept `BACKUP_KEEP_DAYS` days.
- **USB backup disk:** each backup is also copied to `BACKUP_COPY_DIR`, but only if the disk holds the marker file `BANKING-OS-BACKUP-DISK`. That way an unplugged disk is reported instead of quietly filling the server. Kept `BACKUP_COPY_KEEP_DAYS` days. Two disks, one taken home each week.
- **Cloud copy (optional):** with `BACKUP_S3_*` set, the newest backup is copied to a private bucket every hour. No internet just means it tries again next hour.
- **Back up now** on the System page asks the updater for one at once.
- Restoring stays with us, because it replaces everything entered after the backup.

## 6. Email and SMS without internet

Every email/SMS that fails to send (no internet, provider down) is kept in `outbound_messages` and retried every 10 minutes, waiting longer each time (5, 10, 20, 40, then every 60 minutes). It gives up after 14 days on an office server (2 days on the cloud). The System page shows how many are waiting and has **Send now**.

## 7. Support file

**System → Support → Download support file** gives one JSON file: version, licence, server and database size, last migrations, backups, waiting messages, and errors from the last 14 days. No passwords, no keys, no customer details. The bank sends it to us by email or WhatsApp.

## 8. Who can do what

Permission `system-maintenance` (read = view, update = manage):

- **Bank admin:** both, on an office server only. On the cloud the API refuses them ("managed by the platform team").
- **Platform owner:** both, anywhere.
- **Everyone else:** none. They only see the licence banner.

## 9. Messages people see

Shown in English, Kannada and Hindi (`portal/public/assets/i18n`, API messages in seed batch 26).

**Banner (top of every page):**
- Trial, admin: *"Trial: 12 days left. Install the licence file from your provider before 14 Jan 2027 so saving keeps working."*
- Ending soon: *"The licence ends on 5 Jan 2027 (20 days)."* Admin: *"Ask your provider to renew it and install the new licence file under System."* Staff: *"Your work is not affected. Your bank admin renews it."*
- Grace: *"The licence ended on 11 Dec 2026. Saving still works until 26 Dec 2026."*
- Ended: *"The licence has ended: viewing and printing only. New work cannot be saved. Your records are safe. Please tell your bank admin."*
- Update, admin only: *"Version 1.2.0 is on the server, ready to install."* (See update / Later)

**When a save is refused:**
- *"The licence for this installation ended on {date}. You can still view and print everything. To save new work, ask your provider for a new licence file and upload it under System → Licence."*
- *"The trial period of this installation has ended. …"*
- *"The licence allows {max} branch(es), and all of them are in use. Ask your provider for a licence with more branches."*

**Licence file problems:** not a licence file · not issued by your provider or changed · already ended on {date} · issued for a different bank.

**Update problems:** online checks not set up · could not reach the update server · nothing newer to download · download did not finish · wrong file name · signature file missing · not genuine or damaged · not newer than the running version · an update or backup is already running.

**Install confirmation:** *"The server moves from 1.0.0 to 1.1.0. A full backup is taken first. Everyone is signed out for about 5–10 minutes. If the new version does not start, the old one is started again by itself. Do this after counter hours, when nobody is entering transactions."*

### Short note for the bank (management)

> Your Banking OS runs on your own server in the office, so it works fully even when the internet is down for days. Emails and SMS are sent automatically once a connection is back. Your data is backed up every night on the server and on a USB backup disk; please keep the disk plugged in and swap it with the second one every week. About four times a year we send an update. Your admin installs it from the System page after counter hours, and the system backs up first and puts the old version back by itself if anything goes wrong. Your licence is renewed once a year. Before it ends you will see a reminder on screen, and you will always keep viewing and printing your records.

## 10. On our platform: tracking every customer

Every bank is onboarded the same way on our cloud, with one extra question on the plan step: **"Where will this bank run?"** The answer is stored on the bank (`banks.hostingModel`: `CLOUD` or `ON_PREMISE`) and drives analytics, billing and what the platform can do for it.

| | Cloud bank | Office-server bank (on our cloud) |
|---|---|---|
| What we keep here | Everything: the live bank | A **customer record** only: name, contacts, licences, history |
| Subscription plan | Required; billed once it is deployed | None. It runs on a licence. Subscription tab hidden |
| Its admin | Created active; welcome email sent | Saved as a **contact only**: inactive, no welcome email, cannot sign in here |
| Deploy on the cloud | Yes, from the bank page | Refused (`BANKS.ON_PREMISE_NOT_DEPLOYABLE`) |
| Password reset / resend welcome | From Users → Bank admins (emailed) | Refused: done on their own server (System page) |
| Licences tab | Not shown | Issue, renew and download licence files |

On an office server itself, every bank is `ON_PREMISE` and no plan is asked for.

**Moving a bank** (bank page → *Move to the cloud* / *Move to an office server*, platform only, reason required):
- To an office server: the bank must be undeployed first (reason *Moved to an office server*); its data is then moved to the office server by our engineer.
- To the cloud: a plan is needed if it has none; its contact-only admin is switched on and emailed a sign-in link. Deploy it once its setup checklist is done.

**Reasons are required** to suspend a bank, undeploy a bank, suspend or undeploy a branch, and to move a bank. "Other" also needs a short note. Reactivating needs no reason. Automatic suspensions by the billing job are recorded as *Bill not paid*, by *Automatic*. Every change is kept in `tenant_lifecycle_events` and shown on the bank page → **History**, and on the platform dashboard.

| Action | Reasons |
|---|---|
| Suspend a bank | Bill not paid · Compliance or regulator · Bank asked for it · Security concern · Contract ended · Moved to an office server · Other |
| Undeploy a bank | Setup not finished · Compliance or regulator · Bank asked for it · Bill not paid · Moved to an office server · Other |
| Suspend a branch | Branch closed · Merged with another branch · Closed for a while · Bill not paid · Bank asked for it · Compliance or regulator · Other |
| Move a bank | Bank asked for it · Poor or no internet · Wants data kept in the office · Cost · Other |

**Users → Bank admins** (platform only): the admin we created for each bank at onboarding, with bank, cloud/office, state (*Signed in*, *Not signed in yet*, *Locked*, *Turned off*, *Contact only*) and last sign-in. Actions: **Resend welcome** and **Reset password**. On the cloud the new password is always emailed; nobody on the platform sees it. On an office server (often no email) the reset can show the temporary password once on screen instead. Other bank staff stay behind support access, as before. This needs `banks: viewAdmin`, now part of the Platform Owner role (it was missing, so these two buttons used to be refused).

**Licences from the platform** (bank page → Licences, or **Office servers**): needs `LICENCE_SIGNING_KEY_FILE` on the platform server, pointing at the licence private key, mounted read-only. Without it the page says so, and licences are made with `deploy/tools/release-keys.mjs` as in section 3. Platform-issued licences leave `bankId` empty, because the office server's own copy of the bank has a different id.

**Office servers page** (sidebar, platform only, cloud only):
- *Servers:* every office-server bank with its licence state (valid, ends within 60 days, ended, none), branches allowed, last check-in and the version it reported.
- *Releases:* paste the feed entry `package-offline.sh` printed to publish a release; withdraw one to stop offering it. Office servers point `UPDATE_FEED_URL` at `https://<platform>/api/v1/releases/feed`. That public address needs no sign-in; it names the newest release. Each check sends the server's licence id and version, which is how we see who runs what. Offices with no internet never check in.

**Platform dashboard → Our customers:** all banks split cloud / office server, new this month; cloud live / setting up / suspended, branches active, users signed in in the last 30 days; office servers by licence state, checked in within 7 days, not on the newest version; the most common stop reasons in the last year; recent changes. Office-server banks are left out of the "awaiting initial deposit" list.

Permission `platform-customers` (read / update): Platform Owner both, Platform Support read, everyone else none.

Where it lives: `api/src/modules/tenant-lifecycle/` (reasons, history), `api/src/modules/platform-customers/` (analytics, bank admins, licences, releases, public feed), migration `1787340000000-AddHostingLifecycleLicences`, messages seed `38-system-messages-batch27`; portal `shared/components/ui/lifecycle-reason/`, `features/admin/banks/bank-detail/tabs/bank-lifecycle|bank-licences/`, `features/manage-users/bank-admins/`, `features/admin/office-servers/`, `shared/components/dashboard/customer-analytics/`.

## 11. Where it lives

- API: `api/src/modules/deployment/` (config, keys, licence service + middleware, updates, backups, support, controller); outbox in `api/src/common/messaging/outbound-queue.service.ts`. Migration `1787330000000-AddInstallationStateAndOutbox`, messages seed `37-system-messages-batch26`.
- Portal: `features/admin/system/` (page + four tabs), `shared/components/licence-banner/`, `core/services/deployment.service.ts`; sidebar flags `cloudOnly` / `onPremiseOnly`.
- Deploy: `deploy/updater/updater.sh`, `updater` service (profile `on-premise`) in `docker-compose.yml`, `scripts/backup-now.sh` (disk copy), `scripts/package-offline.sh` (signing), `tools/release-keys.mjs`.

## 12. Progress

- [x] Mode switch; billing off on office servers
- [x] Signed licence file: trial, valid, ending soon, grace, ended, branch limit
- [x] System page: Licence, Updates, Backups, Support
- [x] Signed update packages: online check + download, or upload from USB
- [x] Updater: backup first, install, health check, roll back by itself
- [x] Backup copy to a USB disk (marker file), optional cloud copy, Back up now
- [x] Email/SMS retry queue
- [x] Support file
- [x] Messages in English, Kannada and Hindi
- [ ] **First real run with Docker** (images, the updater against real containers, a real USB disk): not possible on the dev PC
- [ ] Real feed host for `UPDATE_FEED_URL`
- [ ] Dashboard quick actions greyed out when the licence has ended (today the save is refused with the message instead)
- [ ] Contract text: licence/AMC terms, the bank's IT duties (UPS, disks)
- [x] Onboarding asks cloud or office server; office-server banks are customer records on the cloud (no plan, contact-only admin, never deployed)
- [x] Reasons required to suspend / undeploy banks and branches and to move a bank; life history per bank
- [x] Users → Bank admins: state, resend welcome, reset password
- [x] Licences issued from the platform; Office servers page (licence state, version check-in); releases and the public update feed
- [x] Platform dashboard: Our customers (cloud vs office server analytics)
- [ ] Office-server-only paths not yet run live: on-screen password reset, onboarding locked to office server

## 13. Change log

- **2026-12-16** Built the office-server edition.
  - Tests: API 50/50 (licence states, forged files, branch limit, upload/download/verify, install and backup requests, support file, permissions); updater script 22/22 against a stand-in `docker` (backup, install, roll back, damaged file, failed backup, failed image load, safe script replacement); System page in Chrome on the production build, all screen checks passed.
  - Fixed along the way: a global response rewriter replaced any field named `updater`, so the status field is now `updaterJob`; package hashes are cached; versions with `+` are refused because Docker tags cannot hold it; running scripts are replaced by copy-then-rename.
- **2026-12-16 (later)** Platform side of cloud vs office server (section 10).
  - Tests: API 73/73 (both hosting models at onboarding, deploy refused, admin help refused for office banks, every reason rule, history with branch names, moves both ways with plan and welcome, bank-admin list and filters, emailed reset, licence issue/verify/download with the office server's own check, releases, public feed check-in, analytics counts against the database, permissions); browser test on the production build: dashboard figures, hosting filter, a full office-server onboarding through the wizard, licence issue from the screen, history, suspend with reason, move dialog, bank admins, Office servers page; no browser errors.
  - Fixed along the way: Platform Owner lacked `banks: viewAdmin`, so resend welcome / reset password for a bank's admin were always refused; resetting a password waited on the mail server inside the request's database transaction and failed when mail was slow (now sent after the save, like welcome emails); moving a bank to the cloud failed while saving; office-server banks showed in the dashboard's deposit list.
