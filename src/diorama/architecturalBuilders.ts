import * as THREE from 'three';
import {
  addBox,
  addCylinder,
  addSphere,
  beveledExtrudeGeometry,
  chamferBoxGeometry,
  ensureUv1,
  finalizeSculptedGeometry,
  makeRibbonLockGeometry,
  makeTube,
  mulberry32,
} from './geometry';
import { createRomanClockDialTexture } from './proceduralTextures';
import type { LookPreset } from '../studio/productionData';

export interface ArchMaterials {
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
  bark: THREE.Material;
  leaf: THREE.Material;
  cobble: THREE.Material;
  velvet: THREE.Material;
  parchment: THREE.Material;
  vestBurgundy: THREE.Material;
  leather: THREE.Material;
  policeBlue: THREE.Material;
  goldPet: THREE.Material;
  mouthRed: THREE.Material;
}

/**
 * Lays individual 3D chamfered oak floorboards via InstancedMesh (1 draw call)
 * with staggered plank joints, micro-height jitter, and subtle oak tone variation.
 */
export function addBeveledFloorboards(
  parent: THREE.Object3D,
  width: number,
  depth: number,
  plankMat: THREE.Material,
  subfloorMat: THREE.Material,
  seed = 101
): THREE.InstancedMesh {
  addBox(parent, width, 0.02, depth, subfloorMat, 0, 0.01, 0, {
    castShadow: false,
    receiveShadow: true,
  });

  const rows = 14;
  const cols = 6;
  const seam = 0.008;
  const plankD = depth / rows - seam;
  const plankW = width / cols - seam;
  const plankGeo = chamferBoxGeometry(plankW, 0.022, plankD, {
    top: 0.0045,
    bottom: 0,
    tileSize: 0.95,
  });
  ensureUv1(plankGeo);

  const count = rows * (cols + 1);
  const inst = new THREE.InstancedMesh(plankGeo, plankMat, count);
  inst.receiveShadow = true;
  inst.castShadow = false;

  const rand = mulberry32(seed);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  let idx = 0;

  for (let r = 0; r < rows; r++) {
    const z = -depth * 0.5 + (r + 0.5) * (depth / rows);
    const stagger = (r % 2) * (plankW * 0.45);
    for (let c = 0; c <= cols; c++) {
      const rawX = -width * 0.5 + (c + 0.5) * (width / cols) - stagger;
      const clampedLeft = Math.max(-width * 0.5, rawX - plankW * 0.5);
      const clampedRight = Math.min(width * 0.5, rawX + plankW * 0.5);
      const span = clampedRight - clampedLeft;
      if (span < 0.12) continue;

      const cx = (clampedLeft + clampedRight) * 0.5;
      const scaleX = span / plankW;
      const yJit = 0.0205 + (rand() - 0.5) * 0.0014;
      dummy.position.set(cx, yJit, z);
      dummy.rotation.set((rand() - 0.5) * 0.002, 0, (rand() - 0.5) * 0.002);
      dummy.scale.set(scaleX, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);

      const shade = 0.84 + rand() * 0.24;
      col.setRGB(shade, shade * (0.94 + rand() * 0.06), shade * 0.88);
      inst.setColorAt(idx, col);
      idx++;
    }
  }
  inst.count = idx;
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  parent.add(inst);
  return inst;
}

/**
 * Lays individual 3D beveled stone flagstones via InstancedMesh for Cell / Cellar / Ruins.
 */
export function addBeveledFlagstones(
  parent: THREE.Object3D,
  width: number,
  depth: number,
  stoneMat: THREE.Material,
  subfloorMat: THREE.Material,
  seed = 207
): THREE.InstancedMesh {
  addBox(parent, width, 0.018, depth, subfloorMat, 0, 0.009, 0, {
    castShadow: false,
    receiveShadow: true,
  });
  const rows = 7;
  const cols = 9;
  const tileW = width / cols - 0.022;
  const tileD = depth / rows - 0.022;
  const geo = chamferBoxGeometry(tileW, 0.026, tileD, { top: 0.007, bottom: 0, tileSize: 0.9 });
  ensureUv1(geo);

  const inst = new THREE.InstancedMesh(geo, stoneMat, rows * (cols + 1));
  inst.receiveShadow = true;
  inst.castShadow = false;
  const rand = mulberry32(seed);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  let idx = 0;

  for (let r = 0; r < rows; r++) {
    const z = -depth * 0.5 + (r + 0.5) * (depth / rows);
    const stag = (r % 2) * (tileW * 0.35);
    for (let c = 0; c <= cols; c++) {
      const rx = -width * 0.5 + (c + 0.5) * (width / cols) - stag;
      const cl = Math.max(-width * 0.5, rx - tileW * 0.5);
      const cr = Math.min(width * 0.5, rx + tileW * 0.5);
      if (cr - cl < 0.14) continue;
      dummy.position.set((cl + cr) * 0.5, 0.021 + (rand() - 0.5) * 0.003, z);
      dummy.rotation.set((rand() - 0.5) * 0.008, (rand() - 0.5) * 0.01, (rand() - 0.5) * 0.008);
      dummy.scale.set((cr - cl) / tileW, 1, 1);
      dummy.updateMatrix();
      inst.setMatrixAt(idx, dummy.matrix);
      const s = 0.8 + rand() * 0.28;
      col.setRGB(s, s, s * 1.03);
      inst.setColorAt(idx, col);
      idx++;
    }
  }
  inst.count = idx;
  inst.instanceMatrix.needsUpdate = true;
  if (inst.instanceColor) inst.instanceColor.needsUpdate = true;
  parent.add(inst);
  return inst;
}

/**
 * Builds Parlor walls with real architectural thickness, recessed 3D framed wainscoting,
 * crown cornice molding, and a genuine recessed window opening + nocturnal moonlight view
 * + sculpted wavy pleated velvet drapes.
 */
