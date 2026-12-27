/*
 * 절차 생성 수학 (순수 함수 — 단위 테스트 대상, Three.js/DOM 의존 없음)
 * 구름·바다·지형 텍스처의 fBm 노이즈와 위도별 생물군계 색상 계산.
 */

export function hash2D(ix, iy, seed = 1) {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = (h ^ (h >>> 13)) | 0;
  h = Math.imul(h, 1274126177) | 0;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

function smoothstep(t) {
  return t * t * (3 - 2 * t);
}

export function valueNoise2D(x, y, seed = 1) {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = smoothstep(x - ix);
  const fy = smoothstep(y - iy);
  const a = hash2D(ix, iy, seed);
  const b = hash2D(ix + 1, iy, seed);
  const c = hash2D(ix, iy + 1, seed);
  const d = hash2D(ix + 1, iy + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}

export function fbm2D(x, y, seed = 1, octaves = 4, lacunarity = 2.0, gain = 0.5) {
  let amp = 0.5;
  let freq = 1;
  let sum = 0;
  let norm = 0;
  for (let o = 0; o < octaves; o++) {
    sum += amp * valueNoise2D(x * freq, y * freq, seed + o * 17);
    norm += amp;
    amp *= gain;
    freq *= lacunarity;
  }
  return sum / norm;
}

const BIOME_TABLE = {
  ice: [233, 241, 249],
  tundra: [152, 165, 146],
  boreal: [70, 104, 70],
  temperate: [96, 130, 72],
  mediterranean: [134, 140, 82],
  desert: [205, 177, 124],
  savanna: [152, 144, 84],
  tropical: [46, 110, 57],
  mountain: [125, 116, 104]
};

export function biomeKeyForLat(lat, noise = 0.5) {
  const a = Math.abs(lat);
  if (a >= 71) return 'ice';
  if (a >= 58) return noise > 0.52 ? 'tundra' : 'boreal';
  if (a >= 44) return noise > 0.78 ? 'mountain' : 'temperate';
  if (a >= 32) return noise > 0.55 ? 'desert' : 'mediterranean';
  if (a >= 18) return noise > 0.65 ? 'desert' : 'savanna';
  if (a >= 8) return 'savanna';
  return 'tropical';
}

function mixRgb(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t)
  ];
}

export function biomeRgb(lat, noise = 0.5) {
  const key = biomeKeyForLat(lat, noise);
  const base = BIOME_TABLE[key];
  const shade = 0.86 + (noise % 1) * 0.28;
  return [
    Math.max(0, Math.min(255, Math.round(base[0] * shade))),
    Math.max(0, Math.min(255, Math.round(base[1] * shade))),
    Math.max(0, Math.min(255, Math.round(base[2] * shade)))
  ];
}

export function biomeTable() {
  return BIOME_TABLE;
}

/* 구름 밀도(0~1) → 알파(0~0.9) 변환 */
export function cloudAlphaFromNoise(n) {
  const t = Math.max(0, Math.min(1, (n - 0.48) / 0.32));
  return smoothstep(t) * 0.9;
}
