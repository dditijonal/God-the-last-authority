/*
 * ⚡ 절대 권능 & 세계 법칙 — v3.1.0
 *  - 세계 법칙 스위치(world.laws): 전쟁 금지·모두 불멸·무한 식량·무한 자원·자연 재난 자동·괴수 온순화·초고속 성장
 *  - 절대 권능: 거대화(titan)·소인화(tiny)·복제(clone)·즉시 건국(foundCity)·전체 정화(purifyAll)·
 *    괴물 소멸(smiteMonsters)·황금 시대(goldenAge)·종족 이적(convertFaction)·스냅샷/되돌리기(snapshot/rewind)
 *  - 자연 재난 자동 발생 · 인간/세계 사건 240 자동 발생 (자동재난 법칙이 켜져 있을 때)
 *  - 손가락 집어 던지기(grab) 상태 헬퍼
 */
import { TILE, LAWS, DEFAULT_LAWS, SPECIES, WAR_THRESHOLD, ERA_NAMES } from '../config/constants.js';
import { rand, randInt, chance, clamp, nextRandom } from './rng.js';
import { addHistory } from './history.js';
import { emitSfx, addEffect, setShake } from './events.js';
import {
  findCreature, killCreature, damageCreature, blessArea, addLifeEvent,
  spawnMonsterGroup, creaturesInRadius, giveBirth, findCreature as fc
} from './creatures.js';
import {
  kingdomById, worldPeace, convertFaction as convertFactionTo, goldenAgeAll as goldenAgeAllK,
  foundCityInstant, getKingdomPopulation, makePeace, isAtWar, getKingdomSummary
} from './kingdoms.js';
import {
  strikeLightning, launchMeteor, spawnTornado, earthquake, plagueArea, spawnTsunami, eruptVolcano,
  spawnBlackhole, dropTsar, meteorShower, goldRain, rainArea, setWeather
} from './disasters.js';
import { serializeWorld, deserializeWorld, validateWorldData } from './storage.js';
import { tileAt, inBounds } from './terrain.js';

/* ─────────────────────────────────────────────
   세계 법칙
   ───────────────────────────────────────────── */
export function ensureLaws(world) {
  if (!world.laws) world.laws = { ...DEFAULT_LAWS };
  for (const k of Object.keys(DEFAULT_LAWS)) if (world.laws[k] === undefined) world.laws[k] = DEFAULT_LAWS[k];
  return world.laws;
}

export function getLawDef(id) { return LAWS.find((l) => l.id === id) || null; }

export function toggleLaw(world, id, forceValue) {
  ensureLaws(world);
  const def = getLawDef(id);
  if (!def) return { ok: false, message: '알 수 없는 법칙이에요.' };
  const val = forceValue === undefined ? !world.laws[id] : !!forceValue;
  world.laws[id] = val;
  let extra = '';
  if (id === 'peaceWorld' && val) {
    let ended = 0;
    for (const a of world.kingdoms) for (const b of world.kingdoms) {
      if (a.id < b.id && isAtWar(a, b)) { makePeace(world, a.id, b.id, { force: true }); ended++; }
    }
    if (ended) extra = ` (진행 중이던 전쟁 ${ended}건 종료)`;
  } else if (id === 'infiniteResources' && val) {
    for (const k of world.kingdoms) { k.wood = 999; k.gold = 999; k.food = 999; }
    extra = ' (모든 왕국 자원 MAX)';
  } else if (id === 'noHunger' && val) {
    for (const k of world.kingdoms) k.food = 999;
    extra = ' (모든 왕국 식량 MAX)';
  } else if (id === 'allImmortal' && val) {
    let n = 0;
    for (const c of world.creatures) if (!c.dead && c.kind === 'human') { c.blessed = true; n++; }
    extra = ` (${n}명 축복)`;
  }
  addHistory(world, { type: 'event', text: `${def.emoji} 세계 법칙 ${val ? 'ON' : 'OFF'}: ${def.name}${extra}`, x: world.width / 2, y: world.height / 2, importance: 'minor' });
  addEffect(world, { type: 'ring', x: world.width / 2, y: world.height / 2, radius: 8, dur: 0.8, color: val ? '#ffd75e' : '#8899aa' });
  emitSfx(world, val ? 'chime' : 'click');
  return { ok: true, law: id, value: val, def, message: `${def.emoji} ${def.name} ${val ? 'ON' : 'OFF'}${extra}` };
}

