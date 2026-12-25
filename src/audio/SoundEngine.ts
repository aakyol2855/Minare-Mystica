/**
 * Background music file lookup order (first one that exists & is playable wins).
 * Put your track at:  public/assets/audio/music.ogg   (or .mp3 / .m4a / .wav)
 * If no file is found, the built-in procedural harp loop is used as a fallback.
 */
const MUSIC_CANDIDATES: Array<{ path: string; mime: string }> = [
  { path: './assets/audio/music.ogg', mime: 'audio/ogg; codecs="vorbis"' },
  { path: './assets/audio/music.opus', mime: 'audio/ogg; codecs="opus"' },
  { path: './assets/audio/music.mp3', mime: 'audio/mpeg' },
  { path: './assets/audio/music.m4a', mime: 'audio/mp4; codecs="mp4a.40.2"' },
  { path: './assets/audio/music.wav', mime: 'audio/wav' },
];

const MUSIC_FILE_VOLUME = 0.55;
const MUSIC_SYNTH_VOLUME = 0.22;
const MUSIC_PREF_KEY = 'arcane_towers_music_enabled';
const SFX_PREF_KEY = 'arcane_towers_sfx_volume';

export class SoundEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private sfxGain: GainNode | null = null;
  private musicVol = 1;
  private sfxVol = 1;
  private musicEnabled = true;
  private musicTimer: number | null = null;
  private musicStep = 0;

  // Streamed background music track (HTMLAudioElement -> WebAudio musicGain)
  private musicEl: HTMLAudioElement | null = null;
  private musicSource: MediaElementAudioSourceNode | null = null;
  private musicProbe: 'idle' | 'probing' | 'file' | 'synth' = 'idle';
  private musicWanted = false;
  private duckLevel = 1;

  constructor() {
    this.musicVol = this.loadPref(MUSIC_PREF_KEY);
    this.sfxVol = this.loadPref(SFX_PREF_KEY);
    this.musicEnabled = this.musicVol > 0;
  }

  unlock(): void {
    if (typeof window === 'undefined') return;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = 0.7;
      this.masterGain.connect(this.ctx.destination);

      this.sfxGain = this.ctx.createGain();
      this.sfxGain.gain.value = 0.85 * this.sfxVol;
      this.sfxGain.connect(this.masterGain);

      this.musicGain = this.ctx.createGain();
      this.musicGain.gain.value = MUSIC_SYNTH_VOLUME;
      this.musicGain.connect(this.masterGain);
    }
    if (this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
  }

  startMusic(): void {
    this.unlock();
    this.musicWanted = true;
    if (!this.musicEnabled) return;

    if (this.musicProbe === 'idle') {
      this.probeMusicFile();
      return;
    }
    if (this.musicProbe === 'probing') return; // will auto-start when probe resolves
    if (this.musicProbe === 'file') {
      this.playMusicFile();
      return;
    }
    this.startSynthMusic();
  }

  /** Lower music volume (e.g. pause menu / main menu). level: 0..1 */
  setMusicDuck(level: number): void {
    this.duckLevel = Math.max(0, Math.min(1, level));
    this.applyMusicVolume(0.35);
  }

  private applyMusicVolume(rampSeconds: number): void {
    if (!this.ctx || !this.musicGain) return;
    const base = this.musicProbe === 'file' ? MUSIC_FILE_VOLUME : MUSIC_SYNTH_VOLUME;
    const now = this.ctx.currentTime;
    this.musicGain.gain.cancelScheduledValues(now);
    this.musicGain.gain.setValueAtTime(this.musicGain.gain.value, now);
    this.musicGain.gain.linearRampToValueAtTime(base * this.duckLevel * this.musicVol, now + rampSeconds);
  }

  private probeMusicFile(): void {
    if (typeof Audio === 'undefined') {
      this.musicProbe = 'synth';
      this.startSynthMusic();
      return;
    }
    this.musicProbe = 'probing';
    const el = new Audio();
    el.loop = true;
    el.preload = 'auto';
    const candidates = MUSIC_CANDIDATES.filter((c) => el.canPlayType(c.mime) !== '');
    let idx = 0;

    const tryNext = (): void => {
      if (idx >= candidates.length) {
        el.removeAttribute('src');
        this.musicProbe = 'synth';
        if (this.musicWanted && this.musicEnabled) this.startSynthMusic();
        return;
      }
      el.src = candidates[idx++].path;
      el.load();
    };

    el.addEventListener('error', () => {
      if (this.musicProbe === 'probing') tryNext();
    });
    el.addEventListener(
      'canplay',
      () => {
        if (this.musicProbe !== 'probing') return;
        this.musicEl = el;
        this.musicProbe = 'file';
        if (this.musicWanted && this.musicEnabled) this.playMusicFile();
      },
      { once: false }
    );
    tryNext();
  }

  private playMusicFile(): void {
    if (!this.musicEl || !this.ctx || !this.musicGain) return;
    this.stopSynthMusic();
    if (!this.musicSource) {
      try {
        this.musicSource = this.ctx.createMediaElementSource(this.musicEl);
        this.musicSource.connect(this.musicGain);
      } catch {
        // Fallback: element plays directly (volume controlled on the element)
        this.musicEl.volume = MUSIC_FILE_VOLUME;
      }
    }
    // Smooth fade-in
    this.musicGain.gain.setValueAtTime(0.0001, this.ctx.currentTime);
    this.applyMusicVolume(1.2);
    if (this.musicEl.paused) {
      this.musicEl.play().catch(() => {
        // Autoplay blocked until a user gesture: retry on next interaction
        const retry = () => {
          window.removeEventListener('pointerdown', retry);
          window.removeEventListener('keydown', retry);
          if (this.musicWanted && this.musicEnabled) this.musicEl?.play().catch(() => {});
        };
        window.addEventListener('pointerdown', retry, { once: true });
        window.addEventListener('keydown', retry, { once: true });
      });
    }
  }

  private startSynthMusic(): void {
    if (this.musicTimer !== null || !this.musicEnabled) return;
    this.applyMusicVolume(0.2);
    // Whimsical arcane harp / celesta loop in D Dorian (D E F G A B C)
    const scale = [293.66, 329.63, 349.23, 392.0, 440.0, 493.88, 523.25, 587.33, 659.25];
    const pattern = [0, 2, 4, 7, 6, 4, 2, 3, 0, 4, 5, 8, 7, 5, 4, 1];
    const bass = [146.83, 146.83, 174.61, 196.0];

    this.musicTimer = window.setInterval(() => {
      if (!this.ctx || !this.musicGain || !this.musicEnabled) return;
      if (this.ctx.state !== 'running') return;
      const now = this.ctx.currentTime;
      const noteIdx = pattern[this.musicStep % pattern.length];
      const freq = scale[noteIdx];

      // Pluck melody note
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now);
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.18, now + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0008, now + 0.42);
      osc.connect(g);
      g.connect(this.musicGain);
      osc.start(now);
      osc.stop(now + 0.44);

      // Gentle bass pulse every 4 steps
      if (this.musicStep % 4 === 0) {
        const bFreq = bass[Math.floor(this.musicStep / 4) % bass.length];
        const bOsc = this.ctx.createOscillator();
        const bGain = this.ctx.createGain();
        bOsc.type = 'sine';
        bOsc.frequency.setValueAtTime(bFreq, now);
        bGain.gain.setValueAtTime(0.001, now);
        bGain.gain.linearRampToValueAtTime(0.24, now + 0.03);
        bGain.gain.exponentialRampToValueAtTime(0.001, now + 0.75);
        bOsc.connect(bGain);
        bGain.connect(this.musicGain);
        bOsc.start(now);
        bOsc.stop(now + 0.78);
      }

      this.musicStep++;
    }, 260);
  }

  private stopSynthMusic(): void {
    if (this.musicTimer !== null) {
      clearInterval(this.musicTimer);
      this.musicTimer = null;
    }
  }

  stopMusic(): void {
    this.musicWanted = false;
    this.stopSynthMusic();
    if (this.musicEl && !this.musicEl.paused) {
      this.musicEl.pause();
    }
  }

  get musicVolume(): number {
    return this.musicVol;
  }

  get sfxVolume(): number {
    return this.sfxVol;
  }

  setMusicVolume(v: number): void {
    this.musicVol = Math.max(0, Math.min(1, v));
    this.savePref(MUSIC_PREF_KEY, this.musicVol);
    const enable = this.musicVol > 0;
    if (enable !== this.musicEnabled) {
      this.musicEnabled = enable;
      if (enable) this.startMusic();
      else this.stopMusic();
    }
    this.applyMusicVolume(0.05);
  }

  setSfxVolume(v: number): void {
    this.sfxVol = Math.max(0, Math.min(1, v));
    this.savePref(SFX_PREF_KEY, this.sfxVol);
    if (this.sfxGain) this.sfxGain.gain.value = 0.85 * this.sfxVol;
  }

  private savePref(key: string, v: number): void {
    try {
      localStorage.setItem(key, String(v));
    } catch {
      // ignore
    }
  }

  private loadPref(key: string): number {
    try {
      const v = Number(localStorage.getItem(key) ?? '1');
      return Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 1;
    } catch {
      return 1;
    }
  }

  playMove(): void {
    this.tone(240, 290, 0.045, 'sine', 0.08);
  }

  /** Arcane Dash whoosh (+ a solid "thock" when it lands flush against an obstacle). */
  playDash(hitWall = false): void {
    if (!this.ctx || !this.sfxGain || this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const len = Math.floor(this.ctx.sampleRate * 0.16);
    const buffer = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < len; i++) {
      const t = i / len;
      data[i] = (Math.random() * 2 - 1) * Math.sin(Math.PI * t) * (1 - t * 0.4);
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;
    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.Q.value = 1.4;
    filter.frequency.setValueAtTime(700, now);
    filter.frequency.exponentialRampToValueAtTime(3200, now + 0.14);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.26, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
    noise.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    noise.start(now);
    this.tone(520, 980, 0.09, 'triangle', 0.09);
    if (hitWall) {
      setTimeout(() => this.tone(210, 120, 0.07, 'square', 0.12), 70);
    }
  }

  playRotate(): void {
    this.tone(380, 560, 0.075, 'triangle', 0.16);
  }

  playHoldSwap(): void {
    this.tone(320, 480, 0.09, 'sine', 0.18);
  }

  playInterlock(): void {
    this.tone(440, 660, 0.11, 'triangle', 0.2);
  }

  playCrystalCollect(): void {
    const notes = [659.25, 880.0, 1174.66, 1567.98];
    notes.forEach((f, i) => {
      setTimeout(() => this.tone(f, f * 1.02, 0.18, 'triangle', 0.22), i * 42);
    });
  }

  playLockedBuzz(): void {
    this.tone(140, 110, 0.12, 'sawtooth', 0.18);
  }

  playLand(intensity = 0.6): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    const vol = Math.min(0.45, Math.max(0.08, intensity * 0.35));
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(52, now + 0.11);
    g.gain.setValueAtTime(vol, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.12);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + 0.13);
  }

  playSplash(): void {
    if (!this.ctx || !this.sfxGain) return;
    const now = this.ctx.currentTime;
    // White noise burst filtered for water splash
    const bufferSize = Math.floor(this.ctx.sampleRate * 0.28);
    const buffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < bufferSize; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (bufferSize * 0.35));
    }
    const noise = this.ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = this.ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(900, now);
    filter.frequency.exponentialRampToValueAtTime(280, now + 0.26);

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.35, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.28);

    noise.connect(filter);
    filter.connect(g);
    g.connect(this.sfxGain);
    noise.start(now);
  }

  playSpell(category: 'light' | 'dark'): void {
    if (!this.ctx || !this.sfxGain) return;
    const notes = category === 'light' ? [523.25, 659.25, 783.99, 1046.5] : [392.0, 311.13, 261.63, 196.0];
    notes.forEach((f, idx) => {
      setTimeout(() => {
        this.tone(f, f * 1.03, 0.16, category === 'light' ? 'triangle' : 'sawtooth', 0.2);
      }, idx * 55);
    });
  }

  playCountdownTick(final = false): void {
    this.tone(final ? 880 : 587.33, final ? 1174.66 : 587.33, final ? 0.25 : 0.11, 'triangle', 0.25);
  }

  playLaserZap(): void {
    this.tone(720, 140, 0.34, 'sawtooth', 0.3);
    setTimeout(() => this.tone(340, 65, 0.26, 'square', 0.22), 70);
  }

  playLaserLower(): void {
    this.tone(360, 190, 0.22, 'sawtooth', 0.22);
  }

  playMilestone(): void {
    const notes = [587.33, 739.99, 880.0, 1174.66];
    notes.forEach((f, i) => {
      setTimeout(() => this.tone(f, f, 0.18, 'triangle', 0.22), i * 60);
    });
  }

  playVictory(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5, 1318.5];
    notes.forEach((f, i) => {
      setTimeout(() => this.tone(f, f, 0.24, 'triangle', 0.26), i * 95);
    });
  }

  private tone(
    startFreq: number,
    endFreq: number,
    duration: number,
    type: OscillatorType,
    volume: number
  ): void {
    if (!this.ctx || !this.sfxGain) return;
    if (this.ctx.state !== 'running') return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(startFreq, now);
    if (endFreq !== startFreq) {
      osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
    }
    g.gain.setValueAtTime(volume, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(g);
    g.connect(this.sfxGain);
    osc.start(now);
    osc.stop(now + duration + 0.01);
  }
}
