import * as THREE from 'three';
import type { BookSceneUnit, EnvironmentArchetype, LiteraryProductionPackage } from './types';
import type { StudioMaterials } from '../diorama/setsAndProps';
import { buildProceduralBookArchetypeSet } from '../diorama/terrainWorld';
import { createVfxSystem, type VfxSystem } from '../diorama/vfxEngine';
import { clampActorOutsideObstacles, SET_OBSTACLES } from '../cinema/navigationSolver';
import { evaluateCameraDirective } from '../cinema/cameraRig';
import { evaluateDirectedBeatSnapshot } from '../cinema/directorEngine';
import { evaluateShotTransition } from '../cinema/suspenseTransitions';
import type { DirectedTimelineResult, TimelineFrameState } from '../studio/timeline';
import type { LightingMood, ShotSpec } from '../studio/productionData';
import type { CinemaShotType } from '../cinema/types';
import { STAND, walkPose } from '../diorama/poses';
import { clamp } from '../diorama/geometry';
import {
  getVerticalBeatEnvelope,
  isVerticalAspect,
  recomposeCameraSampleForVertical,
  recomposeFrameForVertical,
  type AspectRatioMode,
} from '../cinema/verticalRecomposition';

export interface ProceduralBookWorldController {
  root: THREE.Group;
  vfx: VfxSystem;
  archetypeGroups: Map<EnvironmentArchetype, THREE.Group>;
  updateForScene: (t: number, sceneUnit: BookSceneUnit) => void;
  dispose: () => void;
}

const BACKDROP_MAP: Record<LightingMood, string> = {
  cell_beam: '#151922',
  warm_hearth: '#251a15',
  intemperance_amber: '#2b1c12',
  moonlit_garden: '#121a28',
  inferno_crimson: '#2f110d',
  ash_dawn: '#252422',
  tavern_murk: '#1c1510',
  nightmare_blue: '#121620',
  cellar_cold: '#15181e',
  lantern_revelation: '#221512',
};

function mapShotSizeToSpec(cs: CinemaShotType): ShotSpec['shotSize'] {
  switch (cs) {
    case 'GPG':
    case 'PG':
    case 'picado':
    case 'contrapicado':
      return 'PG';
    case 'PE':
    case 'PA':
      return 'PE';
    case 'PM':
    case 'OTS':
    case 'contraplano':
      return 'PM';
    case 'PD':
      return 'PD';
    case 'PP':
    case 'PPP':
    case 'POV':
    case 'reaccion':
    default:
      return 'PP';
  }
}

function mapSpeakerToSpec(sp: string): ShotSpec['speaker'] {
  if (sp === 'Esposa' || sp === 'Multitud' || sp === 'Tabernero' || sp === 'Narrador') {
    return sp;
  }
  if (/esposa|mujer|dama/i.test(sp)) return 'Esposa';
  if (/multitud|coro|voces|crowd/i.test(sp)) return 'Multitud';
  if (/tabernero/i.test(sp)) return 'Tabernero';
  return 'Narrador';
}

/**
 * Dynamically generates and caches complete 3D navigable world spaces for
 * any LiteraryProductionPackage parsed from any uploaded/pasted book.
 */
export function buildWorldForBookPackage(
  pkg: LiteraryProductionPackage,
  mats: StudioMaterials
): ProceduralBookWorldController {
  const root = new THREE.Group();
  const archetypeGroups = new Map<EnvironmentArchetype, THREE.Group>();
  const uniqueArchetypes = new Set<EnvironmentArchetype>();

  for (const sc of pkg.scenes) {
    uniqueArchetypes.add(sc.archetype);
  }
  if (uniqueArchetypes.size === 0) {
    uniqueArchetypes.add('interior_manor');
  }

  for (const arch of uniqueArchetypes) {
    const grp = buildProceduralBookArchetypeSet(arch, mats);
    grp.visible = false;
    root.add(grp);
    archetypeGroups.set(arch, grp);
  }

  const vfx = createVfxSystem();
  root.add(vfx.group);

  function updateForScene(t: number, sceneUnit: BookSceneUnit) {
    for (const [arch, grp] of archetypeGroups.entries()) {
      grp.visible = arch === sceneUnit.archetype;
    }
    vfx.update({
      t,
      setId: sceneUnit.setId,
      fireIntensity: sceneUnit.weather === 'embers' ? 0.92 : 0.45,
      wallState: 'intact',
      wallCollapseProgress: 0,
      weatherOverride: sceneUnit.weather,
    });
  }

  function dispose() {
    vfx.dispose();
    root.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
      }
    });
  }

  return {
    root,
    vfx,
    archetypeGroups,
    updateForScene,
    dispose,
  };
}

