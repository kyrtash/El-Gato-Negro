import { clamp, lerp, smoothstep } from '../diorama/geometry';
import { DRINKING, HORROR_RECOIL, mixPose, STAND, walkPose } from '../diorama/poses';
import type { ShotSpec } from '../studio/productionData';
import type { TimelineFrameState } from '../studio/timeline';
import { evaluateCameraDirective } from './cameraRig';
import { getChoreographyStageFromProgress } from './dialogueAndChoreography';
import { groundPoseToFloor, sampleObstacleFreeWalk } from './locomotionAndIk';
import { SET_OBSTACLES } from './navigationSolver';
import { resolvePhotographyDirective } from './photographyAndMontage';
import { CLEAR_TRANSITION, evaluateBeatBoundaryTransition } from './suspenseTransitions';
import {
  type AspectRatioMode,
  getVerticalBeatEnvelope,
  isVerticalAspect,
  recomposeBaseCameraForVertical,
  recomposeCameraSampleForVertical,
  recomposeFrameForVertical,
} from './verticalRecomposition';
import type { DirectedBeat, PhotographyProfileId } from './types';

export const PROOF_SEQUENCE_DURATION = 30.0;

export const PROOF_BEATS: DirectedBeat[] = [
  {
    id: 'proof_b01',
    parentShotId: 'proof_parlor',
    tStart: 0.0,
    tEnd: 3.2,
    setId: 'parlor',
    camera: {
      shotType: 'PG',
      movement: 'truck_left',
      subject: 'narrator',
      secondarySubject: 'wife',
      axisSide: 1,
      lensMm: 32,
      fovStart: 27,
      fovEnd: 25,
      ease: 'sine.inOut',
      durationSec: 3.2,
      intensity: 0.9,
      focusSubject: 'narrator',
      explicitPos: [2.95, 2.32, 3.35],
      explicitEndPos: [2.05, 2.18, 3.55],
      explicitTarget: [-0.3, 1.1, -0.55],
      explicitEndTarget: [-0.45, 1.15, -0.6],
    },
    actors: {
      narrator: {
        emotion: 'tension',
        emotionIntensity: 0.72,
        roleInBeat: 'speaker',
        lookAt: 'wife',
        gestureKind: 'conversational',
        speechActive: true,
      },
      wife: {
        emotion: 'desconfianza',
        emotionIntensity: 0.68,
        roleInBeat: 'listener',
        lookAt: 'narrator',
        gestureKind: 'none',
      },
    },
    scene: {
      beatTitle: '1 · PG Establecimiento del Salón',
      axisLineDeg: 22,
      activeSpeaker: 'narrator',
      activeListener: 'wife',
      spokenLine: 'En este mismo hogar empezó a cambiar mi carácter, entre la bebida y una sombra constante.',
      emotionNote: 'Establecimiento espacial con tensión incipiente',
    },
    photography: resolvePhotographyDirective(
      'interior',
      'warm_hearth',
      'Plano general que sitúa arquitectura, chimenea, pareja y gato antes del conflicto.',
      'fundido_negro'
    ),
  },
  {
    id: 'proof_b02',
    parentShotId: 'proof_parlor',
    tStart: 3.2,
    tEnd: 6.4,
    setId: 'parlor',
    camera: {
      shotType: 'PA',
      movement: 'dolly_in',
      subject: 'narrator',
      secondarySubject: 'wife',
      axisSide: 1,
      lensMm: 42,
      fovStart: 24.5,
      fovEnd: 21.5,
      ease: 'power2.inOut',
      durationSec: 3.2,
      intensity: 0.9,
      focusSubject: 'narrator',
    },
    actors: {
      narrator: {
        emotion: 'ira',
        emotionIntensity: 0.78,
        roleInBeat: 'speaker',
        lookAt: 'wife',
        gestureKind: 'accuse',
        speechActive: true,
      },
      wife: {
        emotion: 'miedo',
        emotionIntensity: 0.72,
        roleInBeat: 'listener',
        lookAt: 'narrator',
        gestureKind: 'defensive_chest',
      },
    },
    scene: {
      beatTitle: '2 · Dolly In Motivado (Plano Americano)',
      axisLineDeg: 22,
      activeSpeaker: 'narrator',
      activeListener: 'wife',
      spokenLine: 'El demonio Intemperancia nubló mi juicio y cada noche volví con más amargura.',
      emotionNote: 'Acercamiento físico al conflicto con botella en mano',
    },
    photography: resolvePhotographyDirective(
      'suspense',
      'intemperance_amber',
      'Dolly In que comprime el espacio entre ambos cónyuges.'
    ),
  },
  {
    id: 'proof_b03',
    parentShotId: 'proof_parlor',
    tStart: 6.4,
    tEnd: 8.2,
    setId: 'parlor',
    camera: {
      shotType: 'OTS',
      movement: 'pan',
      subject: 'wife',
      secondarySubject: 'narrator',
      axisSide: 1,
      lensMm: 50,
      fovStart: 23,
      fovEnd: 21.5,
      ease: 'power2.inOut',
      durationSec: 1.8,
      intensity: 0.7,
      focusSubject: 'wife',
    },
    actors: {
      wife: {
        emotion: 'tristeza',
        emotionIntensity: 0.85,
        roleInBeat: 'speaker',
        lookAt: 'narrator',
        gestureKind: 'plead',
        speechActive: true,
      },
      narrator: {
        emotion: 'desconfianza',
        emotionIntensity: 0.75,
        roleInBeat: 'listener',
        lookAt: 'wife',
        gestureKind: 'none',
      },
    },
    scene: {
      beatTitle: '3A · Diálogo Sobre el Hombro (OTS)',
      axisLineDeg: 22,
      activeSpeaker: 'wife',
      activeListener: 'narrator',
      spokenLine: '«Por favor, mírame: esta cólera no eres tú... ni el pobre Pluto merece este castigo.»',
      emotionNote: 'Súplica serena sobre el hombro del Narrador',
    },
    photography: resolvePhotographyDirective(
      'conversacion',
      'warm_hearth',
      'Encuadre OTS manteniendo la línea de miradas sobre el eje de 180°.'
    ),
  },
  {
    id: 'proof_b04',
    parentShotId: 'proof_parlor',
    tStart: 8.2,
    tEnd: 10.0,
    setId: 'parlor',
    camera: {
      shotType: 'contraplano',
      movement: 'dolly_in',
      subject: 'narrator',
      secondarySubject: 'wife',
      axisSide: 1,
      lensMm: 50,
      fovStart: 22.5,
      fovEnd: 20,
      ease: 'power2.out',
      durationSec: 1.8,
      intensity: 0.65,
      focusSubject: 'narrator',
    },
    actors: {
      narrator: {
        emotion: 'ira',
        emotionIntensity: 0.85,
        roleInBeat: 'speaker',
        lookAt: 'wife',
        gestureKind: 'clench',
        speechActive: true,
      },
      wife: {
        emotion: 'miedo',
        emotionIntensity: 0.8,
        roleInBeat: 'listener',
        lookAt: 'narrator',
        gestureKind: 'none',
      },
    },
    scene: {
      beatTitle: '3B · Contraplano OTS',
      axisLineDeg: 22,
      activeSpeaker: 'narrator',
      activeListener: 'wife',
      spokenLine: '«¡Basta ya de supersticiones! Ese animal me vigila con ojos de bruja.»',
      emotionNote: 'Respuesta airada en contraplano respetando eje',
    },
    photography: resolvePhotographyDirective(
      'conversacion',
      'intemperance_amber',
      'Contraplano OTS invertido sobre el hombro de la Esposa.'
    ),
  },
  {
    id: 'proof_b05',
    parentShotId: 'proof_parlor',
    tStart: 10.0,
    tEnd: 13.4,
    setId: 'parlor',
    camera: {
      shotType: 'PP',
      movement: 'rack_focus',
      subject: 'wife',
      secondarySubject: 'pluto',
      axisSide: 1,
      lensMm: 68,
      fovStart: 21.5,
      fovEnd: 19.5,
      ease: 'power2.inOut',
      durationSec: 3.4,
      intensity: 0.75,
      focusSubject: 'wife',
      rackToSubject: 'pluto',
    },
    actors: {
      wife: {
        emotion: 'miedo',
        emotionIntensity: 0.92,
        roleInBeat: 'speaker',
        lookAt: 'narrator',
        gestureKind: 'plead',
        speechActive: true,
      },
      narrator: {
        emotion: 'tension',
        emotionIntensity: 0.82,
        roleInBeat: 'listener',
        lookAt: 'wife',
        gestureKind: 'clench',
      },
    },
    scene: {
      beatTitle: '4 · Primer Plano Emocional (Esposa)',
      axisLineDeg: 22,
      activeSpeaker: 'wife',
      activeListener: 'narrator',
      spokenLine: '«Su único delito es seguirte con fidelidad... ¡detente antes de que nos destruyas!»',
      emotionNote: 'Dolor, cejas arqueadas de angustia y voz entrecortada',
    },
    photography: resolvePhotographyDirective(
      'suspense',
      'intemperance_amber',
      'Primer plano emocional femenino con desenfoque selectivo sobre fondo.'
    ),
  },
  {
    id: 'proof_b06',
    parentShotId: 'proof_parlor',
    tStart: 13.4,
    tEnd: 17.2,
    setId: 'parlor',
    camera: {
      shotType: 'PP',
      movement: 'dolly_zoom',
      subject: 'narrator',
      secondarySubject: 'wife',
      axisSide: 1,
      lensMm: 52,
      fovStart: 19.5,
      fovEnd: 30,
      ease: 'power3.out',
      durationSec: 3.8,
      intensity: 0.95,
      focusSubject: 'narrator',
      rollRad: 0.045,
    },
    actors: {
      narrator: {
        emotion: 'ira',
        emotionIntensity: 0.96,
        roleInBeat: 'speaker',
        lookAt: 'wife',
        gestureKind: 'accuse',
        speechActive: true,
      },
      wife: {
        emotion: 'sorpresa',
        emotionIntensity: 0.9,
        roleInBeat: 'reactor',
        lookAt: 'narrator',
        gestureKind: 'recoil',
      },
    },
    scene: {
      beatTitle: '5 · PP Narrador + Dolly Zoom + Gesticulación Sincronizada',
      axisLineDeg: 22,
      activeSpeaker: 'narrator',
      activeListener: 'wife',
      spokenLine: '«¡No pronuncies una palabra más! Siento hervir la sangre y una furia ciega me empuja!»',
      emotionNote: 'Mandíbula y ademanes sincronizados con vértigo Dolly Zoom',
    },
    photography: resolvePhotographyDirective(
      'horror',
      'intemperance_amber',
      'Dolly Zoom psicológico mientras el protagonista gesticula en primer plano.'
    ),
  },
  {
    id: 'proof_b07',
    parentShotId: 'proof_parlor',
    tStart: 17.2,
    tEnd: 20.2,
    setId: 'parlor',
    camera: {
      shotType: 'reaccion',
      movement: 'truck_right',
      subject: 'wife',
      secondarySubject: 'narrator',
      axisSide: 1,
      lensMm: 55,
      fovStart: 22,
      fovEnd: 20,
      ease: 'power2.out',
      durationSec: 3.0,
      intensity: 0.8,
      focusSubject: 'wife',
      rollRad: -0.025,
    },
    actors: {
      narrator: {
        emotion: 'determinacion',
        emotionIntensity: 0.9,
        roleInBeat: 'speaker',
        lookAt: 'wife',
        gestureKind: 'clench',
        speechActive: true,
      },
      wife: {
        emotion: 'miedo',
        emotionIntensity: 0.96,
        roleInBeat: 'reactor',
        lookAt: 'narrator',
        gestureKind: 'defensive_chest',
      },
    },
    scene: {
      beatTitle: '6 · Reacción Activa de la Interlocutora',
      axisLineDeg: 22,
      activeSpeaker: 'narrator',
      activeListener: 'wife',
      spokenLine: '«Nadie detendrá mi voluntad esta noche en esta casa.»',
      emotionNote: 'La Esposa retrocede protegiéndose mientras escucha la amenaza',
    },
    photography: resolvePhotographyDirective(
      'suspense',
      'nightmare_blue',
      'Corte de reacción motivado por el estallido verbal previo.'
    ),
  },
  {
    id: 'proof_b08',
    parentShotId: 'proof_parlor',
    tStart: 20.2,
    tEnd: 23.8,
    setId: 'parlor',
    camera: {
      shotType: 'contrapicado',
      movement: 'shake',
      subject: 'narrator',
      secondarySubject: 'wife',
      axisSide: 1,
      lensMm: 35,
      fovStart: 24,
      fovEnd: 20.5,
      ease: 'expo.out',
      durationSec: 3.6,
      intensity: 1.05,
      focusSubject: 'narrator',
      rollRad: 0.06,
      explicitPos: [0.35, 0.78, 1.48],
      explicitEndPos: [-0.08, 0.72, 1.18],
      explicitTarget: [-0.72, 1.54, -0.06],
      explicitEndTarget: [-0.62, 1.48, -0.04],
    },
    actors: {
      narrator: {
        emotion: 'ira',
        emotionIntensity: 1.0,
        roleInBeat: 'speaker',
        lookAt: 'pluto',
        gestureKind: 'strike',
        speechActive: true,
      },
      wife: {
        emotion: 'sorpresa',
        emotionIntensity: 1.0,
        roleInBeat: 'reactor',
        lookAt: 'narrator',
        gestureKind: 'recoil',
      },
    },
    scene: {
      beatTitle: '7 · Contrapicado Dramático (Coreografía en 5 Etapas)',
      choreographyStage: 'impacto',
      axisLineDeg: 22,
      activeSpeaker: 'narrator',
      activeListener: 'wife',
      spokenLine: '«¡Aparta de mi camino o sufrirás el mismo destino!»',
      emotionNote: 'Preparación -> Ejecución -> Impacto -> Reacción -> Consecuencia',
    },
    photography: resolvePhotographyDirective(
      'accion',
      'inferno_crimson',
      'Contrapicado agresivo durante el clímax físico coreografiado en 5 etapas.'
    ),
  },
  {
    id: 'proof_b09',
    parentShotId: 'proof_parlor',
    tStart: 23.8,
    tEnd: 26.8,
    setId: 'parlor',
    camera: {
      shotType: 'PD',
      movement: 'rack_focus',
      subject: 'pluto',
      secondarySubject: 'narrator',
      axisSide: 1,
      lensMm: 75,
      fovStart: 21,
      fovEnd: 18,
      ease: 'power2.inOut',
      durationSec: 3.0,
      intensity: 0.85,
      focusSubject: 'pluto',
      rackToSubject: 'narrator',
    },
    actors: {
      narrator: {
        emotion: 'desesperacion',
        emotionIntensity: 0.9,
        roleInBeat: 'speaker',
        lookAt: 'pluto',
        gestureKind: 'recoil',
        speechActive: true,
      },
      wife: {
        emotion: 'tristeza',
        emotionIntensity: 0.88,
        roleInBeat: 'listener',
        lookAt: 'pluto',
        gestureKind: 'none',
      },
    },
    scene: {
      beatTitle: '8 · Plano Detalle + Rack Focus (Pluto -> Narrador)',
      axisLineDeg: 22,
      activeSpeaker: 'narrator',
      activeListener: 'wife',
      spokenLine: 'En sus ojos ámbar creí leer el presagio de mi propia condena.',
      emotionNote: 'Enfoque nítido en Pluto seguido de rack focus hacia el protagonista',
    },
    photography: resolvePhotographyDirective(
      'nocturno',
      'nightmare_blue',
      'Plano detalle con desplazamiento real de foco BokehPass.'
    ),
  },
  {
    id: 'proof_b10',
    parentShotId: 'proof_parlor',
    tStart: 26.8,
    tEnd: 30.0,
    setId: 'parlor',
    camera: {
      shotType: 'PG',
      movement: 'crane_up',
      subject: 'narrator',
      secondarySubject: 'wife',
      axisSide: 1,
      lensMm: 30,
      fovStart: 23,
      fovEnd: 27,
      ease: 'power2.out',
      durationSec: 3.2,
      intensity: 0.95,
      focusSubject: 'wife',
      explicitPos: [1.55, 1.45, 2.25],
      explicitEndPos: [3.15, 2.95, 3.85],
      explicitTarget: [-0.25, 1.28, -0.45],
      explicitEndTarget: [-0.2, 1.08, -0.5],
    },
    actors: {
      narrator: {
        emotion: 'desesperacion',
        emotionIntensity: 0.95,
        roleInBeat: 'speaker',
        lookAt: 'wife',
        gestureKind: 'recoil',
        speechActive: true,
      },
      wife: {
        emotion: 'tristeza',
        emotionIntensity: 0.95,
        roleInBeat: 'reactor',
        lookAt: 'narrator',
        gestureKind: 'defensive_chest',
      },
    },
    scene: {
      beatTitle: '9 · Reacción + Grúa Ascendente (Cierre Cinematográfico)',
      axisLineDeg: 22,
      activeSpeaker: 'narrator',
      activeListener: 'wife',
      spokenLine: 'Y aquella noche quedó sellada la grieta irreparable entre nosotros.',
      emotionNote: 'Alejamiento solemne exponiendo el aislamiento en el salón',
    },
    photography: resolvePhotographyDirective(
      'horror',
      'nightmare_blue',
      'Crane Up final que deja a los personajes empequeñecidos en el claroscuro.',
      'encadenado'
    ),
  },
];

