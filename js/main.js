/*
 * GOD: THE LAST AUTHORITY v3.0.0 — WorldBox Plus Edition
 * 메인 부트스트랩: 월드 · 카메라 · 렌더러 · 입력 · UI · 자동 저장
 */
import {
  APP_VERSION, BRUSH_BY_ID, BRUSH_SIZES, AUTOSAVE_REAL_SEC, KINGDOM_PALETTE
} from './config/constants.js';
import {
  createWorld, regenerateWorld, advanceWorld, updateStats, setSpeed, togglePause
} from './sim/world.js';
import { executeCommand } from './sim/commands.js';
import { applyBrush, applyDiplomacy } from './sim/brushes.js';
import {
  findCreature, nearestCreature, blessCreature, curseCreature, makeKing, makeRich,
  makeImmortal, marryCreatures, giveBirth, spawnHumans, spawnZombie, spawnDragonGroup,
  addLifeEvent
} from './sim/creatures.js';
import {
  kingdomById, revolution, techUp, worldWar, declareWar, setRelation,
  nearestKingdomTo, getKingdomSummary, ensureRivalKingdom, ensureKing,
  makePeace, makeAlliance
} from './sim/kingdoms.js';
import { addEffect } from './sim/events.js';
import {
  enterPossession, exitPossession, setPlayerMove, performPlayerAction, getJobAction, canPossess
} from './sim/playerMode.js';
import { strikeLightning } from './sim/disasters.js';
import { addHistory } from './sim/history.js';
import { loadWorldFromDB, saveWorldToDB, hasIndexedDB, formatBytes } from './sim/storage.js';
import { Camera } from './engine/camera.js';
import { Renderer } from './engine/renderer.js';
import { AudioEngine } from './engine/audio.js';
import { InputController } from './engine/input.js';
import { Toolbar } from './ui/toolbar.js';
import { Inspector } from './ui/inspector.js';
import { ChatBar } from './ui/chatBar.js';
import { GuideModal } from './ui/guideModal.js';
import { Hud } from './ui/hud.js';
import { CodexModal } from './ui/codexModal.js';
import { DiplomacyModal } from './ui/diplomacyModal.js';
import {
  applyScale, cloneCreature, purifyAll, smiteMonsters, goldenAgeAll, convertFaction,
  takeSnapshot, rewindSnapshot, toggleLaw, grabCreature, throwCreature, getSnapshots, ensureLaws
} from './sim/divine.js';
import { runPower100, runLifeEvent, POWERS100, LIFE_EVENTS } from './compat/run.js';

const byId = (id) => document.getElementById(id);

const app = {
  world: null,
  camera: new Camera(),
  renderer: null,
  audio: new AudioEngine(),
  input: null,
  toolbar: null,
  inspector: null,
  chatBar: null,
  guide: null,
  hud: null,
  codex: null,
  diplomacy: null,
  ui: {},
  state: {
    mode: 'select',          // 'select' | 'brush'
    brushId: null,
    size: 'M',
    selection: { type: null, id: 0 },
    awaitingKingdom: null,
    painting: false,
    panning: false,
    panMoved: false,
    lastPointer: { x: 0, y: 0, inside: false },
    lastBrushTime: 0,
    lastToastTime: 0,
    keys: new Set(),
    fps: 60, fpsAcc: 0, fpsFrames: 0,
    hudAcc: 0,
    saveAcc: 0,
    brushCursor: { visible: false, x: 0, y: 0, radius: 4, emoji: '', picking: false },
    joystick: { active: false, pointerId: null, dx: 0, dy: 0 },
    possJobLabel: '',
    grabbedId: 0, grabTrail: []
  }
};

/* ─────────────────────────────────────────────
   액션 레지스트리 (모든 data-action 은 여기 등록)
   ───────────────────────────────────────────── */
const ACTIONS = Object.create(null);
function action(name, fn) { ACTIONS[name] = fn; }

function runAction(name, dataset, event) {
  const fn = ACTIONS[name];
  if (!fn) { console.warn('미등록 action:', name); return; }
  try { fn(dataset || {}, event); }
  catch (err) {
    console.error('[action:' + name + ']', err);
    toast('⚠️ 오류가 발생했어요: ' + (err && err.message ? err.message : err));
  }
}

function toast(msg, ms) {
  if (app.hud) app.hud.showToast(msg, ms || 2200);
}

function refreshInspector() {
  if (!app.inspector || !app.inspector.visible) return;
  app.inspector.refresh(app.world, performance.now() + 1000);
}

/* ─────────────────────────────────────────────
   모달 관리
   ───────────────────────────────────────────── */
function anyModalOpen() {
  const u = app.ui;
  return ['guideModal', 'chronicleModal', 'mapModal', 'codexModal', 'diplomacyModal'].some((k) => u[k] && !u[k].classList.contains('hidden'));
}
function updateBackdrop() {
  if (!app.ui.backdrop) return;
  app.ui.backdrop.classList.toggle('hidden', !anyModalOpen());
}
function closeAllModals() {
  if (app.guide) app.guide.close();
  if (app.hud) { app.hud.closeChronicle(); app.hud.closeMap(); }
  if (app.codex) app.codex.close();
  if (app.diplomacy) app.diplomacy.close();
  updateBackdrop();
}

/* ─────────────────────────────────────────────
   모드 · 선택
   ───────────────────────────────────────────── */
function setModeSelect() {
  const st = app.state;
  st.mode = 'select';
  st.brushId = null;
  st.awaitingKingdom = null;
  st.painting = false;
  st.brushCursor.visible = false;
  app.toolbar.setActiveBrush(null);
  if (app.ui.selectTool) app.ui.selectTool.classList.add('active');
  app.toolbar.updateHint();
}

function pickBrush(brushId) {
  const def = BRUSH_BY_ID[brushId];
  if (!def) return;
  const st = app.state;
  st.mode = 'brush';
  st.brushId = brushId;
  st.awaitingKingdom = null;
  st.painting = false;
  app.toolbar.setActiveBrush(brushId);
  if (app.ui.selectTool) app.ui.selectTool.classList.remove('active');
  app.audio.play('click');
  if (def.mode === 'diplomacy') {
    app.toolbar.updateHint(`👉 ${def.label}: 왕국 두 곳을 차례로 탭하세요`);
  }
  updateBrushCursor();
}

function setSize(size) {
  if (!BRUSH_SIZES[size]) return;
  app.state.size = size;
  for (const btn of document.querySelectorAll('.size-btn')) {
    btn.classList.toggle('active', btn.dataset.size === size);
  }
  app.audio.play('click');
  updateBrushCursor();
}

function selectCreature(id) {
  const c = findCreature(app.world, id);
  if (!c) return;
  app.state.selection = { type: 'creature', id };
  app.inspector.showCreature(app.world, id);
}

function selectKingdom(id) {
  const k = kingdomById(app.world, id);
  if (!k) return;
  app.state.selection = { type: 'kingdom', id };
  app.inspector.showKingdom(app.world, id);
}

function clearSelection() {
  app.state.selection = { type: null, id: 0 };
  app.inspector.hide();
}

