import { Color, Vector4 } from 'three';
import { PALETTES } from '../types';

/**
 * What the air does in each world, beyond the shared palette: two extra hues
 * (kept on the aqua, green, gold, coral arc) and how the folds catch light.
 * One entry per PALETTES entry.
 */
interface Mood {
  depth: number;
  world: number;
  ground: Color;
  haze: Color;
  light: Color;
  accent: Color;
  tintA: Color;
  tintB: Color;
  /** relief, gloss, sheen, glow behind the braid */
  cloth: Vector4;
}

const EXTRA: readonly [world: number, tintA: string, tintB: string, cloth: readonly [number, number, number, number]][] = [
  [0, '#14b89c', '#f4c56c', [0.35, 14, 0.35, 0.5]],
  [1, '#25dcb0', '#ffd58a', [0.95, 22, 0.75, 0.3]],
  [2, '#e8263a', '#ff9d5c', [0.3, 10, 0.25, 0.4]],
  [3, '#16c4b4', '#2b8be6', [0.3, 12, 0.3, 0.35]],
  [3, '#16c4b4', '#2b8be6', [0.3, 12, 0.3, 0.35]],
  [4, '#ffab1f', '#ffe48c', [0.7, 9, 0.35, 0.45]],
  [5, '#7fdccf', '#ff9c7e', [0.8, 18, 0.4, 0.2]],
];

const MOODS: readonly Mood[] = PALETTES.map((p, i) => {
  const [world, tintA, tintB, cloth] = EXTRA[i];
  return {
    depth: p.depth,
    world,
    ground: new Color(p.ground),
    haze: new Color(p.haze),
    light: new Color(p.light),
    accent: new Color(p.accent),
    tintA: new Color(tintA),
    tintB: new Color(tintB),
    cloth: new Vector4(...cloth),
  };
});

/** Edge light on arriving in each world, by world index. */
const SEAMS: readonly Color[] = ['#ffffff', '#8ff5dc', '#ffd08a', '#ffe2b0', '#ffd878', '#fff6de'].map((c) => new Color(c));

const COLORS = ['ground', 'haze', 'light', 'accent', 'tintA', 'tintB'] as const;
type ColorName = (typeof COLORS)[number];
type Pair<T> = [T, T];

/**
 * The world being left (index 0) and the one arriving (index 1). They are never
 * averaged: the next world rises through the frame along a torn front, so teal
 * to wine or blue to gold does not pass through grey.
 */
export interface MoodUniforms extends Record<ColorName, { value: Pair<Color> }> {
  world: { value: Pair<number> };
  cloth: { value: Pair<Vector4> };
  /** Light along the torn edge. Chosen so neighbours never mix into violet or khaki. */
  seam: { value: Color };
  /** 0 before the crossing, 1 after it. */
  cross: { value: number };
}

export function createMoodUniforms(): MoodUniforms {
  const pair = (): { value: Pair<Color> } => ({ value: [new Color(), new Color()] });
  return {
    ground: pair(),
    haze: pair(),
    light: pair(),
    accent: pair(),
    tintA: pair(),
    tintB: pair(),
    world: { value: [0, 0] },
    cloth: { value: [new Vector4(), new Vector4()] },
    seam: { value: new Color() },
    cross: { value: 0 },
  };
}

/** Load the two worlds around a depth. Allocation free. */
export function setMoods(depth: number, out: MoodUniforms): void {
  let i = 0;
  while (i < MOODS.length - 2 && depth > MOODS[i + 1].depth) i++;
  const a = MOODS[i];
  const b = MOODS[i + 1];
  for (const name of COLORS) {
    out[name].value[0].copy(a[name]);
    out[name].value[1].copy(b[name]);
  }
  out.world.value[0] = a.world;
  out.world.value[1] = b.world;
  out.cloth.value[0].copy(a.cloth);
  out.cloth.value[1].copy(b.cloth);
  out.seam.value.copy(SEAMS[b.world]);
  out.cross.value = a.world === b.world ? 0 : Math.min(1, Math.max(0, (depth - a.depth - 0.16) / 0.68));
}

/** Signed distance to the front between the two worlds, in screen heights. Positive: the next world. */
export const FRONT_GLSL = /* glsl */ `
float frontLine(vec2 p, float cross, float tear) {
  return mix(-1.05, 1.05, cross) - p.y + 0.18 * p.x + 0.4 * tear;
}`;
