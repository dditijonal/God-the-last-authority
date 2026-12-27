/*
 * 지형 · 타일맵 · 월드 프리셋 생성
 * 168×105 타일 (Uint8Array) + 더티 타일 추적으로 오프스크린 캔버스 부분 갱신.
 */
import {
  TILE, TILE_COUNT, MAP_W, MAP_H, isWalkableTile, isWaterTile, isLandTile, isFlammableTile
} from '../config/constants.js';
import { hash2d, fbm2d, valueNoise2d, clamp, nextRandom, randInt } from './rng.js';

export const idx = (world, x, y) => y * world.width + x;

export function inBounds(world, x, y) {
  return x >= 0 && y >= 0 && x < world.width && y < world.height;
}

export function tileAt(world, x, y) {
  if (!inBounds(world, x, y)) return TILE.DEEP;
  return world.tiles[y * world.width + x];
}

export function markDirty(world, x, y) {
  if (x < 0 || y < 0 || x >= world.width || y >= world.height) return;
  if (world.dirtyTiles) world.dirtyTiles.add(y * world.width + x);
}

export function markDirtyRadius(world, cx, cy, r) {
  const x0 = Math.max(0, Math.floor(cx - r)), x1 = Math.min(world.width - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r)), y1 = Math.min(world.height - 1, Math.ceil(cy + r));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      if (world.dirtyTiles) world.dirtyTiles.add(y * world.width + x);
    }
  }
}

export function setTile(world, x, y, type, opts = {}) {
  if (!inBounds(world, x, y)) return false;
  const i = y * world.width + x;
  if (world.tiles[i] === type) return false;
  world.tiles[i] = type;
  if (!opts.silent && world.dirtyTiles) world.dirtyTiles.add(i);
  if (!isWalkableTile(type)) {
    world.flames[i] = 0;
    world.growth[i] = 0;
  }
  return true;
}

export function paintTerrain(world, cx, cy, type, radius) {
  const cr = Math.max(0.5, radius);
  const x0 = Math.max(0, Math.floor(cx - cr - 1));
  const x1 = Math.min(world.width - 1, Math.ceil(cx + cr + 1));
  const y0 = Math.max(0, Math.floor(cy - cr - 1));
  const y1 = Math.min(world.height - 1, Math.ceil(cy + cr + 1));
  let changed = 0;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      // 유기적인 브러시 가장자리: 거리 + 미세한 노이즈
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      const edge = cr + (hash2d(x, y, 77) - 0.5) * 0.7;
      if (dx * dx + dy * dy > edge * edge) continue;
      const i = y * world.width + x;
      if (world.tiles[i] === type) continue;
      world.tiles[i] = type;
      if (!isWalkableTile(type)) {
        world.flames[i] = 0;
        world.growth[i] = 0;
        world.scorch[i] = 0;
        world.plague[i] = 0;
        world.moisture[i] = 0;
      } else if (type === TILE.FARM) {
        world.moisture[i] = Math.max(world.moisture[i], 120);
      }
      if (world.dirtyTiles) world.dirtyTiles.add(i);
      changed++;
    }
  }
  return changed;
}

/* ── 원형 타일 순회 ── */
export function forEachInRadius(world, cx, cy, r, fn) {
  const x0 = Math.max(0, Math.floor(cx - r));
  const x1 = Math.min(world.width - 1, Math.ceil(cx + r));
  const y0 = Math.max(0, Math.floor(cy - r));
  const y1 = Math.min(world.height - 1, Math.ceil(cy + r));
  const r2 = r * r;
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x + 0.5 - cx, dy = y + 0.5 - cy;
      if (dx * dx + dy * dy <= r2) fn(x, y, y * world.width + x);
    }
  }
}

/* 반경 안의 타일 목록을 배열로 */
export function tilesInRadius(world, cx, cy, r) {
  const out = [];
  forEachInRadius(world, cx, cy, r, (x, y, i) => out.push({ x, y, i }));
  return out;
}

