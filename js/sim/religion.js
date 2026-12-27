/*
 * PHASE 6 — 종교 시스템
 * - 국가별 신앙도(devotion)와 종교 조직(교단), 지도자·교리·영향력·확산·개혁을 시뮬레이션합니다.
 * - 신의 기적/재앙(신의 개입)이 인간에게 어떻게 "해석"되는지는 실제 의도와 다를 수 있습니다.
 *   (예: 축복 → 은총으로 해석되거나 이단의 속임수로 의심받음 / 재앙 → 신의 징벌로 두려워하며 신앙 상승,
 *    혹은 불공정한 재앙으로 여겨 신앙 하락)
 */
import {
  RELIGION_DOCTRINES
} from '../data/names.js';
import { SIM_INTERVALS, LIMITS } from '../config/constants.js';
import { rand, randPick, randChance, clamp, round } from './rng.js';
import { logEvent } from './history.js';

export function createOrgForCountry(world, country, { silent = true } = {}) {
  if (!world.religion) world.religion = { faith: 0, orgs: [], interpretations: [], totalInterpretations: 0, miracles: 0, disasters: 0 };
  const org = {
    id: 'org_' + country.id,
    name: `${country.name} ${country.religionName} 교단`,
    icon: '🕊️',
    countryId: country.id,
    doctrine: randPick(world, RELIGION_DOCTRINES),
    leaderId: null,
    followers: Math.round((country.population || 0) * (country.devotion || 40) / 100),
    influence: round((country.devotion || 40) * 0.5 + (country.population || 0) / 1e8, 1),
    reformCount: 0,
    founded: world.clock ? world.clock.totalSeconds : 0
  };
  world.religion.orgs.push(org);
  /* 교단 지도자: 해당 국가의 성직자 우선 */
  const priest = (world.humans || []).find((h) => h.alive && h.countryId === country.id && h.job === '성직자');
  if (priest) org.leaderId = priest.id;
  if (!silent) {
    logEvent(world, {
      type: 'religion',
      title: `${org.name} 창설`,
      text: `${country.name}에서 ${country.religionName} 교단이 세워졌다. 교리: "${org.doctrine}"`,
      countryId: country.id, place: country.name, importance: 2
    });
  }
  return org;
}

export function removeOrgForCountry(world, countryId) {
  if (!world.religion) return;
  world.religion.orgs = (world.religion.orgs || []).filter((o) => o.countryId !== countryId);
}

export function initReligion(world) {
  const orgs = [];
  for (const c of world.countries || []) {
    const priest = (world.humans || []).find((h) => h.alive && h.countryId === c.id && h.job === '성직자');
    orgs.push({
      id: 'org_' + c.id,
      name: `${c.name} ${c.religionName} 교단`,
      icon: '🕊️',
      countryId: c.id,
      doctrine: randPick(world, RELIGION_DOCTRINES),
      leaderId: priest ? priest.id : null,
      followers: Math.round(c.population * (c.devotion || 40) / 100),
      influence: round((c.devotion || 40) * 0.5 + c.population / 1e8, 1),
      reformCount: 0,
      founded: 0
    });
  }
  world.religion = {
    faith: 0,
    orgs,
    interpretations: [],
    totalInterpretations: 0,
    miracles: 0,
    disasters: 0
  };
  recomputeFaith(world);
  return world.religion;
}

export function getOrgByCountry(world, countryId) {
  return (world.religion.orgs || []).find((o) => o.countryId === countryId) || null;
}

export function recomputeFaith(world) {
  let popSum = 0;
  let devSum = 0;
  for (const c of world.countries || []) {
    const p = c.population || 0;
    popSum += p;
    devSum += p * (c.devotion || 0);
  }
  world.religion.faith = popSum > 0 ? round(devSum / popSum, 1) : 0;
  return world.religion.faith;
}

/* 신앙도 변화 적용 (국가별 / 전 세계) */
export function shiftDevotion(world, countryId, delta, { global = false } = {}) {
  if (global) {
    for (const c of world.countries || []) {
      c.devotion = clamp(round((c.devotion || 40) + delta, 1), 2, 99);
    }
  } else if (countryId) {
    const c = (world.countries || []).find((x) => x.id === countryId);
    if (c) c.devotion = clamp(round((c.devotion || 40) + delta, 1), 2, 99);
  }
  /* 모든 교단 follower 갱신 */
  for (const org of world.religion.orgs || []) {
    const c = (world.countries || []).find((x) => x.id === org.countryId);
    if (c) {
      org.followers = Math.round(c.population * (c.devotion || 40) / 100);
      org.influence = round((c.devotion || 40) * 0.5 + c.population / 1e8, 1);
    }
  }
  return recomputeFaith(world);
}

