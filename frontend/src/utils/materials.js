// Exact fixed-point previews. The backend independently validates and calculates every amount.
const scaled = (value, places) => {
  const text = String(value || '0').trim();
  if (!/^\d+(\.\d*)?$/.test(text)) throw new Error('Enter a positive decimal number');
  const [whole, fraction = ''] = text.split('.');
  if (fraction.length > places) throw new Error(`Use at most ${places} decimal places`);
  return BigInt(whole) * 10n ** BigInt(places) + BigInt(fraction.padEnd(places, '0') || '0');
};
export const cents = value => scaled(value, 2);
export const decimalMoney = value => `${value < 0n ? '-' : ''}${(value < 0n ? -value : value) / 100n}.${String((value < 0n ? -value : value) % 100n).padStart(2, '0')}`;
export const purchasePreview = form => {
  const items = form.items.map(i => (scaled(i.quantity, 4) * scaled(i.rate, 4) + 500000n) / 1000000n);
  const subtotal = items.reduce((a, b) => a + b, 0n);
  const total = subtotal + cents(form.transport) + cents(form.other) - cents(form.discount);
  return { items: items.map(decimalMoney), subtotal: decimalMoney(subtotal), total: decimalMoney(total), pending: decimalMoney(total - cents(form.initial_payment)) };
};

// Display whole-rupee amounts without trailing ".00"; retain paise when non-zero.
export const inr = (value, maxDecimals = 2) => {
  const num = Number(value || 0);
  const factor = 10 ** maxDecimals;
  const rounded = Math.round(num * factor) / factor;
  const isWhole = Math.abs(rounded - Math.trunc(rounded)) < 1e-9;
  return '₹' + rounded.toLocaleString('en-IN', {
    minimumFractionDigits: isWhole ? 0 : 2,
    maximumFractionDigits: maxDecimals,
  });
};

// jsPDF built-in fonts do not include the Unicode Rupee symbol; use "Rs. " for binary PDFs.
export const pdfRs = (value, maxDecimals = 2) => inr(value, maxDecimals).replace('₹', 'Rs. ');

export const qty = value => {
  const num = Number(value || 0);
  return num.toLocaleString('en-IN', {maximumFractionDigits: 4});
};

export const indianBusinessDate = (now = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Kolkata',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const p = Object.fromEntries(parts.map(i => [i.type,i.value]));
  return `${p.year}-${p.month}-${p.day}`;
};
export const errorMessage = error => error.response?.data?.detail || 'Could not save. Check your connection, then retry. Your entered information is still here.';
export const units = ['Bags','Pieces','Kg','Tonnes','Brass','Cubic feet','Square feet','Truckloads','Litres'];
export const methods = ['Cash','UPI','Bank transfer','Cheque','Other'];

// 16px form inputs prevent iOS focus zoom; 44px controls remain comfortable to tap.
export const materialFormSx = {'& input, & textarea, & .MuiSelect-select':{fontSize:'16px'}, '& .MuiButton-root':{minHeight:44}};

export const materialColors = {
  dark: '#09090b',
  black: '#000000',
  ink: '#09090b',
  muted: '#71717a',
  subtle: '#f4f4f5',
  line: '#e4e4e7',
  paid: '#15803d',
  paidBright: '#22c55e',
  pending: '#ea580c',
  pendingBright: '#f59e0b',
};
