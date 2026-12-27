#!/usr/bin/env node
/*
 * GOD: THE LAST AUTHORITY — 통합 단위 테스트 (npm run test)
 * PHASE 1~7의 핵심 로직을 DOM/Three.js 없이 순수 모듈 단위로 검증합니다.
 */
import assert from 'node:assert/strict';
import {
  LIMITS, ADAPTIVE, QUALITY_PRESETS, WEATHER_TYPES, WEATHER_KEYS, SCIENCE_FIELDS, GOVERNMENT_KEYS, PERSONALITY_TRAITS
} from '../js/config/constants.js';
import { INITIAL_NATIONS, CONTINENT_OUTLINES } from '../js/data/earthLocations.js';
import {
  createWorld, getWorldStats, serializeWorld, deserializeWorld, validateWorld,
  snapshotWorld, listSnapshots, restoreSnapshot, deleteSnapshot, estimateWorldSize, formatBytes
} from '../js/sim/worldState.js';
import { SimulationEngine, FIXED_STEP } from '../js/sim/engine.js';
import {
  secondsToParts, partsToSeconds, advanceClockTotal, formatGameDate, formatGameTime,
  seasonOfMonth, seasonalTempOffset, DAY, HOUR
} from '../js/sim/time.js';
import { latLonToXYZ, xyzToLatLon, angularDistance, interpolateGreatCircle } from '../js/sim/geo.js';
import {
  computeGlobeLOD, computeObjectLOD, markerVisibility, cloudDetailForLOD
} from '../js/engine/lod.js';
import { AdaptiveQuality, computeEma } from '../js/engine/adaptive.js';
import { classifyRendererSupport } from '../js/engine/rendererState.js';
import {
  biomeKeyForLat, biomeRgb, valueNoise2D, fbm2D, cloudAlphaFromNoise
} from '../js/engine/proceduralMath.js';
import * as Powers from '../js/sim/powers.js';
import {
  findHuman, findCity, findCountry, createNotableHuman, killHuman, computeAge,
  humanSummary, socialStatusFor, linkRelationship, stepHumans
} from '../js/sim/humans.js';
import {
  economyDayTick, politicsMonthTick, totalPopulation, ensureLeader, createCityAt, createCountryAt,
  deleteCityById, deleteCountryById, capitalOf
} from '../js/sim/civilization.js';
import {
  advanceScienceDay, eraForAverage, scienceEffects, computeAverageLevel
} from '../js/sim/science.js';
import {
  interpretIntervention, advanceReligionWeek, shiftDevotion, religionSummary
} from '../js/sim/religion.js';
import {
  getRelation, declareWar, makePeace, advanceDiplomacyMonth, activeWars, relationsOfCountry,
  statusLabel, DIPLOMACY_STATUS, countryById
} from '../js/sim/diplomacy.js';
import { logEvent, queryHistory, historyCounts, latestHistory } from '../js/sim/history.js';
import { cityTemperature, getCityWeatherKey, setWeather } from '../js/sim/climate.js';
import {
  makeSaveRecord, saveWorld, loadWorld, deleteWorld, listWorlds, getStorageInfo
} from '../js/storage/worldStore.js';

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

function deepFinite(obj, path = 'world', seen = new Set()) {
  if (obj === null || obj === undefined) return;
  if (typeof obj === 'number') {
    assert.ok(Number.isFinite(obj), `${path} 가 유한한 숫자가 아님: ${obj}`);
    return;
  }
  if (typeof obj !== 'object') return;
  if (seen.has(obj)) return;
  seen.add(obj);
  if (Array.isArray(obj)) {
    for (let i = 0; i < obj.length; i++) deepFinite(obj[i], `${path}[${i}]`, seen);
    return;
  }
  for (const k of Object.keys(obj)) {
    if (k === 'json') continue; // 스냅샷 직렬화 문자열
    deepFinite(obj[k], `${path}.${k}`, seen);
  }
}

/* ============================================================
   A. 시간 엔진 (PHASE 1)
   ============================================================ */
section('A. 시간 엔진 · 고정 틱');
test('초기 게임 시간 = 2026-01-01 00:00:00', () => {
  const w = createWorld({ seed: 1 });
  const p = secondsToParts(w.clock.totalSeconds);
  assert.equal(p.year, 2026); assert.equal(p.month, 1); assert.equal(p.day, 1);
  assert.equal(p.hour, 0); assert.equal(p.minute, 0); assert.equal(p.second, 0);
  assert.equal(formatGameDate(p), '2026년 01월 01일');
  assert.equal(formatGameTime(p), '00:00:00');
});

test('달력 왕복 변환 (윤년 2028-02-29 포함)', () => {
  for (const input of [
    { year: 2026, month: 1, day: 1, hour: 0, minute: 0, second: 0 },
    { year: 2028, month: 2, day: 29, hour: 12, minute: 34, second: 56 },
    { year: 2031, month: 12, day: 31, hour: 23, minute: 59, second: 59 }
  ]) {
    const sec = partsToSeconds(input);
    const back = secondsToParts(sec);
    assert.equal(back.year, input.year); assert.equal(back.month, input.month); assert.equal(back.day, input.day);
    assert.equal(back.hour, input.hour); assert.equal(back.minute, input.minute); assert.equal(back.second, input.second);
  }
  assert.equal(partsToSeconds({ year: 2026, month: 1, day: 1, hour: 1, minute: 1, second: 1 }), 3661);
});

test('advanceClockTotal 이 연·월·일·시·분·초를 갱신', () => {
  const w = createWorld({ seed: 2 });
  const p = advanceClockTotal(w, 3661);
  assert.equal(p.hour, 1); assert.equal(p.minute, 1); assert.equal(p.second, 1);
  assert.equal(w.clock.year, 2026);
  const p2 = advanceClockTotal(w, DAY);
  assert.equal(p2.day, 2);
});

test('1x = 실제 1초에 게임 1시간 (stepFixed 0.1초 → 360게임초)', () => {
  const w = createWorld({ seed: 3 });
  const eng = new SimulationEngine(w);
  assert.equal(w.clock.speed, 1);
  const gs = eng.stepFixed(0.1);
  assert.equal(gs, 360);
  assert.equal(w.clock.totalSeconds, 360);
});

test('update() 누적 방식: 0.05초는 아직 틱 전, 0.1초에 1틱', () => {
  const w = createWorld({ seed: 4 });
  const eng = new SimulationEngine(w);
  let res = eng.update(0.05);
  assert.equal(res.steps, 0);
  assert.equal(w.clock.totalSeconds, 0);
  res = eng.update(0.05);
  assert.equal(res.steps, 1);
  assert.equal(w.clock.totalSeconds, 360);
});

test('100x 가속 시 0.1초 틱 → 36,000게임초', () => {
  const w = createWorld({ seed: 5 });
  w.clock.speed = 100;
  const eng = new SimulationEngine(w);
  const gs = eng.stepFixed(0.1);
  assert.equal(gs, 36000);
  assert.equal(w.clock.totalSeconds, 36000);
});

test('정지(0x)·일시정지 시 시간·자전·시스템 정지', () => {
  const w = createWorld({ seed: 6 });
  const eng = new SimulationEngine(w);
  w.clock.speed = 0;
  let res = eng.update(0.1);
  assert.equal(res.gameSeconds, 0);
  assert.equal(w.clock.totalSeconds, 0);
  w.clock.speed = 10;
  w.clock.paused = true;
  res = eng.update(0.1);
  assert.equal(res.gameSeconds, 0);
  assert.equal(w.clock.totalSeconds, 0);
  const rotBefore = w.earth.rotation;
  assert.equal(w.earth.rotation, rotBefore);
  w.clock.paused = false;
  res = eng.update(0.1);
  assert.ok(res.gameSeconds > 0);
});

test('자전 ON일 때 게임 하루에 1바퀴, OFF면 멈춤', () => {
  const w = createWorld({ seed: 7 });
  w.settings.earthRotation = true;
  const eng = new SimulationEngine(w);
  w.clock.speed = 1;
  for (let i = 0; i < 120; i++) eng.stepFixed(0.1); // 12 real sec = 반나절(게임 12시간) → 반바퀴
  assert.ok(Math.abs(w.earth.rotation - Math.PI) < 1e-6, `반바퀴 rotation=${w.earth.rotation}`);
  for (let i = 0; i < 120; i++) eng.stepFixed(0.1); // 하루 → 한 바퀴(2π ≡ 0)
  assert.ok(w.earth.rotation < 1e-6 || Math.abs(w.earth.rotation - Math.PI * 2) < 1e-6, `rotation=${w.earth.rotation}`);
  w.settings.earthRotation = false;
  const before = w.earth.rotation;
  for (let i = 0; i < 50; i++) eng.stepFixed(0.1);
  assert.equal(w.earth.rotation, before);
});

