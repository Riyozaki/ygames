// Procedural sound design — zero assets (RESEARCH §2.8): every take is
// rendered once at startup through OfflineAudioContext, then played from a
// small pool with pitch/volume offsets (audio-design: SFX variation, no
// machine-gun repeats). Pure builders; no AudioContext is touched at import.

import { Rng } from '../core/rng';

export type FootKind = 'carpet' | 'concrete';
export type StingerKind = 'knock' | 'slam' | 'scrape' | 'pop';
export type GentleKind = 'creak' | 'drip';

export const FOOT_KINDS: FootKind[] = ['carpet', 'concrete'];
export const STINGER_KINDS: StingerKind[] = ['knock', 'slam', 'scrape', 'pop'];
export const GENTLE_KINDS: GentleKind[] = ['creak', 'drip'];

/** slider 0..1 → gain (square law per audio-design; true silence at 0) */
export function sliderToGain(v: number): number {
  if (v <= 0) return 0;
  return Math.min(1, v * v);
}

/** pick a take different from the last (avoid immediate repeats) */
export function pickTake(count: number, last: number, rng: Rng): number {
  if (count <= 1) return 0;
  let i = rng.int(0, count - 1);
  if (i === last) i = (i + 1 + rng.int(0, count - 2)) % count;
  return i;
}

/** seconds until the next rare stinger (п.24 — редкие резкие звуки) */
export function nextStingerDelay(rng: Rng, quiet: boolean): number {
  const base = rng.range(45, 130);
  return quiet ? base * 1.6 : base;
}

/** seconds until the next subtle ambience event (creaks/drips — «живой» воздух) */
export function nextGentleDelay(rng: Rng): number {
  return rng.range(11, 34);
}

