import * as THREE from 'three';
import { clamp, lerp, lerpAngle, smoothstep } from '../diorama/geometry';
import {
  evaluateCameraDirective,
  evaluateCinemaEase,
  type ResolvedCameraSample,
  resolveSubjectAnchor,
} from './cameraRig';
import { SET_OBSTACLES } from './navigationSolver';
import {
  computeActorArmJointWorldPos,
  evaluateParlorMistreatmentAction,
  groundPoseToFloor,
  sampleObstacleFreeWalk,
  solveTwoBoneArmIk,
} from './locomotionAndIk';
import { mixPose, runPose, STAND, walkPose } from '../diorama/poses';
import type { CameraDirective, DirectedBeat, FocusSubjectKey } from './types';
import type { SetId } from '../studio/productionData';
import type { ActorFrameState, TimelineFrameState } from '../studio/timeline';

import { VERTICAL_SUBTITLE_SAFE_MAX_NDC_Y } from './subtitles';

export type AspectRatioMode = '16:9' | '9:16' | '1:1';

export const VERTICAL_ASPECT = 9 / 16;

export function isVerticalAspect(aspectRatio?: AspectRatioMode): boolean {
  return aspectRatio === '9:16';
}

export interface VerticalBeatEnvelope {
  fovMul: number;
  fovBump: number;
  maxFov: number;
  pullbackMul: number;
  targetCenterWeight: number;
  posFollowWeight: number;
  targetLiftY?: number;
  reflectBehindWall?: boolean;
}

const _reusableCam = new THREE.PerspectiveCamera(32, VERTICAL_ASPECT, 0.1, 120);
const _projVec = new THREE.Vector3();

const BEAT_ENVELOPE_CACHE = new WeakMap<DirectedBeat, Map<string, VerticalBeatEnvelope>>();

function cloneActor(a: ActorFrameState): ActorFrameState {
  return { ...a };
}

/**
 * Re-stages 3D blocking (actors, Pluto, Cat2) for genuine 9:16 vertical cinema:
 * converts wide horizontal pairs/groups into depth-layered (Z-staggered) vertical
 * columns inside a narrower X corridor while keeping furniture/tomb clearance and sightlines.
 * Motion curves stay smooth and continuous across chapter/shot boundaries.
 */
