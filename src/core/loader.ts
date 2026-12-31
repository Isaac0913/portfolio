// Preloader: a field of characters resolves into a twisting braid, drawn only
// by how dense each glyph is, then scatters into the page underneath.
import './loader.css';
import { env } from './env';
import { bus } from './bus';

const MIN_MS = 1000;
const MAX_MS = 5200;
/** Fires even when frames never arrive (background tab, blocked renderer). */
const BAIL_MS = 6500;
const OPEN_MS = 850;

const RAMP = '.:;i=+tc{#%@';
/** Dim and lit colour of each strand, then the unresolved noise. */
const INKS = ['#1f8a7c', '#c9f7ea', '#c04a34', '#ff8a6c', '#2a7f94', '#9fe3dc', '#1a5a55'];
const NOISE = INKS.length - 1;

const wait = (ms: number): Promise<void> => new Promise((r) => window.setTimeout(r, ms));
const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));
const clamp01 = (n: number): number => Math.min(1, Math.max(0, n));

function hash(x: number, y: number): number {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}

/** Counts real work: fonts, the document, first frames and any extra tasks. */
function trackProgress(extra: readonly Promise<unknown>[]): () => number {
  const loaded =
    document.readyState === 'complete'
      ? Promise.resolve()
      : new Promise<void>((r) => window.addEventListener('load', () => r(), { once: true }));
  const jobs: Promise<unknown>[] = [
    document.fonts.load('800 1em "Anybody Variable"'),
    document.fonts.load('450 1em "Hanken Grotesk Variable"'),
    loaded,
    frame().then(frame),
    ...extra,
  ];
  let done = 0;
  jobs.forEach((job) => {
    const settle = (): void => {
      done += 1;
    };
    job.then(settle, settle);
  });
  return () => done / jobs.length;
}

interface Field {
  draw(time: number, progress: number, scatter: number): void;
}

function createField(canvas: HTMLCanvasElement): Field | null {
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;
  const w = window.innerWidth;
  const h = window.innerHeight;
  const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(h * dpr);

  const small = w < 768;
  const cw = small ? 9 : 13;
  const ch = small ? 14 : 19;
  const cols = Math.ceil(w / cw);
  const rows = Math.ceil(h / ch) + 1;
  // Sits where the braid falls on the page, so it scatters into it.
  const centre = cols * (small ? 0.54 : 0.64);
  const amp = cols * (small ? 0.27 : 0.2);
  const radius = cols * (small ? 0.14 : 0.085);
  const density = new Float32Array(cols * rows);
  const depth = new Float32Array(cols * rows);
  const strand = new Uint8Array(cols * rows);
  const buckets: number[][] = INKS.map(() => []);

  return {
    draw(time, progress, scatter) {
      density.fill(0);
      depth.fill(-9);
      for (let r = 0; r < rows; r++) {
        const t = r * ((Math.PI * 1.75) / rows) - time * 1.5;
        for (let k = 0; k < 3; k++) {
          const a = t + (k * Math.PI * 2) / 3;
          const x = centre + Math.sin(a) * amp;
          const z = Math.sin(a * 2);
          for (let c = Math.max(0, Math.ceil(x - radius)); c <= Math.min(cols - 1, x + radius); c++) {
            const d = (c - x) / radius;
            const bulge = Math.sqrt(1 - d * d);
            const i = r * cols + c;
            const zz = z + bulge * 0.5;
            if (zz <= depth[i]) continue;
            depth[i] = zz;
            // A lit edge on the left, a grain that runs along the strand.
            const grain = Math.sin(d * 9 + a * 5) * 0.09;
            density[i] = clamp01((0.24 + bulge * 0.55 - d * 0.32 + grain) * (0.68 + 0.32 * z));
            strand[i] = k;
          }
        }
      }

      buckets.forEach((b) => (b.length = 0));
      const flicker = Math.floor(time * 14);
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const i = r * cols + c;
          const n = hash(c, r);
          const on = progress * 1.25 > (r / rows) * 0.62 + n * 0.55;
          if (on) {
            const v = density[i];
            if (v < 0.05) continue;
            buckets[strand[i] * 2 + (v > 0.5 ? 1 : 0)].push(c, r, Math.min(RAMP.length - 1, Math.floor(v * RAMP.length)));
          } else if (hash(c + flicker, r) < 0.16) {
            buckets[NOISE].push(c, r, Math.floor(hash(r, c + flicker) * RAMP.length));
          }
        }
      }

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.globalAlpha = (1 - scatter) ** 1.4;
      ctx.font = `600 ${ch * 0.86}px "Hanken Grotesk Variable", sans-serif`;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const push = scatter * scatter * (small ? 150 : 320);
      buckets.forEach((cells, b) => {
        ctx.fillStyle = INKS[b];
        for (let j = 0; j < cells.length; j += 3) {
          let x = (cells[j] + 0.5) * cw;
          let y = (cells[j + 1] + 0.5) * ch;
          if (push > 0) {
            const n = 0.35 + hash(cells[j], cells[j + 1]);
            const angle = Math.sin(x * 0.006 + time) * 2.4 + Math.cos(y * 0.008 - time) * 2.4;
            x += Math.cos(angle) * push * n;
            y += Math.sin(angle) * push * n - push * 0.4;
          }
          ctx.fillText(RAMP[cells[j + 2]], x, y);
        }
      });
    },
  };
}

