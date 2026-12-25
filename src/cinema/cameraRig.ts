import * as THREE from 'three';
import gsap from 'gsap';
import CameraControls from 'camera-controls';
import type {
  ActorSlotKey,
  CameraDirective,
  CinemaEaseId,
  CinemaShotType,
  FocusSubjectKey,
} from './types';
import type { TimelineFrameState } from '../studio/timeline';

let cameraControlsInstalled = false;

export function ensureCameraControlsInstalled() {
  if (!cameraControlsInstalled) {
    CameraControls.install({ THREE });
    cameraControlsInstalled = true;
  }
}

export interface ResolvedCameraSample {
  position: [number, number, number];
  target: [number, number, number];
  fov: number;
  roll: number;
  focusDistance: number;
  aimHeightBand: 'eyes' | 'head' | 'waist_to_head' | 'full_body' | 'detail' | 'environment';
}

export interface SubjectAnchor {
  position: [number, number, number];
  yaw: number;
  eyeY: number;
  headY: number;
  waistY: number;
  handY: number;
  isCat: boolean;
  isProp: boolean;
}

const DEFAULT_PROP_ANCHORS: Record<string, [number, number, number]> = {
  prop_knife: [0.65, 0.08, 0.72],
  prop_axe: [0.22, 0.24, 0.35],
  prop_wall: [-1.0, 1.32, -1.45],
  prop_bottle: [0.12, 1.08, 0.42],
};

/**
 * Evaluates a deterministic eased progress u in [0, 1] using GSAP easing curves
 * so live playback and deterministic frame-by-frame MP4 rendering match identically.
 */
export function evaluateCinemaEase(uRaw: number, easeId: CinemaEaseId = 'power2.inOut'): number {
  const u = Math.max(0, Math.min(1, uRaw));
  if (easeId === 'linear') return u;
  try {
    const fn = gsap.parseEase(easeId);
    if (typeof fn === 'function') {
      return Math.max(0, Math.min(1, fn(u)));
    }
  } catch {
    // Fallback to smoothstep if ease string unavailable
  }
  return u * u * (3 - 2 * u);
}

