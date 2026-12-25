import test from 'node:test';
import assert from 'node:assert/strict';
import { analyzeLiteraryBook } from './literaryAnalyzer';
import {
  clampActorOutsideObstacles,
  planObstacleFreePath,
  samplePathPosition,
  SET_OBSTACLES,
} from '../cinema/navigationSolver';
import { evaluateFallingBody, evaluatePendulumSway } from '../cinema/physicsSolver';
import { sampleTerrainHeight } from '../diorama/terrainWorld';
import {
  INTEGRAL_PDF_SHOTS,
  INTEGRAL_PDF_TOTAL_DURATION,
  INTEGRAL_PDF_WORD_COUNT,
  verifyPdfEditionCoverage,
} from '../studio/elGatoNegroPdfEdition';
import { SHOTS, TOTAL_DURATION } from '../studio/productionData';
import { evaluateDirectedTimeline } from '../studio/timeline';
import { estimateNarrationDurationSec } from '../studio/narrationTiming';

const SAMPLE_MULTI_CHAPTER_BOOK = `
Capítulo I: La cabaña en el bosque
El viajero caminaba entre pinos altos por el sendero húmedo del bosque bajo la niebla.
"¿Quién anda ahí en la oscuridad?", preguntó Elena sosteniendo un farol.
"Solo busco refugio de la tormenta", respondió el viajero con calma.

Capítulo II: La calle empedrada y la taberna
Llegaron a la ciudad cuando la lluvia golpeaba los adoquines y el farol iluminaba la taberna.
El posadero cerró la puerta con un hierro pesado mientras el viento silbaba afuera.

Capítulo III: La cueva bajo la colina
Descendieron a la cueva profunda entre rocas húmedas hasta hallar el cofre antiguo.
`;

test('analyzeLiteraryBook preserves 100% narrative line coverage without summarizing', () => {
  const pkg = analyzeLiteraryBook(SAMPLE_MULTI_CHAPTER_BOOK, {
    title: 'La senda del farol',
    author: 'Prueba Literaria',
  });

  assert.equal(pkg.title, 'La senda del farol');
  assert.equal(pkg.coveragePercent, 100);
  assert.equal(pkg.coveredLines, pkg.totalLines);
  assert.equal(pkg.chapterCount, 3);
  assert.ok(pkg.scenes.length >= 3);
  assert.ok(pkg.beats.length >= pkg.scenes.length);
  assert.ok(pkg.estimatedTotalDurationSec > 10);

  // Environment archetypes should match forest, city/tavern, and subterranean cave
  const archetypes = new Set(pkg.scenes.map((s) => s.archetype));
  assert.ok(archetypes.has('exterior_forest'));
  assert.ok(archetypes.has('subterranean_cave'));

  // Indeterminable details should be tracked honestly instead of hallucinated
  assert.ok(pkg.indeterminableNotes.length > 0);
});

test('analyzeLiteraryBook handles books without explicit chapter headings and proportional duration', () => {
  const shortText = 'En la sala vacía ardía el fuego junto al reloj.\nLa lluvia caía sin tregua sobre el jardín.';
  const longText = Array.from({ length: 12 }, (_, i) =>
    `El caminante avanzó por la montaña ${i + 1} escuchando el río bajo el cielo claro.`
  ).join('\n');

  const shortPkg = analyzeLiteraryBook(shortText, { title: 'Corto' });
  const longPkg = analyzeLiteraryBook(longText, { title: 'Largo' });

  assert.equal(shortPkg.coveragePercent, 100);
  assert.equal(longPkg.coveragePercent, 100);
  assert.ok(longPkg.estimatedTotalDurationSec > shortPkg.estimatedTotalDurationSec);
});

test('navigationSolver routes paths cleanly around cellar obstacles without AABB collisions', () => {
  const obstacles = SET_OBSTACLES.cellar;
  const path = planObstacleFreePath([-2.2, -1.8], [2.2, 1.5], obstacles);

  assert.ok(path.length >= 2);
  for (let u = 0; u <= 1.001; u += 0.05) {
    const pos = samplePathPosition(path, Math.min(1, u));
    assert.ok(Number.isFinite(pos.x) && Number.isFinite(pos.z) && Number.isFinite(pos.yaw));
    for (const ob of obstacles) {
      const inside =
        pos.x > ob.minX + 0.02 &&
        pos.x < ob.maxX - 0.02 &&
        pos.z > ob.minZ + 0.02 &&
        pos.z < ob.maxZ - 0.02;
      assert.equal(inside, false, `Path entered obstacle ${ob.id} at (${pos.x}, ${pos.z})`);
    }
  }

  const clamped = clampActorOutsideObstacles(-1.0, -1.7, obstacles, 0.25);
  assert.ok(
    clamped[0] <= -2.08 - 0.24 ||
      clamped[0] >= 0.08 + 0.24 ||
      clamped[1] <= -2.18 - 0.24 ||
      clamped[1] >= -1.35 + 0.24
  );
});

test('physicsSolver evaluates deterministic ballistic drop, bounce decay, floor clamp, and pendulum sway', () => {
  const spec = {
    startPos: [-1.0, 1.4, -1.4] as [number, number, number],
    restPos: [-0.8, 0.08, -0.7] as [number, number, number],
    initialVelocity: [0.3, 0.5, 0.9] as [number, number, number],
    floorY: 0.08,
    restitution: 0.34,
    gravity: 9.81,
  };

  const atZero = evaluateFallingBody(0, spec);
  assert.equal(atZero.y, 1.4);
  assert.equal(atZero.settled, false);

  const midAir = evaluateFallingBody(0.25, spec);
  assert.ok(midAir.y >= spec.floorY);

  const settled = evaluateFallingBody(3.0, spec);
  assert.equal(settled.settled, true);
  assert.equal(settled.y, spec.floorY);
  assert.ok(Math.abs(settled.x - spec.restPos[0]) < 0.02);
  assert.ok(Math.abs(settled.z - spec.restPos[2]) < 0.02);

  const sway = evaluatePendulumSway(1.25, { amplitudeRad: 0.075, freqHz: 0.35, gustStrength: 0.25 });
  assert.ok(Number.isFinite(sway.angleZ) && Math.abs(sway.angleZ) <= 0.2);
});

