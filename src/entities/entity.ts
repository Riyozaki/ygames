// Entity — binds perception → FSM → path → steering → animation (game-ai
// layering; perception writes facts on a staggered 8 Hz tick, decisions read
// them, movement runs every frame). Catch radius is checked here and reported
// to the game (п.41).

import { AABB, resolveCircle } from '../core/collision';
import { Rng } from '../core/rng';
import { cellToWorld, worldToCell, type Grid } from '../gen/grid';
import { ENTITY_DEFS, type EntityDef, type EntityKind } from './defs';
import { animateEntity, buildEntityRig, type EntityRig } from './mesh';
import { fsmTick, goalPair, initialFsm, type FsmFacts, type FsmState } from './fsm';
import { findPath, inShelter, randomCellNear, type Cell } from './path';
import { inCone, playerStaresAt, segmentBlocked } from './senses';

export interface EntityCtx {
  grid: Grid;
  colliders: AABB[];
  shelters: ReadonlyArray<{ x0: number; y0: number; x1: number; y1: number }>;
  playerX: number;
  playerZ: number;
  camX: number;
  camZ: number;
  fwdX: number;
  fwdZ: number;
  time: number;
}

const PERIOD = 0.12; // perception cadence (~8 Hz)

export class Entity {
  readonly def: EntityDef;
  readonly kind: EntityKind;
  readonly rig: EntityRig;

  x: number;
  z: number;
  private readonly spawnX: number;
  private readonly spawnZ: number;
  readonly anchorCellX: number;
  readonly anchorCellY: number;

  readonly fsm: FsmState = initialFsm();
  /** one-shot: heavy chase footstep — consumed by the game for audio */
  stepEvent = false;
  /** death-lunge pose driver (cinematic death, п.42) */
  lungeT = 0;

  private readonly facts: FsmFacts = {
    sees: false,
    stares: false,
    heard: false,
    near: 0,
    heardX: 0,
    heardZ: 0,
    distToPlayer: 999,
    lastKnownX: 0,
    lastKnownZ: 0,
    seenAge: 999,
  };
  private pendingNoise: { x: number; z: number } | null = null;
  private seenAge = 999;
  private path: Cell[] = [];
  private pathI = 0;
  private repathIn = 0;
  private percIn: number;
  private percDt = 0;
  private travelCheck = 0;
  private clears = 0;
  private yaw = 0;
  private phase = 0;
  private time = 0;
  private wanderGoal: Cell | null = null;
  private scanIn = 0;
  private scanTarget = 0;
  private readonly rng: Rng;

  constructor(
    kind: EntityKind,
    cellX: number,
    cellY: number,
    grid: Grid,
    rngSeed: number,
  ) {
    this.kind = kind;
    this.def = ENTITY_DEFS[kind];
    this.rng = new Rng(rngSeed);
    this.rig = buildEntityRig(kind);
    const w = cellToWorld(grid, cellX, cellY);
    this.x = w.x;
    this.z = w.z;
    this.spawnX = w.x;
    this.spawnZ = w.z;
    this.anchorCellX = cellX;
    this.anchorCellY = cellY;
    this.percIn = this.rng.range(0, PERIOD); // stagger across agents
    this.yaw = this.rng.range(0, Math.PI * 2);
    this.scanTarget = this.yaw;
    this.scanIn = this.rng.range(1, 3);
    this.lastX = this.x;
    this.lastZ = this.z;
  }

  get cellX(): number {
    return Math.floor(this.x / 3 + 1e-6);
  }

  get cellY(): number {
    return Math.floor(this.z / 3 + 1e-6);
  }

  /** noise event from the game (steps, throws…) — gated by this entity's ears */
  onNoise(x: number, z: number, radius: number): void {
    const d = Math.hypot(x - this.x, z - this.z);
    if (d < radius) this.pendingNoise = { x, z };
  }

  resetToSpawn(): void {
    this.x = this.spawnX;
    this.z = this.spawnZ;
    const f = this.fsm;
    f.state = 'idle';
    f.stateTime = 0;
    f.awareness = 0;
    f.hasLastKnown = false;
    f.heardAge = 999;
    f.wanderIn = 2.5;
    f.searchIn = 0;
    const pf = this.facts;
    pf.sees = false;
    pf.stares = false;
    pf.heard = false;
    pf.near = 0;
    pf.seenAge = 999;
    this.pendingNoise = null;
    this.path = [];
    this.pathI = 0;
    this.wanderGoal = null;
    this.lungeT = 0;
    this.seenAge = 999;
    this.repathIn = 0;
    this.percDt = 0;
    this.caught = false;
    this.scanIn = this.rng.range(1, 3);
    this.rig.group.position.set(this.x, 0, this.z);
  }