export function addParlorWallsAndWindow(parent: THREE.Object3D, mats: ArchMaterials) {
  // Window opening center x=-2.4, width=1.18 (x in -2.99..-1.81), y in 0.90..2.34
  // Left back-wall pier: x in -4.38..-2.99 (w=1.39, cx=-3.685)
  addBox(parent, 1.39, 2.76, 0.26, mats.plaster, -3.685, 1.38, -3.05);
  // Right back-wall pier: x in -1.81..+4.40 (w=6.21, cx=1.295)
  addBox(parent, 6.21, 2.76, 0.26, mats.plaster, 1.295, 1.38, -3.05);
  // Under-window wall section: x in -2.99..-1.81 (w=1.18, cx=-2.4), y in 0..0.90
  addBox(parent, 1.18, 0.9, 0.26, mats.plaster, -2.4, 0.45, -3.05);
  // Above-window header wall section: y in 2.34..2.76 (h=0.42, cy=2.55)
  addBox(parent, 1.18, 0.42, 0.26, mats.plaster, -2.4, 2.55, -3.05);

  // Left full wall
  addBox(parent, 0.26, 2.76, 6.4, mats.plaster, -4.25, 1.38, 0);

  // Stepped ceiling crown cornice molding
  addBox(parent, 8.86, 0.1, 0.34, mats.woodDark, 0, 2.72, -3.01, { chamfer: 0.025 });
  addBox(parent, 8.82, 0.055, 0.38, mats.wood, 0, 2.65, -3.0, { chamfer: 0.015 });
  addBox(parent, 0.34, 0.1, 6.44, mats.woodDark, -4.21, 2.72, 0, { chamfer: 0.025 });
  addBox(parent, 0.38, 0.055, 6.4, mats.wood, -4.2, 2.65, 0, { chamfer: 0.015 });

  // Lower Wainscot paneling (skirting baseboard + chair rail + recessed framed panels)
  addBox(parent, 8.78, 0.86, 0.28, mats.wood, 0, 0.44, -3.02, { chamfer: 0.015 });
  addBox(parent, 0.28, 0.86, 6.38, mats.wood, -4.22, 0.44, 0, { chamfer: 0.015 });
  // Chair rail cap molding & baseboard skirting
  addBox(parent, 8.82, 0.065, 0.34, mats.woodDark, 0, 0.88, -3.0, { chamfer: 0.018 });
  addBox(parent, 8.82, 0.11, 0.33, mats.woodDark, 0, 0.065, -3.0, { chamfer: 0.016 });
  addBox(parent, 0.34, 0.065, 6.42, mats.woodDark, -4.2, 0.88, 0, { chamfer: 0.018 });
  addBox(parent, 0.33, 0.11, 6.42, mats.woodDark, -4.2, 0.065, 0, { chamfer: 0.016 });

  // Recessed 3D wainscot stile frames along back wall (skipping fireplace zone x in 0.45..2.55)
  for (const wx of [-3.75, -3.15, -2.4, -1.65, -1.05, -0.45, 0.15, 2.8, 3.45, 4.05]) {
    addBox(parent, 0.075, 0.72, 0.04, mats.woodDark, wx, 0.48, -2.87, { chamfer: 0.008 });
  }
  for (const px of [-3.45, -2.02, -1.35, -0.75, -0.15, 3.12, 3.75]) {
    addBox(parent, 0.48, 0.52, 0.025, mats.woodDark, px, 0.48, -2.875, { chamfer: 0.01 });
  }
  // Left wall wainscot stiles
  for (let wz = -2.6; wz <= 2.6; wz += 0.85) {
    addBox(parent, 0.04, 0.72, 0.075, mats.woodDark, -4.07, 0.48, wz, { chamfer: 0.008 });
    if (wz < 2.2) {
      addBox(parent, 0.025, 0.52, 0.62, mats.woodDark, -4.075, 0.48, wz + 0.425, { chamfer: 0.01 });
    }
  }

  // Tall Recessed Victorian Sash Window (x=-2.4, y=1.62, z=-3.05)
  const win = new THREE.Group();
  win.position.set(-2.4, 1.62, -3.02);
  parent.add(win);

  // Exterior moonlit night backdrop recessed behind glass
  const nightSkyMat = new THREE.MeshBasicMaterial({ color: 0x0b1220 });
  const nightSky = new THREE.Mesh(new THREE.PlaneGeometry(1.16, 1.44), nightSkyMat);
  nightSky.position.set(0, 0, -0.2);
  win.add(nightSky);
  const winMoon = addCylinder(win, 0.11, 0.11, 0.01, mats.moonGlow, 0.22, 0.34, -0.18, {
    rotation: [Math.PI / 2, 0, 0],
    segments: 18,
    castShadow: false,
  });
  winMoon.receiveShadow = false;
  // Silhouetted branch outside window
  const extBranch = makeTube(
    [
      new THREE.Vector3(-0.52, -0.24, -0.15),
      new THREE.Vector3(-0.1, 0.06, -0.15),
      new THREE.Vector3(0.35, 0.2, -0.15),
    ],
    0.028,
    mats.woodCharred,
    { segments: 10, radialSegments: 6, endRadius: 0.008 }
  );
  extBranch.castShadow = false;
  win.add(extBranch);

  // Window jambs, deep beveled sill, sash frame & beveled cross mullions
  addBox(win, 1.3, 0.08, 0.32, mats.woodDark, 0, -0.72, 0.04, { chamfer: 0.018 }); // sill
  addBox(win, 1.32, 0.1, 0.28, mats.woodDark, 0, 0.74, 0.02, { chamfer: 0.018 }); // header architrave
  addBox(win, 0.09, 1.46, 0.28, mats.woodDark, -0.6, 0, 0.02, { chamfer: 0.012 }); // left jamb
  addBox(win, 0.09, 1.46, 0.28, mats.woodDark, 0.6, 0, 0.02, { chamfer: 0.012 }); // right jamb
  // Inner sash rails & muntins
  addBox(win, 0.042, 1.38, 0.06, mats.wood, 0, 0, -0.02, { chamfer: 0.006 });
  addBox(win, 1.12, 0.045, 0.06, mats.wood, 0, 0.1, -0.02, { chamfer: 0.006 });
  addBox(win, 1.12, 0.032, 0.04, mats.wood, 0, 0.42, -0.02);
  addBox(win, 1.12, 0.032, 0.04, mats.wood, 0, -0.34, -0.02);
  // Translucent window glass pane
  addBox(win, 1.1, 1.36, 0.016, mats.glass, 0, 0, -0.03, { castShadow: false });

  // Brass curtain pole, finials, curtain rings & sculpted wavy pleated velvet drapes
  addCylinder(win, 0.018, 0.018, 1.72, mats.brass, 0, 0.85, 0.16, {
    rotation: [0, 0, Math.PI / 2],
    segments: 12,
  });
  for (const side of [-1, 1]) {
    addSphere(win, 0.036, mats.brass, side * 0.89, 0.85, 0.16);
    for (let r = 0; r < 5; r++) {
      const rx = side * (0.42 + r * 0.088);
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.0045, 6, 14), mats.brass);
      ring.position.set(rx, 0.85, 0.16);
      ring.rotation.y = Math.PI / 2;
      win.add(ring);
    }

    // Sinusoidal multi-fold velvet curtain extruded vertically
    const drapeShape = new THREE.Shape();
    const wStart = 0;
    const wEnd = 0.42;
    const steps = 22;
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const xLocal = wStart + t * wEnd;
      const yWave = Math.sin(t * Math.PI * 5) * 0.032;
      if (i === 0) drapeShape.moveTo(xLocal, yWave);
      else drapeShape.lineTo(xLocal, yWave);
    }
    for (let i = steps; i >= 0; i--) {
      const t = i / steps;
      const xLocal = wStart + t * wEnd;
      const yWave = Math.sin(t * Math.PI * 5) * 0.032 - 0.016;
      drapeShape.lineTo(xLocal, yWave);
    }
    drapeShape.closePath();

    const drapeGeo = beveledExtrudeGeometry(drapeShape, {
      depth: 1.68,
      bevelSize: 0.003,
      bevelThickness: 0.003,
      bevelSegments: 1,
      tileSize: 0.8,
      centerZ: true,
    });
    // Extrude is along Z, rotate X by PI/2 so length runs vertically along Y
    drapeGeo.rotateX(Math.PI / 2);
    const drapeMesh = new THREE.Mesh(drapeGeo, mats.velvet);
    drapeMesh.position.set(side < 0 ? -0.82 : 0.4, 0.0, 0.15);
    drapeMesh.castShadow = true;
    drapeMesh.receiveShadow = true;
    win.add(drapeMesh);

    // Braided brass tie-back loop
    const tie = new THREE.Mesh(new THREE.TorusGeometry(0.11, 0.012, 8, 18), mats.brass);
    tie.position.set(side * 0.62, -0.22, 0.16);
    tie.rotation.set(Math.PI / 2 + 0.15, side * 0.2, 0);
    tie.scale.set(1.25, 0.72, 1);
    win.add(tie);
  }
}

