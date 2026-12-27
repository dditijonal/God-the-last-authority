/*
 * GOD: THE LAST AUTHORITY v3.0.0 — WorldBox Plus Edition
 * 공용 상수: 타일 · 브러시 · 시간 · 왕국 팔레트 · 직업/특성 라벨
 * 모든 모듈이 공유하는 순수 데이터만 둡니다 (DOM/Node 양쪽에서 안전).
 */

export const APP_VERSION = '3.1.0';
export const CACHE_VERSION = 'gtla-v3.1.0';
export const SAVE_VERSION = 4;
export const MAX_CREATURES = 900;   // 성능 보호 상한 (대량 생성 시 클램프)

/* ── 맵 해상도 ── */
export const MAP_W = 168;
export const MAP_H = 105;
export const TILE_PX = 16;        // 오프스크린 지형 캔버스: 타일당 픽셀
export const TERRITORY_PX = 8;    // 오프스크린 국경 캔버스: 타일당 픽셀

/* ── 시간 ── */
export const DAYS_PER_SECOND = 15;   // 1배속에서 1초 = 15일 (1년 ≈ 24초)
export const VISUAL_DAY_SECONDS = 90; // 낮/밤 시각 연출 주기 (1배속 기준 초)
export const SIM_DT_MAX = 0.05;
export const MAX_HISTORY = 400;
export const MAX_POP_PER_KINGDOM = 80;
export const MAX_BUILDINGS_PER_KINGDOM = 60;

/* ── 저장 ── */
export const DB_NAME = 'gtla-v3-db';
export const DB_STORE = 'worlds';
export const SAVE_KEY = 'autosave';
export const AUTOSAVE_REAL_SEC = 25;

/* ── 타일 ── */
export const TILE = Object.freeze({
  DEEP: 0,
  SHALLOW: 1,
  SAND: 2,
  GRASS: 3,
  FOREST: 4,
  MOUNTAIN: 5,
  SNOW: 6,
  LAVA: 7,
  ICE: 8,
  FARM: 9
});

export const TILE_COUNT = 10;

export const TILE_INFO = Object.freeze({
  [TILE.DEEP]:     { id: 0, key: 'deep',     name: '깊은 바다', emoji: '🌊' },
  [TILE.SHALLOW]:  { id: 1, key: 'shallow',  name: '얕은 바다', emoji: '💧' },
  [TILE.SAND]:     { id: 2, key: 'sand',     name: '모래',     emoji: '🏖️' },
  [TILE.GRASS]:    { id: 3, key: 'grass',    name: '초원',     emoji: '🌿' },
  [TILE.FOREST]:   { id: 4, key: 'forest',   name: '숲',       emoji: '🌳' },
  [TILE.MOUNTAIN]: { id: 5, key: 'mountain', name: '산',       emoji: '⛰️' },
  [TILE.SNOW]:     { id: 6, key: 'snow',     name: '설산',     emoji: '🏔️' },
  [TILE.LAVA]:     { id: 7, key: 'lava',     name: '용암',     emoji: '🌋' },
  [TILE.ICE]:      { id: 8, key: 'ice',      name: '얼음',     emoji: '🧊' },
  [TILE.FARM]:     { id: 9, key: 'farm',     name: '농지',     emoji: '🌾' }
});

const WALKABLE = new Set([TILE.SAND, TILE.GRASS, TILE.FOREST, TILE.SNOW, TILE.ICE, TILE.FARM]);
const WATER = new Set([TILE.DEEP, TILE.SHALLOW]);
const FLAMMABLE = new Set([TILE.GRASS, TILE.FOREST, TILE.FARM]);

export function isWalkableTile(t) { return WALKABLE.has(t); }
export function isWaterTile(t) { return WATER.has(t); }
export function isFlammableTile(t) { return FLAMMABLE.has(t); }
export function isLandTile(t) { return t === TILE.MOUNTAIN || WALKABLE.has(t); }

