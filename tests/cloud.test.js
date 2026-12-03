import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { toRow, isConfigured } from '../js/cloud.js';
import { CONFIG } from '../js/config.js';

describe('Cloud', () => {
  it('CL01 maps a product to a database row', () => {
    const p = { id: 'p1', name: 'TV', purchaseDate: '2026-01-01', price: '500', warrantyMonths: 12 };
    const row = toRow(p);
    assert.equal(row.purchase_date, '2026-01-01');
    assert.equal(row.price, 500);
    assert.equal(row.warranty_months, 12);
    assert.deepEqual(row.data, p);
  });
  it('CL02 is configured only when both URL and key are set', () => {
    assert.equal(isConfigured(), Boolean(CONFIG.supabaseUrl && CONFIG.supabaseKey));
  });
});
