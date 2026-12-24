// Prop geometry builders — composed primitives with readable silhouettes and
// small life-details (каждая модель — не заглушка; фидбек «модельки качественнее»).
// All geometry is local; the level places, rotates and merges per material.

import * as THREE from 'three';

export type MatKey = 'wood' | 'metal' | 'paper' | 'frame';

export interface PropInstance {
  geos: Array<{ geo: THREE.BufferGeometry; mat: MatKey }>;
  /** footprint before rotation (metres) */
  colliderW: number;
  colliderD: number;
}

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0): THREE.BufferGeometry => {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
};

const cyl = (
  rt: number,
  rb: number,
  h: number,
  seg: number,
  x = 0,
  y = 0,
  z = 0,
): THREE.BufferGeometry => {
  const g = new THREE.CylinderGeometry(rt, rb, h, seg);
  g.translate(x, y, z);
  return g;
};

export function buildProp(kind: string): PropInstance | null {
  switch (kind) {
    case 'desk':
      // top + modesty panel + 3-drawer pedestal with handles + legs + papers + cup
      return {
        geos: [
          { geo: box(1.4, 0.045, 0.7, 0, 0.72, 0), mat: 'wood' },
          { geo: box(1.36, 0.02, 0.66, 0, 0.69, 0), mat: 'wood' }, // under-top lip
          { geo: box(1.2, 0.3, 0.03, 0, 0.5, -0.32), mat: 'wood' }, // modesty panel
          // pedestal (right)
          { geo: box(0.4, 0.6, 0.54, 0.44, 0.36, 0.02), mat: 'wood' },
          { geo: box(0.37, 0.16, 0.02, 0.44, 0.56, 0.3), mat: 'wood' },
          { geo: box(0.37, 0.16, 0.02, 0.44, 0.37, 0.3), mat: 'wood' },
          { geo: box(0.37, 0.16, 0.02, 0.44, 0.18, 0.3), mat: 'wood' },
          { geo: box(0.12, 0.02, 0.03, 0.44, 0.56, 0.32), mat: 'metal' },
          { geo: box(0.12, 0.02, 0.03, 0.44, 0.37, 0.32), mat: 'metal' },
          { geo: box(0.12, 0.02, 0.03, 0.44, 0.18, 0.32), mat: 'metal' },
          // legs (left side)
          { geo: box(0.05, 0.68, 0.05, -0.64, 0.34, -0.29), mat: 'metal' },
          { geo: box(0.05, 0.68, 0.05, -0.64, 0.34, 0.29), mat: 'metal' },
          { geo: box(0.05, 0.68, 0.05, -0.2, 0.34, -0.29), mat: 'metal' },
          { geo: box(0.05, 0.68, 0.05, -0.2, 0.34, 0.29), mat: 'metal' },
          // life on the desk
          { geo: sheet(0.21, 0.29, -0.25, 0.747, 0.06, 0.2), mat: 'paper' },
          { geo: sheet(0.21, 0.29, -0.19, 0.752, -0.3, -0.15), mat: 'paper' },
          { geo: cyl(0.04, 0.035, 0.1, 10, -0.5, 0.79, -0.18), mat: 'metal' }, // cup
        ],
        colliderW: 1.4,
        colliderD: 0.7,
      };
    case 'chair':
      // school chair: 4 legs, seat, two-slat back
      return {
        geos: [
          { geo: box(0.46, 0.04, 0.46, 0, 0.44, 0), mat: 'wood' },
          { geo: box(0.04, 0.44, 0.04, -0.2, 0.22, -0.2), mat: 'metal' },
          { geo: box(0.04, 0.44, 0.04, 0.2, 0.22, -0.2), mat: 'metal' },
          { geo: box(0.04, 0.44, 0.04, -0.2, 0.22, 0.2), mat: 'metal' },
          { geo: box(0.04, 0.44, 0.04, 0.2, 0.22, 0.2), mat: 'metal' },
          // back posts + slats (gap reads as a real chair back)
          { geo: box(0.035, 0.5, 0.035, -0.2, 0.69, -0.21), mat: 'metal' },
          { geo: box(0.035, 0.5, 0.035, 0.2, 0.69, -0.21), mat: 'metal' },
          { geo: box(0.44, 0.1, 0.03, 0, 0.86, -0.21), mat: 'wood' },
          { geo: box(0.44, 0.1, 0.03, 0, 0.7, -0.21), mat: 'wood' },
          // cross brace
          { geo: box(0.4, 0.03, 0.03, 0, 0.1, 0.2), mat: 'metal' },
        ],
        colliderW: 0.5,
        colliderD: 0.5,
      };
    case 'cabinet':
      return {
        geos: [
          { geo: box(1.0, 1.78, 0.5, 0, 0.92, 0), mat: 'metal' },
          { geo: box(1.04, 0.06, 0.54, 0, 1.84, 0), mat: 'metal' }, // top lip
          { geo: box(0.96, 0.1, 0.46, 0, 0.07, 0), mat: 'frame' }, // plinth
          { geo: box(0.47, 1.5, 0.02, -0.25, 1.0, 0.26), mat: 'metal' }, // door L
          { geo: box(0.47, 1.5, 0.02, 0.25, 1.0, 0.26), mat: 'metal' }, // door R
          { geo: box(0.03, 0.14, 0.03, -0.04, 1.1, 0.29), mat: 'frame' },
          { geo: box(0.03, 0.14, 0.03, 0.04, 1.1, 0.29), mat: 'frame' },
          { geo: box(0.9, 0.03, 0.02, 0, 1.55, 0.27), mat: 'frame' }, // seam shadow
        ],
        colliderW: 1.0,
        colliderD: 0.5,
      };
    case 'partition':
      return {
        geos: [
          { geo: box(2.0, 1.3, 0.05, 0, 0.78, 0), mat: 'wood' }, // fabric panel
          { geo: box(2.04, 0.05, 0.07, 0, 1.45, 0), mat: 'metal' }, // top rail
          { geo: box(0.05, 1.45, 0.06, -1.0, 0.73, 0), mat: 'metal' },
          { geo: box(0.05, 1.45, 0.06, 1.0, 0.73, 0), mat: 'metal' },
          { geo: box(0.5, 0.04, 0.3, -0.85, 0.02, 0), mat: 'metal' }, // feet
          { geo: box(0.5, 0.04, 0.3, 0.85, 0.02, 0), mat: 'metal' },
        ],
        colliderW: 2.0,
        colliderD: 0.2,
      };
    case 'trash':
      return {
        geos: [
          { geo: cyl(0.23, 0.18, 0.52, 14, 0, 0.26, 0), mat: 'metal' },
          { geo: cyl(0.245, 0.245, 0.04, 14, 0, 0.53, 0), mat: 'metal' }, // rim
          { geo: cyl(0.2, 0.2, 0.02, 14, 0, 0.4, 0), mat: 'frame' }, // dark inside
          { geo: sphere(0.09, 10, 0.06, 0.5, 0.05), mat: 'paper' }, // crumpled paper
        ],
        colliderW: 0.5,
        colliderD: 0.5,
      };
    case 'paper':
      return {
        geos: [
          { geo: sheet(0.21, 0.29, 0, 0.012, 0.35, 0), mat: 'paper' },
          { geo: sheet(0.21, 0.29, 0.05, 0.016, -0.2, 0.04), mat: 'paper' },
        ],
        colliderW: 0,
        colliderD: 0,
      };
    case 'locker':
      return {
        geos: [
          { geo: box(0.9, 1.85, 0.45, 0, 0.96, 0), mat: 'metal' },
          { geo: box(0.42, 1.7, 0.02, -0.22, 0.98, 0.23), mat: 'metal' },
          { geo: box(0.42, 1.7, 0.02, 0.22, 0.98, 0.23), mat: 'metal' },
          { geo: box(0.03, 1.7, 0.01, 0, 0.98, 0.245), mat: 'frame' }, // seam
          // vents
          ...[-0.3, -0.24, -0.18].map((dy) => ({
            geo: box(0.24, 0.02, 0.01, -0.22, 1.7 + dy, 0.245),
            mat: 'frame' as MatKey,
          })),
          ...[-0.3, -0.24, -0.18].map((dy) => ({
            geo: box(0.24, 0.02, 0.01, 0.22, 1.7 + dy, 0.245),
            mat: 'frame' as MatKey,
          })),
          { geo: box(0.04, 0.1, 0.03, -0.05, 1.05, 0.25), mat: 'frame' }, // handles
          { geo: box(0.04, 0.1, 0.03, 0.05, 1.05, 0.25), mat: 'frame' },
          { geo: box(0.06, 0.05, 0.02, -0.05, 0.95, 0.26), mat: 'metal' }, // padlock
          { geo: box(0.84, 0.08, 0.4, 0, 0.05, 0), mat: 'frame' }, // plinth
        ],
        colliderW: 0.9,
        colliderD: 0.45,
      };
    case 'crate':
      return {
        geos: [
          { geo: box(0.9, 0.9, 0.9, 0, 0.45, 0), mat: 'wood' },
          { geo: box(0.96, 0.07, 0.1, 0, 0.82, 0), mat: 'wood' }, // battens
          { geo: box(0.96, 0.07, 0.1, 0, 0.12, 0), mat: 'wood' },
          { geo: box(0.1, 0.07, 0.96, 0, 0.82, 0), mat: 'wood' },
          { geo: box(0.1, 0.07, 0.96, 0, 0.12, 0), mat: 'wood' },
          ...[[-0.42, -0.42], [0.42, -0.42], [-0.42, 0.42], [0.42, 0.42]].map(([cx, cz]) =>
            box(0.08, 0.94, 0.08, cx, 0.47, cz),
          ).map((geo) => ({ geo, mat: 'wood' as MatKey })),
          { geo: box(0.86, 0.03, 0.86, 0, 0.915, 0), mat: 'wood' }, // lid
        ],
        colliderW: 0.9,
        colliderD: 0.9,
      };
    case 'barrel':
      return {
        geos: [
          { geo: cyl(0.36, 0.36, 1.1, 16, 0, 0.55, 0), mat: 'metal' },
          { geo: cyl(0.385, 0.385, 0.05, 16, 0, 0.3, 0), mat: 'metal' }, // ribs
          { geo: cyl(0.385, 0.385, 0.05, 16, 0, 0.8, 0), mat: 'metal' },
          { geo: cyl(0.37, 0.37, 0.04, 16, 0, 1.09, 0), mat: 'metal' }, // top rim
          { geo: cyl(0.06, 0.06, 0.03, 10, 0.14, 1.11, 0.1), mat: 'frame' }, // bung
          { geo: cyl(0.36, 0.36, 0.04, 16, 0, 0.03, 0), mat: 'frame' }, // base shadow
        ],
        colliderW: 0.8,
        colliderD: 0.8,
      };
    case 'pipe':
      return {
        geos: [
          { geo: rotateZ(cyl(0.09, 0.09, 3.2, 12, 0, 0, 0), Math.PI / 2), mat: 'metal' },
          { geo: rotateZ(cyl(0.13, 0.13, 0.12, 12, -1.2, 0, 0), Math.PI / 2), mat: 'metal' },
          { geo: rotateZ(cyl(0.13, 0.13, 0.12, 12, 1.2, 0, 0), Math.PI / 2), mat: 'metal' },
          // valve: stem + handwheel
          { geo: cyl(0.03, 0.03, 0.22, 8, 0.4, 2.36, 0), mat: 'metal' },
          { geo: wheelAt(0.4, 2.48, 0), mat: 'frame' },
        ],
        colliderW: 0, // wall-mounted, above head height
        colliderD: 0,
      };
    case 'mug':
      return {
        geos: [
          { geo: cyl(0.045, 0.04, 0.1, 12, 0, 0.05, 0), mat: 'paper' },
          { geo: cyl(0.04, 0.04, 0.01, 12, 0, 0.095, 0), mat: 'frame' }, // coffee
          { geo: handleAt(0.055, 0.055), mat: 'paper' },
        ],
        colliderW: 0,
        colliderD: 0,
      };
    case 'books':
      return {
        geos: [
          { geo: box(0.24, 0.045, 0.17, 0, 0.023, 0), mat: 'frame' },
          { geo: box(0.22, 0.04, 0.16, 0.015, 0.066, 0.01), mat: 'paper' },
          { geo: box(0.23, 0.035, 0.165, -0.01, 0.104, -0.005), mat: 'wood' },
          { geo: box(0.02, 0.11, 0.14, -0.11, 0.06, 0), mat: 'paper' }, // page edge
        ],
        colliderW: 0,
        colliderD: 0,
      };
    default:
      return null;
  }
}

