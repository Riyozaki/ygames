// Entity Lab (п.40–42): headless tests for pathfinding, senses, FSM fairness
// and spawn resolution — the AI rules from DESIGN п.14/15/40 without a GPU.

import { describe, expect, it } from 'vitest';
import { createGrid, carve, isFloor, cellToWorld } from '../gen/grid';
import { generateLayout } from '../gen/layout';
import { ENTITY_DEFS, THEME_ENTITIES, type EntityKind } from './defs';
import { Entity } from './entity';
import { fsmTick, goalPair, initialFsm, type FsmFacts } from './fsm';
import { findPath, randomCellNear } from './path';
import { playerStaresAt, segmentBlocked, inCone, hearGain } from './senses';
import { resolveSpawns } from './spawns';
import { buildEntityRig, animateEntity } from './mesh';
import type { AABB } from '../core/collision';

function openGrid(w: number, h: number): ReturnType<typeof createGrid> {
  const g = createGrid(w, h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) carve(g, x, y, 0);
  return g;
}

function facts(over: Partial<FsmFacts> = {}): FsmFacts {
  return {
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
    ...over,
  };
}

describe('pathfinding (A*)', () => {
  it('finds a path around a wall and every step is on floor', () => {
    const g = openGrid(12, 12);
    // vertical wall with a gap at y=8
    for (let y = 0; y < 12; y++) if (y !== 8) g.floor[y * 12 + 5] = 0;

    const path = findPath(g, 1, 1, 10, 1, () => false);
    expect(path).not.toBeNull();
    const p = path!;
    // path excludes the start cell; first step is adjacent to it
    expect(Math.abs(p[0].x - 1) + Math.abs(p[0].y - 1)).toBe(1);
    expect(p[p.length - 1]).toEqual({ x: 10, y: 1 });
    for (const c of p) expect(isFloor(g, c.x, c.y)).toBe(true);
    // no diagonal jumps
    for (let i = 1; i < p.length; i++) {
      expect(Math.abs(p[i].x - p[i - 1].x) + Math.abs(p[i].y - p[i - 1].y)).toBe(1);
    }
  });

  it('returns null when sealed off', () => {
    const g = openGrid(7, 7);
    // seal a pocket at (1,1): walls on 4 sides
    const set = (x: number, y: number) => {
      g.floor[y * 7 + x] = 0;
    };
    set(2, 1);
    set(0, 1);
    set(1, 0);
    set(1, 2);
    // (1,1) reachable only through sealed neighbours → path from (5,5) to (1,1)
    expect(findPath(g, 5, 5, 1, 1, () => false)).toBeNull();
  });

  it('shelter cells are blocked for pathing', () => {
    const g = openGrid(9, 9);
    const shelters = [{ x0: 4, y0: 4, x1: 5, y1: 5 }];
    const path = findPath(g, 1, 4, 8, 4, (x, y) =>
      shelters.some((s) => x >= s.x0 && x <= s.x1 && y >= s.y0 && y <= s.y1),
    );
    expect(path).not.toBeNull();
    for (const c of path!) {
      const inside = c.x >= 4 && c.x <= 5 && c.y >= 4 && c.y <= 5;
      expect(inside).toBe(false);
    }
  });

  it('randomCellNear stays in radius and on floor', () => {
    const g = openGrid(15, 15);
    let i = 0;
    for (let t = 0; t < 20; t++) {
      const c = randomCellNear(g, 7, 7, 3, () => (i++ * 0.37) % 1, () => false);
      expect(c).not.toBeNull();
      expect(isFloor(g, c!.x, c!.y)).toBe(true);
      expect(Math.hypot(c!.x - 7, c!.y - 7)).toBeLessThanOrEqual(3.5);
    }
  });
});

