/*
 * UI 표기용 라벨 헬퍼
 */
import {
  SEASONS, WEATHER_TYPES, GOVERNMENTS, ERAS, ERA_LABELS
} from '../config/constants.js';

export function seasonLabelKo(key) {
  if (key === 'auto') return '자동 순환';
  return SEASONS[key] ? SEASONS[key].label : key;
}

export function govLabelKo(key) {
  return GOVERNMENTS[key] ? GOVERNMENTS[key].label : key;
}

export function weatherLabelKo(key) {
  return WEATHER_TYPES[key] ? WEATHER_TYPES[key].label : key;
}

export function eraKeyLabel(key) {
  return ERA_LABELS[key] || (ERAS.find((e) => e.key === key) || {}).label || key;
}

export function featureTypeLabel(type) {
  return {
    mountain: '산맥', sea: '바다', river: '강', island: '섬', animal: '동물', plant: '식물'
  }[type] || type;
}

export function scaleLabel(scale) {
  return { high: '고', medium: '중', low: '저', far: '숨김' }[scale] || scale;
}

export function humanStatusLabel(h) {
  if (!h.alive) return `사망 (${h.deathCause || '원인 불명'})`;
  return '생존';
}
