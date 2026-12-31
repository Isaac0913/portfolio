import {
  Color,
  NoToneMapping,
  PerspectiveCamera,
  Scene,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
} from 'three';
import { bus, dropWebgl, env, onEnvChange } from '../../core';
import { snapDepth } from '../snap';
import {
  DEPTH_STEP,
  PROJECT_DEPTH_END,
  PROJECT_DEPTH_START,
  type Frame,
  type Layer,
  type Tier,
  type WorldContext,
  type WorldHandle,
  type WorldUniforms,
} from '../types';
import { applyCalm } from './calm';
import { cameraAt, cameraFovAt, cameraRollAt, portraitAmount } from './camera';
import { createGovernor } from './governor';
import { applyPalette } from './palette';
import { createPasses } from './passes';

export interface LayerFactory {
  name: string;
  create(ctx: WorldContext): Layer;
}

const INTRO_SECONDS = 4.4;
const PULSE_SECONDS = 1.6;
const STILL_TIME = 14;
const DISSOLVE_MS = 420;
const WARM_CAP_MS = 6000;
/** A lost context that has not come back by now is treated as gone. */
const RESTORE_MS = 2500;
const REST_MS = 160;

/** Glass is only near the camera around the projects; elsewhere its pass is skipped. */
const GLASS_FROM = PROJECT_DEPTH_START - 1.3;
const GLASS_TO = PROJECT_DEPTH_END + 1.3;

const NOOP: WorldHandle = { ready: Promise.resolve(), dispose: () => undefined };

function pickTier(): Tier {
  if (env.isTouch || Math.min(window.innerWidth, window.innerHeight) < 600) return 'low';
  return env.integratedGpu || env.lowPower ? 'mid' : 'high';
}

function createUniforms(): WorldUniforms {
  return {
    uTime: { value: 0 },
    uDepth: { value: 0 },
    uVelocity: { value: 0 },
    uPointer: { value: new Vector2() },
    uIntro: { value: 0 },
    uGround: { value: new Color() },
    uHaze: { value: new Color() },
    uLight: { value: new Color() },
    uAccent: { value: new Color() },
    uDay: { value: 0 },
    uResolution: { value: new Vector2(1, 1) },
    uCalm: { value: new Vector4(0.25, 0.4, 0.3, 0.4) },
    uCalmStrength: { value: 1 },
    uScene: { value: null },
    uSceneBlur: { value: null },
  };
}

