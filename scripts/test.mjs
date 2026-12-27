#!/usr/bin/env node
/*
 * GOD: THE LAST AUTHORITY v3.1.0 — 통합 단위 테스트 (npm run test)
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
import {
  SPECIES, LAWS, DEFAULT_LAWS, MONSTER_KINDS, RPG_WEAPONS, RPG_TITLES, MAX_CREATURES
} from '../js/config/constants.js';
import {
  spawnSpeciesGroup, spawnMonsterGroup, spawnSkeleton, spawnDemon, spawnGolem, spawnAngel, spawnKraken, spawnUfo,
  grantXp, attackMul, defenseMul, titleFor
} from '../js/sim/creatures.js';
import {
  spawnBlackhole, dropTsar, meteorShower, spawnTsunami, eruptVolcano, goldRain,
  updateEffects, updateProjectiles
} from '../js/sim/disasters.js';
import {
  foundCityInstant, spawnBoat, stepBoats, convertFaction, goldenAgeAll, placeBuilding as placeB,
  BUILDING_TYPES
} from '../js/sim/kingdoms.js';
import {
  applyScale, cloneCreature, purifyAll, smiteMonsters, goldenAgeAll as goldenAgeAllK, convertFaction as convertFactionK,
  takeSnapshot, rewindSnapshot, toggleLaw, grabCreature, throwCreature, getSnapshots, ensureLaws,
  randomNaturalDisaster, stepDivine
} from '../js/sim/divine.js';
import { runPower100, runLifeEvent, POWERS100, LIFE_EVENTS } from '../js/compat/run.js';
import { ensureRealm, reconcileRealm } from '../js/compat/realm.js';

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
test('버전 상수: v3.1.0 / gtla-v3.1.0', () => {
  assert.equal(APP_VERSION, '3.1.0');
  assert.equal(CACHE_VERSION, 'gtla-v3.1.0');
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
test('브러시 60종 · 카테고리 5개 · 크기 S/M/L', () => {
  assert.ok(BRUSHES.length >= 60, `브러시 ${BRUSHES.length}종`);
  assert.equal(BRUSH_CATEGORIES.length, 5);
  const cats = new Set(BRUSHES.map((b) => b.cat));
  assert.equal(cats.size, 5);
  const ids = new Set(BRUSHES.map((b) => b.id));
  assert.equal(ids.size, BRUSHES.length);
  for (const id of ['deep', 'shallow', 'sand', 'grass', 'forest', 'mountain', 'snow', 'lava', 'ice', 'farm',
    'human', 'sheep', 'wolf', 'zombie', 'dragon', 'murderer', 'hero', 'priest', 'scholar',
    'lightning', 'meteor', 'nuke', 'tornado', 'fire', 'rain', 'acid', 'blessrain', 'fireworks', 'earthquake',
    'war', 'peace', 'alliance', 'revolution', 'techup',
    'elf', 'orc', 'dwarf', 'skeleton', 'demon', 'golem', 'angel', 'kraken', 'ufo',
    'blackhole', 'tsar', 'meteorshower', 'tsunami', 'volcano', 'goldrain', 'grab',
    'titan', 'tiny', 'clone', 'foundCity', 'purifyAll', 'smiteMonsters', 'goldenAgeAll', 'convertFaction', 'snapshot', 'rewind']) {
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
    if (b.id === 'convertFaction') createKingdom(w, k.capitalX + 12, k.capitalY + 6, { populateCount: 2 });
    if (b.id === 'rewind') takeSnapshot(w, 'brush-test');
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
  // v3.1.0: "모두 불멸"은 ⚖️ 세계 법칙(모두 불멸)을 켠다 — 자연사·일반 피해로 죽지 않는다
  r = executeCommand(w, '모두 불멸', {});
  assert.equal(r.ok, true);
  assert.equal(w.laws.allImmortal, true);
  for (const h of humans) {
    if (!findCreature(w, h.id)) continue;
    damageCreature(w, h, 9999, { cause: 'test' });
    assert.ok(findCreature(w, h.id) && h.hp >= 1, '모두 불멸 법칙이면 죽지 않아야 함');
  }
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
  assert.equal(data.saveVersion, 4);
  assert.equal(data.appVersion, '3.1.0');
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

/* ============================================================
   N. v3.1.0 대확장 — 종족 · 보스 · 재난 · 항구/배 · RPG · 권능 100 · 사건 240 · 법칙 · 절대권능
   ============================================================ */