export function resolveSubjectAnchor(
  key: FocusSubjectKey,
  frame: Pick<TimelineFrameState, 'actors' | 'pluto' | 'cat2' | 'setId'> & {
    props?: Partial<TimelineFrameState['props']>;
  }
): SubjectAnchor {
  if (key === 'pluto' || key === 'cat2') {
    const cat = frame[key];
    return {
      position: [cat.x, cat.y, cat.z],
      yaw: cat.yaw,
      eyeY: cat.y + 0.48,
      headY: cat.y + 0.5,
      waistY: cat.y + 0.28,
      handY: cat.y + 0.25,
      isCat: true,
      isProp: false,
    };
  }
  if (key.startsWith('prop_')) {
    const fallback = DEFAULT_PROP_ANCHORS[key] ?? [0, 0.9, 0];
    const n = frame.actors.narrator;
    if (key === 'prop_bottle' && n.visible) {
      const hx = n.x + Math.sin(n.yaw) * 0.32;
      const hz = n.z + Math.cos(n.yaw) * 0.32;
      return {
        position: [hx, n.y + 1.08, hz],
        yaw: n.yaw,
        eyeY: n.y + 1.12,
        headY: n.y + 1.12,
        waistY: n.y + 1.05,
        handY: n.y + 1.05,
        isCat: false,
        isProp: true,
      };
    }
    if (key === 'prop_knife' && n.visible && n.heldProp === 'knife') {
      const hx = n.x + Math.sin(n.yaw) * 0.28 - Math.cos(n.yaw) * 0.16;
      const hz = n.z + Math.cos(n.yaw) * 0.28 + Math.sin(n.yaw) * 0.16;
      return {
        position: [hx, n.y + 1.02, hz],
        yaw: n.yaw,
        eyeY: n.y + 1.04,
        headY: n.y + 1.04,
        waistY: n.y + 1.0,
        handY: n.y + 1.0,
        isCat: false,
        isProp: true,
      };
    }
    if (key === 'prop_axe' && n.visible && n.heldProp === 'axe') {
      const hx = n.x + Math.sin(n.yaw) * 0.32 - Math.cos(n.yaw) * 0.18;
      const hz = n.z + Math.cos(n.yaw) * 0.32 + Math.sin(n.yaw) * 0.18;
      return {
        position: [hx, n.y + 1.24, hz],
        yaw: n.yaw,
        eyeY: n.y + 1.26,
        headY: n.y + 1.26,
        waistY: n.y + 1.18,
        handY: n.y + 1.18,
        isCat: false,
        isProp: true,
      };
    }
    if (key === 'prop_axe' && frame.props?.axeOnFloor) {
      return {
        position: [0.22, 0.14, 0.35],
        yaw: 0,
        eyeY: 0.18,
        headY: 0.18,
        waistY: 0.14,
        handY: 0.14,
        isCat: false,
        isProp: true,
      };
    }
    return {
      position: fallback,
      yaw: 0,
      eyeY: fallback[1],
      headY: fallback[1],
      waistY: fallback[1],
      handY: fallback[1],
      isCat: false,
      isProp: true,
    };
  }
  const actor = frame.actors[key as ActorSlotKey] ?? frame.actors.narrator;
  const isSeated = frame.setId === 'cell' && key === 'narrator';
  const yBase = actor.y;
  const pelvisOffsetY = actor.pose?.pelvisOffsetY ?? 0;
  const pelvisPitch = Math.abs(actor.pose?.pelvis?.[0] ?? 0);
  const proneBlend = Math.max(0, Math.min(1, (pelvisPitch - 0.35) / 1.1));
  const dropY = Math.max(0, -pelvisOffsetY * 0.92 + proneBlend * 0.92);
  const eyeY = Math.max(yBase + 0.34, yBase + (isSeated ? 1.46 : 1.54) - dropY);
  const headY = Math.max(yBase + 0.36, yBase + (isSeated ? 1.49 : 1.58) - dropY);
  const waistY = Math.max(yBase + 0.22, yBase + (isSeated ? 1.04 : 1.08) - dropY * 0.72);
  const handY = Math.max(yBase + 0.2, yBase + (isSeated ? 1.02 : 1.05) - dropY * 0.68);
  return {
    position: [actor.x, actor.y, actor.z],
    yaw: actor.yaw,
    eyeY,
    headY,
    waistY,
    handY,
    isCat: false,
    isProp: false,
  };
}

/**
 * Computes cinematographic camera placement & target from shot grammar.
 * Explicitly bans default chest-centered static framing by targeting eye-line,
 * head, full body, hand/prop detail, or architectural spatial composition.
 */
