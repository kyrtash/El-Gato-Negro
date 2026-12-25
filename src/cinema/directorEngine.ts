import { evaluateCameraDirective } from './cameraRig';
import {
  inferDefaultPhotographyProfile,
  resolvePhotographyDirective,
} from './photographyAndMontage';
import type {
  ActorBehaviorDirective,
  ActorEmotion,
  ActorSlotKey,
  CameraDirective,
  ChoreographyStage,
  DirectedBeat,
  DirectorExecutionSnapshot,
  FocusSubjectKey,
  PhotographyProfileId,
} from './types';
import { SHOTS, type ShotSpec } from '../studio/productionData';
import type { TimelineFrameState } from '../studio/timeline';

export interface DirectorBeatOverride {
  beatId?: string;
  shotType?: CameraDirective['shotType'];
  movement?: CameraDirective['movement'];
  photographyProfile?: PhotographyProfileId;
  speakerEmotion?: ActorEmotion;
  listenerEmotion?: ActorEmotion;
  cutMotivation?: string;
}

export interface DirectorPlanPayload {
  sceneSummary: string;
  photographyProfile: PhotographyProfileId;
  beats: Array<{
    shotType: CameraDirective['shotType'];
    movement: CameraDirective['movement'];
    subject: FocusSubjectKey;
    secondarySubject?: FocusSubjectKey | null;
    durationFraction: number;
    speakerEmotion: ActorEmotion;
    listenerEmotion?: ActorEmotion;
    gestureKind?: ActorBehaviorDirective['gestureKind'];
    choreographyStage?: ChoreographyStage;
    cutMotivation: string;
  }>;
}

function makeActorBehavior(
  emotion: ActorEmotion,
  roleInBeat: ActorBehaviorDirective['roleInBeat'],
  opts: Partial<ActorBehaviorDirective> = {}
): ActorBehaviorDirective {
  return {
    emotion,
    emotionIntensity: opts.emotionIntensity ?? 0.85,
    roleInBeat,
    lookAt: opts.lookAt,
    gestureKind: opts.gestureKind ?? 'conversational',
    speechActive: opts.speechActive ?? roleInBeat === 'speaker',
    choreographyStage: opts.choreographyStage,
    advanceOffset: opts.advanceOffset ?? 0,
  };
}

function buildBeatFromOffsets(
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
    spokenLine?: string;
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
    id: `${shot.id}_b${subIndex}`,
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
      beatTitle: cfg.beatTitle,
      choreographyStage: cfg.choreographyStage,
      axisLineDeg: cfg.axisLineDeg ?? 18,
      activeSpeaker: cfg.activeSpeaker,
      activeListener: cfg.activeListener ?? null,
      spokenLine: cfg.spokenLine ?? shot.spokenText,
      emotionNote: cfg.emotionNote,
    },
    photography: resolvePhotographyDirective(
      photoProfile,
      shot.lightingMood,
      cfg.cutMotivation,
      cfg.transitionType ?? (subIndex === 1 ? shot.transitionIn : 'corte_directo')
    ),
  };
}

