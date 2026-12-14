// Public website content with version history.

import { HttpError, json, readJson, nowIso } from './util.js';
import { requireRole, EDITOR, ADMIN } from './auth.js';

export const PRIVATE_KEYS = ['users', 'subscribers', 'campaigns', 'settings', 'mailingWebhookUrl', 'activityLog', 'inquiries'];
const PART_CHARS = 500000; // at most about 1.5 MB per row, under the D1 row size
const KEEP_VERSIONS = 200;

export function stripPrivate(payload) {
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return payload;
  const out = { ...payload };
  for (const k of PRIVATE_KEYS) delete out[k];
  return out;
}

async function loadVersion(env, id) {
  const { results } = await env.DB.prepare('SELECT data FROM content_parts WHERE version_id = ? ORDER BY idx').bind(id).all();
  if (!results.length) return null;
  return JSON.parse(results.map((r) => r.data).join(''));
}

async function saveVersion(env, payload, savedBy) {
  const text = JSON.stringify(payload);
  const v = await env.DB.prepare('INSERT INTO content_versions (saved_at, saved_by, size) VALUES (?, ?, ?) RETURNING id, saved_at')
    .bind(nowIso(), savedBy, text.length).first();
  const stmts = [];
  for (let i = 0, idx = 0; i < text.length || idx === 0; i += PART_CHARS, idx++) {
    stmts.push(env.DB.prepare('INSERT INTO content_parts (version_id, idx, data) VALUES (?, ?, ?)').bind(v.id, idx, text.slice(i, i + PART_CHARS)));
  }
  stmts.push(
    env.DB.prepare('DELETE FROM content_parts WHERE version_id IN (SELECT id FROM content_versions WHERE id <= ?)').bind(v.id - KEEP_VERSIONS),
    env.DB.prepare('DELETE FROM content_versions WHERE id <= ?').bind(v.id - KEEP_VERSIONS)
  );
  await env.DB.batch(stmts);
  return v;
}

export async function getContent(request, env) {
  const v = await env.DB.prepare(
    'SELECT id, saved_at FROM content_versions v WHERE EXISTS (SELECT 1 FROM content_parts p WHERE p.version_id = v.id) ORDER BY id DESC LIMIT 1'
  ).first();
  if (!v) return json({ ok: true, payload: null, updatedAt: null });
  const payload = stripPrivate(await loadVersion(env, v.id));
  return json({ ok: true, payload, updatedAt: v.saved_at }, 200, { 'cache-control': 'no-store' });
}

export async function putContent(request, env) {
  const user = await requireRole(request, env, EDITOR);
  const body = await readJson(request);
  if (!body.payload || typeof body.payload !== 'object' || Array.isArray(body.payload)) {
    throw new HttpError(400, 'The body needs a payload object');
  }
  const v = await saveVersion(env, stripPrivate(body.payload), user.email);
  return json({ ok: true, updatedAt: v.saved_at });
}

export async function contentHistory(request, env) {
  await requireRole(request, env, EDITOR);
  const { results } = await env.DB.prepare('SELECT id, saved_at, saved_by, size FROM content_versions ORDER BY id DESC LIMIT 100').all();
  return json({ ok: true, versions: results.map((r) => ({ id: r.id, savedAt: r.saved_at, savedBy: r.saved_by, size: r.size })) });
}

export async function restoreContent(request, env, id) {
  const user = await requireRole(request, env, ADMIN);
  const payload = await loadVersion(env, id);
  if (payload == null) throw new HttpError(404, 'No such version');
  const clean = stripPrivate(payload);
  await saveVersion(env, clean, `${user.email} (restored version ${id})`);
  return json({ ok: true, payload: clean });
}
