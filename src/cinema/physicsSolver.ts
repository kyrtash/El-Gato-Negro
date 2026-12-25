/**
 * Deterministic closed-form f(t) rigid-body & damped-oscillator physics solver
 * (inspired by Jolt physics dynamics while preserving stateless f(t) random-access
 * timeline scrubbing and export determinism).
 */

export interface FallingBodySpec {
  startPos: [number, number, number];
  restPos: [number, number, number];
  initialVelocity?: [number, number, number];
  restRotation?: [number, number, number];
  spinRate?: [number, number, number];
  floorY?: number;
  gravity?: number;
  restitution?: number;
  friction?: number;
  delaySec?: number;
}

export interface FallingBodyState {
  x: number;
  y: number;
  z: number;
  rx: number;
  ry: number;
  rz: number;
  speed: number;
  settled: boolean;
  impactStrength: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

/**
 * Evaluates a rigid body launched/released at collapseT + delaySec with multi-bounce
 * vertical restitution, lateral friction decay, angular tumble, and smooth convergence
 * onto [restPos, restRotation] at impact settle.
 */
export function evaluateFallingBody(
  elapsedSinceTrigger: number,
  spec: FallingBodySpec
): FallingBodyState {
  const delay = spec.delaySec ?? 0;
  const dt = elapsedSinceTrigger - delay;
  const g = spec.gravity ?? 9.81;
  const e = clamp(spec.restitution ?? 0.34, 0.05, 0.72);
  const floorY = spec.floorY ?? spec.restPos[1];
  const restRot = spec.restRotation ?? [0, 0, 0];

  if (dt <= 0) {
    return {
      x: spec.startPos[0],
      y: spec.startPos[1],
      z: spec.startPos[2],
      rx: 0,
      ry: 0,
      rz: 0,
      speed: 0,
      settled: false,
      impactStrength: 0,
    };
  }

  const dropH = Math.max(0.05, spec.startPos[1] - floorY);
  const vy0 = spec.initialVelocity?.[1] ?? 0.35;
  // Solve time to first ground impact: y0 + vy0*t - 0.5*g*t^2 = floorY
  const disc = vy0 * vy0 + 2 * g * dropH;
  const tFirstImpact = (vy0 + Math.sqrt(Math.max(0, disc))) / g;
  const vImpact0 = Math.abs(vy0 - g * tFirstImpact);

  let y = floorY;
  let vy = 0;
  let settled = false;
  let impactStrength = 0;
  let lateralProgress = 0;

  if (dt < tFirstImpact) {
    y = spec.startPos[1] + vy0 * dt - 0.5 * g * dt * dt;
    vy = vy0 - g * dt;
    lateralProgress = clamp((dt / tFirstImpact) * 0.62, 0, 0.62);
  } else {
    // Iterative piecewise analytic bounces (at most 4 micro-bounces before rest)
    let cursor = tFirstImpact;
    let bounceV = vImpact0 * e;
    let bounceIdx = 0;
    let inBounce = false;

    while (bounceIdx < 4 && bounceV > 0.28) {
      const bounceDur = (2 * bounceV) / g;
      if (dt < cursor + bounceDur) {
        const local = dt - cursor;
        y = floorY + bounceV * local - 0.5 * g * local * local;
        vy = bounceV - g * local;
        inBounce = true;
        impactStrength = bounceIdx === 0 && local < 0.09 ? clamp(vImpact0 / 6.5, 0, 1) : 0;
        break;
      }
      cursor += bounceDur;
      bounceV *= e;
      bounceIdx++;
    }

    if (!inBounce) {
      y = spec.restPos[1];
      vy = 0;
      settled = true;
    }

    const slideTau = Math.max(0.18, 0.55 - (spec.friction ?? 0.65) * 0.32);
    const postImpactT = dt - tFirstImpact;
    lateralProgress = 0.62 + 0.38 * (1 - Math.exp(-postImpactT / slideTau));
    if (settled && lateralProgress > 0.98) {
      lateralProgress = 1.0;
    }
  }

  y = Math.max(floorY, y);
  const x = lerp(spec.startPos[0], spec.restPos[0], lateralProgress);
  const z = lerp(spec.startPos[2], spec.restPos[2], lateralProgress);

  const spin = spec.spinRate ?? [2.8, 3.4, 2.2];
  const spinDamp = Math.exp(-Math.max(0, dt - tFirstImpact) * 4.2);
  const tumbleWeight = settled ? 0 : spinDamp * clamp(dt * 3.5, 0, 1);

  const rx = lerp(restRot[0] + spin[0] * dt * tumbleWeight, restRot[0], lateralProgress);
  const ry = lerp(restRot[1] + spin[1] * dt * tumbleWeight, restRot[1], lateralProgress);
  const rz = lerp(restRot[2] + spin[2] * dt * tumbleWeight, restRot[2], lateralProgress);

  const vxEst = (spec.restPos[0] - spec.startPos[0]) * (1 - lateralProgress) * 2.2;
  const vzEst = (spec.restPos[2] - spec.startPos[2]) * (1 - lateralProgress) * 2.2;
  const speed = Math.hypot(vxEst, vy, vzEst);

  return { x, y, z, rx, ry, rz, speed, settled, impactStrength };
}

export interface PendulumSwayResult {
  angleZ: number;
  angleX: number;
  angularVelocity: number;
}

/**
 * Evaluates a damped harmonic pendulum + wind gust response for hanging ropes,
 * shackles, chandeliers, and storm-blown branches.
 */
export function evaluatePendulumSway(
  t: number,
  opts: {
    freqHz?: number;
    amplitudeRad?: number;
    gustStrength?: number;
    phaseOffset?: number;
    impulseAt?: number;
    impulseAmp?: number;
  } = {}
): PendulumSwayResult {
  const omega = Math.PI * 2 * (opts.freqHz ?? 0.42);
  const amp = opts.amplitudeRad ?? 0.065;
  const gust = opts.gustStrength ?? 0.35;
  const ph = opts.phaseOffset ?? 0;

  let impulseTerm = 0;
  if (opts.impulseAt !== undefined && t >= opts.impulseAt) {
    const dt = t - opts.impulseAt;
    const impAmp = opts.impulseAmp ?? 0.14;
    impulseTerm = impAmp * Math.exp(-dt * 0.65) * Math.sin(omega * 1.45 * dt);
  }

  const angleZ =
    amp * Math.sin(omega * t + ph) +
    amp * gust * Math.sin(omega * 1.73 * t + ph * 1.4) +
    impulseTerm;
  const angleX = amp * 0.42 * Math.cos(omega * 0.87 * t + ph * 0.7);
  const angularVelocity = amp * omega * Math.cos(omega * t + ph);

  return { angleZ, angleX, angularVelocity };
}
