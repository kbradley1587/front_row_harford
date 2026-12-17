'use strict';
/* Front Row Maryland — Discovery Desk
 * Shows the drafts the scanner found. Artwork found on the show's official page is
 * already sized to 1100 × 660 and loads automatically. Approve = publish.
 */
const logo = '/Front%20Row%20Logo%20v5.jpg';
const endpoint = '/.netlify/functions/frm-discovery';
const el = id => document.getElementById(id);
const E = (tag, cls, text) => { const x = document.createElement(tag); if (cls) x.className = cls; if (text !== undefined) x.textContent = text; return x; };
el('brand').src = logo;

let records = [], baseline = [], selected = null, filter = 'pending', publishEnabled = false, busy = false;

// ───────── helpers ─────────
function button(text, cls, fn) { const b = E('button', cls, text); b.type = 'button'; b.addEventListener('click', fn); return b; }
function link(label, url) {
  const a = E('a', '', label);
  if (FRM.isURL(url)) { a.href = url; a.target = '_blank'; a.rel = 'noopener noreferrer'; a.referrerPolicy = 'no-referrer'; }
  return a;
}
function msg(text, warn = false) { const x = el('app-message'); x.textContent = text; x.className = 'notice' + (warn ? ' warn' : ''); }
const statusLabel = c => c.status[0].toUpperCase() + c.status.slice(1);
const current = () => records.find(c => c.id === selected);

async function api(method = 'GET', body, query = '') {
  const user = window.netlifyIdentity?.currentUser();
  if (!user) throw Error('Sign in with Netlify Identity.');
  const jwt = await user.jwt();
  const r = await fetch(endpoint + query, { method, headers: { Authorization: 'Bearer ' + jwt, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}), cache: 'no-store' });
  let data; try { data = await r.json(); } catch { throw Error('Discovery function unavailable. Confirm the Netlify deploy finished.'); }
  if (!r.ok) throw Error(data.error || 'Request failed.');
  return data;
}

// ───────── loading ─────────
async function load() {
  if (busy) return;
  busy = true; el('refresh').disabled = true; el('mode').textContent = 'LOADING';
  try {
    const data = await api();
    records = (data.candidates || []).map(c => ({ ...c, performances: c.performances || [], artMode: c.prepared_art_path ? 'prepared' : 'placeholder' }));
    baseline = data.baseline || [];
    publishEnabled = !!data.publishEnabled;
    selected = records.find(c => c.id === selected)?.id || records.filter(c => c.status === 'pending').sort(bySoonest)[0]?.id || records[0]?.id || null;
    el('mode').textContent = publishEnabled ? 'LIVE · APPROVE PUBLISHES' : 'TEST MODE · NO PUBLISHING';
    el('list-note').textContent = data.checked_at ? 'Last scan ' + new Date(data.checked_at).toLocaleString() : 'No scan yet';
    msg(data.setup || (publishEnabled ? 'Live mode. Check the details, then Approve & publish.' : 'Test mode. Approve only validates; nothing changes on the public site.'));
    render();
  } catch (e) { msg(e.message, true); el('mode').textContent = 'NOT CONNECTED'; }
  finally { busy = false; el('refresh').disabled = false; }
}

async function loadPreparedArt(c) {
  if (!c.prepared_art_path || c.preparedArt || c.artLoading || c.artFailed) return;
  c.artLoading = true;
  try { c.preparedArt = (await api('GET', null, '?art=' + encodeURIComponent(c.id))).artwork; }
  catch { c.artFailed = true; if (c.artMode === 'prepared') c.artMode = 'placeholder'; }
  finally { c.artLoading = false; if (current()?.id === c.id) renderDetail(); }
}

