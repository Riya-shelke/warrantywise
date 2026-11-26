import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as L from '../js/logic.js';

const T = '2026-11-25';
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const read = (f) => readFileSync(join(root, f), 'utf8');

const base = (over = {}) => ({
  id: 'p1',
  name: 'Test TV',
  brand: 'Sony',
  category: 'TV & Audio',
  room: 'Living Room',
  purchaseDate: '2026-06-01',
  price: 50000,
  store: 'Croma',
  warrantyMonths: 12,
  extendedWarrantyMonths: 0,
  serviceIntervalMonths: 0,
  serialNumber: 'SN123',
  bill: null,
  repairs: [],
  claims: [],
  ...over,
});

describe('Support contacts', () => {
  it('FT01 isValidPhone accepts real numbers and rejects junk', () => {
    for (const ok of ['1800 123 4567', '+91 98765-43210', '(022) 2345 6789']) assert.equal(L.isValidPhone(ok), true, ok);
    for (const bad of ['abc', '12', '', null, '++91', '12-34']) assert.equal(L.isValidPhone(bad), false, String(bad));
  });
  it('FT02 isValidEmail', () => {
    assert.equal(L.isValidEmail('help@brand.co.in'), true);
    for (const bad of ['help@', 'help.brand.com', 'a b@c.com', '', null]) assert.equal(L.isValidEmail(bad), false, String(bad));
  });
  it('FT03 safeUrl only allows http and https links', () => {
    assert.equal(L.safeUrl('https://www.samsung.com/in/support/'), 'https://www.samsung.com/in/support/');
    for (const bad of ['javascript:alert(1)', 'data:text/html,<b>x</b>', 'not a url', '', null, 'ftp://x.com']) {
      assert.equal(L.safeUrl(bad), null, String(bad));
    }
  });
  it('FT04 telHref builds a clean tel: link', () => {
    assert.equal(L.telHref('+91 98765-43210'), 'tel:+919876543210');
    assert.equal(L.telHref('1800 123 4567'), 'tel:18001234567');
    assert.equal(L.telHref('nope'), null);
  });
  it('FT05 validateProduct flags bad contact details and unknown rooms', () => {
    const r = L.validateProduct(base({ supportPhone: 'abc', supportEmail: 'x', manualUrl: 'javascript:alert(1)', room: 'Garden' }), T);
    assert.equal(r.valid, false);
    for (const k of ['supportPhone', 'supportEmail', 'manualUrl', 'room']) assert.ok(r.errors[k], k);
  });
  it('FT06 validateProduct accepts valid or empty contact details', () => {
    assert.equal(L.validateProduct(base({ supportPhone: '1800 123 4567', supportEmail: 'a@b.com', manualUrl: 'https://b.com' }), T).valid, true);
    assert.equal(L.validateProduct(base({ supportPhone: '', supportEmail: '', manualUrl: '' }), T).valid, true);
  });
  it('FT07 hasSupportInfo', () => {
    assert.equal(L.hasSupportInfo(base()), false);
    assert.equal(L.hasSupportInfo(base({ supportPhone: '1800 123 4567' })), true);
    assert.equal(L.hasSupportInfo(base({ manualUrl: 'javascript:x' })), false);
  });
  it('FT08 addContactLog appends without mutating and validates the note', () => {
    const p = base();
    const out = L.addContactLog(p, '  Called, ticket 4521  ', T);
    assert.equal(p.contactLog, undefined);
    assert.equal(out.contactLog.length, 1);
    assert.equal(out.contactLog[0].note, 'Called, ticket 4521');
    assert.equal(out.contactLog[0].date, T);
    assert.throws(() => L.addContactLog(p, '   ', T), /required/i);
  });
  it('FT09 contact log ids are unique', () => {
    let p = base();
    p = L.addContactLog(p, 'one', T);
    p = L.addContactLog(p, 'two', T);
    assert.notEqual(p.contactLog[0].id, p.contactLog[1].id);
  });
});

