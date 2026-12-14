// Builds the mail a subscriber receives: merge tags, footer, unsubscribe header, open pixel, tracked links.

import { escapeHtml } from './util.js';

export function unsubUrlOf(baseUrl, sub, sendId) {
  return `${baseUrl}/api/unsubscribe?t=${sub.unsub_token}${sendId ? `&s=${sendId}` : ''}`;
}

function mergeValues(sub, settings, unsubUrl) {
  const name = sub.name || '';
  const first = sub.first_name || name.split(/\s+/)[0] || '';
  const last = name.split(/\s+/).slice(1).join(' ');
  return {
    FNAME: first,
    LNAME: last,
    NAME: name,
    EMAIL: sub.email,
    UNSUB: unsubUrl,
    'LIST:NAME': settings.listName || '',
    'LIST:ADDRESS': settings.footerAddress || '',
    CURRENT_YEAR: String(new Date().getUTCFullYear()),
  };
}

function merge(text, values, escape) {
  return String(text || '').replace(/\*\|([A-Za-z_:]+)\|\*/g, (all, tag) => {
    const key = tag.toUpperCase();
    if (!(key in values)) return all;
    return escape ? escapeHtml(values[key]) : values[key];
  });
}

function footerHtml(settings) {
  const address = settings.footerAddress ? `<br>${escapeHtml(settings.footerAddress)}` : '';
  return `<div style="margin-top:32px;padding-top:16px;border-top:1px solid #e5dccb;font-size:12px;line-height:1.6;color:#8a7b68;text-align:center">You receive this as a member of the ${escapeHtml(settings.listName || '')} mailing list. <a href="*|UNSUB|*" style="color:#8a5a2b">Unsubscribe</a>${address}</div>`;
}

function insertBeforeBodyEnd(html, piece) {
  return /<\/body>/i.test(html) ? html.replace(/<\/body>/i, piece + '</body>') : html + piece;
}

function insertAfterBodyStart(html, piece) {
  return /<body[^>]*>/i.test(html) ? html.replace(/<body[^>]*>/i, (m) => m + piece) : piece + html;
}

// campaign = { subject, html, previewText }, sub = subscriber row, sendId = null for test and system mails.
export function renderMail(campaign, sub, settings, baseUrl, sendId) {
  const unsubUrl = unsubUrlOf(baseUrl, sub, sendId);
  const values = mergeValues(sub, settings, unsubUrl);
  let body = String(campaign.html || '');
  if (!/\*\|UNSUB\|\*/i.test(body)) body = insertBeforeBodyEnd(body, footerHtml(settings));
  body = merge(body, values, true);

  if (sendId) {
    body = body.replace(/(<a\b[^>]*?\bhref\s*=\s*)(["'])(.*?)\2/gi, (all, pre, q, href) => {
      const url = href.replace(/&amp;/g, '&');
      if (!/^https?:\/\//i.test(url) || url === unsubUrl || url.startsWith(`${baseUrl}/api/unsubscribe`)) return all;
      return `${pre}${q}${baseUrl}/api/t/c/${sendId}?u=${encodeURIComponent(url)}${q}`;
    });
    body = insertBeforeBodyEnd(body, `<img src="${baseUrl}/api/t/o/${sendId}.gif" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">`);
  }
  if (campaign.previewText) {
    body = insertAfterBodyStart(
      body,
      `<div style="display:none;max-height:0;overflow:hidden;opacity:0">${escapeHtml(merge(campaign.previewText, values, false))}</div>`
    );
  }
  return {
    subject: merge(campaign.subject, values, false),
    html: body,
    headers: { 'List-Unsubscribe': `<${unsubUrl}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  };
}
