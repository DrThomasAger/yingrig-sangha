// The audience: subscribe, confirm, unsubscribe, subscribers, import, export, tags, inquiries.

import {
  HttpError, json, html, page, readJson, nowIso, randomHex, normEmail, asArray, uniq, parseJsonCol, escapeHtml, firstNameOf, baseUrlOf,
} from './util.js';
import { requireRole, EDITOR } from './auth.js';
import { loadSettings, sendMail } from './mail.js';
import { renderMail } from './render.js';

export const STATUSES = ['subscribed', 'pending', 'unsubscribed', 'cleaned', 'contact'];

export function subOut(r) {
  if (!r) return null;
  return {
    id: r.id,
    email: r.email,
    name: r.name,
    firstName: r.first_name,
    tags: parseJsonCol(r.tags, []),
    interests: parseJsonCol(r.interests, []),
    status: r.status,
    source: r.source,
    consent: Boolean(r.consent),
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    unsubscribedAt: r.unsubscribed_at || null,
  };
}

// Counts one use of a key in the current hour and answers the count.
async function hit(env, key) {
  const win = new Date().toISOString().slice(0, 13);
  const r = await env.DB.prepare(
    'INSERT INTO rate_limits (key, win, count) VALUES (?, ?, 1) ON CONFLICT(key, win) DO UPDATE SET count = count + 1 RETURNING count'
  ).bind(key, win).first();
  return r.count;
}

async function limitPublic(request, env, email) {
  const ip = request.headers.get('cf-connecting-ip')
    || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
    || 'local';
  if ((await hit(env, 'email:' + email)) > 10) throw new HttpError(429, 'Too many requests for this email address, please try again in an hour');
  const ipLimit = parseInt(env.IP_HOURLY_LIMIT || '60', 10) || 60;
  if ((await hit(env, 'ip:' + ip)) > ipLimit) throw new HttpError(429, 'Too many requests from this network address, please try again in an hour');
}

async function byEmail(env, email) {
  return env.DB.prepare('SELECT * FROM subscribers WHERE email = ?').bind(email).first();
}

async function sendConfirm(env, settings, sub, baseUrl) {
  const link = `${baseUrl}/api/confirm?t=${sub.confirm_token}`;
  const list = escapeHtml(settings.listName);
  const mail = renderMail(
    {
      subject: 'Please confirm your subscription to *|LIST:NAME|*',
      html: `<p>Dear *|FNAME|*,</p><p>Please confirm that you would like to receive mail from ${list}.</p><p style="text-align:center;margin:28px 0"><a href="${link}" style="background:#8a5a2b;color:#fff;padding:12px 26px;border-radius:999px;text-decoration:none">Yes, subscribe me</a></p><p>If the button does not open, copy this address into your browser:<br>${link}</p><p>If you did not ask for this, nothing more will reach you.</p>`,
    },
    sub,
    settings,
    baseUrl,
    null
  );
  return sendMail(env, settings, { to: sub.email, toName: sub.name, kind: 'confirm', ...mail });
}

export async function sendWelcome(env, settings, sub, baseUrl) {
  if (!settings.welcomeEnabled) return { ok: true, skipped: true };
  const mail = renderMail({ subject: settings.welcomeSubject, html: settings.welcomeHtml }, sub, settings, baseUrl, null);
  return sendMail(env, settings, { to: sub.email, toName: sub.name, kind: 'welcome', ...mail });
}

