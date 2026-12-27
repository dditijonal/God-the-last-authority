/*
 * PHASE 5 — 인간 시점 3D 환경 (1인칭 / 3인칭)
 * 선택한 인간의 도시·기후·지형·건물·주변 NPC를 실제 3D 지표면 씬으로 전환합니다.
 *  - WASD/방향키 + 터치 가상 조이스틱 이동, 드래그 시점 회전, 점프(중력은 world.earth.gravity 적용)
 *  - 건물 문 앞에서 상호작용 → 간이 실내 공간 탐색 → 문 앞 상호작용으로 나가기
 *  - 가까이 간 NPC와 대화(관계/기억에 반영), 현재 인간 정보 확인, 신의 시점 복귀
 *  - 낮/밤(게임 시간)과 도시 날씨(비·눈·폭풍·태풍)가 하늘색·조명·파티클에 반영
 */
import * as THREE from '../vendor/three.js';
import {
  WEATHER_TYPES, JOBS
} from '../config/constants.js';
import { getCityWeatherKey, cityTemperature } from '../sim/climate.js';
import { findCity, findCountry, findHuman, addMemory, linkRelationship } from '../sim/humans.js';
import { secondsToParts } from '../sim/time.js';
import { clearGroup } from './disposal.js';

const INTERIOR_Z = 1000;
const PLAYER_SPEED = 4.6;
const JUMP_IMPULSE = 5.2;
const INTERACT_RANGE = 2.7;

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

const GROUND_COLORS = {
  temperate: '#6f8f52', desert: '#c9ab72', savanna: '#9a9556', tropical: '#4d8a4b',
  boreal: '#7b8d73', mediterranean: '#8f9652', ice: '#e8eef4'
};

export class HumanView {
  constructor({ renderer, preset, onDialog } = {}) {
    this.renderer = renderer;
    this.preset = preset;
    this.onDialog = onDialog || null;
    this.active = false;
    this.scene = null;
    this.camera = new THREE.PerspectiveCamera(64, 1, 0.05, 500);
    this.human = null;
    this.world = null;
    this.city = null;
    this.keys = new Set();
    this.joystick = { x: 0, y: 0 };
    this.lookYaw = 0;
    this.lookPitch = 0;
    this.playerPos = new THREE.Vector3(0, 0, 1.5);
    this.playerVelY = 0;
    this.playerOnGround = true;
    this.state = 'outside'; // outside | inside
    this.viewMode = 'third'; // third | first
    this.buildings = [];
    this.npcs = [];
    this.interactables = [];
    this.interiorGroup = null;
    this.interiorExitLocal = new THREE.Vector3(0, 0, INTERIOR_Z + 4.1);
    this.savedOutsidePos = new THREE.Vector3(0, 0, 1.5);
    this.particles = null;
    this.particlePositions = null;
    this.particleState = [];
    this._envTimer = 0;
    this._playerGroup = null;
    this._ground = null;
    this._skyTarget = new THREE.Color('#7fb7e8');
    this._dom = null;
    this._handlePointerDown = null;
    this._handlePointerMove = null;
    this._handlePointerUp = null;
    this.lookPointer = null;
  }

  /* ── 입력 연결 (캔버스 드래그 시점 회전 + 키보드) ─────────── */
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

  setKey(code, down) {
    if (down) this.keys.add(code); else this.keys.delete(code);
  }

  setJoystick(x, y) {
    this.joystick.x = clamp(x, -1, 1);
    this.joystick.y = clamp(y, -1, 1);
  }

  lookBy(dx, dy) {
    this.lookYaw -= dx * 0.0042;
    this.lookPitch = clamp(this.lookPitch - dy * 0.0032, -0.85, 0.7);
  }

  toggleView() {
    this.viewMode = this.viewMode === 'third' ? 'first' : 'third';
    if (this._playerGroup) this._playerGroup.visible = this.viewMode === 'third' && this.state === 'outside';
    return this.viewMode;
  }

