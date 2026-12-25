import * as THREE from 'three';
import { clamp, mulberry32 } from './geometry';
import type { SetId } from '../studio/productionData';
import type { BookLocationSpec } from '../factory/types';

export interface VfxUpdateParams {
  t: number;
  setId: SetId;
  fireIntensity: number;
  wallState: 'intact' | 'open' | 'sealed' | 'collapsed';
  wallCollapseProgress: number;
  weatherOverride?: BookLocationSpec['weather'] | null;
  actionDustPos?: [number, number, number] | null;
  actionImpact?: number;
}

export interface VfxSystem {
  group: THREE.Group;
  update: (params: VfxUpdateParams) => void;
  dispose: () => void;
}

interface ParticleSeed {
  x0: number;
  y0: number;
  z0: number;
  vx: number;
  vy: number;
  vz: number;
  speed: number;
  phase: number;
  scale: number;
}

function createSeeds(count: number, seed: number, init: (rand: () => number, i: number) => ParticleSeed): ParticleSeed[] {
  const rand = mulberry32(seed);
  const arr: ParticleSeed[] = [];
  for (let i = 0; i < count; i++) {
    arr.push(init(rand, i));
  }
  return arr;
}

/**
 * Effekseer-inspired deterministic InstancedMesh VFX engine.
 * Evaluates every emitter strictly as a pure function of time f(t),
 * ensuring 100% scrub repeatability for timeline playback and frame-by-frame MP4 export.
 */
