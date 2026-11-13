/**
 * Shared display formatters. Display only: never use these values in calculations.
 */

/** Whole-rupee amount with Indian digit grouping, e.g. 125000 -> "₹1,25,000". */
export const formatCurrency = (val) => {
  const num = parseFloat(val || 0);
  return '₹' + num.toLocaleString('en-IN', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
};