export async function subscribe(request, env) {
  const body = await readJson(request);
  const email = normEmail(body.email || '');
  if (!email) throw new HttpError(400, 'A valid email is needed');
  if (body.consent === false) throw new HttpError(400, 'Consent is needed to join the mailing list');
  await limitPublic(request, env, email);
  const settings = await loadSettings(env);
  const baseUrl = baseUrlOf(env, request);
  const now = nowIso();
  const name = String(body.name || '').trim();
  const interests = asArray(body.interests);
  const source = String(body.source || 'website');
  const existing = await byEmail(env, email);
  let row;
  let becameSubscribed = false;
  if (existing) {
    const mergedInterests = uniq([...parseJsonCol(existing.interests, []), ...interests]);
    const newName = name || existing.name;
    let status = existing.status;
    let confirmToken = existing.confirm_token;
    if (status !== 'subscribed') {
      if (settings.doubleOptIn) {
        status = 'pending';
        confirmToken = confirmToken || randomHex(24);
      } else {
        status = 'subscribed';
        becameSubscribed = true;
      }
    }
    row = await env.DB.prepare(
      `UPDATE subscribers SET name = ?, first_name = ?, interests = ?, consent = 1, status = ?, confirm_token = ?, updated_at = ?,
       unsubscribed_at = CASE WHEN ? = 'unsubscribed' THEN unsubscribed_at ELSE NULL END WHERE id = ? RETURNING *`
    ).bind(newName, firstNameOf(newName) || existing.first_name, JSON.stringify(mergedInterests), status, confirmToken, now, status, existing.id).first();
  } else {
    const status = settings.doubleOptIn ? 'pending' : 'subscribed';
    becameSubscribed = status === 'subscribed';
    row = await env.DB.prepare(
      `INSERT INTO subscribers (email, name, first_name, tags, interests, status, source, consent, created_at, updated_at, unsub_token, confirm_token)
       VALUES (?, ?, ?, '[]', ?, ?, ?, 1, ?, ?, ?, ?) RETURNING *`
    ).bind(email, name, firstNameOf(name), JSON.stringify(interests), status, source, now, now, randomHex(24), status === 'pending' ? randomHex(24) : null).first();
  }
  if (row.status === 'pending') await sendConfirm(env, settings, row, baseUrl);
  if (becameSubscribed) await sendWelcome(env, settings, row, baseUrl);
  return json({ ok: true, status: row.status });
}

export async function confirm(request, env) {
  const t = new URL(request.url).searchParams.get('t') || '';
  const row = t ? await env.DB.prepare('SELECT * FROM subscribers WHERE confirm_token = ?').bind(t).first() : null;
  if (!row) return html(page('Link not known', '<h1>This confirmation link is not known</h1><p>It may have been replaced by a newer one. Joining again from the website sends a fresh link.</p>'), 404);
  const settings = await loadSettings(env);
  if (row.status !== 'subscribed') {
    const updated = await env.DB.prepare("UPDATE subscribers SET status = 'subscribed', consent = 1, unsubscribed_at = NULL, updated_at = ? WHERE id = ? RETURNING *")
      .bind(nowIso(), row.id).first();
    await sendWelcome(env, settings, updated, baseUrlOf(env, request));
  }
  return html(page('Subscribed', `<h1>Thank you, you are subscribed</h1><p>News from ${escapeHtml(settings.listName)} will reach you at ${escapeHtml(row.email)}.</p>`));
}

export async function unsubscribePage(request, env) {
  const url = new URL(request.url);
  const t = url.searchParams.get('t') || '';
  const row = t ? await env.DB.prepare('SELECT * FROM subscribers WHERE unsub_token = ?').bind(t).first() : null;
  if (!row) return html(page('Link not known', '<h1>This unsubscribe link is not known</h1>'), 404);
  const settings = await loadSettings(env);
  if (row.status === 'unsubscribed') {
    return html(page('Unsubscribed', `<h1>You are unsubscribed</h1><p>${escapeHtml(row.email)} receives no more mail from ${escapeHtml(settings.listName)}.</p>`));
  }
  return html(
    page(
      'Unsubscribe',
      `<h1>Unsubscribe</h1><p>Stop mail from ${escapeHtml(settings.listName)} to ${escapeHtml(row.email)}.</p><form method="post" action="${escapeHtml(url.pathname + url.search)}"><button type="submit">Unsubscribe</button></form>`
    )
  );
}

export async function unsubscribe(request, env) {
  const url = new URL(request.url);
  const t = url.searchParams.get('t') || '';
  const s = url.searchParams.get('s') || '';
  const row = t ? await env.DB.prepare('SELECT * FROM subscribers WHERE unsub_token = ?').bind(t).first() : null;
  if (!row) return html(page('Link not known', '<h1>This unsubscribe link is not known</h1>'), 404);
  const settings = await loadSettings(env);
  if (row.status !== 'unsubscribed') {
    const now = nowIso();
    const stmts = [env.DB.prepare("UPDATE subscribers SET status = 'unsubscribed', unsubscribed_at = ?, updated_at = ? WHERE id = ?").bind(now, now, row.id)];
    if (s) {
      const send = await env.DB.prepare('SELECT * FROM sends WHERE id = ? AND subscriber_id = ?').bind(s, row.id).first();
      if (send) stmts.push(env.DB.prepare("INSERT INTO events (send_id, campaign_id, kind, created_at) VALUES (?, ?, 'unsubscribe', ?)").bind(send.id, send.campaign_id, now));
    }
    await env.DB.batch(stmts);
  }
  return html(page('Unsubscribed', `<h1>You are unsubscribed</h1><p>${escapeHtml(row.email)} receives no more mail from ${escapeHtml(settings.listName)}.</p>`));
}

