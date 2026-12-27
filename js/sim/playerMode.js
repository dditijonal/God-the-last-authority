/*
 * 🎮 직접 조종(빙의) 모드 — 같은 살아 있는 월드맵 위에서 60FPS
 * 이동: world.player.moveX/moveY (조이스틱·WASD)
 * 생활 액션: 일하기 · 운동 · 대화 · 강도 · 총/공격 · 결혼·출산 · 직업 전용 · 신의 시점 복귀
 */
import { TILE, WAR_THRESHOLD, JOB_LABELS, isWalkableTile } from '../config/constants.js';
import { randInt, rand, chance, clamp, dist } from './rng.js';
import { tileAt, setTile, inBounds } from './terrain.js';
import { addHistory } from './history.js';
import { emitSfx, addEffect } from './events.js';
import {
  findCreature, canStand, nearestCreature, creaturesInRadius, shootProjectile,
  damageCreature, addLifeEvent, marryCreatures, giveBirth, blessArea
} from './creatures.js';
import { kingdomById, addTechProgress, completeBuilding, findBuilding } from './kingdoms.js';

export function canPossess(c) {
  return !!c && !c.dead && c.kind === 'human' && c.role !== 'zombie';
}

export function enterPossession(world, creatureId) {
  const c = findCreature(world, creatureId);
  if (!canPossess(c)) return { ok: false, message: '인간 주민에게만 빙의할 수 있어요.' };
  if (!world.player) world.player = { active: false, creatureId: 0, moveX: 0, moveY: 0, attackCooldown: 0 };
  world.player.active = true;
  world.player.creatureId = c.id;
  world.player.moveX = 0;
  world.player.moveY = 0;
  world.player.attackCooldown = 0;
  c.isPlayer = true;
  c.state = 'player';
  c.targetId = 0;
  c.targetBuildingId = 0;
  c.moving = false;
  addLifeEvent(world, c, '🎮 신이 몸속으로 들어왔다');
  addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 2, dur: 0.7, color: '#ffd75e' });
  emitSfx(world, 'chime');
  addHistory(world, {
    type: 'event', text: `신이 '${c.name}'의 몸에 빙의했다`,
    x: c.x, y: c.y, importance: 'minor'
  });
  return { ok: true, creature: c };
}

export function exitPossession(world, opts = {}) {
  if (!world.player || !world.player.active) return { ok: false };
  const c = findCreature(world, world.player.creatureId);
  world.player.active = false;
  world.player.creatureId = 0;
  world.player.moveX = 0;
  world.player.moveY = 0;
  world.player.attackCooldown = 0;
  if (c && !c.dead) {
    c.isPlayer = false;
    c.state = 'idle';
    c.thinkTimer = 0;
    c.moving = false;
    if (!opts.silent) {
      addLifeEvent(world, c, '✝ 신의 시선으로 돌아갔다');
      addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 1.6, dur: 0.6, color: '#ffffff' });
      addHistory(world, {
        type: 'event', text: `신이 '${c.name}'의 몸에서 떠났다`,
        x: c.x, y: c.y, importance: 'minor'
      });
    }
  }
  return { ok: true, creature: c };
}

export function setPlayerMove(world, dx, dy) {
  if (!world.player) return;
  let len = Math.hypot(dx, dy);
  if (len > 1) { dx /= len; dy /= len; len = 1; }
  world.player.moveX = dx;
  world.player.moveY = dy;
  if (len > 0.05) {
    const c = findCreature(world, world.player.creatureId);
    if (c) c.facing = Math.atan2(dy, dx);
  }
}

export function stepPlayer(world, dt) {
  const pl = world.player;
  if (!pl || !pl.active) return;
  const c = findCreature(world, pl.creatureId);
  if (!c || c.dead) {
    pl.active = false; pl.creatureId = 0; pl.moveX = 0; pl.moveY = 0;
    return;
  }
  pl.attackCooldown = Math.max(0, (pl.attackCooldown || 0) - dt);
  c.isPlayer = true;

  const mx = pl.moveX || 0, my = pl.moveY || 0;
  const len = Math.hypot(mx, my);
  if (len > 0.04) {
    const speed = 3.1;
    const step = speed * dt * Math.min(1, len);
    const nx = c.x + (mx / Math.max(1, len)) * step;
    const ny = c.y + (my / Math.max(1, len)) * step;
    if (canStand(world, c, nx, ny)) { c.x = nx; c.y = ny; }
    else if (canStand(world, c, nx, c.y)) { c.x = nx; }
    else if (canStand(world, c, c.x, ny)) { c.y = ny; }
    c.moving = true;
    c.animPhase += dt * (8 + len * 2.4);
    c.facing = Math.atan2(my, mx);
  } else {
    c.moving = false;
  }
  if (!c.sick && c.hp < c.maxHp) c.hp = Math.min(c.maxHp, c.hp + dt * 2);
}