export function recomposeFrameForVertical(frame: TimelineFrameState): TimelineFrameState {
  const refId = frame.shot.storyBeatRef ?? frame.shot.id;
  const u = clamp(frame.shotProgress, 0, 1);

  const actors: TimelineFrameState['actors'] = {
    narrator: cloneActor(frame.actors.narrator),
    wife: cloneActor(frame.actors.wife),
    servant: cloneActor(frame.actors.servant),
    tavernkeeper: cloneActor(frame.actors.tavernkeeper),
    crowd1: cloneActor(frame.actors.crowd1),
    crowd2: cloneActor(frame.actors.crowd2),
    officer1: cloneActor(frame.actors.officer1),
    officer2: cloneActor(frame.actors.officer2),
    officer3: cloneActor(frame.actors.officer3),
  };
  const pluto = { ...frame.pluto };
  const cat2 = { ...frame.cat2 };
  const props = { ...frame.props };

  // Handle 30s Demo blocking (id starts with proof_ or parentShotId === proof_parlor)
  if (frame.shot.id.startsWith('proof_') || refId.startsWith('proof_')) {
    const walkU = smoothstep(0.0, 0.22, clamp(frame.t / 30.0, 0, 1));
    const stepBackU =
      frame.shot.id === 'proof_b07' || frame.shot.id === 'proof_b08' || frame.shot.id === 'proof_b10'
        ? smoothstep(17.2, 24.0, frame.t)
        : 0;
    actors.narrator.x =
      lerp(-0.68, -0.44, walkU) +
      (frame.shot.id === 'proof_b08' ? smoothstep(0.25, 0.55, u) * 0.14 : 0);
    actors.narrator.z = lerp(0.45, 0.08, walkU);
    actors.wife.x = 0.24 + stepBackU * 0.22;
    actors.wife.z = -0.82 - stepBackU * 0.22;
    pluto.x = 0.02;
    pluto.z = 0.42;

    return {
      ...frame,
      actors,
      pluto,
      cat2,
    };
  }

  switch (frame.shot.chapterId) {
    case 1:
      // Cell confession: already compact around desk
      break;

    case 2: {
      // Parlor (s03, s04): depth-staggered vertical triangle (Pluto front, Narrator mid-left, Wife upper-right)
      const walkIn = refId === 's03' ? smoothstep(0.0, 0.72, u) : 1;
      const catWalk = refId === 's03' ? smoothstep(0.03, 0.78, u) : 1;
      const nWalk = sampleObstacleFreeWalk([-0.65, -0.10], [-0.24, 0.4], walkIn, SET_OBSTACLES.parlor, {
        strideLengthM: 0.96,
        phaseOffset: 0.2,
        fallbackYaw: Math.PI * 0.18,
      });
      actors.narrator.x = nWalk.x;
      actors.narrator.z = nWalk.z;
      if (refId === 's03') {
        const yawBlend = smoothstep(0.45, 0.76, u);
        actors.narrator.yaw = lerpAngle(nWalk.yaw, Math.PI * 0.18, yawBlend);
        if (u < 0.72) {
          actors.narrator.pose = groundPoseToFloor(
            mixPose(walkPose(nWalk.stridePhase), actors.narrator.pose, smoothstep(0.62, 0.72, u))
          );
        }
        pluto.yaw = lerpAngle(0.35, -0.4, smoothstep(0.56, 0.9, u));
      }
      actors.wife.x = 0.34;
      actors.wife.z = -0.78;
      actors.wife.yaw = -Math.PI * 0.2;
      const pWalk = sampleObstacleFreeWalk([-0.62, 1.04], [0.06, 0.74], catWalk, SET_OBSTACLES.parlor, {
        agentRadius: 0.16,
        strideLengthM: 0.45,
        fallbackYaw: -0.4,
      });
      pluto.x = pWalk.x;
      pluto.z = pWalk.z;
      if (refId === 's03' && catWalk < 1) {
        pluto.walkPhase = pWalk.stridePhase;
      }
      break;
    }

    case 3: {
      // Intemperance, domestic mistreatment & Pluto's eye (s05, s06)
      if (refId === 's05') {
        const parlorAction = evaluateParlorMistreatmentAction(u, frame.t, true);
        actors.narrator = parlorAction.narrator;
        actors.wife = parlorAction.wife;
        Object.assign(pluto, parlorAction.pluto);
        props.parlorActionImpact = parlorAction.parlorActionImpact;
        props.parlorBottleDropped = parlorAction.parlorBottleDropped;
        props.bottleDropElapsed = parlorAction.bottleDropElapsed;
        props.bottleDropStartPos = parlorAction.bottleDropStartPos;
        props.bottleDropRestPos = parlorAction.bottleDropRestPos;
        props.actionDustPos = parlorAction.actionDustPos;
      } else {
        const fleeU = smoothstep(0.71, 0.96, u);
        actors.narrator.x = 0.02;
        actors.narrator.z = 0.35;
        const pFlee = sampleObstacleFreeWalk([0.18, 0.68], [0.72, -0.52], fleeU, SET_OBSTACLES.parlor, {
          agentRadius: 0.16,
          strideLengthM: 0.45,
          fallbackYaw: Math.PI,
        });
        pluto.x = pFlee.x;
        pluto.z = pFlee.z;
        pluto.yaw = fleeU > 0.05 ? pFlee.yaw : Math.PI;
        pluto.walkPhase = fleeU > 0 ? pFlee.stridePhase : 0;
      }
      break;
    }

    case 4: {
      // Garden & Oak Hanging (s07, s08): compress stalking & hanging under tall vertical oak canopy
      if (refId === 's07') {
        const stalkU = smoothstep(0.0, 0.92, u);
        const nWalk = sampleObstacleFreeWalk([-0.84, 1.22], [-0.24, 0.36], stalkU, SET_OBSTACLES.garden, {
          strideLengthM: 0.96,
          phaseOffset: 0.3,
        });
        actors.narrator.x = nWalk.x;
        actors.narrator.z = nWalk.z;
        actors.narrator.yaw = nWalk.yaw;
        actors.narrator.pose = groundPoseToFloor(walkPose(nWalk.stridePhase, { lean: 0.14 }));
        const pWalk = sampleObstacleFreeWalk([-0.2, 0.44], [0.54, -0.18], stalkU, SET_OBSTACLES.garden, {
          agentRadius: 0.16,
          strideLengthM: 0.44,
        });
        pluto.x = pWalk.x;
        pluto.z = pWalk.z;
        pluto.walkPhase = pWalk.stridePhase;
      } else {
        const stepBackU = smoothstep(0.4, 0.87, u);
        actors.narrator.x = lerp(-0.18, -0.58, stepBackU);
        actors.narrator.z = lerp(0.38, 0.92, stepBackU);
        pluto.x = 0.44;
      }
      break;
    }

    case 5: {
      // Night Fire Escape (s09): diagonal depth-layered runner column clear of burning canopy bed (maxZ=0.42)
      const escU = smoothstep(0.04, 0.95, u);
      const nEsc = sampleObstacleFreeWalk([0.18, 0.68], [0.72, 2.08], escU, SET_OBSTACLES.fire, {
        strideLengthM: 1.28,
        phaseOffset: 0.0,
      });
      const wEsc = sampleObstacleFreeWalk([-0.56, 0.86], [0.02, 2.24], escU, SET_OBSTACLES.fire, {
        strideLengthM: 1.26,
        phaseOffset: 1.0,
      });
      const sEsc = sampleObstacleFreeWalk([-0.22, 0.56], [-0.44, 1.62], escU, SET_OBSTACLES.fire, {
        strideLengthM: 1.24,
        phaseOffset: 2.1,
      });
      actors.narrator.x = nEsc.x;
      actors.narrator.z = nEsc.z;
      actors.narrator.pose = groundPoseToFloor(runPose(nEsc.stridePhase));
      actors.wife.x = wEsc.x;
      actors.wife.z = wEsc.z;
      actors.wife.pose = groundPoseToFloor(runPose(wEsc.stridePhase));
      actors.servant.x = sEsc.x;
      actors.servant.z = sEsc.z;
      actors.servant.pose = groundPoseToFloor(runPose(sEsc.stridePhase));
      break;
    }

    case 6: {
      // Ruins & Bas-Relief Plaster Wall (s10, s11): tight vertical flank framing the tall wall relief
      const approachU = refId === 's10' ? smoothstep(0.0, 0.7, u) : 1;
      const crowdLeaveU = refId === 's11' ? smoothstep(0.0, 0.62, u) : 0;
      const nWalk = sampleObstacleFreeWalk([0.84, 1.82], [0.12, 0.7], approachU, SET_OBSTACLES.ruins, {
        strideLengthM: 0.98,
        phaseOffset: 0.2,
      });
      actors.narrator.x = nWalk.x;
      actors.narrator.z = nWalk.z;
      const stopMix = refId === 's10' ? smoothstep(0.62, 0.74, u) : 1;
      actors.narrator.yaw = lerpAngle(nWalk.yaw, Math.PI + 0.15, stopMix);
      if (refId === 's10' && approachU < 0.95) {
        actors.narrator.pose = groundPoseToFloor(mixPose(walkPose(nWalk.stridePhase), STAND, stopMix));
      }
      actors.crowd1.x = lerp(-0.56, -1.55, crowdLeaveU);
      actors.crowd1.z = lerp(0.56, 1.38, crowdLeaveU);
      actors.crowd2.x = lerp(0.62, 1.65, crowdLeaveU);
      actors.crowd2.z = lerp(0.64, 1.44, crowdLeaveU);
      break;
    }

    case 7: {
      // Tavern (s12, s13): keep tavernkeeper, barrel-top Cat2, and narrator inside tight vertical column
      const approachBarrel = refId === 's12' ? smoothstep(0.0, 0.7, u) : 1;
      const walkOut = refId === 's13' ? smoothstep(0.3, 0.96, u) : 0;
      const leaving = refId === 's13' && u > 0.3;
      const nWalk = !leaving
        ? sampleObstacleFreeWalk([0.76, 1.4], [0.04, 0.35], approachBarrel, SET_OBSTACLES.tavern, {
            strideLengthM: 0.96,
            phaseOffset: 0.3,
          })
        : sampleObstacleFreeWalk([0.04, 0.35], [1.04, 1.68], walkOut, SET_OBSTACLES.tavern, {
            strideLengthM: 0.96,
            phaseOffset: 2.0,
          });
      actors.narrator.x = nWalk.x;
      actors.narrator.z = nWalk.z;
      if ((refId === 's12' && u < 0.7) || leaving) {
        actors.narrator.pose = groundPoseToFloor(walkPose(nWalk.stridePhase));
      }
      if (refId === 's13') {
        actors.narrator.yaw = lerp(-Math.PI * 0.72, 0.75, smoothstep(0.28, 0.5, u));
      }
      actors.tavernkeeper.x = 0.82;
      actors.tavernkeeper.z = -1.06;
      const jumped = refId === 's13' && u >= 0.15;
      const followOut = refId === 's13' ? smoothstep(0.38, 0.96, u) : 0;
      cat2.x = !jumped ? -0.55 : lerp(-0.55, 0.68, followOut);
      cat2.z = !jumped ? -0.55 : lerp(-0.55, 1.35, followOut);
      break;
    }

    case 8: {
      // Impoverished house & gallows revelation (s14, s15)
      const paceU = refId === 's14' ? smoothstep(0.0, 1.0, u) : 1;
      const paceWalk = sampleObstacleFreeWalk([-0.42, 0.56], [0.44, 0.25], paceU, SET_OBSTACLES.parlor, {
        strideLengthM: 0.92,
        phaseOffset: 0.2,
      });
      actors.narrator.x = paceWalk.x;
      actors.narrator.z = paceWalk.z;
      if (refId === 's14') {
        actors.narrator.pose = groundPoseToFloor(walkPose(paceWalk.stridePhase, { lean: 0.1 }));
      }
      actors.wife.x = -0.64;
      actors.wife.z = -0.78;
      cat2.x = lerp(-0.22, paceWalk.x - 0.12, paceU);
      cat2.z = lerp(0.82, paceWalk.z + 0.32, paceU);
      break;
    }

    case 9: {
      // Cellar stairs trip & Axe blow (s16, s17)
      if (refId === 's16') {
        const descU = smoothstep(0.0, 0.91, u);
        const stairX = lerp(1.45, 0.2, descU);
        const stairZ = lerp(-0.18, 0.45, descU);
        actors.narrator.x = stairX;
        actors.narrator.z = stairZ;
        actors.wife.x = lerp(1.75, 0.65, descU);
        actors.wife.z = lerp(-0.35, 0.15, descU);
        cat2.x = stairX - 0.18;
        cat2.z = stairZ + 0.2;
      } else {
        const fallU = smoothstep(0.58, 0.82, u);
        const catBolt = smoothstep(0.35, 0.92, u);
        actors.narrator.x = 0.14;
        actors.wife.x = lerp(0.54, 0.16, fallU);
        cat2.x = lerp(-0.04, -0.78, catBolt);
        cat2.z = lerp(0.65, -1.18, catBolt);

        // Re-solve Wife's left-arm intervention IK against 9:16 Narrator positions
        const interveneIkBlend = smoothstep(0.14, 0.26, u) * (1 - smoothstep(0.46, 0.56, u));
        if (interveneIkBlend > 0.02) {
          const nEl = computeActorArmJointWorldPos(
            {
              actorPos: [actors.narrator.x, actors.narrator.y, actors.narrator.z],
              actorYaw: actors.narrator.yaw,
              pose: actors.narrator.pose,
            },
            'R',
            'elbow'
          );
          const nHd = computeActorArmJointWorldPos(
            {
              actorPos: [actors.narrator.x, actors.narrator.y, actors.narrator.z],
              actorYaw: actors.narrator.yaw,
              pose: actors.narrator.pose,
            },
            'R',
            'hand'
          );
          const forearmTarget: [number, number, number] = [
            lerp(nEl[0], nHd[0], 0.68),
            lerp(nEl[1], nHd[1], 0.68),
            lerp(nEl[2], nHd[2], 0.68),
          ];
          const ikStop = solveTwoBoneArmIk({
            side: 'L',
            actorPos: [actors.wife.x, actors.wife.y, actors.wife.z],
            actorYaw: actors.wife.yaw,
            pose: actors.wife.pose,
            targetWorld: forearmTarget,
          });
          const bp = actors.wife.pose;
          actors.wife.pose = {
            ...bp,
            shoulderL: [
              lerp(bp.shoulderL?.[0] ?? 0, ikStop.shoulder[0], interveneIkBlend),
              lerp(bp.shoulderL?.[1] ?? 0, ikStop.shoulder[1], interveneIkBlend),
              lerp(bp.shoulderL?.[2] ?? 0, ikStop.shoulder[2], interveneIkBlend),
            ],
            elbowL: [lerp(bp.elbowL?.[0] ?? -0.4, ikStop.elbow[0], interveneIkBlend), 0, 0],
            ikArmLock: interveneIkBlend > 0.25,
          };
        }
      }
      break;
    }

    case 10: {
      // Bricking corpse inside chimney (s18, s19)
      if (refId === 's18') {
        const placeBodyU = smoothstep(0.0, 0.75, u);
        actors.narrator.x = lerp(0.0, -0.52, placeBodyU);
        actors.wife.x = lerp(0.14, -0.95, placeBodyU);
      }
      break;
    }

    case 11: {
      // Police inspection & cane strike (s20, s21)
      const isS21 = refId === 's21';
      const climbStairsU = isS21 ? smoothstep(0.0, 0.91, u) : 0;
      actors.narrator.x = !isS21 ? lerp(-0.22, -0.34, u) + Math.sin(u * Math.PI * 2) * 0.12 : -0.34;
      actors.narrator.yaw = !isS21
        ? lerp(Math.PI * 0.78, Math.PI * 0.92, smoothstep(0.15, 0.92, u))
        : lerp(Math.PI * 0.42, -Math.PI * 0.62, smoothstep(0.38, 0.56, u));
      actors.officer1.x = lerp(0.18, 0.42, climbStairsU);
      actors.officer1.y = lerp(0, 0.14, climbStairsU);
      if (isS21) {
        actors.officer1.yaw = -Math.PI * 0.42;
      }
      actors.officer2.x = lerp(0.46, 0.92, climbStairsU);
      actors.officer2.y = lerp(0, 0.32, climbStairsU);
      actors.officer3.x = lerp(-0.56, 1.18, climbStairsU);
      break;
    }

    case 12:
    default: {
      // Cellar climax: wall collapse & fiery-eyed Cat2 atop corpse head (s22, s23, s24)
      const isS22 = refId === 's22';
      const isS23 = refId === 's23';
      const staggerU = isS22 ? smoothstep(0.0, 0.86, u) : 1;
      const rushU = isS22 ? 0 : isS23 ? smoothstep(0.0, 0.65, u) : 1;
      actors.narrator.x = lerp(-0.34, -0.92, staggerU);
      actors.narrator.z = lerp(-0.62, 0.36, staggerU);
      if (isS22) {
        actors.narrator.yaw = lerp(-Math.PI * 0.52, -Math.PI * 0.18, staggerU);
      }
      actors.officer1.x = lerp(0.42, 0.08, rushU);
      actors.officer1.y = lerp(0.14, 0, rushU);
      actors.officer1.z = lerp(-0.68, -0.58, rushU);
      if (isS22) {
        actors.officer1.yaw = -Math.PI * 0.36;
      }
      actors.officer2.x = lerp(0.92, -1.62, rushU);
      actors.officer2.y = lerp(0.32, 0, rushU);
      actors.officer3.x = lerp(1.18, -1.42, rushU);
      actors.officer3.y = lerp(0.35, 0, rushU);
      break;
    }
  }

  return {
    ...frame,
    actors,
    pluto,
    cat2,
    props,
  };
}

