import { clamp } from '../diorama/geometry';
import type { SetId } from './productionData';

export type FoleyCueKind =
  | 'quill'
  | 'drip'
  | 'purr'
  | 'birds'
  | 'glass'
  | 'hearth'
  | 'fire'
  | 'slash'
  | 'wind'
  | 'creak'
  | 'rope'
  | 'tavern'
  | 'crowd'
  | 'bell'
  | 'footstep'
  | 'axe'
  | 'trowel'
  | 'tap'
  | 'shriek'
  | 'collapse'
  | 'scratch'
  | 'heartbeat'
  | 'chime';

export const ALL_FOLEY_KINDS: readonly FoleyCueKind[] = [
  'quill',
  'drip',
  'purr',
  'birds',
  'glass',
  'hearth',
  'fire',
  'slash',
  'wind',
  'creak',
  'rope',
  'tavern',
  'crowd',
  'bell',
  'footstep',
  'axe',
  'trowel',
  'tap',
  'shriek',
  'collapse',
  'scratch',
  'heartbeat',
  'chime',
] as const;

export const ALL_SET_IDS: readonly SetId[] = [
  'cell',
  'parlor',
  'garden',
  'fire',
  'ruins',
  'tavern',
  'cellar',
] as const;

/**
 * Maps any Spanish or English narrative cue tag from ShotSpec.foleyCues
 * onto our acoustic physical-modeling FoleyCueKind library without ambiguous collisions.
 */
export function mapSpanishFoleyCueToKind(rawCue: string): FoleyCueKind {
  const c = rawCue.toLowerCase();
  if (c.includes('pluma')) return 'quill';
  if (c.includes('goteo') || c.includes('eco_tumba') || c.includes('eco_hueco')) return 'drip';
  if (c.includes('ronroneo') || c.includes('maullido')) return 'purr';
  if (c.includes('pajaros') || c.includes('trino')) return 'birds';
  if (c.includes('botella') || c.includes('cristal')) return 'glass';
  if (c.includes('crepitar_hogar') || c.includes('hogar')) return 'hearth';
  if (c.includes('llamas') || c.includes('fuego') || c.includes('viga') || c.includes('crepitar')) return 'fire';
  if (c.includes('navaja') || c.includes('cuchillo') || c.includes('corte')) return 'slash';
  if (c.includes('hacha') || c.includes('golpe_sordo')) return 'axe';
  if (c.includes('alarido') || c.includes('chillido') || c.includes('rugido_felino')) return 'shriek';
  if (c.includes('cuerda')) return 'rope';
  if (c.includes('rama') || c.includes('tropiezo') || c.includes('crujido')) return 'creak';
  if (c.includes('viento') || c.includes('ceniza')) return 'wind';
  if (c.includes('multitud') || c.includes('jadeo')) return 'crowd';
  if (c.includes('pasos') || c.includes('botas') || c.includes('farol') || c.includes('carrera')) return 'footstep';
  if (c.includes('taberna') || c.includes('jarra')) return 'tavern';
  if (c.includes('campana')) return 'bell';
  if (c.includes('paleta') || c.includes('ladrillos') || c.includes('palanca') || c.includes('escoba')) return 'trowel';
  if (c.includes('baston')) return 'tap';
  if (c.includes('derrumbe')) return 'collapse';
  if (c.includes('garras') || c.includes('respiracion') || c.includes('suspiro')) return 'scratch';
  if (c.includes('latido')) return 'heartbeat';
  return 'chime';
}

function mulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

class PinkNoiseGen {
  private b0 = 0;
  private b1 = 0;
  private b2 = 0;
  private b3 = 0;
  private b4 = 0;
  private b5 = 0;
  private b6 = 0;
  private rng: () => number;

  constructor(seed: number) {
    this.rng = mulberry32(seed);
  }

  nextWhite(): number {
    return this.rng() * 2 - 1;
  }

  nextPink(): number {
    const white = this.nextWhite();
    this.b0 = 0.99886 * this.b0 + white * 0.0555179;
    this.b1 = 0.99332 * this.b1 + white * 0.0750759;
    this.b2 = 0.96900 * this.b2 + white * 0.1538520;
    this.b3 = 0.86650 * this.b3 + white * 0.3104856;
    this.b4 = 0.55000 * this.b4 + white * 0.5329522;
    this.b5 = -0.7616 * this.b5 - white * 0.0168980;
    const out = (this.b0 + this.b1 + this.b2 + this.b3 + this.b4 + this.b5 + this.b6 + white * 0.5362) * 0.11;
    this.b6 = white * 0.115926;
    return out;
  }
}

type BiquadMode = 'lowpass' | 'highpass' | 'bandpass';

class Biquad {
  private b0 = 1;
  private b1 = 0;
  private b2 = 0;
  private a1 = 0;
  private a2 = 0;
  private x1 = 0;
  private x2 = 0;
  private y1 = 0;
  private y2 = 0;
  private sampleRate: number;

  constructor(mode: BiquadMode, freq: number, q: number, sampleRate: number) {
    this.sampleRate = sampleRate;
    this.tune(mode, freq, q);
  }

  tune(mode: BiquadMode, freq: number, q: number) {
    const f = clamp(freq, 20, this.sampleRate * 0.46);
    const w0 = (2 * Math.PI * f) / this.sampleRate;
    const cosW0 = Math.cos(w0);
    const sinW0 = Math.sin(w0);
    const alpha = sinW0 / (2 * Math.max(0.1, q));
    const a0 = 1 + alpha;

    if (mode === 'lowpass') {
      this.b0 = (1 - cosW0) * 0.5 / a0;
      this.b1 = (1 - cosW0) / a0;
      this.b2 = this.b0;
    } else if (mode === 'highpass') {
      this.b0 = (1 + cosW0) * 0.5 / a0;
      this.b1 = -(1 + cosW0) / a0;
      this.b2 = this.b0;
    } else {
      // Constant 0 dB peak gain bandpass
      this.b0 = (q * alpha) / a0;
      this.b1 = 0;
      this.b2 = -(q * alpha) / a0;
    }
    this.a1 = (-2 * cosW0) / a0;
    this.a2 = (1 - alpha) / a0;
  }

