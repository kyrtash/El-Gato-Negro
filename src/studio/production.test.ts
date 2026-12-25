import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import * as THREE from 'three';
import {
  ASSET_LICENSE_REGISTRY,
  getShotVisualTier,
  shotAt,
  SHOTS,
  TOTAL_DURATION,
  verifyFullLiteraryCoverage,
  type SetId,
} from './productionData';
import { INTEGRAL_PDF_SHOTS } from './elGatoNegroPdfEdition';
import { evaluateDirectedTimeline, evaluateTimeline, getShotAtTime } from './timeline';
import {
  clampSpeakerSpeechParams,
  estimateExpressiveSpeechMs,
  estimateNarrationDurationSec,
  getTotalShotsDuration,
  retimeShotsToRespectNarrations,
  SPEAKER_PROSODY_BANDS,
  verifyVoiceConsistency,
} from './narrationTiming';
import { runDeterministicQaAudit } from '../diorama/qaAudit';
import {
  chamferBoxGeometry,
  scaleBoxGeometryUVs,
  scaleCylinderGeometryUVs,
} from '../diorama/geometry';
import {
  createEyeIrisTexture,
  createProceduralPaintingTexture,
  createProceduralTextureBundle,
  createRomanClockDialTexture,
  generateProceduralPixels,
  type ProceduralTextureKind,
} from '../diorama/proceduralTextures';
import { buildAllSets, createStudioMaterials, type StudioMaterialOpts } from '../diorama/setsAndProps';
import { CC0_ASSET_CATALOG, SCULTA_GLB_URLS, type AssetModelId } from '../diorama/cc0Assets';
import { buildPerson } from '../diorama/peopleModelStreet';
import { buildBlackCat } from '../diorama/catModel';
import {
  computeInspectionCameraPose,
  DEFAULT_VISUAL_TUNING,
  INSPECTION_CAMERA_PRESETS,
  mergeVisualCorrections,
} from '../diorama/visualAuditor';
import {
  ALL_FOLEY_KINDS,
  ALL_SET_IDS,
  buildLockedSpeakerVoiceMap,
  buildOrderedMovieFoleyEvents,
  DEFAULT_AUDIO_MIX,
  getEmotionDirection,
  mapSpanishFoleyCueToKind,
  SHOT_EMOTION_DIRECTION,
  SPEAKER_VOICE_CAST,
  splitExpressiveClauses,
  synthesizeExportWav,
  synthesizeFoleyBuffer,
  synthesizeSetAmbienceLoop,
} from './audioEngine';
import {
  buildCanonicalVoiceDescriptor,
  buildCanonicalVoiceKey,
  buildShotVoiceKey,
  evaluateAutoResumeState,
  formatCooldownDuration,
  getMissingVoiceShots,
  isValidVoiceCacheKey,
  matchShotIdFromFilename,
  parseGeminiQuotaInfo,
} from './voiceCacheKey';
import {
  buildWavZipArchive,
  extractFilesFromZip,
  validateMp4ChunksIntegrity,
  validateMp4Integrity,
  validateWavIntegrity,
} from './wavArchive';
import {
  computeChunkByteRanges,
  computeHttpRetryDelayMs,
  parseRetryAfterMs,
} from './exportClient';

test('literary adaptation covers 100% of body lines 2..186 without gaps across 12 chapters and 24 shots', () => {
  const cov = verifyFullLiteraryCoverage(SHOTS);
  assert.equal(cov.chapterCount, 12);
  assert.equal(SHOTS.length, 24);
  assert.deepEqual(cov.missingLines, []);
  assert.equal(cov.coveragePercent, 100);
  assert.equal(SHOTS[0].tStart, 0);
  assert.equal(SHOTS[SHOTS.length - 1].tEnd, TOTAL_DURATION);
});

test('every shot provides ample unhurried duration for its Spanish spoken narration', () => {
  for (const shot of SHOTS) {
    const dur = shot.tEnd - shot.tStart;
    const words = shot.spokenText.trim().split(/\s+/).length;
    const minRequired = Math.max(9.0, words / 2.4 + 1.2);
    assert.ok(
      dur >= minRequired,
      `Shot ${shot.id} (${dur.toFixed(1)}s) is too short for ${words} words (needs >= ${minRequired.toFixed(1)}s)`
    );
  }
});

test('timeline shots are contiguous and deterministic at any timestamp t', () => {
  for (let i = 1; i < SHOTS.length; i++) {
    assert.equal(SHOTS[i].tStart, SHOTS[i - 1].tEnd, `Gap before shot ${SHOTS[i].id}`);
  }
  const sA = evaluateTimeline(shotAt('s21', 0.65), 'gothic_suspense', 'adulto');
  const sB = evaluateTimeline(shotAt('s21', 0.65), 'gothic_suspense', 'adulto');
  assert.deepEqual(sA, sB);
  assert.equal(getShotAtTime(TOTAL_DURATION - 0.5).id, 's24');
});

test('gothic tone & interactive prop handoffs remain consistent across all shots', () => {
  for (const shot of SHOTS) {
    const frame = evaluateTimeline(shotAt(shot.id, 0.5), 'gothic_suspense', 'adulto');
    const hex = frame.backdropHex.slice(1);
    const r = parseInt(hex.slice(0, 2), 16) / 255;
    const g = parseInt(hex.slice(2, 4), 16) / 255;
    const b = parseInt(hex.slice(4, 6), 16) / 255;
    const luma = 0.299 * r + 0.587 * g + 0.114 * b;
    assert.ok(luma < 0.25, `Shot ${shot.id} backdrop ${frame.backdropHex} is too bright (luma=${luma.toFixed(2)})`);
  }
  const s05 = evaluateTimeline(shotAt('s05', 0.5));
  const s06Late = evaluateTimeline(shotAt('s06', 0.6));
  assert.equal(s05.props.knifeOnFloor, true);
  assert.equal(s06Late.actors.narrator.heldProp, 'knife');
  assert.equal(s06Late.props.knifeOnFloor, false);

  const s17 = evaluateTimeline(shotAt('s17', 0.5));
  const s18 = evaluateTimeline(shotAt('s18', 0.5));
  assert.equal(s17.actors.narrator.heldProp, 'axe');
  assert.equal(s17.props.axeOnFloor, false);
  assert.equal(s18.props.axeOnFloor, true);
});

test('deterministic QA audit passes all continuity, bounds, literary, and license gates', () => {
  const report = runDeterministicQaAudit('gothic_suspense', 'adulto');
  assert.equal(report.overallPassed, true);
  assert.equal(report.outOfBoundsCount, 0);
  assert.equal(report.literaryCoveragePercent, 100);
});

test('speaker voice lock deterministically binds consistent voices per character', () => {
  const samplePool = [
    { name: 'English US', lang: 'en-US' },
    { name: 'Google español', lang: 'es-ES' },
    { name: 'Microsoft Jorge Online (Natural)', lang: 'es-MX' },
    { name: 'Microsoft Helena', lang: 'es-ES' },
    { name: 'Paulina', lang: 'es-MX' },
  ];
  const map1 = buildLockedSpeakerVoiceMap(samplePool);
  const map2 = buildLockedSpeakerVoiceMap([...samplePool].reverse());
  assert.deepEqual(map1, map2);
  assert.equal(map1.Narrador?.name, 'Microsoft Jorge Online (Natural)');
  assert.equal(map1.Esposa?.name, 'Microsoft Helena');
  assert.ok(map1.Tabernero && map1.Multitud);
});

test('WAV audio synthesizer generates valid non-silent RIFF WAVE PCM payload and differentiated voices', async () => {
  assert.equal(DEFAULT_AUDIO_MIX.narrationEnabled, true);
  assert.equal(DEFAULT_AUDIO_MIX.musicEnabled, true);
  const voices = Object.values(SPEAKER_VOICE_CAST);
  assert.equal(new Set(voices.map((v) => v.geminiVoice)).size, 4);
  assert.equal(new Set(voices.map((v) => v.pitch)).size, 4);

  const wav = synthesizeExportWav(shotAt('s21', 0.0), TOTAL_DURATION - 0.5, DEFAULT_AUDIO_MIX, 22050);
  const arr = await wav.arrayBuffer();
  const buf = new Uint8Array(arr);
  assert.equal(String.fromCharCode(buf[0], buf[1], buf[2], buf[3]), 'RIFF');
  assert.equal(String.fromCharCode(buf[8], buf[9], buf[10], buf[11]), 'WAVE');
  assert.ok(buf.byteLength > 44 + 22050 * 8);

  const view = new DataView(arr);
  let maxSample = 0;
  for (let off = 44; off < arr.byteLength - 2; off += 2) {
    maxSample = Math.max(maxSample, Math.abs(view.getInt16(off, true)));
  }
  assert.ok(maxSample > 2000, `Expected non-silent dynamic WAV audio, got peak ${maxSample}`);
});

