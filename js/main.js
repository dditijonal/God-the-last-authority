/*
 * GOD: THE LAST AUTHORITY — v1.0.0 (PHASE 1~7 통합)
 * 메인 오케스트레이터: 렌더러 초기화 → 세계 생성/불러오기 → 3D 지구·인간 시점 →
 * 시뮬레이션 루프 → UI 바인딩(모든 버튼은 action 레지스트리의 실제 동작에 연결) → 자동 저장/백그라운드 처리.
 */
import * as THREE from './vendor/three.js';
import {
  VERSION, SPEED_OPTIONS, QUALITY_PRESETS, SAVE_KEY, LIMITS,
  WEATHER_TYPES, WEATHER_KEYS, SEASON_KEYS, JOBS, TALENTS, BELIEFS, PERSONALITY_TRAITS,
  ADAPTIVE
} from './config/constants.js';
import {
  createWorld, getWorldStats, validateWorld, getRelativeTime, formatBytes, estimateWorldSize
} from './sim/worldState.js';
import { SimulationEngine } from './sim/engine.js';
import { secondsToParts } from './sim/time.js';
import { findCity, findHuman, findCountry } from './sim/humans.js';
import { capitalOf } from './sim/civilization.js';
import * as Powers from './sim/powers.js';
import { setTemperatureOffset } from './sim/climate.js';
import { saveWorld, loadWorld, deleteWorld, getStorageInfo } from './storage/worldStore.js';
import { detectRendererCapabilities } from './engine/rendererState.js';
import { AdaptiveQuality, qualityLabel } from './engine/adaptive.js';
import { EarthScene } from './engine/earthScene.js';
import { HumanView } from './engine/humanView.js';
import { PostFX } from './engine/postfx.js';
import { GlobeControls } from './ui/globeControls.js';
import {
  renderLeft, renderHumanList, htmlSummary, htmlCountries, htmlCities,
  htmlHistoryFilters, htmlHistoryList
} from './ui/leftPanel.js';
import {
  renderRight, htmlSelection, htmlCountryTab, updateRightLive,
  getSelectedHuman, getSelectedCountry, getTargetCity, getTargetLocation
} from './ui/rightPanel.js';
import { updateTopBar, applyPanelVisibility } from './ui/hud.js';
import {
  bindHumanViewUI, updateHumanViewHud, showHumanDialog, hideHumanDialog
} from './ui/humanViewUI.js';
import {
  $, esc, toast, openModal, closeModal, confirmModal, isModalOpen, fmtInt, scrollPreserve
} from './ui/dom.js';

/* ── 앱 컨텍스트 ─────────────────────────────────────────── */
const app = {
  world: null,
  engine: null,
  renderer: null,
  rendererInfo: null,
  earth: null,
  humanView: null,
  postfx: null,
  controls: null,
  adaptive: null,
  shadowsEnabled: false,
  postfxEnabled: true,
  fps: 60,
  saveStatusText: '저장 대기',
  saveInfo: {},
  saveStorage: 'indexedDB',
  autoPausedByBackground: false,
  loadedFromSave: false,
  lastSavedAt: null,
  state: {
    leftTab: 'summary',
    rightTab: 'selection',
    leftCollapsed: false,
    rightCollapsed: false,
    observe: false,
    selected: null,
    selectedHumanId: null,
    selectedCountryId: null,
    powerCityId: null,
    weatherGlobal: false,
    createMode: null,
    historyType: 'all',
    humanSearch: '',
    humanFilter: 'alive',
    viewMode: 'god',
    humanViewHumanId: null,
    qualityMode: 'auto'
  }
};
window.__GTLA__ = app; // 디버깅/검증용 핸들

const actions = new Map();
function action(name, fn) { actions.set(name, fn); }
function runAction(name, dataset, el, event) {
  const fn = actions.get(name);
  if (!fn) { toast('알 수 없는 동작: ' + name, 'error'); return; }
  try {
    const out = fn(dataset || {}, el, event);
    if (out && typeof out.catch === 'function') out.catch((err) => { console.error(err); toast('오류: ' + err.message, 'error'); });
  } catch (err) {
    console.error(err);
    toast('오류: ' + err.message, 'error');
  }
}

/* ── 로딩/오류 화면 ─────────────────────────────────────── */
function setLoading(pct, text) {
  const fill = $('loading-fill');
  const t = $('loading-text');
  if (fill) fill.style.width = `${Math.max(4, Math.min(100, pct))}%`;
  if (t) t.textContent = text;
}
function hideLoading() {
  const el = $('loading-screen');
  if (el) el.classList.add('hidden');
}
function showFatal(err) {
  const loading = $('loading-screen');
  if (loading) loading.classList.add('hidden');
  const fatal = $('fatal-screen');
  const text = $('fatal-text');
  if (text) text.textContent = `${err && err.message ? err.message : String(err)}\n\n탐지 결과: ${app.rendererInfo ? app.rendererInfo.note : ''}`;
  if (fatal) fatal.classList.remove('hidden');
}
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 30)));

/* ── 초기화 ─────────────────────────────────────────────── */
async function boot() {
  setLoading(6, '렌더러 기능 감지 중...');
  app.rendererInfo = await detectRendererCapabilities();
  if (!app.rendererInfo.canRender) {
    showFatal(new Error(app.rendererInfo.note || 'WebGL2를 사용할 수 없습니다.'));
    return;
  }

  setLoading(16, '저장된 세계 확인 중...');
  let world = null;
  try {
    const loaded = await loadWorld(SAVE_KEY);
    if (loaded.ok && loaded.world) {
      world = loaded.world;
      app.loadedFromSave = true;
      app.lastSavedAt = loaded.savedAt;
      app.saveStorage = loaded.storage || 'indexedDB';
    }
  } catch (e) { world = null; }
  if (!world) {
    world = createWorld({ seed: Date.now() });
  }
  normalizeWorldSettings(world);
  app.world = world;
  app.engine = new SimulationEngine(world);

  setLoading(28, '3D 렌더러 초기화 중...');
  await nextFrame();
  initRenderer();

  setLoading(40, `지구 텍스처 생성 중... (${app.earth ? app.earth.textureInfo.size : 1024}px 절차적 지구)`);
  await nextFrame();

  setLoading(72, '인간 시점 환경 준비 중...');
  await nextFrame();
  app.humanView = new HumanView({ renderer: app.renderer, preset: QUALITY_PRESETS[app.adaptive.level] });
  app.humanView.attach(app.renderer.domElement);

  setLoading(86, 'UI 연결 중...');
  await nextFrame();
  registerActions();
  bindUI();
  setDefaultSelection();
  refreshAll();
  applyQuality();

  setLoading(100, '세계에 접속합니다...');
  await nextFrame();
  hideLoading();
  if (app.adaptive) {
    app.adaptive.update = app.adaptive.update.bind(app.adaptive);
  }
  toast(app.loadedFromSave
    ? `이전 세계를 불러왔습니다 (${world.meta.worldName || '세계'})`
    : '새 세계가 창조되었습니다. 지구를 탭하거나 신의 권능을 사용해 보세요!', 'success', 3400);
  if (world.clock.paused) toast('저장된 세계가 일시정지 상태입니다. 하단 배속 버튼으로 시간을 재개하세요.', 'warn', 4200);
  refreshSaveInfo();
  startLoop();

  /* Service Worker (PWA 오프라인 캐시) */
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    try { navigator.serviceWorker.register('./sw.js').catch(() => {}); } catch (e) { /* ignore */ }
  }
}

