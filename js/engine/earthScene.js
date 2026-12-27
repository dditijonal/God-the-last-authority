/*
 * PHASE 1 — 3D 실시간 지구 씬 (Three.js r169 WebGL2) · v2.0.0 대업그레이드
 *  - 절차적 지구 텍스처(대륙 윤곽·생물군계·산맥 hillshade·고도 범프·바다 깊이·야간 황금빛 도시)
 *  - 대기 Fresnel 림 / 볼륨감 있는 구름 셰이더 / 별밤 / 태양·달
 *  - 표면 확대 LOD (2.6 → 1.9 → 1.45): 산맥·숲 → 도시 스카이라인+창문 불빛 → 움직이는 사람들·항로 불빛
 *  - 대재난 VFX: 운석 낙하·충격파·화구 / 지진 파동 링 / 화산 용암 기둥 / 번개 / 홍수 / 역병 / 핵폭발
 *  - 실시간 전쟁 시각화: 전쟁 국가 간 붉은 포격 아크 + 발사체 + 착탄 섬광 + 피해 수치 라벨
 *  - 《신의 권능 100가지》 3D 효과: 오로라·달 색·신의 눈·하늘 문구·새 행성·별자리·차원 포털·정원 틴트
 */
import * as THREE from '../vendor/three.js';
import {
  WEATHER_TYPES, LOD, VFX_LIMITS
} from '../config/constants.js';
import { latLonToXYZ, xyzToLatLon, formatLatLon } from '../sim/geo.js';
import { getCityWeatherKey, weatherTypeOf, cityTemperature } from '../sim/climate.js';
import { findCity, findHuman, findCountry } from '../sim/humans.js';
import { capitalOf } from '../sim/civilization.js';
import { activeWars } from '../sim/diplomacy.js';
import {
  computeGlobeLOD, markerVisibility, cloudDetailForLOD, surfaceDetailForDistance
} from './lod.js';
import { buildEarthTextures, makeEarthTexture } from './earthTexture.js';
import { clearGroup, disposeObject } from './disposal.js';
import {
  createEffect, advanceEffects, effectProgress, warArcPoint, warArcPoints, projectileT,
  warCasualtyNumber, shakeOffset, VFX_COLORS
} from './vfx.js';

const DEG = Math.PI / 180;

const EARTH_VERT = /* glsl */`
varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const EARTH_FRAG = /* glsl */`
uniform sampler2D dayMap;
uniform sampler2D nightMap;
uniform sampler2D bumpMap;
uniform vec2 texel;
uniform float bumpScale;
uniform float garden;
uniform vec3 sunDir;
varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
void main() {
  vec3 n = normalize(vWorldNormal);
  vec3 s = normalize(sunDir);
  /* 고도(범프) 기울기로 산맥 음영 계산 */
  float hC = texture2D(bumpMap, vUv).r;
  float hR = texture2D(bumpMap, vUv + vec2(texel.x * 1.6, 0.0)).r;
  float hD = texture2D(bumpMap, vUv + vec2(0.0, texel.y * 1.6)).r;
  float relief = clamp(1.0 + ((hR - hC) + (hD - hC)) * bumpScale * 6.0, 0.62, 1.45);
  float ndl = dot(n, s);
  float dayMix = smoothstep(-0.16, 0.22, ndl);
  float diffuse = clamp(ndl * 1.15 + 0.07, 0.0, 1.0);
  vec3 dayCol = texture2D(dayMap, vUv).rgb * relief;
  dayCol = mix(dayCol, dayCol * vec3(0.80, 1.14, 0.82), garden * 0.65);
  vec3 nightCol = texture2D(nightMap, vUv).rgb;
  vec3 col = dayCol * (0.06 + 1.08 * diffuse * dayMix);
  col += nightCol * (1.0 - dayMix) * 1.75;
  /* 바다 태양 반사 스페큘러 (바다는 푸른 기가 강함) */
  float water = clamp((dayCol.b - dayCol.r) * 3.2, 0.0, 1.0);
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  vec3 hvec = normalize(viewDir + s);
  float spec = pow(max(dot(n, hvec), 0.0), 42.0) * water * dayMix;
  col += vec3(1.0, 0.94, 0.80) * spec * 0.85;
  /* 종단선(일출·일몰) 따뜻한 산란 */
  float term = smoothstep(-0.14, 0.04, ndl) * (1.0 - smoothstep(0.04, 0.32, ndl));
  col += vec3(0.60, 0.26, 0.09) * term * 0.5 * (0.3 + length(dayCol));
  /* 대기 림 */
  float fres = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);
  col += vec3(0.14, 0.32, 0.72) * fres * (0.3 + dayMix * 0.85);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const CLOUD_VERT = /* glsl */`
varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
void main() {
  vUv = uv;
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const CLOUD_FRAG = /* glsl */`
uniform sampler2D cloudMap;
uniform vec3 sunDir;
uniform float opacity;
uniform vec3 tint;
uniform float flash;
varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
void main() {
  float a0 = texture2D(cloudMap, vUv).a;
  float aR = texture2D(cloudMap, vUv + vec2(0.0035, 0.0012)).a;
  float aD = texture2D(cloudMap, vUv + vec2(-0.0012, 0.0035)).a;
  float a = a0 * opacity;
  if (a < 0.004) discard;
  /* 기울기 기반 볼륨 음영 */
  float vol = clamp(0.72 + (a0 - aR) * 2.2 + (a0 - aD) * 2.2, 0.42, 1.35);
  vec3 n = normalize(vWorldNormal);
  float ndl = dot(n, normalize(sunDir));
  float dayMix = smoothstep(-0.2, 0.25, ndl);
  vec3 c = tint * vol * (0.10 + 0.95 * dayMix) + vec3(1.0, 0.86, 0.72) * (1.0 - dayMix) * 0.06 * vol;
  c += vec3(0.85, 0.9, 1.0) * flash * 0.6;
  gl_FragColor = vec4(c, a * (0.22 + 0.78 * dayMix));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const ATMO_VERT = /* glsl */`
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}`;

const ATMO_FRAG = /* glsl */`
uniform vec3 sunDir;
uniform vec3 glowColor;
uniform float strength;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
void main() {
  vec3 n = normalize(vWorldNormal);
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float rim = pow(clamp(1.0 - abs(dot(n, viewDir)), 0.0, 1.0), 2.4);
  float sun = clamp(dot(n, normalize(sunDir)) * 0.65 + 0.55, 0.12, 1.0);
  gl_FragColor = vec4(glowColor * rim * sun * strength, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

function removeChildren(group) {
  while (group.children.length > 0) group.remove(group.children[0]);
}
function rotateY(v, angle) {
  const c = Math.cos(angle), s = Math.sin(angle);
  return new THREE.Vector3(v.x * c + v.z * s, v.y, -v.x * s + v.z * c);
}
function makeBasis(n) {
  const up = Math.abs(n.y) > 0.92 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
  const t1 = new THREE.Vector3().crossVectors(up, n).normalize();
  const t2 = new THREE.Vector3().crossVectors(n, t1).normalize();
  return { t1, t2 };
}
function toVec(lat, lon, r = 1) {
  const p = latLonToXYZ(lat, lon, r);
  return new THREE.Vector3(p.x, p.y, p.z);
}
function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function makeRng(seed) {
  let s = seed >>> 0 || 1;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}
function fmtCount(n) {
  if (n >= 1e8) return (n / 1e8).toFixed(1) + '억';
  if (n >= 1e4) return (n / 1e4).toFixed(0) + '만';
  return String(n);
}
function makeLabelSprite(text, { color = '#ffd0c0', bg = 'rgba(40,8,8,0.78)', border = 'rgba(255,120,100,0.85)', width = 300, height = 72, fontSize = 30 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = width; canvas.height = height;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = bg;
  roundRect(ctx, 4, 4, width - 8, height - 8, 16);
  ctx.fill();
  ctx.strokeStyle = border; ctx.lineWidth = 3; ctx.stroke();
  ctx.fillStyle = color;
  ctx.font = `700 ${fontSize}px -apple-system, "Apple SD Gothic Neo", sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, width / 2, height / 2 + 1, width - 24);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false });
  const sprite = new THREE.Sprite(mat);
  return sprite;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

export class EarthScene {
  constructor({ renderer, world, preset, seed = 20260101, onLOD } = {}) {
    this.renderer = renderer;
    this.world = world;
    this.preset = preset;
    this.onLOD = onLOD || null;
    this.seed = seed;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#02040a');
    this.camera = new THREE.PerspectiveCamera(42, 1, 0.01, 400);

    this.view = { az: 2.62, el: 0.32, dist: 3.35, target: new THREE.Vector3(0, 0, 0) };
    this.fly = null;
    this.dragging = false;

    this.selected = null;
    this.globeLOD = 'medium';
    this.surfaceTier = 0;
    this.flash = 0;
    this.shake = 0;
    this.weatherFocusCityId = null;
    this.elapsed = 0;
    this.cloudExtra = 0;
    this.previewSunLon = null;

    /* 공유 지오메트리/머티리얼 */
    this.shared = {
      markerSphere: new THREE.SphereGeometry(1, 10, 8),
      humanSphere: new THREE.SphereGeometry(1, 8, 6),
      box: new THREE.BoxGeometry(1, 1, 1),
      cylinder: new THREE.CylinderGeometry(0.5, 0.6, 1, 7),
      cone: new THREE.ConeGeometry(1, 1, 7),
      cone5: new THREE.ConeGeometry(1, 1, 5),
      ring: new THREE.RingGeometry(0.020, 0.030, 28),
      materials: new Map()
    };

    this.effects = [];
    this.effectObjects = new Map();
    this.warEntries = [];
    this.warSignature = '';
    this.terrainEntries = [];
    this.peopleStates = [];
    this.routes = [];
    this.weatherKey = 'clear';
    this.weatherFocus = null;

    this._buildScene();
    this.syncFromWorld();
    this.updateCamera(0);
  }

  _mat(color, opts = {}) {
    const key = color + JSON.stringify(opts);
    if (this.shared.materials.has(key)) return this.shared.materials.get(key);
    const m = new THREE.MeshBasicMaterial({ color, ...opts });
    m.userData.shared = true;
    this.shared.materials.set(key, m);
    return m;
  }

  _sharedGeoSet() {
    if (!this._sharedGeos) this._sharedGeos = new Set(Object.values(this.shared).filter((g) => g && g.isBufferGeometry));
    return this._sharedGeos;
  }

  /* 그룹 자식 정리 (공유 지오메트리/공유 머티리얼은 건드리지 않음) */
  _disposeChildren(group, disposeGeo = true) {
    if (!group) return;
    const shared = this._sharedGeoSet();
    for (let i = group.children.length - 1; i >= 0; i--) {
      const child = group.children[i];
      group.remove(child);
      child.traverse((o) => {
        if (disposeGeo && o.geometry && !shared.has(o.geometry)) {
          try { o.geometry.dispose(); } catch (e) { /* ignore */ }
        }
        if (o.material) {
          const mats = Array.isArray(o.material) ? o.material : [o.material];
          for (const m of mats) {
            if (!m || (m.userData && m.userData.shared)) continue;
            try { if (m.map && m.map.dispose) m.map.dispose(); } catch (e) { /* ignore */ }
            try { m.dispose(); } catch (e) { /* ignore */ }
          }
        }
      });
    }
  }

