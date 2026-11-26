// WarrantyWise core logic: pure functions, no DOM, fully testable with Node.

export const DAY_MS = 86400000;
export const EXPIRY_ALERT_DAYS = 30;
export const SERVICE_ALERT_DAYS = 14;

export const DEFAULT_SETTINGS = { expiryAlertDays: EXPIRY_ALERT_DAYS, serviceAlertDays: SERVICE_ALERT_DAYS };

export const ROOMS = ['Kitchen', 'Living Room', 'Bedroom', 'Bathroom', 'Study / Office', 'Garage', 'Other'];

export const CATEGORY_ICONS = {
  'Mobile & Tablet': '📱',
  'Laptop & Computer': '💻',
  'TV & Audio': '📺',
  'Kitchen Appliance': '🍳',
  'Home Appliance': '🧺',
  'Air Conditioner': '❄️',
  Vehicle: '🚗',
  Furniture: '🛋️',
  Other: '📦',
};

export const CATEGORIES = [
  'Mobile & Tablet',
  'Laptop & Computer',
  'TV & Audio',
  'Kitchen Appliance',
  'Home Appliance',
  'Air Conditioner',
  'Vehicle',
  'Furniture',
  'Other',
];

export const CLAIM_STATUSES = ['Draft', 'Submitted', 'In Review', 'Approved', 'Rejected', 'Resolved'];

const CLAIM_FLOW = {
  Draft: ['Submitted'],
  Submitted: ['In Review', 'Rejected'],
  'In Review': ['Approved', 'Rejected'],
  Approved: ['Resolved'],
  Rejected: ['Submitted'], // appeal
  Resolved: [],
};

// ---------- Dates ----------

export function parseISO(s) {
  if (typeof s !== 'string') return null;
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return null;
  const y = +m[1], mo = +m[2], d = +m[3];
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return dt;
}

export function toISO(dt) {
  return dt.toISOString().slice(0, 10);
}

export function todayISO() {
  const n = new Date();
  const p = (x) => String(x).padStart(2, '0');
  return `${n.getFullYear()}-${p(n.getMonth() + 1)}-${p(n.getDate())}`;
}

export function addDays(iso, days) {
  const dt = parseISO(iso);
  if (!dt || !Number.isFinite(days)) return null;
  return toISO(new Date(dt.getTime() + days * DAY_MS));
}

// Adds calendar months, clamping to the last day of the month (Jan 31 + 1 month = Feb 28/29).
export function addMonths(iso, months) {
  const dt = parseISO(iso);
  if (!dt || !Number.isFinite(months)) return null;
  const total = dt.getUTCMonth() + Math.trunc(months);
  const ty = dt.getUTCFullYear() + Math.floor(total / 12);
  const tm = ((total % 12) + 12) % 12;
  const lastDay = new Date(Date.UTC(ty, tm + 1, 0)).getUTCDate();
  return toISO(new Date(Date.UTC(ty, tm, Math.min(dt.getUTCDate(), lastDay))));
}

export function daysBetween(fromISO, toISOStr) {
  const a = parseISO(fromISO);
  const b = parseISO(toISOStr);
  if (!a || !b) return null;
  return Math.round((b.getTime() - a.getTime()) / DAY_MS);
}

// ---------- Warranty ----------

export function warrantyEndDate(p) {
  const months = (Number(p.warrantyMonths) || 0) + (Number(p.extendedWarrantyMonths) || 0);
  return addMonths(p.purchaseDate, months);
}

export function warrantyDaysLeft(p, today) {
  const end = warrantyEndDate(p);
  return end ? daysBetween(today, end) : null;
}

// 'active' | 'expiring' (<= 30 days left) | 'expired' | 'unknown'
export function warrantyStatus(p, today, cfg = DEFAULT_SETTINGS) {
  const days = warrantyDaysLeft(p, today);
  if (days === null) return 'unknown';
  if (days < 0) return 'expired';
  if (days <= (cfg.expiryAlertDays ?? EXPIRY_ALERT_DAYS)) return 'expiring';
  return 'active';
}

