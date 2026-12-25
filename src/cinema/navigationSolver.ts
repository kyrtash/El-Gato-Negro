/**
 * Recast-inspired 2D walkable NavGrid + A* pathfinder + line-of-sight string-pulling
 * over room/exterior obstacles so actors and creatures never clip through furniture,
 * walls, barrels, trunks, or hearths.
 */

import type { SetId } from '../studio/productionData';

export interface ObstacleAabb {
  id: string;
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export interface NavBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

export const DEFAULT_SET_BOUNDS: NavBounds = {
  minX: -4.05,
  maxX: 4.05,
  minZ: -2.85,
  maxZ: 2.9,
};

export const SET_OBSTACLES: Record<SetId, ObstacleAabb[]> = {
  cell: [
    { id: 'desk', minX: -0.62, maxX: 0.32, minZ: -1.15, maxZ: 0.45 },
    { id: 'cot', minX: 1.38, maxX: 3.32, minZ: -2.45, maxZ: -1.45 },
    { id: 'cell_chair', minX: -1.24, maxX: -0.6, minZ: -0.68, maxZ: -0.02 },
  ],
  parlor: [
    { id: 'bookcase', minX: -4.18, maxX: -3.62, minZ: -1.12, maxZ: 0.42 },
    { id: 'armchair', minX: -2.22, maxX: -1.12, minZ: -1.72, maxZ: -0.68 },
    { id: 'hearth', minX: 0.38, maxX: 2.62, minZ: -2.98, maxZ: -2.02 },
    { id: 'clock', minX: 3.1, maxX: 3.82, minZ: -2.75, maxZ: -2.15 },
    { id: 'side_table', minX: 2.38, maxX: 3.32, minZ: -1.82, maxZ: -0.88 },
  ],
  garden: [
    { id: 'house_corner', minX: -4.4, maxX: -2.78, minZ: -3.05, maxZ: -1.55 },
    { id: 'oak_trunk', minX: 1.15, maxX: 2.15, minZ: -0.95, maxZ: -0.05 },
    { id: 'stone_bench', minX: -3.22, maxX: -1.88, minZ: -1.55, maxZ: -0.78 },
  ],
  fire: [
    { id: 'plaster_wall', minX: -2.18, maxX: 2.18, minZ: -1.85, maxZ: -1.52 },
    { id: 'canopy_bed', minX: -1.58, maxX: 0.38, minZ: -1.78, maxZ: 0.42 },
    { id: 'dresser', minX: 1.48, maxX: 2.82, minZ: -2.6, maxZ: -1.9 },
  ],
  ruins: [
    { id: 'plaster_wall', minX: -2.05, maxX: 2.05, minZ: -1.38, maxZ: -1.04 },
    { id: 'chimney_ruin', minX: -3.95, maxX: -2.6, minZ: -3.02, maxZ: -2.0 },
    { id: 'charred_bed', minX: -3.25, maxX: -1.65, minZ: -2.75, maxZ: -1.05 },
  ],
  tavern: [
    { id: 'bar_counter', minX: -0.1, maxX: 3.3, minZ: -2.4, maxZ: -1.42 },
    { id: 'barrel_main', minX: -1.08, maxX: -0.02, minZ: -1.08, maxZ: -0.02 },
    { id: 'barrel_west', minX: -2.28, maxX: -1.22, minZ: -1.38, maxZ: -0.32 },
    { id: 'table_west', minX: -3.52, maxX: -2.38, minZ: 0.48, maxZ: 1.62 },
    { id: 'table_east', minX: 2.08, maxX: 3.22, minZ: 0.58, maxZ: 1.72 },
  ],
  cellar: [
    { id: 'chimney_tomb', minX: -2.08, maxX: 0.08, minZ: -2.18, maxZ: -1.35 },
    { id: 'workbench', minX: -3.42, maxX: -2.48, minZ: 0.08, maxZ: 1.62 },
    { id: 'stairs', minX: 0.52, maxX: 3.65, minZ: -0.92, maxZ: 0.52 },
    { id: 'crate', minX: 2.28, maxX: 3.22, minZ: 1.08, maxZ: 2.02 },
    { id: 'cask', minX: 1.42, maxX: 2.28, minZ: 1.42, maxZ: 2.28 },
  ],
};

function pointBlocked(
  x: number,
  z: number,
  obstacles: readonly ObstacleAabb[],
  radius: number
): boolean {
  for (const ob of obstacles) {
    if (
      x >= ob.minX - radius &&
      x <= ob.maxX + radius &&
      z >= ob.minZ - radius &&
      z <= ob.maxZ + radius
    ) {
      return true;
    }
  }
  return false;
}

function segmentClear(
  ax: number,
  az: number,
  bx: number,
  bz: number,
  obstacles: readonly ObstacleAabb[],
  radius: number
): boolean {
  const dist = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(4, Math.ceil(dist / 0.14));
  for (let i = 1; i < steps; i++) {
    const u = i / steps;
    if (pointBlocked(ax + (bx - ax) * u, az + (bz - az) * u, obstacles, radius)) {
      return false;
    }
  }
  return true;
}

export function clampActorOutsideObstacles(
  x: number,
  z: number,
  obstacles: readonly ObstacleAabb[],
  agentRadius = 0.24,
  bounds: NavBounds = DEFAULT_SET_BOUNDS
): [number, number] {
  let px = Math.max(bounds.minX + agentRadius, Math.min(bounds.maxX - agentRadius, x));
  let pz = Math.max(bounds.minZ + agentRadius, Math.min(bounds.maxZ - agentRadius, z));

  for (let pass = 0; pass < 3; pass++) {
    let moved = false;
    for (const ob of obstacles) {
      const ex0 = ob.minX - agentRadius;
      const ex1 = ob.maxX + agentRadius;
      const ez0 = ob.minZ - agentRadius;
      const ez1 = ob.maxZ + agentRadius;
      if (px > ex0 && px < ex1 && pz > ez0 && pz < ez1) {
        const dl = Math.abs(px - ex0);
        const dr = Math.abs(ex1 - px);
        const dt = Math.abs(pz - ez0);
        const db = Math.abs(ez1 - pz);
        const minD = Math.min(dl, dr, dt, db);
        if (minD === dl) px = ex0 - 0.01;
        else if (minD === dr) px = ex1 + 0.01;
        else if (minD === dt) pz = ez0 - 0.01;
        else pz = ez1 + 0.01;
        moved = true;
      }
    }
    if (!moved) break;
  }

  return [
    Math.max(bounds.minX, Math.min(bounds.maxX, px)),
    Math.max(bounds.minZ, Math.min(bounds.maxZ, pz)),
  ];
}

export function planObstacleFreePath(
  startXZ: [number, number],
  goalXZ: [number, number],
  obstacles: readonly ObstacleAabb[],
  bounds: NavBounds = DEFAULT_SET_BOUNDS,
  agentRadius = 0.24,
  cellSize = 0.25
): [number, number][] {
  const safeStart = clampActorOutsideObstacles(startXZ[0], startXZ[1], obstacles, agentRadius, bounds);
  const safeGoal = clampActorOutsideObstacles(goalXZ[0], goalXZ[1], obstacles, agentRadius, bounds);

  if (segmentClear(safeStart[0], safeStart[1], safeGoal[0], safeGoal[1], obstacles, agentRadius)) {
    return [safeStart, safeGoal];
  }

  const cols = Math.max(4, Math.ceil((bounds.maxX - bounds.minX) / cellSize) + 1);
  const rows = Math.max(4, Math.ceil((bounds.maxZ - bounds.minZ) / cellSize) + 1);
  const total = cols * rows;

  const toCell = (x: number, z: number): [number, number] => [
    Math.max(0, Math.min(cols - 1, Math.round((x - bounds.minX) / cellSize))),
    Math.max(0, Math.min(rows - 1, Math.round((z - bounds.minZ) / cellSize))),
  ];
  const toWorld = (cx: number, cz: number): [number, number] => [
    bounds.minX + cx * cellSize,
    bounds.minZ + cz * cellSize,
  ];

  const [sx, sz] = toCell(safeStart[0], safeStart[1]);
  const [gx, gz] = toCell(safeGoal[0], safeGoal[1]);

  const walkable = new Uint8Array(total);
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const [wx, wz] = toWorld(c, r);
      walkable[r * cols + c] = pointBlocked(wx, wz, obstacles, agentRadius) ? 0 : 1;
    }
  }
  walkable[sz * cols + sx] = 1;
  walkable[gz * cols + gx] = 1;

  const gScore = new Float32Array(total).fill(Infinity);
  const fScore = new Float32Array(total).fill(Infinity);
  const cameFrom = new Int32Array(total).fill(-1);
  const closed = new Uint8Array(total);

  const startIdx = sz * cols + sx;
  const goalIdx = gz * cols + gx;
  gScore[startIdx] = 0;
  fScore[startIdx] = Math.hypot(gx - sx, gz - sz);

  const open: number[] = [startIdx];
  const dirs = [
    [-1, 0, 1],
    [1, 0, 1],
    [0, -1, 1],
    [0, 1, 1],
    [-1, -1, 1.414],
    [1, -1, 1.414],
    [-1, 1, 1.414],
    [1, 1, 1.414],
  ];

  let found = false;
  while (open.length > 0) {
    let bestPos = 0;
    let bestF = fScore[open[0]];
    for (let i = 1; i < open.length; i++) {
      const f = fScore[open[i]];
      if (f < bestF) {
        bestF = f;
        bestPos = i;
      }
    }
    const current = open.splice(bestPos, 1)[0];
    if (current === goalIdx) {
      found = true;
      break;
    }
    closed[current] = 1;

    const cc = current % cols;
    const cr = Math.floor(current / cols);
    for (const [dc, dr, stepCost] of dirs) {
      const nc = cc + dc;
      const nr = cr + dr;
      if (nc < 0 || nc >= cols || nr < 0 || nr >= rows) continue;
      const nIdx = nr * cols + nc;
      if (closed[nIdx] || !walkable[nIdx]) continue;
      // Avoid corner-cutting through diagonal obstacle edge
      if (dc !== 0 && dr !== 0) {
        if (!walkable[cr * cols + nc] || !walkable[nr * cols + cc]) continue;
      }
      const tentative = gScore[current] + stepCost;
      if (tentative < gScore[nIdx]) {
        cameFrom[nIdx] = current;
        gScore[nIdx] = tentative;
        fScore[nIdx] = tentative + Math.hypot(gx - nc, gz - nr);
        if (!open.includes(nIdx)) open.push(nIdx);
      }
    }
  }

  if (!found) {
    return [safeStart, safeGoal];
  }

  const rawPoints: [number, number][] = [];
  let trace = goalIdx;
  while (trace !== -1) {
    const tc = trace % cols;
    const tr = Math.floor(trace / cols);
    rawPoints.push(toWorld(tc, tr));
    trace = cameFrom[trace];
  }
  rawPoints.reverse();
  rawPoints[0] = safeStart;
  rawPoints[rawPoints.length - 1] = safeGoal;

  // String-pulling greedy line-of-sight smoothing
  const smoothed: [number, number][] = [rawPoints[0]];
  let anchor = 0;
  while (anchor < rawPoints.length - 1) {
    let furthest = anchor + 1;
    for (let j = rawPoints.length - 1; j > anchor + 1; j--) {
      if (
        segmentClear(
          rawPoints[anchor][0],
          rawPoints[anchor][1],
          rawPoints[j][0],
          rawPoints[j][1],
          obstacles,
          agentRadius
        )
      ) {
        furthest = j;
        break;
      }
    }
    smoothed.push(rawPoints[furthest]);
    anchor = furthest;
  }

  return smoothed;
}

