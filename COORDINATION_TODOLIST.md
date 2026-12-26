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
| 12 | **[ ] OPTIONAL** | User / Any instance | Enable Namecheap Domain Registrar Transfer Lock + 2FA + DNSSEC (10-year registrar protection) | Namecheap Dashboard → Domain List → Manage → Sharing & Transfer / Security |

---

## 9-Backup Architecture Summary (10-Year Retention: 2026–2036)

| Backup # | Destination | Type | Status |
| --- | --- | --- | --- |
| **1** | Namecheap Local Daily Atomic SQLite + Site (`~/yingrig-backups/daily/`) | Hot `VACUUM INTO` + `site/` (30-day rolling) | Scripted, activates on deploy (#10) |
| **2** | Namecheap Immutable Monthly 10-Year Vault (`~/yingrig-backups/monthly-10yr/`) | Monthly frozen `.tar.gz` + `.sha256` (`chmod 400`, 120 months) | Scripted, activates on deploy (#10) |
| **3** | GitHub Primary Repo (`DrThomasAger/yingrig-sangha` `main`) | Full Git source + `site/content/site.json` | **ACTIVE & LIVE** |
| **4** | GitHub Dedicated Backup Branch (`DrThomasAger/yingrig-sangha` `backups/rolling`) | Isolated automated daily rolling snapshot branch | **ACTIVE & LIVE** |
| **5** | GitHub Releases (`DrThomasAger/yingrig-sangha/releases`) | Immutable tagged release tarball + `SHA256SUMS.txt` | **ACTIVE & LIVE** |
| **6** | Cross-Repo Mirror (`DrThomasAger/smile-client/backups/yingrig-com/`) | Independent second GitHub repository mirror + checksums | **ACTIVE & LIVE** |
| **7** | Google Drive Vault 1 (`Yingrig.com Backups — Vault 1 (Primary)`) | Verified `.tar.gz` + `.sha256` on Google Cloud Drive | **LIVE UPLOADED** |
| **8** | Google Drive Vault 2 (`Yingrig.com Backups — Vault 2 (Secondary Mirror)`) | Independent second Google Drive mirror vault | **LIVE UPLOADED** |
| **9** | Portable 10-Year Cold-Archive Bundle + Automated Restore Drill | Self-contained disaster-recovery tarball verified by automated extract test | **VERIFIED PASS** |
