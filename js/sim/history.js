/*
 * PHASE 6 — 역사 기록 시스템
 * 모든 주요 사건(창조·도시·국가·인물·종교·과학·전쟁·외교·혁명·재난·신의 개입·이정표)을
 * 게임 날짜·장소·관련 인물/국가/도시와 함께 자동 기록하고 필터 조회합니다.
 */
import { HISTORY_TYPES, LIMITS } from '../config/constants.js';
import { secondsToParts } from './time.js';

export function ensureHistory(world) {
  if (!Array.isArray(world.history)) world.history = [];
  if (!world.historyMeta) world.historyMeta = { nextId: 1, counts: {} };
  if (!world.historyMeta.counts) world.historyMeta.counts = {};
  return world.history;
}

export function logEvent(world, event) {
  ensureHistory(world);
  const type = HISTORY_TYPES[event.type] ? event.type : 'milestone';
  const totalSeconds = world.clock ? world.clock.totalSeconds : 0;
  const p = secondsToParts(totalSeconds);
  const entry = {
    id: world.historyMeta.nextId++,
    totalSeconds,
    date: { year: p.year, month: p.month, day: p.day, hour: p.hour, minute: p.minute },
    type,
    title: event.title || '기록',
    text: event.text || '',
    place: event.place || '',
    cityId: event.cityId || null,
    countryId: event.countryId || null,
    humanId: event.humanId || null,
    humanIds: Array.isArray(event.humanIds) ? event.humanIds.slice(0, 8) : (event.humanId ? [event.humanId] : []),
    featureId: event.featureId || null,
    importance: event.importance || 1
  };
  world.history.push(entry);
  world.historyMeta.counts[type] = (world.historyMeta.counts[type] || 0) + 1;
  if (world.history.length > LIMITS.maxHistory) {
    world.history.splice(0, world.history.length - LIMITS.maxHistory);
  }
  return entry;
}

export function queryHistory(world, { type = 'all', search = '', limit = 250 } = {}) {
  if (!world || !Array.isArray(world.history)) return [];
  const q = (search || '').trim().toLowerCase();
  const out = [];
  for (let i = world.history.length - 1; i >= 0; i--) {
    const e = world.history[i];
    if (type !== 'all' && e.type !== type) continue;
    if (q) {
      const hay = `${e.title} ${e.text} ${e.place}`.toLowerCase();
      if (!hay.includes(q)) continue;
    }
    out.push(e);
    if (out.length >= limit) break;
  }
  return out;
}

export function historyCounts(world) {
  const counts = { all: world && world.history ? world.history.length : 0 };
  for (const k of Object.keys(HISTORY_TYPES)) counts[k] = 0;
  if (world && Array.isArray(world.history)) {
    for (const e of world.history) {
      if (counts[e.type] !== undefined) counts[e.type]++;
    }
  }
  return counts;
}

export function latestHistory(world, n = 5) {
  if (!world || !Array.isArray(world.history)) return [];
  return world.history.slice(-n).reverse();
}