describe('senses', () => {
  const wall: AABB[] = [{ minX: 4, maxX: 6, minZ: -1, maxZ: 1 }];
  const mid: AABB[] = [{ minX: -1, maxX: 1, minZ: 4, maxZ: 6 }];

  it('segmentBlocked: clear line vs wall between', () => {
    expect(segmentBlocked(0, 0, 10, 0, [])).toBe(false);
    expect(segmentBlocked(0, 0, 10, 0, wall)).toBe(true);
    // around the wall
    expect(segmentBlocked(0, 5, 10, 5, wall)).toBe(false);
  });

  it('inCone: inside vs behind', () => {
    // facing +Z
    expect(inCone(0, 0, 0, 1, 0, 8, 0.5)).toBe(true);
    expect(inCone(0, 0, 0, 1, 0, -8, 0.5)).toBe(false);
    expect(inCone(0, 0, 0, 1, 8, 1, 0.5)).toBe(false);
  });

  it('playerStaresAt: gaze + obstruction', () => {
    // camera at origin looking +Z, entity ahead
    expect(playerStaresAt(0, 0, 0, 1, 0, 10, 20, [])).toBe(true);
    // blocked by a wall directly between
    expect(playerStaresAt(0, 0, 0, 1, 0, 10, 20, mid)).toBe(false);
    // behind the camera
    expect(playerStaresAt(0, 0, 0, 1, 0, -10, 20, [])).toBe(false);
  });

  it('hearGain falls off with distance', () => {
    expect(hearGain(1, 10)).toBeCloseTo(0.9, 2);
    expect(hearGain(5, 10)).toBeCloseTo(0.5, 2);
    expect(hearGain(11, 10)).toBe(0);
  });
});

describe('FSM fairness & states', () => {
  const def = initialDef('stalker');

  it('a single glance does NOT trigger chase (fairness delay)', () => {
    const fsm = initialFsm();
    // one perception tick with sight, then calm
    fsmTick(fsm, facts({ sees: true, distToPlayer: 8, lastKnownX: 5, lastKnownZ: 5 }), def, 0.12);
    expect(fsm.state).not.toBe('chase');
    // sustained sight → chase within ~1.5 s
    let t = 0;
    while (t < 3 && fsm.state !== 'chase') {
      fsmTick(fsm, facts({ sees: true, distToPlayer: 8, lastKnownX: 5, lastKnownZ: 5 }), def, 0.12);
      t += 0.12;
    }
    expect(fsm.state).toBe('chase');
    expect(t).toBeLessThan(1.6);
  });

  it('noise → investigate; silence → return home', () => {
    const fsm = initialFsm();
    // min state time gates the first transition — tick until it fires
    for (let i = 0; i < 6 && fsm.state !== 'investigate'; i++) {
      fsmTick(fsm, facts({ heard: true, heardX: 4, heardZ: 4, distToPlayer: 5 }), def, 0.2);
    }
    expect(fsm.state).toBe('investigate');
    expect(fsm.lastKnownX).toBe(4);
    // memory runs out → return
    let t = 0;
    while (t < def.memory + 1 && fsm.state !== 'return') {
      fsmTick(fsm, facts({ distToPlayer: 30 }), def, 0.12);
      t += 0.12;
    }
    expect(fsm.state).toBe('return');
  });

  it('losing sight → search → return (hysteresis, no instant drop)', () => {
    const fsm = initialFsm();
    // build to chase
    for (let i = 0; i < 14 && fsm.state !== 'chase'; i++) {
      fsmTick(fsm, facts({ sees: true, distToPlayer: 5, lastKnownX: 2, lastKnownZ: 2 }), def, 0.12);
    }
    expect(fsm.state).toBe('chase');
    // sight lost, player still close → stays chase for memory seconds
    let t = 0;
    while (t < def.memory * 0.6) {
      fsmTick(fsm, facts({ seenAge: t, distToPlayer: 6, lastKnownX: 2, lastKnownZ: 2 }), def, 0.12);
      t += 0.12;
      expect(fsm.state).toBe('chase');
    }
    // after memory → search
    while (t < def.memory + 1 && fsm.state !== 'search') {
      fsmTick(fsm, facts({ seenAge: t, distToPlayer: 6, lastKnownX: 2, lastKnownZ: 2 }), def, 0.12);
      t += 0.12;
    }
    expect(fsm.state).toBe('search');
    // search times out → return
    while (t < def.memory + 8 && fsm.state !== 'return') {
      fsmTick(fsm, facts({ seenAge: t, distToPlayer: 40 }), def, 0.12);
      t += 0.12;
    }
    expect(fsm.state).toBe('return');
  });

  it('lurker never chases on sight alone (blind)', () => {
    const lurker = initialDef('lurker');
    const fsm = initialFsm();
    for (let i = 0; i < 30; i++) {
      fsmTick(fsm, facts({ sees: true, distToPlayer: 4, lastKnownX: 0, lastKnownZ: 0 }), lurker, 0.12);
    }
    expect(fsm.state).not.toBe('chase');
    // but noise still works
    fsmTick(fsm, facts({ heard: true, heardX: 3, heardZ: 3, distToPlayer: 6 }), lurker, 0.12);
    expect(fsm.state).toBe('investigate');
  });

  it('min state time prevents flicker', () => {
    const fsm = initialFsm();
    fsm.state = 'chase';
    fsm.stateTime = 0.1; // just entered — below MIN_STATE
    fsm.hasLastKnown = true;
    // sight already lost (would normally → search) — must hold chase briefly
    fsmTick(fsm, facts({ seenAge: 99, distToPlayer: 6, lastKnownX: 1, lastKnownZ: 1 }), def, 0.1);
    expect(fsm.state).toBe('chase');
    // after MIN_STATE the exit is allowed
    fsmTick(fsm, facts({ seenAge: 99, distToPlayer: 6, lastKnownX: 1, lastKnownZ: 1 }), def, 0.5);
    expect(fsm.state).toBe('search');
  });

  it('goals: chase points at last known, idle holds', () => {
    const fsm = initialFsm();
    fsm.state = 'chase';
    fsm.hasLastKnown = true;
    fsm.lastKnownX = 9;
    fsm.lastKnownZ = 7;
    expect(goalPair(fsm, 0, 0)).toEqual({ x: 9, z: 7 });
    fsm.state = 'idle';
    expect(goalPair(fsm, 3, 3)).toBeNull();
  });
});

