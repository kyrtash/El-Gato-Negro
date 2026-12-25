import * as THREE from 'three';
import { clamp, mulberry32, smoothstep } from './geometry';

export type ProceduralTextureKind =
  | 'oakWood'
  | 'charredWood'
  | 'brickMasonry'
  | 'dampStone'
  | 'agedPlaster'
  | 'damaskRug'
  | 'brushedMetal'
  | 'braidedRope'
  | 'herringboneWool'
  | 'organicFur'
  | 'organicSkin'
  | 'emissiveGlow'
  | 'treeBark'
  | 'leafFoliage'
  | 'cobbleStone'
  | 'velvetFabric'
  | 'agedParchment';

export type TextureFilterMode = 'nearest' | 'anisotropic';

export interface ProceduralPixelMaps {
  width: number;
  height: number;
  albedo: Uint8ClampedArray;
  roughness: Uint8ClampedArray;
  bump: Uint8ClampedArray;
  normal: Uint8ClampedArray;
  ao: Uint8ClampedArray;
  emissive?: Uint8ClampedArray;
}

export interface MaterialTextureSuite {
  kind: ProceduralTextureKind;
  map: THREE.Texture;
  normalMap: THREE.Texture;
  roughnessMap: THREE.Texture;
  bumpMap: THREE.Texture;
  aoMap: THREE.Texture;
  emissiveMap?: THREE.Texture;
  bumpScale: number;
  normalScale: number;
}

export type ProceduralTextureBundle = Record<ProceduralTextureKind, MaterialTextureSuite> & {
  filterMode: TextureFilterMode;
  size: number;
  dispose: () => void;
};

const SEED_BY_KIND: Record<ProceduralTextureKind, number> = {
  oakWood: 1011,
  charredWood: 2027,
  brickMasonry: 3037,
  dampStone: 4049,
  agedPlaster: 5059,
  damaskRug: 6067,
  brushedMetal: 7079,
  braidedRope: 8089,
  herringboneWool: 9091,
  organicFur: 10103,
  organicSkin: 11117,
  emissiveGlow: 12131,
  treeBark: 13147,
  leafFoliage: 14159,
  cobbleStone: 15173,
  velvetFabric: 16187,
  agedParchment: 17191,
};

