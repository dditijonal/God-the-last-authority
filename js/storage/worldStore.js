/*
 * IndexedDB 저장소 (PHASE 7)
 *  - 세계 상태 전체(지구·인간·국가·도시·관계·경제·종교·과학·외교·역사·시간·설정·신의 개입·스냅샷)를
 *    JSON 직렬화해 IndexedDB object store('worlds')에 슬롯 단위로 저장합니다.
 *  - 자동 저장 / 수동 저장 / 불러오기 / 새 세계 / 삭제 / 용량·최근 저장 시각 표시 지원.
 *  - IndexedDB를 쓸 수 없는 환경(일부 프라이빗 모드)에서는 localStorage 임시 저장으로 폴백합니다.
 */
import { DB_NAME, DB_STORE, SAVE_KEY, VERSION } from '../config/constants.js';
import {
  serializeWorld, deserializeWorld, validateWorld, estimateWorldSize, formatBytes
} from '../sim/worldState.js';

function idbAvailable() {
  return typeof indexedDB !== 'undefined';
}

function openDB() {
  return new Promise((resolve, reject) => {
    if (!idbAvailable()) { reject(new Error('IndexedDB를 사용할 수 없습니다')); return; }
    let req;
    try { req = indexedDB.open(DB_NAME, 1); } catch (e) { reject(e); return; }
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(DB_STORE)) {
        db.createObjectStore(DB_STORE, { keyPath: 'slot' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('IndexedDB 열기 실패'));
    req.onblocked = () => reject(new Error('IndexedDB가 다른 탭에서 사용 중입니다'));
  });
}

function txRequest(db, mode, fn) {
  return new Promise((resolve, reject) => {
    let tx;
    try { tx = db.transaction(DB_STORE, mode); } catch (e) { db.close(); reject(e); return; }
    const store = tx.objectStore(DB_STORE);
    let result;
    try { result = fn(store); } catch (e) { db.close(); reject(e); return; }
    tx.oncomplete = () => { db.close(); resolve(result && result.__request ? result.__request.result : result); };
    tx.onerror = () => { db.close(); reject(tx.error || new Error('IndexedDB 트랜잭션 오류')); };
    tx.onabort = () => { db.close(); reject(tx.error || new Error('IndexedDB 트랜잭션 중단')); };
  });
}

function localKey(slot) { return `gtla-fallback:${slot}`; }

export function makeSaveRecord(world, slot = SAVE_KEY) {
  const json = serializeWorld(world);
  return {
    slot,
    savedAt: world.meta.savedAt || Date.now(),
    appVersion: VERSION,
    schema: world.meta.schema,
    sizeBytes: json.length,
    summary: {
      worldName: world.meta.worldName || '세계',
      dateText: `${world.clock.year}.${String(world.clock.month).padStart(2, '0')}.${String(world.clock.day).padStart(2, '0')} ${String(world.clock.hour).padStart(2, '0')}:${String(world.clock.minute).padStart(2, '0')}`,
      countries: world.countries.length,
      cities: world.cities.length,
      humans: world.humans.length,
      history: world.history.length,
      interventions: world.stats.interventions,
      seed: world.meta.seed
    },
    json
  };
}

/* 저장 (자동/수동 공용) */
export async function saveWorld(world, slot = SAVE_KEY) {
  const record = makeSaveRecord(world, slot);
  world.meta.savedAt = record.savedAt;
  if (!idbAvailable()) {
    try {
      localStorage.setItem(localKey(slot), JSON.stringify(record));
      return { ok: true, storage: 'localStorage', savedAt: record.savedAt, sizeBytes: record.sizeBytes, summary: record.summary };
    } catch (e) {
      return { ok: false, storage: 'none', error: e.message || '저장 실패' };
    }
  }
  try {
    const db = await openDB();
    await txRequest(db, 'readwrite', (store) => {
      const req = store.put(record);
      return { __request: req };
    });
    return { ok: true, storage: 'indexedDB', savedAt: record.savedAt, sizeBytes: record.sizeBytes, summary: record.summary };
  } catch (e) {
    /* IndexedDB 실패 → localStorage 폴백 */
    try {
      localStorage.setItem(localKey(slot), JSON.stringify(record));
      return { ok: true, storage: 'localStorage', savedAt: record.savedAt, sizeBytes: record.sizeBytes, warning: e.message, summary: record.summary };
    } catch (e2) {
      return { ok: false, storage: 'none', error: e2.message || e.message || '저장 실패' };
    }
  }
}

/* 불러오기 */
export async function loadWorld(slot = SAVE_KEY) {
  let record = null;
  let storage = 'indexedDB';
  if (idbAvailable()) {
    try {
      const db = await openDB();
      record = await txRequest(db, 'readonly', (store) => {
        const req = store.get(slot);
        return { __request: req };
      });
    } catch (e) { record = null; }
  }
  if (!record) {
    try {
      const raw = localStorage.getItem(localKey(slot));
      if (raw) { record = JSON.parse(raw); storage = 'localStorage'; }
    } catch (e) { record = null; }
  }
  if (!record || !record.json) return { ok: false, error: '저장된 세계가 없습니다', world: null };
  const res = deserializeWorld(record.json);
  if (!res.ok) return { ok: false, error: res.error, world: null };
  res.world.meta.savedAt = record.savedAt || Date.now();
  return { ok: true, world: res.world, savedAt: record.savedAt, sizeBytes: record.sizeBytes, summary: record.summary, storage };
}

export async function deleteWorld(slot = SAVE_KEY) {
  let deleted = false;
  if (idbAvailable()) {
    try {
      const db = await openDB();
      await txRequest(db, 'readwrite', (store) => {
        const req = store.delete(slot);
        return { __request: req };
      });
      deleted = true;
    } catch (e) { deleted = false; }
  }
  try {
    if (localStorage.getItem(localKey(slot)) !== null) {
      localStorage.removeItem(localKey(slot));
      deleted = true;
    }
  } catch (e) { /* ignore */ }
  return { ok: deleted };
}

export async function listWorlds() {
  const out = [];
  if (idbAvailable()) {
    try {
      const db = await openDB();
      const records = await txRequest(db, 'readonly', (store) => {
        const req = store.getAll();
        return { __request: req };
      });
      for (const r of records || []) {
        out.push({ slot: r.slot, savedAt: r.savedAt, sizeBytes: r.sizeBytes, summary: r.summary, appVersion: r.appVersion, source: 'indexedDB' });
      }
    } catch (e) { /* ignore */ }
  }
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k && k.startsWith('gtla-fallback:')) {
        const slot = k.slice('gtla-fallback:'.length);
        if (out.some((o) => o.slot === slot)) continue;
        const r = JSON.parse(localStorage.getItem(k));
        out.push({ slot, savedAt: r.savedAt, sizeBytes: r.sizeBytes, summary: r.summary, appVersion: r.appVersion, source: 'localStorage' });
      }
    }
  } catch (e) { /* ignore */ }
  return out.sort((a, b) => (b.savedAt || 0) - (a.savedAt || 0));
}

/* 저장 용량 정보 (브라우저 quota + 현재 세계 크기) */
export async function getStorageInfo(world = null) {
  let usage = null, quota = null, supported = idbAvailable();
  if (typeof navigator !== 'undefined' && navigator.storage && navigator.storage.estimate) {
    try {
      const est = await navigator.storage.estimate();
      usage = est.usage;
      quota = est.quota;
    } catch (e) { /* ignore */ }
  }
  let worlds = [];
  try { worlds = await listWorlds(); } catch (e) { worlds = []; }
  const saveSize = worlds.length ? worlds[0].sizeBytes : 0;
  const currentSize = world ? estimateWorldSize(world) : 0;
  return {
    supported,
    usage, quota,
    usageText: usage !== null ? formatBytes(usage) : '알 수 없음',
    quotaText: quota !== null ? formatBytes(quota) : '알 수 없음',
    saveSize, saveSizeText: formatBytes(saveSize),
    currentSize, currentSizeText: formatBytes(currentSize),
    lastSavedAt: worlds.length ? worlds[0].savedAt : null,
    lastSummary: worlds.length ? worlds[0].summary : null
  };
}

export { validateWorld, formatBytes };
