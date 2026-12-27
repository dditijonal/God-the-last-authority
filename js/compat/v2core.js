/*
 * v2 호환 레이어 — v2.0.0-3d 에서 가져온 《신의 권능 100》 · 《인생 사건 240》 데이터가
 * 그대로 실행되도록 상수·시간·난수·역사 기록을 v3.1.0 월드에 연결합니다.
 */

/* ── 상수 (v2 constants 호환) ── */
export const WEATHER_TYPES = {
  clear:   { key: 'clear',   label: '맑음', icon: '☀️' },
  rain:    { key: 'rain',    label: '비',   icon: '🌧️' },
  snow:    { key: 'snow',    label: '눈',   icon: '❄️' },
  storm:   { key: 'storm',   label: '폭풍', icon: '⛈️' },
  typhoon: { key: 'typhoon', label: '태풍', icon: '🌀' },
  drought: { key: 'drought', label: '가뭄', icon: '🔥' }
};
export const WEATHER_KEYS = ['clear', 'rain', 'snow', 'storm', 'typhoon', 'drought'];

export const SEASONS = {
  auto:   { key: 'auto',   label: '자동(계절 순환)' },
  spring: { key: 'spring', label: '봄' },
  summer: { key: 'summer', label: '여름' },
  autumn: { key: 'autumn', label: '가을' },
  winter: { key: 'winter', label: '겨울' }
};
export const SEASON_KEYS = ['spring', 'summer', 'autumn', 'winter'];

export const GOVERNMENTS = {
  democracy:    { key: 'democracy',    label: '민주주의', icon: '🗳️' },
  republic:     { key: 'republic',     label: '공화정',   icon: '🏛️' },
  monarchy:     { key: 'monarchy',     label: '왕정',     icon: '👑' },
  dictatorship: { key: 'dictatorship', label: '독재',     icon: '⚔️' },
  theocracy:    { key: 'theocracy',    label: '신정',     icon: '⛩️' },
  council:      { key: 'council',      label: '평의회(창작)', icon: '🛡️' }
};
export const GOVERNMENT_KEYS = Object.keys(GOVERNMENTS);

export const SCIENCE_FIELDS = [
  { id: 'agriculture',   label: '농업',     icon: '🌾' },
  { id: 'construction',  label: '건축',     icon: '🏗️' },
  { id: 'medicine',      label: '의학',     icon: '⚕️' },
  { id: 'mathematics',   label: '수학',     icon: '📐' },
  { id: 'physics',       label: '물리학',   icon: '⚛️' },
  { id: 'chemistry',     label: '화학',     icon: '🧪' },
  { id: 'engineering',   label: '공학',     icon: '⚙️' },
  { id: 'transport',     label: '교통',     icon: '🚂' },
  { id: 'communication', label: '통신',     icon: '📡' },
  { id: 'computer',      label: '컴퓨터',   icon: '💻' },
  { id: 'ai',            label: '인공지능', icon: '🤖' },
  { id: 'space',         label: '우주과학', icon: '🚀' }
];

export const JOBS = ['농부', '상인', '장인', '학자', '의사', '교사', '군인', '정치인', '성직자', '예술가', '기술자', '노동자', '어부', '탐험가', '요리사', '음악가', '작가', '과학자', '건축가', '치료사'];
export const PERSONALITY_TRAITS = ['개방성', '성실성', '외향성', '친화성', '신경성', '야망', '자비심', '호기심'];
export const LIFE_GOALS = ['위대한 지도자가 되기', '부자가 되기', '진리를 탐구하기', '가족을 지키기', '명성을 얻기', '평화를 이루기', '예술혼을 불태우기', '신앙을 전파하기', '혁명을 일으키기', '세계를 탐험하기', '제자를 기르기', '역사에 이름을 남기기'];
export const TALENTS = ['건축', '농업', '전투', '설득', '학문', '의술', '예술', '상업', '외교', '기도', '발명', '항해'];
export const BELIEFS = ['신을 깊이 믿는다', '신을 의심한다', '운명을 믿는다', '과학을 믿는다', '자유의지를 믿는다', '권력을 믿는다', '평화를 믿는다', '전통을 지킨다', '신을 두려워한다', '신과 대등해지려 한다'];
export const MEMORY_TEMPLATES = ['어린 시절 고향에서 평화로운 날들을 보냈다', '가족과 함께 계절 축제를 즐겼다', '힘든 가뭄을 견디며 삶의 지혜를 얻었다', '스승에게 학문을 배웠다', '첫사랑과 이별했다', '전쟁의 참혹함을 보았다', '여행 중 낯선 도시를 발견했다', '신의 권능을 직접 목격했다'];

