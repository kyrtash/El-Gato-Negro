import { clamp } from '../diorama/geometry';
import { getShotAtTime } from './timeline';
import { SHOTS, type SetId, type ShotSpec } from './productionData';
import { evaluateShotTransition } from '../cinema/suspenseTransitions';
import {
  ALL_FOLEY_KINDS,
  ALL_SET_IDS,
  mapSpanishFoleyCueToKind,
  synthesizeFoleyBuffer,
  synthesizeSetAmbienceLoop,
  type FoleyCueKind,
} from './cinematicAudioDsp';
export {
  ALL_FOLEY_KINDS,
  ALL_SET_IDS,
  mapSpanishFoleyCueToKind,
  synthesizeFoleyBuffer,
  synthesizeSetAmbienceLoop,
  type FoleyCueKind,
};
import {
  buildLockedSpeakerVoiceMap,
  clampSpeakerSpeechParams,
  estimateExpressiveSpeechMs,
  estimateNarrationDurationSec,
  getEmotionDirection,
  retimeShotsToRespectNarrations,
  SHOT_EMOTION_DIRECTION,
  SPEAKER_VOICE_CAST,
  splitExpressiveClauses,
  type EmotionMoodCurve,
  type ExpressiveClause,
  type ShotEmotionProfile,
  type SpeakerVoiceSpec,
} from './narrationTiming';
export {
  buildLockedSpeakerVoiceMap,
  clampSpeakerSpeechParams,
  estimateExpressiveSpeechMs,
  estimateNarrationDurationSec,
  getEmotionDirection,
  retimeShotsToRespectNarrations,
  SHOT_EMOTION_DIRECTION,
  SPEAKER_VOICE_CAST,
  splitExpressiveClauses,
  type EmotionMoodCurve,
  type ExpressiveClause,
  type ShotEmotionProfile,
  type SpeakerVoiceSpec,
};
import {
  buildCanonicalVoiceKey,
  buildShotVoiceKey,
  evaluateAutoResumeState,
  getMissingVoiceShots,
  isValidVoiceCacheKey,
  matchShotIdFromFilename,
  type GeminiQuotaScope,
} from './voiceCacheKey';
import {
  getVoiceClipFromIdb,
  loadAllVoiceClipsFromIdb,
  saveVoiceClipToIdb,
} from './voiceCacheDb';
import {
  buildWavZipArchive,
  extractFilesFromZip,
  validateWavIntegrity,
} from './wavArchive';

function base64ToUint8Array(b64: string): Uint8Array | null {
  const clean = b64.includes(',') ? b64.split(',').pop() || '' : b64;
  if (!clean) return null;
  try {
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return bytes;
  } catch {
    return null;
  }
}

function uint8ArrayToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export interface AudioMixSettings {
  masterVolume: number; // 0..1
  musicEnabled: boolean;
  musicVolume: number; // 0..1
  foleyVolume: number; // 0..1
  ambienceEnabled?: boolean;
  ambienceVolume?: number; // 0..1
  narrationEnabled: boolean;
  voiceVolume: number; // 0..1
}

export const DEFAULT_AUDIO_MIX: AudioMixSettings = {
  masterVolume: 0.85,
  musicEnabled: true,
  musicVolume: 0.5,
  foleyVolume: 0.78,
  ambienceEnabled: true,
  ambienceVolume: 0.45,
  narrationEnabled: true,
  voiceVolume: 0.95,
};

export interface OrderedFoleyEvent {
  key: string;
  shotId: string;
  t: number;
  kind: FoleyCueKind;
  amp: number;
  priority: 'action' | 'atmosphere';
}

function findBeatShot(shotsList: ShotSpec[], beatId: string, preferLast = false): ShotSpec | undefined {
  if (preferLast) {
    for (let i = shotsList.length - 1; i >= 0; i--) {
      const s = shotsList[i];
      if ((s.storyBeatRef ?? s.id) === beatId) return s;
    }
    return undefined;
  }
  return shotsList.find((s) => (s.storyBeatRef ?? s.id) === beatId);
}

/**
 * Builds a clean, ordered, collision-free Foley & dramatic cue timeline aligned to film action:
 * - Precision dramatic impacts fire once at the exact visual frame (never prematurely at shot start)
 * - Establishing cues wait until after fade-in and skip redundant triggers on continuous PDF paragraphs
 * - Background cues stay spaced (>= 3.0s) and never collide within 1.25s of primary action cues
 */
export function buildOrderedMovieFoleyEvents(shotsList: ShotSpec[] = SHOTS): OrderedFoleyEvent[] {
  const list = shotsList.length > 0 ? shotsList : SHOTS;
  const events: OrderedFoleyEvent[] = [];
  const actionKindsByShotId = new Map<string, Set<FoleyCueKind>>();

  const addAction = (
    key: string,
    beatId: string,
    frac: number,
    kind: FoleyCueKind,
    amp: number,
    preferLast = false
  ) => {
    const target = findBeatShot(list, beatId, preferLast);
    if (!target) return;
    const dur = Math.max(0.5, target.tEnd - target.tStart);
    const t = Number((target.tStart + dur * clamp(frac, 0.05, 0.92)).toFixed(3));
    events.push({ key, shotId: target.id, t, kind, amp, priority: 'action' });
    let kindSet = actionKindsByShotId.get(target.id);
    if (!kindSet) {
      kindSet = new Set<FoleyCueKind>();
      actionKindsByShotId.set(target.id, kindSet);
    }
    kindSet.add(kind);
  };

  // Precision story-frame dramatic actions (each fires once on the exact visual beat)
  addAction('act_shove_s05', 's05', 0.54, 'collapse', 0.84);
  addAction('act_bottle_s05', 's05', 0.62, 'glass', 0.76);
  addAction('act_knife_s06', 's06', 0.63, 'slash', 0.94);
  addAction('act_rope_s08', 's08', 0.24, 'rope', 0.86);
  addAction('act_fire_s09', 's09', 0.14, 'fire', 0.9);
  addAction('act_beam_s09', 's09', 0.56, 'collapse', 0.68);
  addAction('act_axe_s17', 's17', 0.54, 'axe', 0.98);
  addAction('act_tap_s21', 's21', 0.52, 'tap', 0.94);
  addAction('act_wail_s22', 's22', 0.16, 'shriek', 0.94);
  addAction('act_collapse_s23', 's23', 0.14, 'collapse', 0.98);
  addAction('act_final_shriek_s24', 's24', 0.18, 'shriek', 0.9);
  addAction('act_final_chime_s24', 's24', 0.78, 'chime', 0.82, true);

  for (let i = 0; i < list.length; i++) {
    const shot = list[i];
    const prev = i > 0 ? list[i - 1] : null;
    const dur = Math.max(0.5, shot.tEnd - shot.tStart);

    // Same-scene continuation paragraphs in Integral PDF edition keep focus on narration without restarting cues
    const sameSceneContinuation =
      Boolean(prev) &&
      Boolean(prev!.storyBeatRef) &&
      prev!.storyBeatRef === shot.storyBeatRef &&
      prev!.chapterId === shot.chapterId;
    if (sameSceneContinuation) continue;

    const actionKinds = actionKindsByShotId.get(shot.id);
    const seenInShot = new Set<FoleyCueKind>();
    const rawCues = shot.foleyCues ?? [];
    const candidateKinds: FoleyCueKind[] = [];

    for (const raw of rawCues) {
      const kind = mapSpanishFoleyCueToKind(raw);
      if (actionKinds?.has(kind)) continue;
      if (seenInShot.has(kind)) continue;
      seenInShot.add(kind);
      candidateKinds.push(kind);
    }

    const firstDelay = shot.transitionIn === 'fundido_negro' ? 0.88 : 0.48;
    const offsets = [firstDelay, firstDelay + 3.2];

    for (let cIdx = 0; cIdx < Math.min(2, candidateKinds.length); cIdx++) {
      const cueAt = Number((shot.tStart + offsets[cIdx]).toFixed(3));
      if (cueAt > shot.tEnd - 1.15) continue;
      if (dur < 4.5 && cIdx > 0) continue;

      const collidesWithAction = events.some(
        (ev) => ev.priority === 'action' && Math.abs(ev.t - cueAt) < 1.25
      );
      if (collidesWithAction) continue;

      events.push({
        key: `shot_${shot.id}_c${cIdx}_${candidateKinds[cIdx]}`,
        shotId: shot.id,
        t: cueAt,
        kind: candidateKinds[cIdx],
        amp: cIdx === 0 ? 0.56 : 0.38,
        priority: 'atmosphere',
      });
    }
  }

  return events.sort((a, b) => a.t - b.t);
}

/**
 * Live Web Audio gothic chamber orchestra + heartbeat + acoustic physical-modeling foley
 * + multi-layered set ambience beds + hybrid Gemini Expressive TTS / Web Speech engine.
 */
export class StudioAudioEngine {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private musicGain: GainNode | null = null;
  private foleyGain: GainNode | null = null;
  private ambienceMasterGain: GainNode | null = null;
  private voiceGain: GainNode | null = null;
  private padOsc1: OscillatorNode | null = null;
  private padOsc2: OscillatorNode | null = null;
  private padFilter: BiquadFilterNode | null = null;
  private activeAmbientSet: SetId | null = null;
  private activeAmbientSource: AudioBufferSourceNode | null = null;
  private activeAmbientSlotGain: GainNode | null = null;
  private previewAmbientSource: AudioBufferSourceNode | null = null;
  private previewAmbientGain: GainNode | null = null;
  private foleyBufferCache = new Map<string, AudioBuffer>();
  private setAmbienceBufferCache = new Map<SetId, AudioBuffer>();
  private foleyVariationCounter = 0;
  private fadeAmbFactor = 1.0;

  private activeMix: AudioMixSettings = { ...DEFAULT_AUDIO_MIX };
  private isPlayingState = false;
  private currentTimeRef = 0;
  private prevPlaybackT = -1;
  private lastShotId = '';
  private firedCueKeys = new Set<string>();
  private lastMusicStep = -1;
  private musicStepIdx = 0;
  private musicTimerId = 0;

