/*
 * v2 호환 헬퍼 — humans / civilization / religion / science / diplomacy
 * powers100.js · lifeEvents240.js 가 import 하는 함수들을 v3 시뮬레이션 위에서 구현합니다.
 */
import { ERA_NAMES } from '../config/constants.js';
import { clamp, round, rand, randInt, randPick, randChance, secondsToParts, GOVERNMENTS, GOVERNMENT_KEYS, TALENTS, BELIEFS, MEMORY_TEMPLATES, logEvent } from './v2core.js';
import { ensureRealm, reconcileRealm, tileOfLatLon, latOf, lonOf, ensureCityRecord } from './realm.js';
import { createHuman, assignBestJob, findCreature, killCreature, addLifeEvent } from '../sim/creatures.js';
import { createKingdom, kingdomById, ensureKing, makePeace as v3MakePeace, makeAlliance as v3MakeAlliance, getRelation as v3GetRelation, isAtWar, getKingdomPopulation } from '../sim/kingdoms.js';
import { inBounds, tileAt, setTile, findWalkableNear, paintTerrain } from '../sim/terrain.js';
import { WAR_THRESHOLD, ALLIANCE_THRESHOLD } from '../config/constants.js';

/* ─────────────────────────────
   humans
   ───────────────────────────── */
export function findHuman(world, id) {
  return (world.humans || []).find((h) => h.id === id || String(h.id) === String(id)) || null;
}
export function findCity(world, id) {
  return (world.cities || []).find((c) => c.id === id || String(c.id) === String(id)) || null;
}
export function findCountry(world, id) {
  return (world.countries || []).find((c) => c.id === id || String(c.id) === String(id)) || null;
}
export function socialStatusFor(job, wealth, isLeader) {
  if (isLeader) return '지도자';
  if (job === '성직자') return '성직자';
  if (job === '정치인') return '귀족';
  if ((wealth || 0) >= 400000) return '귀족';
  if ((wealth || 0) >= 40000) return '중산층';
  return '평민';
}
export function addMemory(human, year, text) {
  if (!human) return;
  if (!human.memories) human.memories = [];
  human.memories.push({ year, text });
  if (human.memories.length > 24) human.memories.shift();
  // v3 타임라인에도 바로 반영
  if (human.events && human.kind === 'human') {
    human.events.push({ year, text });
    if (human.events.length > 16) human.events.shift();
  }
  human._lastMemory = `${year}|${text}`;
}
export function linkRelationship(world, a, b, type = 'friend', opinion = 40) {
  if (!a || !b || a.id === b.id) return;
  a.relationships = a.relationships || {};
  b.relationships = b.relationships || {};
  a.relationships[b.id] = { type, opinion: clamp(opinion, -100, 100) };
  b.relationships[a.id] = { type, opinion: clamp(opinion, -100, 100) };
  if (type === 'friend') {
    if (!a.friends.includes(b.id)) a.friends.push(b.id);
    if (!b.friends.includes(a.id)) b.friends.push(a.id);
    if (a.kind === 'human') a.friendId = b.id;
    if (b.kind === 'human') b.friendId = a.id;
  } else if (type === 'rival') {
    if (!a.rivals.includes(b.id)) a.rivals.push(b.id);
    if (!b.rivals.includes(a.id)) b.rivals.push(a.id);
    if (a.kind === 'human') a.rivalId = b.id;
    if (b.kind === 'human') b.rivalId = a.id;
  }
}