test('every shot has distinct emotional direction and expressive clause prosody', () => {
  for (const shot of SHOTS) {
    assert.ok(SHOT_EMOTION_DIRECTION[shot.id], `Missing SHOT_EMOTION_DIRECTION for ${shot.id}`);
    const dir = getEmotionDirection(shot);
    const clauses = splitExpressiveClauses(shot.spokenText, dir);
    assert.ok(clauses.length >= 1, `Expected clauses for ${shot.id}`);
    const normOrig = shot.spokenText.replace(/[«»]/g, '').replace(/\s+/g, ' ').trim();
    const joined = clauses.map((c) => c.text).join(' ');
    assert.equal(joined, normOrig, `Clause split altered wording in ${shot.id}`);
  }

  const s06Shot = SHOTS.find((s) => s.id === 's06')!;
  const s06Clauses = splitExpressiveClauses(s06Shot.spokenText, getEmotionDirection(s06Shot));
  assert.ok(s06Clauses.length >= 2);
  const exclamClause = s06Clauses.find((c) => c.text.includes('!'));
  assert.ok(exclamClause && exclamClause.pitchDelta > 0.08, 'Exclamation clause should elevate pitch energy');
});

test('cinematography spans diverse camera quadrants, curved arcs, dynamic FOV, and unobstructed s24 framing', () => {
  const hasLeftAngle = SHOTS.some((s) => s.cameraPos[0] < -1.5);
  const hasRightAngle = SHOTS.some((s) => s.cameraPos[0] > 2.5);
  const fovs = SHOTS.map((s) => evaluateTimeline(shotAt(s.id, 0.8), 'gothic_suspense', 'adulto').fov);
  const minFov = Math.min(...fovs);
  const maxFov = Math.max(...fovs);
  assert.ok(hasLeftAngle && hasRightAngle, 'Camera positions must alternate across left and right quadrants');
  assert.ok(maxFov - minFov >= 8, `Expected wide dynamic FOV spread, got ${minFov.toFixed(1)}..${maxFov.toFixed(1)}`);

  // Curved arc midpoint should bow outward from chord midpoint
  const s03Mid = evaluateTimeline(shotAt('s03', 0.5), 'gothic_suspense', 'adulto');
  const s03Shot = SHOTS.find((s) => s.id === 's03')!;
  const linearMidX = (s03Shot.cameraPos[0] + s03Shot.cameraEndPos[0]) * 0.5;
  assert.ok(Math.abs(s03Mid.cameraPos[0] - linearMidX) > 0.5, 'Curved camera arc should displace midpoint');

  // Unobstructed s24 climax framing: officers flank left/right away from center chimney gap [-1.0, -1.45]
  const s24Frame = evaluateTimeline(shotAt('s24', 0.7), 'gothic_suspense', 'adulto');
  assert.ok(s24Frame.actors.officer1.x > 0.0, 'officer1 should flank right of chimney center');
  assert.ok(s24Frame.actors.officer2.x < -1.8, 'officer2 should flank left of chimney center');
  assert.ok(s24Frame.actors.officer3.x < -1.6, 'officer3 should flank left of chimney center');
});

test('procedural texture synthesizer deterministically creates albedo, roughness, bump, and emissive maps', () => {
  const kinds: ProceduralTextureKind[] = [
    'oakWood',
    'charredWood',
    'brickMasonry',
    'dampStone',
    'agedPlaster',
    'damaskRug',
    'brushedMetal',
    'braidedRope',
    'herringboneWool',
    'organicFur',
    'organicSkin',
    'emissiveGlow',
  ];
  for (const kind of kinds) {
    const a = generateProceduralPixels(kind, 64);
    const b = generateProceduralPixels(kind, 64);
    assert.deepEqual(a.albedo, b.albedo, `${kind} albedo must be deterministic`);
    assert.deepEqual(a.bump, b.bump, `${kind} bump must be deterministic`);

    // Verify non-uniform detail contrast in albedo and bump
    let minA = 255;
    let maxA = 0;
    let minB = 255;
    let maxB = 0;
    for (let i = 0; i < a.albedo.length; i += 4) {
      minA = Math.min(minA, a.albedo[i]);
      maxA = Math.max(maxA, a.albedo[i]);
      minB = Math.min(minB, a.bump[i]);
      maxB = Math.max(maxB, a.bump[i]);
    }
    assert.ok(maxA - minA >= 20, `${kind} albedo lacks visible contrast (${minA}..${maxA})`);
    assert.ok(maxB - minB >= 15, `${kind} bump lacks relief contrast (${minB}..${maxB})`);

    if (kind === 'charredWood' || kind === 'emissiveGlow') {
      assert.ok(a.emissive, `${kind} should include subtle emissive map`);
      let maxE = 0;
      for (let i = 0; i < a.emissive!.length; i += 4) {
        maxE = Math.max(maxE, a.emissive![i]);
      }
      assert.ok(maxE > 80, `${kind} emissive map should contain glowing highlights`);
    }
  }
});

test('procedural texture bundles enforce look-specific filtering, color spaces, and PBR/Toon compatibility', () => {
  const nearest = createProceduralTextureBundle('nearest', 8, 64);
  const aniso = createProceduralTextureBundle('anisotropic', 8, 64);

  assert.equal(nearest.oakWood.map.minFilter, THREE.NearestFilter);
  assert.equal(nearest.oakWood.map.magFilter, THREE.NearestFilter);
  assert.equal(nearest.oakWood.map.generateMipmaps, false);
  assert.equal(nearest.oakWood.map.colorSpace, THREE.SRGBColorSpace);
  assert.equal(nearest.oakWood.roughnessMap.colorSpace, THREE.NoColorSpace);
  assert.equal(nearest.oakWood.bumpMap.colorSpace, THREE.NoColorSpace);
  assert.equal(nearest.charredWood.emissiveMap?.colorSpace, THREE.SRGBColorSpace);

  assert.equal(aniso.brickMasonry.map.minFilter, THREE.LinearMipmapLinearFilter);
  assert.equal(aniso.brickMasonry.map.magFilter, THREE.LinearFilter);
  assert.equal(aniso.brickMasonry.map.generateMipmaps, true);
  assert.equal(aniso.brickMasonry.map.anisotropy, 8);

  const toonMats = createStudioMaterials(
    (color, opts: StudioMaterialOpts = {}) =>
      new THREE.MeshToonMaterial({
        color,
        ...(opts.map ? { map: opts.map } : {}),
        ...(opts.bumpMap ? { bumpMap: opts.bumpMap, bumpScale: opts.bumpScale } : {}),
        ...(opts.emissiveMap ? { emissiveMap: opts.emissiveMap } : {}),
      }),
    aniso
  );
  assert.ok((toonMats.brick as THREE.MeshToonMaterial).map);
  assert.ok((toonMats.woodCharred as THREE.MeshToonMaterial).emissiveMap);
  assert.ok((toonMats.rope as THREE.MeshToonMaterial).bumpMap);

  nearest.dispose();
  aniso.dispose();
});