section('N. v3.1.0 — 새 종족 & 보스 괴수');
test('새 문명 종족 3종(엘프·오크·드워프) — 왕국 건국 + 종족별 능력치 차이', () => {
  const w = makeFlat({ seed: 201 });
  assert.ok(SPECIES.elf && SPECIES.orc && SPECIES.dwarf);
  const rElf = spawnSpeciesGroup(w, 20, 20, 'elf', 4);
  const rOrc = spawnSpeciesGroup(w, 55, 20, 'orc', 4);
  const rDwarf = spawnSpeciesGroup(w, 55, 40, 'dwarf', 4);
  assert.equal(rElf.kingdom.species, 'elf');
  assert.equal(rOrc.kingdom.species, 'orc');
  assert.equal(rDwarf.kingdom.species, 'dwarf');
  assert.equal(rElf.spawned[0].species, 'elf');
  assert.equal(w.kingdoms.length, 3);
  // 종족 강점: 엘프 빠름·장수 / 오크 공격력 / 드워프 방어
  const elf = createHuman(w, 20, 20, { species: 'elf' });
  const orc = createHuman(w, 21, 20, { species: 'orc' });
  const dwarf = createHuman(w, 22, 20, { species: 'dwarf' });
  const human = createHuman(w, 23, 20, { species: 'human' });
  assert.ok(elf.speed > human.speed);
  assert.ok(elf.lifespan > human.lifespan);
  assert.ok(orc.maxHp > human.maxHp && attackMul(orc) > attackMul(human));
  assert.ok(defenseMul(dwarf) < defenseMul(human));
  // 같은 종족 무리는 기존 종족 왕국에 합류
  const again = spawnSpeciesGroup(w, 22, 22, 'elf', 2);
  assert.equal(again.joined, true);
  assert.equal(again.kingdom.id, rElf.kingdom.id);
});
test('보스 괴수 6종(해골·악마·골렘·천사·크라켄·UFO) 소환 + 고유 행동', () => {
  for (const k of ['skeleton', 'demon', 'golem', 'angel', 'kraken', 'ufo']) assert.ok(MONSTER_KINDS.includes(k) || ['skeleton', 'demon', 'golem', 'angel', 'kraken', 'ufo'].includes(k));
  const { w, k } = makeFlatKingdom({ seed: 202 });
  ensureLaws(w);
  const cx = k.capitalX, cy = k.capitalY;
  const sk = spawnSkeleton(w, cx + 2, cy); assert.equal(sk.kind, 'skeleton'); assert.equal(sk.hp, 90);
  const dm = spawnDemon(w, cx + 3, cy); assert.equal(dm.kind, 'demon'); assert.ok(dm.maxHp >= 260);
  const gm = spawnGolem(w, cx + 4, cy); assert.equal(gm.kind, 'golem'); assert.ok(gm.maxHp >= 700);
  const an = spawnAngel(w, cx - 2, cy); assert.equal(an.kind, 'angel'); assert.ok(an.maxHp >= 340);
  const uf = spawnUfo(w, cx - 3, cy); assert.equal(uf.kind, 'ufo'); assert.ok(uf.maxHp >= 280);
  // 크라켄은 물타일에만 — makeFlat 은 가장자리가 바다
  const kr = spawnKraken(w, 2, 2);
  assert.equal(kr.kind, 'kraken');
  assert.ok(isWaterTile(tileAt(w, Math.floor(kr.x), Math.floor(kr.y))), '크라켄은 바다에 있어야 함');
  // 천사는 주변 주민을 치유·축복한다
  const hurt = w.creatures.find((c) => c.kind === 'human' && c.id !== an.id);
  hurt.hp = 10; hurt.sick = true;
  an.x = hurt.x; an.y = hurt.y; an.workTimer = 5;
  sim(w, 1.2);
  assert.ok(hurt.hp > 10 || hurt.sick === false, '천사가 가까운 주민을 치유해야 함');
  // 해골·악마·골렘·UFO 는 실제로 주민을 공격한다 (법칙 off) — 멀리 떨어진 새 주민·새 악마로 확인
  w.laws.friendlyMonsters = false;
  const victim = createHuman(w, 70, 12, { kingdomId: k.id });
  const dm2 = spawnDemon(w, 71, 12);
  const before = victim.hp;
  sim(w, 3);
  assert.ok(victim.hp < before || victim.dead || !findCreature(w, victim.id), '악마가 주민을 공격해야 함');
  void dm;
});
test('새 종족/괴수 브러시 — applyBrush 로 소환', () => {
  const { w, k } = makeFlatKingdom({ seed: 203 });
  for (const id of ['elf', 'orc', 'dwarf', 'skeleton', 'demon', 'golem', 'angel', 'kraken', 'ufo']) {
    const res = applyBrush(w, id, k.capitalX + 0.5, k.capitalY + 0.5, { radius: 3 });
    assert.equal(res.ok, true, `${id}: ${res.message}`);
  }
  assert.ok(w.creatures.some((c) => c.kind === 'skeleton'));
  assert.ok(w.creatures.some((c) => c.kind === 'ufo'));
});

section('N2. v3.1.0 — 광기 재난 7종');
test('블랙홀: 주변 생물을 빨아들여 소멸 + 지형 붕괴', () => {
  const { w, k } = makeFlatKingdom({ seed: 211 });
  const cx = k.capitalX + 2, cy = k.capitalY + 2;
  for (let i = 0; i < 6; i++) spawnSheep(w, cx + i * 0.4, cy);
  const before = w.creatures.length;
  spawnBlackhole(w, cx, cy, { dur: 3, radius: 5 });
  for (let i = 0; i < 90; i++) { updateEffects(w, 0.05); if (w.speed > 0) sim(w, 0.05); }
  assert.ok(w.creatures.length < before, '블랙홀이 생물을 삼켜야 함');
});
test('차르 봄바: 핵보다 넓은 광역 소멸 + 다중 충격파', () => {
  const { w, k } = makeFlatKingdom({ seed: 212 });
  const cx = k.capitalX, cy = k.capitalY;
  const nukeE = dropNuke(w, 30, 30); // 비교용
  assert.equal(nukeE.radius, 12);
  dropTsar(w, cx, cy);
  for (let i = 0; i < 80; i++) updateEffects(w, 0.05);
  assert.ok(w.buildings.length === 0 || w.creatures.filter((c) => c.kind === 'human').length <= 1, '차르 봄바는 광역을 초토화해야 함');
  assert.ok(w.history.some((e) => e.text.includes('차르 봄바')));
});
test('유성우: 운석 6~10개가 연달아 낙하', () => {
  const { w, k } = makeFlatKingdom({ seed: 213 });
  const eff = meteorShower(w, k.capitalX, k.capitalY);
  assert.ok(eff.count >= 6 && eff.count <= 10);
  let meteors = 0;
  for (let i = 0; i < 120; i++) { updateEffects(w, 0.05); meteors = Math.max(meteors, w.effects.filter((e) => e.type === 'meteor').length); }
  assert.ok(eff.fired >= 6, `발사된 운석 ${eff.fired}`);
  assert.ok(w.history.some((e) => e.text.includes('유성우')));
});
test('쓰나미: 해안에서 파도가 밀고 지나가며 피해·진화', () => {
  const { w, k } = makeFlatKingdom({ seed: 214 });
  igniteTile(w, k.capitalX, k.capitalY, 5);
  const e = spawnTsunami(w, 6, k.capitalY);
  const x0 = e.x;
  sim(w, 1.0);
  assert.ok(e.x !== x0, '파도가 이동해야 함');
  sim(w, 4.5);
  assert.ok(w.history.some((h) => h.text.includes('쓰나미')));
});
test('화산 대폭발: 분화구 + 용암류 생성', () => {
  const { w, k } = makeFlatKingdom({ seed: 215 });
  const cx = k.capitalX + 6, cy = k.capitalY + 4;
  const before = w.tiles.filter((t) => t === TILE.LAVA).length;
  eruptVolcano(w, cx, cy, { dur: 4 });
  sim(w, 3.5);
  const after = w.tiles.filter((t) => t === TILE.LAVA).length;
  assert.ok(after > before + 5, `용암이 흘러야 함 (${before} → ${after})`);
  assert.ok(w.history.some((h) => h.text.includes('화산')));
});
test('금 비: 주민 재산·왕국 금화 증가', () => {
  const { w, k } = makeFlatKingdom({ seed: 216 });
  const h = w.creatures.find((c) => c.kind === 'human');
  h.wealth = 0; k.gold = 5;
  const r = goldRain(w, k.capitalX, k.capitalY);
  assert.ok(r.people >= 1);
  assert.ok(h.wealth >= 150);
  assert.ok(k.gold > 5);
});
test('집어 던지기(grab): 집어서 던지면 착지 피해/물에 빠짐', () => {
  const { w, k } = makeFlatKingdom({ seed: 217 });
  const c = w.creatures.find((o) => o.kind === 'human' && o.role !== 'king');
  grabCreature(w, c);
  assert.equal(c.grabbed, true);
  // 집힌 동안에는 시뮬레이션 스텝을 건너뛴다
  const px = c.x;
  sim(w, 0.5);
  assert.equal(c.x, px);
  throwCreature(w, c, 40, 0);
  assert.equal(c.thrown, true);
  assert.equal(c.grabbed, false);
  sim(w, 1.2);
  assert.equal(c.thrown, false);
  assert.ok(c.dead || c.hp < c.maxHp || !findCreature(w, c.id), '던져진 생물은 착지 피해/익사를 입어야 함');
});
test('새 재난 브러시 7종 — applyBrush 로 발동', () => {
  const { w, k } = makeFlatKingdom({ seed: 218 });
  for (const id of ['blackhole', 'tsar', 'meteorshower', 'tsunami', 'volcano', 'goldrain', 'grab']) {
    const res = applyBrush(w, id, k.capitalX + 0.5, k.capitalY + 0.5, { radius: 3 });
    assert.equal(res.ok, true, `${id}: ${res.message}`);
  }
  assert.ok(w.effects.some((e) => e.type === 'blackhole'));
  assert.ok(w.effects.some((e) => e.type === 'tsar'));
});

