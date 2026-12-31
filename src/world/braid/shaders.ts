import { BRAID_BOTTOM, BRAID_TOP } from '../types';
import { CORE_ROW, MERGE_Y, PROFILE_BOTTOM, PROFILE_TOP, SAMPLES, STRANDS, TRUNK } from './profile';

const f = (n: number): string => n.toFixed(4);

const UNIFORMS = /* glsl */ `
uniform float uTime, uDepth, uVelocity, uIntro, uDay;
uniform vec2 uPointer, uResolution;
uniform vec3 uGround, uHaze, uLight, uAccent;
uniform vec4 uCalm;
uniform float uCalmStrength;
uniform float uFocus[${STRANDS}];
uniform vec3 uTint[${STRANDS}];
uniform float uFocusAny;
uniform float uFocusRun;
uniform vec3 uMerge;   // height, age in seconds, strength
uniform vec2 uRipple;  // age in seconds, strength
`;

/** Strand centre lines, shared by tubes, filaments and wisps. */
const CURVE = /* glsl */ `
uniform sampler2D uProfile;
uniform vec2 uSide;    // camera right vector on the ground plane
uniform float uFanGap;

vec4 profileAt(float y, float row) {
  float x = clamp((${f(PROFILE_TOP)} - y) / ${f(PROFILE_TOP - PROFILE_BOTTOM)}, 0.0, 1.0) * ${f(SAMPLES - 1)};
  float i = min(floor(x), ${f(SAMPLES - 2)});
  ivec2 p = ivec2(int(i), int(row));
  return mix(texelFetch(uProfile, p, 0), texelFetch(uProfile, p + ivec2(1, 0), 0), x - i);
}

vec3 strandAt(float y, float id, out vec4 p) {
  p = profileAt(y, id);
  p.y += uTime * 0.05;
  vec2 q = vec2(cos(p.y), sin(p.y)) * p.x;
  float k = id - 2.0;
  float bow = sin(y * 0.46 + id * 1.7 + uTime * 0.16) + 0.5 * sin(y * 0.95 + id * 4.1 - uTime * 0.11);
  vec2 fwd = vec2(uSide.y, -uSide.x);
  vec2 fan = uSide * (k * uFanGap + bow * 0.2) + fwd * (sin(id * 2.4 + y * 0.34) * 0.9);
  q = mix(q, fan, p.w);
  float loose = smoothstep(1.2, 2.2, p.x) * (1.0 - p.w) * step(y, -40.0);
  q += loose * 0.22 * vec2(sin(y * 0.9 + id * 2.1 + uTime * 0.3), cos(y * 0.8 + id * 1.3 + uTime * 0.26));
  return vec3(q.x, y, q.y);
}

const float JOIN[${STRANDS}] = float[${STRANDS}](${MERGE_Y.map(f).join(', ')});

float meld(float id, float y) {
  if (id > ${f(CORE_ROW - 0.5)}) return 0.0;
  float j = JOIN[int(id)];
  return smoothstep(j + 6.5, j + 2.4, y);
}

/** Falling front of the entrance: 0 below the tip, 1 once the strand has arrived. */
float grown(float y, float seed, out float tip) {
  float t = clamp(uIntro * 1.25 - seed * 0.25, 0.0, 1.0);
  float front = mix(${f(BRAID_TOP + 6)}, ${f(BRAID_BOTTOM - 8)}, t * t * (1.6 - 0.6 * t));
  float d = y - front;
  tip = exp(-max(d, 0.0) * 0.42) * step(0.0, d) * (1.0 - smoothstep(0.92, 1.0, t));
  return smoothstep(0.0, 3.2, d);
}

/** Bends whatever is near the pointer away from it, in view space. */
vec3 bend(vec3 view, float amount) {
  vec4 clip = projectionMatrix * vec4(view, 1.0);
  vec2 ndc = clip.xy / max(clip.w, 0.001);
  vec2 d = ndc - uPointer;
  d.x *= uResolution.x / uResolution.y;
  float g = exp(-dot(d, d) * 7.0) * step(0.5, clip.w);
  view.xy += normalize(d + vec2(0.0001, 0.0)) * g * amount * (1.0 - exp(-length(d) * 6.0));
  return view;
}
`;

const FILM = /* glsl */ `
const vec3 AQUA = vec3(0.16, 0.86, 0.78);
const vec3 GREEN = vec3(0.30, 0.90, 0.42);
const vec3 GOLD = vec3(1.0, 0.70, 0.20);
const vec3 CORAL = vec3(1.0, 0.30, 0.17);

/** Interference colours, folded back and forth along one warm to cool arc. */
vec3 film(float x) {
  float t = abs(fract(x) * 2.0 - 1.0) * 3.0;
  vec3 c = mix(AQUA, GREEN, clamp(t, 0.0, 1.0));
  c = mix(c, GOLD, clamp(t - 1.0, 0.0, 1.0));
  return mix(c, CORAL, clamp(t - 2.0, 0.0, 1.0));
}
`;

