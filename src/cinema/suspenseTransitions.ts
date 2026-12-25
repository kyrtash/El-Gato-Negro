import { clamp, lerp, smoothstep } from '../diorama/geometry';
import type { SetId, ShotSpec } from '../studio/productionData';
import type { DirectedBeat } from './types';

export type SuspenseTransitionKind = ShotSpec['transitionIn'];

export type SuspenseTransitionStyle =
  | 'none'
  | 'fade_to_black'
  | 'iris_to_black'
  | 'velvet_dissolve';

export interface SuspenseTransitionEval {
  opacity: number; // 0 (clear) .. 1 (pure silver-nitrate black)
  irisRadius: number; // 1.45 (wide open) .. 0.06 (tight classical suspense iris)
  style: SuspenseTransitionStyle;
  phase: 'none' | 'out' | 'hold' | 'in';
}

export const CLEAR_TRANSITION: SuspenseTransitionEval = {
  opacity: 0,
  irisRadius: 1.45,
  style: 'none',
  phase: 'none',
};

const NOIR_IRIS_SETS = new Set<SetId>(['cell', 'garden', 'ruins', 'cellar']);

function opticalS(u: number): number {
  const x = clamp(u, 0, 1);
  // Classic 1940s optical printer double-S curve: lingers gracefully near black, lifts organically
  return smoothstep(0, 1, x) * 0.72 + (x * x * (3 - 2 * x)) * 0.28;
}

/**
 * Decides whether a cut between two shots warrants a Golden Age Suspense Fade-to-Black,
 * a soft Velvet Dissolve, or should remain a sharp dramatic/sound cut ("según corresponda").
 */
export function resolveShotBoundaryTransition(
  prevShot: ShotSpec | null,
  nextShot: ShotSpec,
  preferHitchcockStyle = false
): { kind: SuspenseTransitionKind; useIris: boolean } {
  // Film opening always opens from black
  if (!prevShot) {
    return {
      kind: 'fundido_negro',
      useIris: preferHitchcockStyle || NOIR_IRIS_SETS.has(nextShot.setId),
    };
  }

  // Shock / sound cuts (¡Fuego!, axe blow, tomb shriek, wall collapse) MUST stay razor-sharp
  if (nextShot.transitionIn === 'corte_sonoro') {
    return { kind: 'corte_sonoro', useIris: false };
  }

  // Explicit fade-to-black authored on the incoming shot
  if (nextShot.transitionIn === 'fundido_negro') {
    return {
      kind: 'fundido_negro',
      useIris: preferHitchcockStyle || NOIR_IRIS_SETS.has(nextShot.setId) || NOIR_IRIS_SETS.has(prevShot.setId),
    };
  }

  // Changing physical location / diorama set (unless explicit shock cut) warrants a classic fade-to-black
  if (nextShot.setId !== prevShot.setId && nextShot.transitionIn !== 'corte_directo') {
    return {
      kind: 'fundido_negro',
      useIris: preferHitchcockStyle || NOIR_IRIS_SETS.has(nextShot.setId) || NOIR_IRIS_SETS.has(prevShot.setId),
    };
  }

  // Major chapter jump on a temporal shift (when not marked direct cut)
  if (nextShot.chapterId !== prevShot.chapterId && nextShot.transitionIn === 'encadenado') {
    return { kind: 'encadenado', useIris: false };
  }

  return { kind: nextShot.transitionIn, useIris: false };
}

/**
 * Evaluates classic Golden Age Suspense Cinema transitions across shot boundaries:
 * - Opening fade-in from silver-nitrate black (with optional classical iris opening)
 * - Outgoing fade-out -> brief dramatic black breath -> incoming fade-in where appropriate
 * - Velvet optical dip for 'encadenado'
 * - Final act closing iris / fade-to-black
 */
