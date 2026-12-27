/*
 * PHASE 6 — 과학 기술 시스템
 * 12개 분야(농업·건축·의학·수학·물리학·화학·공학·교통·통신·컴퓨터·인공지능·우주과학)의
 * 수준(0~100)이 게임 시간에 따라 실제로 성장하고 시대(고대→중세→근대→현대→정보→우주)를 바꾸며
 * 경제·인구·군사력·연구 속도에 영향을 줍니다.
 */
import { SCIENCE_FIELDS, ERAS, ERA_LABELS, SIM_INTERVALS, LIMITS } from '../config/constants.js';
import { rand, clamp, round } from './rng.js';
import { logEvent } from './history.js';

export const INITIAL_LEVELS = {
  agriculture: 56, construction: 58, medicine: 61, mathematics: 60, physics: 58, chemistry: 56,
  engineering: 62, transport: 60, communication: 65, computer: 68, ai: 50, space: 55
};

export const FIELD_WEIGHT = {
  agriculture: 1.0, construction: 0.95, medicine: 1.0, mathematics: 0.9, physics: 0.9, chemistry: 0.9,
  engineering: 1.0, transport: 0.9, communication: 0.95, computer: 1.0, ai: 0.75, space: 0.7
};

export const DISCOVERY_TITLES = {
  agriculture: ['품종 개량', '관개 혁명', '농기계 발명', '유전자 작물'],
  construction: ['콘크리트 발명', '철골 구조', '초고층 건축', '스마트 도시 설계'],
  medicine: ['위생 개념 정립', '백신 개발', '항생제 발견', '유전자 치료'],
  mathematics: ['미적분 정립', '확률론 발전', '컴퓨팅 이론', '난제 증명'],
  physics: ['역학 법칙', '전자기학', '상대성이론', '양자컴퓨터 원리'],
  chemistry: ['원소 주기율표', '합성 화학', '신소재 개발', '분자 공학'],
  engineering: ['증기기관', '전력망', '정밀 제조', '나노 공학'],
  transport: ['철도 개통', '자동차 보급', '항공기 발명', '초고속 교통'],
  communication: ['전신 발명', '전화 보급', '인터넷 연결', '양자 통신'],
  computer: ['컴퓨터 발명', '개인용 PC 보급', '클라우드 컴퓨팅', '양자 프로세서'],
  ai: ['신경망 이론', '딥러닝 혁명', '범용 인공지능', '초지능'],
  space: ['인공위성 발사', '달 착륙', '화성 탐사', '항성간 항해']
};

export function initScience(world) {
  const fields = {};
  for (const f of SCIENCE_FIELDS) {
    const level = INITIAL_LEVELS[f.id] ?? 55;
    fields[f.id] = { id: f.id, level, milestone: Math.floor(level / 5) };
  }
  world.science = {
    fields,
    era: 'contemporary',
    avgLevel: 0,
    researchMultiplier: 1,
    lastEraChange: 0
  };
  const avg = computeAverageLevel(world.science);
  world.science.avgLevel = avg;
  world.science.era = eraForAverage(avg);
  /* 국가별 기술 편차(초기 실제 참고 기술 수준 기준) */
  if (world.countries) {
    for (const c of world.countries) {
      if (c.techOffset === undefined) c.techOffset = round((c.techLevel || 60) - avg, 1);
    }
  }
  return world.science;
}

export function computeAverageLevel(science) {
  let sum = 0;
  let n = 0;
  for (const f of SCIENCE_FIELDS) {
    const lv = science.fields[f.id] ? science.fields[f.id].level : 0;
    sum += clamp(lv, 0, 100);
    n++;
  }
  return n ? round(sum / n, 2) : 0;
}

export function eraForAverage(avg) {
  let key = ERAS[0].key;
  for (const e of ERAS) {
    if (avg >= e.min) key = e.key;
  }
  return key;
}

export function eraLabel(eraKey) {
  return ERA_LABELS[eraKey] || eraKey;
}

/* 과학 수준이 다른 시스템에 주는 실제 효과 배수 */
export function scienceEffects(world) {
  const f = (id) => (world.science && world.science.fields[id] ? world.science.fields[id].level : 50);
  const norm = (v, div) => 1 + (v - 50) / div;
  return {
    food: round(clamp(norm(f('agriculture'), 250), 0.6, 1.8), 3),
    health: round(clamp(norm(f('medicine'), 200), 0.5, 2.0), 3),
    research: round(clamp(norm(f('computer'), 300) * (0.7 + f('ai') / 100 * 0.6), 0.4, 3.5), 3),
    military: round(clamp(norm(f('engineering'), 200) * norm(f('physics'), 400), 0.5, 2.2), 3),
    trade: round(clamp(norm(f('transport'), 250) * norm(f('communication'), 300), 0.5, 2.2), 3),
    economy: round(clamp(norm(f('engineering'), 300) * norm(f('chemistry'), 350), 0.6, 2.0), 3),
    construction: round(clamp(norm(f('construction'), 250), 0.5, 2.0), 3),
    space: round(clamp(f('space') / 100, 0, 1), 3)
  };
}

