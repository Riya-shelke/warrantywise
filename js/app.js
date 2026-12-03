import * as L from './logic.js';
import * as C from './cloud.js';
import { getTheme, setTheme, getLastNotified, setLastNotified, loadSettings, saveSettings } from './storage.js';

const e = L.escapeHtml;
const $ = (sel, root = document) => root.querySelector(sel);
const today = () => L.todayISO();

const state = {
  products: [],
  loaded: false,
  authMode: 'login',
  settings: L.normalizeSettings(loadSettings()),
  view: 'dashboard',
  selectedId: null,
  tab: 'overview',
  query: '',
  status: 'all',
  room: 'all',
  favoritesOnly: false,
  groupByRoom: false,
  sort: 'expiry',
  editingId: null,
  pendingBill: undefined, // undefined = unchanged, null = removed, object = new bill
};
const cfg = () => state.settings;

// ---------- helpers ----------

let syncedIds = new Set();
let syncQueue = Promise.resolve();

// Saves go to the database one after another, so a slow request cannot overwrite a newer one.
function persist() {
  const snapshot = state.products;
  const userId = C.currentUser()?.id;
  syncQueue = syncQueue.then(async () => {
    if (!userId || C.currentUser()?.id !== userId) return;
    const ids = new Set(snapshot.map((p) => p.id));
    await C.pushProducts(snapshot, [...syncedIds].filter((id) => !ids.has(id)));
    syncedIds = ids;
  }).catch((err) => toast('Not saved to database: ' + err.message));
}

// ---------- accounts ----------

function viewAuth() {
  if (!C.isConfigured()) {
    return '<div class="card empty"><h2>Setup needed</h2><p>Add your Supabase URL and key in js/config.js (see SETUP.md).</p></div>';
  }
  const reg = state.authMode === 'register';
  return `
    <form id="auth-form" class="card auth" novalidate>
      <h2>${reg ? 'Create account' : 'Log in'}</h2>
      ${reg ? field('Your name', 'name', 'text', '', 'maxlength="60" autocomplete="name"') : ''}
      ${field('Email (username)', 'email', 'email', '', 'autocomplete="username"')}
      ${field('Password', 'password', 'password', '', `autocomplete="${reg ? 'new-password' : 'current-password'}"`)}
      <div class="err" data-err="auth"></div>
      <div class="actions"><button class="btn" type="submit">${reg ? 'Register' : 'Log in'}</button>
        <button class="btn secondary" type="button" data-action="auth-mode">${reg ? 'I already have an account' : 'Create an account'}</button></div>
    </form>`;
}

async function loadFromCloud() {
  state.loaded = false;
  state.products = [];
  render();
  try {
    state.products = await C.fetchProducts();
    syncedIds = new Set(state.products.map((p) => p.id));
    state.loaded = true;
    setView('dashboard');
    maybeNotify();
  } catch (err) {
    $('#view').innerHTML = `<div class="card empty"><p>Could not load your data: ${e(err.message)}</p>
      <div class="actions" style="justify-content:center"><button class="btn" data-action="retry">Try again</button>
      <button class="btn secondary" data-action="logout">Log out</button></div></div>`;
  }
}

async function submitAuth(form) {
  const fd = Object.fromEntries(new FormData(form));
  const email = (fd.email || '').trim();
  const reg = state.authMode === 'register';
  const errors = {};
  if (reg && !(fd.name || '').trim()) errors.name = 'Enter your name.';
  if (!L.isValidEmail(email)) errors.email = 'Enter a valid email address.';
  if ((fd.password || '').length < 6) errors.password = 'Password must be at least 6 characters.';
  showErrors(form, errors);
  if (Object.keys(errors).length) return;
  const button = form.querySelector('[type="submit"]');
  button.disabled = true;
  try {
    if (reg) await C.signUp(fd.name.trim(), email, fd.password);
    else await C.logIn(email, fd.password);
    await loadFromCloud();
  } catch (err) {
    showErrors(form, { auth: err.message });
    button.disabled = false;
  }
}

// ---------- email reminder ----------

async function emailReminders() {
  const user = C.currentUser();
  if (!C.emailConfigured()) return toast('Email is not set up yet. See SETUP.md.');
  const events = L.upcomingEvents(state.products, today(), 90);
  if (!events.length) return toast('Nothing is due in the next 90 days.');
  try {
    await C.sendEmail({
      to_email: user.email,
      to_name: user.name,
      message: events.map((ev) => `${ev.type === 'warranty' ? 'Warranty ends' : 'Service due'}: ${ev.productName} on ${ev.date} (${L.describeDays(ev.days)})`).join('\n'),
    });
    toast('Reminder emailed to ' + user.email);
  } catch (err) {
    toast('Email failed: ' + err.message);
  }
}

let toastTimer;
function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), 3200);
}

function download(filename, text, mime) {
  const blob = new Blob([text], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 500);
}

const STATUS_LABEL = { active: 'Active', expiring: 'Expiring soon', expired: 'Expired', unknown: 'Unknown' };
const SERVICE_LABEL = { ok: 'On track', 'due-soon': 'Due soon', overdue: 'Overdue', none: 'No schedule' };

const warrantyBadge = (p) => {
  const s = L.warrantyStatus(p, today(), cfg());
  return `<span class="badge ${s}">${STATUS_LABEL[s]}</span>`;
};
const serviceBadge = (p) => {
  const s = L.serviceStatus(p, today(), cfg());
  return `<span class="badge ${s}">${SERVICE_LABEL[s]}</span>`;
};
const ring = (score, small = false) => `<div class="ring ${small ? 'sm' : ''}" style="--p:${score}" title="Health score ${score}/100"><span>${score}</span></div>`;
const getSelected = () => state.products.find((p) => p.id === state.selectedId);
const icon = (p) => L.CATEGORY_ICONS[p.category] || '📦';

function setView(view, id = null) {
  state.view = view;
  state.selectedId = id;
  if (view !== 'detail') state.tab = 'overview';
  if (view !== 'add') {
    state.editingId = null;
    state.pendingBill = undefined;
  }
  render();
  window.scrollTo({ top: 0 });
}

