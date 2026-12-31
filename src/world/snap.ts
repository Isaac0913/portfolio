import { PROJECT_DEPTH_END, PROJECT_DEPTH_START } from './types';

const PROJECT_STEPS = 5;

/** Reduced motion shows one still per section, and one per project. The page ink follows the same steps. */
export function snapDepth(d: number): number {
  if (d > PROJECT_DEPTH_START && d < PROJECT_DEPTH_END) {
    return PROJECT_DEPTH_START + Math.round((d - PROJECT_DEPTH_START) * PROJECT_STEPS) / PROJECT_STEPS;
  }
  return Math.round(d);
}
