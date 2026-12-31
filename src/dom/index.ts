import { initNav } from './nav';
import { initProjects } from './projects';
import { initRows } from './rows';
import { initCopyEmail } from './contact';

/** Fills in the data-driven markup and wires every control. Call before initMotion. */
export function initDom(): void {
  initProjects();
  initNav();
  initRows();
  initCopyEmail();
}
