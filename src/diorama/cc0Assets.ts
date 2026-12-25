import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { LookPreset } from '../studio/productionData';

export type Cc0ModelId =
  | 'Lantern_01'
  | 'fancy_picture_frame_01'
  | 'mantel_clock_01'
  | 'fern_02'
  | 'WoodenChair_01';

export type ScultaHeroModelId =
  | 'Barrel_01'
  | 'Hero_Axe'
  | 'Hero_PocketKnife'
  | 'Hero_GinBottle'
  | 'Hero_GrandfatherClock'
  | 'Hero_WritingDesk'
  | 'Hero_IronShackles';

export type AssetModelId = Cc0ModelId | ScultaHeroModelId;

export interface Cc0AssetMeta {
  id: Cc0ModelId;
  label: string;
  gltfUrl: string;
  sourceUrl: string;
  license: 'CC0';
}

export const CC0_ASSET_CATALOG: Record<Cc0ModelId, Cc0AssetMeta> = {
  Lantern_01: {
    id: 'Lantern_01',
    label: 'Farol antiguo de latón y vidrio (Poly Haven CC0)',
    gltfUrl: '/assets/cc0/Lantern_01/Lantern_01_1k.gltf',
    sourceUrl: 'https://polyhaven.com/a/Lantern_01',
    license: 'CC0',
  },
  fancy_picture_frame_01: {
    id: 'fancy_picture_frame_01',
    label: 'Marco dorado ornamental victoriano (Poly Haven CC0)',
    gltfUrl: '/assets/cc0/fancy_picture_frame_01/fancy_picture_frame_01_1k.gltf',
    sourceUrl: 'https://polyhaven.com/a/fancy_picture_frame_01',
    license: 'CC0',
  },
  mantel_clock_01: {
    id: 'mantel_clock_01',
    label: 'Reloj antiguo de repisa (Poly Haven CC0)',
    gltfUrl: '/assets/cc0/mantel_clock_01/mantel_clock_01_1k.gltf',
    sourceUrl: 'https://polyhaven.com/a/mantel_clock_01',
    license: 'CC0',
  },
  fern_02: {
    id: 'fern_02',
    label: 'Helecho natural nocturno (Poly Haven CC0)',
    gltfUrl: '/assets/cc0/fern_02/fern_02_1k.gltf',
    sourceUrl: 'https://polyhaven.com/a/fern_02',
    license: 'CC0',
  },
  WoodenChair_01: {
    id: 'WoodenChair_01',
    label: 'Silla victoriana tallada en madera (Poly Haven CC0)',
    gltfUrl: '/assets/cc0/WoodenChair_01/WoodenChair_01_1k.gltf',
    sourceUrl: 'https://polyhaven.com/a/WoodenChair_01',
    license: 'CC0',
  },
};

export const SCULTA_GLB_URLS: Record<AssetModelId, string> = {
  Lantern_01: '/assets/sculta/Lantern_01.glb',
  fancy_picture_frame_01: '/assets/sculta/fancy_picture_frame_01.glb',
  mantel_clock_01: '/assets/sculta/mantel_clock_01.glb',
  fern_02: '/assets/sculta/fern_02.glb',
  WoodenChair_01: '/assets/sculta/WoodenChair_01.glb',
  Barrel_01: '/assets/sculta/Barrel_01.glb',
  Hero_Axe: '/assets/sculta/Hero_Axe.glb',
  Hero_PocketKnife: '/assets/sculta/Hero_PocketKnife.glb',
  Hero_GinBottle: '/assets/sculta/Hero_GinBottle.glb',
  Hero_GrandfatherClock: '/assets/sculta/Hero_GrandfatherClock.glb',
  Hero_WritingDesk: '/assets/sculta/Hero_WritingDesk.glb',
  Hero_IronShackles: '/assets/sculta/Hero_IronShackles.glb',
};

const templateCache = new Map<AssetModelId, THREE.Group>();
const inflightCache = new Map<AssetModelId, Promise<THREE.Group | null>>();
let sharedLoader: GLTFLoader | null = null;

function getLoader(): GLTFLoader {
  if (!sharedLoader) {
    sharedLoader = new GLTFLoader();
  }
  return sharedLoader;
}

function normalizeUnitModel(raw: THREE.Object3D): THREE.Group {
  const wrapper = new THREE.Group();
  wrapper.add(raw);
  wrapper.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(wrapper);
  const size = new THREE.Vector3();
  const center = new THREE.Vector3();
  box.getSize(size);
  box.getCenter(center);

  const height = Math.max(0.01, size.y);
  const scale = 1 / height;

  raw.position.x -= center.x;
  raw.position.z -= center.z;
  raw.position.y -= box.min.y;

  const normalized = new THREE.Group();
  normalized.add(wrapper);
  wrapper.scale.setScalar(scale);
  return normalized;
}

export function getCachedCc0Model(id: AssetModelId): THREE.Group | null {
  const cached = templateCache.get(id);
  return cached ? cached.clone(true) : null;
}

