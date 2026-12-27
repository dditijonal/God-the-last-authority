/*
 * 생물 시뮬레이션 — 인간(직업·역할), 양, 늑대, 좀비, 드래곤
 * - 자율 행동: 벌목·농사·건축·상인·병사·경비·왕·영웅·사제·학자·살인마
 * - 좀비 감염, 드래곤 브레스, 결혼·출산(특성 유전), 축복·저주·왕 등 즉시 개입
 */
import {
  TILE, TILE_INFO, WAR_THRESHOLD, CREATURE_BASE, PERSONALITY_TRAITS,
  JOB_LABELS, isWalkableTile, isWaterTile, MAX_POP_PER_KINGDOM, MAX_CREATURES,
  SPECIES, SPECIES_KEYS, MONSTER_KINDS, RPG_TITLES, FLYING_KINDS
} from '../config/constants.js';
import { nextRandom, rand, randInt, chance, pick, clamp, dist, dist2 } from './rng.js';
import { randomHumanName, randomDragonName } from '../data/names.js';
import { tileAt, inBounds, setTile, markDirty, findWalkableNear, randomLandTile } from './terrain.js';
import { addHistory } from './history.js';
import { emitSfx, addEffect, setShake } from './events.js';
import {
  kingdomById, nearestKingdomTo, createKingdom, ensureKing, completeBuilding,
  addTechProgress, damageBuilding
} from './kingdoms.js';
import { igniteTile } from './disasters.js';

/* ─────────────────────────────────────────────
   공간 그리드 (8×8 타일 셀)
   ───────────────────────────────────────────── */
const GRID_CELL = 8;

export function buildGrid(world) {
  const cols = Math.ceil(world.width / GRID_CELL);
  const rows = Math.ceil(world.height / GRID_CELL);
  let grid = world._grid;
  if (!grid || grid.cols !== cols || grid.rows !== rows) {
    grid = { cell: GRID_CELL, cols, rows, cells: Array.from({ length: cols * rows }, () => []) };
    world._grid = grid;
  } else {
    for (let i = 0; i < grid.cells.length; i++) grid.cells[i].length = 0;
  }
  for (let i = 0; i < world.creatures.length; i++) {
    const c = world.creatures[i];
    if (c.dead) continue;
    const cx = clamp(Math.floor(c.x / GRID_CELL), 0, cols - 1);
    const cy = clamp(Math.floor(c.y / GRID_CELL), 0, rows - 1);
    grid.cells[cy * cols + cx].push(c);
  }
  return grid;
}

export function creaturesInRadius(world, x, y, radius, filterFn, out = []) {
  out.length = 0;
  const r2 = radius * radius;
  const grid = world._grid;
  if (!grid) {
    for (const c of world.creatures) {
      if (c.dead) continue;
      if (dist2(c.x, c.y, x, y) <= r2 && (!filterFn || filterFn(c))) out.push(c);
    }
    return out;
  }
  const r = Math.max(1, Math.ceil(radius / grid.cell));
  const cx = clamp(Math.floor(x / grid.cell), 0, grid.cols - 1);
  const cy = clamp(Math.floor(y / grid.cell), 0, grid.rows - 1);
  const x0 = Math.max(0, cx - r), x1 = Math.min(grid.cols - 1, cx + r);
  const y0 = Math.max(0, cy - r), y1 = Math.min(grid.rows - 1, cy + r);
  for (let gy = y0; gy <= y1; gy++) {
    for (let gx = x0; gx <= x1; gx++) {
      const cell = grid.cells[gy * grid.cols + gx];
      for (let k = 0; k < cell.length; k++) {
        const c = cell[k];
        if (c.dead) continue;
        if (dist2(c.x, c.y, x, y) <= r2 && (!filterFn || filterFn(c))) out.push(c);
      }
    }
  }
  return out;
}

export function nearestCreature(world, x, y, radius, filterFn, excludeId = 0) {
  const r2 = radius * radius;
  let best = null, bestD = r2;
  const grid = world._grid;
  if (!grid) {
    for (const c of world.creatures) {
      if (c.dead || c.id === excludeId) continue;
      const d2 = dist2(c.x, c.y, x, y);
      if (d2 <= bestD && (!filterFn || filterFn(c))) { bestD = d2; best = c; }
    }
    return best;
  }
  const r = Math.max(1, Math.ceil(radius / grid.cell));
  const cx = clamp(Math.floor(x / grid.cell), 0, grid.cols - 1);
  const cy = clamp(Math.floor(y / grid.cell), 0, grid.rows - 1);
  const x0 = Math.max(0, cx - r), x1 = Math.min(grid.cols - 1, cx + r);
  const y0 = Math.max(0, cy - r), y1 = Math.min(grid.rows - 1, cy + r);
  for (let gy = y0; gy <= y1; gy++) {
    for (let gx = x0; gx <= x1; gx++) {
      const cell = grid.cells[gy * grid.cols + gx];
      for (let k = 0; k < cell.length; k++) {
        const c = cell[k];
        if (c.dead || c.id === excludeId) continue;
        const d2 = dist2(c.x, c.y, x, y);
        if (d2 <= bestD && (!filterFn || filterFn(c))) { bestD = d2; best = c; }
      }
    }
  }
  return best;
}

export function findCreature(world, id) {
  if (!id) return null;
  if (world._byId) return world._byId.get(id) || null;
  for (const c of world.creatures) if (c.id === id) return c;
  return null;
}

export function rebuildCreatureIndex(world) {
  const map = new Map();
  for (const c of world.creatures) map.set(c.id, c);
  world._byId = map;
}

/* ─────────────────────────────────────────────
   기본 능력치 · 생성
   ───────────────────────────────────────────── */
function rollTraits(world, parentTraits) {
  const traits = [];
  if (parentTraits && parentTraits.length) {
    for (const pt of parentTraits) {
      if (pt && pt.length && chance(world, 0.85)) {
        const t = pick(world, pt);
        if (!traits.includes(t)) traits.push(t);
      }
    }
    if (chance(world, 0.35)) {
      const t = pick(world, PERSONALITY_TRAITS);
      if (!traits.includes(t)) traits.push(t);
    }
  }
  if (traits.length === 0) {
    const n = randInt(world, 1, 2);
    while (traits.length < n) {
      const t = pick(world, PERSONALITY_TRAITS);
      if (!traits.includes(t)) traits.push(t);
    }
  }
  return traits.slice(0, 3);
}

function rollAttrs(world, parents) {
  const make = (base, variance) => clamp(Math.round(base + rand(world, -variance, variance)), 1, 10);
  if (parents && parents.length === 2) {
    const [p1, p2] = parents;
    return {
      strength: make((p1.strength + p2.strength) / 2, 2),
      intelligence: make((p1.intelligence + p2.intelligence) / 2, 2),
      charisma: make((p1.charisma + p2.charisma) / 2, 2)
    };
  }
  const attrs = { strength: randInt(world, 2, 8), intelligence: randInt(world, 2, 8), charisma: randInt(world, 2, 8) };
  return attrs;
}

export function addLifeEvent(world, c, text, probability = 1) {
  if (!c || !c.events) return;
  if (probability < 1 && !chance(world, probability)) return;
  c.events.push({ year: (world && world.year) || 1, text });
  if (c.events.length > 16) c.events.shift();
}

function spawnPos(world, x, y, spread = 2.2) {
  const base = findWalkableNear(world, x, y, 12);
  for (let attempt = 0; attempt < 8; attempt++) {
    const ox = Math.round(base.x + rand(world, -spread, spread));
    const oy = Math.round(base.y + rand(world, -spread, spread));
    if (inBounds(world, ox, oy) && isWalkableTile(tileAt(world, ox, oy))) return { x: ox + 0.5, y: oy + 0.5 };
  }
  return { x: base.x + 0.5, y: base.y + 0.5 };
}

export function createHuman(world, x, y, opts = {}) {
  const pos = spawnPos(world, x, y, opts.scatter !== undefined ? opts.scatter : 1.4);
  const gender = opts.gender || (chance(world, 0.5) ? 'm' : 'f');
  const age = opts.age !== undefined ? opts.age : rand(world, 19, 40);
  const parentTraits = opts.parentTraits || null;
  const traits = opts.traits || rollTraits(world, parentTraits);
  const attrs = opts.attrs || rollAttrs(world, opts.parentAttrs || null);
  if (traits.includes('용감한')) attrs.strength = clamp(attrs.strength + 1, 1, 10);
  if (traits.includes('지혜로운')) attrs.intelligence = clamp(attrs.intelligence + 1, 1, 10);
  if (traits.includes('외향적인')) attrs.charisma = clamp(attrs.charisma + 1, 1, 10);

  const role = opts.role || 'citizen';
  const child = age < 16;
  const job = opts.job || (role === 'citizen' ? (child ? 'child' : 'citizen') : role);
  const base = CREATURE_BASE.human;
  const sp = SPECIES[opts.species] || SPECIES.human;
  const maxHp = Math.max(8, Math.round((base.hp + attrs.strength * 2 + (role === 'hero' ? 110 : role === 'king' ? 25 : 0)) * sp.hpMul));

  const c = {
    id: world.nextId++,
    kind: 'human',
    species: sp.id,
    scale: 1,
    level: 1, xp: 0, title: '시민', weapon: 'fist',
    companionOf: 0, companions: [],
    frozen: false, grabbed: false, thrown: false, throwVx: 0, throwVy: 0,
    bosses: {},
    name: opts.name || randomHumanName(world, gender),
    gender,
    age,
    birthDay: world.timeDays - age * 365,
    x: pos.x + rand(world, -0.2, 0.2),
    y: pos.y + rand(world, -0.2, 0.2),
    hp: maxHp,
    maxHp,
    speed: base.speed * sp.speedMul,
    role,
    job,
    kingdomId: opts.kingdomId || 0,
    wealth: opts.wealth !== undefined ? opts.wealth : randInt(world, 0, 40),
    mood: 65 + (traits.includes('낙천적인') ? 12 : 0),
    traits,
    attrs,
    immortal: !!opts.immortal,
    blessed: false,
    sick: false,
    infected: false,
    infectTimer: 0,
    burnTimer: 0,
    spouseId: 0,
    parentIds: opts.parentIds ? opts.parentIds.slice() : [],
    childIds: [],
    friendId: 0,
    rivalId: 0,
    events: [{ year: world.year || 1, text: opts.birthNote || '🌱 세상에 태어났다' }],
    state: 'idle',
    stateTimer: 0,
    thinkTimer: nextRandom(world) * 0.5,
    workTimer: 0,
    targetId: 0,
    targetBuildingId: 0,
    targetX: pos.x,
    targetY: pos.y,
    patrolX: undefined,
    patrolY: undefined,
    attackCooldown: 0,
    attackBuildingId: 0,
    animPhase: nextRandom(world) * 6.28,
    moving: false,
    facing: nextRandom(world) * 6.28,
    lifespan: 62 + (traits.includes('온화한') ? 6 : 0) + randInt(world, 0, 16) + sp.lifespan,
    variant: Math.floor(nextRandom(world) * 1000),
    wanted: false,
    crimes: 0,
    kills: 0,
    recoil: 0,
    isPlayer: false,
    liftTimer: 0,
    liftAngle: 0,
    dead: false,
    birthYear: (world.year || 1) - Math.floor(age)
  };
  world.creatures.push(c);
  if (world._byId) world._byId.set(c.id, c);
  if (world._grid) {
    const cx = clamp(Math.floor(c.x / GRID_CELL), 0, world._grid.cols - 1);
    const cy = clamp(Math.floor(c.y / GRID_CELL), 0, world._grid.rows - 1);
    world._grid.cells[cy * world._grid.cols + cx].push(c);
  }
  return c;
}

const MONSTER_NAMES = {
  skeleton: ['해골 병사', '해골 궁수', '해골 기사', '뼈 전사'],
  demon: ['발록', '아자젤', '인페르니', '베르제브'],
  golem: ['바위 골렘', '고대 골렘', '철갑 골렘'],
  angel: ['우리엘', '가브리엘', '라파엘', '미카엘'],
  kraken: ['크라켄', '레비아탄', '대왕 크라켄'],
  ufo: ['UFO-01', 'UFO-02', '모선 Ufo']
};

export function createBeast(world, kind, x, y, opts = {}) {
  const pos = kind === 'kraken' ? { x: clamp(x, 0.5, world.width - 0.5), y: clamp(y, 0.5, world.height - 0.5) } : spawnPos(world, x, y, opts.scatter !== undefined ? opts.scatter : 2.4);
  const base = CREATURE_BASE[kind] || CREATURE_BASE.sheep;
  const c = {
    id: world.nextId++,
    kind,
    species: kind,
    scale: 1, level: 1, xp: 0, title: '',
    companionOf: 0, companions: [],
    frozen: false, grabbed: false, thrown: false, throwVx: 0, throwVy: 0,
    bosses: {},
    name: opts.name || (kind === 'dragon' ? randomDragonName(world) : MONSTER_NAMES[kind] ? pick(world, MONSTER_NAMES[kind]) : kind === 'zombie' ? '좀비' : kind === 'sheep' ? '양' : '늑대'),
    gender: chance(world, 0.5) ? 'm' : 'f',
    age: opts.age !== undefined ? opts.age : 1,
    birthDay: world.timeDays,
    x: pos.x + rand(world, -0.2, 0.2),
    y: pos.y + rand(world, -0.2, 0.2),
    hp: base.hp,
    maxHp: base.hp,
    speed: base.speed,
    role: kind,
    job: kind === 'zombie' ? 'zombie' : '',
    kingdomId: 0,
    wealth: 0,
    mood: 50,
    traits: [],
    attrs: { strength: kind === 'dragon' ? 10 : 5, intelligence: 3, charisma: 1 },
    immortal: false,
    blessed: false,
    sick: false,
    infected: false,
    infectTimer: 0,
    burnTimer: 0,
    spouseId: 0,
    parentIds: [],
    childIds: [],
    events: [],
    state: 'idle',
    stateTimer: 0,
    thinkTimer: nextRandom(world) * 0.5,
    workTimer: 0,
    targetId: 0,
    targetBuildingId: 0,
    targetX: pos.x,
    targetY: pos.y,
    attackCooldown: nextRandom(world) * 0.6,
    breathCooldown: 0.8,
    breathTimer: 0,
    breathTick: 0,
    breathAngle: 0,
    breathing: false,
    animPhase: nextRandom(world) * 6.28,
    wingPhase: nextRandom(world) * 6.28,
    moving: false,
    facing: nextRandom(world) * 6.28,
    variant: Math.floor(nextRandom(world) * 1000),
    dead: false,
    liftTimer: 0,
    liftAngle: 0
  };
  world.creatures.push(c);
  if (world._byId) world._byId.set(c.id, c);
  if (world._grid) {
    const cx = clamp(Math.floor(c.x / GRID_CELL), 0, world._grid.cols - 1);
    const cy = clamp(Math.floor(c.y / GRID_CELL), 0, world._grid.rows - 1);
    world._grid.cells[cy * world._grid.cols + cx].push(c);
  }
  return c;
}

