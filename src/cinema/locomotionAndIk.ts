import * as THREE from 'three';
import { clamp, lerp, lerpAngle, smoothstep } from '../diorama/geometry';
import {
  DRINKING,
  FALLEN_PRONE,
  HORROR_RECOIL,
  KNEEL_COLLAPSE,
  mixPose,
  type Pose,
  SHIELD_DEFENSE,
  SHOVE_THRUST,
  SHOVE_WINDUP,
  STAND,
  STUMBLE_BACK,
  type Vec3Tuple,
  walkPose,
} from '../diorama/poses';
import {
  DEFAULT_SET_BOUNDS,
  type NavBounds,
  type ObstacleAabb,
  planObstacleFreePath,
  SET_OBSTACLES,
} from './navigationSolver';
import type { CatState } from '../diorama/catModel';

/**
 * Exact anatomical joint distances matching `RIG` in `src/diorama/peopleModelStreet.ts`.
 */
export const ACTOR_RIG_DIMS = {
  hipY: 0.86,
  hipOffsetFromPelvisY: -0.04,
  hipX: 0.1,
  thigh: 0.42,
  shin: 0.4,
  bootSoleY: -0.025,
  kneeRadius: 0.056,
  torsoOffsetY: 0.02,
  shoulderY: 0.415,
  shoulderX: 0.184,
  upperArm: 0.3,
  foreArm: 0.27,
  wristOffsetY: -0.26, // -RIG.foreArm + 0.01
  handSocketY: -0.068,
  handSocketZ: 0.022,
} as const;

const _mPelvis = new THREE.Matrix4();
const _mHip = new THREE.Matrix4();
const _mKnee = new THREE.Matrix4();
const _mAnkle = new THREE.Matrix4();
const _mTorso = new THREE.Matrix4();
const _mTorsoInv = new THREE.Matrix4();
const _mRot = new THREE.Matrix4();
const _mTrans = new THREE.Matrix4();
const _euler = new THREE.Euler(0, 0, 0, 'XYZ');
const _vA = new THREE.Vector3();
const _vB = new THREE.Vector3();
const _vC = new THREE.Vector3();
const _vTarget = new THREE.Vector3();
const _vX = new THREE.Vector3();
const _vY = new THREE.Vector3();
const _vZ = new THREE.Vector3();
const _mBasis = new THREE.Matrix4();

function setLocalTransform(mat: THREE.Matrix4, tx: number, ty: number, tz: number, rot?: Vec3Tuple) {
  _mTrans.makeTranslation(tx, ty, tz);
  if (rot && (rot[0] !== 0 || rot[1] !== 0 || rot[2] !== 0)) {
    _euler.set(rot[0], rot[1], rot[2], 'XYZ');
    _mRot.makeRotationFromEuler(_euler);
    mat.multiplyMatrices(_mTrans, _mRot);
  } else {
    mat.copy(_mTrans);
  }
}

/**
 * Computes the lowest boot sole or knee contact Y (relative to `actor.y` with `pelvisOffsetY = 0`)
 * via exact forward kinematics over `pelvis -> hip -> knee -> ankle -> heel/toe`.
 */
export function computeLowestFootOrKneeContactY(pose: Pose): number {
  setLocalTransform(_mPelvis, 0, ACTOR_RIG_DIMS.hipY, 0, pose.pelvis);

  let minY = Infinity;
  for (const s of [-1, 1] as const) {
    const hipRot = s < 0 ? pose.hipL : pose.hipR;
    const kneeRot = s < 0 ? pose.kneeL : pose.kneeR;
    const ankleRot = s < 0 ? pose.ankleL : pose.ankleR;

    setLocalTransform(_mHip, s * ACTOR_RIG_DIMS.hipX, ACTOR_RIG_DIMS.hipOffsetFromPelvisY, 0, hipRot);
    _mHip.premultiply(_mPelvis);

    setLocalTransform(_mKnee, 0, -ACTOR_RIG_DIMS.thigh, 0, kneeRot);
    _mKnee.premultiply(_mHip);

    // Knee pad bottom contact (important for kneeling collapse poses)
    _vA.set(0, 0, 0).applyMatrix4(_mKnee);
    minY = Math.min(minY, _vA.y - ACTOR_RIG_DIMS.kneeRadius);

    setLocalTransform(_mAnkle, 0, -ACTOR_RIG_DIMS.shin, 0, ankleRot);
    _mAnkle.premultiply(_mKnee);

    // Boot heel & toe sole contacts
    _vA.set(0, ACTOR_RIG_DIMS.bootSoleY, -0.04).applyMatrix4(_mAnkle);
    _vB.set(0, ACTOR_RIG_DIMS.bootSoleY, 0.135).applyMatrix4(_mAnkle);
    minY = Math.min(minY, _vA.y, _vB.y);
  }

  return Number.isFinite(minY) ? minY : 0;
}

