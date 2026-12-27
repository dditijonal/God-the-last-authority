/*
 * PHASE 3 — 문명·국가·정치·경제 시스템
 * - 국가: 국가명·국기·영토 반경·인구·수도·지도자·정부 형태·경제력·군사력·기술·문화·종교·외교.
 * - 경제 지표(GDP·국고·세금·생산·소비·무역·산업·농업·자원·실업률·물가·빈부격차)가 매 게임일 계산됩니다.
 * - 정치: 매 30게임일마다 지도자 승계·선거·개혁·혁명 판정.
 * - 도시/국가 생성·삭제의 실제 데이터 조작도 이 모듈이 담당합니다.
 */
import { INITIAL_NATIONS } from '../data/earthLocations.js';
import {
  GOVERNMENTS, GOVERNMENT_KEYS, LIMITS, SIM_INTERVALS
} from '../config/constants.js';
import {
  CITY_NAME_PARTS, COUNTRY_NAME_PARTS, GENERIC_COUNTRY_NAMES, REGION_KEYS, RELIGION_NAMES
} from '../data/names.js';
import {
  rand, randInt, randFloat, randPick, randChance, clamp, round
} from './rng.js';
import { secondsToParts, DAY } from './time.js';
import { logEvent } from './history.js';
import { weatherModifiers, cityTemperature, defaultBaseTemp } from './climate.js';
import { scienceEffects, computeAverageLevel } from './science.js';
import {
  createNotableHuman, findHuman, findCity, findCountry, addMemory, socialStatusFor
} from './humans.js';
import { createOrgForCountry, removeOrgForCountry, recomputeFaith } from './religion.js';
import { ensureRelationsForCountry, removeCountryRelations } from './diplomacy.js';
import { angularDistance, clampLat, normalizeLon, KM_PER_DEG } from './geo.js';

export const MONTH = 30 * DAY;

const TERRITORY_RADIUS = {
  kor: 420, jpn: 650, chn: 3600, sgp: 220, gbr: 720, fra: 950, deu: 820, usa: 3500,
  bra: 3300, egy: 1100, aus: 3000, ind: 2600, rus: 4000, can: 3200, zaf: 1300, mex: 1500
};

const FLAG_EMOJIS = ['🏳️', '🏴', '🚩', '🏁'];
const PALETTE = ['#f2c76a', '#7fd1ff', '#b8a4ff', '#9be7a5', '#ff9f68', '#ff8fb1', '#6ee7f2', '#ffd76a'];

export function cityBiomeForLat(lat) {
  const a = Math.abs(lat);
  if (a > 68) return 'ice';
  if (a > 55) return 'boreal';
  if (a > 38) return 'temperate';
  if (a > 24) return 'mediterranean';
  if (a > 16) return 'desert';
  if (a > 8) return 'savanna';
  return 'tropical';
}

export function totalPopulation(world) {
  let pop = 0;
  for (const c of world.countries || []) pop += c.population || 0;
  for (const c of world.cities || []) if (!c.countryId) pop += c.population || 0;
  return Math.round(pop);
}

export function capitalOf(world, country) {
  if (!country) return null;
  return (world.cities || []).find((c) => c.id === country.capitalCityId)
    || (world.cities || []).find((c) => c.countryId === country.id)
    || null;
}

function makeCityRecord(world, data, origin) {
  const id = data.id || ('c_gen_' + (world.meta.nextCityId++));
  const city = {
    id,
    name: data.name,
    countryId: data.countryId || null,
    lat: round(clampLat(data.lat), 4),
    lon: round(normalizeLon(data.lon), 4),
    population: Math.max(500, Math.round(data.population || 50000)),
    origin: origin || 'created',
    dataOrigin: origin === 'real-ref' ? 'real-ref' : 'procedural',
    foundedTotalSeconds: world.clock ? world.clock.totalSeconds : 0,
    baseTemp: data.baseTemp !== undefined ? data.baseTemp : defaultBaseTemp(data.lat),
    biome: data.biome || cityBiomeForLat(data.lat),
    weather: 'clear',
    temperature: 0,
    buildingCount: data.buildings !== undefined ? data.buildings : clamp(4 + Math.floor((data.population || 50000) / 60000), 4, LIMITS.maxBuildingsPerCity),
    landmarks: [],
    isCapital: !!data.isCapital
  };
  city.temperature = cityTemperature(world, city);
  return city;
}

