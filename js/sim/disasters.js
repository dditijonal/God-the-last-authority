/*
 * 재난 · 신의 장난감 — 번개·운석·핵폭탄·토네이도·불·비·역병·축복 비·폭죽·지진
 * + 화재/역병/날씨 지속 효과, 투사체(화살·총알·창) 업데이트
 */
import {
  TILE, DAYS_PER_SECOND, WAR_THRESHOLD, isWalkableTile, isWaterTile, isFlammableTile
} from '../config/constants.js';
import { nextRandom, rand, randInt, chance, clamp, dist } from './rng.js';
import {
  inBounds, tileAt, setTile, forEachInRadius, blastTerrain, scorchTile, markDirty,
  findWalkableNear, randomLandTile
} from './terrain.js';
import { addHistory } from './history.js';
import { emitSfx, addEffect, setShake, addCrack } from './events.js';
import {
  creaturesInRadius, nearestCreature, findCreature, damageCreature, killCreature,
  blessArea, addLifeEvent
} from './creatures.js';
import { kingdomById, damageBuilding, destroyBuilding } from './kingdoms.js';

export function locationName(world, x, y) {
  const tx = clamp(Math.floor(x), 0, world.width - 1);
  const ty = clamp(Math.floor(y), 0, world.height - 1);
  const owner = world.owner[ty * world.width + tx];
  if (owner) {
    const k = kingdomById(world, owner);
    if (k) return k.name;
  }
  // 주변 왕국 영토 탐색
  for (let r = 1; r <= 6; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = tx + dx, ny = ty + dy;
        if (!inBounds(world, nx, ny)) continue;
        const o = world.owner[ny * world.width + nx];
        if (o) {
          const k = kingdomById(world, o);
          if (k) return k.name;
        }
      }
    }
  }
  return '황야';
}

/* ─────────────────────────────────────────────
   불
   ───────────────────────────────────────────── */
export function igniteTile(world, x, y, intensity = 4) {
  if (!inBounds(world, x, y)) return false;
  const i = y * world.width + x;
  const t = world.tiles[i];
  const bid = world.occupied[i];
  const b = bid && world._buildingById ? world._buildingById.get(bid) : null;
  if (!isFlammableTile(t) && !b) return false;
  world.flames[i] = Math.max(world.flames[i] || 0, intensity);
  if (b && b.progress >= 0.2) b.burning = Math.max(b.burning || 0, 2.4);
  return true;
}

export function igniteRadius(world, cx, cy, radius, probability = 0.6, intensity = 4) {
  let count = 0;
  forEachInRadius(world, cx, cy, radius, (x, y) => {
    if (chance(world, probability) && igniteTile(world, x, y, intensity)) count++;
  });
  return count;
}

export function extinguishRadius(world, cx, cy, radius) {
  let count = 0;
  forEachInRadius(world, cx, cy, radius, (x, y, i) => {
    if (world.flames[i] > 0) { world.flames[i] = 0; count++; }
    if (world.plague[i] > 0) world.plague[i] = 0;
  });
  for (const b of world.buildings) {
    if (Math.hypot(b.x - cx, b.y - cy) <= radius + b.size * 0.5) b.burning = 0;
  }
  return count;
}

export function rainArea(world, x, y, radius = 4) {
  let extinguished = 0, grown = 0;
  forEachInRadius(world, x, y, radius, (px, py, i) => {
    if (world.flames[i] > 0) { world.flames[i] = 0; extinguished++; }
    if (world.plague[i] > 0) world.plague[i] = Math.max(0, world.plague[i] - 160);
    const t = world.tiles[i];
    world.moisture[i] = Math.min(255, world.moisture[i] + 90);
    if (t === TILE.FARM) {
      world.growth[i] = Math.min(255, world.growth[i] + 55);
      if (world.dirtyTiles) world.dirtyTiles.add(i);
      grown++;
    }
  });
  for (const b of world.buildings) {
    if (Math.hypot(b.x - x, b.y - y) <= radius + b.size * 0.5) b.burning = 0;
  }
  addEffect(world, { type: 'rain', x, y, radius, dur: 2.4 });
  emitSfx(world, 'rain');
  return { extinguished, grown };
}

/* ─────────────────────────────────────────────
   역병/산성비 · 축복 비 · 폭죽
   ───────────────────────────────────────────── */
export function plagueArea(world, x, y, radius = 4) {
  let tiles = 0, sick = 0;
  forEachInRadius(world, x, y, radius, (px, py, i) => {
    if (!isWalkableTile(world.tiles[i])) return;
    world.plague[i] = 255;
    if (world.dirtyTiles) world.dirtyTiles.add(i);
    tiles++;
  });
  for (const c of creaturesInRadius(world, x, y, radius)) {
    if (c.dead || c.immortal) continue;
    if (c.kind === 'human' && chance(world, 0.55)) {
      if (!c.sick) addLifeEvent(world, c, '☣️ 역병 안개를 마셔 병들었다');
      c.sick = true;
      sick++;
    } else if (c.kind === 'sheep' && chance(world, 0.35)) {
      c.sick = true; sick++;
    }
  }
  for (const b of world.buildings.slice()) {
    if (Math.hypot(b.x - x, b.y - y) <= radius + b.size * 0.5) damageBuilding(world, b, 16, { cause: 'plague' });
  }
  addEffect(world, { type: 'acid', x, y, radius, dur: 3.2 });
  emitSfx(world, 'rain');
  addHistory(world, {
    type: 'plague', text: `역병의 안개가 ${locationName(world, x, y)}을(를) 뒤덮었다`,
    x, y, importance: 'minor'
  });
  return { tiles, sick };
}

