/**
 * Escapes a value for safe insertion into HTML text or a quoted attribute.
 * Every dynamic value placed into generated HTML (printable documents) must go through this.
 */
export const escapeHtml = (value) =>
  String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
