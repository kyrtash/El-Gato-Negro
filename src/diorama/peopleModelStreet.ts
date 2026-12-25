import * as THREE from 'three';
import {
  ensureUv1,
  finalizeSculptedGeometry,
  lerp,
  makeRibbonLockGeometry,
  roundedBoxGeometry,
  smoothstep,
} from './geometry';
import { createEyeIrisTexture } from './proceduralTextures';
import type { Pose, Vec3Tuple } from './poses';

export const RIG = {
  hipY: 0.86,
  hipX: 0.1,
  thigh: 0.42,
  shin: 0.4,
  shoulderY: 0.415,
  shoulderX: 0.184,
  upperArm: 0.3,
  foreArm: 0.27,
  headY: 0.584,
};

function part(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  opts: { rotation?: Vec3Tuple; scale?: Vec3Tuple; castShadow?: boolean; name?: string } = {}
): THREE.Mesh {
  ensureUv1(geo);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (opts.rotation) m.rotation.set(...opts.rotation);
  if (opts.scale) m.scale.set(...opts.scale);
  m.castShadow = opts.castShadow ?? true;
  m.receiveShadow = true;
  if (opts.name) m.name = opts.name;
  parent.add(m);
  return m;
}

function capsule(
  parent: THREE.Object3D,
  r: number,
  len: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  opts: { rotation?: Vec3Tuple; scale?: Vec3Tuple; castShadow?: boolean; name?: string } = {}
) {
  return part(parent, new THREE.CapsuleGeometry(r, Math.max(0.008, len), 6, 14), mat, x, y, z, opts);
}

function sphere(
  parent: THREE.Object3D,
  r: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  scale: Vec3Tuple = [1, 1, 1],
  opts: { rotation?: Vec3Tuple; castShadow?: boolean; name?: string; segW?: number; segH?: number } = {}
) {
  return part(
    parent,
    new THREE.SphereGeometry(r, opts.segW ?? 18, opts.segH ?? 12),
    mat,
    x,
    y,
    z,
    { ...opts, scale }
  );
}

function box(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  r: number,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  opts: { rotation?: Vec3Tuple; scale?: Vec3Tuple; castShadow?: boolean; name?: string } = {}
) {
  const geo = roundedBoxGeometry(w, h, d, Math.min(r, Math.min(w, h, d) * 0.48), 2);
  return part(parent, geo, mat, x, y, z, opts);
}

function lathe(
  parent: THREE.Object3D,
  profile: [number, number][],
  flatten: number,
  mat: THREE.Material,
  y: number,
  x = 0,
  z = 0,
  segments = 24
) {
  const pts = profile.map(([r, h]) => new THREE.Vector2(r, h));
  const geo = new THREE.LatheGeometry(pts, segments);
  geo.scale(1, 1, flatten);
  ensureUv1(geo);
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

function ribbonLock(
  parent: THREE.Object3D,
  points: [number, number, number][],
  mat: THREE.Material,
  opts: {
    width?: number;
    thickness?: number;
    startTaper?: number;
    endTaper?: number;
    segments?: number;
    ridgeDepth?: number;
    castShadow?: boolean;
    name?: string;
  } = {}
) {
  const geo = makeRibbonLockGeometry(points, opts);
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = opts.castShadow ?? true;
  m.receiveShadow = true;
  if (opts.name) m.name = opts.name;
  parent.add(m);
  return m;
}

/**
 * Generates a continuous sculpted anatomical human head mesh (cranium, temples, brow ridge,
 * recessed orbital sockets, cheekbones, sculpted nasal bridge + tip + nostrils, philtrum,
 * upper Cupid's-bow lip, and neck-occipital transition) rather than stacked primitives.
 */
function buildAnatomicalHeadGeometry(): THREE.BufferGeometry {
  const segU = 36;
  const segV = 28;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV; // 0 = crown top, 1 = chin/neck base
    const phi = v * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = (u - 0.5) * Math.PI * 2; // 0 = +Z straight forward face center
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      // Base anatomical cranium ellipsoid centered at (0, 0.114, -0.004)
      let x = sinPhi * sinT * 0.088;
      let y = 0.114 + cosPhi * 0.116;
      let z = -0.004 + sinPhi * cosT * 0.097;

      const frontMask = smoothstep(0.05, 0.9, cosT);
      const sideMask = Math.abs(sinT);

      // Cranial narrowing at temples & subtle broadening at parietal dome
      const templePinch = Math.exp(-Math.pow((phi - 1.28) / 0.34, 2)) * Math.exp(-Math.pow((Math.abs(theta) - 0.78) / 0.32, 2));
      x *= 1 - templePinch * 0.075;

      // Smooth continuous mandibular jawline & chin taper + occipital carve (NO abrupt step!)
      if (phi > 1.76) {
        const lowerU = smoothstep(1.76, Math.PI, phi);
        const jawTaper = 1 - Math.pow(lowerU, 1.18) * (0.28 + 0.16 * (1 - frontMask));
        x *= jawTaper;
        z -= lowerU * (1 - frontMask * 0.78) * 0.018;
      }

      // Soft rounded mental chin contour integrated smoothly on the continuous head mesh
      const chinContour =
        frontMask *
        Math.exp(-Math.pow(theta / 0.36, 2)) *
        Math.exp(-Math.pow((phi - 2.34) / 0.18, 2));
      z += chinContour * 0.011;
      y -= chinContour * 0.004;

      // Supraorbital brow ridge
      const browBand =
        frontMask *
        Math.exp(-Math.pow((phi - 1.33) / 0.14, 2)) *
        Math.exp(-Math.pow(theta / 0.62, 2));
      z += browBand * 0.01;

      // Recessed orbital eye sockets around (±0.032, y≈0.115)
      for (const s of [-1, 1]) {
        const dxOrb = x - s * 0.032;
        const dyOrb = y - 0.115;
        const orbDist = Math.hypot(dxOrb / 0.021, dyOrb / 0.0155);
        if (cosT > 0.25 && orbDist < 1.35) {
          const indent = Math.exp(-orbDist * orbDist * 1.45) * 0.0165;
          z -= indent;
        }
      }

      // Zygomatic cheekbones & gentle submalar cheek plane
      const cheekPeak =
        frontMask *
        Math.exp(-Math.pow((phi - 1.66) / 0.2, 2)) *
        Math.exp(-Math.pow((Math.abs(theta) - 0.54) / 0.24, 2));
      z += cheekPeak * 0.0095;
      x += Math.sign(sinT || 1) * cheekPeak * 0.0045;

      const cheekHollow =
        frontMask *
        Math.exp(-Math.pow((phi - 2.04) / 0.22, 2)) *
        Math.exp(-Math.pow((Math.abs(theta) - 0.5) / 0.22, 2));
      x -= Math.sign(sinT || 1) * cheekHollow * 0.004;
      z -= cheekHollow * 0.004;

      // Crisp sculpted nasal bridge, dorsum, tip, and alae (nostril wings)
      if (cosT > 0.65) {
        const noseBridge =
          Math.exp(-Math.pow(theta / 0.115, 2)) *
          smoothstep(1.24, 1.48, phi) *
          (1 - smoothstep(1.88, 2.02, phi));
        const tipPeak =
          Math.exp(-Math.pow(theta / 0.115, 2)) *
          Math.exp(-Math.pow((phi - 1.82) / 0.11, 2));
        const alae =
          Math.exp(-Math.pow((Math.abs(theta) - 0.15) / 0.075, 2)) *
          Math.exp(-Math.pow((phi - 1.86) / 0.085, 2));
        z += noseBridge * 0.0185 + tipPeak * 0.0185 + alae * 0.009;
        y -= tipPeak * 0.003;
      }

      // Sculpted philtrum, upper Cupid's-bow projection & subtle oral mouth cleft
      if (cosT > 0.7) {
        const philtrumGroove =
          Math.exp(-Math.pow(theta / 0.05, 2)) *
          Math.exp(-Math.pow((phi - 1.98) / 0.065, 2));
        const upperLipRidge =
          Math.exp(-Math.pow(theta / 0.2, 2)) *
          Math.exp(-Math.pow((phi - 2.07) / 0.055, 2));
        const cupidDip = 1 - 0.2 * Math.exp(-Math.pow(theta / 0.048, 2));
        const mouthCleft =
          Math.exp(-Math.pow(theta / 0.22, 2)) *
          Math.exp(-Math.pow((phi - 2.16) / 0.055, 2));
        z += upperLipRidge * 0.007 * cupidDip - philtrumGroove * 0.0035 - mouthCleft * 0.0065;
      }

      positions.push(x, y, z);
      uvs.push(u, 1 - v);
    }
  }

  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * (segU + 1) + iu;
      const b = (iv + 1) * (segU + 1) + iu;
      const c = (iv + 1) * (segU + 1) + (iu + 1);
      const d = iv * (segU + 1) + (iu + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return finalizeSculptedGeometry(geo);
}