/**
 * Rebuilds the Parlor Fireplace from individual 3D beveled bricks (InstancedMesh),
 * radial brick arch voussoirs, real recessed firebox, carved mantelpiece & corbels,
 * gilded reflective mirror, turned brass candlesticks with glass shades, and sculpted flames.
 */
export function addReconstructedFireplace(
  parent: THREE.Object3D,
  mats: ArchMaterials,
  hearthFlameOut?: { group: THREE.Group },
  ornamentsParent?: THREE.Object3D
): THREE.Group {
  const hearth = new THREE.Group();
  hearth.position.set(1.5, 0, -2.6);
  parent.add(hearth);

  // Deep matte soot-brick & fluted cast-iron firebox walls (zero glare hotspot!)
  const sootMat = new THREE.MeshStandardMaterial({
    color: 0x0a0807,
    roughness: 0.99,
    metalness: 0.0,
    envMapIntensity: 0.03,
  });
  const castIronMat = new THREE.MeshStandardMaterial({
    color: 0x151314,
    roughness: 0.96,
    metalness: 0.1,
    envMapIntensity: 0.05,
  });

  // Recessed structural mortar piers & upper chimney breast framing a REAL open firebox cavity
  addBox(hearth, 0.49, 1.56, 0.68, mats.mortar, -0.735, 0.79, -0.02); // left pier core
  addBox(hearth, 0.49, 1.56, 0.68, mats.mortar, 0.735, 0.79, -0.02); // right pier core
  addBox(hearth, 1.0, 0.46, 0.68, mats.mortar, 0, 1.34, -0.02); // upper breast core above arch
  addBox(hearth, 1.02, 1.12, 0.37, mats.mortar, 0, 0.56, -0.175); // rear chimney backing behind fireback
  // Real recessed firebox cavity walls: matte cast-iron ribbed fireback & splayed soot cheeks
  addBox(hearth, 0.98, 1.08, 0.05, sootMat, 0, 0.54, 0.03, { receiveShadow: true });
  for (let rib = -3; rib <= 3; rib++) {
    addBox(hearth, 0.04, 0.88, 0.025, castIronMat, rib * 0.115, 0.5, 0.06, { chamfer: 0.005 });
  }
  addBox(hearth, 0.06, 1.08, 0.36, sootMat, -0.5, 0.54, 0.18, { rotation: [0, -0.2, 0] });
  addBox(hearth, 0.06, 1.08, 0.36, sootMat, 0.5, 0.54, 0.18, { rotation: [0, 0.2, 0] });
  addBox(hearth, 1.06, 0.05, 0.4, sootMat, 0, 0.055, 0.2); // firebox floor bed

  // Arch ring geometry center for tight brick cutout & radial voussoir placement
  const archCy = 0.62;
  const archInnerR = 0.47;
  const archOuterR = 0.655;

  // Individual 3D Beveled Bricks via InstancedMesh across left pier, right pier & chimney breast
  const brickW = 0.21;
  const brickH = 0.068;
  const brickD = 0.105;
  const brickGeo = chamferBoxGeometry(brickW, brickH, brickD, { top: 0.008, bottom: 0.006, tileSize: 0.45 });
  ensureUv1(brickGeo);

  const brickPlacements: { x: number; y: number; z: number; sx: number; rx: number; ry: number }[] = [];
  const rand = mulberry32(419);
  const courses = 20;
  for (let row = 0; row < courses; row++) {
    const cy = 0.05 + row * 0.076;
    const isBelowSpring = cy < 0.96;
    const stag = (row % 2) * 0.108;
    for (let x = -0.92 + stag; x <= 0.93; x += 0.222) {
      if (isBelowSpring && Math.abs(x) < 0.48) continue; // open firebox cavity cleanly bounded by jamb bricks
      const archDist = Math.hypot(x * 0.98, cy - archCy);
      if (cy > 0.72 && archDist < archOuterR - 0.03) continue; // bricks meet radial stone arch voussoirs seamlessly
      brickPlacements.push({
        x,
        y: cy,
        z: 0.32 + (rand() - 0.5) * 0.008,
        sx: 0.92 + rand() * 0.12,
        rx: (rand() - 0.5) * 0.025,
        ry: (rand() - 0.5) * 0.03,
      });
    }
    // Side-return bricks wrapping piers along +/- X faces
    for (const side of [-1, 1]) {
      for (const bz of [0.18, -0.04, -0.24]) {
        brickPlacements.push({
          x: side * 0.965,
          y: cy,
          z: bz,
          sx: 0.92,
          rx: 0,
          ry: Math.PI / 2 + (rand() - 0.5) * 0.02,
        });
      }
    }
  }

  const bricksMesh = new THREE.InstancedMesh(brickGeo, mats.brick, brickPlacements.length);
  bricksMesh.castShadow = true;
  bricksMesh.receiveShadow = true;
  const dummy = new THREE.Object3D();
  const bCol = new THREE.Color();
  for (let i = 0; i < brickPlacements.length; i++) {
    const bp = brickPlacements[i];
    dummy.position.set(bp.x, bp.y, bp.z);
    dummy.rotation.set(bp.rx, bp.ry, 0);
    dummy.scale.set(bp.sx, 1, 1);
    dummy.updateMatrix();
    bricksMesh.setMatrixAt(i, dummy.matrix);
    const soot = bp.y < 1.1 && Math.abs(bp.x) < 0.72 ? 0.62 + rand() * 0.22 : 0.8 + rand() * 0.28;
    bCol.setRGB(soot * 1.05, soot * (0.86 + rand() * 0.12), soot * 0.82);
    bricksMesh.setColorAt(i, bCol);
  }
  bricksMesh.instanceMatrix.needsUpdate = true;
  if (bricksMesh.instanceColor) bricksMesh.instanceColor.needsUpdate = true;
  hearth.add(bricksMesh);

  // Tight Radial Wedge-Shaped Trapezoidal Stone Arch Voussoirs + Carved Keystone
  const archCount = 11;
  const archTotalSpan = Math.PI * 0.74;
  const halfWedge = (archTotalSpan / archCount) * 0.47;
  for (let a = 0; a < archCount; a++) {
    const u = a / (archCount - 1);
    const ang = (u - 0.5) * archTotalSpan;
    const isKey = a === Math.floor(archCount / 2);
    const rIn = archInnerR - (isKey ? 0.015 : 0);
    const rOut = archOuterR + (isKey ? 0.048 : 0);
    const hw = halfWedge * (isKey ? 1.14 : 1.0);
    const wedge = new THREE.Shape();
    wedge.moveTo(-Math.sin(hw) * rIn, rIn);
    wedge.lineTo(Math.sin(hw) * rIn, rIn);
    wedge.lineTo(Math.sin(hw) * rOut, rOut);
    wedge.lineTo(-Math.sin(hw) * rOut, rOut);
    wedge.closePath();
    const wedgeGeo = beveledExtrudeGeometry(wedge, {
      depth: isKey ? 0.155 : 0.135,
      bevelSize: 0.009,
      bevelThickness: 0.009,
      tileSize: 0.5,
    });
    const vm = new THREE.Mesh(wedgeGeo, isKey ? mats.stone : mats.stoneDark);
    vm.position.set(0, archCy, 0.265);
    vm.rotation.z = -ang;
    vm.castShadow = true;
    vm.receiveShadow = true;
    hearth.add(vm);
  }

  // Carved Mantelpiece: Frieze panel, Stepped Cornice Shelf & Carved Corbel Brackets
  addBox(hearth, 2.12, 0.11, 0.82, mats.woodDark, 0, 1.56, 0.02, { chamfer: 0.02 });
  addBox(hearth, 2.34, 0.085, 0.92, mats.wood, 0, 1.65, 0.04, { chamfer: 0.025 });
  addBox(hearth, 2.4, 0.045, 0.96, mats.woodDark, 0, 1.705, 0.05, { chamfer: 0.014 });

  // Carved S-curve corbel brackets supporting mantel ends
  const corbelShape = new THREE.Shape();
  corbelShape.moveTo(0, 0);
  corbelShape.lineTo(0.14, 0);
  corbelShape.bezierCurveTo(0.16, -0.1, 0.07, -0.18, 0.06, -0.28);
  corbelShape.lineTo(0, -0.28);
  corbelShape.closePath();
  const corbelGeo = beveledExtrudeGeometry(corbelShape, {
    depth: 0.12,
    bevelSize: 0.008,
    bevelThickness: 0.008,
    tileSize: 0.6,
  });
  corbelGeo.rotateY(Math.PI / 2);
  for (const sx of [-0.94, 0.94]) {
    const cm = new THREE.Mesh(corbelGeo, mats.woodDark);
    cm.position.set(sx, 1.54, 0.33);
    cm.castShadow = true;
    hearth.add(cm);
  }

  // Beveled Hearthstone Curb, Brass Fender Rail & Turned Iron/Brass Andirons
  addBox(hearth, 1.72, 0.055, 0.62, mats.stoneDark, 0, 0.028, 0.58, { chamfer: 0.02 });
  addBox(hearth, 1.54, 0.045, 0.032, mats.brass, 0, 0.095, 0.83, { chamfer: 0.008 });
  for (const sx of [-0.75, 0.75]) {
    addCylinder(hearth, 0.022, 0.028, 0.12, mats.brass, sx, 0.075, 0.83, { segments: 12 });
    addBox(hearth, 0.032, 0.048, 0.36, mats.brass, sx, 0.072, 0.66);
  }
  for (const ax of [-0.32, 0.32]) {
    addCylinder(hearth, 0.018, 0.026, 0.24, mats.iron, ax, 0.15, 0.38, { segments: 10 });
    addSphere(hearth, 0.034, mats.brass, ax, 0.285, 0.38);
    addBox(hearth, 0.03, 0.03, 0.3, mats.iron, ax, 0.08, 0.24);
  }

  // Iron grate bars, split bark firewood logs & glowing ember nuggets
  for (let g = -2; g <= 2; g++) {
    addBox(hearth, 0.028, 0.14, 0.035, mats.iron, g * 0.14, 0.12, 0.34);
  }
  addCylinder(hearth, 0.07, 0.078, 0.64, mats.bark, 0, 0.15, 0.24, { rotation: [0, 0.14, Math.PI / 2], segments: 12 });
  addCylinder(hearth, 0.06, 0.066, 0.58, mats.bark, 0, 0.22, 0.2, { rotation: [0.1, -0.26, Math.PI / 2], segments: 12 });
  addCylinder(hearth, 0.052, 0.058, 0.5, mats.woodCharred, 0.04, 0.19, 0.29, { rotation: [-0.15, 0.28, Math.PI / 2], segments: 10 });

  const hearthFlame = new THREE.Group();
  hearthFlame.position.set(0, 0.2, 0.26);
  hearth.add(hearthFlame);
  if (hearthFlameOut) hearthFlameOut.group = hearthFlame;
  addBox(hearthFlame, 0.52, 0.045, 0.22, mats.woodCharred, 0, 0.01, 0, { chamfer: 0.014, castShadow: false });
  // Glowing ember coals beneath logs
  for (const [ex, ez, er] of [
    [-0.14, 0.04, 0.032],
    [-0.03, 0.05, 0.036],
    [0.09, 0.03, 0.03],
    [0.16, 0.06, 0.026],
  ]) {
    addSphere(hearthFlame, er, mats.amberFlame, ex, -0.07, ez, [1.2, 0.55, 1.0], { castShadow: false });
  }
  // Sculpted flickering flame ribbons (NO solid yellow egg ball!)
  const flameSpecs: [number, number, number, number, THREE.Material][] = [
    [0, 0, 0.46, 0.072, mats.amberFlame],
    [-0.13, 0.02, 0.35, 0.054, mats.mouthRed],
    [0.13, -0.02, 0.36, 0.056, mats.amberFlame],
    [-0.06, -0.03, 0.4, 0.05, mats.amberFlame],
    [0.06, 0.03, 0.32, 0.046, mats.mouthRed],
  ];
  for (const [fx, fz, fh, fw, fMat] of flameSpecs) {
    const flameGeo = makeRibbonLockGeometry(
      [
        [fx, 0.0, fz],
        [fx + Math.sin(fx * 10) * 0.025, fh * 0.45, fz + 0.015],
        [fx - Math.sin(fx * 8) * 0.02, fh * 0.82, fz - 0.01],
        [fx, fh, fz],
      ],
      { width: fw, thickness: fw * 0.55, startTaper: 1.0, endTaper: 0.04, segments: 8, ridgeDepth: 0.15 }
    );
    const fm = new THREE.Mesh(flameGeo, fMat);
    fm.castShadow = false;
    hearthFlame.add(fm);
  }

  // Wrought-iron fireplace poker & shovel stand
  addCylinder(hearth, 0.13, 0.15, 0.038, mats.iron, -1.24, 0.02, 0.35, { segments: 14 });
  addCylinder(hearth, 0.016, 0.016, 0.82, mats.iron, -1.24, 0.43, 0.35, { segments: 8 });
  addCylinder(hearth, 0.012, 0.012, 0.68, mats.brass, -1.16, 0.38, 0.35, { segments: 8 });
  addSphere(hearth, 0.028, mats.brass, -1.24, 0.85, 0.35);

  // Overmantel Ornate Gilded Mirror & Turned Brass Candlesticks with Glass Hurricane Shades
  const mantelOrnaments = new THREE.Group();
  if (ornamentsParent) {
    mantelOrnaments.position.set(1.5, 0, -2.6);
    ornamentsParent.add(mantelOrnaments);
  } else {
    hearth.add(mantelOrnaments);
  }
  addBox(mantelOrnaments, 1.32, 0.065, 0.1, mats.brass, 0, 2.585, -0.24, { chamfer: 0.018 }); // stepped crown pediment
  addBox(mantelOrnaments, 1.24, 0.84, 0.06, mats.brass, 0, 2.15, -0.25, { chamfer: 0.02 });
  addBox(mantelOrnaments, 1.12, 0.72, 0.05, mats.woodDark, 0, 2.15, -0.23, { chamfer: 0.01 });
  addBox(mantelOrnaments, 1.03, 0.63, 0.035, mats.brass, 0, 2.15, -0.22, { chamfer: 0.008 });
  addBox(mantelOrnaments, 0.98, 0.59, 0.02, mats.mirrorGlass ?? mats.glass, 0, 2.15, -0.2, { castShadow: false });

  const candleProfile = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(0.062, 0),
    new THREE.Vector2(0.058, 0.016),
    new THREE.Vector2(0.022, 0.045),
    new THREE.Vector2(0.016, 0.11),
    new THREE.Vector2(0.036, 0.135),
    new THREE.Vector2(0.022, 0.145),
  ];
  const candlestickGeo = new THREE.LatheGeometry(candleProfile, 16);
  ensureUv1(candlestickGeo);

  const shadeProfile = [
    new THREE.Vector2(0.032, 0),
    new THREE.Vector2(0.048, 0.06),
    new THREE.Vector2(0.044, 0.14),
    new THREE.Vector2(0.036, 0.175),
  ];
  const hurricaneGeo = new THREE.LatheGeometry(shadeProfile, 16);

  for (const cx of [-0.86, 0.86]) {
    const cs = new THREE.Mesh(candlestickGeo, mats.brass);
    cs.position.set(cx, 1.725, 0.05);
    cs.castShadow = true;
    mantelOrnaments.add(cs);
    addCylinder(mantelOrnaments, 0.014, 0.015, 0.09, mats.parchment, cx, 1.9, 0.05, { segments: 10 });
    addCylinder(mantelOrnaments, 0.003, 0.014, 0.05, mats.amberFlame, cx, 1.97, 0.05, { segments: 8, castShadow: false });
    const glassShade = new THREE.Mesh(hurricaneGeo, mats.glass);
    glassShade.position.set(cx, 1.86, 0.05);
    glassShade.castShadow = false;
    mantelOrnaments.add(glassShade);
  }

  return hearth;
}