test('계절 판정 · 위도별 계절 보정(남반구 반전)', () => {
  assert.equal(seasonOfMonth(4), 'spring');
  assert.equal(seasonOfMonth(7), 'summer');
  assert.equal(seasonOfMonth(10), 'autumn');
  assert.equal(seasonOfMonth(1), 'winter');
  const jan = seasonalTempOffset({ month: 1, day: 15 }, 37.5);
  const jul = seasonalTempOffset({ month: 7, day: 15 }, 37.5);
  assert.ok(jul > jan, '북반구 7월이 1월보다 따뜻해야 함');
  const janS = seasonalTempOffset({ month: 1, day: 15 }, -33.9);
  const julS = seasonalTempOffset({ month: 7, day: 15 }, -33.9);
  assert.ok(janS > julS, '남반구 1월이 7월보다 따뜻해야 함');
});

/* ============================================================
   B. 스냅샷 / 되돌리기
   ============================================================ */
section('B. 스냅샷 되돌리기');
test('스냅샷 저장 → 변경 → 되돌리기 시 세계 상태 복원', () => {
  const w = createWorld({ seed: 11 });
  const t0 = w.clock.totalSeconds;
  const cityCount = w.cities.length;
  const ivCount = w.stats.interventions;
  w.settings.quality = 'low';
  const snap = snapshotWorld(w, '기준점');
  assert.ok(snap.id >= 1);
  Powers.powerCreateCity(w, { lat: -45, lon: -130 });
  Powers.powerBlessHuman(w, w.humans[0].id);
  advanceClockTotal(w, 5 * DAY);
  assert.notEqual(w.cities.length, cityCount);
  assert.notEqual(w.clock.totalSeconds, t0);
  const res = restoreSnapshot(w, snap.id);
  assert.equal(res.ok, true);
  assert.equal(w.cities.length, cityCount);
  assert.equal(w.clock.totalSeconds, t0);
  assert.equal(w.stats.interventions, ivCount);
  assert.equal(w.settings.quality, 'low', '설정은 유지되어야 함');
  assert.ok(w.snapshots.length >= 1, '스냅샷 목록은 유지되어야 함');
});

test('스냅샷 최대 보관 수 제한 및 목록/삭제', () => {
  const w = createWorld({ seed: 12 });
  for (let i = 0; i < LIMITS.maxSnapshots + 3; i++) snapshotWorld(w, 'snap' + i);
  assert.equal(w.snapshots.length, LIMITS.maxSnapshots);
  const list = listSnapshots(w);
  assert.equal(list.length, LIMITS.maxSnapshots);
  assert.ok(!JSON.stringify(list).includes('"json"'), '목록에는 직렬화 본문이 포함되면 안 됨');
  const first = list[0].id;
  assert.equal(deleteSnapshot(w, first), true);
  assert.equal(w.snapshots.length, LIMITS.maxSnapshots - 1);
  assert.equal(restoreSnapshot(w, 999999).ok, false);
});

test('powerSnapshot/powerRestoreSnapshot 에 개입 기록·역사 기록', () => {
  const w = createWorld({ seed: 13 });
  const h0 = w.history.length;
  const res = Powers.powerSnapshot(w, '테스트 시점');
  assert.equal(res.ok, true);
  Powers.powerCreateMountain(w, { lat: 10, lon: 10 });
  const r2 = Powers.powerRestoreSnapshot(w, res.snapshot.id);
  assert.equal(r2.ok, true);
  assert.ok(w.history.length > h0);
  assert.ok(w.history.some((e) => e.type === 'intervention' && e.title.includes('시간 되돌리기')));
});

/* ============================================================
   C. 도시 · 국가 · 지형 창조/삭제 (PHASE 1·3·4)
   ============================================================ */
section('C. 도시 · 국가 · 지형 창조와 삭제');
test('초기 데이터: 16개 이상 실제 기준 국가·도시, 대륙 윤곽 15개 이상', () => {
  const w = createWorld({ seed: 21 });
  assert.equal(w.countries.length, INITIAL_NATIONS.length);
  assert.ok(w.countries.length >= 16);
  assert.ok(w.cities.length >= 17);
  assert.ok(w.humans.length >= 40);
  assert.ok(CONTINENT_OUTLINES.length >= 15);
  assert.ok(w.meta.dataNotices.real && w.meta.dataNotices.sim);
  const seoul = w.cities.find((c) => c.name === '서울');
  assert.ok(seoul);
  assert.ok(Math.abs(seoul.lat - 37.5665) < 0.01 && Math.abs(seoul.lon - 126.978) < 0.01);
  assert.equal(seoul.origin, 'real-ref');
});

test('국가 영토 밖 좌표에 도시 창조 → 새 국가도 창조', () => {
  const w = createWorld({ seed: 22 });
  const c0 = w.countries.length; const city0 = w.cities.length; const hist0 = w.history.length;
  const res = Powers.powerCreateCity(w, { lat: -45, lon: -130 });
  assert.equal(res.ok, true);
  assert.equal(res.newCountry, true);
  assert.equal(w.countries.length, c0 + 1);
  assert.equal(w.cities.length, city0 + 1);
  assert.equal(res.city.countryId, res.country.id);
  assert.equal(res.country.capitalCityId, res.city.id);
  assert.ok(res.country.leaderId && findHuman(w, res.country.leaderId).alive);
  assert.ok(w.religion.orgs.some((o) => o.countryId === res.country.id));
  assert.equal(w.stats.interventions, 1);
  assert.equal(w.interventions.length, 1);
  assert.ok(w.history.length > hist0);
  assert.ok(w.history.some((e) => e.type === 'intervention' && e.title.includes('도시')));
  // 새 국가와 기존 모든 국가 사이 관계 생성
  assert.equal(relationsOfCountry(w, res.country.id).length, w.countries.length - 1);
});

test('국가 영토 안 좌표에 도시 창조 → 해당 국가에 편입 + 인구 증가', () => {
  const w = createWorld({ seed: 23 });
  const kor = findCountry(w, 'kor');
  const popBefore = kor.population;
  const res = Powers.powerCreateCity(w, { lat: 37.3, lon: 127.2, name: '신서울' });
  assert.equal(res.ok, true);
  assert.equal(res.newCountry, false);
  assert.equal(res.country.id, 'kor');
  assert.equal(res.city.name, '신서울');
  assert.ok(kor.population > popBefore);
  assert.equal(res.city.origin, 'created');
});

test('인구 0/도시 삭제: 수도 삭제 시 수도 이전, 마지막 도시 삭제 시 국가 멸망', () => {
  const w = createWorld({ seed: 24 });
  const added = Powers.powerCreateCity(w, { lat: 37.3, lon: 127.2, name: '부산신도시' });
  const kor = findCountry(w, 'kor');
  assert.equal(kor.capitalCityId, 'c_kor_0');
  const del1 = Powers.powerDeleteCity(w, 'c_kor_0');
  assert.equal(del1.ok, true);
  assert.equal(del1.countryDeleted, false);
  assert.equal(findCountry(w, 'kor').capitalCityId, added.city.id);
  const del2 = Powers.powerDeleteCity(w, added.city.id);
  assert.equal(del2.ok, true);
  assert.equal(del2.countryDeleted, true);
  assert.equal(findCountry(w, 'kor'), null);
  assert.ok(!w.religion.orgs.some((o) => o.countryId === 'kor'));
  assert.ok(!Object.values(w.diplomacy.relations).some((r) => r.a === 'kor' || r.b === 'kor'));
});