/**
 * Grounds any upright, walking, running, recoiling, or kneeling pose so the lowest
 * foot/knee contact rests cleanly on `targetFloorY` (`y = 0`), eliminating floating legs.
 * Leaves chair-seated (`hip < -1.1` on both legs) and full-prone poses untouched.
 */
export function groundPoseToFloor(pose: Pose, targetFloorY = 0): Pose {
  const pelvisPitch = pose.pelvis?.[0] ?? 0;
  const pelvisRoll = pose.pelvis?.[2] ?? 0;
  if (Math.abs(pelvisPitch) > 0.72 || Math.abs(pelvisRoll) > 0.72) {
    return pose;
  }
  const hipLX = pose.hipL?.[0] ?? 0;
  const hipRX = pose.hipR?.[0] ?? 0;
  if (hipLX < -1.1 && hipRX < -1.1) {
    return pose;
  }
  const lowestY = computeLowestFootOrKneeContactY(pose);
  const offsetY = clamp(targetFloorY - lowestY, -0.62, 0.24);
  return {
    ...pose,
    pelvisOffsetY: Number(offsetY.toFixed(4)),
  };
}

function buildActorTorsoMatrix(params: {
  actorPos: Vec3Tuple;
  actorYaw: number;
  pose: Pose;
}): THREE.Matrix4 {
  const out = new THREE.Matrix4();
  const mRoot = new THREE.Matrix4();
  setLocalTransform(mRoot, params.actorPos[0], params.actorPos[1], params.actorPos[2], [0, params.actorYaw, 0]);

  setLocalTransform(
    _mPelvis,
    0,
    ACTOR_RIG_DIMS.hipY + (params.pose.pelvisOffsetY ?? 0),
    0,
    params.pose.pelvis
  );
  _mPelvis.premultiply(mRoot);

  setLocalTransform(_mTorso, 0, ACTOR_RIG_DIMS.torsoOffsetY, 0, params.pose.torso);
  out.multiplyMatrices(_mPelvis, _mTorso);
  return out;
}

/**
 * Computes exact world coordinates of a shoulder, elbow, or palm (`handSocket`)
 * on a posed actor for precise multi-character contact IK.
 */
export function computeActorArmJointWorldPos(
  params: {
    actorPos: Vec3Tuple;
    actorYaw: number;
    pose: Pose;
  },
  side: 'L' | 'R',
  joint: 'shoulder' | 'elbow' | 'hand'
): Vec3Tuple {
  const s = side === 'L' ? -1 : 1;
  const mTorso = buildActorTorsoMatrix(params);

  const mSh = new THREE.Matrix4();
  const shRot = side === 'L' ? params.pose.shoulderL : params.pose.shoulderR;
  setLocalTransform(mSh, s * ACTOR_RIG_DIMS.shoulderX, ACTOR_RIG_DIMS.shoulderY, 0, shRot);
  mSh.premultiply(mTorso);
  if (joint === 'shoulder') {
    _vA.set(0, 0, 0).applyMatrix4(mSh);
    return [_vA.x, _vA.y, _vA.z];
  }

  const mEl = new THREE.Matrix4();
  const elRot = side === 'L' ? params.pose.elbowL : params.pose.elbowR;
  setLocalTransform(mEl, 0, -ACTOR_RIG_DIMS.upperArm, 0, elRot);
  mEl.premultiply(mSh);
  if (joint === 'elbow') {
    _vA.set(0, 0, 0).applyMatrix4(mEl);
    return [_vA.x, _vA.y, _vA.z];
  }

  const mWr = new THREE.Matrix4();
  const wrRot = side === 'L' ? params.pose.wristL : params.pose.wristR;
  setLocalTransform(mWr, 0, ACTOR_RIG_DIMS.wristOffsetY, 0, wrRot);
  mWr.premultiply(mEl);
  _vA.set(0, ACTOR_RIG_DIMS.handSocketY, ACTOR_RIG_DIMS.handSocketZ).applyMatrix4(mWr);
  return [_vA.x, _vA.y, _vA.z];
}

/**
 * Computes exact world coordinates of a posed actor's chest or shoulder anchor.
 */