/* ── 브러시 크기 ── */
export const BRUSH_SIZES = Object.freeze({
  S: { key: 'S', radius: 2, label: 'S' },
  M: { key: 'M', radius: 4, label: 'M' },
  L: { key: 'L', radius: 7, label: 'L' }
});

/* ── 브러시 카테고리 & 목록 ── */
export const BRUSH_CATEGORIES = Object.freeze([
  { id: 'terrain',  emoji: '🌍', label: '지형' },
  { id: 'life',     emoji: '🧬', label: '생명' },
  { id: 'disaster', emoji: '💥', label: '재난' },
  { id: 'civ',      emoji: '👑', label: '문명' },
  { id: 'divine',   emoji: '⚡', label: '절대권능' }
]);

export const BRUSHES = Object.freeze([
  /* 🌍 지형 (10) */
  { id: 'deep',     cat: 'terrain', emoji: '🌊', label: '깊은 바다', mode: 'paint', tile: TILE.DEEP,     cd: 50, hint: '드래그해서 깊은 바다를 칠하세요' },
  { id: 'shallow',  cat: 'terrain', emoji: '💧', label: '얕은 바다', mode: 'paint', tile: TILE.SHALLOW,  cd: 50, hint: '해안의 얕은 여울을 칠하세요' },
  { id: 'sand',     cat: 'terrain', emoji: '🏖️', label: '모래',     mode: 'paint', tile: TILE.SAND,     cd: 50, hint: '따뜻한 모래 해변' },
  { id: 'grass',    cat: 'terrain', emoji: '🌿', label: '초원',     mode: 'paint', tile: TILE.GRASS,    cd: 50, hint: '싱그러운 초원' },
  { id: 'forest',   cat: 'terrain', emoji: '🌳', label: '숲',       mode: 'paint', tile: TILE.FOREST,   cd: 50, hint: '나무가 우거진 숲' },
  { id: 'mountain', cat: 'terrain', emoji: '⛰️', label: '산',       mode: 'paint', tile: TILE.MOUNTAIN, cd: 50, hint: '험준한 산맥 (이동 불가)' },
  { id: 'snow',     cat: 'terrain', emoji: '🏔️', label: '설산',     mode: 'paint', tile: TILE.SNOW,     cd: 50, hint: '눈 덮인 설산' },
  { id: 'lava',     cat: 'terrain', emoji: '🌋', label: '용암',     mode: 'paint', tile: TILE.LAVA,     cd: 70, hint: '끓는 용암 (닿으면 소멸)' },
  { id: 'ice',      cat: 'terrain', emoji: '🧊', label: '얼음',     mode: 'paint', tile: TILE.ICE,      cd: 50, hint: '미끄러운 빙판' },
  { id: 'farm',     cat: 'terrain', emoji: '🌾', label: '농지',     mode: 'paint', tile: TILE.FARM,     cd: 50, hint: '비옥한 농토 — 작물이 자랍니다' },

  /* 🧬 생명 (9) */
  { id: 'human',    cat: 'life', emoji: '🧑', label: '인간',   mode: 'point', cd: 240, hint: '클릭: 새 왕국 건국 / 기존 마을에 합류' },
  { id: 'sheep',    cat: 'life', emoji: '🐑', label: '양',     mode: 'point', cd: 180, hint: '평화로운 양 떼를 풀어 놓으세요' },
  { id: 'wolf',     cat: 'life', emoji: '🐺', label: '늑대',   mode: 'point', cd: 180, hint: '양과 외로운 주민을 노립니다' },
  { id: 'zombie',   cat: 'life', emoji: '🧟', label: '좀비',   mode: 'point', cd: 220, hint: '물린 인간이 좀비로 감염됩니다!' },
  { id: 'dragon',   cat: 'life', emoji: '🐉', label: '드래곤', mode: 'point', cd: 700, hint: '하늘을 날며 마을과 군대를 불태웁니다' },
  { id: 'murderer', cat: 'life', emoji: '🔪', label: '살인범', mode: 'point', cd: 420, hint: '붉은 해골 — 주민을 습격하고 치안을 무너뜨립니다' },
  { id: 'hero',     cat: 'life', emoji: '🦸', label: '영웅',   mode: 'point', cd: 420, hint: '황금 망토 — 좀비·드래곤·살인범을 사냥합니다' },
  { id: 'priest',   cat: 'life', emoji: '🙏', label: '성직자', mode: 'point', cd: 300, hint: '전도와 축복으로 신앙을 높입니다' },
  { id: 'scholar',  cat: 'life', emoji: '🎓', label: '학자',   mode: 'point', cd: 300, hint: '연구로 왕국의 기술 시대를 발전시킵니다' },

  /* 💥 재난 (10) */
  { id: 'lightning',  cat: 'disaster', emoji: '⚡', label: '번개',       mode: 'point', cd: 140, hint: '드래그해서 연속 벼락을 내리세요' },
  { id: 'meteor',     cat: 'disaster', emoji: '☄️', label: '운석',       mode: 'point', cd: 480, hint: '하늘에서 사선 낙하 → 대폭발 + 분화구' },
  { id: 'nuke',       cat: 'disaster', emoji: '☢️', label: '핵폭탄',     mode: 'point', cd: 1800, drag: false, hint: '거대 버섯구름 + 방사형 충격파 + 광역 폐허' },
  { id: 'tornado',    cat: 'disaster', emoji: '🌪️', label: '토네이도',   mode: 'point', cd: 1000, drag: false, hint: '맵을 휘저으며 나무·인간·건물을 날립니다' },
  { id: 'fire',       cat: 'disaster', emoji: '🔥', label: '불',         mode: 'paint', cd: 90,  hint: '드래그해서 산불을 지르세요 (숲·집으로 번짐)' },
  { id: 'rain',       cat: 'disaster', emoji: '🌧️', label: '비/물',      mode: 'point', cd: 220, hint: '불을 끄고 농작물을 키웁니다' },
  { id: 'acid',       cat: 'disaster', emoji: '🧪', label: '역병',       mode: 'point', cd: 420, hint: '산성비·역병 안개 — 질병이 확산됩니다' },
  { id: 'blessrain',  cat: 'disaster', emoji: '✨', label: '축복 비',    mode: 'point', cd: 500, hint: '황금 별가루 — 회복·행복·불멸 부여' },
  { id: 'fireworks',  cat: 'disaster', emoji: '🎆', label: '폭죽',       mode: 'point', cd: 260, hint: '화려한 축제 불꽃놀이' },
  { id: 'earthquake', cat: 'disaster', emoji: '💢', label: '지진',       mode: 'point', cd: 900, drag: false, hint: '땅이 갈라지고 건물이 무너집니다' },

  /* 👑 문명 (5) */
  { id: 'war',        cat: 'civ', emoji: '⚔️', label: '전쟁 선포',   mode: 'diplomacy', cd: 300, hint: '왕국 두 곳을 차례로 클릭 → 전쟁!' },
  { id: 'peace',      cat: 'civ', emoji: '🕊️', label: '평화 협정',   mode: 'diplomacy', cd: 300, hint: '왕국 두 곳을 차례로 클릭 → 화해' },
  { id: 'alliance',   cat: 'civ', emoji: '🤝', label: '동맹',        mode: 'diplomacy', cd: 300, hint: '왕국 두 곳을 차례로 클릭 → 동맹' },
  { id: 'revolution', cat: 'civ', emoji: '✊', label: '혁명',        mode: 'point', cd: 600, hint: '클릭: 왕이 물러나고 인구가 폭발합니다' },
  { id: 'techup',     cat: 'civ', emoji: '🏛️', label: '시대 업',     mode: 'point', cd: 500, hint: '클릭: 기적의 시대 발전 (기술 레벨↑)' }
,

  /* 🧬 새 종족 (3) — life 카테고리에 추가 */
  { id: 'elf',      cat: 'life', emoji: '🧝', label: '엘프',   mode: 'point', cd: 240, hint: '숲의 종족 — 빠르고 활을 쏘며 200년을 산다' },
  { id: 'orc',      cat: 'life', emoji: '👹', label: '오크',   mode: 'point', cd: 240, hint: '전쟁광 종족 — 체력·공격력이 강하다' },
  { id: 'dwarf',    cat: 'life', emoji: '🧔', label: '드워프', mode: 'point', cd: 240, hint: '산의 종족 — 단단한 방어와 광산·목재 달인' },

  /* 🐉 보스·괴수 (6) */
  { id: 'skeleton', cat: 'life', emoji: '💀', label: '해골 군단', mode: 'point', cd: 300, hint: '언데드 군단 — 주민을 공격한다' },
  { id: 'demon',    cat: 'life', emoji: '😈', label: '악마',     mode: 'point', cd: 520, hint: '화염 근접 공격 + 불 확산 — 영웅·천사와 적대' },
  { id: 'golem',    cat: 'life', emoji: '🗿', label: '거대 골렘', mode: 'point', cd: 620, hint: '느리지만 압도적 체력·범위 강타' },
  { id: 'angel',    cat: 'life', emoji: '😇', label: '천사',     mode: 'point', cd: 520, hint: '하늘 수호자 — 주민 치유 + 악마·좀비·드래곤·살인범 토벌' },
  { id: 'kraken',   cat: 'life', emoji: '🐙', label: '크라켄',   mode: 'point', cd: 800, hint: '바다 전용 거대 괴수 — 배와 해안 마을을 습격' },
  { id: 'ufo',      cat: 'life', emoji: '🛸', label: 'UFO',      mode: 'point', cd: 800, hint: '하늘 비행 — 광선으로 생물을 납치하거나 레이저 발사' },

  /* 🌀 광기 재난 & 신의 장난감 (7) */
  { id: 'blackhole',    cat: 'disaster', emoji: '🕳️', label: '블랙홀',   mode: 'point', cd: 2400, drag: false, hint: '주변 생물·나무·건물을 빨아들이고 지형을 붕괴시킨다' },
  { id: 'tsar',         cat: 'disaster', emoji: '💥', label: '차르 봄바', mode: 'point', cd: 3000, drag: false, hint: '핵보다 거대한 초거대 버섯구름 + 다중 충격파' },
  { id: 'meteorshower', cat: 'disaster', emoji: '🌠', label: '유성우',   mode: 'point', cd: 1600, drag: false, hint: '3~4초 동안 운석 6~10개가 연달아 낙하' },
  { id: 'tsunami',      cat: 'disaster', emoji: '🌊', label: '쓰나미',   mode: 'point', cd: 1600, drag: false, hint: '해안에서 거대 파도가 밀고 지나간다' },
  { id: 'volcano',      cat: 'disaster', emoji: '🌋', label: '화산 폭발', mode: 'point', cd: 1500, drag: false, hint: '클릭 지점에 화산 분화구 + 용암류' },
  { id: 'goldrain',     cat: 'disaster', emoji: '🪙', label: '금 비',     mode: 'point', cd: 900, hint: '황금 동전이 쏟아져 주민 재산·왕국 금화가 폭증' },
  { id: 'grab',         cat: 'disaster', emoji: '🤏', label: '집어 던지기', mode: 'point', cd: 0, drag: false, hint: '생물을 눌러 끌어올린 뒤 떼는 방향으로 던진다 (바다에 빠뜨리기 가능)' },

  /* ⚡ 절대 권능 (10) */
  { id: 'titan',          cat: 'divine', emoji: '🗿', label: '거대화',   mode: 'point', cd: 160, hint: '클릭한 생물을 2.2배 거인으로 — 체력·공격력 대폭 상승' },
  { id: 'tiny',           cat: 'divine', emoji: '🐜', label: '소인화',   mode: 'point', cd: 160, hint: '클릭한 생물을 0.6배 소인으로' },
  { id: 'clone',          cat: 'divine', emoji: '🧬', label: '복제',     mode: 'point', cd: 300, hint: '클릭한 생물을 능력치·종족·특성 그대로 3마리 복제' },
  { id: 'foundCity',      cat: 'divine', emoji: '🏙️', label: '왕국 건설', mode: 'point', cd: 600, hint: '클릭 한 번으로 시청+집+농장+성벽+탑+주민 12명+왕까지 즉시 완성' },
  { id: 'purifyAll',      cat: 'divine', emoji: '💧', label: '전체 정화', mode: 'point', cd: 600, hint: '전 맵의 역병·불·저주·좀비 감염 해제 + 전원 체력 100%' },
  { id: 'smiteMonsters',  cat: 'divine', emoji: '☀️', label: '괴물 소멸', mode: 'point', cd: 900, hint: '좀비·해골·악마·드래곤·크라켄·UFO·살인범을 하늘 빛기둥으로 소멸' },
  { id: 'goldenAgeAll',   cat: 'divine', emoji: '🌟', label: '황금 시대', mode: 'point', cd: 1200, hint: '모든 왕국 기술 시대 MAX + 금화·행복·신앙 폭증' },
  { id: 'convertFaction', cat: 'divine', emoji: '🔄', label: '종족 이적', mode: 'point', cd: 200, hint: '클릭한 생물을 가까운 다른 왕국(종족)에 편입' },
  { id: 'snapshot',       cat: 'divine', emoji: '📸', label: '스냅샷',   mode: 'point', cd: 400, hint: '지금 세계를 빠른 되돌리기 슬롯(3개)에 저장' },
  { id: 'rewind',         cat: 'divine', emoji: '⏪', label: '되돌리기', mode: 'point', cd: 400, hint: '가장 최근 스냅샷 시점으로 세계를 즉시 복원' }
]);

