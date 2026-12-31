import {
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NoBlending,
  ShaderMaterial,
  Vector2,
  Vector3,
  WebGLRenderTarget,
} from 'three';
import type { Frame, Layer, Tier, WorldContext } from '../types';
import { FULLSCREEN_VERT, NOISE_2D } from './glsl';
import { FRONT_GLSL, createMoodUniforms, setMoods } from './moods';
import { ScreenPass, fullscreenTriangle } from './screenPass';
import { Wake } from './wake';

/** Pixel budget (square root of) for the pattern pass and the lighting pass. Independent of dpr. */
const BUDGET: Record<Tier, { field: number; light: number }> = {
  low: { field: 250, light: 400 },
  mid: { field: 370, light: 620 },
  high: { field: 560, light: 960 },
};

/** Each world's pattern: rgba = fold height, brightness, tint A, tint B. Origin of the climb, then source. */
const PATTERNS: readonly { origin: number; call: string; source: string }[] = [
  {
    origin: 0,
    call: 'surfaceLight(p, axis, uTime)',
    source: /* glsl */ `
// Seen from below: a bright rippled ceiling of water with shafts falling out of it.
vec4 surfaceLight(vec2 p, vec2 axis, float t) {
  vec2 src = vec2(axis.x * 0.75 + 0.12, 0.98);
  vec2 d = p - src;
  float r = length(d);
  float bend = fbm2(p * 1.4 + vec2(uTurn, -t * 0.05));
  float a = atan(d.x, -d.y);
  float shafts = noise(vec2(a * 5.5 + bend * 0.5 + uTurn, t * 0.06)) + 0.55 * noise(vec2(a * 15.0 + bend * 0.7, 9.0 - t * 0.09));
  shafts = smoothstep(-0.12, 0.62, shafts) * exp(-r * 0.95);
  float up = max(p.y + 0.12, 0.02);
  float z = 0.55 / up;
  vec2 q = vec2((p.x - src.x * 0.4) * z * 1.5 + uTurn, z * 2.1 + t * 0.12);
  float w = fbm2(q + vec2(0.0, t * 0.1));
  float rip = fbm3(q * 1.25 + vec2(w * 1.5, w - t * 0.08));
  float ceiling = smoothstep(0.02, 0.5, up);
  float web = pow(1.0 - min(abs(rip) * 2.3, 1.0), 3.0) * ceiling;
  float open = exp(-dot(d * vec2(0.8, 1.5), d * vec2(0.8, 1.5)) * 2.0);
  float body = 0.16 + 0.22 * bend + 0.3 * smoothstep(-0.6, 0.6, p.y);
  return vec4(rip * 0.5 * ceiling + bend * 0.5, body + shafts * 1.25 + web * (0.25 + open) + open * 0.45,
    shafts * 0.6 + web * 0.35 + 0.15, web * open * 0.7 + shafts * open * 0.35);
}`,
  },
  {
    origin: 1,
    call: 'closeFolds(p, uTime)',
    source: /* glsl */ `
// Broad satin seen from very near: few, long, overlapping folds.
vec4 closeFolds(vec2 p, float t) {
  vec2 q = mat2(0.86, 0.5, -0.5, 0.86) * p;
  q.x += uTurn;
  vec2 w = vec2(fbm2(q * 0.75 + vec2(0.0, t * 0.05)), fbm2(q * 0.75 + vec2(5.2, 1.3 - t * 0.04)));
  float s = q.x * 5.2 + w.x * 5.5 + 1.2 * sin(q.y * 1.5 + w.y * 3.0 + t * 0.08);
  float fold = sin(s) + 0.32 * sin(s * 2.3 + w.y * 4.0);
  fold += 0.11 * sin(s * 6.3 + w.x * 8.0) * smoothstep(-0.2, 0.4, w.y);
  float h = 0.5 + 0.38 * fold;
  float crease = smoothstep(0.55, 0.0, h);
  return vec4(h, 0.12 + 0.62 * h * h + 0.25 * w.y, smoothstep(0.35, 1.0, h) * 0.6 + 0.1, crease * smoothstep(0.0, 0.5, w.x) * 0.55);
}`,
  },
  {
    origin: 2,
    call: 'duskBands(p, axis, uTime)',
    source: /* glsl */ `
// Strata of haze, each ridge lit along its rim by a low sun behind the braid.
vec4 duskBands(vec2 p, vec2 axis, float t) {
  float sun = exp(-dot((p - vec2(axis.x, 0.08)) * vec2(0.85, 1.9), (p - vec2(axis.x, 0.08)) * vec2(0.85, 1.9)) * 2.4);
  float streak = fbm3(vec2(p.x * 0.9 + uTurn + t * 0.02, p.y * 5.5 + noise(p * 1.4 + uTurn) * 1.6));
  float tone = 0.34 + 0.3 * streak * smoothstep(-0.3, 0.4, p.y) + sun * 0.95;
  float gold = sun * 0.7 + max(streak, 0.0) * 0.5 * sun, red = 0.5 + 0.6 * max(streak, 0.0);
  float h = streak * 0.4;
  for (int i = 0; i < 5; i++) {
    float k = float(i);
    float x = p.x * (0.75 + k * 0.22) + uTurn * (0.6 + k * 0.35) + k * 7.7;
    float line = 0.27 - k * 0.165 + 0.17 * fbm2(vec2(x, k * 3.1 + t * 0.025)) + 0.02 * k * noise(vec2(x * 5.0, t * 0.05));
    float below = line - p.y;
    float mask = smoothstep(-0.006, 0.012, below);
    float rim = exp(-max(below, 0.0) * (24.0 - k * 2.0)) * mask;
    float lit = 0.25 + 0.9 * sun + 0.25 * exp(-abs(p.x - axis.x) * 1.4);
    float fog = exp(-max(below, 0.0) * 5.5);
    float veil = 0.3 - k * 0.062;
    tone = mix(tone, veil + fog * 0.2 * lit + rim * lit * 0.75, mask * 0.86);
    gold = mix(gold, rim * lit * 0.8, mask * 0.85);
    red = mix(red, 0.15 + fog * 0.75 * lit, mask * 0.8);
    h = mix(h, below * 0.5, mask * 0.6);
  }
  return vec4(h, tone, red, gold);
}`,
  },
  {
    origin: 3,
    call: 'deepWeb(p, axis, uTime)',
    source: /* glsl */ `
// A drifting net of refracted light over slow blue masses.
vec4 deepWeb(vec2 p, vec2 axis, float t) {
  vec2 q = p * 1.0 + vec2(uTurn, 0.0);
  float mass = fbm3(q * 0.9 + vec2(t * 0.03, t * 0.02));
  vec2 w = vec2(fbm2(q * 1.5 + t * 0.05), fbm2(q * 1.5 + vec2(8.3, -t * 0.04)));
  vec2 c = q * 5.2 + w * 2.1;
  float net = noise(c * 0.55 + w);
  float ridge = 1.0 - min(abs(noise(c * 0.62 + w * 1.5 + vec2(t * 0.1, 0.0)) + 0.35 * noise(c * 1.3 - vec2(0.0, t * 0.13))) * 3.4, 1.0);
  float ridge2 = 1.0 - min(abs(net + 0.3 * noise(c * 1.15 + 4.0 + t * 0.08)) * 3.6, 1.0);
  float lines = pow(ridge, 6.0) * 1.3 + pow(ridge2, 7.0) * 0.9 + ridge * ridge2 * 0.5;
  float near = exp(-abs(p.x - axis.x) * 1.5);
  float lit = smoothstep(-0.35, 0.55, mass + 0.3 * near - 0.04);
  return vec4(mass * 0.8 + lines * 0.02, 0.12 + lit * 0.5 + near * 0.22 + lines * lit * (0.35 + 0.65 * near),
    lines * lit * 0.55 + near * lit * 0.12, lit * 0.35);
}`,
  },
  {
    origin: 5,
    call: 'emberBillows(p, axis, uTime)',
    source: /* glsl */ `
// Heat rising in heaped billows, lit from beneath.
vec4 emberBillows(vec2 p, vec2 axis, float t) {
  vec2 q = vec2(p.x * 1.25 + uTurn, p.y * 1.05 - t * 0.075);
  vec2 w = vec2(fbm3(q * 1.1), fbm3(q * 1.1 + vec2(3.7, 9.2 - t * 0.04)));
  vec2 v = q * 1.35 + w * 1.25;
  float a = abs(noise(v)), b = abs(noise(TURN * v + 2.0)), c = abs(noise(TURN * TURN * v + 5.0 - t * 0.05));
  float bulge = 1.0 - (a * 1.5 + b * 0.75 + c * 0.38);
  float heat = smoothstep(0.75, -0.75, p.y + 0.25 * w.x + 0.22 * abs(p.x - axis.x));
  float seam = pow(clamp(a * 1.7 + b * 0.7, 0.0, 1.0), 1.4);
  float tone = 0.04 + smoothstep(0.2, 0.95, bulge) * (0.1 + 0.95 * heat);
  return vec4(bulge * 0.62, tone, (1.0 - seam) * (0.55 + 0.75 * heat) + 0.15, pow(max(bulge, 0.0), 3.0) * heat * heat * 1.0);
}`,
  },
  {
    origin: 6,
    call: 'daySilk(p, axis, uTime)',
    source: /* glsl */ `
// White silk lifted by air: long fine folds, colour only pooling in the creases.
vec4 daySilk(vec2 p, vec2 axis, float t) {
  vec2 c = p - vec2(axis.x, -0.15);
  vec2 q = vec2(p.x * 0.8 + p.y * 0.55 + uTurn, p.y * 0.9 - p.x * 0.35);
  vec2 w = vec2(fbm2(q * 0.9 + vec2(t * 0.04, 0.0)), fbm2(q * 0.9 + vec2(2.8, 6.1 + t * 0.03)));
  float s = q.y * 8.5 + w.x * 4.6 + q.x * 1.3 + t * 0.06;
  float fold = sin(s + 0.7 * sin(s + w.y * 3.0)) * 0.58 + sin(s * 2.6 + w.y * 6.0) * 0.24;
  // Fine pleats that open and close along the cloth.
  fold += sin(s * 7.0 + w.x * 11.0) * 0.13 * smoothstep(-0.25, 0.4, w.y);
  float h = 0.5 + 0.5 * fold;
  float crease = smoothstep(0.5, 0.0, h);
  float open = exp(-dot(c, c) * 1.6);
  return vec4(h, 0.35 + 0.6 * h + open * 0.3, crease * (0.4 + 0.8 * max(w.y, 0.0)) * smoothstep(0.3, 0.0, w.x), crease * smoothstep(0.0, 0.34, w.x) + open * 0.1);
}`,
  },
];