describe('spawns (п.14/15)', () => {
  it('deterministic, on floor, away from spawn, kind matches theme pool', () => {
    for (const seed of [7, 42, 1337]) {
      const layout = generateLayout(seed);
      const a = resolveSpawns(layout, [], seed);
      const b = resolveSpawns(layout, [], seed);
      expect(a).toEqual(b);
      for (const sp of a) {
        expect(isFloor(layout.grid, sp.cellX, sp.cellY)).toBe(true);
        expect(sp.cellY).not.toBe(layout.neckRow);
        const d = Math.abs(sp.cellX - layout.spawn.x) + Math.abs(sp.cellY - layout.spawn.y);
        expect(d).toBeGreaterThanOrEqual(16);
        const zone = layout.zones[sp.zone];
        const keys = Object.keys(THEME_ENTITIES);
        const pool = THEME_ENTITIES[keys[zone.theme]];
        expect(pool).toContain(sp.kind);
      }
    }
  });

  it('school/void pools are empty (никаких сущностей)', () => {
    expect(THEME_ENTITIES.school).toEqual([]);
    expect(THEME_ENTITIES.void).toEqual([]);
  });
});

describe('entity rig & body', () => {
  it('builds and animates without NaN', () => {
    for (const kind of ['stalker', 'lurker', 'companion'] as const) {
      const rig = buildEntityRig(kind);
      animateEntity(rig, kind, {
        state: 'chase',
        speed01: 1,
        phase: 1.2,
        t: 3,
        lookYaw: 0.4,
        lookPitch: 0.1,
        lunge: 0.5,
      });
      expect(Number.isFinite(rig.hip.position.y)).toBe(true);
      expect(Number.isFinite(rig.lThigh.rotation.x)).toBe(true);
      rig.group.traverse((o) => {
        const m = o as { position?: { x: number; y: number; z: number } };
        if (m.position) {
          expect(Number.isFinite(m.position.x)).toBe(true);
          expect(Number.isFinite(m.position.y)).toBe(true);
          expect(Number.isFinite(m.position.z)).toBe(true);
        }
      });
    }
  });

  it('catch: chasing entity reaches a close player and flags caught', () => {
    const g = openGrid(14, 14);
    const e = new Entity('stalker', 3, 3, g, 123);
    // force chase at the player standing 4 m away
    e.fsm.state = 'chase';
    e.fsm.hasLastKnown = true;
    const home = cellToWorld(g, 3, 3);
    const ctxBase = {
      grid: g,
      colliders: [] as AABB[],
      shelters: [] as { x0: number; y0: number; x1: number; y1: number }[],
      playerX: home.x + 4,
      playerZ: home.z,
      camX: 0,
      camZ: 0,
      fwdX: 1,
      fwdZ: 0,
      time: 0,
    };
    e.fsm.lastKnownX = ctxBase.playerX;
    e.fsm.lastKnownZ = ctxBase.playerZ;
    let t = 0;
    while (!e.caught && t < 8) {
      e.fsm.lastKnownX = ctxBase.playerX;
      e.fsm.lastKnownZ = ctxBase.playerZ;
      e.update(0.1, { ...ctxBase, time: t });
      t += 0.1;
    }
    expect(e.caught).toBe(true);
    const d = Math.hypot(e.x - ctxBase.playerX, e.z - ctxBase.playerZ);
    expect(d).toBeLessThan(1.5);
  });

  it('companion is never caught and follows when far', () => {
    const g = openGrid(16, 16);
    const e = new Entity('companion', 2, 2, g, 99);
    const start = cellToWorld(g, 2, 2);
    const far = cellToWorld(g, 13, 13);
    const ctx = {
      grid: g,
      colliders: [] as AABB[],
      shelters: [] as { x0: number; y0: number; x1: number; y1: number }[],
      playerX: far.x,
      playerZ: far.z,
      camX: 0,
      camZ: 0,
      fwdX: 1,
      fwdZ: 0,
      time: 0,
    };
    const d0 = Math.hypot(start.x - ctx.playerX, start.z - ctx.playerZ);
    for (let t = 0; t < 6; t += 0.1) e.update(0.1, { ...ctx, time: t });
    expect(e.caught).toBe(false);
    // moved toward the player (distance shrank)
    const d1 = Math.hypot(e.x - ctx.playerX, e.z - ctx.playerZ);
    expect(d1).toBeLessThan(d0);
  });
});

