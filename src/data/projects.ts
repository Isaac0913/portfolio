/**
 * Projects data. Edit this file to add your real work: the 3D slabs, their covers and the text all follow it.
 *
 *   id          Unique slug ("my-app"). It also names the cover while the title is still in [brackets].
 *   title       Project name, printed on the slab and set as the heading. While it is in [brackets]
 *               both show a name made from the id instead.
 *   year        Year, or a range like "2024-2025".
 *   tags        Short labels.
 *   summary     One or two sentences: what you built and why it matters.
 *   role        What you did ("Solo build", "Frontend lead", ...).
 *   image       Optional picture for the slab, in public/ ("projects/my-app.jpg", 1280 x 867).
 *               It fills the glass without a title. Without one the slab gets a drawn cover.
 *   links.live  Optional URL of the running project. Only shown when set.
 *   links.video Optional recording, in public/ or a URL. Only shown when set.
 *   links.code  Optional URL of the repository. Only shown when set.
 *   placeholder Set to false once the entry describes a real project. While true the text
 *               is marked with a dashed underline so it is easy to spot.
 */

export interface Project {
  id: string;
  title: string;
  year: string;
  tags: string[];
  summary: string;
  role: string;
  image?: string;
  links: { live?: string; video?: string; code?: string };
  placeholder: boolean;
}

/** The one name shown for a project. Unfilled entries read as words made from their id. */
export function projectTitle({ title, id }: Project): string {
  const name = title.trim();
  if (name && !/^\[.*\]$/.test(name)) return name;
  const words = id.replace(/[-_]+/g, ' ').trim();
  return words.charAt(0).toUpperCase() + words.slice(1);
}

export const projects: Project[] = [
  {
    id: 'repo-city',
    title: 'Repo City',
    year: '2026',
    tags: ['3D', 'Web', 'TypeScript', 'Three.js'],
    summary: 'Paste a GitHub link and the project becomes a living city. Every file is a building, bigger files stand taller, and open issues close the streets.',
    role: 'Personal project',
    image: 'projects/repo-city.jpg',
    links: { live: 'https://repo-city-iz.vercel.app/' },
    placeholder: false,
  },
  {
    id: 'break-my-server',
    title: 'Break My Server',
    year: '2027',
    tags: ['Backend', 'Node.js', 'TypeScript', 'Three.js'],
    summary: 'Three real servers, drawn as colosseums. Kill one and it collapses, its visitors run to the others, and they elect a new leader without losing a single confirmed note. The Raft algorithm behind it is written from scratch.',
    role: 'Personal project',
    image: 'projects/break-my-server.jpg',
    links: { video: 'projects/break-my-server.mp4', code: 'https://github.com/Isaac0913/break-my-server' },
    placeholder: false,
  },
  {
    id: 'nexus',
    title: 'Nexus',
    year: '2026',
    tags: ['Web', 'Mobile', 'React', 'NestJS', 'Flutter'],
    summary: 'Class attendance that is hard to fake. A changing code, the classroom network and the phone’s location must all match before a student counts as present.',
    role: 'Final-year project',
    image: 'projects/nexus.jpg',
    links: {},
    placeholder: false,
  },
  {
    id: 'keywitness',
    title: 'KeyWitness',
    year: '2027',
    tags: ['Python', 'Testing', 'Open source'],
    summary: 'A testing tool that catches a quiet bug: a cache that can show one customer another customer\'s data. It changes a value, asks the cache again and reports if the cache didn\'t notice.',
    role: 'Personal project, open source',
    image: 'projects/keywitness.jpg',
    links: { code: 'https://github.com/Isaac0913/keywitness' },
    placeholder: false,
  },
  {
    id: 'eris',
    title: 'Eris',
    year: '2026',
    tags: ['Backend', 'AWS', 'TypeScript', 'Realtime'],
    summary: 'A live coding match: ten players, 25 problems, one hour. The first accepted answer claims the block. Its backend exists twice, as a monolith and as serverless on AWS, to compare the two.',
    role: 'Backend, team project',
    image: 'projects/eris.jpg',
    links: { live: 'https://eris.ddac.cloud/' },
    placeholder: false,
  },
  {
    id: 'luna',
    title: 'Luna',
    year: '2025',
    tags: ['Mobile', 'Flutter', 'Firebase'],
    summary: 'A restaurant recommendation app: swipe through places like a dating app. I built the vendor side, where owners set up their restaurant, manage the menu and chat with support.',
    role: 'Vendor side, team of three',
    image: 'projects/luna.jpg',
    links: { code: 'https://github.com/jiayin04/luna' },
    placeholder: false,
  },
];
