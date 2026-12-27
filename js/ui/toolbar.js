/*
 * 하단 브러시 독 — 카테고리 탭 4개 + 월드박스식 이모지 브러시 그리드
 */
import { BRUSHES, BRUSH_CATEGORIES, BRUSH_BY_ID } from '../config/constants.js';

export class Toolbar {
  constructor({ tabsEl, brushRowEl, hintEl }) {
    this.tabsEl = tabsEl;
    this.brushRowEl = brushRowEl;
    this.hintEl = hintEl;
    this.activeCat = 'terrain';
    this.activeBrushId = null;
    this.buildTabs();
    this.renderBrushes();
  }

  buildTabs() {
    this.tabsEl.innerHTML = BRUSH_CATEGORIES.map((c) =>
      `<button class="cat-tab${c.id === this.activeCat ? ' active' : ''}" data-action="brush-tab" data-cat="${c.id}">` +
      `<span class="cat-emoji">${c.emoji}</span><span class="cat-label">${c.label}</span></button>`
    ).join('');
  }

  setCategory(cat) {
    if (!BRUSH_CATEGORIES.some((c) => c.id === cat)) return;
    this.activeCat = cat;
    for (const el of this.tabsEl.querySelectorAll('.cat-tab')) {
      el.classList.toggle('active', el.dataset.cat === cat);
    }
    this.renderBrushes();
  }

  renderBrushes() {
    const list = BRUSHES.filter((b) => b.cat === this.activeCat);
    this.brushRowEl.innerHTML = list.map((b) =>
      `<button class="brush-btn${b.id === this.activeBrushId ? ' active' : ''}" data-action="brush-pick" data-brush="${b.id}" title="${b.hint}">` +
      `<span class="brush-emoji">${b.emoji}</span><span class="brush-label">${b.label}</span></button>`
    ).join('');
    this.updateHint();
  }

  setActiveBrush(brushId) {
    this.activeBrushId = brushId || null;
    const def = brushId ? BRUSH_BY_ID[brushId] : null;
    if (def) {
      this.activeCat = def.cat;
      for (const el of this.tabsEl.querySelectorAll('.cat-tab')) {
        el.classList.toggle('active', el.dataset.cat === def.cat);
      }
      // 다른 카테고리면 브러시 목록 다시 그림
      if (!this.brushRowEl.querySelector(`[data-brush="${def.id}"]`)) this.renderBrushes();
    }
    for (const el of this.brushRowEl.querySelectorAll('.brush-btn')) {
      el.classList.toggle('active', el.dataset.brush === this.activeBrushId);
    }
    this.updateHint();
  }

  updateHint(extra) {
    const def = this.activeBrushId ? BRUSH_BY_ID[this.activeBrushId] : null;
    if (extra !== undefined) {
      this.hintEl.textContent = extra;
      return;
    }
    if (def) {
      this.hintEl.textContent = `${def.emoji} ${def.label} — ${def.hint}`;
    } else {
      this.hintEl.textContent = '👆 선택/이동 모드 — 한 손가락 드래그: 카메라 이동 · 탭: 주민/왕국 선택 · 브러시를 골라 칠하기';
    }
  }
}
