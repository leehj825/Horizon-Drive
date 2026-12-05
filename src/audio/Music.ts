import type { Synth } from './Synth';

type Style = 'drive' | 'breaks' | 'house' | 'halftime';
type Lead = 'pluck' | 'bell' | 'pulse';

interface Theme {
  bpm: number; root: number; scale: number[];
  /** 8-bar chord progression (scale degrees): A section (bars 1-4) then B section (bars 5-8). */
  prog: number[];
  style: Style; lead: Lead; swing: number; seed: number;
}

const MINOR = [0, 2, 3, 5, 7, 8, 10];
const DORIAN = [0, 2, 3, 5, 7, 9, 10];
const MAJOR = [0, 2, 4, 5, 7, 9, 11];
const PHRYG = [0, 1, 3, 5, 7, 8, 10];

const THEMES: Record<string, Theme> = {
  menu: { bpm: 88, root: 45, scale: DORIAN, prog: [0, 3, 5, 4, 0, 3, 6, 4], style: 'halftime', lead: 'bell', swing: 0.05, seed: 11 },
  neon_street: { bpm: 112, root: 43, scale: MINOR, prog: [0, 5, 3, 6, 0, 5, 2, 4], style: 'drive', lead: 'pulse', swing: 0, seed: 23 },
  apex_circuit: { bpm: 138, root: 40, scale: PHRYG, prog: [0, 1, 0, 6, 0, 1, 5, 6], style: 'drive', lead: 'pluck', swing: 0, seed: 37 },
  red_canyon: { bpm: 96, root: 38, scale: DORIAN, prog: [0, 0, 3, 4, 0, 0, 6, 4], style: 'breaks', lead: 'pluck', swing: 0.14, seed: 41 },
  coast_highway: { bpm: 122, root: 48, scale: MAJOR, prog: [0, 4, 5, 3, 0, 4, 1, 3], style: 'house', lead: 'bell', swing: 0.06, seed: 53 },
  alpine_pass: { bpm: 84, root: 41, scale: MINOR, prog: [0, 5, 6, 4, 0, 5, 3, 4], style: 'halftime', lead: 'bell', swing: 0.04, seed: 67 },
  harbor_docks: { bpm: 104, root: 36, scale: MINOR, prog: [0, 0, 6, 5, 0, 0, 3, 4], style: 'breaks', lead: 'pulse', swing: 0.1, seed: 71 },
  downtown_day: { bpm: 126, root: 43, scale: MAJOR, prog: [1, 4, 0, 5, 1, 4, 0, 3], style: 'house', lead: 'pluck', swing: 0.05, seed: 89 },
};

/** Drum / bass step patterns (16 steps per bar). */
const KICK: Record<Style, number[]> = {
  drive: [0, 4, 8, 12],
  breaks: [0, 6, 10, 14],
  house: [0, 4, 8, 12],
  halftime: [0, 7, 10],
};
const SNARE: Record<Style, number[]> = {
  drive: [4, 12],
  breaks: [4, 12],
  house: [4, 12],
  halftime: [8],
};
const BASS: Record<Style, number[]> = {
  drive: [0, 3, 6, 8, 11, 14],
  breaks: [0, 3, 7, 10, 13],
  house: [2, 6, 10, 14],
  halftime: [0, 8, 11],
};

const mtof = (m: number) => 440 * Math.pow(2, (m - 69) / 12);

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; };
}

/** Procedural soundtrack: every location has its own groove, timbres and a seeded 8-bar melody (A/B form). */
export class Music {
  private theme: Theme = THEMES.menu;
  private step = 0;
  private nextT = 0;
  private timer: number | null = null;
  private gain: GainNode | null = null;
  /** Melodic bus: ducked by the kick for a pumping feel. */
  private duck: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private melody: (number | null)[] = [];
  intensity = 0.5;

  constructor(private synth: Synth) { this.setTheme('menu', 0.5); }

