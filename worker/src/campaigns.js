// Campaigns: drafts, test mails, segments, sending in batches, scheduling, tracking and reports.

import { HttpError, json, readJson, nowIso, randomHex, normEmail, asArray, parseJsonCol, baseUrlOf } from './util.js';
import { requireRole, EDITOR } from './auth.js';
import { loadSettings, sendMail } from './mail.js';
import { renderMail } from './render.js';

const EDITABLE = ['draft', 'scheduled'];

function normSegment(seg) {
  const s = seg && typeof seg === 'object' ? seg : {};
  return { tags: asArray(s.tags), match: s.match === 'all' ? 'all' : 'any', status: 'subscribed' };
}

function emptyStats() {
  return { recipients: 0, sent: 0, failed: 0, opens: 0, uniqueOpens: 0, clicks: 0, uniqueClicks: 0, unsubscribes: 0 };
}

function campaignOut(r, stats) {
  return {
    id: r.id,
    name: r.name,
    subject: r.subject,
    previewText: r.preview_text,
    fromName: r.from_name,
    replyTo: r.reply_to,
    html: r.html,
    segment: normSegment(parseJsonCol(r.segment, {})),
    status: r.status,
    scheduledAt: r.scheduled_at || null,
    sentAt: r.sent_at || null,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    stats: stats || emptyStats(),
  };
}

async function statsFor(env, ids) {
  const map = new Map(ids.map((id) => [id, emptyStats()]));
  if (!ids.length) return map;
  const marks = ids.map(() => '?').join(',');
  const sends = await env.DB.prepare(
    `SELECT campaign_id, COUNT(*) AS recipients, SUM(status = 'sent') AS sent, SUM(status = 'failed') AS failed FROM sends WHERE campaign_id IN (${marks}) GROUP BY campaign_id`
  ).bind(...ids).all();
  for (const r of sends.results) Object.assign(map.get(r.campaign_id), { recipients: r.recipients, sent: r.sent || 0, failed: r.failed || 0 });
  const events = await env.DB.prepare(
    `SELECT campaign_id, kind, COUNT(*) AS n, COUNT(DISTINCT send_id) AS u FROM events WHERE campaign_id IN (${marks}) GROUP BY campaign_id, kind`
  ).bind(...ids).all();
  for (const r of events.results) {
    const s = map.get(r.campaign_id);
    if (!s) continue;
    if (r.kind === 'open') Object.assign(s, { opens: r.n, uniqueOpens: r.u });
    if (r.kind === 'click') Object.assign(s, { clicks: r.n, uniqueClicks: r.u });
    if (r.kind === 'unsubscribe') s.unsubscribes = r.u;
  }
  return map;
}

async function getRow(env, id) {
  const r = await env.DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first();
  if (!r) throw new HttpError(404, 'No such campaign');
  return r;
}

async function oneOut(env, row) {
  const stats = await statsFor(env, [row.id]);
  return campaignOut(row, stats.get(row.id));
}

// SQL condition and bindings selecting the subscribers of a segment.
function segmentWhere(segment) {
  const seg = normSegment(segment);
  if (!seg.tags.length) return { sql: "status = 'subscribed'", binds: [] };
  const marks = seg.tags.map(() => '?').join(',');
  if (seg.match === 'all') {
    return {
      sql: `status = 'subscribed' AND (SELECT COUNT(DISTINCT j.value) FROM json_each(subscribers.tags) j WHERE j.value IN (${marks})) = ?`,
      binds: [...seg.tags, seg.tags.length],
    };
  }
  return { sql: `status = 'subscribed' AND EXISTS (SELECT 1 FROM json_each(subscribers.tags) j WHERE j.value IN (${marks}))`, binds: seg.tags };
}

export async function listCampaigns(request, env) {
  await requireRole(request, env, EDITOR);
  const { results } = await env.DB.prepare('SELECT * FROM campaigns ORDER BY id DESC').all();
  const stats = await statsFor(env, results.map((r) => r.id));
  return json({ ok: true, campaigns: results.map((r) => campaignOut(r, stats.get(r.id))) });
}

