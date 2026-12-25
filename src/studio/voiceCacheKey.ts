import type { ShotSpec } from './productionData';

export interface CanonicalVoiceKeyInput {
  shotId: string;
  speaker: string;
  musicCue: string;
  spokenText: string;
}

export function normalizeSpokenText(text: string): string {
  return String(text ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeSafeShotId(shotId: string): string {
  const cleaned = String(shotId ?? 'custom')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  return cleaned.slice(0, 24) || 'custom';
}

/**
 * Canonical descriptor strictly bound to (shotId, speaker, musicCue, spokenText).
 * Intentionally independent of directing profile or target audience calibration
 * so saved recordings remain reusable across visual/editorial adjustments.
 */
export function buildCanonicalVoiceDescriptor(input: CanonicalVoiceKeyInput): string {
  const safeShot = normalizeSafeShotId(input.shotId);
  const safeSpeaker = String(input.speaker ?? 'Narrador').trim();
  const safeMusic = String(input.musicCue ?? 'default')
    .replace(/\s+/g, ' ')
    .trim();
  const safeText = normalizeSpokenText(input.spokenText);
  return `v1|${safeShot}|${safeSpeaker}|${safeMusic}|${safeText}`;
}

function fnv1a32(str: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    hash ^= str.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash >>> 0;
}

function djb2Mix(str: string, seed: number): number {
  let hash = seed >>> 0;
  for (let i = 0; i < str.length; i++) {
    hash = (Math.imul(hash, 33) ^ str.charCodeAt(i)) >>> 0;
  }
  return hash >>> 0;
}

/**
 * Generates a deterministic, filesystem-safe canonical cache key from the shot spec.
 * Format: "<shotId>_<24-hex-chars>" matching /^[a-z0-9][a-z0-9_-]{3,79}$/.
 */
export function buildCanonicalVoiceKey(input: CanonicalVoiceKeyInput): string {
  const safeShot = normalizeSafeShotId(input.shotId);
  const descriptor = buildCanonicalVoiceDescriptor(input);
  const h1 = fnv1a32(descriptor, 0x811c9dc5).toString(16).padStart(8, '0');
  const h2 = fnv1a32(`salt:${descriptor}`, 0x9e3779b9).toString(16).padStart(8, '0');
  const h3 = djb2Mix(descriptor, 5381).toString(16).padStart(8, '0');
  return `${safeShot}_${h1}${h2}${h3}`;
}

export function buildShotVoiceKey(
  shot: Pick<ShotSpec, 'id' | 'speaker' | 'musicCue' | 'spokenText'>
): string {
  return buildCanonicalVoiceKey({
    shotId: shot.id,
    speaker: shot.speaker,
    musicCue: shot.musicCue,
    spokenText: shot.spokenText,
  });
}

export function isValidVoiceCacheKey(key: string): boolean {
  return /^[a-z0-9][a-z0-9_-]{3,79}$/i.test(key);
}

/**
 * Returns only shots that do not yet have a stored canonical key in `savedKeys`,
 * guaranteeing zero redundant TTS requests for already-cached shots.
 */
export function getMissingVoiceShots(
  shots: readonly ShotSpec[],
  savedKeys: ReadonlySet<string>
): ShotSpec[] {
  return shots.filter((shot) => !savedKeys.has(buildShotVoiceKey(shot)));
}

export type GeminiQuotaScope = 'minute' | 'day' | 'unknown';

export interface GeminiQuotaCooldownInfo {
  isQuota: boolean;
  scope: GeminiQuotaScope;
  retryAfterSec: number;
  retryAtMs: number;
}

/**
 * Computes seconds from `nowMs` until the next midnight in America/Los_Angeles (PT),
 * which is when Gemini API daily quotas reset.
 */
export function secondsUntilNextPtMidnight(nowMs = Date.now()): number {
  try {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).formatToParts(new Date(nowMs));
    const getNum = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? '0');
    const h = getNum('hour') % 24;
    const m = getNum('minute');
    const s = getNum('second');
    const elapsedTodaySec = h * 3600 + m * 60 + s;
    const remaining = 86400 - elapsedTodaySec;
    return Math.max(60, remaining);
  } catch {
    return 3600;
  }
}

