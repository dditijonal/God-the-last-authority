/*
 * 월드 생성 · 프리셋 · 시뮬레이션 스텝 총괄
 * 타일맵(168×105) + 생물 + 왕국 + 재난 + 시간을 하나의 세계로 묶습니다.
 */
import {
  TILE, MAP_W, MAP_H, SIM_DT_MAX, DAYS_PER_SECOND, VISUAL_DAY_SECONDS, SAVE_VERSION, APP_VERSION,
  MAX_HISTORY, isWalkableTile, WAR_THRESHOLD
} from '../config/constants.js';
import {
  normalizeSeed, nextRandom, rand, randInt, chance, clamp, dist, hash2d
} from './rng.js';
import {
  generateTerrain, normalizePreset, tileAt, inBounds, terrainStats
} from './terrain.js';
import { addHistory } from './history.js';
import {
  stepCreatures, rebuildCreatureIndex, findCreature, spawnSheep, spawnWolf
} from './creatures.js';
import {
  stepKingdoms, createKingdom, rebuildKingdomIndexes, kingdomById
} from './kingdoms.js';
import { updateHazards, updateEffects, updateProjectiles } from './disasters.js';
import { stepPlayer } from './playerMode.js';
import { stepDivine, ensureLaws, randomNaturalDisaster } from './divine.js';
import { DEFAULT_LAWS, LAWS } from '../config/constants.js';
import { autoLifeEventTick } from '../compat/run.js';

function allocArrays(world) {
  const n = world.width * world.height;
  world.tiles = new Uint8Array(n);
  world.variant = new Uint8Array(n);
  world.scorch = new Uint8Array(n);
  world.flames = new Float32Array(n);
  world.moisture = new Uint8Array(n);
  world.plague = new Uint8Array(n);
  world.growth = new Uint8Array(n);
  world.owner = new Int16Array(n);
  world.occupied = new Int32Array(n);
}

export function createWorld(opts = {}) {
  const width = opts.width || MAP_W;
  const height = opts.height || MAP_H;
  const world = {
    saveVersion: SAVE_VERSION,
    version: APP_VERSION,
    width, height,
    seed: normalizeSeed(opts.seed !== undefined ? opts.seed : Math.floor(Math.random() * 2147483646) + 1),
    rngState: 1,
    preset: normalizePreset(opts.preset || 'archipelago'),
    timeDays: 0, year: 1, dayPhase: 0.12, simSeconds: 0,
    speed: 1, lastSpeed: 1,
    weather: { type: 'clear', remaining: 0 },
    nextId: 1,
    kingdoms: [], creatures: [], buildings: [], projectiles: [], effects: [], cracks: [],
    boats: [], graveyard: [],
    laws: { ...DEFAULT_LAWS },
    history: [], breaking: null, sfxQueue: [], shake: 0,
    player: { active: false, creatureId: 0, moveX: 0, moveY: 0, attackCooldown: 0, weapon: 'gun' },
    dirtyTiles: new Set(), dirtyTerritory: new Set(), terrainEpoch: 0,
    stats: { year: 1, pop: 0, humans: 0, zombies: 0, dragons: 0, sheep: 0, wolves: 0, murderers: 0, heroes: 0, kingdoms: 0, buildings: 0, fires: 0, plagueTiles: 0, warCount: 0 },
    _byId: new Map(), _buildingById: new Map(), _kingdomById: new Map(), _grid: null,
    _familyTimer: 0, _diploTimer: 0, _hazardTimer: 0, _weatherTick: 0, _acidTick: 0, _statsTick: 0
  };
  allocArrays(world);
  world._lifeEventTick = autoLifeEventTick;
  regenerateWorld(world, opts.preset || 'archipelago', world.seed, opts);
  return world;
}

function fillFlatTerrain(world) {
  const w = world.width, h = world.height, seed = world.seed;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let t = TILE.GRASS;
      let edge = Math.min(x, y, w - 1 - x, h - 1 - y);
      if (edge < 2) t = TILE.DEEP;
      else if (edge < 3) t = TILE.SHALLOW;
      else if (hash2d(x, y, seed + 5) > 0.86) t = TILE.FOREST;
      world.tiles[i] = t;
      world.variant[i] = Math.floor(hash2d(x, y, seed + 3) * 256);
      world.scorch[i] = 0;
      world.flames[i] = 0;
      world.plague[i] = 0;
      world.moisture[i] = 100;
      world.growth[i] = t === TILE.FOREST ? 160 : 0;
    }
  }
  world.terrainEpoch = (world.terrainEpoch || 0) + 1;
}

