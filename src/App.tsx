/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Download,
  Film,
  Mic,
  MicOff,
  Pause,
  Play,
  RotateCcw,
  Square,
  Video,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { DioramaStage, type DioramaStageHandle } from './components/DioramaStage';
import { LiteraryBiblesPanel } from './components/LiteraryBiblesPanel';
import { ShotBreakdownPanel } from './components/ShotBreakdownPanel';
import { DirectorAudioPanel } from './components/DirectorAudioPanel';
import { ExportQaPanel } from './components/ExportQaPanel';
import {
  AUDIENCE_CALIBRATION,
  type AudienceMode,
  DIRECTING_PROFILES,
  type LookPreset,
  type SetId,
  SHOTS,
  type ShotSpec,
  TOTAL_DURATION,
} from './studio/productionData';
import {
  type ElGatoNegroEdition,
  INTEGRAL_PDF_SHOTS,
  INTEGRAL_PDF_TOTAL_DURATION,
} from './studio/elGatoNegroPdfEdition';
import {
  getTotalShotsDuration,
  retimeShotsToRespectNarrations,
} from './studio/narrationTiming';
import { getShotAtTime, type SequenceMode } from './studio/timeline';
import {
  DEFAULT_AUDIO_MIX,
  type FoleyCueKind,
  StudioAudioEngine,
  type AudioMixSettings,
} from './studio/audioEngine';
import type { GeminiQuotaScope } from './studio/voiceCacheKey';
import type { DioramaVersionMode } from './diorama/setsAndProps';
import {
  DEFAULT_VISUAL_TUNING,
  INSPECTION_CAMERA_PRESETS,
  type InspectionCameraId,
  type VisualTuningOverrides,
} from './diorama/visualAuditor';
import {
  applyAiDirectorPlanToBeats,
  buildAllDirectedBeats,
  type DirectorPlanPayload,
} from './cinema/directorEngine';
import {
  type HitchcockFilmLook,
  type HitchcockFocusMode,
  type HitchcockTakeRecord,
  isHitchcockProfile,
} from './cinema/hitchcockDirector';
import {
  getProofBeatAtTime,
  PROOF_BEATS,
  PROOF_SEQUENCE_DURATION,
} from './cinema/proofSequence';
import type {
  DirectedBeat,
  DirectorExecutionSnapshot,
  ModelCapabilityReport,
  PhotographyProfileId,
} from './cinema/types';
import type { LiteraryProductionPackage } from './factory/types';
import { getBookSceneAtTime } from './factory/worldGenerator';

type StudioTab = 'stage' | 'bibles' | 'shots' | 'director' | 'export';

const ROMAN_NUMERALS = ['I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI', 'XII'];

function formatClock(sec: number): string {
  const clamped = Math.max(0, sec);
  const m = Math.floor(clamped / 60);
  const s = clamped - m * 60;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
}

