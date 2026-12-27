#!/usr/bin/env node
/*
 * GOD: THE LAST AUTHORITY v3.0.0 — 통합 단위 테스트 (npm run test)
 * DOM/Canvas 없이 순수 시뮬레이션 모듈을 검증합니다.
 * 지형 · 생물 · 좀비 감염 · 드래곤 · 살인범 · 영웅 · 왕국/전쟁 · 브러시/재난 ·
 * 직접 조종(빙의)/결혼·출산 · 명령 해석기 · 저장 직렬화 · 월드 스텝
 */
import assert from 'node:assert/strict';
import {
  APP_VERSION, CACHE_VERSION, TILE, TILE_COUNT, TILE_INFO, TILE_PX, TERRITORY_PX,
  BRUSHES, BRUSH_BY_ID, BRUSH_CATEGORIES, BRUSH_SIZES, KINGDOM_PALETTE,
  PERSONALITY_TRAITS, WAR_THRESHOLD, ALLIANCE_THRESHOLD, GOVERNMENTS,
  isWalkableTile, isWaterTile, isFlammableTile, GUIDE_TABS, SCENARIOS, COMMAND_CHEATSHEET, KEYBOARD_HELP
} from '../js/config/constants.js';
import {
  createWorld, regenerateWorld, stepWorld, advanceWorld, updateStats, setSpeed, togglePause, getTerrainStats
} from '../js/sim/world.js';
import {
  generateTerrain, tileAt, setTile, paintTerrain, terrainStats, findWalkableNear,
  forEachInRadius, blastTerrain, scorchTile, normalizePreset, WORLD_PRESETS
} from '../js/sim/terrain.js';
import {
  createHuman, createBeast, spawnHumans, spawnSheep, spawnSheepGroup, spawnWolf, spawnWolfGroup,
  spawnZombie, spawnZombieGroup, spawnDragon, spawnDragonGroup, spawnMurderer, spawnHero, spawnPriest,
  spawnScholar, findCreature, nearestCreature, creaturesInRadius, damageCreature, killCreature,
  turnToZombie, blessCreature, curseCreature, makeKing, makeRich, makeImmortal, marryCreatures,
  giveBirth, blessArea, assignBestJob, stepCreatures, buildGrid, canStand
} from '../js/sim/creatures.js';
import {
  createKingdom, kingdomById, placeBuilding, completeBuilding, damageBuilding, destroyBuilding,
  nearestKingdomTo, getRelation, setRelation, isAtWar, isAllied, declareWar, makePeace, makeAlliance,
  worldWar, worldPeace, declareWorldAlliance, driftDiplomacy, revolution, techUp, addTechProgress,
  techNeed, ensureKing, ensureMilitary, destroyKingdom, getKingdomSummary, getKingdomPopulation,
  rebuildKingdomIndexes, findBuilding
} from '../js/sim/kingdoms.js';
import {
  strikeLightning, launchMeteor, dropNuke, spawnTornado, earthquake, fireworks, blessRain,
  rainArea, plagueArea, igniteTile, igniteRadius, extinguishRadius, setWeather, updateHazards,
  WEATHER_TYPES, locationName
} from '../js/sim/disasters.js';
import {
  canPossess, enterPossession, exitPossession, setPlayerMove, stepPlayer, performPlayerAction,
  getJobAction, findPlayerHostile
} from '../js/sim/playerMode.js';
import {
  parseCommand, executeCommand, splitCommandText, suggestExamples, resolveLocation,
  COMMAND_EXAMPLES
} from '../js/sim/commands.js';
import { applyBrush, applyDiplomacy } from '../js/sim/brushes.js';
import { addHistory, queryHistory, historyCounts, recentHistory } from '../js/sim/history.js';
import {
  serializeWorld, deserializeWorld, validateWorldData, estimateWorldSize, formatBytes,
  hasIndexedDB, saveWorldToDB, loadWorldFromDB, deleteWorldFromDB
} from '../js/sim/storage.js';
import { normalizeSeed, nextRandom, hash2d, fbm2d, clamp } from '../js/sim/rng.js';

let passed = 0;
let failed = 0;
const failures = [];
function section(title) { console.log('\n■ ' + title); }
function test(name, fn) {
  try {
    fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    failed++;
    failures.push(`${name}: ${e.message}`);
    console.log('  ✗ ' + name + ' — ' + e.message);
  }
}
async function testAsync(name, fn) {
  try {
    await fn();
    passed++;
    console.log('  ✓ ' + name);
  } catch (e) {
    failed++;
    failures.push(`${name}: ${e.message}`);
    console.log('  ✗ ' + name + ' — ' + e.message);
  }
}

function deepFinite(obj, path = 'world', seen = new Set()) {
  if (obj === null || obj === undefined) return;
  if (typeof obj === 'number') {
    assert.ok(Number.isFinite(obj), `${path} 가 유한한 숫자가 아님: ${obj}`);
    return;
  }
  if (typeof obj !== 'object') return;
  if (seen.has(obj)) return;
  seen.add(obj);
  if (obj instanceof Set || obj instanceof Map || typeof obj.then === 'function') return;
  if (ArrayBuffer.isView(obj)) {
    if (obj instanceof DataView) return;
    for (let i = 0; i < obj.length; i++) {
      assert.ok(Number.isFinite(obj[i]), `${path}[${i}] 가 유한한 숫자가 아님: ${obj[i]}`);
    }
    return;
  }
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) deepFinite(obj[i], `${path}[${i}]`, seen);
    return;
  }
  for (const k of Object.keys(obj)) {
    if (k.startsWith('_')) continue;
    deepFinite(obj[k], `${path}.${k}`, seen);
  }
}

function makeFlat(opts = {}) {
  const w = createWorld({
    width: opts.width || 84, height: opts.height || 56, seed: opts.seed !== undefined ? opts.seed : 7,
    flat: true, populate: false, initialKingdoms: 0, ...opts
  });
  setSpeed(w, 1);
  return w;
}

function sim(world, seconds, dt = 0.05) {
  if (world.speed <= 0) setSpeed(world, 1);
  const steps = Math.max(1, Math.round(seconds / dt));
  for (let i = 0; i < steps; i++) stepWorld(world, dt);
}

function makeFlatKingdom(opts = {}) {
  const w = makeFlat(opts);
  const k = createKingdom(w, opts.cx || 42, opts.cy || 28, { populateCount: opts.populateCount !== undefined ? opts.populateCount : 4 });
  rebuildKingdomIndexes(w);
  return { w, k };
}

/* 벽으로 둘러싸인 감옥 (이동 차단 테스트용) */
function boxIn(world, cx, cy) {
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      if (dx === 0 && dy === 0) continue;
      const x = cx + dx, y = cy + dy;
      setTile(world, x, y, TILE.MOUNTAIN);
      const i = y * world.width + x;
      world.occupied[i] = 0;
      world.owner[i] = 0;
    }
  }
  const ci = cy * world.width + cx;
  setTile(world, cx, cy, TILE.GRASS);
  world.occupied[ci] = 0;
}

function countKind(world, kind) {
  return world.creatures.filter((c) => c.kind === kind).length;
}
function countRole(world, role) {
  return world.creatures.filter((c) => c.role === role).length;
}

/* ============================================================
   A. 상수 · 월드 생성 · 프리셋
   ============================================================ */
section('A. 상수 · 월드 생성 · 프리셋');
test('버전 상수: v3.0.0 / gtla-v3.0.0', () => {
  assert.equal(APP_VERSION, '3.0.0');
  assert.equal(CACHE_VERSION, 'gtla-v3.0.0');
  assert.equal(WORLD_PRESETS.length, 4);
  assert.equal(GUIDE_TABS.length, 3);
  assert.equal(SCENARIOS.length, 5);
  assert.ok(COMMAND_CHEATSHEET.length >= 5);
  assert.ok(KEYBOARD_HELP.length >= 6);
});
test('타일 상수: 10종 · 이동 가능/물/불 타일 판정', () => {
  assert.equal(TILE_COUNT, 10);
  assert.equal(Object.keys(TILE_INFO).length, 10);
  assert.equal(TILE_PX, 16);
  assert.equal(TERRITORY_PX, 8);
  for (const t of [TILE.SAND, TILE.GRASS, TILE.FOREST, TILE.SNOW, TILE.ICE, TILE.FARM]) assert.ok(isWalkableTile(t));
  for (const t of [TILE.DEEP, TILE.SHALLOW, TILE.MOUNTAIN, TILE.LAVA]) assert.ok(!isWalkableTile(t));
  assert.ok(isWaterTile(TILE.DEEP) && isWaterTile(TILE.SHALLOW) && !isWaterTile(TILE.SAND));
  assert.ok(isFlammableTile(TILE.FOREST) && isFlammableTile(TILE.GRASS) && !isFlammableTile(TILE.SAND));
});
test('브러시 34종 · 카테고리 4개 · 크기 S/M/L', () => {
  assert.ok(BRUSHES.length >= 34, `브러시 ${BRUSHES.length}종`);
  assert.equal(BRUSH_CATEGORIES.length, 4);
  const cats = new Set(BRUSHES.map((b) => b.cat));
  assert.equal(cats.size, 4);
  const ids = new Set(BRUSHES.map((b) => b.id));
  assert.equal(ids.size, BRUSHES.length);
  for (const id of ['deep', 'shallow', 'sand', 'grass', 'forest', 'mountain', 'snow', 'lava', 'ice', 'farm',
    'human', 'sheep', 'wolf', 'zombie', 'dragon', 'murderer', 'hero', 'priest', 'scholar',
    'lightning', 'meteor', 'nuke', 'tornado', 'fire', 'rain', 'acid', 'blessrain', 'fireworks', 'earthquake',
    'war', 'peace', 'alliance', 'revolution', 'techup']) {
    assert.ok(BRUSH_BY_ID[id], `브러시 누락: ${id}`);
  }
  for (const b of BRUSHES) {
    assert.ok(b.emoji && b.label && b.hint && ['paint', 'point', 'diplomacy'].includes(b.mode), b.id);
  }
  assert.ok(BRUSH_SIZES.S.radius < BRUSH_SIZES.M.radius && BRUSH_SIZES.M.radius < BRUSH_SIZES.L.radius);
});
test('프리셋 4종 지형 생성: 육지 10~70% · 바다 30%+ · 문명 자동 탄생', () => {
  for (const preset of ['archipelago', 'continents', 'volcano', 'snow']) {
    const w = createWorld({ seed: 42, preset });
    const ts = terrainStats(w);
    const landPct = ts.land / ts.total;
    const waterPct = ts.water / ts.total;
    assert.ok(landPct > 0.10 && landPct < 0.72, `${preset} land ${landPct.toFixed(3)}`);
    assert.ok(waterPct > 0.28, `${preset} water ${waterPct.toFixed(3)}`);
    assert.equal(ts.counts.reduce((a, b) => a + b, 0), ts.total);
    assert.ok(w.kingdoms.length >= 1, `${preset} 왕국 ${w.kingdoms.length}`);
    assert.ok(w.stats.pop >= 4, `${preset} 인구 ${w.stats.pop}`);
    assert.ok(w.buildings.length >= 2, `${preset} 건물 ${w.buildings.length}`);
    assert.ok(w.history.length >= 1 && w.breaking, `${preset} 역사`);
    deepFinite(w.stats, preset + '.stats');
    assert.equal(w.preset, preset);
  }
});
test('같은 시드 = 같은 지형/왕국 (결정론적 생성)', () => {
  const a = createWorld({ seed: 12345, preset: 'archipelago' });
  const b = createWorld({ seed: 12345, preset: 'archipelago' });
  assert.equal(a.kingdoms.length, b.kingdoms.length);
  assert.deepEqual(a.kingdoms.map((k) => k.name), b.kingdoms.map((k) => k.name));
  for (let i = 0; i < a.tiles.length; i += 137) assert.equal(a.tiles[i], b.tiles[i]);
  assert.equal(a.rngState, b.rngState);
});
test('평탄 테스트 월드: 테두리 바다 · 내부 초원/숲', () => {
  const w = makeFlat({ width: 60, height: 40 });
  assert.equal(tileAt(w, 0, 0), TILE.DEEP);
  assert.equal(tileAt(w, 2, 5), TILE.SHALLOW);
  assert.ok(tileAt(w, 30, 20) === TILE.GRASS || tileAt(w, 30, 20) === TILE.FOREST);
  assert.equal(w.creatures.length, 0);
  assert.equal(w.kingdoms.length, 0);
  assert.equal(getTerrainStats(w).land > 1000, true);
});
test('normalizePreset 별칭 (군도/대륙/화산/설원)', () => {
  assert.equal(normalizePreset('군도'), 'archipelago');
  assert.equal(normalizePreset('대륙'), 'continents');
  assert.equal(normalizePreset('화산 섬'), 'volcano');
  assert.equal(normalizePreset('설원'), 'snow');
  assert.equal(normalizePreset('???'), 'archipelago');
});

