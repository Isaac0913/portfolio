/** Slab half extents, corner radius, bevel and the clear rim around the printed cover (world units at scale 1). */
export const HALF_W = 2.45;
export const HALF_H = 1.72;
export const HALF_T = 0.25;
export const CORNER = 0.42;
export const BEVEL = 0.11;
export const RIM = 0.19;

export const COVER_ASPECT = (HALF_W - RIM) / (HALF_H - RIM);

/** Signed distance to the slab outline in its own plane; negative inside. */
export function outlineDistance(x: number, y: number): number {
  const qx = Math.abs(x) - HALF_W + CORNER;
  const qy = Math.abs(y) - HALF_H + CORNER;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0)) + Math.min(Math.max(qx, qy), 0) - CORNER;
}