/* 신의 개입에 대한 인간들의 해석 (의도와 다를 수 있음) */
export function interpretIntervention(world, { intent = 'miracle', powerLabel = '기적', targetName = '세계', countryId = null } = {}) {
  const r = rand(world);
  let interpretation;
  let faithDelta;
  let text;
  let aligned;
  if (intent === 'miracle') {
    if (r < 0.52) {
      interpretation = '은총'; faithDelta = 3.2; aligned = true;
      text = `사람들은 "${powerLabel}"을(를) 신의 은총으로 받아들이며 신앙이 깊어졌다.`;
    } else if (r < 0.72) {
      interpretation = '시험'; faithDelta = 1.0; aligned = true;
      text = `사람들은 "${powerLabel}"을(를) 신이 내린 시험이라 여기며 경건해졌다.`;
    } else if (r < 0.88) {
      interpretation = '이교의 속임수'; faithDelta = -2.4; aligned = false;
      text = `일부 지역은 "${powerLabel}"을(를) 이교의 속임수라 의심하며 신앙이 흔들렸다.`;
    } else {
      interpretation = '신탁'; faithDelta = 0.4; aligned = false;
      text = `학자들은 "${powerLabel}"을(를) 예언이자 신탁으로 해석했다.`;
    }
  } else {
    if (r < 0.42) {
      interpretation = '신의 징벌'; faithDelta = 2.6; aligned = true;
      text = `사람들은 "${powerLabel}"을(를) 죄에 대한 신의 징벌이라 여기며 두려움 속에 더욱 기도했다.`;
    } else if (r < 0.62) {
      interpretation = '시험'; faithDelta = 0.8; aligned = false;
      text = `사람들은 "${powerLabel}"을(를) 견뎌야 할 시험으로 받아들였다.`;
    } else if (r < 0.86) {
      interpretation = '불공정한 재앙'; faithDelta = -3.0; aligned = false;
      text = `사람들은 "${powerLabel}"이(가) 부당하다며 신을 원망하고 신앙을 등졌다.`;
    } else {
      interpretation = '자연의 섭리'; faithDelta = -0.8; aligned = false;
      text = `사람들은 "${powerLabel}"을(를) 자연의 섭리로 설명하려 들었다.`;
    }
  }
  const record = {
    id: world.religion.totalInterpretations + 1,
    totalSeconds: world.clock.totalSeconds,
    intent, powerLabel, targetName,
    interpretation, faithDelta, aligned, text
  };
  world.religion.totalInterpretations++;
  world.religion.interpretations.push(record);
  if (world.religion.interpretations.length > LIMITS.maxInterpretations) world.religion.interpretations.shift();

  /* 영향: 대상 국가 + 인접/전 세계 소폭 */
  let targetCountry = countryId ? (world.countries || []).find((c) => c.id === countryId) : null;
  if (!targetCountry && targetName) targetCountry = (world.countries || []).find((c) => c.name === targetName) || null;
  if (targetCountry) {
    shiftDevotion(world, targetCountry.id, faithDelta);
    for (const c of world.countries || []) {
      if (c.id !== targetCountry.id) c.devotion = clamp(round((c.devotion || 40) + faithDelta * 0.18, 1), 2, 99);
    }
  } else {
    shiftDevotion(world, null, faithDelta, { global: true });
  }
  recomputeFaith(world);

  if (!aligned) {
    /* 의도와 다른 해석은 역사에 남깁니다 */
    logEvent(world, {
      type: 'religion',
      title: `인간들의 해석: "${powerLabel}" → ${interpretation}`,
      text: text + (aligned ? '' : ' 신의 의도와 다른 해석이 퍼졌다.'),
      countryId: targetCountry ? targetCountry.id : null,
      place: targetCountry ? targetCountry.name : '전 세계',
      importance: 2
    });
  }
  return record;
}

