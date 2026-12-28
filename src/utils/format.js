/**
 * Security & Display Formatting Utilities
 * Enforces strict HTML escaping, URL scheme validation, and public MRP rules.
 */

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function sanitizeUrl(raw, allowedProtocols = ['http:', 'https:', 'tel:', 'mailto:']) {
  if (!raw) return '';
  const trimmed = String(raw).trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (!allowedProtocols.includes(parsed.protocol)) return '';
    return parsed.href;
  } catch {
    return '';
  }
}

export function sanitizePhoneForHref(phone) {
  if (!phone) return '';
  const cleaned = String(phone).replace(/[^+\d]/g, '');
  return cleaned ? `tel:${cleaned}` : '';
}

export function sanitizeWhatsappUrl(phone, text = '') {
  if (!phone) return '';
  const digits = String(phone).replace(/\D/g, '');
  if (!digits) return '';
  const normalized = digits.length === 10 ? `91${digits}` : digits;
  const query = text ? `?text=${encodeURIComponent(text)}` : '';
  return `https://wa.me/${normalized}${query}`;
}

/**
 * STRICT PUBLIC MRP DISPLAY RULE:
 * Returns ONLY the rupee symbol and price amount (e.g. ₹30, ₹212.50, ₹149).
 * Never appends /strip, /tablet, /bottle, /pack or any other unit suffix.
 */
export function formatPublicMRP(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num) || num < 0) return '—';
  const isWhole = Math.abs(num - Math.round(num)) < 0.0001;
  return isWhole
    ? `₹${Math.round(num).toLocaleString('en-IN')}`
    : `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatIndianCurrency(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '₹0';
  const isWhole = Math.abs(num - Math.round(num)) < 0.0001;
  return isWhole
    ? `₹${Math.round(num).toLocaleString('en-IN')}`
    : `₹${num.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function formatQuantityWithUnit(qty, unit = 'units') {
  const num = Number(qty);
  const safeNum = Number.isFinite(num) ? num : 0;
  const formatted = Number.isInteger(safeNum)
    ? safeNum.toLocaleString('en-IN')
    : safeNum.toLocaleString('en-IN', { maximumFractionDigits: 2 });
  return `${formatted} ${String(unit || 'units').trim()}`;
}

export function formatDate(value) {
  if (!value) return 'Not set';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Not set';
  return d.toLocaleDateString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function formatDateTime(value) {
  if (!value) return 'Never';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return 'Never';
  return d.toLocaleString('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function todayISO() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysUntil(dateStr) {
  if (!dateStr) return null;
  const target = new Date(`${dateStr}T00:00:00`);
  if (Number.isNaN(target.getTime())) return null;
  const now = new Date();
  const startToday = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.floor((target.getTime() - startToday.getTime()) / (1000 * 60 * 60 * 24));
}

export function isOlderThanDays(isoDate, days = 7) {
  if (!isoDate) return false;
  const t = new Date(isoDate).getTime();
  if (Number.isNaN(t)) return false;
  return Date.now() - t > days * 24 * 60 * 60 * 1000;
}

export function getInitials(name) {
  if (!name) return 'RP';
  const parts = String(name).trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'RP';
  return parts
    .slice(0, 2)
    .map((p) => p[0].toUpperCase())
    .join('');
}

export function csvCell(value) {
  const s = value === null || value === undefined ? '' : String(value);
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function downloadCsv(filename, headers, rows) {
  const lines = [headers.map(csvCell).join(',')];
  for (const row of rows) {
    lines.push(row.map(csvCell).join(','));
  }
  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