export const BRUSH_BY_ID = Object.freeze(
  BRUSHES.reduce((acc, b) => { acc[b.id] = b; return acc; }, {})
);

/* ── 왕국 색 팔레트 (12색) ── */
export const KINGDOM_PALETTE = Object.freeze([
  { name: '로열 블루',   main: '#3f7cff', light: '#8fb4ff', dark: '#234a9e' },
  { name: '크림슨',      main: '#e5484d', light: '#ff9497', dark: '#8d1f24' },
  { name: '에메랄드',    main: '#2fa66a', light: '#82d9a8', dark: '#16623d' },
  { name: '바이올렛',    main: '#8b5cf6', light: '#c3a6ff', dark: '#4f2d9e' },
  { name: '앰버',        main: '#e69a1f', light: '#ffd27a', dark: '#8a5a08' },
  { name: '틸',          main: '#14a3b8', light: '#76dbe8', dark: '#075b68' },
  { name: '로즈',        main: '#e0559c', light: '#ff9fce', dark: '#8a2059' },
  { name: '라임',        main: '#7cb342', light: '#b5e07d', dark: '#41661b' },
  { name: '코랄',        main: '#ff7a59', light: '#ffb7a3', dark: '#9e3a20' },
  { name: '인디고',      main: '#5566d6', light: '#9da8ff', dark: '#26317f' },
  { name: '골드',        main: '#c9a227', light: '#f4dd82', dark: '#775c0b' },
  { name: '스카이',      main: '#38a3e0', light: '#8ed3ff', dark: '#125f8d' }
]);