export function initCivilization(world) {
  world.countries = [];
  world.cities = [];
  world.meta.nextCountryId = 1;
  world.meta.nextCityId = 1;
  world.stats.wars = 0;
  world.stats.battles = 0;

  for (const n of INITIAL_NATIONS) {
    const country = {
      id: n.id, name: n.name, flag: n.flag, color: n.color,
      origin: 'real-ref', dataOrigin: 'real-ref',
      region: n.region, continent: n.continent,
      government: n.government, currency: n.currency,
      population: n.population,
      capitalCityId: null,
      leaderId: null,
      center: { lat: n.cities[0].lat, lon: n.cities[0].lon },
      territoryRadiusKm: TERRITORY_RADIUS[n.id] || 800,
      stability: randInt(world, 52, 74),
      military: n.military,
      techLevel: n.techLevel,
      techOffset: 0,
      culture: n.culture,
      religionName: n.religionName,
      devotion: n.devotion,
      atWar: false,
      warDamage: 0,
      tradeBonus: 0,
      weatherSeverity: 0,
      avgTemp: n.cities[0].baseTemp,
      economy: {
        gdp: n.gdp, treasury: round(n.gdp * 0.16, 1), taxRate: n.taxRate,
        industry: n.industry, agriculture: n.agriculture, resources: n.resources,
        unemployment: n.unemployment, inflation: n.inflation, gini: n.gini,
        production: 0, consumption: 0, tradeVolume: 0, gdpPerCapita: 0,
        currency: n.currency
      },
      stats: { founded: 0, warsWon: 0, warsLost: 0 }
    };
    const cityIds = [];
    n.cities.forEach((c, idx) => {
      const isCapital = idx === 0;
      const city = makeCityRecord(world, {
        id: `c_${n.id}_${idx}`, name: c.name, countryId: n.id, lat: c.lat, lon: c.lon,
        population: c.population, baseTemp: c.baseTemp, biome: c.biome, buildings: c.buildings, isCapital
      }, 'real-ref');
      world.cities.push(city);
      cityIds.push(city.id);
      if (isCapital) country.capitalCityId = city.id;
    });
    country.cityIds = cityIds;
    updateEconomyDerived(country);
    world.countries.push(country);
  }
  return world.countries;
}

export function updateEconomyDerived(country) {
  const e = country.economy;
  e.production = round(e.gdp * (0.72 + e.industry / 400), 2);
  e.consumption = round(e.gdp * (0.66 + e.gini * 0.25), 2);
  e.tradeVolume = round(e.gdp * (0.16 + Math.min(1.2, country.tradeBonus || 0) * 0.06), 2);
  e.gdpPerCapita = Math.round((e.gdp * 1e9) / Math.max(1, country.population));
  e.currency = e.currency || country.currency || 'USD';
}

/* 새 도시 레코드 추가 (country.population 가산 여부 선택) */
export function addCity(world, opts) {
  const country = opts.countryId ? findCountry(world, opts.countryId) : null;
  const city = makeCityRecord(world, {
    id: opts.id,
    name: opts.name,
    countryId: country ? country.id : null,
    lat: opts.lat, lon: opts.lon,
    population: opts.population ?? randInt(world, 30000, 120000),
    baseTemp: opts.baseTemp, biome: opts.biome,
    buildings: opts.buildings,
    isCapital: opts.isCapital ?? (country ? !country.capitalCityId : false)
  }, opts.origin || 'created');
  world.cities.push(city);
  if (country) {
    if (opts.addToCountryPopulation !== false) country.population = Math.round(country.population + city.population);
    if (!country.capitalCityId || city.isCapital) {
      if (!country.capitalCityId || city.isCapital) {
        const oldCap = world.cities.find((c) => c.id === country.capitalCityId);
        if (oldCap && oldCap.id !== city.id) oldCap.isCapital = false;
        city.isCapital = true;
        country.capitalCityId = city.id;
      }
    }
    if (opts.isMountainOnBorder) country.territoryRadiusKm = round(country.territoryRadiusKm + 60, 1);
  }
  city.temperature = cityTemperature(world, city);
  return city;
}

export function notUsedTerritoryKm(country) {
  return country.territoryRadiusKm || 800;
}

