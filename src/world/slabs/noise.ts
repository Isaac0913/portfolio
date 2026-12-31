export type Random = () => number;

export function hashString(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

export function seeded(seed: number): Random {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export type Noise = (x: number, y: number) => number;

/** Smooth value noise in 0..1 on a wrapped 64 x 64 lattice. */
export function createNoise(random: Random): Noise {
  const lattice = new Float32Array(4096);
  for (let i = 0; i < 4096; i++) lattice[i] = random();
  return (x, y) => {
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let u = x - xi;
    let v = y - yi;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    const x0 = xi & 63;
    const x1 = (xi + 1) & 63;
    const y0 = (yi & 63) << 6;
    const y1 = ((yi + 1) & 63) << 6;
    const top = lattice[y0 + x0] + (lattice[y0 + x1] - lattice[y0 + x0]) * u;
    const low = lattice[y1 + x0] + (lattice[y1 + x1] - lattice[y1 + x0]) * u;
    return top + (low - top) * v;
  };
}

export function fbm(noise: Noise, x: number, y: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let total = 0;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(x, y);
    total += amp;
    amp *= 0.5;
    x = x * 2.03 + 17.1;
    y = y * 2.03 + 9.7;
  }
  return sum / total;
}
