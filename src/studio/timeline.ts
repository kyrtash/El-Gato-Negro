import { clamp, lerp, lerpAngle, smoothstep } from '../diorama/geometry';
import {
  ARMS_CROSSED_BRAG,
  AXE_RAISE,
  AXE_SWING,
  CANE_TAP,
  DRINKING,
  FALLEN_PRONE,
  HANGING_PULL,
  HORROR_RECOIL,
  INTERVENE_REACH,
  KNIFE_STRIKE,
  mixPose,
  PETTING_DOWN,
  type Pose,
  runPose,
  SEATED,
  STAND,
  TROWEL_WORK,
  walkPose,
  WRITING_DESK,
} from '../diorama/poses';
import type { CatState } from '../diorama/catModel';
import {
  AUDIENCE_CALIBRATION,
  type AudienceMode,
  DIRECTING_PROFILES,
  type DirectingProfile,
  type LightingMood,
  type SetId,
  SHOTS,
  type ShotSpec,
  TOTAL_DURATION,
} from './productionData';
import { evaluateCameraDirective } from '../cinema/cameraRig';
import {
  buildAllDirectedBeats,
  evaluateDirectedBeatSnapshot,
} from '../cinema/directorEngine';
import {
  buildHitchcockDirectedBeats,
  type HitchcockFocusMode,
  isHitchcockProfile,
} from '../cinema/hitchcockDirector';
import {
  computeActorArmJointWorldPos,
  evaluateParlorMistreatmentAction,
  groundPoseToFloor,
  sampleObstacleFreeWalk,
  solveTwoBoneArmIk,
} from '../cinema/locomotionAndIk';
import { clampActorOutsideObstacles, SET_OBSTACLES } from '../cinema/navigationSolver';
import { evaluateProofSequenceFrame, PROOF_BEATS } from '../cinema/proofSequence';
import {
  type AspectRatioMode,
  getVerticalBeatEnvelope,
  isVerticalAspect,
  recomposeBaseCameraForVertical,
  recomposeCameraSampleForVertical,
  recomposeFrameForVertical,
} from '../cinema/verticalRecomposition';
import {
  evaluateBeatBoundaryTransition,
  evaluateShotTransition,
  mergeSuspenseTransitions,
  type SuspenseTransitionStyle,
} from '../cinema/suspenseTransitions';
import type {
  DirectedBeat,
  DirectorExecutionSnapshot,
  PhotographyProfileId,
} from '../cinema/types';

export type SequenceMode = 'full_story' | 'demo_30s';

export interface DirectedTimelineResult {
  frame: TimelineFrameState;
  directed: DirectorExecutionSnapshot;
  beat: DirectedBeat;
  focusDistance: number;
  beatProgress: number;
}

export interface ActorFrameState {
  visible: boolean;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pose: Pose;
  heldProp?: 'quill' | 'bottle' | 'knife' | 'axe' | 'crowbar' | 'trowel' | 'cane' | 'lantern' | null;
  bloodVisible?: boolean;
}

export interface TimelineFrameState {
  t: number;
  shot: ShotSpec;
  shotProgress: number;
  setId: SetId;
  lightingMood: LightingMood;
  fadeOpacity: number;
  fadeIrisRadius?: number;
  fadeStyle?: SuspenseTransitionStyle;
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  fov: number;
  cameraRoll: number;
  backdropHex: string;
  actors: {
    narrator: ActorFrameState;
    wife: ActorFrameState;
    servant: ActorFrameState;
    tavernkeeper: ActorFrameState;
    crowd1: ActorFrameState;
    crowd2: ActorFrameState;
    officer1: ActorFrameState;
    officer2: ActorFrameState;
    officer3: ActorFrameState;
  };
  pluto: CatState;
  cat2: CatState;
  props: {
    showPets: boolean;
    parlorImpoverished: boolean;
    nooseHangingPluto: boolean;
    fireIntensity: number; // 0..1
    plasterReliefVisible: boolean;
    wallState: 'intact' | 'open' | 'sealed' | 'collapsed';
    wallCollapseProgress: number; // 0..1
    corpseErectInsideWall: boolean;
    axeOnFloor: boolean;
    knifeOnFloor: boolean;
    parlorActionImpact?: number;
    parlorBottleDropped?: boolean;
    bottleDropElapsed?: number;
    bottleDropStartPos?: [number, number, number];
    bottleDropRestPos?: [number, number, number];
    actionDustPos?: [number, number, number] | null;
  };
}