function normalizeWorldSettings(world) {
  world.settings = Object.assign({
    quality: 'auto', shadows: null, postfx: null, earthRotation: true,
    showHumanMarkers: true, showSettlementLOD: true
  }, world.settings || {});
  world.simAcc = world.simAcc || {};
  world.history = world.history || [];
  world.interventions = world.interventions || [];
  world.snapshots = world.snapshots || [];
  world.features = world.features || [];
  if (!world.meta.dataNotices) world.meta.dataNotices = {};
}

function detectDeviceProfile() {
  const ua = navigator.userAgent || '';
  const isTouchMac = /Macintosh/.test(ua) && (navigator.maxTouchPoints || 0) > 1;
  const isIPad = /iPad|iPhone|iPod/.test(ua) || isTouchMac;
  const isAndroid = /Android/.test(ua);
  const cores = navigator.hardwareConcurrency || 4;
  if (cores <= 2) return 'low';
  if (isIPad || isAndroid || /Mobile/.test(ua)) return 'medium';
  return 'high';
}

function initRenderer() {
  const canvas = $('globe-canvas');
  const world = app.world;
  const devicePreset = detectDeviceProfile();
  let presetKey = devicePreset;
  let auto = true;
  if (world.settings.quality && world.settings.quality !== 'auto' && QUALITY_PRESETS[world.settings.quality]) {
    presetKey = world.settings.quality;
    auto = false;
    app.state.qualityMode = world.settings.quality;
  } else {
    app.state.qualityMode = 'auto';
  }
  app.adaptive = new AdaptiveQuality({ presetKey, auto });
  if (!auto) app.adaptive.applyManual(presetKey);
  const preset = QUALITY_PRESETS[app.adaptive.level];

  const renderer = new THREE.WebGLRenderer({
    canvas, antialias: !!preset.antialias, alpha: false, stencil: false,
    powerPreference: 'high-performance', preserveDrawingBuffer: false
  });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.03;
  renderer.shadowMap.enabled = false;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x02040a, 1);
  app.renderer = renderer;

  app.earth = new EarthScene({
    renderer, world, preset, seed: 20260101,
    onLOD: () => { /* LOD 변화는 하단 표시기에 자동 반영 */ }
  });
  app.postfx = new PostFX(renderer, { bloomStrength: preset.bloomStrength });
  app.controls = new GlobeControls(canvas, app.earth, {
    onTap: handleGlobeTap,
    onLongPress: handleGlobeLongPress
  });
  bindHumanViewUI(app);

  window.addEventListener('resize', resizeAll);
  window.addEventListener('orientationchange', () => setTimeout(resizeAll, 260));
  resizeAll();
}

function resizeAll() {
  if (!app.renderer) return;
  const w = Math.max(1, window.innerWidth);
  const h = Math.max(1, window.innerHeight);
  const pr = app.renderer.getPixelRatio();
  app.renderer.setSize(w, h, false);
  if (app.earth) app.earth.setSize(w, h);
  if (app.humanView) app.humanView.setSize(w, h);
  if (app.postfx) app.postfx.setSize(Math.floor(w * pr), Math.floor(h * pr));
}

function applyQuality() {
  if (!app.renderer || !app.adaptive) return;
  const adv = app.adaptive;
  const preset = QUALITY_PRESETS[adv.level];
  const dpr = (typeof window !== 'undefined' ? window.devicePixelRatio : 1) || 1;
  const effectivePR = Math.max(ADAPTIVE.minPixelRatio, Math.min(dpr, adv.pixelRatio, preset.maxPixelRatio));
  if (Math.abs(app.renderer.getPixelRatio() - effectivePR) > 0.01) {
    app.renderer.setPixelRatio(effectivePR);
    resizeAll();
  }
  app.earth.preset = preset;
  const w = app.world;
  const shadows = w.settings.shadows !== null ? !!w.settings.shadows : !!preset.shadows;
  const postfxOn = w.settings.postfx !== null ? !!w.settings.postfx : !!preset.postfx;
  app.shadowsEnabled = shadows;
  app.postfxEnabled = postfxOn;
  app.renderer.shadowMap.enabled = shadows;
  if (app.postfx) app.postfx.setParams({ bloomStrength: preset.bloomStrength });
  if (app.humanView) app.humanView.shadowsEnabled = shadows;
}

/* ── 세계 선택 기본값 ──────────────────────────────────── */
function setDefaultSelection() {
  const w = app.world;
  const st = app.state;
  const firstCity = (w.cities || [])[0] || null;
  st.selected = firstCity ? { kind: 'city', id: firstCity.id } : null;
  st.powerCityId = firstCity ? firstCity.id : null;
  st.selectedCountryId = firstCity ? firstCity.countryId : ((w.countries || [])[0] || {}).id || null;
  const leader = st.selectedCountryId ? (w.countries || []).find((c) => c.id === st.selectedCountryId) : null;
  const leaderHuman = leader && leader.leaderId ? findHuman(w, leader.leaderId) : ((w.humans || [])[0] || null);
  st.selectedHumanId = leaderHuman ? leaderHuman.id : null;
  st.historyType = 'all';
  st.createMode = null;
  if (app.earth) app.earth.setSelected(st.selected);
}

function clearInvalidSelection() {
  const w = app.world;
  const st = app.state;
  const s = st.selected;
  if (s) {
    let valid = true;
    if (s.kind === 'city') valid = !!findCity(w, s.id);
    else if (s.kind === 'human') valid = !!findHuman(w, s.id);
    else if (s.kind === 'country') valid = !!findCountry(w, s.id);
    else if (s.kind === 'feature') valid = !!(w.features || []).find((f) => f.id === s.id);
    if (!valid) { st.selected = null; if (app.earth) app.earth.setSelected(null); }
  }
  if (st.selectedHumanId && !findHuman(w, st.selectedHumanId)) st.selectedHumanId = null;
  if (st.selectedCountryId && !findCountry(w, st.selectedCountryId)) st.selectedCountryId = null;
  if (!st.powerCityId || !findCity(w, st.powerCityId)) st.powerCityId = ((w.cities || [])[0] || {}).id || null;
}

