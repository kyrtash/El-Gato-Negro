import { resolveSubjectAnchor } from './cameraRig';
import { inferDefaultPhotographyProfile, resolvePhotographyDirective } from './photographyAndMontage';
import type {
  ActorBehaviorDirective,
  ActorEmotion,
  ActorSlotKey,
  CameraDirective,
  ChoreographyStage,
  DirectedBeat,
  FocusSubjectKey,
  PhotographyProfileId,
} from './types';
import { SHOTS, type ShotSpec } from '../studio/productionData';
import type { TimelineFrameState } from '../studio/timeline';

export const HITCHCOCK_PROFILE_ID = 'hitchcock_suspense';

export type HitchcockFocusMode = 'auto' | 'narrator' | 'wife' | 'feline' | 'macguffin';
export type HitchcockFilmLook = 'noir_bw' | 'technicolor';

export interface HitchcockTakeRecord {
  id: string;
  takeNumber: number;
  rollLabel: string;
  shotId: string;
  beatTitle: string;
  shotType: string;
  lensMm: number;
  focusDistanceM: number;
  focusMode: HitchcockFocusMode;
  durationSec: number;
  createdAtIso: string;
  mimeType: string;
  downloadUrl: string;
  kind: 'video' | 'still';
}

export interface HitchcockStageLightingPlan {
  keyMul: number;
  rimMul: number;
  fillMul: number;
  fogMul: number;
  vignetteFloor: number;
  contrastBoostFloor: number;
  spotColorHex: number;
  spotIntensity: number;
  spotPosition: [number, number, number];
  spotTarget: [number, number, number];
  stageDirectiveLabel: string;
}

export function isHitchcockProfile(profileId?: string | null): boolean {
  return profileId === HITCHCOCK_PROFILE_ID;
}

export function resolveHitchcockMacguffin(shot: Pick<ShotSpec, 'id' | 'chapterId' | 'setId'>): FocusSubjectKey {
  if (shot.chapterId === 3) return 'prop_knife';
  if (shot.chapterId === 2 || shot.chapterId === 4) return 'pluto';
  if (shot.chapterId === 6 || shot.chapterId === 10 || shot.chapterId === 11 || shot.chapterId === 12) {
    return 'prop_wall';
  }
  if (shot.chapterId === 7) return 'prop_bottle';
  if (shot.chapterId === 8) return 'cat2';
  if (shot.chapterId === 9) return 'prop_axe';
  return 'narrator';
}

function makeBehavior(
  emotion: ActorEmotion,
  roleInBeat: ActorBehaviorDirective['roleInBeat'],
  opts: Partial<ActorBehaviorDirective> = {}
): ActorBehaviorDirective {
  return {
    emotion,
    emotionIntensity: opts.emotionIntensity ?? 0.88,
    roleInBeat,
    lookAt: opts.lookAt,
    gestureKind: opts.gestureKind ?? 'conversational',
    speechActive: opts.speechActive ?? roleInBeat === 'speaker',
    choreographyStage: opts.choreographyStage,
    advanceOffset: opts.advanceOffset ?? 0,
  };
}

function makeHitchcockBeat(
  shot: ShotSpec,
  subIndex: number,
  fracStart: number,
  fracEnd: number,
  cfg: {
    beatTitle: string;
    camera: Omit<CameraDirective, 'durationSec'>;
    actors: Partial<Record<ActorSlotKey, ActorBehaviorDirective>>;
    activeSpeaker: ActorSlotKey | 'crowd';
    activeListener?: ActorSlotKey | null;
    emotionNote: string;
    choreographyStage?: ChoreographyStage;
    axisLineDeg?: number;
    photographyProfile?: PhotographyProfileId;
    cutMotivation: string;
    transitionType?: 'corte_directo' | 'encadenado' | 'fundido_negro' | 'corte_sonoro';
  }
): DirectedBeat {
  const dur = shot.tEnd - shot.tStart;
  const tStart = Number((shot.tStart + dur * fracStart).toFixed(3));
  const tEnd = Number((shot.tStart + dur * fracEnd).toFixed(3));
  const photoProfile = cfg.photographyProfile ?? inferDefaultPhotographyProfile(shot);

  return {
    id: `hitch_${shot.id}_b${subIndex}`,
    parentShotId: shot.id,
    tStart,
    tEnd,
    setId: shot.setId,
    camera: {
      ...cfg.camera,
      durationSec: Math.max(0.4, tEnd - tStart),
    },
    actors: cfg.actors,
    scene: {
      beatTitle: `Hitchcock · ${cfg.beatTitle}`,
      choreographyStage: cfg.choreographyStage,
      axisLineDeg: cfg.axisLineDeg ?? 20,
      activeSpeaker: cfg.activeSpeaker,
      activeListener: cfg.activeListener ?? null,
      spokenLine: shot.spokenText,
      emotionNote: cfg.emotionNote,
    },
    photography: resolvePhotographyDirective(
      photoProfile,
      shot.lightingMood,
      cfg.cutMotivation,
      cfg.transitionType ?? (subIndex === 1 ? shot.transitionIn : 'corte_directo'),
      {
        rimMultiplier: 1.72,
        fillMultiplier: 0.62,
        vignette: 0.34,
        contrastBoost: 1.15,
      }
    ),
  };
}

