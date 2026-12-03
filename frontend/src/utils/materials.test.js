import test from 'node:test';
import assert from 'node:assert/strict';
import {purchasePreview, indianBusinessDate, cents, decimalMoney, inr} from './materials.js';
import {
  buildMaterialPurchaseReportData,
  buildSiteExpenseReportData,
  buildVendorLedgerData,
  materialReportSections,
  safeExcelText,
} from './materialReportData.js';
import {
  generateMaterialPurchaseReportHtml,
  generateMaterialsDocumentHtml,
  generateSiteReportHtml,
  generateVendorLedgerHtml,
  PRINTABLE_DOCUMENT_CSP,
} from './printableDocument.js';
import {createMaterialRequestSession} from './materialRequestSession.js';
import {exportMaterialExcel, exportMaterialPdf} from './materialReportExports.js';
import {exportSiteReportPdf} from './pdfExport.js';
import {exportSiteReportExcel} from './excelExport.js';
import * as XLSX from 'xlsx';

test('exact four-place quantity/rate multiplication, half-up money rounding, and clean whole-rupee display', () => {
  const r = purchasePreview({
    items: [{quantity: '1.005', rate: '1'}, {quantity: '2.0001', rate: '10.1234'}],
    transport: '10', other: '5', discount: '1', initial_payment: '10',
  });
  assert.deepEqual(r, {items: ['1.01', '20.25'], subtotal: '21.26', total: '35.26', pending: '25.26'});
  assert.equal(decimalMoney(cents('9999999999.99')), '9999999999.99');
  assert.throws(() => cents('NaN'));
  assert.throws(() => cents('-1'));
  assert.throws(() => cents('1.001'));
  assert.equal(inr('53550.00'), '₹53,550');
  assert.equal(inr('35.26'), '₹35.26');
});

test('new material dates follow India even while browser/server is in UTC', () => {
  assert.equal(indianBusinessDate(new Date('2026-12-31T20:00:00Z')), '2027-01-01');
});

const purchaseFixture = {
  start: '2026-10-01',
  end: '2026-10-31',
  opening_outstanding: '50',
  material_expenses: '355',
  period_purchase_total: '355',
  payments_made: '100',
  paid: '100',
  pending: '255',
  closing_outstanding: '305',
  current_outstanding: '305',
  events: [],
  payments: [],
  allocations: [],
  purchases: [
    {
      id: 1,
      date: '2026-10-01',
      invoice: '=1+1',
      site_id: 2,
      site: '<script>alert(1)</script>',
      vendor_id: 3,
      vendor: 'Shree',
      transport: '10',
      other: '0',
      discount: '5',
      total: '355',
      paid: '100',
      pending: '255',
      expense_in_period: '355',
      items: [
        {id: 1, category_id: 1, category_name: 'Cement', quantity: '2', unit: 'Bags', rate: '100', cost: '200'},
        {id: 2, category_id: 2, category_name: 'Sand', quantity: '3', unit: 'Brass', rate: '50', cost: '150'},
      ],
    },
  ],
};

test('invoice charges, purchase totals, paid/pending appear only once across item rows', () => {
  const rows = materialReportSections(purchaseFixture)[1].rows;
  assert.equal(rows.length, 2);
  assert.equal(rows.reduce((sum, r) => sum + Number(r[12] || 0), 0), 355);
  assert.equal(rows.reduce((sum, r) => sum + Number(r[9] || 0), 0), 10);
  assert.equal(rows[1][12], '');
  assert.equal(rows.reduce((sum, r) => sum + Number(r[16] || 0), 0), 355);
});

test('cancelled invoice original amounts are retained but its expense contribution is zero', () => {
  const data = {
    ...purchaseFixture,
    purchases: purchaseFixture.purchases.map(p => ({
      ...p, cancelled_on: '2026-10-02', correction_reason: 'Wrong invoice', expense_in_period: '0',
    })),
  };
  const rows = materialReportSections(data)[1].rows;
  assert.equal(rows[0][12], 355);
  assert.equal(rows.reduce((sum, r) => sum + Number(r[16] || 0), 0), 0);
});

