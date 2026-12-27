/*
 * 💬 신의 말씀 — 무료·무서버 내장 한국어 자연어 명령 해석기 (v2.0.0)
 *  - 도시·국가·인물 이름(별칭 포함) · 숫자/배율 · 조사/어미 변형을 폭넓게 해석
 *  - 대재난 · 날씨/시간대 · 창조/인구 · 삭제 · 인간/문명 개입 · 외교/전쟁 ·
 *    특수 인물(살인범·영웅·독재자…) · 인간 시점 생활 액션(일해/운동해/강도/총 쏴…) ·
 *    《신의 권능 100가지》 · 《인생 사건 240가지》 · 세계/시간/카메라/가이드
 *  - 복합 명령: "그리고 / 하고 / , / ;" 등으로 이어진 문장을 최대 4개까지 순서대로 실행
 *  - 해석 불가 문장은 가짜 성공 없이 정직하게 안내 + 예시 3개 제시
 */
import {
  WEATHER_TYPES, WEATHER_KEYS, SEASONS, GOVERNMENTS, GOVERNMENT_KEYS,
  SCIENCE_FIELDS, JOBS, PERSONALITY_TRAITS, TALENTS
} from '../config/constants.js';
import { secondsToParts, DAY } from './time.js';
import { findCity, findHuman, findCountry } from './humans.js';
import { capitalOf, nearestCity } from './civilization.js';
import { listSnapshots } from './worldState.js';
import { activeWars } from './diplomacy.js';
import * as Powers from './powers.js';
import { POWERS100, findPowers100, executePower100 } from '../data/powers100.js';
import { findLifeEvent, applyLifeEvent, LIFE_EVENT_MAP } from '../data/lifeEvents240.js';
import { performHumanAction, performGunShot, HUMAN_ACTION_MAP } from './humanActions.js';

/* ── 추천 예시 ─────────────────────────────────────────── */
export const EXAMPLES_GOD = [
  '서울에 운석을 떨어뜨려',
  '한국과 일본 전쟁',
  '세계대전',
  '전 세계 평화',
  '서울에 비 내려',
  '기온 -10도로',
  '시간 10배속',
  '살인범 등장',
  '영웅 등장',
  '서울에 사람 5명 만들어',
  '한국 인구 2배로',
  '과학 올려',
  '전 세계 축복',
  '오로라',
  '복권 당첨'
];
export const EXAMPLES_HUMAN = [
  '일해', '운동해', '밥 먹어', '공부해', '대화해', '강도질 해',
  '정치 연설해', '전도해', '연구해', '순찰해', '총 쏴', '점프',
  '1인칭', '3인칭', '신의 시점으로', '서울에 운석'
];
export const COMMAND_EXAMPLES = EXAMPLES_GOD.concat(EXAMPLES_HUMAN);

/* ── 별칭 ──────────────────────────────────────────────── */
const COUNTRY_ALIASES = {
  kor: ['대한민국', '한국', '남한', '코리아'],
  jpn: ['일본', '일본국', '닛폰'],
  chn: ['중국', '중화인민공화국', '중화'],
  sgp: ['싱가포르', '싱가폴'],
  gbr: ['영국', '잉글랜드', '브리튼', '대영제국'],
  fra: ['프랑스', '불란서'],
  deu: ['독일', '도이칠란트'],
  usa: ['미국', '미합중국', '아메리카'],
  bra: ['브라질'],
  egy: ['이집트'],
  aus: ['호주', '오스트레일리아'],
  ind: ['인도'],
  rus: ['러시아', '소련'],
  can: ['캐나다'],
  zaf: ['남아프리카공화국', '남아공'],
  mex: ['멕시코']
};
const CITY_ALIASES = {
  '서울': ['서울', '서울특별시'],
  '도쿄': ['도쿄', '동경'],
  '베이징': ['베이징', '북경'],
  '싱가포르': ['싱가포르', '싱가폴'],
  '런던': ['런던'],
  '파리': ['파리'],
  '베를린': ['베를린'],
  '뉴욕': ['뉴욕', '뉴요크'],
  '로스앤젤레스': ['로스앤젤레스', 'LA', '엘에이'],
  '상파울루': ['상파울루', '상파울로'],
  '카이로': ['카이로'],
  '시드니': ['시드니'],
  '뉴델리': ['뉴델리'],
  '모스크바': ['모스크바'],
  '토론토': ['토론토'],
  '케이프타운': ['케이프타운'],
  '멕시코시티': ['멕시코시티', '멕시코 시티']
};
const GLOBAL_WORDS = ['전 세계', '전세계', '온 세계', '온세상', '지구', '모든 나라', '모든나라', '모든 인간', '모든 사람', '전 인류', '인류', '모두', '전부', '세계'];

const WEATHER_WORDS = [
  { key: 'typhoon', re: /태풍|허리케인|사이클론/ },
  { key: 'storm', re: /폭풍|폭풍우|뇌우|바람\s*(?:이|을|이\s*몰아|불게|세게|몰아)/ },
  { key: 'drought', re: /가뭄|가물|마르게|사막화|물\s*말려/ },
  { key: 'snow', re: /폭설|함박눈|눈이\s*오|눈을\s*내|눈\s*내려|눈\s*내리|눈\s*와|(?:^|\s)눈(?:이|을|와|도| 오|\s|$)/ },
  { key: 'rain', re: /소나기|장마|폭우|장대비|비가\s*오|비를\s*내|비\s*내려|비\s*내리|비\s*와|비\s*뿌려|비\s*오게|(?:^|\s)비(?:를|가|와|도)?(?:\s|$)/ },
  { key: 'clear', re: /맑음|맑게|맑은|화창|개(?:이게|게|어)|햇살/ }
];

const DISASTER_WORDS = [
  { kind: 'meteor', re: /운석|메테오|소행성|별똥별|혜성|유성|초신성/ },
  { kind: 'earthquake', re: /지진|땅이?\s*흔들|대지진|땅이\s*갈라/ },
  { kind: 'volcano', re: /화산|용암|분화구|분화(?:해|가|하)/ },
  { kind: 'lightning', re: /번개|벼락|천둥|감전/ },
  { kind: 'flood', re: /홍수|쓰나미|해일|물난리|침수|대홍수/ },
  { kind: 'plague', re: /역병|전염병|페스트|감염병|바이러스|좀비병|전염|질병|흑사병|병\s*퍼뜨/ },
  { kind: 'nuclear', re: /핵폭발|핵\s*공격|원자폭탄|핵무기|핵(?!심)|폭탄|폭발|폭파/ }
];

const SPECIAL_WORDS = [
  { role: '살인범', re: /살인범|연쇄살인범|살인마|범죄자|악당|사이코패스/ },
  { role: '영웅', re: /영웅|용사|히어로|구원자/ },
  { role: '천재', re: /천재|지니어스|신동/ },
  { role: '과학자', re: /과학자|발명가|연구자/ },
  { role: '예언자', re: /예언자|선지자|메시아/ },
  { role: '성인', re: /(?:^|\s)성인(?:\s|$|이|을|이\s*등)|성자|현자/ },
  { role: '독재자', re: /독재자|폭군|참주/ },
  { role: '혁명가', re: /혁명가|반란자|저항군/ }
];

const HUMAN_ACTION_WORDS = [
  { id: 'family', re: /교배|결혼\s*해|결혼하(?:자|게|러)?|아이\s*(?:를\s*)?낳|아기\s*(?:를\s*)?만들|출산(?:\s*(?:해|하|해줘))?|쌍둥이(?:\s*(?:낳|출산|만들))?|아이를?\s*가져|임신/ },
  { id: 'politics', re: /정치\s*(?:해|활동|연설)|연설해|연설\s*해|정책\s*(?:펴|발표|해)|공약|집회|시위\s*(?:해|해줘)/ },
  { id: 'preach', re: /전도\s*(?:해|해줘|하)|기도\s*(?:해|해줘|하)|설교|포교|미사|예배\s*(?:봐|드려)/ },
  { id: 'research', re: /연구\s*(?:해|해줘|하)|발명\s*(?:해|해줘|하)|실험\s*(?:해|해줘|하)|탐구\s*(?:해|해줘|하)/ },
  { id: 'patrol', re: /순찰\s*(?:해|해줘|하)|훈련\s*(?:해|해줘|하)|경비|수사\s*(?:해|해줘)/ },
  { id: 'trade', re: /거래\s*(?:해|해줘|하)|투자\s*(?:해|해줘|하)|장사\s*(?:해|해줘|하)|매매|주식\s*(?:해|해줘)/ },
  { id: 'teach', re: /가르치|수업\s*(?:해|해줘)|강의\s*(?:해|해줘)/ },
  { id: 'heal', re: /진료\s*(?:해|해줘|하)|수술\s*(?:해|해줘|하)|환자\s*(?:를\s*)?(?:봐|치료)/ },
  { id: 'create', re: /창작\s*(?:해|해줘|하)|그림\s*(?:을\s*)?그려|노래\s*(?:를\s*)?(?:불러|만들)|작품\s*(?:을\s*)?(?:만들|써)/ },
  { id: 'farm', re: /농사\s*(?:를\s*)?(?:지어|지어줘|해|해줘)|밭\s*일|수확|낚시\s*(?:해|해줘)/ },
  { id: 'labor', re: /노동\s*(?:해|해줘|하)|일\s*손\s*해|공사\s*(?:해|해줘)/ },
  { id: 'explore', re: /탐험\s*(?:해|해줘|하)|모험\s*(?:을\s*)?떠나/ },
  { id: 'work', re: /일해|일\s*해|일하(?:고|러|러\s*가|세)|출근|알바|돈\s*(?:을\s*)?벌|노동해|노동하(?:고|러)?|^일$/ },
  { id: 'exercise', re: /운동\s*(?:해|해줘|하|해요)|운동하고|헬스|조깅|달리기|산책|스트레칭|^뛰어(?:가)?$|뛰고/ },
  { id: 'meal', re: /밥\s*(?:을\s*)?(?:먹|먹어|먹자|먹고)|식사\s*(?:해|하|해줘|하고)?|먹(?:어|고)|배고파|쉬(?:어|고)|휴식|잠\s*(?:을\s*)?(?:자|자자|자고)|커피\s*(?:한잔|마셔|마시고)|^밥$/ },
  { id: 'study', re: /공부\s*(?:해|해줘|하|하고)|책\s*(?:을\s*)?읽(?:어|고)|독서|학습\s*(?:해|해줘|하고)|배(?:워|우고)/ },
  { id: 'talk', re: /대화\s*(?:해|해줘|하)|말\s*(?:을\s*)?걸어|이야기\s*(?:해|해줘|나눠)|친해지|수다\s*(?:떨어|떨)|인사\s*(?:해|해줘)/ },
  { id: 'rob', re: /강도\s*(?:질\s*)?(?:해|해줘|하|를\s*)?|털어|훔쳐|빼앗|소매치기|강탈|약탈|강도질/ }
];