  /** Call after the synth's context exists (first user gesture). */
  start(): void {
    const c = this.synth.ctx;
    if (!c || !this.synth.master || this.timer !== null) return;
    this.gain = c.createGain();
    this.gain.gain.value = 0.2;
    this.gain.connect(this.synth.master);
    this.duck = c.createGain();
    this.duck.connect(this.gain);
    const buf = c.createBuffer(1, c.sampleRate * 0.4, c.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    this.noise = buf;
    this.nextT = c.currentTime + 0.1;
    this.timer = window.setInterval(() => this.pump(), 30);
  }

  setTheme(id: string, intensity: number): void {
    const th = THEMES[id] ?? THEMES.menu;
    if (th !== this.theme || !this.melody.length) {
      this.theme = th;
      this.melody = this.makeMelody(th);
    }
    this.intensity = intensity;
  }

  /** A seeded 8-bar motif (scale-degree offsets or rests, 16 steps per bar): A answers itself, B climbs. */
  private makeMelody(th: Theme): (number | null)[] {
    const r = rng(th.seed);
    const bar = (hi: number): (number | null)[] => {
      const out: (number | null)[] = Array(16).fill(null);
      const slots = th.style === 'halftime' ? [0, 6, 10, 12] : th.style === 'breaks' ? [0, 3, 6, 8, 11, 14] : [0, 2, 3, 6, 8, 10, 11, 14];
      let d = Math.floor(r() * 3) + 2;
      for (const s of slots) {
        if (r() < 0.22) continue;
        d += Math.round((r() - 0.5) * 4);
        d = Math.max(0, Math.min(hi, d));
        out[s] = d;
      }
      return out;
    };
    const a1 = bar(7), a2 = bar(7), b1 = bar(11), b2 = bar(11);
    // A: motif, answer (the same shape with a tweaked tail); B: higher motif and a resolution
    const a2t = a1.map((v, i) => (i >= 10 && a2[i] !== null ? a2[i] : v));
    return [...a1, ...a2t, ...a1, ...a2, ...b1, ...b2, ...b1, ...a1.map((v) => (v === null ? null : Math.max(0, v - 2)))];
  }

  private pump(): void {
    const c = this.synth.ctx;
    if (!c || !this.gain || c.state !== 'running') return;
    const sixteenth = 60 / this.theme.bpm / 4;
    while (this.nextT < c.currentTime + 0.15) {
      this.play(this.step, this.nextT + (this.step % 2 ? sixteenth * this.theme.swing : 0), sixteenth);
      this.nextT += sixteenth;
      this.step = (this.step + 1) % 128;
    }
  }

  private voice(freq: number, t: number, dur: number, type: OscillatorType, vol: number, cutoff: number, dest: AudioNode, detune = 0, sweep = 0): void {
    const c = this.synth.ctx!;
    const o = c.createOscillator(), g = c.createGain(), f = c.createBiquadFilter();
    o.type = type; o.frequency.value = freq; o.detune.value = detune;
    f.type = 'lowpass'; f.Q.value = 3;
    f.frequency.setValueAtTime(cutoff * (1 + sweep), t);
    if (sweep) f.frequency.exponentialRampToValueAtTime(Math.max(120, cutoff), t + Math.min(dur, 0.25));
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f); f.connect(g); g.connect(dest);
    o.start(t); o.stop(t + dur + 0.05);
  }

