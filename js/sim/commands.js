/*
 * 💬 신의 말씀 — 한국어 자연어 명령 해석기 + 실행기
 * 구어체·복합 명령 지원. 알아듣지 못한 말은 가짜 성공 없이 예시 3개를 제안합니다.
 */
import {
  TILE, WAR_THRESHOLD, SPECIES, LAWS, MAX_CREATURES, MONSTER_KINDS
} from '../config/constants.js';
import { randInt, chance, clamp, dist } from './rng.js';
import { randomLandTile, tileAt, normalizePreset, findWalkableNear } from './terrain.js';
import { addHistory } from './history.js';
import { emitSfx, addEffect } from './events.js';
import {
  findCreature, nearestCreature, creaturesInRadius, spawnHumans,
  spawnSheepGroup, spawnWolfGroup, spawnZombieGroup, spawnDragonGroup,
  spawnMurderer, spawnHero, spawnPriest, spawnScholar,
  blessCreature, curseCreature, makeKing, makeRich, makeImmortal,
  marryCreatures, giveBirth, addLifeEvent, createHuman, assignBestJob,
  spawnSpeciesGroup, spawnMonsterGroup, killCreature
} from './creatures.js';
import {
  kingdomById, declareWar, makePeace, makeAlliance, worldWar, worldPeace,
  declareWorldAlliance, revolution, techUp, createKingdom, ensureRivalKingdom, getRelation,
  foundCityInstant, getKingdomPopulation
} from './kingdoms.js';
import {
  strikeLightning, launchMeteor, dropNuke, spawnTornado, earthquake, fireworks,
  blessRain, rainArea, plagueArea, igniteRadius, setWeather,
  spawnBlackhole, dropTsar, meteorShower, spawnTsunami, eruptVolcano, goldRain
} from './disasters.js';
import {
  setSpeed, regenerateWorld, updateStats } from './world.js';
import {
  applyScale, cloneCreature, purifyAll, smiteMonsters, goldenAgeAll, convertFaction,
  takeSnapshot, rewindSnapshot, toggleLaw
} from './divine.js';
import { findPowers100, findLifeEvent, runPower100, runLifeEvent } from '../compat/run.js';

export const COMMAND_EXAMPLES = Object.freeze([
  '서울에 운석', '좀비 50', '드래곤 3마리', '핵폭탄', '세계대전', '평화',
  '살인범 등장', '영웅 등장', '모두 축복', '부자 만들어', '눈 내려', '시간 멈춰', '초기화',
  '번개 5', '토네이도', '지진', '산불', '역병', '폭죽', '축복 비', '사람 10명',
  '양 10', '늑대 5', '성직자 3', '학자 3', '모두 저주', '모두 불멸', '결혼시켜', '아이 낳아',
  '전쟁', '동맹', '혁명', '시대 업', '인구 2배', '비 내려', '다시 시작', '3배속'
]);

const SUGGESTIONS = Object.freeze([
  '서울에 운석 — 수도에 운석 낙하',
  '좀비 50 — 좀비 무리 소환',
  '세계대전 — 모든 왕국 개전',
  '모두 축복 — 전 생명 회복·불멸',
  '드래곤 3마리 — 드래곤 레이드'
]);

const KOREAN_NUMS = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 스무: 20, 서른: 30, 마흔: 40, 쉰: 50, 백: 100 };
const STOP_LOCATIONS = new Set(['하늘', '땅', '여기', '거기', '저기', '화면', '마을', '세계', '전 세계', '모두', '우리', '빨리', '전체', '이곳', '그곳', '저쪽', '이쪽']);

export function suggestExamples() {
  const shuffled = SUGGESTIONS.slice();
  for (let i = shuffled.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = shuffled[i]; shuffled[i] = shuffled[j]; shuffled[j] = t;
  }
  return shuffled.slice(0, 3);
}

/* ── 복합 명령 분리 ── */
export function splitCommandText(text) {
  const raw = String(text || '').trim();
  if (!raw) return [];
  const parts = raw.split(
    /\s*(?:,|;|그리고|및)\s*|\s+하고\s+|\s*하고\s+(?=\S)|(?<=[가-힣])(?:리고|내고|만들고|뜨리고|올리고|치우고|부르고|보내고|터뜨리고|놓고|복하고|하고)\s+/g
  );
  return parts.map((p) => p.trim()).filter(Boolean);
}

