import { BufferAttribute, BufferGeometry } from 'three';
import { BEVEL, CORNER, HALF_H, HALF_T, HALF_W } from './shape';

/**
 * Rounded slab with a quarter-round bevel front and back. Built as rings swept
 * around the outline so every normal is exact, which refraction depends on.
 */
export function createSlabGeometry(cornerSteps = 12, bevelSteps = 5): BufferGeometry {
  const around: { x: number; y: number; nx: number; ny: number }[] = [];
  const inner = CORNER - BEVEL;
  const centres = [
    [HALF_W - CORNER, HALF_H - CORNER],
    [-HALF_W + CORNER, HALF_H - CORNER],
    [-HALF_W + CORNER, -HALF_H + CORNER],
    [HALF_W - CORNER, -HALF_H + CORNER],
  ];
  centres.forEach(([cx, cy], quarter) => {
    for (let i = 0; i <= cornerSteps; i++) {
      const a = ((quarter + i / cornerSteps) * Math.PI) / 2;
      const nx = Math.cos(a);
      const ny = Math.sin(a);
      around.push({ x: cx + nx * inner, y: cy + ny * inner, nx, ny });
    }
  });

  const position: number[] = [];
  const normal: number[] = [];
  const index: number[] = [];
  const count = around.length;
  const flat = HALF_T - BEVEL;
  const ring = (angle: number, z: number): void => {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    for (const p of around) {
      position.push(p.x + p.nx * BEVEL * c, p.y + p.ny * BEVEL * c, z + BEVEL * s);
      normal.push(p.nx * c, p.ny * c, s);
    }
  };
  for (let i = 0; i <= bevelSteps; i++) ring((Math.PI / 2) * (1 - i / bevelSteps), flat);
  for (let i = 0; i <= bevelSteps; i++) ring((-Math.PI / 2) * (i / bevelSteps), -flat);
  const rings = (bevelSteps + 1) * 2;
  for (let r = 0; r < rings - 1; r++) {
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      const a = r * count + i;
      const b = r * count + j;
      index.push(a, a + count, b, b, a + count, b + count);
    }
  }
  for (const side of [1, -1]) {
    const centre = position.length / 3;
    position.push(0, 0, side * HALF_T);
    normal.push(0, 0, side);
    const start = side > 0 ? 0 : (rings - 1) * count;
    for (let i = 0; i < count; i++) {
      const j = (i + 1) % count;
      if (side > 0) index.push(centre, start + i, start + j);
      else index.push(centre, start + j, start + i);
    }
  }

  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(new Float32Array(position), 3));
  geometry.setAttribute('normal', new BufferAttribute(new Float32Array(normal), 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  return geometry;
}
