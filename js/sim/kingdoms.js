/*
 * 왕국 · 불가사의 건물 · 영토 확장 · 외교(전쟁/평화/동맹) · 혁명 · 기술
 */
import {
  TILE, KINGDOM_PALETTE, GOVERNMENTS, ERA_NAMES, WAR_THRESHOLD, ALLIANCE_THRESHOLD,
  MAX_BUILDINGS_PER_KINGDOM, MAX_POP_PER_KINGDOM, isWalkableTile, isWaterTile
} from '../config/constants.js';
import { nextRandom, rand, randInt, chance, pick, clamp, dist } from './rng.js';
import { randomKingdomName } from '../data/names.js';
import { inBounds, tileAt, setTile, findWalkableNear, randomLandTile, markDirty } from './terrain.js';
import { addHistory } from './history.js';
import { emitSfx, addEffect, setShake } from './events.js';
import {
  createHuman, findCreature, assignBestJob, addLifeEvent, autoMarryTick, autoBirthTick
} from './creatures.js';

export const BUILDING_TYPES = Object.freeze({
  hall:  { name: '시청',   size: 3, hp: 280, wood: 8, gold: 3 },
  house: { name: '집',     size: 2, hp: 95,  wood: 4, gold: 0 },
  farm:  { name: '농장',   size: 3, hp: 70,  wood: 3, gold: 0 },
  tower: { name: '탑',     size: 1, hp: 160, wood: 7, gold: 2 },
  wall:  { name: '성벽',   size: 1, hp: 130, wood: 2, gold: 0 }
});

export function kingdomById(world, id) {
  if (!id) return null;
  if (world._kingdomById) return world._kingdomById.get(id) || null;
  return world.kingdoms.find((k) => k.id === id) || null;
}

export function findBuilding(world, id) {
  if (!id) return null;
  if (world._buildingById) return world._buildingById.get(id) || null;
  return world.buildings.find((b) => b.id === id) || null;
}

export function footprintOf(b) {
  const half = Math.floor(b.size / 2);
  const x0 = Math.floor(b.x - half);
  const y0 = Math.floor(b.y - half);
  return { x0, y0, x1: x0 + b.size - 1, y1: y0 + b.size - 1 };
}

export function footprintTilesOf(centerX, centerY, size) {
  const half = Math.floor(size / 2);
  const x0 = Math.floor(centerX - half);
  const y0 = Math.floor(centerY - half);
  const out = [];
  for (let dy = 0; dy < size; dy++) {
    for (let dx = 0; dx < size; dx++) out.push({ x: x0 + dx, y: y0 + dy });
  }
  return out;
}

export function rebuildKingdomIndexes(world) {
  const kmap = new Map();
  for (const k of world.kingdoms) kmap.set(k.id, k);
  world._kingdomById = kmap;
  const bmap = new Map();
  for (const b of world.buildings) bmap.set(b.id, b);
  world._buildingById = bmap;
  rebuildFrontiers(world);
}

export function rebuildFrontiers(world) {
  for (const k of world.kingdoms) k._frontier = [];
  const w = world.width, h = world.height;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      const owner = world.owner[i];
      if (!owner) continue;
      const k = kingdomById(world, owner);
      if (!k) continue;
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const j = (y + dy) * w + (x + dx);
        if (world.owner[j] === 0 && isWalkableTile(world.tiles[j])) {
          k._frontier.push(j);
        }
      }
    }
  }
}

function getFrontier(world, k) {
  if (!k._frontier) k._frontier = [];
  if (k._frontier.length === 0) {
    // 주변 국경에서 재생성
    const w = world.width, h = world.height;
    const cx = clamp(Math.floor(k.capitalX), 2, w - 3), cy = clamp(Math.floor(k.capitalY), 2, h - 3);
    for (let y = Math.max(1, cy - 12); y <= Math.min(h - 2, cy + 12); y++) {
      for (let x = Math.max(1, cx - 12); x <= Math.min(w - 2, cx + 12); x++) {
        const i = y * w + x;
        if (world.owner[i] !== k.id) continue;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const j = (y + dy) * w + (x + dx);
          if (world.owner[j] === 0 && isWalkableTile(world.tiles[j])) k._frontier.push(j);
        }
      }
    }
  }
  return k._frontier;
}

export function claimTile(world, k, x, y) {
  if (!inBounds(world, x, y)) return false;
  const i = y * world.width + x;
  if (world.owner[i] !== 0) return false;
  if (!isWalkableTile(world.tiles[i])) return false;
  if (k.territoryCount >= 900) return false;
  world.owner[i] = k.id;
  k.territoryCount = (k.territoryCount || 0) + 1;
  if (world.dirtyTerritory) world.dirtyTerritory.add(i);
  const f = getFrontier(world, k);
  for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
    const nx = x + dx, ny = y + dy;
    if (!inBounds(world, nx, ny)) continue;
    const j = ny * world.width + nx;
    if (world.owner[j] === 0 && isWalkableTile(world.tiles[j])) f.push(j);
  }
  return true;
}

function claimInitialTerritory(world, k, cx, cy, radius) {
  const r = Math.max(1, Math.round(radius));
  for (let dy = -r; dy <= r; dy++) {
    for (let dx = -r; dx <= r; dx++) {
      if (dx * dx + dy * dy > radius * radius) continue;
      claimTile(world, k, Math.floor(cx) + dx, Math.floor(cy) + dy);
    }
  }
}

export function expandKingdom(world, k, pop) {
  const f = getFrontier(world, k);
  const tries = Math.min(7, 2 + Math.floor((pop || 0) / 10));
  let claimed = 0;
  for (let t = 0; t < tries && f.length > 0; t++) {
    const pos = Math.floor(nextRandom(world) * f.length);
    const i = f.splice(pos, 1)[0];
    const x = i % world.width, y = Math.floor(i / world.width);
    if (world.owner[i] !== 0) continue;
    if (!isWalkableTile(world.tiles[i])) continue;
    if (claimTile(world, k, x, y)) claimed++;
  }
  return claimed;
}

