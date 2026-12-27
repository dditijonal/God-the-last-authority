/*
 * PHASE 2 — 인간 시뮬레이션
 *  - 주요 인물(notable): 고유 ID·이름·나이·성별·출생지·직업·재산·성격·지능·재능·건강·가족·친구·관계·
 *    종교·신념·기억·인생 목표·사회적 지위·생존 상태를 개별 시뮬레이션합니다.
 *  - 일반 인구: 도시·국가 단위 집단 수치(출생·사망·날씨/전쟁/과학 영향)로 계산합니다.
 *  - 자율 행동 루프: 시간대별 수면·식사·노동·학습·대화·경제활동·가족 형성·출산·사회/정치/종교 활동.
 */
import {
  JOBS, PERSONALITY_TRAITS, LIFE_GOALS, TALENTS, BELIEFS, MEMORY_TEMPLATES,
  LIMITS, SIM_INTERVALS
} from '../config/constants.js';
import {
  REGION_NAMES, buildPersonName
} from '../data/names.js';
import {
  rand, randInt, randFloat, randPick, randChance, clamp, round
} from './rng.js';
import { secondsToParts, DAY, HOUR } from './time.js';
import { logEvent } from './history.js';
import { weatherModifiers, cityTemperature } from './climate.js';
import { scienceEffects } from './science.js';
import { rollHumanLifeEvent, rollWorldLifeEvent } from '../data/lifeEvents240.js';

export const YEAR_SECONDS = 365 * DAY;

export const JOB_DAILY_INCOME = {
  농부: 8, 상인: 25, 장인: 18, 학자: 20, 의사: 45, 교사: 18, 군인: 15, 정치인: 42, 성직자: 12,
  예술가: 14, 기술자: 30, 노동자: 10, 어부: 9, 탐험가: 12, 요리사: 12, 음악가: 14, 작가: 12,
  과학자: 35, 건축가: 26, 치료사: 20, 학생: 0, 어린이: 0, 은퇴자: 0, 실업자: 0
};

export function findHuman(world, id) {
  if (!world || !world.humans) return null;
  return world.humans.find((h) => h.id === id) || null;
}

export function findCity(world, id) {
  return (world.cities || []).find((c) => c.id === id) || null;
}

export function findCountry(world, id) {
  return (world.countries || []).find((c) => c.id === id) || null;
}

export function computeAge(human, totalSeconds) {
  return Math.max(0, Math.floor((totalSeconds - human.birthTotalSeconds) / YEAR_SECONDS));
}

export function notableHumans(world) {
  return (world.humans || []).filter((h) => h.notable);
}

export function livingNotableHumans(world) {
  return (world.humans || []).filter((h) => h.alive);
}

function jobForAge(age) {
  if (age < 7) return '어린이';
  if (age < 18) return '학생';
  if (age >= 72) return '은퇴자';
  return '노동자';
}

export function socialStatusFor(job, wealth, isLeader) {
  if (isLeader) return '지도자';
  if (job === '성직자') return '성직자';
  if (job === '정치인') return '귀족';
  if (wealth >= 400000) return '귀족';
  if (wealth >= 40000) return '중산층';
  return '평민';
}

