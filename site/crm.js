// Yingrig Sangha CRM, the Audience, Campaigns, Mail settings and Users screens of the editor.
// It talks to the server described in API.md through window.__CMS__.api, which index.html provides.

const C = () => window.__CMS__;
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const toast = (m, t) => window.showToast(m, t);
const input = 'w-full text-sm px-3 py-2 min-h-[42px] border border-hairline rounded-theme bg-white';
const label = 'block text-xs text-slate mb-1';
const card = 'bg-white border border-hairline rounded-theme p-4';
const STATUS_COLOURS = { subscribed: 'bg-green-50 text-green-900', pending: 'bg-amber-50 text-amber-900', unsubscribed: 'bg-stone-100 text-stone-600', cleaned: 'bg-red-50 text-red-800', contact: 'bg-sky-50 text-sky-900' };

const ui = {
  audience: { q: '', tag: '', status: '', page: 1, size: 50, selected: null, view: 'contacts' },
  campaigns: { editing: null, reportFor: null }
};

function serverNeeded(main, what) {
  main.innerHTML = `
    <h1 class="font-heading text-3xl text-ink mb-3">${esc(what)}</h1>
    <div class="${card} text-sm text-ink space-y-2">
      <p>${esc(what)} runs on the Yingrig Sangha server, which sends the mail, keeps the audience private and records opens and clicks.</p>
      <p class="text-slate">This copy of the site is running without its server, so edits are kept in this browser and published from the <strong>Mail &amp; Publishing</strong> screen. Once the server is deployed, this screen fills with the full mailing tools.</p>
    </div>`;
}

function statusPill(s) { return `<span class="text-[10px] uppercase px-2 py-0.5 rounded-theme ${STATUS_COLOURS[s] || 'bg-stone-100'}">${esc(s)}</span>`; }