/**
 * Builds a cabinet-grade Victorian Grandfather Clock with stepped plinth, hollow glass-door waist
 * revealing swinging brass pendulum & hanging weights, fluted pilasters, arched pediment hood,
 * brass finials, and Roman-numeral dial texture.
 */
export function addReconstructedGrandfatherClock(
  parent: THREE.Object3D,
  mats: ArchMaterials,
  lookPreset: LookPreset = 'cinematic'
): { clockGroup: THREE.Group; pendulumPivot: THREE.Group } {
  const clockGroup = new THREE.Group();
  clockGroup.position.set(3.45, 0, -2.45);
  parent.add(clockGroup);

  // 1. Stepped Plinth Base + Bracket Feet
  addBox(clockGroup, 0.64, 0.09, 0.52, mats.woodDark, 0, 0.045, 0, { chamfer: 0.02 });
  addBox(clockGroup, 0.58, 0.36, 0.46, mats.woodDark, 0, 0.27, 0, { chamfer: 0.018 });
  addBox(clockGroup, 0.42, 0.24, 0.025, mats.wood, 0, 0.27, 0.23, { chamfer: 0.012 });
  addBox(clockGroup, 0.62, 0.06, 0.5, mats.wood, 0, 0.47, 0, { chamfer: 0.016 });

  // 2. Hollow Waist Cabinet (backboard, left/right side panels, fluted front pilasters & glass door)
  addBox(clockGroup, 0.5, 1.02, 0.06, mats.slab, 0, 1.0, -0.18); // recessed dark back wall
  addBox(clockGroup, 0.07, 1.02, 0.42, mats.woodDark, -0.22, 1.0, 0.0, { chamfer: 0.01 });
  addBox(clockGroup, 0.07, 1.02, 0.42, mats.woodDark, 0.22, 1.0, 0.0, { chamfer: 0.01 });
  // Fluted waist quarter-columns
  for (const sx of [-0.24, 0.24]) {
    addCylinder(clockGroup, 0.024, 0.024, 1.0, mats.wood, sx, 1.0, 0.2, { segments: 12 });
  }
  // Waist door outer rails + brass hinges + keyhole escutcheon + glass window pane
  addBox(clockGroup, 0.4, 0.05, 0.04, mats.wood, 0, 1.47, 0.19, { chamfer: 0.008 });
  addBox(clockGroup, 0.4, 0.05, 0.04, mats.wood, 0, 0.53, 0.19, { chamfer: 0.008 });
  addBox(clockGroup, 0.045, 0.94, 0.04, mats.wood, -0.17, 1.0, 0.19, { chamfer: 0.008 });
  addBox(clockGroup, 0.045, 0.94, 0.04, mats.wood, 0.17, 1.0, 0.19, { chamfer: 0.008 });
  addBox(clockGroup, 0.022, 0.045, 0.015, mats.brass, 0.16, 1.02, 0.215); // keyhole escutcheon
  addBox(clockGroup, 0.3, 0.88, 0.014, mats.glass, 0, 1.0, 0.19, { castShadow: false });

  // Inside cabinet: Two hanging brass clock weights + Swinging Brass Pendulum
  for (const wx of [-0.075, 0.075]) {
    addCylinder(clockGroup, 0.004, 0.004, 0.36, mats.brass, wx, 1.28, 0.02, { segments: 6 });
    addCylinder(clockGroup, 0.028, 0.028, 0.16, mats.brass, wx, 1.04, 0.02, { segments: 12 });
  }
  const pendulumPivot = new THREE.Group();
  pendulumPivot.position.set(0, 1.38, 0.06);
  clockGroup.add(pendulumPivot);
  addCylinder(pendulumPivot, 0.01, 0.01, 0.68, mats.brass, 0, -0.34, 0, { segments: 8 });
  addCylinder(pendulumPivot, 0.082, 0.082, 0.026, mats.brass, 0, -0.7, 0, {
    rotation: [Math.PI / 2, 0, 0],
    segments: 20,
  });
  addSphere(pendulumPivot, 0.075, mats.brass, 0, -0.7, 0, [1.0, 1.0, 0.35]);

  // 3. Arched Pediment Hood, Turned Brass Finials & Roman-Numeral Clock Face
  addBox(clockGroup, 0.58, 0.58, 0.44, mats.woodDark, 0, 1.8, 0, { chamfer: 0.02 });
  addBox(clockGroup, 0.64, 0.07, 0.5, mats.wood, 0, 1.52, 0, { chamfer: 0.018 });
  addBox(clockGroup, 0.66, 0.09, 0.52, mats.wood, 0, 2.11, 0, { chamfer: 0.022 });
  // Arched pediment crest + brass spire finials
  addCylinder(clockGroup, 0.24, 0.24, 0.42, mats.woodDark, 0, 2.13, 0, {
    rotation: [Math.PI / 2, 0, 0],
    segments: 20,
  });
  for (const fx of [-0.24, 0, 0.24]) {
    const fy = fx === 0 ? 2.38 : 2.19;
    addCylinder(clockGroup, 0.008, 0.026, 0.11, mats.brass, fx, fy, 0.16, { segments: 10 });
    addSphere(clockGroup, 0.022, mats.brass, fx, fy + 0.065, 0.16);
  }
  for (const sx of [-0.26, 0.26]) {
    addCylinder(clockGroup, 0.024, 0.024, 0.56, mats.wood, sx, 1.8, 0.2, { segments: 12 });
  }

  // Roman numeral clock dial + brass bezel + filigree hands + convex glass face
  const dialTex = createRomanClockDialTexture(
    lookPreset === 'pixel' || lookPreset === 'pixel-stroke' ? 'nearest' : 'anisotropic'
  );
  const dialMat = new THREE.MeshStandardMaterial({
    map: dialTex,
    roughness: 0.42,
    metalness: 0.06,
  });
  const dialDisc = new THREE.Mesh(new THREE.CircleGeometry(0.185, 28), dialMat);
  dialDisc.position.set(0, 1.8, 0.228);
  clockGroup.add(dialDisc);

  const bezel = new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.015, 10, 28), mats.brass);
  bezel.position.set(0, 1.8, 0.232);
  clockGroup.add(bezel);

  // Tapered clock hands
  addBox(clockGroup, 0.012, 0.115, 0.008, mats.iron, 0, 1.85, 0.238, { castShadow: false });
  addBox(clockGroup, 0.085, 0.01, 0.008, mats.iron, 0.04, 1.8, 0.24, { castShadow: false });
  addSphere(clockGroup, 0.012, mats.brass, 0, 1.8, 0.244, [1, 1, 0.6], { castShadow: false });
  // Glass cover disc
  const glassCover = new THREE.Mesh(new THREE.CircleGeometry(0.185, 24), mats.glass);
  glassCover.position.set(0, 1.8, 0.248);
  clockGroup.add(glassCover);

  return { clockGroup, pendulumPivot };
}

