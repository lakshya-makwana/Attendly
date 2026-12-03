import {
  buildMaterialPurchaseReportData,
  buildVendorLedgerData,
  safeExcelText,
} from './materialReportData.js';
import {formatDateIndian} from './dateUtils.js';
import {pdfRs, qty} from './materials.js';

const sanitizeSheet = (XLSX, aoa, cols) => {
  const safeRows = aoa.map(row =>
    row.map(v => (typeof v === 'number' ? v : safeExcelText(v ?? ''))),
  );
  const sheet = XLSX.utils.aoa_to_sheet(safeRows);
  sheet['!cols'] = cols;
  // Defensive invariant: user data must never become formula cells.
  Object.entries(sheet).forEach(([key, cell]) => {
    if (!key.startsWith('!') && cell.f) delete cell.f;
  });
  return sheet;
};

const addPdfFooter = (doc, label) => {
  const pageCount = doc.internal.getNumberOfPages();
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageHeight = doc.internal.pageSize.getHeight();
  for (let i = 1; i <= pageCount; i++) {
    doc.setPage(i);
    doc.setDrawColor(228, 228, 231);
    doc.setLineWidth(0.4);
    doc.line(14, pageHeight - 12, pageWidth - 14, pageHeight - 12);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8);
    doc.setTextColor(113, 113, 122);
    doc.text(`Attendly • ${label}`, 14, pageHeight - 7);
    doc.text(`Page ${i} of ${pageCount}`, pageWidth - 14, pageHeight - 7, {align: 'right'});
  }
};

