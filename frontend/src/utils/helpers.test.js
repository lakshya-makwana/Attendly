// Unit tests for small shared helpers. Run with: npm test
process.env.TZ = 'Asia/Kolkata';

import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { getTodayInputDate } from './dateUtils.js';
import { formatCurrency } from './formatters.js';
import { buildWorkerPayload } from './workerPayload.js';

test('getTodayInputDate returns the local (IST) date just after midnight, not the UTC date', () => {
  // 13 Nov 2026 01:30 IST == 12 Nov 2026 20:00 UTC
  mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 10, 12, 20, 0) });
  try {
    assert.equal(getTodayInputDate(), '2026-11-13');
    // The pattern this replaced gives the previous day at this time:
    assert.equal(new Date().toISOString().split('T')[0], '2026-11-12');
  } finally {
    mock.timers.reset();
  }
});

test('getTodayInputDate keeps the same date late in the IST evening', () => {
  mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 10, 13, 18, 0) }); // 23:30 IST, 13 Nov
  try {
    assert.equal(getTodayInputDate(), '2026-11-13');
  } finally {
    mock.timers.reset();
  }
});

test('formatCurrency formats whole rupees with Indian grouping', () => {
  assert.equal(formatCurrency(125000), '₹1,25,000');
  assert.equal(formatCurrency('700.00'), '₹700');
  assert.equal(formatCurrency(null), '₹0');
  assert.equal(formatCurrency('-1500.4'), '₹-1,500');
});

test('buildWorkerPayload: new worker sends wage and effective date', () => {
  const p = buildWorkerPayload({ name: ' Raju ', phone: ' ', daily_wage: '650', effective_from: '2026-11-01' }, null);
  assert.deepEqual(p, { name: 'Raju', phone: null, daily_wage: 650, effective_from: '2026-11-01' });
});

test('buildWorkerPayload: editing only name/phone does NOT send daily_wage (protects scheduled raises)', () => {
  const editing = { id: 1, name: 'Raju', phone: null, daily_wage: '600.00' };
  const p = buildWorkerPayload({ name: 'Raju K', phone: '98765', daily_wage: '600.00' }, editing);
  assert.deepEqual(p, { name: 'Raju K', phone: '98765' });
  assert.ok(!('daily_wage' in p));
  // Same value typed differently is still "unchanged"
  assert.ok(!('daily_wage' in buildWorkerPayload({ name: 'Raju', phone: '', daily_wage: '600' }, editing)));
});

test('buildWorkerPayload: editing the wage sends the new wage and never an effective date', () => {
  const editing = { id: 1, name: 'Raju', phone: null, daily_wage: '600.00' };
  const p = buildWorkerPayload({ name: 'Raju', phone: '', daily_wage: '700', effective_from: '2026-01-01' }, editing);
  assert.deepEqual(p, { name: 'Raju', phone: null, daily_wage: 700 });
});
