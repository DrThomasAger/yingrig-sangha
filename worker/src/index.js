// Yingrig Sangha server: one Cloudflare Worker serving the website, its editor and the API in API.md.

import { HttpError, json, VERSION } from './util.js';
import * as auth from './auth.js';
import * as content from './content.js';
import * as audience from './audience.js';
import * as campaigns from './campaigns.js';
import * as mail from './mail.js';

// [method, pattern, handler(request, env, params, ctx)]
const ROUTES = [
  ['GET', /^\/api\/health$/, health],

  ['GET', /^\/api\/content$/, (r, e) => content.getContent(r, e)],
  ['PUT', /^\/api\/content$/, (r, e) => content.putContent(r, e)],
  ['GET', /^\/api\/content\/history$/, (r, e) => content.contentHistory(r, e)],
  ['POST', /^\/api\/content\/restore\/(\d+)$/, (r, e, p) => content.restoreContent(r, e, Number(p[1]))],

  ['POST', /^\/api\/auth\/login$/, (r, e) => auth.login(r, e)],
  ['POST', /^\/api\/auth\/logout$/, (r, e) => auth.logout(r, e)],
  ['GET', /^\/api\/auth\/me$/, (r, e) => auth.me(r, e)],
  ['POST', /^\/api\/auth\/password$/, (r, e) => auth.changePassword(r, e)],
  ['GET', /^\/api\/users$/, (r, e) => auth.listUsers(r, e)],
  ['POST', /^\/api\/users$/, (r, e) => auth.createUser(r, e)],
  ['PATCH', /^\/api\/users\/(\d+)$/, (r, e, p) => auth.updateUser(r, e, Number(p[1]))],
  ['DELETE', /^\/api\/users\/(\d+)$/, (r, e, p) => auth.deleteUser(r, e, Number(p[1]))],

  ['POST', /^\/api\/subscribe$/, (r, e) => audience.subscribe(r, e)],
  ['GET', /^\/api\/confirm$/, (r, e) => audience.confirm(r, e)],
  ['GET', /^\/api\/unsubscribe$/, (r, e) => audience.unsubscribePage(r, e)],
  ['POST', /^\/api\/unsubscribe$/, (r, e) => audience.unsubscribe(r, e)],
  ['GET', /^\/api\/subscribers$/, (r, e) => audience.listSubscribers(r, e)],
  ['POST', /^\/api\/subscribers$/, (r, e) => audience.createSubscriber(r, e)],
  ['POST', /^\/api\/subscribers\/import$/, (r, e) => audience.importSubscribers(r, e)],
  ['GET', /^\/api\/subscribers\/export$/, (r, e) => audience.exportSubscribers(r, e)],
  ['GET', /^\/api\/subscribers\/(\d+)$/, (r, e, p) => audience.getSubscriber(r, e, Number(p[1]))],
  ['PATCH', /^\/api\/subscribers\/(\d+)$/, (r, e, p) => audience.updateSubscriber(r, e, Number(p[1]))],
  ['DELETE', /^\/api\/subscribers\/(\d+)$/, (r, e, p) => audience.deleteSubscriber(r, e, Number(p[1]))],
  ['GET', /^\/api\/tags$/, (r, e) => audience.listTags(r, e)],
  ['POST', /^\/api\/inquiry$/, (r, e) => audience.createInquiry(r, e)],
  ['GET', /^\/api\/inquiries$/, (r, e) => audience.listInquiries(r, e)],
  ['DELETE', /^\/api\/inquiries\/(\d+)$/, (r, e, p) => audience.deleteInquiry(r, e, Number(p[1]))],

  ['GET', /^\/api\/campaigns$/, (r, e) => campaigns.listCampaigns(r, e)],
  ['POST', /^\/api\/campaigns$/, (r, e) => campaigns.createCampaign(r, e)],
  ['GET', /^\/api\/campaigns\/(\d+)$/, (r, e, p) => campaigns.getCampaign(r, e, Number(p[1]))],
  ['PATCH', /^\/api\/campaigns\/(\d+)$/, (r, e, p) => campaigns.updateCampaign(r, e, Number(p[1]))],
  ['PUT', /^\/api\/campaigns\/(\d+)$/, (r, e, p) => campaigns.updateCampaign(r, e, Number(p[1]))],
  ['DELETE', /^\/api\/campaigns\/(\d+)$/, (r, e, p) => campaigns.deleteCampaign(r, e, Number(p[1]))],
  ['POST', /^\/api\/campaigns\/(\d+)\/duplicate$/, (r, e, p) => campaigns.duplicateCampaign(r, e, Number(p[1]))],
  ['POST', /^\/api\/campaigns\/(\d+)\/test$/, (r, e, p) => campaigns.testCampaign(r, e, Number(p[1]))],
  ['GET', /^\/api\/campaigns\/(\d+)\/recipients$/, (r, e, p) => campaigns.recipientsCount(r, e, Number(p[1]))],
  ['POST', /^\/api\/campaigns\/(\d+)\/send$/, (r, e, p, c) => campaigns.sendCampaign(r, e, Number(p[1]), c)],
  ['POST', /^\/api\/campaigns\/(\d+)\/schedule$/, (r, e, p) => campaigns.scheduleCampaign(r, e, Number(p[1]))],
  ['POST', /^\/api\/campaigns\/(\d+)\/unschedule$/, (r, e, p) => campaigns.unscheduleCampaign(r, e, Number(p[1]))],
  ['GET', /^\/api\/campaigns\/(\d+)\/report$/, (r, e, p) => campaigns.campaignReport(r, e, Number(p[1]))],

  ['GET', /^\/api\/t\/o\/([0-9a-f]+)\.gif$/, (r, e, p) => campaigns.trackOpen(r, e, p[1])],
  ['GET', /^\/api\/t\/c\/([0-9a-f]+)$/, (r, e, p) => campaigns.trackClick(r, e, p[1])],

  ['GET', /^\/api\/settings$/, (r, e) => mail.getSettings(r, e)],
  ['PUT', /^\/api\/settings$/, (r, e) => mail.putSettings(r, e)],
  ['GET', /^\/api\/outbox$/, (r, e) => mail.getOutbox(r, e)],
  ['GET', /^\/api\/backup\/snapshot$/, backupSnapshot],
];