// ==================== AUDIENCE ====================
async function renderAudience(main) {
  if (!C().serverMode) return serverNeeded(main, 'Audience');
  const a = ui.audience;
  main.innerHTML = `<p class="text-sm text-slate">Loading the audience...</p>`;
  let list, tags, inquiries;
  try {
    const qs = new URLSearchParams({ q: a.q, tag: a.tag, status: a.status, page: a.page, size: a.size });
    [list, tags, inquiries] = await Promise.all([C().api('/api/subscribers?' + qs), C().api('/api/tags'), C().api('/api/inquiries')]);
  } catch (e) { main.innerHTML = `<p class="text-sm text-red-800">The server did not answer: ${esc(e.message)}</p>`; return; }
  const pages = Math.max(1, Math.ceil(list.total / a.size));
  main.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-4 mb-5">
      <div><h1 class="font-heading text-3xl text-ink">Audience (${list.total})</h1>
        <p class="text-xs text-slate">Contacts, tags, signup status and event inquiries, kept on the server.</p></div>
      <div class="flex flex-wrap gap-2">
        <button type="button" data-act="view-contacts" class="btn-gui ${a.view === 'contacts' ? 'btn-primary' : 'btn-secondary'}">Contacts</button>
        <button type="button" data-act="view-inquiries" class="btn-gui ${a.view === 'inquiries' ? 'btn-primary' : 'btn-secondary'}">Inquiries (${inquiries.inquiries.length})</button>
        <button type="button" data-act="view-import" class="btn-gui ${a.view === 'import' ? 'btn-primary' : 'btn-secondary'}">Import</button>
        <button type="button" data-act="export" class="btn-gui btn-secondary">Export CSV</button>
      </div>
    </div>
    <div id="aud-body"></div>`;
  const body = main.querySelector('#aud-body');
  main.querySelector('[data-act=view-contacts]').onclick = () => { a.view = 'contacts'; renderAudience(main); };
  main.querySelector('[data-act=view-inquiries]').onclick = () => { a.view = 'inquiries'; renderAudience(main); };
  main.querySelector('[data-act=view-import]').onclick = () => { a.view = 'import'; renderAudience(main); };
  main.querySelector('[data-act=export]').onclick = exportAudience;

  if (a.view === 'inquiries') {
    body.innerHTML = inquiries.inquiries.length ? `<div class="space-y-3">${inquiries.inquiries.map(q => `
      <div class="${card}"><div class="flex flex-wrap justify-between gap-2">
        <div><p class="font-medium text-sm text-ink">${esc(q.name)} <span class="text-slate font-normal">&lt;${esc(q.email)}&gt;</span></p>
        <p class="text-xs text-maroon">${esc(q.eventTitle)} · ${esc((q.createdAt || '').slice(0, 16).replace('T', ' '))}</p></div>
        <button type="button" data-del-inq="${esc(q.id)}" class="btn-gui btn-danger btn-sm">Delete</button></div>
        ${q.note ? `<p class="text-sm text-ink mt-2 whitespace-pre-wrap">${esc(q.note)}</p>` : ''}</div>`).join('')}</div>`
      : `<p class="text-sm text-slate">No event inquiries yet.</p>`;
    body.querySelectorAll('[data-del-inq]').forEach(b => b.onclick = async () => {
      try { await C().api('/api/inquiries/' + b.dataset.delInq, { method: 'DELETE' }); toast('Inquiry deleted.'); renderAudience(main); } catch (e) { toast(e.message, 'error'); }
    });
    return;
  }

  if (a.view === 'import') {
    body.innerHTML = `
      <form id="imp-form" class="${card} space-y-3">
        <p class="text-sm text-ink">Paste a CSV with the columns <strong>email, name, tags</strong> (tags separated by semicolons), or choose a file. Known addresses are updated, new ones are added as subscribed.</p>
        <input id="imp-file" type="file" accept=".csv,text/csv" class="text-sm" />
        <textarea id="imp-csv" rows="10" class="${input} font-mono" placeholder="email,name,tags&#10;lotus@example.org,Lotus Light,Retreat 2027;Finland"></textarea>
        <div><label class="${label}">Tags added to every imported contact (separated by commas)</label><input id="imp-tags" class="${input}" placeholder="Imported December 2026" /></div>
        <button type="submit" class="btn-gui btn-primary">Import contacts</button>
        <p id="imp-out" class="text-xs text-slate"></p>
      </form>`;
    body.querySelector('#imp-file').onchange = async (e) => { const f = e.target.files[0]; if (f) body.querySelector('#imp-csv').value = await f.text(); };
    body.querySelector('#imp-form').onsubmit = async (e) => {
      e.preventDefault();
      const tagsAdd = body.querySelector('#imp-tags').value.split(',').map(s => s.trim()).filter(Boolean);
      try {
        const r = await C().api('/api/subscribers/import', { method: 'POST', body: { csv: body.querySelector('#imp-csv').value, tags: tagsAdd } });
        body.querySelector('#imp-out').textContent = `Added ${r.added}, updated ${r.updated}, skipped ${r.skipped}.`;
        toast('Import carried out.');
      } catch (err) { toast(err.message, 'error'); }
    };
    return;
  }

  body.innerHTML = `
    <div class="grid lg:grid-cols-3 gap-3 mb-4">
      <form id="add-contact" class="${card} lg:col-span-2 grid sm:grid-cols-4 gap-2 items-end self-start">
        <div><label class="${label}">Name</label><input id="ac-name" class="${input}" /></div>
        <div><label class="${label}">Email</label><input id="ac-email" type="email" required class="${input}" /></div>
        <div><label class="${label}">Tags (commas)</label><input id="ac-tags" class="${input}" /></div>
        <button type="submit" class="btn-gui btn-primary">Add contact</button>
      </form>
      <div class="${card}">
        <p class="text-xs text-slate mb-2">Tags</p>
        <div class="flex flex-wrap gap-1.5">${tags.tags.length ? tags.tags.map(t => `<button type="button" data-tag="${esc(t.tag)}" class="text-[11px] px-2 py-1 rounded-theme border ${a.tag === t.tag ? 'bg-maroon text-white border-maroon' : 'border-hairline bg-[#faf8f4] text-ink'}">${esc(t.tag)} · ${t.count}</button>`).join('') : '<span class="text-xs text-slate">No tags yet</span>'}</div>
      </div>
    </div>
    <div class="flex flex-wrap gap-2 mb-3">
      <input id="aud-q" type="search" value="${esc(a.q)}" placeholder="Search by name or email" class="${input} sm:w-72" />
      <select id="aud-status" class="${input} sm:w-48">
        ${['', 'subscribed', 'pending', 'unsubscribed', 'cleaned', 'contact'].map(s => `<option value="${s}" ${a.status === s ? 'selected' : ''}>${s || 'Every status'}</option>`).join('')}
      </select>
      ${a.tag ? `<button type="button" data-act="clear-tag" class="btn-gui btn-secondary">Tag: ${esc(a.tag)} ✕</button>` : ''}
    </div>
    <div class="bg-white border border-hairline rounded-theme overflow-x-auto">
      <table class="w-full text-left border-collapse text-xs">
        <thead><tr class="border-b border-hairline bg-[#faf8f4] text-slate uppercase"><th class="p-3">Contact</th><th class="p-3">Status</th><th class="p-3">Tags</th><th class="p-3">Source</th><th class="p-3">Added</th><th class="p-3 text-right">Actions</th></tr></thead>
        <tbody class="divide-y divide-hairline">
          ${list.subscribers.map(s => `
            <tr>
              <td class="p-3"><p class="font-medium text-ink">${esc(s.name || '(no name)')}</p><p class="text-slate">${esc(s.email)}</p></td>
              <td class="p-3">${statusPill(s.status)}</td>
              <td class="p-3 text-slate">${(s.tags || []).map(t => `<span class="inline-block mr-1 mb-1 px-1.5 py-0.5 bg-linen rounded-theme">${esc(t)}</span>`).join('')}</td>
              <td class="p-3 text-slate">${esc(s.source || '')}</td>
              <td class="p-3 text-slate">${esc((s.createdAt || '').slice(0, 10))}</td>
              <td class="p-3 text-right whitespace-nowrap"><button type="button" data-edit="${esc(s.id)}" class="btn-gui btn-secondary btn-sm">Edit</button> <button type="button" data-del="${esc(s.id)}" class="btn-gui btn-danger btn-sm">Delete</button></td>
            </tr>
            <tr id="edit-${esc(s.id)}" class="hidden bg-[#faf8f4]"><td colspan="6" class="p-3">
              <form data-save="${esc(s.id)}" class="grid sm:grid-cols-4 gap-2 items-end">
                <div><label class="${label}">Name</label><input name="name" value="${esc(s.name)}" class="${input}" /></div>
                <div><label class="${label}">Tags (commas)</label><input name="tags" value="${esc((s.tags || []).join(', '))}" class="${input}" /></div>
                <div><label class="${label}">Status</label><select name="status" class="${input}">${['subscribed', 'pending', 'unsubscribed', 'cleaned', 'contact'].map(x => `<option ${x === s.status ? 'selected' : ''}>${x}</option>`).join('')}</select></div>
                <button type="submit" class="btn-gui btn-primary">Save contact</button>
              </form></td></tr>`).join('')}
        </tbody>
      </table>
    </div>
    <div class="flex items-center justify-between mt-3 text-xs text-slate">
      <span>Page ${a.page} of ${pages}</span>
      <span class="flex gap-2"><button type="button" data-act="prev" class="btn-gui btn-secondary btn-sm" ${a.page <= 1 ? 'disabled' : ''}>Previous</button><button type="button" data-act="next" class="btn-gui btn-secondary btn-sm" ${a.page >= pages ? 'disabled' : ''}>Next</button></span>
    </div>`;
  let typing;
  body.querySelector('#aud-q').oninput = (e) => { clearTimeout(typing); typing = setTimeout(() => { a.q = e.target.value; a.page = 1; renderAudience(main); }, 350); };
  body.querySelector('#aud-status').onchange = (e) => { a.status = e.target.value; a.page = 1; renderAudience(main); };
  body.querySelectorAll('[data-tag]').forEach(b => b.onclick = () => { a.tag = a.tag === b.dataset.tag ? '' : b.dataset.tag; a.page = 1; renderAudience(main); });
  const clear = body.querySelector('[data-act=clear-tag]'); if (clear) clear.onclick = () => { a.tag = ''; renderAudience(main); };
  body.querySelector('[data-act=prev]').onclick = () => { a.page--; renderAudience(main); };
  body.querySelector('[data-act=next]').onclick = () => { a.page++; renderAudience(main); };
  body.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => body.querySelector('#edit-' + CSS.escape(b.dataset.edit)).classList.toggle('hidden'));
  body.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => {
    if (!confirm('Delete this contact from the audience?')) return;
    try { await C().api('/api/subscribers/' + b.dataset.del, { method: 'DELETE' }); toast('Contact deleted.'); renderAudience(main); } catch (e) { toast(e.message, 'error'); }
  });
  body.querySelectorAll('[data-save]').forEach(f => f.onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(f);
    try {
      await C().api('/api/subscribers/' + f.dataset.save, { method: 'PATCH', body: { name: fd.get('name'), tags: String(fd.get('tags')).split(',').map(s => s.trim()).filter(Boolean), status: fd.get('status') } });
      toast('Contact saved.'); renderAudience(main);
    } catch (err) { toast(err.message, 'error'); }
  });
  body.querySelector('#add-contact').onsubmit = async (e) => {
    e.preventDefault();
    try {
      await C().api('/api/subscribers', { method: 'POST', body: { name: body.querySelector('#ac-name').value, email: body.querySelector('#ac-email').value, tags: body.querySelector('#ac-tags').value.split(',').map(s => s.trim()).filter(Boolean), status: 'subscribed' } });
      toast('Contact added.'); renderAudience(main);
    } catch (err) { toast(err.message, 'error'); }
  };
}

async function exportAudience() {
  try {
    const csv = await C().api('/api/subscribers/export');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `yingrig-audience-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    toast('Audience exported.');
  } catch (e) { toast(e.message, 'error'); }
}