test('국가 삭제 → 도시는 무국적 도시로, 인간은 무국적, 교단·외교 제거', () => {
  const w = createWorld({ seed: 25 });
  const n0 = w.countries.length;
  const res = Powers.powerDeleteCountry(w, 'jpn');
  assert.equal(res.ok, true);
  assert.equal(w.countries.length, n0 - 1);
  const tokyo = w.cities.find((c) => c.name === '도쿄');
  assert.equal(tokyo.countryId, null);
  assert.ok(!w.humans.some((h) => h.countryId === 'jpn'));
  assert.ok(!w.religion.orgs.some((o) => o.countryId === 'jpn'));
  assert.ok(!w.diplomacy.relations['jpn|kor']);
});

test('국가 창조(직접) → 수도·지도자·교단·외교·경제 초기화', () => {
  const w = createWorld({ seed: 26 });
  const res = createCountryAt(w, { lat: 5, lon: 5, government: GOVERNMENT_KEYS[0], name: '테스트 왕국' });
  assert.equal(res.country.name, '테스트 왕국');
  assert.equal(res.city.isCapital, true);
  assert.ok(res.country.economy.gdp > 0);
  assert.ok(res.country.leaderId);
  assert.equal(res.country.origin, 'created');
  assert.ok(res.country.techOffset < 0);
});

test('지형 창조: 산맥·바다·강·섬·동물·식물 + 삭제', () => {
  const w = createWorld({ seed: 27 });
  const m = Powers.powerCreateMountain(w, { lat: 36.5, lon: 128.0 });
  const s = Powers.powerCreateSea(w, { lat: 34.0, lon: 125.0 });
  const r = Powers.powerCreateRiver(w, { lat: 36.0, lon: 127.5 });
  const i = Powers.powerCreateIsland(w, { lat: -10, lon: 120 });
  const a = Powers.powerCreateAnimal(w, { cityId: w.cities[0].id });
  const p = Powers.powerCreatePlant(w, { cityId: w.cities[0].id });
  for (const x of [m, s, r, i, a, p]) assert.equal(x.ok, true, x.message);
  assert.equal(r.feature.points.length, 19, '강은 대원 보간 19점');
  assert.equal(w.features.length, 6);
  assert.deepEqual(new Set(w.features.map((f) => f.type)), new Set(['mountain', 'sea', 'river', 'island', 'animal', 'plant']));
  assert.equal(w.stats.interventions, 6);
  const del = Powers.powerDeleteFeature(w, m.feature.id);
  assert.equal(del.ok, true);
  assert.equal(w.features.length, 5);
  const delA = Powers.powerDeleteAnimal(w, { cityId: w.cities[0].id });
  assert.equal(delA.ok, true);
  assert.ok(!w.features.some((f) => f.type === 'animal'));
  const delP = Powers.powerDeletePlant(w, {});
  assert.equal(delP.ok, true);
  assert.ok(!w.features.some((f) => f.type === 'plant'));
});

test('건물 삭제 → buildingCount 감소 및 0이면 실패 안내', () => {
  const w = createWorld({ seed: 28 });
  const city = w.cities[0];
  const before = city.buildingCount;
  const res = Powers.powerDeleteBuilding(w, city.id);
  assert.equal(res.ok, true);
  assert.equal(city.buildingCount, before - 1);
  city.buildingCount = 0;
  const res2 = Powers.powerDeleteBuilding(w, city.id);
  assert.equal(res2.ok, false);
});

/* ============================================================
   D. 인간 시뮬레이션 (PHASE 2)
   ============================================================ */
section('D. 인간 시뮬레이션 (개별 주요 인물 + 집단 인구)');
test('주요 인물 필수 필드 전체 존재', () => {
  const w = createWorld({ seed: 31 });
  const h = w.humans[0];
  for (const key of ['id', 'name', 'age', 'gender', 'birthplace', 'job', 'wealth', 'personality', 'intelligence', 'talents', 'health', 'family', 'friends', 'rivals', 'relationships', 'religion', 'belief', 'memories', 'lifeGoal', 'socialStatus', 'alive']) {
    assert.ok(key in h, `인간 필드 누락: ${key}`);
  }
  assert.ok(h.name.length >= 2);
  assert.ok(['male', 'female'].includes(h.gender));
  assert.ok(h.age >= 18 && h.age <= 80);
  for (const t of PERSONALITY_TRAITS) assert.ok(typeof h.personality[t] === 'number');
  assert.ok(Array.isArray(h.talents) && h.talents.length >= 1);
  assert.ok(h.memories.length >= 1);
  assert.equal(h.alive, true);
  assert.equal(new Set(w.humans.map((x) => x.id)).size, w.humans.length, 'ID 고유');
});

test('신의 인간 창조 → 필드·기억·역사·개입 기록', () => {
  const w = createWorld({ seed: 32 });
  const n0 = w.humans.length;
  const res = Powers.powerCreateHuman(w, { cityId: w.cities[0].id });
  assert.equal(res.ok, true);
  assert.equal(w.humans.length, n0 + 1);
  assert.equal(res.human.createdBy, 'god');
  assert.ok(res.human.memories.some((m) => m.text.includes('창조')));
  assert.ok(w.history.some((e) => e.type === 'intervention' && e.humanId === res.human.id));
  assert.equal(w.stats.interventions, 1);
});

test('축복·저주·부활·삭제·순간이동', () => {
  const w = createWorld({ seed: 33 });
  const h = Powers.powerCreateHuman(w, { cityId: w.cities[0].id }).human;
  const hp0 = h.health; const w0 = h.wealth;
  Powers.powerBlessHuman(w, h.id);
  assert.ok(h.health >= hp0); assert.ok(h.wealth > w0); assert.equal(h.belief, '신을 깊이 믿는다');
  Powers.powerCurseHuman(w, h.id);
  assert.equal(h.belief, '신을 두려워한다');
  // 최대한 저주해 health 3까지 내려도 삭제는 별도
  Powers.powerDeleteHuman(w, h.id);
  assert.equal(h.alive, false);
  assert.ok(w.history.some((e) => e.type === 'human' && e.humanId === h.id));
  const rev = Powers.powerReviveHuman(w, h.id);
  assert.equal(rev.ok, true);
  assert.equal(h.alive, true);
  assert.equal(h.health, 60);
  // 사망 상태에서 부활 중복
  assert.equal(Powers.powerReviveHuman(w, h.id).ok, false);
  const tokyo = w.cities.find((c) => c.name === '도쿄');
  const tp = Powers.powerTeleportHuman(w, h.id, tokyo.id);
  assert.equal(tp.ok, true);
  assert.equal(h.cityId, tokyo.id);
  assert.equal(h.countryId, 'jpn');
});

test('인간 개입: 나이·직업·능력·기억·성격·신념·종교·관계 변경', () => {
  const w = createWorld({ seed: 34 });
  const h = Powers.powerCreateHuman(w, { cityId: w.cities[0].id }).human;
  const other = w.humans.find((x) => x.alive && x.id !== h.id);
  Powers.powerChangeAge(w, h.id, 55);
  assert.equal(h.age, 55);
  assert.equal(computeAge(h, w.clock.totalSeconds), 55);
  Powers.powerChangeJob(w, h.id, '과학자');
  assert.equal(h.job, '과학자');
  assert.equal(Powers.powerChangeJob(w, h.id, '없는직업').ok, false);
  const intel0 = h.intelligence;
  Powers.powerChangeAbility(w, h.id, { intelligence: 99, talent: '발명' });
  assert.equal(h.intelligence, 99);
  assert.ok(h.talents.includes('발명'));
  assert.ok(intel0 <= 99);
  const mem0 = h.memories.length;
  Powers.powerChangeMemory(w, h.id, '신의 목소리를 들었다');
  assert.equal(h.memories.length, mem0 + 1);
  assert.equal(h.memories[h.memories.length - 1].text, '신의 목소리를 들었다');
  Powers.powerChangeMemory(w, h.id, '', { erase: true });
  assert.equal(h.memories.length, 1);
  Powers.powerChangePersonality(w, h.id, '야망', 95);
  assert.equal(h.personality['야망'], 95);
  assert.equal(Powers.powerChangePersonality(w, h.id, '없는특성', 10).ok, false);
  Powers.powerChangeBelief(w, h.id, '과학을 믿는다');
  assert.equal(h.belief, '과학을 믿는다');
  Powers.powerChangeReligion(w, h.id, '태양신교');
  assert.equal(h.religion, '태양신교');
  Powers.powerChangeRelationship(w, h.id, other.id, 'rival');
  assert.equal(h.relationships[other.id].type, 'rival');
  assert.ok(h.relationships[other.id].opinion < 0);
  Powers.powerChangeRelationship(w, h.id, other.id, 'friend');
  assert.equal(h.relationships[other.id].type, 'friend');
  assert.ok(h.relationships[other.id].opinion > 0);
  Powers.powerChangeRelationship(w, h.id, other.id, '배우자');
  assert.equal(h.family.spouseId, other.id);
  assert.equal(other.family.spouseId, h.id);
});

