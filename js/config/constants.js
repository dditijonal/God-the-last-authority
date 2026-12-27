/*
 * GOD: THE LAST AUTHORITY — 전역 상수 / 설정
 * PHASE 1~7 통합 + v2.0.0 대업그레이드 (신의 말씀·대재난 VFX·표면 LOD·인간 행동)
 * 모든 값은 실제 시뮬레이션·렌더링 엔진이 직접 참조합니다.
 */

export const VERSION = '2.0.0';
export const APP_TITLE = 'GOD: THE LAST AUTHORITY';
export const SCHEMA_VERSION = 1;
export const SAVE_KEY = 'gtla-main-save';
export const DB_NAME = 'gtla-world-db';
export const DB_STORE = 'worlds';
export const CACHE_VERSION_NAME = 'gtla-v2.0.0';

/* ── 시간 시스템 ─────────────────────────────────────────────
 * 1x = 실제 1초에 게임 시간 1시간 (3600초).
 * → 1배속: 하루 24초 · 100배속: 하루 0.24초, 1년 약 88초.
 * 렌더링(rAF)과 분리된 고정 틱(FIXED_STEP)으로 시뮬레이션을 진행합니다.
 */
export const FIXED_STEP = 0.1;
export const GAME_SECONDS_PER_REAL_SECOND = 3600;
export const MAX_CATCHUP_STEPS = 8;
export const EPOCH_START = { year: 2026, month: 1, day: 1, hour: 0, minute: 0, second: 0 };

export const SPEED_OPTIONS = [
  { value: 0, label: '정지', icon: '⏸' },
  { value: 1, label: '1x', icon: '' },
  { value: 2, label: '2x', icon: '' },
  { value: 5, label: '5x', icon: '' },
  { value: 10, label: '10x', icon: '' },
  { value: 100, label: '100x', icon: '' }
];

/* 시뮬레이션 내부 시스템 주기 (게임 초) */
export const SIM_INTERVALS = {
  humans: 3600,          // 1게임 시간마다 주요 인물 행동
  population: 86400,     // 1게임 일마다 집단 인구(출생·사망·이동) 집계
  civilization: 86400,   // 1게임 일마다 경제·정치
  science: 86400,        // 1게임 일마다 과학 연구
  religion: 604800,      // 7게임 일마다 종교 조직·신앙도
  diplomacy: 2592000,    // 30게임 일마다 외교·전쟁 진행
  weather: 21600,        // 6게임 시간마다 날씨 자동 변화
  autosaveGameDays: 1    // 게임 1일마다 자동 저장 후보
};

/* ── 화질 등급 (적응형 화질·수동 설정 공용) ───────────────── */
export const QUALITY_PRESETS = {
  high: {
    key: 'high', label: '고',
    textureSize: 2048, cloudSize: 1024, cloudCount: 1,
    maxPixelRatio: 2.0, minPixelRatio: 0.75, startPixelRatio: 2.0,
    particleScale: 1.0, starCount: 2600, maxMarkers: 80,
    shadows: true, postfx: true, antialias: true,
    bloomStrength: 0.38, shadowMapSize: 1024
  },
  medium: {
    key: 'medium', label: '중',
    textureSize: 1024, cloudSize: 512, cloudCount: 1,
    maxPixelRatio: 1.5, minPixelRatio: 0.75, startPixelRatio: 1.5,
    particleScale: 0.65, starCount: 1600, maxMarkers: 60,
    shadows: false, postfx: true, antialias: true,
    bloomStrength: 0.32, shadowMapSize: 512
  },
  low: {
    key: 'low', label: '저',
    textureSize: 1024, cloudSize: 512, cloudCount: 1,
    maxPixelRatio: 1.0, minPixelRatio: 0.65, startPixelRatio: 1.0,
    particleScale: 0.35, starCount: 900, maxMarkers: 40,
    shadows: false, postfx: false, antialias: false,
    bloomStrength: 0.3, shadowMapSize: 256
  }
};

/* 적응형 화질 목표 (30~60 FPS) */
export const ADAPTIVE = {
  targetFrameMs: 16.7,   // 60 FPS 목표
  floorFrameMs: 24.0,    // 42 FPS 미만이면 화질 하향 후보
  upFrameMs: 13.0,       // 77 FPS 이상이면 화질 상향 후보
  emaAlpha: 0.08,
  downCooldownSec: 1.6,
  upCooldownSec: 4.0,
  minPixelRatio: 0.65,
  maxPixelRatio: 2.0
};

/* ── LOD (거리 기반) ─────────────────────────────────────────
 * 카메라 → 지구 표면/오브젝트 거리(지구 반지름 = 1 단위).
 */
export const LOD = {
  globe: { high: 1.75, medium: 3.2 },       // <= high: 고, <= medium: 중, 그 외: 저
  object: { high: 0.55, medium: 1.55 },     // 카메라→도시 표면 지점 거리
  marker: { hiddenDot: -0.02, dimDot: 0.12 }, // 후면 컬링(법선·시선 내적)
  humanMarkerLimit: 12,
  /* 지구 표면 확대 LOD (카메라 → 지구 중심 거리): 2.6 → 1.9 → 1.45 */
  surface: { terrain: 2.6, city: 1.9, people: 1.45 }
};

