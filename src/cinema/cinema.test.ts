import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  buildAllDirectedBeats,
  evaluateDirectedBeatSnapshot,
  applyAiDirectorPlanToBeats,
} from './directorEngine';
import {
  evaluateCameraDirective,
  resolveShotFraming,
  resolveSubjectAnchor,
  validateCameraDirective,
} from './cameraRig';
import { recomposeFrameForVertical } from './verticalRecomposition';
import {
  computeSubtitleLayout,
  isVertical916Output,
  resolveVerticalSubtitleCue,
  VERTICAL_SUBTITLE_SAFE_MAX_NDC_Y,
} from './subtitles';
import { analyzeLiteraryBook } from '../factory/literaryAnalyzer';
import { evaluateBookPackageTimeline } from '../factory/worldGenerator';
import {
  ALL_ACTOR_EMOTIONS,
  ActorPerformanceEngine,
  computeGazeHeadOffset,
  MIXAMO_BONE_RETARGET_MAP,
} from './actorPerformance';
import {
  evaluateDialogueSpeechSync,
  evaluateFiveStageChoreography,
  evaluateListenerReaction,
  segmentDialogueClauses,
} from './dialogueAndChoreography';
import {
  PHOTOGRAPHY_PROFILES,
  resolvePhotographyDirective,
  validateMontageSequence,
} from './photographyAndMontage';
import {
  evaluateProofSequenceFrame,
  PROOF_BEATS,
  PROOF_SEQUENCE_DURATION,
} from './proofSequence';
import { evaluateDirectedTimeline, evaluateTimeline } from '../studio/timeline';
import {
  buildHitchcockDirectedBeats,
  computeHitchcockStageLighting,
  HITCHCOCK_PROFILE_ID,
  resolveHitchcockMacguffin,
} from './hitchcockDirector';
import { runDeterministicQaAudit } from '../diorama/qaAudit';
import { SHOTS, TOTAL_DURATION, shotAt } from '../studio/productionData';
import { INTEGRAL_PDF_SHOTS } from '../studio/elGatoNegroPdfEdition';
import {
  evaluateShotTransition,
  resolveShotBoundaryTransition,
} from './suspenseTransitions';
import { buildPerson } from '../diorama/peopleModelStreet';
import { HORROR_RECOIL, KNEEL_COLLAPSE, runPose, STAND, walkPose } from '../diorama/poses';
import {
  computeActorArmJointWorldPos,
  computeLowestFootOrKneeContactY,
  evaluateParlorMistreatmentAction,
  groundPoseToFloor,
  sampleObstacleFreeWalk,
  solveTwoBoneArmIk,
} from './locomotionAndIk';
import { SET_OBSTACLES } from './navigationSolver';
import type {
  CameraDirective,
  ChoreographyStage,
  CinemaMovementType,
  CinemaShotType,
  DirectedBeat,
  PhotographyProfileId,
} from './types';

function makeTestPersonRig(variant: 'classic' | 'reconstructed' = 'reconstructed') {
  const mat = new THREE.MeshStandardMaterial({ color: 0x998877 });
  const rig = buildPerson({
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
    skirt: false,
    topStyle: 'coat',
    hairStyle: 'parted',
    variant,
  });
  return { rig, dispose: () => mat.dispose() };
}

test('AI Director beats cover all 24 shots contiguously with 4 coordinated departments', () => {
  const beats = buildAllDirectedBeats('auto');
  assert.ok(beats.length >= SHOTS.length, `Expected >=24 directed beats, got ${beats.length}`);
  assert.equal(beats[0].tStart, 0);
  assert.equal(beats[beats.length - 1].tEnd, TOTAL_DURATION);

  const coveredShots = new Set(beats.map((b) => b.parentShotId));
  assert.equal(coveredShots.size, SHOTS.length);

  for (let i = 1; i < beats.length; i++) {
    assert.ok(
      Math.abs(beats[i].tStart - beats[i - 1].tEnd) < 0.01,
      `Discontinuity between ${beats[i - 1].id} (${beats[i - 1].tEnd}) and ${beats[i].id} (${beats[i].tStart})`
    );
  }

  const midFrame = evaluateTimeline(beats[4].tStart + 1.0, 'gothic_suspense', 'adulto');
  const snap = evaluateDirectedBeatSnapshot(beats, midFrame.t, midFrame, 'director');
  assert.ok(snap.beat.camera.shotType);
  assert.ok(snap.beat.scene.beatTitle.length > 0);
  assert.ok(snap.beat.photography.cutMotivation.length > 0);
  assert.ok(Object.keys(snap.beat.actors).length >= 1);
  assert.equal(snap.cameraModeLabel, 'Cámara Director IA');
});

test('applyAiDirectorPlanToBeats replaces only the targeted shot beats without breaking timeline continuity', () => {
  const base = buildAllDirectedBeats('auto');
  const updated = applyAiDirectorPlanToBeats(
    's04',
    {
      sceneSummary: 'Tensión doméstica renovada',
      photographyProfile: 'horror',
      beats: [
        {
          shotType: 'OTS',
          movement: 'dolly_in',
          subject: 'wife',
          secondarySubject: 'narrator',
          durationFraction: 0.5,
          speakerEmotion: 'miedo',
          listenerEmotion: 'tension',
          gestureKind: 'plead',
          cutMotivation: 'Subrayar advertencia sobre el hombro',
        },
        {
          shotType: 'contraplano',
          movement: 'rack_focus',
          subject: 'narrator',
          secondarySubject: 'wife',
          durationFraction: 0.5,
          speakerEmotion: 'desconfianza',
          listenerEmotion: 'miedo',
          gestureKind: 'conversational',
          cutMotivation: 'Contraplano hacia la reacción incrédula',
        },
      ],
    },
    base
  );
  assert.equal(updated[0].tStart, 0);
  assert.equal(updated[updated.length - 1].tEnd, TOTAL_DURATION);
  const s04Beats = updated.filter((b) => b.parentShotId === 's04');
  assert.equal(s04Beats.length, 2);
  assert.equal(s04Beats[0].photography.profile, 'horror');
});

test('resolveShotFraming & validateCameraDirective cover all 14 shot types and ban chest-locked closeups', () => {
  const frame = evaluateProofSequenceFrame(5.0, 'directed_after').frame;
  const allShotTypes: CinemaShotType[] = [
    'GPG',
    'PG',
    'PE',
    'PA',
    'PM',
    'PP',
    'PPP',
    'OTS',
    'contraplano',
    'POV',
    'PD',
    'picado',
    'contrapicado',
    'reaccion',
  ];

  for (const shotType of allShotTypes) {
    const dir: CameraDirective = {
      shotType,
      movement: 'dolly_in',
      subject: shotType === 'PD' ? 'prop_bottle' : 'narrator',
      secondarySubject: 'wife',
      axisSide: 1,
      lensMm: 50,
      fovStart: 24,
      fovEnd: 21,
      ease: 'power2.inOut',
      durationSec: 2.5,
      intensity: 0.8,
      focusSubject: 'narrator',
    };
    const framing = resolveShotFraming(dir, frame);
    const sample = evaluateCameraDirective(dir, 0.5, 5.0, frame);
    const check = validateCameraDirective(dir, sample);
    assert.equal(check.valid, true, `Shot type ${shotType} failed validation: ${check.reason}`);

    if (shotType === 'PP' || shotType === 'PPP' || shotType === 'PM' || shotType === 'OTS' || shotType === 'contraplano') {
      assert.ok(
        framing.startTarget[1] >= 1.35,
        `Shot ${shotType} targeted Y=${framing.startTarget[1].toFixed(2)} (too close to chest level)`
      );
    }
  }

  // Explicitly verify validator rejects chest-centered PP
  const chestBadSample = {
    position: [0, 1.12, 2.0] as [number, number, number],
    target: [0, 1.12, 0] as [number, number, number],
    fov: 24,
    roll: 0,
    focusDistance: 2.0,
    aimHeightBand: 'waist_to_head' as const,
  };
  const rejected = validateCameraDirective(
    {
      shotType: 'PP',
      movement: 'dolly_in',
      subject: 'narrator',
      axisSide: 1,
      lensMm: 50,
      fovStart: 24,
      fovEnd: 22,
      ease: 'power2.inOut',
      durationSec: 2,
      intensity: 0.8,
      focusSubject: 'narrator',
    },
    chestBadSample
  );
  assert.equal(rejected.valid, false);
});