// ───────── artwork ─────────
// JPEG at 1100 × 660, stepping quality down until it's under 200 KB.
function toJpeg(canvas) {
  for (const q of [0.86, 0.8, 0.74, 0.68, 0.6, 0.5]) {
    const data = canvas.toDataURL('image/jpeg', q);
    if (data.length * 0.75 <= 200 * 1024) return data;
  }
  return canvas.toDataURL('image/jpeg', 0.45);
}
async function fitImage(src) {
  const im = new Image(); im.src = src; await im.decode();
  if (!im.naturalWidth || !im.naturalHeight || im.naturalWidth * im.naturalHeight > 40000000) throw Error('That image has unsupported dimensions.');
  const c = document.createElement('canvas'); c.width = 1100; c.height = 660;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#18283c'; ctx.fillRect(0, 0, 1100, 660);
  const cover = Math.max(1100 / im.naturalWidth, 660 / im.naturalHeight);
  ctx.save(); ctx.filter = 'blur(32px) brightness(0.7)';
  ctx.drawImage(im, (1100 - im.naturalWidth * cover) / 2, (660 - im.naturalHeight * cover) / 2, im.naturalWidth * cover, im.naturalHeight * cover);
  ctx.restore();
  const fit = Math.min(1100 / im.naturalWidth, 660 / im.naturalHeight);
  ctx.drawImage(im, (1100 - im.naturalWidth * fit) / 2, (660 - im.naturalHeight * fit) / 2, im.naturalWidth * fit, im.naturalHeight * fit);
  return toJpeg(c);
}
async function titleCard(c) {
  const canvas = document.createElement('canvas'); canvas.width = 1100; canvas.height = 660;
  const ctx = canvas.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 1100, 660); g.addColorStop(0, '#243651'); g.addColorStop(1, '#101c30');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 1100, 660);
  ctx.fillStyle = '#f0c65b'; ctx.fillRect(0, 0, 1100, 12);
  const im = new Image(); im.src = logo; await im.decode(); ctx.drawImage(im, 495, 55, 110, 110);
  ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.font = 'bold 58px Georgia';
  const lines = []; let row = '';
  for (const word of c.title.split(' ')) { const r = row ? row + ' ' + word : word; if (ctx.measureText(r).width > 980 && row) { lines.push(row); row = word; } else row = r; }
  if (row) lines.push(row);
  const start = 300 - (Math.min(5, lines.length) - 1) * 36;
  lines.slice(0, 5).forEach((l, i) => ctx.fillText(l, 550, start + i * 67, 980));
  ctx.font = '25px system-ui'; ctx.fillStyle = '#e8edf4'; ctx.fillText(c.organization, 550, 492, 980);
  ctx.font = 'bold 22px system-ui'; ctx.fillStyle = '#f0c65b'; ctx.fillText('FRONT ROW MARYLAND', 550, 580);
  return toJpeg(canvas);
}

