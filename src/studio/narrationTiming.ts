import { clamp } from '../diorama/geometry';
import type { ShotSpec } from './productionData';

export interface SpeakerVoiceSpec {
  speaker: ShotSpec['speaker'];
  geminiVoice: 'Charon' | 'Kore' | 'Fenrir' | 'Puck';
  label: string;
  description: string;
  pitch: number;
  rate: number;
  preferFemale: boolean;
}

export const SPEAKER_VOICE_CAST: Record<ShotSpec['speaker'], SpeakerVoiceSpec> = {
  Narrador: {
    speaker: 'Narrador',
    geminiVoice: 'Charon',
    label: 'Narrador (Confesión dramática)',
    description: 'Voz grave constante e intensa que evoluciona de la ternura al delirio febril.',
    pitch: 0.88,
    rate: 0.96,
    preferFemale: false,
  },
  Esposa: {
    speaker: 'Esposa',
    geminiVoice: 'Kore',
    label: 'Esposa (Cálida e inquieta)',
    description: 'Timbre femenino sereno y afectuoso con matiz de presagio.',
    pitch: 1.24,
    rate: 0.95,
    preferFemale: true,
  },
  Tabernero: {
    speaker: 'Tabernero',
    geminiVoice: 'Fenrir',
    label: 'Tabernero (Grave y curtido)',
    description: 'Registro masculino ronco, pausado y de tono bajo.',
    pitch: 0.72,
    rate: 0.9,
    preferFemale: false,
  },
  Multitud: {
    speaker: 'Multitud',
    geminiVoice: 'Puck',
    label: 'Multitud (Alarma colectiva)',
    description: 'Registro ágil, exaltado y urgente para gritos y murmullos.',
    pitch: 1.08,
    rate: 0.98,
    preferFemale: false,
  },
};

export interface VoiceLike {
  name: string;
  lang: string;
}

const FEMALE_VOICE_RE =
  /\b(helena|paulina|laura|m[oó]nica|sabina|paloma|elvira|luc[ií]a|sof[ií]a|carmen|conchita|pen[eé]lope|lupe|salome|dalia|x[oó]chitl|mar[ií]a|female|woman|mujer)\b/i;
const MALE_VOICE_RE =
  /\b(jorge|diego|pablo|[aá]lvaro|tom[aá]s|carlos|ra[uú]l|enrique|emilio|alonso|dar[ií]o|mateo|gerardo|antonio|male|man|hombre)\b/i;

function scoreVoiceForRole<T extends VoiceLike>(voice: T, preferFemale: boolean): number {
  const name = voice.name;
  const lang = voice.lang.toLowerCase();
  let score = 0;

  if (lang.startsWith('es')) score += 100;
  if (lang === 'es-es' || lang === 'es-mx' || lang === 'es-419') score += 8;
  if (/natural|neural|online/i.test(name)) score += 40;
  if (/microsoft|google|apple|siri/i.test(name)) score += 10;

  const isFemale = FEMALE_VOICE_RE.test(name);
  const isMale = MALE_VOICE_RE.test(name);
  if (preferFemale) {
    if (isFemale) score += 30;
    if (isMale) score -= 25;
  } else {
    if (isMale) score += 25;
    if (isFemale) score -= 18;
  }
  return score;
}

/**
 * Deterministically assigns browser SpeechSynthesis voices to each literary speaker,
 * independent of input voice array order, preferring distinct Spanish voices.
 */