/* ─────────────────────────────────────────────
   거대화 · 소인화 · 복제
   ───────────────────────────────────────────── */
const SCALE_PROFILE = {
  titan: { scale: 2.2, hpMul: 3.6, label: '거대화' },
  tiny:  { scale: 0.6, hpMul: 0.5, label: '소인화' }
};

export function applyScale(world, c, mode) {
  if (!c || c.dead) return { ok: false, message: '대상이 없어요.' };
  const p = SCALE_PROFILE[mode];
  if (!p) return { ok: false, message: '알 수 없는 크기 권능이에요.' };
  if (c.baseHp === undefined) c.baseHp = c.maxHp;
  const ratio = c.hp / Math.max(1, c.maxHp);
  c.scale = p.scale;
  c.maxHp = Math.max(6, Math.round(c.baseHp * p.hpMul));
  c.hp = Math.max(1, Math.round(c.maxHp * Math.max(ratio, mode === 'titan' ? 1 : ratio)));
  if (mode === 'titan') { c.hp = c.maxHp; c.blessed = true; }
  addLifeEvent(world, c, mode === 'titan' ? '🗿 신의 손으로 거대화되었다!' : '🐜 신의 손으로 소인화되었다!');
  addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 2.2, dur: 0.6, color: mode === 'titan' ? '#ffd75e' : '#8fd3ff' });
  emitSfx(world, mode === 'titan' ? 'quake' : 'pop');
  addHistory(world, { type: 'event', text: `${mode === 'titan' ? '🗿' : '🐜'} '${c.name}'이(가) ${p.label}되었다 (×${p.scale})`, x: c.x, y: c.y, importance: mode === 'titan' ? 'minor' : 'minor' });
  return { ok: true, creature: c, message: `${mode === 'titan' ? '🗿' : '🐜'} '${c.name}' ${p.label}! (×${p.scale}, 체력 ${Math.round(c.maxHp)})` };
}

export function cloneCreature(world, c, count = 3) {
  if (!c || c.dead) return { ok: false, message: '복제할 생물이 없어요.' };
  const made = [];
  const n = Math.min(count, Math.max(0, 900 - world.creatures.length));
  for (let i = 0; i < n; i++) {
    let cl = null;
    if (c.kind === 'human') {
      cl = spawnCloneHuman(world, c);
    } else {
      const r = spawnMonsterGroup(world, c.kind === 'murderer' ? 'zombie' : c.kind, c.x + rand(world, -1.2, 1.2), c.y + rand(world, -1.2, 1.2), 1, { name: c.name });
      cl = r[0] || null;
    }
    if (cl) {
      cl.scale = c.scale || 1;
      cl.level = c.level || 1;
      if (c.scale && c.scale !== 1) {
        cl.baseHp = cl.maxHp;
        cl.maxHp = Math.round(cl.maxHp * (c.scale > 1 ? 3.6 : 0.5));
        cl.hp = cl.maxHp;
      }
      addEffect(world, { type: 'ring', x: cl.x, y: cl.y, radius: 1.0, dur: 0.4, color: '#b48cff' });
      made.push(cl);
    }
  }
  if (!made.length) return { ok: false, message: '복제할 공간이 없어요 (개체 수 상한).' };
  addHistory(world, { type: 'event', text: `🧬 '${c.name}'이(가) ${made.length}마리로 복제되었다!`, x: c.x, y: c.y, importance: 'minor' });
  emitSfx(world, 'chime');
  return { ok: true, clones: made, message: `🧬 '${c.name}' ${made.length}마리 복제!` };
}

function spawnCloneHuman(world, c) {
  // creatures.js 의 createHuman 을 쓰기 위해 동적 import 대신 직접 필드 복사 생성
  return createHumanClone(world, c);
}

import { createHuman, assignBestJob } from './creatures.js';
function createHumanClone(world, src) {
  const k = src.kingdomId ? kingdomById(world, src.kingdomId) : null;
  const cl = createHuman(world, src.x + rand(world, -0.8, 0.8), src.y + rand(world, -0.8, 0.8), {
    species: src.species || 'human', age: src.age, gender: src.gender,
    role: src.role === 'king' ? 'citizen' : src.role, job: src.role === 'king' ? 'citizen' : src.job,
    kingdomId: src.kingdomId || 0, traits: (src.traits || []).slice(), scatter: 0.6
  });
  if (src.attrs) cl.attrs = { ...src.attrs };
  if (cl.role === 'citizen') cl.job = 'citizen';
  if (k) assignBestJob(world, cl, k);
  if (src.blessed) cl.blessed = true;
  cl.maxHp = src.maxHp; cl.hp = src.hp;
  addLifeEvent(world, cl, `🧬 '${src.name}'의 복제 인간으로 태어났다`);
  return cl;
}

