/*
 * 위도·경도 ↔ 3D 구면 좌표 변환 (Three.js 없이 순수 함수로 동작 — 단위 테스트 대상)
 *
 * 구면 매핑 규약 (Three.js SphereGeometry 기본 UV와 일치):
 *   texture u = (lon + 180) / 360  (u=0 → 경도 -180°, u=1 → +180°)
 *   texture v = (90 - lat) / 180   (v=0 → 북극 +90°, v=1 → 남극 -90°)
 *   x = cos(lat) * cos(lon),  y = sin(lat),  z = -cos(lat) * sin(lon)
 * 따라서 경도 0°는 +X, 동경 90°는 -Z, 북극은 +Y 방향입니다.
 */

export const DEG2RAD = Math.PI / 180;
export const RAD2DEG = 180 / Math.PI;

export function latLonToXYZ(lat, lon, radius = 1) {
  const latR = lat * DEG2RAD;
  const lonR = lon * DEG2RAD;
  const cosLat = Math.cos(latR);
  return {
    x: radius * cosLat * Math.cos(lonR),
    y: radius * Math.sin(latR),
    z: -radius * cosLat * Math.sin(lonR)
  };
}

export function xyzToLatLon(x, y, z) {
  const len = Math.sqrt(x * x + y * y + z * z) || 1;
  const ny = Math.max(-1, Math.min(1, y / len));
  const lat = Math.asin(ny) * RAD2DEG;
  let lon = Math.atan2(-z, x) * RAD2DEG;
  if (lon < -180) lon += 360;
  if (lon > 180) lon -= 360;
  return { lat, lon };
}

export function normalizeLon(lon) {
  let l = lon;
  while (l > 180) l -= 360;
  while (l < -180) l += 360;
  return l;
}

export function clampLat(lat) {
  return Math.max(-85, Math.min(85, lat));
}

/* 두 좌표 사이의 대원 거리(라디안) */
export function angularDistance(lat1, lon1, lat2, lon2) {
  const p1 = lat1 * DEG2RAD;
  const p2 = lat2 * DEG2RAD;
  const dp = (lat2 - lat1) * DEG2RAD;
  const dl = (lon2 - lon1) * DEG2RAD;
  const a = Math.sin(dp / 2) ** 2 + Math.cos(p1) * Math.cos(p2) * Math.sin(dl / 2) ** 2;
  return 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

/* 구면 선형 보간 (강·교통로 표현 등) */
export function interpolateGreatCircle(lat1, lon1, lat2, lon2, steps = 12) {
  const p1 = lat1 * DEG2RAD;
  const l1 = lon1 * DEG2RAD;
  const p2 = lat2 * DEG2RAD;
  const l2 = lon2 * DEG2RAD;
  const v1 = { x: Math.cos(p1) * Math.cos(l1), y: Math.sin(p1), z: Math.cos(p1) * Math.sin(l1) };
  const v2 = { x: Math.cos(p2) * Math.cos(l2), y: Math.sin(p2), z: Math.cos(p2) * Math.sin(l2) };
  const dot = Math.max(-1, Math.min(1, v1.x * v2.x + v1.y * v2.y + v1.z * v2.z));
  const omega = Math.acos(dot);
  const out = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    let x, y, z;
    if (omega < 1e-5) {
      x = v1.x + (v2.x - v1.x) * t;
      y = v1.y + (v2.y - v1.y) * t;
      z = v1.z + (v2.z - v1.z) * t;
    } else {
      const s1 = Math.sin((1 - t) * omega) / Math.sin(omega);
      const s2 = Math.sin(t * omega) / Math.sin(omega);
      x = v1.x * s1 + v2.x * s2;
      y = v1.y * s1 + v2.y * s2;
      z = v1.z * s1 + v2.z * s2;
    }
    const len = Math.sqrt(x * x + y * y + z * z) || 1;
    const py = Math.max(-1, Math.min(1, y / len));
    out.push({
      lat: Math.asin(py) * RAD2DEG,
      lon: Math.atan2(z, x) * RAD2DEG
    });
  }
  return out;
}

export function formatLatLon(lat, lon) {
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return `${Math.abs(lat).toFixed(2)}°${ns} ${Math.abs(lon).toFixed(2)}°${ew}`;
}

/* 지구 반지름 1 (3D 단위) 기준 각도 반경 → 실제 km */
export const KM_PER_DEG = 111.32;

export function radiusKmToAngleDeg(radiusKm) {
  return radiusKm / KM_PER_DEG;
}