/* ── 선택/지구 탭 처리 ─────────────────────────────────── */
function selectEntity(entity, { fly = false, openRight = null, expandRight = true } = {}) {
  const w = app.world;
  const st = app.state;
  st.selected = entity || null;
  if (entity) {
    if (entity.kind === 'city') {
      const c = findCity(w, entity.id);
      if (c) { st.powerCityId = c.id; if (c.countryId) st.selectedCountryId = c.countryId; }
    } else if (entity.kind === 'human') {
      const h = findHuman(w, entity.id);
      if (h) {
        st.selectedHumanId = h.id;
        if (h.cityId) { st.powerCityId = h.cityId; const c = findCity(w, h.cityId); if (c && c.countryId) st.selectedCountryId = c.countryId; }
        else if (h.countryId) st.selectedCountryId = h.countryId;
      }
    } else if (entity.kind === 'country') {
      st.selectedCountryId = entity.id;
      const country = findCountry(w, entity.id);
      const cap = country ? capitalOf(w, country) : null;
      if (cap) st.powerCityId = cap.id;
    } else if (entity.kind === 'feature') {
      const f = (w.features || []).find((x) => x.id === entity.id);
      if (f) { if (f.cityId) st.powerCityId = f.cityId; if (f.countryId) st.selectedCountryId = f.countryId; }
    }
  }
  if (app.earth) app.earth.setSelected(st.selected);
  if (fly && entity && app.earth) {
    let pos = null;
    if (entity.kind === 'location') pos = { lat: entity.lat, lon: entity.lon };
    else if (entity.kind === 'city') { const c = findCity(w, entity.id); if (c) pos = { lat: c.lat, lon: c.lon }; }
    else if (entity.kind === 'human') { const h = findHuman(w, entity.id); const c = h && findCity(w, h.cityId); if (c) pos = { lat: c.lat, lon: c.lon }; }
    else if (entity.kind === 'country') { const c = findCountry(w, entity.id); if (c) pos = { lat: c.center.lat, lon: c.center.lon }; }
    else if (entity.kind === 'feature') { const f = (w.features || []).find((x) => x.id === entity.id); if (f) pos = { lat: f.lat, lon: f.lon }; }
    if (pos) app.earth.flyTo(pos.lat, pos.lon);
  }
  if (openRight) {
    st.rightTab = openRight;
    if (expandRight) { st.rightCollapsed = false; st.observe = false; }
  }
  refreshAll();
}

function handleGlobeTap(hit) {
  if (app.state.viewMode !== 'god' || !hit) return;
  if (app.state.createMode) { executeCreateAt(hit); return; }
  if (hit.kind === 'location') {
    selectEntity({ kind: 'location', lat: hit.lat, lon: hit.lon }, { fly: false });
    return;
  }
  if (hit.kind === 'city' || hit.kind === 'country' || hit.kind === 'human' || hit.kind === 'feature') {
    selectEntity({ kind: hit.kind, id: hit.id }, { fly: false, openRight: 'selection' });
    const label = hit.label || '';
    if (label) toast(`${label} 선택`, 'info', 1200);
  }
}

function handleGlobeLongPress(hit) {
  if (app.state.viewMode !== 'god' || !hit) return;
  if (hit.kind === 'location') {
    selectEntity({ kind: 'location', lat: hit.lat, lon: hit.lon }, { fly: true, openRight: 'selection' });
  } else {
    selectEntity({ kind: hit.kind, id: hit.id }, { fly: true, openRight: 'selection' });
  }
  app.state.rightCollapsed = false;
  applyPanelVisibility(app);
  refreshAll();
}

function executeCreateAt(hit) {
  const mode = app.state.createMode;
  app.state.createMode = null;
  const w = app.world;
  let res = null;
  if (mode === 'city') res = Powers.powerCreateCity(w, { lat: hit.lat, lon: hit.lon });
  else if (mode === 'country') res = Powers.powerCreateCountry(w, { lat: hit.lat, lon: hit.lon });
  else if (mode === 'mountain') res = Powers.powerCreateMountain(w, { lat: hit.lat, lon: hit.lon });
  else if (mode === 'sea') res = Powers.powerCreateSea(w, { lat: hit.lat, lon: hit.lon });
  else if (mode === 'river') res = Powers.powerCreateRiver(w, { lat: hit.lat, lon: hit.lon });
  else if (mode === 'island') res = Powers.powerCreateIsland(w, { lat: hit.lat, lon: hit.lon });
  if (res) {
    if (res.ok) { app.earth.syncFromWorld(); }
    handleResult(res, { select: res.select || (res.city ? { kind: 'city', id: res.city.id } : res.country ? { kind: 'country', id: res.country.id } : res.feature ? { kind: 'feature', id: res.feature.id } : null) });
  } else {
    refreshAll();
  }
}

/* ── 결과 처리 ─────────────────────────────────────────── */
function handleResult(res, { select = null, fly = true } = {}) {
  if (!res) return;
  if (res.ok) {
    if (res.message) toast(res.message, 'success');
  } else {
    toast(res.message || res.error || '실행하지 못했습니다.', 'error');
    return;
  }
  markDirty();
  if (app.earth && app.state.viewMode === 'god') app.earth.syncFromWorld();
  if (select) {
    const openRight = select.kind === 'human' ? 'human' : select.kind === 'country' ? 'country' : 'selection';
    selectEntity(select, { fly, openRight });
  } else {
    refreshAll();
  }
}

/* ── 새로고침/실시간 갱신 ─────────────────────────────── */
function refreshAll() {
  if (!app.world) return;
  clearInvalidSelection();
  const lb = $('left-body');
  const rb = $('right-body');
  scrollPreserve(lb, () => refreshLeftInner());
  scrollPreserve(rb, () => refreshRightInner());
  if (app.state.viewMode === 'god' && app.earth) app.earth.setSelected(app.state.selected);
  updateTopBar(app);
  applyPanelVisibility(app);
  updateRightLive(app);
}

function refreshLeftInner() {
  const st = app.state;
  const search = $('human-search');
  if (search && search.value !== st.humanSearch) search.value = st.humanSearch || '';
  const filter = $('human-filter');
  if (filter && filter.value !== st.humanFilter) filter.value = st.humanFilter || 'alive';
  renderLeft(app);
}
function refreshRightInner() {
  renderRight(app);
}

