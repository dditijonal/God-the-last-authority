/*
 * PHASE 4 — 신의 절대 권능 (전부 실제 시뮬레이션 데이터와 즉시 연결)
 *  창조: 인간 / 동물 / 식물 / 도시 / 국가 / 산맥 / 바다 / 강 / 섬
 *  삭제: 인간 / 동물 / 식물 / 건물 / 도시 / 국가 / 지형
 *  인간 개입: 축복 / 저주 / 부활 / 순간이동 / 나이·직업·능력·기억·성격·신념·종교·관계 변경
 *  자연 조작: 맑음/비/눈/폭풍/태풍/가뭄, 기온, 계절, 낮·밤(태양 경도)
 *  세계 조작: 시간 정지/가속(UI 하단), 스냅샷 저장/되돌리기, 중력 변경, 지형 변경(창조/삭제), 세계 초기화(별도)
 * 모든 개입은 world.stats.interventions, world.interventions, world.history, 신앙도(해석)에 반영됩니다.
 */
import {
  WEATHER_TYPES, SEASONS, GOVERNMENTS, GOVERNMENT_KEYS, JOBS, TALENTS,
  PERSONALITY_TRAITS, BELIEFS, LIMITS
} from '../config/constants.js';
import {
  ANIMAL_SPECIES, PLANT_SPECIES, TERRAIN_NAME_PARTS, RELIGION_NAMES
} from '../data/names.js';
import { rand, randInt, randFloat, randPick, randChance, clamp, round } from './rng.js';
import { secondsToParts } from './time.js';
import { logEvent } from './history.js';
import { interpolateGreatCircle, clampLat, normalizeLon, angularDistance } from './geo.js';
import { setWeather, setTemperatureOffset, setSeason, setDayNightAngle, getCityWeatherKey } from './climate.js';
import {
  createNotableHuman, findHuman, findCity, findCountry, addMemory, linkRelationship,
  killHuman, socialStatusFor
} from './humans.js';
import {
  createCityAt, createCountryAt, deleteCityById, deleteCountryById, capitalOf, nearestCity, addCity
} from './civilization.js';
import { interpretIntervention, createOrgForCountry, removeOrgForCountry, recomputeFaith } from './religion.js';
import { ensureRelationsForCountry } from './diplomacy.js';
import { snapshotWorld, restoreSnapshot } from './worldState.js';

/* ── 공통 기록 ────────────────────────────────────────────── */
function recordIntervention(world, opts) {
  const total = world.clock.totalSeconds;
  world.stats.interventions = (world.stats.interventions || 0) + 1;
  const entry = {
    id: world.stats.interventions,
    totalSeconds: total,
    type: opts.type,
    label: opts.label,
    targetId: opts.targetId || null,
    targetName: opts.targetName || '',
    detail: opts.detail || ''
  };
  world.interventions.push(entry);
  if (world.interventions.length > 150) world.interventions.shift();

  let interp = null;
  if (opts.faithIntent) {
    interp = interpretIntervention(world, {
      intent: opts.faithIntent,
      powerLabel: opts.label,
      targetName: opts.targetName || '세계',
      countryId: opts.countryId || null
    });
  }
  const hist = logEvent(world, {
    type: 'intervention',
    title: `${opts.label}${opts.targetName ? ' — ' + opts.targetName : ''}`,
    text: `${opts.detail || ''}${interp ? ' ' + interp.text : ''}`.trim(),
    cityId: opts.cityId || null,
    countryId: opts.countryId || null,
    humanId: opts.humanId || null,
    featureId: opts.featureId || null,
    place: opts.targetName || '전 세계',
    importance: opts.importance || 3
  });
  return { entry, interpretation: interp, history: hist };
}

function makeFeature(world, data) {
  if (world.features.length >= LIMITS.maxFeatures) return null;
  const feature = {
    id: 'f' + (world.meta.nextFeatureId++),
    type: data.type,
    name: data.name,
    icon: data.icon || '',
    lat: round(clampLat(data.lat), 4),
    lon: round(normalizeLon(data.lon), 4),
    radiusKm: data.radiusKm || 150,
    cityId: data.cityId || null,
    countryId: data.countryId || null,
    points: data.points || null,
    species: data.species || null,
    count: data.count || 1,
    origin: 'procedural',
    createdTotalSeconds: world.clock.totalSeconds
  };
  world.features.push(feature);
  world.stats.featuresCreated = (world.stats.featuresCreated || 0) + 1;
  return feature;
}

function spotNearCity(world, cityId, spread = 1.2) {
  const city = cityId ? findCity(world, cityId) : null;
  if (city) {
    return {
      lat: round(clampLat(city.lat + randFloat(world, -spread, spread)), 3),
      lon: round(normalizeLon(city.lon + randFloat(world, -spread, spread)), 3),
      cityId: city.id, countryId: city.countryId
    };
  }
  return { lat: round(randFloat(world, -60, 60), 3), lon: round(randFloat(world, -170, 170), 3), cityId: null, countryId: null };
}

