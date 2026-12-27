/*
 * GOD: THE LAST AUTHORITY — v2.0.0 (PHASE 1~7 통합 · 대업그레이드)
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
import {
  parseCommand, executeCommand, COMMAND_EXAMPLES, EXAMPLES_GOD, EXAMPLES_HUMAN, suggestExamples
} from './sim/commandParser.js';
import { activeWars } from './sim/diplomacy.js';
import { SoundFX } from './engine/sound.js';
import { openGuide, closeGuide, renderGuideModal, isGuideOpen } from './ui/guideModal.js';
import { POWERS100, getPower100, executePower100 } from './data/powers100.js';
import { LIFE_EVENTS, applyLifeEvent } from './data/lifeEvents240.js';
import { renderHumanActionBar } from './ui/humanViewUI.js';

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
  sound: null,
  commandLog: [],
  lastHistoryId: 0,
  lastNews: null,
  newsTimer: null,
  state: {
    leftTab: 'summary',
    rightTab: 'powers',
    leftCollapsed: true,
    rightCollapsed: true,
    observe: false,
    guideOpen: false,
    guideTab: 'basics',
    commandLogOpen: false,
    pw100Search: '',
    pw100Cat: '',
    pw100Open: false,
    soundMuted: false,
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
  app.sound = new SoundFX();
  try { app.state.soundMuted = localStorage.getItem('gtla-sound-muted') === '1'; } catch (e) { app.state.soundMuted = false; }
  app.sound.setMuted(app.state.soundMuted);
  app.humanView = new HumanView({ renderer: app.renderer, preset: QUALITY_PRESETS[app.adaptive.level], onSound: (name) => { if (app.sound) app.sound.play(name); } });
  app.humanView.attach(app.renderer.domElement);

  setLoading(86, 'UI 연결 중...');
  await nextFrame();
  registerActions();
  bindUI();
  setDefaultSelection();
  refreshAll();
  applyQuality();
  app.lastHistoryId = (world.historyMeta && world.historyMeta.nextId ? world.historyMeta.nextId - 1 : (world.history || []).length);
  renderCommandChips();
  updateSoundButton();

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
  if (app.humanView) {
    const wasShadows = app.humanView.shadowsEnabled;
    app.humanView.shadowsEnabled = shadows;
    app.humanView.preset = preset;
    if (!app.humanView.active || wasShadows !== shadows) app.humanView.shadowsEnabled = shadows;
  }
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
    const adv = app.adaptive.update(frameMs, rawDt);
    if (adv.changed) applyQuality();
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
    scanBreakingNews();
    if (st.viewMode === 'god' && !isModalOpen() && !isGuideOpen(app)) {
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
  renderCommandChips();
  toast(res.message, 'success', 3200);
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
  renderCommandChips();
  toast(res.message, 'success');
}


/* ── ⚡ 신의 말씀 명령 시스템 (자연어 → 실제 효과 + 대화창 히스토리) ── */
function cmdOpts() {
  const st = app.state;
  return {
    viewMode: st.viewMode,
    humanId: st.viewMode === 'human' ? st.humanViewHumanId : null,
    selectedHumanId: st.selectedHumanId,
    selectedCityId: st.powerCityId,
    defaultCityId: st.powerCityId,
    npcCtx: st.viewMode === 'human' && app.humanView ? (app.humanView.getNearestNpcInfo() || {}) : {},
    gunTarget: null
  };
}

function pushCommandLog(role, text, ok = true, suggestions = null) {
  app.commandLog.push({ role, text: String(text || ''), ok: !!ok, suggestions: suggestions || null });
  if (app.commandLog.length > 40) app.commandLog.shift();
  renderCommandLog();
}