export function createNotableHuman(world, opts = {}) {
  ensureRealm(world);
  const list = world.humans || (world.humans = []);
  if (list.length >= 480) return null;
  const city = findCity(world, opts.cityId)
    || (opts.countryId && (world.cities || []).find((c) => c.countryId === opts.countryId))
    || (world.cities && world.cities[0]);
  if (!city) return null;
  const country = city.countryId ? findCountry(world, city.countryId) : null;
  const kingdom = country || null;
  const pos = findWalkableNear(world, city.kx ?? (kingdom ? kingdom.capitalX : world.width / 2), city.ky ?? (kingdom ? kingdom.capitalY : world.height / 2), 10);
  const age = clamp(Math.floor(opts.age !== undefined ? opts.age : randInt(world, 18, 45)), 0, 120);
  const gender = opts.gender || (randChance(world, 0.5) ? 'm' : 'f');
  const v3Gender = gender === 'male' ? 'm' : gender === 'female' ? 'f' : (gender === 'm' || gender === 'f' ? gender : 'm');
  const c = createHuman(world, pos.x, pos.y, {
    name: opts.name, gender: v3Gender, age, kingdomId: kingdom ? kingdom.id : 0,
    role: opts.isLeader ? 'king' : undefined,
    species: kingdom ? (kingdom.species || 'human') : 'human', scatter: 1.2
  });
  // v2 필드 채우기
  const total = world.clock ? world.clock.totalSeconds : 0;
  const v2job = age < 7 ? '어린이' : age < 18 ? '학생' : age >= 72 ? '은퇴자' : (opts.job || randPick(world, ['농부', '상인', '장인', '학자', '의사', '교사', '군인', '예술가', '기술자', '노동자']));
  c.jobSaved = c.job;
  c.job = v2job;
  c.intelligence = clamp(Math.round(opts.intelligence ?? (30 + rand(world) * 62)), 1, 100);
  c.attrs.intelligence = clamp(Math.round(c.intelligence / 10), 1, 10);
  c.talents = opts.talents ? opts.talents.slice() : [randPick(world, TALENTS)];
  c.wealth = Math.max(0, Math.round(opts.wealth !== undefined ? opts.wealth : randInt(world, 200, 4000)));
  c.health = clamp(Math.round(opts.health ?? (age > 65 ? 50 + rand(world) * 35 : 70 + rand(world) * 30)), 1, 100);
  c.mood = clamp(Math.round(50 + rand(world) * 25), 0, 100);
  c.fame = opts.isLeader ? 75 : 0;
  c.belief = opts.belief || randPick(world, BELIEFS);
  c.isLeader = !!opts.isLeader;
  c.socialStatus = socialStatusFor(v2job, c.wealth, c.isLeader);
  c.family = { spouseId: null, spouseName: null, children: [], childrenNames: [], parents: opts.parents || [] };
  c.friends = []; c.rivals = []; c.relationships = {};
  c.personality = {};
  for (const t of ['개방성', '성실성', '외향성', '친화성', '신경성', '야망', '자비심', '호기심']) c.personality[t] = randInt(world, 20, 90);
  c.memories = [{ year: secondsToParts(total).year, text: `${city.name}에서 태어났다` }];
  c.lifeEvents = [];
  if (opts.memory) c.memories.push({ year: world.year || 1, text: opts.memory });
  c.notable = true; c.alive = true;
  c.cityId = city.id; c.countryId = city.countryId || 0;
  c.birthTotalSeconds = total - age * 365 * 86400;
  c.lifeGoal = '역사에 이름을 남기기';
  c.origin = 'sim'; c.createdBy = opts.createdBy || 'god';
  c.baseLifespan = c.lifespan;

  if (opts.isLeader && kingdom) {
    const old = kingdom.kingId ? findCreature(world, kingdom.kingId) : null;
    if (old && old !== c) { old.role = 'citizen'; old.job = 'citizen'; }
    c.role = 'king'; c.job = 'king'; c.jobSaved = 'king';
    kingdom.kingId = c.id;
  } else if (kingdom) {
    assignBestJob(world, c, kingdom);
  }
  list.push(c);
  if (!opts.silent) {
    logEvent(world, {
      type: 'human', title: `${c.name} 탄생`,
      text: `${city.name}에서 ${age === 0 ? '새 생명' : '인물'} ${c.name}이(가) 역사에 등장했다.`,
      importance: 2, humanId: c.id, place: city.name
    });
  }
  return c;
}

/* ─────────────────────────────
   civilization
   ───────────────────────────── */
export function capitalOf(world, country) {
  if (!country) return null;
  return (world.cities || []).find((c) => c.countryId === country.id && c.isCapital)
    || (world.cities || []).find((c) => c.countryId === country.id) || null;
}
export function updateEconomyDerived(country) {
  if (!country || !country.economy) return;
  const e = country.economy;
  e.gdpPerCapita = Math.round((Math.max(0, e.gdp || 0) * 1e9) / Math.max(1, (country.population || 1)));
}

export function createCountryAt(world, opts = {}) {
  ensureRealm(world);
  const t = tileOfLatLon(world, opts.lat, opts.lon);
  const pos = findWalkableNear(world, t.x, t.y, 14);
  const k = createKingdom(world, pos.x, pos.y, { name: opts.name, populateCount: 4, species: opts.species || 'human' });
  initCountryExtras(world, k);
  if (opts.government && GOVERNMENTS[opts.government]) k.government = opts.government;
  const cap = ensureCityRecord(world, k, true);
  world.cities = world.v2state.cities;
  if (cap && opts.cityName) cap.name = opts.cityName;
  if (opts.population) k.population = opts.population;
  return { ok: true, country: k, city: cap || null };
}

