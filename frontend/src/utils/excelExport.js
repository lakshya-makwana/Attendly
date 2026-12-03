/**
 * excelExport.js
 * Generates genuine binary .xlsx workbooks for Attendly using xlsx (SheetJS).
 *
 * Provides:
 * 1. exportSalarySlipExcel({ worker, sitesWorked, monthName, year })
 * 2. exportSiteReportExcel({ site, monthName, year })
 * 3. exportMonthlyPayrollExcel({ payrollData, monthName, year })
 *
 * Requirements:
 * - True .xlsx OpenXML format (not CSV or fake file).
 * - Numeric cells contain real numeric numbers (type: 'n'), not stringified text.
 * - Meaningful worksheet names and generous column widths so data is never truncated.
 * - Supports iOS native Web Share and desktop browser download.
 */

import * as XLSX from 'xlsx';
import { formatIndianDateTime } from './pdfExport.js';
import { toPayrollReportData } from './payrollReportData.js';
import { buildSiteExpenseReportData, safeExcelText } from './materialReportData.js';
import { formatDateIndian } from './dateUtils.js';

const sanitizeSheet = (aoa, cols) => {
  const safeAoa = aoa.map((row) =>
    row.map((val) => (typeof val === 'number' ? val : safeExcelText(val ?? '')))
  );
  const ws = XLSX.utils.aoa_to_sheet(safeAoa);
  ws['!cols'] = cols;
  Object.entries(ws).forEach(([key, cell]) => {
    if (!key.startsWith('!') && cell.f) delete cell.f;
  });
  return ws;
};

/**
 * Dispatches a generated Excel Blob via iOS Web Share or direct browser download.
 */
export const deliverExcel = async ({ workbook, filename, title }) => {
  const excelBuffer = XLSX.write(workbook, { bookType: 'xlsx', type: 'array' });
  const blob = new Blob([excelBuffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });

  const isIOS =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  if (isIOS && typeof navigator !== 'undefined' && navigator.canShare) {
    try {
      const file = new File([blob], filename, {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
      });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: title || 'Attendly Report',
          files: [file]
        });
        return { success: true, method: 'share' };
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        return { success: true, method: 'cancelled' };
      }
      console.warn('iOS Excel share failed, falling back to download:', err);
    }
  }

  // Desktop or fallback download
  try {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    document.body.appendChild(link);
    link.click();
    setTimeout(() => {
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
    }, 1000);
    return { success: true, method: 'download' };
  } catch (err) {
    console.error('Excel download failed:', err);
    throw err;
  }
};

/**
 * 1. Export Salary Slip as .xlsx
 */