/* 가장 가까운 국가 (영토 반경 이내) */
export function nearestCountry(world, lat, lon, maxKm = null) {
  let best = null;
  let bestKm = Infinity;
  for (const c of world.countries || []) {
    const km = angularDistance(lat, lon, c.center.lat, c.center.lon) * 6371;
    const limit = maxKm !== null ? maxKm : (c.territoryRadiusKm || 800);
    if (km <= limit && km < bestKm) { best = c; bestKm = km; }
  }
  return best ? { country: best, distanceKm: round(bestKm, 0) } : null;
}

export function nearestCity(world, lat, lon) {
  let best = null;
  let bestKm = Infinity;
  for (const c of world.cities || []) {
    const km = angularDistance(lat, lon, c.lat, c.lon) * 6371;
    if (km < bestKm) { best = c; bestKm = km; }
  }
  return best ? { city: best, distanceKm: round(bestKm, 0) } : null;
}

function generateCityName(world) {
  if (randChance(world, 0.4)) return randPick(world, CITY_NAME_PARTS.korean);
  return randPick(world, CITY_NAME_PARTS.prefix) + randPick(world, CITY_NAME_PARTS.middle) + randPick(world, CITY_NAME_PARTS.suffix);
}

function generateCountryName(world) {
  const used = new Set((world.countries || []).map((c) => c.name));
  const pool = GENERIC_COUNTRY_NAMES.concat(Array.from({ length: 24 }, () =>
    randPick(world, COUNTRY_NAME_PARTS.prefix) + randPick(world, COUNTRY_NAME_PARTS.root) + ' ' + randPick(world, COUNTRY_NAME_PARTS.suffix)
  )).filter((n) => !used.has(n));
  return pool.length ? randPick(world, pool) : ('새로운 국가 ' + (world.countries.length + 1));
}

/* 국가 창조 (수도 도시 포함) */
export function createCountryAt(world, opts = {}) {
  const lat = round(clampLat(opts.lat !== undefined ? opts.lat : 0), 4);
  const lon = round(normalizeLon(opts.lon !== undefined ? opts.lon : 0), 4);
  const id = 'n_gen_' + (world.meta.nextCountryId++);
  const name = opts.name || generateCountryName(world);
  const government = GOVERNMENTS[opts.government] ? opts.government : randPick(world, GOVERNMENT_KEYS.filter((g) => g !== 'council'));
  const region = opts.region && REGION_KEYS.includes(opts.region) ? opts.region : randPick(world, REGION_KEYS);
  const avgSci = world.science ? world.science.avgLevel : 50;
  const population = Math.max(10000, Math.round(opts.population ?? randInt(world, 60000, 350000)));
  const gdp = opts.gdp ?? round(clamp(population / 1e6 * 1.4 + 2.5, 1, 200), 1);
  const color = opts.color || randPick(world, PALETTE);
  const flag = opts.flag || randPick(world, FLAG_EMOJIS);
  const religionName = opts.religionName || randPick(world, RELIGION_NAMES);
  const devotion = opts.devotion ?? randInt(world, 45, 80);

  const country = {
    id, name, flag, color,
    origin: 'created', dataOrigin: 'procedural',
    region, continent: opts.continent || '창조된 대륙',
    government, currency: opts.currency || 'GLC',
    population,
    capitalCityId: null,
    leaderId: null,
    center: { lat, lon },
    territoryRadiusKm: opts.territoryRadiusKm || 600,
    stability: opts.stability ?? randInt(world, 45, 65),
    military: opts.military ?? randInt(world, 8, 22),
    techLevel: clamp(Math.round(avgSci - 18), 5, 100),
    techOffset: -18,
    culture: opts.culture || '새로 창조된 문명',
    religionName, devotion,
    atWar: false, warDamage: 0, tradeBonus: 0, weatherSeverity: 0, avgTemp: defaultBaseTemp(lat),
    economy: {
      gdp, treasury: round(gdp * 0.2, 2), taxRate: 0.2,
      industry: randInt(world, 18, 38), agriculture: randInt(world, 35, 60), resources: randInt(world, 30, 65),
      unemployment: round(randFloat(world, 0.05, 0.12), 3), inflation: round(randFloat(world, 0.015, 0.04), 3),
      gini: round(randFloat(world, 0.32, 0.45), 2), production: 0, consumption: 0, tradeVolume: 0, gdpPerCapita: 0,
      currency: opts.currency || 'GLC'
    },
    stats: { founded: world.clock.totalSeconds, warsWon: 0, warsLost: 0 }
  };
  updateEconomyDerived(country);
  world.countries.push(country);
  if (world.stats) world.stats.countriesCreated = (world.stats.countriesCreated || 0) + 1;

  const cityName = opts.cityName || generateCityName(world);
  const city = addCity(world, {
    name: cityName, countryId: country.id, lat, lon,
    population: Math.max(1000, Math.round(population * 0.35)),
    isCapital: true, addToCountryPopulation: false, origin: 'created',
    baseTemp: defaultBaseTemp(lat), biome: cityBiomeForLat(lat)
  });
  country.capitalCityId = city.id;

  /* 지도자 */
  const leader = createNotableHuman(world, {
    cityId: city.id, age: randInt(world, 32, 60), job: '정치인', isLeader: true,
    silent: true, createdBy: 'god', force: true
  });
  if (leader) { country.leaderId = leader.id; leader.isLeader = true; }
  addMemoryIfLeader(leader, world, `${name}의 초대 지도자가 되었다`);

  createOrgForCountry(world, country, { silent: true });
  ensureRelationsForCountry(world, country.id);
  return { country, city, leader };
}

