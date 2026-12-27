/*
 * 적응형 화질 (Adaptive Quality)
 * 최근 프레임 타임 EMA를 계산해 pixelRatio(0.65~2.0)와 화질 등급(고/중/저),
 * 구름 갱신 빈도·파티클 밀도·그림자/후처리를 자동 조절합니다. (목표 30~60 FPS)
 */
import { ADAPTIVE, QUALITY_PRESETS } from '../config/constants.js';

export const QUALITY_ORDER = ['low', 'medium', 'high'];

export function computeEma(prevMs, frameMs, alpha = ADAPTIVE.emaAlpha) {
  const clamped = Math.max(1, Math.min(200, frameMs));
  return prevMs + (clamped - prevMs) * alpha;
}

export class AdaptiveQuality {
  constructor({ presetKey = 'high', auto = true } = {}) {
    this.auto = auto;
    this.level = QUALITY_PRESETS[presetKey] ? presetKey : 'high';
    this.preset = QUALITY_PRESETS[this.level];
    this.ema = ADAPTIVE.targetFrameMs;
    this.pixelRatio = this.preset.startPixelRatio;
    this.cooldown = 0;
    this.changes = 0;
    this.lastChangeReason = '';
  }

  setAuto(auto) {
    this.auto = !!auto;
    if (!this.auto) this.pixelRatio = this.preset.startPixelRatio;
  }

  setLevel(levelKey) {
    if (!QUALITY_PRESETS[levelKey]) return false;
    this.level = levelKey;
    this.preset = QUALITY_PRESETS[levelKey];
    this.pixelRatio = Math.min(this.pixelRatio, this.preset.maxPixelRatio);
    if (this.pixelRatio < this.preset.minPixelRatio) this.pixelRatio = this.preset.minPixelRatio;
    this.cooldown = ADAPTIVE.downCooldownSec;
    return true;
  }

  /** 수동 화질 등급 선택 (auto 해제) */
  applyManual(levelKey) {
    if (!QUALITY_PRESETS[levelKey]) return false;
    this.auto = false;
    this.level = levelKey;
    this.preset = QUALITY_PRESETS[levelKey];
    this.pixelRatio = this.preset.maxPixelRatio;
    this.cooldown = 0;
    this.changes++;
    return true;
  }

  /** 프레임마다 호출: frameMs(실제 ms), dt(초) → 현재 적용 상태 */
  update(frameMs, dt = 0.016) {
    this.ema = computeEma(this.ema, frameMs);
    let changed = false;
    if (!this.auto) {
      return { level: this.level, pixelRatio: this.pixelRatio, ema: this.ema, changed: false, reason: 'manual' };
    }
    if (this.cooldown > 0) this.cooldown -= dt;

    const dprCap = this.preset.maxPixelRatio;
    if (this.cooldown <= 0 && this.ema > ADAPTIVE.floorFrameMs) {
      /* 느림 → 하향 */
      if (this.pixelRatio > Math.max(ADAPTIVE.minPixelRatio, this.preset.minPixelRatio) + 0.06) {
        this.pixelRatio = Math.max(ADAPTIVE.minPixelRatio, this.pixelRatio - 0.15);
        this.lastChangeReason = 'pixelRatio 하향';
        changed = true;
      } else {
        const idx = QUALITY_ORDER.indexOf(this.level);
        if (idx > 0) {
          this.level = QUALITY_ORDER[idx - 1];
          this.preset = QUALITY_PRESETS[this.level];
          this.pixelRatio = Math.min(this.pixelRatio, this.preset.maxPixelRatio);
          this.lastChangeReason = `화질 등급 → ${this.preset.label}`;
          changed = true;
        }
      }
      if (changed) { this.cooldown = ADAPTIVE.downCooldownSec; this.changes++; }
    } else if (this.cooldown <= 0 && this.ema < ADAPTIVE.upFrameMs) {
      /* 빠름 → 상향 */
      if (this.pixelRatio < Math.min(dprCap, ADAPTIVE.maxPixelRatio) - 0.06) {
        this.pixelRatio = Math.min(dprCap, ADAPTIVE.maxPixelRatio, this.pixelRatio + 0.1);
        this.lastChangeReason = 'pixelRatio 상향';
        changed = true;
      } else {
        const idx = QUALITY_ORDER.indexOf(this.level);
        if (idx < QUALITY_ORDER.length - 1) {
          this.level = QUALITY_ORDER[idx + 1];
          this.preset = QUALITY_PRESETS[this.level];
          this.pixelRatio = Math.min(this.preset.maxPixelRatio, this.preset.startPixelRatio);
          this.lastChangeReason = `화질 등급 → ${this.preset.label}`;
          changed = true;
        }
      }
      if (changed) { this.cooldown = ADAPTIVE.upCooldownSec; this.changes++; }
    }
    return { level: this.level, pixelRatio: this.pixelRatio, ema: this.ema, changed, reason: this.lastChangeReason };
  }
}

export function qualityLabel(levelKey) {
  return QUALITY_PRESETS[levelKey] ? QUALITY_PRESETS[levelKey].label : levelKey;
}