/* ============================================================
   B. 지형 브러시 & 기본 조작
   ============================================================ */
section('B. 지형 브러시 · 타일 조작');
test('paintTerrain: 반경 안 타일 칠하기 + 더티 타일 기록', () => {
  const w = makeFlat();
  w.dirtyTiles.clear();
  const changed = paintTerrain(w, 20.5, 20.5, TILE.SAND, 3);
  assert.ok(changed > 10, `changed ${changed}`);
  assert.equal(tileAt(w, 20, 20), TILE.SAND);
  assert.ok(w.dirtyTiles.size > 0);
  w.dirtyTiles.clear();
  assert.equal(paintTerrain(w, 20.5, 20.5, TILE.SAND, 3), 0); // 이미 같으면 변화 0
});
test('지형 브러시 10종 — applyBrush 가 지정 타일로 칠함', () => {
  const map = { deep: TILE.DEEP, shallow: TILE.SHALLOW, sand: TILE.SAND, grass: TILE.GRASS, forest: TILE.FOREST, mountain: TILE.MOUNTAIN, snow: TILE.SNOW, lava: TILE.LAVA, ice: TILE.ICE, farm: TILE.FARM };
  for (const [id, type] of Object.entries(map)) {
    const w = makeFlat();
    const res = applyBrush(w, id, 30.5, 25.5, { radius: 2.5 });
    assert.equal(res.ok, true, id);
    assert.equal(tileAt(w, 30, 25), type, `${id} → ${type}`);
  }
});
test('용암 브러시: 일반 생물 소멸 · 불멸자는 안전한 곳으로 이동', () => {
  const w = makeFlat();
  const mortal = createHuman(w, 30, 25, { kingdomId: 0 });
  const immortal = createHuman(w, 30, 26, { kingdomId: 0 });
  mortal.thinkTimer = 99; immortal.thinkTimer = 99;
  makeImmortal(w, immortal);
  const res = applyBrush(w, 'lava', 30.5, 25.5, { radius: 3 });
  assert.equal(res.ok, true);
  assert.ok(mortal.dead || !findCreature(w, mortal.id));
  assert.ok(findCreature(w, immortal.id), '불멸자는 살아 있어야 함');
  assert.ok(isWalkableTile(tileAt(w, Math.floor(immortal.x), Math.floor(immortal.y))), '불멸자는 안전한 땅으로 이동');
  assert.ok(isWalkableTile(tileAt(w, Math.floor(immortal.x), Math.floor(immortal.y))));
});
test('바다 브러시: 영역 내 건물과 주민 소멸', () => {
  const { w, k } = makeFlatKingdom();
  const beforeBuildings = w.buildings.length;
  const beforeCreatures = w.creatures.length;
  const res = applyBrush(w, 'deep', k.capitalX + 0.5, k.capitalY + 0.5, { radius: 8 });
  assert.equal(res.ok, true);
  assert.ok(res.razed >= 1, `razed ${res.razed}`);
  assert.ok(w.buildings.length < beforeBuildings, '건물이 줄어야 함');
  assert.ok(w.creatures.length < beforeCreatures, '주민이 줄어야 함');
  assert.ok(res.killed >= 1);
});
test('blastTerrain: 숲 → 초원 + 그을음 · 중심 용암', () => {
  const w = makeFlat({ seed: 11 });
  // 확실히 숲 타일을 하나 찾음
  let fx = -1, fy = -1;
  for (let y = 5; y < w.height - 5 && fx < 0; y++) {
    for (let x = 5; x < w.width - 5; x++) {
      if (tileAt(w, x, y) === TILE.FOREST) { fx = x; fy = y; break; }
    }
  }
  assert.ok(fx > 0);
  let forestBefore = 0;
  for (let i = 0; i < w.tiles.length; i++) if (w.tiles[i] === TILE.FOREST) forestBefore++;
  blastTerrain(w, fx + 0.5, fy + 0.5, 3, { lavaCore: 1, scorchOuter: true, transformForest: true });
  assert.equal(tileAt(w, fx, fy), TILE.LAVA);
  const ts = terrainStats(w);
  assert.ok(ts.counts[TILE.FOREST] < forestBefore, `${forestBefore} → ${ts.counts[TILE.FOREST]}`);
  let scorched = 0;
  for (let i = 0; i < w.scorch.length; i++) if (w.scorch[i] > 30) scorched++;
  assert.ok(scorched > 10, `scorched ${scorched}`);
});
test('findWalkableNear: 물/산 위 → 가까운 이동 가능 타일 반환', () => {
  const w = makeFlat();
  setTile(w, 10, 10, TILE.DEEP);
  const pos = findWalkableNear(w, 10, 10, 5);
  assert.ok(isWalkableTile(tileAt(w, pos.x, pos.y)));
  assert.ok(Math.hypot(pos.x - 10, pos.y - 10) <= 5);
});

/* ============================================================
   C. 생물 기본 · 직업 · 자율 문명
   ============================================================ */
section('C. 생물 · 직업 · 자율 문명');
test('createHuman: 이름·성별·나이·체력·성격·능력치·사건', () => {
  const w = makeFlat();
  const c = createHuman(w, 20, 20, { age: 27 });
  assert.equal(c.kind, 'human');
  assert.ok(c.name.length >= 2);
  assert.ok(['m', 'f'].includes(c.gender));
  assert.ok(c.age > 26 && c.age < 28);
  assert.ok(c.hp > 0 && c.maxHp === c.hp);
  assert.ok(c.traits.length >= 1 && c.traits.length <= 3);
  for (const t of c.traits) assert.ok(PERSONALITY_TRAITS.includes(t));
  for (const key of ['strength', 'intelligence', 'charisma']) assert.ok(c.attrs[key] >= 1 && c.attrs[key] <= 10);
  assert.ok(c.events.length >= 1);
  assert.equal(findCreature(w, c.id), c);
});
test('spawnHumans: 빈 땅 → 새 왕국 건국 · 기존 영토 → 합류', () => {
  const { w, k } = makeFlatKingdom();
  const beforeK = w.kingdoms.length;
  const beforePop = countKind(w, 'human');
  const r1 = spawnHumans(w, k.capitalX + 1, k.capitalY + 1, 4);
  assert.equal(r1.joined, true);
  assert.equal(r1.kingdom.id, k.id);
  assert.equal(w.kingdoms.length, beforeK);
  assert.equal(countKind(w, 'human'), beforePop + 4);
  // 멀리 떨어진 빈 땅
  const r2 = spawnHumans(w, 70, 45, 4);
  assert.equal(r2.joined, false);
  assert.equal(w.kingdoms.length, beforeK + 1);
  assert.ok(r2.kingdom.name.length >= 2);
  assert.ok(w.history.some((e) => e.text.includes('건국')));
});
test('기본 동물/몬스터 소환: 양·늑대·좀비·드래곤', () => {
  const w = makeFlat();
  const s = spawnSheep(w, 20, 20);
  const wl = spawnWolf(w, 22, 20);
  const z = spawnZombie(w, 24, 20);
  const d = spawnDragon(w, 30, 20);
  assert.equal(s.kind, 'sheep'); assert.equal(wl.kind, 'wolf'); assert.equal(z.kind, 'zombie'); assert.equal(d.kind, 'dragon');
  assert.ok(d.hp > 200);
  assert.equal(countKind(w, 'sheep'), 1);
  spawnSheepGroup(w, 15, 15, 4);
  spawnWolfGroup(w, 12, 12, 3);
  spawnZombieGroup(w, 50, 30, 5);
  spawnDragonGroup(w, 60, 40, 2);
  assert.equal(countKind(w, 'sheep'), 5);
  assert.equal(countKind(w, 'wolf'), 4);
  assert.equal(countKind(w, 'zombie'), 6);
  assert.equal(countKind(w, 'dragon'), 3);
  assert.ok(w.history.some((e) => e.text.includes('드래곤 2마리') && e.importance === 'major'));
});
test('인간 AI: 이동·벌목/농사로 왕국 자원·영토가 실제로 변한다', () => {
  const { w, k } = makeFlatKingdom({ seed: 21 });
  assert.ok(k.territoryCount > 20);
  const startTerr = k.territoryCount;
  const startFood = k.food;
  const startWood = k.wood;
  let forestBefore = 0;
  for (let i = 0; i < w.tiles.length; i++) if (w.tiles[i] === TILE.FOREST) forestBefore++;
  const positions = w.creatures.map((c) => ({ id: c.id, x: c.x, y: c.y }));
  sim(w, 16);
  let moved = 0;
  for (const p of positions) {
    const c = findCreature(w, p.id);
    if (c && Math.hypot(c.x - p.x, c.y - p.y) > 0.5) moved++;
  }
  assert.ok(moved >= 1, '생물이 실제로 움직여야 함');
  let forestAfter = 0;
  for (let i = 0; i < w.tiles.length; i++) if (w.tiles[i] === TILE.FOREST) forestAfter++;
  const grew = k.food > startFood || w.growth.some((g) => g > 30 && g < 250);
  const chopped = k.wood > startWood || forestAfter < forestBefore;
  const expanded = k.territoryCount > startTerr;
  assert.ok(grew, `농사/food (${startFood} → ${k.food})`);
  assert.ok(chopped, `벌목 (wood ${startWood} → ${k.wood}, forest ${forestBefore} → ${forestAfter})`);
  assert.ok(expanded, `영토 확장 (${startTerr} → ${k.territoryCount})`);
});
test('건축가가 건설 현장을 지어 완공한다', () => {
  const { w, k } = makeFlatKingdom({ seed: 33 });
  k.wood = 200; k.gold = 200; k.food = 200;
  k.techLevel = 2;
  // 강제로 건설 현장 하나 배치
  const site = placeBuilding(w, k, 'house', k.capitalX + 5.5, k.capitalY + 0.5, { free: true });
  if (site) {
    assert.ok(site.progress < 1);
    // 건축가 임명
    const c = w.creatures.find((o) => o.kind === 'human' && o.role === 'citizen' && o.job !== 'child');
    if (c) { c.job = 'builder'; c.thinkTimer = 0; c.state = 'idle'; }
    sim(w, 14);
    assert.equal(site.progress, 1, `진행도 ${site.progress}`);
  }
  const before = w.buildings.length;
  sim(w, 8);
  assert.ok(w.buildings.length >= before - 1);
});