/** Studio lighting evaluated from a direction, in view space, so highlights stay composed as the camera moves. */
const LIGHT = /* glsl */ `${FILM}
float box(float x, float c, float w, float soft) {
  return smoothstep(w + soft, w, abs(x - c));
}

vec3 studio(vec3 d) {
  float h = d.y * 0.5 + 0.5;
  vec3 c = mix(uGround * 0.55, uHaze * mix(0.62, 1.0, uDay), smoothstep(0.2, 1.0, h + d.x * 0.15));
  float back = max(dot(d, vec3(0.30, 0.52, -0.80)), 0.0);
  c += (uHaze * 0.7 + uLight * 0.22) * back * back * back * back * (1.0 - uDay * 0.6);
  float az = atan(d.x, d.z);
  float key = box(az, -0.98, 0.045, 0.05) + 0.35 * box(az, -0.72, 0.012, 0.03);
  key *= smoothstep(-0.62, -0.1, d.y) * smoothstep(0.9, 0.45, d.y);
  float rim = box(az, 2.3, 0.09, 0.08) * box(d.y, 0.1, 0.75, 0.2);
  float low = box(az, 1.15, 0.26, 0.22) * box(d.y, -0.25, 0.42, 0.25);
  float top = smoothstep(0.86, 0.95, d.y);
  vec3 lit = uLight * (key * 9.0 + rim * 1.8 + top * 0.9) + uAccent * low * 1.5;
  c += lit * (1.0 - 0.55 * uDay);
  // Bright surroundings need dark flags to draw the edges of clear glass.
  float flags = max(box(az, 1.9, 0.34, 0.25), box(az, -2.0, 0.42, 0.3)) * uDay;
  c = mix(c, vec3(0.01, 0.16, 0.16), flags * 0.85);
  c = mix(c, vec3(0.92, 0.22, 0.09), low * uDay * 0.75);
  return c;
}

/** Packets of light that run down a strand; y grows upwards. */
float packets(float y, float seed) {
  float a = fract(y * 0.055 + uTime * 0.11 + seed * 0.618);
  float b = fract(y * 0.085 + uTime * 0.19 + seed * 0.37 + 0.4);
  // The front swells in: a sharp one would cut a straight line across the glass.
  return exp(-a * 20.0) * smoothstep(0.0, 0.09, a) * 3.2 + exp(-b * 30.0) * smoothstep(0.0, 0.09, b) * 2.0;
}

float mergeWave(float y) {
  float d = abs(y - uMerge.x);
  float w = d - uMerge.y * 5.0;
  return uMerge.z * (exp(-w * w * 1.4) + exp(-d * d * 0.7) * 0.8) * exp(-uMerge.y * 0.9);
}

/** How far this fragment is inside the text region, in the frame's own terms. */
float quietAt() {
  vec2 uv = gl_FragCoord.xy / uResolution;
  float wide = smoothstep(0.75, 1.15, uResolution.x / uResolution.y);
  vec2 d = max(abs(uv - uCalm.xy) - uCalm.zw * 0.7, 0.0) / (uCalm.zw * 0.6);
  return min(uCalmStrength, 1.0) * (1.0 - smoothstep(0.0, 1.0, length(d))) * mix(0.8, 0.45, wide) * (1.0 - 0.6 * uDay);
}

vec3 aerial(vec3 c, float dist) {
  float a = 1.0 - exp(-pow(max(dist - 13.0, 0.0) * 0.045, 1.35));
  return mix(c, mix(uGround, uHaze, 0.55), a * 0.92);
}
`;

const VARYINGS = /* glsl */ `
varying vec3 vView;
varying vec3 vNormalV;
varying vec3 vTangentV;
varying vec4 vCoord;   // angle, height, tube radius, tip glow
varying vec3 vPlace;   // facing away from the axis, axis to camera, closeness of the ring
flat varying float vId;
flat varying float vSeed;
varying float vMeld;    // 1 once a strand has taken on the trunk's glass
varying float vSink;    // tubes: 0 inside the trunk; threads: weight of the heavier pair
`;