export function createNotableHuman(world, opts = {}) {
  const list = world.humans || (world.humans = []);
  const hardCap = LIMITS.maxNotableHardCap || 400;
  if (list.length >= hardCap) return null;
  if (list.length >= LIMITS.maxNotableHumans && !opts.force) return null;

  const city = findCity(world, opts.cityId)
    || (opts.countryId && (world.cities || []).find((c) => c.countryId === opts.countryId))
    || (world.cities && world.cities[0]);
  if (!city) return null;
  const country = city.countryId ? findCountry(world, city.countryId) : null;
  const region = (opts.region && REGION_NAMES[opts.region]) ? opts.region : (country && country.region) || 'english';

  const gender = opts.gender || (rand(world) < 0.5 ? 'male' : 'female');
  const age = clamp(Math.floor(opts.age !== undefined ? opts.age : randInt(world, 18, 45)), 0, 120);
  const name = opts.name || buildPersonName(region, gender, (arr) => randPick(world, arr));

  let job;
  if (age < 7) job = '어린이';
  else if (age < 18) job = '학생';
  else if (age >= 72) job = '은퇴자';
  else job = opts.job || randPick(world, JOBS);

  const personality = {};
  for (const t of PERSONALITY_TRAITS) personality[t] = Math.round(randFloat(world, 15, 90));
  const intelligence = clamp(Math.round((opts.intelligence ?? randFloat(world, 30, 92))), 1, 100);
  const talents = opts.talents ? opts.talents.slice() : [];
  if (!talents.length) {
    const n = randInt(world, 1, 3);
    for (let i = 0; i < n; i++) {
      const t = randPick(world, TALENTS);
      if (!talents.includes(t)) talents.push(t);
    }
  }
  let health = clamp(Math.round((opts.health ?? (age > 65 ? randFloat(world, 45, 88) : randFloat(world, 68, 100)))), 1, 100);

  const wealthBase = opts.wealth !== undefined ? opts.wealth : (JOB_DAILY_INCOME[job] || 10) * randInt(world, 120, 700);
  const wealth = Math.max(0, Math.round(wealthBase));

  const total = world.clock ? world.clock.totalSeconds : 0;
  const birthTotalSeconds = total - age * YEAR_SECONDS - randInt(world, 0, 364) * DAY;
  const birthParts = secondsToParts(Math.max(0, birthTotalSeconds));
  const id = 'h' + (world.meta.nextHumanId++);

  const spouseName = opts.spouseName !== undefined
    ? opts.spouseName
    : (age >= 25 && age < 75 && randChance(world, 0.62)
      ? buildPersonName(region, gender === 'male' ? 'female' : 'male', (arr) => randPick(world, arr))
      : null);
  const childrenNames = [];
  if (age >= 35 && spouseName && randChance(world, 0.6)) {
    const n = randInt(world, 1, 3);
    for (let i = 0; i < n; i++) {
      childrenNames.push(buildPersonName(region, randChance(world, 0.5) ? 'male' : 'female', (arr) => randPick(world, arr)));
    }
  }

  const memories = [];
  memories.push({ year: birthParts.year, text: `${city.name}에서 태어났다` });
  const memCount = age > 40 ? 3 : age > 16 ? 2 : 0;
  for (let i = 0; i < memCount; i++) {
    const tpl = randPick(world, MEMORY_TEMPLATES);
    if (!memories.some((m) => m.text === tpl)) memories.push({ year: Math.max(birthParts.year + 5, birthParts.year + randInt(world, 8, Math.max(9, age - 2))), text: tpl });
  }
  if (opts.memory) memories.push({ year: world.clock ? secondsToParts(total).year : 2026, text: opts.memory });

  const isLeader = !!opts.isLeader;
  const human = {
    id, notable: true, name, gender, age,
    birthTotalSeconds, birthYear: birthParts.year,
    birthplace: { cityId: city.id, cityName: city.name, countryId: city.countryId || null, countryName: country ? country.name : '무국적' },
    cityId: city.id, countryId: city.countryId || null,
    job, wealth, personality, intelligence, talents, health,
    alive: true, deathCause: null, deathTotalSeconds: null,
    isLeader,
    family: {
      spouseId: null, spouseName,
      children: [], childrenNames,
      parents: opts.parents || []
    },
    friends: [], rivals: [], relationships: {},
    religion: country ? country.religionName : '무교',
    belief: opts.belief || randPick(world, BELIEFS),
    memories,
    lifeGoal: opts.lifeGoal || randPick(world, LIFE_GOALS),
    socialStatus: socialStatusFor(job, wealth, isLeader),
    mood: Math.round(randFloat(world, 50, 75)),
    action: '휴식',
    origin: 'sim',
    createdBy: opts.createdBy || 'initial',
    createdAtTotal: total,
    fame: isLeader ? 60 : 0,
    skills: { [talents[0] || '학문']: Math.round(randFloat(world, 20, 70)) }
  };
  list.push(human);

  /* 지도자 자격 부여 */
  if (isLeader && country) {
    human.socialStatus = '지도자';
    human.wealth = Math.max(human.wealth, 800000);
    human.fame = Math.max(human.fame, 75);
    country.leaderId = human.id;
  }

  if (!opts.silent) {
    logEvent(world, {
      type: 'human',
      title: `${name} 탄생`,
      text: `${city.name}에서 ${age === 0 ? '새 생명' : '인물'} ${name}(${gender === 'male' ? '남' : '여'}, ${age}세)이(가) 역사에 등장했다.`,
      cityId: city.id, countryId: city.countryId || null, humanId: id, place: city.name, importance: 2
    });
  }
  if (!opts.silent && opts.createdBy === 'birth') {
    world.humanStats.notableBirths++;
  }
  return human;
}