function getBaseVerticalConfig(directive: CameraDirective): VerticalBeatEnvelope {
  const st = directive.shotType;
  if (directive.movement === 'dolly_zoom') {
    return {
      fovMul: 1.32,
      fovBump: 2,
      maxFov: 44,
      pullbackMul: 0.78,
      targetCenterWeight: st === 'contrapicado' || st === 'PE' || st === 'PG' ? 0.42 : 0,
      posFollowWeight: st === 'contrapicado' || st === 'PE' || st === 'PG' ? 0.16 : 0,
    };
  }
  switch (st) {
    case 'GPG':
      return {
        fovMul: 1.44,
        fovBump: 7,
        maxFov: 48,
        pullbackMul: 1.0,
        targetCenterWeight: 0.52,
        posFollowWeight: 0.2,
      };
    case 'PG':
      return {
        fovMul: 1.42,
        fovBump: 6,
        maxFov: 47,
        pullbackMul: 1.0,
        targetCenterWeight: 0.58,
        posFollowWeight: 0.22,
      };
    case 'PE':
    case 'picado':
    case 'contrapicado':
      return {
        fovMul: 1.28,
        fovBump: 3,
        maxFov: 41,
        pullbackMul: 1.0,
        targetCenterWeight: 0.42,
        posFollowWeight: 0.16,
      };
    case 'PA':
    case 'PM':
      return {
        fovMul: 1.24,
        fovBump: 2,
        maxFov: 42,
        pullbackMul: 1.04,
        targetCenterWeight: 0.84,
        posFollowWeight: 0.78,
      };
    case 'OTS':
    case 'contraplano':
      return {
        fovMul: 1.32,
        fovBump: 3,
        maxFov: 44,
        pullbackMul: 1.15,
        targetCenterWeight: 0.48,
        posFollowWeight: 0.12,
      };
    case 'reaccion':
      return {
        fovMul: 1.14,
        fovBump: 0,
        maxFov: 33,
        pullbackMul: 1.02,
        targetCenterWeight: 0.65,
        posFollowWeight: 0.2,
      };
    case 'PP':
    case 'PPP':
    case 'PD':
      return {
        fovMul: 1.12,
        fovBump: 0,
        maxFov: 32,
        pullbackMul: 1.04,
        targetCenterWeight: 0.72,
        posFollowWeight: 0.24,
      };
    case 'POV':
    default:
      return {
        fovMul: 1.18,
        fovBump: 1,
        maxFov: 36,
        pullbackMul: 1.04,
        targetCenterWeight: 0,
        posFollowWeight: 0,
      };
  }
}