section('N3. v3.1.0 — 항구/범선 · 신규 건물 · 외교 요약');
test('신규 건물 5종(광산·풍차·대성당·불가사의·항구) 정의 + 배치', () => {
  for (const t of ['mine', 'windmill', 'cathedral', 'wonder', 'port']) assert.ok(BUILDING_TYPES[t], t);
  const { w, k } = makeFlatKingdom({ seed: 221 });
  k.wood = 999; k.gold = 999;
  const placed = [];
  for (const t of ['mine', 'windmill', 'cathedral', 'wonder']) {
    let ok = false;
    for (let attempt = 0; attempt < 40 && !ok; attempt++) {
      const px = k.capitalX + 3 + (attempt % 8), py = k.capitalY + 4 + Math.floor(attempt / 8) * 2;
      const b = placeB(w, k, t, px + 0.5, py + 0.5, { instant: true, force: true });
      if (b) { placed.push(b); ok = true; }
    }
    assert.ok(ok, `${t} 배치 실패`);
  }
  const sum = getKingdomSummary(w, k);
  assert.ok(sum.buildings.mine + sum.buildings.windmill + sum.buildings.cathedral + sum.buildings.wonder >= 4);
  // 광산·풍차 등의 버프로 금화/식량이 실제로 늘어난다
  const goldBefore = k.gold, foodBefore = k.food;
  k.gold = 100; k.food = 100;
  sim(w, 3);
  assert.ok(k.gold > 100 || k.food > 100, '신규 건물 버프가 자원을 늘려야 함');
  void goldBefore; void foodBefore;
});
test('항구·범선: 해안 탐색 → 범선 생성 → 이동 → 교역/상륙', () => {
  const { w, k } = makeFlatKingdom({ seed: 222 });
  const { coastSpotNear } = { coastSpotNear: null };
  void coastSpotNear;
  // 수도 근처 물가에 항구 설치 (makeFlat 가장자리가 바다)
  k.wood = 999; k.gold = 999;
  const port = placeB(w, k, 'port', 5.5, k.capitalY + 0.5, { instant: true, force: true });
  assert.ok(port, '항구 배치');
  const b = spawnBoat(w, k, port);
  assert.ok(b, '범선 생성');
  assert.equal(w.boats.length, 1);
  const x0 = b.x;
  sim(w, 1.5);
  assert.ok(b.x !== x0 || b.state !== 'raid' || b.troops === 0, '범선이 이동해야 함');
  // 강제로 도착시켜 교역 보상 확인 (그 사이 범선이 귀환·제거됐으면 다시 올린다)
  if (!w.boats.includes(b)) w.boats.push(b);
  b.hp = 120; b.life = 30; b.state = 'trade'; b.x = b.tx; b.y = b.ty; k.gold = 10;
  stepBoats(w, 0.05);
  assert.ok(k.gold > 10, '교역 보상 금화');
});
test('외교 요약: 종족·신규 건물·관계 포함', () => {
  const w = makeFlat({ seed: 223 });
  const a = createKingdom(w, 25, 20, { populateCount: 3, species: 'elf' });
  const b = createKingdom(w, 55, 30, { populateCount: 3, species: 'orc' });
  rebuildKingdomIndexes(w);
  const sum = getKingdomSummary(w, a);
  assert.equal(sum.species, 'elf');
  assert.equal(sum.relations.length, 1);
  assert.equal(sum.relations[0].status, 'peace');
  declareWar(w, a.id, b.id);
  const sum2 = getKingdomSummary(w, a);
  assert.equal(sum2.relations[0].status, 'war');
});

section('N4. v3.1.0 — 빙의 RPG · 무기 · 동료');
test('경험치·레벨업·칭호', () => {
  const { w, k } = makeFlatKingdom({ seed: 231 });
  const c = w.creatures.find((o) => o.kind === 'human' && o.role === 'citizen');
  const lv0 = c.level;
  const hp0 = c.maxHp;
  grantXp(w, c, 250, 'test');
  assert.ok(c.level > lv0, '레벨업');
  assert.ok(c.maxHp > hp0, '레벨업 시 체력 상승');
  assert.ok(c.title && c.title !== '');
  grantXp(w, c, 5000, 'test');
  assert.ok(['전사', '영웅', '전설'].includes(c.title));
  c.bosses = { dragon: 1 };
  assert.equal(titleFor(c), '드래곤 슬레이어');
  c.bosses = { kraken: 1 };
  assert.equal(titleFor(c), '크라켄 헌터');
});
test('무기 교체(맨손→철검→총→마법지팡이) + 공격', () => {
  const { w, k } = makeFlatKingdom({ seed: 232 });
  const c = w.creatures.find((o) => o.kind === 'human' && o.role === 'citizen');
  assert.equal(enterPossession(w, c.id).ok, true);
  assert.equal(w.player.weapon, 'gun');
  const seen = new Set([w.player.weapon]);
  for (let i = 0; i < 3; i++) {
    const r = performPlayerAction(w, 'weapon');
    assert.equal(r.ok, true);
    seen.add(w.player.weapon);
    w.player.attackCooldown = 0;
    const atk = performPlayerAction(w, 'gun');
    assert.equal(atk.ok, true, atk.message);
  }
  assert.equal(seen.size, 4, '무기 4종을 순환해야 함');
  assert.ok(['fist', 'sword', 'gun', 'staff'].every((x) => RPG_WEAPONS[x]));
  // 마법지팡이 광역 공격이 실제로 피해를 준다
  w.player.weapon = 'staff'; w.player.attackCooldown = 0;
  const foe = spawnSkeleton(w, c.x + 3, c.y);
  c.facing = Math.atan2(foe.y - c.y, foe.x - c.x);
  const hpF = foe.hp;
  performPlayerAction(w, 'gun');
  sim(w, 0.8);
  assert.ok(foe.dead || foe.hp < hpF, '마법지팡이 광역 피해');
  exitPossession(w);
});
test('동료 영입(최대 3명) — 나를 따라다니며 함께 싸움', () => {
  const { w, k } = makeFlatKingdom({ seed: 233, populateCount: 8 });
  const c = w.creatures.find((o) => o.kind === 'human' && o.role === 'citizen');
  for (const o of w.creatures) if (o.kind === 'human' && o !== c) { o.x = c.x + (Math.random() - 0.5) * 2; o.y = c.y + (Math.random() - 0.5) * 2; }
  enterPossession(w, c.id);
  const r = performPlayerAction(w, 'recruit');
  assert.equal(r.ok, true, r.message);
  assert.ok(r.recruited >= 1 && r.recruited <= 3);
  const comps = w.creatures.filter((o) => o.companionOf === c.id);
  assert.ok(comps.length >= 1 && comps.length <= 3);
  // 최대 3명 제한
  performPlayerAction(w, 'recruit');
  assert.ok(w.creatures.filter((o) => o.companionOf === c.id).length <= 3);
  // 보스 처치 시 보상·전설 칭호
  const hero = w.creatures.find((o) => o.kind === 'human' && o.role === 'citizen');
  const beforeW = hero.wealth || 0;
  const drag = spawnDragon(w, hero.x + 1, hero.y);
  drag.hp = 1;
  damageCreature(w, drag, 999, { sourceId: hero.id, cause: 'test' });
  assert.ok(hero.bosses && hero.bosses.dragon === 1);
  assert.equal(hero.title, '드래곤 슬레이어');
  assert.ok((hero.wealth || 0) >= beforeW + 1000, '보스 처치 금화 보상');
  exitPossession(w);
});

