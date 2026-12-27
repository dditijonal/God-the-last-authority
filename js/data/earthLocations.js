/*
 * GOD: THE LAST AUTHORITY — 지구 지리 데이터
 * ─────────────────────────────────────────────────────────────
 * [실제 기준]
 *  - CONTINENT_OUTLINES: 실제 위도·경도를 간이화한 대륙 윤곽 폴리곤(경도 lon, 위도 lat 순서).
 *  - INITIAL_NATIONS: 실제 국가명·국기 이모지·수도·도시 위경도·대륙/문화권·기후 참고값.
 *    인구·GDP·군사력·기술 수준 등 수치는 2025~2026년 공개 통계를 단순화한 [시뮬레이션 초기값]입니다.
 * [절차 생성/가상]
 *  - 지구 텍스처(지형·생물군계·구름·야간 조명), 별, 창조된 도시·국가·지형, 모든 시뮬레이션 변화는
 *    엔진이 실시간으로 생성/계산합니다.
 */

export const EARTH_RADIUS_KM = 6371;

/* 간이화한 실제 대륙·섬 윤곽 (경도, 위도) */
export const CONTINENT_OUTLINES = [
  {
    name: '북아메리카',
    points: [
      [-168, 65], [-160, 71], [-140, 70], [-125, 70], [-110, 68], [-95, 70], [-80, 73], [-65, 60],
      [-60, 55], [-55, 50], [-65, 45], [-70, 42], [-75, 35], [-81, 31], [-80, 25], [-84, 30],
      [-90, 29], [-97, 26], [-97, 20], [-92, 18], [-88, 21], [-83, 10], [-78, 9], [-83, 8],
      [-88, 13], [-95, 16], [-105, 20], [-110, 24], [-115, 30], [-124, 40], [-124, 48],
      [-135, 58], [-150, 60], [-165, 55]
    ]
  },
  {
    name: '남아메리카',
    points: [
      [-81, 10], [-75, 11], [-65, 10], [-60, 5], [-52, 5], [-44, -2], [-38, -5], [-35, -8],
      [-39, -15], [-48, -25], [-53, -34], [-58, -38], [-62, -40], [-65, -45], [-68, -52],
      [-74, -54], [-72, -45], [-73, -35], [-71, -25], [-70, -18], [-77, -10], [-81, -4]
    ]
  },
  {
    name: '아프리카',
    points: [
      [-17, 15], [-16, 22], [-10, 31], [0, 36], [10, 37], [11, 33], [20, 32], [30, 31],
      [34, 27], [38, 18], [43, 12], [51, 11], [48, 2], [42, -3], [40, -10], [35, -18],
      [33, -25], [27, -33], [20, -35], [17, -30], [12, -18], [9, -2], [9, 4], [0, 5],
      [-8, 4], [-13, 10]
    ]
  },
  {
    name: '유라시아',
    points: [
      [-9, 37], [-9, 43], [-2, 43], [0, 49], [4, 51], [8, 54], [8, 57], [5, 58], [5, 62],
      [12, 68], [25, 71], [40, 68], [55, 70], [70, 73], [90, 75], [110, 74], [130, 73], [160, 70],
      [180, 66], [180, 62], [170, 60], [160, 60], [155, 55], [140, 55], [135, 42], [130, 35],
      [127, 35], [126, 38], [122, 40], [120, 36], [122, 31], [118, 24], [110, 20], [105, 10],
      [100, 3], [103, 1], [100, 6], [98, 15], [92, 22], [88, 22], [80, 15], [77, 8], [72, 20],
      [67, 25], [60, 25], [57, 20], [50, 15], [45, 12], [43, 12], [38, 18], [34, 27], [36, 36],
      [30, 40], [27, 40], [24, 38], [23, 36], [20, 40], [14, 40], [12, 44], [16, 45], [10, 44],
      [7, 44], [3, 42], [-5, 36]
    ]
  },
  {
    name: '한반도',
    points: [[124.5, 38], [125.5, 35], [127.5, 34.2], [129.3, 35.2], [129.5, 37.5], [128.5, 39.2], [126.5, 38.5]]
  },
  {
    name: '일본',
    points: [[130, 31], [132, 34], [137, 35], [140, 36], [142, 40], [141, 45], [145, 44], [139, 40], [136, 37], [132, 33]]
  },
  {
    name: '영국',
    points: [[-5, 50], [-3, 54], [-2, 58], [-5, 58], [-6, 55]]
  },
  {
    name: '아일랜드',
    points: [[-10, 52], [-9, 55], [-6, 55], [-6, 52]]
  },
  {
    name: '아이슬란드',
    points: [[-24, 64], [-14, 66], [-14, 64], [-22, 63]]
  },
  {
    name: '그린란드',
    points: [[-45, 60], [-52, 64], [-55, 70], [-50, 78], [-30, 83], [-20, 76], [-25, 70], [-40, 65]]
  },
  {
    name: '호주',
    points: [
      [114, -22], [113, -26], [115, -34], [119, -34], [125, -32], [131, -31], [137, -35],
      [140, -38], [146, -39], [150, -37], [153, -28], [153, -25], [146, -19], [142, -11],
      [136, -12], [130, -12], [126, -14], [122, -17]
    ]
  },
  {
    name: '뉴질랜드',
    points: [[173, -35], [175, -37], [178, -38], [174, -41], [170, -44], [167, -46], [170, -43], [172, -40]]
  },
  {
    name: '마다가스카르',
    points: [[44, -25], [47, -15], [50, -14], [49, -22], [45, -25]]
  },
  {
    name: '수마트라',
    points: [[95, 5], [100, 0], [104, -6], [101, -3], [97, 3]]
  },
  {
    name: '자바',
    points: [[105, -6], [114, -8], [110, -7]]
  },
  {
    name: '보르네오',
    points: [[109, 1], [117, 4], [119, -3], [110, -4]]
  },
  {
    name: '뉴기니',
    points: [[131, -2], [141, -3], [150, -9], [143, -9], [135, -5]]
  },
  {
    name: '필리핀',
    points: [[120, 18], [122, 14], [126, 10], [124, 6], [120, 12]]
  },
  {
    name: '남극',
    points: [[-180, -72], [-140, -74], [-100, -72], [-60, -68], [-20, -70], [20, -70], [60, -68], [100, -68], [140, -70], [180, -72], [180, -90], [-180, -90]]
  }
];

