import Lenis from 'lenis';
import { gsap } from 'gsap';
import { CustomEase } from 'gsap/CustomEase';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { env, onEnvChange } from '../core/env';
import { bus } from '../core/bus';
import { snapDepth } from '../world/snap';
import { PALETTES } from '../world/types';
import { DAY_BREAK, measureRoute, type Route } from './route';
import { initHeadings } from './headings';
import { initName } from './name';
import { initPointer } from './pointer';

export { playIntro } from './name';

gsap.registerPlugin(ScrollTrigger, CustomEase);

// Both leave at once and take their time to land.
const journey = CustomEase.create('journey', '0.3, 0, 0.1, 1');
const step = gsap.parseEase('power3.out');

let route: Route;
let lenis: Lenis | null = null;

/* ---------- Following the scroll ---------- */

const last = { y: -1, depth: 0, section: '', project: -1 as number | null, world: '' };
const boxes = new Float32Array(16);
/** Where the scroll has been in the last moments: a jump may arrive in several steps. */
const trail: { time: number; depth: number }[] = [];
const TRAIL_MS = 200;
const JUMP = 1.5;
/** Project being travelled to by button, so the text can change before the scroll gets there. */
let heading: number | null = null;

function worldAt(d: number): string {
  const depth = env.reducedMotion ? snapDepth(d) : d;
  if (depth >= DAY_BREAK) return 'daylight';
  return PALETTES[Math.min(5, Math.max(0, Math.round(depth)))].name;
}

/** Without the live world each section paints itself: follow what is under the bar. */
function worldUnderBar(): string {
  const names = ['surface', 'close', 'dusk', 'deep', 'ember', 'daylight'];
  let found = names[0];
  document.querySelectorAll('main > section').forEach((s, i) => {
    // The last section opens on ember and only turns light further down.
    const dawn = s.id === 'contact' ? window.innerHeight * 0.26 : 0;
    if (s.getBoundingClientRect().top < 48 - dawn) found = names[i];
  });
  return found;
}

/** The page changed shape and the route has not been measured again yet. */
function outdated(): boolean {
  if (route.width !== window.innerWidth || route.staged !== document.documentElement.classList.contains('has-stage')) return true;
  // On touch screens the height follows the address bar.
  return !env.isTouch && route.height !== window.innerHeight;
}

/** A leap (restored scroll, dragged scrollbar) should cut, not fly the camera through everything. */
function leaps(depth: number): boolean {
  const now = performance.now();
  while (trail.length && now - trail[0].time > TRAIL_MS) trail.shift();
  trail.push({ time: now, depth });
  return lenis?.isScrolling !== 'smooth' && Math.abs(depth - trail[0].depth) > JUMP;
}

function follow(force = false, cut = false): void {
  const y = window.scrollY;
  if ((y === last.y && !force) || outdated()) return;
  const depth = route.depthAt(y);
  const leap = leaps(depth) || cut || last.y < 0;
  last.y = y;
  last.depth = depth;
  const world = env.webgl ? worldAt(depth) : worldUnderBar();
  if (world !== last.world) {
    last.world = world;
    document.documentElement.dataset.world = world;
    const ground = PALETTES.find((p) => p.name === world)?.ground;
    if (ground) document.querySelector('meta[name="theme-color"]')?.setAttribute('content', ground);
  }
  // Text first: the depth may draw a still that needs to know where it is.
  route.textBoxes(y, boxes);
  bus.emit('world:text', { boxes });
  bus.emit('world:depth', { depth, immediate: leap || env.reducedMotion });

  const section = route.sectionAt(y);
  if (section !== last.section) {
    last.section = section;
    bus.emit('section:active', { id: section });
  }
  const project = route.projectAt(y);
  if (project !== last.project && (heading === null || project === null)) {
    last.project = project;
    bus.emit('project:active', { index: project });
  }
  leaveStage(y);
}

let stage: HTMLElement | null = null;
let stageFade = 1;

