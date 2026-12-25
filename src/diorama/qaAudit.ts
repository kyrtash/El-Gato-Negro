import { evaluateTimeline } from '../studio/timeline';
import {
  ASSET_LICENSE_REGISTRY,
  shotAt,
  SHOTS,
  TOTAL_DURATION,
  verifyFullLiteraryCoverage,
} from '../studio/productionData';
import { buildAllDirectedBeats } from '../cinema/directorEngine';
import { buildHitchcockDirectedBeats, isHitchcockProfile } from '../cinema/hitchcockDirector';
import { validateMontageSequence } from '../cinema/photographyAndMontage';

export interface QaCheckItem {
  id: string;
  label: string;
  passed: boolean;
  detail: string;
  category: 'Determinismo' | 'Continuidad' | 'Fidelidad' | 'Licencias' | 'Técnico';
}

export interface QaAuditReport {
  timestamp: string;
  overallPassed: boolean;
  totalChecks: number;
  passedChecks: number;
  maxMeasuredSpeed: number;
  outOfBoundsCount: number;
  literaryCoveragePercent: number;
  checks: QaCheckItem[];
}

export function runDeterministicQaAudit(
  profileId = 'gothic_suspense',
  audienceMode: 'adulto' | 'juvenil' | 'infantil' = 'adulto'
): QaAuditReport {
  const checks: QaCheckItem[] = [];

  // 1. Determinism check: repeated evaluateTimeline(t) produces identical output
  const sampleTs = [
    0,
    shotAt('s03', 0.5),
    shotAt('s06', 0.72),
    shotAt('s08', 0.4),
    shotAt('s09', 0.5),
    shotAt('s10', 0.5),
    shotAt('s12', 0.5),
    shotAt('s15', 0.6),
    shotAt('s17', 0.5),
    shotAt('s19', 0.4),
    shotAt('s21', 0.65),
    shotAt('s24', 0.5),
  ];
  let detOk = true;
  for (const t of sampleTs) {
    const a = JSON.stringify(evaluateTimeline(t, profileId, audienceMode));
    const b = JSON.stringify(evaluateTimeline(t, profileId, audienceMode));
    if (a !== b) {
      detOk = false;
      break;
    }
  }
  checks.push({
    id: 'qa_determinism',
    label: 'Reproducibilidad f(t) exacta',
    passed: detOk,
    detail: detOk
      ? `${sampleTs.length} instantes clave congelados producen estado bit-idéntico.`
      : 'Discrepancia detectada entre evaluaciones repetidas de f(t).',
    category: 'Determinismo',
  });

  // 2. Intra-shot mover velocity & slab bounds check (dt = 0.25s)
  const SLAB_HX = 4.6;
  const SLAB_HZ = 3.4;
  const MAX_SPEED = 7.5; // m/s max allowed within a continuous shot
  let maxMeasuredSpeed = 0;
  let outOfBoundsCount = 0;
  let teleportViolations = 0;

  for (const shot of SHOTS) {
    const dt = 0.25;
    let prev = evaluateTimeline(shot.tStart + 0.01, profileId, audienceMode);
    for (let t = shot.tStart + dt; t <= shot.tEnd - 0.01; t += dt) {
      const curr = evaluateTimeline(t, profileId, audienceMode);
      const actorKeys = Object.keys(curr.actors) as (keyof typeof curr.actors)[];
      for (const k of actorKeys) {
        const aPrev = prev.actors[k];
        const aCurr = curr.actors[k];
        if (aCurr.visible) {
          if (Math.abs(aCurr.x) > SLAB_HX || Math.abs(aCurr.z) > SLAB_HZ) {
            outOfBoundsCount++;
          }
          if (aPrev.visible) {
            const dist = Math.hypot(aCurr.x - aPrev.x, aCurr.y - aPrev.y, aCurr.z - aPrev.z);
            const speed = dist / dt;
            if (speed > maxMeasuredSpeed) maxMeasuredSpeed = speed;
            if (speed > MAX_SPEED) teleportViolations++;
          }
        }
      }
      for (const catKey of ['pluto', 'cat2'] as const) {
        const cPrev = prev[catKey];
        const cCurr = curr[catKey];
        if (cCurr.visible) {
          if (Math.abs(cCurr.x) > SLAB_HX || Math.abs(cCurr.z) > SLAB_HZ) {
            outOfBoundsCount++;
          }
          if (cPrev.visible) {
            const dist = Math.hypot(cCurr.x - cPrev.x, cCurr.y - cPrev.y, cCurr.z - cPrev.z);
            const speed = dist / dt;
            if (speed > maxMeasuredSpeed) maxMeasuredSpeed = speed;
            if (speed > MAX_SPEED) teleportViolations++;
          }
        }
      }
      prev = curr;
    }
  }

  checks.push({
    id: 'qa_no_teleports',
    label: 'Ausencia de teletransportaciones intra-plano',
    passed: teleportViolations === 0,
    detail:
      teleportViolations === 0
        ? `Velocidad máxima medida ${maxMeasuredSpeed.toFixed(2)} m/s (límite ${MAX_SPEED} m/s).`
        : `${teleportViolations} saltos bruscos detectados.`,
    category: 'Continuidad',
  });

  checks.push({
    id: 'qa_slab_bounds',
    label: 'Contención de cast en la losa Diorama',
    passed: outOfBoundsCount === 0,
    detail:
      outOfBoundsCount === 0
        ? `Todos los actores y gatos permanecen dentro de ±${SLAB_HX}m × ±${SLAB_HZ}m.`
        : `${outOfBoundsCount} muestras fuera de los bordes de la losa.`,
    category: 'Técnico',
  });

  // 3. Continuity milestones: Pluto eye lost during s06, cat2 gallows evolves, corpse/cat at climax
  const beforeEye = evaluateTimeline(shotAt('s06', 0.15), profileId, audienceMode);
  const afterEye = evaluateTimeline(shotAt('s06', 0.78), profileId, audienceMode);
  const tavernCat = evaluateTimeline(shotAt('s12', 0.5), profileId, audienceMode);
  const gallowsCat = evaluateTimeline(shotAt('s15', 0.85), profileId, audienceMode);
  const finalFrame = evaluateTimeline(shotAt('s24', 0.5), profileId, audienceMode);

  const continuityOk =
    !beforeEye.pluto.missingRightEye &&
    Boolean(afterEye.pluto.missingRightEye) &&
    (tavernCat.cat2.gallowsClarity ?? 0) < 0.35 &&
    (gallowsCat.cat2.gallowsClarity ?? 0) > 0.9 &&
    Boolean(gallowsCat.cat2.missingRightEye) &&
    finalFrame.props.wallState === 'collapsed' &&
    Boolean(finalFrame.cat2.fieryEye) &&
    Boolean(finalFrame.cat2.mouthOpen);

  checks.push({
    id: 'qa_continuity_milestones',
    label: 'Biblia de continuidad (ojos, patíbulo, emparedamiento)',
    passed: continuityOk,
    detail: continuityOk
      ? 'Ojo de Pluto, mancha del patíbulo y revelación del cadáver/gato verificados en f(t).'
      : 'Fallo en la progresión de estados de continuidad.',
    category: 'Continuidad',
  });

  // 4. Literary coverage check (100% of body lines 2..186)
  const coverage = verifyFullLiteraryCoverage(SHOTS);
  checks.push({
    id: 'qa_literary_coverage',
    label: 'Cobertura integral de El gato negro',
    passed: coverage.missingLines.length === 0 && coverage.chapterCount === 12,
    detail: `${coverage.coveredLines}/${coverage.totalLines} líneas cubiertas (${coverage.coveragePercent}%) en ${coverage.chapterCount} capítulos y ${SHOTS.length} planos (${TOTAL_DURATION}s).`,
    category: 'Fidelidad',
  });

  // 5. Asset license compliance check
  const licensesOk = ASSET_LICENSE_REGISTRY.every(
    (a) => a.verified && (a.license === 'MIT' || a.license === 'CC0' || a.license === 'Procedural')
  );
  checks.push({
    id: 'qa_licenses',
    label: 'Licencias y trazabilidad de activos (CC0 / MIT / Procedural)',
    passed: licensesOk,
    detail: `${ASSET_LICENSE_REGISTRY.length} registros verificados; cero activos NC, ND o sin licencia.`,
    category: 'Licencias',
  });

  // 6. Cinematographic montage, 180-degree axis lock & anti-chest framing check
  const directedBeats = isHitchcockProfile(profileId)
    ? buildHitchcockDirectedBeats(SHOTS, 'auto', 'auto')
    : buildAllDirectedBeats('auto');
  const montageCheck = validateMontageSequence(directedBeats, (sampleT) =>
    evaluateTimeline(sampleT, profileId, audienceMode)
  );
  checks.push({
    id: 'qa_director_montage',
    label: 'Montaje cinematográfico, encuadre ocular y regla de 180°',
    passed: montageCheck.valid,
    detail: montageCheck.summary,
    category: 'Continuidad',
  });

  const passedChecks = checks.filter((c) => c.passed).length;
  return {
    timestamp: new Date().toISOString(),
    overallPassed: passedChecks === checks.length,
    totalChecks: checks.length,
    passedChecks,
    maxMeasuredSpeed: Number(maxMeasuredSpeed.toFixed(2)),
    outOfBoundsCount,
    literaryCoveragePercent: coverage.coveragePercent,
    checks,
  };
}
