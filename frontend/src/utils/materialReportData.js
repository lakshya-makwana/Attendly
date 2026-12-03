import {formatDateIndian} from './dateUtils.js';

// Explicit text cells prevent Excel formula interpretation, including leading whitespace/control text.
export const safeExcelText = value => {
  const text = String(value ?? '');
  const leading = text.split('').find(c => !/\s/.test(c) && c.charCodeAt(0) > 31);
  return leading && '=+-@'.includes(leading) ? "'" + text : text;
};

export const ledgerMaterials = (data, event) =>
  event.kind?.startsWith('Purchase')
    ? (data.purchases?.find(p => p.id === event.id)?.items || [])
        .map(i => `${i.category_name} · ${Number(i.quantity)} ${i.unit}`)
        .join('; ')
    : '';

const computeMaterialSummaryFallback = (purchases = [], start, end) => {
  const groups = new Map();
  let transport = 0;
  let other = 0;
  let discount = 0;
  let priorCancellationsTotal = 0;
  for (const p of purchases) {
    const inPeriod = (!start || p.date >= start) && (!end || p.date <= end);
    const cancelledInPeriod = Boolean(p.cancelled_on && (!start || p.cancelled_on >= start) && (!end || p.cancelled_on <= end));
    if (inPeriod && !cancelledInPeriod) {
      for (const item of p.items || []) {
        const key = `${item.category_id ?? item.category_name}::${item.unit}`;
        const prev = groups.get(key) || {
          category_id: item.category_id,
          category_name: item.category_name,
          unit: item.unit,
          quantity: 0,
          amount: 0,
        };
        prev.quantity += Number(item.quantity || 0);
        prev.amount += Number(item.cost || 0);
        groups.set(key, prev);
      }
      transport += Number(p.transport || 0);
      other += Number(p.other || 0);
      discount += Number(p.discount || 0);
    } else if (!inPeriod && cancelledInPeriod) {
      priorCancellationsTotal -= Number(p.total || 0);
    }
  }
  return {
    materialSummary: Array.from(groups.values()).sort((a, b) => b.amount - a.amount || a.category_name.localeCompare(b.category_name)),
    charges: {transport, other, discount, priorCancellationsTotal},
  };
};

/**
 * Authoritative view model for the Combined Site Expense Report (UI, PDF, Excel, Printable).
 * Works whether `materialReport` is supplied (full details) or omitted (labour-only fallback).
 */
export const buildSiteExpenseReportData = ({site, materialReport = null, monthName = '', year = '', periodLabel = ''}) => {
  const siteName = site?.site_name || materialReport?.site?.name || 'Site';
  const address = site?.address || materialReport?.site?.address || '';
  const period = periodLabel || (monthName && year ? `${monthName} ${year}` : monthName || '');
  const start = materialReport?.start || '';
  const end = materialReport?.end || '';

  const labourExpense = Number(site?.total_labour_expense ?? materialReport?.labour_expenses ?? 0);
  const materialExpense = Number(
    materialReport ? materialReport.material_expenses : (site?.material_expenses ?? 0),
  );
  const totalSiteCost = Number(site?.combined_expenses ?? (labourExpense + materialExpense));
  const materialPayments = Number(
    materialReport ? materialReport.payments_made : (site?.material_payments ?? 0),
  );
  const currentVendorDues = Number(
    materialReport ? materialReport.current_outstanding : (site?.current_vendor_dues ?? 0),
  );

  const workers = site?.workers || [];
  const workerCount = site?.unique_worker_count ?? workers.length;
  const totalUnits = Number(site?.total_work_units || 0);

  const purchases = materialReport?.purchases || [];
  const activePurchases = purchases.filter(p => !p.cancelled_on);
  const cancelledPurchases = purchases.filter(p => Boolean(p.cancelled_on));

  const fallback = computeMaterialSummaryFallback(purchases, start, end);
  const materialSummary = materialReport?.material_summary
    ? materialReport.material_summary.map(m => ({
        category_id: m.category_id,
        category_name: m.category_name,
        unit: m.unit,
        quantity: Number(m.quantity || 0),
        amount: Number(m.amount || 0),
      }))
    : fallback.materialSummary;

  const charges = materialReport?.charges_summary
    ? {
        transport: Number(materialReport.charges_summary.transport || 0),
        other: Number(materialReport.charges_summary.other || 0),
        discount: Number(materialReport.charges_summary.discount || 0),
        priorCancellationsTotal: Number(materialReport.charges_summary.prior_cancellations_total || 0),
      }
    : fallback.charges;

  const itemsSubtotal = materialSummary.reduce((sum, m) => sum + m.amount, 0);

  const vendors = (materialReport?.vendor_summary || []).map(v => ({
    vendor_id: v.vendor_id,
    vendor_name: v.vendor_name,
    material_expenses: Number(v.material_expenses || 0),
    purchases: Number(v.purchases || 0),
    paid: Number(v.paid || 0),
    pending: Number(v.pending || 0),
    current_vendor_dues: Number(v.current_vendor_dues || 0),
  }));

  return {
    siteName,
    address,
    period,
    start,
    end,
    labourExpense,
    materialExpense,
    totalSiteCost,
    materialPayments,
    currentVendorDues,
    workerCount,
    totalUnits,
    workers,
    materialSummary,
    itemsSubtotal,
    charges,
    purchases,
    activePurchases,
    cancelledPurchases,
    vendors,
  };
};

