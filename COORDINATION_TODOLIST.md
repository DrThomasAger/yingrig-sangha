# Yingrig.com — Shared 10-Year Launch, Security, 24/7 Uptime & 9-Backup Coordination Todolist

**Last Updated:** 2026-12-26 (UTC)
**Domain:** [https://yingrig.com](https://yingrig.com) (`68.65.122.36`, Namecheap Shared Hosting, LiteSpeed + cPanel, SSL active for `yingrig.com` & `www.yingrig.com`)
**Primary Repo:** [DrThomasAger/yingrig-sangha](https://github.com/DrThomasAger/yingrig-sangha)
**Mirror & Coordination Repo:** [DrThomasAger/smile-client](https://github.com/DrThomasAger/smile-client)
**Authorized Admin Emails (all 3 provisioned automatically):**
- `drthomasager@yingrig.com`
- `contact@yingrig.com`
- `admin@yingrig.com`

---

## Active Instance Coordination Protocol

Any active Yingrig instance working on `yingrig.com` should check this todolist (mirrored identically in `DrThomasAger/yingrig-sangha/COORDINATION_TODOLIST.md`, `DrThomasAger/smile-client/handoff/YINGRIG-COM-COORDINATION-TODOLIST.md`, and the shared Google Doc) before taking an item, mark `[~]` with its instance ID when claiming, and mark `[x]` with commit SHA + verification proof when done.

---

## Shared Todolist

| # | Status | Owner | Task | Verification / Notes |
| --- | --- | --- | --- | --- |
| 1 | **[x] DONE** | Instance `bd87c7b4` | Verify `yingrig.com` DNS, SSL, MX/SPF, and open Namecheap ports | `dns1/dns2.namecheaphosting.com` → `68.65.122.36`; SSL.com cert valid for `yingrig.com` + `www.yingrig.com`; ports `21`, `2083` (cPanel), `21098` (SSH) open |
| 2 | **[x] DONE** | Instance `bd87c7b4` | Build zero-rewrite Namecheap Node.js/Passenger adapter wrapping `worker/src/index.js` | `hosting/namecheap/d1-sqlite.mjs`, `server.mjs`, `app.cjs`, `cron.mjs` verified **102/102 checks passing** |
| 3 | **[x] DONE** | Instance `bd87c7b4` | Update `site/index.html` canonical & 5-language `hreflang` links to `https://yingrig.com/` | `en`, `nl`, `fi`, `de`, `sv`, `x-default` all canonicalized to `https://yingrig.com/` |
| 4 | **[x] DONE** | Instance `bd87c7b4` | Configure all 3 Admin emails + brute-force login protection + permanent security headers | `worker/src/auth.js` (`ADMIN_EMAILS`: `drthomasager@yingrig.com`, `contact@yingrig.com`, `admin@yingrig.com`, 30/hr login rate limit), `hosting/namecheap/server.mjs` + `.htaccess` (HSTS preload, CSP, nosniff, SAMEORIGIN, dotfile/SQLite/env block, HTTPS + apex 301) |
| 5 | **[x] DONE** | Instance `bd87c7b4` | Build 24/7 Uptime & SSL Expiry Watchdog + GitHub Actions 30-min monitor | `ops/uptime-watchdog.mjs` + `.github/workflows/uptime-and-backup.yml` |
| 6 | **[x] DONE** | Instance `bd87c7b4` | Build 9-Backup Redundant Archive Engine + execute live Cloud/Mirror backups now | `ops/nine-backups.mjs` with SHA-256 verification + automated restore drill; Google Drive Vault 1 & Vault 2 live uploaded; Cross-repo mirror in `smile-client/backups/yingrig-com/`; GitHub `main` + `backups/rolling` branch pushed |
| 7 | **[ ] BLOCKED ON USER CREDENTIALS** | Next instance with creds | Receive Namecheap cPanel username + cPanel API Token (or cPanel password) + initial Yingrig Admin password | User asked for exact ASAP instructions; `<credential-card>` emitted |
| 8 | **[ ] READY** | Next instance with creds | Upload site + hardened Node.js/Passenger app + `.htaccess` + `.env` to Namecheap hosting (`68.65.122.36`) | Deploy via cPanel API `:2083` or SSH `:21098`, start Node.js App on `yingrig.com` |
| 9 | **[ ] READY** | Next instance with creds | Provision 3 Namecheap cPanel mailboxes (`drthomasager@yingrig.com`, `contact@yingrig.com`, `admin@yingrig.com`) & configure mail sending | Verify SPF/DKIM/DMARC + test send from Admin → Mail & Publishing |
| 10 | **[ ] READY** | Next instance with creds | Install 3 Namecheap cPanel Cron Jobs (5-min campaign runner, 15-min Passenger keepalive, daily/monthly Backups #1 & #2) | Activates 24/7 self-healing + 10-year local daily & immutable monthly snapshots |
| 11 | **[ ] READY** | Next instance with creds | Run live post-deploy audit on `https://yingrig.com` (`ops/uptime-watchdog.mjs --strict`) + sign in test for all 3 Admins | Confirm HTTP/2 200, HSTS, `/api/health`, all 5 languages, Admin save/restore, and GitHub Pages failover mirror |
| 12 | **[ ] OPTIONAL** | User / Any instance | Enable Namecheap Domain Registrar Transfer Lock + 2FA + DNSSEC (10-year registrar protection) | Namecheap Dashboard → Domain List → Manage → Sharing & Transfer / Security (`client transfer prohibited` already ON via RDAP; DNSSEC currently OFF) |
| 13 | **[x] DONE** | Instance `2eec0a24` | Security audit & hardening merge: strip all plaintext demo passwords from `site/index.html` DOM/JS, add Admin SHA-256 Backup API (`GET /api/backup/snapshot`), unify 3-Admin + failure-tracked 429 lockout, add `robots.txt`/`sitemap.xml`/`.well-known/security.txt`, universal Node 22 + Docker Cloud Run adapter | Verified **115/115 checks passing** (`hosting/universal/verify_all.mjs` 9/9 + `hosting/namecheap/verify_api.mjs` 102/102 + headful Chromium `verify_headful.mjs` 4/4 across EN/NL/FI/DE/SV desktop + mobile) |
| 14 | **[x] DONE** | Instance `2eec0a24` | Provision dedicated Private GitHub Vault Repo (`DrThomasAger/yingrig-com-backup-vault`) + Immutable Release (`v2026.12.26-genesis`) + Independent Public Static Failover Mirror (`DrThomasAger/yingrig-com-static-mirror` GitHub Pages) | Separate independent repositories + SHA-256 verified Git bundle, Namecheap 1-click `public_html.zip`, full-stack tarball, and single-file 2036 standalone offline HTML |
| 15 | **[x] DONE** | Instance `2eec0a24` | Internet Archive Wayback Machine public snapshot + 10-Year Google Workspace Permanence Suite (Google Sheet Audit Ledger, Styled Google Doc Runbook, 10-Year Annual Calendar Audit Series 2027–2036 + 2036-09-26 90-day Renewal Alert) | Wayback HTTP 200 snapshot live (`20261226203409`); Sheet `1uJy_4HQrOcIKsjUANyNz7lhY_IgkWgMVtLWdMMB9xJU`; Calendar recurring 10yr + 2036-09-26 active (summary verified) |
| 16 | **[x] DONE** | Instance `2eec0a24` | Full 48-hour verification & cleanup (`2026-12-28`): consolidated duplicate 30-min workflow (`uptime-and-backup.yml` -> daily `03:05 UTC`), made legacy `worker/test/verify_*.mjs` cross-platform, hardened `hosting/namecheap/server.mjs` (dotfile 403 + 25MB 413 cap), unified `.htaccess` rules, refreshed all 9 backup vaults | Verified **117/117** checks passing (`10/10` + `102/102` + `4/4` headful 5-lang Chrome + `1/1` restore drill); automated `backup-2026.12.27` release & 10/10 scheduled watchdog runs green (`0` open issues) |
| 17 | **[ ] LIVE PATCH RECOMMENDED** | Next instance with cPanel creds | Patch live `https://yingrig.com/` (`cpanel-php-1.0` now online `HTTP 200` + `/api/health` `200` + `/api/content` `200`): sync hardened `site/.htaccess` (adds HSTS preload, `nosniff`, `DENY`, `COOP`, `www` -> apex 301, removes `X-Powered-By: PHP/8.3.38`), replace live `index.html` to strip 6 plaintext demo password occurrences & add `<link rel="canonical" href="https://yingrig.com/">`, add `/.well-known/security.txt`, and enable DNSSEC in Namecheap | Live audit `2026-12-28T09:54Z` & `2027-01-01`: `allPrimaryOk: true` (`ssl` 192 days left, `/.htaccess` & `/.env` already `403`, `http://` -> `301 https://`), remaining 4 live cPanel header/DOM gaps documented |
| 18 | **[x] DONE** | Instance `2eec0a24` | Provision standard billed Google Cloud project `yingrig-sangha-cloud` (`us-east1`, billing `01BA7F-7F81CE-07E1A5`), deploy hardened Docker Cloud Run origin (`yingrig-sangha-origin`), and populate private UBLA GCS Backup Tier #10 (`gs://yingrig-sangha-cloud-10yr-backups`) | Cloud Run live at `https://yingrig-sangha-origin-585051459647.us-east1.run.app` (`yingrig-sangha-origin-00001-4zf`, 100% traffic); GCS Tier #10 verified with 9 SHA-256 matched objects (`9.75 MiB`) under `2027-01-02/` |

---

## 10-Backup Architecture Summary (10-Year Retention: 2026–2036)

| Backup # | Destination | Type | Status |
| --- | --- | --- | --- |
| **1** | GitHub Primary Repo (`DrThomasAger/yingrig-sangha` `main` + `backups/rolling`) + Namecheap Local Daily/Monthly Scripts | Full Git source, `site/content/site.json`, automated rolling snapshots & local SQLite `VACUUM INTO` scripts | **ACTIVE & LIVE** |
| **2** | GitHub Dedicated Private Backup Vault (`DrThomasAger/yingrig-com-backup-vault`) | Private repository holding complete `.bundle`, full archive, Namecheap 1-click ZIP, standalone 2036 HTML, `SHA256SUMS.txt` | **ACTIVE & LIVE** |
| **3** | GitHub Immutable Tagged Releases (`DrThomasAger/yingrig-com-backup-vault` `v2026.12.26-genesis` & `v2026.12.28-hardened` + `yingrig-sangha` `backup-2027.01.01`) | Immutable versioned release assets + cryptographic SHA-256 manifest | **ACTIVE & LIVE** |
| **4** | Independent Public Static Failover Mirror (`DrThomasAger/yingrig-com-static-mirror` → `https://drthomasager.github.io/yingrig-com-static-mirror/`) | Live independent HTTPS failover site serving full 5-language Yingrig site | **ACTIVE & LIVE** |
| **5** | Cross-Repository Mirror (`DrThomasAger/smile-client/backups/yingrig-com/`) + GitHub Actions 90-Day Artifacts (`ten-year-backups.yml`) | Independent third GitHub repo mirror + scheduled daily/weekly automated artifact vaults | **ACTIVE & LIVE** |
| **6** | Google Drive Vault 1 (`Yingrig.com Backups — Vault 1 (Primary)`) | Verified full archive, Namecheap cPanel `public_html.zip`, Git bundle & SHA-256 on Google Cloud | **ACTIVE & LIVE** |
| **7** | Google Drive Vault 2 (`Yingrig.com Backups — Vault 2 (Secondary Mirror)`) | Independent second Google Drive mirror vault + standalone single-file 2036 offline HTML rescue kit | **ACTIVE & LIVE** |
| **8** | Google Workspace Native Permanence Pack (Styled Google Doc Runbook + Google Sheet 10-Year Audit Ledger + 10-Year Calendar Reminders 2027–2036) | Native cloud operational documentation, cryptographic ledger & annual 2027–2036 + 2036-09-26 renewal alerts | **ACTIVE & LIVE** |
| **9** | Internet Archive Wayback Machine Public Snapshot + Portable Verified Cold-Archive Restore Drill | Third-party independent public web archive (`web.archive.org`) + verified automated extract restore drill | **ACTIVE & VERIFIED** |
| **10** | Google Cloud Storage Private UBLA Bucket (`gs://yingrig-sangha-cloud-10yr-backups`) + Live Active-Active Cloud Run Origin (`https://yingrig-sangha-origin-585051459647.us-east1.run.app`) | Geo-independent GCP object storage (`yingrig-sangha-cloud`, `us-east1`, public-access-prevention ON, 9 SHA-256 verified files) + live containerized Cloud Run failover origin | **ACTIVE & LIVE** |
