# Yingrig.com — 10-Year Permanence, 24/7 Uptime, Security & 9-Backup Architecture (2026–2036)

## 1. Live Domain & Registration Status (Verified via Verisign RDAP)
- **Domain:** `yingrig.com` (and `www.yingrig.com`)
- **Registered:** `2026-12-26T17:56:15Z`
- **Paid Through (10 Full Years):** `2036-12-26T17:56:15Z`
- **Registrar Lock:** `clientTransferProhibited` (ON)
- **Current Nameservers:** `dns1.namecheaphosting.com`, `dns2.namecheaphosting.com` (`A 68.65.122.36`, LiteSpeed, valid SSL cert covering `yingrig.com` + `www.yingrig.com`)
- **DNSSEC Status:** Currently unsigned (`delegationSigned: false`) — enable in Namecheap Domain List → Advanced DNS → DNSSEC (or Cloudflare DNSSEC 1-click toggle)

## 2. Hardened Security Posture
- **HTTP Security Headers** enforced across Cloudflare Worker (`worker/src/index.js`), Namecheap LiteSpeed (`site/.htaccess`), Cloudflare Pages/Netlify (`site/_headers`), and Universal Node 22 / Cloud Run (`hosting/universal/server.mjs`):
  - `Strict-Transport-Security: max-age=63072000; includeSubDomains; preload`
  - `X-Content-Type-Options: nosniff`
  - `X-Frame-Options: DENY`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=(), interest-cohort=()`
  - `Cross-Origin-Opener-Policy: same-origin`
  - `Cache-Control: no-store` on all `/api/*` endpoints
- **Authentication Hardening:** PBKDF2-SHA256 (`100,000` rounds, 16-byte random salt, constant-time compare), 32-byte random session tokens, zero hardcoded demo passwords in the HTML DOM, and SQLite/D1 brute-force rate limiting (10 failed logins/hour per account, 25/hour per IP → `429 Too Many Requests`).
- **Admin Backup API:** `GET /api/backup/snapshot` (Admin-only) returns a SHA-256 checksummed JSON export of content, versions, subscribers, campaigns, and inquiries with passwords and mail API keys strictly stripped.
- **RFC 9116 Security Contact:** `site/.well-known/security.txt`.

## 3. Putting `https://yingrig.com/` Live (3 Zero-Lock-In Options)

### Option A — Recommended for 24/7 Global 99.99% Uptime + Full CMS/Mail Backend: Cloudflare Workers + D1 + Free DNS/DNSSEC
1. Add `yingrig.com` to Cloudflare (Free plan) and copy the two Cloudflare nameservers into Namecheap Domain List → Custom DNS.
2. Enable **DNSSEC** (1 click), **SSL/TLS Full (Strict)**, and **Always Use HTTPS**.
3. Run from `worker/`:
   ```bash
   npx wrangler login
   npx wrangler d1 create yingrig-sangha   # paste database_id into worker/wrangler.jsonc
   npx wrangler secret put ADMIN_PASSWORD
   npm run deploy
   ```
4. In Cloudflare Workers → `yingrig-sangha` → Settings → Domains & Routes, attach `yingrig.com` and `www.yingrig.com`.

### Option B — Direct on Your Already-Paid Namecheap Shared Hosting (`68.65.122.36`, Zero DNS Change)
- **Fastest 30-second static publish:** Open Namecheap cPanel (`https://yingrig.com:2083`) → **File Manager** → `public_html` → Upload `yingrig-com-namecheap-public_html.zip` → **Extract** (includes `index.html`, all 5 languages, `content/site.json`, and hardened `.htaccess`).
- **Full-stack CMS + Audience + MailChimp campaigns on Namecheap:** Upload `yingrig-com-namecheap-fullstack.tar.gz`, open **Setup Node.js App** (Node 22), set Startup File to `hosting/namecheap/app.cjs`, set env vars `ADMIN_EMAIL` & `ADMIN_PASSWORD`, and schedule cPanel Cron every 5 minutes: `node ~/yingrig-sangha/hosting/namecheap/cron.mjs`.

### Option C — Google Cloud Run (24/7 Auto-Scaling Container) or GitHub Pages Custom Domain
- **Google Cloud Run:** Deploy `Dockerfile` directly via `gcloud run deploy yingrig-com --source . --allow-unauthenticated` and map `yingrig.com`.
- **GitHub Pages Direct:** In Namecheap Advanced DNS, set 4 `A` records (`185.199.108.153`, `185.199.109.153`, `185.199.110.153`, `185.199.111.153`) + `CNAME www → drthomasager.github.io`, copy `hosting/github-pages/CNAME.yingrig.com` to `site/CNAME`, and push.

## 4. The 9 Independent Permanent Backups
1. **Backup #1 — Primary Production Repo & GitHub Pages:** `https://github.com/DrThomasAger/yingrig-sangha` (`https://drthomasager.github.io/yingrig-sangha/`)
2. **Backup #2 — Private Immutable Backup Vault Repo:** `https://github.com/DrThomasAger/yingrig-com-backup-vault` (full git bundle, `.tar.gz`, Namecheap kits, standalone HTML, `SHA256SUMS.txt`)
3. **Backup #3 — Private Immutable GitHub Release Object Storage:** Tagged releases (`v2026.12.26-genesis` + automated weekly releases) in `DrThomasAger/yingrig-com-backup-vault`
4. **Backup #4 — Independent Live 24/7 Static Failover Mirror:** `https://github.com/DrThomasAger/yingrig-com-static-mirror` (`https://drthomasager.github.io/yingrig-com-static-mirror/`)
5. **Backup #5 — Automated GitHub Actions 90-Day Rolling Backup Artifacts & 24/7 Watchdog:** `.github/workflows/ten-year-backups.yml` (daily `03:17 UTC`) + `.github/workflows/uptime-and-security-monitor.yml` (every 30 min)
6. **Backup #6 — Google Drive Cloud Vault #1 (Primary Full Archive):** `Yingrig.com 10-Year Permanent Backups / 01-Primary-Full-Archive` (independent cloud provider from GitHub & Namecheap)
7. **Backup #7 — Google Drive Cloud Vault #2 (Offline 2036 Rescue Kit):** `Yingrig.com 10-Year Permanent Backups / 02-Offline-Rescue-2036` (self-contained single-file 5-language HTML + Namecheap full-stack package + restore guide)
8. **Backup #8 — Google Workspace Native Runbook + 10-Year Audit Ledger Sheet + 10-Year Google Calendar Schedule (2027–2036):** Human-readable native Google Docs, Sheets, and Calendar records immune to archive tooling rot
9. **Backup #9 — Internet Archive (Wayback Machine) Public Cultural Snapshot + Multi-Cloud Secondary Origin Ready Tier (Cloudflare / Google Cloud Run + GCS / Namecheap Local SQLite Hot Backups)**

## 5. 5-Minute Disaster Recovery (Even If Any 8 Backups Vanish)
```bash
# Restore complete git history from any single yingrig-sangha-full.bundle file:
git clone yingrig-sangha-full.bundle yingrig-restored
cd yingrig-restored
# Boot full live website + CMS + API on any machine with Node 22+:
ADMIN_EMAIL=admin@yingrig.com ADMIN_PASSWORD='YourStrongPasswordHere!' node hosting/universal/server.mjs
```
