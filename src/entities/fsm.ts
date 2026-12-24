// Entity FSM — pure decision layer (game-ai: states hold transitions, min
// state-time + enter/lose hysteresis, awareness meter gives fairness delay —
// «нет мгновенной реакции»). Entity class applies goals via goalPair();
// tests drive this file headless.

import type { EntityDef } from './defs';

export type EntState = 'idle' | 'wander' | 'investigate' | 'chase' | 'search' | 'return';

export interface FsmFacts {
  /** perception tick results (written by the sensor, read here) */
  sees: boolean;
  /** player is staring at the entity (п.40 «не смотреть прямо») */
  stares: boolean;
  /** fresh hearing event this tick (already gated by radius) */
  heard: boolean;
  /** 0..1 close-quarters sense (LOS clear, <3.5 m) — «услышал дыхание» */
  near: number;
  heardX: number;
  heardZ: number;
  distToPlayer: number;
  /** player position for vision updates (last known) */
  lastKnownX: number;
  lastKnownZ: number;
  /** seconds since the player was last seen */
  seenAge: number;
}

export interface FsmState {
  state: EntState;
  stateTime: number;
  awareness: number;
  lastKnownX: number;
  lastKnownZ: number;
  hasLastKnown: boolean;
  heardAge: number;
  wanderIn: number;
  searchIn: number;
}

export function initialFsm(): FsmState {
  return {
    state: 'idle',
    stateTime: 0,
    awareness: 0,
    lastKnownX: 0,
    lastKnownZ: 0,
    hasLastKnown: false,
    heardAge: 999,
    wanderIn: 2,
    searchIn: 0,
  };
}

const MIN_STATE = 0.45; // seconds — anti-flicker (game-ai gotcha)

export interface TickResult {
  /** set when the state changed (entity should repath) */
  changed: boolean;
}

/**
 * Advance the FSM one tick (call at perception cadence, 5–10 Hz).
 * The awareness meter is the ONLY path to chase from calm states (fairness).
 */
export function fsmTick(
  fsm: FsmState,
  facts: FsmFacts,
  def: EntityDef,
  dt: number,
): TickResult {
  fsm.stateTime += dt;
  fsm.heardAge += dt;
  const canTransition = fsm.stateTime >= MIN_STATE;

  // ── awareness meter ──
  let fill = 0;
  if (facts.sees && def.seeRadius > 0) {
    const near = 1 - Math.min(1, facts.distToPlayer / def.seeRadius);
    fill = 1.0 + 1.4 * near; // ~1 s to alert at range, ~0.4 s up close
  }
  if (facts.stares && def.stareAlert < 100) {
    fill += 1 / def.stareAlert; // direct gaze fills the meter (п.40)
  }
  if (facts.heard) {
    fill += 0.9 * (1 - Math.min(1, facts.distToPlayer / Math.max(1, def.hearSprint)));
  }
  if (facts.near > 0 && def.hostile) {
    fill += 0.75 * facts.near; // close + LOS: presence is undeniable
  }
  const calm = !facts.sees && !facts.stares && facts.near <= 0 && fsm.heardAge > 1.5;
  fsm.awareness += (fill - (calm ? 0.22 : 0.05)) * dt;
  fsm.awareness = Math.max(0, Math.min(1, fsm.awareness));

  // perception writes memory
  if (facts.heard) {
    fsm.lastKnownX = facts.heardX;
    fsm.lastKnownZ = facts.heardZ;
    fsm.hasLastKnown = true;
    fsm.heardAge = 0;
  }
  if (facts.sees) {
    fsm.lastKnownX = facts.lastKnownX;
    fsm.lastKnownZ = facts.lastKnownZ;
    fsm.hasLastKnown = true;
    fsm.heardAge = 0;
  }

  const prev = fsm.state;
  let next: EntState = prev;
  const hostile = def.hostile;

  switch (prev) {
    case 'idle':
      if (fsm.awareness >= 1 && hostile) next = 'chase';
      else if (facts.heard && hostile) next = 'investigate';
      else if (!hostile) next = 'wander'; // companion follows (goal = player)
      else if (fsm.wanderIn <= 0) next = 'wander';
      break;

    case 'wander':
      if (fsm.awareness >= 1 && hostile) next = 'chase';
      else if (facts.heard && hostile) next = 'investigate';
      else if (fsm.wanderIn <= 0) next = 'idle';
      break;

    case 'investigate':
      if (fsm.awareness >= 1 && hostile) next = 'chase';
      else if (facts.sees && hostile) next = 'chase'; // already alerted
      else if (fsm.heardAge > def.memory && fsm.searchIn <= 0) next = 'return';
      break;

    case 'chase':
      // exit: sight lost long enough OR beyond lose radius (hysteresis)
      if (!facts.sees && (facts.seenAge > def.memory || facts.distToPlayer > def.loseRadius)) {
        next = fsm.hasLastKnown ? 'search' : 'return';
      }
      if (!hostile) next = 'wander';
      break;

    case 'search':
      if (facts.sees && hostile) next = 'chase';
      else if (fsm.searchIn <= 0) next = 'return';
      break;

    case 'return':
      if (facts.heard && hostile) next = 'investigate';
      else if (facts.sees && hostile) next = 'chase';
      else if (fsm.stateTime > 2.5) next = 'idle';
      break;
  }

  if (next !== prev && !canTransition) next = prev;

  // sub-goal timers
  if (next === 'wander' && prev !== 'wander') fsm.wanderIn = 3.5;
  if (next === 'wander') fsm.wanderIn -= dt;
  if (next === 'investigate' && prev !== 'investigate') fsm.searchIn = def.memory;
  if (next === 'search' && prev !== 'search') fsm.searchIn = 4.5;
  if (next === 'idle' && prev !== 'idle') fsm.wanderIn = 2.5;
  if (next === 'investigate' || next === 'search') fsm.searchIn -= dt;

  if (next !== prev) fsm.stateTime = 0; // min-state & return timing depend on it
  fsm.state = next;
  return { changed: next !== prev };
}

/** movement goal for the current state (null = hold / pick random near anchor) */
export function goalPair(
  fsm: FsmState,
  anchorX: number,
  anchorZ: number,
): { x: number; z: number } | null {
  switch (fsm.state) {
    case 'chase':
    case 'investigate':
    case 'search':
      return fsm.hasLastKnown ? { x: fsm.lastKnownX, z: fsm.lastKnownZ } : null;
    case 'return':
      return { x: anchorX, z: anchorZ };
    case 'idle':
      return null; // stand still — 'return' is the state that goes home
    case 'wander':
      return null; // entity picks a random cell near the anchor
  }
}
