export interface WavIntegrityResult {
  valid: boolean;
  reason?: string;
  sampleRate: number;
  channels: number;
  bitsPerSample: number;
  durationSec: number;
  peakAmplitude: number;
  rmsAmplitude: number;
  dataBytes: number;
}

/**
 * Validates that a RIFF/WAVE PCM buffer is structurally complete, non-truncated,
 * has valid sample rate & duration (>= 0.35s), and contains audible non-silent audio.
 */
export function validateWavIntegrity(bytes: Uint8Array): WavIntegrityResult {
  const emptyFail = (reason: string): WavIntegrityResult => ({
    valid: false,
    reason,
    sampleRate: 0,
    channels: 0,
    bitsPerSample: 0,
    durationSec: 0,
    peakAmplitude: 0,
    rmsAmplitude: 0,
    dataBytes: 0,
  });

  if (!bytes || bytes.byteLength <= 44) {
    return emptyFail('Archivo WAV vacío o demasiado corto.');
  }
  if (bytes.byteLength > 15 * 1024 * 1024) {
    return emptyFail('Archivo WAV supera el límite de 15 MB.');
  }

  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const readTag = (off: number) =>
    String.fromCharCode(bytes[off], bytes[off + 1], bytes[off + 2], bytes[off + 3]);

  if (readTag(0) !== 'RIFF' || readTag(8) !== 'WAVE') {
    return emptyFail('Cabecera RIFF/WAVE inválida.');
  }

  const riffDeclaredEnd = 8 + dv.getUint32(4, true);
  if (riffDeclaredEnd > bytes.byteLength) {
    return emptyFail('Archivo WAV truncado respecto al tamaño RIFF declarado.');
  }

  let offset = 12;
  let audioFormat = 0;
  let channels = 0;
  let sampleRate = 0;
  let bitsPerSample = 0;
  let dataStart = -1;
  let dataSize = 0;

  while (offset + 8 <= bytes.byteLength) {
    const id = readTag(offset);
    const size = dv.getUint32(offset + 4, true);
    const chunkPayloadStart = offset + 8;
    if (chunkPayloadStart + size > bytes.byteLength) {
      return emptyFail(`Bloque WAV "${id}" truncado.`);
    }
    if (id === 'fmt ') {
      if (size < 16) return emptyFail('Bloque fmt incompleto.');
      audioFormat = dv.getUint16(chunkPayloadStart, true);
      channels = dv.getUint16(chunkPayloadStart + 2, true);
      sampleRate = dv.getUint32(chunkPayloadStart + 4, true);
      bitsPerSample = dv.getUint16(chunkPayloadStart + 14, true);
    } else if (id === 'data') {
      dataStart = chunkPayloadStart;
      dataSize = size;
      break;
    }
    offset = chunkPayloadStart + size + (size % 2);
  }

  if (audioFormat !== 1) {
    return emptyFail(`Formato WAV no soportado (se requiere PCM lineal, código ${audioFormat}).`);
  }
  if (channels < 1 || channels > 2) {
    return emptyFail(`Número de canales no válido (${channels}).`);
  }
  if (sampleRate < 8000 || sampleRate > 96000) {
    return emptyFail(`Frecuencia de muestreo fuera de rango (${sampleRate} Hz).`);
  }
  if (bitsPerSample !== 16) {
    return emptyFail(`Profundidad de bits no soportada (${bitsPerSample} bits).`);
  }
  if (dataStart < 0 || dataSize <= 0) {
    return emptyFail('El archivo WAV no contiene datos de audio.');
  }

  const frameBytes = channels * 2;
  const frameCount = Math.floor(dataSize / frameBytes);
  const durationSec = frameCount / sampleRate;
  if (!Number.isFinite(durationSec) || durationSec < 0.35) {
    return {
      valid: false,
      reason: `Clip demasiado corto (${durationSec.toFixed(2)}s); puede estar cortado.`,
      sampleRate,
      channels,
      bitsPerSample,
      durationSec,
      peakAmplitude: 0,
      rmsAmplitude: 0,
      dataBytes: dataSize,
    };
  }
  if (durationSec > 120) {
    return {
      valid: false,
      reason: `Duración excesiva (${durationSec.toFixed(1)}s).`,
      sampleRate,
      channels,
      bitsPerSample,
      durationSec,
      peakAmplitude: 0,
      rmsAmplitude: 0,
      dataBytes: dataSize,
    };
  }

  const sampleCount = Math.floor(dataSize / 2);
  let peak = 0;
  let sumSq = 0;
  for (let i = 0; i < sampleCount; i++) {
    const val = Math.abs(dv.getInt16(dataStart + i * 2, true));
    if (val > peak) peak = val;
    const norm = val / 32768;
    sumSq += norm * norm;
  }
  const rms = Math.sqrt(sumSq / Math.max(1, sampleCount));
  if (peak < 150 || rms < 0.001) {
    return {
      valid: false,
      reason: 'El clip WAV está completamente en silencio o corrupto.',
      sampleRate,
      channels,
      bitsPerSample,
      durationSec,
      peakAmplitude: peak,
      rmsAmplitude: rms,
      dataBytes: dataSize,
    };
  }

  return {
    valid: true,
    sampleRate,
    channels,
    bitsPerSample,
    durationSec,
    peakAmplitude: peak,
    rmsAmplitude: rms,
    dataBytes: dataSize,
  };
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32Bytes(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc = CRC_TABLE[(crc ^ data[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export interface ZipEntryInput {
  filename: string;
  data: Uint8Array;
}

/**
 * Builds a standard PKZIP (STORE method 0) archive containing real playable WAV clips.
 * Dependency-free so it works identically in Node.js and browser runtimes.
 */
export function buildWavZipArchive(entries: readonly ZipEntryInput[]): Uint8Array {
  const encoder = new TextEncoder();
  const now = new Date();
  const dosTime =
    ((now.getHours() & 0x1f) << 11) |
    ((now.getMinutes() & 0x3f) << 5) |
    ((now.getSeconds() >> 1) & 0x1f);
  const dosDate =
    ((Math.max(1980, now.getFullYear()) - 1980) << 9) |
    (((now.getMonth() + 1) & 0x0f) << 5) |
    (now.getDate() & 0x1f);

  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let localOffset = 0;

  for (const entry of entries) {
    const cleanName = entry.filename.replace(/^\/+/, '').replace(/\.\./g, '_');
    const nameBytes = encoder.encode(cleanName);
    const crc = crc32Bytes(entry.data);
    const size = entry.data.byteLength;

    const lfh = new Uint8Array(30 + nameBytes.length);
    const ldv = new DataView(lfh.buffer);
    ldv.setUint32(0, 0x04034b50, true);
    ldv.setUint16(4, 20, true); // version needed
    ldv.setUint16(6, 0x0800, true); // UTF-8 filename flag
    ldv.setUint16(8, 0, true); // STORE
    ldv.setUint16(10, dosTime, true);
    ldv.setUint16(12, dosDate, true);
    ldv.setUint32(14, crc, true);
    ldv.setUint32(18, size, true);
    ldv.setUint32(22, size, true);
    ldv.setUint16(26, nameBytes.length, true);
    ldv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    localParts.push(lfh, entry.data);

    const cdh = new Uint8Array(46 + nameBytes.length);
    const cdv = new DataView(cdh.buffer);
    cdv.setUint32(0, 0x02014b50, true);
    cdv.setUint16(4, 20, true);
    cdv.setUint16(6, 20, true);
    cdv.setUint16(8, 0x0800, true);
    cdv.setUint16(10, 0, true); // STORE
    cdv.setUint16(12, dosTime, true);
    cdv.setUint16(14, dosDate, true);
    cdv.setUint32(16, crc, true);
    cdv.setUint32(20, size, true);
    cdv.setUint32(24, size, true);
    cdv.setUint16(28, nameBytes.length, true);
    cdv.setUint16(30, 0, true);
    cdv.setUint16(32, 0, true);
    cdv.setUint16(34, 0, true);
    cdv.setUint16(36, 0, true);
    cdv.setUint32(38, 0, true);
    cdv.setUint32(42, localOffset, true);
    cdh.set(nameBytes, 46);

    centralParts.push(cdh);
    localOffset += lfh.length + size;
  }

  const centralSize = centralParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const edv = new DataView(eocd.buffer);
  edv.setUint32(0, 0x06054b50, true);
  edv.setUint16(4, 0, true);
  edv.setUint16(6, 0, true);
  edv.setUint16(8, entries.length, true);
  edv.setUint16(10, entries.length, true);
  edv.setUint32(12, centralSize, true);
  edv.setUint32(16, localOffset, true);
  edv.setUint16(20, 0, true);

  const totalLen = localOffset + centralSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const p of localParts) {
    out.set(p, pos);
    pos += p.length;
  }
  for (const p of centralParts) {
    out.set(p, pos);
    pos += p.length;
  }
  out.set(eocd, pos);
  return out;
}

/**
 * Extracts entries from a ZIP archive (supporting STORE method 0 and DEFLATE method 8)
 * and verifies CRC32 integrity for every extracted file.
 */
export async function extractFilesFromZip(
  zipBytes: Uint8Array
): Promise<Array<{ filename: string; data: Uint8Array }>> {
  const dv = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const decoder = new TextDecoder();

  // Locate End of Central Directory (last 64KB + 22 bytes)
  let eocdOff = -1;
  const minOff = Math.max(0, zipBytes.byteLength - 65557);
  for (let i = zipBytes.byteLength - 22; i >= minOff; i--) {
    if (dv.getUint32(i, true) === 0x06054b50) {
      eocdOff = i;
      break;
    }
  }
  if (eocdOff < 0) {
    throw new Error('Archivo ZIP inválido (falta directorio central).');
  }

  const entryCount = dv.getUint16(eocdOff + 10, true);
  const cdOffset = dv.getUint32(eocdOff + 16, true);
  const results: Array<{ filename: string; data: Uint8Array }> = [];

  let ptr = cdOffset;
  for (let i = 0; i < entryCount; i++) {
    if (ptr + 46 > zipBytes.byteLength || dv.getUint32(ptr, true) !== 0x02014b50) {
      throw new Error('Entrada de directorio ZIP corrupta.');
    }
    const method = dv.getUint16(ptr + 10, true);
    const expectedCrc = dv.getUint32(ptr + 16, true);
    const compSize = dv.getUint32(ptr + 20, true);
    const nameLen = dv.getUint16(ptr + 28, true);
    const extraLen = dv.getUint16(ptr + 30, true);
    const commentLen = dv.getUint16(ptr + 32, true);
    const localHeaderOff = dv.getUint32(ptr + 42, true);

    const filename = decoder.decode(zipBytes.subarray(ptr + 46, ptr + 46 + nameLen));
    ptr += 46 + nameLen + extraLen + commentLen;

    if (filename.endsWith('/')) continue;
    if (localHeaderOff + 30 > zipBytes.byteLength || dv.getUint32(localHeaderOff, true) !== 0x04034b50) {
      throw new Error(`Cabecera local ZIP inválida para ${filename}.`);
    }
    const lhNameLen = dv.getUint16(localHeaderOff + 26, true);
    const lhExtraLen = dv.getUint16(localHeaderOff + 28, true);
    const dataStart = localHeaderOff + 30 + lhNameLen + lhExtraLen;
    if (dataStart + compSize > zipBytes.byteLength) {
      throw new Error(`Datos truncados en ZIP para ${filename}.`);
    }
    const compData = zipBytes.subarray(dataStart, dataStart + compSize);

    let rawData: Uint8Array;
    if (method === 0) {
      rawData = compData.slice();
    } else if (method === 8 && typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const writer = ds.writable.getWriter();
      await writer.write(new Uint8Array(compData));
      await writer.close();
      const buf = await new Response(ds.readable).arrayBuffer();
      rawData = new Uint8Array(buf);
    } else {
      throw new Error(`Método de compresión ZIP (${method}) no soportado para ${filename}.`);
    }

    if (crc32Bytes(rawData) !== expectedCrc) {
      throw new Error(`Suma de verificación CRC32 incorrecta para ${filename}.`);
    }
    results.push({ filename, data: rawData });
  }

  return results;
}

export interface Mp4IntegrityResult {
  valid: boolean;
  reason?: string;
  majorBrand: string;
  boxes: string[];
}

/**
 * Validates that an MP4 container split across one or more Uint8Array chunks
 * has a valid `ftyp` header and complete top-level `moov` and `mdat` ISO BMFF boxes
 * without copying large buffers.
 */
export function validateMp4ChunksIntegrity(chunks: readonly Uint8Array[]): Mp4IntegrityResult {
  const fail = (reason: string, majorBrand = '', boxes: string[] = []): Mp4IntegrityResult => ({
    valid: false,
    reason,
    majorBrand,
    boxes,
  });

  if (!chunks || chunks.length === 0) {
    return fail('El archivo MP4 está vacío o incompleto.');
  }

  const starts: number[] = [];
  let totalLength = 0;
  for (const ch of chunks) {
    starts.push(totalLength);
    totalLength += ch.byteLength;
  }

  if (totalLength < 64) {
    return fail('El archivo MP4 está vacío o incompleto.');
  }

  const readByte = (pos: number): number => {
    // Binary search chunk containing `pos`
    let lo = 0;
    let hi = chunks.length - 1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      const start = starts[mid];
      const end = start + chunks[mid].byteLength;
      if (pos < start) hi = mid - 1;
      else if (pos >= end) lo = mid + 1;
      else return chunks[mid][pos - start];
    }
    return 0;
  };

  const readUint32BE = (pos: number): number =>
    ((readByte(pos) << 24) |
      (readByte(pos + 1) << 16) |
      (readByte(pos + 2) << 8) |
      readByte(pos + 3)) >>>
    0;

  const readTag = (off: number): string =>
    String.fromCharCode(readByte(off), readByte(off + 1), readByte(off + 2), readByte(off + 3));

  const firstType = readTag(4);
  if (firstType !== 'ftyp') {
    return fail(`Cabecera MP4 inválida (se esperaba "ftyp", se recibió "${firstType}").`);
  }

  const majorBrand = totalLength >= 12 ? readTag(8) : '';
  const boxes: string[] = [];
  let offset = 0;

  while (offset + 8 <= totalLength) {
    const size32 = readUint32BE(offset);
    const boxType = readTag(offset + 4);
    let boxSize = size32;
    let headerSize = 8;

    if (size32 === 1) {
      if (offset + 16 > totalLength) {
        return fail(`Caja MP4 "${boxType}" truncada en tamaño extendido.`, majorBrand, boxes);
      }
      const hi = readUint32BE(offset + 8);
      const lo = readUint32BE(offset + 12);
      boxSize = hi * 4294967296 + lo;
      headerSize = 16;
    } else if (size32 === 0) {
      boxSize = totalLength - offset;
    }

    if (boxSize < headerSize || offset + boxSize > totalLength) {
      return fail(`Caja MP4 "${boxType}" truncada o dañada.`, majorBrand, boxes);
    }

    boxes.push(boxType);
    offset += boxSize;
  }

  if (!boxes.includes('moov')) {
    return fail('El archivo MP4 no contiene el índice de reproducción (moov).', majorBrand, boxes);
  }
  if (!boxes.includes('mdat')) {
    return fail('El archivo MP4 no contiene pistas de video/audio (mdat).', majorBrand, boxes);
  }

  return { valid: true, majorBrand, boxes };
}

/**
 * Validates that an MP4 container has a valid `ftyp` header and complete top-level
 * `moov` and `mdat` ISO BMFF boxes (catching HTML/JSON error responses or truncated files).
 */
export function validateMp4Integrity(bytes: Uint8Array): Mp4IntegrityResult {
  if (!bytes) {
    return validateMp4ChunksIntegrity([]);
  }
  return validateMp4ChunksIntegrity([bytes]);
}