export function blessRain(world, x, y, radius = 4) {
  const count = blessArea(world, x, y, radius, { immortal: true, faith: true });
  forEachInRadius(world, x, y, radius, (px, py, i) => {
    if (world.plague[i] > 0) world.plague[i] = 0;
    if (world.flames[i] > 0) world.flames[i] = 0;
    world.growth[i] = Math.min(255, (world.growth[i] || 0) + 25);
  });
  addEffect(world, { type: 'bless', x, y, radius, dur: 2.4 });
  emitSfx(world, 'chime');
  if (count >= 3) {
    addHistory(world, {
      type: 'bless', text: `축복의 비가 내려 ${locationName(world, x, y)}에 황금빛 별가루가 쏟아졌다`,
      x, y, importance: 'minor'
    });
  }
  return count;
}

export function fireworks(world, x, y) {
  for (const c of creaturesInRadius(world, x, y, 7)) {
    if (c.kind === 'human' && !c.dead) c.mood = clamp((c.mood || 50) + 12, 0, 100);
  }
  addEffect(world, { type: 'fireworks', x, y, dur: 2.8, seed: randInt(world, 1, 99999) });
  emitSfx(world, 'pop');
  return true;
}

/* ─────────────────────────────────────────────
   번개
   ───────────────────────────────────────────── */
export function strikeLightning(world, x, y, opts = {}) {
  const r = opts.radius || 1.7;
  addEffect(world, { type: 'lightning', x, y, dur: 0.5, seed: randInt(world, 1, 99999) });
  addEffect(world, { type: 'flash', x, y, radius: 4.5, dur: 0.25 });
  setShake(world, 1.7);
  emitSfx(world, 'thunder');
  let ignited = 0, kills = 0;

  forEachInRadius(world, x, y, 1.3, (px, py) => {
    if (chance(world, 0.7) && igniteTile(world, px, py, 4)) ignited++;
  });
  if (chance(world, 0.5)) scorchTile(world, Math.floor(x), Math.floor(y), 140);

  for (const c of creaturesInRadius(world, x, y, r)) {
    if (c.dead) continue;
    const d = Math.hypot(c.x - x, c.y - y);
    const dmg = d < 0.9 ? 85 : 48;
    if (damageCreature(world, c, dmg, { cause: 'lightning', burn: 1.2 })) kills++;
  }
  for (const b of world.buildings.slice()) {
    const d = Math.hypot(b.x - x, b.y - y);
    if (d <= r + b.size * 0.5) damageBuilding(world, b, 48, { cause: 'lightning', burn: 1.5 });
  }
  if (kills > 0) {
    addHistory(world, {
      type: 'disaster', text: `번개가 ${locationName(world, x, y)}을(를) 강타해 ${kills}명이 쓰러졌다`,
      x, y, importance: 'minor'
    });
  }
  return { kills, ignited };
}

/* ─────────────────────────────────────────────
   운석
   ───────────────────────────────────────────── */
export function launchMeteor(world, x, y, opts = {}) {
  const radius = opts.radius || 4.4;
  const dur = opts.dur || 1.15;
  const sx = x - 30 - nextRandom(world) * 8;
  const sy = y - 26 - nextRandom(world) * 6;
  const e = addEffect(world, {
    type: 'meteor', x0: sx, y0: sy, x, y, dur, radius, impacted: false
  });
  emitSfx(world, 'meteor');
  return e;
}

function impactMeteor(world, e) {
  const x = e.x, y = e.y;
  const r = clamp(e.radius, 2, 10);
  blastTerrain(world, x, y, r, { lavaCore: Math.max(0.8, r * 0.22), scorchOuter: true, transformForest: true });
  setShake(world, 3.4);
  emitSfx(world, 'explosion');
  addEffect(world, { type: 'explosion', x, y, radius: r, dur: 0.9, color: '#ff8a3d' });
  addEffect(world, { type: 'ring', x, y, radius: r * 1.35, dur: 0.65, color: '#ffd18a' });
  let kills = 0;
  for (const c of creaturesInRadius(world, x, y, r + 1)) {
    if (c.dead) continue;
    const d = Math.hypot(c.x - x, c.y - y);
    const dmg = Math.max(24, 140 * (1 - d / (r + 1)));
    if (damageCreature(world, c, dmg, { cause: 'meteor', burn: 1.5 })) kills++;
  }
  for (const b of world.buildings.slice()) {
    const d = Math.hypot(b.x - x, b.y - y);
    if (d <= r + b.size * 0.6) damageBuilding(world, b, 220, { cause: 'meteor', burn: 2 });
  }
  igniteRadius(world, x, y, r + 2.2, 0.32, 4);
  addHistory(world, {
    type: 'disaster', text: `거대한 운석이 ${locationName(world, x, y)}에 떨어졌다!`,
    x, y, importance: 'major'
  });
  return kills;
}

/* ─────────────────────────────────────────────
   핵폭탄
   ───────────────────────────────────────────── */
export function dropNuke(world, x, y, opts = {}) {
  const radius = opts.radius || 12;
  const e = addEffect(world, { type: 'nuke', x, y, dur: 3.2, radius, applied: false });
  setShake(world, 4);
  emitSfx(world, 'meteor');
  return e;
}