export async function createCampaign(request, env) {
  await requireRole(request, env, EDITOR);
  const body = await readJson(request);
  const settings = await loadSettings(env);
  const now = nowIso();
  const row = await env.DB.prepare(
    `INSERT INTO campaigns (name, subject, preview_text, from_name, reply_to, html, segment, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?) RETURNING *`
  ).bind(
    String(body.name || body.subject || 'Untitled campaign'),
    String(body.subject || ''),
    String(body.previewText || ''),
    String(body.fromName || settings.fromName || ''),
    String(body.replyTo || settings.replyTo || ''),
    String(body.html || ''),
    JSON.stringify(normSegment(body.segment)),
    now,
    now
  ).first();
  return json({ ok: true, campaign: campaignOut(row) });
}

export async function getCampaign(request, env, id) {
  await requireRole(request, env, EDITOR);
  return json({ ok: true, campaign: await oneOut(env, await getRow(env, id)) });
}

export async function updateCampaign(request, env, id) {
  await requireRole(request, env, EDITOR);
  const row = await getRow(env, id);
  if (!EDITABLE.includes(row.status)) throw new HttpError(409, `A ${row.status} campaign cannot be edited, duplicate it instead`);
  const body = await readJson(request);
  const pick = (k, col) => (body[k] !== undefined ? String(body[k] ?? '') : row[col]);
  const segment = body.segment !== undefined ? JSON.stringify(normSegment(body.segment)) : row.segment;
  const out = await env.DB.prepare(
    'UPDATE campaigns SET name = ?, subject = ?, preview_text = ?, from_name = ?, reply_to = ?, html = ?, segment = ?, updated_at = ? WHERE id = ? RETURNING *'
  ).bind(pick('name', 'name'), pick('subject', 'subject'), pick('previewText', 'preview_text'), pick('fromName', 'from_name'), pick('replyTo', 'reply_to'), pick('html', 'html'), segment, nowIso(), id).first();
  return json({ ok: true, campaign: await oneOut(env, out) });
}

export async function deleteCampaign(request, env, id) {
  await requireRole(request, env, EDITOR);
  const row = await getRow(env, id);
  if (row.status === 'sending') throw new HttpError(409, 'A campaign that is sending cannot be deleted');
  await env.DB.batch([
    env.DB.prepare('DELETE FROM events WHERE campaign_id = ?').bind(id),
    env.DB.prepare('DELETE FROM sends WHERE campaign_id = ?').bind(id),
    env.DB.prepare('DELETE FROM campaigns WHERE id = ?').bind(id),
  ]);
  return json({ ok: true });
}

export async function duplicateCampaign(request, env, id) {
  await requireRole(request, env, EDITOR);
  const r = await getRow(env, id);
  const now = nowIso();
  const row = await env.DB.prepare(
    `INSERT INTO campaigns (name, subject, preview_text, from_name, reply_to, html, segment, status, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'draft', ?, ?) RETURNING *`
  ).bind(`${r.name} (copy)`, r.subject, r.preview_text, r.from_name, r.reply_to, r.html, r.segment, now, now).first();
  return json({ ok: true, campaign: campaignOut(row) });
}

function campaignForRender(row) {
  return { subject: row.subject, html: row.html, previewText: row.preview_text };
}

export async function testCampaign(request, env, id) {
  await requireRole(request, env, EDITOR);
  const row = await getRow(env, id);
  const body = await readJson(request);
  const to = normEmail(body.to || '');
  if (!to) throw new HttpError(400, 'A valid email for the test is needed');
  const settings = await loadSettings(env);
  const known = await env.DB.prepare('SELECT * FROM subscribers WHERE email = ?').bind(to).first();
  const sub = known || { email: to, name: '', first_name: '', unsub_token: 'test-preview' };
  const mail = renderMail(campaignForRender(row), sub, settings, baseUrlOf(env, request), null);
  const res = await sendMail(env, settings, {
    to, toName: sub.name, kind: 'test', subject: `[Test] ${mail.subject}`, html: mail.html, headers: mail.headers, fromName: row.from_name, replyTo: row.reply_to,
  });
  if (!res.ok) throw new HttpError(502, res.error);
  return json({ ok: true });
}

export async function recipientsCount(request, env, id) {
  await requireRole(request, env, EDITOR);
  const row = await getRow(env, id);
  const w = segmentWhere(parseJsonCol(row.segment, {}));
  const r = await env.DB.prepare(`SELECT COUNT(*) AS n FROM subscribers WHERE ${w.sql}`).bind(...w.binds).first();
  return json({ ok: true, count: r.n });
}