// ---------- dashboard ----------

function viewDashboard() {
  const t = today();
  const c = cfg();
  const s = L.summarize(state.products, t, c);
  const events = L.upcomingEvents(state.products, t, 90);
  const alerts = events.filter((ev) => (ev.type === 'warranty' && ev.days <= c.expiryAlertDays) || (ev.type === 'service' && ev.days <= c.serviceAlertDays));
  const expired = state.products.filter((p) => L.warrantyStatus(p, t, c) === 'expired');
  const favs = state.products.filter((p) => p.favorite);

  const alertHtml = [
    ...alerts.map((ev) => {
      const kind = ev.type === 'warranty' ? 'Warranty of' : 'Service for';
      const verb = ev.type === 'warranty' ? 'expires' : ev.days < 0 ? 'was due' : 'is due';
      return `<div class="alert ${ev.days < 0 ? 'bad' : 'warn'}">⚠️ ${kind} <b>${e(ev.productName)}</b> ${verb} ${L.describeDays(ev.days)} (${ev.date}).</div>`;
    }),
    ...(alerts.length === 0 ? ['<div class="alert good">✅ No urgent warranty or service deadlines. You are all caught up.</div>'] : []),
  ].join('');

  const timeline = events.length
    ? `<ul class="timeline">${events
        .map(
          (ev) => `<li data-action="open" data-id="${e(ev.productId)}">
            <span>${ev.type === 'warranty' ? '🛡️' : '🔧'}</span>
            <div><b>${e(ev.productName)}</b><div class="small muted">${ev.type === 'warranty' ? 'Warranty ends' : 'Service due'} · ${ev.date}</div></div>
            <div class="when">${L.describeDays(ev.days)}</div></li>`
        )
        .join('')}</ul>`
    : '<p class="muted">Nothing due in the next 90 days.</p>';

  const actions = `
      <div class="actions no-print">
        <button class="btn secondary small" data-action="export-ics">📅 Export reminders (.ics)</button>
        <button class="btn secondary small" data-action="backup">💾 Backup</button>
        <button class="btn secondary small" data-action="restore">📂 Restore</button>
        <button class="btn secondary small" data-action="notify">🔔 Enable alerts</button>
        <button class="btn secondary small" data-action="email">✉️ Email me reminders</button>
      </div>`;

  if (state.products.length === 0) {
    return `<div class="page-title"><h2>Dashboard</h2>${actions}</div>
      <div class="card empty"><div class="big">🧾</div>
        <h2>No products yet</h2>
        <p>Add your first product or load sample data to explore WarrantyWise.</p>
        <div class="actions" style="justify-content:center">
          <button class="btn" data-action="nav" data-view="add">+ Add Product</button>
          <button class="btn secondary" data-action="demo">Load sample data</button>
        </div></div>`;
  }

  return `
    <div class="hero">
      <div><h2>Welcome back 👋</h2>
        <p>${s.total} product${s.total === 1 ? '' : 's'} tracked · ${alerts.length} need${alerts.length === 1 ? 's' : ''} attention · health ${L.healthLabel(s.avgHealth).toLowerCase()}</p></div>
      ${ring(s.avgHealth)}
    </div>
    <div class="page-title"><h2>Dashboard</h2>${actions}</div>
    <div class="stats">
      <div class="stat"><div class="num">${s.total}</div><div class="lbl">Products tracked</div></div>
      <div class="stat good"><div class="num">${s.active}</div><div class="lbl">Active warranties</div></div>
      <div class="stat warn"><div class="num">${s.expiring}</div><div class="lbl">Expiring in ${c.expiryAlertDays} days</div></div>
      <div class="stat bad"><div class="num">${s.expired}</div><div class="lbl">Expired</div></div>
      <div class="stat warn"><div class="num">${s.serviceAttention}</div><div class="lbl">Service needs attention</div></div>
      <div class="stat"><div class="num">${s.openClaims}</div><div class="lbl">Open claims</div></div>
    </div>
    <div class="grid-2">
      <div class="stack">
        <div class="card"><h2>Alerts</h2>${alertHtml}</div>
        <div class="card"><h2>Upcoming timeline (90 days)</h2>${timeline}</div>
      </div>
      <div class="stack">
        <div class="card"><h2>⭐ Favorites</h2>
          ${favs.length ? `<ul class="timeline">${favs.map((p) => `<li data-action="open" data-id="${e(p.id)}"><span>${icon(p)}</span><div><b>${e(p.name)}</b></div><div class="when">${warrantyBadge(p)}</div></li>`).join('')}</ul>` : '<p class="muted small">Star a product to pin it here.</p>'}
        </div>
        <div class="card"><h2>Money overview</h2>
          <div class="info" style="grid-template-columns:1fr 1fr">
            <div><b>Total value</b>${L.formatCurrency(s.totalValue)}</div>
            <div><b>Repair spend</b>${L.formatCurrency(s.totalRepairCost)}</div>
          </div>
          ${expired.length ? `<p class="small muted" style="margin-top:10px">${expired.length} product(s) are out of warranty.</p>` : ''}
        </div>
      </div>
    </div>`;
}

// ---------- products ----------

function productCard(p) {
  const t = today();
  const days = L.warrantyDaysLeft(p, t);
  const end = L.warrantyEndDate(p);
  return `
  <div class="card product">
    <div class="row">
      <div style="display:flex;gap:10px;align-items:center"><div class="cat-icon">${icon(p)}</div>
        <div><h3>${e(p.name)}</h3><div class="meta">${e(p.brand || '—')} · ${e(p.category || 'Other')}</div></div></div>
      <button class="star ${p.favorite ? 'on' : ''}" data-action="fav" data-id="${e(p.id)}" aria-label="${p.favorite ? 'Remove from favorites' : 'Add to favorites'}" aria-pressed="${p.favorite ? 'true' : 'false'}">${p.favorite ? '★' : '☆'}</button>
    </div>
    <div>${warrantyBadge(p)} ${serviceBadge(p)} <span class="badge room">${e(p.room || 'Other')}</span></div>
    <div class="row"><div class="meta">Warranty ends <b>${end || '—'}</b> (${L.describeDays(days)})</div>${ring(L.healthScore(p, t, cfg()), true)}</div>
    <div class="actions"><button class="btn small" data-action="open" data-id="${e(p.id)}">Open</button>
      ${L.telHref(p.supportPhone) ? `<a class="btn call small" href="${e(L.telHref(p.supportPhone))}">📞 Call support</a>` : ''}</div>
  </div>`;
}