function hash2D(ix: number, iy: number, seed: number): number {
  let h = (ix * 374761393 + iy * 668265263 + seed * 1442695041) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

function valueNoiseTileable(u: number, v: number, freq: number, seed: number): number {
  const gx = ((u * freq) % freq + freq) % freq;
  const gy = ((v * freq) % freq + freq) % freq;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = (x0 + 1) % freq;
  const y1 = (y0 + 1) % freq;
  const tx = gx - x0;
  const ty = gy - y0;
  const sx = tx * tx * (3 - 2 * tx);
  const sy = ty * ty * (3 - 2 * ty);
  const n00 = hash2D(x0, y0, seed);
  const n10 = hash2D(x1, y0, seed);
  const n01 = hash2D(x0, y1, seed);
  const n11 = hash2D(x1, y1, seed);
  const nx0 = n00 + (n10 - n00) * sx;
  const nx1 = n01 + (n11 - n01) * sx;
  return nx0 + (nx1 - nx0) * sy;
}

function fbmTileable(u: number, v: number, baseFreq: number, seed: number, octaves = 4): number {
  let sum = 0;
  let amp = 0.5;
  let norm = 0;
  let freq = baseFreq;
  for (let o = 0; o < octaves; o++) {
    sum += valueNoiseTileable(u, v, freq, seed + o * 73) * amp;
    norm += amp;
    amp *= 0.5;
    freq *= 2;
  }
  return sum / Math.max(1e-6, norm);
}

function setRgba(buf: Uint8ClampedArray, idx: number, r: number, g: number, b: number, a = 255) {
  buf[idx] = clamp(Math.round(r), 0, 255);
  buf[idx + 1] = clamp(Math.round(g), 0, 255);
  buf[idx + 2] = clamp(Math.round(b), 0, 255);
  buf[idx + 3] = a;
}

function setGray(buf: Uint8ClampedArray, idx: number, val01: number) {
  const v = clamp(Math.round(val01 * 255), 0, 255);
  buf[idx] = v;
  buf[idx + 1] = v;
  buf[idx + 2] = v;
  buf[idx + 3] = 255;
}

/**
 * Computes tangent-space Sobel normal map and cavity Ambient Occlusion map from wrapped height field.
 */
function deriveNormalAndAoFromBump(
  bump: Uint8ClampedArray,
  width: number,
  height: number,
  strength = 2.6
): { normal: Uint8ClampedArray; ao: Uint8ClampedArray } {
  const normal = new Uint8ClampedArray(width * height * 4);
  const ao = new Uint8ClampedArray(width * height * 4);

  const sampleH = (x: number, y: number): number => {
    const wx = ((x % width) + width) % width;
    const wy = ((y % height) + height) % height;
    return bump[(wy * width + wx) * 4] / 255;
  };

  for (let py = 0; py < height; py++) {
    for (let px = 0; px < width; px++) {
      const idx = (py * width + px) * 4;
      const hTL = sampleH(px - 1, py - 1);
      const hT = sampleH(px, py - 1);
      const hTR = sampleH(px + 1, py - 1);
      const hL = sampleH(px - 1, py);
      const hC = sampleH(px, py);
      const hR = sampleH(px + 1, py);
      const hBL = sampleH(px - 1, py + 1);
      const hB = sampleH(px, py + 1);
      const hBR = sampleH(px + 1, py + 1);

      const dx = (hTR + 2 * hR + hBR - (hTL + 2 * hL + hBL)) * strength;
      const dy = (hBL + 2 * hB + hBR - (hTL + 2 * hT + hTR)) * strength;

      let nx = -dx;
      let ny = -dy;
      let nz = 1.0;
      const len = Math.hypot(nx, ny, nz) || 1;
      nx /= len;
      ny /= len;
      nz /= len;

      setRgba(normal, idx, (nx * 0.5 + 0.5) * 255, (ny * 0.5 + 0.5) * 255, (nz * 0.5 + 0.5) * 255);

      const avgNeighbors = (hTL + hT + hTR + hL + hR + hBL + hB + hBR) / 8;
      const concavity = Math.max(0, avgNeighbors - hC);
      const aoVal = clamp(0.42 + 0.58 * hC - concavity * 1.15, 0.22, 1.0);
      setGray(ao, idx, aoVal);
    }
  }

  return { normal, ao };
}

/**
 * Pure deterministic pixel buffer synthesis (zero DOM dependency, unit-testable in Node).
 */
export function generateProceduralPixels(kind: ProceduralTextureKind, size = 256): ProceduralPixelMaps {
  const width = size;
  const height = size;
  const len = width * height * 4;
  const albedo = new Uint8ClampedArray(len);
  const roughness = new Uint8ClampedArray(len);
  const bump = new Uint8ClampedArray(len);
  const needsEmissive = kind === 'charredWood' || kind === 'emissiveGlow';
  const emissive = needsEmissive ? new Uint8ClampedArray(len) : undefined;
  const seed = SEED_BY_KIND[kind];
  const rand = mulberry32(seed);
  const knotCenters = [
    { u: 0.24 + rand() * 0.12, v: 0.22 + rand() * 0.12, r: 0.08 },
    { u: 0.72 + rand() * 0.12, v: 0.68 + rand() * 0.12, r: 0.07 },
  ];

  for (let py = 0; py < height; py++) {
    const v = py / height;
    for (let px = 0; px < width; px++) {
      const u = px / width;
      const idx = (py * width + px) * 4;

      if (kind === 'oakWood') {
        const plankRows = 4;
        const pRow = Math.floor(v * plankRows);
        const vInPlank = v * plankRows - pRow;
        const seamH = vInPlank < 0.036 || vInPlank > 0.964;
        const vOffset = ((pRow * 37) % 10) * 0.1 + 0.15;
        const uShifted = (u + vOffset) % 1;
        const seamV = uShifted < 0.014 || uShifted > 0.986;
        const plankTone = 0.8 + hash2D(pRow, 7, seed) * 0.18;

        let knotDist = 1;
        for (const k of knotCenters) {
          const du = Math.min(Math.abs(u - k.u), 1 - Math.abs(u - k.u)) * 0.75;
          const dv = Math.min(Math.abs(v - k.v), 1 - Math.abs(v - k.v)) * 2.8;
          knotDist = Math.min(knotDist, Math.hypot(du, dv) / k.r);
        }
        // Straight quarter-sawn elongated oak fibers + delicate cathedral arcs (no wavy zebra stripes)
        const streak = fbmTileable(u * 0.5, v * 4.5, 8, seed, 4);
        const microPore = fbmTileable(u * 0.4, v * 8.0, 16, seed + 19, 3);
        const ringBand = 0.5 + 0.5 * Math.sin((v * 14 + streak * 1.4 + Math.max(0, 1 - knotDist) * 2.5) * Math.PI * 2);
        const knotShade = knotDist < 1 ? 0.64 + 0.36 * knotDist : 1.0;

        let lum = plankTone * (0.76 + streak * 0.16 + ringBand * 0.045 + microPore * 0.05) * knotShade;
        let rough = 0.62 + (1 - streak) * 0.18 + (knotDist < 1 ? 0.12 : 0);
        let h = 0.52 + streak * 0.22 + microPore * 0.12 + ringBand * 0.06;

        if (seamH || seamV) {
          lum *= 0.54;
          rough = 0.94;
          h = 0.16;
        }
        setRgba(albedo, idx, lum * 246, lum * 236, lum * 222);
        setGray(roughness, idx, rough);
        setGray(bump, idx, h);
      } else if (kind === 'treeBark') {
        // Deep weathered dark-oak bark furrows without high-contrast patchy stripes
        const warp = fbmTileable(u, v * 0.35, 5, seed, 3) * 0.9;
        const furrowWave = Math.sin((u * 11 + warp) * Math.PI * 2);
        const ridge = 0.5 + 0.5 * furrowWave;
        const plateCrack = Math.abs(fbmTileable(u * 2, v, 9, seed + 29, 3) - 0.5) * 2;
        const fine = fbmTileable(u * 3, v * 0.5, 18, seed + 71, 3);
        const isCrevice = ridge < 0.22 || plateCrack < 0.1;

        const baseVal = isCrevice ? 0.45 : 0.72 + ridge * 0.22 + fine * 0.12;
        setRgba(albedo, idx, baseVal * 82, baseVal * 62, baseVal * 46);
        setGray(roughness, idx, isCrevice ? 0.97 : 0.86 + fine * 0.1);
        setGray(bump, idx, isCrevice ? 0.16 : 0.48 + ridge * 0.34 + fine * 0.14);
      } else if (kind === 'leafFoliage') {
        // Crisp fine-grained overlapping nocturnal woodland leaves
        const cluster = fbmTileable(u, v, 8, seed, 4);
        const leafCell = fbmTileable(u * 2.2, v * 2.2, 24, seed + 37, 3);
        const vein = Math.abs(Math.sin((u * 22 + v * 22 + cluster * 2.2) * Math.PI));
        const isLeafEdge = leafCell < 0.28;
        const shade = isLeafEdge ? 0.68 : 0.82 + leafCell * 0.26;
        setRgba(
          albedo,
          idx,
          shade * (52 + cluster * 24),
          shade * (82 + leafCell * 30 + (1 - vein) * 12),
          shade * (56 + cluster * 18)
        );
        setGray(roughness, idx, isLeafEdge ? 0.9 : 0.62 + (1 - leafCell) * 0.2);
        setGray(bump, idx, isLeafEdge ? 0.24 : 0.5 + leafCell * 0.34 + (1 - vein) * 0.1);
      } else if (kind === 'cobbleStone') {
        // Irregularly coursed 19th-century Victorian fieldstone & rubble masonry
        const warpU = (fbmTileable(u, v, 7, seed + 3, 3) - 0.5) * 0.045;
        const warpV = (fbmTileable(u, v, 6, seed + 19, 3) - 0.5) * 0.055;
        const wu = ((u + warpU) % 1 + 1) % 1;
        const wv = ((v + warpV) % 1 + 1) % 1;
        const rows = 5;
        const rScaled = wv * rows;
        const rowIdx = Math.floor(rScaled);
        const vLocal = rScaled - rowIdx;
        const cols = rowIdx % 2 === 0 ? 3 : 4;
        const uOffset = (hash2D(rowIdx, 11, seed) * 0.6 + rowIdx * 0.37) % 1;
        const cScaled = ((wu + uOffset) % 1) * cols;
        const colIdx = Math.floor(cScaled);
        const uLocal = cScaled - colIdx;

        const jointEdge = Math.min(vLocal, 1 - vLocal, (uLocal * cols) / rows, ((1 - uLocal) * cols) / rows);
        const isJoint = jointEdge < 0.068;
        const grain = fbmTileable(u, v, 18, seed + 13, 4);
        const wear = fbmTileable(u, v, 5, seed + 41, 3);
        const blockTone = 0.72 + hash2D(colIdx, rowIdx, seed + 97) * 0.26;
        if (isJoint) {
          setRgba(albedo, idx, 62 + grain * 18, 63 + grain * 18, 65 + grain * 16);
          setGray(roughness, idx, 0.96);
          setGray(bump, idx, 0.16 + grain * 0.12);
        } else {
          const dome = clamp((jointEdge - 0.068) / 0.2, 0, 1);
          const dampShade = 1 - Math.max(0, wear - 0.56) * 0.34;
          const lum = blockTone * (0.76 + grain * 0.22) * (0.93 + dome * 0.07) * dampShade;
          const warmShift = (hash2D(colIdx + 5, rowIdx + 9, seed) - 0.5) * 10;
          setRgba(albedo, idx, lum * (148 + warmShift), lum * 152, lum * (160 - warmShift * 0.4));
          setGray(roughness, idx, 0.72 + wear * 0.22);
          setGray(bump, idx, 0.56 + dome * 0.14 + grain * 0.16);
        }
      } else if (kind === 'velvetFabric') {
        // Rich plush Victorian velvet drapery with vertical fold shading & pile micro-texture
        const fold = 0.5 + 0.5 * Math.sin(u * Math.PI * 8 + fbmTileable(u, v, 4, seed, 2) * 0.8);
        const pile = fbmTileable(u * 2, v * 2, 24, seed + 17, 2);
        const lum = clamp(0.68 + fold * 0.26 + pile * 0.1, 0.48, 1.0);
        setRgba(albedo, idx, lum * 255, lum * 246, lum * 244);
        setGray(roughness, idx, 0.78 + (1 - pile) * 0.18);
        setGray(bump, idx, 0.32 + fold * 0.48 + pile * 0.18);
      } else if (kind === 'agedParchment') {
        // Foxed antique manuscript parchment with subtle calligraphic grain & deckle vignette
        const paper = fbmTileable(u, v, 8, seed, 4);
        const foxing = fbmTileable(u, v, 14, seed + 67, 3);
        const border = Math.min(u, 1 - u, v, 1 - v);
        const edgeShade = border < 0.08 ? 0.72 + (border / 0.08) * 0.28 : 1.0;
        const spot = foxing > 0.68 ? 0.84 : 1.0;
        const lum = clamp((0.84 + paper * 0.14) * edgeShade * spot, 0.5, 1.0);
        setRgba(albedo, idx, lum * 245, lum * 232, lum * 204);
        setGray(roughness, idx, 0.84 + (1 - paper) * 0.12);
        setGray(bump, idx, 0.45 + paper * 0.4);
      } else if (kind === 'charredWood') {
        const cellNoise = fbmTileable(u, v, 10, seed, 4);
        const grain = 0.5 + 0.5 * Math.sin((v * 20 + cellNoise * 6) * Math.PI * 2);
        const crackVal = Math.abs(fbmTileable(u * 1.4, v, 12, seed + 55, 3) - 0.5) * 2;
        const isDeepCrack = crackVal < 0.085;
        const isCharPlate = crackVal < 0.18;

        const baseR = isDeepCrack ? 52 : isCharPlate ? 22 : 28 + grain * 22 + cellNoise * 14;
        const baseG = isDeepCrack ? 25 : isCharPlate ? 18 : 22 + grain * 17 + cellNoise * 10;
        const baseB = isDeepCrack ? 16 : isCharPlate ? 17 : 20 + grain * 15 + cellNoise * 9;
        setRgba(albedo, idx, baseR, baseG, baseB);
        setGray(roughness, idx, isDeepCrack ? 0.96 : 0.46 + (1 - grain) * 0.36);
        setGray(bump, idx, isDeepCrack ? 0.08 : isCharPlate ? 0.32 : 0.66 + grain * 0.28);

        if (emissive) {
          const emberHot = isDeepCrack && fbmTileable(u, v, 8, seed + 101, 2) > 0.61;
          if (emberHot) setRgba(emissive, idx, 255, 110, 32);
          else setRgba(emissive, idx, 0, 0, 0);
        }
      } else if (kind === 'brickMasonry') {
        const rows = 4;
        const cols = 2;
        const rowIdx = Math.floor(v * rows);
        const vLocal = v * rows - rowIdx;
        const uShifted = (u * cols + (rowIdx % 2) * 0.5) % cols;
        const colIdx = Math.floor(uShifted);
        const uLocal = uShifted - colIdx;

        const mortarH = vLocal < 0.085 || vLocal > 0.915;
        const mortarV = uLocal < 0.05 || uLocal > 0.95;
        const isMortar = mortarH || mortarV;
        const grain = fbmTileable(u, v, 16, seed, 4);

        if (isMortar) {
          const mTone = 0.54 + grain * 0.18;
          setRgba(albedo, idx, mTone * 195, mTone * 182, mTone * 160);
          setGray(roughness, idx, 0.96);
          setGray(bump, idx, 0.16 + grain * 0.12);
        } else {
          const brickVar = hash2D(colIdx, rowIdx, seed);
          const soot = fbmTileable(u, v, 6, seed + 41, 3);
          const chip = fbmTileable(u * 2, v * 2, 18, seed + 77, 2);
          const r = (122 + brickVar * 44) * (0.76 + grain * 0.26) * (0.82 + soot * 0.22);
          const g = (42 + brickVar * 20) * (0.76 + grain * 0.24) * (0.82 + soot * 0.22);
          const b = (32 + brickVar * 14) * (0.76 + grain * 0.22) * (0.82 + soot * 0.22);
          setRgba(albedo, idx, r, g, b);
          setGray(roughness, idx, 0.78 + grain * 0.18);
          setGray(bump, idx, 0.6 + grain * 0.24 + chip * 0.14);
        }
      } else if (kind === 'dampStone') {
        const rows = 3;
        const rowIdx = Math.floor(v * rows);
        const vLocal = v * rows - rowIdx;
        const cols = rowIdx % 2 === 0 ? 2 : 3;
        const uShifted = (u * cols + rowIdx * 0.37) % cols;
        const colIdx = Math.floor(uShifted);
        const uLocal = uShifted - colIdx;

        const seam = vLocal < 0.06 || vLocal > 0.94 || uLocal < 0.042 || uLocal > 0.958;
        const pitting = fbmTileable(u, v, 14, seed, 4);
        const wetness = fbmTileable(u, v, 3, seed + 83, 3);
        const dampT = clamp((wetness - 0.45) / 0.28, 0, 1);
        const damp = dampT * dampT * (3 - 2 * dampT);
        const blockShade = 0.78 + hash2D(colIdx, rowIdx, seed) * 0.22;

        let lum = blockShade * (0.72 + pitting * 0.3) * (1 - damp * 0.24);
        if (seam) lum *= 0.42;

        const mossHint = seam && wetness > 0.54 ? 0.9 : 1.0;
        setRgba(albedo, idx, lum * 238 * mossHint, lum * 245, lum * 242 * mossHint);
        const dryRough = 0.82 + pitting * 0.14;
        const wetRough = 0.26 + pitting * 0.14;
        setGray(roughness, idx, seam ? 0.94 : dryRough + (wetRough - dryRough) * damp);
        setGray(bump, idx, seam ? 0.12 : 0.54 + pitting * 0.42);
      } else if (kind === 'agedPlaster') {
        const plasterBody = fbmTileable(u, v, 5, seed, 4);
        const fineGrain = fbmTileable(u, v, 22, seed + 17, 2);
        const sootStreak = fbmTileable(u * 1.4, v * 0.45, 4, seed + 33, 3);
        const lum = clamp(
          0.83 + plasterBody * 0.13 + fineGrain * 0.05 - Math.max(0, sootStreak - 0.52) * 0.16,
          0.62,
          1
        );

        setRgba(albedo, idx, lum * 250, lum * 246, lum * 236);
        setGray(roughness, idx, 0.84 + (1 - plasterBody) * 0.14);
        setGray(bump, idx, 0.48 + plasterBody * 0.3 + fineGrain * 0.14);
      } else if (kind === 'damaskRug') {
        const edgeDist = Math.min(u, 1 - u, v, 1 - v);
        const weave = (px + py) % 2 === 0 ? 0.94 : 1.05;
        const texNoise = fbmTileable(u, v, 20, seed, 3);

        const outerFringe = edgeDist < 0.036;
        const outerGuard = edgeDist >= 0.036 && edgeDist < 0.062;
        const mainScrollBorder = edgeDist >= 0.062 && edgeDist < 0.118;
        const innerGuard = edgeDist >= 0.118 && edgeDist < 0.138;

        if (outerFringe || innerGuard) {
          setRgba(albedo, idx, 40 * weave, 14 * weave, 14 * weave);
          setGray(roughness, idx, 0.94);
          setGray(bump, idx, 0.38 + texNoise * 0.22);
        } else if (outerGuard) {
          const check = (Math.floor(u * 40) + Math.floor(v * 40)) % 2 === 0 ? 1.0 : 0.72;
          setRgba(albedo, idx, 186 * check * weave, 138 * check * weave, 62 * check * weave);
          setGray(roughness, idx, 0.78);
          setGray(bump, idx, 0.68 + check * 0.18);
        } else if (mainScrollBorder) {
          const scrollWave = Math.sin(u * Math.PI * 24) * Math.sin(v * Math.PI * 18);
          const goldMotif = scrollWave > 0.22;
          const r = (goldMotif ? 176 : 36) * weave * (0.9 + texNoise * 0.15);
          const g = (goldMotif ? 128 : 28) * weave * (0.9 + texNoise * 0.15);
          const b = (goldMotif ? 56 : 42) * weave * (0.9 + texNoise * 0.15);
          setRgba(albedo, idx, r, g, b);
          setGray(roughness, idx, goldMotif ? 0.78 : 0.92);
          setGray(bump, idx, (goldMotif ? 0.74 : 0.44) + texNoise * 0.14);
        } else {
          // Central Persian / Aubusson medallion + corner spandrels + floral lattice
          const du = Math.abs(u - 0.5);
          const dv = Math.abs(v - 0.5);
          const diamond = du * 1.48 + dv * 1.15;
          const ang = Math.atan2(v - 0.5, u - 0.5);
          const rosette = Math.cos(ang * 8) * 0.035;
          const inMedallion = diamond + rosette < 0.34;
          const inMedallionRing = Math.abs(diamond + rosette - 0.34) < 0.025;
          const inCornerSpandrel = du + dv > 0.56;
          const lattice = Math.abs(Math.sin(u * Math.PI * 14) * Math.sin(v * Math.PI * 10));

          if (inMedallionRing) {
            setRgba(albedo, idx, 188 * weave, 140 * weave, 64 * weave);
            setGray(roughness, idx, 0.76);
            setGray(bump, idx, 0.78 + texNoise * 0.14);
          } else if (inMedallion) {
            const innerDetail = lattice > 0.42;
            const r = (innerDetail ? 156 : 44) * weave * (0.88 + texNoise * 0.18);
            const g = (innerDetail ? 46 : 24) * weave * (0.88 + texNoise * 0.18);
            const b = (innerDetail ? 36 : 38) * weave * (0.88 + texNoise * 0.18);
            setRgba(albedo, idx, r, g, b);
            setGray(roughness, idx, innerDetail ? 0.84 : 0.94);
            setGray(bump, idx, (innerDetail ? 0.72 : 0.46) + texNoise * 0.12);
          } else if (inCornerSpandrel) {
            const spandrelDetail = lattice > 0.38;
            setRgba(
              albedo,
              idx,
              (spandrelDetail ? 168 : 42) * weave,
              (spandrelDetail ? 118 : 30) * weave,
              (spandrelDetail ? 56 : 44) * weave
            );
            setGray(roughness, idx, 0.86);
            setGray(bump, idx, (spandrelDetail ? 0.68 : 0.44) + texNoise * 0.12);
          } else {
            const isMotif = lattice > 0.52;
            const r = (isMotif ? 142 : 84) * weave * (0.88 + texNoise * 0.2);
            const g = (isMotif ? 36 : 20) * weave * (0.88 + texNoise * 0.2);
            const b = (isMotif ? 28 : 18) * weave * (0.88 + texNoise * 0.2);
            setRgba(albedo, idx, r, g, b);
            setGray(roughness, idx, isMotif ? 0.84 : 0.96);
            setGray(bump, idx, (isMotif ? 0.68 : 0.44) + (px % 2) * 0.08);
          }
        }
      } else if (kind === 'brushedMetal') {
        const streak = fbmTileable(u * 0.2, v * 4, 16, seed, 3);
        const micro = hash2D(px % 32, py, seed + 17) * 0.14;
        const patina = fbmTileable(u, v, 5, seed + 61, 2);
        const lum = clamp(0.74 + streak * 0.22 + micro - Math.max(0, patina - 0.55) * 0.25, 0.45, 1.0);
        setRgba(albedo, idx, lum * 252, lum * 252, lum * 255);
        setGray(roughness, idx, 0.24 + (1 - streak) * 0.28 + patina * 0.16);
        setGray(bump, idx, 0.4 + streak * 0.45 + micro * 0.5);
      } else if (kind === 'braidedRope') {
        const diag = u * 6 + v * 6;
        const strandWave = Math.sin(diag * Math.PI * 2);
        const subTwist = Math.sin((u * 18 - v * 12) * Math.PI * 2) * 0.22;
        const fiber = fbmTileable(u, v, 16, seed, 2);
        const ridge = 0.5 + 0.5 * strandWave;
        const groove = ridge < 0.16;

        const shade = groove ? 0.46 : 0.74 + ridge * 0.28 + subTwist * 0.15;
        setRgba(
          albedo,
          idx,
          shade * (168 + fiber * 36),
          shade * (142 + fiber * 30),
          shade * (102 + fiber * 22)
        );
        setGray(roughness, idx, groove ? 0.98 : 0.84 + fiber * 0.12);
        setGray(bump, idx, groove ? 0.1 : 0.4 + ridge * 0.52 + subTwist * 0.15);
      } else if (kind === 'herringboneWool') {
        // High-frequency fine Victorian suiting weave (no oversized corrugated ribs)
        const cols = 40;
        const col = Math.floor(u * cols);
        const dir = col % 2 === 0 ? 1 : -1;
        const diag = u * 48 + dir * v * 48 + 0.125;
        const twill = Math.sin(diag * Math.PI * 2);
        const fuzz = fbmTileable(u, v, 24, seed, 2) * 0.08;
        const lum = clamp(0.86 + twill * 0.045 + fuzz, 0.74, 1.0);
        setRgba(albedo, idx, lum * 250, lum * 248, lum * 244);
        setGray(roughness, idx, 0.88 + (1 - (twill * 0.5 + 0.5)) * 0.08);
        setGray(bump, idx, 0.48 + twill * 0.12 + fuzz * 0.18);
      } else if (kind === 'organicFur') {
        const strand = fbmTileable(u * 2.5, v * 0.45, 24, seed, 3);
        const tuft = fbmTileable(u, v, 8, seed + 47, 2);
        const sheen = 0.74 + strand * 0.24 + tuft * 0.08;
        setRgba(albedo, idx, sheen * 255, sheen * 252, sheen * 248);
        setGray(roughness, idx, 0.66 + (1 - strand) * 0.24);
        setGray(bump, idx, 0.3 + strand * 0.58 + tuft * 0.12);
      } else if (kind === 'organicSkin') {
        const sub = fbmTileable(u, v, 5, seed, 3);
        const pore = fbmTileable(u, v, 24, seed + 31, 2);
        const blush = fbmTileable(u, v, 3, seed + 61, 2);
        const lum = clamp(0.86 + sub * 0.12 - pore * 0.06, 0.76, 1.0);
        setRgba(albedo, idx, lum * (255 + blush * 8), lum * 244, lum * 238);
        setGray(roughness, idx, 0.58 + pore * 0.16);
        setGray(bump, idx, 0.48 + (1 - pore) * 0.24);
      } else {
        const dx = u - 0.5;
        const dy = v - 0.5;
        const dist = Math.min(1, Math.hypot(dx, dy) * 2);
        const ripple = fbmTileable(u, v, 6, seed, 2) * 0.12;
        const radial = clamp(1 - dist * 0.72 + ripple, 0.22, 1.0);
        setRgba(albedo, idx, 255 * radial, 244 * radial, 224 * radial);
        setGray(roughness, idx, 0.22 + dist * 0.2);
        setGray(bump, idx, 0.5 + radial * 0.2);
        if (emissive) {
          const core = clamp(1 - dist * 0.82 + ripple * 0.6, 0.18, 1.0);
          setRgba(emissive, idx, 255 * core, 236 * core, 200 * core);
        }
      }
    }
  }

  const normalStrength =
    kind === 'brickMasonry' || kind === 'treeBark'
      ? 2.8
      : kind === 'cobbleStone'
      ? 1.95
      : kind === 'dampStone' || kind === 'braidedRope' || kind === 'charredWood'
      ? 2.6
      : kind === 'organicSkin' || kind === 'emissiveGlow'
      ? 1.1
      : 2.1;
  const { normal, ao } = deriveNormalAndAoFromBump(bump, width, height, normalStrength);

  return { width, height, albedo, roughness, bump, normal, ao, emissive };
}

function buildTextureFromPixels(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
  colorSpace: THREE.ColorSpace,
  filterMode: TextureFilterMode,
  maxAnisotropy: number,
  wrap: THREE.Wrapping = THREE.RepeatWrapping,
  channel = 0
): THREE.Texture {
  let tex: THREE.Texture;
  if (typeof document !== 'undefined') {
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      const imgData = ctx.createImageData(width, height);
      imgData.data.set(pixels);
      ctx.putImageData(imgData, 0, 0);
    }
    tex = new THREE.CanvasTexture(canvas);
  } else {
    tex = new THREE.DataTexture(new Uint8Array(pixels), width, height, THREE.RGBAFormat);
  }

  tex.colorSpace = colorSpace;
  tex.wrapS = wrap;
  tex.wrapT = wrap;
  tex.channel = channel;
  if (filterMode === 'nearest') {
    tex.minFilter = THREE.NearestFilter;
    tex.magFilter = THREE.NearestFilter;
    tex.generateMipmaps = false;
    tex.anisotropy = 1;
  } else {
    tex.minFilter = THREE.LinearMipmapLinearFilter;
    tex.magFilter = THREE.LinearFilter;
    tex.generateMipmaps = true;
    tex.anisotropy = Math.max(1, maxAnisotropy);
  }
  tex.needsUpdate = true;
  return tex;
}