export function getProofBeatAtTime(tRaw: number): DirectedBeat {
  const t = clamp(tRaw, 0, PROOF_SEQUENCE_DURATION);
  for (let i = 0; i < PROOF_BEATS.length; i++) {
    const b = PROOF_BEATS[i];
    if (t >= b.tStart && (t < b.tEnd || i === PROOF_BEATS.length - 1)) {
      return b;
    }
  }
  return PROOF_BEATS[0];
}

export function buildProofShotSpec(beat: DirectedBeat): ShotSpec {
  return {
    id: beat.id,
    shotNumber: PROOF_BEATS.findIndex((b) => b.id === beat.id) + 1,
    chapterId: 3,
    chapterTitle: 'Demo Dirección Cinematográfica (30s)',
    title: beat.scene.beatTitle,
    tStart: beat.tStart,
    tEnd: beat.tEnd,
    lineRange: [26, 39],
    sourceExcerpt: beat.scene.spokenLine,
    speaker: beat.scene.activeSpeaker === 'wife' ? 'Esposa' : 'Narrador',
    spokenText: beat.scene.spokenLine,
    dramaticObjective: beat.scene.emotionNote,
    setId: 'parlor',
    shotSize:
      beat.camera.shotType === 'PG' || beat.camera.shotType === 'GPG'
        ? 'PG'
        : beat.camera.shotType === 'PA' || beat.camera.shotType === 'PE'
        ? 'PE'
        : beat.camera.shotType === 'PD'
        ? 'PD'
        : beat.camera.shotType === 'PP' || beat.camera.shotType === 'PPP'
        ? 'PP'
        : 'PM',
    cameraMove:
      beat.camera.movement === 'shake' || beat.camera.shotType === 'contrapicado'
        ? 'contrapicado'
        : beat.camera.movement === 'dolly_in'
        ? 'travelling_in'
        : 'paneo_lento',
    cameraPos: [3.2, 2.0, 4.2],
    cameraEndPos: [2.1, 1.8, 3.2],
    cameraTarget: [0, 1.4, 0],
    cameraEndTarget: [0, 1.4, 0],
    lightingMood: beat.photography.lightingMood,
    transitionIn: beat.photography.transitionType,
    castActive: ['narrator', 'wife', 'pluto'],
    propsActive: ['hearth', 'armchair', 'bottle'],
    continuityNote: beat.photography.cutMotivation,
    fidelityLevel: 1,
    foleyCues: ['crepitar_hogar'],
    musicCue: 'tension_alcohol',
  };
}