/* ============================================================
   D. 좀비 감염
   ============================================================ */
section('D. 좀비 감염');
test('좀비에게 물린 인간이 실제로 좀비로 변한다', () => {
  const w = makeFlat();
  boxIn(w, 30, 20);
  const human = createHuman(w, 30, 20, { kingdomId: 0, age: 25, scatter: 0 });
  human.x = 30.3; human.y = 20.5; human.hp = human.maxHp; human.thinkTimer = 999;
  const z = spawnZombie(w, 30, 20);
  z.x = 30.8; z.y = 20.5; z.thinkTimer = 0; z.attackCooldown = 0;
  buildGrid(w);
  // 첫 물림
  let bitten = false;
  for (let i = 0; i < 20 && !bitten; i++) {
    stepWorld(w, 0.05);
    if (human.infected) bitten = true;
  }
  assert.ok(bitten, '좀비가 인간을 물어 감염시켜야 함');
  assert.equal(human.kind, 'human');
  // 감염 타이머 1.8초 후 좀비로 변환
  sim(w, 2.5);
  assert.equal(human.kind, 'zombie', `감염 후 ${human.kind}`);
  assert.equal(human.role, 'zombie');
  assert.equal(human.kingdomId, 0);
  assert.ok(countKind(w, 'zombie') >= 2);
});
test('turnToZombie: 불멸자는 감염되지 않는다', () => {
  const w = makeFlat();
  const c = createHuman(w, 20, 20, { kingdomId: 0 });
  makeImmortal(w, c);
  const res = turnToZombie(w, c);
  assert.equal(res, null);
  assert.equal(c.kind, 'human');
});
test('좀비 무리는 가까운 인간을 추격한다', () => {
  const w = makeFlat();
  const h = createHuman(w, 40, 20, { kingdomId: 0 });
  h.thinkTimer = 999;
  const z = spawnZombie(w, 46, 20);
  z.x = 46.5; z.y = 20.5; z.thinkTimer = 0;
  buildGrid(w);
  const x0 = z.x;
  sim(w, 1.2);
  assert.equal(z.targetId, h.id, '좀비가 가까운 인간을 목표로 삼아야 함');
  assert.ok(z.x < x0 - 0.8, `좀비가 인간쪽으로 접근해야 함 (${x0.toFixed(1)} → ${z.x.toFixed(1)})`);
});

/* ============================================================
   E. 드래곤
   ============================================================ */
section('E. 드래곤');
test('드래곤: 마을을 향해 날아가 불을 뿜어 건물과 땅을 태운다', () => {
  const { w, k } = makeFlatKingdom({ seed: 41 });
  const hall = findBuilding(w, k.buildingIds[0]);
  const d = spawnDragon(w, hall.x + 2.5, hall.y + 0.5);
  d.thinkTimer = 0;
  d.breathCooldown = 0;
  d.breathTimer = 0;
  buildGrid(w);
  let breathing = false, flamesSeen = 0;
  for (let i = 0; i < 60; i++) {
    stepWorld(w, 0.05);
    if (d.breathing) breathing = true;
    let f = 0;
    for (let j = 0; j < w.flames.length; j++) if (w.flames[j] > 0) f++;
    flamesSeen = Math.max(flamesSeen, f);
    if (breathing && flamesSeen > 5) break;
  }
  assert.ok(breathing, '드래곤이 브레스를 사용해야 함');
  assert.ok(flamesSeen > 0, `불 타일 ${flamesSeen}`);
  const damaged = w.buildings.some((b) => b.hp < b.maxHp || b.burning > 0) || w.buildings.length < 3;
  assert.ok(damaged, '건물이 불타거나 손상되어야 함');
});
test('드래곤 처치 → 역사 속보 (major)', () => {
  const w = makeFlat();
  const d = spawnDragon(w, 30, 20);
  const killed = damageCreature(w, d, 9999, { cause: 'hero' });
  assert.equal(killed, true);
  assert.equal(findCreature(w, d.id), null);
  assert.ok(w.history.some((e) => e.type === 'dragon' && e.importance === 'major' && e.text.includes('쓰러졌다')));
  assert.ok(w.breaking && w.breaking.type === 'dragon');
});

/* ============================================================
   F. 살인범 · 영웅 · 성직자 · 학자 · 개입
   ============================================================ */
section('F. 살인범 · 영웅 · 성직자 · 학자 · 즉시 개입');
test('살인범: 주민을 공격해 살해하고 역사 속보를 남긴다', () => {
  const w = makeFlat();
  boxIn(w, 30, 20);
  const victim = createHuman(w, 30, 20, { kingdomId: 0, age: 30, scatter: 0 });
  victim.x = 30.5; victim.y = 20.5; victim.thinkTimer = 999; victim.state = 'idle';
  const killer = createHuman(w, 30, 20, { kingdomId: 0, role: 'murderer', job: 'murderer', age: 28, scatter: 0 });
  killer.x = 30.9; killer.y = 20.5; killer.thinkTimer = 0; killer.attackCooldown = 0;
  let killed = false;
  for (let i = 0; i < 200 && !killed; i++) {
    stepWorld(w, 0.05);
    if (victim.dead) killed = true;
  }
  assert.ok(killed, `살인마가 주민을 죽여야 함 (victim hp ${victim.hp})`);
  assert.equal(findCreature(w, victim.id), null);
  assert.ok(w.history.some((e) => e.type === 'murder' && e.importance === 'major' && e.text.includes('살해')));
  assert.ok(killer.kills >= 1);
});
test('영웅: 좀비·드래곤·살인범을 추격해 사냥한다', () => {
  const w = makeFlat();
  const z = spawnZombie(w, 36, 20);
  const hero = spawnHero(w, 30, 20);
  hero.thinkTimer = 0; hero.attackCooldown = 0;
  z.thinkTimer = 999;
  buildGrid(w);
  const hp0 = z.hp;
  sim(w, 5);
  const alive = findCreature(w, z.id);
  assert.ok(!alive || alive.hp < hp0, `영웅이 좀비를 공격해야 함 (${alive ? alive.hp : 'dead'} / ${hp0})`);
  assert.ok(findCreature(w, hero.id), '영웅 생존');
});
test('성직자: 주변을 축복하고 왕국 신앙을 올린다', () => {
  const { w, k } = makeFlatKingdom({ seed: 51 });
  k.faith = 30;
  const p = spawnPriest(w, k.capitalX + 1, k.capitalY + 1);
  p.workTimer = 0;
  const injured = w.creatures.find((c) => c.kind === 'human' && c.role !== 'priest');
  if (injured) injured.hp = 10;
  sim(w, 5);
  assert.ok(k.faith > 30, `신앙 ${k.faith} > 30`);
  assert.ok(p.role === 'priest');
  if (injured && !injured.dead) assert.ok(injured.blessed || injured.hp >= 10);
});
test('학자: 연구로 기술 레벨이 올라간다 (노벨상 이벤트)', () => {
  const { w, k } = makeFlatKingdom({ seed: 52 });
  k.techLevel = 1; k.techProgress = 0;
  const s = spawnScholar(w, k.capitalX + 1, k.capitalY + 1);
  s.workTimer = 0;
  sim(w, 3);
  assert.ok(k.techProgress > 0, `기술 진행도 ${k.techProgress}`);
  assert.equal(techNeed(k), 40);
  sim(w, 22);
  assert.ok(k.techLevel >= 2, `기술 Lv.${k.techLevel}`);
  assert.ok(w.history.some((e) => e.type === 'tech' && e.importance === 'major'));
});
test('즉시 개입: 축복·저주·왕으로·부자·불멸', () => {
  const { w, k } = makeFlatKingdom({ seed: 53 });
  const c = w.creatures.find((o) => o.kind === 'human' && o.role === 'citizen' && o.job !== 'child');
  // 축복
  c.hp = 5; c.sick = true; c.infected = true;
  blessCreature(w, c);
  assert.equal(c.hp, c.maxHp); assert.equal(c.blessed, true); assert.equal(c.sick, false); assert.equal(c.infected, false);
  // 부자
  makeRich(w, c, 5000);
  assert.ok(c.wealth >= 5000);
  // 불멸
  makeImmortal(w, c);
  assert.equal(c.immortal, true);
  // 왕으로
  const oldKing = k.kingId;
  const newKing = makeKing(w, c);
  assert.ok(newKing && newKing.id === k.id);
  assert.equal(k.kingId, c.id);
  assert.equal(c.role, 'king');
  assert.notEqual(k.kingId, oldKing);
  // 저주 → 다른 시민이 살인마로 변신
  const c2 = w.creatures.find((o) => o.kind === 'human' && o.role === 'citizen' && o.job !== 'child' && !o.immortal);
  if (c2) {
    const res = curseCreature(w, c2);
    assert.equal(res.turnedToMurderer, true);
    assert.equal(c2.role, 'murderer');
    assert.equal(c2.kingdomId, 0);
  }
});

/* ============================================================
   G. 왕국 · 외교 · 전쟁
   ============================================================ */
