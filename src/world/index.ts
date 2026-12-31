import { createAtmosphere, createParticles } from './air';
import { createBraid } from './braid';
import { createWorld } from './engine/world';
import { createSlabs } from './slabs';
import type { WorldHandle } from './types';

export { cameraAt, cameraFovAt } from './engine/camera';

/** Starts the 3D world on the given canvas. It listens to the bus for scroll depth. */
export function initWorld(canvas: HTMLCanvasElement): WorldHandle {
  return createWorld(canvas, [
    { name: 'atmosphere', create: createAtmosphere },
    { name: 'braid', create: createBraid },
    { name: 'particles', create: createParticles },
    { name: 'slabs', create: createSlabs },
  ]);
}
