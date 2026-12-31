import {
  AddEquation,
  BufferAttribute,
  BufferGeometry,
  CustomBlending,
  GLSL3,
  Group,
  LineSegments,
  OneFactor,
  OneMinusSrcAlphaFactor,
  Points,
  ShaderMaterial,
} from 'three';
import { bus } from '../../core/bus';
import type { Frame, Layer, Tier, WorldContext } from '../types';
import { FLOW_3D } from './glsl';
import { FRONT_GLSL, createMoodUniforms, setMoods } from './moods';
import { Wake } from './wake';

const COUNT: Record<Tier, number> = { low: 15000, mid: 60000, high: 140000 };
const STREAKS: Record<Tier, number> = { low: 3500, mid: 12000, high: 24000 };
/** Height of the repeating volume that travels with the camera. */
const SPAN = 24;
const BOX = 26;
/** Helical ribbons: turns per span (signed), radius, hue. */
const STREAMS = [
  { turns: 1, radius: 3.0, hue: 0.12 },
  { turns: -1, radius: 3.7, hue: 0.7 },
  { turns: 2, radius: 4.5, hue: 0.44 },
  { turns: -2, radius: 5.6, hue: 0.92 },
] as const;
const CLOUDS = 11;

const VERT = /* glsl */ `
#define SPAN ${SPAN.toFixed(1)}
#define BOX ${BOX.toFixed(1)}
// Cylinder coordinates round the braid: angle, height, radius. Ambient dust: x, y, z in a box.
in vec4 aLook; // size, hue, seed, fleck
in vec4 aPath; // twist, speed, ambient, tail
uniform float uTime, uDepth, uVelocity, uIntro, uCross, uCalmStrength, uAspect, uFocus, uPulse, uDensity;
uniform vec2 uResolution;
uniform float uWorld[2];
uniform vec3 uLight[2], uAccent[2], uTintA[2], uTintB[2];
uniform vec4 uCalm;
uniform sampler2D uWake;
out vec4 vColor;
out vec4 vShape; // softness, fleck, spin, flip
out float vDay;
${FRONT_GLSL}
${FLOW_3D}

void main() {
  float size = aLook.x, hue = aLook.y, seed = aLook.z, fleck = aLook.w;
  float ambient = aPath.z;
  vec3 eye = cameraPosition;

  float y = mod(position.y + aPath.y * uTime - eye.y + 0.5 * SPAN, SPAN) - 0.5 * SPAN;
  float edge = smoothstep(0.5, 0.36, abs(y) / SPAN);
  y += eye.y;

  float r = position.z;
  float angle = position.x + aPath.x * y + uTime * 0.05 / (0.4 + r * 0.18) + uDepth * 0.35;
  vec3 p = vec3(sin(angle) * r, y, cos(angle) * r);
  vec3 around = vec3(mod(position.x - eye.x, BOX) - 0.5 * BOX + eye.x, y, mod(position.z - eye.z, BOX) - 0.5 * BOX + eye.z);
  p = mix(p, around, ambient);

  // Large rolls folded into themselves, then fine curl noise: clouds tear into filaments.
  float loose = aPath.x != 0.0 ? 0.42 : 1.0;
  vec3 q = p * 0.34 + vec3(0.0, uTime * 0.045, uTime * 0.03);
  p += swirl(q + 0.85 * swirl(q * 1.7 + 4.0)) * 0.62 * loose;
  p += curl(p * 0.42 + vec3(0.0, -uTime * 0.05, 7.0)) * 0.7 * loose;

  // Leave the glass itself clear.
  float axisDist = length(p.xz);
  p.xz *= max(axisDist, 2.3 + seed * 0.7) / max(axisDist, 1e-3);

  // Arrival: everything is thrown out of the core of the braid.
  float go = clamp(uIntro * 1.7 - seed * 0.7, 0.0, 1.0);
  float burst = go * go * (3.0 - 2.0 * go);
  float whirl = (1.0 - burst) * 2.6;
  vec3 thrown = vec3(cos(whirl) * p.x + sin(whirl) * p.z, p.y, cos(whirl) * p.z - sin(whirl) * p.x);
  p = mix(vec3(0.0, mix(eye.y + 2.5, p.y, 0.3), 0.0), thrown, burst + 0.22 * sin(go * 3.14159) * (1.0 - go));

  // A pulse is a shell of light running outward.
  float shell = exp(-pow((length(p - vec3(0.0, eye.y - 6.0, 0.0)) - uPulse * 11.0) * 0.8, 2.0)) * exp(-uPulse * 1.1);
  p += normalize(p - vec3(0.0, eye.y - 6.0, 0.0)) * shell * 0.9;

  // Tail end of a streak: where the point was a moment ago relative to the lens.
  p.y -= aPath.w * uVelocity * (1.1 + 1.6 * seed);

  vec4 view = viewMatrix * vec4(p, 1.0);
  float dist = max(-view.z, 0.01);
  gl_Position = projectionMatrix * view;

  vec2 screen = gl_Position.xy / max(gl_Position.w, 0.01);
  vec3 wake = textureLod(uWake, screen * 0.5 + 0.5, 0.0).xyz * step(0.0, -view.z);
  float reach = clamp(uFocus / dist, 0.35, 2.2) * (0.6 + 0.8 * seed);
  gl_Position.xy += wake.xy * vec2(1.0 / uAspect, 1.0) * 0.4 * reach * gl_Position.w;

  float unit = uResolution.y / 900.0;
  float focal = uResolution.y * 0.5 * projectionMatrix[1][1];
  float sharp = max(size * focal / dist, 1.15 * unit);
  float blur = abs(1.0 / dist - 1.0 / uFocus) * 48.0 * unit;
  blur = min(blur, (seed > 0.985 ? 40.0 : 1.6 + 2.4 * fract(seed * 37.0)) * unit);
  float px = min(sharp + blur * (1.0 - 0.7 * fleck), 64.0 * unit);
  gl_PointSize = max(px, 1.0);

  float fade = pow(sharp / px, 1.1) * smoothstep(0.7, 2.6, dist) * edge * smoothstep(34.0, 15.0, dist);
  vec2 c = (screen * 0.5 + 0.5 - uCalm.xy) / max(uCalm.zw, 1e-3);
  float calm = min(uCalmStrength, 1.0) * smoothstep(1.6, 0.6, length(c));
  fade *= 1.0 - 0.86 * calm;
  fade *= smoothstep(0.0, 0.12, go) * uDensity;

  // Each speck belongs to whichever world it is in, not to a blend of both.
  int w = frontLine(screen * 0.5 * vec2(uAspect, 1.0), uCross, seed - 0.5) > 0.0 && uCross > 0.0 ? 1 : 0;
  vec3 light = w == 1 ? uLight[1] : uLight[0], accent = w == 1 ? uAccent[1] : uAccent[0];
  vec3 tintA = w == 1 ? uTintA[1] : uTintA[0], tintB = w == 1 ? uTintB[1] : uTintB[0];
  float isDay = step(4.5, w == 1 ? uWorld[1] : uWorld[0]);

  float twinkle = 0.72 + 0.28 * sin(uTime * (0.6 + seed * 1.7) + seed * 90.0);
  vec3 night = mix(light, tintA, smoothstep(0.24, 0.36, hue));
  night = mix(night, accent, smoothstep(0.54, 0.62, hue));
  night = mix(night, tintB, smoothstep(0.78, 0.86, hue));
  night *= (1.95 + 1.0 * fleck) * twinkle;
  // Pigment on white.
  vec3 day = mix(vec3(0.0, 0.38, 0.35), vec3(0.0, 0.64, 0.54), smoothstep(0.2, 0.4, hue));
  day = mix(day, vec3(0.80, 0.07, 0.022), smoothstep(0.52, 0.58, hue));
  day = mix(day, vec3(0.90, 0.36, 0.03), smoothstep(0.86, 0.9, hue));
  vec3 color = mix(night * (1.0 + wake.z * 1.6 + shell * 3.0 + (1.0 - go) * 1.5), day, isDay);

  float alpha = clamp(fade * mix(0.9, 0.8, isDay), 0.0, 1.0);
#ifdef STREAK
  alpha *= smoothstep(0.03, 0.4, abs(uVelocity)) * (1.0 - aPath.w) * 0.85;
#else
  if (alpha < 0.004) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
#endif
  vDay = isDay;
  vColor = vec4(color, alpha);
  vShape = vec4(clamp(blur / px, 0.0, 1.0), fleck, seed * 40.0 + uTime * (0.3 + seed), cos(uTime * (0.7 + seed * 1.3) + seed * 60.0));
}`;