test('Excel text cannot become a formula and numeric values remain numeric', () => {
  for (const value of ['=SUM(A1:A2)', ' +cmd', '-1+2', '@SUM(A1)', '\t=1+1', '\u0000 =1+1']) {
    assert.ok(safeExcelText(value).startsWith("'"));
  }
  assert.equal(safeExcelText('Shree Traders'), 'Shree Traders');
  assert.equal(typeof materialReportSections(purchaseFixture)[1].rows[0][12], 'number');
});

test('printable materials reports escape all dynamic HTML and use the existing CSP script', () => {
  const html = generateMaterialsDocumentHtml({
    title: '<img src=x onerror=alert(1)>',
    subtitle: '"quoted"',
    sections: materialReportSections(purchaseFixture),
  });
  assert.ok(!html.includes('<img src=x'));
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(html.includes('&lt;script&gt;'));
  assert.ok(html.includes(PRINTABLE_DOCUMENT_CSP));

  const purchaseHtml = generateMaterialPurchaseReportHtml(purchaseFixture);
  assert.ok(!purchaseHtml.includes('<script>alert(1)</script>'));
  assert.ok(purchaseHtml.includes('&lt;script&gt;'));
  assert.ok(purchaseHtml.includes('Cement'));
  assert.ok(purchaseHtml.includes('Sand'));
});

test('lost responses retry with the same key and post-commit refresh errors do not repeat writes', async () => {
  let keys = 0, calls = 0, first = true;
  const session = createMaterialRequestSession(() => String(++keys));
  const send = async key => {
    calls++;
    if (first) { first = false; throw new Error('connection lost'); }
    return {id: 1, key};
  };
  await assert.rejects(session.submit('purchase-a', send));
  assert.equal(session.saved, false);
  const result = await session.submit('purchase-a', send);
  assert.equal(result.key, '1');
  assert.equal(session.saved, true);
  const retried = await session.submit('purchase-a', send);
  assert.deepEqual(retried, result);
  assert.equal(calls, 2);
  await session.submit('purchase-b', send);
  assert.equal(keys, 2);
  assert.equal(calls, 3);
});

test('concurrent form requests share one pending request', async () => {
  let calls = 0;
  const session = createMaterialRequestSession(() => 'local-key');
  const send = async () => { calls++; await Promise.resolve(); return {id: 1}; };
  const result = await Promise.all([session.submit('same', send), session.submit('same', send)]);
  assert.equal(calls, 1);
  assert.deepEqual(result[0], result[1]);
});

const capture = async task => {
  let blob;
  const previous = {document: globalThis.document, create: URL.createObjectURL, revoke: URL.revokeObjectURL};
  globalThis.document = {createElement: () => ({click() {}}), body: {appendChild() {}, removeChild() {}}};
  URL.createObjectURL = b => { blob = b; return 'blob:test'; };
  URL.revokeObjectURL = () => {};
  try { await task(); } finally {
    globalThis.document = previous.document;
    URL.createObjectURL = previous.create;
    URL.revokeObjectURL = previous.revoke;
  }
  assert.ok(blob);
  return blob;
};

test('actual Material Purchase Excel contains numeric invoice totals once and no formula cells', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const blob = await capture(() => exportMaterialExcel(purchaseFixture, 'Material Purchase Report'));
  const wb = XLSX.read(new Uint8Array(await blob.arrayBuffer()), {type: 'array'});
  const rows = XLSX.utils.sheet_to_json(wb.Sheets['Purchase Details'], {header: 1});
  assert.equal(rows.slice(4).reduce((sum, r) => sum + Number(r[12] || 0), 0), 355);
  assert.equal(rows[4][1], "'=1+1");
  for (const sheet of Object.values(wb.Sheets)) {
    for (const [key, cell] of Object.entries(sheet)) {
      if (!key.startsWith('!')) assert.ok(!cell.f);
    }
  }
});

test('actual Material Purchase PDF contains authoritative purchase totals and both items', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const model = buildMaterialPurchaseReportData(purchaseFixture);
  assert.equal(model.totalPurchases, 355);
  assert.equal(model.paid, 100);
  assert.equal(model.pending, 255);
  const blob = await capture(() => exportMaterialPdf(purchaseFixture, 'Material Purchase Report'));
  const source = await blob.text();
  for (const value of ['Cement', 'Sand', '355', '100', '255']) assert.ok(source.includes(value), value);
  assert.equal(blob.type, 'application/pdf');
});