function sheet(w: number, d: number, x: number, y: number, rot: number, z: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  g.rotateY(rot);
  g.translate(x, y, z);
  return g;
}

function sphere(r: number, seg: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(r, seg, Math.max(6, seg - 2));
  g.translate(x, y, z);
  return g;
}

/** mug handle: half-torus standing on XZ side */
function handleAt(x: number, y: number): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(0.035, 0.01, 6, 12, Math.PI * 1.2);
  g.rotateY(Math.PI / 2);
  g.rotateZ(-Math.PI / 0.6);
  g.translate(x, y, 0);
  return g;
}

/** valve handwheel on a vertical stem */
function wheelAt(x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.TorusGeometry(0.09, 0.016, 8, 18);
  g.rotateX(Math.PI / 2);
  g.translate(x, y, z);
  return g;
}

function planeOnFloor(w: number, d: number): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(-Math.PI / 2);
  g.translate(0, 0.012, 0);
  return g;
}
void planeOnFloor;

function rotateZ(g: THREE.BufferGeometry, angle: number): THREE.BufferGeometry {
  g.rotateZ(angle);
  g.translate(0, 2.25, 0); // mounted high along the wall
  return g;
}

/** Shelter interior: bed with headboard + locker + blanket + slippers (п.37) */
export function buildShelterKit(): Array<{ geo: THREE.BufferGeometry; mat: MatKey }> {
  const bedBase = box(1.9, 0.3, 0.95, -0.6, 0.15, -0.6);
  const slat = box(1.94, 0.05, 0.99, -0.6, 0.33, -0.6);
  const mattress = box(1.85, 0.16, 0.9, -0.6, 0.44, -0.6);
  const pillow = box(0.45, 0.1, 0.32, -1.25, 0.57, -0.6);
  const blanket = box(0.9, 0.07, 0.88, 0.1, 0.55, -0.6);
  const headboard = box(0.06, 0.75, 0.95, -1.57, 0.5, -0.6);
  const locker = box(0.7, 1.7, 0.4, 0.9, 0.85, -1.1);
  const lockerDoor = box(0.64, 1.5, 0.02, 0.9, 0.9, -0.89);
  const lockerHandle = box(0.04, 0.1, 0.03, 0.66, 0.95, -0.88);
  const slipper1 = box(0.1, 0.04, 0.24, -0.4, 0.02, 0.1);
  const slipper2 = box(0.1, 0.04, 0.24, -0.24, 0.02, 0.16);
  return [
    { geo: bedBase, mat: 'wood' },
    { geo: slat, mat: 'wood' },
    { geo: headboard, mat: 'wood' },
    { geo: mattress, mat: 'paper' },
    { geo: pillow, mat: 'paper' },
    { geo: blanket, mat: 'paper' },
    { geo: locker, mat: 'metal' },
    { geo: lockerDoor, mat: 'metal' },
    { geo: lockerHandle, mat: 'frame' },
    { geo: slipper1, mat: 'paper' },
    { geo: slipper2, mat: 'paper' },
  ];
}