function renderCommandLog() {
  const log = $('command-log');
  if (!log) return;
  log.innerHTML = app.commandLog.map((m) => {
    if (m.role === 'user') return `<div class="cmd-bubble cmd-user">${esc(m.text)}</div>`;
    let extra = '';
    if (!m.ok && m.suggestions && m.suggestions.length) {
      extra = `<div class="cmd-suggest">${m.suggestions.map((sg) => `<button class="cmd-chip" data-action="cmd-chip" data-cmd="${esc(sg)}" data-source="main">${esc(sg)}</button>`).join('')}</div>`;
    }
    return `<div class="cmd-bubble cmd-god ${m.ok ? '' : 'fail'}">${esc(m.text)}${extra}</div>`;
  }).join('');
  log.scrollTop = log.scrollHeight;
}

function setCommandLogOpen(open) {
  app.state.commandLogOpen = !!open;
  const log = $('command-log');
  if (log) log.classList.toggle('hidden', !open);
  const btn = $('command-log-toggle');
  if (btn) btn.classList.toggle('active', !!open);
}

function toggleCommandBar() {
  if (app.state.commandLogOpen) { setCommandLogOpen(false); return; }
  setCommandLogOpen(true);
  renderCommandLog();
  const input = $('command-input');
  if (input) { try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); } }
}

function renderCommandChips() {
  const pool = app.state.viewMode === 'human' ? EXAMPLES_HUMAN : EXAMPLES_GOD;
  const main = $('command-chips');
  if (main) main.innerHTML = pool.slice(0, 6).map((c) => `<button class="cmd-chip" data-action="cmd-chip" data-cmd="${esc(c)}" data-source="main">${esc(c)}</button>`).join('');
  const rp = $('rp-command-chips');
  if (rp) rp.innerHTML = pool.slice(0, 4).map((c) => `<button class="cmd-chip" data-action="cmd-chip" data-cmd="${esc(c)}" data-source="rp">${esc(c)}</button>`).join('');
  const input = $('command-input');
  if (input) input.placeholder = app.state.viewMode === 'human'
    ? '신의 말씀 (인간 시점) — 예: 일해, 운동해, 총 쏴, 신의 시점으로'
    : '신의 말씀을 적어 주세요… (예: 서울에 운석 떨어뜨려)';
}

function submitCommandFrom(source) {
  const input = $(source === 'rp' ? 'rp-command-input' : 'command-input');
  if (!input) return;
  const text = input.value.trim();
  if (!text) {
    toast(source === 'rp' ? '신의 말씀을 적어 주세요. 예: "서울에 비 내려"' : '하고 싶은 말을 적어 주세요. 예: "서울에 운석 떨어뜨려"', 'warn', 1600);
    return;
  }
  input.value = '';
  runCommand(text);
}

function executeOne(parsed, rawText) {
  const st = app.state; const hv = app.humanView;
  if (st.viewMode === 'human' && hv && parsed && parsed.ok) {
    if (parsed.intent === 'human_action') return hv.performAction(parsed.actionId);
    if (parsed.intent === 'gun_fire') return hv.fireGun();
    if (parsed.intent === 'gun_equip') { const on = hv.toggleGun(); return { ok: true, message: on ? '🔫 총을 들었습니다! F / "총 쏴"로 발사하세요.' : '🔫 총을 내려놓았습니다.' }; }
    if (parsed.intent === 'jump') { hv.jump(); return { ok: true, message: '🦘 점프!' }; }
    if (parsed.intent === 'set_view') { const m = hv.setViewMode(parsed.mode); return { ok: true, message: `🎥 시점: ${m === 'first' ? '1인칭' : '3인칭'}` }; }
    if (parsed.intent === 'interact') { runAction('hv-interact'); return { ok: true, message: '🚪 상호작용!' }; }
    if (parsed.intent === 'exit_human_view') { exitHumanView(); return { ok: true, message: '✝ 신의 시점으로 복귀합니다.' }; }
    if (parsed.intent === 'enter_human_view') return { ok: false, message: '이미 인간 시점입니다. "신의 시점으로"라고 말해 빠져나오세요.' };
  }
  return executeCommand(app.world, rawText, cmdOpts());
}