export function spawnSheep(world, x, y) { return createBeast(world, 'sheep', x, y); }
export function spawnWolf(world, x, y) { return createBeast(world, 'wolf', x, y); }
export function spawnZombie(world, x, y) { return createBeast(world, 'zombie', x, y, { scatter: 0.8 }); }
export function spawnDragon(world, x, y) {
  const d = createBeast(world, 'dragon', x, y, { scatter: 1.5 });
  d.breathCooldown = rand(world, 0.8, 2.2);
  return d;
}
export function spawnSkeleton(world, x, y) { return createBeast(world, 'skeleton', x, y, { scatter: 1.0 }); }
export function spawnDemon(world, x, y) { const d = createBeast(world, 'demon', x, y, { scatter: 1.4 }); d.breathCooldown = rand(world, 1.2, 2.4); return d; }
export function spawnGolem(world, x, y) { return createBeast(world, 'golem', x, y, { scatter: 1.4 }); }
export function spawnAngel(world, x, y) { return createBeast(world, 'angel', x, y, { scatter: 1.4 }); }
export function spawnUfo(world, x, y) { const d = createBeast(world, 'ufo', x, y, { scatter: 1.6 }); d.beamCooldown = rand(world, 1.0, 2.0); return d; }
export function spawnKraken(world, x, y) {
  // 크라켄은 바다에만 — 근처 바다 타일 탐색
  let px = Math.floor(x), py = Math.floor(y);
  if (!inBounds(world, px, py) || !isWaterTile(tileAt(world, px, py))) {
    let found = null;
    for (let r = 1; r <= 16 && !found; r++) {
      for (let dy = -r; dy <= r && !found; dy++) for (let dx = -r; dx <= r && !found; dx++) {
        const tx = px + dx, ty = py + dy;
        if (inBounds(world, tx, ty) && isWaterTile(tileAt(world, tx, ty))) found = { x: tx, y: ty };
      }
    }
    if (found) { px = found.x; py = found.y; } else { px = clamp(px, 1, world.width - 2); py = clamp(py, 1, world.height - 2); }
  }
  return createBeast(world, 'kraken', px + 0.5, py + 0.5, { scatter: 1.2 });
}

/* 성능 보호 상한 — 남은 소환 가능 수 */
export function spawnBudget(world, want) {
  const alive = world.creatures.length;
  const room = Math.max(0, MAX_CREATURES - alive);
  return Math.min(want, room);
}

export function spawnSheepGroup(world, x, y, count = 5) {
  const out = [];
  const n = spawnBudget(world, count);
  for (let i = 0; i < n; i++) out.push(spawnSheep(world, x + rand(world, -2.5, 2.5), y + rand(world, -2.5, 2.5)));
  out.capped = n < count;
  return out;
}
export function spawnWolfGroup(world, x, y, count = 4) {
  const out = [];
  const n = spawnBudget(world, count);
  for (let i = 0; i < n; i++) out.push(spawnWolf(world, x + rand(world, -2.5, 2.5), y + rand(world, -2.5, 2.5)));
  out.capped = n < count;
  return out;
}
export function spawnZombieGroup(world, x, y, count = 8) {
  const out = [];
  const n = spawnBudget(world, count);
  for (let i = 0; i < n; i++) out.push(spawnZombie(world, x + rand(world, -4, 4), y + rand(world, -4, 4)));
  out.capped = n < count;
  return out;
}
export function spawnDragonGroup(world, x, y, count = 1) {
  const out = [];
  const n = spawnBudget(world, count);
  for (let i = 0; i < n; i++) out.push(spawnDragon(world, x + rand(world, -3, 3), y + rand(world, -3, 3)));
  if (out.length) addHistory(world, { type: 'dragon', text: `드래곤 ${count}마리가 하늘에 나타났다!`, x: out[0].x, y: out[0].y, importance: 'major' });
  out.capped = n < count;
  return out;
}
export function spawnMonsterGroup(world, kind, x, y, count = 1, opts = {}) {
  const out = [];
  const n = spawnBudget(world, count);
  for (let i = 0; i < n; i++) {
    const ox = x + rand(world, -3, 3), oy = y + rand(world, -3, 3);
    let c;
    switch (kind) {
      case 'skeleton': c = spawnSkeleton(world, ox, oy); break;
      case 'demon': c = spawnDemon(world, ox, oy); break;
      case 'golem': c = spawnGolem(world, ox, oy); break;
      case 'angel': c = spawnAngel(world, ox, oy); break;
      case 'kraken': c = spawnKraken(world, ox, oy); break;
      case 'ufo': c = spawnUfo(world, ox, oy); break;
      case 'dragon': c = spawnDragon(world, ox, oy); break;
      case 'zombie': c = spawnZombie(world, ox, oy); break;
      case 'wolf': c = spawnWolf(world, ox, oy); break;
      case 'sheep': c = spawnSheep(world, ox, oy); break;
      default: c = null;
    }
    if (c) { if (opts.name) c.name = opts.name; out.push(c); }
  }
  out.capped = n < count;
  return out;
}

/* 새 종족 무리 소환: 같은 종족 왕국이 있으면 합류, 없으면 새 왕국 건국 */
export function spawnSpeciesGroup(world, x, y, species, count = 4) {
  const sp = SPECIES[species] || SPECIES.human;
  const pos = findWalkableNear(world, x, y, 12);
  let k = nearestKingdomTo(world, pos.x, pos.y, 7);
  if (k && (k.species || 'human') !== sp.id) k = null;
  if (!k) {
    const same = world.kingdoms.filter((kk) => (kk.species || 'human') === sp.id)
      .sort((a, b) => dist(a.capitalX, a.capitalY, pos.x, pos.y) - dist(b.capitalX, b.capitalY, pos.x, pos.y))[0];
    if (same && dist(same.capitalX, same.capitalY, pos.x, pos.y) < 26) k = same;
  }
  const spawned = [];
  const n = spawnBudget(world, count);
  if (k) {
    for (let i = 0; i < n; i++) {
      const c = createHuman(world, pos.x + rand(world, -2.5, 2.5), pos.y + rand(world, -2.5, 2.5), { kingdomId: k.id, species: sp.id, age: rand(world, 18, 42) });
      assignBestJob(world, c, k);
      spawned.push(c);
    }
    k.food = Math.min(999, k.food + n * 1.5);
    return { kingdom: k, spawned, joined: true, capped: n < count, species: sp.id };
  }
  k = createKingdom(world, pos.x, pos.y, { populateCount: Math.max(1, n - 1), species: sp.id });
  const king = findCreature(world, k.kingId);
  if (king) spawned.push(king);
  for (const c of world.creatures) if (c.kingdomId === k.id && !spawned.includes(c)) spawned.push(c);
  return { kingdom: k, spawned, joined: false, capped: n < count, species: sp.id };
}

/* 인간 무리 소환: 기존 왕국 합류 또는 새 왕국 건국 */
export function spawnHumans(world, x, y, count = 4, opts = {}) {
  const species = opts.species || 'human';
  if (species !== 'human') {
    const r = spawnSpeciesGroup(world, x, y, species, count);
    return { kingdom: r.kingdom, spawned: r.spawned, joined: r.joined, capped: r.capped };
  }
  const pos = findWalkableNear(world, x, y, 12);
  let k = nearestKingdomTo(world, pos.x, pos.y, 7);
  const spawned = [];
  const n = spawnBudget(world, count);
  if (k) {
    for (let i = 0; i < n; i++) {
      const c = createHuman(world, pos.x + rand(world, -2.5, 2.5), pos.y + rand(world, -2.5, 2.5), { kingdomId: k.id, age: rand(world, 18, 42) });
      assignBestJob(world, c, k);
      spawned.push(c);
    }
    k.food = Math.min(999, k.food + n * 1.5);
    return { kingdom: k, spawned, joined: true, capped: n < count };
  }
  k = createKingdom(world, pos.x, pos.y, { populateCount: Math.max(1, Math.min(n, count) - 1) });
  const king = findCreature(world, k.kingId);
  if (king) spawned.push(king);
  for (const c of world.creatures) if (c.kingdomId === k.id && !spawned.includes(c)) spawned.push(c);
  return { kingdom: k, spawned, joined: false, capped: n < count };
}

/* 특수 인물 소환: 살인범 · 영웅 · 성직자 · 학자 */
export function spawnSpecialHuman(world, x, y, role) {
  const pos = findWalkableNear(world, x, y, 12);
  let k = nearestKingdomTo(world, pos.x, pos.y, 16);
  if ((role === 'priest' || role === 'scholar') && !k) {
    k = createKingdom(world, pos.x, pos.y);
  }
  const c = createHuman(world, pos.x, pos.y, {
    role, job: role,
    kingdomId: role === 'murderer' ? 0 : (k ? k.id : 0),
    age: rand(world, 22, 44),
    scatter: 0.5
  });
  if (role === 'hero') {
    c.maxHp = 185; c.hp = 185;
    c.attrs.strength = clamp(Math.max(8, c.attrs.strength), 1, 10);
    addLifeEvent(world, c, '🦸 영웅으로 각성했다');
    addHistory(world, { type: 'hero', text: `영웅 '${c.name}'이(가) 등장했다!`, x: c.x, y: c.y, importance: 'minor' });
  } else if (role === 'murderer') {
    c.maxHp = 95; c.hp = 95; c.kingdomId = 0; c.mood = 5;
    addLifeEvent(world, c, '🔪 살인마의 길을 걸었다');
    addHistory(world, { type: 'murder', text: `살인마 '${c.name}'이(가) 출몰했다!`, x: c.x, y: c.y, importance: 'major' });
    emitSfx(world, 'bite');
  } else if (role === 'priest') {
    c.maxHp = 80; c.hp = 80;
    addLifeEvent(world, c, '🙏 사제 서품을 받았다');
    if (k) { k.faith = Math.min(100, k.faith + 4); }
  } else if (role === 'scholar') {
    c.maxHp = 70; c.hp = 70;
    addLifeEvent(world, c, '🎓 학자의 길을 걷기 시작했다');
  }
  return c;
}
export const spawnHero = (world, x, y) => spawnSpecialHuman(world, x, y, 'hero');
export const spawnMurderer = (world, x, y) => spawnSpecialHuman(world, x, y, 'murderer');
export const spawnPriest = (world, x, y) => spawnSpecialHuman(world, x, y, 'priest');
export const spawnScholar = (world, x, y) => spawnSpecialHuman(world, x, y, 'scholar');

/* ─────────────────────────────────────────────
   직업 배정
   ───────────────────────────────────────────── */
export function countKingdomJobs(world, k) {
  const counts = {};
  let pop = 0;
  for (const c of world.creatures) {
    if (c.kind !== 'human' || c.kingdomId !== k.id || c.dead) continue;
    pop++;
    counts[c.job] = (counts[c.job] || 0) + 1;
  }
  return { counts, pop };
}

export function assignBestJob(world, c, k) {
  if (!c || c.kind !== 'human' || !k) return;
  if (!Array.isArray(k.buildingIds)) { if (c.job === 'citizen' || !c.job) c.job = 'citizen'; return; }
  if (c.role !== 'citizen') { c.job = c.role; return; }
  if (c.age < 16) { c.job = 'child'; return; }
  let farms = 0, sites = 0;
  for (const id of k.buildingIds) {
    const b = world._buildingById ? world._buildingById.get(id) : world.buildings.find((x) => x.id === id);
    if (!b) continue;
    if (b.type === 'farm') farms++;
    if (b.progress < 1) sites++;
  }
  const { counts, pop } = countKingdomJobs(world, k);
  const atWar = Object.values(k.relations || {}).some((v) => v <= WAR_THRESHOLD);
  const needFarmer = Math.max(1, Math.min(4, farms)) > (counts.farmer || 0);
  const needWood = (1 + Math.floor(pop / 14)) > (counts.woodcutter || 0);
  const needBuilder = (sites > 0 ? Math.min(2, sites) : 1) > (counts.builder || 0);
  const needSoldier = (atWar ? Math.ceil(pop / 7) : Math.floor(pop / 16)) > (counts.soldier || 0);
  const needGuard = (pop >= 10 ? 1 : 0) > (counts.guard || 0);
  const needMerchant = (pop >= 8 ? 1 : 0) > (counts.merchant || 0);

  let newJob;
  if (needFarmer) newJob = 'farmer';
  else if (needBuilder) newJob = 'builder';
  else if (needWood) newJob = 'woodcutter';
  else if (needSoldier) newJob = 'soldier';
  else if (needGuard) newJob = 'guard';
  else if (needMerchant) newJob = 'merchant';
  else newJob = (c.variant % 2 === 0) ? 'farmer' : 'woodcutter';
  c.job = newJob;
  if (newJob === 'soldier' || newJob === 'guard') c.role = newJob;
  else if (c.role === 'soldier' || c.role === 'guard') c.role = 'citizen';
}