/* ── 창조 ────────────────────────────────────────────────── */
export function powerCreateHuman(world, { cityId, name, age, gender, job } = {}) {
  const city = cityId ? findCity(world, cityId) : (world.cities[0] || null);
  if (!city) return { ok: false, message: '인간을 창조할 도시가 없습니다' };
  const human = createNotableHuman(world, {
    cityId: city.id, name, age: age !== undefined ? Number(age) : randInt(world, 18, 40),
    gender, job, force: true, createdBy: 'god', silent: true,
    memory: '신의 손길로 이 세계에 창조되었다'
  });
  if (!human) return { ok: false, message: '주요 인물 한도에 도달했습니다' };
  world.stats.humansCreated = (world.stats.humansCreated || 0) + 1;
  const rec = recordIntervention(world, {
    type: 'createHuman', label: '인간 창조', targetId: human.id, targetName: human.name,
    detail: `${city.name}에 ${human.name}(${human.gender === 'male' ? '남' : '여'}, ${human.age}세, ${human.job})이(가) 창조되었다.`,
    faithIntent: 'miracle', cityId: city.id, countryId: city.countryId, humanId: human.id
  });
  return { ok: true, message: `${human.name} 창조 완료`, human, rec, select: { kind: 'human', id: human.id } };
}

export function powerCreateAnimal(world, { cityId, lat, lon, species } = {}) {
  const sp = species || randPick(world, ANIMAL_SPECIES);
  const spot = (lat !== undefined && lon !== undefined)
    ? { lat: round(clampLat(lat), 3), lon: round(normalizeLon(lon), 3), cityId: cityId || null, countryId: cityId && findCity(world, cityId) ? findCity(world, cityId).countryId : null }
    : spotNearCity(world, cityId, 0.8);
  const feature = makeFeature(world, {
    type: 'animal', name: `${sp.name} 무리`, icon: sp.icon, lat: spot.lat, lon: spot.lon,
    cityId: spot.cityId, countryId: spot.countryId, species: sp.name, count: randInt(world, 6, 40), radiusKm: 120
  });
  if (!feature) return { ok: false, message: '지형/생물 한도에 도달했습니다' };
  const rec = recordIntervention(world, {
    type: 'createAnimal', label: '동물 창조', targetId: feature.id, targetName: feature.name,
    detail: `${sp.icon} ${sp.name} ${feature.count}마리가 새로운 서식지에 나타났다.`,
    faithIntent: 'miracle', cityId: spot.cityId, countryId: spot.countryId, featureId: feature.id
  });
  return { ok: true, message: `${sp.name} 창조 완료`, feature, rec };
}

export function powerCreatePlant(world, { cityId, lat, lon, species } = {}) {
  const sp = species || randPick(world, PLANT_SPECIES);
  const spot = (lat !== undefined && lon !== undefined)
    ? { lat: round(clampLat(lat), 3), lon: round(normalizeLon(lon), 3), cityId: cityId || null, countryId: cityId && findCity(world, cityId) ? findCity(world, cityId).countryId : null }
    : spotNearCity(world, cityId, 0.8);
  const feature = makeFeature(world, {
    type: 'plant', name: `${sp.name} 숲`, icon: sp.icon, lat: spot.lat, lon: spot.lon,
    cityId: spot.cityId, countryId: spot.countryId, species: sp.name, count: randInt(world, 20, 120), radiusKm: 90
  });
  if (!feature) return { ok: false, message: '지형/생물 한도에 도달했습니다' };
  const rec = recordIntervention(world, {
    type: 'createPlant', label: '식물 창조', targetId: feature.id, targetName: feature.name,
    detail: `${sp.icon} ${sp.name} ${feature.count}그루가 싹을 틔웠다.`,
    faithIntent: 'miracle', cityId: spot.cityId, countryId: spot.countryId, featureId: feature.id
  });
  return { ok: true, message: `${sp.name} 창조 완료`, feature, rec };
}

export function powerCreateCity(world, { lat, lon, name, countryId, population } = {}) {
  if (lat === undefined || lon === undefined) return { ok: false, message: '지구에서 위치를 선택하세요' };
  const res = createCityAt(world, { lat, lon, name: (name || '').trim() || undefined, countryId, population });
  world.stats.citiesCreated = (world.stats.citiesCreated || 0) + 1;
  const city = res.city;
  const country = res.country;
  let detail = `${city.name}이(가) ${country ? country.name + ' 영토에' : '무국적으로'} 창조되었다. (인구 ${city.population.toLocaleString()}명)`;
  if (res.newCountry) {
    detail = `${city.name}을(를) 수도로 하는 새 국가 ${country.name}이(가) 창조되었다. (인구 ${country.population.toLocaleString()}명)`;
    logEvent(world, {
      type: 'country', title: `국가 창조 — ${country.name}`,
      text: `${country.name}${country.flag}이(가) ${city.name}을(를) 수도로 세워졌다. 정부 형태: ${GOVERNMENTS[country.government].label}.`,
      countryId: country.id, cityId: city.id, place: country.name, importance: 4
    });
  }
  const rec = recordIntervention(world, {
    type: 'createCity', label: res.newCountry ? '도시·국가 창조' : '도시 창조', targetId: city.id, targetName: city.name,
    detail, faithIntent: 'miracle', cityId: city.id, countryId: country ? country.id : null
  });
  return { ok: true, message: `${city.name} 창조 완료`, city, country, newCountry: !!res.newCountry, rec, select: { kind: 'city', id: city.id } };
}