export const HISTORY_TYPES = {
  creation: {}, city: {}, country: {}, human: {}, religion: {}, science: {}, war: {},
  diplomacy: {}, revolution: {}, disaster: {}, intervention: {}, milestone: {}
};
export const LIMITS = { maxHistory: 400, maxSnapshots: 3, maxNotableHumans: 320, maxNotableHardCap: 480, maxFeatures: 240 };
export const EPOCH_START = { year: 2026, month: 1, day: 1, hour: 0, minute: 0, second: 0 };

/* ── 시간 ── */
export const SEC = 1;
export const MINUTE = 60;
export const HOUR = 3600;
export const DAY = 86400;
export const WEEK = 604800;

export function secondsToParts(totalSeconds) {
  const ts = Math.max(0, Math.floor(totalSeconds || 0));
  const days = ts / DAY;
  const year = Math.floor(days / 365) + 1;
  const dayOfYear = Math.floor(days % 365);
  const month = Math.floor(dayOfYear / 30.44) + 1;
  const day = dayOfYear - Math.floor((month - 1) * 30.44) + 1;
  return { year, month: Math.max(1, Math.min(12, month)), day: Math.max(1, Math.min(31, day)), totalSeconds: ts };
}

/* ── 난수 (v2 시그니처) ── */
import { nextRandom, clamp as v3clamp } from '../sim/rng.js';

export function rand(world) {
  return nextRandom(world);
}
export function randFloat(world, a, b) { return a + nextRandom(world) * (b - a); }
export function randInt(world, a, b) { return Math.floor(a + nextRandom(world) * (b - a + 1)); }
export function randChance(world, p) { return nextRandom(world) < p; }
export function randPick(world, arr) {
  if (!arr || !arr.length) return undefined;
  return arr[Math.floor(nextRandom(world) * arr.length)];
}
export function clamp(v, min, max) { return v3clamp(v, min, max); }
export function round(v, digits = 2) {
  const p = 10 ** digits;
  return Math.round((Number(v) || 0) * p) / p;
}

/* ── 역사 기록 → v3 연대기/속보 ── */
import { addHistory } from '../sim/history.js';

const TYPE_MAP = {
  creation: 'event', city: 'kingdom', country: 'kingdom', human: 'event', religion: 'bless',
  science: 'tech', war: 'war', diplomacy: 'peace', revolution: 'revolution', disaster: 'disaster',
  intervention: 'bless', milestone: 'tech'
};

export function logEvent(world, event) {
  if (!event) return null;
  const type = TYPE_MAP[event.type] || 'event';
  const title = event.title || '기록';
  const text = event.text ? `${title} — ${event.text}` : title;
  const pos = event.x !== undefined ? { x: event.x, y: event.y } : (world.kingdoms && world.kingdoms.length
    ? { x: world.kingdoms[0].capitalX, y: world.kingdoms[0].capitalY }
    : { x: world.width / 2, y: world.height / 2 });
  const entry = addHistory(world, {
    type, text, x: pos.x, y: pos.y, importance: (event.importance || 2) >= 4 ? 'major' : 'minor'
  });
  world.v2historyLog = world.v2historyLog || [];
  world.v2historyLog.push({ id: entry.id, type: event.type, title, text: event.text || '' });
  if (world.v2historyLog.length > 200) world.v2historyLog.shift();
  return entry;
}

export function governmentKeyOf(label) {
  switch (label) {
    case '군주제': return 'monarchy';
    case '공화제': return 'republic';
    case '신권정치': return 'theocracy';
    case '군사정권': return 'dictatorship';
    case '입헌군주제': return 'democracy';
    default: return GOVERNMENTS[label] ? label : 'monarchy';
  }
}
export function governmentLabelOf(key) {
  const map = { democracy: '입헌군주제', republic: '공화제', monarchy: '군주제', dictatorship: '군사정권', theocracy: '신권정치', council: '공화제' };
  return map[key] || '군주제';
}