/* ─────────────────────────────────────────────
   이동 · 시야
   ───────────────────────────────────────────── */
export function canStand(world, c, x, y) {
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= world.width || ty >= world.height) return false;
  if (c.kind === 'dragon' || c.kind === 'angel' || c.kind === 'ufo') return true;
  const t = world.tiles[ty * world.width + tx];
  if (c.kind === 'kraken') return isWaterTile(t);
  if (!isWalkableTile(t)) return false;
  const bid = world.occupied[ty * world.width + tx];
  if (bid) {
    const b = world._buildingById ? world._buildingById.get(bid) : null;
    if (b && b.type === 'wall') return false;
  }
  return true;
}

function moveToward(world, c, tx, ty, speed, dt) {
  const dx = tx - c.x, dy = ty - c.y;
  const d = Math.hypot(dx, dy);
  if (d < 0.0001) { c.moving = false; return 0; }
  const step = Math.min(d, speed * dt);
  const nx = c.x + (dx / d) * step, ny = c.y + (dy / d) * step;
  if (canStand(world, c, nx, ny)) { c.x = nx; c.y = ny; }
  else if (canStand(world, c, nx, c.y)) { c.x = nx; }
  else if (canStand(world, c, c.x, ny)) { c.y = ny; }
  else if (chance(world, 0.25)) {
    const a = c.facing + (chance(world, 0.5) ? 1.5708 : -1.5708);
    const sx = c.x + Math.cos(a) * step, sy = c.y + Math.sin(a) * step;
    if (canStand(world, c, sx, sy)) { c.x = sx; c.y = sy; }
  }
  c.facing = Math.atan2(dy, dx);
  c.moving = true;
  c.animPhase += dt * (2.4 + speed * 1.9);
  return Math.max(0, d - step);
}

function startWander(world, c, k, radius = 4) {
  const baseX = k && chance(world, 0.55) ? k.capitalX + 0.5 : c.x;
  const baseY = k && chance(world, 0.55) ? k.capitalY + 0.5 : c.y;
  for (let i = 0; i < 10; i++) {
    const a = nextRandom(world) * Math.PI * 2;
    const r = 1 + nextRandom(world) * radius;
    const tx = Math.floor(baseX + Math.cos(a) * r);
    const ty = Math.floor(baseY + Math.sin(a) * r);
    if (inBounds(world, tx, ty) && isWalkableTile(tileAt(world, tx, ty))) {
      c.targetX = tx + 0.5; c.targetY = ty + 0.5;
      c.state = 'wander';
      c.stateTimer = 2.2 + nextRandom(world) * 3.2;
      return true;
    }
  }
  c.state = 'wander'; c.stateTimer = 1.5;
  c.targetX = c.x; c.targetY = c.y;
  return false;
}

function wanderStep(world, c, dt, k) {
  if (c.state === 'wander' && c.targetX !== undefined) {
    c.stateTimer -= dt;
    const d = moveToward(world, c, c.targetX, c.targetY, 1.45 + (c.job === 'merchant' ? 0.4 : 0), dt);
    if (d < 0.4 || c.stateTimer <= 0) { c.moving = false; c.state = 'idle'; c.stateTimer = 0; c.thinkTimer = 0; }
  } else {
    c.moving = false;
    if (c.stateTimer > 0) { c.stateTimer -= dt; if (c.stateTimer <= 0) c.thinkTimer = 0; }
    else c.thinkTimer = 0;
  }
}

/* ─────────────────────────────────────────────
   전투 · 피해 · 죽음
   ───────────────────────────────────────────── */
export function shootProjectile(world, owner, type, tx, ty, opts = {}) {
  const speed = opts.speed || (type === 'arrow' ? 15 : type === 'bullet' ? 46 : type === 'spear' ? 20 : 15);
  const dx = tx - owner.x, dy = ty - owner.y;
  const d = Math.hypot(dx, dy) || 1;
  const damage = opts.damage !== undefined ? opts.damage : (type === 'bullet' ? 45 : type === 'spear' ? 28 : 8);
  const p = {
    id: world.nextId++,
    type,
    x: owner.x, y: owner.y,
    vx: (dx / d) * speed, vy: (dy / d) * speed,
    damage,
    ownerId: owner.id,
    kingdomId: owner.kingdomId || 0,
    targetId: opts.targetId || 0,
    life: opts.life || (type === 'bullet' ? 0.9 : 1.4),
    color: opts.color || null
  };
  world.projectiles.push(p);
  if (world.projectiles.length > 220) world.projectiles.shift();
  return p;
}

/* ── 크기·종족·레벨에 따른 공격/방어 배율 ── */
export function attackMul(c) {
  if (!c) return 1;
  let m = 1;
  const sp = SPECIES[c.species];
  if (sp) m *= sp.dmgMul;
  if (c.level > 1) m *= 1 + (c.level - 1) * 0.08;
  if (c.scale > 1.05) m *= 2.2;
  else if (c.scale < 0.95) m *= 0.55;
  if (c.blessed) m *= 1.15;
  return m;
}
export function defenseMul(c) {
  if (!c) return 1;
  let m = 1;
  const sp = SPECIES[c.species];
  if (sp) m *= sp.defMul;
  if (c.scale > 1.05) m *= 0.45;
  if (c.blessed) m *= 0.85;
  return m;
}

export function damageCreature(world, c, amount, opts = {}) {
  if (!c || c.dead) return false;
  if (opts.killer && opts.killer.id) c.lastAttacker = opts.killer.id;
  else if (opts.sourceId) c.lastAttacker = opts.sourceId;
  if (c.immortal && opts.ignoreImmortal !== true) {
    c.hp = Math.max(1, c.hp - amount * 0.35);
    return false;
  }
  if (world.laws && world.laws.allImmortal && !opts.absolute) {
    c.hp = Math.max(1, c.hp - amount * 0.2);
    return false;
  }
  const amt = Math.max(0.5, amount * defenseMul(c));
  c.hp -= amt;
  if (opts.burn) c.burnTimer = Math.max(c.burnTimer || 0, opts.burn);
  if (opts.sick) c.sick = true;
  if (c.hp <= 0) {
    killCreature(world, c, opts.cause || 'hit', opts);
    return true;
  }
  return false;
}

/* ── 빙의 RPG: 경험치·레벨·칭호 ── */
export function titleFor(c) {
  if (!c) return '시민';
  const b = c.bosses || {};
  if (b.dragon) return '드래곤 슬레이어';
  if (b.kraken) return '크라켄 헌터';
  if (b.ufo) return '외계인 사냥꾼';
  if (b.demon) return '악마 퇴치자';
  let t = '시민';
  for (const r of RPG_TITLES) if ((c.level || 1) >= r.min) t = r.title;
  return t;
}
export function grantXp(world, c, amount, reason = '') {
  if (!c || c.dead || c.kind !== 'human' || !(amount > 0)) return false;
  c.xp = (c.xp || 0) + amount;
  let leveled = false;
  let guard = 0;
  while (guard++ < 20) {
    const need = 100 + ((c.level || 1) - 1) * 70;
    if (c.xp < need) break;
    c.xp -= need;
    c.level = (c.level || 1) + 1;
    c.maxHp = Math.round((c.maxHp || 60) + 14);
    c.hp = c.maxHp;
    if (c.attrs) c.attrs.strength = Math.min(20, (c.attrs.strength || 5) + 1);
    leveled = true;
  }
  const oldTitle = c.title || '시민';
  c.title = titleFor(c);
  if (leveled) {
    addLifeEvent(world, c, `⭐ 레벨 ${c.level} 달성! (${c.title})`);
    addEffect(world, { type: 'bless', x: c.x, y: c.y, radius: 2.2, dur: 0.8, small: true });
    if (c.title !== oldTitle) addHistory(world, { type: 'hero', text: `'${c.name}'이(가) '${c.title}' 칭호를 얻었다!`, x: c.x, y: c.y, importance: 'minor' });
  }
  void reason;
  return leveled;
}

const ABSOLUTE_CAUSES = new Set(['nuke', 'tsar', 'blackhole', 'smite', 'delete', 'smiteMonsters']);

export function killCreature(world, c, cause = 'unknown', opts = {}) {
  if (!c || c.dead) return;
  if (world.laws && world.laws.allImmortal && !ABSOLUTE_CAUSES.has(cause) && !opts.absolute) {
    c.hp = Math.max(1, c.hp);
    return;
  }
  c.dead = true;
  // 부활용 무덤 기록 (인간만, 최근 24명)
  if (c.kind === 'human') {
    world.graveyard = world.graveyard || [];
    world.graveyard.push({
      name: c.name, gender: c.gender, age: c.age, species: c.species || 'human', role: c.role, job: c.job,
      kingdomId: c.kingdomId || 0, traits: (c.traits || []).slice(), attrs: c.attrs ? { ...c.attrs } : undefined,
      scale: c.scale || 1, level: c.level || 1, xp: c.xp || 0, title: c.title || '시민', wealth: c.wealth || 0,
      x: c.x, y: c.y, year: world.year || 1, cause
    });
    if (world.graveyard.length > 24) world.graveyard.shift();
  }
  // 킬러 크레딧 (XP·보스 처치)
  const kid = opts.killerId || (opts.killer && opts.killer.id) || opts.sourceId || c.lastAttacker || 0;
  if (kid && kid !== c.id) {
    const killer = findCreature(world, kid);
    if (killer && killer.kind === 'human' && !killer.dead) {
      const isBoss = c.kind === 'dragon' || c.kind === 'kraken' || c.kind === 'ufo' || c.kind === 'demon' || c.kind === 'golem' || c.kind === 'angel';
      grantXp(world, killer, isBoss ? 120 : c.kind === 'human' ? 30 : 18, 'kill');
      if (isBoss) {
        killer.bosses = killer.bosses || {};
        killer.bosses[c.kind] = (killer.bosses[c.kind] || 0) + 1;
        killer.kills = (killer.kills || 0) + 1;
        const reward = { dragon: 2000, kraken: 2500, ufo: 2200, demon: 1500, golem: 1200, angel: 1800 }[c.kind] || 1000;
        killer.wealth = (killer.wealth || 0) + reward;
        killer.title = titleFor(killer);
        addHistory(world, { type: 'hero', text: `🗡️ '${killer.name}'이(가) ${c.kind === 'dragon' ? '드래곤' : c.kind === 'kraken' ? '크라켄' : c.kind === 'ufo' ? 'UFO' : c.kind === 'demon' ? '악마' : c.kind === 'golem' ? '골렘' : '천사'} '${c.name}'을(를) 처치했다! (${reward}G, 칭호: ${killer.title})`, x: c.x, y: c.y, importance: 'major' });
        if (killer.kingdomId) { const kk = kingdomById(world, killer.kingdomId); if (kk) kk.gold = Math.min(999, kk.gold + Math.round(reward / 100)); }
      }
    }
  }
  const i = world.creatures.indexOf(c);
  if (i >= 0) world.creatures.splice(i, 1);
  if (world._byId) world._byId.delete(c.id);

  if (world.player && world.player.active && world.player.creatureId === c.id) {
    world.player.active = false;
    world.player.creatureId = 0;
    world.player.moveX = 0; world.player.moveY = 0;
    world.player.attackCooldown = 0;
    addHistory(world, { type: 'event', text: `빙의했던 '${c.name}'이(가) 세상을 떠났다...`, x: c.x, y: c.y, importance: 'minor' });
  }

  if (c.kind === 'human') {
    if (c.spouseId) {
      const s = findCreature(world, c.spouseId);
      if (s) {
        s.spouseId = 0;
        addLifeEvent(world, s, `💔 배우자 '${c.name}'을(를) 잃었다`);
      }
    }
    for (const pid of c.parentIds || []) {
      const p = findCreature(world, pid);
      if (p) p.childIds = (p.childIds || []).filter((id) => id !== c.id);
    }
    for (const cid of c.childIds || []) {
      const ch = findCreature(world, cid);
      if (ch) ch.parentIds = (ch.parentIds || []).filter((id) => id !== c.id);
    }
    if (c.role === 'king' && c.kingdomId) {
      const k = kingdomById(world, c.kingdomId);
      if (k) {
        k.kingId = 0;
        addHistory(world, { type: 'kingdom', text: `${k.name}의 왕 '${c.name}'이(가) 세상을 떠났다`, x: c.x, y: c.y, importance: 'minor' });
        ensureKing(world, k);
      }
    }
    if (c.role === 'hero') {
      addHistory(world, { type: 'hero', text: `영웅 '${c.name}'이(가) 장렬히 쓰러졌다...`, x: c.x, y: c.y, importance: 'major' });
    }
    if (cause === 'murder' && opts.killer) {
      opts.killer.kills = (opts.killer.kills || 0) + 1;
      const k = c.kingdomId ? kingdomById(world, c.kingdomId) : null;
      if (k) k.faith = Math.max(0, k.faith - 6);
      addHistory(world, { type: 'murder', text: `살인마 '${opts.killer.name}'이(가) '${c.name}'을(를) 살해했다!`, x: c.x, y: c.y, importance: 'major' });
    } else if (cause === 'zombie' && opts.killer && chance(world, 0.3)) {
      addHistory(world, { type: 'plague', text: `좀비가 '${c.name}'을(를) 덮쳤다`, x: c.x, y: c.y, importance: 'minor' });
    }
  } else if (c.kind === 'dragon') {
    addHistory(world, { type: 'dragon', text: `드래곤 '${c.name}'이(가) 쓰러졌다!`, x: c.x, y: c.y, importance: 'major' });
    addEffect(world, { type: 'explosion', x: c.x, y: c.y, radius: 2.2, dur: 0.6, color: '#ff8a3d' });
  } else if (c.kind === 'zombie' && opts.sourceName) {
    // 영웅/용사가 좀비를 처치 — 가끔만 기록
    if (chance(world, 0.12)) {
      addHistory(world, { type: 'hero', text: `${opts.sourceName}이(가) 좀비를 처치했다`, x: c.x, y: c.y, importance: 'minor' });
    }
  }
}