export function linkRelationship(world, a, b, type = 'friend', opinion = 40) {
  if (!a || !b || a.id === b.id) return;
  a.relationships[b.id] = { type, opinion: clamp(opinion, -100, 100) };
  b.relationships[a.id] = { type, opinion: clamp(opinion, -100, 100) };
  if (type === 'friend' && !a.friends.includes(b.id)) a.friends.push(b.id);
  if (type === 'friend' && !b.friends.includes(a.id)) b.friends.push(a.id);
  if (type === 'rival' && !a.rivals.includes(b.id)) a.rivals.push(b.id);
  if (type === 'rival' && !b.rivals.includes(a.id)) b.rivals.push(a.id);
}

export function addMemory(human, year, text) {
  if (!human.memories) human.memories = [];
  human.memories.push({ year, text });
  if (human.memories.length > 24) human.memories.shift();
}

export function initHumans(world) {
  world.humans = [];
  world.meta.nextHumanId = 1;
  world.humanStats = { births: 0, deaths: 0, notableBirths: 0, marriages: 0, interactions: 0 };
  for (const country of world.countries || []) {
    const cities = (world.cities || []).filter((c) => c.countryId === country.id);
    if (!cities.length) continue;
    const capital = cities[0];
    const leader = createNotableHuman(world, {
      cityId: capital.id, age: randInt(world, 44, 68), job: '정치인', isLeader: true, silent: true, createdBy: 'initial'
    });
    if (leader) {
      leader.socialStatus = '지도자';
      leader.fame = 80;
    }
    const priest = createNotableHuman(world, {
      cityId: capital.id, age: randInt(world, 34, 68), job: '성직자', silent: true, createdBy: 'initial', belief: '신을 깊이 믿는다'
    });
    const citizen = createNotableHuman(world, {
      cityId: capital.id, age: randInt(world, 20, 55), silent: true, createdBy: 'initial'
    });
    if (leader && priest) linkRelationship(world, leader, priest, 'friend', randInt(world, 25, 70));
    if (leader && citizen) {
      const rival = randChance(world, 0.3);
      linkRelationship(world, leader, citizen, rival ? 'rival' : 'friend', rival ? -randInt(world, 20, 60) : randInt(world, 20, 60));
    }
    if (priest && citizen) linkRelationship(world, priest, citizen, 'friend', randInt(world, 20, 60));
  }
  return world.humans;
}