const vendorLedgerFixture = {
  start: '2026-12-01',
  end: '2026-12-31',
  vendor: {id: 1, name: 'Shree Traders', phone: '9876543210', address: 'Mumbai', gstin: '27AAAAA0000A1Z5'},
  opening_outstanding: '5000',
  opening_balance_activity: '0',
  material_expenses: '87000',
  period_purchase_total: '87000',
  paid: '50000',
  pending: '37000',
  payments_made: '50000',
  closing_outstanding: '42000',
  current_outstanding: '42000',
  purchases: [
    {
      id: 11, date: '2026-12-01', site_id: 1, site: 'Andheri', vendor_id: 1, vendor: 'Shree Traders',
      invoice: 'INV-101', transport: '0', other: '0', discount: '0', total: '67000', paid: '40000', pending: '27000',
      expense_in_period: '67000',
      items: [
        {id: 1, category_id: 1, category_name: 'Cement', quantity: '100', unit: 'Bags', rate: '350', cost: '35000'},
        {id: 2, category_id: 2, category_name: 'Sand', quantity: '4', unit: 'Brass', rate: '8000', cost: '32000'},
      ],
    },
    {
      id: 12, date: '2026-12-02', site_id: 2, site: 'Borivali', vendor_id: 1, vendor: 'Shree Traders',
      invoice: 'INV-102', transport: '0', other: '0', discount: '0', total: '20000', paid: '10000', pending: '10000',
      expense_in_period: '20000',
      items: [
        {id: 3, category_id: 1, category_name: 'Cement', quantity: '40', unit: 'Bags', rate: '500', cost: '20000'},
      ],
    },
  ],
  openings: [],
  payments: [
    {id: 21, date: '2026-12-03', total: '50000', method: 'UPI', reference: 'UTR-99', notes: '', reversed_on: null, correction_reason: null},
  ],
  allocations: [
    {id: 31, payment_id: 21, site_id: 1, site: 'Andheri', purchase_id: 11, opening_id: null, amount: '40000'},
    {id: 32, payment_id: 21, site_id: 2, site: 'Borivali', purchase_id: 12, opening_id: null, amount: '10000'},
  ],
  events: [],
};

test('vendor ledger groups by site, keeps multi-site payment once, and reconciles statements across PDF, Excel, and print', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const ledger = buildVendorLedgerData(vendorLedgerFixture);
  assert.equal(ledger.siteGroups.length, 2);
  assert.equal(ledger.siteGroups[0].siteName, 'Andheri');
  assert.equal(ledger.siteGroups[0].purchaseTotal, 67000);
  assert.equal(ledger.siteGroups[1].siteName, 'Borivali');
  assert.equal(ledger.siteGroups[1].purchaseTotal, 20000);
  assert.equal(ledger.payments.length, 1);
  assert.equal(ledger.payments[0].allocations.length, 2);
  assert.equal(
    ledger.reconciliation.openingOutstanding + ledger.reconciliation.purchasesNet - ledger.reconciliation.paymentsNet,
    ledger.reconciliation.closingOutstanding,
  );

  const html = generateVendorLedgerHtml(vendorLedgerFixture);
  assert.ok(html.includes('Site: Andheri'));
  assert.ok(html.includes('Site: Borivali'));
  assert.ok(html.includes('Andheri: ₹40,000'));
  assert.ok(html.includes('Borivali: ₹10,000'));

  const pdfBlob = await capture(() => exportMaterialPdf(vendorLedgerFixture, 'Vendor Ledger'));
  const pdfText = await pdfBlob.text();
  for (const expected of ['Shree Traders', 'Site: Andheri', 'Site: Borivali', 'Rs. 87,000', 'Rs. 50,000', 'Rs. 37,000', 'Rs. 42,000']) {
    assert.ok(pdfText.includes(expected), expected);
  }

  const xlsxBlob = await capture(() => exportMaterialExcel(vendorLedgerFixture, 'Vendor Ledger'));
  const wb = XLSX.read(new Uint8Array(await xlsxBlob.arrayBuffer()), {type: 'array'});
  assert.ok(wb.SheetNames.includes('Vendor Summary'));
  assert.ok(wb.SheetNames.includes('Site-wise Purchases'));
  assert.ok(wb.SheetNames.includes('Payment History'));
  const paymentRows = XLSX.utils.sheet_to_json(wb.Sheets['Payment History'], {header: 1});
  assert.equal(paymentRows[6][5], 50000);
});