/* ─────────────────────────────────────────────
   전체 정화 · 괴물 소멸 · 황금 시대 · 종족 이적
   ───────────────────────────────────────────── */
export function purifyAll(world) {
  let flames = 0, plague = 0, healed = 0, cured = 0, uncursed = 0;
  for (let i = 0; i < world.flames.length; i++) {
    if (world.flames[i] > 0) { world.flames[i] = 0; flames++; }
    if (world.plague[i] > 0) { world.plague[i] = 0; plague++; }
    if (world.scorch[i] > 0) world.scorch[i] = Math.min(world.scorch[i], 40);
    world.moisture[i] = Math.max(world.moisture[i], 140);
  }
  for (const b of world.buildings) if (b.burning > 0) b.burning = 0;
  for (const c of world.creatures.slice()) {
    if (c.dead) continue;
    if (c.kind === 'human') {
      if (c.role === 'murderer') {
        c.role = 'citizen'; c.job = 'citizen'; c.mood = 70; c.blessed = true;
        const k = world.kingdoms.slice().sort((a, b) => Math.hypot(a.capitalX - c.x, a.capitalY - c.y) - Math.hypot(b.capitalX - c.x, b.capitalY - c.y))[0];
        if (k) { c.kingdomId = k.id; assignBestJob(world, c, k); }
        addLifeEvent(world, c, '💧 신의 정화로 저주가 풀렸다');
        uncursed++;
      }
      if (c.sick || c.infected || c.burnTimer > 0) cured++;
      c.sick = false; c.infected = false; c.infectTimer = 0; c.burnTimer = 0;
      c.hp = c.maxHp; c.mood = 100; c.blessed = true;
      healed++;
    } else if (c.kind === 'sheep' || c.kind === 'wolf' || c.kind === 'zombie' || c.kind === 'skeleton') {
      c.sick = false; c.burnTimer = 0; c.hp = c.maxHp;
    }
  }
  addEffect(world, { type: 'bless', x: world.width / 2, y: world.height / 2, radius: 40, dur: 2.2, small: true });
  emitSfx(world, 'chime');
  addHistory(world, { type: 'bless', text: `💧 전 세계 정화! 불 ${flames}곳·역병 ${plague}곳 소멸, ${healed}명 완치, 저주 ${uncursed}명 해제`, x: world.width / 2, y: world.height / 2, importance: 'major' });
  return { ok: true, flames, plague, healed, cured, uncursed, message: `💧 전체 정화 완료! 불 ${flames}·역병 ${plague} 제거, ${healed}명 치유, 저주 ${uncursed}명 해제` };
}

const SMITE_TARGETS = new Set(['zombie', 'skeleton', 'demon', 'golem', 'dragon', 'kraken', 'ufo']);

export function smiteMonsters(world) {
  const list = world.creatures.filter((c) => !c.dead && (SMITE_TARGETS.has(c.kind) || (c.kind === 'human' && c.role === 'murderer')));
  let n = 0;
  for (const c of list) {
    addEffect(world, { type: 'godray', x: c.x, y: c.y, dur: 0.9, color: '#fff3b0' });
    addEffect(world, { type: 'explosion', x: c.x, y: c.y, radius: 1.2, dur: 0.4, color: '#fff3c0' });
    killCreature(world, c, 'smite', { absolute: true });
    n++;
  }
  setShake(world, n ? 2.5 : 0);
  emitSfx(world, 'chime');
  if (n) {
    addHistory(world, { type: 'bless', text: `☀️ 하늘의 빛기둥이 내려와 괴물 ${n}마리를 소멸시켰다!`, x: world.width / 2, y: world.height / 2, importance: 'major' });
    const ks = world.kingdoms;
    for (const k of ks) k.faith = Math.min(100, (k.faith || 0) + 12);
  }
  return { ok: true, count: n, message: n ? `☀️ 괴물 ${n}마리를 하늘 빛기둥으로 소멸시켰다!` : '☀️ 소멸시킬 괴물이 없어요.' };
}