/* 야간 도시 조명 힌트 (실제 주요 도시 위경도, 가중치 0~1) — 텍스처 절차 생성에 사용 */
export const CITY_LIGHT_HINTS = [
  [37.57, 126.98, 1], [35.68, 139.65, 1], [34.69, 135.5, 0.7], [39.9, 116.4, 1], [31.23, 121.47, 1],
  [22.32, 114.17, 0.9], [23.13, 113.26, 0.8], [25.03, 121.57, 0.7], [13.75, 100.5, 0.8],
  [1.35, 103.82, 0.8], [-6.2, 106.85, 0.8], [14.6, 120.98, 0.7], [28.61, 77.21, 0.9],
  [19.08, 72.88, 0.9], [12.97, 77.59, 0.7], [22.57, 88.36, 0.7], [24.86, 67.0, 0.6],
  [35.69, 51.39, 0.6], [41.01, 28.98, 0.8], [55.76, 37.62, 0.9], [59.93, 30.34, 0.6],
  [52.23, 21.01, 0.6], [48.21, 16.37, 0.6], [41.9, 12.5, 0.7], [45.46, 9.19, 0.7],
  [40.42, -3.7, 0.8], [41.39, 2.17, 0.6], [48.86, 2.35, 1], [51.51, -0.13, 1],
  [53.48, -2.24, 0.6], [52.52, 13.4, 0.9], [48.14, 11.58, 0.6], [52.37, 4.9, 0.7],
  [50.85, 4.35, 0.5], [47.38, 8.54, 0.5], [59.33, 18.07, 0.5], [59.91, 10.75, 0.4],
  [37.98, 23.73, 0.5], [30.04, 31.24, 0.9], [31.2, 29.92, 0.5], [6.52, 3.38, 0.6],
  [-1.29, 36.82, 0.5], [-26.2, 28.05, 0.7], [-33.92, 18.42, 0.5], [24.71, 46.68, 0.6],
  [25.2, 55.27, 0.7], [40.71, -74.01, 1], [42.36, -71.06, 0.6], [38.9, -77.04, 0.7],
  [41.88, -87.63, 0.8], [33.75, -84.39, 0.6], [25.76, -80.19, 0.6], [43.65, -79.38, 0.6],
  [45.5, -73.57, 0.5], [34.05, -118.24, 1], [37.77, -122.42, 0.7], [47.61, -122.33, 0.5],
  [29.76, -95.37, 0.6], [32.78, -96.8, 0.6], [19.43, -99.13, 0.8], [-23.55, -46.63, 0.9],
  [-22.91, -43.17, 0.7], [-34.6, -58.38, 0.8], [-33.45, -70.67, 0.5], [-12.05, -77.04, 0.5],
  [4.71, -74.07, 0.5], [-33.87, 151.21, 0.7], [-37.81, 144.96, 0.6], [-27.47, 153.03, 0.4],
  [-31.95, 115.86, 0.4], [-36.85, 174.76, 0.4], [21.31, -157.86, 0.3]
];

