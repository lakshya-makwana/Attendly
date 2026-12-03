/**
 * printableDocument.js
 * Standalone A4 Printable Document Generator & Mobile Fallback for Attendly.
 *
 * Provides:
 * - Clean, self-contained HTML document generators for:
 *   1. Salary Slip (Worker details, Sites Worked, earnings, advances, net payable)
 *   2. Site Labour Report (Site details, worker table, totals)
 *   3. Monthly Payroll Summary (Totals, worker breakdown table)
 * - Mobile / PWA share & standalone window opener
 * - Zero external dependencies; uses native DOM, Blob, and Web Share APIs
 */

import { formatCurrency } from './formatters.js';
import { escapeHtml as esc } from './html.js';
import { toPayrollReportData } from './payrollReportData.js';
import { buildMaterialPurchaseReportData, buildSiteExpenseReportData, buildVendorLedgerData } from './materialReportData.js';
import { inr, qty } from './materials.js';
import { formatDateIndian } from './dateUtils.js';

/*
 * Security model for printable documents. They are opened as blob: URLs, which run with the app's own
 * origin, so injected script could read the app's storage or tamper with the service-worker cache.
 * 1. Every dynamic value is HTML-escaped (esc) before it is placed into the markup.
 * 2. The document carries its own Content-Security-Policy: no network access (connect-src 'none'),
 *    and the only script allowed is PRINT_TOOLBAR_SCRIPT, pinned by its SHA-256 hash. There are no
 *    inline event handlers, so even markup that slipped past escaping could not run script.
 * The app's own CSP (vercel.json) is inherited by blob documents, so it allows the same hash.
 * src/utils/printableDocument.test.js checks that the hash, this script and vercel.json stay in sync.
 */
export const PRINT_TOOLBAR_SCRIPT = 'document.addEventListener("click",function(e){var b=e.target.closest("[data-action]");if(!b)return;var a=b.getAttribute("data-action");if(a==="print"){window.print();}else if(a==="close"){window.close();}else if(a==="share"){if(navigator.share){navigator.share({title:document.title,url:window.location.href}).catch(function(){});}else{window.print();}}});';
export const PRINT_TOOLBAR_SCRIPT_HASH = 'sha256-eZai0GTctq3nSiNoL8ImVFH2r7i96KCrKMYAbf+Q1S8=';

export const PRINTABLE_DOCUMENT_CSP = [
  "default-src 'none'",
  `script-src '${PRINT_TOOLBAR_SCRIPT_HASH}'`,
  "style-src 'unsafe-inline' https://fonts.googleapis.com",
  'font-src https://fonts.gstatic.com',
  'img-src data:',
  "base-uri 'none'",
  "form-action 'none'",
].join('; ');

const documentHead = (title) => `<head>
  <meta charset="utf-8" />
  <meta http-equiv="Content-Security-Policy" content="${PRINTABLE_DOCUMENT_CSP}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${esc(title)}</title>
  <style>${getCommonStyles()}</style>
</head>`;

const toolbarButtons = `<div class="screen-bar-actions">
      <button class="btn btn-primary" type="button" data-action="print">🖨️ Print</button>
      <button class="btn btn-accent" type="button" id="btn-share" data-action="share">📤 Share / Save PDF</button>
      <button class="btn btn-close" type="button" data-action="close">✕ Close</button>
    </div>`;

const toolbarScript = `<script>${PRINT_TOOLBAR_SCRIPT}</script>`;

