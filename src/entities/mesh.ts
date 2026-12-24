// Entity rigs — procedural articulated humanoids (quality pillar: real limb
// hierarchy, walk/idle/chase/lunge animation, per-kind proportions & poses).
// Stalker: tall pale figure. Lurker: crouched, arms to the floor. Companion:
// slimmer, warmer. All meshes cast shadows; materials are module-cached.

import * as THREE from 'three';
import type { EntityKind } from './defs';
import type { EntState } from './fsm';

export interface EntityRig {
  group: THREE.Group;
  body: THREE.Group;
  hip: THREE.Group;
  torso: THREE.Mesh;
  head: THREE.Group;
  lThigh: THREE.Group;
  rThigh: THREE.Group;
  lShin: THREE.Group;
  rShin: THREE.Group;
  lArm: THREE.Group;
  rArm: THREE.Group;
  lFore: THREE.Group;
  rFore: THREE.Group;
  baseHipY: number;
}

interface SkinSet {
  skin: THREE.MeshStandardMaterial;
  dark: THREE.MeshStandardMaterial;
  cloth: THREE.MeshStandardMaterial;
}

const skinCache = new Map<EntityKind, SkinSet>();

function skinsFor(kind: EntityKind): SkinSet {
  let s = skinCache.get(kind);
  if (!s) {
    if (kind === 'companion') {
      s = {
        skin: new THREE.MeshStandardMaterial({ color: 0xcfc0a8, roughness: 0.9 }),
        dark: new THREE.MeshStandardMaterial({ color: 0x1d1a17, roughness: 0.97 }),
        cloth: new THREE.MeshStandardMaterial({ color: 0x56503f, roughness: 0.96 }),
      };
    } else if (kind === 'lurker') {
      s = {
        skin: new THREE.MeshStandardMaterial({ color: 0xa9a294, roughness: 0.94 }),
        dark: new THREE.MeshStandardMaterial({ color: 0x0a0a09, roughness: 1 }),
        cloth: new THREE.MeshStandardMaterial({ color: 0x33342f, roughness: 0.98 }),
      };
    } else {
      // бледная потрёпанная кожа + грязная тёмная одежда — читается как фигура,
      // а не как снеговик (фидбек: «посмотри, как сущность выглядит»)
      s = {
        skin: new THREE.MeshStandardMaterial({ color: 0xb5ad9d, roughness: 0.93 }),
        dark: new THREE.MeshStandardMaterial({ color: 0x0b0a09, roughness: 1 }),
        cloth: new THREE.MeshStandardMaterial({ color: 0x413c34, roughness: 0.97 }),
      };
    }
    skinCache.set(kind, s);
  }
  return s;
}

/** limb segment: capsule hanging DOWN from the joint origin */
function limb(len: number, r: number, mat: THREE.Material): THREE.Mesh {
  const g = new THREE.CapsuleGeometry(r, Math.max(0.02, len - r * 2), 4, 10);
  g.translate(0, -len / 2, 0);
  const m = new THREE.Mesh(g, mat);
  m.castShadow = true;
  return m;
}

export function buildEntityRig(kind: EntityKind): EntityRig {
  const { skin, dark, cloth } = skinsFor(kind);
  const group = new THREE.Group();
  const body = new THREE.Group(); // yaw
  group.add(body);
  const hip = new THREE.Group(); // bob / lean pivot
  body.add(hip);

  // ── proportions per kind ──
  const tall = kind === 'stalker';
  const crouch = kind === 'lurker';
  const hipY = crouch ? 0.78 : tall ? 1.12 : 1.02;
  const thighLen = crouch ? 0.36 : tall ? 0.53 : 0.48;
  const shinLen = thighLen;
  // длинные тонкие руки — кисти ниже колен (жутко, а не «ручки-колбаски»)
  const upperArm = crouch ? 0.46 : tall ? 0.45 : 0.4;
  const foreArm = crouch ? 0.46 : tall ? 0.45 : 0.4;
  const torsoLen = crouch ? 0.5 : tall ? 0.62 : 0.56;
  const torsoR = kind === 'companion' ? 0.135 : 0.148;

  // ── torso ──
  const torsoGeo = new THREE.CapsuleGeometry(torsoR, torsoLen - torsoR * 2, 4, 12);
  torsoGeo.translate(0, torsoLen / 2, 0);
  const torso = new THREE.Mesh(torsoGeo, cloth);
  torso.castShadow = true;
  hip.add(torso);

  // ── head ──
  const head = new THREE.Group();
  head.position.y = torsoLen + 0.09;
  hip.add(head);
  const skull = new THREE.Mesh(new THREE.SphereGeometry(0.132, 18, 16), skin);
  skull.scale.set(0.88, 1.24, 0.96); // вытянутый яйцевидный череп
  skull.castShadow = true;
  head.add(skull);
  // проваленные глазницы — только тёмные пустоты, без «пуговичных» глаз и рта
  for (const sx of [-0.048, 0.048]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), dark);
    eye.position.set(sx, 0.04, 0.104);
    eye.scale.set(1, 1.3, 0.5);
    head.add(eye);
  }

  // ── legs (hip pivot → knee pivot) ──
  const mkLeg = (side: number): { thigh: THREE.Group; shin: THREE.Group } => {
    const thigh = new THREE.Group();
    thigh.position.set(side * 0.105, 0, 0);
    hip.add(thigh);
    thigh.add(limb(thighLen, 0.068, cloth));
    const shin = new THREE.Group();
    shin.position.y = -thighLen;
    thigh.add(shin);
    shin.add(limb(shinLen, 0.05, cloth)); // брюки до щиколоток — не «белые носки»
    const foot = new THREE.Mesh(new THREE.BoxGeometry(0.085, 0.04, 0.17), dark);
    foot.position.set(0, -shinLen, 0.04);
    foot.castShadow = true;
    shin.add(foot);
    return { thigh, shin };
  };
  const L = mkLeg(-1);
  const R = mkLeg(1);

  // ── arms (shoulder pivot → elbow) ──
  const mkArm = (side: number): { arm: THREE.Group; fore: THREE.Group } => {
    const arm = new THREE.Group();
    arm.position.set(side * (torsoR + 0.04), torsoLen - 0.05, 0);
    hip.add(arm);
    arm.add(limb(upperArm, 0.044, skin));
    const fore = new THREE.Group();
    fore.position.y = -upperArm;
    arm.add(fore);
    fore.add(limb(foreArm, 0.037, skin));
    const hand = new THREE.Mesh(new THREE.SphereGeometry(0.046, 8, 7), skin);
    hand.position.y = -foreArm;
    hand.scale.set(0.75, 1.25, 0.55);
    hand.castShadow = true;
    fore.add(hand);
    return { arm, fore };
  };
  const LA = mkArm(-1);
  const RA = mkArm(1);

  // base pose: lurker crouches with torso near-horizontal, arms reaching down
  if (crouch) {
    hip.position.y = hipY;
    hip.rotation.x = 1.05;
    L.thigh.rotation.x = 1.25;
    R.thigh.rotation.x = 1.25;
    L.shin.rotation.x = -1.7;
    R.shin.rotation.x = -1.7;
    LA.arm.rotation.x = 1.35;
    RA.arm.rotation.x = 1.35;
  } else {
    hip.position.y = hipY;
  }

  return {
    group,
    body,
    hip,
    torso,
    head,
    lThigh: L.thigh,
    rThigh: R.thigh,
    lShin: L.shin,
    rShin: R.shin,
    lArm: LA.arm,
    rArm: RA.arm,
    lFore: LA.fore,
    rFore: RA.fore,
    baseHipY: hipY,
  };
}