/**
 * Generates a compact, feather-edged anterior chin & lower-lip articulatable pad (`J.jaw`)
 * tucked just inside the continuous jawline so closed-mouth rests show ZERO cheek seams
 * while speech jaw motion smoothly moves the lower lip and chin.
 */
function buildAnatomicalJawGeometry(): THREE.BufferGeometry {
  const segU = 18;
  const segV = 12;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const phi = lerp(Math.PI * 0.58, Math.PI * 0.92, v);
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);
    const edgeV = Math.sin(v * Math.PI);

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = (u - 0.5) * Math.PI * 0.56; // compact central chin/lip cradle only
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);
      const edgeU = Math.sin(u * Math.PI);
      const feather = Math.pow(edgeU * edgeV, 0.7);

      const x = sinPhi * sinT * 0.038 * feather;
      let y = -0.011 + cosPhi * 0.033;
      let z = 0.002 + sinPhi * cosT * 0.068 - (1 - feather) * 0.011;

      const chinMask = Math.exp(-Math.pow(theta / 0.24, 2)) * Math.exp(-Math.pow((v - 0.62) / 0.24, 2));
      z += chinMask * 0.004 * feather;
      y -= chinMask * 0.002 * feather;

      positions.push(x, y, z);
      uvs.push(u, 1 - v);
    }
  }

  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * (segU + 1) + iu;
      const b = (iv + 1) * (segU + 1) + iu;
      const c = (iv + 1) * (segU + 1) + (iu + 1);
      const d = iv * (segU + 1) + (iu + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return finalizeSculptedGeometry(geo);
}

/**
 * Generates a tight skull-conforming hair base cap covering crown, temples & occipital nape
 * completely so zero bald holes ever show beneath sculpted hair locks.
 */
function buildHairSkullCapGeometry(hairStyle: 'short' | 'long' | 'bun' | 'parted'): THREE.BufferGeometry {
  const segU = 30;
  const segV = 18;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const phiTop = 0.0;
    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = (u - 0.5) * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      // Hairline stays high over forehead (cosT > 0 -> ~0.92 rad) and sweeps low at nape/back (~2.25 rad)
      const frontWeight = smoothstep(-0.25, 0.85, cosT);
      const sideWeight = Math.exp(-Math.pow((Math.abs(theta) - 1.35) / 0.5, 2));
      const napeAngle = hairStyle === 'long' ? 2.45 : hairStyle === 'bun' ? 2.15 : 2.12;
      const phiLimit = lerp(napeAngle, 0.94, frontWeight) + sideWeight * 0.24;
      const phi = lerp(phiTop, phiLimit, v);

      const sinPhi = Math.sin(phi);
      const cosPhi = Math.cos(phi);

      const shellPad = 0.0085 + 0.005 * (1 - frontWeight * 0.5);
      const x = sinPhi * sinT * (0.091 + shellPad);
      const y = 0.115 + cosPhi * (0.119 + shellPad);
      const z = -0.006 + sinPhi * cosT * (0.1 + shellPad);

      positions.push(x, y, z);
      uvs.push(u * 2.0, v * 1.4);
    }
  }

  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * (segU + 1) + iu;
      const b = (iv + 1) * (segU + 1) + iu;
      const c = (iv + 1) * (segU + 1) + (iu + 1);
      const d = iv * (segU + 1) + (iu + 1);
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return finalizeSculptedGeometry(geo);
}

/**
 * Generates a high-detail Victorian skirt with true 3D sinusoidal cloth pleats sculpted directly
 * into the geometry rather than vertical sausage capsules stuck onto a smooth cone.
 */