function collectCriticalSubjectPoints(
  directive: CameraDirective,
  frame: Pick<TimelineFrameState, 'actors' | 'pluto' | 'cat2' | 'setId' | 'props'>
): Array<[number, number, number]> {
  const st = directive.shotType;
  const keys = new Set<FocusSubjectKey>(
    st === 'POV' ? [directive.focusSubject ?? directive.secondarySubject ?? directive.subject] : [directive.subject]
  );

  if (
    directive.secondarySubject &&
    st !== 'PP' &&
    st !== 'PPP' &&
    st !== 'PD' &&
    st !== 'POV' &&
    st !== 'reaccion' &&
    !(st === 'contrapicado' && directive.secondarySubject.startsWith('prop_'))
  ) {
    keys.add(directive.secondarySubject);
  }

  const pts: Array<[number, number, number]> = [];
  for (const key of keys) {
    if (key === 'prop_wall' && frame.setId === 'cellar' && st === 'PD') {
      // Aim detail bounds at the plastered tomb front strike zone + Narrator's cane/upper profile
      pts.push([-0.68, 1.28, -1.08]);
      if (directive.secondarySubject === 'narrator') {
        const nar = resolveSubjectAnchor('narrator', frame);
        pts.push([nar.position[0], nar.waistY + 0.18, nar.position[2]]);
        pts.push([nar.position[0], nar.headY + 0.08, nar.position[2]]);
      }
      continue;
    }
    const anc = resolveSubjectAnchor(key, frame);
    if (anc.isProp) {
      pts.push([anc.position[0], anc.eyeY, anc.position[2]]);
    } else if (anc.isCat) {
      pts.push([anc.position[0], anc.position[1] + 0.12, anc.position[2]]);
      pts.push([anc.position[0], anc.headY + 0.08, anc.position[2]]);
    } else {
      // Include torso/eye band and full crown of head so contrapicado/closeups never clip skull top
      const lowY = st === 'PG' || st === 'GPG' || st === 'PE' ? anc.position[1] + 0.15 : anc.waistY;
      pts.push([anc.position[0], lowY, anc.position[2]]);
      pts.push([anc.position[0], anc.headY + 0.18, anc.position[2]]);
    }
  }
  return pts;
}

function measureMaxNdcBounds(
  pos: THREE.Vector3,
  target: THREE.Vector3,
  fov: number,
  pts: ReadonlyArray<[number, number, number]>
): { maxAbsX: number; maxAbsY: number; minX: number; maxX: number; minY: number; maxY: number } {
  _reusableCam.aspect = VERTICAL_ASPECT;
  _reusableCam.fov = fov;
  _reusableCam.position.copy(pos);
  _reusableCam.up.set(0, 1, 0);
  _reusableCam.lookAt(target);
  _reusableCam.updateMatrixWorld(true);
  _reusableCam.updateProjectionMatrix();

  let maxAbsX = 0;
  let maxAbsY = 0;
  let minX = 1;
  let maxX = -1;
  let minY = 1;
  let maxY = -1;
  for (const p of pts) {
    _projVec.set(p[0], p[1], p[2]).project(_reusableCam);
    if (_projVec.z > 1) {
      maxAbsX = Math.max(maxAbsX, 2.0);
      maxAbsY = Math.max(maxAbsY, 2.0);
      minY = Math.min(minY, -2.0);
      maxY = Math.max(maxY, 2.0);
    } else {
      maxAbsX = Math.max(maxAbsX, Math.abs(_projVec.x));
      maxAbsY = Math.max(maxAbsY, Math.abs(_projVec.y));
      minX = Math.min(minX, _projVec.x);
      maxX = Math.max(maxX, _projVec.x);
      minY = Math.min(minY, _projVec.y);
      maxY = Math.max(maxY, _projVec.y);
    }
  }
  return { maxAbsX, maxAbsY, minX, maxX, minY, maxY };
}

