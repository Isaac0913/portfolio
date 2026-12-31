import { BEVEL, CORNER, HALF_H, HALF_T, HALF_W, RIM } from './shape';

const f = (n: number): string => n.toFixed(4);

export const vertexShader = /* glsl */ `
varying vec3 vPos;
varying vec3 vNor;
void main() {
  vPos = position;
  vNor = normal;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

export const fragmentShader = /* glsl */ `
precision highp float;

const vec2 HALF = vec2(${f(HALF_W)}, ${f(HALF_H)});
const vec2 COVER = vec2(${f(HALF_W - RIM)}, ${f(HALF_H - RIM)});
const float THICK = ${f(HALF_T)};
const float CORNER = ${f(CORNER)};
const float COVER_CORNER = ${f(CORNER - RIM)};
const float BEVEL = ${f(BEVEL)};

uniform sampler2D uScene;
uniform sampler2D uSceneBlur;
uniform vec2 uResolution;
uniform float uTime;
uniform vec2 uPointer;
uniform vec3 uLight;
uniform vec3 uHaze;

uniform sampler2D uCover;
uniform float uCoverOn;
uniform vec3 uTint;
uniform vec3 uCamera;   // camera in slab space
uniform mat3 uToView;   // slab space to view space
uniform vec2 uSplit;    // ghost direction and amount in slab space
uniform float uLiquid;
uniform float uFront;
uniform float uHover;
uniform float uReveal;
uniform vec4 uRipple;   // xy origin, z age, w strength

varying vec3 vPos;
varying vec3 vNor;

