/*
 * 세계 상태 스키마 — 생성·직렬화·복제·스냅샷·검증
 * 모든 PHASE(1~7) 데이터가 world 객체 하나에 모입니다. (IndexedDB 저장용 JSON 직렬화 가능)
 */
import {
  APP_TITLE, VERSION, SCHEMA_VERSION, DATA_NOTICES, LIMITS, EPOCH_START
} from '../config/constants.js';
import { normalizeSeed } from './rng.js';
import {
  secondsToParts, formatGameDateHour, formatGameDateTime
} from './time.js';
import { ensureHistory, logEvent } from './history.js';
import { initCivilization, totalPopulation } from './civilization.js';
import { initHumans, humanSummary, findHuman } from './humans.js';
import { initScience, scienceProgress } from './science.js';
import { initReligion } from './religion.js';
import { initDiplomacy, activeWars, relationKey } from './diplomacy.js';

export const SAVE_SCHEMA = SCHEMA_VERSION;

export function createWorld(options = {}) {
  const seed = options.seed !== undefined ? options.seed : Date.now();
  const world = {
    meta: {
      app: APP_TITLE, version: VERSION, schema: SCHEMA_VERSION,
      seed: String(seed), rngState: normalizeSeed(seed),
      createdAt: Date.now(), savedAt: null,
      worldName: options.name || '제1세계',
      nextHumanId: 1, nextCountryId: 1, nextCityId: 1, nextFeatureId: 1, nextSnapshotId: 1,
      dataNotices: { real: DATA_NOTICES.real, sim: DATA_NOTICES.sim, human: DATA_NOTICES.human, note: DATA_NOTICES.note }
    },
    clock: {
      totalSeconds: 0,
      year: EPOCH_START.year, month: EPOCH_START.month, day: EPOCH_START.day,
      hour: EPOCH_START.hour, minute: EPOCH_START.minute, second: EPOCH_START.second,
      speed: 1, paused: false
    },
    settings: {
      quality: 'auto',            // auto | high | medium | low
      shadows: null,              // null = 화질 등급 자동, true/false = 사용자 강제
      postfx: null,
      earthRotation: true,
      showHumanMarkers: true,
      showSettlementLOD: true
    },
    earth: {
      gravity: 9.81,
      temperatureOffset: 0,
      season: 'auto',
      sunLon: -25,
      rotation: 0
    },
    weather: { global: 'clear', history: [] },
    countries: [],
    cities: [],
    humans: [],
    features: [],
    science: {},
    religion: {},
    diplomacy: { relations: {}, warsStarted: 0, treaties: 0 },
    history: [],
    historyMeta: { nextId: 1, counts: {} },
    interventions: [],
    snapshots: [],
    stats: {
      interventions: 0, births: 0, deaths: 0, notableDeaths: 0, wars: 0,
      countriesCreated: 0, citiesCreated: 0, featuresCreated: 0, humansCreated: 0
    },
    humanStats: { births: 0, deaths: 0, notableBirths: 0, marriages: 0, interactions: 0 },
    simAcc: {}
  };

  ensureHistory(world);
  initCivilization(world);
  initHumans(world);
  initScience(world);
  initReligion(world);
  initDiplomacy(world);
  world.stats.births = 0;
  world.stats.deaths = 0;

  const countryCount = world.countries.length;
  const cityCount = world.cities.length;
  logEvent(world, {
    type: 'creation',
    title: '세계 창조 — 신의 시대가 열리다',
    text: `2026년 1월 1일, 신의 손에 의해 세계가 창조되었다. ${countryCount}개 국가와 ${cityCount}개 도시, 그리고 ${world.humans.length}명의 주요 인물이 역사의 첫 장을 열었다. (초기 데이터: 실제 지명·좌표 참고 + 절차 생성 시뮬레이션)`,
    place: '지구', importance: 5
  });
  logEvent(world, {
    type: 'milestone',
    title: '문명의 시작',
    text: `세계 인구는 약 ${totalPopulation(world).toLocaleString()}명이며, 과학 수준은 ${world.science.avgLevel}(${world.science.era})이다. 신은 이제 이 세계를 관찰하고 개입할 수 있다.`,
    place: '전 세계', importance: 4
  });
  return world;
}

export function getWorldStats(world) {
  if (!world) return null;
  const hs = humanSummary(world);
  const sp = scienceProgress(world);
  const wars = activeWars(world);
  return {
    population: totalPopulation(world),
    countries: world.countries.length,
    cities: world.cities.length,
    humansTotal: hs.total,
    humansAlive: hs.alive,
    leaders: hs.leaders,
    faith: world.religion ? world.religion.faith : 0,
    era: world.science ? world.science.era : 'contemporary',
    eraLabel: sp.eraLabel,
    scienceAvg: world.science ? world.science.avgLevel : 0,
    interventions: world.stats ? world.stats.interventions : 0,
    activeWars: wars.length,
    features: world.features ? world.features.length : 0,
    historyCount: world.history ? world.history.length : 0,
    dateText: formatGameDateTime(secondsToParts(world.clock.totalSeconds))
  };
}

/* ── 직렬화 / 검증 ───────────────────────────────────────── */
export function serializeWorld(world) {
  world.meta.savedAt = Date.now();
  return JSON.stringify(world);
}

