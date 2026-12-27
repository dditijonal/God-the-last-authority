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