  private geminiAvailable: boolean | null = null;
  private quotaExhausted = false;
  private quotaCooldownUntilMs = 0;
  private quotaScope: GeminiQuotaScope = 'unknown';
  private probePromise: Promise<void> | null = null;
  private hydratePromise: Promise<void> | null = null;
  private lockedVoiceSignatures: Partial<Record<ShotSpec['speaker'], { name: string; lang: string }>> = {};
  private onVoicesChangedHandler: (() => void) | null = null;
  private ttsBase64Cache = new Map<string, string>();
  private ttsAudioCache = new Map<string, AudioBuffer>();
  private ttsDurationSecCache = new Map<string, number>();
  private ttsPending = new Set<string>();
  private cacheListeners = new Set<() => void>();
  private batchRecording = false;
  private batchProgress = 0;
  private batchStatus = '';
  private batchError: string | null = null;
  private autoResumeEnabled = true;
  private waitingForAutoResume = false;
  private autoResumeTimerId = 0;
  private lastProbeAtMs = 0;
  private onVisibilityHandler: (() => void) | null = null;
  private disposed = false;
  private activeVoiceSource: AudioBufferSourceNode | null = null;
  private voiceDuckingUntil = 0;
  private speechGenId = 0;
  private clausePauseTimerId = 0;
  private inClausePause = false;
  private speakingShotId: string | null = null;
  private isVoicePlaying = false;
  private voiceStartedAtMs = 0;
  private voiceMaxHoldMs = 16000;
  private activeShots: ShotSpec[] = SHOTS;
  private orderedFoleyEvents: OrderedFoleyEvent[] = buildOrderedMovieFoleyEvents(SHOTS);

  constructor() {
    if (typeof window !== 'undefined') {
      this.probePromise = this.probeGeminiTts();
      this.hydratePromise = this.hydrateCachedVoices();
      if ('speechSynthesis' in window) {
        try {
          this.refreshLockedVoices(false);
          this.onVoicesChangedHandler = () => {
            this.refreshLockedVoices(false);
          };
          window.speechSynthesis.addEventListener('voiceschanged', this.onVoicesChangedHandler);
        } catch {
          // ignore
        }
      }
      if (typeof document !== 'undefined') {
        this.onVisibilityHandler = () => {
          if (document.visibilityState === 'visible') {
            this.scheduleAutoResume();
          }
        };
        document.addEventListener('visibilitychange', this.onVisibilityHandler);
      }
    }
  }

  private notifyCacheListeners() {
    for (const cb of this.cacheListeners) {
      try {
        cb();
      } catch {
        // ignore listener failure
      }
    }
  }

  subscribeVoiceCache(listener: () => void): () => void {
    this.cacheListeners.add(listener);
    return () => {
      this.cacheListeners.delete(listener);
    };
  }

  setActiveShots(shots: ShotSpec[]) {
    const next = shots.length > 0 ? shots : SHOTS;
    if (next === this.activeShots) return;
    const sameSequence =
      next.length === this.activeShots.length &&
      next.every((s, idx) => {
        const prev = this.activeShots[idx];
        return prev && prev.id === s.id && prev.spokenText === s.spokenText;
      });
    this.activeShots = next;
    this.orderedFoleyEvents = buildOrderedMovieFoleyEvents(next);
    if (sameSequence) {
      return;
    }
    this.lastShotId = '';
    this.prevPlaybackT = -1;
    this.firedCueKeys.clear();
    this.stopActiveVoice();
    this.notifyCacheListeners();
  }

  private resolveCachedKeyDurationSec(cacheKey: string): number | null {
    const decoded = this.ttsAudioCache.get(cacheKey);
    if (decoded && Number.isFinite(decoded.duration) && decoded.duration > 0) {
      this.ttsDurationSecCache.set(cacheKey, decoded.duration);
      return decoded.duration;
    }
    const memo = this.ttsDurationSecCache.get(cacheKey);
    if (typeof memo === 'number' && memo > 0) {
      return memo;
    }
    const b64 = this.ttsBase64Cache.get(cacheKey);
    if (!b64) return null;
    const bytes = base64ToUint8Array(b64);
    if (!bytes) return null;
    const integrity = validateWavIntegrity(bytes);
    if (integrity.valid && integrity.durationSec > 0) {
      this.ttsDurationSecCache.set(cacheKey, integrity.durationSec);
      return integrity.durationSec;
    }
    return null;
  }

  getMeasuredVoiceDurationsSec(): Record<string, number> {
    const out: Record<string, number> = {};
    for (const shot of this.activeShots) {
      const key = buildShotVoiceKey(shot);
      const dur = this.resolveCachedKeyDurationSec(key);
      if (typeof dur === 'number' && dur > 0) {
        out[shot.id] = dur;
      }
    }
    return out;
  }

  getSavedShotIds(): Set<string> {
    const ids = new Set<string>();
    for (const shot of this.activeShots) {
      const key = buildShotVoiceKey(shot);
      if (this.ttsBase64Cache.has(key)) {
        ids.add(shot.id);
      }
    }
    return ids;
  }

  getSavedCount(): number {
    return this.getSavedShotIds().size;
  }

  getTotalShotsCount(): number {
    return this.activeShots.length;
  }

  getSavedWavBase64Map(): Record<string, string> {
    const result: Record<string, string> = {};
    for (const shot of this.activeShots) {
      const b64 = this.ttsBase64Cache.get(buildShotVoiceKey(shot));
      if (b64) {
        result[shot.id] = b64;
      }
    }
    return result;
  }

  isGeminiTtsAvailable(): boolean | null {
    return this.geminiAvailable;
  }

  isQuotaExhausted(): boolean {
    if (this.quotaCooldownUntilMs > 0 && Date.now() >= this.quotaCooldownUntilMs) {
      this.quotaExhausted = false;
      this.quotaCooldownUntilMs = 0;
      this.quotaScope = 'unknown';
    }
    return this.quotaExhausted;
  }

  getQuotaCooldownUntilMs(): number {
    return this.quotaCooldownUntilMs;
  }

  getQuotaScope(): GeminiQuotaScope {
    return this.quotaScope;
  }

  isBatchRecording(): boolean {
    return this.batchRecording;
  }

  isAutoResumeEnabled(): boolean {
    return this.autoResumeEnabled;
  }

  getBatchState(): {
    recording: boolean;
    progress: number;
    status: string;
    error: string | null;
    autoResumeEnabled: boolean;
  } {
    return {
      recording: this.batchRecording,
      progress: this.batchProgress,
      status: this.batchStatus,
      error: this.batchError,
      autoResumeEnabled: this.autoResumeEnabled,
    };
  }

  setAutoResumeEnabled(enabled: boolean): void {
    this.autoResumeEnabled = enabled;
    if (!enabled) {
      this.waitingForAutoResume = false;
      this.clearAutoResumeTimer();
      if (this.quotaExhausted && this.getSavedCount() < this.activeShots.length) {
        this.batchStatus =
          'Continuación automática pausada; pulsa "Grabar voces faltantes" cuando quieras reanudar.';
      }
    } else {
      if (this.quotaExhausted && this.getSavedCount() < this.activeShots.length) {
        this.waitingForAutoResume = true;
        this.batchStatus =
          'Espera automática activa: continuará automáticamente al terminar el contador.';
      }
      this.scheduleAutoResume();
    }
    this.notifyCacheListeners();
  }

  private clearAutoResumeTimer() {
    if (this.autoResumeTimerId && typeof window !== 'undefined') {
      window.clearTimeout(this.autoResumeTimerId);
    }
    this.autoResumeTimerId = 0;
  }

  private scheduleAutoResume() {
    this.clearAutoResumeTimer();
    if (this.disposed || typeof window === 'undefined') return;
    const missingCount = this.activeShots.length - this.getSavedCount();
    const plan = evaluateAutoResumeState({
      autoResumeEnabled: this.autoResumeEnabled,
      quotaExhausted: this.quotaExhausted || this.waitingForAutoResume,
      quotaCooldownUntilMs: this.quotaCooldownUntilMs,
      missingCount,
      geminiAvailable: this.geminiAvailable,
      isBatchRecording: this.batchRecording,
    });
    if (plan.action === 'none') return;
    const waitMs = plan.action === 'schedule' ? Math.min(plan.delayMs, 15000) : 50;
    this.autoResumeTimerId = window.setTimeout(() => {
      this.autoResumeTimerId = 0;
      void this.handleAutoResumeTick();
    }, waitMs);
  }

  private async handleAutoResumeTick() {
    if (this.disposed || !this.autoResumeEnabled || this.batchRecording) return;
    if (this.hydratePromise) {
      await this.hydratePromise.catch(() => {});
    }
    if (this.disposed || !this.autoResumeEnabled || this.batchRecording) return;
    if (this.getSavedCount() >= this.activeShots.length) {
      this.waitingForAutoResume = false;
      return;
    }

    if (this.quotaCooldownUntilMs > Date.now()) {
      this.scheduleAutoResume();
      return;
    }

    if (Date.now() - this.lastProbeAtMs > 500 || this.quotaExhausted) {
      await this.probeGeminiTts();
    }
    if (this.disposed || !this.autoResumeEnabled || this.batchRecording) return;
    if (this.getSavedCount() >= this.activeShots.length || this.geminiAvailable === false) {
      this.waitingForAutoResume = false;
      return;
    }

    if (this.quotaExhausted && this.quotaCooldownUntilMs > Date.now()) {
      this.scheduleAutoResume();
      return;
    }

    if (!this.waitingForAutoResume) return;

    this.waitingForAutoResume = false;
    this.quotaExhausted = false;
    this.quotaCooldownUntilMs = 0;
    this.quotaScope = 'unknown';
    this.batchError = null;
    this.batchStatus = 'Tiempo de espera terminado: reanudando grabación automática...';
    this.notifyCacheListeners();
    void this.recordMissingVoices();
  }

  async refreshTtsStatus(): Promise<{
    geminiAvailable: boolean | null;
    cooldownRemainingSec: number;
    quotaScope: GeminiQuotaScope;
  }> {
    await this.probeGeminiTts();
    const remaining =
      this.quotaCooldownUntilMs > Date.now()
        ? Math.ceil((this.quotaCooldownUntilMs - Date.now()) / 1000)
        : 0;
    this.scheduleAutoResume();
    return {
      geminiAvailable: this.geminiAvailable,
      cooldownRemainingSec: remaining,
      quotaScope: this.quotaScope,
    };
  }