const POINT_FRAG = /* glsl */ `
precision highp float;
in vec4 vColor;
in vec4 vShape;
out vec4 outColor;
in float vDay;
void main() {
  vec2 p = gl_PointCoord * 2.0 - 1.0;
  float shape, shine = 1.0;
  if (vShape.y > 0.5) {
    // A flake turning over: narrow edge-on, bright as it faces the light.
    float s = sin(vShape.z), c = cos(vShape.z);
    p = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    float flip = 0.16 + 0.84 * abs(vShape.w);
    p.y = p.y / (0.72 * flip) + 0.35 * p.x * p.x;
    shape = 1.0 - smoothstep(0.78, 0.98, length(p));
    shine = 0.45 + 1.5 * pow(abs(vShape.w), 10.0) + 0.35 * p.x;
    shine = mix(shine, 1.0, vDay * 0.8);
  } else {
    float d = length(p);
    float disc = (1.0 - smoothstep(0.84, 1.0, d)) * (0.72 + 0.4 * smoothstep(0.55, 0.9, d));
    shape = mix(1.0 - smoothstep(0.35, 1.0, d), disc, vShape.x * vShape.x);
  }
  float a = vColor.a * shape;
  if (a < 0.002) discard;
  // Premultiplied: alpha 0 adds light, alpha 1 lays pigment over the scene.
  outColor = vec4(vColor.rgb * shine * a, a * vDay);
}`;