function gridHtml() {
  const list = L.sortProducts(
    L.searchFilter(state.products, { query: state.query, status: state.status, room: state.room, favoritesOnly: state.favoritesOnly }, today(), cfg()),
    state.sort
  );
  if (!list.length) {
    return `<div class="card empty"><div class="big">🔍</div><p>${state.products.length ? 'No products match your filters.' : 'No products yet.'}</p></div>`;
  }
  if (state.groupByRoom) {
    return L.groupByRoom(list)
      .map((g) => `<h3 class="room-head">🏠 ${e(g.room)} <span class="badge room">${g.products.length}</span></h3><div class="products">${g.products.map(productCard).join('')}</div>`)
      .join('');
  }
  return `<div class="products">${list.map(productCard).join('')}</div>`;
}

function viewProducts() {
  const opt = (v, cur, label) => `<option value="${e(v)}" ${cur === v ? 'selected' : ''}>${e(label)}</option>`;
  return `
    <div class="page-title"><h2>My Products</h2><button class="btn" data-action="nav" data-view="add">+ Add Product</button></div>
    <div class="toolbar">
      <input id="search" type="search" placeholder="Search products…" title="Search by name, brand, store, room or serial" value="${e(state.query)}" aria-label="Search products" />
      <select id="filter-status" aria-label="Filter by warranty status">
        ${['all', 'active', 'expiring', 'expired'].map((v) => opt(v, state.status, v === 'all' ? 'All statuses' : STATUS_LABEL[v])).join('')}
      </select>
      <select id="filter-room" aria-label="Filter by room">
        ${opt('all', state.room, 'All rooms')}${L.ROOMS.map((r) => opt(r, state.room, r)).join('')}
      </select>
      <select id="sort-by" aria-label="Sort products">
        ${opt('expiry', state.sort, 'Sort: Expiry date')}${opt('name', state.sort, 'Sort: Name')}${opt('price', state.sort, 'Sort: Price')}
      </select>
      <label class="check"><input type="checkbox" id="fav-only" ${state.favoritesOnly ? 'checked' : ''} /> ⭐ Favorites</label>
      <label class="check"><input type="checkbox" id="group-room" ${state.groupByRoom ? 'checked' : ''} /> Group by room</label>
    </div>
    <div id="grid">${gridHtml()}</div>`;
}

// ---------- add / edit form ----------

function field(label, name, type, value, extra = '') {
  return `<div class="field"><label for="f-${name}">${label}</label>
    <input id="f-${name}" name="${name}" type="${type}" value="${e(value ?? '')}" ${extra} />
    <div class="err" data-err="${name}"></div></div>`;
}

function viewForm() {
  const editing = state.products.find((p) => p.id === state.editingId);
  const p = editing || { purchaseDate: today(), warrantyMonths: 12, extendedWarrantyMonths: 0, serviceIntervalMonths: 0, category: 'Other', room: 'Other' };
  const bill = state.pendingBill === undefined ? p.bill : state.pendingBill;
  return `
    <div class="page-title"><h2>${editing ? 'Edit product' : 'Add a product'}</h2></div>
    <form id="product-form" class="card" novalidate>
      <div class="form-section">Product</div>
      <div class="form-grid">
        ${field('Product name *', 'name', 'text', p.name, 'required maxlength="80" placeholder="e.g. Double door refrigerator"')}
        ${field('Brand', 'brand', 'text', p.brand, 'maxlength="60"')}
        <div class="field"><label for="f-category">Category</label>
          <select id="f-category" name="category">${L.CATEGORIES.map((c) => `<option ${p.category === c ? 'selected' : ''}>${e(c)}</option>`).join('')}</select><div class="err"></div></div>
        <div class="field"><label for="f-room">Room</label>
          <select id="f-room" name="room">${L.ROOMS.map((r) => `<option ${p.room === r ? 'selected' : ''}>${e(r)}</option>`).join('')}</select>
          <div class="err" data-err="room"></div></div>
        ${field('Purchase date *', 'purchaseDate', 'date', p.purchaseDate, `max="${today()}" required`)}
        ${field('Price (₹)', 'price', 'number', p.price, 'min="0" step="1"')}
        ${field('Store / seller', 'store', 'text', p.store, 'maxlength="80"')}
        ${field('Serial number', 'serialNumber', 'text', p.serialNumber, 'maxlength="60"')}
      </div>
      <div class="form-section">Warranty &amp; service</div>
      <div class="form-grid">
        ${field('Warranty (months) *', 'warrantyMonths', 'number', p.warrantyMonths, 'min="1" max="240" step="1" required')}
        ${field('Extended warranty (months)', 'extendedWarrantyMonths', 'number', p.extendedWarrantyMonths, 'min="0" max="240" step="1"')}
        ${field('Service every (months, 0 = none)', 'serviceIntervalMonths', 'number', p.serviceIntervalMonths, 'min="0" max="120" step="1"')}
      </div>
      <div class="form-section">Service center &amp; support</div>
      <div class="form-grid">
        ${field('Service center / address', 'serviceCenter', 'text', p.serviceCenter, 'maxlength="120"')}
        ${field('Support phone', 'supportPhone', 'tel', p.supportPhone, 'maxlength="25" placeholder="e.g. 1800 123 4567"')}
        ${field('Support email', 'supportEmail', 'email', p.supportEmail, 'maxlength="80"')}
        ${field('Manual / support link', 'manualUrl', 'url', p.manualUrl, 'maxlength="200" placeholder="https://…"')}
      </div>
      <div class="field"><label for="f-notes">Notes</label><textarea id="f-notes" name="notes" rows="3" maxlength="500">${e(p.notes || '')}</textarea></div>
      <div class="field"><label for="f-bill">Purchase bill (image or small PDF)</label>
        <input id="f-bill" type="file" accept="image/*,application/pdf" />
        <div class="small muted" id="bill-status">${bill ? `Attached: ${e(bill.name)} <button type="button" class="btn danger small" data-action="remove-bill">Remove</button>` : 'No bill attached.'}</div>
        <div class="err" data-err="bill"></div></div>
      <div class="actions">
        <button class="btn" type="submit">${editing ? 'Save changes' : 'Save product'}</button>
        <button class="btn secondary" type="button" data-action="nav" data-view="${editing ? 'products' : 'dashboard'}">Cancel</button>
      </div>
    </form>`;
}

