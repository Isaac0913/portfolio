import {
  BufferAttribute,
  DoubleSide,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  Mesh,
  NormalBlending,
  ShaderMaterial,
  type IUniform,
} from 'three';
import { fibreFragment, fibreVertex } from './shaders';

/** Small seeded generator: the flower is the same on every visit. */
function seeded(seed: number): () => number {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Fibres {
  mesh: Mesh<InstancedBufferGeometry, ShaderMaterial>;
  /** Orders fibres back to front for a viewer at x, z. Cheap unless the viewer has moved round the flower. */
  sort(x: number, z: number): void;
}

/** Camera-facing ribbons, softened at their edges, for the frayed end of the braid. */
export function createFibres(
  uniforms: Record<string, IUniform>,
  count: number,
  steps: number,
): Fibres {
  const position = new Float32Array((steps + 1) * 6);
  const index = new Uint16Array(steps * 6);
  for (let i = 0; i <= steps; i++) {
    // Denser towards the tip, where the beads sit.
    const s = 1 - Math.pow(1 - i / steps, 1.6);
    position.set([-1, s, 0, 1, s, 0], i * 6);
    if (i < steps) index.set([i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 2, i * 2 + 1, i * 2 + 3], i * 6);
  }
  const rnd = seeded(7219);
  const seeds = new Float32Array(count * 4);
  for (let i = 0; i < count; i++) {
    const ring = Math.pow(rnd(), 0.8);
    const petal = Math.floor(rnd() * 5);
    const spread = (rnd() + rnd() + rnd()) / 1.5 - 1;
    seeds[i * 4] = ((petal + spread * 0.62) / 5) * Math.PI * 2 - ring * 0.63;
    seeds[i * 4 + 1] = ring;
    seeds[i * 4 + 2] = 0.62 + 0.38 * Math.sqrt(rnd());
    seeds[i * 4 + 3] = rnd();
  }
  const source = seeds.slice();
  const order = Array.from({ length: count }, (_, i) => i);
  const rank = new Float32Array(count);
  let sortedAt = Infinity;
  const g = new InstancedBufferGeometry();
  g.setIndex(new BufferAttribute(index, 1));
  g.setAttribute('position', new BufferAttribute(position, 3));
  const attribute = new InstancedBufferAttribute(seeds, 4);
  g.setAttribute('aSeed', attribute);
  g.instanceCount = count;
  const material = new ShaderMaterial({
    uniforms,
    vertexShader: fibreVertex,
    fragmentShader: fibreFragment,
    transparent: true,
    depthWrite: false,
    blending: NormalBlending,
    side: DoubleSide,
  });
  const mesh = new Mesh(g, material);
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.renderOrder = 5;

  return {
    mesh,
    sort(x, z) {
      const angle = Math.atan2(z, x);
      if (Math.abs(Math.sin((angle - sortedAt) / 2)) < 0.12) return;
      sortedAt = angle;
      for (let i = 0; i < count; i++) rank[i] = Math.cos(source[i * 4] + 0.6 - angle) * (0.4 + source[i * 4 + 1]);
      order.sort((a, b) => rank[a] - rank[b]);
      for (let i = 0; i < count; i++) {
        const o = order[i] * 4;
        for (let k = 0; k < 4; k++) seeds[i * 4 + k] = source[o + k];
      }
      attribute.needsUpdate = true;
    },
  };
}