/**
 * Extracts rate-limit / quota scope and retry delay from Gemini API error messages.
 */
export function parseGeminiQuotaInfo(message: string, nowMs = Date.now()): GeminiQuotaCooldownInfo {
  const msg = String(message ?? '');
  const isQuota = /429|RESOURCE_EXHAUSTED|quota|rate[_\s-]?limit/i.test(msg);
  if (!isQuota) {
    return { isQuota: false, scope: 'unknown', retryAfterSec: 0, retryAtMs: nowMs };
  }

  let scope: GeminiQuotaScope = 'unknown';
  if (/per[_\s-]?day|requestsperday|\bRPD\b|daily/i.test(msg)) {
    scope = 'day';
  } else if (/per[_\s-]?minute|requestsperminute|\bRPM\b|\bTPM\b|tokensperminute/i.test(msg)) {
    scope = 'minute';
  }

  let parsedSec = 0;
  const retryInMatch =
    msg.match(/retry\s+in\s+(\d+(?:\.\d+)?)\s*s/i) ||
    msg.match(/"retryDelay"\s*:\s*"(\d+(?:\.\d+)?)s"/i) ||
    msg.match(/retry-after[:\s]+(\d+)/i);
  if (retryInMatch) {
    parsedSec = Math.ceil(Number(retryInMatch[1]));
  } else {
    const minMatch = msg.match(/retry\s+in\s+(\d+(?:\.\d+)?)\s*m(?:in)?/i);
    if (minMatch) parsedSec = Math.ceil(Number(minMatch[1]) * 60);
  }

  let retryAfterSec = parsedSec;
  if (!Number.isFinite(retryAfterSec) || retryAfterSec <= 0) {
    retryAfterSec = scope === 'day' ? secondsUntilNextPtMidnight(nowMs) : 60;
  }
  retryAfterSec = Math.max(5, Math.min(86400, retryAfterSec));

  return {
    isQuota: true,
    scope,
    retryAfterSec,
    retryAtMs: nowMs + retryAfterSec * 1000,
  };
}

export function formatCooldownDuration(totalSec: number): string {
  const sec = Math.max(0, Math.ceil(totalSec));
  const h = Math.floor(sec / 3600);
  const m = Math.floor((sec % 3600) / 60);
  const s = sec % 60;
  if (h > 0) {
    return `${h}h ${String(m).padStart(2, '0')}m ${String(s).padStart(2, '0')}s`;
  }
  if (m > 0) {
    return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${s}s`;
}

export function matchShotIdFromFilename(fileName: string): string | null {
  const base = String(fileName ?? '').trim().toLowerCase();
  const match = base.match(/(?:^|[^a-z0-9])(s(?:0[1-9]|1[0-9]|2[0-4]))(?:[^a-z0-9]|$)/);
  return match ? match[1] : null;
}

export interface AutoResumePlanInput {
  autoResumeEnabled: boolean;
  quotaExhausted: boolean;
  quotaCooldownUntilMs: number;
  missingCount: number;
  geminiAvailable: boolean | null;
  isBatchRecording: boolean;
  nowMs?: number;
}

export type AutoResumeAction = 'none' | 'schedule' | 'resume_now';

/**
 * Pure state evaluator deciding whether missing-voice recording should schedule
 * an automatic retry, resume immediately once cooldown elapses, or stay idle.
 */
export function evaluateAutoResumeState(input: AutoResumePlanInput): {
  action: AutoResumeAction;
  delayMs: number;
} {
  if (
    !input.autoResumeEnabled ||
    input.isBatchRecording ||
    input.missingCount <= 0 ||
    input.geminiAvailable === false ||
    !input.quotaExhausted
  ) {
    return { action: 'none', delayMs: 0 };
  }

  const now = input.nowMs ?? Date.now();
  if (input.quotaCooldownUntilMs > now) {
    return {
      action: 'schedule',
      delayMs: Math.max(300, input.quotaCooldownUntilMs - now + 300),
    };
  }

  return { action: 'resume_now', delayMs: 0 };
}

