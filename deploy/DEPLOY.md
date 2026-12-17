# Deploying Banking OS

One server runs everything in Docker:

```
 browser ──HTTPS──► web (Caddy) ──► api (NestJS) ──► db (PostgreSQL 18)
                     │ portal files      │ uploads volume       ▲
                     │ automatic HTTPS   │                      │
                                          backup (nightly) ──────┘ → deploy/backups
```

The same files cover all three ways of running it:
- **Our hosted test site (UAT):** where banks test before going live.
- **Our hosted live site (SaaS):** where banks run day to day.
- **A bank's own server:** on-premise, where internet access is optional.

Give each its own server and its own `.env`, and never share a database between them.

## 1. Server

| | Test site (up to ~5 banks) | Live, per ~20 banks |
|---|---|---|
| CPU / RAM | 2 vCPU / 4 GB | 4 vCPU / 8–16 GB |
| Disk | 60 GB SSD | 200 GB SSD + separate backup storage |
| OS | Ubuntu 24.04 LTS | Ubuntu 24.04 LTS |
| Location | India region (AWS Mumbai `ap-south-1`, Azure Central India, or an Indian data centre). Bank data stays in India. | same |

Install Docker Engine with the Compose plugin ([docs.docker.com/engine/install/ubuntu](https://docs.docker.com/engine/install/ubuntu/)).

Firewall: open only **80** and **443**, plus **22** for SSH from your office IP. The database is never exposed to the outside.

## 2. First install

```sh
git clone <repo> /opt/banking-os && cd /opt/banking-os/deploy
./scripts/new-env.sh uat.yourcompany.in    # writes .env with fresh secrets, prints the owner password
nano .env                                  # PLATFORM_OWNER_EMAIL, MAIL_*, MSG91_* (MESSAGING.md)
docker compose up -d --build               # first build takes ~5 minutes
docker compose logs -f api                 # wait for "Banking OS API is live"
```

1. Point the domain's DNS **A record** at the server *before* the first start, or Caddy can't get the HTTPS certificate.
2. Open `https://uat.yourcompany.in` and sign in as the platform owner, using the password `new-env.sh` printed. Change it straight away.
3. Open **Platform settings → Email & SMS delivery**, then use *Check sign-in* and *Send test*.

The API container applies database migrations and reference data on every start. You never run SQL by hand.

## 3. Updating to a new version

```sh
cd /opt/banking-os && git pull
cd deploy
docker compose exec backup /scripts/backup-now.sh   # always back up first
docker compose up -d --build
docker compose logs --tail=50 api                   # migrations ran, API is live
```

The site is unavailable for about 30 seconds while the API restarts. Update outside banking hours, and tell the banks in advance.

**Rollback:** check out the previous version and run `docker compose up -d --build`. If a migration changed the data, restore that morning's backup (section 5).

**Branch PCs pick up the new version by themselves.** Within 30 minutes, or the next time the window is brought back into view, each open copy downloads it in the background and shows *"A new version of Banking OS is ready"* with a **Reload** button. Staff reload when they've finished what they're entering; nothing reloads on its own. Anyone who closes the app gets the new version the next time they open it.

### Installing on branch PCs

Banking OS runs in the browser and can also be installed as an app with its own desktop icon and window. There's nothing to download or set up on the PC.

- **Chrome or Edge on Windows:** open the site, sign in, then click **Install app** in the top bar. The same option is on the sign-in page, and in the install icon at the right end of the address bar. Banking OS then opens from the Start menu, desktop or taskbar.
- **Android phone or tablet:** in Chrome, open the menu and choose **Add to Home screen**, or **Install app**.
- **Needs HTTPS.** It works on the public site and on a bank's own server with `tls internal`, once the branch PCs trust Caddy's certificate (section 7). It does not work on plain `http://`.
- **Removing it:** in the app window, open the ⋮ menu and choose **Uninstall Banking OS**. Check first that nothing is waiting to be sent (see below).

**What stays on the PC:** the app's own files (code, styles, icons, translations), so it opens quickly on a slow line. Documents are always fetched live and never stored. The only bank data kept is for offline work, described below.

### Working without internet

Full rules and wording: [docs/offline-mode.md](../docs/offline-mode.md).

- **What it does:** during an outage, staff keep using the normal screens. **Deposits, pigmy collections, loan part-repayments, new customers and new accounts** are saved on the PC with a temporary receipt number such as `OFF-BR002-43B7-0001`. When the line returns they are sent automatically: money is posted dated the day it was taken, and customers and accounts get their real numbers. Withdrawals, transfers, closures and edits are dimmed or refused with a "needs internet" message.
- **Who can work offline:** branch staff whose role can take deposits (Accounting → Create), loan repayments (Loans → Repay) or add customers (Customers → Create), for up to `OFFLINE_MAX_DAYS` days after their last sign-in. The default is 3 days, and the platform can set 1–14. Signing in needs the internet, so staff should sign in each morning while the line is up.
- **Switching it off for a bank:** Feature access → **Offline counter**.
- **What is kept on the PC:**
  - the branch's customer and account list, copies of pages opened on that PC, and the look-up lists the forms need, all encrypted and erased at sign-out;
  - entries waiting to be sent, kept until they are sent, even across sign-out and restarts;
  - sent entries, kept 7 days for reprints.
- **Before replacing or wiping a PC:** click **Waiting entries** in the strip at the top (or check that it doesn't appear). Make sure nothing is *Waiting to send*, and use **Save list as PDF** to keep a copy.
- **Manager's job afterwards:** some entries can't go in as taken, for example a closed account, a duplicate account, or a customer form the server rejects. The manager's strip shows **Review now**. Each one is posted/created today or rejected with a reason; for money, the cash is then returned or re-entered.
- **Use the installed app** on counter PCs, and open the pages staff use during the day while online. The app's screens are kept on the PC by the installed app, and so is a copy of each page opened while online.

### Printed forms (passbook, statements, certificates)

Every download in the app is a PDF; there are no CSV files. Passbooks, statements, interest certificates, FD receipts, balance confirmations, account summaries and letters print with the form each bank chooses in **Forms & Reports**. If the bank hasn't chosen one, the platform's standard form is used.

- **Language of the PDF:** text in Kannada or Hindi and the ₹ sign need Unicode fonts. The API image includes Debian's Noto Sans Kannada and Noto Sans Devanagari and is set up for both, so one server prints Kannada, Hindi and English, even mixed in one sentence. Any character a font lacks is printed in the built-in font instead of as a box.
- **Forms in Kannada and Hindi:** every standard form also comes in Kannada and Hindi (27 forms in all). A bank that wants its passbooks or certificates in Kannada chooses the Kannada form for that page under **Forms & Reports → Which form prints**. Nothing needs setting on the server.
- **Check after installing:** open any account, choose **Download → Passbook**, and look at the PDF. For a Kannada or Hindi form, the text should show as letters, not boxes or `?`.
- **Tested:** the PDFs were checked on Windows with Nirmala UI, and with Noto Sans Kannada and Devanagari glyph files. The font files from Debian's `fonts-noto-core` package have not been tried yet, because the Docker images haven't been built.

## 4. Backups

The `backup` container saves the full database and all uploaded documents every night at `BACKUP_HOUR` (default 01:00). Each backup is checked once to confirm it can be read, and copies are kept for `BACKUP_KEEP_DAYS` (default 30).

**A backup on the same server isn't enough.** Copy `deploy/backups` somewhere else every day:
- **AWS:** `aws s3 sync /opt/banking-os/deploy/backups s3://<bucket>/banking-os/`, run by cron after 02:00. Turn on bucket versioning and Object Lock.
- **Bank's own server:** copy to a second machine or to a NAS in another building. Keep one weekly copy on an encrypted disk off-site.

Check the date in `deploy/backups/.last-success` every day; the monitor in section 6 does this for you.

### Documents in a bucket (STORAGE_DRIVER=s3)

Use this for cloud hosting. A bank's own single server can stay on `local`.

1. **Create a private bucket** in the same region as the server, for example AWS `ap-south-1` (Mumbai). Block all public access. Turn on **versioning**: it is the backup for documents, because the nightly backup only copies the `uploads` volume.
2. **Create a key that can use only this bucket.** On AWS, give it an IAM policy that allows `s3:PutObject`, `s3:GetObject`, `s3:DeleteObject` and `s3:ListBucket` on this one bucket.
3. **Set the `S3_*` lines** in `deploy/.env` and `STORAGE_DRIVER=s3`, then run `docker compose up -d api`. The API log should say `Documents backed by S3 bucket "…" — bucket reachable.` If it says `Cannot reach S3`, the key, region, bucket name or endpoint is wrong.
4. **Move the files already on the server**, if any. This is safe to run more than once, and it never deletes local files unless you add `--delete-local`:
   ```bash
   docker compose exec api node dist/database/scripts/move-uploads-to-s3.js --dry-run
   docker compose exec api node dist/database/scripts/move-uploads-to-s3.js
   ```
   The database doesn't change. Until a file has been copied, it is still read from the server's disk. Once the copy says `failed: 0`, you may run it again with `--delete-local`.

Documents are never public, even in a bucket. The browser always fetches them from `/api/v1/documents/…`, which checks who is asking, and the API reads the bucket.

## 5. Restore, and practise it

```sh
cd /opt/banking-os/deploy
./scripts/restore.sh backups/db-20270114-0100.dump backups/uploads-20270114-0100.tar.gz
```

The script:
1. asks you to type `RESTORE`;
2. backs up the current state first;
3. stops the app;
4. replaces the database and uploads;
5. starts the app again.

**Practise once a month on the test server** with a copy of the live backup, and write down how long it took. A backup you have never restored is not a backup.

## 6. Watching it

- **Is it up?** Use an uptime monitor (UptimeRobot, Better Stack or similar) on `https://<site>/api/v1/health` that alerts you by SMS.
- **Logs:** `docker compose logs --since 1h api`. The app also keeps its own error log under **Platform → System logs**.
- **Disk:** `df -h`. Alert at 80%: backups and uploads grow.
- **Backups:** alert if `.last-success` is more than 26 hours old.

## 7. A bank's own server (on-premise, offline)

Same app, installed on a small server in the bank's office. It works with no internet at all; email and SMS wait and go out when a connection comes back. The full plan (pricing, licence rules, how updates reach the bank, every message staff see) is in [docs/on-premise.md](../docs/on-premise.md).

**On our side, per release** (needs Docker and the release key; see docs/on-premise.md → Keys):

```sh
cd deploy
RELEASE_SIGNING_KEY=../../release-keys/release-private.pem ./scripts/package-offline.sh 1.2.0
# → banking-os-1.2.0.tar.gz, .sig, .sha256 and banking-os-1.2.0.feed.json
```

**First install at the bank** (our engineer, once):

```sh
tar -xzf banking-os-1.2.0.tar.gz && cd banking-os-1.2.0
docker load -i images.tar.gz
./scripts/new-env.sh banking.bank.local on-premise   # sets DEPLOYMENT_MODE, COMPOSE_PROFILES, DEPLOY_DIR
docker compose up -d --no-build                      # also starts the updater
```

Then sign in as the bank admin → **System → Licence** and install the licence file. Issue it on our platform (bank page → **Licences**, or **Office servers**), or with `node tools/release-keys.mjs licence …`. Until then it runs as a 30-day trial.

**On our platform (cloud), once:**
- Onboard the bank with **"Own office server"** on the plan step. It becomes a customer record only (no plan, contact-only admin, never deployed or billed here); see docs/on-premise.md section 10.
- To issue licences from the screen, mount the licence private key read-only into the API container and set `LICENCE_SIGNING_KEY_FILE` to its path in `.env`. Never put the key in the image or in git.
- Publish each release under **Office servers → Releases** (paste the `.feed.json` printed by `package-offline.sh`), and give office servers `UPDATE_FEED_URL=https://<platform>/api/v1/releases/feed`.

- **HTTPS on a closed network:** in the `Caddyfile`, remove the `#` before `tls internal`. Then install Caddy's root certificate on each branch PC once; it's in the `caddy-data` volume at `/data/caddy/pki/authorities/local/root.crt`.
- **Later updates:** the bank admin does them in **System → Updates**, either "Check for updates" (server has internet, `UPDATE_FEED_URL` set) or by uploading the `.tar.gz` + `.sig` from a USB stick. The updater backs up first, and goes back to the old version by itself if the new one does not answer within 5 minutes.
- **Backup disk:** plug a USB disk into the server, create an empty file named `BANKING-OS-BACKUP-DISK` on it, and set `BACKUP_COPY_DIR` to where it is mounted. Every nightly backup is copied there; System → Backups shows whether the last copy worked. Keep two disks and take one home each week.
- **Some internet:** set `BACKUP_S3_*` and the newest backup is also copied to a private bucket every hour.
- **Help without remote access:** System → Support → "Download support file" (no passwords, no customer data); the bank sends it to us by email or WhatsApp.
- **Their IT team** owns the server, the power supply (a UPS) and the second backup disk. Put this in the contract.

## 8. Before real bank data goes in

Fine for a test site with sample data. Each must be done before going live:

- [x] **Uploaded documents are private.** There is no public `/uploads` route. Every file is read through `/api/v1/documents/…`. That route requires sign-in and checks the record the file belongs to:
  - KYC scans and loan papers: same bank and branch, with permission to view customers or loans.
  - Platform staff: only under an approved support-access grant.
  - Ticket attachments: anyone who may open that ticket.
  - Chat files: only the two people in the chat.
- [ ] If documents are in a bucket (`STORAGE_DRIVER=s3`): it is private, versioning is on, and the key works only on this bucket (section 4).
- [ ] Email has a real provider with SPF, DKIM and DMARC. SMS templates are DLT-approved.
- [ ] Off-site backup copy is running, and one restore has been practised.
- [ ] The uptime monitor alerts a person.
- [ ] The platform owner password has been changed, and each person on our team has their own login (no shared logins).
- [ ] `.env` is readable only by root (`chmod 600`) and is not in git.
- [ ] Server OS updates are on (`unattended-upgrades`).
- [ ] The release and licence private keys (`release-keys/`) have two copies in safe places, and neither is in git. Without them no licence or update can be issued.
- [ ] Office servers: the updater shows "Running" in System → Updates, the backup disk shows a copy from last night, and a UPS is fitted.