test('evaluateCameraDirective executes all 15 movements including Dolly Zoom FOV compensation & Rack Focus', () => {
  const frame = evaluateProofSequenceFrame(14.0, 'directed_after').frame;
  const allMovements: CinemaMovementType[] = [
    'dolly_in',
    'dolly_out',
    'tracking',
    'truck_left',
    'truck_right',
    'crane_up',
    'crane_down',
    'pan',
    'tilt',
    'arc',
    'whip_pan',
    'rack_focus',
    'dolly_zoom',
    'handheld',
    'shake',
  ];

  for (const movement of allMovements) {
    const dir: CameraDirective = {
      shotType: movement === 'rack_focus' ? 'PP' : 'PM',
      movement,
      subject: 'narrator',
      secondarySubject: 'wife',
      axisSide: 1,
      lensMm: 50,
      fovStart: 22,
      fovEnd: 26,
      ease: 'power2.inOut',
      durationSec: 3.0,
      intensity: 0.9,
      focusSubject: 'narrator',
      rackToSubject: 'pluto',
    };
    const s0 = evaluateCameraDirective(dir, 0.0, 14.0, frame);
    const s1 = evaluateCameraDirective(dir, 0.95, 16.8, frame);
    assert.ok(Number.isFinite(s0.focusDistance) && s0.focusDistance > 0);
    assert.ok(Number.isFinite(s1.fov) && s1.fov >= 14 && s1.fov <= 54);

    if (movement === 'dolly_zoom') {
      const dist0 = Math.hypot(
        s0.position[0] - s0.target[0],
        s0.position[1] - s0.target[1],
        s0.position[2] - s0.target[2]
      );
      const dist1 = Math.hypot(
        s1.position[0] - s1.target[0],
        s1.position[1] - s1.target[1],
        s1.position[2] - s1.target[2]
      );
      assert.ok(dist1 > dist0 + 0.2, 'Dolly Zoom pulls back while adjusting FOV');
      assert.ok(s1.fov < s0.fov - 1.5, 'Dolly Zoom compensates FOV inversely to preserve subject scale');
    }

    if (movement === 'rack_focus') {
      assert.notEqual(
        Number(s0.focusDistance.toFixed(2)),
        Number(s1.focusDistance.toFixed(2)),
        'Rack focus must shift focusDistance between narrator and pluto'
      );
    }
  }
});

test('ActorPerformanceEngine reports honest procedural rig capabilities and drives 9 emotions via AnimationMixer', () => {
  const { rig, dispose } = makeTestPersonRig('reconstructed');
  try {
    const engine = new ActorPerformanceEngine('narrator', rig);
    const caps = engine.capabilities;
    assert.equal(caps.hasArticulatedJaw, true);
    assert.equal(caps.hasArticulatedBrows, true);
    assert.equal(caps.hasSkeleton, false);
    assert.equal(caps.hasMorphTargets, false);
    assert.equal(caps.supportsMixamoRetarget, false);
    assert.ok(caps.partCount >= 75, `Expected >=75 mesh parts, got ${caps.partCount}`);
    assert.equal(caps.availableClips.length, 9);
    assert.ok(Object.keys(MIXAMO_BONE_RETARGET_MAP).length >= 10);

    const speech = evaluateDialogueSpeechSync(
      '¡Basta ya de supersticiones! Siento hervir la sangre.',
      0.35,
      { roleInBeat: 'speaker', speechActive: true, emotion: 'ira', emotionIntensity: 0.9 },
      6.2
    );
    assert.equal(speech.isSpeaking, true);
    assert.ok(speech.jawOpenRad > 0.02);

    const jawReadings: number[] = [];
    for (const emotion of ALL_ACTOR_EMOTIONS) {
      const pose = engine.evaluateAt({
        t: 6.2,
        beatU: 0.5,
        basePose: STAND,
        behavior: {
          emotion,
          emotionIntensity: 0.9,
          roleInBeat: 'speaker',
          gestureKind: 'conversational',
          speechActive: true,
        },
        actorPos: [-0.45, 0, 0.25],
        actorYaw: 0.8,
        gazeTargetPos: [0.92, 1.54, -0.32],
        speechSample: speech,
      });
      assert.ok(pose.head && pose.torso && pose.jaw && pose.browL && pose.browR);
      jawReadings.push(pose.jaw[0]);
      engine.applyPose(pose);
    }
    assert.ok(jawReadings.every((j) => j > 0), 'Articulated jaw rotates cleanly during dialogue');

    const gaze = computeGazeHeadOffset([0, 0, 0], 0, [1.0, 1.54, 1.0]);
    assert.ok(Math.abs(gaze.yawOffset) > 0.1);
  } finally {
    dispose();
  }
});

test('dialogue clause segmentation, listener reactions, and 5-stage choreography evaluate deterministically', () => {
  const clauses = segmentDialogueClauses('Primera frase breve. ¡Segunda con fuerza! ¿Y duda final...');
  assert.ok(clauses.length >= 3);
  assert.equal(clauses[clauses.length - 1].endU, 1);

  const listener = evaluateListenerReaction(
    'miedo',
    0.9,
    {
      activeClauseIndex: 0,
      activeClauseText: '¡Alerta!',
      isSpeaking: true,
      isPausing: false,
      jawOpenRad: 0.14,
      gesturePulse: 0.85,
      headNodRad: 0.04,
      browLiftRad: 0.06,
    },
    3.4
  );
  assert.ok(listener.torsoLean < 0 && listener.shoulderGuard > 0);

  const stages: ChoreographyStage[] = ['preparacion', 'ejecucion', 'impacto', 'reaccion', 'consecuencia'];
  const stageCurves = stages.map((st, idx) =>
    evaluateFiveStageChoreography((idx + 0.5) / stages.length, st)
  );
  assert.ok(stageCurves[0].coilFactor > 0.05);
  assert.ok(stageCurves[1].strikeFactor > 0.1);
  assert.ok(stageCurves[2].impactShock > 0.5);
  assert.ok(stageCurves[3].recoilFactor > 0.4);
  assert.ok(stageCurves[4].settleFactor > 0.5);
});