function normalizeClause(text) {
  return String(text || '')
    .replace(/[?!.。~]+$/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseCount(clause, fallback, max = 200) {
  const digit = clause.match(/(\d+)\s*(?:명|마리|개|발|번|채|그루|기의|마리의|군)?/);
  if (digit) return clamp(parseInt(digit[1], 10), 1, max);
  const kor = clause.match(/(한|두|세|네|다섯|여섯|일곱|여덟|아홉|열|스무|서른|마흔|쉰|백)\s*(?:명|마리|개|발|번|그루|채)/);
  if (kor) return clamp(KOREAN_NUMS[kor[1]] || fallback, 1, max);
  return fallback;
}

function extractLocation(clause) {
  const m = clause.match(/(?:^|\s)([가-힣A-Za-z0-9]{1,12}?)(?:에|에게|로|으로)(?=\s|$)/);
  if (!m) return null;
  const tok = m[1];
  if (STOP_LOCATIONS.has(tok)) return null;
  // 동사 어간 오인 방지
  if (/^(만들|되|있|없|시작|내리|떨어|올려|높|낮|돌|움직|멈|가|오|빠르|느리|재|초기)/.test(tok)) return null;
  return tok;
}

function stripLocation(clause) {
  return clause.replace(/(?:^|\s)[가-힣A-Za-z0-9]{1,12}?(?:에|에게|로|으로)(?=\s|$)/, ' ');
}

/* ─────────────────────────────────────────────
   명령 해석 (순수 함수)
   ───────────────────────────────────────────── */
export function parseCommand(text) {
  const raw = String(text || '').trim();
  if (!raw) return { ok: false, intents: [], unmatched: [], suggestions: suggestExamples() };
  const clauses = splitCommandText(raw);
  const intents = [];
  const unmatched = [];

  for (const rawClause of clauses) {
    const clause = normalizeClause(rawClause);
    if (!clause) continue;
    const location = extractLocation(clause);
    const body = stripLocation(clause);
    const intent = matchClause(clause, body, location);
    if (intent) intents.push(intent);
    else unmatched.push(clause);
  }

  if (intents.length === 0) {
    return { ok: false, intents: [], unmatched, suggestions: suggestExamples() };
  }
  return { ok: true, intents, unmatched, suggestions: [] };
}

const KIND_WORDS = [
  ['dragon', /드래곤|용(?:\s|\d|을|이|소환|등장)/],
  ['elf', /엘프/], ['orc', /오크/], ['dwarf', /드워프/],
  ['skeleton', /해골/], ['demon', /악마/], ['golem', /골렘/], ['angel', /천사/],
  ['kraken', /크라켄/], ['ufo', /UFO|유에프오|외계인/i],
  ['zombie', /좀비/], ['wolf', /늑대/], ['sheep', /양(?:\s|들|을|이|\d|한|두|세|네|다섯|열)|양\s*\d/],
  ['murderer', /살인범|살인마/], ['hero', /영웅|용사|히어로/],
  ['priest', /성직자|사제|예언자/], ['scholar', /학자|과학자/]
];

function matchClause(clause, body, location) {
  const t = clause;

  /* ── 0-A. 이름 변경: "이름 XXX로 바꿔" / "이름을 XXX로" / "XXX라고 이름 지어" ── */
  {
    let name = null;
    let m = t.match(/이름(?:을|이)?\s*([가-힣A-Za-z0-9]{1,24}?)(?:로|으로)\s*(?:바꿔|바꿔줘|변경|변경해|지어|해)/);
    if (m) name = m[1];
    if (!name) { m = t.match(/([가-힣A-Za-z0-9]{1,24}?)(?:라고|이라고)\s*(?:이름(?:을)?\s*(?:지어|붙여|해)|불러|부른)/); if (m) name = m[1]; }
    if (!name) { m = t.match(/이름(?:을|이)?\s*[:：]?\s*([가-힣A-Za-z0-9]{1,24}?)(?:으로|로)\s*$/); if (m) name = m[1]; }
    if (!name) { m = t.match(/이름(?:을|이)?\s*[:：]?\s*([가-힣A-Za-z0-9]{1,24})$/); if (m) name = m[1]; }
    if (name) return { type: 'rename', name, text: t };
  }

  /* ── 0-B. 지정 이름 소환: "XXX라는 인간 생성", "XXX 이름의 영웅 소환", "드래곤 XXX 소환" ── */
  {
    let kind = null, name = null;
    const m1 = t.match(/(?:^|\s)([가-힣A-Za-z0-9]{1,12}?)(?:이라는|라는|이란|이름의|이름으로)\s*(?:이름의\s*)?(?:([가-힣A-Za-z]+)\s*)?(?:생성|소환|만들|창조|등장|추가|태어)/);
    if (m1) {
      name = m1[1];
      const w = m1[2] || t;
      for (const [k, re] of KIND_WORDS) if (re.test(w) || re.test(t)) { kind = k; break; }
      if (!kind) kind = 'human';
    }
    if (!name) {
      const m2 = t.match(/(드래곤|엘프|오크|드워프|해골|악마|골렘|천사|크라켄|UFO|좀비|늑대|영웅)\s+([가-힣A-Za-z0-9]{1,12}?)\s*(?:소환|생성|등장|출현|투하|만들)/i);
      if (m2) { kind = m2[1]; name = m2[2]; for (const [k, re] of KIND_WORDS) if (re.test(kind)) { kind = k; break; } }
    }
    if (!name) {
      const m3 = t.match(/(?:이름이|이름은)\s*([가-힣A-Za-z0-9]{1,12})\s*인?\s*(인간|사람|주민|시민|영웅|드래곤|엘프|오크|드워프|천사|악마|골렘|크라켄|UFO|해골|좀비|양|늑대)?/i);
      if (m3) { name = m3[1]; kind = 'human'; const w = m3[2] || ''; for (const [k, re] of KIND_WORDS) if (re.test(w)) { kind = k; break; } }
    }
    if (name) return { type: 'spawn', kind: kind || 'human', count: parseCount(body, 1, 50), name, location, text: t };
  }

  /* ── 0-C. 절대 권능 · 법칙 · 인구 배율 · 도시 건설 ── */
  if (/(거대화|타이탄|거인으로|커지게|커다랗게)/.test(t)) return { type: 'divine', action: 'titan', text: t };
  if (/(소인화|작아지게|작게 만들어|난쟁이로)/.test(t)) return { type: 'divine', action: 'tiny', text: t };
  if (/(복제|클론)/.test(t)) return { type: 'divine', action: 'clone', count: parseCount(body, 3, 10), text: t };
  if (/(전체\s*치유|모두\s*치유|전체\s*정화|정화|치유해|병을\s*고쳐|역병\s*치료)/.test(t)) return { type: 'divine', action: 'purifyAll', text: t };
  if (/(괴물|몬스터|악당|좀비|악마|드래곤).*(다\s*없애|모조리\s*없애|소멸|쓸어|제거)|(괴물\s*소멸|몬스터\s*소멸|괴물\s*다\s*없애)/.test(t)) return { type: 'divine', action: 'smiteMonsters', text: t };
  if (/(황금\s*시대)/.test(t)) return { type: 'divine', action: 'goldenAge', text: t };
  if (/(스냅샷|저장해|저장해줘|세이브해|백업)/.test(t) && !/저장된|불러/.test(t)) return { type: 'divine', action: 'snapshot', text: t };
  if (/(되돌려|되돌리|롤백|복원해|돌아가|타임머신)/.test(t)) return { type: 'divine', action: 'rewind', text: t };
  if (/(왕국\s*세워|왕국\s*만들|국가\s*세워|새\s*나라|도시\s*만들|도시\s*세워|도시\s*생성|시티\s*생성|새\s*도시)/.test(t)) return { type: 'divine', action: 'foundCity', location, text: t };
  if (/(이적|편입|개종시켜|다른\s*왕국으로|소속\s*바꿔)/.test(t)) return { type: 'divine', action: 'convertFaction', location, text: t };
  {
    // 세계 법칙 토글
    const lawRules = [
      ['peaceWorld', /(전쟁\s*금지|평화\s*법칙|전쟁\s*못\s*하게|전쟁\s*그만\s*법)/],
      ['allImmortal', /(모두\s*불멸|전원\s*불멸|모든\s*사람\s*불멸|불멸\s*법칙)/],
      ['noHunger', /(무한\s*식량|굶주림\s*없|배\s*안\s*고파)/],
      ['infiniteResources', /(무한\s*자원|자원\s*무한|돈\s*무한)/],
      ['friendlyMonsters', /(괴물\s*온순|몬스터\s*온순|괴물\s*순하게|괴물\s*안\s*공격)/],
      ['turboGrowth', /(초고속\s*성장|빠른\s*성장|성장\s*2배|초고속\s*번식)/],
      ['autoDisasters', /(자연\s*재난\s*(?:자동\s*)?(?:켜|끄|on|off|토글)|자동\s*재난)/i]
    ];
    for (const [id, re] of lawRules) {
      if (re.test(t)) {
        const off = /(?:끄|꺼|off|해제|금지)/.test(t) && id !== 'peaceWorld';
        const on = /(?:켜|켜줘|on|걸어)/.test(t);
        return { type: 'law', law: id, value: on ? true : off ? false : undefined, text: t };
      }
    }
  }
  if (/(전쟁\s*금지|금지)/.test(t) && /(전쟁)/.test(t)) return { type: 'law', law: 'peaceWorld', value: true, text: t };

  /* ── 0-D. 인구 배율 조절: "인구 2배", "인구 절반", "인구 늘려" ── */
  {
    if (/(인구|주민|사람|백성)\s*(?:를|을)?\s*(?:2배|두\s*배|두배|세\s*배|3배|폭발|확\s*늘려|늘려|증가|늘|불려|불)/.test(t) && !/(\d+\s*(?:명|마리|개))/.test(t)) {
      let factor = 2;
      if (/세\s*배|3배/.test(t)) factor = 3;
      return { type: 'popScale', factor, text: t };
    }
    if (/(인구|주민|사람|백성)\s*(?:를|을)?\s*(?:절반|반으로|반\s*줄|줄여|감소|줄|반)/.test(t) && !/(\d+\s*(?:명|마리|개))/.test(t)) {
      return { type: 'popScale', factor: 0.5, text: t };
    }
  }
  /* ── 0-E. 인구/생물 대량 생성: "인구 생성", "인구 50명 생성", "인구 100명" ── */
  {
    if (/(인구|주민|사람|시민|인간)\s*(?:를|을)?\s*(?:\d+\s*(?:명|마리|개)?\s*)?(?:생성|소환|추가|만들|창조|늘려|출산)/.test(t)
      || /^(?:인구|주민)\s*\d+\s*(?:명)?$/.test(t)) {
      const cnt = parseCount(body, 20, 300);
      const sp = /엘프/.test(t) ? 'elf' : /오크/.test(t) ? 'orc' : /드워프/.test(t) ? 'dwarf' : 'human';
      return { type: 'spawn', kind: sp, count: cnt, location, text: t };
    }
    if (/(인구|주민)\s*\d+\s*(?:명|마리)?\s*$/.test(t)) return { type: 'spawn', kind: 'human', count: parseCount(body, 20, 300), location, text: t };
  }

  /* ── 1. 새 맵 프리셋 & 초기화 ── */
  {
    const mp = t.match(/(?:새\s*맵|맵|세계|월드)?\s*(군도|세계\s*대륙|대륙풍|대륙|화산\s*섬|화산|설원\s*대륙|설원|빙하\s*대륙|빙하)/);
    if (mp && /(새\s*맵|맵|새로|만들|생성|로|으로|바꿔|불러|프리셋)/.test(t)) {
      const preset = {
        군도: 'archipelago', 대륙: 'continents', '세계 대륙': 'continents', 대륙풍: 'continents',
        '화산 섬': 'volcano', 화산: 'volcano', 설원: 'snow', '설원 대륙': 'snow', 빙하: 'snow', '빙하 대륙': 'snow'
      }[mp[1].replace(/\s+/g, ' ')] || normalizePreset(mp[1].replace(/\s+/g, ''));
      return { type: 'regenerate', preset, text: t };
    }
    if (/(초기화|리셋|새로\s*시작|새\s*세계|월드\s*리셋|처음부터|원점|다\s*새로)/.test(t)) {
      return { type: 'reset', preset: null, text: t };
    }
  }

  /* ── 2. 시간 제어 ── */
  if (/(시간|시계|세상|세계).*(멈|정지|멈춰|스탑)|일시\s*정지|^(멈춰|멈춰줘|멈춰라|정지|스탑)$|잠깐\s*멈/.test(t)) {
    return { type: 'speed', speed: 0, text: t };
  }
  if (/(다시\s*시작|재개|계속|시간.*(돌|흐르|진행|움직|돌려)|풀어|천천히\s*돌|시작해)/.test(t) && !/새로\s*시작/.test(t)) {
    return { type: 'resume', text: t };
  }
  {
    const sp = t.match(/(\d+)\s*배\s*속|배속\s*(\d+)|시간\s*(?:을)?\s*(\d+)\s*배|(\d+)\s*배로/);
    if (sp) {
      const n = parseInt(sp[1] || sp[2] || sp[3] || sp[4], 10);
      if (n > 0) return { type: 'speed', speed: clamp(n, 1, 16), text: t };
    }
    if (/빨리\s*감|빠르게|가속|시간\s*빨리/.test(t)) return { type: 'speed', speed: 3, text: t };
    if (/느리게|천천히/.test(t)) return { type: 'speed', speed: 1, text: t };
  }

  /* ── 3. 날씨 ── */
  if (/산성비/.test(t)) return { type: 'weather', weather: 'acid', duration: 28, text: t };
  if (/(^|\s)눈(\s|이|을|와|보라|꽃|내|좀|뿌)|폭설|눈보라/.test(t)) return { type: 'weather', weather: 'snow', duration: 28, text: t };
  if (/(비\s*(내|를|가|와|오|뿌|좀)|폭우|소나기|단비|홍수|장대비|^비$|비\s*와)/.test(t) && !/산성비/.test(t)) {
    return { type: 'weather', weather: 'rain', duration: 28, text: t };
  }
  if (/(맑게|맑음|화창|비\s*그쳐|눈\s*그쳐|날\s*맑|해\s*나와|해\s*뜨)/.test(t)) {
    return { type: 'weather', weather: 'clear', duration: 0, text: t };
  }

  /* ── 4. 재난 ── */
  if (/(핵\s*폭탄|핵\s*폭발|핵\s*공격|원자\s*폭탄|수소\s*폭탄|핵을|핵\s*터뜨|핵폭)/.test(t)) {
    return { type: 'disaster', disaster: 'nuke', count: 1, location, text: t };
  }
  if (/(운석|메테오|유성|별똥별|혜성)/.test(t)) {
    return { type: 'disaster', disaster: 'meteor', count: parseCount(body, 1, 10), location, text: t };
  }
  if (/(번개|벼락|천둥|뇌전)/.test(t)) {
    return { type: 'disaster', disaster: 'lightning', count: parseCount(body, 1, 30), location, text: t };
  }
  if (/(토네이도|회오리|돌개바람|태풍)/.test(t)) {
    return { type: 'disaster', disaster: 'tornado', count: parseCount(body, 1, 5), location, text: t };
  }
  if (/(지진|땅\s*갈라|대지진)/.test(t)) {
    return { type: 'disaster', disaster: 'earthquake', count: 1, location, text: t };
  }
  if (/(폭죽|불꽃\s*놀이|축제|불꽃\s*쇼|불꽃놀이)/.test(t)) {
    return { type: 'disaster', disaster: 'fireworks', count: 1, location, text: t };
  }
  if (/(축복\s*의?\s*비|축복비|별가루|황금비|축복을\s*내|축복\s*비|축복\s*내려)/.test(t)) {
    return { type: 'disaster', disaster: 'blessrain', count: 1, location, text: t };
  }
  if (/(역병|전염병|독가스|질병\s*퍼|전염\s*시|바이러스|감염\s*퍼|페스트)/.test(t)) {
    return { type: 'disaster', disaster: 'acid', count: 1, location, text: t };
  }
  if (/(물\s*폭탄|물을\s*뿌|물\s*뿌|소화|진화|불을\s*꺼|불\s*꺼|비\s*뿌려|물\s*세례)/.test(t)) {
    return { type: 'disaster', disaster: 'rain', count: 1, location, text: t };
  }
  if (/(산불|화재|불을\s*질|불\s*질|불\s*붙|불태워|태워\s*버|방화|불이야|^불$|불\s*놔|불\s*내|불\s*좀|지르)/.test(t)) {
    return { type: 'disaster', disaster: 'fire', count: parseCount(body, 1, 6), location, text: t };
  }

  /* ── 5. 생명 소환 ── */
  if (/드래곤|(?:^|\s)용(?:\s|\d|을|이|들|소환|등장)/.test(t)) {
    return { type: 'spawn', kind: 'dragon', count: parseCount(body, 1, 20), location, text: t };
  }
  if (/좀비/.test(t)) {
    return { type: 'spawn', kind: 'zombie', count: parseCount(body, 10, 200), location, text: t };
  }
  if (/(살인범|살인마|연쇄\s*살인|흉악범|악당|사이코|미치광이)/.test(t)) {
    return { type: 'spawn', kind: 'murderer', count: parseCount(body, 1, 10), location, text: t };
  }
  if (/(영웅|용사|히어로|수호자|성기사)/.test(t)) {
    return { type: 'spawn', kind: 'hero', count: parseCount(body, 1, 10), location, text: t };
  }
  if (/(성직자|사제|신부|목사|전도사|교황)/.test(t)) {
    return { type: 'spawn', kind: 'priest', count: parseCount(body, 2, 20), location, text: t };
  }
  if (/(학자|과학자|현자|천재|지식인)/.test(t)) {
    return { type: 'spawn', kind: 'scholar', count: parseCount(body, 2, 20), location, text: t };
  }
  if (/늑대/.test(t)) {
    return { type: 'spawn', kind: 'wolf', count: parseCount(body, 4, 60), location, text: t };
  }
  if (/(^|\s)양(\s|들|을|이|소환|놓|풀|\d|한|두|세|네|다섯|열)|양\s*\d/.test(t)) {
    return { type: 'spawn', kind: 'sheep', count: parseCount(body, 5, 100), location, text: t };
  }
  /* 새 종족 (엘프·오크·드워프) */
  if (/엘프/.test(t)) return { type: 'spawn', kind: 'elf', count: parseCount(body, 8, 200), location, text: t };
  if (/오크/.test(t)) return { type: 'spawn', kind: 'orc', count: parseCount(body, 8, 200), location, text: t };
  if (/드워프/.test(t)) return { type: 'spawn', kind: 'dwarf', count: parseCount(body, 8, 200), location, text: t };
  /* 보스·괴수 */
  if (/해골/.test(t)) return { type: 'spawn', kind: 'skeleton', count: parseCount(body, 6, 120), location, text: t };
  if (/악마/.test(t)) return { type: 'spawn', kind: 'demon', count: parseCount(body, 1, 30), location, text: t };
  if (/골렘/.test(t)) return { type: 'spawn', kind: 'golem', count: parseCount(body, 1, 20), location, text: t };
  if (/천사/.test(t)) return { type: 'spawn', kind: 'angel', count: parseCount(body, 1, 30), location, text: t };
  if (/크라켄/.test(t)) return { type: 'spawn', kind: 'kraken', count: parseCount(body, 1, 10), location, text: t };
  if (/UFO|유에프오|외계인/i.test(t)) return { type: 'spawn', kind: 'ufo', count: parseCount(body, 1, 15), location, text: t };
  if (/(인간|사람|주민|시민|남자|여자|백성|인류)/.test(t)) {
    return { type: 'spawn', kind: 'human', count: parseCount(body, 5, 300), location, text: t };
  }

  /* ── 6. 축복 · 권능 ── */
  if (/(축복)/.test(t)) return { type: 'blessAll', text: t };
  if (/(저주)/.test(t)) return { type: 'curseAll', text: t };
  if (/(부자|돈\s*많|돈을\s*줘|부유|재산|금수저|백만장자|큰\s*돈)/.test(t)) return { type: 'richAll', text: t };
  if (/(불멸|영생|불사|죽지\s*않|무적)/.test(t)) return { type: 'immortalAll', text: t };
  if (/(왕으로|왕\s*만들|왕이\s*되|국왕|왕\s*세워|왕\s*올려)/.test(t)) return { type: 'kingOne', location, text: t };
  if (/(결혼|혼인|장가|시집)/.test(t)) return { type: 'marryAll', location, text: t };
  if (/(출산|아이\s*낳|아기|2세|자녀|출생|임신)/.test(t)) return { type: 'birthAll', location, text: t };

  /* ── 7. 문명 · 외교 ── */
  if (/(세계\s*대전|전\s*세계\s*전쟁|모두\s*전쟁|전쟁\s*전부|대전쟁|전면\s*전쟁)/.test(t)) {
    return { type: 'civ', action: 'worldwar', text: t };
  }
  if (/(평화|휴전|종전|화해|용서|그만\s*싸워|싸움\s*그만|전쟁\s*그만)/.test(t)) {
    return { type: 'civ', action: 'peace', text: t };
  }
  if (/(동맹|연합|손\s*잡|친구\s*만들|동맹\s*맺)/.test(t)) {
    return { type: 'civ', action: 'alliance', text: t };
  }
  if (/(전쟁|선전\s*포고|공격해|쳐\s*들어|개전|전면전)/.test(t)) {
    return { type: 'civ', action: 'war', text: t };
  }
  if (/(혁명|반란|쿠데타|봉기)/.test(t)) {
    return { type: 'civ', action: 'revolution', text: t };
  }
  if (/(시대\s*업|시대\s*발전|기적|기술\s*(올|발전|업|높)|과학\s*(올|발전|높)|문명\s*(발전|올|높)|르네상스|산업\s*혁명|시대\s*열)/.test(t)) {
    return { type: 'civ', action: 'techup', text: t };
  }
  if (/(인구\s*(2배|두\s*배|폭발|늘|증가|불)|인구를\s*늘|주민\s*늘|사람\s*더)/.test(t)) {
    return { type: 'popScale', factor: 2, text: t };
  }

  /* ── 8. 이동 ── */
  if (/(이동|가줘|데려가|보여줘|화면|카메라|집중)/.test(t) && location) {
    return { type: 'focus', location, text: t };
  }

  /* ── 9. 신의 권능 100 · 인생 사건 240 (v2 데이터) ── */
  {
    const pw = findPowers100(t);
    if (pw.length) {
      const best = pw[0];
      if (t.includes(best.power.name) || best.score >= 2) return { type: 'power100', n: best.power.n, arg: extractArg(t, best.power), location, text: t };
    }
    const le = findLifeEvent(t);
    if (le && (t.includes(le.event.name) || le.score >= 3)) return { type: 'lifeEvent', id: le.event.id, location, text: t };
  }

  return null;
}

/* 권능 인자 추출 (하늘 문구·달 색 등) */
function extractArg(t, power) {
  const quotes = t.match(/["'“”‘’「」]([^"'“”‘’「」]{1,30})["'“”‘’「」]/);
  if (quotes) return quotes[1].trim();
  if (power && power.n === 84) {
    const rest = t.replace(/하늘에/g, '').replace(/거대한/g, '').replace(/(?:문구|글씨|글자|문자)/g, '').replace(/^(?:띄워|써|보여)\s*/, '').trim();
    if (rest) return rest.slice(0, 24);
  }
  if (power && power.n === 85) {
    const hex = t.match(/#[0-9a-fA-F]{6}/);
    if (hex) return hex[0];
  }
  return null;
}

/* ─────────────────────────────────────────────
   위치 해석
   ───────────────────────────────────────────── */
export function resolveLocation(world, rawLoc, ctx = {}) {
  let missing = null;
  if (rawLoc) {
    const clean = String(rawLoc).replace(/\s+/g, '');
    const ks = world.kingdoms || [];
    let k = ks.find((kk) => kk.name === clean) || ks.find((kk) => kk.name.includes(clean) || clean.includes(kk.name));
    if (k) return { x: k.capitalX + 0.5, y: k.capitalY + 0.5, label: k.name, found: true };
    if (/^(서울|수도|왕도|수도권|수도시|캐피탈|서울시)$/.test(clean) && ks.length) {
      const biggest = ks.slice().sort((a, b) => (b.territoryCount || 0) - (a.territoryCount || 0))[0];
      return { x: biggest.capitalX + 0.5, y: biggest.capitalY + 0.5, label: `${biggest.name} 수도`, found: true };
    }
    if (/(가장큰|최대|제일큰|큰)왕국/.test(clean) || /^(왕국|제국|문명)$/.test(clean)) {
      if (ks.length) {
        const biggest = ks.slice().sort((a, b) => getKingdomPopulation(world, b) - getKingdomPopulation(world, a))[0];
        return { x: biggest.capitalX + 0.5, y: biggest.capitalY + 0.5, label: biggest.name, found: true };
      }
    }
    if (/(화면|여기|중앙|카메라)/.test(clean) && ctx && ctx.at) {
      return { x: ctx.at.x, y: ctx.at.y, label: '화면 중심', found: true };
    }
    const c = world.creatures.find((cc) => cc.name === clean || cc.name.includes(clean));
    if (c) return { x: c.x, y: c.y, label: c.name, found: true };
    missing = rawLoc;
  }
  if (ctx && ctx.at && Number.isFinite(ctx.at.x) && Number.isFinite(ctx.at.y)) {
    return {
      x: ctx.at.x, y: ctx.at.y,
      label: missing ? `'${missing}' 주변(화면 중심)` : '화면 중심',
      found: !missing, missing
    };
  }
  if (world.kingdoms && world.kingdoms.length) {
    const biggest = world.kingdoms.slice().sort((a, b) => (b.territoryCount || 0) - (a.territoryCount || 0))[0];
    return {
      x: biggest.capitalX + 0.5, y: biggest.capitalY + 0.5,
      label: missing ? `'${missing}' 대신 ${biggest.name}` : biggest.name,
      found: !missing, missing
    };
  }
  const land = randomLandTile(world);
  return { x: land.x + 0.5, y: land.y + 0.5, label: missing ? `'${missing}' 대신 황야` : '황야', found: !missing, missing };
}

function findMentionedKingdoms(world, text) {
  const compact = String(text || '').replace(/\s+/g, '');
  const found = [];
  for (const k of world.kingdoms) {
    const idx = compact.indexOf(k.name);
    if (idx >= 0) found.push({ k, idx });
  }
  found.sort((a, b) => a.idx - b.idx);
  return found.map((f) => f.k);
}

/* ─────────────────────────────────────────────
   실행기
   ───────────────────────────────────────────── */
export function executeCommand(world, text, ctx = {}) {
  const parsed = parseCommand(text);
  if (!parsed.ok) {
    return {
      ok: false,
      reply: `🤔 그 말은 아직 이해 못 했어요. 이렇게 말해 보세요 → ${parsed.suggestions.join(' / ')}`,
      suggestions: parsed.suggestions,
      intents: [], results: [], executed: 0
    };
  }
  const results = [];
  for (const intent of parsed.intents) {
    try {
      results.push(runIntent(world, intent, ctx));
    } catch (e) {
      results.push({ ok: false, reply: `⚠️ 실행 중 문제가 생겼어요: ${e && e.message ? e.message : e}` });
    }
  }
  const replies = results.filter((r) => r && r.reply).map((r) => r.reply);
  if (parsed.unmatched && parsed.unmatched.length) {
    replies.push(`(못 알아들은 말: "${parsed.unmatched.join('", "')}")`);
  }
  updateStats(world);
  return {
    ok: results.some((r) => r.ok),
    reply: replies.join(' '),
    intents: parsed.intents,
    results,
    executed: results.filter((r) => r.ok).length,
    unmatched: parsed.unmatched
  };
}

function jitter(world, x, y, r) {
  const a = Math.random() * Math.PI * 2;
  const d = Math.sqrt(Math.random()) * r;
  return { x: clamp(x + Math.cos(a) * d, 0.5, world.width - 0.5), y: clamp(y + Math.sin(a) * d, 0.5, world.height - 0.5) };
}

function runIntent(world, intent, ctx) {
  const t = intent.text || '';
  switch (intent.type) {
    case 'speed': {
      setSpeed(world, intent.speed);
      if (intent.speed <= 0) return { ok: true, reply: '⏸ 시간을 멈췄다!' };
      return { ok: true, reply: `⏩ 시간이 ${intent.speed}배속으로 흐른다!` };
    }
    case 'resume': {
      const sp = world.lastSpeed && world.lastSpeed > 0 ? world.lastSpeed : 1;
      setSpeed(world, sp);
      return { ok: true, reply: `▶ 다시 시간이 흐른다! (${sp}x)` };
    }
    case 'weather': {
      setWeather(world, intent.weather, intent.duration || 26);
      const msgs = { rain: '🌧️ 비가 내리기 시작했다!', snow: '❄️ 눈이 내리기 시작했다!', acid: '☣️ 산성비가 내린다...', clear: '☀️ 하늘이 맑게 갰다!' };
      emitSfx(world, intent.weather === 'snow' ? 'click' : 'rain');
      return { ok: true, reply: msgs[intent.weather] || '날씨가 바뀌었다!' };
    }
    case 'reset':
    case 'regenerate': {
      const preset = intent.preset || world.preset || 'archipelago';
      const seed = ctx && ctx.seed !== undefined ? ctx.seed : ((world.seed * 31 + 17) | 0) || 12345;
      regenerateWorld(world, preset, seed, { populate: true });
      if (typeof ctx.onRegenerate === 'function') ctx.onRegenerate(world, preset);
      const names = { archipelago: '🏝️ 군도', continents: '🌍 세계 대륙풍', volcano: '🌋 화산 섬', snow: '❄️ 설원 대륙' };
      return { ok: true, reply: `🌍 세계를 새로 만들었다! (${names[normalizePreset(preset)] || preset})`, regenerated: true };
    }
    case 'disaster': return runDisaster(world, intent, ctx);
    case 'spawn': return runSpawn(world, intent, ctx);
    case 'blessAll': {
      let n = 0;
      for (const c of world.creatures.slice()) {
        if (c.kind === 'human' && !c.dead) { blessCreature(world, c); n++; }
        else if ((c.kind === 'sheep' || c.kind === 'wolf' || c.kind === 'dragon') && !c.dead) { c.hp = c.maxHp; c.blessed = true; }
      }
      addHistory(world, { type: 'bless', text: `신의 축복이 전 세계에 내렸다 (${n}명)`, importance: 'minor' });
      emitSfx(world, 'chime');
      return { ok: true, reply: `✨ 모든 생명을 축복했다! (${n}명 회복·행복)` };
    }
    case 'curseAll': {
      let cursed = 0, turned = 0;
      for (const c of world.creatures.slice()) {
        if (c.kind !== 'human' || c.dead) continue;
        if (turned < 8 && c.role !== 'murderer' && c.role !== 'hero' && !c.immortal && chance(world, 0.2)) {
          const r = curseCreature(world, c);
          if (r.turnedToMurderer) turned++;
          cursed++;
        } else {
          curseWeak(world, c);
          cursed++;
        }
      }
      addHistory(world, { type: 'curse', text: `어두운 저주가 세상에 퍼졌다 (${turned}명이 살인마로 변함)`, importance: 'minor' });
      return { ok: true, reply: `💀 전 세계에 저주를 내렸다... (${cursed}명 영향, ${turned}명이살인마로 변함)` };
    }
    case 'richAll': {
      let n = 0;
      for (const c of world.creatures) {
        if (c.kind === 'human' && !c.dead) { makeRich(world, c, 5000); n++; }
      }
      return { ok: true, reply: `💰 모든 주민 ${n}명을 부자로 만들었다! (5000G씩)` };
    }
    case 'immortalAll': {
      let n = 0;
      for (const c of world.creatures) {
        if (c.kind === 'human' && !c.dead) { makeImmortal(world, c); n++; }
      }
      return { ok: true, reply: `♾ 모든 주민 ${n}명에게 불멸을 부여했다!` };
    }
    case 'kingOne': {
      const loc = resolveLocation(world, intent.location, ctx);
      let c = nearestCreature(world, loc.x, loc.y, 30, (o) => o.kind === 'human' && o.role !== 'murderer' && o.job !== 'child');
      if (!c) c = world.creatures.find((o) => o.kind === 'human' && o.role !== 'murderer');
      if (!c) {
        spawnHumans(world, loc.x, loc.y, 3);
        c = world.creatures.find((o) => o.kind === 'human');
      }
      if (!c) return { ok: false, reply: '👑 왕으로 만들 주민이 없어요.' };
      const k = makeKing(world, c);
      return { ok: true, reply: `👑 '${c.name}'을(를) ${k ? k.name : '왕국'}의 왕으로 만들었다!` };
    }
    case 'marryAll': {
      let count = 0;
      const singles = world.creatures.filter((c) => c.kind === 'human' && !c.spouseId && c.role !== 'murderer' && c.job !== 'child' && c.age >= 18 && !c.dead);
      for (const a of singles) {
        if (a.spouseId) continue;
        const b = singles.find((o) => o !== a && !o.spouseId && o.gender !== a.gender && o.kingdomId === a.kingdomId && dist(a.x, a.y, o.x, o.y) < 40);
        if (b && marryCreatures(world, a, b)) count++;
      }
      return { ok: true, reply: count ? `💍 ${count}쌍의 커플을 맺어주었다!` : '💍 맺어줄 미혼 남녀가 없어요.' };
    }
    case 'birthAll': {
      let count = 0;
      for (const c of world.creatures.slice()) {
        if (c.kind !== 'human' || !c.spouseId || c.dead || c.id > c.spouseId) continue;
        const s = findCreature(world, c.spouseId);
        if (!s || s.dead) continue;
        const mother = c.gender === 'f' ? c : s;
        const father = c.gender === 'f' ? s : c;
        if (giveBirth(world, mother, father)) count++;
      }
      return { ok: true, reply: count ? `👶 ${count}쌍의 부부에게 새 생명이 태어났다!` : '👶 부부가 없어서 아기가 태어나지 않았어요.' };
    }
    case 'civ': return runCiv(world, intent, ctx);
    case 'focus': {
      const loc = resolveLocation(world, intent.location, ctx);
      if (typeof ctx.focus === 'function') ctx.focus(loc.x, loc.y);
      return { ok: true, reply: `📍 ${loc.label}(으)로 시선을 옮겼다!` };
    }
    case 'rename': return runRename(world, intent, ctx);
    case 'popScale': return runPopScale(world, intent, ctx);
    case 'divine': return runDivine(world, intent, ctx);
    case 'law': {
      const r = toggleLaw(world, intent.law, intent.value);
      return { ok: r.ok, reply: r.ok ? `⚖️ ${r.message}` : r.message };
    }
    case 'power100': {
      const target = targetFromCtx(world, ctx, intent.location);
      const r = runPower100(world, intent.n, target, intent.arg);
      return { ok: !!(r && r.ok), reply: (r && r.message) || '권능을 발동했다.', result: r };
    }
    case 'lifeEvent': {
      const sel = ctx && ctx.selection ? ctx.selection : null;
      const r = runLifeEvent(world, intent.id, sel);
      return { ok: !!(r && r.ok), reply: (r && r.message) || '사건이 일어났다.', result: r };
    }
    default:
      return { ok: false, reply: '' };
  }
}

function targetFromCtx(world, ctx, location) {
  const sel = ctx && ctx.selection;
  if (sel && sel.type && sel.id) {
    if (sel.type === 'creature') return { kind: 'human', id: sel.id };
    if (sel.type === 'kingdom') return { kind: 'country', id: sel.id };
  }
  if (location) {
    const clean = String(location).replace(/\s+/g, '');
    const k = world.kingdoms.find((kk) => kk.name === clean || kk.name.includes(clean));
    if (k) return { kind: 'country', id: k.id };
  }
  return null;
}

/* ── 이름 변경 ── */
function runRename(world, intent, ctx) {
  let c = null;
  if (ctx && ctx.selectedId) c = findCreature(world, ctx.selectedId);
  if (!c && world.player && world.player.active) c = findCreature(world, world.player.creatureId);
  if (!c && ctx && ctx.selection && ctx.selection.type === 'creature') c = findCreature(world, ctx.selection.id);
  if (!c) return { ok: false, reply: '✏️ 이름을 바꿀 주민을 먼저 선택하거나, 빙의 중에 말해 주세요.' };
  const clean = String(intent.name || '').replace(/[\s]+/g, ' ').trim().slice(0, 24);
  if (!clean) return { ok: false, reply: '✏️ 이름이 비어 있어요. 1~24자로 불러 주세요.' };
  const old = c.name;
  c.name = clean;
  addLifeEvent(world, c, `✏️ 이름이 '${old}'에서 '${clean}'(으)로 바뀌었다`);
  addHistory(world, { type: 'event', text: `✏️ '${old}'의 이름이 '${clean}'(으)로 바뀌었다`, x: c.x, y: c.y, importance: 'minor' });
  addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 1.6, dur: 0.6, color: '#ffd75e' });
  emitSfx(world, 'chime');
  return { ok: true, reply: `✏️ '${old}' → '${clean}' 이름을 바꿨다!`, renamedId: c.id };
}

/* ── 인구 배율 (2배 / 절반 / 늘려 / 줄여) ── */
function runPopScale(world, intent, ctx) {
  const mentioned = findMentionedKingdoms(world, intent.text || '');
  let targets = mentioned.length ? mentioned : world.kingdoms.slice();
  const factor = intent.factor || 2;
  let before = 0, after = 0, capped = false;
  for (const k of targets) {
    const list = world.creatures.filter((c) => c.kind === 'human' && c.kingdomId === k.id && !c.dead);
    const cur = list.length;
    const want = Math.max(0, Math.round(cur * factor));
    before += cur;
    let actual = cur;
    if (want > cur) {
      const room = Math.max(0, MAX_CREATURES - world.creatures.length);
      const add = Math.min(want - cur, room, 80);
      if (add < want - cur) capped = true;
      const r = spawnHumans(world, k.capitalX + 0.5, k.capitalY + 0.5, add);
      actual += (r.spawned ? r.spawned.length : add);
    } else if (want < cur) {
      const removable = list.filter((c) => c.role !== 'king');
      const del = Math.min(cur - want, removable.length);
      // 뒤섞어서 제거
      for (let i = removable.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); const t = removable[i]; removable[i] = removable[j]; removable[j] = t; }
      for (let i = 0; i < del; i++) killCreature(world, removable[i], 'fade', { absolute: true });
      actual -= del;
    }
    after += actual;
  }
  if (!targets.length) return { ok: false, reply: '👥 인구를 바꿀 왕국이 없어요.' };
  const delta = after - before;
  const word = factor > 1 ? `${factor}배` : '절반';
  addHistory(world, { type: 'kingdom', text: `👥 신의 명령으로 인구가 ${word}(으)로 바뀌었다 (${before} → ${after}명)`, x: world.kingdoms[0].capitalX, y: world.kingdoms[0].capitalY, importance: 'minor' });
  addEffect(world, { type: 'ring', x: world.kingdoms[0].capitalX + 0.5, y: world.kingdoms[0].capitalY + 0.5, radius: 4, dur: 0.7, color: '#7dff9a' });
  return {
    ok: true,
    reply: `👥 인구 ${word}! 주민 ${before}명 → ${after}명 (${delta >= 0 ? '+' : ''}${delta}명)${capped ? ` ⚠️ 개체 수 상한(${MAX_CREATURES})에 닿아 일부만 생성` : ''}`
  };
}