export function loadCc0Model(id: AssetModelId): Promise<THREE.Group | null> {
  if (typeof window === 'undefined' || typeof fetch === 'undefined') {
    return Promise.resolve(null);
  }
  const existing = templateCache.get(id);
  if (existing) {
    return Promise.resolve(existing.clone(true));
  }
  const pending = inflightCache.get(id);
  if (pending) {
    return pending.then((tpl) => (tpl ? tpl.clone(true) : null));
  }

  const primaryUrl = SCULTA_GLB_URLS[id];
  const fallbackUrl = (CC0_ASSET_CATALOG as Partial<Record<AssetModelId, Cc0AssetMeta>>)[id]?.gltfUrl;
  const loader = getLoader();

  const tryLoad = (url: string): Promise<THREE.Group | null> =>
    new Promise((resolve) => {
      loader.load(
        url,
        (gltf) => {
          const normalized = normalizeUnitModel(gltf.scene);
          templateCache.set(id, normalized);
          resolve(normalized);
        },
        undefined,
        () => resolve(null)
      );
    });

  const promise = tryLoad(primaryUrl).then((res) => {
    if (res) {
      inflightCache.delete(id);
      return res;
    }
    if (fallbackUrl && fallbackUrl !== primaryUrl) {
      return tryLoad(fallbackUrl).finally(() => inflightCache.delete(id));
    }
    inflightCache.delete(id);
    return null;
  });

  inflightCache.set(id, promise);
  return promise.then((tpl) => (tpl ? tpl.clone(true) : null));
}

export function preloadAllCc0Assets(): Promise<void> {
  const ids = Object.keys(SCULTA_GLB_URLS) as AssetModelId[];
  return Promise.all(ids.map((id) => loadCc0Model(id))).then(() => undefined);
}

export interface Cc0MountOptions {
  targetHeight: number;
  position?: [number, number, number];
  rotation?: [number, number, number];
  scaleMul?: [number, number, number];
  castShadow?: boolean;
  receiveShadow?: boolean;
  emissiveTint?: number;
  emissiveIntensity?: number;
  isSoftwareGl?: boolean;
  maxAnisotropy?: number;
  lookPreset?: LookPreset;
  replaceChildren?: THREE.Object3D[];
  onAttached?: () => void;
}

function configureCc0Instance(root: THREE.Object3D, id: AssetModelId, opts: Cc0MountOptions) {
  root.userData.cc0Asset = id;
  const sMul = opts.scaleMul ?? [1, 1, 1];
  root.scale.set(
    opts.targetHeight * sMul[0],
    opts.targetHeight * sMul[1],
    opts.targetHeight * sMul[2]
  );
  if (opts.position) root.position.set(...opts.position);
  if (opts.rotation) root.rotation.set(...opts.rotation);

  const aniso = Math.max(1, opts.maxAnisotropy ?? 4);

  root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = opts.castShadow ?? true;
    mesh.receiveShadow = opts.receiveShadow ?? true;
    mesh.userData.cc0Asset = id;

    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const clonedMats = mats.map((m) => {
      if (!m) return m;
      const cloned = m.clone();
      const std = cloned as THREE.MeshPhysicalMaterial;
      if (std.isMeshStandardMaterial) {
        if (std.map) {
          std.map.colorSpace = THREE.SRGBColorSpace;
          std.map.anisotropy = aniso;
        }
        if (std.normalMap) {
          std.normalMap.colorSpace = THREE.NoColorSpace;
          std.normalMap.anisotropy = aniso;
        }
        if (std.roughnessMap) {
          std.roughnessMap.colorSpace = THREE.NoColorSpace;
          std.roughnessMap.anisotropy = aniso;
        }
        if (std.aoMap) {
          std.aoMap.colorSpace = THREE.NoColorSpace;
        }
        std.envMapIntensity = 1.05;
        if (opts.isSoftwareGl && std.transmission && std.transmission > 0.25) {
          std.transmission = 0;
          std.transparent = true;
          std.opacity = 0.34;
          std.clearcoat = 0.9;
        }
        if (opts.emissiveTint !== undefined && (std.transparent || (std.transmission ?? 0) > 0.1)) {
          std.emissive = new THREE.Color(opts.emissiveTint);
          std.emissiveIntensity = opts.emissiveIntensity ?? 0.65;
        }
        if (opts.lookPreset === 'pixel' || opts.lookPreset === 'pixel-stroke') {
          if (std.map) {
            std.map.minFilter = THREE.NearestFilter;
            std.map.magFilter = THREE.NearestFilter;
            std.map.needsUpdate = true;
          }
        }
      }
      return cloned;
    });
    mesh.material = Array.isArray(mesh.material) ? clonedMats : clonedMats[0];
  });
}

export function attachCc0Model(
  parent: THREE.Object3D,
  id: AssetModelId,
  opts: Cc0MountOptions
): void {
  const apply = (inst: THREE.Group) => {
    if (parent.userData.disposed) return;
    if (opts.replaceChildren) {
      for (const ch of opts.replaceChildren) {
        ch.visible = false;
      }
    }
    configureCc0Instance(inst, id, opts);
    parent.add(inst);
    opts.onAttached?.();
  };

  const syncClone = getCachedCc0Model(id);
  if (syncClone) {
    apply(syncClone);
    return;
  }

  void loadCc0Model(id).then((loaded) => {
    if (!loaded || parent.userData.disposed) return;
    apply(loaded);
  });
}