// helper: real def from registry (keeps tests honest vs. tunables)
function initialDef(kind: EntityKind): (typeof ENTITY_DEFS)[EntityKind] {
  return ENTITY_DEFS[kind];
}

describe('post-catch regression («съел и игнорирует»)', () => {
  function mkWorld(size: number) {
    const g = openGrid(size, size);
    // border walls as colliders (like real levels)
    const half = (size * 3) / 2;
    const colliders: AABB[] = [
      { minX: -half, maxX: half, minZ: -half - 1, maxZ: -half },
      { minX: -half, maxX: half, minZ: half, maxZ: half + 1 },
      { minX: -half - 1, maxX: -half, minZ: -half, maxZ: half },
      { minX: half, maxX: half + 1, minZ: -half, maxZ: half },
    ];
    return { g, colliders };
  }

  it('entity reacts to walking player again after catch + reset', () => {
    const { g, colliders } = mkWorld(24);
    const e = new Entity('stalker', 8, 12, g, 5);
    const home = cellToWorld(g, 8, 12);
    const player = { x: home.x + 10, z: home.z };
    const ctx = {
      grid: g,
      colliders,
      shelters: [] as { x0: number; y0: number; x1: number; y1: number }[],
      playerX: player.x,
      playerZ: player.z,
      camX: player.x,
      camZ: player.z,
      fwdX: -1,
      fwdZ: 0,
      time: 0,
    };

    // phase 1: force a catch (as if it already chased)
    e.fsm.state = 'chase';
    e.fsm.hasLastKnown = true;
    e.fsm.lastKnownX = player.x;
    e.fsm.lastKnownZ = player.z;
    let t = 0;
    while (!e.caught && t < 12) {
      e.fsm.state = 'chase';
      e.fsm.hasLastKnown = true;
      e.fsm.lastKnownX = player.x;
      e.fsm.lastKnownZ = player.z;
      e.update(0.1, { ...ctx, time: t });
      t += 0.1;
    }
    expect(e.caught).toBe(true);

    // death → respawn (как в dieSequence)
    e.caught = false;
    e.resetToSpawn();

    // phase 2: player walks nearby again (steps → hearNoise)
    let reacted: string | null = null;
    t = 0;
    while (t < 6 && !reacted) {
      e.onNoise(player.x, player.z, e.def.hearWalk); // шаги
      e.update(0.1, { ...ctx, time: t });
      const st: string = e.fsm.state;
      if (st === 'investigate' || st === 'chase') reacted = st;
      t += 0.1;
    }
    expect(reacted).not.toBeNull();

    // phase 3: still-hunting — it must actually CLOSE IN and catch again
    let caught2 = false;
    while (t < 25 && !caught2) {
      e.onNoise(player.x, player.z, e.def.hearSprint);
      e.update(0.1, { ...ctx, time: t });
      if (e.caught) caught2 = true;
      t += 0.1;
    }
    expect(caught2).toBe(true);
  });

  it('vision works from a clear line (no false self-blocking)', () => {
    const { g, colliders } = mkWorld(24);
    const e = new Entity('stalker', 8, 12, g, 5);
    const home = cellToWorld(g, 8, 12);
    const player = { x: home.x + 8, z: home.z };
    // face the player explicitly
    (e as unknown as { yaw: number }).yaw = Math.atan2(player.x - home.x, player.z - home.z);
    const ctx = {
      grid: g,
      colliders,
      shelters: [] as { x0: number; y0: number; x1: number; y1: number }[],
      playerX: player.x,
      playerZ: player.z,
      camX: player.x,
      camZ: player.z,
      fwdX: -1,
      fwdZ: 0,
      time: 0,
    };
    let chased = false;
    for (let t = 0; t < 4 && !chased; t += 0.1) {
      e.update(0.1, { ...ctx, time: t });
      if (e.fsm.state === 'chase') chased = true;
    }
    expect(chased).toBe(true);
  });
});