/* ── 절대 권능 (거대화·소인화·복제·건국·정화·괴물소멸·황금시대·이적·스냅샷) ── */
function runDivine(world, intent, ctx) {
  const loc = resolveLocation(world, intent.location, ctx);
  const pickTarget = () => {
    let c = ctx && ctx.selectedId ? findCreature(world, ctx.selectedId) : null;
    if (!c && world.player && world.player.active) c = findCreature(world, world.player.creatureId);
    if (!c && ctx && ctx.selection && ctx.selection.type === 'creature') c = findCreature(world, ctx.selection.id);
    if (!c) c = nearestCreature(world, loc.x, loc.y, 3.2, (o) => !o.dead) || nearestCreature(world, loc.x, loc.y, 30, (o) => !o.dead);
    return c;
  };
  switch (intent.action) {
    case 'titan':
    case 'tiny': {
      const c = pickTarget();
      if (!c) return { ok: false, reply: '🗿 크기를 바꿀 생물이 없어요.' };
      const r = applyScale(world, c, intent.action);
      return { ok: r.ok, reply: r.message };
    }
    case 'clone': {
      const c = pickTarget();
      if (!c) return { ok: false, reply: '🧬 복제할 생물이 없어요.' };
      const r = cloneCreature(world, c, intent.count || 3);
      return { ok: r.ok, reply: r.message };
    }
    case 'purifyAll': { const r = purifyAll(world); return { ok: r.ok, reply: r.message }; }
    case 'smiteMonsters': { const r = smiteMonsters(world); return { ok: r.ok, reply: r.message }; }
    case 'goldenAge': { const r = goldenAgeAll(world); return { ok: true, reply: `🌟 황금 시대! 왕국 ${r.kingdoms}곳 최고 시대 도약 · ${r.people}명 축복` }; }
    case 'snapshot': { const r = takeSnapshot(world); return { ok: r.ok, reply: r.message }; }
    case 'rewind': { const r = rewindSnapshot(world); return { ok: r.ok, reply: r.message }; }
    case 'foundCity': {
      const k = foundCityInstant(world, loc.x, loc.y);
      if (!k) return { ok: false, reply: '🏙️ 이 위치에는 왕국을 세울 수 없어요.' };
      return { ok: true, reply: `🏙️ 새 왕국 '${k.name}'이(가) 즉시 완성되었다! (주민 12명 · 건물 10여 채 · ★${loc.label})` };
    }
    case 'convertFaction': {
      const c = pickTarget();
      if (!c || c.kind !== 'human') return { ok: false, reply: '🔄 이적시킬 주민이 없어요.' };
      const r = convertFaction(world, c);
      return { ok: r.ok, reply: r.message };
    }
    default: return { ok: false, reply: '' };
  }
}

