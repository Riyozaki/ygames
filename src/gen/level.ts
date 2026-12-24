// Level builder: grid → merged meshes + colliders + fixtures + props.
// Walls/floor/colliders all derive from the SAME edge data (collision ==
// visuals). Per-zone tinted materials give each branch its palette; shared
// prop/door parts merge globally to keep draw calls low.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { AABB, makeAABB } from '../core/collision';
import { Rng, hashString } from '../core/rng';
import { applyBoxUV, makeCarpet, makeCeiling, makeConcrete, makePlateTexture, makeWallpaper, makeWood } from '../render/textures';
import { CELL, Grid, isFloor, isWallH, isWallV, zoneAt } from './grid';
import type { Layout, ZoneDef } from './layout';
import { THEMES } from './themes';
import { buildClock, buildProp, buildShelterKit } from '../world/props';

export const WALL_H = 2.7;
const WALL_T = 0.3;
const TILE_WALL = 2.5;
const TILE_FLOOR = 2.0;
const TILE_CEIL = 2.4;

export interface FixtureInfo {
  x: number;
  z: number;
  zone: number;
  theme: number;
}

export interface ShelterInfo {
  zone: number;
  /** cell bounds of the safe interior */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  centerX: number;
  centerZ: number;
}

export interface LevelData {
  group: THREE.Group;
  colliders: AABB[];
  fixtures: FixtureInfo[];
  shelters: ShelterInfo[];
  spawn: { x: number; z: number };
  exit: { x: number; z: number } | null;
  materials: THREE.Material[];
  dispose(): void;
}

interface Buckets {
  walls: THREE.BufferGeometry[];
  floors: THREE.BufferGeometry[];
  ceils: THREE.BufferGeometry[];
  emissive: THREE.BufferGeometry[];
  wood: THREE.BufferGeometry[];
  metal: THREE.BufferGeometry[];
  paper: THREE.BufferGeometry[];
  frame: THREE.BufferGeometry[];
}

const newBuckets = (): Buckets => ({
  walls: [],
  floors: [],
  ceils: [],
  emissive: [],
  wood: [],
  metal: [],
  paper: [],
  frame: [],
});

const cellCX = (g: Grid, x: number): number => (x - g.w / 2 + 0.5) * CELL;
const cellCZ = (g: Grid, y: number): number => (y - g.h / 2 + 0.5) * CELL;
const lineX = (g: Grid, x: number): number => (x - g.w / 2) * CELL;
const lineZ = (g: Grid, y: number): number => (y - g.h / 2) * CELL;

function planeGeo(
  w: number,
  d: number,
  x: number,
  y: number,
  z: number,
  tile: number,
  faceDown = false,
): THREE.BufferGeometry {
  const g = new THREE.PlaneGeometry(w, d);
  g.rotateX(faceDown ? Math.PI / 2 : -Math.PI / 2);
  g.translate(x, y, z);
  const uv = g.getAttribute('uv');
  const pos = g.getAttribute('position');
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, pos.getX(i) / tile, pos.getZ(i) / tile);
  }
  uv.needsUpdate = true;
  return g;
}

