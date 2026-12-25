import * as THREE from 'three';
import {
  addBox,
  addCylinder,
  addSculptedRock,
  addSphere,
  clamp,
  ensureUv1,
  makeOrganicTerrainGeometry,
  makeRibbonLockGeometry,
  makeTube,
  mulberry32,
} from './geometry';
import { band, mesh as detailMesh, rivets } from './detail';
import type { LookPreset, NarrativeVisualTier, SetId } from '../studio/productionData';
import type { MaterialTextureSuite, ProceduralTextureBundle } from './proceduralTextures';
import { createProceduralPaintingTexture } from './proceduralTextures';
import { attachCc0Model, type Cc0MountOptions } from './cc0Assets';
import {
  addBeveledFlagstones,
  addBeveledFloorboards,
  addCrystalFishbowlAndSideTable,
  addDetailedBarrel,
  addHollowBookcaseWithBooks,
  addParlorWallsAndWindow,
  addReconstructedFireplace,
  addReconstructedGrandfatherClock,
  addWingbackArmchairAndRug,
} from './architecturalBuilders';
import { buildExtendedWorldEnvironment } from './terrainWorld';
import { createVfxSystem } from './vfxEngine';
import { evaluateFallingBody, evaluatePendulumSway } from '../cinema/physicsSolver';

export type DioramaVersionMode = 'reconstructed' | 'classic';

export interface StudioMaterials {
  slab: THREE.Material;
  slabTrim: THREE.Material;
  stone: THREE.Material;
  stoneDark: THREE.Material;
  plaster: THREE.Material;
  plasterAsh: THREE.Material;
  wood: THREE.Material;
  woodDark: THREE.Material;
  woodCharred: THREE.Material;
  brick: THREE.Material;
  mortar: THREE.Material;
  rope: THREE.Material;
  rug: THREE.Material;
  crimson: THREE.Material;
  amberFlame: THREE.Material;
  iron: THREE.Material;
  brass: THREE.Material;
  paper: THREE.Material;
  foliage: THREE.Material;
  moss: THREE.Material;
  glass: THREE.Material;
  mirrorGlass?: THREE.Material;
  waterCrystal?: THREE.Material;
  moonGlow: THREE.Material;
  beamBlue: THREE.Material;
  beamAmber: THREE.Material;
  furBlack: THREE.Material;
  furShade: THREE.Material;
  eyeAmber: THREE.Material;
  eyeFiery: THREE.Material;
  scar: THREE.Material;
  mouthRed: THREE.Material;
  whiteFur: THREE.Material;
  goldPet: THREE.Material;
  brownPet: THREE.Material;
  skinLight: THREE.Material;
  skinWarm: THREE.Material;
  hairDark: THREE.Material;
  hairBrown: THREE.Material;
  coatDark: THREE.Material;
  vestBurgundy: THREE.Material;
  dressPlum: THREE.Material;
  apronCream: THREE.Material;
  policeBlue: THREE.Material;
  leather: THREE.Material;
  // Reconstructed high-detail materials
  bark: THREE.Material;
  leaf: THREE.Material;
  cobble: THREE.Material;
  velvet: THREE.Material;
  parchment: THREE.Material;
  waterPuddle: THREE.Material;
}

export interface StudioMaterialOpts {
  roughness?: number;
  metalness?: number;
  emissive?: number;
  emissiveIntensity?: number;
  transparent?: boolean;
  opacity?: number;
  depthWrite?: boolean;
  side?: THREE.Side;
  outline?: boolean;
  map?: THREE.Texture;
  normalMap?: THREE.Texture;
  normalScale?: number;
  roughnessMap?: THREE.Texture;
  bumpMap?: THREE.Texture;
  bumpScale?: number;
  aoMap?: THREE.Texture;
  aoMapIntensity?: number;
  emissiveMap?: THREE.Texture;
  sheen?: number;
  sheenRoughness?: number;
  sheenColor?: number;
  clearcoat?: number;
  clearcoatRoughness?: number;
  envMapIntensity?: number;
  transmission?: number;
  ior?: number;
  thickness?: number;
}

function withSuite(
  base: StudioMaterialOpts,
  suite?: MaterialTextureSuite,
  includeEmissiveMap = false
): StudioMaterialOpts {
  if (!suite) return base;
  return {
    ...base,
    map: suite.map,
    normalMap: suite.normalMap,
    normalScale: suite.normalScale,
    roughnessMap: suite.roughnessMap,
    bumpMap: suite.bumpMap,
    bumpScale: suite.bumpScale,
    aoMap: suite.aoMap,
    aoMapIntensity: base.aoMapIntensity ?? 0.58,
    ...(includeEmissiveMap && suite.emissiveMap ? { emissiveMap: suite.emissiveMap } : {}),
  };
}

export function createStudioMaterials(
  makeMat: (color: number, opts?: StudioMaterialOpts) => THREE.Material,
  tex?: ProceduralTextureBundle
): StudioMaterials {
  return {
    slab: makeMat(0x181c23, withSuite({ roughness: 0.9, metalness: 0.06, aoMapIntensity: 0.6 }, tex?.dampStone)),
    slabTrim: makeMat(0x313942, withSuite({ roughness: 0.65, metalness: 0.25 }, tex?.dampStone)),
    stone: makeMat(0x5b6673, withSuite({ roughness: 0.92, metalness: 0.02, aoMapIntensity: 0.68 }, tex?.dampStone)),
    stoneDark: makeMat(0x333b44, withSuite({ roughness: 0.94, metalness: 0.04, aoMapIntensity: 0.72 }, tex?.dampStone)),
    plaster: makeMat(0xcfc2ac, withSuite({ roughness: 0.9, metalness: 0.0 }, tex?.agedPlaster)),
    plasterAsh: makeMat(0x847662, withSuite({ roughness: 0.95, metalness: 0.0 }, tex?.agedPlaster)),
    wood: makeMat(0x764e2b, withSuite({ roughness: 0.72, metalness: 0.04, clearcoat: 0.1, clearcoatRoughness: 0.65 }, tex?.oakWood)),
    woodDark: makeMat(0x3a2c20, withSuite({ roughness: 0.8, metalness: 0.05 }, tex?.oakWood)),
    woodCharred: makeMat(
      tex ? 0xffffff : 0x1b1614,
      withSuite(
        { roughness: 0.88, metalness: 0.03, emissive: 0xd94b1e, emissiveIntensity: 0.44 },
        tex?.charredWood,
        true
      )
    ),
    brick: makeMat(tex ? 0xffffff : 0x802a21, withSuite({ roughness: 0.92, metalness: 0.02, aoMapIntensity: 0.7 }, tex?.brickMasonry)),
    mortar: makeMat(0x9c8d76, withSuite({ roughness: 0.95, metalness: 0.0 }, tex?.agedPlaster)),
    rope: makeMat(tex ? 0xffffff : 0x9c8660, withSuite({ roughness: 0.94, metalness: 0.0 }, tex?.braidedRope)),
    rug: makeMat(tex ? 0xffffff : 0x5d1714, withSuite({ roughness: 0.95, metalness: 0.0, sheen: 0.35, sheenColor: 0x8d2b24 }, tex?.damaskRug)),
    crimson: makeMat(0xa33324, withSuite({ roughness: 0.76, metalness: 0.02, sheen: 0.55, sheenRoughness: 0.6, sheenColor: 0xd25546 }, tex?.herringboneWool)),
    amberFlame: makeMat(
      0xf4b566,
      withSuite({ roughness: 0.28, emissive: 0xe38538, emissiveIntensity: 1.08, outline: false }, tex?.emissiveGlow, true)
    ),
    iron: makeMat(0x252b34, withSuite({ roughness: 0.42, metalness: 0.84, clearcoat: 0.12 }, tex?.brushedMetal)),
    brass: makeMat(0xd8b66c, withSuite({ roughness: 0.28, metalness: 0.88, clearcoat: 0.16 }, tex?.brushedMetal)),
    paper: makeMat(0xe4dac8, withSuite({ roughness: 0.86, metalness: 0.0 }, tex?.agedParchment ?? tex?.agedPlaster)),
    foliage: makeMat(0x7c9979, withSuite({ roughness: 0.88, metalness: 0.0 }, tex?.leafFoliage ?? tex?.organicFur)),
    moss: makeMat(0x3d4f3e, withSuite({ roughness: 0.94, metalness: 0.0 }, tex?.dampStone)),
    glass: makeMat(0xe8f1f7, {
      roughness: 0.04,
      metalness: 0.02,
      transmission: 0.92,
      ior: 1.52,
      thickness: 0.34,
      clearcoat: 1.0,
      clearcoatRoughness: 0.03,
      envMapIntensity: 1.45,
      transparent: true,
      opacity: 0.28,
      depthWrite: false,
      outline: false,
    }),
    mirrorGlass: makeMat(0x5e6e7e, {
      roughness: 0.04,
      metalness: 0.95,
      clearcoat: 1.0,
      clearcoatRoughness: 0.02,
      envMapIntensity: 1.95,
      outline: false,
    }),
    waterCrystal: makeMat(0x9bc4d8, {
      roughness: 0.05,
      metalness: 0.0,
      transmission: 0.88,
      ior: 1.333,
      thickness: 0.38,
      clearcoat: 0.95,
      clearcoatRoughness: 0.04,
      transparent: true,
      opacity: 0.25,
      depthWrite: false,
      outline: false,
    }),
    moonGlow: makeMat(
      0xdce6f5,
      withSuite({ roughness: 0.22, emissive: 0x9eb8de, emissiveIntensity: 0.72, outline: false }, tex?.emissiveGlow, true)
    ),
    beamBlue: makeMat(0x7c97c2, { transparent: true, opacity: 0.11, outline: false }),
    beamAmber: makeMat(0xe8a454, { transparent: true, opacity: 0.12, outline: false }),
    furBlack: makeMat(0x1a1e25, withSuite({ roughness: 0.82, metalness: 0.04, sheen: 0.28, sheenColor: 0x3b4454 }, tex?.organicFur)),
    furShade: makeMat(0x313942, withSuite({ roughness: 0.84, metalness: 0.04 }, tex?.organicFur)),
    eyeAmber: makeMat(
      0xf4b566,
      withSuite({ roughness: 0.16, emissive: 0xd8b66c, emissiveIntensity: 0.65, clearcoat: 0.9, outline: false }, tex?.emissiveGlow, true)
    ),
    eyeFiery: makeMat(
      0xff3b24,
      withSuite({ roughness: 0.12, emissive: 0xff3b24, emissiveIntensity: 1.75, clearcoat: 0.9, outline: false }, tex?.emissiveGlow, true)
    ),
    scar: makeMat(0x6e382d, withSuite({ roughness: 0.74 }, tex?.organicSkin)),
    mouthRed: makeMat(0xa33324, { roughness: 0.45, emissive: 0x5d1714, emissiveIntensity: 0.38, outline: false }),
    whiteFur: makeMat(0xf5efe4, withSuite({ roughness: 0.84, outline: false }, tex?.organicFur)),
    goldPet: makeMat(0xe38538, withSuite({ roughness: 0.52 }, tex?.organicFur)),
    brownPet: makeMat(0x91643c, withSuite({ roughness: 0.74 }, tex?.organicFur)),
    skinLight: makeMat(0xeed0b4, withSuite({ roughness: 0.68, sheen: 0.18, sheenColor: 0xf4c3a4 }, tex?.organicSkin)),
    skinWarm: makeMat(0xca9974, withSuite({ roughness: 0.68, sheen: 0.18, sheenColor: 0xdfa783 }, tex?.organicSkin)),
    hairDark: makeMat(0x1e1c21, withSuite({ roughness: 0.78, sheen: 0.22, sheenColor: 0x45404b }, tex?.organicFur)),
    hairBrown: makeMat(0x4d382a, withSuite({ roughness: 0.78, sheen: 0.2, sheenColor: 0x6c5240 }, tex?.organicFur)),
    coatDark: makeMat(0x242a32, withSuite({ roughness: 0.88, sheen: 0.18, sheenColor: 0x454e5c }, tex?.herringboneWool)),
    vestBurgundy: makeMat(0x5d1714, withSuite({ roughness: 0.84, sheen: 0.35, sheenColor: 0x8d2b24 }, tex?.velvetFabric ?? tex?.herringboneWool)),
    dressPlum: makeMat(0x4f2720, withSuite({ roughness: 0.86, sheen: 0.3, sheenColor: 0x7a4236 }, tex?.velvetFabric ?? tex?.herringboneWool)),
    apronCream: makeMat(0xcfc2ac, withSuite({ roughness: 0.92, metalness: 0.0 }, tex?.agedParchment ?? tex?.agedPlaster)),
    policeBlue: makeMat(0x1f2d3c, withSuite({ roughness: 0.88, sheen: 0.16, sheenColor: 0x3b5169 }, tex?.herringboneWool)),
    leather: makeMat(
      0x342012,
      withSuite(
        {
          roughness: 0.68,
          metalness: 0.03,
          clearcoat: 0.1,
          clearcoatRoughness: 0.58,
          bumpScale: 0.015,
          normalScale: 0.3,
        },
        tex?.agedPlaster
      )
    ),
    bark: makeMat(tex ? 0xffffff : 0x3c2b1e, withSuite({ roughness: 0.94, metalness: 0.0, aoMapIntensity: 0.75 }, tex?.treeBark ?? tex?.oakWood)),
    leaf: makeMat(tex ? 0xffffff : 0x263827, withSuite({ roughness: 0.84, metalness: 0.0, sheen: 0.18, sheenColor: 0x425b3f }, tex?.leafFoliage ?? tex?.organicFur)),
    cobble: makeMat(tex ? 0xffffff : 0x525a64, withSuite({ roughness: 0.88, metalness: 0.04, aoMapIntensity: 0.7 }, tex?.cobbleStone ?? tex?.dampStone)),
    velvet: makeMat(0x6f1916, withSuite({ roughness: 0.86, metalness: 0.02, sheen: 0.78, sheenRoughness: 0.48, sheenColor: 0xb93e36 }, tex?.velvetFabric ?? tex?.herringboneWool)),
    parchment: makeMat(tex ? 0xffffff : 0xdccaa5, withSuite({ roughness: 0.84, metalness: 0.0 }, tex?.agedParchment ?? tex?.agedPlaster)),
    waterPuddle: makeMat(0x182330, {
      roughness: 0.08,
      metalness: 0.12,
      clearcoat: 0.96,
      clearcoatRoughness: 0.06,
      transparent: true,
      opacity: 0.88,
      outline: false,
    }),
  };
}

function addGroundShadow(
  parent: THREE.Object3D,
  w: number,
  d: number,
  x: number,
  z: number,
  opacity = 0.38,
  rotY = 0
): THREE.Mesh {
  const geo = new THREE.PlaneGeometry(w, d);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x090b0e,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, 0.034, z);
  m.rotation.y = rotY;
  m.renderOrder = 2;
  parent.add(m);
  return m;
}

function addCircleShadow(
  parent: THREE.Object3D,
  r: number,
  x: number,
  z: number,
  opacity = 0.42
): THREE.Mesh {
  const geo = new THREE.CircleGeometry(r, 18);
  geo.rotateX(-Math.PI / 2);
  const mat = new THREE.MeshBasicMaterial({
    color: 0x090b0e,
    transparent: true,
    opacity,
    depthWrite: false,
  });
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, 0.035, z);
  m.renderOrder = 2;
  parent.add(m);
  return m;
}

