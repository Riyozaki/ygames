// Audio engine (Block 3): bus graph + ambience director + one-shot pools.
// Buses: Master ← (Ambience, SFX→[dry+room convolver], UI); square-law
// sliders; safety limiter; HRTF positioning; procedural takes (0 assets).
// Fix round (feedback «гул громко / шаги плохо / нет эмбиента»):
//   • tonal hum removed → noise-based Ambience (vent/air/rumble, swelling drone)
//   • footsteps rebuilt (body+rustle/click+comb tail) and louder
//   • procedural room IR convolver gives every one-shot a space
//   • subtle creaks/drips every 11–34 s keep the air alive (п.24 stays rare)

import * as THREE from 'three';
import { Rng } from '../core/rng';
import { THEMES } from '../gen/themes';
import { Ambience } from './ambience';
import {
  FOOT_KINDS,
  GENTLE_KINDS,
  STINGER_KINDS,
  nextGentleDelay,
  nextStingerDelay,
  pickTake,
  renderBoom,
  renderBreathTake,
  renderChime,
  renderFootTake,
  renderGentleTake,
  renderHeartTake,
  renderStingerTake,
  sliderToGain,
  type FootKind,
  type StingerKind,
  renderScream,
} from './synth';

const TAKES_PER_FOOT = 6;
const TAKES_PER_STINGER = 2;
const TAKES_PER_GENTLE = 2;
const MAX_STEP_VOICES = 5;

export interface AudioState {
  exhausted: boolean;
  staminaNorm: number; // 0..1
}

export class AudioEngine {
  private ctx: AudioContext | null = null;
  private readonly rng = new Rng(0xa5d10);
  private master!: GainNode;
  private ambBus!: GainNode;
  private sfxBus!: GainNode;
  private uiBus!: GainNode;
  private ambience: Ambience | null = null;

  private readonly takes = new Map<string, AudioBuffer[]>();
  private lastFoot = -1;

  private quiet = false;
  private stingerIn = 70;
  private gentleIn = 8;
  private breathIn = 0;
  private heartIn = 0;
  private stepVoices = 0;
  private volume = 0.8;
  private muted = false;