/* 좀비 감염 → 좀비로 변환 (같은 객체 재사용) */
export function turnToZombie(world, human) {
  if (!human || human.kind !== 'human' || human.immortal) return null;
  const k = human.kingdomId ? kingdomById(world, human.kingdomId) : null;
  const wasKing = human.role === 'king';
  const base = CREATURE_BASE.zombie;
  if (human.spouseId) {
    const s = findCreature(world, human.spouseId);
    if (s) s.spouseId = 0;
  }
  human.kind = 'zombie';
  human.role = 'zombie';
  human.job = 'zombie';
  human.kingdomId = 0;
  human.hp = base.hp;
  human.maxHp = base.hp;
  human.speed = base.speed;
  human.infected = false;
  human.infectTimer = 0;
  human.sick = false;
  human.blessed = false;
  human.state = 'hunt';
  human.targetId = 0;
  human.attackCooldown = 0.5;
  human.thinkTimer = 0.2;
  addLifeEvent(world, human, '🧟 좀비가 되어 버렸다!');
  if (k && wasKing) { k.kingId = 0; ensureKing(world, k); }
  addEffect(world, { type: 'ring', x: human.x, y: human.y, radius: 1.2, dur: 0.5, color: '#7dff6b' });
  emitSfx(world, 'bite');
  if (chance(world, 0.45)) {
    addHistory(world, { type: 'plague', text: `'${human.name}'이(가) 좀비로 변했다!`, x: human.x, y: human.y, importance: 'minor' });
  }
  return human;
}

function zombieBite(world, z, human) {
  if (!human || human.kind !== 'human') return;
  addEffect(world, { type: 'bite', x: human.x, y: human.y, dur: 0.3 });
  emitSfx(world, 'bite');
  if (human.role === 'hero' || human.immortal) {
    damageCreature(world, human, 8, { sourceId: z.id, cause: 'zombie', killer: z });
    return;
  }
  damageCreature(world, human, 5, { sourceId: z.id, cause: 'zombie', killer: z });
  if (!human.dead && human.kind === 'human' && !human.infected) {
    human.infected = true;
    human.infectTimer = 1.8;
    addLifeEvent(world, human, '🧟 좀비에게 물렸다 — 감염!');
    if (chance(world, 0.55)) {
      addHistory(world, { type: 'plague', text: `좀비가 '${human.name}'을(를) 물었다!`, x: human.x, y: human.y, importance: 'minor' });
    }
    human.state = 'flee';
    human.stateTimer = 1.8;
    human.fleeFromX = z.x;
    human.fleeFromY = z.y;
  }
}

/* ─────────────────────────────────────────────
   즉시 개입 함수들 (인스펙터 · 명령 · 브러시)
   ───────────────────────────────────────────── */
export function blessCreature(world, c, opts = {}) {
  if (!c) return null;
  c.hp = c.maxHp;
  c.mood = 100;
  c.blessed = true;
  c.sick = false;
  c.infected = false;
  c.infectTimer = 0;
  c.burnTimer = 0;
  if (opts.immortal) c.immortal = true;
  if (c.kind === 'human') {
    addLifeEvent(world, c, '✨ 축복의 기운을 받았다');
    if (c.kingdomId) {
      const k = kingdomById(world, c.kingdomId);
      if (k) k.faith = Math.min(100, k.faith + 2);
    }
  }
  addEffect(world, { type: 'bless', x: c.x, y: c.y, radius: 2.2, dur: 1.1, small: true });
  return c;
}

export function curseCreature(world, c) {
  if (!c || c.dead) return { turnedToMurderer: false };
  if (c.kind === 'human' && c.role !== 'murderer' && c.role !== 'hero' && !c.immortal) {
    if (c.kingdomId) {
      const k = kingdomById(world, c.kingdomId);
      if (k && k.kingId === c.id) { k.kingId = 0; }
      if (k) k.faith = Math.max(0, k.faith - 4);
    }
    c.role = 'murderer';
    c.job = 'murderer';
    c.kingdomId = 0;
    c.mood = 0;
    c.blessed = false;
    addLifeEvent(world, c, '💀 저주에 걸려 살인마가 되었다');
    addHistory(world, { type: 'murder', text: `저주에 걸린 '${c.name}'이(가) 살인마로 변했다!`, x: c.x, y: c.y, importance: 'minor' });
    addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 1.4, dur: 0.5, color: '#b33cff' });
    return { turnedToMurderer: true };
  }
  damageCreature(world, c, 30, { cause: 'curse' });
  c.mood = 0;
  addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 1.4, dur: 0.5, color: '#b33cff' });
  return { turnedToMurderer: false };
}

export function makeKing(world, c) {
  if (!c || c.kind !== 'human' || c.dead) return null;
  let k = c.kingdomId ? kingdomById(world, c.kingdomId) : nearestKingdomTo(world, c.x, c.y, 20);
  if (!k) k = createKingdom(world, Math.floor(c.x), Math.floor(c.y), { populateCount: 0 });
  if (k.kingId) {
    const old = findCreature(world, k.kingId);
    if (old && old !== c) {
      old.role = 'citizen'; old.job = 'citizen';
      addLifeEvent(world, old, '👑 왕위에서 물러났다');
      assignBestJob(world, old, k);
    }
  }
  c.kingdomId = k.id;
  c.role = 'king';
  c.job = 'king';
  k.kingId = c.id;
  c.mood = 100;
  addLifeEvent(world, c, `👑 ${k.name}의 왕이 되었다`);
  addHistory(world, { type: 'kingdom', text: `'${c.name}'이(가) ${k.name}의 새 왕이 되었다!`, x: c.x, y: c.y, importance: 'major' });
  addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 2, dur: 0.6, color: '#ffd75e' });
  return k;
}

export function makeRich(world, c, amount = 5000) {
  if (!c || c.dead) return 0;
  c.wealth = Math.max(c.wealth || 0, amount);
  if (c.kind === 'human') addLifeEvent(world, c, '💰 큰 부자가 되었다');
  addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 1.4, dur: 0.5, color: '#ffd75e' });
  return c.wealth;
}

export function makeImmortal(world, c) {
  if (!c || c.dead) return false;
  c.immortal = true;
  c.hp = c.maxHp;
  if (c.kind === 'human') addLifeEvent(world, c, '♾ 불멸의 존재가 되었다');
  addEffect(world, { type: 'bless', x: c.x, y: c.y, radius: 2, dur: 1.1, small: true });
  return true;
}

export function marryCreatures(world, a, b) {
  if (!a || !b || a === b || a.dead || b.dead) return null;
  if (a.kind !== 'human' || b.kind !== 'human') return null;
  if (a.spouseId || b.spouseId) return null;
  if (a.job === 'child' || b.job === 'child') return null;
  if (a.age < 18 || b.age < 18) return null;
  a.spouseId = b.id;
  b.spouseId = a.id;
  addLifeEvent(world, a, `💍 ${b.name}와(과) 결혼했다`);
  addLifeEvent(world, b, `💍 ${a.name}와(과) 결혼했다`);
  addHistory(world, { type: 'family', text: `'${a.name}'와(과) '${b.name}'이(가) 부부가 되었다`, x: a.x, y: a.y, importance: 'minor' });
  addEffect(world, { type: 'hearts', x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, dur: 1.2 });
  return { a, b };
}

export function giveBirth(world, mother, father) {
  if (!mother || !father || mother.dead || father.dead) return null;
  if (mother.kind !== 'human' || father.kind !== 'human') return null;
  const kid = createHuman(world, mother.x, mother.y, {
    age: 0,
    kingdomId: mother.kingdomId || father.kingdomId || 0,
    parentIds: [mother.id, father.id],
    parentTraits: [mother.traits, father.traits],
    parentAttrs: [mother.attrs, father.attrs],
    job: 'child',
    role: 'citizen',
    scatter: 0.4,
    birthNote: `👶 ${mother.name}와(과) ${father.name} 사이에서 태어났다`
  });
  kid.birthYear = world.year || 1;
  mother.childIds.push(kid.id);
  father.childIds.push(kid.id);
  addLifeEvent(world, mother, `👶 ${father.name}와(과)의 아이 '${kid.name}'을(를) 낳았다`);
  addLifeEvent(world, father, `👶 ${mother.name}와(과)의 아이 '${kid.name}'이(가) 태어났다`);
  const k = kid.kingdomId ? kingdomById(world, kid.kingdomId) : null;
  if (k) k.food = Math.max(0, k.food - 2);
  addHistory(world, { type: 'family', text: `'${mother.name}'와(과) '${father.name}'의 아이 '${kid.name}'이(가) 태어났다`, x: kid.x, y: kid.y, importance: 'minor' });
  addEffect(world, { type: 'hearts', x: kid.x, y: kid.y, dur: 1.1 });
  return kid;
}

export function blessArea(world, x, y, radius, opts = {}) {
  const list = creaturesInRadius(world, x, y, radius);
  let count = 0;
  for (const c of list) {
    if (c.kind === 'human') {
      if (c.infected || c.sick) {
        addLifeEvent(world, c, '✨ 기적처럼 병이 나았다');
      }
      c.hp = c.maxHp;
      c.mood = 100;
      c.blessed = true;
      c.sick = false;
      c.infected = false;
      c.infectTimer = 0;
      if (opts.immortal) c.immortal = true;
      if (chance(world, 0.3)) addLifeEvent(world, c, '✨ 축복의 기운을 받았다');
      if (c.kingdomId) {
        const k = kingdomById(world, c.kingdomId);
        if (k) k.faith = Math.min(100, k.faith + (opts.faith ? 0.4 : 0.2));
      }
      count++;
    } else if (c.kind === 'sheep' || c.kind === 'wolf' || c.kind === 'dragon') {
      c.hp = c.maxHp;
      count++;
    }
  }
  return count;
}

/* ─────────────────────────────────────────────
   자율 결혼 · 출산
   ───────────────────────────────────────────── */
export function autoMarryTick(world) {
  const byK = new Map();
  for (const c of world.creatures) {
    if (c.kind !== 'human' || c.spouseId || c.role === 'murderer' || c.job === 'child' || c.age < 18) continue;
    if (!byK.has(c.kingdomId)) byK.set(c.kingdomId, []);
    byK.get(c.kingdomId).push(c);
  }
  let marriages = 0;
  for (const [kid, list] of byK) {
    if (kid === 0 || list.length < 2) continue;
    for (let i = 0; i < list.length; i++) {
      const a = list[i];
      if (a.spouseId) continue;
      for (let j = i + 1; j < list.length; j++) {
        const b = list[j];
        if (b.spouseId || a.gender === b.gender) continue;
        if (dist(a.x, a.y, b.x, b.y) > 14) continue;
        if (!chance(world, 0.45)) continue;
        if (marryCreatures(world, a, b)) { marriages++; break; }
      }
    }
  }
  return marriages;
}

export function autoBirthTick(world) {
  let births = 0;
  for (const c of world.creatures) {
    if (c.kind !== 'human' || !c.spouseId || c.dead) continue;
    if (c.id > c.spouseId) continue; // 부부당 한 번만
    if (c.job === 'child' || c.role === 'murderer') continue;
    const s = findCreature(world, c.spouseId);
    if (!s || s.dead) continue;
    if (c.age < 18 || s.age < 18) continue;
    if (dist(c.x, c.y, s.x, s.y) > 8) continue;
    const k = c.kingdomId ? kingdomById(world, c.kingdomId) : null;
    if (!k) continue;
    if (k.food < 3 && !(world.laws && world.laws.noHunger)) continue;
    const pop = world.stats ? world.stats.pop : world.creatures.length;
    if (pop >= MAX_POP_PER_KINGDOM * Math.max(1, world.kingdoms.length)) continue;
    if (!chance(world, (world.laws && world.laws.turboGrowth) ? 0.11 : 0.05)) continue;
    const mother = c.gender === 'f' ? c : s;
    const father = c.gender === 'f' ? s : c;
    if (giveBirth(world, mother, father)) births++;
  }
  return births;
}

/* ─────────────────────────────────────────────
   행동 (think / act)
   ───────────────────────────────────────────── */
function getKingdomSafe(world, c) {
  return c.kingdomId ? kingdomById(world, c.kingdomId) : null;
}

function isEnemyKingdom(k, otherKingdomId) {
  if (!k || !otherKingdomId) return false;
  return (k.relations[otherKingdomId] ?? 0) <= WAR_THRESHOLD;
}

export function isHostileMonster(o) {
  return o.kind === 'zombie' || o.kind === 'skeleton' || o.kind === 'demon' || o.kind === 'golem' ||
    o.kind === 'ufo' || o.kind === 'kraken' || o.kind === 'dragon' || o.kind === 'wolf';
}

function nearestHostileToHuman(world, c, radius) {
  const k = getKingdomSafe(world, c);
  return nearestCreature(world, c.x, c.y, radius, (o) => {
    if (o.id === c.id) return false;
    if (isHostileMonster(o)) return true;
    if (o.kind === 'human' && o.role === 'murderer' && c.role !== 'murderer') return true;
    if (o.kind === 'human' && c.role !== 'murderer' && k && o.kingdomId && isEnemyKingdom(k, o.kingdomId)) return true;
    return false;
  });
}