export async function listSubscribers(request, env) {
  await requireRole(request, env, EDITOR);
  const p = new URL(request.url).searchParams;
  const where = [];
  const binds = [];
  const q = (p.get('q') || '').trim();
  if (q) {
    where.push('(email LIKE ? OR name LIKE ?)');
    binds.push(`%${q}%`, `%${q}%`);
  }
  const tag = (p.get('tag') || '').trim();
  if (tag) {
    where.push('EXISTS (SELECT 1 FROM json_each(subscribers.tags) j WHERE j.value = ?)');
    binds.push(tag);
  }
  const status = (p.get('status') || '').trim();
  if (status) {
    where.push('status = ?');
    binds.push(status);
  }
  const size = Math.min(Math.max(parseInt(p.get('size') || '50', 10) || 50, 1), 1000);
  const pageNo = Math.max(parseInt(p.get('page') || '1', 10) || 1, 1);
  const w = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const total = (await env.DB.prepare(`SELECT COUNT(*) AS n FROM subscribers ${w}`).bind(...binds).first()).n;
  const { results } = await env.DB.prepare(`SELECT * FROM subscribers ${w} ORDER BY id DESC LIMIT ? OFFSET ?`)
    .bind(...binds, size, (pageNo - 1) * size).all();
  return json({ ok: true, total, page: pageNo, size, subscribers: results.map(subOut) });
}

function checkStatus(status) {
  if (!STATUSES.includes(status)) throw new HttpError(400, 'The status is one of ' + STATUSES.join(', '));
  return status;
}

export async function createSubscriber(request, env) {
  await requireRole(request, env, EDITOR);
  const body = await readJson(request);
  const email = normEmail(body.email || '');
  if (!email) throw new HttpError(400, 'A valid email is needed');
  const status = checkStatus(body.status || 'subscribed');
  const now = nowIso();
  const name = String(body.name || '').trim();
  const existing = await byEmail(env, email);
  let row;
  if (existing) {
    const tags = uniq([...parseJsonCol(existing.tags, []), ...asArray(body.tags)]);
    const interests = uniq([...parseJsonCol(existing.interests, []), ...asArray(body.interests)]);
    const n = name || existing.name;
    row = await env.DB.prepare(
      `UPDATE subscribers SET name = ?, first_name = ?, tags = ?, interests = ?, status = ?, updated_at = ?,
       unsubscribed_at = CASE WHEN ? = 'unsubscribed' THEN COALESCE(unsubscribed_at, ?) ELSE NULL END WHERE id = ? RETURNING *`
    ).bind(n, body.firstName || firstNameOf(n), JSON.stringify(tags), JSON.stringify(interests), status, now, status, now, existing.id).first();
  } else {
    row = await env.DB.prepare(
      `INSERT INTO subscribers (email, name, first_name, tags, interests, status, source, consent, created_at, updated_at, unsubscribed_at, unsub_token)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?) RETURNING *`
    ).bind(
      email, name, body.firstName || firstNameOf(name), JSON.stringify(uniq(asArray(body.tags))), JSON.stringify(uniq(asArray(body.interests))),
      status, String(body.source || 'editor'), body.consent === false ? 0 : 1, now, now, status === 'unsubscribed' ? now : null, randomHex(24)
    ).first();
  }
  return json({ ok: true, subscriber: subOut(row) });
}

export async function getSubscriber(request, env, id) {
  await requireRole(request, env, EDITOR);
  const row = await env.DB.prepare('SELECT * FROM subscribers WHERE id = ?').bind(id).first();
  if (!row) throw new HttpError(404, 'No such subscriber');
  return json({ ok: true, subscriber: subOut(row) });
}