export function totalPopulationBillions(world) {
  let pop = 0;
  for (const c of world.countries || []) pop += c.population || 0;
  for (const c of world.cities || []) if (!c.countryId) pop += c.population || 0;
  return Math.max(0.05, pop / 1e9);
}

/* 하루치 연구 진행 */
export function advanceScienceDay(world) {
  const s = world.science;
  const effects = scienceEffects(world);
  const popB = totalPopulationBillions(world);
  const eraIdx = ERAS.findIndex((e) => e.key === s.era);
  const eraBonus = 0.85 + eraIdx * 0.08;

  /* 나머지 분야 평균(인공지능·우주과학은 선행 분야에 의존) */
  const levelOf = (id) => s.fields[id].level;
  for (const f of SCIENCE_FIELDS) {
    const field = s.fields[f.id];
    let weight = FIELD_WEIGHT[f.id] ?? 1;
    if (f.id === 'ai') weight *= clamp(levelOf('computer') / 65, 0.2, 1.6);
    if (f.id === 'space') weight *= clamp((levelOf('physics') + levelOf('engineering')) / 130, 0.2, 1.5);
    if (f.id === 'medicine') weight *= effects.health > 0 ? 1 : 0.8;
    const diminishing = clamp(1 - field.level / 130, 0.08, 1);
    const gainPerDay = (0.008 + 0.0045 * popB) * eraBonus * effects.research * weight * diminishing * (0.85 + rand(world) * 0.3);
    const prev = field.level;
    field.level = round(clamp(prev + gainPerDay, 0, 100), 3);

    const newMilestone = Math.floor(field.level / 5);
    if (newMilestone > field.milestone) {
      field.milestone = newMilestone;
      const names = DISCOVERY_TITLES[f.id] || ['새 발견'];
      const title = names[Math.min(names.length - 1, Math.floor((newMilestone - 1) / 2))] || names[0];
      const country = (world.countries && world.countries.length)
        ? world.countries[Math.floor(rand(world) * world.countries.length)]
        : null;
      logEvent(world, {
        type: 'science',
        title: `과학 발견 — ${f.label}: ${title}`,
        text: `${f.label} 분야가 수준 ${Math.round(field.level)}에 도달하며 "${title}"이(가) 실현되었다. (${f.icon} ${f.label} ${field.level.toFixed(1)})`,
        countryId: country ? country.id : null,
        place: country ? country.name : '세계',
        importance: 2
      });
    }
  }

  const avg = computeAverageLevel(s);
  s.avgLevel = avg;
  const newEra = eraForAverage(avg);
  if (newEra !== s.era) {
    const oldLabel = eraLabel(s.era);
    s.era = newEra;
    s.lastEraChange = world.clock.totalSeconds;
    logEvent(world, {
      type: 'milestone',
      title: `시대 전환: ${oldLabel} → ${eraLabel(newEra)}`,
      text: `세계의 과학 수준이 평균 ${avg.toFixed(1)}에 이르러 ${eraLabel(newEra)}에 진입했다.`,
      place: '전 세계', importance: 4
    });
  }

  /* 국가 기술 수준 반영 */
  const eff = scienceEffects(world);
  for (const c of world.countries || []) {
    c.techLevel = round(clamp(avg + (c.techOffset || 0), 0, 100), 1);
    c.techEra = s.era;
  }
  return s.era;
}

export function stepScience(world, gameSeconds) {
  if (world.meta && world.meta.techFrozen) return;
  world.simAcc = world.simAcc || {};
  world.simAcc.science = (world.simAcc.science || 0) + gameSeconds;
  let iterations = 0;
  while (world.simAcc.science >= SIM_INTERVALS.science && iterations < LIMITS.maxCatchupDays) {
    world.simAcc.science -= SIM_INTERVALS.science;
    advanceScienceDay(world);
    iterations++;
  }
}

export function scienceProgress(world) {
  const s = world.science;
  const idx = ERAS.findIndex((e) => e.key === s.era);
  const next = ERAS[idx + 1] || null;
  return {
    avg: s.avgLevel,
    era: s.era,
    eraLabel: eraLabel(s.era),
    nextEra: next ? next.key : null,
    nextEraLabel: next ? next.label : null,
    nextMin: next ? next.min : 100,
    progress: next ? clamp((s.avgLevel - ERAS[idx].min) / (next.min - ERAS[idx].min), 0, 1) : 1
  };
}