export function computeActorTorsoPointWorldPos(
  params: { actorPos: Vec3Tuple; actorYaw: number; pose: Pose },
  localOffset: Vec3Tuple
): Vec3Tuple {
  const mTorso = buildActorTorsoMatrix(params);
  _vA.set(localOffset[0], localOffset[1], localOffset[2]).applyMatrix4(mTorso);
  return [_vA.x, _vA.y, _vA.z];
}

/**
 * Exact deterministic analytic 2-bone arm IK solver matched to `PersonRig` bone dimensions.
 * Returns XYZ Euler rotations `{ shoulder, elbow }` placing `handSocket` onto `targetWorld`.
 */
export function solveTwoBoneArmIk(params: {
  side: 'L' | 'R';
  actorPos: Vec3Tuple;
  actorYaw: number;
  pose: Pose;
  targetWorld: Vec3Tuple;
  poleLocalHint?: Vec3Tuple;
}): {
  shoulder: Vec3Tuple;
  elbow: Vec3Tuple;
  targetDist: number;
  maxReach: number;
} {
  const s = params.side === 'L' ? -1 : 1;
  const mTorso = buildActorTorsoMatrix({
    actorPos: params.actorPos,
    actorYaw: params.actorYaw,
    pose: params.pose,
  });
  _mTorsoInv.copy(mTorso).invert();

  _vTarget.set(params.targetWorld[0], params.targetWorld[1], params.targetWorld[2]).applyMatrix4(_mTorsoInv);
  const shLocalX = s * ACTOR_RIG_DIMS.shoulderX;
  const shLocalY = ACTOR_RIG_DIMS.shoulderY;
  _vA.set(_vTarget.x - shLocalX, _vTarget.y - shLocalY, _vTarget.z);

  const l1 = ACTOR_RIG_DIMS.upperArm;
  // Total elbow -> handSocket straight distance along bent forearm
  const l2 = Math.hypot(
    ACTOR_RIG_DIMS.wristOffsetY + ACTOR_RIG_DIMS.handSocketY,
    ACTOR_RIG_DIMS.handSocketZ
  );
  const rawDist = _vA.length();
  const minReach = Math.abs(l1 - l2) + 0.025;
  const maxReach = l1 + l2 - 0.006;
  const d = clamp(rawDist, minReach, maxReach);

  if (rawDist < 1e-5) {
    _vA.set(0, -1, 0.25);
  }
  const dirToTarget = _vA.clone().normalize();

  // Anatomical elbow pole hint (slightly outward, downward, and backward in torso frame)
  const hint = params.poleLocalHint ?? [s * 0.42, -0.58, -0.72];
  _vB.set(hint[0], hint[1], hint[2]);
  _vB.addScaledVector(dirToTarget, -_vB.dot(dirToTarget));
  if (_vB.lengthSq() < 1e-5) {
    _vB.set(s * 0.6, 0, -0.8);
    _vB.addScaledVector(dirToTarget, -_vB.dot(dirToTarget));
    if (_vB.lengthSq() < 1e-5) _vB.set(0, 0, -1);
  }
  const poleOrtho = _vB.normalize();

  const cosAlpha = clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const alpha = Math.acos(cosAlpha);

  const cosGamma = clamp((l1 * l1 + l2 * l2 - d * d) / (2 * l1 * l2), -1, 1);
  const gamma = Math.acos(cosGamma);
  // Negative X rotation bends forearm forward (+Z in shoulder local frame)
  const elbowFlex = -(Math.PI - gamma);

  const upperDir = _vC
    .copy(dirToTarget)
    .multiplyScalar(Math.cos(alpha))
    .addScaledVector(poleOrtho, Math.sin(alpha))
    .normalize();

  // Construct right-handed shoulder basis where -Y = upperDir and +Z faces bend side (-poleOrtho)
  _vY.copy(upperDir).negate();
  _vZ.copy(dirToTarget).addScaledVector(upperDir, -dirToTarget.dot(upperDir));
  if (_vZ.lengthSq() < 1e-6) {
    _vZ.copy(poleOrtho).negate();
  } else {
    _vZ.normalize();
  }
  _vX.crossVectors(_vY, _vZ).normalize();
  _vZ.crossVectors(_vX, _vY).normalize();

  _mBasis.makeBasis(_vX, _vY, _vZ);
  _euler.setFromRotationMatrix(_mBasis, 'XYZ');

  return {
    shoulder: [_euler.x, _euler.y, _euler.z],
    elbow: [elbowFlex, 0, 0],
    targetDist: rawDist,
    maxReach,
  };
}

export interface ObstacleFreeWalkSample {
  x: number;
  z: number;
  yaw: number;
  distanceTraveled: number;
  totalDistance: number;
  stridePhase: number;
  waypoints: [number, number][];
}