export function buildLockedSpeakerVoiceMap<T extends VoiceLike>(
  voices: readonly T[]
): Record<ShotSpec['speaker'], T | null> {
  const sortedPool = [...voices].sort((a, b) => {
    const n = a.name.localeCompare(b.name);
    return n !== 0 ? n : a.lang.localeCompare(b.lang);
  });
  const spanishPool = sortedPool.filter((v) => /^es\b/i.test(v.lang));
  const pool = spanishPool.length > 0 ? spanishPool : sortedPool;

  const used = new Set<string>();
  const pickFor = (speaker: ShotSpec['speaker']): T | null => {
    if (pool.length === 0) return null;
    const preferFemale = SPEAKER_VOICE_CAST[speaker].preferFemale;
    const ranked = [...pool].sort((a, b) => {
      // Never cross gender boundary just to pick an unused voice
      const aGenderMatch = preferFemale
        ? !MALE_VOICE_RE.test(a.name) ? 1 : 0
        : !FEMALE_VOICE_RE.test(a.name) ? 1 : 0;
      const bGenderMatch = preferFemale
        ? !MALE_VOICE_RE.test(b.name) ? 1 : 0
        : !FEMALE_VOICE_RE.test(b.name) ? 1 : 0;
      if (aGenderMatch !== bGenderMatch) return bGenderMatch - aGenderMatch;

      const aUnused = used.has(`${a.name}::${a.lang}`) ? 0 : 1;
      const bUnused = used.has(`${b.name}::${b.lang}`) ? 0 : 1;
      if (aUnused !== bUnused) return bUnused - aUnused;

      const diff = scoreVoiceForRole(b, preferFemale) - scoreVoiceForRole(a, preferFemale);
      if (diff !== 0) return diff;
      const n = a.name.localeCompare(b.name);
      return n !== 0 ? n : a.lang.localeCompare(b.lang);
    });
    const chosen = ranked[0] ?? null;
    if (chosen) used.add(`${chosen.name}::${chosen.lang}`);
    return chosen;
  };

  return {
    Narrador: pickFor('Narrador'),
    Esposa: pickFor('Esposa'),
    Tabernero: pickFor('Tabernero'),
    Multitud: pickFor('Multitud'),
  };
}

export const SPEAKER_PROSODY_BANDS: Record<
  ShotSpec['speaker'],
  { pitchMin: number; pitchMax: number; rateMin: number; rateMax: number }
> = {
  Narrador: { pitchMin: 0.83, pitchMax: 0.97, rateMin: 0.88, rateMax: 1.02 },
  Esposa: { pitchMin: 1.19, pitchMax: 1.3, rateMin: 0.88, rateMax: 1.0 },
  Tabernero: { pitchMin: 0.68, pitchMax: 0.78, rateMin: 0.82, rateMax: 0.94 },
  Multitud: { pitchMin: 1.03, pitchMax: 1.14, rateMin: 0.92, rateMax: 1.04 },
};

export function clampSpeakerSpeechParams(
  speaker: ShotSpec['speaker'],
  rawPitch: number,
  rawRate: number
): { pitch: number; rate: number } {
  const band = SPEAKER_PROSODY_BANDS[speaker] ?? SPEAKER_PROSODY_BANDS.Narrador;
  return {
    pitch: Number(clamp(rawPitch, band.pitchMin, band.pitchMax).toFixed(3)),
    rate: Number(clamp(rawRate, band.rateMin, band.rateMax).toFixed(3)),
  };
}

export type EmotionMoodCurve =
  | 'somber'
  | 'tender'
  | 'agitated'
  | 'rage'
  | 'cold'
  | 'panic'
  | 'awe'
  | 'obsessive'
  | 'smug'
  | 'terror';

export interface ShotEmotionProfile {
  label: string;
  pitchShift: number;
  rateShift: number;
  moodCurve: EmotionMoodCurve;
}

