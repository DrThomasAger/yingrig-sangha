// Full 101+ check verification suite for the Yingrig Sangha Namecheap Node.js server.
// Mirrors every single check in worker/test/api_test.clj against the live Namecheap adapter.

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startServer } from './server.mjs';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'yingrig-nc-test-'));
const dbPath = path.join(tmpDir, 'test.sqlite');
const adminEmail = 'lotus@example.org';
const adminPassword = 'lotus-1111-sangha';
const siteOrigin = 'https://yingrig.com';
const runId = String(Date.now());

const { server } = await startServer({
  port: 0,
  host: '127.0.0.1',
  dbPath,
  ADMIN_EMAIL: adminEmail,
  ADMIN_EMAILS: adminEmail,
  ADMIN_PASSWORD: adminPassword,
  SITE_ORIGIN: '*',
  PUBLIC_URL: '',
  ALLOW_TEST_SCHEDULED: '1',
});

const port = server.address().port;
const base = `http://127.0.0.1:${port}`;

let passed = 0;
let failed = 0;
const failures = [];

function check(label, ok, detail = '') {
  if (ok) {
    passed++;
    console.log(`PASS ${label}`);
  } else {
    failed++;
    const line = `FAIL ${label}${detail ? ' -- ' + detail : ''}`;
    failures.push(line);
    console.log(line);
  }
}

async function call(method, reqPath, { token, body, headers = {} } = {}) {
  const reqHeaders = { origin: siteOrigin, ...headers };
  if (token) reqHeaders.authorization = `Bearer ${token}`;
  if (body !== undefined) reqHeaders['content-type'] = 'application/json';
  const res = await fetch(base + reqPath, {
    method,
    headers: reqHeaders,
    body: body !== undefined ? JSON.stringify(body) : undefined,
    redirect: 'manual',
  });
  const text = await res.text();
  const ctype = res.headers.get('content-type') || '';
  let json = null;
  if (ctype.includes('json')) {
    try { json = JSON.parse(text); } catch {}
  }
  return { status: res.status, headers: res.headers, body: text, json };
}

const okJson = (r) => r.status === 200 && r.json && r.json.ok === true;
const short = (r) => `${r.status} ${String(r.body).slice(0, 240)}`;
const outbox = async (token) => (await call('GET', '/api/outbox', { token })).json.mails;
const mailsTo = async (token, email) => (await outbox(token)).filter((m) => m.to === email);
const findToken = (re, s) => ((s || '').match(re) || [])[1] || null;