function kingdomAtPoint(x, y) {
  const w = app.world;
  const tx = Math.floor(x), ty = Math.floor(y);
  if (tx < 0 || ty < 0 || tx >= w.width || ty >= w.height) return null;
  const owner = w.owner[ty * w.width + tx];
  if (owner) return kingdomById(w, owner);
  for (let r = 1; r <= 4; r++) {
    for (let dy = -r; dy <= r; dy++) {
      for (let dx = -r; dx <= r; dx++) {
        const nx = tx + dx, ny = ty + dy;
        if (nx < 0 || ny < 0 || nx >= w.width || ny >= w.height) continue;
        const o = w.owner[ny * w.width + nx];
        if (o) return kingdomById(w, o);
      }
    }
  }
  return null;
}

function focusAt(x, y) {
  app.camera.jumpTo(x, y, app.world);
  app.audio.play('click');
}

/* ─────────────────────────────────────────────
   브러시 적용
   ───────────────────────────────────────────── */
function updateBrushCursor() {
  const st = app.state;
  const cur = st.brushCursor;
  const def = st.brushId ? BRUSH_BY_ID[st.brushId] : null;
  if (st.mode !== 'brush' || !def || !st.lastPointer.inside || app.world.player.active) {
    cur.visible = false;
    return;
  }
  const wp = app.camera.screenToWorld(st.lastPointer.x, st.lastPointer.y);
  cur.x = wp.x;
  cur.y = wp.y;
  cur.radius = def.mode === 'diplomacy' ? 1.2 : def.mode === 'point' ? 1.2 : BRUSH_SIZES[st.size].radius;
  cur.emoji = def.emoji;
  cur.picking = def.mode === 'diplomacy' && !!st.awaitingKingdom;
  cur.visible = true;
}

function applyBrushAt(worldX, worldY, isStart) {
  const st = app.state;
  const def = st.brushId ? BRUSH_BY_ID[st.brushId] : null;
  if (!def || def.mode === 'diplomacy') return;
  if (def.drag === false && !isStart) return;
  const now = performance.now();
  if (st.lastBrushTime > 0 && now - st.lastBrushTime < (def.cd || 100)) return;
  st.lastBrushTime = now;
  const radius = BRUSH_SIZES[st.size].radius;
  const res = applyBrush(app.world, def.id, worldX, worldY, { radius, size: st.size });
  updateStats(app.world);
  if (res && res.message) {
    if (isStart || def.mode === 'point' || (res.changed && res.changed > 0 && now - st.lastToastTime > 900)) {
      if (now - st.lastToastTime > 320 || isStart) {
        st.lastToastTime = now;
        toast(res.message, 1500);
      }
    }
  }
  if (def.id === 'meteor' || def.id === 'nuke' || def.id === 'tornado' || def.id === 'earthquake') {
    if (app.world.breaking) app.hud.setBreaking(app.world.breaking);
  }
}

function handleTap(pos) {
  const st = app.state;
  const wp = app.camera.screenToWorld(pos.x, pos.y);
  const def = st.brushId ? BRUSH_BY_ID[st.brushId] : null;
  if (def && def.mode === 'diplomacy') {
    const k = kingdomAtPoint(wp.x, wp.y);
    if (!k) { toast('🏳️ 왕국 영토를 탭해 주세요'); return; }
    if (!st.awaitingKingdom) {
      st.awaitingKingdom = k.id;
      app.audio.play('click');
      toast(`👉 ${k.name} 선택! 이제 상대 왕국을 탭하세요`, 2000);
      return;
    }
    const aId = st.awaitingKingdom;
    st.awaitingKingdom = null;
    const res = applyDiplomacy(app.world, def.id, aId, k.id);
    toast(res.message, 2400);
    app.audio.play('chime');
    updateStats(app.world);
    refreshInspector();
    return;
  }
  // 선택 모드
  const radiusTiles = Math.max(1.0, 18 / app.camera.zoom);
  const c = nearestCreature(app.world, wp.x, wp.y, radiusTiles, (o) => !o.dead);
  if (c) { selectCreature(c.id); app.audio.play('click'); return; }
  const k = kingdomAtPoint(wp.x, wp.y);
  if (k) { selectKingdom(k.id); app.audio.play('click'); return; }
  clearSelection();
}

/* ─────────────────────────────────────────────
   빙의(직접 조종) UI
   ───────────────────────────────────────────── */
function setupPossessionUI() {
  const world = app.world;
  const c = findCreature(world, world.player.creatureId);
  if (!c) return;
  const jobAct = getJobAction(c.role, c.job);
  const label = `${jobAct.emoji} ${jobAct.label}`;
  app.state.possJobLabel = label;
  const bar = app.ui.possBar;
  if (bar) {
    bar.innerHTML =
      `<button class="poss-btn" data-action="poss-work">💼 일하기</button>` +
      `<button class="poss-btn" data-action="poss-exercise">🏃 운동</button>` +
      `<button class="poss-btn" data-action="poss-talk">💬 대화</button>` +
      `<button class="poss-btn" data-action="poss-rob">🕶 강도</button>` +
      `<button class="poss-btn gun" data-action="poss-gun">${weaponLabel(world)}</button>` +
      `<button class="poss-btn weapon" data-action="poss-weapon">🔄 무기 교체</button>` +
      `<button class="poss-btn companion" data-action="poss-companion">👥 동료</button>` +
      `<button class="poss-btn" data-action="poss-marry">💍 결혼·출산</button>` +
      `<button class="poss-btn job" data-action="poss-job">${label}</button>` +
      `<button class="poss-btn exit" data-action="poss-exit">✝ 신의 시점</button>`;
  }
  if (app.ui.possession) app.ui.possession.classList.remove('hidden');
  document.body.classList.add('possessing');
}

function weaponLabel(world) {
  const w = world.player && world.player.weapon ? world.player.weapon : 'gun';
  const names = { fist: '👊 맨손', sword: '🗡️ 철검', gun: '🔫 총', staff: '🪄 마법지팡이' };
  return names[w] || '🔫 총/공격';
}

function updatePossWeaponLabel() {
  const world = app.world;
  if (!world.player || !world.player.active) return;
  const btn = document.querySelector('[data-action="poss-gun"]');
  if (btn) {
    const l = weaponLabel(world);
    if (btn.textContent !== l) btn.textContent = l;
  }
  const hint = app.ui.possHint;
  if (hint) {
    const c = findCreature(world, world.player.creatureId);
    const comp = c ? world.creatures.filter((o) => o.kind === 'human' && o.companionOf === c.id && !o.dead).length : 0;
    const txt = c ? `🎮 ${c.name} · Lv.${c.level || 1} ${c.title || '시민'} (XP ${Math.round(c.xp || 0)}) · ${weaponLabel(world)} · 👥 동료 ${comp}/3 — 조이스틱/WASD · F 공격 · R 무기` : '';
    if (hint.textContent !== txt) hint.textContent = txt;
  }
}

function teardownPossessionUI() {
  if (app.ui.possession) app.ui.possession.classList.add('hidden');
  document.body.classList.remove('possessing');
  const st = app.state;
  st.joystick.active = false;
  st.joystick.dx = 0; st.joystick.dy = 0;
  if (app.ui.joyKnob) app.ui.joyKnob.style.transform = 'translate(0px, 0px)';
}

function doPossess(creatureId) {
  const world = app.world;
  const res = enterPossession(world, creatureId);
  if (!res.ok) { toast(res.message); return; }
  setModeSelect();
  app.inspector.hide();
  app.state.selection = { type: null, id: 0 };
  setupPossessionUI();
  app.audio.play('chime');
  toast('🎮 직접 조종 시작! 조이스틱(PC: WASD)으로 이동 · F/버튼으로 공격', 2800);
  const c = res.creature;
  app.camera.follow(c.x, c.y, 0.016, world);
}

