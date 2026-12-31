// Turns scroll position into depth, the coordinate the whole world runs on.
// Every number comes from measured layout, so it survives any copy or viewport.
import { PROJECT_DEPTH_END, PROJECT_DEPTH_START } from '../world/types';
import { projects } from '../data/projects';

/** The palette holds near each whole depth, so text leaves and enters inside these. */
const LAST_DARK = 5.24;
const FIRST_DAY = 5.64;
/** Share of a phone screen left to the braid above a long list. */
const PHONE_OPENING = 0.27;
/** Depth spent on scrolling through a section taller than the screen. */
const HOLD = 0.08;
/** Daylight has climbed to the navigation bar: page chrome changes ink here. */
export const DAY_BREAK = 5.59;

interface Stop {
  y: number;
  depth: number;
}

interface Box {
  top: number;
  bottom: number;
}

interface TextBox extends Box {
  left: number;
  right: number;
}

/** Text of each section other than the pinned projects, which move with their stage instead of the page. */
const TEXT: Readonly<Record<string, string>> = {
  hero: '.hero__strip',
  about: '.about > *',
  stack: '.stack__rows, .stack__note, #stack-title .fit__line',
  experience: '.experience > *',
  contact: '.contact > :not(h2)',
};
const MAX_BOXES = 3;

export interface Route {
  depthAt(y: number): number;
  /** The scroll position that shows a depth. */
  yAt(depth: number): number;
  /** The window this was measured in. */
  readonly width: number;
  readonly height: number;
  readonly staged: boolean;
  /** Scroll position where a section is settled in view. */
  anchor(id: string): number | null;
  projectY(index: number): number;
  /** Active project at this position, or null outside the section. */
  projectAt(y: number): number | null;
  sectionAt(y: number): string;
  /** Writes the text now on screen as x0, y0, x1, y1 in 0..1, origin bottom left. */
  textBoxes(y: number, out: Float32Array): void;
  projectsEnd: number;
}

/** Monotone cubic through the stops: smooth travel, never backwards. */
function curve(stops: readonly Stop[]): (y: number) => number {
  const n = stops.length;
  const slope = (i: number): number => (stops[i + 1].depth - stops[i].depth) / (stops[i + 1].y - stops[i].y);
  const tangent = stops.map((_, i) => {
    if (i === 0 || i === n - 1) return 0;
    const a = slope(i - 1);
    const b = slope(i);
    return a + b === 0 ? 0 : (2 * a * b) / (a + b);
  });
  return (y) => {
    if (y <= stops[0].y) return stops[0].depth;
    if (y >= stops[n - 1].y) return stops[n - 1].depth;
    let i = 0;
    while (y > stops[i + 1].y) i++;
    const span = stops[i + 1].y - stops[i].y;
    const t = (y - stops[i].y) / span;
    const t2 = t * t;
    const t3 = t2 * t;
    return (
      (2 * t3 - 3 * t2 + 1) * stops[i].depth +
      (t3 - 2 * t2 + t) * span * tangent[i] +
      (3 * t2 - 2 * t3) * stops[i + 1].depth +
      (t3 - t2) * span * tangent[i + 1]
    );
  };
}