export function powerCreateCountry(world, { lat, lon, name, cityName, government } = {}) {
  if (lat === undefined || lon === undefined) return { ok: false, message: '지구에서 위치를 선택하세요' };
  const res = createCountryAt(world, {
    lat, lon, name: (name || '').trim() || undefined, cityName: (cityName || '').trim() || undefined, government
  });
  const { country, city, leader } = res;
  logEvent(world, {
    type: 'country', title: `국가 창조 — ${country.name}`,
    text: `${country.name}${country.flag}이(가) ${city.name}을(를) 수도로 세워졌다. 정부 형태: ${GOVERNMENTS[country.government].label}, 초대 지도자: ${leader ? leader.name : '미정'}.`,
    countryId: country.id, cityId: city.id, place: country.name, importance: 4
  });
  const rec = recordIntervention(world, {
    type: 'createCountry', label: '국가 창조', targetId: country.id, targetName: country.name,
    detail: `새 국가 ${country.name}이(가) 수도 ${city.name}과 함께 창조되었다. (인구 ${country.population.toLocaleString()}명)`,
    faithIntent: 'miracle', cityId: city.id, countryId: country.id
  });
  return { ok: true, message: `${country.name} 창조 완료`, country, city, leader, rec, select: { kind: 'country', id: country.id } };
}

export function powerCreateMountain(world, { lat, lon, name, cityId } = {}) {
  const spot = (lat !== undefined && lon !== undefined) ? { lat, lon, cityId: cityId || null } : spotNearCity(world, cityId, 0.5);
  const nm = (name || '').trim() || (randPick(world, TERRAIN_NAME_PARTS.mountain) + ' 산맥');
  const feature = makeFeature(world, {
    type: 'mountain', name: nm, icon: '⛰️', lat: spot.lat, lon: spot.lon,
    radiusKm: randInt(world, 120, 320), count: randInt(world, 3, 9), species: `해발 ${randInt(world, 1800, 6200)}m`,
    cityId: spot.cityId, countryId: spot.cityId && findCity(world, spot.cityId) ? findCity(world, spot.cityId).countryId : null
  });
  if (!feature) return { ok: false, message: '지형 한도에 도달했습니다' };
  const rec = recordIntervention(world, {
    type: 'createMountain', label: '산맥 창조', targetId: feature.id, targetName: feature.name,
    detail: `⛰️ ${feature.name}(${feature.species})이(가) 대지를 갈라 솟아올랐다.`,
    faithIntent: 'miracle', cityId: feature.cityId, countryId: feature.countryId, featureId: feature.id
  });
  return { ok: true, message: `${feature.name} 창조 완료`, feature, rec };
}

export function powerCreateSea(world, { lat, lon, name, cityId } = {}) {
  const spot = (lat !== undefined && lon !== undefined) ? { lat, lon, cityId: cityId || null } : spotNearCity(world, cityId, 0.7);
  const nm = (name || '').trim() || (randPick(world, TERRAIN_NAME_PARTS.sea) + ' 바다');
  const feature = makeFeature(world, {
    type: 'sea', name: nm, icon: '🌊', lat: spot.lat, lon: spot.lon, radiusKm: randInt(world, 250, 700),
    cityId: spot.cityId, countryId: spot.cityId && findCity(world, spot.cityId) ? findCity(world, spot.cityId).countryId : null
  });
  if (!feature) return { ok: false, message: '지형 한도에 도달했습니다' };
  if (feature.cityId) {
    const c = findCity(world, feature.cityId);
    if (c) c.weather = 'rain';
  }
  const rec = recordIntervention(world, {
    type: 'createSea', label: '바다 창조', targetId: feature.id, targetName: feature.name,
    detail: `🌊 거대한 ${feature.name}이(가) 육지를 삼키며 태어났다.`,
    faithIntent: 'miracle', cityId: feature.cityId, countryId: feature.countryId, featureId: feature.id
  });
  return { ok: true, message: `${feature.name} 창조 완료`, feature, rec };
}

export function powerCreateRiver(world, { lat, lon, from, to, name, cityId } = {}) {
  let p1, p2;
  if (from && to) {
    p1 = from; p2 = to;
  } else if (lat !== undefined && lon !== undefined) {
    const city = cityId ? findCity(world, cityId) : nearestCity(world, lat, lon)?.city;
    p1 = { lat, lon };
    p2 = { lat: clampLat(lat + randFloat(world, -1.8, 1.8)), lon: normalizeLon(lon + randFloat(world, -2.2, 2.2)) };
    if (city && randChance(world, 0.5)) p2 = { lat: city.lat, lon: city.lon };
  } else {
    const spot = spotNearCity(world, cityId, 0.6);
    p1 = { lat: spot.lat, lon: spot.lon };
    p2 = { lat: clampLat(spot.lat + randFloat(world, -2, 2)), lon: normalizeLon(spot.lon + randFloat(world, -2.5, 2.5)) };
  }
  const nm = (name || '').trim() || (randPick(world, TERRAIN_NAME_PARTS.river) + ' 강');
  const points = interpolateGreatCircle(p1.lat, p1.lon, p2.lat, p2.lon, 18);
  const feature = makeFeature(world, {
    type: 'river', name: nm, icon: '🏞️', lat: points[0].lat, lon: points[0].lon, radiusKm: 260,
    points, cityId: cityId || null,
    countryId: cityId && findCity(world, cityId) ? findCity(world, cityId).countryId : null
  });
  if (!feature) return { ok: false, message: '지형 한도에 도달했습니다' };
  const rec = recordIntervention(world, {
    type: 'createRiver', label: '강 창조', targetId: feature.id, targetName: feature.name,
    detail: `🏞️ ${feature.name}이(가) 대지를 가로질러 흐르기 시작했다.`,
    faithIntent: 'miracle', cityId: feature.cityId, countryId: feature.countryId, featureId: feature.id
  });
  return { ok: true, message: `${feature.name} 창조 완료`, feature, rec };
}