// ---------- Service ----------

export function lastServiceDate(p) {
  const dates = (p.repairs || [])
    .filter((r) => r.type === 'Service' && parseISO(r.date))
    .map((r) => r.date)
    .sort();
  return dates.length ? dates[dates.length - 1] : null;
}

export function nextServiceDate(p) {
  const interval = Number(p.serviceIntervalMonths);
  if (!(interval > 0)) return null;
  const base = lastServiceDate(p) || p.purchaseDate;
  return addMonths(base, interval);
}

// 'none' | 'ok' | 'due-soon' (<= 14 days) | 'overdue'
export function serviceStatus(p, today, cfg = DEFAULT_SETTINGS) {
  const next = nextServiceDate(p);
  if (!next) return 'none';
  const days = daysBetween(today, next);
  if (days < 0) return 'overdue';
  if (days <= (cfg.serviceAlertDays ?? SERVICE_ALERT_DAYS)) return 'due-soon';
  return 'ok';
}

// ---------- Validation ----------

export function validateProduct(p, today) {
  const errors = {};
  if (!p || typeof p.name !== 'string' || !p.name.trim()) errors.name = 'Product name is required.';
  if (!parseISO(p && p.purchaseDate)) errors.purchaseDate = 'Enter a valid purchase date.';
  else if (today && p.purchaseDate > today) errors.purchaseDate = 'Purchase date cannot be in the future.';
  const w = Number(p && p.warrantyMonths);
  if (!Number.isInteger(w) || w < 1 || w > 240) errors.warrantyMonths = 'Warranty must be 1 to 240 months.';
  const ext = p && p.extendedWarrantyMonths !== undefined && p.extendedWarrantyMonths !== '' ? Number(p.extendedWarrantyMonths) : 0;
  if (!Number.isInteger(ext) || ext < 0 || ext > 240) errors.extendedWarrantyMonths = 'Extended warranty must be 0 to 240 months.';
  const svc = p && p.serviceIntervalMonths !== undefined && p.serviceIntervalMonths !== '' ? Number(p.serviceIntervalMonths) : 0;
  if (!Number.isInteger(svc) || svc < 0 || svc > 120) errors.serviceIntervalMonths = 'Service interval must be 0 to 120 months.';
  const price = p && p.price !== undefined && p.price !== '' ? Number(p.price) : 0;
  if (!Number.isFinite(price) || price < 0) errors.price = 'Price must be zero or more.';
  if (p && p.supportPhone && !isValidPhone(p.supportPhone)) errors.supportPhone = 'Enter a valid phone number.';
  if (p && p.supportEmail && !isValidEmail(p.supportEmail)) errors.supportEmail = 'Enter a valid email address.';
  if (p && p.manualUrl && !safeUrl(p.manualUrl)) errors.manualUrl = 'Enter a valid link starting with http:// or https://';
  if (p && p.room && !ROOMS.includes(p.room)) errors.room = 'Choose a room from the list.';
  return { valid: Object.keys(errors).length === 0, errors };
}

// ---------- Support contacts (service center, helpline, manual) ----------

export function isValidPhone(v) {
  const s = String(v || '').trim();
  return /^\+?\(?\d[\d\s\-()]{5,18}$/.test(s) && s.replace(/\D/g, '').length >= 6;
}

export function isValidEmail(v) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(v || '').trim());
}

// Returns a clean http(s) URL, or null. Blocks javascript: and data: links.
export function safeUrl(v) {
  try {
    const u = new URL(String(v || '').trim());
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : null;
  } catch {
    return null;
  }
}

export function telHref(phone) {
  return isValidPhone(phone) ? 'tel:' + String(phone).replace(/[^\d+]/g, '') : null;
}

export function hasSupportInfo(p) {
  return Boolean(p.serviceCenter || p.supportPhone || p.supportEmail || safeUrl(p.manualUrl));
}