const BUMP_SCALES: Record<ProceduralTextureKind, number> = {
  oakWood: 0.024,
  charredWood: 0.052,
  brickMasonry: 0.06,
  dampStone: 0.052,
  agedPlaster: 0.028,
  damaskRug: 0.024,
  brushedMetal: 0.018,
  braidedRope: 0.048,
  herringboneWool: 0.012,
  organicFur: 0.028,
  organicSkin: 0.008,
  emissiveGlow: 0.006,
  treeBark: 0.064,
  leafFoliage: 0.032,
  cobbleStone: 0.056,
  velvetFabric: 0.024,
  agedParchment: 0.014,
};

const NORMAL_SCALES: Record<ProceduralTextureKind, number> = {
  oakWood: 0.42,
  charredWood: 0.95,
  brickMasonry: 1.05,
  dampStone: 0.95,
  agedPlaster: 0.58,
  damaskRug: 0.52,
  brushedMetal: 0.45,
  braidedRope: 0.92,
  herringboneWool: 0.25,
  organicFur: 0.64,
  organicSkin: 0.24,
  emissiveGlow: 0.15,
  treeBark: 1.12,
  leafFoliage: 0.68,
  cobbleStone: 1.02,
  velvetFabric: 0.52,
  agedParchment: 0.35,
};

