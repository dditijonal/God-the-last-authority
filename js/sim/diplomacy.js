/*
 * PHASE 6 — 외교·전쟁 시스템
 * 동맹·무역 협정·외교 협상·적대·평화 협정·전쟁 발생·군사력 비교·전쟁 진행·영토/인구/경제 피해·전후 복구.
 * 모든 관계는 world.diplomacy.relations(정렬된 국가 쌍 키)에 저장됩니다.
 */
import { INITIAL_RELATIONS } from '../data/earthLocations.js';
import { SIM_INTERVALS, GOVERNMENTS, GOVERNMENT_KEYS } from '../config/constants.js';
import { rand, randInt, randChance, clamp, round } from './rng.js';
import { DAY } from './time.js';
import { logEvent } from './history.js';
import { angularDistance } from './geo.js';
import { scienceEffects } from './science.js';

export const DIPLOMACY_STATUS = {
  peace:    { label: '평화',     icon: '🕊️', color: '#9fb3c8' },
  trade:    { label: '무역 협정', icon: '📦', color: '#8fd0b0' },
  alliance: { label: '동맹',     icon: '🤝', color: '#7fd1ff' },
  hostile:  { label: '적대',     icon: '😠', color: '#ff9f68' },
  war:      { label: '전쟁',     icon: '⚔️', color: '#ff6b6b' },
  truce:    { label: '휴전',     icon: '🏳️', color: '#c8b88f' }
};

const MONTH = 30 * DAY;

export function relationKey(a, b) {
  return a < b ? `${a}|${b}` : `${b}|${a}`;
}

export function initDiplomacy(world) {
  world.diplomacy = { relations: {}, warsStarted: 0, treaties: 0 };
  const countries = world.countries || [];
  for (let i = 0; i < countries.length; i++) {
    for (let j = i + 1; j < countries.length; j++) {
      const a = countries[i];
      const b = countries[j];
      const key = relationKey(a.id, b.id);
      const opinion = defaultOpinion(world, a, b);
      world.diplomacy.relations[key] = {
        a: a.id < b.id ? a.id : b.id,
        b: a.id < b.id ? b.id : a.id,
        status: 'peace', opinion, since: 0, truceUntil: 0,
        tradeVolume: 0, war: null
      };
    }
  }
  for (const r of INITIAL_RELATIONS) {
    if (!countryById(world, r.a) || !countryById(world, r.b)) continue;
    const rel = getRelation(world, r.a, r.b);
    if (!rel) continue;
    rel.status = r.status;
    rel.opinion = r.opinion;
    rel.since = 0;
  }
  refreshAtWar(world);
  recomputeTradeBonuses(world);
  return world.diplomacy;
}

export function countryById(world, id) {
  return (world.countries || []).find((c) => c.id === id) || null;
}

export function getRelation(world, aId, bId) {
  if (!world.diplomacy || aId === bId) return null;
  return world.diplomacy.relations[relationKey(aId, bId)] || null;
}

export function defaultOpinion(world, a, b) {
  let op = 0;
  if (a.region === b.region) op += 18;
  if (a.religionName === b.religionName) op += 7;
  const dist = angularDistance(a.center.lat, a.center.lon, b.center.lat, b.center.lon) * 6371; // km
  op += dist < 2500 ? 8 : dist < 6000 ? 0 : -6;
  op += (a.government === b.government ? 6 : 0);
  op += Math.round((rand(world) - 0.5) * 34);
  return clamp(op, -70, 70);
}

export function ensureRelationsForCountry(world, countryId) {
  if (!world.diplomacy) world.diplomacy = { relations: {}, warsStarted: 0, treaties: 0 };
  const c = countryById(world, countryId);
  if (!c) return;
  for (const other of world.countries || []) {
    if (other.id === countryId) continue;
    const key = relationKey(countryId, other.id);
    if (world.diplomacy.relations[key]) continue;
    world.diplomacy.relations[key] = {
      a: countryId < other.id ? countryId : other.id,
      b: countryId < other.id ? other.id : countryId,
      status: 'peace', opinion: defaultOpinion(world, c, other), since: world.clock.totalSeconds,
      truceUntil: 0, tradeVolume: 0, war: null
    };
  }
  refreshAtWar(world);
  recomputeTradeBonuses(world);
}

