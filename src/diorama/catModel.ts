import * as THREE from 'three';
import {
  addBox,
  addCylinder,
  addSphere,
  clamp,
  ensureUv1,
  finalizeSculptedGeometry,
  lerp,
  makeRibbonLockGeometry,
  makeTube,
  smoothstep,
} from './geometry';
import { createEyeIrisTexture } from './proceduralTextures';

export interface CatMaterials {
  fur: THREE.Material;
  furShade: THREE.Material;
  eyeAmber: THREE.Material;
  eyeFiery: THREE.Material;
  scarMat: THREE.Material;
  noseMat: THREE.Material;
  mouthRed: THREE.Material;
  whitePatch: THREE.Material;
  variant?: 'reconstructed' | 'classic';
}

export interface CatState {
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch?: number;
  walkPhase?: number;
  tailWag?: number;
  headPitch?: number;
  headYaw?: number;
  missingRightEye?: boolean;
  fieryEye?: boolean;
  mouthOpen?: boolean;
  gallowsClarity?: number;
  crouched?: number;
  visible?: boolean;
}

export interface CatRig {
  group: THREE.Group;
  shadow: THREE.Mesh;
  partCount: number;
  setState: (st: CatState) => void;
}

function makeTailCurve(pts: [number, number, number][], rStart: number, rEnd: number, mat: THREE.Material) {
  return makeTube(
    pts.map((p) => new THREE.Vector3(...p)),
    rStart,
    mat,
    { segments: 14, radialSegments: 8, endRadius: rEnd }
  );
}

/**
 * Generates a continuous sculpted feline head & muzzle mesh (cheek jowls, brow arches,
 * sunken orbital sockets, tapered nasal bridge, whisker pads & chin) instead of stacked spheres.
 */