const ALL_KINDS: ProceduralTextureKind[] = [
  'oakWood',
  'charredWood',
  'brickMasonry',
  'dampStone',
  'agedPlaster',
  'damaskRug',
  'brushedMetal',
  'braidedRope',
  'herringboneWool',
  'organicFur',
  'organicSkin',
  'emissiveGlow',
  'treeBark',
  'leafFoliage',
  'cobbleStone',
  'velvetFabric',
  'agedParchment',
];

/**
 * Generates and caches a complete procedural 2D PBR texture library:
 * - Albedo (`SRGBColorSpace`), Tangent-Space `normalMap`, `roughnessMap`, `bumpMap`, `aoMap`, and `emissiveMap`.
 * - `'nearest'` for `pixel` and `pixel-stroke`
 * - `'anisotropic'` (`LinearMipmapLinearFilter` + GPU max anisotropy) for `cinematic` & `stroked-toon`
 */
export function createProceduralTextureBundle(
  filterMode: TextureFilterMode,
  maxAnisotropy = 8,
  size = 256
): ProceduralTextureBundle {
  const createdTextures: THREE.Texture[] = [];
  const bundle = { filterMode, size } as ProceduralTextureBundle;

  for (const kind of ALL_KINDS) {
    const px = generateProceduralPixels(kind, size);
    const wrap: THREE.Wrapping =
      kind === 'damaskRug' || kind === 'emissiveGlow' || kind === 'agedParchment'
        ? THREE.ClampToEdgeWrapping
        : THREE.RepeatWrapping;

    const map = buildTextureFromPixels(
      px.albedo,
      px.width,
      px.height,
      THREE.SRGBColorSpace,
      filterMode,
      maxAnisotropy,
      wrap,
      0
    );
    const normalMap = buildTextureFromPixels(
      px.normal,
      px.width,
      px.height,
      THREE.NoColorSpace,
      filterMode,
      maxAnisotropy,
      wrap,
      0
    );
    const roughnessMap = buildTextureFromPixels(
      px.roughness,
      px.width,
      px.height,
      THREE.NoColorSpace,
      filterMode,
      maxAnisotropy,
      wrap,
      0
    );
    const bumpMap = buildTextureFromPixels(
      px.bump,
      px.width,
      px.height,
      THREE.NoColorSpace,
      filterMode,
      maxAnisotropy,
      wrap,
      0
    );
    const aoMap = buildTextureFromPixels(
      px.ao,
      px.width,
      px.height,
      THREE.NoColorSpace,
      filterMode,
      maxAnisotropy,
      wrap,
      0
    );
    createdTextures.push(map, normalMap, roughnessMap, bumpMap, aoMap);

    let emissiveMap: THREE.Texture | undefined;
    if (px.emissive) {
      emissiveMap = buildTextureFromPixels(
        px.emissive,
        px.width,
        px.height,
        THREE.SRGBColorSpace,
        filterMode,
        maxAnisotropy,
        wrap,
        0
      );
      createdTextures.push(emissiveMap);
    }

    bundle[kind] = {
      kind,
      map,
      normalMap,
      roughnessMap,
      bumpMap,
      aoMap,
      emissiveMap,
      bumpScale: BUMP_SCALES[kind],
      normalScale: NORMAL_SCALES[kind],
    };
  }

  bundle.dispose = () => {
    for (const tex of createdTextures) tex.dispose();
  };

  return bundle;
}

