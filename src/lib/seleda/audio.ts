const MUTE_STORAGE_KEY = "seleda-muted";
const LEGACY_MUTE_STORAGE_KEY = "wereqet-muted";

class SeledaAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private tabHidden = false;
  private visibilityListenerAttached = false;

  constructor() {
    if (typeof window !== "undefined") {
      try {
        const stored =
          window.localStorage.getItem(MUTE_STORAGE_KEY) ??
          window.localStorage.getItem(LEGACY_MUTE_STORAGE_KEY);
        this.muted = stored === "1";
      } catch {
        this.muted = false;
      }
      if (typeof document !== "undefined") {
        this.tabHidden = document.hidden;
        document.addEventListener("visibilitychange", this.handleVisibilityChange);
        this.visibilityListenerAttached = true;
      }
    }
  }

  private handleVisibilityChange = (): void => {
    if (typeof document !== "undefined") this.tabHidden = document.hidden;
  };

  public isMuted(): boolean {
    return this.muted;
  }

  public setMuted(next: boolean): void {
    this.muted = next;
    if (typeof window !== "undefined") {
      try {
        window.localStorage.setItem(MUTE_STORAGE_KEY, next ? "1" : "0");
      } catch {
        // ignore
      }
    }
  }

  public toggleMute(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  /** Must be called from a user gesture to satisfy browser autoplay policy. */
  public unlock(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx) {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return null;
      try {
        this.ctx = new AudioCtx();
      } catch {
        return null;
      }
    }
    if (!this.noiseBuffer && this.ctx) {
      this.noiseBuffer = this.createPinkishNoiseBuffer(this.ctx, 2.0);
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => {});
    return this.ctx;
  }

  private createPinkishNoiseBuffer(ctx: AudioContext, seconds: number): AudioBuffer {
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.997 * b0 + white * 0.029;
      b1 = 0.985 * b1 + white * 0.032;
      b2 = 0.95 * b2 + white * 0.048;
      data[i] = Math.max(-1, Math.min(1, (b0 + b1 + b2 + white * 0.14) * 1.9));
    }
    return buffer;
  }

  private playFilteredNoise(
    ctx: AudioContext,
    opts: {
      type: BiquadFilterType;
      q?: number;
      freqStart: number;
      freqMid?: number;
      freqEnd?: number;
      peak: number;
      attack: number;
      duration: number;
      playbackRate?: number;
    },
  ): void {
    if (!this.noiseBuffer) return;
    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    if (opts.playbackRate) src.playbackRate.value = opts.playbackRate;

    const filter = ctx.createBiquadFilter();
    filter.type = opts.type;
    if (opts.q !== undefined) filter.Q.value = opts.q;
    filter.frequency.setValueAtTime(opts.freqStart, now);
    if (opts.freqMid !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(opts.freqMid, now + opts.duration * 0.45);
    }
    if (opts.freqEnd !== undefined) {
      filter.frequency.exponentialRampToValueAtTime(opts.freqEnd, now + opts.duration);
    }

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(opts.peak, now + opts.attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + opts.duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now, Math.random() * 1.1, opts.duration + 0.025);
  }

  private playTone(
    ctx: AudioContext,
    opts: {
      wave: OscillatorType;
      startTime: number;
      freqStart: number;
      freqEnd: number;
      rampDur: number;
      peak: number;
      attack: number;
      decay: number;
    },
  ): void {
    const osc = ctx.createOscillator();
    osc.type = opts.wave;
    osc.frequency.setValueAtTime(opts.freqStart, opts.startTime);
    osc.frequency.exponentialRampToValueAtTime(opts.freqEnd, opts.startTime + opts.rampDur);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, opts.startTime);
    gain.gain.linearRampToValueAtTime(opts.peak, opts.startTime + opts.attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, opts.startTime + opts.decay);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(opts.startTime);
    osc.stop(opts.startTime + opts.decay + 0.006);
  }

  private getReadyContext(): AudioContext | null {
    if (this.muted || this.tabHidden) return null;
    return this.unlock();
  }

  public playFlick(speed: number): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const norm = Math.max(0.15, Math.min(1, speed / 1500));
    const startFreq = 480 + norm * 850;
    this.playFilteredNoise(ctx, {
      type: "bandpass",
      q: 1.4,
      freqStart: startFreq,
      freqEnd: Math.max(220, startFreq * 0.45),
      peak: 0.045 + norm * 0.13,
      attack: 0.018,
      duration: 0.09 + norm * 0.14,
      playbackRate: 0.85 + norm * 0.45,
    });
  }

  public playSnap(intensity = 0.85): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    const level = Math.max(0.3, Math.min(1, intensity));
    this.playTone(ctx, {
      wave: "triangle",
      startTime: ctx.currentTime,
      freqStart: 182,
      freqEnd: 92,
      rampDur: 0.038,
      peak: 0.16 * level,
      attack: 0.004,
      decay: 0.055,
    });
    this.playFilteredNoise(ctx, {
      type: "highpass",
      freqStart: 1800,
      peak: 0.055 * level,
      attack: 0.002,
      duration: 0.018,
    });
  }

  public playPeel(): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    this.playFilteredNoise(ctx, {
      type: "highpass",
      freqStart: 750,
      freqEnd: 2600,
      peak: 0.08,
      attack: 0.014,
      duration: 0.068,
    });
  }

  public playGather(movedCount: number): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    this.playFilteredNoise(ctx, {
      type: "bandpass",
      q: 1.2,
      freqStart: 380,
      freqMid: 1100,
      freqEnd: 460,
      peak: 0.095,
      attack: 0.045,
      duration: 0.24,
    });
    const taps = Math.max(1, Math.min(3, movedCount));
    for (let i = 0; i < taps; i++) {
      this.playTone(ctx, {
        wave: "triangle",
        startTime: ctx.currentTime + 0.16 + i * 0.045,
        freqStart: 175 + i * 14,
        freqEnd: 96,
        rampDur: 0.032,
        peak: 0.09,
        attack: 0.004,
        decay: 0.042,
      });
    }
  }

  public playPin(pinned: boolean): void {
    const ctx = this.getReadyContext();
    if (!ctx) return;
    this.playTone(ctx, {
      wave: "sine",
      startTime: ctx.currentTime,
      freqStart: pinned ? 860 : 520,
      freqEnd: pinned ? 420 : 300,
      rampDur: 0.026,
      peak: 0.065,
      attack: 0.003,
      decay: 0.032,
    });
  }

  public dispose(): void {
    if (this.visibilityListenerAttached && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
      this.visibilityListenerAttached = false;
    }
    if (this.ctx && this.ctx.state !== "closed") this.ctx.close().catch(() => {});
    this.ctx = null;
    this.noiseBuffer = null;
  }
}

export const seledaAudio = new SeledaAudio();
