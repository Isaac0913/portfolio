import { Vector3 } from 'three';
import { DEPTH_STEP } from '../types';

/**
 * Camera path. Every key is a composed shot around the braid axis (x=0, z=0):
 * the camera stands at azimuth `az`, `r` units from the axis, and aims so that
 * the axis point at height `fy` lands on screen at (sx, sy) in NDC.
 * Heights are relative to the section centre, y = -DEPTH_STEP * depth.
 */
interface Shot {
  d: number;
  az: number;
  r: number;
  h: number;
  fy: number;
  sx: number;
  sy: number;
  fov: number;
  roll: number;
}

type Channel = Exclude<keyof Shot, 'd'>;
const CHANNELS: readonly Channel[] = ['az', 'r', 'h', 'fy', 'sx', 'sy', 'fov', 'roll'];

/** Azimuth travelled over the projects, depth 3 to 4 (six slabs, five steps). */
const ORBIT = 5 * 1.05;
const AZ3 = 2.7;
const AZ4 = AZ3 + ORBIT;

const WIDE: readonly Shot[] = [
  { d: 0, az: 0, r: 10, h: -2.8, fy: 2.0, sx: 0.36, sy: 0, fov: 46, roll: -0.05 },
  { d: 0.5, az: 0.45, r: 8.2, h: -0.6, fy: 0.2, sx: -0.05, sy: 0, fov: 50, roll: 0.03 },
  { d: 1, az: 0.95, r: 6, h: 0.8, fy: -0.4, sx: -0.56, sy: 0, fov: 54, roll: 0.07 },
  { d: 1.5, az: 1.3, r: 8.5, h: 1.6, fy: -0.6, sx: 0.05, sy: 0, fov: 50, roll: 0 },
  { d: 2, az: 1.7, r: 11.5, h: 1.4, fy: 0, sx: 0.47, sy: 0, fov: 44, roll: -0.03 },
  { d: 3, az: AZ3, r: 11, h: 0.5, fy: 0, sx: 0.27, sy: 0, fov: 40, roll: 0 },
  { d: 3.5, az: (AZ3 + AZ4) / 2, r: 11, h: 0.5, fy: 0, sx: 0.27, sy: 0, fov: 40, roll: 0 },
  { d: 4, az: AZ4, r: 11, h: 0.5, fy: 0, sx: 0.27, sy: 0, fov: 40, roll: 0 },
  { d: 4.5, az: AZ4 + 0.7, r: 9.5, h: -0.6, fy: 0.3, sx: -0.1, sy: 0, fov: 45, roll: 0.03 },
  { d: 5, az: AZ4 + 1.15, r: 9, h: -1.4, fy: 0.9, sx: -0.46, sy: 0, fov: 47, roll: 0.05 },
  { d: 5.5, az: AZ4 + 1.5, r: 11.5, h: -2.6, fy: 0.6, sx: 0, sy: 0, fov: 50, roll: 0 },
  { d: 6, az: AZ4 + 1.9, r: 4, h: -9, fy: 3.4, sx: 0.46, sy: 0.3, fov: 54, roll: -0.05 },
];

const TALL: readonly Shot[] = [
  { d: 0, az: 0, r: 16, h: -3.4, fy: 2.4, sx: 0.12, sy: 0.24, fov: 52, roll: -0.05 },
  { d: 0.5, az: 0.45, r: 11, h: -0.6, fy: 0.4, sx: 0, sy: 0.2, fov: 54, roll: 0.03 },
  { d: 1, az: 0.95, r: 10.5, h: 0.8, fy: 0, sx: -0.42, sy: 0.25, fov: 56, roll: 0.07 },
  { d: 1.5, az: 1.3, r: 12, h: 1.4, fy: 0, sx: 0, sy: 0.25, fov: 54, roll: 0 },
  { d: 2, az: 1.7, r: 16, h: 1.4, fy: 0, sx: 0.08, sy: 0.3, fov: 50, roll: -0.03 },
  { d: 3, az: AZ3, r: 15, h: 0.5, fy: 0, sx: 0, sy: 0.4, fov: 50, roll: 0 },
  { d: 3.5, az: (AZ3 + AZ4) / 2, r: 15, h: 0.5, fy: 0, sx: 0, sy: 0.4, fov: 50, roll: 0 },
  { d: 4, az: AZ4, r: 15, h: 0.5, fy: 0, sx: 0, sy: 0.4, fov: 50, roll: 0 },
  { d: 4.5, az: AZ4 + 0.7, r: 13.5, h: -0.6, fy: 0.3, sx: -0.05, sy: 0.3, fov: 51, roll: 0.03 },
  { d: 5, az: AZ4 + 1.15, r: 13, h: -1.4, fy: 0.9, sx: -0.12, sy: 0.25, fov: 52, roll: 0.05 },
  { d: 5.5, az: AZ4 + 1.5, r: 15, h: -2.6, fy: 0.6, sx: 0, sy: 0.3, fov: 53, roll: 0 },
  { d: 6, az: AZ4 + 1.9, r: 9.5, h: -8.5, fy: 1.2, sx: 0.06, sy: 0.4, fov: 52, roll: -0.05 },
];