// ───────── rendering ─────────
function field(parent, c, key, label, opts, wide = false) {
  const wrap = E('div', 'field' + (wide ? ' span' : '')), l = E('label', '', label), i = opts ? E('select') : E('input');
  i.id = 'field-' + key; l.htmlFor = i.id;
  if (opts) for (const [v, t] of opts) { const o = E('option', '', t); o.value = v; i.append(o); }
  i.value = c[key] || ''; i.disabled = c.status !== 'pending';
  let head = l, open = null;
  if (key.endsWith('_url')) {
    // Link fields get a clickable "Open" link that follows whatever is in the box.
    head = E('div', 'field-head'); open = E('a', 'open-link', 'Open ↗');
    open.target = '_blank'; open.rel = 'noopener noreferrer'; open.referrerPolicy = 'no-referrer';
    const sync = () => { if (FRM.isURL(i.value.trim())) { open.href = i.value.trim(); open.hidden = false; } else { open.removeAttribute('href'); open.hidden = true; } };
    sync(); i.addEventListener('input', sync);
    head.append(l, open);
  }
  i.addEventListener('input', () => { c[key] = i.value; renderQueue(); updatePoster(c); updateDuplicate(c); });
  wrap.append(head, i); parent.append(wrap);
}
// Soonest upcoming performance first; shows with no dates yet go to the bottom.
function nextShow(c) {
  const today = FRM.today();
  const dates = c.performances.filter(p => p && p !== 'T' && p.slice(0, 10) >= today).sort();
  return dates[0] || '';
}
function bySoonest(a, b) {
  const x = nextShow(a), y = nextShow(b);
  if (x && y) return x < y ? -1 : x > y ? 1 : a.title.localeCompare(b.title);
  if (x || y) return x ? -1 : 1;
  return a.title.localeCompare(b.title);
}
function renderStats() {
  el('found').textContent = records.length;
  el('pending').textContent = records.filter(c => c.status === 'pending').length;
  el('approved').textContent = records.filter(c => c.status === 'published').length;
  el('baseline').textContent = baseline.length;
}
function renderQueue() {
  const tabs = el('tabs'); tabs.replaceChildren();
  for (const t of ['pending', 'published', 'rejected', 'all']) tabs.append(button(t[0].toUpperCase() + t.slice(1), t === filter ? 'active' : '', () => {
    filter = t; const v = records.filter(c => filter === 'all' || c.status === filter);
    if (!v.some(c => c.id === selected)) selected = v[0]?.id || null; render();
  }));
  const list = el('queue'); list.replaceChildren();
  const visible = records.filter(c => filter === 'all' || c.status === filter).sort(bySoonest);
  if (!visible.length) { list.append(E('div', 'empty', 'No drafts in this view.')); return; }
  for (const c of visible) {
    const b = button('', 'draft' + (c.id === selected ? ' selected' : ''), () => { selected = c.id; render(); });
    const next = nextShow(c);
    const when = next ? new Date(next.slice(0, 10) + 'T12:00').toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : 'dates TBD';
    b.append(E('b', '', c.title), E('small', '', when + ' • ' + c.organization + ' • ' + (FRM.counties[c.county] || 'county?')),
      E('span', 'tag status-' + c.status, statusLabel(c)), ' ', E('span', 'tag', c.prepared_art_path ? '🖼 artwork' : 'title card'));
    list.append(b);
  }
}
function updatePoster(c) {
  const p = el('poster'); if (!p) return;
  p.replaceChildren();
  const src = c.artMode === 'prepared' ? c.preparedArt : c.artMode === 'upload' ? c.uploadArt : null;
  if (src) { const im = E('img'); im.src = src; im.alt = 'Listing artwork preview'; p.append(im); return; }
  if (c.artMode === 'prepared' && c.artLoading) { p.append(E('div', 'poster-org', 'Loading artwork…')); return; }
  const im = E('img', 'minilogo'); im.src = logo; im.alt = 'FRM';
  p.append(im, E('div', 'poster-title', c.title), E('div', 'poster-org', c.organization), E('div', 'poster-org', 'FRONT ROW MARYLAND'));
}
function updateDuplicate(c) {
  const v = el('dup-message'); if (!v) return;
  const du = FRM.duplicate(c, baseline);
  v.className = 'notice' + (du.length ? ' warn' : '');
  v.textContent = du.length ? 'Possible duplicate already on the site: ' + du.map(x => x.title + ' • ' + x.organization + ' • ' + x.show_year).join('; ')
    : 'Not found on the site. The latest site data is checked again when you approve.';
}
function perfEditor(c, box) {
  box.replaceChildren();
  c.performances.forEach((s, i) => {
    const wrap = E('div', 'performance'), d = E('input'), t = E('input');
    d.type = 'date'; t.type = 'time';
    d.setAttribute('aria-label', 'Performance ' + (i + 1) + ' date'); t.setAttribute('aria-label', 'Performance ' + (i + 1) + ' time');
    d.value = s?.split('T')[0] || ''; t.value = s?.split('T')[1] || '';
    d.disabled = t.disabled = c.status !== 'pending';
    const change = () => { c.performances[i] = d.value + 'T' + t.value; updateDuplicate(c); renderQueue(); };
    d.addEventListener('change', change); t.addEventListener('change', change);
    const rm = button('×', 'danger', () => { c.performances.splice(i, 1); perfEditor(c, box); updateDuplicate(c); });
    rm.disabled = c.status !== 'pending'; rm.setAttribute('aria-label', 'Remove performance ' + (i + 1));
    wrap.append(d, t, rm); box.append(wrap);
  });
  if (c.status === 'pending') box.append(button('+ Add performance', '', () => { c.performances.push('T'); perfEditor(c, box); }));
}