function populateInitial(world, opts) {
  const defaultCount = (world.width < 90 || world.height < 60) ? 1 : (world.preset === 'volcano' ? 1 : 3);
  const initial = opts.initialKingdoms !== undefined ? opts.initialKingdoms : defaultCount;
  const placed = [];
  let attempts = 0;
  while (placed.length < initial && attempts < 600) {
    attempts++;
    const x = randInt(world, Math.floor(world.width * 0.12), Math.floor(world.width * 0.88));
    const y = randInt(world, Math.floor(world.height * 0.14), Math.floor(world.height * 0.86));
    const t = tileAt(world, x, y);
    if (t !== TILE.GRASS && t !== TILE.SAND && t !== TILE.FOREST) continue;
    let ok = true;
    for (let dy = -2; dy <= 2 && ok; dy++) {
      for (let dx = -2; dx <= 2; dx++) {
        const tx = x + dx, ty = y + dy;
        if (!inBounds(world, tx, ty) || !isWalkableTile(tileAt(world, tx, ty))) { ok = false; break; }
      }
    }
    if (!ok) continue;
    if (world.owner[y * world.width + x] !== 0) continue;
    if (placed.some((p) => dist(p.x, p.y, x, y) < 28)) continue;
    // 주변에 숲/모래가 어느 정도 있는지 — 완전 심해 한가운데 방지
    const k = createKingdom(world, x, y, { populateCount: opts.populateCount !== undefined ? opts.populateCount : 3 });
    placed.push({ x, y, k });
  }
  if (placed.length === 0 && initial > 0) {
    // 재시도: 조건 완화
    for (let i = 0; i < 500; i++) {
      const x = randInt(world, 4, world.width - 5);
      const y = randInt(world, 4, world.height - 5);
      if (!isWalkableTile(tileAt(world, x, y))) continue;
      const k = createKingdom(world, x, y, { populateCount: 3 });
      placed.push({ x, y, k });
      break;
    }
  }
  // 야생 동물 (왕국 수도에서 일정 거리 떨어진 육지)
  if (placed.length > 0) {
    const wildSpot = (minDist) => {
      for (let i = 0; i < 200; i++) {
        const x = randInt(world, 3, world.width - 4);
        const y = randInt(world, 3, world.height - 4);
        if (!isWalkableTile(tileAt(world, x, y))) continue;
        if (world.owner[y * world.width + x] !== 0) continue;
        if (placed.some((p) => dist(p.x, p.y, x, y) < minDist)) continue;
        return { x, y };
      }
      return null;
    };
    const s1 = wildSpot(12);
    if (s1) {
      for (let i = 0; i < 6; i++) spawnBeastSafe(world, 'sheep', s1.x + rand(world, -3, 3), s1.y + rand(world, -3, 3));
    }
    const s2 = wildSpot(15);
    if (s2) {
      for (let i = 0; i < 5; i++) spawnBeastSafe(world, 'sheep', s2.x + rand(world, -3, 3), s2.y + rand(world, -3, 3));
      if (chance(world, 0.7)) {
        for (let i = 0; i < 2; i++) spawnBeastSafe(world, 'wolf', s2.x + rand(world, -4, 4), s2.y + rand(world, -4, 4));
      }
    }
  }
}

function spawnBeastSafe(world, kind, x, y) {
  if (kind === 'sheep') spawnSheep(world, x, y);
  else if (kind === 'wolf') spawnWolf(world, x, y);
}

export function regenerateWorld(world, preset = 'archipelago', seed, opts = {}) {
  if (seed !== undefined) world.seed = normalizeSeed(seed);
  else if (!world.seed) world.seed = normalizeSeed(12345);
  world.rngState = world.seed;
  world.preset = normalizePreset(preset);
  world.timeDays = 0;
  world.year = 1;
  world.dayPhase = 0.12;
  world.simSeconds = 0;
  world.speed = 1;
  world.lastSpeed = 1;
  world.weather = { type: 'clear', remaining: 0 };
  world.nextId = 1;
  world.kingdoms = [];
  world.creatures = [];
  world.buildings = [];
  world.projectiles = [];
  world.effects = [];
  world.cracks = [];
  world.boats = [];
  world.graveyard = [];
  if (!world.laws) world.laws = { ...DEFAULT_LAWS };
  world.history = [];
  world.breaking = null;
  world.sfxQueue = [];
  world.shake = 0;
  world.player = { active: false, creatureId: 0, moveX: 0, moveY: 0, attackCooldown: 0 };
  world.dirtyTiles = new Set();
  world.dirtyTerritory = new Set();
  world.owner.fill(0);
  world.occupied.fill(0);
  world._byId = new Map();
  world._buildingById = new Map();
  world._kingdomById = new Map();
  world._grid = null;
  world._familyTimer = 0;
  world._diploTimer = 0;
  world._hazardTimer = 0;
  world._weatherTick = 0;
  world._acidTick = 0;
  world._statsTick = 0;

  if (opts.flat) fillFlatTerrain(world);
  else generateTerrain(world, world.preset);

  if (opts.populate !== false) populateInitial(world, opts);
  rebuildCreatureIndex(world);
  rebuildKingdomIndexes(world);
  updateStats(world);
  world.dirtyTiles.clear();
  world.dirtyTerritory.clear();
  world.terrainEpoch = (world.terrainEpoch || 0) + 1;
  return world;
}

export function setSpeed(world, speed) {
  if (!world) return;
  if (speed <= 0) {
    if (world.speed > 0) world.lastSpeed = world.speed;
    world.speed = 0;
  } else {
    world.speed = speed;
    world.lastSpeed = speed;
  }
}