function runCommand(rawText) {
  const text = String(rawText || '').trim();
  if (!text || !app.world) return;
  pushCommandLog('user', text);
  if (app.sound) app.sound.play('click');
  const parsed = parseCommand(text, app.world, cmdOpts());
  let res;
  if (parsed.intent === 'compound') {
    const results = parsed.parts.map((pt) => executeOne(pt, pt.raw));
    const okAny = results.some((r) => r && r.ok);
    const bad = results.find((r) => r && !r.ok);
    res = {
      ok: okAny, compound: true, results,
      message: results.map((r, i) => `${i + 1}) ${r && r.message ? r.message : ''}`).join(' '),
      suggestions: bad ? bad.suggestions : null
    };
  } else {
    res = executeOne(parsed, text);
  }
  applyCommandResult(res || { ok: false, message: '실행하지 못했습니다.' });
}

function applyCommandResult(res) {
  if (!res) return;
  const st = app.state;
  const msg = res.message || (res.ok ? '실행되었습니다.' : '실행하지 못했습니다.');
  pushCommandLog('god', msg, res.ok, res.suggestions);
  if (!res.ok) {
    if (app.sound) app.sound.play('click');
    if (res.message) toast(res.message.length > 140 ? res.message.slice(0, 140) + '…' : res.message, 'warn', 3000);
    return;
  }
  if (app.sound) app.sound.play(res.vfx && res.vfx.length ? 'miracle' : 'notify');
  if (st.viewMode === 'human' && res.message) toast(res.message, 'success', 2600);

  /* 3D 재난 VFX */
  if (res.vfx && res.vfx.length) {
    for (const v of res.vfx) {
      if (app.earth && v.lat !== undefined && v.lon !== undefined) app.earth.spawnEffect(v.type, v.lat, v.lon, { cityId: v.cityId, radius: v.radius });
      if (st.viewMode === 'human' && app.humanView) app.humanView.triggerDisaster(v.type);
    }
    markDirty();
  }
  if (res.needsConfirm === 'reset_world') {
    openModal({ title: '세계 초기화', text: '모든 역사와 문명이 사라지고 새 세계가 창조됩니다. 정말 초기화할까요?', confirmLabel: '초기화', danger: true, onConfirm: () => startNewWorld() });
    return;
  }
  if (res.resetWorld) { startNewWorld(); return; }
  if (res.restored) {
    app.earth.setWorld(app.world);
    app.earth.resetView();
    clearInvalidSelection();
    setDefaultSelection();
    refreshAll();
    markDirty();
    return;
  }
  if (res.speed !== undefined) { app.engine.resetAccumulator(); updateTopBar(app); }
  if (res.needsWorldSync) {
    if (st.viewMode === 'god' && app.earth) app.earth.syncFromWorld();
    markDirty();
  }
  if (res.fly && app.earth && st.viewMode === 'god') app.earth.flyTo(res.fly.lat, res.fly.lon, { distance: res.fly.distance || 1.85 });
  if (res.resetView && app.earth) app.earth.resetView();
  if (res.openHistory) { st.leftTab = 'history'; st.leftCollapsed = false; st.observe = false; refreshLeftInner(); applyPanelVisibility(app); }
  if (res.observerMode) { st.observe = true; st.leftCollapsed = true; st.rightCollapsed = true; applyPanelVisibility(app); }
  if (res.openGuide) openGuide(app);
  if (res.gunEquip && app.humanView) app.humanView.equipGun(true);
  if (res.select) selectEntity(res.select, { fly: false });
  if (res.enterHumanView) enterHumanView(res.enterHumanView);
  if (res.exitHumanView) exitHumanView();
  if (st.viewMode === 'god') refreshAll(); else updateHumanViewHud(app);
  updateTopBar(app);
  markDirty();
}