export function powerCreateIsland(world, { lat, lon, name, cityId } = {}) {
  const spot = (lat !== undefined && lon !== undefined) ? { lat, lon, cityId: cityId || null } : spotNearCity(world, cityId, 0.8);
  const nm = (name || '').trim() || (randPick(world, TERRAIN_NAME_PARTS.island) + ' 섬');
  const feature = makeFeature(world, {
    type: 'island', name: nm, icon: '🏝️', lat: spot.lat, lon: spot.lon, radiusKm: randInt(world, 90, 280),
    cityId: spot.cityId, countryId: spot.cityId && findCity(world, spot.cityId) ? findCity(world, spot.cityId).countryId : null
  });
  if (!feature) return { ok: false, message: '지형 한도에 도달했습니다' };
  const rec = recordIntervention(world, {
    type: 'createIsland', label: '섬 창조', targetId: feature.id, targetName: feature.name,
    detail: `🏝️ 푸른 바다 위에 ${feature.name}이(가) 솟아올랐다.`,
    faithIntent: 'miracle', cityId: feature.cityId, countryId: feature.countryId, featureId: feature.id
  });
  return { ok: true, message: `${feature.name} 창조 완료`, feature, rec };
}

/* ── 삭제 ────────────────────────────────────────────────── */
export function powerDeleteHuman(world, humanId) {
  const h = findHuman(world, humanId);
  if (!h) return { ok: false, message: '인간을 찾을 수 없습니다' };
  if (!h.alive) return { ok: false, message: '이미 사망한 인물입니다' };
  const name = h.name;
  const cityId = h.cityId;
  const countryId = h.countryId;
  killHuman(world, h, '신의 손끝에 의해 소멸');
  const rec = recordIntervention(world, {
    type: 'deleteHuman', label: '인간 삭제', targetId: h.id, targetName: name,
    detail: `${name}이(가) 신의 손끝에서 흔적도 없이 사라졌다.`,
    faithIntent: 'disaster', cityId, countryId, humanId: h.id
  });
  return { ok: true, message: `${name} 삭제 완료`, human: h, rec };
}

export function powerDeleteAnimal(world, { featureId, species, cityId } = {}) {
  return deleteFeatureFiltered(world, 'animal', { featureId, species, cityId }, '동물 삭제');
}

export function powerDeletePlant(world, { featureId, species, cityId } = {}) {
  return deleteFeatureFiltered(world, 'plant', { featureId, species, cityId }, '식물 삭제');
}

function deleteFeatureFiltered(world, type, filter, label) {
  let removed = [];
  if (filter.featureId) {
    const f = world.features.find((x) => x.id === filter.featureId && x.type === type);
    if (f) removed.push(f);
  } else {
    removed = world.features.filter((f) => f.type === type
      && (!filter.species || f.species === filter.species)
      && (!filter.cityId || f.cityId === filter.cityId));
  }
  if (!removed.length) return { ok: false, message: '삭제할 대상이 없습니다' };
  const ids = new Set(removed.map((f) => f.id));
  world.features = world.features.filter((f) => !ids.has(f.id));
  const rec = recordIntervention(world, {
    type: type === 'animal' ? 'deleteAnimal' : 'deletePlant', label,
    targetName: removed.length === 1 ? removed[0].name : `${removed[0].species || type} ${removed.length}개`,
    detail: `${removed.map((r) => r.name).slice(0, 4).join(', ')}${removed.length > 4 ? ' 외 ' + (removed.length - 4) + '개' : ''}이(가) 세상에서 사라졌다.`,
    faithIntent: 'disaster', cityId: removed[0].cityId, countryId: removed[0].countryId, featureId: removed[0].id
  });
  return { ok: true, message: `${removed.length}개 삭제 완료`, removed, rec };
}

export function powerDeleteBuilding(world, cityId) {
  const city = findCity(world, cityId);
  if (!city) return { ok: false, message: '도시를 찾을 수 없습니다' };
  if ((city.buildingCount || 0) <= 0) return { ok: false, message: `${city.name}에는 남은 건물이 없습니다` };
  city.buildingCount = Math.max(0, city.buildingCount - 1);
  const rec = recordIntervention(world, {
    type: 'deleteBuilding', label: '건물 삭제', targetId: city.id, targetName: city.name,
    detail: `${city.name}의 건물 하나가 무너져 내렸다. (남은 건물 ${city.buildingCount}개)`,
    faithIntent: 'disaster', cityId: city.id, countryId: city.countryId
  });
  return { ok: true, message: `${city.name} 건물 삭제 (남은 ${city.buildingCount}개)`, city, rec };
}

export function powerDeleteCity(world, cityId) {
  const city = findCity(world, cityId);
  if (!city) return { ok: false, message: '도시를 찾을 수 없습니다' };
  const name = city.name;
  const countryId = city.countryId;
  const pop = city.population;
  const res = deleteCityById(world, cityId);
  if (!res) return { ok: false, message: '도시 삭제 실패' };
  if (res.countryDeleted) {
    logEvent(world, {
      type: 'country', title: `${res.country.name} 멸망`,
      text: `마지막 도시 ${name}이(가) 사라지며 ${res.country.name}은(는) 역사 속으로 사라졌다.`,
      countryId: res.country.id, place: name, importance: 4
    });
  }
  const rec = recordIntervention(world, {
    type: 'deleteCity', label: '도시 삭제', targetId: cityId, targetName: name,
    detail: `${name}(인구 ${pop.toLocaleString()}명)이(가) 지도 위에서 사라졌다.${res.countryDeleted ? ' 국가도 함께 멸망했다.' : ''}`,
    faithIntent: 'disaster', cityId: null, countryId: res.countryDeleted ? res.country.id : countryId
  });
  return { ok: true, message: `${name} 삭제 완료${res.countryDeleted ? ' (국가 멸망)' : ''}`, rec, countryDeleted: res.countryDeleted };
}