const damp = (from: number, to: number, rate: number, dt: number): number =>
  from + (to - from) * (1 - Math.exp(-rate * dt));

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export function createWorld(canvas: HTMLCanvasElement, factories: readonly LayerFactory[]): WorldHandle {
  let renderer: WebGLRenderer;
  try {
    renderer = new WebGLRenderer({
      canvas,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    console.warn('[world] WebGL is unavailable', err);
    dropWebgl();
    return NOOP;
  }
  renderer.toneMapping = NoToneMapping;
  renderer.autoClear = false;
  renderer.info.autoReset = false;

  const tier = pickTier();
  const uniforms = createUniforms();
  const camera = new PerspectiveCamera(46, 1, 0.1, 140);
  const ctx: WorldContext = { renderer, camera, uniforms, tier, reducedMotion: env.reducedMotion };
  const passes = createPasses(renderer, uniforms, tier === 'low' ? 2 : 4);

  // Phones set the name too small to be crossed.

  const scene = new Scene();
  const glassScene = new Scene();
  const layers: { name: string; layer: Layer }[] = [];
  function buildLayers(): void {
    for (const { name, create } of factories) {
      try {
        const layer = create(ctx);
        layers.push({ name, layer });
        (layer.pass === 'glass' ? glassScene : scene).add(layer.object);
      } catch (err) {
        console.warn(`[world] layer "${name}" could not start and was skipped`, err);
      }
    }
  }

  function dropLayers(): void {
    for (const { layer } of layers) {
      layer.object.removeFromParent();
      layer.dispose();
    }
    layers.length = 0;
  }

  buildLayers();

  const dprCap = tier === 'high' ? 1.5 : 1.25;
  const governor = createGovernor(1, 0.6, 1);
  let width = 1;
  let height = 1;
  let aspect = 1;
  let canvasDpr = 1;

  // The page may have been scrolled, or have opened, while this was still loading.
  let depthTarget = Math.min(6, Math.max(0, bus.last('world:depth')?.depth ?? 0));
  let depth = depthTarget;
  let jump = true;
  let velocity = 0;
  let time = 0;
  let ignited = bus.fired('hero:ignite');
  let intro = 0;
  let introTime = 0;
  let pulse = 0;
  let raf = 0;
  let last = 0;
  let alive = true;
  let lost = false;
  let lostTimer = 0;
  let restTimer = 0;
  let ready = false;

  const pointer = new Vector2();
  const pos = new Vector3();
  const target = new Vector3();
  const light = new Vector3();
  const frame: Frame = { dt: 0, time: 0, depth: 0, velocity: 0, aspect: 1 };

  function applySize(): void {
    const dpr = canvasDpr * governor.scale;
    const w = Math.max(2, Math.round(width * dpr));
    const h = Math.max(2, Math.round(height * dpr));
    passes.setSize(w, h);
    uniforms.uResolution.value.set(w, h);
    for (const { layer } of layers) layer.resize?.(width, height, dpr);
  }

  function measure(): void {
    width = Math.max(1, canvas.clientWidth || window.innerWidth);
    height = Math.max(1, canvas.clientHeight || window.innerHeight);
    aspect = width / height;
    const logo = document.querySelector('.nav-mark')?.getBoundingClientRect();
    const links = document.querySelector('.nav-links')?.getBoundingClientRect();
    const linked = links !== undefined && links.width > 0;
    passes.state.bar.set(linked && logo ? logo.right / width : 1, linked ? links.left / width : 1);
    canvasDpr = Math.min(window.devicePixelRatio || 1, dprCap);
    renderer.setPixelRatio(canvasDpr);
    renderer.setSize(width, height, false);
    applySize();
  }

  function placeCamera(): void {
    cameraAt(depth, aspect, pos, target, camera.up);
    const px = uniforms.uPointer.value.x;
    const py = uniforms.uPointer.value.y;
    camera.position.copy(pos);
    // The intro is one long arrival: the camera sinks in from above and behind.
    const away = 1 - intro;
    camera.position.x += pos.x * away * 0.45;
    camera.position.z += pos.z * away * 0.45;
    camera.position.y += away * 3.2;
    camera.lookAt(target);
    // Parallax: slide in the image plane, then look back at the same point.
    camera.translateX(px * 0.55);
    camera.translateY(py * 0.32);
    camera.lookAt(target);
    camera.rotateZ(cameraRollAt(depth, aspect) - velocity * 0.05 + away * 0.12 - px * 0.012);
    camera.fov = cameraFovAt(depth, aspect) + Math.abs(velocity) * 7 + away * 8;
    camera.aspect = aspect;
    camera.updateProjectionMatrix();
    camera.updateMatrixWorld();
  }

  function placeLight(): void {
    const day = uniforms.uDay.value;
    const hero = 1 - smooth(0.25, 0.9, depth);
    const s = passes.state;
    s.aspect = aspect;
    // Far behind the braid as seen from the camera: high in the dark worlds,
    // down inside the open fibres in daylight.
    const y = -DEPTH_STEP * depth;
    const reach = 1.1;
    light.set(-pos.x * reach, y + 11 + 8 * hero * (1 - day) - 13 * day, -pos.z * reach);
    // Lean across the frame so shafts rake through the strands, not straight at us.
    const len = Math.hypot(pos.x, pos.z) || 1;
    const lean = (1 - day) * (1 - portraitAmount(aspect)) * 2.5;
    light.x += (pos.z / len) * lean;
    light.z -= (pos.x / len) * lean;
    light.project(camera);
    s.lightPos.set(
      Math.min(1.5, Math.max(-0.5, light.x * 0.5 + 0.5)),
      Math.min(1.5, Math.max(-0.5, light.y * 0.5 + 0.5)),
    );
    s.rays = (0.28 + 0.72 * Math.max(hero, day)) * (0.2 + 0.8 * intro);
    s.pulse = pulse;
    if (pulse > 0) {
      light.set(0, y - 1.5, 0).project(camera);
      s.pulseAt.set(light.x * 0.5 + 0.5, light.y * 0.5 + 0.5);
    }
  }

  function updateLayers(dt: number): void {
    uniforms.uTime.value = time;
    uniforms.uDepth.value = depth;
    uniforms.uVelocity.value = velocity;
    uniforms.uIntro.value = intro;
    applyPalette(depth, uniforms);
    applyCalm(depth, aspect, uniforms, ctx.reducedMotion);
    placeCamera();
    placeLight();
    frame.dt = dt;
    frame.time = time;
    frame.depth = depth;
    frame.velocity = velocity;
    frame.aspect = aspect;
    for (let i = layers.length - 1; i >= 0; i--) {
      const { name, layer } = layers[i];
      try {
        layer.update(frame);
      } catch (err) {
        console.warn(`[world] layer "${name}" failed and was removed`, err);
        layer.object.removeFromParent();
        layers.splice(i, 1);
      }
    }
  }

  function visibleGlass(): Scene | null {
    if (depth < GLASS_FROM || depth > GLASS_TO) return null;
    return glassScene.children.some((o) => o.visible) ? glassScene : null;
  }

  function tick(now: number): void {
    raf = 0;
    if (!alive || lost || document.hidden || ctx.reducedMotion) return;
    raf = requestAnimationFrame(tick);
    const elapsed = last ? now - last : 16.7;
    last = now;
    if (governor.tick(elapsed)) applySize();
    const dt = Math.min(0.05, elapsed / 1000);
    time += dt;

    const before = depth;
    depth = jump ? depthTarget : damp(depth, depthTarget, 11, dt);
    if (Math.abs(depth - depthTarget) < 1e-5) depth = depthTarget;
    const speed = jump ? 0 : (depth - before) / Math.max(dt, 1e-3);
    jump = false;
    velocity = damp(velocity, Math.tanh(speed * 0.75), 7, dt);
    if (Math.abs(velocity) < 1e-4) velocity = 0;

    if (ignited && intro < 1) {
      introTime = Math.min(1, introTime + dt / INTRO_SECONDS);
      intro = 1 - (1 - introTime) ** 3;
    }
    if (pulse > 0) {
      pulse += dt / PULSE_SECONDS;
      if (pulse >= 1) pulse = 0;
    }
    const p = uniforms.uPointer.value;
    // Without a mouse the view still breathes a little.
    const tx = env.isTouch ? Math.sin(time * 0.23) * 0.4 : pointer.x;
    const ty = env.isTouch ? Math.sin(time * 0.31) * 0.3 : pointer.y;
    p.set(damp(p.x, tx, 3.2, dt), damp(p.y, ty, 3.2, dt));

    renderer.info.reset();
    updateLayers(dt);
    passes.render(scene, visibleGlass(), camera);
  }

  // Reduced motion: no loop. A change of section draws one still and dissolves to it.
  let stillQueued = 0;
  let stillDepth = Number.NaN;
  let fadeStart = 0;

  function dissolve(now: number): void {
    stillQueued = 0;
    if (!alive || lost || !ctx.reducedMotion) return;
    if (fadeStart === 0) fadeStart = now;
    const t = Math.min(1, (now - fadeStart) / DISSOLVE_MS);
    passes.dissolve(t * t * (3 - 2 * t));
    if (t < 1) stillQueued = requestAnimationFrame(dissolve);
  }

  function drawStill(): void {
    stillQueued = 0;
    if (!alive || lost || !ready) return;
    const first = Number.isNaN(stillDepth);
    depth = snapDepth(depthTarget);
    stillDepth = depth;
    velocity = 0;
    pulse = 0;
    intro = 1;
    time = STILL_TIME;
    uniforms.uPointer.value.set(0, 0);
    // One long step lets eased values inside the layers arrive at once.
    updateLayers(1);
    const w = Math.round(width * canvasDpr);
    const h = Math.round(height * canvasDpr);
    passes.hold(scene, visibleGlass(), camera, w, h);
    fadeStart = 0;
    if (first) passes.dissolve(1);
    else stillQueued = requestAnimationFrame(dissolve);
  }

  const textBoxes = passes.state.text;
  function setText(boxes: Float32Array): void {
    let changed = false;
    textBoxes.forEach((v, i) => {
      const o = i * 4;
      changed ||= v.x !== boxes[o] || v.y !== boxes[o + 1] || v.z !== boxes[o + 2] || v.w !== boxes[o + 3];
      v.fromArray(boxes, o);
    });
    if (!changed || !ctx.reducedMotion) return;
    // A still keeps its place; once the page rests it is lit again for where the text now is.
    window.clearTimeout(restTimer);
    restTimer = window.setTimeout(requestStill, REST_MS);
  }

  function requestStill(): void {
    if (!ctx.reducedMotion || !ready) return;
    cancelAnimationFrame(stillQueued);
    stillQueued = requestAnimationFrame(drawStill);
  }

  function start(): void {
    if (!alive || lost || !ready || document.hidden) return;
    if (ctx.reducedMotion) {
      requestStill();
      return;
    }
    if (raf) return;
    last = 0;
    governor.settle();
    raf = requestAnimationFrame(tick);
  }

  function stop(): void {
    cancelAnimationFrame(raf);
    cancelAnimationFrame(stillQueued);
    raf = 0;
    stillQueued = 0;
  }

  const offs = [
    bus.on('world:depth', ({ depth: d, immediate }) => {
      if (!Number.isFinite(d)) return;
      depthTarget = Math.min(6, Math.max(0, d));
      if (immediate) jump = true;
      if (ctx.reducedMotion && snapDepth(depthTarget) !== stillDepth) requestStill();
    }),
    bus.on('world:text', ({ boxes }) => setText(boxes)),
    bus.on('hero:ignite', () => {
      ignited = true;
    }),
    bus.on('contact:pulse', () => {
      if (!ctx.reducedMotion) pulse = 0.001;
    }),
    bus.on('strand:focus', requestStill),
    bus.on('project:active', requestStill),
    bus.on('experience:focus', requestStill),
    onEnvChange((e) => {
      if (ctx.reducedMotion === e.reducedMotion) return;
      stop();
      ctx.reducedMotion = e.reducedMotion;
      if (!e.reducedMotion) {
        passes.releaseStills();
        stillDepth = Number.NaN;
        ignited = true;
        introTime = 1;
        intro = 1;
      }
      start();
    }),
  ];

  const events = new AbortController();
  const opts = { signal: events.signal, passive: true } as const;
  window.addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType === 'touch') return;
      pointer.set((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);
    },
    opts,
  );
  document.documentElement.addEventListener('pointerleave', () => pointer.set(0, 0), opts);
  document.addEventListener('visibilitychange', () => (document.hidden ? stop() : start()), opts);
  canvas.addEventListener(
    'webglcontextlost',
    (e) => {
      e.preventDefault();
      lost = true;
      ready = false;
      stop();
      canvas.style.visibility = 'hidden';
      // Baked textures die with the context, so the layers are rebuilt on return.
      dropLayers();
      passes.dispose();
      window.clearTimeout(lostTimer);
      lostTimer = window.setTimeout(() => {
        dispose();
        dropWebgl();
      }, RESTORE_MS);
    },
    { signal: events.signal },
  );
  canvas.addEventListener(
    'webglcontextrestored',
    () => {
      window.clearTimeout(lostTimer);
      lost = false;
      canvas.style.visibility = '';
      stillDepth = Number.NaN;
      buildLayers();
      measure();
      void warmUp();
    },
    opts,
  );

  let resizeTimer = 0;
  const observer = new ResizeObserver(() => {
    window.clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      if (!alive || lost) return;
      const w = canvas.clientWidth || window.innerWidth;
      const h = canvas.clientHeight || window.innerHeight;
      if (w === width && h === height) return;
      measure();
      governor.settle();
      stillDepth = Number.NaN;
      requestStill();
    }, 90);
  });
  observer.observe(canvas);

  /** Builds shaders off the main thread before anything is drawn, so the arrival does not stutter. */
  async function warmUp(): Promise<void> {
    renderer.setRenderTarget(passes.target);
    const jobs: Promise<unknown>[] = [renderer.compileAsync(scene, camera), renderer.compileAsync(glassScene, camera)];
    renderer.setRenderTarget(null);
    jobs.push(passes.warm(), ...layers.map(async ({ layer }) => layer.warm?.(depthTarget)));
    const cap = new Promise<void>((resolve) => window.setTimeout(resolve, WARM_CAP_MS));
    try {
      await Promise.race([Promise.all(jobs), cap]);
    } catch (err) {
      console.warn('[world] shader warm-up failed', err);
    }
    if (!alive) return;
    ready = !lost;
    start();
  }

  measure();
  const shown = bus.last('world:text');
  if (shown) setText(shown.boxes);
  const warm = warmUp();

  function dispose(): void {
    if (!alive) return;
    alive = false;
    stop();
    window.clearTimeout(resizeTimer);
    window.clearTimeout(lostTimer);
    window.clearTimeout(restTimer);
    observer.disconnect();
    events.abort();
    offs.forEach((off) => off());
    dropLayers();
    passes.dispose();
    renderer.dispose();
  }

  return { ready: warm, dispose };
}
