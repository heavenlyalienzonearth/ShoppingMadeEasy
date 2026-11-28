import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class StoreSoundService {
  private ctx: AudioContext | null = null;
  readonly soundUnlocked = signal(false);

  private ensureContext(): AudioContext | null {
    if (typeof window === 'undefined') return null;
    if (!this.ctx) {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioCtx) {
        this.ctx = new AudioCtx();
      }
    }
    return this.ctx;
  }

  async unlock(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        // Browser blocked autoplay until user interaction
      }
    }
    this.soundUnlocked.set(ctx.state === 'running');
  }

  /** Play a distinct two-pulse buzz alert using Web Audio API. */
  async playBuzz(): Promise<void> {
    const ctx = this.ensureContext();
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      try {
        await ctx.resume();
      } catch {
        this.soundUnlocked.set(false);
        return;
      }
    }
    this.soundUnlocked.set(ctx.state === 'running');

    const now = ctx.currentTime;
    const pulses = [
      { start: now, duration: 0.22, freq: 220 },
      { start: now + 0.28, duration: 0.28, freq: 280 },
    ];

    for (const pulse of pulses) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sawtooth';
      osc.frequency.setValueAtTime(pulse.freq, pulse.start);

      gain.gain.setValueAtTime(0.001, pulse.start);
      gain.gain.exponentialRampToValueAtTime(0.25, pulse.start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, pulse.start + pulse.duration);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(pulse.start);
      osc.stop(pulse.start + pulse.duration + 0.02);
    }
  }
}