export function killHuman(world, human, cause = '자연사') {
  if (!human || !human.alive) return false;
  human.alive = false;
  human.deathCause = cause;
  human.deathTotalSeconds = world.clock.totalSeconds;
  human.action = '사망';
  world.humanStats.deaths++;
  world.stats.notableDeaths = (world.stats.notableDeaths || 0) + 1;

  const city = findCity(world, human.cityId);
  const country = human.countryId ? findCountry(world, human.countryId) : null;
  const place = city ? city.name : (human.birthplace ? human.birthplace.cityName : '알 수 없음');
  if (human.isLeader && country) {
    human.isLeader = false;
    country.leaderId = null;
    country.stability = clamp((country.stability || 50) - 8, 0, 100);
    logEvent(world, {
      type: 'human',
      title: `${country.name} 지도자 ${human.name} 사망`,
      text: `${country.name}의 지도자 ${human.name}이(가) ${human.age}세로 세상을 떠났다. (${cause}) 후계 구도가 흔들리고 있다.`,
      cityId: human.cityId, countryId: country.id, humanId: human.id, place, importance: 4
    });
  } else if (human.age >= 12 || human.fame > 20) {
    logEvent(world, {
      type: 'human',
      title: `${human.name} 사망 (${human.age}세)`,
      text: `${place}의 ${human.job} ${human.name}이(가) ${cause}로 세상을 떠났다. 생전의 목표: ${human.lifeGoal}.`,
      cityId: human.cityId, countryId: human.countryId, humanId: human.id, place, importance: human.fame > 40 ? 3 : 1
    });
  }
  return true;
}

/* ── 시간별 자율 행동 루프 ─────────────────────────────────── */
function hourlyTick(world) {
  const parts = secondsToParts(world.clock.totalSeconds);
  const hour = parts.hour;
  const alive = world.humans.filter((h) => h.alive);
  const year = parts.year;

  for (const h of alive) {
    if (h.frozen) { h.action = '시간 정지'; continue; }
    if (hour >= 0 && hour < 6) {
      h.action = '수면';
      continue;
    }
    if (hour >= 6 && hour < 9) {
      h.action = '아침 식사';
      continue;
    }
    if (hour >= 9 && hour < 17) {
      if (h.age < 7) { h.action = '놀이'; continue; }
      if (h.age < 18 || h.job === '학생') {
        h.action = '학습';
        if (randChance(world, 0.02)) h.intelligence = clamp(h.intelligence + 1, 1, 100);
        continue;
      }
      if (h.job === '은퇴자') { h.action = '휴식'; continue; }
      h.action = `${h.job} ${['노동', '활동', '작업'][Math.floor(rand(world) * 3)]}`;
      /* 경제활동: 노동 시간당 소득 */
      const base = JOB_DAILY_INCOME[h.job] || 8;
      const income = (base / 8) * (0.65 + h.intelligence / 200) * (h.isLeader ? 2 : 1);
      h.wealth = Math.round(h.wealth + income);
      h.skills[h.talents[0] || '학문'] = clamp((h.skills[h.talents[0] || '학문'] || 20) + 0.01, 0, 100);
      continue;
    }
    if (hour >= 17 && hour < 20) {
      /* 사회 활동: 같은 도시의 다른 인물과 교류 */
      h.action = '사회 활동';
      if (randChance(world, 0.06) && alive.length > 1) {
        const sameCity = alive.filter((o) => o.id !== h.id && o.cityId === h.cityId);
        const others = sameCity.length ? sameCity : alive;
        const target = others[Math.floor(rand(world) * others.length)];
        if (target) {
          const key = target.id;
          const rel = h.relationships[key] || { type: 'friend', opinion: 0 };
          const friendly = randChance(world, 0.72 + (h.personality.친화성 - 50) / 400);
          const delta = friendly ? randInt(world, 2, 8) : -randInt(world, 2, 6);
          rel.opinion = clamp(rel.opinion + delta, -100, 100);
          if (rel.opinion < -45) rel.type = 'rival';
          h.relationships[key] = rel;
          target.relationships[h.id] = { type: rel.type, opinion: clamp(rel.opinion + randInt(world, -5, 5), -100, 100) };
          if (rel.type === 'friend' && rel.opinion > 30 && !h.friends.includes(key)) h.friends.push(key);
          if (rel.type === 'friend' && rel.opinion > 30 && !target.friends.includes(h.id)) target.friends.push(h.id);
          if (rel.type === 'rival' && rel.opinion < -50 && !h.rivals.includes(key)) h.rivals.push(key);
          if (rel.type === 'rival' && rel.opinion < -50 && !target.rivals.includes(h.id)) target.rivals.push(h.id);
          world.humanStats.interactions++;
          if (rel.opinion > 78 && !h.family.spouseId && !target.family.spouseId && h.age >= 20 && target.age >= 20 && h.age < 60 && target.age < 60 && h.gender !== target.gender) {
            marry(world, h, target, year);
          }
        }
      }
      continue;
    }
    /* 20시~24시: 성향에 따른 학습·종교·정치·휴식 */
    const r = rand(world);
    if (h.personality.개방성 > 65 && r < 0.3) {
      h.action = '학습';
      if (randChance(world, 0.03)) h.intelligence = clamp(h.intelligence + 1, 1, 100);
    } else if ((h.job === '성직자' || h.personality.신경성 > 60) && r < 0.55) {
      h.action = '기도';
    } else if ((h.job === '정치인' || h.personality.야망 > 70) && r < 0.45) {
      h.action = '정치 활동';
    } else {
      h.action = '휴식';
    }
  }
  specialHourly(world, alive);
}