/* ── 직업 / 역할 ── */
export const JOB_LABELS = Object.freeze({
  child: '어린이',
  citizen: '시민',
  farmer: '농부',
  woodcutter: '벌목꾼',
  builder: '건축가',
  merchant: '상인',
  soldier: '병사',
  guard: '경비병',
  king: '왕',
  hero: '영웅',
  priest: '사제',
  scholar: '학자',
  murderer: '살인범',
  zombie: '좀비'
});

export const ROLE_LABELS = Object.freeze({
  citizen: '시민',
  king: '왕',
  soldier: '병사',
  guard: '경비병',
  hero: '영웅',
  priest: '사제',
  scholar: '학자',
  murderer: '살인범',
  zombie: '좀비'
});

export const KIND_LABELS = Object.freeze({
  human: '인간',
  sheep: '양',
  wolf: '늑대',
  zombie: '좀비',
  dragon: '드래곤',
  skeleton: '해골', demon: '악마', golem: '골렘', angel: '천사', kraken: '크라켄', ufo: 'UFO'
});

/* ── 문명 종족 (인간 외 3종) ── */
export const SPECIES = Object.freeze({
  human: { id: 'human', name: '인간', emoji: '🧑', hpMul: 1.0, speedMul: 1.0, dmgMul: 1.0, defMul: 1.0, lifespan: 0, roof: null,
    desc: '균형 잡힌 종족 — 어디든 적응한다', skin: ['#f3cba7', '#e8b98e', '#d6a273', '#f7d7b8', '#c98f63'] },
  elf: { id: 'elf', name: '엘프', emoji: '🧝', hpMul: 0.9, speedMul: 1.18, dmgMul: 1.1, defMul: 1.0, lifespan: 70, roof: '#35c98a',
    desc: '숲의 종족 — 빠르고 활을 쏘며 200년을 산다', skin: ['#f6e3d0', '#f0d6bd', '#e9d0c4', '#f8e8da'] },
  orc: { id: 'orc', name: '오크', emoji: '👹', hpMul: 1.45, speedMul: 0.94, dmgMul: 1.4, defMul: 1.0, lifespan: -8, roof: '#8b3a2a',
    desc: '전쟁광 종족 — 체력·공격력이 강하다', skin: ['#7ba05b', '#6d9450', '#86ab66'] },
  dwarf: { id: 'dwarf', name: '드워프', emoji: '🧔', hpMul: 1.25, speedMul: 0.9, dmgMul: 1.1, defMul: 0.72, lifespan: 20, roof: '#b06a2c',
    desc: '산의 종족 — 단단한 방어와 광산·목재 달인', skin: ['#e8b48f', '#d9a179', '#f0c09b'] }
});
export const SPECIES_KEYS = Object.freeze(['human', 'elf', 'orc', 'dwarf']);