export function removeCountryRelations(world, countryId) {
  if (!world.diplomacy) return;
  for (const key of Object.keys(world.diplomacy.relations)) {
    const r = world.diplomacy.relations[key];
    if (r.a === countryId || r.b === countryId) delete world.diplomacy.relations[key];
  }
  refreshAtWar(world);
  recomputeTradeBonuses(world);
}

export function refreshAtWar(world) {
  for (const c of world.countries || []) c.atWar = false;
  for (const key of Object.keys((world.diplomacy && world.diplomacy.relations) || {})) {
    const r = world.diplomacy.relations[key];
    if (r.status === 'war') {
      const ca = countryById(world, r.a);
      const cb = countryById(world, r.b);
      if (ca) ca.atWar = true;
      if (cb) cb.atWar = true;
    }
  }
}

export function militaryPower(world, country) {
  if (!country) return 0;
  const eff = scienceEffects(world);
  return (country.military || 10) * (0.55 + (country.techLevel || 50) / 120) * (eff.military || 1)
    * (0.75 + (country.stability || 50) / 200) * (1 - (country.warDamage || 0) * 0.3) * (country.atWar ? 1 : 1);
}

function setStatus(world, rel, status, opinionShift = 0) {
  if (!rel) return;
  rel.status = status;
  rel.since = world.clock.totalSeconds;
  rel.opinion = clamp(rel.opinion + opinionShift, -100, 100);
  if (status !== 'war') rel.war = null;
}

export function declareWar(world, aId, bId, { reason = '', silent = false } = {}) {
  const rel = getRelation(world, aId, bId);
  if (!rel || rel.status === 'war') return rel;
  const a = countryById(world, aId);
  const b = countryById(world, bId);
  if (!a || !b) return rel;
  rel.status = 'war';
  rel.since = world.clock.totalSeconds;
  rel.opinion = clamp(rel.opinion - 40, -100, 10);
  rel.war = {
    startedTotal: world.clock.totalSeconds,
    months: 0,
    scoreA: 0,
    scoreB: 0,
    casualtiesA: 0,
    casualtiesB: 0,
    front: null
  };
  world.diplomacy.warsStarted = (world.diplomacy.warsStarted || 0) + 1;
  world.stats.wars = (world.stats.wars || 0) + 1;
  refreshAtWar(world);
  if (!silent) {
    logEvent(world, {
      type: 'war',
      title: `${a.name}가 ${b.name}에 선전포고`,
      text: `${a.name}(${a.government === 'democracy' ? '민주주의' : a.government === 'monarchy' ? '왕정' : a.government === 'dictatorship' ? '독재' : a.government === 'theocracy' ? '신정' : a.government === 'republic' ? '공화정' : '평의회'})가 ${b.name}에 전쟁을 선포했다. ${reason || '양국의 갈등이 폭발했다.'}`,
      countryId: a.id, place: `${a.name} → ${b.name}`, importance: 5
    });
  }
  return rel;
}