export const SHELTER_COLLIDERS: Array<{ w: number; d: number; x: number; z: number }> = [
  { w: 1.9, d: 0.95, x: -0.6, z: -0.6 },
  { w: 0.7, d: 0.4, x: 0.9, z: -1.1 },
];

/** Wall clock showing a per-zone time (п.6) — built facing +Z. */
export function buildClock(hours: number): THREE.Group {
  const group = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2b2823, roughness: 0.7 });
  const faceMat = new THREE.MeshStandardMaterial({ color: 0xe8e2d2, roughness: 0.85 });
  const handMat = new THREE.MeshBasicMaterial({ color: 0x1c1a17 });

  const rim = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.05, 28), frameMat);
  rim.rotation.x = Math.PI / 2;
  group.add(rim);

  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.16, 0.012, 8, 28), frameMat);
  bezel.position.z = 0.026;
  group.add(bezel);

  const face = new THREE.Mesh(new THREE.CircleGeometry(0.15, 28), faceMat);
  face.position.z = 0.021;
  group.add(face);

  // hour ticks
  const tickMat = handMat;
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2;
    const tick = new THREE.Mesh(new THREE.BoxGeometry(0.008, i % 3 === 0 ? 0.024 : 0.014, 0.003), tickMat);
    tick.position.set(Math.sin(a) * 0.132, Math.cos(a) * 0.132, 0.024);
    tick.rotation.z = -a;
    group.add(tick);
  }

  const minuteAngle = -((hours % 1) * Math.PI * 2);
  const hourAngle = -((hours % 12) / 12) * Math.PI * 2;

  const minuteGeo = new THREE.BoxGeometry(0.011, 0.13, 0.004);
  minuteGeo.translate(0, 0.065, 0);
  const minute = new THREE.Mesh(minuteGeo, handMat);
  minute.position.z = 0.026;
  minute.rotation.z = minuteAngle;
  group.add(minute);

  const hourGeo = new THREE.BoxGeometry(0.014, 0.09, 0.004);
  hourGeo.translate(0, 0.045, 0);
  const hour = new THREE.Mesh(hourGeo, handMat);
  hour.position.z = 0.028;
  hour.rotation.z = hourAngle;
  group.add(hour);

  const cap = new THREE.Mesh(new THREE.SphereGeometry(0.014, 10, 8), handMat);
  cap.position.z = 0.03;
  group.add(cap);

  return group;
}
