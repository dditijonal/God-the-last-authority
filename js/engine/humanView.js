/*
 * PHASE 5 — 인간 시점 3D 환경 (v2.0.0 대업그레이드 · 밝은 셀 셰이딩/카툰 스타일)
 *  - 캔버스 절차 텍스처: 건물 창문/간판/콘크리트 벽면, 아스팔트 차선, 보도블록, 잔디, 타일 광장, 꽃밭
 *  - MeshToonMaterial(계단식 gradientMap 4단계) + 캐릭터/주요 소품 외곽선(inverted hull)
 *  - 관절형 캐릭터: 캔버스 애니풍 얼굴(눈·눈썹·웃는 입·볼터치) + 머리카락/앞머리/리본 + 옷/치마·바지/부츠
 *  - 스카이돔 그라데이션 + 태양/달 원반 + 구름 레이어 + 별 + 시간대(아침/낮/노을/밤) 색온도
 *  - 분수 광장 · 가로수 · 가로등(빛 번짐) · 벤치 · 꽃 · 덤불
 *  - 날씨(비/눈/폭풍 번개/태풍/가뭄) + 대재난(지진 흔들림/운석/화산/홍수/역병/핵폭발) 실시간 연출
 *  - 생활 액션 모션 · NPC 머리 위 반응 이모지 · 이름표 · 총기(로우폴리 피스톨·총구 섬광·반동·탄도선)
 */
import * as THREE from '../vendor/three.js';
import { WEATHER_TYPES, JOBS } from '../config/constants.js';
import { getCityWeatherKey, cityTemperature } from '../sim/climate.js';
import { findCity, findCountry, findHuman, addMemory, linkRelationship } from '../sim/humans.js';
import { secondsToParts } from '../sim/time.js';
import { performHumanAction, performGunShot, getAvailableHumanActions } from '../sim/humanActions.js';

const INTERIOR_Z = 1000;
const PLAYER_SPEED = 4.6;
const JUMP_IMPULSE = 5.2;
const INTERACT_RANGE = 2.9;

function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function makeRng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return c;
}
function toTex(canvas, { srgb = true, repeat = false } = {}) {
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  if (repeat) { tex.wrapS = THREE.RepeatWrapping; tex.wrapT = THREE.RepeatWrapping; }
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}
function mixColor(a, b, t) { return a.clone().lerp(b, clamp(t, 0, 1)); }
function lerpAngle(a, b, t) { let d = b - a; while (d > Math.PI) d -= Math.PI * 2; while (d < -Math.PI) d += Math.PI * 2; return a + d * t; }

const GROUND_COLORS = {
  temperate: '#8fd45a', desert: '#f0d27a', savanna: '#d9cf6a', tropical: '#63c957',
  boreal: '#86b56a', mediterranean: '#a8d05c', ice: '#f4fbff'
};