function exitPossess() {
  const res = exitPossession(app.world);
  teardownPossessionUI();
  if (res.ok && res.creature) {
    selectCreature(res.creature.id);
    toast('✝ 신의 시점으로 돌아왔다', 1800);
    app.audio.play('click');
  }
}

function runPossAction(actionId) {
  const world = app.world;
  if (!world.player || !world.player.active) return;
  const res = performPlayerAction(world, actionId);
  if (!res) return;
  if (res.silent) return;
  if (res.message) toast(res.message, actionId === 'gun' ? 1100 : 2000);
  if (res.ok) updateStats(world);
  if (res.fired) {
    const c = findCreature(world, world.player.creatureId);
    if (c) addLifeEvent(world, c, '', 0);
  }
  if (app.inspector.visible) refreshInspector();
}

function updatePossessionJobLabel() {
  const world = app.world;
  if (!world.player.active) return;
  const c = findCreature(world, world.player.creatureId);
  if (!c) return;
  const jobAct = getJobAction(c.role, c.job);
  const label = `${jobAct.emoji} ${jobAct.label}`;
  if (label !== app.state.possJobLabel) {
    app.state.possJobLabel = label;
    const btn = document.querySelector('[data-action="poss-job"]');
    if (btn) btn.textContent = label;
  }
}

function updatePlayerMoveInput() {
  const st = app.state;
  const world = app.world;
  if (!world.player || !world.player.active) return;
  const k = st.keys;
  let kx = (k.has('d') || k.has('ArrowRight') ? 1 : 0) - (k.has('a') || k.has('ArrowLeft') ? 1 : 0);
  let ky = (k.has('s') || k.has('ArrowDown') ? 1 : 0) - (k.has('w') || k.has('ArrowUp') ? 1 : 0);
  if (kx !== 0 || ky !== 0) {
    const len = Math.hypot(kx, ky) || 1;
    setPlayerMove(world, kx / len, ky / len);
    return;
  }
  if (st.joystick.active) {
    setPlayerMove(world, st.joystick.dx, st.joystick.dy);
  } else {
    setPlayerMove(world, 0, 0);
  }
}

/* ─────────────────────────────────────────────
   저장 · 새 맵
   ───────────────────────────────────────────── */
async function doSave(manual) {
  const res = await saveWorldToDB(app.world);
  if (res.ok) {
    if (manual) {
      toast(`💾 저장 완료! (${formatBytes(res.bytes)})`, 2000);
      app.audio.play('coin');
    }
    app.world.lastSavedAt = Date.now();
  } else if (manual) {
    toast('💾 저장 실패: ' + (res.reason === 'no-indexeddb' ? '이 브라우저에서 IndexedDB를 쓸 수 없어요' : (res.error || '알 수 없는 오류')), 2600);
  }
  return res;
}

function initialFocus(world) {
  if (world.kingdoms && world.kingdoms.length) {
    const k = world.kingdoms.slice().sort((a, b) => (b.territoryCount || 0) - (a.territoryCount || 0))[0];
    return { x: k.capitalX + 0.5, y: k.capitalY + 0.5 };
  }
  return { x: world.width / 2, y: world.height / 2 };
}

function afterRegenerate() {
  const world = app.world;
  ensureLaws(world);
  const f = initialFocus(world);
  app.camera.fitWorld(world, f.x, f.y);
  clearSelection();
  app.chatBar.clear();
  if (app.ui.selectTool) app.ui.selectTool.classList.add('active');
  app.state.mode = 'select';
  app.state.brushId = null;
  app.state.awaitingKingdom = null;
  app.toolbar.setActiveBrush(null);
  teardownPossessionUI();
  updateStats(world);
  app.hud.hideBreaking();
  app.hud.setBreaking(world.breaking);
  if (app.input) app.input.keys.clear();
  app.state.keys.clear();
}

function doRegenerate(preset) {
  const world = app.world;
  const seed = (((world.seed || 1) * 31 + 17) | 0) || 12345;
  regenerateWorld(world, preset, seed, { populate: true });
  afterRegenerate();
  closeAllModals();
  const names = { archipelago: '🏝️ 군도', continents: '🌍 세계 대륙풍', volcano: '🌋 화산 섬', snow: '❄️ 설원 대륙' };
  toast(`${names[preset] || preset} 세계가 새로 태어났다!`, 2200);
  app.audio.play('chime');
}

/* ─────────────────────────────────────────────
   시나리오 (가이드 모달 추천 노는 법)
   ───────────────────────────────────────────── */
