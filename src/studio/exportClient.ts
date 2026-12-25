export const RETRIABLE_EXPORT_STATUSES = new Set([0, 408, 429, 502, 503, 504]);

const BACKOFF_SCHEDULE_MS = [2000, 4000, 6000, 10000, 15000];

export function parseRetryAfterMs(headerVal: string | null, nowMs = Date.now()): number | null {
  if (!headerVal) return null;
  const trimmed = headerVal.trim();
  if (!trimmed) return null;
  if (/^\d+(?:\.\d+)?$/.test(trimmed)) {
    const sec = Number(trimmed);
    if (Number.isFinite(sec) && sec >= 0) {
      return Math.max(1000, Math.min(30000, Math.ceil(sec * 1000)));
    }
  }
  const dateMs = Date.parse(trimmed);
  if (Number.isFinite(dateMs)) {
    return Math.max(1000, Math.min(30000, dateMs - nowMs));
  }
  return null;
}

/**
 * Computes retry delay in milliseconds for transient export errors (such as proxy HTTP 429),
 * or returns null when the status is non-retriable or maxAttempts is exhausted.
 */
export function computeHttpRetryDelayMs(
  status: number,
  retryAfterHeader: string | null,
  attempt: number,
  maxAttempts = 10,
  nowMs = Date.now()
): number | null {
  if (!RETRIABLE_EXPORT_STATUSES.has(status)) return null;
  if (attempt >= maxAttempts) return null;

  const parsedHeaderMs = parseRetryAfterMs(retryAfterHeader, nowMs);
  if (parsedHeaderMs !== null) {
    return parsedHeaderMs;
  }

  const idx = Math.min(Math.max(0, attempt), BACKOFF_SCHEDULE_MS.length - 1);
  return BACKOFF_SCHEDULE_MS[idx];
}

export async function sleepCancelable(ms: number, isCancelled?: () => boolean): Promise<boolean> {
  const stepMs = 250;
  let elapsed = 0;
  while (elapsed < ms) {
    if (isCancelled?.()) return false;
    const wait = Math.min(stepMs, ms - elapsed);
    await new Promise((resolve) => setTimeout(resolve, wait));
    elapsed += wait;
  }
  return !isCancelled?.();
}

export async function fetchWithExportRetry(
  url: string,
  init?: RequestInit,
  options?: {
    maxAttempts?: number;
    isCancelled?: () => boolean;
    onRetry?: (status: number, delayMs: number, nextAttempt: number) => void;
  }
): Promise<Response> {
  const maxAttempts = options?.maxAttempts ?? 10;

  for (let attempt = 0; ; attempt++) {
    if (options?.isCancelled?.()) {
      throw new Error('__CANCELLED__');
    }

    let res: Response | null = null;
    let networkErr: unknown = null;
    try {
      res = await fetch(url, init);
    } catch (err) {
      networkErr = err;
    }

    if (res && res.ok) {
      return res;
    }

    const status = res ? res.status : 0;
    const retryAfter = res ? res.headers.get('retry-after') : null;
    const delayMs = computeHttpRetryDelayMs(status, retryAfter, attempt, maxAttempts);

    if (delayMs === null) {
      if (res) return res;
      throw networkErr instanceof Error ? networkErr : new Error('Error de red durante la exportación MP4.');
    }

    options?.onRetry?.(status, delayMs, attempt + 1);
    const continued = await sleepCancelable(delayMs, options?.isCancelled);
    if (!continued) {
      throw new Error('__CANCELLED__');
    }
  }
}

export const MP4_DOWNLOAD_CHUNK_BYTES = 8 * 1024 * 1024; // 8 MiB (well below 32 MiB proxy response limit)

export interface ByteRangeSlice {
  start: number;
  end: number;
  length: number;
}

export function computeChunkByteRanges(
  totalBytes: number,
  chunkSize = MP4_DOWNLOAD_CHUNK_BYTES
): ByteRangeSlice[] {
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) return [];
  const safeChunk = Math.max(1024, Math.floor(chunkSize));
  const ranges: ByteRangeSlice[] = [];
  for (let start = 0; start < totalBytes; start += safeChunk) {
    const end = Math.min(totalBytes - 1, start + safeChunk - 1);
    ranges.push({ start, end, length: end - start + 1 });
  }
  return ranges;
}

export async function downloadExportMp4InChunks(
  jobId: string,
  expectedSizeBytes: number,
  options?: {
    chunkSizeBytes?: number;
    isCancelled?: () => boolean;
    onProgress?: (downloadedBytes: number, totalBytes: number) => void;
    onStatus?: (msg: string) => void;
  }
): Promise<{ chunks: Uint8Array<ArrayBuffer>[]; totalBytes: number }> {
  const chunkSize = options?.chunkSizeBytes ?? MP4_DOWNLOAD_CHUNK_BYTES;
  const baseUrl = `/api/export/download/${encodeURIComponent(jobId)}`;

  // Small MP4s or unknown size: single-shot fetch
  if (!Number.isFinite(expectedSizeBytes) || expectedSizeBytes <= 0 || expectedSizeBytes <= chunkSize) {
    const res = await fetchWithExportRetry(baseUrl, undefined, {
      isCancelled: options?.isCancelled,
      onRetry: (status, delayMs) =>
        options?.onStatus?.(
          `Pausa temporal al descargar MP4 (HTTP ${status || 'red'}), reintentando en ${Math.ceil(delayMs / 1000)}s...`
        ),
    });
    if (!res.ok) {
      throw new Error(`No se pudo descargar el archivo MP4 generado (HTTP ${res.status}).`);
    }
    const buf = await res.arrayBuffer();
    const arr = new Uint8Array(buf);
    options?.onProgress?.(arr.byteLength, arr.byteLength);
    return { chunks: [arr], totalBytes: arr.byteLength };
  }

  const ranges = computeChunkByteRanges(expectedSizeBytes, chunkSize);
  const chunks: Uint8Array<ArrayBuffer>[] = [];
  let downloadedBytes = 0;

  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i];
    if (options?.isCancelled?.()) {
      throw new Error('__CANCELLED__');
    }
    const chunkUrl = `${baseUrl}?start=${r.start}&end=${r.end}`;
    const res = await fetchWithExportRetry(chunkUrl, undefined, {
      isCancelled: options?.isCancelled,
      onRetry: (status, delayMs) =>
        options?.onStatus?.(
          `Pausa temporal en fragmento ${i + 1}/${ranges.length} (HTTP ${status || 'red'}), reintentando en ${Math.ceil(delayMs / 1000)}s...`
        ),
    });
    if (!res.ok) {
      throw new Error(
        `No se pudo descargar el fragmento ${i + 1}/${ranges.length} del MP4 (HTTP ${res.status}).`
      );
    }
    const buf = await res.arrayBuffer();
    const bytes = new Uint8Array(buf);
    if (bytes.byteLength !== r.length) {
      throw new Error(
        `Fragmento MP4 incompleto (${bytes.byteLength} de ${r.length} bytes esperados).`
      );
    }
    chunks.push(bytes);
    downloadedBytes += bytes.byteLength;
    options?.onProgress?.(downloadedBytes, expectedSizeBytes);
  }

  return { chunks, totalBytes: downloadedBytes };
}