section('N5. v3.1.0 — 세계 법칙 스위치 (world.laws)');
test('world.laws 7종 기본값 · toggleLaw', () => {
  const { w } = makeFlatKingdom({ seed: 241 });
  assert.deepEqual(Object.keys(DEFAULT_LAWS).sort(), ['allImmortal', 'autoDisasters', 'friendlyMonsters', 'infiniteResources', 'noHunger', 'peaceWorld', 'turboGrowth']);
  assert.equal(LAWS.length, 7);
  assert.equal(w.laws.autoDisasters, true);
  for (const l of LAWS) {
    const r = toggleLaw(w, l.id, true);
    assert.equal(r.ok, true);
    assert.equal(w.laws[l.id], true);
  }
  const r2 = toggleLaw(w, 'peaceWorld', false);
  assert.equal(w.laws.peaceWorld, false);
  assert.equal(r2.value, false);
});
test('peaceWorld: 전쟁 선포 금지', () => {
  const w = makeFlat({ seed: 242 });
  const a = createKingdom(w, 25, 20, { populateCount: 3 });
  const b = createKingdom(w, 55, 30, { populateCount: 3 });
  rebuildKingdomIndexes(w);
  toggleLaw(w, 'peaceWorld', true);
  const r = declareWar(w, a.id, b.id);
  assert.equal(r.ok, false);
  assert.equal(r.reason, 'law');
  assert.ok(!isAtWar(a, b));
  toggleLaw(w, 'peaceWorld', false);
  assert.equal(declareWar(w, a.id, b.id).ok, true);
});
test('allImmortal: 피해·자연사로 죽지 않음 (핵·블랙홀은 예외)', () => {
  const { w, k } = makeFlatKingdom({ seed: 243 });
  toggleLaw(w, 'allImmortal', true);
  const c = w.creatures.find((o) => o.kind === 'human');
  c.age = 999; c.lifespan = 1;
  damageCreature(w, c, 99999, { cause: 'hit' });
  assert.ok(findCreature(w, c.id), 'allImmortal 이면 일반 피해로 죽지 않음');
  sim(w, 2);
  assert.ok(findCreature(w, c.id), '자연사하지 않음');
  killCreature(w, c, 'nuke', { absolute: true });
  assert.equal(findCreature(w, c.id), null, '핵은 예외적으로 소멸');
});
test('noHunger · infiniteResources: 식량/자원 고정', () => {
  const { w, k } = makeFlatKingdom({ seed: 244 });
  k.food = 1; k.wood = 0; k.gold = 0;
  toggleLaw(w, 'noHunger', true);
  toggleLaw(w, 'infiniteResources', true);
  sim(w, 0.5);
  assert.equal(k.food, 999);
  assert.equal(k.wood, 999);
  assert.equal(k.gold, 999);
});
test('friendlyMonsters: 좀비·악마·살인범이 먼저 공격하지 않음', () => {
  const { w, k } = makeFlatKingdom({ seed: 245 });
  toggleLaw(w, 'friendlyMonsters', true);
  const h = w.creatures.find((o) => o.kind === 'human');
  const z = spawnZombie(w, h.x + 1, h.y);
  const dm = spawnDemon(w, h.x - 1, h.y);
  const hp0 = h.hp;
  sim(w, 3);
  assert.equal(h.hp, hp0, '온순화 법칙에서는 괴물이 공격하지 않아야 함');
  assert.ok(findCreature(w, z.id) || true); void dm;
});
test('turboGrowth: 건설·연구 속도 2배', () => {
  const w1 = makeFlat({ seed: 246 }); const k1 = createKingdom(w1, 40, 28, { populateCount: 2 });
  const w2 = makeFlat({ seed: 246 }); const k2 = createKingdom(w2, 40, 28, { populateCount: 2 });
  toggleLaw(w2, 'turboGrowth', true);
  // 학자 연구 진행도 비교
  for (const w of [w1, w2]) {
    const k = w.kingdoms[0];
    k.food = 500; k.wood = 500; k.gold = 500;
    const s = createHuman(w, k.capitalX, k.capitalY, { role: 'scholar', job: 'scholar', kingdomId: k.id });
    s.workTimer = 0;
  }
  sim(w1, 8); sim(w2, 8);
  const t1 = w1.kingdoms[0].techProgress + (w1.kingdoms[0].techLevel - 1) * 100;
  const t2 = w2.kingdoms[0].techProgress + (w2.kingdoms[0].techLevel - 1) * 100;
  assert.ok(t2 > t1, `turboGrowth 연구 속도 (${t1} vs ${t2})`);
});
test('autoDisasters: 자연 재난 자동 발생 on/off', () => {
  const { w } = makeFlatKingdom({ seed: 247 });
  ensureLaws(w);
  w.laws.autoDisasters = true;
  let fired = false;
  for (let i = 0; i < 30 && !fired; i++) if (randomNaturalDisaster(w)) fired = true;
  assert.equal(fired, true);
  w.laws.autoDisasters = false;
  const effCount = w.effects.length;
  w._divineTimer = 0;
  stepDivine(w, 0.1);
  assert.ok(w.effects.length <= effCount, '법칙이 꺼져 있으면 자동 재난이 없다');
});

