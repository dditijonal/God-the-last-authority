/*
 * 시뮬레이션 엔진 — 렌더링(rAF)과 분리된 고정 틱(FIXED_STEP) 누적 방식
 *  - 게임 시간: 1x = 실제 1초당 게임 1시간(3600초)
 *  - 정지(0x)/일시정지 시 시간·자전·날씨·모든 시스템이 멈춤 (카메라·UI는 계속 동작)
 *  - 각 시스템은 자신의 누적기(world.simAcc)로 주기(시간별·일별·주별·월별)를 지킵니다.
 */
import {
  FIXED_STEP, GAME_SECONDS_PER_REAL_SECOND, MAX_CATCHUP_STEPS
} from '../config/constants.js';
import { advanceClockTotal, DAY } from './time.js';
import { stepClimate } from './climate.js';
import { stepHumans } from './humans.js';
import { stepCivilization } from './civilization.js';
import { stepScience } from './science.js';
import { stepReligion } from './religion.js';
import { stepDiplomacy } from './diplomacy.js';

export { FIXED_STEP, GAME_SECONDS_PER_REAL_SECOND };

export class SimulationEngine {
  constructor(world) {
    this.world = world;
    this.acc = 0;
    this.lastSteps = 0;
    this.totalFixedSteps = 0;
  }

  setWorld(world) {
    this.world = world;
    this.acc = 0;
    this.lastSteps = 0;
  }

  resetAccumulator() {
    this.acc = 0;
  }

  getEffectiveSpeed() {
    const c = this.world.clock;
    if (c.paused) return 0;
    return Math.max(0, Number(c.speed) || 0);
  }

  /* 고정 틱 1회: gameSeconds 만큼 게임 시간을 진행하고 모든 시스템을 갱신 */
  stepFixed(realSeconds) {
    const w = this.world;
    const speed = this.getEffectiveSpeed();
    if (speed <= 0) return 0;
    const gameSeconds = realSeconds * GAME_SECONDS_PER_REAL_SECOND * speed;
    if (!(gameSeconds > 0)) return 0;

    advanceClockTotal(w, gameSeconds);

    /* 지구 자전: 게임 하루에 1바퀴 */
    if (w.settings && w.settings.earthRotation) {
      w.earth.rotation = (w.earth.rotation + (gameSeconds / DAY) * Math.PI * 2 * (w.earth.rotationSpeed || 1)) % (Math.PI * 2);
    }

    stepClimate(w, gameSeconds);
    stepScience(w, gameSeconds);
    stepHumans(w, gameSeconds);
    stepCivilization(w, gameSeconds);
    stepReligion(w, gameSeconds);
    stepDiplomacy(w, gameSeconds);
    return gameSeconds;
  }

  /* rAF에서 매 프레임 호출: realDt(실제 초)를 고정 틱으로 쪼개 누적 실행 */
  update(realDt) {
    const w = this.world;
    const speed = this.getEffectiveSpeed();
    if (speed <= 0) {
      /* 정지 중에는 누적기를 비워 복귀 시 폭주하지 않게 함 */
      this.acc = 0;
      this.lastSteps = 0;
      return { gameSeconds: 0, steps: 0 };
    }
    const dt = Math.min(Math.max(Number(realDt) || 0, 0), 0.25); // 탭 전환 후 폭주 방지
    this.acc += dt;
    let steps = 0;
    let gameSeconds = 0;
    while (this.acc >= FIXED_STEP && steps < MAX_CATCHUP_STEPS) {
      this.acc -= FIXED_STEP;
      const gs = this.stepFixed(FIXED_STEP);
      if (gs) { gameSeconds += gs; steps++; }
      else break;
    }
    /* 너무 오래 멈춰 있었으면 누적 폐기 */
    if (this.acc > FIXED_STEP * 6) this.acc = 0;
    this.lastSteps = steps;
    this.totalFixedSteps += steps;
    return { gameSeconds, steps };
  }
}

export function createEngine(world) {
  return new SimulationEngine(world);
}
