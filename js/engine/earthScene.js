/*
 * PHASE 1 — 3D 실시간 지구 씬 (Three.js r169 WebGL2)
 *  - 절차적 지구 텍스처(실제 위경도 대륙 윤곽 + 생물군계) / 낮·밤 셰이더 + 도시 야간 조명
 *  - 독립 회전 구름 레이어 / 대기 산란(Fresnel Rim) / 스타필드 / 태양광
 *  - 도시·주요 인물·창조 지형 마커 (후면 컬링 + 거리 기반 LOD)
 *  - 거리 기반 정착지·인간 오브젝트 LOD (고/중/숨김)
 *  - 날씨 레이어(구름 밀도·색조·강수/눈/태풍 파티클·번개)
 *  - 카메라 orbit/pinch/pan & fly-to, 구면 피킹
 *  - WebGL 자원 dispose 헬퍼로 정리
 */
import * as THREE from '../vendor/three.js';
import {
  WEATHER_TYPES, LOD, LIMITS, DATA_NOTICES
} from '../config/constants.js';
import { latLonToXYZ, xyzToLatLon, formatLatLon } from '../sim/geo.js';
import { getCityWeatherKey, weatherTypeOf, cityTemperature } from '../sim/climate.js';
import { findCity, findHuman, findCountry } from '../sim/humans.js';
import { capitalOf } from '../sim/civilization.js';
import {
  computeGlobeLOD, computeObjectLOD, markerVisibility, cloudDetailForLOD
} from './lod.js';
import { buildEarthTextures, makeEarthTexture } from './earthTexture.js';
import { clearGroup, disposeObject } from './disposal.js';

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
}
`;

const EARTH_FRAG = /* glsl */`
uniform sampler2D dayMap;
uniform sampler2D nightMap;
uniform vec3 sunDir;
varying vec2 vUv;
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
void main() {
  vec3 n = normalize(vWorldNormal);
  vec3 s = normalize(sunDir);
  float ndl = dot(n, s);
  float dayMix = smoothstep(-0.16, 0.22, ndl);
  float diffuse = clamp(ndl * 1.1 + 0.06, 0.0, 1.0);
  vec3 dayCol = texture2D(dayMap, vUv).rgb;
  vec3 nightCol = texture2D(nightMap, vUv).rgb;
  vec3 col = dayCol * (0.055 + 1.05 * diffuse * dayMix);
  col += nightCol * (1.0 - dayMix) * 1.45;
  /* 종단선(일출·일몰) 따뜻한 산란 */
  float term = smoothstep(-0.14, 0.04, ndl) * (1.0 - smoothstep(0.04, 0.32, ndl));
  col += vec3(0.55, 0.24, 0.08) * term * 0.45 * (0.3 + length(dayCol));
  /* 대기 림 */
  vec3 viewDir = normalize(cameraPosition - vWorldPos);
  float fres = pow(1.0 - max(dot(viewDir, n), 0.0), 3.0);
  col += vec3(0.14, 0.32, 0.72) * fres * (0.3 + dayMix * 0.8);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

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
}
`;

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
  float a = texture2D(cloudMap, vUv).a * opacity;
  if (a < 0.004) discard;
  vec3 n = normalize(vWorldNormal);
  float ndl = dot(n, normalize(sunDir));
  float dayMix = smoothstep(-0.2, 0.25, ndl);
  vec3 c = tint * (0.10 + 0.95 * dayMix) + vec3(0.85, 0.9, 1.0) * flash * 0.6;
  gl_FragColor = vec4(c, a * (0.25 + 0.75 * dayMix));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const ATMO_VERT = /* glsl */`