function curseWeak(world, c) {
  c.mood = 0;
  if (!c.immortal) c.hp = Math.max(1, c.hp - 20);
  addLifeEvent(world, c, '💀 저주에 시달렸다');
}

function runDisaster(world, intent, ctx) {
  const loc = resolveLocation(world, intent.location, ctx);
  const missNote = loc.missing ? ` ('${loc.missing}'을(를) 찾지 못해 ${ctx && ctx.at ? '화면 중심' : loc.label}에 시전)` : '';
  const x = loc.x, y = loc.y;
  const count = intent.count || 1;
  switch (intent.disaster) {
    case 'lightning': {
      let kills = 0;
      for (let i = 0; i < count; i++) {
        const p = count > 1 ? jitter(world, x, y, 2.2 + count * 0.15) : { x, y };
        const r = strikeLightning(world, p.x, p.y);
        kills += r.kills;
      }
      return { ok: true, reply: `⚡ ${loc.label}에 번개를 ${count}번 내렸다!${kills ? ` (${kills}명 감전)` : ''}${missNote}` };
    }
    case 'meteor': {
      for (let i = 0; i < count; i++) {
        const p = count > 1 ? jitter(world, x, y, 3.5) : { x, y };
        launchMeteor(world, p.x, p.y);
      }
      return { ok: true, reply: `☄️ ${loc.label}에 운석 ${count}개가 낙하한다!${missNote}` };
    }
    case 'nuke': {
      dropNuke(world, x, y);
      return { ok: true, reply: `☢️ ${loc.label}에 핵폭탄 투하! 잠시 후 모든 것이 사라진다...${missNote}` };
    }
    case 'tornado': {
      for (let i = 0; i < count; i++) {
        const p = count > 1 ? jitter(world, x, y, 5) : { x, y };
        spawnTornado(world, p.x, p.y);
      }
      return { ok: true, reply: `🌪️ ${loc.label}에 토네이도 ${count}개가 상륙했다!${missNote}` };
    }
    case 'earthquake': {
      const r = earthquake(world, x, y);
      return { ok: true, reply: `💢 ${loc.label}에 대지진 발생! (균열 ${r.cracks}개)${missNote}` };
    }
    case 'fireworks': {
      fireworks(world, x, y);
      return { ok: true, reply: `🎆 ${loc.label} 상공에 화려한 폭죽이 터진다!${missNote}` };
    }
    case 'blessrain': {
      const n = blessRain(world, x, y, 6);
      return { ok: true, reply: `✨ ${loc.label}에 축복의 비가 내려 ${n}명이 회복·불멸을 얻었다!${missNote}` };
    }
    case 'rain': {
      const r = rainArea(world, x, y, 5.5);
      return { ok: true, reply: `🌧️ ${loc.label}에 물폭탄! 불 ${r.extinguished}곳을 끄고 농작물을 키웠다!${missNote}` };
    }
    case 'acid': {
      const r = plagueArea(world, x, y, 5.5);
      return { ok: true, reply: `🧪 ${loc.label}에 역병 안개가 퍼진다! (${r.sick}명 감염)${missNote}` };
    }
    case 'fire': {
      for (let i = 0; i < count; i++) {
        const p = count > 1 ? jitter(world, x, y, 2.5) : { x, y };
        const n = igniteRadius(world, p.x, p.y, 3.2, 0.85, 6);
        if (i === 0) addEffect(world, { type: 'ring', x: p.x, y: p.y, radius: 3, dur: 0.5, color: '#ff8a3d' });
        if (i === count - 1) emitSfx(world, 'fire');
      }
      return { ok: true, reply: `🔥 ${loc.label}에 불을 질렀다! 산불이 번진다!${missNote}` };
    }
    default: return { ok: false, reply: '' };
  }
}

