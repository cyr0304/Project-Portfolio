const BPM = 106;
const STEP = 60 / BPM / 4;

export class SoundEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.musicBus = null;
    this.musicFilter = null;
    this.sfxBus = null;
    this.noiseBuffer = null;
    this.muted = false;
    this.musicWanted = false;
    this.musicPaused = false;
    this.step = 0;
    this.nextNoteTime = 0;
    this.hornTimer = 9;
    this.coinNote = 0;
    this.boostLevel = 0;
    this.cityGain = null;
  }

  init() {
    if (this.ctx) return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx();
    const ctx = this.ctx;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.62;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18;
    comp.knee.value = 18;
    comp.ratio.value = 4;
    comp.attack.value = 0.004;
    comp.release.value = 0.25;
    this.master.connect(comp);
    comp.connect(ctx.destination);

    this.musicBus = ctx.createGain();
    this.musicBus.gain.value = 0;
    this.musicFilter = ctx.createBiquadFilter();
    this.musicFilter.type = 'lowpass';
    this.musicFilter.frequency.value = 4200;
    this.musicFilter.Q.value = 0.6;
    this.musicBus.connect(this.musicFilter);
    this.musicFilter.connect(this.master);

    this.sfxBus = ctx.createGain();
    this.sfxBus.gain.value = 0.55;
    this.sfxBus.connect(this.master);

    this.cityGain = ctx.createGain();
    this.cityGain.gain.value = 0;
    this.cityGain.connect(this.master);

    const len = Math.floor(ctx.sampleRate * 2);
    this.noiseBuffer = ctx.createBuffer(1, len, ctx.sampleRate);
    const data = this.noiseBuffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + 0.02 * white) / 1.02;
      data[i] = white * 0.7 + last * 2.3;
    }
    this.createCityBed();

    if (this.musicWanted) this.startMusic();
  }

  createCityBed() {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 460;
    filter.Q.value = 0.5;
    const gain = ctx.createGain();
    gain.gain.value = 0.09;
    src.connect(filter);
    filter.connect(gain);
    gain.connect(this.cityGain);
    src.start();
    this.citySource = src;
  }

  setMuted(muted) {
    this.muted = muted;
    if (!this.master || !this.ctx) return;
    this.master.gain.cancelScheduledValues(this.ctx.currentTime);
    this.master.gain.linearRampToValueAtTime(muted ? 0 : 0.62, this.ctx.currentTime + 0.12);
  }

  unlock() {
    this.init();
    if (this.ctx?.state === 'suspended') this.ctx.resume();
  }

  startMusic() {
    this.musicWanted = true;
    this.init();
    if (!this.ctx) return;
    this.unlock();
    this.musicPaused = false;
    this.step = 0;
    this.nextNoteTime = this.ctx.currentTime + 0.12;
    this.musicBus.gain.cancelScheduledValues(this.ctx.currentTime);
    this.musicBus.gain.setTargetAtTime(0.4, this.ctx.currentTime, 0.25);
    this.cityGain.gain.setTargetAtTime(1, this.ctx.currentTime, 1.2);
  }

  pauseMusic() {
    if (!this.ctx) return;
    this.musicPaused = true;
    this.musicBus.gain.setTargetAtTime(0.0001, this.ctx.currentTime, 0.12);
    this.cityGain.gain.setTargetAtTime(0.25, this.ctx.currentTime, 0.2);
  }

  resumeMusic() {
    if (!this.ctx || !this.musicWanted) return;
    this.musicPaused = false;
    this.nextNoteTime = Math.max(this.nextNoteTime, this.ctx.currentTime + 0.06);
    this.musicBus.gain.setTargetAtTime(0.4, this.ctx.currentTime, 0.25);
    this.cityGain.gain.setTargetAtTime(1, this.ctx.currentTime, 0.4);
  }

  stopMusic(fade = 0.5) {
    this.musicWanted = false;
    if (!this.ctx) return;
    this.musicBus.gain.setTargetAtTime(0.0001, this.ctx.currentTime, fade / 3);
    this.cityGain.gain.setTargetAtTime(0.3, this.ctx.currentTime, fade / 3);
  }

  setBoost(active) {
    if (!this.ctx) return;
    this.boostLevel = active ? 1 : 0;
    this.musicFilter.frequency.setTargetAtTime(active ? 9500 : 4200, this.ctx.currentTime, 0.25);
    this.sfxBus.gain.setTargetAtTime(active ? 0.62 : 0.55, this.ctx.currentTime, 0.2);
  }

  update(dt, running) {
    if (!this.ctx || this.musicPaused || !this.musicWanted) return;
    if (running) {
      this.hornTimer -= dt;
      if (this.hornTimer <= 0) {
        this.hornTimer = 12 + Math.random() * 18;
        this.cityHorn();
      }
    }
    if (this.nextNoteTime < this.ctx.currentTime) this.nextNoteTime = this.ctx.currentTime + 0.05;
    while (this.nextNoteTime < this.ctx.currentTime + 0.14) {
      this.scheduleStep(this.step, this.nextNoteTime);
      this.step = (this.step + 1) % 64;
      this.nextNoteTime += STEP;
    }
  }

  scheduleStep(step, time) {
    const bar = Math.floor(step / 16);
    const s = step % 16;
    const chords = [
      [220.0, 261.63, 329.63, 392.0],
      [174.61, 220.0, 261.63, 329.63],
      [146.83, 174.61, 220.0, 261.63],
      [164.81, 207.65, 246.94, 293.66],
    ];
    const bassRoots = [55.0, 43.65, 73.42, 82.41];
    const chord = chords[bar];

    if (s === 0 || s === 6 || s === 8 || s === 11) this.kick(time, s === 0 ? 0.9 : 0.55);
    if (s === 4 || s === 12) this.snare(time, 0.36);
    if (s % 2 === 0) this.hat(time, s % 4 === 0 ? 0.16 : 0.09);
    if (s === 7 || s === 15) this.hat(time + STEP * 0.5, 0.06);

    if (s === 0 || s === 3 || s === 8 || s === 11 || s === 14) {
      const root = bassRoots[bar];
      const notes = [root, root * 1.498, root * 2, root * 1.682, root * 1.335];
      const idx = [0, 2, 1, 3, 4][Math.floor(step / 3) % 5];
      this.bass(time, notes[idx] / 2, s === 0 ? 0.22 : 0.16);
    }
    if (s === 2 || s === 7 || s === 10 || s === 14) {
      this.chordStab(time, chord, s === 14 ? 0.07 : 0.05);
    }
    if (bar === 2 && (s === 3 || s === 10)) this.lead(time, chord[2] * 2, 0.07);
    if (bar === 3 && s === 6) this.lead(time, chord[3] * 2, 0.055);
  }

  kick(time, velocity = 1) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(128, time);
    osc.frequency.exponentialRampToValueAtTime(44, time + 0.15);
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(0.55 * velocity, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.28);
    osc.connect(gain).connect(this.musicBus);
    osc.start(time);
    osc.stop(time + 0.3);
  }

  snare(time, velocity = 0.3) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 1400;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(velocity, time + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.14);
    src.connect(hp).connect(gain).connect(this.musicBus);
    src.start(time);
    src.stop(time + 0.15);
    const body = ctx.createOscillator();
    body.type = 'triangle';
    body.frequency.setValueAtTime(190, time);
    body.frequency.exponentialRampToValueAtTime(120, time + 0.08);
    const bg = ctx.createGain();
    bg.gain.setValueAtTime(velocity * 0.55, time);
    bg.gain.exponentialRampToValueAtTime(0.0001, time + 0.11);
    body.connect(bg).connect(this.musicBus);
    body.start(time);
    body.stop(time + 0.12);
  }

  hat(time, velocity = 0.1) {
    const ctx = this.ctx;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 7200;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(velocity, time + 0.002);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.048);
    src.connect(hp).connect(gain).connect(this.musicBus);
    src.start(time);
    src.stop(time + 0.055);
  }

  bass(time, freq, velocity = 0.15) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc2.type = 'sine';
    osc.frequency.value = freq;
    osc2.frequency.value = freq;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(760, time);
    filter.frequency.exponentialRampToValueAtTime(260, time + 0.22);
    filter.Q.value = 1.2;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(velocity, time + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.24);
    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(this.musicBus);
    osc.start(time);
    osc2.start(time);
    osc.stop(time + 0.25);
    osc2.stop(time + 0.25);
  }

  chordStab(time, notes, velocity = 0.05) {
    const ctx = this.ctx;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2100, time);
    filter.frequency.exponentialRampToValueAtTime(900, time + 0.2);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(velocity, time + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.23);
    filter.connect(gain).connect(this.musicBus);
    for (const freq of notes) {
      const osc = ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = freq;
      osc.detune.value = (Math.random() - 0.5) * 8;
      osc.connect(filter);
      osc.start(time);
      osc.stop(time + 0.24);
    }
  }

  lead(time, freq, velocity = 0.05) {
    const ctx = this.ctx;
    const osc = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    osc.type = 'sawtooth';
    osc2.type = 'sine';
    osc.frequency.value = freq;
    osc2.frequency.value = freq * 0.5;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(2200, time);
    filter.frequency.exponentialRampToValueAtTime(700, time + 0.3);
    filter.Q.value = 2;
    gain.gain.setValueAtTime(0.0001, time);
    gain.gain.linearRampToValueAtTime(velocity, time + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, time + 0.34);
    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain).connect(this.musicBus);
    osc.start(time);
    osc2.start(time);
    osc.stop(time + 0.35);
    osc2.stop(time + 0.35);
  }

  tone({ freq = 440, endFreq = freq, type = 'sine', duration = 0.15, volume = 0.2, pan = 0, delay = 0 }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const panner = ctx.createStereoPanner();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), t + duration);
    panner.pan.value = pan;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    osc.connect(gain).connect(panner).connect(this.sfxBus);
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  noiseBurst({ duration = 0.15, volume = 0.2, frequency = 1800, type = 'bandpass', q = 0.7, delay = 0 }) {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + delay;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.setValueAtTime(frequency, t);
    filter.Q.value = q;
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(volume, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    src.connect(filter).connect(gain).connect(this.sfxBus);
    src.start(t);
    src.stop(t + duration + 0.02);
  }

  coin() {
    if (!this.ctx) return;
    this.coinNote = (this.coinNote + 1) % 4;
    const base = 1046.5 * Math.pow(2, this.coinNote / 12);
    this.tone({ freq: base, type: 'sine', duration: 0.07, volume: 0.12, pan: 0.2 });
    this.tone({ freq: base * 1.5, type: 'triangle', duration: 0.1, volume: 0.07, delay: 0.035, pan: 0.2 });
  }

  jump() {
    this.tone({ freq: 210, endFreq: 440, type: 'triangle', duration: 0.16, volume: 0.1 });
    this.noiseBurst({ duration: 0.14, volume: 0.08, frequency: 900 });
  }

  slide() {
    this.noiseBurst({ duration: 0.32, volume: 0.16, frequency: 700, type: 'lowpass', q: 0.4 });
  }

  lane() {
    this.noiseBurst({ duration: 0.12, volume: 0.035, frequency: 2400, q: 1.4, type: 'highpass' });
  }

  powerup(type) {
    const root = { boost: 523.25, shield: 659.25, magnet: 587.33, double: 698.46 }[type] || 523.25;
    [1, 1.25, 1.5, 2].forEach((m, i) => {
      this.tone({ freq: root * m, type: 'triangle', duration: 0.22, volume: 0.09, delay: i * 0.055, pan: -0.2 + i * 0.12 });
    });
    this.tone({ freq: root / 2, endFreq: root * 2, type: 'sine', duration: 0.4, volume: 0.08 });
  }

  shieldBreak() {
    this.noiseBurst({ duration: 0.45, volume: 0.3, frequency: 3600, type: 'highpass', q: 0.5 });
    this.tone({ freq: 900, endFreq: 120, type: 'sawtooth', duration: 0.38, volume: 0.16 });
    this.tone({ freq: 1800, endFreq: 400, type: 'sine', duration: 0.25, volume: 0.1, delay: 0.03 });
  }

  crash() {
    this.noiseBurst({ duration: 0.55, volume: 0.4, frequency: 420, type: 'lowpass', q: 0.6 });
    this.tone({ freq: 130, endFreq: 35, type: 'sine', duration: 0.55, volume: 0.34 });
    this.tone({ freq: 520, endFreq: 90, type: 'sawtooth', duration: 0.3, volume: 0.14, delay: 0.02 });
  }

  nearMiss() {
    this.noiseBurst({ duration: 0.24, volume: 0.1, frequency: 1200, type: 'bandpass', q: 2 });
    this.tone({ freq: 740, endFreq: 1180, type: 'sine', duration: 0.18, volume: 0.06 });
  }

  click() {
    this.tone({ freq: 530, endFreq: 700, type: 'triangle', duration: 0.07, volume: 0.08 });
  }

  cityHorn() {
    if (!this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime + Math.random() * 0.3;
    const gain = ctx.createGain();
    const panner = ctx.createStereoPanner();
    panner.pan.value = Math.random() * 1.4 - 0.7;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1100;
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.linearRampToValueAtTime(0.025, t + 0.05);
    gain.gain.setValueAtTime(0.025, t + 0.18);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.5);
    filter.connect(gain).connect(panner).connect(this.sfxBus);
    for (const freq of [392, 466.16]) {
      const osc = ctx.createOscillator();
      osc.type = 'square';
      osc.frequency.value = freq;
      osc.connect(filter);
      osc.start(t);
      osc.stop(t + 0.52);
    }
  }
}
