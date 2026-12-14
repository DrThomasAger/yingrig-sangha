# Putting the Yingrig Sangha server online, step by step

The website is already online on GitHub Pages. These steps put the full server online
(audience, campaigns, mail, editor saves that every visitor sees at once). They take
about ten minutes, on any computer with Node.js, in the `worker` folder of this repository.

1. **Sign in to Cloudflare.** Run `npx wrangler login` and press **Allow** on the
   Cloudflare page that opens in the browser. A free Cloudflare account is enough.
2. **Create the database.** Run `npx wrangler d1 create yingrig-sangha`. It prints a
   `database_id`. Paste that value into `wrangler.jsonc` in place of the zeros.
3. **Set the first Admin.** In `wrangler.jsonc`, set `ADMIN_EMAIL` to Yingrig's email.
   Run `npx wrangler secret put ADMIN_PASSWORD` and type the password he will sign in with.
4. **Deploy.** Run `npm run deploy`. It sets up the database tables and publishes the
   Worker. The last line shows the address, ending in `workers.dev`.
5. **Point the GitHub Pages copy at it.** In `site/config.js`, set `WORKER_ADDRESS` to
   that address and push. Both copies of the site then use the same live server.
6. **Turn on real mail.** Sign in to the site, open **Mail & Publishing**, choose Resend
   or Brevo, paste its key, and set a From address on a domain that service has
   verified. Or choose Webhook and paste the Make scenario address Yingrig already uses.
   Send a test letter from **Campaigns** to check it.

Until step 6, letters are written to the server's outbox (readable on the same screen)
and nothing leaves the server.
