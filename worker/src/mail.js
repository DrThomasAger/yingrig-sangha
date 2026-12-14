// Mail settings and the mail providers (resend, brevo, webhook, log).

import { HttpError, json, readJson, nowIso, htmlToText, normEmail } from './util.js';
import { requireRole, ADMIN } from './auth.js';

export const PROVIDERS = ['resend', 'brevo', 'webhook', 'log'];

export const DEFAULT_SETTINGS = {
  listName: 'Yingrig Sangha',
  fromName: 'Yingrig Sangha',
  fromEmail: '',
  replyTo: '',
  provider: 'log',
  apiKey: '',
  webhookUrl: '',
  doubleOptIn: true,
  welcomeEnabled: false,
  welcomeSubject: 'Welcome to *|LIST:NAME|*',
  welcomeHtml:
    '<p>Dear *|FNAME|*,</p><p>Thank you for joining the *|LIST:NAME|* mailing list. News of teachings, retreats and gatherings will reach you here.</p><p>With warm wishes,<br>*|LIST:NAME|*</p>',
  footerAddress: '',
};

const BOOL_KEYS = ['doubleOptIn', 'welcomeEnabled'];

export async function loadSettings(env) {
  const { results } = await env.DB.prepare('SELECT key, value FROM settings').all();
  const s = { ...DEFAULT_SETTINGS };
  for (const r of results) {
    if (!(r.key in DEFAULT_SETTINGS)) continue;
    try {
      s[r.key] = JSON.parse(r.value);
    } catch {
      s[r.key] = r.value;
    }
  }
  return s;
}

function apiKeyOf(settings, env) {
  return settings.apiKey || env.MAIL_API_KEY || '';
}

export function mailConfigured(settings, env) {
  switch (settings.provider) {
    case 'log':
      return true;
    case 'webhook':
      return /^https?:\/\//.test(settings.webhookUrl || '');
    case 'resend':
    case 'brevo':
      return Boolean(apiKeyOf(settings, env) && settings.fromEmail);
    default:
      return false;
  }
}

export function publicSettings(settings, env) {
  const { apiKey, ...rest } = settings;
  return { ...rest, configured: Boolean(apiKeyOf(settings, env)), mailReady: mailConfigured(settings, env) };
}

export async function getSettings(request, env) {
  await requireRole(request, env, ADMIN);
  return json({ ok: true, settings: publicSettings(await loadSettings(env), env) });
}

export async function putSettings(request, env) {
  await requireRole(request, env, ADMIN);
  const body = await readJson(request);
  const stmts = [];
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (body[key] === undefined) continue;
    let value = body[key];
    if (BOOL_KEYS.includes(key)) value = Boolean(value);
    else value = value == null ? '' : String(value);
    if (key === 'provider' && !PROVIDERS.includes(value)) throw new HttpError(400, 'The provider is one of ' + PROVIDERS.join(', '));
    if ((key === 'fromEmail' || key === 'replyTo') && value && !normEmail(value)) throw new HttpError(400, `The ${key} is not a valid email`);
    if (key === 'webhookUrl' && value && !/^https?:\/\//.test(value)) throw new HttpError(400, 'The webhookUrl starts with http:// or https://');
    stmts.push(env.DB.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').bind(key, JSON.stringify(value)));
  }
  if (stmts.length) await env.DB.batch(stmts);
  return json({ ok: true, settings: publicSettings(await loadSettings(env), env) });
}

export async function getOutbox(request, env) {
  await requireRole(request, env, ADMIN);
  const { results } = await env.DB.prepare("SELECT * FROM outbox WHERE provider = 'log' ORDER BY id DESC LIMIT 100").all();
  const mails = results.map((r) => ({
    id: r.id,
    kind: r.kind,
    to: r.to_email,
    subject: r.subject,
    html: r.html,
    text: r.text,
    fromName: r.from_name,
    fromEmail: r.from_email,
    replyTo: r.reply_to,
    headers: JSON.parse(r.headers || '{}'),
    createdAt: r.created_at,
  }));
  return json({ ok: true, mails });
}

// Sends one mail through the configured provider. Answers { ok, error }.
// mail = { to, toName, subject, html, text, headers, kind, fromName, replyTo }
export async function sendMail(env, settings, mail) {
  const fromName = mail.fromName || settings.fromName || settings.listName;
  const fromEmail = settings.fromEmail || '';
  const replyTo = mail.replyTo || settings.replyTo || '';
  const text = mail.text || htmlToText(mail.html);
  const headers = mail.headers || {};
  const provider = settings.provider || 'log';
  const key = apiKeyOf(settings, env);
  try {
    if (provider === 'log') {
      await env.DB.prepare(
        'INSERT INTO outbox (provider, kind, to_email, subject, html, text, from_name, from_email, reply_to, headers, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)'
      ).bind('log', mail.kind || '', mail.to, mail.subject, mail.html, text, fromName, fromEmail, replyTo, JSON.stringify(headers), nowIso()).run();
      return { ok: true };
    }
    let res;
    if (provider === 'resend') {
      if (!key || !fromEmail) return { ok: false, error: 'Resend needs an API key and a from email' };
      res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          from: `${fromName} <${fromEmail}>`,
          to: [mail.to],
          subject: mail.subject,
          html: mail.html,
          text,
          ...(replyTo ? { reply_to: replyTo } : {}),
          headers,
        }),
      });
    } else if (provider === 'brevo') {
      if (!key || !fromEmail) return { ok: false, error: 'Brevo needs an API key and a from email' };
      res = await fetch('https://api.brevo.com/v3/smtp/email', {
        method: 'POST',
        headers: { 'api-key': key, 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({
          sender: { name: fromName, email: fromEmail },
          to: [{ email: mail.to, ...(mail.toName ? { name: mail.toName } : {}) }],
          subject: mail.subject,
          htmlContent: mail.html,
          textContent: text,
          ...(replyTo ? { replyTo: { email: replyTo } } : {}),
          headers,
        }),
      });
    } else if (provider === 'webhook') {
      if (!settings.webhookUrl) return { ok: false, error: 'The webhook provider needs a webhookUrl' };
      res = await fetch(settings.webhookUrl, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ to: mail.to, subject: mail.subject, html: mail.html, text, fromName, fromEmail, replyTo, headers }),
      });
    } else {
      return { ok: false, error: 'Unknown provider ' + provider };
    }
    if (!res.ok) {
      const detail = (await res.text()).slice(0, 300);
      return { ok: false, error: `${provider} answered ${res.status} ${detail}` };
    }
    return { ok: true };
  } catch (e) {
    return { ok: false, error: String(e && e.message ? e.message : e) };
  }
}