export const tubeVertex = /* glsl */ `
attribute vec3 aInstance; // strand, top of the segment, segment length
${UNIFORMS}${CURVE}${VARYINGS}
void main() {
  float id = aInstance.x;
  float y = aInstance.y - position.y * aInstance.z;
  float ang = position.x * 6.2831853;
  vec4 p, tmp;
  vec3 c = strandAt(y, id, p);
  vec3 t = normalize(strandAt(y + 0.16, id, tmp) - strandAt(y - 0.16, id, tmp));
  vec3 ref = vec3(cos(p.y), 0.0, sin(p.y));
  vec3 n0 = normalize(ref - t * dot(ref, t));
  vec3 b0 = cross(t, n0);
  float seed = id < ${f(CORE_ROW)} ? fract(id * 0.618 + 0.1) : 1.0;
  float tip;
  float g = grown(y, seed, tip);
  c.xz *= 1.0 + (1.0 - g) * 0.7;
  float r = p.z * g;
  float swell = fract(y * 0.055 + uTime * 0.11 + id * 0.618);
  r *= 1.0 + 0.10 * exp(-swell * 16.0) * smoothstep(0.0, 0.07, swell);
  r *= 1.0 + 0.25 * uMerge.z * exp(-abs(y - uMerge.x) * 1.2 - uMerge.y * 1.5);
  if (id < ${f(CORE_ROW)}) r *= 1.0 + 0.16 * uFocus[int(id)] * p.w;
  // Hand-pulled glass is never a perfect cylinder.
  r *= 1.0 + 0.035 * sin(ang * 2.0 + y * 0.7 + id) + 0.03 * sin(y * 1.3 + id * 2.0);
  vec3 n = cos(ang) * n0 + sin(ang) * b0;
  vec4 view = viewMatrix * vec4(c, 1.0);
  view.xyz = bend(view.xyz, 0.95);
  vec3 nv = mat3(viewMatrix) * n;
  view.xyz += nv * r;
  vView = view.xyz;
  vNormalV = nv;
  vTangentV = mat3(viewMatrix) * t;
  vCoord = vec4(ang, y, max(r, 0.001), tip);
  vec2 out2 = c.xz / max(length(c.xz), 0.001);
  vec2 cam2 = normalize(cameraPosition.xz + vec2(0.0001));
  float ringed = smoothstep(2.6, 1.3, p.x / max(p.z, 0.05)) * smoothstep(0.15, 0.6, p.x) * (1.0 - p.w);
  vPlace = vec3(dot(n.xz, out2), dot(out2, cam2), ringed);
  vId = id;
  vSeed = seed;
  vMeld = meld(id, y);
  // A strand joining the trunk dissolves into it instead of ending on its surface.
  vSink = 1.0;
  if (y < -50.0 && id < ${f(CORE_ROW - 0.5)} && abs(id - ${f(TRUNK)}) > 0.5) {
    vec3 trunk = strandAt(y, ${f(TRUNK)}, tmp);
    vSink = smoothstep(0.0, 0.26, length((c + n * r - trunk).xz) - tmp.z * 0.97);
  }
  gl_Position = projectionMatrix * view;
}
`;