export const exportSalarySlipExcel = async ({
  worker,
  sitesWorked = [],
  monthName,
  year
}) => {
  const wb = XLSX.utils.book_new();

  const workerName = worker?.worker_name || 'Worker';
  const dailyWage = parseFloat(worker?.daily_wage || 0);
  const totalUnits = parseFloat(worker?.total_work_units || 0);
  const grossWages = parseFloat(worker?.gross_earnings || 0);
  const advances = parseFloat(worker?.total_advances || 0);
  const netPayable = parseFloat(worker?.net_payable || 0);
  const generatedDate = formatIndianDateTime();

  // Build AOA (Array of Arrays)
  const sheetData = [
    ['Attendly — Salary Slip'],
    ['Billing Month', `${monthName} ${year}`],
    ['Generated On', generatedDate],
    ['Worker Name', workerName],
    ['Daily Wage Rate (INR)', dailyWage],
    ['Total Days Worked', totalUnits],
    [],
    ['SITES WORKED & DEPLOYMENTS'],
    ['Site Location', 'Work Units', 'Earnings (INR)']
  ];

  if (sitesWorked.length > 0) {
    sitesWorked.forEach((s) => {
      sheetData.push([
        s.site_name || 'No site assigned',
        parseFloat(s.work_units || 0),
        parseFloat(s.earnings || 0)
      ]);
    });
  } else {
    sheetData.push(['No sites worked this month', 0, 0]);
  }

  const summaryRows = [
    [],
    ['PAY CALCULATION SUMMARY']
  ];

  if (worker?.wage_breakdown && worker.wage_breakdown.length > 1) {
    summaryRows.push(['Wage Rate Breakdown:']);
    worker.wage_breakdown.forEach((wb) => {
      summaryRows.push([
        `  ${parseFloat(wb.work_units).toFixed(1)} units @ INR ${parseFloat(wb.rate)}/day`,
        parseFloat(wb.earnings)
      ]);
    });
  }

  summaryRows.push(
    ['Gross Wages (INR)', grossWages],
    ['Less Advances (INR)', advances],
    ['Net Payable (INR)', netPayable]
  );

  summaryRows.forEach((r) => sheetData.push(r));

  const ws = XLSX.utils.aoa_to_sheet(sheetData);

  // Set readable column widths
  ws['!cols'] = [
    { wch: 32 }, // Site / Label
    { wch: 18 }, // Units
    { wch: 22 }  // Earnings / Values
  ];

  XLSX.utils.book_append_sheet(wb, ws, 'Salary Slip');

  const safeWorkerName = workerName.replace(/\s+/g, '_');
  const filename = `Salary_Slip_${safeWorkerName}_${monthName}_${year}.xlsx`;
  return deliverExcel({ workbook: wb, filename, title: `Salary Slip — ${workerName}` });
};

/**
 * 2. Export Combined Site Expense Report as .xlsx
 */
