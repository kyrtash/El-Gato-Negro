import { useEffect, useRef, useState } from 'react';
import { runDeterministicQaAudit, type QaAuditReport } from '../diorama/qaAudit';
import { SHOTS, type ShotSpec, TOTAL_DURATION, type AudienceMode } from '../studio/productionData';
import type { ElGatoNegroEdition } from '../studio/elGatoNegroPdfEdition';
import {
  synthesizeExportWav,
  type AudioMixSettings,
  type StudioAudioEngine,
} from '../studio/audioEngine';
import { formatCooldownDuration, type GeminiQuotaScope } from '../studio/voiceCacheKey';
import { validateMp4ChunksIntegrity } from '../studio/wavArchive';
import {
  downloadExportMp4InChunks,
  fetchWithExportRetry,
  sleepCancelable,
} from '../studio/exportClient';
import type { DioramaStageHandle, DirectorBeforeAfterItem } from './DioramaStage';
import type { DioramaVersionMode } from '../diorama/setsAndProps';
import { PROOF_SEQUENCE_DURATION } from '../cinema/proofSequence';
import {
  DEFAULT_VISUAL_TUNING,
  INSPECTION_CAMERA_PRESETS,
  mergeVisualCorrections,
  type AutoCorrectionLogEntry,
  type InspectionCameraId,
  type TechnicalInspectionReport,
  type VisualAuditVerdict,
  type VisualTuningOverrides,
} from '../diorama/visualAuditor';

interface ExportQaPanelProps {
  stageRef: React.RefObject<DioramaStageHandle | null>;
  audioRef: React.RefObject<StudioAudioEngine | null>;
  shots?: ShotSpec[];
  totalDuration?: number;
  edition?: ElGatoNegroEdition;
  savedVoiceCount: number;
  totalVoiceCount: number;
  geminiTtsAvailable: boolean | null;
  ttsQuotaExhausted: boolean;
  quotaCooldownUntilMs: number;
  quotaScope: GeminiQuotaScope;
  voiceBatchState: {
    recording: boolean;
    progress: number;
    status: string;
    error: string | null;
    autoResumeEnabled: boolean;
  };
  profileId: string;
  audienceMode: AudienceMode;
  audioMix: AudioMixSettings;
  aspectRatio: '16:9' | '9:16' | '1:1';
  onChangeAspectRatio: (ar: '16:9' | '9:16' | '1:1') => void;
  includeSubtitles?: boolean;
  onChangeIncludeSubtitles?: (next: boolean) => void;
  currentTime: number;
  versionMode: DioramaVersionMode;
  onChangeVersionMode: (mode: DioramaVersionMode) => void;
  visualTuning: VisualTuningOverrides;
  onChangeVisualTuning: (next: VisualTuningOverrides) => void;
  onPauseForExport: () => void;
}

type ExportScope = 'test_climax' | 'demo_30s' | 'current_chapter' | 'single_chapter' | 'full_book';
type ResolutionTier = 'master_1080p' | 'hd_720p' | 'workprint_540p';

interface ExportMediaQcReport {
  width: number;
  height: number;
  durationSec: number;
  videoCodec: string;
  audioCodec: string;
  meanVolumeDb?: number;
  maxVolumeDb?: number;
  passed: boolean;
}

interface AbAngleComparison {
  id: InspectionCameraId;
  label: string;
  classicUrl: string;
  reconstructedUrl: string;
  classicTech: TechnicalInspectionReport;
  reconstructedTech: TechnicalInspectionReport;
}