export function validateWorld(world) {
  const errors = [];
  if (!world || typeof world !== 'object') return { ok: false, errors: ['world 객체가 없습니다'] };
  const arrays = ['countries', 'cities', 'humans', 'features', 'history', 'interventions', 'snapshots'];
  for (const k of arrays) {
    if (!Array.isArray(world[k])) errors.push(`${k} 배열 누락`);
  }
  if (!world.meta || typeof world.meta.rngState !== 'number') errors.push('meta.rngState 누락');
  if (!world.clock || typeof world.clock.totalSeconds !== 'number') errors.push('clock.totalSeconds 누락');
  if (!world.earth || typeof world.earth.gravity !== 'number') errors.push('earth.gravity 누락');
  if (!world.science || !world.science.fields) errors.push('science.fields 누락');
  if (!world.religion || !Array.isArray(world.religion.orgs)) errors.push('religion.orgs 누락');
  if (!world.diplomacy || typeof world.diplomacy.relations !== 'object') errors.push('diplomacy.relations 누락');
  if (!world.humanStats) errors.push('humanStats 누락');
  if (!world.simAcc) world.simAcc = {};
  const ids = new Set();
  for (const c of world.cities || []) {
    if (ids.has(c.id)) errors.push(`중복 도시 id: ${c.id}`);
    ids.add(c.id);
  }
  return { ok: errors.length === 0, errors };
}

export function deserializeWorld(json) {
  let world;
  try {
    world = typeof json === 'string' ? JSON.parse(json) : json;
  } catch (e) {
    return { ok: false, error: 'JSON 파싱 실패: ' + e.message, world: null };
  }
  if (!world || typeof world !== 'object') return { ok: false, error: '저장 데이터가 비어 있습니다', world: null };
  /* 구버전 마이그레이션 훅 */
  world.meta = world.meta || {};
  if (!world.meta.schema) world.meta.schema = SCHEMA_VERSION;
  world.settings = Object.assign({
    quality: 'auto', shadows: null, postfx: null, earthRotation: true, showHumanMarkers: true, showSettlementLOD: true
  }, world.settings || {});
  world.simAcc = world.simAcc || {};
  const v = validateWorld(world);
  if (!v.ok) {
    /* 일부 누락은 복구 시도 */
    world.countries = world.countries || [];
    world.cities = world.cities || [];
    world.humans = world.humans || [];
    world.features = world.features || [];
    world.history = world.history || [];
    world.interventions = world.interventions || [];
    world.snapshots = world.snapshots || [];
    const v2 = validateWorld(world);
    if (!v2.ok) return { ok: false, error: '저장 데이터 손상: ' + v2.errors.join(', '), world: null };
  }
  return { ok: true, error: null, world };
}

/* ── 스냅샷 (되돌리기) ─────────────────────────────────────── */
export function cloneWorldCore(world) {
  const core = {};
  for (const key of Object.keys(world)) {
    if (key === 'snapshots') continue;
    core[key] = JSON.parse(JSON.stringify(world[key]));
  }
  return core;
}

export function snapshotWorld(world, label = '') {
  const total = world.clock.totalSeconds;
  const dateLabel = formatGameDateHour(secondsToParts(total));
  const core = cloneWorldCore(world);
  const json = JSON.stringify(core);
  const snap = {
    id: world.meta.nextSnapshotId++,
    label: label || `스냅샷 ${dateLabel}`,
    totalSeconds: total,
    dateLabel,
    savedAtReal: Date.now(),
    sizeBytes: json.length,
    json
  };
  world.snapshots.push(snap);
  if (world.snapshots.length > LIMITS.maxSnapshots) {
    world.snapshots.splice(0, world.snapshots.length - LIMITS.maxSnapshots);
  }
  return { id: snap.id, label: snap.label, dateLabel: snap.dateLabel, sizeBytes: snap.sizeBytes };
}

export function listSnapshots(world) {
  return (world.snapshots || []).map((s) => ({ id: s.id, label: s.label, dateLabel: s.dateLabel, sizeBytes: s.sizeBytes }));
}

export function restoreSnapshot(world, snapshotId, { keepSettings = true } = {}) {
  const snap = (world.snapshots || []).find((s) => s.id === snapshotId);
  if (!snap) return { ok: false, error: '스냅샷을 찾을 수 없습니다' };
  let core;
  try { core = JSON.parse(snap.json); } catch (e) { return { ok: false, error: '스냅샷 데이터 손상' }; }
  const savedSnapshots = world.snapshots;
  const savedSettings = world.settings;
  for (const key of Object.keys(world)) delete world[key];
  Object.assign(world, core);
  world.snapshots = savedSnapshots;
  if (keepSettings) world.settings = savedSettings;
  world.simAcc = world.simAcc || {};
  return { ok: true, label: snap.label, dateLabel: snap.dateLabel };
}

export function deleteSnapshot(world, snapshotId) {
  const before = world.snapshots.length;
  world.snapshots = world.snapshots.filter((s) => s.id !== snapshotId);
  return world.snapshots.length < before;
}

export function getRelativeTime(ts) {
  if (!ts) return '없음';
  const diff = Date.now() - ts;
  if (diff < 5000) return '방금 전';
  if (diff < 60000) return `${Math.floor(diff / 1000)}초 전`;
  if (diff < 3600000) return `${Math.floor(diff / 60000)}분 전`;
  if (diff < 86400000) return `${Math.floor(diff / 3600000)}시간 전`;
  const d = new Date(ts);
  return `${d.getMonth() + 1}월 ${d.getDate()}일 ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function estimateWorldSize(world) {
  try {
    return JSON.stringify(world).length;
  } catch (e) {
    return 0;
  }
}

export function formatBytes(bytes) {
  if (!bytes || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export { relationKey, findHuman };