/* 실제 기준 초기 국가·도시 데이터 (수치는 단순화한 시뮬레이션 초기값) */
export const INITIAL_NATIONS = [
  {
    id: 'kor', name: '대한민국', flag: '🇰🇷', color: '#4f8cff', region: 'korean', continent: '아시아',
    government: 'democracy', currency: 'KRW', population: 51700000,
    gdp: 1870, taxRate: 0.22, industry: 92, agriculture: 30, resources: 28, unemployment: 0.028, inflation: 0.021, gini: 0.31,
    military: 72, techLevel: 88, culture: '한류·유교 문화', religionName: '개신교·불교·무교', devotion: 38,
    cities: [{ name: '서울', lat: 37.5665, lon: 126.978, population: 9400000, baseTemp: 12.5, biome: 'temperate', buildings: 20 }]
  },
  {
    id: 'jpn', name: '일본', flag: '🇯🇵', color: '#ff6f7d', region: 'japanese', continent: '아시아',
    government: 'monarchy', currency: 'JPY', population: 123300000,
    gdp: 4210, taxRate: 0.21, industry: 94, agriculture: 28, resources: 18, unemployment: 0.025, inflation: 0.024, gini: 0.33,
    military: 62, techLevel: 90, culture: '신도·불교·애니메이션 문화', religionName: '신도·불교', devotion: 35,
    cities: [{ name: '도쿄', lat: 35.6762, lon: 139.6503, population: 14100000, baseTemp: 16.0, biome: 'temperate', buildings: 22 }]
  },
  {
    id: 'chn', name: '중국', flag: '🇨🇳', color: '#ffb347', region: 'chinese', continent: '아시아',
    government: 'republic', currency: 'CNY', population: 1410000000,
    gdp: 18300, taxRate: 0.20, industry: 96, agriculture: 48, resources: 70, unemployment: 0.051, inflation: 0.016, gini: 0.39,
    military: 88, techLevel: 82, culture: '유교·도교·한자 문화', religionName: '불교·도교·유교', devotion: 30,
    cities: [{ name: '베이징', lat: 39.9042, lon: 116.4074, population: 21900000, baseTemp: 13.0, biome: 'temperate', buildings: 22 }]
  },
  {
    id: 'sgp', name: '싱가포르', flag: '🇸🇬', color: '#ff5c5c', region: 'malay', continent: '아시아',
    government: 'republic', currency: 'SGD', population: 6000000,
    gdp: 530, taxRate: 0.18, industry: 88, agriculture: 4, resources: 10, unemployment: 0.021, inflation: 0.025, gini: 0.37,
    military: 46, techLevel: 92, culture: '다문화 해양 무역 문화', religionName: '불교·이슬람·기독교', devotion: 44,
    cities: [{ name: '싱가포르', lat: 1.3521, lon: 103.8198, population: 5900000, baseTemp: 27.5, biome: 'tropical', buildings: 20 }]
  },
  {
    id: 'gbr', name: '영국', flag: '🇬🇧', color: '#7a8cff', region: 'english', continent: '유럽',
    government: 'monarchy', currency: 'GBP', population: 68300000,
    gdp: 3350, taxRate: 0.25, industry: 78, agriculture: 35, resources: 40, unemployment: 0.043, inflation: 0.028, gini: 0.35,
    military: 72, techLevel: 86, culture: '의회민주주의·문학·음악', religionName: '기독교(성공회)', devotion: 32,
    cities: [{ name: '런던', lat: 51.5074, lon: -0.1278, population: 9000000, baseTemp: 11.5, biome: 'temperate', buildings: 21 }]
  },
  {
    id: 'fra', name: '프랑스', flag: '🇫🇷', color: '#5b8def', region: 'french', continent: '유럽',
    government: 'republic', currency: 'EUR', population: 68200000,
    gdp: 3050, taxRate: 0.27, industry: 76, agriculture: 52, resources: 30, unemployment: 0.072, inflation: 0.022, gini: 0.32,
    military: 70, techLevel: 85, culture: '예술·철학·미식', religionName: '가톨릭·무종교', devotion: 28,
    cities: [{ name: '파리', lat: 48.8566, lon: 2.3522, population: 2200000, baseTemp: 12.5, biome: 'temperate', buildings: 21 }]
  },
  {
    id: 'deu', name: '독일', flag: '🇩🇪', color: '#f2c94c', region: 'german', continent: '유럽',
    government: 'republic', currency: 'EUR', population: 84500000,
    gdp: 4450, taxRate: 0.26, industry: 95, agriculture: 38, resources: 26, unemployment: 0.035, inflation: 0.022, gini: 0.30,
    military: 58, techLevel: 89, culture: '공학·음악·철학', religionName: '개신교·가톨릭', devotion: 30,
    cities: [{ name: '베를린', lat: 52.52, lon: 13.405, population: 3700000, baseTemp: 10.0, biome: 'temperate', buildings: 20 }]
  },
  {
    id: 'usa', name: '미국', flag: '🇺🇸', color: '#5aa9ff', region: 'english', continent: '북아메리카',
    government: 'democracy', currency: 'USD', population: 335000000,
    gdp: 27000, taxRate: 0.19, industry: 90, agriculture: 60, resources: 75, unemployment: 0.041, inflation: 0.029, gini: 0.41,
    military: 96, techLevel: 94, culture: '다문화·대중문화·혁신', religionName: '기독교·무종교', devotion: 45,
    cities: [
      { name: '뉴욕', lat: 40.7128, lon: -74.006, population: 8300000, baseTemp: 12.5, biome: 'temperate', buildings: 22 },
      { name: '로스앤젤레스', lat: 34.0522, lon: -118.2437, population: 3900000, baseTemp: 18.5, biome: 'mediterranean', buildings: 19 }
    ]
  },
  {
    id: 'bra', name: '브라질', flag: '🇧🇷', color: '#4fbf7a', region: 'portuguese', continent: '남아메리카',
    government: 'democracy', currency: 'BRL', population: 216000000,
    gdp: 2170, taxRate: 0.24, industry: 62, agriculture: 82, resources: 90, unemployment: 0.078, inflation: 0.045, gini: 0.49,
    military: 52, techLevel: 68, culture: '삼바·축구·열대 문화', religionName: '가톨릭·개신교', devotion: 58,
    cities: [{ name: '상파울루', lat: -23.5505, lon: -46.6333, population: 12300000, baseTemp: 19.5, biome: 'tropical', buildings: 18 }]
  },
  {
    id: 'egy', name: '이집트', flag: '🇪🇬', color: '#e0b84c', region: 'arabic', continent: '아프리카',
    government: 'republic', currency: 'EGP', population: 112000000,
    gdp: 400, taxRate: 0.22, industry: 48, agriculture: 55, resources: 45, unemployment: 0.071, inflation: 0.12, gini: 0.32,
    military: 56, techLevel: 55, culture: '고대 문명·이슬람 문화', religionName: '이슬람(수니파)', devotion: 72,
    cities: [{ name: '카이로', lat: 30.0444, lon: 31.2357, population: 10200000, baseTemp: 22.0, biome: 'desert', buildings: 17 }]
  },
  {
    id: 'aus', name: '호주', flag: '🇦🇺', color: '#6fd3c7', region: 'english', continent: '오세아니아',
    government: 'democracy', currency: 'AUD', population: 26500000,
    gdp: 1750, taxRate: 0.24, industry: 76, agriculture: 58, resources: 88, unemployment: 0.037, inflation: 0.031, gini: 0.33,
    military: 46, techLevel: 87, culture: '해양·다문화·스포츠', religionName: '기독교·무종교', devotion: 30,
    cities: [{ name: '시드니', lat: -33.8688, lon: 151.2093, population: 5300000, baseTemp: 18.0, biome: 'temperate', buildings: 19 }]
  },
  {
    id: 'ind', name: '인도', flag: '🇮🇳', color: '#ff9a4d', region: 'hindi', continent: '아시아',
    government: 'democracy', currency: 'INR', population: 1430000000,
    gdp: 3730, taxRate: 0.21, industry: 70, agriculture: 66, resources: 60, unemployment: 0.076, inflation: 0.048, gini: 0.42,
    military: 86, techLevel: 76, culture: '다양한 언어·축제·명상 문화', religionName: '힌두교·이슬람·불교', devotion: 76,
    cities: [{ name: '뉴델리', lat: 28.6139, lon: 77.209, population: 16800000, baseTemp: 25.0, biome: 'tropical', buildings: 18 }]
  },
  {
    id: 'rus', name: '러시아', flag: '🇷🇺', color: '#8ea0ff', region: 'russian', continent: '유라시아',
    government: 'republic', currency: 'RUB', population: 144000000,
    gdp: 2020, taxRate: 0.20, industry: 80, agriculture: 44, resources: 98, unemployment: 0.032, inflation: 0.074, gini: 0.36,
    military: 92, techLevel: 80, culture: '문학·발레·광활한 영토', religionName: '러시아 정교회', devotion: 48,
    cities: [{ name: '모스크바', lat: 55.7558, lon: 37.6173, population: 12600000, baseTemp: 6.0, biome: 'boreal', buildings: 19 }]
  },
  {
    id: 'can', name: '캐나다', flag: '🇨🇦', color: '#ff6b6b', region: 'english', continent: '북아메리카',
    government: 'democracy', currency: 'CAD', population: 40100000,
    gdp: 2140, taxRate: 0.26, industry: 78, agriculture: 56, resources: 92, unemployment: 0.055, inflation: 0.026, gini: 0.33,
    military: 42, techLevel: 88, culture: '다문화·자연·평화유지', religionName: '기독교·무종교', devotion: 34,
    cities: [{ name: '토론토', lat: 43.6532, lon: -79.3832, population: 2800000, baseTemp: 9.0, biome: 'boreal', buildings: 18 }]
  },
  {
    id: 'zaf', name: '남아프리카공화국', flag: '🇿🇦', color: '#4bbf8f', region: 'african', continent: '아프리카',
    government: 'democracy', currency: 'ZAR', population: 60400000,
    gdp: 400, taxRate: 0.25, industry: 55, agriculture: 42, resources: 86, unemployment: 0.32, inflation: 0.05, gini: 0.63,
    military: 36, techLevel: 62, culture: '다양한 민족·음악·자연', religionName: '기독교·전통 신앙', devotion: 68,
    cities: [{ name: '케이프타운', lat: -33.9249, lon: 18.4241, population: 4800000, baseTemp: 17.0, biome: 'savanna', buildings: 15 }]
  },
  {
    id: 'mex', name: '멕시코', flag: '🇲🇽', color: '#4fbf9a', region: 'spanish', continent: '북아메리카',
    government: 'democracy', currency: 'MXN', population: 129000000,
    gdp: 1790, taxRate: 0.22, industry: 68, agriculture: 50, resources: 62, unemployment: 0.028, inflation: 0.046, gini: 0.45,
    military: 46, techLevel: 66, culture: '마야·아스테카 유산·축제', religionName: '가톨릭', devotion: 64,
    cities: [{ name: '멕시코시티', lat: 19.4326, lon: -99.1332, population: 9200000, baseTemp: 16.0, biome: 'savanna', buildings: 17 }]
  }
];

