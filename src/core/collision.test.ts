import { describe, expect, it } from 'vitest';
import { circleOverlaps, makeAABB, pointInAABB, resolveCircle } from './collision';

const box = makeAABB(0, 0, 2, 2); // square from -1..1 on both axes

describe('makeAABB', () => {
  it('centres correctly', () => {
    expect(box).toEqual({ minX: -1, maxX: 1, minZ: -1, maxZ: 1 });
  });
});

describe('pointInAABB / circleOverlaps', () => {
  it('detects points inside and outside', () => {
    expect(pointInAABB({ x: 0, z: 0 }, box)).toBe(true);
    expect(pointInAABB({ x: 1.5, z: 0 }, box)).toBe(false);
    expect(pointInAABB({ x: 1, z: -1 }, box)).toBe(true); // boundary counts
  });

  it('detects circle overlap with a face', () => {
    expect(circleOverlaps({ x: 1.2, z: 0 }, 0.3, box)).toBe(true);
    expect(circleOverlaps({ x: 1.4, z: 0 }, 0.3, box)).toBe(false);
  });

  it('detects circle overlap at a corner', () => {
    // corner at (1,1); centre at (1.3,1.3) is ~0.42 away → overlaps with r=0.5
    expect(circleOverlaps({ x: 1.3, z: 1.3 }, 0.5, box)).toBe(true);
    expect(circleOverlaps({ x: 1.5, z: 1.5 }, 0.5, box)).toBe(false);
  });
});

describe('resolveCircle', () => {
  it('leaves a far circle untouched', () => {
    const p = { x: 5, z: 5 };
    resolveCircle(p, 0.3, [box]);
    expect(p).toEqual({ x: 5, z: 5 });
  });

  it('pushes out of a face to exactly radius distance', () => {
    const p = { x: 1.1, z: 0 };
    resolveCircle(p, 0.3, [box]);
    expect(p.x).toBeCloseTo(1.3, 10);
    expect(p.z).toBeCloseTo(0, 10);
  });

  it('pushes out of a corner along the normal (slide-friendly)', () => {
    const p = { x: 1.2, z: 1.2 };
    resolveCircle(p, 0.3, [box]);
    const dx = p.x - 1;
    const dz = p.z - 1;
    expect(Math.hypot(dx, dz)).toBeCloseTo(0.3, 10);
    expect(dx).toBeGreaterThan(0);
    expect(dz).toBeGreaterThan(0);
  });

  it('escapes from inside the box through the nearest face', () => {
    const p = { x: 0.9, z: 0 }; // closer to +X face
    resolveCircle(p, 0.3, [box]);
    expect(p.x).toBeCloseTo(1.3, 10);
    expect(p.z).toBeCloseTo(0, 10);
  });

  it('resolves against multiple boxes sequentially', () => {
    const wallA = makeAABB(0, -3, 4, 0.3); // z ∈ [-3.15, -2.85]
    const wallB = makeAABB(0, 3, 4, 0.3); // z ∈ [2.85, 3.15]
    // deep inside wallA near the minZ face → eject through that face
    const p = { x: 0, z: -3.1 };
    resolveCircle(p, 0.3, [wallA, wallB]);
    expect(p.z).toBeCloseTo(-3.45, 10);
    // inside wallB near minZ face → eject back out the near side
    p.z = 2.9;
    resolveCircle(p, 0.3, [wallA, wallB]);
    expect(p.z).toBeCloseTo(2.55, 10);
  });

  it('never leaves the circle overlapping after resolution', () => {
    const walls = [makeAABB(0, -2, 6, 0.3), makeAABB(-3, 0, 0.3, 6), makeAABB(3, 0, 0.3, 6)];
    const p = { x: 2.9, z: -1.9 };
    resolveCircle(p, 0.32, walls);
    for (const w of walls) expect(circleOverlaps(p, 0.32 - 1e-9, w)).toBe(false);
  });
});