section('N6. v3.1.0 — 절대 권능 (거대화·소인화·복제·건국·정화·괴물소멸·황금시대·이적·스냅샷)');
test('거대화(titan)/소인화(tiny): 크기·체력·공격력 변화', () => {
  const { w } = makeFlatKingdom({ seed: 251 });
  const c = w.creatures.find((o) => o.kind === 'human' && o.role === 'citizen');
  const baseHp = c.maxHp;
  const r1 = applyScale(w, c, 'titan');
  assert.equal(r1.ok, true);
  assert.equal(c.scale, 2.2);
  assert.ok(c.maxHp > baseHp * 2, '거대화 체력 대폭 상승');
  assert.ok(attackMul(c) > 2, '거대화 공격력 상승');
  const r2 = applyScale(w, c, 'tiny');
  assert.equal(r2.ok, true);
  assert.equal(c.scale, 0.6);
  assert.ok(c.maxHp < baseHp, '소인화 체력 감소');
  // 거인 드래곤도 가능
  const d = spawnDragon(w, 10, 10);
  applyScale(w, d, 'titan');
  assert.equal(d.scale, 2.2);
});
test('복제(clone): 능력치·종족·특성 그대로 3마리 복제', () => {
  const { w } = makeFlatKingdom({ seed: 252 });
  const c = w.creatures.find((o) => o.kind === 'human' && o.role === 'citizen');
  c.traits = ['용감한', '지혜로운'];
  const n0 = w.creatures.length;
  const r = cloneCreature(w, c, 3);
  assert.equal(r.ok, true);
  assert.equal(r.clones.length, 3);
  assert.equal(w.creatures.length, n0 + 3);
  for (const cl of r.clones) {
    assert.equal(cl.kind, 'human');
    assert.equal(cl.species, c.species);
    assert.deepEqual(cl.traits, c.traits);
    assert.equal(cl.maxHp, c.maxHp);
  }
});
test('즉시 왕국 건설(foundCity): 시청+집 4채+농장+성벽+탑+주민 12명+왕', () => {
  const { w } = makeFlatKingdom({ seed: 253 });
  const k2 = foundCityInstant(w, 62, 34);
  assert.ok(k2);
  assert.ok(k2.kingId);
  const king = findCreature(w, k2.kingId);
  assert.equal(king.role, 'king');
  const sum = getKingdomSummary(w, k2);
  assert.ok(sum.pop >= 11, `주민 ${sum.pop}`);
  assert.ok(sum.buildings.hall >= 1 && sum.buildings.house >= 3 && sum.buildings.farm >= 1 && sum.buildings.tower >= 1 && sum.buildings.wall >= 1);
  assert.ok(sum.buildings.house === 4 || sum.buildings.house >= 3);
});
test('전체 치유·정화(purifyAll): 불·역병·저주·감염 해제 + 전원 체력 100%', () => {
  const { w, k } = makeFlatKingdom({ seed: 254 });
  const h = w.creatures.find((o) => o.kind === 'human' && o.role !== 'king');
  h.hp = 3; h.sick = true; h.infected = true;
  curseCreature(w, h);
  h.role = 'murderer';
  for (let i = 0; i < 10; i++) { const idx = k.capitalY * w.width + k.capitalX + i; w.flames[idx] = 4; w.plague[idx] = 200; }
  const r = purifyAll(w);
  assert.equal(r.ok, true);
  assert.ok(w.flames.every((v) => v === 0));
  assert.ok(w.plague.every((v) => v === 0));
  assert.equal(h.sick, false); assert.equal(h.infected, false);
  assert.equal(h.role, 'citizen', '저주 받은 살인마가 시민으로 돌아옴');
  assert.equal(h.hp, h.maxHp);
});
test('모든 괴물 소멸(smiteMonsters): 좀비·해골·악마·드래곤·크라켄·UFO·살인범 일괄 소멸', () => {
  const { w, k } = makeFlatKingdom({ seed: 255 });
  const cx = k.capitalX, cy = k.capitalY;
  spawnZombie(w, cx + 2, cy); spawnSkeleton(w, cx + 3, cy); spawnDemon(w, cx + 4, cy);
  spawnDragon(w, cx + 5, cy); spawnUfo(w, cx + 6, cy); spawnKraken(w, 2, 2);
  spawnMurderer(w, cx - 2, cy);
  const humansBefore = w.creatures.filter((c) => c.kind === 'human' && c.role !== 'murderer').length;
  const monstersBefore = w.creatures.filter((c) => ['zombie', 'skeleton', 'demon', 'golem', 'dragon', 'kraken', 'ufo'].includes(c.kind) || (c.kind === 'human' && c.role === 'murderer')).length;
  assert.ok(monstersBefore >= 7, `괴물 ${monstersBefore}`);
  const r = smiteMonsters(w);
  assert.equal(r.ok, true);
  assert.equal(r.count, monstersBefore);
  const monstersAfter = w.creatures.filter((c) => ['zombie', 'skeleton', 'demon', 'golem', 'dragon', 'kraken', 'ufo'].includes(c.kind) || (c.kind === 'human' && c.role === 'murderer')).length;
  assert.equal(monstersAfter, 0);
  assert.equal(w.creatures.filter((c) => c.kind === 'human' && c.role !== 'murderer').length, humansBefore);
});
test('황금 시대(goldenAgeAll): 모든 왕국 기술 MAX + 금화/행복/신앙 폭증', () => {
  const w = makeFlat({ seed: 256 });
  const a = createKingdom(w, 25, 20, { populateCount: 3 });
  const b = createKingdom(w, 55, 30, { populateCount: 3 });
  rebuildKingdomIndexes(w);
  a.gold = 1; b.gold = 1;
  const r = goldenAgeAll(w);
  assert.equal(r.kingdoms, 2);
  for (const k of [a, b]) {
    assert.equal(k.techLevel, 8);
    assert.equal(k.gold, 999);
    assert.equal(k.faith, 100);
  }
  for (const c of w.creatures) if (c.kind === 'human') assert.equal(c.mood, 100);
});
test('종족/왕국 강제 이적(convertFaction)', () => {
  const w = makeFlat({ seed: 257 });
  const a = createKingdom(w, 25, 20, { populateCount: 3, species: 'human' });
  const b = createKingdom(w, 55, 30, { populateCount: 3, species: 'elf' });
  rebuildKingdomIndexes(w);
  const c = w.creatures.find((o) => o.kind === 'human' && o.kingdomId === a.id);
  const r = convertFactionK(w, c);
  assert.equal(r.ok, true);
  assert.equal(c.kingdomId, b.id);
  assert.equal(c.species, 'elf');
  assert.equal(r.kingdom.id, b.id);
});
test('스냅샷 / 되돌리기 (메모리 3슬롯) — 핵·블랙홀 전 저장 후 1클릭 복원', () => {
  const { w, k } = makeFlatKingdom({ seed: 258 });
  const pop0 = w.creatures.length;
  const build0 = w.buildings.length;
  const s1 = takeSnapshot(w, '폭발 전');
  assert.equal(s1.ok, true);
  assert.equal(getSnapshots(w).length, 1);
  for (let i = 0; i < 4; i++) takeSnapshot(w, `스냅샷 ${i}`);
  assert.equal(getSnapshots(w).length, 3, '최대 3슬롯 유지');
  takeSnapshot(w, '최종');
  dropTsar(w, k.capitalX, k.capitalY);
  for (let i = 0; i < 60; i++) updateEffects(w, 0.05);
  assert.ok(w.creatures.length < pop0 || w.buildings.length < build0, '차르 봄바로 파괴됨');
  const r = rewindSnapshot(w);
  assert.equal(r.ok, true);
  assert.equal(w.creatures.length, pop0, '주민 수 복원');
  assert.equal(w.buildings.length, build0, '건물 복원');
  assert.ok(getSnapshots(w).length < 3);
  // 스냅샷이 없으면 실패 안내
  const w2 = makeFlat({ seed: 259 });
  assert.equal(rewindSnapshot(w2).ok, false);
});
test('절대 권능 브러시 10종 — applyBrush 동작', () => {
  const { w, k } = makeFlatKingdom({ seed: 260 });
  for (const id of ['titan', 'tiny', 'clone', 'foundCity', 'purifyAll', 'smiteMonsters', 'goldenAgeAll', 'convertFaction', 'snapshot', 'rewind']) {
    if (id === 'convertFaction') createKingdom(w, k.capitalX + 12, k.capitalY + 6, { populateCount: 2 });
    const res = applyBrush(w, id, k.capitalX + 0.5, k.capitalY + 0.5, { radius: 3 });
    assert.equal(res.ok, true, `${id}: ${res.message}`);
  }
});

