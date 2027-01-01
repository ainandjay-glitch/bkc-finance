import { CURRENCY_SYMBOL } from './config.js';

export const MONTHS = [
  { num: 1, name: 'January', short: 'Jan', ko: '1월', quarter: 1, color: '#2563eb' },
  { num: 2, name: 'February', short: 'Feb', ko: '2월', quarter: 1, color: '#ec4899' },
  { num: 3, name: 'March', short: 'Mar', ko: '3월', quarter: 1, color: '#10b981' },
  { num: 4, name: 'April', short: 'Apr', ko: '4월', quarter: 2, color: '#f59e0b' },
  { num: 5, name: 'May', short: 'May', ko: '5월', quarter: 2, color: '#8b5cf6' },
  { num: 6, name: 'June', short: 'Jun', ko: '6월', quarter: 2, color: '#06b6d4' },
  { num: 7, name: 'July', short: 'Jul', ko: '7월', quarter: 3, color: '#ef4444' },
  { num: 8, name: 'August', short: 'Aug', ko: '8월', quarter: 3, color: '#84cc16' },
  { num: 9, name: 'September', short: 'Sep', ko: '9월', quarter: 3, color: '#f97316' },
  { num: 10, name: 'October', short: 'Oct', ko: '10월', quarter: 4, color: '#6366f1' },
  { num: 11, name: 'November', short: 'Nov', ko: '11월', quarter: 4, color: '#14b8a6' },
  { num: 12, name: 'December', short: 'Dec', ko: '12월', quarter: 4, color: '#be123c' },
];

export const TAG_COLORS = [
  '#e11d48', '#db2777', '#ea580c', '#d97706', '#ca8a04',
  '#16a34a', '#059669', '#0d9488', '#0284c7', '#2563eb',
  '#4f46e5', '#7c3aed', '#9333ea', '#475569'
];

export function formatGBP(amount, { compact = false, decimals = 2, showSign = false } = {}) {
  const num = Number(amount) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : (showSign && num > 0 ? '+' : '');

  if (compact) {
    if (abs >= 1_000_000) {
      return `${sign}${CURRENCY_SYMBOL}${(abs / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`;
    }
    if (abs >= 1_000) {
      return `${sign}${CURRENCY_SYMBOL}${(abs / 1_000).toFixed(1).replace(/\.0$/, '')}K`;
    }
    return `${sign}${CURRENCY_SYMBOL}${Math.round(abs).toLocaleString('en-GB')}`;
  }

  return `${sign}${CURRENCY_SYMBOL}${abs.toLocaleString('en-GB', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  })}`;
}

export function formatGBPShort(amount) {
  const num = Number(amount) || 0;
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  const hasCents = Math.abs(abs - Math.round(abs)) > 0.004;
  return `${sign}${CURRENCY_SYMBOL}${abs.toLocaleString('en-GB', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  })}`;
}

export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function formatDateDisplay(isoDate) {
  if (!isoDate) return '';
  const [y, m, d] = isoDate.split('-').map(Number);
  if (!y || !m || !d) return isoDate;
  const monthObj = MONTHS[m - 1];
  return `${monthObj ? monthObj.name : m} ${d}, ${y}`;
}

export function formatDateShort(isoDate) {
  if (!isoDate) return '';
  return isoDate;
}

export function formatDateTime(isoTimestamp) {
  if (!isoTimestamp) return '';
  const d = new Date(isoTimestamp);
  if (Number.isNaN(d.getTime())) return isoTimestamp;
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const ss = String(d.getSeconds()).padStart(2, '0');
  return `${y}-${m}-${day} ${hh}:${mm}:${ss}`;
}

export function todayISO() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function getISOWeekNumber(isoDate) {
  const d = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(d.getTime())) return 1;
  const dayNum = d.getDay() || 7;
  d.setDate(d.getDate() + 4 - dayNum);
  const yearStart = new Date(d.getFullYear(), 0, 1);
  return Math.ceil((((d - yearStart) / 86400000) + 1) / 7);
}

export function getQuarter(monthNum) {
  return Math.ceil(monthNum / 3);
}

export function hexToRgba(hex, alpha = 0.14) {
  const clean = (hex || '#64748b').replace('#', '');
  const full = clean.length === 3
    ? clean.split('').map(c => c + c).join('')
    : clean.padEnd(6, '0').slice(0, 6);
  const r = parseInt(full.slice(0, 2), 16) || 100;
  const g = parseInt(full.slice(2, 4), 16) || 116;
  const b = parseInt(full.slice(4, 6), 16) || 139;
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function tagLabel(item) {
  if (!item) return '';
  return item.code ? `${item.code}_${item.name}` : item.name;
}

export function renderPill(label, color = '#64748b', extraClass = '') {
  const bg = hexToRgba(color, 0.13);
  const border = hexToRgba(color, 0.25);
  return `<span class="tag-pill ${extraClass}" style="background:${bg};color:${color};border-color:${border};">${escapeHtml(label)}</span>`;
}

export function showToast(message, type = 'info', duration = 3200) {
  const container = document.getElementById('toast-container');
  if (!container) return;
  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  requestAnimationFrame(() => toast.classList.add('show'));
  setTimeout(() => {
    toast.classList.remove('show');
    setTimeout(() => toast.remove(), 260);
  }, duration);
}

export function openModal(html, { onClose, maxWidth = '560px' } = {}) {
  const root = document.getElementById('modal-root');
  if (!root) return () => {};
  root.innerHTML = `
    <div class="modal-backdrop" id="active-modal-backdrop">
      <div class="modal-card" style="max-width:${maxWidth};" role="dialog" aria-modal="true">
        ${html}
      </div>
    </div>
  `;
  const backdrop = document.getElementById('active-modal-backdrop');
  const close = () => {
    root.innerHTML = '';
    document.removeEventListener('keydown', onKey);
    if (onClose) onClose();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
  };
  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) close();
  });
  root.querySelectorAll('[data-modal-close]').forEach(btn => {
    btn.addEventListener('click', close);
  });
  document.addEventListener('keydown', onKey);
  return close;
}