export function resolveShotFraming(
  directive: CameraDirective,
  frame: Pick<TimelineFrameState, 'actors' | 'pluto' | 'cat2' | 'setId'>
): {
  startPos: [number, number, number];
  endPos: [number, number, number];
  startTarget: [number, number, number];
  endTarget: [number, number, number];
  aimHeightBand: ResolvedCameraSample['aimHeightBand'];
} {
  const primary = resolveSubjectAnchor(directive.subject, frame);
  const secondary = directive.secondarySubject
    ? resolveSubjectAnchor(directive.secondarySubject, frame)
    : null;

  if (
    directive.explicitPos &&
    directive.explicitEndPos &&
    directive.explicitTarget &&
    directive.explicitEndTarget
  ) {
    return {
      startPos: directive.explicitPos,
      endPos: directive.explicitEndPos,
      startTarget: directive.explicitTarget,
      endTarget: directive.explicitEndTarget,
      aimHeightBand:
        directive.shotType === 'PD'
          ? 'detail'
          : directive.shotType === 'PG' || directive.shotType === 'GPG'
          ? 'environment'
          : 'eyes',
    };
  }

  const fwdX = Math.sin(primary.yaw);
  const fwdZ = Math.cos(primary.yaw);
  const rightX = Math.cos(primary.yaw) * directive.axisSide;
  const rightZ = -Math.sin(primary.yaw) * directive.axisSide;

  let dist = 2.6;
  let sideOffset = 0.45 * directive.axisSide;
  let camY = primary.eyeY + 0.08;
  let targetY = primary.eyeY;
  let aimHeightBand: ResolvedCameraSample['aimHeightBand'] = 'eyes';
  let startTarget: [number, number, number] = [primary.position[0], targetY, primary.position[2]];

  const st: CinemaShotType = directive.shotType;

  if (st === 'GPG') {
    dist = 7.4;
    sideOffset = 2.4 * directive.axisSide;
    camY = 3.85;
    targetY = 1.05;
    aimHeightBand = 'environment';
    startTarget = [0, targetY, -0.35];
  } else if (st === 'PG') {
    dist = 5.4;
    sideOffset = 1.65 * directive.axisSide;
    camY = 2.65;
    targetY = primary.isCat ? 0.55 : 1.15;
    aimHeightBand = 'environment';
    startTarget = secondary
      ? [
          (primary.position[0] + secondary.position[0]) * 0.5,
          targetY,
          (primary.position[2] + secondary.position[2]) * 0.5,
        ]
      : [primary.position[0] * 0.5, targetY, primary.position[2] * 0.5];
  } else if (st === 'PE') {
    dist = 3.5;
    sideOffset = 0.85 * directive.axisSide;
    camY = primary.position[1] + 1.38;
    targetY = primary.position[1] + 0.92;
    aimHeightBand = 'full_body';
    startTarget = [primary.position[0], targetY, primary.position[2]];
  } else if (st === 'PA') {
    // Plano americano (mid-thigh up, classic tension framing)
    dist = 2.65;
    sideOffset = 0.62 * directive.axisSide;
    camY = primary.eyeY - 0.12;
    targetY = primary.waistY + 0.24; // Avoids dead-center chest lock; weights head + hands
    aimHeightBand = 'waist_to_head';
    startTarget = [primary.position[0], targetY, primary.position[2]];
  } else if (st === 'PM') {
    // Plano medio framed on eye-line / upper shoulders (never chest-center)
    dist = 1.95;
    sideOffset = 0.42 * directive.axisSide;
    camY = primary.eyeY - 0.04;
    targetY = primary.eyeY - 0.12;
    aimHeightBand = 'eyes';
    startTarget = [primary.position[0], targetY, primary.position[2]];
  } else if (st === 'PP') {
    dist = primary.isCat ? 0.72 : 1.08;
    sideOffset = (primary.isCat ? 0.22 : 0.34) * directive.axisSide;
    camY = primary.eyeY + 0.03;
    targetY = primary.eyeY - 0.02;
    aimHeightBand = 'head';
    startTarget = [
      primary.position[0] + fwdX * 0.06,
      targetY,
      primary.position[2] + fwdZ * 0.06,
    ];
  } else if (st === 'PPP') {
    dist = primary.isCat ? 0.48 : 0.68;
    sideOffset = 0.14 * directive.axisSide;
    camY = primary.eyeY + 0.01;
    targetY = primary.eyeY;
    aimHeightBand = 'eyes';
    startTarget = [
      primary.position[0] + fwdX * 0.08,
      targetY,
      primary.position[2] + fwdZ * 0.08,
    ];
  } else if (st === 'OTS' || st === 'contraplano') {
    // Over-the-shoulder framing looking past secondary (foreground shoulder) to primary (speaker/reactor)
    const fg = secondary ?? primary;
    const bg = primary;
    const toBgX = bg.position[0] - fg.position[0];
    const toBgZ = bg.position[2] - fg.position[2];
    const sep = Math.hypot(toBgX, toBgZ) || 1.5;
    const dirX = toBgX / sep;
    const dirZ = toBgZ / sep;
    const perpX = -dirZ * directive.axisSide;
    const perpZ = dirX * directive.axisSide;
    const shoulderDistBehind = 0.72;
    const shoulderSideOffset = 0.44;
    const startPos: [number, number, number] = [
      fg.position[0] - dirX * shoulderDistBehind + perpX * shoulderSideOffset,
      fg.eyeY - 0.02,
      fg.position[2] - dirZ * shoulderDistBehind + perpZ * shoulderSideOffset,
    ];
    startTarget = [bg.position[0], bg.eyeY - 0.03, bg.position[2]];
    const endPos = applyMovementEndpoint(startPos, startTarget, directive);
    return {
      startPos,
      endPos: endPos.pos,
      startTarget,
      endTarget: endPos.target,
      aimHeightBand: 'eyes',
    };
  } else if (st === 'POV') {
    // Subjective view from near primary's eyes toward secondary
    const lookAnchor = secondary ?? resolveSubjectAnchor('prop_wall', frame);
    const startPos: [number, number, number] = [
      primary.position[0] + fwdX * 0.24,
      primary.eyeY,
      primary.position[2] + fwdZ * 0.24,
    ];
    startTarget = [lookAnchor.position[0], lookAnchor.eyeY, lookAnchor.position[2]];
    const endPos = applyMovementEndpoint(startPos, startTarget, directive);
    return {
      startPos,
      endPos: endPos.pos,
      startTarget,
      endTarget: endPos.target,
      aimHeightBand: 'eyes',
    };
  } else if (st === 'PD') {
    // Detail shot focused on feline face/eyes, prop, or hand
    dist = primary.isCat ? 0.78 : 0.85;
    sideOffset = (primary.isCat ? 0.2 : 0.24) * directive.axisSide;
    camY = primary.isCat
      ? primary.eyeY + 0.09
      : primary.isProp
      ? primary.position[1] + 0.16
      : primary.handY + 0.12;
    targetY = primary.isCat
      ? primary.eyeY - 0.04
      : primary.isProp
      ? primary.position[1]
      : primary.handY;
    aimHeightBand = 'detail';
    startTarget = [
      primary.position[0] + (primary.isCat ? fwdX * 0.12 : 0),
      targetY,
      primary.position[2] + (primary.isCat ? fwdZ * 0.12 : 0),
    ];
  } else if (st === 'picado') {
    dist = 3.2;
    sideOffset = 0.75 * directive.axisSide;
    camY = primary.headY + 1.45;
    targetY = primary.eyeY - 0.15;
    aimHeightBand = 'head';
    startTarget = [primary.position[0], targetY, primary.position[2]];
  } else if (st === 'contrapicado') {
    dist = 2.35;
    sideOffset = 0.52 * directive.axisSide;
    camY = primary.position[1] + 0.78; // Low dramatic angle looking up at head/eyes with overhead headroom
    targetY = primary.headY - 0.04;
    aimHeightBand = 'head';
    startTarget = [primary.position[0], targetY, primary.position[2]];
  } else if (st === 'reaccion') {
    dist = 1.28;
    sideOffset = -0.38 * directive.axisSide;
    camY = primary.eyeY + 0.05;
    targetY = primary.eyeY - 0.03;
    aimHeightBand = 'head';
    startTarget = [primary.position[0], targetY, primary.position[2]];
  }

  const startPos: [number, number, number] = [
    primary.position[0] + fwdX * dist + rightX * sideOffset,
    camY,
    primary.position[2] + fwdZ * dist + rightZ * sideOffset,
  ];
  if (directive.targetOffset) {
    startTarget = [
      startTarget[0] + directive.targetOffset[0],
      startTarget[1] + directive.targetOffset[1],
      startTarget[2] + directive.targetOffset[2],
    ];
  }
  if (directive.compositionRule && directive.compositionRule !== 'center' && aimHeightBand !== 'detail') {
    const viewX = startTarget[0] - startPos[0];
    const viewZ = startTarget[2] - startPos[2];
    const viewDist = Math.hypot(viewX, viewZ) || 1;
    // Camera-right vector in XZ plane; shifting target camera-right places subject in left third (and vice versa)
    const camRightX = -viewZ / viewDist;
    const camRightZ = viewX / viewDist;
    const thirdShift = (directive.compositionRule === 'left_third' ? 1 : -1) * Math.min(0.42, viewDist * 0.14);
    startTarget = [
      startTarget[0] + camRightX * thirdShift,
      startTarget[1],
      startTarget[2] + camRightZ * thirdShift,
    ];
  }
  const end = applyMovementEndpoint(startPos, startTarget, directive);
  return {
    startPos,
    endPos: end.pos,
    startTarget,
    endTarget: end.target,
    aimHeightBand,
  };
}

