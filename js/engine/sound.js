/*
 * 🔊 Web Audio 절차 합성 효과음 (외부 음원 파일·서버 없음)
 *  - gunshot / explosion / meteor / thunder / rumble / miracle / notify / action / click
 *  - 사용자 제스처 후 AudioContext 지연 생성 · 음소거 상태 저장
 */
export class SoundFX {
  constructor() {
    this.ctx = null;
    this.muted = false;
    this.master = null;
  }

  _ensure() {
    if (this.ctx) return true;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
    } catch (e) { this.ctx = null; return false; }
    return true;
  }

  resume() {
    if (this.ctx && this.ctx.state === 'suspended') { this.ctx.resume().catch(() => {}); }
  }

  setMuted(m) { this.muted = !!m; }
  toggleMuted() { this.muted = !this.muted; return this.muted; }
  isMuted() { return this.muted; }

  _noiseBuffer(dur) {
    const ctx = this.ctx;
    const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = buf.getChannelData(0);
    for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
    return buf;
  }

  _noise({ dur = 0.3, gain = 0.4, freq = 1200, q = 0.8, type = 'lowpass', decay = 0.3 }) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this._noiseBuffer(dur);
    const filt = ctx.createBiquadFilter();
    filt.type = type; filt.frequency.value = freq; filt.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(gain, t0);
    g.gain.exponentialRampToValueAtTime(0.001, t0 + dur * decay + 0.02);
    src.connect(filt); filt.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + dur + 0.05);
  }

  _tone({ freq = 440, endFreq = null, dur = 0.2, gain = 0.25, type = 'sine', delay = 0 }) {
    const ctx = this.ctx;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (endFreq !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t0 + dur);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t0); osc.stop(t0 + dur + 0.05);
  }

  play(name) {
    if (this.muted) return;
    if (!this._ensure()) return;
    if (this.ctx.state === 'suspended') this.ctx.resume().catch(() => {});
    try {
      switch (name) {
        case 'gunshot':
          this._noise({ dur: 0.16, gain: 0.55, freq: 2200, type: 'lowpass', decay: 0.5 });
          this._tone({ freq: 180, endFreq: 50, dur: 0.14, gain: 0.4, type: 'square' });
          break;
        case 'explosion':
          this._noise({ dur: 1.3, gain: 0.7, freq: 420, type: 'lowpass', decay: 0.7 });
          this._tone({ freq: 90, endFreq: 28, dur: 1.1, gain: 0.55, type: 'sawtooth' });
          break;
        case 'meteor':
        case 'nuclear':
          this._tone({ freq: 1200, endFreq: 80, dur: 0.9, gain: 0.25, type: 'sawtooth' });
          this._noise({ dur: 1.4, gain: 0.65, freq: 380, type: 'lowpass', decay: 0.75 });
          break;
        case 'thunder':
          this._noise({ dur: 1.1, gain: 0.55, freq: 260, type: 'lowpass', decay: 0.8 });
          this._tone({ freq: 70, endFreq: 35, dur: 0.9, gain: 0.35, type: 'triangle', delay: 0.05 });
          break;
        case 'rumble':
          this._tone({ freq: 46, endFreq: 30, dur: 1.8, gain: 0.5, type: 'sawtooth' });
          this._noise({ dur: 1.8, gain: 0.35, freq: 140, type: 'lowpass', decay: 0.9 });
          break;
        case 'miracle':
          this._tone({ freq: 523, dur: 0.3, gain: 0.16, type: 'sine' });
          this._tone({ freq: 659, dur: 0.32, gain: 0.16, type: 'sine', delay: 0.08 });
          this._tone({ freq: 784, dur: 0.4, gain: 0.16, type: 'sine', delay: 0.16 });
          break;
        case 'notify':
          this._tone({ freq: 880, dur: 0.12, gain: 0.14, type: 'sine' });
          this._tone({ freq: 1174, dur: 0.16, gain: 0.12, type: 'sine', delay: 0.09 });
          break;
        case 'action':
          this._tone({ freq: 620, endFreq: 880, dur: 0.12, gain: 0.12, type: 'triangle' });
          break;
        case 'click':
        default:
          this._tone({ freq: 720, dur: 0.05, gain: 0.08, type: 'square' });
      }
    } catch (e) { /* ignore */ }
  }
}