export function evaluateShotTransition(
  tRaw: number,
  shotsList: ShotSpec[],
  preferHitchcockStyle = false
): SuspenseTransitionEval {
  if (!shotsList.length) return CLEAR_TRANSITION;
  const maxDur = shotsList[shotsList.length - 1].tEnd;
  const t = clamp(tRaw, 0, maxDur);

  // Locate current shot index
  let curIdx = 0;
  for (let i = 0; i < shotsList.length; i++) {
    const s = shotsList[i];
    if (t >= s.tStart && (t < s.tEnd || i === shotsList.length - 1)) {
      curIdx = i;
      break;
    }
  }
  const curShot = shotsList[curIdx];
  const prevShot = curIdx > 0 ? shotsList[curIdx - 1] : null;
  const nextShot = curIdx + 1 < shotsList.length ? shotsList[curIdx + 1] : null;

  let opacity = 0;
  let irisRadius = 1.45;
  let style: SuspenseTransitionStyle = 'none';
  let phase: SuspenseTransitionEval['phase'] = 'none';

  // 1. Film opening fade-in (0.0 -> 0.85s)
  if (curIdx === 0) {
    const dt = t - curShot.tStart;
    const openDur = 0.85;
    const holdDur = 0.14;
    if (dt < openDur) {
      const openDecision = resolveShotBoundaryTransition(null, curShot, preferHitchcockStyle);
      style = openDecision.useIris ? 'iris_to_black' : 'fade_to_black';
      if (dt <= holdDur) {
        opacity = 1;
        irisRadius = openDecision.useIris ? 0.08 : 1.45;
        phase = 'hold';
      } else {
        const u = (dt - holdDur) / (openDur - holdDur);
        const lift = opticalS(u);
        opacity = 1 - lift;
        irisRadius = openDecision.useIris ? lerp(0.08, 1.45, lift) : 1.45;
        phase = 'in';
      }
    }
  } else if (prevShot) {
    // 2. Incoming boundary from previous shot
    const dtIn = t - curShot.tStart;
    const boundary = resolveShotBoundaryTransition(prevShot, curShot, preferHitchcockStyle);
    if (boundary.kind === 'fundido_negro') {
      const inDur = 0.58;
      const holdDur = 0.09;
      if (dtIn < inDur) {
        const nextStyle: SuspenseTransitionStyle = boundary.useIris ? 'iris_to_black' : 'fade_to_black';
        let nextOp = 0;
        let nextIris = 1.45;
        let nextPhase: SuspenseTransitionEval['phase'] = 'in';
        if (dtIn <= holdDur) {
          nextOp = 1;
          nextIris = boundary.useIris ? 0.1 : 1.45;
          nextPhase = 'hold';
        } else {
          const lift = opticalS((dtIn - holdDur) / (inDur - holdDur));
          nextOp = 1 - lift;
          nextIris = boundary.useIris ? lerp(0.1, 1.45, lift) : 1.45;
        }
        if (nextOp > opacity) {
          opacity = nextOp;
          irisRadius = Math.min(irisRadius, nextIris);
          style = nextStyle;
          phase = nextPhase;
        }
      }
    } else if (boundary.kind === 'encadenado') {
      const dissolveInDur = 0.34;
      if (dtIn < dissolveInDur) {
        const dip = 0.44 * (1 - opticalS(dtIn / dissolveInDur));
        if (dip > opacity) {
          opacity = dip;
          style = 'velvet_dissolve';
          phase = 'in';
        }
      }
    }
  }

  // 3. Outgoing boundary into next shot (Fade-out BEFORE the cut!)
  if (nextShot) {
    const rem = curShot.tEnd - t;
    const outBoundary = resolveShotBoundaryTransition(curShot, nextShot, preferHitchcockStyle);
    if (outBoundary.kind === 'fundido_negro') {
      const outDur = 0.56;
      const holdDur = 0.09;
      if (rem >= 0 && rem < outDur) {
        const nextStyle: SuspenseTransitionStyle = outBoundary.useIris ? 'iris_to_black' : 'fade_to_black';
        let nextOp = 0;
        let nextIris = 1.45;
        let nextPhase: SuspenseTransitionEval['phase'] = 'out';
        if (rem <= holdDur) {
          nextOp = 1;
          nextIris = outBoundary.useIris ? 0.1 : 1.45;
          nextPhase = 'hold';
        } else {
          const drop = opticalS(1 - (rem - holdDur) / (outDur - holdDur));
          nextOp = drop;
          nextIris = outBoundary.useIris ? lerp(1.45, 0.1, drop) : 1.45;
        }
        if (nextOp > opacity) {
          opacity = nextOp;
          irisRadius = Math.min(irisRadius, nextIris);
          style = nextStyle;
          phase = nextPhase;
        }
      }
    } else if (outBoundary.kind === 'encadenado') {
      const dissolveOutDur = 0.32;
      if (rem >= 0 && rem < dissolveOutDur) {
        const dip = 0.44 * opticalS(1 - rem / dissolveOutDur);
        if (dip > opacity) {
          opacity = dip;
          style = 'velvet_dissolve';
          phase = 'out';
        }
      }
    }
  } else {
    // 4. Final closing fade-out of the film (last 1.05s -> full black over last 0.22s)
    const rem = maxDur - t;
    const closeDur = 1.05;
    const holdDur = 0.22;
    if (rem <= closeDur) {
      const useIris = preferHitchcockStyle || NOIR_IRIS_SETS.has(curShot.setId);
      const nextStyle: SuspenseTransitionStyle = useIris ? 'iris_to_black' : 'fade_to_black';
      let nextOp = 1;
      let nextIris = useIris ? 0.06 : 1.45;
      let nextPhase: SuspenseTransitionEval['phase'] = 'hold';
      if (rem > holdDur) {
        const drop = opticalS(1 - (rem - holdDur) / (closeDur - holdDur));
        nextOp = drop;
        nextIris = useIris ? lerp(1.45, 0.06, drop) : 1.45;
        nextPhase = 'out';
      }
      if (nextOp >= opacity) {
        opacity = nextOp;
        irisRadius = Math.min(irisRadius, nextIris);
        style = nextStyle;
        phase = nextPhase;
      }
    }
  }

  return {
    opacity: clamp(opacity, 0, 1),
    irisRadius: clamp(irisRadius, 0.05, 1.45),
    style: opacity > 0.002 ? style : 'none',
    phase: opacity > 0.002 ? phase : 'none',
  };
}