/* ── 기본 유틸 ─────────────────────────────────────────── */
export function normalizeCommand(text) {
  return String(text === undefined || text === null ? '' : text)
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const KOREAN_NUMS = { 한: 1, 두: 2, 세: 3, 네: 4, 다섯: 5, 여섯: 6, 일곱: 7, 여덟: 8, 아홉: 9, 열: 10, 스물: 20, 백: 100, 천: 1000 };

function parseNumToken(tok) {
  if (tok === undefined || tok === null) return null;
  if (/^-?\d+(?:\.\d+)?$/.test(tok)) return Number(tok);
  if (KOREAN_NUMS[tok] !== undefined) return KOREAN_NUMS[tok];
  return null;
}

function firstNumber(text) {
  const m = String(text).match(/-?\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
}

/* ── 대상(도시/국가/인물/전 세계) 추출 ───────────────────── */
export function findMentions(text, world) {
  const cands = [];
  const add = (kind, id, name, index, len) => {
    if (index < 0) return;
    cands.push({ kind, id, name, index, len });
  };
  for (const gw of GLOBAL_WORDS) {
    const i = text.indexOf(gw);
    if (i >= 0) add('global', 'global', gw, i, gw.length);
  }
  for (const [id, aliases] of Object.entries(COUNTRY_ALIASES)) {
    if (!findCountry(world, id)) continue;
    const c = findCountry(world, id);
    for (const a of aliases) {
      const i = text.indexOf(a);
      if (i >= 0) add('country', id, c.name, i, a.length);
    }
  }
  for (const c of world.countries || []) {
    const i = text.indexOf(c.name);
    if (i >= 0) add('country', c.id, c.name, i, c.name.length);
  }
  for (const c of world.cities || []) {
    const i = text.indexOf(c.name);
    if (i >= 0) add('city', c.id, c.name, i, c.name.length);
    for (const a of (CITY_ALIASES[c.name] || [])) {
      const j = text.indexOf(a);
      if (j >= 0) add('city', c.id, c.name, j, a.length);
    }
  }
  for (const h of world.humans || []) {
    if (!h.name || h.name.length < 2) continue;
    const i = text.indexOf(h.name);
    if (i >= 0) add('human', h.id, h.name, i, h.name.length);
  }
  /* 겹치는 구간 제거: 위치 오름차순, 같은 위치면 긴 것 우선 */
  cands.sort((a, b) => (a.index - b.index) || (b.len - a.len));
  const picked = [];
  const usedIds = new Set();
  let lastEnd = -1;
  for (const c of cands) {
    if (c.index < lastEnd) continue;
    const key = c.kind + ':' + c.id;
    if (usedIds.has(key)) continue;
    usedIds.add(key);
    picked.push(c);
    lastEnd = c.index + c.len;
  }
  return picked;
}

export function resolveTarget(mentions, world) {
  if (!mentions || !mentions.length) return null;
  const nonGlobal = mentions.filter((m) => m.kind !== 'global');
  const hasGlobal = mentions.some((m) => m.kind === 'global');
  if (!nonGlobal.length) return hasGlobal ? { kind: 'global', id: 'global', name: '전 세계', lat: null, lon: null, cityId: null, countryId: null } : null;
  const human = nonGlobal.find((m) => m.kind === 'human');
  const city = nonGlobal.find((m) => m.kind === 'city');
  const country = nonGlobal.find((m) => m.kind === 'country');
  if (human) {
    const h = findHuman(world, human.id);
    const c = h ? findCity(world, h.cityId) : null;
    return { kind: 'human', id: h.id, name: h.name, lat: c ? c.lat : null, lon: c ? c.lon : null, cityId: h.cityId || null, countryId: h.countryId || null, human: h };
  }
  if (city) {
    const c = findCity(world, city.id);
    if (c) return { kind: 'city', id: c.id, name: c.name, lat: c.lat, lon: c.lon, cityId: c.id, countryId: c.countryId || null, city: c };
  }
  if (country) {
    const k = findCountry(world, country.id);
    if (k) {
      const cap = capitalOf(world, k);
      return { kind: 'country', id: k.id, name: k.name, lat: k.center.lat, lon: k.center.lon, cityId: cap ? cap.id : null, countryId: k.id, country: k };
    }
  }
  return null;
}

function countryPair(mentions, world) {
  const ids = [];
  for (const m of mentions || []) {
    if (m.kind === 'country') { if (!ids.includes(m.id)) ids.push(m.id); }
    else if (m.kind === 'city') { const c = findCity(world, m.id); if (c && c.countryId && !ids.includes(c.countryId)) ids.push(c.countryId); }
  }
  if (ids.length < 2) return null;
  const a = findCountry(world, ids[0]); const b = findCountry(world, ids[1]);
  return a && b ? { a, b } : null;
}

function targetCitiesFor(world, target) {
  return Powers.targetCities(world, target);
}

/* ── 복합 명령 분리 ─────────────────────────────────────── */
const DIPLO_KEYWORDS_RE = /전쟁|동맹|무역|평화|휴전|싸우|침공|공격|교역|선전포고|내전|대전/;
const CONNECTOR_RE = /(?:하고|먹고|자고|뛰고|쉬고|배우고|일하고|만들고|없애고|시키고|지우고|죽이고|터뜨리고|떨어뜨리고|올리고|내리고|바꾸고|세우고|쏘고|모시고)\s+/;

export function splitCommands(raw) {
  const text = normalizeCommand(raw);
  if (!text) return [];
  const primary = text.split(/\s*(?:그리고|그다음에?|그러고|또는|;|,|\n)\s*/).map((s) => s.trim()).filter(Boolean);
  const parts = [];
  for (const seg of primary) {
    if (DIPLO_KEYWORDS_RE.test(seg)) { parts.push(seg); continue; }
    if (CONNECTOR_RE.test(seg)) {
      /* 연결 어미(~하고/~먹고/~만들고 …)는 앞 조각에 붙여 둔다: "서울에 사람 3명 만들고 도쿄에 비 내려" → ["서울에 사람 3명 만들고", "도쿄에 비 내려"] */
      const re = /(?:하고|먹고|자고|뛰고|쉬고|배우고|일하고|만들고|없애고|시키고|지우고|죽이고|터뜨리고|떨어뜨리고|올리고|내리고|바꾸고|세우고|쏘고|모시고)\s+/g;
      let start = 0; let mm;
      while ((mm = re.exec(seg)) !== null) {
        const end = mm.index + mm[0].replace(/\s+$/, '').length;
        const piece = seg.slice(start, end).trim();
        if (piece) parts.push(piece);
        start = re.lastIndex;
      }
      const tail = seg.slice(start).trim();
      if (tail) parts.push(tail);
      continue;
    }
    /* '랑/와/과' 연결 (외교 문장이 아닐 때만, 양쪽이 어느 정도 길이일 때) */
    const m = seg.match(/^(.{3,})\s+(?:랑|와|과)\s+(.{3,})$/);
    if (m) { parts.push(m[1].trim()); parts.push(m[2].trim()); continue; }
    parts.push(seg);
  }
  return parts;
}

/* ── 단일 명령 파싱 ─────────────────────────────────────── */
function matchSingle(text, world, opts = {}) {
  const mentions = findMentions(text, world);
  const target = resolveTarget(mentions, world);
  const hasGlobal = mentions.some((m) => m.kind === 'global') || target && target.kind === 'global';
  const pair = countryPair(mentions, world);
  const viewMode = opts.viewMode || 'god';

  /* 0. 가이드 / 도움말 */
  if (/가이드|도움말|뭐\s*할\s*수|무엇을\s*할|사용법|튜토리얼|플레이\s*법|어떻게\s*(?:해|하는|함)/.test(text)) {
    return { ok: true, intent: 'open_guide', target, mentions, summary: '플레이 가이드 열기' };
  }

  /* 1. 세계 초기화 */
  if (/세계\s*(?:초기화|리셋)|새\s*세계|처음부터\s*다시|^초기화$|^리셋$|리셋\s*해/.test(text)) {
    return { ok: true, intent: 'reset_world', target, mentions, summary: '세계 초기화 (확인 필요)' };
  }

  /* 2. 되돌리기 / 스냅샷 */
  if (/되돌|타임\s*리프|롤백|시간\s*역행|과거(?:로|\s*시점)|되감/.test(text)) {
    return { ok: true, intent: 'rewind', target, mentions, summary: '최근 스냅샷으로 되돌리기' };
  }
  if (/스냅샷|세이브|저장해|현재\s*상태\s*저장|저장\s*해/.test(text)) {
    const q = text.match(/["'“”‘’「」]([^"'“”‘’「」]{1,30})["'“”‘’「」]/);
    return { ok: true, intent: 'snapshot', target, mentions, label: q ? q[1] : null, summary: '스냅샷 저장' };
  }

  /* 3. 시점 / 인간 시점 */
  if (/1\s*인칭|일인칭|주인공\s*시점|^1인칭/.test(text)) return { ok: true, intent: 'set_view', mode: 'first', target, mentions, summary: '1인칭 전환' };
  if (/3\s*인칭|삼인칭/.test(text)) return { ok: true, intent: 'set_view', mode: 'third', target, mentions, summary: '3인칭 전환' };
  if (/인간\s*시점|인간시점|빙의|인간으로\s*들어|인간의\s*삶|인생\s*극장/.test(text)) {
    return { ok: true, intent: 'enter_human_view', target, mentions, summary: '인간 시점 진입' };
  }
  if (viewMode === 'human' && /신의\s*시점|신의시점|(?:^|\s)나가(?:가|줘|$|\s)|나와|빠져나|복귀|돌아가/.test(text)) {
    return { ok: true, intent: 'exit_human_view', target, mentions, summary: '신의 시점으로 복귀' };
  }
  if (/시점\s*복귀|지구\s*전체|전체\s*보기|원래\s*시점|카메라\s*리셋|줌아웃/.test(text)) {
    return { ok: true, intent: 'view_reset', target, mentions, summary: '지구 전체 시점 복귀' };
  }

  /* 4. 시간 / 배속 */
  if (/시간\s*(?:정지|멈춰|멈춰라|멈춰줘|스톱)|일시\s*정지|^정지$|^멈춰(?:줘|라)?$/.test(text)) {
    return { ok: true, intent: 'set_speed', pause: true, target, mentions, summary: '시간 정지' };
  }
  if (/시간\s*(?:재생|재개|다시|돌려|흘려|시작)|^재생$|^계속$|^재개$/.test(text)) {
    return { ok: true, intent: 'set_speed', resume: true, target, mentions, summary: '시간 재생' };
  }
  {
    let m = text.match(/(\d+(?:\.\d+)?)\s*배\s*속/);
    if (!m) m = text.match(/(한|두|세|네|다섯|열)\s*배\s*속/);
    if (!m && /시간/.test(text)) m = text.match(/(\d+(?:\.\d+)?)\s*배/);
    if (!m) m = text.match(/(\d+(?:\.\d+)?)\s*배로\s*(?:돌려|빨리|재생|진행|돌아)/);
    if (!m) m = text.match(/^(\d+(?:\.\d+)?)\s*배(?:로)?$/);
    if (m) {
      const v = parseNumToken(m[1]);
      if (v && v > 0) return { ok: true, intent: 'set_speed', speed: v, target, mentions, summary: `시간 ${v}배속` };
    }
    if (/더\s*빨리|빨리\s*돌려|빠르게/.test(text)) return { ok: true, intent: 'set_speed', speed: 100, target, mentions, summary: '시간 100배속' };
    if (/느리게|천천히/.test(text)) return { ok: true, intent: 'set_speed', speed: 1, target, mentions, summary: '시간 1배속' };
  }

  /* 5. 중력 */
  if (/중력|무중력/.test(text)) {
    let value = firstNumber(text);
    if (value === 0) value = 0.5;
    if (value === null || value <= 0) {
      if (/달/.test(text)) value = 1.62;
      else if (/화성/.test(text)) value = 3.71;
      else if (/목성/.test(text)) value = 24.79;
      else if (/무중력|제로/.test(text)) value = 0.5;
      else if (/지구/.test(text)) value = 9.81;
      else value = 3.71;
    }
    return { ok: true, intent: 'gravity', value, target, mentions, summary: `중력 ${value}` };
  }

  /* 6. 기온 */
  if (/기온|온도|더워|덥게|뜨겁게|추워|춥게|얼려|차갑게|-?\d+(?:\.\d+)?\s*(?:도|℃|°C)/.test(text)) {
    const tMatch = text.match(/(-?\d+(?:\.\d+)?)\s*(?:도|℃|°C)/);
    const n = tMatch ? Number(tMatch[1]) : null;
    if (/초기화|정상|원래대로/.test(text)) return { ok: true, intent: 'temperature', mode: 'reset', value: 0, target, mentions, summary: '기온 보정 초기화' };
    if (/올려|높여|뜨겁|더워|따뜻|데워/.test(text)) return { ok: true, intent: 'temperature', mode: 'delta', value: n !== null ? Math.abs(n) : 10, target, mentions, summary: '기온 상승' };
    if (/내려|낮춰|추워|춥게|얼려|차갑/.test(text)) return { ok: true, intent: 'temperature', mode: 'delta', value: n !== null ? -Math.abs(n) : -10, target, mentions, summary: '기온 하강' };
    if (n !== null) return { ok: true, intent: 'temperature', mode: 'set', value: n, target, mentions, summary: `기온 ${n}도` };
  }

  /* 7. 대재난 */
  for (const d of DISASTER_WORDS) {
    if (d.re.test(text)) {
      let count = 1;
      const cm = text.match(/(\d+)\s*(?:개|발)의?\s*(?:운석|별똥별|메테오)|(?:운석|별똥별|메테오)\s*(\d+)\s*(?:개|발)/);
      if (cm) count = Number(cm[1] || cm[2]) || 1;
      const endOfWorld = /지구\s*멸망|대재앙|아마겟돈|종말/.test(text);
      return { ok: true, intent: 'disaster', kind: endOfWorld ? 'meteor' : d.kind, count: endOfWorld ? 5 : count, global: !!hasGlobal || endOfWorld, target, mentions, summary: `${d.kind} 대재난` };
    }
  }

  /* 8. 시간대 · 날씨 · 계절 */
  if (/낮(?:으로|이\s*되|을\s*만들|으로\s*만들|으로\s*해)|아침으로|해\s*뜨게|해\s*떠|한낮/.test(text)) {
    return { ok: true, intent: 'daynight', mode: 'day', target, mentions, summary: '낮으로 전환' };
  }
  if (/밤(?:으로|이\s*되|을\s*만들|으로\s*만들|으로\s*해)|어둡게|노을|저녁으로|자정|한밤/.test(text)) {
    return { ok: true, intent: 'daynight', mode: 'night', target, mentions, summary: '밤으로 전환' };
  }
  for (const wd of WEATHER_WORDS) {
    if (wd.key === 'snow' && /신의\s*눈|신의눈|거대한\s*눈|파란\s*눈/.test(text)) continue;
    if (wd.re.test(text)) {
      return { ok: true, intent: 'weather', weatherKey: wd.key, target: target || { kind: 'global', id: 'global', name: '전 세계' }, mentions, summary: `날씨 ${wd.key}` };
    }
  }
  if (/계절/.test(text) || /^(?:봄|여름|가을|겨울)(?:으로|로|이|가)?(?:\s*(?:만들|바꿔|해|해줘|전환))?$/.test(text) || /(?:봄|여름|가을|겨울)(?:으로|로)\s*(?:만들|바꿔|해|해줘|전환)/.test(text)) {
    const key = /봄/.test(text) ? 'spring' : /여름/.test(text) ? 'summer' : /가을/.test(text) ? 'autumn' : 'winter';
    return { ok: true, intent: 'season', season: key, target, mentions, summary: `계절 ${key}` };
  }

  /* 9. 외교 · 전쟁 */
  if (/세계\s*대전|세계대전|전\s*세계\s*전쟁|지구\s*전쟁|모든\s*나라\s*(?:가\s*)?전쟁/.test(text)) {
    return { ok: true, intent: 'world_war', target, mentions, summary: '세계대전 발발' };
  }
  if (/내전|시민\s*전쟁/.test(text)) {
    return { ok: true, intent: 'civil_war', target, mentions, summary: '내전 발발' };
  }
  if (/평화|휴전|전쟁\s*(?:끝|종결|중지|그만|멈춰)|싸움\s*그만/.test(text)) {
    if (pair) return { ok: true, intent: 'peace_pair', a: pair.a.id, b: pair.b.id, target, mentions, summary: `${pair.a.name}·${pair.b.name} 평화` };
    return { ok: true, intent: 'world_peace', alliance: /동맹/.test(text), target, mentions, summary: /동맹/.test(text) ? '세계 동맹' : '전 세계 평화' };
  }
  if (/동맹|친구\s*나라|친하게|우호/.test(text)) {
    if (pair) return { ok: true, intent: 'alliance', a: pair.a.id, b: pair.b.id, target, mentions, summary: `${pair.a.name}·${pair.b.name} 동맹` };
    return { ok: true, intent: 'world_peace', alliance: true, target, mentions, summary: '세계 동맹' };
  }
  if (/(?:무역|교역|통상)/.test(text) && /(?:협정|협약|맺|열어|확대|체결|해)/.test(text)) {
    if (pair) return { ok: true, intent: 'trade', a: pair.a.id, b: pair.b.id, target, mentions, summary: `${pair.a.name}·${pair.b.name} 무역 협정` };
    return { ok: true, intent: 'trade', a: null, b: null, target, mentions, summary: '무역 협정' };
  }
  if (/전쟁|선전포고|침공|공격|쳐부숴|싸우게|싸워|전면전|공습/.test(text)) {
    if (pair) return { ok: true, intent: 'war', a: pair.a.id, b: pair.b.id, target, mentions, summary: `${pair.a.name}·${pair.b.name} 전쟁` };
    if (hasGlobal) return { ok: true, intent: 'world_war', target, mentions, summary: '세계대전' };
    return { ok: true, intent: 'war_outbreak', target, mentions, summary: '전쟁 발발' };
  }

  /* 10. 삭제 / 멸망 */
  if (/삭제|없애|지우|제거|멸망|소멸|죽(?:여|이)|부숴|박살|뒤엎|날려|태워|잡아/.test(text)) {
    const terrainType = /산맥|(?:^|\s)산(?:을|이|맥|\s)/.test(text) ? 'mountain' : /강(?:을|이|\s)/.test(text) ? 'river' : /섬/.test(text) ? 'island' : /바다|호수/.test(text) ? 'sea' : /숲|나무|식물|꽃/.test(text) ? 'plant' : /동물/.test(text) ? 'animal' : null;
    if (terrainType) return { ok: true, intent: 'delete_terrain', featureType: terrainType, target, mentions, summary: '지형/생물 삭제' };
    for (const sw of SPECIAL_WORDS) {
      if (sw.re.test(text)) return { ok: true, intent: 'delete_special', role: sw.role, target, mentions, summary: `${sw.role} 제거` };
    }
    if (hasGlobal && (!target || target.kind === 'global')) {
      return { ok: true, intent: 'delete', blocked: true, target, mentions, summary: '전 세계 삭제 불가' };
    }
    if (target && target.kind === 'human') return { ok: true, intent: 'delete', target, mentions, summary: '인간 삭제' };
    if (target && target.kind === 'country' && /나라|국가/.test(text)) return { ok: true, intent: 'delete', target, mentions, summary: '국가 삭제' };
    if (target && target.kind === 'city') return { ok: true, intent: 'delete', target, mentions, summary: '도시 삭제' };
    if (target && target.kind === 'country') return { ok: true, intent: 'delete', target, mentions, summary: '국가 삭제' };
    return { ok: true, intent: 'delete', target: null, mentions, summary: '삭제 대상 없음' };
  }

  /* 11. 특수 인물 스폰 (살인범·영웅·천재·독재자…) */
  for (const sw of SPECIAL_WORDS) {
    if (sw.re.test(text)) {
      if (/이동|카메라|비춰|보여줘|확대|가까이/.test(text) && !/등장|출현|만들|소환|나와|태어/.test(text)) continue;
      return { ok: true, intent: 'spawn_special', role: sw.role, target, mentions, summary: `${sw.role} 등장` };
    }
  }

  /* 12. 인구 배율 */
  if (/인구/.test(text)) {
    let factor = null;
    const fm = text.match(/(\d+(?:\.\d+)?)\s*배/);
    if (fm) factor = Number(fm[1]);
    else {
      const km = text.match(/(한|두|세|네|다섯|열)\s*배/);
      if (km) factor = KOREAN_NUMS[km[1]];
    }
    if (factor === null) {
      if (/반으로|절반/.test(text)) factor = 0.5;
      else if (/줄여|줄어|감소/.test(text)) factor = 0.7;
      else if (/늘려|늘어|증가|불려/.test(text)) factor = 1.5;
    }
    if (factor !== null) return { ok: true, intent: 'scale_population', factor, target: target || { kind: 'global', id: 'global', name: '전 세계' }, mentions, summary: `인구 ${factor}배` };
  }

  /* 13. 창조: 인간 / 국가 / 도시 / 지형 */
  if (/(인간|사람|주민|인류|시민)/.test(text) && /(만들|창조|생성|생겨|태어나|늘려|증식|추가|불려|보내|소환)/.test(text)) {
    let count = 1;
    const cm = text.match(/(\d+)\s*(?:명|사람|인간|명의)/) || text.match(/(한|두|세|네|다섯|열)\s*명/);
    if (cm) count = parseNumToken(cm[1]) || 1;
    return { ok: true, intent: 'create_humans', count, target, mentions, summary: `인간 ${count}명 창조` };
  }
  if (/(나라|국가)/.test(text) && /(만들|창조|세워|세우|생겨|건국|독립)/.test(text)) {
    const nm = text.match(/["'“”‘’「」]?([가-힣A-Za-z0-9 ]{2,12})["'“”‘’「」]?(?:이라는|라는|이란)\s*(?:나라|국가)/);
    return { ok: true, intent: 'create_country', target, mentions, name: nm ? nm[1].trim() : null, summary: '국가 창조' };
  }
  if (/도시/.test(text) && /(만들|창조|세워|세우|생겨|건설)/.test(text)) {
    const nm = text.match(/["'“”‘’「」]?([가-힣A-Za-z0-9 ]{2,12})["'“”‘’「」]?(?:이라는|라는|이란)\s*도시/);
    return { ok: true, intent: 'create_city', target, mentions, name: nm ? nm[1].trim() : null, summary: '도시 창조' };
  }
  if (/(만들|창조|생겨나|솟아|솟게|심어|놓아|풀어|불러|키워|태어나게|불어넣)/.test(text)) {
    let featureType = null;
    if (/산맥|(?:^|\s)산(?:을|이|맥|\s*하나)/.test(text)) featureType = 'mountain';
    else if (/강(?:을|이|\s*(?:만들|하나|흐르|내려|생겨))/.test(text)) featureType = 'river';
    else if (/섬/.test(text)) featureType = 'island';
    else if (/바다|호수/.test(text)) featureType = 'sea';
    else if (/숲|나무|식물|꽃|정원/.test(text)) featureType = 'plant';
    else if (/동물|사자|호랑이|코끼리|늑대|고양이|강아지|(?:^|\s)개(?:를|가|\s)|말(?:을|이|\s)|(?:^|\s)새(?:를|가|\s)/.test(text)) featureType = 'animal';
    if (featureType) {
      const sp = text.match(/(사자|호랑이|코끼리|늑대|고양이|강아지|말|새|개)/);
      return { ok: true, intent: 'create_terrain', featureType, species: sp ? sp[1] : null, target, mentions, summary: `${featureType} 창조` };
    }
  }

  /* 14. 인간 시점 생활 액션 · 총기 · 점프 */
  if (/총\s*(?:을\s*)?(?:줘|들어|장착|뽑아)|무기\s*줘/.test(text)) return { ok: true, intent: 'gun_equip', target, mentions, summary: '총기 들기' };
  if (/총\s*(?:을\s*)?(?:쏴|발사|쏘)|발사|쏴\s*봐|빵야/.test(text)) return { ok: true, intent: 'gun_fire', target, mentions, summary: '총기 발사' };
  if (/점프|뛰어올라|도약|폴짝/.test(text)) return { ok: true, intent: 'jump', target, mentions, summary: '점프' };
  if (/들어가|문\s*열어|상호작용|노크/.test(text) && viewMode === 'human') return { ok: true, intent: 'interact', target, mentions, summary: '상호작용/건물 들어가기' };
  if (viewMode === 'human' || opts.allowHumanActions) {
    for (const ha of HUMAN_ACTION_WORDS) {
      if (ha.re.test(text)) {
        /* '연구' 등은 과학 올려와 구분: 과학/기술/시대 키워드가 함께 있으면 과학 발전으로 */
        if (ha.id === 'research' && /과학|기술|시대/.test(text)) continue;
        if (ha.id === 'heal' && (target || /치료해\s*줘|낫게/.test(text))) continue;
        if (ha.id === 'talk' && /대화\s*해/.test(text) === false && /인간\s*시점/.test(text)) continue;
        return { ok: true, intent: 'human_action', actionId: ha.id, target, mentions, summary: `인간 행동: ${ha.id}` };
      }
    }
  }

  /* 14-b. 교배·결혼·출산 (인간 시점 + 신의 시점 공통) */
  if (/교배|결혼\s*해|결혼하(?:자|게|러)|아이\s*(?:를\s*)?낳|아기\s*(?:를\s*)?만들|출산(?:\s*(?:해|하|해줘))?|쌍둥이(?:\s*(?:낳|출산|만들))?|임신/.test(text)) {
    if (viewMode === 'human' || opts.allowHumanActions || (target && target.kind === 'human') || opts.selectedHumanId) {
      return { ok: true, intent: 'human_action', actionId: 'family', target, mentions, summary: '가족: 결혼·출산' };
    }
  }
  /* 14-c. ⚔→🤝 원수에서 화해 시나리오 */
  if (/원수\s*(?:에서|였다가|시나리오|관계\s*만들|로\s*만들)|화해\s*시나리오|원수\s*만들/.test(text)) {
    return { ok: true, intent: 'reconcile_scenario', target, mentions, summary: '원수 시나리오 세팅' };
  }

  /* 14-d. 🤝 화해 (원수 → 친구/연인) */
  if (/화해|용서|사과\s*해|화목|친구로\s*만들|사이좋게/.test(text)) {
    return { ok: true, intent: 'reconcile', target, mentions, summary: '화해' };
  }

  /* 15. 인간/문명 개입 */
  if (/부활|되살려|살려내|살려줘|다시\s*살/.test(text)) {
    /* 이미 멸망한 나라(별칭)를 부활시키려는 경우 → 멸망 국가 부활 권능 */
    for (const [id, aliases] of Object.entries(COUNTRY_ALIASES)) {
      if (findCountry(world, id)) continue;
      if (aliases.some((a) => text.includes(a))) return { ok: true, intent: 'power100', n: 37, target: null, mentions, arg: null, summary: '멸망 국가 부활' };
    }
    return { ok: true, intent: 'revive', target, mentions, summary: '부활' };
  }
  if (/기억/.test(text) && /심어|넣어|불어넣|지워|없애|잊게|바꿔|수정|믿게/.test(text)) {
    const q = text.match(/["'“”‘’「」]([^"'“”‘’「」]{1,60})["'“”‘’「」]/);
    const after = text.match(/기억(?:을|이)?\s*(?:심어|넣어|불어넣어)?\s*[:：]?\s*(.{2,60})$/);
    const erase = /지워|없애|잊게/.test(text);
    return { ok: true, intent: 'memory', erase, text: q ? q[1] : (erase ? '' : (after ? after[1].trim() : '')), target, mentions, summary: erase ? '기억 삭제' : '기억 심기' };
  }
  if (/나이|살로|어리게|늙게/.test(text) && !/인간\s*시점/.test(text)) {
    const n = firstNumber(text);
    if (n !== null || /어리게|늙게/.test(text)) {
      const age = n !== null ? n : (/어리게/.test(text) ? 15 : 70);
      return { ok: true, intent: 'set_age', age, target, mentions, summary: `나이 ${age}세` };
    }
  }
  if (/직업/.test(text) && /로|으로|바꿔|변경|시켜/.test(text)) {
    const job = [].concat(JOBS, ['학생', '은퇴자', '범죄자', '과학자']).find((j) => text.includes(j));
    if (job) return { ok: true, intent: 'set_job', job, target, mentions, summary: `직업 ${job}` };
  }
  if (/성격/.test(text)) {
    const trait = PERSONALITY_TRAITS.find((t) => text.includes(t)) || '친화성';
    const n = firstNumber(text);
    return { ok: true, intent: 'set_personality', trait, value: n !== null ? Math.max(0, Math.min(100, n)) : 90, target, mentions, summary: `성격 ${trait}` };
  }
  if (/축복|복을|행운|잘\s*되게|행복하게|건강하게|건강해|성공하게|은총|낫게|치료해\s*줘/.test(text)) {
    return { ok: true, intent: 'bless', target, mentions, summary: '축복' };
  }
  if (/부자로|부유하게|돈\s*줘|재산\s*(?:을\s*)?(?:줘|늘려|많이)|횡재/.test(text)) {
    if (target && target.kind === 'human') return { ok: true, intent: 'bless', target, mentions, summary: '축복 (부자로)' };
    return { ok: true, intent: 'prosper', target: target || { kind: 'global', id: 'global', name: '전 세계' }, mentions, summary: '황금빛 번영' };
  }
  if (/저주|불행하게|가난하게|병들게|아프게|망하게/.test(text)) return { ok: true, intent: 'curse', target, mentions, summary: '저주' };
  if (/종교/.test(text) && /(만들|창시|세워|새로)/.test(text)) return { ok: true, intent: 'power100', n: 51, target, mentions, arg: null, summary: '새 종교 창시' };
  if (/신앙|믿음|교세|개종|전도|신성|종교\s*(?:를\s*)?(?:올려|높여|퍼뜨|키워|부흥)/.test(text) && /올려|높여|퍼뜨|키워|강하게|늘려|개종|믿게|부흥|확산/.test(text)) {
    const n = firstNumber(text);
    return { ok: true, intent: 'faith_boost', delta: n !== null ? n : 10, target: target || { kind: 'global', id: 'global', name: '전 세계' }, mentions, summary: '신앙 고양' };
  }
  if (/(과학|기술|시대|문명)/.test(text) && /올려|올리|높여|높이|발전|앞당|진보|성장|우주\s*시대|수천\s*년/.test(text)) {
    let amount = 5;
    if (/우주\s*시대|수천\s*년|앞당/.test(text)) amount = 20;
    if (/전\s*분야|모든\s*분야|전체/.test(text)) amount = 10;
    const field = SCIENCE_FIELDS.find((f) => text.includes(f.label));
    return { ok: true, intent: 'science_boost', amount, fieldId: field ? field.id : null, target, mentions, summary: '과학 발전' };
  }
  if (/혁명|쿠데타|정권\s*교체|봉기|반란/.test(text)) return { ok: true, intent: 'revolution', target, mentions, summary: '혁명' };

  /* 16. 카메라 이동 */
  if (target && target.kind !== 'global' && /(?:로|으로)\s*(?:이동|가줘|가|카메라|비춰|보여|확대|가까이)|이동해|비춰줘|확대해|가까이\s*가|보여줘/.test(text)) {
    return { ok: true, intent: 'camera', target, mentions, summary: `${target.name}(으)로 이동` };
  }

  /* 짧은 별칭 권능 */
  if (/별자리/.test(text)) return { ok: true, intent: 'power100', n: 92, target, mentions, arg: null, summary: '새 별자리' };
  if (/^(?:정원|꽃밭|에덴|낙원)(?:으로|로)?(?:\s*(?:만들|해|해줘|전환))?$/.test(text) || /(?:지구|세계|전\s*세계).*(?:정원|꽃밭)/.test(text)) {
    return { ok: true, intent: 'power100', n: 89, target, mentions, arg: null, summary: '지구 전체 정원화' };
  }

  /* 달 색 변경: "달 빨강" 처럼 색만 말한 경우 */
  if (/달/.test(text) && /(빨강|빨간|파랑|파란|초록|보라|노랑|금색|분홍|핑크|하늘색|색을|색깔)/.test(text)) {
    return { ok: true, intent: 'power100', n: 85, target, mentions, arg: extractPowerArg(text, 85), summary: '달 색 변경' };
  }

  /* 17. 《신의 권능 100가지》 키워드 */
  const p100 = findPowers100(text);
  if (p100.length && p100[0].score >= 3) {
    const p = p100[0].power;
    return { ok: true, intent: 'power100', n: p.n, target, mentions, arg: extractPowerArg(text, p.n), summary: `권능: ${p.name}` };
  }

  /* 18. 《인생 사건 240가지》 키워드 */
  const le = findLifeEvent(text);
  if (le && le.score >= 2) {
    return { ok: true, intent: 'life_event', eventId: le.event.id, target, mentions, summary: `인생 사건: ${le.event.name}` };
  }

  return null;
}

function extractPowerArg(text, n) {
  const quoted = text.match(/["'“”‘’「」]([^"'“”‘’「」]{1,40})["'“”‘’「」]/);
  if (n === 84 || n === 68) {
    if (quoted) return quoted[1];
    const m = text.match(/(?:문구|글씨|예언(?:은)?)\s*(?:으로|를|이|:|-)?\s*(.+)$/);
    return m ? m[1].trim() : null;
  }
  if (n === 85) {
    const map = [[/빨강|레드/, '#ff5a5a'], [/파랑|블루/, '#4f8cff'], [/초록|그린/, '#4fd17a'], [/보라|퍼플/, '#b07dff'], [/노랑|금색|골드/, '#ffd76a'], [/분홍|핑크/, '#ff8fc7'], [/하늘/, '#7fd1ff']];
    for (const [re, c] of map) if (re.test(text)) return c;
    return null;
  }
  if ([19, 29, 30, 49, 66].includes(n)) return firstNumber(text);
  if (n === 48) {
    const m = text.match(/직업\s*(?:은|을|이|으로|로)?\s*([가-힣a-zA-Z ]{2,14})/);
    return m ? m[1].trim() : null;
  }
  if (n === 18) return quoted ? quoted[1] : null;
  return quoted ? quoted[1] : null;
}

/* ── 예시 제안 (해석 실패 시 3개) ────────────────────────── */
export function suggestExamples(text, opts = {}) {
  const pool = opts.viewMode === 'human' ? EXAMPLES_HUMAN : EXAMPLES_GOD;
  const q = String(text || '');
  const scored = pool.map((ex) => {
    let score = 0;
    for (let i = 0; i < q.length - 1; i++) if (ex.includes(q.slice(i, i + 2))) score++;
    return { ex, score };
  });
  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, 3).map((s) => s.ex);
}

/* ── 파싱 진입점 ───────────────────────────────────────── */
export function parseCommand(rawText, world, opts = {}) {
  const raw = normalizeCommand(rawText);
  if (!raw) {
    return { ok: false, intent: 'unknown', raw, text: '', suggestions: suggestExamples('', opts), summary: '빈 입력' };
  }
  const parts = splitCommands(raw);
  if (parts.length > 1) {
    const limit = parts.slice(0, 4);
    const parsedParts = limit.map((p) => {
      const m = matchSingle(p, world, opts);
      if (m) return { ...m, ok: true, raw: p, text: p };
      return { ok: false, intent: 'unknown', raw: p, text: p, suggestions: suggestExamples(p, opts), summary: '해석 불가' };
    });
    return {
      ok: true, intent: 'compound', raw, text: raw, parts: parsedParts,
      truncated: parts.length > 4,
      summary: parsedParts.map((p) => p.summary || p.raw).join(' → ')
    };
  }
  const m = matchSingle(raw, world, opts);
  if (m) return { ...m, ok: true, raw, text: raw };
  return { ok: false, intent: 'unknown', raw, text: raw, suggestions: suggestExamples(raw, opts), summary: '해석 불가' };
}

/* ── 실행 ──────────────────────────────────────────────── */
function pickHumanForAction(world, target, opts) {
  if (opts.viewMode === 'human' && opts.humanId) {
    const h = findHuman(world, opts.humanId);
    if (h) return h;
  }
  if (target && target.kind === 'human') {
    const h = findHuman(world, target.id);
    if (h) return h;
  }
  if (opts.selectedHumanId) {
    const h = findHuman(world, opts.selectedHumanId);
    if (h) return h;
  }
  return null;
}

function runParsed(world, parsed, opts = {}) {
  if (!parsed || !parsed.ok) {
    const sug = (parsed && parsed.suggestions) || suggestExamples('', opts);
    return {
      ok: false, parsed,
      message: `아직 이해 못 한 말이에요: "${parsed ? parsed.raw : ''}". 이렇게 말해 보세요: ${sug.map((s) => `'${s}'`).join(' / ')}`,
      suggestions: sug
    };
  }
  const target = parsed.target || null;
  const t = parsed.target;
  let res = null;
  switch (parsed.intent) {
    case 'open_guide':
      res = { ok: true, message: '📖 플레이 가이드를 열어 드릴게요!', openGuide: true };
      break;
    case 'reset_world':
      res = { ok: true, needsConfirm: 'reset_world', message: '♻ 세계 초기화 — 확인 창에서 승인하면 새 세계가 창조됩니다.' };
      break;
    case 'snapshot': {
      const r = Powers.powerSnapshot(world, parsed.label || '신의 말씀');
      res = { ok: r.ok, message: r.ok ? `💾 ${r.message}` : r.message };
      break;
    }
    case 'rewind': {
      const snaps = listSnapshots(world);
      if (!snaps.length) { res = { ok: false, message: '되돌릴 스냅샷이 없어요. 먼저 "스냅샷 저장"이라고 말해 주세요.' }; break; }
      const last = snaps[snaps.length - 1];
      const r = Powers.powerRestoreSnapshot(world, last.id);
      res = { ok: r.ok, message: r.ok ? `⏪ ${r.message}` : (r.error || r.message), restored: r.ok };
      break;
    }
    case 'enter_human_view': {
      let h = t && t.kind === 'human' ? findHuman(world, t.id) : null;
      if (!h && opts.selectedHumanId) h = findHuman(world, opts.selectedHumanId);
      if (!h) h = (world.humans || []).find((x) => x.alive && x.cityId) || null;
      if (!h) { res = { ok: false, message: '인간 시점으로 들어갈 인물이 없습니다.' }; break; }
      if (!h.alive) { res = { ok: false, message: `${h.name}은(는) 사망한 인물입니다. '${h.name} 부활'이라고 말해 보세요.`, suggestions: [`${h.name} 부활`, '인간 시점', '서울에 사람 만들어'] }; break; }
      res = { ok: true, message: `🚶 ${h.name}의 시점으로 들어갑니다…`, enterHumanView: h.id };
      break;
    }
    case 'exit_human_view':
      res = opts.viewMode === 'human'
        ? { ok: true, message: '✝ 신의 시점으로 복귀합니다.', exitHumanView: true }
        : { ok: true, message: '이미 신의 시점입니다.' };
      break;
    case 'set_view':
      res = opts.viewMode === 'human'
        ? { ok: true, message: `🎥 시점을 ${parsed.mode === 'first' ? '1인칭' : '3인칭'}으로 바꿉니다.`, setViewMode: parsed.mode }
        : { ok: false, message: '시점 전환은 인간 시점에서만 할 수 있어요. "인간 시점"이라고 말해 보세요.' };
      break;
    case 'view_reset':
      res = { ok: true, message: '🎯 지구 전체 시점으로 복귀합니다.', resetView: true };
      break;
    case 'set_speed': {
      const c = world.clock;
      if (parsed.pause) { c.paused = true; res = { ok: true, message: '⏸ 시간을 멈췄습니다.', speed: 0 }; }
      else if (parsed.resume) { c.paused = false; if (!c.speed) c.speed = 1; res = { ok: true, message: `▶ 시간을 재생합니다 (${c.speed}x).`, speed: c.speed }; }
      else { c.speed = parsed.speed; c.paused = false; res = { ok: true, message: `⏩ 시간 흐름이 ${parsed.speed}배속이 되었습니다.`, speed: parsed.speed }; }
      break;
    }
    case 'gravity': {
      const r = Powers.powerSetGravity(world, parsed.value);
      const label = parsed.value === 1.62 ? '달' : parsed.value === 3.71 ? '화성' : parsed.value === 24.79 ? '목성' : parsed.value === 9.81 ? '지구' : null;
      res = { ok: r.ok, message: `${r.ok ? '🌍' : ''} 중력 ${r.value} m/s²${label ? ` (${label} 중력)` : ''} — ${r.message}` };
      break;
    }
    case 'temperature': {
      const cur = world.earth.temperatureOffset || 0;
      const v = parsed.mode === 'delta' ? Math.round((cur + parsed.value) * 10) / 10 : parsed.mode === 'reset' ? 0 : parsed.value;
      const r = Powers.powerSetTemperature(world, v);
      res = { ok: r.ok, message: `🌡 기온 보정이 ${r.value >= 0 ? '+' : ''}${r.value}℃가 되었습니다.${r.unchanged ? ' (이미 같은 값)' : ''}` };
      break;
    }
    case 'disaster': {
      let tg = target && target.kind !== 'global' ? target : null;
      let global = !!parsed.global;
      if (!tg && !global) {
        const cid = opts.selectedCityId || opts.defaultCityId;
        const c = cid ? findCity(world, cid) : null;
        if (c) tg = { kind: 'city', id: c.id, name: c.name, lat: c.lat, lon: c.lon, cityId: c.id, countryId: c.countryId };
        else global = true;
      }
      const r = Powers.powerDisaster(world, { kind: parsed.kind, target: tg, count: parsed.count, global });
      res = { ...r, message: r.ok ? r.message : (r.message || '재난을 일으킬 대상이 없습니다') };
      break;
    }
    case 'weather': {
      const key = parsed.weatherKey;
      const label = WEATHER_TYPES[key].label;
      if (!t || t.kind === 'global') {
        const r = Powers.powerSetWeather(world, 'global', key);
        res = { ok: r.ok, message: r.ok ? `${WEATHER_TYPES[key].icon} 전 세계 날씨가 ${label}(으)로 바뀌었습니다.` : r.message };
      } else if (t.kind === 'city') {
        const r = Powers.powerSetWeather(world, t.id, key);
        res = { ok: r.ok, message: r.ok ? `${WEATHER_TYPES[key].icon} ${t.name}의 날씨가 ${label}(으)로 바뀌었습니다.` : r.message, vfx: [{ type: key === 'storm' ? 'lightning' : (key === 'rain' || key === 'typhoon') ? 'flood' : key === 'snow' ? 'plague' : 'lightning', lat: t.lat, lon: t.lon, cityId: t.id }] };
      } else if (t.kind === 'country') {
        const cities = targetCitiesFor(world, t).slice(0, 4);
        let ok = false;
        for (const c of cities) { const r = Powers.powerSetWeather(world, c.id, key); ok = ok || r.ok; }
        res = { ok, message: ok ? `${WEATHER_TYPES[key].icon} ${t.name} 전역의 날씨가 ${label}(으)로 바뀌었습니다.` : '대상 도시가 없습니다' };
      } else {
        const r = Powers.powerSetWeather(world, 'global', key);
        res = { ok: r.ok, message: r.ok ? `${WEATHER_TYPES[key].icon} 전 세계 날씨가 ${label}(으)로 바뀌었습니다.` : r.message };
      }
      break;
    }
    case 'season': {
      const r = Powers.powerSetSeason(world, parsed.season);
      res = { ok: r.ok, message: r.ok ? `🍂 세계의 계절이 ${SEASONS[parsed.season].label}(으)로 바뀌었습니다.` : r.message };
      break;
    }
    case 'daynight': {
      let lon = 0;
      if (t && t.lon !== null && t.lon !== undefined) lon = parsed.mode === 'day' ? t.lon : t.lon - 180;
      else lon = parsed.mode === 'day' ? 0 : 180;
      const r = Powers.powerSetDayNight(world, lon);
      res = { ok: r.ok, message: `${parsed.mode === 'day' ? '☀️' : '🌙'} ${t && t.name ? t.name + '이(가) ' : '세계가 '}${parsed.mode === 'day' ? '낮' : '밤'}이 되었습니다.` };
      break;
    }
    case 'world_war': {
      const r = Powers.powerWorldWar(world);
      res = { ok: r.ok, message: r.message };
      break;
    }
    case 'civil_war': {
      const cid = t && (t.kind === 'country' ? t.id : t.countryId) ? (t.kind === 'country' ? t.id : t.countryId) : null;
      const r = Powers.powerCivilWar(world, cid);
      res = { ok: r.ok, message: r.message };
      break;
    }
    case 'war_outbreak': {
      const r = Powers.powerWarOutbreak(world, {});
      res = { ok: r.ok, message: r.message };
      break;
    }
    case 'war': {
      const r = Powers.powerDeclareWar(world, parsed.a, parsed.b);
      res = { ok: r.ok, message: r.message };
      break;
    }
    case 'alliance': {
      const r = Powers.powerMakeAlliance(world, parsed.a, parsed.b);
      res = { ok: r.ok, message: r.message };
      break;
    }
    case 'trade': {
      if (!parsed.a || !parsed.b) { res = { ok: false, message: '무역 협정을 맺을 두 나라를 말해 주세요. 예: "한국과 일본 무역 협정"', suggestions: ['한국과 일본 무역 협정', '한국과 미국 동맹', '전 세계 평화'] }; break; }
      const r = Powers.powerTradeAgreement(world, parsed.a, parsed.b);
      res = { ok: r.ok, message: r.message };
      break;
    }
    case 'peace_pair': {
      const r = Powers.powerMakePeace(world, parsed.a, parsed.b);
      res = { ok: r.ok, message: r.message };
      break;
    }
    case 'world_peace': {
      const r = Powers.powerWorldPeace(world, { alliance: !!parsed.alliance });
      res = { ok: r.ok, message: r.message };
      break;
    }
    case 'delete': {
      if (parsed.blocked || !t || t.kind === 'global') {
        res = { ok: false, message: '전 세계/지구는 통째로 삭제할 수 없어요. 도시나 나라를 지목하거나 "세계 초기화"라고 말해 보세요.', suggestions: ['일본 멸망시켜', '서울 삭제', '세계 초기화'] };
        break;
      }
      let r;
      if (t.kind === 'city') r = Powers.powerDeleteCity(world, t.id);
      else if (t.kind === 'country') r = Powers.powerDeleteCountry(world, t.id);
      else if (t.kind === 'human') r = Powers.powerDeleteHuman(world, t.id);
      else r = { ok: false, message: '삭제할 수 없는 대상입니다.' };
      res = { ...r, needsWorldSync: true };
      break;
    }
    case 'delete_terrain': {
      const type = parsed.featureType;
      const cityIds = t && t.kind !== 'global' ? new Set(targetCitiesFor(world, t).map((c) => c.id)) : null;
      const list = (world.features || []).filter((f) => f.type === type && (!cityIds || cityIds.has(f.cityId)));
      if (!list.length) { res = { ok: false, message: `지울 ${type === 'mountain' ? '산맥' : type === 'river' ? '강' : type === 'island' ? '섬' : type === 'sea' ? '바다' : type === 'plant' ? '숲/식물' : '동물'}이(가) 없습니다. 먼저 만들어 보세요.`, suggestions: ['서울에 산맥 만들어', '바다 만들어', '동물 만들어'] }; break; }
      let removed = 0;
      for (const f of list.slice(0, 12)) { if (Powers.powerDeleteFeature(world, f.id).ok) removed++; }
      res = { ok: true, message: `🗑 ${removed}개의 지형/생물을 지웠습니다.`, needsWorldSync: true };
      break;
    }
    case 'delete_special': {
      const cityIds = t && t.kind !== 'global' ? new Set(targetCitiesFor(world, t).map((c) => c.id)) : null;
      const roles = Powers.SPECIAL_ROLES[parsed.role] ? Powers.SPECIAL_ROLES[parsed.role].aliases : [parsed.role];
      const culprits = (world.humans || []).filter((h) => h.alive && roles.includes(h.specialRole) && (!cityIds || cityIds.has(h.cityId)));
      if (!culprits.length) { res = { ok: false, message: `이 지역에 ${parsed.role}이(가) 없습니다.`, suggestions: [`${parsed.role} 등장`, '살인범 등장', '영웅 등장'] }; break; }
      const r = Powers.powerDeleteHuman(world, culprits[0].id);
      res = { ...r, message: `⚡ ${culprits[0].name}(${parsed.role})이(가) 신의 손끝에서 사라졌습니다.`, needsWorldSync: true };
      break;
    }
    case 'create_humans': {
      const count = Math.max(1, Math.min(20, parsed.count || 1));
      let cityId = null;
      if (t && t.kind === 'city') cityId = t.cityId;
      else if (t && t.kind === 'country') cityId = t.cityId;
      else if (t && t.kind === 'human') cityId = t.cityId;
      else if (opts.defaultCityId) cityId = opts.defaultCityId;
      if (!cityId) cityId = (world.cities || [])[0] ? world.cities[0].id : null;
      const r = Powers.powerCreateHumanBulk(world, { cityId, count });
      res = { ok: r.ok, message: r.ok ? `👤 ${r.message}` : r.message, select: r.select };
      break;
    }
    case 'scale_population': {
      const tg = t || { kind: 'global', id: 'global', name: '전 세계' };
      const r = Powers.powerScalePopulation(world, tg, parsed.factor, { reportName: tg.name });
      res = { ok: r.ok, message: r.message };
      break;
    }
    case 'create_country': {
      if (!t || t.kind === 'global' || t.lat === null) { res = { ok: false, message: '어디에 나라를 세울지 도시/국가와 함께 말해 주세요. 예: "서울에 나라 만들어"', suggestions: ['서울에 나라 만들어', '일본에 도시 만들어', '서울에 산맥 만들어'] }; break; }
      const r = Powers.powerCreateCountry(world, { lat: Math.max(-55, Math.min(55, t.lat + 1.2)), lon: t.lon + 1.2, name: parsed.name || undefined });
      res = { ok: r.ok, message: r.ok ? `🏳 ${r.message}` : r.message, select: r.select };
      break;
    }
    case 'create_city': {
      if (!t || t.kind === 'global' || t.lat === null) { res = { ok: false, message: '어디에 도시를 세울지 함께 말해 주세요. 예: "서울에 도시 만들어"', suggestions: ['서울에 도시 만들어', '도쿄에 도시 만들어', '서울에 나라 만들어'] }; break; }
      const r = Powers.powerCreateCity(world, { lat: t.lat + 0.6, lon: t.lon + 0.6, name: parsed.name || undefined });
      res = { ok: r.ok, message: r.ok ? `🏙 ${r.message}` : r.message, select: r.select };
      break;
    }
    case 'create_terrain': {
      let cityId = null;
      if (t && t.kind !== 'global') cityId = t.cityId || null;
      if (!cityId) cityId = opts.defaultCityId || ((world.cities || [])[0] || {}).id || null;
      if (!cityId) { res = { ok: false, message: '지형을 만들 도시가 없습니다.' }; break; }
      const ft = parsed.featureType;
      let r;
      if (ft === 'mountain') r = Powers.powerCreateMountain(world, { cityId });
      else if (ft === 'river') r = Powers.powerCreateRiver(world, { cityId });
      else if (ft === 'island') r = Powers.powerCreateIsland(world, { cityId });
      else if (ft === 'sea') r = Powers.powerCreateSea(world, { cityId });
      else if (ft === 'plant') r = Powers.powerCreatePlant(world, { cityId });
      else r = Powers.powerCreateAnimal(world, { cityId, species: parsed.species || undefined });
      res = { ok: r.ok, message: r.ok ? `🌱 ${r.message}` : r.message, select: r.select || null };
      break;
    }
    case 'spawn_special': {
      let cityId = null;
      if (t && (t.kind === 'city')) cityId = t.id;
      else if (t && (t.kind === 'country' || t.kind === 'human')) cityId = t.cityId;
      if (!cityId) cityId = opts.defaultCityId || opts.selectedCityId || null;
      if (!cityId) { const list = world.cities || []; cityId = list[Math.floor(lerpRand(world) * list.length)] ? list[Math.floor(lerpRand(world) * list.length)].id : null; }
      const r = Powers.powerSpawnSpecial(world, { role: parsed.role, cityId });
      res = { ok: r.ok, message: r.ok ? r.message : r.message, select: r.select, special: r.special, needsWorldSync: true };
      break;
    }
    case 'revive': {
      let list = [];
      if (t && t.kind === 'human') { const h = findHuman(world, t.id); if (h && !h.alive) list = [h]; }
      else {
        const cities = t && t.kind !== 'global' ? new Set(targetCitiesFor(world, t).map((c) => c.id)) : null;
        list = (world.humans || []).filter((h) => !h.alive && (!cities || cities.has(h.cityId))).slice(0, 8);
      }
      if (!list.length) { res = { ok: false, message: '부활시킬 사망자가 없습니다.', suggestions: ['서울 부활', '부활', '전 세계 부활'] }; break; }
      const names = [];
      for (const h of list) { const r = Powers.powerReviveHuman(world, h.id); if (r.ok) names.push(h.name); }
      res = { ok: names.length > 0, message: `✨ ${names.join(', ')}이(가) 다시 숨을 쉬기 시작했습니다!`, select: { kind: 'human', id: list[0].id } };
      break;
    }
    case 'memory': {
      const h = pickHumanForAction(world, t, opts);
      if (!h) { res = { ok: false, message: '기억을 바꿀 인간을 이름과 함께 말해 주세요. 예: "김철수 기억 심어 신의 목소리를 들었다"', suggestions: ['전 세계 축복', '인간 시점', '서울 사람들 축복'] }; break; }
      const r = Powers.powerChangeMemory(world, h.id, parsed.erase ? '' : (parsed.text || ''), { erase: parsed.erase });
      res = { ok: r.ok, message: r.ok ? `🧠 ${r.message}` : r.message, select: { kind: 'human', id: h.id } };
      break;
    }
    case 'set_age': {
      const h = pickHumanForAction(world, t, opts);
      if (!h) { res = { ok: false, message: '나이를 바꿀 인간을 지목해 주세요. 예: "김철수 나이 20살로"', suggestions: ['인간 시점', '전 세계 축복', '김철수 나이 20살로'] }; break; }
      const r = Powers.powerChangeAge(world, h.id, parsed.age);
      res = { ok: r.ok, message: r.ok ? `🎂 ${r.message}` : r.message, select: { kind: 'human', id: h.id } };
      break;
    }
    case 'set_job': {
      const h = pickHumanForAction(world, t, opts);
      if (!h) { res = { ok: false, message: '직업을 바꿀 인간을 지목해 주세요.', suggestions: ['직업 과학자로', '인간 시점', '전 세계 축복'] }; break; }
      const r = Powers.powerChangeJob(world, h.id, parsed.job);
      res = { ok: r.ok, message: r.ok ? `🧑‍🔧 ${r.message}` : r.message, select: { kind: 'human', id: h.id } };
      break;
    }
    case 'set_personality': {
      const h = pickHumanForAction(world, t, opts);
      if (!h) { res = { ok: false, message: '성격을 바꿀 인간을 지목해 주세요.', suggestions: ['인간 시점', '전 세계 축복', '서울 사람들 축복'] }; break; }
      const r = Powers.powerChangePersonality(world, h.id, parsed.trait, parsed.value);
      res = { ok: r.ok, message: r.ok ? `🎭 ${r.message}` : r.message, select: { kind: 'human', id: h.id } };
      break;
    }
    case 'bless': {
      let humans = [];
      if (t && t.kind === 'human') { const h = findHuman(world, t.id); if (h && h.alive) humans = [h]; }
      else if (t) humans = Powers.targetHumans(world, t, { aliveOnly: true, limit: 15 });
      else if (opts.selectedHumanId) { const h = findHuman(world, opts.selectedHumanId); if (h && h.alive) humans = [h]; }
      else if (opts.humanId) { const h = findHuman(world, opts.humanId); if (h && h.alive) humans = [h]; }
      if (!humans.length) { res = { ok: false, message: '누구를 축복할지 알려 주세요. 예: "서울 사람들 축복", "전 세계 축복"', suggestions: ['전 세계 축복', '서울 사람들 축복', '인간 시점'] }; break; }
      let ok = 0; let reformed = false;
      for (const h of humans) { const r = Powers.powerBlessHuman(world, h.id); if (r.ok) { ok++; if (r.reformed) reformed = true; } }
      res = {
        ok: ok > 0,
        message: `🌟 ${humans.slice(0, 4).map((h) => h.name).join(', ')}${humans.length > 4 ? ` 외 ${humans.length - 4}명` : ''}에게 축복이 내렸습니다!${reformed ? ' (범죄자 교화!)' : ''} (건강·재산·지혜↑)`,
        select: { kind: 'human', id: humans[0].id }
      };
      break;
    }
    case 'curse': {
      let humans = [];
      if (t && t.kind === 'human') { const h = findHuman(world, t.id); if (h && h.alive) humans = [h]; }
      else if (t) humans = Powers.targetHumans(world, t, { aliveOnly: true, limit: 12 });
      else if (opts.selectedHumanId) { const h = findHuman(world, opts.selectedHumanId); if (h && h.alive) humans = [h]; }
      if (!humans.length) { res = { ok: false, message: '누구를 저주할지 알려 주세요. 예: "서울 사람들 저주"', suggestions: ['서울 사람들 저주', '전 세계 축복', '살인범 등장'] }; break; }
      let ok = 0;
      for (const h of humans) { const r = Powers.powerCurseHuman(world, h.id); if (r.ok) ok++; }
      res = { ok: ok > 0, message: `💀 ${humans.slice(0, 4).map((h) => h.name).join(', ')}${humans.length > 4 ? ` 외 ${humans.length - 4}명` : ''}에게 저주가 내렸습니다. (건강·재산·행복↓)`, select: { kind: 'human', id: humans[0].id } };
      break;
    }
    case 'prosper': {
      const r = Powers.powerProsper(world, t || { kind: 'global', id: 'global', name: '전 세계' });
      res = { ok: r.ok, message: r.message };
      break;
    }
    case 'faith_boost': {
      const r = Powers.powerBoostFaith(world, t || { kind: 'global', id: 'global', name: '전 세계' }, parsed.delta);
      res = { ok: r.ok, message: r.message };
      break;
    }
    case 'science_boost': {
      const r = Powers.powerAdvanceScience(world, { amount: parsed.amount, fieldId: parsed.fieldId });
      res = { ok: r.ok, message: r.message };
      break;
    }
    case 'revolution': {
      let k = t ? (t.kind === 'country' ? findCountry(world, t.id) : (t.countryId ? findCountry(world, t.countryId) : null)) : null;
      if (!k) k = (world.countries || []).slice().sort((a, b) => (a.stability || 50) - (b.stability || 50))[0] || null;
      if (!k) { res = { ok: false, message: '혁명을 일으킬 국가가 없습니다.' }; break; }
      const r = Powers.powerRevolution(world, k.id);
      res = { ok: r.ok, message: r.message };
      break;
    }
    case 'reconcile': {
      const hA = t && t.kind === 'human' ? t.id : (opts.selectedHumanId || null);
      const r = Powers.powerReconcile(world, hA, null);
      res = { ...r, needsWorldSync: true };
      break;
    }
    case 'reconcile_scenario': {
      const cid = t && (t.kind === 'city' ? t.id : t.cityId) ? (t.kind === 'city' ? t.id : t.cityId) : (opts.defaultCityId || null);
      const r = Powers.powerRivalScenario(world, { cityId: cid });
      res = { ...r, needsWorldSync: true };
      break;
    }
    case 'human_action': {
      const h = pickHumanForAction(world, t, opts);
      if (!h) { res = { ok: false, message: '인간 시점에 있을 때만 생활 행동을 할 수 있어요. "인간 시점"이라고 말하거나 인물 이름과 함께 말해 보세요.', suggestions: ['인간 시점', '서울 사람들 축복', '일해'] }; break; }
      const activeId = (opts.viewMode === 'human' && opts.humanId) ? opts.humanId : null;
      let npcCtx = opts.npcCtx || {};
      /* 인간 시점에서 내가 아닌 다른 인물을 지목한 경우: 그 인물이 내 주변 NPC인지 확인 */
      if (activeId && h.id !== activeId) {
        if (npcCtx.npcHumanId === h.id) npcCtx = { npcHumanId: h.id, npcName: h.name, npcJob: h.job };
        else { res = { ok: false, message: `인간 시점의 주인공은 ${(findHuman(world, activeId) || {}).name || ''}입니다. '신의 시점으로' 돌아간 뒤 개입하거나, 가까운 NPC에게 말을 걸어 보세요.` }; break; }
      }
      const r = performHumanAction(world, h, parsed.actionId, npcCtx);
      res = { ...r, humanAction: parsed.actionId, humanId: h.id };
      break;
    }
    case 'gun_equip': {
      if (opts.viewMode !== 'human' || !opts.humanId) { res = { ok: false, message: '🔫 총은 인간 시점에서만 들 수 있어요. "인간 시점"이라고 말해 보세요.', suggestions: ['인간 시점', '총 쏴', '서울에 운석'] }; break; }
      res = { ok: true, message: '🔫 총을 들었습니다! 다시 누르거나 F / "총 쏴"로 발사하세요.', gunEquip: true };
      break;
    }
    case 'gun_fire': {
      if (opts.viewMode !== 'human' || !opts.humanId) { res = { ok: false, message: '🔫 총은 인간 시점에서만 쏠 수 있어요. "인간 시점"이라고 말해 보세요.', suggestions: ['인간 시점', '총 줘', '서울에 운석'] }; break; }
      const shooter = findHuman(world, opts.humanId);
      if (!shooter) { res = { ok: false, message: '총을 쏠 인물을 찾을 수 없습니다.' }; break; }
      const gt = opts.gunTarget || null;
      const r = performGunShot(world, shooter, gt || {}, {});
      res = { ...r, gunFire: true };
      break;
    }
    case 'jump':
      if (opts.viewMode === 'human') res = { ok: true, message: '🦘 점프!', jump: true };
      else res = { ok: false, message: '점프는 인간 시점에서 할 수 있어요.', suggestions: ['인간 시점', '운동해', '총 쏴'] };
      break;
    case 'interact':
      res = { ok: true, message: '🚪 상호작용!', interact: true };
      break;
    case 'camera':
      res = { ok: true, message: `🎯 ${t.name}(으)로 시점을 이동합니다.`, fly: { lat: t.lat, lon: t.lon, distance: 1.85 } };
      break;
    case 'power100': {
      const r = executePower100(world, parsed.n, t, parsed.arg);
      res = { ...r, power100: parsed.n, needsWorldSync: !!(r.vfx || r.restored || parsed.n === 27) };
      break;
    }
    case 'life_event': {
      const ev = LIFE_EVENT_MAP[parsed.eventId];
      if (!ev) { res = { ok: false, message: '알 수 없는 인생 사건입니다.' }; break; }
      const tg = {};
      if (t && t.kind === 'human' && t.human) tg.human = t.human;
      else if (t && t.kind === 'city' && t.city) tg.city = t.city;
      else if (t && t.kind === 'country' && t.country) tg.country = t.country;
      else if (opts.humanId && ev.scope === 'human') { const h = findHuman(world, opts.humanId); if (h) tg.human = h; }
      const r = applyLifeEvent(world, ev, tg);
      res = { ok: r.ok, message: r.message, select: r.select, lifeEvent: ev.id };
      break;
    }
    default:
      res = { ok: false, message: '아직 처리하지 못한 명령입니다.' };
  }
  return { ...res, intent: parsed.intent, parsed, summary: parsed.summary || res.message };
}

/* 아주 단순한 결정적 난수 (대상 랜덤 선택용) */
let _rnd = 1234567;
function lerpRand() { _rnd = (_rnd * 1664525 + 1013904223) >>> 0; return _rnd / 4294967296; }

/* ── 실행 진입점 ───────────────────────────────────────── */
export function executeCommand(world, rawText, opts = {}) {
  const parsed = parseCommand(rawText, world, opts);
  if (parsed.intent === 'compound') {
    const results = [];
    for (const part of parsed.parts) {
      if (part.ok) results.push(runParsed(world, part, opts));
      else results.push(runParsed(world, part, opts));
    }
    const okAny = results.some((r) => r.ok);
    const messages = results.map((r, i) => `${i + 1}) ${r.message}`).join(' ');
    return {
      ok: okAny, compound: true, parsed, results,
      message: messages + (parsed.truncated ? ' (한 번에 4개까지 실행합니다)' : ''),
      suggestions: results.find((r) => !r.ok) ? results.find((r) => !r.ok).suggestions : null
    };
  }
  return runParsed(world, parsed, opts);
}
