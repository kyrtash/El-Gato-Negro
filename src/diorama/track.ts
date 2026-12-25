import * as THREE from 'three';
import { clamp, lerp } from './geometry';

export class Track {
  pts: Array<THREE.Vector3 & { dist: number }>;
  length: number;

  constructor(points: [number, number, number?][], groundFn: (x: number, z: number) => number = () => 0, lane = 0) {
    const ctrl = points.map(([x, z, w = 1], i) => {
      const prev = points[Math.max(0, i - 1)];
      const next = points[Math.min(points.length - 1, i + 1)];
      let dx = next[0] - prev[0];
      let dz = next[1] - prev[1];
      const len = Math.hypot(dx, dz) || 1;
      dx /= len;
      dz /= len;
      return new THREE.Vector3(x + dz * lane * w, 0, z - dx * lane * w);
    });

    const curve = new THREE.CatmullRomCurve3(ctrl, false, 'catmullrom', 0.28);
    const N = 160;
    this.pts = [];
    let total = 0;
    for (let i = 0; i <= N; i++) {
      const p = curve.getPoint(i / N);
      if (i > 0) total += Math.hypot(p.x - this.pts[i - 1].x, p.z - this.pts[i - 1].z);
      const pt = new THREE.Vector3(p.x, groundFn(p.x, p.z), p.z) as THREE.Vector3 & { dist: number };
      pt.dist = total;
      this.pts.push(pt);
    }

    for (let pass = 0; pass < 3; pass++) {
      const ys = this.pts.map((p) => p.y);
      for (let i = 1; i < this.pts.length - 1; i++) {
        this.pts[i].y = (ys[i - 1] + ys[i] * 2 + ys[i + 1]) / 4;
      }
    }
    this.length = total;
  }

  at(d: number): { pos: THREE.Vector3; yaw: number } {
    const dd = clamp(d, 0, this.length);
    let i = 1;
    while (i < this.pts.length - 1 && this.pts[i].dist < dd) i++;
    const a = this.pts[i - 1];
    const b = this.pts[i];
    const span = b.dist - a.dist || 1;
    const u = clamp((dd - a.dist) / span, 0, 1);
    const pos = new THREE.Vector3(lerp(a.x, b.x, u), lerp(a.y, b.y, u), lerp(a.z, b.z, u));
    const yaw = Math.atan2(b.x - a.x, b.z - a.z);
    return { pos, yaw };
  }
}
