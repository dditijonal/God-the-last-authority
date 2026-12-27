/*
 * v2.0.0 — 인간 시점 생활 액션 시스템 (순수 시뮬레이션 로직 · 단위 테스트 대상)
 *  - 공통 일상: 일하기 · 운동 · 식사/휴식 · 학습 · 대화 · 강도
 *  - 직업 전용: 정치(지도자·정치인) · 전도/기도(성직자) · 연구(학자·과학자·기술자) ·
 *    순찰/훈련(군인·경찰) · 거래/투자(상인·기업가) · 농사 · 노동 · 진료 · 창작 · 가르치기 · 탐험
 *  - 총기: 살인범 제압(체포) / 일반 NPC·허공 오발(치안 하락)
 * 모든 효과는 human·city·country·science·religion·history 데이터에 실제로 반영됩니다.
 */
import {
  JOBS, TALENTS, SCIENCE_FIELDS, LIMITS
} from '../config/constants.js';
import { rand, randInt, randFloat, randChance, clamp, round } from './rng.js';
import { secondsToParts, DAY } from './time.js';
import { logEvent } from './history.js';
import { JOB_DAILY_INCOME, findHuman, findCity, findCountry, addMemory, linkRelationship, socialStatusFor, createNotableHuman } from './humans.js';
import { computeAverageLevel, eraForAverage, eraLabel } from './science.js';
import { shiftDevotion } from './religion.js';
import { getRelation, recomputeTradeBonuses } from './diplomacy.js';
import {
  powerSubdueCriminal, powerGunIncident, isCriminalRole
} from './powers.js';

function yearOf(world) { return secondsToParts(world.clock.totalSeconds).year; }

function skillKey(h) {
  const t = (h.talents && h.talents[0]) || '학문';
  return t;
}
function gainSkill(h, amount) {
  const key = skillKey(h);
  if (!h.skills) h.skills = {};
  h.skills[key] = clamp(round((h.skills[key] || 20) + amount, 2), 0, 100);
  return key;
}

/* ── 직업별 전용 액션 정의 ─────────────────────────────── */
export const JOB_ACTIONS = [
  { id: 'politics', icon: '🏛', label: '정치·연설', jobs: ['정치인'], leader: true, desc: '연설·정책으로 국가 안정·경제·군사·외교에 영향' },
  { id: 'preach', icon: '✝', label: '전도·기도', jobs: ['성직자'], desc: '도시 신앙도 상승 + 주민 개종' },
  { id: 'research', icon: '🔬', label: '연구', jobs: ['학자', '과학자', '기술자'], desc: '국가 과학 연구 수준 상승' },
  { id: 'patrol', icon: '🛡', label: '순찰·훈련', jobs: ['군인', '경찰'], desc: '군사력·치안 상승, 건강 상승' },
  { id: 'trade', icon: '💰', label: '거래·투자', jobs: ['상인', '기업가'], desc: '손익 변동이 큰 재산 거래' },
  { id: 'farm', icon: '🌾', label: '농사·어업', jobs: ['농부', '어부'], desc: '소득 + 식량 생산 상승' },
  { id: 'labor', icon: '🔨', label: '노동·제작', jobs: ['노동자', '장인', '건축가'], desc: '소득 + 산업 생산 상승' },
  { id: 'heal', icon: '⚕️', label: '진료', jobs: ['의사', '치료사'], desc: '건강 회복 + 의학 연구 상승' },
  { id: 'create', icon: '🎨', label: '창작', jobs: ['예술가', '음악가', '작가', '요리사'], desc: '행복·명성·문화 상승' },
  { id: 'teach', icon: '🏫', label: '가르치기', jobs: ['교사'], desc: '지능·과학 연구·명성 상승' },
  { id: 'explore', icon: '🧭', label: '탐험', jobs: ['탐험가'], desc: '명성·지능·재산 상승' }
];

export const COMMON_ACTIONS = [
  { id: 'family', icon: '💑', label: '결혼·출산', desc: '가까운 인연과 결혼하거나 2세를 얻음 (건전한 가족 시뮬레이션)' },
  { id: 'work', icon: '💼', label: '일하기', desc: '직업 소득 + 숙련 상승' },
  { id: 'exercise', icon: '🏃', label: '운동', desc: '건강·행복 상승' },
  { id: 'meal', icon: '🍜', label: '식사·휴식', desc: '건강·행복 회복 (소액 지출)' },
  { id: 'study', icon: '📚', label: '학습', desc: '지능 + 국가 과학 연구 상승' },
  { id: 'talk', icon: '💬', label: '대화', desc: '가까운 NPC와 관계 상승' },
  { id: 'rob', icon: '🕶', label: '강도', desc: '성공 시 큰 재산, 실패 시 벌금·부상' }
];

export const HUMAN_ACTION_MAP = {};
for (const a of [...JOB_ACTIONS, ...COMMON_ACTIONS]) HUMAN_ACTION_MAP[a.id] = a;

export function jobActionFor(human) {
  if (!human) return null;
  if (human.isLeader) {
    const leaderAct = JOB_ACTIONS.find((a) => a.leader);
    if (leaderAct) return leaderAct;
  }
  return JOB_ACTIONS.find((a) => a.jobs.includes(human.job)) || null;
}

/* UI 액션 바 목록: 직업 전용(강조) 1개 + 공통 6개 */
export function getAvailableHumanActions(human) {
  const list = [];
  const job = jobActionFor(human);
  if (job) list.push({ ...job, primary: true });
  for (const a of COMMON_ACTIONS) list.push({ ...a, primary: false });
  return list;
}

