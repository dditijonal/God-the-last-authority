/*
 * 시뮬레이션 → 엔진/UI 로 보내는 짧은 사건들
 * 사운드 큐 · 시각 효과 · 화면 흔들림
 */

export function emitSfx(world, name) {
  if (!world.sfxQueue) world.sfxQueue = [];
  world.sfxQueue.push(name);
  if (world.sfxQueue.length > 24) world.sfxQueue.shift();
}

export function addEffect(world, effect) {
  effect.id = world.nextId++;
  effect.t = 0;
  if (effect.dur === undefined) effect.dur = 0.5;
  world.effects.push(effect);
  if (world.effects.length > 90) world.effects.splice(0, world.effects.length - 90);
  return effect;
}

export function setShake(world, amount) {
  world.shake = Math.max(world.shake || 0, amount);
}

export function addCrack(world, x1, y1, x2, y2, life = 14) {
  if (!world.cracks) world.cracks = [];
  world.cracks.push({ x1, y1, x2, y2, life, maxLife: life });
  if (world.cracks.length > 40) world.cracks.shift();
}