/**
 * Authoritative view model for the Material Purchase Report (materials purchased in period).
 */
export const buildMaterialPurchaseReportData = (data) => {
  const start = data?.start || '';
  const end = data?.end || '';
  const purchases = data?.purchases || [];
  const activePurchases = purchases.filter(p => !p.cancelled_on);
  const cancelledPurchases = purchases.filter(p => Boolean(p.cancelled_on));

  const computedTotal = activePurchases.reduce((s, p) => s + Number(p.total || 0), 0);
  const computedPaid = activePurchases.reduce((s, p) => s + Number(p.paid || 0), 0);
  const computedPending = activePurchases.reduce((s, p) => s + Number(p.pending || 0), 0);

  const totalPurchases = data?.period_purchase_total != null ? Number(data.period_purchase_total) : computedTotal;
  const paid = data?.paid != null ? Number(data.paid) : computedPaid;
  const pending = data?.pending != null ? Number(data.pending) : computedPending;

  const fallback = computeMaterialSummaryFallback(purchases, start, end);
  const materialBreakdown = data?.material_summary
    ? data.material_summary.map(m => ({
        category_id: m.category_id,
        category_name: m.category_name,
        unit: m.unit,
        quantity: Number(m.quantity || 0),
        amount: Number(m.amount || 0),
      }))
    : fallback.materialSummary;

  const charges = data?.charges_summary
    ? {
        transport: Number(data.charges_summary.transport || 0),
        other: Number(data.charges_summary.other || 0),
        discount: Number(data.charges_summary.discount || 0),
        priorCancellationsTotal: Number(data.charges_summary.prior_cancellations_total || 0),
      }
    : fallback.charges;

  const itemsSubtotal = materialBreakdown.reduce((sum, m) => sum + m.amount, 0);

  return {
    title: 'Material Purchase Report',
    start,
    end,
    periodLabel: start && end ? `${formatDateIndian(start)} – ${formatDateIndian(end)}` : '',
    siteName: data?.site?.name || 'All sites',
    vendorName: data?.vendor?.name || 'All vendors',
    totalPurchases,
    paid,
    pending,
    materialExpensesNet: Number(data?.material_expenses ?? totalPurchases),
    paymentsMade: Number(data?.payments_made ?? 0),
    openingBalanceActivity: Number(data?.opening_balance_activity ?? 0),
    closingOutstanding: Number(data?.closing_outstanding ?? 0),
    currentOutstanding: Number(data?.current_outstanding ?? 0),
    activePurchases,
    cancelledPurchases,
    materialBreakdown,
    itemsSubtotal,
    charges,
  };
};

/**
 * Authoritative view model for the approved Site-wise Vendor Ledger.
 */