export function togglePause(world) {
  if (world.speed > 0) {
    world.lastSpeed = world.speed;
    world.speed = 0;
  } else {
    world.speed = world.lastSpeed || 1;
  }
  return world.speed;
}

/* ─────────────────────────────────────────────
   시뮬레이션 스텝
   ───────────────────────────────────────────── */
export function stepWorld(world, dt) {
  if (!world || world.speed <= 0) return;
  dt = Math.min(Math.max(dt, 0.0001), SIM_DT_MAX);
  world.timeDays += dt * DAYS_PER_SECOND;
  world.simSeconds = (world.simSeconds || 0) + dt;
  world.year = Math.floor(world.timeDays / 365) + 1;
  world.dayPhase = (world.dayPhase + dt / VISUAL_DAY_SECONDS) % 1;
  if (world.shake > 0) world.shake = Math.max(0, world.shake - dt * 14);

  ensureLaws(world);
  stepPlayer(world, dt);
  updateHazards(world, dt);
  updateEffects(world, dt);
  updateProjectiles(world, dt);
  stepKingdoms(world, dt);
  stepCreatures(world, dt);
  stepDivine(world, dt);
  // 법칙: 초고속 성장이면 하루가 더 빨리? — 대신 출산·건설·연구가 2배 (creatures/kingdoms 내부 처리)
  updateStats(world);
}

export function advanceWorld(world, realDt) {
  if (!world || world.speed <= 0) return;
  const scaled = Math.min(Math.max(realDt, 0), 0.12) * world.speed;
  let remaining = scaled;
  let guard = 0;
  while (remaining > 1e-6 && guard < 28) {
    const step = Math.min(remaining, SIM_DT_MAX);
    stepWorld(world, step);
    remaining -= step;
    guard++;
  }
}

/* ─────────────────────────────────────────────
   통계
   ───────────────────────────────────────────── */
export function updateStats(world) {
  const prev = world.stats || {};
  const s = {
    year: world.year,
    pop: 0, humans: 0, zombies: 0, dragons: 0, sheep: 0, wolves: 0,
    murderers: 0, heroes: 0, kings: 0, soldiers: 0,
    skeletons: 0, demons: 0, golems: 0, angels: 0, krakens: 0, ufos: 0, monsters: 0,
    elves: 0, orcs: 0, dwarves: 0, boats: (world.boats || []).length,
    kingdoms: world.kingdoms.length,
    buildings: world.buildings.length,
    fires: prev.fires || 0,
    plagueTiles: prev.plagueTiles || 0,
    lifeEvents: prev.lifeEvents || 0,
    warCount: 0,
    weather: world.weather ? world.weather.type : 'clear'
  };
  for (const c of world.creatures) {
    if (c.dead) continue;
    if (c.kind === 'human') {
      s.humans++;
      s.pop++;
      if (c.role === 'murderer') s.murderers++;
      if (c.role === 'hero') s.heroes++;
      if (c.role === 'king') s.kings++;
      if (c.role === 'soldier') s.soldiers++;
      if (c.species === 'elf') s.elves++;
      else if (c.species === 'orc') s.orcs++;
      else if (c.species === 'dwarf') s.dwarves++;
    } else if (c.kind === 'zombie') s.zombies++;
    else if (c.kind === 'dragon') s.dragons++;
    else if (c.kind === 'sheep') s.sheep++;
    else if (c.kind === 'wolf') s.wolves++;
    else if (c.kind === 'skeleton') s.skeletons++;
    else if (c.kind === 'demon') s.demons++;
    else if (c.kind === 'golem') s.golems++;
    else if (c.kind === 'angel') s.angels++;
    else if (c.kind === 'kraken') s.krakens++;
    else if (c.kind === 'ufo') s.ufos++;
  }
  s.monsters = s.zombies + s.dragons + s.skeletons + s.demons + s.golems + s.krakens + s.ufos + s.murderers;
  s.boats = (world.boats || []).length;
  // 왕국 간 전쟁 수
  const ks = world.kingdoms;
  for (let i = 0; i < ks.length; i++) {
    for (let j = i + 1; j < ks.length; j++) {
      if ((ks[i].relations[ks[j].id] ?? 0) <= WAR_THRESHOLD) s.warCount++;
    }
  }
  // 불/역병 타일 수는 가끔만
  world._statsTick = (world._statsTick || 0) + 1;
  if (world._statsTick % 24 === 0) {
    let fires = 0, plagueTiles = 0;
    const fl = world.flames, pl = world.plague;
    for (let i = 0; i < fl.length; i++) {
      if (fl[i] > 0) fires++;
      if (pl[i] > 0) plagueTiles++;
    }
    s.fires = fires;
    s.plagueTiles = plagueTiles;
  }
  world.stats = s;
  return s;
}

export function getWorldStats(world) {
  return world.stats || updateStats(world);
}

export function getTerrainStats(world) {
  return terrainStats(world);
}
