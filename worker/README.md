# Yingrig Sangha server

One Cloudflare Worker serves the website (`../site`), its editor and the whole API in
`../API.md`: website content with version history, accounts with Admin and Editor roles,
the mailing list (double opt-in, welcome mail, unsubscribe, import, export, tags), event
inquiries, campaigns with segments, test mails, batch sending, scheduling, open and click
tracking and reports. Data lives in a D1 database. There is no build step and no runtime
npm dependency, the source is JavaScript modules in `src/`, run by the Worker as written.

## File Locations

| File | What it does |
|---|---|
| `wrangler.jsonc` | Worker `yingrig-sangha`, D1 binding `DB`, cron every 5 minutes, static assets from `../site`, vars `ADMIN_EMAIL` and `SITE_ORIGIN` |
| `migrations/0001_schema.sql` | The full schema (users, sessions, content versions, subscribers, campaigns, sends, events, settings, outbox, rate limits, inquiries) |
| `src/index.js` | Router, CORS, health, the cron handler, static assets for every address outside `/api/` |
| `src/auth.js` | Sign in, sessions (random 32 byte hex tokens, 30 days), PBKDF2-SHA256 passwords (100000 rounds, 16 byte salt), accounts |
| `src/content.js` | Public content, private keys stripped, every save kept as a version, restore |
| `src/audience.js` | Subscribe, confirm, unsubscribe, subscribers, csv import and export, tags, inquiries |
| `src/campaigns.js` | Campaigns, segments, test mail, batch sending, scheduling, open pixel, click redirect, report, cron run |
| `src/render.js` | Merge tags, footer, List-Unsubscribe header, open pixel, tracked links |
| `src/mail.js` | Mail settings and the providers `resend`, `brevo`, `webhook` and `log` |
| `test/api_test.clj` | Babashka checks of every address against the local server, result in `test/last_run.txt` |

## Setup, once

```
npm install -g wrangler
cd "D:/Work/Yingrig Sangha Website/worker"
wrangler login
wrangler d1 create yingrig-sangha
```

Copy the `database_id` printed by `wrangler d1 create` into `wrangler.jsonc` in place of the
zeros. Set `ADMIN_EMAIL` in `wrangler.jsonc` to Yingrig's email, then give the two secrets:

```
wrangler secret put ADMIN_PASSWORD
wrangler secret put MAIL_API_KEY
```

`ADMIN_PASSWORD` is used once, when the users table is empty, to create the first Admin
from `ADMIN_EMAIL`. After that the password is changed from the editor
(`POST /api/auth/password`). `MAIL_API_KEY` is the Resend or Brevo key. It can instead be
saved from the editor's mail settings (`PUT /api/settings` with `apiKey`), and a key saved
there is used before the secret.

`SITE_ORIGIN` lists the addresses allowed to call the API from a browser, comma separated.
When the site is served by this same Worker no list is needed, and `*` is safe here since
sign in uses a bearer token, not cookies.

## Deploy, the one command

```
npm run deploy
```

which runs `wrangler d1 migrations apply DB --remote && wrangler deploy`. The website,
its editor and the API are then live together at `https://yingrig-sangha.<account>.workers.dev`,
and a custom domain is added in the Cloudflare dashboard under the Worker's Domains.

## Sending mail

In the editor's mail settings choose a provider and a from email on a domain verified with
that provider.

- `resend` posts to https://api.resend.com/emails
- `brevo` posts to https://api.brevo.com/v3/smtp/email
- `webhook` posts `{ to, subject, html, text, fromName, fromEmail, replyTo, headers }` to the
  webhook address, for example a Make scenario
- `log` writes mails only to the outbox table, readable at `GET /api/outbox`. It is the
  default, so nothing leaves the server until a provider is chosen.

Campaigns are sent in batches. With the `log` provider a batch is 1000 mails, with a real
provider 40 per run, so one run stays inside the Workers subrequest limit of the free plan.
The cron every 5 minutes carries on until every recipient is sent. On the paid plan the var
`SEND_BATCH` (for example 400) sends larger batches. Scheduled campaigns go out on the first
cron run after their time.

Optional vars: `PUBLIC_URL` (the public server address used in mail links when no request
gives it), `SEND_BATCH`, `IP_HOURLY_LIMIT` (public subscribe and inquiry calls per network
address per hour, 60 by default, next to the limit of 10 per email address per hour).

## Running and checking it locally

Local mode needs no Cloudflare sign in. `.dev.vars` gives `ADMIN_PASSWORD=lotus-1111-sangha`
and `ADMIN_EMAIL=lotus@example.org` for local use only.

```
cd "D:/Work/Yingrig Sangha Website/worker"
wrangler d1 migrations apply DB --local
wrangler dev --local --port 8787 --test-scheduled
```

`--test-scheduled` serves the cron handler at http://127.0.0.1:8787/__scheduled. With the
server running, in a second window:

```
bb test/api_test.clj
```

prints one PASS or FAIL line per check and a total, and saves the result to
`test/last_run.txt`.