export function powerDeleteCountry(world, countryId) {
  const country = findCountry(world, countryId);
  if (!country) return { ok: false, message: '국가를 찾을 수 없습니다' };
  const name = country.name;
  const cities = world.cities.filter((c) => c.countryId === countryId).map((c) => c.name);
  deleteCountryById(world, countryId);
  const rec = recordIntervention(world, {
    type: 'deleteCountry', label: '국가 삭제', targetId: countryId, targetName: name,
    detail: `${name}이(가) 역사에서 지워졌다. 도시(${cities.join(', ') || '없음'})는 무국적 도시가 되었다.`,
    faithIntent: 'disaster', countryId: null
  });
  return { ok: true, message: `${name} 삭제 완료`, rec };
}

export function powerDeleteFeature(world, featureId) {
  const f = world.features.find((x) => x.id === featureId);
  if (!f) return { ok: false, message: '지형/생물을 찾을 수 없습니다' };
  world.features = world.features.filter((x) => x.id !== featureId);
  const rec = recordIntervention(world, {
    type: 'deleteFeature', label: '지형 삭제', targetId: featureId, targetName: f.name,
    detail: `${f.icon || ''} ${f.name}이(가) 대지에서 지워졌다.`,
    faithIntent: 'disaster', cityId: f.cityId, countryId: f.countryId, featureId
  });
  return { ok: true, message: `${f.name} 삭제 완료`, rec };
}

/* ── 인간 개입 ────────────────────────────────────────────── */
function requireAlive(world, humanId) {
  const h = findHuman(world, humanId);
  if (!h) return { error: { ok: false, message: '인간을 찾을 수 없습니다' } };
  if (!h.alive) return { error: { ok: false, message: '사망한 인물입니다. 먼저 부활시켜 주세요.' }, human: h };
  return { human: h };
}

function currentYear(world) { return secondsToParts(world.clock.totalSeconds).year; }

export function powerBlessHuman(world, humanId) {
  const { human: h, error } = requireAlive(world, humanId);
  if (error) return error;
  h.health = clamp(round(h.health + 25, 1), 1, 100);
  h.wealth = Math.round(h.wealth * 1.5 + 500);
  h.intelligence = clamp(h.intelligence + 5, 1, 100);
  h.mood = clamp((h.mood || 50) + 20, 0, 100);
  h.fame = (h.fame || 0) + 12;
  h.belief = '신을 깊이 믿는다';
  if (!h.talents.length) h.talents.push(randPick(world, TALENTS));
  addMemory(h, currentYear(world), '신의 축복을 받아 삶이 풍요로워졌다');
  h.socialStatus = socialStatusFor(h.job, h.wealth, h.isLeader);
  const rec = recordIntervention(world, {
    type: 'blessHuman', label: '인간 축복', targetId: h.id, targetName: h.name,
    detail: `${h.name}의 건강이 회복되고 재산과 지혜가 크게 늘었다.`,
    faithIntent: 'miracle', cityId: h.cityId, countryId: h.countryId, humanId: h.id
  });
  return { ok: true, message: `${h.name} 축복 완료`, human: h, rec };
}

export function powerCurseHuman(world, humanId) {
  const { human: h, error } = requireAlive(world, humanId);
  if (error) return error;
  h.health = clamp(round(h.health - 30, 1), 3, 100);
  h.wealth = Math.round(h.wealth * 0.5);
  h.mood = clamp((h.mood || 50) - 25, 0, 100);
  h.fame = Math.max(0, (h.fame || 0) - 10);
  h.belief = '신을 두려워한다';
  addMemory(h, currentYear(world), '신의 저주를 받아 모든 것을 잃을 뻔했다');
  h.socialStatus = socialStatusFor(h.job, h.wealth, h.isLeader);
  const rec = recordIntervention(world, {
    type: 'curseHuman', label: '인간 저주', targetId: h.id, targetName: h.name,
    detail: `${h.name}에게 병고와 가난이 찾아왔다.`,
    faithIntent: 'disaster', cityId: h.cityId, countryId: h.countryId, humanId: h.id
  });
  return { ok: true, message: `${h.name} 저주 완료`, human: h, rec };
}

export function powerReviveHuman(world, humanId) {
  const h = findHuman(world, humanId);
  if (!h) return { ok: false, message: '인간을 찾을 수 없습니다' };
  if (h.alive) return { ok: false, message: '이미 살아 있습니다' };
  h.alive = true;
  h.health = 60;
  h.deathCause = null;
  h.deathTotalSeconds = null;
  h.mood = 70;
  h.belief = '신을 깊이 믿는다';
  addMemory(h, currentYear(world), '죽음에서 신의 손에 의해 부활했다');
  const rec = recordIntervention(world, {
    type: 'reviveHuman', label: '인간 부활', targetId: h.id, targetName: h.name,
    detail: `죽었던 ${h.name}이(가) 다시 숨을 쉬기 시작했다.`,
    faithIntent: 'miracle', cityId: h.cityId, countryId: h.countryId, humanId: h.id
  });
  return { ok: true, message: `${h.name} 부활 완료`, human: h, rec };
}

