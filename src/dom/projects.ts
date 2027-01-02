// Renders src/data/projects.ts. With the live world this is a stage showing one
// project at a time; otherwise it is an ordinary list with drawn covers.
import { projects, projectTitle, type Project } from '../data/projects';
import { env, onEnvChange } from '../core/env';
import { bus } from '../core/bus';

const COVER_WIDTH = 960;

function text(tag: string, className: string, content: string, placeholder: boolean): HTMLElement {
  const el = document.createElement(tag);
  el.className = className;
  const isBlank = placeholder && content.startsWith('[');
  if (isBlank) {
    const mark = document.createElement('span');
    mark.className = 'placeholder';
    mark.textContent = content;
    el.append(mark);
  } else {
    el.textContent = content;
  }
  return el;
}

function link(href: string, label: string, title: string): HTMLAnchorElement {
  const a = document.createElement('a');
  a.href = href;
  a.target = '_blank';
  a.rel = 'noopener';
  a.textContent = label;
  a.setAttribute('aria-label', `${label}: ${title} (opens in a new tab)`);
  return a;
}

function render(project: Project, index: number): HTMLLIElement {
  const title = projectTitle(project);
  const li = document.createElement('li');
  li.dataset.projectIndex = String(index);

  const cover = document.createElement('div');
  cover.className = 'project__cover';
  cover.setAttribute('aria-hidden', 'true');

  const copy = document.createElement('div');
  cover.dataset.exit = '';
  copy.dataset.exit = '';
  const body = document.createElement('div');
  body.className = 'project__text';
  body.append(text('p', 'project__summary', project.summary, project.placeholder));

  const meta = document.createElement('p');
  meta.className = 'project__meta';
  meta.append(
    text('span', '', project.role, project.placeholder),
    ', ',
    text('span', '', project.year, project.placeholder),
  );
  body.append(meta);

  const tags = document.createElement('ul');
  tags.className = 'project__tags';
  tags.setAttribute('role', 'list');
  tags.append(...project.tags.map((tag) => text('li', '', tag, false)));
  body.append(tags);

  if (project.links.live || project.links.video || project.links.code) {
    const links = document.createElement('p');
    links.className = 'project__links';
    if (project.links.live) links.append(link(project.links.live, 'Open project', title));
    if (project.links.video) links.append(link(project.links.video, 'Watch the recording', title));
    if (project.links.code) links.append(link(project.links.code, 'Read the code', title));
    body.append(links);
  }

  copy.append(text('h3', 'project__title d', title, false), body);
  li.append(cover, copy);
  return li;
}

export function initProjects(): void {
  const section = document.querySelector<HTMLElement>('#projects');
  const list = section?.querySelector<HTMLOListElement>('.project-list');
  const position = section?.querySelector<HTMLElement>('.projects__position');
  const status = section?.querySelector<HTMLElement>('#project-status');
  if (!section || !list || !position || !status) return;

  const items = projects.map(render);
  list.replaceChildren(...items);
  section.style.setProperty('--count', String(projects.length));

  let active = 0;
  const steps = [...section.querySelectorAll<HTMLButtonElement>('[data-project-step]')];
  const show = (index: number): void => {
    active = index;
    items.forEach((li, i) => li.classList.toggle('is-active', i === index));
    position.textContent = `${index + 1} of ${items.length}`;
    // aria-disabled keeps focus on the button when the end is reached.
    steps.forEach((b) => {
      const target = index + Number(b.dataset.projectStep);
      b.setAttribute('aria-disabled', String(target < 0 || target >= items.length));
    });
  };
  show(0);
  bus.on('project:active', ({ index }) => {
    if (index !== null) show(index);
  });
  // Spoken only when a project was asked for, not for every one scrolled past.
  bus.on('project:select', ({ index }) => {
    status.textContent = `Project ${index + 1} of ${items.length}: ${projectTitle(projects[index])}`;
  });
  steps.forEach((b) =>
    b.addEventListener('click', () => {
      const index = active + Number(b.dataset.projectStep);
      if (index >= 0 && index < items.length) bus.emit('project:select', { index });
    }),
  );

  let covered = false;
  const drawCovers = async (): Promise<void> => {
    if (covered) return;
    covered = true;
    try {
      const { coversReady, drawCover } = await import('../world/slabs/cover');
      await coversReady;
      items.forEach((li, i) => {
        li.querySelector('.project__cover')?.append(drawCover(projects[i], i, COVER_WIDTH));
      });
    } catch (err) {
      console.warn('Project covers could not be drawn', err);
    }
  };

  const setMode = (): void => {
    const stage = env.webgl && !env.reducedMotion;
    document.documentElement.classList.toggle('has-stage', stage);
    items.forEach((li) => {
      if (stage) li.tabIndex = 0;
      else li.removeAttribute('tabindex');
    });
    if (!stage) void drawCovers();
  };
  setMode();
  onEnvChange(setMode);
}
