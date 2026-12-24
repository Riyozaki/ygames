// Plain-data world grid: floor cells + shared edges. Rendering and collision
// are both derived from this one structure — seams are watertight BY
// CONSTRUCTION (an edge is open iff both adjacent cells are floor), and the
// collider AABBs come from the same edges the meshes are built from
// (collision == visuals, RESEARCH §2.4).

export const CELL = 3; // metres per grid cell

export interface Grid {
  w: number;
  h: number;
  /** 1 = walkable */
  floor: Uint8Array;
  /** zone index per cell, -1 = solid */
  zone: Int8Array;
  /** north edge of cell (x,y): between (x,y-1) and (x,y). Size w*(h+1). 1 = wall */
  hEdge: Uint8Array;
  /** west edge of cell (x,y): between (x-1,y) and (x,y). Size (w+1)*h. 1 = wall */
  vEdge: Uint8Array;
}

export function createGrid(w: number, h: number): Grid {
  return {
    w,
    h,
    floor: new Uint8Array(w * h),
    zone: new Int8Array(w * h).fill(-1),
    hEdge: new Uint8Array(w * (h + 1)).fill(1),
    vEdge: new Uint8Array((w + 1) * h).fill(1),
  };
}

export function inBounds(g: Grid, x: number, y: number): boolean {
  return x >= 0 && y >= 0 && x < g.w && y < g.h;
}

export function isFloor(g: Grid, x: number, y: number): boolean {
  return inBounds(g, x, y) && g.floor[y * g.w + x] === 1;
}

export function zoneAt(g: Grid, x: number, y: number): number {
  return inBounds(g, x, y) ? g.zone[y * g.w + x] : -1;
}

const hIdx = (g: Grid, x: number, y: number): number => y * g.w + x;
const vIdx = (g: Grid, x: number, y: number): number => y * (g.w + 1) + x;

export function isWallH(g: Grid, x: number, y: number): boolean {
  // north edge of (x,y); y == 0 → world border
  if (x < 0 || x >= g.w || y < 0 || y > g.h) return true;
  return g.hEdge[hIdx(g, x, y)] === 1;
}

export function isWallV(g: Grid, x: number, y: number): boolean {
  // west edge of (x,y); x == 0 → world border
  if (y < 0 || y >= g.h || x < 0 || x > g.w) return true;
  return g.vEdge[vIdx(g, x, y)] === 1;
}

function syncEdgesAround(g: Grid, x: number, y: number): void {
  // edge open iff both adjacent cells are floor
  g.hEdge[hIdx(g, x, y)] = isFloor(g, x, y) && isFloor(g, x, y - 1) ? 0 : 1;
  if (y + 1 <= g.h) g.hEdge[hIdx(g, x, y + 1)] = isFloor(g, x, y + 1) && isFloor(g, x, y) ? 0 : 1;
  g.vEdge[vIdx(g, x, y)] = isFloor(g, x, y) && isFloor(g, x - 1, y) ? 0 : 1;
  if (x + 1 <= g.w) g.vEdge[vIdx(g, x + 1, y)] = isFloor(g, x + 1, y) && isFloor(g, x, y) ? 0 : 1;
}

/** Carve a floor cell (idempotent) and keep every shared edge consistent. */
export function carve(g: Grid, x: number, y: number, zone: number): void {
  if (!inBounds(g, x, y)) return;
  const i = y * g.w + x;
  const wasFloor = g.floor[i] === 1;
  g.floor[i] = 1;
  if (g.zone[i] < 0) g.zone[i] = zone;
  if (!wasFloor) syncEdgesAround(g, x, y);
}

/** Turn a floor cell back into solid; edges resync (used for room cores). */
export function solidify(g: Grid, x: number, y: number): void {
  if (!inBounds(g, x, y) || !isFloor(g, x, y)) return;
  const i = y * g.w + x;
  g.floor[i] = 0;
  g.zone[i] = -1;
  syncEdgesAround(g, x, y);
}

/** Carve a rectangle (inclusive bounds) into `zone`. */
export function carveRect(
  g: Grid,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  zone: number,
): void {
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) carve(g, x, y, zone);
}

/** L-shaped corridor carve between two cells (horizontal then vertical). */
export function carveCorridor(g: Grid, x1: number, y1: number, x2: number, y2: number, zone: number): void {
  const dx = Math.sign(x2 - x1);
  for (let x = x1; dx !== 0 && x !== x2 + dx; x += dx) carve(g, x, y1, zone);
  const dy = Math.sign(y2 - y1);
  for (let y = y1; dy !== 0 && y !== y2 + dy; y += dy) carve(g, x2, y, zone);
}

/** Flood-fill from (sx,sy); returns reachable mask + count. */
export function floodFill(
  g: Grid,
  sx: number,
  sy: number,
): { mask: Uint8Array; count: number } {
  const mask = new Uint8Array(g.w * g.h);
  if (!isFloor(g, sx, sy)) return { mask, count: 0 };
  const stack: number[] = [sy * g.w + sx];
  mask[sy * g.w + sx] = 1;
  let count = 0;
  while (stack.length) {
    const i = stack.pop()!;
    count++;
    const x = i % g.w;
    const y = (i / g.w) | 0;
    const tryNeighbor = (nx: number, ny: number): void => {
      if (!isFloor(g, nx, ny)) return;
      const ni = ny * g.w + nx;
      if (mask[ni]) return;
      mask[ni] = 1;
      stack.push(ni);
    };
    tryNeighbor(x + 1, y);
    tryNeighbor(x - 1, y);
    tryNeighbor(x, y + 1);
    tryNeighbor(x, y - 1);
  }
  return { mask, count };
}

/** Deterministic digest of grid state — for determinism tests. */
export function hashGrid(g: Grid): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  const mix = (v: number): void => {
    h1 = Math.imul(h1 ^ v, 0x01000193);
    h2 = Math.imul(h2 + v, 0x85ebca6b);
  };
  for (let i = 0; i < g.floor.length; i++) mix(g.floor[i] + g.zone[i] * 2);
  for (let i = 0; i < g.hEdge.length; i++) mix(g.hEdge[i]);
  for (let i = 0; i < g.vEdge.length; i++) mix(g.vEdge[i]);
  return (h1 >>> 0).toString(16) + (h2 >>> 0).toString(16);
}

/** Grid cell → world metres (cell centre). */
export function cellToWorld(g: Grid, x: number, y: number): { x: number; z: number } {
  return {
    x: (x - g.w / 2 + 0.5) * CELL,
    z: (y - g.h / 2 + 0.5) * CELL,
  };
}

export function worldToCell(g: Grid, wx: number, wz: number): { x: number; y: number } {
  return {
    x: Math.floor(wx / CELL + g.w / 2),
    y: Math.floor(wz / CELL + g.h / 2),
  };
}
