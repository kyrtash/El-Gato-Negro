import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { PixelPost } from '../diorama/post';
import { CinematicPost } from '../diorama/cinematicPost';
import { createStrokedToon, type StrokedToonLook } from '../diorama/strokedToon';
import { createPixelStroke } from '../diorama/pixelStroke';
import { DualCameraSystem, resolveSubjectAnchor } from '../cinema/cameraRig';
import {
  computeHitchcockStageLighting,
  type HitchcockFilmLook,
  type HitchcockFocusMode,
  isHitchcockProfile,
} from '../cinema/hitchcockDirector';
import { clampActorOutsideObstacles, SET_OBSTACLES } from '../cinema/navigationSolver';
import { ActorPerformanceEngine } from '../cinema/actorPerformance';
import { evaluateDialogueSpeechSync } from '../cinema/dialogueAndChoreography';
import { getProofBeatAtTime, PROOF_SEQUENCE_DURATION } from '../cinema/proofSequence';
import {
  isVertical916Output,
  renderSubtitlesOnCanvas,
  resolveVerticalPreviewSubtitle,
  VERTICAL_916_REF_WIDTH,
  VERTICAL_SUBTITLE_MAX_WIDTH_FRAC,
  VERTICAL_SUBTITLE_X_FRAC,
  VERTICAL_SUBTITLE_Y_FRAC,
} from '../cinema/subtitles';
import type {
  ActorBehaviorDirective,
  ActorSlotKey,
  DirectedBeat,
  DirectorExecutionSnapshot,
  ModelCapabilityReport,
  PhotographyProfileId,
} from '../cinema/types';
import { buildPerson, type PersonRig } from '../diorama/peopleModelStreet';
import { buildBlackCat, type CatRig } from '../diorama/catModel';
import {
  buildAllSets,
  createHandProps,
  createStudioMaterials,
  type DioramaVersionMode,
  type HandPropsMap,
  type StudioMaterialOpts,
} from '../diorama/setsAndProps';
import { attachCc0Model, preloadAllCc0Assets } from '../diorama/cc0Assets';
import { createProceduralTextureBundle, type ProceduralTextureBundle } from '../diorama/proceduralTextures';
import {
  computeInspectionCameraPose,
  DEFAULT_VISUAL_TUNING,
  INSPECTION_CAMERA_PRESETS,
  runTechnicalSceneInspection,
  type InspectionCameraId,
  type TechnicalInspectionReport,
  type VisualTuningOverrides,
} from '../diorama/visualAuditor';
import {
  evaluateDirectedTimeline,
  getShotAtTime,
  type SequenceMode,
  type TimelineFrameState,
} from '../studio/timeline';
import {
  type AudienceMode,
  DIRECTING_PROFILES,
  getShotVisualTier,
  type LightingMood,
  type LookPreset,
  SHOTS,
  type ShotSpec,
  TOTAL_DURATION,
} from '../studio/productionData';
import {
  type ElGatoNegroEdition,
  INTEGRAL_PDF_SHOTS,
  INTEGRAL_PDF_TOTAL_DURATION,
} from '../studio/elGatoNegroPdfEdition';
import type { LiteraryProductionPackage } from '../factory/types';
import {
  buildWorldForBookPackage,
  evaluateBookPackageTimeline,
  getBookSceneAtTime,
  type ProceduralBookWorldController,
} from '../factory/worldGenerator';

export interface AbComparisonCaptureItem {
  id: InspectionCameraId;
  label: string;
  classicUrl: string;
  reconstructedUrl: string;
  classicTech: TechnicalInspectionReport;
  reconstructedTech: TechnicalInspectionReport;
}

export interface DirectorBeforeAfterItem {
  id: string;
  label: string;
  t: number;
  beforeLabel: string;
  afterLabel: string;
  beforeUrl: string;
  afterUrl: string;
}

export interface DioramaStageHandle {
  resetOrbit: () => void;
  captureFrameAt: (
    t: number,
    width: number,
    height: number,
    includeSubtitles: boolean,
    includeCredits: boolean,
    sequenceModeOverride?: SequenceMode
  ) => string | null;
  captureInspectionAngle: (
    preset: InspectionCameraId,
    versionMode?: DioramaVersionMode,
    width?: number,
    height?: number
  ) => { dataUrl: string; technical: TechnicalInspectionReport } | null;
  captureAbComparisonPack: (width?: number, height?: number) => AbComparisonCaptureItem[] | null;
  captureDirectorBeforeAfterPack: (width?: number, height?: number) => DirectorBeforeAfterItem[] | null;
  runTechnicalInspection: (versionMode?: DioramaVersionMode) => TechnicalInspectionReport | null;
  getActorCapabilities: () => ModelCapabilityReport[];
  getCanvas: () => HTMLCanvasElement | null;
}

export interface DioramaStageProps {
  t: number;
  isPlaying: boolean;
  lookPreset: LookPreset;
  profileId: string;
  audienceMode: AudienceMode;
  cameraMode: 'director' | 'orbit';
  aspectRatio: '16:9' | '9:16' | '1:1';
  versionMode?: DioramaVersionMode;
  edition?: ElGatoNegroEdition;
  shots?: ShotSpec[];
  inspectionCamera?: InspectionCameraId | null;
  visualTuning?: VisualTuningOverrides;
  sequenceMode?: SequenceMode;
  photographyProfile?: PhotographyProfileId | 'auto';
  hitchcockFocusMode?: HitchcockFocusMode;
  hitchcockFilmLook?: HitchcockFilmLook;
  includeSubtitles?: boolean;
  customBeats?: DirectedBeat[];
  activeBookPackage?: LiteraryProductionPackage | null;
  onFrameAdvance?: (nextT: number) => void;
  onUserOrbit?: () => void;
  onStateSnapshot?: (frame: TimelineFrameState) => void;
  onDirectorSnapshot?: (snap: DirectorExecutionSnapshot) => void;
  onActorCapabilities?: (caps: ModelCapabilityReport[]) => void;
  canAdvancePastShotEnd?: (shotId: string) => boolean;
  onPlaybackComplete?: () => void;
}

