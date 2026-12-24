// Layout validation: flood-fill connectivity from spawn, anchors reachable,
// shelter passable. Used by generateLayout (reject → derived seed) and by the
// 100-seed sweep in tests (procedural-gen skill workflow).

import { floodFill, isFloor } from './grid';
import type { Layout } from './layout';

export interface Validation {
  ok: boolean;
  problems: string[];
}

export function validateLayout(layout: Layout): Validation {
  const problems: string[] = [];
  const { grid, zones, spawn } = layout;

  if (!isFloor(grid, spawn.x, spawn.y)) {
    problems.push(`spawn (${spawn.x},${spawn.y}) is not floor`);
    return { ok: false, problems };
  }

  const { mask, count } = floodFill(grid, spawn.x, spawn.y);
  let total = 0;
  for (let i = 0; i < grid.floor.length; i++) total += grid.floor[i];
  if (count !== total) {
    problems.push(`unreachable floor: ${total - count}/${total} cells`);
  }

  const reachable = (x: number, y: number): boolean => mask[y * grid.w + x] === 1;

  for (const zone of zones) {
    for (const [label, p] of [
      ['entry', zone.entry],
      ['exit', zone.exit],
    ] as const) {
      if (!isFloor(grid, p.x, p.y)) problems.push(`zone ${zone.index} ${label} not floor`);
      else if (!reachable(p.x, p.y)) problems.push(`zone ${zone.index} ${label} unreachable`);
    }
    if (zone.kind === 'hub') {
      if (!zone.shelter) problems.push(`hub ${zone.index} has no shelter`);
      else {
        const s = zone.shelter;
        if (!isFloor(grid, s.door.x, s.door.y)) problems.push(`hub ${zone.index} shelter door blocked`);
        if (!reachable(s.center.x, s.center.y)) problems.push(`hub ${zone.index} shelter unreachable`);
      }
    }
  }

  return { ok: problems.length === 0, problems };
}
