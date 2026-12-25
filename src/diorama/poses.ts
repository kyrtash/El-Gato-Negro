import { lerp } from './geometry';

export type Vec3Tuple = [number, number, number];

export interface Pose {
  pelvis?: Vec3Tuple;
  pelvisOffsetY?: number;
  ikArmLock?: boolean;
  torso?: Vec3Tuple;
  head?: Vec3Tuple;
  browL?: Vec3Tuple;
  browR?: Vec3Tuple;
  jaw?: Vec3Tuple;
  shoulderL?: Vec3Tuple;
  shoulderR?: Vec3Tuple;
  elbowL?: Vec3Tuple;
  elbowR?: Vec3Tuple;
  wristL?: Vec3Tuple;
  wristR?: Vec3Tuple;
  hipL?: Vec3Tuple;
  hipR?: Vec3Tuple;
  kneeL?: Vec3Tuple;
  kneeR?: Vec3Tuple;
  ankleL?: Vec3Tuple;
  ankleR?: Vec3Tuple;
}

export const STAND: Pose = {
  torso: [0.03, 0, 0],
  head: [0, 0, 0],
  shoulderL: [0.02, 0, -0.1],
  shoulderR: [0.02, 0, 0.1],
  elbowL: [-0.17, 0, 0],
  elbowR: [-0.17, 0, 0],
  wristL: [0, 0, 0],
  wristR: [0, 0, 0],
  hipL: [0, 0, 0.02],
  hipR: [0, 0, -0.02],
  kneeL: [0.05, 0, 0],
  kneeR: [0.05, 0, 0],
  ankleL: [-0.03, 0, 0],
  ankleR: [-0.03, 0, 0],
};

export const SEATED: Pose = {
  torso: [0.06, 0, 0],
  head: [0, 0, 0],
  shoulderL: [-0.66, 0.08, -0.14],
  shoulderR: [-0.66, -0.08, 0.14],
  elbowL: [-0.68, 0, 0],
  elbowR: [-0.68, 0, 0],
  wristL: [0, 0, 0],
  wristR: [0, 0, 0],
  hipL: [-1.46, 0, 0.05],
  hipR: [-1.46, 0, -0.05],
  kneeL: [1.38, 0, 0],
  kneeR: [1.38, 0, 0],
  ankleL: [0.08, 0, 0],
  ankleR: [0.08, 0, 0],
};

// Dramatic narrative poses for "El gato negro"
export const WRITING_DESK: Pose = {
  ...SEATED,
  torso: [0.18, 0, 0],
  head: [0.24, 0, 0],
  shoulderR: [-0.82, -0.12, 0.16],
  elbowR: [-0.72, 0, 0],
  wristR: [0.08, 0, 0],
  shoulderL: [-0.76, 0.12, -0.14],
  elbowL: [-0.78, 0, 0],
};

export const PETTING_DOWN: Pose = {
  ...STAND,
  torso: [0.36, 0.08, 0],
  head: [0.34, 0, 0],
  shoulderR: [-0.95, 0.1, 0.12],
  elbowR: [-0.32, 0, 0],
  shoulderL: [-0.45, 0, -0.15],
  elbowL: [-0.4, 0, 0],
  kneeL: [0.22, 0, 0],
  kneeR: [0.18, 0, 0],
};

export const DRINKING: Pose = {
  ...STAND,
  torso: [-0.08, 0.05, 0],
  head: [-0.26, 0.06, 0],
  shoulderR: [-1.25, 0.18, 0.25],
  elbowR: [-1.25, 0, 0],
  shoulderL: [0.06, 0, -0.14],
  elbowL: [-0.25, 0, 0],
};

export const KNIFE_STRIKE: Pose = {
  ...STAND,
  torso: [0.32, -0.18, 0],
  head: [0.24, 0.08, 0],
  shoulderR: [-1.45, -0.1, 0.14],
  elbowR: [-0.42, 0, 0],
  shoulderL: [-1.05, 0.15, -0.18],
  elbowL: [-0.55, 0, 0],
  hipL: [-0.18, 0, 0.05],
  kneeL: [0.28, 0, 0],
};

export const HANGING_PULL: Pose = {
  ...STAND,
  torso: [0.08, 0, 0],
  head: [-0.32, 0.06, 0],
  shoulderL: [-1.85, 0.1, -0.18],
  shoulderR: [-1.95, -0.1, 0.18],
  elbowL: [-0.35, 0, 0],
  elbowR: [-0.35, 0, 0],
};

export const AXE_RAISE: Pose = {
  ...STAND,
  torso: [-0.18, -0.18, 0],
  head: [0.1, 0.08, 0],
  shoulderR: [-2.45, 0.08, 0.18],
  elbowR: [-0.55, 0, 0],
  shoulderL: [-2.15, -0.08, -0.18],
  elbowL: [-0.65, 0, 0],
  hipL: [-0.24, 0, 0.05],
  kneeL: [0.35, 0, 0],
};

