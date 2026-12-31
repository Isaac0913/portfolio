// The hero name. Letters arrive from their own distance while the width axis
// settles, then each keeps its own speed under scroll and pointer.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { env, onEnvChange } from '../core/env';
import { bus } from '../core/bus';

interface Letter {
  el: HTMLElement;
  depth: number;
  /** Resting distance from the top of the page. */
  top: number;
  /** Offsets owned by the entrance; all zero at rest. */
  x: number;
  y: number;
  z: number;
  turn: number;
}

/** Letters dissolve over this stretch, just below the navigation. */
const FADE_FROM = 150;
const FADE_TO = 66;

/** At rest nearer letters stand a little lower and larger. In letter heights. */
const REST_DEPTH = 0.3;
const REST_DROP = 0.065;
let size = 200;

let letters: Letter[] = [];
const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
let lastY = -1;
let entering = false;

function measure(): void {
  const name = document.getElementById('hero-name');
  if (!name) return;
  size = parseFloat(getComputedStyle(name).fontSize) || size;
  const top = name.getBoundingClientRect().top + window.scrollY;
  // offsetTop ignores the transforms, so this holds mid-flight.
  letters.forEach((l) => (l.top = top + l.el.offsetTop));
  lastY = -1;
}

function render(): void {
  const y = window.scrollY;
  letters.forEach((l) => {
    const near = l.depth - 0.35;
    const tx = l.x + pointer.x * near * 84;
    // Nearer letters outrun the page, so the name pulls apart as it leaves.
    const ty = l.y + (pointer.y * 52 + REST_DROP * size) * near - y * l.depth * 0.62;
    const tz = l.z + REST_DEPTH * size * near + y * l.depth * 0.22;
    l.el.style.transform =
      `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, ${tz.toFixed(2)}px)` +
      ` rotateY(${(l.turn + pointer.x * near * 16).toFixed(2)}deg)`;
    if (entering) return;
    // In a short window the name rests inside that stretch, and must still rest whole.
    const from = Math.min(FADE_FROM, Math.max(FADE_TO + 8, l.top));
    const seen = Math.min(1, Math.max(0, (l.top - y * (1 + l.depth * 0.62) - FADE_TO) / (from - FADE_TO)));
    l.el.style.opacity = seen === 1 ? '' : seen.toFixed(3);
  });
}

function tick(): void {
  if (env.reducedMotion || !letters.length) return;
  const y = window.scrollY;
  if (y > window.innerHeight * 1.3) return;
  const dx = pointer.tx - pointer.x;
  const dy = pointer.ty - pointer.y;
  if (!entering && y === lastY && Math.abs(dx) + Math.abs(dy) < 0.001) return;
  lastY = y;
  const k = 1 - Math.exp(-gsap.ticker.deltaRatio(60) * 0.075);
  pointer.x += dx * k;
  pointer.y += dy * k;
  render();
}

export function initName(): void {
  letters = gsap.utils.toArray<HTMLElement>('#hero-name .ltr').map((el) => ({
    el,
    depth: Number(el.dataset.depth ?? 0.5),
    top: 0,
    x: 0,
    y: 0,
    z: 0,
    turn: 0,
  }));
  measure();
  ScrollTrigger.addEventListener('refresh', measure);
  if (!env.isTouch) {
    window.addEventListener(
      'pointermove',
      (e) => {
        if (e.pointerType === 'touch') return;
        pointer.tx = (e.clientX / window.innerWidth) * 2 - 1;
        pointer.ty = (e.clientY / window.innerHeight) * 2 - 1;
      },
      { passive: true },
    );
  }
  gsap.ticker.add(tick);
  onEnvChange(() => {
    letters.forEach((l) => (l.el.style.cssText = ''));
    lastY = -1;
  });
}

let played: Promise<void> | null = null;

/** Lights the world and brings the name in. Safe to call once the loader opens. */
export function playIntro(): Promise<void> {
  played ??= run();
  return played;
}

async function run(): Promise<void> {
  bus.emit('hero:ignite');
  // Arriving part-way down the page: nothing to stage.
  if (env.reducedMotion || !letters.length || window.scrollY > window.innerHeight * 0.5) return;

  entering = true;
  const els = letters.map((l) => l.el);
  const strip = gsap.utils.toArray<HTMLElement>('.hero__strip > *');
  const rest = parseFloat(getComputedStyle(els[0]).getPropertyValue('--w')) || 150;
  const timeline = gsap.timeline();
  letters.forEach((l, i) => {
    const near = l.depth > 0.5;
    const at = 0.06 + (1 - l.depth) * 0.42;
    timeline
      .fromTo(
        l,
        {
          z: near ? 420 + l.depth * 420 : -2600 + l.depth * 1500,
          x: (i % 5) * 46 - 60,
          y: near ? 260 : -190,
          turn: near ? -64 : 52,
        },
        { z: 0, x: 0, y: 0, turn: 0, duration: 1.45, ease: 'expo.out' },
        at,
      )
      .fromTo(l.el, { opacity: 0 }, { opacity: 1, duration: 0.3, ease: 'none', clearProps: 'opacity' }, at)
      .fromTo(
        l.el,
        { '--w': 50 },
        { '--w': rest, duration: 1.7, ease: 'elastic.out(1, 0.5)', clearProps: '--w' },
        at + 0.12,
      );
  });
  timeline.fromTo(
    strip,
    { clipPath: 'inset(-10% 100% -10% 0%)' },
    { clipPath: 'inset(-10% -4% -10% 0%)', duration: 0.95, ease: 'expo.out', stagger: 0.1, clearProps: 'clipPath' },
    0.62,
  );
  render();

  const finish = (): void => {
    timeline.progress(1).kill();
    letters.forEach((l) => Object.assign(l, { x: 0, y: 0, z: 0, turn: 0 }));
    gsap.set([...els, ...strip], { clearProps: 'opacity,clipPath,--w' });
    entering = false;
    lastY = -1;
  };
  // A stalled ticker must never cost the visitor the name.
  const bail = window.setTimeout(finish, 4200);
  await Promise.race([timeline.then(() => undefined), new Promise<void>((r) => window.setTimeout(r, 4300))]);
  window.clearTimeout(bail);
  finish();
}
