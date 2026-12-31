/** Vertex stage for a triangle that covers the whole target. */
export const FULLSCREEN_VERT = /* glsl */ `
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 1.0, 1.0);
}`;

/** Gradient noise in 2D, roughly -0.7..0.7, and rotated octave sums. */
export const NOISE_2D = /* glsl */ `
vec2 hash2(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.xx + q.yz) * q.zy) * 2.0 - 1.0;
}
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(
    mix(dot(hash2(i), f), dot(hash2(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0)), u.x),
    mix(dot(hash2(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)), dot(hash2(i + 1.0), f - 1.0), u.x),
    u.y);
}
const mat2 TURN = mat2(1.6, 1.2, -1.2, 1.6);
float fbm2(vec2 p) { return noise(p) + 0.5 * noise(TURN * p); }
float fbm3(vec2 p) {
  float s = noise(p); p = TURN * p;
  s += 0.5 * noise(p); p = TURN * p;
  return s + 0.25 * noise(p);
}
float fbm4(vec2 p) {
  float s = noise(p); p = TURN * p;
  s += 0.5 * noise(p); p = TURN * p;
  s += 0.25 * noise(p); p = TURN * p;
  return s + 0.125 * noise(p);
}`;

/**
 * Divergence-free flow for the dust. swirl() is a cheap Beltrami field for the
 * large motion; curl() is true curl noise: the cross product of two noise
 * gradients, which is the curl of n1 * grad(n2).
 */
export const FLOW_3D = /* glsl */ `
vec3 swirl(vec3 p) {
  return vec3(sin(p.z) + cos(p.y * 1.17), sin(p.x * 1.09) + cos(p.z), sin(p.y) + cos(p.x * 0.93));
}
vec3 hash3(vec3 p) {
  p = fract(p * vec3(0.1031, 0.1030, 0.0973));
  p += dot(p, p.yxz + 33.33);
  return fract((p.xxy + p.yxx) * p.zyx) * 2.0 - 1.0;
}
vec3 simplexGrad(vec3 x) {
  vec3 i = floor(x + dot(x, vec3(1.0 / 3.0)));
  vec3 a = x - i + dot(i, vec3(1.0 / 6.0));
  vec3 g = step(a.yzx, a.xyz), l = 1.0 - g;
  vec3 i1 = min(g, l.zxy), i2 = max(g, l.zxy);
  vec3 b = a - i1 + 1.0 / 6.0, c = a - i2 + 1.0 / 3.0, d = a - 0.5;
  vec4 w = max(0.6 - vec4(dot(a, a), dot(b, b), dot(c, c), dot(d, d)), 0.0);
  vec3 ga = hash3(i), gb = hash3(i + i1), gc = hash3(i + i2), gd = hash3(i + 1.0);
  vec4 n = vec4(dot(ga, a), dot(gb, b), dot(gc, c), dot(gd, d));
  vec4 w3 = w * w * w, w4 = w3 * w, k = -8.0 * w3 * n;
  return 52.0 * (w4.x * ga + w4.y * gb + w4.z * gc + w4.w * gd + k.x * a + k.y * b + k.z * c + k.w * d);
}
vec3 curl(vec3 p) {
  return cross(simplexGrad(p), simplexGrad(p.yzx * 1.03 + vec3(31.4, -17.9, 11.3))) * 0.14;
}`;