function runScenario(id) {
  const world = app.world;
  closeAllModals();
  if (id === 'war') {
    if (world.kingdoms.length < 2) ensureRivalKingdom(world, world.kingdoms[0] || null);
    const pairs = worldWar(world);
    toast(`⚔️ 세계대전 발발! ${pairs}쌍의 왕국이 전쟁 중!`, 2500);
  } else if (id === 'zombie') {
    const ks = world.kingdoms.slice().sort((a, b) => (b.territoryCount || 0) - (a.territoryCount || 0));
    const k = ks[0];
    const cx = k ? k.capitalX + 0.5 : world.width / 2;
    const cy = k ? k.capitalY + 0.5 : world.height / 2;
    for (let i = 0; i < 35; i++) {
      const a = (i / 35) * Math.PI * 2;
      const r = 5 + (i % 5) * 2.2;
      spawnZombie(world, cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    addHistory(world, { type: 'plague', text: `좀비 35마리가 ${k ? k.name : '세상'}을(를) 덮쳤다!`, x: cx, y: cy, importance: 'major' });
    app.audio.play('roar');
    toast('🧟 좀비 아포칼립스! 물린 주민이 좀비로 변한다!', 2600);
  } else if (id === 'dragon') {
    const ks = world.kingdoms.slice().sort((a, b) => (b.territoryCount || 0) - (a.territoryCount || 0));
    const k = ks[0];
    const cx = k ? k.capitalX + 0.5 : world.width / 2;
    const cy = k ? k.capitalY + 0.5 : world.height / 2;
    spawnDragonGroup(world, cx - 9, cy - 8, 3);
    app.audio.play('roar');
    toast('🐉 드래곤 레이드! 하늘에서 드래곤 3마리가 내려온다!', 2600);
  } else if (id === 'reconcile') {
    if (world.kingdoms.length < 2) ensureRivalKingdom(world, world.kingdoms[0] || null);
    const ks = world.kingdoms.slice().sort((a, b) => (b.territoryCount || 0) - (a.territoryCount || 0));
    if (ks.length >= 2) {
      declareWar(world, ks[0].id, ks[1].id);
      setRelation(ks[0], ks[1], -100);
      addHistory(world, { type: 'war', text: `${ks[0].name}와(과) ${ks[1].name}이(가) 철천지원수가 되었다!`, x: (ks[0].capitalX + ks[1].capitalX) / 2, y: (ks[0].capitalY + ks[1].capitalY) / 2, importance: 'major' });
    }
    toast('🕊️ 원수가 된 두 왕국 — 🕊️ 평화 협정 브러시나 "평화" 명령으로 화해시켜 보세요!', 3600);
  } else if (id === 'life') {
    const ks = world.kingdoms.slice().sort((a, b) => (b.territoryCount || 0) - (a.territoryCount || 0));
    const k = ks[0];
    let c = null;
    if (k) {
      c = world.creatures.find((o) => o.kind === 'human' && o.kingdomId === k.id && o.role === 'citizen' && o.age >= 18 && o.job !== 'child' && !o.dead);
    }
    if (!c) {
      const cx = k ? k.capitalX + 0.5 : world.width / 2;
      const cy = k ? k.capitalY + 0.5 : world.height / 2;
      const r = spawnHumans(world, cx, cy, 3);
      c = r.spawned.find((o) => o.role === 'citizen') || r.spawned[0];
    }
    if (c) {
      focusAt(c.x, c.y);
      doPossess(c.id);
    }
  }
  updateStats(world);
  if (world.breaking) app.hud.setBreaking(world.breaking);
}

/* ─────────────────────────────────────────────
   데이터 액션 등록
   ───────────────────────────────────────────── */
function registerActions() {
  action('speed-0', () => { setSpeed(app.world, 0); app.audio.play('click'); });
  action('speed-1', () => { setSpeed(app.world, 1); app.audio.play('click'); });
  action('speed-3', () => { setSpeed(app.world, 3); app.audio.play('click'); });
  action('speed-8', () => { setSpeed(app.world, 8); app.audio.play('click'); });

  action('toggle-sound', () => {
    app.audio.unlock();
    const on = app.audio.toggle();
    app.hud.update(app.world, app.state.fps, on);
    toast(on ? '🔊 효과음 켜짐' : '🔇 효과음 꺼짐', 1400);
  });

  action('save-world', () => { doSave(true); });

  action('open-chronicle', () => {
    app.audio.play('click');
    app.hud.openChronicle(app.world);
    updateBackdrop();
  });

  action('open-map', () => {
    app.audio.play('click');
    app.hud.openMap();
    updateBackdrop();
  });

  action('open-guide', () => {
    app.audio.play('click');
    app.guide.open();
    updateBackdrop();
  });

  action('close-modal', () => { closeAllModals(); });

  action('select-tool', () => { setModeSelect(); app.audio.play('click'); });
  action('brush-tab', (ds) => { app.toolbar.setCategory(ds.cat); app.audio.play('click'); });
  action('brush-pick', (ds) => { pickBrush(ds.brush); app.state.lastBrushTime = 0; });
  action('size-btn', (ds) => { setSize(ds.size); });

  action('guide-tab', (ds) => { app.guide.setTab(ds.tab); app.audio.play('click'); });
  action('scenario', (ds) => { runScenario(ds.scenario); });

  action('map-preset', (ds) => { doRegenerate(ds.preset); });
  action('chron-filter', (ds) => { app.hud.setChronFilter(ds.filter, app.world); app.audio.play('click'); });

  action('event-jump', (ds) => {
    focusAt(Number(ds.x) + 0.5, Number(ds.y) + 0.5);
    closeAllModals();
    app.hud.hideBreaking();
  });

  action('bn-open', (ds) => {
    const x = Number(ds.x || 0), y = Number(ds.y || 0);
    if (Number.isFinite(x) && Number.isFinite(y) && (x || y)) {
      focusAt(x + 0.5, y + 0.5);
      toast('📍 속보 현장으로 이동!', 1500);
    }
    app.hud.hideBreaking();
  });

  action('chat-example', (ds) => {
    closeAllModals();
    if (ds.command) app.chatBar.fillAndSubmit(ds.command);
  });
  action('chat-send', () => { app.chatBar.submit(); });

  /* ── 인스펙터: 생물 ── */
  action('insp-close', () => { clearSelection(); });
  action('kinsp-close', () => { clearSelection(); });

  action('insp-bless', () => {
    const c = selectedCreature();
    if (!c) return;
    blessCreature(app.world, c);
    toast(`✨ ${c.name}에게 축복을 내렸다!`, 1600);
    updateStats(app.world);
    refreshInspector();
  });

  action('insp-curse', () => {
    const c = selectedCreature();
    if (!c) return;
    const res = curseCreature(app.world, c);
    toast(res.turnedToMurderer ? `💀 ${c.name} — 저주에 걸려 살인마가 되었다!` : `💀 ${c.name}에게 저주를 내렸다...`, 2000);
    updateStats(app.world);
    refreshInspector();
  });

  action('insp-king', () => {
    const c = selectedCreature();
    if (!c || c.kind !== 'human') return;
    const k = makeKing(app.world, c);
    toast(`👑 ${c.name}이(가) ${k ? k.name : ''}의 왕이 되었다!`, 2000);
    updateStats(app.world);
    refreshInspector();
  });

  action('insp-rich', () => {
    const c = selectedCreature();
    if (!c) return;
    const w = makeRich(app.world, c, 5000);
    toast(`💰 ${c.name}에게 황금을 쏟아부었다! (${w}G)`, 1700);
    app.audio.play('coin');
    refreshInspector();
  });

  action('insp-immortal', () => {
    const c = selectedCreature();
    if (!c) return;
    makeImmortal(app.world, c);
    toast(`♾ ${c.name}이(가) 불멸의 존재가 되었다!`, 1800);
    refreshInspector();
  });

  action('insp-marry', () => {
    const c = selectedCreature();
    if (!c || c.kind !== 'human') return;
    let spouse = c.spouseId ? findCreature(app.world, c.spouseId) : null;
    if (c.spouseId && !spouse) c.spouseId = 0;
    if (!spouse) {
      const partner = nearestCreature(app.world, c.x, c.y, 14, (o) =>
        o.id !== c.id && o.kind === 'human' && !o.dead && !o.spouseId && o.role !== 'murderer' &&
        o.job !== 'child' && o.age >= 18 && c.age >= 18 && o.gender !== c.gender
      ) || nearestCreature(app.world, c.x, c.y, 999, (o) =>
        o.id !== c.id && o.kind === 'human' && !o.dead && !o.spouseId && o.role !== 'murderer' &&
        o.job !== 'child' && o.age >= 18 && c.age >= 18 && o.gender !== c.gender && o.kingdomId === c.kingdomId
      );
      if (!partner) { toast('💍 결혼할 미혼 상대가 없어요'); return; }
      if (!marryCreatures(app.world, c, partner)) { toast('💍 결혼할 수 없어요'); return; }
      spouse = partner;
    }
    const mother = c.gender === 'f' ? c : spouse;
    const father = c.gender === 'f' ? spouse : c;
    const kid = giveBirth(app.world, mother, father);
    toast(kid ? `💍 ${c.name} ♥ ${spouse.name} → 👶 '${kid.name}' 탄생! (특성 유전)` : `💍 ${c.name}와(과) ${spouse.name}이(가) 부부가 되었다!`, 2400);
    app.audio.play('chime');
    updateStats(app.world);
    refreshInspector();
  });

  action('insp-murderer', () => {
    const c = selectedCreature();
    if (!c || c.kind !== 'human' || c.role === 'murderer') return;
    const k = c.kingdomId ? kingdomById(app.world, c.kingdomId) : null;
    if (k && k.kingId === c.id) { k.kingId = 0; }
    c.role = 'murderer';
    c.job = 'murderer';
    c.kingdomId = 0;
    c.mood = 0;
    addLifeEvent(app.world, c, '🔪 살인마로 변했다');
    addHistory(app.world, { type: 'murder', text: `'${c.name}'이(가) 살인마로 변했다!`, x: c.x, y: c.y, importance: 'minor' });
    if (k && !k.kingId) ensureKing(app.world, k);
    toast(`🔪 ${c.name}이(가) 살인마가 되었다!`, 1900);
    app.audio.play('bite');
    updateStats(app.world);
    refreshInspector();
  });

  action('insp-lightning', () => {
    const c = selectedCreature();
    if (!c) return;
    strikeLightning(app.world, c.x, c.y);
    toast(`⚡ ${c.name}에게 번개가 내리쳤다!`, 1800);
    updateStats(app.world);
    refreshInspector();
  });

  action('insp-possess', () => {
    const c = selectedCreature();
    if (!c || !canPossess(c)) { toast('🎮 인간 주민에게만 빙의할 수 있어요'); return; }
    doPossess(c.id);
  });

  /* ── 인스펙터: 왕국 ── */
  action('kinsp-rev', () => {
    const k = selectedKingdom();
    if (!k) return;
    const r = revolution(app.world, k);
    if (r) toast(`✊ ${k.name} 혁명! ${r.government} → 새 지도자 '${r.newKing ? r.newKing.name : '없음'}'`, 2500);
    updateStats(app.world);
    app.inspector.showKingdom(app.world, k.id);
  });
  action('kinsp-tech', () => {
    const k = selectedKingdom();
    if (!k) return;
    const era = techUp(app.world, k, true);
    toast(`🏛️ ${k.name} → ${era} (Lv.${k.techLevel})`, 2200);
    app.inspector.showKingdom(app.world, k.id);
  });
  action('kinsp-focus', () => {
    const k = selectedKingdom();
    if (!k) return;
    focusAt(k.capitalX + 0.5, k.capitalY + 0.5);
    toast(`🎯 ${k.name} 수도로 이동`, 1400);
  });

  /* ── 빙의 액션 바 ── */
  action('poss-work', () => runPossAction('work'));
  action('poss-exercise', () => runPossAction('exercise'));
  action('poss-talk', () => runPossAction('talk'));
  action('poss-rob', () => runPossAction('rob'));
  action('poss-gun', () => runPossAction('gun'));
  action('poss-marry', () => runPossAction('marry'));
  action('poss-job', () => runPossAction('job'));
  action('poss-weapon', () => runPossAction('weapon'));
  action('poss-companion', () => runPossAction('recruit'));
  action('poss-exit', () => exitPossess());

  /* ── ✨ 신의 도감 (권능 100 · 사건 240 · 법칙) ── */
  action('open-codex', (ds) => {
    app.audio.play('click');
    app.codex.open(app.world, ds && ds.tab ? ds.tab : undefined);
    updateBackdrop();
  });
  action('codex-tab', (ds) => { app.codex.setTab(ds.tab); app.audio.play('click'); });
  action('codex-cat', (ds) => { app.codex.setCat(ds.cat); app.audio.play('click'); });

  action('codex-power', (ds) => {
    const n = Number(ds.n);
    const target = targetForPower(app.world);
    const res = runPower100(app.world, n, target, null);
    afterPowerUI(res);
  });

  action('codex-event', (ds) => {
    const id = Number(ds.id);
    const sel = app.state.selection && app.state.selection.type ? app.state.selection : null;
    const res = runLifeEvent(app.world, id, sel);
    afterPowerUI(res);
  });

  action('codex-law', (ds) => {
    const r = toggleLaw(app.world, ds.law);
    toast(r.message, 2200);
    app.audio.play('click');
    app.codex.render();
  });

  action('codex-random', () => {
    if (app.codex.tab === 'events') {
      const ev = LIFE_EVENTS[Math.floor(Math.random() * LIFE_EVENTS.length)];
      const sel = app.state.selection && app.state.selection.type ? app.state.selection : null;
      afterPowerUI(runLifeEvent(app.world, ev.id, sel));
    } else if (app.codex.tab === 'laws') {
      const laws = app.world.laws || {};
      const keys = Object.keys(laws);
      const id = keys[Math.floor(Math.random() * keys.length)];
      const r = toggleLaw(app.world, id);
      toast(r.message, 2200);
      app.codex.render();
    } else {
      const p = POWERS100[Math.floor(Math.random() * POWERS100.length)];
      afterPowerUI(runPower100(app.world, p.n, targetForPower(app.world), null));
    }
    app.audio.play('chime');
  });

  /* ── 🏳 외교 모달 ── */
  action('open-diplomacy', () => {
    app.audio.play('click');
    app.diplomacy.open(app.world);
    updateBackdrop();
  });
  action('dip-act', (ds) => {
    const a = Number(ds.a), b = Number(ds.b), act = ds.act;
    const r = act === 'war' ? declareWar(app.world, a, b) : act === 'peace' ? makePeace(app.world, a, b, { force: true }) : makeAlliance(app.world, a, b);
    if (act === 'war') toast(r.ok ? `⚔️ ${r.a.name}이(가) ${r.b.name}에 전쟁을 선포했다!` : (r.reason === 'law' ? '🕊️ 전쟁 금지 법칙이 켜져 있어요!' : '⚔️ 이미 전쟁 중이에요.'), 2200);
    else if (act === 'peace') toast(r.ok ? `🕊️ ${r.a.name}와(과) ${r.b.name}이(가) 평화 협정을 맺었다!` : '🕊️ 평화 협정 실패', 2200);
    else toast(r.ok ? `🤝 ${r.a.name}와(과) ${r.b.name}이(가) 동맹을 맺었다!` : '🤝 동맹 실패', 2200);
    app.audio.play(act === 'war' ? 'thunder' : 'chime');
    updateStats(app.world);
    app.diplomacy.render(app.world);
  });
  action('dip-rev', (ds) => {
    const k = kingdomById(app.world, Number(ds.a));
    if (!k) return;
    const r = revolution(app.world, k);
    if (r) toast(`✊ ${k.name} 혁명! ${r.government} → 새 지도자 '${r.newKing ? r.newKing.name : '없음'}'`, 2400);
    updateStats(app.world);
    app.diplomacy.render(app.world);
  });
  action('dip-focus', (ds) => {
    const k = kingdomById(app.world, Number(ds.a));
    if (!k) return;
    focusAt(k.capitalX + 0.5, k.capitalY + 0.5);
    closeAllModals();
    toast(`🎯 ${k.name} 수도로 이동`, 1400);
  });
  action('dip-tech', (ds) => {
    const k = kingdomById(app.world, Number(ds.a));
    if (!k) return;
    const era = techUp(app.world, k, true);
    toast(`🏛️ ${k.name} → ${era} (Lv.${k.techLevel})`, 2200);
    app.diplomacy.render(app.world);
  });

  /* ── ✏️ 이름 변경 (인스펙터 인라인 입력) ── */
  action('insp-rename-open', () => {
    app.inspector.editing = true; app.inspector.editKind = 'creature';
    refreshInspectorNow();
    const inp = document.querySelector('#insp-rename-input');
    if (inp) { inp.focus(); inp.select(); }
    bindRenameInput(inp, () => ACTIONS['insp-rename-save'](), () => ACTIONS['insp-rename-cancel']());
  });
  action('insp-rename-cancel', () => { app.inspector.editing = false; refreshInspectorNow(); });
  action('insp-rename-save', () => {
    const inp = document.querySelector('#insp-rename-input');
    const c = selectedCreature();
    if (!inp || !c) { app.inspector.editing = false; refreshInspectorNow(); return; }
    const name = String(inp.value || '').replace(/\s+/g, ' ').trim().slice(0, 24);
    if (!name) { toast('✏️ 이름이 비어 있어요 (1~24자)', 1800); return; }
    renameCreature(app.world, c, name);
    app.inspector.editing = false;
    refreshInspectorNow();
  });
  action('kinsp-rename-open', () => {
    app.inspector.editing = true; app.inspector.editKind = 'kingdom';
    refreshInspectorNow();
    const inp = document.querySelector('#kinsp-rename-input');
    if (inp) { inp.focus(); inp.select(); }
    bindRenameInput(inp, () => ACTIONS['kinsp-rename-save'](), () => ACTIONS['kinsp-rename-cancel']());
  });
  action('kinsp-rename-cancel', () => { app.inspector.editing = false; refreshInspectorNow(); });
  action('kinsp-rename-save', () => {
    const inp = document.querySelector('#kinsp-rename-input');
    const k = selectedKingdom();
    if (!inp || !k) { app.inspector.editing = false; refreshInspectorNow(); return; }
    const name = String(inp.value || '').replace(/\s+/g, ' ').trim().slice(0, 24);
    if (!name) { toast('✏️ 왕국 이름이 비어 있어요 (1~24자)', 1800); return; }
    renameKingdom(app.world, k, name);
    app.inspector.editing = false;
    refreshInspectorNow();
  });

  action('insp-convert', () => {
    const c = selectedCreature();
    if (!c) return;
    const r = convertFaction(app.world, c);
    toast(r.message, 2000);
    if (r.ok) app.audio.play('chime');
    updateStats(app.world);
    refreshInspectorNow();
  });
}

/* 인스펙터 이름 입력: Enter=저장, Esc=취소 */
function bindRenameInput(inp, onSave, onCancel) {
  if (!inp) return;
  inp.addEventListener('keydown', (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') { e.preventDefault(); onSave(); }
    else if (e.key === 'Escape') { e.preventDefault(); onCancel(); }
  });
}

function refreshInspectorNow() {
  if (!app.inspector) return;
  if (app.state.selection.type === 'creature') app.inspector.showCreature(app.world, app.state.selection.id, { quiet: true });
  else if (app.state.selection.type === 'kingdom') app.inspector.showKingdom(app.world, app.state.selection.id, { quiet: true });
}

function renameCreature(world, c, name) {
  const old = c.name;
  c.name = name;
  addLifeEvent(world, c, `✏️ 이름이 '${old}'에서 '${name}'(으)로 바뀌었다`);
  addHistory(world, { type: 'event', text: `✏️ '${old}'의 이름이 '${name}'(으)로 바뀌었다`, x: c.x, y: c.y, importance: 'minor' });
  addEffect(world, { type: 'ring', x: c.x, y: c.y, radius: 1.6, dur: 0.6, color: '#ffd75e' });
  toast(`✏️ '${old}' → '${name}' 이름을 바꿨다!`, 1900);
  app.audio.play('chime');
  if (world.player && world.player.active && world.player.creatureId === c.id) updatePossWeaponLabel();
}

function renameKingdom(world, k, name) {
  const old = k.name;
  k.name = name;
  addHistory(world, { type: 'kingdom', text: `✏️ 왕국 '${old}'의 이름이 '${name}'(으)로 바뀌었다`, x: k.capitalX, y: k.capitalY, importance: 'minor' });
  addEffect(world, { type: 'ring', x: k.capitalX + 0.5, y: k.capitalY + 0.5, radius: 4, dur: 0.8, color: k.color });
  toast(`✏️ 왕국 '${old}' → '${name}'`, 1900);
  app.audio.play('chime');
}

function targetForPower(world) {
  const sel = app.state.selection;
  if (sel && sel.type === 'creature' && sel.id) return { kind: 'human', id: sel.id };
  if (sel && sel.type === 'kingdom' && sel.id) return { kind: 'country', id: sel.id };
  return null;
}

function afterPowerUI(res) {
  if (res && res.message) toast(res.message, 2600);
  app.audio.play(res && res.ok ? 'chime' : 'click');
  updateStats(app.world);
  if (res && res.openHistory) { app.hud.openChronicle(app.world); updateBackdrop(); }
  if (app.world.breaking) app.hud.setBreaking(app.world.breaking);
  refreshInspector();
  if (app.codex && !app.ui.codexModal.classList.contains('hidden')) app.codex.lastWorld = app.world;
}

function selectedCreature() {
  const sel = app.state.selection;
  if (!sel || sel.type !== 'creature') return null;
  return findCreature(app.world, sel.id);
}
function selectedKingdom() {
  const sel = app.state.selection;
  if (!sel || sel.type !== 'kingdom') return null;
  return kingdomById(app.world, sel.id);
}

/* ─────────────────────────────────────────────
   입력 배선
   ───────────────────────────────────────────── */
function bindInput() {
  const canvas = app.ui.canvas;
  const input = app.input;
  const st = app.state;

  input.on('down', (pos, meta) => {
    st.lastPointer = { x: pos.x, y: pos.y, inside: true };
    if (app.world.player.active) {
      // 빙의 중: 캔버스 탭은 무시 (카메라는 캐릭터 추적)
      return;
    }
    if (st.mode === 'brush' && st.brushId) {
      const def = BRUSH_BY_ID[st.brushId];
      if (def && def.id === 'grab') {
        // 🤏 손가락으로 생물 집어 올리기
        const wp = app.camera.screenToWorld(pos.x, pos.y);
        const c = nearestCreature(app.world, wp.x, wp.y, Math.max(2.4, 26 / app.camera.zoom), (o) => !o.dead);
        if (c) {
          st.grabbedId = c.id;
          grabCreature(app.world, c);
          st.grabTrail = [{ x: wp.x, y: wp.y, t: performance.now() }];
          app.audio.play('pop');
          toast(`🤏 '${c.name}'을(를) 집었다! 떼는 방향으로 던져 보세요`, 1500);
          return;
        }
        toast('🤏 집을 생물이 없어요', 1200);
        return;
      }
      if (def && def.mode !== 'diplomacy') {
        st.painting = true;
        const wp = app.camera.screenToWorld(pos.x, pos.y);
        applyBrushAt(wp.x, wp.y, true);
        updateBrushCursor();
        return;
      }
    }
    st.panning = true;
    st.panMoved = false;
  });

  input.on('move', (pos, delta, moved) => {
    st.lastPointer = { x: pos.x, y: pos.y, inside: true };
    if (app.world.player.active) return;
    if (st.grabbedId) {
      const c = findCreature(app.world, st.grabbedId);
      const wp = app.camera.screenToWorld(pos.x, pos.y);
      if (c && !c.dead) {
        c.x = Math.max(0.5, Math.min(app.world.width - 0.5, wp.x));
        c.y = Math.max(0.5, Math.min(app.world.height - 0.5, wp.y));
        c.animPhase += 0.5; c.moving = true;
        st.grabTrail.push({ x: wp.x, y: wp.y, t: performance.now() });
        if (st.grabTrail.length > 8) st.grabTrail.shift();
      } else { st.grabbedId = 0; }
      updateBrushCursor();
      return;
    }
    if (st.painting && st.brushId) {
      const wp = app.camera.screenToWorld(pos.x, pos.y);
      applyBrushAt(wp.x, wp.y, false);
      updateBrushCursor();
      return;
    }
    if (st.panning) {
      if (Math.abs(delta.x) + Math.abs(delta.y) > 0.01) {
        app.camera.panByPixels(delta.x, delta.y, app.world);
        if (moved) st.panMoved = true;
      }
    }
    updateBrushCursor();
  });

  input.on('up', (pos, info) => {
    if (st.grabbedId) {
      const c = findCreature(app.world, st.grabbedId);
      st.grabbedId = 0;
      if (c && !c.dead) {
        // 최근 궤적에서 던지는 속도 계산 (타일/초)
        const trail = st.grabTrail || [];
        let vx = 0, vy = 0;
        if (trail.length >= 2) {
          const a = trail[0], b = trail[trail.length - 1];
          const dt = Math.max(0.016, (b.t - a.t) / 1000);
          vx = ((b.x - a.x) / dt) * 0.75;
          vy = ((b.y - a.y) / dt) * 0.75;
        }
        const r = throwCreature(app.world, c, vx, vy);
        if (r) toast(`🤏 '${c.name}'을(를) ${Math.round(Math.hypot(vx, vy))}의 힘으로 던졌다!`, 1400);
      }
      st.grabTrail = [];
      return;
    }
    if (st.painting) {
      st.painting = false;
      return;
    }
    if (st.panning) {
      st.panning = false;
      const wasTap = !info.moved && info.elapsed < 450 && !st.panMoved;
      if (wasTap && !app.world.player.active) handleTap(pos);
    }
  });

  input.on('cancel', () => {
    st.painting = false;
    st.panning = false;
  });

  input.on('pinch', (scale, mid, pan) => {
    app.camera.zoomAt(mid.x, mid.y, scale, app.world);
    app.camera.panByPixels(pan.x, pan.y, app.world);
    updateBrushCursor();
  });

  input.on('wheel', (deltaY, pos) => {
    const factor = Math.exp(-deltaY * 0.0014);
    app.camera.zoomAt(pos.x, pos.y, factor, app.world);
    st.lastPointer = { x: pos.x, y: pos.y, inside: true };
    updateBrushCursor();
  });

  input.on('rightDrag', (dx, dy) => {
    app.camera.panByPixels(dx, dy, app.world);
  });

  input.on('keyDown', (key, e) => {
    st.keys.add(key);
    app.audio.unlock();
    if (key === ' ') {
      if (e) e.preventDefault();
      togglePause(app.world);
      app.audio.play('click');
      return;
    }
    if (key === 'Enter') {
      if (!app.world.player.active) { app.chatBar.focus(); if (e) e.preventDefault(); }
      return;
    }
    if (key === 'h' || key === '?') {
      if (app.ui.guideModal && !app.ui.guideModal.classList.contains('hidden')) closeAllModals();
      else { app.guide.open(); updateBackdrop(); }
      return;
    }
    if (key === 'Escape') {
      if (anyModalOpen()) closeAllModals();
      else if (app.world.player.active) exitPossess();
      else if (app.state.selection.type) clearSelection();
      return;
    }
    if (key === 'q') { setModeSelect(); return; }
    if (key === '1') { setSpeed(app.world, 1); return; }
    if (key === '3') { setSpeed(app.world, 3); return; }
    if (key === '8') { setSpeed(app.world, 8); return; }
    if (key === '0') { setSpeed(app.world, 0); return; }
    if (key === 'f') {
      if (app.world.player.active) runPossAction('gun');
      return;
    }
    if (key === 'r') {
      if (app.world.player.active) runPossAction('weapon');
      return;
    }
  });

  input.on('keyUp', (key) => {
    st.keys.delete(key);
  });

  // 포인터가 캔버스를 벗어날 때 브러시 커서 숨김
  canvas.addEventListener('pointerleave', () => {
    st.lastPointer.inside = false;
    st.brushCursor.visible = false;
  });
  canvas.addEventListener('pointerenter', () => { st.lastPointer.inside = true; });

  // 첫 제스처에 오디오 잠금 해제
  const unlock = () => app.audio.unlock();
  document.addEventListener('pointerdown', unlock, { once: true });
  document.addEventListener('keydown', unlock, { once: true });
}

function bindJoystick() {
  const joy = app.ui.joystick;
  const knob = app.ui.joyKnob;
  if (!joy || !knob) return;
  const st = app.state;
  const centerOf = () => {
    const r = joy.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2, radius: r.width / 2 };
  };
  const update = (e) => {
    const c = centerOf();
    let dx = e.clientX - c.x, dy = e.clientY - c.y;
    const len = Math.hypot(dx, dy);
    const max = c.radius * 0.72;
    if (len > max) { dx = (dx / len) * max; dy = (dy / len) * max; }
    knob.style.transform = `translate(${dx}px, ${dy}px)`;
    const nx = dx / max, ny = dy / max;
    st.joystick.dx = Math.max(-1, Math.min(1, nx));
    st.joystick.dy = Math.max(-1, Math.min(1, ny));
  };
  joy.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    try { joy.setPointerCapture(e.pointerId); } catch (_) { /* 지원 안 하면 무시 */ }
    st.joystick.active = true;
    st.joystick.pointerId = e.pointerId;
    update(e);
  });
  joy.addEventListener('pointermove', (e) => {
    if (!st.joystick.active || e.pointerId !== st.joystick.pointerId) return;
    e.preventDefault();
    update(e);
  });
  const end = (e) => {
    if (e.pointerId !== st.joystick.pointerId) return;
    st.joystick.active = false;
    st.joystick.pointerId = null;
    st.joystick.dx = 0; st.joystick.dy = 0;
    knob.style.transform = 'translate(0px, 0px)';
  };
  joy.addEventListener('pointerup', end);
  joy.addEventListener('pointercancel', end);
}