/* ─────────────────────────────────────────────
   건물
   ───────────────────────────────────────────── */
export function canPlaceBuilding(world, type, cx, cy, opts = {}) {
  const def = BUILDING_TYPES[type];
  if (!def) return false;
  const tiles = footprintTilesOf(cx, cy, def.size);
  for (const t of tiles) {
    if (!inBounds(world, t.x, t.y)) return false;
    const i = t.y * world.width + t.x;
    const tt = world.tiles[i];
    if (!isWalkableTile(tt)) return false;
    if (world.occupied[i]) return false;
    if (type === 'farm') {
      if (tt !== TILE.GRASS && tt !== TILE.SAND && tt !== TILE.FARM) return false;
    } else {
      if (tt === TILE.FARM) return false;
      if (world.flames[i] > 0) return false;
      if (world.owner && opts.requireOwned !== false && opts.kingdomId && world.owner[i] !== opts.kingdomId) return false;
    }
  }
  return true;
}

export function placeBuilding(world, k, type, cx, cy, opts = {}) {
  const def = BUILDING_TYPES[type];
  if (!def) return null;
  if (!opts.force && !canPlaceBuilding(world, type, cx, cy, { requireOwned: opts.requireOwned, kingdomId: k.id })) return null;
  if (!opts.free) {
    if ((k.wood || 0) < def.wood || (k.gold || 0) < def.gold) return null;
    k.wood -= def.wood;
    k.gold -= def.gold;
  }
  const b = {
    id: world.nextId++,
    type,
    kingdomId: k.id,
    x: cx,
    y: cy,
    size: def.size,
    progress: opts.instant ? 1 : 0,
    hp: opts.instant ? def.hp : Math.max(10, def.hp * 0.25),
    maxHp: def.hp,
    burning: 0,
    variant: Math.floor(nextRandom(world) * 1000),
    roof: Math.floor(nextRandom(world) * 6),
    builtYear: world.year || 1,
    destroyed: false
  };
  for (const t of footprintTilesOf(cx, cy, def.size)) {
    world.occupied[t.y * world.width + t.x] = b.id;
  }
  world.buildings.push(b);
  if (world._buildingById) world._buildingById.set(b.id, b);
  k.buildingIds.push(b.id);
  if (type === 'hall') {
    k.capitalX = Math.floor(cx);
    k.capitalY = Math.floor(cy);
  }
  if (opts.instant) completeBuilding(world, b, true);
  return b;
}

export function completeBuilding(world, b, silent = false) {
  if (!b || b.destroyed) return;
  b.progress = 1;
  b.hp = Math.max(b.hp, b.maxHp);
  const k = kingdomById(world, b.kingdomId);
  if (b.type === 'farm') {
    for (const t of footprintTilesOf(b.x, b.y, b.size)) {
      if (!inBounds(world, t.x, t.y)) continue;
      const i = t.y * world.width + t.x;
      if (isWalkableTile(world.tiles[i]) && world.tiles[i] !== TILE.FARM) {
        setTile(world, t.x, t.y, TILE.FARM);
        world.moisture[i] = Math.max(world.moisture[i], 120);
      }
    }
  }
  if (b.type === 'hall' && k) {
    k.capitalX = Math.floor(b.x);
    k.capitalY = Math.floor(b.y);
  }
  if (!silent) {
    addEffect(world, { type: 'chips', x: b.x, y: b.y, dur: 0.4 });
  }
  if (k && !silent) {
    if (b.type === 'tower' && chance(world, 0.5)) {
      addHistory(world, { type: 'kingdom', text: `${k.name}에 망루가 세워졌다`, x: b.x, y: b.y, importance: 'minor' });
    } else if (b.type === 'hall') {
      addHistory(world, { type: 'kingdom', text: `${k.name}의 시청이 완공되었다!`, x: b.x, y: b.y, importance: 'minor' });
    } else if (b.type === 'house' && chance(world, 0.1)) {
      addHistory(world, { type: 'kingdom', text: `${k.name}에 새 집이 완공되었다`, x: b.x, y: b.y, importance: 'minor' });
    }
  }
}

export function damageBuilding(world, b, amount, opts = {}) {
  if (!b || b.destroyed) return false;
  b.hp -= amount;
  if (opts.burn) b.burning = Math.max(b.burning || 0, 2.5);
  if (b.hp <= 0) {
    destroyBuilding(world, b, opts);
    return true;
  }
  if (amount >= 18 && chance(world, 0.25)) {
    const t = footprintTilesOf(b.x, b.y, b.size);
    const p = t[Math.floor(nextRandom(world) * t.length)];
    if (inBounds(world, p.x, p.y) && isWalkableTile(tileAt(world, p.x, p.y))) {
      world.flames[p.y * world.width + p.x] = Math.max(world.flames[p.y * world.width + p.x], 3.5);
    }
  }
  return false;
}

