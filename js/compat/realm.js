/*
 * v2 월드 뷰(Realm) ↔ v3 월드 브리지
 *  - ensureRealm(world): v2 코드(powers100 / lifeEvents240)가 기대하는
 *    world.humans / cities / countries / religion / science / diplomacy / clock / earth / meta 를
 *    실제 v3 상태(creatures · kingdoms) 위에 얹어 준다.
 *  - reconcileRealm(world): v2 코드가 바꾼 값을 실제 시뮬레이션 상태(주민 수·왕국·과학·정치)로 되돌려 반영한다.
 */
import { TILE, SPECIES, MAX_CREATURES, WAR_THRESHOLD, ALLIANCE_THRESHOLD, ERA_NAMES, JOB_LABELS } from '../config/constants.js';
import { clamp, round, randInt, rand, GOVERNMENTS, GOVERNMENT_KEYS, SCIENCE_FIELDS, JOBS, TALENTS, BELIEFS, governmentKeyOf, governmentLabelOf, DAY } from './v2core.js';
import { tileAt, inBounds, setTile, findWalkableNear } from '../sim/terrain.js';
import { createHuman, assignBestJob, findCreature, killCreature } from '../sim/creatures.js';
import { kingdomById, createKingdom, ensureKing } from '../sim/kingdoms.js';
import { getSnapshots } from '../sim/divine.js';

/* ── 좌표 변환: v2 lat/lon ↔ v3 타일 ── */
export function latOf(world, ty) { return (world.height / 2 - ty) / world.height * 120; }
export function lonOf(world, tx) { return (tx - world.width / 2) / world.width * 300; }
export function tileOfLatLon(world, lat, lon) {
  const x = clamp(Math.round(world.width / 2 + (Number(lon) || 0) / 300 * world.width), 2, world.width - 3);
  const y = clamp(Math.round(world.height / 2 - (Number(lat) || 0) / 120 * world.height), 2, world.height - 3);
  return { x, y };
}

/* v3 직업 키 ↔ v2 한국어 직업 */
const JOB_TO_V2 = {
  child: '어린이', citizen: '노동자', farmer: '농부', woodcutter: '노동자', builder: '건축가', merchant: '상인',
  soldier: '군인', guard: '군인', king: '정치인', hero: '군인', priest: '성직자', scholar: '학자', murderer: '노동자'
};
const V2_TO_JOB = {
  농부: 'farmer', 상인: 'merchant', 장인: 'builder', 학자: 'scholar', 의사: 'scholar', 교사: 'scholar', 군인: 'soldier',
  정치인: 'citizen', 성직자: 'priest', 예술가: 'citizen', 기술자: 'builder', 노동자: 'citizen', 어부: 'farmer',
  탐험가: 'merchant', 요리사: 'citizen', 음악가: 'citizen', 작가: 'scholar', 과학자: 'scholar', 건축가: 'builder',
  치료사: 'scholar', 학생: 'child', 어린이: 'child', 은퇴자: 'citizen', 실업자: 'citizen'
};

function kingdomHumans(world, k) {
  return world.creatures.filter((c) => c.kind === 'human' && c.kingdomId === k.id && !c.dead);
}

export function ensureCityRecord(world, k, isCapital = true) {
  const st = world.v2state;
  let city = st.cities.find((c) => c.kingdomId === k.id && c.isCapital === isCapital);
  if (city) return city;
  const id = isCapital ? k.id : (st.nextCityId++);
  let tx = k.capitalX, ty = k.capitalY;
  if (!isCapital) {
    for (let i = 0; i < 40; i++) {
      const a = rand(world) * Math.PI * 2, r = 5 + rand(world) * 5;
      const nx = Math.round(k.capitalX + Math.cos(a) * r), ny = Math.round(k.capitalY + Math.sin(a) * r);
      if (inBounds(world, nx, ny) && world.owner[ny * world.width + nx] === k.id) { tx = nx; ty = ny; break; }
    }
  }
  city = {
    id, kingdomId: k.id, countryId: k.id, name: isCapital ? `${k.name} 수도` : `${k.name} 마을`,
    isCapital, lat: latOf(world, ty), lon: lonOf(world, tx), kx: tx, ky: ty,
    population: Math.max(1, kingdomHumans(world, k).length), biome: 'temperate', weather: 'clear',
    crime: 0, buildingCount: 1, foundedTotalSeconds: Math.floor((world.timeDays || 0) * DAY),
    antiGravity: false
  };
  st.cities.push(city);
  return city;
}

