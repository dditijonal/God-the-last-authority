/*
 * 기후·날씨 시스템 (PHASE 1 날씨 레이어 + PHASE 4 자연 조작의 기반)
 * - 도시별 기온은 [실제 참고 연평균 기온 baseTemp] + 계절 보정 + 날씨 보정 + 신의 기온 오프셋으로 계산됩니다.
 * - 날씨는 6게임 시간마다 자동으로 변하며, 폭풍·태풍·가뭄은 재난 기록과 시뮬레이션 효과를 남깁니다.
 */
import {
  WEATHER_TYPES, WEATHER_KEYS, SEASON_TEMP_OFFSET, SIM_INTERVALS
} from '../config/constants.js';
import { secondsToParts, seasonalTempOffset, seasonOfMonth } from './time.js';
import { rand, randPick, randChance, clamp, round } from './rng.js';
import { logEvent } from './history.js';

export function defaultBaseTemp(lat) {
  return round(28 - Math.abs(lat) * 0.42, 1);
}

export function currentSeason(world, parts) {
  const forced = world.earth.season;
  if (forced && forced !== 'auto' && SEASON_TEMP_OFFSET[forced] !== undefined) return forced;
  return seasonOfMonth(parts.month);
}

export function weatherTypeOf(key) {
  return WEATHER_TYPES[key] || WEATHER_TYPES.clear;
}

export function getCityWeatherKey(world, city) {
  if (city && city.weather && WEATHER_TYPES[city.weather]) return city.weather;
  return WEATHER_TYPES[world.weather.global] ? world.weather.global : 'clear';
}

export function getGlobalWeatherKey(world) {
  return WEATHER_TYPES[world.weather.global] ? world.weather.global : 'clear';
}

export function cityTemperature(world, city, parts = null) {
  const p = parts || secondsToParts(world.clock.totalSeconds);
  const base = (typeof city.baseTemp === 'number') ? city.baseTemp : defaultBaseTemp(city.lat);
  const forced = world.earth.season;
  let seasonOffset;
  if (forced && forced !== 'auto' && SEASON_TEMP_OFFSET[forced] !== undefined) {
    seasonOffset = SEASON_TEMP_OFFSET[forced] * (city.lat >= 0 ? 1 : -1);
  } else {
    seasonOffset = seasonalTempOffset(p, city.lat);
  }
  const w = weatherTypeOf(getCityWeatherKey(world, city));
  const temp = base + seasonOffset + w.tempDelta + (world.earth.temperatureOffset || 0) + (city.elevationC || 0);
  return round(temp, 1);
}

/* 도시의 현재 날씨 보정값 (농업·건강·경제에 사용) */
export function weatherModifiers(world, city) {
  const w = weatherTypeOf(getCityWeatherKey(world, city));
  return { key: w.key, cropMod: w.cropMod, healthMod: w.healthMod, cloudDensity: w.cloudDensity, tempDelta: w.tempDelta };
}

/* 전 지구 날씨 보정 평균 (심각한 날씨 비율) */
export function globalWeatherSeverity(world) {
  const cities = world.cities || [];
  if (!cities.length) return 0;
  let sum = 0;
  for (const c of cities) {
    const k = getCityWeatherKey(world, c);
    sum += k === 'typhoon' ? 1 : k === 'storm' ? 0.7 : k === 'drought' ? 0.6 : k === 'snow' ? 0.3 : k === 'rain' ? 0.1 : 0;
  }
  return sum / cities.length;
}

export function setWeather(world, target, weatherKey, { silent = false, source = 'natural' } = {}) {
  if (!WEATHER_TYPES[weatherKey]) return null;
  let changed = null;
  if (target === 'global') {
    world.weather.global = weatherKey;
    changed = { target: 'global', name: '전 세계', weather: weatherKey };
  } else {
    const city = (world.cities || []).find((c) => c.id === target);
    if (!city) return null;
    city.weather = weatherKey;
    changed = { target: city.id, name: city.name, weather: weatherKey, city };
  }
  world.weather.history = world.weather.history || [];
  world.weather.history.push({ totalSeconds: world.clock.totalSeconds, target, weather: weatherKey, source });
  if (world.weather.history.length > 60) world.weather.history.shift();

  if (!silent && WEATHER_TYPES[weatherKey].particle !== 'none') {
    const isExtreme = ['storm', 'typhoon', 'drought'].includes(weatherKey);
    logEvent(world, {
      type: isExtreme ? 'disaster' : 'disaster',
      title: `${changed.name}에 ${WEATHER_TYPES[weatherKey].label}${source === 'god' ? ' (신의 권능)' : ''}`,
      text: isExtreme
        ? `${changed.name} 지역에 ${WEATHER_TYPES[weatherKey].label}이(가) 덮쳤다. 작물과 주민들의 생활에 큰 피해가 예상된다.`
        : `${changed.name} 지역의 날씨가 ${WEATHER_TYPES[weatherKey].label}(으)로 바뀌었다.`,
      place: changed.name,
      cityId: cityOf(changed),
      countryId: cityOf(changed) ? cityOf(changed).countryId : null,
      importance: isExtreme ? 3 : 1
    });
  }
  return changed;
}