/* ── v2.0.0: 특수 인물(살인범·영웅·혁명가 등) 실시간 시뮬레이션 ── */
export const CRIMINAL_SPECIAL_ROLES = ['살인범', '연쇄살인범', '범죄자', '악당'];
export function isCriminalHuman(h) {
  return !!(h && h.alive && CRIMINAL_SPECIAL_ROLES.includes(h.specialRole) && !h.subdued);
}

function specialHourly(world, alive) {
  const criminals = alive.filter(isCriminalHuman);
  if (!criminals.length) return;
  const year = secondsToParts(world.clock.totalSeconds).year;
  for (const c of criminals) {
    if (!isCriminalHuman(c)) continue;
    const city = findCity(world, c.cityId);
    if (!city) continue;
    city.crime = clamp(round((city.crime || 0) + ((c.danger || 40) / 80) * 0.35, 1), 0, 100);
    const chance = 0.012 + ((c.danger || 40) / 100) * 0.02;
    if (!randChance(world, chance)) continue;
    const victims = alive.filter((o) => o.id !== c.id && o.cityId === c.cityId && o.alive && !isCriminalHuman(o) && o.age >= 12);
    if (!victims.length) continue;
    /* 영웅이 같은 도시에 있으면 제압 시도 */
    const hero = alive.find((o) => o.cityId === c.cityId && o.specialRole === '영웅' && o.alive);
    if (hero && randChance(world, 0.6)) {
      const dmg = randInt(world, 15, 35);
      c.health = clamp(round(c.health - dmg, 1), 1, 100);
      hero.fame = (hero.fame || 0) + 6;
      addMemory(hero, year, `살인범 ${c.name}의 습격을 막아냈다`);
      if (c.health <= 20) {
        killHuman(world, c, `영웅 ${hero.name}에게 제압당해 사망`);
        city.crime = Math.max(0, round((city.crime || 0) - 25, 1));
        logEvent(world, {
          type: 'human', title: `🦸 영웅 ${hero.name}, 살인범 ${c.name} 제압`,
          text: `${city.name}의 영웅 ${hero.name}이(가) 살인범 ${c.name}과(와) 맞서 싸워 도시를 지켰다.`,
          cityId: city.id, countryId: city.countryId, humanIds: [hero.id, c.id], place: city.name, importance: 4
        });
      } else {
        logEvent(world, {
          type: 'human', title: `🦸 영웅 ${hero.name}, 살인범 습격 저지`,
          text: `${city.name}에서 영웅 ${hero.name}이(가) 살인범 ${c.name}의 습격을 막아냈다.`,
          cityId: city.id, countryId: city.countryId, humanIds: [hero.id, c.id], place: city.name, importance: 3
        });
      }
      continue;
    }
    const victim = victims[Math.floor(rand(world) * victims.length)];
    const dmg = randInt(world, 25, 60);
    victim.health = clamp(round(victim.health - dmg, 1), 1, 100);
    c.danger = clamp((c.danger || 40) + 2, 0, 100);
    city.crime = clamp(round((city.crime || 0) + 3, 1), 0, 100);
    const country = city.countryId ? findCountry(world, city.countryId) : null;
    if (country) country.stability = clamp(round((country.stability || 50) - 1.5, 1), 1, 100);
    addMemory(victim, year, `살인범 ${c.name}의 습격을 당했다`);
    if (victim.health <= 15) {
      killHuman(world, victim, `살인범 ${c.name}의 습격으로 사망`);
      logEvent(world, {
        type: 'human', title: `🔪 연쇄 살인 — ${city.name}`,
        text: `살인범 ${c.name}이(가) ${victim.name}(${victim.job})을(를) 살해했다. ${city.name}이(가) 공포에 떨고 있다.`,
        cityId: city.id, countryId: city.countryId, humanIds: [c.id, victim.id], place: city.name, importance: 5
      });
    } else {
      logEvent(world, {
        type: 'human', title: `🔪 습격 사건 — ${city.name}`,
        text: `살인범 ${c.name}이(가) ${victim.name}을(를) 공격해 크게 다치게 했다.`,
        cityId: city.id, countryId: city.countryId, humanIds: [c.id, victim.id], place: city.name, importance: 3
      });
    }
  }
}

