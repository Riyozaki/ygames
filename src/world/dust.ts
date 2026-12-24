// Dust motes: a fixed-size volume that follows the player with wrapped
// coordinates — cheap, always visible, no allocation per frame.

import * as THREE from 'three';

const COUNT = 300;
const BOX = 30; // metres

export class DustField {
  readonly points: THREE.Points;
  private readonly base: Float32Array;
  private readonly phase: Float32Array;
  private readonly pos: Float32Array;
  private time = 0;

  constructor(seedOffsets: Float32Array) {
    this.base = seedOffsets.slice(0, COUNT * 3);
    this.phase = new Float32Array(COUNT);
    for (let i = 0; i < COUNT; i++) this.phase[i] = (i * 2.399963) % (Math.PI * 2);
    this.pos = new Float32Array(COUNT * 3);

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3));
    const mat = new THREE.PointsMaterial({
      color: 0xfff3dc,
      size: 0.02,
      transparent: true,
      opacity: 0.4,
      depthWrite: false,
      sizeAttenuation: true,
    });
    this.points = new THREE.Points(geo, mat);
    this.points.frustumCulled = false;
  }

  static makeOffsets(rngFloat: (i: number) => number): Float32Array {
    const out = new Float32Array(COUNT * 3);
    for (let i = 0; i < COUNT; i++) {
      out[i * 3] = (rngFloat(i * 3) - 0.5) * BOX;
      out[i * 3 + 1] = rngFloat(i * 3 + 1) * 2.4 + 0.2;
      out[i * 3 + 2] = (rngFloat(i * 3 + 2) - 0.5) * BOX;
    }
    return out;
  }

  update(dt: number, px: number, pz: number): void {
    this.time += dt;
    const half = BOX / 2;
    for (let i = 0; i < COUNT; i++) {
      const p = this.phase[i];
      let x = this.base[i * 3] + Math.sin(this.time * 0.13 + p * 1.7) * 0.5 - px;
      let z = this.base[i * 3 + 2] + Math.cos(this.time * 0.11 + p) * 0.5 - pz;
      // wrap into [-half, half) around the player
      x = ((x + half) % BOX + BOX) % BOX - half;
      z = ((z + half) % BOX + BOX) % BOX - half;
      this.pos[i * 3] = px + x;
      this.pos[i * 3 + 1] = this.base[i * 3 + 1] + Math.sin(this.time * 0.25 + p) * 0.3;
      this.pos[i * 3 + 2] = pz + z;
    }
    (this.points.geometry.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
  }

  dispose(): void {
    this.points.geometry.dispose();
    (this.points.material as THREE.Material).dispose();
  }
}