export function destroyBuilding(world, b, opts = {}) {
  if (!b || b.destroyed) return;
  b.destroyed = true;
  b.hp = 0;
  const k = kingdomById(world, b.kingdomId);
  for (const t of footprintTilesOf(b.x, b.y, b.size)) {
    if (!inBounds(world, t.x, t.y)) continue;
    const i = t.y * world.width + t.x;
    if (world.occupied[i] === b.id) world.occupied[i] = 0;
    if (isWalkableTile(world.tiles[i])) {
      world.scorch[i] = Math.max(world.scorch[i], 150);
      if (world.dirtyTiles) world.dirtyTiles.add(i);
    }
    world.flames[i] = 0;
  }
  const bi = world.buildings.indexOf(b);
  if (bi >= 0) world.buildings.splice(bi, 1);
  if (world._buildingById) world._buildingById.delete(b.id);
  if (k) k.buildingIds = k.buildingIds.filter((id) => id !== b.id);
  addEffect(world, { type: 'explosion', x: b.x, y: b.y, radius: b.size * 0.7 + 0.8, dur: 0.55, color: '#ff9a4d' });
  emitSfx(world, 'explosion');
  setShake(world, 0.9);
  if (k) {
    if (b.type === 'hall') {
      addHistory(world, { type: 'war', text: `${k.name}의 시청이 파괴되었다!`, x: b.x, y: b.y, importance: 'major' });
    } else if (b.type === 'tower' && chance(world, 0.5)) {
      addHistory(world, { type: 'war', text: `${k.name}의 망루가 무너졌다`, x: b.x, y: b.y, importance: 'minor' });
    }
  }
}

/* ─────────────────────────────────────────────
   왕국 생성
   ───────────────────────────────────────────── */
export function createKingdom(world, x, y, opts = {}) {
  const pos = findWalkableNear(world, x, y, 12);
  const usedNames = new Set(world.kingdoms.map((k) => k.name));
  const name = opts.name || randomKingdomName(world, usedNames);
  const usedColors = new Set(world.kingdoms.map((k) => k.colorIndex));
  let colorIndex = opts.colorIndex;
  if (colorIndex === undefined) {
    for (let i = 0; i < KINGDOM_PALETTE.length; i++) {
      if (!usedColors.has(i)) { colorIndex = i; break; }
    }
    if (colorIndex === undefined) colorIndex = world.kingdoms.length % KINGDOM_PALETTE.length;
  }
  const pal = KINGDOM_PALETTE[colorIndex % KINGDOM_PALETTE.length];
  const k = {
    id: world.nextId++,
    name,
    colorIndex: colorIndex % KINGDOM_PALETTE.length,
    color: pal.main,
    colorLight: pal.light,
    colorDark: pal.dark,
    kingId: 0,
    capitalX: Math.floor(pos.x),
    capitalY: Math.floor(pos.y),
    government: GOVERNMENTS[0],
    foundedYear: world.year || 1,
    wood: 8,
    food: 12,
    gold: 5,
    techProgress: 0,
    techLevel: 1,
    faith: 50,
    relations: {},
    buildingIds: [],
    territoryCount: 0,
    warSince: {},
    warCooldown: (world.simSeconds || 0) + 50,
    aiTimer: 0.8 + nextRandom(world) * 1.2,
    expandTimer: 0.2 + nextRandom(world) * 0.3,
    emptyTimer: 0,
    crisisTimer: 0,
    _frontier: []
  };
  world.kingdoms.push(k);
  if (world._kingdomById) world._kingdomById.set(k.id, k);
  // 주변 왕국과 기본 관계
  for (const other of world.kingdoms) {
    if (other === k) continue;
    const rel = 0;
    k.relations[other.id] = rel;
    other.relations[k.id] = rel;
  }
  claimInitialTerritory(world, k, pos.x, pos.y, 4.4);

  // 시청 + 집 + 농장
  const hall = placeBuilding(world, k, 'hall', pos.x + 0.5, pos.y + 0.5, { instant: true, free: true, force: true });
  if (hall) { k.capitalX = Math.floor(hall.x); k.capitalY = Math.floor(hall.y); }
  // 집: 시청 옆 2×2
  const dirs = shuffleDirs(world);
  for (const d of dirs) {
    const hx = k.capitalX + 0.5 + d[0] * 2.6, hy = k.capitalY + 0.5 + d[1] * 2.6;
    if (canPlaceBuilding(world, 'house', hx, hy, { requireOwned: true, kingdomId: k.id })) {
      placeBuilding(world, k, 'house', hx, hy, { instant: true, free: true });
      break;
    }
  }
  for (const d of dirs) {
    const fx = k.capitalX + 0.5 + d[0] * 4.2, fy = k.capitalY + 0.5 + d[1] * 4.2;
    if (canPlaceBuilding(world, 'farm', fx, fy, { requireOwned: false })) {
      placeBuilding(world, k, 'farm', fx, fy, { instant: true, free: true });
      break;
    }
  }

  if (opts.populate !== false) {
    const king = createHuman(world, pos.x, pos.y, {
      role: 'king', job: 'king', kingdomId: k.id, age: rand(world, 30, 52), scatter: 1.3
    });
    k.kingId = king.id;
    const count = opts.populateCount !== undefined ? opts.populateCount : 4;
    for (let i = 0; i < count; i++) {
      const c = createHuman(world, pos.x + rand(world, -2, 2), pos.y + rand(world, -2, 2), {
        kingdomId: k.id, age: rand(world, 18, 45), scatter: 1.5
      });
      assignBestJob(world, c, k);
    }
  }
  addHistory(world, { type: 'kingdom', text: `새 왕국 '${k.name}'이(가) 건국되었다!`, x: k.capitalX, y: k.capitalY, importance: 'major' });
  addEffect(world, { type: 'ring', x: k.capitalX + 0.5, y: k.capitalY + 0.5, radius: 4, dur: 0.9, color: pal.main });
  emitSfx(world, 'chime');
  return k;
}

function shuffleDirs(world) {
  const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, 1], [1, -1], [-1, -1]];
  for (let i = dirs.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(world) * (i + 1));
    const t = dirs[i]; dirs[i] = dirs[j]; dirs[j] = t;
  }
  return dirs;
}