// ==================== CAMPAIGNS ====================
const STARTER_HTML = `<div style="max-width:600px;margin:0 auto;font-family:Georgia,serif;color:#1e1b18;background:#f6f3ec;padding:32px">
  <p style="font-size:13px;letter-spacing:2px;text-transform:uppercase;color:#87652c;margin:0 0 8px">Yingrig Sangha</p>
  <h1 style="font-size:28px;color:#6b1e1c;margin:0 0 16px">Dear *|FNAME|*,</h1>
  <p style="font-size:17px;line-height:1.6">Write the letter here.</p>
  <p style="margin:28px 0"><a href="https://example.org" style="background:#6b1e1c;color:#f6f3ec;padding:12px 22px;text-decoration:none;border-radius:3px">Read more</a></p>
  <p style="font-size:12px;color:#6b6259">You receive this as part of *|LIST:NAME|*. <a href="*|UNSUB|*" style="color:#6b6259">Unsubscribe</a></p>
</div>`;

const BLOCKS = {
  Heading: `<h2 style="font-size:24px;color:#6b1e1c;margin:24px 0 12px">A new heading</h2>`,
  Paragraph: `<p style="font-size:17px;line-height:1.6">A new paragraph.</p>`,
  Image: `<p><img src="https://commons.wikimedia.org/wiki/Special:FilePath/Gesar_Gruschke.jpg" alt="" style="max-width:100%;border-radius:3px" /></p>`,
  Button: `<p style="margin:24px 0"><a href="https://example.org" style="background:#6b1e1c;color:#f6f3ec;padding:12px 22px;text-decoration:none;border-radius:3px">Button text</a></p>`,
  Divider: `<hr style="border:none;border-top:1px solid #d8cfbf;margin:28px 0" />`,
  Event: `<div style="border:1px solid #d8cfbf;padding:16px;margin:20px 0;background:#ede7da"><p style="margin:0;font-size:12px;color:#87652c;text-transform:uppercase">Retreat</p><p style="margin:4px 0;font-size:20px;color:#6b1e1c">Golden Mountain Retreat</p><p style="margin:0">Dates, place and how to join.</p></div>`
};

