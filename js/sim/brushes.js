/*
 * 브러시 적용 레이어 — 지형 · 생명 · 재난 · 문명 34종을 한 곳에서 실행
 * UI(toolbar/main)와 테스트가 같은 함수를 사용합니다.
 */
import {
  BRUSH_BY_ID, BRUSH_SIZES, TILE, TILE_INFO, isWalkableTile
} from '../config/constants.js';
import { findWalkableNear, tileAt, paintTerrain } from './terrain.js';
import { emitSfx } from './events.js';
import {
  spawnHumans, spawnSheepGroup, spawnWolfGroup, spawnZombieGroup, spawnDragonGroup,
  spawnMurderer, spawnHero, spawnPriest, spawnScholar, killCreature
} from './creatures.js';
import {
  nearestKingdomTo, revolution, techUp, declareWar, makePeace, makeAlliance,
  destroyBuilding
} from './kingdoms.js';
import {
  strikeLightning, launchMeteor, dropNuke, spawnTornado, rainArea, plagueArea,
  blessRain, fireworks, earthquake, igniteRadius
} from './disasters.js';

function cleanupTerrainPaint(world, x, y, radius, type) {
  let killed = 0, razed = 0;
  // 건물 정리
  for (const b of world.buildings.slice()) {
    if (b.destroyed) continue;
    const d = Math.hypot(b.x - x, b.y - y);
    if (d > radius + b.size * 0.55) continue;
    const tt = tileAt(world, Math.floor(b.x), Math.floor(b.y));
    if (!isWalkableTile(tt)) {
      destroyBuilding(world, b, { silent: true });
      razed++;
    }
  }
  // 생물 정리 / 불멸자는 안전한 곳으로 이동
  for (const c of world.creatures.slice()) {
    if (c.kind === 'dragon' || c.dead) continue;
    const tt = tileAt(world, Math.floor(c.x), Math.floor(c.y));
    if (isWalkableTile(tt)) continue;
    if (c.immortal) {
      const pos = findWalkableNear(world, c.x, c.y, 16);
      c.x = pos.x + 0.5; c.y = pos.y + 0.5;
    } else {
      killCreature(world, c, tt === TILE.LAVA ? 'lava' : 'drown');
      killed++;
    }
  }
  return { killed, razed };
}