test('terrainWorld sampleTerrainHeight keeps central staging flat and outer terrain continuous', () => {
  const centerY = sampleTerrainHeight('exterior_forest', 0, 0);
  const edgeY = sampleTerrainHeight('exterior_forest', 12, -10);
  const caveEdge = sampleTerrainHeight('subterranean_cave', -9, 8);

  assert.ok(Number.isFinite(centerY) && Math.abs(centerY) < 0.1);
  assert.ok(Number.isFinite(edgeY) && edgeY > centerY);
  assert.ok(Number.isFinite(caveEdge) && caveEdge > 0);
});

test('elGatoNegroPdfEdition preserves classic 24-shot edition and provides 100% verbatim 42-paragraph PDF edition', () => {
  assert.equal(SHOTS.length, 24);
  assert.equal(TOTAL_DURATION, 305.0);

  const cov = verifyPdfEditionCoverage();
  assert.equal(cov.totalLines, 42);
  assert.equal(cov.coveredLines, 42);
  assert.equal(cov.coveragePercent, 100);
  assert.equal(cov.chapterCount, 12);
  assert.equal(cov.missingLines.length, 0);
  assert.ok(INTEGRAL_PDF_WORD_COUNT > 3500);
  assert.equal(INTEGRAL_PDF_SHOTS.length, 42);

  let prevEnd = 0;
  for (const shot of INTEGRAL_PDF_SHOTS) {
    assert.equal(shot.tStart, prevEnd);
    assert.ok(shot.tEnd > shot.tStart);
    assert.ok(shot.spokenText.trim().length > 20);
    assert.ok(shot.storyBeatRef);
    const minNarrationSec = estimateNarrationDurationSec(shot, { minShotSec: 8.5, leadInSec: 0.25, tailBufferSec: 1.8 });
    assert.ok(
      shot.tEnd - shot.tStart >= minNarrationSec - 0.01,
      `PDF shot ${shot.id} (${(shot.tEnd - shot.tStart).toFixed(2)}s) < narration estimate (${minNarrationSec.toFixed(2)}s)`
    );
    prevEnd = shot.tEnd;
  }
  assert.equal(prevEnd, INTEGRAL_PDF_TOTAL_DURATION);
  assert.ok(INTEGRAL_PDF_TOTAL_DURATION > TOTAL_DURATION * 4);
});

test('evaluateDirectedTimeline routes integral PDF shots across key narrative beats with obstacle avoidance', () => {
  const shotN01 = INTEGRAL_PDF_SHOTS[0];
  const shotN03 = INTEGRAL_PDF_SHOTS[2];
  const shotHang = INTEGRAL_PDF_SHOTS.find((s) => s.storyBeatRef === 's08');
  const shotGallows = INTEGRAL_PDF_SHOTS.find((s) => s.storyBeatRef === 's15');
  const shotCollapse = INTEGRAL_PDF_SHOTS.find((s) => s.storyBeatRef === 's23');

  assert.ok(shotHang && shotGallows && shotCollapse);

  const cellEval = evaluateDirectedTimeline(shotN01.tStart + 1, 'gothic_suspense', 'adulto', {
    shotsList: INTEGRAL_PDF_SHOTS,
    enableObstacleAvoidance: true,
  });
  assert.equal(cellEval.frame.setId, 'cell');
  assert.equal(cellEval.frame.shot.id, 'n01');

  const parlorEval = evaluateDirectedTimeline(shotN03.tStart + 1, 'gothic_suspense', 'adulto', {
    shotsList: INTEGRAL_PDF_SHOTS,
    enableObstacleAvoidance: true,
  });
  assert.equal(parlorEval.frame.setId, 'parlor');
  assert.equal(parlorEval.frame.pluto.visible, true);

  const hangEval = evaluateDirectedTimeline(
    (shotHang.tStart + shotHang.tEnd) / 2,
    'gothic_suspense',
    'adulto',
    { shotsList: INTEGRAL_PDF_SHOTS, enableObstacleAvoidance: true }
  );
  assert.equal(hangEval.frame.setId, 'garden');
  assert.equal(hangEval.frame.props.nooseHangingPluto, true);

  const gallowsEval = evaluateDirectedTimeline(
    shotGallows.tEnd - 0.5,
    'gothic_suspense',
    'adulto',
    { shotsList: INTEGRAL_PDF_SHOTS, enableObstacleAvoidance: true }
  );
  assert.equal(gallowsEval.frame.cat2.visible, true);
  assert.ok((gallowsEval.frame.cat2.gallowsClarity ?? 0) >= 0.8);

  const climaxEval = evaluateDirectedTimeline(
    shotCollapse.tEnd - 1,
    'gothic_suspense',
    'adulto',
    { shotsList: INTEGRAL_PDF_SHOTS, enableObstacleAvoidance: true }
  );
  assert.equal(climaxEval.frame.setId, 'cellar');
  assert.equal(climaxEval.frame.props.wallState, 'collapsed');
  assert.equal(climaxEval.frame.props.corpseErectInsideWall, true);
});