test('world-space UV scalers prevent texture stretching across boxes, chamfer boxes, and cylinders', () => {
  const wallGeo = scaleBoxGeometryUVs(new THREE.BoxGeometry(8.8, 2.7, 0.28), 8.8, 2.7, 0.28, 1.0);
  const wallUv = wallGeo.attributes.uv;
  // +X side face (vertices 0..3) has depth 0.28 x height 2.7
  let maxSideU = 0;
  for (let i = 0; i < 4; i++) maxSideU = Math.max(maxSideU, wallUv.getX(i));
  // +Z front face (vertices 16..19) has width 8.8 x height 2.7
  let maxFrontU = 0;
  for (let i = 16; i < 20; i++) maxFrontU = Math.max(maxFrontU, wallUv.getX(i));
  assert.ok(Math.abs(maxSideU - 0.28) < 0.01);
  assert.ok(Math.abs(maxFrontU - 8.8) < 0.01);

  const chamferGeo = chamferBoxGeometry(4.0, 0.5, 2.0, { top: 0.04, tileSize: 1.0 });
  assert.ok(chamferGeo.attributes.uv, 'chamferBoxGeometry must emit UV coordinates');
  assert.equal(chamferGeo.attributes.uv.count, chamferGeo.attributes.position.count);

  const cylGeo = scaleCylinderGeometryUVs(new THREE.CylinderGeometry(0.5, 0.5, 1.2, 16), 0.5, 0.5, 1.2, 1.0);
  const cylUv = cylGeo.attributes.uv;
  let maxCylU = 0;
  for (let i = 0; i < cylUv.count; i++) maxCylU = Math.max(maxCylU, cylUv.getX(i));
  assert.ok(maxCylU > Math.PI * 0.95, `Expected cylinder circumference UV scaling > pi, got ${maxCylU}`);
});

test('canonical voice cache keys are deterministic, filesystem-safe, and independent of profile/audience', () => {
  const s01 = SHOTS[0];
  const s24 = SHOTS[SHOTS.length - 1];
  const k1 = buildShotVoiceKey(s01);
  const k2 = buildCanonicalVoiceKey({
    shotId: s01.id,
    speaker: s01.speaker,
    musicCue: s01.musicCue,
    spokenText: s01.spokenText,
  });
  assert.equal(k1, k2);
  assert.equal(isValidVoiceCacheKey(k1), true);
  assert.equal(isValidVoiceCacheKey('../secret'), false);
  assert.equal(isValidVoiceCacheKey('a/b'), false);

  const desc = buildCanonicalVoiceDescriptor({
    shotId: s01.id,
    speaker: s01.speaker,
    musicCue: s01.musicCue,
    spokenText: s01.spokenText,
  });
  assert.ok(!desc.includes('gothic_suspense') && !desc.includes('adulto'));

  // Distinct shot / musicCue / speaker produces distinct key
  assert.notEqual(k1, buildShotVoiceKey(s24));
  assert.notEqual(
    k1,
    buildCanonicalVoiceKey({
      shotId: s01.id,
      speaker: s01.speaker,
      musicCue: 'otra_atmosfera',
      spokenText: s01.spokenText,
    })
  );

  // All 24 shots produce unique canonical keys
  const allKeys = SHOTS.map((s) => buildShotVoiceKey(s));
  assert.equal(new Set(allKeys).size, SHOTS.length);
});

test('missing-voice filter skips already saved shots and never requests redundant synthesis', () => {
  const savedKeys = new Set(SHOTS.slice(0, 18).map((s) => buildShotVoiceKey(s)));
  const missing = getMissingVoiceShots(SHOTS, savedKeys);
  assert.equal(missing.length, 6);
  assert.deepEqual(
    missing.map((s) => s.id),
    ['s19', 's20', 's21', 's22', 's23', 's24']
  );

  const fullSaved = new Set(SHOTS.map((s) => buildShotVoiceKey(s)));
  assert.equal(getMissingVoiceShots(SHOTS, fullSaved).length, 0);
});

test('Spanish expressive prosody handles ellipses, em-dashes, commas, questions, and exclamations cleanly', () => {
  const sample =
    'No sé qué ocurrió... —dijo ella—; primero hubo silencio, luego miedo, ¿lo oíste? ¡Corre!';
  const clauses = splitExpressiveClauses(sample, {
    label: 'terror y susurro',
    pitchShift: 0,
    rateShift: 0,
    moodCurve: 'terror',
  });
  assert.equal(clauses.map((c) => c.text).join(' '), sample);
  assert.ok(clauses.length >= 5, `Expected granular dramatic clauses, got ${clauses.length}`);

  const ellipsis = clauses.find((c) => c.text.endsWith('...'));
  const dash = clauses.find((c) => c.text.includes('—dijo ella—'));
  const question = clauses.find((c) => c.text.includes('¿'));
  assert.ok(ellipsis && ellipsis.pauseAfterMs >= 380, 'Ellipsis should hold dramatic suspension pause');
  assert.ok(dash && dash.pauseAfterMs >= 240, 'Dialogue em-dash should pause around character beat');
  assert.ok(question && question.pitchDelta > 0.04, 'Question clause should lift interrogative pitch');
});

test('WAV exporter mixes persisted neural voice recordings cleanly alongside score and foley', async () => {
  // Build a valid tiny 24kHz mono 16-bit RIFF WAV clip for s01
  const clipSamples = 12000;
  const clipBuf = new ArrayBuffer(44 + clipSamples * 2);
  const clipView = new DataView(clipBuf);
  const writeTag = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) clipView.setUint8(off + i, str.charCodeAt(i));
  };
  writeTag(0, 'RIFF');
  clipView.setUint32(4, 36 + clipSamples * 2, true);
  writeTag(8, 'WAVE');
  writeTag(12, 'fmt ');
  clipView.setUint32(16, 16, true);
  clipView.setUint16(20, 1, true);
  clipView.setUint16(22, 1, true);
  clipView.setUint32(24, 24000, true);
  clipView.setUint32(28, 48000, true);
  clipView.setUint16(32, 2, true);
  clipView.setUint16(34, 16, true);
  writeTag(36, 'data');
  clipView.setUint32(40, clipSamples * 2, true);
  for (let i = 0; i < clipSamples; i++) {
    clipView.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 220 * i) / 24000) * 16000), true);
  }
  const wavBase64 = Buffer.from(clipBuf).toString('base64');

  const voiceOnlyMix = {
    ...DEFAULT_AUDIO_MIX,
    musicEnabled: false,
    foleyVolume: 0,
    narrationEnabled: true,
    voiceVolume: 1.0,
  };
  const outWav = synthesizeExportWav(0, 2.0, voiceOnlyMix, 22050, { s01: wavBase64 });
  const arr = await outWav.arrayBuffer();
  const view = new DataView(arr);
  let peak = 0;
  for (let off = 44; off < arr.byteLength - 2; off += 2) {
    peak = Math.max(peak, Math.abs(view.getInt16(off, true)));
  }
  assert.ok(peak > 8000, `Expected recorded neural WAV voice in exported track, got peak ${peak}`);
});

test('Gemini quota parser extracts retry delay, quota scope, cooldown formatting, and WAV shot IDs', () => {
  const now = 1_700_000_000_000;
  const minErr = parseGeminiQuotaInfo(
    '429 RESOURCE_EXHAUSTED: Quota exceeded for RequestsPerMinute. Please retry in 42.3s.',
    now
  );
  assert.equal(minErr.isQuota, true);
  assert.equal(minErr.scope, 'minute');
  assert.equal(minErr.retryAfterSec, 43);
  assert.equal(minErr.retryAtMs, now + 43_000);

  const dayErr = parseGeminiQuotaInfo(
    'RESOURCE_EXHAUSTED: GenerateRequestsPerDayPerProjectPerModel exceeded',
    now
  );
  assert.equal(dayErr.isQuota, true);
  assert.equal(dayErr.scope, 'day');
  assert.ok(dayErr.retryAfterSec >= 60 && dayErr.retryAfterSec <= 86400);

  const nonQuota = parseGeminiQuotaInfo('502 Bad Gateway', now);
  assert.equal(nonQuota.isQuota, false);

  assert.equal(formatCooldownDuration(45), '45s');
  assert.equal(formatCooldownDuration(125), '02:05');
  assert.equal(formatCooldownDuration(3902), '1h 05m 02s');

  assert.equal(matchShotIdFromFilename('s01_1053eaf4641c47dcaa91401e.wav'), 's01');
  assert.equal(matchShotIdFromFilename('voz-S24-final.WAV'), 's24');
  assert.equal(matchShotIdFromFilename('audio-sin-plano.wav'), null);
});