export function measureRoute(): Route {
  const vh = window.innerHeight;
  const maxY = Math.max(1, document.documentElement.scrollHeight - vh);
  const navH = document.querySelector<HTMLElement>('.site-nav')?.offsetHeight ?? 0;
  const byId = (id: string): HTMLElement | null => document.getElementById(id);
  const box = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    return { top: r.top + window.scrollY, bottom: r.bottom + window.scrollY };
  };
  /** The text of a section, without its padding. */
  const content = (id: string): Box | null => {
    const body = byId(id)?.querySelector('.body');
    const first = body?.firstElementChild;
    const last = body?.lastElementChild;
    return first && last ? { top: box(first).top, bottom: box(last).bottom } : null;
  };
  const cap = (y: number): number => Math.min(maxY, Math.max(0, y));

  const anchors = new Map<string, number>([['hero', 0]]);
  const holds = new Map<string, number>();
  const phone = window.innerWidth < 768;
  (['about', 'stack', 'experience', 'contact'] as const).forEach((id) => {
    const section = byId(id);
    const text = content(id);
    if (!section || !text) return;
    const tall = text.bottom - text.top > vh - navH * 1.5;
    // One screen: rest with the section's last screen in view. Taller: start of its text,
    // on phones low enough to leave the braid an open stretch above it.
    const whole = box(section).bottom - vh;
    const list = phone && (id === 'stack' || id === 'experience');
    const y = cap(list ? Math.min(whole, text.top - vh * PHONE_OPENING) : tall ? text.top - navH * 1.6 : whole);
    anchors.set(id, y);
    // The world holds still until the last lines of a long section have been read.
    const end = text.bottom - vh * 0.92;
    if ((tall || list) && end > y + 1) holds.set(id, end);
  });

  const section = byId('projects');
  const projectsBox = section ? box(section) : { top: 0, bottom: 0 };
  const start = cap(projectsBox.top);
  const end = Math.max(start + 1, cap(projectsBox.bottom - vh));
  const last = Math.max(1, projects.length - 1);
  // As a plain list the section opens with its heading rather than a full stage.
  const staged = document.documentElement.classList.contains('has-stage');
  anchors.set('projects', staged ? start : cap((content('projects')?.top ?? start) - navH * 1.6));

  const stops: Stop[] = [];
  const add = (y: number | undefined, depth: number): void => {
    if (y === undefined) return;
    // Keep the order strict even if a layout squeezes two stops together.
    const floor = stops.length ? stops[stops.length - 1].y + 1 : 0;
    stops.push({ y: Math.max(floor, y), depth });
  };
  add(0, 0);
  add(anchors.get('about'), 1);
  add(holds.get('about'), 1 + HOLD);
  add(anchors.get('stack'), 2);
  add(holds.get('stack'), 2 + HOLD);
  // One stop per project keeps the slabs evenly spaced along the stage.
  projects.forEach((_, i) => {
    const p = i / last;
    add(start + (end - start) * p, PROJECT_DEPTH_START + (PROJECT_DEPTH_END - PROJECT_DEPTH_START) * p);
  });
  add(anchors.get('experience'), 5);
  add(holds.get('experience'), 5 + HOLD);
  const leaving = content('experience');
  const entering = content('contact');
  if (leaving && entering) {
    const out = leaving.bottom - navH;
    const into = entering.top - vh;
    if (into - out > vh * 0.12) {
      add(out, LAST_DARK);
      add(into, FIRST_DAY);
    }
  }
  add(anchors.get('contact'), 6);

  const order = ['hero', 'about', 'stack', 'projects', 'experience', 'contact'];
  const starts = order.map((id) => {
    const text = id === 'projects' ? projectsBox : content(id);
    if (id === 'hero' || !text) return { id, y: 0 };
    // Never later than the settled view, where text can sit low on a tall screen.
    return { id, y: Math.min(text.top - vh * 0.55, (anchors.get(id) ?? Infinity) - 1) };
  });

  const texts = order
    .filter((id) => TEXT[id])
    .map((id) => {
      const rects = [...(byId(id)?.querySelectorAll(TEXT[id]) ?? [])]
        .map((el) => el.getBoundingClientRect())
        .filter((r) => r.width > 0);
      const all: TextBox = {
        left: Math.min(...rects.map((r) => r.left)),
        right: Math.max(...rects.map((r) => r.right)),
        top: Math.min(...rects.map((r) => r.top)) + window.scrollY,
        bottom: Math.max(...rects.map((r) => r.bottom)) + window.scrollY,
      };
      return all;
    });
  // The stage: its heading, and the block the active project and the controls share.
  const stageTop = document.querySelector('.projects')?.getBoundingClientRect().top ?? 0;
  const inStage = (selector: string): TextBox | null => {
    const rects = [...document.querySelectorAll(selector)].map((el) => el.getBoundingClientRect());
    if (!rects.length) return null;
    return {
      left: Math.min(...rects.map((r) => r.left)),
      right: Math.max(...rects.map((r) => r.right)),
      top: Math.min(...rects.map((r) => r.top)) - stageTop,
      bottom: Math.max(...rects.map((r) => r.bottom)) - stageTop,
    };
  };
  const stage = staged
    ? [inStage('#projects-title'), inStage('.project-list > li, .projects__controls > :not([role])')].filter((b) => b !== null)
    : [];
  if (!staged) texts.push({ left: 0, right: window.innerWidth, top: projectsBox.top, bottom: projectsBox.bottom });

  const nameBox = byId('hero-name')?.getBoundingClientRect();
  const nameTop = (nameBox?.top ?? 0) + window.scrollY;
  const nameBottom = (nameBox?.bottom ?? 0) + window.scrollY;

  const depthAt = curve(stops);
  const vw = window.innerWidth;

  return {
    width: vw,
    height: vh,
    staged,
    depthAt,
    yAt(depth) {
      let low = 0;
      let high = maxY;
      for (let i = 0; i < 30; i++) {
        const mid = (low + high) / 2;
        if (depthAt(mid) < depth) low = mid;
        else high = mid;
      }
      return Math.round(high);
    },
    textBoxes(y, out) {
      out.fill(0);
      let n = 0;
      const put = (b: TextBox, shift: number): void => {
        const top = b.top - shift;
        const bottom = b.bottom - shift;
        if (n >= MAX_BOXES || bottom < navH || top > vh || !(b.right > b.left)) return;
        const o = n++ * 4;
        out[o] = b.left / vw;
        out[o + 1] = 1 - bottom / vh;
        out[o + 2] = b.right / vw;
        out[o + 3] = 1 - top / vh;
      };
      const pinned = projectsBox.top - y + Math.min(end - start, Math.max(0, y - start));
      stage.forEach((b) => put(b, -pinned));
      texts.forEach((b) => put(b, y));
      // The letters of the name leave at up to 1.6 times the page's speed.
      if (nameBottom - y > 0) out.set([0, 1 - (nameBottom - y) / vh, 1, 1 - (nameTop - y * 1.6) / vh], MAX_BOXES * 4);
    },
    anchor: (id) => anchors.get(id) ?? null,
    projectY: (index) => start + ((end - start) * index) / last,
    projectAt(y) {
      if (y < start - vh * 0.5 || y > end + vh * 0.5) return null;
      const p = Math.min(1, Math.max(0, (y - start) / (end - start)));
      return Math.round(p * (projects.length - 1));
    },
    sectionAt(y) {
      let id = 'hero';
      starts.forEach((s) => {
        if (y >= s.y) id = s.id;
      });
      return id;
    },
    projectsEnd: end,
  };
}