export const tubeFragment = /* glsl */ `
${UNIFORMS}${LIGHT}${VARYINGS}

/** Threads drawn on a cylinder inside the glass, hit by the refracted ray. */
float threads(float phase, float sharp) {
  float c = cos(phase);
  float w = fwidth(phase);
  w = min(w, 6.2831853 - w);
  float e = clamp(abs(w) * 0.7, 0.02, 0.8);
  return smoothstep(sharp - e, sharp + e, c) / (1.0 + e * 2.0);
}

void main() {
  float id = vId;
  float y = vCoord.y;
  vec3 V = normalize(-vView);
  vec3 N = normalize(vNormalV);
  vec3 T = normalize(vTangentV - N * dot(vTangentV, N));
  vec3 B = cross(T, N);

  if (id > ${f(CORE_ROW - 0.5)}) {
    float face = max(dot(N, V), 0.0);
    float run = packets(y, 0.3) + 0.35 * sin(y * 2.6 + vCoord.x * 2.0 + uTime) * sin(y * 1.1 - uTime * 0.6);
    vec3 glow = mix(uAccent, uLight, 0.35 + 0.5 * face) * (0.55 + 0.9 * max(run, 0.0));
    glow = mix(glow, uAccent * 0.8, uDay);
    gl_FragColor = vec4(aerial(glow * (0.3 + face), length(vView)), 1.0 - quietAt());
    return;
  }

  // Slow waves in the surface stop the highlights from running dead straight.
  float w1 = sin(y * 2.3 + vCoord.x * 2.0 + id * 1.9 + uTime * 0.22);
  float w2 = sin(y * 4.7 - vCoord.x * 3.0 + id * 4.1);
  N = normalize(N + T * (w1 * 0.05 + w2 * 0.022) + B * (w2 * 0.035));
  float cosi = clamp(dot(N, V), 0.0, 1.0);
  float edge = 1.0 - cosi;
  float fres = 0.05 + 0.95 * edge * edge * edge * edge * edge;

  // Refract into the tube, cross it, leave through the far wall.
  vec3 d = refract(-V, N, 0.67);
  float dn = dot(d, N), db = dot(d, B), dt = dot(d, T);
  float a = max(dn * dn + db * db, 0.0001);
  float chord = -2.0 * dn / a;
  vec2 rear = vec2(1.0 + chord * dn, chord * db);
  vec3 rearN = rear.x * N + rear.y * B;
  vec3 warmDir = refract(d, -rearN, 1.40);
  vec3 coolDir = refract(d, -rearN, 1.56);
  if (dot(warmDir, warmDir) < 0.1) warmDir = reflect(d, -rearN);
  if (dot(coolDir, coolDir) < 0.1) coolDir = reflect(d, -rearN);
  vec3 through = studio(warmDir) * vec3(1.0, 0.45, 0.22) + studio(coolDir) * vec3(0.0, 0.55, 0.78);

  vec3 tint = mix(uTint[int(id)], uTint[${TRUNK}], vMeld);
  float alone = (1.0 - vPlace.z) * (1.0 - vMeld);
  float grey0 = dot(through, vec3(0.3, 0.5, 0.2));
  // Cool light through coral or amber glass would mix to clay, so warm strands pass less of it and glow themselves.
  float warm = smoothstep(0.25, 0.8, tint.r - tint.b) * (1.0 - uDay);
  through = mix(through, (grey0 * 2.3 + 0.085 + 0.20 * vMeld + 0.16 * alone) * tint, 0.78 * (1.0 - uDay) + 0.19 * warm);
  through += tint * tint * warm * (0.10 + 0.16 * cosi * cosi);
  through *= exp(-(1.0 - tint) * chord * mix(0.7, 0.75, uDay));
  // The dark line just inside the silhouette is what makes clear glass read as solid.
  through *= 1.0 - mix(0.70, 0.45, vMeld) * smoothstep(0.42, 0.80, edge);

  // Neighbouring strands shade the inside of the rope; the centre line lights it.
  float shade = mix(1.0, smoothstep(-0.75, 0.55, vPlace.x), vPlace.z);
  float inside = (1.0 - shade);
  through *= 0.16 + 0.84 * shade;

  // Coloured canes twisted inside the glass.
  float rho = 0.60;
  float disc = dn * dn - a * (1.0 - rho * rho);
  vec3 canes = vec3(0.0);
  float n = id < 0.5 ? 9.0 : id < 1.5 ? 11.0 : id < 2.5 ? 7.0 : id < 3.5 ? 8.0 : 6.0;
  float spin = id < 1.5 ? 1.5 : -1.2;
  float hit = smoothstep(0.0, 0.05, disc) * (1.0 - smoothstep(0.3, 0.9, vMeld)) * (abs(id - 2.0) < 0.5 ? smoothstep(-55.5, -51.0, y) : 1.0);
  float root = sqrt(max(disc, 0.0));
  vec2 t2 = vec2(-dn - root, -dn + root) / a;
  vec2 p1 = vec2(1.0 + t2.x * dn, t2.x * db);
  vec2 p2 = vec2(1.0 + t2.y * dn, t2.y * db);
  float turn = y * spin;
  float a1 = vCoord.x + atan(p1.y, p1.x) + (turn + t2.x * dt * spin * min(vCoord.z, 0.4) * (1.0 - 0.8 * vMeld));
  float a2 = vCoord.x + atan(p2.y, p2.x) + (turn + t2.y * dt * spin * min(vCoord.z, 0.4) * (1.0 - 0.8 * vMeld));
  // Fine threads gathered into ribbons, as in Venetian cane work.
  float bands = id < 1.5 ? 2.0 : 3.0;
  float near1 = threads(a1 * n * bands, 0.80) * smoothstep(0.05, 0.45, cos(a1 * bands)) * hit;
  float back1 = threads(a2 * n * bands, 0.80) * smoothstep(0.05, 0.45, cos(a2 * bands)) * hit;
  float run = packets(y, id);
  float focus = uFocus[int(id)];
  float chase = fract((y + 14.0) * 0.045 + uFocusRun);
  run += focus * (exp(-chase * 12.0) * smoothstep(0.0, 0.04, chase) * 1.8 + 0.25);
  run += mergeWave(y) * 1.6 + vCoord.w * 3.0;
  vec3 caneCol = mix(mix(uLight, tint, 0.5), film(id * 0.23 + y * 0.03), 0.6);
  vec3 lit = mix(vec3(1.0), 0.45 + 0.55 * vec3(shade), 0.8);
  float energy = (0.42 + run * 2.6) * mix(1.0, 0.25, smoothstep(-58.5, -62.5, y));
  canes += caneCol * back1 * energy * 0.5;
  vec3 hot = mix(caneCol, uAccent * 1.4, clamp(run, 0.0, 1.0) * (1.0 - uDay) * 0.7);
  canes += hot * near1 * energy;
  through = mix(through, vec3(0.0), (near1 * 0.55 + back1 * 0.25) * mix(0.6, 0.35, uDay));
  vec3 dayCane = mix(vec3(0.0, 0.30, 0.29), vec3(0.93, 0.25, 0.10), step(0.5, mod(id, 2.0)));
  through = mix(through, dayCane, (near1 * 0.8 + back1 * 0.4) * uDay);
  through += canes * lit * (1.0 - uDay * 0.8);

  // Light gathered by the curve of the glass, sliding along the far wall.
  float ca = vCoord.x + atan(rear.y, rear.x);
  // Below the dusk the rate is fixed: the trunk swells, and a rate tied to its width would fold the light into contours.
  float ys = y * mix(0.35, 1.0, smoothstep(0.45, 0.8, vCoord.z) * smoothstep(-32.0, -22.0, y));
  float c1 = sin(ca * 2.0 + ys * 1.7 + uTime * 0.5 + sin(y * 0.9 - uTime * 0.3) * 1.6);
  float c2 = sin(ca * 3.0 - ys * 2.6 + uTime * 0.37 + id);
  float caustic = pow(max(1.0 - abs(c1 + c2 * 0.6), 0.0), 5.0);
  through += mix(uLight, tint, 0.75) * caustic * (0.55 * shade + 0.04) * (1.0 - uDay * 0.7);

  // Body light around a passing packet, and the glow of the centre line.
  through += mix(uAccent, tint, 0.35) * run * (0.08 + 0.75 * exp(-rear.y * rear.y * 5.0)) * (1.0 - uDay * 0.6);
  through += mix(uAccent, uLight, 0.25) * inside * vPlace.z * 0.30 * (1.0 - uDay * 0.5);

  // Surface: mirrored studio, interference at grazing angles, crisp points.
  vec3 R = reflect(-V, N);
  vec3 mirror = studio(R) * mix(1.0, shade, 0.7);
  float gleam = dot(mirror, vec3(0.33));
  mirror = mix(mirror, gleam * (tint * 1.5 + 0.25), warm * 0.7 * (1.0 - smoothstep(1.0, 3.0, gleam)));
  vec3 iris = film(edge * 1.15 + y * 0.045 + id * 0.21 + w1 * 0.05);
  float band = smoothstep(0.52, 0.88, edge);
  vec3 col = through * (1.0 - fres) + mirror * (fres + 0.035 + 0.11 * smoothstep(0.5, 2.0, dot(mirror, vec3(0.33))));
  col += iris * band * (0.30 + 0.7 * dot(mirror, vec3(0.3))) * (0.25 + 0.75 * shade) * (1.0 - uDay);
  vec3 H = normalize(V + normalize(vec3(-0.55, 0.62, 0.62)));
  float sp = pow(max(dot(N, H), 0.0), 420.0);
  col += uLight * sp * 7.0 * shade;

  // Daylight: the rim turns to deep teal with coral breaking through.
  vec3 rimDay = mix(vec3(0.0, 0.17, 0.17), vec3(0.85, 0.20, 0.08), smoothstep(0.2, 0.9, sin(y * 0.5 + id * 1.9 + vCoord.x)) * 0.8);
  col = mix(col, rimDay + mirror * 0.15, uDay * smoothstep(0.35, 0.92, edge) * 0.85);

  // Another strand is chosen: this one turns thin and lets the light behind it through.
  float recede = uFocusAny * (1.0 - focus);
  col *= 1.0 + focus * 0.35;

  col = aerial(col, length(vView));
  // Strands that stand alone let some of the world through; inside the rope they stay solid.
  float clear = 0.12 * alone * (1.0 - smoothstep(0.3, 0.8, edge)) * (1.0 - focus);
  gl_FragColor = vec4(min(col, vec3(12.0)), (1.0 - clear) * (1.0 - recede * 0.72) * (1.0 - quietAt()) * vSink);
}
`;