function ensureMeta(world) {
  const st = world.v2state;
  if (!st.meta) st.meta = { nextHumanId: 1, fallenCountries: [], customJobs: [], workHours: 6, lifespanMul: 1 };
  if (!st.meta.fallenCountries) st.meta.fallenCountries = [];
  return st.meta;
}

function ensureReligion(world) {
  const st = world.v2state;
  if (!st.religion) st.religion = { orgs: [], faith: 50, proven: false, debate: false };
  return st.religion;
}

function ensureScience(world) {
  const st = world.v2state;
  if (!st.science || !st.science.fields) {
    const fields = {};
    for (const f of SCIENCE_FIELDS) fields[f.id] = { id: f.id, label: f.label, icon: f.icon, level: 8 + (world.year || 1) * 0.5 };
    st.science = { fields, avgLevel: 0, era: 'ancient', energy: null, _appliedAvg: -1 };
  }
  // 연도가 흐르면 과학도 조금씩 성장 (다른 경로로 바뀐 경우 반영)
  return st.science;
}

function ensureEarth(world) {
  const st = world.v2state;
  if (!st.earth) st.earth = { noNight: false, sunLon: 0, gravity: 9.81, rotationSpeed: 1, season: 'auto' };
  return st.earth;
}

/* ─────────────────────────────────────────────
   ensureRealm — v2 뷰 생성
   ───────────────────────────────────────────── */