/* ── 보스·괴수 목록 ── */
export const MONSTER_KINDS = Object.freeze(['zombie', 'skeleton', 'demon', 'dragon', 'kraken', 'ufo', 'murderer']);
export const FLYING_KINDS = Object.freeze(['dragon', 'angel', 'ufo']);

/* ── 세계 법칙 스위치 ── */
export const LAWS = Object.freeze([
  { id: 'peaceWorld',       emoji: '🕊️', name: '전쟁 금지',     desc: '모든 왕국이 서로 전쟁을 선포하지 않습니다.' },
  { id: 'allImmortal',      emoji: '♾️', name: '모두 불멸',     desc: '모든 생물이 자연사·일반 피해로 죽지 않습니다 (핵·차르·블랙홀·괴물 소멸은 예외).' },
  { id: 'noHunger',         emoji: '🍞', name: '무한 식량',     desc: '식량이 마르지 않아 굶주림이 사라집니다.' },
  { id: 'infiniteResources',emoji: '💎', name: '무한 자원',     desc: '왕국의 목재·금화·식량이 항상 가득합니다.' },
  { id: 'autoDisasters',    emoji: '🌪️', name: '자연 재난 자동', desc: '자연 재난과 세계 사건이 무작위로 일어납니다.' },
  { id: 'friendlyMonsters', emoji: '🕊️', name: '괴수 온순화',   desc: '좀비·악마·드래곤·살인범 등이 먼저 공격하지 않습니다.' },
  { id: 'turboGrowth',      emoji: '⚡', name: '초고속 성장',   desc: '출산·건설·연구 속도가 2배가 됩니다.' }
]);
export const DEFAULT_LAWS = Object.freeze({
  peaceWorld: false, allImmortal: false, noHunger: false, infiniteResources: false,
  autoDisasters: true, friendlyMonsters: false, turboGrowth: false
});

