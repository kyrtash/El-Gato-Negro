import * as THREE from 'three';
import type { DioramaVersionMode } from './setsAndProps';
import type { TimelineFrameState } from '../studio/timeline';
import type { SetId } from '../studio/productionData';

export type InspectionCameraId =
  | 'general'
  | 'medium_actors'
  | 'closeup_face'
  | 'material_detail'
  | 'set_overview';

export interface InspectionCameraPresetMeta {
  id: InspectionCameraId;
  label: string;
  description: string;
}

export const INSPECTION_CAMERA_PRESETS: InspectionCameraPresetMeta[] = [
  {
    id: 'general',
    label: '1 · General cinematográfico',
    description: 'Plano director con profundidad espacial y composición completa.',
  },
  {
    id: 'medium_actors',
    label: '2 · Plano medio personajes',
    description: 'Encuadre medio sobre anatomía, vestuario y proporciones de reparto.',
  },
  {
    id: 'closeup_face',
    label: '3 · Primer plano rostro/criatura',
    description: 'Detalle cercano de rostro, ojos, cabello o rasgos del gato.',
  },
  {
    id: 'material_detail',
    label: '4 · Detalle de materiales PBR',
    description: 'Inspección directa de relieves normal/AO, madera, piedra, tela y props.',
  },
  {
    id: 'set_overview',
    label: '5 · Vista general del set',
    description: 'Panorámica arquitectónica y ambiental de los tres planos espaciales.',
  },
];

export interface VisualTuningOverrides {
  exposure: number;
  keyIntensityMul: number;
  rimIntensityMul: number;
  hemiIntensityMul: number;
  fogDensityMul: number;
  normalScaleMul: number;
  aoIntensityMul: number;
  camPullbackMul: number;
}

export const DEFAULT_VISUAL_TUNING: VisualTuningOverrides = {
  exposure: 1.08,
  keyIntensityMul: 1.0,
  rimIntensityMul: 1.0,
  hemiIntensityMul: 1.0,
  fogDensityMul: 1.0,
  normalScaleMul: 1.0,
  aoIntensityMul: 1.0,
  camPullbackMul: 1.0,
};

export interface VisualCorrectionDelta {
  param: keyof VisualTuningOverrides;
  delta: number;
  reason: string;
}

export interface VisualAuditCategoryScores {
  characters: number;
  environment: number;
  materials: number;
  lighting: number;
  render: number;
}

export interface VisualAuditVerdict {
  approved: boolean;
  overallScore: number;
  categoryScores: VisualAuditCategoryScores;
  issues: string[];
  corrections: VisualCorrectionDelta[];
  summary: string;
}

export interface TechnicalInspectionReport {
  versionMode: DioramaVersionMode;
  setId: SetId;
  shotId: string;
  meshCount: number;
  cc0AssetCount: number;
  castShadowCount: number;
  pbrNormalMeshCount: number;
  pbrAoMeshCount: number;
  roughnessMapMeshCount: number;
  srgbAlbedoOk: boolean;
  actorsVisibleCount: number;
  actorsFramedCount: number;
  actorsClippedCount: number;
  technicalScore: number;
  passedChecks: string[];
  issues: string[];
}

export interface AutoCorrectionLogEntry {
  cycle: number;
  beforeScore: number;
  afterScore: number;
  appliedCorrections: string[];
  issuesRemaining: string[];
  approved: boolean;
}

function findPrimaryVisibleActor(frame: TimelineFrameState): {
  key: string;
  x: number;
  y: number;
  z: number;
  yaw: number;
  isCat: boolean;
} {
  const actorOrder: (keyof TimelineFrameState['actors'])[] = [
    'narrator',
    'wife',
    'officer1',
    'tavernkeeper',
    'servant',
    'crowd1',
    'officer2',
  ];
  for (const key of actorOrder) {
    const a = frame.actors[key];
    if (a.visible) {
      return { key, x: a.x, y: a.y, z: a.z, yaw: a.yaw, isCat: false };
    }
  }
  if (frame.cat2.visible !== false) {
    return { key: 'cat2', x: frame.cat2.x, y: frame.cat2.y, z: frame.cat2.z, yaw: frame.cat2.yaw, isCat: true };
  }
  if (frame.pluto.visible !== false) {
    return { key: 'pluto', x: frame.pluto.x, y: frame.pluto.y, z: frame.pluto.z, yaw: frame.pluto.yaw, isCat: true };
  }
  return { key: 'set', x: 0, y: 0, z: -0.4, yaw: 0, isCat: false };
}