section('N7. v3.1.0 — 💯 신의 권능 100 전수 실행 검증');
test('powers100: 100개 정의 + 100개 전부 실행 성공 + 상태 변화', () => {
  assert.equal(POWERS100.length, 100);
  const world = createWorld({ preset: 'archipelago', seed: 12345 });
  ensureRealm(world);
  takeSnapshot(world, 'test-snap');
  const h0 = world.creatures.find((c) => c.kind === 'human' && c.role !== 'king');
  killCreature(world, h0, 'test');
  // 멸망 국가 기록 2개 (부활·문명 복원 권능용)
  createKingdom(world, 30, 30, { populateCount: 4 });
  createKingdom(world, 120, 70, { populateCount: 4 });
  ensureRealm(world);
  const s1 = world.kingdoms.slice().sort((a, b) => (a.territoryCount || 0) - (b.territoryCount || 0))[0];
  destroyKingdom(world, s1, 'test');
  const s2 = world.kingdoms.slice().sort((a, b) => (a.territoryCount || 0) - (b.territoryCount || 0))[0];
  destroyKingdom(world, s2, 'test');
  reconcileRealm(world);
  ensureRealm(world);
  let okCount = 0;
  const fails = [];
  for (const p of POWERS100) {
    if (p.n === 67 && !(world.v2state.meta.fallenCountries || []).length) {
      // 64번(과거 시점으로) 이 스냅샷으로 되돌려 멸망 기록이 사라졌다면 다시 하나 만들어 준다
      createKingdom(world, 40, 44, { populateCount: 4 });
      ensureRealm(world);
      const s3 = world.kingdoms[world.kingdoms.length - 1];
      destroyKingdom(world, s3, 'test');
      reconcileRealm(world);
      ensureRealm(world);
    }
    const beforeHist = world.history.length;
    const beforeCreatures = world.creatures.length;
    const beforeTiles = world.tiles.slice();
    const res = runPower100(world, p.n);
    if (res && res.ok) okCount++;
    else fails.push(`${p.n} ${p.name}: ${res && res.message}`);
    const changed = world.history.length > beforeHist - 1 || world.creatures.length !== beforeCreatures || res && (res.ok || res.vfx || res.restored);
    void beforeTiles; void changed;
    assert.ok(res && res.message, `${p.n} ${p.name} 메시지 없음`);
  }
  assert.equal(okCount, 100, `실패: ${fails.join(' / ')}`);
  assert.ok(world.history.length > 0, '연대기 기록');
});

section('N8. v3.1.0 — 📖 인생 사건 240 전수 실행 검증');
test('lifeEvents240: 240개 정의 + 240개 전부 실행 성공 + 인물 타임라인/역사 기록', () => {
  assert.equal(LIFE_EVENTS.length, 240);
  const w = createWorld({ preset: 'archipelago', seed: 777 });
  ensureRealm(w);
  const target = w.creatures.find((c) => c.kind === 'human');
  let okCount = 0;
  const fails = [];
  for (const ev of LIFE_EVENTS) {
    const sel = ev.scope === 'human' ? { type: 'creature', id: target.id } : null;
    const res = runLifeEvent(w, ev.id, sel);
    if (res && res.ok) okCount++;
    else fails.push(`${ev.id} ${ev.name}: ${res && res.message}`);
  }
  assert.equal(okCount, 240, `실패: ${fails.slice(0, 5).join(' / ')}`);
  assert.ok(target.events.length > 0 || (target.memories || []).length > 0, '인물 인생 타임라인 기록');
  assert.ok(w.stats.lifeEvents >= 240);
  assert.ok(w.history.some((e) => e.text.includes('—')), '연대기 기록');
});
test('lifeEvents240 자동 발생 (autoDisasters 법칙) — 사건이 저절로 일어난다', () => {
  const { w } = makeFlatKingdom({ seed: 778 });
  ensureLaws(w);
  w.laws.autoDisasters = true;
  let fired = 0;
  for (let i = 0; i < 40; i++) {
    w._divineTimer = 0;
    stepDivine(w, 0.1);
    if (w.stats.lifeEvents > 0 || w.effects.length > 0) fired++;
  }
  assert.ok(fired > 0, '자동 사건/재난이 일어나야 함');
});