function regionOf(world, human) {
  const city = findCity(world, human.cityId);
  const country = human.countryId ? findCountry(world, human.countryId) : (city && city.countryId ? findCountry(world, city.countryId) : null);
  return { city, country };
}

function history(world, opts) { return logEvent(world, opts); }

/* ── 메인: 인간 행동 실행 ──────────────────────────────── */
export function performHumanAction(world, human, actionId, ctx = {}) {
  if (!world || !human) return { ok: false, message: '실행할 인물이 없습니다' };
  if (!human.alive) return { ok: false, message: '이미 사망한 인물입니다' };
  switch (actionId) {
    case 'family': return doFamily(world, human, ctx);
    case 'work': return doWork(world, human);
    case 'exercise': return doExercise(world, human);
    case 'meal': return doMeal(world, human);
    case 'study': return doStudy(world, human);
    case 'talk': return doTalk(world, human, ctx);
    case 'rob': return doRob(world, human, ctx);
    case 'politics': return doPolitics(world, human);
    case 'preach': return doPreach(world, human, ctx);
    case 'research': return doResearch(world, human);
    case 'patrol': return doPatrol(world, human);
    case 'trade': return doTrade(world, human);
    case 'farm': return doFarm(world, human);
    case 'labor': return doLabor(world, human);
    case 'heal': return doHeal(world, human);
    case 'create': return doCreate(world, human);
    case 'teach': return doTeach(world, human);
    case 'explore': return doExplore(world, human);
    default: return { ok: false, message: `알 수 없는 행동입니다: ${actionId}` };
  }
}

function finish(human, message, extra = {}) {
  human.socialStatus = socialStatusFor(human.job, human.wealth, human.isLeader);
  return { ok: true, message, ...extra };
}

/* ── 가족: 결혼·출산 (건전한 심즈 스타일 가족 시뮬레이션) ── */
function doFamily(world, human, ctx) {
  const { city, country } = regionOf(world, human);
  if (human.age < 18) return { ok: false, message: '성인이 된 뒤에 가정을 꾸릴 수 있어요.' };
  let partner = null;
  if (human.family && human.family.spouseId) partner = findHuman(world, human.family.spouseId);
  if (!partner && ctx && ctx.npcHumanId && ctx.npcHumanId !== human.id) {
    const cand = findHuman(world, ctx.npcHumanId);
    if (cand && cand.alive && cand.age >= 18) partner = cand;
  }
  if (!partner) {
    const cands = (world.humans || []).filter((o) => o.alive && o.id !== human.id && o.age >= 18 && o.age <= 60 && o.cityId === human.cityId && !(o.family && o.family.spouseId && o.family.spouseId !== human.id));
    partner = cands.sort((a, b) => (b.relationships[human.id] ? b.relationships[human.id].opinion : -100) - (a.relationships[human.id] ? a.relationships[human.id].opinion : -100))[0] || null;
  }
  if (!partner) {
    const any = (world.humans || []).filter((o) => o.alive && o.id !== human.id && o.age >= 18 && o.age <= 60);
    partner = any[0] || null;
  }
  if (!partner) return { ok: false, message: '결혼하거나 2세를 낳을 상대가 없습니다.' };
  let marriedNow = false;
  if (!human.family.spouseId || human.family.spouseId !== partner.id) {
    human.family.spouseId = partner.id; partner.family.spouseId = human.id;
    human.family.spouseName = partner.name; partner.family.spouseName = human.name;
    linkRelationship(world, human, partner, '배우자', 90);
    marriedNow = true;
    addMemory(human, yearOf(world), `${partner.name}과(와) 결혼해 가정을 이루었다`);
    addMemory(partner, yearOf(world), `${human.name}과(와) 결혼해 가정을 이루었다`);
    world.humanStats.marriages = (world.humanStats.marriages || 0) + 1;
    history(world, {
      type: 'human', title: `💑 ${human.name} ♥ ${partner.name} 결혼`,
      text: `${city ? city.name : ''}의 ${human.job} ${human.name}과(와) ${partner.job} ${partner.name}이(가) 부부가 되어 가정을 꾸렸다.`,
      cityId: human.cityId, countryId: city ? city.countryId : null, humanIds: [human.id, partner.id],
      place: city ? city.name : '', importance: 3
    });
  }
  /* 2세 탄생: 부모의 지능·재능·도시·종교·가계를 물려받음 */
  const twins = randChance(world, 0.16);
  const kids = [];
  const n = twins ? 2 : 1;
  for (let i = 0; i < n; i++) {
    const gender = randChance(world, 0.5) ? 'male' : 'female';
    const inheritedInt = clamp(Math.round((human.intelligence + partner.intelligence) / 2 + randInt(world, -6, 8)), 1, 100);
    const talents = Array.from(new Set([...(human.talents || []), ...(partner.talents || [])].slice(0, 3)));
    if (!talents.length) talents.push('학문');
    const child = createNotableHuman(world, {
      cityId: human.cityId, age: 0, gender, intelligence: inheritedInt, talents,
      parents: [human.name, partner.name], force: true, createdBy: 'birth', silent: true,
      belief: human.belief
    });
    if (!child) break;
    child.family.parentIds = [human.id, partner.id];
    child.family.spouseId = null; child.family.spouseName = null; child.family.childrenNames = [];
    child.religion = human.religion || child.religion;
    child.job = '어린이';
    human.family.children = human.family.children || [];
    partner.family.children = partner.family.children || [];
    human.family.children.push(child.id); partner.family.children.push(child.id);
    human.family.childrenNames = human.family.childrenNames || [];
    partner.family.childrenNames = partner.family.childrenNames || [];
    human.family.childrenNames.push(child.name); partner.family.childrenNames.push(child.name);
    kids.push(child);
    world.humanStats.notableBirths = (world.humanStats.notableBirths || 0) + 1;
    addMemory(child, yearOf(world), `${human.name}과(와) ${partner.name} 사이에서 태어났다`);
  }
  if (!kids.length) return { ok: false, message: '주요 인물 한도에 도달해 2세를 등록하지 못했습니다.' };
  addMemory(human, yearOf(world), kids.length > 1 ? `쌍둥이 ${kids.map((k) => k.name).join(', ')}이(가) 태어났다` : `${kids[0].name}이(가) 태어났다`);
  addMemory(partner, yearOf(world), kids.length > 1 ? `쌍둥이 ${kids.map((k) => k.name).join(', ')}이(가) 태어났다` : `${kids[0].name}이(가) 태어났다`);
  human.mood = clamp((human.mood || 50) + 14, 0, 100);
  partner.mood = clamp((partner.mood || 50) + 14, 0, 100);
  human.wealth = Math.max(0, Math.round((human.wealth || 0) - 200));
  if (country) country.population += kids.length;
  if (city) city.population += kids.length;
  const kidNames = kids.map((k) => `${k.name}(${k.gender === 'male' ? '남' : '여'})`).join(', ');
  history(world, {
    type: 'human', title: `👶 ${twins ? '쌍둥이 ' : ''}2세 탄생 — ${kidNames}`,
    text: `${human.name}과(와) ${partner.name} 사이에 ${twins ? '쌍둥이 ' : ''}${kids.length}명의 아이가 태어났다. 부모의 지능과 재능을 물려받았다.`,
    cityId: human.cityId, countryId: city ? city.countryId : null, humanIds: [human.id, partner.id, ...kids.map((k) => k.id)],
    place: city ? city.name : '', importance: 4
  });
  world.humanStats.familyActs = (world.humanStats.familyActs || 0) + 1;
  return finish(human, `${marriedNow ? `💑 ${partner.name}과(와) 결혼했습니다! ` : ''}👶 ${twins ? '쌍둥이 ' : ''}${kids.length}명의 2세가 태어났어요: ${kidNames}`, {
    effects: { children: kids.length, married: marriedNow }, reaction: twins ? '👶👶' : '👶', animation: 'family',
    npcReaction: '💕', select: { kind: 'human', id: kids[0].id }, newbornIds: kids.map((k) => k.id), partnerId: partner.id, history: true
  });
}

