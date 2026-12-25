import type { AudienceMode, LightingMood, SetId, ShotSpec } from '../studio/productionData';

export type CinemaShotType =
  | 'GPG'          // Gran plano general
  | 'PG'           // Plano general
  | 'PE'           // Plano entero
  | 'PA'           // Plano americano
  | 'PM'           // Plano medio
  | 'PP'           // Primer plano
  | 'PPP'          // Primerísimo primer plano
  | 'OTS'          // Sobre el hombro
  | 'contraplano'  // Contraplano OTS / reverse angle
  | 'POV'          // Plano subjetivo
  | 'PD'           // Plano detalle
  | 'picado'       // Ángulo picado
  | 'contrapicado' // Ángulo contrapicado
  | 'reaccion';    // Plano de reacción

export type CinemaMovementType =
  | 'dolly_in'
  | 'dolly_out'
  | 'tracking'
  | 'truck_left'
  | 'truck_right'
  | 'crane_up'
  | 'crane_down'
  | 'pan'
  | 'tilt'
  | 'arc'
  | 'whip_pan'
  | 'rack_focus'
  | 'dolly_zoom'
  | 'handheld'
  | 'shake';

export type ActorEmotion =
  | 'ira'
  | 'miedo'
  | 'tristeza'
  | 'alegria'
  | 'sorpresa'
  | 'desconfianza'
  | 'tension'
  | 'determinacion'
  | 'desesperacion';

export type ChoreographyStage =
  | 'preparacion'
  | 'ejecucion'
  | 'impacto'
  | 'reaccion'
  | 'consecuencia';

export type PhotographyProfileId =
  | 'suspense'
  | 'horror'
  | 'accion'
  | 'conversacion'
  | 'exterior'
  | 'interior'
  | 'nocturno';

export type CinemaEaseId =
  | 'power2.inOut'
  | 'power2.out'
  | 'power3.inOut'
  | 'power3.out'
  | 'power1.inOut'
  | 'sine.inOut'
  | 'expo.out'
  | 'linear';

export type ActorSlotKey =
  | 'narrator'
  | 'wife'
  | 'servant'
  | 'tavernkeeper'
  | 'crowd1'
  | 'crowd2'
  | 'officer1'
  | 'officer2'
  | 'officer3';

export type FocusSubjectKey = ActorSlotKey | 'pluto' | 'cat2' | 'prop_knife' | 'prop_axe' | 'prop_wall' | 'prop_bottle';

export interface CameraDirective {
  shotType: CinemaShotType;
  movement: CinemaMovementType;
  subject: FocusSubjectKey;
  secondarySubject?: FocusSubjectKey | null;
  axisSide: 1 | -1; // 180-degree rule side lock
  lensMm: number;
  fovStart: number;
  fovEnd: number;
  ease: CinemaEaseId;
  durationSec: number;
  intensity: number; // 0..1 movement amplitude
  focusSubject: FocusSubjectKey;
  rackToSubject?: FocusSubjectKey;
  rollRad?: number;
  /** Optional Rule-of-Thirds horizontal framing bias & world target offset */
  compositionRule?: 'center' | 'left_third' | 'right_third';
  targetOffset?: [number, number, number];
  /** Optional explicit world anchor override for detail props / architecture */
  explicitPos?: [number, number, number];
  explicitEndPos?: [number, number, number];
  explicitTarget?: [number, number, number];
  explicitEndTarget?: [number, number, number];
}

export interface ActorBehaviorDirective {
  emotion: ActorEmotion;
  emotionIntensity: number; // 0..1
  roleInBeat: 'speaker' | 'listener' | 'reactor' | 'bystander';
  lookAt?: FocusSubjectKey | [number, number, number];
  gestureKind?:
    | 'none'
    | 'conversational'
    | 'plead'
    | 'accuse'
    | 'recoil'
    | 'clench'
    | 'point'
    | 'defensive_chest'
    | 'slam_cane'
    | 'strike';
  speechActive?: boolean;
  choreographyStage?: ChoreographyStage;
  advanceOffset?: number; // forward/back step along facing axis (meters)
}

export interface SceneBlockingDirective {
  beatTitle: string;
  choreographyStage?: ChoreographyStage;
  axisLineDeg: number; // Master line of action in XZ plane
  activeSpeaker: ActorSlotKey | 'crowd';
  activeListener?: ActorSlotKey | null;
  spokenLine: string;
  emotionNote: string;
}

export interface PhotographyAndMontageDirective {
  profile: PhotographyProfileId;
  lightingMood: LightingMood;
  cutMotivation: string;
  transitionType: 'corte_directo' | 'encadenado' | 'fundido_negro' | 'corte_sonoro';
  dofEnabled: boolean;
  aperture: number; // BokehPass aperture
  maxblur: number; // BokehPass maxblur
  keyMultiplier: number;
  rimMultiplier: number;
  fillMultiplier: number;
  fogMultiplier: number;
  colorTempShift: number; // -1 cool .. +1 warm
  contrastBoost: number; // 0.85 .. 1.45
  saturation: number; // 0.65 .. 1.25
  vignette: number; // 0.12 .. 0.45
}

export interface DirectedBeat {
  id: string;
  parentShotId: string;
  tStart: number;
  tEnd: number;
  setId: SetId;
  camera: CameraDirective;
  actors: Partial<Record<ActorSlotKey, ActorBehaviorDirective>>;
  scene: SceneBlockingDirective;
  photography: PhotographyAndMontageDirective;
}

export interface ModelCapabilityReport {
  id: string;
  hasSkeleton: boolean;
  skeletonBoneCount: number;
  skeletonBoneNames: string[];
  hasMorphTargets: boolean;
  morphTargetNames: string[];
  jointCount: number;
  jointNames: string[];
  availableClips: string[];
  supportsMixamoRetarget: boolean;
  hasArticulatedJaw: boolean;
  hasArticulatedBrows: boolean;
  partCount: number;
}

export interface DirectorExecutionSnapshot {
  beat: DirectedBeat;
  beatProgress: number;
  shotType: CinemaShotType;
  movement: CinemaMovementType;
  photographyProfile: PhotographyProfileId;
  focusDistance: number;
  aperture: number;
  activeSpeaker: ActorSlotKey | 'crowd';
  activeListener: ActorSlotKey | null;
  choreographyStage: ChoreographyStage | null;
  continuityStatus: string;
  cameraModeLabel: string;
  cameraPos: [number, number, number];
  cameraTarget: [number, number, number];
  fov: number;
}

export interface DirectorEvaluationContext {
  shot: ShotSpec;
  profileId: string;
  audienceMode: AudienceMode;
}