test('WAV integrity validator catches truncated, silent, short, and corrupt audio while ZIP round-trip stays bit-exact', async () => {
  const makeToneWav = (samplesCount: number, amplitude: number, sampleRate = 24000) => {
    const buf = new Uint8Array(44 + samplesCount * 2);
    const dv = new DataView(buf.buffer);
    const writeTag = (off: number, s: string) => {
      for (let i = 0; i < s.length; i++) buf[off + i] = s.charCodeAt(i);
    };
    writeTag(0, 'RIFF');
    dv.setUint32(4, 36 + samplesCount * 2, true);
    writeTag(8, 'WAVE');
    writeTag(12, 'fmt ');
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true);
    dv.setUint16(22, 1, true);
    dv.setUint32(24, sampleRate, true);
    dv.setUint32(28, sampleRate * 2, true);
    dv.setUint16(32, 2, true);
    dv.setUint16(34, 16, true);
    writeTag(36, 'data');
    dv.setUint32(40, samplesCount * 2, true);
    for (let i = 0; i < samplesCount; i++) {
      dv.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 190 * i) / sampleRate) * amplitude), true);
    }
    return buf;
  };

  const validWav = makeToneWav(18000, 12000); // 0.75s audible
  const okRes = validateWavIntegrity(validWav);
  assert.equal(okRes.valid, true);
  assert.equal(okRes.sampleRate, 24000);
  assert.ok(okRes.durationSec >= 0.74 && okRes.peakAmplitude >= 11000);

  // Truncated file
  assert.equal(validateWavIntegrity(validWav.subarray(0, 600)).valid, false);
  // Silent file
  assert.equal(validateWavIntegrity(makeToneWav(18000, 0)).valid, false);
  // Too short (< 0.35s)
  assert.equal(validateWavIntegrity(makeToneWav(2400, 12000)).valid, false);
  // Corrupt header
  const corrupt = validWav.slice();
  corrupt[0] = 65;
  assert.equal(validateWavIntegrity(corrupt).valid, false);

  // ZIP archive round-trip & CRC32 check
  const zipBytes = buildWavZipArchive([
    { filename: 's01_Narrador.wav', data: validWav },
    { filename: 's04_Esposa.wav', data: makeToneWav(14000, 9000) },
  ]);
  const extracted = await extractFilesFromZip(zipBytes);
  assert.equal(extracted.length, 2);
  assert.equal(extracted[0].filename, 's01_Narrador.wav');
  assert.deepEqual(extracted[0].data, validWav);
  assert.equal(validateWavIntegrity(extracted[1].data).valid, true);

  // Tampered ZIP entry fails CRC32 check
  const tamperedZip = zipBytes.slice();
  tamperedZip[70] ^= 0xff;
  await assert.rejects(() => extractFilesFromZip(tamperedZip));
});

test('auto-resume evaluator schedules wait during active quota cooldown and resumes immediately once expired', () => {
  const now = 1_700_000_000_000;

  // Active cooldown with missing shots and autoResumeEnabled => schedule wait + 300ms safety buffer
  const sched = evaluateAutoResumeState({
    autoResumeEnabled: true,
    quotaExhausted: true,
    quotaCooldownUntilMs: now + 12_000,
    missingCount: 9,
    geminiAvailable: true,
    isBatchRecording: false,
    nowMs: now,
  });
  assert.equal(sched.action, 'schedule');
  assert.equal(sched.delayMs, 12_300);

  // Cooldown expired => resume immediately
  const resumeNow = evaluateAutoResumeState({
    autoResumeEnabled: true,
    quotaExhausted: true,
    quotaCooldownUntilMs: now - 500,
    missingCount: 9,
    geminiAvailable: true,
    isBatchRecording: false,
    nowMs: now,
  });
  assert.equal(resumeNow.action, 'resume_now');
  assert.equal(resumeNow.delayMs, 0);

  // Disabled by user => none
  assert.equal(
    evaluateAutoResumeState({
      autoResumeEnabled: false,
      quotaExhausted: true,
      quotaCooldownUntilMs: now + 5000,
      missingCount: 9,
      geminiAvailable: true,
      isBatchRecording: false,
      nowMs: now,
    }).action,
    'none'
  );

  // No missing shots => none
  assert.equal(
    evaluateAutoResumeState({
      autoResumeEnabled: true,
      quotaExhausted: true,
      quotaCooldownUntilMs: now - 100,
      missingCount: 0,
      geminiAvailable: true,
      isBatchRecording: false,
      nowMs: now,
    }).action,
    'none'
  );

  // Already recording => none
  assert.equal(
    evaluateAutoResumeState({
      autoResumeEnabled: true,
      quotaExhausted: true,
      quotaCooldownUntilMs: now - 100,
      missingCount: 9,
      geminiAvailable: true,
      isBatchRecording: true,
      nowMs: now,
    }).action,
    'none'
  );
});

test('MP4 integrity validator accepts valid ftyp+moov+mdat containers and rejects HTML/JSON/truncated payloads', () => {
  const makeBox = (type: string, payloadLen: number) => {
    const size = 8 + payloadLen;
    const b = new Uint8Array(size);
    const dv = new DataView(b.buffer);
    dv.setUint32(0, size, false);
    for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
    return b;
  };
  const ftyp = makeBox('ftyp', 12);
  ftyp[8] = 'i'.charCodeAt(0);
  ftyp[9] = 's'.charCodeAt(0);
  ftyp[10] = 'o'.charCodeAt(0);
  ftyp[11] = 'm'.charCodeAt(0);
  const moov = makeBox('moov', 32);
  const mdat = makeBox('mdat', 64);

  const validMp4 = new Uint8Array(ftyp.length + moov.length + mdat.length);
  validMp4.set(ftyp, 0);
  validMp4.set(moov, ftyp.length);
  validMp4.set(mdat, ftyp.length + moov.length);

  const ok = validateMp4Integrity(validMp4);
  assert.equal(ok.valid, true);
  assert.equal(ok.majorBrand, 'isom');
  assert.deepEqual(ok.boxes, ['ftyp', 'moov', 'mdat']);

  // Reject JSON error saved as .mp4
  const jsonErr = new TextEncoder().encode('{"error":"El video MP4 aún no está listo o ya expiró."}');
  assert.equal(validateMp4Integrity(jsonErr).valid, false);

  // Reject truncated MP4
  assert.equal(validateMp4Integrity(validMp4.subarray(0, validMp4.length - 10)).valid, false);

  // Reject MP4 missing moov atom
  const noMoov = new Uint8Array(ftyp.length + mdat.length);
  noMoov.set(ftyp, 0);
  noMoov.set(mdat, ftyp.length);
  assert.equal(validateMp4Integrity(noMoov).valid, false);
});

test('export retry backoff handles HTTP 429, Retry-After headers, non-retriable codes, and maxAttempts bounds', () => {
  assert.equal(parseRetryAfterMs('7'), 7000);
  assert.equal(parseRetryAfterMs('120'), 30000);
  assert.equal(parseRetryAfterMs(null), null);

  // 429 with Retry-After header respects clamped delay
  assert.equal(computeHttpRetryDelayMs(429, '5', 0), 5000);
  // 429 without Retry-After uses progressive backoff
  assert.equal(computeHttpRetryDelayMs(429, null, 0), 2000);
  assert.equal(computeHttpRetryDelayMs(429, null, 1), 4000);
  assert.equal(computeHttpRetryDelayMs(429, null, 4), 15000);
  // Exhausted attempts stops retrying
  assert.equal(computeHttpRetryDelayMs(429, null, 10, 10), null);
  // Non-retriable client error fails fast
  assert.equal(computeHttpRetryDelayMs(400, null, 0), null);
  assert.equal(computeHttpRetryDelayMs(404, null, 0), null);
});