function nearestPursuer(world, c, radius) {
  return nearestCreature(world, c.x, c.y, radius, (o) =>
    o.id !== c.id && o.kind === 'human' &&
    (o.role === 'hero' || o.role === 'guard' || o.role === 'soldier' || o.role === 'king')
  );
}

function findHeroTarget(world, c, radius) {
  return nearestCreature(world, c.x, c.y, radius, (o) =>
    o.id !== c.id && (isHostileMonster(o) || (o.kind === 'human' && o.role === 'murderer'))
  );
}

function findMurderVictim(world, c, radius) {
  return nearestCreature(world, c.x, c.y, radius, (o) =>
    o.kind === 'human' && o.id !== c.id && o.role !== 'murderer' && o.role !== 'hero' && o.job !== 'child' &&
    o.role !== 'soldier' && o.role !== 'guard'
  ) || nearestCreature(world, c.x, c.y, radius * 0.6, (o) =>
    o.kind === 'human' && o.id !== c.id && o.role !== 'murderer' && o.role !== 'hero' && o.job !== 'child'
  );
}

function nearestMilitaryTarget(world, c, radius, enemyIds) {
  return nearestCreature(world, c.x, c.y, radius, (o) => {
    if (o.id === c.id) return false;
    if (isHostileMonster(o)) return true;
    if (o.kind === 'human' && o.role === 'murderer') return true;
    if (o.kind === 'human' && o.kingdomId && enemyIds.includes(o.kingdomId)) return true;
    return false;
  });
}

function findOwnBuildingById(world, id) {
  if (!id) return null;
  if (world._buildingById) return world._buildingById.get(id) || null;
  return world.buildings.find((b) => b.id === id) || null;
}

function pickFarmerTarget(world, c, k) {
  let best = null, bestD = 999;
  for (const bid of k.buildingIds) {
    const b = findOwnBuildingById(world, bid);
    if (!b || b.type !== 'farm' || b.progress < 1) continue;
    const d = dist(c.x, c.y, b.x, b.y);
    if (d < bestD) { bestD = d; best = b; }
  }
  if (best) {
    c.targetX = best.x + 0.5 + rand(world, -0.9, 0.9);
    c.targetY = best.y + 0.5 + rand(world, -0.9, 0.9);
    c.workTimer = 0;
    c.state = 'work';
    c.stateTimer = 9;
    return true;
  }
  // 농지 타일 탐색
  for (let i = 0; i < 60; i++) {
    const tx = Math.floor(c.x + rand(world, -14, 14));
    const ty = Math.floor(c.y + rand(world, -14, 14));
    if (!inBounds(world, tx, ty)) continue;
    const j = ty * world.width + tx;
    if (world.tiles[j] === TILE.FARM && world.owner[j] === k.id) {
      c.targetX = tx + 0.5; c.targetY = ty + 0.5; c.workTimer = 0;
      c.state = 'work'; c.stateTimer = 6;
      return true;
    }
  }
  return false;
}

function pickWoodTarget(world, c, k) {
  const ox = k ? k.capitalX : c.x, oy = k ? k.capitalY : c.y;
  for (let i = 0; i < 110; i++) {
    const tx = Math.floor(ox + rand(world, -14, 14));
    const ty = Math.floor(oy + rand(world, -11, 11));
    if (!inBounds(world, tx, ty)) continue;
    const j = ty * world.width + tx;
    if (world.tiles[j] !== TILE.FOREST) continue;
    const own = world.owner[j];
    if (own !== 0 && (!k || own !== k.id)) continue;
    if (world.occupied[j]) continue;
    c.targetX = tx; c.targetY = ty;
    c.workTimer = 0;
    c.state = 'work';
    c.stateTimer = 16;
    return true;
  }
  return false;
}

function pickBuildTarget(world, c, k) {
  let best = null, bestD = 999;
  for (const bid of k.buildingIds) {
    const b = findOwnBuildingById(world, bid);
    if (!b || b.progress >= 1) continue;
    const d = dist(c.x, c.y, b.x, b.y);
    if (d < bestD) { bestD = d; best = b; }
  }
  if (!best) return false;
  c.targetBuildingId = best.id;
  c.targetX = best.x + 0.5;
  c.targetY = best.y + 0.5;
  c.workTimer = 0;
  c.state = 'work';
  c.stateTimer = 18;
  return true;
}

function pickMerchantTarget(world, c, k) {
  const ids = k.buildingIds;
  if (!ids.length) return false;
  for (let i = 0; i < 6; i++) {
    const b = findOwnBuildingById(world, ids[Math.floor(nextRandom(world) * ids.length)]);
    if (!b) continue;
    c.targetX = b.x + 0.5 + rand(world, -1.2, 1.2);
    c.targetY = b.y + 0.5 + rand(world, -1.2, 1.2);
    c.workTimer = 0;
    c.state = 'work';
    c.stateTimer = 9;
    return true;
  }
  return false;
}

function thinkHuman(world, c, k) {
  c.state = c.state === 'wander' ? 'idle' : c.state;
  if (c.job === 'child') { startWander(world, c, k, 4); return; }

  const hostile = nearestHostileToHuman(world, c, 7.5);
  if (hostile) {
    if (c.role === 'hero' || c.role === 'soldier' || c.role === 'guard') {
      c.targetId = hostile.id; c.state = 'fight'; return;
    }
    c.state = 'flee'; c.stateTimer = 1.8;
    c.fleeFromX = hostile.x; c.fleeFromY = hostile.y;
    return;
  }

  if (c.role === 'hero') {
    const t = findHeroTarget(world, c, 28);
    if (t) { c.targetId = t.id; c.state = 'fight'; return; }
    startWander(world, c, k, 9); return;
  }
  if (c.role === 'murderer') {
    if (world.laws && world.laws.friendlyMonsters) { startWander(world, c, null, 8); return; }
    const pursuer = nearestPursuer(world, c, 4.5);
    if (pursuer) {
      c.state = 'flee'; c.stateTimer = 1.4;
      c.fleeFromX = pursuer.x; c.fleeFromY = pursuer.y;
      return;
    }
    const v = findMurderVictim(world, c, 30);
    if (v) { c.targetId = v.id; c.state = 'hunt'; return; }
    startWander(world, c, null, 8); return;
  }
  if (c.role === 'king' || c.role === 'priest' || c.role === 'scholar') {
    c.state = 'home'; c.stateTimer = 0; return;
  }
  if (c.role === 'soldier' || c.role === 'guard') {
    const enemyIds = k ? Object.keys(k.relations).filter((id) => k.relations[id] <= WAR_THRESHOLD).map(Number) : [];
    const t = nearestMilitaryTarget(world, c, 15, c.role === 'soldier' ? enemyIds : (enemyIds.length ? enemyIds : []));
    if (t) { c.targetId = t.id; c.state = 'fight'; c.attackBuildingId = 0; return; }
    if (enemyIds.length && c.role === 'soldier') {
      let bestB = null, bestD = 46;
      for (const b of world.buildings) {
        if (!enemyIds.includes(b.kingdomId)) continue;
        const d = dist(c.x, c.y, b.x, b.y);
        if (d < bestD) { bestD = d; bestB = b; }
      }
      if (bestB) {
        c.attackBuildingId = bestB.id;
        c.patrolX = bestB.x + 0.5; c.patrolY = bestB.y + 0.5;
        c.state = 'patrol'; c.stateTimer = 12; c.thinkTimer = 2;
        return;
      }
    }
    c.attackBuildingId = 0;
    const bx = k ? k.capitalX : c.x, by = k ? k.capitalY : c.y;
    const a = nextRandom(world) * Math.PI * 2, r = 3 + nextRandom(world) * 7;
    c.patrolX = bx + 0.5 + Math.cos(a) * r;
    c.patrolY = by + 0.5 + Math.sin(a) * r;
    c.state = 'patrol'; c.stateTimer = 5 + nextRandom(world) * 3;
    return;
  }

  // 일반 시민 (직업별) — 이미 작업 중인 목표는 유지
  if (!k) { startWander(world, c, null, 5); return; }
  if (c.state === 'work' && c.stateTimer > 0) {
    if (c.job === 'woodcutter') {
      if (tileAt(world, Math.floor(c.targetX), Math.floor(c.targetY)) === TILE.FOREST) return;
    } else if (c.job === 'farmer' || c.job === 'merchant') {
      return;
    } else if (c.job === 'builder') {
      const b = findOwnBuildingById(world, c.targetBuildingId);
      if (b && b.progress < 1) return;
    }
  }
  if (c.job === 'farmer') {
    if (pickFarmerTarget(world, c, k)) return;
    c.job = 'woodcutter';
  }
  if (c.job === 'woodcutter') {
    if (pickWoodTarget(world, c, k)) return;
    if (Math.hypot(c.x - (k.capitalX + 0.5), c.y - (k.capitalY + 0.5)) > 18) {
      c.targetX = k.capitalX + 0.5; c.targetY = k.capitalY + 0.5;
      c.state = 'wander'; c.stateTimer = 8;
      return;
    }
    startWander(world, c, k, 6); return;
  }
  if (c.job === 'builder') {
    if (pickBuildTarget(world, c, k)) return;
    if (pickWoodTarget(world, c, k)) return;
    startWander(world, c, k, 5); return;
  }
  if (c.job === 'merchant') {
    if (pickMerchantTarget(world, c, k)) return;
    startWander(world, c, k, 5); return;
  }
  if (c.job === 'soldier' || c.job === 'guard') { /* 위에서 처리 */ return; }
  assignBestJob(world, c, k);
  startWander(world, c, k, 4);
}

function growFarmAt(world, tx, ty) {
  const bx = Math.floor(tx), by = Math.floor(ty);
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const x = bx + dx, y = by + dy;
      if (!inBounds(world, x, y)) continue;
      const i = y * world.width + x;
      if (world.tiles[i] !== TILE.FARM) continue;
      const prev = world.growth[i];
      world.growth[i] = Math.min(255, prev + 26);
      if (world.growth[i] !== prev && world.dirtyTiles) world.dirtyTiles.add(i);
    }
  }
}