export function initCountryExtras(world, k) {
  const pop = getKingdomPopulation(world, k);
  k.population = pop || k.population || 4;
  k.economy = k.economy || { gdp: round(Math.max(10, pop * 1.6 + 20), 2), treasury: round((k.gold || 10) * 0.6, 2), gdpPerCapita: 12000, tradeVolume: round(Math.max(5, pop * 0.8), 2), industry: 50, taxRate: 0.2, unemployment: 0.05, inflation: 0.02, gini: 0.33, currency: 'G' };
  k.devotion = round(clamp(k.faith ?? 50, 2, 99), 1);
  k.stability = 60;
  k.military = 10 + pop * 2;
  k.religionName = k.religionName || '무교';
  k.language = k.language || '한국어';
  k.culture = k.culture || '';
  k.territoryRadiusKm = 800;
  k.warDamage = 0;
  k.center = { lat: latOf(world, k.capitalY), lon: lonOf(world, k.capitalX) };
  k.flag = '🏳️';
  k.leaderId = k.kingId || null;
  k.govSaved = k.government;
  k.government = k.government;
  return k;
}

export function createCityAt(world, opts = {}) {
  ensureRealm(world);
  const st = world.v2state;
  const t = tileOfLatLon(world, opts.lat, opts.lon);
  const pos = findWalkableNear(world, t.x, t.y, 12);
  if (opts.countryId) {
    const k = findCountry(world, opts.countryId);
    if (k) {
      const id = st.nextCityId++;
      const city = {
        id, kingdomId: k.id, countryId: k.id, name: opts.name || `${k.name} 신도시`, isCapital: false,
        lat: opts.lat, lon: opts.lon, kx: pos.x, ky: pos.y,
        population: opts.population || Math.max(2, Math.round((k.population || 4) / 3)),
        biome: 'temperate', weather: 'clear', crime: 0, buildingCount: 2, foundedTotalSeconds: world.clock.totalSeconds, antiGravity: false
      };
      st.cities.push(city);
      world.cities = st.cities;
      // 도시 인구만큼 주민 생성
      const n = clamp(Math.round(city.population), 1, 6);
      for (let i = 0; i < n; i++) {
        const c = createHuman(world, pos.x + randInt(world, -2, 2), pos.y + randInt(world, -2, 2), { kingdomId: k.id, age: randInt(world, 18, 40), species: k.species || 'human' });
        assignBestJob(world, c, k);
      }
      logEvent(world, { type: 'city', title: `도시 창조 — ${city.name}`, text: `${k.name}에 새 도시 ${city.name}이(가) 세워졌다.`, importance: 3 });
      return { ok: true, city, country: k, message: `🏙 ${city.name} 도시가 ${k.name}에 세워졌습니다.` };
    }
  }
  // 독립 도시 → 새 국가
  const r = createCountryAt(world, { lat: opts.lat, lon: opts.lon, name: opts.name ? `${opts.name} 왕국` : undefined, cityName: opts.name, population: opts.population });
  if (r.city) r.city.population = opts.population || 4;
  return { ok: true, city: r.city, country: r.country, message: `🏙 새 도시 '${opts.name || r.city?.name}'이(가) 세워졌습니다.` };
}

export function ensureLeader(world, country, { silent = false } = {}) {
  if (!country) return null;
  const cur = country.kingId ? findCreature(world, country.kingId) : null;
  if (cur && cur.role === 'king' && !cur.dead) { country.leaderId = cur.id; return cur; }
  const k = ensureKing(world, country);
  if (k) country.leaderId = k.id;
  if (!silent && k) logEvent(world, { type: 'human', title: `${k.name} 즉위`, text: `${k.name}이(가) ${country.name}의 지도자가 되었다.`, importance: 3 });
  return k;
}

/* ─────────────────────────────
   religion
   ───────────────────────────── */