section('G. 왕국 · 영토 · 외교 · 전쟁');
test('createKingdom: 시청·집·농장·왕·영토·역사', () => {
  const { w, k } = makeFlatKingdom();
  assert.ok(k.name.length >= 2);
  assert.ok(k.color.startsWith('#'));
  assert.ok(k.buildingIds.length >= 2, `건물 ${k.buildingIds.length}`);
  assert.ok(k.territoryCount >= 20, `영토 ${k.territoryCount}`);
  const king = findCreature(w, k.kingId);
  assert.ok(king && king.role === 'king' && king.kingdomId === k.id);
  assert.ok(w.history.some((e) => e.type === 'kingdom' && e.text.includes(k.name) && e.importance === 'major'));
  const sum = getKingdomSummary(w, k);
  assert.equal(sum.name, k.name);
  assert.ok(sum.pop >= 5);
  assert.ok(sum.buildings.total >= 2);
});
test('영토 확장: 시간이 지나면 국경이 넓어진다', () => {
  const { w, k } = makeFlatKingdom({ seed: 61 });
  const before = k.territoryCount;
  sim(w, 4);
  assert.ok(k.territoryCount > before, `${before} → ${k.territoryCount}`);
});
test('전쟁 선포: 관계 -85 · 군사 징집 · 역사 속보', () => {
  const w = makeFlat();
  const a = createKingdom(w, 24, 28, { populateCount: 4 });
  const b = createKingdom(w, 62, 28, { populateCount: 4 });
  rebuildKingdomIndexes(w);
  const res = declareWar(w, a.id, b.id);
  assert.equal(res.ok, true);
  assert.ok(isAtWar(a, b));
  assert.ok(getRelation(a, b) <= WAR_THRESHOLD);
  assert.ok(w.history.some((e) => e.type === 'war' && e.importance === 'major'));
  assert.ok(w.breaking && w.breaking.type === 'war');
  const sol = w.creatures.filter((c) => c.role === 'soldier');
  assert.ok(sol.length >= 1, `징집된 병사 ${sol.length}`);
  assert.ok(sol.some((c) => c.kingdomId === a.id) || sol.some((c) => c.kingdomId === b.id));
});
test('전쟁 중 군사들이 실제로 교전해 피해를 입힌다', () => {
  const w = makeFlat();
  const a = createKingdom(w, 20, 28, { populateCount: 6 });
  const b = createKingdom(w, 54, 28, { populateCount: 6 });
  rebuildKingdomIndexes(w);
  for (const k of [a, b]) { k.wood = 80; k.gold = 80; k.food = 80; }
  declareWar(w, a.id, b.id);
  // 타워도 하나씩 지어 방어 화살이 날아가게
  placeBuilding(w, a, 'tower', a.capitalX + 3.5, a.capitalY + 0.5, { instant: true, free: true });
  placeBuilding(w, b, 'tower', b.capitalX - 3.5, b.capitalY + 0.5, { instant: true, free: true });
  let hpLost = 0, creaturesDied = 0, arrows = 0;
  const startHp = new Map(w.buildings.map((x) => [x.id, x.hp]));
  const startCreatures = w.creatures.length;
  for (let i = 0; i < 500; i++) { // 25초
    stepWorld(w, 0.05);
    arrows = Math.max(arrows, w.projectiles.length);
    if (w.creatures.length < startCreatures) creaturesDied = Math.max(creaturesDied, startCreatures - w.creatures.length);
    for (const bb of w.buildings) {
      const s = startHp.get(bb.id);
      if (s !== undefined && bb.hp < s) hpLost = Math.max(hpLost, s - bb.hp);
    }
    if (hpLost > 0 || creaturesDied > 0) break;
  }
  assert.ok(hpLost > 0 || creaturesDied > 0, `교전 피해 (hpLost ${hpLost}, died ${creaturesDied}, arrows ${arrows})`);
});
test('평화 협정 · 동맹 · 세계대전 · 세계 평화', () => {
  const w = makeFlat();
  const a = createKingdom(w, 18, 28, { populateCount: 2 });
  const b = createKingdom(w, 42, 28, { populateCount: 2 });
  const c = createKingdom(w, 66, 28, { populateCount: 2 });
  rebuildKingdomIndexes(w);
  assert.equal(worldWar(w), 3);
  assert.ok(isAtWar(a, b) && isAtWar(a, c) && isAtWar(b, c));
  const ended = worldPeace(w);
  assert.equal(ended, 3);
  assert.ok(!isAtWar(a, b) && !isAtWar(b, c));
  assert.ok(w.history.some((e) => e.type === 'peace' && e.importance === 'major'));
  const r = makeAlliance(w, a.id, b.id);
  assert.equal(r.ok, true);
  assert.ok(isAllied(a, b) && getRelation(a, b) >= ALLIANCE_THRESHOLD);
  assert.equal(makePeace(w, a.id, b.id).ok, true);
  assert.equal(declareWar(w, a.id, a.id).ok, false);
  declareWorldAlliance(w);
  assert.ok(isAllied(a, c));
});
test('혁명: 체제 전환 · 새 지도자 · 인구 폭발', () => {
  const { w, k } = makeFlatKingdom({ seed: 62 });
  const oldKingId = k.kingId;
  const pop0 = countKind(w, 'human');
  const gov0 = k.government;
  const r = revolution(w, k);
  assert.equal(r.ok, true);
  assert.notEqual(k.government, gov0);
  assert.ok(GOVERNMENTS.includes(k.government));
  assert.ok(r.newKing && r.newKing.id !== oldKingId, '새 지도자는 옛 왕과 달라야 함');
  assert.equal(k.kingId, r.newKing.id);
  assert.ok(countKind(w, 'human') >= pop0 + 3);
  const old = findCreature(w, oldKingId);
  if (old) assert.notEqual(old.role, 'king');
  assert.ok(w.history.some((e) => e.type === 'revolution' && e.importance === 'major'));
});
test('시대 업: 기술 레벨↑ · 학자 누적 진행', () => {
  const { w, k } = makeFlatKingdom({ seed: 63 });
  assert.equal(k.techLevel, 1);
  const era = techUp(w, k, true);
  assert.equal(k.techLevel, 2);
  assert.ok(era.includes('청동기'));
  assert.ok(w.history.some((e) => e.type === 'tech' && e.importance === 'major'));
  const lvl = k.techLevel;
  addTechProgress(w, k, techNeed(k) + 1);
  assert.equal(k.techLevel, lvl + 1);
});
test('왕국 멸망: 주민·건물이 모두 사라지면 역사 속으로', () => {
  const { w, k } = makeFlatKingdom({ seed: 64 });
  const name = k.name;
  for (const c of w.creatures.slice()) if (c.kingdomId === k.id) killCreature(w, c, 'test');
  for (const b of w.buildings.slice()) if (b.kingdomId === k.id) destroyBuilding(w, b, {});
  sim(w, 1);
  assert.ok(!w.kingdoms.some((x) => x.id === k.id));
  assert.ok(w.history.some((e) => e.text.includes(name) && e.text.includes('사라졌다')));
});
test('탑(tower): 사거리 내 좀비를 화살로 공격', () => {
  const { w, k } = makeFlatKingdom({ seed: 65 });
  const tb = placeBuilding(w, k, 'tower', k.capitalX + 3.5, k.capitalY + 0.5, { instant: true, free: true, force: true });
  assert.ok(tb);
  const z = spawnZombie(w, tb.x + 4.5, tb.y + 0.5);
  z.thinkTimer = 999;
  const hp0 = z.hp;
  sim(w, 2.5);
  const zz = findCreature(w, z.id);
  assert.ok(!zz || zz.hp < hp0, `탑이 좀비를 공격해야 함 (${zz ? zz.hp : 'dead'} / ${hp0})`);
});
test('getKingdomSummary / getKingdomPopulation', () => {
  const { w, k } = makeFlatKingdom({ seed: 66 });
  assert.equal(getKingdomPopulation(w, k), countKind(w, 'human'));
  const s = getKingdomSummary(w, k);
  assert.ok(s.pop >= 5 && s.capacity >= 10);
  assert.ok(s.era && s.kingName !== '없음');
  assert.ok(Array.isArray(s.relations));
});

/* ============================================================
   H. 재난 · 브러시
   ============================================================ */