const STREAK_FRAG = /* glsl */ `
precision highp float;
in vec4 vColor;
out vec4 outColor;
in float vDay;
void main() {
  outColor = vec4(vColor.rgb * vColor.a, vColor.a * vDay);
}`;

/** Small seeded generator, so every visit gets the same composed clouds. */
function generator(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Cloud {
  x: number;
  y: number;
  z: number;
  spread: number;
  hue: number;
}

interface Swarm {
  place: Float32Array;
  look: Float32Array;
  path: Float32Array;
}

function scatter(count: number): Swarm {
  const random = generator(20817);
  const gauss = () => Math.sqrt(-2 * Math.log(1 - random())) * Math.cos(Math.PI * 2 * random());
  const place = new Float32Array(count * 3);
  const look = new Float32Array(count * 4);
  const path = new Float32Array(count * 4);

  const clouds: Cloud[] = [];
  for (let i = 0; i < CLOUDS; i++) {
    const angle = i * 2.399963;
    const radius = 3.9 + random() * 6.5;
    clouds.push({
      x: Math.sin(angle) * radius,
      y: ((i + random() * 0.6) / CLOUDS) * SPAN,
      z: Math.cos(angle) * radius,
      spread: 0.75 + random() * 0.8,
      hue: ((i * 5) % 13) / 13,
    });
  }

  for (let i = 0; i < count; i++) {
    const roll = random();
    const seed = random();
    let hue: number;
    let size = 0.0115 + 0.022 * Math.pow(random(), 4);
    let fleck = 0;
    if (roll < 0.44) {
      // Streams: helical ribbons whose twist closes exactly over one span.
      const stream = STREAMS[Math.floor(random() * STREAMS.length)];
      const side = Math.sign(stream.turns);
      // Heavy-tailed cross-section: a dense thread with stray dust round it.
      const stray = 0.035 + 0.22 * Math.pow(random(), 4);
      place[i * 3] = stream.hue * Math.PI * 2 + (gauss() * stray * 4) / stream.radius;
      place[i * 3 + 1] = random() * SPAN;
      place[i * 3 + 2] = stream.radius + gauss() * stray * 2.2;
      path[i * 4] = (stream.turns * Math.PI * 2) / SPAN;
      path[i * 4 + 1] = -side * (0.3 + random() * 0.45);
      hue = stream.hue + gauss() * 0.06;
    } else if (roll < 0.92) {
      const cloud = clouds[Math.floor(random() * clouds.length)];
      const spread = cloud.spread * (0.3 + 1.3 * Math.pow(random(), 3));
      const x = cloud.x + gauss() * spread;
      const z = cloud.z + gauss() * spread;
      place[i * 3] = Math.atan2(x, z);
      place[i * 3 + 1] = cloud.y + gauss() * spread * 1.5;
      place[i * 3 + 2] = Math.hypot(x, z);
      path[i * 4 + 1] = 0.05;
      hue = cloud.hue + gauss() * 0.07;
    } else {
      place[i * 3] = random() * BOX;
      place[i * 3 + 1] = random() * SPAN;
      place[i * 3 + 2] = random() * BOX;
      path[i * 4 + 1] = -0.06 - random() * 0.12;
      path[i * 4 + 2] = 1;
      hue = random() < 0.7 ? random() * 0.5 : random();
    }
    if (random() < 0.012) {
      fleck = 1;
      size = 0.024 + random() * 0.04;
    }
    look[i * 4] = size;
    look[i * 4 + 1] = Math.min(1, Math.max(0, hue));
    look[i * 4 + 2] = seed;
    look[i * 4 + 3] = fleck;
  }
  return { place, look, path };
}

function toPoints(swarm: Swarm): BufferGeometry {
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(swarm.place, 3));
  geometry.setAttribute('aLook', new BufferAttribute(swarm.look, 4));
  geometry.setAttribute('aPath', new BufferAttribute(swarm.path, 4));
  return geometry;
}