export function powerTeleportHuman(world, humanId, cityId) {
  const { human: h, error } = requireAlive(world, humanId);
  if (error) return error;
  const city = findCity(world, cityId);
  if (!city) return { ok: false, message: '목적지 도시를 찾을 수 없습니다' };
  const oldCity = findCity(world, h.cityId);
  if (h.isLeader && h.countryId) {
    const oldCountry = findCountry(world, h.countryId);
    if (oldCountry) { oldCountry.leaderId = null; }
    h.isLeader = false;
  }
  h.cityId = city.id;
  h.countryId = city.countryId || null;
  addMemory(h, currentYear(world), `신의 손에 이끌려 ${oldCity ? oldCity.name : '낯선 곳'}에서 ${city.name}(으)로 순간이동했다`);
  const rec = recordIntervention(world, {
    type: 'teleportHuman', label: '인간 순간이동', targetId: h.id, targetName: h.name,
    detail: `${h.name}이(가) 순간이동으로 ${city.name}에 나타났다.`,
    faithIntent: 'miracle', cityId: city.id, countryId: city.countryId, humanId: h.id
  });
  return { ok: true, message: `${h.name} → ${city.name} 이동 완료`, human: h, rec };
}

export function powerChangeAge(world, humanId, age) {
  const { human: h, error } = requireAlive(world, humanId);
  if (error) return error;
  const newAge = clamp(Math.round(Number(age)), 0, 120);
  if (!Number.isFinite(newAge)) return { ok: false, message: '나이 값이 올바르지 않습니다' };
  h.age = newAge;
  h.birthTotalSeconds = world.clock.totalSeconds - newAge * 365 * 86400;
  if (newAge >= 72 && h.job !== '정치인' && h.job !== '성직자') h.job = '은퇴자';
  else if (newAge < 18) h.job = newAge < 7 ? '어린이' : '학생';
  else if (h.job === '학생' || h.job === '어린이' || h.job === '은퇴자') h.job = randPick(world, JOBS);
  addMemory(h, currentYear(world), `신의 뜻으로 나이가 ${newAge}세가 되었다`);
  const rec = recordIntervention(world, {
    type: 'changeAge', label: '나이 변경', targetId: h.id, targetName: h.name,
    detail: `${h.name}의 나이가 ${newAge}세로 바뀌었다.`,
    faithIntent: 'miracle', cityId: h.cityId, countryId: h.countryId, humanId: h.id
  });
  return { ok: true, message: `${h.name} 나이 → ${newAge}세`, human: h, rec };
}

export function powerChangeJob(world, humanId, job) {
  const { human: h, error } = requireAlive(world, humanId);
  if (error) return error;
  const valid = JOBS.includes(job) || ['학생', '은퇴자'].includes(job);
  if (!valid) return { ok: false, message: '알 수 없는 직업입니다' };
  const oldJob = h.job;
  h.job = job;
  h.socialStatus = socialStatusFor(job, h.wealth, h.isLeader);
  addMemory(h, currentYear(world), `${oldJob}에서 ${job}(으)로 운명이 바뀌었다`);
  const rec = recordIntervention(world, {
    type: 'changeJob', label: '직업 변경', targetId: h.id, targetName: h.name,
    detail: `${h.name}의 직업이 ${oldJob}에서 ${job}(으)로 바뀌었다.`,
    faithIntent: 'miracle', cityId: h.cityId, countryId: h.countryId, humanId: h.id
  });
  return { ok: true, message: `${h.name} 직업 → ${job}`, human: h, rec };
}

export function powerChangeAbility(world, humanId, { intelligence, talent } = {}) {
  const { human: h, error } = requireAlive(world, humanId);
  if (error) return error;
  if (intelligence !== undefined) {
    const v = clamp(Math.round(Number(intelligence)), 1, 100);
    if (!Number.isFinite(v)) return { ok: false, message: '능력치가 올바르지 않습니다' };
    h.intelligence = v;
  } else {
    h.intelligence = clamp(h.intelligence + 10, 1, 100);
  }
  let added = null;
  if (talent && TALENTS.includes(talent)) {
    if (!h.talents.includes(talent)) { h.talents.push(talent); added = talent; }
    h.skills[talent] = clamp((h.skills[talent] || 20) + 30, 0, 100);
  }
  addMemory(h, currentYear(world), `신이 지혜와 재능을 불어넣어 주었다`);
  const rec = recordIntervention(world, {
    type: 'changeAbility', label: '능력 변경', targetId: h.id, targetName: h.name,
    detail: `${h.name}의 지능이 ${h.intelligence}로 변하고${added ? ' "' + added + '" 재능이 깃들었다' : ' 재능이 깊어졌다'}.`,
    faithIntent: 'miracle', cityId: h.cityId, countryId: h.countryId, humanId: h.id
  });
  return { ok: true, message: `${h.name} 능력 변경 완료`, human: h, rec };
}

export function powerChangeMemory(world, humanId, text, { erase = false } = {}) {
  const { human: h, error } = requireAlive(world, humanId);
  if (error) return error;
  if (erase) {
    h.memories = [];
    addMemory(h, currentYear(world), '기억이 모두 지워지고 새로 태어난 듯하다');
  } else {
    const t = (text || '').trim();
    if (!t) return { ok: false, message: '기억 내용을 입력하세요' };
    addMemory(h, currentYear(world), t);
  }
  const rec = recordIntervention(world, {
    type: 'changeMemory', label: '기억 변경', targetId: h.id, targetName: h.name,
    detail: erase ? `${h.name}의 기억이 모두 지워졌다.` : `${h.name}에게 새로운 기억 "${(text || '').trim()}"이(가) 심어졌다.`,
    faithIntent: 'miracle', cityId: h.cityId, countryId: h.countryId, humanId: h.id
  });
  return { ok: true, message: `${h.name} 기억 변경 완료`, human: h, rec };
}

