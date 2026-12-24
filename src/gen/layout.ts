// World layout: a linear chain of hubs and branches (п.1 >5 веток, п.2 хабы,
// п.44 линейный путь) carved into one shared grid. Spine row is never blocked,
// so connectivity holds BY CONSTRUCTION; validateLayout() still checks it and
// generateLayout() rejects bad attempts with a derived seed (procedural-gen
// skill: reject → regenerate). Child RNG streams per system.

import { Rng, hashString } from '../core/rng';
import {
  Grid,
  carve,
  carveRect,
  createGrid,
  isFloor,
  solidify,
} from './grid';
import { THEMES } from './themes';
import { validateLayout } from './validate';

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface ShelterDef {
  /** interior cells (walkable) */
  rect: Rect;
  door: { x: number; y: number };
  center: { x: number; y: number };
}

export interface ZoneDef {
  index: number;
  kind: 'hub' | 'branch';
  theme: number;
  rect: Rect;
  name: string;
  /** hours 0..24 — unique per zone (п.6: time runs differently per branch) */
  clockTime: number;
  entry: { x: number; y: number };
  exit: { x: number; y: number };
  shelter?: ShelterDef;
}

export interface Layout {
  grid: Grid;
  zones: ZoneDef[];
  spawn: { x: number; y: number };
  neckRow: number;
  seed: number;
}

interface ZonePlan {
  kind: 'hub' | 'branch';
  theme: number;
  width: number;
}

/** hub → branch → hub → branch → hub → branches… (linear, п.44) */
const ZONE_PLAN: ZonePlan[] = [
  { kind: 'hub', theme: 0, width: 9 },
  { kind: 'branch', theme: 0, width: 14 },
  { kind: 'hub', theme: 0, width: 9 },
  { kind: 'branch', theme: 1, width: 14 },
  { kind: 'hub', theme: 0, width: 9 },
  { kind: 'branch', theme: 2, width: 14 },
  { kind: 'branch', theme: 3, width: 14 },
  { kind: 'branch', theme: 4, width: 14 },
  { kind: 'branch', theme: 5, width: 14 },
];

const BAND_Y0 = 2;
const BAND_Y1 = 13;
const NECK_Y = 8;
const GAP = 3; // cells between zones (the neck corridor)
const MARGIN = 3;

function computeWidth(): number {
  const widths = ZONE_PLAN.reduce((s, z) => s + z.width, 0);
  return MARGIN * 2 + widths + GAP * (ZONE_PLAN.length - 1);
}

export const GRID_W = computeWidth();
export const GRID_H = 16;

export function generateLayout(seed: number): Layout {
  for (let attempt = 0; attempt < 5; attempt++) {
    const s = (seed + attempt * 7919) >>> 0;
    const layout = tryGenerate(s);
    if (validateLayout(layout).ok) return layout;
  }
  throw new Error(`layout generation failed for seed ${seed}`);
}

function tryGenerate(seed: number): Layout {
  const grid = createGrid(GRID_W, GRID_H);
  const zones: ZoneDef[] = [];
  let cursor = MARGIN;

  ZONE_PLAN.forEach((plan, i) => {
    const rect: Rect = {
      x0: cursor,
      y0: BAND_Y0,
      x1: cursor + plan.width - 1,
      y1: BAND_Y1,
    };
    carveRect(grid, rect.x0, rect.y0, rect.x1, rect.y1, i);
    const theme = THEMES[plan.theme];
    // clocks: base + per-zone drift — unique per zone (п.6)
    const clockTime = (theme.clockBase + i * 1.37) % 24;
    zones.push({
      index: i,
      kind: plan.kind,
      theme: plan.theme,
      rect,
      name: plan.kind === 'hub' ? `УЗЕЛ-${hubNumber(zones)}` : theme.name,
      clockTime,
      entry: { x: rect.x0, y: NECK_Y },
      exit: { x: rect.x1, y: NECK_Y },
    });
    cursor = rect.x1 + GAP + 1;
  });

  // neck corridors (плавные переходы — физически соединены, п.3)
  for (let i = 0; i < zones.length - 1; i++) {
    const a = zones[i];
    const b = zones[i + 1];
    for (let x = a.rect.x1 + 1; x <= b.rect.x0 - 1; x++) carve(grid, x, NECK_Y, i);
  }

  // interiors — separate child stream so prop changes never reshuffle layout
  const rng = new Rng(hashString(`layout:${seed}`));
  for (const zone of zones) {
    if (zone.kind === 'branch') {
      addCores(grid, zone, rng);
      if (rng.chance(0.75)) addRoom(grid, zone, rng);
    } else {
      addShelter(grid, zone);
    }
  }

  const h0 = zones[0];
  const spawn = { x: (h0.rect.x0 + h0.rect.x1) >> 1, y: NECK_Y };
  return { grid, zones, spawn, neckRow: NECK_Y, seed };
}

function hubNumber(existing: ZoneDef[]): number {
  return existing.filter((z) => z.kind === 'hub').length + 1;
}