export function makePeace(world, aId, bId, { winnerId = null, silent = false, reparations = 0, cededCityId = null } = {}) {
  const rel = getRelation(world, aId, bId);
  if (!rel) return null;
  const a = countryById(world, aId);
  const b = countryById(world, bId);
  const loserId = winnerId ? (winnerId === aId ? bId : aId) : null;
  const winner = winnerId ? countryById(world, winnerId) : null;
  const loser = loserId ? countryById(world, loserId) : null;
  if (winner && loser) {
    const amount = reparations || Math.min(Math.max(0, loser.economy.treasury) * 0.35, winner.economy.gdp * 0.05);
    if (amount > 0) {
      loser.economy.treasury = round(loser.economy.treasury - amount, 2);
      winner.economy.treasury = round(winner.economy.treasury + amount, 2);
    }
    loser.economy.gdp = round(loser.economy.gdp * 0.93, 2);
    loser.warDamage = clamp((loser.warDamage || 0) + 0.15, 0, 1);
    loser.population = Math.max(1000, Math.round(loser.population * 0.985));
    winner.warDamage = clamp((winner.warDamage || 0) + 0.05, 0, 1);
    if (cededCityId) {
      const city = (world.cities || []).find((c) => c.id === cededCityId);
      if (city && city.countryId === loser.id) {
        const pop = city.population;
        city.countryId = winner.id;
        city.isCapital = false;
        winner.population += pop;
        loser.population = Math.max(1000, loser.population - pop);
        if (loser.capitalCityId === city.id) {
          const rest = (world.cities || []).find((c) => c.countryId === loser.id);
          loser.capitalCityId = rest ? rest.id : null;
          if (rest) rest.isCapital = true;
        }
        logEvent(world, {
          type: 'war',
          title: `${winner.name}, ${city.name} 영토 획득`,
          text: `전쟁 결과 ${loser.name}의 도시 ${city.name}이(가) ${winner.name} 영토가 되었다.`,
          cityId: city.id, countryId: winner.id, place: city.name, importance: 4
        });
      }
    }
  }
  rel.status = 'truce';
  rel.since = world.clock.totalSeconds;
  rel.truceUntil = world.clock.totalSeconds + 30 * MONTH;
  rel.war = null;
  rel.opinion = clamp(rel.opinion + 25, -60, 30);
  world.diplomacy.treaties = (world.diplomacy.treaties || 0) + 1;
  refreshAtWar(world);
  if (!silent && a && b) {
    logEvent(world, {
      type: 'diplomacy',
      title: `${a.name} · ${b.name} 평화 협정 체결`,
      text: winner && loser
        ? `${winner.name}의 승리로 전쟁이 끝나고 평화 협정이 체결되었다. ${loser.name}은(는) 배상금을 지불하고 전후 복구에 들어갔다.`
        : `${a.name}과 ${b.name}이(가) 평화 협정을 맺었다.`,
      countryId: winner ? winner.id : a.id, place: `${a.name} · ${b.name}`, importance: 4
    });
  }
  recomputeTradeBonuses(world);
  return rel;
}