function specialDaily(world) {
  for (const city of world.cities || []) {
    city.crime = clamp(round((city.crime || 0) - 0.8, 1), 0, 100);
  }
  for (const h of world.humans || []) {
    if (!h.alive) continue;
    const city = findCity(world, h.cityId);
    if (!city) continue;
    if (isCriminalHuman(h)) {
      city.crime = clamp(round((city.crime || 0) + 2.5, 1), 0, 100);
      const killed = Math.round((city.population || 0) * 0.0001);
      city.population = Math.max(500, city.population - killed);
      const c = city.countryId ? findCountry(world, city.countryId) : null;
      if (c) c.population = Math.max(1000, c.population - killed);
    } else if (h.specialRole === '영웅') {
      city.crime = Math.max(0, round((city.crime || 0) - 2, 1));
    }
  }
}

function marry(world, a, b, year) {
  a.family.spouseId = b.id;
  b.family.spouseId = a.id;
  a.family.spouseName = b.name;
  b.family.spouseName = a.name;
  a.relationships[b.id] = { type: '배우자', opinion: 90 };
  b.relationships[a.id] = { type: '배우자', opinion: 90 };
  world.humanStats.marriages++;
  addMemory(a, year, `${b.name}과(와) 결혼했다`);
  addMemory(b, year, `${a.name}과(와) 결혼했다`);
  const city = findCity(world, a.cityId);
  logEvent(world, {
    type: 'human',
    title: `${a.name} ♥ ${b.name} 결혼`,
    text: `${city ? city.name : ''}의 ${a.job} ${a.name}과 ${b.job} ${b.name}이(가) 가정을 이루었다.`,
    cityId: a.cityId, countryId: a.countryId, humanIds: [a.id, b.id], place: city ? city.name : '', importance: 2
  });
}

function mortality(age, health) {
  if (age >= 108) return 1;
  if (age < 15) return 0.002;
  const base = 0.0014 * Math.exp(Math.max(0, age - 42) / 11);
  return base * clamp(1.9 - health / 65, 0.45, 2.8);
}