test('7 photography profiles and montage continuity validator enforce 180-degree rule and anti-repetition', () => {
  const profileKeys = Object.keys(PHOTOGRAPHY_PROFILES) as PhotographyProfileId[];
  assert.equal(profileKeys.length, 7);
  for (const id of profileKeys) {
    const d = resolvePhotographyDirective(id, 'warm_hearth', 'Prueba');
    assert.equal(d.profile, id);
    assert.equal(d.dofEnabled, true);
  }

  // Real sequences must pass montage continuity audit
  const proofRes = validateMontageSequence(
    PROOF_BEATS,
    (t) => evaluateProofSequenceFrame(t, 'directed_after').frame
  );
  assert.equal(proofRes.valid, true, proofRes.summary);
  assert.ok(proofRes.distinctShotTypes >= 6);
  assert.ok(proofRes.distinctMovements >= 6);

  const fullRes = validateMontageSequence(
    buildAllDirectedBeats('auto'),
    (t) => evaluateTimeline(t, 'gothic_suspense', 'adulto')
  );
  assert.equal(fullRes.valid, true, fullRes.summary);

  // Synthetic broken sequence with unbridged 180° flip + 3x repetition must fail
  const baseBeat = PROOF_BEATS[0];
  const badBeats: DirectedBeat[] = [
    { ...baseBeat, id: 'bad1', camera: { ...baseBeat.camera, shotType: 'PM', movement: 'dolly_in', axisSide: 1 } },
    { ...baseBeat, id: 'bad2', camera: { ...baseBeat.camera, shotType: 'PM', movement: 'dolly_in', axisSide: 1 } },
    { ...baseBeat, id: 'bad3', camera: { ...baseBeat.camera, shotType: 'PM', movement: 'dolly_in', axisSide: -1 } },
  ];
  const badRes = validateMontageSequence(badBeats, (t) => evaluateProofSequenceFrame(t, 'directed_after').frame);
  assert.equal(badRes.valid, false);
  assert.equal(badRes.repetitionViolations.length, 1);
  assert.equal(badRes.axisJumpViolations.length, 1);
});

test('30s Proof Sequence covers all 9 mandatory dramatic beats and diverges clearly from Before chest-orbit baseline', () => {
  assert.equal(PROOF_SEQUENCE_DURATION, 30.0);
  assert.equal(PROOF_BEATS[0].tStart, 0);
  assert.equal(PROOF_BEATS[PROOF_BEATS.length - 1].tEnd, 30.0);

  const shotSet = new Set(PROOF_BEATS.map((b) => b.camera.shotType));
  const moveSet = new Set(PROOF_BEATS.map((b) => b.camera.movement));
  for (const reqShot of ['PG', 'PA', 'OTS', 'contraplano', 'PP', 'reaccion', 'contrapicado', 'PD'] as CinemaShotType[]) {
    assert.ok(shotSet.has(reqShot), `Proof sequence missing shotType ${reqShot}`);
  }
  for (const reqMove of ['dolly_in', 'dolly_zoom', 'rack_focus', 'crane_up'] as CinemaMovementType[]) {
    assert.ok(moveSet.has(reqMove), `Proof sequence missing movement ${reqMove}`);
  }

  const sampleT = 15.2; // Beat 5: PP Narrator + Dolly Zoom
  const beforeA = evaluateDirectedTimeline(sampleT, 'gothic_suspense', 'adulto', { sequenceMode: 'proof_before' });
  const afterA = evaluateDirectedTimeline(sampleT, 'gothic_suspense', 'adulto', { sequenceMode: 'demo_30s' });
  const afterB = evaluateDirectedTimeline(sampleT, 'gothic_suspense', 'adulto', { sequenceMode: 'demo_30s' });

  assert.deepEqual(afterA, afterB);
  // Before mode locks near chest height Y=1.12; After mode targets eye-line >=1.48
  assert.ok(beforeA.frame.cameraTarget[1] < 1.2, 'Classic baseline aims at chest height');
  assert.ok(afterA.frame.cameraTarget[1] > 1.45, 'Directed closeup aims at eye line');
  assert.notEqual(beforeA.frame.fov, afterA.frame.fov);
});

test('Alfred Hitchcock directs all 24 classic shots with pure cinema, Vertigo dolly zoom, focus pulls, MacGuffin lighting, and QA pass', () => {
  const hitchBeats = buildHitchcockDirectedBeats(SHOTS, 'auto', 'auto');
  assert.ok(hitchBeats.length >= 24, `Expected >=24 Hitchcock beats, got ${hitchBeats.length}`);
  assert.equal(hitchBeats[0].tStart, 0);
  assert.equal(hitchBeats[hitchBeats.length - 1].tEnd, TOTAL_DURATION);

  for (let i = 1; i < hitchBeats.length; i++) {
    assert.ok(
      Math.abs(hitchBeats[i].tStart - hitchBeats[i - 1].tEnd) < 0.01,
      `Hitchcock timeline gap between ${hitchBeats[i - 1].id} and ${hitchBeats[i].id}`
    );
  }

  const coveredShots = new Set(hitchBeats.map((b) => b.parentShotId));
  assert.equal(coveredShots.size, SHOTS.length);

  const shotTypes = new Set(hitchBeats.map((b) => b.camera.shotType));
  const movements = new Set(hitchBeats.map((b) => b.camera.movement));
  for (const st of ['picado', 'contrapicado', 'POV', 'OTS', 'PD'] as CinemaShotType[]) {
    assert.ok(shotTypes.has(st), `Hitchcock sequence missing shotType ${st}`);
  }
  for (const mv of ['dolly_zoom', 'rack_focus', 'crane_up', 'crane_down', 'whip_pan'] as CinemaMovementType[]) {
    assert.ok(movements.has(mv), `Hitchcock sequence missing movement ${mv}`);
  }

  const montageAudit = validateMontageSequence(hitchBeats, (sampleT) =>
    evaluateTimeline(sampleT, HITCHCOCK_PROFILE_ID, 'adulto')
  );
  assert.equal(montageAudit.valid, true, montageAudit.summary);
  assert.equal(montageAudit.antiChestViolations.length, 0);
  assert.equal(montageAudit.repetitionViolations.length, 0);
  assert.equal(montageAudit.axisJumpViolations.length, 0);

  // Focus mode override updates focusSubject & chiaroscuro stage spotlight target
  const s06Mid = shotAt('s06', 0.5);
  const resMacguffin = evaluateDirectedTimeline(s06Mid, HITCHCOCK_PROFILE_ID, 'adulto', {
    hitchcockFocusMode: 'macguffin',
    cameraMode: 'director',
  });
  const resFeline = evaluateDirectedTimeline(s06Mid, HITCHCOCK_PROFILE_ID, 'adulto', {
    hitchcockFocusMode: 'feline',
    cameraMode: 'director',
  });
  assert.equal(resMacguffin.directed.cameraModeLabel, 'Dir. Alfred Hitchcock (Cámara)');
  assert.equal(resolveHitchcockMacguffin(resMacguffin.frame.shot), 'prop_knife');
  assert.equal(resMacguffin.beat.camera.focusSubject, 'prop_knife');
  assert.equal(resFeline.beat.camera.focusSubject, 'pluto');

  const spotPlan = computeHitchcockStageLighting(resMacguffin.frame, resMacguffin.beat);
  assert.ok(spotPlan.spotIntensity >= 3.0);
  assert.ok(spotPlan.spotPosition[1] >= 2.1);
  assert.ok(spotPlan.fillMul <= 0.45);
  assert.ok(spotPlan.rimMul >= 1.5);

  for (const b of hitchBeats) {
    const mid = (b.tStart + b.tEnd) * 0.5;
    const ev = evaluateDirectedTimeline(mid, HITCHCOCK_PROFILE_ID, 'adulto', { cameraMode: 'director' });
    for (const v of [...ev.frame.cameraPos, ...ev.frame.cameraTarget]) {
      assert.ok(Number.isFinite(v), `Non-finite camera coordinate in ${b.id}`);
    }
  }

  const qa = runDeterministicQaAudit(HITCHCOCK_PROFILE_ID, 'adulto');
  assert.equal(qa.overallPassed, true, JSON.stringify(qa.checks.filter((c) => !c.passed)));
});

