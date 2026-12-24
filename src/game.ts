// Game shell (Block 2): scene/camera, world generation, player, HUD, map,
// debug host, frame loop. URL params: ?seed=123 &mode=hard.

import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { createRenderer } from './render/renderer';
import { PostFX } from './render/postfx';
import { Input } from './player/input';
import { PlayerController } from './player/controller';
import { Overlay } from './ui/overlay';
import { DebugConsole } from './core/debug';
import { Rng } from './core/rng';
import { Fade } from './ui/fade';
import { World, type WorldHooks } from './world/world';
import { MapScreen } from './ui/mapScreen';
import { THEMES } from './gen/themes';
import type { Entity } from './entities/entity';
import { worldToCell } from './gen/grid';
import { readSave } from './core/save';
import { AudioEngine } from './audio/engine';
import type { MapMode } from './world/mapdata';

export class Game {
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly renderer: THREE.WebGLRenderer;
  readonly postfx: PostFX;
  readonly input: Input;
  readonly controller: PlayerController;
  readonly mapScreen: MapScreen;
  readonly fade: Fade;
  readonly audio = new AudioEngine();

  private world: World;
  private readonly mode: MapMode;
  private readonly seed: number;
  private readonly hudZone: HTMLDivElement;
  private readonly toast: HTMLDivElement;
  private toastTimer = 0;
  private currentZone = -1;
  private readonly fogTarget = { color: new THREE.Color(), density: 0.03 };
  private readonly bgTarget = new THREE.Color();
  private mPrev = false;
  private rPrev = false;
  private fpsTime = 0;
  private fpsFrames = 0;
  private readonly debug: DebugConsole;
  private readonly clock = new THREE.Clock();

