import { Color, SRGBColorSpace } from 'three';
import { PALETTES, type WorldUniforms } from '../types';

/**
 * Palette blend over depth. Colours are mixed in OKLCh with the hue travelling
 * along the coral, gold, green, aqua, blue arc only, so a change of world never
 * passes through grey, brown or violet.
 */
interface Lch {
  l: number;
  c: number;
  h: number;
}

interface Stop {
  depth: number;
  day: number;
  ground: Lch;
  haze: Lch;
  light: Lch;
  accent: Lch;
}

function toLch(hex: string, fallbackHue: number): Lch {
  const col = new Color().setStyle(hex, SRGBColorSpace);

  const l = Math.cbrt(0.4122214708 * col.r + 0.5363325363 * col.g + 0.0514459929 * col.b);
  const m = Math.cbrt(0.2119034982 * col.r + 0.6806995451 * col.g + 0.1073969566 * col.b);
  const s = Math.cbrt(0.0883024619 * col.r + 0.2817188376 * col.g + 0.6299787005 * col.b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const a = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const b = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const c = Math.hypot(a, b);
  let h = Math.atan2(b, a);
  if (h < 0) h += Math.PI * 2;
  // Near-neutral colours have no meaningful hue: borrow the world's.
  if (c < 0.01) h = fallbackHue;
  // Slightly bluish reds wrap to just below zero rather than across violet.
  if (h > 5.4) h -= Math.PI * 2;
  return { l: L, c, h };
}

const STOPS: readonly Stop[] = PALETTES.map((p) => {
  const ground = toLch(p.ground, 2.9);
  return {
    depth: p.depth,
    day: p.name === 'daylight' ? 1 : 0,
    ground,
    haze: toLch(p.haze, ground.h),
    light: toLch(p.light, ground.h),
    accent: toLch(p.accent, ground.h),
  };
});

function mixInto(a: Lch, b: Lch, t: number, day: number, out: Color): void {
  // Colour outlasts the rise into daylight, so dawn is gold rather than beige.
  const L = a.l + (b.l - a.l) * t;
  const C = a.c + (b.c - a.c) * (day ? t * t : t);
  const H = a.h + (b.h - a.h) * t;
  const ca = C * Math.cos(H);
  const cb = C * Math.sin(H);
  const l = (L + 0.3963377774 * ca + 0.2158037573 * cb) ** 3;
  const m = (L - 0.1055613458 * ca - 0.0638541728 * cb) ** 3;
  const s = (L - 0.0894841775 * ca - 1.291485548 * cb) ** 3;
  out.setRGB(
    Math.max(0, 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    Math.max(0, -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    Math.max(0, -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
  );
}

/** Each world holds around its own depth and changes in the travel between. */
function hold(f: number): number {
  const t = Math.min(1, Math.max(0, (f - 0.2) / 0.6));
  return t * t * (3 - 2 * t);
}

/** Writes the blended palette (linear working space) and the day amount. */
export function applyPalette(depth: number, u: WorldUniforms): void {
  let i = 0;
  while (i < STOPS.length - 2 && depth > STOPS[i + 1].depth) i++;
  const a = STOPS[i];
  const b = STOPS[i + 1];
  const t = hold((depth - a.depth) / (b.depth - a.depth));
  mixInto(a.ground, b.ground, t, b.day, u.uGround.value);
  mixInto(a.haze, b.haze, t, b.day, u.uHaze.value);
  mixInto(a.light, b.light, t, b.day, u.uLight.value);
  mixInto(a.accent, b.accent, t, b.day, u.uAccent.value);
  u.uDay.value = a.day + (b.day - a.day) * t;
}