test('Golden Age suspense fade-to-black and iris transitions fire at act/set changes while preserving sharp shock cuts', () => {
  // 1. Opening fades in smoothly from silver-nitrate black with iris on noir/cell set
  const openHold = evaluateShotTransition(0.05, SHOTS, false);
  assert.equal(openHold.opacity, 1);
  assert.equal(openHold.style, 'iris_to_black');
  assert.equal(openHold.phase, 'hold');

  const midS01 = evaluateShotTransition(shotAt('s01', 0.5), SHOTS, false);
  assert.equal(midS01.opacity, 0);
  assert.equal(midS01.style, 'none');

  // 2. Act/location shift s06 -> s07 (fundido_negro) fades OUT before cut and IN after cut
  const s06 = SHOTS.find((s) => s.id === 's06')!;
  const s07 = SHOTS.find((s) => s.id === 's07')!;
  const outFade = evaluateShotTransition(s06.tEnd - 0.18, SHOTS, true);
  assert.ok(outFade.opacity > 0.45 && outFade.opacity < 1.0, `Expected smooth fade-out, got ${outFade.opacity}`);
  assert.equal(outFade.style, 'iris_to_black');
  assert.equal(outFade.phase, 'out');
  assert.ok(outFade.irisRadius < 1.35);

  const holdAtCut = evaluateShotTransition(s07.tStart + 0.02, SHOTS, true);
  assert.equal(holdAtCut.opacity, 1);
  assert.equal(holdAtCut.phase, 'hold');

  // 3. Shock/sound cuts (s08 -> s09 "¡Fuego!", s21 -> s22 tomb shriek) stay razor-sharp
  const s08 = SHOTS.find((s) => s.id === 's08')!;
  const s09 = SHOTS.find((s) => s.id === 's09')!;
  assert.equal(resolveShotBoundaryTransition(s08, s09, true).kind, 'corte_sonoro');
  assert.equal(evaluateShotTransition(s08.tEnd - 0.05, SHOTS, true).opacity, 0);
  assert.equal(evaluateShotTransition(s09.tStart + 0.02, SHOTS, true).opacity, 0);

  // 4. Finale closes with full iris-to-black
  const finaleEnd = evaluateShotTransition(TOTAL_DURATION, SHOTS, true);
  assert.equal(finaleEnd.opacity, 1);
  assert.equal(finaleEnd.style, 'iris_to_black');
  assert.ok(finaleEnd.irisRadius <= 0.1);

  // 5. Integral PDF edition avoids full blackouts between paragraphs inside the same scene beat
  const sameBeatA = INTEGRAL_PDF_SHOTS.find((s) => s.id === 'n03')!;
  const sameBeatB = INTEGRAL_PDF_SHOTS.find((s) => s.id === 'n04')!;
  assert.equal(sameBeatA.storyBeatRef, sameBeatB.storyBeatRef);
  assert.equal(sameBeatB.transitionIn, 'encadenado');
  const velvetEval = evaluateShotTransition(sameBeatA.tEnd - 0.02, INTEGRAL_PDF_SHOTS, false);
  assert.equal(velvetEval.style, 'velvet_dissolve');
  assert.ok(velvetEval.opacity > 0.25 && velvetEval.opacity <= 0.45);

  // 6. Directed timeline wires fadeStyle & fadeIrisRadius for Hitchcock, classic & 30s demo
  const directedFade = evaluateDirectedTimeline(s06.tEnd - 0.18, HITCHCOCK_PROFILE_ID, 'adulto');
  assert.equal(directedFade.frame.fadeStyle, 'iris_to_black');
  assert.ok(directedFade.frame.fadeOpacity > 0.4);
  const demoOpen = evaluateDirectedTimeline(0.05, 'gothic_suspense', 'adulto', { sequenceMode: 'demo_30s' });
  assert.equal(demoOpen.frame.fadeOpacity, 1);
});

test('vertical 9:16 recomposition re-blocks wide chapters and keeps intended subjects inside 9:16 frustum across all 24 shots and 30s demo', () => {
  // 1. Wide sets (fire escape s09, cellar climax s24) compress horizontal X-spread cleanly while preserving Z clearance
  const s09Wide = evaluateTimeline(shotAt('s09', 0.55), 'gothic_suspense', 'adulto', SHOTS, false, '16:9');
  const s09Vert = evaluateTimeline(shotAt('s09', 0.55), 'gothic_suspense', 'adulto', SHOTS, false, '9:16');
  const xSpan = (f: typeof s09Wide) => {
    const xs = [f.actors.narrator.x, f.actors.wife.x, f.actors.servant.x];
    return Math.max(...xs) - Math.min(...xs);
  };
  assert.ok(xSpan(s09Vert) < xSpan(s09Wide), 's09 fire escape should compress X-spread in 9:16');
  assert.ok(s09Vert.actors.narrator.z >= 0.58 && s09Vert.actors.wife.z >= 0.58 && s09Vert.actors.servant.z >= 0.58);

  const s24Wide = evaluateTimeline(shotAt('s24', 0.8), 'gothic_suspense', 'adulto', SHOTS, false, '16:9');
  const s24Vert = evaluateTimeline(shotAt('s24', 0.8), 'gothic_suspense', 'adulto', SHOTS, false, '9:16');
  const s24SpanWide = Math.max(s24Wide.actors.officer1.x, s24Wide.actors.officer2.x) - Math.min(s24Wide.actors.officer1.x, s24Wide.actors.officer2.x);
  const s24SpanVert = Math.max(s24Vert.actors.officer1.x, s24Vert.actors.officer2.x) - Math.min(s24Vert.actors.officer1.x, s24Vert.actors.officer2.x);
  assert.ok(s24SpanVert < s24SpanWide, 's24 officers should tighten toward chimney corridor in 9:16');
  assert.deepEqual(recomposeFrameForVertical(s24Wide).cat2.visible, s24Wide.cat2.visible);

  const cam = new THREE.PerspectiveCamera(35, 9 / 16, 0.1, 120);
  const vec = new THREE.Vector3();

  const assertSubjectsInsideVerticalFrustum = (
    label: string,
    ev: ReturnType<typeof evaluateDirectedTimeline>
  ) => {
    const dir = ev.beat.camera;
    const sample = {
      position: ev.frame.cameraPos,
      target: ev.frame.cameraTarget,
      fov: ev.frame.fov,
      roll: ev.frame.cameraRoll,
      focusDistance: 3.0,
      aimHeightBand: 'eyes' as const,
    };
    const check = validateCameraDirective(dir, sample, ev.frame);
    assert.equal(check.valid, true, `${label} failed eye-line check in 9:16: ${check.reason}`);

    cam.fov = ev.frame.fov;
    cam.aspect = 9 / 16;
    cam.position.set(...ev.frame.cameraPos);
    cam.up.set(0, 1, 0);
    cam.lookAt(...ev.frame.cameraTarget);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();

    const subjectsToCheck =
      dir.shotType === 'POV'
        ? [dir.focusSubject ?? dir.secondarySubject ?? dir.subject]
        : [dir.subject];
    if (
      dir.secondarySubject &&
      (dir.shotType === 'PA' || dir.shotType === 'PM' || dir.shotType === 'OTS' || dir.shotType === 'contraplano')
    ) {
      subjectsToCheck.push(dir.secondarySubject);
    }

    for (const key of subjectsToCheck) {
      const anc = resolveSubjectAnchor(key, ev.frame);
      vec.set(anc.position[0], anc.eyeY, anc.position[2]).project(cam);
      assert.ok(vec.z <= 1.0, `${label} subject ${key} fell behind 9:16 camera`);
      assert.ok(
        Math.abs(vec.x) <= 0.88,
        `${label} subject ${key} clipped horizontally in 9:16 (ndcX=${vec.x.toFixed(2)})`
      );
    }
  };

  // 2. Verify all 24 shots in Gothic & Hitchcock modes in 9:16
  for (const profile of ['gothic_suspense', HITCHCOCK_PROFILE_ID] as const) {
    for (const s of SHOTS) {
      const ev = evaluateDirectedTimeline(shotAt(s.id, 0.5), profile, 'adulto', {
        aspectRatio: '9:16',
        cameraMode: 'director',
      });
      assertSubjectsInsideVerticalFrustum(`${profile}:${s.id}`, ev);
    }
  }

  // 3. Verify all 10 beats of 30s Demo in 9:16
  for (const beat of PROOF_BEATS) {
    const mid = (beat.tStart + beat.tEnd) * 0.5;
    const ev = evaluateDirectedTimeline(mid, 'gothic_suspense', 'adulto', {
      sequenceMode: 'demo_30s',
      aspectRatio: '9:16',
      cameraMode: 'director',
    });
    assertSubjectsInsideVerticalFrustum(`demo30:${beat.id}`, ev);
  }
});

