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
  PERSONALITY_TRAITS, BELIEFS, LIMITS, SCIENCE_FIELDS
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
import { interpretIntervention, createOrgForCountry, removeOrgForCountry, recomputeFaith, shiftDevotion } from './religion.js';
import {
  ensureRelationsForCountry, getRelation, declareWar, makePeace, recomputeTradeBonuses,
  refreshAtWar, activeWars, relationKey, militaryPower
} from './diplomacy.js';
import { computeAverageLevel, eraForAverage, eraLabel } from './science.js';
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
    rememberFallenCountry(world, res.country, [city]);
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

function rememberFallenCountry(world, country, cityList) {
  if (!country) return;
  world.meta.fallenCountries = world.meta.fallenCountries || [];
  try {
    const copy = JSON.parse(JSON.stringify(country));
    copy.capitalName = cityList && cityList.length ? cityList[0].name : (country.name + ' 수도');
    delete copy.civilWar;
    world.meta.fallenCountries.push(copy);
    if (world.meta.fallenCountries.length > 10) world.meta.fallenCountries.shift();
  } catch (e) { /* ignore */ }
}

export function powerDeleteCountry(world, countryId) {
  const country = findCountry(world, countryId);
  if (!country) return { ok: false, message: '국가를 찾을 수 없습니다' };
  const name = country.name;
  const cityObjs = world.cities.filter((c) => c.countryId === countryId);
  const cities = cityObjs.map((c) => c.name);
  rememberFallenCountry(world, country, cityObjs);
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
  let reformed = false;
  if (h.specialRole && isCriminalRole(h.specialRole)) {
    /* 신의 축복 = 교화: 범죄자 특수 역할 해제 + 치안 회복 */
    addMemory(h, currentYear(world), '신의 축복을 받아 흉악한 마음이 씻기고 교화되었다');
    h.specialRole = '교화된 자';
    h.danger = 0;
    h.reformedFrom = '범죄자';
    h.job = '성직자';
    h.personality.자비심 = 85;
    const city = findCity(world, h.cityId);
    if (city) city.crime = Math.max(0, (city.crime || 0) - 15);
    reformed = true;
  }
  addMemory(h, currentYear(world), reformed ? '교화되어 새로운 삶을 시작했다' : '신의 축복을 받아 삶이 풍요로워졌다');
  h.socialStatus = socialStatusFor(h.job, h.wealth, h.isLeader);
  const rec = recordIntervention(world, {
    type: 'blessHuman', label: reformed ? '인간 축복 (교화)' : '인간 축복', targetId: h.id, targetName: h.name,
    detail: reformed
      ? `${h.name}이(가) 신의 축복으로 교화되어 범죄의 길을 벗어났다. 도시의 치안이 회복되고 있다.`
      : `${h.name}의 건강이 회복되고 재산과 지혜가 크게 늘었다.`,
    faithIntent: 'miracle', cityId: h.cityId, countryId: h.countryId, humanId: h.id
  });
  return { ok: true, message: reformed ? `${h.name} 교화 완료 — 범죄의 길에서 돌아섰습니다` : `${h.name} 축복 완료`, human: h, rec, reformed };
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


/* ════════════════════════════════════════════════════════════
   v2.0.0 — 신의 말씀 명령 · 대재난 · 전쟁 · 특수 인물 · 문명 조작
   (모든 효과는 실제 시뮬레이션 데이터·역사 기록·신앙도 해석에 반영)
   ════════════════════════════════════════════════════════════ */

export const CRIMINAL_ROLES = ['살인범', '연쇄살인범', '범죄자', '악당'];
export function isCriminalRole(role) {
  return CRIMINAL_ROLES.includes(role);
}

/* 대상 → 도시 목록 해석 (공용) */
export function targetCities(world, target, { limit = 0 } = {}) {
  if (!target) return [];
  let list = [];
  if (target.kind === 'global') {
    list = (world.cities || []).slice().sort((a, b) => (b.population || 0) - (a.population || 0));
  } else if (target.kind === 'city') {
    const c = findCity(world, target.id);
    if (c) list = [c];
  } else if (target.kind === 'country') {
    list = (world.cities || []).filter((c) => c.countryId === target.id);
  } else if (target.kind === 'human') {
    const h = findHuman(world, target.id);
    const c = h ? findCity(world, h.cityId) : null;
    if (c) list = [c];
  }
  return limit > 0 ? list.slice(0, limit) : list;
}

/* 대상 → 국가 목록 해석 */
export function targetCountries(world, target, { limit = 0 } = {}) {
  if (!target) return [];
  let list = [];
  if (target.kind === 'global') list = (world.countries || []).slice();
  else if (target.kind === 'country') { const c = findCountry(world, target.id); if (c) list = [c]; }
  else if (target.kind === 'city') { const c = findCity(world, target.id); const k = c && c.countryId ? findCountry(world, c.countryId) : null; if (k) list = [k]; }
  else if (target.kind === 'human') { const h = findHuman(world, target.id); const k = h && h.countryId ? findCountry(world, h.countryId) : null; if (k) list = [k]; }
  return limit > 0 ? list.slice(0, limit) : list;
}

/* 대상 → 인물 목록 해석 */
export function targetHumans(world, target, { aliveOnly = true, deadOnly = false, limit = 0 } = {}) {
  if (!target) return [];
  let list = [];
  if (target.kind === 'human') {
    const h = findHuman(world, target.id);
    if (h) list = [h];
  } else {
    const cityIds = new Set(targetCities(world, target).map((c) => c.id));
    list = (world.humans || []).filter((h) => cityIds.has(h.cityId));
  }
  if (aliveOnly) list = list.filter((h) => h.alive);
  if (deadOnly) list = list.filter((h) => !h.alive);
  list.sort((a, b) => (b.fame || 0) - (a.fame || 0));
  return limit > 0 ? list.slice(0, limit) : list;
}

/* ── 대재난 ─────────────────────────────────────────────── */
export const DISASTER_KINDS = {
  meteor:     { label: '운석 충돌', icon: '☄️', faithIntent: 'disaster', popLoss: 0.060, buildingLoss: 3, stability: -6, importance: 5, lethal: 0.45 },
  earthquake: { label: '대지진',   icon: '🌋', faithIntent: 'disaster', popLoss: 0.035, buildingLoss: 2, stability: -5, importance: 5, lethal: 0.30 },
  volcano:    { label: '화산 폭발', icon: '🌋', faithIntent: 'disaster', popLoss: 0.040, buildingLoss: 2, stability: -5, importance: 5, lethal: 0.30 },
  lightning:  { label: '낙뢰',      icon: '⚡', faithIntent: 'disaster', popLoss: 0.002, buildingLoss: 1, stability: -1, importance: 3, lethal: 0.08 },
  flood:      { label: '대홍수',    icon: '🌊', faithIntent: 'disaster', popLoss: 0.030, buildingLoss: 1, stability: -4, importance: 4, lethal: 0.15 },
  plague:     { label: '역병',      icon: '☣️', faithIntent: 'disaster', popLoss: 0.050, buildingLoss: 0, stability: -4, importance: 5, lethal: 0.25 },
  nuclear:    { label: '핵폭발',    icon: '💥', faithIntent: 'disaster', popLoss: 0.090, buildingLoss: 4, stability: -8, importance: 5, lethal: 0.50 }
};

export function powerDisaster(world, { kind = 'meteor', target = null, count = 1, global = false } = {}) {
  const spec = DISASTER_KINDS[kind];
  if (!spec) return { ok: false, message: '알 수 없는 재난입니다' };
  const isGlobal = global || (target && target.kind === 'global');
  const cities = isGlobal
    ? targetCities(world, { kind: 'global' }, { limit: Math.max(4, Math.min(8, Number(count) || 1) + 5) })
    : targetCities(world, target, { limit: 5 });
  if (!cities.length) return { ok: false, message: '재난을 내릴 도시를 찾을 수 없습니다' };

  const n = isGlobal ? cities.length : Math.max(1, Math.min(5, Number(count) || 1));
  const chosen = isGlobal ? cities : Array.from({ length: n }, (_, i) => cities[i % cities.length]);
  const severity = isGlobal ? 0.55 : 1;
  const vfx = [];
  const effects = [];
  let totalDead = 0;
  let totalBuildings = 0;
  const names = [];
  for (const city of chosen) {
    const dead = Math.max(1, Math.round((city.population || 0) * spec.popLoss * severity));
    city.population = Math.max(500, (city.population || 0) - dead);
    const country = city.countryId ? findCountry(world, city.countryId) : null;
    if (country) {
      country.population = Math.max(1000, country.population - dead);
      country.stability = clamp(round((country.stability || 50) + spec.stability * severity, 1), 1, 100);
      country.warDamage = clamp((country.warDamage || 0) + 0.03 * severity, 0, 1);
    }
    const bLoss = Math.min(city.buildingCount || 0, Math.round((spec.buildingLoss || 0) * (severity < 1 ? 1 : 1)));
    city.buildingCount = Math.max(0, (city.buildingCount || 0) - bLoss);
    totalBuildings += bLoss;
    city.crime = clamp((city.crime || 0) + 4 * severity, 0, 100);
    totalDead += dead;
    names.push(city.name);
    /* 주민·주요 인물 피해: 부상 + 일부 사망 */
    const residents = (world.humans || []).filter((h) => h.alive && h.cityId === city.id);
    for (const h of residents) h.health = clamp(round(h.health - 22 * severity, 1), 1, 100);
    if (residents.length && randChance(world, spec.lethal * severity)) {
      const victim = residents[Math.floor(rand(world) * residents.length)];
      killHuman(world, victim, `${spec.label}로 사망`);
    }
    const event = { type: kind, cityId: city.id, countryId: city.countryId || null, cityName: city.name, lat: city.lat, lon: city.lon, dead, buildingsLost: bLoss };
    effects.push(event);
    vfx.push({ type: kind, lat: city.lat, lon: city.lon, cityId: city.id, countryId: city.countryId || null, radius: kind === 'meteor' ? 0.07 : undefined });
  }
  const place = isGlobal ? '전 세계' : names.join(', ');
  const detail = isGlobal
    ? `${spec.icon} ${spec.label}이(가) 전 세계 ${chosen.length}개 도시를 강타했다. 사망 약 ${totalDead.toLocaleString()}명, 건물 ${totalBuildings}채 붕괴.`
    : `${spec.icon} ${place}에 ${spec.label}이(가) 덮쳤다. 사망 약 ${totalDead.toLocaleString()}명, 건물 ${totalBuildings}채 파괴, 도시가 공포에 휩싸였다.`;
  for (const ev of effects) {
    logEvent(world, {
      type: 'disaster',
      title: `${spec.icon} ${ev.cityName} — ${spec.label}`,
      text: `${ev.cityName}에 ${spec.label}이(가) 발생했다. 사망 약 ${ev.dead.toLocaleString()}명, 건물 ${ev.buildingsLost}채 피해.`,
      cityId: ev.cityId, countryId: ev.countryId, place: ev.cityName, importance: spec.importance
    });
  }
  const firstCountryId = effects[0] ? effects[0].countryId : null;
  const rec = recordIntervention(world, {
    type: `disaster_${kind}`, label: `대재난 (${spec.label})`, targetId: effects[0].cityId, targetName: place,
    detail, faithIntent: spec.faithIntent, cityId: effects[0].cityId, countryId: firstCountryId, importance: spec.importance
  });
  return {
    ok: true,
    message: `${detail}`,
    effects, vfx, rec, kind, dead: totalDead, buildingsLost: totalBuildings,
    select: effects.length === 1 ? { kind: 'city', id: effects[0].cityId } : null
  };
}

/* ── 인구 배율 조절 ─────────────────────────────────────── */
export function powerScalePopulation(world, target, factor, { reportName = '' } = {}) {
  const f = Number(factor);
  if (!Number.isFinite(f) || f <= 0) return { ok: false, message: '배율 값이 올바르지 않습니다' };
  const mul = clamp(f, 0.05, 100);
  const isGlobal = !target || target.kind === 'global';
  const cities = isGlobal ? (world.cities || []).slice() : targetCities(world, target);
  if (!cities.length) return { ok: false, message: '인구를 바꿀 도시를 찾을 수 없습니다' };
  let before = 0; let after = 0;
  const touched = new Set();
  for (const city of cities) {
    const b = city.population || 0;
    city.population = Math.max(500, Math.round(b * mul));
    before += b; after += city.population;
    if (city.countryId) touched.add(city.countryId);
  }
  if (isGlobal) {
    for (const c of world.countries || []) c.population = Math.max(1000, Math.round((c.population || 0) * mul));
  } else if (target.kind === 'country') {
    const c = findCountry(world, target.id);
    if (c) c.population = Math.max(1000, Math.round((c.population || 0) * mul));
  } else {
    for (const id of touched) {
      const c = findCountry(world, id);
      if (!c) continue;
      const citySum = (world.cities || []).filter((x) => x.countryId === c.id).reduce((s, x) => s + x.population, 0);
      c.population = Math.max(1000, citySum);
    }
  }
  for (const id of touched) shiftDevotion(world, id, 0); /* 교단 신도 수 즉시 갱신 */
  if (isGlobal) for (const c of world.countries || []) shiftDevotion(world, c.id, 0);
  const place = isGlobal ? '전 세계' : (reportName || cities[0].name);
  const detail = `${place}의 인구가 ${mul}배가 되었다. (${before.toLocaleString()}명 → ${after.toLocaleString()}명)`;
  const rec = recordIntervention(world, {
    type: 'scalePopulation', label: '인구 조절', targetId: isGlobal ? 'global' : (target.id || cities[0].id), targetName: place,
    detail, faithIntent: mul >= 1 ? 'miracle' : 'disaster', cityId: cities[0].id, countryId: cities[0].countryId || null, importance: 4
  });
  return { ok: true, message: `👥 ${detail}`, before, after, factor: mul, rec, select: !isGlobal && cities.length === 1 ? { kind: 'city', id: cities[0].id } : null };
}

/* ── 한 번에 여러 명 창조 (기록 1건) ─────────────────────── */
export function powerCreateHumanBulk(world, { cityId, count = 1, name, gender, job, specialRole = null } = {}) {
  const n = Math.max(1, Math.min(20, Math.round(Number(count) || 1)));
  const cities = cityId ? [findCity(world, cityId)].filter(Boolean) : (world.cities || []).slice(0, 1);
  if (!cities.length) return { ok: false, message: '인간을 창조할 도시가 없습니다' };
  const city = cities[0];
  const created = [];
  for (let i = 0; i < n; i++) {
    const h = createNotableHuman(world, {
      cityId: city.id, name: i === 0 ? name : undefined, age: randInt(world, 18, 42),
      gender, job, force: true, createdBy: 'god', silent: true,
      memory: '신의 손길로 이 세계에 창조되었다'
    });
    if (!h) break;
    created.push(h);
    world.stats.humansCreated = (world.stats.humansCreated || 0) + 1;
  }
  if (!created.length) return { ok: false, message: '주요 인물 한도에 도달해 창조하지 못했습니다' };
  const names = created.map((h) => h.name);
  const detail = `${city.name}에 ${created.length}명의 인간이 창조되었다: ${names.slice(0, 5).join(', ')}${names.length > 5 ? ' 외 ' + (names.length - 5) + '명' : ''}.`;
  logEvent(world, {
    type: 'creation', title: `인간 ${created.length}명 창조 — ${city.name}`, text: detail,
    cityId: city.id, countryId: city.countryId || null, humanIds: created.map((h) => h.id), place: city.name, importance: 3
  });
  const rec = recordIntervention(world, {
    type: 'createHumanBulk', label: '인간 창조', targetId: city.id, targetName: city.name,
    detail, faithIntent: 'miracle', cityId: city.id, countryId: city.countryId || null, humanId: created[0].id
  });
  return {
    ok: true,
    message: `👤 ${city.name}에 ${created.length}명을 창조했습니다${created.length < n ? ` (한도로 ${n}명 중 ${created.length}명)` : ''}.`,
    humans: created, count: created.length, requested: n, rec,
    select: { kind: 'human', id: created[0].id }, city
  };
}

/* ── 신앙 고양 ─────────────────────────────────────────── */
export function powerBoostFaith(world, target, delta = 10) {
  const countries = targetCountries(world, target || { kind: 'global' });
  if (!countries.length) return { ok: false, message: '대상 국가를 찾을 수 없습니다' };
  const d = clamp(Number(delta) || 10, -50, 50);
  const isGlobal = !target || target.kind === 'global';
  if (isGlobal) shiftDevotion(world, null, d, { global: true });
  else for (const c of countries) shiftDevotion(world, c.id, d);
  const place = isGlobal ? '전 세계' : countries.map((c) => c.name).join(', ');
  const detail = `${place}의 신앙도가 ${d >= 0 ? '+' : ''}${d} 변했다. (세계 신앙도 ${world.religion.faith})`;
  const rec = recordIntervention(world, {
    type: 'boostFaith', label: '신앙 고양', targetId: isGlobal ? 'global' : countries[0].id, targetName: place,
    detail, faithIntent: d >= 0 ? 'miracle' : 'disaster', countryId: countries[0].id, importance: 3
  });
  return { ok: true, message: `🙏 ${detail}`, rec, faith: world.religion.faith, countries: countries.map((c) => c.id) };
}

/* ── 과학 발전 ─────────────────────────────────────────── */
export function powerAdvanceScience(world, { amount = 5, fieldId = null } = {}) {
  const s = world.science;
  if (!s || !s.fields) return { ok: false, message: '과학 데이터가 없습니다' };
  const gain = clamp(Number(amount) || 5, 0.5, 30);
  const fields = fieldId
    ? [s.fields[fieldId]].filter(Boolean)
    : SCIENCE_FIELDS.map((f) => s.fields[f.id]).filter(Boolean);
  if (!fields.length) return { ok: false, message: '알 수 없는 과학 분야입니다' };
  for (const field of fields) {
    field.level = round(clamp((field.level || 0) + gain, 0, 100), 2);
    field.milestone = Math.max(field.milestone || 0, Math.floor(field.level / 5));
  }
  const prevAvg = s.avgLevel;
  const avg = computeAverageLevel(s);
  s.avgLevel = avg;
  const newEra = eraForAverage(avg);
  let eraChanged = null;
  if (newEra !== s.era) {
    const oldEra = s.era;
    s.era = newEra;
    s.lastEraChange = world.clock.totalSeconds;
    eraChanged = { from: oldEra, to: newEra };
    logEvent(world, {
      type: 'milestone', title: `시대 전환: ${eraLabel(oldEra)} → ${eraLabel(newEra)}`,
      text: `신의 계시로 과학이 도약해 세계가 ${eraLabel(newEra)}에 진입했다. (평균 ${avg})`,
      place: '전 세계', importance: 5
    });
  }
  for (const c of world.countries || []) {
    c.techLevel = round(clamp(avg + (c.techOffset || 0), 0, 100), 1);
    c.techEra = s.era;
  }
  const fieldLabel = fieldId ? (SCIENCE_FIELDS.find((f) => f.id === fieldId) || {}).label : '전 분야';
  const detail = `${fieldLabel} 연구 수준이 +${gain} 상승했다. 세계 평균 ${prevAvg} → ${avg} (${eraLabel(s.era)}${eraChanged ? ' · 시대 전환!' : ''})`;
  const rec = recordIntervention(world, {
    type: 'advanceScience', label: '과학 발전', targetId: 'science', targetName: '전 세계',
    detail, faithIntent: 'miracle', importance: 3
  });
  return { ok: true, message: `🔬 ${detail}`, rec, avgLevel: avg, era: s.era, eraChanged };
}

/* ── 혁명 ─────────────────────────────────────────────── */
export function powerRevolution(world, countryId) {
  const c = findCountry(world, countryId);
  if (!c) return { ok: false, message: '혁명을 일으킬 국가를 찾을 수 없습니다' };
  const govs = GOVERNMENT_KEYS.filter((g) => g !== c.government && g !== 'council');
  const newGov = randPick(world, govs);
  const oldGov = c.government;
  c.government = newGov;
  c.stability = clamp(round((c.stability || 50) * 0.5 + 10, 1), 1, 100);
  c.economy.gdp = round(c.economy.gdp * 0.94, 2);
  const detail = `${c.name}에서 혁명이 일어나 ${GOVERNMENTS[oldGov].label} 정부가 무너지고 ${GOVERNMENTS[newGov].label} 정부가 들어섰다. 국내가 혼란에 빠졌다.`;
  logEvent(world, {
    type: 'revolution', title: `혁명 — ${c.name}: ${GOVERNMENTS[oldGov].label} → ${GOVERNMENTS[newGov].label}`,
    text: detail, countryId: c.id, place: c.name, importance: 5
  });
  const rec = recordIntervention(world, {
    type: 'revolution', label: '혁명 일으키기', targetId: c.id, targetName: c.name,
    detail, faithIntent: 'disaster', countryId: c.id, importance: 5
  });
  return { ok: true, message: `🔥 ${detail}`, rec, country: c, from: oldGov, to: newGov };
}

/* ── 번영 (부자로) ─────────────────────────────────────── */
export function powerProsper(world, target) {
  const countries = targetCountries(world, target || { kind: 'global' });
  if (!countries.length) return { ok: false, message: '대상 국가를 찾을 수 없습니다' };
  const isGlobal = !target || target.kind === 'global';
  let humans = 0;
  const cityIds = new Set(targetCities(world, target || { kind: 'global' }).map((c) => c.id));
  for (const c of countries) {
    c.economy.gdp = round(c.economy.gdp * 1.15, 2);
    c.economy.treasury = round(c.economy.treasury * 1.2 + c.economy.gdp * 0.05, 2);
    c.stability = clamp(round((c.stability || 50) + 3, 1), 1, 100);
    if (c.economy) c.economy.gdpPerCapita = Math.round((c.economy.gdp * 1e9) / Math.max(1, c.population));
  }
  for (const h of world.humans || []) {
    if (!h.alive || !cityIds.has(h.cityId)) continue;
    h.wealth = Math.round(h.wealth * 1.25 + 300);
    h.mood = clamp((h.mood || 50) + 8, 0, 100);
    humans++;
  }
  const place = isGlobal ? '전 세계' : countries.map((c) => c.name).join(', ');
  const detail = `${place}에 황금빛 번영이 내렸다. 국가 GDP +15%, 국고 +20%, 주요 인물 재산 +25%.`;
  const rec = recordIntervention(world, {
    type: 'prosper', label: '황금빛 번영', targetId: isGlobal ? 'global' : countries[0].id, targetName: place,
    detail, faithIntent: 'miracle', countryId: countries[0].id, importance: 4
  });
  return { ok: true, message: `💰 ${detail}`, rec, countries: countries.map((c) => c.id) };
}

/* ── 전 세계 축복 ─────────────────────────────────────── */
export function powerBlessAll(world) {
  let count = 0;
  for (const h of world.humans || []) {
    if (!h.alive) continue;
    h.health = clamp(round(h.health + 15, 1), 1, 100);
    h.wealth = Math.round(h.wealth * 1.2 + 100);
    h.mood = clamp((h.mood || 50) + 10, 0, 100);
    h.intelligence = clamp(h.intelligence + 1, 1, 100);
    count++;
  }
  for (const c of world.countries || []) {
    c.stability = clamp(round((c.stability || 50) + 3, 1), 1, 100);
    c.devotion = clamp(round((c.devotion || 40) + 2, 1), 2, 99);
  }
  for (const c of world.countries || []) shiftDevotion(world, c.id, 0);
  recomputeFaith(world);
  const detail = `전 세계의 ${count}명 주요 인물이 축복을 받았다. 건강·행복·재산·지혜가 늘고 신앙이 깊어졌다.`;
  const rec = recordIntervention(world, {
    type: 'blessAll', label: '전 세계 축복', targetId: 'global', targetName: '전 세계',
    detail, faithIntent: 'miracle', importance: 5
  });
  return { ok: true, message: `🌟 ${detail}`, rec, count };
}

/* ── 외교: 전쟁 · 동맹 · 무역 · 평화 · 세계대전 · 내전 ── */
function pickMajorPair(world, { excludeAllied = false } = {}) {
  const list = (world.countries || []).slice().sort((a, b) => militaryPower(world, b) - militaryPower(world, a));
  for (let i = 0; i < list.length; i++) {
    for (let j = i + 1; j < list.length; j++) {
      const a = list[i]; const b = list[j];
      const rel = getRelation(world, a.id, b.id);
      if (!rel || rel.status === 'war') continue;
      if (excludeAllied && rel.status === 'alliance') continue;
      return [a, b];
    }
  }
  return null;
}

export function powerDeclareWar(world, aId, bId, { reason = '신의 말씀으로 분쟁이 폭발했다.' } = {}) {
  const a = findCountry(world, aId);
  const b = findCountry(world, bId);
  if (!a || !b) return { ok: false, message: '전쟁 상대 국가를 찾을 수 없습니다' };
  if (aId === bId) return { ok: false, message: '같은 국가끼리는 전쟁할 수 없습니다' };
  const rel = getRelation(world, aId, bId);
  if (!rel) return { ok: false, message: '두 국가의 외교 관계가 없습니다' };
  if (rel.status === 'war') return { ok: false, message: `${a.name}과(와) ${b.name}은(는) 이미 전쟁 중입니다` };
  declareWar(world, aId, bId, { reason });
  const detail = `${a.name}이(가) ${b.name}에 전쟁을 선포했다. ${reason}`;
  const rec = recordIntervention(world, {
    type: 'declareWar', label: '전쟁 선포', targetId: a.id, targetName: `${a.name} · ${b.name}`,
    detail, faithIntent: 'disaster', countryId: a.id, cityId: a.capitalCityId || null, importance: 5
  });
  return { ok: true, message: `⚔️ ${a.name}과(와) ${b.name}이(가) 전쟁을 시작했습니다! 지구 위에 붉은 포격 궤적이 펼쳐집니다.`, a, b, rel, rec, warPair: { a: aId, b: bId } };
}

/* 두 나라 지정 없이 '전쟁 발발' */
export function powerWarOutbreak(world, { aId = null, bId = null, reason = '' } = {}) {
  if (aId && bId) return powerDeclareWar(world, aId, bId, { reason: reason || '신의 말씀으로 두 나라가 충돌했다.' });
  const pair = pickMajorPair(world, { excludeAllied: true }) || pickMajorPair(world, {});
  if (!pair) return { ok: false, message: '전쟁을 일으킬 수 있는 두 국가가 없습니다' };
  const out = powerDeclareWar(world, pair[0].id, pair[1].id, { reason: reason || '오랜 긴장이 폭발해 주요 강대국 간 전쟁이 발발했다.' });
  if (out.ok) out.message = `⚔️ 전쟁 발발! ${out.a.name}과(와) ${out.b.name}이(가) 충돌했습니다.`;
  return out;
}

export function powerWorldWar(world) {
  const list = (world.countries || []).slice().sort((a, b) => militaryPower(world, b) - militaryPower(world, a)).slice(0, 6);
  if (list.length < 4) return { ok: false, message: '세계대전을 벌이기엔 국가가 너무 적습니다' };
  const factionA = [list[0], list[2], list[4]].filter(Boolean);
  const factionB = [list[1], list[3], list[5]].filter(Boolean);
  const pairs = [];
  for (const a of factionA) {
    for (const b of factionB) {
      const rel = getRelation(world, a.id, b.id);
      if (rel && rel.status !== 'war') {
        declareWar(world, a.id, b.id, { reason: '세계대전 발발 — 대립하는 두 진영이 전면전에 돌입했다.', silent: true });
        pairs.push({ a: a.id, b: b.id });
      } else if (rel && rel.status === 'war') {
        pairs.push({ a: a.id, b: b.id });
      }
    }
  }
  if (!pairs.length) return { ok: false, message: '이미 모든 주요 국가가 전쟁 중입니다' };
  const names = list.map((c) => c.name).join(', ');
  const detail = `세계대전이 발발했다! ${names} 등 ${list.length}개 강대국이 두 진영으로 갈라져 ${pairs.length}개 전선에서 교전을 시작했다.`;
  logEvent(world, { type: 'war', title: '🌍 세계대전 발발', text: detail, place: '전 세계', importance: 5 });
  const rec = recordIntervention(world, {
    type: 'worldWar', label: '세계대전 발발', targetId: 'global', targetName: '전 세계',
    detail, faithIntent: 'disaster', importance: 5
  });
  return { ok: true, message: `🌍 ${detail}`, pairs, countries: list.map((c) => c.id), rec };
}

export function powerCivilWar(world, countryId = null) {
  let c = countryId ? findCountry(world, countryId) : null;
  if (!c) {
    const list = (world.countries || []).slice().sort((a, b) => (a.stability || 50) - (b.stability || 50));
    c = list[0] || null;
  }
  if (!c) return { ok: false, message: '내전이 일어날 국가가 없습니다' };
  if (c.civilWar) return { ok: false, message: `${c.name}은(는) 이미 내전 중입니다` };
  c.civilWar = { startedTotal: world.clock.totalSeconds, months: 0, casualties: 0 };
  const dead = Math.max(100, Math.round(c.population * 0.015));
  c.population = Math.max(1000, c.population - dead);
  c.stability = clamp(round((c.stability || 50) - 20, 1), 1, 100);
  c.economy.gdp = round(c.economy.gdp * 0.9, 2);
  c.warDamage = clamp((c.warDamage || 0) + 0.2, 0, 1);
  /* 반란 지도자(혁명가) 등장 */
  const cap = capitalOf(world, c);
  let rebel = null;
  if (cap) {
    const rb = powerSpawnSpecial(world, { role: '혁명가', cityId: cap.id, silent: true });
    rebel = rb.ok ? rb.human : null;
  }
  const detail = `${c.name}에서 내전이 발발했다! 정부군과 반란군이 충돌하며 ${dead.toLocaleString()}명의 희생자가 발생했다.${rebel ? ` 반란 지도자 ${rebel.name}이(가) 등장했다.` : ''}`;
  logEvent(world, { type: 'war', title: `🔥 ${c.name} 내전 발발`, text: detail, countryId: c.id, place: c.name, importance: 5 });
  const rec = recordIntervention(world, {
    type: 'civilWar', label: '내전 발발', targetId: c.id, targetName: c.name,
    detail, faithIntent: 'disaster', countryId: c.id, importance: 5
  });
  return { ok: true, message: `🔥 ${detail}`, country: c, rebel, rec };
}

export function powerMakeAlliance(world, aId, bId) {
  const a = findCountry(world, aId); const b = findCountry(world, bId);
  if (!a || !b || aId === bId) return { ok: false, message: '동맹을 맺을 두 국가를 찾을 수 없습니다' };
  const rel = getRelation(world, aId, bId);
  if (!rel) return { ok: false, message: '외교 관계가 없습니다' };
  if (rel.status === 'war') return { ok: false, message: '전쟁 중인 국가끼리는 먼저 평화를 맺어야 합니다' };
  const prev = rel.status;
  rel.status = 'alliance'; rel.since = world.clock.totalSeconds; rel.opinion = clamp(rel.opinion + 30, -100, 100);
  recomputeTradeBonuses(world); refreshAtWar(world);
  const detail = `${a.name}과(와) ${b.name}이(가) 군사 동맹을 맺었다.`;
  logEvent(world, { type: 'diplomacy', title: `${a.name} · ${b.name} 동맹 체결`, text: detail, countryId: a.id, place: `${a.name} · ${b.name}`, importance: 4 });
  const rec = recordIntervention(world, {
    type: 'makeAlliance', label: '동맹 체결', targetId: a.id, targetName: `${a.name} · ${b.name}`,
    detail, faithIntent: 'miracle', countryId: a.id, importance: 4
  });
  return { ok: true, message: `🤝 ${detail}`, a, b, prev, rec };
}

export function powerTradeAgreement(world, aId, bId) {
  const a = findCountry(world, aId); const b = findCountry(world, bId);
  if (!a || !b || aId === bId) return { ok: false, message: '무역 협정을 맺을 두 국가를 찾을 수 없습니다' };
  const rel = getRelation(world, aId, bId);
  if (!rel) return { ok: false, message: '외교 관계가 없습니다' };
  if (rel.status === 'war') return { ok: false, message: '전쟁 중인 국가와는 무역 협정을 맺을 수 없습니다' };
  if (rel.status === 'alliance') return { ok: true, message: `${a.name}과(와) ${b.name}은(는) 이미 동맹입니다`, a, b, rel, unchanged: true };
  rel.status = 'trade'; rel.since = world.clock.totalSeconds; rel.opinion = clamp(rel.opinion + 15, -100, 100);
  recomputeTradeBonuses(world); refreshAtWar(world);
  const detail = `${a.name}과(와) ${b.name}이(가) 무역 협정을 체결해 교역이 늘어났다.`;
  logEvent(world, { type: 'diplomacy', title: `${a.name} · ${b.name} 무역 협정 체결`, text: detail, countryId: a.id, place: `${a.name} · ${b.name}`, importance: 3 });
  const rec = recordIntervention(world, {
    type: 'tradeAgreement', label: '무역 협정', targetId: a.id, targetName: `${a.name} · ${b.name}`,
    detail, faithIntent: 'miracle', countryId: a.id, importance: 3
  });
  return { ok: true, message: `📦 ${detail}`, a, b, rel, rec };
}

export function powerMakePeace(world, aId, bId) {
  const a = findCountry(world, aId); const b = findCountry(world, bId);
  if (!a || !b || aId === bId) return { ok: false, message: '평화를 맺을 두 국가를 찾을 수 없습니다' };
  const rel = getRelation(world, aId, bId);
  if (!rel) return { ok: false, message: '외교 관계가 없습니다' };
  if (rel.status === 'peace' || rel.status === 'alliance' || rel.status === 'trade') {
    return { ok: true, message: `${a.name}과(와) ${b.name}은(는) 이미 평화 상태입니다`, a, b, rel, unchanged: true };
  }
  const wasWar = rel.status === 'war';
  const out = makePeace(world, aId, bId, {});
  const detail = `${a.name}과(와) ${b.name}이(가) ${wasWar ? '평화 협정을 맺어 전쟁을 끝냈다' : '휴전에 합의했다'}.`;
  const rec = recordIntervention(world, {
    type: 'makePeace', label: '평화 협정', targetId: a.id, targetName: `${a.name} · ${b.name}`,
    detail, faithIntent: 'miracle', countryId: a.id, importance: 4
  });
  return { ok: true, message: `🕊️ ${detail}`, a, b, rel: out, rec };
}

/* 전 세계 평화/휴전 (+ 동맹 옵션) */
export function powerWorldPeace(world, { alliance = false, clearWeather = false } = {}) {
  const wars = activeWars(world);
  let ended = 0;
  for (const rel of wars) {
    const out = makePeace(world, rel.a, rel.b, { silent: true });
    if (out) ended++;
  }
  let calmed = 0; let allied = 0;
  for (const key of Object.keys(world.diplomacy.relations || {})) {
    const rel = world.diplomacy.relations[key];
    if (!rel) continue;
    if (rel.status === 'hostile') { rel.status = 'peace'; rel.opinion = Math.max(rel.opinion, 10); rel.since = world.clock.totalSeconds; calmed++; }
    if (alliance) {
      if (rel.status !== 'alliance') { rel.status = 'alliance'; allied++; }
      rel.opinion = Math.max(rel.opinion, 65);
      rel.since = world.clock.totalSeconds;
    } else if (rel.status !== 'war') {
      rel.opinion = clamp(rel.opinion + 12, -100, 100);
    }
  }
  /* 내전도 종결 */
  let civilEnded = 0;
  for (const c of world.countries || []) {
    if (c.civilWar) { c.civilWar = null; c.stability = clamp((c.stability || 30) + 15, 1, 100); civilEnded++; }
  }
  let clearedWeather = 0;
  if (clearWeather) {
    world.weather.global = 'clear';
    for (const city of world.cities || []) { if (city.weather !== 'clear') { city.weather = 'clear'; clearedWeather++; } }
  }
  recomputeTradeBonuses(world);
  refreshAtWar(world);
  const detail = alliance
    ? `전 세계 휴전이 선언되고 ${allied}쌍의 국가가 동맹을 맺었다. 전쟁 ${ended}건과 내전 ${civilEnded}건이 종결되었다.${clearWeather ? ' 하늘도 맑게 개었다.' : ''}`
    : `전 세계 휴전! 진행 중이던 전쟁 ${ended}건${civilEnded ? `과 내전 ${civilEnded}건` : ''}이 종결되고 적대 관계 ${calmed}쌍이 평화로 돌아섰다.${clearWeather ? ' 하늘도 맑게 개었다.' : ''}`;
  logEvent(world, {
    type: 'diplomacy', title: alliance ? '🕊️ 세계 동맹 성립' : '🕊️ 전 세계 평화 선언', text: detail, place: '전 세계', importance: 5
  });
  const rec = recordIntervention(world, {
    type: alliance ? 'worldAlliance' : 'worldPeace', label: alliance ? '세계 동맹' : '전 세계 평화', targetId: 'global', targetName: '전 세계',
    detail, faithIntent: 'miracle', importance: 5
  });
  return { ok: true, message: `🕊️ ${detail}`, ended, allied, calmed, civilEnded, clearedWeather, rec };
}

/* ── 특수 인물 스폰 ────────────────────────────────────── */
export const SPECIAL_ROLES = {
  '살인범': {
    aliases: ['살인범', '연쇄살인범', '살인마', '범죄자', '악당', '사이코패스'],
    job: '범죄자', icon: '🔪', danger: 85, fame: 20, health: 95, intelligence: 72,
    personality: { 야망: 88, 친화성: 8, 신경성: 80, 개방성: 40, 성실성: 25, 외향성: 45, 자비심: 4, 호기심: 55 },
    talents: ['전투', '설득'], belief: '권력을 믿는다', lifeGoal: '세상을 혼란에 빠뜨리기',
    faithIntent: 'disaster', importance: 4, marker: '#ff4d4d',
    headline: (n, place) => `🔪 ${place}에 살인범 ${n}이(가) 출몰하기 시작했습니다!`
  },
  '영웅': {
    aliases: ['영웅', '용사', '히어로', '구원자'],
    job: '군인', icon: '🦸', danger: 0, fame: 88, health: 100, intelligence: 80,
    personality: { 야망: 70, 친화성: 78, 신경성: 18, 개방성: 60, 성실성: 88, 외향성: 80, 자비심: 92, 호기심: 60 },
    talents: ['전투', '설득', '기도'], belief: '평화를 믿는다', lifeGoal: '세상을 구하기',
    faithIntent: 'miracle', importance: 4, marker: '#ffd76a',
    headline: (n, place) => `🦸 ${place}에 영웅 ${n}이(가) 나타났습니다!`
  },
  '천재': {
    aliases: ['천재', '지니어스', '신동'],
    job: '학자', icon: '🧠', danger: 0, fame: 60, health: 85, intelligence: 100,
    personality: { 야망: 75, 친화성: 45, 신경성: 35, 개방성: 95, 성실성: 80, 외향성: 35, 자비심: 60, 호기심: 98 },
    talents: ['학문', '발명', '외교'], belief: '과학을 믿는다', lifeGoal: '진리를 탐구하기',
    faithIntent: 'miracle', importance: 4, marker: '#7fd1ff',
    headline: (n, place) => `🧠 ${place}에 천재 ${n}이(가) 태어났습니다!`
  },
  '과학자': {
    aliases: ['과학자', '발명가', '연구자'],
    job: '과학자', icon: '🔬', danger: 0, fame: 45, health: 85, intelligence: 95,
    personality: { 야망: 65, 친화성: 50, 신경성: 30, 개방성: 90, 성실성: 85, 외향성: 30, 자비심: 60, 호기심: 95 },
    talents: ['발명', '학문'], belief: '과학을 믿는다', lifeGoal: '진리를 탐구하기',
    faithIntent: 'miracle', importance: 3, marker: '#6ee7f2',
    headline: (n, place) => `🔬 ${place}에 천재 과학자 ${n}이(가) 등장했습니다!`
  },
  '예언자': {
    aliases: ['예언자', '선지자', '메시아'],
    job: '성직자', icon: '🔮', danger: 0, fame: 80, health: 90, intelligence: 82,
    personality: { 야망: 55, 친화성: 80, 신경성: 45, 개방성: 90, 성실성: 85, 외향성: 70, 자비심: 85, 호기심: 70 },
    talents: ['기도', '설득', '외교'], belief: '신을 깊이 믿는다', lifeGoal: '신앙을 전파하기',
    faithIntent: 'miracle', importance: 4, marker: '#e6d5ff',
    headline: (n, place) => `🔮 ${place}에 예언자 ${n}이(가) 나타나 신의 목소리를 전하기 시작했습니다!`
  },
  '성인': {
    aliases: ['성인', '성자', '현자'],
    job: '성직자', icon: '😇', danger: 0, fame: 70, health: 92, intelligence: 85,
    personality: { 야망: 20, 친화성: 95, 신경성: 20, 개방성: 70, 성실성: 92, 외향성: 50, 자비심: 98, 호기심: 60 },
    talents: ['기도', '의술', '설득'], belief: '신을 깊이 믿는다', lifeGoal: '평화를 이루기',
    faithIntent: 'miracle', importance: 4, marker: '#c9f5d5',
    headline: (n, place) => `😇 ${place}에 성인 ${n}이(가) 출현해 백성을 어루만졌습니다!`
  },
  '독재자': {
    aliases: ['독재자', '폭군', '참주'],
    job: '정치인', icon: '👑', danger: 55, fame: 85, health: 90, intelligence: 85,
    personality: { 야망: 98, 친화성: 15, 신경성: 55, 개방성: 30, 성실성: 70, 외향성: 75, 자비심: 6, 호기심: 40 },
    talents: ['설득', '전투', '상업'], belief: '권력을 믿는다', lifeGoal: '위대한 지도자가 되기',
    faithIntent: 'disaster', importance: 5, marker: '#ff8b5c', seizePower: true,
    headline: (n, place) => `👑 ${place}에 독재자 ${n}이(가) 등장해 권력을 장악했습니다!`
  },
  '혁명가': {
    aliases: ['혁명가', '반란자', '저항군'],
    job: '정치인', icon: '🔥', danger: 40, fame: 60, health: 88, intelligence: 84,
    personality: { 야망: 90, 친화성: 60, 신경성: 35, 개방성: 85, 성실성: 65, 외향성: 80, 자비심: 60, 호기심: 75 },
    talents: ['설득', '전투', '외교'], belief: '자유의지를 믿는다', lifeGoal: '혁명을 일으키기',
    faithIntent: 'miracle', importance: 4, marker: '#ffa94d',
    headline: (n, place) => `🔥 ${place}에 혁명가 ${n}이(가) 나타나 민중을 선동하고 있습니다!`
  }
};

export function powerSpawnSpecial(world, { role = '살인범', cityId = null, countryId = null, name = null, silent = false } = {}) {
  const def = SPECIAL_ROLES[role];
  if (!def) return { ok: false, message: `알 수 없는 특수 역할: ${role}` };
  let city = cityId ? findCity(world, cityId) : null;
  if (!city && countryId) city = capitalOf(world, findCountry(world, countryId));
  if (!city) city = (world.cities || [])[0] || null;
  if (!city) return { ok: false, message: '특수 인물을 등장시킬 도시가 없습니다' };
  const country = city.countryId ? findCountry(world, city.countryId) : null;
  const h = createNotableHuman(world, {
    cityId: city.id, name: name || undefined, age: randInt(world, 24, 46), job: def.job,
    force: true, createdBy: 'god', silent: true, intelligence: def.intelligence, health: def.health,
    talents: def.talents, belief: def.belief, lifeGoal: def.lifeGoal,
    memory: `${def.icon} ${role}(으)로 세상에 등장했다`
  });
  if (!h) return { ok: false, message: '주요 인물 한도에 도달해 등장시키지 못했습니다' };
  h.specialRole = role;
  h.specialIcon = def.icon;
  h.danger = def.danger || 0;
  h.fame = Math.max(h.fame || 0, def.fame || 0);
  h.intelligence = def.intelligence;
  h.health = def.health;
  h.personality = Object.assign({}, h.personality, def.personality);
  h.talents = def.talents.slice();
  h.skills = {};
  for (const t of def.talents) h.skills[t] = randInt(world, 65, 95);
  h.belief = def.belief;
  h.lifeGoal = def.lifeGoal;
  if (isCriminalRole(role)) {
    city.crime = clamp((city.crime || 0) + 18, 0, 100);
    if (country) country.stability = clamp(round((country.stability || 50) - 4, 1), 1, 100);
  }
  if (def.seizePower && country) {
    const oldLeader = country.leaderId ? findHuman(world, country.leaderId) : null;
    if (oldLeader && oldLeader.id !== h.id) { oldLeader.isLeader = false; addMemory(oldLeader, currentYear(world), `${h.name}에게 권력을 빼앗겼다`); }
    h.isLeader = true;
    h.socialStatus = '지도자';
    h.job = '정치인';
    h.wealth = Math.max(h.wealth, 1000000);
    country.leaderId = h.id;
    country.government = 'dictatorship';
    country.stability = clamp(round((country.stability || 50) - 12, 1), 1, 100);
    addMemory(h, currentYear(world), `${country.name}의 권력을 장악했다`);
  }
  if (role === '영웅' && country) {
    country.stability = clamp(round((country.stability || 50) + 5, 1), 1, 100);
    city.crime = Math.max(0, (city.crime || 0) - 10);
  }
  if (role === '예언자' || role === '성인') {
    if (country) { shiftDevotion(world, country.id, 8); }
    addMemory(h, currentYear(world), '하늘이 내린 존재로 추앙받기 시작했다');
  }
  if (role === '천재' || role === '과학자') {
    const f = world.science.fields;
    if (f.physics) f.physics.level = clamp(round(f.physics.level + 1.5, 2), 0, 100);
    if (f.mathematics) f.mathematics.level = clamp(round(f.mathematics.level + 1.5, 2), 0, 100);
    world.science.avgLevel = computeAverageLevel(world.science);
  }
  if (role === '혁명가' && country) {
    country.stability = clamp(round((country.stability || 50) - 6, 1), 1, 100);
  }
  const detail = `${def.headline(h.name, city.name)} (${role}, ${h.age}세 · 지능 ${h.intelligence} · 명성 ${h.fame})`;
  if (!silent) {
    logEvent(world, {
      type: 'human', title: `${def.icon} ${role} ${h.name} 등장 — ${city.name}`, text: detail,
      cityId: city.id, countryId: city.countryId || null, humanId: h.id, place: city.name, importance: def.importance
    });
  }
  const rec = recordIntervention(world, {
    type: 'spawnSpecial', label: `${role} 등장`, targetId: h.id, targetName: h.name,
    detail, faithIntent: def.faithIntent, cityId: city.id, countryId: country ? country.id : null, humanId: h.id, importance: def.importance
  });
  return {
    ok: true, message: detail, human: h, role, city, country, rec,
    select: { kind: 'human', id: h.id },
    special: { role, icon: def.icon, marker: def.marker }
  };
}

/* ── 총기: 살인범 제압(체포) 처리 ─────────────────────── */
export function powerSubdueCriminal(world, humanId, shooterId = null, cityId = null) {
  const h = findHuman(world, humanId);
  if (!h || !h.alive) return { ok: false, message: '제압할 범죄자를 찾을 수 없습니다' };
  const city = cityId ? findCity(world, cityId) : findCity(world, h.cityId);
  const country = city && city.countryId ? findCountry(world, city.countryId) : null;
  const shooter = shooterId ? findHuman(world, shooterId) : null;
  h.specialRole = '수감자';
  h.danger = 0;
  h.subdued = true;
  h.job = '수감자';
  h.action = '체포됨';
  h.fame = Math.max(0, (h.fame || 0) - 15);
  addMemory(h, currentYear(world), '총기로 제압되어 경찰에 체포되었다');
  if (city) {
    city.crime = Math.max(0, round((city.crime || 0) - 25, 1));
    if (country) country.stability = clamp(round((country.stability || 50) + 3, 1), 1, 100);
  }
  if (shooter) {
    shooter.fame = (shooter.fame || 0) + 8;
    shooter.mood = clamp((shooter.mood || 50) + 10, 0, 100);
    addMemory(shooter, currentYear(world), `${h.name}을(를) 제압해 도시의 영웅이 되었다`);
  }
  const detail = `살인범 ${h.name}이(가) 총기로 제압되어 경찰에 체포되었다. ${city ? city.name : ''}의 치안이 크게 회복되었다.`;
  logEvent(world, {
    type: 'human', title: `🔫 범죄자 ${h.name} 제압 — ${city ? city.name : ''}`, text: detail,
    cityId: h.cityId, countryId: h.countryId, humanId: h.id, place: city ? city.name : '', importance: 4
  });
  return { ok: true, message: `🎯 살인범 ${h.name} 제압! 경찰에 인계되었습니다. 명성 +8, 치안 회복!`, human: h, detail, city };
}

/* ── 총기 오발/위협: 도시 치안·신뢰 하락 ───────────────── */
export function powerGunIncident(world, { shooterId = null, cityId = null, hitNpc = false, targetName = '' } = {}) {
  const shooter = shooterId ? findHuman(world, shooterId) : null;
  const city = cityId ? findCity(world, cityId) : (shooter ? findCity(world, shooter.cityId) : null);
  const country = city && city.countryId ? findCountry(world, city.countryId) : null;
  if (city) {
    city.crime = clamp(round((city.crime || 0) + (hitNpc ? 3 : 1.5), 1), 0, 100);
    city.unrest = clamp(round((city.unrest || 0) + (hitNpc ? 4 : 2), 1), 0, 100);
  }
  if (country) country.stability = clamp(round((country.stability || 50) - (hitNpc ? 1.5 : 0.5), 1), 1, 100);
  if (shooter) shooter.fame = Math.max(0, (shooter.fame || 0) - 3);
  world.stats.gunShots = (world.stats.gunShots || 0) + 1;
  const detail = hitNpc
    ? `${shooter ? shooter.name : '누군가'}이(가) ${targetName || '시민'}에게 총을 쐈다. 주민들이 놀라 대피했고 도시의 치안과 신뢰가 흔들렸다.`
    : `${shooter ? shooter.name : '누군가'}이(가) 거리에서 허공에 총을 쐈다. 주민들이 놀라 경찰이 출동했다.`;
  logEvent(world, {
    type: 'human', title: `🚨 총기 소동 — ${city ? city.name : '거리'}`, text: detail,
    cityId: city ? city.id : null, countryId: city ? city.countryId : null, humanId: shooter ? shooter.id : null,
    place: city ? city.name : '', importance: 3
  });
  return { ok: true, message: hitNpc ? `😱 총을 쏜 주민이 쓰러지진 않았지만 큰 소동이 났습니다. 도시 치안이 하락했어요.` : `💨 빗나갔습니다! 주민들이 놀라 대피했고 치안이 소폭 하락했어요.`, detail, city };
}

/* 내보내기 (다른 모듈에서 사용) */
export { relationKey };


/* ── ⚔→🤝 원수에서 화해 시나리오 ───────────────────────── */
export function powerRivalScenario(world, { cityId = null } = {}) {
  /* 같은 도시의 성인 두 명을 원수로 세팅 (없으면 다른 도시에서라도) */
  let city = cityId ? findCity(world, cityId) : null;
  let pair = null;
  if (city) {
    const list = (world.humans || []).filter((h) => h.alive && h.cityId === city.id && h.age >= 18);
    if (list.length >= 2) pair = [list[0], list[1]];
  }
  if (!pair) {
    const byCity = {};
    for (const h of world.humans || []) {
      if (!h.alive || h.age < 18 || !h.cityId) continue;
      (byCity[h.cityId] = byCity[h.cityId] || []).push(h);
    }
    for (const cid of Object.keys(byCity)) {
      if (byCity[cid].length >= 2) { city = findCity(world, cid); pair = [byCity[cid][0], byCity[cid][1]]; break; }
    }
  }
  if (!pair) return { ok: false, message: '원수 관계로 만들 두 인물이 없습니다.' };
  const [a, b] = pair;
  linkRelationship(world, a, b, 'rival', -72);
  a.rivals = Array.from(new Set([...(a.rivals || []), b.id]));
  b.rivals = Array.from(new Set([...(b.rivals || []), a.id]));
  a.friends = (a.friends || []).filter((id) => id !== b.id);
  b.friends = (b.friends || []).filter((id) => id !== a.id);
  addMemory(a, currentYear(world), `${b.name}과(와) 깊은 원수가 되었다`);
  addMemory(b, currentYear(world), `${a.name}과(와) 깊은 원수가 되었다`);
  /* 두 주요 국가 간 전쟁·적대가 없다면 먼저 전쟁 상태로 긴장감을 조성 */
  if (a.countryId && b.countryId && a.countryId !== b.countryId) {
    const rel = getRelation(world, a.countryId, b.countryId);
    if (rel && rel.status !== 'war') { rel.status = 'hostile'; rel.opinion = Math.min(rel.opinion, -60); }
  } else if (a.countryId) {
    const k = findCountry(world, a.countryId);
    if (k) k.stability = clamp(round((k.stability || 50) - 3, 1), 1, 100);
  }
  const detail = `${waName(city)}에서 ${a.name}과(와) ${b.name}이(가) 깊은 원수가 되었다! 서로에 대한 호감도 -72, 갈등의 기억이 새겨졌다. 이제 축복·화해·운명적 만남·평화 협정의 권능으로 드라마를 완성해 보세요!`;
  logEvent(world, {
    type: 'human', title: `⚔ 원수 관계 성립 — ${a.name} vs ${b.name}`, text: detail,
    cityId: a.cityId, countryId: a.countryId, humanIds: [a.id, b.id], place: city ? city.name : '', importance: 4
  });
  const rec = recordIntervention(world, {
    type: 'rivalScenario', label: '원수 시나리오', targetId: a.id, targetName: `${a.name} · ${b.name}`,
    detail, faithIntent: 'disaster', cityId: a.cityId, countryId: a.countryId, humanId: a.id, importance: 4
  });
  return {
    ok: true, message: `⚔ ${a.name}과(와) ${b.name}이(가) 원수가 되었습니다! 이제 '화해시켜', '운명적 만남', '축복'으로 화해 드라마를 완성해 보세요!`,
    a, b, city, rec,
    select: { kind: 'human', id: a.id },
    fly: city ? { lat: city.lat, lon: city.lon, distance: 1.85 } : null, needsWorldSync: true
  };
  function waName(c) { return c ? c.name : '어느 도시'; }
}


/* ── 🤝 화해: 원수 → 친구(또는 연인) ──────────────────────── */
export function powerReconcile(world, aId = null, bId = null) {
  let a = aId ? findHuman(world, aId) : null;
  let b = bId ? findHuman(world, bId) : null;
  if (!a || !b) {
    /* 가장 적대적인 원수 쌍 자동 탐색 */
    let best = null;
    for (const h of world.humans || []) {
      if (!h.alive) continue;
      for (const rid of h.rivals || []) {
        const r = findHuman(world, rid);
        if (!r || !r.alive) continue;
        const op = (h.relationships[rid] ? h.relationships[rid].opinion : -50);
        if (!best || op < best.op) best = { a: h, b: r, op };
      }
    }
    if (best) { a = best.a; b = best.b; }
  }
  if (a && !b && a.rivals && a.rivals.length) {
    const r = findHuman(world, a.rivals[0]);
    if (r && r.alive) b = r;
  }
  if (!b && a && a.family && a.family.spouseId) b = findHuman(world, a.family.spouseId);
  if (!a || !b) return { ok: false, message: '화해시킬 원수 관계가 없습니다. 먼저 "원수에서 화해 시나리오"를 시작해 보세요.', suggestions: ['원수에서 화해 시나리오', '전 세계 평화', '전 세계 축복'] };
  const lover = randChance(world, 0.35);
  const type = lover ? '연인' : 'friend';
  linkRelationship(world, a, b, type, lover ? 88 : 72);
  a.rivals = (a.rivals || []).filter((id) => id !== b.id);
  b.rivals = (b.rivals || []).filter((id) => id !== a.id);
  if (!a.friends.includes(b.id)) a.friends.push(b.id);
  if (!b.friends.includes(a.id)) b.friends.push(a.id);
  addMemory(a, currentYear(world), `${b.name}과(와) 깊은 원수였지만 마음을 열고 화해했다${lover ? ' — 그리고 서로를 향한 설렘이 싹텄다' : ''}`);
  addMemory(b, currentYear(world), `${a.name}과(와) 깊은 원수였지만 마음을 열고 화해했다${lover ? ' — 그리고 서로를 향한 설렘이 싹텄다' : ''}`);
  a.mood = clamp((a.mood || 50) + 18, 0, 100);
  b.mood = clamp((b.mood || 50) + 18, 0, 100);
  a.fame = (a.fame || 0) + 4; b.fame = (b.fame || 0) + 4;
  for (const h of [a, b]) { shiftDevotion(world, h.religion, 4, 'miracle'); }
  const detail = `${a.name}과(와) ${b.name}이(가) 원수에서 ${lover ? '연인' : '친구'}(으)로 화해했다! 서로에 대한 호감도가 72로 올라갔다.`;
  logEvent(world, { type: 'human', title: `🤝 화해 — ${a.name} ♥ ${b.name}`, text: detail, cityId: a.cityId, countryId: a.countryId, humanIds: [a.id, b.id], place: (findCity(world, a.cityId) || {}).name || '', importance: 4 });
  const rec = recordIntervention(world, { type: 'reconcile', label: '화해', targetId: a.id, targetName: `${a.name}·${b.name}`, detail, faithIntent: 'miracle', cityId: a.cityId, countryId: a.countryId, humanId: a.id, importance: 4 });
  return { ok: true, message: `🤝 ${a.name}과(와) ${b.name}이(가) 화해했습니다!${lover ? ' 두 사람 사이에 설렘이 싹텁니다 💕' : ' 이제 친구가 되었어요.'}`, a, b, rec, select: { kind: 'human', id: a.id }, needsWorldSync: true };
}