export function getJobAction(role, job) {
  if (role === 'king') return { id: 'job', emoji: '🏛️', label: '정치' };
  if (role === 'priest') return { id: 'job', emoji: '🙏', label: '전도' };
  if (role === 'scholar') return { id: 'job', emoji: '🔬', label: '연구' };
  if (role === 'guard' || role === 'soldier') return { id: 'job', emoji: '🛡️', label: '순찰' };
  return { id: 'job', emoji: '🛠️', label: '직업 일' };
}

export function findPlayerHostile(world, c, radius = 14) {
  const k = c.kingdomId ? kingdomById(world, c.kingdomId) : null;
  return nearestCreature(world, c.x, c.y, radius, (o) => {
    if (o.id === c.id || o.dead) return false;
    if (o.kind === 'zombie' || o.kind === 'dragon' || o.kind === 'wolf') return true;
    if (o.kind === 'human' && o.role === 'murderer') return true;
    if (o.kind === 'human' && k && o.kingdomId && (k.relations[o.kingdomId] ?? 0) <= WAR_THRESHOLD) return true;
    return false;
  });
}

export function performPlayerAction(world, action) {
  const pl = world.player;
  if (!pl || !pl.active) return { ok: false, message: '지금은 빙의 중이 아니에요.' };
  const c = findCreature(world, pl.creatureId);
  if (!c || c.dead) return { ok: false, message: '빙의한 주민이 쓰러졌어요.' };
  const k = c.kingdomId ? kingdomById(world, c.kingdomId) : null;

  switch (action) {
    case 'work': {
      let msg = '';
      let did = false;
      const tx = Math.floor(c.x), ty = Math.floor(c.y);
      // 주변 2타일 탐색
      if (c.job === 'farmer' || c.job === 'woodcutter' || c.job === 'builder') {
        if (c.job === 'woodcutter') {
          const tile = findNearTile(world, tx, ty, 3, TILE.FOREST);
          if (tile) {
            setTile(world, tile.x, tile.y, TILE.GRASS);
            if (k) k.wood = Math.min(999, k.wood + 4);
            addEffect(world, { type: 'chips', x: tile.x + 0.5, y: tile.y + 0.5, dur: 0.6 });
            addLifeEvent(world, c, '🪓 나무를 베어냈다');
            msg = '🪓 나무를 베어 왕국에 목재 +4를 보탰다!';
            did = true;
          }
        } else if (c.job === 'builder') {
          const b = nearestUnfinished(world, c.x, c.y, 5);
          if (b) {
            b.progress = Math.min(1, b.progress + 0.3);
            addEffect(world, { type: 'chips', x: b.x, y: b.y, dur: 0.5 });
            if (b.progress >= 1) completeBuilding(world, b);
            addLifeEvent(world, c, '🔨 건축을 도왔다');
            msg = b.progress >= 1 ? '🔨 건물을 완공했다!' : '🔨 건축을 도왔다 (진행도 +30%)';
            did = true;
          }
        }
        if (!did && (c.job === 'farmer' || c.job === 'woodcutter')) {
          const farm = findNearTile(world, tx, ty, 4, TILE.FARM);
          if (farm) {
            const i = farm.y * world.width + farm.x;
            world.growth[i] = Math.min(255, world.growth[i] + 40);
            if (world.dirtyTiles) world.dirtyTiles.add(i);
            if (k) k.food = Math.min(999, k.food + 4);
            addLifeEvent(world, c, '🌾 농사일을 도왔다');
            msg = '🌾 농사일을 도와 왕국 식량 +4!';
            did = true;
          }
        }
      }
      if (!did) {
        c.wealth = (c.wealth || 0) + 3;
        if (k) k.gold = Math.min(999, k.gold + 2);
        c.mood = clamp((c.mood || 50) + 3, 0, 100);
        addLifeEvent(world, c, '💼 묵묵히 일했다');
        msg = '💼 열심히 일했다 (+3G)';
      }
      emitSfx(world, 'click2');
      return { ok: true, message: msg };
    }

    case 'exercise': {
      c.hp = Math.min(c.maxHp, c.hp + 18);
      c.mood = clamp((c.mood || 50) + 6, 0, 100);
      addLifeEvent(world, c, '🏃 운동으로 건강해졌다');
      addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 1.3, dur: 0.5, color: '#7dff6b' });
      emitSfx(world, 'click');
      return { ok: true, message: '🏃 운동! 체력 +18, 기분 +6' };
    }

    case 'talk': {
      const target = nearestCreature(world, c.x, c.y, 4.5, (o) => o.id !== c.id && o.kind === 'human' && !o.dead);
      if (!target) return { ok: false, message: '💬 주변에 대화할 사람이 없어요.' };
      c.friendId = target.id;
      target.friendId = c.id;
      c.mood = clamp((c.mood || 50) + 6, 0, 100);
      target.mood = clamp((target.mood || 50) + 6, 0, 100);
      addLifeEvent(world, c, `💬 ${target.name}와(과) 대화를 나눴다`);
      addLifeEvent(world, target, `💬 ${c.name}와(과) 대화를 나눴다`);
      addEffect(world, { type: 'hearts', x: (c.x + target.x) / 2, y: (c.y + target.y) / 2, dur: 0.9 });
      emitSfx(world, 'click');
      return { ok: true, message: `💬 ${target.name}와(과) 이야기를 나눴다 (우정 ↑)` };
    }

    case 'rob': {
      const target = nearestCreature(world, c.x, c.y, 3.6, (o) => o.id !== c.id && o.kind === 'human' && !o.dead);
      if (!target) return { ok: false, message: '🕶 털 주민이 근처에 없어요.' };
      const steal = Math.min(target.wealth || 0, randInt(world, 15, 35));
      target.wealth = Math.max(0, (target.wealth || 0) - steal);
      c.wealth = (c.wealth || 0) + steal;
      c.crimes = (c.crimes || 0) + 1;
      c.wanted = true;
      target.mood = Math.max(0, (target.mood || 50) - 20);
      if (k) k.faith = Math.max(0, k.faith - 3);
      addLifeEvent(world, c, `🕶 ${target.name}에게서 ${steal}G를 강탈했다`);
      addLifeEvent(world, target, `🕶 ${c.name}에게 돈을 빼앗겼다`);
      addEffect(world, { type: 'ring', x: target.x, y: target.y, radius: 1.2, dur: 0.45, color: '#ff4d4d' });
      emitSfx(world, 'coin');
      if (chance(world, 0.4)) {
        addHistory(world, {
          type: 'crime', text: `강도 사건! '${c.name}'이(가) '${target.name}'을(를) 털었다`,
          x: target.x, y: target.y, importance: 'minor'
        });
      }
      return { ok: true, message: `🕶 ${target.name}에게서 ${steal}G를 훔쳤다!` };
    }

    case 'gun':
    case 'attack': {
      if ((pl.attackCooldown || 0) > 0) return { ok: false, silent: true, message: '' };
      pl.attackCooldown = 0.34;
      const target = findPlayerHostile(world, c, 14);
      let angle = c.facing;
      if (target) angle = Math.atan2(target.y - c.y, target.x - c.x);
      c.facing = angle;
      c.recoil = 0.22;
      const mx = c.x + Math.cos(angle) * 1.0;
      const my = c.y + Math.sin(angle) * 1.0;
      shootProjectile(world, c, 'bullet', c.x + Math.cos(angle) * 8, c.y + Math.sin(angle) * 8, {
        damage: 45, speed: 48, life: 0.8, color: '#ffe28a'
      });
      // shootProjectile 은 방향만 필요하므로 위치 보정
      const p = world.projectiles[world.projectiles.length - 1];
      if (p) { p.x = mx; p.y = my; }
      addEffect(world, { type: 'muzzle', x: mx, y: my - 0.12, angle, dur: 0.09, color: '#ffe28a' });
      emitSfx(world, 'gun');
      addLifeEvent(world, c, '🔫 총을 발사했다', 0.12);
      const label = target ? (target.kind === 'human' ? (target.role === 'murderer' ? '살인마' : '적') : target.kind === 'dragon' ? '드래곤' : target.kind === 'zombie' ? '좀비' : '늑대') : null;
      return {
        ok: true, fired: true, targetId: target ? target.id : 0,
        message: target ? `🔫 ${label}에게 총을 쐈다!` : '🔫 앞으로 총을 쐈다'
      };
    }

    case 'marry':
    case 'marry-birth': {
      let spouse = c.spouseId ? findCreature(world, c.spouseId) : null;
      if (c.spouseId && !spouse) c.spouseId = 0;
      if (!spouse) {
        const partner = nearestCreature(world, c.x, c.y, 9, (o) =>
          o.id !== c.id && o.kind === 'human' && !o.dead && !o.spouseId &&
          o.role !== 'murderer' && o.job !== 'child' && o.age >= 18 && c.age >= 18 && o.gender !== c.gender
        );
        if (!partner) return { ok: false, message: '💍 근처에 결혼할 수 있는 미혼 성인이 없어요.' };
        const res = marryCreatures(world, c, partner);
        if (!res) return { ok: false, message: '💍 결혼할 수 없어요.' };
        spouse = partner;
      } else if (dist(c.x, c.y, spouse.x, spouse.y) > 7.5) {
        return { ok: false, message: `💍 배우자 ${spouse.name}에게 더 가까이 가세요.` };
      }
      const mother = c.gender === 'f' ? c : spouse;
      const father = c.gender === 'f' ? spouse : c;
      const kid = giveBirth(world, mother, father);
      if (!kid) return { ok: false, message: '👶 지금은 아이를 가질 수 없어요.' };
      emitSfx(world, 'chime');
      addEffect(world, { type: 'hearts', x: c.x, y: c.y, dur: 1.2 });
      return {
        ok: true, spouseId: spouse.id, childId: kid.id,
        message: `💍 ${spouse.name}와(과) 가정을 이루고 아이 '${kid.name}'이(가) 태어났다! (특성 유전)`
      };
    }

    case 'job': {
      if (c.role === 'king') {
        if (k) { k.faith = Math.min(100, k.faith + 5); k.gold = Math.min(999, k.gold + 8); k.food = Math.min(999, k.food + 6); }
        c.mood = clamp((c.mood || 50) + 5, 0, 100);
        addLifeEvent(world, c, '🏛️ 백성을 다스렸다');
        addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 2.4, dur: 0.6, color: '#ffd75e' });
        emitSfx(world, 'chime');
        return { ok: true, message: '🏛️ 정치! 왕국 신앙 +5, 금화 +8, 식량 +6' };
      }
      if (c.role === 'priest') {
        const n = blessArea(world, c.x, c.y, 5.5, { faith: true });
        if (k) k.faith = Math.min(100, k.faith + 6);
        addLifeEvent(world, c, '🙏 설교로 마을을 축복했다');
        addEffect(world, { type: 'bless', x: c.x, y: c.y, radius: 5.5, dur: 1.6, small: true });
        emitSfx(world, 'chime');
        return { ok: true, message: `🙏 전도! 주변 ${n}명을 축복하고 신앙 +6` };
      }
      if (c.role === 'scholar') {
        if (!k) return { ok: false, message: '🔬 연구하려면 왕국에 소속되어야 해요.' };
        const before = k.techLevel;
        const leveled = addTechProgress(world, k, 30);
        addLifeEvent(world, c, '🔬 밤새 연구했다');
        addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 1.6, dur: 0.6, color: '#7ab8ff' });
        emitSfx(world, 'click2');
        return {
          ok: true, leveled,
          message: leveled ? `🎓 시대 발전! ${k.name} 기술 Lv.${k.techLevel}` : `🔬 연구 진행 (기술 +30, Lv.${before})`
        };
      }
      if (c.role === 'guard' || c.role === 'soldier') {
        const target = findPlayerHostile(world, c, 12);
        if (!target) {
          c.mood = clamp((c.mood || 50) + 2, 0, 100);
          if (k) k.faith = Math.min(100, k.faith + 1);
          addLifeEvent(world, c, '🛡️ 마을을 순찰했다');
          emitSfx(world, 'click');
          return { ok: true, message: '🛡️ 순찰 완료 — 주변에 위협이 없어 평화롭다.' };
        }
        const angle = Math.atan2(target.y - c.y, target.x - c.x);
        c.facing = angle;
        shootProjectile(world, c, 'arrow', target.x, target.y, { damage: 16, speed: 17, targetId: target.id });
        addEffect(world, { type: 'slash', x: c.x + Math.cos(angle) * 0.5, y: c.y + Math.sin(angle) * 0.5, angle, dur: 0.18 });
        emitSfx(world, 'arrow');
        addLifeEvent(world, c, '🛡️ 순찰 중 위협을 발견해 화살을 쐈다');
        return { ok: true, message: '🛡️ 순찰 중 위협 발견! 화살을 쐈다.' };
      }
      return performPlayerAction(world, 'work');
    }

    default:
      return { ok: false, message: '알 수 없는 행동이에요.' };
  }
}

function findNearTile(world, tx, ty, radius, type) {
  let best = null, bestD = 999;
  for (let dy = -radius; dy <= radius; dy++) {
    for (let dx = -radius; dx <= radius; dx++) {
      const x = tx + dx, y = ty + dy;
      if (!inBounds(world, x, y)) continue;
      if (tileAt(world, x, y) !== type) continue;
      const d = Math.hypot(dx, dy);
      if (d < bestD) { bestD = d; best = { x, y }; }
    }
  }
  return best;
}

function nearestUnfinished(world, x, y, radius) {
  let best = null, bestD = radius;
  for (const b of world.buildings) {
    if (b.destroyed || b.progress >= 1) continue;
    const d = Math.hypot(b.x - x, b.y - y);
    if (d < bestD) { bestD = d; best = b; }
  }
  return best;
}