  jump() {
    if (!this.active || !this.playerOnGround) return false;
    this.playerVelY = JUMP_IMPULSE;
    this.playerOnGround = false;
    return true;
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
    this.playerPos.set(0, 0, 2.2);
    this.playerVelY = 0;
    this.playerOnGround = true;
    this.lookYaw = 0;
    this.lookPitch = 0.05;
    this.keys.clear();
    this.joystick.x = 0; this.joystick.y = 0;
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
    this._lantern = null;
    if (!this.scene) return;
    this.scene.traverse((obj) => {
      if (obj.geometry) { try { obj.geometry.dispose(); } catch (e) { /* ignore */ } }
      if (obj.material) {
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) { if (m && m.dispose) { try { m.dispose(); } catch (e) { /* ignore */ } } }
      }
    });
    this.scene = null;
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
    const rng = makeRng(hashStr(city.id + '|' + world.meta.seed));

    /* 하늘/안개 */
    scene.background = new THREE.Color('#7fb7e8');
    scene.fog = new THREE.Fog('#7fb7e8', 50, 150);

    /* 조명 */
    this.hemi = new THREE.HemisphereLight(0xbfd8ff, 0x4a5a3a, 0.8);
    scene.add(this.hemi);
    this.sunLight = new THREE.DirectionalLight(0xfff1d5, 1.3);
    this.sunLight.position.set(30, 50, 20);
    if (this.shadowsEnabled) {
      this.sunLight.castShadow = true;
      const size = this.preset && this.preset.shadowMapSize ? this.preset.shadowMapSize : 1024;
      this.sunLight.shadow.mapSize.set(size, size);
      const cam = this.sunLight.shadow.camera;
      cam.left = -55; cam.right = 55; cam.top = 55; cam.bottom = -55; cam.near = 1; cam.far = 160;
      this.sunLight.shadow.bias = -0.0012;
    }
    scene.add(this.sunLight);
    this._sunLight = this.sunLight;

    /* 지면 */
    const groundColor = new THREE.Color(GROUND_COLORS[this.biome] || GROUND_COLORS.temperate);
    if (this.weatherKey === 'snow') groundColor.set('#eef3f8');
    else if (this.weatherKey === 'rain') groundColor.multiplyScalar(0.72);
    else if (this.weatherKey === 'storm' || this.weatherKey === 'typhoon') groundColor.multiplyScalar(0.58);
    else if (this.weatherKey === 'drought') groundColor.lerp(new THREE.Color('#c6a45e'), 0.5);
    const groundGeo = new THREE.CircleGeometry(85, 64);
    const groundMat = new THREE.MeshStandardMaterial({ color: groundColor, roughness: 1.0, metalness: 0.0 });
    const ground = new THREE.Mesh(groundGeo, groundMat);
    ground.rotation.x = -Math.PI / 2;
    ground.receiveShadow = true;
    scene.add(ground);
    this._ground = ground;

