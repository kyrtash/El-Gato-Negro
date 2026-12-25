import * as THREE from 'three';
import type { EnvironmentArchetype } from '../factory/types';
import { addBox, addCylinder, addSculptedRock, addSphere, clamp, ensureUv1, makeOrganicTerrainGeometry, mulberry32 } from './geometry';
import { mesh as detailMesh } from './detail';
import type { StudioMaterials } from './setsAndProps';

/**
 * Pure deterministic terrain elevation sampler f(archetype, x, z) inspired by
 * Terrain3D's continuous clipmap elevation model. Keeps central staging lanes clear
 * while sculpting undulating valleys, hills, banks, and cave floors outward.
 */
export function sampleTerrainHeight(
  archetype: EnvironmentArchetype,
  x: number,
  z: number
): number {
  const r = Math.hypot(x, z);
  const stageMask = clamp((r - 3.6) / 3.8, 0, 1);

  if (
    archetype === 'interior_cell' ||
    archetype === 'interior_manor' ||
    archetype === 'interior_tavern' ||
    archetype === 'interior_cellar'
  ) {
    // Exterior night ground seen through windows rises gently into distant hills
    if (r < 4.9) return -0.02;
    return -0.05 + stageMask * (0.45 + Math.sin(x * 0.24) * Math.cos(z * 0.22) * 0.65);
  }

  if (archetype === 'exterior_city') {
    return r < 4.5 ? 0.01 : stageMask * (Math.sin(x * 0.16) * 0.15 + 0.08);
  }

  if (archetype === 'subterranean_cave') {
    const crag = Math.sin(x * 0.55) * Math.cos(z * 0.48) * 0.42 + Math.sin(x * 1.15 - z * 0.9) * 0.14;
    return 0.02 + stageMask * (0.65 + Math.max(-0.2, crag));
  }

  if (archetype === 'natural_landscape') {
    const ridge = Math.pow(clamp((r - 4.2) / 14, 0, 1.4), 1.45) * 4.2;
    const undulation = Math.sin(x * 0.22 + 0.4) * Math.cos(z * 0.19 - 0.2) * 0.85;
    return 0.02 + stageMask * (ridge + Math.max(-0.25, undulation));
  }

  if (archetype === 'exterior_forest') {
    const hills = Math.pow(clamp((r - 4.4) / 15, 0, 1.3), 1.35) * 2.6;
    const waves = Math.sin(x * 0.34) * Math.cos(z * 0.31) * 0.48 + Math.sin(x * 0.8 + z * 0.7) * 0.12;
    return 0.02 + stageMask * (hills + waves);
  }

  // exterior_garden / exterior_ruins
  const gentleBerm = Math.pow(clamp((r - 4.6) / 15, 0, 1.3), 1.25) * 1.95;
  const micro = Math.sin(x * 0.28 + 0.3) * Math.cos(z * 0.26) * 0.38;
  return 0.02 + stageMask * (gentleBerm + micro);
}

/**
 * Builds an atmospheric 42m x 42m continuous outer world horizon + distant tree/ridge
 * silhouettes + soft horizon sky dome so outdoor and windowed sets never look like a
 * miniature slab floating inside a void.
 */