// Contact attempts are tracked per product so you can show a support log during a claim.
export function addContactLog(product, note, today) {
  if (!note || !String(note).trim()) throw new Error('Note is required');
  const entry = { id: generateId('log'), date: today, note: String(note).trim() };
  return { ...product, contactLog: [...(product.contactLog || []), entry] };
}

// ---------- Repairs ----------

let idCounter = 0;
export function generateId(prefix = 'id') {
  idCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${idCounter}_${Math.random().toString(36).slice(2, 6)}`;
}

export function addRepair(product, repair) {
  const type = repair.type === 'Service' ? 'Service' : 'Repair';
  if (!parseISO(repair.date)) throw new Error('Invalid repair date');
  if (!repair.description || !String(repair.description).trim()) throw new Error('Description is required');
  const cost = Number(repair.cost) || 0;
  if (cost < 0) throw new Error('Cost cannot be negative');
  const entry = { id: generateId('rep'), date: repair.date, type, description: String(repair.description).trim(), cost };
  return { ...product, repairs: [...(product.repairs || []), entry] };
}

export function deleteRepair(product, repairId) {
  return { ...product, repairs: (product.repairs || []).filter((r) => r.id !== repairId) };
}

export function totalRepairCost(product) {
  return (product.repairs || []).reduce((sum, r) => sum + (Number(r.cost) || 0), 0);
}

// Total cost of ownership = purchase price + money spent on repairs/services.
export function costOfOwnership(product) {
  return (Number(product.price) || 0) + totalRepairCost(product);
}

// ---------- Claims ----------

export function canTransition(from, to) {
  return (CLAIM_FLOW[from] || []).includes(to);
}

export function nextClaimStatuses(from) {
  return [...(CLAIM_FLOW[from] || [])];
}

export function addClaim(product, issue, today) {
  if (!issue || !String(issue).trim()) throw new Error('Issue description is required');
  const claim = {
    id: generateId('clm'),
    issue: String(issue).trim(),
    status: 'Draft',
    dateFiled: today,
    history: [{ status: 'Draft', date: today }],
  };
  return { ...product, claims: [...(product.claims || []), claim] };
}

export function updateClaimStatus(product, claimId, newStatus, today) {
  const claim = (product.claims || []).find((c) => c.id === claimId);
  if (!claim) throw new Error('Claim not found');
  if (!canTransition(claim.status, newStatus)) {
    throw new Error(`Cannot move a claim from ${claim.status} to ${newStatus}`);
  }
  const updated = { ...claim, status: newStatus, history: [...claim.history, { status: newStatus, date: today }] };
  return { ...product, claims: product.claims.map((c) => (c.id === claimId ? updated : c)) };
}

// UNIQUE FEATURE: checklist telling the user whether they are ready to file a claim.
export function claimReadiness(product, today) {
  const status = warrantyStatus(product, today);
  const items = [
    { key: 'warranty', label: 'Warranty is still valid', ok: status === 'active' || status === 'expiring' },
    { key: 'bill', label: 'Purchase bill is attached', ok: Boolean(product.bill && product.bill.dataUrl) },
    { key: 'serial', label: 'Serial number is recorded', ok: Boolean(product.serialNumber && product.serialNumber.trim()) },
    { key: 'store', label: 'Store or seller is recorded', ok: Boolean(product.store && product.store.trim()) },
  ];
  return { items, ready: items.every((i) => i.ok), missing: items.filter((i) => !i.ok).map((i) => i.label) };
}

// ---------- Health score (UNIQUE FEATURE) ----------
// 0 to 100: 60 points for warranty time left, 30 for service upkeep, 10 for having the bill saved.

export function healthScore(p, today, cfg = DEFAULT_SETTINGS) {
  const days = warrantyDaysLeft(p, today);
  let warranty = 0;
  if (days !== null && days >= 0) warranty = days >= 180 ? 60 : Math.round((days / 180) * 60);
  const svc = serviceStatus(p, today, cfg);
  const service = svc === 'overdue' ? 0 : svc === 'due-soon' ? 15 : 30;
  const docs = p.bill && p.bill.dataUrl ? 10 : 0;
  return warranty + service + docs;
}

export function healthLabel(score) {
  if (score >= 80) return 'Excellent';
  if (score >= 55) return 'Good';
  if (score >= 30) return 'Needs attention';
  return 'At risk';
}

// ---------- Search, sort, summary ----------

export function searchFilter(products, { query = '', status = 'all', room = 'all', favoritesOnly = false } = {}, today, cfg = DEFAULT_SETTINGS) {
  const q = query.trim().toLowerCase();
  return products.filter((p) => {
    if (status !== 'all' && warrantyStatus(p, today, cfg) !== status) return false;
    if (room !== 'all' && (p.room || 'Other') !== room) return false;
    if (favoritesOnly && !p.favorite) return false;
    if (!q) return true;
    return [p.name, p.brand, p.category, p.store, p.serialNumber, p.room].some((v) => String(v || '').toLowerCase().includes(q));
  });
}

// Favorites (pinned products) always come first, then the chosen order.
export function sortProducts(products, by = 'expiry') {
  const list = [...products];
  let cmp;
  if (by === 'name') cmp = (a, b) => a.name.localeCompare(b.name);
  else if (by === 'price') cmp = (a, b) => (Number(b.price) || 0) - (Number(a.price) || 0);
  else cmp = (a, b) => (warrantyEndDate(a) || '9999').localeCompare(warrantyEndDate(b) || '9999');
  return list.sort((a, b) => Number(Boolean(b.favorite)) - Number(Boolean(a.favorite)) || cmp(a, b));
}

export function toggleFavorite(product) {
  return { ...product, favorite: !product.favorite };
}

// Group products by room, in the order of ROOMS. Rooms without products are omitted.
export function groupByRoom(products) {
  const groups = new Map(ROOMS.map((r) => [r, []]));
  for (const p of products) {
    const room = ROOMS.includes(p.room) ? p.room : 'Other';
    groups.get(room).push(p);
  }
  return [...groups].filter(([, list]) => list.length).map(([room, list]) => ({ room, products: list }));
}

export function summarize(products, today, cfg = DEFAULT_SETTINGS) {
  const s = { total: 0, active: 0, expiring: 0, expired: 0, serviceAttention: 0, openClaims: 0, totalValue: 0, totalRepairCost: 0, avgHealth: 0 };
  let healthSum = 0;
  for (const p of products) {
    s.total += 1;
    const ws = warrantyStatus(p, today, cfg);
    if (ws === 'active') s.active += 1;
    if (ws === 'expiring') s.expiring += 1;
    if (ws === 'expired') s.expired += 1;
    const ss = serviceStatus(p, today, cfg);
    if (ss === 'overdue' || ss === 'due-soon') s.serviceAttention += 1;
    s.openClaims += (p.claims || []).filter((c) => !['Resolved', 'Rejected'].includes(c.status)).length;
    s.totalValue += Number(p.price) || 0;
    s.totalRepairCost += totalRepairCost(p);
    healthSum += healthScore(p, today, cfg);
  }
  s.favorites = products.filter((p) => p.favorite).length;
  s.avgHealth = s.total ? Math.round(healthSum / s.total) : 0;
  return s;
}

// Upcoming warranty expiries and service dates (including overdue services), soonest first.
export function upcomingEvents(products, today, withinDays = 90) {
  const events = [];
  for (const p of products) {
    const end = warrantyEndDate(p);
    if (end) {
      const d = daysBetween(today, end);
      if (d >= 0 && d <= withinDays) events.push({ productId: p.id, productName: p.name, type: 'warranty', date: end, days: d });
    }
    const next = nextServiceDate(p);
    if (next) {
      const d = daysBetween(today, next);
      if (d <= withinDays) events.push({ productId: p.id, productName: p.name, type: 'service', date: next, days: d });
    }
  }
  return events.sort((a, b) => a.date.localeCompare(b.date));
}

// ---------- Calendar export (UNIQUE FEATURE) ----------

function icsEscape(text) {
  return String(text).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');
}

export function generateICS(products, today) {
  const stamp = today.replace(/-/g, '') + 'T000000Z';
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//WarrantyWise//EN', 'CALSCALE:GREGORIAN'];
  const add = (uid, date, title) => {
    const start = date.replace(/-/g, '');
    const end = addDays(date, 1).replace(/-/g, '');
    lines.push(
      'BEGIN:VEVENT',
      `UID:${uid}@warrantywise`,
      `DTSTAMP:${stamp}`,
      `DTSTART;VALUE=DATE:${start}`,
      `DTEND;VALUE=DATE:${end}`,
      `SUMMARY:${icsEscape(title)}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      `DESCRIPTION:${icsEscape(title)}`,
      'TRIGGER:-P7D',
      'END:VALARM',
      'END:VEVENT'
    );
  };
  for (const p of products) {
    const end = warrantyEndDate(p);
    if (end && end >= today) add(`${p.id}-warranty`, end, `Warranty expires: ${p.name}`);
    const next = nextServiceDate(p);
    if (next && next >= today) add(`${p.id}-service`, next, `Service due: ${p.name}`);
  }
  lines.push('END:VCALENDAR');
  return lines.join('\r\n') + '\r\n';
}

