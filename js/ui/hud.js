/*
 * 상단 HUD 배지 · 속보 배너 · 토스트 · 연대기 모달 · 새 맵 모달
 */
import { WORLD_PRESETS } from '../sim/terrain.js';

function esc(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const CHRON_FILTERS = [
  { id: 'all', label: '전체' },
  { id: 'war', label: '⚔ 전쟁·외교' },
  { id: 'disaster', label: '💥 재난' },
  { id: 'civ', label: '👑 문명' },
  { id: 'people', label: '👤 인물' }
];

const FILTER_TYPES = {
  war: ['war', 'peace', 'alliance'],
  disaster: ['disaster', 'nuke', 'dragon', 'plague', 'bless', 'curse'],
  civ: ['kingdom', 'tech', 'revolution', 'family', 'crime', 'bless'],
  people: ['hero', 'murder', 'crime', 'family', 'event']
};

export class Hud {
  constructor(refs) {
    this.refs = refs;
    this.breakingUntil = 0;
    this.breakingId = 0;
    this.toastTimer = 0;
    this.chronFilter = 'all';
    this.lastFps = 60;
  }

  update(world, fps, soundOn) {
    const r = this.refs;
    if (r.year) r.year.textContent = `📅 ${(world.year || 1)}년차`;
    if (r.population) r.population.textContent = `👥 ${world.stats ? world.stats.pop : 0}`;
    if (r.kingdoms) r.kingdoms.textContent = `👑 ${world.kingdoms ? world.kingdoms.length : 0}`;
    if (r.fps) {
      this.lastFps = fps;
      r.fps.textContent = `${Math.round(fps)} FPS`;
      r.fps.classList.toggle('low', fps < 40);
    }
    // 배속 버튼 활성
    if (r.speedBtns) {
      for (const btn of r.speedBtns) {
        const sp = Number(btn.dataset.speed);
        const active = (world.speed === 0 && sp === 0) || (world.speed > 0 && (sp === world.speed || (sp === 1 && world.speed === 1)));
        btn.classList.toggle('active', active);
      }
    }
    if (r.soundBtn) r.soundBtn.textContent = soundOn ? '🔊' : '🔇';
    // 속보 자동 숨김
    if (r.breaking && !r.breaking.classList.contains('hidden') && performance.now() > this.breakingUntil) {
      r.breaking.classList.add('hidden');
    }
  }

  setBreaking(ev) {
    if (!ev || !this.refs.breaking) return;
    if (ev.id === this.breakingId) return;
    this.breakingId = ev.id;
    const el = this.refs.breaking;
    el.textContent = `📰 ${ev.text}`;
    el.dataset.x = ev.x !== undefined ? ev.x : '';
    el.dataset.y = ev.y !== undefined ? ev.y : '';
    el.classList.remove('hidden');
    // 다시 등장 애니메이션
    el.classList.remove('pop');
    void el.offsetWidth;
    el.classList.add('pop');
    this.breakingUntil = performance.now() + 9000;
  }

  hideBreaking() {
    if (this.refs.breaking) this.refs.breaking.classList.add('hidden');
  }

  showToast(msg, ms = 2300) {
    const el = this.refs.toast;
    if (!el) return;
    el.textContent = msg;
    el.classList.remove('hidden');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => { el.classList.add('hidden'); }, ms);
  }

  /* ── 연대기 ── */
  openChronicle(world) {
    this.chronFilter = 'all';
    this.renderChronicle(world);
    if (this.refs.chronicle) this.refs.chronicle.classList.remove('hidden');
  }

  closeChronicle() {
    if (this.refs.chronicle) this.refs.chronicle.classList.add('hidden');
  }

  setChronFilter(filter, world) {
    this.chronFilter = filter;
    this.renderChronicle(world);
  }

  renderChronicle(world) {
    const el = this.refs.chronicle;
    if (!el) return;
    const filters = CHRON_FILTERS.map((f) =>
      `<button class="chron-chip${f.id === this.chronFilter ? ' active' : ''}" data-action="chron-filter" data-filter="${f.id}">${f.label}</button>`
    ).join('');
    let list = world.history || [];
    if (this.chronFilter !== 'all') {
      const types = FILTER_TYPES[this.chronFilter] || [];
      list = list.filter((e) => types.includes(e.type));
    }
    const rows = [];
    for (let i = list.length - 1; i >= 0 && rows.length < 160; i--) {
      const e = list[i];
      const major = e.importance === 'major' ? ' major' : '';
      rows.push(
        `<button class="chron-item${major}" data-action="event-jump" data-x="${e.x || 0}" data-y="${e.y || 0}">` +
        `<span class="chron-year">${e.year}년차</span><span class="chron-text">${esc(e.text)}</span></button>`
      );
    }
    const body = rows.length ? rows.join('') : `<div class="chron-empty">아직 기록된 역사가 없어요.<br>세상에 무언가 일어나게 해 보세요!</div>`;
    el.innerHTML =
      `<div class="modal-head"><h2>📜 연대기 <small>${(world.history || []).length}개의 기록 · 탭하면 그 위치로 이동</small></h2>` +
      `<button class="modal-close" data-action="close-modal" aria-label="닫기">✕</button></div>` +
      `<div class="chron-filters">${filters}</div>` +
      `<div class="chron-list">${body}</div>`;
  }

  /* ── 새 맵 모달 ── */
  openMap() {
    const el = this.refs.map;
    if (!el) return;
    el.innerHTML =
      `<div class="modal-head"><h2>🗺️ 새 맵 만들기 <small>현재 세계는 새 프리셋으로 덮어씁니다</small></h2>` +
      `<button class="modal-close" data-action="close-modal" aria-label="닫기">✕</button></div>` +
      `<div class="map-grid">${WORLD_PRESETS.map((p) =>
        `<button class="map-card" data-action="map-preset" data-preset="${p.id}">` +
        `<span class="map-emoji">${p.emoji}</span>` +
        `<span class="map-body"><b>${p.name}</b><small>${p.desc}</small></span>` +
        `</button>`
      ).join('')}</div>` +
      `<div class="map-foot">🌍 새 월드에는 자율 문명 1~3개 왕국과 야생 동물이 함께 태어납니다.</div>`;
    el.classList.remove('hidden');
  }

  closeMap() {
    if (this.refs.map) this.refs.map.classList.add('hidden');
  }
}