async function renderCampaigns(main) {
  if (!C().serverMode) return serverNeeded(main, 'Campaigns');
  if (ui.campaigns.editing) return renderCampaignEditor(main, ui.campaigns.editing);
  if (ui.campaigns.reportFor) return renderReport(main, ui.campaigns.reportFor);
  main.innerHTML = `<p class="text-sm text-slate">Loading campaigns...</p>`;
  let list;
  try { list = await C().api('/api/campaigns'); } catch (e) { main.innerHTML = `<p class="text-sm text-red-800">${esc(e.message)}</p>`; return; }
  const camps = list.campaigns || [];
  main.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-4 mb-5">
      <div><h1 class="font-heading text-3xl text-ink">Campaigns</h1><p class="text-xs text-slate">Letters to the audience, sent now or at a set time, with opens and clicks counted.</p></div>
      <button type="button" data-act="new" class="btn-gui btn-primary">Create campaign</button>
    </div>
    ${camps.length ? `<div class="space-y-3">${camps.map(c => `
      <div class="${card} flex flex-wrap items-center justify-between gap-3">
        <div class="min-w-0"><p class="font-medium text-sm text-ink">${esc(c.name || c.subject || 'Untitled campaign')} ${statusPillCampaign(c.status)}</p>
          <p class="text-xs text-slate truncate">${esc(c.subject || 'No subject yet')} · ${c.status === 'sent' ? 'Sent ' + esc((c.sentAt || '').slice(0, 16).replace('T', ' ')) : c.status === 'scheduled' ? 'Scheduled ' + esc((c.scheduledAt || '').slice(0, 16).replace('T', ' ')) : 'Edited ' + esc((c.updatedAt || '').slice(0, 10))}${c.stats ? ` · ${c.stats.sent || 0} sent · ${c.stats.uniqueOpens || 0} opened · ${c.stats.uniqueClicks || 0} clicked` : ''}</p></div>
        <div class="flex flex-wrap gap-2">
          ${c.status === 'sent' || c.status === 'sending' ? `<button type="button" data-report="${esc(c.id)}" class="btn-gui btn-secondary btn-sm">Report</button>` : `<button type="button" data-edit="${esc(c.id)}" class="btn-gui btn-primary btn-sm">Edit</button>`}
          <button type="button" data-dup="${esc(c.id)}" class="btn-gui btn-secondary btn-sm">Duplicate</button>
          ${c.status !== 'sending' ? `<button type="button" data-del="${esc(c.id)}" class="btn-gui btn-danger btn-sm">Delete</button>` : ''}
        </div>
      </div>`).join('')}</div>` : `<div class="${card} text-sm text-slate">No campaigns yet. Create the first letter to the Sangha.</div>`}`;
  main.querySelector('[data-act=new]').onclick = async () => {
    try {
      const s = (await C().api('/api/settings').catch(() => ({ settings: {} }))).settings || {};
      const r = await C().api('/api/campaigns', { method: 'POST', body: { name: 'New letter ' + new Date().toISOString().slice(0, 10), subject: '', previewText: '', fromName: s.fromName || 'Yingrig Sangha', replyTo: s.replyTo || '', html: STARTER_HTML, segment: { tags: [], match: 'any', status: 'subscribed' } } });
      ui.campaigns.editing = r.campaign.id; renderCampaigns(main);
    } catch (e) { toast(e.message, 'error'); }
  };
  main.querySelectorAll('[data-edit]').forEach(b => b.onclick = () => { ui.campaigns.editing = b.dataset.edit; renderCampaigns(main); });
  main.querySelectorAll('[data-report]').forEach(b => b.onclick = () => { ui.campaigns.reportFor = b.dataset.report; renderCampaigns(main); });
  main.querySelectorAll('[data-dup]').forEach(b => b.onclick = async () => { try { await C().api(`/api/campaigns/${b.dataset.dup}/duplicate`, { method: 'POST' }); toast('Campaign duplicated.'); renderCampaigns(main); } catch (e) { toast(e.message, 'error'); } });
  main.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (!confirm('Delete this campaign?')) return; try { await C().api('/api/campaigns/' + b.dataset.del, { method: 'DELETE' }); toast('Campaign deleted.'); renderCampaigns(main); } catch (e) { toast(e.message, 'error'); } });
}

function statusPillCampaign(s) {
  const c = { draft: 'bg-stone-100 text-stone-700', scheduled: 'bg-amber-50 text-amber-900', sending: 'bg-sky-50 text-sky-900', sent: 'bg-green-50 text-green-900' }[s] || 'bg-stone-100';
  return `<span class="ml-1 text-[10px] uppercase px-2 py-0.5 rounded-theme ${c}">${esc(s)}</span>`;
}

async function renderCampaignEditor(main, id) {
  main.innerHTML = `<p class="text-sm text-slate">Opening the campaign...</p>`;
  let camp, tags;
  try { [camp, tags] = await Promise.all([C().api('/api/campaigns/' + id), C().api('/api/tags')]); camp = camp.campaign; } catch (e) { ui.campaigns.editing = null; main.innerHTML = `<p class="text-sm text-red-800">${esc(e.message)}</p>`; return; }
  const seg = camp.segment || { tags: [], match: 'any', status: 'subscribed' };
  main.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
      <button type="button" data-act="back" class="btn-gui btn-secondary">← All campaigns</button>
      <div class="flex flex-wrap gap-2">
        <button type="button" data-act="save" class="btn-gui btn-secondary">Save draft</button>
        <button type="button" data-act="send" class="btn-gui btn-primary">Send now</button>
      </div>
    </div>
    <div class="grid xl:grid-cols-2 gap-4">
      <div class="space-y-3">
        <div class="${card} grid sm:grid-cols-2 gap-3">
          <div class="sm:col-span-2"><label class="${label}">Campaign name (only the editors see it)</label><input id="cp-name" value="${esc(camp.name)}" class="${input}" /></div>
          <div class="sm:col-span-2"><label class="${label}">Subject line</label><input id="cp-subject" value="${esc(camp.subject)}" class="${input}" placeholder="Golden Mountain Retreat, the dates are set" /></div>
          <div class="sm:col-span-2"><label class="${label}">Preview text (shown after the subject in the inbox)</label><input id="cp-preview" value="${esc(camp.previewText)}" class="${input}" /></div>
          <div><label class="${label}">From name</label><input id="cp-from" value="${esc(camp.fromName)}" class="${input}" /></div>
          <div><label class="${label}">Reply-to address</label><input id="cp-reply" type="email" value="${esc(camp.replyTo)}" class="${input}" /></div>
        </div>
        <div class="${card}">
          <p class="text-xs text-slate mb-2">Recipients, subscribed contacts with ${seg.tags.length ? '' : 'any tags (the whole list)'}</p>
          <div class="flex flex-wrap gap-1.5 mb-2">${tags.tags.map(t => `<label class="text-[11px] px-2 py-1 rounded-theme border border-hairline bg-[#faf8f4] cursor-pointer"><input type="checkbox" class="cp-tag mr-1" value="${esc(t.tag)}" ${seg.tags.includes(t.tag) ? 'checked' : ''}/>${esc(t.tag)} · ${t.count}</label>`).join('') || '<span class="text-xs text-slate">No tags yet, the campaign goes to every subscribed contact.</span>'}</div>
          <div class="flex flex-wrap items-center gap-3 text-xs"><label><input type="radio" name="cp-match" value="any" ${seg.match !== 'all' ? 'checked' : ''}/> any chosen tag</label><label><input type="radio" name="cp-match" value="all" ${seg.match === 'all' ? 'checked' : ''}/> every chosen tag</label><span id="cp-count" class="text-maroon"></span></div>
        </div>
        <div class="${card}">
          <div class="flex flex-wrap items-center justify-between gap-2 mb-2"><p class="text-xs text-slate">Letter content (HTML). Merge tags *|FNAME|* *|NAME|* *|EMAIL|* *|UNSUB|* *|LIST:NAME|* *|CURRENT_YEAR|*</p></div>
          <div class="flex flex-wrap gap-1.5 mb-2">${Object.keys(BLOCKS).map(k => `<button type="button" data-block="${k}" class="btn-gui btn-secondary btn-sm">+ ${k}</button>`).join('')}</div>
          <textarea id="cp-html" rows="18" class="${input} font-mono text-xs">${esc(camp.html)}</textarea>
        </div>
        <div class="${card} grid sm:grid-cols-3 gap-2 items-end">
          <div class="sm:col-span-2"><label class="${label}">Send a test to</label><input id="cp-test" type="email" class="${input}" value="${esc(C().user?.email || '')}" /></div>
          <button type="button" data-act="test" class="btn-gui btn-secondary">Send test</button>
          <div class="sm:col-span-2"><label class="${label}">Schedule for</label><input id="cp-when" type="datetime-local" class="${input}" value="${camp.scheduledAt ? esc(toLocalInput(camp.scheduledAt)) : ''}" /></div>
          ${camp.status === 'scheduled' ? `<button type="button" data-act="unschedule" class="btn-gui btn-secondary">Cancel schedule</button>` : `<button type="button" data-act="schedule" class="btn-gui btn-secondary">Schedule</button>`}
        </div>
      </div>
      <div class="${card} xl:sticky xl:top-4 self-start">
        <div class="flex items-center justify-between mb-2"><p class="text-xs text-slate">Preview</p>
          <span class="flex gap-1"><button type="button" data-w="600" class="btn-gui btn-secondary btn-sm">Desktop</button><button type="button" data-w="360" class="btn-gui btn-secondary btn-sm">Mobile</button></span></div>
        <p class="text-sm text-ink"><strong id="pv-subject"></strong> <span id="pv-preview" class="text-slate"></span></p>
        <div class="mt-2 border border-hairline bg-stone-50 flex justify-center"><iframe id="cp-frame" title="Letter preview" class="bg-white" style="width:600px;max-width:100%;height:640px;border:0"></iframe></div>
      </div>
    </div>`;
  const $ = (s) => main.querySelector(s);
  const gather = () => ({
    name: $('#cp-name').value, subject: $('#cp-subject').value, previewText: $('#cp-preview').value, fromName: $('#cp-from').value, replyTo: $('#cp-reply').value, html: $('#cp-html').value,
    segment: { tags: [...main.querySelectorAll('.cp-tag:checked')].map(x => x.value), match: (main.querySelector('input[name=cp-match]:checked') || {}).value || 'any', status: 'subscribed' }
  });
  const preview = () => {
    const d = gather();
    const fill = (s) => s.replace(/\*\|FNAME\|\*/g, 'Lotus').replace(/\*\|NAME\|\*/g, 'Lotus Light').replace(/\*\|EMAIL\|\*/g, 'lotus@example.org').replace(/\*\|LIST:NAME\|\*/g, 'the Yingrig Sangha list').replace(/\*\|CURRENT_YEAR\|\*/g, String(new Date().getFullYear())).replace(/\*\|UNSUB\|\*/g, '#');
    $('#pv-subject').textContent = fill(d.subject || '(no subject yet)');
    $('#pv-preview').textContent = d.previewText ? '· ' + fill(d.previewText) : '';
    $('#cp-frame').srcdoc = fill(d.html);
  };
  const save = async (quiet) => { await C().api('/api/campaigns/' + id, { method: 'PATCH', body: gather() }); if (!quiet) toast('Draft saved.'); };
  const count = async () => { try { await save(true); const r = await C().api(`/api/campaigns/${id}/recipients`); $('#cp-count').textContent = `${r.count} recipients`; } catch (e) { $('#cp-count').textContent = ''; } };
  ['#cp-subject', '#cp-preview', '#cp-html'].forEach(s => $(s).addEventListener('input', preview));
  main.querySelectorAll('.cp-tag, input[name=cp-match]').forEach(x => x.onchange = count);
  main.querySelectorAll('[data-block]').forEach(b => b.onclick = () => {
    const ta = $('#cp-html'); const html = BLOCKS[b.dataset.block];
    const at = ta.value.lastIndexOf('<p style="font-size:12px;color:#6b6259">');
    ta.value = at > 0 ? ta.value.slice(0, at) + html + '\n  ' + ta.value.slice(at) : ta.value + '\n' + html;
    preview();
  });
  main.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { $('#cp-frame').style.width = b.dataset.w + 'px'; });
  $('[data-act=back]').onclick = async () => { try { await save(true); } catch (e) {} ui.campaigns.editing = null; renderCampaigns(main); };
  $('[data-act=save]').onclick = () => save().catch(e => toast(e.message, 'error'));
  $('[data-act=test]').onclick = async () => { try { await save(true); await C().api(`/api/campaigns/${id}/test`, { method: 'POST', body: { to: $('#cp-test').value } }); toast('Test sent to ' + $('#cp-test').value); } catch (e) { toast(e.message, 'error'); } };
  const sch = $('[data-act=schedule]'); if (sch) sch.onclick = async () => {
    const v = $('#cp-when').value; if (!v) return toast('Choose a date and time first.', 'error');
    try { await save(true); await C().api(`/api/campaigns/${id}/schedule`, { method: 'POST', body: { at: new Date(v).toISOString() } }); toast('Campaign scheduled.'); renderCampaignEditor(main, id); } catch (e) { toast(e.message, 'error'); }
  };
  const uns = $('[data-act=unschedule]'); if (uns) uns.onclick = async () => { try { await C().api(`/api/campaigns/${id}/unschedule`, { method: 'POST' }); toast('Schedule cancelled.'); renderCampaignEditor(main, id); } catch (e) { toast(e.message, 'error'); } };
  $('[data-act=send]').onclick = async () => {
    try {
      const d = gather(); if (!d.subject.trim()) return toast('Write a subject line first.', 'error');
      await save(true);
      const r = await C().api(`/api/campaigns/${id}/recipients`);
      if (!confirm(`Send "${d.subject}" to ${r.count} recipients now?`)) return;
      const s = await C().api(`/api/campaigns/${id}/send`, { method: 'POST' });
      toast(`Sending to ${s.queued} recipients.`);
      ui.campaigns.editing = null; ui.campaigns.reportFor = id; renderCampaigns(main);
    } catch (e) { toast(e.message, 'error'); }
  };
  preview(); count();
}