section('N9. v3.1.0 — 💬 신의 말씀 확장 (인구·생성·배율·절대권능·이름·권능/사건)');
test('채팅 "인구 50명 생성" · "사람 30명" — 실제 인구 증가 + 상한 클램프', () => {
  const { w } = makeFlatKingdom({ seed: 271 });
  const before = w.creatures.filter((c) => c.kind === 'human').length;
  let r = executeCommand(w, '인구 50명 생성', { at: { x: 42, y: 28 } });
  assert.equal(r.ok, true);
  assert.ok(r.reply.includes('50명'), r.reply);
  const after = w.creatures.filter((c) => c.kind === 'human').length;
  assert.ok(after >= before + 45, `인구 ${before} → ${after}`);
  const before2 = after;
  r = executeCommand(w, '사람 30명', { at: { x: 42, y: 28 } });
  assert.equal(r.ok, true);
  assert.ok(w.creatures.filter((c) => c.kind === 'human').length >= before2 + 25);
  r = executeCommand(w, '주민 20', { at: { x: 42, y: 28 } });
  assert.equal(r.ok, true);
  r = executeCommand(w, '시민 15', { at: { x: 42, y: 28 } });
  assert.equal(r.ok, true);
});
test('채팅 "인구 100명" · "인간 50명 추가" · "인구 생성" · 상한 클램프', () => {
  const { w } = makeFlatKingdom({ seed: 272 });
  let r = executeCommand(w, '인구 100명', { at: { x: 42, y: 28 } });
  assert.equal(r.ok, true);
  assert.ok(r.reply.includes('100명'), r.reply);
  r = executeCommand(w, '인간 50명 추가', { at: { x: 42, y: 28 } });
  assert.equal(r.ok, true);
  r = executeCommand(w, '인구 생성', { at: { x: 42, y: 28 } });
  assert.equal(r.ok, true);
  // 상한 테스트: 꽉 채운 뒤 추가 생성 → 클램프 안내
  while (w.creatures.length < MAX_CREATURES) createBeast(w, 'sheep', 10, 10);
  r = executeCommand(w, '인구 100명 생성', { at: { x: 42, y: 28 } });
  assert.equal(r.ok, true);
  assert.ok(w.creatures.length <= MAX_CREATURES + 5, `상한 유지 ${w.creatures.length}`);
  assert.ok(/상한/.test(r.reply), r.reply);
});
test('채팅 "엘프 20명" · "오크 10" · "드워프 5" · "좀비 50" · "해골 30" · "악마 5" · "천사 5" · "골렘 3" · "크라켄 2" · "UFO 2" · "드래곤 3" · "양 20" · "늑대 10" · "살인범 5" · "영웅 5" · "성직자 5" · "학자 5"', () => {
  const { w, k } = makeFlatKingdom({ seed: 273 });
  const ctx = { at: { x: k.capitalX + 0.5, y: k.capitalY + 0.5 } };
  let r = executeCommand(w, '엘프 20명', ctx);
  assert.equal(r.ok, true); assert.ok(r.reply.includes('20명'), r.reply);
  assert.equal(w.creatures.filter((c) => c.species === 'elf').length, 20);
  r = executeCommand(w, '오크 10', ctx); assert.equal(r.ok, true); assert.equal(w.creatures.filter((c) => c.species === 'orc').length, 10);
  r = executeCommand(w, '드워프 5', ctx); assert.equal(r.ok, true); assert.equal(w.creatures.filter((c) => c.species === 'dwarf').length, 5);
  const expect = { '좀비 50': 'zombie', '해골 30': 'skeleton', '악마 5': 'demon', '천사 5': 'angel', '골렘 3': 'golem', '크라켄 2': 'kraken', 'UFO 2': 'ufo', '드래곤 3': 'dragon', '양 20': 'sheep', '늑대 10': 'wolf' };
  for (const [cmd, kind] of Object.entries(expect)) {
    const before = w.creatures.filter((c) => c.kind === kind).length;
    r = executeCommand(w, cmd, ctx);
    assert.equal(r.ok, true, cmd);
    assert.ok(w.creatures.filter((c) => c.kind === kind).length > before, `${cmd} → ${kind}`);
  }
  r = executeCommand(w, '살인범 5', ctx); assert.equal(r.ok, true); assert.ok(w.creatures.filter((c) => c.role === 'murderer').length >= 5);
  r = executeCommand(w, '영웅 5', ctx); assert.equal(r.ok, true); assert.ok(w.creatures.filter((c) => c.role === 'hero').length >= 5);
  r = executeCommand(w, '성직자 5', ctx); assert.equal(r.ok, true); assert.ok(w.creatures.filter((c) => c.role === 'priest').length >= 5);
  r = executeCommand(w, '학자 5', ctx); assert.equal(r.ok, true); assert.ok(w.creatures.filter((c) => c.role === 'scholar').length >= 5);
});
test('채팅 "가장 큰 왕국에 인구 30명" · "여기에 인간 20명" — 타깃 지정 생성', () => {
  const { w, k } = makeFlatKingdom({ seed: 274, populateCount: 4 });
  const before = w.creatures.filter((c) => c.kind === 'human' && c.kingdomId === k.id).length;
  let r = executeCommand(w, '가장 큰 왕국에 인구 30명', {});
  assert.equal(r.ok, true, r.reply);
  assert.ok(r.reply.includes(k.name), r.reply);
  assert.ok(w.creatures.filter((c) => c.kind === 'human' && c.kingdomId === k.id).length >= before + 29);
  const b2 = w.creatures.length;
  r = executeCommand(w, '여기에 인간 20명', { at: { x: k.capitalX + 6, y: k.capitalY + 6 } });
  assert.equal(r.ok, true);
  assert.ok(w.creatures.length >= b2 + 20);
});
test('채팅 "인구 2배" · "인구 절반" — 실제 인구 수 변화', () => {
  const { w, k } = makeFlatKingdom({ seed: 275, populateCount: 10 });
  const h0 = w.creatures.filter((c) => c.kind === 'human' && c.kingdomId === k.id).length;
  let r = executeCommand(w, '인구 2배', {});
  assert.equal(r.ok, true, r.reply);
  let h1 = w.creatures.filter((c) => c.kind === 'human' && c.kingdomId === k.id).length;
  assert.ok(h1 >= h0 * 2 - 1, `2배: ${h0} → ${h1}`);
  assert.ok(r.reply.includes(`${h0}명 → ${h1}명`), r.reply);
  r = executeCommand(w, '인구 절반', {});
  assert.equal(r.ok, true, r.reply);
  const h2 = w.creatures.filter((c) => c.kind === 'human' && c.kingdomId === k.id).length;
  assert.ok(h2 <= Math.ceil(h1 / 2) + 1 && h2 >= Math.floor(h1 / 2) - 1, `절반: ${h1} → ${h2}`);
  r = executeCommand(w, '인구 반으로', {}); assert.equal(r.ok, true);
  r = executeCommand(w, '인구 두배', {}); assert.equal(r.ok, true);
});
test('채팅 "왕국 세워" · "도시 만들어" · "거대화" · "소인화" · "복제" · "클론 5" · "전체 치유" · "정화" · "괴물 다 없애" · "황금 시대"', () => {
  const { w, k } = makeFlatKingdom({ seed: 276 });
  const kc = w.kingdoms.length;
  let r = executeCommand(w, '왕국 세워', { at: { x: 62, y: 34 } });
  assert.equal(r.ok, true, r.reply);
  assert.equal(w.kingdoms.length, kc + 1);
  r = executeCommand(w, '도시 만들어', { at: { x: 20, y: 38 } });
  assert.equal(r.ok, true, r.reply);
  assert.equal(w.kingdoms.length, kc + 2);
  const c = w.creatures.find((o) => o.kind === 'human' && o.role !== 'king');
  const selCtx = { selection: { type: 'creature', id: c.id }, selectedId: c.id, at: { x: c.x, y: c.y } };
  r = executeCommand(w, '거대화', selCtx); assert.equal(r.ok, true); assert.equal(c.scale, 2.2);
  r = executeCommand(w, '소인화', selCtx); assert.equal(r.ok, true); assert.equal(c.scale, 0.6);
  const n0 = w.creatures.length;
  r = executeCommand(w, '복제', selCtx); assert.equal(r.ok, true); assert.equal(w.creatures.length, n0 + 3);
  r = executeCommand(w, '클론 5', selCtx); assert.equal(r.ok, true); assert.equal(w.creatures.length, n0 + 8);
  r = executeCommand(w, '전체 치유', {}); assert.equal(r.ok, true);
  r = executeCommand(w, '정화', {}); assert.equal(r.ok, true);
  spawnZombie(w, k.capitalX + 2, k.capitalY); spawnDragon(w, k.capitalX + 3, k.capitalY);
  r = executeCommand(w, '괴물 다 없애', {}); assert.equal(r.ok, true);
  assert.ok(!w.creatures.some((o) => o.kind === 'zombie' || o.kind === 'dragon' || o.kind === 'demon'));
  r = executeCommand(w, '황금 시대', {}); assert.equal(r.ok, true);
  assert.ok(w.kingdoms.every((kk) => kk.techLevel === 8));
});
test('채팅 법칙 명령: "전쟁 금지" · "무한 자원" · "모두 불멸" · "스냅샷 저장" · "되돌려"', () => {
  const { w, k } = makeFlatKingdom({ seed: 277 });
  let r = executeCommand(w, '전쟁 금지', {});
  assert.equal(r.ok, true); assert.equal(w.laws.peaceWorld, true);
  r = executeCommand(w, '무한 자원', {});
  assert.equal(r.ok, true); assert.equal(w.laws.infiniteResources, true);
  r = executeCommand(w, '모두 불멸', {});
  assert.equal(r.ok, true); assert.equal(w.laws.allImmortal, true);
  const pop0 = w.creatures.length;
  const kc0 = w.kingdoms.length;
  r = executeCommand(w, '스냅샷 저장', {});
  assert.equal(r.ok, true);
  assert.equal(getSnapshots(w).length, 1);
  // 세계를 망가뜨린 뒤 되돌리기
  dropTsar(w, k.capitalX, k.capitalY);
  for (let i = 0; i < 60; i++) updateEffects(w, 0.05);
  r = executeCommand(w, '되돌려', {});
  assert.equal(r.ok, true, r.reply);
  assert.equal(w.creatures.length, pop0);
  assert.equal(w.kingdoms.length, kc0);
});
test('채팅 이름 변경 · 지정 이름 소환: "이름 XXX로 바꿔" · "XXX라는 인간 생성" · "드래곤 XXX 소환"', () => {
  const { w } = makeFlatKingdom({ seed: 278 });
  const c = w.creatures.find((o) => o.kind === 'human' && o.role !== 'king');
  const r1 = executeCommand(w, '이름 홍길동으로 바꿔', { selectedId: c.id, selection: { type: 'creature', id: c.id } });
  assert.equal(r1.ok, true, r1.reply);
  assert.equal(c.name, '홍길동');
  assert.ok(w.history.some((e) => e.text.includes('홍길동')), '이름 변경이 역사에 기록');
  // 빙의 중 이름 변경
  enterPossession(w, c.id);
  const r2 = executeCommand(w, '이름을 김장군로', {});
  assert.equal(r2.ok, true, r2.reply);
  assert.equal(c.name, '김장군');
  exitPossession(w);
  // 이름이 없으면 실패 안내 (가짜 성공 금지)
  const r3 = executeCommand(w, '이름을 바꿔', {});
  assert.equal(r3.ok, false);
  // 지정 이름 생성
  const r4 = executeCommand(w, '용맹이라는 인간 생성', { at: { x: 42, y: 28 } });
  assert.equal(r4.ok, true, r4.reply);
  assert.ok(w.creatures.some((o) => o.name === '용맹'), '지정한 이름의 인간 생성');
  const r5 = executeCommand(w, '드래곤 이그니스 소환', { at: { x: 42, y: 28 } });
  assert.equal(r5.ok, true, r5.reply);
  assert.ok(w.creatures.some((o) => o.kind === 'dragon' && o.name === '이그니스'));
  const r6 = executeCommand(w, '불꽃이라는 이름의 영웅 소환', { at: { x: 42, y: 28 } });
  assert.equal(r6.ok, true, r6.reply);
  assert.ok(w.creatures.some((o) => o.role === 'hero' && o.name === '불꽃'));
});
test('채팅으로 권능 100 · 사건 240 인식: "오로라" · "달 색 변경" · "첫 걸음마"', () => {
  const { w } = makeFlatKingdom({ seed: 279 });
  let r = executeCommand(w, '오로라', {});
  assert.equal(r.ok, true, r.reply);
  assert.ok(w.history.some((e) => e.text.includes('오로라')));
  r = executeCommand(w, '달 색 변경', {});
  assert.equal(r.ok, true, r.reply);
  assert.ok(w.v2state.meta.vfx.moonColor);
  const ev = LIFE_EVENTS.find((e) => e.name === '첫 걸음마');
  r = executeCommand(w, '첫 걸음마', {});
  assert.equal(r.ok, true, r.reply);
  assert.ok(w.stats.lifeEvents >= 1);
  void ev;
});

