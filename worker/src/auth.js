// Sign in, sessions, accounts and roles.

import { HttpError, json, readJson, nowIso, randomHex, hashPassword, verifyPassword, normEmail } from './util.js';

const SESSION_DAYS = 30;
const ROLES = ['Admin', 'Editor'];

export function userOut(row) {
  if (!row) return null;
  return { id: row.id, email: row.email, name: row.name, role: row.role, createdAt: row.created_at };
}

async function ensureFirstAdmin(env) {
  const row = await env.DB.prepare('SELECT COUNT(*) AS n FROM users').first();
  if (row.n > 0) return;
  if (!env.ADMIN_PASSWORD) return;
  const rawList = String(env.ADMIN_EMAILS || env.ADMIN_EMAIL || '').split(',').map((s) => normEmail(s)).filter(Boolean);
  const emails = [...new Set(rawList)];
  if (!emails.length) return;
  const hash = await hashPassword(String(env.ADMIN_PASSWORD));
  const now = nowIso();
  for (const email of emails) {
    const label = email.startsWith('drthomasager@') ? 'Dr. Thomas Ager' : email.startsWith('contact@') ? 'Yingrig Contact Admin' : 'Admin';
    await env.DB.prepare('INSERT OR IGNORE INTO users (email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(email, label, 'Admin', hash, now)
      .run();
  }
}

// Reads the bearer token and answers the signed in user, or null.
export async function currentUser(request, env) {
  const h = request.headers.get('authorization') || '';
  const m = h.match(/^Bearer\s+([0-9a-f]{64})$/i);
  if (!m) return null;
  const row = await env.DB.prepare(
    'SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ? AND s.expires_at > ?'
  ).bind(m[1].toLowerCase(), nowIso()).first();
  return row || null;
}

export async function requireRole(request, env, roles) {
  const user = await currentUser(request, env);
  if (!user) throw new HttpError(401, 'Please sign in');
  if (!roles.includes(user.role)) throw new HttpError(403, 'This needs the ' + roles.join(' or ') + ' role');
  return user;
}

export const EDITOR = ['Admin', 'Editor'];
export const ADMIN = ['Admin'];

async function adminCount(env) {
  const r = await env.DB.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'Admin'").first();
  return r.n;
}

async function checkLoginLimit(request, env, email) {
  const win = new Date().toISOString().slice(0, 13);
  const ip = request.headers.get('cf-connecting-ip')
    || (request.headers.get('x-forwarded-for') || '').split(',')[0].trim()
    || 'local';
  const emailMax = parseInt(env.LOGIN_EMAIL_HOURLY_LIMIT || '10', 10) || 10;
  const ipMax = parseInt(env.LOGIN_IP_HOURLY_LIMIT || env.LOGIN_HOURLY_LIMIT || '25', 10) || 25;
  const ipRow = await env.DB.prepare('SELECT count FROM rate_limits WHERE key = ? AND win = ?').bind('login-ip:' + ip, win).first();
  if (ipRow && ipRow.count >= ipMax) throw new HttpError(429, 'Too many failed sign-in attempts from this network address, please wait an hour');
  if (email) {
    const emRow = await env.DB.prepare('SELECT count FROM rate_limits WHERE key = ? AND win = ?').bind('login-email:' + email, win).first();
    if (emRow && emRow.count >= emailMax) throw new HttpError(429, 'Too many failed sign-in attempts for this account, please wait an hour');
  }
  return { win, ip };
}

async function recordLoginFailure(env, win, ip, email) {
  const stmts = [
    env.DB.prepare('INSERT INTO rate_limits (key, win, count) VALUES (?, ?, 1) ON CONFLICT(key, win) DO UPDATE SET count = count + 1').bind('login-ip:' + ip, win),
  ];
  if (email) {
    stmts.push(env.DB.prepare('INSERT INTO rate_limits (key, win, count) VALUES (?, ?, 1) ON CONFLICT(key, win) DO UPDATE SET count = count + 1').bind('login-email:' + email, win));
  }
  await env.DB.batch(stmts);
}

export async function login(request, env) {
  await ensureFirstAdmin(env);
  const body = await readJson(request);
  const email = normEmail(body.email || '');
  const lim = await checkLoginLimit(request, env, email);
  const row = email ? await env.DB.prepare('SELECT * FROM users WHERE email = ?').bind(email).first() : null;
  if (!row || !(await verifyPassword(String(body.password || ''), row.password_hash))) {
    await recordLoginFailure(env, lim.win, lim.ip, email);
    throw new HttpError(401, 'The email or password does not match');
  }
  const token = randomHex(32);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400000);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE expires_at <= ?').bind(now.toISOString()),
    env.DB.prepare('DELETE FROM rate_limits WHERE key = ? AND win = ?').bind('login-email:' + email, lim.win),
    env.DB.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)')
      .bind(token, row.id, now.toISOString(), expires.toISOString()),
  ]);
  return json({ ok: true, token, user: userOut(row) });
}

