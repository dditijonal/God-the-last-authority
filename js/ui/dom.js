/*
 * DOM 유틸리티 — 선택자, 이스케이프, 숫자/시간 포맷, 토스트, 확인 모달
 */

export function $(id) {
  return document.getElementById(id);
}

export function $$(selector, root = document) {
  return Array.from(root.querySelectorAll(selector));
}

export function esc(value) {
  return String(value === null || value === undefined ? '' : value).replace(/[&<>"']/g, (c) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
  }[c]));
}

export function fmtInt(n) {
  const v = Number(n);
  if (!Number.isFinite(v)) return '0';
  return Math.round(v).toLocaleString('ko-KR');
}

export function fmtPop(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1e8) return (v / 1e8).toFixed(2) + '억';
  if (Math.abs(v) >= 1e4) return (v / 1e4).toFixed(1) + '만';
  return fmtInt(v);
}

export function fmtNum(n, digits = 1) {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1e8) return (v / 1e8).toFixed(2) + '억';
  if (Math.abs(v) >= 1e4) return (v / 1e4).toFixed(digits) + '만';
  return fmtInt(v);
}

/* GDP·국고 등 (단위: 십억 달러) */
export function fmtMoney(v) {
  const n = Number(v) || 0;
  if (Math.abs(n) >= 1000) return (n / 1000).toFixed(2) + '조$';
  return n.toFixed(1) + '십억$';
}

export function fmtUsd(v) {
  const n = Number(v) || 0;
  if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(2) + 'M';
  if (Math.abs(n) >= 1e3) return '$' + (n / 1e3).toFixed(1) + 'K';
  return '$' + fmtInt(n);
}

export function pct(v, digits = 1) {
  const n = Number(v);
  if (!Number.isFinite(n)) return '0%';
  return (n * 100).toFixed(digits) + '%';
}

export function clamp01(v) {
  return Math.max(0, Math.min(1, Number(v) || 0));
}

export function barHtml(ratio, color = '#f2c76a') {
  const w = Math.round(clamp01(ratio) * 100);
  return `<div class="pbar"><div class="pbar-fill" style="width:${w}%;background:${color}"></div></div>`;
}

export function shortDate(date) {
  if (!date) return '';
  return `${date.year}.${String(date.month).padStart(2, '0')}.${String(date.day).padStart(2, '0')}`;
}

/* ── 토스트 ─────────────────────────────────────────────── */
export function toast(message, type = 'info', ms = 2600) {
  if (typeof document === 'undefined') return;
  const container = document.getElementById('toast-container');
  if (!container) return;
  const el = document.createElement('div');
  el.className = `toast toast-${type}`;
  el.textContent = message;
  container.appendChild(el);
  while (container.children.length > 4) container.removeChild(container.firstChild);
  setTimeout(() => {
    el.classList.add('toast-out');
    setTimeout(() => { if (el.parentNode) el.parentNode.removeChild(el); }, 260);
  }, ms);
}

/* ── 확인 모달 ──────────────────────────────────────────── */
let _modalConfirm = null;

export function openModal({ title, text, confirmLabel = '확인', cancelLabel = '취소', danger = false, onConfirm = null }) {
  const backdrop = document.getElementById('modal-backdrop');
  if (!backdrop) return;
  document.getElementById('modal-title').textContent = title || '확인';
  document.getElementById('modal-text').textContent = text || '';
  const confirmBtn = document.getElementById('modal-confirm');
  const cancelBtn = document.getElementById('modal-cancel');
  confirmBtn.textContent = confirmLabel;
  cancelBtn.textContent = cancelLabel;
  confirmBtn.classList.toggle('danger', !!danger);
  backdrop.classList.remove('hidden');
  _modalConfirm = onConfirm;
}

export function closeModal() {
  const backdrop = document.getElementById('modal-backdrop');
  if (backdrop) backdrop.classList.add('hidden');
  _modalConfirm = null;
}

export function confirmModal() {
  const fn = _modalConfirm;
  closeModal();
  if (typeof fn === 'function') fn();
}

export function isModalOpen() {
  const backdrop = document.getElementById('modal-backdrop');
  return !!backdrop && !backdrop.classList.contains('hidden');
}

export function scrollPreserve(container, fn) {
  if (!container) { fn(); return; }
  const top = container.scrollTop;
  fn();
  container.scrollTop = top;
}