// ---------- product detail ----------

function billHtml(p) {
  if (!p.bill) return '<p class="muted small">No bill attached. Add one so you can prove purchase when you claim.</p>';
  const img = p.bill.type && p.bill.type.startsWith('image/') ? `<img class="bill-img" src="${e(p.bill.dataUrl)}" alt="Bill for ${e(p.name)}" />` : '';
  return `${img}<p><a href="${e(p.bill.dataUrl)}" download="${e(p.bill.name)}">⬇ Download ${e(p.bill.name)}</a></p>`;
}

function tabOverview(p) {
  const t = today();
  const days = L.warrantyDaysLeft(p, t);
  const nextSvc = L.nextServiceDate(p);
  const score = L.healthScore(p, t, cfg());
  return `
    <div class="grid-2">
      <div class="stack">
        <div class="card"><h2>Details</h2><div class="info">
          <div><b>Brand</b>${e(p.brand || '—')}</div>
          <div><b>Category</b>${e(p.category || '—')}</div>
          <div><b>Room</b>${e(p.room || 'Other')}</div>
          <div><b>Purchased</b>${e(p.purchaseDate)}</div>
          <div><b>Store</b>${e(p.store || '—')}</div>
          <div><b>Serial no.</b>${e(p.serialNumber || '—')}</div>
          <div><b>Price</b>${L.formatCurrency(p.price)}</div>
          <div><b>Warranty ends</b>${L.warrantyEndDate(p) || '—'} (${L.describeDays(days)})</div>
          <div><b>Coverage</b>${Number(p.warrantyMonths) || 0} mo${p.extendedWarrantyMonths ? ` + ${p.extendedWarrantyMonths} mo extended` : ''}</div>
          <div><b>Next service</b>${nextSvc ? `${nextSvc} (${L.describeDays(L.daysBetween(t, nextSvc))})` : 'Not scheduled'}</div>
        </div>${p.notes ? `<p class="small muted" style="margin-top:12px">📝 ${e(p.notes)}</p>` : ''}</div>
        <div class="card"><h2>Purchase bill</h2>${billHtml(p)}</div>
      </div>
      <div class="stack">
        <div class="card"><h2>Health score</h2>
          <div style="display:flex;gap:14px;align-items:center">${ring(score)}<div><b>${L.healthLabel(score)}</b><div class="small muted">${warrantyBadge(p)} ${serviceBadge(p)}</div></div></div></div>
        <div class="card"><h2>Total cost of ownership</h2>
          <div class="info" style="grid-template-columns:1fr 1fr"><div><b>Purchase</b>${L.formatCurrency(p.price)}</div><div><b>Repairs</b>${L.formatCurrency(L.totalRepairCost(p))}</div></div>
          <p style="margin:10px 0 0"><b>${L.formatCurrency(L.costOfOwnership(p))}</b> <span class="muted small">in total</span></p></div>
      </div>
    </div>`;
}

function tabRepairs(p) {
  const repairs = [...(p.repairs || [])].sort((a, b) => b.date.localeCompare(a.date));
  return `
    <div class="grid-2">
      <div class="card"><h2>Repair &amp; service history</h2>
        ${repairs.length ? `<ul class="list">${repairs.map((r) => `<li><div class="head"><div><b>${e(r.type)}</b> · ${e(r.date)}</div><div>${L.formatCurrency(r.cost)} <button class="btn danger small" data-action="del-repair" data-id="${e(r.id)}">Delete</button></div></div><div class="small muted">${e(r.description)}</div></li>`).join('')}</ul>` : '<p class="muted">No repairs or services logged yet.</p>'}
      </div>
      <div class="card"><h2>Log an entry</h2>
        <button class="btn secondary small" data-action="log-service" style="margin-bottom:12px">🔧 Log routine service today</button>
        <form id="repair-form" novalidate>
          <div class="field"><label for="r-date">Date</label><input id="r-date" name="date" type="date" max="${today()}" value="${today()}" /></div>
          <div class="field"><label for="r-type">Type</label><select id="r-type" name="type"><option>Service</option><option>Repair</option></select></div>
          <div class="field"><label for="r-desc">Description</label><input id="r-desc" name="description" maxlength="200" /></div>
          <div class="field"><label for="r-cost">Cost (₹)</label><input id="r-cost" name="cost" type="number" min="0" value="0" /></div>
          <div class="err" data-err="repair"></div>
          <button class="btn" type="submit">Add entry</button>
        </form></div>
    </div>`;
}