function makeLightBeamMaterial(hex: number, opacity: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({
    color: hex,
    transparent: true,
    opacity,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
}

function addWallTrimAndBeams(
  group: THREE.Object3D,
  beamMat: THREE.Material,
  bracketMat: THREE.Material,
  yTop = 2.7
) {
  // Architectural joists cantilevered along the back wall (z in -3.05..-1.85 so overhead cameras never get blocked)
  for (const bx of [-3.6, -1.8, 0, 1.8, 3.6]) {
    addBox(group, 0.16, 0.18, 1.28, beamMat, bx, yTop - 0.08, -2.42, { chamfer: 0.02 });
    addBox(group, 0.14, 0.24, 0.18, bracketMat, bx, yTop - 0.26, -2.92, { chamfer: 0.02 });
  }
  addBox(group, 8.75, 0.14, 0.22, beamMat, 0, yTop - 0.05, -2.96, { chamfer: 0.02 });
}

/**
 * Adds a one-sided architectural ceiling whose normal points downward (-Y) into the room.
 * Cameras inside the room see finished plaster/oak rafters instead of an open studio top,
 * while elevated overhead set_overview cameras above yCeiling see cleanly through via backface culling.
 */
function addIndoorCeiling(
  group: THREE.Object3D,
  ceilingMat: THREE.Material,
  beamMat: THREE.Material,
  yCeiling: number,
  width = 8.8,
  depth = 6.4
) {
  const geo = new THREE.PlaneGeometry(width, depth);
  geo.rotateX(Math.PI / 2); // normal faces -Y (downward)
  const ceiling = new THREE.Mesh(geo, ceilingMat);
  ceiling.position.set(0, yCeiling, 0);
  ceiling.receiveShadow = false;
  ceiling.castShadow = false;
  group.add(ceiling);

  const beamGeo = new THREE.PlaneGeometry(width, 0.22);
  beamGeo.rotateX(Math.PI / 2);
  for (const bz of [-2.1, -0.6, 0.9, 2.3]) {
    const beam = new THREE.Mesh(beamGeo, beamMat);
    beam.position.set(0, yCeiling - 0.015, bz);
    beam.receiveShadow = false;
    beam.castShadow = false;
    group.add(beam);
  }
}

function addContouredBarrel(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  height: number,
  bellyR: number,
  mats: StudioMaterials,
  reconstructed: boolean,
  scultaMount?: Omit<Cc0MountOptions, 'targetHeight' | 'replaceChildren'>
) {
  if (reconstructed) {
    const barrel = addDetailedBarrel(parent, x, y, z, height, bellyR, mats, true);
    rivets(barrel, mats.brass, 8, bellyR * 0.94, height * 0.84, 0.017);
    if (scultaMount) {
      attachCc0Model(barrel, 'Barrel_01', {
        ...scultaMount,
        targetHeight: height,
        replaceChildren: [...barrel.children],
      });
    }
    return barrel;
  }
  const barrel = new THREE.Group();
  barrel.position.set(x, y, z);
  parent.add(barrel);
  addCylinder(barrel, bellyR * 0.9, bellyR * 0.9, height, mats.wood, 0, height * 0.5, 0, { segments: 16 });
  addCylinder(barrel, bellyR, bellyR, height * 0.58, mats.wood, 0, height * 0.5, 0, { segments: 16 });
  band(barrel, bellyR * 0.94, 0.024, mats.iron, height * 0.18);
  band(barrel, bellyR * 1.01, 0.024, mats.iron, height * 0.5);
  band(barrel, bellyR * 0.94, 0.024, mats.iron, height * 0.82);
  rivets(barrel, mats.brass, 8, bellyR * 0.96, height * 0.82, 0.017);
  if (scultaMount) {
    attachCc0Model(barrel, 'Barrel_01', {
      ...scultaMount,
      targetHeight: height,
      replaceChildren: [...barrel.children],
    });
  }
  return barrel;
}

export interface SetsController {
  root: THREE.Group;
  updateSets: (opts: {
    t: number;
    setId: SetId;
    showPets: boolean;
    parlorImpoverished: boolean;
    nooseHangingPluto: boolean;
    fireIntensity: number;
    plasterReliefVisible: boolean;
    wallState: 'intact' | 'open' | 'sealed' | 'collapsed';
    wallCollapseProgress: number;
    axeOnFloor: boolean;
    knifeOnFloor?: boolean;
    narratorHeldProp?: string | null;
    visualTier?: NarrativeVisualTier;
    parlorActionImpact?: number;
    parlorBottleDropped?: boolean;
    bottleDropElapsed?: number;
    bottleDropStartPos?: [number, number, number];
    bottleDropRestPos?: [number, number, number];
    actionDustPos?: [number, number, number] | null;
  }) => void;
}

export interface BuildSetsOptions {
  isSoftwareGl?: boolean;
  maxAnisotropy?: number;
  lookPreset?: LookPreset;
  onCc0Attached?: () => void;
}

export function buildAllSets(
  mats: StudioMaterials,
  variant: DioramaVersionMode = 'reconstructed',
  cc0Opts?: BuildSetsOptions
): SetsController {
  const reconstructed = variant === 'reconstructed';
  const canAttachCc0 = Boolean(cc0Opts) && typeof window !== 'undefined';
  const cc0Common = {
    isSoftwareGl: cc0Opts?.isSoftwareGl ?? false,
    maxAnisotropy: cc0Opts?.maxAnisotropy ?? 4,
    lookPreset: cc0Opts?.lookPreset ?? 'cinematic',
    onAttached: cc0Opts?.onCc0Attached,
  };
  const dustMoteMat = new THREE.MeshBasicMaterial({
    color: 0xdce6f5,
    transparent: true,
    opacity: 0.3,
    depthWrite: false,
  });
  const ashParticleMat = new THREE.MeshBasicMaterial({
    color: 0xa29583,
    transparent: true,
    opacity: 0.36,
    depthWrite: false,
  });
  const smokePlumeMat = new THREE.MeshBasicMaterial({
    color: 0x1a1614,
    transparent: true,
    opacity: 0.2,
    depthWrite: false,
  });
  const root = new THREE.Group();

  // Base Diorama Plinth (9.2m x 6.8m x 0.42m) + brass architectural inlay & dark surrounding stage extension
  const slabGroup = new THREE.Group();
  root.add(slabGroup);
  addBox(slabGroup, 9.2, 0.42, 6.8, mats.slab, 0, -0.21, 0, { chamfer: 0.08, chamferBottom: 0.04 });
  addBox(slabGroup, 9.28, 0.06, 6.88, mats.slabTrim, 0, -0.02, 0, { chamfer: 0.02 });
  let skirtMesh: THREE.Mesh | null = null;
  if (reconstructed) {
    addBox(slabGroup, 9.31, 0.018, 6.91, mats.brass, 0, -0.055, 0, { castShadow: false });
    const skirtMat = new THREE.MeshStandardMaterial({
      color: 0x0b0d11,
      roughness: 0.96,
      metalness: 0.02,
      transparent: true,
      opacity: 0.72,
    });
    skirtMesh = new THREE.Mesh(new THREE.RingGeometry(4.6, 15.0, 48).rotateX(-Math.PI / 2), skirtMat);
    skirtMesh.position.set(0, -0.41, 0);
    skirtMesh.receiveShadow = false;
    slabGroup.add(skirtMesh);
  }

  // -------------------------------------------------------------------------
  // 1. CELL SET (Cap I — Condemned Cell, Barred Vault, Volumetric Light Shaft, Chains, Cot, Desk)
  // -------------------------------------------------------------------------
  const cell = new THREE.Group();
  root.add(cell);
  if (reconstructed) {
    addBeveledFlagstones(cell, 8.8, 6.4, mats.stoneDark, mats.slab, 107);
  } else {
    addBox(cell, 8.8, 0.03, 6.4, mats.stoneDark, 0, 0.015, 0);
    for (let gx = -3.2; gx <= 3.2; gx += 1.6) {
      addBox(cell, 0.03, 0.008, 6.2, mats.slab, gx, 0.032, 0, { castShadow: false });
    }
    for (let gz = -2.0; gz <= 2.0; gz += 1.4) {
      addBox(cell, 8.5, 0.008, 0.03, mats.slab, 0, 0.032, gz, { castShadow: false });
    }
  }

  // Stone walls + pilasters + molded stone plinth skirting
  addBox(cell, 8.8, 2.75, 0.28, mats.stone, 0, 1.375, -3.05);
  addBox(cell, 0.28, 2.75, 6.4, mats.stone, -4.25, 1.375, 0);
  addBox(cell, 8.7, 0.45, 0.32, mats.stoneDark, 0, 0.24, -3.03, { chamfer: 0.02 });
  addBox(cell, 0.32, 0.45, 6.3, mats.stoneDark, -4.23, 0.24, 0, { chamfer: 0.02 });
  for (const px of [-3.9, -2.1, 0.6, 3.3]) {
    addBox(cell, 0.34, 2.75, 0.38, mats.stoneDark, px, 1.375, -2.99, { chamfer: 0.02 });
    if (reconstructed) {
      addBox(cell, 0.44, 0.14, 0.46, mats.stone, px, 2.68, -2.97, { chamfer: 0.02 });
      addBox(cell, 0.44, 0.14, 0.46, mats.stone, px, 0.08, -2.97, { chamfer: 0.02 });
    }
  }

  addIndoorCeiling(cell, mats.stoneDark, mats.woodDark, 2.75);

  if (reconstructed) {
    addWallTrimAndBeams(cell, mats.woodDark, mats.stoneDark, 2.72);
    // Subtle flush damp-stone patina panels recessed near floor & plinth corners
    addBox(cell, 1.35, 0.42, 0.03, mats.stoneDark, 2.1, 0.52, -2.9, { chamfer: 0.01, castShadow: false });
    addBox(cell, 0.03, 0.44, 1.45, mats.stoneDark, -4.1, 0.5, -1.45, { chamfer: 0.01, castShadow: false });
  } else {
    addBox(cell, 1.4, 0.8, 0.02, mats.moss, 2.1, 0.55, -2.9, { castShadow: false });
    addBox(cell, 0.02, 0.75, 1.5, mats.moss, -4.09, 0.52, -1.5, { castShadow: false });
  }

  // Heavy Iron-Barred Cell Door on Left Wall
  const cellDoor = new THREE.Group();
  cellDoor.position.set(-4.08, 0, 1.1);
  cell.add(cellDoor);
  addBox(cellDoor, 0.16, 2.28, 1.38, mats.stoneDark, 0, 1.14, 0, { chamfer: 0.02 });
  addBox(cellDoor, 0.09, 2.08, 1.12, mats.iron, 0.03, 1.08, 0);
  for (let bz = -0.38; bz <= 0.38; bz += 0.19) {
    addCylinder(cellDoor, 0.022, 0.022, 1.95, mats.slabTrim, 0.07, 1.08, bz, { segments: 10 });
  }
  addBox(cellDoor, 0.11, 0.11, 1.16, mats.slabTrim, 0.05, 1.08, 0);
  addBox(cellDoor, 0.12, 0.2, 0.15, mats.brass, 0.07, 1.08, 0.42);
  if (reconstructed) {
    // Arched stone lintel + iron hinges & lock ring
    addBox(cellDoor, 0.2, 0.16, 1.52, mats.stone, 0.01, 2.34, 0, { chamfer: 0.03 });
    addCylinder(cellDoor, 0.045, 0.045, 0.018, mats.brass, 0.12, 0.96, 0.42, {
      rotation: [0, 0, Math.PI / 2],
      open: true,
      segments: 12,
    });
  }
  addGroundShadow(cell, 0.7, 1.45, -3.75, 1.1, 0.45);

  // Recessed Barred High Window + Volumetric Light Shaft & Floor Moonlit Patch
  addBox(cell, 1.46, 1.02, 0.42, mats.stoneDark, -1.2, 1.92, -3.05, { chamfer: 0.02 });
  if (reconstructed) {
    addBox(cell, 1.58, 0.12, 0.48, mats.stone, -1.2, 2.46, -3.02, { chamfer: 0.02 });
    addBox(cell, 1.54, 0.1, 0.46, mats.stone, -1.2, 1.38, -3.02, { chamfer: 0.02 });
  }
  addBox(cell, 1.12, 0.74, 0.08, mats.moonGlow, -1.2, 1.92, -3.16, { castShadow: false });
  for (let i = -2; i <= 2; i++) {
    addCylinder(cell, 0.024, 0.024, 0.85, mats.iron, -1.2 + i * 0.22, 1.92, -2.96, { segments: 10 });
  }
  const cellLightPatch = new THREE.Mesh(
    new THREE.PlaneGeometry(1.3, 1.55).rotateX(-Math.PI / 2),
    makeLightBeamMaterial(0x7d98c4, 0.2)
  );
  cellLightPatch.position.set(-1.15, 0.036, -1.15);
  cell.add(cellLightPatch);
  for (let i = -2; i <= 2; i++) {
    addGroundShadow(cell, 0.07, 1.55, -1.15 + i * 0.24, -1.15, 0.56);
  }
  if (reconstructed) {
    const cellBeamGeo = new THREE.CylinderGeometry(0.45, 0.85, 2.45, 16, 1, true);
    const cellBeam = new THREE.Mesh(cellBeamGeo, makeLightBeamMaterial(0x88a8dc, 0.055));
    cellBeam.position.set(-1.18, 1.04, -2.02);
    cellBeam.rotation.set(0.72, 0, 0);
    cellBeam.castShadow = false;
    cellBeam.receiveShadow = false;
    cell.add(cellBeam);
  }

  // Wall Shackles & Swaying Chain
  const shackles = new THREE.Group();
  shackles.position.set(1.75, 1.58, -2.88);
  cell.add(shackles);
  const shackleFallbacks: THREE.Object3D[] = [
    addCylinder(shackles, 0.06, 0.06, 0.045, mats.iron, 0, 0, 0, { rotation: [Math.PI / 2, 0, 0], segments: 12 }),
  ];
  const shackleChain = new THREE.Group();
  shackles.add(shackleChain);
  for (let c = 0; c < 6; c++) {
    shackleFallbacks.push(
      addBox(shackleChain, 0.035, 0.09, 0.025, mats.iron, 0, -0.07 - c * 0.075, 0.02, {
        rotation: [0, (c % 2) * (Math.PI / 2), 0],
      })
    );
  }
  shackleFallbacks.push(
    addCylinder(shackleChain, 0.075, 0.075, 0.035, mats.iron, 0, -0.54, 0.02, { open: true, segments: 12 })
  );
  if (canAttachCc0) {
    attachCc0Model(shackleChain, 'Hero_IronShackles', {
      ...cc0Common,
      targetHeight: 0.58,
      position: [0, -0.55, 0.032],
      rotation: [0, Math.PI, 0],
      replaceChildren: shackleFallbacks,
    });
  }

  // Prisoner Cot / Pallet
  const cot = new THREE.Group();
  cot.position.set(2.35, 0, -1.95);
  cell.add(cot);
  addGroundShadow(cell, 2.0, 1.05, 2.35, -1.95, 0.48);
  addBox(cot, 1.85, 0.12, 0.9, mats.woodDark, 0, 0.34, 0, { chamfer: 0.02 });
  for (const sx of [-0.82, 0.82]) {
    for (const sz of [-0.36, 0.36]) {
      addCylinder(cot, 0.045, 0.038, 0.34, mats.woodDark, sx, 0.17, sz, { segments: 10 });
    }
  }
  addBox(cot, 1.72, 0.11, 0.8, mats.plasterAsh, 0, 0.44, 0, { chamfer: 0.025 });
  addBox(cot, 1.2, 0.12, 0.82, mats.slabTrim, -0.22, 0.46, 0, { chamfer: 0.025 });
  addBox(cot, 0.36, 0.13, 0.56, mats.parchment, 0.65, 0.52, 0, { chamfer: 0.04 });
  addCylinder(cot, 0.06, 0.055, 0.12, mats.slabTrim, -0.55, 0.06, 0.58, { segments: 12 });

  // Writing Desk (y=0.74 top) + Confession Manuscript + Open Journal + Inkwell + Candle
  const desk = new THREE.Group();
  desk.position.set(-0.15, 0, -0.35);
  desk.rotation.y = Math.PI / 2;
  cell.add(desk);
  addGroundShadow(cell, 1.02, 1.65, -0.15, -0.35, 0.48);
  const deskFallbacks: THREE.Object3D[] = [
    addBox(desk, 1.48, 0.075, 0.84, mats.wood, 0, 0.74, 0, { chamfer: 0.02 }),
    addBox(desk, 1.32, 0.13, 0.7, mats.woodDark, 0, 0.65, 0),
    addBox(desk, 0.05, 0.05, 0.025, mats.brass, 0, 0.65, 0.36),
  ];
  for (const sx of [-0.62, 0.62]) {
    for (const sz of [-0.32, 0.32]) {
      deskFallbacks.push(addCylinder(desk, 0.045, 0.038, 0.72, mats.woodDark, sx, 0.36, sz, { segments: 10 }));
    }
  }
  const manuscriptPad = addBox(desk, 0.48, 0.025, 0.34, mats.parchment, 0.04, 0.79, 0.05, {
    rotation: [0, 0.08, 0],
    castShadow: false,
  });
  const loosePage = addBox(desk, 0.36, 0.008, 0.25, mats.whiteFur, 0.08, 0.808, 0.06, {
    rotation: [0, -0.05, 0],
    castShadow: false,
  });
  const deskBookRed = addBox(desk, 0.28, 0.05, 0.22, mats.vestBurgundy, -0.46, 0.805, 0.15, {
    rotation: [0, 0.22, 0],
    chamfer: 0.01,
  });
  const deskBookLeather = addBox(desk, 0.25, 0.04, 0.2, mats.leather, -0.45, 0.85, 0.14, {
    rotation: [0, 0.08, 0],
    chamfer: 0.01,
  });
  const deskScroll = addCylinder(desk, 0.028, 0.028, 0.32, mats.parchment, -0.42, 0.81, -0.16, {
    rotation: [0, 0.4, Math.PI / 2],
    segments: 12,
  });
  deskFallbacks.push(addCylinder(desk, 0.042, 0.054, 0.075, mats.iron, -0.26, 0.815, -0.16, { segments: 12 }));
  // Brass candlestick, tapered wax flame & prisoner tin mug
  deskFallbacks.push(addCylinder(desk, 0.065, 0.082, 0.025, mats.brass, 0.48, 0.79, -0.18, { segments: 14 }));
  deskFallbacks.push(addCylinder(desk, 0.03, 0.035, 0.18, mats.paper, 0.48, 0.88, -0.18, { segments: 12 }));
  const cellCandleFlame = addCylinder(desk, 0.003, 0.022, 0.075, mats.amberFlame, 0.48, 1.005, -0.18, {
    segments: 8,
    castShadow: false,
  });
  if (canAttachCc0) {
    attachCc0Model(desk, 'Hero_WritingDesk', {
      ...cc0Common,
      targetHeight: 0.82,
      replaceChildren: deskFallbacks,
      onAttached: () => {
        manuscriptPad.position.y = 0.777;
        loosePage.position.y = 0.794;
        deskBookRed.position.y = 0.785;
        deskBookLeather.position.y = 0.83;
        deskScroll.position.set(0.38, 0.788, 0.16);
        cellCandleFlame.position.set(-0.51, 0.855, -0.2);
        cc0Common.onAttached?.();
      },
    });
  }
  if (reconstructed) {
    // Iron wall shelf beside cot holding tin bowl and water pitcher
    addBox(cell, 0.68, 0.04, 0.28, mats.woodDark, 3.6, 0.86, -2.86, { chamfer: 0.01 });
    addCylinder(cell, 0.085, 0.065, 0.08, mats.iron, 3.45, 0.92, -2.84, { segments: 12 });
    addCylinder(cell, 0.065, 0.085, 0.2, mats.stone, 3.74, 0.98, -2.84, { segments: 12 });
    addBox(cell, 0.03, 0.12, 0.06, mats.stone, 3.82, 0.99, -2.84);
  }

  // Wooden chair at x=-0.92 facing +X toward desk (seat y=0.45 matching seated narrator y=-0.32)
  const cellChair = new THREE.Group();
  cellChair.position.set(-0.92, 0, -0.35);
  cellChair.rotation.y = Math.PI / 2;
  cell.add(cellChair);
  addGroundShadow(cell, 0.64, 0.62, -0.92, -0.35, 0.42);
  const cellChairFallbacks: THREE.Object3D[] = [];
  cellChairFallbacks.push(addBox(cellChair, 0.52, 0.055, 0.5, mats.woodDark, 0, 0.45, 0, { chamfer: 0.015 }));
  cellChairFallbacks.push(addBox(cellChair, 0.5, 0.54, 0.055, mats.woodDark, 0, 0.75, -0.22, { chamfer: 0.015 }));
  for (const sx of [-0.21, 0.21]) {
    for (const sz of [-0.2, 0.2]) {
      cellChairFallbacks.push(addCylinder(cellChair, 0.032, 0.028, 0.44, mats.woodDark, sx, 0.22, sz, { segments: 8 }));
    }
  }
  if (canAttachCc0) {
    attachCc0Model(cellChair, 'WoodenChair_01', {
      ...cc0Common,
      targetHeight: 0.96,
      rotation: [0, Math.PI, 0],
      replaceChildren: cellChairFallbacks,
    });
  }

  // Translucent micro dust motes drifting in cell moonbeam (never opaque balls)
  const cellMotes: { mesh: THREE.Mesh; x0: number; y0: number; z0: number; phase: number }[] = [];
  if (reconstructed) {
    const randCell = mulberry32(19);
    for (let m = 0; m < 16; m++) {
      const x0 = -1.7 + randCell() * 1.4;
      const y0 = 0.4 + randCell() * 1.8;
      const z0 = -2.3 + randCell() * 1.8;
      const mote = addSphere(cell, 0.0055, dustMoteMat, x0, y0, z0, [1, 1, 1], { castShadow: false });
      cellMotes.push({ mesh: mote, x0, y0, z0, phase: randCell() * 6.28 });
    }
    cell.add(buildExtendedWorldEnvironment('interior_cell', mats, { isOutdoor: false, seed: 109 }));
  }

  // -------------------------------------------------------------------------
  // 2. PARLOR SET (Cap II, III, VIII — Rich Home vs Impoverished Ruin)
  // -------------------------------------------------------------------------
  const parlor = new THREE.Group();
  root.add(parlor);
  const richDecor = new THREE.Group();
  parlor.add(richDecor);
  const poorDecor = new THREE.Group();
  parlor.add(poorDecor);

  let pendulumPivot: THREE.Group;
  let hearthFlame: THREE.Group;
  let sideTable: THREE.Group;
  let goldfish: THREE.Object3D;

  if (reconstructed) {
    addBeveledFloorboards(parlor, 8.8, 6.4, mats.woodDark, mats.slab, 202);
    addParlorWallsAndWindow(parlor, mats);
    addWallTrimAndBeams(parlor, mats.woodDark, mats.wood, 2.74);
    addIndoorCeiling(parlor, mats.plaster, mats.woodDark, 2.75);

    // Ornate Gilded Painting between recessed window & brick hearth (x=-0.65)
    const wallPaintingMount = new THREE.Group();
    wallPaintingMount.position.set(-0.65, 1.24, -2.89);
    richDecor.add(wallPaintingMount);
    const frameFallbacks: THREE.Object3D[] = [
      addBox(wallPaintingMount, 0.88, 1.08, 0.07, mats.brass, 0, 0.54, 0, { chamfer: 0.02 }),
      addBox(wallPaintingMount, 0.68, 0.86, 0.08, mats.woodDark, 0, 0.54, 0.01),
    ];
    if (typeof document !== 'undefined') {
      const paintingTex = createProceduralPaintingTexture(
        1843,
        cc0Common.lookPreset === 'pixel' || cc0Common.lookPreset === 'pixel-stroke' ? 'nearest' : 'anisotropic'
      );
      const paintingMat = new THREE.MeshStandardMaterial({
        map: paintingTex,
        roughness: 0.62,
        metalness: 0.04,
      });
      const canvasPlane = new THREE.Mesh(new THREE.PlaneGeometry(0.6, 0.78), paintingMat);
      canvasPlane.position.set(0, 0.54, 0.048);
      wallPaintingMount.add(canvasPlane);
      frameFallbacks.push(canvasPlane);
    }
    if (canAttachCc0) {
      attachCc0Model(wallPaintingMount, 'fancy_picture_frame_01', {
        ...cc0Common,
        targetHeight: 0.92,
        position: [0, 0.08, 0.02],
        rotation: [0, Math.PI, 0],
        replaceChildren: frameFallbacks,
      });
      const parlorChair = new THREE.Group();
      parlorChair.position.set(-2.65, 0, -0.05);
      parlorChair.rotation.y = 1.05;
      richDecor.add(parlorChair);
      addGroundShadow(richDecor, 0.62, 0.62, -2.65, -0.05, 0.38, 1.05);
      attachCc0Model(parlorChair, 'WoodenChair_01', {
        ...cc0Common,
        targetHeight: 1.02,
        rotation: [0, Math.PI, 0],
      });
      attachCc0Model(richDecor, 'mantel_clock_01', {
        ...cc0Common,
        targetHeight: 0.36,
        position: [1.5, 1.725, -2.44],
        rotation: [0, Math.PI, 0],
      });
    }

    // Reconstructed Hollow Bookcase + Protruding Books, Grandfather Clock, Wingback Chair & Fringed Rug
    addGroundShadow(richDecor, 0.62, 1.55, -3.9, -0.35, 0.45);
    addHollowBookcaseWithBooks(richDecor, mats);

    addGroundShadow(richDecor, 0.72, 0.62, 3.45, -2.45, 0.46);
    const clockBuilt = addReconstructedGrandfatherClock(richDecor, mats, cc0Common.lookPreset);
    pendulumPivot = clockBuilt.pendulumPivot;
    if (canAttachCc0) {
      attachCc0Model(clockBuilt.clockGroup, 'Hero_GrandfatherClock', {
        ...cc0Common,
        targetHeight: 2.22,
        replaceChildren: [...clockBuilt.clockGroup.children],
      });
    }

    addGroundShadow(parlor, 2.3, 1.1, 1.5, -2.45, 0.46);
    const flameRef = { group: new THREE.Group() };
    addReconstructedFireplace(parlor, mats, flameRef, richDecor);
    hearthFlame = flameRef.group;

    addGroundShadow(parlor, 1.05, 1.05, -1.7, -1.2, 0.45, 0.5);
    addGroundShadow(parlor, 0.56, 0.46, -1.25, -0.58, 0.36, 0.5);
    addWingbackArmchairAndRug(parlor, mats, richDecor);

    addGroundShadow(parlor, 0.85, 0.85, 2.85, -1.35, 0.44);
    const tableBuilt = addCrystalFishbowlAndSideTable(parlor, mats);
    sideTable = tableBuilt.sideTable;
    goldfish = tableBuilt.goldfish;

    // Brass wall sconce on left plaster pier (clear of bookcase)
    const parlorSconce = new THREE.Group();
    parlorSconce.position.set(-4.08, 1.78, 1.25);
    parlor.add(parlorSconce);
    addBox(parlorSconce, 0.04, 0.22, 0.12, mats.brass, 0, 0, 0, { chamfer: 0.008 });
    addBox(parlorSconce, 0.14, 0.025, 0.025, mats.brass, 0.08, -0.02, 0);
    addCylinder(parlorSconce, 0.04, 0.045, 0.02, mats.brass, 0.15, 0.0, 0, { segments: 12 });
    addCylinder(parlorSconce, 0.012, 0.013, 0.09, mats.parchment, 0.15, 0.055, 0, { segments: 10 });
    addCylinder(parlorSconce, 0.003, 0.012, 0.045, mats.amberFlame, 0.15, 0.118, 0, { segments: 8, castShadow: false });
  } else {
    addBox(parlor, 8.8, 0.03, 6.4, mats.woodDark, 0, 0.015, 0);
    for (let gz = -2.4; gz <= 2.4; gz += 0.8) {
      addBox(parlor, 8.5, 0.006, 0.025, mats.slab, 0, 0.031, gz, { castShadow: false });
    }
    addBox(parlor, 8.8, 2.75, 0.24, mats.plaster, 0, 1.375, -3.05);
    addBox(parlor, 0.24, 2.75, 6.4, mats.plaster, -4.25, 1.375, 0);
    addIndoorCeiling(parlor, mats.plaster, mats.woodDark, 2.75);
    addBox(parlor, 8.84, 0.12, 0.32, mats.woodDark, 0, 2.7, -3.02, { chamfer: 0.02 });
    addBox(parlor, 0.32, 0.12, 6.44, mats.woodDark, -4.22, 2.7, 0, { chamfer: 0.02 });
    addBox(parlor, 8.76, 0.86, 0.28, mats.wood, 0, 0.44, -3.02, { chamfer: 0.02 });
    addBox(parlor, 0.28, 0.86, 6.36, mats.wood, -4.22, 0.44, 0, { chamfer: 0.02 });

    const parlorWin = new THREE.Group();
    parlorWin.position.set(-2.4, 1.55, -2.92);
    parlor.add(parlorWin);
    addBox(parlorWin, 1.32, 1.54, 0.14, mats.woodDark, 0, 0, 0, { chamfer: 0.02 });
    addBox(parlorWin, 1.06, 1.32, 0.06, mats.policeBlue, 0, 0, -0.02, { castShadow: false });
    addBox(parlorWin, 0.04, 1.32, 0.08, mats.woodDark, 0, 0, 0.02);
    addBox(parlorWin, 1.06, 0.04, 0.08, mats.woodDark, 0, 0.18, 0.02);
    addBox(parlorWin, 0.24, 1.65, 0.14, mats.crimson, -0.6, -0.04, 0.05);
    addBox(parlorWin, 0.24, 1.65, 0.14, mats.crimson, 0.6, -0.04, 0.05);

    addBox(richDecor, 4.6, 0.025, 3.3, mats.rug, 0, 0.042, 0.25, {
      receiveShadow: true,
      castShadow: false,
      skipWorldUvScale: true,
    });
    const wallPaintingMount = new THREE.Group();
    wallPaintingMount.position.set(-0.45, 1.24, -2.84);
    richDecor.add(wallPaintingMount);
    const classicFrameFallbacks: THREE.Object3D[] = [
      addBox(wallPaintingMount, 0.88, 1.08, 0.07, mats.brass, 0, 0.54, 0, { chamfer: 0.02 }),
      addBox(wallPaintingMount, 0.68, 0.86, 0.08, mats.woodDark, 0, 0.54, 0.01),
    ];
    if (canAttachCc0) {
      attachCc0Model(wallPaintingMount, 'fancy_picture_frame_01', {
        ...cc0Common,
        targetHeight: 0.92,
        position: [0, 0.08, 0.02],
        rotation: [0, Math.PI, 0],
        replaceChildren: classicFrameFallbacks,
      });
      const parlorChairClassic = new THREE.Group();
      parlorChairClassic.position.set(-2.65, 0, -0.05);
      parlorChairClassic.rotation.y = 1.05;
      richDecor.add(parlorChairClassic);
      attachCc0Model(parlorChairClassic, 'WoodenChair_01', {
        ...cc0Common,
        targetHeight: 1.02,
        rotation: [0, Math.PI, 0],
      });
      attachCc0Model(richDecor, 'mantel_clock_01', {
        ...cc0Common,
        targetHeight: 0.36,
        position: [1.5, 1.72, -2.44],
        rotation: [0, Math.PI, 0],
      });
    }
    addBox(richDecor, 1.18, 0.8, 0.05, mats.brass, 1.5, 2.1, -2.89, { chamfer: 0.02 });
    addBox(richDecor, 0.98, 0.62, 0.06, mats.slab, 1.5, 2.1, -2.875);
    addBox(richDecor, 0.96, 0.6, 0.04, mats.glass, 1.5, 2.1, -2.85, { castShadow: false });
    addCylinder(richDecor, 0.04, 0.05, 0.14, mats.brass, 0.65, 1.78, -2.55, { segments: 12 });
    addCylinder(richDecor, 0.04, 0.05, 0.14, mats.brass, 2.35, 1.78, -2.55, { segments: 12 });

    const bookcase = new THREE.Group();
    bookcase.position.set(-3.9, 0, -0.35);
    richDecor.add(bookcase);
    addGroundShadow(richDecor, 0.62, 1.55, -3.9, -0.35, 0.45);
    addBox(bookcase, 0.42, 2.15, 1.38, mats.woodDark, 0, 1.075, 0, { chamfer: 0.02 });
    for (const sy of [0.45, 0.95, 1.45, 1.95]) {
      addBox(bookcase, 0.45, 0.05, 1.32, mats.wood, 0.02, sy, 0);
      if (sy < 1.9) {
        for (let b = -4; b <= 4; b++) {
          const bMat = b % 3 === 0 ? mats.vestBurgundy : b % 2 === 0 ? mats.leather : mats.policeBlue;
          addBox(bookcase, 0.24, 0.34 + ((Math.abs(b) * 3) % 4) * 0.02, 0.11, bMat, 0.06, sy + 0.19, b * 0.13, {
            rotation: b === 3 && sy === 1.45 ? [0.18, 0, 0] : [0, 0, 0],
          });
        }
      }
    }

    const clockGroup = new THREE.Group();
    clockGroup.position.set(3.45, 0, -2.45);
    richDecor.add(clockGroup);
    addGroundShadow(richDecor, 0.72, 0.62, 3.45, -2.45, 0.46);
    addBox(clockGroup, 0.56, 2.15, 0.44, mats.woodDark, 0, 1.075, 0, { chamfer: 0.03 });
    addBox(clockGroup, 0.42, 0.92, 0.06, mats.slab, 0, 0.82, 0.2, { castShadow: false });
    addCylinder(clockGroup, 0.18, 0.18, 0.05, mats.parchment, 0, 1.72, 0.22, { rotation: [Math.PI / 2, 0, 0], segments: 20 });
    addBox(clockGroup, 0.02, 0.12, 0.02, mats.iron, 0, 1.77, 0.25, { castShadow: false });
    addBox(clockGroup, 0.09, 0.02, 0.02, mats.iron, 0.04, 1.72, 0.25, { castShadow: false });
    pendulumPivot = new THREE.Group();
    pendulumPivot.position.set(0, 1.24, 0.23);
    clockGroup.add(pendulumPivot);
    addCylinder(pendulumPivot, 0.012, 0.012, 0.62, mats.brass, 0, -0.31, 0, { segments: 6 });
    addCylinder(pendulumPivot, 0.08, 0.08, 0.03, mats.brass, 0, -0.62, 0, { rotation: [Math.PI / 2, 0, 0], segments: 14 });
    if (canAttachCc0) {
      attachCc0Model(clockGroup, 'Hero_GrandfatherClock', {
        ...cc0Common,
        targetHeight: 2.22,
        replaceChildren: [...clockGroup.children],
      });
    }

    const hearth = new THREE.Group();
    hearth.position.set(1.5, 0, -2.6);
    parlor.add(hearth);
    addGroundShadow(parlor, 2.3, 1.1, 1.5, -2.45, 0.46);
    addBox(hearth, 2.05, 1.62, 0.76, mats.brick, 0, 0.81, 0, { chamfer: 0.02 });
    addBox(hearth, 2.32, 0.14, 0.92, mats.woodDark, 0, 1.64, 0.04, { chamfer: 0.03 });
    addBox(hearth, 1.12, 0.96, 0.45, mats.slab, 0, 0.5, 0.22);
    addBox(hearth, 1.55, 0.05, 0.55, mats.stoneDark, 0, 0.025, 0.58, { chamfer: 0.015 });
    addCylinder(hearth, 0.075, 0.08, 0.68, mats.woodDark, 0, 0.14, 0.3, { rotation: [0, 0.15, Math.PI / 2], segments: 10 });
    addCylinder(hearth, 0.065, 0.07, 0.62, mats.wood, 0, 0.21, 0.26, { rotation: [0.1, -0.25, Math.PI / 2], segments: 10 });
    for (let g = -2; g <= 2; g++) {
      addBox(hearth, 0.03, 0.16, 0.04, mats.iron, g * 0.18, 0.12, 0.44);
    }
    hearthFlame = new THREE.Group();
    hearthFlame.position.set(0, 0.22, 0.34);
    hearth.add(hearthFlame);
    addBox(hearthFlame, 0.56, 0.05, 0.24, mats.woodCharred, 0, 0.01, 0, { chamfer: 0.015, castShadow: false });
    addSphere(hearthFlame, 0.12, mats.amberFlame, 0, 0.08, 0.02, [1.8, 0.65, 1.0], { castShadow: false });
    for (const [fx, fr, fh, matF] of [
      [0, 0.13, 0.42, mats.amberFlame],
      [-0.15, 0.095, 0.3, mats.mouthRed],
      [0.15, 0.098, 0.32, mats.amberFlame],
      [-0.07, 0.08, 0.35, mats.mouthRed],
      [0.08, 0.075, 0.28, mats.amberFlame],
    ] as [number, number, number, THREE.Material][]) {
      addCylinder(hearthFlame, 0.006, fr, fh, matF, fx, fh * 0.46, 0, { segments: 7, castShadow: false });
    }
    addCylinder(hearth, 0.14, 0.16, 0.04, mats.iron, -1.25, 0.02, 0.35, { segments: 12 });
    addCylinder(hearth, 0.018, 0.018, 0.82, mats.iron, -1.25, 0.43, 0.35, { segments: 8 });
    addCylinder(hearth, 0.012, 0.012, 0.68, mats.brass, -1.16, 0.38, 0.35, { segments: 6 });

    const chair = new THREE.Group();
    chair.position.set(-1.7, 0, -1.2);
    chair.rotation.y = 0.5;
    parlor.add(chair);
    addGroundShadow(parlor, 1.05, 1.05, -1.7, -1.2, 0.45, 0.5);
    addBox(chair, 0.86, 0.34, 0.82, mats.velvet, 0, 0.23, 0, { chamfer: 0.05 });
    addBox(chair, 0.86, 0.88, 0.22, mats.velvet, 0, 0.72, -0.32, { chamfer: 0.05 });
    for (const s of [-1, 1]) {
      addBox(chair, 0.16, 0.54, 0.78, mats.velvet, s * 0.36, 0.45, 0, { chamfer: 0.04 });
      addCylinder(chair, 0.045, 0.032, 0.16, mats.woodDark, s * 0.35, 0.08, 0.32, { segments: 10 });
      addCylinder(chair, 0.045, 0.032, 0.16, mats.woodDark, s * 0.35, 0.08, -0.32, { segments: 10 });
    }
    addBox(chair, 0.46, 0.18, 0.36, mats.vestBurgundy, 0.15, 0.14, 0.78, { chamfer: 0.04 });
    addGroundShadow(parlor, 0.56, 0.46, -1.25, -0.58, 0.36, 0.5);

    sideTable = new THREE.Group();
    sideTable.position.set(2.85, 0, -1.35);
    parlor.add(sideTable);
    addGroundShadow(parlor, 0.85, 0.85, 2.85, -1.35, 0.44);
    addCylinder(sideTable, 0.4, 0.4, 0.05, mats.wood, 0, 0.72, 0, { segments: 20 });
    addCylinder(sideTable, 0.05, 0.08, 0.7, mats.woodDark, 0, 0.36, 0, { segments: 12 });
    addCylinder(sideTable, 0.24, 0.28, 0.04, mats.woodDark, 0, 0.02, 0, { segments: 16 });
    addCylinder(sideTable, 0.06, 0.09, 0.2, mats.glass, -0.2, 0.84, 0.14, { segments: 14 });
    addCylinder(sideTable, 0.025, 0.03, 0.1, mats.vestBurgundy, -0.2, 0.79, 0.14, { segments: 12 });
    addCylinder(sideTable, 0.036, 0.026, 0.09, mats.glass, -0.04, 0.79, 0.22, { segments: 12 });
    addSphere(sideTable, 0.19, mats.glass, 0.1, 0.91, -0.06, [1, 0.9, 1], { castShadow: false });
    goldfish = addSphere(sideTable, 0.042, mats.goldPet, 0.1, 0.91, -0.06, [1.5, 0.8, 0.6], { castShadow: false });
  }

  // Impoverished Deterioration Group (Cap VIII)
  addBox(poorDecor, 1.6, 0.9, 0.03, mats.plasterAsh, -0.2, 1.5, -2.9, { castShadow: false });
  addBox(poorDecor, 1.1, 0.65, 0.03, mats.brick, 0.1, 1.35, -2.89, { castShadow: false });
  const brokenStool = new THREE.Group();
  brokenStool.position.set(-2.3, 0.18, 0.7);
  brokenStool.rotation.set(1.25, 0.4, 0.35);
  poorDecor.add(brokenStool);
  addCylinder(brokenStool, 0.22, 0.22, 0.05, mats.woodDark, 0, 0.2, 0, { segments: 12 });
  addCylinder(brokenStool, 0.03, 0.03, 0.38, mats.woodDark, -0.12, 0, 0.1, { segments: 8 });
  addCylinder(brokenStool, 0.03, 0.03, 0.38, mats.woodDark, 0.12, 0, -0.1, { segments: 8 });
  addGroundShadow(poorDecor, 0.7, 0.55, -2.3, 0.7, 0.38);
  addCylinder(poorDecor, 0.05, 0.055, 0.24, mats.foliage, 1.85, 0.08, 1.1, { rotation: [Math.PI / 2, 0.3, 0.6], segments: 10 });

  // Household Pets Group (Cap II–III)
  const petsGroup = new THREE.Group();
  parlor.add(petsGroup);

  const cage = new THREE.Group();
  cage.position.set(-3.05, 0, -1.75);
  petsGroup.add(cage);
  addGroundShadow(petsGroup, 0.62, 0.62, -3.05, -1.75, 0.38);
  addCylinder(cage, 0.22, 0.26, 0.05, mats.woodDark, 0, 0.025, 0, { segments: 16 });
  addCylinder(cage, 0.03, 0.04, 1.15, mats.brass, 0, 0.6, 0, { segments: 10 });
  const cageBasket = new THREE.Group();
  cageBasket.position.set(0, 1.18, 0);
  cage.add(cageBasket);
  addCylinder(cageBasket, 0.26, 0.26, 0.04, mats.brass, 0, 0, 0, { segments: 16 });
  addCylinder(cageBasket, 0.05, 0.26, 0.1, mats.brass, 0, 0.48, 0, { segments: 16 });
  for (let b = 0; b < 10; b++) {
    const a = (b / 10) * Math.PI * 2;
    addCylinder(cageBasket, 0.008, 0.008, 0.45, mats.brass, Math.cos(a) * 0.22, 0.22, Math.sin(a) * 0.22, { segments: 6 });
  }
  const cageBird = addSphere(cageBasket, 0.055, mats.goldPet, 0, 0.2, 0, [1.25, 0.85, 0.85], { castShadow: false });
  if (reconstructed) {
    addCylinder(cageBasket, 0.002, 0.012, 0.03, mats.amberFlame, 0.072, 0.21, 0, {
      rotation: [0, 0, -Math.PI / 2],
      segments: 6,
      castShadow: false,
    });
    addBox(cageBasket, 0.05, 0.012, 0.03, mats.goldPet, -0.075, 0.19, 0, { rotation: [0, 0, -0.25], castShadow: false });
  }

  const dog = new THREE.Group();
  dog.position.set(2.35, 0, 0.55);
  dog.rotation.y = -0.7;
  petsGroup.add(dog);
  addGroundShadow(petsGroup, 0.58, 0.82, 2.35, 0.55, 0.4, -0.7);
  let dogTail: THREE.Object3D;
  if (reconstructed) {
    // Contoured torso spine via tapered tube + sculpted skull/muzzle/floppy ears/legs & paws
    const dogBody = makeTube(
      [
        new THREE.Vector3(0, 0.24, -0.24),
        new THREE.Vector3(0, 0.23, -0.04),
        new THREE.Vector3(0, 0.25, 0.16),
        new THREE.Vector3(0, 0.34, 0.24),
      ],
      0.135,
      mats.brownPet,
      { segments: 12, radialSegments: 12, endRadius: 0.095 }
    );
    dog.add(dogBody);
    addSphere(dog, 0.11, mats.brownPet, 0, 0.39, 0.27, [0.92, 0.9, 1.05]);
    addSphere(dog, 0.062, mats.brownPet, 0, 0.36, 0.38, [0.85, 0.68, 1.18]);
    addSphere(dog, 0.02, mats.furBlack, 0, 0.375, 0.445);
    addCylinder(dog, 0.075, 0.082, 0.036, mats.crimson, 0, 0.31, 0.19, { rotation: [0.48, 0, 0], segments: 14 });
    for (const s of [-1, 1]) {
      const ear = makeRibbonLockGeometry(
        [
          [s * 0.085, 0.42, 0.26],
          [s * 0.115, 0.35, 0.25],
          [s * 0.1, 0.27, 0.26],
        ],
        { width: 0.055, thickness: 0.018, startTaper: 0.7, endTaper: 0.45, segments: 6 }
      );
      dog.add(new THREE.Mesh(ear, mats.woodDark));
    }
    dogTail = makeTube(
      [
        new THREE.Vector3(0, 0.26, -0.24),
        new THREE.Vector3(0, 0.34, -0.34),
        new THREE.Vector3(0, 0.42, -0.4),
      ],
      0.028,
      mats.brownPet,
      { segments: 8, radialSegments: 8, endRadius: 0.012 }
    );
    dog.add(dogTail);
    for (const [lx, lz] of [[-0.095, 0.16], [0.095, 0.16], [-0.095, -0.17], [0.095, -0.17]]) {
      addCylinder(dog, 0.032, 0.024, 0.22, mats.brownPet, lx, 0.11, lz, { segments: 10 });
      addSphere(dog, 0.03, mats.brownPet, lx, 0.022, lz + 0.018, [0.95, 0.65, 1.25]);
    }
  } else {
    addSphere(dog, 0.2, mats.brownPet, 0, 0.24, 0, [0.85, 0.85, 1.5]);
    addSphere(dog, 0.12, mats.brownPet, 0, 0.38, 0.26, [0.9, 0.9, 1.1]);
    addBox(dog, 0.05, 0.12, 0.07, mats.woodDark, -0.1, 0.36, 0.24, { chamfer: 0.01 });
    addBox(dog, 0.05, 0.12, 0.07, mats.woodDark, 0.1, 0.36, 0.24, { chamfer: 0.01 });
    dogTail = addCylinder(dog, 0.02, 0.032, 0.26, mats.brownPet, 0, 0.33, -0.32, {
      rotation: [-0.8, 0, 0],
      segments: 8,
    });
    for (const [lx, lz] of [[-0.1, 0.16], [0.1, 0.16], [-0.1, -0.16], [0.1, -0.16]]) {
      addCylinder(dog, 0.035, 0.03, 0.22, mats.brownPet, lx, 0.11, lz, { segments: 8 });
    }
  }

  const rabbits: THREE.Group[] = [];
  for (const [rx, rz] of [[-2.6, 1.1], [-2.25, 1.35]]) {
    const rab = new THREE.Group();
    rab.position.set(rx, 0, rz);
    petsGroup.add(rab);
    addCircleShadow(petsGroup, 0.18, rx, rz, 0.36);
    addSphere(rab, 0.085, mats.whiteFur, 0, 0.085, 0, [0.88, 0.82, 1.25]);
    addSphere(rab, 0.052, mats.whiteFur, 0, 0.155, 0.082, [0.9, 0.88, 1.08]);
    addCylinder(rab, 0.011, 0.017, 0.095, mats.whiteFur, -0.024, 0.23, 0.068, {
      rotation: [-0.15, 0, 0.14],
      segments: 8,
    });
    addCylinder(rab, 0.011, 0.017, 0.095, mats.whiteFur, 0.024, 0.23, 0.068, {
      rotation: [-0.15, 0, -0.14],
      segments: 8,
    });
    if (reconstructed) {
      addSphere(rab, 0.028, mats.whiteFur, 0, 0.075, -0.105);
      addSphere(rab, 0.008, mats.mouthRed, 0, 0.158, 0.135, [1, 0.8, 0.8], { castShadow: false });
    }
    rabbits.push(rab);
  }

  const monkey = new THREE.Group();
  monkey.position.set(-3.2, 0, 0.45);
  petsGroup.add(monkey);
  addCircleShadow(petsGroup, 0.26, -3.2, 0.45, 0.38);
  addCylinder(monkey, 0.03, 0.03, 0.72, mats.woodDark, 0, 0.36, 0, { segments: 10 });
  addBox(monkey, 0.4, 0.04, 0.05, mats.wood, 0, 0.72, 0, { chamfer: 0.008 });
  const monkeyBody = new THREE.Group();
  monkeyBody.position.set(0, 0.74, 0);
  monkey.add(monkeyBody);
  addSphere(monkeyBody, 0.095, mats.brownPet, 0, 0.12, 0, [0.85, 1.12, 0.85]);
  addSphere(monkeyBody, 0.07, mats.skinWarm, 0, 0.255, 0.024, [0.95, 0.95, 1.05]);
  if (reconstructed) {
    addSphere(monkeyBody, 0.024, mats.skinWarm, -0.07, 0.26, 0.01, [0.45, 1, 0.8]);
    addSphere(monkeyBody, 0.024, mats.skinWarm, 0.07, 0.26, 0.01, [0.45, 1, 0.8]);
    const mTail = makeTube(
      [
        new THREE.Vector3(0, 0.05, -0.05),
        new THREE.Vector3(0.05, -0.06, -0.16),
        new THREE.Vector3(0.02, -0.18, -0.12),
      ],
      0.016,
      mats.brownPet,
      { segments: 10, radialSegments: 7, endRadius: 0.01 }
    );
    monkeyBody.add(mTail);
  } else {
    addCylinder(monkeyBody, 0.016, 0.02, 0.32, mats.brownPet, 0, 0.02, -0.14, { rotation: [-0.9, 0, 0], segments: 8 });
  }

  const parlorKnife = new THREE.Group();
  parlorKnife.position.set(0.35, 0.055, 0.55);
  parlorKnife.rotation.set(0, 0.65, Math.PI / 2);
  parlor.add(parlorKnife);
  const parlorKnifeFallbacks: THREE.Object3D[] = [
    addCylinder(parlorKnife, 0.013, 0.014, 0.12, mats.woodDark, 0, 0, 0, { rotation: [Math.PI / 2, 0, 0], segments: 10 }),
    addBox(parlorKnife, 0.026, 0.032, 0.014, mats.brass, 0, 0, 0.062, { chamfer: 0.003 }),
    addBox(parlorKnife, 0.005, 0.022, 0.145, mats.iron, 0, 0, 0.135, { chamfer: 0.002 }),
  ];
  if (canAttachCc0) {
    attachCc0Model(parlorKnife, 'Hero_PocketKnife', {
      ...cc0Common,
      targetHeight: 0.245,
      position: [0, 0, -0.02],
      rotation: [Math.PI / 2, 0, 0],
      replaceChildren: parlorKnifeFallbacks,
    });
  }
  const parlorDroppedBottle = new THREE.Group();
  const droppedLathe = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.048, 0),
      new THREE.Vector2(0.05, 0.16),
      new THREE.Vector2(0.022, 0.21),
      new THREE.Vector2(0.016, 0.28),
      new THREE.Vector2(0.022, 0.295),
    ],
    16
  );
  const droppedBottleBody = new THREE.Mesh(droppedLathe, mats.foliage);
  droppedBottleBody.position.set(0, -0.11, 0);
  droppedBottleBody.castShadow = true;
  parlorDroppedBottle.add(droppedBottleBody);
  addCylinder(parlorDroppedBottle, 0.051, 0.051, 0.075, mats.parchment, 0, -0.02, 0, { segments: 14 });
  addCylinder(parlorDroppedBottle, 0.015, 0.015, 0.028, mats.leather, 0, 0.18, 0, { segments: 10 });
  parlorDroppedBottle.visible = false;
  parlor.add(parlorDroppedBottle);

  if (reconstructed) {
    parlor.add(buildExtendedWorldEnvironment('interior_manor', mats, { isOutdoor: false, seed: 303 }));
  }

  // -------------------------------------------------------------------------
  // 3. GARDEN SET (Cap IV — Midnight Orchard, Organic Terrain, Cobblestone Path, Gnarled Oak, Misty Perimeter)
  // -------------------------------------------------------------------------
  const garden = new THREE.Group();
  root.add(garden);
  garden.add(buildExtendedWorldEnvironment('exterior_garden', mats, { isOutdoor: true, seed: 101 }));

  const stonePathPts: [number, number][] = [
    [-3.1, 1.7], [-2.3, 1.4], [-1.5, 1.1], [-0.7, 0.75], [0.1, 0.35], [0.8, 0.0],
  ];

  if (reconstructed) {
    const terrainGeo = makeOrganicTerrainGeometry(8.8, 6.4, 42, 34, (x, z) => {
      // Keep central walking path and narrator/actor zone flat (~0.032) while undulating outer banks & root berms
      const pathDist = Math.min(...stonePathPts.map(([px, pz]) => Math.hypot(x - px, z - pz)));
      const treeDist = Math.hypot(x - 1.65, z + 0.5);
      const actorDist = Math.hypot(x + 0.5, z - 0.15);
      const centerMask = clamp(Math.min(pathDist, actorDist) / 1.15, 0, 1);
      const wave =
        Math.sin(x * 0.95 + 0.4) * Math.cos(z * 1.15 - 0.3) * 0.075 +
        Math.sin(x * 2.1 - z * 1.7) * 0.024;
      const rootMound = Math.max(0, 1 - treeDist / 1.35) * 0.14;
      return 0.03 + Math.max(-0.015, wave * centerMask + rootMound);
    });
    const terrainMesh = new THREE.Mesh(terrainGeo, mats.foliage);
    terrainMesh.receiveShadow = true;
    terrainMesh.castShadow = false;
    garden.add(terrainMesh);

    // Sculpted cobblestone pavers & edging stones along winding garden path
    for (let i = 0; i < stonePathPts.length; i++) {
      const [sx, sz] = stonePathPts[i];
      addBox(garden, 0.86, 0.04, 0.58, i % 2 === 0 ? mats.cobble : mats.stoneDark, sx, 0.044, sz, {
        rotation: [0, 0.35 - i * 0.08, 0],
        chamfer: 0.025,
        castShadow: false,
      });
      addSculptedRock(garden, 0.14, mats.stoneDark, sx - 0.38, 0.055, sz + 0.32, 200 + i * 7, [1.2, 0.6, 0.9]);
    }
    // Outer garden boulders & mossy stones
    for (const [rx, rz, rad, sd] of [
      [-3.7, 1.9, 0.32, 301],
      [-2.9, -2.1, 0.28, 309],
      [2.95, 1.95, 0.36, 317],
      [3.55, -1.65, 0.34, 329],
    ] as const) {
      addSculptedRock(garden, rad, mats.cobble, rx, rad * 0.42, rz, sd, [1.3, 0.72, 1.05]);
      addCircleShadow(garden, rad * 1.25, rx, rz, 0.4);
    }
    // Narrator's Victorian brick house corner on back-left framing the orchard & glowing bedroom window ("burned near the window")
    const houseCorner = new THREE.Group();
    houseCorner.position.set(-3.62, 0, -2.32);
    garden.add(houseCorner);
    addBox(houseCorner, 1.52, 2.75, 1.38, mats.brick, 0, 1.375, 0, { chamfer: 0.02 });
    addBox(houseCorner, 1.62, 0.34, 1.48, mats.stoneDark, 0, 0.17, 0, { chamfer: 0.02 });
    addBox(houseCorner, 1.68, 0.24, 1.56, mats.slab, 0, 2.86, 0, { chamfer: 0.04 });
    // Glowing upper bedroom window facing garden & overhanging oak
    addBox(houseCorner, 0.1, 0.92, 0.72, mats.woodDark, 0.76, 1.88, 0.12, { chamfer: 0.015 });
    addBox(houseCorner, 0.05, 0.76, 0.56, mats.amberFlame, 0.78, 1.88, 0.12, { castShadow: false });
    addBox(houseCorner, 0.08, 0.76, 0.035, mats.woodDark, 0.8, 1.88, 0.12);
    addBox(houseCorner, 0.08, 0.035, 0.56, mats.woodDark, 0.8, 1.92, 0.12);
    // Climbing ivy tufts along house brick corner
    for (const [ix, iy, iz, ir] of [
      [0.74, 0.75, 0.52, 0.19],
      [0.74, 1.15, 0.45, 0.17],
      [0.72, 1.05, -0.35, 0.21],
      [0.35, 0.65, 0.68, 0.2],
    ] as const) {
      addSphere(houseCorner, ir, mats.leaf, ix, iy, iz, [0.9, 1.25, 0.95]);
    }
    addGroundShadow(garden, 1.75, 1.55, -3.62, -2.32, 0.48);

    // Distant nocturnal woodland hedgerows & tree silhouettes receding cleanly into the mist
    for (const [cx, cz, ch] of [
      [-4.9, -4.1, 2.3],
      [-2.8, -4.5, 2.7],
      [-0.4, -4.6, 2.5],
      [2.1, -4.4, 2.6],
      [4.5, -4.0, 2.2],
      [-5.1, -1.5, 2.1],
      [5.0, -1.8, 2.2],
    ] as const) {
      addCylinder(garden, 0.14, 0.2, ch * 0.56, mats.bark, cx, ch * 0.26 - 0.12, cz, {
        segments: 8,
        castShadow: false,
      });
      const bgCrown = new THREE.Group();
      bgCrown.position.set(cx, ch * 0.6, cz);
      garden.add(bgCrown);
      for (const [ox, oy, oz, rad, useLeaf] of [
        [0, 0, 0, 0.48, true],
        [-0.36, -0.06, 0.12, 0.38, false],
        [0.34, 0.1, -0.1, 0.4, true],
        [0.05, 0.28, 0.04, 0.36, false],
        [-0.14, -0.18, 0.28, 0.32, true],
      ] as [number, number, number, number, boolean][]) {
        const ico = new THREE.IcosahedronGeometry(rad, 2);
        ensureUv1(ico);
        detailMesh(bgCrown, ico, useLeaf ? mats.leaf : mats.foliage, ox, oy, oz, {
          scale: [1.18, 0.85, 1.08],
          castShadow: false,
        });
      }
    }

    // InstancedMesh grass tufts carpeting outer meadow banks & path borders
    const grassCount = 180;
    const bladeGeo = new THREE.ConeGeometry(0.022, 0.17, 4);
    bladeGeo.translate(0, 0.085, 0);
    const grassMesh = new THREE.InstancedMesh(bladeGeo, mats.leaf, grassCount);
    grassMesh.receiveShadow = true;
    grassMesh.castShadow = false;
    const dummy = new THREE.Object3D();
    const randGrass = mulberry32(313);
    let placedGrass = 0;
    for (let attempt = 0; attempt < 900 && placedGrass < grassCount; attempt++) {
      const gx = (randGrass() - 0.5) * 8.2;
      const gz = -2.55 + randGrass() * 5.2;
      const nearPath = Math.min(...stonePathPts.map(([px, pz]) => Math.hypot(gx - px, gz - pz))) < 0.62;
      const insideHouse = gx < -2.7 && gz < -1.55;
      const nearTrunk = Math.hypot(gx - 1.65, gz + 0.5) < 0.42;
      if (nearPath || insideHouse || nearTrunk) continue;
      dummy.position.set(gx, 0.025, gz);
      dummy.rotation.set((randGrass() - 0.5) * 0.28, randGrass() * Math.PI * 2, (randGrass() - 0.5) * 0.28);
      const s = 0.72 + randGrass() * 0.68;
      dummy.scale.set(s, s * (0.85 + randGrass() * 0.45), s);
      dummy.updateMatrix();
      grassMesh.setMatrixAt(placedGrass++, dummy.matrix);
    }
    grassMesh.count = placedGrass;
    grassMesh.instanceMatrix.needsUpdate = true;
    garden.add(grassMesh);

    if (canAttachCc0) {
      for (const [fx, fz, fh, fry] of [
        [1.08, 0.18, 0.54, 0.4],
        [2.25, -0.14, 0.5, 2.1],
        [-2.95, -0.68, 0.56, 0.9],
        [-3.42, 1.55, 0.48, 1.5],
        [2.58, 1.75, 0.52, 2.8],
      ] as const) {
        attachCc0Model(garden, 'fern_02', {
          ...cc0Common,
          targetHeight: fh,
          position: [fx, 0.025, fz],
          rotation: [0, fry, 0],
        });
      }
    }
  } else {
    addBox(garden, 8.8, 0.04, 6.4, mats.foliage, 0, 0.02, 0);
    for (let i = 0; i < stonePathPts.length; i++) {
      const [sx, sz] = stonePathPts[i];
      addBox(garden, 0.82, 0.025, 0.54, i % 2 === 0 ? mats.stone : mats.stoneDark, sx, 0.042, sz, {
        rotation: [0, 0.35 - i * 0.08, 0],
        chamfer: 0.02,
        castShadow: false,
      });
    }
    if (canAttachCc0) {
      for (const [fx, fz, fh, fry] of [
        [1.08, 0.18, 0.54, 0.4],
        [2.25, -0.14, 0.5, 2.1],
        [-2.95, -0.68, 0.56, 0.9],
        [-3.42, 1.55, 0.48, 1.5],
        [2.58, 1.75, 0.52, 2.8],
      ] as const) {
        attachCc0Model(garden, 'fern_02', {
          ...cc0Common,
          targetHeight: fh,
          position: [fx, 0.025, fz],
          rotation: [0, fry, 0],
        });
      }
    }
  }

  // Stone wall + Wrought-iron spear fence + Gateposts + Dark Outer Hedge Berm
  addBox(garden, 8.8, 0.88, 0.38, mats.cobble, 0, 0.44, -2.95, { chamfer: 0.02 });
  if (reconstructed) {
    addBox(garden, 11.4, 0.58, 1.65, mats.moss, 0, 0.25, -3.95, { castShadow: false });
  }
  addBox(garden, 8.86, 0.11, 0.44, mats.stone, 0, 0.9, -2.95, { chamfer: 0.02 });
  addBox(garden, 8.75, 0.05, 0.06, mats.iron, 0, 1.48, -2.95);
  for (let fx = -4.1; fx <= 4.1; fx += 0.32) {
    if (Math.abs(fx + 1.9) < 0.55) continue;
    addCylinder(garden, 0.018, 0.02, 0.72, mats.iron, fx, 1.3, -2.95, { segments: 6 });
    addCylinder(garden, 0.004, 0.025, 0.12, mats.iron, fx, 1.7, -2.95, { segments: 6 });
  }
  for (const gx of [-2.55, -1.25]) {
    addBox(garden, 0.38, 1.72, 0.42, mats.stone, gx, 0.86, -2.92, { chamfer: 0.03 });
    addSphere(garden, 0.16, mats.stoneDark, gx, 1.82, -2.92);
  }
  const gardenGateLantern = new THREE.Group();
  gardenGateLantern.position.set(-1.25, 1.42, -2.62);
  garden.add(gardenGateLantern);
  const gardenLanternBox = addBox(gardenGateLantern, 0.16, 0.24, 0.16, mats.iron, 0, 0.14, 0);
  const gardenLanternGlow = addSphere(gardenGateLantern, 0.055, mats.amberFlame, 0, 0.14, 0, [1, 1.25, 1], {
    castShadow: false,
  });
  if (canAttachCc0) {
    attachCc0Model(gardenGateLantern, 'Lantern_01', {
      ...cc0Common,
      targetHeight: 0.36,
      emissiveTint: 0xffb258,
      emissiveIntensity: 0.85,
      replaceChildren: [gardenLanternBox],
    });
  }

  // Stone Garden Bench & Clustered Leaf Shrubs
  const bench = new THREE.Group();
  bench.position.set(-2.55, 0, -1.15);
  bench.rotation.y = 0.42;
  garden.add(bench);
  addGroundShadow(garden, 1.45, 0.62, -2.55, -1.15, 0.45, 0.42);
  addBox(bench, 1.32, 0.08, 0.46, mats.stone, 0, 0.44, 0, { chamfer: 0.025 });
  addBox(bench, 0.18, 0.42, 0.38, mats.stoneDark, -0.46, 0.21, 0, { chamfer: 0.02 });
  addBox(bench, 0.18, 0.42, 0.38, mats.stoneDark, 0.46, 0.21, 0, { chamfer: 0.02 });
  for (const [bx, bz, r] of [[-2.65, -2.15, 0.42], [3.3, -2.2, 0.5], [3.6, 1.6, 0.42]]) {
    if (reconstructed) {
      for (let k = 0; k < 5; k++) {
        const ka = (k / 5) * Math.PI * 2;
        addSphere(garden, r * 0.56, k % 2 === 0 ? mats.leaf : mats.moss, bx + Math.cos(ka) * r * 0.34, r * (0.52 + (k % 2) * 0.2), bz + Math.sin(ka) * r * 0.34, [1.15, 0.9, 1.05]);
      }
    } else {
      addSphere(garden, r, mats.moss, bx, r * 0.72, bz, [1.2, 0.85, 1.1]);
    }
    addCircleShadow(garden, r * 1.15, bx, bz, 0.38);
  }

  // Crescent Moon + Volumetric Moonbeam
  const moonDisc = addCylinder(garden, 0.36, 0.36, 0.04, mats.moonGlow, -3.2, 3.05, -3.35, {
    rotation: [Math.PI / 2, 0, 0],
    segments: 22,
    castShadow: false,
  });
  moonDisc.receiveShadow = false;
  if (reconstructed) {
    const moonBeam = new THREE.Mesh(
      new THREE.CylinderGeometry(0.42, 1.65, 3.5, 18, 1, true),
      makeLightBeamMaterial(0x88a8dc, 0.045)
    );
    moonBeam.position.set(-0.9, 1.68, -1.2);
    moonBeam.rotation.set(0.48, 0, -0.45);
    moonBeam.castShadow = false;
    garden.add(moonBeam);
  }

  // Gnarled Oak Tree with furrowed bark trunk, flared root buttresses, curved TubeGeometry boughs & layered canopy
  const tree = new THREE.Group();
  tree.position.set(1.65, 0, -0.5);
  garden.add(tree);
  addCircleShadow(garden, 1.65, 1.55, -0.35, 0.48);
  addGroundShadow(garden, 1.65, 0.65, 0.65, -0.05, 0.36);

  if (reconstructed) {
    const alignBarkVerticalUv = (geo: THREE.BufferGeometry, tileU = 2.0, tileV = 3.0) => {
      const uv = geo.attributes.uv;
      if (uv) {
        for (let i = 0; i < uv.count; i++) {
          const uOrig = uv.getX(i);
          const vOrig = uv.getY(i);
          uv.setXY(i, vOrig * tileU, uOrig * tileV);
        }
        uv.needsUpdate = true;
      }
      ensureUv1(geo);
    };

    const trunkMesh = makeTube(
      [
        new THREE.Vector3(0, 0, 0),
        new THREE.Vector3(-0.04, 0.65, 0.02),
        new THREE.Vector3(0.05, 1.45, -0.03),
        new THREE.Vector3(-0.08, 2.38, 0.06),
      ],
      0.34,
      mats.bark,
      { segments: 18, radialSegments: 12, endRadius: 0.17 }
    );
    alignBarkVerticalUv(trunkMesh.geometry, 1.5, 2.4);
    tree.add(trunkMesh);

    for (let r = 0; r < 5; r++) {
      const a = (r / 5) * Math.PI * 2 + 0.35;
      const rootBough = makeTube(
        [
          new THREE.Vector3(Math.cos(a) * 0.16, 0.42, Math.sin(a) * 0.16),
          new THREE.Vector3(Math.cos(a) * 0.42, 0.14, Math.sin(a) * 0.42),
          new THREE.Vector3(Math.cos(a) * 0.72, 0.02, Math.sin(a) * 0.72),
        ],
        0.11,
        mats.bark,
        { segments: 10, radialSegments: 8, endRadius: 0.035 }
      );
      alignBarkVerticalUv(rootBough.geometry, 1.0, 1.6);
      tree.add(rootBough);
    }

    // Main overhanging limb reaching world x=0.55, y=2.15, z=0
    const mainLimb = makeTube(
      [
        new THREE.Vector3(-0.05, 1.98, 0.04),
        new THREE.Vector3(-0.58, 2.22, 0.22),
        new THREE.Vector3(-1.12, 2.13, 0.49),
        new THREE.Vector3(-1.42, 2.28, 0.56),
      ],
      0.13,
      mats.bark,
      { segments: 16, radialSegments: 9, endRadius: 0.045 }
    );
    alignBarkVerticalUv(mainLimb.geometry, 1.0, 2.2);
    tree.add(mainLimb);

    const sideLimb = makeTube(
      [
        new THREE.Vector3(0.04, 1.92, -0.02),
        new THREE.Vector3(0.45, 2.25, -0.18),
        new THREE.Vector3(0.95, 2.48, -0.26),
      ],
      0.11,
      mats.bark,
      { segments: 12, radialSegments: 8, endRadius: 0.038 }
    );
    alignBarkVerticalUv(sideLimb.geometry, 1.0, 1.8);
    tree.add(sideLimb);
  } else {
    addCylinder(tree, 0.25, 0.38, 2.38, mats.woodDark, 0, 1.19, 0, { segments: 12 });
    for (let r = 0; r < 4; r++) {
      const a = (r / 4) * Math.PI * 2 + 0.4;
      addBox(tree, 0.14, 0.24, 0.58, mats.woodDark, Math.cos(a) * 0.36, 0.09, Math.sin(a) * 0.36, {
        rotation: [0.35, -a, 0],
        chamfer: 0.02,
      });
    }
    addCylinder(tree, 0.09, 0.15, 1.7, mats.woodDark, -0.75, 2.15, 0.28, {
      rotation: [0.22, 0, Math.PI / 2 - 0.14],
      segments: 10,
    });
    addCylinder(tree, 0.07, 0.12, 1.15, mats.woodDark, 0.52, 2.22, -0.18, {
      rotation: [-0.2, 0, -0.72],
      segments: 8,
    });
  }

  const canopy1 = new THREE.Group();
  canopy1.position.set(0, 2.78, 0);
  tree.add(canopy1);
  const canopy2 = new THREE.Group();
  canopy2.position.set(-0.78, 2.52, 0.22);
  tree.add(canopy2);

  if (reconstructed) {
    // Organic broken oak canopy built from clustered irregular foliage masses & fine twig tips
    const clusterCoords1: [number, number, number, number, boolean][] = [
      [0, 0.08, 0, 0.52, true],
      [-0.48, -0.05, 0.22, 0.44, false],
      [0.48, -0.08, -0.18, 0.46, true],
      [0.12, 0.42, -0.12, 0.42, true],
      [-0.28, 0.35, -0.35, 0.38, false],
      [0.52, 0.25, 0.28, 0.4, false],
      [-0.55, 0.18, -0.22, 0.36, true],
      [0.82, -0.15, -0.28, 0.38, true],
      [0.18, -0.12, 0.48, 0.41, false],
      [-0.18, -0.15, 0.32, 0.34, true],
      [0.34, 0.48, 0.08, 0.34, false],
    ];
    for (const [lx, ly, lz, lr, useLeaf] of clusterCoords1) {
      const ico = new THREE.IcosahedronGeometry(lr, 2);
      ensureUv1(ico);
      detailMesh(canopy1, ico, useLeaf ? mats.leaf : mats.foliage, lx, ly, lz, {
        scale: [1.15, 0.85, 1.05],
      });
    }
    const clusterCoords2: [number, number, number, number, boolean][] = [
      [0, 0, 0, 0.42, true],
      [-0.36, -0.1, 0.18, 0.34, false],
      [0.24, 0.24, -0.16, 0.34, true],
      [-0.22, 0.22, -0.24, 0.31, false],
      [-0.56, -0.04, -0.08, 0.3, true],
    ];
    for (const [lx, ly, lz, lr, useLeaf] of clusterCoords2) {
      const ico = new THREE.IcosahedronGeometry(lr, 2);
      ensureUv1(ico);
      detailMesh(canopy2, ico, useLeaf ? mats.leaf : mats.foliage, lx, ly, lz, {
        scale: [1.12, 0.84, 1.02],
      });
    }
  } else {
    addSphere(canopy1, 1.05, mats.leaf, 0, 0.04, 0, [1.26, 0.85, 1.12]);
    addSphere(canopy2, 0.78, mats.leaf, 0, 0.06, 0, [1.1, 0.75, 1.0]);
    addSphere(canopy1, 0.68, mats.moss, 0.62, -0.1, -0.22, [1.05, 0.75, 1.0]);
  }

  const benchRope = new THREE.Group();
  benchRope.position.set(-2.35, 0.5, -1.05);
  garden.add(benchRope);
  addCylinder(benchRope, 0.14, 0.14, 0.06, mats.rope, 0, 0, 0, { open: true, segments: 14, uvTileSize: 0.32 });

  // Hanging noose + sculpted Pluto silhouette on overhanging branch
  const nooseGroup = new THREE.Group();
  nooseGroup.position.set(0.55, 2.12, 0.0);
  garden.add(nooseGroup);
  addCylinder(nooseGroup, 0.016, 0.016, 0.78, mats.rope, 0, -0.39, 0, { segments: 10, uvTileSize: 0.22 });
  const hangedCat = new THREE.Group();
  hangedCat.position.set(0, -0.82, 0);
  nooseGroup.add(hangedCat);
  addSphere(hangedCat, 0.12, mats.furBlack, 0, -0.12, 0, [0.8, 1.5, 0.8]);
  addSphere(hangedCat, 0.075, mats.furBlack, 0, 0.05, 0.02);
  addCylinder(hangedCat, 0.008, 0.032, 0.065, mats.furBlack, -0.045, 0.12, 0.02, { segments: 6 });
  addCylinder(hangedCat, 0.008, 0.032, 0.065, mats.furBlack, 0.045, 0.12, 0.02, { segments: 6 });
  addCylinder(hangedCat, 0.02, 0.02, 0.24, mats.furShade, -0.05, -0.3, 0, { segments: 8 });
  addCylinder(hangedCat, 0.02, 0.02, 0.24, mats.furShade, 0.05, -0.3, 0, { segments: 8 });
  const hangedShadow = addCircleShadow(garden, 0.28, 0.55, 0.0, 0.45);

  const gardenMistMotes: { mesh: THREE.Mesh; x0: number; y0: number; z0: number; phase: number }[] = [];
  if (reconstructed) {
    const randMist = mulberry32(43);
    for (let m = 0; m < 16; m++) {
      const x0 = (randMist() - 0.5) * 6.5;
      const y0 = 0.28 + randMist() * 1.45;
      const z0 = (randMist() - 0.5) * 4.4;
      const mote = addSphere(garden, 0.0055, dustMoteMat, x0, y0, z0, [1, 1, 1], { castShadow: false });
      gardenMistMotes.push({ mesh: mote, x0, y0, z0, phase: randMist() * 6.28 });
    }
  }

  // -------------------------------------------------------------------------
  // 4. FIRE SET (Cap V — Burning Bedroom, Full L-Shaped Interior, Grounded Flames & Rising Smoke)
  // -------------------------------------------------------------------------
  const fireSet = new THREE.Group();
  root.add(fireSet);
  if (reconstructed) {
    addBeveledFloorboards(fireSet, 8.8, 6.4, mats.woodDark, mats.slab, 404);
  } else {
    addBox(fireSet, 8.8, 0.03, 6.4, mats.woodDark, 0, 0.015, 0);
  }
  if (reconstructed) {
    // Full L-shaped burning Victorian master bedroom shell (z < -1.1 so camera s09 stays unobstructed)
    addBox(fireSet, 8.8, 3.05, 0.26, mats.plasterAsh, 0, 1.525, -3.02);
    addBox(fireSet, 8.76, 0.82, 0.28, mats.woodDark, 0, 0.42, -2.99, { chamfer: 0.02 });
    addBox(fireSet, 0.26, 3.05, 6.4, mats.plasterAsh, -4.24, 1.525, 0);
    addBox(fireSet, 0.28, 0.82, 6.36, mats.woodDark, -4.21, 0.42, 0, { chamfer: 0.02 });
    addWallTrimAndBeams(fireSet, mats.woodCharred, mats.iron, 2.98);
    addIndoorCeiling(fireSet, mats.plasterAsh, mats.woodCharred, 3.04);
    // Exterior fiery casement window on left wall + burning corridor doorway on back-right
    addBox(fireSet, 0.16, 1.48, 1.24, mats.woodDark, -4.08, 1.68, -0.85, { chamfer: 0.02 });
    addBox(fireSet, 0.06, 1.26, 1.02, mats.amberFlame, -4.12, 1.68, -0.85, { castShadow: false });
    addBox(fireSet, 0.1, 1.26, 0.04, mats.woodCharred, -4.04, 1.68, -0.85);
    addBox(fireSet, 0.1, 0.04, 1.02, mats.woodCharred, -4.04, 1.72, -0.85);
    addBox(fireSet, 1.18, 2.24, 0.16, mats.woodCharred, 2.85, 1.12, -2.86, { chamfer: 0.02 });
    addBox(fireSet, 0.96, 2.08, 0.08, mats.amberFlame, 2.85, 1.06, -2.92, { castShadow: false });
    // Iconic fresh-plaster partition wall standing behind the bed headboard
    addBox(fireSet, 4.15, 2.95, 0.24, mats.plaster, 0, 1.475, -1.68);
    addBox(fireSet, 4.22, 0.2, 0.28, mats.woodCharred, 0, 2.92, -1.67, { chamfer: 0.02 });
    addBox(fireSet, 0.2, 2.95, 0.28, mats.woodCharred, -2.06, 1.475, -1.67);
    addBox(fireSet, 0.2, 2.95, 0.28, mats.woodCharred, 2.06, 1.475, -1.67);
    // Persian bedroom carpet beneath canopy bed
    addBox(fireSet, 3.55, 0.024, 2.75, mats.rug, -0.58, 0.04, -0.62, {
      castShadow: false,
      skipWorldUvScale: true,
    });
    // Dresser & shattered mirror on back-right
    addBox(fireSet, 1.22, 0.92, 0.56, mats.woodCharred, 2.15, 0.46, -2.25, { chamfer: 0.02 });
    addBox(fireSet, 0.86, 0.96, 0.08, mats.woodDark, 2.15, 1.42, -2.42, { rotation: [0, 0, 0.08] });
    addBox(fireSet, 0.72, 0.8, 0.04, mats.glass, 2.15, 1.42, -2.38, { rotation: [0, 0, 0.08], castShadow: false });
    addGroundShadow(fireSet, 1.32, 0.66, 2.15, -2.25, 0.45);
  } else {
    addBox(fireSet, 4.4, 2.95, 0.24, mats.plaster, 0, 1.475, -1.6);
    addBox(fireSet, 4.4, 0.4, 0.26, mats.plasterAsh, 0, 2.75, -1.59);
  }
  addGroundShadow(fireSet, 2.4, 2.5, -0.6, -0.7, 0.55);

  const bed = new THREE.Group();
  bed.position.set(-0.6, 0, -0.7);
  fireSet.add(bed);
  addBox(bed, 1.82, 0.45, 2.12, mats.woodDark, 0, 0.3, 0, { chamfer: 0.02 });
  addBox(bed, 1.66, 0.22, 1.92, mats.velvet, 0, 0.58, 0, { chamfer: 0.03 });
  addBox(bed, 1.5, 0.14, 0.42, mats.parchment, 0, 0.72, -0.66, { chamfer: 0.04 });
  addBox(bed, 1.82, 0.92, 0.1, mats.woodDark, 0, 1.05, -0.96, { chamfer: 0.02 });
  for (const sx of [-0.82, 0.82]) {
    for (const sz of [-0.95, 0.95]) {
      addCylinder(bed, 0.05, 0.05, 1.98, mats.woodDark, sx, 0.99, sz, { segments: 10 });
    }
  }
  addBox(bed, 1.76, 0.08, 2.04, mats.woodDark, 0, 1.98, 0);
  addBox(bed, 0.12, 1.4, 0.55, mats.velvet, -0.84, 1.25, -0.65, { rotation: [0, 0, 0.08] });
  addBox(bed, 0.12, 1.35, 0.55, mats.velvet, 0.84, 1.22, -0.65, { rotation: [0, 0, -0.1] });
  if (reconstructed) {
    // Torn front canopy curtains & top valence catching fire
    addBox(bed, 0.12, 1.25, 0.45, mats.velvet, -0.84, 1.28, 0.68, { rotation: [0.06, 0, -0.05] });
    addBox(bed, 0.12, 1.18, 0.45, mats.velvet, 0.84, 1.25, 0.68, { rotation: [-0.05, 0, 0.07] });
    addBox(bed, 1.84, 0.2, 2.1, mats.velvet, 0, 1.9, 0);
  }

  const fallenStand = new THREE.Group();
  fallenStand.position.set(1.05, 0.22, -0.95);
  fallenStand.rotation.set(0.2, 0.4, 1.35);
  fireSet.add(fallenStand);
  addBox(fallenStand, 0.52, 0.62, 0.48, mats.woodCharred, 0, 0, 0);
  addGroundShadow(fireSet, 0.85, 0.65, 1.05, -0.95, 0.46);
  addCylinder(fireSet, 0.08, 0.1, 0.14, mats.brass, 1.35, 0.07, -0.45, { rotation: [Math.PI / 2, 0.3, 0], segments: 12 });

  const fallingBeam = addBox(fireSet, 3.6, 0.18, 0.18, mats.woodCharred, -0.4, 2.35, -0.4, { rotation: [0.1, 0.15, -0.22] });
  addBox(fireSet, 2.8, 0.16, 0.16, mats.woodCharred, 1.2, 1.9, -1.1, { rotation: [0.2, -0.3, 0.55] });

  const flames: THREE.Mesh[] = [];
  const smokePlumes: { mesh: THREE.Mesh; x0: number; y0: number; z0: number; phase: number }[] = [];
  const randFire = mulberry32(42);
  if (reconstructed) {
    // Grounded multi-tongue jagged flame clusters seated physically on bed curtains, canopy cornice, nightstand, and window sill
    const fireAnchors: [number, number, number, number][] = [
      [-1.44, 0.88, -1.32, 0.85],
      [-1.44, 1.52, -0.05, 0.72],
      [0.24, 0.85, -1.32, 0.88],
      [0.24, 1.48, 0.02, 0.7],
      [-1.15, 2.02, -1.38, 0.9],
      [-0.55, 2.02, -0.92, 0.96],
      [0.05, 2.02, -0.45, 0.82],
      [-0.68, 0.68, -0.32, 0.68],
      [1.05, 0.34, -0.95, 0.74],
      [2.15, 0.96, -2.2, 0.7],
      [-3.85, 1.05, -0.85, 0.86],
    ];
    for (let i = 0; i < fireAnchors.length; i++) {
      const [ax, ay, az, sc] = fireAnchors[i];
      addBox(fireSet, 0.38 * sc, 0.055, 0.32 * sc, mats.woodCharred, ax, ay, az, { castShadow: false });
      for (let tIdx = 0; tIdx < 3; tIdx++) {
        const ox = (tIdx - 1) * 0.085 * sc;
        const oz = ((tIdx % 2) - 0.5) * 0.07 * sc;
        const hMul = tIdx === 1 ? 1.15 : 0.78;
        const fl = addCylinder(
          fireSet,
          0.003,
          0.085 * sc,
          0.44 * sc * hMul,
          tIdx === 1 ? mats.amberFlame : mats.mouthRed,
          ax + ox,
          ay + 0.19 * sc * hMul,
          az + oz,
          {
            segments: 6,
            rotation: [(randFire() - 0.5) * 0.28, 0, (tIdx - 1) * 0.18 + (randFire() - 0.5) * 0.14],
            castShadow: false,
          }
        );
        flames.push(fl);
      }
    }
    for (let s = 0; s < 12; s++) {
      const x0 = -1.45 + randFire() * 2.4;
      const y0 = 1.9 + randFire() * 0.55;
      const z0 = -1.15 + randFire() * 1.1;
      const puff = addSphere(fireSet, 0.08 + randFire() * 0.07, smokePlumeMat, x0, y0, z0, [1.45, 0.65, 1.15], {
        castShadow: false,
      });
      smokePlumes.push({ mesh: puff, x0, y0, z0, phase: randFire() * 6.28 });
    }
  } else {
    for (let i = 0; i < 18; i++) {
      const rad = 0.14 + randFire() * 0.14;
      const h = 0.48 + randFire() * 0.46;
      const f = addCylinder(
        fireSet,
        0.012,
        rad,
        h,
        i % 2 === 0 ? mats.amberFlame : mats.mouthRed,
        (randFire() - 0.5) * 3.8,
        0.52 + randFire() * 1.15,
        -1.35 + randFire() * 2.3,
        {
          segments: 7,
          rotation: [(randFire() - 0.5) * 0.2, 0, (randFire() - 0.5) * 0.22],
          castShadow: false,
        }
      );
      flames.push(f);
    }
  }
  const embers: { mesh: THREE.Mesh; x0: number; z0: number; speed: number; phase: number }[] = [];
  for (let e = 0; e < 24; e++) {
    const x0 = (randFire() - 0.5) * 4.4;
    const z0 = -1.3 + randFire() * 2.4;
    const em = addSphere(fireSet, 0.016, mats.amberFlame, x0, 0.8, z0, [1, 1.3, 1], { castShadow: false });
    embers.push({ mesh: em, x0, z0, speed: 0.7 + randFire() * 1.1, phase: randFire() * 10 });
  }

  // -------------------------------------------------------------------------
  // 5. RUINS SET (Cap VI — Smoking Ruins, Collapsed Perimeter Walls, Chimney & Deep Plaster Bas-Relief Cat)
  // -------------------------------------------------------------------------
  const ruins = new THREE.Group();
  root.add(ruins);
  ruins.add(buildExtendedWorldEnvironment('exterior_ruins', mats, { isOutdoor: true, seed: 202 }));
  addBox(ruins, 8.8, 0.03, 6.4, mats.plasterAsh, 0, 0.015, 0);
  if (reconstructed) {
    // Collapsed stepped brick perimeter walls & tall ruined chimney stack so the lone white plaster wall sits in real house ruins
    addBox(ruins, 3.2, 1.22, 0.34, mats.brick, -2.7, 0.61, -2.92, { chamfer: 0.02 });
    addBox(ruins, 2.8, 0.68, 0.34, mats.cobble, 0.1, 0.34, -2.92, { chamfer: 0.02 });
    addBox(ruins, 2.9, 1.38, 0.34, mats.brick, 2.85, 0.69, -2.92, { chamfer: 0.02 });
    addBox(ruins, 0.34, 1.68, 3.6, mats.brick, -4.18, 0.84, -1.25, { chamfer: 0.02 });
    addBox(ruins, 0.34, 0.88, 2.2, mats.cobble, -4.18, 0.44, 1.55, { chamfer: 0.02 });
    addBox(ruins, 0.34, 1.18, 2.9, mats.brick, 4.18, 0.59, -1.45, { chamfer: 0.02 });
    // Scorched chimney stack rising at back-left
    addBox(ruins, 1.15, 3.15, 0.92, mats.brick, -3.28, 1.575, -2.52, { chamfer: 0.02 });
    addBox(ruins, 1.24, 0.22, 1.0, mats.stoneDark, -3.28, 3.18, -2.52, { chamfer: 0.02 });
    addBox(ruins, 0.68, 0.95, 0.26, mats.woodCharred, -3.28, 0.5, -2.14);
    addGroundShadow(ruins, 1.4, 1.1, -3.28, -2.52, 0.52);
    // Distant dawn mist woodland silhouettes beyond low ruined walls (tall enough to read cleanly as trees)
    for (const [tx, tz, th] of [
      [-4.8, -4.5, 3.1],
      [-2.1, -4.9, 3.4],
      [0.6, -5.0, 3.2],
      [3.3, -4.8, 3.3],
      [5.2, -4.1, 2.9],
    ] as const) {
      addCylinder(ruins, 0.12, 0.19, th * 0.65, mats.bark, tx, th * 0.32, tz, { segments: 7, castShadow: false });
      const rCrown = new THREE.IcosahedronGeometry(0.62, 1);
      ensureUv1(rCrown);
      detailMesh(ruins, rCrown, mats.moss, tx, th * 0.78, tz, { scale: [1.15, 1.05, 1.05], castShadow: false });
    }
    // Scorched floor threshold & fallen rafters across outer ruins
    addBox(ruins, 4.1, 0.036, 2.6, mats.woodCharred, -0.05, 0.024, -0.45, { castShadow: false });
    addBox(ruins, 2.6, 0.16, 0.16, mats.woodCharred, 2.65, 0.95, -2.15, { rotation: [0.15, 0.25, -0.45] });
  } else {
    addBox(ruins, 8.4, 0.42, 0.34, mats.cobble, 0, 0.21, -2.9, { chamfer: 0.02 });
  }
  addBox(ruins, 3.85, 2.88, 0.22, mats.plaster, 0, 1.44, -1.2);
  if (reconstructed) {
    // Charred smoke-scarred plaster borders framing the white partition wall
    addBox(ruins, 0.42, 2.84, 0.02, mats.plasterAsh, -1.66, 1.44, -1.08, { castShadow: false });
    addBox(ruins, 0.42, 2.84, 0.02, mats.plasterAsh, 1.66, 1.44, -1.08, { castShadow: false });
    addBox(ruins, 3.76, 0.26, 0.02, mats.plasterAsh, 0, 0.15, -1.08, { castShadow: false });
  }
  addBox(ruins, 3.92, 0.22, 0.24, mats.stoneDark, 0, 2.85, -1.2, { chamfer: 0.02 });
  addGroundShadow(ruins, 4.1, 0.65, 0, -1.02, 0.5);

  addBox(ruins, 0.22, 2.95, 0.22, mats.woodCharred, -1.98, 1.475, -1.2, { rotation: [0, 0, 0.04] });
  addBox(ruins, 0.22, 2.75, 0.22, mats.woodCharred, 1.98, 1.375, -1.2, { rotation: [0, 0, -0.05] });
  addBox(ruins, 0.16, 1.95, 0.16, mats.woodCharred, -2.8, 0.95, -0.35, { rotation: [0.35, 0.2, 0.62] });

  // Sculpted giant bas-relief of hanged cat with soot halo, skull brow, pointed ears, ribcage/haunches, limbs, tail & rope
  const relief = new THREE.Group();
  relief.position.set(0, 1.46, -1.07);
  ruins.add(relief);
  if (reconstructed) {
    addBox(relief, 1.38, 2.15, 0.014, mats.plasterAsh, 0, -0.02, -0.015, { castShadow: false });
    addSphere(relief, 0.34, mats.furBlack, 0, 0.08, 0.01, [0.95, 1.05, 0.22], { castShadow: false }); // upper chest/scapulae
    addSphere(relief, 0.32, mats.furBlack, 0, -0.36, 0.01, [0.88, 0.98, 0.22], { castShadow: false }); // pelvis/haunches
    addSphere(relief, 0.24, mats.furBlack, 0, 0.56, 0.015, [1.06, 0.94, 0.24], { castShadow: false }); // skull
    addSphere(relief, 0.12, mats.furShade, 0, 0.51, 0.03, [1.0, 0.78, 0.28], { castShadow: false }); // muzzle snout
    addSphere(relief, 0.1, mats.furShade, -0.18, 0.14, 0.02, [0.85, 1.15, 0.2], { castShadow: false }); // shoulder L
    addSphere(relief, 0.1, mats.furShade, 0.18, 0.14, 0.02, [0.85, 1.15, 0.2], { castShadow: false }); // shoulder R
    addCylinder(relief, 0.052, 0.068, 0.44, mats.furBlack, -0.22, -0.18, 0.018, { rotation: [0, 0, 0.14], segments: 8, castShadow: false });
    addCylinder(relief, 0.052, 0.068, 0.44, mats.furBlack, 0.22, -0.18, 0.018, { rotation: [0, 0, -0.14], segments: 8, castShadow: false });
    addCylinder(relief, 0.065, 0.082, 0.54, mats.furBlack, -0.16, -0.7, 0.015, { rotation: [0, 0, 0.08], segments: 8, castShadow: false });
    addCylinder(relief, 0.065, 0.082, 0.54, mats.furBlack, 0.16, -0.7, 0.015, { rotation: [0, 0, -0.08], segments: 8, castShadow: false });
    const reliefTail = makeTube(
      [
        new THREE.Vector3(0.05, -0.48, 0.02),
        new THREE.Vector3(0.32, -0.66, 0.022),
        new THREE.Vector3(0.48, -0.44, 0.022),
        new THREE.Vector3(0.4, -0.24, 0.02),
      ],
      0.044,
      mats.furBlack,
      { segments: 14, radialSegments: 6, endRadius: 0.024 }
    );
    reliefTail.castShadow = false;
    relief.add(reliefTail);
  } else {
    addSphere(relief, 0.38, mats.furBlack, 0, -0.1, 0, [0.85, 1.45, 0.18], { castShadow: false });
    addSphere(relief, 0.25, mats.furBlack, 0, 0.52, 0, [1.05, 0.95, 0.18], { castShadow: false });
  }
  addCylinder(relief, 0.016, 0.105, 0.26, mats.furBlack, -0.16, 0.81, 0.01, {
    rotation: [0, 0, 0.25],
    segments: 8,
    castShadow: false,
  });
  addCylinder(relief, 0.016, 0.105, 0.26, mats.furBlack, 0.16, 0.81, 0.01, {
    rotation: [0, 0, -0.25],
    segments: 8,
    castShadow: false,
  });
  addBox(relief, 0.46, 0.065, 0.06, mats.rope, 0, 0.34, 0.03, { castShadow: false, uvTileSize: 0.25 });
  addBox(relief, 0.055, 0.74, 0.055, mats.rope, 0, 0.88, 0.03, { castShadow: false, uvTileSize: 0.25 });

  const charredBed = new THREE.Group();
  charredBed.position.set(-2.45, 0, -1.9);
  charredBed.rotation.y = 0.25;
  ruins.add(charredBed);
  addBox(charredBed, 1.45, 0.08, 1.65, mats.iron, 0, 0.22, 0, { rotation: [0.08, 0, -0.06] });
  addGroundShadow(ruins, 1.6, 1.8, -2.45, -1.9, 0.45, 0.25);
  for (const [lx, lz] of [[-1.65, 0.8], [1.75, 0.95]]) {
    addBox(ruins, 0.16, 0.24, 0.16, mats.iron, lx, 0.14, lz);
    addSphere(ruins, 0.045, mats.amberFlame, lx, 0.14, lz, [1, 1.2, 1], { castShadow: false });
    addCircleShadow(ruins, 0.2, lx, lz, 0.38);
  }
  const randRubble = mulberry32(99);
  for (let i = 0; i < 22; i++) {
    const rx = (randRubble() - 0.5) * 6.8;
    const rz = -0.3 + randRubble() * 2.5;
    const rw = 0.28 + randRubble() * 0.42;
    const rd = 0.22 + randRubble() * 0.28;
    if (reconstructed && i % 4 === 0) {
      addSculptedRock(ruins, rw * 0.55, mats.cobble, rx, 0.1, rz, 500 + i, [1.2, 0.65, 1.0]);
    } else {
      addBox(ruins, rw, 0.15 + randRubble() * 0.16, rd, i % 3 === 0 ? mats.woodCharred : mats.brick, rx, 0.11, rz, {
        rotation: [0, randRubble() * Math.PI, 0],
      });
    }
    addGroundShadow(ruins, rw * 1.15, rd * 1.15, rx, rz, 0.32);
  }
  const ashMotes: { mesh: THREE.Mesh; x0: number; y0: number; z0: number; phase: number }[] = [];
  for (let a = 0; a < 18; a++) {
    const x0 = (randRubble() - 0.5) * 5.6;
    const y0 = 0.4 + randRubble() * 1.9;
    const z0 = -1.2 + randRubble() * 2.8;
    const m = addSphere(ruins, 0.0065, ashParticleMat, x0, y0, z0, [1, 1, 1], { castShadow: false });
    ashMotes.push({ mesh: m, x0, y0, z0, phase: randRubble() * 6.28 });
  }

  // -------------------------------------------------------------------------
  // 6. TAVERN SET (Cap VII — Dark Gin Tavern, Mullioned Window, Hearth, Realistic Glass Bottles & CC0 Barrels/Lantern)
  // -------------------------------------------------------------------------
  const tavern = new THREE.Group();
  root.add(tavern);
  if (reconstructed) {
    addBeveledFloorboards(tavern, 8.8, 6.4, mats.woodDark, mats.slab, 606);
  } else {
    addBox(tavern, 8.8, 0.03, 6.4, mats.woodDark, 0, 0.015, 0);
    for (let gz = -2.4; gz <= 2.4; gz += 0.75) {
      addBox(tavern, 8.5, 0.006, 0.025, mats.slab, 0, 0.031, gz, { castShadow: false });
    }
  }
  addBox(tavern, 8.8, 3.1, 0.25, mats.woodDark, 0, 1.55, -3.05);
  addBox(tavern, 0.25, 3.1, 6.4, mats.woodDark, -4.25, 1.55, 0);
  for (const bx of [-3.8, -1.4, 1.0, 3.4]) {
    addBox(tavern, 0.22, 3.1, 0.28, mats.leather, bx, 1.55, -3.0, { chamfer: 0.02 });
  }
  addIndoorCeiling(tavern, mats.woodDark, mats.leather, 3.09);
  if (reconstructed) {
    addWallTrimAndBeams(tavern, mats.woodDark, mats.leather, 3.05);
    // Recessed smoky mullioned street window on left tavern wall + brick hearth alcove + chalk tavern board + coiled rope
    addBox(tavern, 0.16, 1.32, 1.18, mats.woodDark, -4.1, 1.68, 0.4, { chamfer: 0.02 });
    addBox(tavern, 0.06, 1.12, 0.96, mats.policeBlue, -4.14, 1.68, 0.4, { castShadow: false });
    addBox(tavern, 0.09, 1.12, 0.04, mats.iron, -4.07, 1.68, 0.4);
    addBox(tavern, 0.09, 0.04, 0.96, mats.iron, -4.07, 1.74, 0.4);
    addBox(tavern, 1.12, 1.48, 0.56, mats.brick, -3.35, 0.74, -2.72, { chamfer: 0.02 });
    addBox(tavern, 0.68, 0.76, 0.34, mats.slab, -3.35, 0.4, -2.56);
    addSphere(tavern, 0.08, mats.amberFlame, -3.35, 0.14, -2.52, [1.4, 0.55, 0.9], { castShadow: false });
    addBox(tavern, 1.06, 0.76, 0.05, mats.slab, -1.35, 1.75, -2.9, { chamfer: 0.01 });
    addBox(tavern, 0.94, 0.64, 0.06, mats.wood, -1.35, 1.75, -2.91);
    addBox(tavern, 0.62, 0.52, 0.58, mats.wood, 3.45, 0.26, -2.42, { chamfer: 0.02 });
    addCylinder(tavern, 0.18, 0.18, 0.07, mats.rope, 3.45, 0.55, -2.42, { open: true, segments: 14 });
    addContouredBarrel(
      tavern,
      3.48,
      0,
      -1.62,
      1.04,
      0.44,
      mats,
      true,
      canAttachCc0 ? { ...cc0Common, rotation: [0, Math.PI, 0] } : undefined
    );
    if (canAttachCc0) {
      attachCc0Model(tavern, 'WoodenChair_01', {
        ...cc0Common,
        targetHeight: 0.98,
        position: [-3.3, 0, 1.62],
        rotation: [0, 2.3 + Math.PI, 0],
      });
    }
    tavern.add(buildExtendedWorldEnvironment('interior_tavern', mats, { isOutdoor: false, seed: 609 }));
  } else if (canAttachCc0) {
    attachCc0Model(tavern, 'WoodenChair_01', {
      ...cc0Common,
      targetHeight: 0.98,
      position: [-3.3, 0, 1.62],
      rotation: [0, 2.3 + Math.PI, 0],
    });
  }

  addBox(tavern, 3.2, 0.07, 0.35, mats.wood, 1.6, 1.42, -2.78);
  addBox(tavern, 3.2, 0.07, 0.35, mats.wood, 1.6, 1.98, -2.78);
  const darkBottleMat = reconstructed
    ? new THREE.MeshPhysicalMaterial({ color: 0x1c3525, roughness: 0.16, metalness: 0.05, clearcoat: 0.85 })
    : mats.foliage;
  const amberBottleMat = reconstructed
    ? new THREE.MeshPhysicalMaterial({ color: 0x5c3416, roughness: 0.18, metalness: 0.05, clearcoat: 0.82 })
    : mats.amberFlame;
  const bottleProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.048, 0),
    new THREE.Vector2(0.048, 0.17),
    new THREE.Vector2(0.02, 0.23),
    new THREE.Vector2(0.017, 0.31),
    new THREE.Vector2(0.023, 0.32),
  ];
  const bottleLatheGeo = reconstructed ? new THREE.LatheGeometry(bottleProfile, 14) : null;
  for (let b = 0; b < 9; b++) {
    const bx = 0.3 + b * 0.32;
    const bMat = b % 3 === 0 ? darkBottleMat : b % 3 === 1 ? amberBottleMat : mats.glass;
    if (reconstructed && bottleLatheGeo) {
      const bottleGrp = new THREE.Group();
      bottleGrp.position.set(bx, 1.455, -2.76);
      tavern.add(bottleGrp);
      const bFallbacks: THREE.Object3D[] = [
        detailMesh(bottleGrp, bottleLatheGeo, bMat, 0, 0, 0),
        addBox(bottleGrp, 0.055, 0.07, 0.02, mats.parchment, 0, 0.105, 0.04, { castShadow: false }),
        addCylinder(bottleGrp, 0.013, 0.013, 0.025, mats.woodDark, 0, 0.325, 0, { segments: 8 }),
      ];
      if (canAttachCc0 && b % 3 === 0) {
        attachCc0Model(bottleGrp, 'Hero_GinBottle', {
          ...cc0Common,
          targetHeight: 0.32,
          replaceChildren: bFallbacks,
        });
      }
    } else {
      const bottleGrp = new THREE.Group();
      bottleGrp.position.set(bx, 1.455, -2.76);
      tavern.add(bottleGrp);
      const bFallbacks: THREE.Object3D[] = [
        addCylinder(bottleGrp, 0.045, 0.05, 0.24, bMat, 0, 0.125, 0, { segments: 10 }),
        addCylinder(bottleGrp, 0.02, 0.025, 0.08, bMat, 0, 0.265, 0, { segments: 10 }),
      ];
      if (canAttachCc0 && b % 3 === 0) {
        attachCc0Model(bottleGrp, 'Hero_GinBottle', {
          ...cc0Common,
          targetHeight: 0.32,
          replaceChildren: bFallbacks,
        });
      }
    }
    if (b % 2 === 0) {
      addCylinder(tavern, 0.05, 0.055, 0.22, mats.brownPet, bx + 0.1, 2.13, -2.76, { segments: 10 });
    }
  }
  addCylinder(tavern, 0.24, 0.24, 0.44, mats.wood, -2.35, 1.68, -2.72, { rotation: [Math.PI / 2, 0, 0], segments: 16 });
  addCylinder(tavern, 0.02, 0.02, 0.08, mats.brass, -2.35, 1.62, -2.48, { rotation: [Math.PI / 2, 0, 0], segments: 8 });

  addGroundShadow(tavern, 3.5, 1.15, 1.6, -1.9, 0.5);
  addBox(tavern, 3.25, 1.02, 0.82, mats.wood, 1.6, 0.51, -1.9, { chamfer: 0.03 });
  addBox(tavern, 3.38, 0.08, 0.94, mats.woodDark, 1.6, 1.05, -1.9, { chamfer: 0.02 });
  addCylinder(tavern, 0.025, 0.025, 3.1, mats.brass, 1.6, 0.16, -1.42, { rotation: [0, 0, Math.PI / 2], segments: 8 });
  addCylinder(tavern, 0.075, 0.085, 0.18, mats.brass, 1.2, 1.18, -1.85, { segments: 12 });
  addCylinder(tavern, 0.075, 0.085, 0.18, mats.brass, 1.85, 1.18, -1.85, { segments: 12 });
  const barLanternMount = new THREE.Group();
  barLanternMount.position.set(0.58, 1.09, -1.78);
  tavern.add(barLanternMount);
  const barLanternBox = addBox(barLanternMount, 0.16, 0.24, 0.16, mats.iron, 0, 0.12, 0);
  const barLanternFlame = addCylinder(barLanternMount, 0.005, 0.024, 0.08, mats.amberFlame, 0, 0.12, 0, {
    segments: 8,
    castShadow: false,
  });
  if (canAttachCc0) {
    attachCc0Model(barLanternMount, 'Lantern_01', {
      ...cc0Common,
      targetHeight: 0.34,
      emissiveTint: 0xffa848,
      emissiveIntensity: 0.85,
      replaceChildren: [barLanternBox],
    });
  }

  const chandelier = new THREE.Group();
  chandelier.position.set(0.3, 2.85, -0.9);
  tavern.add(chandelier);
  addCylinder(chandelier, 0.02, 0.02, 0.55, mats.iron, 0, -0.27, 0, { segments: 8 });
  addCylinder(chandelier, 0.52, 0.52, 0.06, mats.iron, 0, -0.55, 0, { open: true, segments: 20 });
  for (let c = 0; c < 4; c++) {
    const a = (c / 4) * Math.PI * 2;
    addCylinder(chandelier, 0.022, 0.025, 0.14, mats.parchment, Math.cos(a) * 0.48, -0.45, Math.sin(a) * 0.48, {
      segments: 8,
    });
    addCylinder(chandelier, 0.004, 0.022, 0.075, mats.amberFlame, Math.cos(a) * 0.48, -0.35, Math.sin(a) * 0.48, {
      segments: 7,
      castShadow: false,
    });
  }

  for (const [tx, tz] of [[-2.95, 1.05], [2.65, 1.15]]) {
    const tbl = new THREE.Group();
    tbl.position.set(tx, 0, tz);
    tavern.add(tbl);
    addCircleShadow(tavern, 0.65, tx, tz, 0.45);
    addCylinder(tbl, 0.52, 0.52, 0.06, mats.wood, 0, 0.74, 0, { segments: 18 });
    addCylinder(tbl, 0.07, 0.1, 0.72, mats.woodDark, 0, 0.36, 0, { segments: 10 });
    addCylinder(tbl, 0.28, 0.32, 0.04, mats.woodDark, 0, 0.02, 0, { segments: 14 });
    addCylinder(tbl, 0.06, 0.07, 0.14, mats.brass, 0.14, 0.84, -0.08, { segments: 12 });
    addCylinder(tbl, 0.025, 0.03, 0.12, mats.parchment, -0.1, 0.83, 0.08, { segments: 10 });
    addCylinder(tbl, 0.004, 0.02, 0.065, mats.amberFlame, -0.1, 0.92, 0.08, { segments: 7, castShadow: false });
    for (const [sx, sz] of [[-0.62, 0.15], [0.58, -0.2]]) {
      addCylinder(tbl, 0.2, 0.2, 0.05, mats.woodDark, sx, 0.46, sz, { segments: 12 });
      addCylinder(tbl, 0.04, 0.06, 0.45, mats.woodDark, sx, 0.225, sz, { segments: 8 });
      addCircleShadow(tavern, 0.24, tx + sx, tz + sz, 0.36);
    }
  }

  // Huge Victorian Oak Gin/Rum Barrels (Cat 2 sits on main barrel at x=-0.55, y=1.18, z=-0.55)
  const barrelSpecs: [number, number, number][] = [
    [-0.55, 0, -0.55],
    [-1.75, 0, -0.85],
    [-1.15, 0, -1.85],
  ];
  for (const [bx, by, bz] of barrelSpecs) {
    addContouredBarrel(
      tavern,
      bx,
      by,
      bz,
      1.16,
      0.5,
      mats,
      reconstructed,
      canAttachCc0 ? { ...cc0Common, rotation: [0, Math.PI, 0] } : undefined
    );
    addCircleShadow(tavern, 0.58, bx, bz, 0.48);
  }

  // -------------------------------------------------------------------------
  // 7. CELLAR SET (Cap IX–XII — Damp Vault, Stair-Head Archway & Oak Door, Wine Alcove, Weathered Chimney Tomb)
  // -------------------------------------------------------------------------
  const cellar = new THREE.Group();
  root.add(cellar);
  if (reconstructed) {
    addBeveledFlagstones(cellar, 8.8, 6.4, mats.stoneDark, mats.slab, 707);
  } else {
    addBox(cellar, 8.8, 0.03, 6.4, mats.stoneDark, 0, 0.015, 0);
  }
  addBox(cellar, 8.8, 2.85, 0.26, mats.cobble, 0, 1.425, -3.05);
  addBox(cellar, 0.26, 2.85, 6.4, mats.cobble, -4.25, 1.425, 0);
  addBox(cellar, 8.72, 0.52, 0.3, mats.stoneDark, 0, 0.26, -3.03, { chamfer: 0.02 });
  for (const px of [-3.5, 1.4, 3.2]) {
    addBox(cellar, 0.34, 2.85, 0.38, mats.stoneDark, px, 1.425, -2.98, { chamfer: 0.02 });
  }
  addIndoorCeiling(cellar, mats.stoneDark, mats.woodDark, 2.84);
  if (reconstructed) {
    addWallTrimAndBeams(cellar, mats.woodDark, mats.stoneDark, 2.82);
    // Subtle flush damp stone staining panels along cellar vault floor line
    addBox(cellar, 1.75, 0.44, 0.03, mats.stoneDark, -2.95, 0.54, -2.9, { chamfer: 0.01, castShadow: false });
    addBox(cellar, 1.55, 0.4, 0.03, mats.stoneDark, 2.1, 0.5, -2.9, { chamfer: 0.01, castShadow: false });
    addBox(cellar, 0.03, 0.48, 1.9, mats.stoneDark, -4.1, 0.52, 0.8, { chamfer: 0.01, castShadow: false });
    // Wooden wine rack alcove on back-right wall
    const wineRack = new THREE.Group();
    wineRack.position.set(2.3, 0, -2.65);
    cellar.add(wineRack);
    addBox(wineRack, 1.15, 1.48, 0.44, mats.woodDark, 0, 0.74, 0, { chamfer: 0.02 });
    for (const wy of [0.32, 0.68, 1.04, 1.38]) {
      addBox(wineRack, 1.04, 0.04, 0.4, mats.wood, 0, wy, 0.02);
      if (wy < 1.35) {
        for (let wb = -2; wb <= 2; wb++) {
          addCylinder(wineRack, 0.038, 0.04, 0.32, mats.stoneDark, wb * 0.19, wy + 0.06, 0.04, {
            rotation: [Math.PI / 2, 0, 0],
            segments: 8,
          });
        }
      }
    }
    addGroundShadow(cellar, 1.25, 0.56, 2.3, -2.65, 0.45);
  } else {
    addBox(cellar, 1.8, 0.95, 0.02, mats.moss, -3.0, 0.62, -2.89, { castShadow: false });
    addBox(cellar, 1.6, 0.85, 0.02, mats.moss, 2.1, 0.52, -2.89, { castShadow: false });
    addBox(cellar, 0.02, 1.1, 2.1, mats.moss, -4.08, 0.7, 0.8, { castShadow: false });
  }

  // Dripping damp floor puddle + animated concentric ripple ring
  const cellarPuddle = new THREE.Mesh(
    new THREE.CircleGeometry(0.58, 22).rotateX(-Math.PI / 2),
    reconstructed ? mats.waterPuddle : makeLightBeamMaterial(0x1f2d3c, 0.55)
  );
  cellarPuddle.position.set(-2.95, 0.036, -1.75);
  cellar.add(cellarPuddle);
  const puddleRippleRing = new THREE.Mesh(
    new THREE.RingGeometry(0.14, 0.19, 24).rotateX(-Math.PI / 2),
    makeLightBeamMaterial(0x7c97c2, 0.34)
  );
  puddleRippleRing.position.set(-2.95, 0.039, -1.75);
  puddleRippleRing.visible = reconstructed;
  cellar.add(puddleRippleRing);
  addCylinder(cellar, 0.03, 0.03, 1.8, mats.iron, -2.95, 1.8, -2.82, { segments: 8 });
  const cellarDrip = addSphere(cellar, 0.025, mats.glass, -2.95, 0.85, -2.68, [0.7, 1.5, 0.7], { castShadow: false });

  // Wooden staircase descending from (+2.6, 1.8, -0.6) down to (0.6, 0, 0.3) + Stair-Head Stone Arch & Oak Landing Door
  const stairs = new THREE.Group();
  cellar.add(stairs);
  addGroundShadow(cellar, 2.65, 1.32, 1.75, -0.2, 0.52);
  for (let s = 0; s < 7; s++) {
    const sx = 0.75 + s * 0.34;
    const sy = 0.14 + s * 0.24;
    addBox(stairs, 0.42, 0.1, 1.15, mats.woodDark, sx, sy, -0.2, { chamfer: 0.015 });
    if (reconstructed) {
      const railY = 0.4 + s * 0.22;
      addCylinder(stairs, 0.02, 0.024, Math.max(0.28, railY - sy + 0.32), mats.wood, sx, sy + 0.24, 0.38, {
        segments: 8,
      });
    }
  }
  addBox(stairs, 2.65, 0.1, 0.1, mats.wood, 1.8, 1.1, 0.4, { rotation: [0, 0, 0.62], chamfer: 0.02 });
  addBox(stairs, 0.09, 0.72, 0.09, mats.woodDark, 0.75, 0.4, 0.38, { chamfer: 0.015 });
  addBox(stairs, 0.09, 0.72, 0.09, mats.woodDark, 2.75, 1.72, 0.38, { chamfer: 0.015 });
  if (reconstructed) {
    // Stone & brick upper landing pier + studded cellar oak door so stairs never float in empty space
    addBox(stairs, 0.92, 1.65, 1.52, mats.cobble, 3.22, 0.825, -0.2, { chamfer: 0.02 });
    addBox(stairs, 0.98, 0.12, 1.58, mats.stoneDark, 3.22, 1.68, -0.2, { chamfer: 0.02 });
    addBox(stairs, 0.32, 1.62, 0.28, mats.stone, 3.12, 2.48, -0.84, { chamfer: 0.02 });
    addBox(stairs, 0.32, 1.62, 0.28, mats.stone, 3.12, 2.48, 0.44, { chamfer: 0.02 });
    addBox(stairs, 0.36, 0.26, 1.62, mats.stoneDark, 3.12, 3.22, -0.2, { chamfer: 0.02 });
    addBox(stairs, 0.09, 1.48, 1.02, mats.wood, 3.35, 2.42, -0.14, { rotation: [0, 0.32, 0], chamfer: 0.015 });
  }

  // Mason's Workbench + Stacked Bricks + Interactive Trowel & Crowbar
  const workbench = new THREE.Group();
  workbench.position.set(-2.95, 0, 0.85);
  cellar.add(workbench);
  addGroundShadow(cellar, 0.92, 1.58, -2.95, 0.85, 0.48);
  addBox(workbench, 0.78, 0.07, 1.44, mats.wood, 0, 0.76, 0, { chamfer: 0.02 });
  for (const sx of [-0.31, 0.31]) {
    for (const sz of [-0.62, 0.62]) {
      addBox(workbench, 0.07, 0.74, 0.07, mats.woodDark, sx, 0.37, sz);
    }
  }
  for (let b = 0; b < 5; b++) {
    addBox(workbench, 0.24, 0.09, 0.13, mats.brick, -0.05, 0.84 + Math.floor(b / 2) * 0.095, -0.35 + (b % 2) * 0.15, {
      chamfer: 0.008,
    });
  }
  const benchTrowel = new THREE.Group();
  benchTrowel.position.set(0.12, 0.81, 0.28);
  benchTrowel.rotation.y = 0.5;
  workbench.add(benchTrowel);
  addCylinder(benchTrowel, 0.018, 0.018, 0.14, mats.wood, 0, 0, 0, { rotation: [Math.PI / 2, 0, 0], segments: 8 });
  addBox(benchTrowel, 0.09, 0.012, 0.15, mats.iron, 0, 0, 0.13);

  const benchCrowbar = new THREE.Group();
  benchCrowbar.position.set(-0.18, 0.81, 0.22);
  benchCrowbar.rotation.set(Math.PI / 2, 0.2, 0.15);
  workbench.add(benchCrowbar);
  addCylinder(benchCrowbar, 0.018, 0.018, 0.66, mats.iron, 0, 0, 0, { segments: 8 });

  // Cellar Crate & Contoured Cask (CC0 Barrel_01 in Reconstructed)
  const crate = new THREE.Group();
  crate.position.set(2.75, 0, 1.55);
  crate.rotation.y = -0.25;
  cellar.add(crate);
  addGroundShadow(cellar, 0.92, 0.92, 2.75, 1.55, 0.48, -0.25);
  addBox(crate, 0.78, 0.72, 0.78, mats.wood, 0, 0.36, 0, { chamfer: 0.02 });
  addBox(crate, 0.82, 0.08, 0.82, mats.woodDark, 0, 0.68, 0);
  addBox(crate, 0.82, 0.08, 0.82, mats.woodDark, 0, 0.08, 0);
  addContouredBarrel(
    cellar,
    1.85,
    0,
    1.85,
    0.88,
    0.35,
    mats,
    reconstructed,
    canAttachCc0 ? { ...cc0Common, rotation: [0, Math.PI, 0] } : undefined
  );
  addCircleShadow(cellar, 0.44, 1.85, 1.85, 0.44);

  // False Chimney Salient at x=-1.0, z=-1.75 with Weathered Masonry Piers & Shadowed Tomb Cavity
  const chimney = new THREE.Group();
  chimney.position.set(-1.0, 0, -1.75);
  cellar.add(chimney);
  addGroundShadow(cellar, 2.3, 1.05, -1.0, -1.65, 0.55);
  const pierMat = reconstructed ? mats.cobble : mats.plasterAsh;
  addBox(chimney, 0.46, 3.15, 0.72, pierMat, -0.78, 1.575, 0, { chamfer: 0.02, uvTileSize: 0.72 });
  addBox(chimney, 0.46, 3.15, 0.72, pierMat, 0.78, 1.575, 0, { chamfer: 0.02, uvTileSize: 0.72 });
  addBox(chimney, 2.04, 0.72, 0.72, pierMat, 0, 2.74, 0, { chamfer: 0.02, uvTileSize: 0.72 });
  addBox(chimney, 2.12, 0.14, 0.82, mats.stoneDark, 0, 2.34, 0.03, { chamfer: 0.02 });
  if (reconstructed) {
    addBox(chimney, 0.28, 0.22, 0.12, mats.stone, 0, 2.34, 0.40, { chamfer: 0.02 });
    addBox(chimney, 0.5, 0.36, 0.76, mats.stoneDark, -0.78, 0.18, 0, { chamfer: 0.015 });
    addBox(chimney, 0.5, 0.36, 0.76, mats.stoneDark, 0.78, 0.18, 0, { chamfer: 0.015 });
  }
  addBox(chimney, 1.2, 2.32, 0.18, mats.brick, 0, 1.16, -0.22);
  addBox(chimney, 1.12, 0.02, 0.55, mats.slab, 0, 0.036, 0.05, { castShadow: false });

  // Removable / Collapsing Brick Wall Front Panel with 3D brick-course relief
  const brickWallPivot = new THREE.Group();
  brickWallPivot.position.set(0, 0.02, 0.31);
  chimney.add(brickWallPivot);
  addBox(brickWallPivot, 1.12, 2.02, 0.14, mats.mortar, 0, 1.01, 0);
  if (reconstructed) {
    for (let row = 0; row < 12; row++) {
      const offset = (row % 2) * 0.13;
      for (let col = -2; col <= 1; col++) {
        const bx = -0.34 + col * 0.27 + offset;
        if (Math.abs(bx) > 0.48) continue;
        addBox(brickWallPivot, 0.24, 0.13, 0.16, mats.brick, bx, 0.12 + row * 0.16, 0.01, {
          chamfer: 0.01,
        });
      }
    }
  } else {
    for (let row = 0; row < 8; row++) {
      const offset = (row % 2) * 0.13;
      for (let col = -1; col <= 1; col++) {
        addBox(brickWallPivot, 0.32, 0.2, 0.16, mats.brick, col * 0.35 + offset * 0.35 - 0.05, 0.16 + row * 0.24, 0.01, {
          chamfer: 0,
        });
      }
    }
  }
  const freshPlasterFace = addBox(brickWallPivot, 1.14, 2.04, 0.03, mats.plasterAsh, 0, 1.02, 0.095);

  const collapsedBricks: { mesh: THREE.Mesh; tx: number; ty: number; tz: number; rx: number; ry: number }[] = [];
  const randBricks = mulberry32(77);
  for (let i = 0; i < 14; i++) {
    const bm = addBox(cellar, 0.24, 0.1, 0.13, mats.brick, -1.0, 0.9, -1.4, {
      chamfer: reconstructed ? 0.008 : 0,
    });
    collapsedBricks.push({
      mesh: bm,
      tx: -1.0 + (randBricks() - 0.5) * 1.65,
      ty: 0.08 + (i % 3) * 0.06,
      tz: -0.95 + randBricks() * 1.15,
      rx: (randBricks() - 0.5) * 0.5,
      ry: randBricks() * Math.PI,
    });
  }

  const mortarBucket = new THREE.Group();
  mortarBucket.position.set(-2.3, 0, -0.8);
  cellar.add(mortarBucket);
  addCircleShadow(cellar, 0.28, -2.3, -0.8, 0.42);
  addCylinder(mortarBucket, 0.22, 0.17, 0.34, mats.woodDark, 0, 0.17, 0, { segments: 14 });
  addCylinder(mortarBucket, 0.19, 0.19, 0.06, mats.mortar, 0, 0.28, 0, { segments: 14 });

  const floorAxe = new THREE.Group();
  floorAxe.position.set(1.2, 0.04, 1.25);
  floorAxe.rotation.set(Math.PI / 2, 0.4, 0.3);
  cellar.add(floorAxe);
  addGroundShadow(cellar, 0.52, 0.85, 1.2, 1.25, 0.38, 0.3);
  const floorAxeFallbacks: THREE.Object3D[] = [
    addCylinder(floorAxe, 0.025, 0.025, 0.82, mats.wood, 0, 0, 0, { segments: 10 }),
    addBox(floorAxe, 0.22, 0.16, 0.04, mats.iron, 0.1, 0.32, 0, { chamfer: 0.01 }),
  ];
  if (canAttachCc0) {
    attachCc0Model(floorAxe, 'Hero_Axe', {
      ...cc0Common,
      targetHeight: 0.78,
      position: [0, -0.38, 0],
      rotation: [0, Math.PI / 2, 0],
      replaceChildren: floorAxeFallbacks,
    });
  }

  const cellarSconce = new THREE.Group();
  cellarSconce.position.set(0.65, 1.72, -2.74);
  cellar.add(cellarSconce);
  addBox(cellarSconce, 0.06, 0.06, 0.22, mats.iron, 0, 0, -0.1);
  const cellarWallLanternFallback: THREE.Object3D[] = [
    addBox(cellarSconce, 0.18, 0.04, 0.18, mats.iron, 0, 0.03, 0),
    addBox(cellarSconce, 0.18, 0.04, 0.18, mats.iron, 0, 0.3, 0),
  ];
  const cellarWallFlame = addCylinder(cellarSconce, 0.005, 0.024, 0.08, mats.amberFlame, 0, 0.16, 0, {
    segments: 8,
    castShadow: false,
  });
  if (canAttachCc0) {
    attachCc0Model(cellarSconce, 'Lantern_01', {
      ...cc0Common,
      targetHeight: 0.34,
      emissiveTint: 0xffa848,
      emissiveIntensity: 0.85,
      replaceChildren: cellarWallLanternFallback,
    });
  }

  const cellarDustMotes: { mesh: THREE.Mesh; x0: number; y0: number; z0: number; phase: number }[] = [];
  if (reconstructed) {
    const randDust = mulberry32(83);
    for (let d = 0; d < 16; d++) {
      const x0 = -2.2 + randDust() * 4.0;
      const y0 = 0.4 + randDust() * 1.9;
      const z0 = -2.1 + randDust() * 3.2;
      const m = addSphere(cellar, 0.0055, dustMoteMat, x0, y0, z0, [1, 1, 1], { castShadow: false });
      cellarDustMotes.push({ mesh: m, x0, y0, z0, phase: randDust() * 6.28 });
    }
  }

  const setGroups: Record<SetId, THREE.Group> = {
    cell,
    parlor,
    garden,
    fire: fireSet,
    ruins,
    tavern,
    cellar,
  };

  const vfxSystem = createVfxSystem();
  root.add(vfxSystem.group);

  function updateSets(opts: {
    t: number;
    setId: SetId;
    showPets: boolean;
    parlorImpoverished: boolean;
    nooseHangingPluto: boolean;
    fireIntensity: number;
    plasterReliefVisible: boolean;
    wallState: 'intact' | 'open' | 'sealed' | 'collapsed';
    wallCollapseProgress: number;
    axeOnFloor: boolean;
    knifeOnFloor?: boolean;
    narratorHeldProp?: string | null;
    visualTier?: NarrativeVisualTier;
    parlorActionImpact?: number;
    parlorBottleDropped?: boolean;
    bottleDropElapsed?: number;
    bottleDropStartPos?: [number, number, number];
    bottleDropRestPos?: [number, number, number];
    actionDustPos?: [number, number, number] | null;
  }) {
    for (const [id, grp] of Object.entries(setGroups)) {
      grp.visible = id === opts.setId;
    }
    if (skirtMesh) {
      skirtMesh.visible = opts.setId !== 'garden' && opts.setId !== 'ruins';
    }
    vfxSystem.update({
      t: opts.t,
      setId: opts.setId,
      fireIntensity: opts.fireIntensity,
      wallState: opts.wallState,
      wallCollapseProgress: opts.wallCollapseProgress,
      actionDustPos: opts.actionDustPos ?? null,
      actionImpact: opts.parlorActionImpact ?? 0,
    });

    const tier = opts.visualTier ?? 4;
    const moteRatio = tier === 1 ? 0.35 : tier === 2 ? 0.6 : tier === 3 ? 0.85 : 1.0;

    cellCandleFlame.scale.set(
      0.65 + Math.sin(opts.t * 15) * 0.1,
      1.55 + Math.cos(opts.t * 19) * 0.22,
      0.65 + Math.sin(opts.t * 13) * 0.1
    );
    const shackleSway = evaluatePendulumSway(opts.t, {
      amplitudeRad: 0.06,
      freqHz: 0.22,
      phaseOffset: 0.2,
    });
    shackleChain.rotation.z = shackleSway.angleZ;
    loosePage.rotation.y = -0.05 + Math.sin(opts.t * 2.2) * 0.03;
    for (let i = 0; i < cellMotes.length; i++) {
      const cm = cellMotes[i];
      cm.mesh.visible = i < Math.round(cellMotes.length * moteRatio);
      cm.mesh.position.set(
        cm.x0 + Math.sin(opts.t * 0.7 + cm.phase) * 0.12,
        cm.y0 + Math.cos(opts.t * 0.55 + cm.phase) * 0.09,
        cm.z0 + Math.sin(opts.t * 0.6 + cm.phase * 1.3) * 0.12
      );
    }

    petsGroup.visible = opts.showPets && !opts.parlorImpoverished;
    richDecor.visible = !opts.parlorImpoverished;
    poorDecor.visible = opts.parlorImpoverished;
    hearthFlame.scale.setScalar((opts.parlorImpoverished ? 0.35 : 0.85) + Math.sin(opts.t * 14) * 0.18);
    pendulumPivot.rotation.z = Math.sin(opts.t * 2.4) * 0.22;
    cageBasket.rotation.z = Math.sin(opts.t * 1.8) * 0.05;
    cageBird.position.y = 0.2 + Math.abs(Math.sin(opts.t * 5.2)) * 0.025;
    const parlorImpact = clamp(opts.parlorActionImpact ?? 0, 0, 1);
    sideTable.rotation.set(
      Math.cos(opts.t * 24) * 0.055 * parlorImpact,
      0,
      Math.sin(opts.t * 28) * 0.085 * parlorImpact
    );
    goldfish.position.set(
      0.1 + Math.cos(opts.t * 1.9) * 0.08,
      0.91 + Math.sin(opts.t * 3.1) * 0.015 + Math.sin(opts.t * 22) * 0.022 * parlorImpact,
      -0.06 + Math.sin(opts.t * 1.9) * 0.06
    );
    goldfish.rotation.y = -opts.t * 1.9;
    dogTail.rotation.z = Math.sin(opts.t * 6.5) * 0.35;
    for (let r = 0; r < rabbits.length; r++) {
      rabbits[r].position.y = Math.max(0, Math.sin(opts.t * 3.8 + r * 1.7)) * 0.025;
    }
    monkeyBody.rotation.z = Math.sin(opts.t * 2.6) * 0.09;
    parlorKnife.visible = Boolean(opts.knifeOnFloor) && opts.narratorHeldProp !== 'knife';

    const showDroppedBottle =
      opts.setId === 'parlor' &&
      Boolean(opts.parlorBottleDropped) &&
      opts.narratorHeldProp !== 'bottle';
    parlorDroppedBottle.visible = showDroppedBottle;
    if (showDroppedBottle && opts.bottleDropStartPos && opts.bottleDropRestPos) {
      const bottleBody = evaluateFallingBody(Math.max(0, opts.bottleDropElapsed ?? 0), {
        startPos: opts.bottleDropStartPos,
        restPos: opts.bottleDropRestPos,
        initialVelocity: [0.65, 0.85, -0.55],
        restRotation: [Math.PI / 2, 0.42, 0.15],
        spinRate: [5.4, 3.8, -4.6],
        floorY: 0.052,
        restitution: 0.32,
        gravity: 9.81,
        friction: 0.64,
      });
      parlorDroppedBottle.position.set(bottleBody.x, bottleBody.y, bottleBody.z);
      parlorDroppedBottle.rotation.set(bottleBody.rx, bottleBody.ry, bottleBody.rz);
    }

    gardenLanternGlow.scale.setScalar(0.92 + Math.sin(opts.t * 11) * 0.14);
    canopy1.rotation.z = Math.sin(opts.t * 0.9) * 0.03;
    canopy2.rotation.z = Math.sin(opts.t * 1.1 + 0.5) * 0.04;
    benchRope.visible = !opts.nooseHangingPluto;
    nooseGroup.visible = opts.nooseHangingPluto;
    hangedShadow.visible = opts.nooseHangingPluto;
    if (opts.nooseHangingPluto) {
      const nooseSway = evaluatePendulumSway(opts.t, {
        amplitudeRad: 0.075,
        freqHz: 0.3,
        phaseOffset: 0.4,
        gustStrength: 0.24,
      });
      nooseGroup.rotation.z = nooseSway.angleZ;
    }
    for (let i = 0; i < gardenMistMotes.length; i++) {
      const gm = gardenMistMotes[i];
      gm.mesh.visible = i < Math.round(gardenMistMotes.length * moteRatio);
      gm.mesh.position.set(
        gm.x0 + Math.sin(opts.t * 0.5 + gm.phase) * 0.22,
        gm.y0 + Math.cos(opts.t * 0.45 + gm.phase) * 0.08,
        gm.z0 + Math.cos(opts.t * 0.4 + gm.phase) * 0.18
      );
    }

    const beamSway = evaluatePendulumSway(opts.t, {
      amplitudeRad: 0.025,
      freqHz: 0.34,
      phaseOffset: 1.1,
    });
    fallingBeam.rotation.z = -0.22 + beamSway.angleZ;
    for (let i = 0; i < flames.length; i++) {
      const f = flames[i];
      const pulse = 0.72 + Math.sin(opts.t * 12 + i * 1.3) * 0.32;
      const intensity = Math.max(0.3, opts.fireIntensity);
      f.scale.set(0.85 * pulse, (0.95 + 0.55 * pulse) * intensity, 0.85 * pulse);
    }
    for (const sp of smokePlumes) {
      const cyc = ((opts.t * 0.25 + sp.phase) % 1 + 1) % 1;
      sp.mesh.position.set(
        sp.x0 + Math.sin(opts.t * 0.9 + sp.phase) * 0.22,
        sp.y0 + cyc * 0.85,
        sp.z0 + Math.cos(opts.t * 0.75 + sp.phase) * 0.16
      );
      sp.mesh.scale.set(1.1 + cyc * 0.5, 0.72 + cyc * 0.35, 1.0 + cyc * 0.45);
    }
    for (const em of embers) {
      const cycle = ((opts.t * em.speed + em.phase) % 3.0) / 3.0;
      em.mesh.position.set(
        em.x0 + Math.sin(opts.t * 3.0 + em.phase) * 0.25,
        0.5 + cycle * 2.4,
        em.z0 + Math.cos(opts.t * 2.5 + em.phase) * 0.2
      );
      em.mesh.scale.setScalar(1.0 - cycle * 0.75);
    }

    relief.visible = opts.plasterReliefVisible;
    for (const a of ashMotes) {
      a.mesh.position.set(
        a.x0 + Math.sin(opts.t * 0.8 + a.phase) * 0.35,
        a.y0 + Math.cos(opts.t * 0.6 + a.phase) * 0.18,
        a.z0 + Math.sin(opts.t * 0.7 + a.phase * 1.3) * 0.25
      );
    }

    chandelier.rotation.z = Math.sin(opts.t * 1.35) * 0.045;
    barLanternFlame.scale.setScalar(0.9 + Math.sin(opts.t * 13) * 0.16);

    const dripCycle = (opts.t * 0.9) % 1;
    cellarDrip.position.y = 1.15 - dripCycle * 1.08;
    cellarPuddle.scale.setScalar(1.0 + Math.sin(dripCycle * Math.PI * 2) * 0.04);
    puddleRippleRing.scale.setScalar(0.45 + dripCycle * 2.4);
    cellarWallFlame.scale.setScalar(0.9 + Math.sin(opts.t * 12) * 0.16);
    for (let i = 0; i < cellarDustMotes.length; i++) {
      const dm = cellarDustMotes[i];
      dm.mesh.visible = i < Math.round(cellarDustMotes.length * moteRatio);
      dm.mesh.position.set(
        dm.x0 + Math.sin(opts.t * 0.6 + dm.phase) * 0.15,
        dm.y0 + Math.cos(opts.t * 0.5 + dm.phase) * 0.1,
        dm.z0 + Math.sin(opts.t * 0.55 + dm.phase * 1.2) * 0.15
      );
    }

    floorAxe.visible = opts.axeOnFloor && opts.narratorHeldProp !== 'axe';
    benchTrowel.visible = opts.narratorHeldProp !== 'trowel';
    benchCrowbar.visible = opts.narratorHeldProp !== 'crowbar';

    if (opts.wallState === 'open') {
      brickWallPivot.visible = false;
      for (const b of collapsedBricks) b.mesh.visible = false;
    } else if (opts.wallState === 'intact' || opts.wallState === 'sealed') {
      brickWallPivot.visible = true;
      brickWallPivot.rotation.set(0, 0, 0);
      brickWallPivot.position.set(0, 0.02, 0.31);
      freshPlasterFace.visible = opts.wallState === 'sealed';
      for (const b of collapsedBricks) b.mesh.visible = false;
    } else {
      brickWallPivot.visible = true;
      const p = clamp(opts.wallCollapseProgress, 0, 1);
      brickWallPivot.rotation.set(p * (Math.PI / 2 - 0.04), 0, 0);
      brickWallPivot.position.set(0, 0.02 + p * 0.06, 0.31 + p * 0.25);
      const collapseElapsedSec = p * 2.2;
      for (let i = 0; i < collapsedBricks.length; i++) {
        const b = collapsedBricks[i];
        b.mesh.visible = p > 0.03;
        const body = evaluateFallingBody(collapseElapsedSec, {
          startPos: [-1.0 + (i % 4) * 0.12 - 0.18, 0.85 + Math.floor(i / 4) * 0.22, -1.42],
          restPos: [b.tx, b.ty, b.tz],
          initialVelocity: [(b.tx + 1.0) * 1.15, 0.65 + (i % 3) * 0.35, (b.tz + 1.42) * 1.15],
          restRotation: [b.rx, b.ry, 0],
          spinRate: [3.2, 2.6, ((i % 2) * 2 - 1) * 3.0],
          floorY: b.ty,
          restitution: 0.34,
          gravity: 9.81,
          friction: 0.68,
          delaySec: i * 0.025,
        });
        b.mesh.position.set(body.x, body.y, body.z);
        b.mesh.rotation.set(body.rx, body.ry, body.rz);
      }
    }
  }

  return { root, updateSets };
}