// ---------- Backup and restore ----------

export function createBackup(products, today) {
  return JSON.stringify({ app: 'WarrantyWise', version: 1, exportedOn: today, products }, null, 2);
}

export function parseBackup(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    return { ok: false, error: 'File is not valid JSON.' };
  }
  if (!data || data.app !== 'WarrantyWise' || !Array.isArray(data.products)) {
    return { ok: false, error: 'This is not a WarrantyWise backup file.' };
  }
  const bad = data.products.find((p) => !p || typeof p.id !== 'string' || typeof p.name !== 'string');
  if (bad !== undefined) return { ok: false, error: 'Backup contains an invalid product entry.' };
  return { ok: true, products: data.products };
}

// ---------- Misc helpers ----------

export function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatCurrency(n) {
  return '₹' + (Number(n) || 0).toLocaleString('en-IN');
}

export function describeDays(days) {
  if (days === null || days === undefined) return 'Unknown';
  if (days < 0) return `${Math.abs(days)} day${Math.abs(days) === 1 ? '' : 's'} ago`;
  if (days === 0) return 'Today';
  if (days === 1) return 'Tomorrow';
  return `in ${days} days`;
}

// ---------- Reminder settings ----------

export function normalizeSettings(input) {
  const clamp = (v, fallback) => {
    const n = Math.trunc(Number(v));
    return Number.isFinite(n) && n >= 1 && n <= 365 ? n : fallback;
  };
  const s = input || {};
  return {
    expiryAlertDays: clamp(s.expiryAlertDays, EXPIRY_ALERT_DAYS),
    serviceAlertDays: clamp(s.serviceAlertDays, SERVICE_ALERT_DAYS),
  };
}

