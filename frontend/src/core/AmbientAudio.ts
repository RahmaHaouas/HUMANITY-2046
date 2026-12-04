import type { Location } from './Store';

/** Root frequencies (Hz) of the drone chord for each place: subtle, distinct, never melodic. */
const CHORDS: Record<Location, number[]> = {
  hall: [55, 82.4, 110, 164.8],
  health: [65.4, 98, 130.8, 196],
  ai: [58.3, 87.3, 116.5, 185],
  energy: [73.4, 110, 146.8, 220],
  digital: [61.7, 92.5, 123.5, 155.6],
  space: [49, 73.4, 98, 146.8],
  humanity: [69.3, 103.8, 138.6, 207.7],
};

interface Voice {
  oscs: OscillatorNode[];
  gain: GainNode;
}

/**
 * Synthesised ambient soundscape (no audio files to download).
 * Starts only after a user gesture, as browsers require; volume 0 = silent.
 */
export class AmbientAudio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private voice: Voice | null = null;
  private volume = 0.4;
  private place: Location = 'hall';

  start(): void {
    if (this.ctx) return;
    try {
      this.ctx = new AudioContext();
    } catch {
      return; // No audio support: the museum works silently.
    }
    this.master = this.ctx.createGain();
    this.master.gain.value = 0;
    this.filter = this.ctx.createBiquadFilter();
    this.filter.type = 'lowpass';
    this.filter.frequency.value = 700;
    this.filter.Q.value = 0.7;
    // Slow filter sweep for movement.
    const lfo = this.ctx.createOscillator();
    const lfoGain = this.ctx.createGain();
    lfo.frequency.value = 0.05;
    lfoGain.gain.value = 300;
    lfo.connect(lfoGain).connect(this.filter.frequency);
    lfo.start();
    this.filter.connect(this.master).connect(this.ctx.destination);
    this.setPlace(this.place);
    this.setVolume(this.volume);
  }

  setVolume(v: number): void {
    this.volume = v;
    if (this.ctx && this.master) this.master.gain.setTargetAtTime(v * 0.12, this.ctx.currentTime, 0.4);
  }

  setPlace(place: Location): void {
    this.place = place;
    const ctx = this.ctx;
    if (!ctx || !this.filter) return;
    const old = this.voice;
    if (old) {
      old.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.6);
      setTimeout(() => old.oscs.forEach((o) => o.stop()), 3000);
    }
    const gain = ctx.createGain();
    gain.gain.value = 0;
    gain.connect(this.filter);
    const oscs = CHORDS[place].flatMap((f, i) =>
      [-4, 4].map((detune) => {
        const o = ctx.createOscillator();
        o.type = i === 0 ? 'sine' : 'triangle';
        o.frequency.value = f;
        o.detune.value = detune + i * 2;
        const g = ctx.createGain();
        g.gain.value = i === 0 ? 0.5 : 0.22 / i;
        o.connect(g).connect(gain);
        o.start();
        return o;
      }),
    );
    gain.gain.setTargetAtTime(1, ctx.currentTime, 1.2);
    this.voice = { oscs, gain };
  }

  /** Short soft chime for confirmations (year change, portal). */
  chime(pitch = 1): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.volume === 0) return;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'sine';
    o.frequency.value = 880 * pitch;
    g.gain.value = 0;
    g.gain.setTargetAtTime(0.25, ctx.currentTime, 0.01);
    g.gain.setTargetAtTime(0, ctx.currentTime + 0.08, 0.25);
    o.connect(g).connect(this.master);
    o.start();
    o.stop(ctx.currentTime + 1.5);
  }
}