function noiseBuffer(ctx: OfflineAudioContext | AudioContext, seconds: number, rng: Rng): AudioBuffer {
  const len = Math.ceil(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let b0 = 0;
  let b1 = 0;
  for (let i = 0; i < len; i++) {
    const w = rng.range(-1, 1);
    // slight brown-ish tilt keeps noise less hissy
    b0 = 0.985 * b0 + 0.015 * w;
    b1 = 0.72 * b1 + 0.28 * w;
    d[i] = b1 * 0.7 + b0 * 1.6;
  }
  return buf;
}

function env(g: GainNode, peak: number, attack: number, dur: number): void {
  g.gain.setValueAtTime(0.0001, 0);
  g.gain.exponentialRampToValueAtTime(peak, attack);
  g.gain.exponentialRampToValueAtTime(0.0001, dur);
}

/** render one footstep take: carpet = soft thump+fabric rustle, concrete = heel click + body + short tail */
export async function renderFootTake(
  kind: FootKind,
  rng: Rng,
): Promise<AudioBuffer> {
  const sr = 44100;
  const dur = kind === 'carpet' ? 0.2 : 0.18;
  const off = new OfflineAudioContext(1, Math.ceil(sr * dur), sr);

  // main noise body
  const src = off.createBufferSource();
  src.buffer = noiseBuffer(off, dur, rng);
  src.playbackRate.value = rng.range(0.9, 1.1);

  const filter = off.createBiquadFilter();
  const body = off.createGain();
  if (kind === 'carpet') {
    // soft pile: dark burst with a fabric rustle on top
    filter.type = 'lowpass';
    filter.frequency.value = rng.range(550, 950);
    filter.Q.value = 0.6;
    env(body, 0.95, 0.003, dur - 0.02);

    const rustle = off.createBufferSource();
    rustle.buffer = noiseBuffer(off, 0.1, rng);
    const rf = off.createBiquadFilter();
    rf.type = 'highpass';
    rf.frequency.value = 2600;
    const rg = off.createGain();
    env(rg, 0.22, 0.006, 0.1);
    rustle.connect(rf).connect(rg).connect(off.destination);
    rustle.start(0.01);

    const thump = off.createOscillator();
    thump.type = 'sine';
    thump.frequency.setValueAtTime(rng.range(78, 96), 0);
    thump.frequency.exponentialRampToValueAtTime(48, 0.12);
    const tg = off.createGain();
    env(tg, 0.8, 0.005, 0.14);
    thump.connect(tg).connect(off.destination);
    thump.start(0);
    thump.stop(dur);
  } else {
    // concrete: sharp heel, mid body, tiny room tail (comb)
    filter.type = 'bandpass';
    filter.frequency.value = rng.range(1800, 3200);
    filter.Q.value = 0.9;
    env(body, 0.8, 0.002, 0.09);

    const thud = off.createOscillator();
    thud.type = 'sine';
    thud.frequency.setValueAtTime(rng.range(120, 150), 0);
    thud.frequency.exponentialRampToValueAtTime(70, 0.08);
    const dg = off.createGain();
    env(dg, 0.55, 0.004, 0.1);
    thud.connect(dg).connect(off.destination);
    thud.start(0);
    thud.stop(dur);

    // short comb tail = small room reflection
    const delay = off.createDelay(0.2);
    delay.delayTime.value = rng.range(0.03, 0.055);
    const fb = off.createGain();
    fb.gain.value = 0.35;
    const tailLp = off.createBiquadFilter();
    tailLp.type = 'lowpass';
    tailLp.frequency.value = 2400;
    body.connect(delay);
    delay.connect(tailLp).connect(fb).connect(delay);
    const wet = off.createGain();
    wet.gain.value = 0.4;
    delay.connect(wet).connect(off.destination);
  }

  src.connect(filter).connect(body).connect(off.destination);
  src.start(0, rng.range(0, 0.3));

  return off.startRendering();
}

/** render one rare stinger take (п.24) */
export async function renderStingerTake(
  kind: StingerKind,
  rng: Rng,
): Promise<AudioBuffer> {
  const sr = 44100;
  const dur = kind === 'scrape' ? 1.0 : kind === 'slam' ? 0.6 : 0.45;
  const off = new OfflineAudioContext(1, Math.ceil(sr * dur), sr);

  if (kind === 'knock') {
    // metallic pipe knock: two resonant partials + noise tick
    for (const f of [830, 1317]) {
      const o = off.createOscillator();
      o.type = 'sine';
      o.frequency.value = f * rng.range(0.98, 1.02);
      const g = off.createGain();
      env(g, 0.35, 0.003, 0.3);
      o.connect(g).connect(off.destination);
      o.start(rng.range(0, 0.01));
      o.stop(dur);
    }
    tick(off, rng, 2200, 0.3, 0.05);
  } else if (kind === 'slam') {
    // distant door slam: low thump + rattle taps
    const o = off.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(95, 0);
    o.frequency.exponentialRampToValueAtTime(38, 0.25);
    const g = off.createGain();
    env(g, 0.9, 0.006, 0.5);
    o.connect(g).connect(off.destination);
    o.start(0);
    o.stop(dur);
    const n = off.createBufferSource();
    n.buffer = noiseBuffer(off, 0.2, rng);
    const f = off.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 900;
    const ng = off.createGain();
    env(ng, 0.5, 0.004, 0.2);
    n.connect(f).connect(ng).connect(off.destination);
    n.start(0.01);
    for (let i = 0; i < 3; i++) tick(off, rng, 1400, 0.16, 0.16 + i * 0.07);
  } else if (kind === 'scrape') {
    // chair-drag scrape: gliding tone through a bandpass
    const o = off.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(rng.range(240, 330), 0);
    o.frequency.exponentialRampToValueAtTime(rng.range(70, 110), dur - 0.05);
    const f = off.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.setValueAtTime(700, 0);
    f.frequency.exponentialRampToValueAtTime(320, dur - 0.05);
    f.Q.value = 3.5;
    const g = off.createGain();
    g.gain.setValueAtTime(0.0001, 0);
    g.gain.exponentialRampToValueAtTime(0.4, 0.25);
    g.gain.exponentialRampToValueAtTime(0.0001, dur - 0.02);
    o.connect(f).connect(g).connect(off.destination);
    o.start(0);
    o.stop(dur);
  } else {
    // electrical pop/crackle (лампа)
    tick(off, rng, 3600, 0.5, 0.005);
    tick(off, rng, 1900, 0.35, 0.05);
    const n = off.createBufferSource();
    n.buffer = noiseBuffer(off, 0.06, rng);
    const f = off.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 2500;
    const g = off.createGain();
    env(g, 0.55, 0.002, 0.06);
    n.connect(f).connect(g).connect(off.destination);
    n.start(0.02);
  }

  return off.startRendering();
}

function tick(off: OfflineAudioContext, rng: Rng, freq: number, peak: number, at: number): void {
  const n = off.createBufferSource();
  n.buffer = noiseBuffer(off, 0.04, rng);
  const f = off.createBiquadFilter();
  f.type = 'bandpass';
  f.frequency.value = freq;
  f.Q.value = 2;
  const g = off.createGain();
  env(g, peak, 0.002, 0.04);
  n.connect(f).connect(g).connect(off.destination);
  n.start(at);
}

/** subtle ambience events: wood creak / water drip (живой воздух, не гул) */
export async function renderGentleTake(kind: GentleKind, rng: Rng): Promise<AudioBuffer> {
  const sr = 44100;
  const dur = kind === 'creak' ? 0.9 : 0.5;
  const off = new OfflineAudioContext(1, Math.ceil(sr * dur), sr);
  if (kind === 'creak') {
    // slow wobbling wood tone
    const o = off.createOscillator();
    o.type = 'sawtooth';
    const f0 = rng.range(170, 260);
    o.frequency.setValueAtTime(f0, 0);
    o.frequency.linearRampToValueAtTime(f0 * rng.range(0.82, 0.94), dur * 0.7);
    o.frequency.linearRampToValueAtTime(f0 * 0.78, dur);
    const vibr = off.createOscillator();
    vibr.frequency.value = rng.range(5, 9);
    const vibrG = off.createGain();
    vibrG.gain.value = f0 * 0.03;
    vibr.connect(vibrG).connect(o.frequency);
    const f = off.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = f0 * 2.2;
    f.Q.value = 4;
    const g = off.createGain();
    g.gain.setValueAtTime(0.0001, 0);
    g.gain.exponentialRampToValueAtTime(0.3, 0.18);
    g.gain.exponentialRampToValueAtTime(0.0001, dur - 0.05);
    o.connect(f).connect(g).connect(off.destination);
    o.start(0);
    vibr.start(0);
    o.stop(dur);
    vibr.stop(dur);
  } else {
    // water drip: pitched ping + tiny splash tick
    const o = off.createOscillator();
    o.type = 'sine';
    const f0 = rng.range(850, 1500);
    o.frequency.setValueAtTime(f0, 0);
    o.frequency.exponentialRampToValueAtTime(f0 * 0.6, 0.12);
    const g = off.createGain();
    env(g, 0.4, 0.004, 0.22);
    o.connect(g).connect(off.destination);
    o.start(0);
    o.stop(0.3);
    tick(off, rng, 4200, 0.16, 0.005);
  }
  return off.startRendering();
}

/** breathing cycle takes (exhaustion, GradeState) */
export async function renderBreathTake(dir: 'in' | 'out', rng: Rng): Promise<AudioBuffer> {
  const sr = 44100;
  const dur = dir === 'in' ? 0.5 : 0.6;
  const off = new OfflineAudioContext(1, Math.ceil(sr * dur), sr);
  const n = off.createBufferSource();
  n.buffer = noiseBuffer(off, dur, rng);
  const f = off.createBiquadFilter();
  f.type = 'bandpass';
  f.Q.value = 1.4;
  if (dir === 'in') {
    f.frequency.setValueAtTime(480, 0);
    f.frequency.exponentialRampToValueAtTime(1350, dur - 0.05);
  } else {
    f.frequency.setValueAtTime(1200, 0);
    f.frequency.exponentialRampToValueAtTime(380, dur - 0.05);
  }
  const g = off.createGain();
  const peak = dir === 'in' ? 0.5 : 0.42;
  g.gain.setValueAtTime(0.0001, 0);
  g.gain.exponentialRampToValueAtTime(peak, dur * 0.45);
  g.gain.exponentialRampToValueAtTime(0.0001, dur - 0.02);
  n.connect(f).connect(g).connect(off.destination);
  n.start(0);
  return off.startRendering();
}

/** heartbeat thump (two beats: lub / dub) */
export async function renderHeartTake(which: 'lub' | 'dub', rng: Rng): Promise<AudioBuffer> {
  const sr = 44100;
  const dur = 0.2;
  const off = new OfflineAudioContext(1, Math.ceil(sr * dur), sr);
  const o = off.createOscillator();
  o.type = 'sine';
  const f0 = which === 'lub' ? 62 : 52;
  o.frequency.setValueAtTime(f0, 0);
  o.frequency.exponentialRampToValueAtTime(f0 * 0.55, 0.14);
  const g = off.createGain();
  env(g, which === 'lub' ? 0.9 : 0.7, 0.008, 0.18);
  o.connect(g).connect(off.destination);
  o.start(0);
  o.stop(dur);
  void rng;
  return off.startRendering();
}

/** warm two-note chime for checkpoints (UI bus) */
export async function renderChime(): Promise<AudioBuffer> {
  const sr = 44100;
  const dur = 0.7;
  const off = new OfflineAudioContext(1, Math.ceil(sr * dur), sr);
  for (const [f, at, peak] of [
    [587.33, 0, 0.25],
    [880.0, 0.14, 0.2],
  ] as const) {
    const o = off.createOscillator();
    o.type = 'triangle';
    o.frequency.value = f;
    const g = off.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.55);
    o.connect(g).connect(off.destination);
    o.start(at);
    o.stop(at + 0.6);
  }
  return off.startRendering();
}

