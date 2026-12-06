const MUTE_STORAGE_KEY = "wereqet-muted";

class WereqetAudio {
  private ctx: AudioContext | null = null;
  private noiseBuffer: AudioBuffer | null = null;
  private muted = false;
  private tabHidden = false;
  private visibilityListenerAttached = false;

  constructor() {
    if (typeof window !== "undefined") {
      try {
        this.muted = window.localStorage.getItem(MUTE_STORAGE_KEY) === "1";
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
    if (typeof document === "undefined") return;
    this.tabHidden = document.hidden;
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
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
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

  /** Velocity-scaled paper-in-air flick whoosh. */
  public playFlick(speed: number): void {
    if (this.muted || this.tabHidden) return;
    const ctx = this.unlock();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const norm = Math.max(0.15, Math.min(1, speed / 1500));
    const duration = 0.09 + norm * 0.14;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;
    src.playbackRate.value = 0.85 + norm * 0.45;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.4;
    const startFreq = 480 + norm * 850;
    filter.frequency.setValueAtTime(startFreq, now);
    filter.frequency.exponentialRampToValueAtTime(Math.max(220, startFreq * 0.45), now + duration);

    const gain = ctx.createGain();
    const peak = 0.045 + norm * 0.13;
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(peak, now + 0.018);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);

    src.start(now, Math.random() * 1.2, duration + 0.02);
  }

  /** Soft tactile magnetic edge-snap / stack-bond "thuck" + crisp paper tap. */
  public playSnap(intensity = 0.85): void {
    if (this.muted || this.tabHidden) return;
    const ctx = this.unlock();
    if (!ctx) return;

    const now = ctx.currentTime;
    const level = Math.max(0.3, Math.min(1, intensity));

    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.setValueAtTime(182, now);
    osc.frequency.exponentialRampToValueAtTime(92, now + 0.038);

    const oscGain = ctx.createGain();
    oscGain.gain.setValueAtTime(0.0001, now);
    oscGain.gain.linearRampToValueAtTime(0.16 * level, now + 0.004);
    oscGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.055);

    osc.connect(oscGain);
    oscGain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.06);

    if (this.noiseBuffer) {
      const clickSrc = ctx.createBufferSource();
      clickSrc.buffer = this.noiseBuffer;

      const hp = ctx.createBiquadFilter();
      hp.type = "highpass";
      hp.frequency.value = 1800;

      const clickGain = ctx.createGain();
      clickGain.gain.setValueAtTime(0.0001, now);
      clickGain.gain.linearRampToValueAtTime(0.055 * level, now + 0.002);
      clickGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.018);

      clickSrc.connect(hp);
      hp.connect(clickGain);
      clickGain.connect(ctx.destination);
      clickSrc.start(now, Math.random() * 1.4, 0.025);
    }
  }

  /** Light rising high-pass noise sweep on peeling a note free from a cluster. */
  public playPeel(): void {
    if (this.muted || this.tabHidden) return;
    const ctx = this.unlock();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const duration = 0.068;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "highpass";
    filter.frequency.setValueAtTime(750, now);
    filter.frequency.exponentialRampToValueAtTime(2600, now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.08, now + 0.014);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now, Math.random() * 1.3, duration + 0.02);
  }

  /** Snappy paper-gather sweep followed by a soft magnetic settle cascade when Grouping notes. */
  public playGather(movedCount: number): void {
    if (this.muted || this.tabHidden) return;
    const ctx = this.unlock();
    if (!ctx || !this.noiseBuffer) return;

    const now = ctx.currentTime;
    const duration = 0.24;

    const src = ctx.createBufferSource();
    src.buffer = this.noiseBuffer;

    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.2;
    filter.frequency.setValueAtTime(380, now);
    filter.frequency.exponentialRampToValueAtTime(1100, now + duration * 0.45);
    filter.frequency.exponentialRampToValueAtTime(460, now + duration);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.095, now + 0.045);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    src.start(now, Math.random() * 0.9, duration + 0.03);

    // Quick soft magnetic settle taps as grouped sheets land
    const taps = Math.max(1, Math.min(3, movedCount));
    for (let i = 0; i < taps; i++) {
      const t = now + 0.16 + i * 0.045;
      const osc = ctx.createOscillator();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(175 + i * 14, t);
      osc.frequency.exponentialRampToValueAtTime(96, t + 0.032);

      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.linearRampToValueAtTime(0.09, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + 0.042);

      osc.connect(g);
      g.connect(ctx.destination);
      osc.start(t);
      osc.stop(t + 0.048);
    }
  }

  /** Subtle crisp tack sound when pinning or unpinning a note. */
  public playPin(pinned: boolean): void {
    if (this.muted || this.tabHidden) return;
    const ctx = this.unlock();
    if (!ctx) return;

    const now = ctx.currentTime;
    const osc = ctx.createOscillator();
    osc.type = "sine";
    osc.frequency.setValueAtTime(pinned ? 860 : 520, now);
    osc.frequency.exponentialRampToValueAtTime(pinned ? 420 : 300, now + 0.026);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.065, now + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.032);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + 0.036);
  }

  public dispose(): void {
    if (this.visibilityListenerAttached && typeof document !== "undefined") {
      document.removeEventListener("visibilitychange", this.handleVisibilityChange);
      this.visibilityListenerAttached = false;
    }
    if (this.ctx && this.ctx.state !== "closed") {
      this.ctx.close().catch(() => {});
    }
    this.ctx = null;
    this.noiseBuffer = null;
  }
}

export const wereqetAudio = new WereqetAudio();