/** The stage has no text edge to dissolve against the bar, so it fades as one. */
function leaveStage(y: number): void {
  if (!stage) return;
  const on = document.documentElement.classList.contains('has-stage');
  const past = Math.max(0, y - route.projectsEnd) / window.innerHeight;
  const fade = on ? Math.max(0, 1 - Math.max(0, past - 0.04) * 3.2) : 1;
  if (fade === stageFade) return;
  stageFade = fade;
  stage.style.opacity = fade === 1 ? '' : fade.toFixed(3);
}

/* ---------- Going somewhere ---------- */

function travel(y: number, done?: () => void): void {
  landing = null;
  const top = Math.round(y);
  const screens = Math.abs(top - window.scrollY) / window.innerHeight;
  if (!lenis) {
    window.scrollTo({ top, behavior: env.reducedMotion ? 'auto' : 'smooth' });
    if (done) window.setTimeout(done, env.reducedMotion ? 0 : 900);
    return;
  }
  const near = screens < 1.3 && done !== undefined;
  lenis.scrollTo(top, {
    duration: near ? 0.85 : Math.min(2.6, 0.9 + screens * 0.16),
    easing: near ? step : journey,
    force: true,
    onComplete: () => done?.(),
  });
}

function goTo(id: string): boolean {
  const target = document.getElementById(id);
  if (!target) return false;
  const y = id === 'main' ? 0 : route.anchor(id);
  if (y === null) return false;
  travel(y);
  // Move the reading position too, without the browser's own jump.
  if (!target.hasAttribute('tabindex')) target.tabIndex = -1;
  target.focus({ preventScroll: true });
  return true;
}