export async function updateSubscriber(request, env, id) {
  await requireRole(request, env, EDITOR);
  const row = await env.DB.prepare('SELECT * FROM subscribers WHERE id = ?').bind(id).first();
  if (!row) throw new HttpError(404, 'No such subscriber');
  const body = await readJson(request);
  let email = row.email;
  if (body.email !== undefined) {
    email = normEmail(body.email);
    if (!email) throw new HttpError(400, 'A valid email is needed');
    if (email !== row.email.toLowerCase()) {
      const other = await byEmail(env, email);
      if (other && other.id !== row.id) throw new HttpError(409, 'Another subscriber has this email');
    }
  }
  const name = body.name !== undefined ? String(body.name).trim() : row.name;
  const firstName = body.firstName !== undefined ? String(body.firstName) : body.name !== undefined ? firstNameOf(name) : row.first_name;
  const tags = body.tags !== undefined ? uniq(asArray(body.tags)) : parseJsonCol(row.tags, []);
  const interests = body.interests !== undefined ? uniq(asArray(body.interests)) : parseJsonCol(row.interests, []);
  const status = body.status !== undefined ? checkStatus(body.status) : row.status;
  const consent = body.consent !== undefined ? (body.consent ? 1 : 0) : row.consent;
  const now = nowIso();
  const unsubAt = status === 'unsubscribed' ? row.unsubscribed_at || now : null;
  const out = await env.DB.prepare(
    'UPDATE subscribers SET email = ?, name = ?, first_name = ?, tags = ?, interests = ?, status = ?, consent = ?, unsubscribed_at = ?, updated_at = ? WHERE id = ? RETURNING *'
  ).bind(email, name, firstName, JSON.stringify(tags), JSON.stringify(interests), status, consent, unsubAt, now, id).first();
  return json({ ok: true, subscriber: subOut(out) });
}

export async function deleteSubscriber(request, env, id) {
  await requireRole(request, env, EDITOR);
  const r = await env.DB.prepare('DELETE FROM subscribers WHERE id = ?').bind(id).run();
  if (!r.meta.changes) throw new HttpError(404, 'No such subscriber');
  return json({ ok: true });
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  const s = String(text || '').replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (quoted) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += c;
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((r) => r.some((f) => f.trim() !== ''));
}

export async function importSubscribers(request, env) {
  await requireRole(request, env, EDITOR);
  const body = await readJson(request);
  const rows = parseCsv(body.csv);
  const extraTags = asArray(body.tags);
  let cols = { email: 0, name: 1, tags: 2, status: -1, firstName: -1 };
  if (rows.length && rows[0].some((h) => /e-?mail/i.test(h))) {
    const head = rows.shift().map((h) => h.trim().toLowerCase().replace(/[\s_-]+/g, ''));
    const find = (...names) => head.findIndex((h) => names.includes(h));
    cols = {
      email: find('email', 'emailaddress', 'e-mail', 'mail'),
      name: find('name', 'fullname'),
      tags: find('tags', 'tag'),
      status: find('status'),
      firstName: find('firstname', 'fname'),
    };
  }
  let skipped = 0;
  const seen = new Map();
  for (const r of rows) {
    const email = normEmail(r[cols.email] || '');
    if (!email) {
      skipped++;
      continue;
    }
    const prev = seen.get(email);
    const entry = {
      email,
      name: (cols.name >= 0 ? r[cols.name] || '' : '').trim() || (prev ? prev.name : ''),
      firstName: cols.firstName >= 0 ? (r[cols.firstName] || '').trim() : '',
      tags: uniq([...(prev ? prev.tags : []), ...(cols.tags >= 0 ? asArray((r[cols.tags] || '').replace(/,/g, ';')) : []), ...extraTags]),
      status: cols.status >= 0 && STATUSES.includes((r[cols.status] || '').trim().toLowerCase()) ? r[cols.status].trim().toLowerCase() : '',
    };
    if (prev) skipped++;
    seen.set(email, entry);
  }
  const entries = [...seen.values()];
  const existing = new Map();
  for (let i = 0; i < entries.length; i += 90) {
    const chunk = entries.slice(i, i + 90);
    const { results } = await env.DB.prepare(`SELECT * FROM subscribers WHERE email IN (${chunk.map(() => '?').join(',')})`)
      .bind(...chunk.map((e) => e.email)).all();
    for (const r of results) existing.set(r.email.toLowerCase(), r);
  }
  const now = nowIso();
  const stmts = [];
  let added = 0;
  let updated = 0;
  for (const e of entries) {
    const old = existing.get(e.email);
    if (old) {
      updated++;
      const name = e.name || old.name;
      stmts.push(
        env.DB.prepare('UPDATE subscribers SET name = ?, first_name = ?, tags = ?, status = ?, updated_at = ? WHERE id = ?').bind(
          name, e.firstName || (e.name ? firstNameOf(e.name) : old.first_name), JSON.stringify(uniq([...parseJsonCol(old.tags, []), ...e.tags])),
          e.status || old.status, now, old.id
        )
      );
    } else {
      added++;
      const status = e.status || 'subscribed';
      stmts.push(
        env.DB.prepare(
          `INSERT INTO subscribers (email, name, first_name, tags, interests, status, source, consent, created_at, updated_at, unsubscribed_at, unsub_token)
           VALUES (?, ?, ?, ?, '[]', ?, 'import', 1, ?, ?, ?, ?)`
        ).bind(e.email, e.name, e.firstName || firstNameOf(e.name), JSON.stringify(e.tags), status, now, now, status === 'unsubscribed' ? now : null, randomHex(24))
      );
    }
  }
  for (let i = 0; i < stmts.length; i += 100) await env.DB.batch(stmts.slice(i, i + 100));
  return json({ ok: true, added, updated, skipped });
}