export function samplePathPosition(
  waypoints: readonly [number, number][],
  uRaw: number
): { x: number; z: number; yaw: number } {
  if (waypoints.length === 0) return { x: 0, z: 0, yaw: 0 };
  if (waypoints.length === 1) return { x: waypoints[0][0], z: waypoints[0][1], yaw: 0 };

  const u = Math.max(0, Math.min(1, uRaw));
  const segLens: number[] = [];
  let totalLen = 0;
  for (let i = 0; i < waypoints.length - 1; i++) {
    const d = Math.hypot(waypoints[i + 1][0] - waypoints[i][0], waypoints[i + 1][1] - waypoints[i][1]);
    segLens.push(d);
    totalLen += d;
  }
  if (totalLen < 1e-5) return { x: waypoints[0][0], z: waypoints[0][1], yaw: 0 };

  let targetDist = u * totalLen;
  for (let i = 0; i < segLens.length; i++) {
    const len = segLens[i];
    if (targetDist <= len || i === segLens.length - 1) {
      const localU = len > 1e-5 ? Math.max(0, Math.min(1, targetDist / len)) : 0;
      const dx = waypoints[i + 1][0] - waypoints[i][0];
      const dz = waypoints[i + 1][1] - waypoints[i][1];
      return {
        x: waypoints[i][0] + dx * localU,
        z: waypoints[i][1] + dz * localU,
        yaw: Math.atan2(dx, dz),
      };
    }
    targetDist -= len;
  }
  const last = waypoints[waypoints.length - 1];
  const prev = waypoints[waypoints.length - 2];
  return { x: last[0], z: last[1], yaw: Math.atan2(last[0] - prev[0], last[1] - prev[1]) };
}