/** Keep focus and assistive tech off the page while the overlay covers it. */
function setPageInert(on: boolean): void {
  document.querySelectorAll<HTMLElement>('main, .site-nav, .site-footer, .skip-link').forEach((n) => {
    n.inert = on;
  });
}

function release(): void {
  document.documentElement.classList.remove('is-loading');
  setPageInert(false);
  bus.emit('loader:open');
}

async function run(extra: readonly Promise<unknown>[]): Promise<void> {
  const el = document.getElementById('loader');
  if (!el || env.reducedMotion) {
    el?.remove();
    release();
    bus.emit('loader:done');
    return;
  }

  document.documentElement.classList.add('is-loading');
  setPageInert(true);
  el.classList.add('is-running');
  const canvas = el.querySelector('canvas');
  const name = el.querySelector<HTMLElement>('.loader__name');
  const field = canvas ? createField(canvas) : null;
  const work = trackProgress(extra);
  const start = performance.now();
  let shown = 0;

  await Promise.race([
    wait(BAIL_MS),
    new Promise<void>((resolve) => {
      let last = start;
      const tick = (now: number): void => {
        const elapsed = now - start;
        const real = elapsed >= MAX_MS ? 1 : work();
        const target = Math.min(real, elapsed / MIN_MS);
        shown += (target - shown) * (1 - Math.exp(-(now - last) / 110));
        last = now;
        if (real === 1 && shown > 0.985) shown = 1;
        field?.draw(elapsed / 1000, shown, 0);
        name?.style.setProperty('--w', (50 + shown * 100).toFixed(1));
        el.setAttribute('aria-valuenow', String(Math.round(shown * 100)));
        if (shown === 1 || elapsed > MAX_MS + 300) resolve();
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }),
  ]);

  release();
  el.classList.add('is-opening');
  el.setAttribute('aria-hidden', 'true');
  const opened = performance.now();
  const scatter = (now: number): void => {
    const q = clamp01((now - opened) / OPEN_MS);
    field?.draw((now - start) / 1000, 1, q);
    if (q < 1 && el.isConnected) requestAnimationFrame(scatter);
  };
  requestAnimationFrame(scatter);
  window.setTimeout(() => {
    el.remove();
    bus.emit('loader:done');
  }, OPEN_MS + 40);
}

let pending: Promise<void> | null = null;

/**
 * Runs the preloader and resolves when it starts to open. Pass promises (for
 * example the first world frame) to make them part of the measured progress.
 */
export function initLoader(extra: readonly Promise<unknown>[] = []): Promise<void> {
  pending ??= run(extra);
  return pending;
}