section('H. 재난 · 브러시');
test('번개: 효과·효과음·화면 흔들림·감전 피해', () => {
  const w = makeFlat();
  const sheep = spawnSheep(w, 30.5, 20.5);
  const sh = spawnSheep(w, 31.2, 20.5);
  sheep.thinkTimer = 999; sh.thinkTimer = 999;
  w.sfxQueue.length = 0;
  const res = strikeLightning(w, 30.5, 20.5);
  assert.ok(w.effects.some((e) => e.type === 'lightning'));
  assert.ok(w.shake > 0.5, `shake ${w.shake}`);
  assert.ok(w.sfxQueue.includes('thunder'));
  assert.ok(!findCreature(w, sheep.id) || sheep.hp < sheep.maxHp || res.kills >= 1);
});
test('운석: 낙하 → 대폭발·분화구·용암·역사 속보', () => {
  const w = makeFlat({ seed: 71 });
  const sheep = spawnSheep(w, 40.5, 28.5);
  sheep.thinkTimer = 999;
  const before = tileAt(w, 40, 28);
  const e = launchMeteor(w, 40.5, 28.5);
  assert.equal(e.type, 'meteor');
  assert.ok(w.effects.some((x) => x.type === 'meteor'));
  w.sfxQueue.length = 0;
  sim(w, 1.5);
  assert.equal(tileAt(w, 40, 28), TILE.LAVA, `center was ${before}`);
  assert.ok(w.effects.some((x) => x.type === 'explosion') || w.effects.some((x) => x.type === 'ring') || w.history.some((h) => h.type === 'disaster' && h.text.includes('운석')));
  assert.ok(w.history.some((x) => x.type === 'disaster' && x.text.includes('운석') && x.importance === 'major'));
  assert.ok(!findCreature(w, sheep.id), '운석에 양이 휩쓸려야 함');
  assert.ok(w.shake > 0.5 || w.sfxQueue.includes('explosion'));
  assert.ok(w.breaking && w.breaking.text.includes('운석'));
});
test('핵폭탄: 버섯구름·광역 폐허·불멸자만 생존', () => {
  const { w, k } = makeFlatKingdom({ seed: 72 });
  const blessed = w.creatures.find((c) => c.kind === 'human');
  makeImmortal(w, blessed);
  const cBefore = w.creatures.length, bBefore = w.buildings.length;
  const e = dropNuke(w, k.capitalX + 0.5, k.capitalY + 0.5);
  assert.equal(e.type, 'nuke');
  assert.ok(w.effects.some((x) => x.type === 'nuke'));
  w.sfxQueue.length = 0;
  sim(w, 0.6);
  assert.ok(w.effects.some((x) => x.type === 'nuke'));
  assert.ok(w.shake > 3);
  assert.ok(w.sfxQueue.includes('nuke'));
  assert.ok(w.buildings.length < bBefore, `건물 ${bBefore} → ${w.buildings.length}`);
  assert.ok(w.creatures.length < cBefore, `생물 ${cBefore} → ${w.creatures.length}`);
  assert.ok(w.history.some((x) => x.type === 'nuke' && x.text.includes('핵폭발') && x.importance === 'major'));
  assert.ok(w.breaking && typeof w.breaking.text === 'string');
  assert.ok(findCreature(w, blessed.id), '불멸자는 살아 있어야 함');
  let scorched = 0, heavily = 0;
  for (let i = 0; i < w.scorch.length; i++) {
    if (w.scorch[i] > 40) scorched++;
    if (w.scorch[i] > 150) heavily++;
  }
  assert.ok(scorched > 180, `초토화 타일 ${scorched}`);
  assert.ok(heavily >= 20, `심한 그을음 타일 ${heavily}`);
  sim(w, 3.5);
  assert.ok(!w.effects.some((x) => x.type === 'nuke'));
});
test('토네이도: 제자리에 머물지 않고 이동하며 생물/숲을 휩쓸다', () => {
  const w = makeFlat({ seed: 73 });
  const sheepList = [];
  for (let i = 0; i < 6; i++) sheepList.push(spawnSheep(w, 38 + i * 0.4, 26 + i * 0.3));
  for (const s of sheepList) s.thinkTimer = 999;
  const e = spawnTornado(w, 40, 27, { dur: 4 });
  const x0 = e.x, y0 = e.y;
  assert.ok(w.history.some((h) => h.text.includes('토네이도') && h.importance === 'major'));
  let moved = false, sucked = false;
  for (let i = 0; i < 40; i++) {
    stepWorld(w, 0.05);
    if (Math.hypot(e.x - x0, e.y - y0) > 0.3) moved = true;
    if (w.creatures.some((c) => c.liftTimer > 0 || c.hp < c.maxHp)) sucked = true;
  }
  assert.ok(moved, '토네이도가 이동해야 함');
  assert.ok(sucked, '토네이도에 생물이 휩쓸려야 함');
  sim(w, 4);
  assert.ok(!w.effects.some((x) => x.type === 'tornado'), '지속시간 후 소멸');
});
test('불: 번지고 나면 숲이 초원+그을음으로 바뀐다', () => {
  const w = makeFlat({ seed: 74 });
  let fx = -1, fy = -1;
  for (let y = 8; y < w.height - 8 && fx < 0; y++) {
    for (let x = 8; x < w.width - 8; x++) {
      if (tileAt(w, x, y) === TILE.FOREST) {
        let okForest = true;
        for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) if (tileAt(w, x + dx, y + dy) === TILE.DEEP) okForest = false;
        if (okForest) { fx = x; fy = y; break; }
      }
    }
  }
  assert.ok(fx > 0);
  const ignited = igniteTile(w, fx, fy, 5);
  assert.equal(ignited, true);
  assert.ok(w.flames[fy * w.width + fx] > 0);
  w.sfxQueue.length = 0;
  sim(w, 4);
  assert.notEqual(tileAt(w, fx, fy), TILE.FOREST, '불이 난 숲은 결국 초원으로');
  let scorched = 0;
  for (let i = 0; i < w.scorch.length; i++) if (w.scorch[i] > 80) scorched++;
  assert.ok(scorched >= 1, `그을음 타일 ${scorched}`);
});
test('비/물폭탄: 불을 끄고 농작물을 키운다', () => {
  const w = makeFlat();
  const i = 25 * w.width + 25;
  setTile(w, 25, 25, TILE.FARM);
  w.growth[i] = 10;
  w.flames[i] = 6;
  w.flames[i + 1] = 5;
  w.sfxQueue.length = 0;
  const res = rainArea(w, 25.5, 25.5, 3);
  assert.equal(w.flames[i], 0);
  assert.equal(w.flames[i + 1], 0);
  assert.ok(res.extinguished >= 2);
  assert.ok(w.growth[i] > 10, `성장 ${w.growth[i]}`);
  assert.ok(w.effects.some((e) => e.type === 'rain'));
  assert.ok(w.sfxQueue.includes('rain'));
});
test('역병: 안개 타일·질병 감염·건물 손상', () => {
  const { w, k } = makeFlatKingdom({ seed: 75 });
  const humans = w.creatures.filter((c) => c.kind === 'human');
  for (const h of humans) h.thinkTimer = 999;
  const res = plagueArea(w, k.capitalX + 0.5, k.capitalY + 0.5, 5);
  assert.ok(res.tiles > 10, `역병 타일 ${res.tiles}`);
  assert.ok(res.sick >= 1, `감염자 ${res.sick}`);
  assert.ok(w.effects.some((e) => e.type === 'acid'));
  assert.ok(w.history.some((h) => h.type === 'plague'));
  // 병든 인간 체력이 실제로 줄어듦
  const sickOne = humans.find((h) => h.sick && findCreature(w, h.id));
  if (sickOne) {
    const hp0 = sickOne.hp;
    sim(w, 1.5);
    const s2 = findCreature(w, sickOne.id);
    assert.ok(!s2 || s2.hp < hp0 || s2.sick === false);
  }
});
test('축복 비: 회복·축복·불멸 부여·질병 정화', () => {
  const w = makeFlat();
  const a = createHuman(w, 30, 20, { kingdomId: 0 });
  const b = createHuman(w, 31, 20, { kingdomId: 0 });
  a.hp = 5; a.sick = true; a.infected = true;
  b.hp = 1; b.mood = 0;
  w.flames[20 * w.width + 30] = 5;
  const n = blessRain(w, 30.5, 20.5, 4);
  assert.ok(n >= 2, `축복 ${n}`);
  assert.equal(a.hp, a.maxHp);
  assert.equal(a.immortal, true);
  assert.equal(a.blessed, true);
  assert.equal(a.sick, false);
  assert.equal(a.infected, false);
  assert.equal(b.immortal, true);
  assert.equal(b.mood, 100);
  assert.equal(w.flames[20 * w.width + 30], 0);
  assert.ok(w.effects.some((e) => e.type === 'bless'));
  // 불멸자는 이후 번개·핵에도 살아남음
  damageCreature(w, a, 9999, { cause: 'test' });
  assert.ok(findCreature(w, a.id));
});
test('폭죽: 기분 상승 + 축제 효과', () => {
  const w = makeFlat();
  const c = createHuman(w, 30, 20, { kingdomId: 0 });
  c.mood = 30;
  const ok = fireworks(w, 30.5, 20.5);
  assert.equal(ok, true);
  assert.ok(c.mood > 30);
  assert.ok(w.effects.some((e) => e.type === 'fireworks'));
  assert.ok(w.sfxQueue.includes('pop'));
});
test('지진: 화면 흔들림·균열·건물 피해·역사 속보', () => {
  const { w, k } = makeFlatKingdom({ seed: 76 });
  for (const c of w.creatures) c.thinkTimer = 999;
  const res = earthquake(w, k.capitalX + 0.5, k.capitalY + 0.5, { radius: 12 });
  assert.ok(res.cracks >= 6);
  assert.ok(w.cracks.length >= 6);
  assert.ok(w.shake > 3, `shake ${w.shake}`);
  assert.ok(w.sfxQueue.includes('quake'));
  assert.ok(w.history.some((e) => e.text.includes('대지진') && e.importance === 'major'));
  const damaged = w.buildings.some((b) => b.hp < b.maxHp) || w.buildings.length < 2;
  assert.ok(damaged, '건물이 피해를 입어야 함');
  assert.ok(w.effects.some((e) => e.type === 'earthquake'));
});
test('날씨: 눈/비/산성비 설정과 지속시간 만료', () => {
  const w = makeFlat();
  setWeather(w, 'snow', 2);
  assert.equal(w.weather.type, 'snow');
  assert.equal(WEATHER_TYPES.snow.name, '눈');
  sim(w, 1);
  assert.equal(w.weather.type, 'snow');
  sim(w, 2);
  assert.equal(w.weather.type, 'clear');
  setWeather(w, 'rain', 5);
  setTile(w, 20, 20, TILE.FARM);
  const i = 20 * w.width + 20;
  w.growth[i] = 5;
  sim(w, 1.5);
  assert.ok(w.weather.type === 'rain' || w.weather.remaining > 0);
  setWeather(w, 'acid', 3);
  sim(w, 2);
  assert.ok(w.weather.remaining <= 3);
});
test('applyBrush: 재난·생명·문명 point 브러시 전부 실제 동작', () => {
  const pointBrushes = BRUSHES.filter((b) => b.mode === 'point');
  for (const b of pointBrushes) {
    const { w, k } = makeFlatKingdom({ seed: 80 });
    if (b.id === 'earthquake' || b.id === 'nuke' || b.id === 'tornado') {
      for (const c of w.creatures) c.thinkTimer = 999;
    }
    const res = applyBrush(w, b.id, k.capitalX + 0.5, k.capitalY + 0.5, { radius: 3 });
    assert.equal(res.ok, true, `${b.id}: ${res.message}`);
    assert.ok(res.message && res.message.length > 0, b.id);
  }
});
test('applyBrush: 외교 브러시 3종 (전쟁/평화/동맹)', () => {
  const w = makeFlat();
  const a = createKingdom(w, 22, 28, { populateCount: 2 });
  const b = createKingdom(w, 58, 28, { populateCount: 2 });
  rebuildKingdomIndexes(w);
  assert.equal(applyDiplomacy(w, 'war', a.id, b.id).ok, true);
  assert.ok(isAtWar(a, b));
  assert.equal(applyDiplomacy(w, 'peace', a.id, b.id).ok, true);
  assert.ok(!isAtWar(a, b));
  assert.equal(applyDiplomacy(w, 'alliance', a.id, b.id).ok, true);
  assert.ok(isAllied(a, b));
  assert.equal(applyDiplomacy(w, 'war', a.id, a.id).ok, false);
});

/* ============================================================
   I. 직접 조종(빙의) · 결혼·출산
   ============================================================ */