function toLocalInput(iso) { const d = new Date(iso); const p = (n) => String(n).padStart(2, '0'); return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`; }

async function renderReport(main, id) {
  main.innerHTML = `<p class="text-sm text-slate">Reading the report...</p>`;
  let camp, rep;
  try { [camp, rep] = await Promise.all([C().api('/api/campaigns/' + id), C().api(`/api/campaigns/${id}/report`)]); camp = camp.campaign; } catch (e) { ui.campaigns.reportFor = null; main.innerHTML = `<p class="text-sm text-red-800">${esc(e.message)}</p>`; return; }
  const pct = (n) => rep.sent ? Math.round((n / rep.sent) * 1000) / 10 + '%' : '0%';
  const tile = (t, v, sub) => `<div class="${card}"><p class="text-xs text-slate">${t}</p><p class="font-heading text-3xl text-ink">${v}</p><p class="text-xs text-maroon">${sub || ''}</p></div>`;
  main.innerHTML = `
    <div class="flex flex-wrap items-center justify-between gap-3 mb-4">
      <button type="button" data-act="back" class="btn-gui btn-secondary">← All campaigns</button>
      <button type="button" data-act="refresh" class="btn-gui btn-secondary">Refresh</button>
    </div>
    <h1 class="font-heading text-3xl text-ink">${esc(camp.subject || camp.name)}</h1>
    <p class="text-xs text-slate mb-4">${statusPillCampaign(camp.status)} ${camp.sentAt ? 'Sent ' + esc(camp.sentAt.slice(0, 16).replace('T', ' ')) : ''}</p>
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-4">
      ${tile('Recipients', rep.recipients)}${tile('Delivered', rep.sent, rep.failed ? rep.failed + ' failed' : '')}
      ${tile('Opened', rep.uniqueOpens, pct(rep.uniqueOpens) + ' · ' + rep.opens + ' opens')}${tile('Clicked', rep.uniqueClicks, pct(rep.uniqueClicks) + ' · ' + rep.clicks + ' clicks')}
      ${tile('Unsubscribed', rep.unsubscribes, pct(rep.unsubscribes))}
    </div>
    <div class="${card}"><p class="text-xs text-slate mb-2">Links clicked</p>
      ${(rep.links || []).length ? `<table class="w-full text-xs"><tbody class="divide-y divide-hairline">${rep.links.map(l => `<tr><td class="py-2 break-all">${esc(l.url)}</td><td class="py-2 text-right">${l.clicks}</td></tr>`).join('')}</tbody></table>` : '<p class="text-xs text-slate">No clicks yet.</p>'}
    </div>`;
  main.querySelector('[data-act=back]').onclick = () => { ui.campaigns.reportFor = null; renderCampaigns(main); };
  main.querySelector('[data-act=refresh]').onclick = () => renderReport(main, id);
}

// ==================== MAIL SETTINGS AND PUBLISHING ====================
async function renderSettings(main) {
  if (!C().serverMode) return renderPublishing(main);
  main.innerHTML = `<p class="text-sm text-slate">Reading the settings...</p>`;
  let s;
  try { s = (await C().api('/api/settings')).settings; } catch (e) { main.innerHTML = `<p class="text-sm text-red-800">${esc(e.message)} (Mail settings are for Admins.)</p>`; return; }
  main.innerHTML = `
    <h1 class="font-heading text-3xl text-ink mb-1">Mail &amp; Publishing</h1>
    <p class="text-xs text-slate mb-4">How the letters are sent, the signup confirmation, the welcome letter and the footer every letter carries. Content edits are saved to the live server as they are made.</p>
    <form id="set-form" class="space-y-4">
      <div class="${card} grid sm:grid-cols-2 gap-3">
        <div><label class="${label}">List name</label><input name="listName" value="${esc(s.listName)}" class="${input}" /></div>
        <div><label class="${label}">From name</label><input name="fromName" value="${esc(s.fromName)}" class="${input}" /></div>
        <div><label class="${label}">From address</label><input name="fromEmail" type="email" value="${esc(s.fromEmail)}" class="${input}" /></div>
        <div><label class="${label}">Reply-to address</label><input name="replyTo" type="email" value="${esc(s.replyTo)}" class="${input}" /></div>
        <div class="sm:col-span-2"><label class="${label}">Postal address in the footer</label><input name="footerAddress" value="${esc(s.footerAddress)}" class="${input}" /></div>
      </div>
      <div class="${card} grid sm:grid-cols-2 gap-3">
        <div><label class="${label}">Sending service</label><select name="provider" class="${input}">
          ${[['log', 'Outbox only (nothing leaves the server)'], ['resend', 'Resend'], ['brevo', 'Brevo'], ['webhook', 'Webhook (for example a Make scenario)']].map(([v, t]) => `<option value="${v}" ${s.provider === v ? 'selected' : ''}>${t}</option>`).join('')}
        </select></div>
        <div><label class="${label}">Service key ${s.configured ? '(saved, enter a new one to change it)' : '(not saved yet)'}${s.mailReady === false && s.provider !== 'log' ? ' · add a from address on a domain the service has verified' : ''}</label><input name="apiKey" type="password" autocomplete="new-password" class="${input}" /></div>
        <div class="sm:col-span-2"><label class="${label}">Webhook address</label><input name="webhookUrl" type="url" value="${esc(s.webhookUrl)}" class="${input}" placeholder="https://hook.eu1.make.com/..." /></div>
      </div>
      <div class="${card} space-y-3">
        <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="doubleOptIn" ${s.doubleOptIn ? 'checked' : ''}/> New signups confirm by mail before joining (double opt-in)</label>
        <label class="flex items-center gap-2 text-sm"><input type="checkbox" name="welcomeEnabled" ${s.welcomeEnabled ? 'checked' : ''}/> Send a welcome letter when someone joins</label>
        <div><label class="${label}">Welcome subject</label><input name="welcomeSubject" value="${esc(s.welcomeSubject)}" class="${input}" /></div>
        <div><label class="${label}">Welcome letter (HTML, merge tags allowed)</label><textarea name="welcomeHtml" rows="8" class="${input} font-mono text-xs">${esc(s.welcomeHtml)}</textarea></div>
      </div>
      <button type="submit" class="btn-gui btn-primary">Save settings</button>
    </form>
    <div class="${card} mt-4"><div class="flex items-center justify-between mb-2"><p class="text-xs text-slate">Outbox, the last letters written by the outbox-only service</p><button type="button" id="ob-load" class="btn-gui btn-secondary btn-sm">Show outbox</button></div><div id="ob-list"></div></div>`;
  main.querySelector('#set-form').onsubmit = async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const body = Object.fromEntries([...fd.entries()].filter(([k]) => !['doubleOptIn', 'welcomeEnabled'].includes(k)));
    body.doubleOptIn = fd.get('doubleOptIn') === 'on'; body.welcomeEnabled = fd.get('welcomeEnabled') === 'on';
    if (!body.apiKey) delete body.apiKey;
    try { await C().api('/api/settings', { method: 'PUT', body }); toast('Settings saved.'); renderSettings(main); } catch (err) { toast(err.message, 'error'); }
  };
  main.querySelector('#ob-load').onclick = async () => {
    try {
      const r = await C().api('/api/outbox');
      main.querySelector('#ob-list').innerHTML = (r.outbox || r.mails || []).map(m => `<details class="border-t border-hairline py-2 text-xs"><summary><strong>${esc(m.subject)}</strong> to ${esc(m.to)} · ${esc((m.createdAt || '').slice(0, 16).replace('T', ' '))}</summary><iframe class="w-full mt-2 border border-hairline" style="height:360px" srcdoc="${esc(m.html)}"></iframe></details>`).join('') || '<p class="text-xs text-slate">The outbox is empty.</p>';
    } catch (err) { toast(err.message, 'error'); }
  };
}

function renderPublishing(main) {
  const repo = window.YINGRIG_REPO || {};
  const unpublished = localStorage.getItem(C().storageKey + '_unpublished') === '1';
  main.innerHTML = `
    <h1 class="font-heading text-3xl text-ink mb-1">Mail &amp; Publishing</h1>
    <p class="text-xs text-slate mb-4">This copy of the site runs without its server. Edits are kept in this browser until they are published to the website's GitHub repository, where the site rebuilds within a minute.</p>
    <div class="${card} space-y-3">
      <p class="text-sm ${unpublished ? 'text-maroon' : 'text-green-900'}">${unpublished ? 'There are edits in this browser that are not on the website yet.' : 'The website matches the edits in this browser.'}</p>
      <div><label class="${label}">GitHub access key for ${esc(repo.owner)}/${esc(repo.repo)} (kept only in this browser)</label><input id="gh-token" type="password" class="${input}" value="${esc(localStorage.getItem('yingrig_github_token') || '')}" /></div>
      <div class="flex flex-wrap gap-2"><button type="button" id="gh-publish" class="btn-gui btn-primary">Publish edits to the website</button><button type="button" id="gh-download" class="btn-gui btn-secondary">Download site.json</button></div>
      <p id="gh-out" class="text-xs text-slate"></p>
    </div>`;
  const out = main.querySelector('#gh-out');
  main.querySelector('#gh-download').onclick = () => {
    const blob = new Blob([JSON.stringify(C().publicPayload(window.__CMS_STATE__), null, 2)], { type: 'application/json' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = 'site.json'; a.click();
  };
  main.querySelector('#gh-publish').onclick = async () => {
    const token = main.querySelector('#gh-token').value.trim();
    if (!token) return toast('Enter the GitHub access key first.', 'error');
    localStorage.setItem('yingrig_github_token', token);
    const url = `https://api.github.com/repos/${repo.owner}/${repo.repo}/contents/${repo.file}`;
    const headers = { Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json' };
    try {
      out.textContent = 'Publishing...';
      let sha;
      const cur = await fetch(url + '?ref=' + repo.branch, { headers });
      if (cur.ok) sha = (await cur.json()).sha;
      const json = JSON.stringify(C().publicPayload(window.__CMS_STATE__), null, 2);
      const content = btoa(unescape(encodeURIComponent(json)));
      const res = await fetch(url, { method: 'PUT', headers, body: JSON.stringify({ message: `Website edits by ${C().user?.name || 'the editor'}`, content, sha, branch: repo.branch }) });
      if (!res.ok) throw new Error('GitHub answered ' + res.status + ' ' + (await res.text()).slice(0, 160));
      localStorage.removeItem(C().storageKey + '_unpublished');
      out.textContent = 'Published. The website shows the edits within about a minute.';
      toast('Published to the website.');
    } catch (e) { out.textContent = e.message; toast(e.message, 'error'); }
  };
}

