/**
 * Regression test: the monthly payroll exports (PDF, Excel, printable) read `totals` / `worker_summaries`,
 * which GET /payroll/monthly never returned, so every export listed no workers and ₹0 totals.
 * Run with: npm test
 */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { exportMonthlyPayrollPdf } from './pdfExport.js';
import { exportMonthlyPayrollExcel } from './excelExport.js';
import { generateMonthlyPayrollHtml } from './printableDocument.js';
import { toPayrollReportData } from './payrollReportData.js';

// Shape mirrors MonthlyPayrollResponse from the backend.
const API_PAYROLL = {
  year: 2026, month: 10, month_name: 'October 2026',
  total_gross_wages: '15750.00', total_advances: '2000.00', total_net_payable: '13750.00', total_work_units: '22.5', worker_count: 2,
  rows: [
    { worker_id: 1, worker_name: 'Ravi Sharma', phone: null, daily_wage: '700.00', total_work_units: '12.5',
      gross_earnings: '8750.00', total_advances: '1500.00', net_payable: '7250.00', wage_breakdown: [] },
    { worker_id: 2, worker_name: 'Amit Patil', phone: null, daily_wage: '700.00', total_work_units: '10.0',
      gross_earnings: '7000.00', total_advances: '500.00', net_payable: '6500.00', wage_breakdown: [] },
  ],
};

const captureBlob = async (fn) => {
  let blob = null;
  const prev = { document: globalThis.document, create: URL.createObjectURL, revoke: URL.revokeObjectURL };
  globalThis.document = { createElement: () => ({ click() {} }), body: { appendChild() {}, removeChild() {} } };
  URL.createObjectURL = (b) => { blob = b; return 'blob:test'; };
  URL.revokeObjectURL = () => {};
  try { await fn(); } finally {
    globalThis.document = prev.document; URL.createObjectURL = prev.create; URL.revokeObjectURL = prev.revoke;
  }
  assert.ok(blob, 'no file produced');
  return blob;
};

test('toPayrollReportData passes the API figures through unchanged', () => {
  const report = toPayrollReportData(API_PAYROLL);
  assert.deepEqual(report.totals, { total_workers: 2, total_work_units: '22.5', total_gross_wages: '15750.00',
    total_advances: '2000.00', total_net_payable: '13750.00' });
  assert.equal(report.worker_summaries, API_PAYROLL.rows);
  assert.deepEqual(toPayrollReportData(null), { totals: {}, worker_summaries: [] });
});

test('printable monthly payroll lists every worker and the API totals', () => {
  const html = generateMonthlyPayrollHtml({ payrollData: API_PAYROLL, monthName: 'October', year: 2026 });
  for (const name of ['Ravi Sharma', 'Amit Patil']) assert.ok(html.includes(name), name);
  for (const amount of ['₹7,250', '₹6,500', '₹13,750', '−₹2,000']) assert.ok(html.includes(amount), amount);
  assert.ok(!html.includes('No payroll records found'));
});

test('monthly payroll PDF lists every worker and the API totals', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const source = await (await captureBlob(() => exportMonthlyPayrollPdf({ payrollData: API_PAYROLL, monthName: 'October', year: 2026 }))).text();
  for (const s of ['Ravi Sharma', 'Amit Patil', 'Rs. 7,250', 'Rs. 6,500', 'Rs. 15,750', 'Rs. 13,750']) assert.ok(source.includes(s), s);
});

test('monthly payroll Excel lists every worker and the API totals', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const blob = await captureBlob(() => exportMonthlyPayrollExcel({ payrollData: API_PAYROLL, monthName: 'October', year: 2026 }));
  const wb = XLSX.read(new Uint8Array(await blob.arrayBuffer()), { type: 'array' });
  const cells = wb.SheetNames.flatMap((n) => XLSX.utils.sheet_to_json(wb.Sheets[n], { header: 1 }).flat());
  for (const v of ['Ravi Sharma', 'Amit Patil', 7250, 6500, 15750, 13750, 2000, 22.5]) assert.ok(cells.includes(v), String(v));
});