/** solid service cores break the open field — but never touch the spine row */
function addCores(grid: Grid, zone: ZoneDef, rng: Rng): void {
  const placed: Rect[] = [];
  const want = rng.int(2, 4);
  for (let attempt = 0; attempt < 40 && placed.length < want; attempt++) {
    const w = rng.int(3, 6);
    const h = rng.int(3, 5);
    const x0 = rng.int(zone.rect.x0 + 1, zone.rect.x1 - w);
    // keep off the spine (NECK_Y) and inside the band with a 1-cell margin
    const above = rng.chance(0.5);
    const y0 = above
      ? rng.int(zone.rect.y0 + 1, Math.min(zone.rect.y1 - h, NECK_Y - 1 - h))
      : rng.int(Math.max(zone.rect.y0 + 1, NECK_Y + 1), zone.rect.y1 - h);
    const rect: Rect = { x0, y0, x1: x0 + w - 1, y1: y0 + h - 1 };
    if (rect.y0 < zone.rect.y0 + 1 || rect.y1 > zone.rect.y1 - 1) continue;
    if (rect.y0 <= NECK_Y && rect.y1 >= NECK_Y) continue; // never on spine
    if (placed.some((p) => !(rect.x1 + 1 < p.x0 || rect.x0 > p.x1 + 1 || rect.y1 + 1 < p.y0 || rect.y0 > p.y1 + 1)))
      continue;
    placed.push(rect);
    for (let y = rect.y0; y <= rect.y1; y++) {
      for (let x = rect.x0; x <= rect.x1; x++) solidify(grid, x, y);
    }
  }
}

/** an enclosed room with one door — ring solid (except the door), interior stays floor */
function addRoom(grid: Grid, zone: ZoneDef, rng: Rng): void {
  const w = rng.int(4, 6);
  const h = rng.int(3, 4);
  const x0 = rng.int(zone.rect.x0 + 1, zone.rect.x1 - w);
  const above = rng.chance(0.5);
  const y0 = above
    ? rng.int(zone.rect.y0 + 1, Math.min(zone.rect.y1 - h, NECK_Y - 1 - h))
    : rng.int(Math.max(zone.rect.y0 + 1, NECK_Y + 1), zone.rect.y1 - h);
  const y1 = y0 + h - 1;
  const x1 = x0 + w - 1;
  if (y0 < zone.rect.y0 + 1 || y1 > zone.rect.y1 - 1) return;
  if (y0 <= NECK_Y && y1 >= NECK_Y) return;
  // abort if the footprint is not fully open (overlaps a core or another room)
  for (let y = y0 - 1; y <= y1 + 1; y++) {
    for (let x = x0 - 1; x <= x1 + 1; x++) {
      if (x < zone.rect.x0 || x > zone.rect.x1 || y < zone.rect.y0 || y > zone.rect.y1) continue;
      if (!isFloor(grid, x, y)) return;
    }
  }

  // door: a ring cell on the spine-facing side whose outside neighbour is open floor
  const doorX = x0 + rng.int(1, w - 2);
  const doorY = above ? y1 : y0;
  const outsideY = above ? y1 + 1 : y0 - 1;
  if (!isFloor(grid, doorX, outsideY)) return;

  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const ring = y === y0 || y === y1 || x === x0 || x === x1;
      if (ring && !(x === doorX && y === doorY)) solidify(grid, x, y);
    }
  }
}

/** shelter: 5×5 ring with 3×3 interior + door (п.37/41: safe room) */
function addShelter(grid: Grid, zone: ZoneDef): void {
  const rx0 = zone.rect.x0 + 1;
  const ry0 = zone.rect.y0 + 1;
  const rx1 = rx0 + 4;
  const ry1 = ry0 + 4;
  for (let y = ry0; y <= ry1; y++) {
    for (let x = rx0; x <= rx1; x++) {
      const ring = y === ry0 || y === ry1 || x === rx0 || x === rx1;
      if (ring) solidify(grid, x, y);
    }
  }
  const door = { x: rx1, y: ry0 + 2 };
  carve(grid, door.x, door.y, zone.index);
  zone.shelter = {
    rect: { x0: rx0 + 1, y0: ry0 + 1, x1: rx1 - 1, y1: ry1 - 1 },
    door,
    center: { x: rx0 + 2, y: ry0 + 2 },
  };
}

/** cells between two zones on the spine (for tests / debug) */
export function neckCells(a: ZoneDef, b: ZoneDef, row: number): Array<{ x: number; y: number }> {
  const out: Array<{ x: number; y: number }> = [];
  for (let x = a.rect.x1 + 1; x <= b.rect.x0 - 1; x++) out.push({ x, y: row });
  return out;
}

export function isSpineOpen(layout: Layout): boolean {
  const { grid, zones } = layout;
  for (let i = 0; i < zones.length; i++) {
    const r = zones[i].rect;
    for (let x = r.x0; x <= r.x1; x++) if (!isFloor(grid, x, NECK_Y)) return false;
    if (i < zones.length - 1) {
      for (const c of neckCells(zones[i], zones[i + 1], NECK_Y)) {
        if (!isFloor(grid, c.x, c.y)) return false;
      }
    }
  }
  return true;
}