export function powerChangePersonality(world, humanId, trait, value) {
  const { human: h, error } = requireAlive(world, humanId);
  if (error) return error;
  if (!PERSONALITY_TRAITS.includes(trait)) return { ok: false, message: '성격 항목이 올바르지 않습니다' };
  const v = clamp(Math.round(Number(value)), 0, 100);
  if (!Number.isFinite(v)) return { ok: false, message: '값이 올바르지 않습니다' };
  h.personality[trait] = v;
  addMemory(h, currentYear(world), `성격의 '${trait}'이(가) ${v}으로 변했다`);
  const rec = recordIntervention(world, {
    type: 'changePersonality', label: '성격 변경', targetId: h.id, targetName: h.name,
    detail: `${h.name}의 성격 '${trait}'이(가) ${v}으로 바뀌었다.`,
    faithIntent: 'miracle', cityId: h.cityId, countryId: h.countryId, humanId: h.id
  });
  return { ok: true, message: `${h.name} 성격 변경 완료`, human: h, rec };
}

export function powerChangeBelief(world, humanId, belief) {
  const { human: h, error } = requireAlive(world, humanId);
  if (error) return error;
  const b = (belief || '').trim();
  if (!b) return { ok: false, message: '신념을 선택하세요' };
  h.belief = b;
  if (b === '신을 깊이 믿는다' && h.countryId) {
    const c = findCountry(world, h.countryId);
    if (c) c.devotion = clamp(c.devotion + 1.5, 2, 99);
  }
  addMemory(h, currentYear(world), `신념이 "${b}"(으)로 바뀌었다`);
  const rec = recordIntervention(world, {
    type: 'changeBelief', label: '신념 변경', targetId: h.id, targetName: h.name,
    detail: `${h.name}의 신념이 "${b}"(으)로 바뀌었다.`,
    faithIntent: 'miracle', cityId: h.cityId, countryId: h.countryId, humanId: h.id
  });
  return { ok: true, message: `${h.name} 신념 변경 완료`, human: h, rec };
}

export function powerChangeReligion(world, humanId, religionName) {
  const { human: h, error } = requireAlive(world, humanId);
  if (error) return error;
  const r = (religionName || '').trim();
  if (!r) return { ok: false, message: '종교를 선택하세요' };
  h.religion = r;
  addMemory(h, currentYear(world), `종교를 "${r}"(으)로 바꾸었다`);
  const rec = recordIntervention(world, {
    type: 'changeReligion', label: '종교 변경', targetId: h.id, targetName: h.name,
    detail: `${h.name}의 종교가 "${r}"(으)로 바뀌었다.`,
    faithIntent: 'miracle', cityId: h.cityId, countryId: h.countryId, humanId: h.id
  });
  return { ok: true, message: `${h.name} 종교 변경 완료`, human: h, rec };
}

export function powerChangeRelationship(world, humanId, otherId, type = 'friend') {
  const { human: h, error } = requireAlive(world, humanId);
  if (error) return error;
  if (!otherId || otherId === humanId) return { ok: false, message: '상대 인물을 선택하세요' };
  const other = findHuman(world, otherId);
  if (!other) return { ok: false, message: '상대 인물을 찾을 수 없습니다' };
  let opinion;
  if (type === 'rival' || type === '적') { type = 'rival'; opinion = -randInt(world, 40, 80); }
  else if (type === '배우자') {
    opinion = 90;
    h.family.spouseId = other.id; other.family.spouseId = h.id;
    h.family.spouseName = other.name; other.family.spouseName = h.name;
  } else { type = 'friend'; opinion = randInt(world, 40, 80); }
  linkRelationship(world, h, other, type, opinion);
  addMemory(h, currentYear(world), `${other.name}과(와)의 관계가 "${type}"(으)로 바뀌었다`);
  const rec = recordIntervention(world, {
    type: 'changeRelationship', label: '관계 변경', targetId: h.id, targetName: h.name,
    detail: `${h.name}과 ${other.name}의 관계가 "${type}"(으)로 바뀌었다.`,
    faithIntent: 'miracle', cityId: h.cityId, countryId: h.countryId, humanId: h.id
  });
  return { ok: true, message: `${h.name} ↔ ${other.name} 관계 변경 완료`, human: h, other, rec };
}

/* ── 자연 조작 ───────────────────────────────────────────── */
export function powerSetWeather(world, target, weatherKey) {
  if (!WEATHER_TYPES[weatherKey]) return { ok: false, message: '알 수 없는 날씨입니다' };
  const changed = setWeather(world, target, weatherKey, { source: 'god' });
  if (!changed) return { ok: false, message: '대상 도시를 찾을 수 없습니다' };
  const w = WEATHER_TYPES[weatherKey];
  const city = target === 'global' ? null : findCity(world, target);
  const extreme = ['storm', 'typhoon', 'drought'].includes(weatherKey);
  const rec = recordIntervention(world, {
    type: 'setWeather', label: `날씨 조작 (${w.label})`, targetId: target, targetName: changed.name,
    detail: `${changed.name}의 날씨가 ${w.icon} ${w.label}(으)로 바뀌었다. (기온 보정 ${w.tempDelta >= 0 ? '+' : ''}${w.tempDelta}℃, 구름 ${Math.round(w.cloudDensity * 100)}%)`,
    faithIntent: extreme ? 'disaster' : 'miracle',
    cityId: city ? city.id : null, countryId: city ? city.countryId : null, importance: extreme ? 4 : 2
  });
  return { ok: true, message: `${changed.name} 날씨 → ${w.label}`, changed, rec };
}