export const exportSiteReportExcel = async ({
  site,
  monthName,
  year,
  materialReport = null,
  periodLabel = ''
}) => {
  const wb = XLSX.utils.book_new();
  const report = buildSiteExpenseReportData({ site, materialReport, monthName, year, periodLabel });
  const generatedDate = formatIndianDateTime();

  // Sheet 1: Summary
  const summaryRows = [
    ['Attendly — Site Expense Report'],
    ['Site Name', report.siteName],
    ...(report.address ? [['Site Address', report.address]] : []),
    ['Reporting Period', report.period],
    ['Generated On', generatedDate],
    [],
    ['SITE COST SUMMARY (INR)'],
    ['Labour Expenses (INR)', report.labourExpense],
    ['Material Expenses (INR)', report.materialExpense],
    ['Total Site Cost (INR)', report.totalSiteCost],
    [],
    ['WORKFORCE & VENDOR DUES'],
    ['Total Workers Deployed', report.workerCount],
    ['Total Work Units', report.totalUnits],
    ['Vendor Payments Made in Period (INR)', report.materialPayments],
    ['Current Unpaid Vendor Dues — All History (INR)', report.currentVendorDues],
  ];
  XLSX.utils.book_append_sheet(wb, sanitizeSheet(summaryRows, [{ wch: 44 }, { wch: 24 }]), 'Summary');

  // Sheet 2: Labour Expenses
  const labourRows = [
    ['Attendly — Site Labour Expenses'],
    ['Site', report.siteName],
    ['Period', report.period],
    [],
    ['S.No', 'Worker Name', 'Work Units', 'Wage Rate / Breakdown (INR)', 'Total Cost (INR)']
  ];
  if (report.workers.length > 0) {
    report.workers.forEach((w, idx) => {
      const hasMulti = w.wage_breakdown && w.wage_breakdown.length > 1;
      const rateCell = hasMulti
        ? w.wage_breakdown.map((b) => `${parseFloat(b.work_units).toFixed(1)} @ ${parseFloat(b.rate)}`).join('; ')
        : parseFloat(w.daily_wage || 0);
      labourRows.push([
        idx + 1,
        w.worker_name,
        parseFloat(w.work_units || 0),
        rateCell,
        parseFloat(w.labour_expense || 0)
      ]);
    });
  } else {
    labourRows.push(['-', 'No workers logged attendance', 0, 0, 0]);
  }
  labourRows.push([], ['Total', '', report.totalUnits, '', report.labourExpense]);
  XLSX.utils.book_append_sheet(
    wb,
    sanitizeSheet(labourRows, [{ wch: 8 }, { wch: 28 }, { wch: 14 }, { wch: 30 }, { wch: 20 }]),
    'Labour Expenses'
  );

  // Sheet 3: Material Expenses
  const matRows = [
    ['Attendly — Site Material Expenses'],
    ['Site', report.siteName],
    ['Period', report.period],
    [],
    ['MATERIAL SUMMARY BY UNIT'],
    ['Material', 'Quantity', 'Unit', 'Amount (INR)']
  ];
  if (report.materialSummary.length > 0) {
    report.materialSummary.forEach((m) => {
      matRows.push([m.category_name, m.quantity, m.unit, m.amount]);
    });
  } else {
    matRows.push(['No materials purchased in this period', 0, '', 0]);
  }
  if (report.charges.transport > 0 || report.charges.other > 0 || report.charges.discount > 0 || report.charges.priorCancellationsTotal !== 0) {
    matRows.push(['Items Subtotal', '', '', report.itemsSubtotal]);
    if (report.charges.transport > 0) matRows.push(['Transport Charges', '', '', report.charges.transport]);
    if (report.charges.other > 0) matRows.push(['Other Charges', '', '', report.charges.other]);
    if (report.charges.discount > 0) matRows.push(['Discount', '', '', -report.charges.discount]);
    if (report.charges.priorCancellationsTotal !== 0) matRows.push(['Prior Purchase Cancellations', '', '', report.charges.priorCancellationsTotal]);
  }
  matRows.push(['Total Material Expenses', '', '', report.materialExpense]);

  if (report.activePurchases.length > 0) {
    matRows.push(
      [],
      ['PURCHASE DETAILS (invoice totals counted once per invoice)'],
      ['Date', 'Invoice', 'Vendor', 'Material', 'Quantity', 'Unit', 'Rate (INR)', 'Item Cost (INR)', 'Transport (INR)', 'Other (INR)', 'Discount (INR)', 'Purchase Total (INR)', 'Paid (INR)', 'Pending (INR)']
    );
    report.activePurchases.forEach((p) => {
      (p.items || []).forEach((item, idx) => {
        matRows.push([
          formatDateIndian(p.date),
          p.invoice || '',
          p.vendor,
          item.category_name,
          Number(item.quantity),
          item.unit,
          Number(item.rate),
          Number(item.cost),
          ...(idx === 0
            ? [Number(p.transport || 0), Number(p.other || 0), Number(p.discount || 0), Number(p.total || 0), Number(p.paid || 0), Number(p.pending || 0)]
            : ['', '', '', '', '', ''])
        ]);
      });
    });
  }
  XLSX.utils.book_append_sheet(
    wb,
    sanitizeSheet(matRows, [
      { wch: 14 }, { wch: 14 }, { wch: 24 }, { wch: 20 }, { wch: 12 }, { wch: 12 }, { wch: 14 },
      { wch: 16 }, { wch: 14 }, { wch: 12 }, { wch: 12 }, { wch: 18 }, { wch: 14 }, { wch: 14 }
    ]),
    'Material Expenses'
  );

  // Sheet 4: Vendor Breakdown (when vendors exist)
  if (report.vendors.length > 0) {
    const vendorRows = [
      ['Attendly — Site Vendor Breakdown'],
      ['Site', report.siteName],
      ['Period', report.period],
      [],
      ['Vendor', 'Period Expenses (INR)', 'Paid Against Period Purchases (INR)', 'Pending on Period Purchases (INR)', 'All-History Vendor Dues (INR)']
    ];
    report.vendors.forEach((v) => {
      vendorRows.push([v.vendor_name, v.material_expenses, v.paid, v.pending, v.current_vendor_dues]);
    });
    XLSX.utils.book_append_sheet(
      wb,
      sanitizeSheet(vendorRows, [{ wch: 28 }, { wch: 22 }, { wch: 28 }, { wch: 28 }, { wch: 26 }]),
      'Vendor Breakdown'
    );
  }

  const safeSiteName = report.siteName.replace(/\s+/g, '_');
  const filename = report.start && report.end
    ? `Site_Expense_Report_${safeSiteName}_${report.start}_${report.end}.xlsx`
    : `Site_Report_${safeSiteName}_${monthName}_${year}.xlsx`;
  return deliverExcel({ workbook: wb, filename, title: `Site Expense Report — ${report.siteName}` });
};