test('vertical 9:16 camera maintains smooth monotonic FOV and zero zoom-in/zoom-out pumping inside every beat', () => {
  const verifyBeatSmoothness = (
    label: string,
    beat: DirectedBeat,
    evalAt: (t: number) => ReturnType<typeof evaluateDirectedTimeline>
  ) => {
    const samples: Array<{
      fov: number;
      dist: number;
      pos: [number, number, number];
      target: [number, number, number];
    }> = [];
    for (let i = 0; i <= 9; i++) {
      const u = 0.05 + i * 0.1;
      const t = beat.tStart + (beat.tEnd - beat.tStart) * u;
      const ev = evalAt(t);
      const d = Math.hypot(
        ev.frame.cameraPos[0] - ev.frame.cameraTarget[0],
        ev.frame.cameraPos[1] - ev.frame.cameraTarget[1],
        ev.frame.cameraPos[2] - ev.frame.cameraTarget[2]
      );
      samples.push({ fov: ev.frame.fov, dist: d, pos: ev.frame.cameraPos, target: ev.frame.cameraTarget });
    }

    const posTravel = Math.hypot(
      samples[samples.length - 1].pos[0] - samples[0].pos[0],
      samples[samples.length - 1].pos[1] - samples[0].pos[1],
      samples[samples.length - 1].pos[2] - samples[0].pos[2]
    );
    const tgtTravel = Math.hypot(
      samples[samples.length - 1].target[0] - samples[0].target[0],
      samples[samples.length - 1].target[1] - samples[0].target[1],
      samples[samples.length - 1].target[2] - samples[0].target[2]
    );
    const fovSpan = Math.abs(samples[samples.length - 1].fov - samples[0].fov);
    assert.ok(
      posTravel + tgtTravel >= 0.18 || fovSpan >= 1.2,
      `${label} felt static in 9:16 (posTravel=${posTravel.toFixed(2)}, tgtTravel=${tgtTravel.toFixed(2)}, fovSpan=${fovSpan.toFixed(2)})`
    );

    let fovSign = 0;
    let distSign = 0;
    const checkDistMonotonic =
      beat.camera.movement === 'dolly_in' ||
      beat.camera.movement === 'dolly_out' ||
      beat.camera.movement === 'dolly_zoom';

    for (let i = 1; i < samples.length; i++) {
      const dfov = samples[i].fov - samples[i - 1].fov;
      const maxStepFov = beat.camera.movement === 'dolly_zoom' ? 4.0 : 2.2;
      assert.ok(
        Math.abs(dfov) <= maxStepFov,
        `${label} discontinuous FOV jump Δ=${dfov.toFixed(2)}° at step ${i}`
      );
      if (Math.abs(dfov) > 0.03) {
        const s = Math.sign(dfov);
        if (fovSign === 0) fovSign = s;
        else {
          assert.equal(s, fovSign, `${label} FOV reversed direction mid-beat (zoom pump Δ=${dfov.toFixed(2)})`);
        }
      }

      const ddist = samples[i].dist - samples[i - 1].dist;
      const stepPos = Math.hypot(
        samples[i].pos[0] - samples[i - 1].pos[0],
        samples[i].pos[1] - samples[i - 1].pos[1],
        samples[i].pos[2] - samples[i - 1].pos[2]
      );
      assert.ok(stepPos <= 1.25, `${label} camera position jumped ${stepPos.toFixed(2)}m at step ${i}`);
      if (checkDistMonotonic && Math.abs(ddist) > 0.05) {
        const ds = Math.sign(ddist);
        if (distSign === 0) distSign = ds;
        else {
          assert.equal(ds, distSign, `${label} distance reversed mid-beat (zoom pump Δd=${ddist.toFixed(2)})`);
        }
      }
    }
  };

  for (const beat of buildAllDirectedBeats('auto')) {
    verifyBeatSmoothness(`gothic:${beat.id}`, beat, (t) =>
      evaluateDirectedTimeline(t, 'gothic_suspense', 'adulto', { aspectRatio: '9:16', cameraMode: 'director' })
    );
  }

  for (const beat of buildHitchcockDirectedBeats(SHOTS, 'auto', 'auto')) {
    verifyBeatSmoothness(`hitch:${beat.id}`, beat, (t) =>
      evaluateDirectedTimeline(t, HITCHCOCK_PROFILE_ID, 'adulto', { aspectRatio: '9:16', cameraMode: 'director' })
    );
  }

  for (const beat of buildHitchcockDirectedBeats(INTEGRAL_PDF_SHOTS, 'auto', 'auto')) {
    verifyBeatSmoothness(`integralHitch:${beat.id}`, beat, (t) =>
      evaluateDirectedTimeline(t, HITCHCOCK_PROFILE_ID, 'adulto', {
        aspectRatio: '9:16',
        cameraMode: 'director',
        shotsList: INTEGRAL_PDF_SHOTS,
      })
    );
  }

  for (const beat of PROOF_BEATS) {
    verifyBeatSmoothness(`demo:${beat.id}`, beat, (t) =>
      evaluateDirectedTimeline(t, 'gothic_suspense', 'adulto', {
        sequenceMode: 'demo_30s',
        aspectRatio: '9:16',
        cameraMode: 'director',
      })
    );
  }
});