export const SHOT_EMOTION_DIRECTION: Record<string, ShotEmotionProfile> = {
  s01: {
    label: 'confesión sombría, grave y contenida desde la celda antes de morir, con pausas de desahogo',
    pitchShift: -0.02,
    rateShift: -0.03,
    moodCurve: 'somber',
  },
  s02: {
    label: 'amargura atormentada y escalofrío creciente al evocar el terror y la destrucción',
    pitchShift: -0.015,
    rateShift: -0.025,
    moodCurve: 'somber',
  },
  s03: {
    label: 'nostalgia cálida, afectuosa y serena al recordar la ternura de la infancia y los animales',
    pitchShift: 0.015,
    rateShift: -0.02,
    moodCurve: 'tender',
  },
  s04: {
    label: 'dulzura femenina con un hilo de inquietud y presagio supersticioso en la voz',
    pitchShift: 0.01,
    rateShift: -0.02,
    moodCurve: 'tender',
  },
  s05: {
    label: 'furia ebria, áspera y amarga que asciende en agresividad incontenible',
    pitchShift: -0.015,
    rateShift: 0.02,
    moodCurve: 'agitated',
  },
  s06: {
    label: 'cólera diabólica desatada que estalla en crueldad desgarradora y remordimiento',
    pitchShift: 0.02,
    rateShift: 0.025,
    moodCurve: 'rage',
  },
  s07: {
    label: 'frialdad helada y perturbadora al confesar la perversidad de hacer el mal por el mal mismo',
    pitchShift: -0.02,
    rateShift: -0.025,
    moodCurve: 'cold',
  },
  s08: {
    label: 'crueldad contenida que se quiebra en culpa y llanto contenido ante el ahorcamiento',
    pitchShift: -0.02,
    rateShift: -0.035,
    moodCurve: 'somber',
  },
  s09: {
    label: 'grito colectivo de pánico urgente entre llamas y derrumbes nocturnos',
    pitchShift: 0.025,
    rateShift: 0.025,
    moodCurve: 'panic',
  },
  s10: {
    label: 'asombro estremecido y murmullo colectivo incrédulo ante el bajorrelieve en el yeso',
    pitchShift: 0.02,
    rateShift: 0.015,
    moodCurve: 'awe',
  },
  s11: {
    label: 'racionalización nerviosa que cede a una obsesión fantasmagórica e inquieta',
    pitchShift: -0.01,
    rateShift: -0.015,
    moodCurve: 'obsessive',
  },
  s12: {
    label: 'extrañeza turbia y fascinación oscura en la penumbra de la taberna',
    pitchShift: -0.015,
    rateShift: -0.02,
    moodCurve: 'obsessive',
  },
  s13: {
    label: 'desconfianza ronca, seca y distante de tabernero curtido que niega saber nada',
    pitchShift: -0.02,
    rateShift: -0.025,
    moodCurve: 'cold',
  },
  s14: {
    label: 'repulsión creciente y terror contenido que oprime el pecho',
    pitchShift: 0.01,
    rateShift: 0.015,
    moodCurve: 'obsessive',
  },
  s15: {
    label: 'pavor obsesivo y aliento entrecortado al descubrir la forma atroz del patíbulo',
    pitchShift: 0.02,
    rateShift: 0.02,
    moodCurve: 'terror',
  },
  s16: {
    label: 'tensión claustrofóbica e irritación súbita en la empinada escalera del sótano',
    pitchShift: 0.015,
    rateShift: 0.02,
    moodCurve: 'agitated',
  },
  s17: {
    label: 'rabia ciega, estallido homicida y silencio helado tras el golpe mortal',
    pitchShift: 0.02,
    rateShift: 0.02,
    moodCurve: 'rage',
  },
  s18: {
    label: 'frialdad calculadora y metódica, sin rastro de piedad ni temblor',
    pitchShift: -0.025,
    rateShift: -0.03,
    moodCurve: 'cold',
  },
  s19: {
    label: 'satisfacción macabra y alivio engañoso tras sellar el muro',
    pitchShift: -0.015,
    rateShift: -0.025,
    moodCurve: 'smug',
  },
  s20: {
    label: 'serenidad cínica y seguridad altiva frente a los agentes de policía',
    pitchShift: -0.01,
    rateShift: -0.015,
    moodCurve: 'smug',
  },
  s21: {
    label: 'bravata jactanciosa y arrogante que retumba con el golpe del bastón',
    pitchShift: 0.015,
    rateShift: 0.01,
    moodCurve: 'smug',
  },
  s22: {
    label: 'espanto súbito y voz quebrada por el pánico ante el alarido desde la tumba',
    pitchShift: 0.025,
    rateShift: 0.025,
    moodCurve: 'terror',
  },
  s23: {
    label: 'urgencia febril y horror helado mientras cae el muro y aparece el cadáver',
    pitchShift: 0.02,
    rateShift: 0.025,
    moodCurve: 'panic',
  },
  s24: {
    label: 'terror absoluto, vértigo y delirio final ante el monstruo emparedado',
    pitchShift: 0.025,
    rateShift: 0.015,
    moodCurve: 'terror',
  },
};