function advanceWarMonth(world, rel) {
  const a = countryById(world, rel.a);
  const b = countryById(world, rel.b);
  if (!a || !b) { rel.status = 'peace'; rel.war = null; refreshAtWar(world); return; }
  const war = rel.war || (rel.war = { startedTotal: world.clock.totalSeconds, months: 0, scoreA: 0, scoreB: 0, casualtiesA: 0, casualtiesB: 0 });
  war.months++;
  const powA = militaryPower(world, a) * (0.75 + rand(world) * 0.5);
  const powB = militaryPower(world, b) * (0.75 + rand(world) * 0.5);
  const sum = powA + powB || 1;
  const swing = (powA - powB) / sum;
  war.scoreA += swing * 2.2;
  war.scoreB -= swing * 2.2;

  /* 인구·경제 피해 (월 단위) */
  const rateA = 0.0012 * (0.6 + rand(world) * 0.9) * (0.7 + clamp(powB / (powA + 1), 0, 1.4));
  const rateB = 0.0012 * (0.6 + rand(world) * 0.9) * (0.7 + clamp(powA / (powB + 1), 0, 1.4));
  const deadA = Math.round(a.population * rateA);
  const deadB = Math.round(b.population * rateB);
  a.population = Math.max(1000, a.population - deadA);
  b.population = Math.max(1000, b.population - deadB);
  war.casualtiesA += deadA;
  war.casualtiesB += deadB;
  a.economy.gdp = round(a.economy.gdp * (0.988 - rand(world) * 0.012), 2);
  b.economy.gdp = round(b.economy.gdp * (0.988 - rand(world) * 0.012), 2);
  a.economy.treasury = round(a.economy.treasury - a.economy.gdp * 0.012, 2);
  b.economy.treasury = round(b.economy.treasury - b.economy.gdp * 0.012, 2);
  a.warDamage = clamp((a.warDamage || 0) + 0.035, 0, 1);
  b.warDamage = clamp((b.warDamage || 0) + 0.035, 0, 1);
  a.stability = clamp(a.stability - 1.6, 1, 100);
  b.stability = clamp(b.stability - 1.6, 1, 100);

  if (war.months === 1 || war.months % 4 === 0) {
    const lead = war.scoreA > war.scoreB ? a : b;
    const trail = lead === a ? b : a;
    logEvent(world, {
      type: 'war',
      title: `${a.name} · ${b.name} 전쟁 ${war.months}개월차`,
      text: `전선에서 ${lead.name}이(가) 우세하다. 누적 사상자: ${a.name} ${war.casualtiesA.toLocaleString()}명, ${b.name} ${war.casualtiesB.toLocaleString()}명.`,
      countryId: lead.id, place: `${a.name} · ${b.name}`, importance: 3
    });
    if (trail.population < 50000) {
      /* 인구가 너무 줄면 항복 */
      war.scoreA = a.population < b.population ? -6 : 6;
      if (a.population < 50000) war.scoreA = -6;
      if (b.population < 50000) war.scoreA = 6;
    }
  }

  const threshold = 3.2;
  const decided = Math.abs(war.scoreA) >= threshold || war.months >= 24;
  if (decided) {
    const winner = war.scoreA >= war.scoreB ? a : b;
    const loser = winner === a ? b : a;
    let cededCityId = null;
    const loserCities = (world.cities || []).filter((c) => c.countryId === loser.id);
    if (loserCities.length > 1 && randChance(0.55)) {
      const nonCapital = loserCities.filter((c) => c.id !== loser.capitalCityId);
      if (nonCapital.length) {
        const cap = (world.cities || []).find((c) => c.id === loser.capitalCityId) || loserCities[0];
        const winCity = (world.cities || []).find((c) => c.countryId === winner.id) || { lat: winner.center.lat, lon: winner.center.lon };
        nonCapital.sort((x, y) => angularDistance(x.lat, x.lon, winCity.lat, winCity.lon) - angularDistance(y.lat, y.lon, winCity.lat, winCity.lon));
        cededCityId = nonCapital[0].id;
      }
    }
    const reparations = Math.min(Math.max(0, loser.economy.treasury) * 0.35, winner.economy.gdp * 0.05);
    makePeace(world, a.id, b.id, { winnerId: winner.id, reparations, cededCityId });
    logEvent(world, {
      type: 'war',
      title: `${a.name} · ${b.name} 전쟁 종결 — ${winner.name} 승리`,
      text: `총 ${war.months}개월간 이어진 전쟁이 ${winner.name}의 승리로 끝났다. 양국 사상자 합계 ${(war.casualtiesA + war.casualtiesB).toLocaleString()}명, ${loser.name}은(는) 배상금 ${reparations.toFixed(1)}십억 달러를 지불했다.`,
      countryId: winner.id, place: `${a.name} · ${b.name}`, importance: 5
    });
  }
}

export function recomputeTradeBonuses(world) {
  for (const c of world.countries || []) c.tradeBonus = 0;
  for (const key of Object.keys((world.diplomacy && world.diplomacy.relations) || {})) {
    const r = world.diplomacy.relations[key];
    if (r.status === 'war' || r.status === 'hostile') continue;
    const a = countryById(world, r.a);
    const b = countryById(world, r.b);
    if (!a || !b) continue;
    const value = r.status === 'alliance' ? 1.0 : r.status === 'trade' ? 0.6 : r.status === 'truce' ? 0.1 : 0.05;
    const weightA = clamp(0.4 + b.economy.gdp / (a.economy.gdp + b.economy.gdp + 1), 0.2, 0.9);
    const weightB = clamp(0.4 + a.economy.gdp / (a.economy.gdp + b.economy.gdp + 1), 0.2, 0.9);
    a.tradeBonus = round((a.tradeBonus || 0) + value * weightA, 3);
    b.tradeBonus = round((b.tradeBonus || 0) + value * weightB, 3);
    r.tradeVolume = round((a.economy.gdp + b.economy.gdp) * 0.06 * value, 1);
  }
  for (const c of world.countries || []) {
    if ((c.tradeBonus || 0) > 1.2) c.tradeBonus = 1.2;
  }
}