export function getBookSceneAtTime(pkg: LiteraryProductionPackage, tRaw: number): BookSceneUnit {
  const t = clamp(tRaw, 0, Math.max(1, pkg.estimatedTotalDurationSec));
  return (
    pkg.scenes.find((s) => t >= s.tStart && t <= s.tEnd) ??
    pkg.scenes[pkg.scenes.length - 1]
  );
}

/**
 * Evaluates a complete TimelineFrameState + Director snapshot for ANY parsed
 * LiteraryProductionPackage using Recast-inspired obstacle avoidance for blocking.
 */
export function evaluateBookPackageTimeline(
  pkg: LiteraryProductionPackage,
  tRaw: number,
  camMode: 'director' | 'orbit' = 'director',
  aspectRatio: AspectRatioMode = '16:9'
): DirectedTimelineResult & { activeScene: BookSceneUnit } {
  const totalDur = Math.max(1, pkg.estimatedTotalDurationSec);
  const t = clamp(tRaw, 0, totalDur);
  const activeScene = getBookSceneAtTime(pkg, t);
  const dur = Math.max(0.5, activeScene.tEnd - activeScene.tStart);
  const u = clamp((t - activeScene.tStart) / dur, 0, 1);

  const synthShot: ShotSpec = {
    id: `scene_${activeScene.sceneIndex + 1}`,
    shotNumber: activeScene.sceneIndex + 1,
    chapterId: activeScene.chapterId,
    chapterTitle: activeScene.chapterTitle,
    title: activeScene.title,
    lineRange: activeScene.lineRange,
    sourceExcerpt: activeScene.sourceExcerpt,
    tStart: activeScene.tStart,
    tEnd: activeScene.tEnd,
    setId: activeScene.setId,
    shotSize: mapShotSizeToSpec(activeScene.shotSize),
    cameraMove: 'travelling_in',
    cameraPos: [0.4, 1.85, 3.3],
    cameraEndPos: [0.2, 1.72, 2.8],
    cameraTarget: [0, 1.32, -0.35],
    cameraEndTarget: [0, 1.35, -0.35],
    fovStart: 38,
    fovEnd: 35,
    lightingMood: activeScene.lightingMood,
    transitionIn: 'encadenado',
    speaker: mapSpeakerToSpec(activeScene.speaker),
    spokenText: activeScene.spokenText,
    dramaticObjective: activeScene.title,
    fidelityLevel: 1,
    castActive: activeScene.charactersPresent,
    propsActive: activeScene.propsPresent,
    continuityNote: `Escena ${activeScene.sceneIndex + 1} (${activeScene.archetype})`,
    foleyCues: [],
    musicCue: 'default',
  };

  // Place protagonist safely outside any set obstacles with slow breathing & contemplative walk
  const rawX = -0.35 + Math.sin(u * Math.PI) * 0.45;
  const rawZ = 0.25 - Math.cos(u * Math.PI * 0.5) * 0.3;
  const obstacles = SET_OBSTACLES[activeScene.setId] ?? [];
  const safeNarrator = clampActorOutsideObstacles(rawX, rawZ, obstacles, 0.36);

  const hasCompanion = activeScene.charactersPresent.length > 1;
  const safeCompanion = clampActorOutsideObstacles(0.85, -0.15, obstacles, 0.36);

  const bookShotsForTransition: ShotSpec[] = pkg.scenes.map((sc, idx) => {
    const prev = idx > 0 ? pkg.scenes[idx - 1] : null;
    const majorShift = !prev || sc.setId !== prev.setId || sc.chapterId !== prev.chapterId;
    return {
      ...synthShot,
      id: `scene_${sc.sceneIndex + 1}`,
      shotNumber: sc.sceneIndex + 1,
      chapterId: sc.chapterId,
      chapterTitle: sc.chapterTitle,
      title: sc.title,
      tStart: sc.tStart,
      tEnd: sc.tEnd,
      setId: sc.setId,
      lightingMood: sc.lightingMood,
      transitionIn: majorShift ? 'fundido_negro' : 'encadenado',
    };
  });
  const bookTrans = evaluateShotTransition(t, bookShotsForTransition, true);

  const hiddenActor = { visible: false, x: 0, y: 0, z: 0, yaw: 0, pose: STAND };
  const frame: TimelineFrameState = {
    t,
    shot: synthShot,
    shotProgress: u,
    setId: activeScene.setId,
    lightingMood: activeScene.lightingMood,
    fadeOpacity: bookTrans.opacity,
    fadeIrisRadius: bookTrans.irisRadius,
    fadeStyle: bookTrans.style,
    cameraPos: [0.4, 1.85, 3.3],
    cameraTarget: [0, 1.32, -0.35],
    fov: 38,
    cameraRoll: 0,
    backdropHex: BACKDROP_MAP[activeScene.lightingMood] ?? '#151922',
    actors: {
      narrator: {
        visible: true,
        x: safeNarrator[0],
        y: 0,
        z: safeNarrator[1],
        yaw: 0.28 + Math.sin(t * 0.45) * 0.12,
        pose: u > 0.2 && u < 0.55 ? walkPose(t * 2.2) : STAND,
        heldProp: activeScene.propsPresent.some((p) => /farol|lantern/i.test(p)) ? 'lantern' : null,
      },
      wife: hasCompanion
        ? {
            visible: true,
            x: safeCompanion[0],
            y: 0,
            z: safeCompanion[1],
            yaw: -0.45,
            pose: STAND,
          }
        : hiddenActor,
      servant: hiddenActor,
      tavernkeeper: hiddenActor,
      crowd1: hiddenActor,
      crowd2: hiddenActor,
      officer1: hiddenActor,
      officer2: hiddenActor,
      officer3: hiddenActor,
    },
    pluto: {
      visible: activeScene.charactersPresent.some((c) => /gato|cat|bestia|perro|dog/i.test(c)),
      x: 0.55,
      y: 0,
      z: 0.45,
      yaw: -0.3,
      crouched: 0.1,
      tailWag: t * 2.4,
      headPitch: 0.08,
      missingRightEye: false,
      fieryEye: false,
      mouthOpen: false,
      gallowsClarity: 0,
    },
    cat2: {
      visible: false,
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      crouched: 0,
      tailWag: 0,
      headPitch: 0,
      missingRightEye: false,
      fieryEye: false,
      mouthOpen: false,
      gallowsClarity: 0,
    },
    props: {
      showPets: false,
      parlorImpoverished: false,
      nooseHangingPluto: false,
      fireIntensity: activeScene.weather === 'embers' ? 0.9 : 0.3,
      plasterReliefVisible: false,
      wallState: 'intact',
      wallCollapseProgress: 0,
      corpseErectInsideWall: false,
      axeOnFloor: false,
      knifeOnFloor: false,
    },
  };

  const vertical = isVerticalAspect(aspectRatio);
  const workingFrame = vertical ? recomposeFrameForVertical(frame) : frame;

  const directed = evaluateDirectedBeatSnapshot(pkg.beats, t, workingFrame, camMode);
  const rawCamSample = evaluateCameraDirective(directed.beat.camera, directed.beatProgress, t, workingFrame);
  const camSample = vertical
    ? recomposeCameraSampleForVertical(
        rawCamSample,
        directed.beat.camera,
        workingFrame,
        getVerticalBeatEnvelope(
          directed.beat,
          (sampleT) => {
            const baseEval = evaluateBookPackageTimeline(pkg, sampleT, camMode, '16:9');
            return recomposeFrameForVertical(baseEval.frame);
          },
          `book:${pkg.bookId}:${camMode}`
        ),
        directed.beatProgress
      )
    : rawCamSample;

  workingFrame.cameraPos = camSample.position;
  workingFrame.cameraTarget = camSample.target;
  workingFrame.fov = camSample.fov;
  workingFrame.cameraRoll = camSample.roll;

  return {
    frame: workingFrame,
    directed,
    beat: directed.beat,
    focusDistance: camSample.focusDistance,
    beatProgress: directed.beatProgress,
    activeScene,
  };
}
