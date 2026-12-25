import * as THREE from 'three';
import type { PersonRig } from '../diorama/peopleModelStreet';
import type { Pose, Vec3Tuple } from '../diorama/poses';
import type {
  ActorBehaviorDirective,
  ActorEmotion,
  ModelCapabilityReport,
} from './types';
import {
  type DialogueSpeechSample,
  evaluateFiveStageChoreography,
  evaluateListenerReaction,
} from './dialogueAndChoreography';

export const ALL_ACTOR_EMOTIONS: ActorEmotion[] = [
  'ira',
  'miedo',
  'tristeza',
  'alegria',
  'sorpresa',
  'desconfianza',
  'tension',
  'determinacion',
  'desesperacion',
];

/**
 * Standard Mixamo bone -> Diorama joint retarget table for external rigged GLTF/FBX characters.
 */
export const MIXAMO_BONE_RETARGET_MAP: Record<string, string> = {
  mixamorigHips: 'pelvis',
  mixamorigSpine1: 'torso',
  mixamorigHead: 'head',
  mixamorigLeftArm: 'shoulderL',
  mixamorigRightArm: 'shoulderR',
  mixamorigLeftForeArm: 'elbowL',
  mixamorigRightForeArm: 'elbowR',
  mixamorigLeftHand: 'wristL',
  mixamorigRightHand: 'wristR',
  mixamorigLeftUpLeg: 'hipL',
  mixamorigRightUpLeg: 'hipR',
  mixamorigLeftLeg: 'kneeL',
  mixamorigRightLeg: 'kneeR',
};

interface EmotionPoseProfile {
  torso: Vec3Tuple;
  head: Vec3Tuple;
  browL: Vec3Tuple;
  browR: Vec3Tuple;
  jaw: Vec3Tuple;
  shoulderL: Vec3Tuple;
  shoulderR: Vec3Tuple;
  elbowL: Vec3Tuple;
  elbowR: Vec3Tuple;
  breathSpeed: number;
  breathAmp: number;
  headTremorAmp: number;
}

