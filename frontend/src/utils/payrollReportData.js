/**
 * Adapts the GET /payroll/monthly response to the shape the monthly payroll exports (PDF, Excel, printable)
 * read: { totals: {...}, worker_summaries: [...] }.
 *
 * The exports used to read `totals` and `worker_summaries` directly from the API response, which has neither
 * (it returns `rows` and flat `total_*` fields), so every monthly payroll export listed no workers and ₹0.
 * No figure is calculated here: every value is the backend's own.
 */
export const toPayrollReportData = (payrollData) => {
  if (!payrollData) return { totals: {}, worker_summaries: [] };
  if (payrollData.totals && payrollData.worker_summaries) return payrollData;
  const rows = payrollData.rows || [];
  return {
    ...payrollData,
    totals: {
      total_workers: payrollData.worker_count ?? rows.length,
      total_work_units: payrollData.total_work_units,
      total_gross_wages: payrollData.total_gross_wages,
      total_advances: payrollData.total_advances,
      total_net_payable: payrollData.total_net_payable,
    },
    worker_summaries: rows,
  };
};