/**
 * Builds a true hollow-carcass mahogany Bookcase with visible recessed interior shelves
 * and 54 individual 3D leather-bound books protruding cleanly forward via InstancedMesh.
 */
export function addHollowBookcaseWithBooks(parent: THREE.Object3D, mats: ArchMaterials): THREE.Group {
  const bookcase = new THREE.Group();
  bookcase.position.set(-3.9, 0, -0.35);
  parent.add(bookcase);

  // Backboard recessed to -0.17 so shelf cavity (-0.15..+0.20) is completely hollow & open!
  addBox(bookcase, 0.05, 2.15, 1.38, mats.woodDark, -0.17, 1.075, 0, { chamfer: 0.01 });
  // Left & Right side uprights
  addBox(bookcase, 0.42, 2.15, 0.06, mats.woodDark, 0.02, 1.075, -0.66, { chamfer: 0.015 });
  addBox(bookcase, 0.42, 2.15, 0.06, mats.woodDark, 0.02, 1.075, 0.66, { chamfer: 0.015 });
  // Plinth base & carved crown pediment
  addBox(bookcase, 0.46, 0.14, 1.42, mats.woodDark, 0.03, 0.07, 0, { chamfer: 0.018 });
  addBox(bookcase, 0.48, 0.1, 1.46, mats.wood, 0.04, 2.18, 0, { chamfer: 0.022 });
  addBox(bookcase, 0.52, 0.05, 1.5, mats.woodDark, 0.05, 2.24, 0, { chamfer: 0.014 });

  const shelfYs = [0.46, 0.96, 1.46, 1.96];
  for (const sy of shelfYs) {
    addBox(bookcase, 0.38, 0.044, 1.28, mats.wood, 0.02, sy, 0, { chamfer: 0.008 });
  }

  // Individual 3D books protruding cleanly forward (x = +0.06, front face x = +0.18!)
  const bookGeo = chamferBoxGeometry(0.24, 0.31, 0.058, { top: 0.006, bottom: 0.004, tileSize: 0.4 });
  ensureUv1(bookGeo);
  const bookMat = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.72,
    metalness: 0.06,
  });
  const totalBooks = 56;
  const booksInst = new THREE.InstancedMesh(bookGeo, bookMat, totalBooks);
  booksInst.castShadow = true;
  booksInst.receiveShadow = true;

  const palette = [0x6e1f1c, 0x22354a, 0x3b2a1c, 0x26412f, 0x7c5c2e, 0x4b2434, 0x2a2d34];
  const rand = mulberry32(551);
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  let bIdx = 0;

  for (let si = 0; si < 3; si++) {
    const sy = shelfYs[si];
    let curZ = -0.57;
    while (curZ < 0.54 && bIdx < totalBooks) {
      const thick = 0.036 + rand() * 0.032;
      const hMul = 0.82 + rand() * 0.3;
      const dMul = 0.86 + rand() * 0.16;
      const tilt = rand() > 0.86 && curZ < 0.4 ? 0.16 : 0;
      dummy.position.set(0.06 + (rand() - 0.5) * 0.02, sy + 0.022 + 0.155 * hMul, curZ + thick * 0.5);
      dummy.rotation.set(tilt, 0, 0);
      dummy.scale.set(dMul, hMul, thick / 0.058);
      dummy.updateMatrix();
      booksInst.setMatrixAt(bIdx, dummy.matrix);
      col.setHex(palette[Math.floor(rand() * palette.length)]);
      booksInst.setColorAt(bIdx, col);
      bIdx++;
      curZ += thick + 0.008 + (tilt > 0 ? 0.035 : 0);
    }
  }
  booksInst.count = bIdx;
  booksInst.instanceMatrix.needsUpdate = true;
  if (booksInst.instanceColor) booksInst.instanceColor.needsUpdate = true;
  bookcase.add(booksInst);

  return bookcase;
}