test('vertical 9:16 cameras stay inside indoor walls/ceilings and clear of solid furniture/props/sightline blockers', async () => {
  const { SET_OBSTACLES } = await import('./navigationSolver');
  const ROOM_WALLS: Record<string, { minX: number; maxX: number; minZ: number; maxZ: number; ceilY: number }> = {
    cell: { minX: -2.25, maxX: 2.55, minZ: -2.4, maxZ: 2.8, ceilY: 2.75 },
    parlor: { minX: -4.1, maxX: 4.1, minZ: -2.9, maxZ: 4.1, ceilY: 2.75 },
    fire: { minX: -4.1, maxX: 4.1, minZ: -2.9, maxZ: 4.1, ceilY: 3.04 },
    tavern: { minX: -4.1, maxX: 4.1, minZ: -2.9, maxZ: 4.1, ceilY: 3.09 },
    cellar: { minX: -4.1, maxX: 4.1, minZ: -2.9, maxZ: 3.85, ceilY: 2.84 },
  };
  const TOP_Y: Record<string, number> = {
    desk: 0.78,
    cell_chair: 0.96,
    bed_cot: 0.65,
    bookcase: 2.35,
    armchair: 1.08,
    hearth: 1.95,
    clock: 2.25,
    side_table: 0.85,
    plaster_wall: 2.55,
    canopy_bed: 2.25,
    dresser: 1.25,
    charred_bed: 0.7,
    bar_counter: 1.25,
    barrel_main: 1.2,
    barrel_west: 1.2,
    table_west: 0.8,
    table_east: 0.8,
    chimney_tomb: 2.55,
    workbench: 1.0,
    stairs: 2.45,
    crate: 0.92,
    cask: 1.18,
  };

  const assertFrameClear = (label: string, ev: ReturnType<typeof evaluateDirectedTimeline>) => {
    const [cx, cy, cz] = ev.frame.cameraPos;
    const [tx, ty, tz] = ev.frame.cameraTarget;
    const setId = ev.frame.setId;
    const wall = ROOM_WALLS[setId];
    if (wall) {
      assert.ok(
        cx >= wall.minX && cx <= wall.maxX && cz >= wall.minZ && cz <= wall.maxZ && cy <= wall.ceilY - 0.1,
        `${label} camera clipped room wall/ceiling in ${setId}: [${cx.toFixed(2)}, ${cy.toFixed(2)}, ${cz.toFixed(2)}]`
      );
    }
    for (const ob of SET_OBSTACLES[setId] ?? []) {
      const topY = TOP_Y[ob.id] ?? 1.5;
      const insideOb =
        cx >= ob.minX - 0.14 &&
        cx <= ob.maxX + 0.14 &&
        cz >= ob.minZ - 0.14 &&
        cz <= ob.maxZ + 0.14 &&
        cy <= topY + 0.08;
      assert.equal(
        insideOb,
        false,
        `${label} camera entered obstacle ${ob.id} in ${setId}: [${cx.toFixed(2)}, ${cy.toFixed(2)}, ${cz.toFixed(2)}]`
      );
      if (topY >= 1.15 && ob.id !== 'oak_trunk') {
        for (let k = 1; k <= 8; k++) {
          const f = k * 0.08;
          const rx = cx + (tx - cx) * f;
          const ry = cy + (ty - cy) * f;
          const rz = cz + (tz - cz) * f;
          const blocked =
            rx >= ob.minX && rx <= ob.maxX && rz >= ob.minZ && rz <= ob.maxZ && ry <= topY;
          assert.equal(
            blocked,
            false,
            `${label} sightline blocked by ${ob.id} in ${setId} (pos=[${cx.toFixed(2)}, ${cy.toFixed(2)}, ${cz.toFixed(2)}], tgt=[${tx.toFixed(2)}, ${ty.toFixed(2)}, ${tz.toFixed(2)}])`
          );
        }
      }
    }
  };

  for (const beat of buildAllDirectedBeats('auto')) {
    for (const u of [0.1, 0.5, 0.9]) {
      const t = beat.tStart + (beat.tEnd - beat.tStart) * u;
      assertFrameClear(
        `gothic:${beat.id}@${u}`,
        evaluateDirectedTimeline(t, 'gothic_suspense', 'adulto', { aspectRatio: '9:16', cameraMode: 'director' })
      );
    }
  }

  for (const beat of buildHitchcockDirectedBeats(SHOTS, 'auto', 'auto')) {
    for (const u of [0.1, 0.5, 0.9]) {
      const t = beat.tStart + (beat.tEnd - beat.tStart) * u;
      assertFrameClear(
        `hitch:${beat.id}@${u}`,
        evaluateDirectedTimeline(t, HITCHCOCK_PROFILE_ID, 'adulto', { aspectRatio: '9:16', cameraMode: 'director' })
      );
    }
  }

  for (const beat of PROOF_BEATS) {
    for (const u of [0.1, 0.5, 0.9]) {
      const t = beat.tStart + (beat.tEnd - beat.tStart) * u;
      assertFrameClear(
        `demo:${beat.id}@${u}`,
        evaluateDirectedTimeline(t, 'gothic_suspense', 'adulto', {
          sequenceMode: 'demo_30s',
          aspectRatio: '9:16',
          cameraMode: 'director',
        })
      );
    }
  }
  // Ensure s22_b2 Officer1 reaction shot is unobstructed by Narrator or other officers in 9:16
  for (const profile of ['gothic_suspense', HITCHCOCK_PROFILE_ID] as const) {
    const beats = profile === HITCHCOCK_PROFILE_ID ? buildHitchcockDirectedBeats(SHOTS, 'auto', 'auto') : buildAllDirectedBeats('auto');
    const b = beats.find((x) => x.id.endsWith('s22_b2'))!;
    const ev = evaluateDirectedTimeline((b.tStart + b.tEnd) * 0.5, profile, 'adulto', {
      aspectRatio: '9:16',
      cameraMode: 'director',
    });
    const [cx, , cz] = ev.frame.cameraPos;
    const tx = ev.frame.actors.officer1.x;
    const tz = ev.frame.actors.officer1.z;
    const segLenSq = (tx - cx) * (tx - cx) + (tz - cz) * (tz - cz);
    for (const blockerKey of ['narrator', 'officer2', 'officer3'] as const) {
      const bl = ev.frame.actors[blockerKey];
      const tProj = ((bl.x - cx) * (tx - cx) + (bl.z - cz) * (tz - cz)) / segLenSq;
      if (tProj > 0.05 && tProj < 0.95) {
        const px = cx + tProj * (tx - cx);
        const pz = cz + tProj * (tz - cz);
        const lateralDist = Math.hypot(bl.x - px, bl.z - pz);
        assert.ok(
          lateralDist >= 0.45,
          `${profile}:s22_b2 sightline to officer1 occluded by ${blockerKey} (lateralDist=${lateralDist.toFixed(2)}m)`
        );
      }
    }
  }
});

test('groundPoseToFloor plants lowest boot/knee contact at y=0 and eliminates floating legs', () => {
  const poses = [
    ['STAND', STAND],
    ['walkPose(0.8)', walkPose(0.8)],
    ['walkPose(2.4)', walkPose(2.4)],
    ['runPose(1.5)', runPose(1.5)],
    ['HORROR_RECOIL', HORROR_RECOIL],
    ['KNEEL_COLLAPSE', KNEEL_COLLAPSE],
  ] as const;

  for (const [name, p] of poses) {
    const grounded = groundPoseToFloor(p, 0);
    const contactY = computeLowestFootOrKneeContactY(grounded) + (grounded.pelvisOffsetY ?? 0);
    assert.ok(
      Math.abs(contactY) < 0.025,
      `${name} failed floor grounding: contactY=${contactY.toFixed(4)}`
    );
  }
});

