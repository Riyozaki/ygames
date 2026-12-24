// Zone spawn resolution — «состав варьируется по локациям» (п.15/14):
// pools come from THEME_ENTITIES; some zones get none; deterministic per seed.

import { Rng, hashString } from '../core/rng';
import { cellToWorld, isFloor, zoneAt, type Grid } from '../gen/grid';
import type { AABB } from '../core/collision';
import type { Layout } from '../gen/layout';
import { THEME_ENTITIES, type EntityKind } from './defs';
import { inShelter } from './path';

export interface SpawnPoint {
  kind: EntityKind;
  cellX: number;
  cellY: number;
  zone: number;
}

export interface ShelterRect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const MIN_DIST_FROM_SPAWN = 16; // cells (~48 m) — no campers at spawn
const MIN_DIST_FROM_ENTRY = 3;

/**
 * Resolve entity spawns for a layout. Deterministic: same seed → same spawns.
 * Rules: pool from theme (empty pool = zone without entities), ~20% of
 * eligible zones stay empty, 1–2 entities, never near spawn/entry/shelter.
 */
export function resolveSpawns(
  layout: Layout,
  shelters: readonly ShelterRect[],
  seed: number,
  colliders: readonly AABB[] = [],
): SpawnPoint[] {
  const rng = new Rng(hashString(`entities:${seed}`));
  const g: Grid = layout.grid;
  const out: SpawnPoint[] = [];

  for (const zone of layout.zones) {
    // theme index ↔ theme id: THEMES order matches THEME_ENTITIES key order
    const pool = themePoolByIndex(zone.theme);
    if (pool.length === 0) continue;
    if (rng.chance(0.2)) continue; // «где-то нет» даже при непустом пуле

    const count = rng.chance(0.3) ? 2 : 1;
    for (let i = 0; i < count; i++) {
      const cell = pickSpawnCell(g, zone.rect, layout, shelters, rng, colliders);
      if (!cell) continue;
      out.push({ kind: rng.pick(pool), cellX: cell.x, cellY: cell.y, zone: zone.index });
    }
  }
  return out;
}

function themePoolByIndex(themeIndex: number): EntityKind[] {
  const keys = Object.keys(THEME_ENTITIES); // order = THEMES order
  return THEME_ENTITIES[keys[themeIndex]] ?? [];
}

function pickSpawnCell(
  g: Grid,
  rect: { x0: number; y0: number; x1: number; y1: number },
  layout: Layout,
  shelters: readonly ShelterRect[],
  rng: Rng,
  colliders: readonly AABB[],
): { x: number; y: number } | null {
  const sx = layout.spawn.x;
  const sy = layout.spawn.y;
  for (let t = 0; t < 40; t++) {
    const x = rng.int(rect.x0, rect.x1);
    const y = rng.int(rect.y0, rect.y1);
    if (!isFloor(g, x, y)) continue;
    if (y === layout.neckRow) continue; // main corridor stays clear
    if (Math.abs(x - sx) + Math.abs(y - sy) < MIN_DIST_FROM_SPAWN) continue;
    if (zoneAt(g, x, y) < 0) continue;
    // distance from zone entry/exit nodes
    const zone = layout.zones.find((z) => z.rect.x0 <= x && x <= z.rect.x1 && z.rect.y0 <= y && y <= z.rect.y1);
    if (zone) {
      if (Math.abs(x - zone.entry.x) + Math.abs(y - zone.entry.y) < MIN_DIST_FROM_ENTRY) continue;
      if (Math.abs(x - zone.exit.x) + Math.abs(y - zone.exit.y) < MIN_DIST_FROM_ENTRY) continue;
    }
    if (inShelter(x, y, shelters)) continue;
    // never spawn inside a prop collider (it would blind its own LOS)
    const w = cellToWorld(g, x, y);
    if (colliders.some((b) => w.x > b.minX && w.x < b.maxX && w.z > b.minZ && w.z < b.maxZ)) {
      continue;
    }
    // must have at least one open neighbour (not sealed)
    const open =
      isFloor(g, x + 1, y) || isFloor(g, x - 1, y) || isFloor(g, x, y + 1) || isFloor(g, x, y - 1);
    if (!open) continue;
    return { x, y };
  }
  return null;
}