export class HumanView {
  constructor({ renderer, preset, onDialog, onSound } = {}) {
    this.renderer = renderer;
    this.preset = preset || { key: 'medium' };
    this.onDialog = onDialog || null;
    this.onSound = onSound || null;
    this.active = false;
    this.scene = null;
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.05, 900);
    this.human = null;
    this.world = null;
    this.city = null;
    this.keys = new Set();
    this.joystick = { x: 0, y: 0 };
    this.lookYaw = 0;
    this.lookPitch = 0.04;
    this.playerPos = new THREE.Vector3(0, 0, 1.5);
    this.playerVelY = 0;
    this.playerOnGround = true;
    this.state = 'outside';
    this.viewMode = 'third';
    this.buildings = [];
    this.npcs = [];
    this.interactables = [];
    this.interiorGroup = null;
    this.interiorExitLocal = new THREE.Vector3(0, 0, INTERIOR_Z + 4.1);
    this.savedOutsidePos = new THREE.Vector3(0, 0, 1.5);
    this.particles = null;
    this.particlePositions = null;
    this.particleState = [];
    this.reactions = [];
    this._envTimer = 0;
    this._playerGroup = null;
    this._ground = null;
    this._dom = null;
    this._handlePointerDown = null;
    this._handlePointerMove = null;
    this._handlePointerUp = null;
    this.lookPointer = null;
    this._trees = [];
    this._glows = [];
    this._windowMats = [];
    this._motor = { speed: 0, time: 0 };
    this.actionAnim = null;
    this.gunEquipped = false;
    this.gunRecoil = 0;
    this.muzzleTimer = 0;
    this.tracer = null;
    this.disaster = { kind: null, t: 0, duration: 0 };
    this.shake = 0;
    this.floodLevel = 0;
    this._timers = { lightning: 2 + Math.random() * 3, flash: 0 };
    this._gradient = null;
  }

  /* ── 입력 연결 ─────────────────────────────────────────── */
  attach(domElement) {
    this._dom = domElement;
    this._handlePointerDown = (e) => {
      if (!this.active) return;
      if (e.target !== domElement) return;
      this.lookPointer = { id: e.pointerId, x: e.clientX, y: e.clientY };
      try { domElement.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      e.preventDefault();
    };
    this._handlePointerMove = (e) => {
      if (!this.active || !this.lookPointer || this.lookPointer.id !== e.pointerId) return;
      const dx = e.clientX - this.lookPointer.x;
      const dy = e.clientY - this.lookPointer.y;
      this.lookPointer.x = e.clientX; this.lookPointer.y = e.clientY;
      this.lookBy(dx, dy);
      e.preventDefault();
    };
    this._handlePointerUp = (e) => {
      if (this.lookPointer && this.lookPointer.id === e.pointerId) {
        this.lookPointer = null;
        try { domElement.releasePointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      }
    };
    domElement.addEventListener('pointerdown', this._handlePointerDown, { passive: false });
    domElement.addEventListener('pointermove', this._handlePointerMove, { passive: false });
    domElement.addEventListener('pointerup', this._handlePointerUp);
    domElement.addEventListener('pointercancel', this._handlePointerUp);
  }

  detach() {
    if (!this._dom) return;
    this._dom.removeEventListener('pointerdown', this._handlePointerDown);
    this._dom.removeEventListener('pointermove', this._handlePointerMove);
    this._dom.removeEventListener('pointerup', this._handlePointerUp);
    this._dom.removeEventListener('pointercancel', this._handlePointerUp);
    this._dom = null;
  }

  setKey(code, down) { if (down) this.keys.add(code); else this.keys.delete(code); }
  setJoystick(x, y) { this.joystick.x = clamp(x, -1, 1); this.joystick.y = clamp(y, -1, 1); }
  lookBy(dx, dy) {
    this.lookYaw -= dx * 0.0042;
    this.lookPitch = clamp(this.lookPitch - dy * 0.0032, -0.85, 0.7);
  }
  toggleView() {
    this.viewMode = this.viewMode === 'third' ? 'first' : 'third';
    if (this._playerGroup) this._playerGroup.visible = this.viewMode === 'third' && this.state === 'outside';
    return this.viewMode;
  }
  setViewMode(mode) {
    if (mode !== 'first' && mode !== 'third') return this.viewMode;
    this.viewMode = mode;
    if (this._playerGroup) this._playerGroup.visible = this.viewMode === 'third' && this.state === 'outside';
    return this.viewMode;
  }
  jump() {
    if (!this.active || !this.playerOnGround) return false;
    const anti = this.city && this.city.antiGravity;
    this.playerVelY = anti ? -JUMP_IMPULSE * 0.5 : JUMP_IMPULSE;
    this.playerOnGround = false;
    return true;
  }

  /* ── 셀 셰이딩 헬퍼 ─────────────────────────────────────── */
  _gradientMap() {
    if (this._gradient) return this._gradient;
    const steps = this.preset && this.preset.key === 'low' ? [120, 210, 255] : [86, 140, 198, 255];
    const data = new Uint8Array(steps);
    const tex = new THREE.DataTexture(data, steps.length, 1, THREE.RedFormat);
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.needsUpdate = true;
    this._gradient = tex;
    return tex;
  }
  _toon(color, opts = {}) {
    return new THREE.MeshToonMaterial({ color, gradientMap: this._gradientMap(), ...opts });
  }
  _outlineMat() {
    if (!this._outlineM) this._outlineM = new THREE.MeshBasicMaterial({ color: 0x2a1c14, side: THREE.BackSide });
    return this._outlineM;
  }
  /* 메쉬 + 외곽선(BackSide 반전 헐)을 부모에 추가 */
  _addPart(parent, geometry, material, { pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], outline = false, castShadow = false } = {}) {
    const holder = new THREE.Group();
    holder.position.set(pos[0], pos[1], pos[2]);
    holder.rotation.set(rot[0], rot[1], rot[2]);
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.set(scale[0], scale[1], scale[2]);
    if (castShadow && this.shadowsEnabled) mesh.castShadow = true;
    holder.add(mesh);
    const useOutline = outline && !(this.preset && this.preset.key === 'low') && this.preset.key !== 'low';
    if (useOutline) {
      const out = new THREE.Mesh(geometry, this._outlineMat());
      out.scale.set(scale[0] * 1.09, scale[1] * 1.07, scale[2] * 1.09);
      holder.add(out);
    }
    parent.add(holder);
    return { holder, mesh };
  }

  /* ── 절차 텍스처 생성 ──────────────────────────────────── */
  _texGrass(biome) {
    const c = makeCanvas(256, 256); const ctx = c.getContext('2d');
    const base = GROUND_COLORS[biome] || GROUND_COLORS.temperate;
    ctx.fillStyle = base; ctx.fillRect(0, 0, 256, 256);
    let s = 424242;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < 900; i++) {
      const x = rnd() * 256, y = rnd() * 256;
      ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.10)' : 'rgba(30,90,30,0.14)';
      ctx.fillRect(x, y, 2 + rnd() * 3, 1 + rnd() * 2);
    }
    for (let i = 0; i < 40; i++) { /* 작은 꽃 점 */
      const x = rnd() * 256, y = rnd() * 256;
      ctx.fillStyle = ['#fff6a8', '#ffb6d0', '#ffffff', '#ffd27a'][Math.floor(rnd() * 4)];
      ctx.beginPath(); ctx.arc(x, y, 1.6, 0, Math.PI * 2); ctx.fill();
    }
    const tex = toTex(c, { repeat: true });
    tex.repeat.set(22, 22);
    return tex;
  }
  _texTiles(base = '#e8dcc8', grout = '#b9a88f', n = 6) {
    const c = makeCanvas(256, 256); const ctx = c.getContext('2d');
    ctx.fillStyle = base; ctx.fillRect(0, 0, 256, 256);
    const step = 256 / n;
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const v = ((x * 7 + y * 13) % 5) * 6 - 12;
        ctx.fillStyle = shade(base, v);
        ctx.fillRect(x * step + 1, y * step + 1, step - 2, step - 2);
      }
    }
    ctx.strokeStyle = grout; ctx.lineWidth = 3;
    for (let i = 0; i <= n; i++) {
      ctx.beginPath(); ctx.moveTo(i * step, 0); ctx.lineTo(i * step, 256); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i * step); ctx.lineTo(256, i * step); ctx.stroke();
    }
    const tex = toTex(c, { repeat: true });
    return tex;
  }
  _texRoad() {
    const c = makeCanvas(128, 256); const ctx = c.getContext('2d');
    ctx.fillStyle = '#4a4f58'; ctx.fillRect(0, 0, 128, 256);
    let s = 771;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < 500; i++) { ctx.fillStyle = rnd() > 0.5 ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.12)'; ctx.fillRect(rnd() * 128, rnd() * 256, 2, 2); }
    /* 가장자리 실선 */
    ctx.fillStyle = '#f2f2e8'; ctx.fillRect(6, 0, 5, 256); ctx.fillRect(117, 0, 5, 256);
    /* 중앙 점선 */
    ctx.fillStyle = '#ffd95a';
    for (let y = 8; y < 256; y += 52) ctx.fillRect(61, y, 6, 26);
    const tex = toTex(c, { repeat: true });
    return tex;
  }
  _texSidewalk() {
    const c = makeCanvas(128, 128); const ctx = c.getContext('2d');
    ctx.fillStyle = '#d9d4c8'; ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = '#b5ad9d'; ctx.lineWidth = 3;
    for (let i = 0; i <= 4; i++) { ctx.beginPath(); ctx.moveTo(i * 32, 0); ctx.lineTo(i * 32, 128); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i * 32); ctx.lineTo(128, i * 32); ctx.stroke(); }
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { if ((i + j) % 2 === 0) { ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(i * 32 + 2, j * 32 + 2, 28, 28); } }
    const tex = toTex(c, { repeat: true });
    return tex;
  }
  _texBark() {
    const c = makeCanvas(64, 128); const ctx = c.getContext('2d');
    ctx.fillStyle = '#9a6b42'; ctx.fillRect(0, 0, 64, 128);
    for (let i = 0; i < 20; i++) { ctx.fillStyle = i % 2 ? 'rgba(60,30,10,0.25)' : 'rgba(220,170,120,0.22)'; ctx.fillRect(6 + (i * 13) % 52, 0, 3, 128); }
    const tex = toTex(c, { repeat: true });
    return tex;
  }
  _texConcrete(wall) {
    const c = makeCanvas(128, 128); const ctx = c.getContext('2d');
    ctx.fillStyle = wall; ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 5; i++) { ctx.fillStyle = 'rgba(0,0,0,0.05)'; ctx.fillRect(0, i * 26, 128, 2); }
    for (let i = 0; i < 60; i++) { ctx.fillStyle = `rgba(${i % 2 ? 255 : 0},${i % 2 ? 255 : 0},${i % 2 ? 255 : 0},0.04)`; ctx.fillRect((i * 29) % 128, (i * 47) % 128, 5, 5); }
    return toTex(c, { repeat: true });
  }
  /* 건물 외벽 + 창문 그리드 + 야간 실내등 (day / emissive 두 캔버스) */
  _texFacade(wall, floors, cols, { litRatio = 0.45, rng } = {}) {
    const W = 256, H = 512;
    const day = makeCanvas(W, H); const ctx = day.getContext('2d');
    const emi = makeCanvas(W, H); const ectx = emi.getContext('2d');
    ctx.fillStyle = wall; ctx.fillRect(0, 0, W, H);
    ectx.fillStyle = '#000000'; ectx.fillRect(0, 0, W, H);
    /* 벽 콘크리트 패널 라인 */
    ctx.strokeStyle = 'rgba(0,0,0,0.08)'; ctx.lineWidth = 2;
    for (let f = 0; f <= floors; f++) { const y = (f / floors) * H; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(W, y); ctx.stroke(); }
    /* 1층 상점 (하단) */
    const groundH = H / (floors + 0.6);
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.fillRect(0, H - groundH, W, groundH);
    /* 창문 */
    const topPad = 26;
    const usableH = H - groundH - topPad;
    const fh = usableH / floors;
    const cw = W / cols;
    for (let f = 0; f < floors; f++) {
      for (let c = 0; c < cols; c++) {
        const x = c * cw + cw * 0.2;
        const y = topPad + f * fh + fh * 0.2;
        const w = cw * 0.6, h = fh * 0.56;
        /* 유리 */
        const glass = ctx.createLinearGradient(x, y, x + w, y + h);
        glass.addColorStop(0, '#bfe6ff'); glass.addColorStop(0.5, '#7fc3ee'); glass.addColorStop(1, '#a6d6f7');
        ctx.fillStyle = glass; ctx.fillRect(x, y, w, h);
        ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 3; ctx.strokeRect(x, y, w, h);
        ctx.strokeStyle = 'rgba(70,110,150,0.55)'; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.moveTo(x + w / 2, y); ctx.lineTo(x + w / 2, y + h); ctx.stroke();
        /* 야간 실내등 */
        if (rng() < litRatio) {
          const warm = rng() > 0.4 ? '#ffd27a' : '#ffeab0';
          ectx.fillStyle = warm; ectx.fillRect(x + 2, y + 2, w - 4, h - 4);
          ectx.fillStyle = 'rgba(255,255,255,0.55)'; ectx.fillRect(x + w * 0.15, y + h * 0.1, w * 0.2, h * 0.5);
        }
      }
    }
    /* 1층 출입문 + 쇼윈도 */
    const gy = H - groundH;
    ctx.fillStyle = '#5a3b26'; ctx.fillRect(W * 0.42, gy + groundH * 0.22, W * 0.16, groundH * 0.78);
    ctx.fillStyle = '#ffd27a'; ctx.fillRect(W * 0.47, gy + groundH * 0.3, W * 0.06, groundH * 0.22);
    ectx.fillStyle = '#ffca6a'; ectx.fillRect(W * 0.42, gy + groundH * 0.22, W * 0.16, groundH * 0.78);
    ctx.fillStyle = '#9ad4f5'; ctx.fillRect(W * 0.06, gy + groundH * 0.34, W * 0.28, groundH * 0.42);
    ctx.fillRect(W * 0.66, gy + groundH * 0.34, W * 0.28, groundH * 0.42);
    ectx.fillStyle = '#ffd890'; ectx.fillRect(W * 0.06, gy + groundH * 0.34, W * 0.28, groundH * 0.42);
    ectx.fillRect(W * 0.66, gy + groundH * 0.34, W * 0.28, groundH * 0.42);
    /* 간판 밴드 */
    ctx.fillStyle = '#ffb84d'; ctx.fillRect(0, gy, W, groundH * 0.22);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(4, gy + 3, W - 8, groundH * 0.22 - 6);
    return { map: toTex(day), emissiveMap: toTex(emi) };
  }
  _texSign(text, bg = '#ff8a5c') {
    const c = makeCanvas(256, 64); const ctx = c.getContext('2d');
    ctx.fillStyle = bg; ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = 'rgba(255,255,255,0.25)'; ctx.fillRect(0, 0, 256, 10);
    ctx.fillStyle = '#ffffff'; ctx.font = '900 34px -apple-system, "Apple SD Gothic Neo", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(text, 128, 35, 240);
    ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 3; ctx.strokeRect(3, 3, 250, 58);
    return toTex(c);
  }
  _texFace(gender, seed) {
    const c = makeCanvas(256, 256); const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    const rnd = makeRng(seed || 1);
    /* 볼터치 */
    ctx.fillStyle = 'rgba(255,150,160,0.55)';
    ctx.beginPath(); ctx.ellipse(66, 168, 26, 15, 0, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.ellipse(190, 168, 26, 15, 0, 0, Math.PI * 2); ctx.fill();
    /* 애니풍 눈 */
    const eye = (cx, flip) => {
      ctx.save(); ctx.translate(cx, 132);
      ctx.fillStyle = '#ffffff'; ctx.strokeStyle = '#3a2a22'; ctx.lineWidth = 5;
      ctx.beginPath(); ctx.ellipse(0, 0, 26, 32, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.fillStyle = gender === 'female' ? '#6b4bc8' : '#3b6bc8';
      ctx.beginPath(); ctx.ellipse(0, 4, 17, 22, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#1a1220';
      ctx.beginPath(); ctx.ellipse(0, 6, 9, 13, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#ffffff';
      ctx.beginPath(); ctx.arc(-7, -6, 7, 0, Math.PI * 2); ctx.fill();
      ctx.beginPath(); ctx.arc(8, 10, 3.5, 0, Math.PI * 2); ctx.fill();
      ctx.restore();
    };
    eye(86, 1); eye(170, -1);
    /* 눈썹 */
    ctx.strokeStyle = '#4a3020'; ctx.lineWidth = 7; ctx.lineCap = 'round';
    ctx.beginPath(); ctx.moveTo(62, 92); ctx.quadraticCurveTo(86, 82, 110, 92); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(146, 92); ctx.quadraticCurveTo(170, 82, 194, 92); ctx.stroke();
    /* 웃는 입 */
    ctx.strokeStyle = '#8a3a3a'; ctx.lineWidth = 6;
    ctx.beginPath(); ctx.moveTo(108, 196); ctx.quadraticCurveTo(128, 214, 148, 196); ctx.stroke();
    ctx.fillStyle = 'rgba(255,120,130,0.6)';
    ctx.beginPath(); ctx.ellipse(128, 206, 12, 6, 0, 0, Math.PI * 2); ctx.fill();
    /* 코 */
    ctx.strokeStyle = 'rgba(160,110,90,0.7)'; ctx.lineWidth = 3;
    ctx.beginPath(); ctx.moveTo(128, 158); ctx.lineTo(124, 168); ctx.stroke();
    void rnd;
    return toTex(c);
  }
  _texEmoji(char) {
    const c = makeCanvas(128, 128); const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 128, 128);
    ctx.font = '96px -apple-system, "Apple Color Emoji", sans-serif';
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(char, 64, 70);
    return toTex(c);
  }
  _texSnow() {
    const c = makeCanvas(64, 64); const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(32, 32, 0, 32, 32, 30);
    g.addColorStop(0, 'rgba(255,255,255,1)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.9)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 64, 64);
    return toTex(c);
  }
  _texCloud() {
    const c = makeCanvas(256, 128); const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 128);
    const blob = (x, y, r) => { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, 'rgba(255,255,255,0.95)'); g.addColorStop(0.7, 'rgba(255,255,255,0.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
    blob(80, 76, 46); blob(128, 62, 54); blob(180, 78, 42); blob(110, 88, 40); blob(158, 90, 40);
    return toTex(c);
  }
  _texGlow() {
    const c = makeCanvas(128, 128); const ctx = c.getContext('2d');
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 62);
    g.addColorStop(0, 'rgba(255,244,200,1)'); g.addColorStop(0.35, 'rgba(255,224,150,0.65)'); g.addColorStop(1, 'rgba(255,200,100,0)');
    ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 128);
    return toTex(c);
  }

  /* ── 관절형 카툰 인간 모델 ──────────────────────────────── */
  _makeCharacter({ skin = '#ffe0c4', hair = '#4a3428', coat = '#5b8def', pants = '#3b4a66', boots = '#4a3226', skirt = false, ribbon = false, faceSeed = 1, gender = 'male', capeColor = null, scale = 1 }) {
    const g = new THREE.Group();
    const root = new THREE.Group(); /* 바운스용 */
    g.add(root);
    const toon = (c) => this._toon(c);
    /* 다리 (관절: hip pivot) */
    const legGeo = new THREE.BoxGeometry(0.17, 0.72, 0.19);
    legGeo.translate(0, -0.36, 0);
    const legM = toon(pants);
    const bootGeo = new THREE.BoxGeometry(0.2, 0.2, 0.3);
    const legL = new THREE.Group(); legL.position.set(-0.115, 0.74, 0);
    const legR = new THREE.Group(); legR.position.set(0.115, 0.74, 0);
    this._addPart(legL, legGeo, legM, { outline: true, castShadow: true });
    this._addPart(legR, legGeo, legM, { outline: true, castShadow: true });
    this._addPart(legL, bootGeo, toon(boots), { pos: [0, -0.72, 0.04], outline: true });
    this._addPart(legR, bootGeo, toon(boots), { pos: [0, -0.72, 0.04], outline: true });
    root.add(legL, legR);
    /* 몸통 (외투/상의) */
    const torsoGeo = new THREE.BoxGeometry(0.5, 0.62, 0.3);
    const torso = new THREE.Group(); torso.position.set(0, 1.06, 0);
    this._addPart(torso, torsoGeo, toon(coat), { outline: true, castShadow: true });
    /* 옷깃/칼라 */
    this._addPart(torso, new THREE.BoxGeometry(0.54, 0.1, 0.34), toon('#ffffff'), { pos: [0, 0.27, 0], outline: false });
    /* 벨트 */
    this._addPart(torso, new THREE.BoxGeometry(0.53, 0.08, 0.33), toon('#c8963c'), { pos: [0, -0.28, 0], outline: false });
    if (skirt) {
      const skirtGeo = new THREE.CylinderGeometry(0.26, 0.44, 0.5, 10, 1, true);
      this._addPart(torso, skirtGeo, toon(coat), { pos: [0, -0.48, 0], outline: true });
    }
    if (capeColor) {
      this._addPart(torso, new THREE.BoxGeometry(0.56, 0.86, 0.07), toon(capeColor), { pos: [0, -0.12, -0.2], outline: true });
    }
    root.add(torso);
    /* 팔 (어깨 관절) */
    const armGeo = new THREE.BoxGeometry(0.14, 0.58, 0.15);
    armGeo.translate(0, -0.29, 0);
    const sleeveM = toon(coat);
    const handM = toon(skin);
    const armL = new THREE.Group(); armL.position.set(-0.32, 1.3, 0);
    const armR = new THREE.Group(); armR.position.set(0.32, 1.3, 0);
    this._addPart(armL, armGeo, sleeveM, { outline: true, castShadow: true });
    this._addPart(armR, armGeo, sleeveM, { outline: true, castShadow: true });
    this._addPart(armL, new THREE.SphereGeometry(0.075, 8, 6), handM, { pos: [0, -0.62, 0], outline: false });
    this._addPart(armR, new THREE.SphereGeometry(0.075, 8, 6), handM, { pos: [0, -0.62, 0], outline: false });
    root.add(armL, armR);
    /* 머리 (목 + 얼굴 + 눈 + 머리카락) */
    const headG = new THREE.Group(); headG.position.set(0, 1.4, 0);
    this._addPart(headG, new THREE.CylinderGeometry(0.07, 0.08, 0.1, 8), toon(skin), { pos: [0, 0.02, 0] });
    const skullGeo = new THREE.SphereGeometry(0.19, 16, 12);
    const headMesh = this._addPart(headG, skullGeo, toon(skin), { pos: [0, 0.2, 0], outline: true, castShadow: true });
    /* 얼굴 (애니풍 눈·눈썹·입·볼터치 평면) */
    const facePlane = new THREE.Mesh(new THREE.PlaneGeometry(0.31, 0.31), new THREE.MeshBasicMaterial({ map: this._texFace(gender, faceSeed), transparent: true, depthWrite: false }));
    facePlane.position.set(0, 0.2, 0.185);
    headG.add(facePlane);
    /* 머리카락: 뒷머리(구) + 앞머리(뭉치 3개) + 리본 */
    const hairM = toon(hair);
    this._addPart(headG, new THREE.SphereGeometry(0.205, 14, 10), hairM, { pos: [0, 0.24, -0.03], scale: [1.02, 0.95, 1.02], outline: true });
    for (let i = -1; i <= 1; i++) {
      this._addPart(headG, new THREE.SphereGeometry(0.075, 8, 6), hairM, { pos: [i * 0.1, 0.33, 0.13], scale: [1.1, 0.7, 0.8], outline: false });
    }
    /* 옆머리 */
    this._addPart(headG, new THREE.BoxGeometry(0.07, 0.22, 0.12), hairM, { pos: [-0.17, 0.2, 0.02] });
    this._addPart(headG, new THREE.BoxGeometry(0.07, 0.22, 0.12), hairM, { pos: [0.17, 0.2, 0.02] });
    if (ribbon) {
      this._addPart(headG, new THREE.BoxGeometry(0.16, 0.1, 0.05), toon('#ff7fa8'), { pos: [0.14, 0.38, -0.06], rot: [0, 0, 0.4], outline: true });
      this._addPart(headG, new THREE.BoxGeometry(0.16, 0.1, 0.05), toon('#ff7fa8'), { pos: [0.24, 0.36, -0.06], rot: [0, 0, -0.5], outline: true });
    }
    root.add(headG);
    /* 발밑 소프트 블롭 그림자 */
    const blob = new THREE.Mesh(new THREE.CircleGeometry(0.32, 16), new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.22, depthWrite: false }));
    blob.rotation.x = -Math.PI / 2; blob.position.y = 0.02;
    g.add(blob);
    g.scale.setScalar(scale);
    return { group: g, root, legL, legR, armL, armR, torso, headG, headMesh, facePlane, blob, phase: Math.random() * Math.PI * 2 };
  }

  /* ── 씬 구축 ───────────────────────────────────────────── */
  enter(human, world, { shadows = false, preset = null } = {}) {
    if (preset) this.preset = preset;
    this.world = world;
    this.human = human;
    const city = findCity(world, human.cityId) || (world.cities && world.cities[0]);
    if (!city) return { ok: false, message: '인간이 거주하는 도시가 없어 인간 시점에 진입할 수 없습니다.' };
    this.city = city;
    this.country = city.countryId ? findCountry(world, city.countryId) : null;
    this.shadowsEnabled = !!shadows;
    this._buildScene();
    this.active = true;
    this.state = 'outside';
    this.viewMode = 'third';
    this.playerPos.set(0, 0, 2.4);
    this.playerVelY = 0;
    this.playerOnGround = true;
    this.lookYaw = 0;
    this.lookPitch = 0.04;
    this.keys.clear();
    this.joystick.x = 0; this.joystick.y = 0;
    this.actionAnim = null;
    this.gunEquipped = false;
    this.disaster = { kind: null, t: 0, duration: 0 };
    this.shake = 0;
    this._updateEnvironment(true);
    return { ok: true, message: `${city.name} — ${human.name}의 시점으로 진입했습니다.` };
  }

  exit() {
    this.active = false;
    this.keys.clear();
    this.joystick.x = 0; this.joystick.y = 0;
    this.lookPointer = null;
    return { ok: true, message: '신의 시점으로 복귀했습니다.' };
  }

  _clearScene() {
    if (!this.scene) return;
    this.scene.traverse((obj) => {
      if (obj.geometry) { try { obj.geometry.dispose(); } catch (e) { /* ignore */ } }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (m && (m === this._outlineM || m === this._lantern || m === this._windowViewMat)) continue;
          if (m && m.dispose) {
            try {
              if (m.map && m.map.dispose && !(m.userData && m.userData.sharedTex)) m.map.dispose();
              if (m.emissiveMap && m.emissiveMap.dispose) m.emissiveMap.dispose();
              m.dispose();
            } catch (e) { /* ignore */ }
          }
        }
      }
    });
    this.scene = null;
    this._windowMats = [];
    this._glows = [];
    this._trees = [];
    this.reactions = [];
    this._playerGroup = null;
    this._gunGroup = null;
    this.tracer = null;
  }

  _buildScene() {
    this._clearScene();
    const world = this.world;
    const city = this.city;
    const country = this.country;
    const scene = new THREE.Scene();
    this.scene = scene;
    this.weatherKey = getCityWeatherKey(world, city);
    this.biome = city.biome || 'temperate';
    const rng = makeRng(hashStr(city.id + '|' + (world.meta.seed || '1')));
    const isLow = this.preset && this.preset.key === 'low';

    scene.fog = new THREE.Fog('#bfe3ff', 70, 190);

    /* 조명: 밝고 화사한 셀 셰이딩 */
    this.hemi = new THREE.HemisphereLight(0xdff2ff, 0x9bd07a, 0.95);
    scene.add(this.hemi);
    this.sunLight = new THREE.DirectionalLight(0xfff6e0, 1.45);
    this.sunLight.position.set(34, 58, 26);
    if (this.shadowsEnabled) {
      this.sunLight.castShadow = true;
      const size = this.preset && this.preset.shadowMapSize ? this.preset.shadowMapSize : 1024;
      this.sunLight.shadow.mapSize.set(size, size);
      const cam = this.sunLight.shadow.camera;
      cam.left = -55; cam.right = 55; cam.top = 55; cam.bottom = -55; cam.near = 1; cam.far = 160;
      this.sunLight.shadow.bias = -0.0014;
    }
    scene.add(this.sunLight);
    this.sunLight.target.position.set(0, 0, 0);
    scene.add(this.sunLight.target);
    this._sunLight = this.sunLight;

    /* ── 스카이돔 (그라데이션 셰이더) ── */
    this._buildSky(scene);

    /* ── 지면(잔디) ── */
    const groundColor = new THREE.Color(GROUND_COLORS[this.biome] || GROUND_COLORS.temperate);
    const groundTex = this._texGrass(this.biome);
    const groundMat = this._toon(groundColor, { map: groundTex });
    const ground = new THREE.Mesh(new THREE.CircleGeometry(120, 48), groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = this.shadowsEnabled;
    scene.add(ground);
    this._ground = ground;

    /* ── 중앙 광장 (타일) + 분수 ── */
    const plazaTex = this._texTiles('#f2e6cf', '#c7b08f', 8);
    plazaTex.repeat.set(7, 7);
    const plaza = new THREE.Mesh(new THREE.CircleGeometry(11, 40), this._toon('#ffffff', { map: plazaTex }));
    plaza.rotation.x = -Math.PI / 2; plaza.position.y = 0.02;
    plaza.receiveShadow = this.shadowsEnabled;
    scene.add(plaza);
    /* 광장 테두리 */
    const plazaRim = new THREE.Mesh(new THREE.RingGeometry(10.8, 11.4, 40), this._toon('#d8b98a'));
    plazaRim.rotation.x = -Math.PI / 2; plazaRim.position.y = 0.03;
    scene.add(plazaRim);

    /* 분수: 2단 대리석 분수 + 물 애니메이션 */
    const fountain = new THREE.Group();
    const marble = this._toon('#eef0f4');
    const basin = new THREE.Mesh(new THREE.CylinderGeometry(2.0, 2.3, 0.85, 20), marble); basin.position.y = 0.42;
    const basinRim = new THREE.Mesh(new THREE.TorusGeometry(2.0, 0.14, 8, 24), marble); basinRim.rotation.x = Math.PI / 2; basinRim.position.y = 0.85;
    const waterMat = new THREE.MeshToonMaterial({ color: 0x63c8ff, gradientMap: this._gradientMap(), emissive: 0x1c6a9a, emissiveIntensity: 0.35, transparent: true, opacity: 0.88 });
    const water = new THREE.Mesh(new THREE.CylinderGeometry(1.78, 1.78, 0.1, 20), waterMat); water.position.y = 0.78;
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.5, 1.2, 12), marble); stem.position.y = 1.35;
    const bowl = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 0.55, 0.34, 16), marble); bowl.position.y = 1.95;
    const water2 = new THREE.Mesh(new THREE.CylinderGeometry(0.86, 0.86, 0.08, 16), waterMat); water2.position.y = 2.08;
    const topOrb = new THREE.Mesh(new THREE.SphereGeometry(0.26, 12, 10), this._toon('#ffd76a')); topOrb.position.y = 2.4;
    /* 물줄기 (얇은 반투명 원뿔들) */
    const jetMat = new THREE.MeshToonMaterial({ color: 0xbdeaff, gradientMap: this._gradientMap(), transparent: true, opacity: 0.72, emissive: 0x5bb7e8, emissiveIntensity: 0.3 });
    const jets = new THREE.Group();
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const jet = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.9, 6), jetMat);
      jet.position.set(Math.cos(a) * 0.35, 2.5, Math.sin(a) * 0.35);
      jet.rotation.z = Math.cos(a) * 0.5; jet.rotation.x = Math.sin(a) * 0.5;
      jets.add(jet);
    }
    fountain.add(basin, basinRim, water, stem, bowl, water2, topOrb, jets);
    fountain.traverse((o) => { if (o.isMesh) { if (this.shadowsEnabled) o.castShadow = true; } });
    scene.add(fountain);
    this._fountain = { water, water2, jets, topOrb };

    /* ── 도로(아스팔트+차선) + 보도블록 ── */
    const roadTex = this._texRoad();
    roadTex.repeat.set(1, 16);
    const roadMat = this._toon('#ffffff', { map: roadTex });
    const roadA = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 140), roadMat);
    roadA.rotation.x = -Math.PI / 2; roadA.position.y = 0.028; roadA.receiveShadow = this.shadowsEnabled;
    const roadTex2 = roadTex.clone(); roadTex2.needsUpdate = true; roadTex2.repeat.set(1, 16); roadTex2.rotation = Math.PI / 2; roadTex2.center.set(0.5, 0.5);
    const roadB = new THREE.Mesh(new THREE.PlaneGeometry(6.2, 140), this._toon('#ffffff', { map: roadTex2 }));
    roadB.rotation.x = -Math.PI / 2; roadB.position.y = 0.03; roadB.receiveShadow = this.shadowsEnabled;
    scene.add(roadA, roadB);
    /* 보도블록 (도로 양옆) */
    const swTex = this._texSidewalk();
    swTex.repeat.set(1, 40);
    const swMat = this._toon('#ffffff', { map: swTex });
    for (const [x, z, w, d] of [[-4.4, 0, 2.4, 140], [4.4, 0, 2.4, 140], [0, -4.4, 140, 2.4], [0, 4.4, 140, 2.4]]) {
      const sw = new THREE.Mesh(new THREE.PlaneGeometry(w, d), swMat);
      sw.rotation.x = -Math.PI / 2; sw.position.set(x, 0.022, z); sw.receiveShadow = this.shadowsEnabled;
      scene.add(sw);
    }
    /* 도로 경계 커브(연석) */
    const curbMat = this._toon('#cfc8b8');
    for (const [x, z, w, d] of [[-3.25, 0, 0.24, 140], [3.25, 0, 0.24, 140], [0, -3.25, 140, 0.24], [0, 3.25, 140, 0.24]]) {
      const curb = new THREE.Mesh(new THREE.BoxGeometry(w, 0.16, d), curbMat);
      curb.position.set(x, 0.08, z); scene.add(curb);
    }
    /* 횡단보도 (광장 앞) */
    const zebraMat = this._toon('#ffffff');
    for (let i = 0; i < 6; i++) {
      const z = -8 + i * 1.05;
      const st = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 0.5), zebraMat);
      st.rotation.x = -Math.PI / 2; st.position.set(0, 0.034, z); scene.add(st);
    }

    /* ── 가로수 · 가로등 · 벤치 · 꽃/덤불 ── */
    this._buildStreetProps(scene, rng, isLow);

    /* ── 건물들 ── */
    this._buildBuildings(scene, rng, isLow);

    /* ── NPC들 ── */
    this._buildNpcs(scene, rng, isLow);

    /* ── 플레이어 캐릭터 ── */
    this._buildPlayer(scene, country);

    /* ── 간이 실내 공간 ── */
    this._buildInterior();

    /* ── 날씨 파티클: 비(LineSegments) + 눈(둥근 알파 원형 Points) ── */
    this._buildWeather(scene);

    /* ── 대재난 오브젝트 그룹 ── */
    this._buildDisasterProps(scene);
  }

  _buildSky(scene) {
    const geo = new THREE.SphereGeometry(420, 24, 16);
    this._skyMat = new THREE.ShaderMaterial({
      side: THREE.BackSide, depthWrite: false, fog: false,
      uniforms: {
        topColor: { value: new THREE.Color('#3f8fe8') },
        horizonColor: { value: new THREE.Color('#cdeeff') },
        bottomColor: { value: new THREE.Color('#e8f6ff') },
        sunDir: { value: new THREE.Vector3(0.4, 0.6, 0.3) },
        sunColor: { value: new THREE.Color('#fff2c0') },
        sunSize: { value: 0.9965 }
      },
      vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
      fragmentShader: `
        uniform vec3 topColor; uniform vec3 horizonColor; uniform vec3 bottomColor; uniform vec3 sunDir; uniform vec3 sunColor; uniform float sunSize;
        varying vec3 vDir;
        void main(){
          float h = clamp(vDir.y, -0.2, 1.0);
          vec3 col = h > 0.0 ? mix(horizonColor, topColor, pow(h, 0.55)) : mix(horizonColor, bottomColor, clamp(-h * 3.0, 0.0, 1.0));
          float sd = dot(normalize(vDir), normalize(sunDir));
          col += sunColor * pow(max(sd, 0.0), 380.0) * 1.6;
          col += sunColor * smoothstep(sunSize, 0.9993, sd) * 0.9;
          gl_FragColor = vec4(col, 1.0);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`
    });
    this._skyMesh = new THREE.Mesh(geo, this._skyMat);
    this._skyMesh.frustumCulled = false;
    scene.add(this._skyMesh);

    /* 태양/달 원반 (발광 스프라이트) */
    const discCanvas = makeCanvas(128, 128); const dctx = discCanvas.getContext('2d');
    const dg = dctx.createRadialGradient(64, 64, 4, 64, 64, 62);
    dg.addColorStop(0, 'rgba(255,255,240,1)'); dg.addColorStop(0.4, 'rgba(255,240,180,0.95)'); dg.addColorStop(0.75, 'rgba(255,220,140,0.35)'); dg.addColorStop(1, 'rgba(255,210,120,0)');
    dctx.fillStyle = dg; dctx.fillRect(0, 0, 128, 128);
    this._sunDiscTex = toTex(discCanvas);
    this._sunDisc = new THREE.Sprite(new THREE.SpriteMaterial({ map: this._sunDiscTex, transparent: true, depthWrite: false, fog: false }));
    this._sunDisc.scale.set(90, 90, 1);
    scene.add(this._sunDisc);

    /* 구름 레이어 (빌보드 스프라이트 여러 장) */
    const cloudTex = this._texCloud();
    this._clouds = [];
    let s = 9871;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.SpriteMaterial({ map: cloudTex, transparent: true, opacity: 0.92, depthWrite: false, fog: false });
      const sp = new THREE.Sprite(mat);
      const ang = rnd() * Math.PI * 2;
      const rad = 120 + rnd() * 130;
      sp.position.set(Math.cos(ang) * rad, 60 + rnd() * 55, Math.sin(ang) * rad);
      const sc = 55 + rnd() * 60;
      sp.scale.set(sc, sc * 0.5, 1);
      sp.userData = { speed: 0.6 + rnd() * 1.2, baseOpacity: 0.75 + rnd() * 0.2 };
      scene.add(sp);
      this._clouds.push(sp);
    }

    /* 별 (밤에만) */
    const starGeo = new THREE.BufferGeometry();
    const arr = new Float32Array(300 * 3);
    for (let i = 0; i < 300; i++) {
      const u = rnd() * 2 - 1; const th = rnd() * Math.PI * 2; const r = 360;
      const sq = Math.sqrt(1 - u * u);
      arr[i * 3] = r * sq * Math.cos(th); arr[i * 3 + 1] = Math.abs(r * u) * 0.9 + 10; arr[i * 3 + 2] = r * sq * Math.sin(th);
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    this._starMat = new THREE.PointsMaterial({ color: 0xffffff, size: 1.6, sizeAttenuation: true, transparent: true, opacity: 0, depthWrite: false, fog: false });
    this._stars = new THREE.Points(starGeo, this._starMat);
    scene.add(this._stars);
  }

  _buildStreetProps(scene, rng, isLow) {
    const barkTex = this._texBark();
    barkTex.repeat.set(1, 2);
    const trunkMat = this._toon('#b98a5a', { map: barkTex });
    const leafColors = ['#4fc45a', '#66d46a', '#3fae52'];
    const treePositions = [];
    for (let i = -5; i <= 5; i++) {
      treePositions.push([-5.4, i * 9 + (i % 2) * 2], [5.4, i * 9 + (i % 2) * 2]);
    }
    treePositions.push([-8.5, -8.5], [8.5, -8.5], [-8.5, 8.5], [8.5, 8.5], [0, -13], [0, 13]);
    for (const [x, z] of treePositions) {
      if (Math.hypot(x, z) < 11.6) continue;
      this._makeTree(scene, x, z, rng, trunkMat, leafColors, isLow);
    }
    /* 가로등 */
    const lampMat = this._toon('#4a5568');
    const lampGlowTex = this._texGlow();
    const lampPositions = [];
    for (let i = -4; i <= 4; i++) { lampPositions.push([-3.9, i * 11 + 5], [3.9, i * 11 + 5]); }
    for (const [x, z] of lampPositions) {
      if (Math.hypot(x, z) < 12.3) continue;
      const g = new THREE.Group();
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.12, 5.2, 8), lampMat); pole.position.y = 2.6;
      const arm = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.1, 1.2), lampMat); arm.position.set(0, 5.1, (x > 0 ? -0.5 : 0.5));
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.26, 10, 8), new THREE.MeshBasicMaterial({ color: 0xfff0b8 }));
      head.position.set(0, 5.05, (x > 0 ? -1.0 : 1.0));
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: lampGlowTex, transparent: true, opacity: 0.0, depthWrite: false, blending: THREE.AdditiveBlending }));
      glow.position.copy(head.position); glow.scale.set(3.4, 3.4, 1);
      g.add(pole, arm, head, glow);
      g.position.set(x, 0, z);
      if (this.shadowsEnabled) pole.castShadow = true;
      scene.add(g);
      this._glows.push(glow);
    }
    /* 벤치 */
    const wood = this._toon('#c98a4a');
    const iron = this._toon('#4a5568');
    const benchPositions = [[-6.5, 3], [6.5, 3], [-6.5, -3], [6.5, -3], [0, 7.6], [0, -7.6]];
    for (const [x, z] of benchPositions) {
      const b = new THREE.Group();
      const seat = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.14, 0.7), wood); seat.position.y = 0.55;
      const back = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.6, 0.12), wood); back.position.set(0, 0.95, -0.32);
      const l1 = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.5, 0.6), iron); l1.position.set(-0.9, 0.28, 0);
      const l2 = l1.clone(); l2.position.x = 0.9;
      b.add(seat, back, l1, l2);
      b.position.set(x, 0, z);
      b.rotation.y = Math.atan2(-x, -z);
      b.traverse((o) => { if (o.isMesh && this.shadowsEnabled) o.castShadow = true; });
      scene.add(b);
    }
    /* 꽃밭 · 덤불 */
    const flowerColors = ['#ff7fa8', '#ffd95a', '#ffffff', '#b48cff', '#ff9a5a', '#7fd1ff'];
    const bushMat = this._toon('#3fae52');
    const flowerCount = isLow ? 26 : 70;
    for (let i = 0; i < flowerCount; i++) {
      const ang = rng() * Math.PI * 2;
      const rad = 12.5 + rng() * 34;
      const x = Math.cos(ang) * rad; const z = Math.sin(ang) * rad;
      if (Math.abs(x) < 6.8 || Math.abs(z) < 6.8) continue;
      const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.03, 0.42, 5), bushMat); stem.position.set(x, 0.21, z);
      const col = flowerColors[Math.floor(rng() * flowerColors.length)];
      const head = new THREE.Mesh(new THREE.SphereGeometry(0.14, 7, 5), this._toon(col)); head.position.set(x, 0.5, z); head.scale.set(1, 0.75, 1);
      scene.add(stem, head);
    }
    /* 둥근 덤불 */
    for (let i = 0; i < (isLow ? 8 : 18); i++) {
      const ang = rng() * Math.PI * 2; const rad = 13 + rng() * 30;
      const x = Math.cos(ang) * rad; const z = Math.sin(ang) * rad;
      if (Math.abs(x) < 7 || Math.abs(z) < 7) continue;
      const bush = new THREE.Mesh(new THREE.SphereGeometry(0.5 + rng() * 0.4, 8, 6), this._toon(i % 2 ? '#4fc45a' : '#3fae52'));
      bush.position.set(x, 0.4, z); bush.scale.set(1.2, 0.8, 1.2);
      if (this.shadowsEnabled) bush.castShadow = true;
      scene.add(bush);
    }
  }

  _makeTree(scene, x, z, rng, trunkMat, leafColors, isLow) {
    const g = new THREE.Group();
    const h = 2.4 + rng() * 1.4;
    const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.26, h, 8), trunkMat);
    trunk.position.y = h / 2;
    g.add(trunk);
    const layers = isLow ? 2 : 3;
    for (let i = 0; i < layers; i++) {
      const r = 1.35 - i * 0.3;
      const leaf = new THREE.Mesh(new THREE.ConeGeometry(r, 1.5, 9), this._toon(leafColors[(i + Math.floor(x + z)) % leafColors.length]));
      leaf.position.y = h + i * 0.85 - 0.2;
      g.add(leaf);
    }
    /* 둥근 잎 뭉치 */
    const ball = new THREE.Mesh(new THREE.SphereGeometry(1.1, 9, 7), this._toon(leafColors[1]));
    ball.position.y = h + 0.4; ball.scale.set(1, 0.8, 1);
    g.add(ball);
    g.position.set(x, 0, z);
    g.traverse((o) => { if (o.isMesh && this.shadowsEnabled) { o.castShadow = true; } });
    scene.add(g);
    this._trees.push({ group: g, phase: rng() * Math.PI * 2 });
  }

  _buildBuildings(scene, rng, isLow) {
    this.buildings = [];
    this.interactables = [];
    const city = this.city;
    const country = this.country;
    const totalBuildings = clamp(Math.round((city.buildingCount || 8) / 1.3), 7, isLow ? 10 : 16);
    const countryColor = new THREE.Color((country && country.color) || '#5b8def');
    const walls = ['#fff1d6', '#ffe0c2', '#d4f2e4', '#d6ecff', '#ffe4e8', '#f6e7b8', '#e8ddff', '#c8f0f0'];
    const roofs = ['#ff8a5c', '#e86a5a', '#5aa9e6', '#f2b84c', '#6fcf97', '#b07dff'];
    const shopNames = ['카페', '서점', '식당', '약국', '마트', '병원', '학교', '도서관', '상점', '빵집', '분식', '꽃집', '미용실', '은행'];
    const signColors = ['#ff8a5c', '#5aa9e6', '#ff6f91', '#4fc45a', '#b07dff', '#f2b84c'];
    const doorGlowTex = this._texGlow();

    const place = [];
    for (let i = 0; i < totalBuildings; i++) {
      const isHall = i === 0;
      let bx, bz, w, d, h, floors, cols, tries = 0;
      do {
        const angle = (i / totalBuildings) * Math.PI * 2 + (rng() - 0.5) * 0.3;
        const ring = isHall ? 15.5 : 17 + (i % 3) * 9.5 + rng() * 2.5;
        bx = Math.cos(angle) * ring; bz = Math.sin(angle) * ring;
        w = isHall ? 12 : 6.4 + rng() * 3.4;
        d = isHall ? 9 : 6.2 + rng() * 3.0;
        tries++;
      } while (Math.abs(bx) < d / 2 + 5.2 || Math.abs(bz) < d / 2 + 5.2 ? tries < 12 : false);
      if (Math.abs(bx) < 5.6) bx = bx < 0 ? -6.5 - d / 2 : 6.5 + d / 2;
      if (Math.abs(bz) < 5.6) bz = bz < 0 ? -6.5 - d / 2 : 6.5 + d / 2;
      floors = isHall ? 4 : 3 + Math.floor(rng() * 4);
      cols = w > 8.4 ? 4 : 3;
      h = isHall ? 14 : floors * 2.9 + 0.6;
      const wall = isHall ? '#fff3d8' : walls[Math.floor(rng() * walls.length)];
      const roofC = isHall ? '#d9a03c' : roofs[Math.floor(rng() * roofs.length)];

      const facade = this._texFacade(wall, floors, cols, { rng });
      const mat = new THREE.MeshToonMaterial({ color: 0xffffff, map: facade.map, gradientMap: this._gradientMap(), emissiveMap: facade.emissiveMap, emissive: new THREE.Color(0xffc46a), emissiveIntensity: 0 });
      this._windowMats.push(mat);
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      box.position.set(bx, h / 2, bz);
      box.rotation.y = Math.atan2(-bx, -bz); /* 정면이 광장 중앙을 향하게 */
      if (this.shadowsEnabled) { box.castShadow = true; box.receiveShadow = true; }
      scene.add(box);

      /* 지붕: 색색의 경사 지붕 (4각 피라미드) 또는 평평한 옥상+난간 */
      const flatRoof = isHall ? false : rng() > 0.55;
      if (!flatRoof) {
        const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(w, d) * 0.74, isHall ? 3.6 : 2.4, 4), this._toon(roofC));
        roof.position.set(bx, h + (isHall ? 1.8 : 1.2), bz);
        roof.rotation.y = box.rotation.y + Math.PI / 4;
        if (this.shadowsEnabled) roof.castShadow = true;
        scene.add(roof);
        /* 처마/굴뚝 */
        const eave = new THREE.Mesh(new THREE.BoxGeometry(w + 0.9, 0.22, d + 0.9), this._toon('#ffffff'));
        eave.position.set(bx, h + 0.1, bz); eave.rotation.y = box.rotation.y;
        scene.add(eave);
      } else {
        /* 옥상 난간 + 물탱크 + 실외기 */
        const rw = w - 0.5, rd = d - 0.5;
        const railMat = this._toon('#e8e2d4');
        const railH = 0.55;
        const railGeoH = new THREE.BoxGeometry(rw, railH, 0.12);
        const railGeoV = new THREE.BoxGeometry(0.12, railH, rd);
        for (const [ox, oz, geo] of [[0, rd / 2, railGeoH], [0, -rd / 2, railGeoH], [rw / 2, 0, railGeoV], [-rw / 2, 0, railGeoV]]) {
          const r = new THREE.Mesh(geo, railMat);
          r.position.set(bx + ox, h + railH / 2, bz + oz); scene.add(r);
        }
        const tank = new THREE.Mesh(new THREE.CylinderGeometry(0.8, 0.8, 1.5, 12), this._toon('#9ad4f5'));
        tank.position.set(bx + 1.3, h + 0.85, bz - 0.8);
        const ac = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 0.9), this._toon('#d8dde6'));
        ac.position.set(bx - 1.4, h + 0.45, bz + 0.7);
        scene.add(tank, ac);
        const tankCap = new THREE.Mesh(new THREE.ConeGeometry(0.9, 0.5, 12), this._toon('#7fc3ee')); tankCap.position.set(bx + 1.3, h + 1.85, bz - 0.8); scene.add(tankCap);
      }

      /* 출입문 포치 + 따뜻한 문등 + 간판 */
      const toCenter = new THREE.Vector2(-bx, -bz).normalize();
      const doorX = bx + toCenter.x * (d / 2 + 0.3);
      const doorZ = bz + toCenter.y * (d / 2 + 0.3);
      const doorMat = this._toon('#8a5a3a');
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.3, 0.22), doorMat);
      door.position.set(doorX, 1.15, doorZ);
      door.lookAt(bx, 1.15, bz);
      scene.add(door);
      /* 포치 캐노피 */
      const canopy = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.18, 1.3), this._toon(isHall ? '#d9a03c' : roofC));
      const cx = bx + toCenter.x * (d / 2 + 0.75), cz = bz + toCenter.y * (d / 2 + 0.75);
      canopy.position.set(cx, 2.75, cz);
      canopy.rotation.y = Math.atan2(toCenter.x, toCenter.y);
      scene.add(canopy);
      for (const side of [-1, 1]) {
        const px = bx + toCenter.x * (d / 2 + 1.25) + Math.cos(Math.atan2(toCenter.y, toCenter.x)) * side * 1.0;
        const pz = bz + toCenter.y * (d / 2 + 1.25) - Math.sin(Math.atan2(toCenter.y, toCenter.x)) * side * 1.0;
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.14, 2.7, 0.14), this._toon('#ffffff'));
        post.position.set(px, 1.35, pz);
        scene.add(post);
      }
      /* 문등 (따뜻한 빛 + 글로우) */
      const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.16, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe0a0 }));
      bulb.position.set(doorX + toCenter.x * 0.25, 2.55, doorZ + toCenter.y * 0.25);
      const dGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: doorGlowTex, transparent: true, opacity: 0.35, depthWrite: false, blending: THREE.AdditiveBlending }));
      dGlow.position.copy(bulb.position); dGlow.scale.set(1.6, 1.6, 1);
      scene.add(bulb, dGlow);
      this._glows.push(dGlow);

      /* 간판 */
      const signText = isHall ? `${city.name} 시청` : `${city.name} ${shopNames[i % shopNames.length]}`;
      const signTex = this._texSign(signText, isHall ? '#d9a03c' : signColors[i % signColors.length]);
      const signMat = new THREE.MeshBasicMaterial({ map: signTex, transparent: true });
      const sign = new THREE.Mesh(new THREE.PlaneGeometry(isHall ? 5.2 : 3.4, isHall ? 1.0 : 0.8), signMat);
      sign.position.set(doorX + toCenter.x * 0.16, 3.25, doorZ + toCenter.y * 0.16);
      sign.lookAt(doorX + toCenter.x * 4, 3.25, doorZ + toCenter.y * 4);
      scene.add(sign);

      /* 시청 기둥 + 돔 */
      if (isHall) {
        for (let k = -2; k <= 2; k++) {
          const col = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.32, 4.2, 10), this._toon('#fffaf0'));
          const px = bx + toCenter.x * (d / 2 + 0.9) + Math.cos(Math.atan2(toCenter.y, toCenter.x)) * k * 1.9;
          const pz = bz + toCenter.y * (d / 2 + 0.9) - Math.sin(Math.atan2(toCenter.y, toCenter.x)) * k * 1.9;
          col.position.set(px, 2.1, pz);
          scene.add(col);
        }
      }

      const name = isHall ? `${city.name} 도시 청사` : `${city.name} ${shopNames[i % shopNames.length]}`;
      const building = {
        id: 'b' + i, name, x: bx, z: bz, w, d, h,
        door: new THREE.Vector3(doorX, 0, doorZ),
        minX: bx - Math.max(w, d) / 2 - 1.0, maxX: bx + Math.max(w, d) / 2 + 1.0,
        minZ: bz - Math.max(w, d) / 2 - 1.0, maxZ: bz + Math.max(w, d) / 2 + 1.0
      };
      this.buildings.push(building);
      this.interactables.push({ type: 'building', name, pos: building.door, building });
      place.push({ bx, bz, w, d });
    }
    void countryColor;
  }

  _buildNpcs(scene, rng, isLow) {
    this.npcs = [];
    const world = this.world;
    const city = this.city;
    const npcGroup = new THREE.Group();
    scene.add(npcGroup);
    this._npcGroup = npcGroup;
    const sameCity = (world.humans || []).filter((h) => h.alive && h.cityId === city.id && h.id !== this.human.id);
    sameCity.sort((a, b) => (b.isLeader ? 50 : 0) + b.fame - ((a.isLeader ? 50 : 0) + a.fame));
    const npcSpecs = [];
    for (const h of sameCity.slice(0, isLow ? 4 : 6)) {
      npcSpecs.push({ name: h.name, job: h.job, humanId: h.id, belief: h.belief, goal: h.lifeGoal, specialRole: h.specialRole || null, gender: h.gender });
    }
    const fillerNames = ['주민 민수', '주민 지아', '주민 하람', '주민 소연', '주민 도현', '주민 유라'];
    for (let i = 0; npcSpecs.length < (isLow ? 6 : 10) && i < fillerNames.length; i++) {
      npcSpecs.push({ name: fillerNames[i], job: JOBS[(i * 3 + city.name.length) % JOBS.length], humanId: null, belief: '평화를 믿는다', goal: '평범한 하루를 보내기', specialRole: null, gender: i % 2 ? 'female' : 'male' });
    }
    const coats = ['#5b8def', '#f27d6a', '#59c98d', '#f2b84c', '#b07dff', '#4fc4d1', '#f28fb0', '#8fa0b8', '#e8824a', '#7fc85a'];
    const hairs = ['#3a2a22', '#5a3a22', '#1f1a1a', '#c8963c', '#8a4a2a', '#6b4bc8', '#d86a8a'];
    const skins = ['#ffe0c4', '#ffd6b0', '#f6cda6', '#e8b890'];
    for (let i = 0; i < npcSpecs.length; i++) {
      const spec = npcSpecs[i];
      const isCriminal = spec.specialRole && /살인범|범죄자|악당/.test(spec.specialRole);
      const skin = skins[Math.floor(rng() * skins.length)];
      const hair = hairs[Math.floor(rng() * hairs.length)];
      const coat = isCriminal ? '#3a2a3a' : coats[i % coats.length];
      const pants = i % 3 === 0 ? '#3b4a66' : '#4a5568';
      const char = this._makeCharacter({
        skin, hair, coat, pants, boots: isCriminal ? '#1a1a1a' : '#4a3226',
        skirt: spec.gender === 'female' && i % 2 === 0, ribbon: spec.gender === 'female' && i % 3 === 0,
        faceSeed: 100 + i, gender: spec.gender || 'male', scale: 1.0
      });
      const ang = rng() * Math.PI * 2;
      const rr = 5.5 + rng() * 10;
      char.group.position.set(Math.cos(ang) * rr, 0, Math.sin(ang) * rr);
      npcGroup.add(char.group);

      /* 머리 위 이름표 (가까울 때만) */
      const nameCanvas = makeCanvas(256, 64); const nctx = nameCanvas.getContext('2d');
      nctx.fillStyle = 'rgba(10,18,36,0.72)'; roundRectCanvas(nctx, 4, 8, 248, 44, 14); nctx.fill();
      nctx.strokeStyle = isCriminal ? '#ff6b6b' : 'rgba(242,199,106,0.85)'; nctx.lineWidth = 2; nctx.stroke();
      nctx.fillStyle = isCriminal ? '#ffb0b0' : '#fff4d8';
      nctx.font = '700 24px -apple-system, "Apple SD Gothic Neo", sans-serif';
      nctx.textAlign = 'center'; nctx.textBaseline = 'middle';
      nctx.fillText(`${isCriminal ? '🔪 ' : ''}${spec.name} · ${spec.job}`, 128, 31, 232);
      const nameTex = toTex(nameCanvas);
      nameTex.userData = { sharedTex: false };
      const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: nameTex, transparent: true, depthWrite: false, depthTest: false }));
      tag.scale.set(1.5, 0.375, 1);
      tag.position.set(0, 2.12, 0);
      tag.renderOrder = 5;
      char.group.add(tag);

      const npc = {
        ...spec, char, group: char.group, tag,
        pos: char.group.position.clone(),
        target: new THREE.Vector3((rng() - 0.5) * 26, 0, (rng() - 0.5) * 26),
        speed: 1.0 + rng() * 0.8,
        talkCount: 0,
        phase: rng() * Math.PI * 2,
        fleeTimer: 0,
        isCriminal
      };
      this.npcs.push(npc);
    }
  }

  _buildPlayer(scene, country) {
    const h = this.human;
    const coat = (country && country.color) || '#ffd76a';
    const female = h.gender === 'female';
    const char = this._makeCharacter({
      skin: '#ffe0c4', hair: female ? '#6a4028' : '#3a2a22',
      coat: '#ffffff', pants: '#3b4a66', boots: '#5a3a26',
      skirt: female, ribbon: female, faceSeed: hashStr(h.id || 'player') % 9000 + 1, gender: h.gender || 'male',
      capeColor: coat, scale: 1.0
    });
    /* 플레이어 외투 색을 옷 칼라로 */
    char.group.position.copy(this.playerPos);
    scene.add(char.group);
    this._playerChar = char;
    this._playerGroup = char.group;

    /* 주변 등불 (밤에도 밝게) */
    const lantern = new THREE.PointLight(0xfff0c8, 0.55, 20, 1.4);
    lantern.position.set(0, 2.2, 0);
    char.group.add(lantern);
    this._lantern = lantern;

    /* 로우폴리 피스톨 (오른손) */
    const gun = new THREE.Group();
    const metal = this._toon('#4a5568');
    const dark = this._toon('#2a2f38');
    const grip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.2, 0.09), dark); grip.position.set(0, -0.06, 0.02); grip.rotation.x = 0.25;
    const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.09, 0.34), metal); barrel.position.set(0, 0.05, 0.16);
    const trigger = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.06, 0.06), dark); trigger.position.set(0, -0.02, 0.07);
    gun.add(grip, barrel, trigger);
    /* 총구 섬광 (원뿔 + 스프라이트) */
    const flashMat = new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
    const muzzle = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.34, 6), flashMat);
    muzzle.rotation.x = -Math.PI / 2; muzzle.position.set(0, 0.05, 0.42); muzzle.visible = false;
    const muzzleLight = new THREE.PointLight(0xffd27a, 0, 12, 1.6);
    muzzleLight.position.set(0, 0.08, 0.4);
    gun.add(muzzle, muzzleLight);
    gun.position.set(0.33, 1.02, 0.22);
    gun.rotation.y = 0.08;
    gun.visible = false;
    char.root.add(gun);
    this._gunGroup = gun;
    this._muzzle = muzzle;
    this._muzzleLight = muzzleLight;
  }

  _buildInterior() {
    const g = new THREE.Group();
    g.position.set(0, 0, INTERIOR_Z);
    const roomW = 11, roomD = 9, wallH = 3.2;
    /* 바닥 타일 */
    const floorTex = this._texTiles('#f3e8d8', '#c9b79f', 6); floorTex.repeat.set(4, 3.4);
    const floor = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.2, roomD), this._toon('#ffffff', { map: floorTex }));
    floor.position.y = -0.1; floor.receiveShadow = this.shadowsEnabled;
    g.add(floor);
    /* 벽지 (세로 줄무늬 패턴) */
    const wallCanvas = makeCanvas(128, 128); const wctx = wallCanvas.getContext('2d');
    wctx.fillStyle = '#fff3dd'; wctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 8; i++) { wctx.fillStyle = i % 2 ? 'rgba(255,190,140,0.28)' : 'rgba(255,255,255,0.5)'; wctx.fillRect(i * 16, 0, 8, 128); }
    wctx.strokeStyle = 'rgba(210,170,130,0.5)'; wctx.lineWidth = 3; wctx.strokeRect(0, 0, 128, 128);
    const wallTex = toTex(wallCanvas, { repeat: true }); wallTex.repeat.set(4, 1.2);
    const wallMat = this._toon('#ffffff', { map: wallTex });
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.2, roomD), this._toon('#fffaf0')); ceiling.position.y = wallH + 0.1; g.add(ceiling);
    const back = new THREE.Mesh(new THREE.BoxGeometry(roomW, wallH, 0.2), wallMat); back.position.set(0, wallH / 2, -roomD / 2); g.add(back);
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.2, wallH, roomD), wallMat); left.position.set(-roomW / 2, wallH / 2, 0); g.add(left);
    const right = new THREE.Mesh(new THREE.BoxGeometry(0.2, wallH, roomD), wallMat); right.position.set(roomW / 2, wallH / 2, 0); g.add(right);
    /* 앞벽 + 문 */
    const frontL = new THREE.Mesh(new THREE.BoxGeometry(roomW / 2 - 0.9, wallH, 0.2), wallMat); frontL.position.set(-(roomW / 4 + 0.45), wallH / 2, roomD / 2); g.add(frontL);
    const frontR = new THREE.Mesh(new THREE.BoxGeometry(roomW / 2 - 0.9, wallH, 0.2), wallMat); frontR.position.set(roomW / 4 + 0.45, wallH / 2, roomD / 2); g.add(frontR);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.8, wallH - 2.4, 0.2), wallMat); lintel.position.set(0, 2.4 + (wallH - 2.4) / 2, roomD / 2); g.add(lintel);
    /* 문 앞 발광 표시 */
    const exitGlow = new THREE.Mesh(new THREE.BoxGeometry(1.8, 0.1, 0.3), new THREE.MeshBasicMaterial({ color: 0x7fd1ff }));
    exitGlow.position.set(0, 0.05, roomD / 2); g.add(exitGlow);
    /* 창문 + 바깥 풍경 (하늘색 발광 평면) */
    this._windowViewMat = new THREE.MeshBasicMaterial({ color: 0xbfe3ff });
    const win = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 1.7), this._windowViewMat);
    win.position.set(-3.0, 1.9, -roomD / 2 + 0.11); g.add(win);
    const frameMat = this._toon('#ffffff');
    for (const [x, y, w, h] of [[-3.0, 2.78, 3.5, 0.14], [-3.0, 1.02, 3.5, 0.14], [-4.72, 1.9, 0.14, 1.9], [-1.28, 1.9, 0.14, 1.9], [-3.0, 1.9, 0.08, 1.7]]) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(w, h, 0.16), frameMat); f.position.set(x, y, -roomD / 2 + 0.14); g.add(f);
    }
    /* 가구: 책상 + 의자 + 책장 + 침대 + 러그 + 스탠드 */
    const wood = this._toon('#c98a4a');
    const table = new THREE.Mesh(new THREE.BoxGeometry(2.4, 0.12, 1.2), wood); table.position.set(-1.8, 0.86, -1.5); g.add(table);
    for (const [lx, lz] of [[-2.85, -2.0], [-0.75, -2.0], [-2.85, -1.0], [-0.75, -1.0]]) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.86, 0.14), wood); leg.position.set(lx, 0.43, lz); g.add(leg); }
    const lampSmall = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.3, 10), this._toon('#ffd76a')); lampSmall.position.set(-2.2, 1.1, -1.8); g.add(lampSmall);
    const chair = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.1, 0.7), this._toon('#5b8def')); chair.position.set(-1.8, 0.5, -0.4); g.add(chair);
    const chairBack = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.8, 0.1), this._toon('#5b8def')); chairBack.position.set(-1.8, 0.9, -0.08); g.add(chairBack);
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.3, 0.5), this._toon('#a06a3a')); shelf.position.set(1.8, 1.15, -4.2); g.add(shelf);
    for (let i = 0; i < 10; i++) { const bk = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.36, 0.3), this._toon(['#ff8a5c', '#5aa9e6', '#4fc45a', '#ffd95a', '#b07dff'][i % 5])); bk.position.set(0.7 + i * 0.22, 0.6 + (i % 3) * 0.62, -4.0); g.add(bk); }
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.55, 3.2), this._toon('#f28fb0')); bed.position.set(3.3, 0.3, -2.0); g.add(bed);
    const pillow = new THREE.Mesh(new THREE.BoxGeometry(1.5, 0.2, 0.6), this._toon('#ffffff')); pillow.position.set(3.3, 0.68, -3.2); g.add(pillow);
    const rug = new THREE.Mesh(new THREE.CircleGeometry(1.8, 20), this._toon('#7fd1ff')); rug.rotation.x = -Math.PI / 2; rug.position.set(0.4, 0.02, 0.6); g.add(rug);
    /* 조명 */
    const lamp = new THREE.PointLight(0xffd9a0, 1.25, 18, 1.4); lamp.position.set(0, 2.85, 0); g.add(lamp);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), new THREE.MeshBasicMaterial({ color: 0xffe6b0 })); bulb.position.copy(lamp.position); g.add(bulb);
    const ceilShade = new THREE.Mesh(new THREE.ConeGeometry(0.5, 0.3, 12), this._toon('#fff3d8')); ceilShade.position.set(0, 3.05, 0); g.add(ceilShade);
    g.visible = false;
    this.scene.add(g);
    this.interiorGroup = g;
  }

  _buildWeather(scene) {
    /* 비: LineSegments 빗줄기 */
    const rainCount = 360;
    const rPos = new Float32Array(rainCount * 2 * 3);
    const rGeo = new THREE.BufferGeometry();
    rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
    this._rain = new THREE.LineSegments(rGeo, new THREE.LineBasicMaterial({ color: 0xbfe0ff, transparent: true, opacity: 0.55 }));
    this._rain.frustumCulled = false;
    this._rain.visible = false;
    scene.add(this._rain);
    this._rainPos = rPos;
    this._rainCount = rainCount;
    this._rainState = [];
    for (let i = 0; i < rainCount; i++) this._rainState.push({ x: (Math.random() - 0.5) * 36, y: Math.random() * 18, z: (Math.random() - 0.5) * 36, s: 0.7 + Math.random() * 0.6 });

    /* 눈: 둥글고 부드러운 알파 원형 스프라이트형 Points */
    const snowCount = 320;
    const sPos = new Float32Array(snowCount * 3);
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    this._snowTex = this._texSnow();
    this._snow = new THREE.Points(sGeo, new THREE.PointsMaterial({ map: this._snowTex, color: 0xffffff, size: 0.42, transparent: true, opacity: 0.95, depthWrite: false, sizeAttenuation: true }));
    this._snow.frustumCulled = false;
    this._snow.visible = false;
    scene.add(this._snow);
    this._snowPos = sPos;
    this._snowState = [];
    for (let i = 0; i < snowCount; i++) this._snowState.push({ x: (Math.random() - 0.5) * 36, y: Math.random() * 16, z: (Math.random() - 0.5) * 36, s: 0.6 + Math.random() * 0.7, drift: Math.random() * Math.PI * 2 });

    /* 폭풍 번개 볼트 */
    const boltGeo = new THREE.BufferGeometry();
    boltGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(10 * 3), 3));
    this._bolt = new THREE.Line(boltGeo, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0 }));
    this._bolt.frustumCulled = false;
    scene.add(this._bolt);
    this._boltLight = new THREE.PointLight(0xdcebff, 0, 120, 1.2);
    this._boltLight.position.set(0, 30, -20);
    scene.add(this._boltLight);
  }

  _buildDisasterProps(scene) {
    const g = new THREE.Group();
    g.visible = false;
    /* 운석 */
    const meteor = new THREE.Mesh(new THREE.SphereGeometry(0.9, 12, 10), new THREE.MeshBasicMaterial({ color: 0xffb04a, toneMapped: false }));
    const meteorTrail = new THREE.Mesh(new THREE.ConeGeometry(0.8, 7, 8, 1, true), new THREE.MeshBasicMaterial({ color: 0xff8a3c, transparent: true, opacity: 0.7, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    meteorTrail.rotation.x = Math.PI / 2; meteorTrail.position.z = 3.4;
    const meteorGroup = new THREE.Group(); meteorGroup.add(meteor, meteorTrail);
    meteorGroup.visible = false;
    g.add(meteorGroup);
    /* 폭발구 + 충격파 링 */
    const fireball = new THREE.Mesh(new THREE.SphereGeometry(1, 16, 12), new THREE.MeshBasicMaterial({ color: 0xffa84a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
    fireball.visible = false; g.add(fireball);
    const shockRing = new THREE.Mesh(new THREE.RingGeometry(0.7, 0.95, 40), new THREE.MeshBasicMaterial({ color: 0xffd08a, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
    shockRing.rotation.x = -Math.PI / 2; shockRing.position.y = 0.08; shockRing.visible = false; g.add(shockRing);
    const explosionLight = new THREE.PointLight(0xffa84a, 0, 80, 1.3); explosionLight.position.set(0, 4, 0); g.add(explosionLight);
    /* 홍수 물 평면 */
    const flood = new THREE.Mesh(new THREE.CircleGeometry(90, 32), new THREE.MeshToonMaterial({ color: 0x4fa8ff, gradientMap: this._gradientMap(), transparent: true, opacity: 0.55 }));
    flood.rotation.x = -Math.PI / 2; flood.position.y = -0.5; flood.visible = false; g.add(flood);
    /* 화산 재/불티 + 역병 안개 */
    const emberCount = 120;
    const emberPos = new Float32Array(emberCount * 3);
    const emberGeo = new THREE.BufferGeometry(); emberGeo.setAttribute('position', new THREE.BufferAttribute(emberPos, 3));
    const embers = new THREE.Points(emberGeo, new THREE.PointsMaterial({ color: 0xff7a3a, size: 0.35, transparent: true, opacity: 0.9, depthWrite: false, blending: THREE.AdditiveBlending }));
    embers.frustumCulled = false; embers.visible = false; g.add(embers);
    this._emberCount = emberCount; this._embers = embers; this._emberPos = emberPos;
    const emberState = []; for (let i = 0; i < emberCount; i++) emberState.push({ x: (Math.random() - 0.5) * 40, y: Math.random() * 20, z: (Math.random() - 0.5) * 40, s: 0.5 + Math.random() });
    this._emberState = emberState;
    /* 핵 버섯구름 */
    const mushroom = new THREE.Group();
    const stem = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 2.2, 10, 14), new THREE.MeshToonMaterial({ color: 0xffe0b0, gradientMap: this._gradientMap(), emissive: 0xff9a4a, emissiveIntensity: 0.5 }));
    stem.position.y = 5;
    const cap = new THREE.Mesh(new THREE.SphereGeometry(4.2, 16, 12), new THREE.MeshToonMaterial({ color: 0xffd0a0, gradientMap: this._gradientMap(), emissive: 0xff9a4a, emissiveIntensity: 0.5 }));
    cap.position.y = 11.5; cap.scale.set(1.4, 0.7, 1.4);
    mushroom.add(stem, cap); mushroom.position.set(18, 0, -24); mushroom.visible = false; g.add(mushroom);
    scene.add(g);
    this._disasterGroup = g;
    this._disasterProps = { meteorGroup, meteor, fireball, shockRing, explosionLight, flood, embers, mushroom };
  }

  /* ── 환경(하늘·조명) 갱신 ───────────────────────────────── */
  _updateEnvironment(force = false) {
    if (!this.scene || !this.world) return;
    const w = this.world;
    const parts = secondsToParts(w.clock.totalSeconds);
    const hour = parts.hour + parts.minute / 60;
    /* 시간대 팔레트: 아침(5~8) · 낮(8~17) · 노을(17~20) · 밤(20~5) — 밝고 선명한 색 대비 */
    const palettes = {
      night:   { top: '#1f2f66', horizon: '#4a63a8', fog: '#3a4c86', sun: '#9fb8ff', sunI: 0.55, hemi: 0.62, hemiSky: 0x9fb4ff, hemiGround: 0x4a6a5a, sunY: 0.25, night: true },
      morning: { top: '#4a9be8', horizon: '#ffd2a8', fog: '#ffdcc0', sun: '#ffd9a0', sunI: 1.15, hemi: 0.85, hemiSky: 0xffe4cc, hemiGround: 0x9bd07a, sunY: 0.35, night: false },
      day:     { top: '#3f8fe8', horizon: '#cdeeff', fog: '#cfeaff', sun: '#fff6e0', sunI: 1.5, hemi: 1.0, hemiSky: 0xdff2ff, hemiGround: 0x9bd07a, sunY: 0.95, night: false },
      sunset:  { top: '#6a5ad8', horizon: '#ff9a6a', fog: '#ffb48a', sun: '#ff9a5c', sunI: 1.05, hemi: 0.8, hemiSky: 0xffc8a0, hemiGround: 0x8aa06a, sunY: 0.28, night: false }
    };
    let phase;
    if (hour >= 5 && hour < 8) phase = 'morning';
    else if (hour >= 8 && hour < 17) phase = 'day';
    else if (hour >= 17 && hour < 20) phase = 'sunset';
    else phase = 'night';
    const pal = palettes[phase];
    const nightFactor = phase === 'night' ? 1 : phase === 'sunset' ? 0.45 : phase === 'morning' ? 0.25 : 0;

    /* 날씨 보정 */
    const wk = this.weatherKey;
    const weatherTint = {
      clear: null, rain: new THREE.Color('#5a6a80'), snow: new THREE.Color('#d8e6f4'),
      storm: new THREE.Color('#3a4358'), typhoon: new THREE.Color('#323c52'), drought: new THREE.Color('#f2c88a')
    }[wk] || null;
    const top = new THREE.Color(pal.top); const horizon = new THREE.Color(pal.horizon); const fog = new THREE.Color(pal.fog);
    let sunColor = new THREE.Color(pal.sun); let sunI = pal.sunI; let hemi = pal.hemi;
    if (weatherTint) {
      const k = wk === 'rain' ? 0.55 : wk === 'snow' ? 0.45 : wk === 'drought' ? 0.35 : 0.7;
      top.lerp(weatherTint, k); horizon.lerp(weatherTint, k); fog.lerp(weatherTint, k);
      sunI *= wk === 'storm' || wk === 'typhoon' ? 0.45 : wk === 'rain' ? 0.7 : wk === 'snow' ? 0.85 : 1;
      if (phase === 'day') hemi *= 0.8;
    }
    /* 재앙 붉은 안개 */
    const dis = this.disaster;
    if (dis.duration > 0 && dis.t > 0) {
      const k = Math.min(1, dis.t / 1.2) * (1 - Math.min(1, Math.max(0, (dis.t - dis.duration * 0.6) / (dis.duration * 0.4))));
      if (dis.kind === 'plague') { fog.lerp(new THREE.Color('#4a8a4a'), k * 0.7); horizon.lerp(new THREE.Color('#5a9a5a'), k * 0.5); }
      else { fog.lerp(new THREE.Color('#7a2a20'), k * 0.75); horizon.lerp(new THREE.Color('#a03a2a'), k * 0.6); top.lerp(new THREE.Color('#4a1a1a'), k * 0.5); }
      sunI *= 1 - k * 0.35;
    }
    /* 번개 플래시 */
    if (this._timers.flash > 0) {
      const f = this._timers.flash;
      horizon.lerp(new THREE.Color('#ffffff'), f * 0.8);
      top.lerp(new THREE.Color('#e0ecff'), f * 0.6);
      hemi += f * 1.4;
      sunI += f * 1.2;
    }

    this._skyMat.uniforms.topColor.value.copy(top);
    this._skyMat.uniforms.horizonColor.value.copy(horizon);
    this._skyMat.uniforms.sunColor.value.copy(sunColor);
    this.scene.fog.color.copy(fog);
    if (this.scene.fog) { this.scene.fog.near = nightFactor > 0.5 ? 60 : 80; this.scene.fog.far = nightFactor > 0.5 ? 180 : 210; }
    this.scene.background = fog.clone();

    /* 태양/달 방향과 원반 */
    const sunAngle = ((hour - 6) / 12) * Math.PI; /* 6시 동쪽 → 18시 서쪽 */
    const sunY = Math.max(0.08, Math.sin(sunAngle) * 0.95 + 0.08);
    const sx = Math.cos(sunAngle) * 180;
    const sy = sunY * 190 + 20;
    const sz = -40 + Math.sin(sunAngle * 0.5) * 40;
    this._sunLight.position.set(sx * 0.35, sy * 0.4 + 10, sz * 0.35 + 20);
    this._sunLight.intensity = sunI;
    this._sunLight.color.copy(sunColor);
    this._skyMat.uniforms.sunDir.value.set(sx, sy, sz).normalize();
    if (phase === 'night') {
      /* 밤에는 달이 태양 원반 자리에 (달빛) */
      this._sunDisc.position.set(-sx * 0.6, 150, 160);
      this._sunDisc.scale.set(46, 46, 1);
      this._sunDisc.material.color.set('#cfe0ff');
    } else {
      this._sunDisc.position.set(sx, sy, sz);
      this._sunDisc.scale.set(phase === 'sunset' || phase === 'morning' ? 86 : 64, phase === 'sunset' || phase === 'morning' ? 86 : 64, 1);
      this._sunDisc.material.color.set(phase === 'sunset' ? '#ffb07a' : '#fff6d8');
    }
    this.hemi.intensity = hemi;
    this.hemi.color.set(pal.hemiSky);
    this.hemi.groundColor.set(pal.hemiGround);
    this._stars.material.opacity = nightFactor > 0.5 ? 0.9 : 0;
    /* 구름 색 */
    for (const c of this._clouds) {
      c.material.color.copy(weatherTint && (wk === 'storm' || wk === 'typhoon' || wk === 'rain') ? new THREE.Color('#8a94a8') : new THREE.Color('#ffffff'));
      if (nightFactor > 0.5) c.material.color.multiplyScalar(0.55);
      c.material.opacity = (wk === 'clear' ? c.userData.baseOpacity * 0.9 : Math.min(1, c.userData.baseOpacity + 0.08));
      if (wk === 'drought') c.material.opacity *= 0.35;
    }
    /* 건물 야간 실내등 */
    for (const m of this._windowMats) m.emissiveIntensity = nightFactor * 1.15;
    /* 가로등 불빛 번짐 */
    for (const gl of this._glows) gl.material.opacity = 0.08 + nightFactor * 0.85 + (wk === 'storm' || wk === 'typhoon' ? 0.25 : 0);
    if (this._lantern) this._lantern.intensity = 0.35 + nightFactor * 0.75;
    if (this._windowViewMat) this._windowViewMat.color.copy(mixColor(top, horizon, 0.55).lerp(fog, 0.2));
    /* 그림자 방향 */
    if (this.shadowsEnabled) this._sunLight.target.position.set(this.playerPos.x, 0, this.playerPos.z);
  }

  /* ── 날씨 파티클 ───────────────────────────────────────── */
  _updateWeatherParticles(dt, simActive) {
    const key = this.weatherKey;
    const isRain = key === 'rain' || key === 'storm' || key === 'typhoon';
    const isSnow = key === 'snow';
    const outside = this.state === 'outside';
    this._rain.visible = outside && isRain;
    this._snow.visible = outside && isSnow;
    const px = this.playerPos.x, pz = this.playerPos.z;
    const stormy = key === 'storm' || key === 'typhoon';
    if (this._rain.visible) {
      const arr = this._rainPos;
      const windX = key === 'typhoon' ? 16 : key === 'storm' ? 7 : 1.6;
      const fall = key === 'typhoon' ? 26 : 19;
      for (let i = 0; i < this._rainCount; i++) {
        const p = this._rainState[i];
        if (simActive) {
          p.y -= fall * dt * p.s;
          p.x += windX * dt * p.s;
          if (p.y < 0) { p.y = 16 + Math.random() * 3; p.x = (Math.random() - 0.5) * 36; p.z = (Math.random() - 0.5) * 36; }
          if (p.x > 18) p.x = -18;
        }
        const x = px + p.x, z = pz + p.z;
        arr[i * 6] = x; arr[i * 6 + 1] = p.y; arr[i * 6 + 2] = z;
        arr[i * 6 + 3] = x - windX * 0.03 * p.s; arr[i * 6 + 4] = p.y - 0.75 * p.s; arr[i * 6 + 5] = z;
      }
      this._rain.geometry.attributes.position.needsUpdate = true;
      this._rain.material.opacity = stormy ? 0.68 : 0.5;
    }
    if (this._snow.visible) {
      const arr = this._snowPos;
      for (let i = 0; i < this._snowState.length; i++) {
        const p = this._snowState[i];
        if (simActive) {
          p.y -= 1.35 * dt * p.s;
          p.drift += dt * 1.4;
          p.x += Math.sin(p.drift) * 0.5 * dt + 0.3 * dt;
          if (p.y < 0) { p.y = 15 + Math.random() * 2; p.x = (Math.random() - 0.5) * 36; p.z = (Math.random() - 0.5) * 36; }
          if (p.x > 18) p.x = -18;
        }
        arr[i * 3] = px + p.x; arr[i * 3 + 1] = p.y; arr[i * 3 + 2] = pz + p.z;
      }
      this._snow.geometry.attributes.position.needsUpdate = true;
    }
    /* 폭풍·태풍 번개 */
    if (stormy && outside && simActive) {
      this._timers.lightning -= dt;
      if (this._timers.lightning <= 0) {
        this._timers.lightning = (key === 'typhoon' ? 1.6 : 2.4) + Math.random() * 3.2;
        this._timers.flash = 1;
        this._strikeLightning();
        if (this.onSound) this.onSound('thunder');
      }
    }
    /* 나무 바람 흔들림 */
    const windAmp = key === 'typhoon' ? 0.16 : key === 'storm' ? 0.08 : 0.02;
    this._motor.time += dt;
    for (const t of this._trees) {
      t.group.rotation.z = Math.sin(this._motor.time * 2.2 + t.phase) * windAmp;
      t.group.rotation.x = Math.cos(this._motor.time * 1.7 + t.phase) * windAmp * 0.6;
    }
    if (this._timers.flash > 0) this._timers.flash = Math.max(0, this._timers.flash - dt * 3.4);
    this._boltLight.intensity = this._timers.flash * 6;
  }

  _strikeLightning() {
    const arr = this._bolt.geometry.attributes.position;
    const bx = this.playerPos.x + (Math.random() - 0.5) * 60;
    const bz = this.playerPos.z - 10 - Math.random() * 40;
    for (let i = 0; i < 10; i++) {
      const t = i / 9;
      const jitter = (1 - t) * (Math.random() - 0.5) * 6;
      arr.setXYZ(i, bx + jitter, 46 - t * 46, bz + jitter * 0.4);
    }
    arr.needsUpdate = true;
    this._bolt.position.set(0, 0, 0);
    this._bolt.material.opacity = 1;
    this._boltLight.position.set(bx, 20, bz);
    setTimeout(() => { if (this._bolt) this._bolt.material.opacity = 0; }, 120);
  }

  /* ── 대재난 트리거 (신의 말씀 대재난과 연동) ─────────────── */
  triggerDisaster(kind, opts = {}) {
    if (!this.active) return;
    const k = kind === 'war_strike' ? 'nuclear' : kind;
    this.disaster = { kind: k, t: 0.001, duration: k === 'earthquake' ? 4.2 : k === 'lightning' ? 1.2 : 4.6 };
    this.shake = k === 'earthquake' ? 1 : k === 'nuclear' || k === 'meteor' ? 0.9 : k === 'volcano' ? 0.45 : 0.2;
    if (k === 'earthquake') this._timers.flash = 0;
    if (k === 'lightning') this._timers.flash = 1;
    if (k === 'lightning') this._strikeLightning();
    if (k === 'nuclear') this._timers.flash = 1;
    if (k === 'flood') this.floodLevel = 0.35;
    if ((k === 'meteor' || k === 'nuclear') && this._disasterProps) {
      const p = this._disasterProps;
      p.meteorGroup.visible = true;
      p.meteorGroup.userData.start = { x: -40, y: 65, z: -70 };
      p.meteorGroup.position.set(-40, 65, -70);
      p.meteorGroup.userData.target = k === 'nuclear' ? { x: 18, y: 2, z: -24 } : { x: 0, y: 0, z: 0 };
    }
    if (this.onSound) this.onSound(k === 'lightning' ? 'thunder' : k === 'earthquake' ? 'rumble' : 'explosion');
    void opts;
  }

  _updateDisaster(dt) {
    const d = this.disaster;
    const props = this._disasterProps;
    if (!props) return;
    const active = d.t > 0;
    this._disasterGroup.visible = active;
    props.fireball.visible = false;
    props.shockRing.visible = false;
    props.flood.visible = false;
    props.embers.visible = false;
    props.mushroom.visible = false;
    if (props.meteorGroup.userData.start && d.kind !== 'meteor' && d.kind !== 'nuclear') props.meteorGroup.visible = false;
    if (!active) { this.shake = 0; this.floodLevel = 0; return; }
    d.t += dt;
    const p = d.t / d.duration;
    if (d.t >= d.duration) { d.t = 0; d.duration = 0; d.kind = null; this.shake = 0; return; }

    /* 지진: 화면 흔들림 + 먼지/불티 대신 재 파티클 */
    if (d.kind === 'earthquake') {
      this.shake = Math.max(0, (1 - p) * 1.1);
      props.embers.visible = true;
      props.embers.material.color.set('#d8c0a0');
      this._updateEmbers(dt, 1.4, 4);
    } else if (d.kind === 'volcano') {
      props.embers.visible = true;
      props.embers.material.color.set('#ff7a3a');
      this._updateEmbers(dt, 2.4, 22);
      this.shake = Math.max(0, (1 - p) * 0.4);
    } else if (d.kind === 'plague') {
      props.embers.visible = true;
      props.embers.material.color.set('#8aff9a');
      this._updateEmbers(dt, 0.8, 3);
    } else if (d.kind === 'flood') {
      props.flood.visible = true;
      const rise = Math.sin(Math.min(1, p * 1.3) * Math.PI) * 1.1;
      props.flood.position.y = 0.05 + rise;
      this.floodLevel = rise;
    } else if (d.kind === 'meteor' || d.kind === 'nuclear') {
      const mg = props.meteorGroup;
      const impactAt = 0.36;
      if (p < impactAt) {
        mg.visible = true;
        const t = p / impactAt;
        const s = mg.userData.start; const tg = mg.userData.target;
        mg.position.set(s.x + (tg.x - s.x) * t, s.y + (tg.y - s.y) * t * t, s.z + (tg.z - s.z) * t);
        const dir = new THREE.Vector3(tg.x - s.x, tg.y - s.y, tg.z - s.z).normalize();
        mg.lookAt(mg.position.clone().sub(dir));
        this.shake = Math.max(this.shake, 0.35);
      } else {
        mg.visible = false;
        const ip = (p - impactAt) / (1 - impactAt);
        const tg = mg.userData.target;
        props.fireball.visible = ip < 0.6;
        props.fireball.position.set(tg.x, 2 + ip * 6, tg.z);
        props.fireball.scale.setScalar(1 + ip * 14);
        props.fireball.material.opacity = Math.max(0, 0.95 - ip * 1.5);
        props.explosionLight.intensity = Math.max(0, (1 - ip * 1.6) * 9);
        props.explosionLight.position.set(tg.x, 4, tg.z);
        props.shockRing.visible = true;
        props.shockRing.position.set(tg.x, 0.1, tg.z);
        props.shockRing.scale.setScalar(1 + ip * 22);
        props.shockRing.material.opacity = Math.max(0, (1 - ip) * 0.9);
        if (d.kind === 'nuclear') {
          props.mushroom.visible = ip < 0.85;
          props.mushroom.scale.setScalar(0.5 + Math.min(1, ip * 2.6) * 1.1);
        }
        props.embers.visible = true;
        props.embers.material.color.set('#ffb46a');
        this._updateEmbers(dt, 3.2, 14);
        this.shake = Math.max(0, (1 - ip) * 1.2);
      }
    } else if (d.kind === 'lightning') {
      this._timers.flash = Math.max(this._timers.flash, 1 - p);
    }
  }

  _updateEmbers(dt, riseSpeed, spread) {
    const arr = this._emberPos;
    for (let i = 0; i < this._emberCount; i++) {
      const e = this._emberState[i];
      e.y += dt * riseSpeed * e.s;
      e.x += Math.sin(e.y * 0.3 + i) * dt * 0.8;
      if (e.y > 24) { e.y = 0; e.x = (Math.random() - 0.5) * spread * 2; e.z = (Math.random() - 0.5) * spread * 2; }
      arr[i * 3] = this.playerPos.x + e.x * (spread / 20 + 0.4);
      arr[i * 3 + 1] = e.y;
      arr[i * 3 + 2] = this.playerPos.z + e.z * (spread / 20 + 0.4);
    }
    this._embers.geometry.attributes.position.needsUpdate = true;
  }

  /* ── 반응 이모지 (NPC 머리 위) ──────────────────────────── */
  spawnReaction(worldPos, emoji, opts = {}) {
    if (!this.scene) return;
    try {
      const tex = this._texEmoji(emoji);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false }));
      const s = opts.size || 0.6;
      sp.scale.set(s, s, 1);
      sp.position.copy(worldPos);
      sp.position.y += opts.yOffset !== undefined ? opts.yOffset : 2.15;
      sp.renderOrder = 10;
      this.scene.add(sp);
      this.reactions.push({ sprite: sp, life: 1.5, age: 0, baseY: sp.position.y, scale: s, tex });
    } catch (e) { /* ignore */ }
  }

  _updateReactions(dt) {
    for (let i = this.reactions.length - 1; i >= 0; i--) {
      const r = this.reactions[i];
      r.age += dt;
      const k = r.age / r.life;
      r.sprite.position.y = r.baseY + k * 0.7;
      r.sprite.material.opacity = Math.max(0, 1 - k * k);
      const sc = r.scale * (1 + Math.sin(Math.min(1, k * 3) * Math.PI * 0.5) * 0.35);
      r.sprite.scale.set(sc, sc, 1);
      if (r.age >= r.life) {
        if (r.sprite.parent) r.sprite.parent.remove(r.sprite);
        try { r.sprite.material.map.dispose(); r.sprite.material.dispose(); } catch (e) { /* ignore */ }
        this.reactions.splice(i, 1);
      }
    }
  }

  /* ── 입력/안내 ─────────────────────────────────────────── */
  _nearest(list, pos, range) {
    let best = null, bestD = range;
    for (const it of list) {
      const d = Math.hypot(it.pos.x - pos.x, it.pos.z - pos.z);
      if (d < bestD) { bestD = d; best = it; }
    }
    return best ? { item: best, distance: bestD } : null;
  }
  _nearestNpc(range = INTERACT_RANGE) {
    let best = null, bestD = range;
    for (const npc of this.npcs) {
      const d = Math.hypot(npc.pos.x - this.playerPos.x, npc.pos.z - this.playerPos.z);
      if (d < bestD) { bestD = d; best = npc; }
    }
    return best;
  }
  _nearestDoor() {
    const list = this.interactables.map((it) => ({ pos: it.pos, item: it }));
    const near = this._nearest(list, this.playerPos, INTERACT_RANGE + 0.4);
    return near ? near.item : null;
  }
  getNearestNpcInfo() {
    const npc = this._nearestNpc(18);
    if (!npc) return null;
    return { npcHumanId: npc.humanId || null, npcName: npc.name, npcJob: npc.job, isNpc: true, isCriminal: !!npc.isCriminal, npc };
  }
  getPrompt() {
    if (!this.active) return '';
    if (this.state === 'inside') {
      const d = Math.hypot(this.playerPos.x - 0, this.playerPos.z - (INTERIOR_Z + 4.1));
      return d < 2.4 ? '문 앞 — 상호작용 버튼으로 밖으로 나가기' : '건물 내부 — 문(파란 표시)으로 돌아가세요';
    }
    const npc = this._nearestNpc();
    if (npc) return `${npc.name} (${npc.job}) — 대화하기`;
    const door = this._nearestDoor();
    if (door) return `${door.name} — 문 앞 (들어가기)`;
    return '';
  }

  interact() {
    if (!this.active) return { type: 'none', text: '인간 시점이 아닙니다.' };
    if (this.state === 'inside') {
      const d = Math.hypot(this.playerPos.x, this.playerPos.z - (INTERIOR_Z + 4.1));
      if (d < 2.4) {
        this.state = 'outside';
        this.interiorGroup.visible = false;
        this.playerPos.copy(this.savedOutsidePos);
        if (this._playerGroup) this._playerGroup.visible = this.viewMode === 'third';
        if (this._ground) this._ground.visible = true;
        return { type: 'exit', text: '건물 밖으로 나왔습니다.' };
      }
      return { type: 'info', text: '아늑한 실내 공간입니다. 책상·침대·책장을 둘러보거나 앞쪽 문으로 나가세요.' };
    }
    const npc = this._nearestNpc();
    if (npc) {
      npc.talkCount++;
      const weather = WEATHER_TYPES[this.weatherKey] || WEATHER_TYPES.clear;
      const lines = [
        `요즘 ${this.city.name} 날씨는 ${weather.label}이라 ${this.weatherKey === 'snow' || this.weatherKey === 'rain' ? '집에 있고 싶어요' : '밖에 나가기 좋아요'}.`,
        `저는 ${npc.job}입니다. ${this.human.name}님은 ${this.human.job}이시죠?`,
        `제가 믿는 건 "${npc.belief}"이에요. ${this.human.name}님은 어떻게 생각하세요?`,
        `제 소원은 "${npc.goal || '평안한 삶'}"이에요.`,
        `${this.city.name}에 ${this.human.name}님 같은 분이 계셔서 든든합니다.`
      ];
      const text = npc.isCriminal ? '…왠지 위험한 기운이 느껴진다. 빨리 벗어나는 게 좋겠다.' : lines[npc.talkCount % lines.length];
      this._applyTalkEffect(npc);
      this.spawnReaction(npc.pos.clone().setY(0), npc.isCriminal ? '💢' : '💬', { size: 0.5 });
      return { type: 'dialog', name: `${npc.name} (${npc.job})`, text };
    }
    const door = this._nearestDoor();
    if (door) {
      this.savedOutsidePos.copy(this.playerPos);
      this.state = 'inside';
      this.playerPos.set(0, 0, INTERIOR_Z + 2.2);
      this.playerVelY = 0; this.playerOnGround = true;
      this.lookYaw = 0; this.lookPitch = 0;
      this.interiorGroup.visible = true;
      if (this._playerGroup) this._playerGroup.visible = this.viewMode === 'third';
      return { type: 'enter', text: `${door.name} 내부로 들어갔습니다. 문 앞에서 상호작용하면 나올 수 있습니다.` };
    }
    return { type: 'none', text: '가까이에 상호작용할 대상이 없습니다.' };
  }

  _applyTalkEffect(npc) {
    const w = this.world;
    const h = this.human;
    if (!w || !h) return;
    if (npc.humanId) {
      const other = findHuman(w, npc.humanId);
      const player = findHuman(w, h.id) || h;
      if (other && other.alive) {
        if (!player.relationships[other.id]) linkRelationship(w, player, other, 'friend', 25);
        else {
          player.relationships[other.id].opinion = clamp(player.relationships[other.id].opinion + 3, -100, 100);
          if (other.relationships[player.id]) other.relationships[player.id].opinion = clamp(other.relationships[player.id].opinion + 3, -100, 100);
        }
        if (npc.talkCount === 1) addMemory(player, secondsToParts(w.clock.totalSeconds).year, `${other.name}과(와) ${this.city.name}에서 대화를 나눴다`);
      }
    }
  }

  /* ── 생활 액션 · 총기 ──────────────────────────────────── */
  performAction(actionId) {
    if (!this.active || !this.human) return { ok: false, message: '인간 시점이 아닙니다.' };
    const npcInfo = this.getNearestNpcInfo();
    const ctx = {
      npcHumanId: npcInfo ? npcInfo.npcHumanId : null,
      npcName: npcInfo ? npcInfo.npcName : '',
      npcJob: npcInfo ? npcInfo.npcJob : '',
      cityName: this.city ? this.city.name : ''
    };
    const res = performHumanAction(this.world, this.human, actionId, ctx);
    if (res.ok) {
      this.actionAnim = { kind: res.animation || actionId, t: 0, duration: 1.1 };
      /* 플레이어 머리 위 반응 */
      const p = this.playerPos.clone(); p.y = 0;
      this.spawnReaction(p, res.reaction || '✨', { size: 0.62 });
      /* 가까운 NPC 반응 */
      if (res.npcReaction) {
        const npc = this._nearestNpc(8) || this.npcs[0];
        if (npc) this.spawnReaction(npc.pos.clone().setY(0), res.npcReaction, { size: 0.56 });
      }
      if (this.onSound) this.onSound('action');
    }
    return res;
  }

  equipGun(force = true) {
    if (!this._gunGroup) return false;
    this.gunEquipped = force === undefined ? !this.gunEquipped : force;
    this._gunGroup.visible = this.gunEquipped && this.state === 'outside' && (this.viewMode === 'third' || this.viewMode === 'first');
    return this.gunEquipped;
  }

  toggleGun() { return this.equipGun(!this.gunEquipped); }

  fireGun() {
    if (!this.active || !this.human) return { ok: false, message: '인간 시점이 아닙니다.' };
    if (!this.gunEquipped) this.equipGun(true);
    /* 조준 대상: 시점 방향에서 가장 가까운 NPC (전방 70도 이내) */
    const yaw = this.lookYaw;
    const fwd = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    let target = null; let best = 22;
    for (const npc of this.npcs) {
      const dx = npc.pos.x - this.playerPos.x; const dz = npc.pos.z - this.playerPos.z;
      const d = Math.hypot(dx, dz);
      if (d > best) continue;
      const dot = (dx * fwd.x + dz * fwd.z) / Math.max(0.001, d);
      if (dot < 0.35) continue;
      best = d; target = npc;
    }
    const gunTarget = target ? {
      npcHumanId: target.humanId || null, npcName: target.name, npcJob: target.job,
      isNpc: true, isCriminal: !!target.isCriminal
    } : { isNpc: false, isCriminal: false };
    const res = performGunShot(this.world, this.human, gunTarget, {});
    /* 연출: 반동 · 총구 섬광 · 탄도선 · 사운드 */
    this.gunRecoil = 1;
    this.muzzleTimer = 0.12;
    if (this._muzzle) this._muzzle.visible = true;
    if (this._muzzleLight) this._muzzleLight.intensity = 3;
    const origin = new THREE.Vector3(this.playerPos.x, this.playerPos.y + 1.45, this.playerPos.z).addScaledVector(fwd, 0.6);
    let end;
    if (target) end = new THREE.Vector3(target.pos.x, 1.2, target.pos.z);
    else end = origin.clone().addScaledVector(fwd, 26);
    if (!this._tracerLine) {
      const geo = new THREE.BufferGeometry().setFromPoints([origin, end]);
      this._tracerLine = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.95 }));
      this._tracerLine.frustumCulled = false;
      this.scene.add(this._tracerLine);
    } else {
      const posAttr = this._tracerLine.geometry.attributes.position;
      posAttr.setXYZ(0, origin.x, origin.y, origin.z);
      posAttr.setXYZ(1, end.x, end.y, end.z);
      posAttr.needsUpdate = true;
      this._tracerLine.material.opacity = 0.95;
    }
    this._tracerTimer = 0.14;
    if (this.onSound) this.onSound('gunshot');
    this.actionAnim = { kind: 'shoot', t: 0, duration: 0.5 };
    this.spawnReaction(this.playerPos.clone().setY(0), res.hitType === 'criminal' ? '🎯' : res.hitType === 'npc' ? '😱' : '💨', { size: 0.62 });
    if (target) {
      this.spawnReaction(target.pos.clone().setY(0), res.hitType === 'criminal' ? '💤' : '😱', { size: 0.6 });
      if (res.hitType !== 'criminal') {
        /* 일반 NPC 놀람/도주 */
        target.fleeTimer = 6;
        for (const other of this.npcs) {
          if (other === target) continue;
          const d = Math.hypot(other.pos.x - this.playerPos.x, other.pos.z - this.playerPos.z);
          if (d < 16) { other.fleeTimer = 4; this.spawnReaction(other.pos.clone().setY(0), '😱', { size: 0.5 }); }
        }
      } else {
        target.fleeTimer = 0;
      }
    }
    res.animation = 'shoot';
    return res;
  }

  /* ── 캐릭터 애니메이션 ─────────────────────────────────── */
  _animateCharacter(char, dt, { moving = false, speed = 0, air = false, action = null, sit = false } = {}) {
    const t = this._motor.time;
    char.phase += dt * (moving ? 7.5 + speed * 0.8 : 1.6);
    const ph = char.phase;
    if (air) {
      char.legL.rotation.x = -0.5; char.legR.rotation.x = 0.35;
      char.armL.rotation.x = -2.2; char.armR.rotation.x = -2.2;
      char.root.position.y = 0;
    } else if (moving) {
      const sw = Math.sin(ph);
      char.legL.rotation.x = sw * 0.62;
      char.legR.rotation.x = -sw * 0.62;
      char.armL.rotation.x = -sw * 0.55;
      char.armR.rotation.x = sw * 0.55;
      char.armL.rotation.z = 0.08; char.armR.rotation.z = -0.08;
      char.root.position.y = Math.abs(Math.cos(ph)) * 0.055;
      char.torso.rotation.x = 0.06;
    } else {
      /* 숨쉬기 */
      char.legL.rotation.x = 0; char.legR.rotation.x = 0;
      char.armL.rotation.x = Math.sin(t * 1.6) * 0.04; char.armR.rotation.x = -Math.sin(t * 1.6) * 0.04;
      char.armL.rotation.z = 0.06; char.armR.rotation.z = -0.06;
      char.root.position.y = Math.sin(t * 1.8) * 0.012;
      char.torso.rotation.x = 0;
      char.headG.rotation.y = Math.sin(t * 0.7) * 0.14;
    }
    if (sit) { char.root.position.y = -0.32; char.legL.rotation.x = -1.3; char.legR.rotation.x = -1.3; }
    if (action) {
      const k = action.t / action.duration;
      const env = Math.sin(Math.min(1, k) * Math.PI);
      switch (action.kind) {
        case 'exercise': {
          const j = Math.sin(action.t * 12);
          char.armL.rotation.z = 1.2 + j * 0.6; char.armR.rotation.z = -1.2 - j * 0.6;
          char.armL.rotation.x = 0; char.armR.rotation.x = 0;
          char.root.position.y = Math.abs(j) * 0.22 * env;
          char.legL.rotation.x = j * 0.2; char.legR.rotation.x = -j * 0.2;
          break;
        }
        case 'work': {
          char.armR.rotation.x = -1.2 + Math.sin(action.t * 10) * 0.6;
          char.armL.rotation.x = -1.0 + Math.sin(action.t * 10 + 0.6) * 0.4;
          char.torso.rotation.x = 0.3 * env;
          break;
        }
        case 'meal': {
          char.armR.rotation.x = -1.7 + Math.sin(action.t * 9) * 0.25; char.armL.rotation.x = -1.5 + Math.sin(action.t * 9 + 0.8) * 0.25;
          char.headG.rotation.x = 0.2 * env;
          break;
        }
        case 'study': {
          char.armL.rotation.x = -1.1; char.armR.rotation.x = -1.1;
          char.headG.rotation.x = 0.35 * env;
          break;
        }
        case 'talk': case 'politics': case 'preach': {
          char.armR.rotation.x = -1.4 + Math.sin(action.t * 7) * 0.5;
          char.armL.rotation.x = -0.6 + Math.sin(action.t * 7 + 1) * 0.3;
          char.headG.rotation.y = Math.sin(action.t * 4) * 0.25;
          if (action.kind === 'preach') { char.armL.rotation.x = -2.4; char.armR.rotation.x = -2.4; char.armL.rotation.z = 0.3; char.armR.rotation.z = -0.3; }
          break;
        }
        case 'rob': {
          char.torso.rotation.x = 0.45 * env;
          char.armR.rotation.x = -1.5 - env * 0.4; char.armL.rotation.x = -1.3;
          break;
        }
        case 'research': case 'create': case 'teach': {
          char.armR.rotation.x = -1.2 + Math.sin(action.t * 6) * 0.35;
          char.headG.rotation.y = Math.sin(action.t * 3) * 0.2;
          break;
        }
        case 'patrol': {
          char.armR.rotation.x = -2.6; char.headG.rotation.y = Math.sin(action.t * 5) * 0.35;
          break;
        }
        case 'trade': {
          char.armL.rotation.x = -1.2; char.armR.rotation.x = -1.2 + Math.sin(action.t * 8) * 0.4;
          break;
        }
        case 'shoot': {
          char.armR.rotation.x = -1.55; char.armL.rotation.x = -1.4;
          char.torso.rotation.x = -0.06;
          break;
        }
        case 'heal': case 'talk2': {
          char.armR.rotation.x = -1.2; char.armL.rotation.x = -1.0;
          break;
        }
        default: break;
      }
    }
    if (!action) char.headG.rotation.x = 0;
  }

  /* ── 프레임 갱신 ──────────────────────────────────────── */
  update(dt, world, { simActive = true } = {}) {
    if (!this.active || !this.scene) return;
    if (world) this.world = world;
    const w = this.world;
    /* 날씨 실시간 반영 (신의 권말 날씨 변경 즉시) */
    const wk = getCityWeatherKey(w, this.city);
    if (wk !== this.weatherKey) this.weatherKey = wk;
    this._envTimer -= dt;
    if (this._envTimer <= 0) { this._envTimer = 0.35; this._updateEnvironment(); }

    /* 입력 */
    let f = 0, r = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) f += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) f -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) r += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) r -= 1;
    f += -this.joystick.y;
    r += this.joystick.x;
    f = clamp(f, -1, 1); r = clamp(r, -1, 1);
    let mag = Math.hypot(f, r);
    if (mag > 1) { f /= mag; r /= mag; mag = 1; }

    const gravity = (w.earth && w.earth.gravity) ? w.earth.gravity : 9.81;
    const anti = !!(this.city && this.city.antiGravity);
    const speedMul = gravity > 15 ? 0.82 : gravity < 5 ? 1.15 : 1;
    const yaw = this.lookYaw;
    const fwdX = -Math.sin(yaw), fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
    const moveX = (fwdX * f + rightX * r) * PLAYER_SPEED * speedMul * dt;
    const moveZ = (fwdZ * f + rightZ * r) * PLAYER_SPEED * speedMul * dt;
    const moving = mag > 0.08;
    this._motor.speed = moving ? 1 : 0;

    if (this.state === 'outside') {
      let nx = this.playerPos.x + moveX;
      let nz = this.playerPos.z + moveZ;
      const hitAt = (x, z) => {
        for (const b of this.buildings) {
          if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) return true;
        }
        return false;
      };
      if (hitAt(nx, this.playerPos.z)) nx = this.playerPos.x;
      if (hitAt(nx, nz)) nz = this.playerPos.z;
      const rr = Math.hypot(nx, nz);
      if (rr > 58) { nx = (nx / rr) * 58; nz = (nz / rr) * 58; }
      this.playerPos.x = nx; this.playerPos.z = nz;

      if (simActive) {
        for (const npc of this.npcs) {
          const char = npc.char;
          if (npc.fleeTimer > 0) {
            npc.fleeTimer -= dt;
            /* 도망: 플레이어 반대 방향 */
            const dx = npc.pos.x - this.playerPos.x; const dz = npc.pos.z - this.playerPos.z;
            const d = Math.hypot(dx, dz) || 1;
            npc.pos.x += (dx / d) * 5.2 * dt; npc.pos.z += (dz / d) * 5.2 * dt;
            npc.phase += dt * 12;
            this._animateCharacter(char, dt, { moving: true, speed: 2 });
            char.group.position.set(npc.pos.x, char.root.position.y, npc.pos.z);
            char.group.rotation.y = Math.atan2(dx, dz);
            continue;
          }
          const dx = npc.target.x - npc.pos.x;
          const dz = npc.target.z - npc.pos.z;
          const d = Math.hypot(dx, dz);
          let npcMoving = true;
          if (d < 0.5) {
            npc.target.set((Math.random() - 0.5) * 26, 0, (Math.random() - 0.5) * 26);
          } else {
            npc.pos.x += (dx / d) * npc.speed * dt;
            npc.pos.z += (dz / d) * npc.speed * dt;
          }
          if (d < 0.06) npcMoving = false;
          this._animateCharacter(char, dt, { moving: npcMoving, speed: npc.speed });
          char.group.position.set(npc.pos.x, char.root.position.y, npc.pos.z);
          char.group.rotation.y = lerpAngle(char.group.rotation.y, Math.atan2(dx, dz), Math.min(1, dt * 8));
          /* 이름표: 가까울 때만 + 설정 */
          const distP = Math.hypot(npc.pos.x - this.playerPos.x, npc.pos.z - this.playerPos.z);
          const showTag = distP < 10 && !(w.settings && w.settings.showNametags === false) && this.viewMode === 'third';
          npc.tag.visible = showTag;
          npc.tag.material.opacity = clamp((10 - distP) / 3, 0, 0.95);
        }
      }
    } else {
      const nx = clamp(this.playerPos.x + moveX, -5.1, 5.1);
      const nz = clamp(this.playerPos.z + moveZ, INTERIOR_Z - 4.1, INTERIOR_Z + 4.15);
      this.playerPos.x = nx; this.playerPos.z = nz;
    }

    /* 점프 & 중력 (역중력 도시는 위로 떠오름) */
    if (!this.playerOnGround || this.playerVelY !== 0) {
      this.playerVelY -= (anti ? -gravity * 0.5 : gravity) * dt;
      this.playerPos.y += this.playerVelY * dt;
      if (!anti && this.playerPos.y <= 0) { this.playerPos.y = 0; this.playerVelY = 0; this.playerOnGround = true; }
      if (anti) {
        if (this.playerPos.y > 4.5) this.playerPos.y = 4.5;
        if (this.playerPos.y < 0) { this.playerPos.y = 0; this.playerVelY = 0; this.playerOnGround = true; }
      }
      if (this.playerPos.y > 8) { this.playerPos.y = 8; this.playerVelY = 0; }
    }
    if (anti && this.playerPos.y < 1.2 && this.playerOnGround) { /* 역중력: 자동 상승 */
      this.playerVelY = 1.2; this.playerOnGround = false;
    }

    /* 액션 모션 타이머 */
    if (this.actionAnim) {
      this.actionAnim.t += dt;
      if (this.actionAnim.t >= this.actionAnim.duration) this.actionAnim = null;
    }

    /* 카메라 & 플레이어 모델 */
    const pitch = this.lookPitch;
    const dir = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const target = new THREE.Vector3(this.playerPos.x, this.playerPos.y + 1.55, this.playerPos.z);
    let camShakeX = 0, camShakeY = 0;
    if (this.shake > 0.01) {
      const t = this._motor.time * 40;
      camShakeX = Math.sin(t * 1.7) * 0.06 * this.shake;
      camShakeY = Math.sin(t * 2.3 + 1) * 0.05 * this.shake;
    }
    if (this.viewMode === 'first') {
      this.camera.position.set(this.playerPos.x, this.playerPos.y + 1.68, this.playerPos.z);
      this.camera.position.x += camShakeX; this.camera.position.y += camShakeY;
      this.camera.lookAt(this.camera.position.clone().add(dir));
      if (this._playerGroup) this._playerGroup.visible = false;
      if (this._gunGroup) {
        /* 1인칭: 화면 우하단에 총기 고정 */
        this._gunGroup.visible = this.gunEquipped && this.state === 'outside';
      }
    } else {
      const radius = 4.9;
      const camPos = target.clone().addScaledVector(dir, -radius);
      const floorY = this.state === 'inside' ? 0.35 : 0.6;
      if (camPos.y < floorY) camPos.y = floorY;
      this.camera.position.copy(camPos);
      this.camera.position.x += camShakeX; this.camera.position.y += camShakeY;
      this.camera.lookAt(target.clone().addScaledVector(dir, 1.2));
      if (this._playerGroup) {
        this._playerGroup.visible = this.state === 'outside' || this.viewMode === 'third';
        this._playerGroup.position.set(this.playerPos.x, this.playerPos.y, this.playerPos.z);
        const char = this._playerChar;
        const air = !this.playerOnGround;
        this._animateCharacter(char, dt, { moving: moving && this.state === 'outside', speed: 1, air, action: this.actionAnim });
        if (moving) char.group.rotation.y = lerpAngle(char.group.rotation.y, Math.atan2(moveX, moveZ), Math.min(1, dt * 12));
        else char.group.rotation.y = lerpAngle(char.group.rotation.y, Math.atan2(-Math.sin(yaw), -Math.cos(yaw)), Math.min(1, dt * 5));
        if (this._gunGroup) {
          this._gunGroup.visible = this.gunEquipped && this.state === 'outside';
          /* 반동 */
          if (this.gunRecoil > 0) {
            this.gunRecoil = Math.max(0, this.gunRecoil - dt * 7);
            this._gunGroup.position.z = 0.22 - this.gunRecoil * 0.12;
            this._gunGroup.rotation.x = -this.gunRecoil * 0.35;
          }
        }
      }
    }

    /* 총구 섬광 / 탄도선 페이드 */
    if (this.muzzleTimer > 0) {
      this.muzzleTimer -= dt;
      if (this.muzzleTimer <= 0) {
        if (this._muzzle) this._muzzle.visible = false;
        if (this._muzzleLight) this._muzzleLight.intensity = 0;
      }
    }
    if (this._tracerTimer > 0) {
      this._tracerTimer -= dt;
      if (this._tracerLine) this._tracerLine.material.opacity = Math.max(0, this._tracerTimer / 0.14);
      if (this._tracerTimer <= 0 && this._tracerLine) this._tracerLine.visible = false;
      else if (this._tracerLine) this._tracerLine.visible = true;
    }

    /* 분수 물 애니메이션 */
    if (this._fountain) {
      const ft = this._motor.time;
      this._fountain.water.position.y = 0.78 + Math.sin(ft * 2.2) * 0.02;
      this._fountain.water2.scale.setScalar(1 + Math.sin(ft * 2.8) * 0.03);
      this._fountain.jets.scale.y = 1 + Math.sin(ft * 4.5) * 0.17;
      this._fountain.jets.rotation.y += dt * 0.35;
      this._fountain.topOrb.rotation.y += dt * 0.8;
    }
    /* 구름 이동 */
    for (const c of this._clouds) {
      c.position.x += c.userData.speed * dt * (this.weatherKey === 'typhoon' ? 6 : 1.2);
      if (c.position.x > 250) c.position.x = -250;
    }

    this._updateWeatherParticles(dt, simActive);
    this._updateDisaster(dt);
    this._updateReactions(dt);
  }

  /* ── 정보 ──────────────────────────────────────────────── */
  getInfo() {
    if (!this.active || !this.human || !this.city) return null;
    const w = this.world;
    const parts = secondsToParts(w.clock.totalSeconds);
    const weather = WEATHER_TYPES[getCityWeatherKey(w, this.city)] || WEATHER_TYPES.clear;
    const temp = cityTemperature(w, this.city, parts);
    return {
      humanId: this.human.id,
      name: this.human.name,
      age: this.human.age,
      gender: this.human.gender === 'male' ? '남' : '여',
      job: this.human.job,
      health: Math.round(this.human.health),
      mood: this.human.mood,
      status: this.human.alive ? '생존' : '사망',
      cityName: this.city.name,
      countryName: this.country ? this.country.name : '무국적',
      biome: this.biome,
      weatherKey: weather.key,
      weatherLabel: weather.label,
      weatherIcon: weather.icon,
      temperature: temp,
      viewMode: this.viewMode === 'first' ? '1인칭' : '3인칭',
      state: this.state === 'inside' ? '건물 내부' : '거리',
      prompt: this.getPrompt(),
      hour: parts.hour,
      gravity: w.earth.gravity,
      gunEquipped: this.gunEquipped,
      crime: this.city.crime || 0,
      position: { x: Number(this.playerPos.x.toFixed(1)), z: Number((this.playerPos.z % 1000).toFixed(1)) }
    };
  }

  getNearestNpcName() {
    const npc = this._nearestNpc();
    return npc ? npc.name : null;
  }

  setSize(width, height) {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  render(renderer) {
    if (!this.active || !this.scene) return;
    renderer.setRenderTarget(null);
    renderer.render(this.scene, this.camera);
  }

  dispose() {
    this._clearScene();
    this.active = false;
  }
}

function shade(hex, delta) {
  const c = new THREE.Color(hex);
  c.r = clamp(c.r + delta / 255, 0, 1);
  c.g = clamp(c.g + delta / 255, 0, 1);
  c.b = clamp(c.b + delta / 255, 0, 1);
  return '#' + c.getHexString();
}
function roundRectCanvas(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