export function nearestKingdomTo(world, x, y, radius = 8) {
  const cx = Math.floor(x), cy = Math.floor(y);
  // 1) 소유 타일 탐색
  const maxR = Math.min(Math.ceil(radius), 10);
  for (let r = 0; r <= maxR; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        if (Math.max(Math.abs(dx), Math.abs(dy)) !== r) continue;
        const tx = cx + dx, ty = cy + dy;
        if (!inBounds(world, tx, ty)) continue;
        const owner = world.owner[ty * world.width + tx];
        if (owner) {
          const k = kingdomById(world, owner);
          if (k) return k;
        }
      }
    }
  }
  // 2) 수도 거리
  let best = null, bestD = radius * radius;
  for (const k of world.kingdoms) {
    const dx = x - (k.capitalX + 0.5), dy = y - (k.capitalY + 0.5);
    const d2 = dx * dx + dy * dy;
    if (d2 < bestD) { bestD = d2; best = k; }
  }
  return best;
}

/* ─────────────────────────────────────────────
   외교
   ───────────────────────────────────────────── */
export function getRelation(a, b) {
  if (!a || !b) return 0;
  return a.relations[b.id] ?? 0;
}

export function setRelation(a, b, value) {
  if (!a || !b || a === b) return;
  a.relations[b.id] = value;
  b.relations[a.id] = value;
}

export function isAtWar(a, b) {
  return getRelation(a, b) <= WAR_THRESHOLD;
}

export function isAllied(a, b) {
  return getRelation(a, b) >= ALLIANCE_THRESHOLD;
}

export function declareWar(world, aId, bId, opts = {}) {
  const a = kingdomById(world, aId), b = kingdomById(world, bId);
  if (!a || !b || a === b) return { ok: false, reason: 'invalid' };
  if (isAtWar(a, b)) return { ok: false, reason: 'already' };
  setRelation(a, b, -85);
  if (a.warSince) a.warSince[b.id] = world.simSeconds || 0;
  if (b.warSince) b.warSince[a.id] = world.simSeconds || 0;
  a.warCooldown = (world.simSeconds || 0) + 60;
  b.warCooldown = (world.simSeconds || 0) + 60;
  ensureMilitary(world, a);
  ensureMilitary(world, b);
  const mx = (a.capitalX + b.capitalX) / 2, my = (a.capitalY + b.capitalY) / 2;
  addHistory(world, {
    type: 'war',
    text: `${a.name}이(가) ${b.name}에 전쟁을 선포했다!`,
    x: mx, y: my, importance: 'major'
  });
  addEffect(world, { type: 'ring', x: mx, y: my, radius: 3, dur: 0.8, color: '#ff4d4d' });
  emitSfx(world, 'thunder');
  return { ok: true, a, b };
}

export function makePeace(world, aId, bId, opts = {}) {
  const a = kingdomById(world, aId), b = kingdomById(world, bId);
  if (!a || !b || a === b) return { ok: false, reason: 'invalid' };
  const wasWar = isAtWar(a, b);
  setRelation(a, b, 8);
  if (a.warSince) delete a.warSince[b.id];
  if (b.warSince) delete b.warSince[a.id];
  if (wasWar || opts.force) {
    addHistory(world, {
      type: 'peace',
      text: `${a.name}와(과) ${b.name}이(가) 평화 협정을 맺었다`,
      x: (a.capitalX + b.capitalX) / 2, y: (a.capitalY + b.capitalY) / 2, importance: 'major'
    });
    addEffect(world, {
      type: 'ring', x: (a.capitalX + b.capitalX) / 2, y: (a.capitalY + b.capitalY) / 2,
      radius: 3, dur: 0.8, color: '#ffffff'
    });
    emitSfx(world, 'chime');
  }
  return { ok: true, a, b, wasWar };
}

export function makeAlliance(world, aId, bId) {
  const a = kingdomById(world, aId), b = kingdomById(world, bId);
  if (!a || !b || a === b) return { ok: false, reason: 'invalid' };
  setRelation(a, b, 78);
  if (a.warSince) delete a.warSince[b.id];
  if (b.warSince) delete b.warSince[a.id];
  addHistory(world, {
    type: 'alliance',
    text: `${a.name}와(과) ${b.name}이(가) 동맹을 맺었다!`,
    x: (a.capitalX + b.capitalX) / 2, y: (a.capitalY + b.capitalY) / 2, importance: 'major'
  });
  addEffect(world, {
    type: 'ring', x: (a.capitalX + b.capitalX) / 2, y: (a.capitalY + b.capitalY) / 2,
    radius: 3, dur: 0.8, color: '#ffd75e'
  });
  emitSfx(world, 'chime');
  return { ok: true, a, b };
}

function findRivalSpot(world, fromK) {
  for (let i = 0; i < 80; i++) {
    const x = randInt(world, Math.floor(world.width * 0.1), Math.floor(world.width * 0.9));
    const y = randInt(world, Math.floor(world.height * 0.1), Math.floor(world.height * 0.9));
    if (!isWalkableTile(tileAt(world, x, y))) continue;
    const j = y * world.width + x;
    if (world.owner[j] !== 0) continue;
    // 주변에 최소 3x3 육지
    let ok = true;
    for (let dy = -1; dy <= 1 && ok; dy++) for (let dx = -1; dx <= 1; dx++) {
      if (!inBounds(world, x + dx, y + dy) || !isWalkableTile(tileAt(world, x + dx, y + dy))) { ok = false; break; }
    }
    if (!ok) continue;
    if (fromK && dist(x, y, fromK.capitalX, fromK.capitalY) < 22) continue;
    return { x, y };
  }
  return null;
}

export function ensureRivalKingdom(world, fromK) {
  const spot = findRivalSpot(world, fromK);
  if (!spot) return null;
  return createKingdom(world, spot.x, spot.y);
}

export function worldWar(world) {
  if (world.kingdoms.length < 2) {
    const base = world.kingdoms[0] || null;
    ensureRivalKingdom(world, base);
  }
  let count = 0;
  const ks = world.kingdoms.slice();
  for (let i = 0; i < ks.length; i++) {
    for (let j = i + 1; j < ks.length; j++) {
      const res = declareWar(world, ks[i].id, ks[j].id);
      if (res.ok) count++;
    }
  }
  return count;
}

