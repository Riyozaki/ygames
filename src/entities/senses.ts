// Perception math — pure functions (game-ai: cheap-to-expensive checks, one
// sensor writes facts, decisions never raycast; fairness: awareness meter
// instead of instant reaction). Unit-tested in senses.test.ts.

import { AABB } from '../core/collision';

/** 2D segment vs AABB list — true when the segment hits any box (LOS blocked) */
export function segmentBlocked(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  boxes: readonly AABB[],
): boolean {
  const dx = bx - ax;
  const dz = bz - az;
  for (const b of boxes) {
    // slab test in 2D (y ignored — walls are full height in our world)
    const { minX, maxX, minZ, maxZ } = b;
    // observer standing inside this box (e.g. spawned on a prop) — it must
    // not blind its own line of sight
    if (ax > minX && ax < maxX && az > minZ && az < maxZ) continue;

    let t0 = 0;
    let t1 = 1;
    // x slab
    if (Math.abs(dx) < 1e-9) {
      if (ax < minX || ax > maxX) continue;
    } else {
      let tn = (minX - ax) / dx;
      let tf = (maxX - ax) / dx;
      if (tn > tf) {
        const t = tn;
        tn = tf;
        tf = t;
      }
      t0 = Math.max(t0, tn);
      t1 = Math.min(t1, tf);
      if (t0 > t1) continue;
    }
    // z slab
    if (Math.abs(dz) < 1e-9) {
      if (az < minZ || az > maxZ) continue;
    } else {
      let tn = (minZ - az) / dz;
      let tf = (maxZ - az) / dz;
      if (tn > tf) {
        const t = tn;
        tn = tf;
        tf = t;
      }
      t0 = Math.max(t0, tn);
      t1 = Math.min(t1, tf);
      if (t0 > t1) continue;
    }
    return true; // segment intersects this box
  }
  return false;
}

/** inside view cone? dirX/dirZ = entity facing (normalised), returns cos-compare */
export function inCone(
  ex: number,
  ez: number,
  dirX: number,
  dirZ: number,
  tx: number,
  tz: number,
  halfAngleCos: number,
): boolean {
  const dx = tx - ex;
  const dz = tz - ez;
  const len = Math.hypot(dx, dz);
  if (len < 1e-6) return true;
  const dot = (dx / len) * dirX + (dz / len) * dirZ;
  return dot >= halfAngleCos;
}

/** is the player's gaze fixed on the entity (п.40 «не смотреть прямо»)? */
export function playerStaresAt(
  camX: number,
  camZ: number,
  fwdX: number,
  fwdZ: number,
  entX: number,
  entZ: number,
  maxDist: number,
  boxes: readonly AABB[],
): boolean {
  const dx = entX - camX;
  const dz = entZ - camZ;
  const dist = Math.hypot(dx, dz);
  if (dist > maxDist || dist < 0.5) return false;
  const dot = (dx / dist) * fwdX + (dz / dist) * fwdZ;
  if (dot < 0.975) return false; // ~12.5° tolerance
  return !segmentBlocked(camX, camZ, entX, entZ, boxes);
}

/** awareness meter: fills with rate, decays when calm (clamped 0..1) */
export function stepAwareness(current: number, fill: number, decay: number, dt: number): number {
  const v = current + fill * dt - decay * dt;
  return Math.max(0, Math.min(1, v));
}

/** hearing gain from loudness event: 1 at source, 0 at radius edge */
export function hearGain(dist: number, radius: number): number {
  if (dist >= radius) return 0;
  return 1 - dist / radius;
}
