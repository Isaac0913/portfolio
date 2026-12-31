// Pointer behaviours: magnetic buttons and the pool of light on the experience list.
import { gsap } from 'gsap';
import { env } from '../core/env';

const REACH = 34;

function magnetic(el: HTMLElement): void {
  const label = el.querySelector<HTMLElement | SVGElement>('.btn__label');
  const settle = { duration: 0.5, ease: 'power3.out' };
  const x = gsap.quickTo(el, 'x', settle);
  const y = gsap.quickTo(el, 'y', settle);
  // The label leans further than its button, so the two separate slightly.
  const lx = label && gsap.quickTo(label, 'x', { duration: 0.75, ease: 'power3.out' });
  const ly = label && gsap.quickTo(label, 'y', { duration: 0.75, ease: 'power3.out' });
  let held = false;
  let fresh = false;
  let release: gsap.core.Tween | null = null;
  let box = { x: 0, y: 0, w: 0, h: 0 };

  const measure = (): void => {
    const r = el.getBoundingClientRect();
    const dx = Number(gsap.getProperty(el, 'x'));
    const dy = Number(gsap.getProperty(el, 'y'));
    box = { x: r.left - dx + r.width / 2, y: r.top - dy + r.height / 2, w: r.width / 2, h: r.height / 2 };
  };
  const drop = (): void => {
    if (!held) return;
    held = false;
    window.removeEventListener('pointermove', follow);
    window.removeEventListener('scroll', drop);
    // The followers stay alive for the next visit, so they are paused rather than killed.
    [x, y, lx, ly].forEach((to) => to?.tween.pause());
    release = gsap.to(label ? [el, label] : el, { x: 0, y: 0, duration: 1.1, ease: 'elastic.out(1, 0.38)' });
  };
  const follow = (e: PointerEvent): void => {
    const dx = e.clientX - box.x;
    const dy = e.clientY - box.y;
    if (env.reducedMotion || Math.abs(dx) > box.w + REACH || Math.abs(dy) > box.h + REACH) {
      drop();
      return;
    }
    const pull = (to: gsap.QuickToFunc | null, target: Element | null, axis: 'x' | 'y', value: number): void => {
      if (!to) return;
      // Carry on from wherever the spring back had got to.
      if (fresh) to(value, Number(gsap.getProperty(target, axis)));
      else to(value);
    };
    pull(x, el, 'x', dx * 0.24);
    pull(y, el, 'y', dy * 0.34);
    pull(lx, label, 'x', dx * 0.12);
    pull(ly, label, 'y', dy * 0.18);
    fresh = false;
  };

  el.addEventListener('pointerenter', (e) => {
    if (e.pointerType === 'touch') return;
    const r = el.getBoundingClientRect();
    el.style.setProperty('--px', `${e.clientX - r.left}px`);
    el.style.setProperty('--py', `${e.clientY - r.top}px`);
    if (held || env.reducedMotion) return;
    measure();
    release?.kill();
    release = null;
    held = true;
    fresh = true;
    window.addEventListener('pointermove', follow, { passive: true });
    window.addEventListener('scroll', drop, { passive: true });
  });
  el.addEventListener('blur', drop);
}

function spotlight(list: HTMLElement): void {
  const place = (x: number, y: number): void => {
    list.style.setProperty('--mx', `${x.toFixed(1)}px`);
    list.style.setProperty('--my', `${y.toFixed(1)}px`);
  };
  const at = { x: 0, y: 0 };
  const update = (): void => place(at.x, at.y);
  const toX = gsap.quickTo(at, 'x', { duration: 0.45, ease: 'power3.out', onUpdate: update });
  const toY = gsap.quickTo(at, 'y', { duration: 0.45, ease: 'power3.out', onUpdate: update });
  const jump = (x: number, y: number): void => {
    // Start where the pointer came in, not where it last left.
    toX(x, x);
    toY(y, y);
    place(x, y);
  };
  const local = (e: PointerEvent): [number, number] => {
    const r = list.getBoundingClientRect();
    return [e.clientX - r.left, e.clientY - r.top];
  };
  list.addEventListener('pointerenter', (e) => {
    if (e.pointerType !== 'touch') jump(...local(e));
  });
  list.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const [x, y] = local(e);
    if (env.reducedMotion) jump(x, y);
    else {
      toX(x);
      toY(y);
    }
  });
  // Keyboard and touch light the middle of the row.
  const onRow = (e: Event): void => {
    const row = (e.target as Element).closest('li');
    if (!row || (e instanceof PointerEvent && e.pointerType !== 'touch')) return;
    const r = row.getBoundingClientRect();
    const l = list.getBoundingClientRect();
    if (e.type === 'focusin' && !row.matches(':focus-visible')) return;
    jump(Math.min(r.width * 0.3, 220), r.top - l.top + r.height / 2);
  };
  list.addEventListener('focusin', onRow);
  list.addEventListener('click', onRow);
}

export function initPointer(): void {
  if (!env.isTouch) document.querySelectorAll<HTMLElement>('[data-magnetic]').forEach(magnetic);
  const list = document.querySelector<HTMLElement>('.exp-list');
  if (list) spotlight(list);
}
