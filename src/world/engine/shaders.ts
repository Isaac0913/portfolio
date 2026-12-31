export const FULLSCREEN_VERT = /* glsl */ `
in vec3 position;
out vec2 vUv;
void main() {
  vUv = position.xy * 0.5 + 0.5;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const HEAD = /* glsl */ `
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 outColor;
`;

/** Full size to quarter: four bilinear taps average a 4x4 block. Bad values stop here. */
export const FIRST_DOWN_FRAG = /* glsl */ `${HEAD}
uniform sampler2D tSrc;
uniform vec2 uTexel;
vec3 clean(vec2 uv) {
  vec3 c = texture(tSrc, uv).rgb;
  bvec3 ok = greaterThanEqual(c, vec3(0.0));
  c = vec3(ok.x ? c.x : 0.0, ok.y ? c.y : 0.0, ok.z ? c.z : 0.0);
  c = min(c, vec3(12.0));
  return c / (1.0 + 0.25 * max(c.r, max(c.g, c.b)));
}
void main() {
  vec3 c = clean(vUv + uTexel * vec2(-1.0, -1.0)) + clean(vUv + uTexel * vec2(1.0, -1.0))
         + clean(vUv + uTexel * vec2(-1.0, 1.0)) + clean(vUv + uTexel * vec2(1.0, 1.0));
  c *= 0.25;
  outColor = vec4(c / max(0.1, 1.0 - 0.25 * max(c.r, max(c.g, c.b))), 1.0);
}`;

export const DOWN_FRAG = /* glsl */ `${HEAD}
uniform sampler2D tSrc;
uniform vec2 uTexel;
void main() {
  vec3 c = texture(tSrc, vUv).rgb * 4.0;
  c += texture(tSrc, vUv + uTexel * vec2(-1.0, -1.0)).rgb;
  c += texture(tSrc, vUv + uTexel * vec2(1.0, -1.0)).rgb;
  c += texture(tSrc, vUv + uTexel * vec2(-1.0, 1.0)).rgb;
  c += texture(tSrc, vUv + uTexel * vec2(1.0, 1.0)).rgb;
  outColor = vec4(c / 8.0, 1.0);
}`;

export const UP_FRAG = /* glsl */ `${HEAD}
uniform sampler2D tSrc;
uniform sampler2D tSharp;
uniform vec2 uTexel;
uniform float uSharp;
void main() {
  vec2 h = uTexel * 0.5;
  vec3 c = texture(tSrc, vUv + vec2(-2.0 * h.x, 0.0)).rgb + texture(tSrc, vUv + vec2(2.0 * h.x, 0.0)).rgb
         + texture(tSrc, vUv + vec2(0.0, -2.0 * h.y)).rgb + texture(tSrc, vUv + vec2(0.0, 2.0 * h.y)).rgb;
  c += 2.0 * (texture(tSrc, vUv + vec2(-h.x, h.y)).rgb + texture(tSrc, vUv + h).rgb
            + texture(tSrc, vUv + vec2(h.x, -h.y)).rgb + texture(tSrc, vUv - h).rgb);
  outColor = vec4(mix(c / 12.0, texture(tSharp, vUv).rgb, uSharp), 1.0);
}`;

/**
 * Light shafts, two chained radial blurs of eight taps (64 effective samples).
 * The first extracts what is bright around the light, the second smooths it and
 * adds slow angular beams so shafts read even through a sparse scene.
 */
export const RAYS_FRAG = /* glsl */ `${HEAD}
uniform sampler2D tSrc;
uniform vec2 uLightPos;
uniform float uAspect;
uniform float uTime;
uniform float uSpan;
uniform float uFirst;
uniform float uDay;
// The offset keeps whole numbers off the wrap of fract, where rounding would tear the noise.
float hash(vec2 p) {
  p = fract(p * vec2(127.1, 311.7) + 0.137);
  p += dot(p, p + 34.5);
  return fract(p.x * p.y);
}
float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
             mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