const UP_AXIS = new THREE.Vector3(0, 1, 0);

interface RoomCameraBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  minY: number;
  maxY: number;
}

const INDOOR_ROOM_BOUNDS: Record<string, RoomCameraBounds> = {
  cell: { minX: -2.1, maxX: 2.35, minZ: -2.25, maxZ: 2.55, minY: 0.38, maxY: 2.48 },
  parlor: { minX: -3.72, maxX: 3.85, minZ: -2.55, maxZ: 3.65, minY: 0.38, maxY: 2.48 },
  fire: { minX: -3.72, maxX: 3.85, minZ: -2.55, maxZ: 3.65, minY: 0.38, maxY: 2.68 },
  tavern: { minX: -3.72, maxX: 3.85, minZ: -2.55, maxZ: 3.65, minY: 0.38, maxY: 2.72 },
  cellar: { minX: -3.72, maxX: 3.85, minZ: -2.55, maxZ: 3.55, minY: 0.38, maxY: 2.48 },
};

const OBSTACLE_TOP_Y: Record<string, number> = {
  desk: 0.78,
  cell_chair: 0.96,
  bed_cot: 0.65,
  bookcase: 2.35,
  armchair: 1.08,
  hearth: 1.95,
  clock: 2.25,
  side_table: 0.85,
  house_corner: 2.8,
  oak_trunk: 3.2,
  stone_bench: 0.6,
  plaster_wall: 2.55,
  canopy_bed: 2.25,
  dresser: 1.25,
  chimney_ruin: 2.6,
  charred_bed: 0.7,
  bar_counter: 1.25,
  barrel_main: 1.2,
  barrel_west: 1.2,
  table_west: 0.8,
  table_east: 0.8,
  chimney_tomb: 2.55,
  workbench: 1.0,
  stairs: 2.45,
  crate: 0.92,
  cask: 1.18,
};

function isPointInsideSetObstacleOrWall(
  x: number,
  y: number,
  z: number,
  setId: string,
  pad = 0.24
): boolean {
  const room = INDOOR_ROOM_BOUNDS[setId];
  if (room) {
    if (x < room.minX || x > room.maxX || z < room.minZ || z > room.maxZ || y > room.maxY) {
      return true;
    }
  }
  const obs = SET_OBSTACLES[setId as SetId] ?? [];
  for (const ob of obs) {
    const topY = OBSTACLE_TOP_Y[ob.id] ?? 1.5;
    if (
      x >= ob.minX - pad &&
      x <= ob.maxX + pad &&
      z >= ob.minZ - pad &&
      z <= ob.maxZ + pad &&
      y <= topY + 0.18
    ) {
      return true;
    }
  }
  return false;
}

function constrainVerticalCameraToSet(
  pos: THREE.Vector3,
  target: THREE.Vector3,
  setId: string,
  reflectBehindWall = false
): void {
  const room = INDOOR_ROOM_BOUNDS[setId];

  // 1. Beat-locked reflection across target.z when the camera would spawn behind an indoor back wall
  // (e.g. actor facing -Z with yaw = PI). Locked per beat in VerticalBeatEnvelope so motion never flips mid-beat.
  if (room && (reflectBehindWall || pos.z < room.minZ - 0.55)) {
    const dz = pos.z - target.z;
    pos.z = dz < 0 ? target.z - dz : target.z + Math.max(1.15, dz);
    if (setId === 'cellar') {
      // Steer reflected cellar cameras cleanly into the open center-left corridor (clear of stairs/cask on +X)
      pos.x = Math.min(pos.x, 0.45);
    }
  }

  // Keep freestanding ruins plaster wall cameras on the front (+Z) side when aiming at wall
  if (setId === 'ruins' && pos.x >= -2.25 && pos.x <= 2.25 && (reflectBehindWall || pos.z < -1.04) && target.z >= -1.55) {
    pos.z = Math.max(-0.78, -0.78 + Math.max(0.15, Math.abs(-1.04 - pos.z) * 0.45));
  }

  if (room) {
    pos.x = clamp(pos.x, room.minX, room.maxX);
    pos.z = clamp(pos.z, room.minZ, room.maxZ);
    pos.y = clamp(pos.y, room.minY, room.maxY);
  } else {
    pos.y = clamp(pos.y, 0.34, 4.2);
  }

  // 2. Smoothly push out of solid furniture/stair/cask/hearth footprints (continuous nearest-edge push, zero sudden vertical pops)
  const obs = SET_OBSTACLES[setId as SetId] ?? [];
  for (const ob of obs) {
    const topY = OBSTACLE_TOP_Y[ob.id] ?? 1.5;
    const pad = 0.22;
    const minX = ob.minX - pad;
    const maxX = ob.maxX + pad;
    const minZ = ob.minZ - pad;
    const maxZ = ob.maxZ + pad;
    if (pos.x > minX && pos.x < maxX && pos.z > minZ && pos.z < maxZ && pos.y <= topY + 0.16) {
      if (ob.id === 'hearth' || ob.id === 'plaster_wall' || ob.id === 'chimney_tomb') {
        pos.z = maxZ;
      } else {
        const dFront = maxZ - pos.z;
        const dLeft = pos.x - minX;
        const dRight = maxX - pos.x;
        if (dLeft <= dFront && dLeft <= dRight && (!room || minX >= room.minX)) {
          pos.x = minX;
        } else if (dRight <= dFront && (!room || maxX <= room.maxX)) {
          pos.x = maxX;
        } else {
          pos.z = maxZ;
        }
      }
    }
  }

  if (room) {
    pos.x = clamp(pos.x, room.minX, room.maxX);
    pos.z = clamp(pos.z, room.minZ, room.maxZ);
    pos.y = clamp(pos.y, room.minY, room.maxY);
  }
}