/** Pattern pass for one crossing. Only its two worlds are compiled in, which keeps start-up short. */
function fieldFragment(from: number, to: number): string {
  const worlds = from === to ? [from] : [from, to];
  const sample = (w: number): string => {
    const { origin, call } = PATTERNS[w];
    // Distant air climbs the frame as the camera descends.
    return call.replace('(p,', `(p - vec2(0.0, (uDepth - ${origin}.0) * 0.6),`);
  };
  return /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform float uTime, uDepth, uAspect, uTurn;
uniform float uCross;
uniform vec2 uAxis;
${NOISE_2D}
${FRONT_GLSL}
${worlds.map((w) => PATTERNS[w].source).join('\n')}

void main() {
  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  vec2 axis = (uAxis - 0.5) * vec2(uAspect, 1.0);
  float m = 0.0;
  if (uCross > 0.0) m = smoothstep(-0.025, 0.025, frontLine(p, uCross, fbm4(p * 1.5 + vec2(uTurn, uTime * 0.05))));
  vec4 f = vec4(0.0);
  if (m < 0.999) f += (1.0 - m) * ${sample(from)};
  if (m > 0.001) f += m * ${sample(to)};
  outColor = f;
}`;
}

// Lighting pass: reads the pattern as a height map and shades it like cloth.
const LIGHT_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uField, uWake;
uniform vec2 uFieldSize, uAxis;
uniform float uAspect, uIntro, uCalmStrength, uTime, uTurn, uCross;
uniform float uWorld[2];
uniform vec3 uGround[2], uHaze[2], uLight[2], uTintA[2], uTintB[2];
uniform vec3 uSeam;
uniform vec4 uCloth[2]; // relief, gloss, sheen, glow
uniform vec4 uCalm;
${NOISE_2D}
${FRONT_GLSL}

// Cubic B-spline in four bilinear reads: no grid facets in the highlights.
vec4 smoothField(vec2 uv) {
  vec2 x = uv * uFieldSize - 0.5, f = fract(x);
  x -= f;
  vec2 f2 = f * f, f3 = f2 * f;
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  vec2 w1 = (4.0 - 6.0 * f2 + 3.0 * f3) / 6.0;
  vec2 w3 = f3 / 6.0;
  vec2 w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3;
  vec2 a = (x - 0.5 + w1 / g0) / uFieldSize, b = (x + 1.5 + w3 / g1) / uFieldSize;
  return g0.y * (g0.x * texture(uField, a) + g1.x * texture(uField, vec2(b.x, a.y)))
       + g1.y * (g0.x * texture(uField, vec2(a.x, b.y)) + g1.x * texture(uField, b));
}

struct Air {
  float day;
  vec3 ground, haze, light, tintA, tintB;
  vec4 cloth;
};

vec3 shade(Air a, vec4 f, vec2 slope, vec2 p, vec2 axis, float calm, float energy) {
  vec3 n = normalize(vec3(-slope * a.cloth.x, 1.6));
  vec3 l = normalize(vec3(axis.x - p.x, 0.65 - p.y * 0.4, 0.75));
  float diffuse = clamp(dot(n, l), 0.0, 1.0);
  float sheen = pow(max(dot(n, normalize(l + vec3(0.0, 0.0, 1.0))), 0.0), a.cloth.y) * a.cloth.z;

  if (a.day > 0.5) {
    // Daylight: colour is taken out of white, never added to it.
    float fold = clamp((1.0 - f.x) * 0.7 + (1.0 - diffuse) * 1.0 - 0.3, 0.0, 1.0) * (1.0 - 0.6 * calm);
    vec3 c = mix(vec3(0.985, 1.0, 0.99), mix(a.ground, a.tintA, 0.5) * 0.95, fold);
    c = mix(c, a.tintA, clamp(f.z * 0.5, 0.0, 1.0) * (1.0 - 0.6 * calm));
    c = mix(c, a.tintB, clamp(f.w, 0.0, 1.0) * (1.0 - 0.7 * calm));
    return c + sheen * 0.16;
  }

  // Dark worlds: light is added over the ground.
  float tone = f.y * (0.5 + 0.85 * diffuse);
  vec2 g = (p - axis) * vec2(1.7, 0.75);
  float glow = exp(-dot(g, g) * 2.2) * a.cloth.w;
  float body = clamp(tone, 0.0, 1.6) * (1.0 - 0.5 * calm);
  float hush = 1.0 - 0.85 * calm;
  vec3 c = mix(a.ground, a.haze, min(body, 1.0));
  c += a.haze * max(body - 1.0, 0.0) * 0.8;
  c += a.tintA * f.z * tone * 0.55 * hush;
  c += a.tintB * f.w * (0.25 + tone) * 0.7 * hush;
  c += a.light * sheen * tone * 0.9 * hush;
  c += mix(a.haze * 1.4 + a.tintA * 0.35, a.light, 0.12) * glow * (0.35 + tone) * hush;
  c *= 1.0 - 0.38 * smoothstep(0.45, 1.05, length(p * vec2(0.75, 1.0) - axis * 0.35));
  c *= 1.0 - 0.15 * calm;
  return c + a.tintA * energy * tone * 0.3;
}

void main() {
  vec3 wake = texture(uWake, vUv).xyz;
  vec2 uv = vUv - wake.xy * vec2(1.0 / uAspect, 1.0) * 0.055;
  vec2 e = 1.5 / uFieldSize;
  vec4 f = smoothField(uv);
  float hx = smoothField(uv + vec2(e.x, 0.0)).x - f.x;
  float hy = smoothField(uv + vec2(0.0, e.y)).x - f.x;
  vec2 slope = vec2(hx / (e.x * uAspect), hy / e.y);

  vec2 p = (vUv - 0.5) * vec2(uAspect, 1.0);
  vec2 axis = (uAxis - 0.5) * vec2(uAspect, 1.0);
  float calm = min(uCalmStrength, 1.0) * smoothstep(1.7, 0.4, length((vUv - uCalm.xy) / max(uCalm.zw, 1e-3)));

  float m = 0.0, rim = 0.0, seam = 0.0;
  if (uCross > 0.0) {
    vec2 q = (uv - 0.5) * vec2(uAspect, 1.0);
    float d = frontLine(q, uCross, fbm4(q * 1.5 + vec2(uTurn, uTime * 0.05)));
    rim = exp(-abs(d) * 16.0);
    // Divide by the slope so the edge keeps one width however the noise bends it.
    d /= clamp(length(vec2(dFdx(d) / dFdx(q.x), dFdy(d) / dFdy(q.y))), 0.7, 6.0);
    m = smoothstep(-0.011, 0.011, d);
    seam = max(exp(-abs(d) * 95.0), step(abs(d), 0.0075) * 0.8) * (0.6 + 0.55 * smoothstep(-0.3, 0.45, noise(q * 3.0 + vec2(uTurn, uTime * 0.12))));
  }
  vec3 col = vec3(0.0);
  if (m < 0.999) {
    Air a = Air(step(4.5, uWorld[0]), uGround[0], uHaze[0], uLight[0], uTintA[0], uTintB[0], uCloth[0]);
    col += (1.0 - m) * (shade(a, f, slope, p, axis, calm, wake.z) + uTintA[0] * rim * 0.28 * (0.3 + f.y));
  }
  if (m > 0.001) {
    Air b = Air(step(4.5, uWorld[1]), uGround[1], uHaze[1], uLight[1], uTintA[1], uTintB[1], uCloth[1]);
    col += m * (shade(b, f, slope, p, axis, calm, wake.z) + uTintA[1] * rim * 0.3 * (1.0 - b.day));
  }
  // The edge itself burns out to one clean colour.
  col = mix(col, uSeam, min(seam, 1.0));
  outColor = vec4(max(col * (0.25 + 0.75 * uIntro), 0.0), 1.0);
}`;

const SHOW_FRAG = /* glsl */ `
precision highp float;
in vec2 vUv;
out vec4 outColor;
uniform sampler2D uMap;
void main() {
  vec3 c = texture(uMap, vUv).rgb;
  // Interleaved gradient noise, scaled to one 8-bit step of the final image in linear light.
  float d = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5;
  c += d * (sqrt(max(c, 0.0)) * 0.009 + 0.0004);
  outColor = vec4(max(c, 0.0), 1.0);
}`;

export function createAtmosphere(ctx: WorldContext): Layer {
  const u = ctx.uniforms;
  const mood = createMoodUniforms();
  const wake = Wake.acquire(ctx);
  const pass = new ScreenPass();
  const budget = BUDGET[ctx.tier];

  const options = { type: HalfFloatType, depthBuffer: false, minFilter: LinearFilter, magFilter: LinearFilter };
  const field = new WebGLRenderTarget(4, 4, options);
  const light = new WebGLRenderTarget(4, 4, options);

  const axis = { value: new Vector2(0.5, 0.5) };
  const aspect = { value: 1 };
  const turn = { value: 0 };
  const state = { glslVersion: GLSL3, vertexShader: FULLSCREEN_VERT, blending: NoBlending, depthTest: false, depthWrite: false };

  const fieldUniforms = { uTime: u.uTime, uDepth: u.uDepth, uAspect: aspect, uTurn: turn, uCross: mood.cross, uAxis: axis };
  const fields = new Map<number, ShaderMaterial>();
  /** The pattern program for the two worlds now loaded in the mood uniforms. */
  function fieldMaterial(): ShaderMaterial {
    const [from, to] = mood.world.value;
    const key = from * 8 + to;
    let material = fields.get(key);
    if (!material) {
      material = new ShaderMaterial({ ...state, fragmentShader: fieldFragment(from, to), uniforms: fieldUniforms });
      fields.set(key, material);
    }
    return material;
  }
  const lightMaterial = new ShaderMaterial({
    ...state,
    fragmentShader: LIGHT_FRAG,
    uniforms: {
      uField: { value: field.texture },
      uWake: wake.texture,
      uFieldSize: { value: new Vector2(4, 4) },
      uAxis: axis,
      uAspect: aspect,
      uTime: u.uTime,
      uTurn: turn,
      uIntro: u.uIntro,
      uWorld: mood.world,
      uCross: mood.cross,
      uCloth: mood.cloth,
      uSeam: mood.seam,
      uGround: mood.ground,
      uHaze: mood.haze,
      uLight: mood.light,
      uTintA: mood.tintA,
      uTintB: mood.tintB,
      uCalm: u.uCalm,
      uCalmStrength: u.uCalmStrength,
    },
  });
  const showMaterial = new ShaderMaterial({ ...state, fragmentShader: SHOW_FRAG, uniforms: { uMap: { value: light.texture } } });

  const mesh = new Mesh(fullscreenTriangle(), showMaterial);
  mesh.name = 'atmosphere';
  mesh.frustumCulled = false;
  mesh.renderOrder = -1000;

  const probe = new Vector3();
  let sizedFor = 0;
  let azimuth = 0;
  let started = false;
  let disposed = false;

  function fit(ratio: number): void {
    // Mobile browser bars nudge the aspect while scrolling; ignore small changes.
    if (Math.abs(ratio - sizedFor) < sizedFor * 0.04) return;
    sizedFor = ratio;
    const k = Math.sqrt(ratio);
    field.setSize(Math.round(budget.field * k), Math.round(budget.field / k));
    light.setSize(Math.round(budget.light * k), Math.round(budget.light / k));
    (lightMaterial.uniforms.uFieldSize.value as Vector2).set(field.width, field.height);
  }

  function follow(): void {
    const { camera } = ctx;
    const e = camera.matrixWorld.elements;
    // Aim the light at the braid: the axis point level with the camera, in screen space.
    probe.set(0, e[13], 0).project(camera);
    const ahead = probe.z < 1;
    const x = ahead ? Math.min(1.15, Math.max(-0.15, probe.x * 0.5 + 0.5)) : 0.5;
    const y = ahead ? Math.min(0.85, Math.max(0.15, probe.y * 0.5 + 0.5)) : 0.5;
    const az = Math.atan2(e[12], e[14]);
    if (!started) {
      started = true;
      axis.value.set(x, y);
      azimuth = az;
    } else {
      axis.value.set(axis.value.x + (x - axis.value.x) * 0.2, axis.value.y + (y - axis.value.y) * 0.2);
      const step = az - azimuth;
      azimuth += step - Math.round(step / (Math.PI * 2)) * Math.PI * 2;
    }
    turn.value = -azimuth * 0.55 - u.uPointer.value.x * 0.025;
  }

  return {
    object: mesh,
    pass: 'scene',
    update(frame: Frame) {
      fit(frame.aspect);
      wake.update(frame);
      follow();
      aspect.value = frame.aspect;
      setMoods(frame.depth, mood);
      pass.render(ctx.renderer, fieldMaterial(), field);
      pass.render(ctx.renderer, lightMaterial, light);
    },
    async warm(depth) {
      const compile = (at: number): Promise<unknown> => {
        setMoods(at, mood);
        return pass.compile(ctx.renderer, fieldMaterial(), field);
      };
      await Promise.all([compile(depth), pass.compile(ctx.renderer, lightMaterial, light), wake.warm()]);
      // The other crossings follow one at a time while the visitor is already looking.
      const rest = async (): Promise<void> => {
        for (let at = 0.5; at < 6 && !disposed; at++) await compile(at);
      };
      void rest();
    },
    dispose() {
      wake.release();
      pass.dispose();
      field.dispose();
      light.dispose();
      disposed = true;
      fields.forEach((m) => m.dispose());
      lightMaterial.dispose();
      showMaterial.dispose();
      mesh.geometry.dispose();
    },
  };
}