function applyNuke(world, e) {
  const x = e.x, y = e.y, R = e.radius;
  blastTerrain(world, x, y, R, { lavaCore: 2.3, scorchOuter: true, transformForest: true });
  setShake(world, 15);
  emitSfx(world, 'nuke');
  let kills = 0, humans = 0;
  const list = world.creatures.slice();
  for (const c of list) {
    if (c.dead) continue;
    const d = Math.hypot(c.x - x, c.y - y);
    if (d <= R) {
      if (c.kind === 'human') humans++;
      if (c.immortal) { c.hp = 1; continue; }
      killCreature(world, c, 'nuke');
      kills++;
    } else if (d <= R + 4) {
      if (c.immortal) { c.hp = 1; continue; }
      damageCreature(world, c, 45, { cause: 'nuke', burn: 1.5 });
    }
  }
  for (const b of world.buildings.slice()) {
    const d = Math.hypot(b.x - x, b.y - y);
    if (d <= R + 1) destroyBuilding(world, b, { cause: 'nuke' });
    else if (d <= R + 4.5) damageBuilding(world, b, 90, { cause: 'nuke', burn: 2 });
  }
  addEffect(world, { type: 'ring', x, y, radius: R * 1.55, dur: 1.3, color: '#fff2b0' });
  addEffect(world, { type: 'flash', x, y, radius: R * 2.4, dur: 0.5, white: true });
  addHistory(world, {
    type: 'nuke', text: `핵폭발! ${locationName(world, x, y)} 지역이 잿더미가 되었다!`,
    x, y, importance: 'major'
  });
  return { kills, humans };
}

/* ─────────────────────────────────────────────
   토네이도
   ───────────────────────────────────────────── */
export function spawnTornado(world, x, y, opts = {}) {
  const land = findWalkableNear(world, x, y, 12);
  const e = addEffect(world, {
    type: 'tornado',
    x: land.x + 0.5, y: land.y + 0.5,
    vx: rand(world, -1.4, 1.4), vy: rand(world, -1.4, 1.4),
    dur: opts.dur || 26, radius: 3.3, phase: nextRandom(world) * 6.28
  });
  addHistory(world, {
    type: 'disaster', text: `거대한 토네이도가 ${locationName(world, x, y)}에 상륙했다!`,
    x: land.x, y: land.y, importance: 'major'
  });
  emitSfx(world, 'quake');
  setShake(world, 1.4);
  return e;
}

function updateTornado(world, e, dt) {
  const w = world.width, h = world.height;
  e.vx += (nextRandom(world) - 0.5) * dt * 3.4;
  e.vy += (nextRandom(world) - 0.5) * dt * 3.4;
  const sp = Math.hypot(e.vx, e.vy) || 1;
  const maxSp = 2.2;
  if (sp > maxSp) { e.vx = (e.vx / sp) * maxSp; e.vy = (e.vy / sp) * maxSp; }
  if (!e.landed) { e.landed = true; }
  e.x += e.vx * dt; e.y += e.vy * dt;
  if (e.x < 3) { e.x = 3; e.vx = Math.abs(e.vx); }
  if (e.x > w - 4) { e.x = w - 4; e.vx = -Math.abs(e.vx); }
  if (e.y < 3) { e.y = 3; e.vy = Math.abs(e.vy); }
  if (e.y > h - 4) { e.y = h - 4; e.vy = -Math.abs(e.vy); }
  e.phase += dt * 7.5;

  const R = e.radius;
  // 생물 흡입 · 회전 · 발사
  const list = world.creatures.slice();
  for (const c of list) {
    if (c.dead || c.kind === 'dragon') continue;
    const dx = e.x - c.x, dy = e.y - c.y;
    const d = Math.hypot(dx, dy) || 0.001;
    if (d < R + 0.7) {
      if (c.liftTimer <= 0 && chance(world, 0.5)) {
        c.liftTimer = rand(world, 0.8, 1.7);
        c.liftAngle = rand(world, 0, Math.PI * 2);
      }
      if (c.liftTimer > 0) {
        c.liftTimer -= dt;
        c.liftAngle += dt * 5.5;
        const orbit = 0.5 + Math.min(1.3, (1.7 - c.liftTimer) * 0.7);
        c.x = clamp(e.x + Math.cos(c.liftAngle + e.phase) * orbit, 0.5, w - 0.5);
        c.y = clamp(e.y + Math.sin(c.liftAngle + e.phase) * orbit, 0.5, h - 0.5);
        c.moving = true;
        c.animPhase += dt * 14;
        if (c.liftTimer <= 0) {
          const ang = c.liftAngle + 0.9;
          const dist = rand(world, 3.5, 7.5);
          const fx = clamp(c.x + Math.cos(ang) * dist, 1, w - 2);
          const fy = clamp(c.y + Math.sin(ang) * dist, 1, h - 2);
          const pos = findWalkableNear(world, fx, fy, 7);
          c.x = pos.x + 0.5; c.y = pos.y + 0.5;
          addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 0.9, dur: 0.45, color: '#cfd8e3' });
          if (!c.immortal) {
            if (c.kind === 'human') addLifeEvent(world, c, '🌪️ 토네이도에 휩쓸려 날아갔다');
            damageCreature(world, c, 20, { cause: 'tornado' });
          }
        }
      }
    } else if (d < R + 2.6) {
      // 약한 흡입력
      const nx = c.x + (dx / d) * dt * 1.7, ny = c.y + (dy / d) * dt * 1.7;
      const tt = tileAt(world, Math.floor(nx), Math.floor(ny));
      if (isWalkableTile(tt)) { c.x = nx; c.y = ny; }
    }
  }
  // 숲 뽑히기 + 건물 피해
  if (chance(world, 0.55)) {
    const tx = Math.floor(e.x + rand(world, -R, R));
    const ty = Math.floor(e.y + rand(world, -R, R));
    if (inBounds(world, tx, ty) && tileAt(world, tx, ty) === TILE.FOREST && dist(tx, ty, e.x, e.y) <= R) {
      setTile(world, tx, ty, TILE.GRASS);
      scorchTile(world, tx, ty, 40);
      addEffect(world, { type: 'chips', x: tx + 0.5, y: ty + 0.5, dur: 0.5 });
    }
  }
  for (const b of world.buildings.slice()) {
    const d = Math.hypot(b.x - e.x, b.y - e.y);
    if (d <= R + b.size * 0.5 && chance(world, 0.35)) {
      damageBuilding(world, b, dt * 26, { cause: 'tornado', burn: 0.5 });
    }
  }
  if (e.t >= e.dur) {
    addHistory(world, {
      type: 'disaster', text: '토네이도가 서서히 잦아들었다',
      x: e.x, y: e.y, importance: 'minor'
    });
  }
}