export function goldenAgeAll(world) { return goldenAgeAllK(world); }

export function convertFaction(world, c, targetKingdom = null) {
  const k = convertFactionTo(world, c, targetKingdom);
  if (!k) return { ok: false, message: '🔄 편입할 다른 왕국이 없어요.' };
  return { ok: true, kingdom: k, message: `🔄 '${c.name}'을(를) ${k.name}(${SPECIES[k.species || 'human'].name})에 편입했다!` };
}

/* ─────────────────────────────────────────────
   세계 스냅샷 · 되돌리기 (메모리 3슬롯)
   ───────────────────────────────────────────── */
const SNAP_SLOTS = 3;

export function getSnapshots(world) {
  if (!world._snapshots) world._snapshots = [];
  return world._snapshots;
}

export function takeSnapshot(world, label) {
  const snaps = getSnapshots(world);
  const data = serializeWorld(world);
  const snap = {
    id: (world.nextId++),
    label: label || `스냅샷 ${snaps.length + 1}`,
    year: world.year || 1,
    days: Math.floor(world.timeDays || 0),
    at: Date.now(),
    pop: world.stats ? world.stats.pop : 0,
    data
  };
  snaps.push(snap);
  while (snaps.length > SNAP_SLOTS) snaps.shift();
  addHistory(world, { type: 'event', text: `📸 세계 스냅샷 저장: ${snap.label} (${snap.year}년차 · 주민 ${snap.pop}명)`, x: world.width / 2, y: world.height / 2, importance: 'minor' });
  addEffect(world, { type: 'ring', x: world.width / 2, y: world.height / 2, radius: 10, dur: 0.8, color: '#8fd3ff' });
  emitSfx(world, 'click2');
  return { ok: true, snapshot: { id: snap.id, label: snap.label, year: snap.year, pop: snap.pop }, message: `📸 스냅샷 저장! '${snap.label}' (${snap.year}년차 · 주민 ${snap.pop}명)` };
}

export function rewindSnapshot(world, snapshotId) {
  const snaps = getSnapshots(world);
  if (!snaps.length) return { ok: false, message: '⏪ 저장된 스냅샷이 없어요. 먼저 📸 스냅샷을 저장해 주세요.' };
  let idx = snaps.length - 1;
  if (snapshotId) { const i = snaps.findIndex((s) => s.id === snapshotId); if (i >= 0) idx = i; }
  const snap = snaps[idx];
  const v = validateWorldData(snap.data);
  if (!v.ok) return { ok: false, message: '⏪ 스냅샷이 손상되었어요: ' + v.error };
  const restored = deserializeWorld(snap.data);
  // 기존 world 객체 참조 유지 (앱이 들고 있는 참조 그대로 복원)
  const snapsKeep = snaps.slice(0, idx);       // 이 스냅샷 이전 것들만 남긴다
  const keepKeys = Object.keys(world);
  for (const key of keepKeys) {
    if (key === '_snapshots') continue;
    delete world[key];
  }
  Object.assign(world, restored);
  world._snapshots = snapsKeep;
  world.terrainEpoch = (world.terrainEpoch || 0) + 1;
  addHistory(world, { type: 'event', text: `⏪ 세계가 스냅샷 '${snap.label}'(${snap.year}년차) 시점으로 되돌아갔다`, x: world.width / 2, y: world.height / 2, importance: 'major' });
  setShake(world, 2.5);
  emitSfx(world, 'chime');
  return { ok: true, restored: true, label: snap.label, year: snap.year, message: `⏪ 세계를 '${snap.label}'(${snap.year}년차) 시점으로 되돌렸다!` };
}

/* ─────────────────────────────────────────────
   손가락 집어 던지기 (grab)
   ───────────────────────────────────────────── */
export function grabCreature(world, c) {
  if (!c || c.dead) return null;
  c.grabbed = true; c.moving = false; c.state = 'idle';
  return c;
}

export function throwCreature(world, c, vx, vy) {
  if (!c || c.dead) return null;
  c.grabbed = false;
  const sp = Math.hypot(vx, vy);
  const maxSp = 42;
  let sx = vx, sy = vy;
  if (sp > maxSp) { sx = (vx / sp) * maxSp; sy = (vy / sp) * maxSp; }
  c.thrown = true;
  c.throwVx = sx; c.throwVy = sy;
  c.throwTimer = clamp(Math.hypot(sx, sy) / 26, 0.28, 0.95);
  addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 1.0, dur: 0.35, color: '#ffd75e' });
  emitSfx(world, 'pop');
  return { ok: true, launch: Math.round(Math.hypot(sx, sy)) };
}