function chaikinSmoothWaypoints(pts: readonly [number, number][], iterations = 1): [number, number][] {
  let curr = pts.map((p): [number, number] => [p[0], p[1]]);
  if (curr.length <= 2) return curr;
  for (let it = 0; it < iterations; it++) {
    const next: [number, number][] = [curr[0]];
    for (let i = 0; i < curr.length - 1; i++) {
      const a = curr[i];
      const b = curr[i + 1];
      if (i > 0) {
        next.push([lerp(a[0], b[0], 0.25), lerp(a[1], b[1], 0.25)]);
      }
      if (i < curr.length - 2) {
        next.push([lerp(a[0], b[0], 0.75), lerp(a[1], b[1], 0.75)]);
      }
    }
    next.push(curr[curr.length - 1]);
    curr = next;
  }
  return curr;
}

/**
 * Deterministic obstacle-free locomotion sampler with distance-locked gait phase
 * (`stridePhase = (distanceTraveled / strideLen) * 2π`) to prevent ice-skating.
 */
export function sampleObstacleFreeWalk(
  startXZ: [number, number],
  goalXZ: [number, number],
  uRaw: number,
  obstacles: readonly ObstacleAabb[],
  opts: {
    bounds?: NavBounds;
    agentRadius?: number;
    strideLengthM?: number;
    phaseOffset?: number;
    fallbackYaw?: number;
  } = {}
): ObstacleFreeWalkSample {
  const u = clamp(uRaw, 0, 1);
  const rawWaypoints = planObstacleFreePath(
    startXZ,
    goalXZ,
    obstacles,
    opts.bounds ?? DEFAULT_SET_BOUNDS,
    opts.agentRadius ?? 0.24,
    0.24
  );
  const waypoints = chaikinSmoothWaypoints(rawWaypoints, 1);
  const strideLengthM = Math.max(0.45, opts.strideLengthM ?? 1.12);
  const phaseOffset = opts.phaseOffset ?? 0;

  if (waypoints.length <= 1) {
    return {
      x: waypoints[0]?.[0] ?? startXZ[0],
      z: waypoints[0]?.[1] ?? startXZ[1],
      yaw: opts.fallbackYaw ?? 0,
      distanceTraveled: 0,
      totalDistance: 0,
      stridePhase: phaseOffset,
      waypoints,
    };
  }

  const segLens: number[] = [];
  let totalDistance = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const d = Math.hypot(waypoints[i + 1][0] - waypoints[i][0], waypoints[i + 1][1] - waypoints[i][1]);
    segLens.push(d);
    totalDistance += d;
  }

  if (totalDistance < 1e-4) {
    return {
      x: waypoints[0][0],
      z: waypoints[0][1],
      yaw: opts.fallbackYaw ?? 0,
      distanceTraveled: 0,
      totalDistance: 0,
      stridePhase: phaseOffset,
      waypoints,
    };
  }

  const sampleAtDist = (distTarget: number): { x: number; z: number; yaw: number } => {
    let rem = clamp(distTarget, 0, totalDistance);
    for (let i = 0; i < segLens.length; i++) {
      const len = segLens[i];
      if (rem <= len || i === segLens.length - 1) {
        const lu = len > 1e-5 ? clamp(rem / len, 0, 1) : 0;
        const dx = waypoints[i + 1][0] - waypoints[i][0];
        const dz = waypoints[i + 1][1] - waypoints[i][1];
        return {
          x: waypoints[i][0] + dx * lu,
          z: waypoints[i][1] + dz * lu,
          yaw: Math.hypot(dx, dz) > 1e-4 ? Math.atan2(dx, dz) : (opts.fallbackYaw ?? 0),
        };
      }
      rem -= len;
    }
    const last = waypoints[waypoints.length - 1];
    return { x: last[0], z: last[1], yaw: opts.fallbackYaw ?? 0 };
  };

  const distanceTraveled = u * totalDistance;
  const pt = sampleAtDist(distanceTraveled);

  // Smooth corner yaw via short chord around distanceTraveled
  const lookAhead = Math.min(totalDistance * 0.2, 0.22);
  const pBack = sampleAtDist(Math.max(0, distanceTraveled - lookAhead * 0.5));
  const pFwd = sampleAtDist(Math.min(totalDistance, distanceTraveled + lookAhead * 0.5));
  const cdx = pFwd.x - pBack.x;
  const cdz = pFwd.z - pBack.z;
  const yaw = Math.hypot(cdx, cdz) > 1e-4 ? Math.atan2(cdx, cdz) : pt.yaw;

  const stridePhase = phaseOffset + (distanceTraveled / strideLengthM) * Math.PI * 2;
  return {
    x: pt.x,
    z: pt.z,
    yaw,
    distanceTraveled,
    totalDistance,
    stridePhase,
    waypoints,
  };
}

