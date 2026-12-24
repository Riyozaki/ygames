import { describe, expect, it } from 'vitest';
import {
  carve,
  carveRect,
  cellToWorld,
  createGrid,
  floodFill,
  hashGrid,
  inBounds,
  isFloor,
  isWallH,
  isWallV,
  solidify,
  worldToCell,
  zoneAt,
} from './grid';

describe('grid edges (watertight by construction)', () => {
  it('starts fully closed with a solid border', () => {
    const g = createGrid(8, 6);
    expect(isWallH(g, 0, 0)).toBe(true); // border
    expect(isWallV(g, 0, 0)).toBe(true);
    expect(floodFill(g, 0, 0).count).toBe(0);
  });

  it('carving two adjacent cells opens exactly their shared edge', () => {
    const g = createGrid(8, 6);
    carve(g, 3, 3, 0);
    carve(g, 4, 3, 0);
    expect(isWallV(g, 4, 3)).toBe(false); // shared vertical edge open
    expect(isWallH(g, 3, 3)).toBe(true); // outer edges stay closed
    expect(isWallH(g, 4, 3)).toBe(true);
    expect(isWallV(g, 3, 3)).toBe(true);
    expect(isWallV(g, 5, 3)).toBe(true);
  });

  it('solidify re-closes edges around the cell', () => {
    const g = createGrid(8, 6);
    carveRect(g, 2, 2, 5, 4, 0);
    expect(isWallV(g, 4, 3)).toBe(false);
    solidify(g, 4, 3);
    expect(isFloor(g, 4, 3)).toBe(false);
    expect(isWallV(g, 4, 3)).toBe(true); // between (3,3) floor and (4,3) solid
    expect(isWallV(g, 5, 3)).toBe(true); // (4,3)-(5,3): solid-floor
    expect(isWallH(g, 3, 3)).toBe(false); // (3,2)-(3,3) both floor still open
    expect(zoneAt(g, 4, 3)).toBe(-1);
  });

  it('carve is idempotent and keeps zone of first carve', () => {
    const g = createGrid(8, 6);
    carve(g, 1, 1, 2);
    carve(g, 1, 1, 5);
    expect(zoneAt(g, 1, 1)).toBe(2);
  });
});

describe('floodFill', () => {
  it('counts only connected floor', () => {
    const g = createGrid(8, 6);
    carveRect(g, 1, 1, 3, 3, 0); // 9 cells
    carveRect(g, 6, 1, 7, 1, 0); // separate 2 cells
    const r = floodFill(g, 1, 1);
    expect(r.count).toBe(9);
    expect(r.mask[1 * 8 + 6]).toBe(0);
  });
});

describe('hashGrid / determinism helpers', () => {
  it('same construction → same hash; any change → different hash', () => {
    const a = createGrid(8, 6);
    const b = createGrid(8, 6);
    carveRect(a, 1, 1, 4, 4, 0);
    carveRect(b, 1, 1, 4, 4, 0);
    expect(hashGrid(a)).toBe(hashGrid(b));
    carve(b, 6, 5, 0);
    expect(hashGrid(a)).not.toBe(hashGrid(b));
  });
});

describe('coordinates', () => {
  it('cell ↔ world roundtrip', () => {
    const g = createGrid(40, 16);
    for (const [cx, cy] of [[0, 0], [13, 7], [39, 15]]) {
      const w = cellToWorld(g, cx, cy);
      const back = worldToCell(g, w.x, w.z);
      expect(back).toEqual({ x: cx, y: cy });
    }
  });

  it('inBounds guards', () => {
    const g = createGrid(4, 4);
    expect(inBounds(g, 0, 0)).toBe(true);
    expect(inBounds(g, -1, 0)).toBe(false);
    expect(inBounds(g, 4, 3)).toBe(false);
    expect(isFloor(g, 99, 99)).toBe(false);
  });
});