/* ── 📖 가이드 모달 · 추천 플레이 모드 원탭 시작 ─────────── */
function guideStartWar() {
  closeGuide(app);
  const w = app.world;
  Powers.powerSnapshot(w, '전쟁 전 안전 스냅샷');
  const res = Powers.powerWorldWar(w);
  w.clock.paused = false; w.clock.speed = 10;
  app.engine.resetAccumulator();
  app.earth.syncFromWorld();
  let fly = null;
  const wars = activeWars(w);
  if (wars.length) {
    const a = findCountry(w, wars[0].a); const b = findCountry(w, wars[0].b);
    if (a && b) {
      let dLon = b.center.lon - a.center.lon;
      while (dLon > 180) dLon -= 360; while (dLon < -180) dLon += 360;
      fly = { lat: (a.center.lat + b.center.lat) / 2, lon: a.center.lon + dLon / 2 };
    }
  }
  if (fly) app.earth.flyTo(fly.lat, fly.lon, { distance: 1.95 });
  app.state.leftCollapsed = true; app.state.rightCollapsed = true;
  applyPanelVisibility(app);
  refreshAll();
  markDirty();
  if (res.ok) toast('⚔ ' + res.message + ' — 지구를 확대해 착탄 섬광을 보고, ⚡ 신의 말씀으로 개입해 보세요!', 'success', 5200);
  else toast(res.message || '세계대전을 시작하지 못했습니다.', 'warn');
}

function guideStartCiv() {
  closeGuide(app);
  const w = app.world;
  w.clock.paused = false; w.clock.speed = 100;
  app.engine.resetAccumulator();
  const res = Powers.powerBlessAll(w);
  app.earth.syncFromWorld();
  app.state.leftTab = 'summary';
  app.state.leftCollapsed = false;
  app.state.rightCollapsed = true;
  app.state.observe = false;
  refreshLeftInner();
  applyPanelVisibility(app);
  refreshAll();
  markDirty();
  toast('🏛 100x 배속! 도시가 스카이라인으로 자랍니다 — ⚡ 신의 말씀에 "과학 올려", "한국 인구 2배로", "전 세계 축복"을 말해 보세요. ' + (res.message || ''), 'success', 5600);
}

function guideStartDisaster() {
  closeGuide(app);
  Powers.powerSnapshot(app.world, '재난 전 안전 스냅샷');
  app.earth.syncFromWorld();
  setCommandLogOpen(true);
  renderCommandLog();
  const input = $('command-input');
  if (input) { try { input.focus({ preventScroll: true }); } catch (e) { input.focus(); } }
  toast('☄ 대재난 심판 모드 — ⚡ 신의 말씀에 "서울에 운석", "도쿄에 지진", "화산 폭발"처럼 적어 보세요! (전 세계 축복·부활로 재건도 가능)', 'success', 5200);
  markDirty();
}

function guideStartLife() {
  closeGuide(app);
  const w = app.world;
  let h = app.state.selectedHumanId ? findHuman(w, app.state.selectedHumanId) : null;
  if (!h || !h.alive || !h.cityId) {
    const list = (w.humans || []).filter((x) => x.alive && x.cityId && x.age >= 18);
    list.sort((a, b) => (b.fame + (b.isLeader ? 50 : 0)) - (a.fame + (a.isLeader ? 50 : 0)));
    h = list[0] || (w.humans || []).find((x) => x.alive && x.cityId);
  }
  if (!h) { toast('인간 시점으로 들어갈 인물이 없습니다.', 'warn'); return; }
  selectEntity({ kind: 'human', id: h.id }, { fly: false });
  enterHumanView(h.id);
}

function guideStartPeace() {
  closeGuide(app);
  const w = app.world;
  const res = Powers.powerWorldPeace(w, { alliance: true, clearWeather: true });
  app.earth.syncFromWorld();
  app.state.leftCollapsed = true; app.state.rightCollapsed = true;
  applyPanelVisibility(app);
  refreshAll();
  markDirty();
  toast('🕊 ' + (res.message || '전 세계 평화!') + ' 이제 "전 세계 축복", "오로라", "황금빛 번영"으로 낙원을 만들어 보세요.', 'success', 5200);
}

function guideStartReconcile() {
  closeGuide(app);
  const w = app.world;
  const r = Powers.powerRivalScenario(w, { cityId: app.state.powerCityId });
  if (!r.ok) { toast(r.message || '원수 시나리오를 시작하지 못했습니다.', 'warn'); return; }
  app.earth.syncFromWorld();
  if (r.fly) app.earth.flyTo(r.fly.lat, r.fly.lon, { distance: 1.85 });
  if (r.select) selectEntity(r.select, { fly: false });
  refreshAll();
  markDirty();
  toast('⚔→🤝 ' + r.message + ' 축복·화해·운명적 만남·평화 협정으로 드라마를 완성해 보세요! (⚡ 신의 말씀에 "화해시켜"라고 말해도 됩니다)', 'success', 5600);
}