export function advanceDiplomacyMonth(world) {
  if (!world.diplomacy) return;
  const countries = world.countries || [];
  const keys = Object.keys(world.diplomacy.relations);
  for (const key of keys) {
    const rel = world.diplomacy.relations[key];
    if (!rel) continue;
    const a = countryById(world, rel.a);
    const b = countryById(world, rel.b);
    if (!a || !b) { delete world.diplomacy.relations[key]; continue; }

    if (rel.status === 'war') {
      advanceWarMonth(world, rel);
      continue;
    }
    if (rel.status === 'truce' && world.clock.totalSeconds >= rel.truceUntil) {
      setStatus(world, rel, 'peace', 0);
      logEvent(world, {
        type: 'diplomacy', title: `${a.name} · ${b.name} 휴전 종료`,
        text: `휴전 기간이 끝나 양국 관계가 평화 상태로 돌아왔다.`, countryId: a.id, place: `${a.name} · ${b.name}`, importance: 2
      });
    }

    /* 의견 변화 */
    let drift = 0;
    if (rel.status === 'alliance') drift += 0.6;
    else if (rel.status === 'trade') drift += 0.3;
    else if (rel.status === 'hostile') drift -= 0.4;
    drift += (rand(world) - 0.5) * 2.2;
    if (a.religionName === b.religionName) drift += 0.15;
    if (a.government === 'dictatorship' || b.government === 'dictatorship') drift -= 0.15;
    const tradeRel = rel.status === 'trade' || rel.status === 'alliance';
    if (!tradeRel && rel.status !== 'hostile' && rel.opinion > 0) drift -= rel.opinion * 0.02;
    if (!tradeRel && rel.status !== 'hostile' && rel.opinion < 0) drift -= rel.opinion * 0.02;
    if (rel.status === 'hostile') drift -= 0.3 + Math.max(0, -rel.opinion - 40) * 0.02;
    rel.opinion = clamp(round(rel.opinion + drift, 1), -100, 100);

    /* 상태 전이 */
    if (rel.status === 'peace') {
      if (rel.opinion > 48 && randChance(world, 0.06)) {
        setStatus(world, rel, 'trade', 5);
        logEvent(world, {
          type: 'diplomacy', title: `${a.name} · ${b.name} 무역 협정 체결`,
          text: `외교 협상 끝에 ${a.name}과 ${b.name}이(가) 무역 협정을 맺었다. 양국 경제에 활기가 돌 전망이다.`,
          countryId: a.id, place: `${a.name} · ${b.name}`, importance: 2
        });
      } else if (rel.opinion < -42 && randChance(world, 0.06)) {
        setStatus(world, rel, 'hostile', -4);
        logEvent(world, {
          type: 'diplomacy', title: `${a.name} · ${b.name} 관계 악화`,
          text: `${a.name}과 ${b.name}의 외교 관계가 적대적으로 변했다.`, countryId: a.id, place: `${a.name} · ${b.name}`, importance: 2
        });
      }
    } else if (rel.status === 'trade') {
      if (rel.opinion > 74 && randChance(world, 0.05)) {
        setStatus(world, rel, 'alliance', 6);
        logEvent(world, {
          type: 'diplomacy', title: `${a.name} · ${b.name} 동맹 체결`,
          text: `${a.name}과 ${b.name}이(가) 군사 동맹을 맺었다. 양국은 위기 시 서로를 돕는다.`,
          countryId: a.id, place: `${a.name} · ${b.name}`, importance: 3
        });
      } else if (rel.opinion < -20 && randChance(world, 0.12)) {
        setStatus(world, rel, 'peace', -4);
        logEvent(world, {
          type: 'diplomacy', title: `${a.name} · ${b.name} 무역 협정 파기`,
          text: `갈등이 깊어지며 ${a.name}과 ${b.name}이(가) 무역 협정을 파기했다.`, countryId: a.id, place: `${a.name} · ${b.name}`, importance: 2
        });
      }
    } else if (rel.status === 'alliance') {
      if (rel.opinion < 5 && randChance(world, 0.12)) {
        setStatus(world, rel, 'trade', -5);
        logEvent(world, {
          type: 'diplomacy', title: `${a.name} · ${b.name} 동맹 해체`,
          text: `신뢰가 무너지며 ${a.name}과 ${b.name}의 동맹이 해체되었다.`, countryId: a.id, place: `${a.name} · ${b.name}`, importance: 3
        });
      }
    } else if (rel.status === 'hostile') {
      if (rel.opinion > -15 && randChance(world, 0.1)) {
        setStatus(world, rel, 'peace', 3);
        logEvent(world, {
          type: 'diplomacy', title: `${a.name} · ${b.name} 관계 정상화`,
          text: `${a.name}과 ${b.name}이(가) 긴장을 풀고 평화 관계를 회복했다.`, countryId: a.id, place: `${a.name} · ${b.name}`, importance: 2
        });
      } else if (rel.opinion < -55 && !a.atWar && !b.atWar && randChance(world, 0.16)) {
        const instigator = randChance(world, 0.5) ? a : b;
        declareWar(world, instigator.id, instigator === a ? b.id : a.id, {
          reason: '오랜 적대와 영토·자원 갈등이 결국 전쟁으로 번졌다.'
        });
      }
    }
  }
  advanceCivilWars(world);
  recomputeTradeBonuses(world);
  refreshAtWar(world);
}

