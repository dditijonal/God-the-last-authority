/*
 * ✨ 신의 도감 — 💯 권능 100 · 📖 사건 240 · ⚖️ 세계 법칙
 * 상단 ✨ 버튼 하나로 열리는 깔끔한 3탭 서랍. 검색·카테고리 필터·🎲 랜덤 발동·원탭 실행.
 */
import { LAWS, SPECIES } from '../config/constants.js';
import { POWERS100, POWERS100_CATEGORIES, LIFE_EVENTS, LIFE_EVENT_CATEGORIES } from '../compat/run.js';

function esc(s) {
  return String(s === undefined || s === null ? '' : s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

const EVENT_CATS = Array.from(new Set(LIFE_EVENTS.map((e) => e.category)));

export class CodexModal {
  constructor(el) {
    this.el = el;
    this.tab = 'powers';
    this.query = '';
    this.cat = 'all';
    this.lastWorld = null;
    this.el.addEventListener('input', (e) => {
      if (e.target && e.target.id === 'codex-search') {
        this.query = e.target.value || '';
        this.renderList();
      }
    });
  }

  open(world, tab) {
    this.lastWorld = world;
    if (tab) this.tab = tab;
    if (!world) return;
    this.render();
    this.el.classList.remove('hidden');
  }

  close() { this.el.classList.add('hidden'); }

  setTab(tab) {
    this.tab = tab;
    this.cat = 'all';
    this.render();
  }

  setCat(cat) { this.cat = cat; this.render(); }

  render() {
    const tabs = [
      { id: 'powers', label: `💯 권능 ${POWERS100.length}` },
      { id: 'events', label: `📖 사건 ${LIFE_EVENTS.length}` },
      { id: 'laws', label: '⚖️ 세계 법칙' }
    ].map((t) => `<button class="modal-tab${t.id === this.tab ? ' active' : ''}" data-action="codex-tab" data-tab="${t.id}">${t.label}</button>`).join('');

    let body = '';
    if (this.tab === 'laws') {
      body = this.renderLaws();
    } else {
      const cats = this.tab === 'powers' ? POWERS100_CATEGORIES : EVENT_CATS;
      const chips = [`<button class="chron-chip${this.cat === 'all' ? ' active' : ''}" data-action="codex-cat" data-cat="all">전체</button>`]
        .concat(cats.map((c) => `<button class="chron-chip${this.cat === c ? ' active' : ''}" data-action="codex-cat" data-cat="${esc(c)}">${esc(c)}</button>`)).join('');
      body =
        `<div class="codex-toolbar">` +
        `<input id="codex-search" class="codex-search" type="search" placeholder="${this.tab === 'powers' ? '권능 이름·키워드 검색 (예: 오로라, 달 색)' : '사건 이름·카테고리 검색 (예: 결혼, 승진)'}" value="${esc(this.query)}" autocomplete="off" />` +
        `<button class="act-btn primary" data-action="codex-random">🎲 랜덤 발동</button>` +
        `</div>` +
        `<div class="codex-cats">${chips}</div>` +
        `<div id="codex-list" class="codex-list"></div>`;
    }

    this.el.innerHTML =
      `<div class="modal-head"><h2>✨ 신의 도감 <small>v3.1.0 · 권능 100 + 사건 240 + 세계 법칙</small></h2>` +
      `<button class="modal-close" data-action="close-modal" aria-label="닫기">✕</button></div>` +
      `<div class="modal-tabs">${tabs}</div>` +
      `<div class="modal-body">${body}</div>`;
    if (this.tab !== 'laws') this.renderList();
  }

  renderLaws() {
    const world = this.lastWorld;
    const laws = world && world.laws ? world.laws : {};
    const rows = LAWS.map((l) => {
      const on = !!laws[l.id];
      return `<button class="law-card${on ? ' on' : ''}" data-action="codex-law" data-law="${l.id}">` +
        `<span class="law-emoji">${l.emoji}</span>` +
        `<span class="law-body"><b>${l.name}</b><small>${l.desc}</small></span>` +
        `<span class="law-switch${on ? ' on' : ''}">${on ? 'ON' : 'OFF'}</span>` +
        `</button>`;
    }).join('');
    return `<div class="law-list">${rows}</div>` +
      `<div class="guide-tip">⚖️ 세계 법칙은 켜고 끄는 즉시 시뮬레이션 전체(전쟁·죽음·식량·자원·괴물·성장 속도)에 적용됩니다. 상단의 ✨ 도감 → ⚖️ 법칙 탭에서 언제든 바꿀 수 있어요.</div>`;
  }

  renderList() {
    const listEl = this.el.querySelector('#codex-list');
    if (!listEl) return;
    const q = this.query.trim().toLowerCase();
    if (this.tab === 'powers') {
      let list = POWERS100.filter((p) => this.cat === 'all' || p.category === this.cat);
      if (q) list = list.filter((p) => p.name.toLowerCase().includes(q) || (p.desc || '').toLowerCase().includes(q) || (p.keywords || []).some((k) => k.toLowerCase().includes(q)) || String(p.n) === q);
      listEl.innerHTML = list.map((p) =>
        `<button class="codex-item" data-action="codex-power" data-n="${p.n}">` +
        `<span class="codex-num">${p.n}</span>` +
        `<span class="codex-text"><b>${esc(p.name)}</b><small>${esc(p.desc)}</small></span>` +
        `<span class="codex-cat">${esc(p.category)}</span>` +
        `</button>`).join('') || `<div class="chron-empty">검색 결과가 없어요.</div>`;
    } else {
      let list = LIFE_EVENTS.filter((e) => this.cat === 'all' || e.category === this.cat);
      if (q) list = list.filter((e) => e.name.toLowerCase().includes(q) || e.category.toLowerCase().includes(q) || (e.text || '').toLowerCase().includes(q) || (e.keywords || []).some((k) => k.toLowerCase().includes(q)) || String(e.id) === q);
      listEl.innerHTML = list.slice(0, 240).map((e) =>
        `<button class="codex-item" data-action="codex-event" data-id="${e.id}">` +
        `<span class="codex-num">${e.icon || '📖'}</span>` +
        `<span class="codex-text"><b>${esc(e.name)}</b><small>${esc(String(e.text || '').replace(/\{name\}/g, '대상').replace(/\{city\}/g, '도시').replace(/\{country\}/g, '국가'))}</small></span>` +
        `<span class="codex-cat">${e.scope === 'human' ? '👤 인물' : e.scope === 'city' ? '🏙 도시' : e.scope === 'country' ? '🏳 국가' : '🌍 세계'}</span>` +
        `</button>`).join('') || `<div class="chron-empty">검색 결과가 없어요.</div>`;
    }
  }
}

void SPECIES;