export async function logout(request, env) {
  const h = request.headers.get('authorization') || '';
  const m = h.match(/^Bearer\s+([0-9a-f]{64})$/i);
  if (m) await env.DB.prepare('DELETE FROM sessions WHERE token = ?').bind(m[1].toLowerCase()).run();
  return json({ ok: true });
}

export async function me(request, env) {
  const user = await currentUser(request, env);
  if (!user) throw new HttpError(401, 'Please sign in');
  return json({ ok: true, user: userOut(user) });
}

export async function changePassword(request, env) {
  const user = await requireRole(request, env, EDITOR);
  const body = await readJson(request);
  if (!(await verifyPassword(String(body.current || ''), user.password_hash))) {
    throw new HttpError(400, 'The current password does not match');
  }
  const next = String(body.next || '');
  if (next.length < 8) throw new HttpError(400, 'The new password needs at least 8 characters');
  await env.DB.prepare('UPDATE users SET password_hash = ? WHERE id = ?').bind(await hashPassword(next), user.id).run();
  return json({ ok: true });
}

export async function listUsers(request, env) {
  await requireRole(request, env, ADMIN);
  const { results } = await env.DB.prepare('SELECT * FROM users ORDER BY id').all();
  return json({ ok: true, users: results.map(userOut) });
}

export async function createUser(request, env) {
  await requireRole(request, env, ADMIN);
  const body = await readJson(request);
  const email = normEmail(body.email || '');
  if (!email) throw new HttpError(400, 'A valid email is needed');
  const role = body.role || 'Editor';
  if (!ROLES.includes(role)) throw new HttpError(400, 'The role is Admin or Editor');
  const password = String(body.password || '');
  if (password.length < 8) throw new HttpError(400, 'The password needs at least 8 characters');
  const exists = await env.DB.prepare('SELECT id FROM users WHERE email = ?').bind(email).first();
  if (exists) throw new HttpError(409, 'An account with this email already exists');
  const row = await env.DB.prepare(
    'INSERT INTO users (email, name, role, password_hash, created_at) VALUES (?, ?, ?, ?, ?) RETURNING *'
  ).bind(email, String(body.name || ''), role, await hashPassword(password), nowIso()).first();
  return json({ ok: true, user: userOut(row) });
}

export async function updateUser(request, env, id) {
  await requireRole(request, env, ADMIN);
  const row = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
  if (!row) throw new HttpError(404, 'No such account');
  const body = await readJson(request);
  const name = body.name !== undefined ? String(body.name) : row.name;
  let role = row.role;
  if (body.role !== undefined) {
    if (!ROLES.includes(body.role)) throw new HttpError(400, 'The role is Admin or Editor');
    if (row.role === 'Admin' && body.role !== 'Admin' && (await adminCount(env)) <= 1) {
      throw new HttpError(400, 'The last Admin keeps the Admin role');
    }
    role = body.role;
  }
  let hash = row.password_hash;
  if (body.password !== undefined) {
    if (String(body.password).length < 8) throw new HttpError(400, 'The password needs at least 8 characters');
    hash = await hashPassword(String(body.password));
  }
  const out = await env.DB.prepare('UPDATE users SET name = ?, role = ?, password_hash = ? WHERE id = ? RETURNING *')
    .bind(name, role, hash, id).first();
  return json({ ok: true, user: userOut(out) });
}

export async function deleteUser(request, env, id) {
  await requireRole(request, env, ADMIN);
  const row = await env.DB.prepare('SELECT * FROM users WHERE id = ?').bind(id).first();
  if (!row) throw new HttpError(404, 'No such account');
  if (row.role === 'Admin' && (await adminCount(env)) <= 1) {
    throw new HttpError(400, 'The last Admin cannot be removed');
  }
  await env.DB.batch([
    env.DB.prepare('DELETE FROM sessions WHERE user_id = ?').bind(id),
    env.DB.prepare('DELETE FROM users WHERE id = ?').bind(id),
  ]);
  return json({ ok: true });
}