  /* ── 씬 구성 (1회) ─────────────────────────────────────── */
  _buildScene() {
    const tex = buildEarthTextures({
      textureSize: this.preset.textureSize,
      cloudSize: this.preset.cloudSize,
      seed: this.seed
    });
    this.textureInfo = { size: tex.textureSize, cloudWidth: tex.cloudWidth, origin: 'procedural-from-real-outlines', bump: true };
    this.dayTex = makeEarthTexture(tex.dayCanvas, { srgb: true });
    this.nightTex = makeEarthTexture(tex.nightCanvas, { srgb: true });
    this.cloudTex = makeEarthTexture(tex.cloudCanvas, { srgb: true });
    this.bumpTex = makeEarthTexture(tex.bumpCanvas, { srgb: false });
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy ? this.renderer.capabilities.getMaxAnisotropy() : 4;
    this.dayTex.anisotropy = Math.min(8, maxAniso);
    this.nightTex.anisotropy = Math.min(4, maxAniso);
    this.bumpTex.anisotropy = Math.min(4, maxAniso);

    /* 별 */
    const starGeo = new THREE.BufferGeometry();
    const starCount = 2600;
    const pos = new Float32Array(starCount * 3);
    const col = new Float32Array(starCount * 3);
    let s = 1234567;
    const rnd = () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
    for (let i = 0; i < starCount; i++) {
      const u = rnd() * 2 - 1;
      const th = rnd() * Math.PI * 2;
      const r = 38 + rnd() * 34;
      const sq = Math.sqrt(1 - u * u);
      pos[i * 3] = r * sq * Math.cos(th);
      pos[i * 3 + 1] = r * u;
      pos[i * 3 + 2] = r * sq * Math.sin(th);
      const t = rnd();
      const warm = t > 0.82 ? [1.0, 0.85, 0.66] : t < 0.22 ? [0.72, 0.84, 1.0] : [0.92, 0.95, 1.0];
      const b = 0.35 + rnd() * 0.65;
      col[i * 3] = warm[0] * b; col[i * 3 + 1] = warm[1] * b; col[i * 3 + 2] = warm[2] * b;
    }
    starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    this.starGeo = starGeo;
    this.starMat = new THREE.PointsMaterial({ size: 0.28, vertexColors: true, transparent: true, opacity: 0.92, depthWrite: false, sizeAttenuation: true });
    this.stars = new THREE.Points(starGeo, this.starMat);
    this.scene.add(this.stars);

    /* 태양 */
    this.sunLight = new THREE.DirectionalLight(0xfff2d8, 1.5);
    this.scene.add(this.sunLight);
    this.ambient = new THREE.AmbientLight(0x6f86b8, 0.34);
    this.scene.add(this.ambient);
    this.sunMesh = new THREE.Mesh(new THREE.SphereGeometry(1.6, 16, 10), new THREE.MeshBasicMaterial({ color: 0xffe9b0, toneMapped: false }));
    this.scene.add(this.sunMesh);

    /* 달 (색 변경 가능) */
    this.moonMesh = new THREE.Mesh(new THREE.SphereGeometry(0.085, 18, 12), new THREE.MeshBasicMaterial({ color: 0xf2efe2, toneMapped: false }));
    this.scene.add(this.moonMesh);

    /* 지구 그룹 */
    this.earthGroup = new THREE.Group();
    this.scene.add(this.earthGroup);

    const sphereHi = this.preset.key === 'low' ? [64, 40] : [112, 72];
    this.earthGeo = new THREE.SphereGeometry(1, sphereHi[0], sphereHi[1]);
    this.earthMat = new THREE.ShaderMaterial({
      vertexShader: EARTH_VERT, fragmentShader: EARTH_FRAG,
      uniforms: {
        dayMap: { value: this.dayTex },
        nightMap: { value: this.nightTex },
        bumpMap: { value: this.bumpTex },
        texel: { value: new THREE.Vector2(1 / tex.textureSize, 1 / (tex.textureSize / 2)) },
        bumpScale: { value: 1.15 },
        garden: { value: 0 },
        sunDir: { value: new THREE.Vector3(1, 0, 0) }
      }
    });
    this.earthMesh = new THREE.Mesh(this.earthGeo, this.earthMat);
    this.earthMesh.raycast = () => {};
    this.earthGroup.add(this.earthMesh);

    /* 구름 레이어 */
    this.cloudGeo = new THREE.SphereGeometry(1.014, sphereHi[0], sphereHi[1]);
    this.cloudMat = new THREE.ShaderMaterial({
      vertexShader: CLOUD_VERT, fragmentShader: CLOUD_FRAG,
      transparent: true, depthWrite: false,
      uniforms: {
        cloudMap: { value: this.cloudTex },
        sunDir: { value: new THREE.Vector3(1, 0, 0) },
        opacity: { value: 0.55 },
        tint: { value: new THREE.Color('#ffffff') },
        flash: { value: 0 }
      }
    });
    this.cloudMesh = new THREE.Mesh(this.cloudGeo, this.cloudMat);
    this.cloudMesh.raycast = () => {};
    this.scene.add(this.cloudMesh);

    /* 대기 산란 쉘 */
    this.atmoGeo = new THREE.SphereGeometry(1.085, 64, 40);
    this.atmoMat = new THREE.ShaderMaterial({
      vertexShader: ATMO_VERT, fragmentShader: ATMO_FRAG,
      transparent: true, depthWrite: false, side: THREE.BackSide, blending: THREE.AdditiveBlending,
      uniforms: {
        sunDir: { value: new THREE.Vector3(1, 0, 0) },
        glowColor: { value: new THREE.Color(0x3f7fe0) },
        strength: { value: 1.45 }
      }
    });
    this.atmoMesh = new THREE.Mesh(this.atmoGeo, this.atmoMat);
    this.atmoMesh.raycast = () => {};
    this.scene.add(this.atmoMesh);

    /* 그룹들 (지구와 함께 회전) */
    this.markerGroup = new THREE.Group();
    this.humanMarkerGroup = new THREE.Group();
    this.featureGroup = new THREE.Group();
    this.settlementGroup = new THREE.Group();
    this.terrainGroup = new THREE.Group();
    this.boundaryGroup = new THREE.Group();
    this.weatherGroup = new THREE.Group();
    this.effectsGroup = new THREE.Group();
    this.warGroup = new THREE.Group();
    this.routeGroup = new THREE.Group();
    this.peopleGroup = new THREE.Group();
    this.powersGroup = new THREE.Group();
    this.earthGroup.add(
      this.markerGroup, this.humanMarkerGroup, this.featureGroup, this.settlementGroup,
      this.terrainGroup, this.boundaryGroup, this.weatherGroup, this.effectsGroup,
      this.warGroup, this.routeGroup, this.peopleGroup, this.powersGroup
    );

    /* 선택 링 */
    this.selectionRing = new THREE.Mesh(this.shared.ring, new THREE.MeshBasicMaterial({ color: 0xffe18a, side: THREE.DoubleSide, transparent: true, opacity: 0.95 }));
    this.selectionRing.visible = false;
    this.earthGroup.add(this.selectionRing);

    /* 날씨 파티클 */
    this.maxParticles = 420;
    this.particleGeo = new THREE.BufferGeometry();
    this.particlePos = new Float32Array(this.maxParticles * 3);
    this.particleGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePos, 3));
    this.particleGeo.setDrawRange(0, 0);
    this.particleMat = new THREE.PointsMaterial({ color: 0x9fd0ff, size: 0.007, transparent: true, opacity: 0.85, depthWrite: false, sizeAttenuation: true });
    this.particles = new THREE.Points(this.particleGeo, this.particleMat);
    this.particles.frustumCulled = false;
    this.particles.visible = false;
    this.weatherGroup.add(this.particles);
    this.particleState = [];

    this.cityMarkers = [];
    this.humanMarkers = [];
    this.featureMeshes = [];
    this.settlementEntries = [];
    this._peopleMesh = null;
    this._routePoints = null;
    this._vfxNodes = {};
  }

  /* ── 월드 → 씬 동기화 ─────────────────────────────────── */
  setWorld(world) {
    this.world = world;
    this.selected = null;
    this.weatherFocusCityId = null;
    this.weatherFocus = null;
    this.previewSunLon = null;
    this.selectionRing.visible = false;
    this.effects = [];
    for (const obj of this.effectObjects.values()) { if (obj.group.parent) obj.group.parent.remove(obj.group); }
    this.effectObjects.clear();
    this.syncFromWorld();
    this.updateSun();
  }

  syncFromWorld() {
    this.rebuildCityMarkers();
    this.rebuildFeatureObjects();
    this.rebuildHumanMarkers();
    this.rebuildSurfaceTerrain();
    this.rebuildSettlements();
    this.rebuildPeopleSystem();
    this.rebuildRoutes();
    this.rebuildBoundary();
    this.rebuildWarVisuals();
    this.rebuildPowersVfx();
    this.updateSelectionRing();
    this.updateSun();
    this.weatherFocus = null;
  }

  rebuildCityMarkers() {
    removeChildren(this.markerGroup);
    this.cityMarkers = [];
    for (const city of (this.world.cities || [])) {
      const local = toVec(city.lat, city.lon, 1.006);
      const mat = city.isCapital ? this._mat('#ffd76a') : this._mat('#ffb55c');
      const mesh = new THREE.Mesh(this.shared.markerSphere, mat);
      mesh.position.copy(local);
      const r = city.isCapital ? 0.0125 : 0.0100;
      mesh.scale.setScalar(r);
      mesh.userData = { kind: 'city', id: city.id, local, baseScale: r };
      this.markerGroup.add(mesh);
      this.cityMarkers.push(mesh);
    }
  }

  rebuildHumanMarkers() {
    removeChildren(this.humanMarkerGroup);
    this.humanMarkers = [];
    if (!this.world.settings || this.world.settings.showHumanMarkers === false) return;
    const humans = (this.world.humans || []).filter((h) => h.alive && h.cityId && !h.frozen);
    humans.sort((a, b) => {
      const score = (h) => (b_special(h) * 200) + (h.fame + (h.isLeader ? 80 : 0) + h.age * 0.2);
      return score(b) - score(a);
    });
    function b_special(h) { return h.specialRole ? 1 : 0; }
    const limit = LOD.humanMarkerLimit + 4;
    for (let i = 0; i < Math.min(limit, humans.length); i++) {
      const h = humans[i];
      const city = findCity(this.world, h.cityId);
      if (!city) continue;
      const base = toVec(city.lat, city.lon, 1.012);
      const n = base.clone().normalize();
      const { t1, t2 } = makeBasis(n);
      const ang = (i / Math.min(limit, humans.length)) * Math.PI * 2;
      const local = base.clone().addScaledVector(t1, Math.cos(ang) * 0.018).addScaledVector(t2, Math.sin(ang) * 0.018);
      let color = h.isLeader ? '#7fd1ff' : '#9be7a5';
      let scale = 0.0072;
      if (h.specialRole && /살인범|범죄자|악당/.test(h.specialRole)) { color = '#ff4d4d'; scale = 0.011; } /* 붉은 경고 마커 */
      else if (h.specialRole === '영웅') { color = '#ffd76a'; scale = 0.010; }
      else if (h.specialRole) { color = '#e6d5ff'; scale = 0.0086; }
      this._mat(color);
      const mesh = new THREE.Mesh(this.shared.humanSphere, this._mat(color));
      mesh.position.copy(local);
      mesh.scale.setScalar(scale);
      mesh.userData = { kind: 'human', id: h.id, local, baseScale: scale };
      this.humanMarkerGroup.add(mesh);
      this.humanMarkers.push(mesh);
    }
  }

  rebuildFeatureObjects() {
    this._disposeChildren(this.featureGroup);
    this.featureMeshes = [];
    for (const f of (this.world.features || [])) {
      const group = new THREE.Group();
      const center = toVec(f.lat, f.lon, 1.006);
      const n = center.clone().normalize();
      const { t1, t2 } = makeBasis(n);
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      const quatZ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
      const rad = Math.min(0.75, (f.radiusKm || 100) / 6371);

      if (f.type === 'mountain') {
        const count = Math.min(9, Math.max(3, f.count || 5));
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2 + i * 0.7;
          const rr = rad * (0.15 + ((i * 37) % 10) / 16);
          const p = center.clone().addScaledVector(t1, Math.cos(a) * rr).addScaledVector(t2, Math.sin(a) * rr);
          const h = 0.022 + ((i * 13) % 7) * 0.0032;
          const cone = new THREE.Mesh(this.shared.cone5, this._mat(i % 2 ? '#8a7f72' : '#a89a86'));
          cone.position.copy(p); cone.quaternion.copy(quat);
          cone.scale.set(h * 0.9, h * 1.5, h * 0.9);
          group.add(cone);
          /* 스노우 캡 */
          const cap = new THREE.Mesh(this.shared.cone5, this._mat('#f2f6ff'));
          cap.position.copy(p).addScaledVector(n, h * 1.42);
          cap.quaternion.copy(quat);
          cap.scale.set(h * 0.3, h * 0.36, h * 0.3);
          group.add(cap);
        }
      } else if (f.type === 'sea' || f.type === 'island') {
        const geo = new THREE.CircleGeometry(rad, 32);
        const mesh = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({
          color: f.type === 'sea' ? '#1f6fb5' : '#4d9c58', transparent: true, opacity: f.type === 'sea' ? 0.62 : 0.92, depthWrite: false, side: THREE.DoubleSide
        }));
        mesh.position.copy(center.clone().multiplyScalar(1.003));
        mesh.quaternion.copy(quatZ);
        group.add(mesh);
      } else if (f.type === 'river' && Array.isArray(f.points) && f.points.length > 1) {
        const pts = f.points.map((p) => new THREE.Vector3().copy(latLonToXYZ(p.lat, p.lon, 1.006)));
        const curve = new THREE.CatmullRomCurve3(pts);
        const tube = new THREE.TubeGeometry(curve, Math.max(12, pts.length * 2), 0.0042, 5, false);
        group.add(new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ color: '#4fb3ff' })));
      } else if (f.type === 'plant') {
        const count = Math.min(8, Math.max(3, Math.round((f.count || 20) / 10)));
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2;
          const rr = rad * 0.6 * (0.3 + ((i * 7) % 5) / 6);
          const p = center.clone().addScaledVector(t1, Math.cos(a) * rr).addScaledVector(t2, Math.sin(a) * rr);
          const cone = new THREE.Mesh(this.shared.cone, this._mat(i % 2 ? '#3d8b4a' : '#4fa35a'));
          cone.position.copy(p); cone.quaternion.copy(quat);
          cone.scale.set(0.011, 0.024, 0.011);
          group.add(cone);
        }
      } else if (f.type === 'animal') {
        const count = Math.min(6, Math.max(2, Math.round((f.count || 6) / 4)));
        for (let i = 0; i < count; i++) {
          const a = (i / count) * Math.PI * 2 + 0.4;
          const rr = rad * 0.5;
          const p = center.clone().addScaledVector(t1, Math.cos(a) * rr).addScaledVector(t2, Math.sin(a) * rr);
          const dot = new THREE.Mesh(this.shared.markerSphere, this._mat('#ff9f68'));
          dot.position.copy(p); dot.scale.setScalar(0.0065);
          group.add(dot);
        }
      }
      const pickDot = new THREE.Mesh(this.shared.markerSphere, this._mat('#f5e08c'));
      pickDot.position.copy(center);
      pickDot.scale.setScalar(0.0075);
      pickDot.userData = { kind: 'feature', id: f.id, local: center.clone(), baseScale: 0.0075 };
      group.add(pickDot);
      group.userData = { featureId: f.id };
      this.featureGroup.add(group);
      this.featureMeshes.push({ id: f.id, type: f.type, local: center.clone(), group, pickDot });
    }
  }

  /* ── 표면 LOD 1단계: 도시 주변 입체 산맥·숲 ─────────────── */
  rebuildSurfaceTerrain() {
    this._disposeChildren(this.terrainGroup);
    this.terrainEntries = [];
    const isLow = this.preset.key === 'low';
    for (const city of (this.world.cities || [])) {
      const rng = makeRng(hashStr(city.id + '|terrain'));
      const center = toVec(city.lat, city.lon, 1.004);
      const n = center.clone().normalize();
      const { t1, t2 } = makeBasis(n);
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      const g = new THREE.Group();
      /* 산맥 피라미드/능선 3~5개 */
      const mCount = isLow ? 2 : 3 + Math.floor(rng() * 3);
      for (let i = 0; i < mCount; i++) {
        const ang = rng() * Math.PI * 2;
        const dist = 0.030 + rng() * 0.032;
        const p = center.clone().addScaledVector(t1, Math.cos(ang) * dist).addScaledVector(t2, Math.sin(ang) * dist).normalize().multiplyScalar(1.003);
        const h = 0.014 + rng() * 0.016;
        const ridge = new THREE.Mesh(this.shared.cone5, this._mat(i % 2 ? '#7c8b6a' : '#96a37b'));
        ridge.position.copy(p); ridge.quaternion.copy(quat);
        ridge.scale.set(h * 0.95, h * 1.5, h * 0.95);
        g.add(ridge);
        if (h > 0.022) {
          const snow = new THREE.Mesh(this.shared.cone5, this._mat('#f4f8ff'));
          snow.position.copy(p).addScaledVector(n, h * 1.42);
          snow.quaternion.copy(quat);
          snow.scale.set(h * 0.32, h * 0.38, h * 0.32);
          g.add(snow);
        }
      }
      /* 숲(나무 군집) 5~9그루 */
      const tCount = isLow ? 4 : 6 + Math.floor(rng() * 4);
      for (let i = 0; i < tCount; i++) {
        const ang = rng() * Math.PI * 2;
        const dist = 0.014 + rng() * 0.024;
        const p = center.clone().addScaledVector(t1, Math.cos(ang) * dist).addScaledVector(t2, Math.sin(ang) * dist).normalize().multiplyScalar(1.004);
        const th = 0.006 + rng() * 0.004;
        const tree = new THREE.Mesh(this.shared.cone5, this._mat(i % 3 === 0 ? '#3f9b52' : i % 3 === 1 ? '#56b562' : '#2f8548'));
        tree.position.copy(p); tree.quaternion.copy(quat);
        tree.scale.set(th * 0.7, th * 1.7, th * 0.7);
        g.add(tree);
      }
      g.visible = false;
      this.terrainGroup.add(g);
      this.terrainEntries.push({ cityId: city.id, local: center, group: g });
    }
  }

  /* ── 표면 LOD 2단계: 도시 스카이라인 + 창문 야간등 ──────── */
  rebuildSettlements() {
    this._disposeChildren(this.settlementGroup);
    this.settlementEntries = [];
    if (this.world.settings && this.world.settings.showSettlementLOD === false) return;
    const isLow = this.preset.key === 'low';
    const palette = ['#c8d6ea', '#a9bdd8', '#e2d6c2', '#b9c6d8', '#d6c9b5', '#9fb4d0'];
    for (const city of (this.world.cities || [])) {
      const local = toVec(city.lat, city.lon, 1.002);
      const n = local.clone().normalize();
      const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
      const group = new THREE.Group();
      group.position.copy(local);
      group.quaternion.copy(quat);
      const buildings = new THREE.Group();
      const rng = makeRng(hashStr(city.id + '|skyline'));
      const bCount = isLow ? Math.min(5, Math.max(3, Math.round((city.buildingCount || 6) / 4))) : Math.min(12, Math.max(5, Math.round((city.buildingCount || 6) / 1.8)));
      const country = city.countryId ? findCountry(this.world, city.countryId) : null;
      const colorA = country ? country.color : '#b8c8e0';
      const heightBase = 0.006 + Math.min(0.012, Math.log10(Math.max(10000, city.population || 50000)) * 0.0022);
      for (let i = 0; i < bCount; i++) {
        const ang = (i / bCount) * Math.PI * 2 + rng() * 0.5;
        const rr = 0.006 + Math.sqrt(rng()) * 0.014;
        const h = heightBase * (0.55 + rng() * 1.6) * (i === 0 ? 1.35 : 1);
        const w = 0.0026 + rng() * 0.0016;
        const box = new THREE.Mesh(this.shared.box, this._mat(i % 3 === 0 ? colorA : palette[i % palette.length]));
        box.position.set(Math.cos(ang) * rr, h / 2, Math.sin(ang) * rr);
        box.scale.set(w, h, w);
        buildings.add(box);
        /* 옥상 안테나 */
        if (!isLow && h > 0.013) {
          const ant = new THREE.Mesh(this.shared.box, this._mat('#ffd76a'));
          ant.position.set(box.position.x, h + 0.0018, box.position.z);
          ant.scale.set(0.0005, 0.0036, 0.0005);
          buildings.add(ant);
        }
      }
      /* 창문 불빛 (밤에만 켜짐) */
      let lights = null;
      if (!isLow) {
        const count = 14;
        const lPos = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          const ang = rng() * Math.PI * 2;
          const rr = 0.006 + rng() * 0.014;
          lPos[i * 3] = Math.cos(ang) * rr;
          lPos[i * 3 + 1] = 0.004 + rng() * heightBase * 1.4;
          lPos[i * 3 + 2] = Math.sin(ang) * rr;
        }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(lPos, 3));
        const mat = new THREE.PointsMaterial({ color: 0xffd27a, size: 0.0032, transparent: true, opacity: 0.95, depthWrite: false, sizeAttenuation: true, blending: THREE.AdditiveBlending });
        lights = new THREE.Points(geo, mat);
        lights.visible = false;
        group.add(lights);
      }
      group.add(buildings);
      group.visible = false;
      this.settlementGroup.add(group);
      this.settlementEntries.push({ cityId: city.id, local, group, buildings, lights, lod: 'far', normal: n });
    }
  }

  /* ── 표면 LOD 3단계: 움직이는 사람들 (InstancedMesh) ─────── */
  rebuildPeopleSystem() {
    if (this._peopleMesh) {
      this.peopleGroup.remove(this._peopleMesh);
      this._peopleMesh.geometry.dispose();
      this._peopleMesh.material.dispose();
      this._peopleMesh = null;
    }
    this.peopleStates = [];
    const cities = this.world.cities || [];
    const perCity = 4;
    const cap = VFX_LIMITS.maxPeopleInstances;
    this._peopleColors = ['#ffe08a', '#9be7a5', '#ff9f8a', '#9bd1ff', '#e6c8ff', '#ffffff'];
    void cap;
    let idx = 0;
    for (const city of cities) {
      const center = toVec(city.lat, city.lon, 1.005);
      const n = center.clone().normalize();
      const { t1, t2 } = makeBasis(n);
      const rng = makeRng(hashStr(city.id + '|people'));
      for (let i = 0; i < perCity; i++) {
        this.peopleStates.push({
          cityId: city.id, center, n, t1, t2, idx: idx++,
          radius: 0.010 + rng() * 0.014,
          angle: rng() * Math.PI * 2,
          speed: (0.4 + rng() * 0.8) * (rng() > 0.5 ? 1 : -1),
          size: 0.85 + rng() * 0.5,
          color: this._peopleColors[Math.floor(rng() * this._peopleColors.length)]
        });
      }
    }
    const count = this.peopleStates.length;
    if (!count) return;
    const geo = new THREE.BoxGeometry(1, 1, 1);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const mesh = new THREE.InstancedMesh(geo, mat, count);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.frustumCulled = false;
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      c.set(this.peopleStates[i].color);
      mesh.setColorAt(i, c);
    }
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    mesh.visible = false;
    this.peopleGroup.add(mesh);
    this._peopleMesh = mesh;
    this._peopleDummy = new THREE.Object3D();
    this._peopleInited = false;
  }

  _updatePeople(dt, simActive) {
    const mesh = this._peopleMesh;
    if (!mesh || !mesh.visible) return;
    const dummy = this._peopleDummy;
    const up = new THREE.Vector3(0, 1, 0);
    const pos = new THREE.Vector3();
    const quat = new THREE.Quaternion();
    for (const st of this.peopleStates) {
      if (simActive) st.angle += st.speed * dt * 0.9;
      pos.copy(st.center)
        .addScaledVector(st.t1, Math.cos(st.angle) * st.radius)
        .addScaledVector(st.t2, Math.sin(st.angle) * st.radius)
        .normalize().multiplyScalar(1.0062);
      quat.setFromUnitVectors(up, st.n);
      const s = 0.0026 * st.size;
      dummy.position.copy(pos);
      dummy.quaternion.copy(quat);
      dummy.scale.set(s, s * 2.0, s);
      dummy.updateMatrix();
      mesh.setMatrixAt(st.idx, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }

  /* ── 항로/도로 불빛 이동 ───────────────────────────────── */
  rebuildRoutes() {
    if (this._routePoints) {
      this.routeGroup.remove(this._routePoints);
      this._routePoints.geometry.dispose();
      this._routePoints.material.dispose();
      this._routePoints = null;
    }
    this.routes = [];
    const cities = (this.world.cities || []).slice().sort((a, b) => (b.population || 0) - (a.population || 0)).slice(0, 14);
    for (let i = 0; i < cities.length; i++) {
      const a = cities[i]; const b = cities[(i + 1) % cities.length];
      if (a.id === b.id) continue;
      this.routes.push({ a: { lat: a.lat, lon: a.lon }, b: { lat: b.lat, lon: b.lon }, t: (i * 0.37) % 1, speed: 0.06 + (i % 4) * 0.015 });
    }
    /* 도시 순환 외에 추가 대각선 항로 */
    for (let i = 0; i < Math.min(10, cities.length); i++) {
      const a = cities[i]; const b = cities[(i + 5) % cities.length];
      if (a.id === b.id) continue;
      this.routes.push({ a: { lat: a.lat, lon: a.lon }, b: { lat: b.lat, lon: b.lon }, t: (i * 0.61 + 0.2) % 1, speed: 0.045 + (i % 3) * 0.01 });
    }
    const max = Math.min(VFX_LIMITS.maxRouteLights, this.routes.length);
    this.routes = this.routes.slice(0, max);
    if (!this.routes.length) return;
    const geo = new THREE.BufferGeometry();
    const arr = new Float32Array(this.routes.length * 3);
    geo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
    const mat = new THREE.PointsMaterial({ color: 0xffe1a0, size: 0.0062, transparent: true, opacity: 0.95, depthWrite: false, sizeAttenuation: true, blending: THREE.AdditiveBlending });
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    pts.visible = false;
    this.routeGroup.add(pts);
    this._routePoints = pts;
    this._routeArr = arr;
  }

  _updateRoutes(dt, simActive) {
    if (!this._routePoints || !this._routePoints.visible) return;
    const arr = this._routeArr;
    for (let i = 0; i < this.routes.length; i++) {
      const r = this.routes[i];
      if (simActive) r.t = (r.t + dt * r.speed) % 1;
      const p = warArcPoint(r.a, r.b, r.t, { altitude: 0.025 });
      const v = toVec(p.lat, p.lon, 1 + p.alt + 0.004);
      arr[i * 3] = v.x; arr[i * 3 + 1] = v.y; arr[i * 3 + 2] = v.z;
    }
    this._routePoints.geometry.attributes.position.needsUpdate = true;
  }

  /* ── 실시간 전쟁 시각화: 붉은 포격 아크 + 착탄 섬광 + 피해 라벨 ── */
  rebuildWarVisuals() {
    const wars = activeWars(this.world);
    const sig = wars.map((r) => `${r.a}|${r.b}|${warCasualtyNumber(r) > 0 ? 1 : 0}`).join(',');
    if (sig === this.warSignature && this.warEntries.length === wars.length) return;
    this.warSignature = sig;
    for (const e of this.warEntries) {
      if (e.arc) { this.warGroup.remove(e.arc); e.arc.geometry.dispose(); e.arc.material.dispose(); }
      if (e.proj) this.warGroup.remove(e.proj);
      if (e.proj2) this.warGroup.remove(e.proj2);
      if (e.flash) this.warGroup.remove(e.flash);
      if (e.label) { this.warGroup.remove(e.label); e.label.material.map.dispose(); e.label.material.dispose(); }
    }
    this.warEntries = [];
    for (const rel of wars) {
      const ca = findCountry(this.world, rel.a); const cb = findCountry(this.world, rel.b);
      if (!ca || !cb) continue;
      const a = { lat: ca.center.lat, lon: ca.center.lon };
      const b = { lat: cb.center.lat, lon: cb.center.lon };
      const pts = warArcPoints(a, b, VFX_LIMITS.warArcSegments);
      const vecs = [];
      for (const p of pts) vecs.push(toVec(p.lat, p.lon, 1.006 + p.alt));
      /* 아크 2개(쌍방 포격) */
      const geo = new THREE.BufferGeometry().setFromPoints(vecs);
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xff5a4a, transparent: true, opacity: 0.9 }));
      line.frustumCulled = false;
      this.warGroup.add(line);
      const arc2Geo = new THREE.BufferGeometry().setFromPoints(vecs);
      const line2 = new THREE.Line(arc2Geo, new THREE.LineBasicMaterial({ color: 0xffb04a, transparent: true, opacity: 0.45 }));
      line2.frustumCulled = false;
      this.warGroup.add(line2);
      /* 발사체 2개 (쌍방) */
      const proj = new THREE.Mesh(this.shared.markerSphere, this._mat('#ffe08a'));
      proj.scale.setScalar(0.011);
      this.warGroup.add(proj);
      const proj2 = new THREE.Mesh(this.shared.markerSphere, this._mat('#ff8a5a'));
      proj2.scale.setScalar(0.010);
      this.warGroup.add(proj2);
      /* 착탄 섬광 */
      const flash = new THREE.Mesh(this.shared.markerSphere, new THREE.MeshBasicMaterial({ color: 0xffc04a, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
      flash.visible = false;
      this.warGroup.add(flash);
      /* 피해 수치 라벨 */
      const cas = warCasualtyNumber(rel);
      let label = null;
      try {
        label = makeLabelSprite(`⚔ ${ca.name}·${cb.name} 사상자 ${fmtCount(cas)}`, { width: 340, height: 64, fontSize: 24 });
        const mid = warArcPoint(a, b, 0.5, { altitude: 0.2 });
        label.position.copy(toVec(mid.lat, mid.lon, 1.006 + mid.alt));
        label.scale.set(0.42, 0.09, 1);
        this.warGroup.add(label);
      } catch (e) { label = null; }
      this.warEntries.push({ rel, a, b, arc: line, arc2: line2, proj, proj2, flash, label, flashT: 0, flashSide: 0, labelAt: cas });
    }
  }

  _updateWarVisuals(dt, simActive) {
    if (!this.warEntries.length) return;
    for (const e of this.warEntries) {
      const t1 = projectileT(this.elapsed, 0.55);
      const p1 = warArcPoint(e.a, e.b, t1);
      e.proj.position.copy(toVec(p1.lat, p1.lon, 1.006 + p1.alt + 0.004));
      const t2 = 1 - projectileT(this.elapsed + 0.7, 0.48);
      const p2 = warArcPoint(e.a, e.b, t2);
      e.proj2.position.copy(toVec(p2.lat, p2.lon, 1.006 + p2.alt + 0.004));
      /* 착탄 섬광: 발사체가 끝에 닿을 때마다 번쩍 */
      if (t1 > 0.92 || t2 < 0.08) {
        e.flashT = Math.min(1, e.flashT + dt * 6);
      } else {
        e.flashT = Math.max(0, e.flashT - dt * 3.2);
      }
      if (e.flashT > 0.02) {
        e.flash.visible = true;
        const side = t1 > 0.92 ? e.b : e.a;
        const fpos = toVec(side.lat, side.lon, 1.012);
        e.flash.position.copy(fpos);
        const s = 0.018 + e.flashT * 0.03 * (0.6 + Math.sin(this.elapsed * 30) * 0.3);
        e.flash.scale.setScalar(Math.max(0.005, s));
        e.flash.material.opacity = 0.55 + e.flashT * 0.45;
      } else if (e.flash.visible) e.flash.visible = false;
      /* 피해 수치 라벨 주기 갱신 */
      const cas = warCasualtyNumber(e.rel);
      if (e.label && Math.abs(cas - e.labelAt) > Math.max(50, e.labelAt * 0.02)) {
        e.labelAt = cas;
        try {
          const ca = findCountry(this.world, e.rel.a); const cb = findCountry(this.world, e.rel.b);
          const txt = `⚔ ${ca ? ca.name : ''}·${cb ? cb.name : ''} 사상자 ${fmtCount(cas)}`;
          const canvas = e.label.material.map.image;
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          ctx.fillStyle = 'rgba(40,8,8,0.78)';
          roundRect(ctx, 2, 4, canvas.width - 4, canvas.height - 8, 16); ctx.fill();
          ctx.strokeStyle = 'rgba(255,120,100,0.85)'; ctx.lineWidth = 3; ctx.stroke();
          ctx.fillStyle = '#ffd0c0'; ctx.font = '700 24px -apple-system, "Apple SD Gothic Neo", sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.fillText(txt, canvas.width / 2, canvas.height / 2 + 1, canvas.width - 24);
          e.label.material.map.needsUpdate = true;
        } catch (err) { /* ignore */ }
      }
    }
    void simActive; void dt;
  }

  /* ── 《신의 권능 100가지》 3D 효과 ───────────────────────── */
  rebuildPowersVfx() {
    this._disposeChildren(this.powersGroup);
    const fx = (this.world.meta && this.world.meta.vfx) || {};
    const nodes = {};
    this._vfxNodes = nodes;

    /* 달: 항상 표시 + 색상 적용 */
    this.moonMesh.material.color.set(fx.moonColor || '#f2efe2');

    /* 오로라 리본 */
    if (fx.aurora) {
      const colors = ['#4dffb0', '#8f6bff', '#4dc8ff'];
      const ribbons = [];
      for (let i = 0; i < 3; i++) {
        const torus = new THREE.Mesh(
          new THREE.TorusGeometry(1.32 + i * 0.07, 0.028, 8, 80),
          new THREE.MeshBasicMaterial({ color: colors[i], transparent: true, opacity: 0.42, blending: THREE.AdditiveBlending, depthWrite: false })
        );
        torus.rotation.x = Math.PI / 2 + (i - 1) * 0.35;
        torus.rotation.z = i * 0.6;
        this.powersGroup.add(torus);
        ribbons.push(torus);
      }
      nodes.aurora = ribbons;
    }
    /* 하늘에 거대한 신의 눈 */
    if (fx.godEye) {
      try {
        const canvas = document.createElement('canvas');
        canvas.width = 512; canvas.height = 256;
        const ctx = canvas.getContext('2d');
        ctx.clearRect(0, 0, 512, 256);
        ctx.strokeStyle = '#ffd76a'; ctx.lineWidth = 14;
        ctx.beginPath(); ctx.ellipse(256, 128, 230, 104, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = 'rgba(255,225,150,0.22)'; ctx.fill();
        const grad = ctx.createRadialGradient(256, 128, 8, 256, 128, 82);
        grad.addColorStop(0, '#fff3c4'); grad.addColorStop(0.45, '#f2c76a'); grad.addColorStop(1, '#8a5a1a');
        ctx.fillStyle = grad; ctx.beginPath(); ctx.arc(256, 128, 78, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#1a1005'; ctx.beginPath(); ctx.arc(256, 128, 34, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(238, 110, 12, 0, Math.PI * 2); ctx.fill();
        const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
        const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
        sprite.scale.set(2.2, 1.1, 1);
        sprite.position.set(0, 2.15, 0.4);
        this.powersGroup.add(sprite);
        nodes.godEye = sprite;
      } catch (e) { /* ignore */ }
    }
    /* 하늘에 거대한 문구 */
    if (fx.skyText) {
      const alive = fx.skyText.until === undefined || this.world.clock.totalSeconds < fx.skyText.until;
      if (alive) {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = 1024; canvas.height = 200;
          const ctx = canvas.getContext('2d');
          ctx.clearRect(0, 0, 1024, 200);
          ctx.font = '900 120px -apple-system, "Apple SD Gothic Neo", sans-serif';
          ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
          ctx.lineWidth = 16; ctx.strokeStyle = 'rgba(255,225,150,0.85)';
          ctx.strokeText(fx.skyText.text || '', 512, 104, 980);
          ctx.fillStyle = '#fff6d8';
          ctx.fillText(fx.skyText.text || '', 512, 104, 980);
          const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
          const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false }));
          sprite.scale.set(2.6, 0.52, 1);
          sprite.position.set(0, 2.05, -0.6);
          this.powersGroup.add(sprite);
          nodes.skyText = sprite;
        } catch (e) { /* ignore */ }
      }
    }
    /* 새 행성 */
    if (fx.newPlanet) {
      const planet = new THREE.Mesh(new THREE.SphereGeometry(0.17, 24, 16), new THREE.MeshStandardMaterial({ color: 0xd9a066, roughness: 0.7, metalness: 0.1, emissive: 0x30180a, emissiveIntensity: 0.6 }));
      planet.position.set(2.5, 0.6, 0.2);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.022, 8, 40), new THREE.MeshBasicMaterial({ color: 0xf2d6a0, transparent: true, opacity: 0.75 }));
      ring.rotation.x = Math.PI / 2.4;
      planet.add(ring);
      const pl = new THREE.PointLight(0xffb070, 0.9, 6);
      planet.add(pl);
      this.powersGroup.add(planet);
      nodes.newPlanet = planet;
    }
    /* 새 별자리 */
    if (fx.constellation) {
      const shape = [[-2.2, 3.4, -1.2], [-1.4, 4.1, -1.0], [-0.5, 3.7, -0.8], [0.3, 4.5, -0.6], [1.2, 3.9, -0.9], [2.1, 4.3, -1.3], [2.6, 3.2, -1.5], [1.0, 3.0, -1.1], [-1.0, 3.0, -1.0], [-2.2, 3.4, -1.2]];
      const geo = new THREE.BufferGeometry().setFromPoints(shape.map((p) => new THREE.Vector3(p[0], p[1], p[2])));
      const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xbfe0ff, transparent: true, opacity: 0.9 }));
      this.powersGroup.add(line);
      const starPts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xffffff, size: 0.12, sizeAttenuation: true, transparent: true, opacity: 0.95 }));
      this.powersGroup.add(starPts);
      nodes.constellation = line;
    }
    /* 다른 차원 포털 */
    if (fx.portal) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.42, 0.05, 10, 48), new THREE.MeshBasicMaterial({ color: 0xb07dff, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.position.set(0.6, 1.85, 1.0);
      const inner = new THREE.Mesh(new THREE.CircleGeometry(0.38, 32), new THREE.MeshBasicMaterial({ color: 0x6a3dff, transparent: true, opacity: 0.5, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.add(inner);
      this.powersGroup.add(ring);
      nodes.portal = ring;
    }
    /* 정원 틴트 */
    this.earthMat.uniforms.garden.value = fx.garden ? 1 : 0;
  }

  _updatePowersVfx(dt) {
    const n = this._vfxNodes || {};
    if (n.aurora) {
      for (let i = 0; i < n.aurora.length; i++) {
        n.aurora[i].rotation.y += dt * (0.18 + i * 0.05);
        n.aurora[i].material.opacity = 0.30 + Math.sin(this.elapsed * 1.4 + i * 1.7) * 0.16;
      }
    }
    if (n.godEye) n.godEye.material.opacity = 0.82 + Math.sin(this.elapsed * 2.2) * 0.14;
    if (n.newPlanet) { n.newPlanet.position.x = Math.cos(this.elapsed * 0.25) * 2.5; n.newPlanet.position.z = Math.sin(this.elapsed * 0.25) * 2.5; }
    if (n.portal) { n.portal.rotation.z += dt * 1.2; n.portal.material.opacity = 0.65 + Math.sin(this.elapsed * 3) * 0.2; }
    if (n.skyText) n.skyText.material.opacity = 0.85 + Math.sin(this.elapsed * 1.5) * 0.12;
  }

  /* ── 대재난 VFX ─────────────────────────────────────────── */
  spawnEffect(type, lat, lon, opts = {}) {
    if (this.effects.length >= VFX_LIMITS.maxActive) this.effects.shift();
    const e = createEffect(type, lat, lon, opts);
    this.effects.push(e);
    try { this._buildEffectObject(e); } catch (err) { /* ignore */ }
    if (e.shake) this.shake = Math.max(this.shake, e.shake);
    if (type === 'lightning') this.flash = 1;
    return e;
  }

  _buildEffectObject(e) {
    const group = new THREE.Group();
    const origin = toVec(e.lat, e.lon, 1.0);
    const n = origin.clone().normalize();
    const quatY = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n);
    const quatZ = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
    const { t1, t2 } = makeBasis(n);
    const obj = { group, type: e.type, nodes: {} };
    const col = VFX_COLORS[e.type] || '#ff9a3c';

    if (e.type === 'meteor' || e.type === 'nuclear') {
      /* 우주에서 불타는 궤적 → 충격파 링 + 화구 */
      const radius = e.radius;
      const startDir = origin.clone().addScaledVector(t1, radius * 2.6).addScaledVector(t2, radius * 1.6).normalize().multiplyScalar(2.5);
      const meteor = new THREE.Mesh(this.shared.markerSphere, new THREE.MeshBasicMaterial({ color: col, toneMapped: false }));
      meteor.scale.setScalar(radius * 0.22);
      group.add(meteor);
      const trailGeo = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, 0)]);
      const trail = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ color: 0xffc46a, transparent: true, opacity: 0.85 }));
      trail.frustumCulled = false;
      group.add(trail);
      /* 충격파 링 */
      const ringMat = new THREE.MeshBasicMaterial({ color: e.type === 'nuclear' ? '#fff2b0' : '#ffb45a', transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false });
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.72, 40), ringMat);
      ring.position.copy(origin.clone().multiplyScalar(1.012));
      ring.quaternion.copy(quatZ);
      ring.visible = false;
      group.add(ring);
      /* 화구 폭발 */
      const fireMat = new THREE.MeshBasicMaterial({ color: e.type === 'nuclear' ? '#fff6d0' : '#ff8a3c', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false });
      const fire = new THREE.Mesh(this.shared.markerSphere, fireMat);
      fire.position.copy(origin.clone().multiplyScalar(1.008));
      fire.visible = false;
      group.add(fire);
      /* 버섯구름(핵) */
      let stem = null; let cap = null;
      if (e.type === 'nuclear') {
        stem = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.14, radius * 0.24, radius * 1.1, 10, 1, true), new THREE.MeshBasicMaterial({ color: '#ffb070', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
        stem.quaternion.copy(quatY);
        stem.visible = false;
        group.add(stem);
        cap = new THREE.Mesh(this.shared.markerSphere, new THREE.MeshBasicMaterial({ color: '#ffe0b0', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
        cap.visible = false;
        group.add(cap);
      }
      obj.nodes = { meteor, trail, startDir, ring, fire, stem, cap };
    } else if (e.type === 'earthquake') {
      const rings = [];
      for (let i = 0; i < 3; i++) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.66, 0.78, 44), new THREE.MeshBasicMaterial({ color: '#e0b070', transparent: true, opacity: 0.8, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
        ring.position.copy(origin.clone().multiplyScalar(1.01));
        ring.quaternion.copy(quatZ);
        group.add(ring);
        rings.push(ring);
      }
      /* 먼지 파티클 */
      const dustCount = 40;
      const arr = new Float32Array(dustCount * 3);
      const seeds = [];
      for (let i = 0; i < dustCount; i++) seeds.push({ ang: Math.random() * Math.PI * 2, rad: Math.random(), h: Math.random() });
      const dustGeo = new THREE.BufferGeometry();
      dustGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({ color: 0xd8b890, size: 0.006, transparent: true, opacity: 0.8, depthWrite: false, sizeAttenuation: true }));
      dust.frustumCulled = false;
      group.add(dust);
      obj.nodes = { rings, dust, dustArr: arr, dustSeeds: seeds, origin, n, t1, t2, radius: e.radius };
    } else if (e.type === 'volcano') {
      const radius = e.radius;
      const pillar = new THREE.Mesh(new THREE.ConeGeometry(radius * 0.22, radius * 1.7, 9, 1, true), new THREE.MeshBasicMaterial({ color: '#ff5a26', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      pillar.position.copy(origin.clone().multiplyScalar(1.01)).addScaledVector(n, radius * 0.85);
      pillar.quaternion.copy(quatY);
      group.add(pillar);
      const glow = new THREE.Mesh(new THREE.CircleGeometry(radius * 0.8, 24), new THREE.MeshBasicMaterial({ color: '#ff7a36', transparent: true, opacity: 0.7, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.position.copy(origin.clone().multiplyScalar(1.009));
      glow.quaternion.copy(quatZ);
      group.add(glow);
      const smokeCount = 36;
      const arr = new Float32Array(smokeCount * 3);
      const seeds = [];
      for (let i = 0; i < smokeCount; i++) seeds.push({ ang: Math.random() * Math.PI * 2, rad: Math.random() * radius * 0.7, speed: 0.4 + Math.random() * 0.6, off: Math.random() });
      const smokeGeo = new THREE.BufferGeometry();
      smokeGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
      const smoke = new THREE.Points(smokeGeo, new THREE.PointsMaterial({ color: 0xff5a3a, size: 0.011, transparent: true, opacity: 0.85, depthWrite: false, sizeAttenuation: true }));
      smoke.frustumCulled = false;
      group.add(smoke);
      obj.nodes = { pillar, glow, smoke, smokeArr: arr, smokeSeeds: seeds, origin, n, t1, t2, radius };
    } else if (e.type === 'lightning') {
      const pts = [];
      const top = origin.clone().multiplyScalar(1.32);
      const bottom = origin.clone().multiplyScalar(1.004);
      const steps = 9;
      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const p = bottom.clone().lerp(top, t);
        if (i > 0 && i < steps) {
          p.addScaledVector(t1, (Math.random() - 0.5) * 0.06).addScaledVector(t2, (Math.random() - 0.5) * 0.06);
        }
        pts.push(p);
      }
      const geo = new THREE.BufferGeometry().setFromPoints(pts);
      const bolt = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0xdcebff, transparent: true, opacity: 1 }));
      bolt.frustumCulled = false;
      group.add(bolt);
      const halo = new THREE.Mesh(this.shared.markerSphere, new THREE.MeshBasicMaterial({ color: 0xcfe4ff, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
      halo.position.copy(origin.clone().multiplyScalar(1.012));
      halo.scale.setScalar(0.018);
      group.add(halo);
      obj.nodes = { bolt, halo };
    } else if (e.type === 'flood' || e.type === 'plague') {
      const color = e.type === 'flood' ? '#4fa8ff' : '#7dff8a';
      const rings = [];
      for (let i = 0; i < 2; i++) {
        const ring = new THREE.Mesh(new THREE.RingGeometry(0.6, 0.74, 44), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
        ring.position.copy(origin.clone().multiplyScalar(1.01));
        ring.quaternion.copy(quatZ);
        group.add(ring);
        rings.push(ring);
      }
      /* 역병: 녹색 안개 구체 확산 */
      let fog = null;
      if (e.type === 'plague') {
        fog = new THREE.Mesh(this.shared.markerSphere, new THREE.MeshBasicMaterial({ color: '#5fd86a', transparent: true, opacity: 0.34, blending: THREE.AdditiveBlending, depthWrite: false }));
        fog.position.copy(origin.clone().multiplyScalar(1.01)).addScaledVector(n, 0.01);
        group.add(fog);
      }
      obj.nodes = { rings, fog };
    } else {
      /* war_strike 등 기본 폭발 */
      const ring = new THREE.Mesh(new THREE.RingGeometry(0.5, 0.72, 36), new THREE.MeshBasicMaterial({ color: col, transparent: true, opacity: 0.9, side: THREE.DoubleSide, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.position.copy(origin.clone().multiplyScalar(1.012));
      ring.quaternion.copy(quatZ);
      group.add(ring);
      obj.nodes = { ring };
    }
    this.effectsGroup.add(group);
    this.effectObjects.set(e.id, obj);
  }

  _updateEffectObjects(dt, simActive) {
    for (const e of this.effects) {
      const obj = this.effectObjects.get(e.id);
      if (!obj) continue;
      const p = effectProgress(e);
      const nodes = obj.nodes;
      const fade = Math.max(0, 1 - p);
      if (e.type === 'meteor' || e.type === 'nuclear') {
        const impactAt = 0.42; /* 낙하 42% 지점에서 충돌 */
        const fallT = Math.min(1, p / impactAt);
        const start = nodes.startDir;
        const target = toVec(e.lat, e.lon, 1.01);
        const pos = start.clone().lerp(target, fallT * fallT);
        nodes.meteor.position.copy(pos);
        if (p < impactAt) {
          nodes.meteor.visible = true;
          nodes.trail.visible = true;
          const tp = nodes.trail.geometry.attributes.position;
          tp.setXYZ(0, pos.x, pos.y, pos.z);
          const dir = pos.clone().sub(start).normalize();
          tp.setXYZ(1, pos.x - dir.x * 0.32, pos.y - dir.y * 0.32, pos.z - dir.z * 0.32);
          tp.needsUpdate = true;
          nodes.trail.material.opacity = 0.85;
        } else {
          nodes.meteor.visible = false;
          nodes.trail.visible = false;
          const ip = (p - impactAt) / (1 - impactAt);
          nodes.ring.visible = true;
          const rs = e.radius * (0.6 + ip * 4.2);
          nodes.ring.scale.setScalar(rs);
          nodes.ring.material.opacity = Math.max(0, (1 - ip) * 0.95);
          nodes.fire.visible = ip < 0.55;
          nodes.fire.scale.setScalar(e.radius * (0.18 + ip * 0.9));
          nodes.fire.material.opacity = Math.max(0, (1 - ip * 1.5));
          if (nodes.stem) {
            nodes.stem.visible = ip < 0.8;
            const h = e.radius * (0.4 + ip * 1.6);
            nodes.stem.scale.set(1, h / (e.radius * 1.1), 1);
            nodes.stem.position.copy(toVec(e.lat, e.lon, 1.012)).addScaledVector(toVec(e.lat, e.lon, 1).normalize(), h * 0.55);
            nodes.stem.material.opacity = Math.max(0, (1 - ip) * 0.9);
          }
          if (nodes.cap) {
            nodes.cap.visible = ip < 0.85;
            nodes.cap.position.copy(toVec(e.lat, e.lon, 1.012)).addScaledVector(toVec(e.lat, e.lon, 1).normalize(), e.radius * (0.4 + ip * 1.6) * 1.1);
            nodes.cap.scale.setScalar(e.radius * (0.3 + ip * 0.9));
            nodes.cap.material.opacity = Math.max(0, (1 - ip) * 0.85);
          }
        }
      } else if (e.type === 'earthquake') {
        for (let i = 0; i < nodes.rings.length; i++) {
          const rp = (p * 1.5 + i * 0.22) % 1;
          const ring = nodes.rings[i];
          ring.scale.setScalar(e.radius * (0.4 + rp * 3.4));
          ring.material.opacity = Math.max(0, (1 - rp) * 0.8 * fade + 0.1);
        }
        /* 먼지 파티클 상승 */
        const arr = nodes.dustArr;
        for (let i = 0; i < nodes.dustSeeds.length; i++) {
          const sd = nodes.dustSeeds[i];
          const h = ((sd.h + p * 1.4) % 1) * e.radius * 1.2;
          const rr = e.radius * 0.25 + sd.rad * e.radius * 0.9 * (0.4 + p);
          const x = nodes.origin.x + nodes.n.x * (0.008 + h) + nodes.t1.x * Math.cos(sd.ang) * rr + nodes.t2.x * Math.sin(sd.ang) * rr;
          const y = nodes.origin.y + nodes.n.y * (0.008 + h) + nodes.t1.y * Math.cos(sd.ang) * rr + nodes.t2.y * Math.sin(sd.ang) * rr;
          const z = nodes.origin.z + nodes.n.z * (0.008 + h) + nodes.t1.z * Math.cos(sd.ang) * rr + nodes.t2.z * Math.sin(sd.ang) * rr;
          arr[i * 3] = x; arr[i * 3 + 1] = y; arr[i * 3 + 2] = z;
        }
        nodes.dust.geometry.attributes.position.needsUpdate = true;
        nodes.dust.material.opacity = 0.8 * fade;
      } else if (e.type === 'volcano') {
        const grow = Math.sin(Math.min(1, p * 1.6) * Math.PI * 0.5);
        nodes.pillar.scale.set(1, 0.3 + grow, 1);
        nodes.pillar.material.opacity = 0.85 * fade;
        nodes.glow.material.opacity = 0.7 * fade;
        const arr = nodes.smokeArr;
        for (let i = 0; i < nodes.smokeSeeds.length; i++) {
          const sd = nodes.smokeSeeds[i];
          const h = ((sd.off + p * sd.speed * 1.4) % 1) * e.radius * 2.2;
          const rr = e.radius * 0.15 + sd.rad * (0.5 + p);
          const x = nodes.origin.x + nodes.n.x * (0.008 + h) + nodes.t1.x * Math.cos(sd.ang) * rr + nodes.t2.x * Math.sin(sd.ang) * rr;
          const y = nodes.origin.y + nodes.n.y * (0.008 + h) + nodes.t1.y * Math.cos(sd.ang) * rr + nodes.t2.y * Math.sin(sd.ang) * rr;
          const z = nodes.origin.z + nodes.n.z * (0.008 + h) + nodes.t1.z * Math.cos(sd.ang) * rr + nodes.t2.z * Math.sin(sd.ang) * rr;
          arr[i * 3] = x; arr[i * 3 + 1] = y; arr[i * 3 + 2] = z;
        }
        nodes.smoke.geometry.attributes.position.needsUpdate = true;
        nodes.smoke.material.opacity = 0.85 * fade;
      } else if (e.type === 'lightning') {
        const flicker = (Math.sin(this.elapsed * 90) > -0.2) ? 1 : 0.25;
        nodes.bolt.material.opacity = fade * flicker;
        nodes.halo.material.opacity = fade * flicker * 0.7;
        nodes.halo.scale.setScalar(0.012 + fade * 0.03);
      } else if (e.type === 'flood' || e.type === 'plague') {
        for (let i = 0; i < nodes.rings.length; i++) {
          const rp = (p * 1.3 + i * 0.4) % 1;
          const ring = nodes.rings[i];
          ring.scale.setScalar(e.radius * (0.3 + rp * 4.2));
          ring.material.opacity = Math.max(0, (1 - rp) * 0.85);
        }
        if (nodes.fog) {
          nodes.fog.scale.setScalar(e.radius * (0.4 + p * 3.0));
          nodes.fog.material.opacity = 0.36 * fade;
        }
      } else if (nodes.ring) {
        nodes.ring.scale.setScalar(e.radius * (0.5 + p * 3.5));
        nodes.ring.material.opacity = 0.9 * fade;
      }
    }
  }

  rebuildBoundary() {
    clearGroup(this.boundaryGroup, { disposeGeometry: true });
    const sel = this.selected;
    if (!sel || sel.kind !== 'country') return;
    const country = findCountry(this.world, sel.id);
    if (!country) return;
    const lat0 = country.center.lat * DEG;
    const lon0 = country.center.lon * DEG;
    const d = Math.min(1.4, (country.territoryRadiusKm || 500) / 6371);
    const pts = [];
    const seg = 72;
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const lat = Math.asin(Math.sin(lat0) * Math.cos(d) + Math.cos(lat0) * Math.sin(d) * Math.cos(a));
      const lon = lon0 + Math.atan2(Math.sin(a) * Math.sin(d) * Math.cos(lat0), Math.cos(d) - Math.sin(lat0) * Math.sin(lat));
      const v = latLonToXYZ(lat / DEG, lon / DEG, 1.004);
      pts.push(v.x, v.y, v.z);
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    const line = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: country.color || '#ffd76a', transparent: true, opacity: 0.9 }));
    this.boundaryGroup.add(line);
  }

  /* ── 선택 ─────────────────────────────────────────────── */
  setSelected(entity) {
    this.selected = entity || null;
    this.updateSelectionRing();
    this.rebuildBoundary();
    this.weatherFocus = null;
  }

  updateSelectionRing() {
    const ring = this.selectionRing;
    if (!ring) return;
    const sel = this.selected;
    if (!sel) { ring.visible = false; return; }
    let lat = null, lon = null;
    if (sel.kind === 'city') { const c = findCity(this.world, sel.id); if (c) { lat = c.lat; lon = c.lon; } }
    else if (sel.kind === 'human') { const h = findHuman(this.world, sel.id); const c = h && findCity(this.world, h.cityId); if (c) { lat = c.lat; lon = c.lon; } }
    else if (sel.kind === 'country') { const c = findCountry(this.world, sel.id); if (c) { lat = c.center.lat; lon = c.center.lon; } }
    else if (sel.kind === 'feature') { const f = (this.world.features || []).find((x) => x.id === sel.id); if (f) { lat = f.lat; lon = f.lon; } }
    else if (sel.kind === 'location') { lat = sel.lat; lon = sel.lon; }
    if (lat === null || lon === null) { ring.visible = false; return; }
    const local = toVec(lat, lon, 1.012);
    ring.position.copy(local);
    ring.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), local.clone().normalize()));
    ring.visible = true;
    ring.userData.lat = lat; ring.userData.lon = lon;
  }

  /* ── 카메라 & 조작 ────────────────────────────────────── */
  setSize(width, height) {
    this.camera.aspect = width / Math.max(1, height);
    this.camera.updateProjectionMatrix();
  }

  orbitBy(dx, dy) {
    this.fly = null;
    this.view.az -= dx * 0.0048;
    this.view.el = Math.max(-1.35, Math.min(1.35, this.view.el + dy * 0.0042));
  }

  zoomBy(factor) {
    this.fly = null;
    const minDist = 1.22 + this.view.target.length();
    this.view.dist = Math.max(minDist, Math.min(7.0, this.view.dist * factor));
  }

  panBy(dx, dy) {
    this.fly = null;
    const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 0);
    const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrix, 1);
    const scale = this.view.dist * 0.0011;
    this.view.target.addScaledVector(right, -dx * scale).addScaledVector(up, dy * scale);
    const maxPan = Math.max(0, this.view.dist - 1.3);
    if (this.view.target.length() > maxPan) this.view.target.setLength(maxPan);
  }

  flyTo(lat, lon, { distance = null } = {}) {
    const local = toVec(lat, lon, 1);
    const spin = this.world.earth.rotation || 0;
    const w = rotateY(local, spin).normalize();
    const az = Math.atan2(w.x, w.z);
    const el = Math.asin(Math.max(-1, Math.min(1, w.y)));
    const dist = distance !== null ? Math.max(1.22, distance) : Math.min(this.view.dist, 2.05);
    this.fly = {
      local: local.clone(), elapsed: 0, duration: 1.05,
      fromAz: this.view.az, fromEl: this.view.el, fromDist: this.view.dist,
      fromTarget: this.view.target.clone(), dist
    };
    let delta = az - this.view.az;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    this.fly.toAz = this.view.az + delta;
    this.fly.toEl = el;
  }

  resetView() {
    this.view.target.set(0, 0, 0);
    this.view.az = 2.62; this.view.el = 0.32; this.view.dist = 3.35;
    this.fly = null;
  }

  updateCamera(dt) {
    const v = this.view;
    if (this.fly) {
      const f = this.fly;
      f.elapsed += dt;
      const t = Math.min(1, f.elapsed / f.duration);
      const ease = t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;
      const spin = this.world.earth.rotation || 0;
      const w = rotateY(f.local, spin).normalize();
      const az = Math.atan2(w.x, w.z);
      const el = Math.asin(Math.max(-1, Math.min(1, w.y)));
      let delta = az - this.view.az;
      while (delta > Math.PI) delta -= Math.PI * 2;
      while (delta < -Math.PI) delta += Math.PI * 2;
      this.view.az += delta * Math.min(1, dt * 6.5) * (0.4 + ease);
      this.view.el += (el - this.view.el) * Math.min(1, dt * 6.5) * (0.4 + ease);
      this.view.dist = v.dist + (f.dist - v.dist) * Math.min(1, dt * 4.5);
      this.view.target.lerp(new THREE.Vector3(0, 0, 0), Math.min(1, dt * 5));
      if (t >= 1) this.fly = null;
    }
    const minDist = 1.22 + v.target.length();
    if (v.dist < minDist) v.dist = minDist;
    const ce = Math.cos(v.el);
    const dir = new THREE.Vector3(ce * Math.sin(v.az), Math.sin(v.el), ce * Math.cos(v.az));
    this.camera.position.copy(v.target).addScaledVector(dir, v.dist);
    /* 대재난/지진 카메라 흔들림 */
    if (this.shake > 0.001) {
      const off = shakeOffset(this.elapsed, this.shake);
      this.camera.position.x += off.x; this.camera.position.y += off.y; this.camera.position.z += off.z;
    }
    this.camera.lookAt(v.target);
    this.camera.updateMatrixWorld();
  }

  pickAt(clientX, clientY) {
    const canvas = this.renderer.domElement;
    const rect = canvas.getBoundingClientRect();
    const px = clientX - rect.left;
    const py = clientY - rect.top;
    const ndc = new THREE.Vector2((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1);
    const raycaster = new THREE.Raycaster();
    raycaster.setFromCamera(ndc, this.camera);
    const sphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0), 1);
    const hitPoint = new THREE.Vector3();
    const hit = raycaster.ray.intersectSphere(sphere, hitPoint);
    if (!hit) return null;
    const local = this.earthGroup.worldToLocal(hitPoint.clone());
    const { lat, lon } = xyzToLatLon(local.x, local.y, local.z);

    this.scene.updateMatrixWorld(true);
    const isTouch = typeof window !== 'undefined' && ('ontouchstart' in window);
    const threshold = isTouch ? 30 : 18;
    let best = null;
    let bestPx = Infinity;
    const consider = (mesh, kind, id) => {
      if (!mesh.visible) return;
      const world = new THREE.Vector3().copy(mesh.userData.local).applyMatrix4(this.earthGroup.matrixWorld);
      const proj = world.clone().project(this.camera);
      if (proj.z > 1) return;
      const sx = (proj.x * 0.5 + 0.5) * rect.width;
      const sy = (-proj.y * 0.5 + 0.5) * rect.height;
      const dpx = Math.hypot(sx - px, sy - py);
      if (dpx < threshold && dpx < bestPx) { bestPx = dpx; best = { kind, id }; }
    };
    for (const m of this.cityMarkers) consider(m, 'city', m.userData.id);
    for (const m of this.humanMarkers) consider(m, 'human', m.userData.id);
    for (const m of this.featureGroup.children) {
      const pickDot = m.children && m.children.length ? m.children[m.children.length - 1] : null;
      if (pickDot && pickDot.userData && pickDot.userData.kind === 'feature') consider(pickDot, 'feature', pickDot.userData.id);
    }
    if (best) {
      const out = { ...best, lat, lon };
      const label = this._labelFor(best.kind, best.id);
      if (label) out.label = label;
      return out;
    }
    return { kind: 'location', lat, lon, label: formatLatLon(lat, lon) };
  }

  _labelFor(kind, id) {
    if (kind === 'city') { const c = findCity(this.world, id); return c ? c.name : null; }
    if (kind === 'human') { const h = findHuman(this.world, id); return h ? h.name : null; }
    if (kind === 'feature') { const f = (this.world.features || []).find((x) => x.id === id); return f ? f.name : null; }
    return null;
  }

  /* ── 태양 / 대기 / 구름 ───────────────────────────────── */
  updateSun() {
    const sunLon = (this.previewSunLon !== null && this.previewSunLon !== undefined)
      ? this.previewSunLon : (this.world.earth.sunLon || 0);
    const dir = toVec(8, sunLon, 1).normalize();
    this.sunDir = new THREE.Vector3(dir.x, dir.y, dir.z);
    this.earthMat.uniforms.sunDir.value.copy(this.sunDir);
    this.cloudMat.uniforms.sunDir.value.copy(this.sunDir);
    this.atmoMat.uniforms.sunDir.value.copy(this.sunDir);
    this.sunLight.position.copy(this.sunDir).multiplyScalar(12);
    this.sunMesh.position.copy(this.sunDir).multiplyScalar(60);
    /* 달은 태양 반대편에 배치 */
    this.moonMesh.position.copy(this.sunDir).multiplyScalar(-34);
  }

  setSelectedWeatherFocus(cityId) {
    this.weatherFocusCityId = cityId;
    this.weatherFocus = null;
  }

  _chooseWeatherFocus() {
    const W = this.world;
    let city = null;
    const sel = this.selected;
    if (this.weatherFocusCityId) city = findCity(W, this.weatherFocusCityId);
    if (!city && sel) {
      if (sel.kind === 'city') city = findCity(W, sel.id);
      else if (sel.kind === 'human') { const h = findHuman(W, sel.id); city = h ? findCity(W, h.cityId) : null; }
      else if (sel.kind === 'country') { const c = findCountry(W, sel.id); city = c ? capitalOf(W, c) : null; }
    }
    if (!city && W.weather.global !== 'clear') {
      city = (W.cities || []).find((c) => getCityWeatherKey(W, c) !== 'clear') || (W.cities || [])[0];
    }
    if (!city) city = (W.cities || []).find((c) => getCityWeatherKey(W, c) !== 'clear') || (W.cities || [])[0];
    if (!city) return null;
    const localKey = getCityWeatherKey(W, city);
    const key = (localKey && localKey !== 'clear') ? localKey : (WEATHER_TYPES[W.weather.global] ? W.weather.global : 'clear');
    return { city, key };
  }

  _updateWeather(dt, simActive) {
    const preset = this.preset;
    if (!this.weatherFocus || this._weatherTimer === undefined || this._weatherTimer <= 0) {
      this.weatherFocus = this._chooseWeatherFocus();
      this._weatherTimer = 0.5;
    } else {
      this._weatherTimer -= dt;
    }
    const focus = this.weatherFocus;
    let key = 'clear';
    let cloudDensity = 0.12;
    let cloudTint = '#ffffff';
    if (focus) {
      key = focus.key;
      const w = weatherTypeOf(key);
      cloudDensity = w.cloudDensity;
      cloudTint = w.cloudTint;
    } else if (WEATHER_TYPES[this.world.weather.global]) {
      const w = weatherTypeOf(this.world.weather.global);
      cloudDensity = w.cloudDensity;
      cloudTint = w.cloudTint;
    }
    this.weatherKey = key;
    const targetOpacity = 0.2 + 0.8 * cloudDensity;
    const mat = this.cloudMat;
    mat.uniforms.opacity.value += (targetOpacity - mat.uniforms.opacity.value) * Math.min(1, dt * 2.2);
    const tintTarget = new THREE.Color(cloudTint);
    mat.uniforms.tint.value.lerp(tintTarget, Math.min(1, dt * 1.6));
    mat.uniforms.flash.value = this.flash;
    if (simActive && (key === 'storm' || key === 'typhoon')) {
      if (Math.random() < dt * (key === 'typhoon' ? 0.5 : 0.35)) this.flash = 1;
    }
    this.flash = Math.max(0, this.flash - dt * 3.2);

    const w = weatherTypeOf(key);
    const activeCount = (key === 'clear' || key === 'drought' || w.particle === 'none' || !focus)
      ? 0
      : Math.floor((key === 'typhoon' ? 300 : 240) * preset.particleScale);

    this.particles.visible = activeCount > 0 && focus !== null;
    if (!this.particles.visible) {
      this.particleGeo.setDrawRange(0, 0);
      return;
    }
    const city = focus.city;
    const center = toVec(city.lat, city.lon, 1.0);
    const n = center.clone().normalize();
    const { t1, t2 } = makeBasis(n);
    if (this.particleState.length < activeCount) {
      while (this.particleState.length < activeCount) {
        this.particleState.push({ ang: Math.random() * Math.PI * 2, rad: Math.sqrt(Math.random()) * 1.0, h: Math.random(), speed: 0.75 + Math.random() * 0.7 });
      }
    }
    const isSnow = key === 'snow';
    const isTyphoon = key === 'typhoon';
    const isStorm = key === 'storm';
    this.particleMat.size = isSnow ? 0.013 : isStorm ? 0.0075 : isTyphoon ? 0.008 : 0.0065;
    this.particleMat.color.set(isSnow ? '#ffffff' : isTyphoon ? '#9fe6ff' : isStorm ? '#a9c8ff' : '#8fc7ff');
    this.particleMat.opacity = isStorm ? 0.7 : 0.9;

    const spread = key === 'typhoon' ? 0.085 : 0.055;
    const height = 0.075;
    for (let i = 0; i < activeCount; i++) {
      const p = this.particleState[i];
      if (simActive) {
        if (isTyphoon) { p.ang += (1.6 + p.rad * 0.8) * dt * p.speed; p.h -= dt * 0.09 * p.speed; }
        else if (isSnow) { p.h -= dt * 0.035 * p.speed; p.ang += dt * 0.25 * p.speed; }
        else { p.h -= dt * (isStorm ? 0.34 : 0.26) * p.speed; }
        if (p.h < 0) { p.h = 1; p.rad = Math.sqrt(Math.random()); }
      }
      const rad = isTyphoon ? spread * (0.35 + p.rad * 0.65) : spread * p.rad;
      const x = center.x + n.x * (0.012 + p.h * height) + t1.x * Math.cos(p.ang) * rad + t2.x * Math.sin(p.ang) * rad;
      const y = center.y + n.y * (0.012 + p.h * height) + t1.y * Math.cos(p.ang) * rad + t2.y * Math.sin(p.ang) * rad;
      const z = center.z + n.z * (0.012 + p.h * height) + t1.z * Math.cos(p.ang) * rad + t2.z * Math.sin(p.ang) * rad;
      this.particlePos[i * 3] = x; this.particlePos[i * 3 + 1] = y; this.particlePos[i * 3 + 2] = z;
    }
    this.particleGeo.attributes.position.needsUpdate = true;
    this.particleGeo.setDrawRange(0, activeCount);
  }

  /* ── 프레임 갱신 ──────────────────────────────────────── */
  update(dt, { simActive = true } = {}) {
    const W = this.world;
    this.elapsed += dt;

    const spin = W.earth.rotation || 0;
    this.earthGroup.rotation.y = spin;
    const cloudExtra = simActive ? (W.clock.totalSeconds || 0) * 0.0000025 : 0;
    this.cloudMesh.rotation.y = spin * 1.06 + cloudExtra + (this._cloudBase || 0.2);

    this.updateSun();
    this.updateCamera(dt);

    const camDist = this.camera.position.length();
    const lod = computeGlobeLOD(camDist);
    if (lod !== this.globeLOD) {
      this.globeLOD = lod;
      if (this.onLOD) this.onLOD(lod);
    }
    const surface = surfaceDetailForDistance(camDist);
    this.surfaceTier = surface.tier;
    void cloudDetailForLOD;

    /* 별/대기 디테일 */
    const starCount = lod === 'low' ? Math.floor(this.preset.starCount * 0.5) : lod === 'medium' ? Math.floor(this.preset.starCount * 0.8) : this.preset.starCount;
    this.starGeo.setDrawRange(0, Math.min(2600, starCount));
    this.starMat.opacity = 0.86 + Math.sin(this.elapsed * 0.7) * 0.06;
    this.atmoMat.uniforms.strength.value = lod === 'low' ? 1.05 : 1.45;
    this.stars.visible = true;

    const camPos = this.camera.position;
    this.earthGroup.updateMatrixWorld(true);
    const worldMat = this.earthGroup.matrixWorld;
    const tmp = new THREE.Vector3();
    const tmpCam = new THREE.Vector3();
    const scaleFactor = Math.max(0.75, Math.min(2.3, camDist / 2.85));
    const faceDot = (localVec) => {
      tmp.copy(localVec).applyMatrix4(worldMat);
      const normal = tmp.clone().normalize();
      tmpCam.copy(camPos).sub(tmp).normalize();
      return normal.dot(tmpCam);
    };
    const markerUpdate = (mesh, baseScale) => {
      tmp.copy(mesh.userData.local).applyMatrix4(worldMat);
      const normal = tmp.clone().normalize();
      tmpCam.copy(camPos).sub(tmp).normalize();
      const dot = normal.dot(tmpCam);
      const vis = markerVisibility(dot);
      mesh.visible = vis !== 'hidden';
      const s = baseScale * scaleFactor * (vis === 'dim' ? 0.72 : 1);
      mesh.scale.setScalar(s);
    };
    for (const m of this.cityMarkers) markerUpdate(m, m.userData.baseScale);

    const showHumans = (W.settings.showHumanMarkers !== false) && lod !== 'low';
    this.humanMarkerGroup.visible = showHumans;
    if (showHumans) for (const m of this.humanMarkers) markerUpdate(m, m.userData.baseScale);

    for (const entry of this.featureMeshes) {
      const pickDot = entry.pickDot;
      tmp.copy(pickDot.userData.local).applyMatrix4(worldMat);
      const normal = tmp.clone().normalize();
      tmpCam.copy(camPos).sub(tmp).normalize();
      pickDot.visible = normal.dot(tmpCam) > LOD.marker.hiddenDot;
    }

    if (this.selectionRing.visible) {
      const pulse = 1 + Math.sin(this.elapsed * 4) * 0.12;
      this.selectionRing.scale.setScalar(pulse * Math.max(0.8, Math.min(1.8, camDist / 2.8)));
      this.selectionRing.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.selectionRing.position.clone().normalize()));
    }

    /* ── 표면 확대 LOD: 지형 → 도시 스카이라인 → 사람/항로 ── */
    const showSurface = W.settings.showSettlementLOD !== false;
    this.terrainGroup.visible = showSurface && surface.terrain && lod !== 'low';
    for (const te of this.terrainEntries) {
      if (!this.terrainGroup.visible) { te.group.visible = false; continue; }
      te.group.visible = faceDot(te.local) > -0.05;
      te.group.scale.setScalar(surface.terrainScale);
    }
    for (const entry of this.settlementEntries) {
      if (!showSurface || !surface.cities || lod === 'low') { entry.group.visible = false; entry.lod = 'far'; continue; }
      const dot = faceDot(entry.local);
      if (dot < -0.04) { entry.group.visible = false; entry.lod = 'far'; continue; }
      entry.group.visible = true;
      entry.lod = surface.tier >= 3 ? 'high' : 'medium';
      entry.group.scale.setScalar(surface.cityScale);
      /* 밤/낮에 따른 창문 불빛 */
      if (entry.lights) {
        tmp.copy(entry.local).applyMatrix4(worldMat);
        const normal = tmp.clone().normalize();
        const ndl = normal.dot(this.sunDir || new THREE.Vector3(1, 0, 0));
        entry.lights.visible = ndl < 0.08;
      }
    }
    /* 사람 인스턴스 */
    if (this._peopleMesh) {
      this._peopleMesh.visible = showSurface && surface.people && lod !== 'low';
      if (this._peopleMesh.visible) this._updatePeople(dt, simActive);
    }
    /* 항로 불빛 */
    if (this._routePoints) {
      this._routePoints.visible = showSurface && surface.routes && lod !== 'low';
      if (this._routePoints.visible) this._updateRoutes(dt, simActive);
    }

    /* 전쟁 시각화 (전쟁 상태가 바뀌면 재구축) */
    this._warCheckTimer = (this._warCheckTimer || 0) - dt;
    if (this._warCheckTimer <= 0) {
      this._warCheckTimer = 0.8;
      this.rebuildWarVisuals();
    }
    this.warGroup.visible = true;
    this._updateWarVisuals(dt, simActive);

    /* 대재난 VFX */
    if (this.effects.length) {
      const adv = advanceEffects(this.effects, dt);
      for (const e of this.effects) {
        if (!adv.active.includes(e)) {
          const obj = this.effectObjects.get(e.id);
          if (obj) {
            this.effectsGroup.remove(obj.group);
            const shared = this._sharedGeoSet();
            obj.group.traverse((o) => {
              if (o.geometry && !shared.has(o.geometry)) { try { o.geometry.dispose(); } catch (err) { /* ignore */ } }
              if (o.material) {
                const mats = Array.isArray(o.material) ? o.material : [o.material];
                for (const m of mats) if (m && !(m.userData && m.userData.shared)) { try { m.dispose(); } catch (err) { /* ignore */ } }
              }
            });
            this.effectObjects.delete(e.id);
          }
        }
      }
      this.effects = adv.active;
      this.shake = Math.max(this.shake, adv.shake);
      this._updateEffectObjects(dt, simActive);
    } else {
      this.shake = Math.max(0, this.shake - dt * 1.6);
    }
    this._updatePowersVfx(dt);
    void tmpCam;

    this._updateWeather(dt, simActive);
    return { lod, camDist, weatherKey: this.weatherKey, surfaceTier: surface.tier };
  }

  getFlash() { return this.flash; }
  getLOD() { return this.globeLOD; }

  getLODSummary() {
    const nearSettlements = this.settlementEntries.filter((e) => e.lod === 'high').length;
    const midSettlements = this.settlementEntries.filter((e) => e.lod === 'medium').length;
    return { globe: this.globeLOD, nearSettlements, midSettlements, weatherKey: this.weatherKey, surfaceTier: this.surfaceTier, activeEffects: this.effects.length, wars: this.warEntries.length };
  }

  dispose() {
    try {
      disposeObject(this.earthMesh);
      disposeObject(this.cloudMesh);
      disposeObject(this.atmoMesh);
      clearGroup(this.featureGroup, { disposeGeometry: true });
      clearGroup(this.boundaryGroup, { disposeGeometry: true });
      clearGroup(this.powersGroup, { disposeGeometry: false });
      this.dayTex.dispose(); this.nightTex.dispose(); this.cloudTex.dispose(); this.bumpTex.dispose();
      this.earthGeo.dispose(); this.cloudGeo.dispose(); this.atmoGeo.dispose();
      this.starGeo.dispose(); this.starMat.dispose(); this.particleGeo.dispose(); this.particleMat.dispose();
      this.sunMesh.geometry.dispose(); this.sunMesh.material.dispose();
      this.moonMesh.geometry.dispose(); this.moonMesh.material.dispose();
      for (const g of Object.values(this.shared)) {
        if (g && g.dispose) g.dispose();
        else if (g && g instanceof Map) for (const m of g.values()) m.dispose();
      }
      this.selectionRing.material.dispose();
    } catch (e) { /* ignore */ }
  }
}