export function ensureRealm(world) {
  if (!world.v2state) {
    world.v2state = {
      meta: { nextHumanId: 1, fallenCountries: [], customJobs: [], workHours: 6, lifespanMul: 1 },
      cities: [], religion: { orgs: [], faith: 50, proven: false, debate: false },
      science: null, earth: null, settings: { showNametags: true }, features: [],
      nextCityId: 900000, lastKingdomIds: null
    };
  }
  const st = world.v2state;
  const meta = ensureMeta(world);
  const rel = ensureReligion(world);
  const sci = ensureScience(world);
  const earth = ensureEarth(world);
  if (!st.settings) st.settings = { showNametags: true };
  if (!st.features) st.features = [];

  // 시계
  const totalSeconds = Math.floor((world.timeDays || 0) * DAY);
  world.clock = world.clock || { totalSeconds, speed: world.speed || 1, paused: false };
  world.clock.totalSeconds = totalSeconds;

  // 국가 = 왕국 (같은 객체 참조)
  world.countries = world.kingdoms;
  world.meta = meta;
  world.religion = rel;
  world.science = sci;
  world.earth = earth;
  world.settings = st.settings;
  world.features = st.features;
  world.snapshots = getSnapshots(world);

  for (const k of world.kingdoms) {
    const pop = kingdomHumans(world, k).length;
    k.population = pop;
    if (!k.economy) {
      k.economy = { gdp: round(Math.max(10, pop * 1.6 + 20), 2), treasury: round((k.gold || 10) * 0.6, 2), gdpPerCapita: 12000, tradeVolume: round(Math.max(5, pop * 0.8), 2), industry: 50, taxRate: 0.2, unemployment: 0.05, inflation: 0.02, gini: 0.33, currency: 'G' };
    }
    if (k.economy.tradeVolume === undefined) k.economy.tradeVolume = round(Math.max(5, pop * 0.8), 2);
    k.devotion = round(clamp(k.faith ?? 50, 2, 99), 1);
    if (k.stability === undefined) k.stability = 60;
    if (k.military === undefined) k.military = 10 + pop * 2;
    k.leaderId = k.kingId || null;
    if (!k.religionName) k.religionName = '무교';
    if (!k.language) k.language = '한국어';
    if (k.culture === undefined) k.culture = '';
    if (k.territoryRadiusKm === undefined) k.territoryRadiusKm = 800;
    if (k.warDamage === undefined) k.warDamage = 0;
    if (k.civilWar === undefined) k.civilWar = null;
    if (!k.flag) k.flag = '🏳️';
    k.center = { lat: latOf(world, k.capitalY), lon: lonOf(world, k.capitalX) };
    k.stats = k.stats || { founded: Math.floor((k.foundedYear || 1) * 365 * DAY) };
    // 정부 체제: v2 키로 변환
    k.govSaved = governmentLabelOf(governmentKeyOf(k.government));
    k.government = governmentKeyOf(k.government);
    // 도시: 수도 + 마을(인구 6 이상이면)
    ensureCityRecord(world, k, true);
    if (pop >= 6 || (k.territoryCount || 0) >= 24) ensureCityRecord(world, k, false);
  }
  world.cities = st.cities;
  for (const c of st.cities) {
    if (!c.countryId || !world.kingdoms.some((k) => k.id === c.countryId)) c.countryId = c.kingdomId;
  }

  // 주요 인물 = 살아 있는 인간 생물 + 무덤 속 사망자(alive:false)
  const humans = [];
  for (const c of world.creatures) {
    if (c.kind !== 'human' || c.dead) continue;
    c.alive = true;
    c.notable = true;
    c.cityId = c.kingdomId || 0;
    c.countryId = c.kingdomId || 0;
    if (c.jobSaved === undefined) c.jobSaved = c.job;
    c.job = JOB_TO_V2[c.job] || c.job;
    if (c.intelligence === undefined) c.intelligence = clamp(Math.round((c.attrs ? c.attrs.intelligence : 5) * 10), 1, 100);
    if (!c.memories) c.memories = [];
    if (!c.lifeEvents) c.lifeEvents = [];
    if (!c.talents) c.talents = [TALENTS[Math.floor(rand(world) * TALENTS.length)]];
    if (!c.personality) {
      c.personality = {};
      for (const t of ['개방성', '성실성', '외향성', '친화성', '신경성', '야망', '자비심', '호기심']) c.personality[t] = randInt(world, 20, 90);
    }
    if (c.fame === undefined) c.fame = c.role === 'king' ? 60 : 0;
    if (c.health === undefined) c.health = clamp(Math.round((c.hp / Math.max(1, c.maxHp)) * 100), 1, 100);
    c.isLeader = c.role === 'king';
    if (!c.family) c.family = { spouseId: c.spouseId || null, spouseName: '', children: (c.childIds || []).slice(), childrenNames: [], parents: [] };
    c.family.spouseId = c.spouseId || null;
    if (!c.friends) c.friends = [];
    if (!c.rivals) c.rivals = [];
    if (!c.relationships) c.relationships = {};
    if (!c.belief) c.belief = BELIEFS[Math.floor(rand(world) * BELIEFS.length)];
    if (!c.socialStatus) c.socialStatus = c.role === 'king' ? '지도자' : '평민';
    if (c.birthTotalSeconds === undefined) c.birthTotalSeconds = totalSeconds - (c.age || 20) * 365 * DAY;
    if (c.lifeGoal === undefined) c.lifeGoal = '역사에 이름을 남기기';
    c.origin = 'sim';
    if (c.baseLifespan === undefined) c.baseLifespan = c.lifespan || 70;
    humans.push(c);
  }
  // 무덤 (부활 권능용)
  world.graveyard = world.graveyard || [];
  for (const g of world.graveyard) {
    if (!g._v2) {
      g._v2 = true;
      g.id = g.id || ('d' + (meta.nextHumanId++));
      g.alive = false; g.notable = true; g.cityId = g.kingdomId || 0; g.countryId = g.kingdomId || 0;
      g.job = JOB_TO_V2[g.job] || g.job || '노동자';
      g.memories = [{ year: g.year || 1, text: '세상을 떠났다' }];
      g.lifeEvents = [];
      g.talents = []; g.friends = []; g.rivals = []; g.relationships = {};
      g.personality = {}; g.family = { spouseId: null, spouseName: null, children: [], childrenNames: [], parents: [] };
      g.mood = 50; g.health = 0; g.isLeader = false; g.belief = '운명을 믿는다'; g.fame = 0; g.intelligence = 50;
      g.socialStatus = '평민';
    }
    humans.push(g);
  }
  world.humans = humans;

  // 외교 관계 뷰
  const dip = { relations: {} };
  for (const a of world.kingdoms) {
    for (const b of world.kingdoms) {
      if (a.id >= b.id) continue;
      const rel = (a.relations && a.relations[b.id]) ?? 0;
      const status = rel <= WAR_THRESHOLD ? 'war' : rel >= ALLIANCE_THRESHOLD ? 'alliance' : rel < -15 ? 'hostile' : 'peace';
      dip.relations[`${a.id}:${b.id}`] = { a: a.id, b: b.id, status, opinion: rel };
    }
  }
  world.diplomacy = dip;

  // 현재 왕국 스냅샷 기록 (다음 reconcile 에서 멸망 왕국을 fallenCountries 로 남기기 위해)
  st.lastKingdomIds = world.kingdoms.map(kingdomSnapshotOf(world));
  world.stationery = st;
  return world;
}