export function powerSetTemperature(world, offset, { silentRecord = false } = {}) {
  const prev = world.earth.temperatureOffset;
  const v = setTemperatureOffset(world, Number(offset));
  if (silentRecord) return { ok: true, message: `기온 오프셋 ${v}℃`, value: v };
  if (v === prev) return { ok: true, message: `기온 오프셋 ${v}℃`, value: v, unchanged: true };
  const rec = recordIntervention(world, {
    type: 'setTemperature', label: '기온 조작', targetId: 'global', targetName: '전 세계',
    detail: `세계의 기온 보정이 ${prev >= 0 ? '+' : ''}${prev}℃에서 ${v >= 0 ? '+' : ''}${v}℃로 바뀌었다.`,
    faithIntent: v >= 0 ? 'miracle' : 'disaster', importance: 3
  });
  return { ok: true, message: `기온 오프셋 → ${v >= 0 ? '+' : ''}${v}℃`, value: v, rec };
}

export function powerSetSeason(world, seasonKey) {
  if (!setSeason(world, seasonKey)) return { ok: false, message: '알 수 없는 계절입니다' };
  const label = SEASONS[seasonKey].label;
  const rec = recordIntervention(world, {
    type: 'setSeason', label: '계절 전환', targetId: 'global', targetName: '전 세계',
    detail: `세계의 계절이 "${label}"(으)로 바뀌었다.`,
    faithIntent: 'miracle', importance: 3
  });
  return { ok: true, message: `계절 → ${label}`, rec };
}

export function powerSetDayNight(world, deg) {
  const lon = setDayNightAngle(world, Number(deg));
  const rec = recordIntervention(world, {
    type: 'setDayNight', label: '낮·밤 각도 조작', targetId: 'global', targetName: '태양',
    detail: `태양의 경도가 ${lon.toFixed(0)}°로 이동해 지구의 낮과 밤 경계가 바뀌었다.`,
    faithIntent: 'miracle', importance: 3
  });
  return { ok: true, message: `태양 경도 → ${lon.toFixed(0)}°`, value: lon, rec };
}

/* ── 세계 조작 ───────────────────────────────────────────── */
export function powerSetGravity(world, value) {
  const v = clamp(round(Number(value), 2), 0.5, 30);
  if (!Number.isFinite(v)) return { ok: false, message: '중력 값이 올바르지 않습니다' };
  const prev = world.earth.gravity;
  world.earth.gravity = v;
  if (Math.abs(prev - v) < 0.001) return { ok: true, message: `중력 ${v} m/s²`, value: v, unchanged: true };
  const effect = v > 15 ? '모든 생명체가 무거워져 건강과 출산율이 떨어집니다.' : v < 5 ? '몸이 가벼워져 점프가 높아지고 활동량이 늘어납니다.' : '평범한 중력입니다.';
  const rec = recordIntervention(world, {
    type: 'setGravity', label: '중력 변경', targetId: 'global', targetName: '지구',
    detail: `중력이 ${prev} m/s²에서 ${v} m/s²(으)로 바뀌었다. ${effect}`,
    faithIntent: 'miracle', importance: 3
  });
  return { ok: true, message: `중력 → ${v} m/s²`, value: v, rec };
}

export function powerSnapshot(world, label) {
  const snap = snapshotWorld(world, label || '');
  logEvent(world, {
    type: 'intervention', title: `스냅샷 저장 — ${snap.label}`,
    text: `${snap.dateLabel} 시점의 세계가 저장되었다. (${Math.round(snap.sizeBytes / 1024)}KB)`,
    place: '세계', importance: 1
  });
  return { ok: true, message: `스냅샷 저장 완료 (${snap.dateLabel})`, snapshot: snap };
}

export function powerRestoreSnapshot(world, snapshotId) {
  const res = restoreSnapshot(world, snapshotId);
  if (!res.ok) return res;
  logEvent(world, {
    type: 'intervention', title: `시간 되돌리기 — ${res.dateLabel}`,
    text: `세계가 "${res.label}" 시점으로 되돌아갔다. 그 이후의 역사는 다시 쓰이게 된다.`,
    place: '세계', importance: 5
  });
  return { ok: true, message: `${res.dateLabel} 시점으로 되돌렸습니다`, ...res };
}

export function powerDeleteSnapshot(world, snapshotId) {
  const before = world.snapshots.length;
  world.snapshots = world.snapshots.filter((s) => s.id !== snapshotId);
  return { ok: world.snapshots.length < before, message: before !== world.snapshots.length ? '스냅샷 삭제 완료' : '스냅샷을 찾을 수 없습니다' };
}

/* UI 드롭다운용 목록 */
export const WEATHER_KEYS_FOR_UI = Object.keys(WEATHER_TYPES);
export const GOVERNMENT_KEYS_FOR_UI = GOVERNMENT_KEYS;
export { BELIEFS, PERSONALITY_TRAITS, JOBS, TALENTS };