const EMOTION_PROFILES: Record<ActorEmotion, EmotionPoseProfile> = {
  ira: {
    torso: [0.14, 0.06, 0],
    head: [0.1, -0.05, 0],
    browL: [0, 0, -0.26],
    browR: [0, 0, 0.26],
    jaw: [0.06, 0, 0],
    shoulderL: [-0.28, 0.14, -0.18],
    shoulderR: [-0.36, -0.14, 0.18],
    elbowL: [-0.62, 0, 0],
    elbowR: [-0.68, 0, 0],
    breathSpeed: 4.8,
    breathAmp: 0.045,
    headTremorAmp: 0.018,
  },
  miedo: {
    torso: [-0.16, 0.04, 0.03],
    head: [-0.14, -0.06, 0.04],
    browL: [0, 0, 0.24],
    browR: [0, 0, -0.24],
    jaw: [0.11, 0, 0],
    shoulderL: [-0.52, 0.2, -0.28],
    shoulderR: [-0.56, -0.2, 0.28],
    elbowL: [-0.92, 0, 0],
    elbowR: [-0.95, 0, 0],
    breathSpeed: 6.2,
    breathAmp: 0.05,
    headTremorAmp: 0.025,
  },
  tristeza: {
    torso: [0.18, 0, 0],
    head: [0.24, 0.04, 0.06],
    browL: [0, 0, 0.18],
    browR: [0, 0, -0.18],
    jaw: [0.02, 0, 0],
    shoulderL: [0.08, 0, -0.06],
    shoulderR: [0.08, 0, 0.06],
    elbowL: [-0.24, 0, 0],
    elbowR: [-0.24, 0, 0],
    breathSpeed: 1.6,
    breathAmp: 0.032,
    headTremorAmp: 0.006,
  },
  alegria: {
    torso: [-0.04, 0, 0],
    head: [-0.06, 0.04, -0.03],
    browL: [0, 0, 0.1],
    browR: [0, 0, -0.1],
    jaw: [0.04, 0, 0],
    shoulderL: [-0.14, 0.08, -0.16],
    shoulderR: [-0.18, -0.08, 0.16],
    elbowL: [-0.36, 0, 0],
    elbowR: [-0.4, 0, 0],
    breathSpeed: 2.3,
    breathAmp: 0.025,
    headTremorAmp: 0.005,
  },
  sorpresa: {
    torso: [-0.12, 0, 0],
    head: [-0.12, 0, 0],
    browL: [0, 0, 0.3],
    browR: [0, 0, -0.3],
    jaw: [0.15, 0, 0],
    shoulderL: [-0.38, 0.15, -0.25],
    shoulderR: [-0.38, -0.15, 0.25],
    elbowL: [-0.72, 0, 0],
    elbowR: [-0.72, 0, 0],
    breathSpeed: 4.1,
    breathAmp: 0.04,
    headTremorAmp: 0.01,
  },
  desconfianza: {
    torso: [-0.05, -0.12, 0],
    head: [0.05, 0.16, -0.08],
    browL: [0, 0, -0.18],
    browR: [0, 0, 0.06],
    jaw: [0, 0, 0],
    shoulderL: [-0.22, -0.15, -0.14],
    shoulderR: [-0.24, 0.12, 0.14],
    elbowL: [-0.62, 0, 0],
    elbowR: [-0.58, 0, 0],
    breathSpeed: 2.4,
    breathAmp: 0.022,
    headTremorAmp: 0.004,
  },
  tension: {
    torso: [0.08, -0.05, 0],
    head: [0.06, 0.06, 0],
    browL: [0, 0, -0.16],
    browR: [0, 0, 0.16],
    jaw: [0.01, 0, 0],
    shoulderL: [-0.18, 0.06, -0.14],
    shoulderR: [-0.2, -0.06, 0.14],
    elbowL: [-0.48, 0, 0],
    elbowR: [-0.52, 0, 0],
    breathSpeed: 3.6,
    breathAmp: 0.036,
    headTremorAmp: 0.012,
  },
  determinacion: {
    torso: [0.06, 0.04, 0],
    head: [-0.04, 0, 0],
    browL: [0, 0, -0.14],
    browR: [0, 0, 0.14],
    jaw: [0, 0, 0],
    shoulderL: [-0.12, 0.06, -0.12],
    shoulderR: [-0.22, -0.06, 0.14],
    elbowL: [-0.36, 0, 0],
    elbowR: [-0.48, 0, 0],
    breathSpeed: 2.1,
    breathAmp: 0.024,
    headTremorAmp: 0.003,
  },
  desesperacion: {
    torso: [0.22, 0.05, 0.04],
    head: [-0.18, -0.06, 0.08],
    browL: [0, 0, 0.25],
    browR: [0, 0, -0.25],
    jaw: [0.12, 0, 0],
    shoulderL: [-0.68, 0.18, -0.22],
    shoulderR: [-0.72, -0.18, 0.22],
    elbowL: [-0.88, 0, 0],
    elbowR: [-0.92, 0, 0],
    breathSpeed: 5.5,
    breathAmp: 0.052,
    headTremorAmp: 0.028,
  },
};

/**
 * Inspects real 3D model capabilities without fabricating nonexistent skeletons or morph targets.
 */
export function inspectObject3DCapabilities(id: string, root: THREE.Object3D): ModelCapabilityReport {
  const skeletonBones = new Set<string>();
  const morphTargets = new Set<string>();
  const jointNames = new Set<string>();
  let partCount = 0;

  root.traverse((obj) => {
    if ((obj as THREE.Mesh).isMesh) {
      partCount++;
      const mesh = obj as THREE.Mesh;
      if (mesh.morphTargetDictionary) {
        for (const k of Object.keys(mesh.morphTargetDictionary)) {
          morphTargets.add(k);
        }
      }
      const skinned = obj as THREE.SkinnedMesh;
      if (skinned.isSkinnedMesh && skinned.skeleton) {
        for (const bone of skinned.skeleton.bones) {
          skeletonBones.add(bone.name);
        }
      }
    }
    if (obj.name) {
      jointNames.add(obj.name);
    }
  });

  const boneList = Array.from(skeletonBones);
  const supportsMixamoRetarget = boneList.some((b) => b.startsWith('mixamorig'));

  return {
    id,
    hasSkeleton: boneList.length > 0,
    skeletonBoneCount: boneList.length,
    skeletonBoneNames: boneList,
    hasMorphTargets: morphTargets.size > 0,
    morphTargetNames: Array.from(morphTargets),
    jointCount: jointNames.size,
    jointNames: Array.from(jointNames),
    availableClips: ALL_ACTOR_EMOTIONS.map((e) => `act_${e}`),
    supportsMixamoRetarget,
    hasArticulatedJaw: jointNames.has('jaw'),
    hasArticulatedBrows: jointNames.has('browL') && jointNames.has('browR'),
    partCount,
  };
}