/** The first `count` particles again as line segments, second vertex flagged as the tail. */
function toStreaks(swarm: Swarm, count: number): BufferGeometry {
  const place = new Float32Array(count * 6);
  const look = new Float32Array(count * 8);
  const path = new Float32Array(count * 8);
  for (let i = 0; i < count; i++) {
    for (let end = 0; end < 2; end++) {
      const v = i * 2 + end;
      for (let c = 0; c < 3; c++) place[v * 3 + c] = swarm.place[i * 3 + c];
      for (let c = 0; c < 4; c++) look[v * 4 + c] = swarm.look[i * 4 + c];
      for (let c = 0; c < 3; c++) path[v * 4 + c] = swarm.path[i * 4 + c];
      path[v * 4 + 3] = end;
    }
  }
  return toPoints({ place, look, path });
}

export function createParticles(ctx: WorldContext): Layer {
  const u = ctx.uniforms;
  const count = COUNT[ctx.tier];
  const mood = createMoodUniforms();
  const wake = Wake.acquire(ctx);
  const swarm = scatter(count);

  const uniforms = {
    uTime: u.uTime,
    uDepth: u.uDepth,
    uVelocity: u.uVelocity,
    uIntro: u.uIntro,
    uCalm: u.uCalm,
    uCalmStrength: u.uCalmStrength,
    uResolution: u.uResolution,
    uWorld: mood.world,
    uCross: mood.cross,
    uLight: mood.light,
    uAccent: mood.accent,
    uWake: wake.texture,
    uTintA: mood.tintA,
    uTintB: mood.tintB,
    uAspect: { value: 1 },
    uFocus: { value: 10 },
    uPulse: { value: 9 },
    // Fewer points on small tiers carry a little more light each.
    uDensity: { value: ctx.tier === 'low' ? 1.35 : ctx.tier === 'mid' ? 1 : 0.8 },
  };

  const shared = {
    glslVersion: GLSL3,
    vertexShader: VERT,
    uniforms,
    transparent: true,
    depthTest: true,
    depthWrite: false,
    blending: CustomBlending,
    blendEquation: AddEquation,
    blendSrc: OneFactor,
    blendDst: OneMinusSrcAlphaFactor,
  } as const;
  const pointMaterial = new ShaderMaterial({ ...shared, fragmentShader: POINT_FRAG });
  const streakMaterial = new ShaderMaterial({ ...shared, fragmentShader: STREAK_FRAG, defines: { STREAK: '' } });

  const points = new Points(toPoints(swarm), pointMaterial);
  const streaks = new LineSegments(toStreaks(swarm, STREAKS[ctx.tier]), streakMaterial);
  const group = new Group();
  group.name = 'particles';
  for (const item of [points, streaks]) {
    item.frustumCulled = false;
    item.renderOrder = 50;
    group.add(item);
  }

  const offPulse = bus.on('contact:pulse', () => {
    if (!ctx.reducedMotion) uniforms.uPulse.value = 0;
  });

  return {
    object: group,
    pass: 'scene',
    update(frame: Frame) {
      wake.update(frame);
      setMoods(frame.depth, mood);
      uniforms.uAspect.value = frame.aspect;
      const e = ctx.camera.matrixWorld.elements;
      uniforms.uFocus.value = Math.max(4, Math.hypot(e[12], e[14]) - 1.5);
      uniforms.uPulse.value = Math.min(9, uniforms.uPulse.value + frame.dt);
      streaks.visible = Math.abs(frame.velocity) > 0.03;
    },
    dispose() {
      offPulse();
      wake.release();
      points.geometry.dispose();
      streaks.geometry.dispose();
      pointMaterial.dispose();
      streakMaterial.dispose();
    },
  };
}