export function worldPeace(world) {
  let ended = 0;
  const ks = world.kingdoms.slice();
  for (let i = 0; i < ks.length; i++) {
    for (let j = i + 1; j < ks.length; j++) {
      if (isAtWar(ks[i], ks[j])) {
        makePeace(world, ks[i].id, ks[j].id);
        ended++;
      } else {
        setRelation(ks[i], ks[j], Math.max(0, getRelation(ks[i], ks[j])));
      }
    }
  }
  addHistory(world, {
    type: 'peace', text: '전 세계에 평화가 찾아왔다', x: world.width / 2, y: world.height / 2, importance: 'major'
  });
  return ended;
}

export function declareWorldAlliance(world) {
  let count = 0;
  const ks = world.kingdoms.slice();
  for (let i = 0; i < ks.length; i++) {
    for (let j = i + 1; j < ks.length; j++) {
      makeAlliance(world, ks[i].id, ks[j].id);
      count++;
    }
  }
  return count;
}

export function driftDiplomacy(world) {
  const ks = world.kingdoms;
  for (let i = 0; i < ks.length; i++) {
    for (let j = i + 1; j < ks.length; j++) {
      const a = ks[i], b = ks[j];
      const rel = getRelation(a, b);
      if (rel <= WAR_THRESHOLD) {
        const since = (a.warSince && a.warSince[b.id]) || 0;
        const duration = (world.simSeconds || 0) - since;
        if (duration > 55 && chance(world, 0.08)) {
          makePeace(world, a.id, b.id);
        } else if (duration > 25 && chance(world, 0.05)) {
          // 전쟁 중 점차 피로
          setRelation(a, b, rel + 2);
        }
      } else if (rel > 0) {
        if (chance(world, 0.4)) setRelation(a, b, rel - 1);
      } else if (rel < 0) {
        if (chance(world, 0.35)) setRelation(a, b, rel + 1);
      }
    }
  }
  // AI 자발적 전쟁
  if (ks.length >= 2 && chance(world, 0.14)) {
    const a = pick(world, ks);
    if (!a || (a.warCooldown || 0) > (world.simSeconds || 0)) return;
    // 가장 사이 나쁜 / 인접 왕국
    let b = null, worst = 20;
    for (const o of ks) {
      if (o === a) continue;
      if (getRelation(a, o) >= ALLIANCE_THRESHOLD) continue;
      if (isAtWar(a, o)) continue;
      const d = dist(a.capitalX, a.capitalY, o.capitalX, o.capitalY);
      const score = getRelation(a, o) - d * 0.4;
      if (score < worst && d < 70) { worst = score; b = o; }
    }
    if (b && chance(world, 0.55)) {
      declareWar(world, a.id, b.id, { natural: true });
    }
  }
}

/* ─────────────────────────────────────────────
   혁명 · 기술 · 군사
   ───────────────────────────────────────────── */
export function revolution(world, k) {
  if (!k) return null;
  const oldKing = k.kingId ? findCreature(world, k.kingId) : null;
  if (oldKing) {
    oldKing.role = 'citizen'; oldKing.job = 'citizen';
    addLifeEvent(world, oldKing, '✊ 혁명으로 왕좌에서 물러났다');
  }
  const oldGov = k.government;
  const gi = GOVERNMENTS.indexOf(k.government);
  k.government = GOVERNMENTS[(gi + 1 + GOVERNMENTS.length) % GOVERNMENTS.length];
  k.techLevel = Math.min(ERA_NAMES.length, Math.max(k.techLevel, 1));

  const popList = world.creatures.filter((c) => c.kind === 'human' && c.kingdomId === k.id && !c.dead);
  const pop = popList.length;
  const boom = Math.max(3, Math.min(12, Math.ceil(pop * 0.35) + 3));
  for (let i = 0; i < boom; i++) {
    const c = createHuman(world, k.capitalX + rand(world, -3, 3), k.capitalY + rand(world, -3, 3), {
      kingdomId: k.id, age: rand(world, 18, 40), scatter: 1.6
    });
    c.events.push({ year: world.year || 1, text: '✊ 혁명의 물결 속에 합류했다' });
    assignBestJob(world, c, k);
  }
  const cands = world.creatures.filter((c) => c.kind === 'human' && c.kingdomId === k.id && c.role !== 'murderer' && c.job !== 'child' && c.age >= 18 && c !== oldKing);
  cands.sort((a, b) => (b.attrs.charisma * 2 + b.attrs.intelligence) - (a.attrs.charisma * 2 + a.attrs.intelligence));
  const newKing = cands[0];
  if (newKing) {
    newKing.role = 'king'; newKing.job = 'king';
    k.kingId = newKing.id;
    newKing.mood = 100;
    addLifeEvent(world, newKing, `👑 혁명 정부의 새 지도자가 되었다`);
  } else {
    k.kingId = 0;
  }
  addHistory(world, {
    type: 'revolution',
    text: `${k.name}에서 혁명 발생! ${oldGov} → ${k.government}, 새 지도자 '${newKing ? newKing.name : '없음'}'`,
    x: k.capitalX, y: k.capitalY, importance: 'major'
  });
  addEffect(world, { type: 'ring', x: k.capitalX + 0.5, y: k.capitalY + 0.5, radius: 4, dur: 0.9, color: k.color });
  emitSfx(world, 'thunder');
  setShake(world, 1.2);
  return { ok: true, newKing, oldKing, government: k.government, added: boom };
}

export function techNeed(k) {
  return 40 + (k.techLevel - 1) * 35;
}

export function addTechProgress(world, k, amount) {
  if (!k) return false;
  k.techProgress = (k.techProgress || 0) + amount;
  if (k.techProgress >= techNeed(k)) {
    k.techProgress = 0;
    techUp(world, k, false);
    return true;
  }
  return false;
}

