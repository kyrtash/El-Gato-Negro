import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

export const clamp = (v: number, a = 0, b = 1): number => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
export const smoothstep = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / Math.max(1e-6, b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
export const lerpAngle = (a: number, b: number, t: number): number => {
  const diff = Math.atan2(Math.sin(b - a), Math.cos(b - a));
  return a + diff * t;
};

export function chamferBoxGeometry(
  w: number,
  h: number,
  d: number,
  opts: { top?: number; bottom?: number; tileSize?: number; skipWorldUvScale?: boolean } = {}
): THREE.BufferGeometry {
  const top = opts.top ?? Math.min(w, d, h) * 0.06;
  const bottom = opts.bottom ?? 0;
  const tileSize = Math.max(0.05, opts.tileSize ?? 1.1);
  const hw = w * 0.5;
  const hd = d * 0.5;
  const hh = h * 0.5;
  const t = Math.min(top, hw * 0.35, hd * 0.35, h * 0.35);
  const b = Math.min(bottom, hw * 0.35, hd * 0.35, h * 0.35);
  const yt = hh - t;
  const yb = -hh + b;
  const tx = hw - t;
  const tz = hd - t;
  const bx = hw - b;
  const bz = hd - b;
  const pos: number[] = [];
  const nor: number[] = [];
  const uvs: number[] = [];
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

  function pushUv(pt: THREE.Vector3, n: THREE.Vector3) {
    const ax = Math.abs(n.x);
    const ay = Math.abs(n.y);
    const az = Math.abs(n.z);
    if (opts.skipWorldUvScale) {
      if (ay >= ax && ay >= az) {
        uvs.push(pt.x / Math.max(1e-4, w) + 0.5, pt.z / Math.max(1e-4, d) + 0.5);
      } else if (ax >= az) {
        uvs.push(pt.z / Math.max(1e-4, d) + 0.5, pt.y / Math.max(1e-4, h) + 0.5);
      } else {
        uvs.push(pt.x / Math.max(1e-4, w) + 0.5, pt.y / Math.max(1e-4, h) + 0.5);
      }
      return;
    }
    if (ay >= ax && ay >= az) {
      uvs.push(pt.x / tileSize + 0.5, pt.z / tileSize + 0.5);
    } else if (ax >= az) {
      uvs.push(pt.z / tileSize + 0.5, pt.y / tileSize + 0.5);
    } else {
      uvs.push(pt.x / tileSize + 0.5, pt.y / tileSize + 0.5);
    }
  }

  function tri(a: THREE.Vector3, bPt: THREE.Vector3, c: THREE.Vector3, n: THREE.Vector3) {
    pos.push(a.x, a.y, a.z, bPt.x, bPt.y, bPt.z, c.x, c.y, c.z);
    for (let i = 0; i < 3; i++) nor.push(n.x, n.y, n.z);
    pushUv(a, n);
    pushUv(bPt, n);
    pushUv(c, n);
  }

  function quad(
    a: THREE.Vector3,
    bPt: THREE.Vector3,
    c: THREE.Vector3,
    dPt: THREE.Vector3,
    hint: THREE.Vector3
  ) {
    const n = new THREE.Vector3()
      .subVectors(bPt, a)
      .cross(new THREE.Vector3().subVectors(c, a))
      .normalize();
    if (n.dot(hint) < 0) {
      const tmp = bPt;
      bPt = dPt;
      dPt = tmp;
      n.negate();
    }
    tri(a, bPt, c, n);
    tri(a, c, dPt, n);
  }

  if (b > 0.0001) {
    quad(v(-bx, -hh, -bz), v(bx, -hh, -bz), v(bx, -hh, bz), v(-bx, -hh, bz), v(0, -1, 0));
  } else {
    quad(v(-hw, -hh, -hd), v(hw, -hh, -hd), v(hw, -hh, hd), v(-hw, -hh, hd), v(0, -1, 0));
  }
  quad(v(hw, yb, -hd), v(hw, yb, hd), v(hw, yt, hd), v(hw, yt, -hd), v(1, 0, 0));
  quad(v(-hw, yb, hd), v(-hw, yb, -hd), v(-hw, yt, -hd), v(-hw, yt, hd), v(-1, 0, 0));
  quad(v(-hw, yb, hd), v(hw, yb, hd), v(hw, yt, hd), v(-hw, yt, hd), v(0, 0, 1));
  quad(v(hw, yb, -hd), v(-hw, yb, -hd), v(-hw, yt, -hd), v(hw, yt, -hd), v(0, 0, -1));

  quad(v(hw, yt, -hd), v(hw, yt, hd), v(tx, hh, tz), v(tx, hh, -tz), v(1, 1, 0));
  quad(v(-hw, yt, hd), v(-hw, yt, -hd), v(-tx, hh, -tz), v(-tx, hh, tz), v(-1, 1, 0));
  quad(v(-hw, yt, hd), v(hw, yt, hd), v(tx, hh, tz), v(-tx, hh, tz), v(0, 1, 1));
  quad(v(hw, yt, -hd), v(-hw, yt, -hd), v(-tx, hh, -tz), v(tx, hh, -tz), v(0, 1, -1));
  quad(v(-tx, hh, -tz), v(tx, hh, -tz), v(tx, hh, tz), v(-tx, hh, tz), v(0, 1, 0));

  if (b > 0.0001) {
    quad(v(bx, -hh, -bz), v(hw, yb, -hd), v(hw, yb, hd), v(bx, -hh, bz), v(1, -1, 0));
    quad(v(-bx, -hh, bz), v(-hw, yb, hd), v(-hw, yb, -hd), v(-bx, -hh, -bz), v(-1, -1, 0));
    quad(v(-bx, -hh, bz), v(bx, -hh, bz), v(hw, yb, hd), v(-hw, yb, hd), v(0, -1, 1));
    quad(v(bx, -hh, -bz), v(-bx, -hh, -bz), v(-hw, yb, -hd), v(hw, yb, -hd), v(0, -1, -1));
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Scales BoxGeometry UVs proportionally to world dimensions (w, h, d) so masonry, wood planks,
 * and stone walls keep uniform texel density across faces without stretching.
 */
export function scaleBoxGeometryUVs(
  geo: THREE.BufferGeometry,
  w: number,
  h: number,
  d: number,
  tileSize = 1.1
): THREE.BufferGeometry {
  const uv = geo.attributes.uv;
  if (!uv || uv.count < 24) return geo;
  const inv = 1 / Math.max(0.05, tileSize);
  // BoxGeometry face order: 0:+X (d,h), 1:-X (d,h), 2:+Y (w,d), 3:-Y (w,d), 4:+Z (w,h), 5:-Z (w,h)
  const faceDims: [number, number][] = [
    [d * inv, h * inv],
    [d * inv, h * inv],
    [w * inv, d * inv],
    [w * inv, d * inv],
    [w * inv, h * inv],
    [w * inv, h * inv],
  ];
  for (let face = 0; face < 6; face++) {
    const [su, sv] = faceDims[face];
    const base = face * 4;
    for (let i = 0; i < 4; i++) {
      uv.setXY(base + i, uv.getX(base + i) * su, uv.getY(base + i) * sv);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

/**
 * Scales CylinderGeometry UVs proportionally to circumference and height so barrels, pillars,
 * ropes, and circular stone discs never pinch or stretch procedural textures.
 */
export function scaleCylinderGeometryUVs(
  geo: THREE.BufferGeometry,
  rTop: number,
  rBottom: number,
  h: number,
  tileSize = 1.1
): THREE.BufferGeometry {
  const uv = geo.attributes.uv;
  const nor = geo.attributes.normal;
  const pos = geo.attributes.position;
  if (!uv || !nor || !pos) return geo;
  const inv = 1 / Math.max(0.05, tileSize);
  const avgR = Math.max(0.02, (Math.abs(rTop) + Math.abs(rBottom)) * 0.5);
  const circScale = 2 * Math.PI * avgR * inv;
  const hScale = Math.max(0.05, h) * inv;

  for (let i = 0; i < uv.count; i++) {
    const ny = Math.abs(nor.getY(i));
    if (ny > 0.85) {
      uv.setXY(i, pos.getX(i) * inv + 0.5, pos.getZ(i) * inv + 0.5);
    } else {
      uv.setXY(i, uv.getX(i) * circScale, uv.getY(i) * hScale);
    }
  }
  uv.needsUpdate = true;
  return geo;
}

export function roundedBoxGeometry(w: number, h: number, d: number, radius = 0.02, segments = 2): THREE.BufferGeometry {
  return new RoundedBoxGeometry(w, h, d, segments, Math.min(radius, w * 0.45, h * 0.45, d * 0.45));
}

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface MeshOpts {
  rotation?: [number, number, number];
  scale?: [number, number, number];
  chamfer?: number;
  chamferBottom?: number;
  castShadow?: boolean;
  receiveShadow?: boolean;
  segments?: number;
  heightSegments?: number;
  open?: boolean;
  widthSegments?: number;
  uvTileSize?: number;
  skipWorldUvScale?: boolean;
}

export function addBox(
  group: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  opts: MeshOpts = {}
): THREE.Mesh {
  const tileSize = opts.uvTileSize ?? 1.1;
  const geo = opts.chamfer
    ? chamferBoxGeometry(w, h, d, {
        top: opts.chamfer,
        bottom: opts.chamferBottom ?? 0,
        tileSize,
        skipWorldUvScale: opts.skipWorldUvScale,
      })
    : new THREE.BoxGeometry(w, h, d);
  if (!opts.chamfer && !opts.skipWorldUvScale) {
    scaleBoxGeometryUVs(geo, w, h, d, tileSize);
  }
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  if (opts.rotation) mesh.rotation.set(opts.rotation[0], opts.rotation[1], opts.rotation[2]);
  if (opts.scale) mesh.scale.set(opts.scale[0], opts.scale[1], opts.scale[2]);
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = opts.receiveShadow ?? true;
  group.add(mesh);
  return mesh;
}

export function addCylinder(
  group: THREE.Object3D,
  rTop: number,
  rBottom: number,
  h: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  opts: MeshOpts = {}
): THREE.Mesh {
  const geo = new THREE.CylinderGeometry(
    rTop,
    rBottom,
    h,
    opts.segments ?? 16,
    opts.heightSegments ?? 1,
    opts.open ?? false
  );
  if (!opts.skipWorldUvScale) {
    scaleCylinderGeometryUVs(geo, rTop, rBottom, h, opts.uvTileSize ?? 1.1);
  }
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  if (opts.rotation) mesh.rotation.set(opts.rotation[0], opts.rotation[1], opts.rotation[2]);
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = opts.receiveShadow ?? true;
  group.add(mesh);
  return mesh;
}

export function addSphere(
  group: THREE.Object3D,
  r: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  scale: [number, number, number] = [1, 1, 1],
  opts: MeshOpts = {}
): THREE.Mesh {
  const geo = new THREE.SphereGeometry(r, opts.widthSegments ?? 20, opts.heightSegments ?? 14);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(scale[0], scale[1], scale[2]);
  if (opts.rotation) mesh.rotation.set(opts.rotation[0], opts.rotation[1], opts.rotation[2]);
  mesh.castShadow = opts.castShadow ?? true;
  mesh.receiveShadow = opts.receiveShadow ?? true;
  group.add(mesh);
  return mesh;
}

export function makeTube(
  points: THREE.Vector3[],
  radius: number,
  material: THREE.Material,
  opts: { segments?: number; radialSegments?: number; endRadius?: number } = {}
): THREE.Mesh {
  const curve = new THREE.CatmullRomCurve3(points, false, 'catmullrom', 0.35);
  const segs = opts.segments ?? 32;
  const radSegs = opts.radialSegments ?? 8;
  const geo = new THREE.TubeGeometry(curve, segs, radius, radSegs, false);
  if (opts.endRadius !== undefined && opts.endRadius !== radius) {
    const pos = geo.attributes.position;
    const c = new THREE.Vector3();
    const v = new THREE.Vector3();
    const ringVerts = radSegs + 1;
    for (let i = 0; i < pos.count; i++) {
      const ring = Math.min(segs, Math.floor(i / ringVerts));
      const t = ring / Math.max(1, segs);
      curve.getPointAt(t, c);
      v.fromBufferAttribute(pos, i).sub(c);
      const rScale = lerp(1, opts.endRadius / Math.max(0.0001, radius), t);
      v.multiplyScalar(rScale).add(c);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
    geo.computeVertexNormals();
  }
  const mesh = new THREE.Mesh(geo, material);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  return mesh;
}

/**
 * Ensures `uv1` exists on BufferGeometry (mirroring `uv`) so AO maps work across all meshes.
 */
export function ensureUv1(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (geo.attributes.uv && !geo.attributes.uv1) {
    geo.setAttribute('uv1', geo.attributes.uv.clone());
  }
  return geo;
}

/**
 * Generates an organic multi-elevation displaced terrain geometry with deterministic undulation,
 * keeping central path corridors flat while raising outer garden mounds and tree root berms.
 */
export function makeOrganicTerrainGeometry(
  width: number,
  depth: number,
  segsW = 44,
  segsD = 36,
  heightFn?: (x: number, z: number) => number
): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(width, depth, segsW, segsD);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const y = heightFn ? heightFn(x, z) : 0;
    pos.setY(i, y);
    if (uv) {
      uv.setXY(i, x / 1.4 + 0.5, z / 1.4 + 0.5);
    }
  }
  geo.computeVertexNormals();
  ensureUv1(geo);
  return geo;
}

/**
 * Builds a multi-faceted sculpted geological rock or boulder from seeded vertex displacement.
 */
export function addSculptedRock(
  group: THREE.Object3D,
  radius: number,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  seed = 17,
  scale: [number, number, number] = [1.2, 0.72, 1.0]
): THREE.Mesh {
  const geo = new THREE.IcosahedronGeometry(radius, 1);
  const pos = geo.attributes.position;
  const rand = mulberry32(seed);
  const v = new THREE.Vector3();
  const offsets: number[] = [];
  for (let i = 0; i < 64; i++) offsets.push(0.76 + rand() * 0.44);
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const key = Math.abs(Math.round(v.x * 100) * 7 + Math.round(v.y * 100) * 13 + Math.round(v.z * 100) * 19) % offsets.length;
    v.multiplyScalar(offsets[key]);
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  ensureUv1(geo);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  mesh.scale.set(...scale);
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  group.add(mesh);
  return mesh;
}

/**
 * Ensures vertex normals, `uv1` for AO maps, and tangent vectors when indexed UVs exist.
 */
export function finalizeSculptedGeometry(geo: THREE.BufferGeometry): THREE.BufferGeometry {
  if (!geo.attributes.normal) {
    geo.computeVertexNormals();
  }
  ensureUv1(geo);
  if (geo.index && geo.attributes.uv && geo.attributes.normal && typeof geo.computeTangents === 'function') {
    try {
      geo.computeTangents();
    } catch {
      // Optional tangent generation for custom geometries
    }
  }
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Extrudes a 2D profile shape with crisp architectural bevels and world-scaled planar UVs.
 */
export function beveledExtrudeGeometry(
  shape: THREE.Shape,
  opts: {
    depth: number;
    bevelSize?: number;
    bevelThickness?: number;
    bevelSegments?: number;
    curveSegments?: number;
    tileSize?: number;
    centerZ?: boolean;
  }
): THREE.BufferGeometry {
  const bevelSize = opts.bevelSize ?? 0.008;
  const bevelThickness = opts.bevelThickness ?? 0.008;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth: opts.depth,
    bevelEnabled: bevelSize > 0 && bevelThickness > 0,
    bevelSize,
    bevelThickness,
    bevelSegments: opts.bevelSegments ?? 2,
    curveSegments: opts.curveSegments ?? 12,
  });
  if (opts.centerZ !== false) {
    geo.translate(0, 0, -opts.depth * 0.5);
  }
  const tile = Math.max(0.05, opts.tileSize ?? 1.0);
  const uv = geo.attributes.uv;
  const pos = geo.attributes.position;
  const nor = geo.attributes.normal;
  if (uv && pos && nor) {
    for (let i = 0; i < pos.count; i++) {
      const nx = Math.abs(nor.getX(i));
      const ny = Math.abs(nor.getY(i));
      const nz = Math.abs(nor.getZ(i));
      const px = pos.getX(i);
      const py = pos.getY(i);
      const pz = pos.getZ(i);
      if (nz >= nx && nz >= ny) {
        uv.setXY(i, px / tile + 0.5, py / tile + 0.5);
      } else if (nx >= ny) {
        uv.setXY(i, pz / tile + 0.5, py / tile + 0.5);
      } else {
        uv.setXY(i, px / tile + 0.5, pz / tile + 0.5);
      }
    }
    uv.needsUpdate = true;
  }
  geo.computeVertexNormals();
  ensureUv1(geo);
  return geo;
}

/**
 * Generates an anatomical tapered hair lock or draped cloth ribbon along a 3D spline
 * with a contoured arched cross-section (not a cylindrical sausage) and sharp tapered ends.
 */
export function makeRibbonLockGeometry(
  points: [number, number, number][],
  opts: {
    width?: number;
    thickness?: number;
    startTaper?: number;
    endTaper?: number;
    segments?: number;
    archSlices?: number;
    ridgeDepth?: number;
  } = {}
): THREE.BufferGeometry {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new THREE.Vector3(...p)));
  const segs = opts.segments ?? 14;
  const slices = opts.archSlices ?? 6;
  const width = opts.width ?? 0.032;
  const thickness = opts.thickness ?? 0.014;
  const startTaper = opts.startTaper ?? 0.65;
  const endTaper = opts.endTaper ?? 0.08;
  const ridgeDepth = opts.ridgeDepth ?? 0.18;

  const frames = curve.computeFrenetFrames(segs, false);
  const positions: number[] = [];
  const uvs: number[] = [];
  const indices: number[] = [];

  const ringCount = slices * 2;
  const pt = new THREE.Vector3();
  const upRef = new THREE.Vector3(0, 1, 0);
  const side = new THREE.Vector3();
  const out = new THREE.Vector3();

  for (let i = 0; i <= segs; i++) {
    const t = i / segs;
    curve.getPointAt(t, pt);
    const tangent = frames.tangents[i];
    // Stabilize lateral axis relative to skull/world normal so ribbon lies flat on head/body
    side.crossVectors(tangent, pt.lengthSq() > 1e-5 ? pt.clone().normalize() : upRef);
    if (side.lengthSq() < 1e-4) {
      side.copy(frames.normals[i]);
    } else {
      side.normalize();
    }
    out.crossVectors(side, tangent).normalize();

    const env =
      t < 0.16
        ? lerp(startTaper, 1.0, smoothstep(0, 0.16, t))
        : lerp(1.0, endTaper, Math.pow(Math.max(0, (t - 0.16) / 0.84), 1.35));
    const hw = width * 0.5 * env;
    const ht = thickness * 0.5 * Math.max(0.12, env);

    for (let j = 0; j < ringCount; j++) {
      const theta = (j / ringCount) * Math.PI * 2;
      const cx = Math.cos(theta);
      const sy = Math.sin(theta);
      // Center hair-strand groove along outer crown for natural lock breakup
      const groove = sy > 0 ? 1 - ridgeDepth * Math.exp(-Math.pow(cx * 3.2, 2)) : 1;
      const vx = pt.x + side.x * (cx * hw) + out.x * (sy * ht * groove);
      const vy = pt.y + side.y * (cx * hw) + out.y * (sy * ht * groove);
      const vz = pt.z + side.z * (cx * hw) + out.z * (sy * ht * groove);
      positions.push(vx, vy, vz);
      uvs.push(j / ringCount, t * 1.5);
    }
  }

  for (let i = 0; i < segs; i++) {
    const row0 = i * ringCount;
    const row1 = (i + 1) * ringCount;
    for (let j = 0; j < ringCount; j++) {
      const nextJ = (j + 1) % ringCount;
      const a = row0 + j;
      const b = row1 + j;
      const c = row1 + nextJ;
      const d = row0 + nextJ;
      indices.push(a, b, d, b, c, d);
    }
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geo.setIndex(indices);
  geo.computeVertexNormals();
  ensureUv1(geo);
  return geo;
}