/**
 * Evaluates intra-shot / take transitions between DirectedBeats (e.g. Hitchcock or Demo 30s beats)
 * when a beat boundary specifies 'fundido_negro' or 'encadenado'.
 */
export function evaluateBeatBoundaryTransition(
  tRaw: number,
  beats: DirectedBeat[],
  preferHitchcockStyle = false
): SuspenseTransitionEval {
  if (!beats.length) return CLEAR_TRANSITION;
  const maxDur = beats[beats.length - 1].tEnd;
  const t = clamp(tRaw, 0, maxDur);

  let idx = 0;
  for (let i = 0; i < beats.length; i++) {
    const b = beats[i];
    if (t >= b.tStart && (t < b.tEnd || i === beats.length - 1)) {
      idx = i;
      break;
    }
  }
  const cur = beats[idx];
  const next = idx + 1 < beats.length ? beats[idx + 1] : null;
  let opacity = 0;
  let irisRadius = 1.45;
  let style: SuspenseTransitionStyle = 'none';
  let phase: SuspenseTransitionEval['phase'] = 'none';

  // Opening beat fade-in
  if (idx === 0) {
    const dt = t - cur.tStart;
    if (cur.photography.transitionType === 'fundido_negro' && dt < 0.72) {
      const hold = 0.12;
      const lift = dt <= hold ? 0 : opticalS((dt - hold) / (0.72 - hold));
      opacity = 1 - lift;
      irisRadius = preferHitchcockStyle ? lerp(0.09, 1.45, lift) : 1.45;
      style = preferHitchcockStyle ? 'iris_to_black' : 'fade_to_black';
      phase = dt <= hold ? 'hold' : 'in';
    }
  } else {
    // Incoming transition on non-first beat
    const tr = cur.photography.transitionType;
    const dt = t - cur.tStart;
    if (tr === 'fundido_negro' && dt < 0.48) {
      const hold = 0.07;
      const lift = dt <= hold ? 0 : opticalS((dt - hold) / (0.48 - hold));
      opacity = 1 - lift;
      irisRadius = preferHitchcockStyle ? lerp(0.12, 1.45, lift) : 1.45;
      style = preferHitchcockStyle ? 'iris_to_black' : 'fade_to_black';
      phase = dt <= hold ? 'hold' : 'in';
    } else if (tr === 'encadenado' && dt < 0.28) {
      opacity = 0.36 * (1 - opticalS(dt / 0.28));
      style = 'velvet_dissolve';
      phase = 'in';
    }
  }

  // Outgoing transition into next beat or final beat close
  if (next) {
    const trNext = next.photography.transitionType;
    const rem = cur.tEnd - t;
    if (trNext === 'fundido_negro' && rem >= 0 && rem < 0.48) {
      const hold = 0.07;
      const drop = rem <= hold ? 1 : opticalS(1 - (rem - hold) / (0.48 - hold));
      if (drop > opacity) {
        opacity = drop;
        irisRadius = preferHitchcockStyle ? lerp(1.45, 0.12, drop) : 1.45;
        style = preferHitchcockStyle ? 'iris_to_black' : 'fade_to_black';
        phase = rem <= hold ? 'hold' : 'out';
      }
    } else if (trNext === 'encadenado' && rem >= 0 && rem < 0.28) {
      const dip = 0.36 * opticalS(1 - rem / 0.28);
      if (dip > opacity) {
        opacity = dip;
        style = 'velvet_dissolve';
        phase = 'out';
      }
    }
  } else {
    const rem = maxDur - t;
    if (rem <= 0.85) {
      const hold = 0.18;
      const drop = rem <= hold ? 1 : opticalS(1 - (rem - hold) / (0.85 - hold));
      if (drop >= opacity) {
        opacity = drop;
        irisRadius = preferHitchcockStyle ? lerp(1.45, 0.07, drop) : 1.45;
        style = preferHitchcockStyle ? 'iris_to_black' : 'fade_to_black';
        phase = rem <= hold ? 'hold' : 'out';
      }
    }
  }

  return {
    opacity: clamp(opacity, 0, 1),
    irisRadius: clamp(irisRadius, 0.05, 1.45),
    style: opacity > 0.002 ? style : 'none',
    phase: opacity > 0.002 ? phase : 'none',
  };
}

/**
 * Combines two transition evaluations (e.g., shot-level + intra-shot take-level) cleanly.
 */
export function mergeSuspenseTransitions(
  a: SuspenseTransitionEval,
  b: SuspenseTransitionEval
): SuspenseTransitionEval {
  const opacity = Math.max(a.opacity, b.opacity);
  const irisRadius = Math.min(a.irisRadius, b.irisRadius);
  const dominant = b.opacity > a.opacity ? b : a;
  return {
    opacity,
    irisRadius,
    style: opacity > 0.002 ? dominant.style : 'none',
    phase: opacity > 0.002 ? dominant.phase : 'none',
  };
}