  constructor(root: HTMLElement) {
    // ── URL config ──
    const params = new URLSearchParams(location.search);
    const hasSeed = params.get('seed') !== null;
    const seedParam = Number(params.get('seed'));
    this.seed = hasSeed && Number.isFinite(seedParam) ? seedParam >>> 0 : 12345;
    this.mode = params.get('mode') === 'hard' ? 'manual' : 'auto';

    // ── renderer / scene / camera ──
    this.renderer = createRenderer();
    root.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    // subtle IBL: realistic specular response on floors/metal at low intensity
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.18;
    pmrem.dispose();

    this.camera = new THREE.PerspectiveCamera(
      68,
      window.innerWidth / window.innerHeight,
      0.08,
      70,
    );
    this.camera.rotation.order = 'YXZ';

    // ── HUD ──
    const hud = document.createElement('div');
    hud.id = 'hud';
    hud.innerHTML = '<div id="hud-hint"></div><div id="hud-zone"></div><div id="hud-controls"></div>';
    document.body.appendChild(hud);
    const hudHint = hud.querySelector('#hud-hint') as HTMLDivElement;
    this.hudZone = hud.querySelector('#hud-zone') as HTMLDivElement;
    const controls = hud.querySelector('#hud-controls') as HTMLDivElement;
    hudHint.textContent = 'Клик — мышь · WASD — идти · Shift — бег · M — карта';
    controls.innerHTML = `<span>WASD</span><span>Shift</span><span>M — карта${this.mode === 'manual' ? ' · R — записать' : ''}</span>`;

    this.toast = document.createElement('div');
    this.toast.id = 'toast';
    document.body.appendChild(this.toast);

    this.fade = new Fade();

    // ── world ──
    this.world = new World(this.seed, this.mode, new Rng(this.seed ^ 0x5eed), this.makeHooks());
    this.scene.add(this.world.group);

    // ── player + overlay ──
    this.input = new Input(this.renderer.domElement);
    this.controller = new PlayerController(this.camera, this.input, this.world.colliders);
    this.scene.add(this.controller.rig);
    new Overlay(this.input);
    this.controller.setPose(this.world.spawn.x, this.world.spawn.z, 0, 0);

    // ── post chain ──
    this.postfx = new PostFX(
      this.renderer,
      this.scene,
      this.camera,
      window.innerWidth,
      window.innerHeight,
    );

    // ── map screen ──
    this.mapScreen = new MapScreen(this.mode);
    this.mapScreen.bindMap(this.world.map);
    this.mapScreen.bindLayout(this.world.layout);

    this.applyZoneTheme(this.world.layout.zones[0].theme);
    this.audio.setZone(0);
    this.currentZone = 0;

    // ── audio (Block 3): gesture resume, footsteps, tab visibility ──
    window.addEventListener('pointerdown', () => void this.audio.resume());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.audio.suspend();
      else void this.audio.resume();
    });
    this.controller.events.on('step', ({ sprint }) => {
      const theme = THEMES[this.world.layout.zones[Math.max(0, this.currentZone)].theme];
      this.audio.footstep(sprint, theme.floorTexture);
      // entities hear you (п.40) — radius per kind is applied inside
      const pp = this.controller.position;
      this.world.hearNoise(pp.x, pp.z, sprint);
    });

    // restore checkpoint hint (п.37)
    const save = readSave();
    if (save && save.seed === this.seed) {
      this.showToast(`чекпоинт: зона ${String(save.zone).padStart(2, '0')}`);
    }

    // ── debug console ──
    this.debug = new DebugConsole({
      input: this.input,
      player: this.controller,
      renderer: this.renderer,
      scene: this.scene,
      camera: this.camera,
      postfx: this.postfx,
      world: { setLightScale: (s) => this.world.setLightScale(s) },
      extra: {
        ent: {
          usage: 'ent — состояние сущностей (FSM/awareness/дистанция)',
          fn: () => {
            const es = this.world.entities;
            if (!es.length) return 'сущностей нет (п.14 — не во всех локациях)';
            return es
              .map((e) => {
                const d = Math.hypot(
                  e.x - this.controller.position.x,
                  e.z - this.controller.position.z,
                );
                return `${e.kind} · ${e.fsm.state} · aw=${e.fsm.awareness.toFixed(2)} · d=${d.toFixed(1)}m`;
              })
              .join('\n');
          },
        },
        seed: {
          usage: 'seed [n] — сид мира (без аргумента — показать)',
          fn: (args) => {
            if (args[0] !== undefined) {
              const s = Number(args[0]) >>> 0;
              this.regen(s);
              return `seed = ${s} (перегенерация)`;
            }
            return `seed = ${this.world.layout.seed}`;
          },
        },
        zone: {
          usage: 'zone — текущая зона/тема',
          fn: () => {
            const z = this.world.layout.zones[Math.max(0, this.currentZone)];
            return `zone=${this.currentZone} kind=${z.kind} theme=${THEMES[z.theme].name} clock=${z.clockTime.toFixed(1)}`;
          },
        },
        map: {
          usage: 'map — открыть/закрыть карту',
          fn: () => {
            this.mapScreen.toggle();
            return this.mapScreen.isOpen ? 'карта открыта' : 'карта закрыта';
          },
        },
        save: {
          usage: 'save — чекпоинт и состояние карты',
          fn: () => `mode=${this.mode} seed=${this.world.layout.seed} visited=${countVisited(this.world)}`,
        },
        audio: {
          usage: 'audio [0..1|m] — громкость / mute',
          fn: (args) => {
            if (args[0] === 'm') {
              const muted = this.audio.toggleMute();
              return `audio ${muted ? 'muted' : 'unmuted'}`;
            }
            if (args[0] !== undefined) {
              const v = Number(args[0]);
              if (!Number.isFinite(v)) return 'audio [0..1|m]';
              this.audio.setVolume(v);
              return `volume=${v.toFixed(2)}`;
            }
            return `audio ${this.audio.running ? 'running' : 'suspended'} (клик — старт)`;
          },
        },
      },
    });

    // ── events ──
    window.addEventListener('resize', () => this.onResize());
    this.renderer.domElement.addEventListener('click', () => {
      if (!this.input.locked) this.input.requestLock();
    });

    this.loop();
    (window as unknown as Record<string, unknown>).__game = this;
  }

  private makeHooks(): WorldHooks {
    return {
      onZoneEnter: (_z, themeIndex) => {
        this.applyZoneTheme(themeIndex);
        this.audio.setZone(themeIndex); // п.25 — гул по локациям
      },
      onCheckpoint: (z) => {
        this.showToast(`УБЕЖИЩЕ ${String(z).padStart(2, '0')} · сохранение`);
        this.audio.uiChime();
      },
      onExit: () => {
        this.postfx.spikeChroma(0.85);
        this.showToast('ВЫХОД НАЙДЕН · сектор пройден');
        this.audio.boom();
        window.setTimeout(() => this.postfx.spikeChroma(0.0009), 1400);
      },
      onCatch: (e) => {
        void this.dieSequence(e);
      },
    };
  }

  // ── cinematic death (п.41/42): look → scream+lunge → fade → checkpoint ──
  private dying = false;
  private deathLook: { x: number; y: number; z: number } | null = null;

  private async dieSequence(e: Entity): Promise<void> {
    if (this.dying) return;
    this.dying = true;
    this.input.locked = false; // freeze control (pointer lock stays)
    e.lungeT = 99; // arms up, leaning in — held for the whole stare (reset clears it)
    this.deathLook = { x: e.x, y: 1.5, z: e.z };
    const dist = Math.hypot(e.x - this.controller.position.x, e.z - this.controller.position.z);
    this.audio.scream(e.x, 1.6, e.z, Math.max(0.55, Math.min(1.1, 1.4 - dist * 0.03)));
    this.postfx.spikeChroma(0.95);
    await sleep(950); // hold the stare + lunge (пауза перед смертью)
    void this.fade.toBlack(650);
    await sleep(800);
    // respawn at the last checkpoint (п.41 — предметы теряются в Блоке 5)
    const save = readSave();
    if (save && save.seed === this.seed) {
      this.controller.setPose(save.x, save.z, 0, 0);
    } else {
      this.controller.setPose(this.world.spawn.x, this.world.spawn.z, 0, 0);
    }
    this.world.resetEntities();
    this.deathLook = null;
    await sleep(400);
    void this.fade.toClear(750);
    await sleep(750);
    this.input.locked = true;
    this.dying = false;
    this.showToast('вы очнулись в убежище · память путается');
  }

  private applyZoneTheme(themeIndex: number): void {
    const t = THEMES[themeIndex];
    if (!this.scene.fog) this.scene.fog = new THREE.FogExp2(t.fogColor, t.fogDensity);
    if (!this.scene.background) this.scene.background = new THREE.Color(t.fogColor);
    // п.2: zones mostly blend smoothly — fog/background lerp in the loop
    this.fogTarget.color.setHex(t.fogColor);
    this.fogTarget.density = t.fogDensity;
    this.bgTarget.setHex(t.fogColor);
    this.hudZone.textContent = t.name;
  }

  /** exponential blend toward the zone's fog (п.2 — смешанные переходы плавные) */
  private blendFog(dt: number): void {
    const fog = this.scene.fog as THREE.FogExp2 | null;
    if (!fog) return;
    const k = 1 - Math.exp(-dt * 1.2);
    fog.color.lerp(this.fogTarget.color, k);
    fog.density += (this.fogTarget.density - fog.density) * k;
    const bg = this.scene.background as THREE.Color | null;
    if (bg && bg.isColor) bg.lerp(this.bgTarget, k);
  }

  private showToast(text: string): void {
    this.toast.textContent = text;
    this.toast.classList.add('on');
    this.toastTimer = 3.2;
  }

  regen(newSeed: number): void {
    this.scene.remove(this.world.group);
    this.world.dispose();
    this.world = new World(newSeed, this.mode, new Rng(newSeed ^ 0x5eed), this.makeHooks());
    this.scene.add(this.world.group);
    this.mapScreen.bindMap(this.world.map);
    this.mapScreen.bindLayout(this.world.layout);
    this.mapScreen.refresh();
    this.controller.colliders = this.world.colliders;
    this.controller.setPose(this.world.spawn.x, this.world.spawn.z, 0, 0);
    this.applyZoneTheme(this.world.layout.zones[0].theme);
    this.audio.setZone(0);
    this.currentZone = 0;
    this.showToast(`НОВЫЙ СИД ${newSeed}`);
  }

  private onResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.postfx.setSize(w, h);
  }

  private loop = (): void => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.1);

    // edge-triggered keys
    const mDown = this.input.down('KeyM');
    if (mDown && !this.mPrev) this.mapScreen.toggle();
    this.mPrev = mDown;
    const rDown = this.input.down('KeyR');
    if (rDown && !this.rPrev && this.mapScreen.isOpen && this.mode === 'manual') {
      const cell = worldToCell(this.world.layout.grid, this.controller.position.x, this.controller.position.z);
      const n = this.world.recordAround(cell.x, cell.y);
      this.mapScreen.refresh();
      this.showToast(`записано +${n}`);
    }
    this.rPrev = rDown;

    if (this.toastTimer > 0) {
      this.toastTimer -= dt;
      if (this.toastTimer <= 0) this.toast.classList.remove('on');
    }

    // death look-at: forced gaze toward the entity (п.42)
    if (this.dying && this.deathLook) {
      const dx = this.deathLook.x - this.camera.position.x;
      const dz = this.deathLook.z - this.camera.position.z;
      const dy = this.deathLook.y - this.camera.position.y;
      const k = 1 - Math.exp(-dt * 5);
      this.controller.yaw = lerpAngle(this.controller.yaw, Math.atan2(dx, dz), k);
      this.controller.pitch += (-Math.atan2(dy, Math.hypot(dx, dz)) - this.controller.pitch) * k;
    }
    this.controller.update(dt);
    const p = this.controller.position;
    this.world.update(dt, p.x, p.z, this.camera);

    // entity chase steps → heavy footsteps scaled by distance
    for (const e of this.world.entities) {
      if (e.stepEvent) {
        e.stepEvent = false;
        const d = Math.hypot(e.x - p.x, e.z - p.z);
        if (d < 30 && !this.dying) {
          const theme = THEMES[this.world.layout.zones[Math.max(0, this.currentZone)].theme];
          this.audio.footstep(true, theme.floorTexture, Math.max(0.12, 1 - d / 30));
        }
      }
    }
    this.blendFog(dt);
    const cell = worldToCell(this.world.layout.grid, p.x, p.z);
    this.mapScreen.setPlayerCell(cell.x, cell.y);
    this.currentZone = this.world.zoneIndexAt(p.x, p.z);

    const grade = {
      staminaNorm: this.controller.stamina.normalized,
      exhausted: this.controller.stamina.exhausted,
    };
    this.postfx.update(dt, grade);
    this.audio.update(dt, this.camera, grade);
    this.postfx.render();

    this.fpsTime += dt;
    this.fpsFrames++;
    if (this.fpsTime >= 1) {
      this.debug.update(Math.round((this.fpsFrames / this.fpsTime) * 10) / 10);
      this.fpsTime = 0;
      this.fpsFrames = 0;
    }
  };
}

const sleep = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

function countVisited(world: World): number {
  const m = world.map;
  let n = 0;
  for (let y = 0; y < m.h; y++) for (let x = 0; x < m.w; x++) if (m.isVisited(x, y)) n++;
  return n;
}