function applyVerticalEnvelope(
  sample: ResolvedCameraSample,
  directive: CameraDirective,
  frame: Pick<TimelineFrameState, 'actors' | 'pluto' | 'cat2' | 'setId' | 'props'>,
  env: VerticalBeatEnvelope,
  beatProgress = 0.5,
  skipConstrain = false
): ResolvedCameraSample {
  const target = new THREE.Vector3(...sample.target);
  const pos = new THREE.Vector3(...sample.position);
  const pts = collectCriticalSubjectPoints(directive, frame);
  const st = directive.shotType;
  const mv = directive.movement;
  const u = clamp(beatProgress, 0, 1);
  const eased = evaluateCinemaEase(u, directive.ease);

  // Over-the-shoulder / contraplano in narrow 9:16:
  // If authored with explicitPos, preserve room-safe authored staging; otherwise place behind fg ONLY if clear of walls/stairs
  if ((st === 'OTS' || st === 'contraplano') && directive.secondarySubject) {
    if (directive.explicitPos && directive.explicitEndPos) {
      if (pts.length >= 1 && env.targetCenterWeight > 0) {
        let sumX = 0;
        let sumZ = 0;
        for (const p of pts) {
          sumX += p[0];
          sumZ += p[2];
        }
        const cx = sumX / pts.length;
        const cz = sumZ / pts.length;
        target.x += (cx - target.x) * Math.min(0.85, env.targetCenterWeight * 1.35);
        target.z += (cz - target.z) * Math.min(0.85, env.targetCenterWeight * 1.35);
      }
    } else {
      const bg = resolveSubjectAnchor(directive.subject, frame);
      const fg = resolveSubjectAnchor(directive.secondarySubject, frame);
      const toBgX = bg.position[0] - fg.position[0];
      const toBgZ = bg.position[2] - fg.position[2];
      const sep = Math.hypot(toBgX, toBgZ) || 1.2;
      const dirX = toBgX / sep;
      const dirZ = toBgZ / sep;
      const perpX = -dirZ * directive.axisSide;
      const perpZ = dirX * directive.axisSide;
      const behindFg = 1.08 * env.pullbackMul;
      const sideOffset = 0.24 * Math.min(1.25, env.pullbackMul);

      const candX = fg.position[0] - dirX * behindFg + perpX * sideOffset;
      const candY = Math.max(bg.eyeY, fg.eyeY) + 0.06;
      const candZ = fg.position[2] - dirZ * behindFg + perpZ * sideOffset;

      target.set(
        lerp(bg.position[0], fg.position[0], 0.28),
        lerp(bg.eyeY - 0.04, fg.eyeY - 0.06, 0.25),
        lerp(bg.position[2], fg.position[2], 0.28)
      );

      if (isPointInsideSetObstacleOrWall(candX, candY, candZ, frame.setId, 0.26)) {
        // Behind-shoulder collides with back wall, hearth, or staircase -> place cleanly on open +Z front 3/4 reverse
        const midX = (bg.position[0] + fg.position[0]) * 0.5;
        const midZ = (bg.position[2] + fg.position[2]) * 0.5;
        target.set(
          midX,
          lerp(bg.eyeY - 0.04, fg.eyeY - 0.06, 0.35),
          midZ
        );
        const frontZ = Math.max(bg.position[2], fg.position[2]) + Math.max(1.85, behindFg * 1.35);
        pos.set(
          clamp(midX + directive.axisSide * 0.28, -1.6, 0.65),
          candY,
          frontZ
        );
      } else {
        pos.set(candX, candY, candZ);
      }
    }
  } else if (
    pts.length >= 1 &&
    env.targetCenterWeight > 0 &&
    !(st === 'PD' && directive.subject === 'prop_wall' && directive.explicitTarget && directive.explicitEndTarget)
  ) {
    let sumX = 0;
    let sumZ = 0;
    for (const p of pts) {
      sumX += p[0];
      sumZ += p[2];
    }
    const cx = sumX / pts.length;
    const cz = sumZ / pts.length;
    const shiftX = cx - target.x;
    const shiftZ = cz - target.z;
    target.x += shiftX * env.targetCenterWeight;
    target.z += shiftZ * env.targetCenterWeight;
    pos.x += shiftX * env.posFollowWeight;
    pos.z += shiftZ * env.posFollowWeight;
  }

  const isOts = st === 'OTS' || st === 'contraplano';
  const usedSynthOts = isOts && Boolean(directive.secondarySubject) && !(directive.explicitPos && directive.explicitEndPos);
  const offset = pos.clone().sub(target);
  if (!usedSynthOts) {
    offset.multiplyScalar(env.pullbackMul);
  }

  const explicitTravel =
    directive.explicitPos && directive.explicitEndPos
      ? Math.hypot(
          directive.explicitEndPos[0] - directive.explicitPos[0],
          directive.explicitEndPos[1] - directive.explicitPos[1],
          directive.explicitEndPos[2] - directive.explicitPos[2]
        )
      : 0;
  const hasLargeExplicitTravel = explicitTravel > 1.35;

  // Expressive vertical-native choreography: curved 3D parallax arc, subtle crane reveal, and purposeful push/pull
  let fovMotionDelta = 0;

  if (mv !== 'dolly_zoom' && st !== 'POV') {
    const isPullOut = mv === 'dolly_out' || mv === 'crane_up';
    const isPushIn = mv === 'dolly_in';
    const dollyScale = hasLargeExplicitTravel
      ? isPullOut
        ? lerp(0.99, 1.02, eased)
        : lerp(1.02, 0.96, eased)
      : isOts
      ? lerp(1.08, 0.92, eased)
      : isPullOut
      ? lerp(0.93, 1.08, eased)
      : isPushIn
      ? lerp(1.08, 0.85, eased)
      : lerp(1.05, 0.89, eased);
    offset.multiplyScalar(dollyScale);

    const arcDir =
      mv === 'truck_left' || mv === 'pan'
        ? -1
        : mv === 'truck_right'
        ? 1
        : directive.axisSide;
    const arcSpan = hasLargeExplicitTravel
      ? 0.05
      : isOts
      ? 0.05
      : mv === 'crane_up' || mv === 'crane_down' || mv === 'arc'
      ? 0.08
      : st === 'PG' || st === 'GPG' || st === 'PE'
      ? 0.1
      : 0.1;
    offset.applyAxisAngle(UP_AXIS, lerp(-arcSpan, arcSpan, eased) * arcDir);

    const verticalGlide =
      st === 'contrapicado' || mv === 'crane_up'
        ? lerp(-0.1, 0.14, eased)
        : st === 'PG' || st === 'GPG' || st === 'PE' || st === 'picado' || mv === 'crane_down'
        ? lerp(0.15, -0.09, eased)
        : lerp(0.05, -0.04, eased);
    offset.y += verticalGlide;

    const baseFovSpan = directive.fovEnd - directive.fovStart;
    const fovDir =
      Math.abs(baseFovSpan) > 0.15
        ? Math.sign(baseFovSpan)
        : isPullOut
        ? 1
        : -1;
    const fovAmp = isOts ? 0.5 : isPushIn ? 0.85 : isPullOut ? 0.8 : 0.6;
    fovMotionDelta = fovDir * lerp(-fovAmp, fovAmp, eased);
  }

  pos.copy(target).add(offset);
  const liftY = env.targetLiftY ?? 0;
  if (liftY !== 0) {
    target.y += liftY;
    pos.y += liftY * 0.2;
  }
  if (!skipConstrain) {
    constrainVerticalCameraToSet(pos, target, frame.setId, env.reflectBehindWall);
  }

  const minFov = mv === 'dolly_zoom' ? 18 : 20;
  const fov = clamp(sample.fov * env.fovMul + env.fovBump + fovMotionDelta, minFov, env.maxFov);

  const focusAnchor = resolveSubjectAnchor(directive.focusSubject, frame);
  const focusPt = new THREE.Vector3(focusAnchor.position[0], focusAnchor.eyeY, focusAnchor.position[2]);
  const focusDistance = Math.max(0.35, pos.distanceTo(focusPt));

  return {
    position: [pos.x, pos.y, pos.z],
    target: [target.x, target.y, target.z],
    fov,
    roll: sample.roll,
    focusDistance,
    aimHeightBand: sample.aimHeightBand,
  };
}