export const exportMaterialExcel = async (data, title) => {
  const [XLSX, {deliverExcel}] = await Promise.all([import('xlsx'), import('./excelExport.js')]);
  const wb = XLSX.utils.book_new();

  if (data?.vendor) {
    const ledger = buildVendorLedgerData(data);

    // Sheet 1: Vendor Summary & Reconciliation
    const summaryRows = [
      ['Attendly — Vendor Ledger'],
      ['Vendor Name', ledger.vendor.name],
      ...(ledger.vendor.phone ? [['Contact', ledger.vendor.phone]] : []),
      ...(ledger.vendor.address ? [['Address', ledger.vendor.address]] : []),
      ...(ledger.vendor.gstin ? [['GSTIN', ledger.vendor.gstin]] : []),
      ['Statement Period', ledger.periodLabel],
      [],
      ['OVERALL SUMMARY — SELECTED PERIOD PURCHASES (INR)'],
      ['Total Purchases (INR)', ledger.summary.totalPurchases],
      ['Paid Against Period Purchases (INR)', ledger.summary.paid],
      ['Pending on Period Purchases (INR)', ledger.summary.pending],
      [],
      ['FINAL STATEMENT RECONCILIATION (INR)'],
      ['Opening Outstanding Balance (INR)', ledger.reconciliation.openingOutstanding],
      ['Opening Balances Added in Period — Net (INR)', ledger.reconciliation.openingAddedNet],
      ['Purchases During Period — Net (INR)', ledger.reconciliation.purchasesNet],
      ['Payments During Period — Net (INR)', ledger.reconciliation.paymentsNet],
      ['Closing Outstanding Balance as of Period End (INR)', ledger.reconciliation.closingOutstanding],
      ['Current Outstanding Balance Today (INR)', ledger.reconciliation.currentOutstanding],
    ];
    XLSX.utils.book_append_sheet(wb, sanitizeSheet(XLSX, summaryRows, [{wch: 46}, {wch: 28}]), 'Vendor Summary');

    // Sheet 2: Site-wise Purchases
    const purchaseRows = [
      ['Attendly — Site-wise Purchases'],
      ['Vendor', ledger.vendor.name],
      ['Period', ledger.periodLabel],
      [],
      ['Site', 'Date', 'Invoice', 'Material', 'Quantity', 'Unit', 'Rate (INR)', 'Item Cost (INR)', 'Transport (INR)', 'Other (INR)', 'Discount (INR)', 'Purchase Total (INR)', 'Paid (INR)', 'Pending (INR)'],
    ];
    if (ledger.siteGroups.length === 0) {
      purchaseRows.push(['No purchases in this period', '', '', '', 0, '', 0, 0, 0, 0, 0, 0, 0, 0]);
    } else {
      ledger.siteGroups.forEach(group => {
        group.purchases.forEach(p => {
          (p.items || []).forEach((item, idx) => {
            purchaseRows.push([
              group.siteName,
              formatDateIndian(p.date),
              p.invoice || '',
              item.category_name,
              Number(item.quantity),
              item.unit,
              Number(item.rate),
              Number(item.cost),
              ...(idx === 0
                ? [
                    Number(p.transport || 0),
                    Number(p.other || 0),
                    Number(p.discount || 0),
                    Number(p.total || 0),
                    Number(p.paid || 0),
                    Number(p.pending || 0),
                  ]
                : ['', '', '', '', '', '']),
            ]);
          });
        });
        if (group.purchases.length > 0) {
          purchaseRows.push([
            `${group.siteName} Subtotal`, '', '', '', '', '', '', '', '', '', '',
            group.purchaseTotal, group.paid, group.pending,
          ]);
        }
        group.openings.forEach(o => {
          purchaseRows.push([
            `${group.siteName} (Opening Balance)`,
            formatDateIndian(o.date),
            '',
            'Existing Vendor Dues',
            '',
            '',
            '',
            '',
            '',
            '',
            '',
            Number(o.total || 0),
            Number(o.paid || 0),
            Number(o.pending || 0),
          ]);
        });
      });
    }
    XLSX.utils.book_append_sheet(
      wb,
      sanitizeSheet(XLSX, purchaseRows, [
        {wch: 24}, {wch: 13}, {wch: 14}, {wch: 20}, {wch: 12}, {wch: 12}, {wch: 14},
        {wch: 16}, {wch: 14}, {wch: 12}, {wch: 12}, {wch: 18}, {wch: 14}, {wch: 14},
      ]),
      'Site-wise Purchases',
    );

    // Sheet 3: Payment History & Allocations
    const paymentRows = [
      ['Attendly — Payment History & Site Allocations'],
      ['Vendor', ledger.vendor.name],
      ['Period', ledger.periodLabel],
      [],
      ['PAYMENT TRANSACTIONS (actual payment once per row)'],
      ['Date', 'Payment #', 'Sites Allocated', 'Method', 'Reference', 'Payment Amount (INR)', 'Status / Notes'],
    ];
    if (ledger.payments.length === 0) {
      paymentRows.push(['No payments in this period', '', '', '', '', 0, '']);
    } else {
      ledger.payments.forEach(p => {
        const siteSummary = p.allocations.map(a => `${a.site || `Site #${a.site_id}`}: Rs. ${Number(a.amount)}`).join('; ');
        const statusText = p.reversed_on
          ? `Reversed ${formatDateIndian(p.reversed_on)}: ${p.correction_reason || ''}`
          : (p.notes || 'Active');
        paymentRows.push([
          formatDateIndian(p.date),
          p.id,
          siteSummary,
          p.method,
          p.reference || '',
          Number(p.total || 0),
          statusText,
        ]);
      });
      paymentRows.push(['Total Payments (Net Reversals)', '', '', '', '', ledger.totalPaymentsNet, '']);
      paymentRows.push(
        [],
        ['SITE-WISE ALLOCATION BREAKDOWN'],
        ['Date', 'Payment #', 'Site', 'Target', 'Allocated Amount (INR)'],
      );
      ledger.payments.forEach(p => {
        p.allocations.forEach(a => {
          paymentRows.push([
            formatDateIndian(p.date),
            p.id,
            a.site || `Site #${a.site_id}`,
            a.purchase_id ? `Purchase #${a.purchase_id}` : `Opening balance #${a.opening_id}`,
            Number(a.amount || 0),
          ]);
        });
      });
    }
    XLSX.utils.book_append_sheet(
      wb,
      sanitizeSheet(XLSX, paymentRows, [{wch: 14}, {wch: 12}, {wch: 36}, {wch: 18}, {wch: 20}, {wch: 20}, {wch: 32}]),
      'Payment History',
    );

    if (ledger.cancelledPurchases.length > 0 || ledger.cancelledOpenings.length > 0) {
      const adjRows = [
        ['Corrections & Cancellations'],
        ['Type', 'Date', 'Site', 'Cancelled On', 'Reason', 'Original Amount (INR)', 'Period Impact (INR)'],
      ];
      ledger.cancelledPurchases.forEach(p => {
        adjRows.push([
          `Purchase #${p.id}`,
          formatDateIndian(p.date),
          p.site,
          formatDateIndian(p.cancelled_on),
          p.correction_reason || '',
          Number(p.total || 0),
          Number(p.expense_in_period ?? 0),
        ]);
      });
      ledger.cancelledOpenings.forEach(o => {
        adjRows.push([
          `Opening #${o.id}`,
          formatDateIndian(o.date),
          o.site,
          formatDateIndian(o.cancelled_on),
          o.correction_reason || '',
          Number(o.total || 0),
          Number(o.effect_in_period ?? 0),
        ]);
      });
      XLSX.utils.book_append_sheet(
        wb,
        sanitizeSheet(XLSX, adjRows, [{wch: 16}, {wch: 13}, {wch: 22}, {wch: 13}, {wch: 32}, {wch: 20}, {wch: 20}]),
        'Adjustments',
      );
    }

    const safeName = ledger.vendor.name.replace(/\s+/g, '_');
    return deliverExcel({
      workbook: wb,
      filename: `Vendor_Ledger_${safeName}_${data.start}_${data.end}.xlsx`,
      title: `Vendor Ledger — ${ledger.vendor.name}`,
    });
  }

  // Material Purchase Report Excel
  const report = buildMaterialPurchaseReportData(data);
  const summarySheet = [
    ['Attendly — Material Purchase Report'],
    ['Reporting Period', report.periodLabel],
    ['Site', report.siteName],
    ['Vendor', report.vendorName],
    [],
    ['SUMMARY (INR)'],
    ['Total Purchases (INR)', report.totalPurchases],
    ['Paid Against These Purchases (INR)', report.paid],
    ['Pending on These Purchases (INR)', report.pending],
  ];
  XLSX.utils.book_append_sheet(wb, sanitizeSheet(XLSX, summarySheet, [{wch: 36}, {wch: 26}]), 'Summary');

  const purchaseSheet = [
    ['Attendly — Purchase Details (invoice totals counted once per invoice)'],
    ['Period', report.periodLabel],
    [],
    ['Date', 'Invoice', 'Site', 'Vendor', 'Material', 'Quantity', 'Unit', 'Rate (INR)', 'Item Cost (INR)', 'Transport (INR)', 'Other (INR)', 'Discount (INR)', 'Purchase Total (INR)', 'Paid (INR)', 'Pending (INR)', 'Cancellation', 'Net Expense (INR)'],
  ];
  (data?.purchases || []).forEach(p => {
    (p.items || []).forEach((item, idx) => {
      purchaseSheet.push([
        formatDateIndian(p.date),
        p.invoice || '',
        p.site,
        p.vendor,
        item.category_name,
        Number(item.quantity),
        item.unit,
        Number(item.rate),
        Number(item.cost),
        ...(idx === 0
          ? [
              Number(p.transport || 0),
              Number(p.other || 0),
              Number(p.discount || 0),
              Number(p.total || 0),
              Number(p.paid || 0),
              Number(p.pending || 0),
              p.cancelled_on ? `${formatDateIndian(p.cancelled_on)}: ${p.correction_reason}` : '',
              Number(p.expense_in_period ?? p.total),
            ]
          : ['', '', '', '', '', '', '', '']),
      ]);
    });
  });
  XLSX.utils.book_append_sheet(
    wb,
    sanitizeSheet(XLSX, purchaseSheet, [
      {wch: 13}, {wch: 14}, {wch: 22}, {wch: 22}, {wch: 18}, {wch: 12}, {wch: 12}, {wch: 14},
      {wch: 16}, {wch: 14}, {wch: 12}, {wch: 12}, {wch: 16}, {wch: 14}, {wch: 14}, {wch: 24}, {wch: 16},
    ]),
    'Purchase Details',
  );

  const breakdownSheet = [
    ['Attendly — Material Breakdown by Compatible Units'],
    ['Period', report.periodLabel],
    [],
    ['Material', 'Quantity', 'Unit', 'Amount (INR)'],
  ];
  report.materialBreakdown.forEach(m => {
    breakdownSheet.push([m.category_name, m.quantity, m.unit, m.amount]);
  });
  if (report.charges.transport > 0 || report.charges.other > 0 || report.charges.discount > 0 || report.charges.priorCancellationsTotal !== 0) {
    breakdownSheet.push([], ['Items Subtotal (INR)', '', '', report.itemsSubtotal]);
    if (report.charges.transport > 0) breakdownSheet.push(['Transport Charges (INR)', '', '', report.charges.transport]);
    if (report.charges.other > 0) breakdownSheet.push(['Additional Charges (INR)', '', '', report.charges.other]);
    if (report.charges.discount > 0) breakdownSheet.push(['Discount (INR)', '', '', -report.charges.discount]);
    if (report.charges.priorCancellationsTotal !== 0) {
      breakdownSheet.push(['Prior Purchase Cancellations (INR)', '', '', report.charges.priorCancellationsTotal]);
    }
    breakdownSheet.push(['Total Material Expenses (INR)', '', '', report.materialExpensesNet]);
  }
  XLSX.utils.book_append_sheet(
    wb,
    sanitizeSheet(XLSX, breakdownSheet, [{wch: 28}, {wch: 14}, {wch: 14}, {wch: 20}]),
    'Material Breakdown',
  );

  return deliverExcel({workbook: wb, filename: `Materials_${data.start}_${data.end}.xlsx`, title: title || 'Material Purchase Report'});
};

const exportVendorLedgerPdf = async (data, jsPDF, autoTable, deliverPdf) => {
  const ledger = buildVendorLedgerData(data);
  const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});

  // Section A — Header & Vendor Details
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(9, 9, 11);
  doc.text('ATTENDLY', 14, 20);

  doc.setFontSize(10);
  doc.setTextColor(82, 82, 91);
  doc.text('VENDOR LEDGER', 14, 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(113, 113, 122);
  doc.text(`Statement period: ${ledger.periodLabel}`, 196, 20, {align: 'right'});

  const metaLines = [
    ledger.vendor.phone ? `Contact: ${ledger.vendor.phone}` : null,
    ledger.vendor.address ? `Address: ${ledger.vendor.address}` : null,
    ledger.vendor.gstin ? `GSTIN: ${ledger.vendor.gstin}` : null,
  ].filter(Boolean);
  const boxHeight = 14 + metaLines.length * 4.8;
  doc.setDrawColor(228, 228, 231);
  doc.setFillColor(244, 244, 245);
  doc.roundedRect(14, 31, 182, boxHeight, 2, 2, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(12);
  doc.setTextColor(9, 9, 11);
  doc.text(ledger.vendor.name, 18, 38);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(82, 82, 91);
  metaLines.forEach((line, idx) => {
    doc.text(line, 18, 44 + idx * 4.8);
  });

  let y = 31 + boxHeight + 6;

  // Section B — Overall Financial Summary
  autoTable(doc, {
    startY: y,
    margin: {left: 14, right: 14},
    head: [['Total Purchases', 'Paid', 'Pending']],
    body: [[pdfRs(ledger.summary.totalPurchases), pdfRs(ledger.summary.paid), pdfRs(ledger.summary.pending)]],
    theme: 'plain',
    headStyles: {fillColor: [9, 9, 11], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5, halign: 'right'},
    bodyStyles: {fontSize: 10.5, fontStyle: 'bold', textColor: [9, 9, 11], halign: 'right', fillColor: [250, 250, 250]},
    columnStyles: {0: {cellWidth: 60.6}, 1: {cellWidth: 60.6}, 2: {cellWidth: 60.8}},
    didParseCell: d => {
      if (d.section === 'head' && d.column.index === 0) d.cell.styles.halign = 'left';
      if (d.section === 'body' && d.column.index === 0) d.cell.styles.halign = 'left';
    },
    didDrawCell: d => {
      doc.setDrawColor(228, 228, 231);
      doc.setLineWidth(0.3);
      doc.rect(d.cell.x, d.cell.y, d.cell.width, d.cell.height);
    },
  });
  y = doc.lastAutoTable.finalY + 9;

  // Section C — Site-wise Purchase Tables
  if (ledger.siteGroups.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9);
    doc.setTextColor(113, 113, 122);
    doc.text('No active purchases recorded in this period.', 14, y);
    y += 9;
  } else {
    ledger.siteGroups.forEach(group => {
      if (y > 240) { doc.addPage(); y = 18; }
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10.5);
      doc.setTextColor(9, 9, 11);
      doc.text(`Site: ${group.siteName}`, 14, y);

      if (group.purchases.length > 0) {
        const rows = [];
        group.purchases.forEach(p => {
          (p.items || []).forEach((item, idx) => {
            rows.push([
              idx === 0 ? formatDateIndian(p.date) : '',
              idx === 0 && p.invoice ? `${item.category_name} (${p.invoice})` : item.category_name,
              `${qty(item.quantity)} ${item.unit}`,
              pdfRs(item.rate, 4),
              pdfRs(item.cost),
            ]);
          });
          const adj = [];
          if (Number(p.transport || 0) > 0) adj.push(`Transport ${pdfRs(p.transport)}`);
          if (Number(p.other || 0) > 0) adj.push(`Other ${pdfRs(p.other)}`);
          if (Number(p.discount || 0) > 0) adj.push(`Discount -${pdfRs(p.discount)}`);
          if (adj.length > 0) {
            rows.push(['', `Invoice adjustments: ${adj.join(', ')}`, '', '', pdfRs(p.total)]);
          }
        });
        rows.push([
          'Site Total',
          `Paid: ${pdfRs(group.paid)}`,
          {content: `Pending: ${pdfRs(group.pending)}`, colSpan: 2, styles: {halign: 'right'}},
          pdfRs(group.purchaseTotal),
        ]);

        autoTable(doc, {
          startY: y + 3,
          margin: {left: 14, right: 14},
          showHead: 'everyPage',
          head: [['Date', 'Material', 'Quantity', 'Rate', 'Amount']],
          body: rows,
          theme: 'plain',
          headStyles: {fillColor: [9, 9, 11], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5},
          bodyStyles: {fontSize: 8.5, textColor: [9, 9, 11]},
          columnStyles: {
            0: {cellWidth: 24},
            1: {cellWidth: 68, fontStyle: 'bold'},
            2: {cellWidth: 30, halign: 'right'},
            3: {cellWidth: 28, halign: 'right'},
            4: {cellWidth: 32, halign: 'right', fontStyle: 'bold'},
          },
          didParseCell: d => {
            if (d.section === 'head' && d.column.index >= 2) {
              d.cell.styles.halign = 'right';
            }
            if (d.section === 'body' && d.row.index === rows.length - 1) {
              d.cell.styles.fillColor = [244, 244, 245];
              d.cell.styles.fontStyle = 'bold';
            }
          },
          didDrawCell: d => {
            if (d.section === 'body') {
              doc.setDrawColor(228, 228, 231);
              doc.setLineWidth(0.3);
              doc.line(d.cell.x, d.cell.y + d.cell.height, d.cell.x + d.cell.width, d.cell.y + d.cell.height);
            }
          },
        });
        y = doc.lastAutoTable.finalY + 4;
      } else {
        y += 4;
      }

      if (group.openings.length > 0) {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(82, 82, 91);
        group.openings.forEach(o => {
          doc.text(
            `Site opening balance (${formatDateIndian(o.date)}): ${pdfRs(o.total)} · Paid ${pdfRs(o.paid)} · Pending ${pdfRs(o.pending)}`,
            14,
            y + 2,
          );
          y += 5;
        });
      }
      y += 6;
    });
  }

  // Section D — Payment History
  if (y > 235) { doc.addPage(); y = 18; }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(9, 9, 11);
  doc.text('Payment History', 14, y);

  if (ledger.payments.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(113, 113, 122);
    doc.text('No payments recorded in this period.', 14, y + 5);
    y += 12;
  } else {
    const payRows = ledger.payments.map(p => {
      const siteDesc = p.allocations.length > 1
        ? p.allocations.map(a => `${a.site || `Site #${a.site_id}`}: ${pdfRs(a.amount)}`).join(' · ')
        : (p.allocations[0]?.site || '—');
      const methodRef = [p.method, p.reference].filter(Boolean).join(' · ');
      const statusSuffix = p.reversed_on ? ` [Reversed ${formatDateIndian(p.reversed_on)}]` : '';
      return [
        formatDateIndian(p.date),
        siteDesc,
        methodRef + statusSuffix,
        pdfRs(p.total),
      ];
    });
    payRows.push([{content: 'Total Payments (Net)', colSpan: 2, styles: {halign: 'left'}}, '', pdfRs(ledger.totalPaymentsNet)]);

    autoTable(doc, {
      startY: y + 3,
      margin: {left: 14, right: 14},
      showHead: 'everyPage',
      head: [['Date', 'Site / Allocation', 'Method & Reference', 'Amount']],
      body: payRows,
      theme: 'plain',
      headStyles: {fillColor: [9, 9, 11], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5},
      bodyStyles: {fontSize: 8.5, textColor: [9, 9, 11]},
      columnStyles: {
        0: {cellWidth: 24},
        1: {cellWidth: 74},
        2: {cellWidth: 50},
        3: {cellWidth: 34, halign: 'right', fontStyle: 'bold'},
      },
      didParseCell: d => {
        if (d.section === 'head' && d.column.index === 3) {
          d.cell.styles.halign = 'right';
        }
        if (d.section === 'body' && d.row.index === payRows.length - 1) {
          d.cell.styles.fillColor = [244, 244, 245];
          d.cell.styles.fontStyle = 'bold';
        }
      },
      didDrawCell: d => {
        if (d.section === 'body') {
          doc.setDrawColor(228, 228, 231);
          doc.setLineWidth(0.3);
          doc.line(d.cell.x, d.cell.y + d.cell.height, d.cell.x + d.cell.width, d.cell.y + d.cell.height);
        }
      },
    });
    y = doc.lastAutoTable.finalY + 9;
  }

  // Section E — Final Statement
  if (y > 230) { doc.addPage(); y = 18; }
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(9, 9, 11);
  doc.text('Final Statement', 14, y);

  const recRows = [
    ['Opening outstanding balance', pdfRs(ledger.reconciliation.openingOutstanding)],
    ...(ledger.reconciliation.openingAddedNet !== 0
      ? [['Opening balances added (net)', pdfRs(ledger.reconciliation.openingAddedNet)]]
      : []),
    ['Purchases during period (net)', pdfRs(ledger.reconciliation.purchasesNet)],
    ['Payments during period (net)', `- ${pdfRs(ledger.reconciliation.paymentsNet)}`],
    [`Closing outstanding balance (as of ${formatDateIndian(ledger.end)})`, pdfRs(ledger.reconciliation.closingOutstanding)],
    ['Current outstanding balance (today)', pdfRs(ledger.reconciliation.currentOutstanding)],
  ];
  autoTable(doc, {
    startY: y + 3,
    margin: {left: 14, right: 14},
    body: recRows,
    theme: 'plain',
    bodyStyles: {fontSize: 9, textColor: [9, 9, 11]},
    columnStyles: {0: {cellWidth: 132}, 1: {cellWidth: 50, halign: 'right', fontStyle: 'bold'}},
    didParseCell: d => {
      if (d.row.index === recRows.length - 2) {
        d.cell.styles.fillColor = [244, 244, 245];
        d.cell.styles.fontStyle = 'bold';
        d.cell.styles.fontSize = 10;
      }
    },
    didDrawCell: d => {
      doc.setDrawColor(228, 228, 231);
      doc.setLineWidth(0.3);
      doc.line(d.cell.x, d.cell.y + d.cell.height, d.cell.x + d.cell.width, d.cell.y + d.cell.height);
    },
  });

  addPdfFooter(doc, `Vendor Ledger • ${ledger.vendor.name}`);
  const safeName = ledger.vendor.name.replace(/\s+/g, '_');
  return deliverPdf({
    doc,
    filename: `Vendor_Ledger_${safeName}_${data.start}_${data.end}.pdf`,
    title: `Vendor Ledger — ${ledger.vendor.name}`,
  });
};