const SECURITY_HEADERS = {
  'strict-transport-security': 'max-age=63072000; includeSubDomains; preload',
  'x-content-type-options': 'nosniff',
  'x-frame-options': 'DENY',
  'referrer-policy': 'strict-origin-when-cross-origin',
  'permissions-policy': 'camera=(), microphone=(), geolocation=(), interest-cohort=()',
  'x-permitted-cross-domain-policies': 'none',
  'cross-origin-opener-policy': 'same-origin',
};

async function sha256Hex(text) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function backupSnapshot(request, env) {
  const admin = await auth.requireRole(request, env, auth.ADMIN);
  const latestVer = await env.DB.prepare(
    'SELECT id, saved_at, saved_by, size FROM content_versions v WHERE EXISTS (SELECT 1 FROM content_parts p WHERE p.version_id = v.id) ORDER BY id DESC LIMIT 1'
  ).first();
  let contentPayload = null;
  if (latestVer) {
    const parts = await env.DB.prepare('SELECT data FROM content_parts WHERE version_id = ? ORDER BY idx').bind(latestVer.id).all();
    try { contentPayload = JSON.parse((parts.results || []).map((p) => p.data).join('')); } catch {}
  }
  const [usersRes, subsRes, campsRes, inqRes, versionsRes, settings] = await Promise.all([
    env.DB.prepare('SELECT id, email, name, role, created_at FROM users ORDER BY id').all(),
    env.DB.prepare('SELECT id, email, name, first_name, tags, interests, status, source, consent, created_at, updated_at, unsubscribed_at FROM subscribers ORDER BY id').all(),
    env.DB.prepare('SELECT id, name, subject, preview_text, from_name, reply_to, html, segment, status, scheduled_at, sent_at, created_at, updated_at FROM campaigns ORDER BY id').all(),
    env.DB.prepare('SELECT id, name, email, note, event_title, created_at FROM inquiries ORDER BY id').all(),
    env.DB.prepare('SELECT id, saved_at, saved_by, size FROM content_versions ORDER BY id DESC LIMIT 50').all(),
    mail.loadSettings(env),
  ]);
  const redactedSettings = { ...settings, apiKey: undefined, apiKeyConfigured: Boolean(settings.apiKey || env.MAIL_API_KEY) };
  const snapshot = {
    schemaVersion: 1,
    domain: 'yingrig.com',
    exportedAt: new Date().toISOString(),
    exportedBy: admin.email,
    latestContentVersion: latestVer || null,
    contentPayload,
    contentVersions: versionsRes.results || [],
    users: usersRes.results || [],
    subscribers: subsRes.results || [],
    campaigns: campsRes.results || [],
    inquiries: inqRes.results || [],
    settings: redactedSettings,
  };
  const sha256 = await sha256Hex(JSON.stringify(snapshot));
  return json({ ok: true, sha256, snapshot }, 200, {
    'cache-control': 'no-store',
    'content-disposition': `attachment; filename="yingrig-backup-${snapshot.exportedAt.slice(0, 10)}.json"`,
  });
}