function runSpawn(world, intent, ctx) {
  const loc = resolveLocation(world, intent.location, ctx);
  const missNote = loc.missing ? ` ('${loc.missing}'을(를) 찾지 못해 ${ctx && ctx.at ? '화면 중심' : loc.label}에 소환)` : '';
  const x = loc.x, y = loc.y, count = intent.count || 1;
  switch (intent.kind) {
    case 'human': {
      const r = spawnHumans(world, x, y, count);
      const made = r.spawned ? r.spawned.length : 0;
      if (intent.name) {
        const c = (r.spawned || [])[0];
        if (c) { c.name = intent.name; addLifeEvent(world, c, `✏️ 신이 이름을 지어 주었다: '${intent.name}'`); }
      }
      const verb = r.joined ? `${r.kingdom.name}에 합류` : `새 왕국 '${r.kingdom.name}' 건국`;
      const capNote = r.capped ? ` ⚠️ 개체 수 상한(${MAX_CREATURES})으로 ${made}명만 생성` : '';
      return {
        ok: true, spawnResult: r, spawnedCount: made,
        reply: `${intent.name ? `🧑 '${intent.name}' 포함 ` : ''}${loc.label}에 인간 ${made}명을 만들었다! (${verb})${capNote}${missNote}`
      };
    }
    case 'elf': case 'orc': case 'dwarf': {
      const sp = SPECIES[b_kind(intent.kind)];
      const r = spawnSpeciesGroup(world, x, y, intent.kind, count);
      const made = r.spawned ? r.spawned.length : 0;
      if (intent.name && r.spawned && r.spawned[0]) r.spawned[0].name = intent.name;
      const verb = r.joined ? `${r.kingdom.name}에 합류` : `새 왕국 '${r.kingdom.name}' 건국`;
      const capNote = r.capped ? ` ⚠️ 개체 수 상한(${MAX_CREATURES})으로 ${made}명만 생성` : '';
      return { ok: true, spawnResult: r, spawnedCount: made, reply: `${sp.emoji} ${loc.label}에 ${sp.name} ${made}명을 만들었다! (${verb})${capNote}${missNote}` };
    }
    case 'sheep': {
      const r = spawnSheepGroup(world, x, y, count);
      return { ok: true, reply: `🐑 ${loc.label}에 양 ${r.length}마리를 풀어놓았다!${r.capped ? ' (상한 도달)' : ''}${missNote}` };
    }
    case 'wolf': {
      const r = spawnWolfGroup(world, x, y, count);
      return { ok: true, reply: `🐺 ${loc.label}에 늑대 ${r.length}마리가 나타났다!${r.capped ? ' (상한 도달)' : ''}${missNote}` };
    }
    case 'zombie': {
      const r = spawnZombieGroup(world, x, y, count);
      addHistory(world, { type: 'plague', text: `좀비 ${r.length}마리가 ${loc.label}에 출몰했다!`, x, y, importance: r.length >= 20 ? 'major' : 'minor' });
      emitSfx(world, 'roar');
      return { ok: true, reply: `🧟 ${loc.label}에 좀비 ${r.length}마리를 소환했다! 물린 주민은 좀비가 된다!${r.capped ? ' (상한 도달)' : ''}${missNote}` };
    }
    case 'dragon': {
      const r = spawnDragonGroup(world, x, y, count);
      if (intent.name && r[0]) r[0].name = intent.name;
      return { ok: true, reply: `🐉 ${loc.label} 하늘에 드래곤 ${r.length}마리가 나타났다!${intent.name ? ` ('${intent.name}')` : ''} 마을을 불태운다!${missNote}` };
    }
    case 'skeleton': case 'demon': case 'golem': case 'angel': case 'kraken': case 'ufo': {
      const r = spawnMonsterGroup(world, intent.kind, x, y, count, intent.name ? { name: intent.name } : {});
      const label = { skeleton: '💀 해골 군단', demon: '😈 악마', golem: '🗿 거대 골렘', angel: '😇 천사', kraken: '🐙 크라켄', ufo: '🛸 UFO' }[intent.kind];
      if (intent.kind === 'angel') {
        for (const a of r) { a.workTimer = 0; }
      }
      return { ok: true, spawnResult: r, reply: `${label} ${r.length}마리를 ${loc.label}에 소환했다!${intent.name ? ` ('${intent.name}')` : ''}${r.capped ? ' (상한)' : ''}${missNote}` };
    }
    case 'murderer': {
      const out = [];
      for (let i = 0; i < Math.min(count, 30); i++) {
        const c = spawnMurderer(world, x + (Math.random() - 0.5) * 4, y + (Math.random() - 0.5) * 4);
        if (intent.name && i === 0) c.name = intent.name;
        out.push(c);
      }
      return { ok: true, reply: `🔪 ${loc.label}에 살인범 ${out.length}명이 출몰했다!${missNote}` };
    }
    case 'hero': {
      let n = 0;
      for (let i = 0; i < Math.min(count, 30); i++) {
        if (world.creatures.length > MAX_CREATURES) break;
        const c = spawnHero(world, x + (Math.random() - 0.5) * 3, y + (Math.random() - 0.5) * 3);
        if (intent.name && i === 0) c.name = intent.name;
        if (intent.name && i === 0) { c.title = '영웅'; }
        n++;
      }
      return { ok: true, reply: `🦸 ${loc.label}에 영웅 ${n}명이 등장했다!${intent.name ? ` ('${intent.name}')` : ''} 좀비·드래곤·살인범을 사냥한다!${missNote}` };
    }
    case 'priest': {
      let n = 0;
      for (let i = 0; i < Math.min(count, 30); i++) {
        if (world.creatures.length > MAX_CREATURES) break;
        const c = spawnPriest(world, x + (Math.random() - 0.5) * 3, y + (Math.random() - 0.5) * 3);
        if (intent.name && i === 0) c.name = intent.name;
        n++;
      }
      return { ok: true, reply: `🙏 ${loc.label}에 성직자 ${n}명이 나타났다!` };
    }
    case 'scholar': {
      let n = 0;
      for (let i = 0; i < Math.min(count, 30); i++) {
        if (world.creatures.length > MAX_CREATURES) break;
        const c = spawnScholar(world, x + (Math.random() - 0.5) * 3, y + (Math.random() - 0.5) * 3);
        if (intent.name && i === 0) c.name = intent.name;
        n++;
      }
      return { ok: true, reply: `🎓 ${loc.label}에 학자 ${n}명이 나타났다!` };
    }
    default: return { ok: false, reply: '' };
  }
}

