/*
 * Web Audio 합성 효과음 — 외부 파일 0개, 무료·오프라인
 * AudioContext 는 첫 사용자 제스처(unlock) 후 생성됩니다.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.master = null;
    this.noiseBuffer = null;
    this.lastPlayed = {};
  }

  unlock() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = this.enabled ? 0.32 : 0;
      this.master.connect(this.ctx.destination);
      this.noiseBuffer = this._makeNoise(1.6);
      return true;
    } catch (e) {
      this.ctx = null;
      return false;
    }
  }

  toggle() {
    this.enabled = !this.enabled;
    if (this.master) this.master.gain.value = this.enabled ? 0.32 : 0;
    return this.enabled;
  }

  _makeNoise(seconds) {
    const len = Math.floor(this.ctx.sampleRate * seconds);
    const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  _tone(opts) {
    if (!this.ctx) return;
    try {
      const { freq = 440, endFreq = freq, dur = 0.15, type = 'sine', vol = 0.25, delay = 0, attack = 0.008 } = opts;
      const t0 = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(Math.max(20, freq), t0);
      if (endFreq !== freq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0001, vol), t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(this.master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.03);
    } catch (e) { /* 합성 실패는 조용히 무시 */ }
  }

  _noise(opts) {
    if (!this.ctx || !this.noiseBuffer) return;
    try {
      const { dur = 0.3, vol = 0.3, type = 'lowpass', freq = 800, endFreq = freq, q = 1, delay = 0, attack = 0.005 } = opts;
      const t0 = this.ctx.currentTime + delay;
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      src.loop = true;
      const filter = this.ctx.createBiquadFilter();
      filter.type = type;
      filter.Q.value = q;
      filter.frequency.setValueAtTime(Math.max(30, freq), t0);
      if (endFreq !== freq) filter.frequency.exponentialRampToValueAtTime(Math.max(30, endFreq), t0 + dur);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0001, vol), t0 + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(filter);
      filter.connect(g);
      g.connect(this.master);
      src.start(t0);
      src.stop(t0 + dur + 0.05);
    } catch (e) { /* 합성 실패는 조용히 무시 */ }
  }

  play(name) {
    if (!this.enabled || !this.ctx) return;
    const now = (typeof performance !== 'undefined' ? performance.now() : Date.now());
    if (this.lastPlayed[name] && now - this.lastPlayed[name] < 28) return;
    this.lastPlayed[name] = now;
    switch (name) {
      case 'click':
        this._tone({ freq: 520, endFreq: 760, dur: 0.06, type: 'sine', vol: 0.14 });
        break;
      case 'click2':
        this._tone({ freq: 340, endFreq: 240, dur: 0.06, type: 'triangle', vol: 0.14 });
        break;
      case 'coin':
        this._tone({ freq: 980, dur: 0.07, type: 'sine', vol: 0.16 });
        this._tone({ freq: 1470, dur: 0.12, type: 'sine', vol: 0.14, delay: 0.06 });
        break;
      case 'chime':
        [523, 659, 784, 1046].forEach((f, i) => this._tone({ freq: f, dur: 0.35, type: 'sine', vol: 0.16, delay: i * 0.07 }));
        break;
      case 'thunder':
        this._noise({ dur: 0.55, vol: 0.42, type: 'lowpass', freq: 900, endFreq: 220 });
        this._tone({ freq: 110, endFreq: 32, dur: 0.7, type: 'sine', vol: 0.4 });
        this._noise({ dur: 0.12, vol: 0.3, type: 'highpass', freq: 1800 });
        break;
      case 'meteor':
        this._noise({ dur: 1.05, vol: 0.3, type: 'bandpass', freq: 1800, endFreq: 260, q: 1.4 });
        this._tone({ freq: 880, endFreq: 140, dur: 1.0, type: 'sawtooth', vol: 0.08 });
        break;
      case 'explosion':
        this._noise({ dur: 0.65, vol: 0.5, type: 'lowpass', freq: 700, endFreq: 120 });
        this._tone({ freq: 95, endFreq: 28, dur: 0.6, type: 'sine', vol: 0.45 });
        break;
      case 'nuke':
        this._noise({ dur: 0.25, vol: 0.35, type: 'highpass', freq: 900 });
        this._noise({ dur: 2.4, vol: 0.55, type: 'lowpass', freq: 420, endFreq: 70, delay: 0.08 });
        this._tone({ freq: 70, endFreq: 18, dur: 2.2, type: 'sine', vol: 0.55, delay: 0.05 });
        break;
      case 'gun':
        this._noise({ dur: 0.08, vol: 0.4, type: 'highpass', freq: 900 });
        this._tone({ freq: 200, endFreq: 55, dur: 0.1, type: 'square', vol: 0.2 });
        break;
      case 'pop':
        this._noise({ dur: 0.18, vol: 0.3, type: 'bandpass', freq: 2400, endFreq: 900, q: 2 });
        this._tone({ freq: 1200, endFreq: 260, dur: 0.28, type: 'triangle', vol: 0.14, delay: 0.03 });
        break;
      case 'quake':
        this._noise({ dur: 1.7, vol: 0.5, type: 'lowpass', freq: 110, endFreq: 60 });
        this._tone({ freq: 44, endFreq: 26, dur: 1.6, type: 'sine', vol: 0.4 });
        break;
      case 'fire':
        for (let i = 0; i < 5; i++) {
          this._noise({ dur: 0.12, vol: 0.16, type: 'bandpass', freq: 600 + i * 180, q: 1.2, delay: i * 0.05 });
        }
        break;
      case 'rain':
        this._noise({ dur: 1.2, vol: 0.12, type: 'bandpass', freq: 3000, endFreq: 1800, q: 0.7 });
        break;
      case 'roar':
        this._tone({ freq: 170, endFreq: 62, dur: 0.75, type: 'sawtooth', vol: 0.26 });
        this._noise({ dur: 0.6, vol: 0.2, type: 'lowpass', freq: 500, endFreq: 180 });
        break;
      case 'bite':
        this._noise({ dur: 0.07, vol: 0.24, type: 'bandpass', freq: 500, q: 1.5 });
        this._tone({ freq: 130, endFreq: 80, dur: 0.08, type: 'square', vol: 0.1 });
        break;
      case 'sword':
        this._noise({ dur: 0.07, vol: 0.2, type: 'highpass', freq: 2200 });
        this._tone({ freq: 760, endFreq: 300, dur: 0.09, type: 'triangle', vol: 0.1 });
        break;
      case 'arrow':
        this._noise({ dur: 0.09, vol: 0.14, type: 'bandpass', freq: 1500, endFreq: 2600, q: 1.6 });
        break;
      default:
        this._tone({ freq: 440, dur: 0.08, vol: 0.1 });
    }
  }
}
