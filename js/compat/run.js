/*
 * v2 권능 100 · 사건 240 실행 러너 (v3.1.0)
 *  - 실행 전후로 ensureRealm / reconcileRealm 을 감싸 실제 v3 상태에 반영
 *  - 채팅(신의 말씀)·도감 모달·자동 발생이 모두 이 러너를 사용한다
 */
import { executePower100, POWERS100, POWERS100_CATEGORIES, getPower100, findPowers100 } from '../data/powers100.js';
import { LIFE_EVENTS, LIFE_EVENT_CATEGORIES, applyLifeEvent, findLifeEvent, searchLifeEvents, conditionOk, rollHumanLifeEvent, rollWorldLifeEvent, LIFE_EVENT_MAP } from '../data/lifeEvents240.js';
import { ensureRealm, reconcileRealm } from './realm.js';
import { rand, randPick } from './v2core.js';
import { updateStats } from '../sim/world.js';

export { POWERS100, POWERS100_CATEGORIES, getPower100, findPowers100, LIFE_EVENTS, LIFE_EVENT_CATEGORIES, findLifeEvent, searchLifeEvents, LIFE_EVENT_MAP };

/* UI 선택(생물/왕국) → v2 target */
export function targetFromSelection(world, sel) {
  if (!sel || !sel.type || !sel.id) return null;
  if (sel.type === 'creature') return { kind: 'human', id: sel.id };
  if (sel.type === 'kingdom') return { kind: 'country', id: sel.id };
  return null;
}

/* 권능 100 실행 */
export function runPower100(world, n, target = null, arg = null) {
  ensureRealm(world);
  let res;
  try {
    res = executePower100(world, n, target, arg);
  } catch (e) {
    res = { ok: false, message: `권능 실행 오류: ${e && e.message ? e.message : e}` };
  }
  try { reconcileRealm(world); } catch (e) { /* reconcile 실패는 결과를 막지 않는다 */ }
  try { updateStats(world); } catch (e) { /* 통계 실패 무시 */ }
  return res;
}

/* 사건 240 실행 */
export function runLifeEvent(world, eventId, sel = null) {
  const ev = LIFE_EVENT_MAP[Number(eventId)];
  if (!ev) return { ok: false, message: '알 수 없는 사건입니다' };
  ensureRealm(world);
  const target = {};
  if (sel && sel.type === 'creature' && sel.id) {
    const h = (world.humans || []).find((x) => x.id === sel.id && x.alive);
    if (h) {
      target.human = h;
      target.city = (world.cities || []).find((c) => c.id === h.cityId) || null;
      target.country = h.countryId ? (world.countries || []).find((c) => c.id === h.countryId) || null : null;
    }
  } else if (sel && sel.type === 'kingdom' && sel.id) {
    const k = (world.countries || []).find((c) => c.id === sel.id);
    if (k) {
      if (ev.scope === 'human') {
        const cand = (world.humans || []).filter((h) => h.alive && h.countryId === k.id);
        if (cand.length) target.human = cand[Math.floor(rand(world) * cand.length)];
      }
      target.country = k;
      target.city = (world.cities || []).find((c) => c.countryId === k.id) || null;
    }
  }
  let res;
  try {
    res = applyLifeEvent(world, ev, target);
  } catch (e) {
    res = { ok: false, message: `사건 실행 오류: ${e && e.message ? e.message : e}` };
  }
  try { reconcileRealm(world); } catch (e) { /* ignore */ }
  try { updateStats(world); } catch (e) { /* ignore */ }
  return res;
}

/* 자동 발생 (시뮬레이션 중) — 6 시뮬초마다 stepDivine 이 호출 */
export function autoLifeEventTick(world) {
  if (!world || !world.creatures || world.creatures.length === 0) return null;
  if (!world.laws || world.laws.autoDisasters === false) return null;
  ensureRealm(world);
  let res = null;
  try {
    const humans = (world.humans || []).filter((h) => h.alive && h.kind === 'human');
    const useHuman = humans.length > 0 && rand(world) < 0.72;
    if (useHuman) {
      const h = humans[Math.floor(rand(world) * humans.length)];
      res = rollHumanLifeEvent(world, h);
    } else {
      res = rollWorldLifeEvent(world);
    }
  } catch (e) { res = null; }
  try { reconcileRealm(world); } catch (e) { /* ignore */ }
  return res;
}
