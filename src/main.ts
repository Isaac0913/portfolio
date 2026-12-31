import './styles/index.css';
import './core/fallback.css';
import { applyEnvClasses, dropWebgl, env } from './core/env';
import { initLoader } from './core/loader';
import { initDom } from './dom';
import { initMotion, playIntro } from './motion';

const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => r()));

/** The world loads after the preloader has painted, so nothing blocks the first frame. */
async function startWorld(): Promise<void> {
  const canvas = document.querySelector<HTMLCanvasElement>('#world');
  if (!canvas || !env.webgl) return;
  const [{ initWorld }] = await Promise.all([import('./world'), frame().then(frame)]);
  await initWorld(canvas).ready;
}

applyEnvClasses();
initDom();
const world = startWorld().catch((err: unknown) => {
  console.warn('[world] could not start', err);
  dropWebgl();
});
initMotion();
void initLoader([world]).then(playIntro);
