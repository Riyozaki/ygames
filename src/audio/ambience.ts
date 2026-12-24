// Ambience layers (Block 3 fix round): NOISE-based atmosphere, not a tonal hum
// (feedback: «постоянное гудение плохо и громко, нет эмбиента»).
// Layers: ventilation room tone (slow filter breathing), deep distant rumble,
// faint air hiss, barely-there mains sine, and a zone drone that SWELLS in and
// out instead of droning constantly. Quiet zones drop almost everything.

import { Rng } from '../core/rng';

export interface ZoneAudio {
  hum: number; // 0..1 — how present the air machinery is
  droneHz: number;
  quiet: boolean;
}

const VENT = 0.045;
const RUMBLE = 0.028;
const HISS = 0.006;
const MAINS = 0.006;
const DRONE = 0.014;

function loopNoise(ctx: AudioContext, seconds: number, brown: boolean, rng: Rng): AudioBuffer {
  const len = Math.ceil(ctx.sampleRate * seconds);
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const w = rng.range(-1, 1);
    if (brown) {
      last = (last + 0.02 * w) / 1.02;
      d[i] = last * 3.5;
    } else {
      d[i] = w;
    }
  }
  const fade = Math.min(2000, Math.floor(len / 8));
  for (let i = 0; i < fade; i++) {
    const t = i / fade;
    d[i] = d[i] * t + d[len - fade + i] * (1 - t);
  }
  return buf;
}

export class Ambience {
  private readonly ventGain: GainNode;
  private readonly rumbleGain: GainNode;
  private readonly hissGain: GainNode;
  private readonly mainsGain: GainNode;
  private readonly droneGain: GainNode;
  private readonly droneOsc: OscillatorNode;
  private readonly drone5: OscillatorNode;
  private readonly swellDepth: GainNode;

  private ventT = VENT;
  private rumbleT = RUMBLE;
  private hissT = HISS;
  private mainsT = MAINS;
  private droneT = DRONE;

  constructor(ctx: AudioContext, dest: AudioNode, seed = 0xa11ce) {
    const rng = new Rng(seed);

    // ── ventilation: brown noise, lowpass slowly breathing (0.06 Hz) ──
    const ventSrc = ctx.createBufferSource();
    ventSrc.buffer = loopNoise(ctx, 5, true, rng);
    ventSrc.loop = true;
    const ventLp = ctx.createBiquadFilter();
    ventLp.type = 'lowpass';
    ventLp.frequency.value = 320;
    ventLp.Q.value = 0.4;
    const breathe = ctx.createOscillator();
    breathe.type = 'sine';
    breathe.frequency.value = 0.06;
    const breatheDepth = ctx.createGain();
    breatheDepth.gain.value = 130;
    breathe.connect(breatheDepth).connect(ventLp.frequency);
    this.ventGain = ctx.createGain();
    this.ventGain.gain.value = 0;
    ventSrc.connect(ventLp).connect(this.ventGain).connect(dest);
    ventSrc.start();
    breathe.start();

    // ── distant structural rumble: very low, slow swell ──
    const rumSrc = ctx.createBufferSource();
    rumSrc.buffer = loopNoise(ctx, 7, true, rng);
    rumSrc.loop = true;
    const rumLp = ctx.createBiquadFilter();
    rumLp.type = 'lowpass';
    rumLp.frequency.value = 65;
    this.rumbleGain = ctx.createGain();
    this.rumbleGain.gain.value = 0;
    rumSrc.connect(rumLp).connect(this.rumbleGain).connect(dest);
    rumSrc.start();

    // ── air hiss (room air, keeps silence from being digital-black) ──
    const hissSrc = ctx.createBufferSource();
    hissSrc.buffer = loopNoise(ctx, 4, false, rng);
    hissSrc.loop = true;
    const hissHp = ctx.createBiquadFilter();
    hissHp.type = 'highpass';
    hissHp.frequency.value = 3200;
    this.hissGain = ctx.createGain();
    this.hissGain.gain.value = 0;
    hissSrc.connect(hissHp).connect(this.hissGain).connect(dest);
    hissSrc.start();

    // ── barely-there mains sine (presence without annoyance) ──
    const mains = ctx.createOscillator();
    mains.type = 'sine';
    mains.frequency.value = 100;
    this.mainsGain = ctx.createGain();
    this.mainsGain.gain.value = 0;
    mains.connect(this.mainsGain).connect(dest);
    mains.start();

    // ── zone drone that SWELLS (0.05 Hz) — never a constant tone ──
    this.droneGain = ctx.createGain();
    this.droneGain.gain.value = 0;
    this.droneOsc = ctx.createOscillator();
    this.droneOsc.type = 'triangle';
    this.droneOsc.frequency.value = 55;
    this.drone5 = ctx.createOscillator();
    this.drone5.type = 'sine';
    this.drone5.frequency.value = 82.5;
    const fifth = ctx.createGain();
    fifth.gain.value = 0.35;
    this.droneOsc.connect(this.droneGain);
    this.drone5.connect(fifth).connect(this.droneGain);
    const swell = ctx.createOscillator();
    swell.type = 'sine';
    swell.frequency.value = 0.05;
    this.swellDepth = ctx.createGain();
    this.swellDepth.gain.value = DRONE * 0.6;
    swell.connect(this.swellDepth).connect(this.droneGain.gain);
    this.droneGain.connect(dest);
    this.droneOsc.start();
    this.drone5.start();
    swell.start();
  }

  setZone(a: ZoneAudio): void {
    const q = a.quiet ? 0.22 : 1;
    this.ventT = VENT * a.hum * q;
    this.rumbleT = RUMBLE * (0.4 + 0.6 * a.hum) * q;
    this.hissT = HISS * q;
    this.mainsT = MAINS * a.hum * q;
    this.droneT = (a.quiet ? DRONE * 0.55 : DRONE) * q;
    // drone pitch glides to the zone (eerie morph, not a stab);
    // swell depth scales with the zone too — quiet zones barely breathe
    const now = this.droneOsc.context.currentTime;
    this.droneOsc.frequency.setTargetAtTime(a.droneHz, now, 0.8);
    this.drone5.frequency.setTargetAtTime(a.droneHz * 1.5, now, 0.8);
    this.swellDepth.gain.setTargetAtTime(this.droneT * 0.6, now, 0.8);
  }

  update(dt: number): void {
    const k = 1 - Math.exp(-dt * 1.2);
    this.ventGain.gain.value += (this.ventT - this.ventGain.gain.value) * k;
    this.rumbleGain.gain.value += (this.rumbleT - this.rumbleGain.gain.value) * k;
    this.hissGain.gain.value += (this.hissT - this.hissGain.gain.value) * k;
    this.mainsGain.gain.value += (this.mainsT - this.mainsGain.gain.value) * k;
    this.droneGain.gain.value += (this.droneT - this.droneGain.gain.value) * k * 0.6;
  }
}