export function ExportQaPanel({
  stageRef,
  audioRef,
  shots = SHOTS,
  totalDuration = TOTAL_DURATION,
  edition = 'integral_v2',
  savedVoiceCount,
  totalVoiceCount,
  geminiTtsAvailable,
  ttsQuotaExhausted,
  quotaCooldownUntilMs,
  quotaScope,
  voiceBatchState,
  profileId,
  audienceMode,
  audioMix,
  aspectRatio,
  onChangeAspectRatio,
  includeSubtitles: includeSubtitlesProp,
  onChangeIncludeSubtitles,
  currentTime,
  versionMode,
  onChangeVersionMode,
  visualTuning,
  onChangeVisualTuning,
  onPauseForExport,
}: ExportQaPanelProps) {
  const [qaReport, setQaReport] = useState<QaAuditReport>(() =>
    runDeterministicQaAudit(profileId, audienceMode)
  );
  const [scope, setScope] = useState<ExportScope>('test_climax');
  const [selectedChapterId, setSelectedChapterId] = useState<number>(1);
  const [resolutionTier, setResolutionTier] = useState<ResolutionTier>('master_1080p');
  const [fps, setFps] = useState<number>(24);
  const [quality, setQuality] = useState<'alta' | 'media' | 'ligera'>('media');
  const [localIncludeSubtitles, setLocalIncludeSubtitles] = useState<boolean>(true);
  const includeSubtitles = includeSubtitlesProp ?? localIncludeSubtitles;
  const setIncludeSubtitles = (next: boolean) => {
    setLocalIncludeSubtitles(next);
    onChangeIncludeSubtitles?.(next);
  };
  const [includeCredits, setIncludeCredits] = useState<boolean>(true);

  const [exporting, setExporting] = useState<boolean>(false);
  const [exportProgress, setExportProgress] = useState<number>(0);
  const [exportStatus, setExportStatus] = useState<string>('');
  const [exportError, setExportError] = useState<string | null>(null);
  const [exportedVideoUrl, setExportedVideoUrl] = useState<string | null>(null);
  const [exportMediaQc, setExportMediaQc] = useState<ExportMediaQcReport | null>(null);
  const exportCancelledRef = useRef<boolean>(false);

  const [recordingVoices, setRecordingVoices] = useState<boolean>(false);
  const [voiceRecordProgress, setVoiceRecordProgress] = useState<number>(0);
  const [voiceRecordStatus, setVoiceRecordStatus] = useState<string>('');
  const [voiceRecordError, setVoiceRecordError] = useState<string | null>(null);
  const [cooldownSec, setCooldownSec] = useState<number>(() =>
    quotaCooldownUntilMs > Date.now() ? Math.ceil((quotaCooldownUntilMs - Date.now()) / 1000) : 0
  );
  const [checkingStatus, setCheckingStatus] = useState<boolean>(false);
  const [voiceTransferBusy, setVoiceTransferBusy] = useState<boolean>(false);
  const voiceUploadInputRef = useRef<HTMLInputElement | null>(null);

  const [abBusy, setAbBusy] = useState<boolean>(false);
  const [abComparisons, setAbComparisons] = useState<AbAngleComparison[]>([]);
  const [abError, setAbError] = useState<string | null>(null);

  const [dirCompBusy, setDirCompBusy] = useState<boolean>(false);
  const [dirComparisons, setDirComparisons] = useState<DirectorBeforeAfterItem[]>([]);
  const [dirCompError, setDirCompError] = useState<string | null>(null);

  const [auditBusy, setAuditBusy] = useState<boolean>(false);
  const [auditAngle, setAuditAngle] = useState<InspectionCameraId>('general');
  const [auditTech, setAuditTech] = useState<TechnicalInspectionReport | null>(null);
  const [auditVerdict, setAuditVerdict] = useState<VisualAuditVerdict | null>(null);
  const [auditLogs, setAuditLogs] = useState<AutoCorrectionLogEntry[]>([]);
  const [auditError, setAuditError] = useState<string | null>(null);

  useEffect(() => {
    const computeRem = () =>
      quotaCooldownUntilMs > Date.now() ? Math.ceil((quotaCooldownUntilMs - Date.now()) / 1000) : 0;
    setCooldownSec(computeRem());
    if (quotaCooldownUntilMs <= Date.now()) return;

    const timer = window.setInterval(() => {
      const rem = computeRem();
      setCooldownSec(rem);
      if (rem <= 0) {
        window.clearInterval(timer);
        void audioRef.current?.refreshTtsStatus();
      }
    }, 1000);
    return () => window.clearInterval(timer);
  }, [quotaCooldownUntilMs, audioRef]);

  useEffect(() => {
    if (voiceBatchState.status) {
      setVoiceRecordStatus(voiceBatchState.status);
    }
    if (voiceBatchState.recording || voiceBatchState.progress > 0) {
      setVoiceRecordProgress(voiceBatchState.progress);
    }
    if (voiceBatchState.error !== undefined) {
      setVoiceRecordError(voiceBatchState.error);
    }
  }, [
    voiceBatchState.recording,
    voiceBatchState.progress,
    voiceBatchState.status,
    voiceBatchState.error,
  ]);

  const isBatchRecording = recordingVoices || voiceBatchState.recording;

  useEffect(() => {
    return () => {
      if (exportedVideoUrl && exportedVideoUrl.startsWith('blob:')) {
        URL.revokeObjectURL(exportedVideoUrl);
      }
    };
  }, [exportedVideoUrl]);

  const resolutionMap: Record<'16:9' | '9:16' | '1:1', { width: number; height: number; label: string }> =
    resolutionTier === 'master_1080p'
      ? {
          '16:9': { width: 1920, height: 1080, label: 'Horizontal 16:9 Master Full HD (1920×1080)' },
          '9:16': { width: 1080, height: 1920, label: 'Vertical 9:16 Master Full HD (1080×1920)' },
          '1:1': { width: 1080, height: 1080, label: 'Cuadrado 1:1 Master (1080×1080)' },
        }
      : resolutionTier === 'workprint_540p'
      ? {
          '16:9': { width: 960, height: 540, label: 'Horizontal 16:9 Workprint rápido (960×540)' },
          '9:16': { width: 540, height: 960, label: 'Vertical 9:16 Workprint (540×960)' },
          '1:1': { width: 640, height: 640, label: 'Cuadrado 1:1 Workprint (640×640)' },
        }
      : {
          '16:9': { width: 1280, height: 720, label: 'Horizontal 16:9 HD (1280×720)' },
          '9:16': { width: 720, height: 1280, label: 'Vertical 9:16 HD (720×1280)' },
          '1:1': { width: 960, height: 960, label: 'Cuadrado 1:1 HD (960×960)' },
        };

  const bitrateMap = { alta: 8500, media: 4500, ligera: 1800 };

  const shotsList = shots.length > 0 ? shots : SHOTS;
  const editionTotalDuration = totalDuration > 0 ? totalDuration : TOTAL_DURATION;
  const climaxStart = shotsList.find((s) => s.chapterId === 11)?.tStart ?? 0;
  const climaxDuration = Math.round(editionTotalDuration - climaxStart);

  const getRange = (): [number, number] => {
    if (scope === 'demo_30s') return [0, PROOF_SEQUENCE_DURATION];
    if (scope === 'test_climax') return [climaxStart, editionTotalDuration]; // Cap XI-XII extreme test scene
    if (scope === 'single_chapter') {
      const chShots = shotsList.filter((s) => s.chapterId === selectedChapterId);
      if (chShots.length > 0) return [chShots[0].tStart, chShots[chShots.length - 1].tEnd];
    }
    if (scope === 'current_chapter') {
      const currentShot = shotsList.find((s) => currentTime >= s.tStart && currentTime <= s.tEnd) ?? shotsList[0];
      const chShots = shotsList.filter((s) => s.chapterId === currentShot.chapterId);
      return [chShots[0].tStart, chShots[chShots.length - 1].tEnd];
    }
    return [0, editionTotalDuration];
  };

  const handleCancelExport = () => {
    exportCancelledRef.current = true;
    setExportStatus('Cancelando exportación...');
  };

  const handleExportMp4 = async () => {
    if (!stageRef.current) {
      setExportError('El visor 3D debe estar montado en la pestaña Estudio 3D o inicializado para renderizar cuadros.');
      return;
    }
    onPauseForExport();
    exportCancelledRef.current = false;
    setExporting(true);
    setExportError(null);
    setExportMediaQc(null);
    setExportProgress(0);
    setExportStatus('Iniciando sesión de renderizado determinista...');

    let activeSessionId: string | null = null;
    let activeJobId: string | null = null;

    try {
      const [tStart, tEnd] = getRange();
      const resSpec = resolutionMap[aspectRatio];
      const totalFrames = Math.max(12, Math.round((tEnd - tStart) * fps));

      const startRes = await fetchWithExportRetry(
        '/api/export/start',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            width: resSpec.width,
            height: resSpec.height,
            fps,
            bitrateKbps: bitrateMap[quality],
          }),
        },
        {
          isCancelled: () => exportCancelledRef.current,
          onRetry: (status, delayMs) =>
            setExportStatus(
              `Servidor ocupado (HTTP ${status || 'red'}), reintentando inicio en ${Math.ceil(delayMs / 1000)}s...`
            ),
        }
      );
      if (!startRes.ok) throw new Error('No se pudo abrir la sesión de exportación en el servidor.');
      const { sessionId } = (await startRes.json()) as { sessionId: string };
      activeSessionId = sessionId;

      const CHUNK_SIZE = Math.max(resSpec.width, resSpec.height) >= 1280 ? 12 : 24;
      let buffer: string[] = [];
      let chunkStartIndex = 0;

      for (let i = 0; i < totalFrames; i++) {
        if (exportCancelledRef.current) {
          throw new Error('__CANCELLED__');
        }

        const frameT = tStart + i / fps;
        const seqModeForExport = scope === 'demo_30s' ? 'demo_30s' : 'full_story';
        const dataUrl = stageRef.current.captureFrameAt(
          frameT,
          resSpec.width,
          resSpec.height,
          includeSubtitles,
          includeCredits && tStart === 0 && scope !== 'demo_30s',
          seqModeForExport
        );
        if (!dataUrl) throw new Error('Error al capturar cuadro WebGL.');
        buffer.push(dataUrl);

        // Yield periodically so the browser stays responsive while rendering WebGL frames
        if (i % 4 === 3 || i === totalFrames - 1) {
          setExportProgress(Math.round(((i + 1) / totalFrames) * 74));
          setExportStatus(`Renderizando cuadro ${i + 1} de ${totalFrames} (f(${frameT.toFixed(2)}s))`);
          await new Promise((r) => setTimeout(r, 0));
        }

        if (buffer.length >= CHUNK_SIZE || i === totalFrames - 1) {
          const batchStart = chunkStartIndex;
          const chunkRes = await fetchWithExportRetry(
            '/api/export/chunk',
            {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ sessionId, frames: buffer, startIndex: batchStart }),
            },
            {
              isCancelled: () => exportCancelledRef.current,
              onRetry: (status, delayMs) =>
                setExportStatus(
                  `Pausa temporal al subir cuadros (HTTP ${status || 'red'}), reintentando en ${Math.ceil(delayMs / 1000)}s...`
                ),
            }
          );
          if (!chunkRes.ok) {
            const chunkErr = (await chunkRes.json().catch(() => ({}))) as { error?: string };
            throw new Error(chunkErr.error || `Fallo al enviar lote de cuadros (HTTP ${chunkRes.status}).`);
          }
          chunkStartIndex += buffer.length;
          buffer = [];
        }
      }

      if (exportCancelledRef.current) {
        throw new Error('__CANCELLED__');
      }

      setExportStatus('Sintetizando y subiendo mezcla WAV...');
      setExportProgress(78);
      const savedWavMap = audioRef.current?.getSavedWavBase64Map();
      const wavBlob = synthesizeExportWav(
        tStart,
        tEnd,
        audioMix,
        22050,
        scope === 'demo_30s' ? undefined : savedWavMap,
        shotsList
      );

      const audioUploadRes = await fetchWithExportRetry(
        `/api/export/audio/${encodeURIComponent(sessionId)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'audio/wav' },
          body: wavBlob,
        },
        {
          isCancelled: () => exportCancelledRef.current,
          onRetry: (status, delayMs) =>
            setExportStatus(
              `Pausa temporal al subir audio WAV (HTTP ${status || 'red'}), reintentando en ${Math.ceil(delayMs / 1000)}s...`
            ),
        }
      );
      if (!audioUploadRes.ok) {
        const audioErr = (await audioUploadRes.json().catch(() => ({}))) as { error?: string };
        throw new Error(audioErr.error || `Error al subir pista de audio WAV (HTTP ${audioUploadRes.status}).`);
      }

      setExportStatus('Codificando MP4 con FFmpeg en servidor...');
      setExportProgress(82);

      const finishRes = await fetchWithExportRetry(
        '/api/export/finish',
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ sessionId }),
        },
        {
          isCancelled: () => exportCancelledRef.current,
          onRetry: (status, delayMs) =>
            setExportStatus(
              `Pausa temporal al iniciar FFmpeg (HTTP ${status || 'red'}), reintentando en ${Math.ceil(delayMs / 1000)}s...`
            ),
        }
      );
      if (!finishRes.ok) {
        const errBody = (await finishRes.json().catch(() => ({}))) as { error?: string; detail?: string };
        const msg = errBody.detail
          ? `${errBody.error || 'Error en FFmpeg'}: ${errBody.detail}`
          : errBody.error || `Error al iniciar codificación FFmpeg (HTTP ${finishRes.status}).`;
        throw new Error(msg);
      }

      const { jobId } = (await finishRes.json()) as { jobId: string };
      activeSessionId = null; // session moved into encode job
      activeJobId = jobId;

      let finalSizeBytes = 0;
      while (true) {
        const continued = await sleepCancelable(2200, () => exportCancelledRef.current);
        if (!continued) {
          throw new Error('__CANCELLED__');
        }
        const stRes = await fetchWithExportRetry(
          `/api/export/status/${encodeURIComponent(jobId)}`,
          undefined,
          {
            isCancelled: () => exportCancelledRef.current,
            onRetry: (status, delayMs) =>
              setExportStatus(
                `Límite temporal de consultas (HTTP ${status || 'red'}), FFmpeg sigue codificando · reintentando en ${Math.ceil(delayMs / 1000)}s...`
              ),
          }
        );
        if (!stRes.ok) {
          throw new Error(`No se pudo consultar el estado de FFmpeg (HTTP ${stRes.status}).`);
        }
        const st = (await stRes.json()) as {
          status: 'encoding' | 'done' | 'error';
          encodedFrames: number;
          totalFrames: number;
          progress: number;
          sizeBytes?: number;
          qcReport?: ExportMediaQcReport;
          error?: string;
          detail?: string;
        };
        if (st.status === 'error') {
          throw new Error(
            st.detail ? `${st.error || 'Error al codificar MP4 con FFmpeg'}: ${st.detail}` : st.error || 'Error al codificar MP4 con FFmpeg.'
          );
        }
        setExportProgress(Math.min(99, 82 + Math.round((st.progress / 100) * 17)));
        setExportStatus(`Codificando H.264 + AAC (${st.encodedFrames}/${st.totalFrames} cuadros)...`);
        if (st.status === 'done') {
          finalSizeBytes = st.sizeBytes ?? 0;
          if (st.qcReport) setExportMediaQc(st.qcReport);
          break;
        }
      }

      setExportStatus('Descargando archivo MP4 en bloques verificados...');
      const { chunks, totalBytes } = await downloadExportMp4InChunks(jobId, finalSizeBytes, {
        isCancelled: () => exportCancelledRef.current,
        onStatus: setExportStatus,
        onProgress: (done, total) => {
          const doneMb = Math.round(done / (1024 * 1024));
          const totalMb = Math.max(1, Math.round(total / (1024 * 1024)));
          setExportStatus(`Descargando MP4 verificado (${doneMb} / ${totalMb} MB)...`);
        },
      });

      setExportStatus('Verificando estructura del contenedor MP4...');
      const mp4Check = validateMp4ChunksIntegrity(chunks);
      if (!mp4Check.valid) {
        throw new Error(`El MP4 recibido está corrupto o incompleto: ${mp4Check.reason}`);
      }

      const verifiedBlob = new Blob(chunks, { type: 'video/mp4' });
      const verifiedBlobUrl = URL.createObjectURL(verifiedBlob);
      if (exportedVideoUrl && exportedVideoUrl.startsWith('blob:')) {
        URL.revokeObjectURL(exportedVideoUrl);
      }
      activeJobId = null;
      void fetch(`/api/export/job/${encodeURIComponent(jobId)}`, { method: 'DELETE' }).catch(() => {});
      setExportedVideoUrl(verifiedBlobUrl);
      setExportProgress(100);
      const resolvedBytes = finalSizeBytes || totalBytes;
      const sizeLabel =
        resolvedBytes >= 1024 * 1024
          ? `${(resolvedBytes / (1024 * 1024)).toFixed(1)} MB`
          : `${Math.max(1, Math.round(resolvedBytes / 1024))} KB`;
      setExportStatus(`MP4 verificado y listo para reproducir (${sizeLabel}).`);
    } catch (err) {
      if (activeSessionId) {
        void fetch(`/api/export/session/${encodeURIComponent(activeSessionId)}`, { method: 'DELETE' }).catch(() => {});
      }
      if (activeJobId) {
        void fetch(`/api/export/job/${encodeURIComponent(activeJobId)}`, { method: 'DELETE' }).catch(() => {});
      }
      if (err instanceof Error && err.message === '__CANCELLED__') {
        setExportProgress(0);
        setExportStatus('Exportación cancelada.');
      } else {
        setExportError(err instanceof Error ? err.message : 'Error inesperado al exportar MP4.');
      }
    } finally {
      setExporting(false);
    }
  };

  const handleRecordMissingVoices = async () => {
    const engine = audioRef.current;
    if (!engine || isBatchRecording) return;
    setRecordingVoices(true);
    setVoiceRecordError(null);
    setVoiceRecordProgress(0);
    setVoiceRecordStatus('Verificando planos guardados...');
    try {
      const result = await engine.recordMissingVoices((prog) => {
        const pct =
          prog.totalMissing > 0
            ? Math.round((prog.processed / prog.totalMissing) * 100)
            : 100;
        setVoiceRecordProgress(pct);
        setVoiceRecordStatus(prog.status);
      });
      if (result.error) {
        setVoiceRecordError(result.error);
      } else if (result.recorded === 0 && result.savedCount >= result.totalShots) {
        setVoiceRecordProgress(100);
        setVoiceRecordStatus('Todos los planos de la obra ya están guardados.');
      } else {
        setVoiceRecordProgress(100);
        setVoiceRecordStatus(
          `Grabación completada: ${result.savedCount}/${result.totalShots} planos guardados.`
        );
      }
    } finally {
      setRecordingVoices(false);
    }
  };

  const handleCheckAvailability = async () => {
    const engine = audioRef.current;
    if (!engine || checkingStatus) return;
    setCheckingStatus(true);
    setVoiceRecordError(null);
    try {
      const st = await engine.refreshTtsStatus();
      if (st.geminiAvailable === false) {
        setVoiceRecordStatus('Servidor TTS sin clave Gemini configurada; respaldo prosódico local activo.');
      } else if (st.cooldownRemainingSec > 0) {
        const label =
          st.quotaScope === 'day'
            ? 'Cuota diaria en espera'
            : st.quotaScope === 'minute'
            ? 'Cuota por minuto en espera'
            : 'Cuota en espera';
        setVoiceRecordStatus(`${label}: disponible en ${formatCooldownDuration(st.cooldownRemainingSec)}.`);
      } else {
        setVoiceRecordStatus('Gemini TTS disponible para grabar los planos faltantes.');
      }
    } finally {
      setCheckingStatus(false);
    }
  };

  const handleDownloadVoices = async () => {
    const engine = audioRef.current;
    if (!engine || voiceTransferBusy || savedVoiceCount === 0) return;
    setVoiceTransferBusy(true);
    setVoiceRecordError(null);
    setVoiceRecordStatus('Verificando integridad de los clips WAV...');
    try {
      const res = await engine.exportVerifiedWavArchive();
      if (!res.zipBlob || res.verifiedCount === 0) {
        setVoiceRecordError(res.error || 'No hay clips de audio WAV íntegros para descargar.');
        setVoiceRecordStatus('');
        return;
      }
      const url = URL.createObjectURL(res.zipBlob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `el-gato-negro-voces-${res.verifiedCount}-de-${totalVoiceCount}.zip`;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      window.setTimeout(() => URL.revokeObjectURL(url), 1500);
      setVoiceRecordProgress(100);
      const skippedNote = res.skippedCount > 0 ? ` (${res.skippedCount} omitidos por error)` : '';
      setVoiceRecordStatus(
        `Verificados ${res.verifiedCount} clips WAV íntegros (${res.totalDurationSec.toFixed(1)}s de audio)${skippedNote} · Descargado .zip.`
      );
    } finally {
      setVoiceTransferBusy(false);
    }
  };

  const handleUploadVoices = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    const engine = audioRef.current;
    if (!files || !files.length || !engine) return;
    setVoiceTransferBusy(true);
    setVoiceRecordError(null);
    setVoiceRecordStatus('Verificando e importando clips de audio...');
    try {
      const res = await engine.importVoiceBackupFiles(files);
      if (res.error && res.imported === 0) {
        setVoiceRecordError(res.error);
        setVoiceRecordStatus('');
      } else {
        setVoiceRecordProgress(Math.round((res.savedCount / res.totalShots) * 100));
        const skipText = res.skipped > 0 ? `, ${res.skipped} inválidos omitidos` : '';
        setVoiceRecordStatus(
          `Verificados e importados ${res.imported} clips WAV (${res.verifiedDurationSec.toFixed(1)}s${skipText}) · ${res.savedCount}/${res.totalShots} guardados.`
        );
      }
    } finally {
      e.target.value = '';
      setVoiceTransferBusy(false);
    }
  };

  const handleCaptureAbAngles = async () => {
    const stage = stageRef.current;
    if (!stage || abBusy) return;
    onPauseForExport();
    setAbBusy(true);
    setAbError(null);
    try {
      const packed = stage.captureAbComparisonPack(640, 360);
      if (packed && packed.length > 0) {
        setAbComparisons(packed);
        return;
      }
      const results: AbAngleComparison[] = [];
      for (const preset of INSPECTION_CAMERA_PRESETS) {
        const capA = stage.captureInspectionAngle(preset.id, 'classic', 640, 360);
        await new Promise((r) => setTimeout(r, 15));
        const capB = stage.captureInspectionAngle(preset.id, 'reconstructed', 640, 360);
        await new Promise((r) => setTimeout(r, 15));
        if (!capA || !capB) {
          throw new Error(`No se pudo capturar el ángulo "${preset.label}" para comparación A/B.`);
        }
        results.push({
          id: preset.id,
          label: preset.label,
          classicUrl: capA.dataUrl,
          reconstructedUrl: capB.dataUrl,
          classicTech: capA.technical,
          reconstructedTech: capB.technical,
        });
      }
      setAbComparisons(results);
    } catch (err) {
      setAbError(err instanceof Error ? err.message : 'No se pudieron generar las vistas comparativas.');
    } finally {
      setAbBusy(false);
    }
  };

  const handleCaptureDirectorBeforeAfter = () => {
    const stage = stageRef.current;
    if (!stage || dirCompBusy) return;
    onPauseForExport();
    setDirCompBusy(true);
    setDirCompError(null);
    try {
      const items = stage.captureDirectorBeforeAfterPack(640, 360);
      if (!items || items.length === 0) {
        throw new Error('No se pudieron capturar los cuadros Antes/Después del motor de dirección.');
      }
      setDirComparisons(items);
    } catch (err) {
      setDirCompError(err instanceof Error ? err.message : 'Error al capturar comparativa Antes vs. Después.');
    } finally {
      setDirCompBusy(false);
    }
  };

  const requestGeminiVisualVerdict = async (
    dataUrl: string,
    angleLabel: string,
    tech: TechnicalInspectionReport
  ): Promise<VisualAuditVerdict> => {
    const activeShot = shotsList.find((s) => currentTime >= s.tStart && currentTime <= s.tEnd) ?? shotsList[0];
    const res = await fetch('/api/audit/visual', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        imageBase64: dataUrl,
        angleLabel,
        setId: tech.setId,
        shotTitle: `${activeShot.id} · ${activeShot.title}`,
        technicalSummary: `Meshes=${tech.meshCount}, CC0=${tech.cc0AssetCount}, NormalPBR=${tech.pbrNormalMeshCount}, AO=${tech.pbrAoMeshCount}, Encuadre=${tech.actorsFramedCount}/${tech.actorsVisibleCount}`,
      }),
    });
    const payload = (await res.json()) as VisualAuditVerdict & { error?: string };
    if (!res.ok) {
      throw new Error(payload.error || `Error HTTP ${res.status} al evaluar imagen.`);
    }
    return payload;
  };

  const handleRunVisualAuditCycle = async (autoCorrect: boolean) => {
    const stage = stageRef.current;
    if (!stage || auditBusy) return;
    onPauseForExport();
    setAuditBusy(true);
    setAuditError(null);
    setAuditLogs([]);

    let localTuning: VisualTuningOverrides = { ...visualTuning };
    const maxCycles = autoCorrect ? 3 : 1;
    const presetMeta = INSPECTION_CAMERA_PRESETS.find((p) => p.id === auditAngle) ?? INSPECTION_CAMERA_PRESETS[0];

    try {
      for (let cycle = 1; cycle <= maxCycles; cycle++) {
        const cap = stage.captureInspectionAngle(auditAngle, versionMode, 800, 450);
        if (!cap) throw new Error('No se pudo capturar el cuadro WebGL para auditoría.');
        setAuditTech(cap.technical);

        let verdict: VisualAuditVerdict | null = null;
        try {
          verdict = await requestGeminiVisualVerdict(cap.dataUrl, presetMeta.label, cap.technical);
          setAuditVerdict(verdict);
        } catch (visionErr) {
          setAuditError(
            visionErr instanceof Error
              ? `${visionErr.message} Se muestra la inspección técnica determinista.`
              : 'Auditoría multimodal no disponible.'
          );
          break;
        }

        const beforeScore = verdict.overallScore;
        if (!autoCorrect || (verdict.approved && verdict.overallScore >= 86) || verdict.corrections.length === 0) {
          setAuditLogs((prev) => [
            ...prev,
            {
              cycle,
              beforeScore,
              afterScore: beforeScore,
              appliedCorrections: [],
              issuesRemaining: verdict.issues,
              approved: verdict.approved,
            },
          ]);
          break;
        }

        const { next, applied } = mergeVisualCorrections(localTuning, verdict.corrections);
        if (applied.length === 0) {
          setAuditLogs((prev) => [
            ...prev,
            {
              cycle,
              beforeScore,
              afterScore: beforeScore,
              appliedCorrections: [],
              issuesRemaining: verdict.issues,
              approved: verdict.approved,
            },
          ]);
          break;
        }
        localTuning = next;
        onChangeVisualTuning(localTuning);
        await new Promise((r) => setTimeout(r, 120));

        const capAfter = stage.captureInspectionAngle(auditAngle, versionMode, 800, 450);
        let afterScore = beforeScore;
        if (capAfter) {
          setAuditTech(capAfter.technical);
          const nextVerdict = await requestGeminiVisualVerdict(capAfter.dataUrl, presetMeta.label, capAfter.technical);
          setAuditVerdict(nextVerdict);
          afterScore = nextVerdict.overallScore;
          setAuditLogs((prev) => [
            ...prev,
            {
              cycle,
              beforeScore,
              afterScore,
              appliedCorrections: applied,
              issuesRemaining: nextVerdict.issues,
              approved: nextVerdict.approved,
            },
          ]);
          if (nextVerdict.approved && nextVerdict.overallScore >= 86) {
            break;
          }
        }
      }
    } catch (err) {
      setAuditError(err instanceof Error ? err.message : 'Fallo en el ciclo de auditoría visual.');
    } finally {
      setAuditBusy(false);
    }
  };

  const missingVoicesCount = Math.max(0, totalVoiceCount - savedVoiceCount);
  const [rangeStart, rangeEnd] = getRange();

  return (
    <section aria-label="Control de calidad QA y exportación MP4" className="space-y-6">
      <div className="border-b border-[#2A2D35] pb-4 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="font-display text-2xl font-semibold text-[#ECE8DF]">
            Control de Calidad Determinista y Exportación MP4
          </h2>
          <p className="mt-1 text-sm text-[#A8A399]">
            Validación técnica Diorama (reproducibilidad f(t), continuidad, límites de losa, fidelidad 100%) y renderizado MP4 por FFmpeg.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setQaReport(runDeterministicQaAudit(profileId, audienceMode))}
          className="px-4 py-2 text-xs font-medium rounded-md border border-[#353944] text-[#ECE8DF] hover:border-[#B84432] whitespace-nowrap shrink-0"
        >
          Ejecutar auditoría QA
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 rounded-lg border border-[#2A2D35] bg-[#181A1F] p-5 space-y-4">
          <div className="flex items-baseline justify-between gap-4">
            <h3 className="text-base font-semibold text-[#ECE8DF]">Informe de Auditoría Diorama</h3>
            <span
              className={`font-mono-tabular text-xs font-medium ${
                qaReport.overallPassed ? 'text-[#52B788]' : 'text-[#E07A5F]'
              }`}
            >
              {qaReport.passedChecks}/{qaReport.totalChecks} pruebas superadas
            </span>
          </div>

          <div className="grid grid-cols-3 gap-3 border-y border-[#262930] py-3 text-xs">
            <div>
              <p className="text-[#8D887F]">Cobertura libro</p>
              <p className="font-mono-tabular text-base font-semibold text-[#ECE8DF]">
                {qaReport.literaryCoveragePercent}%
              </p>
            </div>
            <div>
              <p className="text-[#8D887F]">Velocidad máx.</p>
              <p className="font-mono-tabular text-base font-semibold text-[#ECE8DF]">
                {qaReport.maxMeasuredSpeed} m/s
              </p>
            </div>
            <div>
              <p className="text-[#8D887F]">Fuera de losa</p>
              <p className="font-mono-tabular text-base font-semibold text-[#ECE8DF]">
                {qaReport.outOfBoundsCount}
              </p>
            </div>
          </div>

          <ul className="divide-y divide-[#262930]">
            {qaReport.checks.map((ck) => (
              <li key={ck.id} className="py-3 space-y-1">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-sm font-medium text-[#ECE8DF]">{ck.label}</span>
                  <span className={`text-xs font-medium ${ck.passed ? 'text-[#52B788]' : 'text-[#E07A5F]'}`}>
                    {ck.passed ? 'APROBADO' : 'REVISAR'}
                  </span>
                </div>
                <p className="text-xs text-[#9E998F]">
                  {ck.category} · {ck.detail}
                </p>
              </li>
            ))}
          </ul>
        </div>

        <div className="lg:col-span-6 space-y-6">
          <div className="rounded-lg border border-[#2A2D35] bg-[#181A1F] p-5 space-y-3.5">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 flex-1">
                <h3 className="text-base font-semibold text-[#ECE8DF]">
                  Voz Actoral y Caché Persistente
                </h3>
                <p className="mt-0.5 text-xs text-[#9E998F]">
                  Las voces neuronales se guardan en disco e IndexedDB sin regenerar planos ya almacenados.
                </p>
              </div>
              <span
                data-testid="voice-cache-counter"
                className={`font-mono-tabular text-xs font-semibold px-2.5 py-1 rounded border whitespace-nowrap shrink-0 ${
                  missingVoicesCount === 0
                    ? 'border-[#52B788]/50 text-[#52B788] bg-[#142019]'
                    : 'border-[#353944] text-[#ECE8DF] bg-[#121316]'
                }`}
              >
                {savedVoiceCount}/{totalVoiceCount} planos guardados
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <span className="text-xs text-[#A8A399]">
                {missingVoicesCount === 0
                  ? 'Obra completa almacenada localmente.'
                  : cooldownSec > 0
                  ? quotaScope === 'day'
                    ? `Cuota diaria alcanzada · Reinicio estimado en ${formatCooldownDuration(cooldownSec)} (medianoche PT).`
                    : `Cuota en espera · Disponible en ${formatCooldownDuration(cooldownSec)}.`
                  : `Faltan ${missingVoicesCount} planos por grabar (reproducción local prosódica activa como respaldo).`}
              </span>
              <div className="flex flex-wrap items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={isBatchRecording || checkingStatus}
                  onClick={handleCheckAvailability}
                  className="px-3 py-2 text-xs font-medium rounded-md border border-[#353944] text-[#ECE8DF] hover:border-[#B84432] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                >
                  {checkingStatus ? 'Comprobando...' : 'Verificar estado'}
                </button>
                <button
                  type="button"
                  disabled={
                    isBatchRecording ||
                    missingVoicesCount === 0 ||
                    geminiTtsAvailable === false ||
                    cooldownSec > 0
                  }
                  onClick={handleRecordMissingVoices}
                  className="px-4 py-2 text-xs font-semibold rounded-md border border-[#B84432] bg-[#241918] text-[#FAF7F2] hover:bg-[#B84432] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                >
                  {isBatchRecording
                    ? 'Grabando voces...'
                    : cooldownSec > 0
                    ? voiceBatchState.autoResumeEnabled
                      ? `Esperando ${formatCooldownDuration(cooldownSec)} (auto)`
                      : `Esperar ${formatCooldownDuration(cooldownSec)}`
                    : 'Grabar voces faltantes'}
                </button>
              </div>
            </div>

            {missingVoicesCount > 0 && geminiTtsAvailable !== false && (
              <label className="flex items-center gap-2 text-xs text-[#D6D1C7] cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={voiceBatchState.autoResumeEnabled}
                  onChange={(e) => audioRef.current?.setAutoResumeEnabled(e.target.checked)}
                  className="rounded border-[#353944] bg-[#121316] accent-[#B84432]"
                />
                <span>
                  Continuar automáticamente la grabación al terminar el tiempo de espera
                </span>
              </label>
            )}

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[#262930]">
              <span className="text-xs text-[#8D887F]">
                Respaldo en clips WAV verificados (.zip con .wav o archivos .wav s01–s24)
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <button
                  type="button"
                  disabled={voiceTransferBusy || savedVoiceCount === 0}
                  onClick={handleDownloadVoices}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#353944] text-[#ECE8DF] hover:border-[#B84432] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                >
                  Descargar clips WAV ({savedVoiceCount})
                </button>
                <button
                  type="button"
                  disabled={voiceTransferBusy || isBatchRecording}
                  onClick={() => voiceUploadInputRef.current?.click()}
                  className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#353944] text-[#ECE8DF] hover:border-[#B84432] disabled:opacity-45 transition-colors whitespace-nowrap shrink-0"
                >
                  Subir clips
                </button>
                <input
                  ref={voiceUploadInputRef}
                  type="file"
                  accept=".zip,application/zip,.wav,audio/wav,.json,application/json"
                  multiple
                  aria-label="Subir respaldo de clips de audio WAV"
                  onChange={handleUploadVoices}
                  className="hidden"
                />
              </div>
            </div>

            {(isBatchRecording || voiceRecordStatus) && (
              <div className="space-y-1.5">
                <div className="h-1.5 w-full rounded bg-[#262930] overflow-hidden">
                  <div
                    className="h-full bg-[#52B788] transition-all"
                    style={{ width: `${voiceRecordProgress}%` }}
                  />
                </div>
                <p className="text-xs text-[#A8A399] font-mono-tabular">{voiceRecordStatus}</p>
              </div>
            )}

            {(voiceRecordError || geminiTtsAvailable === false || (ttsQuotaExhausted && cooldownSec > 0)) && (
              <p className="text-xs text-[#E07A5F]">
                {voiceRecordError ||
                  (ttsQuotaExhausted && cooldownSec > 0
                    ? voiceBatchState.autoResumeEnabled
                      ? `Cuota de Gemini TTS en espera (${formatCooldownDuration(cooldownSec)} restantes); continuará automáticamente al llegar a 0.`
                      : `Cuota de Gemini TTS en espera (${formatCooldownDuration(cooldownSec)} restantes); mientras tanto se usa el motor prosódico local.`
                    : 'Síntesis neuronal en servidor no configurada; el motor prosódico local en español garantiza la narración sin cuota.')}
              </p>
            )}
          </div>

          <div className="rounded-lg border border-[#2A2D35] bg-[#181A1F] p-5 space-y-4">
            <h3 className="text-base font-semibold text-[#ECE8DF]">Configuración de Exportación MP4 (H.264 + AAC)</h3>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="exp-scope" className="block text-xs font-medium text-[#A8A399]">
                  Tramo a exportar
                </label>
                <select
                  id="exp-scope"
                  value={scope}
                  onChange={(e) => setScope(e.target.value as ExportScope)}
                  className="w-full rounded-md border border-[#2E323C] bg-[#121316] px-3 py-2 text-xs text-[#ECE8DF]"
                >
                  <option value="demo_30s">Secuencia Demo Cinematográfica (Salón · 30s)</option>
                  <option value="test_climax">Escena de prueba (Cap. XI–XII · {climaxDuration}s)</option>
                  <option value="current_chapter">Capítulo actual en visor</option>
                  <option value="single_chapter">Capítulo específico</option>
                  <option value="full_book">
                    Obra completa ({edition === 'integral_v2' ? 'PDF Integral' : 'Clásica'} · Cap. I–XII · {Math.round(editionTotalDuration)}s)
                  </option>
                </select>
              </div>

              {scope === 'single_chapter' && (
                <div className="space-y-1.5">
                  <label htmlFor="exp-chapter-id" className="block text-xs font-medium text-[#A8A399]">
                    Capítulo a renderizar
                  </label>
                  <select
                    id="exp-chapter-id"
                    value={selectedChapterId}
                    onChange={(e) => setSelectedChapterId(Number(e.target.value))}
                    className="w-full rounded-md border border-[#2E323C] bg-[#121316] px-3 py-2 text-xs text-[#ECE8DF]"
                  >
                    {Array.from(new Set(shotsList.map((s) => s.chapterId))).map((chId) => {
                      const chFirst = shotsList.find((s) => s.chapterId === chId)!;
                      return (
                        <option key={chId} value={chId}>
                          {chFirst.chapterTitle}
                        </option>
                      );
                    })}
                  </select>
                </div>
              )}

              <div className="space-y-1.5">
                <label htmlFor="exp-resolution" className="block text-xs font-medium text-[#A8A399]">
                  Resolución de salida (Master / Workprint)
                </label>
                <select
                  id="exp-resolution"
                  value={resolutionTier}
                  onChange={(e) => setResolutionTier(e.target.value as ResolutionTier)}
                  className="w-full rounded-md border border-[#2E323C] bg-[#121316] px-3 py-2 text-xs text-[#ECE8DF]"
                >
                  <option value="master_1080p">
                    Master Full HD ({aspectRatio === '9:16' ? '1080×1920' : aspectRatio === '1:1' ? '1080×1080' : '1920×1080'})
                  </option>
                  <option value="hd_720p">
                    Estándar HD ({aspectRatio === '9:16' ? '720×1280' : aspectRatio === '1:1' ? '960×960' : '1280×720'})
                  </option>
                  <option value="workprint_540p">
                    Workprint rápido ({aspectRatio === '9:16' ? '540×960' : aspectRatio === '1:1' ? '640×640' : '960×540'})
                  </option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="exp-aspect" className="block text-xs font-medium text-[#A8A399]">
                  Formato y relación de aspecto
                </label>
                <select
                  id="exp-aspect"
                  value={aspectRatio}
                  onChange={(e) => onChangeAspectRatio(e.target.value as '16:9' | '9:16' | '1:1')}
                  className="w-full rounded-md border border-[#2E323C] bg-[#121316] px-3 py-2 text-xs text-[#ECE8DF]"
                >
                  <option value="16:9">Horizontal 16:9 ({resolutionMap['16:9'].width}×{resolutionMap['16:9'].height})</option>
                  <option value="9:16">Vertical 9:16 ({resolutionMap['9:16'].width}×{resolutionMap['9:16'].height})</option>
                  <option value="1:1">Cuadrado 1:1 ({resolutionMap['1:1'].width}×{resolutionMap['1:1'].height})</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="exp-fps" className="block text-xs font-medium text-[#A8A399]">
                  Cuadros por segundo (FPS)
                </label>
                <select
                  id="exp-fps"
                  value={fps}
                  onChange={(e) => setFps(Number(e.target.value))}
                  className="w-full rounded-md border border-[#2E323C] bg-[#121316] px-3 py-2 text-xs text-[#ECE8DF]"
                >
                  <option value={24}>24 fps (Cine)</option>
                  <option value={30}>30 fps (Estándar)</option>
                  <option value={60}>60 fps (Fluido)</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label htmlFor="exp-quality" className="block text-xs font-medium text-[#A8A399]">
                  Calidad / Bitrate
                </label>
                <select
                  id="exp-quality"
                  value={quality}
                  onChange={(e) => setQuality(e.target.value as 'alta' | 'media' | 'ligera')}
                  className="w-full rounded-md border border-[#2E323C] bg-[#121316] px-3 py-2 text-xs text-[#ECE8DF]"
                >
                  <option value="alta">Alta (8.5 Mbps)</option>
                  <option value="media">Media (4.5 Mbps)</option>
                  <option value="ligera">Ligera (1.8 Mbps)</option>
                </select>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-1">
              <label className="flex items-center gap-2 text-xs text-[#C8C2B8]">
                <input
                  type="checkbox"
                  checked={includeSubtitles}
                  onChange={(e) => setIncludeSubtitles(e.target.checked)}
                  className="h-4 w-4 accent-[#B84432]"
                />
                Incrustar subtítulos sincronizados
              </label>
              <label className="flex items-center gap-2 text-xs text-[#C8C2B8]">
                <input
                  type="checkbox"
                  checked={includeCredits}
                  onChange={(e) => setIncludeCredits(e.target.checked)}
                  className="h-4 w-4 accent-[#B84432]"
                />
                Carátula de títulos inicial
              </label>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-4 border-t border-[#262930]">
              <span className="font-mono-tabular text-xs text-[#A8A399]">
                Rango {rangeStart.toFixed(1)}s – {rangeEnd.toFixed(1)}s ({Math.round((rangeEnd - rangeStart) * fps)} cuadros)
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {exporting && (
                  <button
                    type="button"
                    onClick={handleCancelExport}
                    className="px-3 py-2 text-xs font-medium rounded-md border border-[#353944] text-[#ECE8DF] hover:border-[#E07A5F] whitespace-nowrap shrink-0"
                  >
                    Cancelar
                  </button>
                )}
                <button
                  type="button"
                  disabled={exporting}
                  onClick={handleExportMp4}
                  className="px-4 py-2 text-xs font-semibold rounded-md bg-[#B84432] text-[#FAF7F2] hover:bg-[#a13a2a] disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  {exporting ? 'Exportando MP4...' : 'Exportar video MP4'}
                </button>
              </div>
            </div>

            {(exporting || exportStatus) && (
              <div className="space-y-1.5">
                <div className="h-1.5 w-full rounded bg-[#262930] overflow-hidden">
                  <div
                    className="h-full bg-[#B84432] transition-all"
                    style={{ width: `${exportProgress}%` }}
                  />
                </div>
                <p className="text-xs text-[#A8A399] font-mono-tabular">{exportStatus}</p>
              </div>
            )}

            {exportError && (
              <p className="text-xs text-[#E07A5F]">{exportError}</p>
            )}

            {exportedVideoUrl && (
              <div className="space-y-3 pt-2 border-t border-[#262930]">
                <video
                  src={exportedVideoUrl}
                  controls
                  playsInline
                  onError={() =>
                    setExportError(
                      'El navegador no pudo decodificar la vista previa del MP4; intenta exportar de nuevo.'
                    )
                  }
                  className="w-full max-h-56 rounded border border-[#2A2D35] bg-black"
                />
                {exportMediaQc && (
                  <div className="rounded border border-[#2A2D35] bg-[#121316] px-3 py-2 text-xs text-[#C8C2B8] font-mono-tabular flex flex-wrap gap-x-4 gap-y-1">
                    <span>QC FFprobe: {exportMediaQc.passed ? 'APROBADO' : 'REVISIÓN'}</span>
                    <span>{exportMediaQc.width}×{exportMediaQc.height}</span>
                    <span>{exportMediaQc.videoCodec.toUpperCase()} / {exportMediaQc.audioCodec.toUpperCase()}</span>
                    <span>{exportMediaQc.durationSec}s</span>
                    {exportMediaQc.meanVolumeDb !== undefined && (
                      <span>Volumen medio {exportMediaQc.meanVolumeDb} dBFS (pico {exportMediaQc.maxVolumeDb} dBFS)</span>
                    )}
                  </div>
                )}
                <a
                  href={exportedVideoUrl}
                  download="el-gato-negro-diorama.mp4"
                  className="inline-block px-4 py-2 text-xs font-medium rounded-md border border-[#353944] text-[#ECE8DF] hover:border-[#B84432]"
                >
                  Descargar archivo MP4
                </a>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Auditor Visual Multimodal (Gemini Vision + Telemetría 3D) y Comparativa Versión A vs Versión B */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <div className="lg:col-span-6 rounded-lg border border-[#2A2D35] bg-[#181A1F] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#ECE8DF]">
                Auditor Visual Automático y Ciclo de Corrección
              </h3>
              <p className="mt-0.5 text-xs text-[#9E998F]">
                Inspecciona el fotograma actual en 3D (anatomía, escenografía, PBR y luz) y ejecuta ajustes acotados automáticos.
              </p>
            </div>
            <button
              type="button"
              onClick={() => onChangeVisualTuning({ ...DEFAULT_VISUAL_TUNING })}
              className="px-2.5 py-1.5 text-xs rounded border border-[#353944] text-[#A8A399] hover:text-[#ECE8DF]"
            >
              Restablecer ajustes
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Ángulo para auditar"
              value={auditAngle}
              onChange={(e) => setAuditAngle(e.target.value as InspectionCameraId)}
              className="rounded-md border border-[#2E323C] bg-[#121316] px-2.5 py-1.5 text-xs text-[#ECE8DF]"
            >
              {INSPECTION_CAMERA_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>

            <button
              type="button"
              disabled={auditBusy}
              onClick={() => void handleRunVisualAuditCycle(false)}
              className="px-3 py-1.5 text-xs font-medium rounded-md border border-[#353944] text-[#ECE8DF] hover:border-[#B84432] disabled:opacity-45"
            >
              {auditBusy ? 'Evaluando...' : 'Evaluar fotograma'}
            </button>

            <button
              type="button"
              disabled={auditBusy}
              onClick={() => void handleRunVisualAuditCycle(true)}
              className="px-3 py-1.5 text-xs font-semibold rounded-md bg-[#B84432] text-[#FAF7F2] hover:bg-[#a13a2a] disabled:opacity-45"
            >
              {auditBusy ? 'Ajustando...' : 'Ciclo auto-corrección (máx. 3)'}
            </button>
          </div>

          {auditTech && (
            <div className="grid grid-cols-4 gap-2 border-y border-[#262930] py-2.5 text-xs">
              <div>
                <p className="text-[#8D887F]">Mallas 3D</p>
                <p className="font-mono-tabular font-semibold text-[#ECE8DF]">{auditTech.meshCount}</p>
              </div>
              <div>
                <p className="text-[#8D887F]">Normal + AO</p>
                <p className="font-mono-tabular font-semibold text-[#ECE8DF]">
                  {auditTech.pbrNormalMeshCount} / {auditTech.pbrAoMeshCount}
                </p>
              </div>
              <div>
                <p className="text-[#8D887F]">Encuadre</p>
                <p className="font-mono-tabular font-semibold text-[#ECE8DF]">
                  {auditTech.actorsFramedCount}/{auditTech.actorsVisibleCount}
                </p>
              </div>
              <div>
                <p className="text-[#8D887F]">Puntaje técnico</p>
                <p className="font-mono-tabular font-semibold text-[#52B788]">{auditTech.technicalScore}/100</p>
              </div>
            </div>
          )}

          {auditVerdict && (
            <div className="space-y-2 border-t border-[#262930] pt-3 text-xs">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-[#ECE8DF]">
                  Evaluación Gemini Vision: {Math.round(auditVerdict.overallScore)}/100
                </span>
                <span className={auditVerdict.approved ? 'text-[#52B788]' : 'text-[#E07A5F]'}>
                  {auditVerdict.approved ? 'APROBADO' : 'MEJORABLE'}
                </span>
              </div>
              <p className="text-[#C8C2B8]">{auditVerdict.summary}</p>
              <div className="grid grid-cols-5 gap-1.5 font-mono-tabular text-[11px] text-[#A8A399]">
                <span>Pers: {Math.round(auditVerdict.categoryScores.characters)}</span>
                <span>Set: {Math.round(auditVerdict.categoryScores.environment)}</span>
                <span>PBR: {Math.round(auditVerdict.categoryScores.materials)}</span>
                <span>Luz: {Math.round(auditVerdict.categoryScores.lighting)}</span>
                <span>Rend: {Math.round(auditVerdict.categoryScores.render)}</span>
              </div>
            </div>
          )}

          {auditLogs.length > 0 && (
            <ul className="space-y-1.5 border-t border-[#262930] pt-2 text-xs text-[#A8A399]">
              {auditLogs.map((log) => (
                <li key={log.cycle} className="space-y-0.5">
                  <span className="font-mono-tabular text-[#ECE8DF]">
                    Ciclo {log.cycle}: {Math.round(log.beforeScore)} → {Math.round(log.afterScore)}
                  </span>
                  {log.appliedCorrections.length > 0 && (
                    <p className="text-[11px] text-[#8D887F]">{log.appliedCorrections.join(' · ')}</p>
                  )}
                </li>
              ))}
            </ul>
          )}

          {auditError && <p className="text-xs text-[#E07A5F]">{auditError}</p>}
        </div>

        <div className="lg:col-span-6 rounded-lg border border-[#2A2D35] bg-[#181A1F] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="text-base font-semibold text-[#ECE8DF]">
                Comparativa Versión A vs Versión B (5 Ángulos)
              </h3>
              <p className="mt-0.5 text-xs text-[#9E998F]">
                Contrasta la geometría original (A) frente a la reconstrucción anatómica, escenográfica y PBR (B).
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <select
                aria-label="Versión activa en visor"
                value={versionMode}
                onChange={(e) => onChangeVersionMode(e.target.value as DioramaVersionMode)}
                className="rounded-md border border-[#2E323C] bg-[#121316] px-2.5 py-1.5 text-xs text-[#ECE8DF]"
              >
                <option value="reconstructed">Visor: Versión B (Reconstruida)</option>
                <option value="classic">Visor: Versión A (Original)</option>
              </select>
              <button
                type="button"
                disabled={abBusy}
                onClick={() => void handleCaptureAbAngles()}
                className="px-3 py-1.5 text-xs font-semibold rounded-md border border-[#B84432] bg-[#241918] text-[#FAF7F2] hover:bg-[#B84432] disabled:opacity-45"
              >
                {abBusy ? 'Capturando...' : 'Comparar 5 ángulos'}
              </button>
            </div>
          </div>

          {abError && <p className="text-xs text-[#E07A5F]">{abError}</p>}

          {abComparisons.length === 0 ? (
            <p className="text-xs text-[#8D887F]">
              Pulsa «Comparar 5 ángulos» para renderizar en vivo las 5 vistas obligatorias (General, Plano medio, Primer plano rostro, Detalle PBR y Vista general del set) de Versión A y Versión B.
            </p>
          ) : (
            <div className="space-y-4 max-h-[420px] overflow-y-auto pr-1">
              {abComparisons.map((item) => (
                <div key={item.id} className="space-y-1.5 border-t border-[#262930] pt-3 first:border-t-0 first:pt-0">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-semibold text-[#ECE8DF]">{item.label}</span>
                    <span className="font-mono-tabular text-[11px] text-[#A8A399]">
                      Mallas A: {item.classicTech.meshCount} · Mallas B: {item.reconstructedTech.meshCount}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <figure className="space-y-1">
                      <img
                        src={item.classicUrl}
                        alt={`Versión A - ${item.label}`}
                        className="w-full rounded border border-[#2A2D35] bg-black"
                      />
                      <figcaption className="text-[11px] text-[#8D887F]">
                        Versión A (Original) · {item.classicTech.technicalScore}/100
                      </figcaption>
                    </figure>
                    <figure className="space-y-1">
                      <img
                        src={item.reconstructedUrl}
                        alt={`Versión B - ${item.label}`}
                        className="w-full rounded border border-[#52B788]/50 bg-black"
                      />
                      <figcaption className="text-[11px] text-[#52B788]">
                        Versión B (Reconstruida) · {item.reconstructedTech.technicalScore}/100
                      </figcaption>
                    </figure>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Comparativa Cinematográfica Antes vs. Después (Motor Clásico vs. Motor de Dirección IA) */}
      <div className="rounded-lg border border-[#2A2D35] bg-[#181A1F] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h3 className="text-base font-semibold text-[#ECE8DF]">
              Comparativa Motor de Dirección (Antes vs. Después)
            </h3>
            <p className="mt-0.5 text-xs text-[#9E998F]">
              Contrasta la cámara fija al pecho y pose estática anterior (Antes) frente a la dirección cinematográfica real con actuación facial, diálogo y Bokeh DOF (Después).
            </p>
          </div>
          <button
            type="button"
            disabled={dirCompBusy}
            onClick={handleCaptureDirectorBeforeAfter}
            className="px-3.5 py-2 text-xs font-semibold rounded-md bg-[#B84432] text-[#FAF7F2] hover:bg-[#a13a2a] disabled:opacity-45 whitespace-nowrap shrink-0"
          >
            {dirCompBusy ? 'Capturando comparativa...' : 'Capturar Antes vs. Después'}
          </button>
        </div>

        {dirCompError && <p className="text-xs text-[#E07A5F]">{dirCompError}</p>}

        {dirComparisons.length === 0 ? (
          <p className="text-xs text-[#8D887F]">
            Pulsa «Capturar Antes vs. Después» para renderizar en vivo 4 instantes clave (PG Salón, Diálogo OTS, PP Narrador con Dolly Zoom y Plano Detalle con Rack Focus).
          </p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {dirComparisons.map((item) => (
              <div key={item.id} className="rounded border border-[#262930] bg-[#121316] p-3 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-semibold text-[#ECE8DF]">{item.label}</span>
                  <span className="font-mono-tabular text-[11px] text-[#8D887F]">t = {item.t.toFixed(1)}s</span>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <figure className="space-y-1">
                    <img
                      src={item.beforeUrl}
                      alt={`Antes - ${item.label}`}
                      className="w-full rounded border border-[#2A2D35] bg-black"
                    />
                    <figcaption className="text-[11px] text-[#8D887F]">{item.beforeLabel}</figcaption>
                  </figure>
                  <figure className="space-y-1">
                    <img
                      src={item.afterUrl}
                      alt={`Después - ${item.label}`}
                      className="w-full rounded border border-[#52B788]/50 bg-black"
                    />
                    <figcaption className="text-[11px] text-[#52B788]">{item.afterLabel}</figcaption>
                  </figure>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}