test('solveTwoBoneArmIk places Three.js PersonRig handSocket onto 3D targets within 4cm', () => {
  const m = new THREE.MeshStandardMaterial({ color: 0x888888 });
  const rig = buildPerson({
    skin: m,
    hair: m,
    top: m,
    bottom: m,
    shoe: m,
    leather: m,
    metal: m,
    bone: m,
    eye: m,
    mouth: m,
  });
  const actorPos: [number, number, number] = [0.4, 0, -0.3];
  const actorYaw = 0.62;
  rig.group.position.set(...actorPos);
  rig.group.rotation.set(0, actorYaw, 0);

  const worldPos = new THREE.Vector3();
  const basePose = groundPoseToFloor(STAND, 0);

  for (const side of ['L', 'R'] as const) {
    const fwdX = Math.sin(actorYaw);
    const fwdZ = Math.cos(actorYaw);
    const sideSign = side === 'L' ? -1 : 1;
    const rightX = Math.cos(actorYaw);
    const rightZ = -Math.sin(actorYaw);
    const target: [number, number, number] = [
      actorPos[0] + fwdX * 0.42 + rightX * (sideSign * 0.14),
      1.18,
      actorPos[2] + fwdZ * 0.42 + rightZ * (sideSign * 0.14),
    ];

    const ik = solveTwoBoneArmIk({
      side,
      actorPos,
      actorYaw,
      pose: basePose,
      targetWorld: target,
    });
    const posed =
      side === 'L'
        ? { ...basePose, shoulderL: ik.shoulder, elbowL: ik.elbow }
        : { ...basePose, shoulderR: ik.shoulder, elbowR: ik.elbow };

    rig.setPose(posed);
    rig.group.updateMatrixWorld(true);
    const handSocket = side === 'L' ? rig.handL : rig.handR;
    handSocket.getWorldPosition(worldPos);
    const err = Math.hypot(worldPos.x - target[0], worldPos.y - target[1], worldPos.z - target[2]);
    assert.ok(err < 0.04, `Two-bone IK ${side} hand error too high: ${err.toFixed(4)}m`);
  }
});

test('sampleObstacleFreeWalk avoids parlor furniture and locks stride phase to arc distance', () => {
  const obs = SET_OBSTACLES.parlor;
  let prevDist = -1;
  let prevPhase = -Infinity;

  for (let i = 0; i <= 10; i++) {
    const u = i / 10;
    const w = sampleObstacleFreeWalk([-1.8, -1.3], [2.1, -0.4], u, obs, {
      strideLengthM: 1.05,
      phaseOffset: 0.25,
    });
    assert.ok(w.distanceTraveled >= prevDist, 'distanceTraveled must be monotonic');
    assert.ok(w.stridePhase >= prevPhase, 'stridePhase must be monotonic');
    if (i > 0 && w.totalDistance > 0.1) {
      const expectedPhase = 0.25 + (w.distanceTraveled / 1.05) * Math.PI * 2;
      assert.ok(Math.abs(w.stridePhase - expectedPhase) < 1e-4);
    }
    for (const ob of obs) {
      const inside =
        w.x >= ob.minX - 0.05 && w.x <= ob.maxX + 0.05 && w.z >= ob.minZ - 0.05 && w.z <= ob.maxZ + 0.05;
      assert.equal(inside, false, `Walk path entered parlor obstacle ${ob.id} at (${w.x.toFixed(2)}, ${w.z.toFixed(2)})`);
    }
    prevDist = w.distanceTraveled;
    prevPhase = w.stridePhase;
  }
});

test('s05 mistreatment action and s17 intervention execute physical contact IK, bottle drop, and collapse in 16:9 and 9:16', () => {
  for (const isVertical of [false, true]) {
    // 1. Grab phase (u = 0.40): Narrator left hand locks onto Wife's right shoulder
    const grab = evaluateParlorMistreatmentAction(0.4, 24.0, isVertical);
    assert.equal(grab.narrator.pose.ikArmLock, true);
    assert.equal(grab.wife.pose.ikArmLock, true);
    assert.equal(grab.parlorBottleDropped, false);
    assert.equal(grab.narrator.heldProp, 'bottle');

    const nHandL = computeActorArmJointWorldPos(
      { actorPos: [grab.narrator.x, 0, grab.narrator.z], actorYaw: grab.narrator.yaw, pose: grab.narrator.pose },
      'L',
      'hand'
    );
    const wShoulderR = computeActorArmJointWorldPos(
      { actorPos: [grab.wife.x, 0, grab.wife.z], actorYaw: grab.wife.yaw, pose: grab.wife.pose },
      'R',
      'shoulder'
    );
    const grabDist = Math.hypot(
      nHandL[0] - wShoulderR[0],
      nHandL[1] - (wShoulderR[1] - 0.04),
      nHandL[2] - wShoulderR[2]
    );
    assert.ok(grabDist < 0.09, `s05 grab IK gap too large (${isVertical ? '9:16' : '16:9'}): ${grabDist.toFixed(3)}m`);

    // 2. Shove & bottle drop phase (u = 0.62)
    const shove = evaluateParlorMistreatmentAction(0.62, 27.0, isVertical);
    assert.equal(shove.parlorBottleDropped, true);
    assert.equal(shove.narrator.heldProp, null);
    assert.ok(shove.parlorActionImpact > 0.05);
    assert.ok(shove.actionDustPos !== null);

    // 3. Collapse phase (u = 0.86)
    const collapse = evaluateParlorMistreatmentAction(0.86, 30.0, isVertical);
    assert.ok((collapse.wife.pose.pelvisOffsetY ?? 0) < -0.25, 'Wife should drop low toward floor on collapse');
  }

  // 4. Verify timeline integration preserves knifeOnFloor in s05 and triggers s17 arm-stop IK
  const s05Mid16 = evaluateTimeline(shotAt('s05', 0.5), 'gothic_suspense', 'adulto', SHOTS, false, '16:9');
  assert.equal(s05Mid16.props.knifeOnFloor, true);
  assert.equal(s05Mid16.actors.narrator.pose.ikArmLock, true);

  const s05Drop916 = evaluateDirectedTimeline(shotAt('s05', 0.64), 'gothic_suspense', 'adulto', {
    aspectRatio: '9:16',
    cameraMode: 'director',
  });
  assert.equal(s05Drop916.frame.props.parlorBottleDropped, true);
  assert.ok((s05Drop916.frame.props.parlorActionImpact ?? 0) > 0.04);

  for (const aspect of ['16:9', '9:16'] as const) {
    const s17Stop = evaluateTimeline(shotAt('s17', 0.35), 'gothic_suspense', 'adulto', SHOTS, false, aspect);
    assert.equal(s17Stop.actors.wife.pose.ikArmLock, true);
    const wHandL = computeActorArmJointWorldPos(
      { actorPos: [s17Stop.actors.wife.x, s17Stop.actors.wife.y, s17Stop.actors.wife.z], actorYaw: s17Stop.actors.wife.yaw, pose: s17Stop.actors.wife.pose },
      'L',
      'hand'
    );
    const nElbow = computeActorArmJointWorldPos(
      { actorPos: [s17Stop.actors.narrator.x, s17Stop.actors.narrator.y, s17Stop.actors.narrator.z], actorYaw: s17Stop.actors.narrator.yaw, pose: s17Stop.actors.narrator.pose },
      'R',
      'elbow'
    );
    const nHand = computeActorArmJointWorldPos(
      { actorPos: [s17Stop.actors.narrator.x, s17Stop.actors.narrator.y, s17Stop.actors.narrator.z], actorYaw: s17Stop.actors.narrator.yaw, pose: s17Stop.actors.narrator.pose },
      'R',
      'hand'
    );
    const stopGap = Math.hypot(
      wHandL[0] - (nElbow[0] + (nHand[0] - nElbow[0]) * 0.68),
      wHandL[1] - (nElbow[1] + (nHand[1] - nElbow[1]) * 0.68),
      wHandL[2] - (nElbow[2] + (nHand[2] - nElbow[2]) * 0.68)
    );
    assert.ok(stopGap < 0.08, `s17 intervention IK gap too large (${aspect}): ${stopGap.toFixed(3)}m`);
  }
});