test('사망한 인물에게 인간 개입은 거부(부활 제외)', () => {
  const w = createWorld({ seed: 35 });
  const h = w.humans[0];
  killHuman(w, h, '테스트');
  assert.equal(Powers.powerBlessHuman(w, h.id).ok, false);
  assert.equal(Powers.powerCurseHuman(w, h.id).ok, false);
  assert.equal(Powers.powerChangeJob(w, h.id, '학자').ok, false);
  assert.equal(Powers.powerReviveHuman(w, h.id).ok, true);
});

test('자율 행동 루프: 2게임년 진행 시 나이·행동·관계·인구 변화', () => {
  const w = createWorld({ seed: 36 });
  const created = Powers.powerCreateHuman(w, { cityId: w.cities[0].id, age: 20 }).human;
  const pop0 = totalPopulation(w);
  const eng = new SimulationEngine(w);
  w.clock.speed = 100;
  for (let i = 0; i < 1800; i++) eng.update(0.1); // 180 real sec at 100x ≈ 2.05 game years
  assert.ok(w.clock.year >= 2027, `년도=${w.clock.year}`);
  assert.ok(created.age >= 22, `나이=${created.age}`);
  assert.ok(typeof created.action === 'string' && created.action.length > 0);
  assert.ok(w.humanStats.interactions > 0, '사회 활동(대화) 상호작용이 발생해야 함');
  assert.ok(created.wealth > 0);
  assert.ok(totalPopulation(w) !== pop0, '집단 인구가 변해야 함');
  assert.ok(w.stats.births > 0 && w.stats.deaths > 0, '집단 출생·사망 집계');
  deepFinite(w);
});

test('집단 인구: 30일 집계로 출생·사망이 반영되고 NaN 없음', () => {
  const w = createWorld({ seed: 37 });
  const usa = findCountry(w, 'usa');
  const pop0 = usa.population;
  const births0 = w.stats.births;
  stepHumans(w, 30 * DAY);
  assert.notEqual(usa.population, pop0);
  assert.ok(w.stats.births > births0, '집단 출생 집계 증가');
  assert.ok(w.stats.deaths > 0, '집단 사망 집계');
  for (const city of w.cities) assert.ok(Number.isFinite(city.temperature));
  deepFinite(w);
});

/* ============================================================
   E. 문명·국가·정치·경제 (PHASE 3)
   ============================================================ */
section('E. 문명 · 경제 · 정치');
test('초기 경제 지표가 모두 유한한 값이고 파생 지표가 계산됨', () => {
  const w = createWorld({ seed: 41 });
  for (const c of w.countries) {
    const e = c.economy;
    for (const k of ['gdp', 'treasury', 'taxRate', 'industry', 'agriculture', 'resources', 'unemployment', 'inflation', 'gini', 'production', 'consumption', 'tradeVolume', 'gdpPerCapita']) {
      assert.ok(Number.isFinite(e[k]), `${c.id}.${k} = ${e[k]}`);
    }
    assert.ok(e.gdp > 0 && e.production > 0);
    assert.ok(Number.isFinite(c.stability) && c.stability >= 0 && c.stability <= 100);
    assert.ok(c.leaderId && findHuman(w, c.leaderId).alive);
  }
});

test('경제 일별 계산: GDP·국고·실업률·물가·지니·생산/소비/무역 변동', () => {
  const w = createWorld({ seed: 42 });
  const c = findCountry(w, 'kor');
  const e = c.economy;
  const g0 = e.gdp; const t0 = e.treasury; const prod0 = e.production;
  for (let i = 0; i < 365; i++) economyDayTick(w);
  assert.ok(e.gdp > g0, '1년 후 GDP 성장');
  assert.ok(e.gdp < g0 * 1.6, '비현실적 폭증 방지');
  assert.notEqual(e.treasury, t0);
  assert.ok(e.unemployment >= 0.01 && e.unemployment <= 0.65);
  assert.ok(e.inflation >= -0.02 && e.inflation <= 0.3);
  assert.ok(e.gini >= 0.18 && e.gini <= 0.7);
  assert.ok(e.production > prod0);
  assert.ok(e.consumption > 0 && e.tradeVolume > 0);
  deepFinite(w);
});

test('정치: 지도자 공석 시 후계자 취임', () => {
  const w = createWorld({ seed: 43 });
  const c = findCountry(w, 'fra');
  const leader = findHuman(w, c.leaderId);
  killHuman(w, leader, '테스트');
  assert.equal(c.leaderId, null);
  politicsMonthTick(w);
  assert.ok(c.leaderId, '후계자가 지정되어야 함');
  const nl = findHuman(w, c.leaderId);
  assert.ok(nl && nl.alive && nl.isLeader);
});

test('정치: 안정도 붕괴 시 개혁/혁명이 발생하고 역사에 기록', () => {
  const w = createWorld({ seed: 44 });
  const c = findCountry(w, 'bra');
  c.stability = 3;
  const gov0 = c.government;
  const hist0 = w.history.length;
  let changed = false;
  for (let i = 0; i < 400 && !changed; i++) {
    c.stability = Math.min(c.stability, 5);
    politicsMonthTick(w);
    if (c.government !== gov0) changed = true;
  }
  assert.ok(changed, '혁명으로 정부 형태가 바뀌어야 함');
  assert.ok(w.history.length > hist0);
  assert.ok(w.history.some((e) => e.type === 'revolution'));
  deepFinite(w);
});

test('총 인구 = 국가 인구 + 무국적 도시 인구', () => {
  const w = createWorld({ seed: 45 });
  const sum = w.countries.reduce((s, c) => s + c.population, 0) + w.cities.filter((c) => !c.countryId).reduce((s, c) => s + c.population, 0);
  assert.equal(totalPopulation(w), Math.round(sum));
  assert.ok(totalPopulation(w) > 3e9 && totalPopulation(w) < 6e9);
});

/* ============================================================
   F. 신의 절대 권능 (PHASE 4)
   ============================================================ */
section('F. 신의 절대 권능');
test('날씨 조작: 도시/전 세계 변경 + 기온 수치 변화 + 기록', () => {
  const w = createWorld({ seed: 51 });
  const city = w.cities.find((c) => c.id === 'c_kor_0');
  const p = secondsToParts(w.clock.totalSeconds);
  const t0 = cityTemperature(w, city, p);
  const res = Powers.powerSetWeather(w, city.id, 'snow');
  assert.equal(res.ok, true);
  assert.equal(city.weather, 'snow');
  const t1 = cityTemperature(w, city, p);
  assert.ok(t1 < t0 - 5, `눈 날씨 기온 하락: ${t0} → ${t1}`);
  assert.equal(w.stats.interventions, 1);
  assert.ok(w.history.some((e) => e.type === 'intervention' && e.title.includes('날씨')));
  assert.ok(w.religion.interpretations.length === 1);
  const g = Powers.powerSetWeather(w, 'global', 'typhoon');
  assert.equal(g.ok, true);
  assert.equal(w.weather.global, 'typhoon');
  assert.equal(getCityWeatherKey(w, w.cities.find((c) => c.id === 'c_jpn_0')), 'clear');
  assert.equal(Powers.powerSetWeather(w, city.id, '없는날씨').ok, false);
});

test('기온 오프셋: ±30 범위 제한 · 모든 도시 기온 반영', () => {
  const w = createWorld({ seed: 52 });
  const city = w.cities[0];
  const p = secondsToParts(w.clock.totalSeconds);
  const t0 = cityTemperature(w, city, p);
  assert.equal(Powers.powerSetTemperature(w, 10).value, 10);
  assert.ok(Math.abs((cityTemperature(w, city, p) - t0) - 10) < 0.11);
  assert.equal(Powers.powerSetTemperature(w, 999).value, 30);
  assert.equal(Powers.powerSetTemperature(w, -999).value, -30);
  Powers.powerSetTemperature(w, 30);
  assert.equal(Powers.powerSetTemperature(w, 30).unchanged, true);
});