function buildPleatedSkirtGeometry(flatten = 0.92): THREE.BufferGeometry {
  const segU = 56;
  const segV = 16;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];
  const profile: [number, number][] = [
    [0.158, 0.12],
    [0.174, 0.05],
    [0.215, -0.14],
    [0.285, -0.36],
    [0.342, -0.58],
    [0.376, -0.78],
  ];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    // Interpolate profile
    const pf = v * (profile.length - 1);
    const i0 = Math.min(profile.length - 2, Math.floor(pf));
    const ft = pf - i0;
    const baseR = lerp(profile[i0][0], profile[i0 + 1][0], ft);
    const py = lerp(profile[i0][1], profile[i0 + 1][1], ft);
    const foldAmp = 0.006 + smoothstep(0.08, 0.92, v) * 0.022;

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const ang = u * Math.PI * 2;
      const pleat = Math.sin(ang * 14) * foldAmp + Math.cos(ang * 7 + v * 0.8) * (foldAmp * 0.35);
      const r = baseR + pleat;
      positions.push(Math.sin(ang) * r, py, Math.cos(ang) * r * flatten);
      uvs.push(u * 2.5, v * 1.6);
    }
  }

  for (let iv = 0; iv < segV; iv++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iv * (segU + 1) + iu;
      const b = (iv + 1) * (segU + 1) + iu;
      const c = (iv + 1) * (segU + 1) + (iu + 1);
      const d = iv * (segU + 1) + (iu + 1);
      indices.push(a, d, b, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return finalizeSculptedGeometry(geo);
}

const TORSO: [number, number][] = [
  [0.132, -0.02],
  [0.156, 0.08],
  [0.184, 0.2],
  [0.2, 0.31],
  [0.2, 0.39],
  [0.174, 0.465],
  [0.095, 0.53],
  [0.062, 0.56],
];

const PELVIS: [number, number][] = [
  [0.108, -0.24],
  [0.152, -0.17],
  [0.178, -0.07],
  [0.182, 0.04],
  [0.168, 0.12],
];

const SKIRT_OUTER: [number, number][] = [
  [0.365, -0.78],
  [0.335, -0.58],
  [0.275, -0.34],
  [0.205, -0.1],
  [0.174, 0.06],
  [0.158, 0.12],
];

const SKIRT_PETTICOAT: [number, number][] = [
  [0.345, -0.81],
  [0.312, -0.68],
  [0.24, -0.38],
  [0.18, -0.05],
];

const wide = (profile: [number, number][], k: number): [number, number][] =>
  profile.map(([r, h]) => [r * k, h]);

export interface PersonBuildOpts {
  skin: THREE.Material;
  hair: THREE.Material;
  top: THREE.Material;
  bottom: THREE.Material;
  shoe: THREE.Material;
  leather: THREE.Material;
  metal: THREE.Material;
  bone: THREE.Material;
  eye: THREE.Material;
  mouth: THREE.Material;
  shirt?: THREE.Material;
  apron?: THREE.Material;
  sleeve?: 'short' | 'long';
  topStyle?: 'coat' | 'vest' | 'dress' | 'uniform';
  hairStyle?: 'short' | 'long' | 'bun' | 'parted';
  hatType?: 'tophat' | 'kepi' | null;
  hatMat?: THREE.Material;
  skirt?: boolean;
  scale?: Vec3Tuple;
  bloodOverlay?: THREE.Material;
  variant?: 'reconstructed' | 'classic';
}

export interface PersonRig {
  group: THREE.Group;
  joints: Record<string, THREE.Group>;
  handR: THREE.Group;
  handL: THREE.Group;
  shadow: THREE.Mesh;
  bloodPatches: THREE.Mesh[];
  partCount: number;
  setPose: (pose?: Pose) => void;
}

function buildArticulatedHand(
  wrist: THREE.Group,
  s: -1 | 1,
  skin: THREE.Material,
  shade: THREE.Material,
  isClassic: boolean
) {
  if (isClassic) {
    box(wrist, 0.068, 0.075, 0.052, 0.018, skin, 0, -0.04, 0.002);
    box(wrist, 0.06, 0.046, 0.044, 0.015, skin, 0, -0.086, 0.01);
    return;
  }

  // Sculpted metacarpal palm & wrist flexor pad
  box(wrist, 0.062, 0.064, 0.024, 0.01, skin, 0, -0.035, 0.002, { name: 'handPalm' });
  sphere(wrist, 0.017, skin, -s * 0.02, -0.036, 0.01, [0.9, 1.28, 0.85]);
  // Knuckle ridge across distal metacarpals
  box(wrist, 0.058, 0.014, 0.022, 0.006, shade, 0, -0.062, 0.003, { castShadow: false });
  // Opposable thumb (2 phalanges)
  capsule(wrist, 0.009, 0.022, skin, -s * 0.033, -0.046, 0.02, {
    rotation: [0.38, 0, -s * 0.44],
  });
  capsule(wrist, 0.0075, 0.017, skin, -s * 0.039, -0.066, 0.03, {
    rotation: [0.65, 0, -s * 0.14],
  });
  // Four individual curled fingers (index, middle, ring, pinky)
  const fingerOffsets = [-0.022, -0.007, 0.008, 0.022];
  const fingerLens = [0.038, 0.043, 0.039, 0.031];
  for (let i = 0; i < 4; i++) {
    const fx = s * fingerOffsets[i];
    const len = fingerLens[i];
    capsule(wrist, 0.0072, len * 0.56, skin, fx, -0.074, 0.007, {
      rotation: [0.22, 0, 0],
    });
    capsule(wrist, 0.0062, len * 0.45, skin, fx, -0.096, 0.016, {
      rotation: [0.58, 0, 0],
    });
  }
}

function buildSculptedBoot(
  ankle: THREE.Group,
  shoe: THREE.Material,
  soleMat: THREE.Material,
  metal: THREE.Material,
  isClassic: boolean
) {
  if (isClassic) {
    box(ankle, 0.105, 0.07, 0.215, 0.03, shoe, 0, 0.017, 0.045);
    box(ankle, 0.098, 0.04, 0.055, 0.016, shoe, 0, 0.006, 0.158);
    box(ankle, 0.108, 0.018, 0.225, 0.006, soleMat, 0, -0.018, 0.045);
    return;
  }

  // Boot ankle shaft with stitched top cuff collar
  part(ankle, new THREE.CylinderGeometry(0.051, 0.056, 0.092, 16), shoe, 0, 0.048, -0.002);
  // Leather sole welt + stacked heel
  box(ankle, 0.105, 0.016, 0.23, 0.004, soleMat, 0, -0.017, 0.048);
  box(ankle, 0.088, 0.026, 0.074, 0.008, soleMat, 0, -0.006, -0.026);
  // Contoured vamp + instep + rounded toe cap
  box(ankle, 0.096, 0.056, 0.145, 0.024, shoe, 0, 0.017, 0.028);
  sphere(ankle, 0.048, shoe, 0, 0.012, 0.126, [0.96, 0.6, 1.24]);
  // Brass lace eyelets along vamp
  for (let b = 0; b < 3; b++) {
    sphere(ankle, 0.0045, metal, 0.024, 0.044 + b * 0.014, 0.048 - b * 0.01, [0.5, 1, 1], { castShadow: false });
    sphere(ankle, 0.0045, metal, -0.024, 0.044 + b * 0.014, 0.048 - b * 0.01, [0.5, 1, 1], { castShadow: false });
  }
}

function buildSculptedFaceAndHair(
  head: THREE.Group,
  opts: {
    skin: THREE.Material;
    shade: THREE.Material;
    hair: THREE.Material;
    eye: THREE.Material;
    bone: THREE.Material;
    mouth: THREE.Material;
    hairStyle: 'short' | 'long' | 'bun' | 'parted';
    hasHat: boolean;
    isClassic: boolean;
    irisHex?: number;
    metal: THREE.Material;
  }
) {
  const { skin, shade, hair, eye, bone, mouth, hairStyle, hasHat, isClassic, metal } = opts;

  if (isClassic) {
    sphere(head, 0.1, skin, 0, 0.118, -0.004, [0.98, 1.16, 0.98]);
    const jawPivot = new THREE.Group();
    jawPivot.name = 'jaw';
    jawPivot.position.set(0, 0.068, 0.01);
    head.add(jawPivot);
    sphere(jawPivot, 0.079, skin, 0, -0.014, 0.002, [0.78, 0.8, 0.86]);
    sphere(jawPivot, 0.029, skin, 0, -0.039, 0.069, [1.15, 0.62, 0.68]);

    const browLGroup = new THREE.Group();
    browLGroup.name = 'browL';
    browLGroup.position.set(-0.037, 0.131, 0.097);
    head.add(browLGroup);

    const browRGroup = new THREE.Group();
    browRGroup.name = 'browR';
    browRGroup.position.set(0.037, 0.131, 0.097);
    head.add(browRGroup);

    for (const s of [-1, 1]) {
      sphere(head, 0.028, skin, s * 0.098, 0.101, 0.018, [0.36, 1.0, 0.72]);
      box(s < 0 ? browLGroup : browRGroup, 0.034, 0.007, 0.01, 0.003, hair, 0, 0, 0, {
        rotation: [0, 0, s * 0.09],
        castShadow: false,
      });
      sphere(head, 0.0145, eye, s * 0.037, 0.11, 0.101, [1.0, 0.84, 0.42], { castShadow: false });
      sphere(head, 0.0045, bone, s * 0.033, 0.114, 0.105, [1, 1, 0.6], { castShadow: false });
    }
    box(head, 0.022, 0.058, 0.02, 0.007, skin, 0, 0.099, 0.103, { rotation: [-0.04, 0, 0] });
    sphere(head, 0.018, skin, 0, 0.084, 0.113, [1.0, 0.8, 0.9]);
    box(jawPivot, 0.033, 0.008, 0.011, 0.004, mouth, 0, -0.013, 0.091, { castShadow: false });

    const cap = new THREE.Mesh(
      new THREE.SphereGeometry(0.108, 18, 12, 0, Math.PI * 2, 0, hairStyle === 'bun' ? 1.18 : 1.24),
      hair
    );
    cap.position.set(0, hairStyle === 'bun' ? 0.136 : 0.132, -0.006);
    cap.scale.set(1.03, 1.04, 1.02);
    cap.castShadow = true;
    head.add(cap);
    sphere(head, 0.098, hair, 0, 0.098, -0.045, [1.0, 1.05, 0.75]);
    if (hairStyle === 'bun') sphere(head, 0.062, hair, 0, 0.204, -0.072, [1, 0.94, 0.92]);
    else if (hairStyle === 'long') sphere(head, 0.075, hair, 0, 0.07, -0.075, [1.0, 1.25, 0.7]);
    return { browL: browLGroup, browR: browRGroup, jaw: jawPivot };
  }

  // 1. Continuous sculpted parametric cranium & facial features
  part(head, buildAnatomicalHeadGeometry(), skin, 0, 0, 0, { name: 'sculptedCranium' });

  // 2. Articulated feather-edged anterior jaw/chin pad (zero cheek seam at rest)
  const jawPivot = new THREE.Group();
  jawPivot.name = 'jaw';
  jawPivot.position.set(0, 0.066, 0.004);
  head.add(jawPivot);
  part(jawPivot, buildAnatomicalJawGeometry(), skin, 0, 0, 0, { name: 'sculptedJaw', castShadow: false });

  // Aligned sculpted upper & lower lips with natural matte rose-terracotta shade + recessed oral cleft
  const lipMat = new THREE.MeshStandardMaterial({
    color: 0xa26058,
    roughness: 0.52,
    metalness: 0.02,
  });
  const mouthCavityMat = new THREE.MeshStandardMaterial({
    color: 0x331917,
    roughness: 0.8,
  });
  box(head, 0.024, 0.0045, 0.004, 0.001, mouthCavityMat, 0, 0.0575, 0.0845, { castShadow: false });
  ribbonLock(
    head,
    [
      [-0.018, 0.0565, 0.084],
      [-0.0075, 0.06, 0.092],
      [0, 0.0585, 0.0925],
      [0.0075, 0.06, 0.092],
      [0.018, 0.0565, 0.084],
    ],
    lipMat,
    { width: 0.0078, thickness: 0.0048, startTaper: 0.35, endTaper: 0.35, ridgeDepth: 0.04, castShadow: false }
  );
  ribbonLock(
    jawPivot,
    [
      [-0.0155, -0.0078, 0.0815],
      [0, -0.0082, 0.0885],
      [0.0155, -0.0078, 0.0815],
    ],
    lipMat,
    { width: 0.0084, thickness: 0.0052, startTaper: 0.32, endTaper: 0.32, ridgeDepth: 0.04, castShadow: false }
  );

  // 3. Recessed Anatomical Eyes (textured radial iris + glossy cornea lens + sculpted upper/lower eyelids)
  const irisTex = createEyeIrisTexture(opts.irisHex ?? 0x48626e, false, 'anisotropic');
  const eyeballMat = new THREE.MeshPhysicalMaterial({
    map: irisTex,
    roughness: 0.14,
    metalness: 0.02,
    clearcoat: 1.0,
    clearcoatRoughness: 0.04,
    envMapIntensity: 1.35,
  });
  const corneaMat = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    roughness: 0.03,
    metalness: 0.0,
    clearcoat: 1.0,
    clearcoatRoughness: 0.02,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
    envMapIntensity: 1.6,
  });
  const lashMat = new THREE.MeshStandardMaterial({
    color: 0x1c1715,
    roughness: 0.72,
  });

  const browLGroup = new THREE.Group();
  browLGroup.name = 'browL';
  browLGroup.position.set(-0.033, 0.132, 0.086);
  head.add(browLGroup);

  const browRGroup = new THREE.Group();
  browRGroup.name = 'browR';
  browRGroup.position.set(0.033, 0.132, 0.086);
  head.add(browRGroup);

  for (const s of [-1, 1]) {
    const eyeX = s * 0.032;
    const eyeY = 0.114;
    const eyeZ = 0.0745;

    // Textured eyeball seated deeply inside orbital socket
    const eyeballGeo = new THREE.SphereGeometry(0.0134, 22, 16, -Math.PI / 2);
    const eyeball = part(head, eyeballGeo, eyeballMat, eyeX, eyeY, eyeZ, {
      scale: [1.0, 0.96, 0.94],
      castShadow: false,
    });
    eyeball.rotation.y = s * -0.06;

    // Glossy corneal lens catchlight
    part(head, new THREE.SphereGeometry(0.014, 16, 12), corneaMat, eyeX, eyeY, eyeZ + 0.0008, {
      scale: [0.98, 0.95, 0.98],
      castShadow: false,
    });

    // Almond-shaped upper & lower eyelid folds wrapping cleanly in front of sclera curvature
    ribbonLock(
      head,
      [
        [eyeX - 0.0155, eyeY + 0.0, eyeZ + 0.008],
        [eyeX - 0.006, eyeY + 0.0058, eyeZ + 0.014],
        [eyeX + 0.006, eyeY + 0.0058, eyeZ + 0.014],
        [eyeX + 0.0155, eyeY + 0.0, eyeZ + 0.008],
      ],
      skin,
      { width: 0.0095, thickness: 0.0068, startTaper: 0.38, endTaper: 0.38, ridgeDepth: 0, castShadow: false }
    );
    ribbonLock(
      head,
      [
        [eyeX - 0.015, eyeY - 0.0002, eyeZ + 0.008],
        [eyeX, eyeY - 0.005, eyeZ + 0.0135],
        [eyeX + 0.015, eyeY - 0.0002, eyeZ + 0.008],
      ],
      shade,
      { width: 0.0065, thickness: 0.0048, startTaper: 0.34, endTaper: 0.34, ridgeDepth: 0, castShadow: false }
    );
    // Subtle upper lash line sitting right along lid margin
    ribbonLock(
      head,
      [
        [eyeX - 0.014, eyeY + 0.0, eyeZ + 0.0088],
        [eyeX, eyeY + 0.0044, eyeZ + 0.0148],
        [eyeX + 0.014, eyeY + 0.0, eyeZ + 0.0088],
      ],
      lashMat,
      { width: 0.0024, thickness: 0.0018, startTaper: 0.2, endTaper: 0.2, ridgeDepth: 0, castShadow: false }
    );

    // Tapered sculpted eyebrow ribbon hugging the supraorbital ridge
    const browTarget = s < 0 ? browLGroup : browRGroup;
    const browRibbon = ribbonLock(
      browTarget,
      [
        [-s * 0.017, -0.003, 0.003],
        [0, 0.0035, 0.003],
        [s * 0.018, -0.0035, -0.006],
      ],
      hair,
      {
        width: 0.0075,
        thickness: 0.0048,
        startTaper: 0.72,
        endTaper: 0.18,
        ridgeDepth: 0.12,
        castShadow: false,
        name: s < 0 ? 'browLMesh' : 'browRMesh',
      }
    );
    browRibbon.name = s < 0 ? 'browLMesh' : 'browRMesh';

    // Sculpted anatomical ear (outer helix curve + recessed concha + tragus + earlobe)
    const earG = new THREE.Group();
    earG.position.set(s * 0.086, 0.104, 0.0);
    earG.rotation.y = s * 0.28;
    head.add(earG);
    ribbonLock(
      earG,
      [
        [0, 0.014, 0.008],
        [s * 0.006, 0.022, -0.002],
        [s * 0.008, 0.004, -0.014],
        [s * 0.004, -0.018, -0.006],
        [0, -0.022, 0.005],
      ],
      skin,
      { width: 0.01, thickness: 0.008, startTaper: 0.55, endTaper: 0.7, ridgeDepth: 0.1 }
    );
    sphere(earG, 0.012, shade, s * 0.002, 0.002, -0.001, [0.3, 0.9, 0.65], { castShadow: false });
    sphere(earG, 0.008, skin, s * 0.002, -0.022, 0.004, [0.48, 0.78, 0.68]);
  }

  // 4. Seamless Layered Sculpted Hair (skull-conforming cap + tapered ribbon locks, ZERO gaps)
  part(head, buildHairSkullCapGeometry(hairStyle), hair, 0, 0, 0, { name: 'hairSkullCap' });

  if ((hairStyle === 'parted' || hairStyle === 'short') && !hasHat) {
    for (const s of [-1, 1]) {
      // Primary parted forehead-to-temple sweep lock
      ribbonLock(
        head,
        [
          [s * 0.014, 0.222, 0.036],
          [s * 0.056, 0.194, 0.062],
          [s * 0.088, 0.15, 0.044],
          [s * 0.09, 0.102, 0.018],
        ],
        hair,
        { width: 0.04, thickness: 0.015, startTaper: 0.62, endTaper: 0.18, ridgeDepth: 0.24 }
      );
      // Mid-parietal layered wave
      ribbonLock(
        head,
        [
          [s * 0.018, 0.23, 0.0],
          [s * 0.078, 0.194, 0.006],
          [s * 0.095, 0.136, -0.024],
          [s * 0.076, 0.076, -0.052],
        ],
        hair,
        { width: 0.044, thickness: 0.016, startTaper: 0.7, endTaper: 0.16, ridgeDepth: 0.25 }
      );
      // Occipital nape taper lock
      ribbonLock(
        head,
        [
          [s * 0.016, 0.214, -0.048],
          [s * 0.056, 0.156, -0.086],
          [s * 0.042, 0.078, -0.092],
          [s * 0.016, 0.042, -0.072],
        ],
        hair,
        { width: 0.048, thickness: 0.015, startTaper: 0.75, endTaper: 0.22, ridgeDepth: 0.22 }
      );
      // Tapered Victorian sideburn
      ribbonLock(
        head,
        [
          [s * 0.086, 0.128, 0.028],
          [s * 0.085, 0.096, 0.03],
          [s * 0.078, 0.072, 0.026],
        ],
        hair,
        { width: 0.018, thickness: 0.008, startTaper: 0.85, endTaper: 0.1, ridgeDepth: 0.12 }
      );
    }
    if (hairStyle === 'parted') {
      // Soft diagonal front forelock
      ribbonLock(
        head,
        [
          [-0.024, 0.226, 0.032],
          [0.016, 0.204, 0.075],
          [0.058, 0.178, 0.074],
          [0.08, 0.146, 0.052],
        ],
        hair,
        { width: 0.034, thickness: 0.014, startTaper: 0.55, endTaper: 0.08, ridgeDepth: 0.22 }
      );
    }
  } else if (hairStyle === 'bun') {
    // Seamless center-parted Victorian waves sweeping continuously into braided back chignon
    for (const s of [-1, 1]) {
      // Front wave over brow & ear
      ribbonLock(
        head,
        [
          [s * 0.005, 0.228, 0.044],
          [s * 0.056, 0.194, 0.068],
          [s * 0.09, 0.136, 0.032],
          [s * 0.078, 0.118, -0.048],
          [s * 0.022, 0.162, -0.095],
        ],
        hair,
        { width: 0.048, thickness: 0.016, startTaper: 0.6, endTaper: 0.4, ridgeDepth: 0.26 }
      );
      // Upper crown sweep bridging straight back to chignon (closes any top/back seam!)
      ribbonLock(
        head,
        [
          [s * 0.012, 0.236, 0.01],
          [s * 0.055, 0.214, -0.044],
          [s * 0.026, 0.174, -0.096],
        ],
        hair,
        { width: 0.052, thickness: 0.015, startTaper: 0.72, endTaper: 0.45, ridgeDepth: 0.26 }
      );
      // Nape upward sweep into bun
      ribbonLock(
        head,
        [
          [s * 0.044, 0.074, -0.082],
          [s * 0.04, 0.126, -0.098],
          [s * 0.014, 0.168, -0.104],
        ],
        hair,
        { width: 0.044, thickness: 0.014, startTaper: 0.5, endTaper: 0.35, ridgeDepth: 0.2 }
      );
      // Delicate temple curl
      ribbonLock(
        head,
        [
          [s * 0.082, 0.142, 0.04],
          [s * 0.088, 0.102, 0.032],
          [s * 0.078, 0.074, 0.022],
        ],
        hair,
        { width: 0.013, thickness: 0.007, startTaper: 0.75, endTaper: 0.12, ridgeDepth: 0.15 }
      );
    }
    // Sculpted coiled chignon bun + decorative brass/tortoiseshell hairpin
    const coilMesh = part(head, new THREE.TorusGeometry(0.042, 0.017, 12, 24), hair, 0, 0.168, -0.102, {
      rotation: [0.34, 0, 0],
    });
    coilMesh.name = 'chignonCoil';
    sphere(head, 0.034, hair, 0, 0.168, -0.106, [1.02, 0.92, 0.85]);
    part(head, new THREE.CylinderGeometry(0.0022, 0.0014, 0.11, 8), metal, 0, 0.175, -0.112, {
      rotation: [0.15, 0.25, 1.15],
      castShadow: false,
    });
  } else if (!hasHat) {
    for (const s of [-1, 1]) {
      ribbonLock(
        head,
        [
          [0, 0.228, 0.036],
          [s * 0.078, 0.184, 0.032],
          [s * 0.096, 0.096, -0.024],
          [s * 0.082, -0.012, -0.054],
        ],
        hair,
        { width: 0.048, thickness: 0.018, startTaper: 0.65, endTaper: 0.18, ridgeDepth: 0.24 }
      );
    }
  }

  return { browL: browLGroup, browR: browRGroup, jaw: jawPivot };
}