  async exportVerifiedWavArchive(): Promise<{
    zipBlob: Blob | null;
    verifiedCount: number;
    skippedCount: number;
    totalDurationSec: number;
    error?: string;
  }> {
    if (this.hydratePromise) {
      await this.hydratePromise.catch(() => {});
    }

    const zipEntries: Array<{ filename: string; data: Uint8Array }> = [];
    let skippedCount = 0;
    let totalDurationSec = 0;

    for (const shot of this.activeShots) {
      const key = buildShotVoiceKey(shot);
      const b64 = this.ttsBase64Cache.get(key);
      if (!b64) continue;

      const bytes = base64ToUint8Array(b64);
      if (!bytes) {
        skippedCount++;
        continue;
      }

      const integrity = validateWavIntegrity(bytes);
      if (!integrity.valid) {
        skippedCount++;
        continue;
      }

      if (this.ctx) {
        try {
          const decoded = await this.ctx.decodeAudioData(toArrayBuffer(bytes));
          if (!decoded || decoded.duration < 0.35) {
            skippedCount++;
            continue;
          }
        } catch {
          skippedCount++;
          continue;
        }
      }

      const safeSpeaker = shot.speaker.replace(/[^a-zA-Z0-9_-]/g, '');
      zipEntries.push({
        filename: `${shot.id}_${safeSpeaker}.wav`,
        data: bytes,
      });
      totalDurationSec += integrity.durationSec;
    }

    if (!zipEntries.length) {
      return {
        zipBlob: null,
        verifiedCount: 0,
        skippedCount,
        totalDurationSec: 0,
        error: 'No se encontraron clips WAV íntegros y reproducibles para descargar.',
      };
    }

    const zipBytes = buildWavZipArchive(zipEntries);
    const zipBuffer = zipBytes.buffer.slice(zipBytes.byteOffset, zipBytes.byteOffset + zipBytes.byteLength) as ArrayBuffer;
    return {
      zipBlob: new Blob([zipBuffer], { type: 'application/zip' }),
      verifiedCount: zipEntries.length,
      skippedCount,
      totalDurationSec,
    };
  }