describe('Reminder lead-time settings', () => {
  it('FT10 defaults are 30 and 14 days', () => {
    assert.deepEqual(L.DEFAULT_SETTINGS, { expiryAlertDays: 30, serviceAlertDays: 14 });
    assert.deepEqual(L.normalizeSettings(null), { expiryAlertDays: 30, serviceAlertDays: 14 });
  });
  it('FT11 normalizeSettings accepts valid values and falls back on bad ones', () => {
    assert.deepEqual(L.normalizeSettings({ expiryAlertDays: '45', serviceAlertDays: 7 }), { expiryAlertDays: 45, serviceAlertDays: 7 });
    assert.deepEqual(L.normalizeSettings({ expiryAlertDays: 0, serviceAlertDays: 400 }), L.DEFAULT_SETTINGS);
    assert.deepEqual(L.normalizeSettings({ expiryAlertDays: 'x', serviceAlertDays: -2 }), L.DEFAULT_SETTINGS);
    assert.equal(L.normalizeSettings({ expiryAlertDays: 10.7 }).expiryAlertDays, 10);
  });
  it('FT12 a longer expiry window turns "active" into "expiring"', () => {
    const p = base({ purchaseDate: '2026-01-09', warrantyMonths: 12 }); // ends 2027-01-09, 45 days away
    assert.equal(L.warrantyStatus(p, T), 'active');
    assert.equal(L.warrantyStatus(p, T, { expiryAlertDays: 60 }), 'expiring');
    assert.equal(L.warrantyStatus(p, T, { expiryAlertDays: 44 }), 'active');
    assert.equal(L.warrantyStatus(p, T, { expiryAlertDays: 45 }), 'expiring');
  });
  it('FT13 a shorter service window turns "due-soon" into "ok"', () => {
    const p = base({ purchaseDate: '2026-05-30', serviceIntervalMonths: 6 }); // next 2026-11-30, 5 days
    assert.equal(L.serviceStatus(p, T), 'due-soon');
    assert.equal(L.serviceStatus(p, T, { serviceAlertDays: 3 }), 'ok');
    assert.equal(L.serviceStatus(p, T, { serviceAlertDays: 5 }), 'due-soon');
  });
  it('FT14 summarize respects the settings', () => {
    const demo = L.demoProducts(T);
    const dflt = L.summarize(demo, T);
    assert.deepEqual([dflt.active, dflt.expiring, dflt.expired], [2, 1, 1]);
    const tight = L.summarize(demo, T, { expiryAlertDays: 10, serviceAlertDays: 14 });
    assert.deepEqual([tight.active, tight.expiring, tight.expired], [3, 0, 1]);
  });
  it('FT15 health score uses the service window', () => {
    const p = base({ purchaseDate: '2026-05-30', warrantyMonths: 36, serviceIntervalMonths: 6 });
    assert.equal(L.healthScore(p, T), 75); // 60 warranty + 15 service due soon + 0 bill
    assert.equal(L.healthScore(p, T, { serviceAlertDays: 3 }), 90);
  });
});