export function shiftDevotion(world, countryId, delta, { global = false } = {}) {
  if (global) {
    for (const c of world.countries || []) c.devotion = round(clamp((c.devotion || 40) + delta, 2, 99), 1);
  } else {
    const k = findCountry(world, countryId);
    if (k) k.devotion = round(clamp((k.devotion || 40) + delta, 2, 99), 1);
  }
}
export function recomputeFaith(world) {
  if (!world.religion) return;
  const ks = world.countries || [];
  if (!ks.length) { world.religion.faith = 0; return; }
  world.religion.faith = round(ks.reduce((s, c) => s + (c.devotion || 0), 0) / ks.length, 1);
}
export function createOrgForCountry(world, country, { silent = true } = {}) {
  if (!world.religion || !country) return null;
  const org = { id: 'org_' + (world.religion.orgs.length + 1), countryId: country.id, name: `${country.religionName || '민간'} 교단`, doctrine: '신의 뜻을 따르라', followers: Math.max(1, country.population || 0), influence: 30, reformCount: 0, leaderId: country.leaderId || country.kingId || null };
  world.religion.orgs.push(org);
  if (!silent) logEvent(world, { type: 'religion', title: `교단 창설 — ${country.name}`, text: `${country.name}에 ${org.name}이(가) 세워졌다.`, importance: 2 });
  return org;
}

/* ─────────────────────────────
   science
   ───────────────────────────── */
export function computeAverageLevel(science) {
  if (!science || !science.fields) return 0;
  const ids = Object.keys(science.fields);
  if (!ids.length) return 0;
  return round(ids.reduce((s, id) => s + (Number(science.fields[id].level) || 0), 0) / ids.length, 2);
}
export function eraForAverage(avg) {
  if (avg >= 85) return 'space';
  if (avg >= 70) return 'information';
  if (avg >= 50) return 'contemporary';
  if (avg >= 30) return 'modern';
  if (avg >= 15) return 'medieval';
  return 'ancient';
}
const ERA_KO = { ancient: '고대', medieval: '중세', modern: '근대', contemporary: '현대', information: '정보시대', space: '우주시대' };
export function eraLabel(eraKey) {
  return ERA_KO[eraKey] || eraKey || '고대';
}

/* ─────────────────────────────
   diplomacy
   ───────────────────────────── */
export function relationKey(a, b) { return a < b ? `${a}:${b}` : `${b}:${a}`; }
export function getRelation(world, aId, bId) {
  if (!aId || !bId || aId === bId) return null;
  const a = findCountry(world, aId), b = findCountry(world, bId);
  if (!a || !b) return null;
  const rel = v3GetRelation(a, b);
  const status = rel <= WAR_THRESHOLD ? 'war' : rel >= ALLIANCE_THRESHOLD ? 'alliance' : rel < -15 ? 'hostile' : 'peace';
  return { a: Math.min(aId, bId), b: Math.max(aId, bId), status, opinion: rel };
}
export function activeWars(world) {
  return Object.values((world.diplomacy && world.diplomacy.relations) || {}).filter((r) => r.status === 'war');
}
export function makePeace(world, aId, bId, opts = {}) {
  ensureRealm(world);
  const r = v3MakePeace(world, aId, bId, opts);
  if (r.ok && world.diplomacy && world.diplomacy.relations) {
    const key = relationKey(aId, bId);
    if (world.diplomacy.relations[key]) { world.diplomacy.relations[key].status = 'peace'; world.diplomacy.relations[key].opinion = 10; }
  }
  return r;
}
export function recomputeTradeBonuses(world) { /* v3 무역 보너스는 실시간 계산 — 별도 캐시 없음 */ void world; }
export function refreshAtWar(world) {
  if (!world.diplomacy || !world.diplomacy.relations) return;
  for (const rel of Object.values(world.diplomacy.relations)) {
    const a = findCountry(world, rel.a), b = findCountry(world, rel.b);
    if (a && b) { const v = v3GetRelation(a, b); rel.opinion = v; rel.status = v <= WAR_THRESHOLD ? 'war' : v >= ALLIANCE_THRESHOLD ? 'alliance' : v < -15 ? 'hostile' : 'peace'; }
  }
}
export function ensureRelationsForCountry(world, countryId) {
  if (!world.diplomacy) world.diplomacy = { relations: {} };
  const k = findCountry(world, countryId);
  if (!k) return;
  for (const o of world.countries || []) {
    if (o.id === countryId) continue;
    const key = relationKey(countryId, o.id);
    if (!world.diplomacy.relations[key]) {
      const v = v3GetRelation(k, o);
      world.diplomacy.relations[key] = { a: Math.min(countryId, o.id), b: Math.max(countryId, o.id), status: v <= WAR_THRESHOLD ? 'war' : v >= ALLIANCE_THRESHOLD ? 'alliance' : 'peace', opinion: v };
    }
  }
}

void ERA_NAMES; void GOVERNMENT_KEYS; void tileAt; void setTile; void paintTerrain; void inBounds; void v3MakeAlliance; void addLifeEvent; void isAtWar; void killCreature;
