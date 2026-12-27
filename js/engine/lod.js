/*
 * 거리 기반 LOD 판정 (순수 함수 — 단위 테스트 대상)
 * 지구 반지름 = 1 단위.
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

export function lodLabel(lod) {
  return lod === 'high' ? '고해상도' : lod === 'medium' ? '중해상도' : lod === '저해상도';
}

export function describeSettlementLOD(lod) {
  if (lod === 'high') return '정착지 + 인간 오브젝트 표시';
  if (lod === 'medium') return '정착지 저해상도 표시';
  return '숨김 (원거리)';
}