function artPanel(c) {
  const meta = E('div', 'art-meta');
  meta.append(E('b', '', 'Listing artwork'));
  if (c.artMode === 'prepared') meta.append(E('small', '', (c.art_note || 'Found on the official page') + '. Sized to 1100 × 660.'));
  else if (c.artMode === 'upload') meta.append(E('small', '', 'Your uploaded image, sized to 1100 × 660.'));
  else meta.append(E('small', '', c.prepared_art_path ? 'FRM title card (you switched away from the found artwork).' : (c.art_note || 'No artwork found yet — the FRM title card will be used.')));
  if (c.artFailed) meta.append(E('small', '', 'The found artwork could not be loaded; the title card will be used.'));
  if (c.artwork_source_url) meta.append(link('See where the artwork came from', c.artwork_source_url));
  if (c.status !== 'pending') return meta;

  const tools = E('div', 'toolbar');
  if (c.prepared_art_path && !c.artFailed && c.artMode !== 'prepared') tools.append(button('Use found artwork', 'gold', () => { c.artMode = 'prepared'; renderDetail(); }));
  const file = E('input'); file.type = 'file'; file.accept = 'image/png,image/jpeg,image/webp'; file.hidden = true;
  file.addEventListener('change', () => {
    const f = file.files[0]; if (!f) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(f.type) || f.size > 15 * 1024 * 1024) { alert('Choose a PNG, JPEG or WebP under 15 MB.'); return; }
    const reader = new FileReader();
    reader.onload = async () => { try { c.uploadArt = await fitImage(reader.result); c.artMode = 'upload'; renderDetail(); } catch (e) { msg(e.message, true); } };
    reader.readAsDataURL(f);
  });
  tools.append(file, button('Upload different image', '', () => file.click()));
  if (c.artMode !== 'placeholder') tools.append(button('Use FRM title card', '', () => { c.artMode = 'placeholder'; renderDetail(); }));
  meta.append(tools);
  return meta;
}

function renderDetail() {
  const root = el('detail'); root.replaceChildren();
  const c = current();
  if (!c) { root.append(E('div', 'empty', 'Select a discovered show.')); return; }
  const editor = E('div', 'editor'), top = E('div', 'editor-top'), head = E('div');
  head.append(E('h3', '', c.title), E('p', '', c.organization + ' · found ' + (c.checked_at || '')));
  top.append(head, E('span', 'tag status-' + c.status, statusLabel(c)));
  const dup = E('div', 'notice'); dup.id = 'dup-message';
  editor.append(top, dup);

  const stage = E('div', 'stage'), preview = E('div', 'preview'), poster = E('div', 'poster'); poster.id = 'poster';
  preview.append(poster, artPanel(c)); stage.append(preview);

  const fields = E('div', 'fields');
  field(fields, c, 'title', 'Show title', null, true);
  field(fields, c, 'organization', 'Producing organization', null, true);
  field(fields, c, 'venue', 'Venue', null, true);
  field(fields, c, 'city', 'City');
  field(fields, c, 'county', 'County', [['', 'Select county'], ...Object.entries(FRM.counties)]);
  field(fields, c, 'genre', 'Genre', [['', 'Select genre'], ...FRM.genres.map(x => [x, x])]);
  field(fields, c, 'season', 'Season', [['', 'Select season'], ...FRM.seasons.map(x => [x, x])]);
  field(fields, c, 'audience', 'Audience', [['', 'Not announced'], ['family', 'Family friendly'], ['teen', 'PG-13 / teen'], ['adult', 'Adult']], true);
  field(fields, c, 'price', 'Price and sale information', null, true);
  field(fields, c, 'ticket_url', 'Ticket / details link', null, true);
  field(fields, c, 'source_url', 'Official source link', null, true);
  stage.append(fields); editor.append(stage);

  const source = E('div', 'notice');
  source.append(E('b', '', 'Check against the official page'), E('div', '', c.address || ''), E('div', '', c.notes || 'Confirm the dates and prices match the ticket page.'), link('Open the ticket page', c.ticket_url || c.source_url));
  editor.append(source, E('div', 'section', 'Performance dates & times (Eastern)'));
  const perf = E('div'); perfEditor(c, perf); editor.append(perf);

  const err = E('div', 'errors'); err.id = 'errors'; err.setAttribute('role', 'alert'); editor.append(err);
  if (c.status === 'pending') {
    const actions = E('div', 'actions'), left = E('div', 'toolbar'), right = E('div', 'toolbar');
    const reject = button('Reject', 'danger', () => review(c, 'reject', reject)); left.append(reject);
    const approve = button(publishEnabled ? 'Approve & publish' : 'Validate (test mode)', 'gold', () => review(c, publishEnabled ? 'publish' : 'validate', approve)); right.append(approve);
    actions.append(left, right); editor.append(actions);
  }
  root.append(editor);
  updatePoster(c); updateDuplicate(c); loadPreparedArt(c);
}
function render() { renderStats(); renderQueue(); renderDetail(); }