/** Threads per strand, counted from the first, that are heavier around the hero name. */
const BOLD = 2;

export const filamentVertex = /* glsl */ `attribute vec4 aInstance; // strand, top of the segment, segment length, filament
${UNIFORMS}${CURVE}${VARYINGS}
varying vec3 vRibbon; // offset and half width in pixels, coverage
void main() {
  float id = aInstance.x, k = aInstance.w;
  float y = aInstance.y - position.y * aInstance.z;
  vec4 p, tmp;
  vec3 c = strandAt(y, id, p);
  vec3 dc = (strandAt(y + 0.16, id, tmp) - strandAt(y - 0.16, id, tmp)) / 0.32;
  vec3 t = normalize(dc);
  vec3 ref = vec3(cos(p.y), 0.0, sin(p.y));
  vec3 n0 = normalize(ref - t * dot(ref, t));
  vec3 b0 = cross(t, n0);
  float h = fract(sin(id * 12.9898 + k * 78.233) * 43758.5453);
  float seed = clamp(fract(id * 0.618 + 0.1) + 0.12 + h * 0.2, 0.0, 1.0);
  float tip;
  float g = grown(y, seed, tip);
  c.xz *= 1.0 + (1.0 - g) * 0.7;
  float dir = k < 3.5 ? 1.0 : -1.0;
  float rate = dir * (0.45 + 0.5 * h);
  float a = k * 2.399 + h * 6.0 + y * rate + uTime * 0.12 * dir;
  // Each filament lifts off the glass now and then.
  float lift = 0.5 + 0.5 * sin(y * (0.35 + 0.3 * h) + h * 20.0 + uTime * 0.1);
  lift = lift * lift * lift;
  // A few threads around the hero name are heavier than the rest.
  float bold = step(k, ${f(BOLD - 0.5)}) * smoothstep(-13.0, -10.5, y);
  float fr = p.z * mix(0.018, 0.055, max(h * h, bold * 0.75)) + 0.005;
  float loose = mix(0.34, 0.2, smoothstep(9.0, 3.0, abs(y + 12.0)));
  float orbit = p.z * (1.02 + loose * lift) + fr * 0.4 + (1.0 - g) * 0.25;
  vec3 o = cos(a) * n0 + sin(a) * b0;
  // Where a loop swings into another strand it tapers off instead of being cut by the glass.
  vec3 here = c + o * orbit;
  float turn = (profileAt(y + 0.16, id).y - profileAt(y - 0.16, id).y) / 0.32;
  float free = 1.0;
  for (int s = 0; s < ${STRANDS}; s++) {
    if (abs(float(s) - id) < 0.5) continue;
    vec4 q4;
    vec3 other = strandAt(y, float(s), q4);
    vec3 along = normalize(vec3(-sin(q4.y) * q4.x * turn, 1.0, cos(q4.y) * q4.x * turn) * vec3(1.0 - q4.w, 1.0, 1.0 - q4.w));
    vec3 gap = here - other;
    gap -= along * dot(gap, along);
    free = min(free, smoothstep(0.02, 0.24, length(gap) - q4.z * 1.05));
  }
  fr *= 0.25 + 0.75 * free;
  vec3 q = -sin(a) * n0 + cos(a) * b0;
  vec3 ft = normalize(dc + q * rate * orbit);
  vec4 view = viewMatrix * vec4(c, 1.0);
  view.xyz = bend(view.xyz, 0.95);
  view.xyz += mat3(viewMatrix) * (o * orbit);
  // A ribbon that faces the lens, widened by half a pixel each side for a soft edge.
  float px = max(-view.z, 0.05) * 2.0 / (projectionMatrix[1][1] * uResolution.y);
  float trueWidth = fr / px * smoothstep(0.0, 0.2, g);
  float halfWidth = max(trueWidth, 0.7);
  vec3 tv = normalize(mat3(viewMatrix) * ft);
  vec3 sideways = normalize(cross(tv, -view.xyz) + vec3(0.0001, 0.0, 0.0));
  float across = position.x * 2.0 - 1.0;
  float reach = halfWidth + 0.75;
  view.xyz += sideways * across * reach * px;
  vRibbon = vec3(across * reach, halfWidth, pow(min(trueWidth / halfWidth, 1.0), 0.7) * smoothstep(0.0, 0.5, free));
  vView = view.xyz;
  vNormalV = sideways;
  vTangentV = tv;
  vCoord = vec4(0.0, y, fr, tip);
  vec2 out2 = c.xz / max(length(c.xz), 0.001);
  float ringed = smoothstep(2.6, 1.3, p.x / max(p.z, 0.05)) * smoothstep(0.15, 0.6, p.x) * (1.0 - p.w);
  vPlace = vec3(dot(o.xz, out2), 0.0, ringed);
  // Threads on the inside of the rope would only show as splinters in the gaps.
  vRibbon.z *= mix(1.0, smoothstep(-0.35, 0.3, vPlace.x), ringed);
  vPlace.y = k;
  vSink = bold;
  // Strands that have joined the trunk leave most of their threads behind.
  if (abs(id - 2.0) > 0.5) vRibbon.z *= 1.0 - smoothstep(0.1 + h * 0.7, 0.35 + h * 0.7, meld(id, y));
  vId = id;
  vSeed = h;
  gl_Position = projectionMatrix * view;
  // Sit clear of the facets of the tube it is wound around.
  gl_Position.z -= 0.0012 * gl_Position.w;
}
`;

