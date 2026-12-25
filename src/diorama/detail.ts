import * as THREE from 'three';

export interface DetailOpts {
  rotation?: [number, number, number];
  scale?: [number, number, number];
  castShadow?: boolean;
  receiveShadow?: boolean;
  segments?: number;
}

export function mesh(
  parent: THREE.Object3D,
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  x: number,
  y: number,
  z: number,
  opts: DetailOpts = {}
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  m.position.set(x, y, z);
  if (opts.rotation) m.rotation.set(...opts.rotation);
  if (opts.scale) m.scale.set(...opts.scale);
  m.castShadow = opts.castShadow ?? true;
  m.receiveShadow = opts.receiveShadow ?? true;
  parent.add(m);
  return m;
}

export function seg(
  parent: THREE.Object3D,
  a: THREE.Vector3,
  b: THREE.Vector3,
  r0: number,
  r1: number,
  mat: THREE.Material,
  opts: DetailOpts = {}
): THREE.Mesh {
  const dir = new THREE.Vector3().subVectors(b, a);
  const len = Math.max(0.001, dir.length());
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  const m = mesh(
    parent,
    new THREE.CylinderGeometry(r1, r0, len, opts.segments ?? 6),
    mat,
    mid.x,
    mid.y,
    mid.z,
    opts
  );
  m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir.normalize());
  return m;
}

export function band(
  parent: THREE.Object3D,
  radius: number,
  tube: number,
  mat: THREE.Material,
  y: number,
  opts: DetailOpts = {}
): THREE.Mesh {
  return mesh(
    parent,
    new THREE.TorusGeometry(radius, tube, 5, opts.segments ?? 14),
    mat,
    0,
    y,
    0,
    { rotation: [Math.PI / 2, 0, 0], ...opts }
  );
}

export function rivets(
  parent: THREE.Object3D,
  mat: THREE.Material,
  count: number,
  radius: number,
  y: number,
  size = 0.025,
  opts: DetailOpts = {}
): THREE.Group {
  const g = new THREE.Group();
  g.position.y = y;
  parent.add(g);
  const geo = new THREE.SphereGeometry(size, 5, 4);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2;
    mesh(g, geo, mat, Math.sin(a) * radius, 0, Math.cos(a) * radius, {
      castShadow: false,
      ...opts,
    });
  }
  return g;
}