test('combined site expense report includes labour, multi-rate wages, materials, and vendor breakdown across PDF, Excel, and print', async t => {
  t.mock.timers.enable({apis: ['setTimeout']});
  const site = {
    site_id: 1,
    site_name: 'Andheri Residential',
    address: 'Sector 4, Andheri West',
    unique_worker_count: 1,
    total_work_units: '30.0',
    total_labour_expense: '23000',
    material_expenses: '50000',
    combined_expenses: '73000',
    material_payments: '20000',
    current_vendor_dues: '30000',
    workers: [
      {
        worker_id: 1, worker_name: 'Ravi Kumar', daily_wage: '800', work_units: '30.0', labour_expense: '23000',
        wage_breakdown: [
          {rate: '700', work_units: '10.0', earnings: '7000'},
          {rate: '800', work_units: '20.0', earnings: '16000'},
        ],
      },
    ],
  };
  const materialReport = {
    start: '2026-12-01',
    end: '2026-12-31',
    site: {id: 1, name: 'Andheri Residential', address: 'Sector 4, Andheri West'},
    material_expenses: '50000',
    payments_made: '20000',
    current_outstanding: '30000',
    material_summary: [
      {category_id: 1, category_name: 'Cement', unit: 'Bags', quantity: '100', amount: '35000'},
      {category_id: 2, category_name: 'Sand', unit: 'Brass', quantity: '2', amount: '12000'},
    ],
    charges_summary: {transport: '3000', other: '0', discount: '0', prior_cancellations_total: '0'},
    purchases: [
      {
        id: 1, date: '2026-12-01', vendor_id: 1, vendor: 'Shree Traders', invoice: 'INV-1',
        transport: '3000', other: '0', discount: '0', total: '50000', paid: '20000', pending: '30000',
        items: [
          {id: 1, category_id: 1, category_name: 'Cement', quantity: '100', unit: 'Bags', rate: '350', cost: '35000'},
          {id: 2, category_id: 2, category_name: 'Sand', quantity: '2', unit: 'Brass', rate: '6000', cost: '12000'},
        ],
      },
    ],
    vendor_summary: [
      {vendor_id: 1, vendor_name: 'Shree Traders', material_expenses: '50000', purchases: '50000', paid: '20000', pending: '30000', current_vendor_dues: '30000'},
    ],
  };

  const model = buildSiteExpenseReportData({site, materialReport, monthName: 'December', year: 2026});
  assert.equal(model.totalSiteCost, 73000);
  assert.equal(model.itemsSubtotal, 47000);

  const html = generateSiteReportHtml({site, materialReport, monthName: 'December', year: 2026});
  assert.ok(html.includes('Multiple rates'));
  assert.ok(html.includes('₹73,000'));
  assert.ok(html.includes('Transport Charges'));

  const pdfText = await (await capture(() => exportSiteReportPdf({site, materialReport, monthName: 'December', year: 2026}))).text();
  for (const s of ['Andheri Residential', 'Rs. 73,000', 'Rs. 23,000', 'Rs. 50,000', 'Multiple', 'Shree Traders']) {
    assert.ok(pdfText.includes(s), s);
  }

  const xlsxBlob = await capture(() => exportSiteReportExcel({site, materialReport, monthName: 'December', year: 2026}));
  const wb = XLSX.read(new Uint8Array(await xlsxBlob.arrayBuffer()), {type: 'array'});
  assert.deepEqual(wb.SheetNames, ['Summary', 'Labour Expenses', 'Material Expenses', 'Vendor Breakdown']);
});