// ==================== USERS ON THE SERVER ====================
async function renderUsers(main) {
  main.innerHTML = `<p class="text-sm text-slate">Reading the editors...</p>`;
  let r;
  try { r = await C().api('/api/users'); } catch (e) { main.innerHTML = `<h1 class="font-heading text-3xl text-ink mb-3">Users &amp; Security</h1>${passwordForm()}<p class="text-xs text-slate mt-3">Managing other editors is for Admins.</p>`; bindPassword(main); return; }
  main.innerHTML = `
    <h1 class="font-heading text-3xl text-ink mb-4">Users &amp; Security</h1>
    <form id="nu-form" class="${card} grid sm:grid-cols-5 gap-2 items-end mb-4">
      <div><label class="${label}">Name</label><input name="name" required class="${input}" /></div>
      <div><label class="${label}">Email</label><input name="email" type="email" required class="${input}" /></div>
      <div><label class="${label}">Password</label><input name="password" type="password" minlength="8" required class="${input}" /></div>
      <div><label class="${label}">Role</label><select name="role" class="${input}"><option>Editor</option><option>Admin</option></select></div>
      <button type="submit" class="btn-gui btn-primary">Add editor</button>
    </form>
    <div class="space-y-2 mb-4">${r.users.map(u => `
      <div class="${card} flex flex-wrap items-center justify-between gap-2">
        <div><p class="text-sm font-medium text-ink">${esc(u.name)} <span class="text-[10px] uppercase px-2 py-0.5 ml-1 bg-linen text-maroon rounded-theme">${esc(u.role)}</span></p><p class="text-xs text-slate">${esc(u.email)}</p></div>
        <div class="flex gap-2"><button type="button" data-role="${esc(u.id)}" data-to="${u.role === 'Admin' ? 'Editor' : 'Admin'}" class="btn-gui btn-secondary btn-sm">Make ${u.role === 'Admin' ? 'Editor' : 'Admin'}</button><button type="button" data-del="${esc(u.id)}" class="btn-gui btn-danger btn-sm">Delete</button></div>
      </div>`).join('')}</div>
    ${passwordForm()}`;
  main.querySelector('#nu-form').onsubmit = async (e) => {
    e.preventDefault(); const fd = new FormData(e.target);
    try { await C().api('/api/users', { method: 'POST', body: Object.fromEntries(fd.entries()) }); toast('Editor added.'); renderUsers(main); } catch (err) { toast(err.message, 'error'); }
  };
  main.querySelectorAll('[data-role]').forEach(b => b.onclick = async () => { try { await C().api('/api/users/' + b.dataset.role, { method: 'PATCH', body: { role: b.dataset.to } }); toast('Role changed.'); renderUsers(main); } catch (e) { toast(e.message, 'error'); } });
  main.querySelectorAll('[data-del]').forEach(b => b.onclick = async () => { if (!confirm('Delete this editor?')) return; try { await C().api('/api/users/' + b.dataset.del, { method: 'DELETE' }); toast('Editor deleted.'); renderUsers(main); } catch (e) { toast(e.message, 'error'); } });
  bindPassword(main);
}