// ---------- Analytics (charts) ----------

// Money tied up in each category, largest first.
export function spendByCategory(products) {
  const map = new Map();
  for (const p of products) {
    const c = p.category || 'Other';
    const row = map.get(c) || { category: c, value: 0, count: 0 };
    row.value += Number(p.price) || 0;
    row.count += 1;
    map.set(c, row);
  }
  return [...map.values()].sort((a, b) => b.value - a.value || a.category.localeCompare(b.category));
}

// Repair and service spend per product (only products with spend), largest first.
export function repairSpendByProduct(products) {
  return products
    .map((p) => ({ id: p.id, name: p.name, value: totalRepairCost(p), count: (p.repairs || []).length }))
    .filter((r) => r.value > 0)
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name));
}

// Number of warranties ending in each of the next `months` months (starting with the current one).
export function expiryTimeline(products, today, months = 12) {
  const start = today.slice(0, 7);
  const buckets = [];
  for (let i = 0; i < months; i++) buckets.push({ month: addMonths(start + '-01', i).slice(0, 7), count: 0 });
  for (const p of products) {
    const end = warrantyEndDate(p);
    if (!end || end < today) continue;
    const b = buckets.find((x) => x.month === end.slice(0, 7));
    if (b) b.count += 1;
  }
  return buckets;
}