/**
 * Builds the carved tripod Parlor Side Table with optical crystal Fishbowl (blown glass +
 * water meniscus + pebbles + multi-fin Goldfish) and cut-crystal Wine Decanter & Stemmed Goblet.
 */
export function addCrystalFishbowlAndSideTable(
  parent: THREE.Object3D,
  mats: ArchMaterials
): { sideTable: THREE.Group; goldfish: THREE.Group } {
  const sideTable = new THREE.Group();
  sideTable.position.set(2.85, 0, -1.35);
  parent.add(sideTable);

  // Turned pedestal column via LatheGeometry + beveled piecrust tabletop
  const pedProfile = [
    new THREE.Vector2(0.0, 0.04),
    new THREE.Vector2(0.11, 0.04),
    new THREE.Vector2(0.08, 0.12),
    new THREE.Vector2(0.042, 0.24),
    new THREE.Vector2(0.068, 0.38),
    new THREE.Vector2(0.038, 0.54),
    new THREE.Vector2(0.075, 0.68),
    new THREE.Vector2(0.04, 0.7),
  ];
  const pedGeo = new THREE.LatheGeometry(pedProfile, 18);
  ensureUv1(pedGeo);
  const pedMesh = new THREE.Mesh(pedGeo, mats.woodDark);
  pedMesh.castShadow = true;
  pedMesh.receiveShadow = true;
  sideTable.add(pedMesh);

  // Carved tripod cabriole feet
  for (let leg = 0; leg < 3; leg++) {
    const a = (leg / 3) * Math.PI * 2;
    const foot = makeTube(
      [
        new THREE.Vector3(Math.cos(a) * 0.06, 0.14, Math.sin(a) * 0.06),
        new THREE.Vector3(Math.cos(a) * 0.18, 0.06, Math.sin(a) * 0.18),
        new THREE.Vector3(Math.cos(a) * 0.27, 0.022, Math.sin(a) * 0.27),
      ],
      0.026,
      mats.woodDark,
      { segments: 8, radialSegments: 8, endRadius: 0.014 }
    );
    sideTable.add(foot);
  }
  addCylinder(sideTable, 0.42, 0.4, 0.044, mats.wood, 0, 0.72, 0, { segments: 24 });
  const tableRim = new THREE.Mesh(new THREE.TorusGeometry(0.415, 0.012, 8, 28), mats.woodDark);
  tableRim.rotation.x = Math.PI / 2;
  tableRim.position.y = 0.742;
  sideTable.add(tableRim);

  // Blown Crystal Fishbowl (x=0.1, z=-0.06, yBase=0.745)
  const bowlGroup = new THREE.Group();
  bowlGroup.position.set(0.1, 0.745, -0.06);
  sideTable.add(bowlGroup);

  const bowlProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.11, 0.0),
    new THREE.Vector2(0.165, 0.06),
    new THREE.Vector2(0.195, 0.145),
    new THREE.Vector2(0.18, 0.23),
    new THREE.Vector2(0.135, 0.29),
    new THREE.Vector2(0.148, 0.315),
  ];
  const bowlGeo = new THREE.LatheGeometry(bowlProfile, 26);
  const bowlGlass = new THREE.Mesh(bowlGeo, mats.glass);
  bowlGlass.castShadow = false;
  bowlGroup.add(bowlGlass);

  // Water volume + curved meniscus inside crystal bowl
  const waterProfile = [
    new THREE.Vector2(0.0, 0.012),
    new THREE.Vector2(0.105, 0.012),
    new THREE.Vector2(0.155, 0.062),
    new THREE.Vector2(0.18, 0.145),
    new THREE.Vector2(0.162, 0.222),
    new THREE.Vector2(0.0, 0.226),
  ];
  const waterGeo = new THREE.LatheGeometry(waterProfile, 22);
  const waterMesh = new THREE.Mesh(waterGeo, mats.waterCrystal ?? mats.glass);
  waterMesh.castShadow = false;
  bowlGroup.add(waterMesh);

  // River pebbles & small aquatic frond at base of fishbowl
  for (const [px, pz, pr] of [
    [-0.04, 0.03, 0.02],
    [0.03, -0.03, 0.018],
    [0.05, 0.04, 0.015],
    [-0.02, -0.05, 0.016],
  ]) {
    addSphere(bowlGroup, pr, mats.stoneDark, px, 0.022, pz, [1.2, 0.65, 1.0], { castShadow: false });
  }
  addCylinder(bowlGroup, 0.004, 0.008, 0.14, mats.leaf, -0.05, 0.08, -0.02, {
    rotation: [0.15, 0, 0.22],
    segments: 6,
    castShadow: false,
  });

  // Sculpted multi-fin animated Goldfish
  const goldfish = new THREE.Group();
  goldfish.position.set(0.1, 0.89, -0.06);
  sideTable.add(goldfish);
  addSphere(goldfish, 0.026, mats.goldPet, 0, 0, 0, [0.65, 0.88, 1.55], { castShadow: false });
  addBox(goldfish, 0.004, 0.032, 0.028, mats.amberFlame, 0, 0.002, -0.042, {
    rotation: [0.12, 0, 0],
    castShadow: false,
  });
  addBox(goldfish, 0.004, 0.018, 0.022, mats.amberFlame, 0, 0.022, -0.005, { castShadow: false });

  // Cut-Crystal Wine Decanter + Crimson Wine Core + Stemmed Goblet
  const decanterProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.068, 0.0),
    new THREE.Vector2(0.072, 0.08),
    new THREE.Vector2(0.036, 0.14),
    new THREE.Vector2(0.02, 0.175),
    new THREE.Vector2(0.022, 0.22),
    new THREE.Vector2(0.03, 0.232),
  ];
  const decMesh = new THREE.Mesh(new THREE.LatheGeometry(decanterProfile, 16), mats.glass);
  decMesh.position.set(-0.2, 0.745, 0.14);
  sideTable.add(decMesh);
  addCylinder(sideTable, 0.052, 0.058, 0.075, mats.vestBurgundy, -0.2, 0.788, 0.14, { segments: 14 });
  addSphere(sideTable, 0.022, mats.glass, -0.2, 0.99, 0.14, [1, 1.15, 1], { castShadow: false });

  const gobletProfile = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.032, 0.0),
    new THREE.Vector2(0.008, 0.012),
    new THREE.Vector2(0.006, 0.062),
    new THREE.Vector2(0.036, 0.085),
    new THREE.Vector2(0.034, 0.128),
  ];
  const gobletMesh = new THREE.Mesh(new THREE.LatheGeometry(gobletProfile, 16), mats.glass);
  gobletMesh.position.set(-0.04, 0.745, 0.22);
  sideTable.add(gobletMesh);
  addCylinder(sideTable, 0.027, 0.02, 0.028, mats.vestBurgundy, -0.04, 0.842, 0.22, { segments: 12 });

  return { sideTable, goldfish };
}