function addMemoryIfLeader(h, world, text) {
  if (!h) return;
  addMemory(h, secondsToParts(world.clock.totalSeconds).year, text);
}

/* 도시 창조: 지정 위치에 도시 생성, 영토 내 국가가 없으면 새 국가도 생성 */
export function createCityAt(world, opts = {}) {
  const lat = round(clampLat(opts.lat !== undefined ? opts.lat : 0), 4);
  const lon = round(normalizeLon(opts.lon !== undefined ? opts.lon : 0), 4);
  const name = opts.name || generateCityName(world);
  let country = null;
  if (opts.countryId === 'none') {
    country = null;
  } else if (opts.countryId) {
    country = findCountry(world, opts.countryId);
  } else {
    const near = nearestCountry(world, lat, lon);
    country = near ? near.country : null;
  }
  if (opts.countryId !== 'none' && !country && opts.autoCountry !== false) {
    const created = createCountryAt(world, {
      lat, lon, cityName: name, population: opts.population ? Math.max(opts.population * 2, 60000) : undefined
    });
    return { city: created.city, country: created.country, newCountry: true, leader: created.leader };
  }
  const city = addCity(world, {
    name, countryId: country ? country.id : null, lat, lon,
    population: opts.population ?? randInt(world, 40000, 140000),
    origin: 'created',
    baseTemp: defaultBaseTemp(lat), biome: opts.biome || cityBiomeForLat(lat)
  });
  if (country) {
    /* 국가 중심을 수도 유지, 영토 반경은 인구에 따라 약간 확장 */
    country.territoryRadiusKm = round(clamp((country.territoryRadiusKm || 800) + 25, 100, 5000), 0);
    if (!country.leaderId) ensureLeader(world, country, { silent: true });
  }
  return { city, country, newCountry: false };
}

export function ensureLeader(world, country, { silent = false } = {}) {
  if (!country) return null;
  const current = country.leaderId ? findHuman(world, country.leaderId) : null;
  if (current && current.alive) return current;
  const candidates = (world.humans || [])
    .filter((h) => h.alive && h.countryId === country.id && h.age >= 18)
    .sort((a, b) => (b.intelligence + b.fame + (b.job === '정치인' ? 25 : 0) + b.age * 0.3) - (a.intelligence + a.fame + (a.job === '정치인' ? 25 : 0) + a.age * 0.3));
  let leader = candidates[0] || null;
  if (!leader) {
    const cap = capitalOf(world, country);
    if (cap) {
      leader = createNotableHuman(world, {
        cityId: cap.id, age: randInt(world, 35, 62), job: '정치인', isLeader: true,
        silent: true, createdBy: 'sim', force: true
      });
    }
  }
  if (!leader) { country.leaderId = null; return null; }
  for (const h of world.humans || []) {
    if (h.countryId === country.id && h.isLeader && h.id !== leader.id) h.isLeader = false;
  }
  leader.isLeader = true;
  leader.job = leader.job === '성직자' ? leader.job : '정치인';
  leader.socialStatus = '지도자';
  leader.fame = Math.max(leader.fame, 65);
  leader.countryId = country.id;
  if (!leader.cityId) leader.cityId = country.capitalCityId;
  country.leaderId = leader.id;
  addMemoryIfLeader(leader, world, `${country.name}의 지도자가 되었다`);
  if (!silent) {
    logEvent(world, {
      type: 'country',
      title: `${country.name} 새 지도자 취임 — ${leader.name}`,
      text: `${country.name}의 새 지도자로 ${leader.name}(${leader.age}세, ${GOVERNMENTS[country.government].label})이(가) 취임했다.`,
      countryId: country.id, humanId: leader.id, place: country.name, importance: 3
    });
  }
  return leader;
}