/* ─────────────────────────────────────────────
   리사이즈
   ───────────────────────────────────────────── */
function resize() {
  const w = window.innerWidth;
  const h = window.innerHeight;
  app.renderer.resize(w, h);
  app.camera.setViewport(w, h);
  if (app.world) {
    const fitZoom = Math.min(w / app.world.width, h / app.world.height) * 0.92;
    app.camera.minZoom = Math.max(3.5, fitZoom);
    app.camera.clamp(app.world);
  }
}

/* ─────────────────────────────────────────────
   메인 루프
   ───────────────────────────────────────────── */
let lastFrame = 0;
function frame(now) {
  const dtReal = Math.min(0.1, Math.max(0.001, (now - lastFrame) / 1000 || 0.016));
  lastFrame = now;
  const world = app.world;
  const st = app.state;
  const cam = app.camera;

  // 빙의: 카메라 추적 + 이동 입력
  if (world.player.active) {
    const c = findCreature(world, world.player.creatureId);
    if (c) cam.follow(c.x, c.y, dtReal, world);
    updatePlayerMoveInput();
  } else {
    // WASD / 방향키 카메라 이동
    const k = st.keys;
    const kx = (k.has('d') || k.has('ArrowRight') ? 1 : 0) - (k.has('a') || k.has('ArrowLeft') ? 1 : 0);
    const ky = (k.has('s') || k.has('ArrowDown') ? 1 : 0) - (k.has('w') || k.has('ArrowUp') ? 1 : 0);
    if (kx || ky) {
      cam.panByTiles(kx * 16 * dtReal, ky * 16 * dtReal, world);
    }
  }

  advanceWorld(world, dtReal);

  // 효과음 큐 소비
  if (world.sfxQueue && world.sfxQueue.length) {
    const q = world.sfxQueue.splice(0, world.sfxQueue.length);
    for (const name of q) app.audio.play(name);
  }

  // FPS
  st.fpsAcc += dtReal;
  st.fpsFrames++;
  if (st.fpsAcc >= 0.5) {
    st.fps = st.fpsFrames / st.fpsAcc;
    st.fpsAcc = 0;
    st.fpsFrames = 0;
  }

  updateBrushCursor();

  app.renderer.render(world, cam, now / 1000, {
    selection: st.selection,
    brushCursor: st.brushCursor
  });

  // HUD · 인스펙터 갱신 (초당 5회)
  st.hudAcc += dtReal;
  if (st.hudAcc >= 0.2) {
    st.hudAcc = 0;
    app.hud.update(world, st.fps, app.audio.enabled);
    if (world.breaking) app.hud.setBreaking(world.breaking);
    app.inspector.refresh(world, now);
    updatePossessionJobLabel();
    updatePossWeaponLabel();
  }

  // 자동 저장
  st.saveAcc += dtReal;
  if (st.saveAcc >= AUTOSAVE_REAL_SEC) {
    st.saveAcc = 0;
    doSave(false);
  }

  requestAnimationFrame(frame);
}