/* ─────────────────────────────────────────────
   지진
   ───────────────────────────────────────────── */
export function earthquake(world, x, y, opts = {}) {
  const radius = opts.radius || 12;
  setShake(world, 8.5);
  addEffect(world, { type: 'earthquake', x, y, dur: 2.5 });
  emitSfx(world, 'quake');
  const n = 6 + randInt(world, 0, 3);
  for (let i = 0; i < n; i++) {
    let cx = x + rand(world, -3, 3), cy = y + rand(world, -3, 3);
    let ang = nextRandom(world) * Math.PI * 2;
    const segs = 4 + randInt(world, 0, 3);
    for (let s = 0; s < segs; s++) {
      const nx = cx + Math.cos(ang) * rand(world, 1, 2.4);
      const ny = cy + Math.sin(ang) * rand(world, 1, 2.4);
      addCrack(world, cx, cy, nx, ny, 14);
      cx = nx; cy = ny;
      ang += rand(world, -0.9, 0.9);
    }
  }
  for (const b of world.buildings.slice()) {
    const d = Math.hypot(b.x - x, b.y - y);
    if (d <= radius + b.size * 0.5) {
      damageBuilding(world, b, b.maxHp * rand(world, 0.28, 0.6), { cause: 'earthquake' });
    }
  }
  for (const c of creaturesInRadius(world, x, y, radius)) {
    if (c.dead || c.kind === 'dragon' || c.immortal) continue;
    if (chance(world, 0.45)) damageCreature(world, c, 5, { cause: 'earthquake' });
  }
  addHistory(world, {
    type: 'disaster', text: `대지진이 ${locationName(world, x, y)}을(를) 뒤흔들었다!`,
    x, y, importance: 'major'
  });
  return { cracks: n };
}

/* ─────────────────────────────────────────────
   v3.1.0 광기 재난 — 블랙홀 · 차르 봄바 · 유성우 · 쓰나미 · 화산 · 금 비
   ───────────────────────────────────────────── */
export function spawnBlackhole(world, x, y, opts = {}) {
  const e = addEffect(world, { type: 'blackhole', x, y, dur: opts.dur || 9, radius: opts.radius || 7.5, absorbed: 0 });
  setShake(world, 2.4);
  emitSfx(world, 'quake');
  addHistory(world, { type: 'disaster', text: `🕳️ ${locationName(world, x, y)} 상공에 블랙홀이 열렸다!`, x, y, importance: 'major' });
  return e;
}

function updateBlackhole(world, e, dt) {
  const p = clamp(e.t / e.dur, 0, 1);
  const R = e.radius * (1 - p * 0.35) + 1.2;
  // 생물 흡입
  for (const c of world.creatures.slice()) {
    if (c.dead) continue;
    const dx = e.x - c.x, dy = e.y - c.y;
    const d = Math.hypot(dx, dy) || 0.001;
    if (d < R) {
      const pull = (1 - d / R) * 12 + 3;
      const nx = c.x + (dx / d) * pull * dt, ny = c.y + (dy / d) * pull * dt;
      c.x = clamp(nx, 0.5, world.width - 0.5); c.y = clamp(ny, 0.5, world.height - 0.5);
      c.moving = true; c.animPhase += dt * 12;
      c.facing = Math.atan2(dy, dx) + 1.57;
      if (d < 0.9 + p * 0.6) {
        if (c.kind !== 'kraken') { killCreature(world, c, 'blackhole', { absolute: true }); e.absorbed = (e.absorbed || 0) + 1; }
      }
    }
  }
  // 건물 흡수
  for (const b of world.buildings.slice()) {
    if (b.destroyed) continue;
    const d = Math.hypot(b.x - e.x, b.y - e.y);
    if (d < R * 0.75) destroyBuilding(world, b, { cause: 'blackhole', silent: true });
  }
  // 나무·지형 붕괴
  if (chance(world, 0.5)) {
    const a = nextRandom(world) * Math.PI * 2, rr = nextRandom(world) * R;
    const tx = Math.floor(e.x + Math.cos(a) * rr), ty = Math.floor(e.y + Math.sin(a) * rr);
    if (inBounds(world, tx, ty)) {
      const i = ty * world.width + tx;
      const t = world.tiles[i];
      if (t === TILE.FOREST) { setTile(world, tx, ty, TILE.GRASS); world.scorch[i] = Math.max(world.scorch[i], 200); addEffect(world, { type: 'chips', x: tx + 0.5, y: ty + 0.5, dur: 0.4 }); }
      else if ((t === TILE.GRASS || t === TILE.SAND) && p > 0.45 && chance(world, 0.35)) { setTile(world, tx, ty, TILE.DEEP); if (world.dirtyTiles) world.dirtyTiles.add(i); }
    }
  }
  if (e.t >= e.dur) {
    blastTerrain(world, e.x, e.y, 3.4, { lavaCore: 0, scorchOuter: true, transformWater: false });
    forEachInRadius(world, e.x, e.y, 2.6, (px, py, i) => { if (world.tiles[i] !== TILE.DEEP) { setTile(world, px, py, TILE.DEEP); if (world.dirtyTiles) world.dirtyTiles.add(i); } });
    addEffect(world, { type: 'ring', x: e.x, y: e.y, radius: 6, dur: 0.8, color: '#b48cff' });
    addHistory(world, { type: 'disaster', text: `🕳️ 블랙홀이 ${e.absorbed || 0}생명을 삼키고 지형을 붕괴시킨 뒤 닫혔다`, x: e.x, y: e.y, importance: 'major' });
  }
}