function applyMovementEndpoint(
  startPos: [number, number, number],
  startTarget: [number, number, number],
  directive: CameraDirective
): { pos: [number, number, number]; target: [number, number, number] } {
  const amp = Math.max(0.15, Math.min(1.5, directive.intensity));
  const dirVec = new THREE.Vector3(
    startTarget[0] - startPos[0],
    startTarget[1] - startPos[1],
    startTarget[2] - startPos[2]
  );
  const dist = dirVec.length() || 1;
  const fwd = dirVec.clone().divideScalar(dist);
  const right = new THREE.Vector3().crossVectors(fwd, new THREE.Vector3(0, 1, 0)).normalize();

  const endPos = new THREE.Vector3(...startPos);
  const endTgt = new THREE.Vector3(...startTarget);

  switch (directive.movement) {
    case 'dolly_in':
      endPos.addScaledVector(fwd, Math.min(dist * 0.48, 1.35 * amp));
      break;
    case 'dolly_out':
      endPos.addScaledVector(fwd, -1.25 * amp);
      break;
    case 'tracking':
      endPos.addScaledVector(right, 0.85 * directive.axisSide * amp);
      endTgt.addScaledVector(right, 0.35 * directive.axisSide * amp);
      break;
    case 'truck_left':
      endPos.addScaledVector(right, -1.1 * amp);
      endTgt.addScaledVector(right, -0.75 * amp);
      break;
    case 'truck_right':
      endPos.addScaledVector(right, 1.1 * amp);
      endTgt.addScaledVector(right, 0.75 * amp);
      break;
    case 'crane_up':
      endPos.y += 1.25 * amp;
      endPos.addScaledVector(fwd, -0.55 * amp);
      break;
    case 'crane_down':
      endPos.y = Math.max(0.55, endPos.y - 1.05 * amp);
      endPos.addScaledVector(fwd, 0.35 * amp);
      break;
    case 'pan':
      endTgt.addScaledVector(right, 0.9 * directive.axisSide * amp);
      break;
    case 'tilt':
      endTgt.y += 0.55 * amp;
      break;
    case 'arc': {
      const off = new THREE.Vector3(...startPos).sub(endTgt);
      const ang = 0.55 * directive.axisSide * amp;
      const cos = Math.cos(ang);
      const sin = Math.sin(ang);
      const nx = off.x * cos - off.z * sin;
      const nz = off.x * sin + off.z * cos;
      endPos.set(endTgt.x + nx, startPos[1] + 0.12 * amp, endTgt.z + nz);
      break;
    }
    case 'whip_pan':
      endTgt.addScaledVector(right, 1.85 * directive.axisSide * amp);
      break;
    case 'dolly_zoom':
      // Push in physically while widening FOV (or pull back while zooming in)
      endPos.addScaledVector(fwd, -Math.max(0.7, dist * 0.38) * amp);
      break;
    case 'rack_focus':
      // Gentle micro-push while focus shifts from primary to rackToSubject
      endPos.addScaledVector(fwd, 0.18 * amp);
      break;
    case 'handheld':
    case 'shake':
      endPos.addScaledVector(fwd, 0.14 * amp);
      break;
  }

  return {
    pos: [endPos.x, Math.max(0.32, endPos.y), endPos.z],
    target: [endTgt.x, endTgt.y, endTgt.z],
  };
}