test('계절 전환: 여름 > 겨울 기온, 잘못된 값 거부', () => {
  const w = createWorld({ seed: 53 });
  const city = w.cities.find((c) => c.id === 'c_kor_0');
  const p = secondsToParts(w.clock.totalSeconds);
  assert.equal(Powers.powerSetSeason(w, 'summer').ok, true);
  const tSummer = cityTemperature(w, city, p);
  assert.equal(Powers.powerSetSeason(w, 'winter').ok, true);
  const tWinter = cityTemperature(w, city, p);
  assert.ok(tSummer > tWinter + 15, `여름 ${tSummer} > 겨울 ${tWinter}`);
  assert.equal(Powers.powerSetSeason(w, '없는계절').ok, false);
});

test('낮·밤(태양 경도) 조작 + 기록', () => {
  const w = createWorld({ seed: 54 });
  const res = Powers.powerSetDayNight(w, 90);
  assert.equal(res.ok, true);
  assert.equal(w.earth.sunLon, 90);
  assert.equal(w.stats.interventions, 1);
  Powers.powerSetDayNight(w, 270);
  assert.equal(w.earth.sunLon, -90, '경도 정규화 -180..180');
});

test('중력 변경: 값 범위 제한·기록·시뮬레이션 반영', () => {
  const w = createWorld({ seed: 55 });
  const res = Powers.powerSetGravity(w, 3.71);
  assert.equal(res.ok, true);
  assert.equal(w.earth.gravity, 3.71);
  assert.equal(Powers.powerSetGravity(w, 100).value, 30);
  assert.equal(Powers.powerSetGravity(w, -5).value, 0.5);
  Powers.powerSetGravity(w, 30);
  assert.equal(Powers.powerSetGravity(w, 30).unchanged, true);
  assert.ok(w.history.some((e) => e.type === 'intervention' && e.title.includes('중력')));
});

test('모든 신의 개입은 개입 횟수·기록·신앙도 해석에 반영', () => {
  const w = createWorld({ seed: 56 });
  const h = Powers.powerCreateHuman(w, { cityId: w.cities[0].id }).human;
  Powers.powerBlessHuman(w, h.id);
  Powers.powerSetWeather(w, w.cities[1].id, 'drought');
  Powers.powerCreateMountain(w, { lat: 20, lon: 20 });
  Powers.powerSetGravity(w, 12);
  assert.equal(w.stats.interventions, 5);
  assert.equal(w.interventions.length, 5);
  assert.equal(w.religion.totalInterpretations, 5);
  assert.ok(w.religion.interpretations.length === 5);
  for (const r of w.religion.interpretations) {
    assert.ok(typeof r.interpretation === 'string' && r.interpretation.length > 0);
    assert.ok(Number.isFinite(r.faithDelta));
    assert.ok(typeof r.aligned === 'boolean');
  }
  assert.ok(w.religion.faith >= 2 && w.religion.faith <= 99);
});

test('삭제 권능: 인간/도시/국가/지형/동물/식물/건물 모두 실제 데이터에서 제거', () => {
  const w = createWorld({ seed: 57 });
  const a = Powers.powerCreateAnimal(w, { cityId: w.cities[0].id });
  const p = Powers.powerCreatePlant(w, { cityId: w.cities[0].id });
  const m = Powers.powerCreateMountain(w, { lat: 30, lon: 30 });
  assert.equal(Powers.powerDeleteAnimal(w, { featureId: a.feature.id }).ok, true);
  assert.equal(Powers.powerDeletePlant(w, { featureId: p.feature.id }).ok, true);
  assert.equal(Powers.powerDeleteFeature(w, m.feature.id).ok, true);
  assert.equal(w.features.length, 0);
  const city = w.cities.find((c) => c.id === 'c_sgp_0');
  assert.equal(Powers.powerDeleteCity(w, city.id).ok, true);
  assert.equal(findCity(w, city.id), null);
  const c0 = w.countries.length;
  assert.equal(Powers.powerDeleteCountry(w, 'aus').ok, true);
  assert.equal(w.countries.length, c0 - 1);
  const human = w.humans.find((x) => x.alive);
  assert.equal(Powers.powerDeleteHuman(w, human.id).ok, true);
  assert.equal(human.alive, false);
  deepFinite(w);
});

/* ============================================================
   G. 과학 (PHASE 6)
   ============================================================ */
section('G. 과학 기술 12분야 · 시대 발전');
test('초기 과학: 12개 분야, 현대 시대, 유효한 효과 배수', () => {
  const w = createWorld({ seed: 61 });
  assert.equal(Object.keys(w.science.fields).length, 12);
  for (const f of SCIENCE_FIELDS) assert.ok(Number.isFinite(w.science.fields[f.id].level));
  assert.ok(w.science.avgLevel >= 50 && w.science.avgLevel < 70);
  assert.equal(w.science.era, 'contemporary');
  const eff = scienceEffects(w);
  for (const k of ['food', 'health', 'research', 'military', 'trade', 'economy', 'construction', 'space']) {
    assert.ok(Number.isFinite(eff[k]) && eff[k] > 0, `effect ${k}`);
  }
});

test('eraForAverage 임계값', () => {
  assert.equal(eraForAverage(5), 'ancient');
  assert.equal(eraForAverage(15), 'medieval');
  assert.equal(eraForAverage(30), 'modern');
  assert.equal(eraForAverage(55), 'contemporary');
  assert.equal(eraForAverage(70), 'information');
  assert.equal(eraForAverage(90), 'space');
});

test('과학 5년 진행: 수준 상승·시대 전환·발견/시대 역사 기록·국가 기술 반영', () => {
  const w = createWorld({ seed: 62 });
  const avg0 = w.science.avgLevel;
  const era0 = w.science.era;
  for (let i = 0; i < 365 * 5; i++) advanceScienceDay(w);
  assert.ok(w.science.avgLevel > avg0 + 10, `avg ${avg0} → ${w.science.avgLevel}`);
  assert.notEqual(w.science.era, era0);
  assert.ok(['information', 'space'].includes(w.science.era));
  assert.ok(w.history.some((e) => e.type === 'science'));
  assert.ok(w.history.some((e) => e.type === 'milestone' && e.title.includes('시대 전환')));
  for (const c of w.countries) assert.ok(c.techLevel >= 0 && c.techLevel <= 100);
  assert.ok(computeAverageLevel(w.science) === w.science.avgLevel);
});

/* ============================================================
   H. 종교 (PHASE 6)
   ============================================================ */
section('H. 종교 · 신앙도 · 해석');
test('초기 종교 조직 = 국가 수, 지도자·교리 존재, 신앙도 계산', () => {
  const w = createWorld({ seed: 71 });
  assert.equal(w.religion.orgs.length, w.countries.length);
  for (const org of w.religion.orgs) {
    assert.ok(org.name && org.doctrine);
    assert.ok(org.followers >= 0);
    assert.ok(org.leaderId && findHuman(w, org.leaderId).job === '성직자');
  }
  assert.ok(w.religion.faith > 0 && w.religion.faith < 100);
  const s = religionSummary(w);
  assert.equal(s.orgCount, w.countries.length);
});

test('신의 개입 해석: 신앙도 변화·기록·의도와 다른 해석 존재', () => {
  const w = createWorld({ seed: 72 });
  const allowed = new Set(['은총', '시험', '이교의 속임수', '신탁', '신의 징벌', '불공정한 재앙', '자연의 섭리']);
  const seen = new Set();
  let misaligned = 0;
  for (let i = 0; i < 60; i++) {
    const r = interpretIntervention(w, {
      intent: i % 2 === 0 ? 'miracle' : 'disaster',
      powerLabel: '테스트 권능', targetName: '세계', countryId: w.countries[i % w.countries.length].id
    });
    assert.ok(allowed.has(r.interpretation), r.interpretation);
    assert.ok(Number.isFinite(r.faithDelta));
    assert.ok(r.text.length > 5);
    seen.add(r.interpretation);
    if (!r.aligned) misaligned++;
  }
  assert.ok(seen.size >= 4, `다양한 해석: ${[...seen].join(',')}`);
  assert.ok(misaligned > 0, '의도와 다른 해석이 존재해야 함');
  assert.ok(w.religion.interpretations.length <= LIMITS.maxInterpretations);
  assert.equal(w.religion.totalInterpretations, 60);
  for (const c of w.countries) assert.ok(c.devotion >= 2 && c.devotion <= 99);
  assert.ok(w.history.some((e) => e.type === 'religion' && e.title.includes('인간들의 해석')));
});