export function dropTsar(world, x, y, opts = {}) {
  const radius = opts.radius || 24;
  const e = addEffect(world, { type: 'tsar', x, y, dur: 6.5, radius, applied: false });
  setShake(world, 5);
  emitSfx(world, 'meteor');
  return e;
}

function applyTsar(world, e) {
  const x = e.x, y = e.y, R = e.radius;
  blastTerrain(world, x, y, R, { lavaCore: 4.5, scorchOuter: true, transformForest: true, transformWater: true });
  setShake(world, 22);
  emitSfx(world, 'nuke');
  let kills = 0;
  for (const c of world.creatures.slice()) {
    if (c.dead) continue;
    const d = Math.hypot(c.x - x, c.y - y);
    if (d <= R * 0.72) { if (c.immortal) { c.hp = 1; continue; } killCreature(world, c, 'tsar', { absolute: true }); kills++; }
    else if (d <= R * 1.25) { if (c.immortal) continue; damageCreature(world, c, 90, { cause: 'tsar', burn: 2.5, absolute: true }); }
  }
  for (const b of world.buildings.slice()) {
    const d = Math.hypot(b.x - x, b.y - y);
    if (d <= R * 0.85) destroyBuilding(world, b, { cause: 'tsar' });
    else if (d <= R * 1.3) damageBuilding(world, b, 160, { cause: 'tsar', burn: 3 });
  }
  addEffect(world, { type: 'ring', x, y, radius: R * 1.5, dur: 1.4, color: '#fff2b0' });
  addEffect(world, { type: 'ring', x, y, radius: R * 1.05, dur: 1.0, color: '#ffb14a' });
  addEffect(world, { type: 'ring', x, y, radius: R * 0.65, dur: 0.8, color: '#ffffff' });
  addEffect(world, { type: 'flash', x, y, radius: R * 2.6, dur: 0.6, white: true });
  addHistory(world, { type: 'nuke', text: `💥 차르 봄바 폭발!! ${locationName(world, x, y)}이(가) 통째로 사라졌다! (${kills}명 소멸)`, x, y, importance: 'major' });
  return { kills };
}

export function meteorShower(world, x, y, opts = {}) {
  const count = opts.count || (6 + Math.floor(nextRandom(world) * 5));
  const e = addEffect(world, { type: 'shower', x, y, dur: 3.8, count, fired: 0, nextFire: 0 });
  emitSfx(world, 'meteor');
  addHistory(world, { type: 'disaster', text: `🌠 ${locationName(world, x, y)} 상공에서 유성우가 쏟아진다! (${count}개)`, x, y, importance: 'major' });
  return e;
}

export function spawnTsunami(world, x, y, opts = {}) {
  // 클릭 지점 주변 바다 방향에서 육지 쪽으로 파도가 민다
  const water = [];
  for (let dy = -6; dy <= 6; dy++) for (let dx = -6; dx <= 6; dx++) {
    const nx = Math.floor(x) + dx, ny = Math.floor(y) + dy;
    if (inBounds(world, nx, ny) && isWaterTile(tileAt(world, nx, ny))) water.push({ dx, dy });
  }
  let dirX = 1, dirY = 0;
  if (water.length) {
    let sx = 0, sy = 0;
    for (const w2 of water) { sx += w2.dx; sy += w2.dy; }
    // 바다에서 육지로 = 반대 방향
    const len = Math.hypot(sx, sy) || 1;
    dirX = -sx / len; dirY = -sy / len;
    x = x + (-dirX) * 6; y = y + (-dirY) * 6;
  } else { const land = findWalkableNear(world, x, y, 10); x = land.x; y = land.y; }
  const e = addEffect(world, { type: 'tsunami', x, y, dirX, dirY, dur: opts.dur || 4.5, len: 18, width: 16, phase: 0 });
  setShake(world, 3.5);
  emitSfx(world, 'rain'); emitSfx(world, 'quake');
  addHistory(world, { type: 'disaster', text: `🌊 거대한 쓰나미가 ${locationName(world, x, y)} 해안으로 밀려온다!`, x, y, importance: 'major' });
  return e;
}