function detectSoftwareGl(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export const DioramaStage = forwardRef<DioramaStageHandle, DioramaStageProps>(function DioramaStage(
  {
    t,
    isPlaying,
    lookPreset,
    profileId,
    audienceMode,
    cameraMode,
    aspectRatio,
    versionMode = 'reconstructed',
    edition = 'integral_v2',
    shots,
    inspectionCamera = null,
    visualTuning = DEFAULT_VISUAL_TUNING,
    sequenceMode = 'full_story',
    photographyProfile = 'auto',
    hitchcockFocusMode = 'auto',
    hitchcockFilmLook = 'noir_bw',
    includeSubtitles = true,
    customBeats,
    activeBookPackage = null,
    onFrameAdvance,
    onUserOrbit,
    onStateSnapshot,
    onDirectorSnapshot,
    onActorCapabilities,
    canAdvancePastShotEnd,
    onPlaybackComplete,
  },
  ref
) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const fadeOverlayRef = useRef<HTMLDivElement | null>(null);
  const subtitleOverlayRef = useRef<HTMLDivElement | null>(null);
  const [webglError, setWebglError] = useState<string | null>(null);

  const propsRef = useRef({
    t,
    isPlaying,
    lookPreset,
    profileId,
    audienceMode,
    cameraMode,
    aspectRatio,
    versionMode,
    edition,
    shots,
    inspectionCamera,
    visualTuning,
    sequenceMode,
    photographyProfile,
    hitchcockFocusMode,
    hitchcockFilmLook,
    includeSubtitles,
    customBeats,
    activeBookPackage,
    onFrameAdvance,
    onUserOrbit,
    onStateSnapshot,
    onDirectorSnapshot,
    onActorCapabilities,
    canAdvancePastShotEnd,
    onPlaybackComplete,
  });
  propsRef.current = {
    t,
    isPlaying,
    lookPreset,
    profileId,
    audienceMode,
    cameraMode,
    aspectRatio,
    versionMode,
    edition,
    shots,
    inspectionCamera,
    visualTuning,
    sequenceMode,
    photographyProfile,
    hitchcockFocusMode,
    hitchcockFilmLook,
    includeSubtitles,
    customBeats,
    activeBookPackage,
    onFrameAdvance,
    onUserOrbit,
    onStateSnapshot,
    onDirectorSnapshot,
    onActorCapabilities,
    canAdvancePastShotEnd,
    onPlaybackComplete,
  };

  const stageApiRef = useRef<{
    resetOrbit: () => void;
    captureFrameAt: (
      capT: number,
      width: number,
      height: number,
      includeSubtitles: boolean,
      includeCredits: boolean,
      sequenceModeOverride?: SequenceMode
    ) => string | null;
    captureInspectionAngle: (
      preset: InspectionCameraId,
      mode?: DioramaVersionMode,
      width?: number,
      height?: number
    ) => { dataUrl: string; technical: TechnicalInspectionReport } | null;
    captureAbComparisonPack: (width?: number, height?: number) => AbComparisonCaptureItem[] | null;
    captureDirectorBeforeAfterPack: (width?: number, height?: number) => DirectorBeforeAfterItem[] | null;
    runTechnicalInspection: (mode?: DioramaVersionMode) => TechnicalInspectionReport | null;
    getActorCapabilities: () => ModelCapabilityReport[];
    getCanvas: () => HTMLCanvasElement | null;
    syncCameraMode: (mode: 'director' | 'orbit') => void;
    requestRender: () => void;
    rebuildLookAndVersion: (look: LookPreset, mode: DioramaVersionMode) => void;
    rebuildBookWorld: (pkg: LiteraryProductionPackage | null) => void;
    syncTime: (nextT: number) => void;
    startPlay: () => void;
    stopPlay: () => void;
  } | null>(null);
  const lastEmittedTRef = useRef<number>(t);

  useImperativeHandle(ref, () => ({
    resetOrbit: () => stageApiRef.current?.resetOrbit(),
    captureFrameAt: (capT, w, h, subs, creds, seqOverride) =>
      stageApiRef.current?.captureFrameAt(capT, w, h, subs, creds, seqOverride) ?? null,
    captureInspectionAngle: (preset, mode, w, h) =>
      stageApiRef.current?.captureInspectionAngle(preset, mode, w, h) ?? null,
    captureAbComparisonPack: (w, h) =>
      stageApiRef.current?.captureAbComparisonPack(w, h) ?? null,
    captureDirectorBeforeAfterPack: (w, h) =>
      stageApiRef.current?.captureDirectorBeforeAfterPack(w, h) ?? null,
    runTechnicalInspection: (mode) => stageApiRef.current?.runTechnicalInspection(mode) ?? null,
    getActorCapabilities: () => stageApiRef.current?.getActorCapabilities() ?? [],
    getCanvas: () => stageApiRef.current?.getCanvas() ?? null,
  }));

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const isSoftwareGl = detectSoftwareGl();
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        alpha: true,
        powerPreference: 'high-performance',
        preserveDrawingBuffer: true,
      });
    } catch {
      setWebglError('WebGL no está disponible en este navegador.');
      return;
    }

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.setAttribute('aria-label', 'Escenario 3D Diorama de El gato negro');
    container.appendChild(canvas);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglError('Contexto WebGL perdido temporalmente.');
    };
    const handleContextRestored = () => {
      setWebglError(null);
      stageApiRef.current?.requestRender();
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);
    canvas.addEventListener('webglcontextrestored', handleContextRestored);

    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const scene = new THREE.Scene();
    scene.background = null;
    const BASE_FOG_DENSITY = 0.021;
    const sceneFog = new THREE.FogExp2(0x1b2028, BASE_FOG_DENSITY);
    scene.fog = sceneFog;

    const pmrem = new THREE.PMREMGenerator(renderer);
    const envTex = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    scene.environment = envTex;
    scene.environmentIntensity = 0.36;
    pmrem.dispose();

    const dualCam = new DualCameraSystem(canvas, 16 / 9);
    const camera = dualCam.cinemaCamera;

    const hemi = new THREE.HemisphereLight(0x52647d, 0x161414, 0.52);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffcf96, 1.85);
    keyLight.position.set(6.5, 10.5, 5.5);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(isSoftwareGl ? 1024 : 2048, isSoftwareGl ? 1024 : 2048);
    keyLight.shadow.camera.near = 1;
    keyLight.shadow.camera.far = 26;
    keyLight.shadow.camera.left = -5.5;
    keyLight.shadow.camera.right = 5.5;
    keyLight.shadow.camera.top = 5.5;
    keyLight.shadow.camera.bottom = -5.5;
    keyLight.shadow.bias = -0.0004;
    keyLight.shadow.normalBias = 0.018;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0x7c97c2, 1.15);
    rimLight.position.set(-7, 5.8, -5.8);
    scene.add(rimLight);

    const practicalLight = new THREE.PointLight(0xff9f45, 0, 10, 1.65);
    practicalLight.position.set(0, 1.8, 0);
    scene.add(practicalLight);

    const accentLight = new THREE.PointLight(0x88b0e6, 0, 9.5, 1.75);
    accentLight.position.set(-2.2, 2.2, 1.4);
    scene.add(accentLight);

    const hitchSpotLight = new THREE.SpotLight(0xffd290, 0, 14, Math.PI / 4.8, 0.68, 1.35);
    hitchSpotLight.castShadow = false;
    scene.add(hitchSpotLight);
    scene.add(hitchSpotLight.target);

    let syncingCam = false;
    let freezeInspectionOverride: InspectionCameraId | null = null;
    dualCam.inspectionControls.enabled = true;
    const handleInspectionControlStart = () => {
      if (syncingCam) return;
      freezeInspectionOverride = null;
      if (dualCam.getMode() !== 'orbit') {
        dualCam.setMode('orbit', true);
      }
      propsRef.current.onUserOrbit?.();
    };
    const handleInspectionUpdate = () => {
      if (!syncingCam && dualCam.getMode() === 'orbit') {
        stageApiRef.current?.requestRender();
      }
    };
    dualCam.inspectionControls.addEventListener('controlstart', handleInspectionControlStart);
    dualCam.inspectionControls.addEventListener('update', handleInspectionUpdate);

    let worldRoot = new THREE.Group();
    scene.add(worldRoot);

    let activePost: PixelPost | null = null;
    let activeCinematic: CinematicPost | null = null;
    let activeToon: StrokedToonLook | null = null;
    let activePixelStroke: ReturnType<typeof createPixelStroke> | null = null;
    let activeTextures: ProceduralTextureBundle | null = null;
    let pbrMaterialTrackers: {
      mat: THREE.MeshStandardMaterial;
      baseNormalScale: number;
      baseAoIntensity: number;
    }[] = [];

    let setsCtrl: ReturnType<typeof buildAllSets>;
    let bookWorldCtrl: ProceduralBookWorldController | null = null;
    let currentBookMats: ReturnType<typeof createStudioMaterials> | null = null;
    let activeBookId: string | null = propsRef.current.activeBookPackage?.bookId ?? null;
    let actorsMap: Record<keyof TimelineFrameState['actors'], PersonRig>;
    let actorEngines: Record<keyof TimelineFrameState['actors'], ActorPerformanceEngine>;
    let handProps: HandPropsMap;
    let officerLantern: THREE.Group;
    let plutoRig: CatRig;
    let cat2Rig: CatRig;
    let activeLook: LookPreset = propsRef.current.lookPreset;
    let activeVersion: DioramaVersionMode = propsRef.current.versionMode;

    const disposeGroup = (grp: THREE.Group) => {
      grp.traverse((obj) => {
        obj.userData.disposed = true;
        if ((obj as THREE.Mesh).isMesh) {
          const m = obj as THREE.Mesh;
          m.geometry?.dispose();
          if (Array.isArray(m.material)) m.material.forEach((mat) => mat.dispose());
          else m.material?.dispose();
        }
      });
    };

    const buildSceneForLookAndVersion = (look: LookPreset, mode: DioramaVersionMode) => {
      activePost?.dispose();
      activeCinematic?.dispose();
      activeToon?.dispose();
      activePixelStroke?.dispose();
      activeTextures?.dispose();
      activePost = null;
      activeCinematic = null;
      activeToon = null;
      activePixelStroke = null;
      activeTextures = null;
      pbrMaterialTrackers = [];

      scene.remove(worldRoot);
      disposeGroup(worldRoot);
      worldRoot = new THREE.Group();
      scene.add(worldRoot);

      if (look === 'cinematic') {
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = propsRef.current.visualTuning.exposure;
        renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, 2));
        scene.environmentIntensity = 0.38;
        activeCinematic = new CinematicPost(renderer, scene, camera, {
          enableHeavyPasses: !isSoftwareGl,
        });
      } else if (look === 'pixel') {
        renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
        renderer.toneMapping = THREE.NoToneMapping;
        renderer.setPixelRatio(1);
        scene.environmentIntensity = 0.24;
        activePost = new PixelPost(renderer, 1600, isSoftwareGl ? 1 : 1.15);
      } else if (look === 'stroked-toon') {
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.NoToneMapping;
        scene.environmentIntensity = 0.24;
        activeToon = createStrokedToon(renderer, {
          dpr: isSoftwareGl ? 1 : window.devicePixelRatio || 1,
          maxDpr: isSoftwareGl ? 1 : 2,
          thickness: 0.003,
        });
      } else {
        renderer.outputColorSpace = THREE.LinearSRGBColorSpace;
        renderer.toneMapping = THREE.NoToneMapping;
        scene.environmentIntensity = 0.24;
        activePixelStroke = createPixelStroke(renderer, { width: 480, height: 270 });
      }

      const useHighResAniso = look === 'cinematic' || look === 'stroked-toon';
      activeTextures = createProceduralTextureBundle(
        useHighResAniso ? 'anisotropic' : 'nearest',
        renderer.capabilities.getMaxAnisotropy(),
        look === 'cinematic' ? 256 : 128
      );

      const tuning = propsRef.current.visualTuning;
      const makeMat = (color: number, opts: StudioMaterialOpts = {}): THREE.Material => {
        const toonBackend = activeToon ?? activePixelStroke;
        if (toonBackend) {
          if (opts.transparent) {
            return toonBackend.flat(color, { transparent: true, opacity: opts.opacity ?? 0.45 });
          }
          return toonBackend.toon(color, {
            outline: opts.outline !== false,
            emissive: opts.emissive ?? 0x000000,
            emissiveIntensity: opts.emissiveIntensity ?? 0,
            ...(opts.map ? { map: opts.map } : {}),
            ...(opts.bumpMap ? { bumpMap: opts.bumpMap, bumpScale: opts.bumpScale ?? 0.025 } : {}),
            ...(opts.emissiveMap ? { emissiveMap: opts.emissiveMap } : {}),
          });
        }
        const baseNormal = opts.normalScale ?? 0.6;
        const baseAo = opts.aoMapIntensity ?? 0.58;
        const useTransmission = !isSoftwareGl && (opts.transmission ?? 0) > 0.05;
        const matParams: THREE.MeshStandardMaterialParameters = {
          color,
          roughness: opts.roughness ?? 0.8,
          metalness: opts.metalness ?? 0.04,
          emissive: opts.emissive ?? 0x000000,
          emissiveIntensity: opts.emissiveIntensity ?? 0,
          transparent: useTransmission ? false : (opts.transparent ?? false),
          opacity: useTransmission ? 1.0 : (opts.opacity ?? 1),
          depthWrite: opts.depthWrite ?? !(opts.transparent && !useTransmission),
          ...(opts.side !== undefined ? { side: opts.side } : {}),
          envMapIntensity: opts.envMapIntensity ?? (look === 'cinematic' ? 0.92 : 0.65),
          ...(opts.map ? { map: opts.map } : {}),
          ...(opts.normalMap
            ? {
                normalMap: opts.normalMap,
                normalScale: new THREE.Vector2(
                  baseNormal * tuning.normalScaleMul,
                  baseNormal * tuning.normalScaleMul
                ),
              }
            : {}),
          ...(opts.roughnessMap ? { roughnessMap: opts.roughnessMap } : {}),
          ...(opts.bumpMap ? { bumpMap: opts.bumpMap, bumpScale: opts.bumpScale ?? 0.025 } : {}),
          ...(opts.aoMap ? { aoMap: opts.aoMap, aoMapIntensity: baseAo * tuning.aoIntensityMul } : {}),
          ...(opts.emissiveMap ? { emissiveMap: opts.emissiveMap } : {}),
        };
        const phys = isSoftwareGl
          ? new THREE.MeshStandardMaterial(matParams)
          : new THREE.MeshPhysicalMaterial({
              ...matParams,
              sheen: opts.sheen ?? 0,
              sheenRoughness: opts.sheenRoughness ?? 0.6,
              sheenColor: new THREE.Color(opts.sheenColor ?? 0xffffff),
              clearcoat: opts.clearcoat ?? 0,
              clearcoatRoughness: opts.clearcoatRoughness ?? 0.3,
              ...(useTransmission
                ? {
                    transmission: opts.transmission,
                    ior: opts.ior ?? 1.5,
                    thickness: opts.thickness ?? 0.28,
                  }
                : {}),
            });
        pbrMaterialTrackers.push({ mat: phys, baseNormalScale: baseNormal, baseAoIntensity: baseAo });
        return phys;
      };

      const mats = createStudioMaterials(makeMat, activeTextures);
      currentBookMats = mats;
      setsCtrl = buildAllSets(mats, mode, {
        isSoftwareGl,
        maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
        lookPreset: look,
        onCc0Attached: () => stageApiRef.current?.requestRender(),
      });
      worldRoot.add(setsCtrl.root);

      bookWorldCtrl?.dispose();
      bookWorldCtrl = null;
      if (propsRef.current.activeBookPackage) {
        bookWorldCtrl = buildWorldForBookPackage(propsRef.current.activeBookPackage, mats);
        worldRoot.add(bookWorldCtrl.root);
        setsCtrl.root.visible = false;
      }
      activeBookId = propsRef.current.activeBookPackage?.bookId ?? null;

      const commonPersonMats = {
        leather: mats.leather,
        metal: mats.brass,
        bone: mats.paper,
        eye: mats.furBlack,
        mouth: mats.scar,
        variant: mode,
      };

      actorsMap = {
        narrator: buildPerson({
          ...commonPersonMats,
          skin: mats.skinLight,
          hair: mats.hairDark,
          top: mats.coatDark,
          bottom: mats.slab,
          shoe: mats.leather,
          topStyle: 'coat',
          hairStyle: 'parted',
        }),
        wife: buildPerson({
          ...commonPersonMats,
          skin: mats.skinLight,
          hair: mats.hairBrown,
          top: mats.dressPlum,
          bottom: mats.dressPlum,
          shoe: mats.leather,
          apron: mats.apronCream,
          topStyle: 'dress',
          hairStyle: 'bun',
          skirt: true,
          bloodOverlay: mats.mouthRed,
          scale: [0.95, 0.94, 0.95],
        }),
        servant: buildPerson({
          ...commonPersonMats,
          skin: mats.skinWarm,
          hair: mats.hairDark,
          top: mats.stoneDark,
          bottom: mats.woodDark,
          shoe: mats.leather,
          apron: mats.apronCream,
          topStyle: 'vest',
        }),
        tavernkeeper: buildPerson({
          ...commonPersonMats,
          skin: mats.skinWarm,
          hair: mats.hairBrown,
          top: mats.vestBurgundy,
          bottom: mats.woodDark,
          shoe: mats.leather,
          apron: mats.apronCream,
          topStyle: 'vest',
          sleeve: 'short',
        }),
        crowd1: buildPerson({
          ...commonPersonMats,
          skin: mats.skinLight,
          hair: mats.hairBrown,
          top: mats.coatDark,
          bottom: mats.slab,
          shoe: mats.leather,
          hatType: 'tophat',
          topStyle: 'coat',
        }),
        crowd2: buildPerson({
          ...commonPersonMats,
          skin: mats.skinWarm,
          hair: mats.hairDark,
          top: mats.vestBurgundy,
          bottom: mats.stoneDark,
          shoe: mats.leather,
          topStyle: 'coat',
        }),
        officer1: buildPerson({
          ...commonPersonMats,
          skin: mats.skinLight,
          hair: mats.hairDark,
          top: mats.policeBlue,
          bottom: mats.policeBlue,
          shoe: mats.leather,
          topStyle: 'uniform',
          hatType: 'kepi',
        }),
        officer2: buildPerson({
          ...commonPersonMats,
          skin: mats.skinWarm,
          hair: mats.hairBrown,
          top: mats.policeBlue,
          bottom: mats.policeBlue,
          shoe: mats.leather,
          topStyle: 'uniform',
          hatType: 'kepi',
        }),
        officer3: buildPerson({
          ...commonPersonMats,
          skin: mats.skinLight,
          hair: mats.hairBrown,
          top: mats.policeBlue,
          bottom: mats.policeBlue,
          shoe: mats.leather,
          topStyle: 'uniform',
          hatType: 'kepi',
        }),
      };

      for (const rig of Object.values(actorsMap)) {
        worldRoot.add(rig.group);
        worldRoot.add(rig.shadow);
      }

      actorEngines = {
        narrator: new ActorPerformanceEngine('narrator', actorsMap.narrator),
        wife: new ActorPerformanceEngine('wife', actorsMap.wife),
        servant: new ActorPerformanceEngine('servant', actorsMap.servant),
        tavernkeeper: new ActorPerformanceEngine('tavernkeeper', actorsMap.tavernkeeper),
        crowd1: new ActorPerformanceEngine('crowd1', actorsMap.crowd1),
        crowd2: new ActorPerformanceEngine('crowd2', actorsMap.crowd2),
        officer1: new ActorPerformanceEngine('officer1', actorsMap.officer1),
        officer2: new ActorPerformanceEngine('officer2', actorsMap.officer2),
        officer3: new ActorPerformanceEngine('officer3', actorsMap.officer3),
      };
      propsRef.current.onActorCapabilities?.(Object.values(actorEngines).map((e) => e.capabilities));

      handProps = createHandProps(mats);
      for (const propGrp of Object.values(handProps)) {
        propGrp.visible = false;
        actorsMap.narrator.handR.add(propGrp);
      }

      const handMountCommon = {
        isSoftwareGl,
        maxAnisotropy: renderer.capabilities.getMaxAnisotropy(),
        lookPreset: look,
        onAttached: () => stageApiRef.current?.requestRender(),
      };
      attachCc0Model(handProps.lantern, 'Lantern_01', {
        ...handMountCommon,
        targetHeight: 0.28,
        position: [0, -0.27, 0.06],
        emissiveTint: 0xffb258,
        emissiveIntensity: 1.05,
        replaceChildren: [...handProps.lantern.children],
      });
      attachCc0Model(handProps.bottle, 'Hero_GinBottle', {
        ...handMountCommon,
        targetHeight: 0.3,
        position: [0, -0.06, 0.02],
        rotation: [0.3, 0, 0],
        replaceChildren: [...handProps.bottle.children],
      });
      attachCc0Model(handProps.knife, 'Hero_PocketKnife', {
        ...handMountCommon,
        targetHeight: 0.245,
        position: [0, 0, 0.02],
        rotation: [Math.PI / 2, 0, 0],
        replaceChildren: [...handProps.knife.children],
      });
      attachCc0Model(handProps.axe, 'Hero_Axe', {
        ...handMountCommon,
        targetHeight: 0.72,
        position: [0, -0.14, 0.02],
        rotation: [0.22, Math.PI, 0],
        replaceChildren: [...handProps.axe.children],
      });

      officerLantern = createHandProps(mats).lantern;
      officerLantern.visible = false;
      attachCc0Model(officerLantern, 'Lantern_01', {
        ...handMountCommon,
        targetHeight: 0.28,
        position: [0, -0.27, 0.06],
        emissiveTint: 0xffb258,
        emissiveIntensity: 1.05,
        replaceChildren: [...officerLantern.children],
      });
      actorsMap.officer1.handR.add(officerLantern);

      plutoRig = buildBlackCat({
        fur: mats.furBlack,
        furShade: mats.furShade,
        eyeAmber: mats.eyeAmber,
        eyeFiery: mats.eyeFiery,
        scarMat: mats.scar,
        noseMat: mats.scar,
        mouthRed: mats.mouthRed,
        whitePatch: mats.whiteFur,
        variant: mode,
      });
      cat2Rig = buildBlackCat({
        fur: mats.furBlack,
        furShade: mats.furShade,
        eyeAmber: mats.eyeAmber,
        eyeFiery: mats.eyeFiery,
        scarMat: mats.scar,
        noseMat: mats.scar,
        mouthRed: mats.mouthRed,
        whitePatch: mats.whiteFur,
        variant: mode,
      });

      worldRoot.add(plutoRig.group, plutoRig.shadow, cat2Rig.group, cat2Rig.shadow);
      activeLook = look;
      activeVersion = mode;
    };

    buildSceneForLookAndVersion(activeLook, activeVersion);

    const moodLighting: Record<
      LightingMood,
      {
        keyColor: number;
        keyInt: number;
        hemiSky: number;
        hemiGnd: number;
        hemiInt: number;
        rimColor: number;
        rimInt: number;
        pColor: number;
        pInt: number;
      }
    > = {
      cell_beam: {
        keyColor: 0x9eb8df,
        keyInt: 1.48,
        hemiSky: 0x455873,
        hemiGnd: 0x13161b,
        hemiInt: 0.48,
        rimColor: 0x89a9d8,
        rimInt: 1.24,
        pColor: 0xf4a852,
        pInt: 2.15,
      },
      warm_hearth: {
        keyColor: 0xf5c085,
        keyInt: 1.68,
        hemiSky: 0x6f5a4a,
        hemiGnd: 0x1e130c,
        hemiInt: 0.62,
        rimColor: 0xc29268,
        rimInt: 1.08,
        pColor: 0xff8c38,
        pInt: 2.65,
      },
      intemperance_amber: {
        keyColor: 0xe39e5a,
        keyInt: 1.48,
        hemiSky: 0x5c473b,
        hemiGnd: 0x170f0a,
        hemiInt: 0.5,
        rimColor: 0xb07c56,
        rimInt: 1.05,
        pColor: 0xe36624,
        pInt: 2.15,
      },
      moonlit_garden: {
        keyColor: 0x8ca9d9,
        keyInt: 1.38,
        hemiSky: 0x334766,
        hemiGnd: 0x0e1410,
        hemiInt: 0.46,
        rimColor: 0x88a8dc,
        rimInt: 1.32,
        pColor: 0xf0a448,
        pInt: 1.45,
      },
      inferno_crimson: {
        keyColor: 0xff6e38,
        keyInt: 2.1,
        hemiSky: 0x873221,
        hemiGnd: 0x1d0907,
        hemiInt: 0.62,
        rimColor: 0xff9352,
        rimInt: 1.28,
        pColor: 0xff451f,
        pInt: 4.4,
      },
      ash_dawn: {
        keyColor: 0xbcb7ad,
        keyInt: 1.55,
        hemiSky: 0x67645e,
        hemiGnd: 0x1c1a18,
        hemiInt: 0.56,
        rimColor: 0x9aa4b0,
        rimInt: 1.18,
        pColor: 0xe89c4a,
        pInt: 1.28,
      },
      tavern_murk: {
        keyColor: 0xd99b52,
        keyInt: 1.42,
        hemiSky: 0x4f3e2e,
        hemiGnd: 0x160f0a,
        hemiInt: 0.46,
        rimColor: 0xb88652,
        rimInt: 1.12,
        pColor: 0xff9c3c,
        pInt: 2.55,
      },
      nightmare_blue: {
        keyColor: 0x859cc7,
        keyInt: 1.28,
        hemiSky: 0x2f3b54,
        hemiGnd: 0x0f1219,
        hemiInt: 0.44,
        rimColor: 0x85a2d6,
        rimInt: 1.26,
        pColor: 0xf0a650,
        pInt: 1.45,
      },
      cellar_cold: {
        keyColor: 0x92a6bd,
        keyInt: 1.38,
        hemiSky: 0x3b4857,
        hemiGnd: 0x121519,
        hemiInt: 0.46,
        rimColor: 0x879eb8,
        rimInt: 1.2,
        pColor: 0xff9f44,
        pInt: 1.95,
      },
      lantern_revelation: {
        keyColor: 0xebb072,
        keyInt: 1.62,
        hemiSky: 0x4d3f3d,
        hemiGnd: 0x170e0e,
        hemiInt: 0.48,
        rimColor: 0xc27b6a,
        rimInt: 1.25,
        pColor: 0xff5a2c,
        pInt: 2.85,
      },
    };

    let lastEvalFrame: TimelineFrameState | null = null;
    let lastDirectorSnap: DirectorExecutionSnapshot | null = null;

    const applyTimelineAt = (
      evalT: number,
      applyDirectorCam = true,
      inspectionOverride: InspectionCameraId | null = propsRef.current.inspectionCamera,
      sequenceModeOverride?: SequenceMode | 'proof_before',
      notifyUi = true
    ) => {
      const {
        profileId: pId,
        audienceMode: aMode,
        cameraMode: cMode,
        visualTuning: tuning,
        sequenceMode: propSeqMode,
        photographyProfile,
        hitchcockFocusMode: propFocusMode,
        customBeats,
        activeBookPackage: customPkg,
        edition: currentEdition,
        shots: propShots,
        aspectRatio: currentAspectRatio,
      } = propsRef.current;
      const effectiveSeqMode = sequenceModeOverride ?? propSeqMode;
      const hitchcockActive = isHitchcockProfile(pId) && !customPkg && effectiveSeqMode !== 'proof_before';
      const editionShots =
        propShots && propShots.length > 0
          ? propShots
          : currentEdition === 'classic'
          ? SHOTS
          : INTEGRAL_PDF_SHOTS;

      const evalRes = customPkg
        ? evaluateBookPackageTimeline(
            customPkg,
            evalT,
            inspectionOverride ? 'orbit' : cMode,
            currentAspectRatio
          )
        : evaluateDirectedTimeline(evalT, pId, aMode, {
            sequenceMode: effectiveSeqMode,
            photographyProfile,
            hitchcockFocusMode: propFocusMode,
            customBeats,
            cameraMode: inspectionOverride ? 'orbit' : cMode,
            shotsList: editionShots,
            enableObstacleAvoidance: currentEdition === 'integral_v2',
            aspectRatio: currentAspectRatio,
          });
      const { frame, directed, beat, focusDistance, beatProgress } = evalRes;
      lastEvalFrame = frame;
      lastDirectorSnap = directed;

      const prof = DIRECTING_PROFILES.find((p) => p.id === pId) ?? DIRECTING_PROFILES[0];
      const m = moodLighting[frame.lightingMood];
      const photo = beat.photography;
      const hitchLight = hitchcockActive ? computeHitchcockStageLighting(frame, beat) : null;
      keyLight.color.setHex(m.keyColor);
      keyLight.intensity =
        m.keyInt *
        prof.lightingContrast *
        tuning.keyIntensityMul *
        photo.keyMultiplier *
        (hitchLight?.keyMul ?? 1);
      hemi.color.setHex(m.hemiSky);
      hemi.groundColor.setHex(m.hemiGnd);
      hemi.intensity = m.hemiInt * tuning.hemiIntensityMul * photo.fillMultiplier * (hitchLight?.fillMul ?? 1);
      rimLight.color.setHex(m.rimColor);
      rimLight.intensity = m.rimInt * tuning.rimIntensityMul * photo.rimMultiplier * (hitchLight?.rimMul ?? 1);
      sceneFog.color.set(frame.backdropHex);
      sceneFog.density = BASE_FOG_DENSITY * tuning.fogDensityMul * photo.fogMultiplier * (hitchLight?.fogMul ?? 1);

      if (activeLook === 'cinematic') {
        renderer.toneMappingExposure = tuning.exposure;
      }
      if (activeCinematic) {
        activeCinematic.setDepthOfField(
          focusDistance,
          photo.aperture,
          photo.maxblur,
          photo.dofEnabled && !inspectionOverride && effectiveSeqMode !== 'proof_before'
        );
        const filmLook = propsRef.current.hitchcockFilmLook ?? 'noir_bw';
        activeCinematic.setGrading(
          {
            vignette: Math.max(photo.vignette, hitchLight?.vignetteFloor ?? 0),
            colorTempShift: photo.colorTempShift,
            contrastBoost: Math.max(photo.contrastBoost, hitchLight?.contrastBoostFloor ?? 0),
            saturation:
              hitchcockActive && filmLook === 'technicolor'
                ? Math.max(1.08, photo.saturation)
                : photo.saturation,
            monochrome: hitchcockActive && filmLook === 'noir_bw' ? 1.0 : 0.0,
            grain: hitchcockActive ? (filmLook === 'noir_bw' ? 0.018 : 0.012) : 0.0,
            letterbox:
              hitchcockActive && !inspectionOverride && currentAspectRatio !== '9:16' ? 0.075 : 0.0,
          },
          frame.t
        );
      }

      for (const tr of pbrMaterialTrackers) {
        if (tr.mat.normalMap) {
          tr.mat.normalScale.set(
            tr.baseNormalScale * tuning.normalScaleMul,
            tr.baseNormalScale * tuning.normalScaleMul
          );
        }
        if (tr.mat.aoMap) {
          tr.mat.aoMapIntensity = tr.baseAoIntensity * tuning.aoIntensityMul;
        }
      }

      const flicker = 0.88 + Math.sin(frame.t * 13.7) * 0.08 + Math.cos(frame.t * 27.1) * 0.05;
      practicalLight.color.setHex(m.pColor);
      practicalLight.intensity = m.pInt * flicker;
      const enableAccent = currentEdition === 'integral_v2' || activeVersion === 'reconstructed';
      accentLight.intensity = enableAccent ? (frame.setId === 'fire' ? 1.55 : 0.72) : 0;
      if (frame.setId === 'cell') {
        practicalLight.position.set(-0.33, 1.15, -0.83);
        accentLight.color.setHex(0x88b4eb);
        accentLight.position.set(-0.85, 2.3, -2.55);
      } else if (frame.setId === 'parlor') {
        practicalLight.position.set(1.5, 0.65, -1.72);
        accentLight.color.setHex(0xffb56b);
        accentLight.position.set(-1.6, 2.15, 0.35);
      } else if (frame.setId === 'garden') {
        practicalLight.position.set(-1.25, 1.6, -2.5);
        accentLight.color.setHex(0x6c90c9);
        accentLight.position.set(1.75, 2.8, 0.4);
      } else if (frame.setId === 'fire') {
        practicalLight.position.set(-0.4 + Math.sin(frame.t * 7) * 0.35, 1.45, -0.65);
        accentLight.color.setHex(0xff5a22);
        accentLight.position.set(0.85, 1.1, 0.9);
      } else if (frame.setId === 'ruins') {
        practicalLight.position.set(0.0, 0.8, 0.85);
        accentLight.color.setHex(0x9ea8b8);
        accentLight.position.set(-1.8, 2.4, -0.6);
      } else if (frame.setId === 'tavern') {
        practicalLight.position.set(0.45, 2.05, -0.95);
        accentLight.color.setHex(0xd48e48);
        accentLight.position.set(-1.95, 1.75, -0.85);
      } else {
        if (frame.actors.officer1.visible && frame.actors.officer1.heldProp === 'lantern') {
          practicalLight.position.set(
            frame.actors.officer1.x,
            frame.actors.officer1.y + 1.05,
            frame.actors.officer1.z + 0.15
          );
        } else {
          practicalLight.position.set(0.65, 1.85, -2.6);
        }
        accentLight.color.setHex(frame.props.wallState === 'collapsed' ? 0xd96846 : 0x7392b8);
        accentLight.position.set(-1.35, 1.95, -0.8);
      }

      if (hitchLight) {
        scene.environmentIntensity = activeLook === 'cinematic' ? 0.24 : 0.26;
        hitchSpotLight.color.setHex(hitchLight.spotColorHex);
        hitchSpotLight.intensity = hitchLight.spotIntensity;
        hitchSpotLight.position.set(...hitchLight.spotPosition);
        hitchSpotLight.target.position.set(...hitchLight.spotTarget);
        hitchSpotLight.target.updateMatrixWorld();
        accentLight.intensity = Math.min(accentLight.intensity, 0.25);
      } else {
        scene.environmentIntensity = activeLook === 'cinematic' ? 0.38 : 0.24;
        hitchSpotLight.intensity = 0;
      }

      // Studio equipment (cameras, dollies, Fresnel lamps) is never rendered inside the movie world.

      if (activePost) {
        activePost.setBackdropColor(frame.backdropHex);
        activePost.uniforms.uDither.value = prof.ditherStrength;
      }

      const rect = container.getBoundingClientRect();
      const aspect = Math.max(0.2, (rect.width || 16) / Math.max(1, rect.height || 9));

      if (inspectionOverride) {
        syncingCam = true;
        const pose = computeInspectionCameraPose(inspectionOverride, frame);
        dualCam.setMode('orbit', false);
        dualCam.setInspectionPreset(pose.pos, pose.target, pose.fov, aspect);
        syncingCam = false;
      } else if (applyDirectorCam) {
        const tgtVec = new THREE.Vector3(...frame.cameraTarget);
        const posVec = new THREE.Vector3(...frame.cameraPos);
        if (Math.abs(tuning.camPullbackMul - 1) > 0.001) {
          posVec.sub(tgtVec).multiplyScalar(tuning.camPullbackMul).add(tgtVec);
        }
        dualCam.applyCinemaPose(
          {
            position: [posVec.x, posVec.y, posVec.z],
            target: [tgtVec.x, tgtVec.y, tgtVec.z],
            fov: frame.fov,
            roll: frame.cameraRoll ?? 0,
            focusDistance,
            aimHeightBand: 'eyes',
          },
          aspect
        );
        if (cMode === 'director' && dualCam.getMode() !== 'director') {
          dualCam.setMode('director', false);
        }
      }

      const customPkgForSet = propsRef.current.activeBookPackage;
      if (customPkgForSet && bookWorldCtrl) {
        setsCtrl.root.visible = false;
        bookWorldCtrl.root.visible = true;
        bookWorldCtrl.updateForScene(frame.t, getBookSceneAtTime(customPkgForSet, frame.t));
      } else {
        setsCtrl.root.visible = true;
        if (bookWorldCtrl) bookWorldCtrl.root.visible = false;
        setsCtrl.updateSets({
          t: frame.t,
          setId: frame.setId,
          showPets: frame.props.showPets,
          parlorImpoverished: frame.props.parlorImpoverished,
          nooseHangingPluto: frame.props.nooseHangingPluto,
          fireIntensity: frame.props.fireIntensity,
          plasterReliefVisible: frame.props.plasterReliefVisible,
          wallState: frame.props.wallState,
          wallCollapseProgress: frame.props.wallCollapseProgress,
          axeOnFloor: frame.props.axeOnFloor,
          knifeOnFloor: frame.props.knifeOnFloor,
          narratorHeldProp: frame.actors.narrator.heldProp ?? null,
          visualTier: getShotVisualTier(frame.shot),
          parlorActionImpact: frame.props.parlorActionImpact,
          parlorBottleDropped: frame.props.parlorBottleDropped,
          bottleDropElapsed: frame.props.bottleDropElapsed,
          bottleDropStartPos: frame.props.bottleDropStartPos,
          bottleDropRestPos: frame.props.bottleDropRestPos,
          actionDustPos: frame.props.actionDustPos,
        });
      }

      // Compute speaker speech drive once per frame so listeners react accurately to active speaker
      const speakerSlot = beat.scene.activeSpeaker;
      const speakerBehavior: ActorBehaviorDirective =
        (speakerSlot !== 'crowd' ? beat.actors[speakerSlot] : undefined) ?? {
          emotion: 'tension',
          emotionIntensity: 0.78,
          roleInBeat: 'speaker',
          speechActive: true,
        };
      const speakerSpeech = evaluateDialogueSpeechSync(
        beat.scene.spokenLine,
        beatProgress,
        speakerBehavior,
        frame.t
      );

      const actorEntries = Object.entries(frame.actors) as [
        ActorSlotKey,
        TimelineFrameState['actors']['narrator']
      ][];
      for (const [key, st] of actorEntries) {
        const rig = actorsMap[key];
        const engine = actorEngines[key];
        rig.group.visible = st.visible;
        rig.shadow.visible = st.visible && st.y < 0.35;
        if (st.visible) {
          rig.group.position.set(st.x, st.y, st.z);
          rig.group.rotation.set(0, st.yaw, 0);

          if (effectiveSeqMode === 'proof_before') {
            rig.setPose(st.pose);
          } else {
            const behavior: ActorBehaviorDirective = beat.actors[key] ?? {
              emotion: 'tension',
              emotionIntensity: 0.55,
              roleInBeat: 'bystander',
              gestureKind: 'none',
            };
            let gazePos: [number, number, number] | null = null;
            if (Array.isArray(behavior.lookAt)) {
              gazePos = behavior.lookAt;
            } else if (behavior.lookAt) {
              const anc = resolveSubjectAnchor(behavior.lookAt, frame);
              gazePos = [anc.position[0], anc.eyeY, anc.position[2]];
            }
            const selfSpeech =
              behavior.roleInBeat === 'speaker'
                ? speakerSpeech
                : { ...speakerSpeech, isSpeaking: false, jawOpenRad: 0 };
            const hasPrimaryToolAction =
              key === 'narrator' &&
              (st.heldProp === 'axe' || st.heldProp === 'knife' || st.heldProp === 'crowbar' || st.heldProp === 'trowel');

            const actedPose = engine.evaluateAt({
              t: frame.t,
              beatU: beatProgress,
              basePose: st.pose,
              behavior,
              actorPos: [st.x, st.y, st.z],
              actorYaw: st.yaw,
              gazeTargetPos: gazePos,
              speechSample: selfSpeech,
              blendWeight: st.pose.ikArmLock ? 0.22 : hasPrimaryToolAction ? 0.35 : 0.72,
            });
            engine.applyPose(actedPose);
          }

          rig.shadow.position.set(st.x, 0.022, st.z);
          for (const bp of rig.bloodPatches) {
            bp.visible = Boolean(st.bloodVisible);
          }
        }
      }

      for (const [pKey, pGrp] of Object.entries(handProps)) {
        pGrp.visible = frame.actors.narrator.visible && frame.actors.narrator.heldProp === pKey;
      }
      officerLantern.visible = frame.actors.officer1.visible && frame.actors.officer1.heldProp === 'lantern';

      plutoRig.setState(frame.pluto);
      cat2Rig.setState(frame.cat2);

      if (notifyUi) {
        propsRef.current.onStateSnapshot?.(frame);
        propsRef.current.onDirectorSnapshot?.(directed);
      }
      return frame;
    };

    const renderWithActiveLook = (
      w: number,
      h: number,
      backdropHex = '#1b2028',
      forceDirectorCam = false
    ) => {
      const renderCam = forceDirectorCam ? dualCam.cinemaCamera : dualCam.getActiveCamera();
      renderCam.aspect = Math.max(0.2, w / Math.max(1, h));
      renderCam.updateProjectionMatrix();

      if (activeCinematic) {
        activeCinematic.setCamera(renderCam);
        renderer.setSize(w, h, false);
        renderer.autoClear = true;
        renderer.setClearColor(new THREE.Color(backdropHex), 1);
        renderer.clear(true, true, true);
        activeCinematic.setSize(w, h);
        activeCinematic.render();
      } else if (activePost) {
        activePost.setSize(w, h);
        activePost.render(scene, renderCam);
      } else if (activePixelStroke) {
        renderer.setSize(w, h, false);
        renderer.autoClear = true;
        renderer.setClearColor(new THREE.Color(backdropHex), 1);
        renderer.clear(true, true, true);
        activePixelStroke.setSize(Math.max(320, Math.round(w * 0.45)), Math.max(200, Math.round(h * 0.45)));
        activePixelStroke.render(scene, renderCam);
      } else if (activeToon) {
        renderer.setSize(w, h, false);
        renderer.autoClear = true;
        renderer.setClearColor(new THREE.Color(backdropHex), 1);
        renderer.clear(true, true, true);
        activeToon.render(scene, renderCam);
      } else {
        renderer.setSize(w, h, false);
        renderer.autoClear = true;
        renderer.setClearColor(new THREE.Color(backdropHex), 1);
        renderer.clear(true, true, true);
        renderer.render(scene, renderCam);
      }
    };

    let frameId = 0;
    let playFrameId = 0;
    let renderBusy = false;
    let renderDirty = false;
    let playbackT = propsRef.current.t;
    let lastTickMs = performance.now();
    let lastUiNotifyMs = 0;

    function afterDraw(cb: () => void, isPlayLoop = false) {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      const sync = gl.fenceSync ? gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) : null;
      gl.flush();
      const scheduleNext = (fn: () => void, ms: number) => {
        const id = window.setTimeout(fn, ms);
        if (isPlayLoop) playFrameId = id;
        else frameId = id;
      };
      const poll = () => {
        if (!sync) {
          scheduleNext(cb, 80);
          return;
        }
        const state = gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          scheduleNext(poll, 5);
        } else {
          gl.deleteSync(sync);
          scheduleNext(cb, 80);
        }
      };
      scheduleNext(poll, 5);
    }

    const applySuspenseOverlayDom = (frame: TimelineFrameState, hideForInspection: boolean) => {
      const el = fadeOverlayRef.current;
      if (!el) return;
      const op = hideForInspection ? 0 : Math.max(0, Math.min(1, frame.fadeOpacity ?? 0));
      if (op <= 0.005) {
        el.style.opacity = '0';
        el.style.background = '#07080a';
        el.dataset.transitionStyle = 'none';
        el.dataset.fadeOpacity = '0';
        return;
      }
      el.dataset.transitionStyle = frame.fadeStyle ?? 'fade_to_black';
      el.dataset.fadeOpacity = op.toFixed(3);
      if (
        frame.fadeStyle === 'iris_to_black' &&
        frame.fadeIrisRadius !== undefined &&
        frame.fadeIrisRadius < 1.38
      ) {
        const radiusPct = Math.max(4, Math.min(145, frame.fadeIrisRadius * 74));
        const featherStart = Math.max(0, radiusPct * 0.44);
        const centerAlpha = Math.min(1, op * 0.52 + (op > 0.72 ? ((op - 0.72) / 0.28) * 0.48 : 0));
        const midAlpha = Math.min(1, centerAlpha + 0.36);
        el.style.opacity = '1';
        el.style.background = `radial-gradient(circle at 50% 48%, rgba(7, 8, 10, ${centerAlpha.toFixed(3)}) ${featherStart.toFixed(1)}%, rgba(7, 8, 10, ${midAlpha.toFixed(3)}) ${(radiusPct * 0.78).toFixed(1)}%, #07080a ${radiusPct.toFixed(1)}%)`;
      } else {
        el.style.opacity = op.toFixed(3);
        el.style.background = '#07080a';
      }
    };

    let lastSubKey = '';
    const applySubtitleOverlayDom = (
      frame: TimelineFrameState,
      w: number,
      h: number,
      hideForInspection: boolean
    ) => {
      const el = subtitleOverlayRef.current;
      if (!el) return;
      const show =
        isVertical916Output(w, h) &&
        propsRef.current.includeSubtitles !== false &&
        !hideForInspection;
      if (!show) {
        if (lastSubKey !== 'hidden') {
          el.style.display = 'none';
          el.dataset.subtitleVisible = 'false';
          lastSubKey = 'hidden';
        }
        return;
      }

      const cue = resolveVerticalPreviewSubtitle(frame.shot.spokenText, frame.shotProgress);
      if (cue.lines.length === 0) {
        if (lastSubKey !== 'empty') {
          el.style.display = 'none';
          el.dataset.subtitleVisible = 'false';
          lastSubKey = 'empty';
        }
        return;
      }

      const scale = w / VERTICAL_916_REF_WIDTH;
      const fontSizePx = cue.layout.fontSize * scale;
      const lineHeightPx = cue.layout.lineHeight * scale;
      const strokePx = Math.max(1.25, cue.layout.outlineWidth * scale);
      const blurPx = Math.max(2, cue.layout.shadowBlur * scale);
      const offYPx = Math.max(1, cue.layout.shadowOffsetY * scale);
      const nextKey = `${w}x${h}|${cue.pageIndex}|${cue.lines.join('\n')}`;
      if (nextKey !== lastSubKey) {
        lastSubKey = nextKey;
        el.style.display = 'flex';
        el.style.top = `${VERTICAL_SUBTITLE_Y_FRAC * 100}%`;
        el.style.left = `${VERTICAL_SUBTITLE_X_FRAC * 100}%`;
        el.style.width = `${VERTICAL_SUBTITLE_MAX_WIDTH_FRAC * 100}%`;
        el.style.fontSize = `${fontSizePx.toFixed(2)}px`;
        el.style.lineHeight = `${lineHeightPx.toFixed(2)}px`;
        el.style.fontFamily = cue.layout.fontFamily;
        el.style.fontWeight = String(cue.layout.fontWeight);
        el.style.color = cue.layout.textColor;
        el.style.webkitTextStroke = `${strokePx.toFixed(2)}px ${cue.layout.outlineColor}`;
        el.style.textShadow = `0 ${offYPx.toFixed(2)}px ${blurPx.toFixed(2)}px ${cue.layout.shadowColor}`;
        el.dataset.subtitleVisible = 'true';
        el.dataset.subtitleAnchor = 'TOP_CENTER';
        el.dataset.subtitleLines = String(cue.lines.length);
        el.dataset.subtitlePage = String(cue.pageIndex + 1);
        el.dataset.subtitleTotalPages = String(cue.totalPages);
        const spans = el.children;
        for (let i = 0; i < spans.length; i++) {
          const span = spans[i] as HTMLElement;
          const lineTxt = cue.lines[i] ?? '';
          span.textContent = lineTxt;
          span.style.display = lineTxt ? 'block' : 'none';
        }
      }
    };

    const drawAt = (evalT: number, notifyUi: boolean) => {
      const rect = container.getBoundingClientRect();
      const w = Math.max(180, Math.round(rect.width));
      const h = Math.max(180, Math.round(rect.height));
      const effectiveInspection = propsRef.current.inspectionCamera ?? freezeInspectionOverride;
      const frame = applyTimelineAt(evalT, true, effectiveInspection);
      renderWithActiveLook(w, h, frame.backdropHex);
      applySuspenseOverlayDom(frame, Boolean(effectiveInspection));
      applySubtitleOverlayDom(frame, w, h, Boolean(effectiveInspection));
      if (notifyUi) {
        propsRef.current.onStateSnapshot?.(frame);
      }
    };

    const requestRender = () => {
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame(() => {
        renderDirty = false;
        drawAt(propsRef.current.isPlaying ? playbackT : propsRef.current.t, true);
        const done = () => {
          renderBusy = false;
          if (renderDirty) requestRender();
        };
        if (isSoftwareGl) afterDraw(done, false);
        else done();
      });
    };

    const stopPlay = () => {
      cancelAnimationFrame(playFrameId);
      clearTimeout(playFrameId);
      playFrameId = 0;
    };

    const playTick = () => {
      if (!propsRef.current.isPlaying) {
        stopPlay();
        lastTickMs = performance.now();
        return;
      }
      const now = performance.now();
      const dt = Math.min(0.1, Math.max(0.001, (now - lastTickMs) / 1000));
      lastTickMs = now;

      const customPkg = propsRef.current.activeBookPackage;
      const isDemo30s = !customPkg && propsRef.current.sequenceMode === 'demo_30s';
      const activeShots =
        propsRef.current.shots && propsRef.current.shots.length > 0
          ? propsRef.current.shots
          : propsRef.current.edition === 'classic'
          ? SHOTS
          : INTEGRAL_PDF_SHOTS;
      const editionDur =
        activeShots[activeShots.length - 1]?.tEnd ??
        (propsRef.current.edition === 'classic' ? TOTAL_DURATION : INTEGRAL_PDF_TOTAL_DURATION);
      const maxDuration = customPkg
        ? Math.max(1, customPkg.estimatedTotalDurationSec)
        : isDemo30s
        ? PROOF_SEQUENCE_DURATION
        : editionDur;
      const curBoundaryId = customPkg
        ? `scene_${getBookSceneAtTime(customPkg, playbackT).sceneIndex}`
        : (isDemo30s ? getProofBeatAtTime(playbackT) : getShotAtTime(playbackT, activeShots, editionDur)).id;
      const curBoundaryEnd = customPkg
        ? getBookSceneAtTime(customPkg, playbackT).tEnd
        : (isDemo30s ? getProofBeatAtTime(playbackT) : getShotAtTime(playbackT, activeShots, editionDur)).tEnd;
      const candidateT = playbackT + dt;
      const holdForVoice =
        !customPkg &&
        !isDemo30s &&
        candidateT >= curBoundaryEnd - 0.04 &&
        propsRef.current.canAdvancePastShotEnd?.(curBoundaryId) === false;

      if (holdForVoice) {
        playbackT = Math.max(playbackT, curBoundaryEnd - 0.04);
      } else if (candidateT >= maxDuration) {
        playbackT = maxDuration;
        lastUiNotifyMs = now;
        lastEmittedTRef.current = maxDuration;
        propsRef.current.onFrameAdvance?.(maxDuration);
        drawAt(maxDuration, true);
        stopPlay();
        propsRef.current.onPlaybackComplete?.();
        return;
      } else {
        playbackT = candidateT;
      }

      const nextBoundaryId = customPkg
        ? `scene_${getBookSceneAtTime(customPkg, playbackT).sceneIndex}`
        : (isDemo30s ? getProofBeatAtTime(playbackT) : getShotAtTime(playbackT, activeShots, editionDur)).id;
      const boundaryChanged = nextBoundaryId !== curBoundaryId;
      const shouldNotify = boundaryChanged || now - lastUiNotifyMs >= 95;
      if (shouldNotify) {
        lastUiNotifyMs = now;
        lastEmittedTRef.current = playbackT;
        propsRef.current.onFrameAdvance?.(playbackT);
      }
      drawAt(playbackT, shouldNotify);

      if (isSoftwareGl) {
        afterDraw(playTick, true);
      } else {
        playFrameId = requestAnimationFrame(playTick);
      }
    };

    const exportCanvas = document.createElement('canvas');
    const captureFrameAt = (
      capT: number,
      width: number,
      height: number,
      includeSubtitles: boolean,
      includeCredits: boolean,
      sequenceModeOverride?: SequenceMode
    ): string | null => {
      const frame = applyTimelineAt(capT, true, null, sequenceModeOverride, false);
      const maxGlDim = isSoftwareGl ? Math.min(960, Math.max(width, height)) : Math.max(width, height);
      const scaleRatio = Math.min(1, maxGlDim / Math.max(1, Math.max(width, height)));
      const renderW = Math.max(160, Math.round((width * scaleRatio) / 2) * 2);
      const renderH = Math.max(120, Math.round((height * scaleRatio) / 2) * 2);
      const hitchCap = isHitchcockProfile(propsRef.current.profileId);
      const prevEnv = scene.environment;
      const prevHemiInt = hemi.intensity;
      if (isSoftwareGl && prevEnv && !hitchCap) {
        scene.environment = null;
        hemi.intensity = prevHemiInt * 1.42;
      }
      renderWithActiveLook(renderW, renderH, frame.backdropHex, true);
      if (isSoftwareGl && prevEnv && !hitchCap) {
        scene.environment = prevEnv;
        hemi.intensity = prevHemiInt;
      }

      const outW = width;
      const outH = height;
      if (exportCanvas.width !== outW || exportCanvas.height !== outH) {
        exportCanvas.width = outW;
        exportCanvas.height = outH;
      }
      const ctx = exportCanvas.getContext('2d');
      if (!ctx) return null;

      ctx.fillStyle = frame.backdropHex;
      ctx.fillRect(0, 0, outW, outH);
      ctx.drawImage(canvas, 0, 0, outW, outH);

      if (frame.fadeOpacity > 0.005) {
        const op = Math.min(1, Math.max(0, frame.fadeOpacity));
        if (
          frame.fadeStyle === 'iris_to_black' &&
          frame.fadeIrisRadius !== undefined &&
          frame.fadeIrisRadius < 1.38
        ) {
          const halfDiag = Math.hypot(outW * 0.5, outH * 0.5);
          const rOuter = Math.max(12, frame.fadeIrisRadius * halfDiag * 1.04);
          const rInner = Math.max(0, rOuter * 0.44);
          const centerAlpha = Math.min(1, op * 0.52 + (op > 0.72 ? ((op - 0.72) / 0.28) * 0.48 : 0));
          const midAlpha = Math.min(1, centerAlpha + 0.36);
          const grad = ctx.createRadialGradient(
            outW * 0.5,
            outH * 0.48,
            rInner,
            outW * 0.5,
            outH * 0.48,
            rOuter
          );
          grad.addColorStop(0, `rgba(7, 8, 10, ${centerAlpha.toFixed(3)})`);
          grad.addColorStop(0.68, `rgba(7, 8, 10, ${midAlpha.toFixed(3)})`);
          grad.addColorStop(1, 'rgba(7, 8, 10, 1)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, outW, outH);
        } else {
          ctx.fillStyle = `rgba(7, 8, 10, ${op.toFixed(3)})`;
          ctx.fillRect(0, 0, outW, outH);
        }
      }

      const wrapCanvasText = (text: string, maxWidth: number, maxLines: number): string[] => {
        const words = text.trim().split(/\s+/).filter(Boolean);
        const lines: string[] = [];
        let cur = '';
        for (const w of words) {
          const cand = cur ? `${cur} ${w}` : w;
          if (ctx.measureText(cand).width <= maxWidth) {
            cur = cand;
          } else {
            if (cur) lines.push(cur);
            cur = w;
            if (lines.length >= maxLines - 1) break;
          }
        }
        if (cur && lines.length < maxLines) {
          const consumedCount = lines.join(' ').split(/\s+/).filter(Boolean).length;
          const remaining = words.slice(consumedCount).join(' ');
          lines.push(remaining.length > cur.length ? remaining : cur);
        }
        if (lines.length === maxLines && ctx.measureText(lines[maxLines - 1]).width > maxWidth) {
          let trimmed = lines[maxLines - 1];
          while (trimmed.length > 4 && ctx.measureText(`${trimmed}…`).width > maxWidth) {
            trimmed = trimmed.slice(0, -1).trimEnd();
          }
          lines[maxLines - 1] = `${trimmed}…`;
        }
        return lines;
      };

      const minDim = Math.min(outW, outH);
      const isVerticalOut = outH > outW * 1.1;

      if (includeCredits && capT < 2.2) {
        const creditTitle = propsRef.current.activeBookPackage?.title ?? 'El gato negro';
        const creditSub = propsRef.current.activeBookPackage
          ? `${propsRef.current.activeBookPackage.author} · Fábrica Cinematográfica Literaria 3D`
          : 'Edgar Allan Poe · Adaptación íntegra en Estudio Diorama';
        ctx.fillStyle = 'rgba(14, 15, 18, 0.72)';
        ctx.fillRect(0, 0, outW, outH);
        ctx.fillStyle = '#ECE8DF';
        ctx.textAlign = 'center';
        const titleSize = Math.max(24, Math.round(minDim * (isVerticalOut ? 0.088 : 0.082)));
        ctx.font = `600 ${titleSize}px "Cormorant Garamond", Georgia, serif`;
        const titleLines = wrapCanvasText(creditTitle, outW * 0.86, 2);
        titleLines.forEach((ln, idx) => {
          ctx.fillText(ln, outW / 2, outH * 0.44 + idx * (titleSize * 1.15));
        });
        const subSize = Math.max(14, Math.round(minDim * (isVerticalOut ? 0.036 : 0.038)));
        ctx.font = `400 ${subSize}px "Plus Jakarta Sans", sans-serif`;
        ctx.fillStyle = '#C9C0B1';
        const subLines = wrapCanvasText(creditSub, outW * 0.84, 2);
        subLines.forEach((ln, idx) => {
          ctx.fillText(ln, outW / 2, outH * 0.54 + idx * (subSize * 1.3));
        });
      }

      if (includeSubtitles) {
        renderSubtitlesOnCanvas({
          ctx,
          width: outW,
          height: outH,
          spokenText: frame.shot.spokenText,
          speaker: frame.shot.speaker,
          chapterTitle: frame.shot.chapterTitle,
          shotProgress: frame.shotProgress,
        });
      }

      return exportCanvas.toDataURL('image/jpeg', isSoftwareGl ? 0.82 : 0.88);
    };

    const inspectionCanvas = document.createElement('canvas');
    const captureInspectionAngle = (
      preset: InspectionCameraId,
      mode: DioramaVersionMode = propsRef.current.versionMode,
      width = 960,
      height = 540
    ): { dataUrl: string; technical: TechnicalInspectionReport } | null => {
      const prevMode = activeVersion;
      if (mode !== activeVersion) {
        buildSceneForLookAndVersion(activeLook, mode);
      }
      const evalT = propsRef.current.isPlaying ? playbackT : propsRef.current.t;
      const frame = applyTimelineAt(evalT, true, preset);
      renderWithActiveLook(width, height, frame.backdropHex);
      const technical = runTechnicalSceneInspection(scene, camera, frame, mode);

      if (inspectionCanvas.width !== width || inspectionCanvas.height !== height) {
        inspectionCanvas.width = width;
        inspectionCanvas.height = height;
      }
      const ctx = inspectionCanvas.getContext('2d');
      let dataUrl = '';
      if (ctx) {
        ctx.fillStyle = frame.backdropHex;
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(canvas, 0, 0, width, height);
        dataUrl = inspectionCanvas.toDataURL('image/png');
      }

      if (prevMode !== activeVersion) {
        buildSceneForLookAndVersion(activeLook, prevMode);
      }
      requestRender();
      return dataUrl ? { dataUrl, technical } : null;
    };

    const captureAbComparisonPack = (width = 640, height = 360): AbComparisonCaptureItem[] | null => {
      const prevMode = activeVersion;
      const evalT = propsRef.current.isPlaying ? playbackT : propsRef.current.t;
      if (inspectionCanvas.width !== width || inspectionCanvas.height !== height) {
        inspectionCanvas.width = width;
        inspectionCanvas.height = height;
      }
      const ctx = inspectionCanvas.getContext('2d');
      if (!ctx) return null;

      const renderCurrentPreset = (preset: InspectionCameraId, mode: DioramaVersionMode) => {
        const frame = applyTimelineAt(evalT, true, preset);
        renderWithActiveLook(width, height, frame.backdropHex);
        const technical = runTechnicalSceneInspection(scene, camera, frame, mode);
        ctx.fillStyle = frame.backdropHex;
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(canvas, 0, 0, width, height);
        return { dataUrl: inspectionCanvas.toDataURL('image/png'), technical };
      };

      const classicCaps: Record<string, { dataUrl: string; technical: TechnicalInspectionReport }> = {};
      buildSceneForLookAndVersion(activeLook, 'classic');
      for (const preset of INSPECTION_CAMERA_PRESETS) {
        classicCaps[preset.id] = renderCurrentPreset(preset.id, 'classic');
      }

      const reconCaps: Record<string, { dataUrl: string; technical: TechnicalInspectionReport }> = {};
      buildSceneForLookAndVersion(activeLook, 'reconstructed');
      for (const preset of INSPECTION_CAMERA_PRESETS) {
        reconCaps[preset.id] = renderCurrentPreset(preset.id, 'reconstructed');
      }

      if (prevMode !== activeVersion) {
        buildSceneForLookAndVersion(activeLook, prevMode);
      }
      applyTimelineAt(evalT, true, propsRef.current.inspectionCamera ?? freezeInspectionOverride);
      requestRender();

      return INSPECTION_CAMERA_PRESETS.map((preset) => ({
        id: preset.id,
        label: preset.label,
        classicUrl: classicCaps[preset.id].dataUrl,
        reconstructedUrl: reconCaps[preset.id].dataUrl,
        classicTech: classicCaps[preset.id].technical,
        reconstructedTech: reconCaps[preset.id].technical,
      }));
    };

    const runTechnicalInspection = (
      mode: DioramaVersionMode = propsRef.current.versionMode
    ): TechnicalInspectionReport | null => {
      const prevMode = activeVersion;
      if (mode !== activeVersion) {
        buildSceneForLookAndVersion(activeLook, mode);
      }
      const evalT = propsRef.current.isPlaying ? playbackT : propsRef.current.t;
      const frame = applyTimelineAt(evalT, true, propsRef.current.inspectionCamera);
      const technical = runTechnicalSceneInspection(scene, camera, frame, mode);
      if (prevMode !== activeVersion) {
        buildSceneForLookAndVersion(activeLook, prevMode);
        applyTimelineAt(evalT, true, propsRef.current.inspectionCamera);
      }
      return technical;
    };

    const captureDirectorBeforeAfterPack = (width = 640, height = 360): DirectorBeforeAfterItem[] | null => {
      const prevT = propsRef.current.isPlaying ? playbackT : propsRef.current.t;
      if (inspectionCanvas.width !== width || inspectionCanvas.height !== height) {
        inspectionCanvas.width = width;
        inspectionCanvas.height = height;
      }
      const ctx = inspectionCanvas.getContext('2d');
      if (!ctx) return null;

      const keyframes: Array<{
        id: string;
        label: string;
        t: number;
        beforeLabel: string;
        afterLabel: string;
      }> = [
        {
          id: 'ba_pg',
          label: '1 · Establecimiento del Salón',
          t: 1.6,
          beforeLabel: 'Antes · Cámara fija al pecho y poses rígidas',
          afterLabel: 'Después · PG espacial + acting conversacional',
        },
        {
          id: 'ba_ots',
          label: '2 · Diálogo Sobre el Hombro (OTS)',
          t: 7.3,
          beforeLabel: 'Antes · Órbita sin intención ni eje de miradas',
          afterLabel: 'Después · OTS + mirada y reacción interlocutor',
        },
        {
          id: 'ba_dollyzoom',
          label: '3 · PP Narrador + Dolly Zoom',
          t: 15.2,
          beforeLabel: 'Antes · Sin expresión facial ni gesticulación',
          afterLabel: 'Después · PP ira + cejas/mandíbula + vértigo FOV',
        },
        {
          id: 'ba_rack',
          label: '4 · Plano Detalle + Rack Focus',
          t: 25.2,
          beforeLabel: 'Antes · Plano medio genérico sin enfoque',
          afterLabel: 'Después · PD Pluto -> Narrador + Bokeh DOF',
        },
      ];

      const renderPairFrame = (sampleT: number, seqMode: 'proof_before' | 'demo_30s') => {
        const frame = applyTimelineAt(sampleT, true, null, seqMode);
        renderWithActiveLook(width, height, frame.backdropHex, true);
        ctx.fillStyle = frame.backdropHex;
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(canvas, 0, 0, width, height);
        return inspectionCanvas.toDataURL('image/png');
      };

      const items: DirectorBeforeAfterItem[] = keyframes.map((kf) => ({
        id: kf.id,
        label: kf.label,
        t: kf.t,
        beforeLabel: kf.beforeLabel,
        afterLabel: kf.afterLabel,
        beforeUrl: renderPairFrame(kf.t, 'proof_before'),
        afterUrl: renderPairFrame(kf.t, 'demo_30s'),
      }));

      applyTimelineAt(prevT, true, propsRef.current.inspectionCamera ?? freezeInspectionOverride);
      requestRender();
      return items;
    };

    stageApiRef.current = {
      resetOrbit: () => {
        freezeInspectionOverride = null;
        dualCam.setMode('director', false);
        requestRender();
      },
      captureFrameAt,
      captureInspectionAngle,
      captureAbComparisonPack,
      captureDirectorBeforeAfterPack,
      runTechnicalInspection,
      getActorCapabilities: () => Object.values(actorEngines).map((e) => e.capabilities),
      getCanvas: () => canvas,
      syncCameraMode: (mode: 'director' | 'orbit') => {
        dualCam.setMode(mode, mode === 'orbit');
        requestRender();
      },
      requestRender,
      rebuildLookAndVersion: (nextLook: LookPreset, nextMode: DioramaVersionMode) => {
        if (nextLook !== activeLook || nextMode !== activeVersion) {
          buildSceneForLookAndVersion(nextLook, nextMode);
          requestRender();
        }
      },
      rebuildBookWorld: (pkg: LiteraryProductionPackage | null) => {
        const nextId = pkg?.bookId ?? null;
        if (nextId !== activeBookId) {
          if (bookWorldCtrl) {
            worldRoot.remove(bookWorldCtrl.root);
            bookWorldCtrl.dispose();
            bookWorldCtrl = null;
          }
          if (pkg && currentBookMats) {
            bookWorldCtrl = buildWorldForBookPackage(pkg, currentBookMats);
            worldRoot.add(bookWorldCtrl.root);
          }
          activeBookId = nextId;
          requestRender();
        }
      },
      syncTime: (nextT: number) => {
        playbackT = nextT;
      },
      startPlay: () => {
        stopPlay();
        playbackT = propsRef.current.t;
        lastTickMs = performance.now();
        lastUiNotifyMs = 0;
        playTick();
      },
      stopPlay,
    };

    (window as unknown as { __diorama?: unknown; __dioramaReady?: boolean }).__diorama = {
      THREE,
      scene,
      camera: dualCam.cinemaCamera,
      inspectionCamera: dualCam.inspectionCamera,
      dualCam,
      loop: TOTAL_DURATION,
      freeze(freezeT: number, presetOverride?: InspectionCameraId | null, seqOverride?: SequenceMode) {
        playbackT = freezeT;
        lastEmittedTRef.current = freezeT;
        propsRef.current.t = freezeT;
        freezeInspectionOverride = presetOverride ?? null;
        const activeInspection = propsRef.current.inspectionCamera ?? freezeInspectionOverride;
        const frame = applyTimelineAt(
          freezeT,
          true,
          activeInspection,
          seqOverride
        );
        const rect = container.getBoundingClientRect();
        const fw = Math.max(180, Math.round(rect.width));
        const fh = Math.max(180, Math.round(rect.height));
        renderWithActiveLook(fw, fh, frame.backdropHex, Boolean(seqOverride));
        applySuspenseOverlayDom(frame, Boolean(activeInspection));
        applySubtitleOverlayDom(frame, fw, fh, Boolean(activeInspection));
        propsRef.current.onFrameAdvance?.(freezeT);
        propsRef.current.onStateSnapshot?.(frame);
        return frame;
      },
      captureInspectionAngle,
      captureAbComparisonPack,
      captureDirectorBeforeAfterPack,
      runTechnicalInspection,
      getActorCapabilities: () => Object.values(actorEngines).map((e) => e.capabilities),
      getLastDirectorSnapshot: () => lastDirectorSnap,
      preloadCc0: preloadAllCc0Assets,
      getCurrentState: () => lastEvalFrame,
    };
    (window as unknown as { __dioramaReady?: boolean }).__dioramaReady = true;

    const ro = new ResizeObserver(() => requestRender());
    ro.observe(container);

    void preloadAllCc0Assets().then(() => stageApiRef.current?.requestRender());
    requestRender();

    return () => {
      stopPlay();
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      ro.disconnect();
      dualCam.inspectionControls.removeEventListener('controlstart', handleInspectionControlStart);
      dualCam.inspectionControls.removeEventListener('update', handleInspectionUpdate);
      dualCam.dispose();
      activePost?.dispose();
      activeCinematic?.dispose();
      activeToon?.dispose();
      activePixelStroke?.dispose();
      activeTextures?.dispose();
      scene.remove(hitchSpotLight, hitchSpotLight.target);
      hitchSpotLight.dispose();
      disposeGroup(worldRoot);
      envTex.dispose();
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      canvas.removeEventListener('webglcontextrestored', handleContextRestored);
      renderer.dispose();
      if (canvas.parentElement === container) container.removeChild(canvas);
    };
  }, []);

  useEffect(() => {
    stageApiRef.current?.rebuildLookAndVersion(lookPreset, versionMode);
  }, [lookPreset, versionMode]);

  useEffect(() => {
    stageApiRef.current?.syncCameraMode(cameraMode);
  }, [cameraMode]);

  useEffect(() => {
    if (Math.abs(t - lastEmittedTRef.current) > 0.001) {
      stageApiRef.current?.syncTime(t);
      lastEmittedTRef.current = t;
    }
  }, [t]);

  useEffect(() => {
    stageApiRef.current?.rebuildBookWorld(activeBookPackage ?? null);
  }, [activeBookPackage]);

  useEffect(() => {
    if (!isPlaying) {
      stageApiRef.current?.requestRender();
    }
  }, [
    t,
    profileId,
    audienceMode,
    cameraMode,
    lookPreset,
    versionMode,
    edition,
    shots,
    inspectionCamera,
    visualTuning,
    sequenceMode,
    photographyProfile,
    hitchcockFocusMode,
    hitchcockFilmLook,
    customBeats,
    activeBookPackage,
    isPlaying,
    aspectRatio,
    includeSubtitles,
  ]);

  useEffect(() => {
    if (isPlaying) {
      stageApiRef.current?.startPlay();
    } else {
      stageApiRef.current?.stopPlay();
    }
  }, [isPlaying]);

  const frameStyle =
    aspectRatio === '9:16'
      ? 'aspect-[9/16] h-[64vh] min-h-[420px] max-h-[680px] mx-auto'
      : aspectRatio === '1:1'
      ? 'aspect-square h-[58vh] min-h-[380px] mx-auto'
      : 'aspect-video w-full max-w-[1060px] max-h-[58vh] mx-auto';

  return (
    <div className="relative w-full flex items-center justify-center bg-[#0C0D10] rounded-lg border border-[#2A2D35] overflow-hidden">
      <div
        data-testid="diorama-aspect-frame"
        data-aspect-ratio={aspectRatio}
        className={`relative ${frameStyle} bg-[#14171d] overflow-hidden`}
      >
        <div
          ref={mountRef}
          data-testid="diorama-webgl-mount"
          className="w-full h-full"
        />
        <div
          ref={subtitleOverlayRef}
          data-testid="vertical-subtitle-overlay"
          data-subtitle-visible="false"
          data-subtitle-anchor="TOP_CENTER"
          style={{ display: 'none', paintOrder: 'stroke fill' }}
          className="pointer-events-none absolute z-10 -translate-x-1/2 flex-col items-center text-center select-none"
        >
          <span className="w-full whitespace-nowrap" />
          <span className="w-full whitespace-nowrap" />
        </div>
        <div
          ref={fadeOverlayRef}
          data-testid="suspense-fade-overlay"
          data-transition-style="none"
          data-fade-opacity="0"
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-20 opacity-0 bg-[#07080a]"
        />
      </div>
      {webglError && (
        <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#121316]/95 p-6 text-center">
          <p className="text-sm text-[#ECE8DF]">{webglError}</p>
        </div>
      )}
    </div>
  );
});