  /** create/resume the context (call from a user gesture) */
  async resume(): Promise<void> {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.buildGraph();
      await this.renderTakes();
      this.ambience?.setZone(THEMES[0].audio);
    }
    if (this.ctx.state === 'suspended') await this.ctx.resume();
  }

  suspend(): void {
    void this.ctx?.suspend();
  }

  get running(): boolean {
    return this.ctx?.state === 'running';
  }

  private buildGraph(): void {
    const ctx = this.ctx!;
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : sliderToGain(this.volume);

    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 6;
    limiter.ratio.value = 12;
    limiter.attack.value = 0.003;
    limiter.release.value = 0.25;

    this.ambBus = ctx.createGain();
    this.sfxBus = ctx.createGain();
    this.uiBus = ctx.createGain();

    // room space: procedural stereo IR → everything one-shot gets a air
    const convolver = ctx.createConvolver();
    convolver.buffer = this.makeRoomIR();
    const roomOut = ctx.createGain();
    roomOut.gain.value = 0.9;

    const sfxDry = ctx.createGain();
    sfxDry.gain.value = 0.92;
    const sfxSend = ctx.createGain();
    sfxSend.gain.value = 0.32; // wetter than UI — steps and stingers sit in the room
    const ambSend = ctx.createGain();
    ambSend.gain.value = 0.1;
    const uiSend = ctx.createGain();
    uiSend.gain.value = 0.15;

    this.ambBus.connect(limiter);
    this.ambBus.connect(ambSend).connect(convolver);
    this.sfxBus.connect(sfxDry).connect(limiter);
    this.sfxBus.connect(sfxSend).connect(convolver);
    this.uiBus.connect(limiter);
    this.uiBus.connect(uiSend).connect(convolver);
    convolver.connect(roomOut).connect(limiter);
    limiter.connect(this.master);
    this.master.connect(ctx.destination);

    this.ambience = new Ambience(ctx, this.ambBus);
  }

  /** short exponential stereo IR — small room, no assets */
  private makeRoomIR(): AudioBuffer {
    const ctx = this.ctx!;
    const sr = ctx.sampleRate;
    const len = Math.floor(sr * 0.55);
    const buf = ctx.createBuffer(2, len, sr);
    const rng = new Rng(0x1234);
    for (let ch = 0; ch < 2; ch++) {
      const d = buf.getChannelData(ch);
      let lp = 0;
      for (let i = 0; i < len; i++) {
        const t = i / len;
        const env = Math.pow(1 - t, 2.6);
        const w = rng.range(-1, 1);
        lp = lp * 0.6 + w * 0.4; // tame the highs
        d[i] = lp * env * (ch === 0 ? 1 : 0.94);
      }
    }
    return buf;
  }

  private async renderTakes(): Promise<void> {
    const seeds = new Rng(0x5e77);

    for (const kind of FOOT_KINDS) {
      const arr: AudioBuffer[] = [];
      for (let i = 0; i < TAKES_PER_FOOT; i++) arr.push(await renderFootTake(kind, seeds));
      this.takes.set(`foot:${kind}`, arr);
    }
    for (const kind of STINGER_KINDS) {
      const arr: AudioBuffer[] = [];
      for (let i = 0; i < TAKES_PER_STINGER; i++) arr.push(await renderStingerTake(kind, seeds));
      this.takes.set(`sting:${kind}`, arr);
    }
    for (const kind of GENTLE_KINDS) {
      const arr: AudioBuffer[] = [];
      for (let i = 0; i < TAKES_PER_GENTLE; i++) arr.push(await renderGentleTake(kind, seeds));
      this.takes.set(`gentle:${kind}`, arr);
    }

    this.takes.set('breath:in', [await renderBreathTake('in', seeds)]);
    this.takes.set('breath:out', [await renderBreathTake('out', seeds)]);
    this.takes.set('heart:lub', [await renderHeartTake('lub', seeds)]);
    this.takes.set('heart:dub', [await renderHeartTake('dub', seeds)]);
    this.takes.set('chime', [await renderChime()]);
    this.takes.set('boom', [await renderBoom()]);
    this.takes.set('scream', [await renderScream()]);
  }

  /** zone change: ambience character per location (п.25, п.31 тишина) */
  setZone(themeIndex: number): void {
    const a = THEMES[themeIndex]?.audio;
    if (!a) return;
    this.quiet = a.quiet;
    this.ambience?.setZone(a);
  }

  /** footstep with material + variation ( rebuilt per feedback ) */
  footstep(sprint: boolean, kind: FootKind, gain = 1): void {
    if (!this.running || this.stepVoices >= MAX_STEP_VOICES) return;
    const pool = this.takes.get(`foot:${kind}`);
    if (!pool || pool.length === 0) return;
    const idx = pickTake(pool.length, this.lastFoot, this.rng);
    this.lastFoot = idx;

    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = pool[idx];
    src.playbackRate.value = (sprint ? 1.04 : 1) * this.rng.range(0.94, 1.07);
    const g = ctx.createGain();
    const db = this.rng.range(0.85, 1.12);
    g.gain.value = (sprint ? 0.95 : 0.75) * db * gain;
    src.connect(g).connect(this.sfxBus);

    this.stepVoices++;
    src.onended = () => {
      this.stepVoices--;
      src.disconnect();
      g.disconnect();
    };
    src.start();
  }

  /** rare sharp stinger, positioned around the player via HRTF (п.24) */
  private fireStinger(forceKind?: StingerKind): void {
    if (!this.running) return;
    const kind = forceKind ?? STINGER_KINDS[this.rng.int(0, STINGER_KINDS.length - 1)];
    const pool = this.takes.get(`sting:${kind}`);
    if (!pool || pool.length === 0) return;
    this.playPositioned(pool[this.rng.int(0, pool.length - 1)], this.rng.range(0.7, 1.0));
  }

  /** subtle creak/drip — the air is alive without a constant hum */
  private fireGentle(): void {
    if (!this.running) return;
    const kind = GENTLE_KINDS[this.rng.int(0, GENTLE_KINDS.length - 1)];
    const pool = this.takes.get(`gentle:${kind}`);
    if (!pool || pool.length === 0) return;
    this.playPositioned(pool[this.rng.int(0, pool.length - 1)], this.rng.range(0.5, 0.85));
  }

  private playPositioned(buf: AudioBuffer, gain: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = this.rng.range(0.9, 1.1);
    const g = ctx.createGain();
    g.gain.value = gain;

    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 3;
    panner.rolloffFactor = 0.9;
    const angle = this.rng.range(0, Math.PI * 2);
    const dist = this.rng.range(5, 14);
    const px = Math.cos(angle) * dist;
    const py = this.rng.range(-1, 2);
    const pz = Math.sin(angle) * dist;
    if (panner.positionX) {
      panner.positionX.value = px;
      panner.positionY.value = py;
      panner.positionZ.value = pz;
    } else {
      (panner as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(px, py, pz);
    }

    src.connect(g).connect(panner).connect(this.sfxBus);
    src.start();
  }

  uiChime(): void {
    if (!this.running) return;
    const buf = this.takes.get('chime')?.[0];
    if (!buf) return;
    const src = this.ctx!.createBufferSource();
    src.buffer = buf;
    const g = this.ctx!.createGain();
    g.gain.value = 0.5;
    src.connect(g).connect(this.uiBus);
    src.start();
  }

  boom(): void {
    if (!this.running) return;
    const buf = this.takes.get('boom')?.[0];
    if (!buf) return;
    const src = this.ctx!.createBufferSource();
    src.buffer = buf;
    src.connect(this.sfxBus);
    src.start();
  }

  /** entity death scream — positioned at the entity's world spot (п.42) */
  scream(x: number, y: number, z: number, gain = 1.1): void {
    if (!this.running) return;
    const buf = this.takes.get('scream')?.[0];
    if (!buf) return;
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const g = ctx.createGain();
    g.gain.value = gain;
    const panner = ctx.createPanner();
    panner.panningModel = 'HRTF';
    panner.distanceModel = 'inverse';
    panner.refDistance = 4;
    panner.rolloffFactor = 0.9;
    if (panner.positionX) {
      panner.positionX.value = x;
      panner.positionY.value = y;
      panner.positionZ.value = z;
    } else {
      (panner as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(x, y, z);
    }
    src.connect(g).connect(panner).connect(this.sfxBus);
    src.start();
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    this.applyMaster();
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    this.applyMaster();
    return this.muted;
  }

  private applyMaster(): void {
    if (!this.ctx) return;
    const target = this.muted ? 0 : sliderToGain(this.volume);
    this.master.gain.setTargetAtTime(target, this.ctx.currentTime, 0.05);
  }

  /** per-frame: ambience crossfades, schedulers, breath/heart, listener */
  update(dt: number, camera: THREE.PerspectiveCamera, state: AudioState): void {
    if (!this.ctx || this.ctx.state !== 'running') return;
    const ctx = this.ctx;

    this.ambience?.update(dt);

    // listener follows the camera (HRTF)
    const l = ctx.listener;
    const p = camera.getWorldPosition(_v1);
    const fwd = camera.getWorldDirection(_v2);
    const up = _v3.set(0, 1, 0).applyQuaternion(camera.quaternion);
    if (l.positionX) {
      l.positionX.value = p.x;
      l.positionY.value = p.y;
      l.positionZ.value = p.z;
      l.forwardX.value = fwd.x;
      l.forwardY.value = fwd.y;
      l.forwardZ.value = fwd.z;
      l.upX.value = up.x;
      l.upY.value = up.y;
      l.upZ.value = up.z;
    } else {
      (l as unknown as { setPosition(x: number, y: number, z: number): void }).setPosition(p.x, p.y, p.z);
      (l as unknown as { setOrientation(fx: number, fy: number, fz: number, ux: number, uy: number, uz: number): void }).setOrientation(
        fwd.x, fwd.y, fwd.z, up.x, up.y, up.z,
      );
    }

    // rare sharp stingers (п.24) — rarer in silence zones (п.31)
    this.stingerIn -= dt;
    if (this.stingerIn <= 0) {
      this.fireStinger();
      this.stingerIn = nextStingerDelay(this.rng, this.quiet);
    }

    // gentle life: creaks/drips (это и есть эмбиент, не гул)
    this.gentleIn -= dt;
    if (this.gentleIn <= 0) {
      this.fireGentle();
      this.gentleIn = nextGentleDelay(this.rng) * (this.quiet ? 1.5 : 1);
    }

    // breath + heart under exhaustion (п.30)
    if (state.exhausted) {
      const severity = 1 - state.staminaNorm;
      this.breathIn -= dt;
      if (this.breathIn <= 0) {
        this.playAmbient(`breath:${this.rng.chance(0.5) ? 'in' : 'out'}`, 0.4 + 0.5 * severity);
        this.breathIn = this.rng.range(1.5, 2.1) - 0.5 * severity;
      }
      if (state.staminaNorm < 0.4) {
        this.heartIn -= dt;
        if (this.heartIn <= 0) {
          this.playAmbient('heart:lub', 0.5 + 0.5 * severity);
          window.setTimeout(() => this.playAmbient('heart:dub', 0.4 + 0.45 * severity), 150);
          this.heartIn = this.rng.range(1.0, 1.3) - 0.35 * severity;
        }
      }
    } else {
      this.breathIn = Math.min(this.breathIn, 0.4);
      this.heartIn = Math.min(this.heartIn, 0.5);
    }
  }

  private playAmbient(key: string, gain: number): void {
    if (!this.running) return;
    const buf = this.takes.get(key)?.[0];
    if (!buf) return;
    const src = this.ctx!.createBufferSource();
    src.buffer = buf;
    const g = this.ctx!.createGain();
    g.gain.value = gain;
    src.connect(g).connect(this.ambBus);
    src.start();
  }
}

const _v1 = new THREE.Vector3();
const _v2 = new THREE.Vector3();
const _v3 = new THREE.Vector3();