/* ── 신의 레벨·칭호 (빙의 RPG) ── */
export const RPG_TITLES = Object.freeze([
  { min: 1, title: '시민' }, { min: 3, title: '전사' }, { min: 6, title: '영웅' }, { min: 10, title: '전설' }
]);
export const RPG_WEAPONS = Object.freeze({
  staff: { id: 'staff', emoji: '🪄', name: '마법지팡이', damage: 26, speed: 22, aoe: 2.4, cooldown: 0.55 },
  sword: { id: 'sword', emoji: '🗡️', name: '철검', damage: 22, speed: 0, cooldown: 0.42, range: 1.5 },
  gun:   { id: 'gun',   emoji: '🔫', name: '총',   damage: 46, speed: 48, cooldown: 0.34 },
  fist:  { id: 'fist',  emoji: '👊', name: '맨손', damage: 9, speed: 0, cooldown: 0.5, range: 1.15 }
});

export const PERSONALITY_TRAITS = Object.freeze([
  '용감한', '지혜로운', '친절한', '교활한', '근면한', '낙천적인',
  '외향적인', '내성적인', '예술가', '탐험가', '사나운', '온화한'
]);

export const GOVERNMENTS = Object.freeze(['군주제', '공화제', '신권정치', '군사정권', '입헌군주제']);