/**
 * Evaluates either the new Directed Cinematic 30s sequence ('directed_after') OR the legacy
 * static chest-centered / drifting-orbit camera behavior ('classic_before') on identical blocking
 * so Before-vs-After comparisons prove the architectural transformation objectively.
 */
export function evaluateProofSequenceFrame(
  tRaw: number,
  mode: 'directed_after' | 'classic_before' = 'directed_after',
  overridePhotoProfile: PhotographyProfileId | 'auto' = 'auto',
  aspectRatio: AspectRatioMode = '16:9'
): { frame: TimelineFrameState; beat: DirectedBeat; focusDistance: number; beatProgress: number } {
  const t = clamp(tRaw, 0, PROOF_SEQUENCE_DURATION);
  const rawBeat = getProofBeatAtTime(t);
  const beat: DirectedBeat =
    overridePhotoProfile !== 'auto'
      ? {
          ...rawBeat,
          photography: resolvePhotographyDirective(
            overridePhotoProfile,
            rawBeat.photography.lightingMood,
            rawBeat.photography.cutMotivation,
            rawBeat.photography.transitionType
          ),
        }
      : rawBeat;

  const beatDur = Math.max(0.05, beat.tEnd - beat.tStart);
  const beatU = clamp((t - beat.tStart) / beatDur, 0, 1);

  // Blocking inside Parlor with Narrator (bottle), Wife, Pluto
  const walkU = smoothstep(0.0, 0.22, t / PROOF_SEQUENCE_DURATION);
  const introWalk = sampleObstacleFreeWalk([-1.35, 0.45], [-0.95, -0.05], walkU, SET_OBSTACLES.parlor, {
    strideLengthM: 1.0,
    phaseOffset: 0.2,
    fallbackYaw: Math.PI * 0.68,
  });
  const stepBackU = beat.id === 'proof_b07' || beat.id === 'proof_b08' || beat.id === 'proof_b10'
    ? smoothstep(17.2, 24.0, t)
    : 0;

  let narratorPose = mixPose(STAND, DRINKING, 0.42);
  if (beat.id === 'proof_b08') {
    const chStage = getChoreographyStageFromProgress(beatU);
    beat.scene.choreographyStage = chStage;
    if (beat.actors.narrator) beat.actors.narrator.choreographyStage = chStage;
    if (beat.actors.wife) beat.actors.wife.choreographyStage = chStage;
    const raise = smoothstep(0.0, 0.45, beatU);
    const swing = smoothstep(0.45, 0.65, beatU);
    narratorPose = swing > 0
      ? mixPose(
          { ...STAND, torso: [-0.14, -0.1, 0], shoulderR: [-2.15, 0.12, 0.16], elbowR: [-0.4, 0, 0] },
          { ...STAND, torso: [0.32, 0.16, 0], shoulderR: [-0.72, 0.08, 0.12], elbowR: [-0.24, 0, 0] },
          swing
        )
      : mixPose(STAND, { ...STAND, torso: [-0.14, -0.1, 0], shoulderR: [-2.15, 0.12, 0.16], elbowR: [-0.4, 0, 0] }, raise);
  } else if (t < 3.0) {
    narratorPose = mixPose(walkPose(introWalk.stridePhase), DRINKING, walkU * 0.45);
  }
  narratorPose = groundPoseToFloor(narratorPose, 0);

  const wifeBasePose = groundPoseToFloor(
    stepBackU > 0.1 ? mixPose(STAND, HORROR_RECOIL, Math.min(0.85, stepBackU * 0.9)) : STAND,
    0
  );

  const hidden = {
    visible: false,
    x: 0,
    y: 0,
    z: 0,
    yaw: 0,
    pose: STAND,
    heldProp: null as null,
    bloodVisible: false,
  };

  const proofTrans =
    mode === 'directed_after'
      ? evaluateBeatBoundaryTransition(t, PROOF_BEATS, true)
      : CLEAR_TRANSITION;

  const baseFrame: TimelineFrameState = {
    t,
    shot: buildProofShotSpec(beat),
    shotProgress: beatU,
    setId: 'parlor',
    lightingMood: beat.photography.lightingMood,
    fadeOpacity: proofTrans.opacity,
    fadeIrisRadius: proofTrans.irisRadius,
    fadeStyle: proofTrans.style,
    cameraPos: [3.2, 1.15, 4.2],
    cameraTarget: [0, 1.12, 0],
    fov: 25,
    cameraRoll: 0,
    backdropHex:
      beat.photography.lightingMood === 'nightmare_blue'
        ? '#131724'
        : beat.photography.lightingMood === 'inferno_crimson'
        ? '#29110e'
        : '#231814',
    actors: {
      narrator: {
        visible: true,
        x: introWalk.x + (beat.id === 'proof_b08' ? smoothstep(0.25, 0.55, beatU) * 0.24 : 0),
        y: 0,
        z: introWalk.z,
        yaw: Math.PI * 0.68,
        pose: mode === 'classic_before' ? STAND : narratorPose,
        heldProp: t >= 3.2 && t < 24.0 ? 'bottle' : null,
      },
      wife: {
        visible: true,
        x: 0.25 + stepBackU * 0.42,
        y: 0,
        z: -0.85 - stepBackU * 0.22,
        yaw: -Math.PI * 0.32,
        pose: mode === 'classic_before' ? STAND : wifeBasePose,
      },
      servant: { ...hidden },
      tavernkeeper: { ...hidden },
      crowd1: { ...hidden },
      crowd2: { ...hidden },
      officer1: { ...hidden },
      officer2: { ...hidden },
      officer3: { ...hidden },
    },
    pluto: {
      visible: true,
      x: 0.05,
      y: 0,
      z: 0.38,
      yaw: 0.25,
      tailWag: t * 3.0,
      headPitch: beat.id === 'proof_b09' ? -0.18 : -0.1,
      missingRightEye: false,
      gallowsClarity: 0,
    },
    cat2: {
      visible: false,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
    },
    props: {
      showPets: true,
      parlorImpoverished: false,
      nooseHangingPluto: false,
      fireIntensity: 0,
      plasterReliefVisible: false,
      wallState: 'intact',
      wallCollapseProgress: 0,
      corpseErectInsideWall: false,
      axeOnFloor: false,
      knifeOnFloor: false,
    },
  };

  const vertical = isVerticalAspect(aspectRatio);
  const workingFrame = vertical ? recomposeFrameForVertical(baseFrame) : baseFrame;

  if (mode === 'classic_before') {
    // Old chest-height static/aimless slow orbit centered at y = 1.12 (chest level!)
    const ang = t * 0.16;
    const rad = 3.85;
    workingFrame.cameraPos = [Math.sin(ang) * rad, 1.15, Math.cos(ang) * rad];
    workingFrame.cameraTarget = [0.15, 1.12, -0.05];
    workingFrame.fov = 25;
    workingFrame.cameraRoll = 0;
    if (vertical) {
      const vCam = recomposeBaseCameraForVertical(workingFrame);
      workingFrame.cameraPos = vCam.cameraPos;
      workingFrame.cameraTarget = vCam.cameraTarget;
      workingFrame.fov = vCam.fov;
    }
    return { frame: workingFrame, beat, focusDistance: 3.85, beatProgress: beatU };
  }

  const rawCamSample = evaluateCameraDirective(beat.camera, beatU, t, workingFrame);
  const camSample = vertical
    ? recomposeCameraSampleForVertical(
        rawCamSample,
        beat.camera,
        workingFrame,
        getVerticalBeatEnvelope(
          beat,
          (sampleT) =>
            recomposeFrameForVertical(
              evaluateProofSequenceFrame(sampleT, mode, overridePhotoProfile, '16:9').frame
            ),
          `demo30:${overridePhotoProfile}`
        ),
        beatU
      )
    : rawCamSample;
  workingFrame.cameraPos = camSample.position;
  workingFrame.cameraTarget = camSample.target;
  workingFrame.fov = camSample.fov;
  workingFrame.cameraRoll = camSample.roll;

  return {
    frame: workingFrame,
    beat,
    focusDistance: camSample.focusDistance,
    beatProgress: beatU,
  };
}
