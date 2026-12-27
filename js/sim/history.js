/*
 * 역사 기록 · 속보
 */
import { MAX_HISTORY } from '../config/constants.js';

export function addHistory(world, { type = 'event', text, x = 0, y = 0, importance = 'minor', icon = '' }) {
  const entry = {
    id: world.nextId++,
    year: world.year || 1,
    day: Math.floor((world.timeDays || 0) % 365) + 1,
    type,
    text: icon ? `${icon} ${text}` : text,
    x, y,
    importance
  };
  world.history.push(entry);
  if (world.history.length > MAX_HISTORY) {
    world.history.splice(0, world.history.length - MAX_HISTORY);
  }
  if (importance === 'major') {
    world.breaking = entry;
  }
  return entry;
}

export function queryHistory(world, filter = 'all') {
  if (!filter || filter === 'all') return world.history;
  return world.history.filter((e) => e.type === filter);
}

export function recentHistory(world, limit = 12) {
  const out = [];
  for (let i = world.history.length - 1; i >= 0 && out.length < limit; i--) out.push(world.history[i]);
  return out;
}

export function historyCounts(world) {
  const counts = { total: world.history.length, major: 0, byType: {} };
  for (const e of world.history) {
    if (e.importance === 'major') counts.major++;
    counts.byType[e.type] = (counts.byType[e.type] || 0) + 1;
  }
  return counts;
}

export function yearLabel(year) {
  return `${year}년차`;
}