/**
 * Generates a moody 19th-century Romantic nocturnal oil-painting CanvasTexture
 * for ornate parlor picture frames (`fancy_picture_frame_01`).
 */
export function createProceduralPaintingTexture(seed = 1843, filterMode: TextureFilterMode = 'anisotropic'): THREE.Texture {
  const width = 256;
  const height = 320;
  const pixels = new Uint8ClampedArray(width * height * 4);

  for (let py = 0; py < height; py++) {
    const v = py / height;
    for (let px = 0; px < width; px++) {
      const u = px / width;
      const idx = (py * width + px) * 4;
      const cloud = fbmTileable(u, v, 5, seed, 4);
      const brush = fbmTileable(u * 2.5, v * 0.8, 18, seed + 29, 2);

      // Moonlit sky upper half, craggy horizon silhouette + misty lake reflection lower half
      const horizon = 0.54 + Math.sin(u * Math.PI * 3.1 + 0.4) * 0.05 + (cloud - 0.5) * 0.06;
      const moonDist = Math.hypot((u - 0.68) * 1.1, v - 0.28);
      const moonHalo = Math.exp(-moonDist * 8.5);
      const moonCore = moonDist < 0.055 ? 1 : 0;

      let r = 24;
      let g = 28;
      let b = 38;
      if (v < horizon) {
        const skyT = 1 - v / Math.max(0.1, horizon);
        r = 22 + cloud * 26 + moonHalo * 125 + moonCore * 90;
        g = 28 + cloud * 30 + moonHalo * 112 + moonCore * 82;
        b = 42 + cloud * 38 + moonHalo * 88 + moonCore * 56 - skyT * 8;
      } else if (v < horizon + 0.14) {
        // Dark wooded ridge & ruined tower silhouette
        r = 14 + brush * 10;
        g = 15 + brush * 10;
        b = 18 + brush * 11;
      } else {
        // Moon-streaked water below ridge
        const reflectX = Math.abs(u - 0.68) < 0.12 + (v - horizon) * 0.25;
        const ripple = Math.sin(v * 70 + cloud * 5) * 0.5 + 0.5;
        const gl = reflectX ? ripple * (1 - (v - horizon)) * 110 : 0;
        r = 18 + cloud * 12 + gl * 0.95;
        g = 22 + cloud * 14 + gl * 0.85;
        b = 30 + cloud * 16 + gl * 0.65;
      }

      // Vignette + aged museum varnish tone
      const vig = 1 - Math.min(0.68, Math.pow(Math.hypot(u - 0.5, v - 0.5) * 1.4, 2.2) * 0.55);
      const grain = 0.92 + brush * 0.14;
      setRgba(pixels, idx, r * vig * grain, g * vig * grain, b * vig * grain);
    }
  }

  return buildTextureFromPixels(pixels, width, height, THREE.SRGBColorSpace, filterMode, 4, THREE.ClampToEdgeWrapping, 0);
}