describe('Rooms and favorites', () => {
  it('FT16 searchFilter by room, favorites and room name text', () => {
    const demo = L.demoProducts(T);
    assert.equal(L.searchFilter(demo, { room: 'Bedroom' }, T).length, 2);
    assert.equal(L.searchFilter(demo, { room: 'all' }, T).length, 4);
    assert.equal(L.searchFilter(demo, { favoritesOnly: true }, T).length, 1);
    assert.equal(L.searchFilter(demo, { query: 'kitchen' }, T).length, 1);
    assert.equal(L.searchFilter(demo, { room: 'Garage' }, T).length, 0);
  });
  it('FT17 sortProducts keeps favorites first', () => {
    const demo = L.demoProducts(T); // fridge is the favorite
    assert.equal(L.sortProducts(demo, 'name')[0].name, 'Double Door Refrigerator');
    assert.equal(L.sortProducts(demo, 'price')[0].name, 'Double Door Refrigerator');
    const noFav = demo.map((p) => ({ ...p, favorite: false }));
    assert.equal(L.sortProducts(noFav, 'price')[0].name, 'Laptop 15"');
  });
  it('FT18 toggleFavorite flips the flag without mutating', () => {
    const p = base();
    const on = L.toggleFavorite(p);
    assert.equal(on.favorite, true);
    assert.equal(Boolean(p.favorite), false);
    assert.equal(L.toggleFavorite(on).favorite, false);
  });
  it('FT19 groupByRoom follows ROOMS order and sends unknown rooms to Other', () => {
    const groups = L.groupByRoom([...L.demoProducts(T), base({ id: 'x', room: 'Attic' }), base({ id: 'y', room: undefined })]);
    assert.deepEqual(groups.map((g) => g.room), ['Kitchen', 'Bedroom', 'Study / Office', 'Other']);
    assert.equal(groups.find((g) => g.room === 'Bedroom').products.length, 2);
    assert.equal(groups.find((g) => g.room === 'Other').products.length, 2);
  });
  it('FT20 summarize counts favorites', () => {
    assert.equal(L.summarize(L.demoProducts(T), T).favorites, 1);
  });
});

describe('Analytics', () => {
  it('FT21 spendByCategory totals and sorts largest first', () => {
    const rows = L.spendByCategory(L.demoProducts(T));
    assert.deepEqual(rows.map((r) => r.category), ['Laptop & Computer', 'Air Conditioner', 'Home Appliance', 'Mobile & Tablet']);
    assert.equal(rows[0].value, 64990);
    const merged = L.spendByCategory([base({ price: 100 }), base({ id: 'b', price: 250 })]);
    assert.deepEqual(merged, [{ category: 'TV & Audio', value: 350, count: 2 }]);
  });
  it('FT22 repairSpendByProduct ignores products with no spend and sorts', () => {
    let a = L.addRepair(base({ id: 'a', name: 'A' }), { date: '2026-07-01', description: 'x', cost: 200 });
    let b = L.addRepair(base({ id: 'b', name: 'B' }), { date: '2026-07-01', description: 'x', cost: 900 });
    const c = base({ id: 'c', name: 'C' });
    const rows = L.repairSpendByProduct([a, b, c]);
    assert.deepEqual(rows.map((r) => [r.name, r.value]), [['B', 900], ['A', 200]]);
    assert.deepEqual(L.repairSpendByProduct([c]), []);
  });
  it('FT23 expiryTimeline has 12 consecutive months starting this month', () => {
    const tl = L.expiryTimeline([], T, 12);
    assert.equal(tl.length, 12);
    assert.equal(tl[0].month, '2026-11');
    assert.equal(tl[1].month, '2026-12');
    assert.equal(tl[2].month, '2027-01');
    assert.equal(tl[11].month, '2027-10');
    assert.ok(tl.every((b) => b.count === 0));
  });
  it('FT24 expiryTimeline puts warranties in the right month and skips expired ones', () => {
    const tl = L.expiryTimeline(L.demoProducts(T), T, 12);
    assert.equal(tl.find((b) => b.month === '2026-12').count, 1); // fridge ends 2026-12-10
    assert.equal(tl.reduce((s, b) => s + b.count, 0), 1);
  });
  it('FT25 expiryTimeline counts a warranty ending today but not yesterday', () => {
    const today = base({ id: 't', purchaseDate: '2025-11-25', warrantyMonths: 12 }); // ends 2026-11-25
    const yesterday = base({ id: 'y', purchaseDate: '2025-11-24', warrantyMonths: 12 }); // ends 2026-11-24
    assert.equal(L.expiryTimeline([today, yesterday], T, 12)[0].count, 1);
  });
  it('FT26 statusBreakdown', () => {
    assert.deepEqual(L.statusBreakdown(L.demoProducts(T), T), { active: 2, expiring: 1, expired: 1, unknown: 0 });
    assert.equal(L.statusBreakdown([base({ purchaseDate: 'bad' })], T).unknown, 1);
  });
});