  process(x: number): number {
    const y = this.b0 * x + this.b1 * this.x1 + this.b2 * this.x2 - this.a1 * this.y1 - this.a2 * this.y2;
    this.x2 = this.x1;
    this.x1 = x;
    this.y2 = this.y1;
    this.y1 = Number.isFinite(y) ? y : 0;
    return this.y1;
  }
}

/**
 * Schroeder 4-comb + 2-allpass stone chamber reverberator for authentic Gothic cellar/tomb space.
 */
export function applyChamberReverb(
  input: Float32Array,
  sampleRate: number,
  roomSize = 1.0,
  wetMix = 0.34,
  damping = 0.42
): Float32Array<ArrayBuffer> {
  const n = input.length;
  const out = new Float32Array(n);
  const combMs = [29.7, 37.1, 41.1, 43.7];
  const combBuffers = combMs.map((ms) => new Float32Array(Math.max(32, Math.floor((ms * roomSize * sampleRate) / 1000))));
  const combIdx = new Int32Array(combBuffers.length);
  const combLp = new Float32Array(combBuffers.length);
  const combFeedback = clamp(0.74 + roomSize * 0.09, 0.55, 0.87);

  const apMs = [5.1, 1.7];
  const apBuffers = apMs.map((ms) => new Float32Array(Math.max(16, Math.floor((ms * sampleRate) / 1000))));
  const apIdx = new Int32Array(apBuffers.length);

  const wet = clamp(wetMix, 0, 0.85);
  const dry = 1 - wet * 0.45;

  for (let i = 0; i < n; i++) {
    const x = input[i];
    let combSum = 0;
    for (let c = 0; c < combBuffers.length; c++) {
      const buf = combBuffers[c];
      const idx = combIdx[c];
      const delayed = buf[idx];
      combLp[c] = delayed * (1 - damping) + combLp[c] * damping;
      buf[idx] = x + combLp[c] * combFeedback;
      combIdx[c] = (idx + 1) % buf.length;
      combSum += delayed;
    }
    let apSig = combSum * 0.25;
    for (let a = 0; a < apBuffers.length; a++) {
      const buf = apBuffers[a];
      const idx = apIdx[a];
      const bufOut = buf[idx];
      const g = 0.5;
      buf[idx] = apSig + bufOut * g;
      apSig = bufOut - apSig * g;
      apIdx[a] = (idx + 1) % buf.length;
    }
    out[i] = x * dry + apSig * wet;
  }
  return out;
}

function softLimitInPlace(samples: Float32Array<ArrayBuffer>, drive = 1.15, ceiling = 0.94): Float32Array<ArrayBuffer> {
  let maxAbs = 0;
  for (let i = 0; i < samples.length; i++) {
    const s = Math.tanh(samples[i] * drive) * ceiling;
    samples[i] = s;
    const a = Math.abs(s);
    if (a > maxAbs) maxAbs = a;
  }
  if (maxAbs > ceiling && maxAbs > 0) {
    const scale = ceiling / maxAbs;
    for (let i = 0; i < samples.length; i++) samples[i] *= scale;
  }
  return samples;
}

function addWaterDrop(
  out: Float32Array,
  sampleRate: number,
  startSec: number,
  baseHz: number,
  amp: number
) {
  const startIdx = Math.floor(startSec * sampleRate);
  const durSamples = Math.floor(0.11 * sampleRate);
  for (let k = 0; k < durSamples; k++) {
    const idx = startIdx + k;
    if (idx < 0 || idx >= out.length) break;
    const t = k / sampleRate;
    // Bubble upward chirp signature of real water droplets
    const freq = baseHz * (1 + Math.min(2.6, t * 65));
    const env = Math.sin(Math.min(1, t / 0.004) * Math.PI * 0.5) * Math.exp(-t * 44);
    out[idx] += Math.sin(2 * Math.PI * freq * t) * env * amp;
  }
}

function addEmberCrackle(
  out: Float32Array,
  sampleRate: number,
  startSec: number,
  centerHz: number,
  amp: number,
  rng: PinkNoiseGen
) {
  const startIdx = Math.floor(startSec * sampleRate);
  const len = Math.floor(0.038 * sampleRate);
  const bp = new Biquad('bandpass', centerHz, 3.8, sampleRate);
  for (let k = 0; k < len; k++) {
    const idx = startIdx + k;
    if (idx < 0 || idx >= out.length) break;
    const t = k / sampleRate;
    const env = Math.exp(-t * 155);
    const snap = rng.nextWhite() * env;
    out[idx] += bp.process(snap) * amp;
  }
}

function addBrickImpact(
  out: Float32Array,
  sampleRate: number,
  startSec: number,
  lowHz: number,
  amp: number,
  rng: PinkNoiseGen
) {
  const startIdx = Math.floor(startSec * sampleRate);
  const len = Math.floor(0.32 * sampleRate);
  const gritBp = new Biquad('bandpass', lowHz * 6.5, 1.8, sampleRate);
  for (let k = 0; k < len; k++) {
    const idx = startIdx + k;
    if (idx < 0 || idx >= out.length) break;
    const t = k / sampleRate;
    const body = Math.sin(2 * Math.PI * (lowHz * (0.45 + 0.55 * Math.exp(-t * 28))) * t) * Math.exp(-t * 16);
    const debris = gritBp.process(rng.nextPink()) * Math.exp(-t * 26) * 0.9;
    out[idx] += (body * 0.72 + debris * 0.55) * amp;
  }
}

/**
 * Generates cinema-grade physical-modeling Foley PCM buffer (mono Float32Array in [-0.95, 0.95]).
 * Shared identically by live Web Audio playback and deterministic WAV/MP4 export!
 */