section('I. 직접 조종(빙의) · 결혼·출산');
test('빙의: 인간에게만 가능 · 진입/종료 · 상태 정리', () => {
  const w = makeFlat();
  const sheep = spawnSheep(w, 20, 20);
  assert.equal(canPossess(sheep), false);
  assert.equal(enterPossession(w, sheep.id).ok, false);
  const c = createHuman(w, 25, 20, { kingdomId: 0 });
  assert.equal(canPossess(c), true);
  const res = enterPossession(w, c.id);
  assert.equal(res.ok, true);
  assert.equal(w.player.active, true);
  assert.equal(w.player.creatureId, c.id);
  assert.equal(c.isPlayer, true);
  const out = exitPossession(w);
  assert.equal(out.ok, true);
  assert.equal(w.player.active, false);
  assert.equal(c.isPlayer, false);
});
test('빙의 이동: moveX/moveY 로 실제 좌표가 바뀐다', () => {
  const w = makeFlat();
  const c = createHuman(w, 25, 20, { kingdomId: 0 });
  enterPossession(w, c.id);
  const x0 = c.x, y0 = c.y;
  setPlayerMove(w, 1, 0);
  for (let i = 0; i < 20; i++) stepPlayer(w, 0.05);
  assert.ok(c.x > x0 + 1.5, `x ${x0} → ${c.x}`);
  setPlayerMove(w, 0, 1);
  for (let i = 0; i < 20; i++) stepPlayer(w, 0.05);
  assert.ok(c.y > y0 + 1.5, `y ${y0} → ${c.y}`);
  setPlayerMove(w, 0, 0);
  stepPlayer(w, 0.05);
  assert.equal(c.moving, false);
});
test('빙의 생활 액션: 일하기 · 운동 · 대화 · 강도', () => {
  const w = makeFlat();
  const p = createHuman(w, 30, 20, { kingdomId: 0, age: 28 });
  enterPossession(w, p.id);
  // 운동
  p.hp = 20; p.mood = 40;
  let r = performPlayerAction(w, 'exercise');
  assert.equal(r.ok, true);
  assert.ok(p.hp >= 38 && p.mood >= 46);
  // 대화
  const other = createHuman(w, 31, 20, { kingdomId: 0, age: 30 });
  r = performPlayerAction(w, 'talk');
  assert.equal(r.ok, true);
  assert.equal(p.friendId, other.id);
  assert.equal(other.friendId, p.id);
  // 강도
  other.wealth = 40;
  const w0 = p.wealth;
  r = performPlayerAction(w, 'rob');
  assert.equal(r.ok, true);
  assert.ok(p.wealth > w0 && other.wealth < 40);
  assert.equal(p.crimes, 1);
  assert.equal(p.wanted, true);
  // 일하기 (일반 직업 → +3G)
  const wealthBefore = p.wealth;
  r = performPlayerAction(w, 'work');
  assert.equal(r.ok, true);
  assert.ok(p.wealth >= wealthBefore + 3);
});
test('빙의 총/공격: 좀비를 향해 발사 → 총구 섬광·반동·소리·피해', () => {
  const w = makeFlat();
  const p = createHuman(w, 30, 20, { kingdomId: 0, age: 28 });
  enterPossession(w, p.id);
  const z = spawnZombie(w, 36, 20);
  z.x = 36.5; z.y = 20.5; z.thinkTimer = 999; z.hp = 200; z.maxHp = 200;
  buildGrid(w);
  w.sfxQueue.length = 0;
  const hp0 = z.hp;
  const r = performPlayerAction(w, 'gun');
  assert.equal(r.ok, true);
  assert.equal(r.fired, true);
  assert.ok(w.sfxQueue.includes('gun'));
  assert.ok(w.effects.some((e) => e.type === 'muzzle'));
  assert.ok(p.recoil > 0);
  assert.ok(w.projectiles.some((proj) => proj.type === 'bullet'));
  // 두 번째 발사는 쿨다운에 걸림
  const r2 = performPlayerAction(w, 'gun');
  assert.equal(r2.ok, false);
  // 총알이 좀비에게 명중할 때까지 진행
  for (let i = 0; i < 20; i++) stepWorld(w, 0.05);
  const zz = findCreature(w, z.id);
  assert.ok(!zz || zz.hp < hp0, `좀비 피격 (${zz ? zz.hp : 'dead'} / ${hp0})`);
});
test('빙의 결혼·출산: 2세 탄생 + 특성/능력치 유전', () => {
  const w = makeFlat();
  const p = createHuman(w, 30, 20, { kingdomId: 0, age: 28, gender: 'm', traits: ['용감한'], scatter: 0 });
  p.traits = ['용감한'];
  p.attrs = { strength: 7, intelligence: 5, charisma: 6 };
  const partner = createHuman(w, 31, 20, { kingdomId: 0, age: 26, gender: 'f', scatter: 0 });
  partner.traits = ['지혜로운'];
  partner.attrs = { strength: 4, intelligence: 8, charisma: 6 };
  partner.thinkTimer = 999;
  p.thinkTimer = 999;
  enterPossession(w, p.id);
  const r = performPlayerAction(w, 'marry');
  assert.equal(r.ok, true, r.message);
  assert.equal(p.spouseId, partner.id);
  assert.equal(partner.spouseId, p.id);
  assert.ok(r.childId > 0);
  const kid = findCreature(w, r.childId);
  assert.ok(kid && kid.kind === 'human');
  assert.equal(kid.age < 1, true);
  assert.equal(kid.job, 'child');
  assert.ok(kid.parentIds.includes(p.id) && kid.parentIds.includes(partner.id));
  assert.ok(kid.traits.length >= 1 && kid.traits.length <= 3);
  for (const t of kid.traits) assert.ok(PERSONALITY_TRAITS.includes(t));
  // 능력치 유전: 부모 평균에서 크게 벗어나지 않음 (돌연변이 ±2 + 반올림)
  const avgStr = (7 + 4) / 2, avgInt = (5 + 8) / 2;
  assert.ok(kid.attrs.strength >= 1 && kid.attrs.strength <= 10);
  assert.ok(Math.abs(kid.attrs.strength - avgStr) <= 3.1, `str ${kid.attrs.strength} vs ${avgStr}`);
  assert.ok(Math.abs(kid.attrs.intelligence - avgInt) <= 3.1, `int ${kid.attrs.intelligence} vs ${avgInt}`);
  assert.ok(p.childIds.includes(kid.id) && partner.childIds.includes(kid.id));
  assert.ok(kid.events.some((e) => e.text.includes('태어났다')));
  // 이미 결혼한 배우자가 가까이 있으면 두 번째 아이
  const r2 = performPlayerAction(w, 'marry');
  assert.equal(r2.ok, true, r2.message);
  assert.ok(r2.childId && r2.childId !== kid.id);
});
test('빙의 직업 전용: 왕 → 정치, 학자 → 연구', () => {
  const { w, k } = makeFlatKingdom({ seed: 91 });
  const king = findCreature(w, k.kingId);
  enterPossession(w, king.id);
  assert.equal(getJobAction(king.role, king.job).label, '정치');
  const gold0 = k.gold, faith0 = k.faith;
  let r = performPlayerAction(w, 'job');
  assert.equal(r.ok, true);
  assert.ok(r.message.includes('정치'));
  assert.ok(k.gold > gold0 && k.faith > faith0);
  exitPossession(w);
  const scholar = spawnScholar(w, k.capitalX + 1, k.capitalY + 1);
  scholar.thinkTimer = 999;
  enterPossession(w, scholar.id);
  assert.equal(getJobAction(scholar.role, scholar.job).label, '연구');
  k.techProgress = 0;
  r = performPlayerAction(w, 'job');
  assert.equal(r.ok, true);
  assert.ok(k.techProgress >= 30 || k.techLevel > 1);
  exitPossession(w);
});
test('결혼·출산 함수: 성인 미혼 남녀만, 자녀 링크 갱신', () => {
  const w = makeFlat();
  const a = createHuman(w, 20, 20, { kingdomId: 0, age: 20, gender: 'm' });
  const b = createHuman(w, 21, 20, { kingdomId: 0, age: 20, gender: 'f' });
  const child = createHuman(w, 20, 20, { kingdomId: 0, age: 5 });
  assert.equal(marryCreatures(w, a, child), null);
  assert.equal(marryCreatures(w, a, a), null);
  const res = marryCreatures(w, a, b);
  assert.ok(res);
  assert.equal(marryCreatures(w, a, b), null, '이미 결혼함');
  const kid = giveBirth(w, b, a);
  assert.ok(kid);
  assert.ok(w.history.some((e) => e.type === 'family'));
});

/* ============================================================
   J. 명령 해석기 (신의 말씀)
   ============================================================ */