/* ── 공통 일상 ─────────────────────────────────────────── */
function doWork(world, human) {
  const { city, country } = regionOf(world, human);
  const daily = JOB_DAILY_INCOME[human.job] || 8;
  const income = Math.max(1, Math.round(daily * 1.2 * (0.75 + human.intelligence / 200) * (human.isLeader ? 2 : 1) * randFloat(world, 0.9, 1.2)));
  human.wealth = Math.round((human.wealth || 0) + income);
  human.health = clamp(round(human.health - 1.5, 1), 1, 100);
  human.mood = clamp((human.mood || 50) - 1, 0, 100);
  human.action = `${human.job} 노동`;
  const sk = gainSkill(human, 0.6);
  if (country && country.economy) {
    country.economy.gdp = round(country.economy.gdp * 1.0003, 3);
    country.economy.production = round((country.economy.production || country.economy.gdp * 0.7) * 1.0002, 2);
  }
  if (randChance(world, 0.25)) addMemory(human, yearOf(world), `${human.job}(으)로 묵묵히 일해 $${income}을(를) 벌었다`);
  return finish(human, `💼 ${human.job} 일을 마쳤어요! +$${income} 벌었어요 (${sk} 숙련↑, 피곤함 조금 증가)`, {
    effects: { income, health: -1.5 }, reaction: '💰', animation: 'work'
  });
}

function doExercise(world, human) {
  const hBefore = human.health;
  human.health = clamp(round(human.health + 4, 1), 1, 100);
  human.mood = clamp((human.mood || 50) + 6, 0, 100);
  human.action = '운동';
  addMemory(human, yearOf(world), '운동으로 몸과 마음이 상쾌해졌다');
  return finish(human, `🏃 운동 완료! 건강 +${round(human.health - hBefore, 1)}, 행복 +6`, {
    effects: { health: human.health - hBefore, mood: 6 }, reaction: '❤️', animation: 'exercise'
  });
}

function doMeal(world, human) {
  const cost = Math.min(Math.round((human.wealth || 0) * 0.02), 25);
  const free = human.wealth < 10;
  if (!free) human.wealth = Math.max(0, Math.round(human.wealth - cost));
  human.health = clamp(round(human.health + 5, 1), 1, 100);
  human.mood = clamp((human.mood || 50) + 8, 0, 100);
  human.action = '식사·휴식';
  return finish(human, free
    ? `🍜 공원 벤치에서 무료로 휴식했어요! 건강 +5, 행복 +8`
    : `🍜 든든한 한 끼와 휴식! 건강 +5, 행복 +8 (-$${cost})`, {
    effects: { health: 5, mood: 8, cost: free ? 0 : cost }, reaction: '😋', animation: 'meal'
  });
}

