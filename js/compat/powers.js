/*
 * v2 《신의 절대 권능》 엔진 호환 — powers100.js 가 호출하는 Powers.* 함수를
 * v3.1.0 시뮬레이션(creatures · kingdoms · terrain · disasters) 위에서 실행합니다.
 */
import { TILE, ERA_NAMES, SPECIES } from '../config/constants.js';
import { clamp, round, rand, randInt, randFloat, randPick, randChance, WEATHER_TYPES, secondsToParts, logEvent, DAY } from './v2core.js';
import { ensureRealm, reconcileRealm, tileOfLatLon, latOf, lonOf } from './realm.js';
import { findHuman, findCity, findCountry, createNotableHuman, linkRelationship, addMemory } from './helpers.js';
import { createHuman, assignBestJob, findCreature, spawnMonsterGroup, spawnSpeciesGroup, spawnHumans, killCreature, addLifeEvent } from '../sim/creatures.js';
import { createKingdom, kingdomById, makeAlliance, makePeace, techUp } from '../sim/kingdoms.js';
import { inBounds, tileAt, setTile, paintTerrain, findWalkableNear, forEachInRadius } from '../sim/terrain.js';
import { setWeather, strikeLightning, spawnTornado } from '../sim/disasters.js';
import { rewindSnapshot, takeSnapshot } from '../sim/divine.js';

function cityPos(world, city) {
  if (!city) return { x: world.width / 2, y: world.height / 2 };
  if (city.kx !== undefined) return { x: city.kx, y: city.ky };
  const k = kingdomById(world, city.kingdomId);
  if (k) return { x: k.capitalX, y: k.capitalY };
  return tileOfLatLon(world, city.lat, city.lon);
}

export function targetCities(world, target, { limit = 0 } = {}) {
  const all = world.cities || [];
  let out = all;
  if (target) {
    if (target.kind === 'city') out = all.filter((c) => c.id === target.id);
    else if (target.kind === 'country') out = all.filter((c) => c.countryId === target.id);
    else if (target.kind === 'human') { const h = findHuman(world, target.id); out = h ? all.filter((c) => c.id === h.cityId) : []; }
  }
  if (!out.length) out = all;
  return limit ? out.slice(0, limit) : out;
}

function nearestCity(world, lat, lon) {
  let best = null, bd = 1e9;
  for (const c of world.cities || []) {
    const d = (c.lat - lat) ** 2 + ((c.lon - lon) * 0.4) ** 2;
    if (d < bd) { bd = d; best = c; }
  }
  return best || (world.cities || [])[0] || null;
}

function locationOf(world, { cityId, lat, lon } = {}) {
  if (cityId) { const c = findCity(world, cityId); if (c) return cityPos(world, c); }
  if (lat !== undefined && lon !== undefined) return tileOfLatLon(world, lat, lon);
  const c = (world.cities || [])[0];
  return cityPos(world, c);
}

/* 권능 1 — 인간 창조 */
export function powerCreateHuman(world, { cityId, name, age, gender, job } = {}) {
  const city = findCity(world, cityId) || (world.cities || [])[0];
  if (!city) return { ok: false, message: '도시가 없습니다' };
  const h = createNotableHuman(world, { cityId: city.id, name, age: age !== undefined ? age : randInt(world, 18, 40), gender, job, silent: false });
  if (!h) return { ok: false, message: '인간을 창조할 수 없습니다 (개체 수 상한)' };
  return { ok: true, message: `🧑 ${city.name}에 '${h.name}'이(가) 창조되었습니다.`, select: { kind: 'human', id: h.id } };
}

