/*
 * PHASE 5 — 인간 시점 HUD (가상 조이스틱, 대화 상자, 정보 카드)
 */
import { esc, toast } from './dom.js';
import { $ } from './dom.js';

const JOY_RADIUS = 44;

export function bindHumanViewUI(app) {
  const base = $('hv-joystick');
  const knob = $('hv-joystick-knob');
  if (!base || !knob) return;
  let activeId = null;
  let center = { x: 0, y: 0 };

  const update = (e) => {
    const dx = e.clientX - center.x;
    const dy = e.clientY - center.y;
    const len = Math.hypot(dx, dy);
    const clamped = Math.min(JOY_RADIUS, len);
    const nx = len > 0.001 ? (dx / len) * (clamped / JOY_RADIUS) : 0;
    const ny = len > 0.001 ? (dy / len) * (clamped / JOY_RADIUS) : 0;
    app.humanView.setJoystick(nx, ny);
    knob.style.transform = `translate(${(nx * JOY_RADIUS).toFixed(1)}px, ${(ny * JOY_RADIUS).toFixed(1)}px)`;
  };

  base.addEventListener('pointerdown', (e) => {
    if (app.state.viewMode !== 'human') return;
    activeId = e.pointerId;
    const rect = base.getBoundingClientRect();
    center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    try { base.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
    update(e);
    e.preventDefault();
    e.stopPropagation();
  });
  base.addEventListener('pointermove', (e) => {
    if (activeId !== e.pointerId) return;
    update(e);
    e.preventDefault();
    e.stopPropagation();
  });
  const end = (e) => {
    if (activeId !== e.pointerId) return;
    activeId = null;
    app.humanView.setJoystick(0, 0);
    knob.style.transform = 'translate(0px, 0px)';
    try { base.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
  };
  base.addEventListener('pointerup', end);
  base.addEventListener('pointercancel', end);
}

export function updateHumanViewHud(app) {
  const hv = app.humanView;
  if (!hv || app.state.viewMode !== 'human') return;
  const info = hv.getInfo();
  if (!info) return;
  const card = $('hv-info-card');
  if (card) {
    const html = `
      <div class="hv-name">${esc(info.name)} <span class="tag ${info.status === '생존' ? '' : 'danger'}">${esc(info.status)}</span></div>
      <div class="hv-sub">${info.age}세 · ${info.gender} · ${esc(info.job)} · ${esc(info.cityName)} (${esc(info.countryName)})</div>
      <div class="hv-stats">
        <span>❤️ 건강 ${info.health}</span>
        <span>🙂 행복 ${info.mood}</span>
        <span>${esc(info.weatherIcon)} ${esc(info.weatherLabel)} ${info.temperature}℃</span>
        <span>${esc(info.viewMode)} · ${esc(info.state)}</span>
        <span>🕒 ${String(info.hour).padStart(2, '0')}시</span>
        <span>중력 ${info.gravity} m/s²</span>
      </div>`;
    if (card.dataset.stamp !== html) {
      card.innerHTML = html;
      card.dataset.stamp = html;
    }
  }
  const promptEl = $('hv-prompt');
  if (promptEl && promptEl.textContent !== info.prompt) promptEl.textContent = info.prompt;
}

let dialogTimer = null;

export function showHumanDialog(app, { name = '', text = '', duration = 5200 } = {}) {
  const box = $('hv-dialog');
  if (!box) return;
  $('hv-dialog-name').textContent = name || '';
  $('hv-dialog-text').textContent = text || '';
  box.classList.remove('hidden');
  if (dialogTimer) clearTimeout(dialogTimer);
  dialogTimer = setTimeout(() => { box.classList.add('hidden'); }, duration);
}

export function hideHumanDialog() {
  const box = $('hv-dialog');
  if (box) box.classList.add('hidden');
  if (dialogTimer) { clearTimeout(dialogTimer); dialogTimer = null; }
}
