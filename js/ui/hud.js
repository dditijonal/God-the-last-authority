/*
 * 상단 바 · 하단 바 · 패널 접기 상태 갱신
 */
import { QUALITY_PRESETS, SPEED_HINT } from '../config/constants.js';
import { secondsToParts, formatGameDate, formatGameTime } from '../sim/time.js';
import { getWorldStats } from '../sim/worldState.js';
import { cityTemperature, getCityWeatherKey, weatherTypeOf } from '../sim/climate.js';
import { findCity } from '../sim/humans.js';
import { qualityLabel } from '../engine/adaptive.js';
import { esc, fmtPop } from './dom.js';

export function updateTopBar(app) {
  const w = app.world;
  if (!w) return;
  const parts = secondsToParts(w.clock.totalSeconds);
  const setText = (id, text) => { const el = document.getElementById(id); if (el && el.textContent !== text) el.textContent = text; };
  setText('clock-date', formatGameDate(parts));
  setText('clock-time', formatGameTime(parts));

  const effectiveSpeed = w.clock.paused ? 0 : (w.clock.speed || 0);
  let speedText;
  if (w.clock.paused) speedText = '⏸ 일시정지';
  else if (effectiveSpeed === 0) speedText = '⏸ 정지';
  else speedText = `${effectiveSpeed}x`;
  if (app.state.viewMode === 'human') speedText += ' · 🚶 인간 시점';
  setText('clock-speed-badge', speedText);

  const stats = getWorldStats(w);
  setText('stat-pop', fmtPop(stats.population));
  setText('stat-countries', String(stats.countries));
  setText('stat-cities', String(stats.cities));
  setText('stat-humans', String(stats.humansAlive));
  setText('stat-faith', stats.faith.toFixed(1));
  setText('stat-era', stats.eraLabel);

  const fps = app.fps ? Math.round(app.fps) : 0;
  setText('badge-fps', `${fps} FPS`);
  const adv = app.adaptive;
  const qLabel = adv ? qualityLabel(adv.level) : '-';
  setText('badge-quality', `화질 ${qLabel}${adv && adv.auto ? ' · 자동' : ''}`);
  const rendererEl = document.getElementById('badge-renderer');
  if (rendererEl) {
    const label = app.rendererInfo ? app.rendererInfo.label : 'WebGL2';
    const text = app.rendererInfo && app.rendererInfo.webgpuDetected ? `${label} · WebGPU 감지` : label;
    if (rendererEl.textContent !== text) rendererEl.textContent = text;
    if (rendererEl.title !== (app.rendererInfo ? app.rendererInfo.note : '')) rendererEl.title = app.rendererInfo ? app.rendererInfo.note : '';
  }
  setText('badge-save', app.saveStatusText || '저장 대기');

  /* 하단 배속 버튼 활성 표시 */
  document.querySelectorAll('#speed-buttons .speed-btn').forEach((btn) => {
    const sp = Number(btn.dataset.speed);
    let active = false;
    if (sp === 0) active = effectiveSpeed === 0;
    else active = effectiveSpeed === sp && !w.clock.paused;
    btn.classList.toggle('active', active);
  });
  const rotBtn = document.getElementById('btn-rotation');
  if (rotBtn) {
    const on = !!w.settings.earthRotation;
    rotBtn.classList.toggle('active', on);
    const text = `🌍 자전 ${on ? 'ON' : 'OFF'}`;
    if (rotBtn.textContent !== text) rotBtn.textContent = text;
  }
  const obsBtn = document.getElementById('btn-observe');
  if (obsBtn) obsBtn.classList.toggle('active', !!app.state.observe);
  const hvBtn = document.getElementById('btn-human-view');
  if (hvBtn) hvBtn.title = SPEED_HINT;

  const lodEl = document.getElementById('lod-indicator');
  if (lodEl && app.earth) {
    const s = app.earth.getLODSummary();
    const targetCity = app.state.powerCityId ? findCity(w, app.state.powerCityId) : null;
    const wk = targetCity ? getCityWeatherKey(w, targetCity) : w.weather.global;
    const wt = weatherTypeOf(wk);
    const temp = targetCity ? ` · ${cityTemperature(w, targetCity, parts)}℃` : '';
    const tierLabel = ['지구 전체', '표면 지형', '도시 스카이라인', '사람·항로'][s.surfaceTier || 0] || '';
    const text = `LOD ${s.globe} · ${tierLabel} · ${wt.icon} ${wt.label}${temp} · 전쟁 ${s.wars || 0}`;
    if (lodEl.textContent !== text) lodEl.textContent = text;
  }
}

/* 패널 접기/관찰 모드/인간 시점 전환에 따른 body 클래스 */
export function applyPanelVisibility(app) {
  const body = document.body;
  const st = app.state;
  body.classList.toggle('left-collapsed', !!st.leftCollapsed);
  body.classList.toggle('right-collapsed', !!st.rightCollapsed);
  body.classList.toggle('observe-mode', !!st.observe);
  body.classList.toggle('in-human-view', st.viewMode === 'human');
  body.classList.toggle('right-tab-powers', st.rightTab === 'powers');
  body.classList.toggle('left-tab-' + (st.leftTab || 'summary'), true);
  const lt = document.getElementById('btn-left-toggle');
  if (lt) lt.classList.toggle('active', !st.leftCollapsed);
  const rt = document.getElementById('btn-right-toggle');
  if (rt) rt.classList.toggle('active', !st.rightCollapsed);
}

export { esc };