/* 좌측 일부 탭만 갱신 (검색창 포커스 유지) */
function refreshHistoryPane() {
  const f = $('history-filters');
  const l = $('history-list');
  if (f) f.innerHTML = htmlHistoryFilters(app);
  if (l) l.innerHTML = htmlHistoryList(app);
}
function refreshLeftLive() {
  const st = app.state;
  const pane = st.leftTab;
  if (pane === 'summary') { const el = $('left-summary'); if (el) el.innerHTML = htmlSummary(app); }
  else if (pane === 'countries') { const el = $('left-countries'); if (el) el.innerHTML = htmlCountries(app); }
  else if (pane === 'cities') { const el = $('left-cities'); if (el) el.innerHTML = htmlCities(app); }
  else if (pane === 'history') refreshHistoryPane();
}
function refreshRightLivePanes() {
  if (app.state.viewMode !== 'god') return;
  if (app.state.rightTab === 'selection') {
    const el = $('right-selection');
    if (el) el.innerHTML = htmlSelection(app);
  } else if (app.state.rightTab === 'country') {
    const el = $('right-country');
    if (el) el.innerHTML = htmlCountryTab(app);
  }
  updateRightLive(app);
}

/* ── 저장 ─────────────────────────────────────────────── */
let dirty = false;
let saving = false;
let saveDebounce = null;
let lastAutosaveRealTime = 0;
let lastAutosaveDay = -1;

function markDirty() {
  dirty = true;
  app.saveStatusText = '변경됨 · 저장 대기';
  if (saveDebounce) clearTimeout(saveDebounce);
  saveDebounce = setTimeout(() => { saveDebounce = null; saveNow(false); }, 1500);
}