/**
 * Evaluates exact deterministic cinema camera pose & focus distance at progress u in [0,1].
 */
export function evaluateCameraDirective(
  directive: CameraDirective,
  uRaw: number,
  tGlobal: number,
  frame: Pick<TimelineFrameState, 'actors' | 'pluto' | 'cat2' | 'setId'>
): ResolvedCameraSample {
  const u = Math.max(0, Math.min(1, uRaw));
  const eased = evaluateCinemaEase(u, directive.ease);
  const framing = resolveShotFraming(directive, frame);

  const pos = new THREE.Vector3(...framing.startPos).lerp(
    new THREE.Vector3(...framing.endPos),
    eased
  );
  const target = new THREE.Vector3(...framing.startTarget).lerp(
    new THREE.Vector3(...framing.endTarget),
    eased
  );

  // Curved arc midpoint displacement for arc / tracking moves
  if (directive.movement === 'arc') {
    const chordWeight = 4 * eased * (1 - eased);
    const toTarget = target.clone().sub(pos);
    const side = new THREE.Vector3(-toTarget.z, 0, toTarget.x).normalize();
    pos.addScaledVector(side, 0.45 * directive.axisSide * chordWeight * directive.intensity);
  }

  // Whip pan accelerates strongly in middle slice [0.25..0.65]
  if (directive.movement === 'whip_pan') {
    const whipU = evaluateCinemaEase(Math.max(0, Math.min(1, (u - 0.18) / 0.55)), 'expo.out');
    target.lerpVectors(
      new THREE.Vector3(...framing.startTarget),
      new THREE.Vector3(...framing.endTarget),
      whipU
    );
  }

  // Deterministic handheld breathing or trauma shake (never random!)
  let roll = directive.rollRad ?? 0;
  if (directive.movement === 'handheld') {
    const amp = 0.028 * directive.intensity;
    pos.x += Math.sin(tGlobal * 3.1) * amp;
    pos.y += Math.cos(tGlobal * 2.4) * amp * 0.7;
    roll += Math.sin(tGlobal * 1.9) * 0.012 * directive.intensity;
  } else if (directive.movement === 'shake') {
    const decay = 1 - u * 0.45;
    const amp = 0.055 * directive.intensity * decay;
    pos.x += Math.sin(tGlobal * 38.0) * amp;
    pos.y += Math.cos(tGlobal * 44.0) * amp * 0.75;
    roll += Math.sin(tGlobal * 31.0) * 0.025 * directive.intensity * decay;
  }

  // True Dolly Zoom: compensate FOV as distance changes to keep subject scale locked
  let fov = THREE.MathUtils.lerp(directive.fovStart, directive.fovEnd, eased);
  if (directive.movement === 'dolly_zoom') {
    const startDist = Math.max(0.5, new THREE.Vector3(...framing.startPos).distanceTo(new THREE.Vector3(...framing.startTarget)));
    const curDist = Math.max(0.5, pos.distanceTo(target));
    const baseHalfTan = Math.tan(THREE.MathUtils.degToRad(directive.fovStart * 0.5));
    const adjustedTan = baseHalfTan * (startDist / curDist);
    fov = THREE.MathUtils.clamp(THREE.MathUtils.radToDeg(2 * Math.atan(adjustedTan)), 14, 54);
  }

  // Focus distance for BokehPass & selective rack focus
  const focusAnchorA = resolveSubjectAnchor(directive.focusSubject, frame);
  const focusPtA = new THREE.Vector3(focusAnchorA.position[0], focusAnchorA.eyeY, focusAnchorA.position[2]);
  let focusDistance = pos.distanceTo(focusPtA);

  if (directive.movement === 'rack_focus' && directive.rackToSubject) {
    const focusAnchorB = resolveSubjectAnchor(directive.rackToSubject, frame);
    const focusPtB = new THREE.Vector3(focusAnchorB.position[0], focusAnchorB.eyeY, focusAnchorB.position[2]);
    const rackU = evaluateCinemaEase(Math.max(0, Math.min(1, (u - 0.22) / 0.58)), 'power2.inOut');
    focusDistance = THREE.MathUtils.lerp(pos.distanceTo(focusPtA), pos.distanceTo(focusPtB), rackU);
  }

  return {
    position: [pos.x, pos.y, pos.z],
    target: [target.x, target.y, target.z],
    fov,
    roll,
    focusDistance: Math.max(0.35, focusDistance),
    aimHeightBand: framing.aimHeightBand,
  };
}

