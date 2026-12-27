/*
 * 거리 기반 LOD 판정 (순수 함수 — 단위 테스트 대상)
 * 지구 반지름 = 1 단위.
 *  - 지구 전체 LOD(고/중/저), 오브젝트 LOD, 마커 후면 컬링
 *  - v2.0.0: 표면 확대 LOD — 카메라 거리 2.6 → 1.9 → 1.45 구간에서
 *    지형(산맥·숲) → 도시 스카이라인 → 사람/항로 불빛 이 순서로 솟아납니다.
 */
import { LOD } from '../config/constants.js';

export function computeGlobeLOD(cameraDistance) {
  if (cameraDistance <= LOD.globe.high) return 'high';
  if (cameraDistance <= LOD.globe.medium) return 'medium';
  return 'low';
}

export function computeObjectLOD(distanceToObject) {
  if (distanceToObject <= LOD.object.high) return 'high';
  if (distanceToObject <= LOD.object.medium) return 'medium';
  return 'far';
}

/* dot: 표면 법선(도시 위치)과 카메라 방향의 내적. 뒤편은 hidden, 경계는 dim */
export function markerVisibility(dotNormalToView) {
  if (dotNormalToView <= LOD.marker.hiddenDot) return 'hidden';
  if (dotNormalToView <= LOD.marker.dimDot) return 'dim';
  return 'visible';
}

export function cloudDetailForLOD(lod) {
  if (lod === 'high') return { role: 'full', updateEveryNFrames: 1, markerScale: 1.0 };
  if (lod === 'medium') return { role: 'mid', updateEveryNFrames: 2, markerScale: 0.9 };
  return { role: 'far', updateEveryNFrames: 4, markerScale: 0.8 };
}

/* ── v2.0.0: 표면 확대 LOD ─────────────────────────────── */
export function computeSurfaceTier(cameraDistance) {
  const s = LOD.surface;
  if (cameraDistance <= s.people) return 3;   // 사람·움직임·항로 불빛 + 최고 디테일
  if (cameraDistance <= s.city) return 2;     // 도시 스카이라인·창문 불빛·항로
  if (cameraDistance <= s.terrain) return 1;  // 산맥·숲 실루엣 솟아남
  return 0;
}

export function surfaceDetailForDistance(cameraDistance) {
  const tier = computeSurfaceTier(cameraDistance);
  return {
    tier,
    terrain: tier >= 1,
    cities: tier >= 2,
    people: tier >= 3,
    routes: tier >= 2,
    warArcs: true,
    terrainScale: tier >= 3 ? 1.5 : tier === 2 ? 1.15 : tier === 1 ? 0.85 : 0.5,
    cityScale: tier >= 3 ? 1.3 : tier === 2 ? 1.0 : 0.7,
    peopleScale: tier >= 3 ? 1.0 : 0.6,
    label: ['원거리(지구 코어)', '지형 LOD', '도시 스카이라인 LOD', '사람·전쟁 정밀 LOD'][tier]
  };
}

export function lodLabel(lod) {
  return lod === 'high' ? '고해상도' : lod === 'medium' ? '중해상도' : '저해상도';
}

export function describeSettlementLOD(lod) {
  if (lod === 'high') return '정착지 + 인간 오브젝트 표시';
  if (lod === 'medium') return '정착지 저해상도 표시';
  return '숨김 (원거리)';
}