/**
 * Computes and caches ONE constant optical envelope per DirectedBeat across [0.05, 0.5, 0.98].
 * Locking pullbackMul, fovMul, fovBump, and targetCenterWeight across the whole beat eliminates
 * per-frame zoom-in / zoom-out pumping while keeping subjects cleanly inside 9:16.
 */
export function getVerticalBeatEnvelope(
  beat: DirectedBeat,
  evalWorkingFrameAt: (t: number) => TimelineFrameState,
  cacheNamespace = 'default'
): VerticalBeatEnvelope {
  let byNs = BEAT_ENVELOPE_CACHE.get(beat);
  if (byNs) {
    const hit = byNs.get(cacheNamespace);
    if (hit) return hit;
  } else {
    byNs = new Map();
    BEAT_ENVELOPE_CACHE.set(beat, byNs);
  }

  const base = getBaseVerticalConfig(beat.camera);
  const anchorUs = [0.05, 0.5, 0.98];
  const samples = anchorUs.map((u) => {
    const tU = lerp(beat.tStart, beat.tEnd, u);
    const frameU = evalWorkingFrameAt(tU);
    const rawU = evaluateCameraDirective(beat.camera, u, tU, frameU);
    const ptsU = collectCriticalSubjectPoints(beat.camera, frameU);
    return { u, frameU, rawU, ptsU };
  });

  const isDollyBeat =
    beat.camera.movement === 'dolly_in' ||
    beat.camera.movement === 'dolly_out' ||
    beat.camera.movement === 'dolly_zoom';
  const isDollyDistanceMonotonic = (env: VerticalBeatEnvelope): boolean => {
    if (!isDollyBeat) return true;
    let distSign = 0;
    let prevDist = 0;
    for (let i = 0; i <= 9; i++) {
      const u = 0.05 + i * 0.1;
      const tU = lerp(beat.tStart, beat.tEnd, u);
      const frameU = evalWorkingFrameAt(tU);
      const rawU = evaluateCameraDirective(beat.camera, u, tU, frameU);
      const adapted = applyVerticalEnvelope(rawU, beat.camera, frameU, env, u);
      const d = Math.hypot(
        adapted.position[0] - adapted.target[0],
        adapted.position[1] - adapted.target[1],
        adapted.position[2] - adapted.target[2]
      );
      if (i > 0) {
        const dd = d - prevDist;
        if (Math.abs(dd) > 0.045) {
          const ds = Math.sign(dd);
          if (distSign === 0) distSign = ds;
          else if (ds !== distSign) return false;
        }
      }
      prevDist = d;
    }
    return true;
  };

  const room = INDOOR_ROOM_BOUNDS[beat.setId];
  let chosen: VerticalBeatEnvelope = { ...base };
  let bestGlobalScore = Infinity;
  for (let step = 0; step <= 35; step++) {
    const rawCandidate: VerticalBeatEnvelope = {
      ...base,
      pullbackMul: base.pullbackMul * (1 + step * 0.032),
      fovBump: step * 0.55,
      maxFov: Math.min(47, base.maxFov + step * 0.35),
      reflectBehindWall: false,
    };

    // Lock behind-wall reflection across the whole beat whenever any anchor sample crosses the back wall
    // (or in cellar, crosses behind chimney_tomb while aiming toward cellar interior)
    let needsWallReflect = false;
    if (room || beat.setId === 'ruins') {
      for (const s of samples) {
        const pre = applyVerticalEnvelope(s.rawU, beat.camera, s.frameU, rawCandidate, s.u, true);
        if (
          (room && (
            pre.position[2] < room.minZ - 0.08 ||
            (beat.setId === 'cellar' && pre.position[2] < -1.15 && pre.target[2] >= -1.45 && pre.position[0] < -0.1)
          )) ||
          (beat.setId === 'ruins' && pre.position[0] >= -2.25 && pre.position[0] <= 2.25 && pre.position[2] < -1.04 && pre.target[2] >= -1.55)
        ) {
          needsWallReflect = true;
          break;
        }
      }
    }

    const baseCandidate: VerticalBeatEnvelope = {
      ...rawCandidate,
      reflectBehindWall: needsWallReflect,
      targetLiftY: 0,
    };
    const liftSteps = [0, 0.08, 0.15, 0.21, 0.28, 0.36, 0.46, 0.58, 0.72, 0.86];
    let stepMatched = false;
    for (const liftY of liftSteps) {
      const candidate: VerticalBeatEnvelope = {
        ...baseCandidate,
        targetLiftY: liftY,
      };
      let allFit = true;
      let worstPenalty = 0;
      for (const s of samples) {
        const adapted = applyVerticalEnvelope(s.rawU, beat.camera, s.frameU, candidate, s.u);
        const bounds = measureMaxNdcBounds(
          new THREE.Vector3(...adapted.position),
          new THREE.Vector3(...adapted.target),
          adapted.fov,
          s.ptsU
        );
        const xOver = Math.max(0, bounds.maxAbsX - 0.76);
        const yBotOver = Math.max(0, -0.86 - bounds.minY);
        const yTopOver = Math.max(0, bounds.maxY - VERTICAL_SUBTITLE_SAFE_MAX_NDC_Y);
        worstPenalty = Math.max(worstPenalty, yTopOver * 8.0 + yBotOver * 1.0 + xOver * 1.2);
        if (xOver > 0 || yBotOver > 0 || yTopOver > 0) {
          allFit = false;
        }
      }
      if (allFit) {
        if (isDollyDistanceMonotonic(candidate)) {
          chosen = candidate;
          stepMatched = true;
          break;
        }
        // If room wall bounds clamped pullback mid-beat on a dolly shot, trade excess pullback for FOV widening
        let foundWallFree = false;
        for (const pullRatio of [0.88, 0.8, 0.72, 0.64]) {
          const traded: VerticalBeatEnvelope = {
            ...candidate,
            pullbackMul: candidate.pullbackMul * pullRatio,
            fovBump: candidate.fovBump + (1 - pullRatio) * 22,
            maxFov: Math.min(48, Math.max(candidate.maxFov, 46)),
          };
          let tradedFit = true;
          for (const s of samples) {
            const adapted = applyVerticalEnvelope(s.rawU, beat.camera, s.frameU, traded, s.u);
            const bounds = measureMaxNdcBounds(
              new THREE.Vector3(...adapted.position),
              new THREE.Vector3(...adapted.target),
              adapted.fov,
              s.ptsU
            );
            if (
              bounds.maxAbsX > 0.76 ||
              bounds.minY < -0.86 ||
              bounds.maxY > VERTICAL_SUBTITLE_SAFE_MAX_NDC_Y
            ) {
              tradedFit = false;
              break;
            }
          }
          if (tradedFit && isDollyDistanceMonotonic(traded)) {
            chosen = traded;
            stepMatched = true;
            foundWallFree = true;
            break;
          }
        }
        if (foundWallFree) break;
        worstPenalty += 0.35;
      }
      if (worstPenalty < bestGlobalScore) {
        bestGlobalScore = worstPenalty;
        chosen = candidate;
      }
    }
    if (stepMatched) break;
  }

  byNs.set(cacheNamespace, chosen);
  return chosen;
}