/** Monotone cubic tangents: no overshoot, so a shot never drifts past its composition. */
function tangents(keys: readonly Shot[]): Shot[] {
  const n = keys.length;
  return keys.map((key, i) => {
    const out: Shot = { ...key };
    for (const c of CHANNELS) {
      if (i === 0 || i === n - 1) {
        out[c] = 0;
        continue;
      }
      const a = (key[c] - keys[i - 1][c]) / (key.d - keys[i - 1].d);
      const b = (keys[i + 1][c] - key[c]) / (keys[i + 1].d - key.d);
      out[c] = a * b <= 0 ? 0 : (2 * a * b) / (a + b);
    }
    return out;
  });
}

const WIDE_T = tangents(WIDE);
const TALL_T = tangents(TALL);

const wide: Shot = { ...WIDE[0] };
const tall: Shot = { ...TALL[0] };
const shot: Shot = { ...WIDE[0] };

function sample(keys: readonly Shot[], tan: readonly Shot[], depth: number, out: Shot): void {
  let i = 0;
  while (i < keys.length - 2 && depth > keys[i + 1].d) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const span = b.d - a.d;
  const t = Math.min(1, Math.max(0, (depth - a.d) / span));
  const t2 = t * t;
  const t3 = t2 * t;
  const h00 = 2 * t3 - 3 * t2 + 1;
  const h10 = (t3 - 2 * t2 + t) * span;
  const h01 = 3 * t2 - 2 * t3;
  const h11 = (t3 - t2) * span;
  for (const c of CHANNELS) out[c] = h00 * a[c] + h10 * tan[i][c] + h01 * b[c] + h11 * tan[i + 1][c];
}

/** 0 for landscape framing, 1 for phone portrait framing. */
export function portraitAmount(aspect: number): number {
  const t = Math.min(1, Math.max(0, (1.15 - aspect) / 0.4));
  return t * t * (3 - 2 * t);
}

function resolve(depth: number, aspect: number): Shot {
  const d = Math.min(6, Math.max(0, depth));
  const p = portraitAmount(aspect);
  sample(WIDE, WIDE_T, d, wide);
  if (p === 0) {
    for (const c of CHANNELS) shot[c] = wide[c];
  } else {
    sample(TALL, TALL_T, d, tall);
    for (const c of CHANNELS) shot[c] = wide[c] + (tall[c] - wide[c]) * p;
  }
  shot.d = d;
  return shot;
}

const forward = new Vector3();
const right = new Vector3();
const up = new Vector3();
const UP = new Vector3(0, 1, 0);

/**
 * Base camera placement (no pointer, roll or velocity) at a scroll depth.
 * Allocation free. During projects (3..4) the camera orbits the axis: something
 * at the same azimuth as outPos and nearer to the axis sits in the shot's focus.
 */
export function cameraAt(depth: number, aspect: number, outPos: Vector3, outTarget: Vector3, outUp?: Vector3): void {
  const s = resolve(depth, aspect);
  const y = -DEPTH_STEP * s.d;
  outPos.set(Math.sin(s.az) * s.r, y + s.h, Math.cos(s.az) * s.r);
  forward.set(0, y + s.fy, 0).sub(outPos);
  const dist = forward.length();
  forward.divideScalar(dist);
  right.crossVectors(forward, UP).normalize();
  up.crossVectors(right, forward);
  // Looking steeply up into the flower, world up would spin the frame: hold the shot's own up instead.
  if (outUp) outUp.copy(UP).lerp(up, Math.min(1, Math.max(0, (s.d - 5.2) / 0.5))).normalize();
  const tanV = Math.tan((s.fov * Math.PI) / 360);
  forward.addScaledVector(right, -s.sx * tanV * aspect).addScaledVector(up, -s.sy * tanV).normalize();
  outTarget.copy(outPos).addScaledVector(forward, dist);
}

/** Vertical field of view in degrees at a scroll depth. */
export function cameraFovAt(depth: number, aspect: number): number {
  return resolve(depth, aspect).fov;
}

/** Roll in radians at a scroll depth. */
export function cameraRollAt(depth: number, aspect: number): number {
  return resolve(depth, aspect).roll;
}