export function getEmotionDirection(shot: Pick<ShotSpec, 'id' | 'storyBeatRef'>): ShotEmotionProfile {
  return (
    SHOT_EMOTION_DIRECTION[shot.id] ??
    (shot.storyBeatRef ? SHOT_EMOTION_DIRECTION[shot.storyBeatRef] : undefined) ?? {
      label: 'confesión gótica intensa y expresiva',
      pitchShift: 0,
      rateShift: 0,
      moodCurve: 'somber',
    }
  );
}

export interface ExpressiveClause {
  text: string;
  pitchDelta: number;
  rateDelta: number;
  volumeMul: number;
  pauseAfterMs: number;
}

/**
 * Splits spoken text into emotional prosody clauses while preserving exact wording
 * so the Spanish prosodic engine conveys dramatic pauses on ellipses (... / …),
 * dialogue em-dashes (—), commas, semicolons, colons, periods, questions (¿?),
 * and exclamations (¡!) without breaking the locked speaker voice or rushing lines.
 */
export function splitExpressiveClauses(text: string, profile: ShotEmotionProfile): ExpressiveClause[] {
  const clean = text.replace(/[«»]/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const rawParts = clean
    .split(/(?<=…|\.\.\.[!?]?|[!?.:;])\s+|\s+(?=—)|(?<=—)\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const parts: string[] = [];
  for (const part of rawParts) {
    if (part.length > 28 && part.includes(',')) {
      const sub = part.split(/(?<=,)\s+/).map((s) => s.trim()).filter(Boolean);
      let acc = '';
      for (const s of sub) {
        if (acc && acc.length + s.length > 34) {
          parts.push(acc);
          acc = s;
        } else {
          acc = acc ? `${acc} ${s}` : s;
        }
      }
      if (acc) parts.push(acc);
    } else {
      parts.push(part);
    }
  }

  return parts.map((part, idx) => {
    const isLast = idx === parts.length - 1;
    const isEllipsis = part.endsWith('...') || part.endsWith('…') || /\.\.\.[!?]?$/.test(part);
    const isEmDash = part.startsWith('—') || part.endsWith('—');
    const isExclam = part.includes('!') || part.includes('¡');
    const isQuestion = part.includes('?') || part.includes('¿');
    const isColonReveal = part.endsWith(':');
    const isSemicolon = part.endsWith(';');
    const isComma = part.endsWith(',');
    const isPeriod = part.endsWith('.') && !isEllipsis;

    let pitchDelta = 0;
    let rateDelta = 0;
    let volumeMul = 1.0;
    let pauseAfterMs = 190;

    if (isEllipsis) {
      pitchDelta -= 0.02;
      rateDelta -= 0.06;
      volumeMul = 0.9;
      pauseAfterMs = 420;
    } else if (isExclam) {
      pitchDelta += 0.085;
      rateDelta += 0.02;
      volumeMul = 1.0;
      pauseAfterMs = 310;
    } else if (isQuestion) {
      pitchDelta += 0.06;
      rateDelta -= 0.02;
      pauseAfterMs = 320;
    } else if (isColonReveal) {
      pitchDelta -= 0.02;
      rateDelta -= 0.05;
      pauseAfterMs = 360;
    } else if (isEmDash) {
      pitchDelta -= 0.015;
      rateDelta -= 0.025;
      pauseAfterMs = 260;
    } else if (isSemicolon) {
      rateDelta -= 0.025;
      pauseAfterMs = 270;
    } else if (isComma) {
      rateDelta -= 0.02;
      pauseAfterMs = 175;
    } else if (isPeriod) {
      pitchDelta -= 0.015;
      rateDelta -= 0.025;
      pauseAfterMs = 330;
    }

    if (profile.moodCurve === 'rage' || profile.moodCurve === 'panic') {
      pitchDelta += Math.min(0.03, idx * 0.01);
      rateDelta += 0.015;
    } else if (profile.moodCurve === 'terror') {
      pitchDelta += isExclam ? 0.025 : -0.015;
      rateDelta += isLast ? -0.035 : 0.01;
      if (isLast && !isEllipsis) pauseAfterMs = 340;
    } else if (profile.moodCurve === 'cold' || profile.moodCurve === 'somber') {
      pitchDelta -= 0.015;
      rateDelta -= 0.02;
      if (!isExclam) volumeMul = Math.min(volumeMul, 0.94);
    } else if (profile.moodCurve === 'tender') {
      pitchDelta += 0.012;
      rateDelta -= 0.02;
      volumeMul = Math.min(volumeMul, 0.95);
    } else if (profile.moodCurve === 'obsessive' || profile.moodCurve === 'awe') {
      pitchDelta += isExclam ? 0.02 : -0.01;
      rateDelta -= 0.015;
    } else if (profile.moodCurve === 'smug') {
      pitchDelta += idx === 0 ? 0.012 : -0.012;
      rateDelta -= 0.015;
    }

    return {
      text: part,
      pitchDelta: Number(clamp(pitchDelta, -0.05, 0.11).toFixed(3)),
      rateDelta: Number(clamp(rateDelta, -0.08, 0.05).toFixed(3)),
      volumeMul: clamp(volumeMul, 0.82, 1.0),
      pauseAfterMs: isLast ? 0 : pauseAfterMs,
    };
  });
}

function countClauseWords(text: string): number {
  const m = text.trim().match(/\S+/g);
  return m ? m.length : 0;
}

/**
 * Estimates realistic dramatic Spanish speech playback milliseconds matching the
 * exact speaker rate, emotional shift, per-clause prosody deltas, utterance gaps,
 * and punctuation pauses. Intentionally uncapped so long literary paragraphs
 * are never cut off mid-sentence.
 */
export function estimateExpressiveSpeechMs(
  text: string,
  speaker: ShotSpec['speaker'],
  profile: ShotEmotionProfile
): number {
  const spec = SPEAKER_VOICE_CAST[speaker] ?? SPEAKER_VOICE_CAST.Narrador;
  const clauses = splitExpressiveClauses(text, profile);
  if (clauses.length === 0) return 3200;

  let totalMs = 0;
  for (const cl of clauses) {
    const effRate = clamp(spec.rate + profile.rateShift + cl.rateDelta, 0.76, 1.14);
    const charsPerSec = 11.4 * effRate;
    const wordsPerSec = 1.82 * effRate;
    const charMs = (cl.text.length / charsPerSec) * 1000;
    const wordMs = (countClauseWords(cl.text) / wordsPerSec) * 1000;
    // Utterance onset/teardown overhead (~150ms per clause) + explicit punctuation pause
    totalMs += Math.max(charMs, wordMs) + 150 + cl.pauseAfterMs;
  }

  return Math.max(3200, Math.round(totalMs));
}

export interface EstimateShotDurationOptions {
  minShotSec?: number;
  leadInSec?: number;
  tailBufferSec?: number;
}

/**
 * Computes minimum shot duration (seconds) needed for the spoken narration plus
 * lead-in and dramatic breathing tail so the shot never cuts away while speaking.
 */
export function estimateNarrationDurationSec(
  shot: Pick<ShotSpec, 'id' | 'storyBeatRef' | 'speaker' | 'spokenText'>,
  options: EstimateShotDurationOptions = {}
): number {
  const minShotSec = options.minShotSec ?? 8.5;
  const leadInSec = options.leadInSec ?? 0.25;
  const tailBufferSec = options.tailBufferSec ?? 1.6;
  const dir = getEmotionDirection(shot);
  const speechSec = estimateExpressiveSpeechMs(shot.spokenText, shot.speaker, dir) / 1000;
  return Math.max(minShotSec, Number((speechSec + leadInSec + tailBufferSec).toFixed(2)));
}

export interface RetimeShotsOptions {
  minShotSec?: number;
  leadInSec?: number;
  tailBufferSec?: number;
}

/**
 * Re-times a contiguous ShotSpec sequence so every shot's [tStart, tEnd]
 * accommodates its original staging duration, its full expressive narration
 * duration (when no recorded WAV exists), and its actual measured WAV duration
 * (when recorded/cached). Preserves contiguous zero-gap ordering and all shot metadata.
 */
export function retimeShotsToRespectNarrations(
  shots: readonly ShotSpec[],
  measuredVoiceDurationsSec: Record<string, number> = {},
  options: RetimeShotsOptions = {}
): ShotSpec[] {
  const leadInSec = options.leadInSec ?? 0.25;
  const tailBufferSec = options.tailBufferSec ?? 1.6;
  const minShotSec = options.minShotSec ?? 8.5;

  let cursorT = 0;
  return shots.map((shot) => {
    const origDur = Math.max(0.5, shot.tEnd - shot.tStart);
    const measuredWav = measuredVoiceDurationsSec[shot.id];
    const hasMeasuredWav = typeof measuredWav === 'number' && Number.isFinite(measuredWav) && measuredWav > 0;
    const narrationFloor = hasMeasuredWav
      ? Number((measuredWav + leadInSec + tailBufferSec).toFixed(2))
      : estimateNarrationDurationSec(shot, { minShotSec, leadInSec, tailBufferSec });

    const dur = Number(Math.max(origDur, narrationFloor, minShotSec).toFixed(2));
    const tStart = Number(cursorT.toFixed(2));
    const tEnd = Number((cursorT + dur).toFixed(2));
    cursorT = tEnd;

    return {
      ...shot,
      tStart,
      tEnd,
    };
  });
}

export function getTotalShotsDuration(shots: readonly ShotSpec[]): number {
  return shots.length > 0 ? shots[shots.length - 1].tEnd : 0;
}

export interface VoiceConsistencyIssue {
  shotId: string;
  issue: string;
}

export function verifyVoiceConsistency(shots: readonly ShotSpec[]): {
  consistent: boolean;
  issues: VoiceConsistencyIssue[];
} {
  const issues: VoiceConsistencyIssue[] = [];
  for (const shot of shots) {
    const spec = SPEAKER_VOICE_CAST[shot.speaker];
    if (!spec) {
      issues.push({ shotId: shot.id, issue: `Unknown speaker "${shot.speaker}"` });
      continue;
    }
    const dir = getEmotionDirection(shot);
    const band = SPEAKER_PROSODY_BANDS[shot.speaker];
    const baseClamped = clampSpeakerSpeechParams(
      shot.speaker,
      spec.pitch + dir.pitchShift,
      spec.rate + dir.rateShift
    );
    if (baseClamped.pitch < band.pitchMin || baseClamped.pitch > band.pitchMax) {
      issues.push({ shotId: shot.id, issue: `Pitch out of band for ${shot.speaker}` });
    }
  }
  return { consistent: issues.length === 0, issues };
}