function dailyTick(world) {
  const parts = secondsToParts(world.clock.totalSeconds);
  const year = parts.year;
  const alive = world.humans.filter((h) => h.alive);
  /* 중력 변경의 실제 효과 (PHASE 4 세계 조작) */
  const gravity = (world.earth && typeof world.earth.gravity === 'number') ? world.earth.gravity : 9.81;
  const gravityHealthDay = gravity > 15 ? -0.01 : gravity < 5 ? 0.006 : 0;
  const gravityBirthMul = gravity > 15 ? 0.9 : gravity < 5 ? 1.05 : 1;
  const gravityDeathMul = gravity > 15 ? 1.12 : gravity < 5 ? 0.95 : 1;

  /* 나이 갱신 + 노화·건강·자연사 */
  const lifespanMul = (world.meta && world.meta.lifespanMul) || 1;
  for (const h of alive) {
    if (h.frozen) continue;
    const newAge = computeAge(h, world.clock.totalSeconds);
    h.age = newAge;
    if (newAge > 40) h.health = clamp(round(h.health - (newAge > 70 ? 0.012 : 0.004) + gravityHealthDay, 3), 1, 100);
    else h.health = clamp(round(h.health + 0.003 + gravityHealthDay, 3), 1, 100);
    h.mood = Math.round(clamp(45 + h.health * 0.25 + Math.log10(1 + h.wealth) * 3 + (h.family.spouseId ? 6 : 0), 0, 100));
    /* 은퇴/성인 직업 전환 */
    if (h.age === 18 && h.job === '학생') h.job = randPick(world, JOBS);
    if (h.age === 72 && h.job !== '은퇴자' && h.job !== '정치인' && h.job !== '성직자') h.job = '은퇴자';
    h.socialStatus = socialStatusFor(h.job, h.wealth, h.isLeader);
    /* 자연사/병사 판정 */
    const pYear = mortality(h.age, h.health) / Math.max(0.2, lifespanMul);
    const pDay = 1 - Math.exp(-pYear / 365);
    if (!h.immortal && randChance(world, pDay)) {
      killHuman(world, h, h.health < 25 ? '병사' : '자연사');
    }
  }

  /* 결혼한 부부의 자녀 출산 (주요 인물 출생) — 연간 상한 적용 */
  if (!world.humanStats.notableBirthYear || world.humanStats.notableBirthYear !== year) {
    world.humanStats.notableBirthYear = year;
    world.humanStats.notableBirthsThisYear = 0;
  }
  for (const h of alive) {
    if (!h.alive) continue;
    if (h.gender !== 'female' || !h.family.spouseId || h.age < 20 || h.age > 42) continue;
    if (world.humanStats.notableBirthsThisYear >= LIMITS.maxNotableBirthsPerYear) break;
    const spouse = findHuman(world, h.family.spouseId);
    if (!spouse || !spouse.alive) continue;
    if (world.humans.length >= LIMITS.maxNotableHumans) break;
    if (randChance(world, 0.0014)) {
      const child = createNotableHuman(world, {
        cityId: h.cityId, age: 0, createdBy: 'birth',
        parents: [h.name, spouse.name].concat(h.family.parents || []).slice(0, 2)
      });
      if (child) {
        world.humanStats.notableBirthsThisYear++;
        h.family.children.push(child.id);
        spouse.family.children.push(child.id);
        h.family.childrenNames.push(child.name);
        spouse.family.childrenNames.push(child.name);
        addMemory(h, year, `${child.name}을(를) 낳았다`);
        addMemory(spouse, year, `${child.name}이(가) 태어났다`);
      }
    }
  }

  /* 집단 인구 계산 (국가·도시 단위) */
  const eff = scienceEffects(world);
  for (const country of world.countries || []) {
    const pop = country.population || 0;
    if (pop <= 0) continue;
    const cities = (world.cities || []).filter((c) => c.countryId === country.id);
    let weatherFactor = 0;
    let avgTemp = 0;
    for (const city of cities) {
      const wm = weatherModifiers(world, city);
      weatherFactor += wm.healthMod;
      avgTemp += cityTemperature(world, city, parts);
      city.temperature = round(cityTemperature(world, city, parts), 1);
    }
    const n = Math.max(1, cities.length);
    weatherFactor /= n;
    avgTemp = avgTemp / n;
    country.weatherSeverity = clamp(-weatherFactor * 2.2, 0, 1);
    country.avgTemp = round(avgTemp, 1);

    const warFactor = country.atWar ? 1 : 0;
    const birthRate = 0.000026 * clamp(0.75 + eff.food * 0.3, 0.4, 1.6) * clamp(1.15 - (country.unemployment || 0) * 0.8, 0.5, 1.3) * (1 - Math.max(0, weatherFactor) * 0.8) * (1 - warFactor * 0.18) * gravityBirthMul;
    const deathRate = 0.000021 * clamp(1.45 - eff.health * 0.35, 0.45, 1.6) * (1 + Math.max(0, -weatherFactor) * 2.2) * (1 + warFactor * 0.55) * gravityDeathMul;
    const births = pop * birthRate;
    const deaths = pop * deathRate;
    const nextPop = Math.max(1000, pop + births - deaths);
    const ratio = nextPop / pop;
    country.population = Math.round(nextPop);
    world.stats.births += births;
    world.stats.deaths += deaths;
    let citySum = 0;
    for (const city of cities) {
      city.population = Math.max(500, Math.round(city.population * ratio * (1 + 0.000004)));
      citySum += city.population;
      if (city.population > country.population) city.population = Math.round(country.population * 0.6);
    }
    if (citySum > country.population && cities.length) {
      const scale = country.population / citySum;
      for (const city of cities) city.population = Math.max(500, Math.round(city.population * scale));
    }
  }
  /* 무국적 도시 인구 */
  for (const city of world.cities || []) {
    if (city.countryId) continue;
    const pop = city.population || 0;
    const births = pop * 0.000024;
    const deaths = pop * 0.000022;
    city.population = Math.max(500, Math.round(pop + births - deaths));
    city.temperature = round(cityTemperature(world, city, parts), 1);
    world.stats.births += births;
    world.stats.deaths += deaths;
  }
  specialDaily(world);
  autoLifeEvents(world);
}