test('chunked MP4 range planner and multi-chunk container validator handle arbitrary box boundaries', () => {
  const ranges = computeChunkByteRanges(25, 10);
  // Note: safeChunk floors at min 1024 in runtime, test realistic >1024 totalBytes as well
  assert.deepEqual(ranges, [{ start: 0, end: 24, length: 25 }]);

  const largeRanges = computeChunkByteRanges(2500, 1024);
  assert.deepEqual(largeRanges, [
    { start: 0, end: 1023, length: 1024 },
    { start: 1024, end: 2047, length: 1024 },
    { start: 2048, end: 2499, length: 452 },
  ]);
  assert.equal(
    largeRanges.reduce((sum, r) => sum + r.length, 0),
    2500
  );

  // Build synthetic valid MP4 container and slice into 7-byte chunks crossing box headers
  const makeBox = (type: string, payloadLen: number) => {
    const size = 8 + payloadLen;
    const b = new Uint8Array(size);
    const dv = new DataView(b.buffer);
    dv.setUint32(0, size, false);
    for (let i = 0; i < 4; i++) b[4 + i] = type.charCodeAt(i);
    return b;
  };
  const ftyp = makeBox('ftyp', 12);
  ftyp[8] = 'i'.charCodeAt(0);
  ftyp[9] = 's'.charCodeAt(0);
  ftyp[10] = 'o'.charCodeAt(0);
  ftyp[11] = 'm'.charCodeAt(0);
  const moov = makeBox('moov', 32);
  const mdat = makeBox('mdat', 64);

  const validMp4 = new Uint8Array(ftyp.length + moov.length + mdat.length);
  validMp4.set(ftyp, 0);
  validMp4.set(moov, ftyp.length);
  validMp4.set(mdat, ftyp.length + moov.length);

  const smallChunks: Uint8Array[] = [];
  for (let off = 0; off < validMp4.length; off += 7) {
    smallChunks.push(validMp4.subarray(off, Math.min(validMp4.length, off + 7)));
  }

  const chunkedOk = validateMp4ChunksIntegrity(smallChunks);
  assert.equal(chunkedOk.valid, true);
  assert.equal(chunkedOk.majorBrand, 'isom');
  assert.deepEqual(chunkedOk.boxes, ['ftyp', 'moov', 'mdat']);

  // Drop last chunk -> truncated mdat fails
  assert.equal(validateMp4ChunksIntegrity(smallChunks.slice(0, -1)).valid, false);
  // Empty chunks -> fails
  assert.equal(validateMp4ChunksIntegrity([]).valid, false);
});

test('reconstructed human and feline rigs outperform classic geometry richness while retaining sockets and literary identity', () => {
  const mat = new THREE.MeshStandardMaterial({ color: 0x333333 });
  const baseOpts = {
    skin: mat,
    hair: mat,
    top: mat,
    bottom: mat,
    shoe: mat,
    leather: mat,
    metal: mat,
    bone: mat,
    eye: mat,
    mouth: mat,
    apron: mat,
    skirt: true,
    topStyle: 'dress' as const,
    hairStyle: 'bun' as const,
  };
  const classicPerson = buildPerson({ ...baseOpts, variant: 'classic' });
  const rebuiltPerson = buildPerson({ ...baseOpts, variant: 'reconstructed' });
  assert.ok(
    rebuiltPerson.partCount >= 75 && rebuiltPerson.partCount > classicPerson.partCount * 1.5,
    `Expected reconstructed person >=75 parts (got ${rebuiltPerson.partCount} vs classic ${classicPerson.partCount})`
  );
  assert.ok(rebuiltPerson.handL && rebuiltPerson.handR);

  const catMats = {
    fur: mat,
    furShade: mat,
    eyeAmber: mat,
    eyeFiery: mat,
    scarMat: mat,
    noseMat: mat,
    mouthRed: mat,
    whitePatch: mat,
  };
  const classicCat = buildBlackCat({ ...catMats, variant: 'classic' });
  const rebuiltCat = buildBlackCat({ ...catMats, variant: 'reconstructed' });
  assert.ok(
    rebuiltCat.partCount >= 34 && rebuiltCat.partCount > classicCat.partCount,
    `Expected reconstructed cat >=34 parts (got ${rebuiltCat.partCount} vs classic ${classicCat.partCount})`
  );
  mat.dispose();
});

test('all 17 procedural PBR kinds synthesize non-flat tangent normal + cavity AO maps with channel 0 alignment', () => {
  const kinds: ProceduralTextureKind[] = [
    'oakWood',
    'charredWood',
    'brickMasonry',
    'dampStone',
    'agedPlaster',
    'damaskRug',
    'brushedMetal',
    'braidedRope',
    'herringboneWool',
    'organicFur',
    'organicSkin',
    'emissiveGlow',
    'treeBark',
    'leafFoliage',
    'cobbleStone',
    'velvetFabric',
    'agedParchment',
  ];
  for (const kind of kinds) {
    const px = generateProceduralPixels(kind, 64);
    assert.equal(px.normal.length, 64 * 64 * 4);
    assert.equal(px.ao.length, 64 * 64 * 4);
    let minAo = 255;
    let maxAo = 0;
    let minNx = 255;
    let maxNx = 0;
    for (let i = 0; i < px.ao.length; i += 4) {
      minAo = Math.min(minAo, px.ao[i]);
      maxAo = Math.max(maxAo, px.ao[i]);
      minNx = Math.min(minNx, px.normal[i]);
      maxNx = Math.max(maxNx, px.normal[i]);
    }
    assert.ok(maxAo - minAo >= 10, `${kind} AO lacks cavity variation (${minAo}..${maxAo})`);
    assert.ok(maxNx - minNx >= 8, `${kind} normal X lacks gradient (${minNx}..${maxNx})`);
  }

  const bundle = createProceduralTextureBundle('anisotropic', 8, 256);
  assert.equal(bundle.size, 256);
  assert.equal(bundle.treeBark.aoMap.channel, 0);
  assert.equal(bundle.treeBark.normalMap.colorSpace, THREE.NoColorSpace);
  assert.equal(bundle.velvetFabric.map.colorSpace, THREE.SRGBColorSpace);
  bundle.dispose();
});

test('narrative visual tiers, 5 inspection camera presets, and bounded correction deltas behave deterministically', () => {
  const tiers = new Set(SHOTS.map((s) => getShotVisualTier(s)));
  assert.ok(tiers.has(1) && tiers.has(2) && tiers.has(3) && tiers.has(4));
  assert.equal(INSPECTION_CAMERA_PRESETS.length, 5);

  const frame = evaluateTimeline(shotAt('s24', 0.5), 'gothic_suspense', 'adulto');
  for (const preset of INSPECTION_CAMERA_PRESETS) {
    const pose = computeInspectionCameraPose(preset.id, frame);
    assert.equal(pose.pos.length, 3);
    assert.equal(pose.target.length, 3);
    assert.ok(pose.fov >= 20 && pose.fov <= 45);
  }

  const { next, applied } = mergeVisualCorrections(DEFAULT_VISUAL_TUNING, [
    { param: 'exposure', delta: 0.9, reason: 'brighten clamp test' },
    { param: 'keyIntensityMul', delta: -0.08, reason: 'soften harsh highlights' },
  ]);
  assert.ok(applied.length === 2);
  assert.ok(next.exposure <= 1.38 && next.exposure > DEFAULT_VISUAL_TUNING.exposure);
  assert.equal(next.keyIntensityMul, 0.92);
});