function actHuman(world, c, k, dt) {
  const t = c.targetId ? findCreature(world, c.targetId) : null;
  if (c.targetId && (!t || t.dead)) c.targetId = 0;

  switch (c.state) {
    case 'flee': {
      c.stateTimer -= dt;
      const fx = c.fleeFromX !== undefined ? c.fleeFromX : c.x - 1;
      const fy = c.fleeFromY !== undefined ? c.fleeFromY : c.y;
      const dx = c.x - fx, dy = c.y - fy;
      const d = Math.hypot(dx, dy) || 1;
      moveToward(world, c, c.x + (dx / d) * 6, c.y + (dy / d) * 6, CREATURE_BASE.human.speed * 1.28, dt);
      if (c.stateTimer <= 0) { c.state = 'idle'; c.thinkTimer = 0; }
      return;
    }
    case 'fight': {
      if (!t) { c.state = 'idle'; c.thinkTimer = 0; return; }
      const d = Math.hypot(t.x - c.x, t.y - c.y);
      if (c.role === 'hero') {
        if (d > 7.5) moveToward(world, c, t.x, t.y, 2.85, dt);
        else if (d < 3.2) moveToward(world, c, c.x * 2 - t.x, c.y * 2 - t.y, 2.1, dt);
        else { c.moving = false; c.facing = Math.atan2(t.y - c.y, t.x - c.x); }
        if (d <= 10.5 && c.attackCooldown <= 0) {
          c.attackCooldown = 0.85;
          shootProjectile(world, c, 'spear', t.x, t.y, { damage: 28, speed: 20, targetId: t.id });
          addEffect(world, { type: 'muzzle', x: c.x, y: c.y, dur: 0.12, color: '#ffd75e' });
          emitSfx(world, 'arrow');
        }
        return;
      }
      if (c.role === 'soldier' || c.role === 'guard') {
        if (d > 1.05) moveToward(world, c, t.x, t.y, CREATURE_BASE.human.speed * (c.role === 'soldier' ? 1.12 : 1.02), dt);
        else { c.moving = false; c.facing = Math.atan2(t.y - c.y, t.x - c.x); }
        if (c.attackCooldown <= 0) {
          if (d <= 1.15) {
            c.attackCooldown = 0.8;
            const dmg = c.role === 'guard' ? 12 : 10;
            addEffect(world, { type: 'slash', x: (c.x + t.x) / 2, y: (c.y + t.y) / 2, angle: Math.atan2(t.y - c.y, t.x - c.x), dur: 0.18 });
            emitSfx(world, 'sword');
            const victimName = c.role === 'hero' ? `영웅 ${c.name}` : null;
            damageCreature(world, t, dmg, { sourceId: c.id, cause: c.role === 'guard' ? 'guard' : 'war', sourceName: victimName });
          } else if (d <= 6.5) {
            c.attackCooldown = 1.25;
            shootProjectile(world, c, 'arrow', t.x, t.y, { damage: 7, speed: 15, targetId: t.id });
            emitSfx(world, 'arrow');
          }
        }
        return;
      }
      if (c.role === 'king') {
        c.state = 'flee'; c.stateTimer = 2.2; c.fleeFromX = t.x; c.fleeFromY = t.y; return;
      }
      moveToward(world, c, t.x, t.y, 2.0, dt);
      if (d <= 0.95 && c.attackCooldown <= 0) {
        c.attackCooldown = 1.0;
        damageCreature(world, t, 4, { sourceId: c.id, cause: 'brawl' });
        addEffect(world, { type: 'slash', x: (c.x + t.x) / 2, y: (c.y + t.y) / 2, angle: Math.atan2(t.y - c.y, t.x - c.x), dur: 0.15 });
      }
      return;
    }
    case 'hunt': {
      if (!t) { c.state = 'idle'; c.thinkTimer = 0; return; }
      const d = Math.hypot(t.x - c.x, t.y - c.y);
      if (d > 0.85) moveToward(world, c, t.x, t.y, 2.15, dt);
      else {
        c.moving = false; c.facing = Math.atan2(t.y - c.y, t.x - c.x);
        if (c.attackCooldown <= 0) {
          c.attackCooldown = 0.75;
          addEffect(world, { type: 'slash', x: (c.x + t.x) / 2, y: (c.y + t.y) / 2, angle: Math.atan2(t.y - c.y, t.x - c.x), dur: 0.18, color: '#ff4d4d' });
          emitSfx(world, 'sword');
          damageCreature(world, t, 15, { sourceId: c.id, cause: 'murder', killer: c });
          if (t.dead) { c.targetId = 0; c.state = 'idle'; c.thinkTimer = 0; }
        }
      }
      return;
    }
    case 'work': {
      if (c.job === 'farmer') {
        const d = moveToward(world, c, c.targetX, c.targetY, 2.1, dt);
        if (d < 0.55) {
          c.moving = false; c.workTimer += dt;
          c.facing = Math.sin(world.simSeconds * 3 + c.variant) > 0 ? 0 : Math.PI;
          if (c.workTimer >= 1.0) {
            c.workTimer = 0;
            if (k) k.food = Math.min(999, k.food + 1.2 * (world.laws && world.laws.noHunger ? 2 : 1));
            growFarmAt(world, c.targetX, c.targetY);
            c.mood = clamp(c.mood + 0.4, 0, 100);
            if (c.isPlayer) grantXp(world, c, 6, 'work');
          }
        }
        c.stateTimer -= dt;
        if (c.stateTimer <= 0) { c.state = 'idle'; c.thinkTimer = 0; }
        return;
      }
      if (c.job === 'woodcutter') {
        const d = moveToward(world, c, c.targetX + 0.5, c.targetY + 0.5, 2.1, dt);
        if (d < 0.55) {
          c.moving = false; c.workTimer += dt;
          c.facing = Math.sin(world.simSeconds * 10 + c.variant) > 0 ? 0 : Math.PI;
          if (c.workTimer >= 1.0) {
            c.workTimer = 0;
            if (tileAt(world, Math.floor(c.targetX), Math.floor(c.targetY)) === TILE.FOREST) {
              setTile(world, Math.floor(c.targetX), Math.floor(c.targetY), TILE.GRASS);
              if (k) k.wood = Math.min(999, k.wood + 2 + (c.species === 'dwarf' ? 1 : 0));
              addEffect(world, { type: 'chips', x: c.targetX + 0.5, y: c.targetY + 0.5, dur: 0.5 });
            }
            c.state = 'idle'; c.thinkTimer = 0;
          }
        }
        c.stateTimer -= dt;
        if (c.stateTimer <= 0) { c.state = 'idle'; c.thinkTimer = 0; }
        return;
      }
      if (c.job === 'builder') {
        const d = moveToward(world, c, c.targetX, c.targetY, 2.15, dt);
        if (d < 0.95) {
          c.moving = false; c.workTimer += dt;
          const b = findOwnBuildingById(world, c.targetBuildingId);
          if (b && b.progress < 1 && !b.destroyed) {
            const rate = 0.085 * (c.traits.includes('근면한') ? 1.35 : 1) * (world.laws && world.laws.turboGrowth ? 2 : 1);
            b.progress = Math.min(1, b.progress + dt * rate);
            if (c.workTimer >= 0.55) {
              c.workTimer = 0;
              addEffect(world, { type: 'chips', x: b.x, y: b.y, dur: 0.4 });
            }
            if (b.progress >= 1) {
              completeBuilding(world, b);
              c.state = 'idle'; c.thinkTimer = 0;
            }
          } else { c.state = 'idle'; c.thinkTimer = 0; }
        }
        return;
      }
      if (c.job === 'merchant') {
        const d = moveToward(world, c, c.targetX, c.targetY, 1.95, dt);
        if (d < 0.5) {
          c.moving = false;
          c.workTimer += dt;
          if (c.workTimer >= 2.0) {
            c.workTimer = 0; c.wealth += 3;
            if (k) k.gold = Math.min(999, k.gold + 1.5);
            c.state = 'idle'; c.thinkTimer = 0;
          }
        }
        c.stateTimer -= dt;
        if (c.stateTimer <= 0) { c.state = 'idle'; c.thinkTimer = 0; }
        return;
      }
      wanderStep(world, c, dt, k);
      return;
    }
    case 'home': {
      if (c.role === 'priest') {
        c.workTimer += dt;
        if (c.workTimer >= 3.2) {
          c.workTimer = 0;
          blessArea(world, c.x, c.y, 4.5, { faith: true });
          if (k) k.faith = Math.min(100, k.faith + 2);
          addLifeEvent(world, c, '🙏 주변 사람들을 축복했다', 0.22);
          addEffect(world, { type: 'bless', x: c.x, y: c.y, radius: 4.5, dur: 1.6, small: true });
        }
      } else if (c.role === 'scholar') {
        c.workTimer += dt;
        if (c.workTimer >= 2.2) {
          c.workTimer = 0;
          if (k) {
            const gain = 6 * (c.traits.includes('지혜로운') ? 1.4 : 1) * (world.laws && world.laws.turboGrowth ? 2 : 1);
            addTechProgress(world, k, gain);
            c.mood = clamp(c.mood + 0.5, 0, 100);
            addLifeEvent(world, c, '🎓 연구에 몰두했다', 0.06);
          }
        }
      } else if (c.role === 'king') {
        c.workTimer += dt;
        if (c.workTimer >= 5.0) {
          c.workTimer = 0;
          if (k) { k.faith = Math.min(100, k.faith + 0.8); k.food = Math.min(999, k.food + 1); }
        }
      }
      if (k) {
        const hx = k.capitalX + 0.5, hy = k.capitalY + 0.5;
        const dh = Math.hypot(hx - c.x, hy - c.y);
        if (dh > 4.0) moveToward(world, c, hx, hy, 2.0, dt);
        else if (c.stateTimer <= 0) {
          c.stateTimer = 2.5 + (c.variant % 5);
          const a = nextRandom(world) * Math.PI * 2, r = 1 + nextRandom(world) * 3.2;
          c.targetX = hx + Math.cos(a) * r; c.targetY = hy + Math.sin(a) * r;
          c.moving = false;
        } else {
          c.stateTimer -= dt;
          moveToward(world, c, c.targetX, c.targetY, 1.5, dt);
        }
      } else wanderStep(world, c, dt, k);
      return;
    }
    case 'patrol': {
      c.stateTimer -= dt;
      if (c.attackBuildingId) {
        const b = findOwnBuildingById(world, c.attackBuildingId);
        if (!b || b.destroyed || b.hp <= 0) { c.attackBuildingId = 0; c.thinkTimer = 0; return; }
        const d = Math.hypot(b.x - c.x, b.y - c.y);
        if (d > (b.size ? Math.max(b.size * 0.5, 1.1) : 1.2)) {
          moveToward(world, c, b.x + 0.5, b.y + 0.5, 2.2, dt);
        } else {
          c.moving = false;
          c.facing = Math.atan2(b.y - c.y, b.x - c.x);
          if (c.attackCooldown <= 0) {
            c.attackCooldown = 0.85;
            addEffect(world, { type: 'slash', x: (c.x + b.x) / 2, y: (c.y + b.y) / 2, angle: c.facing, dur: 0.18 });
            emitSfx(world, 'sword');
            damageBuilding(world, b, 9, { cause: 'war', attacker: c });
          }
        }
        if (c.stateTimer <= 0) { c.stateTimer = 4; }
        return;
      }
      if (c.patrolX !== undefined) {
        const d = moveToward(world, c, c.patrolX, c.patrolY, 1.95, dt);
        if (d < 0.5 || c.stateTimer <= 0) { c.state = 'idle'; c.thinkTimer = 0; }
      } else { c.state = 'idle'; c.thinkTimer = 0; }
      return;
    }
    default: {
      if (c.role === 'hero' || c.role === 'murderer') { wanderStep(world, c, dt, k); return; }
      if (c.role === 'priest' || c.role === 'scholar' || c.role === 'king') { c.state = 'home'; return; }
      if (c.role === 'soldier' || c.role === 'guard') { wanderStep(world, c, dt, k); return; }
      wanderStep(world, c, dt, k);
    }
  }
}

function stepHuman(world, c, dt) {
  c.attackCooldown = Math.max(0, c.attackCooldown - dt);
  c.recoil = Math.max(0, c.recoil - dt);

  // 나이 · 노화
  c.age = (world.timeDays - c.birthDay) / 365;
  if (c.age >= 18 && c.job === 'child') {
    c.job = 'citizen';
    addLifeEvent(world, c, '🎉 성인이 되었다');
    const k = getKingdomSafe(world, c);
    if (k) assignBestJob(world, c, k);
  }
  if (c.age > c.lifespan && !c.immortal && !(world.laws && world.laws.allImmortal) && chance(world, dt * (0.22 + (c.age - c.lifespan) * 0.04))) {
    killCreature(world, c, 'oldAge');
    return;
  }

  // 병 · 회복
  if (c.sick) {
    if (!c.immortal) {
      c.hp -= dt * 2.2;
      if (c.hp <= 0) { killCreature(world, c, 'plague'); return; }
    }
  } else if (c.hp < c.maxHp) {
    c.hp = Math.min(c.maxHp, c.hp + dt * 1.3);
  }
  if (c.infected) {
    c.infectTimer -= dt;
    if (c.infectTimer <= 0) { turnToZombie(world, c); return; }
  }
  if (c.burnTimer > 0) {
    c.burnTimer -= dt;
    if (!c.immortal) {
      c.hp -= dt * 8;
      if (c.hp <= 0) { killCreature(world, c, 'fire'); return; }
    }
  }

  if (world.player && world.player.active && world.player.creatureId === c.id) {
    c.isPlayer = true;
    return;
  }
  c.isPlayer = false;

  if (c.liftTimer > 0) return; // 토네이도에 휩쓸린 중

  // 동료: 영입한 주인의 뒤를 따라다니며 함께 싸운다
  if (c.companionOf) {
    const leader = findCreature(world, c.companionOf);
    if (!leader || leader.dead) { c.companionOf = 0; }
    else if (!(world.player && world.player.active && world.player.creatureId === leader.id)) {
      const d = Math.hypot(leader.x - c.x, leader.y - c.y);
      if (d > 2.4) { moveToward(world, c, leader.x, leader.y, (c.speed || 2.15) * 1.05, dt); return; }
    } else {
      // 플레이어의 동료: 주인 곁에서 대기하며 적을 쫓는다
      const d = Math.hypot(leader.x - c.x, leader.y - c.y);
      c.attackCooldown = Math.max(0, c.attackCooldown - dt);
      const foe = nearestCreature(world, c.x, c.y, 6, (o) => o.id !== c.id && (isHostileMonster(o) || (o.kind === 'human' && o.role === 'murderer')));
      if (foe) {
        const fd = Math.hypot(foe.x - c.x, foe.y - c.y);
        if (fd > 1.0) moveToward(world, c, foe.x, foe.y, (c.speed || 2.15) * 1.1, dt);
        else if (c.attackCooldown <= 0) {
          c.attackCooldown = 0.8;
          damageCreature(world, foe, 12 * attackMul(c), { sourceId: c.id, cause: 'companion' });
          addEffect(world, { type: 'slash', x: (c.x + foe.x) / 2, y: (c.y + foe.y) / 2, angle: Math.atan2(foe.y - c.y, foe.x - c.x), dur: 0.16 });
        }
      } else if (d > 2.2) moveToward(world, c, leader.x, leader.y, (c.speed || 2.15), dt);
      else c.moving = false;
      return;
    }
  }
  const k = getKingdomSafe(world, c);
  c.thinkTimer -= dt;
  if (c.thinkTimer <= 0) {
    c.thinkTimer = 0.34 + (c.variant % 60) * 0.004;
    thinkHuman(world, c, k);
  }
  actHuman(world, c, k, dt);
}

/* ── 좀비 ── */
function stepZombie(world, c, dt) {
  c.attackCooldown = Math.max(0, c.attackCooldown - dt);
  if (c.liftTimer > 0) return;
  if (c.burnTimer > 0) {
    c.burnTimer -= dt;
    c.hp -= dt * 8;
    if (c.hp <= 0) { killCreature(world, c, 'fire'); return; }
  }
  if (world.laws && world.laws.friendlyMonsters) { if (c.state !== 'wander') startWander(world, c, null, 9); wanderStep(world, c, dt, null); return; }
  c.thinkTimer -= dt;
  if (c.thinkTimer <= 0) {
    c.thinkTimer = 0.42 + (c.variant % 50) * 0.005;
    const t = nearestCreature(world, c.x, c.y, 18, (o) => o.kind === 'human' && !o.dead);
    if (t) { c.targetId = t.id; c.state = 'hunt'; }
    else { c.targetId = 0; if (c.state !== 'wander') startWander(world, c, null, 9); }
  }
  const t = c.targetId ? findCreature(world, c.targetId) : null;
  if (t && !t.dead && t.kind === 'human') {
    if (t.infected) { /* 이미 감염된 먹잇감보다 다른 인간 탐색 */ }
    const d = Math.hypot(t.x - c.x, t.y - c.y);
    if (d > 0.85) {
      moveToward(world, c, t.x, t.y, CREATURE_BASE.zombie.speed, dt);
    } else {
      c.moving = false;
      c.facing = Math.atan2(t.y - c.y, t.x - c.x);
      if (c.attackCooldown <= 0) {
        c.attackCooldown = 0.95;
        zombieBite(world, c, t);
      }
    }
    return;
  }
  wanderStep(world, c, dt, null);
}