export function buildExtendedWorldEnvironment(
  archetype: EnvironmentArchetype,
  mats: StudioMaterials,
  opts: { isOutdoor: boolean; seed?: number }
): THREE.Group {
  const world = new THREE.Group();
  const rand = mulberry32(opts.seed ?? 919);

  // 1. Continuous 42m x 42m outer terrain beyond the central 8.8m x 6.4m stage floor
  const outerGeo = makeOrganicTerrainGeometry(42, 42, 48, 48, (x, z) => {
    const r = Math.hypot(x, z);
    // Slightly depress directly under the central slab so it never z-fights interior floors
    if (Math.abs(x) < 4.55 && Math.abs(z) < 3.35) {
      return -0.28;
    }
    return sampleTerrainHeight(archetype, x, z);
  });

  const groundMat =
    archetype === 'exterior_ruins'
      ? mats.plasterAsh
      : archetype === 'exterior_city'
      ? mats.cobble
      : archetype === 'subterranean_cave'
      ? mats.stoneDark
      : archetype === 'exterior_forest' || archetype === 'exterior_garden' || archetype === 'natural_landscape'
      ? mats.moss
      : mats.stoneDark;

  const terrainMesh = new THREE.Mesh(outerGeo, groundMat);
  terrainMesh.receiveShadow = false;
  terrainMesh.castShadow = false;
  world.add(terrainMesh);

  // 2. Horizon sky dome enclosure (BackSide) with moody dusk/nocturnal/ash tint
  const skyColor =
    archetype === 'exterior_ruins'
      ? 0x202128
      : archetype === 'exterior_forest' || archetype === 'exterior_garden'
      ? 0x101725
      : archetype === 'natural_landscape'
      ? 0x17202e
      : archetype === 'subterranean_cave'
      ? 0x0b0d12
      : 0x131720;
  const domeMat = new THREE.MeshBasicMaterial({
    color: skyColor,
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(28, 24, 16), domeMat);
  dome.position.set(0, -1, 0);
  world.add(dome);

  // 3. Distant horizon silhouettes (treeline, hills, ruined rooftops, or cavern pillars)
  if (opts.isOutdoor) {
    const treeCount = archetype === 'exterior_forest' ? 42 : archetype === 'exterior_city' ? 24 : 28;
    const crownGeo = new THREE.IcosahedronGeometry(0.95, 1);
    ensureUv1(crownGeo);
    const trunkGeo = new THREE.CylinderGeometry(0.14, 0.24, 3.2, 7);
    trunkGeo.translate(0, 1.6, 0);

    if (archetype === 'exterior_city') {
      // Distant dark Victorian terrace houses along streets beyond the stage perimeter
      for (let i = 0; i < 18; i++) {
        const angle = (i / 18) * Math.PI * 2;
        const radius = 10.5 + rand() * 6.5;
        const bx = Math.cos(angle) * radius;
        const bz = Math.sin(angle) * radius;
        const bw = 2.4 + rand() * 1.8;
        const bh = 3.4 + rand() * 3.2;
        const bd = 2.2 + rand() * 1.4;
        const by = sampleTerrainHeight(archetype, bx, bz);
        addBox(world, bw, bh, bd, i % 2 === 0 ? mats.brick : mats.stoneDark, bx, by + bh * 0.5, bz, {
          rotation: [0, -angle + Math.PI * 0.5, 0],
          castShadow: false,
          receiveShadow: false,
        });
        // Warm distant glowing attic/street windows
        if (i % 3 === 0) {
          addBox(world, 0.42, 0.55, 0.08, mats.amberFlame, bx * 0.94, by + bh * 0.62, bz * 0.94, {
            rotation: [0, -angle + Math.PI * 0.5, 0],
            castShadow: false,
            receiveShadow: false,
          });
        }
      }
    } else if (archetype === 'subterranean_cave') {
      for (let i = 0; i < 24; i++) {
        const angle = (i / 24) * Math.PI * 2;
        const radius = 8.2 + rand() * 5.8;
        const rx = Math.cos(angle) * radius;
        const rz = Math.sin(angle) * radius;
        const ry = sampleTerrainHeight(archetype, rx, rz);
        const h = 3.2 + rand() * 3.8;
        addSculptedRock(world, 1.1 + rand() * 0.7, mats.stoneDark, rx, ry + h * 0.4, rz, 800 + i, [1.2, h * 0.65, 1.1]);
      }
    } else {
      const trunks = new THREE.InstancedMesh(trunkGeo, mats.bark, treeCount);
      const crowns = new THREE.InstancedMesh(crownGeo, mats.leaf, treeCount);
      trunks.castShadow = false;
      crowns.castShadow = false;
      const dummy = new THREE.Object3D();

      for (let i = 0; i < treeCount; i++) {
        const angle = (i / treeCount) * Math.PI * 2 + (rand() - 0.5) * 0.16;
        const dist = 7.4 + rand() * 9.5;
        const tx = Math.cos(angle) * dist;
        const tz = Math.sin(angle) * dist;
        const ty = sampleTerrainHeight(archetype, tx, tz);
        const sc = 0.85 + rand() * 0.9;

        dummy.position.set(tx, ty - 0.15, tz);
        dummy.rotation.set(0, rand() * Math.PI * 2, 0);
        dummy.scale.set(sc, sc * (0.9 + rand() * 0.45), sc);
        dummy.updateMatrix();
        trunks.setMatrixAt(i, dummy.matrix);

        dummy.position.set(tx, ty + 2.85 * sc, tz);
        dummy.scale.set(sc * 1.45, sc * 1.25, sc * 1.35);
        dummy.updateMatrix();
        crowns.setMatrixAt(i, dummy.matrix);
      }
      trunks.instanceMatrix.needsUpdate = true;
      crowns.instanceMatrix.needsUpdate = true;
      world.add(trunks, crowns);

      // Rolling outer rock outcrops & hills
      for (let i = 0; i < 14; i++) {
        const angle = (i / 14) * Math.PI * 2 + 0.2;
        const dist = 11.5 + rand() * 6.0;
        const rx = Math.cos(angle) * dist;
        const rz = Math.sin(angle) * dist;
        const ry = sampleTerrainHeight(archetype, rx, rz);
        addSculptedRock(world, 1.4 + rand() * 0.9, mats.stoneDark, rx, ry + 0.45, rz, 600 + i, [1.9, 0.95, 1.4]);
      }
    }
  } else {
    // Indoor scenes keep exterior void dark & clean (window views are self-contained inside each set's recessed frame).
  }

  return world;
}

/**
 * Builds a complete multi-part 3D environment directly for ANY generalized
 * literary book scene archetype (`forest`, `city`, `cave`, `landscape`, etc.).
 */
export function buildProceduralBookArchetypeSet(
  archetype: EnvironmentArchetype,
  mats: StudioMaterials
): THREE.Group {
  const grp = new THREE.Group();
  const isOutdoor =
    archetype === 'exterior_forest' ||
    archetype === 'exterior_garden' ||
    archetype === 'exterior_city' ||
    archetype === 'exterior_ruins' ||
    archetype === 'natural_landscape';

  grp.add(buildExtendedWorldEnvironment(archetype, mats, { isOutdoor, seed: 421 }));

  if (archetype === 'exterior_forest' || archetype === 'natural_landscape') {
    const floorGeo = makeOrganicTerrainGeometry(9.6, 7.2, 34, 28, (x, z) =>
      sampleTerrainHeight(archetype, x, z)
    );
    const floorMesh = new THREE.Mesh(floorGeo, mats.foliage);
    floorMesh.receiveShadow = true;
    grp.add(floorMesh);

    // Winding forest path + boulders + tall composite pine & oak trees framing center stage
    for (let i = -3; i <= 3; i++) {
      addBox(grp, 0.95, 0.04, 0.65, mats.cobble, i * 0.95, 0.035, Math.sin(i * 0.6) * 0.55, {
        rotation: [0, i * 0.14, 0],
        chamfer: 0.02,
        castShadow: false,
      });
    }
    for (const [tx, tz, h] of [
      [-3.1, -1.9, 3.3],
      [2.85, -1.65, 3.6],
      [-2.6, 1.65, 2.9],
      [3.35, 1.45, 3.2],
    ] as const) {
      addCylinder(grp, 0.14, 0.26, h * 0.65, mats.bark, tx, h * 0.32, tz, { segments: 10 });
      const crown = new THREE.IcosahedronGeometry(0.85, 2);
      ensureUv1(crown);
      detailMesh(grp, crown, mats.leaf, tx, h * 0.78, tz, { scale: [1.3, 1.0, 1.2] });
      addSculptedRock(grp, 0.34, mats.stoneDark, tx + 0.48, 0.14, tz + 0.32, Math.abs(Math.round(tx * 31)), [1.2, 0.7, 1.0]);
    }
    return grp;
  }

  if (archetype === 'exterior_city') {
    addBox(grp, 9.6, 0.04, 7.2, mats.cobble, 0, 0.02, 0, { castShadow: false });
    // Street facade buildings on left & rear + wrought iron streetlamp
    addBox(grp, 4.2, 3.4, 1.4, mats.brick, -2.2, 1.7, -2.55, { chamfer: 0.02 });
    addBox(grp, 4.2, 3.8, 1.4, mats.stone, 2.3, 1.9, -2.55, { chamfer: 0.02 });
    addBox(grp, 0.85, 1.2, 0.08, mats.amberFlame, -2.2, 1.95, -1.82, { castShadow: false });
    addBox(grp, 0.85, 1.2, 0.08, mats.amberFlame, 2.3, 2.15, -1.82, { castShadow: false });
    addCylinder(grp, 0.06, 0.09, 2.65, mats.iron, -0.1, 1.32, -1.35, { segments: 10 });
    addSphere(grp, 0.18, mats.amberFlame, -0.1, 2.72, -1.35, [1, 1.25, 1], { castShadow: false });
    return grp;
  }

  if (archetype === 'subterranean_cave') {
    const caveFloor = makeOrganicTerrainGeometry(9.4, 7.0, 32, 24, (x, z) =>
      sampleTerrainHeight('subterranean_cave', x, z)
    );
    const mFloor = new THREE.Mesh(caveFloor, mats.stoneDark);
    mFloor.receiveShadow = true;
    grp.add(mFloor);
    for (const [rx, rz, h] of [
      [-3.3, -2.2, 3.1],
      [-1.1, -2.7, 3.4],
      [1.4, -2.6, 3.2],
      [3.4, -1.9, 2.9],
    ] as const) {
      addSculptedRock(grp, 0.82, mats.cobble, rx, h * 0.42, rz, Math.abs(Math.round(rx * 17 + rz * 11)), [1.25, h * 0.72, 1.15]);
    }
    return grp;
  }

  // Fallback balanced architectural chamber
  addBox(grp, 9.2, 0.04, 6.8, mats.woodDark, 0, 0.02, 0, { castShadow: false });
  addBox(grp, 9.2, 2.9, 0.28, mats.plaster, 0, 1.45, -3.05);
  addBox(grp, 0.28, 2.9, 6.8, mats.plaster, -4.25, 1.45, 0);
  addBox(grp, 1.6, 0.08, 0.9, mats.wood, 0, 0.76, -1.1, { chamfer: 0.02 });
  return grp;
}