/* 초기 외교 관계 ([시뮬레이션 초기값] — 실제 동맹/무역 관계를 참고한 설정) */
export const INITIAL_RELATIONS = [
  { a: 'kor', b: 'usa', status: 'alliance', opinion: 82 },
  { a: 'jpn', b: 'usa', status: 'alliance', opinion: 80 },
  { a: 'usa', b: 'gbr', status: 'alliance', opinion: 86 },
  { a: 'usa', b: 'can', status: 'alliance', opinion: 90 },
  { a: 'usa', b: 'aus', status: 'alliance', opinion: 84 },
  { a: 'gbr', b: 'aus', status: 'trade', opinion: 72 },
  { a: 'fra', b: 'deu', status: 'alliance', opinion: 85 },
  { a: 'fra', b: 'gbr', status: 'trade', opinion: 68 },
  { a: 'deu', b: 'gbr', status: 'trade', opinion: 58 },
  { a: 'usa', b: 'jpn', status: 'alliance', opinion: 82 },
  { a: 'usa', b: 'mex', status: 'trade', opinion: 60 },
  { a: 'usa', b: 'bra', status: 'trade', opinion: 52 },
  { a: 'chn', b: 'rus', status: 'trade', opinion: 62 },
  { a: 'chn', b: 'kor', status: 'trade', opinion: 45 },
  { a: 'chn', b: 'jpn', status: 'hostile', opinion: -38 },
  { a: 'chn', b: 'ind', status: 'hostile', opinion: -55 },
  { a: 'ind', b: 'rus', status: 'trade', opinion: 58 },
  { a: 'ind', b: 'usa', status: 'trade', opinion: 55 },
  { a: 'kor', b: 'jpn', status: 'truce', opinion: -12 },
  { a: 'egy', b: 'zaf', status: 'trade', opinion: 48 },
  { a: 'bra', b: 'zaf', status: 'trade', opinion: 46 },
  { a: 'aus', b: 'jpn', status: 'trade', opinion: 60 },
  { a: 'aus', b: 'chn', status: 'hostile', opinion: -34 },
  { a: 'sgp', b: 'chn', status: 'trade', opinion: 55 },
  { a: 'sgp', b: 'usa', status: 'trade', opinion: 62 },
  { a: 'sgp', b: 'aus', status: 'trade', opinion: 60 }
];

/* 초기 종교 조직 이름 (실제 종교 전통을 참고한 가상 조직명) */
export const INITIAL_RELIGION_ORGS = [
  { suffix: '교단', icon: '⛪' }
];