function csvField(v) {
  const s = String(v ?? '');
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export async function exportSubscribers(request, env) {
  await requireRole(request, env, EDITOR);
  const { results } = await env.DB.prepare('SELECT * FROM subscribers ORDER BY id').all();
  const lines = [['email', 'name', 'first_name', 'tags', 'interests', 'status', 'source', 'consent', 'created_at', 'unsubscribed_at'].join(',')];
  for (const r of results) {
    lines.push(
      [r.email, r.name, r.first_name, parseJsonCol(r.tags, []).join(';'), parseJsonCol(r.interests, []).join(';'), r.status, r.source, r.consent ? 'yes' : 'no', r.created_at, r.unsubscribed_at || '']
        .map(csvField)
        .join(',')
    );
  }
  return new Response(lines.join('\r\n') + '\r\n', {
    headers: { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': 'attachment; filename="yingrig-sangha-audience.csv"' },
  });
}

export async function listTags(request, env) {
  await requireRole(request, env, EDITOR);
  const { results } = await env.DB.prepare(
    'SELECT j.value AS tag, COUNT(*) AS count FROM subscribers, json_each(subscribers.tags) j GROUP BY j.value ORDER BY count DESC, tag'
  ).all();
  return json({ ok: true, tags: results });
}

export async function createInquiry(request, env) {
  const body = await readJson(request);
  const email = normEmail(body.email || '');
  if (!email) throw new HttpError(400, 'A valid email is needed');
  await limitPublic(request, env, email);
  const name = String(body.name || '').trim();
  const eventTitle = String(body.eventTitle || '').trim();
  const note = String(body.note || '').slice(0, 5000);
  const now = nowIso();
  const tag = eventTitle ? `Inquiry: ${eventTitle}` : 'Inquiry';
  const existing = await byEmail(env, email);
  const stmts = [
    env.DB.prepare('INSERT INTO inquiries (name, email, note, event_title, created_at) VALUES (?, ?, ?, ?, ?)').bind(name, email, note, eventTitle, now),
  ];
  if (existing) {
    const n = existing.name || name;
    stmts.push(
      env.DB.prepare('UPDATE subscribers SET name = ?, first_name = ?, tags = ?, updated_at = ? WHERE id = ?').bind(
        n, existing.first_name || firstNameOf(n), JSON.stringify(uniq([...parseJsonCol(existing.tags, []), tag])), now, existing.id
      )
    );
  } else {
    stmts.push(
      env.DB.prepare(
        `INSERT INTO subscribers (email, name, first_name, tags, interests, status, source, consent, created_at, updated_at, unsub_token)
         VALUES (?, ?, ?, ?, '[]', 'contact', 'inquiry', ?, ?, ?, ?)`
      ).bind(email, name, firstNameOf(name), JSON.stringify([tag]), body.consent ? 1 : 0, now, now, randomHex(24))
    );
  }
  await env.DB.batch(stmts);
  return json({ ok: true });
}

export async function listInquiries(request, env) {
  await requireRole(request, env, EDITOR);
  const { results } = await env.DB.prepare('SELECT * FROM inquiries ORDER BY id DESC LIMIT 1000').all();
  return json({
    ok: true,
    inquiries: results.map((r) => ({ id: r.id, name: r.name, email: r.email, note: r.note, eventTitle: r.event_title, createdAt: r.created_at })),
  });
}

export async function deleteInquiry(request, env, id) {
  await requireRole(request, env, EDITOR);
  const r = await env.DB.prepare('DELETE FROM inquiries WHERE id = ?').bind(id).run();
  if (!r.meta.changes) throw new HttpError(404, 'No such inquiry');
  return json({ ok: true });
}