function updateTsunami(world, e, dt) {
  const speed = 8.5;
  e.x += e.dirX * speed * dt; e.y += e.dirY * speed * dt; e.phase += dt * 6;
  // 파도 선과 수직 방향 벡터
  const perpX = -e.dirY, perpY = e.dirX;
  for (let k = -e.width / 2; k <= e.width / 2; k += 0.8) {
    const bx = e.x + perpX * k, by = e.y + perpY * k;
    for (let f = -1.2; f <= 1.2; f += 0.8) {
      const px = bx + e.dirX * f, py = by + e.dirY * f;
      const tx = Math.floor(px), ty = Math.floor(py);
      if (!inBounds(world, tx, ty)) continue;
      const i = ty * world.width + tx;
      if (world.flames[i] > 0) { world.flames[i] = 0; if (world.dirtyTiles) world.dirtyTiles.add(i); }
      if (world.plague[i] > 0) world.plague[i] = 0;
      world.moisture[i] = Math.min(255, world.moisture[i] + 60);
    }
  }
  // 피해: 파도 근처 생물·건물
  for (const c of world.creatures.slice()) {
    if (c.dead || c.kind === 'kraken') continue;
    const rx = c.x - e.x, ry = c.y - e.y;
    const along = rx * e.dirX + ry * e.dirY;
    const side = Math.abs(rx * perpX + ry * perpY);
    if (Math.abs(along) < 1.6 && side < e.width / 2) {
      if (c.kind === 'dragon' || c.kind === 'angel' || c.kind === 'ufo') continue;
      if (!c.immortal && !(world.laws && world.laws.allImmortal)) damageCreature(world, c, 34, { cause: 'tsunami' });
      const push = 2.4 * dt * 6;
      const nx = c.x + e.dirX * push, ny = c.y + e.dirY * push;
      if (inBounds(world, Math.floor(nx), Math.floor(ny)) && isWalkableTile(tileAt(world, Math.floor(nx), Math.floor(ny)))) { c.x = nx; c.y = ny; }
    }
  }
  for (const b of world.buildings.slice()) {
    if (b.destroyed) continue;
    const rx = b.x - e.x, ry = b.y - e.y;
    const along = rx * e.dirX + ry * e.dirY;
    const side = Math.abs(rx * perpX + ry * perpY);
    if (Math.abs(along) < 2.2 && side < e.width / 2 + b.size * 0.5) damageBuilding(world, b, dt * 55, { cause: 'tsunami' });
  }
}

export function eruptVolcano(world, x, y, opts = {}) {
  const e = addEffect(world, { type: 'volcano', x, y, dur: opts.dur || 7, radius: 3.2 });
  blastTerrain(world, x, y, 2.4, { lavaCore: 1.7, scorchOuter: true, transformForest: true });
  forEachInRadius(world, x, y, 2.2, (px, py, i) => { if (world.tiles[i] !== TILE.LAVA && chance(world, 0.4)) setTile(world, px, py, TILE.MOUNTAIN); });
  setShake(world, 6);
  emitSfx(world, 'quake'); emitSfx(world, 'explosion');
  let kills = 0;
  for (const c of creaturesInRadius(world, x, y, 3.5)) {
    if (c.dead) continue;
    if (damageCreature(world, c, 60, { cause: 'volcano', burn: 2 })) kills++;
  }
  addHistory(world, { type: 'disaster', text: `🌋 화산 대폭발! ${locationName(world, x, y)}에 분화구가 열리고 용암이 흐른다!`, x, y, importance: 'major' });
  return { effect: e, kills };
}

function updateVolcano(world, e, dt) {
  // 용암류: 주변으로 흘러내림
  e.flowTimer = (e.flowTimer || 0) - dt;
  if (e.flowTimer <= 0) {
    e.flowTimer = 0.22;
    const src = [];
    forEachInRadius(world, e.x, e.y, e.radius + e.t * 0.6, (px, py, i) => { if (world.tiles[i] === TILE.LAVA) src.push({ x: px, y: py }); });
    if (src.length) {
      for (let k = 0; k < 3; k++) {
        const p = src[Math.floor(nextRandom(world) * src.length)];
        const d = [[1, 0], [-1, 0], [0, 1], [0, -1]][Math.floor(nextRandom(world) * 4)];
        const nx = p.x + d[0], ny = p.y + d[1];
        if (!inBounds(world, nx, ny)) continue;
        const ni = ny * world.width + nx;
        const tt = world.tiles[ni];
        if (tt === TILE.DEEP || tt === TILE.SHALLOW || tt === TILE.LAVA) continue;
        setTile(world, nx, ny, TILE.LAVA);
        if (world.dirtyTiles) world.dirtyTiles.add(ni);
      }
    }
    for (const c of creaturesInRadius(world, e.x, e.y, e.radius + e.t * 0.8 + 1)) {
      if (c.dead || c.kind === 'dragon') continue;
      c.burnTimer = Math.max(c.burnTimer || 0, 1.4);
    }
    if (chance(world, 0.5)) {
      const a = nextRandom(world) * 6.28;
      addEffect(world, { type: 'explosion', x: e.x + Math.cos(a) * e.radius * (0.5 + nextRandom(world)), y: e.y + Math.sin(a) * e.radius * (0.5 + nextRandom(world)), radius: 1.2, dur: 0.4, color: '#ff8a3d' });
    }
  }
}

export function goldRain(world, x, y) {
  const R = 8;
  let people = 0, treasury = 0;
  for (const c of creaturesInRadius(world, x, y, R)) {
    if (c.kind === 'human' && !c.dead) {
      c.wealth = (c.wealth || 0) + randInt(world, 150, 400);
      c.mood = clamp((c.mood || 50) + 18, 0, 100);
      addLifeEvent(world, c, '🪙 하늘에서 황금 비가 쏟아졌다');
      people++;
    }
  }
  for (const k of world.kingdoms) {
    if (Math.hypot(k.capitalX - x, k.capitalY - y) < R + 14) { k.gold = Math.min(999, (k.gold || 0) + 80); treasury++; }
  }
  addEffect(world, { type: 'goldrain', x, y, dur: 3.2, radius: R });
  emitSfx(world, 'coin');
  addHistory(world, { type: 'bless', text: `🪙 ${locationName(world, x, y)}에 황금 비가 쏟아졌다! (${people}명 부자, ${treasury}개 왕국 금고 가득)`, x, y, importance: 'minor' });
  return { people, treasury };
}