export function inspectPersonCapabilities(id: string, rig: PersonRig): ModelCapabilityReport {
  const base = inspectObject3DCapabilities(id, rig.group);
  const explicitJoints = Object.keys(rig.joints).filter((k) => Boolean(rig.joints[k]));
  const jointSet = new Set([...base.jointNames, ...explicitJoints]);
  return {
    ...base,
    jointCount: jointSet.size,
    jointNames: Array.from(jointSet),
    hasArticulatedJaw: Boolean(rig.joints.jaw),
    hasArticulatedBrows: Boolean(rig.joints.browL && rig.joints.browR),
  };
}

function buildEmotionClip(emotion: ActorEmotion): THREE.AnimationClip {
  const prof = EMOTION_PROFILES[emotion];
  const dur = 2.4;
  const times = [0, 0.8, 1.6, 2.4];

  const makeQuatTrack = (jointName: string, base: Vec3Tuple, pulse: Vec3Tuple) => {
    const q0 = new THREE.Quaternion().setFromEuler(new THREE.Euler(base[0], base[1], base[2]));
    const q1 = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(base[0] + pulse[0], base[1] + pulse[1], base[2] + pulse[2])
    );
    const q2 = new THREE.Quaternion().setFromEuler(
      new THREE.Euler(base[0] - pulse[0] * 0.4, base[1] - pulse[1] * 0.4, base[2] - pulse[2] * 0.4)
    );
    const values = [
      q0.x, q0.y, q0.z, q0.w,
      q1.x, q1.y, q1.z, q1.w,
      q2.x, q2.y, q2.z, q2.w,
      q0.x, q0.y, q0.z, q0.w,
    ];
    return new THREE.QuaternionKeyframeTrack(`${jointName}.quaternion`, times, values);
  };

  const tracks: THREE.KeyframeTrack[] = [
    makeQuatTrack('torso', prof.torso, [prof.breathAmp, 0.02, 0.01]),
    makeQuatTrack('head', prof.head, [prof.headTremorAmp, prof.headTremorAmp * 1.4, prof.headTremorAmp]),
    makeQuatTrack('browL', prof.browL, [0, 0, 0.03]),
    makeQuatTrack('browR', prof.browR, [0, 0, -0.03]),
    makeQuatTrack('jaw', prof.jaw, [0.02, 0, 0]),
    makeQuatTrack('shoulderL', prof.shoulderL, [0.05, 0.02, -0.02]),
    makeQuatTrack('shoulderR', prof.shoulderR, [0.06, -0.02, 0.02]),
    makeQuatTrack('elbowL', prof.elbowL, [0.05, 0, 0]),
    makeQuatTrack('elbowR', prof.elbowR, [0.06, 0, 0]),
  ];

  return new THREE.AnimationClip(`act_${emotion}`, dur, tracks);
}

/**
 * Computes anatomical head yaw/pitch offset so an actor turns eyes & head smoothly
 * toward a world-space point (interlocutor, prop, or camera) without breaking neck limits.
 */
export function computeGazeHeadOffset(
  actorPos: [number, number, number],
  actorYaw: number,
  targetPos: [number, number, number]
): { yawOffset: number; pitchOffset: number } {
  const dx = targetPos[0] - actorPos[0];
  const dy = targetPos[1] - (actorPos[1] + 1.54);
  const dz = targetPos[2] - actorPos[2];
  const distXZ = Math.hypot(dx, dz);
  if (distXZ < 0.05) return { yawOffset: 0, pitchOffset: 0 };

  const worldYaw = Math.atan2(dx, dz);
  let relYaw = worldYaw - actorYaw;
  while (relYaw > Math.PI) relYaw -= Math.PI * 2;
  while (relYaw < -Math.PI) relYaw += Math.PI * 2;

  const pitch = -Math.atan2(dy, distXZ);
  return {
    yawOffset: Math.max(-0.58, Math.min(0.58, relYaw * 0.72)),
    pitchOffset: Math.max(-0.34, Math.min(0.34, pitch * 0.65)),
  };
}

/**
 * Drives real articulated Diorama joints via Three.js AnimationMixer + procedural clips,
 * layered cleanly with base blocking poses, dialogue lip/jaw sync, gesticulation, gaze, and 5-stage choreography.
 */
export class ActorPerformanceEngine {
  readonly id: string;
  readonly rig: PersonRig;
  readonly capabilities: ModelCapabilityReport;
  readonly mixer: THREE.AnimationMixer;
  private readonly mixerRoot: THREE.Group;
  private readonly proxyJoints: Record<string, THREE.Group> = {};
  private readonly actions = new Map<ActorEmotion, THREE.AnimationAction>();