void main() {
  vec2 toLight = uLightPos - vUv;
  vec2 stepUv = toLight * uSpan / 8.0;
  vec2 uv = vUv;
  vec3 sum = vec3(0.0);
  float w = 1.0;
  float total = 0.0;
  for (int i = 0; i < 8; i++) {
    vec3 c = texture(tSrc, uv).rgb;
    if (uFirst > 0.5) {
      float l = max(c.r, max(c.g, c.b));
      vec2 d = (uLightPos - uv) * vec2(uAspect, 1.0);
      c *= smoothstep(0.12, 0.75, l) * exp(-1.1 * dot(d, d));
      c = min(c, vec3(2.0));
    }
    sum += c * w;
    total += w;
    w *= uFirst > 0.5 ? 0.86 : 1.0;
    uv += stepUv;
  }
  vec3 rays = sum / total;
  float beam = 0.0;
  if (uFirst < 0.5) {
    vec2 d = -toLight * vec2(uAspect, 1.0);
    float dist = length(d);
    vec2 dir = d / max(dist, 1e-3);
    float b = noise(dir * 4.0 + vec2(uTime * 0.05, 3.7)) * noise(dir * 11.0 + vec2(9.1, -uTime * 0.07));
    b += 0.35 * noise(dir * 26.0 + vec2(uTime * 0.09, 1.3)) * b;
    beam = smoothstep(0.12, 0.75, b) * exp(-1.05 * dist) * smoothstep(0.05, 0.6, dist);
  }
  outColor = vec4(rays, beam);
}`;

export const COMPOSITE_FRAG = /* glsl */ `${HEAD}
uniform sampler2D tScene;
uniform sampler2D tBlur;
uniform sampler2D tWide;
uniform sampler2D tRays;
uniform vec3 uGround;
uniform vec3 uHaze;
uniform vec3 uLight;
uniform vec3 uAccent;
uniform vec4 uCalm;
uniform float uCalmStrength;
uniform float uDay;
uniform float uVelocity;
uniform float uRays;
uniform float uIntro;
uniform float uAspect;
uniform float uSeed;
uniform vec2 uPulseAt;
uniform float uPulse;
uniform vec4 uText[4]; // text now on screen: x0, y0, x1, y1; the last is the hero name
uniform vec2 uBar;     // navigation: where the logo ends and the links begin