/* ─────────────────────────────────────────────
   날씨 (전역)
   ───────────────────────────────────────────── */
export const WEATHER_TYPES = Object.freeze({
  clear: { name: '맑음', emoji: '☀️' },
  rain: { name: '비', emoji: '🌧️' },
  snow: { name: '눈', emoji: '❄️' },
  acid: { name: '산성비', emoji: '☣️' }
});

export function setWeather(world, type, duration = 26) {
  if (!WEATHER_TYPES[type]) type = 'clear';
  world.weather = { type, remaining: type === 'clear' ? 0 : duration };
  return world.weather;
}

export function updateWeather(world, dt) {
  const wth = world.weather;
  if (!wth || wth.type === 'clear') return;
  wth.remaining -= dt;
  if (wth.remaining <= 0) {
    wth.type = 'clear';
    wth.remaining = 0;
    return;
  }
  if (wth.type === 'rain') {
    world._weatherTick = (world._weatherTick || 0) + dt;
    if (world._weatherTick >= 0.4) {
      world._weatherTick = 0;
      // 불 끄기 (일부)
      let off = 0;
      for (let k = 0; k < 6; k++) {
        const tx = Math.floor(nextRandom(world) * world.width);
        const ty = Math.floor(nextRandom(world) * world.height);
        const i = ty * world.width + tx;
        if (world.flames[i] > 0) { world.flames[i] = Math.max(0, world.flames[i] - 2.2); if (world.flames[i] <= 0) off++; }
        if (world.tiles[i] === TILE.FARM) {
          const prev = world.growth[i];
          world.growth[i] = Math.min(255, prev + 8);
          if (world.growth[i] !== prev && world.dirtyTiles) world.dirtyTiles.add(i);
        }
        world.moisture[i] = Math.min(255, world.moisture[i] + 20);
      }
    }
  } else if (wth.type === 'acid') {
    world._acidTick = (world._acidTick || 0) - dt;
    if (world._acidTick <= 0) {
      world._acidTick = 0.6;
      for (let k = 0; k < 4; k++) {
        const tx = Math.floor(nextRandom(world) * world.width);
        const ty = Math.floor(nextRandom(world) * world.height);
        const i = ty * world.width + tx;
        if (isWalkableTile(world.tiles[i])) {
          world.plague[i] = Math.min(255, (world.plague[i] || 0) + 80);
          if (world.dirtyTiles) world.dirtyTiles.add(i);
        }
      }
      for (const c of world.creatures) {
        if (c.kind === 'human' && !c.immortal && !c.sick && chance(world, 0.015)) {
          c.sick = true;
          addLifeEvent(world, c, '☣️ 산성비를 맞아 병들었다');
        }
      }
    }
  }
}

/* ─────────────────────────────────────────────
   화재 · 역병 지속 효과
   ───────────────────────────────────────────── */
export function updateHazards(world, dt) {
  updateWeather(world, dt);

  world._hazardTimer = (world._hazardTimer || 0) + dt;
  if (world._hazardTimer < 0.12) return;
  const step = world._hazardTimer;
  world._hazardTimer = 0;
  const w = world.width, h = world.height;
  const tiles = world.tiles, flames = world.flames, plague = world.plague;
  const raining = world.weather && world.weather.type === 'rain';
  const n = w * h;

  for (let i = 0; i < n; i++) {
    // ── 불 ──
    if (flames[i] > 0) {
      const x = i % w, y = (i - x) / w;
      flames[i] -= step * (raining ? 3.2 : 1.5);
      if (flames[i] <= 0) {
        flames[i] = 0;
        const t = tiles[i];
        if (t === TILE.FOREST) {
          tiles[i] = TILE.GRASS;
          world.scorch[i] = Math.max(world.scorch[i], 165);
          world.growth[i] = 0;
        } else if (t === TILE.GRASS || t === TILE.FARM) {
          world.scorch[i] = Math.max(world.scorch[i], 225);
          world.growth[i] = 0;
        }
        if (world.dirtyTiles) world.dirtyTiles.add(i);
      } else {
        // 번짐
        if (!raining) {
          const spreadBase = tiles[i] === TILE.FOREST ? 0.34 : tiles[i] === TILE.GRASS ? 0.16 : 0.1;
          const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
          for (let k = 0; k < 4; k++) {
            const nx = x + dirs[k][0], ny = y + dirs[k][1];
            if (nx < 0 || ny < 0 || nx >= w || ny >= h) continue;
            const j = ny * w + nx;
            if (flames[j] > 0) continue;
            const tt = tiles[j];
            const p = tt === TILE.FOREST ? spreadBase : tt === TILE.GRASS ? spreadBase * 0.5 : tt === TILE.FARM ? 0.06 : 0;
            if (p > 0 && nextRandom(world) < p * step * 2.2) {
              flames[j] = 3.5;
            }
          }
        }
        // 건물 불
        const bid = world.occupied[i];
        if (bid) {
          const b = world._buildingById ? world._buildingById.get(bid) : null;
          if (b && b.progress >= 0.2) b.burning = Math.max(b.burning || 0, 1.2);
        }
      }
    }
    // ── 역병 ──
    if (plague[i] > 0) {
      plague[i] -= step * 3.5;
      if (plague[i] < 0) plague[i] = 0;
      const x = i % w, y = (i - x) / w;
      if (plague[i] > 40 && nextRandom(world) < 0.05 * step) {
        const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
        const d = dirs[Math.floor(nextRandom(world) * 4)];
        const nx = x + d[0], ny = y + d[1];
        if (nx >= 0 && ny >= 0 && nx < w && ny < h) {
          const j = ny * w + nx;
          if (isWalkableTile(tiles[j]) && plague[j] < 120) {
            plague[j] = Math.min(255, plague[j] + 90);
            if (world.dirtyTiles) world.dirtyTiles.add(j);
          }
        }
      }
    }
  }

  // 역병 지역의 생물 감염
  for (const c of world.creatures) {
    if (c.dead || c.immortal || c.kind === 'dragon') continue;
    const idx = Math.floor(c.y) * w + Math.floor(c.x);
    if (idx < 0 || idx >= n) continue;
    if (plague[idx] > 70 && !c.sick && chance(world, 0.04)) {
      c.sick = true;
      if (c.kind === 'human') addLifeEvent(world, c, '☣️ 역병에 감염되었다');
    }
    if (flames[idx] > 0 && c.kind !== 'dragon') {
      c.burnTimer = Math.max(c.burnTimer || 0, 0.8);
    }
  }
}

