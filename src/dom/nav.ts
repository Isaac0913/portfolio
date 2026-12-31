import { gsap } from 'gsap';
import { env } from '../core/env';
import { bus } from '../core/bus';

export function initNav(): void {
  const header = document.querySelector<HTMLElement>('.site-nav');
  const toggle = header?.querySelector<HTMLButtonElement>('.nav-toggle');
  const menu = header?.querySelector<HTMLElement>('.nav-menu');
  if (!header || !toggle || !menu) return;
  const links = [...header.querySelectorAll<HTMLAnchorElement>('[data-nav]')];
  const menuLinks = [...menu.querySelectorAll<HTMLAnchorElement>('a')];
  const outside = document.querySelectorAll<HTMLElement>('main, .site-footer, .skip-link');

  bus.on('section:active', ({ id }) => {
    links.forEach((a) => {
      if (a.dataset.nav === id) a.setAttribute('aria-current', 'location');
      else a.removeAttribute('aria-current');
    });
  });

  let lastY = window.scrollY;
  window.addEventListener(
    'scroll',
    () => {
      const y = window.scrollY;
      if (Math.abs(y - lastY) < 6) return;
      header.classList.toggle('is-away', y > lastY && y > 80);
      lastY = y;
    },
    { passive: true },
  );

  let open = false;
  let motion: gsap.core.Timeline | null = null;

  const setOpen = (next: boolean): void => {
    if (next === open) return;
    open = next;
    motion?.kill();
    toggle.setAttribute('aria-expanded', String(open));
    toggle.textContent = open ? 'Close' : 'Menu';
    header.classList.toggle('is-open', open);
    document.documentElement.classList.toggle('nav-locked', open);
    outside.forEach((n) => {
      n.inert = open;
    });
    menu.inert = !open;

    if (env.reducedMotion) {
      menu.hidden = !open;
      if (open) menuLinks[0]?.focus({ preventScroll: true });
      return;
    }
    if (open) {
      menu.hidden = false;
      motion = gsap
        .timeline()
        .fromTo(
          menu,
          { clipPath: 'inset(0% 0% 100% 0%)' },
          { clipPath: 'inset(0% 0% 0% 0%)', duration: 0.6, ease: 'expo.out', clearProps: 'clipPath' },
        )
        .fromTo(
          menuLinks,
          { '--w': 50 },
          { '--w': 100, duration: 1.1, ease: 'elastic.out(1, 0.55)', stagger: 0.05, clearProps: '--w' },
          0.05,
        );
      menuLinks[0]?.focus({ preventScroll: true });
    } else {
      motion = gsap.timeline().to(menu, {
        clipPath: 'inset(0% 0% 100% 0%)',
        duration: 0.35,
        ease: 'power3.in',
        onComplete: () => {
          menu.hidden = true;
          menu.style.clipPath = '';
        },
      });
    }
  };

  toggle.addEventListener('click', () => setOpen(!open));
  // Close first: scrolling is locked and the page inert while the menu is open.
  menuLinks.forEach((a) => a.addEventListener('click', () => setOpen(false)));
  header.querySelector('.nav-mark')?.addEventListener('click', () => setOpen(false));
  window.matchMedia('(min-width: 768px)').addEventListener('change', (e) => {
    if (e.matches) setOpen(false);
  });
  header.addEventListener('keydown', (e) => {
    if (!open) return;
    if (e.key === 'Escape') {
      setOpen(false);
      toggle.focus({ preventScroll: true });
    }
    if (e.key !== 'Tab') return;
    // The page behind is inert; keep the loop inside the header as well.
    const last = menuLinks[menuLinks.length - 1];
    if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      toggle.focus();
    } else if (e.shiftKey && document.activeElement === toggle) {
      e.preventDefault();
      last?.focus();
    }
  });
}