export const buildVendorLedgerData = (data) => {
  const start = data?.start || '';
  const end = data?.end || '';
  const vendor = data?.vendor || {};
  const purchases = data?.purchases || [];
  const openings = data?.openings || [];
  const activePurchases = purchases.filter(p => !p.cancelled_on);
  const cancelledPurchases = purchases.filter(p => Boolean(p.cancelled_on));
  const activeOpenings = openings.filter(o => !o.cancelled_on);
  const cancelledOpenings = openings.filter(o => Boolean(o.cancelled_on));

  const totalPurchases = data?.period_purchase_total != null
    ? Number(data.period_purchase_total)
    : activePurchases.reduce((s, p) => s + Number(p.total || 0), 0);
  const paid = data?.paid != null
    ? Number(data.paid)
    : activePurchases.reduce((s, p) => s + Number(p.paid || 0), 0);
  const pending = data?.pending != null
    ? Number(data.pending)
    : activePurchases.reduce((s, p) => s + Number(p.pending || 0), 0);

  // Group active purchases and site-specific openings by site
  const siteMap = new Map();
  for (const p of activePurchases) {
    const key = p.site_id ?? p.site;
    const group = siteMap.get(key) || {
      siteId: p.site_id,
      siteName: p.site || 'Site',
      purchases: [],
      openings: [],
      purchaseTotal: 0,
      paid: 0,
      pending: 0,
    };
    group.purchases.push(p);
    group.purchaseTotal += Number(p.total || 0);
    group.paid += Number(p.paid || 0);
    group.pending += Number(p.pending || 0);
    siteMap.set(key, group);
  }
  for (const o of activeOpenings) {
    const key = o.site_id ?? o.site;
    const group = siteMap.get(key) || {
      siteId: o.site_id,
      siteName: o.site || 'Site',
      purchases: [],
      openings: [],
      purchaseTotal: 0,
      paid: 0,
      pending: 0,
    };
    group.openings.push(o);
    siteMap.set(key, group);
  }
  const siteGroups = Array.from(siteMap.values()).sort((a, b) => a.siteName.localeCompare(b.siteName));

  const allocationsByPayment = new Map();
  for (const a of data?.allocations || []) {
    const list = allocationsByPayment.get(a.payment_id) || [];
    list.push(a);
    allocationsByPayment.set(a.payment_id, list);
  }
  const payments = (data?.payments || []).map(p => ({
    ...p,
    allocations: allocationsByPayment.get(p.id) || [],
  }));

  return {
    title: 'Vendor Ledger',
    start,
    end,
    periodLabel: start && end ? `${formatDateIndian(start)} – ${formatDateIndian(end)}` : '',
    vendor: {
      id: vendor.id,
      name: vendor.name || '',
      phone: vendor.phone || '',
      address: vendor.address || '',
      gstin: vendor.gstin || '',
      notes: vendor.notes || '',
    },
    summary: {
      totalPurchases,
      paid,
      pending,
    },
    siteGroups,
    cancelledPurchases,
    cancelledOpenings,
    payments,
    totalPaymentsNet: Number(data?.payments_made ?? 0),
    reconciliation: {
      openingOutstanding: Number(data?.opening_outstanding ?? 0),
      openingAddedNet: Number(data?.opening_balance_activity ?? 0),
      purchasesNet: Number(data?.material_expenses ?? 0),
      paymentsNet: Number(data?.payments_made ?? 0),
      closingOutstanding: Number(data?.closing_outstanding ?? 0),
      currentOutstanding: Number(data?.current_outstanding ?? 0),
    },
  };
};

