/*
 * 시드 기반 난수 (xorshift32)
 * 세계 상태(world.meta.rngState)에 난수 상태를 저장하므로
 * 저장/불러오기 후에도 같은 흐름을 이어갈 수 있습니다.
 */

export function normalizeSeed(seed) {
  let h = 2166136261 >>> 0;
  const str = String(seed ?? Date.now());
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619) >>> 0;
  }
  if (h === 0) h = 0x9e3779b9;
  return h >>> 0;
}

export function createRng(seed) {
  let state = normalizeSeed(seed);
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    state >>>= 0;
    return state / 4294967296;
  };
  return {
    next,
    float: (a, b) => a + next() * (b - a),
    int: (a, b) => Math.floor(a + next() * (b - a + 1)),
    chance: (p) => next() < p,
    pick: (arr) => arr[Math.floor(next() * arr.length)],
    shuffle: (arr) => {
      const out = arr.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    }
  };
}

/* world 상태에 저장되는 난수 한 번 뽑기 */
export function rand(world) {
  let x = (world.meta.rngState | 0) || 0x6d2b79f5;
  x ^= x << 13;
  x ^= x >>> 17;
  x ^= x << 5;
  world.meta.rngState = x | 0;
  return (x >>> 0) / 4294967296;
}

export function randFloat(world, a, b) {
  return a + rand(world) * (b - a);
}

export function randInt(world, a, b) {
  return Math.floor(a + rand(world) * (b - a + 1));
}

export function randChance(world, p) {
  return rand(world) < p;
}

export function randPick(world, arr) {
  if (!arr || arr.length === 0) return undefined;
  return arr[Math.floor(rand(world) * arr.length)];
}

export function randShuffle(world, arr) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rand(world) * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

export function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

export function round(v, digits = 2) {
  const p = 10 ** digits;
  return Math.round(v * p) / p;
}