function cityOf(changed) {
  return changed && changed.target !== 'global' ? changed.city : null;
}

/* 6게임 시간마다 자동 날씨 변화 */
export function driftWeather(world) {
  const parts = secondsToParts(world.clock.totalSeconds);
  const cities = world.cities || [];
  for (const city of cities) {
    if (!randChance(world, 0.025)) continue;
    const temp = cityTemperature(world, city, parts);
    const weights = [];
    weights.push(['clear', 5], ['rain', 2.2]);
    if (temp < 2) weights.push(['snow', 3.2]);
    weights.push(['storm', 0.3]);
    if (Math.abs(city.lat) < 38 && temp > 19) weights.push(['typhoon', 0.12]);
    if (temp > 23) weights.push(['drought', 0.25]);
    let total = 0;
    for (const [, w] of weights) total += w;
    let roll = rand(world) * total;
    let picked = 'clear';
    for (const [k, w] of weights) {
      roll -= w;
      if (roll <= 0) { picked = k; break; }
    }
    const current = getCityWeatherKey(world, city);
    if (picked === current) continue;
    city.weather = picked;
    if (['storm', 'typhoon', 'drought'].includes(picked)) {
      logEvent(world, {
        type: 'disaster',
        title: `${city.name}에 ${WEATHER_TYPES[picked].label} 발생`,
        text: `${city.name} 지역에 ${WEATHER_TYPES[picked].label}이(가) 강타했다. 주민들의 신앙과 경제가 흔들린다.`,
        place: city.name, cityId: city.id, countryId: city.countryId, importance: 2
      });
      if (city.countryId) {
        const c = (world.countries || []).find((x) => x.id === city.countryId);
        if (c) c.stability = clamp((c.stability || 50) - 2, 0, 100);
      }
    }
  }
  /* 전 세계 날씨도 드물게 변함 */
  if (randChance(world, 0.04)) {
    const keys = WEATHER_KEYS.filter((k) => k !== 'snow' && k !== 'typhoon');
    const old = world.weather.global;
    const picked = randPick(world, ['clear', 'clear', 'clear', 'rain', 'drought', ...keys]);
    if (picked && picked !== old) {
      world.weather.global = picked;
      logEvent(world, {
        type: 'disaster',
        title: `전 세계 날씨 변화: ${WEATHER_TYPES[picked].label}`,
        text: `지구 전체의 기상이 ${WEATHER_TYPES[picked].label}(으)로 변했다.`,
        place: '지구', importance: 2
      });
    }
  }
  for (const city of cities) city.temperature = cityTemperature(world, city, parts);
}

/* 엔진 고정 틱에서 호출: 6게임 시간마다 누적 처리 */
export function stepClimate(world, gameSeconds) {
  world.simAcc = world.simAcc || {};
  world.simAcc.weather = (world.simAcc.weather || 0) + gameSeconds;
  let iterations = 0;
  while (world.simAcc.weather >= SIM_INTERVALS.weather && iterations < 200) {
    world.simAcc.weather -= SIM_INTERVALS.weather;
    driftWeather(world);
    iterations++;
  }
}

export function setTemperatureOffset(world, value) {
  world.earth.temperatureOffset = clamp(round(value, 1), -30, 30);
  return world.earth.temperatureOffset;
}

export function setSeason(world, seasonKey) {
  if (seasonKey !== 'auto' && SEASON_TEMP_OFFSET[seasonKey] === undefined) return false;
  world.earth.season = seasonKey;
  return true;
}

export function setDayNightAngle(world, deg) {
  world.earth.sunLon = ((deg % 360) + 540) % 360 - 180;
  return world.earth.sunLon;
}