/* ── 발자국(이동 가능) 검색 ── */
export function findWalkableNear(world, x, y, maxR = 14, preferLand = false) {
  const sx = clamp(Math.floor(x), 0, world.width - 1);
  const sy = clamp(Math.floor(y), 0, world.height - 1);
  if (isWalkableTile(world.tiles[sy * world.width + sx])) return { x: sx, y: sy };
  for (let r = 1; r <= maxR; r++) {
    for (let k = 0; k < 8; k++) {
      const ang = (k / 8) * Math.PI * 2;
      const px = Math.round(sx + Math.cos(ang) * r);
      const py = Math.round(sy + Math.sin(ang) * r);
      if (!inBounds(world, px, py)) continue;
      const t = world.tiles[py * world.width + px];
      if (isWalkableTile(t)) return { x: px, y: py };
      if (preferLand && isLandTile(t) && r > maxR / 2) return { x: px, y: py };
    }
  }
  // 못 찾으면 무작위 육지
  return randomLandTile(world);
}

export function randomLandTile(world, nearX, nearY, radius) {
  for (let attempt = 0; attempt < 400; attempt++) {
    let x, y;
    if (nearX !== undefined && radius) {
      const ang = nextRandom(world) * Math.PI * 2;
      const rr = Math.sqrt(nextRandom(world)) * radius;
      x = Math.round(nearX + Math.cos(ang) * rr);
      y = Math.round(nearY + Math.sin(ang) * rr);
    } else {
      x = Math.floor(nextRandom(world) * world.width);
      y = Math.floor(nextRandom(world) * world.height);
    }
    if (!inBounds(world, x, y)) continue;
    if (isWalkableTile(world.tiles[y * world.width + x])) return { x, y };
  }
  return { x: Math.floor(world.width / 2), y: Math.floor(world.height / 2) };
}

export function landTiles(world) {
  const out = [];
  for (let y = 0; y < world.height; y++) {
    for (let x = 0; x < world.width; x++) {
      if (isLandTile(world.tiles[y * world.width + x])) out.push({ x, y });
    }
  }
  return out;
}

export function terrainStats(world) {
  const counts = new Array(TILE_COUNT).fill(0);
  for (let i = 0; i < world.tiles.length; i++) counts[world.tiles[i]]++;
  let land = 0, water = 0;
  for (let t = 0; t < TILE_COUNT; t++) {
    if (isWaterTile(t)) water += counts[t];
    if (isLandTile(t)) land += counts[t];
  }
  return { counts, land, water, total: world.tiles.length };
}

/* ── 폭발/재난 지형 변형 ── */
export function blastTerrain(world, cx, cy, radius, opts = {}) {
  const { lavaCore = 0, scorchOuter = true, transformForest = true, transformWater = false } = opts;
  let changed = 0;
  forEachInRadius(world, cx, cy, radius, (x, y, i) => {
    const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy);
    const t = world.tiles[i];
    if (isWaterTile(t) && !transformWater) return;
    if (d <= lavaCore && !isWaterTile(t)) {
      world.tiles[i] = TILE.LAVA;
      world.scorch[i] = 0;
      world.growth[i] = 0;
      world.flames[i] = 0;
      changed++;
    } else {
      if (t === TILE.FOREST && transformForest) {
        world.tiles[i] = TILE.GRASS;
        changed++;
      } else if (t === TILE.FARM) {
        world.growth[i] = 0;
      } else if (t === TILE.SNOW && d < radius * 0.6) {
        // 눈이 녹아 초원/모래로
        world.tiles[i] = hash2d(x, y, 31) > 0.5 ? TILE.GRASS : TILE.SAND;
        changed++;
      }
      if (scorchOuter) {
        const amt = Math.round(clamp(255 * (1 - d / (radius + 0.01)), 40, 255));
        world.scorch[i] = Math.max(world.scorch[i], amt);
      }
      world.flames[i] = 0;
      world.plague[i] = 0;
    }
    if (world.dirtyTiles) world.dirtyTiles.add(i);
  });
  return changed;
}

export function scorchTile(world, x, y, amount) {
  if (!inBounds(world, x, y)) return;
  const i = y * world.width + x;
  world.scorch[i] = Math.max(world.scorch[i], clamp(Math.round(amount), 0, 255));
  if (world.dirtyTiles) world.dirtyTiles.add(i);
}

/* ─────────────────────────────────────────────
   월드 프리셋 지형 생성
   ───────────────────────────────────────────── */