/* 권능 2 — 동물 종족 창조 */
export function powerCreateAnimal(world, { cityId, lat, lon, species = '양' } = {}) {
  const p = locationOf(world, { cityId, lat, lon });
  const kind = /늑대|wolf/i.test(species || '') ? 'wolf' : 'sheep';
  const r = spawnMonsterGroup(world, kind, p.x, p.y, 4);
  const label = kind === 'wolf' ? '늑대' : '양';
  return { ok: r.length > 0, message: `🐾 ${label} 무리 ${r.length}마리가 태어났습니다 (${species || label}).` };
}

/* 권능 3 — 식물 창조 */
export function powerCreatePlant(world, { cityId, lat, lon, species = '숲' } = {}) {
  const p = locationOf(world, { cityId, lat, lon });
  let n = 0;
  forEachInRadius(world, p.x + 0.5, p.y + 0.5, 4, (x, y, i) => {
    if (tileAt(world, x, y) === TILE.GRASS || tileAt(world, x, y) === TILE.SAND) {
      if (rand(world) < 0.72) { setTile(world, x, y, TILE.FOREST); world.growth[i] = 180; n++; }
    }
  });
  if (n === 0) { // 바다/산이면 주변에 숲을 강제로 심는다
    for (let k = 0; k < 6; k++) {
      const x = clamp(p.x + randInt(world, -3, 3), 1, world.width - 2), y = clamp(p.y + randInt(world, -3, 3), 1, world.height - 2);
      if (tileAt(world, x, y) !== TILE.DEEP) { setTile(world, x, y, TILE.FOREST); n++; }
    }
  }
  return { ok: true, message: `🌳 ${species} ${n}그루가 자라났습니다.` };
}

/* 권능 4/5/6 — 섬·대륙 창조 */
export function powerCreateIsland(world, { lat, lon, name = '신의 섬', cityId, radius = 4 } = {}) {
  let p;
  if (cityId) { const c = findCity(world, cityId); p = cityPos(world, c); lat = latOf(world, p.y); lon = lonOf(world, p.x); }
  const t = tileOfLatLon(world, lat, lon);
  let cx = t.x, cy = t.y;
  // 바다 위가 아니면 가까운 바다로
  if (tileAt(world, cx, cy) !== TILE.DEEP && tileAt(world, cx, cy) !== TILE.SHALLOW) {
    let found = null;
    for (let r = 4; r <= 30 && !found; r++) {
      for (let dy = -r; dy <= r && !found; dy++) for (let dx = -r; dx <= r && !found; dx++) {
        const nx = cx + dx, ny = cy + dy;
        if (inBounds(world, nx, ny) && tileAt(world, nx, ny) === TILE.DEEP) found = { x: nx, y: ny };
      }
    }
    if (found) { cx = found.x; cy = found.y; }
  }
  const R = radius;
  forEachInRadius(world, cx + 0.5, cy + 0.5, R + 1.5, (x, y, i) => {
    const d = Math.hypot(x + 0.5 - (cx + 0.5), y + 0.5 - (cy + 0.5));
    if (d <= R * 0.55) { setTile(world, x, y, TILE.GRASS); world.moisture[i] = 140; }
    else if (d <= R * 0.8) { setTile(world, x, y, TILE.GRASS); world.moisture[i] = 120; }
    else if (d <= R) { setTile(world, x, y, TILE.SAND); }
    else if (d <= R + 1.2) { if (tileAt(world, x, y) === TILE.DEEP) setTile(world, x, y, TILE.SHALLOW); }
  });
  const st = world.v2state;
  const feature = { id: 'f' + (st.features.length + 1), type: 'island', name, lat: latOf(world, cy), lon: lonOf(world, cx), x: cx, y: cy, radiusKm: 400 };
  st.features.push(feature);
  world.features = st.features;
  logEvent(world, { type: 'creation', title: `🏝 ${name} 탄생`, text: `바다 위에 ${name}이(가) 솟아올랐다.`, importance: 4 });
  return { ok: true, feature, message: `🏝 ${name}이(가) 바다 위에 솟아올랐습니다.` };
}

