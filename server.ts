import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn, type ChildProcess } from 'child_process';
import { GoogleGenAI, Type } from '@google/genai';
import { createServer as createViteServer } from 'vite';
import {
  buildCanonicalVoiceKey,
  isValidVoiceCacheKey,
  normalizeSafeShotId,
  normalizeSpokenText,
  parseGeminiQuotaInfo,
  type GeminiQuotaScope,
} from './src/studio/voiceCacheKey.ts';
import { validateMp4Integrity, validateWavIntegrity } from './src/studio/wavArchive.ts';
import { analyzeLiteraryBook } from './src/factory/literaryAnalyzer.ts';
import type { BookPresetSummary } from './src/factory/types.ts';

function resolveServerPort(): number {
  const args = process.argv.slice(2);
  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port' && args[i + 1]) {
      const parsed = Number(args[i + 1]);
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) return parsed;
    } else if (arg.startsWith('--port=')) {
      const parsed = Number(arg.slice('--port='.length));
      if (Number.isInteger(parsed) && parsed > 0 && parsed <= 65535) return parsed;
    }
  }
  const envPort = Number(process.env.PORT || 3000);
  return Number.isInteger(envPort) && envPort > 0 && envPort <= 65535 ? envPort : 3000;
}

const PORT = resolveServerPort();
const isProd = process.env.NODE_ENV === 'production';

interface ExportSession {
  dir: string;
  fps: number;
  width: number;
  height: number;
  bitrateKbps: number;
  frameCount: number;
  frameExt: 'jpg' | 'png' | 'webp' | null;
  hasAudio: boolean;
  createdAt: number;
  lastActivityAt: number;
}

interface ExportQcReport {
  width: number;
  height: number;
  durationSec: number;
  videoCodec: string;
  audioCodec: string;
  meanVolumeDb?: number;
  maxVolumeDb?: number;
  passed: boolean;
}

interface ExportJob {
  id: string;
  dir: string;
  outPath: string;
  totalFrames: number;
  encodedFrames: number;
  status: 'encoding' | 'done' | 'error';
  error?: string;
  detail?: string;
  sizeBytes?: number;
  qcReport?: ExportQcReport;
  createdAt: number;
  cancelled?: boolean;
  proc?: ChildProcess;
}

const exportSessions = new Map<string, ExportSession>();
const exportJobs = new Map<string, ExportJob>();
const ttsCache = new Map<string, string>();
let ttsQuotaCooldownUntil = 0;
let ttsQuotaScope: GeminiQuotaScope = 'unknown';

const SAFE_SESSION_RE = /^diorama_[a-z0-9_]{6,48}$/i;
const SAFE_JOB_RE = /^job_[a-z0-9_]{6,48}$/i;

function detectImageExt(buf: Buffer): 'jpg' | 'png' | 'webp' | null {
  if (buf.byteLength >= 4 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) {
    return 'png';
  }
  if (buf.byteLength >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) {
    return 'jpg';
  }
  if (
    buf.byteLength >= 12 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return 'webp';
  }
  return null;
}