export function techUp(world, k, isMiracle = true) {
  if (!k) return null;
  k.techLevel = Math.min(ERA_NAMES.length, (k.techLevel || 1) + 1);
  k.techProgress = 0;
  const era = ERA_NAMES[Math.min(k.techLevel - 1, ERA_NAMES.length - 1)];
  if (isMiracle) {
    addHistory(world, {
      type: 'tech', text: `기적이 내려 ${k.name}이(가) ${era}으로 도약했다!`,
      x: k.capitalX, y: k.capitalY, importance: 'major'
    });
  } else {
    addHistory(world, {
      type: 'tech', text: `${k.name}의 학자들이 노벨상을 받고 ${era}을(를) 열었다!`,
      x: k.capitalX, y: k.capitalY, importance: 'major'
    });
  }
  addEffect(world, { type: 'bless', x: k.capitalX + 0.5, y: k.capitalY + 0.5, radius: 5, dur: 1.8, small: true });
  emitSfx(world, 'chime');
  return era;
}

export function ensureMilitary(world, k) {
  if (!k) return;
  const army = world.creatures.filter((c) => c.kind === 'human' && c.kingdomId === k.id && !c.dead && c.age >= 18);
  const atWar = Object.values(k.relations || {}).some((v) => v <= WAR_THRESHOLD);
  const soldiers = army.filter((c) => c.role === 'soldier');
  const target = atWar ? Math.ceil(army.length / 5) : Math.floor(army.length / 16);
  let changed = 0;
  if (soldiers.length < target) {
    const pool = army.filter((c) => c.role === 'citizen' && c.job !== 'child' && c.job !== 'farmer');
    for (const c of pool) {
      if (soldiers.length + changed >= target) break;
      c.role = 'soldier'; c.job = 'soldier';
      addLifeEvent(world, c, '⚔️ 징집되어 병사가 되었다');
      changed++;
    }
    if (soldiers.length + changed < target) {
      const pool2 = army.filter((c) => c.role === 'citizen' && c.job !== 'child');
      for (const c of pool2) {
        if (soldiers.length + changed >= target) break;
        c.role = 'soldier'; c.job = 'soldier';
        addLifeEvent(world, c, '⚔️ 징집되어 병사가 되었다');
        changed++;
      }
    }
  }
  if (!atWar && soldiers.length > Math.max(1, Math.floor(army.length / 12))) {
    // 전후 감축 (일부만)
    if (chance(world, 0.3)) {
      const s = soldiers[Math.floor(nextRandom(world) * soldiers.length)];
      s.role = 'citizen';
      addLifeEvent(world, s, '🕊️ 전쟁이 끝나 병사에서 돌아왔다');
      assignBestJob(world, s, k);
    }
  }
  // 경비병 배정
  const guards = army.filter((c) => c.role === 'guard');
  if (guards.length < (army.length >= 10 ? 1 : 0)) {
    const c = army.find((x) => x.role === 'citizen' && x.job !== 'child');
    if (c) { c.role = 'guard'; c.job = 'guard'; addLifeEvent(world, c, '🛡️ 경비병이 되었다'); }
  }
}

/* ─────────────────────────────────────────────
   왕국 AI
   ───────────────────────────────────────────── */
function tryPlaceNear(world, k, type, maxR = 11) {
  const def = BUILDING_TYPES[type];
  if (!def) return null;
  if ((k.wood || 0) < def.wood || (k.gold || 0) < def.gold) return null;
  if (k.buildingIds.length >= MAX_BUILDINGS_PER_KINGDOM) return null;
  const cx = k.capitalX, cy = k.capitalY;
  for (let attempt = 0; attempt < 46; attempt++) {
    const r = 2 + nextRandom(world) * maxR;
    const a = nextRandom(world) * Math.PI * 2;
    const tx = cx + 0.5 + Math.cos(a) * r;
    const ty = cy + 0.5 + Math.sin(a) * r;
    if (canPlaceBuilding(world, type, tx, ty, { requireOwned: type !== 'farm' && type !== 'wall', kingdomId: k.id })) {
      // 농장은 영토 안이면 더 좋음
      if (type === 'farm') {
        const j = Math.floor(ty) * world.width + Math.floor(tx);
        if (world.owner[j] !== k.id) continue;
      }
      return placeBuilding(world, k, type, tx, ty);
    }
  }
  return null;
}