const exportMaterialPurchasePdf = async (data, title, jsPDF, autoTable, deliverPdf) => {
  const report = buildMaterialPurchaseReportData(data);
  const doc = new jsPDF({orientation: 'portrait', unit: 'mm', format: 'a4'});

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(18);
  doc.setTextColor(9, 9, 11);
  doc.text('ATTENDLY', 14, 20);

  doc.setFontSize(10);
  doc.setTextColor(82, 82, 91);
  doc.text('MATERIAL PURCHASE REPORT', 14, 26);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(8.5);
  doc.setTextColor(113, 113, 122);
  doc.text(`Period: ${report.periodLabel}`, 196, 20, {align: 'right'});
  doc.text(`Site: ${report.siteName} · Vendor: ${report.vendorName}`, 196, 25, {align: 'right'});

  autoTable(doc, {
    startY: 32,
    margin: {left: 14, right: 14},
    head: [['Total Purchases', 'Paid Against Purchases', 'Pending on Purchases']],
    body: [[pdfRs(report.totalPurchases), pdfRs(report.paid), pdfRs(report.pending)]],
    theme: 'plain',
    headStyles: {fillColor: [9, 9, 11], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5, halign: 'right'},
    bodyStyles: {fontSize: 10.5, fontStyle: 'bold', textColor: [9, 9, 11], halign: 'right', fillColor: [250, 250, 250]},
    columnStyles: {0: {cellWidth: 60.6}, 1: {cellWidth: 60.6}, 2: {cellWidth: 60.8}},
    didParseCell: d => {
      if (d.column.index === 0) d.cell.styles.halign = 'left';
    },
    didDrawCell: d => {
      doc.setDrawColor(228, 228, 231);
      doc.setLineWidth(0.3);
      doc.rect(d.cell.x, d.cell.y, d.cell.width, d.cell.height);
    },
  });

  let y = doc.lastAutoTable.finalY + 9;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(10.5);
  doc.setTextColor(9, 9, 11);
  doc.text('Purchase Details', 14, y);

  if (report.activePurchases.length === 0) {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(113, 113, 122);
    doc.text('No purchases recorded in this period.', 14, y + 5);
    y += 12;
  } else {
    const detailRows = [];
    report.activePurchases.forEach(p => {
      (p.items || []).forEach((item, idx) => {
        detailRows.push([
          idx === 0 ? formatDateIndian(p.date) : '',
          idx === 0 ? `${p.vendor}\n${p.site}${p.invoice ? ` · ${p.invoice}` : ''}` : '',
          `${item.category_name} (${qty(item.quantity)} ${item.unit} × ${pdfRs(item.rate, 4)})`,
          pdfRs(item.cost),
          idx === 0 ? pdfRs(p.total) : '',
          idx === 0 ? pdfRs(p.paid) : '',
          idx === 0 ? pdfRs(p.pending) : '',
        ]);
      });
      const adj = [];
      if (Number(p.transport || 0) > 0) adj.push(`Transport ${pdfRs(p.transport)}`);
      if (Number(p.other || 0) > 0) adj.push(`Other ${pdfRs(p.other)}`);
      if (Number(p.discount || 0) > 0) adj.push(`Discount -${pdfRs(p.discount)}`);
      if (adj.length > 0) {
        detailRows.push(['', '', {content: `Charges / Discount: ${adj.join(', ')}`, styles: {fontStyle: 'normal', textColor: [82, 82, 91]}}, '', '', '', '']);
      }
    });

    autoTable(doc, {
      startY: y + 3,
      margin: {left: 14, right: 14},
      showHead: 'everyPage',
      head: [['Date', 'Vendor & Site', 'Material & Qty', 'Item Cost', 'Total', 'Paid', 'Pending']],
      body: detailRows,
      theme: 'plain',
      headStyles: {fillColor: [9, 9, 11], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 7.8},
      bodyStyles: {fontSize: 7.8, textColor: [9, 9, 11]},
      columnStyles: {
        0: {cellWidth: 20},
        1: {cellWidth: 38},
        2: {cellWidth: 52, fontStyle: 'bold'},
        3: {cellWidth: 18, halign: 'right'},
        4: {cellWidth: 18, halign: 'right', fontStyle: 'bold'},
        5: {cellWidth: 18, halign: 'right'},
        6: {cellWidth: 18, halign: 'right'},
      },
      didParseCell: d => {
        if (d.section === 'head' && d.column.index >= 3) {
          d.cell.styles.halign = 'right';
        }
      },
      didDrawCell: d => {
        if (d.section === 'body') {
          doc.setDrawColor(228, 228, 231);
          doc.setLineWidth(0.25);
          doc.line(d.cell.x, d.cell.y + d.cell.height, d.cell.x + d.cell.width, d.cell.y + d.cell.height);
        }
      },
    });
    y = doc.lastAutoTable.finalY + 9;
  }

  if (report.materialBreakdown.length > 0) {
    if (y > 235) { doc.addPage(); y = 18; }
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.setTextColor(9, 9, 11);
    doc.text('Material Breakdown', 14, y);

    const matRows = report.materialBreakdown.map(m => [m.category_name, `${qty(m.quantity)} ${m.unit}`, pdfRs(m.amount)]);
    if (report.charges.transport > 0 || report.charges.other > 0 || report.charges.discount > 0) {
      matRows.push(['Items Subtotal', '', pdfRs(report.itemsSubtotal)]);
      if (report.charges.transport > 0) matRows.push(['Transport Charges', '', pdfRs(report.charges.transport)]);
      if (report.charges.other > 0) matRows.push(['Additional Charges', '', pdfRs(report.charges.other)]);
      if (report.charges.discount > 0) matRows.push(['Discount', '', `- ${pdfRs(report.charges.discount)}`]);
      matRows.push(['Total Purchases', '', pdfRs(report.totalPurchases)]);
    }

    autoTable(doc, {
      startY: y + 3,
      margin: {left: 14, right: 14},
      showHead: 'everyPage',
      head: [['Material', 'Quantity', 'Amount']],
      body: matRows,
      theme: 'plain',
      headStyles: {fillColor: [9, 9, 11], textColor: [255, 255, 255], fontStyle: 'bold', fontSize: 8.5},
      bodyStyles: {fontSize: 8.5, textColor: [9, 9, 11]},
      columnStyles: {
        0: {cellWidth: 96, fontStyle: 'bold'},
        1: {cellWidth: 46, halign: 'right'},
        2: {cellWidth: 40, halign: 'right', fontStyle: 'bold'},
      },
      didParseCell: d => {
        if (d.section === 'head' && d.column.index >= 1) {
          d.cell.styles.halign = 'right';
        }
      },
      didDrawCell: d => {
        if (d.section === 'body') {
          doc.setDrawColor(228, 228, 231);
          doc.setLineWidth(0.3);
          doc.line(d.cell.x, d.cell.y + d.cell.height, d.cell.x + d.cell.width, d.cell.y + d.cell.height);
        }
      },
    });
  }

  addPdfFooter(doc, 'Material Purchase Report');
  return deliverPdf({doc, filename: `Materials_${data.start}_${data.end}.pdf`, title: title || 'Material Purchase Report'});
};

export const exportMaterialPdf = async (data, title) => {
  const [{jsPDF}, {autoTable}, {deliverPdf}] = await Promise.all([
    import('jspdf'),
    import('jspdf-autotable'),
    import('./pdfExport.js'),
  ]);
  if (data?.vendor) {
    return exportVendorLedgerPdf(data, jsPDF, autoTable, deliverPdf);
  }
  return exportMaterialPurchasePdf(data, title, jsPDF, autoTable, deliverPdf);
};