/* ─────────────────────────────────────────────
   자연 재난 자동 발생 · 세계 사건 자동 발생
   ───────────────────────────────────────────── */
const AUTO_DISASTERS = ['meteor', 'lightning', 'fire', 'plague', 'tornado', 'tsunami', 'volcano', 'earthquake', 'blackhole', 'meteorShower'];

export function randomNaturalDisaster(world) {
  const kind = AUTO_DISASTERS[Math.floor(nextRandom(world) * AUTO_DISASTERS.length)];
  // 가능하면 왕국 근처에 떨어뜨려 볼거리를 만든다
  let x, y;
  if (world.kingdoms.length && chance(world, 0.75)) {
    const k = world.kingdoms[Math.floor(nextRandom(world) * world.kingdoms.length)];
    x = clamp(k.capitalX + rand(world, -9, 9), 3, world.width - 4);
    y = clamp(k.capitalY + rand(world, -7, 7), 3, world.height - 4);
  } else {
    x = rand(world, 6, world.width - 6); y = rand(world, 6, world.height - 6);
  }
  switch (kind) {
    case 'meteor': launchMeteor(world, x, y); break;
    case 'lightning': strikeLightning(world, x, y); break;
    case 'fire': for (let k = 0; k < 3; k++) addEffect(world, { type: 'ring', x, y, radius: 2, dur: 0.4, color: '#ff8a3d' }); break;
    case 'plague': plagueArea(world, x, y, 3.2); break;
    case 'tornado': spawnTornado(world, x, y, { dur: 14 }); break;
    case 'tsunami': spawnTsunami(world, x, y); break;
    case 'volcano': eruptVolcano(world, x, y, { dur: 5 }); break;
    case 'earthquake': earthquake(world, x, y, { radius: 8 }); break;
    case 'blackhole': spawnBlackhole(world, x, y, { dur: 5, radius: 4.5 }); break;
    case 'meteorShower': meteorShower(world, x, y, { count: 4 }); break;
    default: break;
  }
  if (kind === 'fire') {
    // 실제로 불을 지른다
    for (let k = 0; k < 3; k++) {
      const ang = nextRandom(world) * 6.28, r = nextRandom(world) * 2.5;
      addEffect(world, { type: 'ring', x: x + Math.cos(ang) * r, y: y + Math.sin(ang) * r, radius: 1.2, dur: 0.4, color: '#ff8a3d' });
      const tx = Math.floor(x + Math.cos(ang) * r), ty = Math.floor(y + Math.sin(ang) * r);
      if (inBounds(world, tx, ty) && world.tiles[ty * world.width + tx] === TILE.FOREST) world.flames[ty * world.width + tx] = 4;
    }
    addHistory(world, { type: 'disaster', text: '🔥 황야에 산불이 번지기 시작했다', x, y, importance: 'minor' });
  }
  return kind;
}

export function stepDivine(world, dt) {
  ensureLaws(world);
  world.boats = world.boats || [];
  world._divineTimer = (world._divineTimer || 0) - dt;
  if (world._divineTimer > 0) return;
  world._divineTimer = 6;
  if (world.laws.autoDisasters) {
    // 자동 재난 (18~30% 확률로 6초마다)
    if (chance(world, 0.22) && world.kingdoms.length) randomNaturalDisaster(world);
    // 기상 변화도 가끔
    if (chance(world, 0.12) && world.weather.type === 'clear') setWeather(world, chance(world, 0.5) ? 'rain' : 'snow', 20);
  }
  // 인간/세계 사건 240 자동 발생은 상위 레이어(world.js 가 주입)에서 호출
  if (typeof world._lifeEventTick === 'function') {
    try { world._lifeEventTick(world); } catch (e) { /* 사건 자동 발생 실패는 시뮬레이션을 막지 않는다 */ }
  }
}

void randInt; void creaturesInRadius; void blessArea; void damageCreature; void giveBirth; void findCreature; void fc;
void spawnBlackhole; void dropTsar; void goldRain; void rainArea; void worldPeace; void WAR_THRESHOLD;
void ERA_NAMES; void getKingdomPopulation; void getKingdomSummary;
