// Pooled dynamic lights: only the fixtures nearest to the player get real
// PointLights; the rest stay emissive-only (RESEARCH §2.9 — hundreds of
// fixtures lit cheaply). Slot 0 casts shadows.

import * as THREE from 'three';
import type { FixtureInfo } from '../gen/level';
import { THEMES } from '../gen/themes';

const POOL_SIZE = 8;
const ACTIVATION_RADIUS = 42;

export class LightPool {
  private readonly lights: THREE.PointLight[] = [];
  private scaleAll = 1;
  private flickerFixture = -1;
  private flickerMul = 1;

  constructor(parent: THREE.Object3D) {
    for (let i = 0; i < POOL_SIZE; i++) {
      const light = new THREE.PointLight(0xffffff, 0, 16, 2);
      if (i === 0) {
        light.castShadow = true;
        light.shadow.mapSize.set(1024, 1024);
        light.shadow.bias = -0.004;
        light.shadow.normalBias = 0.03;
        light.shadow.camera.near = 0.2;
        light.shadow.camera.far = 18;
      }
      light.position.y = -100; // parked
      parent.add(light);
      this.lights.push(light);
    }
  }

  setScale(s: number): void {
    this.scaleAll = s;
  }

  /** while active, the light bound to this fixture stutters */
  setFlicker(fixtureIndex: number, mul: number): void {
    this.flickerFixture = fixtureIndex;
    this.flickerMul = mul;
  }

  update(px: number, pz: number, fixtures: FixtureInfo[]): void {
    const r2 = ACTIVATION_RADIUS * ACTIVATION_RADIUS;
    const near: Array<{ i: number; d2: number }> = [];
    for (let i = 0; i < fixtures.length; i++) {
      const dx = fixtures[i].x - px;
      const dz = fixtures[i].z - pz;
      const d2 = dx * dx + dz * dz;
      if (d2 < r2) near.push({ i, d2 });
    }
    near.sort((a, b) => a.d2 - b.d2);

    for (let slot = 0; slot < POOL_SIZE; slot++) {
      const light = this.lights[slot];
      const entry = near[slot];
      if (!entry) {
        light.intensity = 0;
        light.position.y = -100;
        continue;
      }
      const f = fixtures[entry.i];
      const theme = THEMES[f.theme];
      light.position.set(f.x, 2.7 - 0.32, f.z);
      light.color.setHex(theme.lightColor);
      let intensity = theme.lightIntensity * this.scaleAll;
      if (entry.i === this.flickerFixture) intensity *= this.flickerMul;
      light.intensity = intensity;
      light.distance = 16;
    }
  }
}