export interface ParlorActionActorState {
  visible: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pose: Pose;
  heldProp?: 'bottle' | null;
  bloodVisible?: boolean;
}

export interface ParlorMistreatmentActionResult {
  narrator: ParlorActionActorState;
  wife: ParlorActionActorState;
  pluto: CatState;
  parlorActionImpact: number; // 0..1 table & dust impact pulse
  parlorBottleDropped: boolean;
  bottleDropElapsed: number;
  bottleDropStartPos: Vec3Tuple;
  bottleDropRestPos: Vec3Tuple;
  actionDustPos: Vec3Tuple | null;
}

function addIdleBreathing(pose: Pose, t: number, phaseOffset = 0, amp = 0.028): Pose {
  const breath = Math.sin(t * 2.2 + phaseOffset) * amp;
  const headMicro = Math.sin(t * 1.15 + phaseOffset) * (amp * 1.2);
  return {
    ...pose,
    torso: [
      (pose.torso?.[0] ?? 0) + breath,
      pose.torso?.[1] ?? 0,
      pose.torso?.[2] ?? 0,
    ],
    head: [
      (pose.head?.[0] ?? 0) + breath * 0.4,
      (pose.head?.[1] ?? 0) + headMicro,
      pose.head?.[2] ?? 0,
    ],
  };
}

/**
 * Coupled 4-phase physical mistreatment action choreography for Parlor (`s05`):
 *   0.00..0.28 : Drunken obstacle-free stalking & cornering of Wife
 *   0.28..0.52 : Left-hand 2-bone IK grab onto Wife's shoulder/arm while Wife resists/twists
 *   0.52..0.76 : Violent shove throwing Wife back/down beside hearth/sideTable, dropping gin bottle & jarring sideTable
 *   0.76..1.00 : Wife trembling on knees/floor looking up; Narrator looming aggressively
 */
