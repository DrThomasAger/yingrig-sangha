# Yingrig Sangha server, the contract between the website and the server

The website (site/index.html) talks to one server, a Cloudflare Worker in worker/,
with a D1 database. Every address below starts after the server address, which the
website reads from `window.YINGRIG_API` (set in site/config.js) or, when the site is
served by the Worker itself, from the same address.

All bodies are JSON unless marked. Admin calls send `Authorization: Bearer <token>`.
Errors answer `{ "ok": false, "error": "text" }` with a 4xx or 5xx status.
Every response carries CORS headers allowing the configured site address
(env SITE_ORIGIN, comma separated, `*` allowed in development).

## Health
- `GET /api/health` -> `{ ok, version, mail: { provider, configured } }`

## Public website content
- `GET /api/content` -> `{ ok, payload, updatedAt }`, where payload is the public
  website state object (styles, sections, content, articles, pages, media, events,
  witnesses, sangha, anything the editor stores) with no users, subscribers,
  campaigns or settings in it.
- `PUT /api/content` (Editor or Admin) body `{ payload }` -> `{ ok, updatedAt }`.
  The server strips the keys `users`, `subscribers`, `campaigns`, `settings`,
  `mailingWebhookUrl`, `activityLog` before saving. Each save also writes a row to
  the version history.
- `GET /api/content/history` (Editor or Admin) -> `{ ok, versions: [{ id, savedAt, savedBy }] }`
- `POST /api/content/restore/:id` (Admin) -> `{ ok, payload }`

## Sign in and accounts
- `POST /api/auth/login` body `{ email, password }` -> `{ ok, token, user: { id, email, name, role } }`
  Passwords are stored as PBKDF2-SHA256 hashes (100000 rounds, 16 byte salt).
  On an empty users table the server creates the first Admin from env ADMIN_EMAIL
  and secret ADMIN_PASSWORD. Tokens are random 32 byte hex strings stored in a
  sessions table, valid 30 days.
- `POST /api/auth/logout` -> `{ ok }`
- `GET /api/auth/me` -> `{ ok, user }`
- `POST /api/auth/password` body `{ current, next }` -> `{ ok }`
- `GET /api/users` (Admin) -> `{ ok, users: [{ id, email, name, role, createdAt }] }`
- `POST /api/users` (Admin) body `{ email, name, role, password }` -> `{ ok, user }`
- `PATCH /api/users/:id` (Admin) body any of `{ name, role, password }` -> `{ ok, user }`
- `DELETE /api/users/:id` (Admin) -> `{ ok }` (the last Admin cannot be removed)
- Roles are `Admin` and `Editor`. Editors edit content and the audience and
  campaigns. Admins also manage users and mail settings.

## Audience (the mailing list, as in MailChimp)
Subscriber object `{ id, email, name, firstName, tags: [], interests: [], status, source, consent, createdAt, updatedAt, unsubscribedAt }`
with status one of `subscribed`, `pending`, `unsubscribed`, `cleaned`.
- `POST /api/subscribe` (public) body `{ name, email, interests, consent }` ->
  `{ ok, status }`. With settings.doubleOptIn true the status is `pending` and a
  confirmation mail with `/api/confirm?t=<token>` is sent. With welcomeEnabled the
  welcome mail is sent when the subscriber becomes `subscribed`. A known email is
  updated instead of duplicated. Simple rate limit, 10 per address per hour.
- `GET /api/confirm?t=` (public) -> HTML page, sets status `subscribed`.
- `GET /api/unsubscribe?t=` (public) -> HTML page with a button, `POST` to the same
  address sets status `unsubscribed`. Every subscriber has a stable unsubscribe token.