/* v2.0.0: 240가지 인생 사건 자동 발생 (일별 확률) */
function autoLifeEvents(world) {
  if (!world.meta || world.meta.autoLifeEvents === false) return;
  for (const h of world.humans || []) {
    if (!h.alive || h.frozen) continue;
    if (randChance(world, 0.0016)) rollHumanLifeEvent(world, h);
  }
  if (randChance(world, 0.003)) rollWorldLifeEvent(world);
}

export function stepHumans(world, gameSeconds) {
  world.simAcc = world.simAcc || {};
  world.simAcc.humans = (world.simAcc.humans || 0) + gameSeconds;
  let iterations = 0;
  while (world.simAcc.humans >= SIM_INTERVALS.humans && iterations < 400) {
    world.simAcc.humans -= SIM_INTERVALS.humans;
    hourlyTick(world);
    iterations++;
  }

  world.simAcc.population = (world.simAcc.population || 0) + gameSeconds;
  iterations = 0;
  while (world.simAcc.population >= SIM_INTERVALS.population && iterations < LIMITS.maxCatchupDays) {
    world.simAcc.population -= SIM_INTERVALS.population;
    dailyTick(world);
    iterations++;
  }
}

export function humanSummary(world) {
  const list = world.humans || [];
  const alive = list.filter((h) => h.alive);
  return {
    total: list.length,
    alive: alive.length,
    dead: list.length - alive.length,
    leaders: alive.filter((h) => h.isLeader).length,
    avgAge: alive.length ? round(alive.reduce((s, h) => s + h.age, 0) / alive.length, 1) : 0,
    avgHealth: alive.length ? round(alive.reduce((s, h) => s + h.health, 0) / alive.length, 1) : 0
  };
}
