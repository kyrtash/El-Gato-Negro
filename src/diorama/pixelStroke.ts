import * as THREE from 'three';
import { createStrokedToon } from './strokedToon';

export function createPixelStroke(
  renderer: THREE.WebGLRenderer,
  { width = 420, height = 240, ...options }: { width?: number; height?: number; ink?: number; thickness?: number } = {}
) {
  const look = createStrokedToon(renderer, { ...options, dpr: 1, maxDpr: 1 });
  const target = new THREE.WebGLRenderTarget(1, 1, {
    minFilter: THREE.NearestFilter,
    magFilter: THREE.NearestFilter,
    depthBuffer: true,
    stencilBuffer: false,
  });
  target.texture.generateMipmaps = false;

  const material = new THREE.MeshBasicMaterial({
    map: target.texture,
    depthTest: false,
    depthWrite: false,
    transparent: true,
  });
  const geometry = new THREE.PlaneGeometry(2, 2);
  const screen = new THREE.Scene();
  screen.add(new THREE.Mesh(geometry, material));
  const camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);

  function setSize(w: number, h: number) {
    const iw = Math.max(2, Math.round(w));
    const ih = Math.max(2, Math.round(h));
    target.setSize(iw, ih);
  }
  setSize(width, height);

  return {
    ...look,
    preset: 'pixel-stroke' as const,
    target,
    setSize,
    render(scene: THREE.Scene, viewCamera: THREE.Camera) {
      const previous = renderer.getRenderTarget();
      try {
        renderer.setRenderTarget(target);
        renderer.setClearColor(0x000000, 0);
        renderer.clear(true, true, true);
        look.render(scene, viewCamera);
        renderer.setRenderTarget(previous);
        renderer.clear(true, true, true);
        renderer.render(screen, camera);
      } finally {
        renderer.setRenderTarget(previous);
      }
    },
    dispose() {
      target.dispose();
      material.dispose();
      geometry.dispose();
      look.dispose();
    },
  };
}