/* 7게임 일마다 종교 조직·신앙도·확산·개혁 처리 */
export function advanceReligionWeek(world) {
  const countries = world.countries || [];
  if (!countries.length) return;
  const scienceAvg = world.science ? world.science.avgLevel : 50;
  for (const c of countries) {
    let delta = 0;
    /* 번영하면 신앙 완만한 변화, 과학이 높으면 소폭 하락, 극단적 빈곤/불안정하면 상승 */
    if ((c.unemployment || 0) > 0.15) delta += 0.25;
    if ((c.stability || 50) < 35) delta += 0.3;
    if ((c.stability || 50) > 70) delta -= 0.12;
    delta -= (scienceAvg - 50) * 0.006;
    if (c.government === 'theocracy') delta += 0.3;
    if (c.weatherSeverity) delta += c.weatherSeverity * 0.6;
    delta += (rand(world) - 0.5) * 0.5;
    c.devotion = clamp(round((c.devotion || 40) + delta, 1), 2, 99);

    const org = getOrgByCountry(world, c.id);
    if (org) {
      org.followers = Math.round(c.population * c.devotion / 100);
      org.influence = round(c.devotion * 0.5 + c.population / 1e8, 1);
      /* 개혁: 신앙도가 극단적으로 높거나 낮고 영향력이 큰 교단 */
      if (randChance(world, 0.03) && (c.devotion > 85 || c.devotion < 18)) {
        org.reformCount++;
        const newDoctrine = randPick(world, RELIGION_DOCTRINES);
        const prevDoc = org.doctrine;
        org.doctrine = newDoctrine;
        c.religionName = `${c.religionName.replace(/\s*개혁파$/, '')} 개혁파`;
        org.name = `${c.name} ${c.religionName} 교단`;
        if (c.devotion < 18) c.devotion = clamp(c.devotion + 8, 2, 99);
        logEvent(world, {
          type: 'religion',
          title: `${c.name}에서 종교 개혁 발생`,
          text: `교단의 교리가 "${prevDoc}"에서 "${newDoctrine}"(으)로 바뀌었다. (개혁 ${org.reformCount}회)`,
          countryId: c.id, place: c.name, importance: 3
        });
      }
      /* 확산: 영향력 높은 교단이 이웃 국가(문화권·거리 기반)로 퍼짐 */
      if (org.influence > 6 && randChance(world, 0.045)) {
        const neighbors = countries.filter((o) => o.id !== c.id && (o.devotion || 40) < c.devotion - 8);
        if (neighbors.length) {
          const target = neighbors[Math.floor(rand(world) * neighbors.length)];
          const oldReligion = target.religionName;
          target.religionName = c.religionName;
          target.devotion = clamp(target.devotion + 3, 2, 99);
          const targetOrg = getOrgByCountry(world, target.id);
          if (targetOrg) {
            targetOrg.doctrine = org.doctrine;
            targetOrg.name = `${target.name} ${target.religionName} 교단`;
          }
          logEvent(world, {
            type: 'religion',
            title: `${c.religionName}이(가) ${target.name}로 확산`,
            text: `${target.name}의 종교가 "${oldReligion}"에서 "${target.religionName}"(으)로 바뀌었다.`,
            countryId: target.id, place: target.name, importance: 2
          });
        }
      }
    }
  }
  recomputeFaith(world);
  /* 교단 지도자가 사망했는지 확인 */
  for (const org of world.religion.orgs || []) {
    if (!org.leaderId) continue;
    const leader = (world.humans || []).find((h) => h.id === org.leaderId);
    if (!leader || !leader.alive) {
      org.leaderId = null;
      const c = countries.find((x) => x.id === org.countryId);
      if (c) {
        logEvent(world, {
          type: 'religion',
          title: `${org.name} 지도자 자리 비움`,
          text: `${org.name}의 지도자가 세상을 떠나 새 지도자를 기다리고 있다.`,
          countryId: c.id, place: c.name, importance: 1
        });
      }
    }
  }
}

export function stepReligion(world, gameSeconds) {
  world.simAcc = world.simAcc || {};
  world.simAcc.religion = (world.simAcc.religion || 0) + gameSeconds;
  let iterations = 0;
  while (world.simAcc.religion >= SIM_INTERVALS.religion && iterations < 60) {
    world.simAcc.religion -= SIM_INTERVALS.religion;
    advanceReligionWeek(world);
    iterations++;
  }
}

export function religionSummary(world) {
  const r = world.religion;
  return {
    faith: r.faith,
    orgCount: r.orgs.length,
    miracles: r.miracles,
    disasters: r.disasters,
    interpretations: r.totalInterpretations,
    last: r.interpretations.length ? r.interpretations[r.interpretations.length - 1] : null
  };
}