/* 권능 7 — 국가 창조 */
export function powerCreateCountry(world, { lat, lon, name, cityName, government } = {}) {
  const t = tileOfLatLon(world, lat, lon);
  const pos = findWalkableNear(world, t.x, t.y, 16);
  if (!world.landTileNearCheck) world.landTileNearCheck = true;
  const k = createKingdom(world, pos.x, pos.y, { name, populateCount: 4 });
  k.economy = { gdp: round(20 + rand(world) * 40, 2), treasury: round(10 + rand(world) * 20, 2), gdpPerCapita: 12000, tradeVolume: 12, industry: 50, taxRate: 0.2, unemployment: 0.05, inflation: 0.02, gini: 0.33, currency: 'G' };
  k.devotion = 45; k.stability = 60; k.military = 20; k.religionName = '무교'; k.language = '한국어'; k.culture = '';
  k.territoryRadiusKm = 800; k.flag = '🏳️'; k.warDamage = 0;
  k.center = { lat: latOf(world, k.capitalY), lon: lonOf(world, k.capitalX) };
  k.population = 4; k.leaderId = k.kingId;
  const city = (world.cities || []).find((c) => c.kingdomId === k.id && c.isCapital);
  if (city && cityName) city.name = cityName;
  logEvent(world, { type: 'country', title: `🏳 새 국가 ${k.name}`, text: `${k.name}이(가) 건국되었다.`, importance: 4 });
  return { ok: true, country: k, message: `🏳 새 국가 '${k.name}'이(가) 세워졌습니다.`, select: { kind: 'country', id: k.id } };
}

/* 권능 8 — 도시 창조 */
export function powerCreateCity(world, { lat, lon, name, countryId, population } = {}) {
  const t = tileOfLatLon(world, lat, lon);
  const pos = findWalkableNear(world, t.x, t.y, 12);
  const st = world.v2state;
  if (countryId) {
    const k = findCountry(world, countryId);
    if (k) {
      const id = st.nextCityId++;
      const city = { id, kingdomId: k.id, countryId: k.id, name: name || `${k.name} 신도시`, isCapital: false, lat: latOf(world, pos.y), lon: lonOf(world, pos.x), kx: pos.x, ky: pos.y, population: population || 3, biome: 'temperate', weather: 'clear', crime: 0, buildingCount: 2, foundedTotalSeconds: world.clock.totalSeconds, antiGravity: false };
      st.cities.push(city);
      for (let i = 0; i < Math.min(4, Math.round(city.population)); i++) {
        const c = createHuman(world, pos.x + randInt(world, -2, 2), pos.y + randInt(world, -2, 2), { kingdomId: k.id, age: randInt(world, 18, 40), species: k.species || 'human' });
        assignBestJob(world, c, k);
      }
      logEvent(world, { type: 'city', title: `🏙 도시 창조 — ${city.name}`, text: `${k.name}에 ${city.name}이(가) 세워졌다.`, importance: 3 });
      return { ok: true, city, message: `🏙 ${city.name}이(가) 세워졌습니다.`, select: { kind: 'city', id: city.id } };
    }
  }
  const k = createKingdom(world, pos.x, pos.y, { name: name ? `${name} 왕국` : undefined, populateCount: 4 });
  k.economy = { gdp: 25, treasury: 12, gdpPerCapita: 12000, tradeVolume: 8, industry: 50, taxRate: 0.2, unemployment: 0.05, inflation: 0.02, gini: 0.33, currency: 'G' };
  k.devotion = 45; k.stability = 60; k.military = 15; k.religionName = '무교'; k.language = '한국어'; k.culture = ''; k.territoryRadiusKm = 800; k.flag = '🏳️'; k.warDamage = 0;
  k.center = { lat: latOf(world, k.capitalY), lon: lonOf(world, k.capitalX) };
  k.population = 4; k.leaderId = k.kingId;
  const city = (world.cities || []).find((c) => c.kingdomId === k.id && c.isCapital);
  if (city && name) city.name = name;
  logEvent(world, { type: 'city', title: `🏙 도시 창조 — ${name || k.name}`, text: `새 도시가 세워지고 ${k.name}이(가) 건국되었다.`, importance: 3 });
  return { ok: true, city, message: `🏙 새 도시 '${name || k.name}'이(가) 세워졌습니다.`, select: { kind: 'city', id: city ? city.id : k.id } };
}