/* ─────────────────────────────────────────────
   부트스트랩
   ───────────────────────────────────────────── */
async function boot() {
  app.ui = {
    canvas: byId('game-canvas'),
    selectTool: byId('select-tool'),
    inspector: byId('inspector'),
    possession: byId('possession-ui'),
    joystick: byId('joystick'),
    joyKnob: byId('joystick-knob'),
    possBar: byId('poss-action-bar'),
    possHint: byId('poss-hint'),
    chatLog: byId('chat-log'),
    dock: byId('dock'),
    catTabs: byId('cat-tabs'),
    brushHint: byId('brush-hint'),
    brushRow: byId('brush-row'),
    chatBar: byId('chat-bar'),
    chatInput: byId('chat-input'),
    toast: byId('toast'),
    backdrop: byId('modal-backdrop'),
    guideModal: byId('guide-modal'),
    chronicleModal: byId('chronicle-modal'),
    mapModal: byId('map-modal'),
    codexModal: byId('codex-modal'),
    diplomacyModal: byId('diplomacy-modal'),
    breaking: byId('breaking-news')
  };

  app.renderer = new Renderer(app.ui.canvas);
  resize();

  // UI 구성
  app.toolbar = new Toolbar({ tabsEl: app.ui.catTabs, brushRowEl: app.ui.brushRow, hintEl: app.ui.brushHint });
  app.inspector = new Inspector(app.ui.inspector);
  app.chatBar = new ChatBar({ formEl: app.ui.chatBar, inputEl: app.ui.chatInput, logEl: app.ui.chatLog });
  app.guide = new GuideModal(app.ui.guideModal);
  app.codex = new CodexModal(app.ui.codexModal);
  app.diplomacy = new DiplomacyModal(app.ui.diplomacyModal);
  app.hud = new Hud({
    year: byId('badge-year'),
    population: byId('badge-pop'),
    kingdoms: byId('badge-kingdoms'),
    fps: byId('badge-fps'),
    soundBtn: byId('btn-sound'),
    breaking: byId('breaking-news'),
    toast: byId('toast'),
    chronicle: byId('chronicle-modal'),
    map: byId('map-modal'),
    speedBtns: Array.from(document.querySelectorAll('.speed-btn'))
  });

  // 월드 불러오기 또는 새로 생성
  let world = null;
  if (hasIndexedDB()) {
    try {
      const loaded = await loadWorldFromDB();
      if (loaded.ok && loaded.world) world = loaded.world;
    } catch (e) { world = null; }
  }
  if (!world) world = createWorld({ preset: 'archipelago' });
  ensureLaws(world);
  world.boats = world.boats || [];
  world.graveyard = world.graveyard || [];
  app.world = world;

  // 카메라 초기 위치
  const f = initialFocus(world);
  app.camera.fitWorld(world, f.x, f.y);

  // 입력
  app.input = new InputController(app.ui.canvas);
  bindInput();
  bindJoystick();

  // 액션 & 위임 클릭
  registerActions();
  document.addEventListener('click', (e) => {
    const el = e.target.closest('[data-action]');
    if (!el) return;
    if (el.tagName === 'A' && el.getAttribute('href') === '#') e.preventDefault();
    runAction(el.dataset.action, el.dataset, e);
  });

  // 채팅 명령
  app.chatBar.onSubmit = (text) => {
    app.audio.unlock();
    app.chatBar.addUser(text);
    const center = app.camera.screenToWorld(app.renderer.cssW / 2, app.renderer.cssH / 2);
    const ctx = {
      at: { x: center.x, y: center.y },
      focus: (x, y) => focusAt(x, y),
      onRegenerate: () => afterRegenerate(),
      selection: app.state.selection,
      selectedId: app.state.selection && app.state.selection.type === 'creature' ? app.state.selection.id : 0
    };
    const res = executeCommand(app.world, text, ctx);
    app.chatBar.addGod(res.reply, res.ok ? null : res.suggestions);
    updateStats(app.world);
    if (app.world.breaking) app.hud.setBreaking(app.world.breaking);
    refreshInspector();
    // 이름 변경·이름표 즉시 반영
    if (app.state.selection && app.state.selection.type) refreshInspectorNow();
    if (res && res.results) {
      const opened = res.results.find((r) => r && r.result && r.result.openHistory);
      if (opened) { app.hud.openChronicle(app.world); updateBackdrop(); }
    }
  };

  // 새 맵·초기화 후 카메라 재조정 등록
  app.onRegenerate = afterRegenerate;

  // 창 크기 변경
  window.addEventListener('resize', resize);
  window.addEventListener('orientationchange', () => setTimeout(resize, 120));
  if (window.visualViewport) window.visualViewport.addEventListener('resize', resize);

  // 백그라운드 자동 일시정지 + 저장
  document.addEventListener('visibilitychange', () => {
    const w = app.world;
    if (document.hidden) {
      if (w.speed > 0) {
        w.lastSpeed = w.speed;
        w.speed = 0;
        w._autoPaused = true;
      }
      doSave(false);
    } else if (w._autoPaused) {
      w._autoPaused = false;
      toast('⏸ 백그라운드에서 돌아왔어요 — 일시정지 중 (Space 또는 ▶로 재개)', 2600);
    }
  });

  // 초기 상태
  app.toolbar.updateHint();
  updateStats(world);
  app.hud.update(world, 60, app.audio.enabled);
  if (world.breaking) app.hud.setBreaking(world.breaking);

  // 첫 방문 : 10초 시작법을 살짝 안내 (가이드 자동 열지 않음 — 배너 토스트만)
  setTimeout(() => {
    toast('👑 GOD v3.1 — ✨ 도감(권능 100·사건 240·법칙) · 🏳 외교 · ⚡ 절대권능이 추가됐어요!', 4600);
  }, 600);

  // 디버그/점검용 핸들
  window.__GTLA__ = app;

  lastFrame = performance.now();
  requestAnimationFrame(frame);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', () => { boot().catch(onBootError); });
} else {
  boot().catch(onBootError);
}

function onBootError(err) {
  console.error('부트 오류:', err);
  const el = byId('fatal-text');
  if (el) {
    el.textContent = String(err && err.message ? err.message : err);
    const scr = byId('fatal-screen');
    if (scr) scr.classList.remove('hidden');
  }
}

void APP_VERSION;
void KINGDOM_PALETTE;