function cleanupExpiredExports() {
  const now = Date.now();
  for (const [id, sess] of exportSessions) {
    if (now - sess.lastActivityAt > 30 * 60 * 1000) {
      exportSessions.delete(id);
      try {
        fs.rmSync(sess.dir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }
  for (const [id, job] of exportJobs) {
    if (job.status !== 'encoding' && now - job.createdAt > 15 * 60 * 1000) {
      exportJobs.delete(id);
      try {
        fs.rmSync(job.dir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
  }
}

const VOICE_CACHE_DIR = path.resolve(process.cwd(), '.diorama-voice-cache');

function ensureVoiceCacheDir() {
  if (!fs.existsSync(VOICE_CACHE_DIR)) {
    fs.mkdirSync(VOICE_CACHE_DIR, { recursive: true });
  }
}

function resolveSafeVoicePaths(key: string): { wavPath: string; metaPath: string } | null {
  if (!isValidVoiceCacheKey(key)) return null;
  const wavPath = path.resolve(VOICE_CACHE_DIR, `${key}.wav`);
  const metaPath = path.resolve(VOICE_CACHE_DIR, `${key}.json`);
  if (
    !wavPath.startsWith(VOICE_CACHE_DIR + path.sep) ||
    !metaPath.startsWith(VOICE_CACHE_DIR + path.sep)
  ) {
    return null;
  }
  return { wavPath, metaPath };
}

function isValidWavBuffer(buf: Buffer): boolean {
  return (
    buf.byteLength > 44 &&
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WAVE'
  );
}

function ensureWavBuffer(buf: Buffer, sampleRate = 24000): Buffer {
  if (isValidWavBuffer(buf)) return buf;
  const header = Buffer.alloc(44);
  const dataSize = buf.byteLength;
  header.write('RIFF', 0, 'ascii');
  header.writeUInt32LE(36 + dataSize, 4);
  header.write('WAVE', 8, 'ascii');
  header.write('fmt ', 12, 'ascii');
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write('data', 36, 'ascii');
  header.writeUInt32LE(dataSize, 40);
  return Buffer.concat([header, buf]);
}

function listDiskVoiceClips(): Array<{
  key: string;
  shotId: string;
  speaker: string;
  musicCue: string;
  byteLength: number;
}> {
  ensureVoiceCacheDir();
  const entries = fs.readdirSync(VOICE_CACHE_DIR, { withFileTypes: true });
  const clips: Array<{
    key: string;
    shotId: string;
    speaker: string;
    musicCue: string;
    byteLength: number;
  }> = [];
  for (const ent of entries) {
    if (!ent.isFile() || !ent.name.endsWith('.wav')) continue;
    const key = ent.name.slice(0, -4);
    const paths = resolveSafeVoicePaths(key);
    if (!paths) continue;
    try {
      const stat = fs.statSync(paths.wavPath);
      if (stat.size <= 44) continue;
      const wavBuf = fs.readFileSync(paths.wavPath);
      if (!validateWavIntegrity(wavBuf).valid) continue;
      let shotId = key.split('_')[0] || 'custom';
      let speaker = 'Narrador';
      let musicCue = 'default';
      if (fs.existsSync(paths.metaPath)) {
        const meta = JSON.parse(fs.readFileSync(paths.metaPath, 'utf-8')) as {
          shotId?: string;
          speaker?: string;
          musicCue?: string;
        };
        if (meta.shotId) shotId = String(meta.shotId);
        if (meta.speaker) speaker = String(meta.speaker);
        if (meta.musicCue) musicCue = String(meta.musicCue);
      }
      clips.push({ key, shotId, speaker, musicCue, byteLength: stat.size });
    } catch {
      // ignore unreadable cache item
    }
  }
  return clips;
}

const SPEAKER_VOICE_MAP: Record<
  string,
  { voiceName: 'Charon' | 'Kore' | 'Fenrir' | 'Puck'; baseStyle: string }
> = {
  Narrador: {
    voiceName: 'Charon',
    baseStyle:
      'Mismo actor de doblaje masculino en español neutro constante, registro barítono grave y contenido, dicción clara y cadencia teatral uniforme de principio a fin. Mantén exactamente el mismo timbre, edad, acento y voz en todos los planos sin cambiar jamás de personaje',
  },
  Esposa: {
    voiceName: 'Kore',
    baseStyle:
      'Misma actriz de doblaje en español neutro constante, voz femenina serena, cálida y delicada con leve inquietud. Mantén exactamente el mismo timbre y acento',
  },
  Tabernero: {
    voiceName: 'Fenrir',
    baseStyle:
      'Mismo actor en español neutro constante, voz masculina ronca, grave y pausada de tabernero nocturno. Mantén exactamente el mismo timbre y acento',
  },
  Multitud: {
    voiceName: 'Puck',
    baseStyle:
      'Misma voz en español neutro constante, timbre ágil, exaltado y apremiante de asombro colectivo. Mantén exactamente el mismo acento',
  },
};

let ttsClientSingleton: GoogleGenAI | null = null;
let ttsClientKey = '';

function getTtsClient(): GoogleGenAI | null {
  const apiKey = process.env.GEMINI_API_KEY || '';
  if (!apiKey) return null;
  if (!ttsClientSingleton || ttsClientKey !== apiKey) {
    ttsClientKey = apiKey;
    // speechMetadata & speechConfig require v1beta
    ttsClientSingleton = new GoogleGenAI({
      apiKey,
      apiVersion: 'v1beta',
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return ttsClientSingleton;
}

function validateMp4FileOnDisk(filePath: string): {
  valid: boolean;
  reason?: string;
  sizeBytes: number;
  boxes: string[];
} {
  const stat = fs.statSync(filePath);
  const totalSize = stat.size;
  if (totalSize < 64) {
    return { valid: false, reason: 'El archivo MP4 está vacío o incompleto.', sizeBytes: totalSize, boxes: [] };
  }
  const fd = fs.openSync(filePath, 'r');
  try {
    const hdr = Buffer.alloc(16);
    const readAt = (pos: number, len: number): number => {
      let totalRead = 0;
      while (totalRead < len) {
        const n = fs.readSync(fd, hdr, totalRead, len - totalRead, pos + totalRead);
        if (n <= 0) break;
        totalRead += n;
      }
      return totalRead;
    };

    if (readAt(0, 12) < 12) {
      return { valid: false, reason: 'Cabecera MP4 truncada.', sizeBytes: totalSize, boxes: [] };
    }
    const firstType = hdr.toString('ascii', 4, 8);
    if (firstType !== 'ftyp') {
      return {
        valid: false,
        reason: `Cabecera MP4 inválida (se esperaba "ftyp", se recibió "${firstType}").`,
        sizeBytes: totalSize,
        boxes: [],
      };
    }

    const boxes: string[] = [];
    let offset = 0;
    while (offset + 8 <= totalSize) {
      if (readAt(offset, 8) < 8) {
        return { valid: false, reason: 'Cabecera de caja MP4 truncada.', sizeBytes: totalSize, boxes };
      }
      const size32 = hdr.readUInt32BE(0);
      const boxType = hdr.toString('ascii', 4, 8);
      let boxSize = size32;
      let headerSize = 8;

      if (size32 === 1) {
        if (offset + 16 > totalSize || readAt(offset + 8, 8) < 8) {
          return {
            valid: false,
            reason: `Caja MP4 "${boxType}" truncada en tamaño extendido.`,
            sizeBytes: totalSize,
            boxes,
          };
        }
        const hi = hdr.readUInt32BE(0);
        const lo = hdr.readUInt32BE(4);
        boxSize = hi * 4294967296 + lo;
        headerSize = 16;
      } else if (size32 === 0) {
        boxSize = totalSize - offset;
      }

      if (boxSize < headerSize || offset + boxSize > totalSize) {
        return { valid: false, reason: `Caja MP4 "${boxType}" truncada o dañada.`, sizeBytes: totalSize, boxes };
      }
      boxes.push(boxType);
      offset += boxSize;
    }

    if (!boxes.includes('moov')) {
      return { valid: false, reason: 'Falta índice de reproducción (moov).', sizeBytes: totalSize, boxes };
    }
    if (!boxes.includes('mdat')) {
      return { valid: false, reason: 'Faltan pistas de video/audio (mdat).', sizeBytes: totalSize, boxes };
    }
    return { valid: true, sizeBytes: totalSize, boxes };
  } finally {
    fs.closeSync(fd);
  }
}

function runFfmpeg(args: string[]): Promise<{ code: number | null; signal: NodeJS.Signals | null; stderr: string }> {
  return new Promise((resolve) => {
    const proc = spawn('ffmpeg', args);
    let stderr = '';
    proc.stderr.on('data', (chunk) => {
      stderr += String(chunk);
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    proc.on('close', (code, signal) => {
      resolve({ code, signal, stderr });
    });
    proc.on('error', (err) => {
      resolve({ code: 1, signal: null, stderr: err.message });
    });
  });
}

function buildExportFfmpegArgs(
  session: Pick<ExportSession, 'dir' | 'fps' | 'width' | 'height' | 'bitrateKbps' | 'frameExt'>,
  useAudio: boolean,
  outPath: string,
  audioPath: string,
  lowMemoryFallback = false
): string[] {
  const isLargeFrame = Math.max(session.width, session.height) >= 1080;
  const imgQueue = lowMemoryFallback ? '4' : isLargeFrame ? '8' : '16';
  const audioQueue = lowMemoryFallback ? '16' : '32';
  const threads = lowMemoryFallback || isLargeFrame ? '1' : '2';
  const preset = lowMemoryFallback ? 'ultrafast' : 'superfast';
  const x264Params = lowMemoryFallback
    ? 'rc-lookahead=0:sync-lookahead=0:bframes=0'
    : 'rc-lookahead=8:sync-lookahead=0:bframes=1';

  return [
    '-y',
    '-thread_queue_size',
    imgQueue,
    '-framerate',
    String(session.fps),
    '-i',
    path.join(session.dir, `frame_%05d.${session.frameExt}`),
    ...(useAudio ? ['-thread_queue_size', audioQueue, '-i', audioPath] : []),
    '-vf',
    `scale=${session.width}:${session.height}:flags=fast_bilinear,format=yuv420p,setsar=1`,
    '-c:v',
    'libx264',
    '-profile:v',
    'main',
    '-level:v',
    '4.0',
    '-preset',
    preset,
    '-x264-params',
    x264Params,
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(session.fps),
    '-g',
    String(session.fps * 2),
    '-colorspace',
    'bt709',
    '-color_primaries',
    'bt709',
    '-color_trc',
    'bt709',
    '-b:v',
    `${session.bitrateKbps}k`,
    '-maxrate',
    `${Math.round(session.bitrateKbps * 1.5)}k`,
    '-bufsize',
    `${session.bitrateKbps * 2}k`,
    '-threads',
    threads,
    ...(useAudio
      ? [
          '-c:a',
          'aac',
          '-b:a',
          '128k',
          '-ar',
          '44100',
          '-ac',
          '2',
          '-af',
          'aresample=async=1:first_pts=0',
          '-shortest',
        ]
      : []),
    '-movflags',
    '+faststart',
    '-progress',
    'pipe:1',
    '-nostats',
    outPath,
  ];
}

async function probeExportedMp4Qc(filePath: string): Promise<ExportQcReport | undefined> {
  try {
    const probeJson = await new Promise<string | null>((resolve) => {
      const p = spawn('ffprobe', [
        '-v',
        'quiet',
        '-print_format',
        'json',
        '-show_format',
        '-show_streams',
        filePath,
      ]);
      let out = '';
      const timer = setTimeout(() => {
        try { p.kill('SIGTERM'); } catch { /* ignore */ }
        resolve(null);
      }, 3500);
      p.stdout.on('data', (c) => { out += String(c); });
      p.on('close', (code) => {
        clearTimeout(timer);
        resolve(code === 0 ? out : null);
      });
      p.on('error', () => {
        clearTimeout(timer);
        resolve(null);
      });
    });

    if (!probeJson) return undefined;
    const parsed = JSON.parse(probeJson) as {
      format?: { duration?: string };
      streams?: Array<{ codec_type?: string; codec_name?: string; width?: number; height?: number }>;
    };
    const vStream = parsed.streams?.find((s) => s.codec_type === 'video');
    const aStream = parsed.streams?.find((s) => s.codec_type === 'audio');
    const durationSec = Number(parsed.format?.duration || 0);

    const volStderr = await new Promise<string>((resolve) => {
      const p = spawn('ffmpeg', ['-i', filePath, '-af', 'volumedetect', '-f', 'null', '-']);
      let err = '';
      const timer = setTimeout(() => {
        try { p.kill('SIGTERM'); } catch { /* ignore */ }
        resolve(err);
      }, 3500);
      p.stderr.on('data', (c) => { err += String(c); });
      p.on('close', () => {
        clearTimeout(timer);
        resolve(err);
      });
      p.on('error', () => {
        clearTimeout(timer);
        resolve('');
      });
    });

    const meanMatch = volStderr.match(/mean_volume:\s*([-\d.]+)\s*dB/i);
    const maxMatch = volStderr.match(/max_volume:\s*([-\d.]+)\s*dB/i);
    const meanVolumeDb = meanMatch ? Number(meanMatch[1]) : undefined;
    const maxVolumeDb = maxMatch ? Number(maxMatch[1]) : undefined;

    return {
      width: vStream?.width ?? 0,
      height: vStream?.height ?? 0,
      durationSec: Number.isFinite(durationSec) ? Number(durationSec.toFixed(2)) : 0,
      videoCodec: vStream?.codec_name ?? 'h264',
      audioCodec: aStream?.codec_name ?? 'none',
      ...(meanVolumeDb !== undefined && Number.isFinite(meanVolumeDb) ? { meanVolumeDb } : {}),
      ...(maxVolumeDb !== undefined && Number.isFinite(maxVolumeDb) ? { maxVolumeDb } : {}),
      passed: Boolean(vStream && (vStream.width ?? 0) > 0 && durationSec > 0),
    };
  } catch {
    return undefined;
  }
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '60mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, ffmpeg: fs.existsSync('/usr/bin/ffmpeg') });
  });

  app.get('/api/books/presets', (_req, res) => {
    const presets: BookPresetSummary[] = [
      {
        bookId: 'el-gato-negro-poe-integral-v2',
        title: 'El gato negro (Edición Integral PDF · Motor Gráfico Avanzado)',
        author: 'Edgar Allan Poe',
        isBuiltinReference: true,
        totalLines: 42,
        chapterCount: 12,
        sceneCount: 42,
        durationSec: 1639,
      },
      {
        bookId: 'el-gato-negro-poe',
        title: 'El gato negro (Versión Antigua · Clásica)',
        author: 'Edgar Allan Poe',
        isBuiltinReference: true,
        totalLines: 141,
        chapterCount: 12,
        sceneCount: 24,
        durationSec: 305,
      },
    ];
    res.json({
      presets,
      awaitingUserNextBook: true,
    });
  });

  app.post('/api/books/analyze', (req, res) => {
    const { rawText, title, author, audienceMode } = req.body ?? {};
    if (typeof rawText !== 'string' || rawText.trim().length < 20) {
      res.status(400).json({ error: 'Proporciona el texto literario completo (mínimo 20 caracteres).' });
      return;
    }
    if (rawText.length > 2_500_000) {
      res.status(413).json({ error: 'El manuscrito excede el límite de 2.5 MB por análisis directo.' });
      return;
    }
    const pkg = analyzeLiteraryBook(rawText, {
      title: typeof title === 'string' && title.trim() ? title.trim() : undefined,
      author: typeof author === 'string' && author.trim() ? author.trim() : undefined,
      audienceMode:
        audienceMode === 'juvenil' || audienceMode === 'infantil' || audienceMode === 'adulto'
          ? audienceMode
          : 'adulto',
    });
    res.json(pkg);
  });

  ensureVoiceCacheDir();

  app.get('/api/tts/status', (_req, res) => {
    const clips = listDiskVoiceClips();
    const now = Date.now();
    if (ttsQuotaCooldownUntil > 0 && now >= ttsQuotaCooldownUntil) {
      ttsQuotaCooldownUntil = 0;
      ttsQuotaScope = 'unknown';
    }
    const cooldownRemainingSec =
      ttsQuotaCooldownUntil > now ? Math.ceil((ttsQuotaCooldownUntil - now) / 1000) : 0;
    res.json({
      geminiTtsAvailable: Boolean(process.env.GEMINI_API_KEY),
      diskCacheCount: clips.length,
      cooldownRemainingSec,
      quotaScope: cooldownRemainingSec > 0 ? ttsQuotaScope : 'unknown',
      retryAtIso: cooldownRemainingSec > 0 ? new Date(ttsQuotaCooldownUntil).toISOString() : null,
    });
  });

  app.get('/api/tts/cache', (_req, res) => {
    const clips = listDiskVoiceClips();
    res.json({ clips });
  });

  app.get('/api/tts/cache/:key', (req, res) => {
    const key = String(req.params.key || '');
    const paths = resolveSafeVoicePaths(key);
    if (!paths || !fs.existsSync(paths.wavPath)) {
      res.status(200).json({ available: false, error: 'Cached voice clip not found' });
      return;
    }
    try {
      const wavBuf = fs.readFileSync(paths.wavPath);
      const check = validateWavIntegrity(wavBuf);
      if (!check.valid) {
        res.status(404).json({ available: false, error: check.reason || 'Invalid cached WAV file' });
        return;
      }
      const b64 = wavBuf.toString('base64');
      ttsCache.set(key, b64);
      res.json({ available: true, key, mimeType: 'audio/wav', audioBase64: b64, cached: true });
    } catch {
      res.status(500).json({ available: false, error: 'Failed to read cached voice clip' });
    }
  });

  app.post('/api/tts/cache/sync', (req, res) => {
    const { key = '', shotId = 'custom', speaker = 'Narrador', musicCue = 'default', audioBase64 = '' } =
      req.body ?? {};
    const safeKey = String(key);
    const paths = resolveSafeVoicePaths(safeKey);
    if (!paths || typeof audioBase64 !== 'string' || !audioBase64) {
      res.status(400).json({ synced: false, error: 'Invalid voice cache sync payload' });
      return;
    }
    if (fs.existsSync(paths.wavPath)) {
      try {
        const existingBuf = fs.readFileSync(paths.wavPath);
        if (validateWavIntegrity(existingBuf).valid) {
          res.json({ synced: true, key: safeKey, alreadyExists: true });
          return;
        }
      } catch {
        // replace unreadable file
      }
    }
    try {
      const cleanB64 = audioBase64.includes(',') ? audioBase64.split(',').pop() || '' : audioBase64;
      const wavBuf = Buffer.from(cleanB64, 'base64');
      const check = validateWavIntegrity(wavBuf);
      if (!check.valid) {
        res.status(400).json({ synced: false, error: check.reason || 'Invalid WAV payload' });
        return;
      }
      fs.writeFileSync(paths.wavPath, wavBuf);
      fs.writeFileSync(
        paths.metaPath,
        JSON.stringify({
          key: safeKey,
          shotId: normalizeSafeShotId(String(shotId)),
          speaker: String(speaker),
          musicCue: String(musicCue),
          byteLength: wavBuf.byteLength,
          updatedAt: Date.now(),
        })
      );
      ttsCache.set(safeKey, wavBuf.toString('base64'));
      res.json({ synced: true, key: safeKey, byteLength: wavBuf.byteLength });
    } catch {
      res.status(500).json({ synced: false, error: 'Failed to persist voice cache clip' });
    }
  });

  app.post('/api/tts', async (req, res) => {
    const {
      shotId = 'custom',
      speaker = 'Narrador',
      musicCue = 'default',
      text = '',
      emotion = '',
    } = req.body ?? {};
    const cleanText = normalizeSpokenText(String(text));
    if (!cleanText) {
      res.status(400).json({ error: 'Missing text for speech synthesis' });
      return;
    }

    const safeShotId = normalizeSafeShotId(String(shotId));
    const safeSpeaker = String(speaker || 'Narrador').trim();
    const safeMusicCue = String(musicCue || 'default').replace(/\s+/g, ' ').trim();
    const canonicalKey = buildCanonicalVoiceKey({
      shotId: safeShotId,
      speaker: safeSpeaker,
      musicCue: safeMusicCue,
      spokenText: cleanText,
    });
    const paths = resolveSafeVoicePaths(canonicalKey);

    // 1. Check in-memory and server disk cache FIRST (zero Gemini quota spent!)
    const memCached = ttsCache.get(canonicalKey);
    if (memCached) {
      res.json({
        available: true,
        key: canonicalKey,
        mimeType: 'audio/wav',
        audioBase64: memCached,
        cached: true,
      });
      return;
    }

    if (paths && fs.existsSync(paths.wavPath)) {
      try {
        const diskBuf = fs.readFileSync(paths.wavPath);
        if (isValidWavBuffer(diskBuf)) {
          const b64 = diskBuf.toString('base64');
          ttsCache.set(canonicalKey, b64);
          res.json({
            available: true,
            key: canonicalKey,
            mimeType: 'audio/wav',
            audioBase64: b64,
            cached: true,
          });
          return;
        }
      } catch {
        // fall through to synthesize if corrupt
      }
    }

    // 2. Only hit Gemini TTS when not cached anywhere on disk
    const ttsAi = getTtsClient();
    if (!ttsAi) {
      res.status(503).json({ available: false, reason: 'GEMINI_API_KEY not configured' });
      return;
    }

    const now = Date.now();
    if (ttsQuotaCooldownUntil > now) {
      const remaining = Math.ceil((ttsQuotaCooldownUntil - now) / 1000);
      res.status(429).json({
        available: false,
        quotaExhausted: true,
        cooldownRemainingSec: remaining,
        quotaScope: ttsQuotaScope,
        retryAtIso: new Date(ttsQuotaCooldownUntil).toISOString(),
        error: `Cuota en espera (${remaining}s restantes).`,
      });
      return;
    }

    const persona = SPEAKER_VOICE_MAP[safeSpeaker] ?? SPEAKER_VOICE_MAP.Narrador;
    const conciseEmotion = emotion
      ? String(emotion).replace(/\s+/g, ' ').trim().slice(0, 140)
      : '';
    const actingCue =
      'Interpretación teatral constante en español neutro, respetando pausas dramáticas sin alterar jamás el timbre, edad, género ni acento base';
    const stylePrompt = conciseEmotion
      ? `${persona.baseStyle}. ${actingCue}. Matiz emocional: ${conciseEmotion}`
      : `${persona.baseStyle}. ${actingCue}`;

    try {
      const response = await ttsAi.models.generateContent({
        model: 'gemini-3.8-flash-lite-tts',
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                speechMetadata: {
                  style: stylePrompt,
                },
              },
            ],
          },
        ],
        config: {
          temperature: 0.2,
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: persona.voiceName },
            },
          },
        },
      });

      const base64Audio = response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
      if (!base64Audio) {
        res.status(502).json({ available: false, error: 'Empty audio payload from TTS model' });
        return;
      }

      const rawBuf = Buffer.from(base64Audio, 'base64');
      const wavBuf = ensureWavBuffer(rawBuf, 24000);
      const integrity = validateWavIntegrity(wavBuf);
      if (!integrity.valid) {
        res.status(502).json({
          available: false,
          error: `Audio TTS generado incompleto o inválido: ${integrity.reason || 'fallo de integridad WAV'}`,
        });
        return;
      }
      const finalBase64 = wavBuf.toString('base64');

      if (paths) {
        try {
          fs.writeFileSync(paths.wavPath, wavBuf);
          fs.writeFileSync(
            paths.metaPath,
            JSON.stringify({
              key: canonicalKey,
              shotId: safeShotId,
              speaker: safeSpeaker,
              musicCue: safeMusicCue,
              voiceName: persona.voiceName,
              byteLength: wavBuf.byteLength,
              updatedAt: Date.now(),
            })
          );
        } catch {
          // non-fatal disk write error
        }
      }

      if (ttsCache.size > 64) {
        const firstKey = ttsCache.keys().next().value;
        if (firstKey) ttsCache.delete(firstKey);
      }
      ttsQuotaCooldownUntil = 0;
      ttsQuotaScope = 'unknown';
      ttsCache.set(canonicalKey, finalBase64);
      res.json({
        available: true,
        key: canonicalKey,
        mimeType: 'audio/wav',
        audioBase64: finalBase64,
        voiceName: persona.voiceName,
        cached: false,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'TTS generation failed';
      const quotaInfo = parseGeminiQuotaInfo(msg);
      if (quotaInfo.isQuota) {
        ttsQuotaCooldownUntil = quotaInfo.retryAtMs;
        ttsQuotaScope = quotaInfo.scope;
      }
      res.status(quotaInfo.isQuota ? 429 : 502).json({
        available: false,
        quotaExhausted: quotaInfo.isQuota,
        cooldownRemainingSec: quotaInfo.retryAfterSec,
        quotaScope: quotaInfo.scope,
        retryAtIso: quotaInfo.isQuota ? new Date(quotaInfo.retryAtMs).toISOString() : null,
        error: msg,
      });
    }
  });

  app.get('/api/literary-source', (_req, res) => {
    const filePath = path.resolve(process.cwd(), 'public/assets/aistudio/el_gato_negro_91b53c19.txt');
    if (!fs.existsSync(filePath)) {
      res.status(404).json({ error: 'Literary source file not found' });
      return;
    }
    const raw = fs.readFileSync(filePath, 'utf-8').replace(/\r\n/g, '\n');
    const lines = raw.split('\n');
    while (lines.length > 0 && lines[lines.length - 1].trim() === '') {
      lines.pop();
    }
    res.json({
      title: lines[0] || 'El gato negro',
      totalLines: lines.length,
      lines,
    });
  });

  app.post('/api/audit/visual', async (req, res) => {
    const ai = getTtsClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY no configurada en el servidor para auditoría visual multimodal.',
      });
      return;
    }

    const { imageBase64 = '', angleLabel = 'general', setId = 'cell', shotTitle = '', technicalSummary = '' } =
      req.body ?? {};
    if (typeof imageBase64 !== 'string' || !imageBase64) {
      res.status(400).json({ error: 'Se requiere una captura imageBase64 válida.' });
      return;
    }
    const cleanB64 = imageBase64.includes(',') ? imageBase64.split(',').pop() || '' : imageBase64;
    if (cleanB64.length < 100) {
      res.status(400).json({ error: 'Imagen capturada demasiado pequeña o corrupta.' });
      return;
    }

    try {
      const prompt = [
        `Eres el Director de Fotografía y Supervisor VFX de Diorama Cinema Studio evaluando un fotograma 3D de "El gato negro" de Edgar Allan Poe bajo la Directiva Maestra de Calidad Cinematográfica.`,
        `Set activo: ${String(setId)}. Plano: ${String(shotTitle)}. Ángulo inspeccionado: ${String(angleLabel)}.`,
        technicalSummary ? `Telemetría técnica 3D: ${String(technicalSummary)}` : '',
        `Evalúa visualmente la imagen con exigencia de producción cinematográfica (0 a 100 por categoría), rechazando apariencia de maqueta básica o escena vacía:`,
        `- characters: rostros esculpidos con cuencas/mejillas/nariz/párpados/cejas/expresión, cabello en mechones con volumen, vestuario victoriano con solapas/pliegues/puños/cintura y caída de tela (no bloques planos), proporciones y contacto firme de pies con el suelo.`,
        `- environment: arquitectura completa en 3 planos (primer plano, plano medio y fondo cerrado con muros con espesor, ventanas/arcadas con profundidad, techos/vigas o fachadas vecinas), riqueza de muebles y utilería CC0/procedural de época acorde al texto literario.`,
        `- materials: diferenciación física clara entre madera envejecida, piedra/mampostería, tela/terciopelo, metal con brillos y vidrio; mapas Normal/AO sin plásticos brillantes ni rayas estiradas ni motas flotantes gruesas.`,
        `- lighting: claroscuro gótico, luz práctica coherente (hogar, candil, farol, incendio), sombras proyectadas y de contacto en el suelo, profundidad atmosférica sin sobreexposición ni negro aplastado.`,
        `- render: composición cinematográfica en primer/medio/fondo, encuadre sin cortes de cabezas ni solapamientos accidentales (patas/accesorios atravesando cuerpos o muebles), nitidez y unidad cromática.`,
        `Si detectas áreas de mejora en iluminación, contraste, niebla, relieve o distancia de cámara, propón deltas acotados en "corrections" usando solo param en: ["exposure","keyIntensityMul","rimIntensityMul","hemiIntensityMul","fogDensityMul","normalScaleMul","aoIntensityMul","camPullbackMul"] con delta entre -0.18 y 0.18.`,
      ]
        .filter(Boolean)
        .join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [
          {
            role: 'user',
            parts: [
              { inlineData: { mimeType: 'image/png', data: cleanB64 } },
              { text: prompt },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              approved: { type: Type.BOOLEAN },
              overallScore: { type: Type.NUMBER },
              categoryScores: {
                type: Type.OBJECT,
                properties: {
                  characters: { type: Type.NUMBER },
                  environment: { type: Type.NUMBER },
                  materials: { type: Type.NUMBER },
                  lighting: { type: Type.NUMBER },
                  render: { type: Type.NUMBER },
                },
                required: ['characters', 'environment', 'materials', 'lighting', 'render'],
              },
              issues: { type: Type.ARRAY, items: { type: Type.STRING } },
              corrections: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    param: { type: Type.STRING },
                    delta: { type: Type.NUMBER },
                    reason: { type: Type.STRING },
                  },
                  required: ['param', 'delta', 'reason'],
                },
              },
              summary: { type: Type.STRING },
            },
            required: ['approved', 'overallScore', 'categoryScores', 'issues', 'corrections', 'summary'],
          },
        },
      });

      const rawText = response.text || '';
      const parsed = JSON.parse(rawText);
      res.json(parsed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al consultar Gemini Vision.';
      res.status(502).json({ error: `Auditoría visual Gemini falló: ${msg}` });
    }
  });

  app.post('/api/director/plan', async (req, res) => {
    const ai = getTtsClient();
    if (!ai) {
      res.status(503).json({
        error: 'GEMINI_API_KEY no configurada en el servidor para planificar dirección cinematográfica IA.',
      });
      return;
    }

    const {
      shotId = 's03',
      shotTitle = '',
      speaker = 'Narrador',
      spokenText = '',
      setId = 'parlor',
      lightingMood = 'warm_hearth',
      castActive = ['narrator'],
      preferredPhotographyProfile = 'auto',
    } = req.body ?? {};

    if (typeof spokenText !== 'string' || !spokenText.trim()) {
      res.status(400).json({ error: 'Se requiere spokenText del plano para generar dirección cinematográfica.' });
      return;
    }

    try {
      const prompt = [
        'Eres el Director Cinematográfico IA de Diorama Cinema Studio (4 departamentos coordinados: Cámara, Actores, Escena, Fotografía y Montaje).',
        `Planifica la puesta en escena y realización de 2 o 3 planos cinematográficos encadenados para "${String(shotId)}: ${String(shotTitle)}" de "El gato negro" de Edgar Allan Poe.`,
        `Set 3D activo: ${String(setId)}. Atmósfera base: ${String(lightingMood)}. Habla: ${String(speaker)}. Reparto visible: ${Array.isArray(castActive) ? castActive.join(', ') : String(castActive)}.`,
        `Texto hablado exacto: "${spokenText}"`,
        preferredPhotographyProfile !== 'auto'
          ? `Perfil fotográfico solicitado por el usuario: ${String(preferredPhotographyProfile)}.`
          : 'Elige el perfil fotográfico más adecuado entre: suspense, horror, accion, conversacion, exterior, interior, nocturno.',
        'Reglas estrictas de dirección:',
        '1. PROHIBIDO mantener planos fijos al pecho u órbitas automáticas sin intención.',
        '2. Varía tipos de plano (GPG, PG, PE, PA, PM, PP, PPP, OTS, contraplano, POV, PD, picado, contrapicado, reaccion) y movimientos (dolly_in, dolly_out, tracking, truck_left, truck_right, crane_up, crane_down, pan, tilt, arc, whip_pan, rack_focus, dolly_zoom, handheld, shake) sin repetir el mismo par consecutivo.',
        '3. Asigna emoción real de actuación (ira, miedo, tristeza, alegria, sorpresa, desconfianza, tension, determinacion, desesperacion) tanto al hablante como al interlocutor/receptor si está presente.',
        '4. Justifica cada corte en cutMotivation en español conciso.',
      ].join('\n');

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: [{ role: 'user', parts: [{ text: prompt }] }],
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              sceneSummary: { type: Type.STRING },
              photographyProfile: {
                type: Type.STRING,
                enum: ['suspense', 'horror', 'accion', 'conversacion', 'exterior', 'interior', 'nocturno'],
              },
              beats: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    shotType: {
                      type: Type.STRING,
                      enum: [
                        'GPG', 'PG', 'PE', 'PA', 'PM', 'PP', 'PPP',
                        'OTS', 'contraplano', 'POV', 'PD', 'picado', 'contrapicado', 'reaccion',
                      ],
                    },
                    movement: {
                      type: Type.STRING,
                      enum: [
                        'dolly_in', 'dolly_out', 'tracking', 'truck_left', 'truck_right',
                        'crane_up', 'crane_down', 'pan', 'tilt', 'arc', 'whip_pan',
                        'rack_focus', 'dolly_zoom', 'handheld', 'shake',
                      ],
                    },
                    subject: {
                      type: Type.STRING,
                      enum: [
                        'narrator', 'wife', 'servant', 'tavernkeeper',
                        'crowd1', 'crowd2', 'officer1', 'officer2', 'officer3',
                        'pluto', 'cat2', 'prop_knife', 'prop_axe', 'prop_wall', 'prop_bottle',
                      ],
                    },
                    secondarySubject: {
                      type: Type.STRING,
                      enum: [
                        'narrator', 'wife', 'servant', 'tavernkeeper',
                        'crowd1', 'crowd2', 'officer1', 'officer2', 'officer3',
                        'pluto', 'cat2', 'prop_knife', 'prop_axe', 'prop_wall', 'prop_bottle',
                      ],
                    },
                    durationFraction: { type: Type.NUMBER },
                    speakerEmotion: {
                      type: Type.STRING,
                      enum: [
                        'ira', 'miedo', 'tristeza', 'alegria', 'sorpresa',
                        'desconfianza', 'tension', 'determinacion', 'desesperacion',
                      ],
                    },
                    listenerEmotion: {
                      type: Type.STRING,
                      enum: [
                        'ira', 'miedo', 'tristeza', 'alegria', 'sorpresa',
                        'desconfianza', 'tension', 'determinacion', 'desesperacion',
                      ],
                    },
                    gestureKind: {
                      type: Type.STRING,
                      enum: [
                        'none', 'conversational', 'plead', 'accuse', 'recoil',
                        'clench', 'point', 'defensive_chest', 'slam_cane', 'strike',
                      ],
                    },
                    choreographyStage: {
                      type: Type.STRING,
                      enum: ['preparacion', 'ejecucion', 'impacto', 'reaccion', 'consecuencia'],
                    },
                    cutMotivation: { type: Type.STRING },
                  },
                  required: [
                    'shotType',
                    'movement',
                    'subject',
                    'durationFraction',
                    'speakerEmotion',
                    'cutMotivation',
                  ],
                },
              },
            },
            required: ['sceneSummary', 'photographyProfile', 'beats'],
          },
        },
      });

      const parsed = JSON.parse(response.text || '{}');
      res.json(parsed);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Error al consultar Director Cinematográfico IA.';
      res.status(502).json({ error: `Planificación del Director IA falló: ${msg}` });
    }
  });

  app.post('/api/export/start', (req, res) => {
    cleanupExpiredExports();
    const { width = 1280, height = 720, fps = 24, bitrateKbps = 4000 } = req.body ?? {};
    const safeW = Math.min(1920, Math.max(320, Math.round(Number(width) / 2) * 2));
    const safeH = Math.min(1920, Math.max(320, Math.round(Number(height) / 2) * 2));
    const safeFps = Math.min(60, Math.max(12, Math.round(Number(fps))));
    const safeBitrate = Math.min(16000, Math.max(800, Math.round(Number(bitrateKbps))));

    const sessionId = `diorama_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), `${sessionId}_`));

    const now = Date.now();
    exportSessions.set(sessionId, {
      dir,
      fps: safeFps,
      width: safeW,
      height: safeH,
      bitrateKbps: safeBitrate,
      frameCount: 0,
      frameExt: null,
      hasAudio: false,
      createdAt: now,
      lastActivityAt: now,
    });
    res.json({ sessionId });
  });

  app.post('/api/export/chunk', (req, res) => {
    const { sessionId, frames, startIndex } = req.body ?? {};
    const safeId = String(sessionId || '');
    const session = SAFE_SESSION_RE.test(safeId) ? exportSessions.get(safeId) : undefined;
    if (!session || !Array.isArray(frames)) {
      res.status(400).json({ error: 'Sesión de exportación o lote de cuadros inválido.' });
      return;
    }

    session.lastActivityAt = Date.now();
    const hasExplicitStart = Number.isInteger(startIndex) && Number(startIndex) >= 0;
    let writeOffset = 0;

    for (const dataUrl of frames) {
      if (typeof dataUrl !== 'string') continue;
      const comma = dataUrl.indexOf(',');
      const b64 = comma >= 0 ? dataUrl.slice(comma + 1) : dataUrl;
      const rawBuf = Buffer.from(b64, 'base64');
      if (rawBuf.byteLength < 32) continue;

      const detectedExt = detectImageExt(rawBuf) ?? 'jpg';
      if (!session.frameExt) {
        session.frameExt = detectedExt;
      }
      const ext = session.frameExt;
      const targetIdx = hasExplicitStart ? Number(startIndex) + writeOffset : session.frameCount;
      writeOffset++;
      const idxStr = String(targetIdx).padStart(5, '0');
      const framePath = path.resolve(session.dir, `frame_${idxStr}.${ext}`);
      if (!framePath.startsWith(session.dir + path.sep)) continue;
      fs.writeFileSync(framePath, rawBuf);
      session.frameCount = Math.max(session.frameCount, targetIdx + 1);
    }

    res.json({ frameCount: session.frameCount });
  });

  app.post(
    '/api/export/audio/:sessionId',
    express.raw({ type: ['audio/wav', 'application/octet-stream'], limit: '128mb' }),
    (req, res) => {
      const safeId = String(req.params.sessionId || '');
      const session = SAFE_SESSION_RE.test(safeId) ? exportSessions.get(safeId) : undefined;
      if (!session) {
        res.status(400).json({ error: 'Sesión de exportación desconocida.' });
        return;
      }
      session.lastActivityAt = Date.now();
      const wavBuf = Buffer.isBuffer(req.body) ? req.body : Buffer.alloc(0);
      if (!isValidWavBuffer(wavBuf)) {
        res.status(400).json({ error: 'Archivo WAV inválido.' });
        return;
      }
      const audioPath = path.resolve(session.dir, 'audio.wav');
      if (!audioPath.startsWith(session.dir + path.sep)) {
        res.status(400).json({ error: 'Ruta de audio inválida.' });
        return;
      }
      fs.writeFileSync(audioPath, wavBuf);
      session.hasAudio = true;
      res.json({ ok: true, byteLength: wavBuf.byteLength });
    }
  );

  app.post('/api/export/finish', async (req, res) => {
    const { sessionId, wavBase64, sync } = req.body ?? {};
    const safeId = String(sessionId || '');
    const session = SAFE_SESSION_RE.test(safeId) ? exportSessions.get(safeId) : undefined;
    if (!session) {
      res.status(400).json({ error: 'Sesión de exportación desconocida o expirada.' });
      return;
    }

    if (session.frameCount === 0 || !session.frameExt) {
      exportSessions.delete(safeId);
      try {
        fs.rmSync(session.dir, { recursive: true, force: true });
      } catch {
        // ignore
      }
      res.status(400).json({ error: 'No se recibieron cuadros válidos para codificar.' });
      return;
    }

    const outPath = path.resolve(session.dir, 'output.mp4');
    const audioPath = path.resolve(session.dir, 'audio.wav');
    if (typeof wavBase64 === 'string' && wavBase64.length > 0 && !session.hasAudio) {
      const comma = wavBase64.indexOf(',');
      const clean = comma >= 0 ? wavBase64.slice(comma + 1) : wavBase64;
      const wavBuf = Buffer.from(clean, 'base64');
      if (isValidWavBuffer(wavBuf)) {
        fs.writeFileSync(audioPath, wavBuf);
        session.hasAudio = true;
      }
    }

    const useAudio = session.hasAudio && fs.existsSync(audioPath);
    const sessionSnap = {
      dir: session.dir,
      fps: session.fps,
      width: session.width,
      height: session.height,
      bitrateKbps: session.bitrateKbps,
      frameExt: session.frameExt,
    };
    const primaryArgs = buildExportFfmpegArgs(sessionSnap, useAudio, outPath, audioPath, false);

    // Synchronous path kept optional for small test clips; async job path prevents proxy timeouts
    if (sync === true) {
      try {
        let result = await runFfmpeg(primaryArgs);
        if (result.code !== 0 || !fs.existsSync(outPath)) {
          try {
            if (fs.existsSync(outPath)) fs.rmSync(outPath, { force: true });
          } catch {
            // ignore
          }
          const fallbackArgs = buildExportFfmpegArgs(sessionSnap, useAudio, outPath, audioPath, true);
          result = await runFfmpeg(fallbackArgs);
        }
        if (result.code !== 0 || !fs.existsSync(outPath)) {
          const exitNote = result.signal ? `Señal ${result.signal}` : `Código ${result.code}`;
          res.status(500).json({
            error: 'FFmpeg encode failed',
            detail: `${exitNote} · ${result.stderr.slice(-560)}`,
          });
          return;
        }
        const mp4Buffer = fs.readFileSync(outPath);
        const mp4Check = validateMp4Integrity(mp4Buffer);
        if (!mp4Check.valid) {
          res.status(500).json({ error: 'El MP4 generado resultó incompleto', detail: mp4Check.reason });
          return;
        }
        res.setHeader('Content-Type', 'video/mp4');
        res.setHeader('Content-Disposition', 'attachment; filename="el-gato-negro-diorama.mp4"');
        res.setHeader('Cache-Control', 'no-store');
        res.setHeader('X-Content-Type-Options', 'nosniff');
        res.send(mp4Buffer);
      } finally {
        exportSessions.delete(safeId);
        try {
          fs.rmSync(session.dir, { recursive: true, force: true });
        } catch {
          // ignore
        }
      }
      return;
    }

    const jobId = `job_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const job: ExportJob = {
      id: jobId,
      dir: session.dir,
      outPath,
      totalFrames: session.frameCount,
      encodedFrames: 0,
      status: 'encoding',
      createdAt: Date.now(),
    };
    exportJobs.set(jobId, job);
    exportSessions.delete(safeId);

    const cleanupIntermediates = (keepOutput: boolean) => {
      try {
        if (!keepOutput) {
          fs.rmSync(job.dir, { recursive: true, force: true });
          return;
        }
        for (const entry of fs.readdirSync(job.dir)) {
          if (entry !== 'output.mp4') {
            fs.rmSync(path.join(job.dir, entry), { force: true });
          }
        }
      } catch {
        // ignore
      }
    };

    const launchEncodePass = (isFallback: boolean) => {
      if (job.cancelled) return;
      const args = isFallback
        ? buildExportFfmpegArgs(sessionSnap, useAudio, outPath, audioPath, true)
        : primaryArgs;
      if (isFallback) {
        try {
          if (fs.existsSync(outPath)) fs.rmSync(outPath, { force: true });
        } catch {
          // ignore
        }
        job.encodedFrames = 0;
      }

      const proc = spawn('ffmpeg', args);
      job.proc = proc;
      let stderr = '';
      let stdoutBuf = '';
      proc.stdout.on('data', (chunk) => {
        stdoutBuf += String(chunk);
        const lines = stdoutBuf.split('\n');
        stdoutBuf = lines.pop() ?? '';
        for (const line of lines) {
          if (line.startsWith('frame=')) {
            const n = parseInt(line.slice(6).trim(), 10);
            if (Number.isFinite(n)) job.encodedFrames = Math.min(job.totalFrames, n);
          }
        }
      });
      proc.stderr.on('data', (chunk) => {
        stderr += String(chunk);
        if (stderr.length > 4000) stderr = stderr.slice(-4000);
      });
      proc.on('close', (code, signal) => {
        job.proc = undefined;
        if (job.cancelled) {
          cleanupIntermediates(false);
          return;
        }
        if (code === 0 && fs.existsSync(outPath)) {
          try {
            const mp4Check = validateMp4FileOnDisk(outPath);
            if (mp4Check.valid) {
              void probeExportedMp4Qc(outPath)
                .then((qcReport) => {
                  job.encodedFrames = job.totalFrames;
                  job.sizeBytes = mp4Check.sizeBytes;
                  job.qcReport = qcReport;
                  job.status = 'done';
                  cleanupIntermediates(true);
                })
                .catch(() => {
                  job.encodedFrames = job.totalFrames;
                  job.sizeBytes = mp4Check.sizeBytes;
                  job.status = 'done';
                  cleanupIntermediates(true);
                });
              return;
            }
            job.status = 'error';
            job.error = 'El video MP4 generado está incompleto';
            job.detail = mp4Check.reason;
            cleanupIntermediates(false);
            return;
          } catch (err) {
            job.status = 'error';
            job.error = 'No se pudo verificar el archivo MP4 generado';
            job.detail = err instanceof Error ? err.message : undefined;
            cleanupIntermediates(false);
            return;
          }
        }
        if (!isFallback) {
          launchEncodePass(true);
          return;
        }
        const exitNote = signal
          ? `Señal ${signal} (memoria insuficiente o proceso interrumpido)`
          : `Código ${code ?? 'desconocido'}`;
        job.status = 'error';
        job.error = 'FFmpeg encode failed';
        job.detail = `${exitNote} · ${stderr.slice(-520)}`;
        cleanupIntermediates(false);
      });
      proc.on('error', (err) => {
        job.proc = undefined;
        if (job.cancelled) {
          cleanupIntermediates(false);
          return;
        }
        if (!isFallback) {
          launchEncodePass(true);
          return;
        }
        job.status = 'error';
        job.error = 'FFmpeg process error';
        job.detail = err.message;
        cleanupIntermediates(false);
      });
    };

    launchEncodePass(false);

    res.status(202).json({ jobId, status: 'encoding', totalFrames: job.totalFrames });
  });

  app.get('/api/export/status/:jobId', (req, res) => {
    const safeJobId = String(req.params.jobId || '');
    const job = SAFE_JOB_RE.test(safeJobId) ? exportJobs.get(safeJobId) : undefined;
    if (!job) {
      res.status(404).json({ error: 'Trabajo de exportación no encontrado.' });
      return;
    }
    const progress =
      job.status === 'done'
        ? 100
        : job.totalFrames > 0
        ? Math.min(99, Math.round((job.encodedFrames / job.totalFrames) * 100))
        : 0;
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      jobId: job.id,
      status: job.status,
      encodedFrames: job.encodedFrames,
      totalFrames: job.totalFrames,
      progress,
      sizeBytes: job.sizeBytes ?? 0,
      qcReport: job.qcReport,
      error: job.error,
      detail: job.detail,
    });
  });

  app.get('/api/export/download/:jobId', (req, res) => {
    const safeJobId = String(req.params.jobId || '');
    const job = SAFE_JOB_RE.test(safeJobId) ? exportJobs.get(safeJobId) : undefined;
    if (!job || job.status !== 'done' || !fs.existsSync(job.outPath)) {
      res.status(404).json({ error: 'El video MP4 aún no está listo o ya expiró.' });
      return;
    }

    let totalSize = 0;
    try {
      totalSize = fs.statSync(job.outPath).size;
    } catch {
      res.status(404).json({ error: 'No se encontró el archivo MP4 generado.' });
      return;
    }
    if (totalSize <= 0) {
      res.status(500).json({ error: 'El archivo MP4 generado está vacío.' });
      return;
    }

    res.setHeader('Accept-Ranges', 'bytes');
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');

    const streamSlice = (start: number, end: number, isPartial206: boolean, contentType: string) => {
      const length = end - start + 1;
      res.status(isPartial206 ? 206 : 200);
      res.setHeader('Content-Type', contentType);
      res.setHeader('Content-Length', String(length));
      if (isPartial206) {
        res.setHeader('Content-Range', `bytes ${start}-${end}/${totalSize}`);
      } else if (start === 0 && end === totalSize - 1) {
        res.setHeader('Content-Disposition', 'attachment; filename="el-gato-negro-diorama.mp4"');
      }

      const stream = fs.createReadStream(job.outPath, { start, end });
      stream.on('error', () => {
        if (!res.headersSent) {
          res.status(500).json({ error: 'Error al leer el archivo MP4 en el servidor.' });
        } else {
          res.destroy();
        }
      });
      res.on('close', () => {
        stream.destroy();
      });
      stream.pipe(res);
    };

    // 1. Explicit chunked query params (?start=...&end=...) — immune to proxy Range stripping & 32MB limit
    if (req.query.start !== undefined || req.query.end !== undefined) {
      const start = Number(req.query.start ?? 0);
      const end = Number(req.query.end ?? Math.min(totalSize - 1, start + 8 * 1024 * 1024 - 1));
      if (
        !Number.isInteger(start) ||
        !Number.isInteger(end) ||
        start < 0 ||
        end < start ||
        end >= totalSize
      ) {
        res.status(416).json({ error: 'Rango de descarga MP4 inválido.' });
        return;
      }
      streamSlice(start, end, false, 'application/octet-stream');
      return;
    }

    // 2. Standard HTTP Range header (206 Partial Content)
    const rangeHeader = typeof req.headers.range === 'string' ? req.headers.range : '';
    const rangeMatch = rangeHeader.match(/^bytes=(\d*)-(\d*)$/i);
    if (rangeMatch) {
      const start = rangeMatch[1] ? Number(rangeMatch[1]) : 0;
      const end = rangeMatch[2] ? Math.min(totalSize - 1, Number(rangeMatch[2])) : totalSize - 1;
      if (!Number.isInteger(start) || !Number.isInteger(end) || start < 0 || end < start || start >= totalSize) {
        res.setHeader('Content-Range', `bytes */${totalSize}`);
        res.status(416).end();
        return;
      }
      streamSlice(start, end, true, 'video/mp4');
      return;
    }

    // 3. Full file stream (small files <= 32MB)
    streamSlice(0, totalSize - 1, false, 'video/mp4');
  });

  app.delete('/api/export/session/:sessionId', (req, res) => {
    const safeId = String(req.params.sessionId || '');
    const session = SAFE_SESSION_RE.test(safeId) ? exportSessions.get(safeId) : undefined;
    if (session) {
      exportSessions.delete(safeId);
      try {
        fs.rmSync(session.dir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
    res.json({ ok: true });
  });

  app.delete('/api/export/job/:jobId', (req, res) => {
    const safeJobId = String(req.params.jobId || '');
    const job = SAFE_JOB_RE.test(safeJobId) ? exportJobs.get(safeJobId) : undefined;
    if (job) {
      job.cancelled = true;
      exportJobs.delete(safeJobId);
      try {
        job.proc?.kill('SIGTERM');
      } catch {
        // ignore
      }
      try {
        fs.rmSync(job.dir, { recursive: true, force: true });
      } catch {
        // ignore
      }
    }
    res.json({ ok: true });
  });

  if (!isProd) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vitePromise = createViteServer({
      server: {
        middlewareMode: true,
        ...(disableHmr ? { hmr: false, ws: false, watch: null } : {}),
      },
      appType: 'spa',
    });
    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite middleware:', err);
      process.exit(1);
    });
    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`Diorama Studio server running on http://0.0.0.0:${PORT}`);
  });
  server.on('error', (err) => {
    console.error('HTTP server listen error:', err);
    process.exit(1);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