describe('Printable report', () => {
  it('FT27 reportRows lists every product, soonest expiry first', () => {
    const rows = L.reportRows(L.demoProducts(T), T);
    assert.equal(rows.length, 4);
    assert.equal(rows[0].name, 'Smartphone');
    assert.equal(rows[0].status, 'expired');
    assert.ok(rows[0].daysLeft < 0);
    assert.ok(rows.every((r, i) => i === 0 || r.warrantyEnd >= rows[i - 1].warrantyEnd));
  });
  it('FT28 reportRows carries money, counts and health', () => {
    let p = L.addRepair(base({ price: 1000 }), { date: '2026-07-01', description: 'x', cost: 300 });
    p = L.addClaim(p, 'Broken', T);
    const [r] = L.reportRows([p], T);
    assert.equal(r.price, 1000);
    assert.equal(r.repairCost, 300);
    assert.equal(r.repairs, 1);
    assert.equal(r.claims, 1);
    assert.equal(typeof r.health, 'number');
    assert.equal(r.room, 'Living Room');
  });
  it('FT29 reportRows handles an empty list', () => {
    assert.deepEqual(L.reportRows([], T), []);
  });
});

describe('Data and project structure', () => {
  it('FT30 every category has an icon and Other is a room', () => {
    for (const c of L.CATEGORIES) assert.ok(L.CATEGORY_ICONS[c], c);
    assert.ok(L.ROOMS.includes('Other'));
  });
  it('FT31 sample data includes rooms, a favorite and support contacts', () => {
    const demo = L.demoProducts(T);
    assert.ok(demo.every((p) => L.ROOMS.includes(p.room)));
    assert.ok(demo.some((p) => p.favorite));
    assert.ok(demo.filter(L.hasSupportInfo).length >= 3);
  });
  it('FT32 every nav view in index.html has a matching view in app.js', () => {
    const html = read('index.html');
    const app = read('js/app.js');
    const views = [...html.matchAll(/data-view="(\w+)"/g)].map((m) => m[1]);
    assert.ok(views.length >= 6);
    for (const v of views) assert.match(app, new RegExp(`\\b${v}:\\s*view`), v);
  });
  it('FT33 every data-action used in the UI is handled by a click case or form', () => {
    const app = read('js/app.js');
    const html = read('index.html');
    const used = new Set([...(app + html).matchAll(/data-action="([a-z-]+)"/g)].map((m) => m[1]));
    const handled = new Set([...app.matchAll(/case '([a-z-]+)'/g)].map((m) => m[1]));
    assert.ok(used.size >= 15, 'expected to find the UI actions');
    for (const a of used) assert.ok(handled.has(a), `data-action="${a}" has no handler`);
  });
  it('FT34 CSS provides dark mode, print styles and reduced-motion support', () => {
    const css = read('css/styles.css');
    assert.match(css, /\[data-theme="dark"\]/);
    assert.match(css, /@media print/);
    assert.match(css, /prefers-reduced-motion/);
  });
  it('FT35 config files are valid JSON and the test script is portable', () => {
    const pkg = JSON.parse(read('package.json'));
    assert.equal(pkg.scripts.test, 'node --test');
    const vercel = JSON.parse(read('vercel.json'));
    assert.ok(Array.isArray(vercel.headers));
  });
  it('FT36 user-controlled links are only rendered through safeUrl or telHref', () => {
    const app = read('js/app.js');
    assert.doesNotMatch(app, /href="\$\{e\(p\.manualUrl\)\}"/);
    assert.match(app, /L\.safeUrl\(p\.manualUrl\)/);
    assert.match(app, /L\.telHref\(p\.supportPhone\)/);
  });
});
