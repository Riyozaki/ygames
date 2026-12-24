// World orchestrator: owns the layout, built meshes, map state, dynamic
// lights, dust, zone tint hand-off and shelter checkpoints (п.37).

import * as THREE from 'three';
import { generateLayout, type Layout } from '../gen/layout';
import { buildLevel, type LevelData } from '../gen/level';
import { isFloor, worldToCell, zoneAt } from '../gen/grid';
import { THEMES } from '../gen/themes';
import { MapData, type MapMode } from './mapdata';
import { Entity, type EntityCtx } from '../entities/entity';
import { resolveSpawns } from '../entities/spawns';
import { LightPool } from './lightPool';
import { DustField } from './dust';
import { writeSave } from '../core/save';
import type { AABB } from '../core/collision';
import type { Rng } from '../core/rng';

const REVEAL_RADIUS = 11; // cells (п.13 — карта открывается по ходу)

export interface WorldHooks {
  /** theme changed — renderer applies tint/fog */
  onZoneEnter?: (zoneIndex: number, themeIndex: number) => void;
  /** reached a shelter interior (п.37) */
  onCheckpoint?: (zoneIndex: number) => void;
  /** touched the final exit door */
  onExit?: () => void;
  /** an entity caught the player (п.41 → cinematic death) */
  onCatch?: (e: Entity) => void;
}

export class World {
  readonly group = new THREE.Group();
  readonly layout: Layout;
  readonly map: MapData;
  readonly built: LevelData;
  readonly lightPool: LightPool;
  readonly dust: DustField;
  readonly spawn: THREE.Vector3;
  readonly entities: Entity[] = [];
  private time = 0;
  private readonly fwdVec = new THREE.Vector3();

  private readonly hemi: THREE.HemisphereLight;
  private currentZone = -1;
  private insideShelterZone = -1;
  private exited = false;
  private readonly hooks: WorldHooks;
  private readonly hemiBase: number;
  // ambient lamp stutter (п.2 — «некоторые лампы мигают»)
  private flickerTimer = 5;
  private flickerIdx = -1;
  private flickerLeft = 0;

  constructor(seed: number, mode: MapMode, dustRng: Rng, hooks: WorldHooks = {}) {
    this.hooks = hooks;
    this.layout = generateLayout(seed);
    this.built = buildLevel(this.layout);
    this.group.add(this.built.group);

    this.map = new MapData(this.layout.grid.w, this.layout.grid.h, mode);
    this.lightPool = new LightPool(this.group);
    this.dust = new DustField(DustField.makeOffsets(() => dustRng.float()));
    this.group.add(this.dust.points);

    const t0 = THEMES[this.layout.zones[0].theme];
    this.hemiBase = 0.24; // readable fill — practicals still carry the scene
    this.hemi = new THREE.HemisphereLight(t0.lightColor, 0x0e0d0b, this.hemiBase);
    this.hemi.position.y = 3;
    this.group.add(this.hemi);

    const s = this.built.spawn;
    this.spawn = new THREE.Vector3(s.x, 1.62, s.z);

    // initial checkpoint (п.37 — спавн тоже точка покоя)
    writeSave({
      seed: this.layout.seed,
      mode,
      x: s.x,
      z: s.z,
      zone: 0,
      ts: Date.now(),
    });

    // ── entities: zone pools (п.14/15), deterministic per seed ──
    const spawns = resolveSpawns(this.layout, this.built.shelters, seed, this.built.colliders);
    spawns.forEach((sp, i) => {
      const e = new Entity(sp.kind, sp.cellX, sp.cellY, this.layout.grid, seed * 131 + i * 97 + 7);
      this.entities.push(e);
      this.group.add(e.rig.group);
    });
  }

  get colliders(): AABB[] {
    return this.built.colliders;
  }

  /** DebugHost «light» command (п.15) */
  setLightScale(s: number): void {
    this.lightPool.setScale(s);
    this.hemi.intensity = this.hemiBase * s;
  }

  zoneIndexAt(x: number, z: number): number {
    const c = worldToCell(this.layout.grid, x, z);
    return zoneAt(this.layout.grid, c.x, c.y);
  }