/**
 * 3. Export Monthly Payroll as .xlsx (with Summary and Worker Details sheets)
 */
export const exportMonthlyPayrollExcel = async ({
  payrollData,
  monthName,
  year
}) => {
  const wb = XLSX.utils.book_new();

  const { totals, worker_summaries: workers } = toPayrollReportData(payrollData);
  const generatedDate = formatIndianDateTime();

  // Sheet 1: Summary Overview
  const summaryData = [
    ['Attendly — Monthly Payroll Summary'],
    ['Billing Month', `${monthName} ${year}`],
    ['Generated On', generatedDate],
    [],
    ['FINANCIAL KPI TOTALS'],
    ['Total Workers', parseInt(totals.total_workers || workers.length, 10)],
    ['Total Work Days', parseFloat(totals.total_work_units || 0)],
    ['Total Gross Wages (INR)', parseFloat(totals.total_gross_wages || 0)],
    ['Total Cash Advances (INR)', parseFloat(totals.total_advances || 0)],
    ['Total Net Payable (INR)', parseFloat(totals.total_net_payable || 0)]
  ];

  const wsSummary = XLSX.utils.aoa_to_sheet(summaryData);
  wsSummary['!cols'] = [{ wch: 30 }, { wch: 24 }];
  XLSX.utils.book_append_sheet(wb, wsSummary, 'Summary');

  // Sheet 2: Worker Details
  const detailsData = [
    ['Attendly — Worker Payroll Details'],
    ['Billing Month', `${monthName} ${year}`],
    ['Generated On', generatedDate],
    [],
    ['S.No', 'Worker Name', 'Daily Wage (INR)', 'Days Worked', 'Gross Wages (INR)', 'Advances (INR)', 'Net Payable (INR)']
  ];

  if (workers.length > 0) {
    workers.forEach((w, idx) => {
      detailsData.push([
        idx + 1,
        w.worker_name,
        parseFloat(w.daily_wage || 0),
        parseFloat(w.total_work_units || 0),
        parseFloat(w.gross_earnings || 0),
        parseFloat(w.total_advances || 0),
        parseFloat(w.net_payable || 0)
      ]);
    });
  } else {
    detailsData.push(['-', 'No worker payroll records', 0, 0, 0, 0, 0]);
  }

  // Totals row
  detailsData.push([
    'Total',
    '',
    '',
    parseFloat(totals.total_work_units || 0),
    parseFloat(totals.total_gross_wages || 0),
    parseFloat(totals.total_advances || 0),
    parseFloat(totals.total_net_payable || 0)
  ]);

  const wsDetails = XLSX.utils.aoa_to_sheet(detailsData);
  wsDetails['!cols'] = [
    { wch: 8 },  // S.No
    { wch: 28 }, // Worker Name
    { wch: 18 }, // Daily Wage
    { wch: 16 }, // Days Worked
    { wch: 20 }, // Gross Wages
    { wch: 18 }, // Advances
    { wch: 20 }  // Net Payable
  ];
  XLSX.utils.book_append_sheet(wb, wsDetails, 'Worker Details');

  const filename = `Payroll_${monthName}_${year}.xlsx`;
  return deliverExcel({ workbook: wb, filename, title: `Monthly Payroll — ${monthName} ${year}` });
};