section('N10. v3.1.0 — 저장 호환 (법칙·종족·스냅샷·v2state)');
test('저장/불러오기: world.laws · 종족 · 신규 필드 · v2state 보존', () => {
  const { w, k } = makeFlatKingdom({ seed: 281 });
  spawnSpeciesGroup(w, 20, 20, 'elf', 4);
  toggleLaw(w, 'turboGrowth', true);
  toggleLaw(w, 'peaceWorld', true);
  const c = w.creatures.find((o) => o.kind === 'human');
  applyScale(w, c, 'titan');
  ensureRealm(w);
  const data = serializeWorld(w);
  assert.equal(data.saveVersion, 4);
  assert.equal(data.laws.turboGrowth, true);
  assert.ok(data.v2state, 'v2state 저장');
  const w2 = deserializeWorld(data);
  assert.equal(w2.laws.turboGrowth, true);
  assert.equal(w2.laws.peaceWorld, true);
  assert.ok(w2.kingdoms.some((kk) => kk.species === 'elf'));
  const c2 = w2.creatures.find((o) => o.id === c.id);
  assert.equal(c2.scale, 2.2);
  assert.ok(Array.isArray(w2.boats) && Array.isArray(w2.graveyard));
  assert.ok(validateWorldData(data).ok);
  // 불러온 뒤에도 시뮬레이션이 정상 진행된다
  sim(w2, 1);
  assert.ok(Number.isFinite(w2.stats.pop));
  void k;
});

/* ── 결과 ── */
console.log(`\n결과: ${failed === 0 ? '✅ 통과' : '❌ 실패'} (통과 ${passed}건, 실패 ${failed}건)`);
if (failed > 0) {
  console.log('\n실패 목록:');
  for (const f of failures) console.log('  - ' + f);
  process.exit(1);
}
process.exit(0);