/* ── 🔊 효과음 토글 ─────────────────────────────────────── */
function updateSoundButton() {
  const btn = $('btn-sound');
  if (!btn) return;
  const muted = !!(app.sound && app.sound.isMuted());
  btn.textContent = muted ? '🔇' : '🔊';
  btn.classList.toggle('active', !muted);
  btn.title = muted ? '효과음 꺼짐 (눌러서 켜기)' : '효과음 켜짐 (눌러서 끄기)';
}
function toggleSound() {
  if (!app.sound) return;
  const muted = app.sound.toggleMuted();
  app.state.soundMuted = muted;
  try { localStorage.setItem('gtla-sound-muted', muted ? '1' : '0'); } catch (e) { /* ignore */ }
  if (!muted) app.sound.play('notify');
  updateSoundButton();
  toast(muted ? '🔇 효과음 꺼짐' : '🔊 효과음 켜짐', 'info', 1200);
}

/* ── 📰 속보 배너 (역사 기록 importance≥4 자동 감지) ──────── */
function showBreakingNews(entry) {
  const el = $('breaking-news');
  if (!el || !entry) return;
  app.lastNews = entry;
  el.textContent = '📰 속보 · ' + (entry.title || entry.text || '');
  el.classList.remove('hidden');
  if (app.newsTimer) clearTimeout(app.newsTimer);
  app.newsTimer = setTimeout(() => { el.classList.add('hidden'); }, 9000);
}

function scanBreakingNews() {
  const w = app.world;
  if (!w || !w.history || !w.historyMeta) return;
  const lastId = w.historyMeta.nextId - 1;
  if (lastId <= app.lastHistoryId) return;
  let best = null;
  for (let i = w.history.length - 1; i >= 0; i--) {
    const e = w.history[i];
    if (e.id <= app.lastHistoryId) break;
    if ((e.importance || 0) >= 4) { best = e; break; }
  }
  app.lastHistoryId = lastId;
  if (best) {
    showBreakingNews(best);
    if (app.sound && app.state.viewMode === 'god') app.sound.play('notify');
  }
}

function openBreakingNewsTarget() {
  const e = app.lastNews;
  const el = $('breaking-news');
  if (el) el.classList.add('hidden');
  if (!e) return;
  const w = app.world;
  const hid = (e.humanIds && e.humanIds[0]) || e.humanId;
  if (hid && findHuman(w, hid)) { selectEntity({ kind: 'human', id: hid }, { fly: true, openRight: 'human' }); return; }
  if (e.cityId && findCity(w, e.cityId)) { selectEntity({ kind: 'city', id: e.cityId }, { fly: true, openRight: 'selection' }); return; }
  if (e.countryId && findCountry(w, e.countryId)) { selectEntity({ kind: 'country', id: e.countryId }, { fly: true, openRight: 'country' }); return; }
  app.state.leftTab = 'history';
  app.state.leftCollapsed = false;
  refreshLeftInner();
  applyPanelVisibility(app);
}