export const ERA_NAMES = Object.freeze([
  '석기 시대', '청동기 시대', '철기 시대', '중세', '르네상스', '산업 혁명', '현대', '우주 시대'
]);

/* ── 외교 ── */
export const WAR_THRESHOLD = -50;
export const ALLIANCE_THRESHOLD = 60;

/* ── 생물 기본 능력치 ── */
export const CREATURE_BASE = Object.freeze({
  human:  { hp: 60,  speed: 2.15, radius: 0.34 },
  zombie: { hp: 48,  speed: 1.55, radius: 0.34 },
  sheep:  { hp: 26,  speed: 1.15, radius: 0.30 },
  wolf:   { hp: 60,  speed: 2.55, radius: 0.32 },
  dragon: { hp: 320, speed: 2.75, radius: 0.80 },
  skeleton: { hp: 90,  speed: 1.85, radius: 0.34 },
  demon:    { hp: 260, speed: 2.05, radius: 0.55 },
  golem:    { hp: 700, speed: 0.85, radius: 0.80 },
  angel:    { hp: 340, speed: 2.65, radius: 0.50 },
  kraken:   { hp: 900, speed: 1.35, radius: 1.30 },
  ufo:      { hp: 280, speed: 2.35, radius: 0.70 }
});

/* ── 소리 이름 (AudioEngine 이 합성) ── */
export const SFX_NAMES = Object.freeze([
  'click', 'thunder', 'meteor', 'nuke', 'explosion', 'gun', 'pop', 'chime',
  'quake', 'fire', 'rain', 'roar', 'bite', 'sword', 'arrow', 'coin', 'click2'
]);

/* ── 시나리오 & 가이드 탭 ── */
export const GUIDE_TABS = Object.freeze([
  { id: 'start', emoji: '🚀', label: '10초 시작법' },
  { id: 'play',  emoji: '🎮', label: '추천 노는 법' },
  { id: 'cheat', emoji: '📝', label: '명령어 치트시트' }
]);