  async importVoiceBackupFiles(files: FileList | File[]): Promise<{
    imported: number;
    skipped: number;
    verifiedDurationSec: number;
    savedCount: number;
    totalShots: number;
    error?: string;
  }> {
    const fileArr = Array.from(files ?? []);
    if (!fileArr.length) {
      return {
        imported: 0,
        skipped: 0,
        verifiedDurationSec: 0,
        savedCount: this.getSavedCount(),
        totalShots: this.activeShots.length,
        error: 'No se seleccionó ningún archivo.',
      };
    }

    const validShotKeyToShot = new Map(this.activeShots.map((s) => [buildShotVoiceKey(s), s]));
    const shotById = new Map(this.activeShots.map((s) => [s.id.toLowerCase(), s]));

    const persistVerifiedBytes = async (shot: ShotSpec, bytes: Uint8Array): Promise<number> => {
      const check = validateWavIntegrity(bytes);
      if (!check.valid) return 0;

      if (this.ctx) {
        try {
          const decoded = await this.ctx.decodeAudioData(toArrayBuffer(bytes));
          if (!decoded || decoded.duration < 0.35) return 0;
        } catch {
          return 0;
        }
      }

      const cleanB64 = uint8ArrayToBase64(bytes);
      const key = buildShotVoiceKey(shot);
      this.ttsBase64Cache.set(key, cleanB64);
      this.ttsAudioCache.delete(key);
      await saveVoiceClipToIdb({
        key,
        shotId: shot.id,
        speaker: shot.speaker,
        musicCue: shot.musicCue,
        mimeType: 'audio/wav',
        wavBase64: cleanB64,
        byteLength: bytes.byteLength,
        updatedAt: Date.now(),
      });
      try {
        await fetch('/api/tts/cache/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            key,
            shotId: shot.id,
            speaker: shot.speaker,
            musicCue: shot.musicCue,
            audioBase64: cleanB64,
          }),
        });
      } catch {
        // IndexedDB persistence already succeeded
      }
      return check.durationSec;
    };

    let imported = 0;
    let skipped = 0;
    let verifiedDurationSec = 0;

    for (const file of fileArr) {
      const lowerName = file.name.toLowerCase();
      if (
        lowerName.endsWith('.zip') ||
        file.type === 'application/zip' ||
        file.type === 'application/x-zip-compressed'
      ) {
        if (file.size > 120 * 1024 * 1024) {
          skipped++;
          continue;
        }
        try {
          const zipBytes = new Uint8Array(await file.arrayBuffer());
          const entries = await extractFilesFromZip(zipBytes);
          for (const entry of entries) {
            if (!entry.filename.toLowerCase().endsWith('.wav')) continue;
            const matchedShotId = matchShotIdFromFilename(entry.filename);
            const targetShot = matchedShotId ? shotById.get(matchedShotId) : undefined;
            if (!targetShot) {
              skipped++;
              continue;
            }
            const dur = await persistVerifiedBytes(targetShot, entry.data);
            if (dur > 0) {
              imported++;
              verifiedDurationSec += dur;
            } else {
              skipped++;
            }
          }
        } catch {
          skipped++;
        }
      } else if (lowerName.endsWith('.wav') || file.type === 'audio/wav' || file.type === 'audio/x-wav') {
        if (file.size <= 44 || file.size > 15 * 1024 * 1024) {
          skipped++;
          continue;
        }
        const matchedShotId = matchShotIdFromFilename(file.name);
        const targetShot = matchedShotId ? shotById.get(matchedShotId) : undefined;
        if (!targetShot) {
          skipped++;
          continue;
        }
        const bytes = new Uint8Array(await file.arrayBuffer());
        const dur = await persistVerifiedBytes(targetShot, bytes);
        if (dur > 0) {
          imported++;
          verifiedDurationSec += dur;
        } else {
          skipped++;
        }
      } else if (lowerName.endsWith('.json') || file.type === 'application/json') {
        if (file.size > 45 * 1024 * 1024) {
          skipped++;
          continue;
        }
        try {
          const parsed = JSON.parse(await file.text()) as {
            clips?: Array<{ key?: string; shotId?: string; audioBase64?: string }>;
          };
          const clips = Array.isArray(parsed.clips) ? parsed.clips : [];
          for (const clip of clips) {
            const key = String(clip.key || '');
            const byKey = isValidVoiceCacheKey(key) ? validShotKeyToShot.get(key) : undefined;
            const byId = clip.shotId ? shotById.get(String(clip.shotId).toLowerCase()) : undefined;
            const targetShot = byKey ?? byId;
            const bytes = typeof clip.audioBase64 === 'string' ? base64ToUint8Array(clip.audioBase64) : null;
            if (!targetShot || !bytes) {
              skipped++;
              continue;
            }
            const dur = await persistVerifiedBytes(targetShot, bytes);
            if (dur > 0) {
              imported++;
              verifiedDurationSec += dur;
            } else {
              skipped++;
            }
          }
        } catch {
          skipped++;
        }
      } else {
        skipped++;
      }
    }

    if (this.getSavedCount() >= this.activeShots.length) {
      this.waitingForAutoResume = false;
      this.clearAutoResumeTimer();
      this.batchError = null;
      this.batchProgress = 100;
      this.batchStatus = 'Todos los planos de la obra ya están guardados.';
    } else {
      this.scheduleAutoResume();
    }
    this.notifyCacheListeners();
    return {
      imported,
      skipped,
      verifiedDurationSec,
      savedCount: this.getSavedCount(),
      totalShots: this.activeShots.length,
      ...(imported === 0
        ? {
            error:
              'No se importó ningún clip WAV íntegro. Sube el archivo .zip descargado o archivos .wav nombrados con su plano (ej. s01.wav).',
          }
        : {}),
    };
  }

  private async hydrateCachedVoices() {
    try {
      // 1. Hydrate from IndexedDB first (zero network or Gemini calls), verifying integrity
      const idbClips = await loadAllVoiceClipsFromIdb();
      for (const clip of idbClips) {
        if (clip.key && clip.wavBase64 && !this.ttsBase64Cache.has(clip.key)) {
          const bytes = base64ToUint8Array(clip.wavBase64);
          if (bytes && validateWavIntegrity(bytes).valid) {
            this.ttsBase64Cache.set(clip.key, clip.wavBase64);
          }
        }
      }
      if (idbClips.length > 0) {
        this.notifyCacheListeners();
      }

      // 2. Check server disk cache index (reads local disk only — zero Gemini quota consumed)
      const res = await fetch('/api/tts/cache');
      if (!res.ok) return;
      const data = (await res.json()) as {
        clips?: Array<{ key: string; shotId: string; speaker: string; musicCue: string; byteLength: number }>;
      };
      const diskClips = Array.isArray(data.clips) ? data.clips : [];
      const diskKeys = new Set(diskClips.map((c) => c.key));

      // Pull any disk clip missing in IndexedDB into IndexedDB + memory
      let pulledAny = false;
      for (const item of diskClips) {
        if (this.ttsBase64Cache.has(item.key)) continue;
        try {
          const clipRes = await fetch(`/api/tts/cache/${encodeURIComponent(item.key)}`);
          if (!clipRes.ok) continue;
          const clipData = (await clipRes.json()) as { available?: boolean; audioBase64?: string };
          if (clipData.available && clipData.audioBase64) {
            this.ttsBase64Cache.set(item.key, clipData.audioBase64);
            await saveVoiceClipToIdb({
              key: item.key,
              shotId: item.shotId,
              speaker: item.speaker,
              musicCue: item.musicCue,
              mimeType: 'audio/wav',
              wavBase64: clipData.audioBase64,
              byteLength: item.byteLength || clipData.audioBase64.length,
              updatedAt: Date.now(),
            });
            pulledAny = true;
          }
        } catch {
          // ignore individual clip hydration failure
        }
      }
      if (pulledAny) {
        this.notifyCacheListeners();
      }

      // Mirror any IndexedDB shot clip back to server disk if disk didn't have it (zero Gemini calls)
      for (const shot of this.activeShots) {
        const key = buildShotVoiceKey(shot);
        const b64 = this.ttsBase64Cache.get(key);
        if (b64 && !diskKeys.has(key)) {
          try {
            await fetch('/api/tts/cache/sync', {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                key,
                shotId: shot.id,
                speaker: shot.speaker,
                musicCue: shot.musicCue,
                audioBase64: b64,
              }),
            });
          } catch {
            // ignore optional mirror sync error
          }
        }
      }
    } catch {
      // ignore hydration failure
    } finally {
      this.scheduleAutoResume();
    }
  }

  private refreshLockedVoices(forceReset: boolean) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return;
    // Never swap locked speaker voices mid-playback so voices stay consistent from shot 1 to 24
    if (this.isPlayingState && !forceReset) return;
    const voices = window.speechSynthesis.getVoices();
    if (!voices.length) return;
    const hasLockedNarrator = Boolean(this.lockedVoiceSignatures.Narrador);
    if (hasLockedNarrator && !forceReset) {
      // Only fill if existing locked voice disappeared
      const stillExists = voices.some(
        (v) =>
          v.name === this.lockedVoiceSignatures.Narrador?.name &&
          v.lang === this.lockedVoiceSignatures.Narrador?.lang
      );
      if (stillExists) return;
    }
    const mapped = buildLockedSpeakerVoiceMap(voices);
    this.lockedVoiceSignatures = {
      Narrador: mapped.Narrador ? { name: mapped.Narrador.name, lang: mapped.Narrador.lang } : undefined,
      Esposa: mapped.Esposa ? { name: mapped.Esposa.name, lang: mapped.Esposa.lang } : undefined,
      Tabernero: mapped.Tabernero ? { name: mapped.Tabernero.name, lang: mapped.Tabernero.lang } : undefined,
      Multitud: mapped.Multitud ? { name: mapped.Multitud.name, lang: mapped.Multitud.lang } : undefined,
    };
  }

  private async probeGeminiTts() {
    try {
      const res = await fetch('/api/tts/status');
      this.lastProbeAtMs = Date.now();
      if (res.ok) {
        const data = (await res.json()) as {
          geminiTtsAvailable?: boolean;
          cooldownRemainingSec?: number;
          quotaScope?: GeminiQuotaScope;
        };
        this.geminiAvailable = Boolean(data.geminiTtsAvailable);
        const rem = Number(data.cooldownRemainingSec || 0);
        if (rem > 0) {
          this.quotaExhausted = true;
          this.quotaCooldownUntilMs = Date.now() + rem * 1000;
          this.quotaScope = data.quotaScope ?? 'unknown';
          if (this.autoResumeEnabled) {
            this.waitingForAutoResume = true;
          }
        } else {
          this.quotaExhausted = false;
          this.quotaCooldownUntilMs = 0;
          this.quotaScope = 'unknown';
        }
      } else {
        this.geminiAvailable = false;
      }
    } catch {
      this.geminiAvailable = false;
    }
    this.notifyCacheListeners();
    this.scheduleAutoResume();
  }

  private async ensureProbeReady() {
    if (this.hydratePromise) {
      await Promise.race([
        this.hydratePromise,
        new Promise<void>((resolve) => window.setTimeout(resolve, 350)),
      ]);
    }
    if (this.geminiAvailable !== null) return;
    if (this.probePromise) {
      await Promise.race([
        this.probePromise,
        new Promise<void>((resolve) => window.setTimeout(resolve, 450)),
      ]);
    }
  }

  private buildGraphIfNeeded() {
    if (this.ctx || typeof window === 'undefined') return;
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;

    const ctx = new Ctx();
    const master = ctx.createGain();
    const music = ctx.createGain();
    const foley = ctx.createGain();
    const ambience = ctx.createGain();
    const voice = ctx.createGain();

    music.connect(master);
    foley.connect(master);
    ambience.connect(master);
    voice.connect(master);
    master.connect(ctx.destination);

    // Warm string-pad foundation (lowpassed sawtooth + triangle in D minor)
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const padGain = ctx.createGain();
    const filter = ctx.createBiquadFilter();

    filter.type = 'lowpass';
    filter.frequency.value = 380;
    filter.Q.value = 1.6;
    padGain.gain.value = 0.24;

    osc1.type = 'sawtooth';
    osc1.frequency.value = 73.42; // D2
    osc2.type = 'triangle';
    osc2.frequency.value = 110.0; // A2

    osc1.connect(filter);
    osc2.connect(filter);
    filter.connect(padGain);
    padGain.connect(music);
    osc1.start();
    osc2.start();

    this.ctx = ctx;
    this.masterGain = master;
    this.musicGain = music;
    this.foleyGain = foley;
    this.ambienceMasterGain = ambience;
    this.voiceGain = voice;
    this.padOsc1 = osc1;
    this.padOsc2 = osc2;
    this.padFilter = filter;
  }

  /**
   * Call synchronously inside click/keydown handlers so browsers & iFrames unlock Web Audio & SpeechSynthesis immediately.
   */
  unlockFromGesture() {
    this.buildGraphIfNeeded();
    if (!this.ctx) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    try {
      const buf = this.ctx.createBuffer(1, 1, this.ctx.sampleRate);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      src.connect(this.ctx.destination);
      src.start(0);
    } catch {
      // ignore
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.getVoices();
      } catch {
        // ignore
      }
    }
  }

  isAudioSuspended(): boolean {
    return this.ctx ? this.ctx.state === 'suspended' : false;
  }

  ensureContext() {
    if (this.ctx) return;
    if (
      typeof navigator !== 'undefined' &&
      'userActivation' in navigator &&
      !(navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation?.hasBeenActive
    ) {
      return;
    }
    this.buildGraphIfNeeded();
  }

  applyMix(mix: AudioMixSettings) {
    this.activeMix = { ...mix };
    if (!this.ctx || !this.masterGain || !this.musicGain || !this.foleyGain || !this.voiceGain) return;
    const now = this.ctx.currentTime;
    const isDucking = now < this.voiceDuckingUntil && mix.narrationEnabled;
    const duckFactor = isDucking ? 0.52 : 1.0;
    const ambDuck = isDucking ? 0.42 : 1.0;
    const foleyDuck = isDucking ? 0.72 : 1.0;
    const ambOn = mix.ambienceEnabled !== false;
    const ambVol = clamp(mix.ambienceVolume ?? 0.45, 0, 1);

    this.masterGain.gain.setTargetAtTime(clamp(mix.masterVolume, 0, 1), now, 0.04);
    this.musicGain.gain.setTargetAtTime(
      mix.musicEnabled ? clamp(mix.musicVolume, 0, 1) * 0.42 * duckFactor : 0,
      now,
      0.08
    );
    this.foleyGain.gain.setTargetAtTime(clamp(mix.foleyVolume, 0, 1) * 0.76 * foleyDuck, now, 0.05);
    if (this.ambienceMasterGain) {
      this.ambienceMasterGain.gain.setTargetAtTime(
        ambOn ? ambVol * 0.24 * ambDuck * this.fadeAmbFactor : 0,
        now,
        0.12
      );
    }
    this.voiceGain.gain.setTargetAtTime(
      mix.narrationEnabled ? clamp(mix.voiceVolume, 0, 1) : 0,
      now,
      0.04
    );
  }

  private playChamberNote(freq: number, dur: number, vol = 0.2, wave: OscillatorType = 'triangle') {
    if (!this.ctx || !this.musicGain || !this.activeMix.musicEnabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    const filter = this.ctx.createBiquadFilter();
    const g = this.ctx.createGain();

    osc.type = wave;
    osc.frequency.setValueAtTime(freq, now);
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(wave === 'sawtooth' ? 1100 : 1800, now);
    filter.frequency.exponentialRampToValueAtTime(420, now + dur);

    g.gain.setValueAtTime(0.0001, now);
    g.gain.linearRampToValueAtTime(vol, now + 0.025);
    g.gain.exponentialRampToValueAtTime(0.0001, now + dur);

    osc.connect(filter);
    filter.connect(g);
    g.connect(this.musicGain);

    osc.start(now);
    osc.stop(now + dur + 0.03);
  }

  private playHeartbeat(intensity = 0.4) {
    if (!this.ctx || !this.musicGain || !this.activeMix.musicEnabled) return;
    const now = this.ctx.currentTime;
    for (const [offset, startHz, amp] of [
      [0, 62, intensity],
      [0.16, 48, intensity * 0.72],
    ] as const) {
      const osc = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(startHz, now + offset);
      osc.frequency.exponentialRampToValueAtTime(30, now + offset + 0.14);
      g.gain.setValueAtTime(0.001, now + offset);
      g.gain.linearRampToValueAtTime(amp, now + offset + 0.015);
      g.gain.exponentialRampToValueAtTime(0.0001, now + offset + 0.15);
      osc.connect(g);
      g.connect(this.musicGain);
      osc.start(now + offset);
      osc.stop(now + offset + 0.17);
    }
  }

  private startMusicScheduler() {
    if (this.musicTimerId) return;
    this.musicTimerId = window.setInterval(() => {
      if (!this.isPlayingState || !this.ctx || this.ctx.state !== 'running') return;
      if (!this.activeMix.musicEnabled) return;

      const shot = getShotAtTime(this.currentTimeRef, this.activeShots);
      const stepMs = shot.chapterId >= 11 ? 260 : shot.chapterId === 5 ? 240 : 420;
      const bucket = Math.floor(performance.now() / stepMs);
      if (bucket === this.lastMusicStep) return;
      this.lastMusicStep = bucket;
      const idx = this.musicStepIdx++;

      // Emotional D-minor / diminished chamber arpeggio progression
      let arp: number[];
      if (shot.chapterId <= 2) {
        // Tender melancholic D minor -> Bb -> Gm -> A
        const chords = [
          [146.83, 174.61, 220.0, 293.66],
          [116.54, 146.83, 174.61, 233.08],
          [98.0, 116.54, 146.83, 196.0],
          [110.0, 138.59, 164.81, 220.0],
        ];
        arp = chords[Math.floor(idx / 4) % chords.length];
      } else if (shot.chapterId === 5 || shot.chapterId === 6) {
        // Urgent fire / ruin ostinato
        arp = [146.83, 220.0, 233.08, 220.0, 196.0, 174.61];
      } else if (shot.chapterId >= 9) {
        // Cellar dread + creeping diminished intervals
        arp = [130.81, 155.56, 185.0, 220.0, 185.0, 155.56];
      } else {
        // Perversity / Tavern / Gallows tension
        arp = [146.83, 174.61, 207.65, 246.94, 207.65, 174.61];
      }

      const noteFreq = arp[idx % arp.length];
      this.playChamberNote(noteFreq, shot.chapterId >= 11 ? 0.38 : 0.68, 0.22, shot.chapterId >= 5 ? 'sawtooth' : 'triangle');

      if (idx % 4 === 0) {
        // Deep cello root anchor
        this.playChamberNote(noteFreq * 0.5, 1.3, 0.26, 'sawtooth');
      }

      // Visceral heartbeat in suspenseful & climax chapters
      if (shot.chapterId === 4 || shot.chapterId === 8 || shot.chapterId >= 10) {
        if (shot.chapterId >= 11 || idx % 2 === 0) {
          this.playHeartbeat(shot.chapterId >= 11 ? 0.62 : 0.34);
        }
      }
    }, 80);
  }

  private stopMusicScheduler() {
    if (this.musicTimerId) {
      clearInterval(this.musicTimerId);
      this.musicTimerId = 0;
    }
  }

  private getFoleyAudioBuffer(kind: FoleyCueKind, variation = 0): AudioBuffer | null {
    if (!this.ctx) return null;
    const varSlot = variation % 3;
    const key = `${kind}#${varSlot}`;
    const cached = this.foleyBufferCache.get(key);
    if (cached) return cached;

    const pcm = synthesizeFoleyBuffer(kind, this.ctx.sampleRate, varSlot);
    const buf = this.ctx.createBuffer(1, pcm.length, this.ctx.sampleRate);
    buf.getChannelData(0).set(pcm);
    this.foleyBufferCache.set(key, buf);
    return buf;
  }

  private getSetAmbienceAudioBuffer(setId: SetId): AudioBuffer | null {
    if (!this.ctx) return null;
    const cached = this.setAmbienceBufferCache.get(setId);
    if (cached) return cached;

    const pcm = synthesizeSetAmbienceLoop(setId, 8.0, this.ctx.sampleRate);
    const buf = this.ctx.createBuffer(1, pcm.length, this.ctx.sampleRate);
    buf.getChannelData(0).set(pcm);
    this.setAmbienceBufferCache.set(setId, buf);
    return buf;
  }

  private fadeOutActiveAmbience() {
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    const oldSrc = this.activeAmbientSource;
    const oldGain = this.activeAmbientSlotGain;
    this.activeAmbientSet = null;
    this.activeAmbientSource = null;
    this.activeAmbientSlotGain = null;
    if (oldGain) {
      oldGain.gain.cancelScheduledValues(now);
      oldGain.gain.setValueAtTime(oldGain.gain.value, now);
      oldGain.gain.linearRampToValueAtTime(0, now + 0.35);
    }
    if (oldSrc) {
      try {
        oldSrc.stop(now + 0.4);
      } catch {
        // ignore
      }
    }
  }

  private switchSetAmbience(setId: SetId) {
    if (!this.ctx || !this.ambienceMasterGain) return;
    if (this.activeAmbientSet === setId && this.activeAmbientSource) return;

    const buf = this.getSetAmbienceAudioBuffer(setId);
    if (!buf) return;

    const now = this.ctx.currentTime;
    const prevSrc = this.activeAmbientSource;
    const prevGain = this.activeAmbientSlotGain;
    if (prevGain) {
      prevGain.gain.cancelScheduledValues(now);
      prevGain.gain.setValueAtTime(prevGain.gain.value, now);
      prevGain.gain.linearRampToValueAtTime(0, now + 0.45);
    }
    if (prevSrc) {
      try {
        prevSrc.stop(now + 0.5);
      } catch {
        // ignore
      }
    }

    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;
    const slotGain = this.ctx.createGain();
    const targetLevel =
      setId === 'fire'
        ? 0.78
        : setId === 'garden' || setId === 'ruins'
        ? 0.62
        : setId === 'cellar'
        ? 0.64
        : 0.58;
    slotGain.gain.setValueAtTime(0.0001, now);
    slotGain.gain.linearRampToValueAtTime(targetLevel, now + 0.65);

    src.connect(slotGain);
    slotGain.connect(this.ambienceMasterGain);
    src.start(now);

    this.activeAmbientSet = setId;
    this.activeAmbientSource = src;
    this.activeAmbientSlotGain = slotGain;
  }

  previewSetAmbience(setId: SetId) {
    this.unlockFromGesture();
    this.applyMix(this.activeMix);
    if (!this.ctx || !this.ambienceMasterGain) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }

    if (this.previewAmbientSource) {
      try {
        this.previewAmbientSource.stop();
      } catch {
        // ignore
      }
      this.previewAmbientSource = null;
    }

    const buf = this.getSetAmbienceAudioBuffer(setId);
    if (!buf) return;

    const now = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.loop = true;

    const previewGain = this.ctx.createGain();
    previewGain.gain.setValueAtTime(0.0001, now);
    previewGain.gain.linearRampToValueAtTime(0.95, now + 0.2);
    previewGain.gain.setValueAtTime(0.95, now + 2.8);
    previewGain.gain.linearRampToValueAtTime(0.0001, now + 3.4);

    src.connect(previewGain);
    previewGain.connect(this.ambienceMasterGain);
    src.start(now);
    src.stop(now + 3.45);

    this.previewAmbientSource = src;
    this.previewAmbientGain = previewGain;
  }

  triggerFoleyPulse(kind: FoleyCueKind, gainScale = 1.0, delaySec = 0) {
    this.ensureContext();
    if (!this.ctx || !this.foleyGain) return;
    if (this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    const buf = this.getFoleyAudioBuffer(kind, this.foleyVariationCounter++);
    if (!buf) return;

    const startAt = this.ctx.currentTime + Math.max(0, delaySec);
    const src = this.ctx.createBufferSource();
    src.buffer = buf;

    const g = this.ctx.createGain();
    g.gain.setValueAtTime(clamp(gainScale, 0.05, 1.35), startAt);

    src.connect(g);
    g.connect(this.foleyGain);
    src.start(startAt);
  }

  private pickSpanishSpeechVoice(speaker: ShotSpec['speaker']): SpeechSynthesisVoice | null {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) return null;
    const allVoices = window.speechSynthesis.getVoices();
    if (!allVoices.length) return null;

    if (!this.lockedVoiceSignatures[speaker]) {
      this.refreshLockedVoices(false);
    }
    const sig = this.lockedVoiceSignatures[speaker];
    if (sig) {
      const matched = allVoices.find((v) => v.name === sig.name && v.lang === sig.lang);
      if (matched) return matched;
    }

    const mapped = buildLockedSpeakerVoiceMap(allVoices);
    const chosen = mapped[speaker];
    if (chosen) {
      this.lockedVoiceSignatures[speaker] = { name: chosen.name, lang: chosen.lang };
    }
    return chosen;
  }

  private stopActiveVoice() {
    this.speechGenId++;
    this.speakingShotId = null;
    this.isVoicePlaying = false;
    this.inClausePause = false;
    if (this.clausePauseTimerId && typeof window !== 'undefined') {
      window.clearTimeout(this.clausePauseTimerId);
      this.clausePauseTimerId = 0;
    }
    this.voiceDuckingUntil = 0;
    if (this.activeVoiceSource) {
      try {
        this.activeVoiceSource.stop();
      } catch {
        // ignore
      }
      this.activeVoiceSource = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // ignore
      }
    }
  }

  /**
   * Returns true while the current shot's spoken narration is still actively playing,
   * preventing premature shot transitions that would cut off dialogue/narration.
   */
  isVoiceBusyForShot(shotId: string): boolean {
    if (!this.activeMix.narrationEnabled || !this.isPlayingState) return false;
    if (this.speakingShotId !== shotId) return false;
    const elapsed = performance.now() - this.voiceStartedAtMs;
    if (elapsed > this.voiceMaxHoldMs) {
      this.isVoicePlaying = false;
      return false;
    }
    if (this.activeVoiceSource) {
      return this.isVoicePlaying;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      if (
        elapsed > 1400 &&
        !this.inClausePause &&
        !window.speechSynthesis.speaking &&
        !window.speechSynthesis.pending &&
        !this.isVoicePlaying
      ) {
        return false;
      }
    }
    return this.isVoicePlaying;
  }

  private async decodeWavBase64(b64: string): Promise<AudioBuffer | null> {
    if (!this.ctx || !b64) return null;
    try {
      const bin = atob(b64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return await this.ctx.decodeAudioData(bytes.buffer.slice(0));
    } catch {
      return null;
    }
  }

  private async resolveOrSynthesizeWavBase64(
    cacheKey: string,
    shotId: string,
    speaker: ShotSpec['speaker'],
    musicCue: string,
    text: string,
    emotion: string,
    allowNetworkSynthesis: boolean
  ): Promise<{ wavBase64: string | null; quotaExhausted?: boolean; error?: string }> {
    const inMem = this.ttsBase64Cache.get(cacheKey);
    if (inMem) return { wavBase64: inMem };

    const fromIdb = await getVoiceClipFromIdb(cacheKey);
    if (fromIdb?.wavBase64) {
      this.ttsBase64Cache.set(cacheKey, fromIdb.wavBase64);
      this.notifyCacheListeners();
      return { wavBase64: fromIdb.wavBase64 };
    }

    // Check server disk cache directly without spending Gemini quota
    try {
      const diskRes = await fetch(`/api/tts/cache/${encodeURIComponent(cacheKey)}`);
      if (diskRes.ok) {
        const diskData = (await diskRes.json()) as { available?: boolean; audioBase64?: string };
        if (diskData.available && diskData.audioBase64) {
          this.ttsBase64Cache.set(cacheKey, diskData.audioBase64);
          await saveVoiceClipToIdb({
            key: cacheKey,
            shotId,
            speaker,
            musicCue,
            mimeType: 'audio/wav',
            wavBase64: diskData.audioBase64,
            byteLength: diskData.audioBase64.length,
            updatedAt: Date.now(),
          });
          this.notifyCacheListeners();
          return { wavBase64: diskData.audioBase64 };
        }
      }
    } catch {
      // continue
    }

    if (!allowNetworkSynthesis || this.quotaExhausted || this.geminiAvailable === false) {
      return { wavBase64: null };
    }

    if (this.ttsPending.has(cacheKey)) {
      return { wavBase64: null };
    }

    this.ttsPending.add(cacheKey);
    try {
      const res = await fetch('/api/tts', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ shotId, speaker, musicCue, text, emotion }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        available?: boolean;
        audioBase64?: string;
        quotaExhausted?: boolean;
        cooldownRemainingSec?: number;
        quotaScope?: GeminiQuotaScope;
        error?: string;
        reason?: string;
      };

      if (!res.ok || !data.available || !data.audioBase64) {
        if (res.status === 503) this.geminiAvailable = false;
        const isQuota = res.status === 429 || Boolean(data.quotaExhausted);
        if (isQuota) {
          this.quotaExhausted = true;
          const rem = Math.max(5, Number(data.cooldownRemainingSec || 60));
          this.quotaCooldownUntilMs = Date.now() + rem * 1000;
          this.quotaScope = data.quotaScope ?? 'unknown';
          if (this.autoResumeEnabled) {
            this.waitingForAutoResume = true;
          }
        }
        this.notifyCacheListeners();
        return {
          wavBase64: null,
          quotaExhausted: isQuota,
          error: data.error || data.reason || `HTTP ${res.status}`,
        };
      }

      const bytes = base64ToUint8Array(data.audioBase64);
      const integrity = bytes ? validateWavIntegrity(bytes) : null;
      if (!integrity?.valid) {
        return {
          wavBase64: null,
          error: `Audio TTS incompleto o inválido (${integrity?.reason || 'WAV corrupto'}).`,
        };
      }

      this.quotaExhausted = false;
      this.quotaCooldownUntilMs = 0;
      this.quotaScope = 'unknown';
      this.ttsBase64Cache.set(cacheKey, data.audioBase64);
      await saveVoiceClipToIdb({
        key: cacheKey,
        shotId,
        speaker,
        musicCue,
        mimeType: 'audio/wav',
        wavBase64: data.audioBase64,
        byteLength: data.audioBase64.length,
        updatedAt: Date.now(),
      });
      this.notifyCacheListeners();
      return { wavBase64: data.audioBase64 };
    } catch (err) {
      return { wavBase64: null, error: err instanceof Error ? err.message : 'Error de red' };
    } finally {
      this.ttsPending.delete(cacheKey);
    }
  }

  private async playGeminiTtsClip(
    cacheKey: string,
    shotId: string,
    speaker: ShotSpec['speaker'],
    musicCue: string,
    text: string,
    emotion: string,
    allowSynthesis: boolean
  ): Promise<boolean> {
    if (!this.ctx || !this.voiceGain) return false;
    const genId = this.speechGenId;

    let decoded = this.ttsAudioCache.get(cacheKey);
    if (!decoded) {
      const { wavBase64 } = await this.resolveOrSynthesizeWavBase64(
        cacheKey,
        shotId,
        speaker,
        musicCue,
        text,
        emotion,
        allowSynthesis
      );
      if (!wavBase64) return false;
      const buf = await this.decodeWavBase64(wavBase64);
      if (!buf) return false;
      decoded = buf;
      this.ttsAudioCache.set(cacheKey, decoded);
      const prevDur = this.ttsDurationSecCache.get(cacheKey);
      this.ttsDurationSecCache.set(cacheKey, decoded.duration);
      if (prevDur === undefined || Math.abs(prevDur - decoded.duration) > 0.15) {
        this.notifyCacheListeners();
      }
    } else {
      const prevDur = this.ttsDurationSecCache.get(cacheKey);
      this.ttsDurationSecCache.set(cacheKey, decoded.duration);
      if (prevDur === undefined || Math.abs(prevDur - decoded.duration) > 0.15) {
        this.notifyCacheListeners();
      }
    }

    if (genId !== this.speechGenId || !this.ctx || !this.voiceGain) {
      if (this.speakingShotId === shotId) this.isVoicePlaying = false;
      return false;
    }

    const src = this.ctx.createBufferSource();
    src.buffer = decoded;
    src.connect(this.voiceGain);
    this.activeVoiceSource = src;
    this.speakingShotId = shotId;
    this.isVoicePlaying = true;
    this.voiceStartedAtMs = performance.now();
    this.voiceMaxHoldMs = Math.max(8000, Math.round(decoded.duration * 1000) + 4000);
    this.voiceDuckingUntil = this.ctx.currentTime + decoded.duration;
    this.applyMix(this.activeMix);
    src.onended = () => {
      if (this.activeVoiceSource === src) {
        this.activeVoiceSource = null;
        this.isVoicePlaying = false;
        this.voiceDuckingUntil = 0;
        this.applyMix(this.activeMix);
      }
    };
    src.start();
    return true;
  }

  private speakViaWebSpeech(
    shotId: string,
    speaker: ShotSpec['speaker'],
    text: string,
    profile: ShotEmotionProfile
  ) {
    if (typeof window === 'undefined' || !('speechSynthesis' in window)) {
      this.isVoicePlaying = false;
      return;
    }
    try {
      window.speechSynthesis.cancel();
      const hasVoices = window.speechSynthesis.getVoices().length > 0;
      const spec = SPEAKER_VOICE_CAST[speaker];
      const chosenVoice = this.pickSpanishSpeechVoice(speaker);
      const clauses = splitExpressiveClauses(text, profile);
      if (!clauses.length) {
        this.isVoicePlaying = false;
        return;
      }

      const epoch = this.speechGenId;
      const estMs = estimateExpressiveSpeechMs(text, speaker, profile);

      this.speakingShotId = shotId;
      this.voiceStartedAtMs = performance.now();
      this.voiceMaxHoldMs = Math.max(12000, estMs + 15000);
      this.inClausePause = false;
      this.isVoicePlaying = hasVoices;

      if (this.ctx) {
        this.voiceDuckingUntil = this.ctx.currentTime + Math.max(3.2, estMs / 1000);
        this.applyMix(this.activeMix);
      }

      const finishAll = () => {
        if (epoch !== this.speechGenId) return;
        this.inClausePause = false;
        if (this.speakingShotId === shotId) {
          this.isVoicePlaying = false;
        }
        this.voiceDuckingUntil = 0;
        this.applyMix(this.activeMix);
      };

      const speakClauseAt = (clauseIdx: number) => {
        if (epoch !== this.speechGenId || this.speakingShotId !== shotId) return;
        if (shotId !== 'preview' && !this.isPlayingState) return;
        this.inClausePause = false;
        if (clauseIdx >= clauses.length) {
          finishAll();
          return;
        }

        const cl = clauses[clauseIdx];
        const utter = new SpeechSynthesisUtterance(cl.text);
        if (chosenVoice) utter.voice = chosenVoice;
        utter.lang = chosenVoice?.lang || 'es-ES';
        const lockedProsody = clampSpeakerSpeechParams(
          speaker,
          spec.pitch + profile.pitchShift + cl.pitchDelta,
          spec.rate + profile.rateShift + cl.rateDelta
        );
        utter.pitch = lockedProsody.pitch;
        utter.rate = lockedProsody.rate;
        utter.volume = clamp(this.activeMix.masterVolume * this.activeMix.voiceVolume * cl.volumeMul, 0, 1);

        utter.onstart = () => {
          if (epoch === this.speechGenId && this.speakingShotId === shotId) {
            if (clauseIdx === 0) {
              this.voiceStartedAtMs = performance.now();
            }
            this.isVoicePlaying = true;
          }
        };

        let advanced = false;
        const advanceNext = () => {
          if (advanced || epoch !== this.speechGenId) return;
          advanced = true;
          if (clauseIdx + 1 >= clauses.length) {
            finishAll();
          } else if (cl.pauseAfterMs > 0) {
            this.inClausePause = true;
            this.clausePauseTimerId = window.setTimeout(() => speakClauseAt(clauseIdx + 1), cl.pauseAfterMs);
          } else {
            speakClauseAt(clauseIdx + 1);
          }
        };

        utter.onend = advanceNext;
        utter.onerror = finishAll;
        window.speechSynthesis.speak(utter);
      };

      speakClauseAt(0);
    } catch {
      this.inClausePause = false;
      this.isVoicePlaying = false;
    }
  }

  /**
   * Pre-decodes already-stored WAV recordings for the upcoming shot without calling Gemini TTS.
   */
  private async prefetchStoredShotAudio(shot: ShotSpec) {
    if (!this.ctx) return;
    const cacheKey = buildShotVoiceKey(shot);
    if (this.ttsAudioCache.has(cacheKey)) return;
    const dir = getEmotionDirection(shot);
    const fullEmotion = dir.label;
    const { wavBase64 } = await this.resolveOrSynthesizeWavBase64(
      cacheKey,
      shot.id,
      shot.speaker,
      shot.musicCue,
      shot.spokenText,
      fullEmotion,
      false // STRICT: never spend Gemini quota on background prefetch
    );
    if (wavBase64 && this.ctx && !this.ttsAudioCache.has(cacheKey)) {
      const decoded = await this.decodeWavBase64(wavBase64);
      if (decoded) this.ttsAudioCache.set(cacheKey, decoded);
    }
  }

  /**
   * Synthesizes and permanently caches ONLY shots that are not yet saved on disk/IndexedDB.
   */
  async recordMissingVoices(
    onProgress?: (state: {
      processed: number;
      totalMissing: number;
      savedCount: number;
      totalShots: number;
      currentShotId: string;
      status: string;
    }) => void
  ): Promise<{
    recorded: number;
    savedCount: number;
    totalShots: number;
    quotaExhausted: boolean;
    error?: string;
  }> {
    if (this.batchRecording) {
      return {
        recorded: 0,
        savedCount: this.getSavedCount(),
        totalShots: this.activeShots.length,
        quotaExhausted: this.quotaExhausted,
        error: 'Ya hay una grabación en curso.',
      };
    }

    this.clearAutoResumeTimer();
    this.waitingForAutoResume = false;
    this.batchRecording = true;
    this.quotaExhausted = false;
    this.batchError = null;
    this.batchProgress = 0;
    this.batchStatus = 'Verificando planos guardados...';
    this.notifyCacheListeners();
    try {
      if (this.hydratePromise) await this.hydratePromise;
      if (this.probePromise) await this.probePromise;

      const missing = getMissingVoiceShots(this.activeShots, new Set(this.ttsBase64Cache.keys()));
      if (missing.length === 0) {
        this.batchProgress = 100;
        this.batchStatus = 'Todos los planos de la obra ya están guardados.';
        return {
          recorded: 0,
          savedCount: this.activeShots.length,
          totalShots: this.activeShots.length,
          quotaExhausted: false,
        };
      }

      if (this.geminiAvailable === false) {
        this.batchError = 'La síntesis neuronal Gemini TTS no está disponible en el servidor en este momento.';
        return {
          recorded: 0,
          savedCount: this.getSavedCount(),
          totalShots: this.activeShots.length,
          quotaExhausted: false,
          error: this.batchError,
        };
      }

      let recorded = 0;
      for (let i = 0; i < missing.length; i++) {
        const shot = missing[i];
        const key = buildShotVoiceKey(shot);
        const dir = getEmotionDirection(shot);
        const fullEmotion = dir.label;

        const stepPct = missing.length > 0 ? Math.round((i / missing.length) * 100) : 100;
        const stepStatus = `Grabando ${shot.id.toUpperCase()} (${shot.speaker}) — ${i + 1} de ${missing.length} faltantes...`;
        this.batchProgress = stepPct;
        this.batchStatus = stepStatus;
        this.notifyCacheListeners();
        onProgress?.({
          processed: i,
          totalMissing: missing.length,
          savedCount: this.getSavedCount(),
          totalShots: this.activeShots.length,
          currentShotId: shot.id,
          status: stepStatus,
        });

        const res = await this.resolveOrSynthesizeWavBase64(
          key,
          shot.id,
          shot.speaker,
          shot.musicCue,
          shot.spokenText,
          fullEmotion,
          true
        );

        if (!res.wavBase64) {
          const errMsg = res.quotaExhausted
            ? 'Cuota de Gemini TTS alcanzada; los planos ya grabados permanecen guardados.'
            : res.error || 'No se pudo completar la grabación neuronal.';
          this.batchError = errMsg;
          this.batchStatus = res.quotaExhausted && this.autoResumeEnabled
            ? 'Espera automática activa: continuará automáticamente al terminar el contador.'
            : '';
          return {
            recorded,
            savedCount: this.getSavedCount(),
            totalShots: this.activeShots.length,
            quotaExhausted: Boolean(res.quotaExhausted),
            error: errMsg,
          };
        }

        recorded++;
        const donePct = missing.length > 0 ? Math.round(((i + 1) / missing.length) * 100) : 100;
        const doneStatus = `Guardado ${shot.id.toUpperCase()} (${this.getSavedCount()}/${this.activeShots.length} planos guardados)`;
        this.batchProgress = donePct;
        this.batchStatus = doneStatus;
        this.notifyCacheListeners();
        onProgress?.({
          processed: i + 1,
          totalMissing: missing.length,
          savedCount: this.getSavedCount(),
          totalShots: this.activeShots.length,
          currentShotId: shot.id,
          status: doneStatus,
        });

        if (i + 1 < missing.length) {
          await new Promise<void>((r) => window.setTimeout(r, 350));
        }
      }

      const savedNow = this.getSavedCount();
      this.batchProgress = 100;
      this.batchStatus =
        savedNow >= this.activeShots.length
          ? 'Todos los planos de la obra ya están guardados.'
          : `Grabación completada: ${savedNow}/${this.activeShots.length} planos guardados.`;
      this.batchError = null;
      return {
        recorded,
        savedCount: savedNow,
        totalShots: this.activeShots.length,
        quotaExhausted: false,
      };
    } finally {
      this.batchRecording = false;
      this.scheduleAutoResume();
      this.notifyCacheListeners();
    }
  }

  private async speakShot(shot: ShotSpec) {
    if (!this.activeMix.narrationEnabled) return;
    this.stopActiveVoice();
    const speechEpoch = this.speechGenId;

    await this.ensureProbeReady();
    if (speechEpoch !== this.speechGenId || !this.isPlayingState || this.lastShotId !== shot.id) {
      return;
    }

    const dir = getEmotionDirection(shot);
    const fullEmotion = dir.label;
    const cacheKey = buildShotVoiceKey(shot);
    this.speakingShotId = shot.id;
    this.voiceStartedAtMs = performance.now();
    this.voiceMaxHoldMs = Math.max(
      14000,
      Math.round(Math.max(shot.tEnd - shot.tStart, estimateNarrationDurationSec(shot)) * 1000) + 12000
    );

    // 1. Always prefer existing persistent neural WAV (zero quota spent)
    const hasCached = this.ttsAudioCache.has(cacheKey) || this.ttsBase64Cache.has(cacheKey);
    const canSynthesize = !hasCached && this.geminiAvailable === true && !this.quotaExhausted;

    this.isVoicePlaying = true;
    const playedNeural = await this.playGeminiTtsClip(
      cacheKey,
      shot.id,
      shot.speaker,
      shot.musicCue,
      shot.spokenText,
      fullEmotion,
      canSynthesize
    );
    if (playedNeural) return;

    if (speechEpoch !== this.speechGenId || !this.isPlayingState || this.lastShotId !== shot.id) {
      this.isVoicePlaying = false;
      return;
    }

    // 2. Expressive Spanish prosodic fallback (zero quota, locked speaker register)
    this.speakViaWebSpeech(shot.id, shot.speaker, shot.spokenText, dir);
  }

  async previewVoice(speaker: ShotSpec['speaker']) {
    this.unlockFromGesture();
    this.applyMix({ ...this.activeMix, narrationEnabled: true });
    this.stopActiveVoice();
    await this.ensureProbeReady();

    const samples: Record<ShotSpec['speaker'], { text: string; profile: ShotEmotionProfile }> = {
      Narrador: {
        text: 'Mañana moriré, y hoy quiero aliviar mi alma; ¡había emparedado al monstruo en la tumba!',
        profile: {
          label: 'confesión grave que estalla en horror absoluto y desesperación',
          pitchShift: -0.02,
          rateShift: -0.03,
          moodCurve: 'terror',
        },
      },
      Esposa: {
        text: 'Dicen las antiguas creencias que todos los gatos negros son brujas disfrazadas, pero Pluto es fiel.',
        profile: {
          label: 'ternura serena teñida de un presagio inquietante',
          pitchShift: 0.02,
          rateShift: -0.03,
          moodCurve: 'tender',
        },
      },
      Tabernero: {
        text: 'No soy su dueño, señor; nada sé de este gato ni nunca antes lo había visto.',
        profile: {
          label: 'voz ronca, seca y desconfiada de taberna nocturna',
          pitchShift: -0.04,
          rateShift: -0.04,
          moodCurve: 'cold',
        },
      },
      Multitud: {
        text: '¡Fuego! ¡La casa arde! ¡Extraño! ¡Mirad la figura del gato grabada en el yeso!',
        profile: {
          label: 'alarma colectiva frenética y asombro sobrecogedor',
          pitchShift: 0.07,
          rateShift: 0.04,
          moodCurve: 'panic',
        },
      },
    };

    const sample = samples[speaker];
    const previewKey = buildCanonicalVoiceKey({
      shotId: `preview_${speaker.toLowerCase()}`,
      speaker,
      musicCue: 'audicion',
      spokenText: sample.text,
    });
    const ok = await this.playGeminiTtsClip(
      previewKey,
      'preview',
      speaker,
      'audicion',
      sample.text,
      sample.profile.label,
      this.geminiAvailable === true && !this.quotaExhausted
    );
    if (ok) return;
    this.speakViaWebSpeech('preview', speaker, sample.text, sample.profile);
  }

  syncPlayback(t: number, isPlaying: boolean, mix: AudioMixSettings) {
    this.isPlayingState = isPlaying;
    this.currentTimeRef = t;
    this.activeMix = { ...mix };

    if (!isPlaying) {
      this.stopMusicScheduler();
      if (this.masterGain && this.ctx) {
        this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
      }
      this.fadeOutActiveAmbience();
      this.stopActiveVoice();
      this.lastShotId = '';
      this.prevPlaybackT = -1;
      this.firedCueKeys.clear();
      return;
    }

    const jumpedTimeline = this.prevPlaybackT >= 0 && Math.abs(t - this.prevPlaybackT) > 0.75;
    if (jumpedTimeline) {
      this.firedCueKeys.clear();
    }
    this.prevPlaybackT = t;

    const fadeEval = evaluateShotTransition(t, this.activeShots, false);
    this.fadeAmbFactor = fadeEval.style === 'velvet_dissolve' ? 1 - fadeEval.opacity * 0.35 : 1 - fadeEval.opacity * 0.78;

    this.ensureContext();
    if (this.ctx && this.ctx.state === 'suspended') {
      void this.ctx.resume();
    }
    this.applyMix(mix);
    this.startMusicScheduler();

    const shot = getShotAtTime(t, this.activeShots);
    if (this.padOsc1 && this.padOsc2 && this.padFilter && this.ctx) {
      const baseHz = shot.chapterId >= 9 ? 65.41 : shot.chapterId >= 5 ? 69.3 : 73.42;
      this.padOsc1.frequency.setTargetAtTime(baseHz, this.ctx.currentTime, 0.35);
      this.padOsc2.frequency.setTargetAtTime(baseHz * 1.498, this.ctx.currentTime, 0.35);
      this.padFilter.frequency.setTargetAtTime(
        shot.chapterId >= 9 ? 540 : shot.chapterId === 5 ? 680 : 360,
        this.ctx.currentTime,
        0.35
      );
    }

    // Continuous calm atmospheric room-tone bed matched to active set
    this.switchSetAmbience(shot.setId);

    if (shot.id !== this.lastShotId) {
      this.lastShotId = shot.id;
      if (mix.narrationEnabled) {
        void this.speakShot(shot);
        const nextIdx = this.activeShots.findIndex((s) => s.id === shot.id) + 1;
        if (nextIdx > 0 && nextIdx < this.activeShots.length) {
          void this.prefetchStoredShotAudio(this.activeShots[nextIdx]);
        }
      }
    }

    // Fire ordered Foley & dramatic action cues strictly when the playhead reaches each cue timestamp
    if (mix.foleyVolume > 0.01) {
      for (const ev of this.orderedFoleyEvents) {
        if (this.firedCueKeys.has(ev.key)) continue;
        if (t >= ev.t - 0.08 && t <= ev.t + 0.35) {
          this.firedCueKeys.add(ev.key);
          this.triggerFoleyPulse(ev.kind, ev.amp, Math.max(0, ev.t - t));
        }
      }
    }
  }

  stop() {
    this.isPlayingState = false;
    this.stopMusicScheduler();
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.04);
    }
    this.fadeOutActiveAmbience();
    this.lastShotId = '';
    this.prevPlaybackT = -1;
    this.firedCueKeys.clear();
    this.stopActiveVoice();
  }

  dispose() {
    this.disposed = true;
    this.clearAutoResumeTimer();
    this.stop();
    if (typeof document !== 'undefined' && this.onVisibilityHandler) {
      document.removeEventListener('visibilitychange', this.onVisibilityHandler);
      this.onVisibilityHandler = null;
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window && this.onVoicesChangedHandler) {
      try {
        window.speechSynthesis.removeEventListener('voiceschanged', this.onVoicesChangedHandler);
      } catch {
        // ignore
      }
      this.onVoicesChangedHandler = null;
    }
    try {
      this.padOsc1?.stop();
      this.padOsc2?.stop();
      this.activeAmbientSource?.stop();
      this.previewAmbientSource?.stop();
      void this.ctx?.close();
    } catch {
      // ignore
    }
    this.ctx = null;
  }
}