export const filamentFragment = /* glsl */ `${UNIFORMS}${LIGHT}${VARYINGS}
varying vec3 vRibbon;
void main() {
  float a = clamp(vRibbon.y + 0.5 - abs(vRibbon.x), 0.0, 1.0) * vRibbon.z;
  if (a < 0.01) discard;
  float off = clamp(vRibbon.x / vRibbon.y, -1.0, 1.0);
  float y = vCoord.y;
  float shade = mix(1.0, smoothstep(-0.7, 0.4, vPlace.x), vPlace.z);
  // Highlights keep a width of at least a pixel, so a thin thread never breaks into dots.
  float soft = 0.05 + 0.36 / (vRibbon.y * vRibbon.y);
  float key = exp(-(off + 0.38) * (off + 0.38) / soft) / (1.0 + soft * 2.0);
  float low = exp(-(off - 0.62) * (off - 0.62) / (soft * 0.8));
  float slide = 0.5 + 0.5 * sin(y * 1.1 + vSeed * 20.0 + uTime * 0.25);
  slide *= slide;
  vec3 hue = mix(film(vSeed * 1.7 + y * 0.02), vPlace.y < 0.5 ? vec3(1.0, 0.13, 0.05) : vec3(1.0, 0.5, 0.05), vSink);
  vec3 body = mix(hue, uLight, 0.15);
  float run = packets(y * 1.3, vSeed * 9.0 + vId);
  float focus = uFocus[int(vId)];
  run += mergeWave(y) + vCoord.w * 3.0 + focus * 0.5;
  vec3 col = body * (0.14 + 0.5 * vSink + run * 1.6) * (1.0 - 0.55 * off * off) + uHaze * 0.25 * (1.0 - vSink);
  col += mix(uLight, hue + 0.25, 0.6 * vSink) * key * (0.25 + 1.3 * slide) + hue * low * 0.4;
  col *= 0.25 + 0.75 * shade;
  vec3 day = mix(vec3(0.0, 0.26, 0.25), vec3(0.92, 0.24, 0.09), step(0.55, vSeed));
  col = mix(col, day * (1.2 - 0.6 * off * off) + vec3(key * 0.35), uDay * 0.9);
  float recede = uFocusAny * (1.0 - focus);
  col = aerial(col, length(vView));
  gl_FragColor = vec4(min(col, vec3(4.0)), a * (1.0 - recede * 0.8) * (1.0 - quietAt()));
}
`;