export const SCENARIOS = Object.freeze([
  {
    id: 'war', emoji: '⚔️', title: '세계대전',
    desc: '모든 왕국이 서로 전쟁을 선포하고 군사들이 칼과 화살로 맞붙습니다.'
  },
  {
    id: 'zombie', emoji: '🧟', title: '좀비 아포칼립스',
    desc: '왕국 변두리에 좀비 35마리가 출몰 — 물린 주민이 좀비로 감염됩니다.'
  },
  {
    id: 'dragon', emoji: '🐉', title: '드래곤 레이드',
    desc: '하늘에서 드래곤 3마리가 내려와 마을과 군대를 불태웁니다.'
  },
  {
    id: 'reconcile', emoji: '🕊️', title: '원수 → 화해',
    desc: '두 왕국을 원수 관계로 만든 뒤 평화 협정 브러시로 화해시켜 보세요.'
  },
  {
    id: 'life', emoji: '🎭', title: '직접 조종 인생극장',
    desc: '한 주민의 몸에 빙의해 직접 걸어 다니며 일하고, 싸우고, 가정을 꾸립니다.'
  }
]);

export const COMMAND_CHEATSHEET = Object.freeze([
  { group: '👥 인구·생성', items: ['인구 50명 생성', '인구 100명', '사람 30명', '인구 2배', '인구 절반', '엘프 20명', '오크 10', '드워프 5', '해골 30', '악마 5', '천사 5', '골렘 3', '크라켄 2', 'UFO 2'] },
  { group: '⚡ 절대 권능', items: ['거대화', '소인화', '복제', '클론 5', '왕국 세워', '도시 만들어', '전체 치유', '괴물 다 없애', '황금 시대', '스냅샷 저장', '되돌려'] },
  { group: '⚖️ 세계 법칙', items: ['전쟁 금지', '모두 불멸', '무한 자원', '무한 식량', '괴물 온순화', '초고속 성장', '자동 재난 꺼'] },
  { group: '✏️ 이름', items: ['이름 홍길동으로 바꿔', '용맹이라는 인간 생성', '드래곤 이그니스 소환'] },
  { group: '💥 재난', items: ['서울에 운석', '좀비 50', '드래곤 3마리', '핵폭탄', '차르 봄바', '블랙홀', '유성우', '쓰나미', '화산 폭발', '금 비', '토네이도', '번개 5', '지진', '산불', '역병', '폭죽', '축복 비'] },
  { group: '🌍 날씨·시간', items: ['비 내려', '눈 내려', '시간 멈춰', '다시 시작', '3배속', '8배속'] },
  { group: '🧬 생명·권능', items: ['살인범 등장', '영웅 등장', '성직자 3', '학자 3', '모두 축복', '모두 저주', '부자 만들어', '결혼시켜', '아이 낳아', '오로라', '달 색 변경'] },
  { group: '👑 문명·외교', items: ['세계대전', '평화', '전쟁', '동맹', '혁명', '시대 업'] },
  { group: '🗺️ 세계', items: ['초기화', '새 맵 군도', '새 맵 대륙', '새 맵 화산', '새 맵 설원'] }
]);

export const KEYBOARD_HELP = Object.freeze([
  ['Space', '일시정지 / 재개'],
  ['1 · 3 · 8', '배속 1x / 3x / 8x (0 = 정지)'],
  ['Enter', '신의 말씀 입력창 포커스'],
  ['H 또는 ?', '플레이 가이드 열기 / 닫기'],
  ['W A S D', '카메라 이동 (빙의 중에는 캐릭터 이동)'],
  ['F', '빙의 중 무기 공격'],
  ['R', '빙의 중 무기 교체 (맨손→철검→총→마법지팡이)'],
  ['Esc', '모달 닫기 · 빙의 종료'],
  ['Q', '👆 선택/이동 도구로 전환']
]);