function compileShotToDirectedBeats(
  shot: ShotSpec,
  overrideProfile?: PhotographyProfileId | 'auto'
): DirectedBeat[] {
  const forcedPhoto = overrideProfile && overrideProfile !== 'auto' ? overrideProfile : undefined;
  const mapSpeaker = (): ActorSlotKey | 'crowd' => {
    if (shot.speaker === 'Esposa') return 'wife';
    if (shot.speaker === 'Tabernero') return 'tavernkeeper';
    if (shot.speaker === 'Multitud') return 'crowd';
    return 'narrator';
  };

  const refId = shot.storyBeatRef ?? shot.id;
  switch (refId) {
    case 's01':
      return [
        buildBeatFromOffsets(shot, 1, 0, 0.45, {
          beatTitle: 'Apertura en celda · Encuadre entero',
          camera: {
            shotType: 'PG',
            movement: 'dolly_in',
            subject: 'narrator',
            axisSide: 1,
            lensMm: 35,
            fovStart: 27,
            fovEnd: 24,
            ease: 'power2.inOut',
            intensity: 0.85,
            focusSubject: 'narrator',
          },
          actors: {
            narrator: makeActorBehavior('tristeza', 'speaker', {
              emotionIntensity: 0.72,
              gestureKind: 'conversational',
              lookAt: [0.3, 0.9, -0.35],
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Confesión inicial contenida antes de morir',
          cutMotivation: 'Ubicar al reo en su celda antes de acercarse al manuscrito',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
        buildBeatFromOffsets(shot, 2, 0.45, 1.0, {
          beatTitle: 'Cierre al rostro confesional',
          camera: {
            shotType: 'PM',
            movement: 'dolly_in',
            subject: 'narrator',
            axisSide: 1,
            lensMm: 50,
            fovStart: 23,
            fovEnd: 20,
            ease: 'power2.out',
            intensity: 0.75,
            focusSubject: 'narrator',
          },
          actors: {
            narrator: makeActorBehavior('desesperacion', 'speaker', {
              emotionIntensity: 0.8,
              gestureKind: 'plead',
              lookAt: [1.5, 1.45, 1.5],
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Lucidez confesional ante la horca',
          cutMotivation: 'Subrayar «hoy quiero aliviar mi alma» en plano medio ocular',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
      ];

    case 's02':
      return [
        buildBeatFromOffsets(shot, 1, 0, 1, {
          beatTitle: 'Primer plano de promesa narrativa',
          camera: {
            shotType: 'PP',
            movement: 'arc',
            subject: 'narrator',
            axisSide: 1,
            lensMm: 65,
            fovStart: 21,
            fovEnd: 18.5,
            ease: 'power2.inOut',
            intensity: 0.7,
            focusSubject: 'narrator',
          },
          actors: {
            narrator: makeActorBehavior('tension', 'speaker', {
              emotionIntensity: 0.84,
              gestureKind: 'conversational',
              lookAt: [1.2, 1.48, 1.6],
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Amargura contenida y escalofrío creciente',
          cutMotivation: 'Arco sutil sobre la mirada al levantar la vista del manuscrito',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
      ];

    case 's03':
      return [
        buildBeatFromOffsets(shot, 1, 0, 0.55, {
          beatTitle: 'Establecimiento del hogar armónico',
          camera: {
            shotType: 'PG',
            movement: 'truck_left',
            subject: 'narrator',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 32,
            fovStart: 28,
            fovEnd: 26,
            ease: 'sine.inOut',
            intensity: 0.9,
            focusSubject: 'narrator',
          },
          actors: {
            narrator: makeActorBehavior('alegria', 'speaker', {
              emotionIntensity: 0.65,
              gestureKind: 'conversational',
              lookAt: 'wife',
            }),
            wife: makeActorBehavior('alegria', 'listener', {
              emotionIntensity: 0.6,
              gestureKind: 'conversational',
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Ternura doméstica junto al fuego',
          cutMotivation: 'Presentar el salón cálido, la esposa y la colección de animales',
          photographyProfile: forcedPhoto ?? 'interior',
        }),
        buildBeatFromOffsets(shot, 2, 0.55, 1, {
          beatTitle: 'Acercamiento al vínculo con Pluto',
          camera: {
            shotType: 'PA',
            movement: 'dolly_in',
            subject: 'narrator',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 42,
            fovStart: 25,
            fovEnd: 22,
            ease: 'power2.out',
            intensity: 0.8,
            focusSubject: 'pluto',
          },
          actors: {
            narrator: makeActorBehavior('alegria', 'speaker', {
              emotionIntensity: 0.72,
              gestureKind: 'conversational',
              lookAt: 'pluto',
            }),
            wife: makeActorBehavior('alegria', 'listener', {
              emotionIntensity: 0.65,
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Afecto genuino hacia el gato negro',
          cutMotivation: 'Reencuadrar cuando el narrador se inclina a acariciar a Pluto',
          photographyProfile: forcedPhoto ?? 'conversacion',
        }),
      ];

    case 's04':
      return [
        buildBeatFromOffsets(shot, 1, 0, 0.42, {
          beatTitle: 'Sobre el hombro hacia la Esposa',
          camera: {
            shotType: 'OTS',
            movement: 'dolly_in',
            subject: 'wife',
            secondarySubject: 'narrator',
            axisSide: 1,
            lensMm: 50,
            fovStart: 24,
            fovEnd: 21,
            ease: 'power2.inOut',
            intensity: 0.75,
            focusSubject: 'wife',
          },
          actors: {
            wife: makeActorBehavior('desconfianza', 'speaker', {
              emotionIntensity: 0.75,
              gestureKind: 'conversational',
              lookAt: 'narrator',
            }),
            narrator: makeActorBehavior('alegria', 'listener', {
              emotionIntensity: 0.55,
              lookAt: 'wife',
            }),
          },
          activeSpeaker: 'wife',
          activeListener: 'narrator',
          emotionNote: 'Presagio supersticioso enunciado con dulzura',
          cutMotivation: 'Diálogo íntimo en plano sobre el hombro respetando el eje',
          photographyProfile: forcedPhoto ?? 'conversacion',
        }),
        buildBeatFromOffsets(shot, 2, 0.42, 0.75, {
          beatTitle: 'Primer plano de la Esposa al advertir',
          camera: {
            shotType: 'PP',
            movement: 'rack_focus',
            subject: 'wife',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 65,
            fovStart: 22,
            fovEnd: 20,
            ease: 'power2.out',
            intensity: 0.7,
            focusSubject: 'wife',
            rackToSubject: 'pluto',
          },
          actors: {
            wife: makeActorBehavior('sorpresa', 'speaker', {
              emotionIntensity: 0.78,
              gestureKind: 'plead',
              lookAt: 'pluto',
            }),
            narrator: makeActorBehavior('desconfianza', 'listener', {
              emotionIntensity: 0.5,
              lookAt: 'wife',
            }),
          },
          activeSpeaker: 'wife',
          activeListener: 'narrator',
          emotionNote: 'Inquietud ante la antigua creencia de las brujas',
          cutMotivation: 'Rack focus de la mirada de la esposa hacia Pluto',
          photographyProfile: forcedPhoto ?? 'conversacion',
        }),
        buildBeatFromOffsets(shot, 3, 0.75, 1.0, {
          beatTitle: 'Contraplano de reacción del Narrador',
          camera: {
            shotType: 'contraplano',
            movement: 'pan',
            subject: 'narrator',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 50,
            fovStart: 22,
            fovEnd: 21,
            ease: 'sine.inOut',
            intensity: 0.55,
            focusSubject: 'narrator',
          },
          actors: {
            narrator: makeActorBehavior('alegria', 'reactor', {
              emotionIntensity: 0.65,
              gestureKind: 'conversational',
              lookAt: 'wife',
            }),
            wife: makeActorBehavior('alegria', 'listener', {
              emotionIntensity: 0.6,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'wife',
          activeListener: 'narrator',
          emotionNote: 'Sonrisa incrédula y ternura compartida',
          cutMotivation: 'Contraplano de reacción que cierra la escena doméstica',
          photographyProfile: forcedPhoto ?? 'conversacion',
        }),
      ];

    case 's05':
      return [
        buildBeatFromOffsets(shot, 1, 0, 0.52, {
          beatTitle: 'Degradación por el alcohol y acorralamiento',
          camera: {
            shotType: 'PA',
            movement: 'tracking',
            subject: 'narrator',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 35,
            fovStart: 27,
            fovEnd: 24.5,
            ease: 'power2.inOut',
            intensity: 0.85,
            focusSubject: 'narrator',
            rollRad: 0.025,
            explicitPos: [1.95, 1.36, 2.38],
            explicitEndPos: [1.32, 1.30, 1.56],
            explicitTarget: [0.15, 1.18, -0.15],
            explicitEndTarget: [0.55, 1.16, -0.58],
          },
          actors: {
            narrator: makeActorBehavior('ira', 'speaker', {
              emotionIntensity: 0.85,
              gestureKind: 'accuse',
              lookAt: 'wife',
            }),
            wife: makeActorBehavior('miedo', 'reactor', {
              emotionIntensity: 0.88,
              gestureKind: 'defensive_chest',
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Hostilidad ebria creciente e intimidación física',
          cutMotivation: 'Seguimiento frontal que encierra a ambos cuerpos en la diagonal del salón',
          photographyProfile: forcedPhoto ?? 'interior',
        }),
        buildBeatFromOffsets(shot, 2, 0.52, 1.0, {
          beatTitle: 'Empujón violento y caída de la Esposa',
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
            intensity: 0.8,
            focusSubject: 'wife',
            rollRad: -0.022,
            explicitPos: [-0.72, 1.40, 2.48],
            explicitEndPos: [0.08, 1.26, 2.38],
            explicitTarget: [1.18, 0.96, -0.82],
            explicitEndTarget: [1.46, 0.88, -1.02],
          },
          actors: {
            narrator: makeActorBehavior('ira', 'speaker', {
              emotionIntensity: 0.92,
              gestureKind: 'accuse',
              lookAt: 'wife',
            }),
            wife: makeActorBehavior('miedo', 'reactor', {
              emotionIntensity: 0.95,
              gestureKind: 'recoil',
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Impacto físico, caída de la botella y desplome tembloroso junto al hogar',
          cutMotivation: 'Plano entero que captura el empujón, el impacto contra la mesa y el colapso al suelo',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
      ];

    case 's06':
      return [
        buildBeatFromOffsets(shot, 1, 0, 0.34, {
          beatTitle: 'Preparación · Captura de Pluto',
          choreographyStage: 'preparacion',
          camera: {
            shotType: 'PA',
            movement: 'dolly_in',
            subject: 'narrator',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 40,
            fovStart: 24,
            fovEnd: 22,
            ease: 'power2.inOut',
            intensity: 0.9,
            focusSubject: 'narrator',
          },
          actors: {
            narrator: makeActorBehavior('tension', 'speaker', {
              emotionIntensity: 0.85,
              gestureKind: 'clench',
              choreographyStage: 'preparacion',
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Tensión previa al mordisco y extracción del arma',
          cutMotivation: 'Preparación dramática de la agresión en plano americano',
          photographyProfile: forcedPhoto ?? 'accion',
        }),
        buildBeatFromOffsets(shot, 2, 0.34, 0.56, {
          beatTitle: 'Ejecución · Plano detalle del cortaplumas',
          choreographyStage: 'ejecucion',
          camera: {
            shotType: 'PD',
            movement: 'rack_focus',
            subject: 'prop_knife',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 75,
            fovStart: 20,
            fovEnd: 18,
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
            narrator: makeActorBehavior('ira', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'strike',
              choreographyStage: 'ejecucion',
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Furia diabólica al abrir la hoja',
          cutMotivation: 'Insert detalle del arma seguido de enfoque hacia Pluto',
          photographyProfile: forcedPhoto ?? 'accion',
        }),
        buildBeatFromOffsets(shot, 3, 0.56, 0.78, {
          beatTitle: 'Impacto · Contrapicado brutal',
          choreographyStage: 'impacto',
          camera: {
            shotType: 'contrapicado',
            movement: 'shake',
            subject: 'narrator',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 35,
            fovStart: 25,
            fovEnd: 22,
            ease: 'expo.out',
            intensity: 1.1,
            focusSubject: 'narrator',
            rollRad: 0.065,
          },
          actors: {
            narrator: makeActorBehavior('ira', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'strike',
              choreographyStage: 'impacto',
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Estallido de violencia e impacto irreversible',
          cutMotivation: 'Ángulo contrapicado con vibración de trauma en el golpe',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
        buildBeatFromOffsets(shot, 4, 0.78, 1.0, {
          beatTitle: 'Consecuencia · Huida del gato tuerto',
          choreographyStage: 'consecuencia',
          camera: {
            shotType: 'reaccion',
            movement: 'dolly_out',
            subject: 'pluto',
            secondarySubject: 'narrator',
            axisSide: 1,
            lensMm: 50,
            fovStart: 21,
            fovEnd: 24,
            ease: 'power2.out',
            intensity: 0.85,
            focusSubject: 'pluto',
          },
          actors: {
            narrator: makeActorBehavior('desesperacion', 'reactor', {
              emotionIntensity: 0.85,
              gestureKind: 'recoil',
              choreographyStage: 'consecuencia',
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Asombro culpable al ver huir a la criatura herida',
          cutMotivation: 'Mostrar la consecuencia inmediata y el vacío moral',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
      ];

    case 's07':
      return [
        buildBeatFromOffsets(shot, 1, 0, 1.0, {
          beatTitle: 'Acecho en el jardín nocturno',
          camera: {
            shotType: 'PE',
            movement: 'tracking',
            subject: 'narrator',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 38,
            fovStart: 25,
            fovEnd: 23,
            ease: 'power1.inOut',
            intensity: 0.9,
            focusSubject: 'narrator',
          },
          actors: {
            narrator: makeActorBehavior('determinacion', 'speaker', {
              emotionIntensity: 0.88,
              gestureKind: 'clench',
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Frialdad helada del espíritu de la Perversidad',
          cutMotivation: 'Tracking lateral acompañando el avance obsesivo hacia el árbol',
          photographyProfile: forcedPhoto ?? 'exterior',
        }),
      ];

    case 's08':
      return [
        buildBeatFromOffsets(shot, 1, 0, 0.45, {
          beatTitle: 'Preparación del lazo bajo la rama',
          choreographyStage: 'preparacion',
          camera: {
            shotType: 'contrapicado',
            movement: 'dolly_in',
            subject: 'narrator',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 40,
            fovStart: 24,
            fovEnd: 21,
            ease: 'power2.inOut',
            intensity: 0.8,
            focusSubject: 'narrator',
          },
          actors: {
            narrator: makeActorBehavior('tristeza', 'speaker', {
              emotionIntensity: 0.9,
              gestureKind: 'clench',
              choreographyStage: 'preparacion',
              lookAt: 'pluto',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Lágrimas frías al cometer la atrocidad',
          cutMotivation: 'Acentuar la estatura moral rota desde contrapicado',
          photographyProfile: forcedPhoto ?? 'nocturno',
        }),
        buildBeatFromOffsets(shot, 2, 0.45, 1.0, {
          beatTitle: 'Picado trágico del ahorcamiento',
          choreographyStage: 'consecuencia',
          camera: {
            shotType: 'picado',
            movement: 'crane_up',
            subject: 'narrator',
            secondarySubject: 'pluto',
            axisSide: 1,
            lensMm: 35,
            fovStart: 24,
            fovEnd: 26.5,
            ease: 'power2.out',
            intensity: 0.95,
            focusSubject: 'narrator',
            rollRad: -0.04,
          },
          actors: {
            narrator: makeActorBehavior('desesperacion', 'reactor', {
              emotionIntensity: 0.92,
              gestureKind: 'recoil',
              choreographyStage: 'consecuencia',
              lookAt: [0.55, 1.85, 0],
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Soledad culpable bajo la luna',
          cutMotivation: 'Grúa ascendente en picado exponiendo la pequeñez del culpable',
          photographyProfile: forcedPhoto ?? 'exterior',
        }),
      ];

    case 's09':
      return [
        buildBeatFromOffsets(shot, 1, 0, 1.0, {
          beatTitle: 'Huida entre llamas y derrumbe',
          camera: {
            shotType: 'PG',
            movement: 'handheld',
            subject: 'narrator',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 28,
            fovStart: 28,
            fovEnd: 25,
            ease: 'power2.out',
            intensity: 1.0,
            focusSubject: 'narrator',
            rollRad: -0.04,
          },
          actors: {
            narrator: makeActorBehavior('miedo', 'speaker', {
              emotionIntensity: 0.95,
              gestureKind: 'recoil',
              lookAt: [2.8, 1.2, 2.0],
            }),
            wife: makeActorBehavior('miedo', 'reactor', {
              emotionIntensity: 0.95,
              gestureKind: 'recoil',
              lookAt: 'narrator',
            }),
            servant: makeActorBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.9,
              gestureKind: 'point',
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'crowd',
          activeListener: 'narrator',
          emotionNote: 'Pánico nocturno ante la casa en llamas',
          cutMotivation: 'Cámara dinámica en mano acompañando la fuga de los tres personajes',
          photographyProfile: forcedPhoto ?? 'accion',
        }),
      ];

    case 's10':
      return [
        buildBeatFromOffsets(shot, 1, 0, 0.55, {
          beatTitle: 'La multitud ante el muro intacto',
          camera: {
            shotType: 'PG',
            movement: 'dolly_in',
            subject: 'prop_wall',
            secondarySubject: 'crowd1',
            axisSide: 1,
            lensMm: 35,
            fovStart: 26,
            fovEnd: 22.5,
            ease: 'power2.inOut',
            intensity: 0.85,
            focusSubject: 'prop_wall',
            explicitPos: [0.7, 2.05, 5.6],
            explicitEndPos: [0.15, 1.72, 3.6],
            explicitTarget: [0, 1.48, -0.95],
            explicitEndTarget: [0, 1.56, -1.05],
          },
          actors: {
            narrator: makeActorBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.82,
              lookAt: 'prop_wall',
            }),
            crowd1: makeActorBehavior('sorpresa', 'speaker', {
              emotionIntensity: 0.85,
              gestureKind: 'point',
              lookAt: 'prop_wall',
            }),
            crowd2: makeActorBehavior('miedo', 'reactor', {
              emotionIntensity: 0.8,
              gestureKind: 'defensive_chest',
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'crowd',
          activeListener: 'narrator',
          emotionNote: 'Asombro colectivo frente al prodigio',
          cutMotivation: 'Revelar el bajorrelieve en el único tabique en pie',
          photographyProfile: forcedPhoto ?? 'exterior',
        }),
        buildBeatFromOffsets(shot, 2, 0.55, 1.0, {
          beatTitle: 'Reacción del Narrador ante el prodigio',
          camera: {
            shotType: 'PP',
            movement: 'rack_focus',
            subject: 'narrator',
            secondarySubject: 'prop_wall',
            axisSide: 1,
            lensMm: 60,
            fovStart: 22,
            fovEnd: 20,
            ease: 'power2.out',
            intensity: 0.75,
            focusSubject: 'narrator',
            rackToSubject: 'prop_wall',
          },
          actors: {
            narrator: makeActorBehavior('miedo', 'reactor', {
              emotionIntensity: 0.9,
              gestureKind: 'recoil',
              lookAt: 'prop_wall',
            }),
            crowd1: makeActorBehavior('desconfianza', 'speaker', {
              emotionIntensity: 0.8,
              gestureKind: 'point',
              lookAt: 'prop_wall',
            }),
            crowd2: makeActorBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.8,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'crowd',
          activeListener: 'narrator',
          emotionNote: 'Impacto psicológico de la impronta gigante',
          cutMotivation: 'Cambiar foco del rostro atónito hacia el yeso grabado',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
      ];

    case 's11':
      return [
        buildBeatFromOffsets(shot, 1, 0, 1.0, {
          beatTitle: 'Obsesión persistente en las ruinas',
          camera: {
            shotType: 'PPP',
            movement: 'dolly_zoom',
            subject: 'narrator',
            axisSide: 1,
            lensMm: 55,
            fovStart: 22,
            fovEnd: 29,
            ease: 'power2.inOut',
            intensity: 0.9,
            focusSubject: 'narrator',
          },
          actors: {
            narrator: makeActorBehavior('desesperacion', 'speaker', {
              emotionIntensity: 0.88,
              gestureKind: 'clench',
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: 'Racionalización febril y persecución del fantasma',
          cutMotivation: 'Dolly Zoom sutil que deforma el fondo de ceniza tras la mirada',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
      ];

    case 's12':
      return [
        buildBeatFromOffsets(shot, 1, 0, 1.0, {
          beatTitle: 'Hallazgo del segundo gato sobre el tonel',
          camera: {
            shotType: 'PM',
            movement: 'dolly_in',
            subject: 'cat2',
            secondarySubject: 'narrator',
            axisSide: 1,
            lensMm: 50,
            fovStart: 24,
            fovEnd: 19,
            ease: 'power2.inOut',
            intensity: 0.85,
            focusSubject: 'cat2',
          },
          actors: {
            narrator: makeActorBehavior('sorpresa', 'speaker', {
              emotionIntensity: 0.78,
              gestureKind: 'conversational',
              lookAt: 'cat2',
            }),
            tavernkeeper: makeActorBehavior('desconfianza', 'bystander', {
              emotionIntensity: 0.65,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'tavernkeeper',
          emotionNote: 'Fascinación turbia por la mancha blanca indefinida',
          cutMotivation: 'Acercamiento progresivo al gato sobre el tonel de ginebra',
          photographyProfile: forcedPhoto ?? 'interior',
        }),
      ];

    case 's13':
      return [
        buildBeatFromOffsets(shot, 1, 0, 0.5, {
          beatTitle: 'Contraplano OTS con el Tabernero',
          camera: {
            shotType: 'OTS',
            movement: 'pan',
            subject: 'tavernkeeper',
            secondarySubject: 'narrator',
            axisSide: 1,
            lensMm: 50,
            fovStart: 23,
            fovEnd: 21,
            ease: 'sine.inOut',
            intensity: 0.7,
            focusSubject: 'tavernkeeper',
          },
          actors: {
            tavernkeeper: makeActorBehavior('desconfianza', 'speaker', {
              emotionIntensity: 0.82,
              gestureKind: 'conversational',
              lookAt: 'narrator',
            }),
            narrator: makeActorBehavior('tension', 'listener', {
              emotionIntensity: 0.75,
              lookAt: 'tavernkeeper',
            }),
          },
          activeSpeaker: 'tavernkeeper',
          activeListener: 'narrator',
          emotionNote: 'Negativa seca y distante del tabernero',
          cutMotivation: 'Encuadre dialogado OTS para el intercambio de la taberna',
          photographyProfile: forcedPhoto ?? 'conversacion',
        }),
        buildBeatFromOffsets(shot, 2, 0.5, 1.0, {
          beatTitle: 'El animal sigue los pasos hacia la salida',
          camera: {
            shotType: 'PE',
            movement: 'tracking',
            subject: 'narrator',
            secondarySubject: 'cat2',
            axisSide: 1,
            lensMm: 35,
            fovStart: 24,
            fovEnd: 26,
            ease: 'power2.out',
            intensity: 0.85,
            focusSubject: 'cat2',
          },
          actors: {
            narrator: makeActorBehavior('tension', 'listener', {
              emotionIntensity: 0.78,
              lookAt: 'cat2',
            }),
            tavernkeeper: makeActorBehavior('desconfianza', 'bystander', {
              emotionIntensity: 0.6,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'tavernkeeper',
          activeListener: 'narrator',
          emotionNote: 'Seguimiento obstinado al salir de la taberna',
          cutMotivation: 'Tracking lateral acompañando la salida y el salto del gato',
          photographyProfile: forcedPhoto ?? 'interior',
        }),
      ];

    case 's14':
      return [
        buildBeatFromOffsets(shot, 1, 0, 1.0, {
          beatTitle: 'Asedio pegajoso del gato tuerto',
          camera: {
            shotType: 'PA',
            movement: 'truck_right',
            subject: 'narrator',
            secondarySubject: 'cat2',
            axisSide: 1,
            lensMm: 42,
            fovStart: 23,
            fovEnd: 21,
            ease: 'power2.inOut',
            intensity: 0.85,
            focusSubject: 'narrator',
            rollRad: 0.03,
          },
          actors: {
            narrator: makeActorBehavior('desconfianza', 'speaker', {
              emotionIntensity: 0.86,
              gestureKind: 'recoil',
              lookAt: 'cat2',
            }),
            wife: makeActorBehavior('tristeza', 'listener', {
              emotionIntensity: 0.72,
              lookAt: 'cat2',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Repugnancia y terror inexplicable',
          cutMotivation: 'Desplazamiento lateral tenso siguiendo el acoso bajo los pies',
          photographyProfile: forcedPhoto ?? 'nocturno',
        }),
      ];

    case 's15':
      return [
        buildBeatFromOffsets(shot, 1, 0, 0.55, {
          beatTitle: 'Detalle de la mancha del Patíbulo',
          camera: {
            shotType: 'PD',
            movement: 'rack_focus',
            subject: 'cat2',
            secondarySubject: 'narrator',
            axisSide: 1,
            lensMm: 75,
            fovStart: 23,
            fovEnd: 18,
            ease: 'power2.inOut',
            intensity: 0.9,
            focusSubject: 'cat2',
            rackToSubject: 'narrator',
          },
          actors: {
            narrator: makeActorBehavior('miedo', 'speaker', {
              emotionIntensity: 0.92,
              gestureKind: 'recoil',
              lookAt: 'cat2',
            }),
            wife: makeActorBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.85,
              gestureKind: 'point',
              lookAt: 'cat2',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Descubrimiento atroz del contorno blanco',
          cutMotivation: 'Plano detalle del pecho felino con rack focus al horror humano',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
        buildBeatFromOffsets(shot, 2, 0.55, 1.0, {
          beatTitle: 'Vértigo de pesadilla ante el patíbulo',
          camera: {
            shotType: 'PP',
            movement: 'dolly_zoom',
            subject: 'narrator',
            secondarySubject: 'cat2',
            axisSide: 1,
            lensMm: 50,
            fovStart: 20,
            fovEnd: 31,
            ease: 'power3.out',
            intensity: 0.95,
            focusSubject: 'narrator',
            rollRad: 0.06,
          },
          actors: {
            narrator: makeActorBehavior('desesperacion', 'speaker', {
              emotionIntensity: 0.96,
              gestureKind: 'defensive_chest',
              lookAt: 'cat2',
            }),
            wife: makeActorBehavior('miedo', 'listener', {
              emotionIntensity: 0.88,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Insomnio febril y terror constante',
          cutMotivation: 'Dolly Zoom psicológico para sellar la obsesión del patíbulo',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
      ];

    case 's16':
      return [
        buildBeatFromOffsets(shot, 1, 0, 1.0, {
          beatTitle: 'Descenso en picado por la escalera del sótano',
          camera: {
            shotType: 'picado',
            movement: 'crane_down',
            subject: 'narrator',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 35,
            fovStart: 27,
            fovEnd: 23,
            ease: 'power2.inOut',
            intensity: 0.9,
            focusSubject: 'narrator',
            rollRad: -0.04,
          },
          actors: {
            narrator: makeActorBehavior('ira', 'speaker', {
              emotionIntensity: 0.9,
              gestureKind: 'clench',
              lookAt: 'cat2',
            }),
            wife: makeActorBehavior('miedo', 'reactor', {
              emotionIntensity: 0.85,
              gestureKind: 'plead',
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Irritación claustrofóbica por el tropiezo',
          cutMotivation: 'Picado descendente siguiendo la caída en la escalera húmeda',
          photographyProfile: forcedPhoto ?? 'nocturno',
        }),
      ];

    case 's17':
      return [
        buildBeatFromOffsets(shot, 1, 0, 0.34, {
          beatTitle: 'Preparación · Alzamiento del hacha',
          choreographyStage: 'preparacion',
          camera: {
            shotType: 'contrapicado',
            movement: 'dolly_in',
            subject: 'narrator',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 35,
            fovStart: 24,
            fovEnd: 20,
            ease: 'power2.inOut',
            intensity: 0.95,
            focusSubject: 'narrator',
            rollRad: -0.06,
          },
          actors: {
            narrator: makeActorBehavior('ira', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'strike',
              choreographyStage: 'preparacion',
              lookAt: 'cat2',
            }),
            wife: makeActorBehavior('miedo', 'reactor', {
              emotionIntensity: 0.95,
              gestureKind: 'plead',
              choreographyStage: 'preparacion',
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Furor homicida en ascenso',
          cutMotivation: 'Contrapicado imponente magnificando el arma alzada',
          photographyProfile: forcedPhoto ?? 'accion',
        }),
        buildBeatFromOffsets(shot, 2, 0.34, 0.65, {
          beatTitle: 'Ejecución e Impacto · Intervención mortal',
          choreographyStage: 'impacto',
          camera: {
            shotType: 'PM',
            movement: 'shake',
            subject: 'wife',
            secondarySubject: 'narrator',
            axisSide: 1,
            lensMm: 45,
            fovStart: 22,
            fovEnd: 20,
            ease: 'expo.out',
            intensity: 1.15,
            focusSubject: 'wife',
            rollRad: 0.055,
          },
          actors: {
            narrator: makeActorBehavior('ira', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'strike',
              choreographyStage: 'impacto',
              lookAt: 'wife',
            }),
            wife: makeActorBehavior('miedo', 'reactor', {
              emotionIntensity: 1.0,
              gestureKind: 'defensive_chest',
              choreographyStage: 'impacto',
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Desvío fatal del golpe hacia la esposa',
          cutMotivation: 'Impacto visceral con vibración de cámara',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
        buildBeatFromOffsets(shot, 3, 0.65, 1.0, {
          beatTitle: 'Reacción y Consecuencia · Silencio tras la caída',
          choreographyStage: 'consecuencia',
          camera: {
            shotType: 'reaccion',
            movement: 'crane_down',
            subject: 'narrator',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 50,
            fovStart: 21,
            fovEnd: 23,
            ease: 'power2.out',
            intensity: 0.8,
            focusSubject: 'narrator',
          },
          actors: {
            narrator: makeActorBehavior('determinacion', 'reactor', {
              emotionIntensity: 0.88,
              gestureKind: 'none',
              choreographyStage: 'consecuencia',
              lookAt: 'wife',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'wife',
          emotionNote: 'Frialdad súbita sobre el cuerpo inerte',
          cutMotivation: 'Descenso sereno y helado tras el crimen',
          photographyProfile: forcedPhoto ?? 'nocturno',
        }),
      ];

    case 's18':
    case 's19':
      return [
        buildBeatFromOffsets(shot, 1, 0, 1.0, {
          beatTitle: shot.id === 's18' ? 'Cavidad abierta en la falsa chimenea' : 'Sellado final con argamasa',
          camera: {
            shotType: shot.id === 's18' ? 'PE' : 'PM',
            movement: shot.id === 's18' ? 'truck_left' : 'dolly_in',
            subject: 'narrator',
            secondarySubject: 'prop_wall',
            axisSide: 1,
            lensMm: shot.id === 's18' ? 38 : 50,
            fovStart: 23,
            fovEnd: 19.5,
            ease: 'power2.inOut',
            intensity: 0.85,
            focusSubject: 'prop_wall',
          },
          actors: {
            narrator: makeActorBehavior('determinacion', 'speaker', {
              emotionIntensity: 0.86,
              gestureKind: shot.id === 's19' ? 'defensive_chest' : 'conversational',
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'narrator',
          emotionNote: shot.id === 's18' ? 'Cálculo frío de albañilería' : 'Alivio engañoso e impunidad',
          cutMotivation: 'Registrar la precisión metódica del ocultamiento',
          photographyProfile: forcedPhoto ?? 'nocturno',
        }),
      ];

    case 's20':
      return [
        buildBeatFromOffsets(shot, 1, 0, 1.0, {
          beatTitle: 'Inspección policial en el sótano',
          camera: {
            shotType: 'PG',
            movement: 'arc',
            subject: 'narrator',
            secondarySubject: 'officer1',
            axisSide: 1,
            lensMm: 34,
            fovStart: 27,
            fovEnd: 24.5,
            ease: 'sine.inOut',
            intensity: 0.85,
            focusSubject: 'narrator',
          },
          actors: {
            narrator: makeActorBehavior('desconfianza', 'speaker', {
              emotionIntensity: 0.72,
              gestureKind: 'defensive_chest',
              lookAt: 'officer1',
            }),
            officer1: makeActorBehavior('desconfianza', 'listener', {
              emotionIntensity: 0.68,
              lookAt: 'prop_wall',
            }),
            officer2: makeActorBehavior('tension', 'bystander', {
              emotionIntensity: 0.65,
              lookAt: 'narrator',
            }),
            officer3: makeActorBehavior('tension', 'bystander', {
              emotionIntensity: 0.6,
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'Serenidad cínica frente a los agentes',
          cutMotivation: 'Arco amplio cubriendo la coreografía de registro policial',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
      ];

    case 's21':
      return [
        buildBeatFromOffsets(shot, 1, 0, 0.52, {
          beatTitle: 'Preparación · Bravata frente a los agentes',
          choreographyStage: 'preparacion',
          camera: {
            shotType: 'OTS',
            movement: 'dolly_in',
            subject: 'narrator',
            secondarySubject: 'officer1',
            axisSide: 1,
            lensMm: 48,
            fovStart: 23,
            fovEnd: 20,
            ease: 'power2.inOut',
            intensity: 0.85,
            focusSubject: 'narrator',
          },
          actors: {
            narrator: makeActorBehavior('determinacion', 'speaker', {
              emotionIntensity: 0.86,
              gestureKind: 'slam_cane',
              choreographyStage: 'preparacion',
              lookAt: 'officer1',
            }),
            officer1: makeActorBehavior('desconfianza', 'listener', {
              emotionIntensity: 0.7,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'Arrogancia desmedida ante la policía',
          cutMotivation: 'OTS sobre el comisario enfocando la seguridad altiva del narrador',
          photographyProfile: forcedPhoto ?? 'suspense',
        }),
        buildBeatFromOffsets(shot, 2, 0.52, 1.0, {
          beatTitle: 'Ejecución · Golpe del bastón contra el muro',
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
            intensity: 0.95,
            focusSubject: 'prop_wall',
            explicitPos: [-1.28, 1.46, 1.62],
            explicitEndPos: [-1.14, 1.42, 1.18],
            explicitTarget: [-0.54, 1.28, -0.92],
            explicitEndTarget: [-0.58, 1.30, -0.96],
          },
          actors: {
            narrator: makeActorBehavior('determinacion', 'speaker', {
              emotionIntensity: 0.95,
              gestureKind: 'slam_cane',
              choreographyStage: 'ejecucion',
              lookAt: 'prop_wall',
            }),
            officer1: makeActorBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.8,
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'Impacto seco sobre la tumba oculta',
          cutMotivation: 'Detalle directo al punto exacto donde golpea la contera',
          photographyProfile: forcedPhoto ?? 'accion',
        }),
      ];

    case 's22':
      return [
        buildBeatFromOffsets(shot, 1, 0, 0.6, {
          beatTitle: 'Impacto · El alarido desde la tumba',
          choreographyStage: 'impacto',
          camera: {
            shotType: 'contrapicado',
            movement: 'dolly_zoom',
            subject: 'narrator',
            secondarySubject: 'prop_wall',
            axisSide: 1,
            lensMm: 42,
            fovStart: 25,
            fovEnd: 34,
            ease: 'expo.out',
            intensity: 1.05,
            focusSubject: 'narrator',
            rollRad: 0.085,
            explicitPos: [-0.28, 1.02, 1.85],
            explicitEndPos: [-0.58, 1.12, 2.92],
            explicitTarget: [-0.36, 1.36, -0.35],
            explicitEndTarget: [-0.82, 1.38, 0.22],
          },
          actors: {
            narrator: makeActorBehavior('miedo', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'recoil',
              choreographyStage: 'impacto',
              lookAt: 'prop_wall',
            }),
            officer1: makeActorBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.95,
              lookAt: 'prop_wall',
            }),
            officer2: makeActorBehavior('miedo', 'reactor', {
              emotionIntensity: 0.9,
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'Terror paralizante al oír la voz tras el ladrillo',
          cutMotivation: 'Contrapicado con Dolly Zoom expresionista ante el aullido',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
        buildBeatFromOffsets(shot, 2, 0.6, 1.0, {
          beatTitle: 'Reacción policial petrificada',
          choreographyStage: 'reaccion',
          camera: {
            shotType: 'reaccion',
            movement: 'whip_pan',
            subject: 'officer1',
            secondarySubject: 'prop_wall',
            axisSide: 1,
            lensMm: 50,
            fovStart: 22,
            fovEnd: 20,
            ease: 'power3.out',
            intensity: 0.85,
            focusSubject: 'officer1',
            explicitPos: [0.16, 1.56, 1.32],
            explicitEndPos: [0.20, 1.58, 0.88],
            explicitTarget: [0.22, 1.54, -0.55],
            explicitEndTarget: [0.42, 1.62, -0.68],
          },
          actors: {
            narrator: makeActorBehavior('desesperacion', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'recoil',
              choreographyStage: 'reaccion',
              lookAt: 'prop_wall',
            }),
            officer1: makeActorBehavior('sorpresa', 'reactor', {
              emotionIntensity: 1.0,
              gestureKind: 'point',
              choreographyStage: 'reaccion',
              lookAt: 'prop_wall',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'Giro brusco de los agentes hacia la falsa chimenea',
          cutMotivation: 'Whip Pan de reacción policial motivado por el alarido',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
      ];

    case 's23':
      return [
        buildBeatFromOffsets(shot, 1, 0, 1.0, {
          beatTitle: 'Derrumbe del muro y aparición del cadáver',
          choreographyStage: 'consecuencia',
          camera: {
            shotType: 'PE',
            movement: 'shake',
            subject: 'wife',
            secondarySubject: 'officer1',
            axisSide: 1,
            lensMm: 35,
            fovStart: 26,
            fovEnd: 22,
            ease: 'power2.out',
            intensity: 0.95,
            focusSubject: 'wife',
            rollRad: -0.035,
          },
          actors: {
            narrator: makeActorBehavior('desesperacion', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'recoil',
              lookAt: 'wife',
            }),
            officer1: makeActorBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.95,
              gestureKind: 'point',
              lookAt: 'wife',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'Impacto del derrumbe de una sola pieza',
          cutMotivation: 'Mantener todo el cuerpo de agentes y el cadáver erguido en cuadro',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
      ];

    case 's24':
    default:
      return [
        buildBeatFromOffsets(shot, 1, 0, 0.55, {
          beatTitle: 'Ojo de fuego y boca roja sobre la tumba',
          camera: {
            shotType: 'PD',
            movement: 'rack_focus',
            subject: 'cat2',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 52,
            fovStart: 25,
            fovEnd: 22.5,
            ease: 'power2.inOut',
            intensity: 0.85,
            focusSubject: 'cat2',
            rackToSubject: 'narrator',
            explicitPos: [0.46, 1.75, 0.74],
            explicitEndPos: [0.16, 1.7, 0.28],
            explicitTarget: [-1.0, 1.66, -1.45],
            explicitEndTarget: [-1.0, 1.68, -1.45],
          },
          actors: {
            narrator: makeActorBehavior('desesperacion', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'recoil',
              lookAt: 'cat2',
            }),
            officer1: makeActorBehavior('sorpresa', 'reactor', {
              emotionIntensity: 0.95,
              lookAt: 'cat2',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: 'Delirio final ante la bestia delatora',
          cutMotivation: 'Detalle implacable del ojo ígneo que sella la confesión',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
        buildBeatFromOffsets(shot, 2, 0.55, 1.0, {
          beatTitle: 'Plano final · Condena consumada',
          camera: {
            shotType: 'PP',
            movement: 'dolly_out',
            subject: 'cat2',
            secondarySubject: 'wife',
            axisSide: 1,
            lensMm: 45,
            fovStart: 23,
            fovEnd: 26,
            ease: 'power2.out',
            intensity: 0.8,
            focusSubject: 'cat2',
            explicitPos: [0.15, 1.66, 0.18],
            explicitEndPos: [0.85, 1.82, 1.52],
            explicitTarget: [-1.0, 1.48, -1.45],
            explicitEndTarget: [-0.95, 1.38, -1.45],
          },
          actors: {
            narrator: makeActorBehavior('desesperacion', 'speaker', {
              emotionIntensity: 1.0,
              gestureKind: 'defensive_chest',
              lookAt: 'cat2',
            }),
            officer1: makeActorBehavior('determinacion', 'reactor', {
              emotionIntensity: 0.9,
              lookAt: 'narrator',
            }),
          },
          activeSpeaker: 'narrator',
          activeListener: 'officer1',
          emotionNote: '«¡Había emparedado al monstruo en la tumba!»',
          cutMotivation: 'Retroceso solemne para cerrar el relato completo',
          photographyProfile: forcedPhoto ?? 'horror',
        }),
      ];
  }
}

export function buildAllDirectedBeats(
  overrideProfile: PhotographyProfileId | 'auto' = 'auto',
  customOverrides?: Record<string, DirectorBeatOverride>,
  shotsList: ShotSpec[] = SHOTS
): DirectedBeat[] {
  const beats: DirectedBeat[] = [];
  for (let sIdx = 0; sIdx < shotsList.length; sIdx++) {
    const shot = shotsList[sIdx];
    const subBeats = compileShotToDirectedBeats(shot, overrideProfile);
    for (let bIdx = 0; bIdx < subBeats.length; bIdx++) {
      const beat = subBeats[bIdx];
      // For multi-paragraph editions using storyBeatRef, vary camera angle/movement gently per paragraph
      if (shot.storyBeatRef && bIdx === 0) {
        if (shot.shotSize === 'PP' || shot.shotSize === 'PD') {
          beat.camera.shotType = shot.shotSize;
        } else if (shot.shotSize === 'PE' || shot.shotSize === 'PG') {
          beat.camera.shotType = shot.shotSize;
        }
        if (sIdx % 2 === 1 && beat.camera.movement === 'dolly_in') {
          beat.camera.movement = 'arc';
        } else if (sIdx % 3 === 2 && beat.camera.movement === 'tracking') {
          beat.camera.movement = 'pan';
        }
        if (sIdx % 2 === 1 && Math.abs(beat.camera.fovStart - 24) < 6) {
          beat.camera.fovStart = Math.max(16, beat.camera.fovStart - 1.5);
          beat.camera.fovEnd = Math.max(16, beat.camera.fovEnd - 1.5);
        }
      }
      const ov = customOverrides?.[beat.id] ?? customOverrides?.[shot.id];
      if (ov) {
        if (ov.shotType) beat.camera.shotType = ov.shotType;
        if (ov.movement) beat.camera.movement = ov.movement;
        if (ov.cutMotivation) beat.photography.cutMotivation = ov.cutMotivation;
        if (ov.photographyProfile) {
          beat.photography = resolvePhotographyDirective(
            ov.photographyProfile,
            beat.photography.lightingMood,
            beat.photography.cutMotivation,
            beat.photography.transitionType
          );
        }
        const sp = beat.scene.activeSpeaker;
        if (ov.speakerEmotion && sp !== 'crowd' && beat.actors[sp]) {
          beat.actors[sp]!.emotion = ov.speakerEmotion;
        }
        const li = beat.scene.activeListener;
        if (ov.listenerEmotion && li && beat.actors[li]) {
          beat.actors[li]!.emotion = ov.listenerEmotion;
        }
      }
      beats.push(beat);
    }
  }
  return beats;
}

export function getDirectedBeatAtTime(beats: DirectedBeat[], t: number): DirectedBeat {
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    if (t >= b.tStart && (t < b.tEnd || i === beats.length - 1)) {
      return b;
    }
  }
  return beats[0];
}

export function evaluateDirectedBeatSnapshot(
  beats: DirectedBeat[],
  t: number,
  frame: Pick<TimelineFrameState, 'actors' | 'pluto' | 'cat2' | 'setId'>,
  cameraMode: 'director' | 'orbit' = 'director'
): DirectorExecutionSnapshot {
  const beat = getDirectedBeatAtTime(beats, t);
  const dur = Math.max(0.05, beat.tEnd - beat.tStart);
  const beatProgress = Math.max(0, Math.min(1, (t - beat.tStart) / dur));
  const camSample = evaluateCameraDirective(beat.camera, beatProgress, t, frame);

  return {
    beat,
    beatProgress,
    shotType: beat.camera.shotType,
    movement: beat.camera.movement,
    photographyProfile: beat.photography.profile,
    focusDistance: camSample.focusDistance,
    aperture: beat.photography.aperture,
    activeSpeaker: beat.scene.activeSpeaker,
    activeListener: beat.scene.activeListener ?? null,
    choreographyStage: beat.scene.choreographyStage ?? null,
    continuityStatus: `Eje 180° bloqueado (lado ${beat.camera.axisSide > 0 ? 'A' : 'B'}) · ${beat.photography.cutMotivation}`,
    cameraModeLabel: cameraMode === 'director' ? 'Cámara Director IA' : 'Cámara Inspección Libre',
    cameraPos: camSample.position,
    cameraTarget: camSample.target,
    fov: camSample.fov,
  };
}

export function applyAiDirectorPlanToBeats(
  shotId: string,
  plan: DirectorPlanPayload,
  baseBeats: DirectedBeat[],
  shotsList: ShotSpec[] = SHOTS
): DirectedBeat[] {
  const shot = shotsList.find((s) => s.id === shotId);
  if (!shot || !Array.isArray(plan.beats) || plan.beats.length === 0) return baseBeats;

  const totalWeight = plan.beats.reduce((s, b) => s + Math.max(0.1, b.durationFraction || 0.25), 0);
  let cursor = 0;
  const generated: DirectedBeat[] = plan.beats.map((b, idx) => {
    const frac = Math.max(0.1, b.durationFraction || 0.25) / totalWeight;
    const fStart = cursor;
    const fEnd = idx === plan.beats.length - 1 ? 1 : Math.min(1, cursor + frac);
    cursor = fEnd;
    const speakerKey: ActorSlotKey =
      shot.speaker === 'Esposa' ? 'wife' : shot.speaker === 'Tabernero' ? 'tavernkeeper' : 'narrator';
    const listenerKey: ActorSlotKey | null =
      speakerKey === 'wife' ? 'narrator' : shot.castActive.includes('wife') ? 'wife' : null;

    const actors: Partial<Record<ActorSlotKey, ActorBehaviorDirective>> = {
      [speakerKey]: makeActorBehavior(b.speakerEmotion, 'speaker', {
        gestureKind: b.gestureKind ?? 'conversational',
        choreographyStage: b.choreographyStage,
        lookAt: listenerKey ?? b.subject,
      }),
    };
    if (listenerKey && b.listenerEmotion) {
      actors[listenerKey] = makeActorBehavior(b.listenerEmotion, 'reactor', {
        gestureKind: 'none',
        choreographyStage: b.choreographyStage,
        lookAt: speakerKey,
      });
    }

    return buildBeatFromOffsets(shot, idx + 1, fStart, fEnd, {
      beatTitle: `Plan IA · ${b.shotType} (${b.movement})`,
      camera: {
        shotType: b.shotType,
        movement: b.movement,
        subject: b.subject,
        secondarySubject: b.secondarySubject ?? null,
        axisSide: 1,
        lensMm: b.shotType === 'PP' || b.shotType === 'PPP' ? 60 : b.shotType === 'PD' ? 75 : 38,
        fovStart: b.shotType === 'PG' || b.shotType === 'GPG' ? 27 : 22,
        fovEnd: b.movement === 'dolly_zoom' ? 30 : 20,
        ease: 'power2.inOut',
        intensity: 0.85,
        focusSubject: b.subject,
      },
      actors,
      activeSpeaker: shot.speaker === 'Multitud' ? 'crowd' : speakerKey,
      activeListener: listenerKey,
      emotionNote: plan.sceneSummary,
      choreographyStage: b.choreographyStage,
      photographyProfile: plan.photographyProfile,
      cutMotivation: b.cutMotivation,
    });
  });

  const before = baseBeats.filter((b) => b.tEnd <= shot.tStart + 0.001);
  const after = baseBeats.filter((b) => b.tStart >= shot.tEnd - 0.001);
  return [...before, ...generated, ...after];
}