// Claims a draft or scheduled campaign, writes one sends row per recipient, and answers the count.
async function queueCampaign(env, id, baseUrl) {
  const now = nowIso();
  const claimed = await env.DB.prepare(
    `UPDATE campaigns SET status = 'sending', base_url = CASE WHEN ? <> '' THEN ? ELSE base_url END, updated_at = ? WHERE id = ? AND status IN ('draft', 'scheduled') RETURNING *`
  ).bind(baseUrl || '', baseUrl || '', now, id).first();
  if (!claimed) return null;
  const w = segmentWhere(parseJsonCol(claimed.segment, {}));
  const { results } = await env.DB.prepare(`SELECT id, email FROM subscribers WHERE ${w.sql} ORDER BY id`).bind(...w.binds).all();
  const stmts = results.map((s) =>
    env.DB.prepare('INSERT INTO sends (id, campaign_id, subscriber_id, email, status, created_at) VALUES (?, ?, ?, ?, ?, ?)').bind(randomHex(16), id, s.id, s.email, 'queued', now)
  );
  for (let i = 0; i < stmts.length; i += 100) await env.DB.batch(stmts.slice(i, i + 100));
  if (!results.length) await env.DB.prepare("UPDATE campaigns SET status = 'sent', sent_at = ? WHERE id = ?").bind(now, id).run();
  return results.length;
}

function batchLimit(env, settings) {
  const n = parseInt(env.SEND_BATCH || '', 10);
  if (n > 0) return n;
  return settings.provider === 'log' ? 1000 : 40;
}

// Sends queued mails of one campaign, up to max, and marks the campaign sent when none remain.
export async function processQueue(env, id, max) {
  const settings = await loadSettings(env);
  const campaign = await env.DB.prepare('SELECT * FROM campaigns WHERE id = ?').bind(id).first();
  if (!campaign || campaign.status !== 'sending') return 0;
  const limit = max || batchLimit(env, settings);
  const baseUrl = campaign.base_url || (env.PUBLIC_URL ? String(env.PUBLIC_URL).replace(/\/+$/, '') : '');
  let done = 0;
  while (done < limit) {
    const { results } = await env.DB.prepare(
      `SELECT s.id AS send_id, sub.* FROM sends s LEFT JOIN subscribers sub ON sub.id = s.subscriber_id
       WHERE s.campaign_id = ? AND s.status = 'queued' LIMIT ?`
    ).bind(id, Math.min(25, limit - done)).all();
    if (!results.length) break;
    const updates = [];
    for (const r of results) {
      const now = nowIso();
      if (!r.id || r.status !== 'subscribed') {
        updates.push(env.DB.prepare("UPDATE sends SET status = 'failed', error = ? WHERE id = ?").bind('No longer subscribed', r.send_id));
        continue;
      }
      const mail = renderMail(campaignForRender(campaign), r, settings, baseUrl, r.send_id);
      const res = await sendMail(env, settings, {
        to: r.email, toName: r.name, kind: 'campaign', subject: mail.subject, html: mail.html, headers: mail.headers, fromName: campaign.from_name, replyTo: campaign.reply_to,
      });
      updates.push(
        res.ok
          ? env.DB.prepare("UPDATE sends SET status = 'sent', sent_at = ? WHERE id = ?").bind(now, r.send_id)
          : env.DB.prepare("UPDATE sends SET status = 'failed', error = ? WHERE id = ?").bind(res.error, r.send_id)
      );
    }
    await env.DB.batch(updates);
    done += results.length;
  }
  const left = await env.DB.prepare("SELECT COUNT(*) AS n FROM sends WHERE campaign_id = ? AND status = 'queued'").bind(id).first();
  if (!left.n) await env.DB.prepare("UPDATE campaigns SET status = 'sent', sent_at = COALESCE(sent_at, ?), updated_at = ? WHERE id = ? AND status = 'sending'").bind(nowIso(), nowIso(), id).run();
  return done;
}

export async function sendCampaign(request, env, id, ctx) {
  await requireRole(request, env, EDITOR);
  const row = await getRow(env, id);
  if (!EDITABLE.includes(row.status)) throw new HttpError(409, `This campaign is already ${row.status}`);
  if (!row.subject.trim()) throw new HttpError(400, 'The campaign needs a subject');
  const queued = await queueCampaign(env, id, baseUrlOf(env, request));
  if (queued == null) throw new HttpError(409, 'This campaign is already sending');
  if (queued) await processQueue(env, id);
  return json({ ok: true, queued });
}