/**
 * Validates that a camera directive obeys our strict anti-chest & anti-aimless-orbit guardrails.
 */
export function validateCameraDirective(
  directive: CameraDirective,
  sample: ResolvedCameraSample,
  frame?: Pick<TimelineFrameState, 'actors' | 'pluto' | 'cat2' | 'setId'>
): { valid: boolean; reason?: string } {
  if (sample.aimHeightBand === 'environment' && directive.shotType === 'PM') {
    return { valid: false, reason: 'El plano medio no puede encuadrar solo entorno sin ojos/rostro.' };
  }
  const minEyeY = frame
    ? resolveSubjectAnchor(directive.subject, frame).eyeY - 0.18
    : 1.3;
  const dy = Math.abs(sample.target[1] - 1.08);
  // Chest height on standing 1.72m character is ~1.12..1.20 while eyes are ~1.54 (or ~1.14 when seated in cell).
  // For PP/PPP/OTS/contraplano, target must sit on the eye-line/head band rather than locking to chest center!
  if (
    (directive.shotType === 'PP' ||
      directive.shotType === 'PPP' ||
      directive.shotType === 'OTS' ||
      directive.shotType === 'contraplano') &&
    sample.target[1] < minEyeY &&
    !directive.subject.includes('cat') &&
    directive.subject !== 'pluto' &&
    !directive.subject.startsWith('prop_')
  ) {
    return {
      valid: false,
      reason: `Encuadre ${directive.shotType} demasiado bajo (Y=${sample.target[1].toFixed(2)}, minEyeY=${minEyeY.toFixed(2)}, dy=${dy.toFixed(2)}); debe apuntar a línea de ojos/rostro.`,
    };
  }
  return { valid: true };
}

