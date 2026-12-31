// Section headings are elastic: off screen they are pressed narrow (or pulled
// wide), and on arrival each line springs to its own measure.
import { gsap } from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';

type Style = 'snap' | 'weave' | 'press' | 'bloom';

interface Behaviour {
  from(line: number): number;
  ease: string;
  duration: number;
  stagger: number;
}

const BEHAVIOURS: Record<Style, Behaviour> = {
  // Quick, with a small overshoot: the line already fills the column to the edge.
  snap: { from: () => 50, ease: 'back.out(1.3)', duration: 1.1, stagger: 0.11 },
  // Lines start at opposite extremes and cross.
  weave: { from: (i) => (i % 2 ? 150 : 50), ease: 'elastic.out(1, 0.6)', duration: 1.9, stagger: 0 },
  // One long slow release.
  press: { from: () => 50, ease: 'elastic.out(0.8, 0.8)', duration: 2.3, stagger: 0 },
  // Opens like the end of the braid.
  bloom: { from: () => 50, ease: 'elastic.out(1, 0.75)', duration: 2.2, stagger: 0.22 },
};

export function initHeadings(): () => void {
  const undo: (() => void)[] = [];
  gsap.utils.toArray<HTMLElement>('[data-stretch]').forEach((heading) => {
    const { from, ease, duration, stagger } = BEHAVIOURS[heading.dataset.stretch as Style];
    const lines = gsap.utils.toArray<HTMLElement>('.fit__line', heading);
    // Widths are read when needed: they change with the breakpoint.
    const press = (): void => {
      gsap.killTweensOf(lines);
      lines.forEach((line, i) => line.style.setProperty('--w', String(from(i))));
    };
    const release = (): void => {
      gsap.killTweensOf(lines);
      gsap.set(lines, { clearProps: '--w' });
      const rest = lines.map((line) => parseFloat(getComputedStyle(line).getPropertyValue('--w')) || 118);
      lines.forEach((line, i) => {
        gsap.fromTo(
          line,
          { '--w': from(i) },
          { '--w': rest[i], duration, ease, delay: i * stagger, clearProps: '--w' },
        );
      });
    };
    const trigger = ScrollTrigger.create({
      trigger: heading,
      start: 'top 92%',
      end: 'bottom top',
      onEnter: release,
      onEnterBack: release,
      onLeave: press,
      onLeaveBack: press,
    });
    if (!trigger.isActive) press();
    undo.push(() => {
      trigger.kill();
      gsap.killTweensOf(lines);
      gsap.set(lines, { clearProps: '--w' });
    });
  });
  return () => undo.forEach((fn) => fn());
}