export async function scheduleCampaign(request, env, id) {
  await requireRole(request, env, EDITOR);
  const row = await getRow(env, id);
  if (!EDITABLE.includes(row.status)) throw new HttpError(409, `This campaign is already ${row.status}`);
  const body = await readJson(request);
  const at = new Date(body.at);
  if (!body.at || isNaN(at.getTime())) throw new HttpError(400, 'The body needs a date and time in at');
  const out = await env.DB.prepare("UPDATE campaigns SET status = 'scheduled', scheduled_at = ?, base_url = ?, updated_at = ? WHERE id = ? RETURNING *")
    .bind(at.toISOString(), baseUrlOf(env, request), nowIso(), id).first();
  return json({ ok: true, campaign: await oneOut(env, out) });
}

export async function unscheduleCampaign(request, env, id) {
  await requireRole(request, env, EDITOR);
  const row = await getRow(env, id);
  if (row.status !== 'scheduled') throw new HttpError(409, 'This campaign is not scheduled');
  const out = await env.DB.prepare("UPDATE campaigns SET status = 'draft', scheduled_at = NULL, updated_at = ? WHERE id = ? RETURNING *").bind(nowIso(), id).first();
  return json({ ok: true, campaign: await oneOut(env, out) });
}

export async function campaignReport(request, env, id) {
  await requireRole(request, env, EDITOR);
  const row = await getRow(env, id);
  const s = (await statsFor(env, [row.id])).get(row.id);
  const { results } = await env.DB.prepare(
    "SELECT url, COUNT(*) AS clicks, COUNT(DISTINCT send_id) AS uniqueClicks FROM events WHERE campaign_id = ? AND kind = 'click' GROUP BY url ORDER BY clicks DESC"
  ).bind(id).all();
  return json({ ok: true, status: row.status, ...s, links: results });
}

const PIXEL = Uint8Array.from(atob('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7'), (c) => c.charCodeAt(0));

export async function trackOpen(request, env, sendId) {
  const send = await env.DB.prepare('SELECT id, campaign_id FROM sends WHERE id = ?').bind(sendId).first();
  if (send) await env.DB.prepare("INSERT INTO events (send_id, campaign_id, kind, created_at) VALUES (?, ?, 'open', ?)").bind(send.id, send.campaign_id, nowIso()).run();
  return new Response(PIXEL, { headers: { 'content-type': 'image/gif', 'cache-control': 'no-store, no-cache, must-revalidate, max-age=0' } });
}

export async function trackClick(request, env, sendId) {
  const u = new URL(request.url).searchParams.get('u') || '';
  let target;
  try {
    target = new URL(u);
  } catch {
    throw new HttpError(400, 'The link is not a valid address');
  }
  if (!['http:', 'https:'].includes(target.protocol)) throw new HttpError(400, 'Only http and https links are followed');
  const send = await env.DB.prepare('SELECT id, campaign_id FROM sends WHERE id = ?').bind(sendId).first();
  if (!send) throw new HttpError(404, 'This link is not known');
  await env.DB.prepare("INSERT INTO events (send_id, campaign_id, kind, url, created_at) VALUES (?, ?, 'click', ?, ?)").bind(send.id, send.campaign_id, target.toString(), nowIso()).run();
  return new Response(null, { status: 302, headers: { location: target.toString(), 'cache-control': 'no-store' } });
}

// The cron run, every five minutes: queue due scheduled campaigns, continue sending ones, tidy old rows.
export async function runScheduled(env) {
  const now = nowIso();
  const due = await env.DB.prepare("SELECT id FROM campaigns WHERE status = 'scheduled' AND scheduled_at <= ? ORDER BY scheduled_at").bind(now).all();
  for (const c of due.results) await queueCampaign(env, c.id, '');
  const sending = await env.DB.prepare("SELECT id FROM campaigns WHERE status = 'sending' ORDER BY id").all();
  for (const c of sending.results) await processQueue(env, c.id);
  const hourAgo = new Date(Date.now() - 2 * 3600000).toISOString().slice(0, 13);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM rate_limits WHERE win < ?').bind(hourAgo),
    env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now),
  ]);
  return { queued: due.results.length, sending: sending.results.length };
}