export function buildLevel(layout: Layout): LevelData {
  const { grid, zones } = layout;
  const scene = new THREE.Group();
  const colliders: AABB[] = [];
  const fixtures: FixtureInfo[] = [];
  const materials: THREE.Material[] = [];

  // shared textures (seeded once per level)
  const wallTex = {
    wallpaper: makeWallpaper(101),
    concrete: makeConcrete(102),
  };
  const carpet = makeCarpet(202);
  const ceilingTex = makeCeiling(303);
  const woodTex = makeWood(404);

  const woodMat = new THREE.MeshStandardMaterial({
    map: woodTex.map,
    normalMap: woodTex.normalMap,
    roughnessMap: woodTex.roughnessMap,
    roughness: 1,
  });
  const metalMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a6, roughness: 0.5, metalness: 0.7 });
  const paperMat = new THREE.MeshStandardMaterial({ color: 0xe9e3d2, roughness: 0.95 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x26231e, roughness: 0.7 });
  materials.push(woodMat, metalMat, paperMat, frameMat);

  const zoneMats = zones.map((zone) => {
    const t = THEMES[zone.theme];
    const wt = t.wallTexture === 'wallpaper' ? wallTex.wallpaper : wallTex.concrete;
    const ft = t.floorTexture === 'carpet' ? carpet : wallTex.concrete;
    const wallMat = new THREE.MeshStandardMaterial({
      map: wt.map,
      normalMap: wt.normalMap,
      roughnessMap: wt.roughnessMap,
      normalScale: new THREE.Vector2(0.75, 0.75),
      color: t.wallTint,
      roughness: 1,
    });
    const floorMat = new THREE.MeshStandardMaterial({
      map: ft.map,
      normalMap: ft.normalMap,
      roughnessMap: ft.roughnessMap,
      color: t.floorTint,
      roughness: 1,
    });
    const ceilMat = new THREE.MeshStandardMaterial({
      map: ceilingTex.map,
      normalMap: ceilingTex.normalMap,
      roughnessMap: ceilingTex.roughnessMap,
      color: t.ceilTint,
      roughness: 1,
    });
    const emisMat = new THREE.MeshStandardMaterial({
      color: 0x14120e,
      emissive: t.emissive,
      emissiveIntensity: 1.15, // bloom (postfx) carries the glow — не пересвечиваем
      roughness: 0.4,
    });
    materials.push(wallMat, floorMat, ceilMat, emisMat);
    return { wallMat, floorMat, ceilMat, emisMat };
  });

  const buckets: Buckets[] = zones.map(newBuckets);
  const globalB = newBuckets();

  // ── walls from shared edges (watertight: boxes overlap at corners) ──
  const wallBox = (cx: number, cz: number, w: number, d: number, zone: number): void => {
    const geo = new THREE.BoxGeometry(w, WALL_H, d);
    applyBoxUV(geo, w, WALL_H, d, TILE_WALL);
    geo.translate(cx, WALL_H / 2, cz);
    buckets[zone].walls.push(geo);
    colliders.push(makeAABB(cx, cz, w, d));
  };

  for (let y = 0; y <= grid.h; y++) {
    for (let x = 0; x < grid.w; x++) {
      if (!isWallH(grid, x, y)) continue;
      const below = y < grid.h && isFloor(grid, x, y);
      const above = y > 0 && isFloor(grid, x, y - 1);
      if (!below && !above) continue;
      const zone = below ? zoneAt(grid, x, y) : zoneAt(grid, x, y - 1);
      if (zone < 0) continue;
      wallBox(cellCX(grid, x), lineZ(grid, y), CELL + WALL_T, WALL_T, zone);
    }
  }
  for (let y = 0; y < grid.h; y++) {
    for (let x = 0; x <= grid.w; x++) {
      if (!isWallV(grid, x, y)) continue;
      const right = x < grid.w && isFloor(grid, x, y);
      const left = x > 0 && isFloor(grid, x - 1, y);
      if (!right && !left) continue;
      const zone = right ? zoneAt(grid, x, y) : zoneAt(grid, x - 1, y);
      if (zone < 0) continue;
      wallBox(lineX(grid, x), cellCZ(grid, y), WALL_T, CELL + WALL_T, zone);
    }
  }

  // ── floor / ceiling / fixtures per zone ──────────────────────────────
  for (let y = 0; y < grid.h; y++) {
    for (let x = 0; x < grid.w; x++) {
      const zone = zoneAt(grid, x, y);
      if (zone < 0 || !isFloor(grid, x, y)) continue;
      const cx = cellCX(grid, x);
      const cz = cellCZ(grid, y);
      buckets[zone].floors.push(planeGeo(CELL, CELL, cx, 0, cz, TILE_FLOOR));
      buckets[zone].ceils.push(planeGeo(CELL, CELL, cx, WALL_H, cz, TILE_CEIL, true));

      // light fixture every 4 cells from zone origin+2 (not inside shelters)
      const zdef = zones[zone];
      const inShelter =
        !!zdef.shelter &&
        x >= zdef.shelter.rect.x0 - 1 &&
        x <= zdef.shelter.rect.x1 + 1 &&
        y >= zdef.shelter.rect.y0 - 1 &&
        y <= zdef.shelter.rect.y1 + 1;
      if (
        !inShelter &&
        (x - (zdef.rect.x0 + 2)) % 4 === 0 &&
        (y - (zdef.rect.y0 + 2)) % 4 === 0
      ) {
        const panel = new THREE.PlaneGeometry(1.2, 0.6);
        panel.rotateX(Math.PI / 2);
        panel.translate(cx, WALL_H - 0.08, cz);
        buckets[zone].emissive.push(panel);
        const housing = new THREE.BoxGeometry(1.3, 0.07, 0.72);
        housing.translate(cx, WALL_H - 0.04, cz);
        globalB.frame.push(housing);
        fixtures.push({ x: cx, z: cz, zone, theme: zdef.theme });
      }
    }
  }

  // ── props (details — Block 1 feedback) ───────────────────────────────
  for (const zone of zones) {
    const t = THEMES[zone.theme];
    const rng = new Rng(hashString(`props:${layout.seed}:${zone.index}`));
    const occupied = new Set<number>();
    for (let y = zone.rect.y0; y <= zone.rect.y1; y++) {
      for (let x = zone.rect.x0; x <= zone.rect.x1; x++) {
        if (!isFloor(grid, x, y)) continue;
        if (y === layout.neckRow) continue; // spine stays clear
        if (Math.abs(x - zone.entry.x) <= 1 && Math.abs(y - zone.entry.y) <= 1) continue;
        if (Math.abs(x - zone.exit.x) <= 1 && Math.abs(y - zone.exit.y) <= 1) continue;
        if (zone.shelter) {
          const s = zone.shelter;
          if (x >= s.rect.x0 - 1 && x <= s.rect.x1 + 1 && y >= s.rect.y0 - 1 && y <= s.rect.y1 + 1) continue;
        }
        if (occupied.has(y * grid.w + x)) continue;
        if (!rng.chance(t.density)) continue;
        const kind = rng.pick(t.props);
        const prop = buildProp(kind);
        if (!prop) continue;
        occupied.add(y * grid.w + x);
        const cx = cellCX(grid, x);
        const cz = cellCZ(grid, y);
        const rotSteps = kind === 'paper' ? rng.int(0, 3) : rng.int(0, 3);
        const rot = rotSteps * (Math.PI / 2) + (kind === 'paper' ? rng.range(-0.4, 0.4) : 0);
        for (const { geo, mat } of prop.geos) {
          geo.rotateY(rot);
          geo.translate(cx, 0, cz);
          globalB[mat].push(geo);
        }
        if (prop.colliderW > 0) {
          const swap = rotSteps % 2 === 1;
          const w = swap ? prop.colliderD : prop.colliderW;
          const d = swap ? prop.colliderW : prop.colliderD;
          colliders.push(makeAABB(cx, cz, w, d));
        }
      }
    }

    // clocks: every zone shows a different time (п.6)
    const clockX = cellCX(grid, Math.floor((zone.rect.x0 + zone.rect.x1) / 2));
    const clockZ = lineZ(grid, zone.rect.y0) + WALL_T / 2 + 0.03;
    const clock = buildClock(zone.clockTime);
    clock.position.set(clockX, 2.2, clockZ);
    scene.add(clock);

    // a couple of numbered decorative doors on the zone's north wall (п.4)
    const doorCount = zone.kind === 'hub' ? 2 : 3;
    for (let i = 0; i < doorCount; i++) {
      const dx = rng.int(zone.rect.x0 + 1, zone.rect.x1 - 1);
      if (dx === zone.entry.x || dx === zone.exit.x) continue;
      const wx = cellCX(grid, dx);
      const wz = lineZ(grid, zone.rect.y0) + WALL_T / 2 + 0.04;
      addClosedDoor(scene, materials, globalB, wx, wz, 0, numberLabel(rng, zone));
    }

    // shelter entrance (п.37): header + ajar door + plate
    if (zone.shelter) {
      const s = zone.shelter;
      const edgeX = lineX(grid, s.door.x + 1);
      const cz = cellCZ(grid, s.door.y);

      // lintel over the opening
      const headerGeo = new THREE.BoxGeometry(WALL_T, WALL_H - 2.1, CELL);
      applyBoxUV(headerGeo, WALL_T, WALL_H - 2.1, CELL, TILE_WALL);
      headerGeo.translate(edgeX, 2.1 + (WALL_H - 2.1) / 2, cz);
      buckets[zone.index].walls.push(headerGeo);

      // plate on the hall side of the opening
      const plate = new THREE.Mesh(
        new THREE.PlaneGeometry(0.36, 0.135),
        new THREE.MeshStandardMaterial({ map: makePlateTexture(`УБ-${zone.index}`), roughness: 0.5 }),
      );
      plate.position.set(edgeX + WALL_T / 2 + 0.02, 2.35, cz);
      plate.rotation.y = Math.PI / 2;
      materials.push(plate.material as THREE.Material);
      scene.add(plate);

      // ajar panel hinged at the east jamb, swung into the passage
      const group = new THREE.Group();
      group.position.set(edgeX - WALL_T / 2, 0, cz + CELL / 2 - 0.05);
      group.rotation.y = (70 * Math.PI) / 180;
      const panelGeo = new THREE.BoxGeometry(1.05, 2.1, 0.06);
      applyBoxUV(panelGeo, 1.05, 2.1, 0.06, 1.4);
      panelGeo.translate(-0.525, 1.05, 0);
      group.add(new THREE.Mesh(panelGeo, woodMat));
      scene.add(group);
    }
  }

  // ── shelter interiors ────────────────────────────────────────────────
  const shelters: ShelterInfo[] = [];
  for (const zone of zones) {
    if (!zone.shelter) continue;
    const s = zone.shelter;
    const centerX = cellCX(grid, s.center.x);
    const centerZ = cellCZ(grid, s.center.y);
    for (const { geo, mat } of buildShelterKit()) {
      geo.translate(centerX, 0, centerZ);
      globalB[mat].push(geo);
    }
    for (const c of [
      { w: 1.9, d: 0.95, x: -0.6, z: -0.6 },
      { w: 0.7, d: 0.4, x: 0.9, z: -1.1 },
    ]) {
      colliders.push(makeAABB(centerX + c.x, centerZ + c.z, c.w, c.d));
    }
    // warm shelter lamp
    const lamp = new THREE.PointLight(0xffd9a0, 4.5, 8, 2);
    lamp.position.set(centerX, WALL_H - 0.4, centerZ);
    scene.add(lamp);
    const panel = new THREE.PlaneGeometry(0.9, 0.5);
    panel.rotateX(Math.PI / 2);
    panel.translate(centerX, WALL_H - 0.08, centerZ);
    const lampMat = new THREE.MeshStandardMaterial({ color: 0x14120e, emissive: 0xffd9a0, emissiveIntensity: 1.35 });
    materials.push(lampMat);
    const lampMesh = new THREE.Mesh(panel, lampMat);
    scene.add(lampMesh);
    shelters.push({
      zone: zone.index,
      x0: s.rect.x0,
      y0: s.rect.y0,
      x1: s.rect.x1,
      y1: s.rect.y1,
      centerX,
      centerZ,
    });
  }

  // ── demo exit door (резкий переход, п.3: редко) ──────────────────────
  const last = zones[zones.length - 1];
  const exitCell = { x: last.exit.x, y: last.exit.y };
  const exitX = lineX(grid, exitCell.x + 1) - WALL_T / 2 - 0.04;
  const exitZ = cellCZ(grid, exitCell.y);
  addClosedDoor(scene, materials, globalB, exitX, exitZ, -Math.PI / 2, 'ВЫХОД');

  // ── merge buckets into few draw calls ────────────────────────────────
  const addMesh = (
    geos: THREE.BufferGeometry[],
    mat: THREE.Material,
    cast: boolean,
    receive: boolean,
  ): void => {
    if (geos.length === 0) return;
    const merged = mergeGeometries(geos, false);
    geos.forEach((g) => g.dispose());
    if (!merged) throw new Error('mergeGeometries failed');
    const mesh = new THREE.Mesh(merged, mat);
    mesh.castShadow = cast;
    mesh.receiveShadow = receive;
    scene.add(mesh);
  };

  zones.forEach((_zone, i) => {
    const m = zoneMats[i];
    addMesh(buckets[i].walls, m.wallMat, true, true);
    addMesh(buckets[i].floors, m.floorMat, false, true);
    addMesh(buckets[i].ceils, m.ceilMat, false, true);
    addMesh(buckets[i].emissive, m.emisMat, false, false);
  });
  addMesh(globalB.wood, woodMat, true, true);
  addMesh(globalB.metal, metalMat, true, true);
  addMesh(globalB.paper, paperMat, false, true);
  addMesh(globalB.frame, frameMat, false, true);

  const spawnW = cellCX(grid, layout.spawn.x);
  const spawnZ = cellCZ(grid, layout.spawn.y);

  return {
    group: scene,
    colliders,
    fixtures,
    shelters,
    spawn: { x: spawnW, z: spawnZ },
    exit: { x: exitX, z: exitZ },
    materials,
    dispose(): void {
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh;
        if (mesh.isMesh) mesh.geometry?.dispose();
      });
      materials.forEach((m) => m.dispose());
      Object.values(wallTex).forEach((t) => {
        t.map.dispose();
        t.normalMap.dispose();
      });
      carpet.map.dispose();
      carpet.normalMap.dispose();
      ceilingTex.map.dispose();
      ceilingTex.normalMap.dispose();
      woodTex.map.dispose();
      woodTex.normalMap.dispose();
    },
  };
}