export function deleteCityById(world, cityId) {
  const idx = (world.cities || []).findIndex((c) => c.id === cityId);
  if (idx < 0) return null;
  const city = world.cities[idx];
  const country = city.countryId ? findCountry(world, city.countryId) : null;
  world.cities.splice(idx, 1);
  let countryDeleted = false;
  if (country) {
    country.population = Math.max(1000, Math.round(country.population - city.population * 0.8));
    const remaining = world.cities.filter((c) => c.countryId === country.id);
    if (remaining.length === 0) {
      deleteCountryById(world, country.id);
      countryDeleted = true;
    } else {
      if (country.capitalCityId === cityId) {
        country.capitalCityId = remaining[0].id;
        remaining[0].isCapital = true;
      }
      /* 이 도시에 살던 인물들은 국가의 다른 도시로 이동 */
      const dest = world.cities.find((c) => c.id === country.capitalCityId) || remaining[0];
      for (const h of world.humans || []) {
        if (h.alive && h.cityId === cityId) {
          h.cityId = dest.id;
          addMemory(h, secondsToParts(world.clock.totalSeconds).year, `${city.name}이(가) 사라져 ${dest.name}(으)로 옮겨 살게 되었다`);
        }
      }
    }
  } else {
    for (const h of world.humans || []) {
      if (h.alive && h.cityId === cityId) {
        h.cityId = null;
        h.countryId = null;
      }
    }
  }
  return { city, country, countryDeleted };
}

export function deleteCountryById(world, countryId) {
  const ci = (world.countries || []).findIndex((c) => c.id === countryId);
  if (ci < 0) return null;
  const country = world.countries[ci];
  world.countries.splice(ci, 1);
  const cities = world.cities.filter((c) => c.countryId === country.id);
  for (const city of cities) {
    city.countryId = null;
    city.isCapital = false;
  }
  for (const h of world.humans || []) {
    if (h.countryId === country.id) {
      h.countryId = null;
      if (h.isLeader) h.isLeader = false;
      h.socialStatus = socialStatusFor(h.job, h.wealth, false);
    }
  }
  removeOrgForCountry(world, country.id);
  removeCountryRelations(world, country.id);
  if (world.religion) recomputeFaith(world);
  return country;
}