/* 권능 24 — 산맥 창조 */
export function powerCreateMountain(world, { lat, lon, name = '신의 산맥', cityId } = {}) {
  const p = locationOf(world, { cityId, lat, lon });
  let n = 0;
  forEachInRadius(world, p.x + 0.5, p.y + 0.5, 3.2, (x, y, i) => {
    const t = world.tiles[i];
    if (t === TILE.DEEP || t === TILE.SHALLOW) return;
    if (rand(world) < 0.55) { setTile(world, x, y, TILE.MOUNTAIN); n++; }
  });
  logEvent(world, { type: 'creation', title: `⛰ ${name}`, text: `${name}이(가) 우뚝 솟아올랐다.`, importance: 3 });
  return { ok: n > 0, message: `⛰ ${name} ${n}봉우리가 솟아올랐습니다.` };
}

/* 권능 55 — 예언자 등 */
export function powerSpawnSpecial(world, { role = '예언자', cityId } = {}) {
  const city = findCity(world, cityId) || (world.cities || [])[0];
  if (!city) return { ok: false, message: '도시가 없습니다' };
  const h = createNotableHuman(world, { cityId: city.id, age: randInt(world, 30, 55), job: '성직자', intelligence: 90, silent: false });
  if (!h) return { ok: false, message: '소환 상한에 도달했습니다' };
  h.specialRole = role; h.specialIcon = '🌟'; h.title = role;
  const k = h.kingdomId ? findCountry(world, h.kingdomId) : null;
  if (k) { k.devotion = clamp(round((k.devotion || 40) + 12, 1), 2, 99); }
  addMemory(h, world.year || 1, `신의 부름을 받아 ${role}이(가) 되었다`);
  logEvent(world, { type: 'religion', title: `🌟 ${role} 탄생 — ${h.name}`, text: `${city.name}에 ${role} '${h.name}'이(가) 나타났다.`, importance: 4 });
  return { ok: true, message: `🌟 ${city.name}에 ${role} '${h.name}'이(가) 나타났습니다.`, select: { kind: 'human', id: h.id } };
}

/* 권능 15 — 부활 */
export function powerReviveHuman(world, humanId) {
  const dead = (world.humans || []).find((h) => (String(h.id) === String(humanId) || humanId === undefined) && !h.alive);
  if (!dead) return { ok: false, message: '부활시킬 사망자가 없습니다' };
  const city = findCity(world, dead.cityId) || (world.cities || [])[0];
  const pos = city ? cityPos(world, city) : { x: world.width / 2, y: world.height / 2 };
  const walk = findWalkableNear(world, pos.x, pos.y, 10);
  const k = dead.kingdomId ? findCountry(world, dead.kingdomId) : null;
  const c = createHuman(world, walk.x, walk.y, {
    name: dead.name, gender: dead.gender === 'f' ? 'f' : 'm', age: Math.max(1, Math.min(60, Math.round(dead.age || 25))),
    kingdomId: k ? k.id : 0, species: dead.species || 'human', traits: dead.traits, scatter: 0.8
  });
  if (dead.attrs) c.attrs = { ...dead.attrs };
  c.wealth = dead.wealth || 0;
  c.immortal = true; c.blessed = true; c.hp = c.maxHp;
  c.jobSaved = c.job;
  addLifeEvent(world, c, '✨ 신의 권능으로 부활했다!');
  dead.alive = true; dead.__revived = true;
  // 무덤에서 제거하고 새 생물로 교체
  const gi = world.graveyard.indexOf(dead);
  if (gi >= 0) world.graveyard.splice(gi, 1);
  const hi = world.humans.indexOf(dead);
  if (hi >= 0) world.humans.splice(hi, 1);
  world.humans.push(c);
  logEvent(world, { type: 'intervention', title: `✨ 부활 — ${c.name}`, text: `죽었던 '${c.name}'이(가) 다시 살아났다.`, importance: 4 });
  return { ok: true, message: `✨ '${c.name}'이(가) 부활했습니다!`, select: { kind: 'human', id: c.id } };
}

