# Bar-ché Dorje & the Yingrig Sangha, website, editor, audience and mail

The archival website of the Yingrig Sangha with its built-in editor. Every part of the
site (pages, sections, articles, recordings, gallery, events, witnesses, directory,
styles and theme) is edited from the **Admin** screen of the site itself, and the
mailing tools copy what MailChimp offers.

## Repository Contents

| Folder | What it is |
| --- | --- |
| `site/` | The website and its editor, one page (`index.html`), the CRM screens (`crm.js`) and the server address (`config.js`) |
| `site/content/site.json` | The published website content, written by the editor's Publish button when the site runs without its server |
| `worker/` | The Yingrig Sangha server, a Cloudflare Worker with a D1 database, serving the site, the editor's saves, the audience and the mail |
| `API.md` | Every address the server answers, and what it answers |
| `.github/workflows/pages.yml` | Publishes `site/` to GitHub Pages on every push |
| `prompts/` | The prompts the building agents ran on, kept word for word |

## The two ways the site runs

**With its server (full functionality).** The Worker serves the website, keeps the
content, the audience, the campaigns and the editor accounts in its database, sends
the letters through Resend, Brevo or a webhook (for example a Make scenario), and
counts opens, clicks and unsubscribes. Edits in the Admin screen are live for every
visitor the moment they are saved.

**On GitHub Pages without the server.** The site reads `site/content/site.json`.
Edits are kept in the editor's browser and the **Mail & Publishing** screen publishes
them to this repository with a GitHub access key, and Pages shows them within a
minute. The mailing screens explain that they need the server.

## Languages

The public site is in English, Dutch, Finnish, German and Swedish. Visitors choose from the
menu in the header, and each language has its own address to share, for example
`https://drthomasager.github.io/yingrig-sangha/?lang=nl` (`fi`, `de`, `sv`). The editor is
in English.

| File | What it is |
| --- | --- |
| `site/translations.js` | Every text in all five languages, looked up by its English wording |
| `site/languages.js` | The menu and the lookup |
| `worker/test/verify_languages.mjs` | Opens every language on a wide window and a phone, and lists any text without a translation |

To improve a translation, change its line in `site/translations.js` and push. When an English
text is changed in the editor, visitors in the other languages read the new English text until
the entry in `site/translations.js` has the new English wording and its translations.

The translations were written by Claude, and the footer says so in each language.

## Mailing features, as in MailChimp

Audience with statuses (subscribed, pending, unsubscribed, cleaned, contact), tags,
search, paging, editing, CSV import and export, signup form with consent and
interests, double opt-in confirmation mail, welcome letter, event inquiries stored
as contacts. Campaigns with name, subject, preview text, from name and reply-to,
HTML letters with content blocks (heading, paragraph, image, button, divider,
event), merge tags `*|FNAME|*` `*|NAME|*` `*|EMAIL|*` `*|UNSUB|*` `*|LIST:NAME|*`
`*|CURRENT_YEAR|*`, desktop and mobile preview, test sends, segments by tag (any or
every tag), send now, scheduled sending, duplicate, reports with deliveries, opens,
clicks per link and unsubscribes, a one-click unsubscribe link and `List-Unsubscribe`
header in every letter.

## Deploying the server

See `worker/README.md`. In short, from the `worker` folder, after one Cloudflare
sign-in (`npx wrangler login`), create the database, apply the migrations, set the
`ADMIN_PASSWORD` secret and run `npx wrangler deploy`. The site, the editor and the
server then answer at the Worker's address, and `site/config.js` can point the
GitHub Pages copy at that address.
