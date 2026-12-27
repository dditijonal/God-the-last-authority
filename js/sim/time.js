/*
 * 게임 시간 / 달력 유틸리티
 * 게임 시간은 2026-01-01 00:00:00 (UTC 기준 달력)부터 흐른 총 게임 초(totalSeconds)로 저장합니다.
 */
import { EPOCH_START } from '../config/constants.js';

export const SEC = 1;
export const MINUTE = 60;
export const HOUR = 3600;
export const DAY = 86400;
export const WEEK = 604800;

export const MONTH_NAMES = ['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'];

const EPOCH_MS = Date.UTC(EPOCH_START.year, EPOCH_START.month - 1, EPOCH_START.day, EPOCH_START.hour, EPOCH_START.minute, EPOCH_START.second);

export function secondsToParts(totalSeconds) {
  const total = Math.max(0, Math.floor(totalSeconds));
  const d = new Date(EPOCH_MS + total * 1000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    second: d.getUTCSeconds(),
    weekday: d.getUTCDay(),
    totalSeconds: total
  };
}

export function partsToSeconds({ year, month = 1, day = 1, hour = 0, minute = 0, second = 0 }) {
  const ms = Date.UTC(year, month - 1, day, hour, minute, second);
  return Math.floor((ms - EPOCH_MS) / 1000);
}

export function advanceClockTotal(world, gameSeconds) {
  const c = world.clock;
  c.totalSeconds = Math.max(0, (c.totalSeconds || 0) + gameSeconds);
  const p = secondsToParts(c.totalSeconds);
  c.year = p.year;
  c.month = p.month;
  c.day = p.day;
  c.hour = p.hour;
  c.minute = p.minute;
  c.second = p.second;
  return p;
}

export function pad2(n) {
  return n < 10 ? '0' + n : '' + n;
}

export function formatGameDate(parts) {
  return `${parts.year}년 ${pad2(parts.month)}월 ${pad2(parts.day)}일`;
}

export function formatGameTime(parts) {
  return `${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}`;
}

export function formatGameDateTime(parts) {
  return `${formatGameDate(parts)} ${formatGameTime(parts)}`;
}

export function formatGameDateShort(parts) {
  return `${parts.year}.${pad2(parts.month)}.${pad2(parts.day)}`;
}

export function formatGameDateHour(parts) {
  return `${parts.year}.${pad2(parts.month)}.${pad2(parts.day)} ${pad2(parts.hour)}:${pad2(parts.minute)}`;
}

/* 월(1~12) 기준 계절 (북반구) */
export function seasonOfMonth(month) {
  if (month >= 3 && month <= 5) return 'spring';
  if (month >= 6 && month <= 8) return 'summer';
  if (month >= 9 && month <= 11) return 'autumn';
  return 'winter';
}

/* 도시 온도 계산용 계절 보정 (섭씨, 위도에 따라 진폭 증가, 남반구는 반대) */
export function seasonalTempOffset(parts, lat) {
  const amp = 13 * Math.min(1, Math.abs(lat) / 45);
  const monthIndex = parts.month - 1 + (parts.day - 1) / 30;
  const phase = Math.cos((2 * Math.PI * (monthIndex - 6)) / 12); // 7월 최대
  const hemi = lat >= 0 ? 1 : -1;
  return amp * phase * hemi;
}

export function daysBetween(a, b) {
  return (b - a) / DAY;
}

export function dayOfYear(parts) {
  const start = Date.UTC(parts.year, 0, 1);
  const cur = Date.UTC(parts.year, parts.month - 1, parts.day);
  return Math.floor((cur - start) / 86400000) + 1;
}

export function formatDurationKo(seconds) {
  const s = Math.abs(Math.floor(seconds));
  if (s < 60) return `${s}초`;
  if (s < 3600) return `${Math.floor(s / 60)}분`;
  if (s < 86400) return `${Math.floor(s / 3600)}시간`;
  if (s < 31536000) return `${Math.floor(s / 86400)}일`;
  return `${Math.floor(s / 31536000)}년`;
}