varying vec3 vWorldNormal;
varying vec3 vWorldPos;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vWorldPos = wp.xyz;
  vWorldNormal = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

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
}
`;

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

/* 위경도 → THREE.Vector3 (geo.latLonToXYZ 는 순수 객체를 반환하므로 변환) */
function toVec(lat, lon, r = 1) {
  const p = latLonToXYZ(lat, lon, r);
  return new THREE.Vector3(p.x, p.y, p.z);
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

    /* 카메라 상태 (지구 중심 기준 궤도 + 팬 타깃) — 기본 시점: 아시아·인도양 방면 */
    this.view = {
      az: 2.62, el: 0.32, dist: 3.35,
      target: new THREE.Vector3(0, 0, 0)
    };
    this.fly = null;
    this.dragging = false;

    this.selected = null;
    this.globeLOD = 'medium';
    this.flash = 0;
    this.weatherFocusCityId = null;
    this.elapsed = 0;
    this.cloudExtra = 0;

    /* 공유 지오메트리/머티리얼 */
    this.shared = {
      markerSphere: new THREE.SphereGeometry(1, 10, 8),
      humanSphere: new THREE.SphereGeometry(1, 8, 6),
      box: new THREE.BoxGeometry(1, 1, 1),
      cylinder: new THREE.CylinderGeometry(0.5, 0.6, 1, 7),
      cone: new THREE.ConeGeometry(1, 1, 7),
      ring: new THREE.RingGeometry(0.020, 0.030, 28),
      materials: new Map()
    };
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

  /* ── 씬 구성 (1회) ─────────────────────────────────────── */
  _buildScene() {
    const W = this.world;
    /* 텍스처: 화질 등급에 따라 2048×1024 / 1024×512 */
    const tex = buildEarthTextures({
      textureSize: this.preset.textureSize,
      cloudSize: this.preset.cloudSize,
      seed: this.seed
    });
    this.textureInfo = { size: tex.textureSize, cloudWidth: tex.cloudWidth, origin: 'procedural-from-real-outlines' };
    this.dayTex = makeEarthTexture(tex.dayCanvas, { srgb: true });
    this.nightTex = makeEarthTexture(tex.nightCanvas, { srgb: true });
    this.cloudTex = makeEarthTexture(tex.cloudCanvas, { srgb: true });
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy ? this.renderer.capabilities.getMaxAnisotropy() : 4;
    this.dayTex.anisotropy = Math.min(8, maxAniso);
    this.nightTex.anisotropy = Math.min(4, maxAniso);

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

    /* 태양 (광원 + 먼 발광 구체) */
    this.sunLight = new THREE.DirectionalLight(0xfff2d8, 1.5);
    this.scene.add(this.sunLight);
    this.ambient = new THREE.AmbientLight(0x6f86b8, 0.32);
    this.scene.add(this.ambient);
    this.sunMesh = new THREE.Mesh(
      new THREE.SphereGeometry(1.6, 16, 10),
      new THREE.MeshBasicMaterial({ color: 0xffe9b0, toneMapped: false })
    );
    this.scene.add(this.sunMesh);

    /* 지구 그룹 (자전) */
    this.earthGroup = new THREE.Group();
    this.scene.add(this.earthGroup);

    const sphereHi = this.preset.key === 'low' ? [64, 40] : [112, 72];
    this.earthGeo = new THREE.SphereGeometry(1, sphereHi[0], sphereHi[1]);
    this.earthMat = new THREE.ShaderMaterial({
      vertexShader: EARTH_VERT, fragmentShader: EARTH_FRAG,
      uniforms: {
        dayMap: { value: this.dayTex },
        nightMap: { value: this.nightTex },
        sunDir: { value: new THREE.Vector3(1, 0, 0) }
      }
    });
    this.earthMesh = new THREE.Mesh(this.earthGeo, this.earthMat);
    this.earthMesh.raycast = () => {}; // 피킹은 해석적 구로 처리
    this.earthGroup.add(this.earthMesh);

    /* 구름 레이어 (지구와 독립 회전) */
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
        strength: { value: 1.35 }
      }
    });
    this.atmoMesh = new THREE.Mesh(this.atmoGeo, this.atmoMat);
    this.atmoMesh.raycast = () => {};
    this.scene.add(this.atmoMesh);

    /* 마커/지형/정착지 그룹 (지구와 함께 회전) */
    this.markerGroup = new THREE.Group();
    this.humanMarkerGroup = new THREE.Group();
    this.featureGroup = new THREE.Group();
    this.settlementGroup = new THREE.Group();
    this.boundaryGroup = new THREE.Group();
    this.weatherGroup = new THREE.Group();
    this.earthGroup.add(this.markerGroup, this.humanMarkerGroup, this.featureGroup, this.settlementGroup, this.boundaryGroup, this.weatherGroup);

    /* 선택 링 */
    this.selectionRing = new THREE.Mesh(
      this.shared.ring,
      new THREE.MeshBasicMaterial({ color: 0xffe18a, side: THREE.DoubleSide, transparent: true, opacity: 0.95 })
    );
    this.selectionRing.visible = false;
    this.earthGroup.add(this.selectionRing);

    /* 날씨 파티클 (최대 420개) */
    this.maxParticles = 420;
    this.particleGeo = new THREE.BufferGeometry();
    this.particlePos = new Float32Array(this.maxParticles * 3);
    this.particleGeo.setAttribute('position', new THREE.BufferAttribute(this.particlePos, 3));
    this.particleGeo.setDrawRange(0, 0);
    this.particleMat = new THREE.PointsMaterial({
      color: 0x9fd0ff, size: 0.007, transparent: true, opacity: 0.85, depthWrite: false, sizeAttenuation: true
    });
    this.particles = new THREE.Points(this.particleGeo, this.particleMat);
    this.particles.frustumCulled = false;
    this.particles.visible = false;
    this.weatherGroup.add(this.particles);
    this.particleState = [];
    this.weatherKey = 'clear';
    this.weatherFocus = null;

    /* 마커 목록 */
    this.cityMarkers = [];
    this.humanMarkers = [];
    this.featureMeshes = [];
    this.settlementEntries = [];
  }

  /* ── 월드 → 씬 동기화 ─────────────────────────────────── */
  setWorld(world) {
    this.world = world;
    this.selected = null;
    this.weatherFocusCityId = null;
    this.weatherFocus = null;
    this.previewSunLon = null;
    this.selectionRing.visible = false;
    this.syncFromWorld();
    this.updateSun();
  }

  syncFromWorld() {
    this.rebuildCityMarkers();
    this.rebuildFeatureObjects();
    this.rebuildHumanMarkers();
    this.rebuildSettlements();
    this.rebuildBoundary();
    this.updateSelectionRing();
    this.updateSun();
    this.weatherFocus = null;
  }

  rebuildCityMarkers() {
    removeChildren(this.markerGroup);
    this.cityMarkers = [];
    const cities = this.world.cities || [];
    for (const city of cities) {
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
    const humans = (this.world.humans || []).filter((h) => h.alive && h.cityId);
    /* 지도자 → 유명도 → 나이 순으로 상위 N명만 지구본 마커로 표시 (LOD) */
    humans.sort((a, b) => (b.fame + (b.isLeader ? 80 : 0) + b.age * 0.2) - (a.fame + (a.isLeader ? 80 : 0) + a.age * 0.2));
    const limit = LOD.humanMarkerLimit;
    for (let i = 0; i < Math.min(limit, humans.length); i++) {
      const h = humans[i];
      const city = findCity(this.world, h.cityId);
      if (!city) continue;
      const base = toVec(city.lat, city.lon, 1.012);
      const n = base.clone().normalize();
      const { t1, t2 } = makeBasis(n);
      const ang = (i / Math.min(limit, humans.length)) * Math.PI * 2;
      const local = base.clone().addScaledVector(t1, Math.cos(ang) * 0.018).addScaledVector(t2, Math.sin(ang) * 0.018);
      const mat = this._mat(h.isLeader ? '#7fd1ff' : '#9be7a5');
      const mesh = new THREE.Mesh(this.shared.humanSphere, mat);
      mesh.position.copy(local);
      mesh.scale.setScalar(0.0072);
      mesh.userData = { kind: 'human', id: h.id, local, baseScale: 0.0072 };
      this.humanMarkerGroup.add(mesh);
      this.humanMarkers.push(mesh);
    }
  }

  rebuildFeatureObjects() {
    clearGroup(this.featureGroup, { disposeGeometry: true });
    this.featureMeshes = [];
    const features = this.world.features || [];
    for (const f of features) {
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
          const cone = new THREE.Mesh(this.shared.cone, this._mat(i % 2 ? '#8a7f72' : '#a89a86'));
          cone.position.copy(p); cone.quaternion.copy(quat);
          cone.scale.set(h * 0.9, h * 1.5, h * 0.9);
          group.add(cone);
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
        const mesh = new THREE.Mesh(tube, new THREE.MeshBasicMaterial({ color: '#4fb3ff' }));
        group.add(mesh);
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
      /* 마커 (피킹용) */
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

  rebuildSettlements() {
    removeChildren(this.settlementGroup);
    this.settlementEntries = [];
    if (this.world.settings && this.world.settings.showSettlementLOD === false) return;
    const cities = this.world.cities || [];
    for (const city of cities) {
      const local = toVec(city.lat, city.lon, 1.002);
      const n = local.clone().normalize();
      const { t1, t2 } = makeBasis(n);
      const group = new THREE.Group();
      group.position.copy(local);
      group.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), n));
      const buildings = new THREE.Group();
      const humans = new THREE.Group();
      const bCount = Math.min(6, Math.max(2, Math.round((city.buildingCount || 4) / 3)));
      const country = city.countryId ? findCountry(this.world, city.countryId) : null;
      const colorA = country ? country.color : '#b8bcc8';
      for (let i = 0; i < bCount; i++) {
        const box = new THREE.Mesh(this.shared.box, this._mat(i % 2 ? '#9aa7bd' : colorA));
        const ang = (i / bCount) * Math.PI * 2;
        const rr = 0.010 + (i % 3) * 0.004;
        box.position.set(Math.cos(ang) * rr, 0.004 + (i % 3) * 0.003, Math.sin(ang) * rr);
        box.scale.set(0.0045, 0.008 + (i % 3) * 0.004, 0.0045);
        buildings.add(box);
      }
      for (let i = 0; i < 3; i++) {
        const body = new THREE.Mesh(this.shared.cylinder, this._mat(i === 0 ? '#ffd76a' : '#9be7a5'));
        const ang = (i / 3) * Math.PI * 2 + 0.7;
        body.position.set(Math.cos(ang) * 0.018, 0.0045, Math.sin(ang) * 0.018);
        body.scale.set(0.0026, 0.006, 0.0026);
        humans.add(body);
      }
      group.add(buildings, humans);
      group.visible = false;
      this.settlementGroup.add(group);
      this.settlementEntries.push({ cityId: city.id, local, group, buildings, humans, lod: 'far' });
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
    if (sel.kind === 'city') {
      const c = findCity(this.world, sel.id);
      if (c) { lat = c.lat; lon = c.lon; }
    } else if (sel.kind === 'human') {
      const h = findHuman(this.world, sel.id);
      const c = h && findCity(this.world, h.cityId);
      if (c) { lat = c.lat; lon = c.lon; }
    } else if (sel.kind === 'country') {
      const c = findCountry(this.world, sel.id);
      if (c) { lat = c.center.lat; lon = c.center.lon; }
    } else if (sel.kind === 'feature') {
      const f = (this.world.features || []).find((x) => x.id === sel.id);
      if (f) { lat = f.lat; lon = f.lon; }
    } else if (sel.kind === 'location') {
      lat = sel.lat; lon = sel.lon;
    }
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
      local: local.clone(),
      elapsed: 0,
      duration: 1.05,
      fromAz: this.view.az, fromEl: this.view.el, fromDist: this.view.dist,
      fromTarget: this.view.target.clone(),
      dist
    };
    /* az 최단 경로 보정 */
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
      /* 지구가 자전 중이어도 목표 지점을 계속 추적 */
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
    this.camera.lookAt(v.target);
    this.camera.updateMatrixWorld();
  }

  /* 화면 좌표 → 마커 또는 지표 위치 */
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

    /* 마커(도시·인간·지형) 우선 선택: 화면 픽셀 거리 비교 */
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
      if (pickDot && pickDot.userData && pickDot.userData.kind === 'feature') {
        consider(pickDot, 'feature', pickDot.userData.id);
      }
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
      else if (sel.kind === 'location') city = null;
    }
    if (!city && W.weather.global !== 'clear') {
      city = (W.cities || []).find((c) => getCityWeatherKey(W, c) !== 'clear') || (W.cities || [])[0];
    }
    if (!city) {
      city = (W.cities || []).find((c) => getCityWeatherKey(W, c) !== 'clear') || (W.cities || [])[0];
    }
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
    /* 구름 밀도/색조 보간 */
    const targetOpacity = 0.2 + 0.8 * cloudDensity;
    const mat = this.cloudMat;
    mat.uniforms.opacity.value += (targetOpacity - mat.uniforms.opacity.value) * Math.min(1, dt * 2.2);
    const tintTarget = new THREE.Color(cloudTint);
    mat.uniforms.tint.value.lerp(tintTarget, Math.min(1, dt * 1.6));
    mat.uniforms.flash.value = this.flash;
    /* 번개 */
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
        this.particleState.push({
          ang: Math.random() * Math.PI * 2,
          rad: Math.sqrt(Math.random()) * 1.0,
          h: Math.random(),
          speed: 0.75 + Math.random() * 0.7
        });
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
        if (isTyphoon) {
          p.ang += (1.6 + p.rad * 0.8) * dt * p.speed;
          p.h -= dt * 0.09 * p.speed;
        } else if (isSnow) {
          p.h -= dt * 0.035 * p.speed;
          p.ang += dt * 0.25 * p.speed;
        } else {
          p.h -= dt * (isStorm ? 0.34 : 0.26) * p.speed;
        }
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

    /* 자전 & 구름 독립 회전 */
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
    const detail = cloudDetailForLOD(lod);

    /* 별/대기 디테일 */
    const starCount = lod === 'low' ? Math.floor(this.preset.starCount * 0.5) : lod === 'medium' ? Math.floor(this.preset.starCount * 0.8) : this.preset.starCount;
    this.starGeo.setDrawRange(0, Math.min(2600, starCount));
    this.starMat.opacity = 0.86 + Math.sin(this.elapsed * 0.7) * 0.06;
    this.atmoMat.uniforms.strength.value = lod === 'low' ? 1.0 : 1.35;
    this.stars.visible = true;

    /* 마커 후면 컬링 + 거리 LOD */
    const camPos = this.camera.position;
    const worldMat = this.earthGroup.matrixWorld;
    this.earthGroup.updateMatrixWorld(true);
    const tmp = new THREE.Vector3();
    const tmpCam = new THREE.Vector3();
    const scaleFactor = Math.max(0.75, Math.min(2.3, camDist / 2.85));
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

    /* 주요 인물 마커: 설정 + LOD(저해상도에선 숨김) */
    const showHumans = (W.settings.showHumanMarkers !== false) && lod !== 'low';
    this.humanMarkerGroup.visible = showHumans;
    if (showHumans) for (const m of this.humanMarkers) markerUpdate(m, m.userData.baseScale);

    /* 지형 피킹 마커 표시 */
    for (const entry of this.featureMeshes) {
      const pickDot = entry.pickDot;
      tmp.copy(pickDot.userData.local).applyMatrix4(worldMat);
      const normal = tmp.clone().normalize();
      tmpCam.copy(camPos).sub(tmp).normalize();
      pickDot.visible = normal.dot(tmpCam) > LOD.marker.hiddenDot;
    }

    /* 선택 링 펄스 */
    if (this.selectionRing.visible) {
      const pulse = 1 + Math.sin(this.elapsed * 4) * 0.12;
      this.selectionRing.scale.setScalar(pulse * Math.max(0.8, Math.min(1.8, camDist / 2.8)));
      this.selectionRing.quaternion.copy(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), this.selectionRing.position.clone().normalize()));
    }

    /* 정착지·인간 오브젝트 LOD (고/중/숨김) */
    const allowSettle = lod !== 'low' && (W.settings.showSettlementLOD !== false);
    for (const entry of this.settlementEntries) {
      if (!allowSettle) { entry.group.visible = false; entry.lod = 'far'; continue; }
      tmp.copy(entry.local).applyMatrix4(worldMat);
      const distToObj = camPos.distanceTo(tmp);
      const olod = computeObjectLOD(distToObj);
      entry.lod = olod;
      if (olod === 'far') {
        entry.group.visible = false;
      } else {
        entry.group.visible = true;
        entry.buildings.visible = true;
        entry.humans.visible = olod === 'high' && W.settings.showHumanMarkers !== false;
        /* 근접 시 확대해 손에 잡히듯 보이도록 스케일 보정 */
        const s = olod === 'high' ? 1.25 : 0.9;
        entry.group.scale.setScalar(s);
      }
    }

    this._updateWeather(dt, simActive);
    return { lod, camDist, weatherKey: this.weatherKey };
  }

  getFlash() {
    return this.flash;
  }

  getLOD() {
    return this.globeLOD;
  }

  getLODSummary() {
    const nearSettlements = this.settlementEntries.filter((e) => e.lod === 'high').length;
    const midSettlements = this.settlementEntries.filter((e) => e.lod === 'medium').length;
    return { globe: this.globeLOD, nearSettlements, midSettlements, weatherKey: this.weatherKey };
  }

  dispose() {
    try {
      disposeObject(this.earthMesh);
      disposeObject(this.cloudMesh);
      disposeObject(this.atmoMesh);
      clearGroup(this.featureGroup, { disposeGeometry: true });
      clearGroup(this.boundaryGroup, { disposeGeometry: true });
      this.dayTex.dispose(); this.nightTex.dispose(); this.cloudTex.dispose();
      this.earthGeo.dispose(); this.cloudGeo.dispose(); this.atmoGeo.dispose();
      this.starGeo.dispose(); this.starMat.dispose(); this.particleGeo.dispose(); this.particleMat.dispose();
      this.sunMesh.geometry.dispose(); this.sunMesh.material.dispose();
      for (const g of Object.values(this.shared)) {
        if (g && g.dispose) g.dispose();
        else if (g && g instanceof Map) for (const m of g.values()) m.dispose();
      }
      this.selectionRing.material.dispose();
    } catch (e) { /* ignore */ }
  }
}

export { DATA_NOTICES };