section('J. 💬 신의 말씀 — 명령 해석기');
test('복합 명령 분리: 그리고/하고/쉼표', () => {
  const parts = splitCommandText('운석 떨어뜨리고 좀비 30마리');
  assert.equal(parts.length, 2);
  assert.ok(parts[0].includes('운석'), parts[0]);
  assert.equal(parts[1], '좀비 30마리');
  assert.equal(splitCommandText('비 내리고 눈 내려').length, 2);
  assert.equal(splitCommandText('서울에 운석, 도쿄에 지진').length, 2);
  assert.equal(splitCommandText('세계대전 그리고 평화').length, 2);
  const p = parseCommand('운석 떨어뜨리고 좀비 30마리');
  assert.equal(p.ok, true);
  assert.equal(p.intents.length, 2);
  assert.equal(p.intents[0].type, 'disaster');
  assert.equal(p.intents[0].disaster, 'meteor');
  assert.equal(p.intents[1].type, 'spawn');
  assert.equal(p.intents[1].kind, 'zombie');
  assert.equal(p.intents[1].count, 30);
});
test('알아듣지 못한 말: 가짜 성공 없이 예시 3개 제안 · 상태 불변', () => {
  const { w, k } = makeFlatKingdom({ seed: 101 });
  const before = { time: w.timeDays, creatures: w.creatures.length, history: w.history.length, rng: w.rngState };
  const r = executeCommand(w, '아무거나 맛있는거 추천해줘', {});
  assert.equal(r.ok, false);
  assert.equal(r.suggestions.length, 3);
  assert.ok(r.reply.includes('이해 못'));
  assert.equal(w.timeDays, before.time);
  assert.equal(w.creatures.length, before.creatures);
  assert.equal(w.history.length, before.history);
  assert.equal(w.rngState, before.rng);
  assert.ok(suggestExamples().length === 3);
  assert.ok(COMMAND_EXAMPLES.includes('좀비 50'));
});
test('"서울에 운석" → 수도에 운석 낙하', () => {
  const { w } = makeFlatKingdom({ seed: 102 });
  const r = executeCommand(w, '서울에 운석', {});
  assert.equal(r.ok, true);
  assert.ok(r.reply.includes('운석') && r.reply.includes('수도'), r.reply);
  assert.ok(w.effects.some((e) => e.type === 'meteor'));
  // '서울' = 가장 큰 왕국 수도
  const big = w.kingdoms.slice().sort((a, b) => (b.territoryCount || 0) - (a.territoryCount || 0))[0];
  const eff = w.effects.find((e) => e.type === 'meteor');
  assert.ok(Math.hypot(eff.x - (big.capitalX + 0.5), eff.y - (big.capitalY + 0.5)) < 1);
});
test('"좀비 50" · "드래곤 3마리" · "살인범 등장" · "영웅 등장"', () => {
  const { w } = makeFlatKingdom({ seed: 103 });
  let r = executeCommand(w, '좀비 50', {});
  assert.equal(r.ok, true);
  assert.equal(countKind(w, 'zombie'), 50);
  assert.ok(r.reply.includes('50'));
  r = executeCommand(w, '드래곤 3마리', {});
  assert.equal(r.ok, true);
  assert.equal(countKind(w, 'dragon'), 3);
  r = executeCommand(w, '살인범 등장', {});
  assert.equal(r.ok, true);
  assert.equal(countRole(w, 'murderer'), 1);
  r = executeCommand(w, '영웅 등장', {});
  assert.equal(r.ok, true);
  assert.equal(countRole(w, 'hero'), 1);
  assert.ok(w.history.some((e) => e.type === 'hero'));
});
test('"핵폭탄" → 핵폭발 연출 후 폐허', () => {
  const { w, k } = makeFlatKingdom({ seed: 104 });
  const r = executeCommand(w, '핵폭탄', {});
  assert.equal(r.ok, true);
  assert.ok(w.effects.some((e) => e.type === 'nuke'));
  sim(w, 0.8);
  assert.ok(w.history.some((e) => e.type === 'nuke' && e.text.includes('핵폭발')));
  assert.ok(w.buildings.length < 3 || w.creatures.length < 5);
});
test('"세계대전" · "평화" · "전쟁" · "동맹"', () => {
  const w = makeFlat();
  const a = createKingdom(w, 18, 28, { populateCount: 2 });
  const b = createKingdom(w, 42, 28, { populateCount: 2 });
  const c = createKingdom(w, 66, 28, { populateCount: 2 });
  rebuildKingdomIndexes(w);
  let r = executeCommand(w, '세계대전', {});
  assert.equal(r.ok, true);
  assert.ok(isAtWar(a, b) && isAtWar(b, c));
  r = executeCommand(w, '평화', {});
  assert.equal(r.ok, true);
  assert.ok(!isAtWar(a, b) && !isAtWar(b, c));
  r = executeCommand(w, '전쟁', {});
  assert.equal(r.ok, true);
  assert.ok(w.kingdoms.some((k) => Object.values(k.relations).some((v) => v <= WAR_THRESHOLD)));
  r = executeCommand(w, '동맹', {});
  assert.equal(r.ok, true);
  assert.ok(isAllied(a, b));
});
test('"모두 축복" · "부자 만들어" · "모두 불멸"', () => {
  const { w } = makeFlatKingdom({ seed: 105 });
  const humans = w.creatures.filter((c) => c.kind === 'human');
  for (const h of humans) h.hp = 5;
  let r = executeCommand(w, '모두 축복', {});
  assert.equal(r.ok, true);
  for (const h of humans) {
    if (!findCreature(w, h.id)) continue;
    assert.equal(h.hp, h.maxHp);
    assert.equal(h.blessed, true);
  }
  r = executeCommand(w, '부자 만들어', {});
  assert.equal(r.ok, true);
  for (const h of humans) if (findCreature(w, h.id)) assert.ok(h.wealth >= 5000);
  r = executeCommand(w, '모두 불멸', {});
  assert.equal(r.ok, true);
  for (const h of humans) if (findCreature(w, h.id)) assert.equal(h.immortal, true);
});
test('"눈 내려" · "시간 멈춰" · "다시 시작" · "3배속"', () => {
  const { w } = makeFlatKingdom({ seed: 106 });
  let r = executeCommand(w, '눈 내려', {});
  assert.equal(r.ok, true);
  assert.equal(w.weather.type, 'snow');
  r = executeCommand(w, '시간 멈춰', {});
  assert.equal(r.ok, true);
  assert.equal(w.speed, 0);
  const t0 = w.timeDays;
  advanceWorld(w, 0.5);
  assert.equal(w.timeDays, t0, '일시정지 중에는 시간이 멈춰야 함');
  r = executeCommand(w, '다시 시작', {});
  assert.equal(r.ok, true);
  assert.ok(w.speed > 0);
  r = executeCommand(w, '3배속', {});
  assert.equal(r.ok, true);
  assert.equal(w.speed, 3);
});
test('"혁명" · "시대 업" · "인구 2배" · "결혼시켜" · "아이 낳아"', () => {
  const { w, k } = makeFlatKingdom({ seed: 107 });
  const oldKing = k.kingId;
  let r = executeCommand(w, '혁명', {});
  assert.equal(r.ok, true);
  assert.notEqual(k.kingId, oldKing);
  const lv = k.techLevel;
  r = executeCommand(w, '시대 업', {});
  assert.equal(r.ok, true);
  assert.equal(k.techLevel, lv + 1);
  const pop0 = countKind(w, 'human');
  r = executeCommand(w, '결혼시켜', {});
  assert.equal(r.ok, true);
  r = executeCommand(w, '아이 낳아', {});
  assert.equal(r.ok, true);
  r = executeCommand(w, '인구 2배', {});
  assert.equal(r.ok, true);
  assert.ok(countKind(w, 'human') > pop0);
});
test('"초기화" → 새 세계 재생성 + 콜백 호출', () => {
  const { w } = makeFlatKingdom({ seed: 108 });
  w.timeDays = 5000;
  let called = false;
  const r = executeCommand(w, '초기화', { seed: 555, onRegenerate: () => { called = true; } });
  assert.equal(r.ok, true);
  assert.equal(called, true);
  assert.ok(w.timeDays < 100);
  assert.equal(w.seed, 555);
  assert.ok(w.kingdoms.length >= 1);
  assert.equal(w.preset, 'archipelago');
  assert.ok(w.history.some((e) => e.text.includes('건국')));
});
test('재난·생명 명령: 번개 5 · 산불 · 역병 · 축복 비 · 폭죽 · 지진 · 토네이도 · 양 10 · 늑대 5 · 성직자 3 · 학자 3', () => {
  const { w } = makeFlatKingdom({ seed: 109 });
  let r = executeCommand(w, '번개 5', {});
  assert.equal(r.ok, true);
  assert.equal(w.effects.filter((e) => e.type === 'lightning').length, 5);
  r = executeCommand(w, '산불', {});
  assert.equal(r.ok, true);
  assert.ok(w.flames.some((f) => f > 0));
  r = executeCommand(w, '역병', {});
  assert.equal(r.ok, true);
  assert.ok(w.plague.some((p) => p > 0));
  r = executeCommand(w, '폭죽', {});
  assert.equal(r.ok, true);
  assert.ok(w.effects.some((e) => e.type === 'fireworks'));
  r = executeCommand(w, '토네이도', {});
  assert.equal(r.ok, true);
  assert.ok(w.effects.some((e) => e.type === 'tornado'));
  r = executeCommand(w, '지진', {});
  assert.equal(r.ok, true);
  assert.ok(w.cracks.length > 0);
  const sheep0 = countKind(w, 'sheep');
  r = executeCommand(w, '양 10', {});
  assert.equal(r.ok, true);
  assert.equal(countKind(w, 'sheep'), sheep0 + 10);
  const wolf0 = countKind(w, 'wolf');
  r = executeCommand(w, '늑대 5', {});
  assert.equal(r.ok, true);
  assert.equal(countKind(w, 'wolf'), wolf0 + 5);
  const pr0 = countRole(w, 'priest');
  r = executeCommand(w, '성직자 3', {});
  assert.equal(r.ok, true);
  assert.equal(countRole(w, 'priest'), pr0 + 3);
  const sc0 = countRole(w, 'scholar');
  r = executeCommand(w, '학자 3', {});
  assert.equal(r.ok, true);
  assert.equal(countRole(w, 'scholar'), sc0 + 3);
  r = executeCommand(w, '축복 비', {});
  assert.equal(r.ok, true);
  assert.ok(w.effects.some((e) => e.type === 'bless'));
  const hu0 = countKind(w, 'human');
  r = executeCommand(w, '사람 10명', {});
  assert.equal(r.ok, true);
  assert.equal(countKind(w, 'human'), hu0 + 10);
});
test('복합 명령 실행: "운석 떨어뜨리고 좀비 30마리"', () => {
  const { w } = makeFlatKingdom({ seed: 110 });
  const z0 = countKind(w, 'zombie');
  const r = executeCommand(w, '운석 떨어뜨리고 좀비 30마리', { at: { x: 42, y: 28 } });
  assert.equal(r.ok, true);
  assert.equal(r.executed, 2);
  assert.ok(w.effects.some((e) => e.type === 'meteor'));
  assert.equal(countKind(w, 'zombie'), z0 + 30);
});
test('resolveLocation: 왕국명·서울 별칭·인물 이름·화면 중심 폴백', () => {
  const { w, k } = makeFlatKingdom({ seed: 111 });
  const loc = resolveLocation(w, k.name, {});
  assert.equal(loc.found, true);
  assert.ok(Math.hypot(loc.x - (k.capitalX + 0.5), loc.y - (k.capitalY + 0.5)) < 0.01);
  const seoul = resolveLocation(w, '서울', {});
  assert.equal(seoul.found, true);
  const none = resolveLocation(w, '없는지명', { at: { x: 10, y: 10 } });
  assert.equal(none.found, false);
  assert.equal(none.x, 10);
});
test('시나리오 정의 5종 유효', () => {
  const ids = SCENARIOS.map((s) => s.id);
  assert.deepEqual(ids, ['war', 'zombie', 'dragon', 'reconcile', 'life']);
  for (const s of SCENARIOS) assert.ok(s.emoji && s.title && s.desc);
});

/* ============================================================
   K. 역사 기록
   ============================================================ */
section('K. 역사 기록 · 속보');
test('addHistory: 연도 기록 · major 가 breaking 설정 · 조회/집계', () => {
  const w = makeFlat();
  w.year = 3; w.timeDays = 2 * 365 + 10;
  const minor = addHistory(w, { type: 'kingdom', text: '작은 소식', x: 1, y: 2, importance: 'minor' });
  assert.equal(minor.year, 3);
  assert.equal(w.breaking, null);
  const major = addHistory(w, { type: 'war', text: '큰 전쟁!', x: 5, y: 6, importance: 'major', icon: '⚔️' });
  assert.equal(w.breaking, major);
  assert.ok(major.text.includes('⚔️'));
  assert.equal(queryHistory(w, 'war').length, 1);
  assert.equal(historyCounts(w).major, 1);
  assert.equal(recentHistory(w, 1)[0].id, major.id);
  for (let i = 0; i < 450; i++) addHistory(w, { type: 'event', text: 'x' + i, importance: 'minor' });
  assert.ok(w.history.length <= 400, `history ${w.history.length}`);
});