export const AXE_SWING: Pose = {
  ...STAND,
  torso: [0.46, 0.22, 0],
  head: [0.26, 0.08, 0],
  shoulderR: [-0.75, 0.1, 0.15],
  elbowR: [-0.25, 0, 0],
  shoulderL: [-0.72, -0.1, -0.15],
  elbowL: [-0.25, 0, 0],
  hipL: [-0.32, 0, 0.04],
  kneeL: [0.42, 0, 0],
};

export const INTERVENE_REACH: Pose = {
  ...STAND,
  torso: [0.22, -0.12, 0],
  head: [-0.15, 0.1, 0],
  shoulderL: [-1.55, 0.2, -0.15],
  elbowL: [-0.22, 0, 0],
  shoulderR: [-1.25, -0.1, 0.12],
  elbowR: [-0.38, 0, 0],
};

export const TROWEL_WORK: Pose = {
  ...STAND,
  torso: [0.28, 0.1, 0],
  head: [0.16, 0.04, 0],
  shoulderR: [-1.1, 0.18, 0.16],
  elbowR: [-0.65, 0, 0],
  shoulderL: [-0.6, 0, -0.15],
  elbowL: [-0.75, 0, 0],
};

export const ARMS_CROSSED_BRAG: Pose = {
  ...STAND,
  torso: [-0.08, 0.04, 0],
  head: [-0.1, -0.08, 0],
  shoulderL: [-0.55, -0.45, -0.25],
  elbowL: [-1.35, 0, 0],
  shoulderR: [-0.65, 0.35, 0.25],
  elbowR: [-1.15, 0, 0],
};

export const CANE_TAP: Pose = {
  ...STAND,
  torso: [0.08, 0.18, 0],
  head: [-0.04, 0.22, 0],
  shoulderR: [-1.18, 0.1, 0.22],
  elbowR: [-0.38, 0, 0],
  shoulderL: [0.05, 0, -0.14],
  elbowL: [-0.25, 0, 0],
};

export const HORROR_RECOIL: Pose = {
  ...STAND,
  torso: [-0.24, 0.08, 0.05],
  head: [-0.18, -0.09, 0.04],
  shoulderL: [-0.95, 0.24, -0.32],
  elbowL: [-1.18, 0, 0],
  shoulderR: [-1.15, -0.18, 0.28],
  elbowR: [-1.32, 0, 0],
  hipL: [-0.22, 0, 0.07],
  hipR: [0.1, 0, -0.07],
  kneeL: [0.34, 0, 0],
  kneeR: [0.22, 0, 0],
};

export const FALLEN_PRONE: Pose = {
  pelvis: [Math.PI / 2, 0, 0],
  torso: [0.08, 0, 0.12],
  head: [0.1, 0.25, 0.15],
  shoulderL: [-0.4, 0, -0.75],
  shoulderR: [-0.9, 0, 0.55],
  elbowL: [-0.35, 0, 0],
  elbowR: [-0.65, 0, 0],
  hipL: [0.05, 0, 0.12],
  hipR: [-0.08, 0, -0.15],
  kneeL: [0.15, 0, 0],
  kneeR: [0.28, 0, 0],
};

export const SHOVE_WINDUP: Pose = {
  ...STAND,
  torso: [-0.14, -0.22, 0.04],
  head: [0.06, 0.14, 0],
  shoulderL: [-0.95, 0.22, -0.22],
  elbowL: [-0.95, 0, 0],
  shoulderR: [-0.72, -0.18, 0.24],
  elbowR: [-1.12, 0, 0],
  hipL: [-0.18, 0, 0.06],
  hipR: [0.16, 0, -0.06],
  kneeL: [0.28, 0, 0],
  kneeR: [0.16, 0, 0],
};

export const SHOVE_THRUST: Pose = {
  ...STAND,
  torso: [0.34, 0.18, -0.04],
  head: [0.14, -0.08, 0],
  shoulderL: [-1.42, 0.14, -0.16],
  elbowL: [-0.16, 0, 0],
  shoulderR: [-1.28, -0.16, 0.18],
  elbowR: [-0.22, 0, 0],
  hipL: [-0.34, 0, 0.06],
  hipR: [0.24, 0, -0.06],
  kneeL: [0.48, 0, 0],
  kneeR: [0.14, 0, 0],
  ankleL: [-0.14, 0, 0],
};

export const SHIELD_DEFENSE: Pose = {
  ...STAND,
  torso: [-0.18, 0.12, 0.04],
  head: [-0.12, -0.14, 0.06],
  shoulderL: [-1.18, 0.28, -0.26],
  elbowL: [-1.24, 0, 0],
  shoulderR: [-1.05, -0.24, 0.22],
  elbowR: [-1.08, 0, 0],
  hipL: [0.14, 0, 0.05],
  hipR: [-0.22, 0, -0.05],
  kneeL: [0.22, 0, 0],
  kneeR: [0.32, 0, 0],
};