function kingdomAI(world, k, pop, bCounts, atWar) {
  if (k.buildingIds.length >= MAX_BUILDINGS_PER_KINGDOM) return;
  const capacity = 10 + bCounts.house * 5;
  // 시청이 없으면 최우선 재건
  if (bCounts.hall === 0) {
    if ((k.wood || 0) >= BUILDING_TYPES.hall.wood && (k.gold || 0) >= BUILDING_TYPES.hall.gold) {
      tryPlaceNear(world, k, 'hall', 6);
    }
    return;
  }
  if (bCounts.farm < Math.max(2, Math.ceil(pop / 8)) && (k.wood || 0) >= 3) {
    if (tryPlaceNear(world, k, 'farm', 12)) return;
  }
  if (pop >= capacity - 1 && bCounts.house < 16 && (k.wood || 0) >= 4) {
    if (tryPlaceNear(world, k, 'house', 10)) return;
  }
  const towerTarget = atWar ? 3 : Math.max(1, Math.floor(pop / 18));
  if (bCounts.tower < towerTarget && k.techLevel >= 2 && (k.wood || 0) >= 7 && (k.gold || 0) >= 2) {
    if (tryPlaceNear(world, k, 'tower', 8)) return;
  }
  if (atWar && bCounts.wall < 8 && (k.wood || 0) >= 2 && chance(world, 0.6)) {
    if (tryPlaceNear(world, k, 'wall', 7)) return;
  }
  if (bCounts.farm < Math.max(3, Math.ceil(pop / 6)) && (k.wood || 0) >= 3) {
    if (tryPlaceNear(world, k, 'farm', 12)) return;
  }
  if (bCounts.house < 16 && (k.wood || 0) >= 4 && chance(world, 0.5)) {
    if (tryPlaceNear(world, k, 'house', 10)) return;
  }
  // 인구 유입 / 출생 보강
  if ((k.food || 0) >= 6 && pop < capacity && pop < MAX_POP_PER_KINGDOM && chance(world, 0.32)) {
    k.food -= 3;
    const c = createHuman(world, k.capitalX + rand(world, -3, 3), k.capitalY + rand(world, -3, 3), {
      kingdomId: k.id, age: rand(world, 18, 40), scatter: 1.6
    });
    addLifeEvent(world, c, `🏡 ${k.name}에 새 주민으로 합류했다`);
    assignBestJob(world, c, k);
  }
  // 기술 보급: 인구가 많고 학자가 없으면 가끔 학자 임명
  if (k.techLevel >= 2 && pop >= 14) {
    const scholars = world.creatures.filter((c) => c.kind === 'human' && c.kingdomId === k.id && c.role === 'scholar').length;
    if (scholars < 1 && chance(world, 0.12)) {
      const cand = world.creatures.find((c) => c.kind === 'human' && c.kingdomId === k.id && c.role === 'citizen' && c.job !== 'child');
      if (cand) { cand.role = 'scholar'; cand.job = 'scholar'; addLifeEvent(world, cand, '🎓 학자로 발탁되었다'); }
    }
  }
  if (pop >= 18) {
    const priests = world.creatures.filter((c) => c.kind === 'human' && c.kingdomId === k.id && c.role === 'priest').length;
    if (priests < 1 && chance(world, 0.08)) {
      const cand = world.creatures.find((c) => c.kind === 'human' && c.kingdomId === k.id && c.role === 'citizen' && c.job !== 'child');
      if (cand) { cand.role = 'priest'; cand.job = 'priest'; addLifeEvent(world, cand, '🙏 사제가 되었다'); }
    }
  }
}

export function ensureKing(world, k) {
  if (!k) return null;
  if (k.kingId) {
    const cur = findCreature(world, k.kingId);
    if (cur && cur.role === 'king' && !cur.dead) return cur;
    k.kingId = 0;
  }
  const cands = world.creatures.filter((c) =>
    c.kind === 'human' && c.kingdomId === k.id && c.role !== 'murderer' && c.job !== 'child' && c.age >= 18 && !c.dead
  );
  if (!cands.length) return null;
  cands.sort((a, b) => {
    const sa = a.attrs.charisma * 2 + a.attrs.intelligence + (a.age > 25 ? 4 : 0) + (a.role === 'king' ? 0 : 0);
    const sb = b.attrs.charisma * 2 + b.attrs.intelligence + (b.age > 25 ? 4 : 0);
    return sb - sa;
  });
  const nk = cands[0];
  nk.role = 'king'; nk.job = 'king';
  k.kingId = nk.id;
  nk.mood = 100;
  addLifeEvent(world, nk, `👑 ${k.name}의 새 왕이 되었다`);
  addHistory(world, { type: 'kingdom', text: `'${nk.name}'이(가) ${k.name}의 왕위를 이어받았다`, x: k.capitalX, y: k.capitalY, importance: 'minor' });
  return nk;
}

export function destroyKingdom(world, k, reason = 'collapse') {
  if (!k) return;
  const name = k.name;
  // 영토 해방
  for (let i = 0; i < world.owner.length; i++) {
    if (world.owner[i] === k.id) {
      world.owner[i] = 0;
      if (world.dirtyTerritory) world.dirtyTerritory.add(i);
    }
  }
  // 남은 건물 정리
  for (const bid of k.buildingIds.slice()) {
    const b = findBuilding(world, bid);
    if (b) destroyBuilding(world, b, { silent: true });
  }
  for (const other of world.kingdoms) {
    if (other !== k) delete other.relations[k.id];
  }
  const i = world.kingdoms.indexOf(k);
  if (i >= 0) world.kingdoms.splice(i, 1);
  if (world._kingdomById) world._kingdomById.delete(k.id);
  addHistory(world, {
    type: 'kingdom',
    text: `${name} 왕국이 역사 속으로 사라졌다...`,
    x: k.capitalX, y: k.capitalY, importance: 'major'
  });
  return name;
}

/* ─────────────────────────────────────────────
   왕국 스텝
   ───────────────────────────────────────────── */
