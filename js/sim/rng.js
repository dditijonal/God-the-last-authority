/*
 * 결정론적 난수 (xorshift32) + 공용 수학 유틸
 * 월드의 rngState 만 저장하면 같은 시드로 항상 같은 결과가 나옵니다.
 */

export function normalizeSeed(seed) {
  let s = (Number(seed) | 0) >>> 0;
  if (s === 0) s = 0x9e3779b9;
  return s;
}

export function nextRandom(world) {
  let s = world.rngState | 0;
  s ^= s << 13;
  s ^= s >>> 17;
  s ^= s << 5;
  world.rngState = s | 0;
  if (world.rngState === 0) world.rngState = 0x6d2b79f5;
  return (world.rngState >>> 0) / 4294967296;
}

export function rand(world, min = 0, max = 1) {
  return min + nextRandom(world) * (max - min);
}

export function randInt(world, min, maxInclusive) {
  return Math.floor(rand(world, min, maxInclusive + 1));
}

export function chance(world, p) {
  return nextRandom(world) < p;
}

export function pick(world, arr) {
  if (!arr || arr.length === 0) return undefined;
  return arr[Math.floor(nextRandom(world) * arr.length) % arr.length];
}

export function shuffle(world, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(nextRandom(world) * (i + 1));
    const tmp = arr[i]; arr[i] = arr[j]; arr[j] = tmp;
  }
  return arr;
}

/* ── 수학 유틸 ── */
export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function lerp(a, b, t) {
  return a + (b - a) * t;
}

export function dist2(x1, y1, x2, y2) {
  const dx = x2 - x1, dy = y2 - y1;
  return dx * dx + dy * dy;
}

export function dist(x1, y1, x2, y2) {
  return Math.hypot(x2 - x1, y2 - y1);
}

/* 타일 좌표 기반 결정론적 해시 (0..1) — 지형 베리에이션용 */
export function hash2d(x, y, seed = 0) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = (h ^ (h >>> 13)) * 1274126177 | 0;
  h = h ^ (h >>> 16);
  return (h >>> 0) / 4294967296;
}

export function valueNoise2d(x, y, seed = 0) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const sx = xf * xf * (3 - 2 * xf);
  const sy = yf * yf * (3 - 2 * yf);
  const a = hash2d(xi, yi, seed);
  const b = hash2d(xi + 1, yi, seed);
  const c = hash2d(xi, yi + 1, seed);
  const d = hash2d(xi + 1, yi + 1, seed);
  return lerp(lerp(a, b, sx), lerp(c, d, sx), sy);
}

export function fbm2d(x, y, seed = 0, octaves = 4) {
  let amp = 0.5, freq = 1, sum = 0, norm = 0;
  for (let i = 0; i < octaves; i++) {
    sum += valueNoise2d(x * freq, y * freq, seed + i * 101) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / norm;
}
