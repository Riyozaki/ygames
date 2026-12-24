// In-game debug console (`). Real commands for live tuning — the sandbox has
// no browser, so exposure/light/speed are adjusted here in the preview.

import * as THREE from 'three';
import { Input } from '../player/input';
import { PlayerController } from '../player/controller';
import { PostFX } from '../render/postfx';

export interface DebugHost {
  input: Input;
  player: PlayerController;
  renderer: THREE.WebGLRenderer;
  scene: THREE.Scene;
  camera: THREE.PerspectiveCamera;
  postfx: PostFX;
  world: { setLightScale(s: number): void };
  /** block-specific commands (seed/map/save/zone in Block 2) */
  extra?: Record<string, { usage: string; fn: (args: string[]) => string }>;
}

const HELP = [
  'pos — координаты',
  'tp <x> <z> — телепорт',
  'ghost — вкл/выкл коллизии',
  'wire — каркасный режим',
  'fov <n> — поле зрения',
  'exp <n> — экспозиция (ACES)',
  'light <n> — множитель света',
  'speed <n> — множитель скорости',
  'stamina <n> — выносливость 0..100',
  'spike [n] — вспышка аберрации',
  'fps — текущий FPS',
];

export class DebugConsole {
  private readonly host: DebugHost;
  private readonly panel: HTMLDivElement;
  private readonly logEl: HTMLDivElement;
  private readonly inputEl: HTMLInputElement;
  private readonly statsEl: HTMLDivElement;
  private open = false;
  private wire = false;
  private readonly wireMaterials = new Set<THREE.Material>();

  constructor(host: DebugHost) {
    this.host = host;

    this.panel = document.createElement('div');
    this.panel.id = 'debug-console';
    this.panel.className = 'hidden';

    this.statsEl = document.createElement('div');
    this.statsEl.className = 'debug-stats';
    this.logEl = document.createElement('div');
    this.logEl.className = 'debug-log';
    this.inputEl = document.createElement('input');
    this.inputEl.className = 'debug-input';
    this.inputEl.spellcheck = false;
    this.inputEl.placeholder = 'команда… (help)';

    this.panel.append(this.statsEl, this.logEl, this.inputEl);
    document.body.appendChild(this.panel);

    window.addEventListener('keydown', this.onGlobalKey);
    this.inputEl.addEventListener('keydown', this.onInputKey);
    this.log('debug-консоль: ` — закрыть, help — команды');
  }

  private onGlobalKey = (e: KeyboardEvent): void => {
    if (e.code === 'Backquote') {
      e.preventDefault();
      this.toggle();
    }
  };

  private onInputKey = (e: KeyboardEvent): void => {
    e.stopPropagation();
    if (e.code === 'Enter') {
      const line = this.inputEl.value.trim();
      this.inputEl.value = '';
      if (line) this.run(line);
    } else if (e.code === 'Escape') {
      this.toggle();
    }
  };

  private toggle(): void {
    this.open = !this.open;
    this.panel.classList.toggle('hidden', !this.open);
    this.host.input.capture = this.open;
    if (this.open) this.inputEl.focus();
    else this.inputEl.blur();
  }

  private log(msg: string): void {
    const line = document.createElement('div');
    line.textContent = msg;
    this.logEl.appendChild(line);
    while (this.logEl.childElementCount > 9) this.logEl.firstElementChild?.remove();
    this.logEl.scrollTop = this.logEl.scrollHeight;
  }

  private run(line: string): void {
    const [cmd, ...args] = line.split(/\s+/);
    const num = (i: number, fallback: number): number => {
      const v = parseFloat(args[i]);
      return Number.isFinite(v) ? v : fallback;
    };
    const { player, renderer, camera, world, postfx, scene } = this.host;

    const extraCmd = this.host.extra?.[cmd.toLowerCase()];
    if (extraCmd) {
      this.log(extraCmd.fn(args));
      return;
    }

    switch (cmd.toLowerCase()) {
      case 'help':
        HELP.forEach((h) => this.log(h));
        Object.values(this.host.extra ?? {}).forEach((e) => this.log(e.usage));
        break;
      case 'pos':
        this.log(
          `x=${player.position.x.toFixed(2)} z=${player.position.z.toFixed(2)} ` +
            `yaw=${player.yaw.toFixed(2)} pitch=${player.pitch.toFixed(2)}`,
        );
        break;
      case 'tp':
        player.setPose(num(0, 0), num(1, 0), player.yaw, player.pitch);
        this.log(`→ ${player.position.x.toFixed(1)}, ${player.position.z.toFixed(1)}`);
        break;
      case 'ghost':
        player.ghost = !player.ghost;
        this.log(`ghost: ${player.ghost ? 'on' : 'off'}`);
        break;
      case 'wire': {
        this.wire = !this.wire;
        if (this.wireMaterials.size === 0) {
          scene.traverse((obj) => {
            const mesh = obj as THREE.Mesh;
            if (mesh.isMesh && mesh.material) {
              const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
              mats.forEach((m) => this.wireMaterials.add(m));
            }
          });
        }
        this.wireMaterials.forEach((m) => ((m as THREE.MeshStandardMaterial).wireframe = this.wire));
        this.log(`wireframe: ${this.wire ? 'on' : 'off'}`);
        break;
      }
      case 'fov':
        camera.fov = num(0, 68);
        camera.updateProjectionMatrix();
        this.log(`fov: ${camera.fov}`);
        break;
      case 'exp':
        renderer.toneMappingExposure = num(0, 1.08);
        this.log(`exposure: ${renderer.toneMappingExposure.toFixed(2)}`);
        break;
      case 'light':
        world.setLightScale(num(0, 1));
        this.log(`light scale: ${num(0, 1)}`);
        break;
      case 'speed':
        player.speedScale = num(0, 1);
        this.log(`speed scale: ${player.speedScale}`);
        break;
      case 'stamina':
        player.stamina.set(num(0, 100));
        this.log(`stamina: ${player.stamina.value.toFixed(0)}`);
        break;
      case 'spike':
        postfx.spikeChroma(num(0, 0.005));
        this.log('chroma spike fired');
        break;
      case 'fps':
        this.log(`fps: ${this.fpsShown.toFixed(0)}`);
        break;
      default:
        this.log(`? неизвестная команда: ${cmd}`);
    }
  }

  private fpsShown = 60;

  update(fps: number): void {
    this.fpsShown = fps;
    if (!this.open) return;
    const info = this.host.renderer.info.render;
    this.statsEl.textContent =
      `${fps.toFixed(0)} fps · ${info.calls} draws · ${info.triangles} tris · ` +
      `pos ${this.host.player.position.x.toFixed(1)},${this.host.player.position.z.toFixed(1)} · ` +
      `stam ${this.host.player.stamina.value.toFixed(0)}`;
  }
}