test('conditional subtitle layout enforces 9:16 TOP_CENTER specs from output dimensions while leaving 16:9 untouched', () => {
  // Output dimensions strictly determine 9:16 vs 16:9/1:1
  assert.equal(isVertical916Output(1080, 1920), true);
  assert.equal(isVertical916Output(720, 1280), true);
  assert.equal(isVertical916Output(540, 960), true);
  assert.equal(isVertical916Output(324, 576), true);
  assert.equal(isVertical916Output(1920, 1080), false);
  assert.equal(isVertical916Output(1280, 720), false);
  assert.equal(isVertical916Output(1080, 1080), false);

  const vert1080 = computeSubtitleLayout(1080, 1920);
  assert.equal(vert1080.isVertical916, true);
  if (vert1080.isVertical916) {
    assert.equal(vert1080.x, 1080 * 0.5);
    assert.equal(vert1080.y, 1920 * 0.14);
    assert.equal(vert1080.maxWidth, 1080 * 0.84);
    assert.equal(Math.round(vert1080.marginLeft * 10) / 10, Math.round(1080 * 0.08 * 10) / 10);
    assert.equal(Math.round(vert1080.marginRight * 10) / 10, Math.round(1080 * 0.08 * 10) / 10);
    assert.equal(vert1080.horizontalAlignment, 'center');
    assert.equal(vert1080.verticalAnchor, 'top');
    assert.equal(vert1080.maxLines, 2);
    assert.ok(vert1080.outlineWidth >= 2);
    assert.ok(vert1080.shadowBlur > 0);
  }

  const vert720 = computeSubtitleLayout(720, 1280);
  assert.equal(vert720.isVertical916, true);
  if (vert1080.isVertical916 && vert720.isVertical916) {
    assert.ok(vert720.fontSize < vert1080.fontSize, 'font size should scale proportionally to output resolution');
    assert.equal(vert720.x, 360);
    assert.equal(vert720.y, 1280 * 0.14);
    assert.equal(vert720.maxWidth, 720 * 0.84);
  }

  const horiz1080 = computeSubtitleLayout(1920, 1080);
  assert.equal(horiz1080.isVertical916, false);
  assert.equal(horiz1080.verticalAnchor, 'bottom');

  // Verify zero truncation & max 2 lines per page across all shots in SHOTS
  const measureApprox = (s: string) => s.length * 24;
  for (const s of SHOTS) {
    const startCue = resolveVerticalSubtitleCue({
      text: s.spokenText,
      width: 1080,
      height: 1920,
      progress: 0.02,
      measureText: measureApprox,
    });
    const endCue = resolveVerticalSubtitleCue({
      text: s.spokenText,
      width: 1080,
      height: 1920,
      progress: 0.98,
      measureText: measureApprox,
    });
    assert.equal(startCue.layout.y, 1920 * 0.14);
    assert.equal(endCue.layout.y, 1920 * 0.14);
    assert.ok(startCue.lines.length >= 1 && startCue.lines.length <= 2);
    assert.ok(endCue.lines.length >= 1 && endCue.lines.length <= 2);
    for (const page of startCue.pages) {
      assert.ok(page.length <= 2, `${s.id} subtitle page exceeded 2 lines`);
      for (const ln of page) {
        assert.ok(measureApprox(ln) <= startCue.layout.maxWidth, `${s.id} line overflowed maxWidth`);
      }
    }
    const rejoined = startCue.pages.flat().join(' ').replace(/\s+/g, ' ').trim();
    const original = s.spokenText.replace(/\s+/g, ' ').trim();
    assert.equal(rejoined, original, `${s.id} subtitle pagination dropped or altered words`);
  }
});

test('vertical 9:16 cameras avoid placing faces and critical props inside top subtitle reserved zone across shots, demos, and custom books', () => {
  const cam = new THREE.PerspectiveCamera(35, 9 / 16, 0.1, 120);
  const vec = new THREE.Vector3();

  const assertClearOfTopSubtitleZone = (
    label: string,
    ev: ReturnType<typeof evaluateDirectedTimeline>
  ) => {
    cam.fov = ev.frame.fov;
    cam.aspect = 9 / 16;
    cam.position.set(...ev.frame.cameraPos);
    cam.up.set(0, 1, 0);
    cam.lookAt(...ev.frame.cameraTarget);
    cam.updateMatrixWorld(true);
    cam.updateProjectionMatrix();

    const dir = ev.beat.camera;
    const keys = new Set<string>(
      dir.shotType === 'POV'
        ? [dir.focusSubject ?? dir.secondarySubject ?? dir.subject]
        : [dir.subject]
    );
    if (
      dir.secondarySubject &&
      dir.shotType !== 'PP' &&
      dir.shotType !== 'PPP' &&
      dir.shotType !== 'PD' &&
      dir.shotType !== 'POV' &&
      dir.shotType !== 'reaccion'
    ) {
      keys.add(dir.secondarySubject);
    }

    for (const key of keys) {
      const anc = resolveSubjectAnchor(key as Parameters<typeof resolveSubjectAnchor>[0], ev.frame);
      const checkY = anc.isProp ? anc.eyeY : anc.eyeY + 0.06;
      vec.set(anc.position[0], checkY, anc.position[2]).project(cam);
      assert.ok(vec.z <= 1.0, `${label} ${key} fell behind 9:16 camera`);
      assert.ok(
        vec.y <= VERTICAL_SUBTITLE_SAFE_MAX_NDC_Y + 0.04,
        `${label} ${key} entered top 9:16 subtitle zone (ndcY=${vec.y.toFixed(3)} > ${(VERTICAL_SUBTITLE_SAFE_MAX_NDC_Y + 0.04).toFixed(3)})`
      );
    }
  };

  for (const profile of ['gothic_suspense', HITCHCOCK_PROFILE_ID] as const) {
    for (const s of SHOTS) {
      for (const u of [0.15, 0.5, 0.85]) {
        const ev = evaluateDirectedTimeline(shotAt(s.id, u), profile, 'adulto', {
          aspectRatio: '9:16',
          cameraMode: 'director',
        });
        assertClearOfTopSubtitleZone(`${profile}:${s.id}@${u}`, ev);
      }
    }
  }

  for (const beat of PROOF_BEATS) {
    const mid = (beat.tStart + beat.tEnd) * 0.5;
    const ev = evaluateDirectedTimeline(mid, 'gothic_suspense', 'adulto', {
      sequenceMode: 'demo_30s',
      aspectRatio: '9:16',
      cameraMode: 'director',
    });
    assertClearOfTopSubtitleZone(`demo30:${beat.id}`, ev);
  }

  const customPkg = analyzeLiteraryBook(
    'Capítulo I. En la antigua mansión junto al mar caminaba solo bajo la tormenta mientras sostenía un farol encendido frente a la puerta de roble.',
    { title: 'Libro Prueba', author: 'Autor', audienceMode: 'adulto' }
  );
  const customEv = evaluateBookPackageTimeline(
    customPkg,
    customPkg.scenes[0].tStart + 0.5,
    'director',
    '9:16'
  );
  assertClearOfTopSubtitleZone('customBook:scene1', customEv);
});