const MATERIAL_ANCHOR_BY_SET: Record<SetId, { pos: [number, number, number]; target: [number, number, number] }> = {
  cell: { pos: [0.95, 1.38, 0.95], target: [-0.15, 0.84, -0.35] },
  parlor: { pos: [2.25, 1.38, -0.55], target: [1.5, 0.82, -2.4] },
  garden: { pos: [0.15, 1.22, 1.55], target: [1.3, 0.65, -0.4] },
  fire: { pos: [1.15, 1.42, 1.1], target: [-0.55, 0.72, -0.7] },
  ruins: { pos: [0.85, 1.65, 1.35], target: [0.0, 1.42, -1.08] },
  tavern: { pos: [1.25, 1.32, 1.28], target: [-0.55, 0.62, -0.55] },
  cellar: { pos: [0.85, 1.45, 0.85], target: [-1.0, 0.98, -1.52] },
};

export function computeInspectionCameraPose(
  preset: InspectionCameraId,
  frame: TimelineFrameState
): { pos: [number, number, number]; target: [number, number, number]; fov: number } {
  if (preset === 'general') {
    return {
      pos: frame.cameraPos,
      target: frame.cameraTarget,
      fov: frame.fov,
    };
  }
  if (preset === 'set_overview') {
    return {
      pos: [6.4, 4.45, 6.4],
      target: [-0.15, 0.88, -0.45],
      fov: 28,
    };
  }
  if (preset === 'material_detail') {
    const anchor = MATERIAL_ANCHOR_BY_SET[frame.setId];
    return {
      pos: anchor.pos,
      target: anchor.target,
      fov: 27,
    };
  }

  const subject = findPrimaryVisibleActor(frame);
  const sinY = Math.sin(subject.yaw);
  const cosY = Math.cos(subject.yaw);

  if (preset === 'medium_actors') {
    if (subject.isCat) {
      return {
        pos: [subject.x + sinY * 0.92 + 0.36, subject.y + 0.48, subject.z + cosY * 0.92 + 0.34],
        target: [subject.x, subject.y + 0.24, subject.z],
        fov: 23,
      };
    }
    const targetY = subject.y + (frame.setId === 'cell' && subject.key === 'narrator' ? 1.24 : 1.18);
    return {
      pos: [subject.x + sinY * 1.18 + 0.42, targetY + 0.14, subject.z + cosY * 1.18 + 0.48],
      target: [subject.x, targetY, subject.z],
      fov: 23,
    };
  }

  // closeup_face
  if (subject.isCat) {
    return {
      pos: [subject.x + sinY * 0.58 + 0.22, subject.y + 0.42, subject.z + cosY * 0.58 + 0.22],
      target: [subject.x + sinY * 0.16, subject.y + 0.34, subject.z + cosY * 0.16],
      fov: 24,
    };
  }
  const headY = subject.y + (frame.setId === 'cell' && subject.key === 'narrator' ? 1.48 : 1.54);
  return {
    pos: [subject.x + sinY * 0.72 + 0.28, headY + 0.08, subject.z + cosY * 0.72 + 0.42],
    target: [subject.x, headY - 0.02, subject.z],
    fov: 24,
  };
}