function tabClaims(p) {
  const readiness = L.claimReadiness(p, today());
  const claims = [...(p.claims || [])].reverse();
  const call = L.telHref(p.supportPhone);
  return `
    <div class="grid-2">
      <div class="card"><h2>Warranty claims</h2>
        ${claims.length ? `<ul class="list">${claims.map((c) => `
          <li><div class="head"><b>${e(c.issue)}</b><span class="badge ${c.status === 'Rejected' ? 'expired' : c.status === 'Resolved' || c.status === 'Approved' ? 'active' : 'expiring'}">${e(c.status)}</span></div>
            <div class="steps">${c.history.map((h, i) => `<span class="${i === c.history.length - 1 ? 'cur' : ''}">${e(h.status)} · ${e(h.date)}</span>`).join('')}</div>
            <div class="actions">${L.nextClaimStatuses(c.status).map((s) => `<button class="btn secondary small" data-action="claim-status" data-id="${e(c.id)}" data-status="${e(s)}">${c.status === 'Rejected' ? 'Appeal (resubmit)' : 'Mark ' + e(s)}</button>`).join('')}</div>
          </li>`).join('')}</ul>` : '<p class="muted">No claims filed for this product.</p>'}
      </div>
      <div class="stack">
        <div class="card"><h2>Claim readiness</h2>
          <ul class="checklist">${readiness.items.map((i) => `<li class="${i.ok ? 'ok' : 'no'}">${e(i.label)}</li>`).join('')}</ul>
          <p class="small ${readiness.ready ? '' : 'muted'}" style="margin-bottom:0">${readiness.ready ? '🎉 You have everything you need to file a claim.' : 'Fix the items above to make your claim smoother.'}</p>
          ${call ? `<p style="margin:12px 0 0"><a class="btn call small" href="${e(call)}">📞 Call ${e(p.supportPhone)}</a></p>` : ''}</div>
        <div class="card"><h2>Start a claim</h2>
          <form id="claim-form" novalidate>
            <div class="field"><label for="c-issue">What is wrong?</label><textarea id="c-issue" name="issue" rows="3" maxlength="300"></textarea><div class="err" data-err="claim"></div></div>
            <button class="btn" type="submit">Create claim</button>
          </form></div>
      </div>
    </div>`;
}

function tabSupport(p) {
  const tel = L.telHref(p.supportPhone);
  const url = L.safeUrl(p.manualUrl);
  const log = [...(p.contactLog || [])].reverse();
  const rows = [];
  if (p.serviceCenter) rows.push(`<div class="contact"><div><b>Service center</b>${e(p.serviceCenter)}</div><a class="btn secondary small" target="_blank" rel="noopener" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(p.serviceCenter)}">🗺️ Open in Maps</a></div>`);
  if (tel) rows.push(`<div class="contact"><div><b>Support phone</b>${e(p.supportPhone)}</div><a class="btn call small" href="${e(tel)}">📞 Call</a></div>`);
  if (L.isValidEmail(p.supportEmail)) rows.push(`<div class="contact"><div><b>Support email</b>${e(p.supportEmail)}</div><a class="btn secondary small" href="mailto:${e(p.supportEmail)}?subject=${encodeURIComponent('Warranty support: ' + p.name)}">✉️ Email</a></div>`);
  if (url) rows.push(`<div class="contact"><div><b>Manual / support page</b>${e(url)}</div><a class="btn secondary small" target="_blank" rel="noopener noreferrer" href="${e(url)}">🔗 Open</a></div>`);
  return `
    <div class="grid-2">
      <div class="card"><h2>Service center &amp; support</h2>
        ${rows.length ? `<div class="contact-grid">${rows.join('')}</div>` : `<p class="muted">No support details saved yet.</p><button class="btn secondary small" data-action="edit" data-id="${e(p.id)}">✏️ Add contact details</button>`}
      </div>
      <div class="card"><h2>Support contact log</h2>
        <p class="small muted">Note every call or email so you have proof when a claim is delayed.</p>
        <form id="log-form" novalidate>
          <div class="field"><input name="note" maxlength="200" placeholder="e.g. Called, ticket #4521, visit on Friday" aria-label="Contact note" /><div class="err" data-err="log"></div></div>
          <button class="btn small" type="submit">Add note</button>
        </form>
        ${log.length ? `<ul class="list" style="margin-top:12px">${log.map((l) => `<li><div class="head"><b>${e(l.date)}</b><button class="btn danger small" data-action="del-log" data-id="${e(l.id)}">Delete</button></div><div class="small muted">${e(l.note)}</div></li>`).join('')}</ul>` : ''}
      </div>
    </div>`;
}