  /** perception + decisions on the staggered tick; movement every frame */
  update(dt: number, ctx: EntityCtx): void {
    this.time += dt;
    if (this.lungeT > 0) this.lungeT = Math.max(0, this.lungeT - dt);

    this.percIn -= dt;
    this.percDt += dt;
    if (this.percIn <= 0) {
      this.percIn += PERIOD;
      this.perceive(ctx, this.percDt);
      this.percDt = 0;
    }

    this.move(dt, ctx);
    this.animate(dt);
  }

  private perceive(ctx: EntityCtx, dt: number): void {
    const f = this.facts;
    const dx = ctx.playerX - this.x;
    const dz = ctx.playerZ - this.z;
    f.distToPlayer = Math.hypot(dx, dz);

    // ── vision: cheap cone first, then one ray (game-ai ordering) ──
    f.sees = false;
    const losClear =
      f.distToPlayer < 18 &&
      !segmentBlocked(this.x, this.z, ctx.playerX, ctx.playerZ, ctx.colliders);
    if (this.def.seeRadius > 0 && f.distToPlayer < this.def.seeRadius && losClear) {
      const dirX = Math.sin(this.yaw);
      const dirZ = Math.cos(this.yaw);
      const half = Math.cos(this.def.seeHalfAngle);
      f.sees = inCone(this.x, this.z, dirX, dirZ, ctx.playerX, ctx.playerZ, half);
    }
    // close presence with LOS: «услышал дыхание рядом» (п.40 — вблизи не спрячешься
    // без укрытия; за стеной/в убежище — по-прежнему безопасно)
    f.near = losClear && f.distToPlayer < 3.5 ? 1 - f.distToPlayer / 3.5 : 0;
    if (f.sees) {
      f.lastKnownX = ctx.playerX;
      f.lastKnownZ = ctx.playerZ;
      this.seenAge = 0;
    } else {
      this.seenAge += dt;
    }
    f.seenAge = this.seenAge;

    // ── gaze: player staring right at it (п.40) ──
    f.stares =
      !f.sees &&
      playerStaresAt(ctx.camX, ctx.camZ, ctx.fwdX, ctx.fwdZ, this.x, this.z, 22, ctx.colliders);

    // ── hearing: one queued noise per tick ──
    f.heard = false;
    if (this.pendingNoise) {
      f.heard = true;
      f.heardX = this.pendingNoise.x;
      f.heardZ = this.pendingNoise.z;
      this.pendingNoise = null;
    }

    const { changed } = fsmTick(this.fsm, f, this.def, dt);
    if (changed) {
      this.path = [];
      this.wanderGoal = null;
      this.repathIn = 0;
      this.clears = 0;
    }
  }

  private move(dt: number, ctx: EntityCtx): void {
    const fsm = this.fsm;
    const speed =
      fsm.state === 'chase'
        ? this.def.chaseSpeed
        : fsm.state === 'investigate' || fsm.state === 'search'
          ? this.def.walkSpeed * 1.35
          : this.def.walkSpeed;

    // ── goal selection ──
    let goal = goalPair(fsm, this.anchorCellX, this.anchorCellY);
    if (!this.def.hostile) {
      // companion follows the player (п.16)
      const d = Math.hypot(ctx.playerX - this.x, ctx.playerZ - this.z);
      goal = d > 5 ? { x: ctx.playerX, z: ctx.playerZ } : null;
    } else if (fsm.state === 'wander' && !goal) {
      if (!this.wanderGoal) {
        const c = randomCellNear(
          ctx.grid,
          this.anchorCellX,
          this.anchorCellY,
          this.def.wanderRadius,
          () => this.rng.float(),
          (x, y) => inShelter(x, y, ctx.shelters),
        );
        this.wanderGoal = c;
      }
      goal = this.wanderGoal ? cellToWorld(ctx.grid, this.wanderGoal.x, this.wanderGoal.y) : null;
    }

    // ── pathing (repath on change / timer / stuck) ──
    this.repathIn -= dt;
    const wantPath = goal !== null && (this.path.length === 0 || this.repathIn <= 0);
    if (wantPath && goal) {
      const from = worldToCell(ctx.grid, this.x, this.z);
      const to = worldToCell(ctx.grid, goal.x, goal.z);
      const p = findPath(ctx.grid, from.x, from.y, to.x, to.y, (x, y) =>
        inShelter(x, y, ctx.shelters),
      );
      if (p) {
        this.path = p;
        this.pathI = 0;
      } else if (this.path.length === 0) {
        this.wanderGoal = null; // unreachable → pick another later
      }
      this.repathIn = fsm.state === 'chase' ? 0.45 : 1.2;
    }

    // ── follow waypoints ──
    let vx = 0;
    let vz = 0;
    if (this.pathI < this.path.length) {
      const wp = cellToWorld(ctx.grid, this.path[this.pathI].x, this.path[this.pathI].y);
      const dx = wp.x - this.x;
      const dz = wp.z - this.z;
      const d = Math.hypot(dx, dz);
      const arrive = Math.max(0.35, speed * dt * 1.5);
      if (d < arrive) {
        this.pathI++;
      } else {
        vx = (dx / d) * speed;
        vz = (dz / d) * speed;
      }
    } else if (goal && fsm.state !== 'idle' && fsm.state !== 'wander') {
      // near-final approach straight to the goal point
      const dx = goal.x - this.x;
      const dz = goal.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d > 0.5) {
        vx = (dx / d) * speed;
        vz = (dz / d) * speed;
      }
    }