function doStudy(world, human) {
  const before = human.intelligence;
  human.intelligence = clamp(human.intelligence + 1, 1, 100);
  human.mood = clamp((human.mood || 50) + 1, 0, 100);
  human.action = '학습';
  let sciMsg = '';
  const fields = SCIENCE_FIELDS;
  const f = fields[Math.floor(rand(world) * fields.length)];
  const s = world.science;
  if (s && s.fields && s.fields[f.id]) {
    s.fields[f.id].level = round(clamp(s.fields[f.id].level + 0.2, 0, 100), 2);
    const avg = computeAverageLevel(s);
    s.avgLevel = avg;
    const newEra = eraForAverage(avg);
    if (newEra !== s.era) {
      const oldEra = s.era;
      s.era = newEra;
      s.lastEraChange = world.clock.totalSeconds;
      logEvent(world, {
        type: 'milestone', title: `시대 전환: ${eraLabel(oldEra)} → ${eraLabel(newEra)}`,
        text: `${human.name}의 배움과 연구가 쌓여 세계가 ${eraLabel(newEra)}에 진입했다. (평균 ${avg})`,
        place: '전 세계', importance: 4
      });
    }
    sciMsg = ` · ${f.label} 연구 +0.2`;
  }
  gainSkill(human, 0.5);
  return finish(human, `📚 열심히 공부했어요! 지능 +${round(human.intelligence - before, 1)}${sciMsg}`, {
    effects: { intelligence: human.intelligence - before, scienceField: f.id }, reaction: '📚', animation: 'study'
  });
}

function doTalk(world, human, ctx) {
  const other = ctx.npcHumanId ? findHuman(world, ctx.npcHumanId) : null;
  human.mood = clamp((human.mood || 50) + 4, 0, 100);
  human.action = '대화';
  if (other && other.alive && other.id !== human.id) {
    const existing = human.relationships[other.id];
    let rel = existing;
    if (!rel) {
      linkRelationship(world, human, other, 'friend', randInt(world, 25, 45));
      rel = human.relationships[other.id];
    } else {
      rel.opinion = clamp(rel.opinion + 8, -100, 100);
      if (other.relationships[human.id]) other.relationships[human.id].opinion = clamp(other.relationships[human.id].opinion + 8, -100, 100);
      if (rel.opinion > 55 && rel.type === 'rival') {
        rel.type = 'friend';
        human.rivals = human.rivals.filter((id) => id !== other.id);
        other.rivals = other.rivals.filter((id) => id !== human.id);
        if (!human.friends.includes(other.id)) human.friends.push(other.id);
        if (!other.friends.includes(human.id)) other.friends.push(human.id);
      }
    }
    addMemory(human, yearOf(world), `${other.name}(${other.job})과(와) ${ctx.cityName || '거리'}에서 이야기를 나눴다`);
    addMemory(other, yearOf(world), `${human.name}과(와) 대화를 나눴다`);
    world.humanStats.interactions = (world.humanStats.interactions || 0) + 1;
    return finish(human, `💬 ${other.name}(${other.job})과(와) 대화했어요. 호감도 +8 (${Math.round(rel.opinion)})`, {
      effects: { opinion: 8, otherId: other.id }, reaction: '💬', animation: 'talk', npcReaction: '😊'
    });
  }
  addMemory(human, yearOf(world), '거리에서 낯선 주민과 짧은 이야기를 나눴다');
  return finish(human, `💬 지나가던 주민과 인사를 나눴어요. 기분이 좋아졌어요 (행복 +4)`, {
    effects: { mood: 4 }, reaction: '💬', animation: 'talk', npcReaction: '😊'
  });
}

function doRob(world, human, ctx) {
  const { city, country } = regionOf(world, human);
  const target = ctx.npcHumanId ? findHuman(world, ctx.npcHumanId) : null;
  const targetValid = target && target.alive && target.id !== human.id;
  let chance = 0.34 + human.intelligence / 400;
  if ((human.talents || []).includes('전투')) chance += 0.12;
  if ((human.talents || []).includes('설득')) chance += 0.05;
  chance += ((human.personality && human.personality['야망']) || 50) / 1000;
  chance = clamp(chance, 0.15, 0.85);
  const success = rand(world) < chance;
  const cityName = city ? city.name : '거리';
  if (success) {
    let loot;
    if (targetValid) {
      loot = clamp(Math.round((target.wealth || 100) * randFloat(world, 0.15, 0.35)), 15, 5000);
      target.wealth = Math.max(0, Math.round((target.wealth || 0) - loot));
      linkRelationship(world, human, target, 'rival', -randInt(world, 55, 85));
      addMemory(target, yearOf(world), `${human.name}에게 강도 피해를 입었다 ($${loot})`);
      human.fame = Math.max(0, (human.fame || 0) - 8);
    } else {
      loot = randInt(world, 60, 420);
      human.fame = Math.max(0, (human.fame || 0) - 5);
    }
    human.wealth = Math.round((human.wealth || 0) + loot);
    human.mood = clamp((human.mood || 50) + 5, 0, 100);
    human.action = '강도';
    addMemory(human, yearOf(world), `강도에 성공해 $${loot}을(를) 빼앗았다`);
    if (city) {
      city.crime = clamp(round((city.crime || 0) + 6, 1), 0, 100);
      city.unrest = clamp(round((city.unrest || 0) + 3, 1), 0, 100);
    }
    if (country) {
      country.stability = clamp(round((country.stability || 50) - 1.5, 1), 1, 100);
      shiftDevotion(world, country.id, -1.5);
    }
    const detail = targetValid
      ? `${human.name}이(가) ${target.name}에게서 $${loot}을(를) 강탈했다. 목격자들이 경찰에 신고했다.`
      : `${human.name}이(가) ${cityName}에서 강도를 벌여 $${loot}을(를) 빼앗았다. 목격자들이 경찰에 신고했다.`;
    history(world, {
      type: 'human', title: `🕶 강도 사건 — ${cityName}`,
      text: detail, cityId: city ? city.id : null, countryId: city ? city.countryId : null,
      humanIds: targetValid ? [human.id, target.id] : [human.id], place: cityName, importance: 3
    });
    return finish(human, `🕶 강도 성공! $${loot}을(를) 훔쳤어요. 목격자가 경찰에 신고했습니다. (명성↓, 신앙↓)`, {
      effects: { wealth: loot, crime: 6, opinion: targetValid ? -70 : 0 }, reaction: '💰', animation: 'rob',
      npcReaction: '💢', history: true
    });
  }
  /* 실패: 부상 + 벌금 + 역사 기록 */
  const fine = Math.min(human.wealth || 0, randInt(world, 40, 140));
  human.wealth = Math.max(0, Math.round((human.wealth || 0) - fine));
  human.health = clamp(round(human.health - randInt(world, 10, 18), 1), 1, 100);
  human.fame = Math.max(0, (human.fame || 0) - 3);
  human.action = '강도 미수';
  addMemory(human, yearOf(world), '강도를 시도하다 붙잡혀 벌금을 물었다');
  if (city) city.crime = clamp(round((city.crime || 0) + 2, 1), 0, 100);
  history(world, {
    type: 'human', title: `🚨 강도 미수 검거 — ${cityName}`,
    text: `${human.name}이(가) 강도를 시도하다 경찰에 붙잡혔다. 벌금 $${fine}, 지역 치안이 들썩였다.`,
    cityId: city ? city.id : null, countryId: city ? city.countryId : null, humanId: human.id, place: cityName, importance: 2
  });
  return finish(human, `🚨 강도 실패! 경찰에 붙잡혀 벌금 $${fine}과 부상을 입었어요.`, {
    effects: { wealth: -fine, health: -12 }, reaction: '💢', animation: 'rob', npcReaction: '🚨', history: true
  });
}