function bindLinks(): void {
  document.addEventListener('click', (e) => {
    if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const link = (e.target as Element).closest<HTMLAnchorElement>('a[href^="#"]');
    const id = link?.getAttribute('href')?.slice(1);
    const from = last.depth;
    if (!id || !goTo(id)) return;
    e.preventDefault();
    const url = id === 'hero' || id === 'main' ? location.pathname + location.search : `#${id}`;
    if (location.hash.slice(1) === url.replace(/^[^#]*#?/, '')) return;
    // Remember this spot as a depth, which survives a resize, so Back returns to it.
    history.scrollRestoration = 'manual';
    history.replaceState({ depth: from }, '');
    history.pushState(null, '', url);
  });
  window.addEventListener('popstate', (e) => {
    const depth = (e.state as { depth?: unknown } | null)?.depth;
    const y = typeof depth === 'number' ? route.yAt(depth) : route.anchor(location.hash.slice(1) || 'hero');
    if (y !== null) travel(y);
  });
  // A reload should still come back to where the page was.
  window.addEventListener('pagehide', () => (history.scrollRestoration = 'auto'));
}

/** Home and End make the same journey as the links. */
function bindKeys(): void {
  window.addEventListener('keydown', (e) => {
    if (!lenis || lenis.isStopped || e.defaultPrevented) return;
    if ((e.key !== 'Home' && e.key !== 'End') || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    if ((e.target as Element).closest?.('input, textarea, select, [contenteditable]')) return;
    e.preventDefault();
    travel(e.key === 'Home' ? 0 : document.documentElement.scrollHeight - window.innerHeight);
  });
}

function bindProjects(): void {
  const items = document.querySelectorAll<HTMLElement>('.project-list > li');
  const show = (index: number): void => {
    if (!document.documentElement.classList.contains('has-stage')) {
      items[index]?.scrollIntoView({ block: 'center' });
      return;
    }
    heading = index;
    last.project = index;
    bus.emit('project:active', { index });
    travel(route.projectY(index), () => {
      if (heading === index) settle();
    });
  };
  const settle = (): void => {
    if (heading === null) return;
    heading = null;
    follow(true);
  };
  // The visitor takes over: the text follows the scroll again.
  (['wheel', 'touchstart', 'keydown'] as const).forEach((type) =>
    window.addEventListener(
      type,
      (e) => {
        if (!(e instanceof KeyboardEvent) || /^(Arrow|Page|Home|End)/.test(e.key)) settle();
      },
      { passive: true },
    ),
  );
  bus.on('project:select', ({ index }) => show(index));
  items.forEach((item, index) => {
    item.addEventListener('focusin', (e) => {
      if (!document.documentElement.classList.contains('has-stage')) return;
      if ((e.target as Element).matches(':focus-visible') && Math.abs(window.scrollY - route.projectY(index)) > 4) {
        show(index);
      }
    });
  });
}

/* ---------- Setup ---------- */

function startSmoothScroll(): void {
  if (env.reducedMotion || env.isTouch || lenis) return;
  const instance = new Lenis({ lerp: 0.105, smoothWheel: true, autoRaf: false });
  lenis = instance;
  instance.on('scroll', ScrollTrigger.update);
  // Hold still while the preloader or the menu covers the page.
  const root = document.documentElement;
  const sync = (): void => {
    if (root.classList.contains('is-loading') || root.classList.contains('nav-locked')) instance.stop();
    else instance.start();
  };
  new MutationObserver(sync).observe(root, { attributes: true, attributeFilter: ['class'] });
  sync();
}

/** Section from the address bar, held to while the page is still settling and nobody has moved it. */
let landing: string | null = null;

let started: { lenis: Lenis | null } | null = null;

/** Call after initDom. The world may load later: it reads the latest depth from the bus. */
export function initMotion(): { lenis: Lenis | null } {
  if (started) return started;
  ScrollTrigger.config({ ignoreMobileResize: true });
  stage = document.querySelector<HTMLElement>('.projects');

  startSmoothScroll();
  gsap.ticker.add((time) => lenis?.raf(time * 1000));
  gsap.ticker.lagSmoothing(0);

  route = measureRoute();
  ScrollTrigger.addEventListener('refresh', () => {
    const before = route;
    route = measureRoute();
    // Sections are sized by the window, so after a resize the same place is a different scroll position.
    const moved =
      last.y >= 0 &&
      (before.width !== route.width || before.staged !== route.staged || (!env.isTouch && before.height !== route.height));
    const landed = landing && route.anchor(landing);
    if (moved || typeof landed === 'number') {
      const y = typeof landed === 'number' ? landed : route.yAt(last.depth);
      lenis?.resize();
      if (lenis && !lenis.isStopped) lenis.scrollTo(y, { immediate: true, force: true });
      else window.scrollTo({ top: y, behavior: 'instant' });
    }
    follow(true, moved || typeof landed === 'number');
  });
  ScrollTrigger.create({ start: 0, end: 'max', onUpdate: () => follow() });

  bindLinks();
  bindKeys();
  bindProjects();
  initName();
  initPointer();
  let restHeadings = env.reducedMotion ? null : initHeadings();
  follow(true);

  let timer = 0;
  const refresh = (): void => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => ScrollTrigger.refresh(), 140);
  };
  const main = document.querySelector('main');
  if (main) new ResizeObserver(refresh).observe(main);
  void document.fonts.ready.then(refresh);

  // Arriving on a deep link: land on the settled view, not the section edge.
  const hash = location.hash.slice(1);
  if (hash && route.anchor(hash) !== null) {
    landing = hash;
    const release = (): void => {
      landing = null;
    };
    (['wheel', 'touchstart', 'pointerdown', 'keydown'] as const).forEach((type) =>
      window.addEventListener(type, release, { once: true, passive: true }),
    );
    window.setTimeout(release, 5000);
    void document.fonts.ready.then(() => {
      if (!landing) return;
      route = measureRoute();
      window.scrollTo({ top: route.anchor(hash) ?? 0, behavior: 'instant' });
      follow(true, true);
    });
  }

  onEnvChange(() => {
    if (env.reducedMotion) {
      restHeadings?.();
      restHeadings = null;
      lenis?.destroy();
      lenis = null;
    } else {
      startSmoothScroll();
      restHeadings ??= initHeadings();
    }
    refresh();
  });

  started = {
    get lenis() {
      return lenis;
    },
  };
  return started;
}