/* ── v2.0.0: 대재난 VFX · 표면 LOD 한도 ───────────────────── */
export const VFX_LIMITS = {
  maxActive: 24,
  maxRouteLights: 48,
  maxPeopleInstances: 240,
  warArcSegments: 28,
  warArcAltitude: 0.14
};

/* ── 날씨 ───────────────────────────────────────────────────── */
export const WEATHER_TYPES = {
  clear:   { key: 'clear',   label: '맑음', icon: '☀️', tempDelta: 0,  cloudDensity: 0.12, cloudTint: '#ffffff', particle: 'none',    cropMod: 0.05,  healthMod: 0.0,  tint: '#ffd27a' },
  rain:    { key: 'rain',    label: '비',   icon: '🌧️', tempDelta: -2, cloudDensity: 0.62, cloudTint: '#9fb4c8', particle: 'rain',    cropMod: 0.15,  healthMod: -0.02, tint: '#7fb0ff' },
  snow:    { key: 'snow',    label: '눈',   icon: '❄️', tempDelta: -10, cloudDensity: 0.68, cloudTint: '#d9e8ff', particle: 'snow',    cropMod: -0.2,  healthMod: -0.04, tint: '#cfe4ff' },
  storm:   { key: 'storm',   label: '폭풍', icon: '⛈️', tempDelta: -4, cloudDensity: 0.88, cloudTint: '#5c6672', particle: 'storm',   cropMod: -0.25, healthMod: -0.08, tint: '#8a7dff' },
  typhoon: { key: 'typhoon', label: '태풍', icon: '🌀', tempDelta: -1, cloudDensity: 1.0,  cloudTint: '#3d4654', particle: 'typhoon', cropMod: -0.45, healthMod: -0.15, tint: '#66d9ff' },
  drought: { key: 'drought', label: '가뭄', icon: '🔥', tempDelta: 8,  cloudDensity: 0.04, cloudTint: '#e8c89c', particle: 'none',    cropMod: -0.5,  healthMod: -0.06, tint: '#ff9b54' }
};
export const WEATHER_KEYS = ['clear', 'rain', 'snow', 'storm', 'typhoon', 'drought'];

/* ── 계절 ───────────────────────────────────────────────────── */
export const SEASONS = {
  auto:   { key: 'auto',   label: '자동(계절 순환)' },
  spring: { key: 'spring', label: '봄' },
  summer: { key: 'summer', label: '여름' },
  autumn: { key: 'autumn', label: '가을' },
  winter: { key: 'winter', label: '겨울' }
};
export const SEASON_KEYS = ['spring', 'summer', 'autumn', 'winter'];
/* 계절 강제 시 월별 자연 계절 대신 적용할 기온 보정 */
export const SEASON_TEMP_OFFSET = { spring: 2, summer: 13, autumn: -1, winter: -14 };

/* ── 정부 형태 ──────────────────────────────────────────────── */
export const GOVERNMENTS = {
  democracy:     { key: 'democracy',     label: '민주주의', icon: '🗳️' },
  republic:      { key: 'republic',      label: '공화정',   icon: '🏛️' },
  monarchy:      { key: 'monarchy',      label: '왕정',     icon: '👑' },
  dictatorship:  { key: 'dictatorship',  label: '독재',     icon: '⚔️' },
  theocracy:     { key: 'theocracy',     label: '신정',     icon: '⛩️' },
  council:       { key: 'council',       label: '평의회(창작)', icon: '🛡️' }
};
export const GOVERNMENT_KEYS = Object.keys(GOVERNMENTS);

/* ── 과학 기술 12분야 / 시대 ───────────────────────────────── */
export const SCIENCE_FIELDS = [
  { id: 'agriculture',  label: '농업',     icon: '🌾' },
  { id: 'construction', label: '건축',     icon: '🏗️' },
  { id: 'medicine',     label: '의학',     icon: '⚕️' },
  { id: 'mathematics',  label: '수학',     icon: '📐' },
  { id: 'physics',      label: '물리학',   icon: '⚛️' },
  { id: 'chemistry',    label: '화학',     icon: '🧪' },
  { id: 'engineering',  label: '공학',     icon: '⚙️' },
  { id: 'transport',    label: '교통',     icon: '🚂' },
  { id: 'communication',label: '통신',     icon: '📡' },
  { id: 'computer',     label: '컴퓨터',   icon: '💻' },
  { id: 'ai',           label: '인공지능', icon: '🤖' },
  { id: 'space',        label: '우주과학', icon: '🚀' }
];

export const ERAS = [
  { key: 'ancient',       label: '고대',     min: 0 },
  { key: 'medieval',      label: '중세',     min: 15 },
  { key: 'modern',        label: '근대',     min: 30 },
  { key: 'contemporary',  label: '현대',     min: 50 },
  { key: 'information',   label: '정보시대', min: 70 },
  { key: 'space',         label: '우주시대', min: 85 }
];
export const ERA_LABELS = Object.fromEntries(ERAS.map((e) => [e.key, e.label]));