export function applyBrush(world, brushId, x, y, opts = {}) {
  const b = BRUSH_BY_ID[brushId];
  if (!b) return { ok: false, message: '알 수 없는 브러시예요.' };
  const radius = opts.radius || BRUSH_SIZES[opts.size || 'M']?.radius || BRUSH_SIZES.M.radius;

  /* ── 지형 페인트 ── */
  if (b.mode === 'paint') {
    if (b.id === 'fire') {
      const n = igniteRadius(world, x, y, radius, 0.72, 6);
      if (n > 0) emitSfx(world, 'fire');
      return { ok: true, brush: brushId, affected: n, message: n > 0 ? '🔥 산불을 질렀다! 불이 번진다!' : '🔥 여기에는 탈 것이 없어요' };
    }
    if (b.tile !== undefined) {
      const type = b.tile;
      const changed = paintTerrain(world, x, y, type, radius);
      let cleanup = { killed: 0, razed: 0 };
      if (!isWalkableTile(type)) cleanup = cleanupTerrainPaint(world, x, y, radius, type);
      const info = TILE_INFO[type];
      return {
        ok: true, brush: brushId, changed,
        killed: cleanup.killed, razed: cleanup.razed,
        message: `${info.emoji} ${info.name}을(를) 칠했다${cleanup.razed ? ` (건물 ${cleanup.razed}채 소멸)` : ''}`
      };
    }
  }

  /* ── 생명 ── */
  switch (b.id) {
    case 'human': {
      const r = spawnHumans(world, x, y, 4);
      return {
        ok: true, brush: brushId, result: r,
        message: r.joined ? `🧑 4명이 ${r.kingdom.name}에 합류했다!` : `🧑 새 왕국 '${r.kingdom.name}'이 건국되었다!`
      };
    }
    case 'sheep': {
      spawnSheepGroup(world, x, y, 5);
      return { ok: true, brush: brushId, message: '🐑 양 5마리를 풀어놓았다!' };
    }
    case 'wolf': {
      spawnWolfGroup(world, x, y, 3);
      return { ok: true, brush: brushId, message: '🐺 늑대 3마리가 나타났다!' };
    }
    case 'zombie': {
      spawnZombieGroup(world, x, y, 6);
      return { ok: true, brush: brushId, message: '🧟 좀비 6마리 출몰! 물린 인간은 좀비가 된다!' };
    }
    case 'dragon': {
      spawnDragonGroup(world, x, y, 1);
      return { ok: true, brush: brushId, message: '🐉 드래곤이 하늘을 가른다!' };
    }
    case 'murderer': {
      const c = spawnMurderer(world, x, y);
      return { ok: true, brush: brushId, creatureId: c.id, message: '🔪 살인범이 출몰했다!' };
    }
    case 'hero': {
      const c = spawnHero(world, x, y);
      return { ok: true, brush: brushId, creatureId: c.id, message: '🦸 영웅이 등장했다!' };
    }
    case 'priest': {
      const c = spawnPriest(world, x, y);
      return { ok: true, brush: brushId, creatureId: c.id, message: '🙏 성직자가 마을에 찾아왔다!' };
    }
    case 'scholar': {
      const c = spawnScholar(world, x, y);
      return { ok: true, brush: brushId, creatureId: c.id, message: '🎓 학자가 등장했다!' };
    }

    /* ── 재난 ── */
    case 'lightning': {
      const r = strikeLightning(world, x, y);
      return { ok: true, brush: brushId, result: r, message: r.kills ? `⚡ 벼락! ${r.kills}명 감전` : '⚡ 벼락이 내려쳤다!' };
    }
    case 'meteor': {
      launchMeteor(world, x, y);
      return { ok: true, brush: brushId, message: '☄️ 운석이 낙하한다!' };
    }
    case 'nuke': {
      dropNuke(world, x, y);
      return { ok: true, brush: brushId, message: '☢️ 핵폭탄 투하!!' };
    }
    case 'tornado': {
      spawnTornado(world, x, y);
      return { ok: true, brush: brushId, message: '🌪️ 토네이도 상륙!' };
    }
    case 'rain': {
      const r = rainArea(world, x, y, Math.max(3.5, radius));
      return { ok: true, brush: brushId, result: r, message: `🌧️ 불 ${r.extinguished}곳 진화 · 농작물 ${r.grown}칸 성장!` };
    }
    case 'acid': {
      const r = plagueArea(world, x, y, Math.max(3.5, radius));
      return { ok: true, brush: brushId, result: r, message: `🧪 역병 안개! ${r.sick}명 감염` };
    }
    case 'blessrain': {
      const n = blessRain(world, x, y, Math.max(3.5, radius));
      return { ok: true, brush: brushId, result: { blessed: n }, message: `✨ 축복의 비! ${n}명 회복·불멸 부여` };
    }
    case 'fireworks': {
      fireworks(world, x, y);
      return { ok: true, brush: brushId, message: '🎆 축제 폭죽이 터진다!' };
    }
    case 'earthquake': {
      const r = earthquake(world, x, y);
      return { ok: true, brush: brushId, result: r, message: `💢 대지진! 균열 ${r.cracks}개` };
    }

    /* ── 문명 ── */
    case 'revolution': {
      const k = nearestKingdomTo(world, x, y, 12);
      if (!k) return { ok: false, message: '✊ 이 위치에 왕국이 없어요.' };
      const r = revolution(world, k);
      return { ok: true, brush: brushId, result: r, message: `✊ ${k.name} 혁명! ${r.government} → 새 지도자 '${r.newKing ? r.newKing.name : '없음'}'` };
    }
    case 'techup': {
      const k = nearestKingdomTo(world, x, y, 12);
      if (!k) return { ok: false, message: '🏛️ 이 위치에 왕국이 없어요.' };
      const era = techUp(world, k, true);
      return { ok: true, brush: brushId, message: `🏛️ ${k.name} → ${era} (Lv.${k.techLevel})` };
    }
    case 'war':
    case 'peace':
    case 'alliance':
      return { ok: false, message: '왕국 두 곳을 차례로 클릭해 주세요.' };
    default:
      return { ok: false, message: '준비되지 않은 브러시예요.' };
  }
}

/* 외교 브러시: 두 왕국 선택 후 적용 */
export function applyDiplomacy(world, brushId, aId, bId) {
  if (aId === bId) return { ok: false, message: '서로 다른 두 왕국을 골라 주세요.' };
  if (brushId === 'war') {
    const r = declareWar(world, aId, bId);
    return r.ok
      ? { ok: true, message: `⚔️ ${r.a.name}이(가) ${r.b.name}에 전쟁을 선포했다!` }
      : { ok: false, message: r.reason === 'already' ? '⚔️ 이미 전쟁 중인 왕국이에요.' : '⚔️ 전쟁 선포 실패' };
  }
  if (brushId === 'peace') {
    const r = makePeace(world, aId, bId);
    return r.ok
      ? { ok: true, message: `🕊️ ${r.a.name}와 ${r.b.name}이(가) 평화 협정을 맺었다!` }
      : { ok: false, message: '🕊️ 평화 협정 실패' };
  }
  if (brushId === 'alliance') {
    const r = makeAlliance(world, aId, bId);
    return r.ok
      ? { ok: true, message: `🤝 ${r.a.name}와 ${r.b.name}이(가) 동맹을 맺었다!` }
      : { ok: false, message: '🤝 동맹 실패' };
  }
  return { ok: false, message: '알 수 없는 외교 브러시예요.' };
}
