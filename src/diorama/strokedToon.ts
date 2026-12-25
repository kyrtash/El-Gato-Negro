import * as THREE from 'three';
import { OutlineEffect } from 'three/addons/effects/OutlineEffect.js';

export const STROKED_TOON_DEFAULTS = Object.freeze({
  bands: Object.freeze([68, 122, 184, 246]),
  ink: 0x221d1a,
  thickness: 0.0032,
  maxDpr: 2,
});

export function makeToonRamp(bands: readonly number[] = STROKED_TOON_DEFAULTS.bands): THREE.DataTexture {
  if (bands.length !== 4 || !bands.every((v) => Number.isInteger(v) && v >= 0 && v <= 255)) {
    throw new Error('stroked-toon requires four byte-valued shade steps');
  }
  const ramp = new THREE.DataTexture(new Uint8Array(bands), 4, 1, THREE.RedFormat);
  ramp.minFilter = ramp.magFilter = THREE.NearestFilter;
  ramp.generateMipmaps = false;
  ramp.needsUpdate = true;
  return ramp;
}

export function setToonOutline(material: THREE.Material, enabled = true, thickness = 0.0032): THREE.Material {
  material.userData.outlineParameters = { visible: enabled, thickness };
  return material;
}

export interface StrokedToonLook {
  preset: 'stroked-toon' | 'pixel-stroke';
  effect: OutlineEffect;
  ramp: THREE.DataTexture;
  toon: (color: THREE.ColorRepresentation, opts?: { outline?: boolean; stroke?: number } & THREE.MeshToonMaterialParameters) => THREE.MeshToonMaterial;
  flat: (color: THREE.ColorRepresentation, opts?: THREE.MeshBasicMaterialParameters) => THREE.MeshBasicMaterial;
  render: (scene: THREE.Scene, camera: THREE.Camera) => void;
  dispose: () => void;
}

export function createStrokedToon(
  renderer: THREE.WebGLRenderer,
  {
    bands = STROKED_TOON_DEFAULTS.bands,
    ink = STROKED_TOON_DEFAULTS.ink,
    thickness = STROKED_TOON_DEFAULTS.thickness,
    maxDpr = STROKED_TOON_DEFAULTS.maxDpr,
    dpr = globalThis.devicePixelRatio || 1,
  }: {
    bands?: readonly number[];
    ink?: number;
    thickness?: number;
    maxDpr?: number;
    dpr?: number;
  } = {}
): StrokedToonLook {
  const ramp = makeToonRamp(bands);
  renderer.setPixelRatio(Math.min(Math.max(dpr, 1), maxDpr));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.NoToneMapping;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.setClearColor(0x000000, 0);

  const inkColor = new THREE.Color(ink);
  const effect = new OutlineEffect(renderer, {
    defaultThickness: thickness,
    defaultColor: inkColor.toArray(),
    defaultAlpha: 1,
    defaultKeepAlive: true,
  });

  const ownedMaterials = new Set<THREE.Material>();

  function toon(
    color: THREE.ColorRepresentation,
    { outline = true, stroke = thickness, ...options }: { outline?: boolean; stroke?: number } & THREE.MeshToonMaterialParameters = {}
  ) {
    const material = new THREE.MeshToonMaterial({ color, gradientMap: ramp, ...options });
    setToonOutline(material, outline, stroke);
    ownedMaterials.add(material);
    return material;
  }

  function flat(color: THREE.ColorRepresentation, options: THREE.MeshBasicMaterialParameters = {}) {
    const material = new THREE.MeshBasicMaterial({ color, ...options });
    setToonOutline(material, false);
    ownedMaterials.add(material);
    return material;
  }

  return {
    preset: 'stroked-toon',
    effect,
    ramp,
    toon,
    flat,
    render(scene: THREE.Scene, camera: THREE.Camera) {
      effect.render(scene, camera);
    },
    dispose() {
      for (const material of ownedMaterials) material.dispose();
      ownedMaterials.clear();
      ramp.dispose();
    },
  };
}