async function saveNow(manual = false) {
  if (saving || !app.world) return;
  saving = true;
  app.saveStatusText = '저장 중...';
  try {
    const res = await saveWorld(app.world, SAVE_KEY);
    if (res.ok) {
      dirty = false;
      app.lastSavedAt = res.savedAt;
      app.saveStorage = res.storage === 'localStorage' ? 'localStorage' : 'IndexedDB';
      const d = new Date(res.savedAt);
      app.saveStatusText = `저장됨 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      if (manual) toast(`저장 완료 (${res.storage === 'indexedDB' ? 'IndexedDB' : 'localStorage 폴백'})`, 'success');
    } else {
      app.saveStatusText = '저장 실패';
      if (manual) toast('저장 실패: ' + (res.error || ''), 'error');
    }
  } catch (e) {
    app.saveStatusText = '저장 실패';
    if (manual) toast('저장 오류: ' + e.message, 'error');
  }
  saving = false;
  await refreshSaveInfo();
  updateTopBar(app);
}

async function refreshSaveInfo() {
  try {
    const info = await getStorageInfo(app.world);
    app.saveInfo = {
      ...info,
      lastSavedAt: info.lastSavedAt || app.lastSavedAt,
      lastSavedText: (info.lastSavedAt || app.lastSavedAt) ? getRelativeTime(info.lastSavedAt || app.lastSavedAt) : '아직 없음',
      storage: app.saveStorage || 'IndexedDB'
    };
  } catch (e) { /* ignore */ }
  updateRightLive(app);
}

function startAutoSaveTimer() {
  setInterval(() => {
    if (dirty && !saving) saveNow(false);
  }, 15000);
}

/* ── 렌더 루프 ─────────────────────────────────────────── */
let lastTime = 0;
let hudAccum = 0;
let uiAccum = 0;
let running = false;

function startLoop() {
  if (running) return;
  running = true;
  lastTime = performance.now();
  startAutoSaveTimer();
  requestAnimationFrame(frame);
}

function frame(now) {
  requestAnimationFrame(frame);
  if (!app.world || !app.renderer) return;
  const rawDt = Math.min(0.1, Math.max(0.001, (now - lastTime) / 1000));
  const frameMs = Math.max(1, now - lastTime);
  lastTime = now;

  const st = app.state;
  const w = app.world;
  const engine = app.engine;

  if (st.viewMode === 'god') {
    const res = engine.update(rawDt);
    const simActive = engine.getEffectiveSpeed() > 0;
    app.earth.update(rawDt, { simActive });

    /* 번개 오버레이 */
    const flashEl = $('lightning-overlay');
    if (flashEl) {
      const f = app.earth.getFlash();
      flashEl.style.opacity = f > 0.01 ? (f * 0.3).toFixed(2) : '0';
    }
    /* 렌더 */
    if (app.postfxEnabled && app.postfx) app.postfx.render(app.earth.scene, app.earth.camera);
    else {
      app.renderer.setRenderTarget(null);
      app.renderer.render(app.earth.scene, app.earth.camera);
    }
    /* FPS 측정 (실제 프레임 시간 EMA) */
    app.fps = app.fps * 0.9 + (1000 / frameMs) * 0.1;
    /* 적응형 화질 */
    const adv = app.adaptive.update(frameMs, rawDt);
    if (adv.changed) applyQuality();

    /* 게임 하루마다 자동 저장 후보 (실제 8초 간격 제한) */
    const day = Math.floor(w.clock.totalSeconds / 86400);
    if (day !== lastAutosaveDay) {
      lastAutosaveDay = day;
      if (dirty && now - lastAutosaveRealTime > 8000) {
        lastAutosaveRealTime = now;
        saveNow(false);
      }
    }
  } else {
    /* 인간 시점: 시뮬레이션은 계속 흐르고, 3D 지표면 씬을 렌더 */
    engine.update(rawDt);
    const simActive = engine.getEffectiveSpeed() > 0;
    if (app.humanView) app.humanView.update(rawDt, w, { simActive });
    const flashEl = $('lightning-overlay');
    if (flashEl) flashEl.style.opacity = '0';
    app.humanView.render(app.renderer);
    app.fps = app.fps * 0.9 + (1000 / frameMs) * 0.1;
    app.adaptive.update(frameMs, rawDt);
  }

  hudAccum += rawDt;
  if (hudAccum >= 0.25) {
    hudAccum = 0;
    updateTopBar(app);
    if (st.viewMode === 'human') updateHumanViewHud(app);
    else updateRightLive(app);
  }
  uiAccum += rawDt;
  if (uiAccum >= 1.2) {
    uiAccum = 0;
    if (st.viewMode === 'god' && !isModalOpen()) {
      clearInvalidSelection();
      const recentPanelTouch = (performance.now() - (lastPanelTouch || 0)) < 600;
      refreshLeftLive();
      if (!recentPanelTouch) refreshRightLivePanes();
    }
  }
}

let lastPanelTouch = 0;

/* ── 인간 시점 진입/종료 ──────────────────────────────── */
function enterHumanView(humanId = null) {
  const w = app.world;
  const id = humanId || app.state.selectedHumanId || (app.state.selected && app.state.selected.kind === 'human' ? app.state.selected.id : null);
  const h = id ? findHuman(w, id) : null;
  if (!h) { toast('먼저 인간을 선택하세요 (왼쪽 인간 목록 또는 지구의 하늘색 마커)', 'warn'); return; }
  if (!h.alive) { toast('사망한 인물입니다. 부활시키거나 다른 인물을 선택하세요.', 'warn'); return; }
  if (!app.humanView) return;
  const res = app.humanView.enter(h, w, { shadows: app.shadowsEnabled, preset: QUALITY_PRESETS[app.adaptive.level] });
  if (!res.ok) { toast(res.message, 'error'); return; }
  app.state.viewMode = 'human';
  app.state.humanViewHumanId = h.id;
  app.controls.enable(false);
  app.engine.resetAccumulator();
  hideHumanDialog();
  applyPanelVisibility(app);
  updateHumanViewHud(app);
  toast(res.message + ' (드래그: 시점 · 조이스틱/WASD: 이동)', 'success', 3600);
}

function exitHumanView() {
  if (app.state.viewMode !== 'human') return;
  const res = app.humanView.exit();
  app.state.viewMode = 'god';
  app.state.humanViewHumanId = null;
  app.controls.enable(true);
  app.engine.resetAccumulator();
  hideHumanDialog();
  applyPanelVisibility(app);
  refreshAll();
  toast(res.message, 'success');
}

/* ── 액션 등록 (모든 data-action 은 여기에 등록) ───────── */
function registerActions() {
  /* 패널/탭 */
  action('toggle-left', () => {
    const st = app.state;
    st.observe = false;
    st.leftCollapsed = !st.leftCollapsed;
    applyPanelVisibility(app);
  });
  action('toggle-right', () => {
    const st = app.state;
    st.observe = false;
    st.rightCollapsed = !st.rightCollapsed;
    applyPanelVisibility(app);
  });
  action('left-tab', (d) => {
    app.state.leftTab = d.tab;
    app.state.leftCollapsed = false;
    app.state.observe = false;
    refreshLeftInner();
    applyPanelVisibility(app);
  });
  action('right-tab', (d) => {
    app.state.rightTab = d.tab;
    app.state.rightCollapsed = false;
    app.state.observe = false;
    refreshRightInner();
    updateRightLive(app);
    applyPanelVisibility(app);
  });
  action('act-open-tab', (d) => {
    app.state.rightTab = d.tab;
    app.state.rightCollapsed = false;
    app.state.observe = false;
    refreshRightInner();
    updateRightLive(app);
    applyPanelVisibility(app);
  });

  /* 선택 */
  action('select-city', (d) => selectEntity({ kind: 'city', id: d.id }, { fly: true, openRight: 'selection' }));
  action('select-country', (d) => selectEntity({ kind: 'country', id: d.id }, { fly: true, openRight: 'country' }));
  action('select-human', (d) => selectEntity({ kind: 'human', id: d.id }, { fly: true, openRight: 'human' }));
  action('select-feature', (d) => selectEntity({ kind: 'feature', id: d.id }, { fly: true, openRight: 'selection' }));
  action('select-history', (d) => {
    const w = app.world;
    const e = (w.history || []).find((x) => String(x.id) === String(d.id));
    if (!e) return;
    if (e.humanId && findHuman(w, e.humanId)) selectEntity({ kind: 'human', id: e.humanId }, { fly: true, openRight: 'human' });
    else if (e.cityId && findCity(w, e.cityId)) selectEntity({ kind: 'city', id: e.cityId }, { fly: true, openRight: 'selection' });
    else if (e.countryId && findCountry(w, e.countryId)) selectEntity({ kind: 'country', id: e.countryId }, { fly: true, openRight: 'country' });
    else if (e.featureId && (w.features || []).find((f) => f.id === e.featureId)) selectEntity({ kind: 'feature', id: e.featureId }, { fly: true, openRight: 'selection' });
  });
  action('fly-selected', () => {
    const s = app.state.selected;
    if (!s) { toast('선택된 대상이 없습니다', 'warn'); return; }
    if (app.earth) app.earth.setSelected(s);
    selectEntity(s, { fly: true });
  });

  /* 시간/시점 */
  action('set-speed', (d) => {
    const sp = Number(d.speed);
    const c = app.world.clock;
    c.speed = sp;
    c.paused = false;
    app.engine.resetAccumulator();
    updateTopBar(app);
    toast(sp === 0 ? '시간 정지' : `시간 ${sp}x`, 'info', 1200);
  });
  action('toggle-rotation', () => {
    const w = app.world;
    w.settings.earthRotation = !w.settings.earthRotation;
    markDirty();
    refreshAll();
  });
  action('reset-view', () => {
    if (app.state.viewMode !== 'god') return;
    app.earth.resetView();
    toast('지구 전체 시점으로 복귀했습니다', 'info', 1200);
  });
  action('toggle-observe', () => {
    const st = app.state;
    st.observe = !st.observe;
    if (st.observe) { st.leftCollapsed = true; st.rightCollapsed = true; }
    else { st.leftCollapsed = false; st.rightCollapsed = false; }
    applyPanelVisibility(app);
    updateTopBar(app);
  });

  /* 인간 시점 */
  action('enter-human-view', () => enterHumanView());
  action('act-enter-human-view', () => enterHumanView());
  action('exit-human-view', () => exitHumanView());
  action('close-dialog', () => hideHumanDialog());
  action('hv-jump', () => { if (app.humanView) app.humanView.jump(); });
  action('hv-interact', () => {
    if (app.state.viewMode !== 'human' || !app.humanView) return;
    const res = app.humanView.interact();
    if (res.type === 'dialog') {
      showHumanDialog(app, { name: res.name, text: res.text });
      markDirty();
    } else {
      showHumanDialog(app, { name: '', text: res.text, duration: 3200 });
    }
    updateHumanViewHud(app);
  });
  action('hv-view', () => {
    if (app.state.viewMode !== 'human' || !app.humanView) return;
    const mode = app.humanView.toggleView();
    showHumanDialog(app, { name: '', text: `시점: ${mode === 'first' ? '1인칭' : '3인칭'}`, duration: 1400 });
  });

  /* 모달 */
  action('modal-cancel', () => closeModal());
  action('modal-confirm', () => confirmModal());

  /* 역사 필터 */
  action('history-filter', (d) => {
    app.state.historyType = d.type;
    refreshHistoryPane();
  });

  /* 창조 */
  action('act-create-human', (d) => {
    const w = app.world;
    const cityId = d.city || (getTargetCity(app) || {}).id;
    const res = Powers.powerCreateHuman(w, { cityId });
    handleResult(res, { select: res.ok ? { kind: 'human', id: res.human.id } : null });
  });
  action('act-create-animal', () => {
    const city = getTargetCity(app);
    if (!city) { toast('대상 도시가 없습니다', 'warn'); return; }
    handleResult(Powers.powerCreateAnimal(app.world, { cityId: city.id }), { select: null });
  });
  action('act-create-plant', () => {
    const city = getTargetCity(app);
    if (!city) { toast('대상 도시가 없습니다', 'warn'); return; }
    handleResult(Powers.powerCreatePlant(app.world, { cityId: city.id }), { select: null });
  });
  const armMode = (mode, label) => {
    app.state.createMode = mode;
    app.state.rightTab = 'powers';
    app.state.rightCollapsed = false;
    app.state.observe = false;
    toast(`${label} 위치를 지구에서 탭하세요`, 'warn', 3000);
    refreshAll();
  };
  action('arm-create-city', () => armMode('city', '도시를 창조할'));
  action('arm-create-country', () => armMode('country', '국가를 창조할'));
  action('arm-create-mountain', () => armMode('mountain', '산맥을 창조할'));
  action('arm-create-sea', () => armMode('sea', '바다를 창조할'));
  action('arm-create-river', () => armMode('river', '강을 창조할'));
  action('arm-create-island', () => armMode('island', '섬을 창조할'));
  action('cancel-create-mode', () => { app.state.createMode = null; refreshAll(); });
  const createHere = (fn, extra) => {
    const loc = getTargetLocation(app);
    if (!loc) { toast('먼저 지구에서 위치를 선택하거나 도시·국가·지형을 선택하세요.', 'warn'); return; }
    const res = fn(app.world, { lat: loc.lat, lon: loc.lon, ...(extra || {}) });
    handleResult(res, {
      select: res.ok ? (res.select || (res.city ? { kind: 'city', id: res.city.id } : res.country ? { kind: 'country', id: res.country.id } : res.feature ? { kind: 'feature', id: res.feature.id } : null)) : null
    });
  };
  action('act-create-city-here', () => createHere(Powers.powerCreateCity));
  action('act-create-country-here', () => createHere(Powers.powerCreateCountry));
  action('act-create-mountain-here', () => createHere(Powers.powerCreateMountain));
  action('act-create-sea-here', () => createHere(Powers.powerCreateSea));
  action('act-create-river-here', () => createHere(Powers.powerCreateRiver));
  action('act-create-island-here', () => createHere(Powers.powerCreateIsland));

  /* 삭제 */
  action('act-delete-selected', () => {
    const w = app.world;
    const s = app.state.selected;
    if (!s) { toast('삭제할 대상을 먼저 선택하세요.', 'warn'); return; }
    let res = null;
    let cleared = true;
    if (s.kind === 'human') res = Powers.powerDeleteHuman(w, s.id);
    else if (s.kind === 'city') res = Powers.powerDeleteCity(w, s.id);
    else if (s.kind === 'country') res = Powers.powerDeleteCountry(w, s.id);
    else if (s.kind === 'feature') res = Powers.powerDeleteFeature(w, s.id);
    else { toast('좌표는 삭제 대상이 아닙니다. 도시·국가·인간·지형을 선택하세요.', 'warn'); return; }
    if (res && res.ok) {
      app.earth.syncFromWorld();
      if (cleared) { app.state.selected = null; app.earth.setSelected(null); }
      handleResult(res, { select: null });
    } else handleResult(res);
  });
  action('act-delete-animal', () => {
    const city = getTargetCity(app);
    if (!city) { toast('대상 도시가 없습니다', 'warn'); return; }
    handleResult(Powers.powerDeleteAnimal(app.world, { cityId: city.id }));
  });
  action('act-delete-plant', () => {
    const city = getTargetCity(app);
    if (!city) { toast('대상 도시가 없습니다', 'warn'); return; }
    handleResult(Powers.powerDeletePlant(app.world, { cityId: city.id }));
  });
  action('act-delete-animal-all', () => handleResult(Powers.powerDeleteAnimal(app.world, {})));
  action('act-delete-plant-all', () => handleResult(Powers.powerDeletePlant(app.world, {})));
  action('act-delete-building', () => {
    const city = getTargetCity(app);
    if (!city) { toast('대상 도시가 없습니다', 'warn'); return; }
    handleResult(Powers.powerDeleteBuilding(app.world, city.id));
  });

  /* 인간 개입 */
  const requireHuman = () => {
    const h = getSelectedHuman(app);
    if (!h) toast('인간을 먼저 선택하세요 (왼쪽 인간 목록 또는 지구의 하늘색 마커)', 'warn');
    return h;
  };
  const val = (id, fallback = '') => { const el = document.getElementById(id); return el ? el.value : fallback; };
  action('act-bless', () => { const h = requireHuman(); if (h) handleResult(Powers.powerBlessHuman(app.world, h.id)); });
  action('act-curse', () => { const h = requireHuman(); if (h) handleResult(Powers.powerCurseHuman(app.world, h.id)); });
  action('act-revive', () => { const h = requireHuman(); if (h) handleResult(Powers.powerReviveHuman(app.world, h.id)); });
  action('act-teleport', () => {
    const h = requireHuman(); if (!h) return;
    const dest = val('hi-teleport-city') || app.state.powerCityId;
    handleResult(Powers.powerTeleportHuman(app.world, h.id, dest));
  });
  action('act-change-age', () => {
    const h = requireHuman(); if (!h) return;
    handleResult(Powers.powerChangeAge(app.world, h.id, Number(val('hi-age'))));
  });
  action('act-change-job', () => {
    const h = requireHuman(); if (!h) return;
    handleResult(Powers.powerChangeJob(app.world, h.id, val('hi-job')));
  });
  action('act-change-ability', () => {
    const h = requireHuman(); if (!h) return;
    handleResult(Powers.powerChangeAbility(app.world, h.id, {}));
  });
  action('act-change-memory', () => {
    const h = requireHuman(); if (!h) return;
    const text = val('hi-memory').trim();
    if (!text) { toast('심을 기억 내용을 입력하세요', 'warn'); return; }
    handleResult(Powers.powerChangeMemory(app.world, h.id, text));
  });
  action('act-erase-memory', () => {
    const h = requireHuman(); if (!h) return;
    handleResult(Powers.powerChangeMemory(app.world, h.id, '', { erase: true }));
  });
  action('act-change-personality', () => {
    const h = requireHuman(); if (!h) return;
    handleResult(Powers.powerChangePersonality(app.world, h.id, val('hi-trait'), Number(val('hi-trait-value'))));
  });
  action('act-change-belief', () => {
    const h = requireHuman(); if (!h) return;
    handleResult(Powers.powerChangeBelief(app.world, h.id, val('hi-belief')));
  });
  action('act-change-religion', () => {
    const h = requireHuman(); if (!h) return;
    handleResult(Powers.powerChangeReligion(app.world, h.id, val('hi-religion')));
  });
  action('act-change-relationship', () => {
    const h = requireHuman(); if (!h) return;
    handleResult(Powers.powerChangeRelationship(app.world, h.id, val('hi-other'), val('hi-rel-type')));
  });

  /* 자연 조작 */
  action('act-weather', (d) => {
    const w = app.world;
    let target;
    if (d.city) target = d.city;
    else if (app.state.weatherGlobal) target = 'global';
    else target = (getTargetCity(app) || {}).id || 'global';
    handleResult(Powers.powerSetWeather(w, target, d.weather));
  });
  action('act-temp-step', (d) => {
    const w = app.world;
    const cur = w.earth.temperatureOffset || 0;
    const next = Math.max(-30, Math.min(30, Math.round((cur + Number(d.delta)) * 10) / 10));
    handleResult(Powers.powerSetTemperature(w, next));
  });
  action('act-temp-reset', () => handleResult(Powers.powerSetTemperature(app.world, 0)));
  action('act-sun-quick', (d) => { app.earth.previewSunLon = null; handleResult(Powers.powerSetDayNight(app.world, Number(d.deg))); });
  action('temp-change', (d, el) => { handleResult(Powers.powerSetTemperature(app.world, Number(el.value))); });
  action('season-change', (d, el) => { handleResult(Powers.powerSetSeason(app.world, el.value)); });
  action('sun-change', (d, el) => { app.earth.previewSunLon = null; handleResult(Powers.powerSetDayNight(app.world, Number(el.value))); });
  action('gravity-change', (d, el) => { handleResult(Powers.powerSetGravity(app.world, Number(el.value))); });
  action('power-city-change', (d, el) => {
    app.state.powerCityId = el.value;
    refreshAll();
  });
  action('weather-global-change', (d, el) => {
    app.state.weatherGlobal = !!el.checked;
    refreshAll();
  });

  /* 세계 조작 */
  action('act-snapshot', () => {
    const label = val('pw-snapshot-label').trim();
    const res = Powers.powerSnapshot(app.world, label);
    handleResult(res, { select: null });
  });
  action('act-restore-snapshot', (d) => {
    const id = Number(d.id);
    openModal({
      title: '시간 되돌리기',
      text: '스냅샷 시점으로 세계를 되돌립니다. 그 이후의 변화와 기록은 사라집니다.',
      confirmLabel: '되돌리기', danger: true,
      onConfirm: () => {
        const res = Powers.powerRestoreSnapshot(app.world, id);
        if (res.ok) {
          afterWorldStateReplaced();
          handleResult(res, { select: null });
          refreshAll();
        } else {
          toast(res.error || res.message || '스냅샷을 되돌릴 수 없습니다', 'error');
        }
      }
    });
  });
  action('act-delete-snapshot', (d) => {
    const res = Powers.powerDeleteSnapshot(app.world, Number(d.id));
    if (res.ok) { markDirty(); toast(res.message, 'success'); } else toast(res.message, 'error');
    refreshAll();
  });
  action('act-gravity-preset', (d) => handleResult(Powers.powerSetGravity(app.world, Number(d.gravity))));
  action('act-reset-world', () => {
    openModal({
      title: '세계 초기화',
      text: '현재 세계의 모든 도시·국가·인간·역사·스냅샷이 사라지고, 새로운 세계가 창조됩니다.',
      confirmLabel: '새 세계 창조', danger: true,
      onConfirm: () => startNewWorld()
    });
  });
  action('act-save-now', () => { saveNow(true); });
  action('act-load-save', async () => {
    const res = await loadWorld(SAVE_KEY);
    if (!res.ok || !res.world) { toast(res.error || '저장된 세계가 없습니다', 'error'); return; }
    applyLoadedWorld(res.world, res);
    toast('저장된 세계를 불러왔습니다', 'success');
  });
  action('act-new-world', () => {
    openModal({
      title: '새 세계 시작',
      text: '현재 세계를 새로 창조합니다. 저장 슬롯은 새 세계로 덮어써집니다.',
      confirmLabel: '새 세계 시작', danger: true,
      onConfirm: () => startNewWorld()
    });
  });
  action('act-delete-save', () => {
    openModal({
      title: '저장 삭제',
      text: 'IndexedDB에 저장된 세계를 삭제합니다. 현재 화면의 세계는 유지되지만, 새로고침하면 새 세계로 시작합니다.',
      confirmLabel: '저장 삭제', danger: true,
      onConfirm: async () => {
        const res = await deleteWorld(SAVE_KEY);
        toast(res.ok ? '저장을 삭제했습니다' : '삭제할 저장이 없습니다', res.ok ? 'success' : 'info');
        app.lastSavedAt = null;
        await refreshSaveInfo();
      }
    });
  });

  /* 설정 */
  action('set-quality', (d) => {
    const q = d.quality;
    const w = app.world;
    if (q === 'auto') {
      w.settings.quality = 'auto';
      app.state.qualityMode = 'auto';
      app.adaptive.auto = true;
      app.adaptive.cooldown = 0;
    } else if (QUALITY_PRESETS[q]) {
      w.settings.quality = q;
      app.state.qualityMode = q;
      app.adaptive.applyManual(q);
    } else return;
    applyQuality();
    markDirty();
    refreshAll();
    toast(`화질: ${q === 'auto' ? '자동 적응형' : qualityLabel(q)}`, 'info', 1500);
  });
  action('cycle-shadows', () => {
    const w = app.world;
    w.settings.shadows = w.settings.shadows === null ? true : w.settings.shadows === true ? false : null;
    applyQuality();
    markDirty();
    refreshAll();
  });
  action('cycle-postfx', () => {
    const w = app.world;
    w.settings.postfx = w.settings.postfx === null ? true : w.settings.postfx === true ? false : null;
    applyQuality();
    markDirty();
    refreshAll();
  });
  action('toggle-human-markers', () => {
    const w = app.world;
    w.settings.showHumanMarkers = w.settings.showHumanMarkers === false;
    app.earth.syncFromWorld();
    markDirty();
    refreshAll();
  });
  action('toggle-settlement-lod', () => {
    const w = app.world;
    w.settings.showSettlementLOD = w.settings.showSettlementLOD === false;
    app.earth.syncFromWorld();
    markDirty();
    refreshAll();
  });
}

/* ── 세계 교체/복원 후 처리 ───────────────────────────── */
function afterWorldStateReplaced() {
  const w = app.world;
  normalizeWorldSettings(w);
  if (!app.engine) app.engine = new SimulationEngine(w);
  else app.engine.setWorld(w);
  app.earth.setWorld(w);
  app.earth.resetView();
  clearInvalidSelection();
  if (!app.state.selected && (w.cities || [])[0]) app.state.selected = { kind: 'city', id: w.cities[0].id };
  if (app.state.viewMode === 'human') {
    app.state.viewMode = 'god';
    app.humanView.exit();
    app.controls.enable(true);
    applyPanelVisibility(app);
  }
  app.earth.setSelected(app.state.selected);
  app.engine.resetAccumulator();
  applyQuality();
}

function applyLoadedWorld(world, meta = {}) {
  normalizeWorldSettings(world);
  app.world = world;
  app.lastSavedAt = meta.savedAt || world.meta.savedAt || Date.now();
  app.saveStorage = meta.storage === 'localStorage' ? 'localStorage' : 'IndexedDB';
  app.state.selected = null;
  app.state.createMode = null;
  app.state.historyType = 'all';
  setDefaultSelection();
  afterWorldStateReplaced();
  setDefaultSelection();
  refreshAll();
  refreshSaveInfo();
}

function startNewWorld() {
  const world = createWorld({ seed: Date.now() });
  app.world = world;
  app.lastSavedAt = null;
  app.state.selected = null;
  app.state.createMode = null;
  app.state.historyType = 'all';
  setDefaultSelection();
  afterWorldStateReplaced();
  setDefaultSelection();
  refreshAll();
  toast('새 세계가 창조되었습니다!', 'success');
  saveNow(false);
}

/* ── 이벤트 바인딩 ─────────────────────────────────────── */
function bindUI() {
  document.addEventListener('click', (e) => {
    const target = e.target.closest('[data-action]');
    if (!target) return;
    if (target.disabled) return;
    e.preventDefault();
    runAction(target.dataset.action, target.dataset, target, e);
  });

  document.addEventListener('input', (e) => {
    const el = e.target;
    const st = app.state;
    if (el.id === 'human-search') {
      st.humanSearch = el.value;
      renderHumanList(app);
      return;
    }
    if (el.dataset && el.dataset.input) {
      const mode = el.dataset.input;
      if (mode === 'sun-preview') {
        if (app.earth) app.earth.previewSunLon = Number(el.value);
      } else if (mode === 'trait-preview') {
        const show = document.getElementById('hi-trait-value-show');
        if (show) show.textContent = el.value;
      } else if (mode === 'temp-preview') {
        const show = document.getElementById('pw-temp-value');
        if (show) show.textContent = `${Number(el.value) >= 0 ? '+' : ''}${Number(el.value).toFixed(1)}℃`;
      } else if (mode === 'gravity-preview') {
        const show = document.getElementById('pw-gravity-value');
        if (show) show.textContent = `${Number(el.value).toFixed(1)} m/s²`;
      }
    }
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    const st = app.state;
    if (el.id === 'human-filter') {
      st.humanFilter = el.value;
      renderHumanList(app);
      return;
    }
    if (el.dataset && el.dataset.change) {
      runAction(el.dataset.change, { ...el.dataset, value: el.value, checked: el.checked }, el, e);
    }
  });

  /* 패널 터치 시 자동 재렌더 잠시 보류 (탭이 끊기지 않게) */
  ['left-panel', 'right-panel'].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.addEventListener('pointerdown', () => { lastPanelTouch = performance.now(); }, { passive: true });
  });

  /* 백그라운드 안전 처리 */
  document.addEventListener('visibilitychange', () => {
    if (!app.world) return;
    if (document.hidden) {
      app.world.clock.paused = true;
      app.engine.resetAccumulator();
      app.autoPausedByBackground = true;
      app.saveStatusText = '백그라운드 저장...';
      saveNow(false);
    } else {
      lastTime = performance.now();
      if (app.autoPausedByBackground) {
        app.autoPausedByBackground = false;
        updateTopBar(app);
        toast('백그라운드에서 돌아왔습니다. 시뮬레이션이 일시정지 상태입니다. 하단 배속 버튼으로 재개하세요.', 'warn', 4600);
      }
    }
  });
  window.addEventListener('pagehide', () => {
    if (!app.world) return;
    app.world.clock.paused = true;
    app.engine.resetAccumulator();
    saveNow(false);
  });
  document.addEventListener('pointerdown', () => {
    if (lastPanelTouch) { /* noop */ }
  }, { passive: true });

  /* 키보드 */
  window.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName ? e.target.tagName : '';
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) return;
    const st = app.state;
    if (st.viewMode === 'human') {
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code)) {
        app.humanView.setKey(e.code, true);
        e.preventDefault();
      } else if (e.code === 'Space') {
        if (!e.repeat) app.humanView.jump();
        e.preventDefault();
      } else if (e.code === 'KeyE') {
        if (!e.repeat) runAction('hv-interact');
      } else if (e.code === 'KeyV') {
        if (!e.repeat) runAction('hv-view');
      } else if (e.code === 'Escape') {
        hideHumanDialog();
      }
      return;
    }
    if (isModalOpen()) {
      if (e.code === 'Escape') closeModal();
      return;
    }
    if (e.code === 'Space') {
      const c = app.world.clock;
      c.paused = !c.paused;
      app.engine.resetAccumulator();
      updateTopBar(app);
      toast(c.paused ? '일시정지' : `재개 (${c.speed}x)`, 'info', 1200);
      e.preventDefault();
    } else if (e.code === 'Escape') {
      if (st.createMode) { st.createMode = null; refreshAll(); }
      else if (st.observe) { st.observe = false; st.leftCollapsed = false; st.rightCollapsed = false; applyPanelVisibility(app); }
    }
  });
  window.addEventListener('keyup', (e) => {
    if (app.humanView) app.humanView.setKey(e.code, false);
  });
  window.addEventListener('blur', () => {
    if (app.humanView) { app.humanView.keys.clear(); app.humanView.setJoystick(0, 0); }
  });
}

/* ── 시작 ─────────────────────────────────────────────── */
boot().catch((err) => {
  console.error(err);
  showFatal(err);
});
