/**
 * pdfExport.js
 * Generates genuine binary A4 PDF documents for Attendly using jsPDF and jspdf-autotable.
 *
 * Provides:
 * 1. exportSalarySlipPdf({ worker, sitesWorked, monthName, year })
 * 2. exportSiteReportPdf({ site, monthName, year })
 * 3. exportMonthlyPayrollPdf({ payrollData, monthName, year })
 *
 * Supports native iOS Web Share (AirPrint / Save to Files) and browser download fallback.
 */

import { jsPDF } from 'jspdf';
import { autoTable } from 'jspdf-autotable';
import { toPayrollReportData } from './payrollReportData.js';
import { buildSiteExpenseReportData } from './materialReportData.js';
import { pdfRs, qty } from './materials.js';
import { formatDateIndian } from './dateUtils.js';

export const formatIndianDate = (date = new Date()) => {
  const d = date instanceof Date ? date : new Date(date);
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const year = d.getFullYear();
  return `${day}/${month}/${year}`;
};

export const formatIndianDateTime = (date = new Date()) => {
  const d = date instanceof Date ? date : new Date(date);
  const dateStr = formatIndianDate(d);
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${dateStr}, ${hours}:${minutes}`;
};

export const formatINR = (val) => pdfRs(val, 2);

/**
 * Dispatches a generated PDF Blob via iOS Web Share or direct browser download.
 */
export const deliverPdf = async ({ doc, filename, title }) => {
  const blob = doc.output('blob');

  // Check if iOS Web Share with files is supported
  const isIOS =
    typeof navigator !== 'undefined' &&
    (/iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

  if (isIOS && typeof navigator !== 'undefined' && navigator.canShare) {
    try {
      const file = new File([blob], filename, { type: 'application/pdf' });
      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          title: title || 'Attendly Document',
          files: [file]
        });
        return { success: true, method: 'share' };
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        return { success: true, method: 'cancelled' };
      }
      console.warn('iOS PDF share failed, falling back to download:', err);
    }
  }

  // Desktop or fallback browser download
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
    console.error('PDF download failed:', err);
    throw err;
  }
};

/**
 * Helper to add standard Attendly brand header & footer to PDF documents
 */
const addPageDecoration = (doc, titleText, periodText) => {
  const pageCount = doc.internal.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();

  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);

    // Header bar line
    doc.setDrawColor(234, 88, 12); // #ea580c burnt orange
    doc.setLineWidth(1.2);
    doc.line(14, 10, pageWidth - 14, 10);

    // Footer divider line
    doc.setDrawColor(228, 228, 231); // #e4e4e7
    doc.setLineWidth(0.5);
    doc.line(14, pageHeight - 12, pageWidth - 14, pageHeight - 12);

    // Footer text
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(113, 113, 122); // #71717a
    doc.text('Attendly • Workforce & Payroll Management', 14, pageHeight - 7);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - 14, pageHeight - 7, { align: 'right' });
  }
};

/**
 * 1. Export Salary Slip as a real PDF
 */
export const exportSalarySlipPdf = async ({
  worker,
  sitesWorked = [],
  monthName,
  year
}) => {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const workerName = worker?.worker_name || 'Worker';
  const dailyWage = formatINR(worker?.daily_wage);
  const totalUnits = parseFloat(worker?.total_work_units || 0).toFixed(1);
  const grossWages = formatINR(worker?.gross_earnings);
  const advances = formatINR(worker?.total_advances);
  const netPayable = formatINR(worker?.net_payable);
  const generatedTime = formatIndianDateTime();

  // Attendly Brand Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(9, 9, 11);
  doc.text('Attendly', 14, 20);

  doc.setFontSize(10);
  doc.setTextColor(234, 88, 12);
  doc.text('SALARY SLIP', 14, 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(113, 113, 122);
  doc.text(`Billing Month: ${monthName} ${year}`, 196, 20, { align: 'right' });
  doc.text(`Generated: ${generatedTime}`, 196, 25, { align: 'right' });

  // Worker Detail Card
  doc.setDrawColor(228, 228, 231);
  doc.setFillColor(244, 244, 245);
  doc.roundedRect(14, 32, 182, 18, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(9, 9, 11);
  doc.text(workerName, 18, 40);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(113, 113, 122);
  doc.text(`Daily Wage Rate: `, 18, 46);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(9, 9, 11);
  doc.text(`${dailyWage} / day`, 45, 46);

  doc.setFont('helvetica', 'normal');
  doc.setTextColor(113, 113, 122);
  doc.text(`Total Days Worked: `, 120, 46);
  doc.setFont('helvetica', 'bold');
  doc.setTextColor(9, 9, 11);
  doc.text(`${totalUnits} days`, 152, 46);

  // Sites Worked Section Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(9, 9, 11);
  doc.text('Sites Worked & Deployments', 14, 58);

  // Sites Worked Table
  const sitesBody = sitesWorked.length > 0
    ? sitesWorked.map((site) => [
        site.site_name || 'No site assigned',
        `${parseFloat(site.work_units || 0).toFixed(1)} units`,
        formatINR(site.earnings)
      ])
    : [['No site assignments recorded this month', '0.0 units', 'Rs. 0']];

  autoTable(doc, {
    startY: 61,
    margin: { left: 14, right: 14 },
    head: [['Site Location', 'Work Units', 'Earnings']],
    body: sitesBody,
    theme: 'plain',
    headStyles: {
      fillColor: [244, 244, 245],
      textColor: [113, 113, 122],
      fontStyle: 'bold',
      fontSize: 8.5
    },
    bodyStyles: {
      fontSize: 9,
      textColor: [9, 9, 11]
    },
    columnStyles: {
      0: { cellWidth: 100, fontStyle: 'bold' },
      1: { cellWidth: 42, halign: 'right' },
      2: { cellWidth: 40, halign: 'right', fontStyle: 'bold' }
    },
    didDrawCell: (data) => {
      // Light bottom border on rows
      if (data.section === 'body') {
        doc.setDrawColor(244, 244, 245);
        doc.setLineWidth(0.3);
        doc.line(data.cell.x, data.cell.y + data.cell.height, data.cell.x + data.cell.width, data.cell.y + data.cell.height);
      }
    }
  });

  const finalY = doc.lastAutoTable.finalY + 8;

  // Pay Summary Section
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(9, 9, 11);
  doc.text('Monthly Pay Calculation', 14, finalY);

  const hasMultipleRates = Boolean(worker?.wage_breakdown && worker.wage_breakdown.length > 1);
  const paySummaryBody = [
    ['Total Work Units', `${totalUnits} days`]
  ];

  if (hasMultipleRates) {
    worker.wage_breakdown.forEach((wb) => {
      paySummaryBody.push([
        `Rate Breakdown (${parseFloat(wb.work_units).toFixed(1)} units @ ${formatINR(wb.rate)}/day)`,
        formatINR(wb.earnings)
      ]);
    });
  } else {
    paySummaryBody.push(['Formula', `${totalUnits} days × ${dailyWage}`]);
  }

  paySummaryBody.push(
    ['Gross Wages', grossWages],
    ['Less Total Advances', `− ${advances}`],
    ['Net Payable', netPayable]
  );

  autoTable(doc, {
    startY: finalY + 3,
    margin: { left: 14, right: 14 },
    body: paySummaryBody,
    theme: 'plain',
    bodyStyles: {
      fontSize: 9.5,
      textColor: [9, 9, 11]
    },
    columnStyles: {
      0: { cellWidth: 120 },
      1: { cellWidth: 62, halign: 'right', fontStyle: 'bold' }
    },
    didParseCell: (data) => {
      if (data.row.index === paySummaryBody.length - 2) {
        data.cell.styles.textColor = [220, 38, 38]; // red for advances
      }
      if (data.row.index === paySummaryBody.length - 1) {
        data.cell.styles.textColor = [234, 88, 12]; // orange for net payable
        data.cell.styles.fontSize = 11;
        data.cell.styles.fontStyle = 'bold';
      }
    },
    didDrawCell: (data) => {
      doc.setDrawColor(228, 228, 231);
      doc.setLineWidth(0.3);
      doc.line(data.cell.x, data.cell.y + data.cell.height, data.cell.x + data.cell.width, data.cell.y + data.cell.height);
    }
  });

  // Footer / decorations
  addPageDecoration(doc, 'Salary Slip', `${monthName} ${year}`);

  const safeWorkerName = workerName.replace(/\s+/g, '_');
  const filename = `Salary_Slip_${safeWorkerName}_${monthName}_${year}.pdf`;
  return deliverPdf({ doc, filename, title: `Salary Slip — ${workerName}` });
};

/**
 * 2. Export Combined Site Expense Report as a real PDF (backwards compatible with labour-only calls).
 */
export const exportSiteReportPdf = async ({
  site,
  monthName,
  year,
  materialReport = null,
  periodLabel = ''
}) => {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const report = buildSiteExpenseReportData({ site, materialReport, monthName, year, periodLabel });
  const generatedTime = formatIndianDateTime();
  const hasMaterials = Boolean(
    materialReport || report.materialExpense !== 0 || report.materialSummary.length > 0 || report.vendors.length > 0
  );

  // Brand Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(9, 9, 11);
  doc.text('Attendly', 14, 20);

  doc.setFontSize(9.5);
  doc.setTextColor(82, 82, 91);
  doc.text(hasMaterials ? 'SITE EXPENSE REPORT' : 'SITE LABOUR REPORT', 14, 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(113, 113, 122);
  doc.text(`Period: ${report.period}`, 196, 20, { align: 'right' });
  doc.text(`Generated: ${generatedTime}`, 196, 25, { align: 'right' });

  // Site & Financial Summary Box
  const headerBoxHeight = report.address ? 30 : 25;
  doc.setDrawColor(228, 228, 231);
  doc.setFillColor(244, 244, 245);
  doc.roundedRect(14, 31, 182, headerBoxHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(9, 9, 11);
  doc.text(report.siteName, 18, 38);

  if (report.address) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(113, 113, 122);
    doc.text(report.address, 18, 43.5);
  }

  const statY = report.address ? 51 : 46;
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(113, 113, 122);
  if (hasMaterials) {
    doc.text('Total Site Cost: ', 18, statY);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(9, 9, 11);
    doc.text(pdfRs(report.totalSiteCost), 43, statY);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(113, 113, 122);
    doc.text('Labour: ', 84, statY);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(9, 9, 11);
    doc.text(pdfRs(report.labourExpense), 97, statY);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(113, 113, 122);
    doc.text('Materials: ', 138, statY);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(9, 9, 11);
    doc.text(pdfRs(report.materialExpense), 155, statY);
  } else {
    doc.text('Workers: ', 18, statY);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(9, 9, 11);
    doc.text(`${report.workerCount}`, 33, statY);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(113, 113, 122);
    doc.text('Work Units: ', 65, statY);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(9, 9, 11);
    doc.text(report.totalUnits.toFixed(1), 84, statY);

    doc.setFont('helvetica', 'normal');
    doc.setTextColor(113, 113, 122);
    doc.text('Total Labour Expense: ', 122, statY);
    doc.setFont('helvetica', 'bold');
    doc.setTextColor(9, 9, 11);
    doc.text(pdfRs(report.labourExpense), 160, statY);
  }

  let y = 31 + headerBoxHeight + 8;

  // Section 1: Labour Expenses
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(9, 9, 11);
  doc.text(`Labour Expenses (${report.workerCount} workers · ${report.totalUnits.toFixed(1)} units)`, 14, y);

  const workerBody = report.workers.length > 0
    ? report.workers.map((w, idx) => {
        const hasMultipleRates = w.wage_breakdown && w.wage_breakdown.length > 1;
        const rateText = hasMultipleRates
          ? `Multiple (${w.wage_breakdown.map((b) => `${Number(b.work_units).toFixed(1)}@${pdfRs(b.rate)}`).join(', ')})`
          : pdfRs(w.daily_wage);
        return [
          String(idx + 1),
          w.worker_name,
          parseFloat(w.work_units || 0).toFixed(1),
          rateText,
          pdfRs(w.labour_expense)
        ];
      })
    : [['-', 'No workers logged attendance at this site', '0.0', 'Rs. 0', 'Rs. 0']];

  if (report.workers.length > 0) {
    workerBody.push(['', 'Labour Subtotal', report.totalUnits.toFixed(1), '', pdfRs(report.labourExpense)]);
  }

  autoTable(doc, {
    startY: y + 3,
    margin: { left: 14, right: 14 },
    showHead: 'everyPage',
    head: [['#', 'Worker Name', 'Units', 'Wage Rate', 'Total Cost']],
    body: workerBody,
    theme: 'plain',
    headStyles: { fillColor: [9, 9, 11], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
    bodyStyles: { fontSize: 8.5, textColor: [9, 9, 11] },
    columnStyles: {
      0: { cellWidth: 10, halign: 'center' },
      1: { cellWidth: 66, fontStyle: 'bold' },
      2: { cellWidth: 20, halign: 'center' },
      3: { cellWidth: 52, halign: 'right' },
      4: { cellWidth: 34, halign: 'right', fontStyle: 'bold' }
    },
    didParseCell: (data) => {
      if (report.workers.length > 0 && data.section === 'body' && data.row.index === workerBody.length - 1) {
        data.cell.styles.fillColor = [244, 244, 245];
        data.cell.styles.fontStyle = 'bold';
      }
    },
    didDrawCell: (data) => {
      if (data.section === 'body') {
        doc.setDrawColor(228, 228, 231);
        doc.setLineWidth(0.3);
        doc.line(data.cell.x, data.cell.y + data.cell.height, data.cell.x + data.cell.width, data.cell.y + data.cell.height);
      }
    }
  });

  y = doc.lastAutoTable.finalY + 9;

  // Section 2: Material Expenses
  if (hasMaterials) {
    if (y > 245) { doc.addPage(); y = 18; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(9, 9, 11);
    doc.text('Material Expenses', 14, y);

    if (report.materialSummary.length > 0 || report.charges.priorCancellationsTotal !== 0) {
      const matBody = report.materialSummary.map((m) => [
        m.category_name,
        `${qty(m.quantity)} ${m.unit}`,
        pdfRs(m.amount)
      ]);
      if (report.charges.transport > 0 || report.charges.other > 0 || report.charges.discount > 0 || report.charges.priorCancellationsTotal !== 0) {
        matBody.push(['Items Subtotal', '', pdfRs(report.itemsSubtotal)]);
        if (report.charges.transport > 0) matBody.push(['Transport Charges', '', pdfRs(report.charges.transport)]);
        if (report.charges.other > 0) matBody.push(['Additional Charges', '', pdfRs(report.charges.other)]);
        if (report.charges.discount > 0) matBody.push(['Discount', '', `- ${pdfRs(report.charges.discount)}`]);
        if (report.charges.priorCancellationsTotal !== 0) {
          matBody.push(['Prior Purchase Cancellations', '', pdfRs(report.charges.priorCancellationsTotal)]);
        }
      }
      matBody.push(['Total Material Expenses', '', pdfRs(report.materialExpense)]);

      autoTable(doc, {
        startY: y + 3,
        margin: { left: 14, right: 14 },
        showHead: 'everyPage',
        head: [['Material', 'Quantity', 'Amount']],
        body: matBody,
        theme: 'plain',
        headStyles: { fillColor: [9, 9, 11], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5 },
        bodyStyles: { fontSize: 8.5, textColor: [9, 9, 11] },
        columnStyles: {
          0: { cellWidth: 96, fontStyle: 'bold' },
          1: { cellWidth: 46, halign: 'right' },
          2: { cellWidth: 40, halign: 'right', fontStyle: 'bold' }
        },
        didParseCell: (data) => {
          if (data.section === 'body' && data.row.index === matBody.length - 1) {
            data.cell.styles.fillColor = [244, 244, 245];
            data.cell.styles.fontStyle = 'bold';
          }
        },
        didDrawCell: (data) => {
          if (data.section === 'body') {
            doc.setDrawColor(228, 228, 231);
            doc.setLineWidth(0.3);
            doc.line(data.cell.x, data.cell.y + data.cell.height, data.cell.x + data.cell.width, data.cell.y + data.cell.height);
          }
        }
      });
      y = doc.lastAutoTable.finalY + 7;
    } else {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8.5);
      doc.setTextColor(113, 113, 122);
      doc.text('No material purchases recorded in this period.', 14, y + 5);
      y += 11;
    }

    // Compact Purchase Details
    if (report.activePurchases.length > 0) {
      if (y > 240) { doc.addPage(); y = 18; }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(9, 9, 11);
      doc.text('Material Purchase Details', 14, y);

      const detailBody = [];
      for (const p of report.activePurchases) {
        const items = p.items || [];
        items.forEach((item, idx) => {
          detailBody.push([
            idx === 0 ? formatDateIndian(p.date) : '',
            item.category_name,
            `${qty(item.quantity)} ${item.unit}`,
            pdfRs(item.rate, 4),
            idx === 0 ? (p.invoice ? `${p.vendor} (${p.invoice})` : p.vendor) : '',
            pdfRs(item.cost)
          ]);
        });
        const adj = [];
        if (Number(p.transport || 0) > 0) adj.push(`Transport ${pdfRs(p.transport)}`);
        if (Number(p.other || 0) > 0) adj.push(`Other ${pdfRs(p.other)}`);
        if (Number(p.discount || 0) > 0) adj.push(`Discount -${pdfRs(p.discount)}`);
        if (adj.length > 0) {
          detailBody.push(['', `Invoice charges/discount (${adj.join(', ')})`, '', '', '', pdfRs(p.total)]);
        }
      }

      autoTable(doc, {
        startY: y + 3,
        margin: { left: 14, right: 14 },
        showHead: 'everyPage',
        head: [['Date', 'Material', 'Qty', 'Rate', 'Vendor', 'Amount']],
        body: detailBody,
        theme: 'plain',
        headStyles: { fillColor: [39, 39, 42], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
        bodyStyles: { fontSize: 8, textColor: [9, 9, 11] },
        columnStyles: {
          0: { cellWidth: 22 },
          1: { cellWidth: 44, fontStyle: 'bold' },
          2: { cellWidth: 26, halign: 'right' },
          3: { cellWidth: 24, halign: 'right' },
          4: { cellWidth: 40 },
          5: { cellWidth: 26, halign: 'right', fontStyle: 'bold' }
        },
        didDrawCell: (data) => {
          if (data.section === 'body') {
            doc.setDrawColor(228, 228, 231);
            doc.setLineWidth(0.25);
            doc.line(data.cell.x, data.cell.y + data.cell.height, data.cell.x + data.cell.width, data.cell.y + data.cell.height);
          }
        }
      });
      y = doc.lastAutoTable.finalY + 9;
    }

    // Section 3: Vendor Breakdown
    if (report.vendors.length > 0) {
      if (y > 240) { doc.addPage(); y = 18; }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(9, 9, 11);
      doc.text('Vendor Breakdown', 14, y);

      autoTable(doc, {
        startY: y + 3,
        margin: { left: 14, right: 14 },
        showHead: 'everyPage',
        head: [['Vendor', 'Period Expenses', 'Paid (Period)', 'Pending (Period)', 'All-History Dues']],
        body: report.vendors.map((v) => [
          v.vendor_name,
          pdfRs(v.material_expenses),
          pdfRs(v.paid),
          pdfRs(v.pending),
          pdfRs(v.current_vendor_dues)
        ]),
        theme: 'plain',
        headStyles: { fillColor: [9, 9, 11], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8 },
        bodyStyles: { fontSize: 8, textColor: [9, 9, 11] },
        columnStyles: {
          0: { cellWidth: 58, fontStyle: 'bold' },
          1: { cellWidth: 31, halign: 'right' },
          2: { cellWidth: 31, halign: 'right' },
          3: { cellWidth: 31, halign: 'right' },
          4: { cellWidth: 31, halign: 'right', fontStyle: 'bold' }
        },
        didDrawCell: (data) => {
          if (data.section === 'body') {
            doc.setDrawColor(228, 228, 231);
            doc.setLineWidth(0.3);
            doc.line(data.cell.x, data.cell.y + data.cell.height, data.cell.x + data.cell.width, data.cell.y + data.cell.height);
          }
        }
      });
      y = doc.lastAutoTable.finalY + 9;
    }

    // Section 4: Final Report Summary
    if (y > 240) { doc.addPage(); y = 18; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(9, 9, 11);
    doc.text('Final Site Cost Summary', 14, y);

    const finalRows = [
      ['Labour Expenses', pdfRs(report.labourExpense)],
      ['Material Expenses', pdfRs(report.materialExpense)],
      ['Total Site Cost (Labour + Materials)', pdfRs(report.totalSiteCost)],
      ['Vendor Payments Made (Selected Period)', pdfRs(report.materialPayments)],
      ['Current Unpaid Vendor Dues (All History)', pdfRs(report.currentVendorDues)]
    ];

    autoTable(doc, {
      startY: y + 3,
      margin: { left: 14, right: 14 },
      body: finalRows,
      theme: 'plain',
      bodyStyles: { fontSize: 9, textColor: [9, 9, 11] },
      columnStyles: { 0: { cellWidth: 132 }, 1: { cellWidth: 50, halign: 'right', fontStyle: 'bold' } },
      didParseCell: (data) => {
        if (data.row.index === 2) {
          data.cell.styles.fillColor = [244, 244, 245];
          data.cell.styles.fontStyle = 'bold';
          data.cell.styles.fontSize = 10;
        }
      },
      didDrawCell: (data) => {
        doc.setDrawColor(228, 228, 231);
        doc.setLineWidth(0.3);
        doc.line(data.cell.x, data.cell.y + data.cell.height, data.cell.x + data.cell.width, data.cell.y + data.cell.height);
      }
    });
  }

  addPageDecoration(doc, hasMaterials ? 'Site Expense Report' : 'Site Labour Report', report.period);

  const safeSiteName = report.siteName.replace(/\s+/g, '_');
  const filename = report.start && report.end
    ? `Site_Expense_Report_${safeSiteName}_${report.start}_${report.end}.pdf`
    : `Site_Report_${safeSiteName}_${monthName}_${year}.pdf`;
  return deliverPdf({ doc, filename, title: `Site Expense Report — ${report.siteName}` });
};

/**
 * 3. Export Monthly Payroll Summary as a real PDF
 */
export const exportMonthlyPayrollPdf = async ({
  payrollData,
  monthName,
  year
}) => {
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4'
  });

  const { totals, worker_summaries: workers } = toPayrollReportData(payrollData);
  const generatedTime = formatIndianDateTime();

  // Brand Header
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(9, 9, 11);
  doc.text('Attendly', 14, 20);

  doc.setFontSize(10);
  doc.setTextColor(234, 88, 12);
  doc.text('MONTHLY PAYROLL SUMMARY', 14, 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(113, 113, 122);
  doc.text(`Billing Month: ${monthName} ${year}`, 196, 20, { align: 'right' });
  doc.text(`Generated: ${generatedTime}`, 196, 25, { align: 'right' });

  // Summary Metrics Card
  doc.setDrawColor(228, 228, 231);
  doc.setFillColor(244, 244, 245);
  doc.roundedRect(14, 32, 182, 18, 2, 2, 'FD');

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(113, 113, 122);
  doc.text('TOTAL WORKERS', 18, 38);
  doc.text('TOTAL DAYS', 58, 38);
  doc.text('GROSS WAGES', 95, 38);
  doc.text('ADVANCES', 135, 38);
  doc.text('NET PAYABLE', 168, 38);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(9, 9, 11);
  doc.text(String(totals.total_workers || workers.length), 18, 45);
  doc.text(`${parseFloat(totals.total_work_units || 0).toFixed(1)}`, 58, 45);
  doc.text(formatINR(totals.total_gross_wages), 95, 45);

  doc.setTextColor(220, 38, 38);
  doc.text(`−${formatINR(totals.total_advances)}`, 135, 45);

  doc.setTextColor(234, 88, 12);
  doc.text(formatINR(totals.total_net_payable), 168, 45);

  // Worker Payroll Table
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(9, 9, 11);
  doc.text(`Worker Payroll Breakdown (${workers.length})`, 14, 58);

  const tableBody = workers.length > 0
    ? workers.map((w, idx) => [
        String(idx + 1),
        w.worker_name,
        formatINR(w.daily_wage),
        parseFloat(w.total_work_units || 0).toFixed(1),
        formatINR(w.gross_earnings),
        formatINR(w.total_advances),
        formatINR(w.net_payable)
      ])
    : [['-', 'No worker payroll records found for this month', '-', '-', '-', '-', '-']];

  autoTable(doc, {
    startY: 61,
    margin: { left: 14, right: 14 },
    showHead: 'everyPage',
    head: [['#', 'Worker Name', 'Daily Rate', 'Days', 'Gross Wages', 'Advances', 'Net Payable']],
    body: tableBody,
    theme: 'plain',
    headStyles: {
      fillColor: [9, 9, 11],
      textColor: [255, 255, 255],
      fontStyle: 'bold',
      fontSize: 8
    },
    bodyStyles: {
      fontSize: 8,
      textColor: [9, 9, 11]
    },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 50, fontStyle: 'bold' },
      2: { cellWidth: 26, halign: 'right' },
      3: { cellWidth: 16, halign: 'center' },
      4: { cellWidth: 28, halign: 'right' },
      5: { cellWidth: 26, halign: 'right', textColor: [220, 38, 38] },
      6: { cellWidth: 28, halign: 'right', fontStyle: 'bold', textColor: [9, 9, 11] }
    },
    didDrawCell: (data) => {
      if (data.section === 'body') {
        doc.setDrawColor(244, 244, 245);
        doc.setLineWidth(0.3);
        doc.line(data.cell.x, data.cell.y + data.cell.height, data.cell.x + data.cell.width, data.cell.y + data.cell.height);
      }
    }
  });

  // Footer / decorations
  addPageDecoration(doc, 'Monthly Payroll', `${monthName} ${year}`);

  const filename = `Payroll_${monthName}_${year}.pdf`;
  return deliverPdf({ doc, filename, title: `Monthly Payroll — ${monthName} ${year}` });
};