export function evaluateParlorMistreatmentAction(
  uRaw: number,
  t: number,
  isVertical: boolean
): ParlorMistreatmentActionResult {
  const u = clamp(uRaw, 0, 1);
  const obstacles = SET_OBSTACLES.parlor;

  // Stage anchors tuned for wide 16:9 parlor vs depth-layered 9:16 corridor
  const nStart: [number, number] = isVertical ? [-0.54, 0.52] : [-0.92, 0.46];
  const nStalkGoal: [number, number] = isVertical ? [-0.04, -0.34] : [0.58, -0.52];
  const nLungeGoal: [number, number] = isVertical ? [0.10, -0.52] : [0.84, -0.70];
  const nLoomGoal: [number, number] = isVertical ? [0.16, -0.66] : [1.18, -0.86];

  const wStart: [number, number] = isVertical ? [0.34, -0.66] : [1.05, -0.58];
  const wCornerGoal: [number, number] = isVertical ? [0.42, -0.98] : [1.44, -0.94];
  const wShovedGoal: [number, number] = isVertical ? [0.64, -1.42] : [2.14, -1.24];

  const stalkU = smoothstep(0.0, 0.28, u);
  const grabInU = smoothstep(0.26, 0.34, u);
  const grabOutU = 1 - smoothstep(0.50, 0.56, u);
  const grabWeight = grabInU * grabOutU;
  const shovePrepU = smoothstep(0.46, 0.52, u) * (1 - smoothstep(0.52, 0.57, u));
  const shoveThrustU = smoothstep(0.52, 0.58, u) * (1 - smoothstep(0.64, 0.78, u));
  const shoveStepU = smoothstep(0.52, 0.64, u);
  const loomStepU = smoothstep(0.74, 0.96, u);

  // 1. Narrator locomotion (strictly path-planned & distance-locked)
  let nx: number;
  let nz: number;
  let nyaw: number;
  let nBasePose: Pose;

  const drunkenWobble = Math.sin(t * 2.6) * 0.032 * (1 - smoothstep(0.45, 0.7, u));
  if (u < 0.28) {
    const walk = sampleObstacleFreeWalk(nStart, nStalkGoal, stalkU, obstacles, {
      strideLengthM: 1.04,
      phaseOffset: 0.4,
    });
    nx = walk.x + drunkenWobble;
    nz = walk.z;
    const targetYaw = Math.atan2(wCornerGoal[0] - nx, wCornerGoal[1] - nz);
    nyaw = lerpAngle(walk.yaw, targetYaw, smoothstep(0.18, 0.28, u));
    const stopBlend = smoothstep(0.22, 0.28, u);
    const stalkWalk = mixPose(walkPose(walk.stridePhase, { amp: 0.34, lean: 0.12, carry: true }), DRINKING, 0.38);
    nBasePose = mixPose(stalkWalk, { ...DRINKING, torso: [0.1, -0.05, 0] }, stopBlend);
  } else if (u < 0.52) {
    const stepWalk = sampleObstacleFreeWalk(nStalkGoal, nLungeGoal, smoothstep(0.28, 0.38, u), obstacles, {
      strideLengthM: 0.95,
      phaseOffset: 2.1,
    });
    nx = stepWalk.x + drunkenWobble * 0.4;
    nz = stepWalk.z;
    const faceW = Math.atan2(wCornerGoal[0] - nx, wCornerGoal[1] - nz);
    nyaw = faceW;
    const lungeHipBend = grabWeight * 0.18;
    nBasePose = {
      ...DRINKING,
      torso: [0.22 + grabWeight * 0.08, -0.16, 0.04 * Math.sin(t * 8.0) * grabWeight],
      head: [0.06, 0.08, 0],
      hipL: [-lungeHipBend, 0, 0.04],
      hipR: [lungeHipBend * 0.6, 0, -0.04],
      kneeL: [0.14 + lungeHipBend * 1.4, 0, 0],
      kneeR: [0.12, 0, 0],
    };
  } else if (u < 0.76) {
    const lunge = sampleObstacleFreeWalk(nLungeGoal, nLoomGoal, shoveStepU * 0.55, obstacles, {
      strideLengthM: 1.0,
      phaseOffset: 4.0,
    });
    nx = lunge.x;
    nz = lunge.z;
    nyaw = Math.atan2(wShovedGoal[0] - nx, wShovedGoal[1] - nz);
    nBasePose = mixPose(
      STAND,
      SHOVE_THRUST,
      clamp(shoveThrustU + (1 - smoothstep(0.62, 0.76, u)) * 0.45, 0, 1)
    );
  } else {
    const loom = sampleObstacleFreeWalk(
      [lerp(nLungeGoal[0], nLoomGoal[0], 0.55), lerp(nLungeGoal[1], nLoomGoal[1], 0.55)],
      nLoomGoal,
      loomStepU,
      obstacles,
      { strideLengthM: 1.0, phaseOffset: 5.2 }
    );
    nx = loom.x;
    nz = loom.z;
    nyaw = Math.atan2(wShovedGoal[0] - nx, wShovedGoal[1] - nz);
    const walkFinish = 1 - smoothstep(0.84, 0.96, u);
    const loomPose = {
      ...STAND,
      torso: [0.16, -0.06, 0] as Vec3Tuple,
      head: [0.28, 0, 0] as Vec3Tuple,
      shoulderL: [-0.28, 0.08, -0.16] as Vec3Tuple,
      elbowL: [-0.62, 0, 0] as Vec3Tuple,
      shoulderR: [-0.32, -0.08, 0.16] as Vec3Tuple,
      elbowR: [-0.68, 0, 0] as Vec3Tuple,
    };
    nBasePose = mixPose(loomPose, walkPose(loom.stridePhase, { lean: 0.16 }), walkFinish * 0.55);
  }

  if (shovePrepU > 0.01) {
    nBasePose = mixPose(nBasePose, SHOVE_WINDUP, shovePrepU * 0.85);
  }

  // 2. Wife locomotion & collapse
  let wx: number;
  let wz: number;
  let wyaw: number;
  let wBasePose: Pose;

  if (u < 0.28) {
    const retreatWalk = sampleObstacleFreeWalk(wStart, wCornerGoal, smoothstep(0.06, 0.28, u), obstacles, {
      strideLengthM: 0.92,
      phaseOffset: 1.2,
    });
    wx = retreatWalk.x;
    wz = retreatWalk.z;
    // Wife walks nervously backward/sideways while keeping eyes on Narrator
    wyaw = Math.atan2(nx - wx, nz - wz);
    const moveMix = smoothstep(0.06, 0.14, u) * (1 - smoothstep(0.24, 0.28, u));
    wBasePose = mixPose(
      SHIELD_DEFENSE,
      walkPose(retreatWalk.stridePhase, { amp: 0.26, armAmp: 0.2, lean: -0.06 }),
      moveMix * 0.65
    );
  } else if (u < 0.52) {
    // Struggling and twisting while grabbed
    const tug = Math.sin(t * 9.5) * 0.032 * grabWeight;
    wx = wCornerGoal[0] + tug;
    wz = wCornerGoal[1] - tug * 0.5;
    wyaw = Math.atan2(nx - wx, nz - wz) + Math.sin(t * 7.0) * 0.12 * grabWeight;
    wBasePose = {
      ...SHIELD_DEFENSE,
      torso: [-0.14, 0.24 * Math.sin(t * 4.5 + 0.6) * grabWeight, 0.07],
      head: [-0.1, -0.18, 0.08],
    };
  } else if (u < 0.76) {
    const thrownU = smoothstep(0.53, 0.69, u);
    const collapseU = smoothstep(0.58, 0.76, u);
    const stumbleWalk = sampleObstacleFreeWalk(wCornerGoal, wShovedGoal, thrownU, obstacles, {
      strideLengthM: 0.85,
      phaseOffset: 3.1,
    });
    wx = stumbleWalk.x;
    wz = stumbleWalk.z;
    wyaw = Math.atan2(nx - wx, nz - wz);
    const stumbleToKneel = mixPose(STUMBLE_BACK, KNEEL_COLLAPSE, collapseU);
    // Lower pelvis smoothly toward rug as she drops onto her side at end of phase 3
    const floorDropU = smoothstep(0.68, 0.76, u);
    wBasePose = mixPose(stumbleToKneel, {
      ...KNEEL_COLLAPSE,
      torso: [0.38, -0.22, -0.18],
      head: [-0.26, 0.24, 0.12],
      shoulderL: [-0.72, 0.18, -0.32],
      elbowL: [-1.15, 0, 0],
      shoulderR: [-0.42, -0.14, 0.38],
      elbowR: [-0.95, 0, 0],
    }, floorDropU);
  } else {
    wx = wShovedGoal[0];
    wz = wShovedGoal[1];
    wyaw = Math.atan2(nx - wx, nz - wz);
    const tremble = Math.sin(t * 14.0) * 0.028;
    const lookUpU = smoothstep(0.76, 0.88, u);
    wBasePose = mixPose(
      {
        ...KNEEL_COLLAPSE,
        torso: [0.38 + tremble, -0.22, -0.16],
        head: [-0.32, 0.22, 0.12 + tremble],
        shoulderL: [-0.88, 0.24, -0.28],
        elbowL: [-1.28, 0, 0],
        shoulderR: [-0.55, -0.12, 0.35],
        elbowR: [-1.05, 0, 0],
      },
      {
        ...KNEEL_COLLAPSE,
        pelvis: [0.28, 0.12, -0.14],
        torso: [0.28 + tremble, -0.26, 0.14],
        head: [-0.34, 0.3, 0.16],
        shoulderL: [-1.05, 0.26, -0.22],
        elbowL: [-1.25, 0, 0],
        shoulderR: [-0.52, -0.22, 0.45],
        elbowR: [-0.85, 0, 0],
        hipL: [-0.62, 0, 0.08],
        kneeL: [2.02, 0, 0],
        ankleL: [-1.15, 0, 0],
        hipR: [-0.48, 0, -0.08],
        kneeR: [1.92, 0, 0],
        ankleR: [-1.12, 0, 0],
      },
      lookUpU * 0.6
    );
  }

  // Ground both legs cleanly onto floorboards BEFORE computing world shoulder/chest IK targets
  const nGrounded = groundPoseToFloor(nBasePose, 0);
  const wGrounded = groundPoseToFloor(wBasePose, 0);

  // 3. Coupled Two-Bone Arm IK during Grab & Shove (0.26..0.64)
  if (grabWeight > 0.02 || shoveThrustU > 0.02) {
    const wifeShoulderWorld = computeActorArmJointWorldPos(
      { actorPos: [wx, 0, wz], actorYaw: wyaw, pose: wGrounded },
      'R',
      'shoulder'
    );
    // Narrator's LEFT hand locks onto Wife's right shoulder / upper arm
    const ikGrab = solveTwoBoneArmIk({
      side: 'L',
      actorPos: [nx, 0, nz],
      actorYaw: nyaw,
      pose: nGrounded,
      targetWorld: [
        wifeShoulderWorld[0],
        wifeShoulderWorld[1] - 0.04,
        wifeShoulderWorld[2],
      ],
    });
    const ikWeight = clamp(Math.max(grabWeight, shoveThrustU * 0.72), 0, 1);
    nGrounded.shoulderL = [
      lerp(nGrounded.shoulderL?.[0] ?? 0, ikGrab.shoulder[0], ikWeight),
      lerp(nGrounded.shoulderL?.[1] ?? 0, ikGrab.shoulder[1], ikWeight),
      lerp(nGrounded.shoulderL?.[2] ?? 0, ikGrab.shoulder[2], ikWeight),
    ];
    nGrounded.elbowL = [
      lerp(nGrounded.elbowL?.[0] ?? -0.2, ikGrab.elbow[0], ikWeight),
      0,
      0,
    ];
    nGrounded.ikArmLock = ikWeight > 0.25;

    // Wife pushes against Narrator's chest with her right hand while shielding face with left
    const narratorChestWorld = computeActorTorsoPointWorldPos(
      { actorPos: [nx, 0, nz], actorYaw: nyaw, pose: nGrounded },
      [0.06, 0.30, 0.14]
    );
    const wifePushIk = solveTwoBoneArmIk({
      side: 'R',
      actorPos: [wx, 0, wz],
      actorYaw: wyaw,
      pose: wGrounded,
      targetWorld: narratorChestWorld,
    });
    if (grabWeight > 0.02) {
      wGrounded.shoulderR = [
        lerp(wGrounded.shoulderR?.[0] ?? 0, wifePushIk.shoulder[0], grabWeight),
        lerp(wGrounded.shoulderR?.[1] ?? 0, wifePushIk.shoulder[1], grabWeight),
        lerp(wGrounded.shoulderR?.[2] ?? 0, wifePushIk.shoulder[2], grabWeight),
      ];
      wGrounded.elbowR = [
        lerp(wGrounded.elbowR?.[0] ?? -0.4, wifePushIk.elbow[0], grabWeight),
        0,
        0,
      ];
      wGrounded.ikArmLock = grabWeight > 0.25;
    }
  }

  // 4. Dropped bottle physics & SideTable / Floor Impact timing (u >= 0.55)
  const bottleDropU = 0.55;
  const parlorBottleDropped = u >= bottleDropU;
  const bottleDropElapsed = parlorBottleDropped ? (u - bottleDropU) * 12.5 : 0;
  const bottleDropStartPos = computeActorArmJointWorldPos(
    { actorPos: [nx, 0, nz], actorYaw: nyaw, pose: nGrounded },
    'R',
    'hand'
  );
  const bottleDropRestPos: Vec3Tuple = isVertical ? [0.18, 0.052, -0.78] : [1.42, 0.052, -0.54];

  // Impact envelope peaks right when Wife collides toward sideTable / floor (u = 0.57..0.72)
  const impactWindow = u >= 0.56 && u <= 0.84;
  const impactAge = Math.max(0, (u - 0.56) * 12.5);
  const parlorActionImpact = impactWindow ? clamp(Math.exp(-impactAge * 1.45) * smoothstep(0.555, 0.58, u), 0, 1) : 0;
  const actionDustPos: Vec3Tuple | null = parlorActionImpact > 0.04 ? [wx, 0.08, wz] : null;

  // Pluto bolts frightened across the parlor away from the violence
  const plutoBolt = smoothstep(0.18, 0.85, u);
  const plutoStart: [number, number] = isVertical ? [-0.08, 0.72] : [-0.15, 0.72];
  const plutoGoal: [number, number] = isVertical ? [-0.72, -0.58] : [-1.65, -0.45];
  const plutoWalk = sampleObstacleFreeWalk(plutoStart, plutoGoal, plutoBolt, obstacles, {
    agentRadius: 0.16,
    strideLengthM: 0.45,
    phaseOffset: 0.6,
  });

  return {
    narrator: {
      visible: true,
      x: nx,
      y: 0,
      z: nz,
      yaw: nyaw,
      pose: addIdleBreathing(nGrounded, t, 0.4, 0.025),
      heldProp: u < bottleDropU ? 'bottle' : null,
    },
    wife: {
      visible: true,
      x: wx,
      y: 0,
      z: wz,
      yaw: wyaw,
      pose: addIdleBreathing(wGrounded, t, 1.8, 0.022),
      bloodVisible: false,
    },
    pluto: {
      visible: true,
      x: plutoWalk.x,
      y: 0,
      z: plutoWalk.z,
      yaw: plutoWalk.yaw,
      walkPhase: plutoBolt > 0.02 && plutoBolt < 0.98 ? plutoWalk.stridePhase * 1.6 : 0,
      tailWag: t * 5.2,
      crouched: 0.45 + 0.35 * smoothstep(0.4, 0.7, u),
      missingRightEye: false,
      gallowsClarity: 0,
    },
    parlorActionImpact,
    parlorBottleDropped,
    bottleDropElapsed,
    bottleDropStartPos,
    bottleDropRestPos,
    actionDustPos,
  };
}