/* ── 양 ── */
function stepSheep(world, c, dt) {
  if (c.liftTimer > 0) return;
  c.thinkTimer -= dt;
  if (c.thinkTimer <= 0) {
    c.thinkTimer = 0.55 + (c.variant % 40) * 0.006;
    const w = nearestCreature(world, c.x, c.y, 4.5, (o) => o.kind === 'wolf' || o.kind === 'dragon');
    if (w) {
      c.state = 'flee'; c.stateTimer = 1.4;
      c.fleeFromX = w.x; c.fleeFromY = w.y;
    } else {
      if (c.state === 'flee') c.state = 'idle';
      if (c.state !== 'wander') startWander(world, c, null, 5);
      const sheepCount = world.stats ? world.stats.sheep : 0;
      if (sheepCount < 60 && chance(world, 0.025)) {
        const kid = spawnSheep(world, c.x + rand(world, -0.8, 0.8), c.y + rand(world, -0.8, 0.8));
        kid.age = 0;
      }
    }
  }
  if (c.state === 'flee') {
    c.stateTimer -= dt;
    const fx = c.fleeFromX !== undefined ? c.fleeFromX : c.x - 1;
    const fy = c.fleeFromY !== undefined ? c.fleeFromY : c.y;
    const dx = c.x - fx, dy = c.y - fy;
    const d = Math.hypot(dx, dy) || 1;
    moveToward(world, c, c.x + (dx / d) * 5, c.y + (dy / d) * 5, 1.85, dt);
    if (c.stateTimer <= 0) { c.state = 'idle'; c.thinkTimer = 0; }
  } else {
    wanderStep(world, c, dt, null);
    // 풀을 뜯는 여유
    if (!c.moving && c.state === 'idle') c.animPhase += dt * 1.4;
  }
}

/* ── 늑대 ── */
function stepWolf(world, c, dt) {
  c.attackCooldown = Math.max(0, c.attackCooldown - dt);
  if (c.liftTimer > 0) return;
  if (c.burnTimer > 0) {
    c.burnTimer -= dt; c.hp -= dt * 8;
    if (c.hp <= 0) { killCreature(world, c, 'fire'); return; }
  }
  c.thinkTimer -= dt;
  if (c.thinkTimer <= 0) {
    c.thinkTimer = 0.45;
    const sheep = nearestCreature(world, c.x, c.y, 14, (o) => o.kind === 'sheep');
    const human = (world.laws && world.laws.friendlyMonsters) ? null : nearestCreature(world, c.x, c.y, 9, (o) => o.kind === 'human' && o.role !== 'hero' && o.role !== 'soldier' && o.role !== 'guard');
    const t = sheep || human;
    if (t) { c.targetId = t.id; c.state = 'hunt'; }
    else { c.targetId = 0; if (c.state !== 'wander') startWander(world, c, null, 8); }
  }
  const t = c.targetId ? findCreature(world, c.targetId) : null;
  if (t && !t.dead) {
    const d = Math.hypot(t.x - c.x, t.y - c.y);
    if (d > 0.85) moveToward(world, c, t.x, t.y, CREATURE_BASE.wolf.speed, dt);
    else {
      c.moving = false; c.facing = Math.atan2(t.y - c.y, t.x - c.x);
      if (c.attackCooldown <= 0) {
        c.attackCooldown = 0.9;
        addEffect(world, { type: 'slash', x: (c.x + t.x) / 2, y: (c.y + t.y) / 2, angle: c.facing, dur: 0.15, color: '#d9d9d9' });
        emitSfx(world, 'bite');
        const killed = damageCreature(world, t, 16, { sourceId: c.id, cause: 'wolf' });
        if (killed) {
          if (t.kind === 'sheep') c.hp = Math.min(c.maxHp, c.hp + 12);
          c.targetId = 0; c.state = 'idle'; c.thinkTimer = 0;
        }
      }
    }
    return;
  }
  wanderStep(world, c, dt, null);
}

/* ── 드래곤 ── */
function dragonBreathTick(world, c, angle) {
  const ca = Math.cos(angle), sa = Math.sin(angle);
  // 불길이 뻗는 원뿔: 1.5 ~ 6.5 타일
  for (let d = 1.5; d <= 6.5; d += 0.6) {
    const fx = c.x + ca * d, fy = c.y + sa * d;
    if (!inBounds(world, Math.floor(fx), Math.floor(fy))) continue;
    if (chance(world, 0.72)) igniteTile(world, Math.floor(fx), Math.floor(fy), 5);
  }
  // 생물 피해
  const list = creaturesInRadius(world, c.x, c.y, 7);
  for (const o of list) {
    if (o.id === c.id || o.dead || o.kind === 'dragon') continue;
    const dx = o.x - c.x, dy = o.y - c.y;
    const dd = Math.hypot(dx, dy);
    if (dd > 6.8) continue;
    let da = Math.atan2(dy, dx) - angle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    if (Math.abs(da) > 0.48) continue;
    damageCreature(world, o, 14, { sourceId: c.id, cause: 'dragon', burn: 1.6 });
  }
  // 건물 피해
  for (const b of world.buildings) {
    if (b.destroyed) continue;
    const dx = b.x - c.x, dy = b.y - c.y;
    const dd = Math.hypot(dx, dy);
    if (dd > 7.2) continue;
    let da = Math.atan2(dy, dx) - angle;
    while (da > Math.PI) da -= Math.PI * 2;
    while (da < -Math.PI) da += Math.PI * 2;
    if (Math.abs(da) > 0.52 && dd > 1.8) continue;
    // 외곽 타일 불 붙이기
    for (const t of buildingTiles(b)) {
      if (chance(world, 0.5)) igniteTile(world, t.x, t.y, 5);
    }
    damageBuilding(world, b, 12, { cause: 'dragon', attacker: c });
  }
}

function buildingTiles(b) {
  const s = b.size || 1;
  const out = [];
  const x0 = Math.floor(b.x - (s - 1) / 2), y0 = Math.floor(b.y - (s - 1) / 2);
  for (let dy = 0; dy < s; dy++) for (let dx = 0; dx < s; dx++) out.push({ x: x0 + dx, y: y0 + dy });
  return out;
}

function stepDragon(world, c, dt) {
  c.wingPhase += dt * 9;
  if (world.laws && world.laws.friendlyMonsters) { if (c.state !== 'wander') { c.state = 'wander'; } c.thinkTimer -= dt; if (c.thinkTimer <= 0) { c.thinkTimer = 2.2; const land = randomLandTile(world, c.x, c.y, 18); c.targetX = land.x + 0.5; c.targetY = land.y + 0.5; } moveToward(world, c, c.targetX, c.targetY, CREATURE_BASE.dragon.speed * 0.7, dt); return; }
  if (c.breathing) {
    c.breathTimer -= dt;
    c.breathTick -= dt;
    // 드래곤은 호버
    c.moving = false;
    if (c.breathTick <= 0) {
      c.breathTick = 0.2;
      dragonBreathTick(world, c, c.breathAngle);
    }
    if (c.breathTimer <= 0) {
      c.breathing = false;
      c.breathCooldown = 3.4;
    }
    return;
  }
  c.breathCooldown = Math.max(0, c.breathCooldown - dt);
  c.thinkTimer -= dt;
  if (c.thinkTimer <= 0) {
    c.thinkTimer = 0.55;
    let bestB = null, bestD = 70;
    for (const b of world.buildings) {
      if (b.destroyed) continue;
      const d = dist(c.x, c.y, b.x, b.y);
      if (d < bestD) { bestD = d; bestB = b; }
    }
    if (bestB) {
      c.targetBuildingId = bestB.id;
      c.targetX = bestB.x + 0.5; c.targetY = bestB.y + 0.5;
      c.targetId = 0;
    } else {
      const h = nearestCreature(world, c.x, c.y, 55, (o) => o.kind === 'human');
      if (h) { c.targetId = h.id; c.targetX = h.x; c.targetY = h.y; c.targetBuildingId = 0; }
      else {
        if (c.targetX === undefined || Math.hypot(c.targetX - c.x, c.targetY - c.y) < 2) {
          const land = randomLandTile(world, c.x, c.y, 25);
          c.targetX = land.x + 0.5; c.targetY = land.y + 0.5;
        }
      }
    }
  }
  const target = c.targetBuildingId ? findOwnBuildingById(world, c.targetBuildingId) : null;
  const tx = target && !target.destroyed ? target.x + 0.5 : c.targetX;
  const ty = target && !target.destroyed ? target.y + 0.5 : c.targetY;
  if (target && target.destroyed) { c.targetBuildingId = 0; c.thinkTimer = 0; }
  const d = Math.hypot(tx - c.x, ty - c.y);
  if (d <= 5.2 && c.breathCooldown <= 0) {
    c.breathAngle = Math.atan2(ty - c.y, tx - c.x);
    c.facing = c.breathAngle;
    c.breathing = true;
    c.breathTimer = 0.9;
    c.breathTick = 0;
    addEffect(world, { type: 'breath', x: c.x, y: c.y, angle: c.breathAngle, dur: 0.9, ownerId: c.id });
    emitSfx(world, 'roar');
    if (chance(world, 0.5)) emitSfx(world, 'fire');
    return;
  }
  if (d > 2.2) {
    moveToward(world, c, tx, ty, CREATURE_BASE.dragon.speed, dt);
  } else {
    c.moving = false;
  }
}

/* ── 해골 군단 (언데드) ── */
function stepSkeleton(world, c, dt) {
  c.attackCooldown = Math.max(0, c.attackCooldown - dt);
  if (world.laws && world.laws.friendlyMonsters) { if (c.state !== 'wander') startWander(world, c, null, 9); wanderStep(world, c, dt, null); return; }
  c.thinkTimer -= dt;
  if (c.thinkTimer <= 0) {
    c.thinkTimer = 0.5;
    const t = nearestCreature(world, c.x, c.y, 16, (o) => o.kind === 'human' && !o.dead && o.role !== 'murderer');
    if (t) { c.targetId = t.id; c.state = 'hunt'; } else { c.targetId = 0; if (c.state !== 'wander') startWander(world, c, null, 8); }
  }
  const t = c.targetId ? findCreature(world, c.targetId) : null;
  if (t && !t.dead && t.kind === 'human') {
    const d = Math.hypot(t.x - c.x, t.y - c.y);
    if (d > 0.9) moveToward(world, c, t.x, t.y, CREATURE_BASE.skeleton.speed, dt);
    else {
      c.moving = false; c.facing = Math.atan2(t.y - c.y, t.x - c.x);
      if (c.attackCooldown <= 0) {
        c.attackCooldown = 0.9;
        addEffect(world, { type: 'slash', x: (c.x + t.x) / 2, y: (c.y + t.y) / 2, angle: c.facing, dur: 0.16, color: '#d9e6ef' });
        emitSfx(world, 'bite');
        damageCreature(world, t, 12, { sourceId: c.id, cause: 'skeleton' });
      }
    }
    return;
  }
  wanderStep(world, c, dt, null);
}

/* ── 악마 — 화염 근접 + 불 확산, 영웅·천사와 적대 ── */
function stepDemon(world, c, dt) {
  c.attackCooldown = Math.max(0, c.attackCooldown - dt);
  c.breathCooldown = Math.max(0, (c.breathCooldown || 0) - dt);
  if (world.laws && world.laws.friendlyMonsters) { if (c.state !== 'wander') startWander(world, c, null, 9); wanderStep(world, c, dt, null); return; }
  c.thinkTimer -= dt;
  if (c.thinkTimer <= 0) {
    c.thinkTimer = 0.5;
    // 영웅·천사·주민 우선
    const t = nearestCreature(world, c.x, c.y, 22, (o) => (o.kind === 'human' && !o.dead) || o.kind === 'angel');
    if (t) { c.targetId = t.id; c.state = 'hunt'; } else { c.targetId = 0; if (c.state !== 'wander') startWander(world, c, null, 9); }
  }
  const t = c.targetId ? findCreature(world, c.targetId) : null;
  if (t && !t.dead) {
    const d = Math.hypot(t.x - c.x, t.y - c.y);
    if (d > 1.1) moveToward(world, c, t.x, t.y, CREATURE_BASE.demon.speed, dt);
    else {
      c.moving = false; c.facing = Math.atan2(t.y - c.y, t.x - c.x);
      if (c.attackCooldown <= 0) {
        c.attackCooldown = 0.9;
        addEffect(world, { type: 'slash', x: (c.x + t.x) / 2, y: (c.y + t.y) / 2, angle: c.facing, dur: 0.2, color: '#ff6a2a' });
        emitSfx(world, 'fire');
        damageCreature(world, t, 22, { sourceId: c.id, cause: 'demon', burn: 1.4 });
      }
    }
    if (c.breathCooldown <= 0 && d < 9) {
      c.breathCooldown = 3.0;
      const ang = Math.atan2(t.y - c.y, t.x - c.x);
      for (let k = 1; k <= 5; k++) {
        const fx = Math.floor(c.x + Math.cos(ang) * k * 0.9), fy = Math.floor(c.y + Math.sin(ang) * k * 0.9);
        if (chance(world, 0.55)) igniteTile(world, fx, fy, 4);
      }
      addEffect(world, { type: 'explosion', x: t.x, y: t.y, radius: 1.6, dur: 0.5, color: '#ff7a2a' });
    }
    return;
  }
  wanderStep(world, c, dt, null);
}

