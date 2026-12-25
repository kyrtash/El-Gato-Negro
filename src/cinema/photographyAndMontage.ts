import { evaluateCameraDirective, validateCameraDirective } from './cameraRig';
import type {
  DirectedBeat,
  PhotographyAndMontageDirective,
  PhotographyProfileId,
} from './types';
import type { LightingMood, ShotSpec } from '../studio/productionData';
import type { TimelineFrameState } from '../studio/timeline';

export interface PhotographyProfileSpec {
  id: PhotographyProfileId;
  label: string;
  description: string;
  defaultDof: boolean;
  aperture: number;
  maxblur: number;
  keyMultiplier: number;
  rimMultiplier: number;
  fillMultiplier: number;
  fogMultiplier: number;
  colorTempShift: number;
  contrastBoost: number;
  saturation: number;
  vignette: number;
}

export const PHOTOGRAPHY_PROFILES: Record<PhotographyProfileId, PhotographyProfileSpec> = {
  suspense: {
    id: 'suspense',
    label: 'Suspense Gótico',
    description: 'Claroscuro marcado, neblina moderada, contraste frío-cálido y DOF selectivo.',
    defaultDof: true,
    aperture: 0.00028,
    maxblur: 0.011,
    keyMultiplier: 1.05,
    rimMultiplier: 1.32,
    fillMultiplier: 0.78,
    fogMultiplier: 1.18,
    colorTempShift: -0.12,
    contrastBoost: 1.16,
    saturation: 0.92,
    vignette: 0.3,
  },
  horror: {
    id: 'horror',
    label: 'Horror Psicológico',
    description: 'Luz dura rasante, desaturación contenida, recorte intenso y viñeta profunda.',
    defaultDof: true,
    aperture: 0.00038,
    maxblur: 0.014,
    keyMultiplier: 1.18,
    rimMultiplier: 1.48,
    fillMultiplier: 0.62,
    fogMultiplier: 1.32,
    colorTempShift: -0.22,
    contrastBoost: 1.28,
    saturation: 0.82,
    vignette: 0.38,
  },
  accion: {
    id: 'accion',
    label: 'Acción Dramática',
    description: 'Mayor nitidez de campo, contraste vibrante y relieve dinámico en impactos.',
    defaultDof: true,
    aperture: 0.00018,
    maxblur: 0.008,
    keyMultiplier: 1.24,
    rimMultiplier: 1.28,
    fillMultiplier: 0.92,
    fogMultiplier: 0.92,
    colorTempShift: 0.14,
    contrastBoost: 1.22,
    saturation: 1.08,
    vignette: 0.24,
  },
  conversacion: {
    id: 'conversacion',
    label: 'Conversación Íntima',
    description: 'Iluminación suave equilibrada, calidez facial y bokeh suave para OTS/contraplanos.',
    defaultDof: true,
    aperture: 0.00034,
    maxblur: 0.012,
    keyMultiplier: 1.0,
    rimMultiplier: 1.06,
    fillMultiplier: 1.08,
    fogMultiplier: 0.85,
    colorTempShift: 0.18,
    contrastBoost: 1.04,
    saturation: 1.02,
    vignette: 0.2,
  },
  exterior: {
    id: 'exterior',
    label: 'Exterior Atmosférico',
    description: 'Profundidad amplia para jardín y ruinas con atmósfera lunar/ceniza equilibrada.',
    defaultDof: true,
    aperture: 0.00016,
    maxblur: 0.007,
    keyMultiplier: 1.08,
    rimMultiplier: 1.25,
    fillMultiplier: 0.95,
    fogMultiplier: 1.22,
    colorTempShift: -0.16,
    contrastBoost: 1.1,
    saturation: 0.9,
    vignette: 0.22,
  },
  interior: {
    id: 'interior',
    label: 'Interior Clásico',
    description: 'Calidez de chimenea y velas con volumen arquitectónico y sombras suaves.',
    defaultDof: true,
    aperture: 0.00024,
    maxblur: 0.01,
    keyMultiplier: 1.06,
    rimMultiplier: 1.12,
    fillMultiplier: 1.0,
    fogMultiplier: 0.9,
    colorTempShift: 0.24,
    contrastBoost: 1.08,
    saturation: 1.04,
    vignette: 0.25,
  },
  nocturno: {
    id: 'nocturno',
    label: 'Nocturno Penumbra',
    description: 'Dominante azul frío de madrugada/sótano, faroles puntuales y sombra densa.',
    defaultDof: true,
    aperture: 0.00032,
    maxblur: 0.012,
    keyMultiplier: 0.92,
    rimMultiplier: 1.4,
    fillMultiplier: 0.68,
    fogMultiplier: 1.28,
    colorTempShift: -0.32,
    contrastBoost: 1.2,
    saturation: 0.86,
    vignette: 0.34,
  },
};

export function inferDefaultPhotographyProfile(shot: Pick<ShotSpec, 'id' | 'setId' | 'lightingMood'>): PhotographyProfileId {
  if (shot.id === 's03' || shot.id === 's04' || shot.id === 's13') return 'conversacion';
  if (shot.id === 's06' || shot.id === 's09' || shot.id === 's17' || shot.id === 's23') return 'accion';
  if (shot.id === 's15' || shot.id === 's22' || shot.id === 's24') return 'horror';
  if (shot.setId === 'garden' || shot.setId === 'ruins') return 'exterior';
  if (shot.setId === 'cellar' || shot.lightingMood === 'nightmare_blue') return 'nocturno';
  if (shot.setId === 'parlor' || shot.setId === 'tavern') return 'interior';
  return 'suspense';
}