/* ── 직업 전용 액션 ────────────────────────────────────── */
function doPolitics(world, human) {
  const { city, country } = regionOf(world, human);
  if (!country) {
    human.fame = (human.fame || 0) + 2;
    human.mood = clamp((human.mood || 50) + 3, 0, 100);
    return finish(human, '🏛 무국적 지대에서 연설했지만 큰 반향은 없었어요. 명성 +2', { reaction: '📣', animation: 'politics' });
  }
  const leaderMul = human.isLeader ? 1.5 : 1;
  const roll = randInt(world, 0, 2);
  let title; let detail; let npcReaction; let msg;
  if (roll === 0) {
    /* 연설: 안정·명성 상승, 주변 환호 */
    const st = Math.round(4 * leaderMul);
    country.stability = clamp(round((country.stability || 50) + st, 1), 1, 100);
    human.fame = (human.fame || 0) + Math.round(5 * leaderMul);
    human.mood = clamp((human.mood || 50) + 6, 0, 100);
    title = `📣 ${human.name}의 연설 — ${country.name}`;
    detail = `${country.name}의 ${human.job} ${human.name}이(가) 거리 연설로 국민을 결집시켰다. 안정도 +${st}, 명성 +${Math.round(5 * leaderMul)}. 군중이 환호했다.`;
    npcReaction = randChance(world, 0.75) ? '📣' : '😠';
    msg = `📣 열렬한 연설! ${country.name} 안정도 +${st}, 명성 상승 (군중 반응 ${npcReaction})`;
  } else if (roll === 1) {
    /* 경제 정책: GDP·국고·세율, 일부 반발 */
    const gdpUp = round(country.economy.gdp * 0.012 * leaderMul, 2);
    country.economy.gdp = round(country.economy.gdp + gdpUp, 2);
    country.economy.treasury = round(country.economy.treasury + gdpUp * 0.2, 2);
    country.economy.taxRate = clamp(round((country.economy.taxRate || 0.2) + 0.005, 3), 0.05, 0.45);
    country.stability = clamp(round((country.stability || 50) + 1, 1), 1, 100);
    human.fame = (human.fame || 0) + 3;
    title = `🏛 경제 정책 발표 — ${country.name}`;
    detail = `${human.name}이(가) 새 경제 정책을 발표했다. GDP +${gdpUp}, 국고 증가, 세율 ${Math.round(country.economy.taxRate * 100)}%. 일부 시민은 세금 인상에 불만을 드러냈다.`;
    npcReaction = randChance(world, 0.6) ? '✨' : '😠';
    msg = `🏛 경제 정책 발표! GDP +${gdpUp}, 국고↑ (반응 ${npcReaction})`;
  } else {
    /* 군사·외교 강경책: 군사력↑, 이웃 긴장 */
    country.military = clamp(round((country.military || 20) + 1.5 * leaderMul, 1), 0, 100);
    country.stability = clamp(round((country.stability || 50) - 1, 1), 1, 100);
    let tense = 0;
    for (const rel of Object.values(world.diplomacy.relations || {})) {
      if (rel.a === country.id || rel.b === country.id) {
        rel.opinion = clamp(rel.opinion - 4, -100, 100);
        tense++;
      }
    }
    human.fame = (human.fame || 0) + 2;
    title = `🪖 군사 강경책 — ${country.name}`;
    detail = `${human.name}이(가) 군사력 강화를 선언했다. 군사력 +${round(1.5 * leaderMul, 1)}, 주변 ${tense}개국과의 외교 긴장이 높아졌다.`;
    npcReaction = '😠';
    msg = `🪖 군사 강화! 군사력 +${round(1.5 * leaderMul, 1)}, 외교 긴장↑ (주변국 반발)`;
  }
  const key = `politics_${human.id}`;
  human.action = '정치 활동';
  addMemory(human, yearOf(world), title.replace(/^[^\s]+\s/, ''));
  world.humanStats.politicsActs = (world.humanStats.politicsActs || 0) + 1;
  history(world, {
    type: 'human', title, text: detail, cityId: city ? city.id : null, countryId: country.id,
    humanId: human.id, place: country.name, importance: 3
  });
  void key;
  return finish(human, msg, { effects: { stability: country.stability }, reaction: '🏛', animation: 'politics', npcReaction, history: true });
}