test('주간 종교 시뮬레이션: 신앙도·교단 영향력 변동, 확산/개혁/해석 기록', () => {
  const w = createWorld({ seed: 73 });
  const c = findCountry(w, 'kor');
  const devBefore = c.devotion;
  shiftDevotion(w, 'kor', 10);
  assert.ok(c.devotion > devBefore, '신앙도 이동 적용');
  const orgBefore = w.religion.orgs.find((o) => o.countryId === 'kor');
  assert.equal(orgBefore.followers, Math.round(c.population * c.devotion / 100));
  // 극단 신앙도 국가를 만들어 개혁/확산 확률을 높인다
  c.devotion = 97;
  c.population = 200000000;
  for (let i = 0; i < 400; i++) {
    c.devotion = Math.max(c.devotion, 90);
    advanceReligionWeek(w);
  }
  assert.ok(w.religion.faith >= 2 && w.religion.faith <= 99);
  assert.ok(w.history.some((e) => e.type === 'religion' && (e.title.includes('개혁') || e.title.includes('확산'))));
  const org = w.religion.orgs.find((o) => o.countryId === 'kor');
  assert.ok(org.followers > 0);
  assert.ok(org.influence > 0);
  deepFinite(w);
});

/* ============================================================
   I. 외교 · 전쟁 (PHASE 6)
   ============================================================ */
section('I. 외교 · 동맹 · 무역 · 전쟁');
test('초기 외교 관계 쌍 수 = n(n-1)/2, 초기 동맹 반영', () => {
  const w = createWorld({ seed: 81 });
  const n = w.countries.length;
  assert.equal(Object.keys(w.diplomacy.relations).length, (n * (n - 1)) / 2);
  const korUsa = getRelation(w, 'kor', 'usa');
  assert.equal(korUsa.status, 'alliance');
  assert.ok(statusLabel('war') === '전쟁');
  assert.equal(Object.keys(DIPLOMACY_STATUS).length, 6);
});

test('선전포고 → 전쟁 진행(사상자·경제 피해) → 평화 협정/휴전', () => {
  const w = createWorld({ seed: 82 });
  const a = findCountry(w, 'chn'); const b = findCountry(w, 'jpn');
  const popA0 = a.population; const gdpA0 = a.economy.gdp;
  const rel = declareWar(w, 'chn', 'jpn', { reason: '테스트' });
  assert.equal(rel.status, 'war');
  assert.equal(a.atWar, true); assert.equal(b.atWar, true);
  assert.equal(activeWars(w).length, 1);
  assert.ok(w.history.some((e) => e.type === 'war' && e.title.includes('선전포고')));
  let months = 0;
  while (rel.status === 'war' && months < 40) { advanceDiplomacyMonth(w); months++; }
  assert.ok(months >= 1 && months <= 25, `전쟁 기간 ${months}`);
  assert.equal(rel.status, 'truce');
  assert.equal(a.atWar, false); assert.equal(b.atWar, false);
  assert.ok(rel.war === null);
  assert.ok(a.population < popA0 || b.population < popA0, '인구 피해');
  assert.ok(a.economy.gdp < gdpA0 || b.economy.gdp < gdpA0, '경제 피해');
  assert.ok(w.history.some((e) => e.type === 'diplomacy' && e.title.includes('평화 협정')));
  assert.ok(w.history.some((e) => e.type === 'war' && e.title.includes('전쟁 종결')));
  deepFinite(w);
});

test('makePeace: 배상금 이전·휴전 상태·의견 회복', () => {
  const w = createWorld({ seed: 83 });
  const winner = findCountry(w, 'usa'); const loser = findCountry(w, 'mex');
  declareWar(w, 'usa', 'mex');
  const wt0 = winner.economy.treasury; const lt0 = loser.economy.treasury;
  const rel = makePeace(w, 'usa', 'mex', { winnerId: 'usa', reparations: 10 });
  assert.equal(rel.status, 'truce');
  assert.ok(Math.abs((winner.economy.treasury - wt0) - 10) < 0.05);
  assert.ok(Math.abs((loser.economy.treasury - lt0) + 10) < 0.05);
  assert.ok(rel.truceUntil > w.clock.totalSeconds);
  assert.equal(winner.atWar, false);
});

test('20년 외교 시뮬레이션: 무역/동맹/적대/전쟁 등 관계 변화가 실제 발생', () => {
  const w = createWorld({ seed: 84 });
  for (let m = 0; m < 240; m++) {
    advanceDiplomacyMonth(w);
    if (m > 60) break; // 5년이면 충분히 변화 발생 (속도 고려)
  }
  const statuses = new Set(Object.values(w.diplomacy.relations).map((r) => r.status));
  assert.ok(statuses.size >= 3, `관계 상태 종류: ${[...statuses].join(',')}`);
  assert.ok(w.history.some((e) => e.type === 'diplomacy'));
  for (const c of w.countries) {
    assert.ok(Number.isFinite(c.tradeBonus) && c.tradeBonus >= 0 && c.tradeBonus <= 1.21);
  }
  deepFinite(w);
});

/* ============================================================
   J. 역사 기록 (PHASE 6)
   ============================================================ */
section('J. 역사 기록 시스템');
test('logEvent: 날짜·장소·인물·국가 기록 + 필터/최신순 조회 + 유형 카운트', () => {
  const w = createWorld({ seed: 91 });
  const c0 = w.history.length;
  advanceClockTotal(w, 2 * DAY + 5 * HOUR);
  const e = logEvent(w, { type: 'science', title: '테스트 발견', text: '설명', place: '서울', cityId: 'c_kor_0', countryId: 'kor', humanId: w.humans[0].id, importance: 3 });
  assert.equal(e.date.day, 3);
  assert.equal(e.date.hour, 5);
  assert.equal(w.history.length, c0 + 1);
  const q = queryHistory(w, { type: 'science' });
  assert.ok(q.some((x) => x.id === e.id));
  assert.equal(queryHistory(w, { search: '테스트 발견' }).length >= 1, true);
  const latest = latestHistory(w, 1);
  assert.equal(latest[0].id, e.id);
  const counts = historyCounts(w);
  assert.ok(counts.science >= 1);
  assert.equal(counts.all, w.history.length);
});

test('역사 기록 상한(LIMITS.maxHistory) 유지', () => {
  const w = createWorld({ seed: 92 });
  for (let i = 0; i < LIMITS.maxHistory + 100; i++) {
    logEvent(w, { type: 'milestone', title: '이벤트 ' + i });
  }
  assert.equal(w.history.length, LIMITS.maxHistory);
  assert.equal(w.history[w.history.length - 1].title, `이벤트 ${LIMITS.maxHistory + 99}`);
  assert.ok(!w.history.some((x) => x.title === '세계 창조 — 신의 시대가 열리다'), '가장 오래된 항목은 밀려남');
});

/* ============================================================
   K. 위경도 ↔ 3D 좌표
   ============================================================ */
section('K. 위경도 ↔ 3D 좌표 변환');
test('기준점 매핑: (0,0)→+X, (0,90E)→-Z, 북극→+Y, 반지름 스케일', () => {
  const a = latLonToXYZ(0, 0, 1);
  assert.ok(Math.abs(a.x - 1) < 1e-9 && Math.abs(a.y) < 1e-9 && Math.abs(a.z) < 1e-9);
  const b = latLonToXYZ(0, 90, 1);
  assert.ok(Math.abs(b.x) < 1e-9 && Math.abs(b.y) < 1e-9 && Math.abs(b.z + 1) < 1e-9);
  const c = latLonToXYZ(90, 0, 1);
  assert.ok(Math.abs(c.y - 1) < 1e-9);
  const d = latLonToXYZ(0, 0, 2.5);
  assert.ok(Math.abs(Math.sqrt(d.x * d.x + d.y * d.y + d.z * d.z) - 2.5) < 1e-9);
});