export function statusBreakdown(products, today, cfg = DEFAULT_SETTINGS) {
  const out = { active: 0, expiring: 0, expired: 0, unknown: 0 };
  for (const p of products) out[warrantyStatus(p, today, cfg)] += 1;
  return out;
}

// ---------- Printable report ----------

export function reportRows(products, today, cfg = DEFAULT_SETTINGS) {
  // Strictly soonest expiry first (no favorites pinning in a printed report).
  const byExpiry = [...products].sort((a, b) => (warrantyEndDate(a) || '9999').localeCompare(warrantyEndDate(b) || '9999'));
  return byExpiry.map((p) => ({
    id: p.id,
    name: p.name,
    brand: p.brand || '',
    room: p.room || 'Other',
    purchaseDate: p.purchaseDate,
    warrantyEnd: warrantyEndDate(p) || '',
    daysLeft: warrantyDaysLeft(p, today),
    status: warrantyStatus(p, today, cfg),
    nextService: nextServiceDate(p) || '',
    price: Number(p.price) || 0,
    repairCost: totalRepairCost(p),
    repairs: (p.repairs || []).length,
    claims: (p.claims || []).length,
    health: healthScore(p, today, cfg),
  }));
}

// Sample data (dates are relative to today) so the app can be explored instantly.
export function demoProducts(today) {
  const mk = (name, brand, category, daysAgo, price, warrantyMonths, serviceIntervalMonths, extra = {}) => ({
    id: generateId('prd'),
    name,
    brand,
    category,
    purchaseDate: addDays(today, -daysAgo),
    price,
    store: extra.store || 'Croma',
    warrantyMonths,
    extendedWarrantyMonths: 0,
    serviceIntervalMonths,
    serialNumber: extra.serialNumber || '',
    room: extra.room || 'Other',
    favorite: Boolean(extra.favorite),
    serviceCenter: extra.serviceCenter || '',
    supportPhone: extra.supportPhone || '',
    supportEmail: extra.supportEmail || '',
    manualUrl: extra.manualUrl || '',
    contactLog: [],
    notes: '',
    bill: null,
    repairs: [],
    claims: [],
  });
  const fridge = mk('Double Door Refrigerator', 'Samsung', 'Home Appliance', 350, 38999, 12, 12, { serialNumber: 'SMG-RF-90231', room: 'Kitchen', favorite: true, serviceCenter: 'Samsung Service Center, MG Road', supportPhone: '1800 40 7267864', manualUrl: 'https://www.samsung.com/in/support/' });
  const laptop = mk('Laptop 15"', 'Lenovo', 'Laptop & Computer', 120, 64990, 24, 0, { serialNumber: 'LNV-5521-ZX', room: 'Study / Office', supportPhone: '1800 419 7555', supportEmail: 'support@example.com' });
  const phone = mk('Smartphone', 'OnePlus', 'Mobile & Tablet', 800, 27999, 12, 0, { store: 'Amazon', room: 'Bedroom' });
  const ac = mk('1.5 Ton Split AC', 'Daikin', 'Air Conditioner', 200, 42500, 36, 6, { store: 'Reliance Digital', serialNumber: 'DKN-AC-7712', room: 'Bedroom', serviceCenter: 'Daikin Care, Sector 12', supportPhone: '1800 120 5100' });
  return [fridge, laptop, phone, ac];
}