function viewDetail() {
  const p = getSelected();
  if (!p) return '<div class="card empty">Product not found.</div>';
  const tabs = [
    ['overview', 'Overview'],
    ['repairs', `Repairs (${(p.repairs || []).length})`],
    ['claims', `Claims (${(p.claims || []).length})`],
    ['support', '📞 Support'],
  ];
  const body = { repairs: tabRepairs, claims: tabClaims, support: tabSupport }[state.tab]?.(p) ?? tabOverview(p);
  return `
    <div class="page-title">
      <div><button class="btn secondary small" data-action="nav" data-view="products">← Back</button>
        <h2 style="margin-top:10px">${icon(p)} ${e(p.name)} ${warrantyBadge(p)}</h2></div>
      <div class="actions">
        <button class="btn secondary small" data-action="fav" data-id="${e(p.id)}">${p.favorite ? '★ Favorited' : '☆ Favorite'}</button>
        <button class="btn secondary small" data-action="edit" data-id="${e(p.id)}">✏️ Edit</button>
        <button class="btn danger small" data-action="delete" data-id="${e(p.id)}">🗑 Delete</button>
      </div>
    </div>
    <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" class="${state.tab === k ? 'active' : ''}" data-action="tab" data-tab="${k}">${l}</button>`).join('')}</div>
    ${body}`;
}

// ---------- analytics ----------

function barList(rows, fmt, emptyMsg) {
  if (!rows.length) return `<p class="muted small">${emptyMsg}</p>`;
  const max = Math.max(...rows.map((r) => r.value), 1);
  return `<div class="bars">${rows
    .map((r) => `<div class="bar-row" title="${e(r.label)}: ${e(fmt(r.value))}">
        <span class="bar-label">${e(r.label)}</span>
        <span class="bar-track"><span class="bar-fill" style="width:${Math.max(2, Math.round((r.value / max) * 100))}%"></span></span>
        <span class="bar-val">${e(fmt(r.value))}</span></div>`)
    .join('')}</div>`;
}

function viewAnalytics() {
  if (!state.products.length) {
    return `<div class="page-title"><h2>Analytics</h2></div><div class="card empty"><div class="big">📊</div><p>Add products to see charts.</p>
      <button class="btn secondary" data-action="demo">Load sample data</button></div>`;
  }
  const t = today();
  const sb = L.statusBreakdown(state.products, t, cfg());
  const total = state.products.length;
  const cats = L.spendByCategory(state.products).map((r) => ({ label: `${L.CATEGORY_ICONS[r.category] || ''} ${r.category} (${r.count})`, value: r.value }));
  const repairs = L.repairSpendByProduct(state.products).map((r) => ({ label: r.name, value: r.value }));
  const tl = L.expiryTimeline(state.products, t, 12);
  const maxTl = Math.max(...tl.map((b) => b.count), 1);
  const monthName = (m) => new Date(m + '-01T00:00:00Z').toLocaleString('en', { month: 'short', timeZone: 'UTC' });
  const segs = ['active', 'expiring', 'expired', 'unknown'].filter((k) => sb[k] > 0);

  return `
    <div class="page-title"><h2>Analytics</h2></div>
    <div class="grid-eq">
      <div class="card"><h2>Warranty status</h2>
        <div class="stack-bar" role="img" aria-label="Warranty status breakdown">${segs.map((k) => `<span class="seg-${k}" style="flex:${sb[k]}" title="${STATUS_LABEL[k]}: ${sb[k]}"></span>`).join('')}</div>
        <div class="legend">${segs.map((k) => `<span><i class="seg-${k}"></i>${STATUS_LABEL[k]}: <b>${sb[k]}</b> (${Math.round((sb[k] / total) * 100)}%)</span>`).join('')}</div>
      </div>
      <div class="card"><h2>Products by health score</h2>
        ${barList(L.reportRows(state.products, t, cfg()).map((r) => ({ label: r.name, value: r.health })).sort((a, b) => b.value - a.value), (v) => `${v}/100`, 'No products.')}
      </div>
      <div class="card"><h2>Value by category</h2>${barList(cats, L.formatCurrency, 'No products.')}</div>
      <div class="card"><h2>Repair &amp; service spend</h2>${barList(repairs, L.formatCurrency, 'No repair spending logged yet. 🎉')}</div>
    </div>
    <div class="card" style="margin-top:16px"><h2>Warranties ending in the next 12 months</h2>
      <div class="cols" role="img" aria-label="Number of warranties ending per month">${tl
        .map((b) => `<div class="col" title="${e(b.month)}: ${b.count} warrant${b.count === 1 ? 'y' : 'ies'} ending"><span class="v">${b.count || ''}</span><span class="b ${b.count ? '' : 'zero'}" style="height:${b.count ? Math.round((b.count / maxTl) * 100) : 2}px;${b.count ? `height:${Math.round((b.count / maxTl) * 110)}px` : ''}"></span><span>${monthName(b.month)}</span></div>`)
        .join('')}</div>
    </div>`;
}

// ---------- report ----------

function viewReport() {
  const t = today();
  const rows = L.reportRows(state.products, t, cfg());
  const s = L.summarize(state.products, t, cfg());
  if (!rows.length) {
    return `<div class="page-title"><h2>Warranty Report</h2></div><div class="card empty"><div class="big">🖨️</div><p>Add products to generate a report.</p></div>`;
  }
  return `
    <div class="page-title"><h2>Warranty Report</h2>
      <div class="actions no-print"><button class="btn" data-action="print">🖨️ Print / Save as PDF</button></div></div>
    <div class="card">
      <p class="print-only"><b>WarrantyWise report</b> · generated ${t}</p>
      <p class="small muted">${s.total} products · total value ${L.formatCurrency(s.totalValue)} · repair spend ${L.formatCurrency(s.totalRepairCost)} · ${s.expired} expired · ${s.expiring} expiring soon</p>
      <div class="table-wrap"><table class="report">
        <thead><tr><th>Product</th><th>Room</th><th>Purchased</th><th>Warranty ends</th><th>Status</th><th>Next service</th><th>Price</th><th>Repairs</th><th>Claims</th><th>Health</th></tr></thead>
        <tbody>${rows.map((r) => `<tr>
          <td><b>${e(r.name)}</b><div class="small muted">${e(r.brand)}</div></td><td>${e(r.room)}</td><td>${e(r.purchaseDate)}</td>
          <td>${e(r.warrantyEnd || '—')}</td><td><span class="badge ${r.status}">${STATUS_LABEL[r.status]}</span></td>
          <td>${e(r.nextService || '—')}</td><td>${L.formatCurrency(r.price)}</td><td>${r.repairs} (${L.formatCurrency(r.repairCost)})</td>
          <td>${r.claims}</td><td>${r.health}</td></tr>`).join('')}</tbody>
      </table></div>
    </div>`;
}

// ---------- settings ----------

function viewSettings() {
  const c = cfg();
  const perm = 'Notification' in window ? Notification.permission : 'unsupported';
  return `
    <div class="page-title"><h2>Settings</h2></div>
    <div class="grid-eq">
      <form id="settings-form" class="card" novalidate>
        <h2>Reminder lead time</h2>
        <p class="small muted">Choose how early WarrantyWise should warn you.</p>
        ${field('Warn before warranty expires (days)', 'expiryAlertDays', 'number', c.expiryAlertDays, 'min="1" max="365" step="1"')}
        ${field('Warn before service is due (days)', 'serviceAlertDays', 'number', c.serviceAlertDays, 'min="1" max="365" step="1"')}
        <div class="actions"><button class="btn" type="submit">Save settings</button>
          <button class="btn secondary" type="button" data-action="reset-settings">Reset to defaults</button></div>
      </form>
      <div class="stack">
        <div class="card"><h2>Notifications</h2>
          <p class="small muted">Browser permission: <b>${e(perm)}</b></p>
          <button class="btn secondary small" data-action="notify">🔔 Enable alerts</button></div>
        <div class="card"><h2>Your data</h2>
          <div class="actions"><button class="btn secondary small" data-action="backup">💾 Backup</button>
            <button class="btn secondary small" data-action="restore">📂 Restore</button>
            <button class="btn secondary small" data-action="export-ics">📅 Export .ics</button></div>
          <p class="small muted" style="margin-bottom:0">Logged in as ${e(C.currentUser()?.email)}. Your data is saved in your account.</p></div>
      </div>
    </div>`;
}

// ---------- render ----------

function render() {
  const main = $('#view');
  const user = C.currentUser();
  $('.nav').classList.toggle('signed-out', !user);
  if (!user) { main.innerHTML = viewAuth(); return; }
  if (!state.loaded) { main.innerHTML = '<div class="card empty">Loading your products…</div>'; return; }
  const views = { dashboard: viewDashboard, products: viewProducts, add: viewForm, detail: viewDetail, analytics: viewAnalytics, report: viewReport, settings: viewSettings };
  main.innerHTML = (views[state.view] || viewDashboard)();
  main.style.animation = 'none';
  void main.offsetWidth;
  main.style.animation = '';
  document.querySelectorAll('.nav button[data-view]').forEach((b) => {
    const active = b.dataset.view === state.view || (state.view === 'detail' && b.dataset.view === 'products');
    b.classList.toggle('active', active);
  });
}

// ---------- bill upload ----------

function readBill(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read the file.'));
    if (file.type.startsWith('image/')) {
      reader.onload = () => {
        const img = new Image();
        img.onerror = () => reject(new Error('That image could not be opened.'));
        img.onload = () => {
          const scale = Math.min(1, 900 / Math.max(img.width, img.height));
          const canvas = document.createElement('canvas');
          canvas.width = Math.round(img.width * scale);
          canvas.height = Math.round(img.height * scale);
          canvas.getContext('2d').drawImage(img, 0, 0, canvas.width, canvas.height);
          resolve({ name: file.name, type: 'image/jpeg', dataUrl: canvas.toDataURL('image/jpeg', 0.7) });
        };
        img.src = reader.result;
      };
      reader.readAsDataURL(file);
    } else if (file.type === 'application/pdf') {
      if (file.size > 500 * 1024) return reject(new Error('PDF must be smaller than 500 KB.'));
      reader.onload = () => resolve({ name: file.name, type: file.type, dataUrl: reader.result });
      reader.readAsDataURL(file);
    } else {
      reject(new Error('Please upload an image or a PDF.'));
    }
  });
}

// ---------- form handlers ----------

function showErrors(form, errors) {
  form.querySelectorAll('[data-err]').forEach((el) => {
    el.textContent = errors[el.dataset.err] || '';
  });
}

function submitProduct(form) {
  const fd = Object.fromEntries(new FormData(form));
  const num = (v) => (v === '' || v === undefined ? 0 : Number(v));
  const str = (v) => (v || '').trim();
  const data = {
    name: str(fd.name),
    brand: str(fd.brand),
    category: fd.category || 'Other',
    room: fd.room || 'Other',
    purchaseDate: fd.purchaseDate,
    price: num(fd.price),
    store: str(fd.store),
    warrantyMonths: Number(fd.warrantyMonths),
    extendedWarrantyMonths: num(fd.extendedWarrantyMonths),
    serviceIntervalMonths: num(fd.serviceIntervalMonths),
    serialNumber: str(fd.serialNumber),
    serviceCenter: str(fd.serviceCenter),
    supportPhone: str(fd.supportPhone),
    supportEmail: str(fd.supportEmail),
    manualUrl: str(fd.manualUrl),
    notes: str(fd.notes),
  };
  const { valid, errors } = L.validateProduct(data, today());
  showErrors(form, errors);
  if (!valid) {
    toast('Please fix the highlighted fields.');
    return;
  }
  const existing = state.products.find((p) => p.id === state.editingId);
  if (existing) {
    const bill = state.pendingBill === undefined ? existing.bill : state.pendingBill;
    state.products = state.products.map((p) => (p.id === existing.id ? { ...existing, ...data, bill } : p));
    persist();
    toast('Product updated.');
    setView('detail', existing.id);
  } else {
    const product = { id: L.generateId('prd'), ...data, favorite: false, bill: state.pendingBill || null, repairs: [], claims: [], contactLog: [] };
    state.products = [...state.products, product];
    persist();
    toast('Product saved.');
    setView('detail', product.id);
  }
}

function updateSelected(fn) {
  state.products = state.products.map((p) => (p.id === state.selectedId ? fn(p) : p));
  persist();
  render();
}

function submitSettings(form) {
  const fd = Object.fromEntries(new FormData(form));
  const errors = {};
  for (const k of ['expiryAlertDays', 'serviceAlertDays']) {
    const n = Number(fd[k]);
    if (!Number.isInteger(n) || n < 1 || n > 365) errors[k] = 'Enter a whole number from 1 to 365.';
  }
  showErrors(form, errors);
  if (Object.keys(errors).length) return;
  state.settings = L.normalizeSettings(fd);
  saveSettings(state.settings);
  toast('Settings saved.');
  render();
}

// ---------- events ----------

document.addEventListener('click', (ev) => {
  const el = ev.target.closest('[data-action]');
  if (!el) return;
  const { action, id, view, tab, status } = el.dataset;
  switch (action) {
    case 'auth-mode': state.authMode = state.authMode === 'login' ? 'register' : 'login'; return render();
    case 'logout': C.logOut(); state.products = []; state.loaded = false; state.authMode = 'login'; syncedIds = new Set(); return render();
    case 'retry': return loadFromCloud();
    case 'email': return emailReminders();
    case 'nav': return setView(view);
    case 'open': return setView('detail', id);
    case 'tab': state.tab = tab; return render();
    case 'fav':
      state.products = state.products.map((p) => (p.id === id ? L.toggleFavorite(p) : p));
      persist();
      return render();
    case 'edit': state.editingId = id; state.view = 'add'; state.pendingBill = undefined; return render();
    case 'delete': {
      const p = state.products.find((x) => x.id === id);
      if (p && confirm(`Delete "${p.name}" and all its history? This cannot be undone.`)) {
        state.products = state.products.filter((x) => x.id !== id);
        persist();
        toast('Product deleted.');
        setView('products');
      }
      return;
    }
    case 'remove-bill': state.pendingBill = null; $('#bill-status').textContent = 'Bill will be removed when you save.'; return;
    case 'del-repair': return updateSelected((p) => L.deleteRepair(p, id));
    case 'del-log': return updateSelected((p) => ({ ...p, contactLog: (p.contactLog || []).filter((l) => l.id !== id) }));
    case 'log-service':
      return updateSelected((p) => L.addRepair(p, { date: today(), type: 'Service', description: 'Routine service', cost: 0 }));
    case 'claim-status':
      try { return updateSelected((p) => L.updateClaimStatus(p, id, status, today())); } catch (err) { return toast(err.message); }
    case 'toggle-theme': return applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
    case 'demo': state.products = [...state.products, ...L.demoProducts(today())]; persist(); toast('Sample data loaded.'); return render();
    case 'export-ics': {
      if (!state.products.length) return toast('Add a product first.');
      download('warrantywise-reminders.ics', L.generateICS(state.products, today()), 'text/calendar');
      return toast('Calendar file downloaded. Import it into Google Calendar or Outlook.');
    }
    case 'backup':
      download(`warrantywise-backup-${today()}.json`, L.createBackup(state.products, today()), 'application/json');
      return toast('Backup downloaded.');
    case 'restore': return $('#restore-file').click();
    case 'notify': return enableNotifications();
    case 'print': return window.print();
    case 'reset-settings':
      state.settings = { ...L.DEFAULT_SETTINGS };
      saveSettings(state.settings);
      toast('Settings reset.');
      return render();
  }
});

document.addEventListener('submit', (ev) => {
  ev.preventDefault();
  const form = ev.target;
  if (form.id === 'auth-form') return submitAuth(form);
  if (form.id === 'product-form') return submitProduct(form);
  if (form.id === 'settings-form') return submitSettings(form);
  if (form.id === 'repair-form') {
    const fd = Object.fromEntries(new FormData(form));
    try {
      const updated = L.addRepair(getSelected(), fd);
      updateSelected(() => updated);
      toast('Entry added.');
    } catch (err) {
      showErrors(form, { repair: err.message });
    }
  }
  if (form.id === 'claim-form') {
    try {
      const updated = L.addClaim(getSelected(), new FormData(form).get('issue'), today());
      updateSelected(() => updated);
      toast('Claim created as Draft.');
    } catch (err) {
      showErrors(form, { claim: err.message });
    }
  }
  if (form.id === 'log-form') {
    try {
      const updated = L.addContactLog(getSelected(), new FormData(form).get('note'), today());
      updateSelected(() => updated);
      toast('Note added.');
    } catch (err) {
      showErrors(form, { log: err.message });
    }
  }
});

document.addEventListener('input', (ev) => {
  if (ev.target.id === 'search') {
    state.query = ev.target.value;
    $('#grid').innerHTML = gridHtml();
  }
});

document.addEventListener('change', async (ev) => {
  const t = ev.target;
  const refresh = () => { $('#grid').innerHTML = gridHtml(); };
  if (t.id === 'filter-status') { state.status = t.value; refresh(); }
  if (t.id === 'filter-room') { state.room = t.value; refresh(); }
  if (t.id === 'sort-by') { state.sort = t.value; refresh(); }
  if (t.id === 'fav-only') { state.favoritesOnly = t.checked; refresh(); }
  if (t.id === 'group-room') { state.groupByRoom = t.checked; refresh(); }
  if (t.id === 'f-bill' && t.files[0]) {
    try {
      state.pendingBill = await readBill(t.files[0]);
      $('#bill-status').innerHTML = `Attached: ${e(state.pendingBill.name)} <button type="button" class="btn danger small" data-action="remove-bill">Remove</button>`;
      $('[data-err="bill"]').textContent = '';
    } catch (err) {
      t.value = '';
      $('[data-err="bill"]').textContent = err.message;
    }
  }
  if (t.id === 'restore-file' && t.files[0]) {
    const text = await t.files[0].text();
    const result = L.parseBackup(text);
    t.value = '';
    if (!result.ok) return toast(result.error);
    if (confirm(`Restore ${result.products.length} product(s)? This replaces your current data.`)) {
      state.products = result.products;
      persist();
      toast('Backup restored.');
      setView('dashboard');
    }
  }
});

// ---------- theme and notifications ----------

function applyTheme(theme) {
  document.documentElement.dataset.theme = theme;
  $('#theme-btn').textContent = theme === 'dark' ? '☀️' : '🌙';
  setTheme(theme);
}

async function enableNotifications() {
  if (!('Notification' in window)) return toast('This browser does not support notifications.');
  const perm = await Notification.requestPermission();
  if (perm === 'granted') {
    toast('Alerts enabled. You will be notified once a day when something is due.');
    maybeNotify();
  } else {
    toast('Notification permission was not granted.');
  }
}

function maybeNotify() {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  const t = today();
  if (getLastNotified() === t) return;
  const c = cfg();
  const events = L.upcomingEvents(state.products, t, 365).filter((ev) => ev.days <= (ev.type === 'service' ? c.serviceAlertDays : c.expiryAlertDays));
  if (!events.length) return;
  new Notification('WarrantyWise reminder', {
    body: events.slice(0, 3).map((ev) => `${ev.type === 'warranty' ? 'Warranty' : 'Service'}: ${ev.productName} ${L.describeDays(ev.days)}`).join('\n'),
  });
  setLastNotified(t);
}

// ---------- start ----------

applyTheme(getTheme());
if (C.currentUser() && C.isConfigured()) loadFromCloud();
else render();