function doPreach(world, human, ctx) {
  const { city, country } = regionOf(world, human);
  const delta = 2.5;
  if (country) shiftDevotion(world, country.id, delta);
  else shiftDevotion(world, null, delta * 0.3, { global: true });
  human.fame = (human.fame || 0) + 2;
  human.mood = clamp((human.mood || 50) + 5, 0, 100);
  human.action = '전도·기도';
  let converted = null;
  const other = ctx.npcHumanId ? findHuman(world, ctx.npcHumanId) : null;
  if (other && other.alive && other.id !== human.id) {
    other.religion = human.religion;
    other.belief = '신을 깊이 믿는다';
    if (other.relationships[human.id]) other.relationships[human.id].opinion = clamp(other.relationships[human.id].opinion + 5, -100, 100);
    addMemory(other, yearOf(world), `${human.name}의 설교를 듣고 ${human.religion}(으)로 개종했다`);
    converted = other.name;
  }
  addMemory(human, yearOf(world), `${city ? city.name : '세계'}에서 전도와 기도를 드렸다`);
  const org = (world.religion.orgs || []).find((o) => o.countryId === (country ? country.id : null));
  if (org) org.influence = round((org.influence || 0) + 0.5, 1);
  world.humanStats.preachCount = (world.humanStats.preachCount || 0) + 1;
  const detail = `${human.name}이(가) ${city ? city.name : '거리'}에서 전도하고 기도했다. ${country ? country.name : '세계'} 신앙도 +${delta}${converted ? `, ${converted}이(가) 개종했다` : ''}.`;
  history(world, {
    type: 'religion', title: `✝ 전도·기도 — ${human.name}`,
    text: detail, cityId: city ? city.id : null, countryId: country ? country.id : null,
    humanId: human.id, place: city ? city.name : '전 세계', importance: 2
  });
  return finish(human, `✝ 전도와 기도! ${country ? country.name + ' ' : ''}신앙도 +${delta}${converted ? ` · ${converted} 개종!` : ''}`, {
    effects: { devotion: delta, converted }, reaction: '✝️', animation: 'preach', npcReaction: '🙏', history: true
  });
}

function doResearch(world, human) {
  const { country } = regionOf(world, human);
  const s = world.science;
  const picks = [];
  const fields = SCIENCE_FIELDS.slice();
  for (let i = 0; i < 2; i++) {
    const idx = Math.floor(rand(world) * fields.length);
    picks.push(fields.splice(idx, 1)[0]);
  }
  let gain = 0.45 * (0.8 + human.intelligence / 200);
  for (const f of picks) {
    if (s && s.fields && s.fields[f.id]) {
      s.fields[f.id].level = round(clamp(s.fields[f.id].level + gain, 0, 100), 2);
    }
  }
  let eraChanged = null;
  if (s && s.fields) {
    const avg = computeAverageLevel(s);
    s.avgLevel = avg;
    const newEra = eraForAverage(avg);
    if (newEra !== s.era) {
      const oldEra = s.era;
      s.era = newEra;
      s.lastEraChange = world.clock.totalSeconds;
      eraChanged = { from: oldEra, to: newEra };
      logEvent(world, {
        type: 'milestone', title: `시대 전환: ${eraLabel(oldEra)} → ${eraLabel(newEra)}`,
        text: `${human.name}의 연구 성과가 세계를 ${eraLabel(newEra)}(으)로 이끌었다. (평균 ${avg})`,
        place: '전 세계', importance: 4
      });
    }
    for (const c of world.countries || []) c.techLevel = round(clamp(avg + (c.techOffset || 0), 0, 100), 1);
  }
  human.intelligence = clamp(human.intelligence + 1, 1, 100);
  human.fame = (human.fame || 0) + 3;
  human.action = '연구';
  gainSkill(human, 0.8);
  addMemory(human, yearOf(world), `${picks.map((p) => p.label).join('·')} 분야를 연구했다`);
  const detail = `${human.name}이(가) ${picks.map((p) => p.label).join('·')} 분야를 연구해科学 수준을 +${round(gain, 2)} 끌어올렸다.${eraChanged ? ` 시대 전환: ${eraLabel(eraChanged.to)}!` : ''}`.replace('科学', '과학');
  history(world, {
    type: 'science', title: `🔬 연구 성과 — ${human.name}`,
    text: detail, cityId: human.cityId, countryId: country ? country.id : null,
    humanId: human.id, place: country ? country.name : '세계', importance: 2
  });
  return finish(human, `🔬 연구 성공! ${picks.map((p) => p.label).join('·')} +${round(gain, 2)}, 지능 +1${eraChanged ? ' — 시대 전환!' : ''}`, {
    effects: { science: gain, fields: picks.map((p) => p.id) }, reaction: '🔬', animation: 'research', history: true
  });
}