export interface AnimateOpts {
  state: EntState;
  /** 0..1 how fast the entity moves relative to its chase speed */
  speed01: number;
  /** walk-cycle phase (advanced by the entity) */
  phase: number;
  /** absolute time for idle breathing */
  t: number;
  /** head yaw relative to body (radians) — look at the player */
  lookYaw: number;
  lookPitch: number;
  /** death-lunge pose (0..1) */
  lunge: number;
}

export function animateEntity(rig: EntityRig, kind: EntityKind, o: AnimateOpts): void {
  const crouch = kind === 'lurker';
  const amp = 0.35 + o.speed01 * 0.55;
  const bend = 0.25 + o.speed01 * 0.75;
  const pL = o.phase;
  const pR = o.phase + Math.PI;

  // legs
  rig.lThigh.rotation.x = Math.sin(pL) * amp + (crouch ? 1.25 : 0);
  rig.rThigh.rotation.x = Math.sin(pR) * amp + (crouch ? 1.25 : 0);
  rig.lShin.rotation.x = Math.max(0, -Math.sin(pL + 0.9)) * bend + (crouch ? -1.7 : 0);
  rig.rShin.rotation.x = Math.max(0, -Math.sin(pR + 0.9)) * bend + (crouch ? -1.7 : 0);

  // arms: counter-swing, hang when idle; lunge raises both
  const armAmp = 0.25 + o.speed01 * 0.55;
  const idleSway = Math.sin(o.t * 0.9) * 0.035;
  rig.lArm.rotation.x = -Math.sin(pL) * armAmp + (crouch ? 1.35 : -0.08) + idleSway - o.lunge * 2.4;
  rig.rArm.rotation.x = -Math.sin(pR) * armAmp + (crouch ? 1.35 : -0.08) - idleSway - o.lunge * 2.4;
  rig.lArm.rotation.z = 0.06 + o.lunge * 0.35;
  rig.rArm.rotation.z = -0.06 - o.lunge * 0.35;
  const foreBend = 0.25 + o.speed01 * 0.45 + o.lunge * 0.5;
  rig.lFore.rotation.x = -foreBend;
  rig.rFore.rotation.x = -foreBend;

  // bob + lean (chase leans in)
  const bob = Math.abs(Math.sin(o.phase)) * 0.04 * o.speed01;
  rig.hip.position.y = rig.baseHipY + bob - (crouch ? 0 : 0);
  const lean = (o.state === 'chase' ? 0.3 : 0.1) * o.speed01 + o.lunge * 0.35;
  rig.hip.rotation.x = (crouch ? 1.05 : 0.05) + lean; // сутулость в покое

  // breathing when idle
  if (o.state === 'idle' && o.speed01 < 0.05) {
    const b = 1 + Math.sin(o.t * 1.4) * 0.02;
    rig.torso.scale.set(b, 1, b);
    rig.hip.position.y = rig.baseHipY + Math.sin(o.t * 1.4) * 0.012;
  } else {
    rig.torso.scale.set(1, 1, 1);
  }

  // head tracks the player (п.40 — взгляд)
  rig.head.rotation.y = THREE.MathUtils.clamp(o.lookYaw, -1.2, 1.2);
  rig.head.rotation.x = THREE.MathUtils.clamp(o.lookPitch, -0.6, 0.6);
}