export interface HandPropsMap {
  quill: THREE.Group;
  bottle: THREE.Group;
  knife: THREE.Group;
  axe: THREE.Group;
  crowbar: THREE.Group;
  trowel: THREE.Group;
  cane: THREE.Group;
  lantern: THREE.Group;
}

export function createHandProps(mats: StudioMaterials): HandPropsMap {
  const quill = new THREE.Group();
  const quillShaft = makeTube(
    [
      new THREE.Vector3(0, -0.03, 0.02),
      new THREE.Vector3(-0.006, 0.07, 0.05),
      new THREE.Vector3(-0.022, 0.19, 0.09),
    ],
    0.0045,
    mats.paper,
    { segments: 8, radialSegments: 6, endRadius: 0.002 }
  );
  quill.add(quillShaft);
  const vaneGeo = makeRibbonLockGeometry(
    [
      [-0.004, 0.07, 0.05],
      [-0.016, 0.14, 0.07],
      [-0.025, 0.2, 0.092],
    ],
    { width: 0.036, thickness: 0.005, startTaper: 0.35, endTaper: 0.2, segments: 6 }
  );
  quill.add(new THREE.Mesh(vaneGeo, mats.whiteFur));

  const bottle = new THREE.Group();
  const bottleLathe = new THREE.LatheGeometry(
    [
      new THREE.Vector2(0, 0),
      new THREE.Vector2(0.048, 0),
      new THREE.Vector2(0.05, 0.16),
      new THREE.Vector2(0.022, 0.21),
      new THREE.Vector2(0.016, 0.28),
      new THREE.Vector2(0.022, 0.295),
    ],
    16
  );
  const bottleBody = new THREE.Mesh(bottleLathe, mats.foliage);
  bottleBody.position.set(0, -0.06, 0.02);
  bottleBody.rotation.x = 0.3;
  bottleBody.castShadow = true;
  bottle.add(bottleBody);
  addCylinder(bottle, 0.051, 0.051, 0.075, mats.parchment, 0, 0.02, 0.045, { rotation: [0.3, 0, 0], segments: 14 });
  addCylinder(bottle, 0.015, 0.015, 0.028, mats.leather, 0, 0.22, 0.1, { rotation: [0.3, 0, 0], segments: 10 });

  const knife = new THREE.Group();
  addCylinder(knife, 0.012, 0.014, 0.12, mats.woodDark, 0, 0, 0.04, { rotation: [Math.PI / 2, 0, 0], segments: 10 });
  addBox(knife, 0.03, 0.036, 0.016, mats.brass, 0, 0, 0.102, { chamfer: 0.004 });
  addBox(knife, 0.005, 0.022, 0.145, mats.iron, 0, 0, 0.175, { chamfer: 0.002 });

  const axe = new THREE.Group();
  const axeHaft = makeTube(
    [
      new THREE.Vector3(0, -0.12, 0.01),
      new THREE.Vector3(0, 0.22, 0.07),
      new THREE.Vector3(0, 0.56, 0.16),
    ],
    0.022,
    mats.wood,
    { segments: 10, radialSegments: 10, endRadius: 0.024 }
  );
  axe.add(axeHaft);
  addBox(axe, 0.042, 0.15, 0.22, mats.iron, 0, 0.55, 0.18, { chamfer: 0.014 });
  addBox(axe, 0.014, 0.17, 0.055, mats.brass, 0, 0.55, 0.29, { chamfer: 0.005 });

  const crowbar = new THREE.Group();
  addCylinder(crowbar, 0.016, 0.016, 0.62, mats.iron, 0, 0.18, 0.08, { rotation: [0.4, 0, 0], segments: 8 });
  addBox(crowbar, 0.02, 0.06, 0.1, mats.iron, 0, 0.45, 0.22, { rotation: [-0.45, 0, 0], chamfer: 0.004 });

  const trowel = new THREE.Group();
  addCylinder(trowel, 0.018, 0.015, 0.14, mats.wood, 0, 0, 0.04, { rotation: [Math.PI / 2, 0, 0], segments: 10 });
  addCylinder(trowel, 0.018, 0.018, 0.025, mats.brass, 0, 0, 0.1, { rotation: [Math.PI / 2, 0, 0], segments: 10 });
  addBox(trowel, 0.09, 0.01, 0.14, mats.iron, 0, 0, 0.17, { chamfer: 0.003 });

  const cane = new THREE.Group();
  addCylinder(cane, 0.016, 0.011, 0.92, mats.woodDark, 0, -0.34, 0.14, { rotation: [0.45, 0, 0], segments: 12 });
  const caneCrook = makeTube(
    [
      new THREE.Vector3(0, 0.04, 0.03),
      new THREE.Vector3(0, 0.09, -0.01),
      new THREE.Vector3(0, 0.06, -0.07),
    ],
    0.016,
    mats.brass,
    { segments: 8, radialSegments: 8, endRadius: 0.014 }
  );
  cane.add(caneCrook);

  const lantern = new THREE.Group();
  addBox(lantern, 0.15, 0.024, 0.15, mats.iron, 0, -0.24, 0.06, { chamfer: 0.006 });
  addBox(lantern, 0.15, 0.028, 0.15, mats.brass, 0, -0.03, 0.06, { chamfer: 0.006 });
  for (const sx of [-0.065, 0.065]) {
    for (const sz of [-0.005, 0.125]) {
      addCylinder(lantern, 0.007, 0.007, 0.21, mats.iron, sx, -0.135, sz, { segments: 6 });
    }
  }
  addBox(lantern, 0.11, 0.18, 0.11, mats.glass, 0, -0.135, 0.06, { castShadow: false });
  addCylinder(lantern, 0.004, 0.024, 0.065, mats.amberFlame, 0, -0.135, 0.06, { segments: 8, castShadow: false });

  return { quill, bottle, knife, axe, crowbar, trowel, cane, lantern };
}