async function health(request, env) {
  const settings = await mail.loadSettings(env);
  return json({
    ok: true,
    version: VERSION,
    domain: 'yingrig.com',
    securityHardened: true,
    mail: { provider: settings.provider, configured: mail.mailConfigured(settings, env) },
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get('origin');
  const allowed = String(env.SITE_ORIGIN || '*').split(',').map((s) => s.trim().replace(/\/+$/, '')).filter(Boolean);
  let allow;
  if (allowed.includes('*')) allow = origin || '*';
  else if (origin && allowed.includes(origin)) allow = origin;
  else allow = allowed[0] || '*';
  return {
    'access-control-allow-origin': allow,
    'access-control-allow-methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
    'access-control-allow-headers': 'Authorization, Content-Type',
    'access-control-expose-headers': 'Content-Disposition',
    'access-control-max-age': '86400',
    vary: 'Origin',
  };
}

function withHeaders(response, headers) {
  const r = new Response(response.body, response);
  for (const [k, v] of Object.entries(headers)) r.headers.set(k, v);
  return r;
}

async function handleApi(request, env, ctx, url) {
  const cors = { ...SECURITY_HEADERS, 'cache-control': 'no-store', ...corsHeaders(request, env) };
  if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
  try {
    let pathMatched = false;
    for (const [method, pattern, handler] of ROUTES) {
      const m = url.pathname.match(pattern);
      if (!m) continue;
      pathMatched = true;
      if (method !== request.method && !(method === 'GET' && request.method === 'HEAD')) continue;
      return withHeaders(await handler(request, env, m, ctx), cors);
    }
    throw new HttpError(pathMatched ? 405 : 404, pathMatched ? 'This method is not used on this address' : 'No such address');
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(e && e.stack ? e.stack : e);
    return json({ ok: false, error: e && e.message ? e.message : String(e) }, status, cors);
  }
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    if (url.pathname === '/api' || url.pathname.startsWith('/api/')) return handleApi(request, env, ctx, url);
    if (env.ASSETS) {
      const resp = await env.ASSETS.fetch(request);
      return withHeaders(resp, SECURITY_HEADERS);
    }
    return new Response('Not found', { status: 404, headers: SECURITY_HEADERS });
  },

  async scheduled(controller, env, ctx) {
    await campaigns.runScheduled(env);
  },
};
