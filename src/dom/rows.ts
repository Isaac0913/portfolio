// Rows that light up: the stack layers and the experience list. Pointer, focus
// and (for the layers) a press all choose the lit row; the rest dim.
import { bus } from '../core/bus';

interface RowOptions {
  list: string;
  attribute: 'strand' | 'expIndex';
  notify(index: number | null): void;
}

function lightRows({ list, attribute, notify }: RowOptions): void {
  const root = document.querySelector<HTMLElement>(list);
  if (!root) return;
  const rows = [...root.children] as HTMLElement[];
  let hovered: HTMLElement | null = null;
  let focused: HTMLElement | null = null;
  let pinned: HTMLElement | null = null;
  let lit: HTMLElement | null = null;

  const sync = (): void => {
    const next = hovered ?? focused ?? pinned;
    if (next === lit) return;
    lit = next;
    rows.forEach((row) => row.classList.toggle('is-lit', row === lit));
    root.classList.toggle('has-lit', lit !== null);
    notify(lit ? Number(lit.dataset[attribute]) : null);
  };

  rows.forEach((row) => {
    row.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'touch') return;
      hovered = row;
      sync();
    });
    row.addEventListener('focusin', (e) => {
      if (!(e.target as Element).matches(':focus-visible')) return;
      focused = row;
      sync();
    });
    row.addEventListener('focusout', () => {
      focused = null;
      sync();
    });
    row.addEventListener('click', () => {
      const button = row.querySelector('button');
      // A finger has no hover, so a tap pins the row.
      pinned = pinned === row ? null : row;
      rows.forEach((r) => r.querySelector('button')?.setAttribute('aria-pressed', String(r === pinned)));
      if (!button && !window.matchMedia('(hover: none)').matches) pinned = null;
      sync();
    });
  });
  root.addEventListener('pointerleave', () => {
    hovered = null;
    sync();
  });
  // A pinned row lets go once its section is behind the visitor.
  bus.on('section:active', ({ id }) => {
    if (!pinned || root.closest('section')?.id === id) return;
    pinned = null;
    rows.forEach((r) => r.querySelector('button')?.setAttribute('aria-pressed', 'false'));
    sync();
  });
}

export function initRows(): void {
  lightRows({
    list: '.stack__rows',
    attribute: 'strand',
    notify: (index) => bus.emit('strand:focus', { index }),
  });
  lightRows({
    list: '.exp-list',
    attribute: 'expIndex',
    notify: (index) => bus.emit('experience:focus', { index }),
  });
}