/* ── 역사 기록 유형 ────────────────────────────────────────── */
export const HISTORY_TYPES = {
  creation:     { label: '창조',       icon: '✨', color: '#f2c76a' },
  city:         { label: '도시',       icon: '🏙️', color: '#7fd1ff' },
  country:      { label: '국가',       icon: '🏳️', color: '#b8a4ff' },
  human:        { label: '인물',       icon: '👤', color: '#9be7a5' },
  religion:     { label: '종교',       icon: '🕊️', color: '#e6d5ff' },
  science:      { label: '과학',       icon: '🔬', color: '#6ee7f2' },
  war:          { label: '전쟁',       icon: '⚔️', color: '#ff7d7d' },
  diplomacy:    { label: '외교',       icon: '🤝', color: '#8fd0b0' },
  revolution:   { label: '혁명',       icon: '🔥', color: '#ffa94d' },
  disaster:     { label: '재난',       icon: '🌪️', color: '#ff9f68' },
  intervention: { label: '신의 개입',  icon: '👁️', color: '#ffd76a' },
  milestone:    { label: '이정표',     icon: '🏆', color: '#f5e08c' }
};
export const HISTORY_TYPE_KEYS = Object.keys(HISTORY_TYPES);

/* ── 한도 ───────────────────────────────────────────────────── */
export const LIMITS = {
  maxHistory: 900,
  maxSnapshots: 6,
  maxNotableHumans: 160,
  maxNotableHardCap: 400,
  maxFeatures: 240,
  maxHumansInCity: 26,
  maxBuildingsPerCity: 24,
  maxNotableBirthsPerYear: 6,
  maxCatchupDays: 370,
  maxInterpretations: 40
};

/* ── 데이터 출처 표기 (실제 vs 가상) ───────────────────────── */
export const DATA_NOTICES = {
  real: '실제 기준: 도시·국가 이름, 국기, 위경도, 대륙 윤곽, 초기 인구·정부 형태·기후(연평균 기온 참고값)는 2025~2026년 공개 자료를 단순화해 옮긴 참고값입니다. 3D 지구의 대륙 윤곽도 실제 위경도 좌표를 간이화한 것입니다.',
  sim: '절차 생성/가상: 3D 지형·바다·구름·별·야간 조명 텍스처, 경제(GDP·재정·물가 등), 군사력, 기술 수준, 종교·외교 관계, 주요 인물과 집단 인구 변화, 역사 이벤트는 게임 엔진이 실시간으로 계산·생성한 시뮬레이션 데이터입니다.',
  human: '주요 인물(개별 시뮬레이션)은 가상의 인물이며, 일반 인구는 도시·국가 단위 집단 수치로 계산됩니다.',
  note: '초기 국가 수치는 실제 통계를 참고한 [시뮬레이션 초기값]이며 시간이 지나면 엔진 계산으로 변동합니다.'
};

/* ── 인간 시뮬레이션 목록 ─────────────────────────────────── */
export const JOBS = [
  '농부', '상인', '장인', '학자', '의사', '교사', '군인', '정치인', '성직자', '예술가',
  '기술자', '노동자', '어부', '탐험가', '요리사', '음악가', '작가', '과학자', '건축가', '치료사'
];

export const PERSONALITY_TRAITS = [
  '개방성', '성실성', '외향성', '친화성', '신경성', '야망', '자비심', '호기심'
];

export const LIFE_GOALS = [
  '위대한 지도자가 되기', '부자가 되기', '진리를 탐구하기', '가족을 지키기',
  '명성을 얻기', '평화를 이루기', '예술혼을 불태우기', '신앙을 전파하기',
  '혁명을 일으키기', '세계를 탐험하기', '제자를 기르기', '역사에 이름을 남기기'
];

export const TALENTS = [
  '건축', '농업', '전투', '설득', '학문', '의술', '예술', '상업', '외교', '기도', '발명', '항해'
];

export const BELIEFS = [
  '신을 깊이 믿는다', '신을 의심한다', '운명을 믿는다', '과학을 믿는다', '자유의지를 믿는다',
  '권력을 믿는다', '평화를 믿는다', '전통을 지킨다', '신을 두려워한다', '신과 대등해지려 한다'
];

export const MEMORY_TEMPLATES = [
  '어린 시절 고향에서 평화로운 날들을 보냈다',
  '가족과 함께 계절 축제를 즐겼다',
  '힘든 가뭄을 견디며 삶의 지혜를 얻었다',
  '스승에게 학문을 배웠다',
  '첫사랑과 이별했다',
  '전쟁의 참혹함을 보았다',
  '여행 중 낯선 도시를 발견했다',
  '신의 권능을 직접 목격했다'
];

/* ── UI/기능 표기 ─────────────────────────────────────────── */
export const SPEED_HINT = '1x = 실제 1초에 게임 1시간 · 100x = 1년 약 88초';
export const WEBGPU_NOTE = 'Three.js r169 WebGL2 빌드에는 WebGPURenderer가 포함되어 있지 않아 렌더링은 WebGL2로 수행합니다.';
