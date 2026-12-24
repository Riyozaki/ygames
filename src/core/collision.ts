// 2D (XZ) circle-vs-AABB collision. Pure math, no three.js — unit-testable.
// The world builds the same AABBs it renders from (collision == visuals,
// see RESEARCH.md §2.4).

export interface AABB {
  minX: number;
  minZ: number;
  maxX: number;
  maxZ: number;
}

export interface Point2 {
  x: number;
  z: number;
}

export function makeAABB(centerX: number, centerZ: number, width: number, depth: number): AABB {
  return {
    minX: centerX - width / 2,
    maxX: centerX + width / 2,
    minZ: centerZ - depth / 2,
    maxZ: centerZ + depth / 2,
  };
}

export function pointInAABB(p: Point2, box: AABB): boolean {
  return p.x >= box.minX && p.x <= box.maxX && p.z >= box.minZ && p.z <= box.maxZ;
}

export function circleOverlaps(p: Point2, radius: number, box: AABB): boolean {
  const cx = Math.max(box.minX, Math.min(p.x, box.maxX));
  const cz = Math.max(box.minZ, Math.min(p.z, box.maxZ));
  const dx = p.x - cx;
  const dz = p.z - cz;
  return dx * dx + dz * dz < radius * radius;
}

/**
 * Push `pos` out of every box it overlaps. Mutates and returns `pos`.
 * Resolves corner collisions along the push-out normal so the player slides
 * smoothly along walls.
 */
export function resolveCircle(pos: Point2, radius: number, boxes: readonly AABB[]): Point2 {
  for (const box of boxes) {
    // closest point on the box to the circle centre
    const cx = Math.max(box.minX, Math.min(pos.x, box.maxX));
    const cz = Math.max(box.minZ, Math.min(pos.z, box.maxZ));
    let dx = pos.x - cx;
    let dz = pos.z - cz;
    const d2 = dx * dx + dz * dz;

    if (d2 >= radius * radius) continue;

    if (d2 > 1e-10) {
      // outside or touching the surface: push along normal
      const d = Math.sqrt(d2);
      const push = radius - d;
      pos.x += (dx / d) * push;
      pos.z += (dz / d) * push;
    } else {
      // centre inside the box: escape through the nearest face
      const toMinX = pos.x - box.minX;
      const toMaxX = box.maxX - pos.x;
      const toMinZ = pos.z - box.minZ;
      const toMaxZ = box.maxZ - pos.z;
      const m = Math.min(toMinX, toMaxX, toMinZ, toMaxZ);
      if (m === toMinX) pos.x = box.minX - radius;
      else if (m === toMaxX) pos.x = box.maxX + radius;
      else if (m === toMinZ) pos.z = box.minZ - radius;
      else pos.z = box.maxZ + radius;
    }
  }
  return pos;
}