test('verified local CC0 asset catalog, painting generator, and 7-set reconstruction outperform classic baseline', () => {
  const cc0Entries = Object.values(CC0_ASSET_CATALOG);
  assert.equal(cc0Entries.length, 5);
  for (const item of cc0Entries) {
    assert.equal(item.license, 'CC0');
    assert.ok(item.gltfUrl.startsWith('/assets/cc0/'));
    const diskPath = path.join(process.cwd(), 'public', item.gltfUrl.replace(/^\/+/, ''));
    assert.equal(fs.existsSync(diskPath), true, `Missing local CC0 gltf on disk: ${diskPath}`);
  }

  assert.ok(
    ASSET_LICENSE_REGISTRY.some((r) => r.id === 'src_polyhaven_cc0_props' && r.license === 'CC0' && r.verified)
  );
  assert.equal(
    ASSET_LICENSE_REGISTRY.some((r) => /NC|ND/i.test(r.license)),
    false,
    'Registry must contain zero NC/ND licenses'
  );

  const paintingTex = createProceduralPaintingTexture(17, 'anisotropic');
  assert.equal(paintingTex.colorSpace, THREE.SRGBColorSpace);
  paintingTex.dispose();

  const bundle = createProceduralTextureBundle('anisotropic', 4, 64);
  const mats = createStudioMaterials(
    (color, opts: StudioMaterialOpts = {}) =>
      new THREE.MeshStandardMaterial({
        color,
        ...(opts.map ? { map: opts.map } : {}),
        ...(opts.bumpMap ? { bumpMap: opts.bumpMap, bumpScale: opts.bumpScale } : {}),
      }),
    bundle
  );

  const classicCtrl = buildAllSets(mats, 'classic');
  const reconCtrl = buildAllSets(mats, 'reconstructed');

  const countVisibleMeshes = (root: THREE.Group, setId: SetId, ctrl: ReturnType<typeof buildAllSets>) => {
    ctrl.updateSets({
      t: 12,
      setId,
      showPets: true,
      parlorImpoverished: false,
      nooseHangingPluto: false,
      fireIntensity: 1.0,
      plasterReliefVisible: true,
      wallState: 'collapsed',
      wallCollapseProgress: 1.0,
      axeOnFloor: false,
      knifeOnFloor: false,
    });
    let meshes = 0;
    root.traverse((obj) => {
      let cur: THREE.Object3D | null = obj;
      let vis = true;
      while (cur) {
        if (!cur.visible) {
          vis = false;
          break;
        }
        cur = cur.parent;
      }
      if (vis && (obj as THREE.Mesh).isMesh) meshes++;
    });
    return meshes;
  };

  const setIds: SetId[] = ['cell', 'parlor', 'garden', 'fire', 'ruins', 'tavern', 'cellar'];
  for (const sId of setIds) {
    const cCount = countVisibleMeshes(classicCtrl.root, sId, classicCtrl);
    const rCount = countVisibleMeshes(reconCtrl.root, sId, reconCtrl);
    assert.ok(
      rCount > cCount,
      `Expected reconstructed ${sId} (${rCount} meshes) to exceed classic (${cCount} meshes)`
    );
  }
  bundle.dispose();
});

test('deep 3D realism upgrades synthesize Roman dial, eye iris textures, instanced Parlor architecture, and optical crystal glass', () => {
  const dialTex = createRomanClockDialTexture('anisotropic');
  assert.equal(dialTex.colorSpace, THREE.SRGBColorSpace);
  const dialData = (dialTex.image as { data: Uint8Array }).data;
  let minDial = 255;
  let maxDial = 0;
  for (let i = 0; i < dialData.length; i += 4) {
    minDial = Math.min(minDial, dialData[i]);
    maxDial = Math.max(maxDial, dialData[i]);
  }
  assert.ok(maxDial - minDial >= 120, 'Roman clock dial must have crisp numeral contrast');
  dialTex.dispose();

  const humanIris = createEyeIrisTexture(0x3b6382, false, 'anisotropic');
  const catIris = createEyeIrisTexture(0xe59c2a, true, 'anisotropic');
  assert.equal(humanIris.colorSpace, THREE.SRGBColorSpace);
  assert.equal(catIris.colorSpace, THREE.SRGBColorSpace);
  humanIris.dispose();
  catIris.dispose();

  const capturedOpts: Record<string, StudioMaterialOpts> = {};
  const mats = createStudioMaterials((color, opts: StudioMaterialOpts = {}) => {
    const m = new THREE.MeshPhysicalMaterial({
      color,
      roughness: opts.roughness ?? 0.8,
      metalness: opts.metalness ?? 0.04,
      transmission: opts.transmission ?? 0,
      ior: opts.ior ?? 1.5,
      thickness: opts.thickness ?? 0.1,
      transparent: opts.transparent ?? false,
      opacity: opts.opacity ?? 1,
    });
    if ((opts.transmission ?? 0) > 0.8 && (opts.ior ?? 1.5) > 1.45) capturedOpts.glass = opts;
    else if ((opts.transmission ?? 0) > 0.8) capturedOpts.waterCrystal = opts;
    if ((opts.metalness ?? 0) > 0.9 && (opts.clearcoat ?? 0) > 0.9) capturedOpts.mirrorGlass = opts;
    return m;
  });

  assert.ok(capturedOpts.glass && (capturedOpts.glass.transmission ?? 0) >= 0.85, 'glass must enable optical transmission');
  assert.ok(capturedOpts.waterCrystal && (capturedOpts.waterCrystal.ior ?? 0) > 1.3, 'waterCrystal must configure water IOR');
  assert.ok(capturedOpts.mirrorGlass && (capturedOpts.mirrorGlass.metalness ?? 0) > 0.9, 'mirrorGlass must be metallic reflective');

  const reconCtrl = buildAllSets(mats, 'reconstructed');
  reconCtrl.updateSets({
    t: 6,
    setId: 'parlor',
    showPets: true,
    parlorImpoverished: false,
    nooseHangingPluto: false,
    fireIntensity: 1.0,
    plasterReliefVisible: false,
    wallState: 'intact',
    wallCollapseProgress: 0,
    axeOnFloor: false,
    knifeOnFloor: false,
  });

  const instancedCounts: number[] = [];
  reconCtrl.root.traverse((obj) => {
    let cur: THREE.Object3D | null = obj;
    let vis = true;
    while (cur) {
      if (!cur.visible) {
        vis = false;
        break;
      }
      cur = cur.parent;
    }
    if (vis && (obj as THREE.InstancedMesh).isInstancedMesh) {
      instancedCounts.push((obj as THREE.InstancedMesh).count);
    }
  });
  assert.ok(
    instancedCounts.length >= 4 && Math.max(...instancedCounts) >= 80,
    `Expected Parlor instanced floorboards/bricks/books/tassels (got counts=${instancedCounts.join(',')})`
  );
});

test('narration timing estimator never caps long Spanish literary paragraphs and runtime retiming honors measured WAV durations', () => {
  const longText =
    'Ni espero ni quiero que se dé crédito a la historia más extraordinaria, y, sin embargo, más familiar, que voy a referir. ' +
    'Tratándose de un caso en el que mis sentidos se niegan a aceptar su propio testimonio, yo habría de estar realmente loco si así lo creyera. ' +
    'No obstante, no estoy loco, y, con toda seguridad, no sueño. Pero mañana puedo morir y quisiera aliviar hoy mi espíritu. ' +
    'Mi inmediato deseo es mostrar al mundo, clara, concretamente y sin comentarios, una serie de simples acontecimientos domésticos que, por sus consecuencias, me han aterrorizado, torturado y anonadado. ' +
    'Tal vez más tarde haya una inteligencia que reduzca mi fantasma al estado de lugar común; alguna inteligencia más serena, más lógica y mucho menos excitable que la mía.';

  const speechMs = estimateExpressiveSpeechMs(longText, 'Narrador', {
    label: 'confesión sombría',
    pitchShift: -0.04,
    rateShift: -0.06,
    moodCurve: 'somber',
  });
  assert.ok(
    speechMs > 55_000,
    `Expected uncapped dramatic Spanish narration estimate > 55s, got ${speechMs}ms`
  );

  // Classic edition retimed at runtime respects narration durations across all 24 shots
  const retimedClassic = retimeShotsToRespectNarrations(SHOTS, { s01: 18.2 }, { minShotSec: 9.0 });
  assert.equal(retimedClassic.length, SHOTS.length);
  assert.equal(retimedClassic[0].tStart, 0);
  // s01 nominal 10.5s with 18.2s WAV + leadIn + tail must expand past 20.0s
  assert.ok(retimedClassic[0].tEnd >= 20.0, `Expected s01 to expand for 18.2s WAV, got ${retimedClassic[0].tEnd}s`);

  let cursor = 0;
  for (const s of retimedClassic) {
    assert.equal(s.tStart, cursor, `Contiguity break at ${s.id}`);
    const dur = s.tEnd - s.tStart;
    if (s.id !== 's01') {
      assert.ok(
        dur >= estimateNarrationDurationSec(s, { minShotSec: 9.0 }) - 0.02,
        `Retimed ${s.id} (${dur}s) shorter than narration floor`
      );
    }
    cursor = s.tEnd;
  }
  assert.equal(getTotalShotsDuration(retimedClassic), cursor);
  assert.ok(cursor > TOTAL_DURATION, `Retimed classic (${cursor}s) should expand beyond base ${TOTAL_DURATION}s`);

  // Directed timeline aligns seamlessly with dynamically retimed shots
  const directedAtExpanded = evaluateDirectedTimeline(19.0, 'gothic_suspense', 'adulto', {
    shotsList: retimedClassic,
  });
  assert.equal(directedAtExpanded.frame.shot.id, 's01');
  assert.equal(directedAtExpanded.beat.parentShotId, 's01');
});

