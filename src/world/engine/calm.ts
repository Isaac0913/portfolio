import type { WorldUniforms } from '../types';
import { portraitAmount } from './camera';

/** Text regions per whole depth, in screen uv (origin bottom left): centre x, centre y, half width, half height. */
type Rect = readonly [number, number, number, number];

const WIDE: readonly Rect[] = [
  [0.24, 0.36, 0.28, 0.4],
  [0.75, 0.5, 0.27, 0.42],
  [0.24, 0.5, 0.27, 0.44],
  [0.2, 0.48, 0.23, 0.42],
  [0.2, 0.48, 0.23, 0.42],
  [0.72, 0.5, 0.29, 0.44],
  [0.22, 0.22, 0.26, 0.24],
];

const TALL: readonly Rect[] = [
  [0.5, 0.26, 0.52, 0.28],
  [0.5, 0.3, 0.52, 0.4],
  [0.5, 0.28, 0.52, 0.34],
  [0.5, 0.2, 0.52, 0.24],
  [0.5, 0.2, 0.52, 0.24],
  [0.5, 0.28, 0.52, 0.34],
  [0.5, 0.26, 0.52, 0.3],
];

/** Moves the quiet region with the text; it relaxes while the camera travels between shots. */
export function applyCalm(depth: number, aspect: number, u: WorldUniforms, still: boolean): void {
  const d = Math.min(6, Math.max(0, depth));
  const i = Math.min(5, Math.floor(d));
  const f = d - i;
  const e = f * f * (3 - 2 * f);
  const p = portraitAmount(aspect);
  const at = (k: 0 | 1 | 2 | 3): number => {
    const w = WIDE[i][k] + (WIDE[i + 1][k] - WIDE[i][k]) * e;
    const t = TALL[i][k] + (TALL[i + 1][k] - TALL[i][k]) * e;
    return w + (t - w) * p;
  };
  u.uCalm.value.set(at(0), at(1), at(2), at(3));
  if (still && d >= 3 && d <= 4) {
    // The projects are a full-width list here, so the whole frame steps back.
    u.uCalm.value.set(0.5, 0.5, 1, 1);
    u.uCalmStrength.value = 1;
    return;
  }
  // Projects are one held shot, so the region stays in force from 3 to 4.
  const travel = i === 3 ? 0 : Math.sin(Math.PI * f) ** 2;
  // On phones the text sits over the braid itself, so the quiet travels with it.
  u.uCalmStrength.value = 1 - 0.75 * travel * (1 - 0.6 * p);
}