function b_kind(k) { return SPECIES[k] ? k : 'human'; }

function runCiv(world, intent, ctx) {
  const text = intent.text || '';
  const mentioned = findMentionedKingdoms(world, text);
  switch (intent.action) {
    case 'worldwar': {
      const pairs = worldWar(world);
      if (pairs === 0) {
        const k = world.kingdoms[0];
        if (!k) return { ok: false, reply: '⚔️ 세계대전을 일으킬 왕국이 없어요.' };
      }
      return { ok: true, reply: `⚔️ 세계대전 발발! ${world.kingdoms.length}개 왕국이 서로 전쟁 중이다! (${pairs}쌍 선전포고)` };
    }
    case 'peace': {
      if (mentioned.length >= 2) {
        const r = makePeace(world, mentioned[0].id, mentioned[1].id);
        return { ok: true, reply: r.ok ? `🕊️ ${mentioned[0].name}와 ${mentioned[1].name}이(가) 평화 협정을 맺었다!` : '🕊️ 평화 협정 실패' };
      }
      if (!world.kingdoms.length) return { ok: false, reply: '🕊️ 평화를 맺을 왕국이 없어요.' };
      const ended = worldPeace(world);
      return { ok: true, reply: `🕊️ 전 세계에 평화가 찾아왔다! (전쟁 ${ended}건 종료)` };
    }
    case 'alliance': {
      if (mentioned.length >= 2) {
        const r = makeAlliance(world, mentioned[0].id, mentioned[1].id);
        return { ok: true, reply: r.ok ? `🤝 ${mentioned[0].name}와 ${mentioned[1].name}이(가) 동맹을 맺었다!` : '🤝 동맹 실패' };
      }
      if (world.kingdoms.length < 2) return { ok: false, reply: '🤝 동맹을 맺을 왕국이 부족해요.' };
      const n = declareWorldAlliance(world);
      return { ok: true, reply: `🤝 모든 왕국이 동맹을 맺었다! (${n}쌍)` };
    }
    case 'war': {
      let a = mentioned[0], b = mentioned[1];
      if (!a || !b) {
        if (world.kingdoms.length < 2) {
          const rival = ensureRivalKingdom(world, world.kingdoms[0] || null);
          if (rival) { a = world.kingdoms[0]; b = rival; }
        } else {
          const sorted = world.kingdoms.slice().sort((x, y) => (y.territoryCount || 0) - (x.territoryCount || 0));
          if (a) b = sorted.find((k) => k !== a);
          else { a = sorted[0]; b = sorted[1]; }
        }
      }
      if (!a || !b) return { ok: false, reply: '⚔️ 전쟁을 일으킬 왕국이 부족해요.' };
      const r = declareWar(world, a.id, b.id);
      if (!r.ok) return { ok: true, reply: r.reason === 'already' ? `⚔️ ${a.name}와 ${b.name}은(는) 이미 전쟁 중이다!` : '⚔️ 전쟁 선포 실패' };
      return { ok: true, reply: `⚔️ ${a.name}이(가) ${b.name}에 전쟁을 선포했다!` };
    }
    case 'revolution': {
      let target = mentioned[0];
      if (!target) target = world.kingdoms.slice().sort((x, y) => (y.territoryCount || 0) - (x.territoryCount || 0))[0];
      if (!target) return { ok: false, reply: '✊ 혁명을 일으킬 왕국이 없어요.' };
      const r = revolution(world, target);
      return { ok: true, reply: `✊ ${target.name}에서 혁명 발생! ${r.government}(으)로 체제 전환, 새 지도자 '${r.newKing ? r.newKing.name : '없음'}' (인구 +${r.added})` };
    }
    case 'techup': {
      const targets = mentioned.length ? mentioned : world.kingdoms.slice();
      if (!targets.length) return { ok: false, reply: '🏛️ 시대를 올릴 왕국이 없어요.' };
      const names = [];
      for (const k of targets) { techUp(world, k, true); names.push(`${k.name}(${k.techLevel}Lv)`); }
      return { ok: true, reply: `🏛️ 기적의 시대 발전! ${names.join(', ')}` };
    }
    case 'population': {
      const targets = mentioned.length ? mentioned : world.kingdoms.slice();
      if (!targets.length) return { ok: false, reply: '👥 인구를 늘릴 왕국이 없어요.' };
      let added = 0;
      for (const k of targets) {
        let pop = 0;
        for (const c of world.creatures) if (c.kind === 'human' && c.kingdomId === k.id) pop++;
        const add = Math.min(30, Math.max(2, Math.floor(pop * 1)));
        const res = spawnHumans(world, k.capitalX + 0.5, k.capitalY + 0.5, add);
        added += add;
        void res;
      }
      return { ok: true, reply: `👥 인구가 폭발했다! 주민 ${added}명이 추가로 태어났다!` };
    }
    default: return { ok: false, reply: '' };
  }
}