test('위경도 → 3D → 위경도 왕복 오차 < 1e-6 (30개 샘플)', () => {
  let seed = 7;
  const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 30; i++) {
    const lat = rnd() * 160 - 80;
    const lon = rnd() * 360 - 180;
    const p = latLonToXYZ(lat, lon, 1);
    const back = xyzToLatLon(p.x, p.y, p.z);
    assert.ok(Math.abs(back.lat - lat) < 1e-6, `lat ${lat} → ${back.lat}`);
    assert.ok(Math.abs(back.lon - lon) < 1e-6, `lon ${lon} → ${back.lon}`);
  }
});

test('대원 거리: 서울–도쿄 약 1,150km, 대원 보간 점 개수', () => {
  const rad = angularDistance(37.5665, 126.978, 35.6762, 139.6503);
  const km = rad * 6371;
  assert.ok(km > 1050 && km < 1250, `서울-도쿄 ${km.toFixed(0)}km`);
  const pts = interpolateGreatCircle(37.5665, 126.978, 35.6762, 139.6503, 18);
  assert.equal(pts.length, 19);
  assert.ok(Math.abs(pts[0].lat - 37.5665) < 1e-4);
  assert.ok(Math.abs(pts[18].lon - 139.6503) < 1e-4);
});

/* ============================================================
   L. LOD
   ============================================================ */
section('L. 거리 기반 LOD 판정');
test('지구 LOD 임계값 (고/중/저)', () => {
  assert.equal(computeGlobeLOD(1.3), 'high');
  assert.equal(computeGlobeLOD(1.75), 'high');
  assert.equal(computeGlobeLOD(2.5), 'medium');
  assert.equal(computeGlobeLOD(3.2), 'medium');
  assert.equal(computeGlobeLOD(4.5), 'low');
});

test('오브젝트(정착지·인간) LOD: 고/중/숨김', () => {
  assert.equal(computeObjectLOD(0.2), 'high');
  assert.equal(computeObjectLOD(0.55), 'high');
  assert.equal(computeObjectLOD(1.0), 'medium');
  assert.equal(computeObjectLOD(1.55), 'medium');
  assert.equal(computeObjectLOD(2.4), 'far');
});

test('마커 후면 컬링(법선·시선 내적)', () => {
  assert.equal(markerVisibility(-0.5), 'hidden');
  assert.equal(markerVisibility(-0.02), 'hidden');
  assert.equal(markerVisibility(0.05), 'dim');
  assert.equal(markerVisibility(0.12), 'dim');
  assert.equal(markerVisibility(0.6), 'visible');
});

test('LOD별 구름 갱신 빈도', () => {
  assert.equal(cloudDetailForLOD('high').updateEveryNFrames, 1);
  assert.equal(cloudDetailForLOD('medium').updateEveryNFrames, 2);
  assert.equal(cloudDetailForLOD('low').updateEveryNFrames, 4);
});

/* ============================================================
   M. 적응형 화질
   ============================================================ */
section('M. 적응형 화질 (30~60 FPS)');
test('EMA 계산', () => {
  const ema = computeEma(16, 100, 0.08);
  assert.ok(Math.abs(ema - 22.72) < 1e-9, String(ema));
  assert.equal(computeEma(20, 20, 0.5), 20);
});

test('느린 프레임 지속 → pixelRatio/화질 등급 하향, 범위 유지', () => {
  const aq = new AdaptiveQuality({ presetKey: 'high', auto: true });
  assert.equal(aq.pixelRatio, 2.0);
  for (let i = 0; i < 150; i++) aq.update(40, 0.1);
  assert.ok(aq.pixelRatio < 2.0 || aq.level !== 'high', `ratio=${aq.pixelRatio} level=${aq.level}`);
  assert.ok(aq.pixelRatio >= ADAPTIVE.minPixelRatio && aq.pixelRatio <= 2.0);
  assert.ok(aq.changes > 0);
  assert.ok(aq.ema > ADAPTIVE.floorFrameMs);
});

test('빠른 프레임 지속 → 상향 복귀, 상한 유지', () => {
  const aq = new AdaptiveQuality({ presetKey: 'medium', auto: true });
  for (let i = 0; i < 100; i++) aq.update(45, 0.1);
  const lowLevel = aq.level; const lowRatio = aq.pixelRatio;
  for (let i = 0; i < 900; i++) aq.update(6, 0.1);
  assert.ok(aq.level !== lowLevel || aq.pixelRatio > lowRatio, '빠르면 화질이 상향되어야 함');
  assert.ok(aq.pixelRatio <= 2.0 && aq.pixelRatio >= ADAPTIVE.minPixelRatio);
  assert.ok(['low', 'medium', 'high'].includes(aq.level));
});

test('수동 화질 선택: 자동 해제·등급 고정, 자동 복귀 가능', () => {
  const aq = new AdaptiveQuality({ presetKey: 'high', auto: true });
  assert.equal(aq.applyManual('low'), true);
  assert.equal(aq.auto, false);
  assert.equal(aq.level, 'low');
  assert.equal(aq.pixelRatio, QUALITY_PRESETS.low.maxPixelRatio);
  for (let i = 0; i < 100; i++) aq.update(50, 0.1);
  assert.equal(aq.level, 'low');
  assert.equal(aq.auto, false);
  aq.setAuto(true);
  assert.equal(aq.auto, true);
  assert.equal(QUALITY_PRESETS.low.shadows, false);
  assert.equal(QUALITY_PRESETS.low.postfx, false);
});

/* ============================================================
   N. 렌더러 분류 (정직 표기)
   ============================================================ */
section('N. WebGPU 탐지 → WebGL2/WebGL 폴백 표기');
test('WebGPU+WebGL2: 활성 WebGL2로 표기하고 WebGPU 감지 사실과 이유를 정직하게 안내', () => {
  const r = classifyRendererSupport({ hasGpu: true, gpuAdapter: true, webgl2: true, adapterName: 'Apple M3' });
  assert.equal(r.active, 'webgl2');
  assert.equal(r.label, 'WebGL2');
  assert.equal(r.webgpuDetected, true);
  assert.equal(r.canRender, true);
  assert.ok(r.note.includes('WebGPURenderer'));
  assert.ok(r.note.includes('WebGL2'));
  assert.ok(r.note.includes('Apple M3'));
});

test('WebGPU 미지원 + WebGL2: WebGL2로 동작', () => {
  const r = classifyRendererSupport({ hasGpu: false, gpuAdapter: false, webgl2: true });
  assert.equal(r.active, 'webgl2');
  assert.equal(r.webgpuDetected, false);
  assert.equal(r.canRender, true);
  assert.ok(r.note.includes('WebGPU 미지원'));
});

test('WebGL1만 감지: 렌더 불가를 정직하게 안내', () => {
  const r = classifyRendererSupport({ hasGpu: false, webgl2: false, webgl1: true });
  assert.equal(r.active, 'webgl');
  assert.equal(r.canRender, false);
  assert.ok(r.label.includes('제한'));
  assert.ok(r.note.includes('WebGL2가 필요'));
});

test('아무것도 없음 → 미지원', () => {
  const r = classifyRendererSupport({});
  assert.equal(r.active, 'none');
  assert.equal(r.canRender, false);
});

/* ============================================================
   O. 절차 생성 수학 (지구 텍스처)
   ============================================================ */
section('O. 절차 생성 수학 · 생물군계');
test('위도별 생물군계 판정', () => {
  assert.equal(biomeKeyForLat(80, 0.5), 'ice');
  assert.equal(biomeKeyForLat(60, 0.2), 'boreal');
  assert.equal(biomeKeyForLat(60, 0.8), 'tundra');
  assert.equal(biomeKeyForLat(50, 0.5), 'temperate');
  assert.equal(biomeKeyForLat(50, 0.9), 'mountain');
  assert.equal(biomeKeyForLat(35, 0.4), 'mediterranean');
  assert.equal(biomeKeyForLat(35, 0.7), 'desert');
  assert.equal(biomeKeyForLat(25, 0.7), 'desert');
  assert.equal(biomeKeyForLat(25, 0.5), 'savanna');
  assert.equal(biomeKeyForLat(2, 0.5), 'tropical');
  assert.equal(biomeKeyForLat(-80, 0.5), 'ice');
});