    const moving = vx !== 0 || vz !== 0;
    if (moving) {
      this.x += vx * dt;
      this.z += vz * dt;
      resolveCircle({ x: this.x, z: this.z }, this.def.radius, ctx.colliders);
      // grid world coords are centered on the origin (see cellToWorld)
      const hw = (ctx.grid.w * 3) / 2 - 0.4;
      const hh = (ctx.grid.h * 3) / 2 - 0.4;
      this.x = Math.max(-hw, Math.min(hw, this.x));
      this.z = Math.max(-hh, Math.min(hh, this.z));
      // face movement (chase already faces the player via lookYaw)
      const target = Math.atan2(vx, vz);
      this.yaw = angleLerp(this.yaw, target, 1 - Math.exp(-dt * 6));
    }

    // ── stuck guard (game-ai: repath after ~1.5 s without progress) ──
    this.travelCheck += dt;
    if (this.travelCheck >= 1.5) {
      const covered = Math.hypot(this.x - this.lastX, this.z - this.lastZ);
      if (moving && covered < 0.4) {
        this.clears++;
        this.path = [];
        this.wanderGoal = null;
        if (this.clears >= 2) {
          this.fsm.wanderIn = 0; // force a fresh goal next idle/wander
          this.clears = 0;
        }
      } else if (moving) {
        this.clears = 0;
      }
      this.lastX = this.x;
      this.lastZ = this.z;
      this.travelCheck = 0;
    }

    // ── catch (п.41): reached while alerted (chase/search/investigate) ──
    const alerted =
      this.fsm.state === 'chase' || this.fsm.state === 'search' || this.fsm.state === 'investigate';
    if (this.def.hostile && alerted && f_dist(this, ctx) < this.def.catchRadius) {
      this.caught = true;
    }
  }

  private lastX = 0;
  private lastZ = 0;
  caught = false;

  private animate(dt: number): void {
    const fsm = this.fsm;
    const targetSpeed =
      fsm.state === 'chase' ? this.def.chaseSpeed : fsm.state === 'idle' ? 0 : this.def.walkSpeed;
    const moving = this.pathI < this.path.length || fsm.state === 'chase';
    const speed01 = Math.min(1, (moving ? targetSpeed : 0) / this.def.chaseSpeed);
    this.phase += dt * (2.4 + speed01 * 7.5);

    // heavy chase steps → audio hook (one-shot per stride)
    if (fsm.state === 'chase' && moving) {
      const stride = Math.floor(this.phase / Math.PI);
      if (stride !== this.lastStride) {
        this.lastStride = stride;
        this.stepEvent = true;
      }
    }

    // body yaw: chase faces the player, otherwise movement already turned us
    let lookYaw = 0;
    let lookPitch = 0;
    if (fsm.hasLastKnown && (fsm.state === 'chase' || fsm.state === 'investigate')) {
      const target = Math.atan2(fsm.lastKnownX - this.x, fsm.lastKnownZ - this.z);
      this.yaw = angleLerp(this.yaw, target, 1 - Math.exp(-dt * 5));
      lookYaw = 0; // body faces target; head stays aligned
    } else if (fsm.state === 'idle') {
      // occasional glances
      lookYaw = Math.sin(this.time * 0.5) * 0.5;
    }

    // idle: slowly scan the room — life in the pose + the cone sweeps (п.40)
    if (fsm.state === 'idle' && speed01 < 0.05) {
      this.scanIn -= dt;
      if (this.scanIn <= 0) {
        this.scanTarget = this.yaw + this.rng.range(-1.5, 1.5);
        this.scanIn = this.rng.range(2.5, 5);
      }
      this.yaw = angleLerp(this.yaw, this.scanTarget, 1 - Math.exp(-dt * 1.1));
    }

    this.rig.group.position.set(this.x, 0, this.z);
    this.rig.body.rotation.y = this.yaw;
    animateEntity(this.rig, this.kind, {
      state: fsm.state,
      speed01,
      phase: this.phase,
      t: this.time,
      lookYaw,
      lookPitch,
      lunge: this.lungeT > 0 ? Math.min(1, this.lungeT * 3) : 0,
    });
  }

  private lastStride = -1;
}

function f_dist(e: Entity, ctx: EntityCtx): number {
  return Math.hypot(ctx.playerX - e.x, ctx.playerZ - e.z);
}

function angleLerp(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