function kingdomSnapshotOf(world) {
  return (k) => ({
    id: k.id,
    snapshot: { id: k.id, name: k.name, flag: k.flag || '🏳️', population: Math.max(1000, (k.population || 10) * 1500), center: k.center || { lat: latOf(world, k.capitalY), lon: lonOf(world, k.capitalX) }, capitalName: `${k.name} 수도`, language: k.language, culture: k.culture, religionName: k.religionName, government: k.government, economy: { ...(k.economy || { gdp: 50, treasury: 10 }) }, stability: k.stability || 50, devotion: k.devotion || 40, territoryRadiusKm: 800, colorIndex: k.colorIndex, species: k.species || 'human', origin: 'sim' }
  });
}

/* ─────────────────────────────────────────────
   reconcileRealm — v2 코드가 바꾼 값 → v3 실제 상태 반영
   ───────────────────────────────────────────── */
export function reconcileRealm(world) {
  const st = world.v2state;
  if (!st) return;
  const meta = st.meta;
  const sci = st.science;
  const earth = st.earth;
  const clock = world.clock || {};

  /* 1) 국가 목록 병합 (단일 국가 통합 등으로 world.countries 가 줄어든 경우) */
  if (Array.isArray(world.countries) && world.countries !== world.kingdoms) {
    const keep = new Set(world.countries.map((c) => c.id));
    const main = world.countries[0] || world.kingdoms.find((k) => keep.has(k.id));
    for (const k of world.kingdoms.slice()) {
      if (!keep.has(k.id)) {
        // 흡수: 영토·주민·건물을 main 으로
        for (let i = 0; i < world.owner.length; i++) {
          if (world.owner[i] === k.id) { world.owner[i] = main ? main.id : 0; if (world.dirtyTerritory) world.dirtyTerritory.add(i); }
        }
        for (const c of world.creatures) {
          if (c.kind === 'human' && c.kingdomId === k.id) { c.kingdomId = main ? main.id : 0; c.cityId = c.kingdomId; c.countryId = c.kingdomId; }
        }
        for (const b of world.buildings) if (b.kingdomId === k.id) b.kingdomId = main ? main.id : b.kingdomId;
        for (const city of st.cities) if (city.countryId === k.id) { city.countryId = main ? main.id : city.countryId; city.kingdomId = main ? main.id : city.kingdomId; }
        const idx = world.kingdoms.indexOf(k);
        if (idx >= 0) world.kingdoms.splice(idx, 1);
        if (world._kingdomById) world._kingdomById.delete(k.id);
      }
    }
    if (main) {
      if (typeof world.countries[0].name === 'string' && world.countries[0].name !== main.name) main.name = world.countries[0].name;
      if (world.countries[0].economy && main.economy) Object.assign(main.economy, world.countries[0].economy);
    }
    world.countries = world.kingdoms;
  }

  /* 1.5) v2 코드가 countries 에 직접 밀어넣은 새 국가(멸망 국가 부활 등) → 실제 v3 왕국으로 승격 */
  const stale = [];
  for (let i = world.kingdoms.length - 1; i >= 0; i--) {
    const c = world.kingdoms[i];
    if (c && c.relations && c.buildingIds) continue; // 이미 v3 왕국
    stale.push(c);
    world.kingdoms.splice(i, 1);
  }
  stale.reverse();
  for (let i = 0; i < stale.length; i++) {
    const c = stale[i];
    const pos = tileOfLatLon(world, c.center ? c.center.lat : 0, c.center ? c.center.lon : 0);
    const k = createKingdom(world, pos.x, pos.y, { name: c.name, populateCount: 6, colorIndex: c.colorIndex, species: c.species || 'human' });
    if (k) {
      if (c.economy) k.economy = { ...c.economy };
      if (typeof c.devotion === 'number') k.devotion = c.devotion;
      if (typeof c.stability === 'number') k.stability = c.stability;
      if (c.religionName) k.religionName = c.religionName;
      if (c.language) k.language = c.language;
      if (c.culture) k.culture = c.culture;
      if (c.government) k.government = c.government;
      if (c.population) k.population = c.population;
      k.population = Math.max(6, Math.min(999999, Number(c.population) || 6));
      if (world._kingdomById) world._kingdomById.set(k.id, k);
      addHistorySafe(world, c.name, pos.x, pos.y);
    }
  }
  world.countries = world.kingdoms;

  /* 2) 멸망 왕국 → fallenCountries 기록 */
  const curIds = new Set(world.kingdoms.map((k) => k.id));
  if (st.lastKingdomIds) {
    for (const old of st.lastKingdomIds) {
      if (!curIds.has(old.id) && old.snapshot) {
        meta.fallenCountries.push(old.snapshot);
        if (meta.fallenCountries.length > 6) meta.fallenCountries.shift();
      }
    }
  }
  st.lastKingdomIds = world.kingdoms.map(kingdomSnapshotOf(world));

  /* 3) 왕국 반영 */
  for (const k of world.kingdoms) {
    k.faith = clamp(Number(k.devotion) || 50, 0, 100);
    // 정부 체제 라벨 복원
    const label = governmentLabelOf(k.government);
    k.government = label;
    // 인구 변화 반영
    const actual = kingdomHumans(world, k).length;
    let target = Math.round(Number(k.population) || actual);
    if (!Number.isFinite(target)) target = actual;
    target = clamp(target, 0, 80);
    let delta = target - actual;
    if (delta > 0) {
      const n = Math.min(delta, 24, Math.max(0, MAX_CREATURES - world.creatures.length));
      for (let i = 0; i < n; i++) {
        const c = createHuman(world, k.capitalX + randInt(world, -3, 3), k.capitalY + randInt(world, -3, 3), {
          kingdomId: k.id, age: randInt(world, 18, 42), species: k.species || 'human', scatter: 1.4
        });
        addLifeEventSafe(world, c, `🏡 ${k.name}에 새 주민이 늘었다`);
        assignBestJob(world, c, k);
      }
      k.food = Math.max(0, (k.food || 0) - n * 1.5);
    } else if (delta < 0) {
      const list = kingdomHumans(world, k).filter((c) => c.role !== 'king');
      const n = Math.min(-delta, list.length, 24);
      for (let i = 0; i < n; i++) {
        const c = list[Math.floor(rand(world) * list.length)];
        if (!c || c.dead) continue;
        killCreature(world, c, 'fade', { absolute: true });
      }
    }
    k.population = Math.max(0, actual + Math.max(0, Math.min(delta, 24)));
    // 경제 → 금화 보정
    if (k.economy && Number.isFinite(k.economy.treasury)) {
      k.gold = clamp(Math.round(10 + k.economy.treasury * 0.5), 0, 999);
    }
    k.military = clamp(Math.round(Number(k.military) || 10), 0, 500);
  }

  /* 4) 과학 → 왕국 기술 시대 */
  if (sci && sci.fields) {
    const ids = Object.keys(sci.fields);
    if (ids.length) {
      const avg = ids.reduce((s2, id) => s2 + (Number(sci.fields[id].level) || 0), 0) / ids.length;
      sci.avgLevel = round(avg, 2);
      if (sci._appliedAvg !== sci.avgLevel) {
        sci._appliedAvg = sci.avgLevel;
        const lvl = clamp(1 + Math.floor(sci.avgLevel / 12.5), 1, 8);
        for (const k of world.kingdoms) k.techLevel = lvl;
      }
    }
  }

  /* 5) 인간 반영 */
  for (const h of world.humans) {
    if (!h.alive || h.kind !== 'human') continue;
    if (h.__dead) continue;
    const c = findCreature(world, h.id);
    if (!c || c.dead) continue;
    if (!Number.isFinite(c.age) || c.age < 0) c.age = 0;
    if (typeof h.age === 'number' && Math.abs(h.age - c.age) > 0.5) {
      c.age = clamp(h.age, 0, 200);
      c.birthDay = (world.timeDays || 0) - c.age * 365;
    }
    if (typeof h.intelligence === 'number') c.attrs.intelligence = clamp(Math.round(h.intelligence / 10), 1, 10);
    if (typeof h.health === 'number' && h.health !== c._lastHealth) {
      c._lastHealth = h.health;
      c.hp = clamp(Math.round((h.health / 100) * c.maxHp), 1, c.maxHp);
    }
    if (typeof h.wealth === 'number') c.wealth = Math.max(0, Math.round(h.wealth));
    if (typeof h.mood === 'number') c.mood = clamp(h.mood, 0, 100);
    if (h.immortal) c.immortal = true;
    if (h.frozen) c.frozen = true;
    // 직업: v2 라벨이 바뀌었으면 매핑, 아니면 원래 v3 직업 복원
    if (c.jobSaved !== undefined) {
      const mapped = V2_TO_JOB[c.job];
      if (mapped && c.job !== JOB_TO_V2[c.jobSaved]) {
        c.job = mapped;
        if (mapped === 'soldier' && c.role === 'citizen') c.role = 'soldier';
      } else if (c.job === JOB_TO_V2[c.jobSaved]) {
        c.job = c.jobSaved;
      } else if (!mapped) {
        // 커스텀 직업 (새 직업 창조 등) → 시뮬레이션은 원래 직업 유지, 표시용 이름만 보관
        c.customJob = c.job;
        c.job = c.jobSaved;
      }
    }
    if (h.isLeader && c.role !== 'king') {
      const k = c.kingdomId ? kingdomById(world, c.kingdomId) : null;
      if (k) { const old = k.kingId ? findCreature(world, k.kingId) : null; if (old && old !== c) { old.role = 'citizen'; old.job = 'citizen'; } c.role = 'king'; c.job = 'king'; k.kingId = c.id; }
    }
    if (h.socialStatus) c.socialStatus = h.socialStatus;
    if (h.specialRole) { c.specialRole = h.specialRole; c.title = h.specialRole; }
    if (h.specialIcon) c.specialIcon = h.specialIcon;
    if (h.belief) c.belief = h.belief;
    // 기억 → 인생 타임라인
    if (Array.isArray(h.memories) && h.memories.length) {
      const last = h.memories[h.memories.length - 1];
      const seen = c._lastMemory || '';
      const key = `${last.year}|${last.text}`;
      if (key !== seen && !(c.events || []).some((e) => e.text === last.text)) {
        c.events = c.events || [];
        c.events.push({ year: world.year || 1, text: last.text });
        if (c.events.length > 16) c.events.shift();
      }
      c._lastMemory = key;
    }
    // 배우자
    if (h.family && h.family.spouseId && typeof h.family.spouseId === 'number' && !c.spouseId) c.spouseId = h.family.spouseId;
  }
  // 죽음 표시된 인간 제거
  for (const h of world.humans) {
    if (h.alive === false && h.kind === 'human') {
      const c = findCreature(world, h.id);
      if (c && !c.dead) { killCreature(world, c, 'fade', { absolute: true }); h.__dead = true; }
    }
  }

  /* 6) 시계·법칙 반영 */
  if (clock.paused) { world.speed = 0; clock.paused = false; }
  if (clock.speed >= 100) { world.speed = 8; world.lastSpeed = 8; clock.speed = 1; }
  if (earth && earth.noNight) world.noNight = true; else if (earth) world.noNight = false;
  if (meta.lifespanMul && meta.lifespanMul !== 1) {
    const mul = clamp(meta.lifespanMul, 0.2, 20);
    for (const c of world.creatures) if (c.kind === 'human' && c.baseLifespan) c.lifespan = c.baseLifespan * mul;
  }
  for (const k of world.kingdoms) {
    if (k.economy && !Number.isFinite(k.economy.gdp)) k.economy.gdp = 50;
  }
}

function addHistorySafe(world, name, x, y) {
  // 부활한 왕국은 createKingdom 이 이미 역사를 남기지만, 여기서는 메시지만 보강
  void world; void name; void x; void y;
}

function addLifeEventSafe(world, c, text) {
  if (!c || !c.events) return;
  c.events.push({ year: world.year || 1, text });
  if (c.events.length > 16) c.events.shift();
}

/* 호환용 상수 재수출 */
export { GOVERNMENT_KEYS, GOVERNMENTS, JOBS, SPECIES, ERA_NAMES };
void TILE; void setTile; void findWalkableNear; void tileAt; void createKingdom; void ensureKing; void JOB_LABELS;