function doPatrol(world, human) {
  const { city, country } = regionOf(world, human);
  const mil = round(1.5 + human.intelligence / 150, 1);
  if (country) {
    country.military = clamp(round((country.military || 20) + mil, 1), 0, 100);
    country.stability = clamp(round((country.stability || 50) + 1.5, 1), 1, 100);
  }
  if (city) city.crime = Math.max(0, round((city.crime || 0) - 4, 1));
  human.health = clamp(round(human.health + 2, 1), 1, 100);
  human.fame = (human.fame || 0) + 2;
  human.action = '순찰·훈련';
  gainSkill(human, 0.5);
  addMemory(human, yearOf(world), '순찰과 훈련으로 도시 치안을 지켰다');
  world.humanStats.patrolCount = (world.humanStats.patrolCount || 0) + 1;
  const detail = `${human.name}이(가) ${city ? city.name : '국경'}을 순찰하고 훈련했다. ${country ? country.name + ' 군사력 +' + mil + ', ' : ''}치안이 개선되었다.`;
  history(world, {
    type: 'human', title: `🛡 순찰·훈련 — ${human.name}`,
    text: detail, cityId: city ? city.id : null, countryId: country ? country.id : null,
    humanId: human.id, place: city ? city.name : '', importance: 2
  });
  return finish(human, `🛡 순찰·훈련 완료! ${country ? '군사력 +' + mil + ', ' : ''}치안 개선, 건강 +2`, {
    effects: { military: mil, health: 2 }, reaction: '🛡', animation: 'patrol', history: true
  });
}

function doTrade(world, human) {
  const { city, country } = regionOf(world, human);
  const base = Math.max(50, human.wealth || 0);
  const win = randChance(world, 0.56 + (human.intelligence - 50) / 500);
  if (win) {
    const profit = Math.round(base * randFloat(world, 0.05, 0.18));
    human.wealth = Math.round((human.wealth || 0) + profit);
    if (country && country.economy) country.economy.gdp = round(country.economy.gdp * 1.0006, 3);
    if (city) city.population = city.population;
    human.mood = clamp((human.mood || 50) + 5, 0, 100);
    human.action = '거래·투자';
    addMemory(human, yearOf(world), `투자에 성공해 $${profit}의 수익을 올렸다`);
    history(world, {
      type: 'human', title: `💰 거래 성공 — ${human.name}`,
      text: `${human.job} ${human.name}이(가) ${city ? city.name : '시장'}에서 거래에 성공해 $${profit}의 수익을 올렸다.`,
      cityId: city ? city.id : null, countryId: country ? country.id : null, humanId: human.id, place: city ? city.name : '', importance: 1
    });
    return finish(human, `💰 투자 성공! +$${profit} 수익을 올렸어요!`, {
      effects: { wealth: profit }, reaction: '💰', animation: 'trade', history: true
    });
  }
  const loss = Math.min(human.wealth || 0, Math.round(base * randFloat(world, 0.04, 0.14)));
  human.wealth = Math.max(0, Math.round((human.wealth || 0) - loss));
  human.mood = clamp((human.mood || 50) - 6, 0, 100);
  human.action = '거래·투자';
  addMemory(human, yearOf(world), `투자에 실패해 $${loss}을(를) 잃었다`);
  history(world, {
    type: 'human', title: `📉 거래 실패 — ${human.name}`,
    text: `${human.job} ${human.name}이(가) ${city ? city.name : '시장'}에서 투자에 실패해 $${loss}을(를) 잃었다.`,
    cityId: city ? city.id : null, countryId: country ? country.id : null, humanId: human.id, place: city ? city.name : '', importance: 1
  });
  return finish(human, `📉 투자 실패… -$${loss} 손실을 봤어요.`, {
    effects: { wealth: -loss }, reaction: '📉', animation: 'trade', history: true
  });
}

function doFarm(world, human) {
  const { city, country } = regionOf(world, human);
  const income = randInt(world, 8, 20);
  human.wealth = Math.round((human.wealth || 0) + income);
  human.health = clamp(round(human.health + 1, 1), 1, 100);
  if (country && country.economy) country.economy.agriculture = clamp(round((country.economy.agriculture || 40) + 0.8, 1), 0, 100);
  human.action = '농사·어업';
  gainSkill(human, 0.5);
  addMemory(human, yearOf(world), '땅을 일궈 수확을 거뒀다');
  return finish(human, `🌾 수확을 거뒀어요! +$${income}, 식량 생산↑`, {
    effects: { income, agriculture: 0.8 }, reaction: '🌾', animation: 'work'
  });
}

function doLabor(world, human) {
  const { country } = regionOf(world, human);
  const income = randInt(world, 12, 26);
  human.wealth = Math.round((human.wealth || 0) + income);
  human.health = clamp(round(human.health - 2, 1), 1, 100);
  if (country && country.economy) country.economy.industry = clamp(round((country.economy.industry || 50) + 0.8, 1), 0, 100);
  human.action = '노동·제작';
  gainSkill(human, 0.6);
  return finish(human, `🔨 땀 흘려 일했어요! +$${income}, 산업 생산↑ (조금 피곤)`, {
    effects: { income, industry: 0.8, health: -2 }, reaction: '🔨', animation: 'work'
  });
}