/**
 * Generates an antique cream/brass Roman-numeral clock dial DataTexture (SRGB, Node-safe).
 */
export function createRomanClockDialTexture(
  filterMode: TextureFilterMode = 'anisotropic'
): THREE.Texture {
  const size = 256;
  const pixels = new Uint8ClampedArray(size * size * 4);
  const half = size * 0.5;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const idx = (py * size + px) * 4;
      const dx = (px - half) / half;
      const dy = (py - half) / half;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const grain = fbmTileable(px / size, py / size, 8, 911, 3);

      // Base aged porcelain/parchment face
      let red = 226 - r * 26 + (grain - 0.5) * 14;
      let grn = 214 - r * 28 + (grain - 0.5) * 13;
      let blu = 186 - r * 30 + (grain - 0.5) * 11;

      // Brass rim ring & minute chapter ring
      const inOuterRim = r > 0.91 && r < 0.985;
      const inChapter = (r > 0.81 && r < 0.84) || (r > 0.56 && r < 0.585);
      const sector60 = Math.abs((((ang + Math.PI) / (Math.PI * 2)) * 60) % 1 - 0.5);
      const isMinuteTick = r > 0.84 && r < 0.9 && sector60 < 0.14;
      const sector12 = Math.abs((((ang + Math.PI) / (Math.PI * 2)) * 12) % 1 - 0.5);
      const isHourMark = r > 0.63 && r < 0.78 && sector12 < 0.085;
      const isRomanSerif = r > 0.64 && r < 0.67 && sector12 < 0.15;
      const isCenterRosette = r < 0.095 || (r > 0.14 && r < 0.175 && Math.abs(Math.sin(ang * 6)) > 0.7);

      if (inOuterRim) {
        red = 165;
        grn = 132;
        blu = 72;
      } else if (inChapter || isMinuteTick || isHourMark || isRomanSerif) {
        red = 32;
        grn = 26;
        blu = 22;
      } else if (isCenterRosette) {
        red = 148;
        grn = 114;
        blu = 58;
      }

      setRgba(pixels, idx, red, grn, blu);
    }
  }

  return buildTextureFromPixels(pixels, size, size, THREE.SRGBColorSpace, filterMode, 4, THREE.ClampToEdgeWrapping, 0);
}