float outline(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// Outward direction that turns smoothly through the corners.
vec2 outward(vec2 p) {
  vec2 q = max(abs(p) - HALF + 0.62, 0.0) + 1e-3;
  return sign(p) * q * q / length(q * q);
}

// Film colours run aqua, green, gold, coral and back again, so no band ever crosses violet.
vec3 film(float t) {
  t = abs(fract(t) * 2.0 - 1.0) * 3.0;
  vec3 c = mix(vec3(0.10, 0.92, 0.86), vec3(0.42, 0.95, 0.34), smoothstep(0.0, 1.0, t));
  c = mix(c, vec3(1.0, 0.76, 0.20), smoothstep(1.0, 2.0, t));
  return mix(c, vec3(1.0, 0.33, 0.18), smoothstep(2.0, 3.0, t));
}

vec2 liquid(vec2 p) {
  vec2 a = p * 1.7 + vec2(uTime * 0.7, -uTime * 0.5);
  vec2 w = vec2(sin(a.y * 1.9 + sin(a.x * 1.3)), cos(a.x * 1.7 + sin(a.y * 1.5)));
  return w + 0.5 * vec2(sin(a.y * 4.3 + w.x * 2.0), cos(a.x * 3.9 + w.y * 2.0));
}

void main() {
  vec3 N = normalize(vNor);
  vec3 V = normalize(vPos - uCamera);
  float aspect = uResolution.x / uResolution.y;
  vec2 screen = gl_FragCoord.xy / uResolution;

  // The faces swell slightly towards the edge, like cast glass.
  float d = outline(vPos.xy, HALF, CORNER);
  vec2 out2 = outward(vPos.xy);
  float face = smoothstep(0.9, 1.0, abs(N.z));
  float swell = smoothstep(-0.46, -BEVEL, d) * face;
  N = normalize(N + vec3(out2 * swell * swell * 0.55, 0.0));

  // Walk the refracted ray to the back face to find the far bevel.
  vec3 R = refract(V, N, 0.72);
  float dz = max(abs(R.z), 0.25);
  float through = (vPos.z + THICK) / dz;
  vec2 back = vPos.xy + R.xy * through;
  float farEdge = outline(back, HALF, CORNER);
  float farBevel = smoothstep(-BEVEL * 2.2, -BEVEL * 0.3, farEdge) * face;

  vec3 bend = uToView * (N * 0.9 + vec3(outward(back) * farBevel * 0.7, 0.0));
  vec2 shift = -bend.xy * (0.11 + 0.07 * (1.0 - face)) * vec2(1.0 / aspect, 1.0);
  vec3 clear;
  clear.r = texture2D(uScene, clamp(screen + shift * 0.80, 0.002, 0.998)).r;
  clear.g = texture2D(uScene, clamp(screen + shift, 0.002, 0.998)).g;
  clear.b = texture2D(uScene, clamp(screen + shift * 1.24, 0.002, 0.998)).b;
  vec3 frost = texture2D(uSceneBlur, clamp(screen + shift * 0.6, 0.002, 0.998)).rgb;

  vec3 glass = mix(clear, frost, 0.12);
  glass = glass * mix(vec3(0.9), uTint * 1.5 + 0.2, 0.45) + uTint * 0.03;

  // The print floats inside the slab.
  vec2 p = vPos.xy + R.xy * (vPos.z + THICK * 0.2) / dz;
  vec2 toRipple = p - uRipple.xy;
  float rd = length(toRipple) + 1e-3;
  float ring = sin(rd * 9.0 - uRipple.z * 11.0) * exp(-rd * 1.1) * smoothstep(0.0, 0.25, rd);
  float wave = ring * uRipple.w;
  vec2 q = p + toRipple / rd * wave * 0.05 + liquid(p) * uLiquid * 0.085;
  float cd = outline(p + liquid(p) * uLiquid * 0.03, COVER, COVER_CORNER);
  float aa = fwidth(cd) + 1e-4;
  float inside = (1.0 - smoothstep(-aa, aa, cd)) * face * step(0.0, vNor.z) * uCoverOn;

  vec2 uv = q / (2.0 * COVER) + 0.5;
  vec2 split = uSplit + toRipple / rd * wave * 0.012;
  vec3 print = texture2D(uCover, uv, -0.4).rgb;
  if (abs(uSplit.x) + abs(uSplit.y) + uRipple.w > 0.002) {
    // Red leads, green and blue trail together: coral and aqua ghosts only.
    print.r = mix(texture2D(uCover, uv + split).r, texture2D(uCover, uv + split * 0.5).r, 0.4);
    print.gb = mix(texture2D(uCover, uv - split).gb, texture2D(uCover, uv - split * 0.5).gb, 0.4);
  }
  float luma = dot(print, vec3(0.25, 0.65, 0.1));
  vec3 body = mix(frost * (uTint + 0.35) * 0.9 + print * 0.35, print, 0.95 + 0.05 * smoothstep(0.0, 0.3, luma));
  body *= mix(0.62, 1.0, uFront);

  // Print shadow in the clear rim, then the lit lip of the print.
  glass *= 1.0 - 0.35 * exp(-max(cd, 0.0) * 14.0) * face;
  vec3 col = mix(glass, body, inside);
  col += uLight * 0.35 * (1.0 - smoothstep(0.0, aa * 2.5, abs(cd + aa))) * inside;

  // Reflections: two soft windows that slide as the slab turns.
  vec3 refl = uToView * reflect(V, N);
  float facing = clamp(-dot(V, N), 0.0, 1.0);
  float fresnel = 0.04 + 0.96 * pow(1.0 - facing, 4.0);
  float slide = dot(vPos.xy, vec2(0.30, 0.17)) + refl.x * 1.6 + refl.y * 0.9 - uPointer.x * 0.25;
  float window = smoothstep(0.30, 0.36, slide) * (1.0 - smoothstep(0.40, 0.62, slide))
               + 0.6 * smoothstep(0.72, 0.75, slide) * (1.0 - smoothstep(0.78, 0.83, slide));
  vec3 sky = mix(uHaze * 0.8, uLight, smoothstep(-0.5, 0.9, refl.y));
  col += sky * window * (0.075 + 0.08 * uHover) * face;
  col = mix(col, sky * 0.9, fresnel * 0.45);

  // Bevels: bright top light, tinted bounce from below, a hot line where the far edge catches.
  vec3 nv = normalize(uToView * N);
  float bevel = 1.0 - face;
  float key = pow(max(dot(nv, normalize(vec3(-0.45, 0.8, 0.62))), 0.0), 9.0);
  float bounce = pow(max(dot(nv, normalize(vec3(0.6, -0.75, 0.5))), 0.0), 10.0);
  col += bevel * (uLight * key * 1.5 + mix(uTint, uLight, 0.35) * bounce * 1.1);
  col += bevel * (uTint * 0.10 + sky * pow(1.0 - abs(nv.z), 2.0) * 0.22 * (0.4 + 0.6 * smoothstep(-0.8, 0.8, sin(vPos.y * 1.1 + refl.x * 3.0))));
  // The turn from face to bevel catches a thin continuous line.
  float ridge = 1.0 - smoothstep(0.0, 0.028, abs(d + BEVEL * 0.92));
  col += ridge * step(0.0, vNor.z) * mix(uTint, uLight, 0.6) * (0.22 + 0.5 * smoothstep(-0.2, 1.0, nv.y - nv.x * 0.5));
  col += farBevel * (1.0 - inside) * mix(uTint, uLight, 0.4) * 0.16;

  // Thin film: grating bands steered by view angle, pointer and surface.
  float grain = sin(p.x * 2.1 + sin(p.y * 1.7 + uTime * 0.12) * 1.3) * 0.16;
  float phase = dot(p, vec2(0.17, 0.23)) + V.x * 0.9 - V.y * 0.7 + dot(uPointer, vec2(0.45, 0.3)) + grain + (1.0 - facing) * 1.5;
  vec3 holo = film(phase);
  float sweep = dot(p, vec2(0.26, 0.13)) - uPointer.x * 0.75 - V.x * 1.1;
  float streak = exp(-sweep * sweep * 9.0);
  float gain = streak * 0.045 + (1.0 - uFront) * 0.05;
  col += holo * gain * face * (1.0 - 0.45 * clamp(luma * inside, 0.0, 1.0));
  // On the rim the film colours what is already there instead of fogging it.
  float edge = clamp(swell * 0.7 * (1.0 - inside) + bevel * 0.6, 0.0, 1.0) * (0.6 + 0.4 * uHover);
  col = mix(col, holo * (dot(col, vec3(0.3, 0.55, 0.15)) * 1.55 + 0.07), edge);

  // Pull any stray violet back to neutral.
  col.g += max(0.0, min(col.r, col.b) - col.g);
  col.r = mix(col.r, min(col.r, col.g * 0.72), smoothstep(0.02, 0.22, col.b - col.g));

  // Dissolve when leaving the front of the braid.
  if (uReveal < 0.999) col = mix(texture2D(uScene, screen).rgb, col, uReveal);
  // Alpha below zero marks printed glass, so later passes can keep fog and shafts off it.
  gl_FragColor = vec4(col, mix(1.0, -1.0, uReveal * mix(0.35, 1.0, inside)));
}
`;