try {
  // Health & CORS
  let r = await call('GET', '/api/health');
  check('health answers ok, a version and the mail provider', okJson(r) && r.json.version && r.json.mail?.provider, short(r));

  r = await call('OPTIONS', '/api/content', {
    headers: { 'access-control-request-method': 'PUT', 'access-control-request-headers': 'authorization, content-type' },
  });
  check(
    'CORS preflight answers 204 with the allowed methods and headers',
    r.status === 204 &&
      r.headers.get('access-control-allow-origin') === siteOrigin &&
      (r.headers.get('access-control-allow-methods') || '').includes('PATCH') &&
      (r.headers.get('access-control-allow-headers') || '').toLowerCase().includes('authorization'),
    short(r)
  );

  r = await call('GET', '/api/content');
  check('CORS header is on an ordinary answer', r.headers.get('access-control-allow-origin') === siteOrigin);

  r = await call('GET', '/api/no-such-address');
  check('an unknown address answers 404 with ok false and CORS', r.status === 404 && r.json?.ok === false && Boolean(r.headers.get('access-control-allow-origin')), short(r));

  // Sign in
  r = await call('POST', '/api/auth/login', { body: { email: adminEmail, password: 'a gentle wrong key' } });
  check('sign in with a wrong password answers 401', r.status === 401, short(r));

  const adminLogin = await call('POST', '/api/auth/login', { body: { email: adminEmail, password: adminPassword } });
  const admin = adminLogin.json?.token;
  check('the first Admin is created from ADMIN_EMAIL and ADMIN_PASSWORD and signs in', okJson(adminLogin) && /^[0-9a-f]{64}$/.test(String(admin)) && adminLogin.json?.user?.role === 'Admin', short(adminLogin));

  r = await call('GET', '/api/auth/me', { token: admin });
  check('auth/me answers the signed in Admin', okJson(r) && r.json.user.email === adminEmail, short(r));

  r = await call('GET', '/api/auth/me');
  check('auth/me without a token answers 401', r.status === 401, short(r));

  // Accounts & roles
  const editorEmail = `golden-mountain-${runId}@example.org`;
  const editorPassword = 'golden-mountain-1111';
  r = await call('POST', '/api/users', { token: admin, body: { email: editorEmail, name: 'Golden Mountain Retreat', role: 'Editor', password: editorPassword } });
  check('an Admin creates an Editor account', okJson(r) && r.json.user.role === 'Editor', short(r));

  r = await call('POST', '/api/users', { token: admin, body: { email: editorEmail, name: 'Golden Mountain Retreat', role: 'Editor', password: editorPassword } });
  check('a second account with the same email answers 409', r.status === 409, short(r));

  const editorLogin = await call('POST', '/api/auth/login', { body: { email: editorEmail, password: editorPassword } });
  const editor = editorLogin.json?.token;
  const editorId = editorLogin.json?.user?.id;
  check('the Editor signs in', okJson(editorLogin) && editorLogin.json.user.role === 'Editor', short(editorLogin));

  r = await call('GET', '/api/users', { token: admin });
  check('an Admin lists the accounts', okJson(r) && r.json.users.some((u) => u.email === editorEmail) && r.json.users.every((u) => u.createdAt), short(r));

  check('an Editor listing accounts answers 403', (await call('GET', '/api/users', { token: editor })).status === 403);
  check('an Editor reading mail settings answers 403', (await call('GET', '/api/settings', { token: editor })).status === 403);
  check('an Editor reading the outbox answers 403', (await call('GET', '/api/outbox', { token: editor })).status === 403);

  r = await call('PATCH', `/api/users/${editorId}`, { token: admin, body: { name: 'Golden Mountain Retreat House' } });
  check('an Admin renames an account with PATCH', okJson(r) && r.json.user.name === 'Golden Mountain Retreat House', short(r));

  const pw1 = await call('POST', '/api/auth/password', { token: editor, body: { current: editorPassword, next: 'golden-mountain-2222' } });
  const pw2 = await call('POST', '/api/auth/login', { body: { email: editorEmail, password: 'golden-mountain-2222' } });
  check('an account changes its own password and signs in with the new one', okJson(pw1) && okJson(pw2));

  r = await call('POST', '/api/auth/password', { token: editor, body: { current: 'wrong', next: 'golden-mountain-3333' } });
  check('a password change with the wrong current password answers 400', r.status === 400, short(r));

  const adminId = adminLogin.json.user.id;
  check('the last Admin cannot be removed', (await call('DELETE', `/api/users/${adminId}`, { token: admin })).status === 400);
  check('the last Admin keeps the Admin role', (await call('PATCH', `/api/users/${adminId}`, { token: admin, body: { role: 'Editor' } })).status === 400);

  const a2 = await call('POST', '/api/users', { token: admin, body: { email: `sunrise-admin-${runId}@example.org`, name: 'Sunrise Teacher', role: 'Admin', password: 'sunrise-4444-light' } });
  const a2Del = await call('DELETE', `/api/users/${a2.json.user.id}`, { token: admin });
  check('a second Admin can be added and removed', okJson(a2) && okJson(a2Del));

  // Website content & versioning
  const payload1 = {
    styles: { accent: '#8a5a2b' },
    sections: [{ id: 'welcome', title: 'Welcome to Yingrig Sangha' }],
    articles: [{ title: 'Golden Mountain Retreat' }],
    events: [{ title: 'Spring Gathering ', run: runId }],
    users: [{ email: 'hidden@example.org' }],
    subscribers: [{ email: 'hidden@example.org' }],
    campaigns: [1],
    settings: { a: 1 },
    mailingWebhookUrl: 'https://example.org/hook',
    activityLog: [1],
    inquiries: [1],
  };
  const payload2 = { styles: { accent: '#3a6b4f' }, sections: [{ id: 'welcome', title: 'Lotus Garden Welcome' }], run: runId };

  r = await call('PUT', '/api/content', { token: editor, body: { payload: payload1 } });
  check('an Editor saves the website content', okJson(r) && Boolean(r.json.updatedAt), short(r));

  r = await call('GET', '/api/content');
  const p = r.json.payload;
  check('public content answers the saved payload', okJson(r) && p.sections[0].title === 'Welcome to Yingrig Sangha' && Boolean(r.json.updatedAt), short(r));
  check(
    'users, subscribers, campaigns, settings, mailingWebhookUrl, activityLog and inquiries are stripped',
    ['users', 'subscribers', 'campaigns', 'settings', 'mailingWebhookUrl', 'activityLog', 'inquiries'].every((k) => !(k in p))
  );

  const version1 = (await call('GET', '/api/content/history', { token: editor })).json.versions[0].id;
  const save2 = await call('PUT', '/api/content', { token: admin, body: { payload: payload2 } });
  const hist = await call('GET', '/api/content/history', { token: editor });
  check('a second save answers ok', okJson(save2));
  check(
    'history lists both saves newest first with savedAt and savedBy',
    okJson(hist) && hist.json.versions[1].id === version1 && hist.json.versions[0].id > version1 && hist.json.versions[0].savedBy === adminEmail && Boolean(hist.json.versions[0].savedAt)
  );
  check('saving content without signing in answers 401', (await call('PUT', '/api/content', { body: { payload: payload2 } })).status === 401);
  check('an Editor restoring a version answers 403', (await call('POST', `/api/content/restore/${version1}`, { token: editor })).status === 403);

  const rest = await call('POST', `/api/content/restore/${version1}`, { token: admin });
  const afterRest = await call('GET', '/api/content');
  check('an Admin restores the first version', okJson(rest) && rest.json.payload.sections[0].title === 'Welcome to Yingrig Sangha');
  check('after the restore the public content is the first version again', afterRest.json.payload.sections[0].title === 'Welcome to Yingrig Sangha');

  const big = 'lotus-sun'.repeat(120000);
  const bigSave = await call('PUT', '/api/content', { token: admin, body: { payload: { media: [{ dataUrl: big }], run: runId } } });
  const bigGet = await call('GET', '/api/content');
  const bigBack = await call('POST', `/api/content/restore/${version1}`, { token: admin });
  check('a payload over a million characters is saved in parts and read back whole', okJson(bigSave) && bigGet.json.payload.media[0].dataUrl === big && okJson(bigBack));

  // Static assets served by same server
  const siteRoot = await call('GET', '/');
  check('the website itself is served by the same server with yingrig.com canonical', siteRoot.status === 200 && siteRoot.body.includes('https://yingrig.com/'));
  const siteCrm = await call('GET', '/crm.js');
  const siteLang = await call('GET', '/languages.js');
  const siteTrans = await call('GET', '/translations.js');
  const siteJson = await call('GET', '/content/site.json');
  check('all static site assets (crm.js, languages.js, translations.js, content/site.json) answer 200', [siteCrm, siteLang, siteTrans, siteJson].every((x) => x.status === 200));

  // Mail settings
  r = await call('PUT', '/api/settings', {
    token: admin,
    body: {
      listName: 'Yingrig Sangha',
      fromName: 'Yingrig Sangha',
      fromEmail: 'hello@yingrig.com',
      replyTo: 'lotus@example.org',
      provider: 'log',
      apiKey: 'lotus-key-1111',
      doubleOptIn: true,
      welcomeEnabled: true,
      welcomeSubject: 'Welcome *|FNAME|* to *|LIST:NAME|*',
      welcomeHtml: '<p>Dear *|FNAME|*, thank you for joining *|LIST:NAME|*.</p>',
      footerAddress: 'Golden Mountain Retreat, Lotus Lane 11, Somerset',
    },
  });
  const setGet = await call('GET', '/api/settings', { token: admin });
  check('an Admin saves mail settings', okJson(r));
  check('settings show the API key only as configured true', okJson(setGet) && setGet.json.settings.configured === true && !('apiKey' in setGet.json.settings) && setGet.json.settings.provider === 'log');
  check('an unknown mail provider answers 400', (await call('PUT', '/api/settings', { token: admin, body: { provider: 'carrier-pigeon' } })).status === 400);
  check('health shows the log provider as configured', (await call('GET', '/api/health')).json.mail.configured === true);

  // Subscribe, double opt-in, confirm, welcome, unsubscribe
  const subEmail = `lotus-${runId}@example.org`;
  r = await call('POST', '/api/subscribe', { body: { name: 'Lotus Bloom', email: subEmail, interests: ['retreats'], consent: true } });
  check('public subscribe with double opt-in answers pending', okJson(r) && r.json.status === 'pending', short(r));

  const confirmMail = (await mailsTo(admin, subEmail)).find((m) => m.kind === 'confirm');
  const confirmToken = findToken(/\/api\/confirm\?t=([0-9a-f]+)/, confirmMail?.html);
  check('a confirmation mail with the confirm address is written to the outbox', Boolean(confirmMail && confirmToken && confirmMail.html.includes('Lotus')));

  r = await call('GET', `/api/confirm?t=${confirmToken}`);
  check('the confirm address answers an HTML page', r.status === 200 && (r.headers.get('content-type') || '').includes('text/html'));

  const subRow = (await call('GET', `/api/subscribers?q=${subEmail}`, { token: editor })).json.subscribers[0];
  check('after confirming the subscriber is subscribed', subRow?.status === 'subscribed');
  check(
    'the subscriber object carries every field of API.md',
    ['id', 'email', 'name', 'firstName', 'tags', 'interests', 'status', 'source', 'consent', 'createdAt', 'updatedAt', 'unsubscribedAt'].every((k) => k in subRow)
  );

  const welcomeMail = (await mailsTo(admin, subEmail)).find((m) => m.kind === 'welcome');
  check('the welcome mail is sent with merge tags filled', Boolean(welcomeMail) && welcomeMail.subject === 'Welcome Lotus to Yingrig Sangha' && welcomeMail.html.includes('Dear Lotus,') && !welcomeMail.html.includes('*|'));
  check(
    'the welcome mail carries the unsubscribe footer, footer address and List-Unsubscribe header',
    welcomeMail.html.includes('/api/unsubscribe?t=') &&
      welcomeMail.html.includes('Golden Mountain Retreat, Lotus Lane 11') &&
      String(welcomeMail.headers['List-Unsubscribe'] || '').includes('/api/unsubscribe?t=')
  );

  const dupSub = await call('POST', '/api/subscribe', { body: { name: 'Lotus Bloom Light', email: subEmail.toUpperCase(), interests: ['teachings'], consent: true } });
  const subList = (await call('GET', `/api/subscribers?q=${subEmail}`, { token: editor })).json;
  check(
    'subscribing a known email again updates instead of duplicating',
    okJson(dupSub) && dupSub.json.status === 'subscribed' && subList.total === 1 && subList.subscribers[0].name === 'Lotus Bloom Light' && subList.subscribers[0].interests.includes('retreats') && subList.subscribers[0].interests.includes('teachings')
  );
  check('an unknown confirm token answers 404', (await call('GET', '/api/confirm?t=00ff00ff')).status === 404);

  const unsubToken = findToken(/\/api\/unsubscribe\?t=([0-9a-f]+)/, welcomeMail.html);
  const unsubPage = await call('GET', `/api/unsubscribe?t=${unsubToken}`);
  check('the unsubscribe page answers HTML with a button', unsubPage.status === 200 && unsubPage.body.includes('<button') && unsubPage.body.includes('method="post"'));
  const unsubPost = await call('POST', `/api/unsubscribe?t=${unsubToken}`);
  const afterUnsub = (await call('GET', `/api/subscribers?q=${subEmail}`, { token: editor })).json.subscribers[0];
  check('posting to the unsubscribe address sets status unsubscribed', unsubPost.status === 200 && afterUnsub.status === 'unsubscribed' && Boolean(afterUnsub.unsubscribedAt));

  // Rate limit
  const rateEmail = `sunflower-${runId}@example.org`;
  const codes = [];
  for (let i = 0; i < 11; i++) codes.push((await call('POST', '/api/subscribe', { body: { name: 'Sunflower', email: rateEmail, consent: true } })).status);
  check('subscribe allows 10 per email address per hour and answers 429 on the 11th', codes.slice(0, 10).every((c) => c === 200) && codes[10] === 429, JSON.stringify(codes));

  // CSV import/export, subscribers CRUD, tags
  const tag = `retreat-${runId}`;
  const gatherTag = `gathering-${runId}`;
  const csv = `email,name,tags\nmaple-${runId}@example.org,Maple Light,teachers;${tag}\n"river-${runId}@example.org","River Song, Kind",${tag}\nnot-an-address,Gentle Breeze,\n`;
  r = await call('POST', '/api/subscribers/import', { token: editor, body: { csv, tags: [gatherTag] } });
  check('csv import adds two and skips the line without an address', okJson(r) && r.json.added === 2 && r.json.updated === 0 && r.json.skipped === 1, short(r));
  r = await call('POST', '/api/subscribers/import', { token: editor, body: { csv } });
  check('importing the same csv again updates the two', okJson(r) && r.json.added === 0 && r.json.updated === 2, short(r));

  r = await call('GET', `/api/subscribers?tag=${tag}&status=subscribed&page=1&size=10`, { token: editor });
  check(
    'subscribers filter by tag and status with a total',
    okJson(r) && r.json.total === 2 && r.json.subscribers.every((s) => s.tags.includes(tag)) && r.json.subscribers.some((s) => s.name === 'River Song, Kind') && r.json.subscribers.some((s) => s.tags.includes(gatherTag))
  );
  r = await call('GET', `/api/subscribers?q=${runId}&page=1&size=1`, { token: editor });
  check('subscribers page through results with size', okJson(r) && r.json.subscribers.length === 1 && r.json.total >= 4);

  r = await call('GET', '/api/subscribers/export', { token: editor });
  check('export answers a csv with the imported people', r.status === 200 && (r.headers.get('content-type') || '').includes('text/csv') && r.body.includes(`maple-${runId}@example.org`) && r.body.startsWith('email,name'));
  check('export without signing in answers 401', (await call('GET', '/api/subscribers/export')).status === 401);

  r = await call('GET', '/api/tags', { token: editor });
  check('tags answer each tag with its count', okJson(r) && r.json.tags.find((t) => t.tag === tag)?.count === 2);

  const added = await call('POST', '/api/subscribers', { token: editor, body: { email: `jasmine-${runId}@example.org`, name: 'Jasmine Dawn', tags: ['volunteers'], interests: ['kitchen'], status: 'subscribed' } });
  const addedId = added.json.subscriber.id;
  check('an Editor adds a subscriber', okJson(added) && added.json.subscriber.firstName === 'Jasmine');
  r = await call('PATCH', `/api/subscribers/${addedId}`, { token: editor, body: { tags: ['volunteers', 'garden'], status: 'cleaned' } });
  check('an Editor updates a subscriber with PATCH', okJson(r) && r.json.subscriber.status === 'cleaned' && JSON.stringify(r.json.subscriber.tags) === JSON.stringify(['volunteers', 'garden']));
  check('an unknown subscriber status answers 400', (await call('PATCH', `/api/subscribers/${addedId}`, { token: editor, body: { status: 'sparkly' } })).status === 400);
  const d1 = await call('DELETE', `/api/subscribers/${addedId}`, { token: editor });
  const d2 = await call('DELETE', `/api/subscribers/${addedId}`, { token: editor });
  check('an Editor deletes a subscriber, and deleting again answers 404', okJson(d1) && d2.status === 404);
  check('listing subscribers without signing in answers 401', (await call('GET', '/api/subscribers')).status === 401);

  // Inquiries
  const inqEmail = `willow-${runId}@example.org`;
  r = await call('POST', '/api/inquiry', { body: { name: 'Willow Grace', email: inqEmail, note: 'May I bring my daughter?', eventTitle: 'Golden Mountain Retreat' } });
  let inqSub = (await call('GET', `/api/subscribers?q=${inqEmail}`, { token: editor })).json.subscribers[0];
  check('a public event inquiry answers ok', okJson(r));
  check('a new person from an inquiry becomes a contact tagged with the event', inqSub?.status === 'contact' && inqSub.tags.includes('Inquiry: Golden Mountain Retreat'));

  r = await call('POST', '/api/inquiry', { body: { name: 'Maple Light', email: `maple-${runId}@example.org`, note: 'Is there parking?', eventTitle: 'Spring Gathering' } });
  inqSub = (await call('GET', `/api/subscribers?q=maple-${runId}`, { token: editor })).json.subscribers[0];
  check('an inquiry from a known subscriber keeps the status and adds the tag', okJson(r) && inqSub.status === 'subscribed' && inqSub.tags.includes('Inquiry: Spring Gathering') && inqSub.tags.includes(tag));

  const inqs = (await call('GET', '/api/inquiries', { token: editor })).json.inquiries;
  const willowInq = inqs.find((x) => x.email === inqEmail);
  check('an Editor lists inquiries with every field', Boolean(willowInq) && willowInq.eventTitle === 'Golden Mountain Retreat' && willowInq.note === 'May I bring my daughter?' && Boolean(willowInq.createdAt));
  check('listing inquiries without signing in answers 401', (await call('GET', '/api/inquiries')).status === 401);
  const delInq = await call('DELETE', `/api/inquiries/${willowInq.id}`, { token: editor });
  const leftInqs = (await call('GET', '/api/inquiries', { token: editor })).json.inquiries;
  check('an Editor deletes an inquiry', okJson(delInq) && !leftInqs.some((x) => x.id === willowInq.id));

  // Campaigns, segments, sending, tracking, reports, scheduling, cron
  const campHtml = `<html><body><h1>Dear *|FNAME|*</h1><p>The *|LIST:NAME|* spring news for *|EMAIL|*, *|CURRENT_YEAR|*.</p><p><a href="https://example.org/golden-mountain?run=${runId}">Golden Mountain Retreat</a></p></body></html>`;
  const created = await call('POST', '/api/campaigns', {
    token: editor,
    body: { name: `Spring news ${runId}`, subject: 'Spring blessings, *|FNAME|*', previewText: 'Retreat dates inside', html: campHtml, segment: { tags: [tag], match: 'any', status: 'subscribed' } },
  });
  const cid = created.json.campaign.id;
  check(
    'an Editor creates a draft campaign with every field of API.md',
    okJson(created) && created.json.campaign.status === 'draft' && ['id', 'name', 'subject', 'previewText', 'fromName', 'replyTo', 'html', 'segment', 'status', 'scheduledAt', 'sentAt', 'createdAt', 'updatedAt', 'stats'].every((k) => k in created.json.campaign)
  );
  check('campaigns list includes the new campaign', (await call('GET', '/api/campaigns', { token: editor })).json.campaigns.some((c) => c.id === cid));
  check('a draft campaign is edited with PATCH', (await call('PATCH', `/api/campaigns/${cid}`, { token: editor, body: { fromName: 'Yingrig Sangha Retreats' } })).json.campaign.fromName === 'Yingrig Sangha Retreats');
  check('a campaign is read by its id', (await call('GET', `/api/campaigns/${cid}`, { token: editor })).json.campaign.id === cid);
  check('recipients count the subscribed people of the tag segment', (await call('GET', `/api/campaigns/${cid}/recipients`, { token: editor })).json.count === 2);

  await call('PATCH', `/api/campaigns/${cid}`, { token: editor, body: { segment: { tags: [tag, 'teachers'], match: 'all' } } });
  const narrowed = await call('GET', `/api/campaigns/${cid}/recipients`, { token: editor });
  await call('PATCH', `/api/campaigns/${cid}`, { token: editor, body: { segment: { tags: [tag], match: 'any' } } });
  check('a segment matching all tags narrows the recipients', narrowed.json.count === 1);

  const dup = await call('POST', `/api/campaigns/${cid}/duplicate`, { token: editor });
  const dupId = dup.json.campaign.id;
  check('a campaign is duplicated as a new draft', okJson(dup) && dupId !== cid && dup.json.campaign.status === 'draft' && dup.json.campaign.name.includes('(copy)'));

  const testSend = await call('POST', `/api/campaigns/${cid}/test`, { token: editor, body: { to: 'lotus@example.org' } });
  const testMail = (await mailsTo(admin, 'lotus@example.org')).find((m) => m.kind === 'test');
  check('a test mail is sent', okJson(testSend));
  check('the test mail is in the outbox with a [Test] subject', Boolean(testMail && testMail.subject.startsWith('[Test] Spring blessings')));

  const sendRes = await call('POST', `/api/campaigns/${cid}/send`, { token: editor });
  check('sending to the tag segment queues two recipients', okJson(sendRes) && sendRes.json.queued === 2);

  const mapleMail = (await mailsTo(admin, `maple-${runId}@example.org`)).find((m) => m.kind === 'campaign');
  const riverMail = (await mailsTo(admin, `river-${runId}@example.org`)).find((m) => m.kind === 'campaign');
  check('each recipient of the segment receives the campaign', Boolean(mapleMail && riverMail));
  check(
    'merge tags are filled in the subject and html in the outbox',
    mapleMail.subject === 'Spring blessings, Maple' &&
      mapleMail.html.includes('Dear Maple') &&
      mapleMail.html.includes(`maple-${runId}@example.org`) &&
      mapleMail.html.includes('Yingrig Sangha spring news') &&
      mapleMail.html.includes(String(new Date().getUTCFullYear())) &&
      riverMail.html.includes('Dear River') &&
      !mapleMail.html.includes('*|')
  );
  check(
    'the campaign mail has the open pixel, tracked links, footer and List-Unsubscribe header',
    /\/api\/t\/o\/[0-9a-f]+\.gif/.test(mapleMail.html) &&
      /\/api\/t\/c\/[0-9a-f]+\?u=https%3A%2F%2Fexample\.org%2Fgolden-mountain/.test(mapleMail.html) &&
      mapleMail.html.includes('Unsubscribe') &&
      String(mapleMail.headers['List-Unsubscribe'] || '').includes('/api/unsubscribe?t=') &&
      mapleMail.html.includes('Retreat dates inside') &&
      mapleMail.fromName === 'Yingrig Sangha Retreats'
  );
  check('people outside the segment receive nothing', !(await mailsTo(admin, subEmail)).some((m) => m.kind === 'campaign'));

  const sentCamp = (await call('GET', `/api/campaigns/${cid}`, { token: editor })).json.campaign;
  check('the campaign is marked sent with sentAt', sentCamp.status === 'sent' && Boolean(sentCamp.sentAt));
  check('a sent campaign cannot be edited', (await call('PATCH', `/api/campaigns/${cid}`, { token: editor, body: { subject: 'Later' } })).status === 409);
  check('a sent campaign cannot be sent twice', (await call('POST', `/api/campaigns/${cid}/send`, { token: editor })).status === 409);

  const sendId = findToken(/\/api\/t\/o\/([0-9a-f]+)\.gif/, mapleMail.html);
  const clickPath = findToken(/href="[^"]*?(\/api\/t\/c\/[^"]+)"/, mapleMail.html).replace(/&amp;/g, '&');
  const open1 = await call('GET', `/api/t/o/${sendId}.gif`);
  await call('GET', `/api/t/o/${sendId}.gif`);
  check('the open pixel answers a gif', open1.status === 200 && open1.headers.get('content-type') === 'image/gif');
  const click = await call('GET', clickPath);
  check('the click address redirects to the original link', click.status === 302 && click.headers.get('location') === `https://example.org/golden-mountain?run=${runId}`);
  check('a click address with an unknown send answers 404 and does not redirect', (await call('GET', '/api/t/c/00ff00ff?u=https%3A%2F%2Fexample.org')).status === 404);

  const mapleUnsub = findToken(/href="[^"]*?(\/api\/unsubscribe\?t=[^"]+)"/, mapleMail.html).replace(/&amp;/g, '&');
  await call('POST', mapleUnsub);
  const rep = (await call('GET', `/api/campaigns/${cid}/report`, { token: editor })).json;
  check('the report counts recipients, sent and failed', rep.ok && rep.recipients === 2 && rep.sent === 2 && rep.failed === 0);
  check('the report counts the opens and the unique open', rep.opens === 2 && rep.uniqueOpens === 1);
  check('the report counts the click and its link', rep.clicks === 1 && rep.uniqueClicks === 1 && rep.links[0]?.url === `https://example.org/golden-mountain?run=${runId}` && rep.links[0]?.clicks === 1);
  check('the report counts the unsubscribe from the campaign mail', rep.unsubscribes === 1);

  // Scheduled sending & cron
  check('the duplicate is pointed at another tag', okJson(await call('PATCH', `/api/campaigns/${dupId}`, { token: editor, body: { segment: { tags: [gatherTag], match: 'any' }, subject: 'Gathering news for *|NAME|*' } })));
  const sch = await call('POST', `/api/campaigns/${dupId}/schedule`, { token: editor, body: { at: '2099-01-01T07:00:00Z' } });
  const unsch = await call('POST', `/api/campaigns/${dupId}/unschedule`, { token: editor });
  check('a campaign is scheduled for later', okJson(sch) && sch.json.campaign.status === 'scheduled' && sch.json.campaign.scheduledAt === '2099-01-01T07:00:00.000Z');
  check('a scheduled campaign is unscheduled back to draft', okJson(unsch) && unsch.json.campaign.status === 'draft');

  const far = await call('POST', `/api/campaigns/${dupId}/schedule`, { token: editor, body: { at: '2099-01-01T07:00:00Z' } });
  const cron1 = await call('GET', '/__scheduled?cron=*%2F5+*+*+*+*');
  const still = (await call('GET', `/api/campaigns/${dupId}`, { token: editor })).json.campaign.status;
  check('the cron leaves a campaign that is not yet due', okJson(far) && cron1.status === 200 && still === 'scheduled');

  const dueAt = new Date(Date.now() - 60000).toISOString();
  const dueRes = await call('POST', `/api/campaigns/${dupId}/schedule`, { token: editor, body: { at: dueAt } });
  const cron2 = await call('GET', '/__scheduled?cron=*%2F5+*+*+*+*');
  const dueCamp = (await call('GET', `/api/campaigns/${dupId}`, { token: editor })).json.campaign;
  const dueRep = (await call('GET', `/api/campaigns/${dupId}/report`, { token: editor })).json;
  const gatheringMails = (await outbox(admin)).filter((m) => m.kind === 'campaign' && m.subject.startsWith('Gathering news'));
  check('the cron handler sends a scheduled campaign that is due (River, since Maple unsubscribed)', okJson(dueRes) && cron2.status === 200 && dueCamp.status === 'sent' && dueRep.recipients === 1 && dueRep.sent === 1);
  check('the scheduled mails have NAME filled', gatheringMails.some((m) => m.subject === 'Gathering news for River Song, Kind'));

  const delCamp = await call('DELETE', `/api/campaigns/${dupId}`, { token: editor });
  const getDelCamp = await call('GET', `/api/campaigns/${dupId}`, { token: editor });
  check('a campaign is deleted', okJson(delCamp) && getDelCamp.status === 404);
  check('campaigns without signing in answer 401', (await call('GET', '/api/campaigns')).status === 401);

  // Outbox & sign out
  const outRes = await call('GET', '/api/outbox', { token: admin });
  const m0 = outRes.json.mails[0];
  check('the outbox answers the newest log provider mails with their fields', okJson(outRes) && outRes.json.mails.length <= 100 && ['to', 'subject', 'html', 'text', 'headers', 'createdAt'].every((k) => k in m0));

  const delEd = await call('DELETE', `/api/users/${editorId}`, { token: admin });
  const edMe = await call('GET', '/api/auth/me', { token: editor });
  check('removing an account also ends its sessions', okJson(delEd) && edMe.status === 401);

  const outAdmin = await call('POST', '/api/auth/logout', { token: admin });
  const admMe = await call('GET', '/api/auth/me', { token: admin });
  check('sign out ends the session', okJson(outAdmin) && admMe.status === 401);

  console.log(`\nTOTAL ${passed} of ${passed + failed} checks pass${failed ? `, ${failed} FAIL` : ''}`);
  if (failed > 0) {
    console.error('\nFailures:\n' + failures.join('\n'));
    process.exitCode = 1;
  }
} finally {
  server.close();
  fs.rmSync(tmpDir, { recursive: true, force: true });
}