function numberLabel(rng: Rng, zone: ZoneDef): string {
  // повторяющиеся символы между ветками (п.4)
  const suffix = rng.pick(['0', '1', '7', '14', 'B', '∅', '0']);
  return `${zone.index % 3}-${suffix}`;
}

/** box in door-local coords (x across, y up, z out of the wall) */
function boxLocal(w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry {
  const g = new THREE.BoxGeometry(w, h, d);
  g.translate(x, y, z);
  return g;
}

function addClosedDoor(
  scene: THREE.Group,
  materials: THREE.Material[],
  buckets: Buckets,
  x: number,
  z: number,
  rotY: number,
  label: string,
): void {
  const panelGeo = new THREE.BoxGeometry(1.05, 2.1, 0.06);
  applyBoxUV(panelGeo, 1.05, 2.1, 0.06, 1.4);
  panelGeo.rotateY(rotY);
  panelGeo.translate(x, 1.05, z);
  buckets.wood.push(panelGeo);

  // raised panels (2) + architrave — дверь читается как настоящая (фидбек)
  const localParts: THREE.BufferGeometry[] = [
    boxLocal(0.78, 0.72, 0.02, 0, 1.62, 0.036),
    boxLocal(0.78, 0.72, 0.02, 0, 0.62, 0.036),
    boxLocal(0.09, 2.28, 0.05, -0.57, 1.14, 0.03),
    boxLocal(0.09, 2.28, 0.05, 0.57, 1.14, 0.03),
    boxLocal(1.23, 0.1, 0.05, 0, 2.19, 0.03),
  ];
  for (const g of localParts) {
    applyBoxUV(g, 1.2, 2.3, 0.06, 1.4);
    g.rotateY(rotY);
    g.translate(x, 0, z);
    buckets.wood.push(g);
  }

  const knobGeo = new THREE.SphereGeometry(0.045, 10, 8);
  for (const side of [0.05, -0.05]) {
    const g = knobGeo.clone();
    g.translate(0.4, 1.02, side); // local: knob at width 0.4, ±thickness
    g.rotateY(rotY);
    g.translate(x, 0, z);
    buckets.metal.push(g);
  }
  knobGeo.dispose();

  const plate = new THREE.Mesh(
    new THREE.PlaneGeometry(0.36, 0.135),
    new THREE.MeshStandardMaterial({ map: makePlateTexture(label), roughness: 0.5, metalness: 0.3 }),
  );
  plate.position.set(x + Math.sin(rotY) * 0.05, 2.35, z + Math.cos(rotY) * 0.05);
  plate.rotation.y = rotY;
  materials.push(plate.material as THREE.Material);
  scene.add(plate);
}