  constructor(id: string, rig: PersonRig) {
    this.id = id;
    this.rig = rig;
    this.capabilities = inspectPersonCapabilities(id, rig);

    // Lightweight proxy hierarchy matching joint names so AnimationMixer evaluates
    // deterministically and blends cleanly atop TimelineFrameState blocking poses.
    this.mixerRoot = new THREE.Group();
    this.mixerRoot.name = `${id}_perf_mixer_root`;
    for (const jName of [
      'pelvis',
      'torso',
      'head',
      'browL',
      'browR',
      'jaw',
      'shoulderL',
      'shoulderR',
      'elbowL',
      'elbowR',
      'wristL',
      'wristR',
    ]) {
      const g = new THREE.Group();
      g.name = jName;
      this.mixerRoot.add(g);
      this.proxyJoints[jName] = g;
    }

    this.mixer = new THREE.AnimationMixer(this.mixerRoot);
    for (const emotion of ALL_ACTOR_EMOTIONS) {
      const clip = buildEmotionClip(emotion);
      const action = this.mixer.clipAction(clip);
      action.enabled = true;
      action.play();
      action.setEffectiveWeight(emotion === 'tension' ? 1 : 0);
      this.actions.set(emotion, action);
    }
  }

  /**
   * Evaluates deterministic acting pose for timestamp t, combining:
   * - Three.js AnimationMixer emotion clip deltas
   * - Gaze tracking toward interlocutor/object
   * - Dialogue clause jaw & gesture emphasis
   * - Listener reactions
   * - 5-stage action choreography
   */
  evaluateAt(params: {
    t: number;
    beatU: number;
    basePose: Pose;
    behavior: ActorBehaviorDirective;
    actorPos: [number, number, number];
    actorYaw: number;
    gazeTargetPos?: [number, number, number] | null;
    speechSample: DialogueSpeechSample;
    blendWeight?: number;
  }): Pose {
    const {
      t,
      beatU,
      basePose,
      behavior,
      actorPos,
      actorYaw,
      gazeTargetPos,
      speechSample,
      blendWeight = 0.68,
    } = params;

    for (const [emo, act] of this.actions.entries()) {
      act.setEffectiveWeight(emo === behavior.emotion ? 1 : 0);
    }
    const localTime = (t % 2.4 + 2.4) % 2.4;
    this.mixer.setTime(localTime);

    const k = Math.max(0.15, Math.min(1, behavior.emotionIntensity)) * blendWeight;
    const readEuler = (name: string): Vec3Tuple => {
      const e = new THREE.Euler().setFromQuaternion(this.proxyJoints[name].quaternion);
      return [e.x * k, e.y * k, e.z * k];
    };

    const addTuple = (a: Vec3Tuple | undefined, b: Vec3Tuple, w = 1): Vec3Tuple => [
      (a?.[0] ?? 0) + b[0] * w,
      (a?.[1] ?? 0) + b[1] * w,
      (a?.[2] ?? 0) + b[2] * w,
    ];

    const emoTorso = readEuler('torso');
    const emoHead = readEuler('head');
    const emoBrowL = readEuler('browL');
    const emoBrowR = readEuler('browR');
    const emoJaw = readEuler('jaw');
    const emoShL = readEuler('shoulderL');
    const emoShR = readEuler('shoulderR');
    const emoElL = readEuler('elbowL');
    const emoElR = readEuler('elbowR');

    // Gaze tracking
    let gazeYaw = 0;
    let gazePitch = 0;
    if (gazeTargetPos) {
      const gaze = computeGazeHeadOffset(actorPos, actorYaw, gazeTargetPos);
      gazeYaw = gaze.yawOffset;
      gazePitch = gaze.pitchOffset;
    }

    // Gesture & speech modulation
    let gestShL: Vec3Tuple = [0, 0, 0];
    let gestShR: Vec3Tuple = [0, 0, 0];
    let gestElL: Vec3Tuple = [0, 0, 0];
    let gestElR: Vec3Tuple = [0, 0, 0];
    let gestTorso: Vec3Tuple = [0, 0, 0];
    let gestHead: Vec3Tuple = [0, 0, 0];

    const gp = speechSample.isSpeaking
      ? speechSample.gesturePulse
      : 0.45 + 0.25 * Math.sin(t * 2.4);

    if (behavior.gestureKind === 'conversational') {
      gestShR = [-0.28 * gp, 0.08 * gp, 0.08];
      gestElR = [-0.45 * gp, 0, 0];
      gestShL = [-0.14 * gp, -0.04, -0.06];
      gestElL = [-0.28 * gp, 0, 0];
    } else if (behavior.gestureKind === 'plead') {
      gestShL = [-0.45 * gp, 0.14, -0.14];
      gestShR = [-0.45 * gp, -0.14, 0.14];
      gestElL = [-0.48 * gp, 0, 0];
      gestElR = [-0.48 * gp, 0, 0];
      gestTorso = [0.08, 0, 0];
    } else if (behavior.gestureKind === 'accuse' || behavior.gestureKind === 'point') {
      gestShR = [-0.72 * gp, -0.08, 0.08];
      gestElR = [-0.18, 0, 0];
      gestTorso = [0.1, -0.08, 0];
    } else if (behavior.gestureKind === 'recoil') {
      gestTorso = [-0.16, 0, 0.04];
      gestShL = [-0.36, 0.16, -0.18];
      gestShR = [-0.42, -0.16, 0.18];
      gestElL = [-0.55, 0, 0];
      gestElR = [-0.55, 0, 0];
    } else if (behavior.gestureKind === 'defensive_chest') {
      gestShL = [-0.42, -0.22, -0.18];
      gestShR = [-0.48, 0.2, 0.18];
      gestElL = [-0.75, 0, 0];
      gestElR = [-0.72, 0, 0];
    } else if (behavior.gestureKind === 'clench') {
      gestShL = [-0.22, 0.05, -0.1];
      gestShR = [-0.26, -0.05, 0.1];
      gestElL = [-0.65, 0, 0];
      gestElR = [-0.68, 0, 0];
    }

    // 5-stage dramatic choreography layering
    if (behavior.choreographyStage) {
      const ch = evaluateFiveStageChoreography(beatU, behavior.choreographyStage);
      gestTorso[0] += -0.18 * ch.coilFactor + 0.24 * ch.strikeFactor - 0.14 * ch.recoilFactor;
      gestShR[0] += -0.45 * ch.coilFactor + 0.55 * ch.strikeFactor - 0.25 * ch.recoilFactor;
      gestHead[0] += -0.1 * ch.coilFactor + 0.16 * ch.impactShock - 0.12 * ch.recoilFactor;
    }

    // Listener reactions when not actively speaking
    if (behavior.roleInBeat === 'listener' || behavior.roleInBeat === 'reactor') {
      const lr = evaluateListenerReaction(behavior.emotion, behavior.emotionIntensity, speechSample, t);
      gestHead[0] += lr.headPitch;
      gestHead[2] += lr.headRoll;
      gestTorso[0] += lr.torsoLean;
      gestShL[0] -= lr.shoulderGuard;
      gestShR[0] -= lr.shoulderGuard;
    }

    // Articulated jaw + brows + subtle head speech nod
    const jawRad = Math.max(emoJaw[0], speechSample.jawOpenRad);
    const browSpeechLift = speechSample.browLiftRad;

    const armScale = basePose.ikArmLock ? 0.06 : 0.48;

    const finalPose: Pose = {
      ...basePose,
      torso: addTuple(basePose.torso, [
        emoTorso[0] + gestTorso[0],
        emoTorso[1] + gestTorso[1],
        emoTorso[2] + gestTorso[2],
      ], 0.55),
      head: addTuple(basePose.head, [
        emoHead[0] + gazePitch + speechSample.headNodRad + gestHead[0],
        emoHead[1] + gazeYaw + gestHead[1],
        emoHead[2] + gestHead[2],
      ], 0.72),
      browL: [emoBrowL[0], emoBrowL[1], emoBrowL[2] + browSpeechLift],
      browR: [emoBrowR[0], emoBrowR[1], emoBrowR[2] - browSpeechLift],
      jaw: [jawRad, 0, 0],
      shoulderL: addTuple(basePose.shoulderL, [
        emoShL[0] + gestShL[0],
        emoShL[1] + gestShL[1],
        emoShL[2] + gestShL[2],
      ], armScale),
      shoulderR: addTuple(basePose.shoulderR, [
        emoShR[0] + gestShR[0],
        emoShR[1] + gestShR[1],
        emoShR[2] + gestShR[2],
      ], armScale),
      elbowL: addTuple(basePose.elbowL, [emoElL[0] + gestElL[0], emoElL[1], emoElL[2]], armScale),
      elbowR: addTuple(basePose.elbowR, [emoElR[0] + gestElR[0], emoElR[1], emoElR[2]], armScale),
    };

    return finalPose;
  }

  applyPose(pose: Pose) {
    this.rig.setPose(pose);
  }
}
