// Runtime environment detection. Values are read once at import and the
// motion preference stays live: env.reducedMotion updates when the OS setting
// changes, and listeners registered with onEnvChange are told.

export interface Env {
  reducedMotion: boolean;
  webgl: boolean;
  isTouch: boolean;
  lowPower: boolean;
  /** Integrated or software GPU: keeps the full look at a lower render resolution. */
  integratedGpu: boolean;
}

type NavigatorWithMemory = Navigator & { deviceMemory?: number };

const hasWindow = typeof window !== 'undefined';

function query(): URLSearchParams {
  if (!hasWindow) return new URLSearchParams();
  try {
    return new URLSearchParams(window.location.search);
  } catch {
    return new URLSearchParams();
  }
}

// Debug overrides for checking fallbacks on a capable machine:
// ?webgl=0 forces the static version, ?motion=reduced forces the calm state.
const params = query();
const forceNoWebgl = params.get('webgl') === '0';
const forceReduced = params.get('motion') === 'reduced';

function mq(q: string): MediaQueryList | null {
  if (!hasWindow || typeof window.matchMedia !== 'function') return null;
  return window.matchMedia(q);
}

function detectWebgl(): boolean {
  if (forceNoWebgl || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      (canvas.getContext('webgl2') as WebGL2RenderingContext | null) ??
      (canvas.getContext('webgl') as WebGLRenderingContext | null);
    if (!gl) return false;
    // Release the probe context so it does not count against the browser limit.
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return true;
  } catch {
    return false;
  }
}

function detectTouch(): boolean {
  if (!hasWindow) return false;
  // Decide by the primary input, not by touch support: touchscreen laptops used
  // with a mouse or trackpad keep the full pointer experience. Individual touch
  // events on hybrid devices are filtered per event (pointerType === 'touch').
  return mq('(hover: none) and (pointer: coarse)')?.matches ?? false;
}

/** Software or common integrated GPUs: the world renders at a lower resolution. */
function integratedGpu(): boolean {
  if (typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null;
    if (!gl) return false;
    const info = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /swiftshader|llvmpipe|software|microsoft basic|intel(?!.*arc)|mali|adreno|powervr/i.test(name);
  } catch {
    return false;
  }
}

function detectLowPower(): boolean {
  if (!hasWindow) return true;
  const nav = navigator as NavigatorWithMemory;
  const cores = nav.hardwareConcurrency ?? 8;
  const memory = nav.deviceMemory ?? 8;
  const small = mq('(max-width: 767px)')?.matches ?? false;
  return cores <= 4 || memory <= 4 || small;
}

const motionQuery = mq('(prefers-reduced-motion: reduce)');

export const env: Env = {
  reducedMotion: forceReduced || (motionQuery?.matches ?? false),
  webgl: detectWebgl(),
  isTouch: detectTouch(),
  lowPower: detectLowPower(),
  integratedGpu: integratedGpu(),
};

type EnvListener = (env: Readonly<Env>) => void;
const listeners = new Set<EnvListener>();

/** Subscribe to environment changes (reduced-motion toggles, loss of WebGL). Returns an unsubscribe. */
export function onEnvChange(fn: EnvListener): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function notify(): void {
  listeners.forEach((fn) => fn(env));
}

/** The live world is gone for good: switch the page to the version that paints itself. */
export function dropWebgl(): void {
  if (!env.webgl) return;
  env.webgl = false;
  notify();
}

if (motionQuery && !forceReduced) {
  const handle = (e: MediaQueryListEvent): void => {
    env.reducedMotion = e.matches;
    notify();
  };
  if (typeof motionQuery.addEventListener === 'function') {
    motionQuery.addEventListener('change', handle);
  } else {
    // Safari < 14
    (motionQuery as MediaQueryList & { addListener(cb: (e: MediaQueryListEvent) => void): void }).addListener(handle);
  }
}

let classesBound = false;

/** Mirror env onto <html>: .no-webgl, .reduced-motion, .touch, .low-power, .js. Keeps reduced-motion live. */
export function applyEnvClasses(): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const sync = (): void => {
    root.classList.add('js');
    root.classList.toggle('no-webgl', !env.webgl);
    root.classList.toggle('reduced-motion', env.reducedMotion);
    root.classList.toggle('touch', env.isTouch);
    root.classList.toggle('low-power', env.lowPower);
  };
  sync();
  if (!classesBound) {
    classesBound = true;
    onEnvChange(sync);
  }
}