describe('round-9 fixes (фидбек: «съел и игнорирует», вид снеговика)', () => {
  it('close range + LOS triggers chase even from behind (near-sense)', () => {
    const g = openGrid(16, 16);
    const e = new Entity('stalker', 8, 8, g, 3);
    const home = cellToWorld(g, 8, 8);
    // player stands 3 m BEHIND the entity (outside the cone)
    const player = { x: home.x - 3, z: home.z };
    (e as unknown as { yaw: number }).yaw = 0; // faces +Z, player at -X
    const ctx = {
      grid: g,
      colliders: [] as AABB[],
      shelters: [] as { x0: number; y0: number; x1: number; y1: number }[],
      playerX: player.x,
      playerZ: player.z,
      camX: player.x,
      camZ: player.z,
      fwdX: 1,
      fwdZ: 0,
      time: 0,
    };
    let chased = false;
    for (let t = 0; t < 3.5 && !chased; t += 0.1) {
      e.update(0.1, { ...ctx, time: t });
      if (e.fsm.state === 'chase') chased = true;
    }
    expect(chased).toBe(true);
  });

  it('wall between blocks the near-sense (пережидать за укрытием работает)', () => {
    const g = openGrid(16, 16);
    const e = new Entity('stalker', 8, 8, g, 3);
    const home = cellToWorld(g, 8, 8);
    const player = { x: home.x - 3, z: home.z };
    (e as unknown as { yaw: number }).yaw = 0;
    // wall strictly BETWEEN entity (home.x) and player (home.x - 3)
    const wall: AABB[] = [{ minX: home.x - 2.8, maxX: home.x - 2.2, minZ: home.z - 4, maxZ: home.z + 4 }];
    const ctx = {
      grid: g,
      colliders: wall,
      shelters: [] as { x0: number; y0: number; x1: number; y1: number }[],
      playerX: player.x,
      playerZ: player.z,
      camX: player.x,
      camZ: player.z,
      fwdX: 1,
      fwdZ: 0,
      time: 0,
    };
    let alerted = false;
    for (let t = 0; t < 4 && !alerted; t += 0.1) {
      e.update(0.1, { ...ctx, time: t });
      if (e.fsm.state === 'chase' || e.fsm.state === 'investigate') alerted = true;
    }
    expect(alerted).toBe(false); // ни шагов, ни взгляда, ни «дыхания» — тишина
  });

  it('observer inside a prop collider is not self-blinded', () => {
    const box: AABB[] = [{ minX: -1, maxX: 1, minZ: -1, maxZ: 1 }];
    // start inside the box, clear line beyond it
    expect(segmentBlocked(0, 0, 10, 0, box)).toBe(false);
    // but a wall BETWEEN still blocks
    const wall: AABB[] = [{ minX: 4, maxX: 5, minZ: -3, maxZ: 3 }];
    expect(segmentBlocked(0, 0, 10, 0, wall)).toBe(true);
  });

  it("stateTime resets on transition — 'return' actually walks home for 2.5s", () => {
    const def = initialDef('stalker');
    const fsm = initialFsm();
    // enter return from search
    fsm.state = 'search';
    fsm.stateTime = 10; // was accumulated before — must reset on transition
    fsm.searchIn = 0;
    fsmTick(fsm, facts({ distToPlayer: 40 }), def, 0.12);
    expect(fsm.state).toBe('return');
    // immediately after the transition it must NOT bounce to idle
    fsmTick(fsm, facts({ distToPlayer: 40 }), def, 0.12);
    expect(fsm.state).toBe('return');
    // …until 2.5 s in 'return'
    let t = 0;
    while (t < 3 && (fsm.state as string) === 'return') {
      fsmTick(fsm, facts({ distToPlayer: 40 }), def, 0.2);
      t += 0.2;
    }
    expect(fsm.state).toBe('idle');
    expect(t).toBeGreaterThan(2);
  });

  it('spawns never sit inside prop colliders', () => {
    const layout = generateLayout(42);
    // a collider covering the whole map except nothing → all cells rejected
    const half = (layout.grid.w * 3) / 2;
    const all: AABB[] = [{ minX: -half, maxX: half, minZ: -half, maxZ: half }];
    const spawns = resolveSpawns(layout, [], 42, all);
    expect(spawns).toEqual([]);
  });
});