  update(dt: number, px: number, pz: number, camera: THREE.Camera): void {
    this.time += dt;
    const grid = this.layout.grid;
    const cell = worldToCell(grid, px, pz);

    // map reveal (п.13) — auto mode only (manual handled via record())
    this.map.revealAround(cell.x, cell.y, REVEAL_RADIUS);

    // zone change → tint hook (п.2)
    const z = isFloor(grid, cell.x, cell.y) ? zoneAt(grid, cell.x, cell.y) : this.currentZone;
    if (z >= 0 && z !== this.currentZone) {
      this.currentZone = z;
      const theme = this.layout.zones[z].theme;
      const t = THEMES[theme];
      this.hemi.color.setHex(t.lightColor);
      this.hemi.intensity = this.hemiBase;
      this.hooks.onZoneEnter?.(z, theme);
    }

    // shelter checkpoint (п.37)
    let inside = -1;
    for (const s of this.built.shelters) {
      if (cell.x >= s.x0 && cell.x <= s.x1 && cell.y >= s.y0 && cell.y <= s.y1) {
        inside = s.zone;
        break;
      }
    }
    if (inside >= 0 && inside !== this.insideShelterZone) {
      writeSave({
        seed: this.layout.seed,
        mode: this.map.mode,
        x: px,
        z: pz,
        zone: inside,
        ts: Date.now(),
      });
      this.hooks.onCheckpoint?.(inside);
    }
    this.insideShelterZone = inside;

    // exit (п.2 — финальная дверь)
    if (!this.exited) {
      const last = this.layout.zones[this.layout.zones.length - 1];
      if (cell.x === last.exit.x && cell.y === last.exit.y) {
        this.exited = true;
        this.hooks.onExit?.();
      }
    }

    // dynamic systems
    this.updateFlicker(dt, px, pz);
    this.lightPool.update(px, pz, this.built.fixtures);
    this.dust.update(dt, px, pz);

    // ── entities: perception → FSM → movement → animation (п.40–42) ──
    if (this.entities.length) {
      camera.getWorldDirection(this.fwdVec);
      const ctx: EntityCtx = {
        grid,
        colliders: this.built.colliders,
        shelters: this.built.shelters,
        playerX: px,
        playerZ: pz,
        camX: camera.position.x,
        camZ: camera.position.z,
        fwdX: this.fwdVec.x,
        fwdZ: this.fwdVec.z,
        time: this.time,
      };
      for (const e of this.entities) {
        e.update(dt, ctx);
        if (e.caught) {
          e.caught = false;
          this.hooks.onCatch?.(e);
        }
      }
    }
  }

  /** noise events (footsteps, throws) → entity ears (radius per kind) */
  hearNoise(x: number, z: number, sprint: boolean): void {
    for (const e of this.entities) {
      e.onNoise(x, z, sprint ? e.def.hearSprint : e.def.hearWalk);
    }
  }

  /** cinematic death respawn: entities go home (п.42) */
  resetEntities(): void {
    for (const e of this.entities) e.resetToSpawn();
  }

  /** pick a nearby fixture every few seconds and stutter its light (п.2) */
  private updateFlicker(dt: number, px: number, pz: number): void {
    if (this.flickerLeft > 0) {
      this.flickerLeft -= dt;
      // stutter pattern while active
      const on = Math.sin(this.flickerLeft * 47) > -0.35;
      this.lightPool.setFlicker(this.flickerIdx, on ? 1 : 0.15);
      if (this.flickerLeft <= 0) this.lightPool.setFlicker(-1, 1);
      return;
    }
    this.flickerTimer -= dt;
    if (this.flickerTimer > 0) return;
    this.flickerTimer = 6 + (this.layout.seed % 7) * 0.9 + Math.random() * 5;
    // nearest fixture within 26 m
    let best = -1;
    let bestD = 26 * 26;
    const fx = this.built.fixtures;
    for (let i = 0; i < fx.length; i++) {
      const dx = fx[i].x - px;
      const dz = fx[i].z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestD && d2 > 4) {
        bestD = d2;
        best = i;
      }
    }
    if (best >= 0) {
      this.flickerIdx = best;
      this.flickerLeft = 0.9 + Math.random() * 1.4;
    }
  }

  /** manual mode: record surroundings (п.14) — cell coords */
  recordAround(cx: number, cy: number): number {
    return this.map.record(cx, cy);
  }

  dispose(): void {
    for (const e of this.entities) {
      e.rig.group.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    }
    this.entities.length = 0;
    this.built.dispose();
    this.dust.dispose();
    this.group.clear();
  }
}