function decodeWavMonoPcmFloat32(
  wavBase64: string
): { sampleRate: number; samples: Float32Array } | null {
  try {
    const clean = wavBase64.includes(',') ? wavBase64.split(',').pop() || '' : wavBase64;
    const bin = atob(clean);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    if (bytes.byteLength <= 44) return null;

    const dv = new DataView(bytes.buffer);
    if (
      String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== 'RIFF' ||
      String.fromCharCode(bytes[8], bytes[9], bytes[10], bytes[11]) !== 'WAVE'
    ) {
      return null;
    }

    let offset = 12;
    let channels = 1;
    let srcRate = 24000;
    let bitsPerSample = 16;
    let dataStart = -1;
    let dataSize = 0;

    while (offset + 8 <= bytes.byteLength) {
      const id = String.fromCharCode(
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3]
      );
      const size = dv.getUint32(offset + 4, true);
      if (id === 'fmt ' && offset + 24 <= bytes.byteLength) {
        channels = dv.getUint16(offset + 10, true) || 1;
        srcRate = dv.getUint32(offset + 12, true) || 24000;
        bitsPerSample = dv.getUint16(offset + 22, true) || 16;
      } else if (id === 'data') {
        dataStart = offset + 8;
        dataSize = Math.min(size, bytes.byteLength - dataStart);
        break;
      }
      offset += 8 + size + (size % 2);
    }

    if (dataStart < 0 || bitsPerSample !== 16 || dataSize < 2) return null;
    const frameBytes = channels * 2;
    const frameCount = Math.floor(dataSize / frameBytes);
    const samples = new Float32Array(frameCount);
    for (let i = 0; i < frameCount; i++) {
      let sum = 0;
      for (let ch = 0; ch < channels; ch++) {
        sum += dv.getInt16(dataStart + i * frameBytes + ch * 2, true) / 32768;
      }
      samples[i] = sum / channels;
    }
    return { sampleRate: srcRate, samples };
  } catch {
    return null;
  }
}

