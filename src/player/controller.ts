// First-person controller: responsive movement, sprint + stamina, head bob and
// a subtle handheld "old camera" sway. Collision resolves against the same
// AABBs the world renders.

import * as THREE from 'three';
import { Input } from './input';
import { Stamina } from './stamina';
import { AABB, resolveCircle } from '../core/collision';
import { Emitter } from '../core/events';

export interface ControllerEvents extends Record<string, unknown> {
  step: { sprint: boolean };
}

const PITCH_LIMIT = 1.45;

export class PlayerController {
  readonly events = new Emitter<ControllerEvents>();
  readonly stamina = new Stamina();
  /** rig carries world position; camera is its child */
  readonly rig = new THREE.Object3D();

  position = { x: 0, z: 0 };
  yaw = 0;
  pitch = 0;
  ghost = false;
  speedScale = 1;
  sensitivity = 0.0022;

  readonly eyeHeight = 1.62;
  private readonly radius = 0.32;
  private readonly velocity = { x: 0, z: 0 };
  private bobPhase = 0;
  private stepDistance = 0;
  private elapsed = 0;

  colliders: AABB[];

  private readonly input: Input;
  private readonly camera: THREE.PerspectiveCamera;

  walkSpeed = 2.3;
  sprintSpeed = 4.4;
  private readonly accel = 11;

  constructor(camera: THREE.PerspectiveCamera, input: Input, colliders: AABB[]) {
    this.camera = camera;
    this.input = input;
    this.colliders = colliders;
    camera.rotation.order = 'YXZ';
    camera.position.set(0, this.eyeHeight, 0);
    this.rig.add(camera);
  }

  setPose(x: number, z: number, yaw = 0, pitch = 0): void {
    this.position.x = x;
    this.position.z = z;
    this.yaw = yaw;
    this.pitch = pitch;
    this.velocity.x = 0;
    this.velocity.z = 0;
    this.bobPhase = 0;
    this.stepDistance = 0;
  }

  update(dt: number): void {
    this.elapsed += dt;
    const locked = this.input.locked;

    // ── look ──────────────────────────────────────────────
    const { dx, dy } = this.input.consumeMouse();
    if (locked) {
      this.yaw -= dx * this.sensitivity;
      this.pitch -= dy * this.sensitivity;
      this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch));
      if (this.yaw > Math.PI) this.yaw -= Math.PI * 2;
      if (this.yaw < -Math.PI) this.yaw += Math.PI * 2;
    }

    // ── wish direction ────────────────────────────────────
    let f = 0;
    let s = 0;
    if (locked) {
      if (this.input.down('KeyW') || this.input.down('ArrowUp')) f += 1;
      if (this.input.down('KeyS') || this.input.down('ArrowDown')) f -= 1;
      if (this.input.down('KeyD') || this.input.down('ArrowRight')) s += 1;
      if (this.input.down('KeyA') || this.input.down('ArrowLeft')) s -= 1;
    }
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // forward on XZ for yaw (three convention: yaw 0 looks down -Z)
    let wx = -sin * f + cos * s;
    let wz = -cos * f - sin * s;
    const wishLen = Math.hypot(wx, wz);
    if (wishLen > 1e-6) {
      wx /= wishLen;
      wz /= wishLen;
    } else {
      wx = 0;
      wz = 0;
    }

    // ── sprint + stamina ───────────────────────────────────
    const wantsSprint = locked && this.input.sprinting && wishLen > 0 && this.stamina.canSprint;
    this.stamina.update(dt, wantsSprint && wishLen > 0);
    const speed =
      (wantsSprint ? this.sprintSpeed : this.walkSpeed) *
      this.stamina.speedMultiplier() *
      this.speedScale;

    // ── integrate (exponential smoothing for snappy yet smooth feel) ──
    const k = 1 - Math.exp(-this.accel * dt);
    this.velocity.x += (wx * speed - this.velocity.x) * k;
    this.velocity.z += (wz * speed - this.velocity.z) * k;

    const prevX = this.position.x;
    const prevZ = this.position.z;
    this.position.x += this.velocity.x * dt;
    this.position.z += this.velocity.z * dt;
    if (!this.ghost) resolveCircle(this.position, this.radius, this.colliders);

    // ── bob, footsteps, sway ──────────────────────────────
    const movedX = this.position.x - prevX;
    const movedZ = this.position.z - prevZ;
    const moved = Math.hypot(movedX, movedZ);
    const speedNow = dt > 0 ? moved / dt : 0;
    const norm = Math.min(1.5, speedNow / this.walkSpeed);

    const stride = wantsSprint ? 1.55 : 1.2; // metres per footfall
    if (moved > 0) this.bobPhase += (moved / stride) * Math.PI * 2;
    this.stepDistance += moved;
    if (this.stepDistance >= stride) {
      this.stepDistance = 0;
      this.events.emit('step', { sprint: wantsSprint && norm > 0.9 });
    }

    const bobY = Math.sin(this.bobPhase) * 0.026 * norm;
    const bobX = Math.sin(this.bobPhase * 0.5) * 0.013 * norm;
    const bobRoll = Math.sin(this.bobPhase * 0.5) * 0.004 * norm;

    // handheld old-camera sway (always on — film feel)
    const t = this.elapsed;
    const swayYaw = Math.sin(t * 0.61) * 0.0018 + Math.sin(t * 1.73 + 2.1) * 0.0009;
    const breath = this.stamina.exhausted ? Math.sin(t * 3.1) * 0.005 : 0;
    const swayPitch =
      Math.sin(t * 0.47 + 1.2) * 0.0016 + Math.sin(t * 1.31) * 0.0008 + breath;
    const swayRoll = Math.sin(t * 0.39 + 0.6) * 0.0014;

    this.rig.position.set(this.position.x, 0, this.position.z);
    this.camera.position.set(bobX, this.eyeHeight + bobY, 0);
    this.camera.rotation.set(
      this.pitch + swayPitch,
      this.yaw + swayYaw,
      bobRoll + swayRoll,
    );
  }
}
