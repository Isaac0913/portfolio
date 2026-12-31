import { Color } from 'three';
import { STRANDS } from './profile';

/** Glass colour of each strand, authored per depth so no world mixes into mud. */
const TINTS: ReadonlyArray<readonly [depth: number, ...colors: string[]]> = [
  [0, '#18d6c6', '#ff4a26', '#a9f5e2', '#ffac24', '#22c98a'],
  [1, '#12cdb8', '#ff5a34', '#c9fff0', '#ffb43a', '#35dd8c'],
  [2, '#25cfc2', '#ff4a2e', '#ffdcb8', '#ffae2e', '#5fd98a'],
  [3, '#1fd3d0', '#ff6a48', '#bfe9ff', '#ffcf7a', '#1f8df0'],
  [4, '#1fd3d0', '#ff6a48', '#bfe9ff', '#ffcf7a', '#1f8df0'],
  [5, '#24c9b4', '#ff5a2c', '#ffc24a', '#ff8f2a', '#35d3a4'],
  [6, '#12b5a6', '#ff5a38', '#8fe3d3', '#ffae3a', '#1fae78'],
];

const parsed = TINTS.map(([depth, ...colors]) => ({ depth, colors: colors.map((c) => new Color(c)) }));

export function createTints(): { value: Color[]; update(depth: number): void } {
  const value = Array.from({ length: STRANDS }, (_, i) => parsed[0].colors[i].clone());
  return {
    value,
    update(depth) {
      const i = Math.min(parsed.length - 2, Math.max(0, Math.floor(depth)));
      const t = Math.min(1, Math.max(0, depth - i));
      const e = t * t * (3 - 2 * t);
      for (let s = 0; s < STRANDS; s++) value[s].copy(parsed[i].colors[s]).lerp(parsed[i + 1].colors[s], e);
    },
  };
}