/* ── 하루치 경제 계산 ───────────────────────────────────── */
export function economyDayTick(world) {
  const eff = scienceEffects(world);
  for (const country of world.countries || []) {
    const eco = country.economy;
    const cities = (world.cities || []).filter((c) => c.countryId === country.id);
    let cropSum = 0;
    for (const city of cities) cropSum += weatherModifiers(world, city).cropMod;
    const avgCrop = cities.length ? cropSum / cities.length : 0;
    const war = country.atWar ? 1 : 0;

    let growth = 0.00006
      + 0.00005 * (eff.economy - 1)
      + avgCrop * 0.00008
      + Math.min(1.2, country.tradeBonus || 0) * 0.00003
      - (country.warDamage || 0) * 0.0014
      - Math.max(0, (eco.unemployment || 0.05) - 0.05) * 0.0004
      - ((country.stability || 50) < 30 ? 0.0004 : 0);
    growth = clamp(growth, -0.003, 0.0012);
    eco.gdp = round(Math.max(0.5, eco.gdp * (1 + growth)), 2);

    const dailyRevenue = (eco.gdp * eco.taxRate) / 365;
    const dailySpend = (eco.gdp * (0.13 + eco.unemployment * 0.45 + (war ? 0.06 : 0) + (country.government === 'theocracy' ? 0.02 : 0))) / 365;
    eco.treasury = round(clamp(eco.treasury + dailyRevenue - dailySpend, -eco.gdp, eco.gdp), 2);

    const targetU = clamp(
      0.035
      + (1 - clamp(eff.economy, 0.5, 1.5)) * 0.03
      + Math.max(0, -avgCrop) * 0.05
      + (country.weatherSeverity || 0) * 0.03
      + (country.warDamage || 0) * 0.06
      - (country.government === 'democracy' ? 0.003 : 0),
      0.012, 0.58
    );
    eco.unemployment = round(clamp(eco.unemployment + (targetU - eco.unemployment) * 0.025 + (rand(world) - 0.5) * 0.0006, 0.01, 0.65), 4);

    const targetInf = clamp(
      0.018 + Math.max(0, growth) * 0.9 + (country.warDamage || 0) * 0.05 + (country.weatherSeverity || 0) * 0.02 + (eco.treasury < 0 ? 0.015 : 0),
      0.0, 0.25
    );
    eco.inflation = round(clamp(eco.inflation + (targetInf - eco.inflation) * 0.03 + (rand(world) - 0.5) * 0.0004, -0.02, 0.3), 4);

    const targetGini = clamp(0.29 + eco.unemployment * 0.35 + (country.warDamage || 0) * 0.1 - (eco.taxRate - 0.2) * 0.4, 0.2, 0.68);
    eco.gini = round(clamp(eco.gini + (targetGini - eco.gini) * 0.01, 0.18, 0.7), 3);

    eco.agriculture = round(clamp(eco.agriculture + growth * 120 + avgCrop * 0.05, 5, 100), 1);
    eco.industry = round(clamp(eco.industry + (eff.economy * 1.2 - 1) * 0.02 + 0.004, 5, 100), 1);
    eco.resources = round(clamp(eco.resources + (rand(world) - 0.5) * 0.02, 5, 100), 1);
    updateEconomyDerived(country);

    country.military = round(clamp((country.military || 20) + ((country.techLevel || 50) - 55) * 0.0008 + (country.atWar ? 0.004 : -0.0005), 3, 100), 2);
    country.warDamage = round(clamp((country.warDamage || 0) * 0.994, 0, 1), 4);

    const stTarget = clamp(
      66
      - eco.unemployment * 130
      - eco.gini * 45
      - Math.max(0, eco.inflation) * 180
      - (war ? 18 : 0)
      - (country.warDamage || 0) * 30
      + ((country.devotion || 40) - 40) * 0.08
      + (eco.treasury > 0 ? 4 : -8)
      + (country.government === 'dictatorship' ? -6 : country.government === 'democracy' ? 5 : country.government === 'monarchy' ? 1 : country.government === 'theocracy' ? -2 : 2),
      0, 100
    );
    country.stability = round(clamp(country.stability + (stTarget - country.stability) * 0.02 + (rand(world) - 0.5) * 0.15, 1, 100), 2);
  }
}