export function createVfxSystem(): VfxSystem {
  const group = new THREE.Group();
  const dummy = new THREE.Object3D();

  // 1. Fire Embers & Sparks (48 instanced glowing octahedrons)
  const emberCount = 48;
  const emberGeo = new THREE.OctahedronGeometry(0.024, 0);
  const emberMat = new THREE.MeshBasicMaterial({
    color: 0xffaa33,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  const emberMesh = new THREE.InstancedMesh(emberGeo, emberMat, emberCount);
  emberMesh.frustumCulled = false;
  const emberSeeds = createSeeds(emberCount, 1201, (rand) => ({
    x0: -2.4 + rand() * 4.8,
    y0: 0.25 + rand() * 0.4,
    z0: -2.2 + rand() * 2.5,
    vx: (rand() - 0.5) * 0.65,
    vy: 0.75 + rand() * 1.15,
    vz: (rand() - 0.5) * 0.5,
    speed: 0.45 + rand() * 0.75,
    phase: rand() * 10,
    scale: 0.6 + rand() * 1.1,
  }));
  group.add(emberMesh);

  // 2. Volumetric Smoke & Mist Billows (24 instanced soft icosahedrons)
  const smokeCount = 24;
  const smokeGeo = new THREE.IcosahedronGeometry(0.24, 1);
  const smokeMat = new THREE.MeshBasicMaterial({
    color: 0x383a42,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const smokeMesh = new THREE.InstancedMesh(smokeGeo, smokeMat, smokeCount);
  smokeMesh.frustumCulled = false;
  const smokeSeeds = createSeeds(smokeCount, 1409, (rand) => ({
    x0: -2.8 + rand() * 5.6,
    y0: 0.25 + rand() * 0.95,
    z0: -2.2 + rand() * 3.4,
    vx: (rand() - 0.5) * 0.4,
    vy: 0.45 + rand() * 0.45,
    vz: (rand() - 0.5) * 0.3,
    speed: 0.16 + rand() * 0.18,
    phase: rand() * 8,
    scale: 0.8 + rand() * 1.4,
  }));
  group.add(smokeMesh);

  // 3. Masonry Breach Dust Burst (32 instanced low floor-hugging plaster/brick dust puffs on collapse)
  const dustCount = 32;
  const dustGeo = new THREE.DodecahedronGeometry(0.075, 0);
  const dustMat = new THREE.MeshBasicMaterial({
    color: 0x9b9488,
    transparent: true,
    opacity: 0.22,
    depthWrite: false,
  });
  const dustMesh = new THREE.InstancedMesh(dustGeo, dustMat, dustCount);
  dustMesh.frustumCulled = false;
  const dustSeeds = createSeeds(dustCount, 1777, (rand) => ({
    x0: -1.0 + (rand() - 0.5) * 0.8,
    y0: 0.18 + rand() * 0.48,
    z0: -1.35 + (rand() - 0.5) * 0.25,
    vx: (rand() - 0.5) * 1.15,
    vy: 0.12 + rand() * 0.38,
    vz: 0.22 + rand() * 0.62,
    speed: 0.85 + rand() * 0.6,
    phase: rand() * 0.35,
    scale: 0.55 + rand() * 0.75,
  }));
  group.add(dustMesh);

  // 4. Rain Streaks & Ash Drift (40 instanced elongated streaks)
  const rainCount = 40;
  const rainGeo = new THREE.CylinderGeometry(0.005, 0.005, 0.48, 4);
  const rainMat = new THREE.MeshBasicMaterial({
    color: 0xaec8e8,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const rainMesh = new THREE.InstancedMesh(rainGeo, rainMat, rainCount);
  rainMesh.frustumCulled = false;
  const rainSeeds = createSeeds(rainCount, 1993, (rand) => ({
    x0: (rand() - 0.5) * 9.0,
    y0: 0.2 + rand() * 4.2,
    z0: (rand() - 0.5) * 6.5,
    vx: -0.35,
    vy: -4.2 - rand() * 1.8,
    vz: 0.12,
    speed: 1.0 + rand() * 0.5,
    phase: rand() * 5,
    scale: 0.75 + rand() * 0.5,
  }));
  group.add(rainMesh);

  function update(params: VfxUpdateParams) {
    const { t, setId, fireIntensity, wallState, wallCollapseProgress, weatherOverride } = params;

    const isFireActive = setId === 'fire' || weatherOverride === 'embers';
    const isHearthActive = setId === 'parlor' && !weatherOverride;
    const isRuinsActive = setId === 'ruins' || weatherOverride === 'dawn_ash';
    const isMistActive = setId === 'garden' || weatherOverride === 'mist';
    const isCellarDamp = setId === 'cellar' && !weatherOverride;
    const isRainActive = weatherOverride === 'rain';

    // Embers / Hearth sparks / Ash glow particles
    emberMesh.visible = isFireActive || isRuinsActive || isHearthActive;
    if (emberMesh.visible) {
      emberMat.color.setHex(
        isRuinsActive && !isFireActive ? 0xd2c4b4 : isHearthActive ? 0xffbb55 : 0xffaa33
      );
      emberMat.opacity =
        isRuinsActive && !isFireActive
          ? 0.58
          : isHearthActive
          ? 0.72
          : clamp(0.6 + fireIntensity * 0.35, 0.35, 0.96);
      for (let i = 0; i < emberCount; i++) {
        const s = emberSeeds[i];
        const age = ((t * s.speed + s.phase) % 1 + 1) % 1;
        if (isHearthActive) {
          // Fireplace hearth sparks anchored around hearth (x=1.5, z=-1.72)
          const activeHearth = i < 16;
          const x = 1.5 + Math.sin(t * 3.1 + s.phase) * 0.24;
          const y = 0.14 + age * 0.75;
          const z = -1.72 + Math.cos(t * 2.3 + s.phase) * 0.14;
          const lifeScale = activeHearth ? s.scale * 0.65 * Math.sin(age * Math.PI) : 0.001;
          dummy.position.set(x, y, z);
          dummy.rotation.set(t * 2.0 + s.phase, t * 1.4, 0);
          dummy.scale.setScalar(Math.max(0.001, lifeScale));
        } else {
          const speedMul = isRuinsActive && !isFireActive ? 0.42 : 1.0 + fireIntensity * 0.4;
          const x = s.x0 + Math.sin(t * 2.4 + s.phase) * 0.28 + s.vx * age;
          const y = s.y0 + age * s.vy * 2.2 * speedMul;
          const z = s.z0 + Math.cos(t * 2.1 + s.phase) * 0.22 + s.vz * age;
          const lifeScale = s.scale * Math.sin(age * Math.PI);
          dummy.position.set(x, y, z);
          dummy.rotation.set(t * 2.0 + s.phase, t * 1.4, 0);
          dummy.scale.setScalar(Math.max(0.001, lifeScale));
        }
        dummy.updateMatrix();
        emberMesh.setMatrixAt(i, dummy.matrix);
      }
      emberMesh.instanceMatrix.needsUpdate = true;
    }

    // Smoke / Nocturnal Mist / Cellar Cold Floor Condensation
    smokeMesh.visible = isFireActive || isRuinsActive || isMistActive || isCellarDamp;
    if (smokeMesh.visible) {
      if (isCellarDamp && !isFireActive) {
        smokeMat.color.setHex(0x6d7f96);
        smokeMat.opacity = 0.065;
      } else if (isMistActive && !isFireActive) {
        smokeMat.color.setHex(0x6b84a8);
        smokeMat.opacity = 0.14;
      } else if (isRuinsActive && !isFireActive) {
        smokeMat.color.setHex(0x555962);
        smokeMat.opacity = 0.17;
      } else {
        smokeMat.color.setHex(0x1f1a18);
        smokeMat.opacity = clamp(0.18 + fireIntensity * 0.12, 0.14, 0.32);
      }

      for (let i = 0; i < smokeCount; i++) {
        const s = smokeSeeds[i];
        const age = ((t * s.speed + s.phase) % 1 + 1) % 1;
        if (isCellarDamp && !isFireActive) {
          // Ultra-subtle low cellar floor condensation around puddle/rear wall (y <= 0.25)
          const show = i < 12;
          dummy.position.set(
            s.x0 * 0.85 + Math.sin(t * 0.3 + s.phase) * 0.35,
            0.14 + Math.sin(t * 0.4 + s.phase) * 0.04,
            -1.45 + (s.z0 * 0.45) + Math.cos(t * 0.25 + s.phase) * 0.25
          );
          dummy.scale.set(show ? s.scale * 1.45 : 0.001, show ? s.scale * 0.18 : 0.001, show ? s.scale * 1.25 : 0.001);
        } else if (isMistActive && !isFireActive) {
          // Low creeping ground mist in orchard / forest
          dummy.position.set(
            s.x0 + Math.sin(t * 0.35 + s.phase) * 0.75,
            0.18 + Math.sin(t * 0.5 + s.phase) * 0.08,
            s.z0 + Math.cos(t * 0.28 + s.phase) * 0.55
          );
          dummy.scale.set(s.scale * 2.3, s.scale * 0.36, s.scale * 1.9);
        } else {
          dummy.position.set(
            s.x0 * 0.65 + Math.sin(t * 0.8 + s.phase) * 0.32,
            1.15 + age * s.vy * 3.1,
            s.z0 * 0.55 - 0.4 + Math.cos(t * 0.7 + s.phase) * 0.25
          );
          const grow = s.scale * (0.7 + age * 1.4) * Math.sin(age * Math.PI);
          dummy.scale.set(Math.max(0.01, grow * 1.35), Math.max(0.01, grow * 0.85), Math.max(0.01, grow * 1.25));
        }
        dummy.rotation.set(0, t * 0.25 + s.phase, 0);
        dummy.updateMatrix();
        smokeMesh.setMatrixAt(i, dummy.matrix);
      }
      smokeMesh.instanceMatrix.needsUpdate = true;
    }

    // Cellar Brick Wall Collapse Dust Burst OR Physical Floor Impact Dust Burst (s05 shove/collapse)
    const p = clamp(wallCollapseProgress, 0, 1);
    const collapseDust = setId === 'cellar' && wallState === 'collapsed' && p > 0.02;
    const imp = clamp(params.actionImpact ?? 0, 0, 1);
    const impactDust = !collapseDust && Boolean(params.actionDustPos) && imp > 0.03;
    dustMesh.visible = collapseDust || impactDust;
    if (dustMesh.visible && collapseDust) {
      // Fade dust smoothly after bricks settle
      const envelope = Math.sin(clamp(p, 0, 1) * Math.PI);
      dustMat.opacity = clamp(0.24 * envelope, 0.01, 0.24);
      for (let i = 0; i < dustCount; i++) {
        const s = dustSeeds[i];
        const localP = clamp((p - s.phase * 0.18) / 0.85, 0, 1);
        const yArc = clamp(s.y0 + s.vy * localP * 0.8 - 0.9 * localP * localP, 0.06, 0.92);
        dummy.position.set(s.x0 + s.vx * localP, yArc, s.z0 + s.vz * localP);
        const settleFade = 1 - clamp((localP - 0.6) / 0.4, 0, 0.55);
        const puffScale = s.scale * (0.35 + localP * 1.05) * settleFade * (localP > 0 ? 1 : 0.001);
        dummy.scale.set(puffScale * 1.35, puffScale * 0.72, puffScale * 1.25);
        dummy.rotation.set(localP * 1.2, s.phase + localP, 0);
        dummy.updateMatrix();
        dustMesh.setMatrixAt(i, dummy.matrix);
      }
      dustMesh.instanceMatrix.needsUpdate = true;
    } else if (dustMesh.visible && impactDust && params.actionDustPos) {
      const [dx, dy, dz] = params.actionDustPos;
      const expand = 1 - imp;
      dustMat.opacity = clamp(0.26 * imp, 0.02, 0.26);
      for (let i = 0; i < dustCount; i++) {
        const s = dustSeeds[i];
        const ang = (i / dustCount) * Math.PI * 2 + s.phase * 3.1;
        const rad = (0.14 + expand * 0.78) * (0.7 + s.scale * 0.45);
        const yFloor = clamp(dy + 0.04 + Math.sin(expand * Math.PI) * 0.18 * s.scale, 0.04, 0.36);
        dummy.position.set(dx + Math.cos(ang) * rad, yFloor, dz + Math.sin(ang) * rad);
        const puffScale = s.scale * (0.45 + expand * 0.95) * clamp(imp * 1.4, 0.15, 1);
        dummy.scale.set(puffScale * 1.4, puffScale * 0.52, puffScale * 1.4);
        dummy.rotation.set(0, ang, expand * 0.6);
        dummy.updateMatrix();
        dustMesh.setMatrixAt(i, dummy.matrix);
      }
      dustMesh.instanceMatrix.needsUpdate = true;
    }

    // Storm Rain Streaks
    rainMesh.visible = isRainActive;
    if (rainMesh.visible) {
      for (let i = 0; i < rainCount; i++) {
        const s = rainSeeds[i];
        const age = ((t * s.speed * 1.4 + s.phase) % 1 + 1) % 1;
        const y = 4.4 - age * 4.4;
        dummy.position.set(s.x0 + age * s.vx, y, s.z0 + age * s.vz);
        dummy.rotation.set(0.06, 0, -0.14);
        dummy.scale.setScalar(s.scale);
        dummy.updateMatrix();
        rainMesh.setMatrixAt(i, dummy.matrix);
      }
      rainMesh.instanceMatrix.needsUpdate = true;
    }
  }

  function dispose() {
    emberGeo.dispose();
    emberMat.dispose();
    smokeGeo.dispose();
    smokeMat.dispose();
    dustGeo.dispose();
    dustMat.dispose();
    rainGeo.dispose();
    rainMat.dispose();
  }

  return { group, update, dispose };
}