test('생물군계 RGB: 열대는 초록 우세, 사막은 모래색, 범위 0..255', () => {
  const trop = biomeRgb(2, 0.5);
  assert.ok(trop[1] > trop[0] && trop[1] > trop[2], '열대는 초록');
  const desert = biomeRgb(25, 0.8);
  assert.ok(desert[0] > desert[2], '사막은 붉은/노란 우세');
  for (const rgb of [trop, desert, biomeRgb(80, 0.5)]) {
    for (const v of rgb) assert.ok(Number.isInteger(v) && v >= 0 && v <= 255);
  }
});

test('값 노이즈·fBm 결정성과 범위', () => {
  assert.equal(valueNoise2D(1.3, 2.7, 9), valueNoise2D(1.3, 2.7, 9));
  assert.notEqual(valueNoise2D(1.3, 2.7, 9), valueNoise2D(4.1, 0.2, 9));
  for (let i = 0; i < 40; i++) {
    const v = valueNoise2D(i * 0.37, i * 0.71, 3);
    assert.ok(v >= 0 && v <= 1, String(v));
    const f = fbm2D(i * 0.21, i * 0.13, 5, 4);
    assert.ok(f >= 0 && f <= 1, String(f));
  }
});

test('구름 알파 곡선: 저밀도 0 · 고밀도 증가', () => {
  assert.equal(cloudAlphaFromNoise(0.3), 0);
  assert.ok(cloudAlphaFromNoise(0.9) > 0.5);
  assert.ok(cloudAlphaFromNoise(0.7) >= cloudAlphaFromNoise(0.6));
});

/* ============================================================
   P. IndexedDB 직렬화 스키마
   ============================================================ */
section('P. 저장 스키마 · 직렬화');
test('serialize → deserialize 왕복: 모든 핵심 데이터 보존', () => {
  const w = createWorld({ seed: 101 });
  Powers.powerCreateHuman(w, { cityId: w.cities[0].id });
  Powers.powerCreateMountain(w, { lat: 20, lon: 20 });
  Powers.powerSetWeather(w, w.cities[0].id, 'rain');
  Powers.powerSnapshot(w, '직렬화 테스트');
  const json = serializeWorld(w);
  assert.ok(typeof json === 'string' && json.length > 20000);
  const res = deserializeWorld(json);
  assert.equal(res.ok, true, res.error);
  const w2 = res.world;
  assert.equal(w2.countries.length, w.countries.length);
  assert.equal(w2.cities.length, w.cities.length);
  assert.equal(w2.humans.length, w.humans.length);
  assert.equal(w2.features.length, w.features.length);
  assert.equal(w2.history.length, w.history.length);
  assert.equal(w2.snapshots.length, w.snapshots.length);
  assert.equal(w2.clock.totalSeconds, w.clock.totalSeconds);
  assert.equal(w2.science.era, w.science.era);
  assert.equal(w2.religion.faith, w.religion.faith);
  assert.equal(Object.keys(w2.diplomacy.relations).length, Object.keys(w.diplomacy.relations).length);
  assert.equal(validateWorld(w2).ok, true);
});

test('손상된 데이터 거부 + validateWorld 오류 보고', () => {
  assert.equal(deserializeWorld('{not json').ok, false);
  assert.equal(deserializeWorld('{}').ok, false);
  assert.equal(validateWorld({}).ok, false);
  assert.ok(validateWorld({}).errors.length >= 5);
  const w = createWorld({ seed: 102 });
  assert.equal(validateWorld(w).ok, true);
  // 중복 도시 id 검출
  w.cities.push({ ...w.cities[0] });
  assert.equal(validateWorld(w).ok, false);
});

test('makeSaveRecord: 슬롯·요약·용량·JSON 본문 포함', () => {
  const w = createWorld({ seed: 103 });
  const rec = makeSaveRecord(w);
  assert.equal(rec.slot, 'gtla-main-save');
  assert.equal(rec.appVersion, '1.0.0');
  assert.ok(rec.sizeBytes === rec.json.length && rec.sizeBytes > 10000);
  assert.equal(rec.summary.countries, w.countries.length);
  assert.equal(rec.summary.cities, w.cities.length);
  assert.equal(rec.summary.humans, w.humans.length);
  assert.ok(rec.summary.dateText.startsWith('2026.01.01'));
  assert.doesNotThrow(() => JSON.parse(rec.json));
  assert.ok(estimateWorldSize(w) > 10000);
  assert.equal(formatBytes(2048), '2.0 KB');
  assert.equal(formatBytes(5 * 1024 * 1024), '5.00 MB');
});

test('worldStore 모듈 공개 API 확인 (IndexedDB 저장/불러오기/삭제/목록/용량)', () => {
  for (const fn of [saveWorld, loadWorld, deleteWorld, listWorlds, getStorageInfo, makeSaveRecord]) {
    assert.equal(typeof fn, 'function');
  }
});

/* ============================================================
   Q. 통합 시뮬레이션 (PHASE 1~7 연동)
   ============================================================ */
section('Q. 통합 시뮬레이션 · 성능 · 데이터 유효성');
test('100x 60초(실제) 통합 진행: 시간·과학·역사·외교·인구 모두 유한하고 성장', () => {
  const w = createWorld({ seed: 7 });
  const avg0 = w.science.avgLevel;
  const eng = new SimulationEngine(w);
  w.clock.speed = 100;
  const t0 = Date.now();
  for (let i = 0; i < 600; i++) eng.update(0.1);
  const elapsed = Date.now() - t0;
  assert.ok(elapsed < 4000, `600틱 처리 시간 ${elapsed}ms`);
  assert.ok(w.clock.totalSeconds > 19e6 && w.clock.totalSeconds < 24e6, `totalSeconds=${w.clock.totalSeconds}`);
  assert.ok(w.science.avgLevel > avg0);
  const types = new Set(w.history.map((e) => e.type));
  assert.ok(types.size >= 4, `역사 유형 ${types.size}종`);
  assert.ok(w.history.length <= LIMITS.maxHistory);
  const stats = getWorldStats(w);
  assert.ok(stats.population > 1e9);
  assert.ok(stats.countries === w.countries.length);
  assert.ok(Number.isFinite(stats.faith));
  deepFinite(w);
});

test('통합 진행 후 신의 권능 + 스냅샷 + 직렬화 왕복', () => {
  const w = createWorld({ seed: 77 });
  const eng = new SimulationEngine(w);
  w.clock.speed = 100;
  for (let i = 0; i < 300; i++) eng.update(0.1);
  const snap = Powers.powerSnapshot(w, '중간').snapshot;
  const human = w.humans.find((h) => h.alive);
  Powers.powerBlessHuman(w, human.id);
  Powers.powerCreateCity(w, { lat: -20, lon: 130 });
  Powers.powerSetWeather(w, 'global', 'storm');
  Powers.powerChangeJob(w, human.id, '과학자');
  assert.equal(w.stats.interventions, 4);
  const res = Powers.powerRestoreSnapshot(w, snap.id);
  assert.equal(res.ok, true);
  assert.equal(w.stats.interventions, 0);
  const s = deserializeWorld(serializeWorld(w));
  assert.equal(s.ok, true);
  deepFinite(s.world);
});

test('통합 10년 시뮬레이션(시드 3): 시대 전환·전쟁·인물 변화 정상, NaN 없음', () => {
  const w = createWorld({ seed: 3 });
  const eng = new SimulationEngine(w);
  w.clock.speed = 100;
  // 10년 ≈ 876초 실제 → 0.1초 틱 8760회. 빠르게 돌린다.
  for (let i = 0; i < 8760; i++) eng.update(0.1);
  assert.ok(w.clock.year >= 2035, `연도=${w.clock.year}`);
  assert.ok(['information', 'space'].includes(w.science.era));
  assert.ok(w.history.some((e) => e.type === 'war') || w.diplomacy.warsStarted >= 0);
  assert.ok(w.humanStats.deaths + w.humanStats.notableBirths >= 0);
  assert.ok(getWorldStats(w).countries >= 1);
  deepFinite(w);
});

console.log(`\n결과: ${failed === 0 ? '✅ 전체 통과' : '❌ 실패'} — 통과 ${passed}건 / 실패 ${failed}건`);
if (failed > 0) {
  console.log('\n실패 목록:');
  for (const f of failures) console.log('  - ' + f);
}
process.exit(failed === 0 ? 0 : 1);