/* 권능 18 — 기억 수정 */
export function powerChangeMemory(world, humanId, text) {
  const h = findHuman(world, humanId);
  if (!h) return { ok: false, message: '인간이 없습니다' };
  addMemory(h, world.year || 1, text);
  logEvent(world, { type: 'intervention', title: `🧠 기억 수정 — ${h.name}`, text: `'${h.name}'의 기억이 다시 쓰였다: "${text}"`, importance: 3 });
  return { ok: true, message: `🧠 '${h.name}'의 기억이 "${text}"(으)로 다시 쓰였습니다.` };
}

/* 권능 19 — 나이 변경 */
export function powerChangeAge(world, humanId, age) {
  const h = findHuman(world, humanId);
  if (!h) return { ok: false, message: '인간이 없습니다' };
  const a = clamp(Math.round(age), 0, 120);
  h.age = a;
  h.birthTotalSeconds = (world.clock.totalSeconds || 0) - a * 365 * DAY;
  if (h.kind === 'human') { h.birthDay = (world.timeDays || 0) - a * 365; if (a < 16) h.job = 'child'; else if (h.job === 'child') h.job = 'citizen'; }
  addMemory(h, world.year || 1, `신의 손으로 나이가 ${a}세가 되었다`);
  logEvent(world, { type: 'intervention', title: `🎂 나이 변경 — ${h.name}`, text: `'${h.name}'의 나이가 ${a}세가 되었다.`, importance: 3 });
  return { ok: true, message: `🎂 '${h.name}'의 나이가 ${a}세가 되었습니다.` };
}

/* 권능 21 — 계절 변경 */
export function powerSetSeason(world, key) {
  world.earth.season = key;
  const label = { spring: '봄', summer: '여름', autumn: '가을', winter: '겨울', auto: '자동' }[key] || key;
  // 계절에 맞춰 날씨/지형 연출
  if (key === 'winter') {
    setWeather(world, 'snow', 40);
    let n = 0;
    for (let i = 0; i < world.tiles.length; i++) {
      if ((world.tiles[i] === TILE.GRASS) && rand(world) < 0.25) { world.tiles[i] = TILE.SNOW; if (world.dirtyTiles) world.dirtyTiles.add(i); n++; }
    }
  } else if (key === 'spring' || key === 'summer') {
    setWeather(world, key === 'summer' ? 'clear' : 'rain', key === 'spring' ? 20 : 0);
    let n = 0;
    for (let i = 0; i < world.tiles.length; i++) {
      if (world.tiles[i] === TILE.SNOW && rand(world) < 0.5) { world.tiles[i] = TILE.GRASS; if (world.dirtyTiles) world.dirtyTiles.add(i); n++; }
      if ((world.tiles[i] === TILE.GRASS) && rand(world) < 0.05) { world.tiles[i] = TILE.FOREST; if (world.dirtyTiles) world.dirtyTiles.add(i); n++; }
    }
  } else if (key === 'autumn') {
    setWeather(world, 'clear', 0);
  }
  logEvent(world, { type: 'intervention', title: `🍂 계절 변경 — ${label}`, text: `세계의 계절이 ${label}(으)로 바뀌었다.`, importance: 3 });
  return { ok: true, message: `🍂 세계의 계절이 ${label}(으)로 바뀌었습니다.` };
}

