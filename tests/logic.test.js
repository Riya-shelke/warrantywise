import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import * as L from '../js/logic.js';

const T = '2026-11-25'; // fixed "today" so tests are deterministic
const root = join(dirname(fileURLToPath(import.meta.url)), '..');

const base = (over = {}) => ({
  id: 'p1',
  name: 'Test TV',
  brand: 'Sony',
  category: 'TV & Audio',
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

describe('Date helpers', () => {
  it('TC01 parseISO accepts a valid date', () => {
    assert.equal(L.parseISO('2026-11-25').toISOString().slice(0, 10), '2026-11-25');
  });
  it('TC02 parseISO rejects invalid dates', () => {
    for (const bad of ['2026-02-30', 'abc', '', null, undefined, '25-11-2026', '2026-13-01']) {
      assert.equal(L.parseISO(bad), null, String(bad));
    }
  });
  it('TC03 addMonths clamps to the last day of the month', () => {
    assert.equal(L.addMonths('2026-01-31', 1), '2026-02-28');
    assert.equal(L.addMonths('2024-01-31', 1), '2024-02-29'); // leap year
  });
  it('TC04 addMonths crosses year boundaries, forwards and backwards', () => {
    assert.equal(L.addMonths('2026-11-25', 14), '2028-01-25');
    assert.equal(L.addMonths('2026-03-15', -3), '2025-12-15');
  });
  it('TC05 addDays and daysBetween work across month and year ends', () => {
    assert.equal(L.addDays('2026-12-31', 1), '2027-01-01');
    assert.equal(L.daysBetween('2026-11-25', '2026-12-25'), 30);
    assert.equal(L.daysBetween('2026-12-25', '2026-11-25'), -30);
  });
});

describe('Warranty tracking', () => {
  it('TC06 warrantyEndDate adds base and extended warranty', () => {
    assert.equal(L.warrantyEndDate(base({ purchaseDate: '2025-01-10', warrantyMonths: 12, extendedWarrantyMonths: 6 })), '2026-07-10');
  });
  it('TC07 status is "active" with plenty of time left', () => {
    assert.equal(L.warrantyStatus(base({ purchaseDate: '2026-06-01', warrantyMonths: 24 }), T), 'active');
  });
  it('TC08 status is "expiring" within 30 days', () => {
    assert.equal(L.warrantyStatus(base({ purchaseDate: '2025-12-10', warrantyMonths: 12 }), T), 'expiring');
  });
  it('TC09 status is "expired" after the end date', () => {
    assert.equal(L.warrantyStatus(base({ purchaseDate: '2024-01-01', warrantyMonths: 12 }), T), 'expired');
  });
  it('TC10 warranty is still valid on the last day, expired the day after', () => {
    const p = base({ purchaseDate: '2025-11-25', warrantyMonths: 12 }); // ends 2026-11-25
    assert.equal(L.warrantyStatus(p, '2026-11-25'), 'expiring');
    assert.equal(L.warrantyStatus(p, '2026-11-26'), 'expired');
  });
  it('TC11 invalid purchase date gives "unknown" status', () => {
    assert.equal(L.warrantyStatus(base({ purchaseDate: 'nope' }), T), 'unknown');
  });
});

describe('Service reminders', () => {
  it('TC12 next service is purchase date plus interval when never serviced', () => {
    assert.equal(L.nextServiceDate(base({ purchaseDate: '2026-01-15', serviceIntervalMonths: 6 })), '2026-07-15');
  });
  it('TC13 next service counts from the latest Service entry, ignoring Repairs', () => {
    const p = base({
      serviceIntervalMonths: 6,
      repairs: [
        { id: 'a', type: 'Service', date: '2026-05-01', description: 'x', cost: 0 },
        { id: 'b', type: 'Repair', date: '2026-09-01', description: 'y', cost: 0 },
      ],
    });
    assert.equal(L.lastServiceDate(p), '2026-05-01');
    assert.equal(L.nextServiceDate(p), '2026-11-01');
  });
  it('TC14 no service schedule when interval is 0', () => {
    const p = base({ serviceIntervalMonths: 0 });
    assert.equal(L.nextServiceDate(p), null);
    assert.equal(L.serviceStatus(p, T), 'none');
  });
  it('TC15 service status: overdue, due-soon and ok', () => {
    assert.equal(L.serviceStatus(base({ purchaseDate: '2026-01-15', serviceIntervalMonths: 6 }), T), 'overdue');
    assert.equal(L.serviceStatus(base({ purchaseDate: '2026-05-30', serviceIntervalMonths: 6 }), T), 'due-soon');
    assert.equal(L.serviceStatus(base({ purchaseDate: '2026-10-01', serviceIntervalMonths: 12 }), T), 'ok');
  });
});

describe('Validation', () => {
  it('TC16 a correct product is valid', () => {
    const r = L.validateProduct(base(), T);
    assert.equal(r.valid, true);
    assert.deepEqual(r.errors, {});
  });
  it('TC17 name is required', () => {
    const r = L.validateProduct(base({ name: '   ' }), T);
    assert.equal(r.valid, false);
    assert.ok(r.errors.name);
  });
  it('TC18 purchase date cannot be in the future or invalid', () => {
    assert.ok(L.validateProduct(base({ purchaseDate: '2027-01-01' }), T).errors.purchaseDate);
    assert.ok(L.validateProduct(base({ purchaseDate: '' }), T).errors.purchaseDate);
  });
  it('TC19 warranty months must be a whole number from 1 to 240', () => {
    for (const bad of [0, 2.5, 241, -3, NaN]) {
      assert.ok(L.validateProduct(base({ warrantyMonths: bad }), T).errors.warrantyMonths, String(bad));
    }
  });
  it('TC20 negative price and bad service interval are rejected', () => {
    const r = L.validateProduct(base({ price: -1, serviceIntervalMonths: 500 }), T);
    assert.ok(r.errors.price);
    assert.ok(r.errors.serviceIntervalMonths);
  });
});

describe('Repair history', () => {
  it('TC21 addRepair appends an entry without mutating the original', () => {
    const p = base();
    const updated = L.addRepair(p, { date: '2026-08-01', type: 'Repair', description: ' Screen fix ', cost: '1500' });
    assert.equal(p.repairs.length, 0);
    assert.equal(updated.repairs.length, 1);
    assert.equal(updated.repairs[0].description, 'Screen fix');
    assert.equal(updated.repairs[0].cost, 1500);
    assert.ok(updated.repairs[0].id);
  });
  it('TC22 addRepair rejects bad input', () => {
    const p = base();
    assert.throws(() => L.addRepair(p, { date: 'bad', description: 'x' }), /date/i);
    assert.throws(() => L.addRepair(p, { date: '2026-08-01', description: '  ' }), /description/i);
    assert.throws(() => L.addRepair(p, { date: '2026-08-01', description: 'x', cost: -5 }), /cost/i);
  });
  it('TC23 totals and cost of ownership add up', () => {
    let p = base({ price: 10000 });
    p = L.addRepair(p, { date: '2026-07-01', type: 'Repair', description: 'a', cost: 500 });
    p = L.addRepair(p, { date: '2026-08-01', type: 'Service', description: 'b', cost: 250 });
    assert.equal(L.totalRepairCost(p), 750);
    assert.equal(L.costOfOwnership(p), 10750);
  });
  it('TC24 deleteRepair removes only the chosen entry', () => {
    let p = L.addRepair(base(), { date: '2026-07-01', description: 'a' });
    p = L.addRepair(p, { date: '2026-07-02', description: 'b' });
    const out = L.deleteRepair(p, p.repairs[0].id);
    assert.equal(out.repairs.length, 1);
    assert.equal(out.repairs[0].description, 'b');
  });
});

describe('Warranty claims', () => {
  it('TC25 addClaim creates a Draft with history', () => {
    const p = L.addClaim(base(), 'Screen flickers', T);
    assert.equal(p.claims.length, 1);
    assert.equal(p.claims[0].status, 'Draft');
    assert.deepEqual(p.claims[0].history, [{ status: 'Draft', date: T }]);
  });
  it('TC26 addClaim requires an issue description', () => {
    assert.throws(() => L.addClaim(base(), '   ', T), /issue/i);
  });
  it('TC27 a claim can follow the full happy path to Resolved', () => {
    let p = L.addClaim(base(), 'No power', T);
    const id = p.claims[0].id;
    for (const s of ['Submitted', 'In Review', 'Approved', 'Resolved']) p = L.updateClaimStatus(p, id, s, T);
    assert.equal(p.claims[0].status, 'Resolved');
    assert.equal(p.claims[0].history.length, 5);
  });
  it('TC28 invalid status jumps are rejected', () => {
    const p = L.addClaim(base(), 'No power', T);
    assert.throws(() => L.updateClaimStatus(p, p.claims[0].id, 'Approved', T), /Cannot move/);
    assert.throws(() => L.updateClaimStatus(p, 'missing', 'Submitted', T), /not found/i);
  });
  it('TC29 rejected claims can be appealed but resolved ones are final', () => {
    assert.equal(L.canTransition('Rejected', 'Submitted'), true);
    assert.deepEqual(L.nextClaimStatuses('Resolved'), []);
    assert.equal(L.canTransition('Draft', 'Resolved'), false);
  });
  it('TC30 claim readiness lists what is missing', () => {
    const ready = L.claimReadiness(base({ bill: { dataUrl: 'data:x' } }), T);
    assert.equal(ready.ready, true);
    const notReady = L.claimReadiness(base({ bill: null, serialNumber: '', purchaseDate: '2020-01-01' }), T);
    assert.equal(notReady.ready, false);
    assert.equal(notReady.missing.length, 3); // warranty expired, no bill, no serial
  });
});

describe('Warranty health score', () => {
  it('TC31 perfect product scores 100', () => {
    assert.equal(L.healthScore(base({ purchaseDate: '2026-10-01', warrantyMonths: 36, bill: { dataUrl: 'd' } }), T), 100);
  });
  it('TC32 missing bill costs 10 points', () => {
    assert.equal(L.healthScore(base({ purchaseDate: '2026-10-01', warrantyMonths: 36 }), T), 90);
  });
  it('TC33 partial warranty time gives proportional points (90 days left = 30)', () => {
    assert.equal(L.healthScore(base({ purchaseDate: '2026-02-23', warrantyMonths: 12 }), T), 60);
  });
  it('TC34 expired, overdue and no bill scores 0', () => {
    assert.equal(L.healthScore(base({ purchaseDate: '2020-01-01', warrantyMonths: 12, serviceIntervalMonths: 6 }), T), 0);
  });
  it('TC35 health labels follow thresholds', () => {
    assert.equal(L.healthLabel(80), 'Excellent');
    assert.equal(L.healthLabel(55), 'Good');
    assert.equal(L.healthLabel(30), 'Needs attention');
    assert.equal(L.healthLabel(29), 'At risk');
  });
});

describe('Search, sort and dashboard summary', () => {
  const list = [
    base({ id: '1', name: 'Fridge', brand: 'Samsung', price: 30000, purchaseDate: '2026-06-01', warrantyMonths: 24 }),
    base({ id: '2', name: 'Phone', brand: 'OnePlus', price: 20000, purchaseDate: '2024-01-01', warrantyMonths: 12 }),
    base({ id: '3', name: 'AC', brand: 'Daikin', price: 45000, purchaseDate: '2026-01-01', warrantyMonths: 36 }),
  ];
  it('TC36 search is case-insensitive across fields', () => {
    assert.deepEqual(L.searchFilter(list, { query: 'SAMSUNG' }, T).map((p) => p.id), ['1']);
    assert.equal(L.searchFilter(list, { query: 'croma' }, T).length, 3);
    assert.equal(L.searchFilter(list, { query: 'zzz' }, T).length, 0);
  });
  it('TC37 status filter works', () => {
    assert.deepEqual(L.searchFilter(list, { status: 'expired' }, T).map((p) => p.id), ['2']);
  });
  it('TC38 sorting by expiry, name and price', () => {
    assert.deepEqual(L.sortProducts(list, 'expiry').map((p) => p.id), ['2', '1', '3']);
    assert.deepEqual(L.sortProducts(list, 'name').map((p) => p.name), ['AC', 'Fridge', 'Phone']);
    assert.deepEqual(L.sortProducts(list, 'price').map((p) => p.id), ['3', '1', '2']);
  });
  it('TC39 summarize counts statuses, value and claims on sample data', () => {
    const demo = L.demoProducts(T);
    demo[1] = L.addClaim(demo[1], 'Keyboard fault', T);
    const s = L.summarize(demo, T);
    assert.equal(s.total, 4);
    assert.equal(s.active, 2);
    assert.equal(s.expiring, 1);
    assert.equal(s.expired, 1);
    assert.equal(s.serviceAttention, 1);
    assert.equal(s.openClaims, 1);
    assert.equal(s.totalValue, 174488);
  });
  it('TC40 summarize handles an empty list', () => {
    const s = L.summarize([], T);
    assert.equal(s.total, 0);
    assert.equal(s.avgHealth, 0);
  });
  it('TC41 upcomingEvents is sorted and includes overdue services only', () => {
    const ev = L.upcomingEvents(L.demoProducts(T), T, 90);
    assert.equal(ev.length, 3);
    assert.equal(ev[0].type, 'service');
    assert.equal(ev[0].days, -16);
    assert.ok(ev.every((x, i) => i === 0 || ev[i - 1].date <= x.date));
  });
});

describe('Calendar export and backup', () => {
  it('TC42 ICS file is well formed and uses CRLF', () => {
    const ics = L.generateICS(L.demoProducts(T), T);
    assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\n'));
    assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
    const begins = (ics.match(/BEGIN:VEVENT/g) || []).length;
    assert.equal(begins, (ics.match(/END:VEVENT/g) || []).length);
    assert.ok(begins >= 4);
    assert.match(ics, /SUMMARY:Warranty expires: Laptop 15"/);
  });
  it('TC43 ICS escapes special characters and skips past dates', () => {
    const p = base({ name: 'TV, 55" model; new', purchaseDate: '2026-06-01', warrantyMonths: 24 });
    const old = base({ id: 'old', name: 'Old Phone', purchaseDate: '2020-01-01', warrantyMonths: 12 });
    const ics = L.generateICS([p, old], T);
    assert.ok(ics.includes('TV\\, 55" model\\; new'));
    assert.ok(!ics.includes('Old Phone'));
  });
  it('TC44 backup round-trips through parseBackup', () => {
    const products = L.demoProducts(T);
    const result = L.parseBackup(L.createBackup(products, T));
    assert.equal(result.ok, true);
    assert.deepEqual(result.products, products);
  });
  it('TC45 parseBackup rejects bad files', () => {
    assert.equal(L.parseBackup('not json').ok, false);
    assert.equal(L.parseBackup('{"app":"Other","products":[]}').ok, false);
    assert.equal(L.parseBackup('{"app":"WarrantyWise","products":[{"id":1}]}').ok, false);
  });
});

describe('Utilities and project structure', () => {
  it('TC46 escapeHtml neutralises markup (XSS protection)', () => {
    assert.equal(L.escapeHtml('<img src=x onerror="a()">&\''), '&lt;img src=x onerror=&quot;a()&quot;&gt;&amp;&#39;');
    assert.equal(L.escapeHtml(null), '');
  });
  it('TC47 formatCurrency uses the rupee symbol', () => {
    assert.equal(L.formatCurrency(1500), '₹1,500');
    assert.equal(L.formatCurrency(undefined), '₹0');
  });
  it('TC48 describeDays gives friendly text', () => {
    assert.equal(L.describeDays(0), 'Today');
    assert.equal(L.describeDays(1), 'Tomorrow');
    assert.equal(L.describeDays(10), 'in 10 days');
    assert.equal(L.describeDays(-1), '1 day ago');
    assert.equal(L.describeDays(-5), '5 days ago');
  });
  it('TC49 generateId never repeats', () => {
    const ids = new Set(Array.from({ length: 1000 }, () => L.generateId('x')));
    assert.equal(ids.size, 1000);
  });
  it('TC50 sample data is all valid products', () => {
    for (const p of L.demoProducts(T)) assert.equal(L.validateProduct(p, T).valid, true, p.name);
  });
  it('TC51 index.html links to files that exist', () => {
    const html = readFileSync(join(root, 'index.html'), 'utf8');
    for (const m of html.matchAll(/(?:href|src)="((?:css|js)\/[^"]+)"/g)) {
      assert.ok(existsSync(join(root, m[1])), `${m[1]} is missing`);
    }
  });
  it('TC52 every logic function used by app.js is exported by logic.js', () => {
    const app = readFileSync(join(root, 'js/app.js'), 'utf8');
    const used = new Set([...app.matchAll(/\bL\.([A-Za-z_]+)/g)].map((m) => m[1]));
    assert.ok(used.size > 20);
    for (const name of used) assert.ok(name in L, `L.${name} is used in app.js but not exported`);
  });
});