function addIdleBreathing(pose: Pose, t: number, phaseOffset = 0): Pose {
  const breath = Math.sin(t * 2.1 + phaseOffset) * 0.028;
  const headMicro = Math.sin(t * 1.1 + phaseOffset) * 0.04;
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

const HIDDEN_ACTOR: ActorFrameState = {
  visible: false,
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  pose: STAND,
  heldProp: null,
  bloodVisible: false,
};

const HIDDEN_CAT: CatState = {
  x: 0,
  y: 0,
  z: 0,
  yaw: 0,
  visible: false,
};

export function getShotAtTime(tRaw: number, shotsList: ShotSpec[] = SHOTS, totalDuration?: number): ShotSpec {
  const maxDur = totalDuration ?? (shotsList[shotsList.length - 1]?.tEnd ?? TOTAL_DURATION);
  const t = clamp(tRaw, 0, maxDur);
  for (let i = 0; i < shotsList.length; i++) {
    const s = shotsList[i];
    if (t >= s.tStart && (t < s.tEnd || i === shotsList.length - 1)) {
      return s;
    }
  }
  return shotsList[0] ?? SHOTS[0];
}

export function evaluateTimeline(
  tRaw: number,
  profileId = 'gothic_suspense',
  audienceMode: AudienceMode = 'adulto',
  shotsList: ShotSpec[] = SHOTS,
  enableObstacleAvoidance = false,
  aspectRatio: AspectRatioMode = '16:9'
): TimelineFrameState {
  const maxDur = shotsList[shotsList.length - 1]?.tEnd ?? TOTAL_DURATION;
  const t = clamp(tRaw, 0, maxDur);
  const shot = getShotAtTime(t, shotsList, maxDur);
  const refId = shot.storyBeatRef ?? shot.id;
  const profile: DirectingProfile =
    DIRECTING_PROFILES.find((p) => p.id === profileId) ?? DIRECTING_PROFILES[0];
  const audience = AUDIENCE_CALIBRATION[audienceMode];

  const shotDur = Math.max(0.01, shot.tEnd - shot.tStart);
  const u = clamp((t - shot.tStart) / shotDur, 0, 1);
  const smoothU = u * u * (3 - 2 * u);

  // Camera f(t) scaled by directing profile motion scale + curved Bezier arc & dynamic FOV/roll
  const camU = clamp(smoothU * profile.cameraMotionScale, 0, 1.25);
  const arcWeight = 4 * clamp(camU, 0, 1) * (1 - clamp(camU, 0, 1));
  const arc = shot.cameraArcOffset ?? [0, 0, 0];
  const cameraPos: [number, number, number] = [
    lerp(shot.cameraPos[0], shot.cameraEndPos[0], camU) + arc[0] * arcWeight,
    lerp(shot.cameraPos[1], shot.cameraEndPos[1], camU) + arc[1] * arcWeight,
    lerp(shot.cameraPos[2], shot.cameraEndPos[2], camU) + arc[2] * arcWeight,
  ];
  const cameraTarget: [number, number, number] = [
    lerp(shot.cameraTarget[0], shot.cameraEndTarget[0], camU),
    lerp(shot.cameraTarget[1], shot.cameraEndTarget[1], camU),
    lerp(shot.cameraTarget[2], shot.cameraEndTarget[2], camU),
  ];
  const f0 = shot.fovStart ?? 24;
  const f1 = shot.fovEnd ?? f0;
  const dynamicFov = lerp(f0, f1, clamp(camU, 0, 1)) + profile.fovOffset;
  const rollWeight = refId === 's22' ? smoothstep(0.05, 0.72, u) : 1;
  const cameraRoll = (shot.cameraRoll ?? 0) * audience.intensityFactor * rollWeight;

  // Subtle trauma shake on dramatic impacts (knife s06, fire s09, axe s17, wall collapse s22-s23)
  if ((refId === 's06' && u > 0.65 && u < 0.9) || (refId === 's17' && u > 0.55 && u < 0.88)) {
    const trauma = Math.sin(t * 42) * 0.06 * audience.intensityFactor;
    cameraPos[0] += trauma;
    cameraPos[1] += trauma * 0.6;
  } else if (refId === 's22' || refId === 's23') {
    const trauma = Math.sin(t * 36) * 0.045 * audience.intensityFactor;
    cameraPos[0] += trauma;
  }

  // Golden Age Suspense Cinema transitions (fade-to-black, radial iris, velvet dissolve) at appropriate boundaries
  const suspenseTransition = evaluateShotTransition(
    t,
    shotsList,
    isHitchcockProfile(profileId) || profileId === 'gothic_suspense'
  );
  const fadeOpacity = suspenseTransition.opacity;
  const fadeIrisRadius = suspenseTransition.irisRadius;
  const fadeStyle = suspenseTransition.style;

  // Gothic atmospheric backdrop hues per lighting mood (deep nocturnal / chiaroscuro tones)
  const backdropMap: Record<LightingMood, string> = {
    cell_beam: '#1b2028',
    warm_hearth: '#281d18',
    intemperance_amber: '#231814',
    moonlit_garden: '#111724',
    inferno_crimson: '#29110e',
    ash_dawn: '#202126',
    tavern_murk: '#1c1512',
    nightmare_blue: '#131724',
    cellar_cold: '#141920',
    lantern_revelation: '#1b1113',
  };

  let narrator: ActorFrameState = { ...HIDDEN_ACTOR };
  let wife: ActorFrameState = { ...HIDDEN_ACTOR };
  let servant: ActorFrameState = { ...HIDDEN_ACTOR };
  let tavernkeeper: ActorFrameState = { ...HIDDEN_ACTOR };
  let crowd1: ActorFrameState = { ...HIDDEN_ACTOR };
  let crowd2: ActorFrameState = { ...HIDDEN_ACTOR };
  let officer1: ActorFrameState = { ...HIDDEN_ACTOR };
  let officer2: ActorFrameState = { ...HIDDEN_ACTOR };
  let officer3: ActorFrameState = { ...HIDDEN_ACTOR };

  let pluto: CatState = { ...HIDDEN_CAT };
  let cat2: CatState = { ...HIDDEN_CAT };

  let showPets = false;
  let parlorImpoverished = false;
  let nooseHangingPluto = false;
  let fireIntensity = 0;
  let plasterReliefVisible = false;
  let wallState: 'intact' | 'open' | 'sealed' | 'collapsed' = 'intact';
  let wallCollapseProgress = 0;
  let corpseErectInsideWall = false;
  let axeOnFloor = false;
  let knifeOnFloor = false;
  let parlorActionImpact = 0;
  let parlorBottleDropped = false;
  let bottleDropElapsed = 0;
  let bottleDropStartPos: [number, number, number] = [0.6, 1.0, -0.5];
  let bottleDropRestPos: [number, number, number] = [1.42, 0.052, -0.54];
  let actionDustPos: [number, number, number] | null = null;

  // =========================================================================
  // DETERMINISTIC PER-CHAPTER STAGING f(t) (TIMING-INVARIANT)
  // =========================================================================

  if (shot.chapterId === 1) {
    // CAP I: Cell confession (s01, s02)
    const writeWiggle = Math.sin(t * 7.5) * 0.08;
    const lookUp = refId === 's02' ? smoothstep(0.0, 0.38, u) : 0;
    const basePose = mixPose(
      {
        ...WRITING_DESK,
        elbowR: [-0.75 + writeWiggle, 0, 0],
        wristR: [0, writeWiggle * 0.6, 0],
      },
      { ...SEATED, head: [-0.18, 0.25, 0], torso: [0.02, 0.1, 0] },
      lookUp
    );
    narrator = {
      visible: true,
      x: -0.9,
      y: -0.32,
      z: -0.35,
      yaw: Math.PI / 2,
      pose: addIdleBreathing(basePose, t, 0.2),
      heldProp: 'quill',
    };
  } else if (shot.chapterId === 2) {
    // CAP II: Warm parlor with wife, Pluto & household pets (s03, s04)
    showPets = true;
    const walkIn = refId === 's03' ? smoothstep(0.0, 0.72, u) : 1;
    const walkSample = sampleObstacleFreeWalk(
      [-1.55, -0.15],
      [-0.45, 0.35],
      walkIn,
      SET_OBSTACLES.parlor,
      { strideLengthM: 1.08, phaseOffset: 0.2, fallbackYaw: Math.PI * 0.18 }
    );
    const isWalking = refId === 's03' && u < 0.72;
    const petMix = refId === 's03' ? smoothstep(0.72, 1.0, u) : 1.0;
    const stopBlend = refId === 's03' ? smoothstep(0.45, 0.76, u) : 1.0;
    const nBasePose = isWalking
      ? mixPose(walkPose(walkSample.stridePhase), mixPose(STAND, PETTING_DOWN, petMix), smoothstep(0.62, 0.72, u))
      : mixPose(STAND, PETTING_DOWN, petMix);
    narrator = {
      visible: true,
      x: walkSample.x,
      y: 0,
      z: walkSample.z,
      yaw: refId === 's03' ? lerpAngle(walkSample.yaw, Math.PI * 0.18, stopBlend) : Math.PI * 0.18,
      pose: addIdleBreathing(groundPoseToFloor(nBasePose), t, 0),
    };
    wife = {
      visible: true,
      x: 1.2,
      y: 0,
      z: -0.6,
      yaw: -Math.PI * 0.28,
      pose: addIdleBreathing(
        groundPoseToFloor(
          refId === 's04'
            ? mixPose(STAND, { ...STAND, head: [0.06, -0.35, 0], shoulderL: [-0.55, 0.15, -0.2], elbowL: [-0.7, 0, 0] }, 0.7)
            : STAND
        ),
        t,
        1.4
      ),
    };
    const catWalk = refId === 's03' ? smoothstep(0.03, 0.78, u) : 1;
    const plutoSample = sampleObstacleFreeWalk(
      [-2.1, 1.3],
      [-0.1, 0.75],
      catWalk,
      SET_OBSTACLES.parlor,
      { agentRadius: 0.16, strideLengthM: 0.45, fallbackYaw: -0.4 }
    );
    pluto = {
      visible: true,
      x: plutoSample.x,
      y: 0,
      z: plutoSample.z,
      yaw: catWalk < 1 ? plutoSample.yaw : -0.4,
      walkPhase: catWalk < 1 ? plutoSample.stridePhase : 0,
      tailWag: t * 2.5,
      headPitch: refId === 's04' || u > 0.8 ? -0.25 : 0,
      missingRightEye: false,
      gallowsClarity: 0,
    };
  } else if (shot.chapterId === 3) {
    // CAP III: Intemperance, domestic mistreatment, knife & Pluto's eye (s05, s06)
    showPets = true;
    if (refId === 's05') {
      // Shot 5: 4-phase coupled physical mistreatment action & bottle drop (pocketknife stays on floor until s06)
      knifeOnFloor = true;
      const parlorAction = evaluateParlorMistreatmentAction(u, t, false);
      narrator = parlorAction.narrator;
      wife = parlorAction.wife;
      pluto = parlorAction.pluto;
      parlorActionImpact = parlorAction.parlorActionImpact;
      parlorBottleDropped = parlorAction.parlorBottleDropped;
      bottleDropElapsed = parlorAction.bottleDropElapsed;
      bottleDropStartPos = parlorAction.bottleDropStartPos;
      bottleDropRestPos = parlorAction.bottleDropRestPos;
      actionDustPos = parlorAction.actionDustPos;
    } else {
      // Shot 6: grabs Pluto, bitten, pulls pocketknife, takes out right eye at u >= 0.64
      const grabU = smoothstep(0.0, 0.43, u);
      const strikeU = smoothstep(0.46, 0.71, u);
      knifeOnFloor = u < 0.35;
      narrator = {
        visible: true,
        x: 0.05,
        y: 0,
        z: 0.35,
        yaw: 0.2,
        pose: addIdleBreathing(groundPoseToFloor(mixPose(PETTING_DOWN, KNIFE_STRIKE, strikeU)), t, 0),
        heldProp: u >= 0.35 ? 'knife' : null,
      };
      const fleeU = smoothstep(0.71, 0.96, u);
      const plutoFlee = sampleObstacleFreeWalk(
        [0.25, 0.65],
        [1.6, -0.7],
        fleeU,
        SET_OBSTACLES.parlor,
        { agentRadius: 0.16, strideLengthM: 0.45, fallbackYaw: Math.PI }
      );
      pluto = {
        visible: true,
        x: plutoFlee.x,
        y: grabU * (1 - fleeU) * 0.35,
        z: plutoFlee.z,
        yaw: fleeU > 0.05 ? plutoFlee.yaw : Math.PI,
        walkPhase: fleeU > 0 ? plutoFlee.stridePhase : 0,
        tailWag: t * 8.0,
        crouched: 0.6,
        missingRightEye: u >= 0.64,
      };
    }
  } else if (shot.chapterId === 4) {
    // CAP IV: Garden, Spirit of Perverseness, hanging Pluto on tree branch (s07, s08)
    if (refId === 's07') {
      const stalkU = smoothstep(0.0, 0.92, u);
      const narrWalk = sampleObstacleFreeWalk(
        [-2.2, 1.2],
        [-0.45, 0.35],
        stalkU,
        SET_OBSTACLES.garden,
        { strideLengthM: 1.06, phaseOffset: 0.3 }
      );
      narrator = {
        visible: true,
        x: narrWalk.x,
        y: 0,
        z: narrWalk.z,
        yaw: narrWalk.yaw,
        pose: addIdleBreathing(groundPoseToFloor(walkPose(narrWalk.stridePhase, { lean: 0.14 })), t, 0),
      };
      const plutoWalk = sampleObstacleFreeWalk(
        [-0.5, 0.4],
        [0.85, -0.1],
        stalkU,
        SET_OBSTACLES.garden,
        { agentRadius: 0.16, strideLengthM: 0.45, fallbackYaw: Math.PI * 0.4 }
      );
      pluto = {
        visible: true,
        x: plutoWalk.x,
        y: 0,
        z: plutoWalk.z,
        yaw: plutoWalk.yaw,
        walkPhase: plutoWalk.stridePhase,
        tailWag: t * 5.0,
        crouched: 0.55,
        missingRightEye: true,
      };
    } else {
      // Shot 8: Hanging Pluto on the tree limb
      const liftU = smoothstep(0.0, 0.36, u);
      const stepBackU = smoothstep(0.40, 0.87, u);
      const backWalk = sampleObstacleFreeWalk(
        [-0.2, 0.35],
        [-1.1, 0.9],
        stepBackU,
        SET_OBSTACLES.garden,
        { strideLengthM: 1.0, phaseOffset: 1.1, fallbackYaw: 0.55 }
      );
      const moveWeight = smoothstep(0.40, 0.50, u) * (1 - smoothstep(0.80, 0.87, u));
      const baseHold = stepBackU > 0.1 ? mixPose(HANGING_PULL, STAND, stepBackU) : mixPose(STAND, HANGING_PULL, liftU);
      const stepPose = moveWeight > 0.02 ? mixPose(baseHold, walkPose(backWalk.stridePhase), moveWeight * 0.72) : baseHold;
      narrator = {
        visible: true,
        x: backWalk.x,
        y: 0,
        z: backWalk.z,
        yaw: 0.55,
        pose: addIdleBreathing(groundPoseToFloor(stepPose), t, 0.3),
      };
      nooseHangingPluto = u >= 0.23;
      pluto = {
        visible: !nooseHangingPluto,
        x: 0.55,
        y: liftU * 1.4,
        z: 0.0,
        yaw: 0.2,
        crouched: 0.2,
        missingRightEye: true,
      };
    }
  } else if (shot.chapterId === 5) {
    // CAP V: Night Fire! Narrator, Wife, Servant escape (s09)
    fireIntensity = 0.65 + Math.sin(t * 11) * 0.25;
    const escU = smoothstep(0.04, 0.95, u);
    const nEsc = sampleObstacleFreeWalk([-0.6, -0.3], [2.6, 1.8], escU, SET_OBSTACLES.fire, {
      strideLengthM: 1.38,
      phaseOffset: 0.0,
      fallbackYaw: 0.72,
    });
    const wEsc = sampleObstacleFreeWalk([-1.2, 0.1], [2.0, 2.1], escU, SET_OBSTACLES.fire, {
      strideLengthM: 1.32,
      phaseOffset: 1.0,
      fallbackYaw: 0.68,
    });
    const sEsc = sampleObstacleFreeWalk([-1.8, -0.7], [1.3, 1.5], escU, SET_OBSTACLES.fire, {
      strideLengthM: 1.35,
      phaseOffset: 2.1,
      fallbackYaw: 0.65,
    });
    narrator = {
      visible: true,
      x: nEsc.x,
      y: 0,
      z: nEsc.z,
      yaw: nEsc.yaw,
      pose: groundPoseToFloor(runPose(nEsc.stridePhase)),
    };
    wife = {
      visible: true,
      x: wEsc.x,
      y: 0,
      z: wEsc.z,
      yaw: wEsc.yaw,
      pose: groundPoseToFloor(runPose(wEsc.stridePhase)),
    };
    servant = {
      visible: true,
      x: sEsc.x,
      y: 0,
      z: sEsc.z,
      yaw: sEsc.yaw,
      pose: groundPoseToFloor(runPose(sEsc.stridePhase)),
    };
  } else if (shot.chapterId === 6) {
    // CAP VI: Ruins & Bas-Relief Plaster Wall (s10, s11)
    plasterReliefVisible = true;
    const approachU = refId === 's10' ? smoothstep(0.0, 0.70, u) : 1;
    const crowdLeaveU = refId === 's11' ? smoothstep(0.0, 0.62, u) : 0;
    const nWalk = sampleObstacleFreeWalk([2.2, 1.8], [0.35, 0.65], approachU, SET_OBSTACLES.ruins, {
      strideLengthM: 1.06,
      phaseOffset: 0.2,
      fallbackYaw: Math.PI + 0.15,
    });
    const stopMix = refId === 's10' ? smoothstep(0.62, 0.74, u) : 1;
    narrator = {
      visible: true,
      x: nWalk.x,
      y: 0,
      z: nWalk.z,
      yaw: lerpAngle(nWalk.yaw, Math.PI + 0.15, stopMix),
      pose: addIdleBreathing(
        groundPoseToFloor(
          approachU < 0.95
            ? mixPose(walkPose(nWalk.stridePhase), mixPose(STAND, HORROR_RECOIL, 0.42), stopMix)
            : mixPose(STAND, HORROR_RECOIL, 0.42)
        ),
        t,
        0.1
      ),
    };
    const c1Walk = sampleObstacleFreeWalk([-1.1, 0.5], [-3.4, 1.6], crowdLeaveU, SET_OBSTACLES.ruins, {
      strideLengthM: 1.06,
      phaseOffset: 0.4,
      fallbackYaw: -Math.PI * 0.65,
    });
    const c2Walk = sampleObstacleFreeWalk([1.3, 0.7], [3.6, 1.8], crowdLeaveU, SET_OBSTACLES.ruins, {
      strideLengthM: 1.06,
      phaseOffset: 0.8,
      fallbackYaw: Math.PI * 0.65,
    });
    crowd1 = {
      visible: crowdLeaveU < 0.95,
      x: c1Walk.x,
      y: 0,
      z: c1Walk.z,
      yaw: crowdLeaveU > 0.1 ? c1Walk.yaw : Math.PI * 0.85,
      pose: addIdleBreathing(groundPoseToFloor(crowdLeaveU > 0.1 ? walkPose(c1Walk.stridePhase) : STAND), t, 1.1),
    };
    crowd2 = {
      visible: crowdLeaveU < 0.95,
      x: c2Walk.x,
      y: 0,
      z: c2Walk.z,
      yaw: crowdLeaveU > 0.1 ? c2Walk.yaw : -Math.PI * 0.85,
      pose: addIdleBreathing(groundPoseToFloor(crowdLeaveU > 0.1 ? walkPose(c2Walk.stridePhase) : STAND), t, 2.3),
    };
  } else if (shot.chapterId === 7) {
    // CAP VII: Infamous Tavern, Gin Barrels & Second Cat (s12, s13)
    const approachBarrel = refId === 's12' ? smoothstep(0.0, 0.70, u) : 1;
    const walkOut = refId === 's13' ? smoothstep(0.30, 0.96, u) : 0;
    const leaving = refId === 's13' && u > 0.30;
    const nWalk = !leaving
      ? sampleObstacleFreeWalk([1.8, 1.4], [0.1, 0.35], approachBarrel, SET_OBSTACLES.tavern, {
          strideLengthM: 1.04,
          phaseOffset: 0.3,
          fallbackYaw: -Math.PI * 0.72,
        })
      : sampleObstacleFreeWalk([0.1, 0.35], [2.4, 1.7], walkOut, SET_OBSTACLES.tavern, {
          strideLengthM: 1.04,
          phaseOffset: 2.0,
          fallbackYaw: 0.75,
        });
    const isWalk = (refId === 's12' && u < 0.70) || leaving;
    const barrelStopMix = refId === 's12' ? smoothstep(0.60, 0.70, u) : 0;
    const nPose = isWalk
      ? mixPose(walkPose(nWalk.stridePhase), mixPose(STAND, PETTING_DOWN, 0.6), barrelStopMix)
      : mixPose(STAND, PETTING_DOWN, refId === 's12' ? smoothstep(0.70, 0.95, u) : 1);
    narrator = {
      visible: true,
      x: nWalk.x,
      y: 0,
      z: nWalk.z,
      yaw: isWalk ? lerpAngle(nWalk.yaw, -Math.PI * 0.72, barrelStopMix) : -Math.PI * 0.72,
      pose: addIdleBreathing(groundPoseToFloor(nPose), t, 0.4),
      heldProp: refId === 's12' && u < 0.70 ? 'bottle' : null,
    };
    tavernkeeper = {
      visible: true,
      x: 1.5,
      y: 0,
      z: -1.1,
      yaw: -0.35,
      pose: addIdleBreathing(
        groundPoseToFloor(
          refId === 's13' && u < 0.55
            ? { ...STAND, shoulderR: [-0.65, 0.3, 0.35], elbowR: [-0.5, 0, 0], head: [0, -0.25, 0] }
            : STAND
        ),
        t,
        1.7
      ),
    };
    const jumpDown = refId === 's13' ? smoothstep(0.15, 0.38, u) : 0;
    const followOut = refId === 's13' ? smoothstep(0.38, 0.96, u) : 0;
    const jumped = refId === 's13' && u >= 0.15;
    const catWalk = sampleObstacleFreeWalk([-0.55, -0.55], [1.85, 1.35], followOut, SET_OBSTACLES.tavern, {
      agentRadius: 0.16,
      strideLengthM: 0.45,
      fallbackYaw: 0.75,
    });
    cat2 = {
      visible: true,
      x: !jumped ? -0.55 : catWalk.x,
      y: lerp(1.18, 0, jumpDown),
      z: !jumped ? -0.55 : catWalk.z,
      yaw: !jumped ? 0.65 : catWalk.yaw,
      walkPhase: jumped ? catWalk.stridePhase : 0,
      tailWag: t * 3.0,
      missingRightEye: false,
      gallowsClarity: 0.22,
    };
  } else if (shot.chapterId === 8) {
    // CAP VIII: Impoverished house, one-eyed discovery & Gallows mark sharpens! (s14, s15)
    parlorImpoverished = true;
    const paceU = refId === 's14' ? smoothstep(0.0, 1.0, u) : 1;
    const gallopU = refId === 's15' ? smoothstep(0.0, 0.93, u) : 0;
    const paceWalk = sampleObstacleFreeWalk([-0.9, 0.5], [0.85, 0.25], paceU, SET_OBSTACLES.parlor, {
      strideLengthM: 1.04,
      phaseOffset: 0.2,
      fallbackYaw: Math.PI * 0.45,
    });
    narrator = {
      visible: true,
      x: paceWalk.x,
      y: 0,
      z: paceWalk.z,
      yaw: refId === 's14' ? paceWalk.yaw : 0.2,
      pose: addIdleBreathing(
        groundPoseToFloor(refId === 's14' ? walkPose(paceWalk.stridePhase, { lean: 0.1 }) : mixPose(STAND, HORROR_RECOIL, 0.65)),
        t,
        0.5
      ),
    };
    wife = {
      visible: true,
      x: -1.4,
      y: 0,
      z: -0.7,
      yaw: 0.6,
      pose: addIdleBreathing(
        groundPoseToFloor({ ...STAND, shoulderL: [-0.7, 0.25, -0.15], elbowL: [-0.45, 0, 0], head: [0.1, 0.22, 0] }),
        t,
        1.2
      ),
    };
    const catPace = sampleObstacleFreeWalk([-0.4, 0.8], [paceWalk.x - 0.15, paceWalk.z + 0.35], paceU, SET_OBSTACLES.parlor, {
      agentRadius: 0.16,
      strideLengthM: 0.42,
      fallbackYaw: 0.4,
    });
    cat2 = {
      visible: true,
      x: catPace.x,
      y: 0,
      z: catPace.z,
      yaw: 0.4,
      walkPhase: refId === 's14' ? catPace.stridePhase : 0,
      tailWag: t * 4.0,
      headPitch: -0.35,
      missingRightEye: true,
      gallowsClarity: refId === 's14' ? 0.32 : lerp(0.32, 1.0, gallopU),
    };
  } else if (shot.chapterId === 9) {
    // CAP IX: Cellar stairs trip, Axe raised, Wife intervenes & killed (s16, s17)
    if (refId === 's16') {
      // Descending steep stairs, cat trips him — stridePhase locked to 3D stair arc distance
      const descU = smoothstep(0.0, 0.91, u);
      const stairX = lerp(2.0, 0.25, descU);
      const stairY = lerp(1.35, 0.0, descU);
      const stairZ = lerp(-0.2, 0.45, descU);
      const nDist = Math.hypot(stairX - 2.0, stairY - 1.35, stairZ + 0.2);
      const wX = lerp(2.5, 0.9, descU);
      const wY = lerp(1.65, 0.2, descU);
      const wZ = lerp(-0.4, 0.1, descU);
      const wDist = Math.hypot(wX - 2.5, wY - 1.65, wZ + 0.4);
      narrator = {
        visible: true,
        x: stairX,
        y: stairY,
        z: stairZ,
        yaw: -Math.PI * 0.62,
        pose: addIdleBreathing(groundPoseToFloor(walkPose((nDist / 0.82) * Math.PI * 2, { lean: 0.22 })), t, 0),
        heldProp: u > 0.68 ? 'axe' : null,
      };
      wife = {
        visible: true,
        x: wX,
        y: wY,
        z: wZ,
        yaw: -Math.PI * 0.62,
        pose: addIdleBreathing(groundPoseToFloor(walkPose((wDist / 0.82) * Math.PI * 2)), t, 1.0),
      };
      cat2 = {
        visible: true,
        x: stairX - 0.22,
        y: stairY,
        z: stairZ + 0.22,
        yaw: -Math.PI * 0.5,
        walkPhase: (nDist / 0.4) * Math.PI * 2,
        tailWag: t * 6,
        missingRightEye: true,
        gallowsClarity: 1.0,
      };
    } else {
      // Shot 17: Axe raise, wife stops arm with exact 2-bone IK, narrator shakes free & strikes her
      const raiseU = smoothstep(0.0, 0.31, u);
      const swingU = smoothstep(0.41, 0.63, u);
      const fallU = smoothstep(0.58, 0.82, u);
      const nBase = swingU > 0 ? mixPose(AXE_RAISE, AXE_SWING, swingU) : mixPose(STAND, AXE_RAISE, raiseU);
      const nGrounded = groundPoseToFloor(nBase, 0);
      const nx = 0.25;
      const nz = 0.45;
      const nyaw = -0.45;
      narrator = {
        visible: true,
        x: nx,
        y: 0,
        z: nz,
        yaw: nyaw,
        pose: nGrounded,
        heldProp: 'axe',
      };

      const wx = lerp(0.62, 0.25, fallU);
      const wy = lerp(0, 0.14, fallU);
      const wz = lerp(0.24, 0.05, fallU);
      const wyaw = -0.6;
      const wBase = fallU > 0.1 ? mixPose(INTERVENE_REACH, FALLEN_PRONE, fallU) : INTERVENE_REACH;
      const wGrounded = groundPoseToFloor(wBase, 0);
      const interveneIkBlend = smoothstep(0.14, 0.26, u) * (1 - smoothstep(0.46, 0.56, u));
      if (interveneIkBlend > 0.02) {
        const nElbow = computeActorArmJointWorldPos({ actorPos: [nx, 0, nz], actorYaw: nyaw, pose: nGrounded }, 'R', 'elbow');
        const nHand = computeActorArmJointWorldPos({ actorPos: [nx, 0, nz], actorYaw: nyaw, pose: nGrounded }, 'R', 'hand');
        const forearmTarget: [number, number, number] = [
          lerp(nElbow[0], nHand[0], 0.68),
          lerp(nElbow[1], nHand[1], 0.68),
          lerp(nElbow[2], nHand[2], 0.68),
        ];
        const ikStop = solveTwoBoneArmIk({
          side: 'L',
          actorPos: [wx, wy, wz],
          actorYaw: wyaw,
          pose: wGrounded,
          targetWorld: forearmTarget,
        });
        wGrounded.shoulderL = [
          lerp(wGrounded.shoulderL?.[0] ?? 0, ikStop.shoulder[0], interveneIkBlend),
          lerp(wGrounded.shoulderL?.[1] ?? 0, ikStop.shoulder[1], interveneIkBlend),
          lerp(wGrounded.shoulderL?.[2] ?? 0, ikStop.shoulder[2], interveneIkBlend),
        ];
        wGrounded.elbowL = [lerp(wGrounded.elbowL?.[0] ?? -0.4, ikStop.elbow[0], interveneIkBlend), 0, 0];
        wGrounded.ikArmLock = interveneIkBlend > 0.25;
      }

      wife = {
        visible: true,
        x: wx,
        y: wy,
        z: wz,
        yaw: wyaw,
        pose: wGrounded,
        bloodVisible: fallU > 0.7,
      };
      const catBolt = smoothstep(0.35, 0.92, u);
      const catFlee = sampleObstacleFreeWalk([0.0, 0.65], [-1.0, -1.35], catBolt, SET_OBSTACLES.cellar, {
        agentRadius: 0.16,
        strideLengthM: 0.42,
        fallbackYaw: -Math.PI * 0.82,
      });
      cat2 = {
        visible: catBolt < 0.95,
        x: catFlee.x,
        y: 0,
        z: catFlee.z,
        yaw: catFlee.yaw,
        walkPhase: catFlee.stridePhase,
        crouched: 0.7,
        missingRightEye: true,
        gallowsClarity: 1.0,
      };
    }
  } else if (shot.chapterId === 10) {
    // CAP X: Bricking up the corpse in the false chimney recess (s18, s19)
    axeOnFloor = true;
    if (refId === 's18') {
      wallState = 'open';
      const placeBodyU = smoothstep(0.0, 0.75, u);
      corpseErectInsideWall = placeBodyU > 0.55;
      const nCarry = sampleObstacleFreeWalk([0.1, 0.3], [-0.55, -0.8], placeBodyU, SET_OBSTACLES.cellar, {
        strideLengthM: 1.0,
        phaseOffset: 0.1,
        fallbackYaw: Math.PI * 0.88,
      });
      narrator = {
        visible: true,
        x: nCarry.x,
        y: 0,
        z: nCarry.z,
        yaw: Math.PI * 0.88,
        pose: addIdleBreathing(groundPoseToFloor(mixPose(walkPose(nCarry.stridePhase), TROWEL_WORK, placeBodyU)), t, 0),
        heldProp: 'crowbar',
      };
      wife = {
        visible: !corpseErectInsideWall,
        x: lerp(0.25, -0.95, placeBodyU),
        y: lerp(0.14, 0.0, placeBodyU),
        z: lerp(0.05, -1.35, placeBodyU),
        yaw: 0.1,
        pose: groundPoseToFloor(placeBodyU > 0.3 ? STAND : FALLEN_PRONE),
        bloodVisible: true,
      };
    } else {
      wallState = 'sealed';
      corpseErectInsideWall = true;
      const finishU = smoothstep(0.0, 0.75, u);
      narrator = {
        visible: true,
        x: -0.65,
        y: 0,
        z: -0.75,
        yaw: Math.PI * 0.92,
        pose: addIdleBreathing(
          groundPoseToFloor(
            finishU > 0.8 ? ARMS_CROSSED_BRAG : mixPose(TROWEL_WORK, STAND, Math.sin(t * 5) * 0.25 + 0.25)
          ),
          t,
          0.2
        ),
        heldProp: finishU > 0.8 ? null : 'trowel',
      };
    }
  } else if (shot.chapterId === 11) {
    // CAP XI: Fourth Day Police Inspection & Cane Strike (s20, s21)
    wallState = 'sealed';
    corpseErectInsideWall = true;
    const isS21 = refId === 's21';
    const isTap = isS21 && u >= 0.49;
    const tapSwing = isTap ? Math.sin(clamp((u - 0.49) / 0.26, 0, 1) * Math.PI) : 0;
    const paceX = !isS21 ? Math.sin(u * 5.0) * 0.65 : -0.45;
    const paceDist = !isS21 ? u * 5.0 * 0.65 : 0;
    const paceStride = (paceDist / 0.95) * Math.PI * 2;
    narrator = {
      visible: true,
      x: paceX,
      y: 0,
      z: !isS21 ? 0.15 : -0.68,
      yaw: !isS21 ? Math.cos(u * 5.0) * 1.4 : Math.PI * 0.92,
      pose: addIdleBreathing(
        groundPoseToFloor(
          isTap
            ? mixPose(ARMS_CROSSED_BRAG, CANE_TAP, tapSwing)
            : !isS21
            ? mixPose(walkPose(paceStride), ARMS_CROSSED_BRAG, 0.55)
            : ARMS_CROSSED_BRAG
        ),
        t,
        0.1
      ),
      heldProp: 'cane',
    };

    const climbStairsU = isS21 ? smoothstep(0.0, 0.91, u) : 0;
    const o1x = lerp(0.5, 1.5, climbStairsU);
    const o1y = lerp(0, 0.85, climbStairsU);
    const o1z = lerp(-0.6, -0.3, climbStairsU);
    const o1Dist = Math.hypot(o1x - 0.5, o1y, o1z + 0.6);
    const o2x = lerp(1.1, 2.0, climbStairsU);
    const o2y = lerp(0, 1.15, climbStairsU);
    const o2z = lerp(0.3, -0.1, climbStairsU);
    const o2Dist = Math.hypot(o2x - 1.1, o2y, o2z - 0.3);
    const o3x = lerp(-1.5, 0.8, climbStairsU);
    const o3y = lerp(0, 0.35, climbStairsU);
    const o3z = lerp(0.6, 0.1, climbStairsU);
    const o3Dist = Math.hypot(o3x + 1.5, o3y, o3z - 0.6);
    const isClimbing = climbStairsU > 0.05 && climbStairsU < 0.95;

    officer1 = {
      visible: true,
      x: o1x,
      y: o1y,
      z: o1z,
      yaw: isS21 ? Math.PI * 0.45 : -Math.PI * 0.7,
      pose: addIdleBreathing(groundPoseToFloor(isClimbing ? walkPose((o1Dist / 0.85) * Math.PI * 2) : STAND), t, 0.7),
      heldProp: 'lantern',
    };
    officer2 = {
      visible: true,
      x: o2x,
      y: o2y,
      z: o2z,
      yaw: isS21 ? Math.PI * 0.45 : -Math.PI * 0.85,
      pose: addIdleBreathing(groundPoseToFloor(isClimbing ? walkPose((o2Dist / 0.85) * Math.PI * 2 + 0.7) : STAND), t, 1.5),
    };
    officer3 = {
      visible: true,
      x: o3x,
      y: o3y,
      z: o3z,
      yaw: isS21 ? Math.PI * 0.45 : 0.4,
      pose: addIdleBreathing(groundPoseToFloor(isClimbing ? walkPose((o3Dist / 0.85) * Math.PI * 2 + 1.4) : STAND), t, 2.2),
    };
  } else {
    // CAP XII: Howl from the tomb, Wall collapses, Corpse & Fire-eyed Cat revealed! (s22, s23, s24)
    const isS22 = refId === 's22';
    const isS23 = refId === 's23';
    const isS24 = refId === 's24';
    const collapseU = isS22 ? 0 : isS23 ? smoothstep(0.0, 0.78, u) : 1;
    wallState = isS22 ? 'sealed' : 'collapsed';
    wallCollapseProgress = collapseU;
    corpseErectInsideWall = true;

    const staggerU = isS22 ? smoothstep(0.0, 0.86, u) : 1;
    const nStagger = sampleObstacleFreeWalk([-0.45, -0.68], [0.85, 0.75], staggerU, SET_OBSTACLES.cellar, {
      strideLengthM: 0.95,
      phaseOffset: 0.3,
      fallbackYaw: Math.PI * 0.82,
    });
    const staggerWalk = isS22 && staggerU > 0.04 && staggerU < 0.95;
    narrator = {
      visible: true,
      x: nStagger.x,
      y: 0,
      z: nStagger.z,
      yaw: Math.PI * 0.82,
      pose: addIdleBreathing(
        groundPoseToFloor(staggerWalk ? mixPose(HORROR_RECOIL, walkPose(nStagger.stridePhase), 0.45) : HORROR_RECOIL),
        t,
        0.2
      ),
      heldProp: isS22 && u < 0.43 ? 'cane' : null,
    };

    const rushU = isS22 ? 0 : isS23 ? smoothstep(0.0, 0.65, u) : 1;
    const o1x = lerp(1.5, 0.32, rushU);
    const o1y = lerp(0.85, 0, rushU);
    const o1z = lerp(-0.3, -0.78, rushU);
    const o1Dist = Math.hypot(o1x - 1.5, o1y - 0.85, o1z + 0.3);
    const o2x = lerp(2.0, -2.08, rushU);
    const o2y = lerp(1.15, 0, rushU);
    const o2z = lerp(-0.1, -0.72, rushU);
    const o2Dist = Math.hypot(o2x - 2.0, o2y - 1.15, o2z + 0.1);
    const o3x = lerp(0.8, -1.85, rushU);
    const o3y = lerp(0.35, 0, rushU);
    const o3z = lerp(0.1, 0.42, rushU);

    officer1 = {
      visible: true,
      x: o1x,
      y: o1y,
      z: o1z,
      yaw: -Math.PI * 0.68,
      pose: groundPoseToFloor(isS22 ? HORROR_RECOIL : mixPose(runPose((o1Dist / 1.1) * Math.PI * 2), TROWEL_WORK, 0.45)),
      heldProp: 'lantern',
    };
    officer2 = {
      visible: true,
      x: o2x,
      y: o2y,
      z: o2z,
      yaw: Math.PI * 0.68,
      pose: groundPoseToFloor(isS22 ? HORROR_RECOIL : mixPose(runPose((o2Dist / 1.1) * Math.PI * 2 + 1), TROWEL_WORK, 0.45)),
    };
    officer3 = {
      visible: true,
      x: o3x,
      y: o3y,
      z: o3z,
      yaw: Math.PI * 0.84,
      pose: groundPoseToFloor(HORROR_RECOIL),
    };

    const revealed = isS24 || (isS23 && u >= 0.14);
    wife = {
      visible: revealed,
      x: -1.0,
      y: 0,
      z: -1.48,
      yaw: 0.08,
      pose: STAND,
      bloodVisible: true,
    };
    cat2 = {
      visible: revealed,
      x: -1.0,
      y: 1.6,
      z: -1.45,
      yaw: 0.12,
      crouched: 0.85,
      tailWag: t * 5.5,
      headPitch: 0.15,
      missingRightEye: true,
      fieryEye: true,
      mouthOpen: true,
      gallowsClarity: 1.0,
    };
  }

  const clampFrameActors = (targetFrame: TimelineFrameState) => {
    if (!enableObstacleAvoidance || shot.setId === 'cell') return;
    const obstacles = SET_OBSTACLES[shot.setId] ?? [];
    const safeClamp = (act: ActorFrameState, allowClamp: boolean) => {
      if (!allowClamp || !act.visible || act.y > 0.06) return;
      const [cx, cz] = clampActorOutsideObstacles(act.x, act.z, obstacles, 0.22);
      act.x = cx;
      act.z = cz;
    };
    safeClamp(targetFrame.actors.narrator, true);
    safeClamp(targetFrame.actors.servant, true);
    safeClamp(targetFrame.actors.crowd1, true);
    safeClamp(targetFrame.actors.crowd2, true);
    safeClamp(targetFrame.actors.tavernkeeper, false);
    safeClamp(targetFrame.actors.wife, shot.chapterId < 10);
    safeClamp(targetFrame.actors.officer3, true);
  };

  let resultFrame: TimelineFrameState = {
    t,
    shot,
    shotProgress: u,
    setId: shot.setId,
    lightingMood: shot.lightingMood,
    fadeOpacity,
    fadeIrisRadius,
    fadeStyle,
    cameraPos,
    cameraTarget,
    fov: dynamicFov,
    cameraRoll,
    backdropHex: backdropMap[shot.lightingMood],
    actors: {
      narrator,
      wife,
      servant,
      tavernkeeper,
      crowd1,
      crowd2,
      officer1,
      officer2,
      officer3,
    },
    pluto,
    cat2,
    props: {
      showPets,
      parlorImpoverished,
      nooseHangingPluto,
      fireIntensity,
      plasterReliefVisible,
      wallState,
      wallCollapseProgress,
      corpseErectInsideWall,
      axeOnFloor,
      knifeOnFloor,
      parlorActionImpact,
      parlorBottleDropped,
      bottleDropElapsed,
      bottleDropStartPos,
      bottleDropRestPos,
      actionDustPos,
    },
  };

  clampFrameActors(resultFrame);
  if (isVerticalAspect(aspectRatio)) {
    resultFrame = recomposeFrameForVertical(resultFrame);
    clampFrameActors(resultFrame);
    const verticalCam = recomposeBaseCameraForVertical(resultFrame);
    resultFrame.cameraPos = verticalCam.cameraPos;
    resultFrame.cameraTarget = verticalCam.cameraTarget;
    resultFrame.fov = verticalCam.fov;
  }

  return resultFrame;
}

const DIRECTED_BEATS_CACHE = new WeakMap<ShotSpec[], Map<PhotographyProfileId | 'auto', DirectedBeat[]>>();
const HITCHCOCK_BEATS_CACHE = new WeakMap<ShotSpec[], Map<string, DirectedBeat[]>>();

function getMemoizedDirectedBeats(
  shotsList: ShotSpec[],
  photoPref: PhotographyProfileId | 'auto'
): DirectedBeat[] {
  let byProfile = DIRECTED_BEATS_CACHE.get(shotsList);
  if (!byProfile) {
    byProfile = new Map();
    DIRECTED_BEATS_CACHE.set(shotsList, byProfile);
  }
  let cached = byProfile.get(photoPref);
  if (!cached) {
    cached = buildAllDirectedBeats(photoPref, undefined, shotsList);
    byProfile.set(photoPref, cached);
  }
  return cached;
}

function getMemoizedHitchcockBeats(
  shotsList: ShotSpec[],
  photoPref: PhotographyProfileId | 'auto',
  focusMode: HitchcockFocusMode = 'auto'
): DirectedBeat[] {
  let byKey = HITCHCOCK_BEATS_CACHE.get(shotsList);
  if (!byKey) {
    byKey = new Map();
    HITCHCOCK_BEATS_CACHE.set(shotsList, byKey);
  }
  const cacheKey = `${photoPref}:${focusMode}`;
  let cached = byKey.get(cacheKey);
  if (!cached) {
    cached = buildHitchcockDirectedBeats(shotsList, photoPref, focusMode);
    byKey.set(cacheKey, cached);
  }
  return cached;
}

export function evaluateDirectedTimeline(
  tRaw: number,
  profileId = 'gothic_suspense',
  audienceMode: AudienceMode = 'adulto',
  opts?: {
    sequenceMode?: SequenceMode | 'proof_before';
    photographyProfile?: PhotographyProfileId | 'auto';
    customBeats?: DirectedBeat[];
    cameraMode?: 'director' | 'orbit';
    shotsList?: ShotSpec[];
    enableObstacleAvoidance?: boolean;
    hitchcockFocusMode?: HitchcockFocusMode;
    aspectRatio?: AspectRatioMode;
  }
): DirectedTimelineResult {
  const seqMode = opts?.sequenceMode ?? 'full_story';
  const photoPref = opts?.photographyProfile ?? 'auto';
  const camMode = opts?.cameraMode ?? 'director';
  const shotsList = opts?.shotsList && opts.shotsList.length > 0 ? opts.shotsList : SHOTS;
  const aspectRatio: AspectRatioMode = opts?.aspectRatio ?? '16:9';
  const vertical = isVerticalAspect(aspectRatio);
  const hitchcockActive = isHitchcockProfile(profileId);

  if (seqMode === 'demo_30s' || seqMode === 'proof_before') {
    const res = evaluateProofSequenceFrame(
      tRaw,
      seqMode === 'proof_before' ? 'classic_before' : 'directed_after',
      photoPref,
      aspectRatio
    );
    if (seqMode === 'demo_30s') {
      const demoTrans = evaluateBeatBoundaryTransition(tRaw, PROOF_BEATS, true);
      res.frame.fadeOpacity = demoTrans.opacity;
      res.frame.fadeIrisRadius = demoTrans.irisRadius;
      res.frame.fadeStyle = demoTrans.style;
    }
    const baseCamLabel =
      seqMode === 'proof_before'
        ? 'Modo Clásico (Antes · Cámara al Pecho)'
        : camMode === 'director'
        ? hitchcockActive
          ? 'Dir. Alfred Hitchcock (Cámara)'
          : 'Cámara Director IA'
        : 'Cámara Inspección Libre';
    const directed: DirectorExecutionSnapshot = {
      beat: res.beat,
      beatProgress: res.beatProgress,
      shotType: res.beat.camera.shotType,
      movement: res.beat.camera.movement,
      photographyProfile: res.beat.photography.profile,
      focusDistance: res.focusDistance,
      aperture: res.beat.photography.aperture,
      activeSpeaker: res.beat.scene.activeSpeaker,
      activeListener: res.beat.scene.activeListener ?? null,
      choreographyStage: res.beat.scene.choreographyStage ?? null,
      continuityStatus: `Eje 180° bloqueado (lado ${res.beat.camera.axisSide > 0 ? 'A' : 'B'}) · ${res.beat.photography.cutMotivation}`,
      cameraModeLabel: vertical ? `${baseCamLabel} · Vertical 9:16` : baseCamLabel,
      cameraPos: res.frame.cameraPos,
      cameraTarget: res.frame.cameraTarget,
      fov: res.frame.fov,
    };
    return {
      frame: res.frame,
      directed,
      beat: res.beat,
      focusDistance: res.focusDistance,
      beatProgress: res.beatProgress,
    };
  }

  const frame = evaluateTimeline(
    tRaw,
    profileId,
    audienceMode,
    shotsList,
    Boolean(opts?.enableObstacleAvoidance),
    aspectRatio
  );
  const beats =
    opts?.customBeats && opts.customBeats.length > 0
      ? opts.customBeats
      : hitchcockActive
      ? getMemoizedHitchcockBeats(shotsList, photoPref, opts?.hitchcockFocusMode ?? 'auto')
      : getMemoizedDirectedBeats(shotsList, photoPref);
  const directed = evaluateDirectedBeatSnapshot(beats, frame.t, frame, camMode);
  if (hitchcockActive && camMode === 'director') {
    directed.cameraModeLabel = 'Dir. Alfred Hitchcock (Cámara)';
  }
  if (vertical) {
    directed.cameraModeLabel = `${directed.cameraModeLabel} · Vertical 9:16`;
  }
  const rawCamSample = evaluateCameraDirective(directed.beat.camera, directed.beatProgress, frame.t, frame);
  const camSample = vertical
    ? recomposeCameraSampleForVertical(
        rawCamSample,
        directed.beat.camera,
        frame,
        getVerticalBeatEnvelope(
          directed.beat,
          (sampleT) => {
            const base = evaluateTimeline(
              sampleT,
              profileId,
              audienceMode,
              shotsList,
              Boolean(opts?.enableObstacleAvoidance),
              '16:9'
            );
            return recomposeFrameForVertical(base);
          },
          `${profileId}:${audienceMode}:${opts?.hitchcockFocusMode ?? 'auto'}`
        ),
        directed.beatProgress
      )
    : rawCamSample;

  frame.cameraPos = camSample.position;
  frame.cameraTarget = camSample.target;
  frame.fov = camSample.fov;
  frame.cameraRoll = camSample.roll;
  directed.cameraPos = camSample.position;
  directed.cameraTarget = camSample.target;
  directed.fov = camSample.fov;
  directed.focusDistance = camSample.focusDistance;

  // Combine shot-level Golden Age fades with any authored intra-shot take transitions
  const beatTrans = evaluateBeatBoundaryTransition(
    frame.t,
    beats,
    hitchcockActive || profileId === 'gothic_suspense'
  );
  const mergedTrans = mergeSuspenseTransitions(
    {
      opacity: frame.fadeOpacity,
      irisRadius: frame.fadeIrisRadius ?? 1.45,
      style: frame.fadeStyle ?? 'none',
      phase: 'none',
    },
    beatTrans
  );
  frame.fadeOpacity = mergedTrans.opacity;
  frame.fadeIrisRadius = mergedTrans.irisRadius;
  frame.fadeStyle = mergedTrans.style;

  return {
    frame,
    directed,
    beat: directed.beat,
    focusDistance: camSample.focusDistance,
    beatProgress: directed.beatProgress,
  };
}