export const fibreVertex = /* glsl */ `
attribute vec4 aSeed;  // angle, petal ring, length, random
${UNIFORMS}${FILM}
uniform vec2 uSide;
varying vec3 vRibbon;  // offset and half width in pixels, coverage
varying vec3 vColor;
const float START = -62.6;

vec3 turn(vec3 v, vec3 axis, float a) {
  return v * cos(a) + cross(axis, v) * sin(a) + axis * dot(axis, v) * (1.0 - cos(a));
}

vec3 path(float s, float open) {
  float ang = aSeed.x, ring = aSeed.y, len = aSeed.z, rnd = aSeed.w;
  // Petals: fibres crowd towards five axes and reach furthest along them.
  float petal = cos((ang + ring * 0.63) * 5.0);
  float reach = mix(0.35, 7.4, ring) * len * (0.72 + 0.28 * petal);
  float r0 = 0.88 * sqrt(rnd);
  float curl = mix(-3.4, 2.6, ring);
  vec2 a = vec2(r0, START);
  vec2 b = vec2(r0 * 0.7 + 0.05, -69.4);
  vec2 c = vec2(mix(0.5, reach * 0.52, open), mix(-71.5, -71.4 - ring * 0.3 - curl * 0.5, open));
  vec2 d = vec2(mix(0.55 + rnd * 0.6, reach, open), mix(-77.0, -71.6 + curl * 0.9 + rnd * 0.8, open));
  float k = 1.0 - s;
  vec2 q = a * k * k * k + b * 3.0 * k * k * s + c * 3.0 * k * s * s + d * s * s * s;
  float th = ang + (s * 1.9 - 0.5) * (1.0 - 0.45 * open) + 0.14 * sin(uTime * 0.13) * (0.4 + ring);
  float free = s * s;
  th += free * 0.07 * sin(uTime * 0.55 + rnd * 30.0 + s * 4.0);
  q.y += free * 0.16 * sin(uTime * 0.7 + rnd * 17.0 + ang * 2.0);
  if (uRipple.y > 0.001) {
    float w = s * 7.0 - uRipple.x * 5.5;
    float hump = exp(-w * w * 0.9) * uRipple.y;
    q.y += hump * 1.1 * free;
    q.x += hump * 0.6 * s;
  }
  vec3 v = vec3(cos(th) * q.x, q.y, sin(th) * q.x);
  // The head of the flower turns to face the viewer.
  vec3 pivot = vec3(0.0, -68.4, 0.0);
  float lean = smoothstep(0.35, 0.85, s) * 0.12 * open;
  return pivot + turn(v - pivot, vec3(uSide.x, 0.0, uSide.y), -lean);
}

void main() {
  float s = position.y;
  float open = smoothstep(5.05, 5.95, uDepth);
  open = open * open * (3.0 - 2.0 * open);
  float e = 0.012;
  vec3 here = path(s, open);
  vec4 v = viewMatrix * vec4(here, 1.0);
  vec4 v2 = viewMatrix * vec4(path(s + e, open), 1.0);
  vec4 c1 = projectionMatrix * v;
  vec4 c2 = projectionMatrix * v2;
  vec2 dir = (c2.xy / c2.w - c1.xy / c1.w) * uResolution;
  dir = dir / max(length(dir), 0.0001);
  float px = max(c1.w, 0.05) * 2.0 / (projectionMatrix[1][1] * uResolution.y);
  float tipAt = (s - 0.985) / 0.008;
  float bead = exp(-tipAt * tipAt) * step(0.5, aSeed.w);
  float w = mix(0.02, 0.016, s) * (0.6 + 0.8 * aSeed.w) + bead * 0.034;
  float wpx = w / px;
  float shown = clamp(wpx, 1.25, 14.0);
  float grow = smoothstep(0.75, 1.0, uIntro);
  c1.xy += vec2(-dir.y, dir.x) * position.x * (shown + 1.0) * c1.w / uResolution;
  float w2 = s * 7.0 - uRipple.x * 5.5;
  float wave = exp(-w2 * w2 * 0.9) * uRipple.y + bead;
  float rnd = aSeed.w;
  vec3 lightDir = normalize(vec3(uSide.x * -0.7, 0.35, uSide.y * -0.7));
  float facing = dot(normalize(vec3(here.x, 0.001, here.z)), lightDir) * 0.5 + 0.5;
  float light = mix(0.45 + 0.55 * sqrt(rnd), 1.0, smoothstep(0.5, 0.9, s)) * mix(0.35 + 0.8 * facing, 1.0, smoothstep(0.35, 0.8, s));
  float phase = fract(s * 0.9 - uTime * 0.16 + rnd * 7.0);
  float run = exp(-phase * 14.0) * smoothstep(0.0, 0.05, phase);
  vec3 dark = mix(film(0.02 + rnd * 0.25 + s * 0.42), uLight, 0.2) * light * 0.58;
  dark += uLight * run * 1.4 + wave * mix(uAccent, uLight, 0.4) * 1.6;
  // On a bright ground the stems are deep teal; the rings of petals run aqua, gold, coral outwards.
  float ringAt = aSeed.y + (rnd - 0.5) * 0.22;
  vec3 stem = mix(vec3(0.0, 0.25, 0.27), vec3(0.0, 0.62, 0.53), smoothstep(0.2, 0.6, s + rnd * 0.2 - 0.1)) * (0.45 + 0.75 * light);
  vec3 tip = mix(vec3(0.0, 0.62, 0.50), vec3(1.0, 0.52, 0.03), smoothstep(0.24, 0.42, ringAt));
  tip = mix(tip, vec3(1.0, 0.15, 0.045), smoothstep(0.50, 0.72, ringAt));
  vec3 day = mix(stem, tip, smoothstep(0.40, 0.85, s + (rnd - 0.5) * 0.3));
  day = mix(day, tip * 1.05, clamp(wave + run * 0.5, 0.0, 1.0));
  vColor = min(mix(dark, day, uDay), vec3(8.0));
  float thin = min(wpx / shown, 1.0);
  float alpha = mix(thin * 0.75, pow(thin, 0.6), uDay) * grow;
  alpha *= smoothstep(0.0, 0.10, s - 0.22 * fract(rnd * 13.7)) * (1.0 - smoothstep(14.0, 34.0, c1.w));
  vRibbon = vec3(position.x * (shown + 1.0) * 0.5, shown * 0.5, alpha);
  gl_Position = c1;
}
`;

export const fibreFragment = /* glsl */ `
varying vec3 vRibbon;
varying vec3 vColor;
void main() {
  float across = abs(vRibbon.x);
  float off = across / (vRibbon.y + 0.5);
  float a = clamp(vRibbon.y + 0.5 - across, 0.0, 1.0) * vRibbon.z;
  // Rounder towards the middle, so each fibre reads as a thread of glass.
  gl_FragColor = vec4(vColor * (1.12 - 0.4 * off * off), a);
}
`;