const PRESET_ALIASES = {
  archipelago: 'archipelago', 군도: 'archipelago', 섬: 'archipelago',
  continents: 'continents', 대륙: 'continents', 세계: 'continents', 세계대륙: 'continents',
  volcano: 'volcano', 화산: 'volcano', 화산섬: 'volcano',
  snow: 'snow', 설원: 'snow', 눈: 'snow', 빙하: 'snow'
};

export function normalizePreset(preset) {
  const key = String(preset || '').replace(/\s+/g, '');
  return PRESET_ALIASES[key] || 'archipelago';
}

export const WORLD_PRESETS = Object.freeze([
  { id: 'archipelago', emoji: '🏝️', name: '군도', desc: '푸른 바다 위 흩어진 섬들 — 기본 월드' },
  { id: 'continents', emoji: '🌍', name: '세계 대륙풍', desc: '세 개의 거대 대륙과 극지 설원, 적도 사막' },
  { id: 'volcano', emoji: '🌋', name: '화산 섬', desc: '중앙 화산 분화구에서 용암이 끓는 섬' },
  { id: 'snow', emoji: '❄️', name: '설원 대륙', desc: '눈과 얼음, 소나무 숲이 뒤덮인 혹한의 대륙' }
]);

export function generateTerrain(world, preset = 'archipelago') {
  const w = world.width, h = world.height, seed = world.seed;
  const p = normalizePreset(preset);
  world.preset = p;
  const tiles = world.tiles;

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let t = TILE.DEEP;
      const n1 = fbm2d(x * 0.045, y * 0.045, seed + 11, 4);
      const n2 = fbm2d(x * 0.11, y * 0.11, seed + 53, 3);

      if (p === 'archipelago') {
        // 7~9개의 섬 (하나의 큰 주섬 + 작은 섬들)
        let height = -1;
        const islands = islandCenters(w, h, seed, 8);
        for (let k = 0; k < islands.length; k++) {
          const isl = islands[k];
          const dx = (x - isl.x) / isl.rx, dy = (y - isl.y) / isl.ry;
          const bump = Math.max(0, 1 - (dx * dx + dy * dy));
          if (bump <= 0) continue;
          const val = bump * (0.78 + 0.46 * n1) - 0.22 + (n2 - 0.5) * 0.16;
          if (val > height) height = val;
        }
        if (height > 0.74) t = TILE.SNOW;
        else if (height > 0.58) t = TILE.MOUNTAIN;
        else if (height > 0.42) t = n2 > 0.5 ? TILE.FOREST : TILE.GRASS;
        else if (height > 0.27) t = n2 > 0.62 ? TILE.FOREST : TILE.GRASS;
        else if (height > 0.185) t = TILE.SAND;
        else if (height > 0.07) t = TILE.SHALLOW;
        else t = TILE.DEEP;
      } else if (p === 'continents') {
        let height = (n1 - 0.50) * 1.55;
        // 대륙 가장자리 여유: 위아래 끝은 바다
        const edgeY = Math.min(y, h - 1 - y) / h;
        if (edgeY < 0.04) height -= (0.04 - edgeY) * 12;
        // 극지방
        const polar = y < 12 || y > h - 13;
        const equator = Math.abs(y - h / 2) < 9;
        if (height > 0.34) t = polar ? TILE.MOUNTAIN : TILE.SNOW;
        else if (height > 0.25) t = TILE.MOUNTAIN;
        else if (height > 0.15) t = polar ? TILE.SNOW : (n2 > 0.46 ? TILE.FOREST : TILE.GRASS);
        else if (height > 0.065) t = polar ? TILE.SNOW : TILE.GRASS;
        else if (height > 0.02) t = polar ? TILE.SNOW : TILE.SAND;
        else if (height > -0.03) t = polar ? TILE.ICE : TILE.SHALLOW;
        else t = TILE.DEEP;
        if (equator && (t === TILE.GRASS || t === TILE.FOREST) && n2 < 0.36) t = TILE.SAND;
      } else if (p === 'volcano') {
        const cx = w * 0.5, cy = h * 0.52;
        const dx = (x - cx) / (w * 0.31), dy = (y - cy) / (h * 0.36);
        const bump = Math.max(0, 1 - (dx * dx + dy * dy));
        let height = bump * 1.34 - 0.26 + (n1 - 0.5) * 0.30;
        // 작은 부속 섬 2개
        const cx2 = w * 0.14, cy2 = h * 0.24;
        const b2 = Math.max(0, 1 - (((x - cx2) / 10) ** 2 + ((y - cy2) / 7) ** 2));
        height = Math.max(height, b2 * 0.55 - 0.18 + (n2 - 0.5) * 0.12);
        const cx3 = w * 0.86, cy3 = h * 0.78;
        const b3 = Math.max(0, 1 - (((x - cx3) / 9) ** 2 + ((y - cy3) / 8) ** 2));
        height = Math.max(height, b3 * 0.55 - 0.18 + (n2 - 0.5) * 0.12);
        if (height > 1.0) t = TILE.LAVA;
        else if (height > 0.71) t = n2 > 0.72 ? TILE.LAVA : TILE.MOUNTAIN;
        else if (height > 0.46) t = n2 > 0.55 ? TILE.FOREST : TILE.GRASS;
        else if (height > 0.28) t = n2 > 0.60 ? TILE.FOREST : TILE.GRASS;
        else if (height > 0.19) t = TILE.SAND;
        else if (height > 0.075) t = TILE.SHALLOW;
        else t = TILE.DEEP;
      } else { // snow
        let height = (n1 - 0.505) * 1.55;
        const edgeY = Math.min(y, h - 1 - y) / h;
        if (edgeY < 0.035) height -= (0.035 - edgeY) * 14;
        if (height > 0.33) t = TILE.MOUNTAIN;
        else if (height > 0.21) t = TILE.SNOW;
        else if (height > 0.13) t = n2 > 0.50 ? TILE.FOREST : TILE.SNOW;
        else if (height > 0.06) t = TILE.SNOW;
        else if (height > 0.018) t = n2 > 0.55 ? TILE.ICE : TILE.SNOW;
        else if (height > -0.035) t = TILE.ICE;
        else if (height > -0.065) t = TILE.SHALLOW;
        else t = TILE.DEEP;
      }

      tiles[i] = t;
      world.variant[i] = Math.floor(hash2d(x, y, seed + 3) * 256);
      world.scorch[i] = 0;
      world.flames[i] = 0;
      world.plague[i] = 0;
      world.moisture[i] = (t === TILE.FARM || t === TILE.FOREST) ? 140 : 60;
      world.growth[i] = t === TILE.FOREST ? 180 : 0;
    }
  }

  // 대륙/설원은 고립된 1타일 섬 정리 (선택적): 가장자리 바다 타일을 SHALLOW 로 완충
  if (p === 'archipelago' || p === 'volcano') {
    smoothCoasts(world);
  }

  world.terrainEpoch = (world.terrainEpoch || 0) + 1;
  return terrainStats(world);
}