/* v2.0.0: 내전 진행 — 인구·경제·안정도 악화, 8개월 또는 안정도 붕괴 시 정부 교체로 종결 */
export function advanceCivilWars(world) {
  for (const c of world.countries || []) {
    if (!c.civilWar) continue;
    const cw = c.civilWar;
    cw.months = (cw.months || 0) + 1;
    const dead = Math.max(50, Math.round((c.population || 0) * 0.004));
    c.population = Math.max(1000, (c.population || 0) - dead);
    cw.casualties = (cw.casualties || 0) + dead;
    c.stability = clamp(round((c.stability || 30) - 2, 1), 1, 100);
    c.economy.gdp = round(c.economy.gdp * 0.985, 2);
    c.warDamage = clamp((c.warDamage || 0) + 0.03, 0, 1);
    if (cw.months >= 8 || c.stability <= 8) {
      const oldGov = c.government;
      const govs = GOVERNMENT_KEYS.filter((g) => g !== oldGov && g !== 'council');
      const newGov = govs[Math.floor(rand(world) * govs.length)] || 'democracy';
      c.government = newGov;
      c.stability = clamp(round((c.stability || 20) + 25, 1), 5, 100);
      c.civilWar = null;
      logEvent(world, {
        type: 'revolution', title: `${c.name} 내전 종결 — ${GOVERNMENTS[oldGov].label} → ${GOVERNMENTS[newGov].label}`,
        text: `${cw.months}개월간 이어진 ${c.name} 내전이 막을 내렸다. 반란 세력이 정권을 잡아 ${GOVERNMENTS[newGov].label} 정부가 수립되었다. 누적 사망 ${(cw.casualties || 0).toLocaleString()}명.`,
        countryId: c.id, place: c.name, importance: 5
      });
    }
  }
}

export function stepDiplomacy(world, gameSeconds) {
  world.simAcc = world.simAcc || {};
  world.simAcc.diplomacy = (world.simAcc.diplomacy || 0) + gameSeconds;
  let iterations = 0;
  while (world.simAcc.diplomacy >= MONTH && iterations < 60) {
    world.simAcc.diplomacy -= MONTH;
    advanceDiplomacyMonth(world);
    iterations++;
  }
}

export function activeWars(world) {
  const out = [];
  for (const key of Object.keys((world.diplomacy && world.diplomacy.relations) || {})) {
    const r = world.diplomacy.relations[key];
    if (r.status === 'war') out.push(r);
  }
  return out;
}

export function relationsOfCountry(world, countryId) {
  const out = [];
  for (const key of Object.keys((world.diplomacy && world.diplomacy.relations) || {})) {
    const r = world.diplomacy.relations[key];
    if (r.a === countryId || r.b === countryId) {
      const otherId = r.a === countryId ? r.b : r.a;
      out.push({ rel: r, other: countryById(world, otherId), otherId });
    }
  }
  return out.sort((x, y) => (DIPLOMACY_STATUS[y.rel.status] ? 1 : 0) - 0 || y.rel.opinion - x.rel.opinion);
}

export function statusLabel(status) {
  return DIPLOMACY_STATUS[status] ? DIPLOMACY_STATUS[status].label : status;
}
