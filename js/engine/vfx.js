/*
 * v2.0.0 — 대재난 VFX · 전쟁 아크 상태 (순수 모듈: Three.js / DOM 없음 → 단위 테스트 대상)
 *  - createEffect / advanceEffects: 재난 이펙트 수명·카메라 흔들림 계산
 *  - slerpLatLon / warArcPoints: 두 좌표(국가 중심) 사이 대원 아크(미사일 궤적) 보간
 *  - warCasualtyNumber: 전쟁 피해 수치(사상자 합계)
 * earthScene.js 가 이 상태를 받아 실제 3D 메시(운석·충격파 링·용암 기둥·번개·전쟁 아크)로 그립니다.
 */
import { VFX_LIMITS } from '../config/constants.js';
import { latLonToXYZ, xyzToLatLon } from '../sim/geo.js';

export const EFFECT_TYPES = ['meteor', 'earthquake', 'volcano', 'lightning', 'flood', 'plague', 'nuclear', 'war_strike'];

export const DISASTER_VFX_DEFAULTS = {
  meteor:     { life: 2.6, shake: 1.0,  radius: 0.060, color: '#ff9a3c' },
  earthquake: { life: 3.0, shake: 0.75, radius: 0.090, color: '#d8a35c' },
  volcano:    { life: 3.6, shake: 0.45, radius: 0.085, color: '#ff5a26' },
  lightning:  { life: 0.9, shake: 0.30, radius: 0.040, color: '#bcd6ff' },
  flood:      { life: 3.2, shake: 0.15, radius: 0.100, color: '#4fa8ff' },
  plague:     { life: 3.8, shake: 0.10, radius: 0.110, color: '#7dff8a' },
  nuclear:    { life: 3.8, shake: 1.0,  radius: 0.085, color: '#fff2b0' },
  war_strike: { life: 1.4, shake: 0.25, radius: 0.050, color: '#ff6b4a' }
};

export const VFX_COLORS = {
  meteor: '#ff9a3c', earthquake: '#e0b070', volcano: '#ff5a26', lightning: '#dcebff',
  flood: '#4fa8ff', plague: '#7dff8a', nuclear: '#fff2b0', war_strike: '#ff6b4a'
};

let _nextId = 1;

export function resetEffectIds() { _nextId = 1; }

export function createEffect(type, lat, lon, opts = {}) {
  const spec = DISASTER_VFX_DEFAULTS[type] || DISASTER_VFX_DEFAULTS.meteor;
  return {
    id: opts.id || (_nextId++),
    type: DISASTER_VFX_DEFAULTS[type] ? type : 'meteor',
    lat: Number(lat) || 0,
    lon: Number(lon) || 0,
    age: 0,
    life: opts.life !== undefined ? opts.life : spec.life,
    radius: opts.radius !== undefined ? opts.radius : spec.radius,
    shake: opts.shake !== undefined ? opts.shake : spec.shake,
    color: spec.color,
    strength: opts.strength !== undefined ? opts.strength : 1,
    cityId: opts.cityId || null,
    countryId: opts.countryId || null,
    meta: opts.meta || null
  };
}

/* 이펙트 목록 전진 → 살아있는 것만 남기고 카메라 흔들림 강도(0..1) 반환 */
export function advanceEffects(effects, dt) {
  const active = [];
  let shake = 0;
  for (const e of effects) {
    e.age += dt;
    if (e.age < e.life) {
      active.push(e);
      const k = 1 - e.age / e.life;
      shake = Math.max(shake, e.shake * k * k);
    }
  }
  return { active, shake, expired: effects.length - active.length };
}

export function effectProgress(e) {
  if (!e || !(e.life > 0)) return 1;
  return Math.max(0, Math.min(1, e.age / e.life));
}

/* 구면 선형 보간 (lat/lon → lat/lon) */
export function slerpLatLon(a, b, t) {
  const va = latLonToXYZ(a.lat, a.lon, 1);
  const vb = latLonToXYZ(b.lat, b.lon, 1);
  const dot = Math.max(-1, Math.min(1, va.x * vb.x + va.y * vb.y + va.z * vb.z));
  const omega = Math.acos(dot);
  if (omega < 1e-6) return { lat: a.lat, lon: a.lon };
  const s1 = Math.sin((1 - t) * omega) / Math.sin(omega);
  const s2 = Math.sin(t * omega) / Math.sin(omega);
  const x = va.x * s1 + vb.x * s2;
  const y = va.y * s1 + vb.y * s2;
  const z = va.z * s1 + vb.z * s2;
  return xyzToLatLon(x, y, z);
}

/* 전쟁 아크: A → B 대원 경로 위 t(0..1) 지점의 {lat, lon, alt} (alt = 고도 가산) */
export function warArcPoint(a, b, t, { altitude = VFX_LIMITS.warArcAltitude } = {}) {
  const p = slerpLatLon(a, b, Math.max(0, Math.min(1, t)));
  const arc = Math.sin(Math.max(0, Math.min(1, t)) * Math.PI);
  return { lat: p.lat, lon: p.lon, alt: altitude * arc };
}

/* 전쟁 아크 폴리라인 샘플 배열 */
export function warArcPoints(a, b, segments = VFX_LIMITS.warArcSegments, opts = {}) {
  const n = Math.max(2, segments | 0);
  const out = [];
  for (let i = 0; i <= n; i++) out.push(warArcPoint(a, b, i / n, opts));
  return out;
}

/* 전쟁 피해 수치: 양국 누적 사상자 합계 */
export function warCasualtyNumber(rel) {
  if (!rel || !rel.war) return 0;
  return Math.max(0, Math.round((rel.war.casualtiesA || 0) + (rel.war.casualtiesB || 0)));
}

/* 발사체 위치(왕복 t): 시간 경과로 0→1 반복 */
export function projectileT(elapsed, speed = 0.45) {
  const t = (elapsed * speed) % 1;
  return t < 0 ? t + 1 : t;
}

/* 카메라 흔들림 오프셋 (deterministic pseudo-random) */
export function shakeOffset(t, strength) {
  if (!(strength > 0)) return { x: 0, y: 0, z: 0 };
  const s = strength * 0.02;
  return {
    x: Math.sin(t * 61.7) * s,
    y: Math.sin(t * 47.3 + 1.7) * s,
    z: Math.sin(t * 53.9 + 0.6) * s
  };
}

/* 재난 파급 반경(단위 구 반지름) — VFX 메시 크기 계산용 */
export function effectRadiusMeters(e) {
  if (!e) return 0;
  return e.radius * 6371 * 1000;
}