test('WAV exporter preserves full recorded voice tail inside retimed shot boundaries', async () => {
  // Create a 15.0s audible PCM tone for s01 (exceeds static s01.tEnd = 10.5s)
  const sampleRate = 24000;
  const clipSamples = sampleRate * 15;
  const clipBuf = new ArrayBuffer(44 + clipSamples * 2);
  const clipView = new DataView(clipBuf);
  const writeTag = (off: number, str: string) => {
    for (let i = 0; i < str.length; i++) clipView.setUint8(off + i, str.charCodeAt(i));
  };
  writeTag(0, 'RIFF');
  clipView.setUint32(4, 36 + clipSamples * 2, true);
  writeTag(8, 'WAVE');
  writeTag(12, 'fmt ');
  clipView.setUint32(16, 16, true);
  clipView.setUint16(20, 1, true);
  clipView.setUint16(22, 1, true);
  clipView.setUint32(24, sampleRate, true);
  clipView.setUint32(28, sampleRate * 2, true);
  clipView.setUint16(32, 2, true);
  clipView.setUint16(34, 16, true);
  writeTag(36, 'data');
  clipView.setUint32(40, clipSamples * 2, true);
  for (let i = 0; i < clipSamples; i++) {
    clipView.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 240 * i) / sampleRate) * 16000), true);
  }
  const longWavBase64 = Buffer.from(clipBuf).toString('base64');

  const retimed = retimeShotsToRespectNarrations(SHOTS, { s01: 15.0 }, { minShotSec: 9.0 });
  assert.ok(retimed[0].tEnd >= 16.5);

  const voiceOnlyMix = {
    ...DEFAULT_AUDIO_MIX,
    musicEnabled: false,
    foleyVolume: 0,
    narrationEnabled: true,
    voiceVolume: 1.0,
  };
  const outWav = synthesizeExportWav(0, 16.0, voiceOnlyMix, 22050, { s01: longWavBase64 }, retimed);
  const arr = await outWav.arrayBuffer();
  const view = new DataView(arr);

  // Sample between 13.0s and 14.5s (past static s01.tEnd = 10.5s) must remain audible and unclipped
  const startSample = Math.floor(13.0 * 22050);
  const endSample = Math.floor(14.5 * 22050);
  let tailPeak = 0;
  for (let i = startSample; i < endSample; i++) {
    tailPeak = Math.max(tailPeak, Math.abs(view.getInt16(44 + i * 2, true)));
  }
  assert.ok(tailPeak > 8000, `Expected unclipped voice tail between 13s..14.5s, got peak ${tailPeak}`);
});

test('regeneracion_estado.json and all 12 Sculta GLB industrial assemblies are complete and valid', () => {
  const statusPath = path.join(process.cwd(), 'regeneracion_estado.json');
  assert.equal(fs.existsSync(statusPath), true, 'Missing regeneracion_estado.json');
  const status = JSON.parse(fs.readFileSync(statusPath, 'utf8')) as {
    pendientes: unknown[];
    fallidos: unknown[];
    completados: Array<{
      id: AssetModelId;
      script: string;
      outGlb: string;
      parts: number;
      watertight: boolean;
      lintClean: boolean;
    }>;
  };
  assert.equal(status.pendientes.length, 0);
  assert.equal(status.fallidos.length, 0);
  assert.equal(status.completados.length, 12);

  for (const item of status.completados) {
    assert.ok(item.parts >= 8 && item.parts <= 15, `${item.id} must have 8..15 parts`);
    assert.equal(item.watertight, true, `${item.id} must be watertight`);
    assert.equal(item.lintClean, true, `${item.id} must have 0 lint findings`);
    const scriptPath = path.join(process.cwd(), item.script);
    assert.equal(fs.existsSync(scriptPath), true, `Missing Sculta script: ${scriptPath}`);
    const scultaSrc = fs.readFileSync(scriptPath, 'utf8');
    assert.ok(scultaSrc.includes('units("mm")'), `${item.id} must declare units("mm")`);
    assert.ok(scultaSrc.includes('mat('), `${item.id} must assign PBR mat()`);

    const glbPath = path.join(process.cwd(), item.outGlb);
    assert.equal(fs.existsSync(glbPath), true, `Missing Sculta GLB: ${glbPath}`);
    const header = fs.readFileSync(glbPath).subarray(0, 4);
    assert.equal(header.readUInt32LE(0), 0x46546c67, `${item.outGlb} must be valid binary glTF`);

    const runtimeUrl = SCULTA_GLB_URLS[item.id];
    assert.equal(runtimeUrl, `/${item.outGlb.replace(/^public\//, '')}`);
  }
});

test('acoustic physical-modeling Foley and 7-set Ambience DSP generate finite, non-clipping, spectrally distinct audio', async () => {
  const sampleRate = 22050;

  // 1. All 20 Foley cues are finite, audible, and bounded within [-0.96, 0.96]
  for (const kind of ALL_FOLEY_KINDS) {
    const pcm = synthesizeFoleyBuffer(kind, sampleRate, 0);
    assert.ok(pcm.length > sampleRate * 0.8, `Expected >=0.8s buffer for Foley '${kind}'`);
    let peak = 0;
    let rmsSum = 0;
    for (let i = 0; i < pcm.length; i++) {
      const v = pcm[i];
      assert.ok(Number.isFinite(v), `Non-finite sample in Foley '${kind}' at ${i}`);
      assert.ok(Math.abs(v) <= 0.96, `Clipping in Foley '${kind}': ${v}`);
      peak = Math.max(peak, Math.abs(v));
      rmsSum += v * v;
    }
    const rms = Math.sqrt(rmsSum / pcm.length);
    assert.ok(peak > 0.08, `Foley '${kind}' too quiet: peak ${peak}`);
    assert.ok(rms > 0.008, `Foley '${kind}' RMS too low: ${rms}`);
  }

  // 2. Spectral contrast check: high-frequency birds/quill should have higher zero-crossing rate than heavy collapse/tap
  const zeroCrossingRate = (buf: Float32Array) => {
    let zc = 0;
    for (let i = 1; i < buf.length; i++) {
      if ((buf[i - 1] >= 0 && buf[i] < 0) || (buf[i - 1] < 0 && buf[i] >= 0)) zc++;
    }
    return zc / buf.length;
  };
  const birdsZcr = zeroCrossingRate(synthesizeFoleyBuffer('birds', sampleRate));
  const collapseZcr = zeroCrossingRate(synthesizeFoleyBuffer('collapse', sampleRate));
  assert.ok(
    birdsZcr > collapseZcr * 1.6,
    `Expected birds ZCR (${birdsZcr.toFixed(4)}) > collapse ZCR (${collapseZcr.toFixed(4)})`
  );

  // 3. All SHOTS Spanish foleyCues resolve to valid FoleyCueKind values (not silently falling back unless appropriate)
  const mappedKinds = new Set<string>();
  for (const shot of SHOTS) {
    assert.ok(shot.foleyCues.length > 0, `Shot ${shot.id} missing foleyCues`);
    for (const cue of shot.foleyCues) {
      const kind = mapSpanishFoleyCueToKind(cue);
      assert.ok(ALL_FOLEY_KINDS.includes(kind), `Invalid mapped Foley kind '${kind}' for '${cue}'`);
      mappedKinds.add(kind);
    }
  }
  assert.ok(mappedKinds.size >= 14, `Expected >=14 distinct Foley kinds across SHOTS, got ${mappedKinds.size}`);

  // 4. All 7 SetId ambient loops are finite, audible, seamlessly crossfaded at loop boundaries, and non-clipping
  for (const setId of ALL_SET_IDS) {
    const loop = synthesizeSetAmbienceLoop(setId, 4.0, sampleRate);
    assert.equal(loop.length, 4 * sampleRate);
    let rmsSum = 0;
    for (let i = 0; i < loop.length; i++) {
      assert.ok(Number.isFinite(loop[i]) && Math.abs(loop[i]) <= 0.9, `Invalid sample in ambience '${setId}'`);
      rmsSum += loop[i] * loop[i];
    }
    const rms = Math.sqrt(rmsSum / loop.length);
    assert.ok(rms > 0.01, `Ambience '${setId}' too quiet: rms ${rms}`);
    const loopEdgeJump = Math.abs(loop[0] - loop[loop.length - 1]);
    assert.ok(loopEdgeJump < 0.08, `Ambience '${setId}' seam jump too large: ${loopEdgeJump}`);
  }

  // 5. Offline WAV exporter emits audible ambience & foley when music+voice are off, and silence when all disabled
  const foleyAmbOnlyMix = {
    ...DEFAULT_AUDIO_MIX,
    musicEnabled: false,
    narrationEnabled: false,
    foleyVolume: 0.9,
    ambienceEnabled: true,
    ambienceVolume: 0.85,
  };
  const foleyWav = synthesizeExportWav(shotAt('s21', 0.0), shotAt('s23', 0.8), foleyAmbOnlyMix, sampleRate);
  const foleyView = new DataView(await foleyWav.arrayBuffer());
  let foleyPeak = 0;
  for (let off = 44; off < foleyView.byteLength - 2; off += 2) {
    foleyPeak = Math.max(foleyPeak, Math.abs(foleyView.getInt16(off, true)));
  }
  assert.ok(foleyPeak > 4000, `Expected vivid foley+ambience WAV peak in s21..s23, got ${foleyPeak}`);

  const mutedMix = {
    ...DEFAULT_AUDIO_MIX,
    musicEnabled: false,
    narrationEnabled: false,
    foleyVolume: 0,
    ambienceEnabled: false,
    ambienceVolume: 0,
  };
  const mutedWav = synthesizeExportWav(0, 1.5, mutedMix, sampleRate);
  const mutedView = new DataView(await mutedWav.arrayBuffer());
  let mutedPeak = 0;
  for (let off = 44; off < mutedView.byteLength - 2; off += 2) {
    mutedPeak = Math.max(mutedPeak, Math.abs(mutedView.getInt16(off, true)));
  }
  assert.equal(mutedPeak, 0, 'Muted mix must produce zero PCM energy');
});