function compileHitchcockShotBeats(
  shot: ShotSpec,
  overrideProfile?: PhotographyProfileId | 'auto'
): DirectedBeat[] {
  const forcedPhoto = overrideProfile && overrideProfile !== 'auto' ? overrideProfile : undefined;
  const refId = shot.storyBeatRef ?? shot.id;

  switch (refId) {
    case 's01':
      return [
        makeHitchcockBeat(shot, 1, 0, 0.48, {
          beatTitle: 'Picado diagonal desde la esquina hacia el escritorio y reja',
          camera: {
            shotType: 'picado',
            movement: 'crane_down',
            subject: 'narrator',
            axisSide: 1,
            lensMm: 35,
            fovStart: 25.5,
            fovEnd: 22.0,
            ease: 'power2.inOut',
            intensity: 0.88,
            focusSubject: 'narrator',
            explicitPos: [2.15, 2.02, 1.85],
            explicitEndPos: [1.45, 1.52, 1.32],
            explicitTarget: [-0.82, 1.06, -0.45],
            explicitEndTarget: [-0.68, 1.12, -0.38],
          },
          actors: {
            narrator: makeBehavior('tristeza', 'speaker', {
              emotionIntensity: 0.78,
              gestureKind: 'conversational',
              lookAt: [0.35, 0.92, -0.35],
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Observación implacable desde lo alto de la celda iluminada por la reja',
          cutMotivation: 'Grúa descendente interior: vela y manuscrito en primer término, reo y ventanuco lunar detrás',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
        makeHitchcockBeat(shot, 2, 0.48, 1.0, {
          beatTitle: 'Dolly al perfil confesional bajo el haz lunar (50mm)',
          camera: {
            shotType: 'PM',
            movement: 'dolly_in',
            subject: 'narrator',
            axisSide: 1,
            lensMm: 50,
            fovStart: 22,
            fovEnd: 18.8,
            ease: 'power2.out',
            intensity: 0.8,
            focusSubject: 'narrator',
            explicitPos: [1.18, 1.38, 1.05],
            explicitEndPos: [0.76, 1.28, 0.68],
            explicitTarget: [-0.86, 1.16, -0.42],
            explicitEndTarget: [-0.90, 1.18, -0.38],
          },
          actors: {
            narrator: makeBehavior('desesperacion', 'speaker', {
              emotionIntensity: 0.85,
              gestureKind: 'plead',
              lookAt: [1.25, 1.38, 1.25],
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Lucidez fría ante la inminencia de la horca',
          cutMotivation: 'Aproximación de 50mm sobre el tercio izquierdo con la pared de piedra al fondo',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
      ];

    case 's02':
      return [
        makeHitchcockBeat(shot, 1, 0, 1.0, {
          beatTitle: 'Primer plano claroscuro con leve desequilibrio holandés',
          camera: {
            shotType: 'PP',
            movement: 'arc',
            subject: 'narrator',
            axisSide: 1,
            lensMm: 65,
            fovStart: 20.5,
            fovEnd: 17.8,
            ease: 'power2.inOut',
            intensity: 0.72,
            focusSubject: 'narrator',
            rollRad: 0.032,
            explicitPos: [0.34, 1.26, 0.62],
            explicitEndPos: [0.16, 1.24, 0.82],
            explicitTarget: [-0.90, 1.18, -0.38],
            explicitEndTarget: [-0.90, 1.20, -0.36],
          },
          actors: {
            narrator: makeBehavior('tension', 'speaker', {
              emotionIntensity: 0.88,
              gestureKind: 'conversational',
              lookAt: [0.65, 1.35, 0.95],
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Confesión perturbadora con claroscuro Rembrandt en medio rostro',
          cutMotivation: 'Arco íntimo 65mm manteniendo la reja de hierro y mampostería tras el condenado',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
      ];

    case 's03':
      return [
        makeHitchcockBeat(shot, 1, 0, 0.52, {
          beatTitle: 'Travelling interior por el salón hacia la chimenea',
          camera: {
            shotType: 'PG',
            movement: 'truck_left',
            subject: 'narrator',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 32,
            fovStart: 27,
            fovEnd: 24.5,
            ease: 'sine.inOut',
            intensity: 0.85,
            focusSubject: 'narrator',
            explicitPos: [2.55, 1.54, 2.25],
            explicitEndPos: [1.65, 1.46, 2.18],
            explicitTarget: [-0.35, 1.05, -0.78],
            explicitEndTarget: [-0.48, 1.05, -0.82],
          },
          actors: {
            narrator: makeBehavior('alegria', 'speaker', {
              emotionIntensity: 0.65,
              gestureKind: 'conversational',
              lookAt: 'wife',
            }),
            wife: makeBehavior('alegria', 'listener', {
              emotionIntensity: 0.62,
              gestureKind: 'conversational',
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Calma doméstica engañosa al estilo La ventana indiscreta',
          cutMotivation: 'Travelling contenido dentro de los muros del salón con chimenea, cuadro y pareja en profundidad',
          photographyProfile: forcedPhoto ?? 'interior',
        }),
        makeHitchcockBeat(shot, 2, 0.52, 1.0, {
          beatTitle: 'Enfoque rack hacia Pluto en primer término',
          camera: {
            shotType: 'PA',
            movement: 'rack_focus',
            subject: 'narrator',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 50,
            fovStart: 23,
            fovEnd: 20.5,
            ease: 'power2.out',
            intensity: 0.82,
            focusSubject: 'narrator',
            rackToSubject: 'pluto',
            explicitPos: [1.45, 1.24, 1.75],
            explicitEndPos: [1.15, 1.08, 1.45],
            explicitTarget: [-0.32, 1.06, 0.38],
            explicitEndTarget: [-0.14, 0.72, 0.65],
          },
          actors: {
            narrator: makeBehavior('alegria', 'speaker', {
              emotionIntensity: 0.72,
              gestureKind: 'conversational',
              lookAt: 'pluto',
            }),
            wife: makeBehavior('alegria', 'listener', {
              emotionIntensity: 0.65,
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Transferir el foco dramático del hombre al gato negro',
          cutMotivation: 'Rack focus de Hitchcock que señala al futuro testigo/víctima en primer plano',
          photographyProfile: forcedPhoto ?? 'conversacion',
        }),
      ];

    case 's04':
      return [
        makeHitchcockBeat(shot, 1, 0, 0.38, {
          beatTitle: 'Cine Puro (1/3) · Mirada de la esposa junto al hogar',
          camera: {
            shotType: 'OTS',
            movement: 'dolly_in',
            subject: 'wife',
            secondarySubject: 'narrator',
            axisSide: 1,
            lensMm: 50,
            fovStart: 22.5,
            fovEnd: 19.8,
            ease: 'power2.inOut',
            intensity: 0.75,
            focusSubject: 'wife',
            explicitPos: [1.58, 1.48, 1.38],
            explicitEndPos: [1.38, 1.46, 1.05],
            explicitTarget: [0.55, 1.48, -0.45],
            explicitEndTarget: [0.95, 1.48, -0.58],
          },
          actors: {
            wife: makeBehavior('desconfianza', 'speaker', {
              emotionIntensity: 0.8,
              gestureKind: 'conversational',
              lookAt: 'narrator',
            }),
            narrator: makeBehavior('alegria', 'listener', {
              emotionIntensity: 0.55,
              lookAt: 'wife',
            }),
          },
          activeSpeaker: 'wife',
          activeListener: 'narrator',
          emotionNote: 'Advertencia supersticiosa enunciada junto a la chimenea',
          cutMotivation: 'Montaje Kuleshov: encuadrar la mirada inquieta sobre el tercio derecho con el fuego detrás',
          photographyProfile: forcedPhoto ?? 'conversacion',
        }),
        makeHitchcockBeat(shot, 2, 0.38, 0.72, {
          beatTitle: 'Cine Puro (2/3) · Subjetivo POV hacia Pluto en el suelo',
          camera: {
            shotType: 'POV',
            movement: 'rack_focus',
            subject: 'wife',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 65,
            fovStart: 21.5,
            fovEnd: 18.8,
            ease: 'power2.out',
            intensity: 0.72,
            focusSubject: 'pluto',
            rackToSubject: 'narrator',
            explicitPos: [0.92, 1.16, 1.72],
            explicitEndPos: [0.68, 0.94, 1.48],
            explicitTarget: [-0.15, 0.44, 0.72],
            explicitEndTarget: [-0.12, 0.42, 0.75],
          },
          actors: {
            wife: makeBehavior('sorpresa', 'speaker', {
              emotionIntensity: 0.82,
              gestureKind: 'plead',
              lookAt: 'pluto',
            }),
            narrator: makeBehavior('desconfianza', 'listener', {
              emotionIntensity: 0.58,
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'wife',
          activeListener: 'narrator',
          emotionNote: 'Lo que ve la mirada inquieta: el felino inmóvil frente al sillón',
          cutMotivation: 'Plano subjetivo POV + rack focus sobre el presagio negro con biblioteca al fondo',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
        makeHitchcockBeat(shot, 3, 0.72, 1.0, {
          beatTitle: 'Cine Puro (3/3) · Contraplano de reacción del narrador',
          camera: {
            shotType: 'contraplano',
            movement: 'pan',
            subject: 'narrator',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 50,
            fovStart: 21.5,
            fovEnd: 19.5,
            ease: 'sine.inOut',
            intensity: 0.55,
            focusSubject: 'narrator',
            explicitPos: [0.85, 1.50, 1.48],
            explicitEndPos: [0.68, 1.48, 1.32],
            explicitTarget: [-0.38, 1.48, 0.28],
            explicitEndTarget: [-0.45, 1.48, 0.32],
          },
          actors: {
            narrator: makeBehavior('desconfianza', 'reactor', {
              emotionIntensity: 0.68,
              gestureKind: 'conversational',
              lookAt: 'wife',
            }),
            wife: makeBehavior('alegria', 'listener', {
              emotionIntensity: 0.6,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'wife',
          activeListener: 'narrator',
          emotionNote: 'Incredulidad que siembra la sospecha en la mirada del marido',
          cutMotivation: 'Cierre de tríada Kuleshov con rostro del Narrador hacia muro izquierdo',
          photographyProfile: forcedPhoto ?? 'conversacion',
        }),
      ];

    case 's05':
      return [
        makeHitchcockBeat(shot, 1, 0, 0.52, {
          beatTitle: 'Bomba bajo la mesa · Botella en tercio derecho y acorralamiento',
          camera: {
            shotType: 'PA',
            movement: 'dolly_in',
            subject: 'narrator',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 35,
            fovStart: 27.5,
            fovEnd: 24.5,
            ease: 'power2.inOut',
            intensity: 0.85,
            focusSubject: 'prop_bottle',
            rackToSubject: 'narrator',
            rollRad: 0.036,
            explicitPos: [1.62, 1.36, 1.95],
            explicitEndPos: [0.85, 1.30, 1.52],
            explicitTarget: [0.35, 1.16, -0.45],
            explicitEndTarget: [1.14, 1.12, -0.80],
          },
          actors: {
            narrator: makeBehavior('ira', 'speaker', {
              emotionIntensity: 0.88,
              gestureKind: 'accuse',
              lookAt: 'wife',
            }),
            wife: makeBehavior('miedo', 'reactor', {
              emotionIntensity: 0.9,
              gestureKind: 'defensive_chest',
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Embriaguez amenazante frente a la esposa acorralada',
          cutMotivation: 'Composición en profundidad con botella en primer término, rostro en sombras y sujeción del brazo',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
        makeHitchcockBeat(shot, 2, 0.52, 1.0, {
          beatTitle: 'Empujón y desplome de la esposa ante la chimenea',
          camera: {
            shotType: 'PE',
            movement: 'truck_right',
            subject: 'wife',
            secondarySubject: 'narrator',
            axisSide: 1,
            lensMm: 35,
            fovStart: 30.0,
            fovEnd: 28.5,
            ease: 'power2.out',
            intensity: 0.78,
            focusSubject: 'wife',
            rollRad: -0.034,
            explicitPos: [-0.72, 1.42, 2.48],
            explicitEndPos: [0.08, 1.28, 2.38],
            explicitTarget: [1.18, 0.96, -0.82],
            explicitEndTarget: [1.46, 0.88, -1.02],
          },
          actors: {
            narrator: makeBehavior('ira', 'speaker', {
              emotionIntensity: 0.92,
              gestureKind: 'accuse',
              lookAt: 'wife',
            }),
            wife: makeBehavior('miedo', 'reactor', {
              emotionIntensity: 0.95,
              gestureKind: 'recoil',
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Desplome físico y terror bajo el dominio del marido',
          cutMotivation: 'Plano entero dinámico que recoge el empujón, la botella caída y el colapso junto al hogar',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
      ];

    case 's06':
      return [
        makeHitchcockBeat(shot, 1, 0, 0.32, {
          beatTitle: 'Preparación · Encierro en plano americano hacia la librería',
          choreographyStage: 'preparacion',
          camera: {
            shotType: 'PA',
            movement: 'dolly_in',
            subject: 'narrator',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 40,
            fovStart: 23.5,
            fovEnd: 20.5,
            ease: 'power2.inOut',
            intensity: 0.88,
            focusSubject: 'narrator',
            explicitPos: [1.55, 1.36, 1.85],
            explicitEndPos: [1.22, 1.32, 1.52],
            explicitTarget: [0.05, 1.28, 0.35],
            explicitEndTarget: [0.08, 1.24, 0.38],
          },
          actors: {
            narrator: makeBehavior('tension', 'speaker', {
              emotionIntensity: 0.88,
              gestureKind: 'clench',
              choreographyStage: 'preparacion',
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Tensión contenida previa al zarpazo',
          cutMotivation: 'Aproximación inexorable antes del corte rápido de Hitchcock',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
        makeHitchcockBeat(shot, 2, 0.32, 0.56, {
          beatTitle: 'Ejecución · Teleobjetivo 85mm al cortaplumas',
          choreographyStage: 'ejecucion',
          camera: {
            shotType: 'PD',
            movement: 'rack_focus',
            subject: 'prop_knife',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 85,
            fovStart: 19,
            fovEnd: 17,
            ease: 'power3.out',
            intensity: 0.85,
            focusSubject: 'prop_knife',
            rackToSubject: 'pluto',
            explicitPos: [0.95, 0.96, 1.45],
            explicitEndPos: [0.78, 0.82, 1.15],
            explicitTarget: [0.18, 0.72, 0.42],
            explicitEndTarget: [0.22, 0.48, 0.55],
          },
          actors: {
            narrator: makeBehavior('ira', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'strike',
              choreographyStage: 'ejecucion',
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Foco quirúrgico en la hoja antes del golpe',
          cutMotivation: 'Montaje fragmentado estilo Psicosis: objeto letal -> víctima sin mostrar sangre gratuita',
          photographyProfile: forcedPhoto ?? 'accion',
        }),
        makeHitchcockBeat(shot, 3, 0.56, 0.78, {
          beatTitle: 'Impacto · Contrapicado con efecto Vértigo',
          choreographyStage: 'impacto',
          camera: {
            shotType: 'contrapicado',
            movement: 'dolly_zoom',
            subject: 'narrator',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 28,
            fovStart: 20,
            fovEnd: 30,
            ease: 'expo.out',
            intensity: 1.05,
            focusSubject: 'narrator',
            rollRad: 0.08,
            explicitPos: [1.18, 0.74, 1.72],
            explicitEndPos: [1.75, 0.70, 2.22],
            explicitTarget: [0.05, 1.48, 0.35],
            explicitEndTarget: [0.05, 1.52, 0.35],
          },
          actors: {
            narrator: makeBehavior('ira', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'strike',
              choreographyStage: 'impacto',
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Abismo moral en contrapicado y Dolly Zoom',
          cutMotivation: 'Efecto Vértigo en contrapicado bajo vigas oscuras en el instante del arrebato',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
        makeHitchcockBeat(shot, 4, 0.78, 1.0, {
          beatTitle: 'Consecuencia · Reacción de Pluto tuerto',
          choreographyStage: 'consecuencia',
          camera: {
            shotType: 'reaccion',
            movement: 'dolly_out',
            subject: 'pluto',
            secondarySubject: 'narrator',
            axisSide: 1,
            lensMm: 75,
            fovStart: 20,
            fovEnd: 23.5,
            ease: 'power2.out',
            intensity: 0.85,
            focusSubject: 'pluto',
            explicitPos: [1.95, 0.65, 1.35],
            explicitEndPos: [2.32, 0.78, 1.72],
            explicitTarget: [0.85, 0.42, 0.15],
            explicitEndTarget: [1.12, 0.40, -0.32],
          },
          actors: {
            narrator: makeBehavior('desesperacion', 'reactor', {
              emotionIntensity: 0.86,
              gestureKind: 'recoil',
              choreographyStage: 'consecuencia',
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Retroceso de la cámara ante la criatura mutilada',
          cutMotivation: 'Dejar respirar el horror moral en la fuga de Pluto',
          photographyProfile: forcedPhoto ?? 'horror',
          transitionType: 'encadenado',
        }),
      ];

    case 's07':
      return [
        makeHitchcockBeat(shot, 1, 0, 1.0, {
          beatTitle: 'Acecho lateral entre las sombras del jardín nocturno',
          camera: {
            shotType: 'PE',
            movement: 'tracking',
            subject: 'narrator',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 35,
            fovStart: 24,
            fovEnd: 21.5,
            ease: 'power1.inOut',
            intensity: 0.9,
            focusSubject: 'narrator',
            rollRad: -0.03,
            explicitPos: [1.15, 1.28, 2.35],
            explicitEndPos: [1.85, 1.34, 1.85],
            explicitTarget: [-1.15, 1.05, 0.48],
            explicitEndTarget: [0.15, 1.08, 0.12],
          },
          actors: {
            narrator: makeBehavior('determinacion', 'speaker', {
              emotionIntensity: 0.9,
              gestureKind: 'clench',
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Persecución silenciosa con el roble y la ventana iluminada detrás',
          cutMotivation: 'Travelling voyerista en el sendero nocturno hacia el roble del ahorcamiento',
          photographyProfile: forcedPhoto ?? 'nocturno',
        }),
      ];

    case 's08':
      return [
        makeHitchcockBeat(shot, 1, 0, 0.44, {
          beatTitle: 'Preparación · Contrapicado bajo la rama fatídica',
          choreographyStage: 'preparacion',
          camera: {
            shotType: 'contrapicado',
            movement: 'dolly_in',
            subject: 'narrator',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 40,
            fovStart: 24,
            fovEnd: 20.5,
            ease: 'power2.inOut',
            intensity: 0.82,
            focusSubject: 'narrator',
            explicitPos: [0.85, 0.68, 2.15],
            explicitEndPos: [0.45, 0.74, 1.68],
            explicitTarget: [0.15, 1.56, 0.08],
            explicitEndTarget: [0.28, 1.62, 0.04],
          },
          actors: {
            narrator: makeBehavior('tristeza', 'speaker', {
              emotionIntensity: 0.9,
              gestureKind: 'clench',
              choreographyStage: 'preparacion',
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Frialdad y lágrimas bajo la rama recortada ante la luna',
          cutMotivation: 'Contrapicado opresivo que recorta la silueta bajo el roble nudoso',
          photographyProfile: forcedPhoto ?? 'nocturno',
        }),
        makeHitchcockBeat(shot, 2, 0.44, 1.0, {
          beatTitle: 'Grúa ascendente en el jardín lunar (Encadenados)',
          choreographyStage: 'consecuencia',
          camera: {
            shotType: 'picado',
            movement: 'crane_up',
            subject: 'narrator',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 30,
            fovStart: 23.5,
            fovEnd: 26.5,
            ease: 'power2.out',
            intensity: 0.92,
            focusSubject: 'narrator',
            rollRad: -0.038,
            explicitPos: [-1.35, 2.15, 2.45],
            explicitEndPos: [-1.75, 2.72, 2.95],
            explicitTarget: [0.18, 1.15, 0.15],
            explicitEndTarget: [0.22, 1.25, 0.08],
          },
          actors: {
            narrator: makeBehavior('desesperacion', 'reactor', {
              emotionIntensity: 0.94,
              gestureKind: 'recoil',
              choreographyStage: 'consecuencia',
              lookAt: [0.55, 1.85, 0],
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Distanciamiento moral desde el plano picado con la soga mecida',
          cutMotivation: 'Grúa ascendente de Hitchcock manteniendo el jardín y bosque nocturno en cuadro',
          photographyProfile: forcedPhoto ?? 'exterior',
        }),
      ];

    case 's09':
      return [
        makeHitchcockBeat(shot, 1, 0, 1.0, {
          beatTitle: 'Fuga entre humo carmesí frente a la viga ardiente',
          camera: {
            shotType: 'PG',
            movement: 'tracking',
            subject: 'narrator',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 28,
            fovStart: 27,
            fovEnd: 24,
            ease: 'power2.out',
            intensity: 0.95,
            focusSubject: 'narrator',
            rollRad: -0.04,
            explicitPos: [2.88, 1.24, 2.62],
            explicitEndPos: [3.28, 1.38, 2.82],
            explicitTarget: [0.25, 1.08, 0.15],
            explicitEndTarget: [1.35, 1.12, 0.95],
          },
          actors: {
            narrator: makeBehavior('miedo', 'speaker', {
              emotionIntensity: 0.95,
              gestureKind: 'recoil',
              lookAt: [2.8, 1.2, 2.0],
            }),
            wife: makeBehavior('miedo', 'reactor', {
              emotionIntensity: 0.95,
              gestureKind: 'recoil',
              lookAt: 'narrator',
            }),
            servant: makeBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.9,
              gestureKind: 'point',
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'crowd',
          activeListener: 'narrator',
          emotionNote: 'Caos luminoso rojo frente al dormitorio envuelto en llamas',
          cutMotivation: 'Barrido rasante capturando las sombras de los fugitivos ante el fuego',
          photographyProfile: forcedPhoto ?? 'accion',
        }),
      ];

    case 's10':
      return [
        makeHitchcockBeat(shot, 1, 0, 0.52, {
          beatTitle: 'La multitud revela el tabique superviviente',
          camera: {
            shotType: 'PG',
            movement: 'dolly_in',
            subject: 'prop_wall',
            secondarySubject: 'crowd1',
            axisSide: 1,
            lensMm: 32,
            fovStart: 25,
            fovEnd: 21.5,
            ease: 'power2.inOut',
            intensity: 0.85,
            focusSubject: 'prop_wall',
            explicitPos: [0.55, 1.68, 3.35],
            explicitEndPos: [0.18, 1.56, 2.45],
            explicitTarget: [0, 1.48, -0.98],
            explicitEndTarget: [0, 1.54, -1.05],
          },
          actors: {
            narrator: makeBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.85,
              lookAt: 'prop_wall',
            }),
            crowd1: makeBehavior('sorpresa', 'speaker', {
              emotionIntensity: 0.85,
              gestureKind: 'point',
              lookAt: 'prop_wall',
            }),
            crowd2: makeBehavior('miedo', 'reactor', {
              emotionIntensity: 0.8,
              gestureKind: 'defensive_chest',
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'crowd',
          activeListener: 'narrator',
          emotionNote: 'Silencio espectral ante la silueta grabada',
          cutMotivation: 'Abrir paso entre los vecinos hasta el bajorrelieve en el yeso blanco',
          photographyProfile: forcedPhoto ?? 'exterior',
        }),
        makeHitchcockBeat(shot, 2, 0.52, 1.0, {
          beatTitle: 'Primer plano con rack focus del rostro al bajorrelieve',
          camera: {
            shotType: 'PP',
            movement: 'rack_focus',
            subject: 'narrator',
            secondarySubject: 'prop_wall',
            axisSide: 1,
            lensMm: 65,
            fovStart: 21.5,
            fovEnd: 19,
            ease: 'power2.out',
            intensity: 0.78,
            focusSubject: 'narrator',
            rackToSubject: 'prop_wall',
            explicitPos: [1.05, 1.48, 2.08],
            explicitEndPos: [0.88, 1.50, 1.72],
            explicitTarget: [0.35, 1.52, 0.65],
            explicitEndTarget: [0.12, 1.54, -0.85],
          },
          actors: {
            narrator: makeBehavior('miedo', 'reactor', {
              emotionIntensity: 0.92,
              gestureKind: 'recoil',
              lookAt: 'prop_wall',
            }),
            crowd1: makeBehavior('desconfianza', 'speaker', {
              emotionIntensity: 0.8,
              gestureKind: 'point',
              lookAt: 'prop_wall',
            }),
            crowd2: makeBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.8,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'crowd',
          activeListener: 'narrator',
          emotionNote: 'Asombro culpable ante el espectro de yeso',
          cutMotivation: 'Rack focus entre la mirada aterrada y la impronta de la cuerda',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
      ];

    case 's11':
      return [
        makeHitchcockBeat(shot, 1, 0, 1.0, {
          beatTitle: 'Efecto Vértigo frente al muro espectral',
          camera: {
            shotType: 'PPP',
            movement: 'dolly_zoom',
            subject: 'narrator',
            axisSide: 1,
            lensMm: 50,
            fovStart: 19.5,
            fovEnd: 31,
            ease: 'power2.inOut',
            intensity: 0.95,
            focusSubject: 'narrator',
            rollRad: 0.038,
            explicitPos: [0.64, 1.52, 1.44],
            explicitEndPos: [1.26, 1.55, 2.35],
            explicitTarget: [0.35, 1.54, 0.65],
            explicitEndTarget: [0.35, 1.54, 0.65],
          },
          actors: {
            narrator: makeBehavior('desesperacion', 'speaker', {
              emotionIntensity: 0.9,
              gestureKind: 'clench',
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Vértigo psicológico mientras persiste el fantasma del gato',
          cutMotivation: 'Contra-zoom de Hitchcock que deforma el tabique de yeso tras el rostro',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
      ];

    case 's12':
      return [
        makeHitchcockBeat(shot, 1, 0, 0.48, {
          beatTitle: 'Paneo por el bodegón hacia barra y toneles',
          camera: {
            shotType: 'PG',
            movement: 'pan',
            subject: 'narrator',
            secondarySubject: 'cat2',
            axisSide: 1,
            lensMm: 35,
            fovStart: 25.5,
            fovEnd: 23,
            ease: 'sine.inOut',
            intensity: 0.82,
            focusSubject: 'narrator',
            explicitPos: [2.55, 1.48, 2.25],
            explicitEndPos: [2.05, 1.44, 2.05],
            explicitTarget: [0.22, 1.12, -0.72],
            explicitEndTarget: [-0.52, 1.18, -0.55],
          },
          actors: {
            narrator: makeBehavior('sorpresa', 'speaker', {
              emotionIntensity: 0.78,
              gestureKind: 'conversational',
              lookAt: 'cat2',
            }),
            tavernkeeper: makeBehavior('desconfianza', 'bystander', {
              emotionIntensity: 0.65,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'tavernkeeper',
          emotionNote: 'Descubrimiento entre tinieblas alcohólicas',
          cutMotivation: 'Paneo lento de la barra iluminada a la silueta negra sobre el barril',
          photographyProfile: forcedPhoto ?? 'interior',
        }),
        makeHitchcockBeat(shot, 2, 0.48, 1.0, {
          beatTitle: 'Detalle 75mm del segundo gato sobre el tonel',
          camera: {
            shotType: 'PD',
            movement: 'dolly_in',
            subject: 'cat2',
            secondarySubject: 'narrator',
            axisSide: 1,
            lensMm: 75,
            fovStart: 21.5,
            fovEnd: 17.5,
            ease: 'power2.inOut',
            intensity: 0.88,
            focusSubject: 'cat2',
            explicitPos: [0.85, 1.45, 1.05],
            explicitEndPos: [0.35, 1.48, 0.48],
            explicitTarget: [-0.55, 1.38, -0.55],
            explicitEndTarget: [-0.55, 1.38, -0.55],
          },
          actors: {
            narrator: makeBehavior('sorpresa', 'speaker', {
              emotionIntensity: 0.82,
              gestureKind: 'conversational',
              lookAt: 'cat2',
            }),
            tavernkeeper: makeBehavior('desconfianza', 'bystander', {
              emotionIntensity: 0.68,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'tavernkeeper',
          emotionNote: 'Atractivo inquietante de la mancha blanca en el pecho',
          cutMotivation: 'Acercamiento óptico 75mm hacia la marca blanca indefinida sobre el barril',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
      ];

    case 's13':
      return [
        makeHitchcockBeat(shot, 1, 0, 0.5, {
          beatTitle: 'Diálogo OTS tenso con el tabernero tras la barra',
          camera: {
            shotType: 'OTS',
            movement: 'pan',
            subject: 'tavernkeeper',
            secondarySubject: 'narrator',
            axisSide: 1,
            lensMm: 50,
            fovStart: 22.5,
            fovEnd: 20,
            ease: 'sine.inOut',
            intensity: 0.72,
            focusSubject: 'tavernkeeper',
            explicitPos: [0.85, 1.48, 1.55],
            explicitEndPos: [0.68, 1.48, 1.25],
            explicitTarget: [1.38, 1.50, -1.05],
            explicitEndTarget: [1.45, 1.50, -1.08],
          },
          actors: {
            tavernkeeper: makeBehavior('desconfianza', 'speaker', {
              emotionIntensity: 0.84,
              gestureKind: 'conversational',
              lookAt: 'narrator',
            }),
            narrator: makeBehavior('tension', 'listener', {
              emotionIntensity: 0.78,
              lookAt: 'tavernkeeper',
            }),
          },
          activeSpeaker: 'tavernkeeper',
          activeListener: 'narrator',
          emotionNote: 'Extrañeza seca: nadie había visto al gato antes',
          cutMotivation: 'OTS con las botellas de ginebra brillando en el fondo oscuro de la taberna',
          photographyProfile: forcedPhoto ?? 'conversacion',
        }),
        makeHitchcockBeat(shot, 2, 0.5, 1.0, {
          beatTitle: 'Seguimiento de la sombra felina en el bodegón',
          camera: {
            shotType: 'PE',
            movement: 'tracking',
            subject: 'narrator',
            secondarySubject: 'cat2',
            axisSide: 1,
            lensMm: 35,
            fovStart: 23.5,
            fovEnd: 25,
            ease: 'power2.out',
            intensity: 0.85,
            focusSubject: 'cat2',
            explicitPos: [2.65, 1.32, 2.38],
            explicitEndPos: [3.15, 1.36, 2.55],
            explicitTarget: [0.65, 0.95, 0.25],
            explicitEndTarget: [1.65, 0.95, 1.15],
          },
          actors: {
            narrator: makeBehavior('tension', 'listener', {
              emotionIntensity: 0.8,
              lookAt: 'cat2',
            }),
            tavernkeeper: makeBehavior('desconfianza', 'bystander', {
              emotionIntensity: 0.62,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'tavernkeeper',
          activeListener: 'narrator',
          emotionNote: 'El destino sigue sus pasos al salir a la noche',
          cutMotivation: 'Tracking lateral con foco fijado en el gato que lo escolta',
          photographyProfile: forcedPhoto ?? 'interior',
        }),
      ];

    case 's14':
      return [
        makeHitchcockBeat(shot, 1, 0, 1.0, {
          beatTitle: 'Asedio obsesivo bajo los pies en la casa arruinada',
          camera: {
            shotType: 'PA',
            movement: 'truck_right',
            subject: 'narrator',
            secondarySubject: 'cat2',
            axisSide: 1,
            lensMm: 35,
            fovStart: 23,
            fovEnd: 20.5,
            ease: 'power2.inOut',
            intensity: 0.88,
            focusSubject: 'cat2',
            rackToSubject: 'narrator',
            rollRad: 0.042,
            explicitPos: [2.12, 1.18, 2.12],
            explicitEndPos: [2.42, 1.24, 1.92],
            explicitTarget: [-0.15, 1.15, 0.15],
            explicitEndTarget: [0.65, 1.25, 0.15],
          },
          actors: {
            narrator: makeBehavior('desconfianza', 'speaker', {
              emotionIntensity: 0.88,
              gestureKind: 'recoil',
              lookAt: 'cat2',
            }),
            wife: makeBehavior('tristeza', 'listener', {
              emotionIntensity: 0.74,
              lookAt: 'cat2',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Paranoia creciente en la casa empobrecida',
          cutMotivation: 'Travelling lateral con inclinación holandesa y rack focus gato -> rostro',
          photographyProfile: forcedPhoto ?? 'nocturno',
        }),
      ];

    case 's15':
      return [
        makeHitchcockBeat(shot, 1, 0, 0.54, {
          beatTitle: 'Teleobjetivo 85mm · Mancha nítida del Patíbulo',
          camera: {
            shotType: 'PD',
            movement: 'rack_focus',
            subject: 'cat2',
            secondarySubject: 'narrator',
            axisSide: 1,
            lensMm: 85,
            fovStart: 22,
            fovEnd: 17.5,
            ease: 'power2.inOut',
            intensity: 0.92,
            focusSubject: 'cat2',
            rackToSubject: 'narrator',
            explicitPos: [1.58, 0.72, 1.62],
            explicitEndPos: [1.28, 0.58, 1.26],
            explicitTarget: [0.68, 0.44, 0.56],
            explicitEndTarget: [0.72, 0.42, 0.58],
          },
          actors: {
            narrator: makeBehavior('miedo', 'speaker', {
              emotionIntensity: 0.94,
              gestureKind: 'recoil',
              lookAt: 'cat2',
            }),
            wife: makeBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.86,
              gestureKind: 'point',
              lookAt: 'cat2',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Horror helado al reconocer la figura de la horca',
          cutMotivation: 'Plano detalle implacable del pecho blanco con rack focus al terror',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
        makeHitchcockBeat(shot, 2, 0.54, 1.0, {
          beatTitle: 'Vértigo absoluto ante la condena dibujada',
          camera: {
            shotType: 'PPP',
            movement: 'dolly_zoom',
            subject: 'narrator',
            secondarySubject: 'cat2',
            axisSide: 1,
            lensMm: 45,
            fovStart: 19,
            fovEnd: 32,
            ease: 'power3.out',
            intensity: 1.0,
            focusSubject: 'narrator',
            rollRad: 0.068,
            explicitPos: [1.14, 1.48, 1.22],
            explicitEndPos: [1.85, 1.52, 2.02],
            explicitTarget: [0.85, 1.54, 0.25],
            explicitEndTarget: [0.85, 1.54, 0.25],
          },
          actors: {
            narrator: makeBehavior('desesperacion', 'speaker', {
              emotionIntensity: 0.98,
              gestureKind: 'defensive_chest',
              lookAt: 'cat2',
            }),
            wife: makeBehavior('miedo', 'listener', {
              emotionIntensity: 0.9,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Asfixia mental ante el espectro vivo del patíbulo',
          cutMotivation: 'Dolly Zoom maestro de Hitchcock en el punto álgido del terror psicológico',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
      ];

    case 's16':
      return [
        makeHitchcockBeat(shot, 1, 0, 1.0, {
          beatTitle: 'Contrapicado ascendente en la escalera del sótano (Psicosis)',
          camera: {
            shotType: 'contrapicado',
            movement: 'crane_up',
            subject: 'narrator',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 30,
            fovStart: 29,
            fovEnd: 25,
            ease: 'power2.inOut',
            intensity: 0.92,
            focusSubject: 'narrator',
            rollRad: -0.045,
            explicitPos: [-1.18, 0.72, 1.85],
            explicitEndPos: [-0.62, 0.86, 1.98],
            explicitTarget: [1.38, 1.92, -0.08],
            explicitEndTarget: [0.55, 1.38, 0.22],
          },
          actors: {
            narrator: makeBehavior('ira', 'speaker', {
              emotionIntensity: 0.92,
              gestureKind: 'clench',
              lookAt: 'cat2',
            }),
            wife: makeBehavior('miedo', 'reactor', {
              emotionIntensity: 0.88,
              gestureKind: 'plead',
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Descenso claustrofóbico guiado por la fatalidad desde el pie de la escalera',
          cutMotivation: 'Ángulo clásico de Psicosis mirando hacia lo alto de los peldaños en penumbra',
          photographyProfile: forcedPhoto ?? 'nocturno',
        }),
      ];

    case 's17':
      return [
        makeHitchcockBeat(shot, 1, 0, 0.34, {
          beatTitle: 'Preparación · Contrapicado del hacha suspendida',
          choreographyStage: 'preparacion',
          camera: {
            shotType: 'contrapicado',
            movement: 'dolly_in',
            subject: 'narrator',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 35,
            fovStart: 23.5,
            fovEnd: 19.5,
            ease: 'power2.inOut',
            intensity: 0.95,
            focusSubject: 'prop_axe',
            rackToSubject: 'narrator',
            rollRad: -0.058,
            explicitPos: [0.95, 0.78, 1.68],
            explicitEndPos: [0.68, 0.82, 1.38],
            explicitTarget: [0.28, 1.52, 0.38],
            explicitEndTarget: [0.32, 1.54, 0.36],
          },
          actors: {
            narrator: makeBehavior('ira', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'strike',
              choreographyStage: 'preparacion',
              lookAt: 'cat2',
            }),
            wife: makeBehavior('miedo', 'reactor', {
              emotionIntensity: 0.96,
              gestureKind: 'plead',
              choreographyStage: 'preparacion',
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'La amenaza del hacha domina el cuadro frente al muro sepulcral',
          cutMotivation: 'Enfoque rack desde el filo del hacha hacia el rostro enfurecido',
          photographyProfile: forcedPhoto ?? 'accion',
        }),
        makeHitchcockBeat(shot, 2, 0.34, 0.66, {
          beatTitle: 'Impacto · Corte seco sobre la intervención',
          choreographyStage: 'impacto',
          camera: {
            shotType: 'PM',
            movement: 'shake',
            subject: 'wife',
            secondarySubject: 'narrator',
            axisSide: 1,
            lensMm: 50,
            fovStart: 21.5,
            fovEnd: 19,
            ease: 'expo.out',
            intensity: 1.1,
            focusSubject: 'wife',
            rollRad: 0.055,
            explicitPos: [1.45, 1.46, 1.35],
            explicitEndPos: [1.22, 1.42, 1.15],
            explicitTarget: [0.42, 1.38, 0.18],
            explicitEndTarget: [0.38, 1.36, 0.15],
          },
          actors: {
            narrator: makeBehavior('ira', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'strike',
              choreographyStage: 'impacto',
              lookAt: 'wife',
            }),
            wife: makeBehavior('miedo', 'reactor', {
              emotionIntensity: 1.0,
              gestureKind: 'defensive_chest',
              choreographyStage: 'impacto',
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Fuerza de choque mediante montaje y sacudida de cámara',
          cutMotivation: 'Impacto elíptico: sugerir la brutalidad mediante el rostro y el desvío',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
        makeHitchcockBeat(shot, 3, 0.66, 1.0, {
          beatTitle: 'Consecuencia · Picado diagonal frío tras el crimen',
          choreographyStage: 'consecuencia',
          camera: {
            shotType: 'picado',
            movement: 'crane_up',
            subject: 'narrator',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 35,
            fovStart: 21,
            fovEnd: 23.5,
            ease: 'power2.out',
            intensity: 0.85,
            focusSubject: 'narrator',
            explicitPos: [1.62, 2.02, 1.78],
            explicitEndPos: [2.05, 2.18, 2.12],
            explicitTarget: [0.22, 0.82, 0.22],
            explicitEndTarget: [0.22, 0.78, 0.18],
          },
          actors: {
            narrator: makeBehavior('determinacion', 'reactor', {
              emotionIntensity: 0.9,
              gestureKind: 'none',
              choreographyStage: 'consecuencia',
              lookAt: 'wife',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Silencio gélido sobre el crimen consumado',
          cutMotivation: 'Retroceso en picado contenido sin mostrar vacío exterior',
          photographyProfile: forcedPhoto ?? 'nocturno',
        }),
      ];

    case 's18':
    case 's19':
      return [
        makeHitchcockBeat(shot, 1, 0, 1.0, {
          beatTitle:
            shot.id === 's18'
              ? 'Complicidad tensa: ocultando el cuerpo en la falsa chimenea'
              : 'Sellado metódico del muro de argamasa',
          camera: {
            shotType: shot.id === 's18' ? 'PE' : 'PM',
            movement: shot.id === 's18' ? 'truck_left' : 'dolly_in',
            subject: 'narrator',
            secondarySubject: 'prop_wall',
            axisSide: 1,
            lensMm: shot.id === 's18' ? 38 : 50,
            fovStart: 23,
            fovEnd: 19,
            ease: 'power2.inOut',
            intensity: 0.86,
            focusSubject: 'prop_wall',
            explicitPos: shot.id === 's18' ? [0.45, 1.38, 1.85] : [0.35, 1.40, 1.55],
            explicitEndPos: shot.id === 's18' ? [-0.25, 1.35, 1.65] : [-0.05, 1.38, 0.72],
            explicitTarget: shot.id === 's18' ? [-0.75, 1.08, -1.05] : [-0.85, 1.32, -1.15],
            explicitEndTarget: shot.id === 's18' ? [-0.85, 1.10, -1.15] : [-0.88, 1.34, -1.25],
          },
          actors: {
            narrator: makeBehavior('determinacion', 'speaker', {
              emotionIntensity: 0.88,
              gestureKind: shot.id === 's19' ? 'defensive_chest' : 'conversational',
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote:
            shot.id === 's18'
              ? 'Suspense procesal de encubrimiento paso a paso'
              : 'Engaño perfecto antes de la visita policial',
          cutMotivation: 'Mantener el foco sobre el muro de ladrillo que guarda el secreto',
          photographyProfile: forcedPhoto ?? 'nocturno',
        }),
      ];

    case 's20':
      return [
        makeHitchcockBeat(shot, 1, 0, 0.55, {
          beatTitle: 'Arco de suspense con agentes y tabique sellado en cuadro',
          camera: {
            shotType: 'PG',
            movement: 'arc',
            subject: 'narrator',
            secondarySubject: 'officer1',
            axisSide: 1,
            lensMm: 32,
            fovStart: 25.5,
            fovEnd: 22.5,
            ease: 'sine.inOut',
            intensity: 0.84,
            focusSubject: 'narrator',
            explicitPos: [2.35, 1.54, 2.08],
            explicitEndPos: [1.35, 1.48, 2.22],
            explicitTarget: [-0.45, 1.18, -0.78],
            explicitEndTarget: [-0.55, 1.20, -0.82],
          },
          actors: {
            narrator: makeBehavior('desconfianza', 'speaker', {
              emotionIntensity: 0.74,
              gestureKind: 'defensive_chest',
              lookAt: 'officer1',
            }),
            officer1: makeBehavior('desconfianza', 'listener', {
              emotionIntensity: 0.7,
              lookAt: 'prop_wall',
            }),
            officer2: makeBehavior('tension', 'bystander', {
              emotionIntensity: 0.65,
              lookAt: 'narrator',
            }),
            officer3: makeBehavior('tension', 'bystander', {
              emotionIntensity: 0.62,
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'El público sabe lo que hay tras la pared mientras la policía busca',
          cutMotivation: 'Regla de oro de Hitchcock: encuadrar simultáneamente a los agentes y al tabique sellado',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
        makeHitchcockBeat(shot, 2, 0.55, 1.0, {
          beatTitle: 'Rack focus del fanfarrón hacia el tabique',
          camera: {
            shotType: 'PA',
            movement: 'rack_focus',
            subject: 'narrator',
            secondarySubject: 'prop_wall',
            axisSide: 1,
            lensMm: 50,
            fovStart: 23,
            fovEnd: 20,
            ease: 'power2.inOut',
            intensity: 0.78,
            focusSubject: 'narrator',
            rackToSubject: 'prop_wall',
            explicitPos: [1.45, 1.38, 1.52],
            explicitEndPos: [1.15, 1.38, 1.28],
            explicitTarget: [-0.35, 1.32, -0.58],
            explicitEndTarget: [-0.68, 1.32, -1.05],
          },
          actors: {
            narrator: makeBehavior('determinacion', 'speaker', {
              emotionIntensity: 0.82,
              gestureKind: 'defensive_chest',
              lookAt: 'officer1',
            }),
            officer1: makeBehavior('desconfianza', 'listener', {
              emotionIntensity: 0.72,
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'La bomba bajo la mesa aguarda detrás del yeso fresco',
          cutMotivation: 'Cambiar foco del rostro confiado al muro sepulcral',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
      ];

    case 's21':
      return [
        makeHitchcockBeat(shot, 1, 0, 0.5, {
          beatTitle: 'Preparación · OTS de jactancia ante el comisario',
          choreographyStage: 'preparacion',
          camera: {
            shotType: 'OTS',
            movement: 'dolly_in',
            subject: 'narrator',
            secondarySubject: 'officer1',
            axisSide: 1,
            lensMm: 48,
            fovStart: 22.5,
            fovEnd: 19.5,
            ease: 'power2.inOut',
            intensity: 0.85,
            focusSubject: 'narrator',
            explicitPos: [-0.18, 1.52, 1.36],
            explicitEndPos: [-0.26, 1.52, 1.02],
            explicitTarget: [-0.38, 1.48, -0.72],
            explicitEndTarget: [-0.42, 1.48, -0.75],
          },
          actors: {
            narrator: makeBehavior('determinacion', 'speaker', {
              emotionIntensity: 0.88,
              gestureKind: 'slam_cane',
              choreographyStage: 'preparacion',
              lookAt: 'officer1',
            }),
            officer1: makeBehavior('desconfianza', 'listener', {
              emotionIntensity: 0.72,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'Soberbia suicida al borde de la revelación',
          cutMotivation: 'OTS que enfrenta la arrogancia del asesino con la pared del crimen detrás',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
        makeHitchcockBeat(shot, 2, 0.5, 1.0, {
          beatTitle: 'Ejecución · Detalle 75mm del golpe de bastón',
          choreographyStage: 'ejecucion',
          camera: {
            shotType: 'PD',
            movement: 'shake',
            subject: 'prop_wall',
            secondarySubject: 'narrator',
            axisSide: 1,
            lensMm: 50,
            fovStart: 28,
            fovEnd: 24.5,
            ease: 'expo.out',
            intensity: 0.98,
            focusSubject: 'prop_wall',
            explicitPos: [-1.28, 1.46, 1.62],
            explicitEndPos: [-1.14, 1.42, 1.18],
            explicitTarget: [-0.54, 1.28, -0.92],
            explicitEndTarget: [-0.58, 1.30, -0.96],
          },
          actors: {
            narrator: makeBehavior('determinacion', 'speaker', {
              emotionIntensity: 0.96,
              gestureKind: 'slam_cane',
              choreographyStage: 'ejecucion',
              lookAt: 'prop_wall',
            }),
            officer1: makeBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.82,
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'El golpe seco despierta la tumba sellada',
          cutMotivation: 'Plano detalle cerrado sobre el tabique en el instante del bastonazo',
          photographyProfile: forcedPhoto ?? 'accion',
        }),
      ];

    case 's22':
      return [
        makeHitchcockBeat(shot, 1, 0, 0.6, {
          beatTitle: 'Impacto · Contrapicado con Vértigo ante el alarido',
          choreographyStage: 'impacto',
          camera: {
            shotType: 'contrapicado',
            movement: 'dolly_zoom',
            subject: 'narrator',
            secondarySubject: 'prop_wall',
            axisSide: 1,
            lensMm: 40,
            fovStart: 25,
            fovEnd: 34,
            ease: 'expo.out',
            intensity: 1.05,
            focusSubject: 'narrator',
            rollRad: 0.082,
            explicitPos: [-0.28, 1.02, 1.85],
            explicitEndPos: [-0.58, 1.12, 2.92],
            explicitTarget: [-0.36, 1.36, -0.35],
            explicitEndTarget: [-0.82, 1.38, 0.22],
          },
          actors: {
            narrator: makeBehavior('miedo', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'recoil',
              choreographyStage: 'impacto',
              lookAt: 'prop_wall',
            }),
            officer1: makeBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.95,
              lookAt: 'prop_wall',
            }),
            officer2: makeBehavior('miedo', 'reactor', {
              emotionIntensity: 0.92,
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'Vértigo puro cuando responde la voz desde el muro',
          cutMotivation: 'Dolly Zoom y ángulo holandés máximo ante el aullido infernal',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
        makeHitchcockBeat(shot, 2, 0.6, 1.0, {
          beatTitle: 'Reacción · Whip Pan hacia el comisario atónito',
          choreographyStage: 'reaccion',
          camera: {
            shotType: 'reaccion',
            movement: 'whip_pan',
            subject: 'officer1',
            secondarySubject: 'prop_wall',
            axisSide: 1,
            lensMm: 50,
            fovStart: 21.5,
            fovEnd: 19,
            ease: 'power3.out',
            intensity: 0.88,
            focusSubject: 'officer1',
            explicitPos: [0.16, 1.56, 1.32],
            explicitEndPos: [0.20, 1.58, 0.88],
            explicitTarget: [0.22, 1.54, -0.55],
            explicitEndTarget: [0.42, 1.62, -0.68],
          },
          actors: {
            narrator: makeBehavior('desesperacion', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'recoil',
              choreographyStage: 'reaccion',
              lookAt: 'prop_wall',
            }),
            officer1: makeBehavior('sorpresa', 'reactor', {
              emotionIntensity: 1.0,
              gestureKind: 'point',
              choreographyStage: 'reaccion',
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'La sospecha se transforma en certeza inmediata',
          cutMotivation: 'Whip pan motivado por el grito hacia la reacción policial',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
      ];

    case 's23':
      return [
        makeHitchcockBeat(shot, 1, 0, 1.0, {
          beatTitle: 'Derrumbe del muro y revelación frontal en el sótano',
          choreographyStage: 'consecuencia',
          camera: {
            shotType: 'PE',
            movement: 'shake',
            subject: 'wife',
            secondarySubject: 'officer1',
            axisSide: 1,
            lensMm: 32,
            fovStart: 27,
            fovEnd: 23.5,
            ease: 'power2.out',
            intensity: 0.94,
            focusSubject: 'wife',
            rollRad: -0.036,
            explicitPos: [0.45, 1.44, 2.45],
            explicitEndPos: [0.15, 1.42, 1.88],
            explicitTarget: [-0.52, 1.18, -0.88],
            explicitEndTarget: [-0.72, 1.22, -1.15],
          },
          actors: {
            narrator: makeBehavior('desesperacion', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'recoil',
              lookAt: 'wife',
            }),
            officer1: makeBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.96,
              gestureKind: 'point',
              lookAt: 'wife',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'Caída del tabique y revelación sin obstrucciones',
          cutMotivation: 'Encuadre frontal con sacudida física del derrumbe ante la falsa chimenea',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
      ];

    case 's24':
    default:
      return [
        makeHitchcockBeat(shot, 1, 0, 0.55, {
          beatTitle: 'Detalle implacable · Ojo ardiente sobre la tumba',
          camera: {
            shotType: 'PD',
            movement: 'rack_focus',
            subject: 'cat2',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 58,
            fovStart: 26,
            fovEnd: 22.5,
            ease: 'power2.inOut',
            intensity: 0.86,
            focusSubject: 'cat2',
            rackToSubject: 'narrator',
            explicitPos: [0.44, 1.72, 0.68],
            explicitEndPos: [0.16, 1.72, 0.28],
            explicitTarget: [-1.0, 1.74, -1.45],
            explicitEndTarget: [-1.0, 1.74, -1.45],
          },
          actors: {
            narrator: makeBehavior('desesperacion', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'recoil',
              lookAt: 'cat2',
            }),
            officer1: makeBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.95,
              lookAt: 'cat2',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'El monstruo delator corona la tumba recién abierta',
          cutMotivation: 'Macro detalle 65mm del ojo ígneo seguido de rack focus al culpable',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
        makeHitchcockBeat(shot, 2, 0.55, 1.0, {
          beatTitle: 'Plano final de Hitchcock · Condena sellada',
          camera: {
            shotType: 'PP',
            movement: 'dolly_out',
            subject: 'cat2',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 45,
            fovStart: 22.5,
            fovEnd: 26.5,
            ease: 'power2.out',
            intensity: 0.85,
            focusSubject: 'cat2',
            explicitPos: [0.15, 1.66, 0.18],
            explicitEndPos: [0.85, 1.82, 1.52],
            explicitTarget: [-1.0, 1.48, -1.45],
            explicitEndTarget: [-0.95, 1.38, -1.45],
          },
          actors: {
            narrator: makeBehavior('desesperacion', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'defensive_chest',
              lookAt: 'cat2',
            }),
            officer1: makeBehavior('determinacion', 'reactor', {
              emotionIntensity: 0.9,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: '«¡Había emparedado al monstruo en la tumba!»',
          cutMotivation: 'Retroceso solemne final que deja al espectador frente al horror consumado',
          photographyProfile: forcedPhoto ?? 'horror',
          transitionType: 'encadenado',
        }),
      ];
  }
}

export function buildHitchcockDirectedBeats(
  shotsList: ShotSpec[] = SHOTS,
  overrideProfile: PhotographyProfileId | 'auto' = 'auto',
  focusMode: HitchcockFocusMode = 'auto'
): DirectedBeat[] {
  const beats: DirectedBeat[] = [];
  for (let sIdx = 0; sIdx < shotsList.length; sIdx++) {
    const shot = shotsList[sIdx];
    const subBeats = compileHitchcockShotBeats(shot, overrideProfile);
    for (let bIdx = 0; bIdx < subBeats.length; bIdx++) {
      const beat = subBeats[bIdx];
      if (shot.storyBeatRef && bIdx === 0) {
        if (shot.shotSize === 'PP' || shot.shotSize === 'PD') {
          beat.camera.shotType = shot.shotSize;
        }
        if (sIdx % 2 === 1 && beat.camera.movement === 'dolly_in') {
          beat.camera.movement = 'arc';
        }
      }
      if (focusMode !== 'auto') {
        const overrideTarget: FocusSubjectKey =
          focusMode === 'feline'
            ? shot.chapterId >= 7
              ? 'cat2'
              : 'pluto'
            : focusMode === 'macguffin'
            ? resolveHitchcockMacguffin(shot)
            : focusMode === 'wife'
            ? 'wife'
            : 'narrator';
        const prevFocus = beat.camera.focusSubject;
        beat.camera.focusSubject = overrideTarget;
        if (prevFocus !== overrideTarget) {
          beat.camera.rackToSubject = prevFocus;
        }
        // On non-explicit closeups/medium shots, keep focus lock aligned cleanly without breaking close-up guardrails
        if (!beat.camera.explicitPos && beat.camera.shotType !== 'PG' && beat.camera.shotType !== 'GPG') {
          if (focusMode === 'feline') {
            beat.camera.subject = shot.chapterId >= 7 ? 'cat2' : 'pluto';
          } else if (focusMode === 'wife' && shot.castActive.includes('wife')) {
            beat.camera.subject = 'wife';
          } else if (focusMode === 'narrator') {
            beat.camera.subject = 'narrator';
          }
        }
      }
      beats.push(beat);
    }
  }
  return beats;
}

export function computeHitchcockStageLighting(
  frame: Pick<TimelineFrameState, 'actors' | 'pluto' | 'cat2' | 'setId' | 'shot' | 'props'>,
  beat: DirectedBeat
): HitchcockStageLightingPlan {
  const focusKey = beat.camera.rackToSubject ?? beat.camera.focusSubject ?? resolveHitchcockMacguffin(frame.shot);
  const anchor = resolveSubjectAnchor(focusKey, frame);
  const tgt: [number, number, number] = [anchor.position[0], anchor.eyeY, anchor.position[2]];

  const isIntense =
    frame.shot.chapterId === 3 ||
    frame.shot.chapterId === 5 ||
    frame.shot.chapterId === 8 ||
    frame.shot.chapterId === 9 ||
    frame.shot.chapterId === 12;

  const spotColorHex =
    frame.setId === 'fire'
      ? 0xff6229
      : frame.setId === 'garden' || frame.setId === 'cellar'
      ? 0x9fc2f5
      : 0xffd290;

  return {
    keyMul: isIntense ? 0.96 : 0.90,
    rimMul: isIntense ? 1.85 : 1.65,
    fillMul: isIntense ? 0.42 : 0.44,
    fogMul: 1.08,
    vignetteFloor: 0.34,
    contrastBoostFloor: 1.15,
    spotColorHex,
    spotIntensity: isIntense ? 3.5 : 2.9,
    spotPosition: [
      Math.max(-3.6, Math.min(3.6, tgt[0] + 1.15)),
      Math.max(2.25, tgt[1] + 1.45),
      Math.max(-2.4, Math.min(2.7, tgt[2] + 0.95)),
    ],
    spotTarget: tgt,
    stageDirectiveLabel: `Claroscuro Hitchcock · Foco escénico en ${focusKey.replace('prop_', '')}`,
  };
}