function doHeal(world, human) {
  const { city, country } = regionOf(world, human);
  human.health = clamp(round(human.health + 8, 1), 1, 100);
  human.mood = clamp((human.mood || 50) + 5, 0, 100);
  human.fame = (human.fame || 0) + 2;
  if (world.science && world.science.fields && world.science.fields.medicine) {
    world.science.fields.medicine.level = round(clamp(world.science.fields.medicine.level + 0.3, 0, 100), 2);
    world.science.avgLevel = computeAverageLevel(world.science);
  }
  if (country) country.stability = clamp(round((country.stability || 50) + 0.8, 1), 1, 100);
  human.action = '진료';
  addMemory(human, yearOf(world), `${city ? city.name : '거리'}에서 환자를 돌봤다`);
  return finish(human, `⚕️ 환자를 진료했어요! 건강 +8, 의학 연구↑, 명성 +2`, {
    effects: { health: 8, medicine: 0.3 }, reaction: '⚕️', animation: 'heal'
  });
}

function doCreate(world, human) {
  const { country } = regionOf(world, human);
  human.mood = clamp((human.mood || 50) + 10, 0, 100);
  human.fame = (human.fame || 0) + 3;
  human.wealth = Math.round((human.wealth || 0) + randInt(world, 10, 40));
  if (country) country.stability = clamp(round((country.stability || 50) + 0.5, 1), 1, 100);
  human.action = '창작';
  gainSkill(human, 0.8);
  addMemory(human, yearOf(world), '작품을 완성해 사람들의 마음을 움직였다');
  return finish(human, `🎨 작품을 완성했어요! 행복 +10, 명성 +3, 문화가 풍성해졌어요`, {
    effects: { mood: 10, fame: 3, culture: 1 }, reaction: '🎨', animation: 'create'
  });
}

function doTeach(world, human) {
  const { country } = regionOf(world, human);
  human.intelligence = clamp(human.intelligence + 1, 1, 100);
  human.fame = (human.fame || 0) + 2;
  if (world.science && world.science.fields && world.science.fields.mathematics) {
    world.science.fields.mathematics.level = round(clamp(world.science.fields.mathematics.level + 0.15, 0, 100), 2);
    world.science.avgLevel = computeAverageLevel(world.science);
  }
  human.action = '가르치기';
  addMemory(human, yearOf(world), '제자들을 가르치며 보람을 느꼈다');
  return finish(human, `🏫 제자들을 가르쳤어요! 지능 +1, 과학 연구 +0.15, 명성 +2`, {
    effects: { intelligence: 1, science: 0.15 }, reaction: '🏫', animation: 'teach'
  });
}

function doExplore(world, human) {
  human.fame = (human.fame || 0) + 4;
  human.intelligence = clamp(human.intelligence + 1, 1, 100);
  const found = randInt(world, 20, 60);
  human.wealth = Math.round((human.wealth || 0) + found);
  human.health = clamp(round(human.health - 3, 1), 1, 100);
  human.action = '탐험';
  addMemory(human, yearOf(world), '미지의 길을 탐험해 새로운 것을 발견했다');
  return finish(human, `🧭 탐험 성공! 새로운 길을 발견했어요. 명성 +4, 지능 +1, +$${found}`, {
    effects: { fame: 4, intelligence: 1 }, reaction: '🧭', animation: 'explore'
  });
}

/* ── 총기 액션 ─────────────────────────────────────────── */
/* target: { npcHumanId, npcName, isNpc, isCriminal } — humanView의 최근접 NPC 정보 */
export function performGunShot(world, shooter, target = {}, opts = {}) {
  if (!world || !shooter) return { ok: false, message: '쏠 사람이 없습니다' };
  if (!shooter.alive) return { ok: false, message: '이미 사망한 인물입니다' };
  const { city } = regionOf(world, shooter);
  const targetHuman = target.npcHumanId ? findHuman(world, target.npcHumanId) : null;
  const targetIsCriminal = target.isCriminal || (targetHuman && targetHuman.alive && isCriminalRole(targetHuman.specialRole));
  const hit = opts.hit !== undefined ? !!opts.hit : (!!target.isNpc || !!targetHuman);
  if (targetIsCriminal && targetHuman) {
    const res = powerSubdueCriminal(world, targetHuman.id, shooter.id, city ? city.id : null);
    if (res.ok) {
      return {
        ok: true, message: res.message, hitType: 'criminal', reaction: '🎯', npcReaction: '💤',
        animation: 'shoot', effects: { fame: 8, crime: -25 }, subdued: targetHuman.id
      };
    }
  }
  if (hit && target.isNpc) {
    const res = powerGunIncident(world, { shooterId: shooter.id, cityId: city ? city.id : null, hitNpc: true, targetName: target.npcName || '주민' });
    return {
      ok: true, message: `😱 총알이 주민 ${target.npcName || ''}을(를) 스치자 주민들이 비명을 지르며 달아났습니다! 도시 치안·신뢰↓`,
      hitType: 'npc', reaction: '😱', npcReaction: '😱', animation: 'shoot', effects: { crime: 3, stability: -1.5 }, detail: res.detail
    };
  }
  const res = powerGunIncident(world, { shooterId: shooter.id, cityId: city ? city.id : null, hitNpc: false });
  return {
    ok: true, message: `💨 총알이 허공을 갈랐습니다! 주민들이 놀라 대피했고 치안이 소폭 하락했어요.`,
    hitType: 'miss', reaction: '💨', npcReaction: '😱', animation: 'shoot', effects: { crime: 1.5, stability: -0.5 }, detail: res.detail
  };
}

/* 총기 장착 상태 (세션 UI용) */
export function gunSummary(human) {
  return { equipped: false, ammo: Infinity, shooter: human ? human.name : '' };
}

export { TALENTS, LIMITS };
