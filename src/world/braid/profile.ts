import { DataTexture, FloatType, NearestFilter, RGBAFormat } from 'three';
import { BRAID_BOTTOM, BRAID_TOP } from '../types';

export const STRANDS = 5;
/** Row of the profile texture holding the luminous centre line. */
export const CORE_ROW = STRANDS;
/** Strand that the others flow into. */
export const TRUNK = 2;
/** Height at which each strand has joined the trunk. */
export const MERGE_Y: readonly number[] = [-56.4, -61.2, -64, -58.8, -63.4];

export const SAMPLES = 1024;
export const PROFILE_TOP = BRAID_TOP + 4;
export const PROFILE_BOTTOM = BRAID_BOTTOM - 2;

/** y, ring radius, tube radius, twist in radians per unit, fan weight, core radius */
type Key = readonly [y: number, ring: number, tube: number, twist: number, fan: number, core: number];

const KEYS: readonly Key[] = [
  [20, 3.0, 1.12, 0.3, 0, 0.5],
  [10, 2.15, 0.96, 0.4, 0, 0.55],
  [0, 1.88, 0.88, 0.46, 0, 0.55],
  [-7, 1.5, 0.74, 0.52, 0, 0.42],
  [-12, 1.18, 0.62, 0.62, 0, 0.3],
  [-15.5, 1.3, 0.55, 0.5, 0, 0.2],
  [-20, 1.9, 0.44, 0.12, 1, 0],
  [-28.5, 1.9, 0.44, 0.12, 1, 0],
  [-33, 0.85, 0.43, 0.62, 0, 0.14],
  [-35, 0.68, 0.385, 0.86, 0, 0.16],
  [-48, 0.68, 0.385, 0.86, 0, 0.16],
  [-53, 2.5, 0.4, 0.26, 0, 0],
  [-64, 2.3, 0.4, 0.26, 0, 0],
  [-74, 2.3, 0.4, 0.26, 0, 0],
];

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * t * (t * (t * 6 - 15) + 10);
};

function sampleKey(y: number, column: 1 | 2 | 3 | 4 | 5): number {
  let i = 0;
  while (i < KEYS.length - 2 && y < KEYS[i + 1][0]) i++;
  const a = KEYS[i];
  const b = KEYS[i + 1];
  const t = smooth(0, 1, (a[0] - y) / (a[0] - b[0]));
  return a[column] + (b[column] - a[column]) * t;
}

/** Widest reach of the braid from its axis at a height, for visibility tests. */
export function reachAt(y: number): number {
  return sampleKey(y, 1) + sampleKey(y, 2) + 0.9 + sampleKey(y, 4) * 1.6;
}

/**
 * One row per strand, one column per height: ring radius, angle, tube radius, fan weight.
 * Baking the authored curve keeps the vertex shader to a few fetches.
 */
export function bakeProfile(): DataTexture {
  const rows = STRANDS + 1;
  const data = new Float32Array(SAMPLES * rows * 4);
  const step = (PROFILE_TOP - PROFILE_BOTTOM) / (SAMPLES - 1);
  let angle = 0;
  for (let x = 0; x < SAMPLES; x++) {
    const y = PROFILE_TOP - x * step;
    const ring = sampleKey(y, 1);
    const tube = sampleKey(y, 2);
    const fan = sampleKey(y, 4);
    angle += sampleKey(y, 3) * step;
    let joined = 1;
    for (let s = 0; s < STRANDS; s++) if (s !== TRUNK) joined += smooth(MERGE_Y[s] + 1.6, MERGE_Y[s] - 0.8, y);
    const intoTrunk = smooth(-48.5, -55, y);
    const fray = 1 - smooth(-65.5, -69, y);
    for (let s = 0; s < STRANDS; s++) {
      const o = (s * SAMPLES + x) * 4;
      let r = ring;
      let t = tube * (1 + 0.1 * Math.sin(s * 2.4 + 0.6));
      if (s === TRUNK) {
        r *= 1 - intoTrunk;
        t *= 1 + (Math.sqrt(joined) - 1) * 0.95;
        t *= fray;
      } else {
        const m = smooth(MERGE_Y[s] + 8.5, MERGE_Y[s] - 0.8, y);
        r *= 1 - m;
        t *= 1 - 0.55 * smooth(MERGE_Y[s] + 0.4, MERGE_Y[s] - 1.5, y);
      }
      data[o] = r;
      data[o + 1] = angle + (s / STRANDS) * Math.PI * 2;
      data[o + 2] = t;
      data[o + 3] = fan;
    }
    const c = (CORE_ROW * SAMPLES + x) * 4;
    data[c + 1] = angle;
    data[c + 2] = sampleKey(y, 5);
  }
  const tex = new DataTexture(data, SAMPLES, rows, RGBAFormat, FloatType);
  tex.minFilter = NearestFilter;
  tex.magFilter = NearestFilter;
  tex.needsUpdate = true;
  return tex;
}