/**
 * Entity death scream (п.42): detuned saw cluster gliding down an octave +
 * band-swept noise shriek + sub drop. Loud, close, unsettling — no tonal hum.
 */
export async function renderScream(): Promise<AudioBuffer> {
  const sr = 44100;
  const dur = 1.4;
  const off = new OfflineAudioContext(1, Math.ceil(sr * dur), sr);

  // voice cluster: saws 340 → 110 Hz with detune
  for (const [det, peak] of [
    [1, 0.3],
    [1.03, 0.26],
    [0.962, 0.28],
  ] as const) {
    const o = off.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(340 * det, 0);
    o.frequency.exponentialRampToValueAtTime(112 * det, 1.15);
    const bp = off.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 1100;
    bp.Q.value = 0.6;
    const g = off.createGain();
    env(g, peak, 0.03, 1.3);
    o.connect(bp).connect(g).connect(off.destination);
    o.start(0);
    o.stop(dur);
  }

  // noise shriek: band sweeping up then collapsing
  const n = off.createBufferSource();
  n.buffer = noiseBuffer(off, 1.3, new Rng(0x5c2));
  const bp = off.createBiquadFilter();
  bp.type = 'bandpass';
  bp.Q.value = 1.4;
  bp.frequency.setValueAtTime(650, 0);
  bp.frequency.exponentialRampToValueAtTime(3600, 0.45);
  bp.frequency.exponentialRampToValueAtTime(900, 1.25);
  const ng = off.createGain();
  env(ng, 0.55, 0.02, 1.25);
  n.connect(bp).connect(ng).connect(off.destination);
  n.start(0);

  // sub drop under it all
  const s = off.createOscillator();
  s.type = 'sine';
  s.frequency.setValueAtTime(78, 0);
  s.frequency.exponentialRampToValueAtTime(36, 1.1);
  const sg = off.createGain();
  env(sg, 0.6, 0.02, 1.3);
  s.connect(sg).connect(off.destination);
  s.start(0);
  s.stop(dur);

  return off.startRendering();
}

/** low boom for the exit moment (п.2) */
export async function renderBoom(): Promise<AudioBuffer> {
  const sr = 44100;
  const dur = 1.4;
  const off = new OfflineAudioContext(1, Math.ceil(sr * dur), sr);
  const o = off.createOscillator();
  o.type = 'sine';
  o.frequency.setValueAtTime(70, 0);
  o.frequency.exponentialRampToValueAtTime(30, 1.1);
  const g = off.createGain();
  env(g, 0.9, 0.02, 1.3);
  o.connect(g).connect(off.destination);
  o.start(0);
  o.stop(dur);
  const n = off.createBufferSource();
  n.buffer = noiseBuffer(off, 0.5, new Rng(9));
  const f = off.createBiquadFilter();
  f.type = 'lowpass';
  f.frequency.value = 420;
  const ng = off.createGain();
  env(ng, 0.5, 0.01, 0.5);
  n.connect(f).connect(ng).connect(off.destination);
  n.start(0);
  return off.startRendering();
}