- `GET /api/subscribers?q=&tag=&status=&page=&size=` (Editor) -> `{ ok, total, subscribers }`
- `POST /api/subscribers` (Editor) body `{ email, name, tags, interests, status }` -> `{ ok, subscriber }`
- `PATCH /api/subscribers/:id` (Editor) -> `{ ok, subscriber }`
- `DELETE /api/subscribers/:id` (Editor) -> `{ ok }`
- `POST /api/subscribers/import` (Editor) body `{ csv, tags }` (columns email, name,
  tags separated by `;`) -> `{ ok, added, updated, skipped }`
- `GET /api/subscribers/export` (Editor) -> text/csv
- `GET /api/tags` (Editor) -> `{ ok, tags: [{ tag, count }] }`

## Campaigns
Campaign object `{ id, name, subject, previewText, fromName, replyTo, html, segment: { tags: [], match: "any"|"all", status: "subscribed" }, status, scheduledAt, sentAt, createdAt, updatedAt, stats }`
with status one of `draft`, `scheduled`, `sending`, `sent`.
- `GET /api/campaigns` (Editor) -> `{ ok, campaigns }`
- `POST /api/campaigns` (Editor) -> `{ ok, campaign }`
- `GET|PATCH|DELETE /api/campaigns/:id` (Editor)
- `POST /api/campaigns/:id/duplicate` (Editor) -> `{ ok, campaign }`
- `POST /api/campaigns/:id/test` (Editor) body `{ to }` -> `{ ok }`
- `GET /api/campaigns/:id/recipients` (Editor) -> `{ ok, count }`
- `POST /api/campaigns/:id/send` (Editor) -> `{ ok, queued }` sends to every
  subscriber matching the segment, in batches, one row per recipient in `sends`.
- `POST /api/campaigns/:id/schedule` body `{ at }` and `POST /api/campaigns/:id/unschedule`
  The Worker cron (every 5 minutes) sends scheduled campaigns that are due.
- `GET /api/campaigns/:id/report` -> `{ ok, recipients, sent, failed, opens, uniqueOpens, clicks, uniqueClicks, unsubscribes, links: [{ url, clicks }] }`

Merge tags in subject and html, MailChimp style: `*|FNAME|*`, `*|NAME|*`,
`*|EMAIL|*`, `*|UNSUB|*` (unsubscribe address), `*|LIST:NAME|*`, `*|CURRENT_YEAR|*`.
Every sent mail gets a footer with the unsubscribe link and settings.footerAddress
when the html has no `*|UNSUB|*`, a `List-Unsubscribe` header, an open pixel
`/api/t/o/:sendId.gif` and links rewritten to `/api/t/c/:sendId?u=<encoded url>`.

## Mail settings (Admin)
- `GET /api/settings` -> `{ ok, settings }` with apiKey shown only as `configured: true|false`
- `PUT /api/settings` body any of `{ listName, fromName, fromEmail, replyTo, provider, apiKey, webhookUrl, doubleOptIn, welcomeEnabled, welcomeSubject, welcomeHtml, footerAddress }`
- provider one of `resend` (https://api.resend.com/emails), `brevo`
  (https://api.brevo.com/v3/smtp/email), `webhook` (POST of `{ to, subject, html, text, fromName, fromEmail, replyTo, headers }`
  to webhookUrl, for example a Make scenario), `log` (writes to the outbox table
  only, the default, used in tests).
- `GET /api/outbox` (Admin) -> last 100 mails written by the `log` provider.

## Event inquiries
- `POST /api/inquiry` (public) body `{ name, email, note, eventTitle }` -> `{ ok }`. Stores the
  inquiry and adds the person to the audience. A new contact gets status `contact`
  (kept in the CRM, never mailed by campaigns) and the tag `Inquiry: <eventTitle>`.
  A known contact keeps its status and gains the tag.
- `GET /api/inquiries` (Editor) -> `{ ok, inquiries: [{ id, name, email, note, eventTitle, createdAt }] }`
- `DELETE /api/inquiries/:id` (Editor) -> `{ ok }`
- `PUT /api/content` also strips the key `inquiries`.