export function resolvePhotographyDirective(
  profileId: PhotographyProfileId,
  lightingMood: LightingMood,
  cutMotivation: string,
  transitionType: PhotographyAndMontageDirective['transitionType'] = 'corte_directo',
  overrides?: Partial<PhotographyAndMontageDirective>
): PhotographyAndMontageDirective {
  const spec = PHOTOGRAPHY_PROFILES[profileId] ?? PHOTOGRAPHY_PROFILES.suspense;
  return {
    profile: spec.id,
    lightingMood,
    cutMotivation,
    transitionType,
    dofEnabled: overrides?.dofEnabled ?? spec.defaultDof,
    aperture: overrides?.aperture ?? spec.aperture,
    maxblur: overrides?.maxblur ?? spec.maxblur,
    keyMultiplier: overrides?.keyMultiplier ?? spec.keyMultiplier,
    rimMultiplier: overrides?.rimMultiplier ?? spec.rimMultiplier,
    fillMultiplier: overrides?.fillMultiplier ?? spec.fillMultiplier,
    fogMultiplier: overrides?.fogMultiplier ?? spec.fogMultiplier,
    colorTempShift: overrides?.colorTempShift ?? spec.colorTempShift,
    contrastBoost: overrides?.contrastBoost ?? spec.contrastBoost,
    saturation: overrides?.saturation ?? spec.saturation,
    vignette: overrides?.vignette ?? spec.vignette,
  };
}

export interface MontageValidationResult {
  valid: boolean;
  beatCount: number;
  distinctShotTypes: number;
  distinctMovements: number;
  antiChestViolations: string[];
  repetitionViolations: string[];
  axisJumpViolations: string[];
  summary: string;
}

/**
 * Validates cinematographic montage continuity across a sequence of DirectedBeats:
 * - No chest-level default framing on character close/medium shots
 * - Anti-repetition: forbids >= 3 consecutive beats sharing exact shotType + movement
 * - 180-degree rule: contiguous cuts on same set preserve axisSide unless bridged by PG/GPG/arc/whip_pan
 */
export function validateMontageSequence(
  beats: DirectedBeat[],
  evaluateFrameAt: (t: number) => Pick<TimelineFrameState, 'actors' | 'pluto' | 'cat2' | 'setId'>
): MontageValidationResult {
  const antiChestViolations: string[] = [];
  const repetitionViolations: string[] = [];
  const axisJumpViolations: string[] = [];
  const shotTypes = new Set<string>();
  const movements = new Set<string>();

  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    shotTypes.add(b.camera.shotType);
    movements.add(b.camera.movement);

    const midT = (b.tStart + b.tEnd) * 0.5;
    const frame = evaluateFrameAt(midT);
    const sample = evaluateCameraDirective(b.camera, 0.5, midT, frame);
    const camCheck = validateCameraDirective(b.camera, sample, frame);
    if (!camCheck.valid) {
      antiChestViolations.push(`${b.id}: ${camCheck.reason ?? 'encuadre inválido'}`);
    }

    if (i >= 2) {
      const a = beats[i - 2];
      const p = beats[i - 1];
      if (
        a.camera.shotType === p.camera.shotType &&
        p.camera.shotType === b.camera.shotType &&
        a.camera.movement === p.camera.movement &&
        p.camera.movement === b.camera.movement
      ) {
        repetitionViolations.push(
          `${a.id}->${p.id}->${b.id}: repetición de ${b.camera.shotType}/${b.camera.movement}`
        );
      }
    }

    if (i >= 1) {
      const prev = beats[i - 1];
      const sameSet = prev.setId === b.setId;
      const flipsAxis = prev.camera.axisSide !== b.camera.axisSide;
      const isBridge =
        b.camera.shotType === 'PG' ||
        b.camera.shotType === 'GPG' ||
        b.camera.shotType === 'PD' ||
        b.camera.shotType === 'POV' ||
        b.camera.shotType === 'contraplano' ||
        b.camera.movement === 'arc' ||
        b.camera.movement === 'whip_pan';
      if (sameSet && flipsAxis && !isBridge) {
        axisJumpViolations.push(`${prev.id}->${b.id}: cruce del eje 180° sin plano puente`);
      }
    }
  }

  const valid =
    antiChestViolations.length === 0 &&
    repetitionViolations.length === 0 &&
    axisJumpViolations.length === 0;

  return {
    valid,
    beatCount: beats.length,
    distinctShotTypes: shotTypes.size,
    distinctMovements: movements.size,
    antiChestViolations,
    repetitionViolations,
    axisJumpViolations,
    summary: valid
      ? `${beats.length} planos dirigidos · ${shotTypes.size} tipos de plano y ${movements.size} movimientos sin repeticiones ni saltos de eje.`
      : `Incidencias de montaje: ${antiChestViolations.length} encuadre, ${repetitionViolations.length} repetición, ${axisJumpViolations.length} eje 180°.`,
  };
}
