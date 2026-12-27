/*
 * 저장/불러오기 — 직렬화(JSON + base64 typed arrays) + IndexedDB 자동 저장
 * Node(테스트) 환경에서는 IndexedDB 없이 직렬화 함수만 동작합니다.
 */
import {
  APP_VERSION, SAVE_VERSION, DB_NAME, DB_STORE, SAVE_KEY, MAX_HISTORY
} from '../config/constants.js';
import { updateStats } from './world.js';
import { rebuildCreatureIndex } from './creatures.js';
import { rebuildKingdomIndexes } from './kingdoms.js';
import { autoLifeEventTick } from '../compat/run.js';

/* ── base64 typed array helpers ── */
function bytesToB64(bytes) {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function b64ToBytes(b64) {
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function encodeTyped(arr) {
  return bytesToB64(new Uint8Array(arr.buffer, arr.byteOffset, arr.byteLength));
}

function decodeTyped(b64, Ctor, length) {
  const bytes = b64ToBytes(b64);
  const copy = new Uint8Array(bytes.length);
  copy.set(bytes);
  return new Ctor(copy.buffer, 0, length);
}

function cleanEntity(entity) {
  return JSON.parse(JSON.stringify(entity, (key, value) => {
    if (key && key.startsWith('_')) return undefined;
    if (key === 'fan' || key === 'grid') return undefined;
    return value;
  }));
}

export function serializeWorld(world) {
  return {
    saveVersion: SAVE_VERSION,
    appVersion: APP_VERSION,
    savedAt: Date.now(),
    width: world.width,
    height: world.height,
    seed: world.seed,
    rngState: world.rngState,
    preset: world.preset,
    timeDays: world.timeDays,
    year: world.year,
    dayPhase: world.dayPhase,
    simSeconds: world.simSeconds,
    speed: world.speed,
    lastSpeed: world.lastSpeed,
    weather: { type: world.weather?.type || 'clear', remaining: world.weather?.remaining || 0 },
    laws: world.laws || null,
    noNight: !!world.noNight,
    boats: (world.boats || []).map(cleanEntity),
    graveyard: (world.graveyard || []).map(cleanEntity),
    v2state: world.v2state ? cleanEntity(world.v2state) : null,
    nextId: world.nextId,
    arrays: {
      tiles: encodeTyped(world.tiles),
      variant: encodeTyped(world.variant),
      scorch: encodeTyped(world.scorch),
      flames: encodeTyped(world.flames),
      moisture: encodeTyped(world.moisture),
      plague: encodeTyped(world.plague),
      growth: encodeTyped(world.growth),
      owner: encodeTyped(world.owner),
      occupied: encodeTyped(world.occupied)
    },
    kingdoms: world.kingdoms.map(cleanEntity),
    creatures: world.creatures.filter((c) => !c.dead).map(cleanEntity),
    buildings: world.buildings.filter((b) => !b.destroyed).map(cleanEntity),
    projectiles: world.projectiles.map(cleanEntity),
    effects: world.effects.map(cleanEntity),
    cracks: world.cracks.map(cleanEntity),
    history: world.history.slice(-MAX_HISTORY).map(cleanEntity),
    breaking: world.breaking ? cleanEntity(world.breaking) : null,
    timers: {
      family: world._familyTimer || 0,
      diplo: world._diploTimer || 0,
      hazard: world._hazardTimer || 0,
      weather: world._weatherTick || 0,
      acid: world._acidTick || 0,
      stats: world._statsTick || 0
    },
    player: { active: false, creatureId: 0, moveX: 0, moveY: 0, attackCooldown: 0, weapon: 'gun' }
  };
}

export function validateWorldData(data) {
  if (!data || typeof data !== 'object') return { ok: false, error: '데이터가 객체가 아닙니다' };
  if (typeof data.width !== 'number' || typeof data.height !== 'number' || data.width < 8 || data.height < 8) {
    return { ok: false, error: '맵 크기가 올바르지 않습니다' };
  }
  if ((data.saveVersion || 0) > SAVE_VERSION) return { ok: false, error: '더 새로운 버전의 세이브입니다' };
  const n = data.width * data.height;
  if (n > 2000 * 2000) return { ok: false, error: '맵이 너무 큽니다' };
  const a = data.arrays;
  if (!a || typeof a !== 'object') return { ok: false, error: '지형 배열이 없습니다' };
  const expected = {
    tiles: [Uint8Array, n], variant: [Uint8Array, n], scorch: [Uint8Array, n],
    flames: [Float32Array, n], moisture: [Uint8Array, n], plague: [Uint8Array, n],
    growth: [Uint8Array, n], owner: [Int16Array, n], occupied: [Int32Array, n]
  };
  for (const key of Object.keys(expected)) {
    const [Ctor, len] = expected[key];
    if (typeof a[key] !== 'string' || a[key].length === 0) return { ok: false, error: `배열 누락: ${key}` };
    try {
      const bytes = b64ToBytes(a[key]);
      const need = len * Ctor.BYTES_PER_ELEMENT;
      if (bytes.length !== need) return { ok: false, error: `배열 크기 불일치: ${key} (${bytes.length} ≠ ${need})` };
    } catch (e) {
      return { ok: false, error: `배열 디코딩 실패: ${key}` };
    }
  }
  if (!Array.isArray(data.kingdoms) || !Array.isArray(data.creatures) || !Array.isArray(data.buildings)) {
    return { ok: false, error: '왕국/생물/건물 목록이 올바르지 않습니다' };
  }
  if (!Array.isArray(data.history)) return { ok: false, error: '역사 기록이 올바르지 않습니다' };
  return { ok: true };
}

export function deserializeWorld(data) {
  const v = validateWorldData(data);
  if (!v.ok) throw new Error('세이브 검증 실패: ' + v.error);
  const width = data.width, height = data.height;
  const n = width * height;
  const arrays = data.arrays;
  const world = {
    saveVersion: SAVE_VERSION,
    version: APP_VERSION,
    width, height,
    seed: data.seed,
    rngState: data.rngState || 1,
    preset: data.preset || 'archipelago',
    timeDays: data.timeDays || 0,
    year: data.year || 1,
    dayPhase: data.dayPhase || 0,
    simSeconds: data.simSeconds || 0,
    speed: data.speed > 0 ? data.speed : 1,
    lastSpeed: data.lastSpeed > 0 ? data.lastSpeed : 1,
    weather: data.weather || { type: 'clear', remaining: 0 },
    laws: data.laws ? { ...data.laws } : undefined,
    noNight: !!data.noNight,
    boats: data.boats || [],
    graveyard: (data.graveyard || []).map((g) => ({ ...g })),
    v2state: data.v2state ? JSON.parse(JSON.stringify(data.v2state)) : null,
    nextId: data.nextId || 1,
    tiles: decodeTyped(arrays.tiles, Uint8Array, n),
    variant: decodeTyped(arrays.variant, Uint8Array, n),
    scorch: decodeTyped(arrays.scorch, Uint8Array, n),
    flames: decodeTyped(arrays.flames, Float32Array, n),
    moisture: decodeTyped(arrays.moisture, Uint8Array, n),
    plague: decodeTyped(arrays.plague, Uint8Array, n),
    growth: decodeTyped(arrays.growth, Uint8Array, n),
    owner: decodeTyped(arrays.owner, Int16Array, n),
    occupied: decodeTyped(arrays.occupied, Int32Array, n),
    kingdoms: (data.kingdoms || []).map((k) => ({ ...k, _frontier: [] })),
    creatures: (data.creatures || []).map((c) => ({ ...c, dead: false, isPlayer: false, liftTimer: 0 })),
    buildings: (data.buildings || []).map((b) => ({ ...b, destroyed: false })),
    projectiles: data.projectiles || [],
    effects: data.effects || [],
    cracks: data.cracks || [],
    history: data.history || [],
    breaking: data.breaking || null,
    sfxQueue: [],
    shake: 0,
    player: { active: false, creatureId: 0, moveX: 0, moveY: 0, attackCooldown: 0, weapon: 'gun' },
    dirtyTiles: new Set(),
    dirtyTerritory: new Set(),
    terrainEpoch: 0,
    stats: { year: data.year || 1, pop: 0, humans: 0, zombies: 0, dragons: 0, sheep: 0, wolves: 0, murderers: 0, heroes: 0, kingdoms: 0, buildings: 0, fires: 0, plagueTiles: 0, warCount: 0 },
    _byId: new Map(), _buildingById: new Map(), _kingdomById: new Map(), _grid: null
  };
  const t = data.timers || {};
  world._familyTimer = t.family || 0;
  world._diploTimer = t.diplo || 0;
  world._hazardTimer = t.hazard || 0;
  world._weatherTick = t.weather || 0;
  world._acidTick = t.acid || 0;
  world._statsTick = t.stats || 0;
  world._lifeEventTick = autoLifeEventTick;
  rebuildCreatureIndex(world);
  rebuildKingdomIndexes(world);
  updateStats(world);
  world.terrainEpoch = 1;
  return world;
}

export function estimateWorldSize(world) {
  const n = world.width * world.height;
  const base = n * (1 + 1 + 1 + 4 + 1 + 1 + 1 + 2 + 4); // 타일 배열 합계
  const entities = (world.creatures.length + world.buildings.length + world.kingdoms.length) * 420;
  const history = world.history.length * 110;
  return base + entities + history + 4000;
}

export function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes}B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)}KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)}MB`;
}

/* ─────────────────────────────────────────────
   IndexedDB (브라우저)
   ───────────────────────────────────────────── */
export function hasIndexedDB() {
  return typeof indexedDB !== 'undefined' && indexedDB !== null;
}

function openDB() {
  return new Promise((resolve, reject) => {
    try {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(DB_STORE)) db.createObjectStore(DB_STORE);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('IndexedDB 열기 실패'));
    } catch (e) { reject(e); }
  });
}

export async function saveWorldToDB(world, key = SAVE_KEY) {
  if (!hasIndexedDB()) return { ok: false, reason: 'no-indexeddb' };
  let db;
  try {
    db = await openDB();
    const data = serializeWorld(world);
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).put(data, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('저장 실패'));
      tx.onabort = () => reject(tx.error || new Error('저장 중단'));
    });
    db.close();
    return { ok: true, bytes: estimateWorldSize(world), savedAt: data.savedAt };
  } catch (e) {
    try { if (db) db.close(); } catch (_) { /* 닫기 실패 무시 */ }
    return { ok: false, reason: 'error', error: e && e.message ? e.message : String(e) };
  }
}

export async function loadWorldFromDB(key = SAVE_KEY) {
  if (!hasIndexedDB()) return { ok: false, reason: 'no-indexeddb' };
  let db;
  try {
    db = await openDB();
    const data = await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readonly');
      const req = tx.objectStore(DB_STORE).get(key);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error || new Error('불러오기 실패'));
    });
    db.close();
    if (!data) return { ok: false, reason: 'missing' };
    const v = validateWorldData(data);
    if (!v.ok) return { ok: false, reason: 'invalid', error: v.error };
    const world = deserializeWorld(data);
    return { ok: true, world, savedAt: data.savedAt || 0 };
  } catch (e) {
    try { if (db) db.close(); } catch (_) { /* 닫기 실패 무시 */ }
    return { ok: false, reason: 'error', error: e && e.message ? e.message : String(e) };
  }
}

export async function deleteWorldFromDB(key = SAVE_KEY) {
  if (!hasIndexedDB()) return { ok: false, reason: 'no-indexeddb' };
  try {
    const db = await openDB();
    await new Promise((resolve, reject) => {
      const tx = db.transaction(DB_STORE, 'readwrite');
      tx.objectStore(DB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
    return { ok: true };
  } catch (e) {
    return { ok: false, reason: 'error', error: e && e.message ? e.message : String(e) };
  }
}
