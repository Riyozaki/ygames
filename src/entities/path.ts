// Grid A* for entities — coarsest graph that works (game-ai): 4-way on the
// level cell grid, Manhattan heuristic (admissible), no diagonal corner
// cutting, expansion cap so unreachable goals never flood.

import { CELL, Grid, isFloor } from '../gen/grid';

export interface Cell {
  x: number;
  y: number;
}

const MAX_EXPANSIONS = 4000;

function idx(g: Grid, x: number, y: number): number {
  return y * g.w + x;
}

export function cellKey(x: number, y: number): number {
  return y * 65536 + x;
}

export function inShelter(
  x: number,
  y: number,
  shelters: ReadonlyArray<{ x0: number; y0: number; x1: number; y1: number }>,
): boolean {
  for (const s of shelters) {
    if (x >= s.x0 - 1 && x <= s.x1 + 1 && y >= s.y0 - 1 && y <= s.y1 + 1) return true;
  }
  return false;
}

/**
 * A* from start to goal (both cells). Returns waypoints excluding start, or
 * null when unreachable within the expansion cap.
 * `blocked` — extra predicate (e.g. entity never enters shelters, п.37).
 */
export function findPath(
  g: Grid,
  sx: number,
  sy: number,
  gx: number,
  gy: number,
  blocked?: (x: number, y: number) => boolean,
): Cell[] | null {
  if (!isFloor(g, sx, sy) || !isFloor(g, gx, gy)) return null;
  if (sx === gx && sy === gy) return [];
  if (blocked?.(gx, gy)) return null;

  const n = g.w * g.h;
  const gScore = new Float32Array(n).fill(Infinity);
  const came = new Int32Array(n).fill(-1);
  const closed = new Uint8Array(n);
  const start = idx(g, sx, sy);
  const goal = idx(g, gx, gy);
  gScore[start] = 0;

  // simple binary-free open list: array with linear min — grid is tiny (≤2.3k)
  const open: number[] = [start];
  const h = (i: number): number => {
    const x = i % g.w;
    const y = (i / g.w) | 0;
    return Math.abs(x - gx) + Math.abs(y - gy);
  };

  let expansions = 0;
  while (open.length > 0) {
    if (++expansions > MAX_EXPANSIONS) return null;
    let bi = 0;
    for (let i = 1; i < open.length; i++) {
      if (gScore[open[i]] + h(open[i]) < gScore[open[bi]] + h(open[bi])) bi = i;
    }
    const cur = open[bi];
    open[bi] = open[open.length - 1];
    open.pop();
    if (cur === goal) {
      // reconstruct
      const path: Cell[] = [];
      let c = goal;
      while (c !== start) {
        path.push({ x: c % g.w, y: (c / g.w) | 0 });
        c = came[c];
        if (c < 0) return null;
      }
      path.reverse();
      return path;
    }
    if (closed[cur]) continue;
    closed[cur] = 1;

    const cx = cur % g.w;
    const cy = (cur / g.w) | 0;
    const neighbors: Array<[number, number]> = [
      [cx + 1, cy],
      [cx - 1, cy],
      [cx, cy + 1],
      [cx, cy - 1],
    ];
    for (const [nx, ny] of neighbors) {
      if (!isFloor(g, nx, ny)) continue;
      if (blocked?.(nx, ny)) continue;
      const ni = idx(g, nx, ny);
      if (closed[ni]) continue;
      const ng = gScore[cur] + 1;
      if (ng < gScore[ni]) {
        gScore[ni] = ng;
        came[ni] = cur;
        open.push(ni);
      }
    }
  }
  return null;
}

/** random floor cell near (ax, ay) within radius cells, avoiding blocks */
export function randomCellNear(
  g: Grid,
  ax: number,
  ay: number,
  radius: number,
  rand: () => number,
  blocked?: (x: number, y: number) => boolean,
): Cell | null {
  for (let tries = 0; tries < 24; tries++) {
    const ang = rand() * Math.PI * 2;
    const r = Math.sqrt(rand()) * radius;
    const x = Math.round(ax + Math.cos(ang) * r);
    const y = Math.round(ay + Math.sin(ang) * r);
    if (!isFloor(g, x, y)) continue;
    if (blocked?.(x, y)) continue;
    return { x, y };
  }
  return null;
}

/** world metres → cell centre */
export function cellCenter(x: number, y: number): { x: number; z: number } {
  // grid lines: x*CELL .. (x+1)*CELL — same as gen/grid cellToWorld
  return { x: (x + 0.5) * CELL, z: (y + 0.5) * CELL };
}
