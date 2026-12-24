import { describe, expect, it } from 'vitest';
import { hashGrid, isFloor } from './grid';
import { generateLayout, GRID_W, isSpineOpen, neckCells, type Layout } from './layout';
import { THEMES } from './themes';
import { validateLayout } from './validate';

describe('layout structure', () => {
  const layout = generateLayout(1234);

  it('has 3 hubs and 6 branches (п.1 >5 веток, п.2 хабы 2-3)', () => {
    const hubs = layout.zones.filter((z) => z.kind === 'hub');
    const branches = layout.zones.filter((z) => z.kind === 'branch');
    expect(hubs).toHaveLength(3);
    expect(branches).toHaveLength(6);
    expect(layout.zones).toHaveLength(9);
  });

  it('is linear: hub-branch alternating until the trailing branches', () => {
    const kinds = layout.zones.map((z) => z.kind);
    expect(kinds[0]).toBe('hub');
    expect(kinds[2]).toBe('hub');
    expect(kinds[4]).toBe('hub');
    // trailing branches chain directly (linear path, п.44)
    expect(kinds.slice(5)).toEqual(['branch', 'branch', 'branch', 'branch']);
  });

  it('branches use distinct themes 0..5', () => {
    const themeIds = layout.zones.filter((z) => z.kind === 'branch').map((z) => z.theme);
    expect([...themeIds].sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5]);
    for (const id of themeIds) expect(THEMES[id]).toBeDefined();
  });

  it('every hub has a reachable shelter (п.37)', () => {
    for (const hub of layout.zones.filter((z) => z.kind === 'hub')) {
      expect(hub.shelter).toBeDefined();
      const s = hub.shelter!;
      expect(isFloor(layout.grid, s.center.x, s.center.y)).toBe(true);
      expect(isFloor(layout.grid, s.door.x, s.door.y)).toBe(true);
    }
  });

  it('clocks differ across all zones (п.6)', () => {
    const times = layout.zones.map((z) => Math.round(z.clockTime * 100) / 100);
    expect(new Set(times).size).toBe(times.length);
    for (const t of times) expect(t).toBeGreaterThanOrEqual(0);
    for (const t of times) expect(t).toBeLessThan(24);
  });

  it('spine (entry→exit through every zone and neck) is open by construction', () => {
    expect(isSpineOpen(layout)).toBe(true);
    for (let i = 0; i < layout.zones.length - 1; i++) {
      for (const c of neckCells(layout.zones[i], layout.zones[i + 1], layout.neckRow)) {
        expect(isFloor(layout.grid, c.x, c.y)).toBe(true);
      }
    }
  });

  it('spawn is on the floor in the first hub', () => {
    expect(isFloor(layout.grid, layout.spawn.x, layout.spawn.y)).toBe(true);
    expect(layout.zones[0].kind).toBe('hub');
  });
});

describe('determinism', () => {
  it('same seed → identical grid and clocks', () => {
    const a = generateLayout(777);
    const b = generateLayout(777);
    expect(hashGrid(a.grid)).toBe(hashGrid(b.grid));
    expect(a.zones.map((z) => z.clockTime)).toEqual(b.zones.map((z) => z.clockTime));
    expect(a.spawn).toEqual(b.spawn);
  });

  it('different seeds → different grids', () => {
    const a = generateLayout(1);
    const b = generateLayout(2);
    expect(hashGrid(a.grid)).not.toBe(hashGrid(b.grid));
  });
});

describe('seed sweep (procedural-gen skill: validate every result)', () => {
  it('100 seeds: valid, connected, shelters passable', () => {
    const failures: string[] = [];
    for (let seed = 1; seed <= 100; seed++) {
      let layout: Layout;
      try {
        layout = generateLayout(seed); // internal reject+retry already ran
      } catch (e) {
        failures.push(`seed ${seed}: generate threw: ${String(e)}`);
        continue;
      }
      const v = validateLayout(layout);
      if (!v.ok) failures.push(`seed ${seed}: ${v.problems.join('; ')}`);
      if (!isSpineOpen(layout)) failures.push(`seed ${seed}: spine blocked`);
    }
    expect(failures).toEqual([]);
  });
});

describe('grid dimensions', () => {
  it('fits the zone plan', () => {
    // 9 zones: 3×9 + 6×14 = 111 cells + 8 gaps×3 + margins 6 = 141
    expect(GRID_W).toBe(141);
    const last = generateLayout(5).zones.at(-1)!;
    expect(last.rect.x1).toBeLessThan(GRID_W);
  });
});