/**
 * Dual-camera manager: keeps Cinema Camera 100% isolated from Inspection Camera (`camera-controls`).
 */
export class DualCameraSystem {
  readonly cinemaCamera: THREE.PerspectiveCamera;
  readonly inspectionCamera: THREE.PerspectiveCamera;
  readonly inspectionControls: CameraControls;
  private mode: 'director' | 'orbit' = 'director';

  constructor(domElement: HTMLElement, aspect = 16 / 9) {
    ensureCameraControlsInstalled();
    this.cinemaCamera = new THREE.PerspectiveCamera(24, aspect, 0.1, 120);
    this.cinemaCamera.position.set(3.2, 2.1, 4.4);

    this.inspectionCamera = new THREE.PerspectiveCamera(28, aspect, 0.1, 120);
    this.inspectionCamera.position.set(6.4, 4.45, 6.4);

    this.inspectionControls = new CameraControls(this.inspectionCamera, domElement);
    this.inspectionControls.dampingFactor = 0.08;
    this.inspectionControls.minDistance = 0.9;
    this.inspectionControls.maxDistance = 26;
    this.inspectionControls.maxPolarAngle = Math.PI * 0.495;
    this.inspectionControls.minPolarAngle = 0.06;
    this.inspectionControls.enabled = false;
  }

  getActiveCamera(): THREE.PerspectiveCamera {
    return this.mode === 'director' ? this.cinemaCamera : this.inspectionCamera;
  }

  getMode(): 'director' | 'orbit' {
    return this.mode;
  }

  setMode(nextMode: 'director' | 'orbit', syncInspectionFromCinema = true) {
    if (this.mode === nextMode) return;
    this.mode = nextMode;
    this.inspectionControls.enabled = nextMode === 'orbit';
    if (nextMode === 'orbit' && syncInspectionFromCinema) {
      const tgt = new THREE.Vector3(0, 1.0, 0);
      this.inspectionControls.setLookAt(
        this.cinemaCamera.position.x,
        this.cinemaCamera.position.y,
        this.cinemaCamera.position.z,
        tgt.x,
        tgt.y,
        tgt.z,
        false
      );
      this.inspectionCamera.fov = this.cinemaCamera.fov;
      this.inspectionCamera.updateProjectionMatrix();
    }
  }

  applyCinemaPose(sample: ResolvedCameraSample, aspect: number) {
    this.cinemaCamera.aspect = Math.max(0.2, aspect);
    this.cinemaCamera.fov = sample.fov;
    this.cinemaCamera.position.set(...sample.position);
    if (Math.abs(sample.roll) > 0.0005) {
      const dx = sample.target[0] - sample.position[0];
      const dz = sample.target[2] - sample.position[2];
      const lenXZ = Math.hypot(dx, dz) || 1;
      const rx = -dz / lenXZ;
      const rz = dx / lenXZ;
      this.cinemaCamera.up.set(rx * Math.sin(sample.roll), Math.cos(sample.roll), rz * Math.sin(sample.roll)).normalize();
    } else {
      this.cinemaCamera.up.set(0, 1, 0);
    }
    this.cinemaCamera.lookAt(...sample.target);
    this.cinemaCamera.updateProjectionMatrix();
  }

  setInspectionPreset(pos: [number, number, number], target: [number, number, number], fov: number, aspect: number) {
    this.inspectionCamera.aspect = Math.max(0.2, aspect);
    this.inspectionCamera.fov = fov;
    this.inspectionCamera.updateProjectionMatrix();
    this.inspectionControls.setLookAt(pos[0], pos[1], pos[2], target[0], target[1], target[2], false);
    this.inspectionControls.update(0.016);
  }

  updateInspection(dt: number): boolean {
    if (this.mode !== 'orbit') return false;
    return this.inspectionControls.update(dt);
  }

  dispose() {
    this.inspectionControls.dispose();
  }
}