function buildSculptedFelineHeadGeometry(): THREE.BufferGeometry {
  const segU = 30;
  const segV = 22;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iv = 0; iv <= segV; iv++) {
    const v = iv / segV;
    const phi = v * Math.PI;
    const sinPhi = Math.sin(phi);
    const cosPhi = Math.cos(phi);

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const theta = (u - 0.5) * Math.PI * 2;
      const sinT = Math.sin(theta);
      const cosT = Math.cos(theta);

      let x = sinPhi * sinT * 0.082;
      let y = 0.02 + cosPhi * 0.072;
      let z = 0.008 + sinPhi * cosT * 0.082;

      const frontMask = smoothstep(0.1, 0.9, cosT);

      // Broadened feline cheek jowls
      const jowl =
        Math.exp(-Math.pow((phi - 1.72) / 0.28, 2)) *
        Math.exp(-Math.pow((Math.abs(theta) - 0.72) / 0.35, 2));
      x += Math.sign(sinT || 1) * jowl * 0.011;
      z += jowl * 0.005;

      // Recessed orbital hollows + feline brow arches
      for (const s of [-1, 1]) {
        const orb = Math.hypot((x - s * 0.032) / 0.02, (y - 0.031) / 0.016);
        if (cosT > 0.3 && orb < 1.3) {
          z -= Math.exp(-orb * orb * 1.4) * 0.011;
        }
      }
      const brow =
        frontMask *
        Math.exp(-Math.pow((phi - 1.24) / 0.16, 2)) *
        Math.exp(-Math.pow((Math.abs(theta) - 0.42) / 0.22, 2));
      z += brow * 0.0065;

      // Feline snout bridge & paired whisker pads
      if (cosT > 0.55) {
        const muzzleBridge =
          Math.exp(-Math.pow(theta / 0.24, 2)) *
          Math.exp(-Math.pow((phi - 1.76) / 0.32, 2));
        const whiskerPad =
          Math.exp(-Math.pow((Math.abs(theta) - 0.22) / 0.12, 2)) *
          Math.exp(-Math.pow((phi - 1.88) / 0.16, 2));
        z += muzzleBridge * 0.026 + whiskerPad * 0.011;
        y -= muzzleBridge * 0.006;
      }

      positions.push(x, y, z);
      uvs.push(u * 2, 1 - v);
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
 * Generates an anatomical sculpted feline torso (deep ribcage, arched lumbar spine,
 * scapulae & muscular hindquarters) instead of 3 disconnected spheres.
 */
function buildSculptedFelineBodyGeometry(): THREE.BufferGeometry {
  const segU = 26;
  const segZ = 22;
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  for (let iz = 0; iz <= segZ; iz++) {
    const t = iz / segZ; // 0 = rump (-0.23), 1 = chest (+0.23)
    const z = lerp(-0.23, 0.23, t);
    const ribBulge = Math.exp(-Math.pow((t - 0.72) / 0.26, 2)) * 0.022;
    const haunchBulge = Math.exp(-Math.pow((t - 0.18) / 0.2, 2)) * 0.02;
    const waistTuck = Math.exp(-Math.pow((t - 0.45) / 0.15, 2)) * 0.012;
    const capEnv = Math.sin(clamp(t, 0.01, 0.99) * Math.PI);
    const baseRx = (0.092 + ribBulge + haunchBulge - waistTuck) * (0.28 + 0.72 * Math.pow(capEnv, 0.42));
    const baseRy = (0.104 + ribBulge * 1.1 + haunchBulge * 0.7) * (0.28 + 0.72 * Math.pow(capEnv, 0.42));
    const spineArc = Math.sin(t * Math.PI) * 0.014;

    for (let iu = 0; iu <= segU; iu++) {
      const u = iu / segU;
      const ang = u * Math.PI * 2;
      const cosA = Math.cos(ang);
      const sinA = Math.sin(ang);
      const x = sinA * baseRx;
      // Deeper chest keel & flatter spine ridge
      const keel = cosA < 0 ? 1 + 0.1 * Math.exp(-Math.pow((t - 0.78) / 0.2, 2)) : 1;
      const y = 0.02 + spineArc + cosA * baseRy * keel;
      positions.push(x, y, z);
      uvs.push(u * 2, t * 2);
    }
  }

  for (let iz = 0; iz < segZ; iz++) {
    for (let iu = 0; iu < segU; iu++) {
      const a = iz * (segU + 1) + iu;
      const b = (iz + 1) * (segU + 1) + iu;
      const c = (iz + 1) * (segU + 1) + (iu + 1);
      const d = iz * (segU + 1) + (iu + 1);
      indices.push(a, d, b, b, d, c);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  return finalizeSculptedGeometry(geo);
}

export function buildBlackCat(mats: CatMaterials): CatRig {
  const isClassic = mats.variant === 'classic';
  const root = new THREE.Group();
  const bodyPivot = new THREE.Group();
  bodyPivot.position.y = 0.25;
  root.add(bodyPivot);

  const toothMat = new THREE.MeshStandardMaterial({ color: 0xf0eadb, roughness: 0.35 });

  // 1. Torso anatomy
  if (isClassic) {
    addSphere(bodyPivot, 0.135, mats.fur, 0, 0.02, 0.0, [0.85, 0.92, 1.75]);
    addSphere(bodyPivot, 0.118, mats.furShade, 0, 0.03, 0.14, [0.88, 0.95, 0.95]);
    addSphere(bodyPivot, 0.12, mats.furShade, 0, 0.01, -0.14, [0.9, 0.96, 0.95]);
  } else {
    const bodyMesh = new THREE.Mesh(buildSculptedFelineBodyGeometry(), mats.fur);
    bodyMesh.castShadow = true;
    bodyMesh.receiveShadow = true;
    bodyPivot.add(bodyMesh);
    for (const s of [-1, 1]) {
      // Softly tucked scapula/haunch musculature matching body fur so no glossy sphere patches show
      addSphere(bodyPivot, 0.058, mats.fur, s * 0.048, 0.036, 0.132, [0.76, 1.12, 1.05]);
      addSphere(bodyPivot, 0.068, mats.fur, s * 0.052, 0.024, -0.145, [0.8, 1.16, 1.08]);
    }
  }

  // Evolving white chest fur patch (contoured tightly onto chest curve)
  const patchGroup = new THREE.Group();
  patchGroup.position.set(0, 0.01, isClassic ? 0.222 : 0.214);
  patchGroup.rotation.x = isClassic ? 0 : -0.34;
  bodyPivot.add(patchGroup);

  const diffusePatch = addSphere(patchGroup, 0.058, mats.whitePatch, 0, -0.01, 0, [0.9, 1.15, 0.18], {
    castShadow: false,
  });

  const gallowsGroup = new THREE.Group();
  patchGroup.add(gallowsGroup);
  addBox(gallowsGroup, 0.016, 0.105, 0.006, mats.whitePatch, -0.018, -0.004, 0.003, { castShadow: false });
  addBox(gallowsGroup, 0.052, 0.013, 0.006, mats.whitePatch, -0.008, -0.052, 0.003, { castShadow: false });
  addBox(gallowsGroup, 0.054, 0.014, 0.006, mats.whitePatch, 0.003, 0.044, 0.003, { castShadow: false });
  addBox(gallowsGroup, 0.01, 0.032, 0.006, mats.whitePatch, -0.004, 0.031, 0.003, {
    rotation: [0, 0, -0.75],
    castShadow: false,
  });
  addBox(gallowsGroup, 0.008, 0.04, 0.006, mats.whitePatch, 0.022, 0.022, 0.003, { castShadow: false });

  // Neck & Sculpted Feline Head
  const neck = new THREE.Group();
  neck.position.set(0, 0.068, 0.156);
  bodyPivot.add(neck);
  if (isClassic) {
    addCylinder(neck, 0.06, 0.082, 0.135, mats.fur, 0, 0.058, 0.02, {
      rotation: [0.42, 0, 0],
      segments: 16,
    });
  } else {
    // Organic flared neck lathe tapering seamlessly from chest sternum to skull base
    const neckPts = [
      new THREE.Vector2(0.088, -0.026),
      new THREE.Vector2(0.085, 0.0),
      new THREE.Vector2(0.073, 0.042),
      new THREE.Vector2(0.063, 0.084),
      new THREE.Vector2(0.057, 0.12),
      new THREE.Vector2(0.052, 0.144),
    ];
    const neckGeo = new THREE.LatheGeometry(neckPts, 20);
    ensureUv1(neckGeo);
    const neckMesh = new THREE.Mesh(neckGeo, mats.fur);
    neckMesh.position.set(0, -0.006, 0.012);
    neckMesh.rotation.x = 0.42;
    neckMesh.scale.set(0.92, 1.0, 1.06);
    neckMesh.castShadow = true;
    neckMesh.receiveShadow = true;
    neck.add(neckMesh);
  }

  const head = new THREE.Group();
  head.position.set(0, 0.118, 0.068);
  neck.add(head);

  if (isClassic) {
    addSphere(head, 0.082, mats.fur, 0, 0.02, 0.01, [1.05, 0.94, 1.0]);
    addSphere(head, 0.044, mats.furShade, 0, -0.006, 0.068, [1.08, 0.78, 0.85]);
    addSphere(head, 0.013, mats.noseMat, 0, 0.006, 0.104, [1.1, 0.8, 0.7], { castShadow: false });
  } else {
    const headMesh = new THREE.Mesh(buildSculptedFelineHeadGeometry(), mats.fur);
    headMesh.castShadow = true;
    headMesh.receiveShadow = true;
    head.add(headMesh);
    // Triangular sculpted feline nose leather
    addSphere(head, 0.0115, mats.noseMat, 0, 0.006, 0.111, [1.18, 0.72, 0.58], { castShadow: false });
    // Soft cheek ruff tufts
    for (const s of [-1, 1]) {
      const ruff = new THREE.Mesh(
        makeRibbonLockGeometry(
          [
            [s * 0.056, 0.015, 0.036],
            [s * 0.076, -0.004, 0.024],
            [s * 0.07, -0.024, 0.012],
          ],
          { width: 0.026, thickness: 0.01, endTaper: 0.12 }
        ),
        mats.furShade
      );
      head.add(ruff);
    }
  }

  // Sculpted concave feline ears with inner pinna & fine fur tufts
  for (const s of [-1, 1]) {
    if (isClassic) {
      addCylinder(head, 0.004, 0.032, 0.075, mats.fur, s * 0.052, 0.088, -0.004, {
        rotation: [0.16, 0, -s * 0.28],
        segments: 8,
      });
      addCylinder(head, 0.003, 0.019, 0.05, mats.scarMat, s * 0.05, 0.086, 0.009, {
        rotation: [0.16, 0, -s * 0.28],
        segments: 8,
        castShadow: false,
      });
    } else {
      const earG = new THREE.Group();
      earG.position.set(s * 0.048, 0.074, 0.004);
      earG.rotation.set(0.14, s * 0.18, -s * 0.26);
      head.add(earG);
      // Outer furred ear shell
      const earOuter = new THREE.Mesh(
        makeRibbonLockGeometry(
          [
            [0, -0.01, 0],
            [0, 0.022, 0.003],
            [s * 0.004, 0.056, -0.002],
          ],
          { width: 0.048, thickness: 0.018, startTaper: 1.0, endTaper: 0.16, ridgeDepth: 0.15 }
        ),
        mats.fur
      );
      earOuter.castShadow = true;
      earG.add(earOuter);
      // Concave pink inner pinna
      const earInner = new THREE.Mesh(
        makeRibbonLockGeometry(
          [
            [0, -0.004, 0.006],
            [0, 0.02, 0.008],
            [s * 0.003, 0.044, 0.004],
          ],
          { width: 0.028, thickness: 0.006, startTaper: 0.9, endTaper: 0.15, ridgeDepth: 0 }
        ),
        mats.scarMat
      );
      earG.add(earInner);
      // Ear tip fur tuft
      addCylinder(earG, 0.0008, 0.0045, 0.02, mats.furShade, s * 0.004, 0.06, -0.002, {
        segments: 5,
        castShadow: false,
      });
    }
  }

  // Ultra-delicate curved tapered whiskers (no thick white sticks)
  for (const s of [-1, 1]) {
    if (isClassic) {
      for (const wy of [-0.004, 0.006]) {
        addCylinder(head, 0.0015, 0.0028, 0.084, mats.whitePatch, s * 0.062, wy, 0.082, {
          rotation: [0, s * 0.28, Math.PI / 2 + wy * 9],
          segments: 5,
          castShadow: false,
        });
      }
    } else {
      for (const [wy, wz, droop] of [
        [0.002, 0.098, 0.005],
        [-0.004, 0.095, -0.004],
        [-0.01, 0.091, -0.012],
      ]) {
        const whisker = makeTube(
          [
            new THREE.Vector3(s * 0.022, wy, wz),
            new THREE.Vector3(s * 0.056, wy + droop * 0.35, wz - 0.008),
            new THREE.Vector3(s * 0.094, wy + droop, wz - 0.024),
          ],
          0.0013,
          mats.whitePatch,
          { segments: 8, radialSegments: 4, endRadius: 0.0003 }
        );
        whisker.castShadow = false;
        head.add(whisker);
      }
    }
  }

  // Deep Glossy Feline Eyes (textured radial amber/crimson slit-pupil iris + clearcoat cornea)
  const amberIrisTex = !isClassic ? createEyeIrisTexture(0xe3a83a, true, 'anisotropic') : null;
  const fieryIrisTex = !isClassic ? createEyeIrisTexture(0xff4a24, true, 'anisotropic') : null;

  const amberBallMat = amberIrisTex
    ? new THREE.MeshPhysicalMaterial({
        map: amberIrisTex,
        emissive: 0x6b4510,
        emissiveIntensity: 0.45,
        roughness: 0.08,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        envMapIntensity: 1.45,
      })
    : mats.eyeAmber;
  const fieryBallMat = fieryIrisTex
    ? new THREE.MeshPhysicalMaterial({
        map: fieryIrisTex,
        emissive: 0xff3b24,
        emissiveIntensity: 1.45,
        roughness: 0.06,
        clearcoat: 1.0,
        clearcoatRoughness: 0.03,
        envMapIntensity: 1.5,
      })
    : mats.eyeFiery;

  const buildEye = (sx: number, eyeMat: THREE.Material, fieryScale = 1) => {
    const grp = new THREE.Group();
    grp.position.set(sx, 0.031, isClassic ? 0.078 : 0.074);
    head.add(grp);
    if (isClassic) {
      addSphere(grp, 0.017 * fieryScale, eyeMat, 0, 0, 0, [0.95, 1.08, 0.56], { castShadow: false });
    } else {
      const eGeo = new THREE.SphereGeometry(0.0155 * fieryScale, 20, 14, -Math.PI / 2);
      const eMesh = new THREE.Mesh(eGeo, eyeMat);
      eMesh.scale.set(1.0, 1.04, 0.88);
      eMesh.rotation.y = Math.sign(sx) * -0.14;
      eMesh.castShadow = false;
      grp.add(eMesh);
      // Curved feline eyelid rim
      const lid = new THREE.Mesh(
        makeRibbonLockGeometry(
          [
            [-0.014, 0.002, 0.003],
            [0, 0.011, 0.012],
            [0.014, 0.002, 0.003],
          ],
          { width: 0.0065, thickness: 0.0045, startTaper: 0.3, endTaper: 0.3, ridgeDepth: 0 }
        ),
        mats.fur
      );
      lid.castShadow = false;
      grp.add(lid);
    }
    return grp;
  };

  const leftEye = buildEye(-0.031, amberBallMat, 1.0);
  const leftEyeFire = buildEye(-0.031, fieryBallMat, 1.12);
  const rightEye = buildEye(0.031, amberBallMat, 1.0);
  const rightEyeScar = new THREE.Group();
  rightEyeScar.position.set(0.031, 0.031, 0.077);
  head.add(rightEyeScar);
  addBox(rightEyeScar, 0.028, 0.01, 0.01, mats.scarMat, 0, 0, 0, {
    rotation: [0, 0, 0.35],
    castShadow: false,
  });
  if (!isClassic) {
    addBox(rightEyeScar, 0.022, 0.006, 0.012, mats.furShade, 0, 0.007, -0.002, {
      rotation: [0, 0, 0.25],
      castShadow: false,
    });
  }

  // Hinged screeching jaw + ivory canine fangs for climax
  const mouthOpen = new THREE.Group();
  mouthOpen.position.set(0, -0.016, 0.088);
  head.add(mouthOpen);
  addSphere(mouthOpen, 0.022, mats.mouthRed, 0, 0, 0, [1.02, 0.95, 0.65], { castShadow: false });
  if (!isClassic) {
    addSphere(mouthOpen, 0.02, mats.fur, 0, -0.018, -0.002, [1.0, 0.52, 0.9]);
    for (const s of [-1, 1]) {
      addCylinder(mouthOpen, 0.001, 0.0042, 0.015, toothMat, s * 0.011, 0.011, 0.01, {
        rotation: [Math.PI, 0, 0],
        segments: 6,
        castShadow: false,
      });
      addCylinder(mouthOpen, 0.001, 0.0038, 0.012, toothMat, s * 0.009, -0.011, 0.009, {
        segments: 6,
        castShadow: false,
      });
    }
  }

  // 4 Articulated Legs with Upper Thigh/Shoulder + Lower Hock + Sculpted Paw & Toes
  const legs: THREE.Group[] = [];
  const legSpecs: [number, number, number][] = [
    [-0.065, -0.04, 0.14],
    [0.065, -0.04, 0.14],
    [-0.072, -0.04, -0.145],
    [0.072, -0.04, -0.145],
  ];
  for (let li = 0; li < legSpecs.length; li++) {
    const [lx, ly, lz] = legSpecs[li];
    const leg = new THREE.Group();
    leg.position.set(lx, ly, lz);
    bodyPivot.add(leg);
    if (isClassic) {
      addCylinder(leg, 0.028, 0.022, 0.18, mats.fur, 0, -0.09, 0, { segments: 10 });
      addSphere(leg, 0.027, mats.furShade, 0, -0.18, 0.015, [1.0, 0.72, 1.3]);
    } else {
      const isHind = li >= 2;
      // Continuous tapered curved leg tube from deep inside shoulder/hip down to hock/paw (no stacked seams)
      const legTube = makeTube(
        isHind
          ? [
              new THREE.Vector3(0, 0.022, 0.005),
              new THREE.Vector3(0, -0.045, -0.02),
              new THREE.Vector3(0, -0.115, -0.026),
              new THREE.Vector3(0, -0.184, 0.005),
            ]
          : [
              new THREE.Vector3(0, 0.02, -0.004),
              new THREE.Vector3(0, -0.048, 0.006),
              new THREE.Vector3(0, -0.118, 0.004),
              new THREE.Vector3(0, -0.184, 0.01),
            ],
        isHind ? 0.04 : 0.032,
        mats.fur,
        { segments: 12, radialSegments: 12, endRadius: 0.0185 }
      );
      leg.add(legTube);
      addSphere(leg, 0.025, mats.fur, 0, -0.184, 0.016, [1.05, 0.66, 1.28]);
      for (const tx of [-0.012, 0, 0.012]) {
        addSphere(leg, 0.0085, mats.furShade, tx, -0.19, 0.039, [0.9, 0.68, 1.15]);
      }
    }
    legs.push(leg);
  }

  // Sinuous Multi-Joint Curved Tail
  const tail1 = new THREE.Group();
  tail1.position.set(0, 0.06, -0.21);
  bodyPivot.add(tail1);
  const tail2 = new THREE.Group();
  const tail3 = new THREE.Group();

  if (isClassic) {
    addCylinder(tail1, 0.02, 0.025, 0.16, mats.fur, 0, 0.07, -0.04, {
      rotation: [-0.55, 0, 0],
      segments: 10,
    });
    tail2.position.set(0, 0.13, -0.09);
    tail1.add(tail2);
    addCylinder(tail2, 0.016, 0.02, 0.16, mats.fur, 0, 0.07, -0.02, {
      rotation: [-0.25, 0, 0],
      segments: 10,
    });
    tail3.position.set(0, 0.14, -0.04);
    tail2.add(tail3);
    addCylinder(tail3, 0.01, 0.016, 0.13, mats.furShade, 0, 0.06, 0.01, {
      rotation: [0.22, 0, 0],
      segments: 10,
    });
  } else {
    tail1.add(
      makeTailCurve(
        [
          [0, 0, 0],
          [0, 0.07, -0.055],
          [0, 0.14, -0.09],
        ],
        0.025,
        0.019,
        mats.fur
      )
    );
    tail2.position.set(0, 0.14, -0.09);
    tail1.add(tail2);
    tail2.add(
      makeTailCurve(
        [
          [0, 0, 0],
          [0, 0.075, -0.025],
          [0, 0.145, -0.01],
        ],
        0.019,
        0.014,
        mats.fur
      )
    );
    tail3.position.set(0, 0.145, -0.01);
    tail2.add(tail3);
    tail3.add(
      makeTailCurve(
        [
          [0, 0, 0],
          [0, 0.06, 0.025],
          [0, 0.11, 0.055],
        ],
        0.014,
        0.007,
        mats.furShade
      )
    );
  }

  let partCount = 0;
  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) partCount++;
  });

  const shadowGeo = new THREE.CircleGeometry(0.24, 16);
  shadowGeo.rotateX(-Math.PI / 2);
  const shadow = new THREE.Mesh(
    shadowGeo,
    new THREE.MeshBasicMaterial({ color: 0x131417, transparent: true, opacity: 0.4, depthWrite: false })
  );
  shadow.renderOrder = 2;

  function setState(st: CatState) {
    const visible = st.visible !== false;
    root.visible = visible;
    shadow.visible = visible && st.y < 1.8;
    root.position.set(st.x, st.y, st.z);
    root.rotation.set(st.pitch ?? 0, st.yaw, 0);
    shadow.position.set(st.x, Math.max(0.014, 0.014), st.z);

    const crouch = clamp(st.crouched ?? 0, 0, 1);
    bodyPivot.position.y = 0.25 - crouch * 0.08;

    const phase = st.walkPhase ?? 0;
    const stride = Math.sin(phase) * 0.48;
    legs[0].rotation.x = stride;
    legs[1].rotation.x = -stride;
    legs[2].rotation.x = -stride * 0.9;
    legs[3].rotation.x = stride * 0.9;

    const wag = st.tailWag ?? 0;
    tail1.rotation.z = Math.sin(wag) * 0.24;
    tail2.rotation.z = Math.sin(wag + 0.8) * 0.32;
    tail3.rotation.z = Math.sin(wag + 1.6) * 0.38;

    head.rotation.set(st.headPitch ?? 0, st.headYaw ?? 0, 0);

    const missingRight = Boolean(st.missingRightEye);
    const fiery = Boolean(st.fieryEye);
    rightEye.visible = !missingRight;
    rightEyeScar.visible = missingRight;
    leftEye.visible = !fiery;
    leftEyeFire.visible = fiery;
    mouthOpen.visible = Boolean(st.mouthOpen);

    const gc = clamp(st.gallowsClarity ?? 0, 0, 1);
    patchGroup.visible = gc > 0.01;
    diffusePatch.visible = gc > 0.01 && gc < 0.7;
    diffusePatch.scale.setScalar(1.0 - gc * 0.45);
    gallowsGroup.visible = gc >= 0.35;
    gallowsGroup.scale.setScalar(0.55 + gc * 0.55);
  }

  return { group: root, shadow, partCount, setState };
}