/**
 * Deterministic procedural WAV synthesizer for MP4 export so exported videos
 * carry rich D-minor chamber arpeggio, cello, heartbeat, physical-modeling acoustic foley,
 * multi-layered set ambience beds, and persisted neural voice recordings matching [tStart, tEnd].
 */
export function synthesizeExportWav(
  tStart: number,
  tEnd: number,
  mix: AudioMixSettings,
  sampleRate = 22050,
  recordedShotWavs?: Record<string, string>,
  shotsList: ShotSpec[] = SHOTS
): Blob {
  const duration = Math.max(0.5, tEnd - tStart);
  const numSamples = Math.floor(duration * sampleRate);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  const master = clamp(mix.masterVolume, 0, 1);
  const musicGain = mix.musicEnabled ? clamp(mix.musicVolume, 0, 1) * 0.34 : 0;
  const foleyGain = clamp(mix.foleyVolume, 0, 1) * 0.64;
  const ambGain = mix.ambienceEnabled !== false ? clamp(mix.ambienceVolume ?? 0.45, 0, 1) * 0.22 : 0;
  const voiceGain = mix.narrationEnabled ? clamp(mix.voiceVolume, 0, 1) : 0;

  // Pre-mix persisted neural voice clips into timeline when enabled
  const voiceTrack = new Float32Array(numSamples);
  if (voiceGain > 0 && recordedShotWavs) {
    for (let sIdx = 0; sIdx < shotsList.length; sIdx++) {
      const shot = shotsList[sIdx];
      if (shot.tEnd < tStart || shot.tStart > tEnd) continue;
      const b64 = recordedShotWavs[shot.id];
      if (!b64) continue;
      const decoded = decodeWavMonoPcmFloat32(b64);
      if (!decoded) continue;

      const clipStartSec = shot.tStart + 0.12;
      const clipDurSec = decoded.samples.length / decoded.sampleRate;
      const nextShotStart = sIdx + 1 < shotsList.length ? shotsList[sIdx + 1].tStart : tEnd;
      const shotWindowEnd = Math.max(shot.tEnd, nextShotStart);
      const overlapStart = Math.max(tStart, clipStartSec);
      const overlapEnd = Math.min(tEnd, shotWindowEnd, clipStartSec + clipDurSec);
      if (overlapEnd <= overlapStart) continue;

      const startOutIdx = Math.max(0, Math.floor((overlapStart - tStart) * sampleRate));
      const endOutIdx = Math.min(numSamples, Math.floor((overlapEnd - tStart) * sampleRate));
      for (let outIdx = startOutIdx; outIdx < endOutIdx; outIdx++) {
        const tAbs = tStart + outIdx / sampleRate;
        const srcPos = (tAbs - clipStartSec) * decoded.sampleRate;
        const idx0 = Math.floor(srcPos);
        if (idx0 >= 0 && idx0 < decoded.samples.length) {
          const frac = srcPos - idx0;
          const s0 = decoded.samples[idx0];
          const s1 = idx0 + 1 < decoded.samples.length ? decoded.samples[idx0 + 1] : s0;
          voiceTrack[outIdx] += s0 + (s1 - s0) * frac;
        }
      }
    }
  }

  // Pre-synthesize set ambient beds only for sets appearing inside [tStart, tEnd]
  const setLoopCache = new Map<SetId, Float32Array>();
  if (ambGain > 0) {
    for (const shot of shotsList) {
      if (shot.tEnd < tStart || shot.tStart > tEnd) continue;
      if (!setLoopCache.has(shot.setId)) {
        setLoopCache.set(shot.setId, synthesizeSetAmbienceLoop(shot.setId, 8.0, sampleRate));
      }
    }
  }

  // Use the exact same ordered, collision-free soundscape plan as live playback
  const orderedEvents =
    foleyGain > 0
      ? buildOrderedMovieFoleyEvents(shotsList).filter(
          (ev) => ev.t >= tStart - 2.0 && ev.t <= tEnd + 0.5
        )
      : [];

  // Stamp pre-synthesized high-definition Foley buffers into foleyTrack
  const foleyTrack = new Float32Array(numSamples);
  if (foleyGain > 0 && orderedEvents.length > 0) {
    const foleyPcmCache = new Map<FoleyCueKind, Float32Array>();
    for (const ev of orderedEvents) {
      let pcm = foleyPcmCache.get(ev.kind);
      if (!pcm) {
        pcm = synthesizeFoleyBuffer(ev.kind, sampleRate, 0);
        foleyPcmCache.set(ev.kind, pcm);
      }
      const startSample = Math.floor((ev.t - tStart) * sampleRate);
      for (let k = 0; k < pcm.length; k++) {
        const outIdx = startSample + k;
        if (outIdx < 0) continue;
        if (outIdx >= numSamples) break;
        foleyTrack[outIdx] += pcm[k] * ev.amp;
      }
    }
  }

  const arpNotesEarly = [146.83, 174.61, 220.0, 293.66, 116.54, 146.83, 174.61, 233.08];
  const arpNotesTense = [130.81, 155.56, 185.0, 220.0, 185.0, 155.56, 146.83, 207.65];

  let activeShotIdx = 0;
  let cachedFadeIdx = -100;
  let cachedFadeDip = 1.0;
  for (let i = 0; i < numSamples; i++) {
    const t = tStart + i / sampleRate;
    while (activeShotIdx + 1 < shotsList.length && t > shotsList[activeShotIdx].tEnd) {
      activeShotIdx++;
    }
    const shot = shotsList[activeShotIdx] ?? SHOTS[0];
    const baseFreq = shot.chapterId >= 9 ? 65.41 : shot.chapterId >= 5 ? 69.3 : 73.42;

    if (i - cachedFadeIdx >= 256) {
      cachedFadeIdx = i;
      const fe = evaluateShotTransition(t, shotsList, false);
      cachedFadeDip = fe.style === 'velvet_dissolve' ? 1 - fe.opacity * 0.35 : 1 - fe.opacity * 0.78;
    }

    const ambLoop = setLoopCache.get(shot.setId);
    const ambRaw = ambLoop ? ambLoop[i % ambLoop.length] : 0;

    // Chamber arpeggio + cello pad
    const beatDur = shot.chapterId >= 11 ? 0.28 : 0.42;
    const beatIdx = Math.floor(t / beatDur);
    const beatLocal = t - beatIdx * beatDur;
    const notes = shot.chapterId <= 2 ? arpNotesEarly : arpNotesTense;
    const arpFreq = notes[beatIdx % notes.length];
    const arpEnv = Math.exp(-beatLocal * 4.5);
    const arpSig =
      (Math.sin(2 * Math.PI * arpFreq * t) * 0.65 +
        Math.sin(2 * Math.PI * arpFreq * 2 * t) * 0.2) *
      arpEnv;

    const padSig =
      Math.sin(2 * Math.PI * baseFreq * t) * 0.45 +
      Math.sin(2 * Math.PI * baseFreq * 1.498 * t) * 0.25;

    // Heartbeat lub-dub in tense/climax scenes
    let hb = 0;
    if (shot.chapterId === 4 || shot.chapterId === 8 || shot.chapterId >= 10) {
      const hbPeriod = shot.chapterId >= 11 ? 0.56 : 0.9;
      const hbLocal = t % hbPeriod;
      if (hbLocal < 0.14) {
        hb = Math.sin(2 * Math.PI * (60 - hbLocal * 210) * hbLocal) * Math.exp(-hbLocal * 18) * 0.75;
      } else if (hbLocal >= 0.17 && hbLocal < 0.3) {
        const d2 = hbLocal - 0.17;
        hb = Math.sin(2 * Math.PI * (48 - d2 * 150) * d2) * Math.exp(-d2 * 20) * 0.55;
      }
    }

    const vSample = voiceTrack[i] * voiceGain;
    const voiceActive = Math.abs(vSample) > 0.004;
    const musicDuck = voiceActive ? 0.52 : 1.0;
    const ambDuck = voiceActive ? 0.42 : 1.0;
    const foleyDuck = voiceActive ? 0.72 : 1.0;

    const musicSample = (padSig * 0.55 + arpSig * 0.5 + hb * 0.65) * musicGain * musicDuck;
    const ambSample = ambRaw * ambGain * ambDuck * cachedFadeDip;
    const foleySample = foleyTrack[i] * foleyGain * foleyDuck;

    const total = clamp((musicSample + foleySample + ambSample + vSample) * master, -0.98, 0.98);
    view.setInt16(44 + i * 2, Math.round(total * 32767), true);
  }

  return new Blob([buffer], { type: 'audio/wav' });
}