export function runTechnicalSceneInspection(
  scene: THREE.Scene,
  camera: THREE.PerspectiveCamera,
  frame: TimelineFrameState,
  versionMode: DioramaVersionMode
): TechnicalInspectionReport {
  let meshCount = 0;
  let cc0AssetCount = 0;
  let castShadowCount = 0;
  let pbrNormalMeshCount = 0;
  let pbrAoMeshCount = 0;
  let roughnessMapMeshCount = 0;
  let srgbAlbedoOk = true;

  scene.traverse((obj) => {
    if (!obj.visible) return;
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh) return;
    meshCount++;
    if (mesh.userData.cc0Asset) cc0AssetCount++;
    if (mesh.castShadow) castShadowCount++;
    const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (mat && (mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) {
      const std = mat as THREE.MeshStandardMaterial;
      if (std.normalMap) pbrNormalMeshCount++;
      if (std.aoMap) pbrAoMeshCount++;
      if (std.roughnessMap) roughnessMapMeshCount++;
      if (std.map && std.map.colorSpace !== THREE.SRGBColorSpace && std.map.colorSpace !== THREE.NoColorSpace) {
        srgbAlbedoOk = false;
      }
    }
  });

  camera.updateMatrixWorld();
  camera.updateProjectionMatrix();

  let actorsVisibleCount = 0;
  let actorsFramedCount = 0;
  let actorsClippedCount = 0;
  const proj = new THREE.Vector3();
  for (const a of Object.values(frame.actors)) {
    if (!a.visible) continue;
    actorsVisibleCount++;
    proj.set(a.x, a.y + 1.0, a.z).project(camera);
    if (proj.z >= -1 && proj.z <= 1 && Math.abs(proj.x) <= 0.96 && Math.abs(proj.y) <= 0.96) {
      actorsFramedCount++;
    } else {
      actorsClippedCount++;
    }
  }

  const passedChecks: string[] = [];
  const issues: string[] = [];

  if (meshCount >= 90) {
    passedChecks.push(`Riqueza geométrica alta (${meshCount} mallas renderizadas)`);
  } else {
    issues.push(`Conteo geométrico bajo (${meshCount} mallas) para escena cinematográfica.`);
  }

  if (pbrNormalMeshCount >= 25 && pbrAoMeshCount >= 20) {
    passedChecks.push(`Mapas PBR activos (${pbrNormalMeshCount} Normal, ${pbrAoMeshCount} AO)`);
  } else {
    issues.push(`Mapas PBR insuficientes en escena activa (${pbrNormalMeshCount} Normal / ${pbrAoMeshCount} AO).`);
  }

  if (actorsVisibleCount === 0 || actorsClippedCount === 0) {
    passedChecks.push(`Encuadre correcto de reparto visible (${actorsFramedCount}/${actorsVisibleCount})`);
  } else {
    issues.push(`${actorsClippedCount} personaje(s) visible(s) cerca o fuera de los bordes de cámara.`);
  }

  if (castShadowCount >= 20) {
    passedChecks.push(`Proyección de sombras activada (${castShadowCount} mallas proyectan sombra)`);
  } else {
    issues.push(`Pocas mallas proyectando sombras (${castShadowCount}).`);
  }

  let score = 55;
  score += Math.min(18, Math.round(meshCount / 14));
  score += Math.min(16, Math.round(pbrNormalMeshCount / 5));
  score += actorsClippedCount === 0 ? 11 : Math.max(0, 11 - actorsClippedCount * 4);
  const technicalScore = Math.max(0, Math.min(100, score));

  return {
    versionMode,
    setId: frame.setId,
    shotId: frame.shot.id,
    meshCount,
    cc0AssetCount,
    castShadowCount,
    pbrNormalMeshCount,
    pbrAoMeshCount,
    roughnessMapMeshCount,
    srgbAlbedoOk,
    actorsVisibleCount,
    actorsFramedCount,
    actorsClippedCount,
    technicalScore,
    passedChecks,
    issues,
  };
}

const TUNING_BOUNDS: Record<keyof VisualTuningOverrides, [number, number]> = {
  exposure: [0.85, 1.38],
  keyIntensityMul: [0.75, 1.45],
  rimIntensityMul: [0.75, 1.55],
  hemiIntensityMul: [0.7, 1.35],
  fogDensityMul: [0.55, 1.35],
  normalScaleMul: [0.65, 1.6],
  aoIntensityMul: [0.5, 1.5],
  camPullbackMul: [0.92, 1.24],
};

export function mergeVisualCorrections(
  current: VisualTuningOverrides,
  deltas: VisualCorrectionDelta[]
): { next: VisualTuningOverrides; applied: string[] } {
  const next: VisualTuningOverrides = { ...current };
  const applied: string[] = [];

  for (const item of deltas) {
    if (!(item.param in next) || !Number.isFinite(item.delta)) continue;
    const [lo, hi] = TUNING_BOUNDS[item.param];
    const boundedDelta = Math.max(-0.22, Math.min(0.22, item.delta));
    const prevVal = next[item.param];
    const newVal = Math.max(lo, Math.min(hi, Number((prevVal + boundedDelta).toFixed(3))));
    if (Math.abs(newVal - prevVal) > 0.002) {
      next[item.param] = newVal;
      applied.push(`${item.param}: ${prevVal.toFixed(2)} -> ${newVal.toFixed(2)} (${item.reason})`);
    }
  }
  return { next, applied };
}