/* ─────────────────────────────────────────────
   시각 효과 수명 · 투사체
   ───────────────────────────────────────────── */
export function updateEffects(world, dt) {
  for (let i = world.effects.length - 1; i >= 0; i--) {
    const e = world.effects[i];
    e.t += dt;
    if (e.type === 'meteor') {
      if (!e.impacted && e.t >= e.dur) {
        e.impacted = true;
        impactMeteor(world, e);
      }
      if (e.t >= e.dur + 0.1) world.effects.splice(i, 1);
      continue;
    }
    if (e.type === 'nuke') {
      if (!e.applied && e.t >= 0.32) {
        e.applied = true;
        applyNuke(world, e);
      }
      if (e.t >= e.dur) world.effects.splice(i, 1);
      continue;
    }
    if (e.type === 'tornado') {
      updateTornado(world, e, dt);
      if (e.t >= e.dur) world.effects.splice(i, 1);
      continue;
    }
    if (e.type === 'blackhole') {
      updateBlackhole(world, e, dt);
      if (e.t >= e.dur) world.effects.splice(i, 1);
      continue;
    }
    if (e.type === 'tsar') {
      if (!e.applied && e.t >= 0.5) { e.applied = true; applyTsar(world, e); }
      if (e.t >= e.dur) world.effects.splice(i, 1);
      continue;
    }
    if (e.type === 'shower') {
      e.nextFire -= dt;
      if (e.nextFire <= 0 && e.fired < e.count) {
        e.nextFire = rand(world, 0.25, 0.5);
        e.fired++;
        launchMeteor(world, e.x + rand(world, -7, 7), e.y + rand(world, -5.5, 5.5), { radius: rand(world, 2.6, 4.2) });
      }
      if (e.t >= e.dur && e.fired >= e.count) world.effects.splice(i, 1);
      continue;
    }
    if (e.type === 'tsunami') {
      updateTsunami(world, e, dt);
      if (e.t >= e.dur) world.effects.splice(i, 1);
      continue;
    }
    if (e.type === 'volcano') {
      updateVolcano(world, e, dt);
      if (e.t >= e.dur) world.effects.splice(i, 1);
      continue;
    }
    if (e.type === 'breath') {
      const d = e.ownerId ? findCreature(world, e.ownerId) : null;
      if (d && !d.dead) { e.x = d.x; e.y = d.y; e.angle = d.breathAngle; }
    }
    if (e.t >= e.dur) world.effects.splice(i, 1);
  }
  if (world.cracks && world.cracks.length) {
    for (let i = world.cracks.length - 1; i >= 0; i--) {
      world.cracks[i].life -= dt;
      if (world.cracks[i].life <= 0) world.cracks.splice(i, 1);
    }
  }
}

export function updateProjectiles(world, dt) {
  const list = world.projectiles;
  for (let i = list.length - 1; i >= 0; i--) {
    const p = list[i];
    p.life -= dt;
    if (p.life <= 0) { list.splice(i, 1); continue; }
    const speed = Math.hypot(p.vx, p.vy) || 1;
    const steps = Math.max(1, Math.ceil((speed * dt) / 0.55));
    let hit = false;
    for (let s = 0; s < steps && !hit; s++) {
      p.x += (p.vx * dt) / steps;
      p.y += (p.vy * dt) / steps;
      if (!inBounds(world, Math.floor(p.x), Math.floor(p.y))) { hit = true; break; }
      const target = nearestCreature(world, p.x, p.y, 0.72, (c) => {
        if (c.id === p.ownerId || c.dead) return false;
        if (p.type !== 'bullet' && p.kingdomId && c.kingdomId === p.kingdomId) return false;
        return true;
      });
      if (target) {
        const owner = p.ownerId ? findCreature(world, p.ownerId) : null;
        const sourceName = owner ? (owner.role === 'hero' ? `영웅 ${owner.name}` : owner.name) : null;
        const cause = p.type === 'bullet' ? 'bullet' : p.type === 'spear' ? 'hero' : 'arrow';
        damageCreature(world, target, p.damage, { sourceId: p.ownerId || 0, cause, sourceName });
        addEffect(world, { type: 'hit', x: p.x, y: p.y, dur: 0.22, color: p.type === 'bullet' ? '#ffe28a' : '#ffffff' });
        hit = true;
      }
    }
    if (hit) list.splice(i, 1);
  }
}