export function synthesizeFoleyBuffer(
  kind: FoleyCueKind,
  sampleRate = 22050,
  variationSeed = 0
): Float32Array<ArrayBuffer> {
  const durations: Record<FoleyCueKind, number> = {
    quill: 1.05,
    drip: 1.15,
    purr: 1.45,
    birds: 1.35,
    glass: 1.1,
    hearth: 1.35,
    fire: 1.45,
    slash: 0.95,
    wind: 1.6,
    creak: 1.15,
    rope: 1.25,
    tavern: 1.3,
    crowd: 1.5,
    bell: 2.35,
    footstep: 1.4,
    axe: 1.15,
    trowel: 1.2,
    tap: 1.35,
    shriek: 1.85,
    collapse: 1.75,
    scratch: 1.15,
    heartbeat: 1.25,
    chime: 1.5,
  };

  const dur = durations[kind] ?? 1.2;
  const n = Math.floor(dur * sampleRate);
  let buf = new Float32Array(n);
  const seed = 0x51a7b3 + variationSeed * 7919 + kind.charCodeAt(0) * 131 + kind.charCodeAt(kind.length - 1) * 17;
  const rng = new PinkNoiseGen(seed);
  const rand = mulberry32(seed ^ 0x9e3779b9);

  if (kind === 'quill') {
    const nibBp = new Biquad('bandpass', 2450, 3.2, sampleRate);
    const strokes = [
      { t0: 0.04, len: 0.24, freq: 2300 },
      { t0: 0.34, len: 0.19, freq: 2750 },
      { t0: 0.62, len: 0.28, freq: 2150 },
    ];
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let s = 0;
      for (const st of strokes) {
        const dt = t - st.t0;
        if (dt >= 0 && dt < st.len) {
          const u = dt / st.len;
          const arch = Math.sin(u * Math.PI);
          const chatter = 0.62 + 0.38 * Math.sin(2 * Math.PI * 31 * dt);
          nibBp.tune('bandpass', st.freq + Math.sin(dt * 18) * 320, 3.4);
          s += nibBp.process(rng.nextPink()) * arch * chatter * 1.45;
        }
      }
      // Subtle inkwell glass touch at end
      const inkDt = t - 0.9;
      if (inkDt >= 0 && inkDt < 0.09) {
        s += Math.sin(2 * Math.PI * 1680 * inkDt) * Math.exp(-inkDt * 42) * 0.14;
      }
      buf[i] = s;
    }
    buf = applyChamberReverb(buf, sampleRate, 0.65, 0.22, 0.45);
  } else if (kind === 'drip') {
    addWaterDrop(buf, sampleRate, 0.06, 690 + rand() * 80, 0.65);
    addWaterDrop(buf, sampleRate, 0.48, 840 + rand() * 90, 0.48);
    addWaterDrop(buf, sampleRate, 0.82, 620 + rand() * 70, 0.32);
    buf = applyChamberReverb(buf, sampleRate, 1.25, 0.52, 0.35);
  } else if (kind === 'purr') {
    const throatLp = new Biquad('lowpass', 420, 1.8, sampleRate);
    const meowBp1 = new Biquad('bandpass', 620, 4.5, sampleRate);
    const meowBp2 = new Biquad('bandpass', 1350, 5.2, sampleRate);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      // 25 Hz biological feline chest purr modulated by breath cycle (inhale/exhale)
      const breath = 0.55 + 0.45 * Math.sin(2 * Math.PI * 0.72 * t);
      const pulse = Math.max(0, Math.sin(2 * Math.PI * 25.5 * t));
      const chest =
        (Math.sin(2 * Math.PI * 25.5 * t) * 0.45 +
          Math.sin(2 * Math.PI * 51 * t) * 0.32 +
          Math.sin(2 * Math.PI * 76.5 * t) * 0.18 +
          rng.nextPink() * 0.28) *
        Math.pow(pulse, 0.7) *
        breath;
      let s = throatLp.process(chest) * 0.75 * Math.min(1, t / 0.08) * Math.min(1, (dur - t) / 0.25);

      // Gentle affectionate trill meow between 0.28s and 0.92s
      const mDt = t - 0.28;
      if (mDt >= 0 && mDt < 0.62) {
        const u = mDt / 0.62;
        const mEnv = Math.sin(u * Math.PI) * Math.exp(-u * 0.9);
        const f0 = 385 + Math.sin(u * Math.PI) * 145;
        let harmonic = 0;
        for (let h = 1; h <= 5; h++) {
          harmonic += Math.sin(2 * Math.PI * f0 * h * mDt) / (h * h);
        }
        meowBp1.tune('bandpass', 580 + u * 260, 4.2);
        meowBp2.tune('bandpass', 1280 + u * 310, 5.0);
        s += (meowBp1.process(harmonic) * 0.55 + meowBp2.process(harmonic) * 0.32 + harmonic * 0.2) * mEnv * 0.62;
      }
      buf[i] = s;
    }
  } else if (kind === 'birds') {
    const chirps = [
      { t0: 0.05, dur: 0.24, f0: 2550, fmRate: 24, fmDepth: 340 },
      { t0: 0.36, dur: 0.28, f0: 2980, fmRate: 19, fmDepth: 420 },
      { t0: 0.74, dur: 0.35, f0: 2740, fmRate: 28, fmDepth: 390 },
    ];
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let s = 0;
      for (const ch of chirps) {
        const dt = t - ch.t0;
        if (dt >= 0 && dt < ch.dur) {
          const env = Math.sin((dt / ch.dur) * Math.PI) * (0.65 + 0.35 * Math.sin(2 * Math.PI * 12 * dt));
          const freq = ch.f0 + Math.sin(2 * Math.PI * ch.fmRate * dt) * ch.fmDepth + dt * 600;
          s += (Math.sin(2 * Math.PI * freq * dt) * 0.8 + Math.sin(2 * Math.PI * freq * 2 * dt) * 0.2) * env * 0.34;
        }
      }
      buf[i] = s;
    }
    buf = applyChamberReverb(buf, sampleRate, 0.75, 0.26, 0.5);
  } else if (kind === 'glass') {
    const partials = [2140, 3490, 4820, 6190];
    const pourBp = new Biquad('bandpass', 640, 2.2, sampleRate);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let s = 0;
      // Sharp bottle clink at t=0.02 and t=0.19
      for (const strike of [0.02, 0.19]) {
        const dt = t - strike;
        if (dt >= 0 && dt < 0.55) {
          for (let p = 0; p < partials.length; p++) {
            s += Math.sin(2 * Math.PI * partials[p] * dt) * Math.exp(-dt * (9 + p * 4)) * (0.28 / (p + 1));
          }
        }
      }
      // Liquid pour & glug bubbles 0.30..0.95s
      const pDt = t - 0.3;
      if (pDt >= 0 && pDt < 0.65) {
        const bubbleFreq = 440 + Math.sin(pDt * 22) * 210 + pDt * 280;
        pourBp.tune('bandpass', bubbleFreq, 3.0);
        const env = Math.sin((pDt / 0.65) * Math.PI);
        s += (pourBp.process(rng.nextPink()) * 1.1 + Math.sin(2 * Math.PI * bubbleFreq * pDt) * 0.08) * env * 0.55;
      }
      buf[i] = s;
    }
    buf = applyChamberReverb(buf, sampleRate, 0.8, 0.22, 0.45);
  } else if (kind === 'hearth') {
    const glowLp = new Biquad('lowpass', 240, 0.8, sampleRate);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const env = Math.sin(Math.min(1, t / 0.18) * Math.PI * 0.5) * Math.min(1, (dur - t) / 0.35);
      buf[i] = glowLp.process(rng.nextPink()) * 0.45 * env;
    }
    for (let c = 0; c < 4; c++) {
      addEmberCrackle(buf, sampleRate, 0.14 + c * 0.28 + rand() * 0.08, 1900 + rand() * 1400, 0.32, rng);
    }
  } else if (kind === 'fire') {
    const roarLp = new Biquad('lowpass', 320, 0.9, sampleRate);
    const flameBp = new Biquad('bandpass', 720, 1.1, sampleRate);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.12) * Math.min(1, (dur - t) / 0.35);
      const surge = 0.72 + 0.28 * Math.sin(2 * Math.PI * 1.9 * t) + 0.14 * Math.sin(2 * Math.PI * 5.3 * t);
      flameBp.tune('bandpass', 580 + Math.sin(t * 3.1) * 190, 1.2);
      const roar = roarLp.process(rng.nextPink()) * 1.15;
      const hiss = flameBp.process(rng.nextPink()) * 0.58;
      buf[i] = (roar + hiss) * surge * env;
    }
    for (let c = 0; c < 11; c++) {
      addEmberCrackle(buf, sampleRate, 0.06 + rand() * 1.15, 2200 + rand() * 2400, 0.55 + rand() * 0.55, rng);
    }
  } else if (kind === 'slash') {
    const whooshBp = new Biquad('bandpass', 1800, 1.6, sampleRate);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let s = 0;
      // Penknife flick click at 0.01s
      if (t < 0.05) {
        s += (Math.sin(2 * Math.PI * 2950 * t) * 0.32 + Math.sin(2 * Math.PI * 4420 * t) * 0.2) * Math.exp(-t * 140);
      }
      // Fast aerodynamic blade sweep 0.06..0.24s
      const wDt = t - 0.06;
      if (wDt >= 0 && wDt < 0.2) {
        whooshBp.tune('bandpass', 2400 * Math.exp(-wDt * 9) + 380, 1.8);
        s += whooshBp.process(rng.nextPink()) * Math.sin((wDt / 0.2) * Math.PI) * 1.6;
      }
      // Sharp impact + metallic blade sing
      const cutDt = t - 0.14;
      if (cutDt >= 0 && cutDt < 0.25) {
        s += Math.sin(2 * Math.PI * (120 * Math.exp(-cutDt * 18) + 36) * cutDt) * Math.exp(-cutDt * 22) * 0.72;
        s += Math.sin(2 * Math.PI * 1920 * cutDt) * Math.exp(-cutDt * 18) * 0.16;
      }
      // Realistic startled feline cry burst 0.24..0.72s
      const cryDt = t - 0.24;
      if (cryDt >= 0 && cryDt < 0.52) {
        const u = cryDt / 0.52;
        const cryFreq = 760 + Math.sin(u * Math.PI) * 440 - u * 210;
        const form = Math.sin(u * Math.PI) * Math.exp(-u * 1.8);
        const h =
          Math.sin(2 * Math.PI * cryFreq * cryDt) * 0.5 +
          Math.sin(2 * Math.PI * cryFreq * 2 * cryDt) * 0.32 +
          Math.sin(2 * Math.PI * cryFreq * 3 * cryDt) * 0.18;
        s += h * form * 0.45;
      }
      buf[i] = s;
    }
    buf = applyChamberReverb(buf, sampleRate, 0.85, 0.24, 0.4);
  } else if (kind === 'wind') {
    const g1 = new Biquad('bandpass', 320, 2.8, sampleRate);
    const g2 = new Biquad('bandpass', 740, 4.5, sampleRate);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const env = Math.sin(Math.min(1, t / 0.25) * Math.PI * 0.5) * Math.min(1, (dur - t) / 0.35);
      const swell = 0.5 + 0.5 * Math.sin(2 * Math.PI * 0.65 * t - 0.7);
      g1.tune('bandpass', 250 + swell * 240, 2.6);
      g2.tune('bandpass', 680 + Math.sin(t * 2.1) * 280, 4.2);
      const pink = rng.nextPink();
      buf[i] = (g1.process(pink) * 0.9 + g2.process(pink) * 0.45 * swell) * env;
    }
  } else if (kind === 'creak') {
    const body1 = new Biquad('bandpass', 290, 4.0, sampleRate);
    const body2 = new Biquad('bandpass', 640, 5.2, sampleRate);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const env = Math.sin(Math.min(1, t / 0.08) * Math.PI * 0.5) * Math.min(1, (dur - t) / 0.2);
      // Stick-slip impulse repetition slowing dynamically as timber yields
      const slipHz = Math.max(12, 52 * Math.exp(-t * 1.45) + 8 * Math.sin(t * 9));
      phase += slipHz / sampleRate;
      const imp = phase >= 1 ? 1.0 : 0.0;
      if (phase >= 1) phase -= 1;
      const excitation = imp * 2.2 + rng.nextPink() * 0.08;
      buf[i] = (body1.process(excitation) * 0.85 + body2.process(excitation) * 0.55) * env;
    }
    buf = applyChamberReverb(buf, sampleRate, 0.9, 0.28, 0.4);
  } else if (kind === 'rope') {
    const fiberBp = new Biquad('bandpass', 480, 3.6, sampleRate);
    const whooshBp = new Biquad('bandpass', 360, 1.8, sampleRate);
    let slipPhase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.08) * Math.min(1, (dur - t) / 0.22);
      // Hemp fiber tension creak + cold wind
      const tensionHz = 28 + 16 * Math.sin(2 * Math.PI * 1.4 * t);
      slipPhase += tensionHz / sampleRate;
      const impulse = slipPhase >= 1 ? 1.4 : 0;
      if (slipPhase >= 1) slipPhase -= 1;
      fiberBp.tune('bandpass', 380 + Math.sin(t * 4.5) * 140, 3.8);
      whooshBp.tune('bandpass', 300 + Math.sin(t * 2.2) * 180, 1.9);
      const fiber = fiberBp.process(impulse + rng.nextPink() * 0.14);
      const air = whooshBp.process(rng.nextPink()) * 0.72;
      buf[i] = (fiber * 0.75 + air) * env;
    }
    buf = applyChamberReverb(buf, sampleRate, 0.95, 0.25, 0.45);
  } else if (kind === 'tavern') {
    const chatterBp = new Biquad('bandpass', 620, 1.9, sampleRate);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let s = 0;
      // Oak barrel / table thud at t=0.04
      if (t >= 0.04 && t < 0.34) {
        const dt = t - 0.04;
        s += Math.sin(2 * Math.PI * (96 * Math.exp(-dt * 12) + 46) * dt) * Math.exp(-dt * 14) * 0.65;
      }
      // Tankard / glass double clink at 0.26s & 0.34s
      for (const clinkAt of [0.26, 0.34]) {
        const dt = t - clinkAt;
        if (dt >= 0 && dt < 0.35) {
          s +=
            (Math.sin(2 * Math.PI * 1840 * dt) * 0.24 + Math.sin(2 * Math.PI * 2960 * dt) * 0.16) *
            Math.exp(-dt * 16);
        }
      }
      // Low murmur swell
      const murmurMod = 0.55 + 0.45 * Math.sin(2 * Math.PI * 3.8 * t);
      s += chatterBp.process(rng.nextPink()) * murmurMod * 0.55 * Math.min(1, (dur - t) / 0.25);
      buf[i] = s;
    }
    buf = applyChamberReverb(buf, sampleRate, 0.88, 0.28, 0.42);
  } else if (kind === 'crowd') {
    const f1 = new Biquad('bandpass', 380, 2.2, sampleRate);
    const f2 = new Biquad('bandpass', 760, 2.6, sampleRate);
    const f3 = new Biquad('bandpass', 1420, 3.0, sampleRate);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const env = Math.min(1, t / 0.14) * Math.min(1, (dur - t) / 0.32);
      const pink = rng.nextPink();
      const syll1 = 0.5 + 0.5 * Math.sin(2 * Math.PI * 4.3 * t);
      const syll2 = 0.5 + 0.5 * Math.sin(2 * Math.PI * 6.1 * t + 1.3);
      const syll3 = 0.5 + 0.5 * Math.sin(2 * Math.PI * 3.1 * t + 2.4);
      buf[i] = (f1.process(pink) * syll1 * 0.8 + f2.process(pink) * syll2 * 0.72 + f3.process(pink) * syll3 * 0.48) * env;
    }
    buf = applyChamberReverb(buf, sampleRate, 1.05, 0.35, 0.45);
  } else if (kind === 'bell') {
    // Classic minor-third carillon bronze funeral bell partials at 196 Hz (G3)
    const f0 = 196.0;
    const partials: [number, number, number][] = [
      [0.5, 0.55, 0.85], // hum
      [1.0, 0.85, 1.15], // prime
      [1.189, 0.65, 1.4], // minor third tierce
      [1.504, 0.45, 1.8], // quint
      [2.0, 0.5, 2.2], // nominal
      [2.514, 0.26, 3.1],
      [3.01, 0.18, 4.0],
      [4.12, 0.12, 5.5],
    ];
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let s = 0;
      if (t < 0.03) {
        s += rng.nextWhite() * Math.exp(-t * 150) * 0.42;
      }
      for (const [ratio, amp, decay] of partials) {
        const f = f0 * ratio;
        // Slight beating detuned pair for authentic cast bronze shimmer
        s += (Math.sin(2 * Math.PI * f * t) + 0.5 * Math.sin(2 * Math.PI * (f + 0.7) * t)) * Math.exp(-t * decay) * amp * 0.25;
      }
      buf[i] = s;
    }
    buf = applyChamberReverb(buf, sampleRate, 1.35, 0.42, 0.38);
  } else if (kind === 'footstep') {
    const scuffBp = new Biquad('bandpass', 1080, 1.6, sampleRate);
    const steps = [0.05, 0.48, 0.92];
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let s = 0;
      for (let stIdx = 0; stIdx < steps.length; stIdx++) {
        const dt = t - steps[stIdx];
        if (dt >= 0 && dt < 0.28) {
          const pitchDrop = (118 - stIdx * 6) * Math.exp(-dt * 26) + 46;
          const heel = Math.sin(2 * Math.PI * pitchDrop * dt) * Math.exp(-dt * 24) * 0.7;
          const grit = scuffBp.process(rng.nextPink()) * Math.exp(-dt * 32) * 0.55;
          // Subtle iron lantern clink on alternate step
          const lantern = stIdx === 1 ? Math.sin(2 * Math.PI * 2420 * dt) * Math.exp(-dt * 22) * 0.11 : 0;
          s += heel + grit + lantern;
        }
      }
      buf[i] = s;
    }
    buf = applyChamberReverb(buf, sampleRate, 1.25, 0.45, 0.38);
  } else if (kind === 'axe') {
    const swingBp = new Biquad('bandpass', 720, 1.8, sampleRate);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let s = 0;
      // Heavy wind whistle of descending axe 0.02..0.22s
      if (t >= 0.02 && t < 0.24) {
        const dt = t - 0.02;
        swingBp.tune('bandpass', 920 - dt * 2400, 1.9);
        s += swingBp.process(rng.nextPink()) * Math.sin((dt / 0.22) * Math.PI) * 1.4;
      }
      // Brutal bone/timber impact at 0.22s
      const hitDt = t - 0.22;
      if (hitDt >= 0 && hitDt < 0.45) {
        const punch = Math.sin(2 * Math.PI * (128 * Math.exp(-hitDt * 24) + 34) * hitDt) * Math.exp(-hitDt * 13) * 0.92;
        const crack = rng.nextPink() * Math.exp(-hitDt * 42) * 0.65;
        const steelRing = Math.sin(2 * Math.PI * 1680 * hitDt) * Math.exp(-hitDt * 14) * 0.16;
        s += punch + crack + steelRing;
      }
      buf[i] = s;
    }
    buf = applyChamberReverb(buf, sampleRate, 1.2, 0.42, 0.36);
  } else if (kind === 'trowel') {
    const scrapeBp = new Biquad('bandpass', 1850, 2.2, sampleRate);
    const scrapes = [
      { t0: 0.04, len: 0.32, f0: 1500, f1: 2300 },
      { t0: 0.44, len: 0.28, f0: 2100, f1: 1450 },
      { t0: 0.80, len: 0.22, f0: 1700, f1: 2500 },
    ];
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let s = 0;
      for (const sc of scrapes) {
        const dt = t - sc.t0;
        if (dt >= 0 && dt < sc.len) {
          const u = dt / sc.len;
          scrapeBp.tune('bandpass', sc.f0 + (sc.f1 - sc.f0) * u, 2.3);
          s += scrapeBp.process(rng.nextPink()) * Math.sin(u * Math.PI) * 1.15;
        }
      }
      // Brick tap with iron blade at t=0.72
      const tapDt = t - 0.72;
      if (tapDt >= 0 && tapDt < 0.24) {
        s +=
          Math.sin(2 * Math.PI * 2650 * tapDt) * Math.exp(-tapDt * 24) * 0.22 +
          Math.sin(2 * Math.PI * 175 * tapDt) * Math.exp(-tapDt * 20) * 0.45;
      }
      buf[i] = s;
    }
    buf = applyChamberReverb(buf, sampleRate, 1.15, 0.4, 0.4);
  } else if (kind === 'tap') {
    // 3 crisp cane strikes on hollow brick chimney wall
    const gritBp = new Biquad('bandpass', 1350, 2.2, sampleRate);
    const hits = [0.04, 0.32, 0.64];
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let s = 0;
      for (let idx = 0; idx < hits.length; idx++) {
        const dt = t - hits[idx];
        if (dt >= 0 && dt < 0.35) {
          // Hardwood tip transient + hollow brick cavity modes (142 Hz, 248 Hz)
          const tip = Math.sin(2 * Math.PI * (420 * Math.exp(-dt * 45) + 190) * dt) * Math.exp(-dt * 38) * 0.55;
          const cavity =
            (Math.sin(2 * Math.PI * 142 * dt) * 0.62 + Math.sin(2 * Math.PI * 248 * dt) * 0.34) *
            Math.exp(-dt * 12.5);
          const grit = gritBp.process(rng.nextPink()) * Math.exp(-dt * 40) * 0.42;
          s += (tip + cavity + grit) * (idx === 2 ? 1.05 : 0.9);
        }
      }
      buf[i] = s;
    }
    buf = applyChamberReverb(buf, sampleRate, 1.3, 0.52, 0.34);
  } else if (kind === 'shriek') {
    // Multi-formant feline/demonic wail rising from behind the bricked wall
    const f1 = new Biquad('bandpass', 780, 4.0, sampleRate);
    const f2 = new Biquad('bandpass', 1520, 4.8, sampleRate);
    const f3 = new Biquad('bandpass', 2680, 5.5, sampleRate);
    let phase = 0;
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const u = t / dur;
      // Rises from veiled muffled sob into harrowing wail, then trails into tomb echo
      const ampEnv =
        t < 0.32
          ? (t / 0.32) * 0.45
          : t < 0.85
          ? 0.45 + ((t - 0.32) / 0.53) * 0.55
          : Math.max(0, Math.exp(-(t - 0.85) * 2.2));
      const vib = Math.sin(2 * Math.PI * 7.2 * t) * (18 + u * 26);
      const baseHz =
        t < 0.35
          ? 340 + (t / 0.35) * 150
          : t < 0.95
          ? 490 + ((t - 0.35) / 0.6) * 320
          : 810 - ((t - 0.95) / (dur - 0.95)) * 390;
      const pitch = baseHz + vib;
      phase += pitch / sampleRate;
      if (phase >= 1) phase -= 1;

      // Rich saw-like glottal spectrum (band-limited 7 harmonics) + breath rasp
      let glottal = rng.nextPink() * 0.28;
      for (let h = 1; h <= 7; h++) {
        glottal += Math.sin(2 * Math.PI * phase * h) * (0.7 / Math.pow(h, 0.85));
      }
      f1.tune('bandpass', 720 + u * 340, 3.8);
      f2.tune('bandpass', 1420 + u * 480, 4.5);
      f3.tune('bandpass', 2480 + u * 520, 5.2);
      const shaped = f1.process(glottal) * 0.58 + f2.process(glottal) * 0.42 + f3.process(glottal) * 0.24;
      buf[i] = shaped * ampEnv * 0.72;
    }
    buf = applyChamberReverb(buf, sampleRate, 1.38, 0.55, 0.32);
  } else if (kind === 'collapse') {
    // 13 staggered brick/masonry impacts + sub-bass wall crash + mortar debris cascade
    const brickTimes = [0.02, 0.06, 0.11, 0.17, 0.24, 0.31, 0.39, 0.48, 0.59, 0.72, 0.86, 1.02, 1.18];
    for (let idx = 0; idx < brickTimes.length; idx++) {
      const weight = idx < 5 ? 0.85 : 0.72 - idx * 0.035;
      addBrickImpact(buf, sampleRate, brickTimes[idx], 56 + (idx % 4) * 24, weight, rng);
    }
    const rubbleBp = new Biquad('bandpass', 620, 1.1, sampleRate);
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const rumble = Math.sin(2 * Math.PI * (44 - Math.min(18, t * 12)) * t) * Math.exp(-t * 1.9) * 0.38;
      const dust = rubbleBp.process(rng.nextPink()) * Math.exp(-t * 2.1) * 0.55;
      buf[i] += rumble + dust;
    }
    buf = applyChamberReverb(buf, sampleRate, 1.35, 0.45, 0.38);
  } else if (kind === 'scratch') {
    // Cloth/wood feline clawing texture + tense ragged breath
    const clawBp = new Biquad('bandpass', 2100, 2.8, sampleRate);
    const breathBp = new Biquad('bandpass', 680, 1.8, sampleRate);
    const strokes = [0.08, 0.46];
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let s = 0;
      for (const st of strokes) {
        const dt = t - st;
        if (dt >= 0 && dt < 0.24) {
          clawBp.tune('bandpass', 1850 + dt * 1600, 3.0);
          s += clawBp.process(rng.nextPink()) * Math.sin((dt / 0.24) * Math.PI) * 1.15;
        }
      }
      const breathEnv = Math.sin(Math.min(1, t / 0.35) * Math.PI * 0.5) * Math.min(1, (dur - t) / 0.3);
      s += breathBp.process(rng.nextPink()) * 0.38 * breathEnv;
      buf[i] = s;
    }
    buf = applyChamberReverb(buf, sampleRate, 0.75, 0.24, 0.45);
  } else if (kind === 'heartbeat') {
    // Visceral two-beat psychological pulse (lub-dub)
    const hits = [
      { at: 0.06, startHz: 74, amp: 0.72 },
      { at: 0.28, startHz: 58, amp: 0.52 },
      { at: 0.76, startHz: 72, amp: 0.68 },
      { at: 0.98, startHz: 56, amp: 0.48 },
    ];
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      let s = 0;
      for (const h of hits) {
        const dt = t - h.at;
        if (dt >= 0 && dt < 0.22) {
          const f = h.startHz * Math.exp(-dt * 8) + 28;
          s += Math.sin(2 * Math.PI * f * dt) * Math.sin(Math.min(1, dt / 0.015) * Math.PI * 0.5) * Math.exp(-dt * 15) * h.amp;
        }
      }
      buf[i] = s;
    }
    buf = applyChamberReverb(buf, sampleRate, 0.85, 0.22, 0.5);
  } else {
    // 'chime': Deep gothic resonant chordal punctuation (D3 + A3 + F4 shimmer)
    for (let i = 0; i < n; i++) {
      const t = i / sampleRate;
      const env = Math.sin(Math.min(1, t / 0.025) * Math.PI * 0.5) * Math.exp(-t * 2.4);
      buf[i] =
        (Math.sin(2 * Math.PI * 146.83 * t) * 0.45 +
          Math.sin(2 * Math.PI * 220.0 * t) * 0.3 +
          Math.sin(2 * Math.PI * 293.66 * t) * 0.18 +
          Math.sin(2 * Math.PI * 349.23 * t) * 0.1) *
        env;
    }
    buf = applyChamberReverb(buf, sampleRate, 1.25, 0.42, 0.4);
  }

  return softLimitInPlace(buf, 1.15, 0.94);
}