export default function App() {
  const stageRef = useRef<DioramaStageHandle | null>(null);
  const audioRef = useRef<StudioAudioEngine | null>(null);

  const [activeTab, setActiveTab] = useState<StudioTab>('stage');
  const [currentTime, setCurrentTime] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    return new URLSearchParams(window.location.search).get('autostart') === '1';
  });
  const [lookPreset, setLookPreset] = useState<LookPreset>('cinematic');
  const [edition, setEdition] = useState<ElGatoNegroEdition>('classic');
  const [versionMode, setVersionMode] = useState<DioramaVersionMode>('reconstructed');
  const [inspectionCamera, setInspectionCamera] = useState<InspectionCameraId | null>(null);
  const [visualTuning, setVisualTuning] = useState<VisualTuningOverrides>(DEFAULT_VISUAL_TUNING);
  const [profileId, setProfileId] = useState<string>(DIRECTING_PROFILES[0].id);
  const [audienceMode, setAudienceMode] = useState<AudienceMode>('adulto');
  const [cameraMode, setCameraMode] = useState<'director' | 'orbit'>('director');
  const [aspectRatio, setAspectRatio] = useState<'16:9' | '9:16' | '1:1'>('16:9');
  const [includeSubtitles, setIncludeSubtitles] = useState<boolean>(true);
  const [sequenceMode, setSequenceMode] = useState<SequenceMode>(() => {
    if (typeof window === 'undefined') return 'full_story';
    return new URLSearchParams(window.location.search).get('demo') === '1' ? 'demo_30s' : 'full_story';
  });
  const [photographyProfile, setPhotographyProfile] = useState<PhotographyProfileId | 'auto'>('auto');
  const [hitchcockFocusMode, setHitchcockFocusMode] = useState<HitchcockFocusMode>('auto');
  const [hitchcockFilmLook, setHitchcockFilmLook] = useState<HitchcockFilmLook>('noir_bw');
  const [hitchcockTakes, setHitchcockTakes] = useState<HitchcockTakeRecord[]>([]);
  const [isRecordingTake, setIsRecordingTake] = useState<boolean>(false);
  const [takeRecordStatus, setTakeRecordStatus] = useState<string | null>(null);
  const takeRecorderRef = useRef<MediaRecorder | null>(null);
  const takeChunksRef = useRef<Blob[]>([]);
  const takeStartMsRef = useRef<number>(0);
  const takeObjectUrlsRef = useRef<string[]>([]);
  const [customBeats, setCustomBeats] = useState<DirectedBeat[] | undefined>(undefined);
  const [activeBookPackage, setActiveBookPackage] = useState<LiteraryProductionPackage | null>(null);
  const [directorSnapshot, setDirectorSnapshot] = useState<DirectorExecutionSnapshot | null>(null);
  const [actorCapabilities, setActorCapabilities] = useState<ModelCapabilityReport[]>([]);
  const [aiPlanningBusy, setAiPlanningBusy] = useState<boolean>(false);
  const [aiPlanStatus, setAiPlanStatus] = useState<string | null>(null);
  const [aiPlanError, setAiPlanError] = useState<string | null>(null);

  const [audioMix, setAudioMix] = useState<AudioMixSettings>(DEFAULT_AUDIO_MIX);
  const [audioSuspended, setAudioSuspended] = useState<boolean>(false);
  const [savedVoiceCount, setSavedVoiceCount] = useState<number>(0);
  const [geminiTtsAvailable, setGeminiTtsAvailable] = useState<boolean | null>(null);
  const [ttsQuotaExhausted, setTtsQuotaExhausted] = useState<boolean>(false);
  const [quotaCooldownUntilMs, setQuotaCooldownUntilMs] = useState<number>(0);
  const [quotaScope, setQuotaScope] = useState<GeminiQuotaScope>('unknown');
  const [voiceBatchState, setVoiceBatchState] = useState<{
    recording: boolean;
    progress: number;
    status: string;
    error: string | null;
    autoResumeEnabled: boolean;
  }>({
    recording: false,
    progress: 0,
    status: '',
    error: null,
    autoResumeEnabled: true,
  });

  const [measuredVoiceDurations, setMeasuredVoiceDurations] = useState<Record<string, number>>({});

  const baseEditionShots = useMemo(
    () => (edition === 'classic' ? SHOTS : INTEGRAL_PDF_SHOTS),
    [edition]
  );
  const activeFlagshipShots = useMemo(
    () =>
      retimeShotsToRespectNarrations(baseEditionShots, measuredVoiceDurations, {
        minShotSec: edition === 'classic' ? 9.0 : 8.5,
      }),
    [baseEditionShots, measuredVoiceDurations, edition]
  );
  const activeFlagshipDuration = useMemo(
    () =>
      getTotalShotsDuration(activeFlagshipShots) ||
      (edition === 'classic' ? TOTAL_DURATION : INTEGRAL_PDF_TOTAL_DURATION),
    [activeFlagshipShots, edition]
  );

  const activeDuration = activeBookPackage
    ? Math.max(1, activeBookPackage.estimatedTotalDurationSec)
    : sequenceMode === 'demo_30s'
    ? PROOF_SEQUENCE_DURATION
    : activeFlagshipDuration;
  const activeBookScene = useMemo(
    () => (activeBookPackage ? getBookSceneAtTime(activeBookPackage, currentTime) : null),
    [activeBookPackage, currentTime]
  );
  const currentShot = useMemo(
    () => getShotAtTime(currentTime, activeFlagshipShots, activeFlagshipDuration),
    [currentTime, activeFlagshipShots, activeFlagshipDuration]
  );
  const currentProofBeat = useMemo(
    () => (sequenceMode === 'demo_30s' ? getProofBeatAtTime(currentTime) : null),
    [sequenceMode, currentTime]
  );
  const activeProofBeatIdx = useMemo(
    () => (currentProofBeat ? PROOF_BEATS.findIndex((b) => b.id === currentProofBeat.id) : -1),
    [currentProofBeat]
  );
  const currentProfile = useMemo(
    () => DIRECTING_PROFILES.find((p) => p.id === profileId) ?? DIRECTING_PROFILES[0],
    [profileId]
  );

  const chapterAnchors = useMemo(() => {
    if (activeBookPackage) {
      return Array.from(new Set(activeBookPackage.scenes.map((s) => s.chapterId))).map((chId) => {
        const first = activeBookPackage.scenes.find((s) => s.chapterId === chId)!;
        return {
          chapterId: chId,
          roman: ROMAN_NUMERALS[chId - 1] ?? String(chId),
          title: first.chapterTitle,
          tStart: first.tStart,
        };
      });
    }
    return Array.from(new Set(activeFlagshipShots.map((s) => s.chapterId))).map((chId) => {
      const first = activeFlagshipShots.find((s) => s.chapterId === chId)!;
      return {
        chapterId: chId,
        roman: ROMAN_NUMERALS[chId - 1] ?? String(chId),
        title: first.chapterTitle,
        tStart: first.tStart,
      };
    });
  }, [activeBookPackage, activeFlagshipShots]);

  useEffect(() => {
    const engine = new StudioAudioEngine();
    audioRef.current = engine;
    const syncVoiceMeta = () => {
      setSavedVoiceCount(engine.getSavedCount());
      setGeminiTtsAvailable(engine.isGeminiTtsAvailable());
      setTtsQuotaExhausted(engine.isQuotaExhausted());
      setQuotaCooldownUntilMs(engine.getQuotaCooldownUntilMs());
      setQuotaScope(engine.getQuotaScope());
      setVoiceBatchState(engine.getBatchState());
      const nextMeasured = engine.getMeasuredVoiceDurationsSec();
      setMeasuredVoiceDurations((prev) => {
        const prevKeys = Object.keys(prev);
        const nextKeys = Object.keys(nextMeasured);
        if (
          prevKeys.length === nextKeys.length &&
          nextKeys.every((k) => Math.abs((prev[k] ?? 0) - nextMeasured[k]) < 0.05)
        ) {
          return prev;
        }
        return nextMeasured;
      });
    };
    const unsubscribe = engine.subscribeVoiceCache(syncVoiceMeta);
    syncVoiceMeta();

    const onFirstGesture = () => {
      engine.unlockFromGesture();
      setAudioSuspended(engine.isAudioSuspended());
    };
    window.addEventListener('pointerdown', onFirstGesture, { passive: true });
    return () => {
      unsubscribe();
      window.removeEventListener('pointerdown', onFirstGesture);
      engine.dispose();
      audioRef.current = null;
      if (takeRecorderRef.current && takeRecorderRef.current.state !== 'inactive') {
        try {
          takeRecorderRef.current.stop();
        } catch {
          // ignore cleanup stop errors
        }
      }
      for (const u of takeObjectUrlsRef.current) {
        if (u.startsWith('blob:')) URL.revokeObjectURL(u);
      }
      takeObjectUrlsRef.current = [];
    };
  }, []);

  const prevShotsRef = useRef<{ edition: ElGatoNegroEdition; shots: ShotSpec[] }>({
    edition,
    shots: activeFlagshipShots,
  });
  useEffect(() => {
    const prev = prevShotsRef.current;
    prevShotsRef.current = { edition, shots: activeFlagshipShots };
    audioRef.current?.setActiveShots(activeFlagshipShots);
    // Keep same-shot relative time if cached WAV hydration extends earlier shots mid-playback
    if (
      prev.edition === edition &&
      prev.shots !== activeFlagshipShots &&
      !activeBookPackage &&
      sequenceMode === 'full_story' &&
      currentTime > 0
    ) {
      const oldShot = getShotAtTime(currentTime, prev.shots);
      const newShot = activeFlagshipShots.find((s) => s.id === oldShot.id);
      if (newShot && (Math.abs(newShot.tStart - oldShot.tStart) > 0.05 || Math.abs(newShot.tEnd - oldShot.tEnd) > 0.05)) {
        const oldDur = Math.max(0.01, oldShot.tEnd - oldShot.tStart);
        const newDur = Math.max(0.01, newShot.tEnd - newShot.tStart);
        const frac = Math.max(0, Math.min(1, (currentTime - oldShot.tStart) / oldDur));
        const alignedT = Number((newShot.tStart + frac * newDur).toFixed(3));
        setCurrentTime(alignedT);
      }
    }
  }, [activeFlagshipShots, edition, activeBookPackage, sequenceMode]);

  useEffect(() => {
    const effectiveMix =
      sequenceMode === 'demo_30s' || activeBookPackage
        ? { ...audioMix, narrationEnabled: false }
        : audioMix;
    audioRef.current?.syncPlayback(currentTime, isPlaying, effectiveMix);
    setAudioSuspended(Boolean(audioRef.current?.isAudioSuspended()));
  }, [currentTime, isPlaying, audioMix, sequenceMode, activeBookPackage, activeFlagshipShots]);

  const handleSelectEdition = useCallback((nextEdition: ElGatoNegroEdition) => {
    setIsPlaying(false);
    setActiveBookPackage(null);
    setCustomBeats(undefined);
    setEdition(nextEdition);
    setAspectRatio('16:9');
    setVersionMode('reconstructed');
    setSequenceMode('full_story');
    setCurrentTime(0);
    setInspectionCamera(null);
    setCameraMode('director');
  }, []);

  const handleSelectVerticalVersion = useCallback(() => {
    setIsPlaying(false);
    setActiveBookPackage(null);
    setCustomBeats(undefined);
    setAspectRatio('9:16');
    setVersionMode('reconstructed');
    setSequenceMode('full_story');
    setInspectionCamera(null);
    setCameraMode('director');
  }, []);

  const handleSelectSequenceMode = useCallback((nextMode: SequenceMode) => {
    setIsPlaying(false);
    setSequenceMode(nextMode);
    setCurrentTime(0);
    setInspectionCamera(null);
    setCameraMode('director');
  }, []);

  const handleTogglePlay = useCallback(() => {
    audioRef.current?.unlockFromGesture();
    setAudioSuspended(Boolean(audioRef.current?.isAudioSuspended()));
    setIsPlaying((prev) => {
      if (!prev && currentTime >= activeDuration - 0.25) {
        setCurrentTime(0);
      }
      return !prev;
    });
  }, [currentTime, activeDuration]);

  const handleSeek = useCallback(
    (nextT: number) => {
      audioRef.current?.unlockFromGesture();
      const clamped = Math.max(0, Math.min(activeDuration - 0.05, nextT));
      setCurrentTime(clamped);
    },
    [activeDuration]
  );

  const handleStepShot = useCallback(
    (delta: number) => {
      audioRef.current?.unlockFromGesture();
      if (activeBookPackage && activeBookScene) {
        const nextIdx = Math.max(
          0,
          Math.min(activeBookPackage.scenes.length - 1, activeBookScene.sceneIndex + delta)
        );
        setCurrentTime(activeBookPackage.scenes[nextIdx].tStart);
        return;
      }
      if (sequenceMode === 'demo_30s') {
        const nextIdx = Math.max(0, Math.min(PROOF_BEATS.length - 1, activeProofBeatIdx + delta));
        setCurrentTime(PROOF_BEATS[nextIdx].tStart);
        return;
      }
      const idx = activeFlagshipShots.findIndex((s) => s.id === currentShot.id);
      const nextIdx = Math.max(0, Math.min(activeFlagshipShots.length - 1, idx + delta));
      setCurrentTime(activeFlagshipShots[nextIdx].tStart);
    },
    [activeBookPackage, activeBookScene, sequenceMode, activeProofBeatIdx, currentShot.id, activeFlagshipShots]
  );

  const handleResetCamera = useCallback(() => {
    setInspectionCamera(null);
    setCameraMode('director');
    stageRef.current?.resetOrbit();
  }, []);

  // Keyboard shortcuts: Space for play/pause, R for camera reset
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') {
        e.preventDefault();
        handleTogglePlay();
      } else if (e.key === 'r' || e.key === 'R') {
        setCameraMode('director');
        stageRef.current?.resetOrbit();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleTogglePlay]);

  const handleSelectProfile = useCallback((nextProfileId: string) => {
    setProfileId(nextProfileId);
    const prof = DIRECTING_PROFILES.find((p) => p.id === nextProfileId);
    if (prof) setLookPreset(prof.preferredLook);
  }, []);

  const handleSelectShotFromPanel = useCallback((shot: ShotSpec) => {
    audioRef.current?.unlockFromGesture();
    setCurrentTime(shot.tStart);
    setCameraMode('director');
    setActiveTab('stage');
  }, []);

  const handleSeekFromBibles = useCallback((tStart: number) => {
    audioRef.current?.unlockFromGesture();
    setCurrentTime(tStart);
    setCameraMode('director');
    setActiveTab('stage');
  }, []);

  const handleTestFoley = useCallback(
    (kind: FoleyCueKind) => {
      const engine = audioRef.current;
      if (!engine) return;
      engine.unlockFromGesture();
      engine.applyMix(audioMix);
      engine.triggerFoleyPulse(kind);
    },
    [audioMix]
  );

  const handlePreviewAmbience = useCallback(
    (setId: SetId) => {
      const engine = audioRef.current;
      if (!engine) return;
      engine.unlockFromGesture();
      engine.applyMix(audioMix);
      engine.previewSetAmbience(setId);
    },
    [audioMix]
  );

  const handlePreviewVoice = useCallback((speaker: ShotSpec['speaker']) => {
    void audioRef.current?.previewVoice(speaker);
  }, []);

  const handleRunAiDirectorPlan = useCallback(async () => {
    if (aiPlanningBusy) return;
    setAiPlanningBusy(true);
    setAiPlanError(null);
    setAiPlanStatus(`Consultando Director Cinematográfico IA para ${currentShot.id}...`);
    try {
      const res = await fetch('/api/director/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          shotId: currentShot.id,
          shotTitle: currentShot.title,
          speaker: currentShot.speaker,
          spokenText: currentShot.spokenText,
          setId: currentShot.setId,
          lightingMood: currentShot.lightingMood,
          castActive: currentShot.castActive,
          preferredPhotographyProfile: photographyProfile,
        }),
      });
      const payload = (await res.json()) as DirectorPlanPayload & { error?: string };
      if (!res.ok) {
        throw new Error(payload.error || `HTTP ${res.status}`);
      }
      const baseBeats =
        customBeats && customBeats.length > 0
          ? customBeats
          : buildAllDirectedBeats(photographyProfile, undefined, activeFlagshipShots);
      const merged = applyAiDirectorPlanToBeats(currentShot.id, payload, baseBeats, activeFlagshipShots);
      setCustomBeats(merged);
      setAiPlanStatus(`Plan aplicado en ${currentShot.id}: ${payload.beats.length} planos (${payload.photographyProfile}). ${payload.sceneSummary}`);
    } catch (err) {
      setAiPlanError(err instanceof Error ? err.message : 'No se pudo obtener plan del Director IA.');
      setAiPlanStatus(null);
    } finally {
      setAiPlanningBusy(false);
    }
  }, [aiPlanningBusy, currentShot, photographyProfile, customBeats, activeFlagshipShots]);

  const hitchcockActive = isHitchcockProfile(profileId) && !activeBookPackage;

  const handleCaptureStillTake = useCallback(() => {
    const [capW, capH] =
      aspectRatio === '9:16' ? [720, 1280] : aspectRatio === '1:1' ? [1080, 1080] : [1280, 720];
    const snapUrl =
      stageRef.current?.captureFrameAt(currentTime, capW, capH, false, false, sequenceMode) ??
      stageRef.current?.getCanvas()?.toDataURL('image/png') ??
      null;
    if (!snapUrl) {
      setTakeRecordStatus('No se pudo capturar el fotograma del escenario.');
      return;
    }
    setHitchcockTakes((prev) => {
      const nextNum = prev.length + 1;
      const rec: HitchcockTakeRecord = {
        id: `take_still_${Date.now()}_${nextNum}`,
        takeNumber: nextNum,
        rollLabel: 'ROLLO H-1958',
        shotId: currentShot.id,
        beatTitle: directorSnapshot?.beat.scene.beatTitle ?? currentShot.title,
        shotType: directorSnapshot?.shotType ?? currentShot.shotSize,
        lensMm: directorSnapshot?.beat.camera.lensMm ?? 35,
        focusDistanceM: Number((directorSnapshot?.focusDistance ?? 2.4).toFixed(2)),
        focusMode: hitchcockFocusMode,
        durationSec: 0,
        createdAtIso: new Date().toISOString(),
        mimeType: 'image/jpeg',
        downloadUrl: snapUrl,
        kind: 'still',
      };
      setTakeRecordStatus(
        `Foto fija Toma ${String(nextNum).padStart(2, '0')} guardada (${rec.shotId.toUpperCase()} · ${rec.lensMm}mm).`
      );
      return [rec, ...prev];
    });
  }, [aspectRatio, currentTime, sequenceMode, currentShot, directorSnapshot, hitchcockFocusMode]);

  const handleToggleRecordTake = useCallback(() => {
    if (isRecordingTake && takeRecorderRef.current) {
      try {
        takeRecorderRef.current.stop();
      } catch {
        setIsRecordingTake(false);
      }
      return;
    }

    const canvas = stageRef.current?.getCanvas();
    const canStream =
      Boolean(canvas) &&
      typeof MediaRecorder !== 'undefined' &&
      typeof (canvas as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream ===
        'function';

    if (!canStream || !canvas) {
      handleCaptureStillTake();
      return;
    }

    const stream = (canvas as HTMLCanvasElement & { captureStream: (fps?: number) => MediaStream }).captureStream(24);
    const mimeCandidates = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm'];
    const mimeType =
      mimeCandidates.find((m) => typeof MediaRecorder.isTypeSupported === 'function' && MediaRecorder.isTypeSupported(m)) ??
      '';

    try {
      const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
      takeChunksRef.current = [];
      takeStartMsRef.current = performance.now();
      const capturedShotId = currentShot.id;
      const capturedBeatTitle = directorSnapshot?.beat.scene.beatTitle ?? currentShot.title;
      const capturedShotType = directorSnapshot?.shotType ?? currentShot.shotSize;
      const capturedLensMm = directorSnapshot?.beat.camera.lensMm ?? 35;
      const capturedFocusM = Number((directorSnapshot?.focusDistance ?? 2.4).toFixed(2));
      const capturedFocusMode = hitchcockFocusMode;

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) {
          takeChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = () => {
        setIsRecordingTake(false);
        const durSec = Math.max(0.2, (performance.now() - takeStartMsRef.current) / 1000);
        const outMime = recorder.mimeType || mimeType || 'video/webm';
        const blob = new Blob(takeChunksRef.current, { type: outMime });
        if (blob.size > 0) {
          const url = URL.createObjectURL(blob);
          takeObjectUrlsRef.current.push(url);
          setHitchcockTakes((prev) => {
            const nextNum = prev.length + 1;
            const rec: HitchcockTakeRecord = {
              id: `take_vid_${Date.now()}_${nextNum}`,
              takeNumber: nextNum,
              rollLabel: 'ROLLO H-1958',
              shotId: capturedShotId,
              beatTitle: capturedBeatTitle,
              shotType: capturedShotType,
              lensMm: capturedLensMm,
              focusDistanceM: capturedFocusM,
              focusMode: capturedFocusMode,
              durationSec: Number(durSec.toFixed(1)),
              createdAtIso: new Date().toISOString(),
              mimeType: outMime,
              downloadUrl: url,
              kind: 'video',
            };
            setTakeRecordStatus(
              `Grabación Toma ${String(nextNum).padStart(2, '0')} lista (${rec.durationSec}s · ${rec.lensMm}mm).`
            );
            return [rec, ...prev];
          });
        } else {
          handleCaptureStillTake();
        }
      };

      takeRecorderRef.current = recorder;
      recorder.start(250);
      setIsRecordingTake(true);
      setTakeRecordStatus(
        `¡Acción! Hitchcock rodando ${capturedShotId.toUpperCase()} (${capturedShotType} · ${capturedLensMm}mm)...`
      );
      if (!isPlaying) {
        audioRef.current?.unlockFromGesture();
        setIsPlaying(true);
      }
    } catch {
      handleCaptureStillTake();
    }
  }, [
    isRecordingTake,
    isPlaying,
    currentShot,
    directorSnapshot,
    hitchcockFocusMode,
    handleCaptureStillTake,
  ]);

  return (
    <div className="min-h-screen bg-[#121316] text-[#ECE8DF] flex flex-col">
      {/* Top Bar: 3 balanced zones (Wordmark — Navigation — Primary Actions) */}
      <header className="sticky top-0 z-30 border-b border-[#262930] bg-[#121316] px-4 lg:px-6 h-14 flex items-center justify-between gap-4">
        <div className="flex items-baseline gap-2.5 min-w-0 shrink-0">
          <span className="font-display text-xl font-semibold tracking-tight text-[#ECE8DF] whitespace-nowrap">
            Diorama
          </span>
          <span className="hidden sm:inline text-xs text-[#9E998F] whitespace-nowrap">
            {activeBookPackage
              ? `${activeBookPackage.title} · Fábrica Literaria 3D`
              : aspectRatio === '9:16'
              ? hitchcockActive
                ? `El gato negro · Versión Vertical 9:16 (${edition === 'integral_v2' ? '42p' : '24p'}) · Dir. Alfred Hitchcock`
                : `El gato negro · Versión Vertical 9:16 (${edition === 'integral_v2' ? 'Integral 42p' : 'Clásica 24p'})`
              : edition === 'integral_v2'
              ? hitchcockActive
                ? 'El gato negro · Nueva Integral PDF · Dir. Alfred Hitchcock'
                : 'El gato negro · Nueva Integral PDF (Motor Avanzado)'
              : hitchcockActive
              ? 'El gato negro · Versión Antigua (24p) · Dir. Alfred Hitchcock'
              : 'El gato negro · Versión Antigua (Clásica 24p)'}
          </span>
        </div>

        <nav aria-label="Secciones del estudio" className="flex items-center gap-1 overflow-x-auto no-scrollbar">
          {(
            [
              ['stage', 'Estudio 3D'],
              ['bibles', 'Fidelidad y Biblias'],
              ['shots', 'Plan de Rodaje'],
              ['director', 'Dirección y Sonido'],
              ['export', 'Exportar y QA'],
            ] as const
          ).map(([tabId, label]) => {
            const active = activeTab === tabId;
            return (
              <button
                key={tabId}
                type="button"
                onClick={() => setActiveTab(tabId)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-[#252830] text-[#FAF7F2]'
                    : 'text-[#A8A399] hover:text-[#ECE8DF] hover:bg-[#1B1D23]'
                }`}
              >
                {label}
              </button>
            );
          })}
        </nav>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleTogglePlay}
            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-semibold rounded-md bg-[#B84432] text-[#FAF7F2] hover:bg-[#a13a2a] transition-colors whitespace-nowrap shrink-0"
          >
            {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
            <span>{isPlaying ? 'Pausar' : 'Reproducir'}</span>
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('export')}
            className="hidden md:inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md border border-[#353944] text-[#ECE8DF] hover:border-[#B84432] transition-colors whitespace-nowrap shrink-0"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Exportar MP4</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 lg:px-6 py-4 space-y-4">
        {/* Keep DioramaStage mounted persistently so WebGL context & MP4 frame capture stay live across tabs */}
        <div
          className={
            activeTab === 'stage'
              ? 'space-y-3'
              : 'fixed -left-[9999px] top-0 w-[640px] h-[360px] pointer-events-none opacity-0 overflow-hidden'
          }
          aria-hidden={activeTab !== 'stage'}
        >
          {/* Active Shot Header Line (above viewport, never obstructing WebGL canvas) */}
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#A8A399]">
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
              {activeBookPackage && activeBookScene ? (
                <>
                  <span className="font-semibold text-[#ECE8DF]">{activeBookScene.chapterTitle}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    Escena {String(activeBookScene.sceneIndex + 1).padStart(2, '0')}/{activeBookPackage.scenes.length}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{activeBookScene.title}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular text-[#9E998F]">
                    Líneas {activeBookScene.lineRange[0]}–{activeBookScene.lineRange[1]}
                  </span>
                </>
              ) : sequenceMode === 'demo_30s' && currentProofBeat ? (
                <>
                  <span className="font-semibold text-[#ECE8DF]">Secuencia Demo Dirección (30s)</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    Toma {String(activeProofBeatIdx + 1).padStart(2, '0')}/{PROOF_BEATS.length}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{currentProofBeat.scene.beatTitle}</span>
                </>
              ) : (
                <>
                  <span className="font-semibold text-[#ECE8DF]">{currentShot.chapterTitle}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular">
                    Plano {String(currentShot.shotNumber).padStart(2, '0')}/{activeFlagshipShots.length}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{currentShot.title}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono-tabular text-[#9E998F]">
                    {edition === 'integral_v2' ? 'Párr.' : 'Líneas'} {currentShot.lineRange[0]}
                    {currentShot.lineRange[1] !== currentShot.lineRange[0] ? `–${currentShot.lineRange[1]}` : ''}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 text-xs">
              <div className="inline-flex rounded-md border border-[#2E323C] bg-[#181A1F] p-0.5">
                <button
                  type="button"
                  onClick={() => handleSelectEdition('integral_v2')}
                  className={`px-2.5 py-1 rounded text-xs transition-colors whitespace-nowrap ${
                    !activeBookPackage && sequenceMode === 'full_story' && edition === 'integral_v2' && aspectRatio !== '9:16'
                      ? 'bg-[#B84432] text-[#FAF7F2] font-semibold'
                      : 'text-[#9E998F] hover:text-[#ECE8DF]'
                  }`}
                >
                  Nueva Integral PDF ({INTEGRAL_PDF_SHOTS.length}p)
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectEdition('classic')}
                  className={`px-2.5 py-1 rounded text-xs transition-colors whitespace-nowrap ${
                    !activeBookPackage && sequenceMode === 'full_story' && edition === 'classic' && aspectRatio !== '9:16'
                      ? 'bg-[#252830] text-[#FAF7F2] font-medium'
                      : 'text-[#9E998F] hover:text-[#ECE8DF]'
                  }`}
                >
                  Versión Antigua (24p)
                </button>
                <button
                  type="button"
                  onClick={handleSelectVerticalVersion}
                  className={`px-2.5 py-1 rounded text-xs transition-colors whitespace-nowrap ${
                    !activeBookPackage && sequenceMode === 'full_story' && aspectRatio === '9:16'
                      ? 'bg-[#B84432] text-[#FAF7F2] font-semibold'
                      : 'text-[#9E998F] hover:text-[#ECE8DF]'
                  }`}
                >
                  Versión Vertical (9:16)
                </button>
                <button
                  type="button"
                  onClick={() => handleSelectSequenceMode('demo_30s')}
                  className={`px-2.5 py-1 rounded text-xs transition-colors whitespace-nowrap ${
                    !activeBookPackage && sequenceMode === 'demo_30s'
                      ? 'bg-[#252830] text-[#FAF7F2] font-medium'
                      : 'text-[#9E998F] hover:text-[#ECE8DF]'
                  }`}
                >
                  Demo Dirección (30s)
                </button>
              </div>
              <span className="hidden xl:inline text-[#9E998F]">
                {currentProfile.name} · {AUDIENCE_CALIBRATION[audienceMode].label}
              </span>
            </div>
          </div>

          <DioramaStage
            ref={stageRef}
            t={currentTime}
            isPlaying={isPlaying}
            lookPreset={lookPreset}
            profileId={profileId}
            audienceMode={audienceMode}
            cameraMode={cameraMode}
            aspectRatio={aspectRatio}
            versionMode={versionMode}
            edition={edition}
            shots={activeFlagshipShots}
            inspectionCamera={inspectionCamera}
            visualTuning={visualTuning}
            sequenceMode={sequenceMode}
            photographyProfile={photographyProfile}
            hitchcockFocusMode={hitchcockFocusMode}
            hitchcockFilmLook={hitchcockFilmLook}
            includeSubtitles={includeSubtitles}
            customBeats={customBeats}
            activeBookPackage={activeBookPackage}
            onFrameAdvance={setCurrentTime}
            onDirectorSnapshot={setDirectorSnapshot}
            onActorCapabilities={setActorCapabilities}
            onUserOrbit={() => {
              setInspectionCamera(null);
              setCameraMode('orbit');
            }}
            canAdvancePastShotEnd={(shotId) =>
              activeBookPackage || sequenceMode === 'demo_30s'
                ? true
                : !(audioRef.current?.isVoiceBusyForShot(shotId) ?? false)
            }
            onPlaybackComplete={() => setIsPlaying(false)}
          />

          {/* Synchronized Literary Subtitle Bar (below 3D viewport) */}
          <div className="rounded-lg border border-[#262930] bg-[#181A1F] px-4 py-3 flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-0.5 flex-1">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-[#E07A5F]">
                  {activeBookPackage && activeBookScene
                    ? activeBookScene.speaker
                    : sequenceMode === 'demo_30s' && currentProofBeat
                    ? currentProofBeat.scene.activeSpeaker === 'wife'
                      ? 'Esposa'
                      : 'Narrador'
                    : currentShot.speaker}
                </span>
                <span className="text-[#6E6A63]" aria-hidden="true">
                  ·
                </span>
                <span className="text-[#9E998F] font-mono-tabular">
                  {directorSnapshot
                    ? `${directorSnapshot.shotType} · ${directorSnapshot.movement} · ${directorSnapshot.photographyProfile}`
                    : `${currentShot.shotSize} · ${currentShot.cameraMove.replace('_', ' ')}`}
                </span>
                {directorSnapshot?.choreographyStage && (
                  <>
                    <span className="text-[#6E6A63]" aria-hidden="true">·</span>
                    <span className="text-[#C8C2B8]">Etapa: {directorSnapshot.choreographyStage}</span>
                  </>
                )}
              </div>
              <p className="text-sm text-[#FAF7F2] leading-snug">
                {(() => {
                  const line =
                    activeBookPackage && activeBookScene
                      ? activeBookScene.spokenText
                      : sequenceMode === 'demo_30s' && currentProofBeat
                      ? currentProofBeat.scene.spokenLine
                      : currentShot.spokenText;
                  return line.startsWith('«') ? line : `«${line}»`;
                })()}
              </p>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleStepShot(-1)}
                disabled={
                  activeBookPackage && activeBookScene
                    ? activeBookScene.sceneIndex <= 0
                    : sequenceMode === 'demo_30s'
                    ? activeProofBeatIdx <= 0
                    : currentShot.shotNumber <= 1
                }
                aria-label="Plano anterior"
                className="p-2 rounded-md border border-[#2E323C] text-[#ECE8DF] hover:border-[#B84432] disabled:opacity-40"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => handleStepShot(1)}
                disabled={
                  activeBookPackage && activeBookScene
                    ? activeBookScene.sceneIndex >= activeBookPackage.scenes.length - 1
                    : sequenceMode === 'demo_30s'
                    ? activeProofBeatIdx >= PROOF_BEATS.length - 1
                    : currentShot.shotNumber >= activeFlagshipShots.length
                }
                aria-label="Plano siguiente"
                className="p-2 rounded-md border border-[#2E323C] text-[#ECE8DF] hover:border-[#B84432] disabled:opacity-40"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Hitchcock Director Slate, Lens/Focus Pulls & Take Recording Bar (never overlays WebGL canvas) */}
          {hitchcockActive && (
            <div
              aria-label="Dirección de Alfred Hitchcock: tomas, enfoques y grabaciones"
              className="rounded-lg border border-[#342826] bg-[#161418] px-4 py-3 space-y-2.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-[#E07A5F]">
                    <Clapperboard className="w-3.5 h-3.5" />
                    <span>Dir. Alfred Hitchcock</span>
                  </span>
                  <span className="text-[#6E6A63]" aria-hidden="true">·</span>
                  <span className="font-mono-tabular text-[#ECE8DF]">
                    Toma {String(hitchcockTakes.length + 1).padStart(2, '0')} · {currentShot.id.toUpperCase()}
                  </span>
                  <span className="text-[#6E6A63]" aria-hidden="true">·</span>
                  <span className="font-mono-tabular text-[#C8C2B8]">
                    {directorSnapshot?.shotType ?? currentShot.shotSize} ·{' '}
                    {directorSnapshot?.beat.camera.lensMm ?? 35}mm · Foco{' '}
                    {(directorSnapshot?.focusDistance ?? 2.4).toFixed(2)}m
                  </span>
                  <span className="text-[#6E6A63]" aria-hidden="true">·</span>
                  <span className="text-[#9E998F]">
                    {directorSnapshot?.beat.photography.cutMotivation ?? 'Claroscuro y montaje de suspense'}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="hitchcock-focus-select" className="text-xs text-[#A8A399]">
                    Enfoque
                  </label>
                  <select
                    id="hitchcock-focus-select"
                    aria-label="Enfoque de cámara Hitchcock"
                    value={hitchcockFocusMode}
                    onChange={(e) => setHitchcockFocusMode(e.target.value as HitchcockFocusMode)}
                    className="rounded-md border border-[#2E323C] bg-[#121316] px-2.5 py-1.5 text-xs text-[#ECE8DF]"
                  >
                    <option value="auto">Auto Hitchcock (Suspense)</option>
                    <option value="narrator">Narrador (Confesión)</option>
                    <option value="wife">Esposa (Víctima / OTS)</option>
                    <option value="feline">Pluto / Segundo Gato</option>
                    <option value="macguffin">MacGuffin (Arma / Muro)</option>
                  </select>

                  <label htmlFor="hitchcock-film-select" className="text-xs text-[#A8A399]">
                    Película
                  </label>
                  <select
                    id="hitchcock-film-select"
                    aria-label="Emulsión Hitchcock"
                    value={hitchcockFilmLook}
                    onChange={(e) => setHitchcockFilmLook(e.target.value as HitchcockFilmLook)}
                    className="rounded-md border border-[#2E323C] bg-[#121316] px-2.5 py-1.5 text-xs text-[#ECE8DF]"
                  >
                    <option value="noir_bw">B&amp;N Hitchcock (1960)</option>
                    <option value="technicolor">Technicolor (Vértigo)</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => {
                      if (inspectionCamera === 'set_overview') {
                        setInspectionCamera(null);
                        setCameraMode('director');
                      } else {
                        setInspectionCamera('set_overview');
                        setCameraMode('orbit');
                      }
                    }}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap ${
                      inspectionCamera === 'set_overview'
                        ? 'border-[#E07A5F] bg-[#281B18] text-[#FAF7F2]'
                        : 'border-[#353944] text-[#ECE8DF] hover:border-[#B84432]'
                    }`}
                  >
                    <Film className="w-3.5 h-3.5" />
                    <span>
                      {inspectionCamera === 'set_overview' ? 'Volver al Lente' : 'Vista del escenario'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={handleToggleRecordTake}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md whitespace-nowrap transition-colors ${
                      isRecordingTake
                        ? 'bg-[#DC2626] text-[#FAF7F2]'
                        : 'bg-[#B84432] text-[#FAF7F2] hover:bg-[#a13a2a]'
                    }`}
                  >
                    {isRecordingTake ? <Square className="w-3 h-3 fill-current" /> : <Video className="w-3.5 h-3.5" />}
                    <span>{isRecordingTake ? 'Detener toma' : 'Grabar toma'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={handleCaptureStillTake}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#353944] text-[#ECE8DF] hover:border-[#B84432] whitespace-nowrap"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Foto de toma</span>
                  </button>
                </div>
              </div>

              {(takeRecordStatus || hitchcockTakes.length > 0) && (
                <div className="pt-2 border-t border-[#262930] flex flex-col gap-2">
                  {takeRecordStatus && (
                    <p className="text-xs text-[#C8C2B8]" role="status">
                      {takeRecordStatus}
                    </p>
                  )}
                  {hitchcockTakes.length > 0 && (
                    <div className="flex items-center gap-2 overflow-x-auto pb-0.5">
                      <span className="text-xs font-medium text-[#A8A399] whitespace-nowrap shrink-0">
                        Registro de tomas ({hitchcockTakes.length}):
                      </span>
                      {hitchcockTakes.map((tk) => (
                        <a
                          key={tk.id}
                          href={tk.downloadUrl}
                          download={`hitchcock_toma_${String(tk.takeNumber).padStart(2, '0')}_${tk.shotId}.${
                            tk.kind === 'video' ? 'webm' : 'jpg'
                          }`}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-[#2E323C] bg-[#121316] text-xs text-[#ECE8DF] hover:border-[#E07A5F] whitespace-nowrap shrink-0"
                        >
                          <Download className="w-3 h-3 text-[#E07A5F]" />
                          <span className="font-mono-tabular">
                            Toma {String(tk.takeNumber).padStart(2, '0')} · {tk.shotId.toUpperCase()} · {tk.lensMm}mm ·{' '}
                            {tk.kind === 'video' ? `${tk.durationSec}s` : 'Foto'}
                          </span>
                        </a>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* Transport, Chapter Scrubbing, Look Switcher & Camera Controls */}
          <div className="rounded-lg border border-[#262930] bg-[#181A1F] p-3.5 space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleTogglePlay}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-[#B84432] text-[#FAF7F2] hover:bg-[#a13a2a] whitespace-nowrap shrink-0"
              >
                {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                <span>{isPlaying ? 'Pausar' : 'Reproducir'}</span>
              </button>

              <span className="font-mono-tabular text-xs text-[#ECE8DF] whitespace-nowrap shrink-0">
                {formatClock(currentTime)} / {formatClock(activeDuration)}
              </span>

              <input
                aria-label="Línea de tiempo de la adaptación"
                type="range"
                min={0}
                max={activeDuration}
                step={0.1}
                value={Math.min(activeDuration, currentTime)}
                onChange={(e) => handleSeek(Number(e.target.value))}
                className="flex-1 min-w-[160px] accent-[#B84432]"
              />

              <div className="flex items-center gap-2 flex-wrap">
                <label className="sr-only" htmlFor="quick-look-select">
                  Look visual de Diorama
                </label>
                <select
                  id="quick-look-select"
                  value={lookPreset}
                  onChange={(e) => setLookPreset(e.target.value as LookPreset)}
                  className="rounded-md border border-[#2E323C] bg-[#121316] px-2.5 py-1.5 text-xs text-[#ECE8DF]"
                >
                  <option value="cinematic">Look: Cinematográfico PBR</option>
                  <option value="pixel">Look: Pixel</option>
                  <option value="stroked-toon">Look: Stroked Toon</option>
                  <option value="pixel-stroke">Look: Pixel + Stroke</option>
                </select>

                <label className="sr-only" htmlFor="quick-angle-select">
                  Ángulo de inspección 3D
                </label>
                <select
                  id="quick-angle-select"
                  value={inspectionCamera ?? ''}
                  onChange={(e) => {
                    const val = e.target.value;
                    setInspectionCamera(val ? (val as InspectionCameraId) : null);
                    setCameraMode('director');
                  }}
                  className="rounded-md border border-[#2E323C] bg-[#121316] px-2.5 py-1.5 text-xs text-[#ECE8DF]"
                >
                  <option value="">Cámara Director</option>
                  {INSPECTION_CAMERA_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>

                <button
                  type="button"
                  onClick={() => setCameraMode((m) => (m === 'director' ? 'orbit' : 'director'))}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded-md border whitespace-nowrap shrink-0 ${
                    cameraMode === 'director'
                      ? 'border-[#B84432] bg-[#241918] text-[#FAF7F2]'
                      : 'border-[#353944] text-[#ECE8DF] hover:border-[#B84432]'
                  }`}
                >
                  <Camera className="w-3.5 h-3.5" />
                  <span>{cameraMode === 'director' ? 'Cámara Director' : 'Órbita libre'}</span>
                </button>

                <button
                  type="button"
                  onClick={handleResetCamera}
                  title="Restablecer encuadre de cámara (R)"
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#353944] text-[#ECE8DF] hover:border-[#B84432] whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reiniciar (R)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    audioRef.current?.unlockFromGesture();
                    setAudioMix((prev) => ({ ...prev, musicEnabled: !prev.musicEnabled }));
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#353944] text-[#ECE8DF] hover:border-[#B84432] whitespace-nowrap shrink-0"
                >
                  {audioMix.musicEnabled ? (
                    <Volume2 className="w-3.5 h-3.5" />
                  ) : (
                    <VolumeX className="w-3.5 h-3.5" />
                  )}
                  <span>{audioMix.musicEnabled ? 'Música activa' : 'Música muda'}</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    audioRef.current?.unlockFromGesture();
                    setAudioMix((prev) => ({ ...prev, narrationEnabled: !prev.narrationEnabled }));
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium rounded-md border border-[#353944] text-[#ECE8DF] hover:border-[#B84432] whitespace-nowrap shrink-0"
                >
                  {audioMix.narrationEnabled ? (
                    <Mic className="w-3.5 h-3.5" />
                  ) : (
                    <MicOff className="w-3.5 h-3.5" />
                  )}
                  <span>{audioMix.narrationEnabled ? 'Voces activas' : 'Voces mudas'}</span>
                </button>

                {isPlaying && audioSuspended && (
                  <button
                    type="button"
                    onClick={() => {
                      audioRef.current?.unlockFromGesture();
                      setAudioSuspended(false);
                    }}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 text-xs font-semibold rounded-md bg-[#B84432] text-[#FAF7F2] whitespace-nowrap shrink-0"
                  >
                    Activar sonido
                  </button>
                )}
              </div>
            </div>

            {/* 12-Chapter Direct Jump Track or 10-Beat 30s Demo Track */}
            <div className="flex items-center gap-1.5 overflow-x-auto pt-1 border-t border-[#262930]">
              {sequenceMode === 'demo_30s' ? (
                <>
                  <span className="text-xs text-[#8D887F] whitespace-nowrap shrink-0 pr-1">
                    Tomas demo:
                  </span>
                  {PROOF_BEATS.map((b, idx) => {
                    const isCur = idx === activeProofBeatIdx;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        title={b.scene.beatTitle}
                        onClick={() => {
                          setCameraMode('director');
                          handleSeek(b.tStart);
                        }}
                        className={`px-2.5 py-1 text-xs font-mono-tabular rounded transition-colors whitespace-nowrap shrink-0 ${
                          isCur
                            ? 'bg-[#B84432] text-[#FAF7F2] font-semibold'
                            : 'bg-[#121316] text-[#A8A399] hover:text-[#ECE8DF] border border-[#2A2D35]'
                        }`}
                      >
                        {idx + 1}·{b.camera.shotType}
                      </button>
                    );
                  })}
                </>
              ) : (
                <>
                  <span className="text-xs text-[#8D887F] whitespace-nowrap shrink-0 pr-1">
                    Capítulos:
                  </span>
                  {chapterAnchors.map((ch) => {
                    const isCurrentCh =
                      activeBookPackage && activeBookScene
                        ? activeBookScene.chapterId === ch.chapterId
                        : currentShot.chapterId === ch.chapterId;
                    return (
                      <button
                        key={ch.chapterId}
                        type="button"
                        title={ch.title}
                        onClick={() => {
                          setCameraMode('director');
                          const settleOffset = !isPlaying ? (ch.chapterId === 1 ? 0.9 : 0.65) : 0;
                          handleSeek(ch.tStart + settleOffset);
                        }}
                        className={`px-2.5 py-1 text-xs font-mono-tabular rounded transition-colors whitespace-nowrap shrink-0 ${
                          isCurrentCh
                            ? 'bg-[#B84432] text-[#FAF7F2] font-semibold'
                            : 'bg-[#121316] text-[#A8A399] hover:text-[#ECE8DF] border border-[#2A2D35]'
                        }`}
                      >
                        {ch.roman}
                      </button>
                    );
                  })}
                </>
              )}
            </div>
          </div>
        </div>

        {activeTab === 'bibles' && (
          <LiteraryBiblesPanel
            currentLineRange={activeBookScene?.lineRange ?? currentShot.lineRange}
            onSeekToShot={handleSeekFromBibles}
            edition={edition}
            activeShots={activeFlagshipShots}
            onSelectEdition={handleSelectEdition}
            activeBookPackage={activeBookPackage}
            onLoadBookPackage={(pkg) => {
              setIsPlaying(false);
              setActiveBookPackage(pkg);
              setCurrentTime(0);
              setInspectionCamera(null);
              setCameraMode('director');
            }}
            onResetToFlagship={() => {
              setIsPlaying(false);
              setActiveBookPackage(null);
              setCurrentTime(0);
              setInspectionCamera(null);
              setCameraMode('director');
            }}
          />
        )}

        {activeTab === 'shots' && (
          <ShotBreakdownPanel
            shots={activeFlagshipShots}
            activeShotId={currentShot.id}
            profileId={profileId}
            onSelectShot={handleSelectShotFromPanel}
          />
        )}

        {activeTab === 'director' && (
          <DirectorAudioPanel
            profileId={profileId}
            onChangeProfile={handleSelectProfile}
            audienceMode={audienceMode}
            onChangeAudience={setAudienceMode}
            lookPreset={lookPreset}
            onChangeLook={setLookPreset}
            photographyProfile={photographyProfile}
            onChangePhotographyProfile={setPhotographyProfile}
            sequenceMode={sequenceMode}
            directorSnapshot={directorSnapshot}
            actorCapabilities={actorCapabilities}
            aiPlanningBusy={aiPlanningBusy}
            aiPlanStatus={aiPlanStatus}
            aiPlanError={aiPlanError}
            onRunAiDirectorPlan={() => void handleRunAiDirectorPlan()}
            audioMix={audioMix}
            onChangeAudioMix={setAudioMix}
            onTestFoley={handleTestFoley}
            onPreviewAmbience={handlePreviewAmbience}
            onPreviewVoice={handlePreviewVoice}
          />
        )}

        {activeTab === 'export' && (
          <ExportQaPanel
            stageRef={stageRef}
            audioRef={audioRef}
            shots={activeFlagshipShots}
            totalDuration={activeFlagshipDuration}
            edition={edition}
            savedVoiceCount={savedVoiceCount}
            totalVoiceCount={activeFlagshipShots.length}
            geminiTtsAvailable={geminiTtsAvailable}
            ttsQuotaExhausted={ttsQuotaExhausted}
            quotaCooldownUntilMs={quotaCooldownUntilMs}
            quotaScope={quotaScope}
            voiceBatchState={voiceBatchState}
            profileId={profileId}
            audienceMode={audienceMode}
            audioMix={audioMix}
            aspectRatio={aspectRatio}
            onChangeAspectRatio={setAspectRatio}
            includeSubtitles={includeSubtitles}
            onChangeIncludeSubtitles={setIncludeSubtitles}
            currentTime={currentTime}
            versionMode={versionMode}
            onChangeVersionMode={setVersionMode}
            visualTuning={visualTuning}
            onChangeVisualTuning={setVisualTuning}
            onPauseForExport={() => setIsPlaying(false)}
          />
        )}
      </main>
    </div>
  );
}