/**
 * Generates a realistic radial striated iris + dark limbal ring + pupil DataTexture (human round or feline slit).
 */
export function createEyeIrisTexture(
  irisHex = 0x56707a,
  felineSlit = false,
  filterMode: TextureFilterMode = 'anisotropic'
): THREE.Texture {
  const size = 128;
  const pixels = new Uint8ClampedArray(size * size * 4);
  const baseCol = new THREE.Color(irisHex);
  const ir = baseCol.r * 255;
  const ig = baseCol.g * 255;
  const ib = baseCol.b * 255;
  const half = size * 0.5;

  for (let py = 0; py < size; py++) {
    for (let px = 0; px < size; px++) {
      const idx = (py * size + px) * 4;
      const dx = (px - half) / half;
      const dy = (py - half) / half;
      const r = Math.hypot(dx, dy);
      const ang = Math.atan2(dy, dx);
      const fiber = Math.sin(ang * 28 + Math.sin(ang * 7) * 1.8) * 0.5 + 0.5;
      const noise = valueNoiseTileable(px / size, py / size, 24, 401);

      // Sclera outer white/warm-ivory border
      let red = 228 - r * 14;
      let grn = 220 - r * 16;
      let blu = 212 - r * 16;

      const irisRadius = felineSlit ? 0.86 : 0.72;
      if (r < irisRadius) {
        const u = r / irisRadius;
        const limbalDark = smoothstep(0.74, 1.0, u) * 0.64;
        const innerAmber = (1 - smoothstep(0.15, 0.55, u)) * 0.3;
        const striation = 0.74 + fiber * 0.32 + (noise - 0.5) * 0.14;
        red = (ir * striation + innerAmber * 95) * (1 - limbalDark);
        grn = (ig * striation + innerAmber * 75) * (1 - limbalDark);
        blu = (ib * striation + innerAmber * 30) * (1 - limbalDark);

        const inPupil = felineSlit
          ? Math.abs(dx) < 0.11 * (1 - Math.pow(Math.min(1, Math.abs(dy) / 0.72), 1.6)) && Math.abs(dy) < 0.72
          : u < 0.38;
        if (inPupil) {
          red = 11;
          grn = 12;
          blu = 15;
        }
      }

      setRgba(pixels, idx, red, grn, blu);
    }
  }

  return buildTextureFromPixels(pixels, size, size, THREE.SRGBColorSpace, filterMode, 4, THREE.ClampToEdgeWrapping, 0);
}