/* ── 거대 골렘 — 느리지만 압도적 체력·범위 강타 ── */
function stepGolem(world, c, dt) {
  c.attackCooldown = Math.max(0, c.attackCooldown - dt);
  if (world.laws && world.laws.friendlyMonsters) { if (c.state !== 'wander') startWander(world, c, null, 6); wanderStep(world, c, dt, null); return; }
  c.thinkTimer -= dt;
  if (c.thinkTimer <= 0) {
    c.thinkTimer = 0.8;
    const t = nearestCreature(world, c.x, c.y, 26, (o) => o.kind === 'human' && !o.dead);
    if (t) { c.targetId = t.id; c.state = 'hunt'; } else { c.targetId = 0; if (c.state !== 'wander') startWander(world, c, null, 7); }
  }
  const t = c.targetId ? findCreature(world, c.targetId) : null;
  if (t && !t.dead) {
    const d = Math.hypot(t.x - c.x, t.y - c.y);
    if (d > 2.1) moveToward(world, c, t.x, t.y, CREATURE_BASE.golem.speed, dt);
    else {
      c.moving = false; c.facing = Math.atan2(t.y - c.y, t.x - c.x);
      if (c.attackCooldown <= 0) {
        c.attackCooldown = 1.9;
        addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 2.6, dur: 0.5, color: '#c9b48a' });
        addEffect(world, { type: 'explosion', x: c.x, y: c.y, radius: 2.2, dur: 0.45, color: '#b8a888' });
        setShake(world, 1.6);
        emitSfx(world, 'quake');
        for (const o of creaturesInRadius(world, c.x, c.y, 2.6)) {
          if (o.id === c.id || o.dead || o.kind === 'golem') continue;
          if (o.kind === 'human' || o.kind === 'sheep' || o.kind === 'wolf') damageCreature(world, o, 26, { sourceId: c.id, cause: 'golem' });
        }
        for (const b of world.buildings.slice()) {
          if (b.destroyed) continue;
          if (Math.hypot(b.x - c.x, b.y - c.y) <= 2.6 + b.size * 0.4) damageBuilding(world, b, 46, { cause: 'golem' });
        }
      }
    }
    return;
  }
  wanderStep(world, c, dt, null);
}

/* ── 천사 — 하늘 수호자: 주민 치유·축복 + 악마/좀비/드래곤/살인범 토벌 ── */
function stepAngel(world, c, dt) {
  c.attackCooldown = Math.max(0, c.attackCooldown - dt);
  c.workTimer = (c.workTimer || 0) + dt;
  c.wingPhase = (c.wingPhase || 0) + dt * 7;
  if (c.workTimer >= 2.0) {
    c.workTimer = 0;
    const n = blessArea(world, c.x, c.y, 5.5, { faith: true });
    if (n > 0) addEffect(world, { type: 'bless', x: c.x, y: c.y, radius: 5.5, dur: 1.4, small: true });
  }
  c.thinkTimer -= dt;
  if (c.thinkTimer <= 0) {
    c.thinkTimer = 0.5;
    const t = nearestCreature(world, c.x, c.y, 30, (o) =>
      o.id !== c.id && (o.kind === 'demon' || o.kind === 'zombie' || o.kind === 'skeleton' || o.kind === 'dragon' || o.kind === 'ufo' || o.kind === 'kraken' || (o.kind === 'human' && o.role === 'murderer'))
    );
    if (t) { c.targetId = t.id; c.state = 'fight'; } else { c.targetId = 0; if (c.state !== 'wander') startWander(world, c, null, 10); }
  }
  const t = c.targetId ? findCreature(world, c.targetId) : null;
  if (t && !t.dead) {
    const d = Math.hypot(t.x - c.x, t.y - c.y);
    if (d > 7) moveToward(world, c, t.x, t.y, CREATURE_BASE.angel.speed, dt);
    else {
      c.moving = false; c.facing = Math.atan2(t.y - c.y, t.x - c.x);
      if (c.attackCooldown <= 0) {
        c.attackCooldown = 0.8;
        shootProjectile(world, c, 'spear', t.x, t.y, { damage: 26, speed: 22, targetId: t.id, color: '#fff3b0' });
        addEffect(world, { type: 'muzzle', x: c.x, y: c.y, dur: 0.12, color: '#fff3b0' });
      }
    }
    return;
  }
  wanderStep(world, c, dt, null);
}

/* ── 크라켄 — 바다 전용 거대 괴수 ── */
function stepKraken(world, c, dt) {
  c.attackCooldown = Math.max(0, c.attackCooldown - dt);
  c.wingPhase = (c.wingPhase || 0) + dt * 3.2;
  c.thinkTimer -= dt;
  if (c.thinkTimer <= 0) {
    c.thinkTimer = 0.7;
    // 배 우선, 그다음 해안 근처 생물
    let bt = null, bd = 40;
    for (const b of (world.boats || [])) {
      const d = Math.hypot(b.x - c.x, b.y - c.y);
      if (d < bd) { bd = d; bt = b; }
    }
    const coast = nearestCreature(world, c.x, c.y, 10, (o) => (o.kind === 'human' || o.kind === 'sheep') && !o.dead);
    if (bt && (!coast || bd < 14)) { c.targetBoatId = bt.id; c.targetId = 0; }
    else if (coast) { c.targetId = coast.id; c.targetBoatId = 0; }
    else { c.targetId = 0; c.targetBoatId = 0; if (c.state !== 'wander') startWander(world, c, null, 8); }
  }
  // 배 공격
  if (c.targetBoatId) {
    const b = (world.boats || []).find((o) => o.id === c.targetBoatId);
    if (!b) { c.targetBoatId = 0; }
    else {
      const d = Math.hypot(b.x - c.x, b.y - c.y);
      if (d > 2.2) moveToward(world, c, b.x, b.y, CREATURE_BASE.kraken.speed, dt);
      else {
        c.moving = false;
        if (c.attackCooldown <= 0) {
          c.attackCooldown = 1.5;
          b.hp -= 40;
          addEffect(world, { type: 'ring', x: b.x, y: b.y, radius: 2, dur: 0.4, color: '#3fc7d9' });
          setShake(world, 1.1);
          emitSfx(world, 'roar');
        }
      }
      return;
    }
  }
  const t = c.targetId ? findCreature(world, c.targetId) : null;
  if (t && !t.dead) {
    const d = Math.hypot(t.x - c.x, t.y - c.y);
    if (d > 3.0) moveToward(world, c, t.x, t.y, CREATURE_BASE.kraken.speed, dt);
    else {
      c.moving = false; c.facing = Math.atan2(t.y - c.y, t.x - c.x);
      if (c.attackCooldown <= 0) {
        c.attackCooldown = 1.4;
        addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 3.2, dur: 0.5, color: '#3fc7d9' });
        emitSfx(world, 'roar');
        for (const o of creaturesInRadius(world, c.x, c.y, 3.4)) {
          if (o.id === c.id || o.dead || o.kind === 'kraken') continue;
          if (isWaterTile(tileAt(world, Math.floor(o.x), Math.floor(o.y)))) continue;
          damageCreature(world, o, 24, { sourceId: c.id, cause: 'kraken' });
        }
        for (const b of world.buildings.slice()) {
          if (b.destroyed) continue;
          if (Math.hypot(b.x - c.x, b.y - c.y) <= 3.4 + b.size * 0.4) damageBuilding(world, b, 30, { cause: 'kraken' });
        }
      }
    }
    return;
  }
  wanderStep(world, c, dt, null);
}

/* ── UFO — 하늘 비행, 광선 납치·레이저 ── */
function stepUfo(world, c, dt) {
  c.beamCooldown = Math.max(0, (c.beamCooldown || 0) - dt);
  c.wingPhase = (c.wingPhase || 0) + dt * 5;
  c.thinkTimer -= dt;
  if (c.thinkTimer <= 0) {
    c.thinkTimer = 0.6;
    const t = nearestCreature(world, c.x, c.y, 24, (o) => o.kind === 'human' && !o.dead);
    if (t) { c.targetId = t.id; c.state = 'hunt'; } else { c.targetId = 0; if (c.state !== 'wander') startWander(world, c, null, 10); }
  }
  const t = c.targetId ? findCreature(world, c.targetId) : null;
  if (t && !t.dead) {
    const d = Math.hypot(t.x - c.x, t.y - c.y);
    if (d > 4.5) moveToward(world, c, t.x, t.y, CREATURE_BASE.ufo.speed, dt);
    else {
      c.moving = false; c.facing = Math.atan2(t.y - c.y, t.x - c.x);
      if (c.beamCooldown <= 0) {
        c.beamCooldown = 3.4;
        addEffect(world, { type: 'ufoBeam', x: c.x, y: c.y, tx: t.x, ty: t.y, dur: 1.1, ownerId: c.id });
        addEffect(world, { type: 'lightning', x: t.x, y: t.y, dur: 0.4, seed: Math.floor(nextRandom(world) * 99999) });
        emitSfx(world, 'meteor');
        if (t.kind === 'human' && !t.immortal && !(world.laws && world.laws.allImmortal) && chance(world, 0.45)) {
          // 납치
          world.abducted = (world.abducted || 0) + 1;
          addHistory(world, { type: 'event', text: `🛸 UFO가 '${t.name}'을(를) 광선으로 납치했다!`, x: t.x, y: t.y, importance: 'minor' });
          killCreature(world, t, 'abduct', { absolute: false });
        } else {
          damageCreature(world, t, 30, { sourceId: c.id, cause: 'ufo', burn: 1.0 });
        }
        for (const b of world.buildings.slice()) {
          if (!b.destroyed && Math.hypot(b.x - c.x, b.y - c.y) < 4) damageBuilding(world, b, 26, { cause: 'ufo', burn: 1 });
        }
      }
    }
    return;
  }
  wanderStep(world, c, dt, null);
}

/* ─────────────────────────────────────────────
   메인 스텝
   ───────────────────────────────────────────── */
export function stepCreatures(world, dt) {
  buildGrid(world);
  const list = world.creatures.slice();
  for (let i = 0; i < list.length; i++) {
    const c = list[i];
    if (c.dead) continue;
    if (c.frozen) continue;              // 시간 정지된 생물
    if (c.grabbed) continue;             // 신의 손가락에 들려 있음
    // 던져진 생물: 포물선 이동 후 착지
    if (c.thrown) {
      c.throwTimer = (c.throwTimer || 0) - dt;
      const nx = c.x + (c.throwVx || 0) * dt, ny = c.y + (c.throwVy || 0) * dt;
      c.x = clamp(nx, 0.5, world.width - 0.5);
      c.y = clamp(ny, 0.5, world.height - 0.5);
      c.throwVx *= (1 - dt * 1.4); c.throwVy *= (1 - dt * 1.4);
      c.animPhase += dt * 16; c.moving = true;
      if (c.throwTimer <= 0) {
        c.thrown = false; c.moving = false;
        const tt = tileAt(world, Math.floor(c.x), Math.floor(c.y));
        const water = isWaterTile(tt);
        addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: water ? 2.2 : 1.5, dur: 0.5, color: water ? '#7fd6ff' : '#d8c9a8' });
        setShake(world, 1.2);
        emitSfx(world, water ? 'rain' : 'quake');
        if (water && c.kind !== 'dragon' && c.kind !== 'angel' && c.kind !== 'ufo' && c.kind !== 'kraken') {
          if (!c.immortal && !(world.laws && world.laws.allImmortal)) { killCreature(world, c, 'drown'); continue; }
          else { const pos = findWalkableNear(world, c.x, c.y, 14); c.x = pos.x + 0.5; c.y = pos.y + 0.5; }
        } else if (!water && !(world.laws && world.laws.allImmortal)) {
          damageCreature(world, c, 22, { cause: 'throw' });
          if (c.kind === 'human' && !c.dead) addLifeEvent(world, c, '🤏 신의 손에 집혀 하늘을 날아 내동댕이쳐졌다');
        }
        for (const o of creaturesInRadius(world, c.x, c.y, 1.4)) {
          if (o.id === c.id || o.dead) continue;
          if (!(world.laws && world.laws.allImmortal)) damageCreature(world, o, 10, { cause: 'throw' });
        }
        continue;
      }
      continue;
    }
    // 지형 변화 안전장치: 이동 불가 타일에 있으면 사망 (드래곤·천사·UFO·크라켄 제외 · 불멸자는 안전한 곳으로 이동)
    if (c.kind !== 'dragon' && c.kind !== 'angel' && c.kind !== 'ufo' && c.kind !== 'kraken') {
      const tt = tileAt(world, Math.floor(c.x), Math.floor(c.y));
      if (!isWalkableTile(tt)) {
        if (c.immortal) {
          const pos = findWalkableNear(world, c.x, c.y, 20);
          c.x = pos.x + 0.5; c.y = pos.y + 0.5;
        } else {
          killCreature(world, c, tt === TILE.LAVA ? 'lava' : 'drown');
          continue;
        }
      }
    }
    if (c.kind === 'human') stepHuman(world, c, dt);
    else if (c.kind === 'zombie') stepZombie(world, c, dt);
    else if (c.kind === 'sheep') stepSheep(world, c, dt);
    else if (c.kind === 'wolf') stepWolf(world, c, dt);
    else if (c.kind === 'dragon') stepDragon(world, c, dt);
    else if (c.kind === 'skeleton') stepSkeleton(world, c, dt);
    else if (c.kind === 'demon') stepDemon(world, c, dt);
    else if (c.kind === 'golem') stepGolem(world, c, dt);
    else if (c.kind === 'angel') stepAngel(world, c, dt);
    else if (c.kind === 'kraken') stepKraken(world, c, dt);
    else if (c.kind === 'ufo') stepUfo(world, c, dt);
  }
}

export function getCreatureSummary(world, c) {
  if (!c) return null;
  const k = c.kingdomId ? kingdomById(world, c.kingdomId) : null;
  return {
    id: c.id, kind: c.kind, name: c.name,
    roleLabel: c.kind === 'human' ? (JOB_LABELS[c.job] || c.job) : null,
    kingdomName: k ? k.name : null
  };
}