function passwordForm() {
  return `<form id="pw-form" class="${card} grid sm:grid-cols-3 gap-2 items-end"><div><label class="${label}">Current password</label><input name="current" type="password" required class="${input}" /></div><div><label class="${label}">New password</label><input name="next" type="password" minlength="8" required class="${input}" /></div><button type="submit" class="btn-gui btn-secondary">Change my password</button></form>`;
}
function bindPassword(main) {
  const f = main.querySelector('#pw-form'); if (!f) return;
  f.onsubmit = async (e) => { e.preventDefault(); const fd = new FormData(f); try { await C().api('/api/auth/password', { method: 'POST', body: { current: fd.get('current'), next: fd.get('next') } }); toast('Password changed.'); f.reset(); } catch (err) { toast(err.message, 'error'); } };
}

// ==================== DASHBOARD SERVER CHECK ====================
async function runServerCheck(out) {
  const steps = [];
  const email = `sunrise.check.${Date.now()}@example.org`;
  try {
    const h = await C().api('/api/health'); steps.push(`PASS 1/5: Server answers (version ${h.version}, mail ${h.mail?.provider}).`);
    await C().api('/api/subscribe', { method: 'POST', body: { name: 'Sunrise Check', email, interests: ['Sangha Updates'], consent: true } }); steps.push('PASS 2/5: Signup accepted.');
    const found = await C().api('/api/subscribers?q=' + encodeURIComponent(email));
    const sub = (found.subscribers || [])[0]; if (!sub) throw new Error('The new signup is not in the audience.'); steps.push(`PASS 3/5: Contact stored with status ${sub.status}.`);
    await C().api('/api/subscribe', { method: 'POST', body: { name: 'Sunrise Check', email, interests: ['Sangha Updates'], consent: true } });
    const again = await C().api('/api/subscribers?q=' + encodeURIComponent(email)); if (again.total !== 1) throw new Error('A second signup made a duplicate.'); steps.push('PASS 4/5: A second signup updates the same contact.');
    await C().api('/api/subscribers/' + sub.id, { method: 'DELETE' }); steps.push('PASS 5/5: Check contact removed.');
    out.innerHTML = steps.map(s => `<div>${esc(s)}</div>`).join('');
    out.className = 'mt-3 font-mono text-xs p-3 rounded-theme border bg-green-50 text-green-900 border-green-200';
  } catch (e) {
    steps.push('FAIL: ' + e.message);
    out.innerHTML = steps.map(s => `<div>${esc(s)}</div>`).join('');
    out.className = 'mt-3 font-mono text-xs p-3 rounded-theme border bg-red-50 text-red-800 border-red-200';
  }
}

window.YingrigCRM = { renderAudience, renderCampaigns, renderSettings, renderUsers, runServerCheck };
