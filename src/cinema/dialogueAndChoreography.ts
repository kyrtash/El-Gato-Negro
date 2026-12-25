import type { ActorBehaviorDirective, ActorEmotion, ChoreographyStage } from './types';

export interface DialogueClauseSlice {
  text: string;
  startU: number;
  endU: number;
  speechEndU: number;
  isExclam: boolean;
  isQuestion: boolean;
  isEllipsis: boolean;
}

export interface DialogueSpeechSample {
  activeClauseIndex: number;
  activeClauseText: string;
  isSpeaking: boolean;
  isPausing: boolean;
  jawOpenRad: number;
  gesturePulse: number;
  headNodRad: number;
  browLiftRad: number;
}

export interface FiveStageChoreographySample {
  stage: ChoreographyStage;
  stageLocalU: number;
  coilFactor: number;    // preparacion windup (0..1)
  strikeFactor: number;  // ejecucion drive (0..1)
  impactShock: number;   // impacto peak (0..1)
  recoilFactor: number;  // reaccion pullback (0..1)
  settleFactor: number;  // consecuencia aftermath (0..1)
}

export function segmentDialogueClauses(text: string): DialogueClauseSlice[] {
  const clean = text.replace(/[«»]/g, '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];

  const rawParts = clean
    .split(/(?<=…|\.\.\.[!?]?|[!?.:;])\s+|\s+(?=—)|(?<=—)\s+/)
    .map((p) => p.trim())
    .filter(Boolean);

  const clauses: string[] = [];
  for (const part of rawParts) {
    if (part.length > 28 && part.includes(',')) {
      const sub = part.split(/(?<=,)\s+/).map((s) => s.trim()).filter(Boolean);
      let acc = '';
      for (const s of sub) {
        if (acc && acc.length + s.length > 34) {
          clauses.push(acc);
          acc = s;
        } else {
          acc = acc ? `${acc} ${s}` : s;
        }
      }
      if (acc) clauses.push(acc);
    } else {
      clauses.push(part);
    }
  }

  const weights = clauses.map((c, idx) => {
    const isLast = idx === clauses.length - 1;
    const pauseWeight =
      c.endsWith('...') || c.endsWith('…')
        ? 4.2
        : c.includes('!') || c.includes('?') || c.endsWith('.')
        ? 3.0
        : isLast
        ? 1.5
        : 1.8;
    return {
      text: c,
      speakW: Math.max(4, c.length * 0.65),
      pauseW: isLast ? 1.5 : pauseWeight,
    };
  });

  const totalW = weights.reduce((acc, w) => acc + w.speakW + w.pauseW, 0) || 1;
  let cursor = 0;

  return weights.map((w, idx) => {
    const startU = cursor / totalW;
    const speechEndU = (cursor + w.speakW) / totalW;
    cursor += w.speakW + w.pauseW;
    const endU = idx === weights.length - 1 ? 1 : cursor / totalW;
    return {
      text: w.text,
      startU,
      endU,
      speechEndU,
      isExclam: w.text.includes('!') || w.text.includes('¡'),
      isQuestion: w.text.includes('?') || w.text.includes('¿'),
      isEllipsis: w.text.endsWith('...') || w.text.endsWith('…'),
    };
  });
}

export function evaluateDialogueSpeechSync(
  spokenText: string,
  beatU: number,
  behavior: Pick<ActorBehaviorDirective, 'roleInBeat' | 'speechActive' | 'emotion' | 'emotionIntensity'>,
  tGlobal: number
): DialogueSpeechSample {
  const isSpeaker = behavior.roleInBeat === 'speaker' && behavior.speechActive !== false;
  const clauses = segmentDialogueClauses(spokenText);
  if (!clauses.length || !isSpeaker) {
    return {
      activeClauseIndex: 0,
      activeClauseText: clauses[0]?.text ?? '',
      isSpeaking: false,
      isPausing: false,
      jawOpenRad: 0,
      gesturePulse: 0,
      headNodRad: 0,
      browLiftRad: 0,
    };
  }

  const u = Math.max(0, Math.min(0.9999, beatU));
  let activeIdx = clauses.findIndex((c) => u >= c.startU && u <= c.endU);
  if (activeIdx < 0) activeIdx = clauses.length - 1;
  const clause = clauses[activeIdx];
  const isPausing = u > clause.speechEndU;

  if (isPausing) {
    return {
      activeClauseIndex: activeIdx,
      activeClauseText: clause.text,
      isSpeaking: false,
      isPausing: true,
      jawOpenRad: 0.01,
      gesturePulse: 0.12,
      headNodRad: clause.isEllipsis ? 0.05 : 0,
      browLiftRad: clause.isQuestion ? 0.08 : 0,
    };
  }

  const clauseSpan = Math.max(0.01, clause.speechEndU - clause.startU);
  const cu = (u - clause.startU) / clauseSpan;
  const syllableFreq = clause.isExclam ? 15.5 : 12.2;
  const syllableEnv =
    0.5 + 0.5 * Math.sin(tGlobal * syllableFreq + activeIdx * 1.3) * Math.cos(tGlobal * 4.3);
  const emotionBoost =
    behavior.emotion === 'ira' || behavior.emotion === 'desesperacion' || behavior.emotion === 'sorpresa'
      ? 1.25
      : behavior.emotion === 'tristeza' || behavior.emotion === 'desconfianza'
      ? 0.78
      : 1.0;

  const jawOpenRad = Math.min(0.25, (0.04 + syllableEnv * 0.17) * emotionBoost * behavior.emotionIntensity);
  const gesturePulse = Math.min(1, (0.35 + Math.sin(cu * Math.PI) * 0.65) * emotionBoost);
  const headNodRad = Math.sin(cu * Math.PI * 2) * (clause.isExclam ? 0.075 : 0.04) * emotionBoost;
  const browLiftRad = clause.isExclam || clause.isQuestion ? 0.09 * Math.sin(cu * Math.PI) : 0;

  return {
    activeClauseIndex: activeIdx,
    activeClauseText: clause.text,
    isSpeaking: true,
    isPausing: false,
    jawOpenRad,
    gesturePulse,
    headNodRad,
    browLiftRad,
  };
}

export function evaluateListenerReaction(
  emotion: ActorEmotion,
  intensity: number,
  speakerSpeech: DialogueSpeechSample,
  tGlobal: number
): { headPitch: number; headRoll: number; torsoLean: number; shoulderGuard: number } {
  const reactDrive = speakerSpeech.isPausing ? 0.95 : 0.45 + speakerSpeech.gesturePulse * 0.45;
  const k = Math.max(0.2, Math.min(1, intensity)) * reactDrive;

  if (emotion === 'miedo' || emotion === 'sorpresa') {
    return {
      headPitch: -0.09 * k,
      headRoll: 0.06 * k * Math.sin(tGlobal * 2.1),
      torsoLean: -0.11 * k,
      shoulderGuard: 0.25 * k,
    };
  }
  if (emotion === 'desconfianza' || emotion === 'tension') {
    return {
      headPitch: 0.05 * k,
      headRoll: -0.08 * k,
      torsoLean: -0.04 * k,
      shoulderGuard: 0.14 * k,
    };
  }
  if (emotion === 'alegria') {
    return {
      headPitch: Math.sin(tGlobal * 3.1) * 0.05 * k,
      headRoll: 0.03 * k,
      torsoLean: 0.04 * k,
      shoulderGuard: 0,
    };
  }
  return {
    headPitch: 0.04 * k * Math.sin(tGlobal * 1.9),
    headRoll: 0.03 * k,
    torsoLean: 0.02 * k,
    shoulderGuard: 0.06 * k,
  };
}

export function getChoreographyStageFromProgress(uRaw: number): ChoreographyStage {
  const u = Math.max(0, Math.min(1, uRaw));
  if (u < 0.22) return 'preparacion';
  if (u < 0.5) return 'ejecucion';
  if (u < 0.65) return 'impacto';
  if (u < 0.85) return 'reaccion';
  return 'consecuencia';
}

/**
 * Deterministic 5-stage dramatic action choreography curve:
 * 1) Preparación -> 2) Ejecución -> 3) Impacto -> 4) Reacción -> 5) Consecuencia
 */
export function evaluateFiveStageChoreography(
  uRaw: number,
  explicitStage?: ChoreographyStage
): FiveStageChoreographySample {
  const u = Math.max(0, Math.min(1, uRaw));
  const stage = explicitStage ?? getChoreographyStageFromProgress(u);

  const smooth = (x: number) => {
    const c = Math.max(0, Math.min(1, x));
    return c * c * (3 - 2 * c);
  };

  if (stage === 'preparacion') {
    const lu = explicitStage ? u : smooth(u / 0.22);
    return {
      stage,
      stageLocalU: lu,
      coilFactor: lu,
      strikeFactor: 0,
      impactShock: 0,
      recoilFactor: 0,
      settleFactor: 0,
    };
  }
  if (stage === 'ejecucion') {
    const lu = explicitStage ? u : smooth((u - 0.22) / 0.28);
    return {
      stage,
      stageLocalU: lu,
      coilFactor: 1 - lu,
      strikeFactor: lu,
      impactShock: 0,
      recoilFactor: 0,
      settleFactor: 0,
    };
  }
  if (stage === 'impacto') {
    const lu = explicitStage ? u : smooth((u - 0.5) / 0.15);
    return {
      stage,
      stageLocalU: lu,
      coilFactor: 0,
      strikeFactor: 1,
      impactShock: Math.sin(lu * Math.PI),
      recoilFactor: lu * 0.45,
      settleFactor: 0,
    };
  }
  if (stage === 'reaccion') {
    const lu = explicitStage ? u : smooth((u - 0.65) / 0.2);
    return {
      stage,
      stageLocalU: lu,
      coilFactor: 0,
      strikeFactor: 1 - lu * 0.6,
      impactShock: 0,
      recoilFactor: 0.45 + lu * 0.55,
      settleFactor: 0,
    };
  }
  const lu = explicitStage ? u : smooth((u - 0.85) / 0.15);
  return {
    stage: 'consecuencia',
    stageLocalU: lu,
    coilFactor: 0,
    strikeFactor: 0,
    impactShock: 0,
    recoilFactor: 1 - lu * 0.5,
    settleFactor: lu,
  };
}