/* 권능 27 — 도시 날씨 */
export function powerSetWeather(world, cityId, key) {
  const def = WEATHER_TYPES[key] || WEATHER_TYPES.clear;
  const city = findCity(world, cityId) || (world.cities || [])[0];
  if (city) city.weather = key;
  if (key === 'rain' || key === 'storm') setWeather(world, 'rain', 30);
  else if (key === 'snow') setWeather(world, 'snow', 30);
  else if (key === 'drought') setWeather(world, 'clear', 0);
  else if (key === 'typhoon') { const p = city ? cityPos(world, city) : { x: world.width / 2, y: world.height / 2 }; spawnTornado(world, p.x, p.y, { dur: 16 }); }
  else setWeather(world, 'clear', 0);
  if (city) { const p = cityPos(world, city); for (let i = 0; i < 3; i++) strikeLightning(world, p.x + randInt(world, -2, 2), p.y + randInt(world, -2, 2)); }
  logEvent(world, { type: 'intervention', title: `${def.icon} 날씨 조작 — ${city ? city.name : '세계'}`, text: `${city ? city.name : '세계'}의 날씨가 ${def.label}(으)로 바뀌었다.`, importance: 3 });
  return { ok: true, message: `${def.icon} ${city ? city.name : '세계'}의 날씨가 ${def.label}(으)로 바뀌었습니다.` };
}

/* 권능 29 — 중력 변경 */
export function powerSetGravity(world, value) {
  const v = clamp(Number(value) || 3.71, 0.1, 100);
  world.earth.gravity = v;
  logEvent(world, { type: 'intervention', title: `🪐 중력 변경 ${v}`, text: `세계의 중력이 ${v} m/s²로 바뀌었다.`, importance: 3 });
  return { ok: true, message: `🪐 세계의 중력이 ${v}(으)로 바뀌었습니다.` };
}

/* 권능 76/80 — 과학 발전 */
export function powerAdvanceScience(world, { amount = 5, fieldId = null } = {}) {
  ensureRealm(world);
  const sci = world.science;
  if (!sci || !sci.fields) return { ok: false, message: '과학 데이터가 없습니다' };
  const ids = fieldId && sci.fields[fieldId] ? [fieldId] : Object.keys(sci.fields);
  for (const id of ids) sci.fields[id].level = clamp(round((sci.fields[id].level || 0) + amount, 2), 0, 100);
  const avg = ids.reduce((s, id) => s + sci.fields[id].level, 0) / ids.length;
  logEvent(world, { type: 'science', title: `🔬 과학 발전 +${amount}`, text: `세계의 과학 수준이 ${round(avg, 1)}로 올라섰다.`, importance: 4 });
  reconcileRealm(world);
  return { ok: true, message: `🔬 과학이 +${amount} 발전했습니다. (평균 ${round(avg, 1)})` };
}

/* 권능 34 — 동맹 체결 */
export function powerMakeAlliance(world, aId, bId) {
  const r = makeAlliance(world, aId, bId);
  if (!r.ok) return { ok: false, message: '동맹 체결 실패' };
  return { ok: true, message: `🤝 ${r.a.name}와 ${r.b.name}이(가) 동맹을 맺었습니다.` };
}

/* 권능 64 — 과거 시점으로 (스냅샷 복원) */
export function powerRestoreSnapshot(world, snapshotId) {
  const r = rewindSnapshot(world, snapshotId);
  return { ok: r.ok, message: r.message, restored: r.ok };
}

/* 보조 */
export function powerSnapshot(world, label) { return takeSnapshot(world, label); }

void ERA_NAMES; void SPECIES; void randFloat; void randPick; void randChance; void secondsToParts; void linkRelationship;
void spawnSpeciesGroup; void spawnHumans; void killCreature; void techUp; void makePeace; void tileAt; void paintTerrain;