float hash(vec2 p) {
  vec3 q = fract(vec3(p.xyx) * 0.1031);
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

/** Linear up to the knee, then a shoulder on the peak channel so hue survives. */
vec3 toneMap(vec3 c) {
  float knee = mix(0.5, 0.92, uDay);
  float peak = max(c.r, max(c.g, c.b));
  if (peak > knee) {
    float over = (peak - knee) / (1.0 - knee);
    float mapped = knee + (1.0 - knee) * (1.0 - exp(-over));
    c *= mapped / peak;
    c = mix(c, vec3(mapped), 0.4 * smoothstep(1.2, 7.0, peak));
  }
  return c;
}

vec3 toSrgb(vec3 c) {
  c = clamp(c, 0.0, 1.0);
  return mix(c * 12.92, 1.055 * pow(c, vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

float within(vec4 b, vec2 soft) {
  if (b.z <= b.x) return 0.0;
  vec2 d = max(max(b.xy - vUv, vUv - b.zw), 0.0) / soft;
  return 1.0 - smoothstep(0.0, 1.0, length(d));
}

float warmth(vec3 c) {
  return smoothstep(0.35, 0.85, (c.r - c.b) / max(c.r, 1e-3)) * smoothstep(-0.02, 0.05, (c.r - c.g) / max(c.r, 1e-3));
}

/**
 * Behind text the finished colour keeps its hue and gives up only the light that
 * would cost contrast: a ceiling in the dark worlds, a floor in daylight.
 */
vec3 hush(vec3 c, float amount, float most, float day) {
  float l = dot(c, LUMA);
  float knee = most * 0.4;
  float held = l < knee ? l : knee + (most - knee) * (1.0 - exp(-(l - knee) / (most - knee)));
  float s = held / max(l, 1e-4);
  vec3 dark = max(mix(vec3(l), c, 1.18), 0.0) * s;
  dark.g = mix(dark.g, min(dark.g, dark.r * 0.17), 0.85 * warmth(c));
  float rise = max(0.0, 0.52 - l) / max(1.0 - l, 1e-3);
  vec3 light = mix(c, vec3(1.0), rise);
  return mix(c, mix(dark, light, day), amount);
}

void main() {
  vec2 p = vUv - 0.5;
  float r2 = dot(p, p);
  float speed = abs(uVelocity);

  // Speed pulls the frame outward and a pulse sends one ring of refraction through it.
  vec2 uv = 0.5 + p * (1.0 - 0.05 * speed * (0.35 + 1.6 * r2));
  float ring = 0.0;
  if (uPulse > 0.0) {
    vec2 q = (vUv - uPulseAt) * vec2(uAspect, 1.0);
    float dist = length(q);
    float x = (dist - uPulse * 1.9) * 7.0;
    ring = exp(-x * x) * (1.0 - uPulse);
    uv -= q / max(dist, 1e-3) * vec2(1.0 / uAspect, 1.0) * ring * 0.045;
  }

  // Text region: a soft-edged area where the world drops out of focus.
  // On phones the text sits over the braid itself, so the region works harder there.
  float wideFrame = smoothstep(0.75, 1.15, uAspect);
  vec2 box = abs(vUv - uCalm.xy) - uCalm.zw * mix(0.85, 0.55, wideFrame);
  float calm = uCalmStrength * (1.0 - smoothstep(0.0, 1.0, length(max(box / (uCalm.zw * mix(0.5, 0.9, wideFrame)), 0.0))));

  // Warm against cool only: green travels with blue, so fringes stay coral and aqua.
  // Reading speed keeps the frame crisp; only a flick pulls the colours apart.
  // Printed glass, marked by a negative alpha, splits its own print instead.
  float printed = clamp(-texture(tScene, uv).a, 0.0, 1.0);
  float rush = smoothstep(0.3, 1.0, speed);
  vec2 split = p * (0.0015 + 0.014 * rush) * (0.3 + 2.4 * r2) + vec2(0.0, 0.0045 * rush * sign(uVelocity));
  split *= 1.0 - printed;
  split += p * ring * 0.02;
  vec3 col = vec3(texture(tScene, uv + split).r, texture(tScene, uv - split).gb);

  vec3 blur = texture(tBlur, uv).rgb;
  // A stray invalid pixel in the scene falls back to its surroundings.
  bool sound = all(greaterThanEqual(col, vec3(0.0))) && all(lessThanEqual(col, vec3(1000.0)));
  col = sound ? col : blur;
  vec3 wide = texture(tWide, uv).rgb;
  col = mix(col, blur, calm * 0.5);

  // Fog and shafts stay behind printed glass.
  float open = 1.0 - 0.85 * printed;
  float wideLum = max(wide.r, max(wide.g, wide.b));
  vec3 bloom = blur * smoothstep(0.5, 1.6, max(blur.r, max(blur.g, blur.b))) * 0.2
             + wide * smoothstep(0.25, 1.1, wideLum) * 0.28;
  col += bloom * (1.0 - 0.94 * uDay) * (1.0 - 0.6 * calm) * open;

  // Bright worlds cannot glow by adding light, so colour bleeds into the air around it instead.
  vec3 halo = wide * blur;
  halo /= max(max(halo.r, halo.g), max(halo.b, 1e-3));
  col *= mix(vec3(1.0), halo, uDay * 0.75 * (1.0 - calm));

  vec4 rays = texture(tRays, uv);
  // Shafts carry the world's own colour, so they add light without washing it out.
  vec3 tint = uLight * mix(vec3(1.0), uHaze / max(0.02, max(uHaze.r, max(uHaze.g, uHaze.b))), 0.65);
  vec3 shaft = tint * (max(rays.r, max(rays.g, rays.b)) * 0.4 + rays.a * 1.25);
  float shaftGain = uRays * (1.0 - 0.7 * calm) * open;
  // Falling on coral or amber glass they take its colour, or the glass would turn to clay.
  shaft *= mix(vec3(1.0), col / max(max(col.r, col.g), max(col.b, 1e-3)), 0.85 * warmth(col));
  col += shaft * shaftGain * (1.0 - uDay);
  col = mix(col, vec3(1.0), clamp((rays.a * 0.9 + 0.1) * shaftGain * uDay * 0.5, 0.0, 0.7));

  // The text side of the frame settles towards the world's own ground.
  vec3 quiet = mix(uGround, uHaze, mix(0.22, 0.45, uDay));
  col = mix(col, quiet, calm * mix(0.12, 0.45, uDay));

  // The navigation: only the logo and the links need quiet, so the braid falls in between at full light.
  float bar = smoothstep(0.78, 0.95, vUv.y);
  float side = min(smoothstep(uBar.x, uBar.x + 0.09, vUv.x), 1.0 - smoothstep(uBar.y - 0.07, uBar.y - 0.01, vUv.x));
  bar *= 1.0 - side;
  // Its ink turns dark at one moment on the way into daylight; the ground behind it turns with it.
  float barDay = smoothstep(0.66, 0.74, uDay);
  col = mix(col, mix(col, uHaze, 0.55), barDay * bar * 0.85);

  col += ring * uAccent * 0.5 * (1.0 - uDay);
  col = mix(col, uAccent * 1.15, ring * 0.55 * uDay);
  col *= mix(0.25, 1.0, max(uIntro, uDay));
  col *= 1.0 - 0.35 * r2 * (1.0 - uDay);

  // Grade: deeper shadows and cleaner colour in the dark worlds.
  col = max(col, 0.0);
  float lum = dot(col, LUMA);
  float toe = mix(pow(clamp(lum / 0.2, 0.02, 1.0), 0.22), 1.0, uDay);
  col = max(mix(vec3(lum), col, mix(1.22, 1.08, uDay)) * toe, 0.0);

  // Fire reddens as it dims. Left alone, dark gold would read as brown.
  col.g *= mix(1.0, pow(clamp(lum / 0.3, 0.02, 1.0), 0.42), warmth(col) * (1.0 - uDay) * (1.0 - printed));

  // Overlapping cool and warm glass must never read as violet: green may not be the
  // lowest channel, except in a clear red, which is allowed to lean towards wine.
  col.g = max(col.g, min(col.r, col.b) * mix(0.55, 1.0, smoothstep(0.2, 0.42, col.b / max(col.r, 1e-3))));

  col = toneMap(col);
  vec2 soft = mix(vec2(0.1, 0.08), vec2(0.13, 0.17), wideFrame);
  float read = max(within(uText[0], soft), max(within(uText[1], soft), within(uText[2], soft)));
  // Letters this large need less contrast, so the braid keeps more of its light behind the name.
  col = hush(col, within(uText[3], vec2(0.08, 0.1)), 0.26, uDay);
  col = hush(col, read, 0.125, uDay);
  col = hush(col, bar, 0.125, barDay);
  col = toSrgb(col);
  float g = hash(gl_FragCoord.xy + uSeed) + hash(gl_FragCoord.xy + uSeed + 71.7) - 1.0;
  col += g * mix(0.02, 0.012, uDay);
  outColor = vec4(col, 1.0);
}`;

/** Cross-dissolve between two finished frames, used when motion is reduced. */
export const FADE_FRAG = /* glsl */ `${HEAD}
uniform sampler2D tFrom;
uniform sampler2D tTo;
uniform float uMix;
void main() {
  outColor = vec4(mix(texture(tFrom, vUv).rgb, texture(tTo, vUv).rgb, uMix), 1.0);
}`;
