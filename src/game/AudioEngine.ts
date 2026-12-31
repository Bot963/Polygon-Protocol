import { ShapeType } from './types';

// D minor arpeggiated bassline frequencies (Hz) for 128 BPM 16-step darksynth loop
const D_MINOR_BASS = [
  73.42, 73.42, 87.31, 73.42,
  110.0, 98.0, 87.31, 82.41,
  73.42, 73.42, 110.0, 116.54,
  98.0, 87.31, 82.41, 65.41,
];

const D_MINOR_ARP = [
  293.66, 349.23, 440.0, 523.25,
  440.0, 349.23, 392.0, 440.0,
  293.66, 440.0, 587.33, 523.25,
  440.0, 392.0, 349.23, 329.63,
];

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private musicFilter: BiquadFilterNode | null = null;
  private sfxGain: GainNode | null = null;
  private noiseBuffer: AudioBuffer | null = null;

  private beamOsc: OscillatorNode | null = null;
  private beamSubOsc: OscillatorNode | null = null;
  private beamGain: GainNode | null = null;

  private initialized = false;
  private muted = false;
  private volume = 0.55;
  private musicActive = false;
  private schedulerTimer: number | null = null;
  private nextNoteTime = 0;
  private currentStep = 0;
  private absorbCombo = 0;
  private lastAbsorbTime = 0;
  private damageMuffle = 0;
  private overdriveActive = false;
  private comboMultiplier = 1;
  private paused = false;

  private readonly bpm = 128;
  private readonly stepDuration = 60 / 128 / 4; // 16th note (~0.117s)

  public init(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }

    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();

      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.muted ? 0 : this.volume;
      this.masterGain.connect(this.ctx.destination);

      this.musicFilter = this.ctx.createBiquadFilter();
      this.musicFilter.type = 'lowpass';
      this.musicFilter.frequency.value = 1100;
      this.musicFilter.Q.value = 2.6;

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = 0.42;
      this.musicFilter.connect(this.musicGain);
      this.musicGain.connect(this.masterGain);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.72;
      this.sfxGain.connect(this.masterGain);

      // Shared white noise buffer for snare, hi-hat, explosions, and whooshes
      const sampleRate = this.ctx.sampleRate;
      const length = Math.floor(sampleRate * 1.5);
      this.noiseBuffer = this.ctx.createBuffer(1, length, sampleRate);
      const data = this.noiseBuffer.getChannelData(0);
      for (let i = 0; i < length; i++) {
        data[i] = Math.random() * 2 - 1;
      }

      // Sustained Overdrive electric beam hum
      this.beamOsc = this.ctx.createOscillator();
      this.beamSubOsc = this.ctx.createOscillator();
      this.beamGain = this.ctx.createGain();
      const beamFilter = this.ctx.createBiquadFilter();
      beamFilter.type = 'bandpass';
      beamFilter.frequency.value = 540;
      beamFilter.Q.value = 1.4;

      this.beamOsc.type = 'sawtooth';
      this.beamOsc.frequency.value = 146.83;
      this.beamSubOsc.type = 'triangle';
      this.beamSubOsc.frequency.value = 293.66;
      this.beamGain.gain.value = 0;

      this.beamOsc.connect(beamFilter);
      this.beamSubOsc.connect(beamFilter);
      beamFilter.connect(this.beamGain);
      this.beamGain.connect(this.sfxGain);

      this.beamOsc.start();
      this.beamSubOsc.start();

      this.initialized = true;
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      if (this.musicActive && this.schedulerTimer === null) {
        this.startScheduler();
      }
    } catch {
      this.initialized = false;
    }
  }

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : this.volume, this.ctx.currentTime, 0.03);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  public setVolume(vol: number): void {
    this.volume = Math.max(0, Math.min(1, vol));
    if (this.masterGain && this.ctx && !this.muted) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.03);
    }
  }

  public getVolume(): number {
    return this.volume;
  }

  public startMusic(): void {
    this.musicActive = true;
    this.paused = false;
    if (!this.initialized) return;
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    if (this.schedulerTimer === null) {
      this.startScheduler();
    }
  }

  public stopMusic(): void {
    this.musicActive = false;
    this.setBeamActive(false);
    if (this.schedulerTimer !== null) {
      window.clearInterval(this.schedulerTimer);
      this.schedulerTimer = null;
    }
  }

  public setPaused(paused: boolean): void {
    this.paused = paused;
    if (paused) this.setBeamActive(false);
  }

  public updateMusicState(multiplier: number, overdrive: boolean, dt: number): void {
    this.comboMultiplier = multiplier;
    this.overdriveActive = overdrive;
    this.damageMuffle = Math.max(0, this.damageMuffle - dt * 1.4);

    if (!this.ctx || !this.musicFilter || !this.musicGain) return;
    const now = this.ctx.currentTime;
    let targetCutoff = 900 + (multiplier - 1) * 260;
    if (overdrive) targetCutoff = 4600;
    if (this.paused) targetCutoff = 380;
    else if (this.damageMuffle > 0.01) targetCutoff = Math.min(targetCutoff, 420 + (1 - this.damageMuffle) * 1000);

    this.musicFilter.frequency.setTargetAtTime(targetCutoff, now, 0.08);
    const targetMusicGain = this.paused ? 0.16 : overdrive ? 0.54 : 0.42;
    this.musicGain.gain.setTargetAtTime(targetMusicGain, now, 0.1);
  }

  public setBeamActive(active: boolean): void {
    if (!this.ctx || !this.beamGain || !this.beamOsc || !this.beamSubOsc) return;
    const now = this.ctx.currentTime;
    if (active && !this.paused && !this.muted) {
      this.beamOsc.frequency.setTargetAtTime(146.83 + Math.sin(now * 28) * 6, now, 0.03);
      this.beamSubOsc.frequency.setTargetAtTime(293.66 + Math.cos(now * 19) * 12, now, 0.03);
      this.beamGain.gain.setTargetAtTime(0.22, now, 0.04);
    } else {
      this.beamGain.gain.setTargetAtTime(0, now, 0.05);
    }
  }

  private startScheduler(): void {
    if (!this.ctx) return;
    this.nextNoteTime = this.ctx.currentTime + 0.05;
    this.schedulerTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicActive) return;
      if (this.ctx.state === 'suspended') return;
      while (this.nextNoteTime < this.ctx.currentTime + 0.12) {
        this.scheduleStep(this.currentStep, this.nextNoteTime);
        this.nextNoteTime += this.stepDuration;
        this.currentStep = (this.currentStep + 1) % 16;
      }
    }, 25);
  }

  private scheduleStep(step: number, time: number): void {
    if (!this.ctx || !this.musicFilter || !this.musicGain) return;

    // 1. Driving arpeggiated darksynth bassline (sawtooth + triangle)
    const bassFreq = D_MINOR_BASS[step];
    const osc = this.ctx.createOscillator();
    const env = this.ctx.createGain();
    osc.type = step % 2 === 0 ? 'sawtooth' : 'triangle';
    osc.frequency.setValueAtTime(bassFreq, time);
    env.gain.setValueAtTime(0.001, time);
    env.gain.linearRampToValueAtTime(step % 4 === 0 ? 0.24 : 0.16, time + 0.008);
    env.gain.exponentialRampToValueAtTime(0.001, time + this.stepDuration * 0.88);
    osc.connect(env);
    env.connect(this.musicFilter);
    osc.start(time);
    osc.stop(time + this.stepDuration * 0.92);

    // 2. High lead arp during higher combo or Overdrive
    if ((this.comboMultiplier >= 2 || this.overdriveActive) && step % 2 === 0) {
      const arpFreq = D_MINOR_ARP[step] * (this.overdriveActive ? 1.5 : 1);
      const aOsc = this.ctx.createOscillator();
      const aEnv = this.ctx.createGain();
      aOsc.type = 'square';
      aOsc.frequency.setValueAtTime(arpFreq, time);
      aEnv.gain.setValueAtTime(0.001, time);
      aEnv.gain.linearRampToValueAtTime(this.overdriveActive ? 0.075 : 0.04, time + 0.005);
      aEnv.gain.exponentialRampToValueAtTime(0.001, time + this.stepDuration * 0.72);
      aOsc.connect(aEnv);
      aEnv.connect(this.musicFilter);
      aOsc.start(time);
      aOsc.stop(time + this.stepDuration * 0.75);
    }

    // 3. Punchy synthesized kick on beats 0, 4, 8, 12
    if (step % 4 === 0) {
      const kick = this.ctx.createOscillator();
      const kEnv = this.ctx.createGain();
      kick.type = 'sine';
      kick.frequency.setValueAtTime(145, time);
      kick.frequency.exponentialRampToValueAtTime(42, time + 0.11);
      kEnv.gain.setValueAtTime(0.55, time);
      kEnv.gain.exponentialRampToValueAtTime(0.001, time + 0.18);
      kick.connect(kEnv);
      kEnv.connect(this.musicGain);
      kick.start(time);
      kick.stop(time + 0.19);
    }

    // 4. Snare on beats 4 and 12
    if ((step === 4 || step === 12) && this.noiseBuffer) {
      const src = this.ctx.createBufferSource();
      src.buffer = this.noiseBuffer;
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = 1800;
      filter.Q.value = 0.8;
      const sEnv = this.ctx.createGain();
      sEnv.gain.setValueAtTime(0.24, time);
      sEnv.gain.exponentialRampToValueAtTime(0.001, time + 0.13);
      src.connect(filter);
      filter.connect(sEnv);
      sEnv.connect(this.musicGain);
      src.start(time);
      src.stop(time + 0.14);
    }

    // 5. Offbeat hi-hat
    if (step % 2 === 1 && this.noiseBuffer) {
      const hat = this.ctx.createBufferSource();
      hat.buffer = this.noiseBuffer;
      const hp = this.ctx.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 7200;
      const hEnv = this.ctx.createGain();
      hEnv.gain.setValueAtTime(this.overdriveActive ? 0.08 : 0.045, time);
      hEnv.gain.exponentialRampToValueAtTime(0.001, time + 0.045);
      hat.connect(hp);
      hp.connect(hEnv);
      hEnv.connect(this.musicGain);
      hat.start(time);
      hat.stop(time + 0.05);
    }
  }

  public playMorph(form: ShapeType): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    if (form === ShapeType.TRIANGLE) {
      // High sharp futuristic ping
      osc.type = 'sine';
      osc2.type = 'triangle';
      osc.frequency.setValueAtTime(880, now);
      osc.frequency.exponentialRampToValueAtTime(1760, now + 0.08);
      osc2.frequency.setValueAtTime(1320, now);
      osc2.frequency.exponentialRampToValueAtTime(1980, now + 0.09);
      gain.gain.setValueAtTime(0.22, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    } else if (form === ShapeType.SQUARE) {
      // Deep metallic clunk
      osc.type = 'square';
      osc2.type = 'triangle';
      osc.frequency.setValueAtTime(220, now);
      osc.frequency.exponentialRampToValueAtTime(98, now + 0.12);
      osc2.frequency.setValueAtTime(330, now);
      osc2.frequency.exponentialRampToValueAtTime(146, now + 0.1);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
    } else {
      // Smooth resonant sweep
      osc.type = 'sine';
      osc2.type = 'sine';
      osc.frequency.setValueAtTime(293.66, now);
      osc.frequency.exponentialRampToValueAtTime(659.25, now + 0.15);
      osc2.frequency.setValueAtTime(440, now);
      osc2.frequency.exponentialRampToValueAtTime(880, now + 0.15);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
    }

    osc.connect(gain);
    osc2.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.24);
    osc2.stop(now + 0.24);
  }

  public playShoot(form: ShapeType, isPentagon = false): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    if (form === ShapeType.TRIANGLE || isPentagon) {
      // Crisp piercing laser pew
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(isPentagon ? 1480 : 1280, now);
      osc.frequency.exponentialRampToValueAtTime(240, now + 0.085);
      const filter = this.ctx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = 3200;
      gain.gain.setValueAtTime(0.11, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
      osc.connect(filter);
      filter.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.095);
    } else if (form === ShapeType.SQUARE) {
      // Punchy low-end cannon thump
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(190, now);
      osc.frequency.exponentialRampToValueAtTime(48, now + 0.13);
      gain.gain.setValueAtTime(0.26, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.15);

      if (this.noiseBuffer) {
        const n = this.ctx.createBufferSource();
        n.buffer = this.noiseBuffer;
        const bp = this.ctx.createBiquadFilter();
        bp.type = 'lowpass';
        bp.frequency.value = 1100;
        const ng = this.ctx.createGain();
        ng.gain.setValueAtTime(0.12, now);
        ng.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
        n.connect(bp);
        bp.connect(ng);
        ng.connect(this.sfxGain);
        n.start(now);
        n.stop(now + 0.09);
      }
    } else {
      // Warm sub-bass shockwave pulse
      osc.type = 'sine';
      osc.frequency.setValueAtTime(360, now);
      osc.frequency.exponentialRampToValueAtTime(92, now + 0.18);
      gain.gain.setValueAtTime(0.2, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + 0.19);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.2);
    }
  }

  public playDash(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(520, now);
    osc.frequency.exponentialRampToValueAtTime(120, now + 0.2);
    g.gain.setValueAtTime(0.22, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.21);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.22);

    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(2400, now);
      bp.frequency.exponentialRampToValueAtTime(500, now + 0.22);
      bp.Q.value = 1.5;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.2, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.23);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      n.start(now);
      n.stop(now + 0.24);
    }
  }

  public playAbsorb(isReflect = false): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (now - this.lastAbsorbTime < 0.75) {
      this.absorbCombo = Math.min(12, this.absorbCombo + 1);
    } else {
      this.absorbCombo = 0;
    }
    this.lastAbsorbTime = now;

    const baseFreq = isReflect ? 620 : 587.33 * Math.pow(1.06, this.absorbCombo);
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = isReflect ? 'triangle' : 'sine';
    osc.frequency.setValueAtTime(baseFreq, now);
    osc.frequency.exponentialRampToValueAtTime(baseFreq * 1.38, now + 0.08);
    g.gain.setValueAtTime(0.18, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.15);
  }

  public playEvolution(isOctagon: boolean): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const chord = isOctagon ? [293.66, 440, 587.33, 739.99, 880] : [293.66, 440, 587.33];
    chord.forEach((freq, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = idx % 2 === 0 ? 'sawtooth' : 'triangle';
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(400, now);
      f.frequency.exponentialRampToValueAtTime(isOctagon ? 6000 : 3200, now + 0.45);
      osc.frequency.setValueAtTime(freq * 0.5, now);
      osc.frequency.exponentialRampToValueAtTime(freq, now + 0.18);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.12, now + 0.08);
      g.gain.exponentialRampToValueAtTime(0.001, now + (isOctagon ? 1.1 : 0.7));
      osc.connect(f);
      f.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + (isOctagon ? 1.15 : 0.75));
    });
  }

  public playExplosion(scale = 1): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const dur = Math.min(0.65, 0.22 + scale * 0.14);

    // Pitch-dropping sine punch
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(160 / Math.max(0.7, scale * 0.7), now);
    osc.frequency.exponentialRampToValueAtTime(28, now + dur);
    g.gain.setValueAtTime(Math.min(0.36, 0.22 * scale), now);
    g.gain.exponentialRampToValueAtTime(0.001, now + dur);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + dur + 0.02);

    // Filtered noise burst
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(1600, now);
      lp.frequency.exponentialRampToValueAtTime(180, now + dur);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(Math.min(0.32, 0.18 * scale), now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + dur);
      n.connect(lp);
      lp.connect(ng);
      ng.connect(this.sfxGain);
      n.start(now);
      n.stop(now + dur + 0.02);
    }
  }

  public playDamage(): void {
    this.damageMuffle = 1.0;
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(130, now);
    osc.frequency.linearRampToValueAtTime(52, now + 0.28);
    g.gain.setValueAtTime(0.34, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  public playBossSpawn(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    [73.42, 110.0, 146.83].forEach((freq) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const f = this.ctx.createBiquadFilter();
      const g = this.ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(freq, now);
      osc.frequency.linearRampToValueAtTime(freq * 0.96, now + 0.9);
      f.type = 'lowpass';
      f.frequency.setValueAtTime(900, now);
      f.frequency.exponentialRampToValueAtTime(260, now + 0.9);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.12);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.95);
      osc.connect(f);
      f.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 1.0);
    });
  }

  public playGraze(combo = 1): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const pitchBoost = Math.pow(1.035, Math.min(18, combo));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(1650 * pitchBoost, now);
    osc.frequency.exponentialRampToValueAtTime(2480 * pitchBoost, now + 0.045);
    g.gain.setValueAtTime(0.11, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.055);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.06);
  }

  public playCrit(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc2.type = 'sine';
    osc.frequency.setValueAtTime(1174.66, now);
    osc.frequency.exponentialRampToValueAtTime(2349.32, now + 0.08);
    osc2.frequency.setValueAtTime(1760, now);
    osc2.frequency.exponentialRampToValueAtTime(880, now + 0.11);
    g.gain.setValueAtTime(0.15, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.14);
    osc.connect(g);
    osc2.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.15);
    osc2.stop(now + 0.15);
  }

  public playColorCharge(streak = 1): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Pentatonic D-minor harmonic climb as streak grows!
    const semitones = [0, 3, 5, 7, 10, 12, 15, 17, 19, 22, 24];
    const idx = Math.min(semitones.length - 1, Math.max(0, streak - 1));
    const rootFreq = 523.25 * Math.pow(2, semitones[idx] / 12);
    const osc = this.ctx.createOscillator();
    const harm = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sine';
    harm.type = 'triangle';
    osc.frequency.setValueAtTime(rootFreq, now);
    osc.frequency.exponentialRampToValueAtTime(rootFreq * 1.18, now + 0.11);
    harm.frequency.setValueAtTime(rootFreq * 1.5, now);
    harm.frequency.exponentialRampToValueAtTime(rootFreq * 2.0, now + 0.12);
    g.gain.setValueAtTime(0.14, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    osc.connect(g);
    harm.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    harm.start(now);
    osc.stop(now + 0.17);
    harm.stop(now + 0.17);
  }

  public playNovaBlast(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const chord = [293.66, 440, 587.33, 880];
    chord.forEach((f, i) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = i === 0 ? 'sawtooth' : 'triangle';
      osc.frequency.setValueAtTime(f * 1.35, now);
      osc.frequency.exponentialRampToValueAtTime(f * 0.65, now + 0.36);
      g.gain.setValueAtTime(0.12, now);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.38);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + 0.4);
    });
  }

  public playLightning(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.setValueAtTime(3400, now);
      bp.frequency.exponentialRampToValueAtTime(1100, now + 0.14);
      bp.Q.value = 3.2;
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.18, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
      n.connect(bp);
      bp.connect(ng);
      ng.connect(this.sfxGain);
      n.start(now);
      n.stop(now + 0.16);
    }
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(920, now);
    osc.frequency.exponentialRampToValueAtTime(180, now + 0.12);
    g.gain.setValueAtTime(0.1, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.13);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.14);
  }

  public playUpgradeOpen(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const freqs = [293.66, 440.0, 587.33];
    freqs.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(f * 0.75, now + idx * 0.04);
      osc.frequency.exponentialRampToValueAtTime(f, now + 0.28 + idx * 0.05);
      g.gain.setValueAtTime(0.001, now + idx * 0.04);
      g.gain.linearRampToValueAtTime(0.12, now + 0.12 + idx * 0.04);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.65);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now + idx * 0.04);
      osc.stop(now + 0.68);
    });
  }

  public playUpgradePick(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const chord = [440, 554.37, 659.25, 880];
    chord.forEach((f, idx) => {
      if (!this.ctx || !this.sfxGain) return;
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = idx % 2 === 0 ? 'triangle' : 'sine';
      osc.frequency.setValueAtTime(f, now + idx * 0.03);
      g.gain.setValueAtTime(0.001, now + idx * 0.03);
      g.gain.linearRampToValueAtTime(0.14, now + 0.045 + idx * 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.42 + idx * 0.03);
      osc.connect(g);
      g.connect(this.sfxGain);
      osc.start(now + idx * 0.03);
      osc.stop(now + 0.46 + idx * 0.03);
    });
  }

  public playSupernovaCharge(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();
    osc.type = 'sawtooth';
    osc2.type = 'sine';
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(320, now);
    filter.frequency.exponentialRampToValueAtTime(2800, now + 0.58);
    filter.Q.value = 3.2;

    osc.frequency.setValueAtTime(140, now);
    osc.frequency.exponentialRampToValueAtTime(980, now + 0.58);
    osc2.frequency.setValueAtTime(280, now);
    osc2.frequency.exponentialRampToValueAtTime(1960, now + 0.58);

    gain.gain.setValueAtTime(0.01, now);
    gain.gain.exponentialRampToValueAtTime(0.28, now + 0.52);
    gain.gain.exponentialRampToValueAtTime(0.001, now + 0.62);

    osc.connect(filter);
    osc2.connect(filter);
    filter.connect(gain);
    gain.connect(this.sfxGain);
    osc.start(now);
    osc2.start(now);
    osc.stop(now + 0.64);
    osc2.stop(now + 0.64);
  }

  public playSupernovaBoom(): void {
    if (!this.ctx || !this.sfxGain || this.muted) return;
    const now = this.ctx.currentTime;
    // Deep cosmic sub-bass detonation
    const sub = this.ctx.createOscillator();
    const subGain = this.ctx.createGain();
    sub.type = 'sine';
    sub.frequency.setValueAtTime(145, now);
    sub.frequency.exponentialRampToValueAtTime(20, now + 1.28);
    subGain.gain.setValueAtTime(0.56, now);
    subGain.gain.exponentialRampToValueAtTime(0.001, now + 1.35);
    sub.connect(subGain);
    subGain.connect(this.sfxGain);
    sub.start(now);
    sub.stop(now + 1.38);

    // Secondary chest-thump low harmonic
    const punch = this.ctx.createOscillator();
    const punchGain = this.ctx.createGain();
    punch.type = 'triangle';
    punch.frequency.setValueAtTime(78, now);
    punch.frequency.exponentialRampToValueAtTime(24, now + 0.72);
    punchGain.gain.setValueAtTime(0.28, now);
    punchGain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
    punch.connect(punchGain);
    punchGain.connect(this.sfxGain);
    punch.start(now);
    punch.stop(now + 0.78);

    // Massive broadband shockwave roar
    if (this.noiseBuffer) {
      const n = this.ctx.createBufferSource();
      n.buffer = this.noiseBuffer;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.setValueAtTime(4800, now);
      lp.frequency.exponentialRampToValueAtTime(110, now + 1.28);
      const ng = this.ctx.createGain();
      ng.gain.setValueAtTime(0.42, now);
      ng.gain.exponentialRampToValueAtTime(0.001, now + 1.32);
      n.connect(lp);
      lp.connect(ng);
      ng.connect(this.sfxGain);
      n.start(now);
      n.stop(now + 1.36);
    }
  }

  public dispose(): void {
    this.stopMusic();
    try {
      this.beamOsc?.stop();
      this.beamSubOsc?.stop();
      void this.ctx?.close();
    } catch {
      // ignore close errors
    }
    this.ctx = null;
    this.initialized = false;
  }
}