/**
 * Adapts a resolved 16:9 camera sample into true 9:16 vertical cinematography.
 * When `beatEnvelope` is supplied (standard path), applies a beat-locked constant lens & pullback
 * combined with smooth beat-monotonic camera choreography (parallax arc + depth travel).
 */
export function recomposeCameraSampleForVertical(
  sample: ResolvedCameraSample,
  directive: CameraDirective,
  frame: Pick<TimelineFrameState, 'actors' | 'pluto' | 'cat2' | 'setId' | 'props'>,
  beatEnvelope?: VerticalBeatEnvelope,
  beatProgress = 0.5
): ResolvedCameraSample {
  if (beatEnvelope) {
    return applyVerticalEnvelope(sample, directive, frame, beatEnvelope, beatProgress);
  }

  const base = getBaseVerticalConfig(directive);
  const initialAdapted = applyVerticalEnvelope(sample, directive, frame, base, beatProgress);
  const pts = collectCriticalSubjectPoints(directive, frame);
  if (pts.length === 0) return initialAdapted;

  const b = measureMaxNdcBounds(
    new THREE.Vector3(...initialAdapted.position),
    new THREE.Vector3(...initialAdapted.target),
    initialAdapted.fov,
    pts
  );
  const topOverflow = Math.max(0, b.maxY - VERTICAL_SUBTITLE_SAFE_MAX_NDC_Y);
  const overflowRatio = Math.max(1, b.maxAbsX / 0.78, Math.abs(b.minY) / 0.86, 1 + topOverflow * 0.7);
  if (overflowRatio <= 1.001 && topOverflow <= 0.001) return initialAdapted;

  // Smooth C^0 analytical fit without discrete loop steps, keeping subjects below top subtitle safe zone
  const smoothEnv: VerticalBeatEnvelope = {
    ...base,
    pullbackMul: base.pullbackMul * Math.pow(overflowRatio, 0.75),
    fovBump: Math.min(7, (overflowRatio - 1) * 12),
    maxFov: Math.min(45, base.maxFov + 5),
    targetLiftY: clamp(topOverflow * 1.15, 0, 0.72),
  };
  return applyVerticalEnvelope(sample, directive, frame, smoothEnv, beatProgress);
}

/**
 * Adapts a raw timeline camera (used by classic_before or raw evaluateTimeline) for 9:16
 * using smooth continuous framing without discrete step pops.
 */
export function recomposeBaseCameraForVertical(
  frame: TimelineFrameState
): Pick<TimelineFrameState, 'cameraPos' | 'cameraTarget' | 'fov'> {
  const dummyDirective: CameraDirective = {
    shotType:
      frame.shot.shotSize === 'PG'
        ? 'PG'
        : frame.shot.shotSize === 'PE'
        ? 'PE'
        : frame.shot.shotSize === 'PD'
        ? 'PD'
        : frame.shot.shotSize === 'PP'
        ? 'PP'
        : 'PM',
    movement: 'dolly_in',
    subject: frame.actors.narrator.visible
      ? 'narrator'
      : frame.cat2.visible
      ? 'cat2'
      : frame.pluto.visible
      ? 'pluto'
      : 'wife',
    secondarySubject: frame.actors.wife.visible
      ? 'wife'
      : frame.pluto.visible
      ? 'pluto'
      : frame.cat2.visible
      ? 'cat2'
      : undefined,
    axisSide: 1,
    lensMm: 35,
    fovStart: frame.fov,
    fovEnd: frame.fov,
    ease: 'linear',
    durationSec: 1,
    intensity: 0.8,
    focusSubject: 'narrator',
  };

  const adapted = recomposeCameraSampleForVertical(
    {
      position: frame.cameraPos,
      target: frame.cameraTarget,
      fov: frame.fov,
      roll: frame.cameraRoll,
      focusDistance: 3.0,
      aimHeightBand: 'eyes',
    },
    dummyDirective,
    frame
  );

  return {
    cameraPos: adapted.position,
    cameraTarget: adapted.target,
    fov: adapted.fov,
  };
}