export function buildPerson(opts: PersonBuildOpts): PersonRig {
  const { skin, hair, top, bottom, shoe, leather, metal, bone, eye, mouth } = opts;
  const isClassic = opts.variant === 'classic';
  const shirt = opts.shirt ?? bone;
  const shade = skin.clone() as THREE.MeshStandardMaterial;
  if ('color' in shade && shade.color) shade.color = shade.color.clone().multiplyScalar(0.84);
  const trim = top.clone() as THREE.MeshStandardMaterial;
  if ('color' in trim && trim.color) trim.color = trim.color.clone().multiplyScalar(0.76);

  const root = new THREE.Group();
  const J: Record<string, THREE.Group> = {};
  const bloodPatches: THREE.Mesh[] = [];

  const sleeve = opts.sleeve ?? 'long';
  const isCoat = opts.topStyle === 'coat' || opts.topStyle === 'uniform';
  const topK = isCoat ? 1.06 : 1.0;

  const pelvis = new THREE.Group();
  pelvis.position.y = RIG.hipY;
  root.add(pelvis);
  J.pelvis = pelvis;

  if (opts.skirt) {
    if (isClassic) {
      lathe(pelvis, SKIRT_OUTER, 0.92, bottom, 0, 0, 0, 20);
    } else {
      // Multi-layered pleated Victorian skirt: inner petticoat + continuous sinusoidal pleated overskirt + trim
      lathe(pelvis, SKIRT_PETTICOAT, 0.9, shirt, 0, 0, 0, 28);
      part(pelvis, buildPleatedSkirtGeometry(0.92), bottom, 0, 0, 0, { name: 'pleatedSkirt' });
      const hem = part(pelvis, new THREE.TorusGeometry(0.362, 0.013, 8, 32), trim, 0, -0.775, 0, {
        rotation: [Math.PI / 2, 0, 0],
        scale: [1, 0.92, 1],
      });
      hem.name = 'skirtHem';
    }
  } else {
    lathe(pelvis, PELVIS, 0.86, bottom, 0, 0, 0, isClassic ? 20 : 28);
  }
  part(pelvis, new THREE.CylinderGeometry(0.171, 0.178, 0.048, 22), leather, 0, 0.032, 0, {
    scale: [1, 1, 0.88],
  });
  if (!isClassic) {
    box(pelvis, 0.044, 0.042, 0.016, 0.004, metal, 0, 0.034, 0.156, { castShadow: false });
  }

  const torso = new THREE.Group();
  torso.position.y = 0.02;
  pelvis.add(torso);
  J.torso = torso;
  lathe(torso, wide(TORSO, topK), 0.72, top, 0, 0, 0, isClassic ? 20 : 30);

  // Contoured shirt V-front & folded Victorian collar
  const shirtProfile: [number, number][] = [
    [0.198 * topK * 1.018, 0.37],
    [0.198 * topK * 1.022, 0.39],
    [0.172 * topK * 1.022, 0.465],
    [0.095 * topK * 1.022, 0.53],
    [0.068 * topK * 1.022, 0.555],
  ];
  const shirtGeo = new THREE.LatheGeometry(
    shirtProfile.map(([r, h]) => new THREE.Vector2(r, h)),
    14,
    -0.28,
    0.56
  );
  shirtGeo.scale(1, 1, 0.72);
  part(torso, shirtGeo, shirt, 0, 0, 0, { castShadow: false });
  part(torso, new THREE.CylinderGeometry(0.064, 0.075, 0.036, 18), shirt, 0, 0.535, -0.002, {
    castShadow: false,
  });

  // Tailored curved coat/vest lapels, draped cravat/neckcloth, pocket flaps & pleated coat tails
  if (isCoat || opts.topStyle === 'vest') {
    for (const s of [-1, 1]) {
      if (isClassic) {
        box(torso, 0.036, 0.2, 0.012, 0.004, trim, s * 0.046, 0.405, 0.102, {
          rotation: [-0.42, s * 0.14, -s * 0.22],
        });
      } else {
        // Sweeping curved lapel ribbon wrapping over upper collarbone & chest
        ribbonLock(
          torso,
          [
            [s * 0.022, 0.28, 0.146],
            [s * 0.056, 0.395, 0.135],
            [s * 0.068, 0.485, 0.088],
            [s * 0.048, 0.53, 0.012],
            [0, 0.535, -0.055],
          ],
          trim,
          { width: 0.042, thickness: 0.011, startTaper: 0.4, endTaper: 0.7, ridgeDepth: 0.08 }
        );
        if (isCoat) {
          box(torso, 0.064, 0.02, 0.012, 0.004, trim, s * 0.106, 0.07, 0.106, {
            rotation: [0, s * 0.38, 0],
          });
          // Draped coat-tail flap with soft pleated taper
          ribbonLock(
            torso,
            [
              [s * 0.086, 0.0, -0.108],
              [s * 0.094, -0.13, -0.125],
              [s * 0.1, -0.26, -0.138],
            ],
            top,
            { width: 0.13, thickness: 0.018, startTaper: 0.88, endTaper: 0.95, ridgeDepth: 0.14 }
          );
        }
      }
    }
    if (!isClassic && opts.topStyle === 'coat') {
      // Draped pleated silk cravat tucked cleanly into waistcoat opening (replaces flat block look)
      ribbonLock(
        torso,
        [
          [0, 0.525, 0.065],
          [0, 0.46, 0.118],
          [0, 0.38, 0.146],
          [0, 0.305, 0.151],
        ],
        shirt,
        { width: 0.058, thickness: 0.014, startTaper: 0.55, endTaper: 0.72, ridgeDepth: 0.24 }
      );
      // Cravat knot & brass stickpin
      sphere(torso, 0.017, shirt, 0, 0.506, 0.082, [1.2, 0.9, 0.8], { castShadow: false });
      sphere(torso, 0.006, metal, 0, 0.49, 0.098, [1, 1, 0.7], { castShadow: false });
    }
    for (let b = 0; b < 3; b++) {
      sphere(torso, 0.01, metal, 0, 0.14 + b * 0.078, 0.141, [1, 1, 0.55], { castShadow: false });
    }
  }
  if (opts.topStyle === 'uniform') {
    for (const s of [-1, 1]) {
      for (let b = 0; b < 3; b++) {
        sphere(torso, 0.011, metal, s * 0.045, 0.15 + b * 0.09, 0.156, [1, 1, 0.6], { castShadow: false });
      }
      if (!isClassic) {
        box(torso, 0.075, 0.016, 0.048, 0.005, trim, s * 0.138, 0.455, 0.0, {
          rotation: [0, 0, -s * 0.28],
        });
        sphere(torso, 0.009, metal, s * 0.105, 0.47, 0.0, [1, 0.6, 1], { castShadow: false });
      }
    }
    box(torso, 0.05, 0.04, 0.02, 0.004, metal, 0, 0.02, 0.158, { castShadow: false });
  }
  if (!isClassic && opts.topStyle === 'dress') {
    // Sculpted wrap-around lace Victorian collar shawl & waist sash
    for (const s of [-1, 1]) {
      ribbonLock(
        torso,
        [
          [0, 0.43, 0.125],
          [s * 0.064, 0.475, 0.092],
          [s * 0.076, 0.51, 0.02],
          [0, 0.525, -0.052],
        ],
        shirt,
        { width: 0.044, thickness: 0.01, startTaper: 0.45, endTaper: 0.75, ridgeDepth: 0.2 }
      );
    }
    // Brooch at throat
    sphere(torso, 0.011, metal, 0, 0.445, 0.128, [1, 1.15, 0.55], { castShadow: false });
  }

  // Apron: contoured curved fabric wrap with waist sash & draped bib
  if (opts.apron) {
    if (isClassic) {
      const ap = new THREE.Group();
      ap.position.set(0, 0.2, 0.152);
      torso.add(ap);
      box(ap, 0.26, 0.35, 0.016, 0.01, opts.apron, 0, 0.18, 0);
      box(ap, 0.34, 0.48, 0.016, 0.01, opts.apron, 0, -0.22, 0);
      box(ap, 0.07, 0.05, 0.025, 0.01, bone, 0, -0.02, 0.012);
    } else {
      const bibGeo = new THREE.CylinderGeometry(
        0.168,
        0.16,
        0.33,
        18,
        1,
        true,
        -Math.PI * 0.28,
        Math.PI * 0.56
      );
      bibGeo.scale(1.06, 1, 0.78);
      part(torso, bibGeo, opts.apron, 0, 0.21, 0.008, { name: 'apronBib' });
      for (const s of [-1, 1]) {
        ribbonLock(
          torso,
          [
            [s * 0.088, 0.36, 0.125],
            [s * 0.086, 0.47, 0.06],
            [s * 0.08, 0.44, -0.07],
            [s * 0.09, 0.04, -0.125],
          ],
          opts.apron,
          { width: 0.024, thickness: 0.008, startTaper: 0.9, endTaper: 0.9, ridgeDepth: 0.08 }
        );
      }
      const sashGeo = new THREE.CylinderGeometry(0.18, 0.185, 0.042, 24);
      sashGeo.scale(1, 1, 0.88);
      part(pelvis, sashGeo, opts.apron, 0, 0.036, 0);
      const rTop = 0.186;
      const rBot = opts.skirt ? 0.342 : 0.205;
      const apronSkirtGeo = new THREE.CylinderGeometry(
        rTop,
        rBot,
        0.54,
        24,
        2,
        true,
        -Math.PI * 0.36,
        Math.PI * 0.72
      );
      apronSkirtGeo.scale(1.0, 1, opts.skirt ? 0.94 : 0.86);
      part(pelvis, apronSkirtGeo, opts.apron, 0, -0.25, 0.008, { name: 'apronSkirt' });
    }
  }

  // Sculpted neck, sternocleidomastoid collar blend & Head
  capsule(torso, 0.047, 0.086, skin, 0, 0.545, -0.004);
  sphere(torso, 0.078, skin, 0, 0.512, 0, [1.18, 0.44, 0.94]);
  const head = new THREE.Group();
  head.position.y = RIG.headY;
  torso.add(head);
  J.head = head;
  head.scale.setScalar(0.97);

  const hairStyle = opts.hairStyle ?? 'short';
  const faceJoints = buildSculptedFaceAndHair(head, {
    skin,
    shade,
    hair,
    eye,
    bone,
    mouth,
    hairStyle,
    hasHat: Boolean(opts.hatType),
    isClassic,
    irisHex: opts.topStyle === 'dress' ? 0x5c7566 : 0x455b6c,
    metal,
  });
  J.browL = faceJoints.browL;
  J.browR = faceJoints.browR;
  J.jaw = faceJoints.jaw;

  // Blood overlay (dried dark-crimson stains soaked into temple, collar & apron)
  if (opts.bloodOverlay) {
    const stainMat = opts.bloodOverlay.clone() as THREE.MeshStandardMaterial;
    if ('color' in stainMat && stainMat.color) stainMat.color.setHex(0x4a0b0a);
    if ('roughness' in stainMat) stainMat.roughness = 0.92;
    if ('emissiveIntensity' in stainMat) stainMat.emissiveIntensity = 0.015;
    const b1 = sphere(head, 0.024, stainMat, 0.028, 0.155, 0.072, [0.85, 0.65, 0.16], {
      castShadow: false,
      rotation: [-0.2, 0.28, 0.1],
    });
    const b2 = sphere(torso, 0.056, stainMat, 0.018, 0.34, 0.128, [0.76, 1.1, 0.09], {
      castShadow: false,
      rotation: [-0.14, 0.08, -0.2],
    });
    const b3 = sphere(torso, 0.036, stainMat, -0.022, 0.26, 0.132, [0.6, 1.18, 0.09], {
      castShadow: false,
      rotation: [-0.08, -0.08, 0.16],
    });
    const b4 = sphere(pelvis, 0.052, stainMat, 0.028, -0.14, opts.skirt ? 0.228 : 0.164, [0.58, 1.32, 0.08], {
      castShadow: false,
      rotation: [opts.skirt ? -0.22 : 0, 0.08, -0.1],
    });
    b1.visible = false;
    b2.visible = false;
    b3.visible = false;
    b4.visible = false;
    bloodPatches.push(b1, b2, b3, b4);
  }

  // Hats (kepi & top hat with refined silhouette)
  if (opts.hatType === 'kepi') {
    const hMat = opts.hatMat ?? top;
    part(head, new THREE.CylinderGeometry(0.104, 0.118, 0.082, 20), hMat, 0, 0.208, -0.004);
    part(head, new THREE.CylinderGeometry(0.117, 0.119, 0.022, 20), leather, 0, 0.172, -0.004);
    box(head, 0.17, 0.013, 0.092, 0.012, leather, 0, 0.168, 0.116, { rotation: [0.18, 0, 0] });
    box(head, 0.032, 0.026, 0.012, 0.004, metal, 0, 0.208, 0.11, { castShadow: false });
  } else if (opts.hatType === 'tophat') {
    const hMat = opts.hatMat ?? top;
    part(head, new THREE.CylinderGeometry(0.158, 0.162, 0.016, 24), hMat, 0, 0.184, -0.006);
    if (!isClassic) {
      const brimCurl = new THREE.Mesh(new THREE.TorusGeometry(0.158, 0.008, 8, 24), hMat);
      brimCurl.rotation.x = Math.PI / 2;
      brimCurl.position.set(0, 0.188, -0.006);
      head.add(brimCurl);
    }
    part(head, new THREE.CylinderGeometry(0.106, 0.097, 0.185, 22), hMat, 0, 0.276, -0.006);
    part(head, new THREE.CylinderGeometry(0.102, 0.102, 0.028, 22), leather, 0, 0.205, -0.006);
    if (!isClassic) {
      box(head, 0.024, 0.022, 0.01, 0.003, metal, 0.075, 0.205, 0.07, {
        rotation: [0, 0.78, 0],
        castShadow: false,
      });
    }
  }

  // Arms, seamless shoulder deltoid bridge, tailored cuffs & articulated 5-finger hands
  const handL = new THREE.Group();
  const handR = new THREE.Group();
  for (const s of [-1, 1] as const) {
    const shoulder = new THREE.Group();
    shoulder.position.set(s * RIG.shoulderX, RIG.shoulderY, 0);
    torso.add(shoulder);
    const armMat = sleeve === 'long' ? top : shirt;
    // Tucked tailored shoulder cap bridging seamlessly into torso without ball-joint bulge
    sphere(shoulder, 0.052, armMat, -s * 0.017, 0.002, 0, [0.94, 0.88, 0.94]);
    lathe(
      shoulder,
      [
        [0.044, -0.3],
        [0.049, -0.22],
        [0.058, -0.09],
        [0.06, -0.02],
        [0.054, 0.024],
      ],
      1,
      armMat,
      0
    );

    const elbow = new THREE.Group();
    elbow.position.y = -RIG.upperArm;
    shoulder.add(elbow);
    const forearmMat = sleeve === 'long' ? top : skin;
    sphere(elbow, 0.046, forearmMat, 0, 0, 0, [1, 0.92, 1]);
    lathe(
      elbow,
      [
        [0.03, -0.27],
        [0.035, -0.22],
        [0.044, -0.1],
        [0.048, -0.02],
        [0.046, 0.0],
      ],
      1,
      forearmMat,
      0
    );
    if (sleeve === 'long') {
      part(elbow, new THREE.CylinderGeometry(0.052, 0.052, 0.032, 16), shirt, 0, -0.25, 0);
      if (!isClassic) {
        sphere(elbow, 0.006, metal, s * 0.05, -0.25, 0.01, [0.5, 1, 1], { castShadow: false });
      }
    } else if (!isClassic) {
      const cuff = new THREE.Mesh(new THREE.TorusGeometry(0.047, 0.012, 8, 16), shirt);
      cuff.rotation.x = Math.PI / 2;
      cuff.position.y = -0.01;
      elbow.add(cuff);
    }

    const wrist = new THREE.Group();
    wrist.position.y = -RIG.foreArm + 0.01;
    elbow.add(wrist);
    buildArticulatedHand(wrist, s, skin, shade, isClassic);

    const handSocket = s < 0 ? handL : handR;
    handSocket.position.set(0, -0.068, 0.022);
    wrist.add(handSocket);

    J[s < 0 ? 'shoulderL' : 'shoulderR'] = shoulder;
    J[s < 0 ? 'elbowL' : 'elbowR'] = elbow;
    J[s < 0 ? 'wristL' : 'wristR'] = wrist;
  }

  // Legs & sculpted boots
  for (const s of [-1, 1]) {
    const hip = new THREE.Group();
    hip.position.set(s * RIG.hipX, -0.04, 0);
    pelvis.add(hip);
    sphere(hip, 0.066, bottom, 0, 0, 0, [0.95, 0.76, 0.95]);
    lathe(
      hip,
      [
        [0.058, -0.42],
        [0.065, -0.38],
        [0.082, -0.24],
        [0.094, -0.08],
        [0.089, 0.03],
      ],
      1,
      bottom,
      0
    );

    const knee = new THREE.Group();
    knee.position.y = -RIG.thigh;
    hip.add(knee);
    sphere(knee, 0.06, bottom, 0, 0, 0, [0.95, 0.82, 0.95]);
    lathe(
      knee,
      [
        [0.042, -0.4],
        [0.048, -0.36],
        [0.068, -0.18],
        [0.064, -0.08],
        [0.06, 0.0],
      ],
      1,
      bottom,
      0
    );

    const ankle = new THREE.Group();
    ankle.position.y = -RIG.shin;
    knee.add(ankle);
    buildSculptedBoot(ankle, shoe, eye, metal, isClassic);

    J[s < 0 ? 'hipL' : 'hipR'] = hip;
    J[s < 0 ? 'kneeL' : 'kneeR'] = knee;
    J[s < 0 ? 'ankleL' : 'ankleR'] = ankle;
  }

  if (opts.scale) root.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);

  let partCount = 0;
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) partCount++;
  });

  // Contact shadow disc (grounded beneath actor)
  const shadowGeo = new THREE.CircleGeometry(0.42, 20);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadowMat = new THREE.MeshBasicMaterial({
    color: 0x131417,
    transparent: true,
    opacity: 0.44,
    depthWrite: false,
  });
  const shadow = new THREE.Mesh(shadowGeo, shadowMat);
  shadow.renderOrder = 2;

  function setPose(pose: Pose = {}) {
    const r = (obj: THREE.Group | undefined, v: Vec3Tuple | undefined) => {
      if (!obj) return;
      obj.rotation.set(v?.[0] ?? 0, v?.[1] ?? 0, v?.[2] ?? 0);
    };
    if (J.pelvis) J.pelvis.position.y = RIG.hipY + (pose.pelvisOffsetY ?? 0);
    if (pose.pelvis) r(J.pelvis, pose.pelvis);
    else r(J.pelvis, [0, 0, 0]);
    r(J.torso, pose.torso);
    r(J.head, pose.head);
    r(J.browL, pose.browL);
    r(J.browR, pose.browR);
    r(J.jaw, pose.jaw);
    r(J.shoulderL, pose.shoulderL);
    r(J.shoulderR, pose.shoulderR);
    r(J.elbowL, pose.elbowL);
    r(J.elbowR, pose.elbowR);
    r(J.wristL, pose.wristL);
    r(J.wristR, pose.wristR);
    r(J.hipL, pose.hipL);
    r(J.hipR, pose.hipR);
    r(J.kneeL, pose.kneeL);
    r(J.kneeR, pose.kneeR);
    r(J.ankleL, pose.ankleL);
    r(J.ankleR, pose.ankleR);
  }

  return { group: root, joints: J, handR, handL, shadow, bloodPatches, partCount, setPose };
}