test('ordered movie soundscape prevents premature duplicate impacts, maps cues accurately, and deduplicates PDF continuations', () => {
  // 1. Accurate cue disambiguation: peaceful hearth != fire, cat scurry != tavern clink, tomb echo != cane tap
  assert.equal(mapSpanishFoleyCueToKind('crepitar_hogar'), 'hearth');
  assert.equal(mapSpanishFoleyCueToKind('llamas_rugido'), 'fire');
  assert.equal(mapSpanishFoleyCueToKind('carrera_gato'), 'footstep');
  assert.equal(mapSpanishFoleyCueToKind('pasos_taberna'), 'footstep');
  assert.equal(mapSpanishFoleyCueToKind('murmullo_taberna'), 'tavern');
  assert.equal(mapSpanishFoleyCueToKind('rasgado_garras'), 'scratch');
  assert.equal(mapSpanishFoleyCueToKind('latido_acelerado'), 'heartbeat');
  assert.equal(mapSpanishFoleyCueToKind('eco_tumba'), 'drip');

  // 2. Classic 24-shot timeline is strictly ascending, collision-free, and never fires premature climax hits
  const classicEvents = buildOrderedMovieFoleyEvents(SHOTS);
  assert.ok(classicEvents.length >= 24 && classicEvents.length <= 48);
  for (let i = 1; i < classicEvents.length; i++) {
    assert.ok(classicEvents[i].t >= classicEvents[i - 1].t, 'Foley events must be monotonically ordered');
  }

  // s17 axe blow fires ONCE at action frame (~0.54 of shot), NOT prematurely at tStart
  const s17 = SHOTS.find((s) => s.id === 's17')!;
  const s17Axes = classicEvents.filter((e) => e.shotId === 's17' && e.kind === 'axe');
  assert.equal(s17Axes.length, 1);
  assert.ok(s17Axes[0].t > s17.tStart + 4.0);

  // s21 cane tap fires ONCE at action frame (~0.52 of shot), not 3 times
  const s21Taps = classicEvents.filter((e) => e.shotId === 's21' && e.kind === 'tap');
  assert.equal(s21Taps.length, 1);

  // Atmosphere cues never collide within 1.25s of primary action cues
  const actions = classicEvents.filter((e) => e.priority === 'action');
  const atmos = classicEvents.filter((e) => e.priority === 'atmosphere');
  for (const a of atmos) {
    for (const act of actions) {
      assert.ok(
        Math.abs(a.t - act.t) >= 1.24,
        `Atmosphere cue ${a.key} at ${a.t} collides with action ${act.key} at ${act.t}`
      );
    }
  }

  // 3. Integral PDF continuation paragraph n04 (same storyBeatRef='s01') does not restart s01 cues
  const pdfEvents = buildOrderedMovieFoleyEvents(INTEGRAL_PDF_SHOTS);
  const n04Atmos = pdfEvents.filter((e) => e.shotId === 'n04' && e.priority === 'atmosphere');
  assert.equal(n04Atmos.length, 0);

  // 4. Default ambience mix sits cleanly underneath dialogue rather than overpowering it
  assert.ok((DEFAULT_AUDIO_MIX.ambienceVolume ?? 0) <= 0.5);
  assert.ok(DEFAULT_AUDIO_MIX.voiceVolume >= 0.9);
});

test('voice consistency audit guarantees consistent speaker attribution, non-overlapping prosody bands, and gender-locked voice pool', () => {
  const classicAudit = verifyVoiceConsistency(SHOTS);
  assert.equal(classicAudit.consistent, true, JSON.stringify(classicAudit.issues));

  const pdfAudit = verifyVoiceConsistency(INTEGRAL_PDF_SHOTS);
  assert.equal(pdfAudit.consistent, true, JSON.stringify(pdfAudit.issues));

  // Previously misattributed first-person confession paragraphs in PDF edition must stay Narrador
  for (const num of [5, 14, 15, 19, 24]) {
    const p = INTEGRAL_PDF_SHOTS.find((s) => s.lineRange[0] === num);
    assert.ok(p, `Missing PDF paragraph ${num}`);
    assert.equal(p.speaker, 'Narrador', `Paragraph ${num} must remain Narrador`);
  }

  // Non-overlapping speaker pitch identity bands (Tabernero < Narrador < Multitud < Esposa)
  assert.ok(SPEAKER_PROSODY_BANDS.Tabernero.pitchMax < SPEAKER_PROSODY_BANDS.Narrador.pitchMin);
  assert.ok(SPEAKER_PROSODY_BANDS.Narrador.pitchMax < SPEAKER_PROSODY_BANDS.Multitud.pitchMin);
  assert.ok(SPEAKER_PROSODY_BANDS.Multitud.pitchMax < SPEAKER_PROSODY_BANDS.Esposa.pitchMin);

  const extremeLowNarrator = clampSpeakerSpeechParams('Narrador', 0.4, 0.5);
  assert.equal(extremeLowNarrator.pitch, SPEAKER_PROSODY_BANDS.Narrador.pitchMin);
  assert.equal(extremeLowNarrator.rate, SPEAKER_PROSODY_BANDS.Narrador.rateMin);

  const extremeHighEsposa = clampSpeakerSpeechParams('Esposa', 1.8, 1.5);
  assert.equal(extremeHighEsposa.pitch, SPEAKER_PROSODY_BANDS.Esposa.pitchMax);
  assert.equal(extremeHighEsposa.rate, SPEAKER_PROSODY_BANDS.Esposa.rateMax);

  // Even when only 1 male + 1 female Spanish voice exist, male speakers never cross to female voice
  const minimalSpanishPool = [
    { name: 'Microsoft Helena', lang: 'es-ES' },
    { name: 'Microsoft Jorge Online (Natural)', lang: 'es-MX' },
  ];
  const locked = buildLockedSpeakerVoiceMap(minimalSpanishPool);
  assert.equal(locked.Narrador?.name, 'Microsoft Jorge Online (Natural)');
  assert.equal(locked.Tabernero?.name, 'Microsoft Jorge Online (Natural)');
  assert.equal(locked.Multitud?.name, 'Microsoft Jorge Online (Natural)');
  assert.equal(locked.Esposa?.name, 'Microsoft Helena');
});