    /* 광장과 도로 */
    const plaza = new THREE.Mesh(
      new THREE.CircleGeometry(9, 40),
      new THREE.MeshStandardMaterial({ color: '#6b7079', roughness: 0.95 })
    );
    plaza.rotation.x = -Math.PI / 2;
    plaza.position.y = 0.02;
    plaza.receiveShadow = true;
    scene.add(plaza);
    const roadMat = new THREE.MeshStandardMaterial({ color: '#555a62', roughness: 1 });
    const roadA = new THREE.Mesh(new THREE.PlaneGeometry(5, 120), roadMat);
    roadA.rotation.x = -Math.PI / 2; roadA.position.y = 0.015; roadA.receiveShadow = true;
    scene.add(roadA);
    const roadB = new THREE.Mesh(new THREE.PlaneGeometry(120, 5), roadMat);
    roadB.rotation.x = -Math.PI / 2; roadB.position.y = 0.016; roadB.receiveShadow = true;
    scene.add(roadB);
    /* 중앙 분수/기념비 */
    const fountain = new THREE.Mesh(
      new THREE.CylinderGeometry(1.6, 1.9, 0.9, 20),
      new THREE.MeshStandardMaterial({ color: '#9aa3b0', roughness: 0.7 })
    );
    fountain.position.y = 0.45;
    if (this.shadowsEnabled) fountain.castShadow = true;
    scene.add(fountain);
    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(1.3, 1.3, 0.1, 20),
      new THREE.MeshStandardMaterial({ color: '#4fa8e0', roughness: 0.2, metalness: 0.1 })
    );
    water.position.y = 0.9;
    scene.add(water);

    /* 건물들 (도시 buildingCount 기반) */
    this.buildings = [];
    this.interactables = [];
    const totalBuildings = clamp(city.buildingCount || 8, 5, 18);
    const countryColor = new THREE.Color((country && country.color) || '#b8bcc8');
    const palette = ['#a7adb8', '#8d949f', '#b9b1a2', '#9b8f7f', '#c2b6a6', '#7f8894'];
    for (let i = 0; i < totalBuildings; i++) {
      const isHall = i === 0;
      const angle = (i / totalBuildings) * Math.PI * 2 + (rng() - 0.5) * 0.28;
      const ring = isHall ? 14 : 17 + (i % 3) * 9.5 + rng() * 2.5;
      const bx = Math.cos(angle) * ring;
      const bz = Math.sin(angle) * ring;
      const w = isHall ? 11 : 5.2 + rng() * 3.2;
      const d = isHall ? 8.5 : 5.2 + rng() * 3.2;
      const h = isHall ? 11 : 4.2 + rng() * 8.5;
      const colorHex = isHall ? '#d8d2c4' : palette[i % palette.length];
      const mat = new THREE.MeshStandardMaterial({ color: colorHex, roughness: 0.86, metalness: 0.05 });
      const box = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
      box.position.set(bx, h / 2, bz);
      if (this.shadowsEnabled) { box.castShadow = true; box.receiveShadow = true; }
      scene.add(box);
      /* 지붕 */
      const roof = new THREE.Mesh(
        new THREE.ConeGeometry(Math.max(w, d) * 0.72, isHall ? 3.4 : 2.2, 4),
        new THREE.MeshStandardMaterial({ color: isHall ? countryColor : new THREE.Color(palette[(i + 2) % palette.length]).multiplyScalar(0.7), roughness: 0.8 })
      );
      roof.position.set(bx, h + (isHall ? 1.7 : 1.1), bz);
      roof.rotation.y = Math.PI / 4;
      if (this.shadowsEnabled) roof.castShadow = true;
      scene.add(roof);
      /* 문 (중앙 광장을 향하는 면) */
      const toCenter = new THREE.Vector2(-bx, -bz).normalize();
      const doorX = bx + toCenter.x * (Math.min(w, d) / 2 + 0.35);
      const doorZ = bz + toCenter.y * (Math.min(w, d) / 2 + 0.35);
      const doorMat = new THREE.MeshStandardMaterial({ color: '#5a3f2a', roughness: 0.7 });
      const door = new THREE.Mesh(new THREE.BoxGeometry(1.5, 2.3, 0.25), doorMat);
      door.position.set(doorX, 1.15, doorZ);
      door.lookAt(bx, 1.15, bz);
      if (this.shadowsEnabled) door.castShadow = true;
      scene.add(door);
      const name = isHall ? `${city.name} 도시 청사` : `${city.name} ${i}번 건물`;
      const building = {
        id: 'b' + i, name, x: bx, z: bz, w, d, h,
        door: new THREE.Vector3(doorX, 0, doorZ),
        minX: bx - w / 2 - 0.45, maxX: bx + w / 2 + 0.45,
        minZ: bz - d / 2 - 0.45, maxZ: bz + d / 2 + 0.45
      };
      this.buildings.push(building);
      this.interactables.push({ type: 'building', name, pos: building.door, building });
      /* 간판 불빛 */
      const bulb = new THREE.Mesh(
        new THREE.SphereGeometry(0.16, 8, 6),
        new THREE.MeshBasicMaterial({ color: 0xffd88a })
      );
      bulb.position.set(doorX, 2.55, doorZ);
      scene.add(bulb);
    }

    /* NPC들 (같은 도시의 주요 인물 + 주민) */
    this.npcs = [];
    const npcGroup = new THREE.Group();
    scene.add(npcGroup);
    const sameCity = (world.humans || []).filter((h) => h.alive && h.cityId === city.id && h.id !== this.human.id);
    sameCity.sort((a, b) => (b.isLeader ? 50 : 0) + b.fame - ((a.isLeader ? 50 : 0) + a.fame));
    const npcSpecs = [];
    for (const h of sameCity.slice(0, 5)) {
      npcSpecs.push({ name: h.name, job: h.job, humanId: h.id, belief: h.belief, goal: h.lifeGoal });
    }
    const fillerNames = ['주민 민수', '주민 지아', '주민 하람', '주민 소연', '주민 도현', '주민 유라'];
    for (let i = 0; npcSpecs.length < 9 && i < fillerNames.length; i++) {
      npcSpecs.push({ name: fillerNames[i], job: JOBS[(i * 3 + city.name.length) % JOBS.length], humanId: null, belief: '평화를 믿는다', goal: '평범한 하루를 보내기' });
    }
    const npcColors = [0x7f9bd1, 0xd18f7f, 0x8fcf9a, 0xcfc37f, 0xb38fd1, 0x7fcbd1, 0xd1a57f, 0x9f9f9f, 0xc9879f];
    npcSpecs.forEach((spec, i) => {
      const g = new THREE.Group();
      const body = new THREE.Mesh(
        new THREE.CylinderGeometry(0.28, 0.36, 1.15, 10),
        new THREE.MeshStandardMaterial({ color: npcColors[i % npcColors.length], roughness: 0.8 })
      );
      body.position.y = 0.85;
      if (this.shadowsEnabled) body.castShadow = true;
      const head = new THREE.Mesh(
        new THREE.SphereGeometry(0.24, 12, 10),
        new THREE.MeshStandardMaterial({ color: 0xe8c39e, roughness: 0.75 })
      );
      head.position.y = 1.62;
      if (this.shadowsEnabled) head.castShadow = true;
      g.add(body, head);
      const ang = rng() * Math.PI * 2;
      const rr = 4.5 + rng() * 12;
      g.position.set(Math.cos(ang) * rr, 0, Math.sin(ang) * rr);
      npcGroup.add(g);
      const npc = {
        ...spec, group: g, body,
        pos: g.position.clone(),
        target: new THREE.Vector3((rng() - 0.5) * 24, 0, (rng() - 0.5) * 24),
        speed: 1.0 + rng() * 0.8,
        talkCount: 0,
        phase: rng() * Math.PI * 2
      };
      this.npcs.push(npc);
    });

    /* 플레이어 캐릭터 */
    const pg = new THREE.Group();
    const pBody = new THREE.Mesh(
      new THREE.CylinderGeometry(0.3, 0.38, 1.2, 12),
      new THREE.MeshStandardMaterial({ color: '#e9edf5', roughness: 0.75 })
    );
    pBody.position.y = 0.9;
    if (this.shadowsEnabled) pBody.castShadow = true;
    const pHead = new THREE.Mesh(
      new THREE.SphereGeometry(0.26, 12, 10),
      new THREE.MeshStandardMaterial({ color: 0xe8c39e, roughness: 0.7 })
    );
    pHead.position.y = 1.72;
    if (this.shadowsEnabled) pHead.castShadow = true;
    const pCape = new THREE.Mesh(
      new THREE.BoxGeometry(0.56, 0.78, 0.08),
      new THREE.MeshStandardMaterial({ color: (country && country.color) || '#ffd76a', roughness: 0.8 })
    );
    pCape.position.set(0, 1.0, 0.32);
    pg.add(pBody, pHead, pCape);
    /* 야간에도 길을 볼 수 있게 플레이어 주변 작은 등불 */
    const lantern = new THREE.PointLight(0xffe1b0, 0.8, 22, 1.5);
    lantern.position.set(0, 2.2, 0);
    pg.add(lantern);
    this._lantern = lantern;
    scene.add(pg);
    this._playerGroup = pg;
    this._playerGroup.visible = true;

    /* 간이 실내 공간 (z = 1000) */
    this._buildInterior();

    /* 날씨 파티클 */
    const pCount = 420;
    const pGeo = new THREE.BufferGeometry();
    const pPos = new Float32Array(pCount * 3);
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    const pMat = new THREE.PointsMaterial({ color: 0xaad0ff, size: 0.09, transparent: true, opacity: 0.75, depthWrite: false });
    const pts = new THREE.Points(pGeo, pMat);
    pts.frustumCulled = false;
    scene.add(pts);
    this.particles = pts;
    this.particlePositions = pPos;
    this.particleState = [];
    for (let i = 0; i < pCount; i++) {
      this.particleState.push({ x: (Math.random() - 0.5) * 34, y: Math.random() * 16, z: (Math.random() - 0.5) * 34, s: 0.7 + Math.random() * 0.6 });
    }
    this._updateWeatherParticles(0, false);
  }

  _buildInterior() {
    const g = new THREE.Group();
    g.position.set(0, 0, INTERIOR_Z);
    const roomW = 11, roomD = 9, wallH = 3.1;
    const wallMat = new THREE.MeshStandardMaterial({ color: '#d9d2c4', roughness: 0.9 });
    const floorMat = new THREE.MeshStandardMaterial({ color: '#7a5c3e', roughness: 0.85 });
    const floor = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.2, roomD), floorMat);
    floor.position.y = -0.1;
    floor.receiveShadow = true;
    g.add(floor);
    const ceiling = new THREE.Mesh(new THREE.BoxGeometry(roomW, 0.2, roomD), wallMat);
    ceiling.position.y = wallH + 0.1;
    g.add(ceiling);
    const wallSpecs = [];
    const back = new THREE.Mesh(new THREE.BoxGeometry(roomW, wallH, 0.2), wallMat);
    back.position.set(0, wallH / 2, -roomD / 2); g.add(back);
    const left = new THREE.Mesh(new THREE.BoxGeometry(0.2, wallH, roomD), wallMat);
    left.position.set(-roomW / 2, wallH / 2, 0); g.add(left);
    const right = new THREE.Mesh(new THREE.BoxGeometry(0.2, wallH, roomD), wallMat);
    right.position.set(roomW / 2, wallH / 2, 0); g.add(right);
    /* 앞벽: 출입문 구멍을 상인방과 좌우 벽으로 표현 */
    const frontL = new THREE.Mesh(new THREE.BoxGeometry(roomW / 2 - 0.9, wallH, 0.2), wallMat);
    frontL.position.set(-(roomW / 4 + 0.45), wallH / 2, roomD / 2); g.add(frontL);
    const frontR = new THREE.Mesh(new THREE.BoxGeometry(roomW / 2 - 0.9, wallH, 0.2), wallMat);
    frontR.position.set(roomW / 4 + 0.45, wallH / 2, roomD / 2); g.add(frontR);
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(1.8, wallH - 2.4, 0.2), wallMat);
    lintel.position.set(0, 2.4 + (wallH - 2.4) / 2, roomD / 2); g.add(lintel);
    /* 문틀 표시 */
    const exitGlow = new THREE.Mesh(
      new THREE.BoxGeometry(1.8, 0.12, 0.28),
      new THREE.MeshBasicMaterial({ color: 0x7fd1ff })
    );
    exitGlow.position.set(0, 0.06, roomD / 2);
    g.add(exitGlow);
    /* 가구 */
    const wood = new THREE.MeshStandardMaterial({ color: '#8a6844', roughness: 0.8 });
    const table = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.12, 1.2), wood);
    table.position.set(-1.8, 0.85, -1.5); g.add(table);
    const leg1 = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.85, 0.14), wood); leg1.position.set(-2.7, 0.42, -2.0); g.add(leg1);
    const leg2 = leg1.clone(); leg2.position.set(-0.9, 0.42, -2.0); g.add(leg2);
    const leg3 = leg1.clone(); leg3.position.set(-2.7, 0.42, -1.0); g.add(leg3);
    const leg4 = leg1.clone(); leg4.position.set(-0.9, 0.42, -1.0); g.add(leg4);
    const bed = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.55, 3.2), new THREE.MeshStandardMaterial({ color: '#a64f4f', roughness: 0.9 }));
    bed.position.set(3.2, 0.3, -2.2); g.add(bed);
    const shelf = new THREE.Mesh(new THREE.BoxGeometry(2.8, 2.2, 0.5), new THREE.MeshStandardMaterial({ color: '#6b4f35', roughness: 0.85 }));
    shelf.position.set(0.5, 1.1, -4.2); g.add(shelf);
    const lamp = new THREE.PointLight(0xffd9a0, 1.4, 16, 1.6);
    lamp.position.set(0, 2.8, 0);
    g.add(lamp);
    const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.15, 8, 6), new THREE.MeshBasicMaterial({ color: 0xffe6b0 }));
    bulb.position.copy(lamp.position);
    g.add(bulb);
    g.visible = false;
    this.scene.add(g);
    this.interiorGroup = g;
  }

  /* ── 환경(하늘·조명) 갱신 ───────────────────────────────── */
  _updateEnvironment(force = false) {
    if (!this.scene || !this.world) return;
    const w = this.world;
    const parts = secondsToParts(w.clock.totalSeconds);
    const hour = parts.hour + parts.minute / 60;
    let dayFactor = 0;
    if (hour >= 5.5 && hour < 19.5) {
      dayFactor = Math.max(0, Math.sin(((hour - 5.5) / 14) * Math.PI));
    }
    const weather = WEATHER_TYPES[this.weatherKey] || WEATHER_TYPES.clear;
    const skyDay = new THREE.Color('#7fb7e8');
    const skyDusk = new THREE.Color('#e69363');
    const skyNight = new THREE.Color('#16243f');
    const weatherSky = {
      clear: null, rain: new THREE.Color('#6d7c8b'), snow: new THREE.Color('#c9d4de'),
      storm: new THREE.Color('#3f4854'), typhoon: new THREE.Color('#353e4a'), drought: new THREE.Color('#d9b47a')
    }[this.weatherKey] || null;

    let sky;
    if (dayFactor > 0.35) {
      sky = skyDay.clone();
    } else if (dayFactor > 0.05) {
      sky = skyDusk.clone().lerp(skyDay, dayFactor * 2);
    } else {
      sky = skyNight.clone();
    }
    if (weatherSky) {
      const target = weatherSky.clone();
      if (dayFactor < 0.2) target.multiplyScalar(0.3);
      sky.lerp(target, 0.78);
    }
    this.scene.background.copy(sky);
    if (this.scene.fog) this.scene.fog.color.copy(sky);

    const sunEl = Math.max(0.08, dayFactor);
    this.sunLight.position.set(Math.cos(hour * 0.5) * 45, 12 + sunEl * 55, 18);
    this.sunLight.intensity = (0.28 + dayFactor * 1.15) * (['storm', 'typhoon'].includes(this.weatherKey) ? 0.5 : this.weatherKey === 'rain' ? 0.7 : 1);
    this.hemi.intensity = 0.5 + dayFactor * 0.42;
    this.hemi.color.set(dayFactor > 0.3 ? 0xbfd8ff : 0x6b83c4);
    this.hemi.groundColor.set(this.weatherKey === 'snow' ? 0x9aa7b8 : 0x4a5a3a);
    if (this._lantern) this._lantern.intensity = 0.18 + (1 - dayFactor) * 1.15;
  }

  _updateWeatherParticles(dt, simActive) {
    if (!this.particles) return;
    const key = this.weatherKey;
    const w = WEATHER_TYPES[key] || WEATHER_TYPES.clear;
    const show = this.state === 'outside' && ['rain', 'snow', 'storm', 'typhoon'].includes(key);
    this.particles.visible = show;
    if (!show) return;
    const isSnow = key === 'snow';
    this.particles.material.color.set(isSnow ? 0xffffff : 0xaad0ff);
    this.particles.material.size = isSnow ? 0.14 : key === 'storm' ? 0.11 : 0.085;
    const arr = this.particlePositions;
    const px = this.playerPos.x, pz = this.playerPos.z;
    const fall = isSnow ? 1.3 : 13;
    for (let i = 0; i < this.particleState.length; i++) {
      const p = this.particleState[i];
      if (simActive) {
        p.y -= fall * dt * p.s;
        if (key === 'typhoon' || key === 'storm') p.x += dt * 5 * p.s;
        if (p.y < 0) { p.y = 15 + Math.random() * 2; p.x = (Math.random() - 0.5) * 34; p.z = (Math.random() - 0.5) * 34; }
        if (p.x > 17) p.x = -17;
      }
      arr[i * 3] = px + p.x;
      arr[i * 3 + 1] = p.y;
      arr[i * 3 + 2] = pz + p.z;
    }
    this.particles.geometry.attributes.position.needsUpdate = true;
  }

  /* ── 상호작용 ──────────────────────────────────────────── */
  _nearest(list, pos, range) {
    let best = null, bestD = range;
    for (const it of list) {
      const d = Math.hypot(it.pos.x - pos.x, it.pos.z - pos.z);
      if (d < bestD) { bestD = d; best = it; }
    }
    return best ? { item: best, distance: bestD } : null;
  }

  _nearestNpc() {
    let best = null, bestD = INTERACT_RANGE;
    for (const npc of this.npcs) {
      const d = Math.hypot(npc.pos.x - this.playerPos.x, npc.pos.z - this.playerPos.z);
      if (d < bestD) { bestD = d; best = npc; }
    }
    return best;
  }

  _nearestDoor() {
    const list = this.interactables.map((it) => ({ pos: it.pos, item: it }));
    const near = this._nearest(list, this.playerPos, INTERACT_RANGE + 0.3);
    return near ? near.item : null;
  }

  getPrompt() {
    if (!this.active) return '';
    if (this.state === 'inside') {
      const d = Math.hypot(this.playerPos.x - 0, this.playerPos.z - (INTERIOR_Z + 4.1));
      return d < 2.3 ? '문 앞 — 상호작용 버튼으로 밖으로 나가기' : '건물 내부 — 문(앞쪽 파란 표시)으로 돌아가세요';
    }
    const npc = this._nearestNpc();
    if (npc) return `${npc.name} (${npc.job}) — 대화하기`;
    const door = this._nearestDoor();
    if (door) return `${door.name} — 문 앞 (들어가기)`;
    return '조이스틱/드래그로 이동 · 건물 문이나 NPC에게 다가가 상호작용';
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
      return { type: 'info', text: '간이 실내 공간입니다. 가구를 둘러보거나 앞쪽 문으로 나가세요.' };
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
      const text = lines[npc.talkCount % lines.length];
      this._applyTalkEffect(npc);
      return { type: 'dialog', name: npc.name, text };
    }
    const door = this._nearestDoor();
    if (door) {
      this.savedOutsidePos.copy(this.playerPos);
      this.state = 'inside';
      this.playerPos.set(0, 0, INTERIOR_Z + 2.2);
      this.playerVelY = 0;
      this.playerOnGround = true;
      this.lookYaw = 0;
      this.lookPitch = 0;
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
        if (!player.relationships[other.id]) {
          linkRelationship(w, player, other, 'friend', 25);
        } else {
          player.relationships[other.id].opinion = clamp(player.relationships[other.id].opinion + 3, -100, 100);
          if (other.relationships[player.id]) other.relationships[player.id].opinion = clamp(other.relationships[player.id].opinion + 3, -100, 100);
        }
        npc.talkCount === 1 && addMemory(player, secondsToParts(w.clock.totalSeconds).year, `${other.name}과(와) ${this.city.name}에서 대화를 나눴다`);
      }
    }
  }

  /* ── 프레임 갱신 ──────────────────────────────────────── */
  update(dt, world, { simActive = true } = {}) {
    if (!this.active || !this.scene) return;
    if (world) this.world = world;
    const w = this.world;
    this._envTimer -= dt;
    if (this._envTimer <= 0) { this._envTimer = 0.4; this._updateEnvironment(); }

    /* 입력 */
    let f = 0, r = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) f += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) f -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) r += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) r -= 1;
    f += -this.joystick.y;
    r += this.joystick.x;
    f = clamp(f, -1, 1); r = clamp(r, -1, 1);
    const mag = Math.hypot(f, r);
    if (mag > 1) { f /= mag; r /= mag; }

    const gravity = (w.earth && w.earth.gravity) ? w.earth.gravity : 9.81;
    const speedMul = gravity > 15 ? 0.82 : gravity < 5 ? 1.15 : 1;
    const yaw = this.lookYaw;
    const fwdX = -Math.sin(yaw), fwdZ = -Math.cos(yaw);
    const rightX = Math.cos(yaw), rightZ = -Math.sin(yaw);
    const moveX = (fwdX * f + rightX * r) * PLAYER_SPEED * speedMul * dt;
    const moveZ = (fwdZ * f + rightZ * r) * PLAYER_SPEED * speedMul * dt;

    if (this.state === 'outside') {
      let nx = this.playerPos.x + moveX;
      let nz = this.playerPos.z + moveZ;
      /* 건물 충돌: X/Z 축 분리 판정 */
      const hitAt = (x, z) => {
        for (const b of this.buildings) {
          if (x > b.minX && x < b.maxX && z > b.minZ && z < b.maxZ) return true;
        }
        return false;
      };
      if (hitAt(nx, this.playerPos.z)) nx = this.playerPos.x;
      if (hitAt(nx, nz)) nz = this.playerPos.z;
      /* 도시 반경 제한 */
      const rr = Math.hypot(nx, nz);
      if (rr > 58) { nx = (nx / rr) * 58; nz = (nz / rr) * 58; }
      this.playerPos.x = nx; this.playerPos.z = nz;

      /* NPC 배회 (시뮬레이션 진행 중에만) */
      if (simActive) {
        for (const npc of this.npcs) {
          const dx = npc.target.x - npc.pos.x;
          const dz = npc.target.z - npc.pos.z;
          const d = Math.hypot(dx, dz);
          if (d < 0.5) {
            npc.target.set((Math.random() - 0.5) * 26, 0, (Math.random() - 0.5) * 26);
          } else {
            npc.pos.x += (dx / d) * npc.speed * dt;
            npc.pos.z += (dz / d) * npc.speed * dt;
          }
          npc.phase += dt * (3 + npc.speed);
          npc.group.position.set(npc.pos.x, Math.abs(Math.sin(npc.phase)) * 0.06, npc.pos.z);
          npc.group.rotation.y = Math.atan2(dx, dz);
        }
      }
    } else {
      /* 실내 이동 제한 */
      const nx = clamp(this.playerPos.x + moveX, -5.1, 5.1);
      const nz = clamp(this.playerPos.z + moveZ, INTERIOR_Z - 4.1, INTERIOR_Z + 4.15);
      this.playerPos.x = nx; this.playerPos.z = nz;
    }

    /* 점프 & 중력 */
    if (!this.playerOnGround || this.playerVelY !== 0) {
      this.playerVelY -= gravity * dt;
      this.playerPos.y += this.playerVelY * dt;
      if (this.playerPos.y <= 0) { this.playerPos.y = 0; this.playerVelY = 0; this.playerOnGround = true; }
      else this.playerOnGround = false;
    }

    /* 카메라 & 플레이어 모델 */
    const pitch = this.lookPitch;
    const dir = new THREE.Vector3(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    const target = new THREE.Vector3(this.playerPos.x, this.playerPos.y + 1.55, this.playerPos.z);
    if (this.viewMode === 'first') {
      this.camera.position.set(this.playerPos.x, this.playerPos.y + 1.68, this.playerPos.z);
      this.camera.lookAt(this.camera.position.clone().add(dir));
      if (this._playerGroup) this._playerGroup.visible = false;
    } else {
      const radius = 4.7;
      const camPos = target.clone().addScaledVector(dir, -radius);
      /* 지면 밑으로 들어가지 않게 */
      const floorY = this.state === 'inside' ? 0.35 : 0.45;
      if (camPos.y < floorY) camPos.y = floorY;
      this.camera.position.copy(camPos);
      this.camera.lookAt(target.clone().addScaledVector(dir, 1.2));
      if (this._playerGroup) {
        this._playerGroup.visible = true;
        this._playerGroup.position.set(this.playerPos.x, this.playerPos.y, this.playerPos.z);
        if (mag > 0.05) this._playerGroup.rotation.y = Math.atan2(moveX, moveZ);
        else this._playerGroup.rotation.y = Math.atan2(-Math.sin(yaw), -Math.cos(yaw));
      }
    }

    this._updateWeatherParticles(dt, simActive);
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