function islandCenters(w, h, seed, count) {
  const out = [];
  for (let k = 0; k < count; k++) {
    const gx = hash2d(k, 1, seed + 100);
    const gy = hash2d(k, 2, seed + 200);
    const r = hash2d(k, 3, seed + 300);
    const big = k === 0;
    // 주섬은 전체 land 중 넓은 영역을 차지하도록 중앙 부근에 크게
    const x = big ? w * (0.28 + 0.28 * gx) : w * (0.08 + 0.84 * gx);
    const y = big ? h * (0.35 + 0.30 * gy) : h * (0.14 + 0.72 * gy);
    const rx = big ? 26 + r * 8 : 9 + r * 12;
    const ry = big ? 19 + r * 5 : 7 + r * 9;
    out.push({ x, y, rx, ry });
  }
  return out;
}

function smoothCoasts(world) {
  const w = world.width, h = world.height;
  const copy = world.tiles.slice();
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const i = y * w + x;
      if (copy[i] !== TILE.DEEP) continue;
      let landN = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (dx === 0 && dy === 0) continue;
        if (isLandTile(copy[i + dy * w + dx])) landN++;
      }
      if (landN >= 2) {
        world.tiles[i] = TILE.SHALLOW;
        if (world.dirtyTiles) world.dirtyTiles.add(i);
      }
    }
  }
}

/* 테스트/디버그용 요약 */
export function describeTile(world, x, y) {
  const t = tileAt(world, x, y);
  return `${x},${y}:${t}`;
}