export function stepKingdoms(world, dt) {
  const popByK = new Map();
  for (const c of world.creatures) {
    if (c.kind === 'human' && c.kingdomId) popByK.set(c.kingdomId, (popByK.get(c.kingdomId) || 0) + 1);
  }

  const ks = world.kingdoms.slice();
  for (const k of ks) {
    if (!k) continue;
    const pop = popByK.get(k.id) || 0;

    // 건물 집계
    const bCounts = { hall: 0, house: 0, farm: 0, tower: 0, wall: 0 };
    let farmGrow = 0;
    for (const bid of k.buildingIds) {
      const b = world._buildingById ? world._buildingById.get(bid) : world.buildings.find((x) => x.id === bid);
      if (!b || b.destroyed) continue;
      bCounts[b.type] = (bCounts[b.type] || 0) + 1;
      if (b.progress >= 1 && b.type === 'farm') farmGrow++;
      // 타워 공격
      if (b.progress >= 1 && b.type === 'tower') {
        b.towerCd = (b.towerCd || 0) - dt;
        if (b.towerCd <= 0) {
          const enemyIds = [];
          for (const key in k.relations) {
            if (k.relations[key] <= WAR_THRESHOLD) enemyIds.push(Number(key));
          }
          const target = nearestTowerTarget(world, b, enemyIds);
          if (target) {
            b.towerCd = 1.15;
            shootTowerArrow(world, b, target);
          } else {
            b.towerCd = 0.4;
          }
        }
      }
      // 불타는 건물
      if (b.burning > 0) {
        b.burning -= dt;
        damageBuilding(world, b, dt * 9, { cause: 'fire' });
        if (b.burning <= 0 && chance(world, 0.2)) b.burning = 0;
      }
    }

    // 자원
    k.food = Math.min(999, (k.food || 0) + farmGrow * dt * 0.18);
    k.gold = Math.min(999, (k.gold || 0) + pop * dt * 0.015);
    k.faith = Math.max(0, (k.faith || 0) - dt * 0.05);

    // 영토 확장
    k.expandTimer -= dt;
    if (k.expandTimer <= 0) {
      k.expandTimer = 0.45;
      expandKingdom(world, k, pop);
    }

    const atWar = Object.values(k.relations || {}).some((v) => v <= WAR_THRESHOLD);

    // AI
    k.aiTimer -= dt;
    if (k.aiTimer <= 0) {
      k.aiTimer = 2.0 + nextRandom(world) * 1.5;
      ensureMilitary(world, k);
      kingdomAI(world, k, pop, bCounts, atWar);
    }

    // 멸망 판정
    if (pop === 0) {
      k.emptyTimer = (k.emptyTimer || 0) + dt;
      if (k.emptyTimer > 28 || k.buildingIds.length === 0) {
        destroyKingdom(world, k, 'empty');
        continue;
      }
    } else {
      k.emptyTimer = 0;
    }

    // 왕이 없으면 새 왕
    if (pop > 0 && !k.kingId) {
      k.crisisTimer = (k.crisisTimer || 0) + dt;
      if (k.crisisTimer > 3) { k.crisisTimer = 0; ensureKing(world, k); }
    }
  }

  // 세계 단위 타이머: 결혼/출산
  world._familyTimer = (world._familyTimer || 0) - dt;
  if (world._familyTimer <= 0) {
    world._familyTimer = 3.2;
    autoMarryTick(world);
    autoBirthTick(world);
  }
  // 외교
  world._diploTimer = (world._diploTimer || 0) - dt;
  if (world._diploTimer <= 0) {
    world._diploTimer = 5.5;
    driftDiplomacy(world);
  }
}

function nearestTowerTarget(world, b, enemyIds) {
  let best = null, bestD = 9.5 * 9.5;
  for (const c of world.creatures) {
    if (c.dead) continue;
    const hostile = c.kind === 'zombie' || c.kind === 'dragon' || c.kind === 'wolf' ||
      (c.kind === 'human' && c.role === 'murderer') ||
      (c.kind === 'human' && c.kingdomId && enemyIds.includes(c.kingdomId));
    if (!hostile) continue;
    const d2 = (c.x - b.x) ** 2 + (c.y - b.y) ** 2;
    if (d2 < bestD) { bestD = d2; best = c; }
  }
  return best;
}

function shootTowerArrow(world, b, target) {
  const ox = b.x, oy = b.y - 0.8;
  const dx = target.x - ox, dy = target.y - oy;
  const d = Math.hypot(dx, dy) || 1;
  const speed = 17;
  world.projectiles.push({
    id: world.nextId++,
    type: 'arrow',
    x: ox, y: oy,
    vx: (dx / d) * speed, vy: (dy / d) * speed,
    damage: 13,
    ownerId: 0,
    kingdomId: b.kingdomId,
    targetId: target.id,
    life: 1.2
  });
  emitSfx(world, 'arrow');
}

export function getKingdomPopulation(world, k) {
  if (!k) return 0;
  let pop = 0;
  for (const c of world.creatures) {
    if (c.kind === 'human' && c.kingdomId === k.id && !c.dead) pop++;
  }
  return pop;
}

export function getKingdomSummary(world, k) {
  if (!k) return null;
  let pop = 0;
  let soldiers = 0;
  for (const c of world.creatures) {
    if (c.kind === 'human' && c.kingdomId === k.id && !c.dead) {
      pop++;
      if (c.role === 'soldier') soldiers++;
    }
  }
  let house = 0, farm = 0, tower = 0, wall = 0, hall = 0;
  for (const bid of k.buildingIds) {
    const b = findBuilding(world, bid);
    if (!b || b.destroyed) continue;
    if (b.type === 'house') house++;
    else if (b.type === 'farm') farm++;
    else if (b.type === 'tower') tower++;
    else if (b.type === 'wall') wall++;
    else if (b.type === 'hall') hall++;
  }
  const king = k.kingId ? findCreature(world, k.kingId) : null;
  const relations = [];
  for (const o of world.kingdoms) {
    if (o === k) continue;
    const rel = getRelation(k, o);
    relations.push({
      id: o.id, name: o.name, color: o.color, relation: rel,
      status: rel <= WAR_THRESHOLD ? 'war' : rel >= ALLIANCE_THRESHOLD ? 'alliance' : 'peace'
    });
  }
  return {
    id: k.id, name: k.name, color: k.color, colorLight: k.colorLight, colorDark: k.colorDark,
    government: k.government, kingName: king ? king.name : '없음',
    pop, capacity: 10 + house * 5, soldiers,
    buildings: { hall, house, farm, tower, wall, total: k.buildingIds.length },
    territory: k.territoryCount || 0,
    food: Math.round(k.food || 0), wood: Math.round(k.wood || 0), gold: Math.round(k.gold || 0),
    faith: Math.round(k.faith || 0), techLevel: k.techLevel || 1,
    era: ERA_NAMES[Math.min((k.techLevel || 1) - 1, ERA_NAMES.length - 1)],
    techProgress: Math.round(k.techProgress || 0), techNeed: techNeed(k),
    foundedYear: k.foundedYear, capitalX: k.capitalX, capitalY: k.capitalY,
    relations
  };
}