export const STUMBLE_BACK: Pose = {
  ...STAND,
  torso: [-0.34, -0.16, -0.08],
  head: [-0.24, 0.12, -0.08],
  shoulderL: [-0.88, -0.12, -0.45],
  elbowL: [-0.52, 0, 0],
  shoulderR: [-0.95, 0.14, 0.48],
  elbowR: [-0.48, 0, 0],
  hipL: [-0.38, 0, 0.08],
  hipR: [0.22, 0, -0.08],
  kneeL: [0.46, 0, 0],
  kneeR: [0.36, 0, 0],
};

export const KNEEL_COLLAPSE: Pose = {
  ...STAND,
  pelvis: [0.24, 0, -0.06],
  torso: [0.34, -0.18, -0.1],
  head: [-0.22, 0.16, 0.12],
  shoulderL: [-0.96, 0.22, -0.28],
  elbowL: [-1.18, 0, 0],
  shoulderR: [-0.58, -0.18, 0.34],
  elbowR: [-0.88, 0, 0],
  hipL: [-0.58, 0, 0.08],
  kneeL: [1.98, 0, 0],
  ankleL: [-1.12, 0, 0],
  hipR: [-0.42, 0, -0.08],
  kneeR: [1.84, 0, 0],
  ankleR: [-1.05, 0, 0],
};

export function mixPose(a: Pose, b: Pose, k: number): Pose {
  const out: Pose = {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]) as Set<keyof Pose>;
  for (const key of keys) {
    if (key === 'pelvisOffsetY') {
      out.pelvisOffsetY = lerp(a.pelvisOffsetY ?? 0, b.pelvisOffsetY ?? 0, k);
      continue;
    }
    if (key === 'ikArmLock') {
      out.ikArmLock = k >= 0.5 ? Boolean(b.ikArmLock) : Boolean(a.ikArmLock);
      continue;
    }
    const av = (a[key] as Vec3Tuple | undefined) ?? [0, 0, 0];
    const bv = (b[key] as Vec3Tuple | undefined) ?? [0, 0, 0];
    (out as Record<string, unknown>)[key] = [
      lerp(av[0] ?? 0, bv[0] ?? 0, k),
      lerp(av[1] ?? 0, bv[1] ?? 0, k),
      lerp(av[2] ?? 0, bv[2] ?? 0, k),
    ];
  }
  return out;
}

export function walkPose(phase: number, opts: { amp?: number; armAmp?: number; lean?: number; kneeBase?: number; carry?: boolean } = {}): Pose {
  const amp = opts.amp ?? 0.32;
  const armAmp = opts.armAmp ?? 0.44;
  const lean = opts.lean ?? 0.05;
  const kneeBase = opts.kneeBase ?? 0.06;
  const swing = Math.sin(phase);
  const cs = Math.cos(phase);
  const kneeL = kneeBase + 0.46 * Math.max(0, -cs) + 0.22 * Math.max(0, swing);
  const kneeR = kneeBase + 0.46 * Math.max(0, cs) + 0.22 * Math.max(0, -swing);
  const p: Pose = {
    torso: [lean, swing * 0.05, 0],
    head: [0, -swing * 0.04, 0],
    shoulderL: [-swing * armAmp, 0, -0.09],
    shoulderR: [swing * armAmp, 0, 0.09],
    elbowL: [-0.16 - Math.max(0, swing) * 0.28, 0, 0],
    elbowR: [-0.16 - Math.max(0, -swing) * 0.28, 0, 0],
    wristL: [0, 0, 0],
    wristR: [0, 0, 0],
    hipL: [swing * amp, 0, 0.03],
    hipR: [-swing * amp, 0, -0.03],
    kneeL: [kneeL, 0, 0],
    kneeR: [kneeR, 0, 0],
    ankleL: [-kneeL * 0.32, 0, 0],
    ankleR: [-kneeR * 0.32, 0, 0],
  };
  if (opts.carry) {
    p.shoulderR = [0.1 + swing * 0.06, 0, 0.12];
    p.elbowR = [-0.14, 0, 0];
    p.shoulderL = [-swing * armAmp * 1.15, 0, -0.1];
  }
  return p;
}

export function runPose(phase: number, opts: { carry?: boolean } = {}): Pose {
  const p = walkPose(phase, { amp: 0.52, armAmp: 0.72, lean: 0.26, kneeBase: 0.12, ...opts });
  const bob = Math.abs(Math.cos(phase));
  p.torso = [0.26 + bob * 0.03, p.torso?.[1] ?? 0, 0];
  p.elbowL = [-0.75, 0, 0];
  p.elbowR = opts.carry ? [-0.18, 0, 0] : [-0.75, 0, 0];
  p.shoulderL = [-Math.sin(phase) * 0.8, 0, -0.14];
  p.shoulderR = opts.carry ? [0.16, 0, 0.14] : [Math.sin(phase) * 0.8, 0, 0.14];
  return p;
}
