import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export interface DioramaOrbitOptions {
  target?: THREE.Vector3;
  minDistance?: number;
  maxDistance?: number;
  minPolarAngle?: number;
  maxPolarAngle?: number;
  clickSlop?: number;
  onSelect?: (e: PointerEvent) => void;
  onChange?: () => void;
  onUserInteract?: () => void;
}

export function createDioramaOrbit(
  camera: THREE.PerspectiveCamera,
  canvas: HTMLElement,
  {
    target,
    minDistance = 2.5,
    maxDistance = 36,
    minPolarAngle = 0.08,
    maxPolarAngle = Math.PI * 0.49,
    clickSlop = 5,
    onSelect = () => {},
    onChange = () => {},
    onUserInteract = () => {},
  }: DioramaOrbitOptions = {}
) {
  const controls = new OrbitControls(camera, canvas);
  if (target) controls.target.copy(target);
  controls.enablePan = false;
  controls.autoRotate = false;
  controls.enableDamping = false;
  controls.minDistance = minDistance;
  controls.maxDistance = maxDistance;
  controls.minPolarAngle = minPolarAngle;
  controls.maxPolarAngle = maxPolarAngle;
  controls.update();

  const heroPosition = camera.position.clone();
  const heroTarget = controls.target.clone();
  let heroZoom = camera.zoom;

  const pointers = new Map<number, { x: number; y: number; moved: boolean }>();
  let gesture = false;

  function setHeroPose(pos: THREE.Vector3, tgt: THREE.Vector3, zoom = 1) {
    heroPosition.copy(pos);
    heroTarget.copy(tgt);
    heroZoom = zoom;
  }

  function down(e: PointerEvent) {
    pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: false });
    if (pointers.size > 1) {
      gesture = true;
      for (const p of pointers.values()) p.moved = true;
    }
  }

  function move(e: PointerEvent) {
    const p = pointers.get(e.pointerId);
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > clickSlop) {
      p.moved = true;
      onUserInteract();
    }
  }

  function up(e: PointerEvent) {
    const p = pointers.get(e.pointerId);
    pointers.delete(e.pointerId);
    if (p && Math.hypot(e.clientX - p.x, e.clientY - p.y) > clickSlop) p.moved = true;
    if (p && !p.moved && !gesture && (e.button === 0 || e.pointerType === 'touch')) onSelect(e);
    if (!pointers.size) gesture = false;
  }

  function cancel(e: PointerEvent) {
    pointers.delete(e.pointerId);
    if (!pointers.size) gesture = false;
  }

  function reset() {
    pointers.clear();
    gesture = false;
    camera.position.copy(heroPosition);
    camera.zoom = heroZoom;
    controls.target.copy(heroTarget);
    camera.updateProjectionMatrix();
    controls.update();
    onChange();
  }

  function key(e: KeyboardEvent) {
    if (e.target !== canvas) return;
    if (e.key.toLowerCase() === 'r') {
      e.preventDefault();
      reset();
      return;
    }
    const delta: [number, number] | undefined = {
      ArrowLeft: [-0.12, 0] as [number, number],
      ArrowRight: [0.12, 0] as [number, number],
      ArrowUp: [0, -0.12] as [number, number],
      ArrowDown: [0, 0.12] as [number, number],
    }[e.key];
    if (!delta) return;
    e.preventDefault();
    onUserInteract();
    const offset = camera.position.clone().sub(controls.target);
    const r = offset.length();
    const theta = Math.atan2(offset.x, offset.z) + delta[0];
    const phi = Math.max(minPolarAngle, Math.min(maxPolarAngle, Math.acos(offset.y / r) + delta[1]));
    offset.set(r * Math.sin(phi) * Math.sin(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.cos(theta));
    camera.position.copy(controls.target).add(offset);
    controls.update();
    onChange();
  }

  const oldTabIndex = canvas.getAttribute('tabindex');
  if (oldTabIndex === null) canvas.tabIndex = 0;

  canvas.addEventListener('pointerdown', down, true);
  canvas.addEventListener('pointermove', move, true);
  canvas.addEventListener('pointerup', up, true);
  canvas.addEventListener('pointercancel', cancel, true);
  canvas.addEventListener('keydown', key, true);
  controls.addEventListener('change', onChange);

  return {
    controls,
    reset,
    setHeroPose,
    heroPosition,
    heroTarget,
    dispose() {
      canvas.removeEventListener('pointerdown', down, true);
      canvas.removeEventListener('pointermove', move, true);
      canvas.removeEventListener('pointerup', up, true);
      canvas.removeEventListener('pointercancel', cancel, true);
      canvas.removeEventListener('keydown', key, true);
      controls.removeEventListener('change', onChange);
      controls.dispose();
      pointers.clear();
      if (oldTabIndex === null) canvas.removeAttribute('tabindex');
    },
  };
}