// ───────── approve / reject ─────────
async function review(c, op, buttonEl) {
  if (busy) return;
  const err = el('errors'); err.textContent = '';
  if (op === 'reject' && !confirm('Reject "' + c.title + '"? It won\'t be suggested again.')) return;
  if (op !== 'reject') {
    c.performances = c.performances.filter(p => p && p !== 'T');
    const errs = FRM.validate(c, baseline);
    if (c.artMode === 'prepared' && !c.preparedArt) errs.push('Artwork is still loading — try again in a moment, or use the title card.');
    if (errs.length) { err.textContent = errs.join(' '); return; }
    if (op === 'publish' && !confirm('Publish "' + c.title + '" to Front Row Maryland?')) return;
  }
  busy = true; buttonEl.disabled = true; msg('Working…');
  try {
    const b = { id: c.id, operation: op };
    if (op !== 'reject') {
      b.draft = Object.fromEntries(['title', 'organization', 'venue', 'city', 'county', 'genre', 'season', 'audience', 'price', 'ticket_url', 'source_url', 'performances'].map(k => [k, c[k]]));
      b.artworkMode = c.artMode;
      if (c.artMode === 'upload') b.artwork = c.uploadArt;
      if (c.artMode === 'placeholder') b.artwork = await titleCard(c);
      b.confirmPublish = op === 'publish';
    }
    const r = await api('POST', b);
    if (r.status === 'validated') msg('Looks good: ' + r.showPath + ' (test mode — nothing published).');
    else if (r.status === 'rejected') { c.status = 'rejected'; msg('Rejected.'); render(); }
    else if (r.status === 'committed') { c.status = 'published'; msg('Published! Netlify is deploying it now (about a minute). ' + (r.queueWarning || ''), !!r.queueWarning); render(); }
    else throw Error('Unexpected response. Refresh before trying again.');
  } catch (e) { msg(e.message, true); if (el('errors')) el('errors').textContent = e.message; }
  finally { busy = false; buttonEl.disabled = false; }
}

// ───────── sign-in ─────────
el('refresh').addEventListener('click', () => { if (confirm('Reload the inbox? Unsaved edits in this browser will be lost.')) load(); });
el('login').addEventListener('click', () => window.netlifyIdentity?.open('login'));
if (window.netlifyIdentity) {
  netlifyIdentity.on('init', user => { if (user) { el('login').hidden = true; load(); } });
  netlifyIdentity.on('login', () => { netlifyIdentity.close(); el('login').hidden = true; load(); });
  netlifyIdentity.on('logout', () => { records = []; baseline = []; selected = null; publishEnabled = false; el('mode').textContent = 'SIGN IN TO CONTINUE'; el('login').hidden = false; render(); msg('Signed out.'); });
  netlifyIdentity.init();
} else msg('Netlify Identity widget unavailable. Reload this page on the deployed FRM site.', true);
render();