/* ============================================================
   L. 저장 직렬화
   ============================================================ */
section('L. 저장 직렬화 · IndexedDB');
test('serializeWorld / deserializeWorld 왕복 보존', () => {
  const w = createWorld({ seed: 31415, preset: 'continents' });
  w.kingdoms[0].wood = 77;
  addHistory(w, { type: 'test', text: '저장 테스트', importance: 'minor' });
  const data = serializeWorld(w);
  assert.equal(data.saveVersion, 3);
  assert.equal(data.appVersion, '3.0.0');
  assert.equal(typeof data.arrays.tiles, 'string');
  assert.ok(validateWorldData(data).ok);
  assert.equal(data.creatures.length, w.creatures.length);
  const w2 = deserializeWorld(data);
  assert.equal(w2.width, w.width);
  assert.equal(w2.height, w.height);
  assert.equal(w2.seed, w.seed);
  assert.equal(w2.preset, w.preset);
  assert.equal(w2.year, w.year);
  assert.ok(Math.abs(w2.timeDays - w.timeDays) < 1e-9);
  assert.equal(w2.rngState, w.rngState);
  assert.equal(w2.tiles.length, w.tiles.length);
  for (let i = 0; i < w.tiles.length; i += 53) {
    assert.equal(w2.tiles[i], w.tiles[i]);
    assert.equal(w2.variant[i], w.variant[i]);
    assert.equal(w2.owner[i], w.owner[i]);
  }
  assert.equal(w2.creatures.length, w.creatures.length);
  assert.deepEqual(w2.creatures.map((c) => c.name), w.creatures.map((c) => c.name));
  assert.deepEqual(w2.creatures.map((c) => c.id), w.creatures.map((c) => c.id));
  assert.equal(w2.kingdoms.length, w.kingdoms.length);
  assert.deepEqual(w2.kingdoms.map((k) => k.name), w.kingdoms.map((k) => k.name));
  assert.equal(w2.kingdoms[0].wood, 77);
  assert.equal(w2.buildings.length, w.buildings.length);
  assert.equal(w2.history.length, w.history.length);
  assert.equal(w2.history[w2.history.length - 1].text, '저장 테스트');
  assert.equal(w2.player.active, false);
  // 인덱스 재구축 확인
  assert.equal(findCreature(w2, w2.creatures[0].id), w2.creatures[0]);
  assert.equal(kingdomById(w2, w2.kingdoms[0].id), w2.kingdoms[0]);
  // 불러온 뒤에도 시뮬레이션이 정상 동작
  sim(w2, 1.5);
  assert.ok(w2.stats.pop >= 0 && Number.isFinite(w2.stats.pop));
  deepFinite(w2.stats, 'loaded.stats');
});
test('validateWorldData: 손상된 데이터 거부', () => {
  assert.equal(validateWorldData(null).ok, false);
  assert.equal(validateWorldData({}).ok, false);
  const w = makeFlat({ width: 24, height: 16 });
  const data = serializeWorld(w);
  assert.equal(validateWorldData(data).ok, true);
  const bad1 = JSON.parse(JSON.stringify(data));
  delete bad1.arrays.tiles;
  assert.equal(validateWorldData(bad1).ok, false);
  const bad2 = JSON.parse(JSON.stringify(data));
  bad2.arrays.tiles = 'AAAA';
  assert.equal(validateWorldData(bad2).ok, false);
  const bad3 = JSON.parse(JSON.stringify(data));
  bad3.kingdoms = 'nope';
  assert.equal(validateWorldData(bad3).ok, false);
  const bad4 = JSON.parse(JSON.stringify(data));
  bad4.saveVersion = 99;
  assert.equal(validateWorldData(bad4).ok, false);
  assert.throws(() => deserializeWorld(bad1));
});
test('estimateWorldSize / formatBytes', () => {
  const w = createWorld({ seed: 7 });
  const size = estimateWorldSize(w);
  assert.ok(size > 100000 && Number.isFinite(size));
  assert.ok(formatBytes(size).includes('KB') || formatBytes(size).includes('MB'));
  assert.equal(formatBytes(500), '500B');
});
test('빙의·명령 후 상태도 저장 왕복 가능', () => {
  const { w, k } = makeFlatKingdom({ seed: 112 });
  const c = w.creatures.find((o) => o.kind === 'human');
  enterPossession(w, c.id);
  const data = serializeWorld(w);
  const w2 = deserializeWorld(data);
  assert.equal(w2.player.active, false, '불러오면 신의 시점으로 시작');
  assert.equal(w2.creatures.filter((o) => o.isPlayer).length, 0);
  assert.ok(c.id === w2.creatures.find((o) => o.id === c.id).id);
  assert.equal(w2.kingdoms[0].name, k.name);
});
await testAsync('IndexedDB 없는 Node 환경: 안전하게 no-indexeddb 반환', async () => {
  assert.equal(hasIndexedDB(), false);
  const w = makeFlat({ width: 24, height: 16 });
  const save = await saveWorldToDB(w);
  assert.equal(save.ok, false);
  assert.equal(save.reason, 'no-indexeddb');
  const load = await loadWorldFromDB();
  assert.equal(load.ok, false);
  assert.equal(load.reason, 'no-indexeddb');
  const del = await deleteWorldFromDB();
  assert.equal(del.ok, false);
});

/* ============================================================
   M. 월드 스텝 · 결정론 · 유한성
   ============================================================ */
section('M. 월드 스텝 · 속도 · 결정론');
test('advanceWorld: 속도 배율과 일시정지', () => {
  const w = makeFlat();
  const t0 = w.timeDays;
  advanceWorld(w, 0.1);
  const d1 = w.timeDays - t0;
  assert.ok(d1 > 0);
  setSpeed(w, 3);
  const t1 = w.timeDays;
  advanceWorld(w, 0.1);
  const d3 = w.timeDays - t1;
  assert.ok(d3 > d1 * 2.2 && d3 < d1 * 4.2, `1x ${d1} vs 3x ${d3}`);
  setSpeed(w, 0);
  const t2 = w.timeDays;
  advanceWorld(w, 0.5);
  assert.equal(w.timeDays, t2);
  togglePause(w);
  assert.equal(w.speed, 3);
  togglePause(w);
  assert.equal(w.speed, 0);
});
test('시간 진행: 1초에 15일 · 연도 증가', () => {
  const w = makeFlat();
  const t0 = w.timeDays;
  sim(w, 1);
  const delta = w.timeDays - t0;
  assert.ok(Math.abs(delta - 15) < 0.5, `1초 = ${delta}일`);
  w.timeDays = 365 * 2 + 10;
  stepWorld(w, 0.05);
  assert.equal(w.year, 3);
});
test('같은 시드 + 같은 스텝 = 완전히 같은 결과 (결정론)', () => {
  const mk = () => createWorld({ seed: 777, preset: 'archipelago' });
  const a = mk(), b = mk();
  for (let i = 0; i < 160; i++) { stepWorld(a, 0.05); stepWorld(b, 0.05); }
  assert.equal(a.rngState, b.rngState);
  assert.deepEqual(a.stats, b.stats);
  assert.deepEqual(a.creatures.map((c) => [c.id, Math.round(c.x * 1000), Math.round(c.y * 1000)]), b.creatures.map((c) => [c.id, Math.round(c.x * 1000), Math.round(c.y * 1000)]));
  assert.deepEqual(a.kingdoms.map((k) => [k.name, k.territoryCount]), b.kingdoms.map((k) => [k.name, k.territoryCount]));
});
test('혼돈 시나리오 후에도 모든 수치가 유한하다 (NaN 0건)', () => {
  const { w } = makeFlatKingdom({ seed: 888 });
  w.kingdoms[0].wood = 200; w.kingdoms[0].gold = 200; w.kingdoms[0].food = 200;
  executeCommand(w, '사람 40명', { at: { x: 42, y: 28 } });
  executeCommand(w, '좀비 30', { at: { x: 46, y: 28 } });
  executeCommand(w, '드래곤 2마리', { at: { x: 38, y: 28 } });
  executeCommand(w, '영웅 2', { at: { x: 42, y: 28 } });
  executeCommand(w, '살인범 2', { at: { x: 42, y: 28 } });
  executeCommand(w, '번개 4', { at: { x: 42, y: 28 } });
  executeCommand(w, '운석', { at: { x: 47, y: 30 } });
  executeCommand(w, '토네이도', { at: { x: 40, y: 30 } });
  executeCommand(w, '지진', { at: { x: 42, y: 28 } });
  executeCommand(w, '역병', { at: { x: 43, y: 28 } });
  executeCommand(w, '산불', { at: { x: 41, y: 27 } });
  executeCommand(w, '세계대전', {});
  executeCommand(w, '눈 내려', {});
  sim(w, 6);
  deepFinite(w.stats, 'stats');
  deepFinite(w.creatures.map((c) => ({ x: c.x, y: c.y, hp: c.hp, maxHp: c.maxHp, age: c.age, mood: c.mood, wealth: c.wealth })), 'creatures');
  deepFinite(w.kingdoms.map((k) => ({ wood: k.wood, food: k.food, gold: k.gold, faith: k.faith, techProgress: k.techProgress, territoryCount: k.territoryCount })), 'kingdoms');
  deepFinite(w.buildings.map((b) => ({ x: b.x, y: b.y, hp: b.hp, progress: b.progress })), 'buildings');
  deepFinite(w.effects, 'effects');
  deepFinite(w.cracks, 'cracks');
  assert.ok(Number.isFinite(w.rngState));
  const st = w.stats;
  assert.ok(st.pop >= 0 && st.zombies >= 0 && st.dragons >= 0 && st.kingdoms >= 0);
});
test('regenerateWorld: 같은 객체를 새 세계로 초기화 (참조 유지)', () => {
  const w = createWorld({ seed: 5, preset: 'archipelago' });
  w.timeDays = 1234;
  const ref = w;
  regenerateWorld(w, 'snow', 999, { populate: true });
  assert.equal(w, ref);
  assert.equal(w.preset, 'snow');
  assert.equal(w.seed, 999);
  assert.equal(w.timeDays, 0);
  assert.equal(w.year, 1);
  assert.equal(w.player.active, false);
  assert.ok(w.kingdoms.length >= 1);
  assert.ok(w.history.some((e) => e.text.includes('건국')));
  sim(w, 1);
  assert.ok(w.stats.pop >= 1);
});

/* ── 결과 ── */
console.log(`\n결과: ${failed === 0 ? '✅ 통과' : '❌ 실패'} (통과 ${passed}건, 실패 ${failed}건)`);
if (failed > 0) {
  console.log('\n실패 목록:');
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
process.exit(0);