// Structured table sections used for backwards-compatible printable/spreadsheet pipelines.
export const materialReportSections = data => {
  if (data?.vendor) {
    const ledger = buildVendorLedgerData(data);
    const summary = [
      ['Vendor', ledger.vendor.name],
      ...(ledger.vendor.phone ? [['Contact', ledger.vendor.phone]] : []),
      ...(ledger.vendor.address ? [['Address', ledger.vendor.address]] : []),
      ...(ledger.vendor.gstin ? [['GSTIN', ledger.vendor.gstin]] : []),
      ['Statement period', ledger.periodLabel],
      ['Total purchases', ledger.summary.totalPurchases],
      ['Paid (period purchases)', ledger.summary.paid],
      ['Pending (period purchases)', ledger.summary.pending],
    ];
    const purchaseRows = ledger.siteGroups.flatMap(g =>
      g.purchases.flatMap(p =>
        (p.items || []).map((i, idx) => [
          g.siteName,
          formatDateIndian(p.date),
          p.invoice || '',
          i.category_name,
          Number(i.quantity),
          i.unit,
          Number(i.rate),
          Number(i.cost),
          ...(idx === 0
            ? [Number(p.transport || 0), Number(p.other || 0), Number(p.discount || 0), Number(p.total || 0), Number(p.paid || 0), Number(p.pending || 0)]
            : ['', '', '', '', '', '']),
        ]),
      ),
    );
    const paymentRows = ledger.payments.map(p => [
      formatDateIndian(p.date),
      p.allocations.map(a => `${a.site || `Site #${a.site_id}`}: ₹${Number(a.amount)}`).join('; '),
      p.method,
      p.reference || '',
      Number(p.total),
      p.reversed_on ? `Reversed ${formatDateIndian(p.reversed_on)}: ${p.correction_reason || ''}` : 'Active',
    ]);
    const reconciliation = [
      ['Opening outstanding balance', ledger.reconciliation.openingOutstanding],
      ['Opening balances added (net)', ledger.reconciliation.openingAddedNet],
      ['Purchases during period (net)', ledger.reconciliation.purchasesNet],
      ['Payments during period (net)', ledger.reconciliation.paymentsNet],
      ['Closing outstanding balance', ledger.reconciliation.closingOutstanding],
      ['Current outstanding balance (today)', ledger.reconciliation.currentOutstanding],
    ];
    return [
      {title: 'Vendor Summary (INR)', columns: ['Description', 'Value'], rows: summary},
      {
        title: 'Site-wise Purchases (INR)',
        columns: ['Site', 'Date', 'Invoice', 'Material', 'Quantity', 'Unit', 'Rate', 'Item cost', 'Transport', 'Other', 'Discount', 'Invoice total', 'Paid', 'Pending'],
        rows: purchaseRows,
      },
      {title: 'Payment History (INR)', columns: ['Date', 'Site allocations', 'Method', 'Reference', 'Amount', 'Status'], rows: paymentRows},
      {title: 'Final Statement (INR)', columns: ['Description', 'Amount'], rows: reconciliation},
    ];
  }

  const report = buildMaterialPurchaseReportData(data);
  const summary = [
    ['Period', report.periodLabel],
    ['Site', report.siteName],
    ['Vendor', report.vendorName],
    ['Total purchases', report.totalPurchases],
    ['Paid against these purchases', report.paid],
    ['Pending on these purchases', report.pending],
  ];
  const purchaseRows = (data?.purchases || []).flatMap(p =>
    (p.items || []).map((i, idx) => [
      formatDateIndian(p.date),
      p.invoice || '',
      p.site,
      p.vendor,
      i.category_name,
      Number(i.quantity),
      i.unit,
      Number(i.rate),
      Number(i.cost),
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
    ]),
  );
  const breakdownRows = report.materialBreakdown.map(m => [m.category_name, m.quantity, m.unit, m.amount]);
  return [
    {title: 'Material Purchase Summary (INR)', columns: ['Description', 'Value'], rows: summary},
    {
      title: 'Purchase Details · invoice amounts once per invoice (INR)',
      columns: ['Date', 'Invoice', 'Site', 'Vendor', 'Material', 'Quantity', 'Unit', 'Rate', 'Item cost', 'Transport', 'Other', 'Discount', 'Purchase total', 'Paid', 'Pending', 'Cancellation', 'Net expense'],
      rows: purchaseRows,
    },
    {title: 'Material Breakdown (INR)', columns: ['Material', 'Quantity', 'Unit', 'Amount'], rows: breakdownRows},
  ];
};