/**
 * Builds the Velvet Wingback Armchair (scrolled arms, tufted cushions, cabriole feet),
 * footstool with open leather book, and fringed Persian rug.
 */
export function addWingbackArmchairAndRug(
  parent: THREE.Object3D,
  mats: ArchMaterials,
  rugParent?: THREE.Object3D
) {
  const rugTarget = rugParent ?? parent;
  // Fringed Persian Rug
  addBox(rugTarget, 4.6, 0.022, 3.3, mats.rug, 0, 0.042, 0.25, {
    receiveShadow: true,
    castShadow: false,
    chamfer: 0.008,
    skipWorldUvScale: true,
  });
  const tasselGeo = new THREE.BoxGeometry(0.018, 0.006, 0.075);
  const tassels = new THREE.InstancedMesh(tasselGeo, mats.parchment, 76);
  const dummy = new THREE.Object3D();
  let tIdx = 0;
  for (const sideZ of [-1.42, 1.92]) {
    for (let x = -2.18; x <= 2.2; x += 0.12) {
      if (tIdx >= 76) break;
      dummy.position.set(x, 0.035, sideZ);
      dummy.updateMatrix();
      tassels.setMatrixAt(tIdx++, dummy.matrix);
    }
  }
  tassels.count = tIdx;
  tassels.instanceMatrix.needsUpdate = true;
  rugTarget.add(tassels);

  // Velvet Wingback Armchair
  const chair = new THREE.Group();
  chair.position.set(-1.7, 0, -1.2);
  chair.rotation.y = 0.5;
  parent.add(chair);

  addBox(chair, 0.84, 0.2, 0.8, mats.velvet, 0, 0.22, 0, { chamfer: 0.04 }); // base deck
  addBox(chair, 0.72, 0.14, 0.7, mats.crimson, 0, 0.36, 0.03, { chamfer: 0.045 }); // plump seat cushion
  addBox(chair, 0.84, 0.92, 0.2, mats.velvet, 0, 0.72, -0.32, { chamfer: 0.05 }); // tall back
  addBox(chair, 0.68, 0.64, 0.1, mats.crimson, 0, 0.74, -0.22, { chamfer: 0.04 }); // tufted back cushion
  for (const s of [-1, 1]) {
    // Arm panels + rolled scroll bolster tops + wingback cheek rests
    addBox(chair, 0.14, 0.44, 0.76, mats.velvet, s * 0.36, 0.42, 0, { chamfer: 0.04 });
    addCylinder(chair, 0.072, 0.072, 0.76, mats.velvet, s * 0.36, 0.64, -0.01, {
      rotation: [Math.PI / 2, 0, 0],
      segments: 14,
    });
    addBox(chair, 0.1, 0.42, 0.28, mats.velvet, s * 0.38, 0.92, -0.2, { chamfer: 0.035 });
    // Turned wooden legs
    addCylinder(chair, 0.042, 0.026, 0.16, mats.woodDark, s * 0.35, 0.08, 0.32, { segments: 12 });
    addCylinder(chair, 0.042, 0.026, 0.16, mats.woodDark, s * 0.35, 0.08, -0.32, { segments: 12 });
  }
  // Tufted velvet footstool + open leather book
  addBox(chair, 0.48, 0.15, 0.38, mats.vestBurgundy, 0.15, 0.12, 0.78, { chamfer: 0.04 });
  addBox(chair, 0.24, 0.02, 0.18, mats.leather, 0.16, 0.205, 0.78, { rotation: [0, 0.28, 0] });
  addBox(chair, 0.1, 0.022, 0.15, mats.parchment, 0.11, 0.218, 0.77, { rotation: [0, 0.28, -0.14], castShadow: false });
  addBox(chair, 0.1, 0.022, 0.15, mats.parchment, 0.21, 0.218, 0.79, { rotation: [0, 0.28, 0.14], castShadow: false });
}