/* ── 💯 신의 권능 100 · 인생 사건 ───────────────────────── */
function refreshPw100List() {
  const box = document.querySelector('.pw100-list');
  if (!box) return;
  const q = (app.state.pw100Search || '').trim();
  const cat = app.state.pw100Cat || '';
  const list = POWERS100.filter((p) => {
    if (cat && p.category !== cat) return false;
    if (!q) return true;
    return p.name.includes(q) || p.desc.includes(q) || p.keywords.some((k) => k.includes(q) || q.includes(k));
  });
  box.innerHTML = list.length
    ? list.map((p) => `<button class="pw100-item" data-action="act-power100" data-n="${p.n}" title="${esc(p.desc)}"><span class="pw100-n">${p.n}</span><span class="pw100-name">${esc(p.name)}</span><span class="pw100-cat dim">${esc(p.category)}</span></button>`).join('')
    : '<div class="hint-line">검색 결과가 없습니다.</div>';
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

  /* ── 배속 단축 · 신의 말씀 · 가이드 · 사운드 · 속보 · 100권능 ── */
  action('submit-command', (d) => submitCommandFrom(d.source === 'rp' ? 'rp' : 'main'));
  action('cmd-chip', (d) => {
    const cmd = d.cmd || '';
    if (!cmd) return;
    const targetId = d.source === 'rp' ? 'rp-command-input' : 'command-input';
    const input = $(targetId) || $('command-input');
    if (input) input.value = cmd;
    runCommand(cmd);
    if (input) input.value = '';
  });
  action('toggle-command-bar', () => toggleCommandBar());
  action('toggle-command-log', () => { if (app.state.commandLogOpen) setCommandLogOpen(false); else { setCommandLogOpen(true); renderCommandLog(); } });
  action('open-guide', () => { if (app.sound) app.sound.play('click'); openGuide(app); });
  action('close-guide', () => closeGuide(app));
  action('guide-tab', (d) => { app.state.guideTab = d.tab; renderGuideModal(app); });
  action('guide-start-war', () => guideStartWar());
  action('guide-start-civ', () => guideStartCiv());
  action('guide-start-disaster', () => guideStartDisaster());
  action('guide-start-life', () => guideStartLife());
  action('guide-start-peace', () => guideStartPeace());
  action('guide-start-reconcile', () => guideStartReconcile());
  action('toggle-sound', () => toggleSound());
  action('bn-open', () => openBreakingNewsTarget());
  action('hv-action', (d) => {
    if (app.state.viewMode !== 'human' || !app.humanView) return;
    const res = app.humanView.performAction(d.id);
    if (res && res.message) {
      toast(res.message, res.ok === false ? 'warn' : 'success', 2600);
      if (res.ok !== false) markDirty();
    }
    updateHumanViewHud(app);
  });
  action('hv-gun', () => {
    if (app.state.viewMode !== 'human' || !app.humanView) return;
    const hv = app.humanView;
    if (!hv.gunEquipped) {
      hv.equipGun(true);
      toast('🔫 총을 들었습니다! 다시 누르거나 F / "총 쏴"로 발사하세요.', 'info', 2200);
    } else {
      const res = hv.fireGun();
      if (res && res.message) toast(res.message, res.hitType === 'npc' ? 'warn' : 'success', 2600);
      if (res && res.ok) markDirty();
    }
    updateHumanViewHud(app);
  });
  action('act-power100', (d) => {
    const n = Number(d.n);
    const p = getPower100(n);
    if (!p) return;
    const st = app.state;
    const res = executePower100(app.world, n, st.viewMode === 'human' ? null : st.selected, null);
    if (!res) return;
    pushCommandLog('user', `권능 ${n}: ${p.name}`);
    applyCommandResult(res);
  });
  action('act-power100-random', () => {
    const p = POWERS100[Math.floor(Math.random() * POWERS100.length)];
    const res = executePower100(app.world, p.n, app.state.selected, null);
    if (!res) return;
    pushCommandLog('user', `🎲 권능 ${p.n}: ${p.name}`);
    applyCommandResult(res);
  });
  action('pw100-cat', (d) => {
    app.state.pw100Cat = d.cat || '';
    refreshRightInner();
  });
  action('pw100-toggle', (d, el) => {
    app.state.pw100Open = !!(el && el.open);
  });
  action('act-family', (d) => {
    const h = d.human || app.state.selectedHumanId;
    if (!h) { toast('먼저 인물을 선택하세요', 'warn'); return; }
    const res = executeCommand(app.world, '결혼해', { viewMode: 'god', selectedHumanId: h, allowHumanActions: true });
    pushCommandLog('user', '결혼·출산'); applyCommandResult(res);
  });
  action('act-make-rival', (d) => {
    const w = app.world;
    const hid = d.human || app.state.selectedHumanId;
    const h = hid ? findHuman(w, hid) : null;
    if (!h) { toast('먼저 인물을 선택하세요', 'warn'); return; }
    const other = (w.humans || []).find((x) => x.alive && x.id !== h.id && x.age >= 18 && x.cityId === h.cityId) || (w.humans || []).find((x) => x.alive && x.id !== h.id && x.age >= 18);
    if (!other) { toast('원수로 만들 다른 인물이 없습니다', 'warn'); return; }
    const res = Powers.powerChangeRelationship(w, h.id, other.id, 'rival');
    handleResult(res, { select: { kind: 'human', id: h.id }, fly: false });
  });
  action('act-reconcile', (d) => {
    const hid = d.human || app.state.selectedHumanId;
    const res = Powers.powerReconcile(app.world, hid, null);
    handleResult(res, { select: res.ok ? res.select : null, fly: false });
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
  app.lastHistoryId = (w.historyMeta && w.historyMeta.nextId ? w.historyMeta.nextId - 1 : (w.history || []).length);
  app.lastNews = null;
  const bn = $('breaking-news'); if (bn) bn.classList.add('hidden');
  renderCommandChips();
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
      if (mode === 'pw100-search') {
        st.pw100Search = el.value;
        refreshPw100List();
      } else if (mode === 'sun-preview') {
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
      runAction(el.dataset.change, { ...el.dataset, value: el.value, checked: el.checked, open: el.open }, el, e);
    }
  });

  /* 신의 말씀 입력창: Enter 제출 / Esc 닫기 */
  ['command-input', 'rp-command-input'].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        submitCommandFrom(id === 'rp-command-input' ? 'rp' : 'main');
      } else if (e.key === 'Escape') {
        el.blur();
        setCommandLogOpen(false);
      }
      e.stopPropagation();
    });
  });

  /* 가이드 모달 배경 클릭으로 닫기 */
  const guideBackdrop = document.getElementById('guide-backdrop');
  if (guideBackdrop) {
    guideBackdrop.addEventListener('pointerdown', (e) => { if (e.target === guideBackdrop) closeGuide(app); });
  }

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

  /* 키보드 (PC 단축키) */
  window.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName ? e.target.tagName : '';
    const st = app.state;
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) return;
    if (e.code === 'KeyH' || (e.key === '?')) {
      e.preventDefault();
      if (isGuideOpen(app)) closeGuide(app); else openGuide(app);
      return;
    }
    if (isGuideOpen(app)) {
      if (e.code === 'Escape') closeGuide(app);
      return;
    }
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
      } else if (e.code === 'KeyF') {
        if (!e.repeat) runAction('hv-gun');
      } else if (e.code === 'KeyG') {
        if (!e.repeat && app.humanView) { app.humanView.equipGun(!app.humanView.gunEquipped); updateHumanViewHud(app); }
      } else if (e.code === 'Enter') {
        const input = $('command-input');
        if (input) { e.preventDefault(); try { input.focus({ preventScroll: true }); } catch (err) { input.focus(); } }
      } else if (e.code === 'Escape') {
        if (st.commandLogOpen) setCommandLogOpen(false);
        else hideHumanDialog();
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
    } else if (e.code === 'Enter') {
      const input = $('command-input');
      if (input && e.target !== input) { e.preventDefault(); try { input.focus({ preventScroll: true }); } catch (err) { input.focus(); } }
    } else if (e.code === 'Digit1' || e.code === 'Numpad1') { runAction('set-speed', { speed: 0 }); }
    else if (e.code === 'Digit2' || e.code === 'Numpad2') { runAction('set-speed', { speed: 1 }); }
    else if (e.code === 'Digit3' || e.code === 'Numpad3') { runAction('set-speed', { speed: 10 }); }
    else if (e.code === 'Digit4' || e.code === 'Numpad4') { runAction('set-speed', { speed: 100 }); }
    else if (e.code === 'Escape') {
      if (st.commandLogOpen) setCommandLogOpen(false);
      else if (st.createMode) { st.createMode = null; refreshAll(); }
      else if (st.observe) { st.observe = false; applyPanelVisibility(app); }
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