  private bell(freq: number, t: number, dur: number, vol: number): void {
    const c = this.synth.ctx!;
    for (const [ratio, v] of [[1, 1], [3.01, 0.35], [5.4, 0.15]] as [number, number][]) {
      const o = c.createOscillator(), g = c.createGain();
      o.type = 'sine'; o.frequency.value = freq * ratio;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol * v, t + 0.004);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur * (ratio > 1 ? 0.5 : 1));
      o.connect(g); g.connect(this.duck!);
      o.start(t); o.stop(t + dur + 0.05);
    }
  }

  private hat(t: number, vol: number, open = false): void {
    if (!this.noise) return;
    const c = this.synth.ctx!;
    const src = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
    src.buffer = this.noise; f.type = 'highpass'; f.frequency.value = 7500;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + (open ? 0.16 : 0.04));
    src.connect(f); f.connect(g); g.connect(this.gain!); src.start(t); src.stop(t + 0.2);
  }

  private snare(t: number, vol: number, clap: boolean): void {
    if (!this.noise) return;
    const c = this.synth.ctx!;
    const src = c.createBufferSource(), g = c.createGain(), f = c.createBiquadFilter();
    src.buffer = this.noise; f.type = 'bandpass'; f.frequency.value = clap ? 1500 : 2200; f.Q.value = 0.8;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + (clap ? 0.18 : 0.14));
    src.connect(f); f.connect(g); g.connect(this.gain!); src.start(t); src.stop(t + 0.25);
    if (!clap) {
      const o = c.createOscillator(), og = c.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(220, t); o.frequency.exponentialRampToValueAtTime(130, t + 0.08);
      og.gain.setValueAtTime(vol * 0.5, t); og.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
      o.connect(og); og.connect(this.gain!); o.start(t); o.stop(t + 0.12);
    }
  }

  private play(step: number, t: number, sixteenth: number): void {
    const th = this.theme, c = this.synth.ctx!;
    const barIdx = Math.floor(step / 16) % 8;
    const s16 = step % 16;
    const degree = th.prog[barIdx];
    const bPart = barIdx >= 4;
    const at = (d: number) => th.root + th.scale[((d % 7) + 7) % 7] + 12 * Math.floor(d / 7);
    const q = sixteenth * 4;
    const race = this.intensity > 0.7;

    // --- drums ---
    if (KICK[th.style].includes(s16)) {
      const o = c.createOscillator(), g = c.createGain();
      o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(40, t + 0.13);
      g.gain.setValueAtTime(0.85 * (0.5 + this.intensity * 0.5), t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.22);
      o.connect(g); g.connect(this.gain!); o.start(t); o.stop(t + 0.26);
      // sidechain-style pump on the melodic bus
      const dg = this.duck!.gain;
      dg.cancelScheduledValues(t);
      dg.setValueAtTime(0.35, t);
      dg.linearRampToValueAtTime(1, t + q * 0.7);
    }
    if (this.intensity > 0.45 && SNARE[th.style].includes(s16)) this.snare(t, 0.3, th.style === 'house' || th.style === 'drive');
    if (th.style === 'breaks' && this.intensity > 0.45 && (s16 === 7 || s16 === 15) && (barIdx % 2 === 1)) this.snare(t, 0.1, false); // ghost notes
    if (this.intensity > 0.55) {
      if (th.style === 'house' || th.style === 'drive') { if (s16 % 4 === 2) this.hat(t, 0.16, true); else if (race && s16 % 2 === 1) this.hat(t, 0.05); }
      else if (th.style === 'breaks') { if (s16 % 2 === 0) this.hat(t, s16 % 4 === 0 ? 0.1 : 0.06); }
      else if (s16 % 4 === 0) this.hat(t, 0.07);
    }

    // --- bass ---
    if (BASS[th.style].includes(s16)) {
      const note = at(degree) - 12 + (th.style === 'drive' && s16 >= 8 && s16 % 3 === 2 ? 7 : 0);
      this.voice(mtof(note), t, q * (th.style === 'halftime' ? 1.4 : 0.45), th.style === 'house' ? 'square' : 'sawtooth', 0.34, th.style === 'halftime' ? 380 : 620, this.duck!, 0, 1.2);
      this.voice(mtof(note - 12), t, q * 0.5, 'sine', 0.3, 200, this.gain!);
    }

    // --- harmony ---
    if (th.style === 'halftime' || s16 === 0) {
      if (s16 === 0) {
        for (const off of [0, 2, 4, bPart ? 6 : 1]) {
          const m = at(degree + off) + 12;
          this.voice(mtof(m), t, q * 3.8, 'sawtooth', 0.04, 1100, this.duck!, (off - 2) * 7);
          this.voice(mtof(m), t, q * 3.8, 'triangle', 0.05, 1500, this.duck!, (2 - off) * 5);
        }
      }
    }
    if (th.style === 'house' && (s16 === 3 || s16 === 7 || s16 === 11 || s16 === 14) && this.intensity > 0.45) {
      for (const off of [0, 2, 4]) this.voice(mtof(at(degree + off) + 12), t, q * 0.3, 'square', 0.035, 2600, this.duck!, 0, 1.5);
    }
    if (th.style === 'drive' && this.intensity > 0.45 && s16 % 2 === 0) {
      // driving offbeat pulse chord root
      this.voice(mtof(at(degree) + 12), t, q * 0.2, 'sawtooth', 0.04, 1800, this.duck!, 6);
    }

    // --- lead melody (A section plays the motif softly; B section opens up) ---
    const mel = this.melody[step];
    if (mel !== null && mel !== undefined && this.intensity > 0.3 && (bPart || race || th.style === 'halftime')) {
      const m = at(degree + mel) + (bPart ? 24 : 12);
      const vol = (bPart ? 0.075 : 0.05) * (0.6 + this.intensity * 0.5);
      if (th.lead === 'bell') this.bell(mtof(m), t, q * 1.6, vol * 1.6);
      else if (th.lead === 'pulse') {
        this.voice(mtof(m), t, q * 0.45, 'square', vol, 2800, this.duck!, -8);
        this.voice(mtof(m), t, q * 0.45, 'square', vol * 0.6, 2800, this.duck!, 9);
      } else this.voice(mtof(m), t, q * 0.4, 'sawtooth', vol, 1500, this.duck!, 0, 3);
    }
  }
}