/* ── 30게임 일마다 정치 이벤트 ─────────────────────────────── */
export function politicsMonthTick(world) {
  for (const country of world.countries || []) {
    const leader = country.leaderId ? findHuman(world, country.leaderId) : null;
    if (!leader || !leader.alive) ensureLeader(world, country);

    /* 혁명 */
    if (country.stability < 24 && randChance(world, 0.14)) {
      const prevGov = country.government;
      const options = GOVERNMENT_KEYS.filter((g) => g !== prevGov);
      country.government = randPick(world, options);
      const oldLeader = country.leaderId ? findHuman(world, country.leaderId) : null;
      if (oldLeader) { oldLeader.isLeader = false; oldLeader.fame = Math.max(0, oldLeader.fame - 15); }
      const newLeader = ensureLeader(world, country, { silent: true });
      country.stability = clamp(country.stability + 28, 5, 100);
      country.economy.gdp = round(country.economy.gdp * 0.88, 2);
      country.population = Math.max(1000, Math.round(country.population * 0.992));
      country.warDamage = clamp((country.warDamage || 0) + 0.12, 0, 1);
      logEvent(world, {
        type: 'revolution',
        title: `${country.name} 혁명 발생 — ${GOVERNMENTS[prevGov].label} → ${GOVERNMENTS[country.government].label}`,
        text: `${country.name}에서 대규모 혁명이 일어나 정부 형태가 ${GOVERNMENTS[prevGov].label}에서 ${GOVERNMENTS[country.government].label}(으)로 바뀌었다. 새 지도자는 ${newLeader ? newLeader.name : '미정'}이다.`,
        countryId: country.id, humanId: newLeader ? newLeader.id : null, place: country.name, importance: 5
      });
      continue;
    }

    /* 개혁 */
    if (country.stability < 42 && randChance(world, 0.22)) {
      const delta = randChance(world, 0.5) ? 0.02 : -0.02;
      country.economy.taxRate = round(clamp(country.economy.taxRate + delta, 0.08, 0.42), 3);
      country.stability = clamp(country.stability + 5, 0, 100);
      logEvent(world, {
        type: 'country',
        title: `${country.name} 개혁 단행`,
        text: `${country.name} 정부가 세율을 ${(country.economy.taxRate * 100).toFixed(0)}%로 조정하며 사회 불안을 잠재우려 했다.`,
        countryId: country.id, place: country.name, importance: 2
      });
    }

    /* 선거 (민주주의·공화정) — 임기 도래 시 지도자 교체 */
    if ((country.government === 'democracy' || country.government === 'republic') && randChance(world, 0.018)) {
      const oldLeader = country.leaderId ? findHuman(world, country.leaderId) : null;
      if (oldLeader) { oldLeader.isLeader = false; oldLeader.fame = Math.max(10, oldLeader.fame - 8); }
      /* 기존 인물 대신 새 후보 우선 */
      const cap = capitalOf(world, country);
      let newLeader = null;
      const challengers = (world.humans || []).filter((h) => h.alive && h.countryId === country.id && h.id !== (oldLeader ? oldLeader.id : '') && h.age >= 25 && h.age < 80);
      if (challengers.length && randChance(world, 0.65)) {
        challengers.sort((a, b) => (b.intelligence + b.fame + b.personality.야망) - (a.intelligence + a.fame + a.personality.야망));
        newLeader = challengers[0];
        for (const h of world.humans || []) if (h.countryId === country.id && h.isLeader) h.isLeader = false;
        newLeader.isLeader = true; newLeader.job = '정치인'; newLeader.socialStatus = '지도자'; newLeader.fame = Math.max(newLeader.fame, 60);
        country.leaderId = newLeader.id;
        addMemory(newLeader, secondsToParts(world.clock.totalSeconds).year, `${country.name}의 지도자로 선출되었다`);
      } else if (cap) {
        newLeader = createNotableHuman(world, { cityId: cap.id, age: randInt(world, 38, 65), job: '정치인', isLeader: true, silent: true, createdBy: 'sim', force: true });
        if (newLeader) {
          for (const h of world.humans || []) if (h.countryId === country.id && h.isLeader && h.id !== newLeader.id) h.isLeader = false;
          country.leaderId = newLeader.id;
        }
      }
      if (newLeader) {
        logEvent(world, {
          type: 'country',
          title: `${country.name} 선거 — 새 지도자 ${newLeader.name}`,
          text: `${country.name}에서 선거가 치러져 ${newLeader.name}(${newLeader.age}세)이(가) 새 지도자로 당선되었다.`,
          countryId: country.id, humanId: newLeader.id, place: country.name, importance: 3
        });
      }
    }
  }
}

export function stepCivilization(world, gameSeconds) {
  world.simAcc = world.simAcc || {};
  world.simAcc.civilization = (world.simAcc.civilization || 0) + gameSeconds;
  let iterations = 0;
  while (world.simAcc.civilization >= SIM_INTERVALS.civilization && iterations < LIMITS.maxCatchupDays) {
    world.simAcc.civilization -= SIM_INTERVALS.civilization;
    economyDayTick(world);
    iterations++;
  }
  world.simAcc.politics = (world.simAcc.politics || 0) + gameSeconds;
  iterations = 0;
  while (world.simAcc.politics >= MONTH && iterations < 60) {
    world.simAcc.politics -= MONTH;
    politicsMonthTick(world);
    iterations++;
  }
}

export function governmentLabel(key) {
  return GOVERNMENTS[key] ? GOVERNMENTS[key].label : key;
}

export function setGovernment(world, countryId, govKey) {
  const c = findCountry(world, countryId);
  if (!c || !GOVERNMENTS[govKey]) return null;
  c.government = govKey;
  return c;
}