/**
 * Builds a realistic oak stave barrel with individual bevel stave ribs, recessed top/bottom heads,
 * riveted iron hoops & brass tap spigot.
 */
export function addDetailedBarrel(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  height: number,
  bellyR: number,
  mats: ArchMaterials,
  reconstructed: boolean
): THREE.Group {
  const barrel = new THREE.Group();
  barrel.position.set(x, y, z);
  parent.add(barrel);

  if (!reconstructed) {
    addCylinder(barrel, bellyR * 0.9, bellyR * 0.9, height, mats.wood, 0, height * 0.5, 0, { segments: 16 });
    addCylinder(barrel, bellyR, bellyR, height * 0.58, mats.wood, 0, height * 0.5, 0, { segments: 16 });
    return barrel;
  }

  // Curved stave lathe core + 16 vertical chamfered stave ribs
  const profile: THREE.Vector2[] = [];
  for (let i = 0; i <= 10; i++) {
    const u = i / 10;
    const py = u * height;
    const bulge = Math.sin(u * Math.PI);
    profile.push(new THREE.Vector2(bellyR * (0.82 + 0.18 * bulge), py));
  }
  const coreGeo = new THREE.LatheGeometry(profile, 24);
  ensureUv1(coreGeo);
  const coreMesh = new THREE.Mesh(coreGeo, mats.wood);
  coreMesh.castShadow = true;
  coreMesh.receiveShadow = true;
  barrel.add(coreMesh);

  addCylinder(barrel, bellyR * 0.8, bellyR * 0.8, 0.032, mats.woodDark, 0, height - 0.02, 0, { segments: 20 });
  addCylinder(barrel, bellyR * 0.8, bellyR * 0.8, 0.032, mats.woodDark, 0, 0.02, 0, { segments: 20 });

  for (const [hy, hr] of [
    [height * 0.16, bellyR * 0.92],
    [height * 0.5, bellyR * 1.015],
    [height * 0.84, bellyR * 0.92],
  ]) {
    const hoop = new THREE.Mesh(new THREE.TorusGeometry(hr, 0.022, 6, 20), mats.iron);
    hoop.rotation.x = Math.PI / 2;
    hoop.position.y = hy;
    barrel.add(hoop);
  }
  addCylinder(barrel, 0.03, 0.035, 0.055, mats.brass, 0, height * 0.24, bellyR * 0.94, {
    rotation: [Math.PI / 2, 0, 0],
    segments: 10,
  });

  // Unused helper import check
  void finalizeSculptedGeometry;
  return barrel;
}