/**
 * Generates calm, ordered, low-fatigue atmospheric room-tone beds for each diorama set.
 * Periodic mechanical pings (clock ticks, crickets, mug clinks) are excluded from the bed so
 * room ambience supports dialogue and ordered Foley cues without auditory clutter.
 */
export function synthesizeSetAmbienceLoop(
  setId: SetId,
  durationSec = 8.0,
  sampleRate = 22050
): Float32Array<ArrayBuffer> {
  const n = Math.max(sampleRate, Math.floor(durationSec * sampleRate));
  const xfSamples = Math.min(Math.floor(0.35 * sampleRate), Math.floor(n * 0.18));
  const nTotal = n + xfSamples;
  const raw = new Float32Array(nTotal);
  const seed = 0x71c3a1 + setId.charCodeAt(0) * 997 + setId.charCodeAt(setId.length - 1) * 53;
  const rng = new PinkNoiseGen(seed);
  const rand = mulberry32(seed ^ 0xa5a55a5a);

  if (setId === 'cell') {
    // Quiet subterranean stone stillness + single distant water drop in reverb
    const airLp = new Biquad('lowpass', 155, 1.0, sampleRate);
    const draftBp = new Biquad('bandpass', 290, 2.8, sampleRate);
    for (let i = 0; i < nTotal; i++) {
      const t = i / sampleRate;
      const p = rng.nextPink();
      const draftMod = 0.55 + 0.45 * Math.sin((2 * Math.PI * t) / durationSec);
      raw[i] = airLp.process(p) * 0.46 + draftBp.process(p) * 0.11 * draftMod;
    }
    addWaterDrop(raw, sampleRate, durationSec * 0.44, 650, 0.16);
    const rev = applyChamberReverb(raw, sampleRate, 1.18, 0.42, 0.44);
    raw.set(rev);
  } else if (setId === 'parlor') {
    // Warm domestic room tone with soft distant hearth warmth (no intrusive clock ticks)
    const hearthLp = new Biquad('lowpass', 240, 0.85, sampleRate);
    const roomBp = new Biquad('bandpass', 520, 1.2, sampleRate);
    for (let i = 0; i < nTotal; i++) {
      const t = i / sampleRate;
      const p = rng.nextPink();
      const warmth = 0.78 + 0.22 * Math.sin((2 * Math.PI * 2 * t) / durationSec);
      raw[i] = (hearthLp.process(p) * 0.42 + roomBp.process(p) * 0.1) * warmth;
    }
    for (let k = 0; k < 3; k++) {
      addEmberCrackle(raw, sampleRate, 0.7 + rand() * Math.max(0.5, durationSec - 1.4), 1950 + rand() * 1200, 0.14, rng);
    }
  } else if (setId === 'garden') {
    // Cool night air and gentle foliage rustle (no metronomic cricket)
    const breezeBp = new Biquad('bandpass', 310, 1.9, sampleRate);
    const leafBp = new Biquad('bandpass', 880, 1.8, sampleRate);
    for (let i = 0; i < nTotal; i++) {
      const t = i / sampleRate;
      const p = rng.nextPink();
      const gust = 0.52 + 0.48 * Math.sin((2 * Math.PI * t) / durationSec);
      breezeBp.tune('bandpass', 250 + gust * 140, 1.9);
      raw[i] = breezeBp.process(p) * (0.36 + 0.22 * gust) + leafBp.process(p) * 0.1 * gust;
    }
  } else if (setId === 'fire') {
    // Controlled hearth-blaze bed that supports urgency without drowning dialogue
    const roarLp = new Biquad('lowpass', 270, 0.9, sampleRate);
    const flameBp = new Biquad('bandpass', 640, 1.2, sampleRate);
    for (let i = 0; i < nTotal; i++) {
      const t = i / sampleRate;
      const p = rng.nextPink();
      const roarMod = 0.78 + 0.22 * Math.sin((2 * Math.PI * 3 * t) / durationSec);
      flameBp.tune('bandpass', 560 + Math.sin(t * 3.8) * 140, 1.3);
      raw[i] = (roarLp.process(p) * 0.72 + flameBp.process(p) * 0.28) * roarMod;
    }
    for (let k = 0; k < 10; k++) {
      addEmberCrackle(raw, sampleRate, 0.2 + rand() * Math.max(0.5, durationSec - 0.4), 1900 + rand() * 2000, 0.24, rng);
    }
  } else if (setId === 'ruins') {
    // Desolate cold wind over charred masonry
    const howlBp = new Biquad('bandpass', 330, 3.2, sampleRate);
    const ashLp = new Biquad('lowpass', 190, 0.9, sampleRate);
    for (let i = 0; i < nTotal; i++) {
      const t = i / sampleRate;
      const p = rng.nextPink();
      const swell = 0.55 + 0.45 * Math.sin((2 * Math.PI * t) / durationSec);
      howlBp.tune('bandpass', 270 + swell * 160, 3.4);
      raw[i] = ashLp.process(p) * 0.36 + howlBp.process(p) * (0.2 + 0.22 * swell);
    }
    for (let k = 0; k < 2; k++) {
      addEmberCrackle(raw, sampleRate, 0.8 + rand() * Math.max(0.5, durationSec - 1.6), 2100 + rand() * 900, 0.12, rng);
    }
  } else if (setId === 'tavern') {
    // Muffled low tavern room tone (mug clinks live in Foley cues only)
    const roomLp = new Biquad('lowpass', 180, 1.0, sampleRate);
    const crowd1 = new Biquad('bandpass', 410, 2.2, sampleRate);
    const crowd2 = new Biquad('bandpass', 780, 2.6, sampleRate);
    for (let i = 0; i < nTotal; i++) {
      const t = i / sampleRate;
      const p = rng.nextPink();
      const syll = 0.62 + 0.38 * Math.sin((2 * Math.PI * 5 * t) / durationSec);
      const syll2 = 0.62 + 0.38 * Math.sin((2 * Math.PI * 7 * t) / durationSec + 1.4);
      raw[i] = roomLp.process(p) * 0.4 + crowd1.process(p) * 0.2 * syll + crowd2.process(p) * 0.12 * syll2;
    }
  } else {
    // 'cellar': Deep subterranean quiet pressure (drops/taps come from dramatic cues)
    const subLp = new Biquad('lowpass', 125, 1.1, sampleRate);
    const vaultBp = new Biquad('bandpass', 235, 2.4, sampleRate);
    for (let i = 0; i < nTotal; i++) {
      const t = i / sampleRate;
      const p = rng.nextPink();
      const pulse = 0.72 + 0.28 * Math.sin((2 * Math.PI * t) / durationSec);
      raw[i] = subLp.process(p) * 0.56 + vaultBp.process(p) * 0.14 * pulse;
    }
    const rev = applyChamberReverb(raw, sampleRate, 1.3, 0.42, 0.42);
    raw.set(rev);
  }

  // True overlap-add loop crossfade: out[n-1] -> raw[n] === out[0] for zero click on repeat
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    if (i < xfSamples) {
      const fadeIn = i / xfSamples;
      out[i] = raw[i] * fadeIn + raw[n + i] * (1 - fadeIn);
    } else {
      out[i] = raw[i];
    }
  }

  return softLimitInPlace(out, 1.0, 0.72);
}