// Materials reports share the same escaped, CSP-pinned document and mobile print/share lifecycle.
export const generateMaterialsDocumentHtml = ({title,subtitle,sections}) => `<!doctype html><html>${documentHead(title).replace('</head>',`<style>
  .document {max-width: 1200px; margin:auto; padding:16px; background:white;}
  .material-table {overflow-x:auto; margin-bottom:20px;}
  .material-table .wide {min-width:900px;}
  @media print {@page {size:A4 landscape; margin:10mm;} .document {padding:0;} .material-table {overflow:visible;}
    .material-table .wide {min-width:0;table-layout:fixed;} .material-table th,.material-table td {font-size:8px;padding:3px;overflow-wrap:anywhere;}}
  </style></head>`)}<body>
  <div class="screen-bar">${toolbarButtons}</div><main class="document"><h1>${esc(title)}</h1><p>${esc(subtitle)}</p>
  ${sections.map(section=>`<h2>${esc(section.title)}</h2><div class="material-table"><table class="${section.columns.length>5?'wide':''}"><thead><tr>${section.columns.map(c=>`<th>${esc(c)}</th>`).join('')}</tr></thead>
  <tbody>${section.rows.map(row=>`<tr>${row.map(c=>`<td>${esc(typeof c === 'number' ? c.toLocaleString('en-IN',{maximumFractionDigits:4}) : c ?? '')}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`).join('')}
  </main>${toolbarScript}</body></html>`;

const getCommonStyles = () => `
  @import url('https://fonts.googleapis.com/css2?family=Plus+Jakarta+Sans:wght@400;500;600;700;800&display=swap');

  :root {
    --text-primary: #09090b;
    --text-secondary: #71717a;
    --border-color: #e4e4e7;
    --bg-muted: #f4f4f5;
    --accent-orange: #ea580c;
    --danger-red: #dc2626;
  }

  * {
    box-sizing: border-box;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
  }

  body {
    margin: 0;
    padding: 0;
    font-family: 'Plus Jakarta Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif;
    color: var(--text-primary);
    background-color: #ffffff;
    line-height: 1.45;
    font-size: 13px;
  }

  .screen-bar {
    position: sticky;
    top: 0;
    left: 0;
    right: 0;
    background: #09090b;
    color: #ffffff;
    padding: 12px 16px;
    z-index: 1000;
    display: flex;
    justify-content: space-between;
    align-items: center;
    box-shadow: 0 4px 12px rgba(0,0,0,0.15);
  }

  .screen-bar-title {
    font-weight: 700;
    font-size: 14px;
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .screen-bar-badge {
    background: #ea580c;
    color: #ffffff;
    font-size: 10px;
    font-weight: 800;
    padding: 2px 6px;
    border-radius: 4px;
    text-transform: uppercase;
  }

  .screen-bar-actions {
    display: flex;
    gap: 8px;
  }

  .btn {
    border: none;
    border-radius: 6px;
    padding: 6px 14px;
    font-size: 12px;
    font-weight: 700;
    cursor: pointer;
    font-family: inherit;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    transition: transform 0.1s ease;
  }

  .btn:active {
    transform: scale(0.97);
  }

  .btn-primary {
    background: #ffffff;
    color: #09090b;
  }

  .btn-accent {
    background: #ea580c;
    color: #ffffff;
  }

  .btn-close {
    background: rgba(255,255,255,0.2);
    color: #ffffff;
  }

  .screen-tip {
    background: #fff7ed;
    color: #c2410c;
    font-size: 11px;
    font-weight: 600;
    text-align: center;
    padding: 8px 12px;
    border-bottom: 1px solid #fed7aa;
  }

  .document-container {
    max-width: 800px;
    margin: 24px auto;
    background: #ffffff;
    padding: 32px;
    border: 1px solid var(--border-color);
    border-radius: 12px;
    box-shadow: 0 4px 24px rgba(0,0,0,0.06);
  }

  .doc-header {
    display: flex;
    justify-content: space-between;
    align-items: flex-start;
    padding-bottom: 16px;
    border-bottom: 2px solid var(--text-primary);
    margin-bottom: 20px;
  }

  .doc-brand {
    font-size: 20px;
    font-weight: 800;
    letter-spacing: -0.02em;
    color: var(--text-primary);
  }

  .doc-type {
    font-size: 12px;
    font-weight: 700;
    color: var(--text-secondary);
    text-transform: uppercase;
    letter-spacing: 0.05em;
    margin-top: 2px;
  }

  .doc-meta {
    text-align: right;
    font-size: 12px;
    color: var(--text-secondary);
  }

  .doc-meta strong {
    color: var(--text-primary);
  }

  .info-box {
    background: var(--bg-muted);
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 14px 16px;
    margin-bottom: 20px;
  }

  .info-title {
    font-size: 15px;
    font-weight: 700;
    color: var(--text-primary);
    margin-bottom: 4px;
  }

  .info-subtitle {
    font-size: 12px;
    color: var(--text-secondary);
  }

  .section-title {
    font-size: 13px;
    font-weight: 700;
    color: var(--text-primary);
    margin: 16px 0 8px 0;
    text-transform: uppercase;
    letter-spacing: 0.03em;
  }

  table {
    width: 100%;
    border-collapse: collapse;
    margin-bottom: 20px;
  }

  th {
    background: var(--bg-muted);
    color: var(--text-secondary);
    font-size: 11px;
    font-weight: 700;
    text-align: left;
    padding: 8px 12px;
    border-top: 1px solid var(--border-color);
    border-bottom: 1px solid var(--border-color);
    text-transform: uppercase;
  }

  th.num, td.num {
    text-align: right;
    font-variant-numeric: tabular-nums;
  }

  th.center, td.center {
    text-align: center;
  }

  td {
    padding: 10px 12px;
    border-bottom: 1px solid #f4f4f5;
    font-size: 12.5px;
  }

  tr:last-child td {
    border-bottom: 1px solid var(--border-color);
  }

  .totals-panel {
    background: #ffffff;
    border: 1px solid var(--border-color);
    border-radius: 8px;
    padding: 14px 16px;
    margin-top: 12px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .totals-row {
    display: flex;
    justify-content: space-between;
    font-size: 13px;
  }

  .totals-row.danger {
    color: var(--danger-red);
    font-weight: 600;
  }

  .totals-divider {
    height: 1px;
    background: var(--border-color);
    margin: 4px 0;
  }

  .net-payable-row {
    display: flex;
    justify-content: space-between;
    align-items: baseline;
    padding-top: 4px;
  }

  .net-payable-label {
    font-size: 15px;
    font-weight: 800;
    color: var(--text-primary);
  }

  .net-payable-value {
    font-size: 20px;
    font-weight: 800;
    color: var(--accent-orange);
    font-variant-numeric: tabular-nums;
  }

  .doc-footer {
    margin-top: 32px;
    padding-top: 16px;
    border-top: 1px solid var(--border-color);
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: var(--text-secondary);
  }

  @media print {
    @page {
      size: A4 portrait;
      margin: 12mm 15mm;
    }

    body {
      background: #ffffff !important;
      padding: 0 !important;
    }

    .no-print,
    .screen-bar,
    .screen-tip {
      display: none !important;
    }

    .document-container {
      max-width: 100% !important;
      margin: 0 !important;
      padding: 0 !important;
      border: none !important;
      box-shadow: none !important;
    }

    tr, .info-box, .totals-panel {
      page-break-inside: avoid !important;
      break-inside: avoid !important;
    }
  }
`;

/**
 * Generates standalone HTML for a worker's Salary Slip.
 */
export const generateSalarySlipHtml = ({
  worker,
  sitesWorked = [],
  monthName,
  year
}) => {
  const workerName = worker?.worker_name || 'Worker';
  const dailyWage = formatCurrency(worker?.daily_wage);
  const totalUnits = parseFloat(worker?.total_work_units || 0).toFixed(1);
  const grossWages = formatCurrency(worker?.gross_earnings);
  const advances = formatCurrency(worker?.total_advances);
  const netPayable = formatCurrency(worker?.net_payable);
  const generatedDate = new Date().toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const sitesRows = sitesWorked.length > 0
    ? sitesWorked.map((site) => `
        <tr>
          <td style="font-weight: 600; color: ${site.site_id ? '#09090b' : '#71717a'};">
            ${esc(site.site_name || 'No site assigned')}
          </td>
          <td class="num" style="font-weight: 600;">
            ${parseFloat(site.work_units || 0).toFixed(1)} units
          </td>
          <td class="num" style="font-weight: 700;">
            ${formatCurrency(site.earnings)}
          </td>
        </tr>
      `).join('')
    : `<tr><td colspan="3" style="text-align: center; color: #71717a; padding: 16px;">No sites worked this month</td></tr>`;

  return `<!DOCTYPE html>
<html lang="en">
${documentHead(`Salary Slip — ${workerName} (${monthName} ${year})`)}
<body>
  <div class="screen-bar no-print">
    <div class="screen-bar-title">
      <span>Salary Slip — ${esc(workerName)}</span>
      <span class="screen-bar-badge">Attendly</span>
    </div>
    ${toolbarButtons}
  </div>
  <div class="screen-tip no-print">
    Tip: On iPhone/iPad, tap <strong>Share</strong> or <strong>Print</strong> to open AirPrint, or choose <em>Save to Files</em> for PDF.
  </div>

  <div class="document-container">
    <div class="doc-header">
      <div>
        <div class="doc-brand">Attendly</div>
        <div class="doc-type">Salary Slip</div>
      </div>
      <div class="doc-meta">
        <div>Period: <strong>${esc(monthName)} ${esc(year)}</strong></div>
        <div>Generated: ${esc(generatedDate)}</div>
      </div>
    </div>

    <div class="info-box">
      <div class="info-title">${esc(workerName)}</div>
      <div class="info-subtitle">${worker?.wage_breakdown && worker.wage_breakdown.length > 1
        ? `Wage Rates: <strong>${worker.wage_breakdown.map((wb) => `${formatCurrency(wb.rate)}/day`).join(', ')}</strong>`
        : `Daily Wage: <strong>${dailyWage} / day</strong>`}</div>
    </div>

    <div class="section-title">Sites Worked</div>
    <table>
      <thead>
        <tr>
          <th>Site</th>
          <th class="num">Work Units</th>
          <th class="num">Earnings</th>
        </tr>
      </thead>
      <tbody>
        ${sitesRows}
      </tbody>
    </table>

    <div class="section-title">Pay Summary</div>
    <div class="totals-panel">
      <div class="totals-row">
        <span style="color: var(--text-secondary);">Total Work Units</span>
        <span style="font-weight: 700;">${totalUnits} days</span>
      </div>
      ${worker?.wage_breakdown && worker.wage_breakdown.length > 1
        ? worker.wage_breakdown.map((wb) => `
            <div class="totals-row" style="font-size: 0.85rem;">
              <span style="color: var(--text-secondary);">${parseFloat(wb.work_units).toFixed(1)} units @ ${formatCurrency(wb.rate)}/day</span>
              <span style="font-weight: 600;">${formatCurrency(wb.earnings)}</span>
            </div>
          `).join('')
        : `
            <div class="totals-row">
              <span style="color: var(--text-secondary);">Calculation</span>
              <span style="color: var(--text-secondary);">${totalUnits} × ${dailyWage}</span>
            </div>
          `
      }
      <div class="totals-divider"></div>
      <div class="totals-row">
        <span style="font-weight: 700;">Gross Wages</span>
        <span style="font-weight: 700;">${grossWages}</span>
      </div>
      <div class="totals-row danger">
        <span>Less Advances</span>
        <span style="font-weight: 700;">−${advances}</span>
      </div>
      <div class="totals-divider"></div>
      <div class="net-payable-row">
        <span class="net-payable-label">Net Payable</span>
        <span class="net-payable-value">${netPayable}</span>
      </div>
    </div>

    <div class="doc-footer">
      <div>Attendly Attendance & Payroll Management</div>
      <div>Confidential — For Employee Records</div>
    </div>
  </div>

  ${toolbarScript}
</body>
</html>`;
};

/**
 * Generates standalone HTML for a Combined Site Expense Report (or Labour-only when materialReport omitted).
 */
export const generateSiteReportHtml = ({
  site,
  monthName,
  year,
  materialReport = null,
  periodLabel = ''
}) => {
  const report = buildSiteExpenseReportData({ site, materialReport, monthName, year, periodLabel });
  const hasMaterials = Boolean(
    materialReport || report.materialExpense !== 0 || report.materialSummary.length > 0 || report.vendors.length > 0
  );
  const generatedDate = new Date().toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const workerRows = report.workers.length > 0
    ? report.workers.map((w) => {
        const hasMulti = w.wage_breakdown && w.wage_breakdown.length > 1;
        const rateHtml = hasMulti
          ? `<div>Multiple rates</div><div style="font-size:11px;color:#71717a;">${w.wage_breakdown.map((b) => `${parseFloat(b.work_units).toFixed(1)} @ ${inr(b.rate)}`).join(', ')}</div>`
          : inr(w.daily_wage);
        return `
        <tr>
          <td style="font-weight: 600;">${esc(w.worker_name)}</td>
          <td class="center" style="font-weight: 600;">${parseFloat(w.work_units || 0).toFixed(1)}</td>
          <td class="num">${rateHtml}</td>
          <td class="num" style="font-weight: 700;">${inr(w.labour_expense)}</td>
        </tr>`;
      }).join('')
    : `<tr><td colspan="4" style="text-align: center; color: #71717a; padding: 20px;">No workers logged attendance at this site.</td></tr>`;

  const materialSectionHtml = hasMaterials ? `
    <div class="section-title">Material Expenses</div>
    ${report.materialSummary.length > 0 || report.charges.priorCancellationsTotal !== 0 ? `
      <table>
        <thead>
          <tr><th>Material</th><th class="num">Quantity</th><th class="num">Amount</th></tr>
        </thead>
        <tbody>
          ${report.materialSummary.map((m) => `
            <tr>
              <td style="font-weight: 600;">${esc(m.category_name)}</td>
              <td class="num">${esc(qty(m.quantity))} ${esc(m.unit)}</td>
              <td class="num" style="font-weight: 600;">${inr(m.amount)}</td>
            </tr>
          `).join('')}
          ${report.charges.transport > 0 || report.charges.other > 0 || report.charges.discount > 0 || report.charges.priorCancellationsTotal !== 0 ? `
            <tr><td>Items Subtotal</td><td></td><td class="num">${inr(report.itemsSubtotal)}</td></tr>
            ${report.charges.transport > 0 ? `<tr><td>Transport Charges</td><td></td><td class="num">${inr(report.charges.transport)}</td></tr>` : ''}
            ${report.charges.other > 0 ? `<tr><td>Additional Charges</td><td></td><td class="num">${inr(report.charges.other)}</td></tr>` : ''}
            ${report.charges.discount > 0 ? `<tr><td>Discount</td><td></td><td class="num">−${inr(report.charges.discount)}</td></tr>` : ''}
            ${report.charges.priorCancellationsTotal !== 0 ? `<tr><td>Prior Purchase Cancellations</td><td></td><td class="num">${inr(report.charges.priorCancellationsTotal)}</td></tr>` : ''}
          ` : ''}
          <tr style="background: #f4f4f5;"><td style="font-weight: 700;">Total Material Expenses</td><td></td><td class="num" style="font-weight: 800;">${inr(report.materialExpense)}</td></tr>
        </tbody>
      </table>
    ` : `<p style="color:#71717a;font-size:12px;">No material purchases recorded in this period.</p>`}

    ${report.activePurchases.length > 0 ? `
      <div class="section-title">Purchase Details</div>
      <table>
        <thead>
          <tr><th>Date</th><th>Material</th><th class="num">Qty</th><th class="num">Rate</th><th>Vendor</th><th class="num">Amount</th></tr>
        </thead>
        <tbody>
          ${report.activePurchases.map((p) => {
            const items = p.items || [];
            const adj = [];
            if (Number(p.transport || 0) > 0) adj.push(`Transport ${inr(p.transport)}`);
            if (Number(p.other || 0) > 0) adj.push(`Other ${inr(p.other)}`);
            if (Number(p.discount || 0) > 0) adj.push(`Discount −${inr(p.discount)}`);
            return items.map((item, idx) => `
              <tr>
                <td>${idx === 0 ? esc(formatDateIndian(p.date)) : ''}</td>
                <td style="font-weight: 600;">${esc(item.category_name)}</td>
                <td class="num">${esc(qty(item.quantity))} ${esc(item.unit)}</td>
                <td class="num">${inr(item.rate, 4)}</td>
                <td>${idx === 0 ? `${esc(p.vendor)}${p.invoice ? ` (${esc(p.invoice)})` : ''}` : ''}</td>
                <td class="num" style="font-weight: 600;">${inr(item.cost)}</td>
              </tr>
            `).join('') + (adj.length ? `<tr><td></td><td colspan="4" style="color:#71717a;font-size:11px;">Invoice adjustments: ${esc(adj.join(', '))}</td><td class="num" style="font-weight: 600;">${inr(p.total)}</td></tr>` : '');
          }).join('')}
        </tbody>
      </table>
    ` : ''}

    ${report.vendors.length > 0 ? `
      <div class="section-title">Vendor Breakdown</div>
      <table>
        <thead>
          <tr><th>Vendor</th><th class="num">Period Expenses</th><th class="num">Paid (Period)</th><th class="num">Pending (Period)</th><th class="num">All-History Dues</th></tr>
        </thead>
        <tbody>
          ${report.vendors.map((v) => `
            <tr>
              <td style="font-weight: 600;">${esc(v.vendor_name)}</td>
              <td class="num">${inr(v.material_expenses)}</td>
              <td class="num">${inr(v.paid)}</td>
              <td class="num">${inr(v.pending)}</td>
              <td class="num" style="font-weight: 600;">${inr(v.current_vendor_dues)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    ` : ''}

    <div class="section-title">Final Report Summary</div>
    <div class="totals-panel">
      <div class="totals-row"><span style="color:var(--text-secondary);">Labour Expenses</span><span style="font-weight:700;">${inr(report.labourExpense)}</span></div>
      <div class="totals-row"><span style="color:var(--text-secondary);">Material Expenses</span><span style="font-weight:700;">${inr(report.materialExpense)}</span></div>
      <div class="totals-divider"></div>
      <div class="net-payable-row"><span class="net-payable-label">Total Site Cost</span><span class="net-payable-value" style="color:#09090b;">${inr(report.totalSiteCost)}</span></div>
      <div class="totals-divider"></div>
      <div class="totals-row"><span style="color:var(--text-secondary);">Vendor Payments Made (Period)</span><span style="font-weight:600;">${inr(report.materialPayments)}</span></div>
      <div class="totals-row"><span style="color:var(--text-secondary);">Outstanding Vendor Dues (All History)</span><span style="font-weight:700;color:#ea580c;">${inr(report.currentVendorDues)}</span></div>
    </div>
  ` : '';

  return `<!DOCTYPE html>
<html lang="en">
${documentHead(`${hasMaterials ? 'Site Expense Report' : 'Site Labour Report'} — ${report.siteName} (${report.period})`)}
<body>
  <div class="screen-bar no-print">
    <div class="screen-bar-title">
      <span>${hasMaterials ? 'Site Expense Report' : 'Site Labour Report'} — ${esc(report.siteName)}</span>
      <span class="screen-bar-badge">Attendly</span>
    </div>
    ${toolbarButtons}
  </div>
  <div class="screen-tip no-print">
    Tip: On iPhone/iPad, tap <strong>Share</strong> or <strong>Print</strong> to open AirPrint, or choose <em>Save to Files</em> for PDF.
  </div>

  <div class="document-container">
    <div class="doc-header">
      <div>
        <div class="doc-brand">Attendly</div>
        <div class="doc-type">${hasMaterials ? 'Site Expense Report' : 'Site Labour Report'}</div>
      </div>
      <div class="doc-meta">
        <div>Period: <strong>${esc(report.period)}</strong></div>
        <div>Generated: ${esc(generatedDate)}</div>
      </div>
    </div>

    <div class="info-box">
      <div class="info-title">${esc(report.siteName)}</div>
      ${report.address ? `<div class="info-subtitle">${esc(report.address)}</div>` : ''}
      <div style="display: flex; justify-content: space-between; margin-top: 10px; flex-wrap: wrap; gap: 10px; font-size: 13px;">
        ${hasMaterials ? `
          <div>Total Site Cost: <strong style="color: #09090b; font-size: 15px;">${inr(report.totalSiteCost)}</strong></div>
          <div>Labour: <strong>${inr(report.labourExpense)}</strong></div>
          <div>Materials: <strong>${inr(report.materialExpense)}</strong></div>
        ` : `
          <div>Workers: <strong>${esc(report.workerCount)}</strong></div>
          <div>Work Units: <strong>${report.totalUnits.toFixed(1)}</strong></div>
          <div>Total Labour Cost: <strong style="color: #09090b; font-size: 15px;">${inr(report.labourExpense)}</strong></div>
        `}
      </div>
    </div>

    <div class="section-title">Labour Expenses (${report.workers.length} workers · ${report.totalUnits.toFixed(1)} units)</div>
    <table>
      <thead>
        <tr>
          <th>Worker</th>
          <th class="center">Units</th>
          <th class="num">Wage Rate</th>
          <th class="num">Total Cost</th>
        </tr>
      </thead>
      <tbody>
        ${workerRows}
      </tbody>
    </table>

    ${materialSectionHtml}

    <div class="doc-footer">
      <div>Attendly Workforce & Material Expense Management</div>
      <div>Site Expense Record</div>
    </div>
  </div>

  ${toolbarScript}
</body>
</html>`;
};

export const generateVendorLedgerHtml = (data) => {
  const ledger = buildVendorLedgerData(data);
  const generatedDate = new Date().toLocaleString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });

  const siteTablesHtml = ledger.siteGroups.length > 0
    ? ledger.siteGroups.map((group) => `
      <div class="section-title">Site: ${esc(group.siteName)}</div>
      ${group.purchases.length > 0 ? `
        <table>
          <thead>
            <tr><th>Date</th><th>Material</th><th class="num">Quantity</th><th class="num">Rate</th><th class="num">Amount</th></tr>
          </thead>
          <tbody>
            ${group.purchases.map((p) => {
              const items = p.items || [];
              const adj = [];
              if (Number(p.transport || 0) > 0) adj.push(`Transport ${inr(p.transport)}`);
              if (Number(p.other || 0) > 0) adj.push(`Other ${inr(p.other)}`);
              if (Number(p.discount || 0) > 0) adj.push(`Discount −${inr(p.discount)}`);
              return items.map((item, idx) => `
                <tr>
                  <td>${idx === 0 ? esc(formatDateIndian(p.date)) : ''}</td>
                  <td style="font-weight: 600;">${esc(item.category_name)}${idx === 0 && p.invoice ? ` <span style="color:#71717a;font-weight:400;">(${esc(p.invoice)})</span>` : ''}</td>
                  <td class="num">${esc(qty(item.quantity))} ${esc(item.unit)}</td>
                  <td class="num">${inr(item.rate, 4)}</td>
                  <td class="num" style="font-weight: 600;">${inr(item.cost)}</td>
                </tr>
              `).join('') + (adj.length ? `<tr><td></td><td colspan="3" style="color:#71717a;font-size:11px;">Invoice adjustments: ${esc(adj.join(', '))}</td><td class="num" style="font-weight:600;">${inr(p.total)}</td></tr>` : '');
            }).join('')}
            <tr style="background:#f4f4f5;">
              <td colspan="2" style="font-weight:700;">Site purchase total</td>
              <td colspan="2" class="num" style="font-size:12px;">Paid: ${inr(group.paid)} · Pending: ${inr(group.pending)}</td>
              <td class="num" style="font-weight:800;">${inr(group.purchaseTotal)}</td>
            </tr>
          </tbody>
        </table>
      ` : ''}
      ${group.openings.map((o) => `<p style="font-size:12px;color:#52525b;margin:6px 0 12px;">Opening balance (${esc(formatDateIndian(o.date))}): <strong>${inr(o.total)}</strong> · Paid ${inr(o.paid)} · Pending ${inr(o.pending)}</p>`).join('')}
    `).join('')
    : `<p style="color:#71717a;font-size:12px;">No active purchases recorded in this period.</p>`;

  const paymentRowsHtml = ledger.payments.length > 0
    ? `
      <table>
        <thead>
          <tr><th>Date</th><th>Site / Allocation</th><th>Method</th><th class="num">Amount</th></tr>
        </thead>
        <tbody>
          ${ledger.payments.map((p) => {
            const siteDesc = p.allocations.length > 1
              ? p.allocations.map((a) => `${a.site || `Site #${a.site_id}`}: ${inr(a.amount)}`).join(' · ')
              : (p.allocations[0]?.site || '—');
            const ref = [p.method, p.reference].filter(Boolean).join(' · ');
            const rev = p.reversed_on ? ` <span style="color:#dc2626;">(Reversed ${esc(formatDateIndian(p.reversed_on))})</span>` : '';
            return `<tr>
              <td>${esc(formatDateIndian(p.date))}</td>
              <td>${esc(siteDesc)}${rev}</td>
              <td>${esc(ref)}</td>
              <td class="num" style="font-weight:600;">${inr(p.total)}</td>
            </tr>`;
          }).join('')}
          <tr style="background:#f4f4f5;">
            <td colspan="3" style="font-weight:700;">Total payments (net reversals)</td>
            <td class="num" style="font-weight:800;">${inr(ledger.totalPaymentsNet)}</td>
          </tr>
        </tbody>
      </table>
    `
    : `<p style="color:#71717a;font-size:12px;">No payments recorded in this period.</p>`;

  return `<!DOCTYPE html>
<html lang="en">
${documentHead(`Vendor Ledger — ${ledger.vendor.name} (${ledger.periodLabel})`)}
<body>
  <div class="screen-bar no-print">
    <div class="screen-bar-title">
      <span>Vendor Ledger — ${esc(ledger.vendor.name)}</span>
      <span class="screen-bar-badge">Attendly</span>
    </div>
    ${toolbarButtons}
  </div>
  <div class="screen-tip no-print">
    Tip: On iPhone/iPad, tap <strong>Share</strong> or <strong>Print</strong> to open AirPrint, or choose <em>Save to Files</em> for PDF.
  </div>

  <div class="document-container">
    <div class="doc-header">
      <div>
        <div class="doc-brand">ATTENDLY</div>
        <div class="doc-type">Vendor Ledger</div>
      </div>
      <div class="doc-meta">
        <div>Statement period: <strong>${esc(ledger.periodLabel)}</strong></div>
        <div>Generated: ${esc(generatedDate)}</div>
      </div>
    </div>

    <div class="info-box">
      <div class="info-title">${esc(ledger.vendor.name)}</div>
      <div class="info-subtitle">
        ${[
          ledger.vendor.phone ? `Contact: ${esc(ledger.vendor.phone)}` : '',
          ledger.vendor.address ? `Address: ${esc(ledger.vendor.address)}` : '',
          ledger.vendor.gstin ? `GSTIN: ${esc(ledger.vendor.gstin)}` : '',
        ].filter(Boolean).join(' · ') || 'Registered supplier'}
      </div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:12px;padding-top:10px;border-top:1px solid #e4e4e7;">
        <div><div style="font-size:11px;color:#71717a;text-transform:uppercase;">Total Purchases</div><div style="font-size:15px;font-weight:700;">${inr(ledger.summary.totalPurchases)}</div></div>
        <div><div style="font-size:11px;color:#71717a;text-transform:uppercase;">Paid</div><div style="font-size:15px;font-weight:700;color:#15803d;">${inr(ledger.summary.paid)}</div></div>
        <div><div style="font-size:11px;color:#71717a;text-transform:uppercase;">Pending</div><div style="font-size:15px;font-weight:700;color:#ea580c;">${inr(ledger.summary.pending)}</div></div>
      </div>
    </div>

    ${siteTablesHtml}

    <div class="section-title">Payment History</div>
    ${paymentRowsHtml}

    <div class="section-title">Final Statement</div>
    <div class="totals-panel">
      <div class="totals-row"><span style="color:var(--text-secondary);">Opening outstanding balance</span><span style="font-weight:600;">${inr(ledger.reconciliation.openingOutstanding)}</span></div>
      ${ledger.reconciliation.openingAddedNet !== 0 ? `<div class="totals-row"><span style="color:var(--text-secondary);">Opening balances added (net)</span><span style="font-weight:600;">${inr(ledger.reconciliation.openingAddedNet)}</span></div>` : ''}
      <div class="totals-row"><span style="color:var(--text-secondary);">Purchases during period (net)</span><span style="font-weight:600;">${inr(ledger.reconciliation.purchasesNet)}</span></div>
      <div class="totals-row"><span style="color:var(--text-secondary);">Payments during period (net)</span><span style="font-weight:600;">−${inr(ledger.reconciliation.paymentsNet)}</span></div>
      <div class="totals-divider"></div>
      <div class="net-payable-row"><span class="net-payable-label">Closing outstanding balance (${esc(formatDateIndian(ledger.end))})</span><span class="net-payable-value" style="color:#09090b;">${inr(ledger.reconciliation.closingOutstanding)}</span></div>
      <div class="totals-row" style="margin-top:8px;"><span style="color:var(--text-secondary);">Current outstanding balance (today)</span><span style="font-weight:700;color:#ea580c;">${inr(ledger.reconciliation.currentOutstanding)}</span></div>
    </div>

    <div class="doc-footer">
      <div>Attendly Vendor Account Statement</div>
      <div>${esc(ledger.vendor.name)}</div>
    </div>
  </div>

  ${toolbarScript}
</body>
</html>`;
};

export const generateMaterialPurchaseReportHtml = (data) => {
  const report = buildMaterialPurchaseReportData(data);
  const generatedDate = new Date().toLocaleString('en-IN', {
    day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit'
  });

  const purchasesHtml = report.activePurchases.length > 0
    ? `
      <table>
        <thead>
          <tr><th>Date</th><th>Vendor & Site</th><th>Material & Qty</th><th class="num">Rate</th><th class="num">Cost</th><th class="num">Total</th><th class="num">Paid</th><th class="num">Pending</th></tr>
        </thead>
        <tbody>
          ${report.activePurchases.map((p) => {
            const items = p.items || [];
            const adj = [];
            if (Number(p.transport || 0) > 0) adj.push(`Transport ${inr(p.transport)}`);
            if (Number(p.other || 0) > 0) adj.push(`Other ${inr(p.other)}`);
            if (Number(p.discount || 0) > 0) adj.push(`Discount −${inr(p.discount)}`);
            return items.map((item, idx) => `
              <tr>
                <td>${idx === 0 ? esc(formatDateIndian(p.date)) : ''}</td>
                <td>${idx === 0 ? `${esc(p.vendor)} · ${esc(p.site)}${p.invoice ? ` (${esc(p.invoice)})` : ''}` : ''}</td>
                <td style="font-weight:600;">${esc(item.category_name)} — ${esc(qty(item.quantity))} ${esc(item.unit)}</td>
                <td class="num">${inr(item.rate, 4)}</td>
                <td class="num">${inr(item.cost)}</td>
                <td class="num" style="font-weight:700;">${idx === 0 ? inr(p.total) : ''}</td>
                <td class="num">${idx === 0 ? inr(p.paid) : ''}</td>
                <td class="num">${idx === 0 ? inr(p.pending) : ''}</td>
              </tr>
            `).join('') + (adj.length ? `<tr><td></td><td colspan="7" style="color:#71717a;font-size:11px;">Invoice charges/discount: ${esc(adj.join(', '))}</td></tr>` : '');
          }).join('')}
        </tbody>
      </table>
    `
    : `<p style="color:#71717a;font-size:12px;">No purchases recorded in this period.</p>`;

  const breakdownHtml = report.materialBreakdown.length > 0
    ? `
      <div class="section-title">Material Breakdown</div>
      <table>
        <thead><tr><th>Material</th><th class="num">Quantity</th><th class="num">Amount</th></tr></thead>
        <tbody>
          ${report.materialBreakdown.map((m) => `<tr><td style="font-weight:600;">${esc(m.category_name)}</td><td class="num">${esc(qty(m.quantity))} ${esc(m.unit)}</td><td class="num" style="font-weight:600;">${inr(m.amount)}</td></tr>`).join('')}
          ${report.charges.transport > 0 || report.charges.other > 0 || report.charges.discount > 0 ? `
            <tr><td>Items Subtotal</td><td></td><td class="num">${inr(report.itemsSubtotal)}</td></tr>
            ${report.charges.transport > 0 ? `<tr><td>Transport Charges</td><td></td><td class="num">${inr(report.charges.transport)}</td></tr>` : ''}
            ${report.charges.other > 0 ? `<tr><td>Additional Charges</td><td></td><td class="num">${inr(report.charges.other)}</td></tr>` : ''}
            ${report.charges.discount > 0 ? `<tr><td>Discount</td><td></td><td class="num">−${inr(report.charges.discount)}</td></tr>` : ''}
          ` : ''}
        </tbody>
      </table>
    `
    : '';

  return `<!DOCTYPE html>
<html lang="en">
${documentHead(`Material Purchase Report (${report.periodLabel})`)}
<body>
  <div class="screen-bar no-print">
    <div class="screen-bar-title">
      <span>Material Purchase Report</span>
      <span class="screen-bar-badge">Attendly</span>
    </div>
    ${toolbarButtons}
  </div>
  <div class="screen-tip no-print">
    Tip: On iPhone/iPad, tap <strong>Share</strong> or <strong>Print</strong> to open AirPrint, or choose <em>Save to Files</em> for PDF.
  </div>

  <div class="document-container">
    <div class="doc-header">
      <div>
        <div class="doc-brand">ATTENDLY</div>
        <div class="doc-type">Material Purchase Report</div>
      </div>
      <div class="doc-meta">
        <div>Period: <strong>${esc(report.periodLabel)}</strong></div>
        <div>Generated: ${esc(generatedDate)}</div>
      </div>
    </div>

    <div class="info-box">
      <div class="info-subtitle">Site: <strong>${esc(report.siteName)}</strong> · Vendor: <strong>${esc(report.vendorName)}</strong></div>
      <div style="display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:10px;">
        <div><div style="font-size:11px;color:#71717a;text-transform:uppercase;">Total Purchases</div><div style="font-size:15px;font-weight:700;">${inr(report.totalPurchases)}</div></div>
        <div><div style="font-size:11px;color:#71717a;text-transform:uppercase;">Paid</div><div style="font-size:15px;font-weight:700;color:#15803d;">${inr(report.paid)}</div></div>
        <div><div style="font-size:11px;color:#71717a;text-transform:uppercase;">Pending</div><div style="font-size:15px;font-weight:700;color:#ea580c;">${inr(report.pending)}</div></div>
      </div>
    </div>

    <div class="section-title">Purchase Details</div>
    ${purchasesHtml}
    ${breakdownHtml}

    <div class="doc-footer">
      <div>Attendly Material Purchase Record</div>
      <div>${esc(report.periodLabel)}</div>
    </div>
  </div>

  ${toolbarScript}
</body>
</html>`;
};

/**
 * Generates standalone HTML for the Monthly Payroll summary.
 */
export const generateMonthlyPayrollHtml = ({
  payrollData,
  monthName,
  year
}) => {
  const { totals, worker_summaries: workers } = toPayrollReportData(payrollData);
  const generatedDate = new Date().toLocaleString('en-IN', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  });

  const workerRows = workers.length > 0
    ? workers.map((w) => `
        <tr>
          <td style="font-weight: 600;">${esc(w.worker_name)}</td>
          <td class="num">${formatCurrency(w.daily_wage)}</td>
          <td class="center" style="font-weight: 600;">${parseFloat(w.total_work_units || 0).toFixed(1)}</td>
          <td class="num">${formatCurrency(w.gross_earnings)}</td>
          <td class="num" style="color: var(--danger-red);">−${formatCurrency(w.total_advances)}</td>
          <td class="num" style="font-weight: 800; color: #09090b;">${formatCurrency(w.net_payable)}</td>
        </tr>
      `).join('')
    : `<tr><td colspan="6" style="text-align: center; color: #71717a; padding: 20px;">No payroll records found for this month.</td></tr>`;

  return `<!DOCTYPE html>
<html lang="en">
${documentHead(`Monthly Payroll — ${monthName} ${year}`)}
<body>
  <div class="screen-bar no-print">
    <div class="screen-bar-title">
      <span>Monthly Payroll — ${esc(monthName)} ${esc(year)}</span>
      <span class="screen-bar-badge">Attendly</span>
    </div>
    ${toolbarButtons}
  </div>
  <div class="screen-tip no-print">
    Tip: On iPhone/iPad, tap <strong>Share</strong> or <strong>Print</strong> to open AirPrint, or choose <em>Save to Files</em> for PDF.
  </div>

  <div class="document-container">
    <div class="doc-header">
      <div>
        <div class="doc-brand">Attendly</div>
        <div class="doc-type">Monthly Payroll Summary</div>
      </div>
      <div class="doc-meta">
        <div>Month: <strong>${esc(monthName)} ${esc(year)}</strong></div>
        <div>Generated: ${esc(generatedDate)}</div>
      </div>
    </div>

    <div class="info-box">
      <div style="display: grid; grid-template-columns: repeat(auto-fit, minmax(130px, 1fr)); gap: 12px;">
        <div>
          <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase; font-weight: 700;">Workers</div>
          <div style="font-size: 18px; font-weight: 800;">${esc(totals.total_workers || workers.length)}</div>
        </div>
        <div>
          <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase; font-weight: 700;">Days Worked</div>
          <div style="font-size: 18px; font-weight: 800;">${parseFloat(totals.total_work_units || 0).toFixed(1)}</div>
        </div>
        <div>
          <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase; font-weight: 700;">Advances</div>
          <div style="font-size: 18px; font-weight: 800; color: var(--danger-red);">−${formatCurrency(totals.total_advances)}</div>
        </div>
        <div>
          <div style="font-size: 11px; color: var(--text-secondary); text-transform: uppercase; font-weight: 700;">Net Payable</div>
          <div style="font-size: 18px; font-weight: 800; color: var(--accent-orange);">${formatCurrency(totals.total_net_payable)}</div>
        </div>
      </div>
    </div>

    <div class="section-title">Worker Breakdown (${workers.length})</div>
    <table>
      <thead>
        <tr>
          <th>Worker</th>
          <th class="num">Daily Wage</th>
          <th class="center">Days</th>
          <th class="num">Gross</th>
          <th class="num">Advances</th>
          <th class="num">Net Payable</th>
        </tr>
      </thead>
      <tbody>
        ${workerRows}
      </tbody>
    </table>

    <div class="doc-footer">
      <div>Attendly Attendance & Payroll Management</div>
      <div>Monthly Financial Summary</div>
    </div>
  </div>

  ${toolbarScript}
</body>
</html>`;
};

/**
 * Detects if the current environment is iOS (iPhone/iPad/iPod).
 */
export const isIOS = () => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  return (
    /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1)
  );
};

/**
 * Detects if the app is running in iOS Standalone PWA mode (added to Home Screen).
 * In this mode, Apple WebKit strips the AirPrint controller and window.print() is a silent no-op.
 */
export const isIOSStandalone = () => {
  if (typeof window === 'undefined' || typeof navigator === 'undefined') return false;
  const isStandaloneProp = window.navigator.standalone === true;
  const isDisplayStandalone =
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(display-mode: standalone)').matches;
  return isIOS() && (isStandaloneProp || isDisplayStandalone);
};

/**
 * Opens or shares a clean, standalone printable document.
 * Handles iOS Standalone PWA, mobile WebKit, and desktop browsers gracefully.
 */
export const openPrintableDocument = async ({
  title = 'Attendly Document',
  contentHtml,
  filename = 'document.html',
  preferShare = false
}) => {
  if (typeof window === 'undefined' || !contentHtml) return { success: false };

  // 1. Check if native Web Share with file is preferred or available on mobile
  if ((preferShare || isIOSStandalone()) && typeof navigator !== 'undefined' && navigator.canShare) {
    try {
      const blob = new Blob([contentHtml], { type: 'text/html;charset=utf-8' });
      const file = new File([blob], filename, { type: 'text/html' });

      if (navigator.canShare({ files: [file] })) {
        await navigator.share({
          title,
          files: [file]
        });
        return { success: true, mode: 'share' };
      }
    } catch (err) {
      if (err.name === 'AbortError') {
        return { success: true, mode: 'cancelled' };
      }
      console.warn('Web Share file failed, falling back to window opener:', err);
    }
  }

  // 2. Open via Blob URL in new window/tab
  try {
    const blob = new Blob([contentHtml], { type: 'text/html;charset=utf-8' });
    const blobUrl = URL.createObjectURL(blob);

    // window.open with the 'noopener' feature always returns null, which used to look like a blocked popup
    // and opened the document a second time through the anchor fallback. Open normally and cut the opener
    // link explicitly instead; the fallback now runs only when the popup really was blocked.
    const win = window.open(blobUrl, '_blank');
    if (win) {
      try { win.opener = null; } catch { /* ignore */ }
    } else {
      // If popup blocker intervened, simulate anchor click
      const a = document.createElement('a');
      a.href = blobUrl;
      a.target = '_blank';
      a.rel = 'noopener noreferrer';
      document.body.appendChild(a);
      a.click();
      setTimeout(() => {
        document.body.removeChild(a);
      }, 1000);
    }

    // Revoke URL after a safe interval
    setTimeout(() => {
      URL.revokeObjectURL(blobUrl);
    }, 60000);

    return { success: true, mode: 'window' };
  } catch (winErr) {
    console.error('Failed to open standalone document:', winErr);
    return { success: false, error: winErr };
  }
};
